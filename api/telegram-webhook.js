// Vercel Function — POST /api/telegram-webhook
// Recibe los mensajes que el dueño le manda al bot y responde consultando Firestore.
// Seguridad: (1) header secreto de Telegram (TELEGRAM_WEBHOOK_SECRET),
//            (2) solo responde al chat del dueño (TELEGRAM_CHAT_ID).
// QUOTA: todas las queries usan .select() para NO traer fotos base64.

import admin from 'firebase-admin';
import { ordenDePregunta, comandoCosto, leerCosto, patchReparacion, esCobro, gananciaPatch, textoCostoCargado, AYUDA_COSTOS } from './_telegram-costos.js';
import { esGasto, parsearGasto, armarMovDueno, efectoSaldo, textoGastoCargado, textoSaldo, AYUDA_GASTOS } from './_telegram-gastos.js';

function getAdmin() {
  if (admin.apps.length) return admin;
  const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
  admin.initializeApp({ credential: admin.credential.cert(sa) });
  return admin;
}

const fmt = n => '$' + Math.round(Number(n) || 0).toLocaleString('es-AR');
const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function todayAR() {
  return new Date().toLocaleString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).slice(0, 10);
}

function fechaCorta(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: 'short' });
}

const ESTADOS = { reparando: '🔧 Reparando', listo: '✅ Listo', entregado: '📦 Entregado', 'no va': '↩️ No va', cancelado: '↩️ No va', 'no van': '↩️ No va' };

// ── Formateo de una reparación (detalle completo, incluye código/patrón) ──
function repairMsg(r) {
  const lineas = [
    `🔧 <b>#${r.nOrden || '?'} — ${esc(r.marca || '')} ${esc(r.modelo || '')}</b>`,
    `${ESTADOS[r.estado] || esc(r.estado || '—')}${r.estado === 'no va' || r.estado === 'cancelado' || r.estado === 'no van' ? (r.devuelto ? ' (devuelto)' : ' (PARA DEVOLVER)') : ''} · ${esc(r.arreglo || '—')}`,
    `💵 ${fmt(r.monto)}${r.sena > 0 ? ` · seña ${fmt(r.sena)} · saldo ${fmt((r.monto || 0) - (r.sena || 0))}` : ''}${r.cobrado ? ' · COBRADA ✅' : ''}`,
  ];
  const seg = [];
  if (r.codigo) seg.push(`Código: <code>${esc(r.codigo)}</code>`);
  if (Array.isArray(r.patron) && r.patron.length) seg.push(`Patrón: <code>${r.patron.join('-')}</code>`);
  if (seg.length) lineas.push('🔑 ' + seg.join(' · '));
  if (r.nombre || r.tlf) lineas.push(`👤 ${esc(r.nombre || '—')}${r.tlf ? ` · 📱 ${esc(r.tlf)}` : ''}`);
  lineas.push(`📅 Ingresó ${fechaCorta(r.fechaIngreso)}${r.tecnico ? ` · 🧑‍🔧 ${esc(r.tecnico)}` : ''}`);
  if (r.condicion) lineas.push(`👁 ${esc(String(r.condicion).slice(0, 120))}`);
  if (r.observaciones) lineas.push(`📝 ${esc(String(r.observaciones).slice(0, 120))}`);
  return lineas.join('\n');
}

const REP_FIELDS = ['nOrden', 'marca', 'modelo', 'arreglo', 'estado', 'devuelto', 'monto', 'sena', 'cobrado',
  'codigo', 'patron', 'nombre', 'tlf', 'fechaIngreso', 'tecnico', 'condicion', 'observaciones'];

// ── Handlers de consulta ──
async function qRepairByOrden(db, num) {
  const snap = await db.collection('repairs').where('nOrden', '==', num).select(...REP_FIELDS).limit(2).get();
  if (snap.empty) return `No encontré la reparación #${num} 🤷`;
  return snap.docs.map(d => repairMsg(d.data())).join('\n\n');
}

async function qRepairByText(db, q) {
  const cutoff = new Date(); cutoff.setDate(cutoff.getDate() - 365);
  const snap = await db.collection('repairs')
    .where('fechaIngreso', '>=', cutoff.toISOString())
    .select(...REP_FIELDS).get();
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = snap.docs.map(d => d.data()).filter(r => {
    const hay = `${r.marca || ''} ${r.modelo || ''} ${r.nombre || ''} ${r.tlf || ''} ${r.arreglo || ''}`.toLowerCase();
    return terms.every(t => hay.includes(t));
  });
  if (!matches.length) return `Sin resultados para "${esc(q)}" (último año) 🤷`;
  matches.sort((a, b) => (b.fechaIngreso || '').localeCompare(a.fechaIngreso || ''));
  const top = matches.slice(0, 3).map(repairMsg).join('\n\n');
  return matches.length > 3 ? `${top}\n\n…y ${matches.length - 3} más. Afiná la búsqueda o usá el N° de orden.` : top;
}

async function qStock(db, q) {
  const snap = await db.collection('stock').where('vendido', '==', false)
    .select('marca', 'modelo', 'almacenamiento', 'ram', 'bateria', 'estado', 'precio', 'precioUSD', 'moneda', 'imei', 'ubicacion', 'costo').get();
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  let items = snap.docs.map(d => d.data());
  if (terms.length) {
    items = items.filter(p => {
      const hay = `${p.marca || ''} ${p.modelo || ''} ${p.almacenamiento || ''} ${p.imei || ''}`.toLowerCase();
      return terms.every(t => hay.includes(t));
    });
  }
  if (!items.length) return `Sin equipos disponibles${q ? ` para "${esc(q)}"` : ''} 🤷`;
  const top = items.slice(0, 8).map(p => {
    const specs = [p.almacenamiento, p.ram ? p.ram + ' RAM' : '', p.bateria ? '🔋' + p.bateria + '%' : ''].filter(Boolean).join(' · ');
    const precio = p.moneda === 'usd' && p.precioUSD ? `u$${p.precioUSD.toLocaleString('es-AR')}` : fmt(p.precio);
    return `📱 <b>${esc(p.marca)} ${esc(p.modelo)}</b>${specs ? ' · ' + esc(specs) : ''}\n   ${precio} · ${esc(p.estado || '')}${p.ubicacion ? ' · 📍' + esc(p.ubicacion) : ''}${p.imei ? `\n   🔑 ${esc(p.imei)}` : ''}`;
  }).join('\n');
  return `<b>Stock disponible (${items.length})</b>\n${top}${items.length > 8 ? `\n…y ${items.length - 8} más` : ''}`;
}

async function qPrecios(db, q) {
  const snap = await db.collection('precios_reparaciones')
    .select('equipo', 'tipo', 'precio', 'precioLista', 'calidad', 'tipoVariante').get();
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  const items = snap.docs.map(d => d.data()).filter(p => {
    const hay = (p.equipo || '').toLowerCase();
    return terms.every(t => hay.includes(t));
  });
  if (!items.length) return `No tengo precios cargados para "${esc(q)}" 🤷`;
  // Agrupar por equipo (máx 2 equipos)
  const porEquipo = {};
  items.forEach(p => { (porEquipo[p.equipo] = porEquipo[p.equipo] || []).push(p); });
  return Object.entries(porEquipo).slice(0, 2).map(([eq, arr]) => {
    const filas = arr.sort((a, b) => (a.tipo || '').localeCompare(b.tipo || '')).map(p => {
      const variante = [p.calidad, p.tipoVariante].filter(Boolean).join(' ');
      return `· ${esc(p.tipo || '?')}${variante ? ` (${esc(variante)})` : ''}: <b>${p.precio > 0 ? fmt(p.precio) : 'sin precio'}</b>${p.precioLista > 0 ? ` / lista ${fmt(p.precioLista)}` : ''}`;
    }).join('\n');
    return `💲 <b>${esc(eq)}</b>\n${filas}`;
  }).join('\n\n');
}

async function qCaja(db) {
  const today = todayAR();
  const [movSnap, arqSnap] = await Promise.all([
    db.collection('caja_movimientos').where('fecha', '==', today)
      .select('tipo', 'monto', 'monto2', 'metodoPago', 'metodoPago2', 'pagos', 'categoria', 'montoUSD', 'vueltoPesos').get(),
    db.collection('caja_arqueos').doc(today).get(),
  ]);
  const movs = movSnap.docs.map(d => d.data());
  if (!movs.length && !arqSnap.exists) return `Hoy (${today.split('-').reverse().join('/')}) no hubo actividad en la caja todavía.`;
  const apertura = arqSnap.exists ? (arqSnap.data().total || 0) : 0;
  let ing = 0, gastos = 0, retiros = 0, efec = 0, usd = 0, ventas = 0;
  const porMet = {};
  movs.forEach(m => {
    const monto = Number(m.monto) || 0, m2 = Number(m.monto2) || 0;
    if (m.tipo === 'ingreso') {
      ing += monto; ventas++;
      if (Array.isArray(m.pagos) && m.pagos.length) {   // 3 o más formas de pago (pagos-varios.js)
        m.pagos.forEach(p => { const n = Number(p.monto) || 0; porMet[p.metodo] = (porMet[p.metodo] || 0) + n; if (p.metodo === 'Efectivo') efec += n; });
      }
      else if (m.metodoPago === 'Dólares') { usd += Number(m.montoUSD) || 0; efec -= Number(m.vueltoPesos) || 0; }
      else {
        const met1 = m.metodoPago || 'Efectivo';
        porMet[met1] = (porMet[met1] || 0) + (monto - m2);
        if (m2 > 0 && m.metodoPago2) porMet[m.metodoPago2] = (porMet[m.metodoPago2] || 0) + m2;
        if (met1 === 'Efectivo') efec += monto - m2;
        if (m.metodoPago2 === 'Efectivo') efec += m2;
      }
    } else {
      if (m.categoria === 'Retiro dueño') retiros += monto; else gastos += monto;
      if ((m.metodoPago || 'Efectivo') === 'Efectivo') efec -= monto;
    }
  });
  const metStr = Object.entries(porMet).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1])
    .map(([met, v]) => `· ${esc(met)}: ${fmt(v)}`).join('\n');
  const lineas = [
    `💰 <b>Caja de hoy</b> (${today.split('-').reverse().join('/')})`,
    `🔓 Apertura: ${fmt(apertura)}`,
    `💰 Ingresos: <b>${fmt(ing)}</b> (${ventas} mov.)`,
  ];
  if (metStr) lineas.push(metStr);
  if (usd > 0) lineas.push(`💲 Dólares: u$${Math.round(usd).toLocaleString('es-AR')}`);
  lineas.push(`💸 Gastos: ${fmt(gastos)}`);
  if (retiros > 0) lineas.push(`🏧 Retiros dueño: ${fmt(retiros)}`);
  lineas.push(`📊 Neto: <b>${fmt(ing - gastos)}</b>`);
  lineas.push(`💵 Efectivo esperado en caja: <b>${fmt(apertura + efec)}</b>`);
  return lineas.join('\n');
}

const AYUDA = `🤖 <b>Consultas disponibles:</b>
· <b>7123</b> → reparación por N° de orden (con código/patrón)
· <b>iphone juan</b> → buscar reparación por texto
· <b>stock</b> o <b>stock iphone 13</b> → equipos a la venta
· <b>precio a54</b> → lista de precios de reparación
· <b>caja</b> → los números de hoy
· <b>ayer</b> / <b>semana</b> / <b>mes</b> → resumen del período
· 📷 Mandá una <b>foto con el N° de orden como pie</b> → se adjunta a esa reparación

📦 <b>Cargar mercadería:</b>
· <b>sumar 5 funda iphone 13</b> → suma 5 al stock (con <b>$3000</b> al final también actualiza el costo)
· <b>nuevo Funda iPhone 15 $8000 $3000 x5</b> → crea el producto (venta $8000, costo $3000 opcional, x5 opcional)

${AYUDA_GASTOS}

${AYUDA_COSTOS}`;

// ── Resumen de un período: ayer / semana / mes (con comparación) ──
function _rangoPeriodo(tab) {
  const hoy = todayAR(); // YYYY-MM-DD en AR
  const d = (s, dias) => {
    const dt = new Date(s + 'T12:00:00');
    dt.setDate(dt.getDate() + dias);
    return dt.toISOString().slice(0, 10);
  };
  if (tab === 'ayer') {
    const ayer = d(hoy, -1);
    return { from: ayer, to: ayer, label: 'Ayer', prevFrom: d(hoy, -2), prevTo: d(hoy, -2), prevLabel: 'anteayer' };
  }
  if (tab === 'semana') {
    return { from: d(hoy, -6), to: hoy, label: 'Últimos 7 días', prevFrom: d(hoy, -13), prevTo: d(hoy, -7), prevLabel: 'semana anterior' };
  }
  // mes calendario actual vs mes pasado completo
  const mesIni = hoy.slice(0, 8) + '01';
  const prevIni = d(mesIni, -1).slice(0, 8) + '01';
  return { from: mesIni, to: hoy, label: 'Este mes', prevFrom: prevIni, prevTo: d(mesIni, -1), prevLabel: 'mes pasado' };
}

async function _statsPeriodo(db, from, to) {
  const snap = await db.collection('caja_movimientos')
    .where('fecha', '>=', from).where('fecha', '<=', to)
    .select('tipo', 'monto', 'monto2', 'metodoPago', 'metodoPago2', 'pagos', 'categoria', 'gananciaARS', 'montoUSD').get();
  let ing = 0, gastos = 0, retiros = 0, ganancia = 0, ventas = 0, usd = 0;
  const porMet = {};
  snap.docs.forEach(doc => {
    const m = doc.data();
    const monto = Number(m.monto) || 0, m2 = Number(m.monto2) || 0;
    if (m.tipo === 'ingreso') {
      ing += monto; ventas++;
      ganancia += Number(m.gananciaARS) || 0;
      if (Array.isArray(m.pagos) && m.pagos.length) m.pagos.forEach(p => { porMet[p.metodo] = (porMet[p.metodo] || 0) + (Number(p.monto) || 0); });
      else if (m.metodoPago === 'Dólares') usd += Number(m.montoUSD) || 0;
      else {
        const met1 = m.metodoPago || 'Efectivo';
        porMet[met1] = (porMet[met1] || 0) + (monto - m2);
        if (m2 > 0 && m.metodoPago2) porMet[m.metodoPago2] = (porMet[m.metodoPago2] || 0) + m2;
      }
    } else if (m.categoria === 'Retiro dueño') retiros += monto;
    else gastos += monto;
  });
  return { ing, gastos, retiros, ganancia, ventas, usd, porMet };
}

async function qPeriodo(db, tab) {
  const r = _rangoPeriodo(tab);
  const [cur, prev] = await Promise.all([
    _statsPeriodo(db, r.from, r.to),
    _statsPeriodo(db, r.prevFrom, r.prevTo),
  ]);
  if (!cur.ventas && !cur.gastos && !cur.retiros) return `Sin movimientos en ${r.label.toLowerCase()} 🤷`;
  const neto = cur.ing - cur.gastos;
  const netoPrev = prev.ing - prev.gastos;
  const delta = netoPrev > 0 ? Math.round(((neto - netoPrev) / netoPrev) * 100) : null;
  const metStr = Object.entries(cur.porMet).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 4)
    .map(([met, v]) => `· ${esc(met)}: ${fmt(v)}`).join('\n');
  const lineas = [
    `📊 <b>${r.label}</b> (${r.from.split('-').reverse().join('/')} → ${r.to.split('-').reverse().join('/')})`,
    `💰 Ingresos: <b>${fmt(cur.ing)}</b> (${cur.ventas} mov.)`,
  ];
  if (metStr) lineas.push(metStr);
  if (cur.usd > 0) lineas.push(`💲 Dólares: u$${Math.round(cur.usd).toLocaleString('es-AR')}`);
  lineas.push(`💸 Gastos: ${fmt(cur.gastos)}`);
  if (cur.retiros > 0) lineas.push(`🏧 Retiros dueño: ${fmt(cur.retiros)} (aparte)`);
  if (cur.ganancia > 0) lineas.push(`📈 Ganancia productos: ${fmt(cur.ganancia)}`);
  lineas.push(`📊 <b>Neto: ${fmt(neto)}</b>${delta !== null ? ` (${delta >= 0 ? '▲ +' : '▼ '}${delta}% vs ${r.prevLabel})` : ''}`);
  return lineas.join('\n');
}

// ── Sumar stock a un producto (accesorio) o repuesto existente ──
// Acepta "$3000" al final para actualizar también el precio de costo.
async function qSumarStock(db, cant, texto) {
  let nuevoCosto = 0;
  const mCosto = texto.match(/\s\$\s*([\d.,]+)\s*$/);
  if (mCosto) {
    nuevoCosto = parseInt(String(mCosto[1]).replace(/[.,]/g, ''), 10) || 0;
    texto = texto.slice(0, mCosto.index).trim();
  }
  const terms = texto.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return 'Decime qué artículo, ej: <b>sumar 5 funda iphone 13</b>';

  const [prodSnap, repSnap] = await Promise.all([
    db.collection('productos').select('nombre', 'codigo', 'categoria', 'stock', 'activo').get(),
    db.collection('repuestos').select('nombre', 'marca', 'modelo', 'tipo', 'cantidad').get(),
  ]);
  const matches = [];
  prodSnap.docs.forEach(d => {
    const p = d.data();
    const hay = `${p.nombre || ''} ${p.codigo || ''} ${p.categoria || ''}`.toLowerCase();
    if (terms.every(t => hay.includes(t))) matches.push({ ref: d.ref, nombre: p.nombre, stock: Number(p.stock) || 0, campo: 'stock', tipo: '📦 Accesorio' });
  });
  repSnap.docs.forEach(d => {
    const r = d.data();
    const hay = `${r.nombre || ''} ${r.marca || ''} ${r.modelo || ''} ${r.tipo || ''}`.toLowerCase();
    if (terms.every(t => hay.includes(t))) matches.push({ ref: d.ref, nombre: r.nombre || `${r.tipo || ''} ${r.marca || ''} ${r.modelo || ''}`.trim(), stock: Number(r.cantidad) || 0, campo: 'cantidad', tipo: '🔧 Repuesto' });
  });

  if (!matches.length) {
    return `No encontré "${esc(texto)}" en accesorios ni repuestos 🤷\nPara crearlo: <b>nuevo ${esc(texto)} $precio x${cant}</b>`;
  }
  if (matches.length > 1) {
    const lista = matches.slice(0, 8).map(m => `· ${m.tipo} ${esc(m.nombre)} (stock ${m.stock})`).join('\n');
    return `Encontré ${matches.length} artículos, sé más específico:\n${lista}${matches.length > 8 ? '\n…' : ''}`;
  }

  const m = matches[0];
  const upd = { [m.campo]: admin.firestore.FieldValue.increment(cant) };
  let costoNota = '';
  if (nuevoCosto > 0) {
    if (m.campo === 'stock') { // producto (accesorio): costo en ARS
      upd.precioCosto = nuevoCosto;
      costoNota = `\n💵 Costo actualizado: ${fmt(nuevoCosto)}`;
    } else { // repuesto: el costo se maneja en USD desde la app
      costoNota = '\n⚠️ El costo de los repuestos va en u$s — actualizalo desde la app.';
    }
  }
  await m.ref.update(upd);
  await anotarMovStock(db, { tipo: m.campo === 'stock' ? 'accesorio' : 'repuesto', itemId: m.ref.id, nombre: m.nombre,
    cant, antes: m.stock, despues: m.stock + cant, motivo: 'compra' });
  return `✅ <b>+${cant} u.</b> → ${m.tipo} <b>${esc(m.nombre)}</b>\nStock: ${m.stock} → <b>${m.stock + cant}</b>${costoNota}`;
}

// 📜 Registro de stock (movstock.js en la app): lo que se suma por Telegram
// también queda anotado. Si falla, no frena: el stock ya se actualizó.
async function anotarMovStock(db, r) {
  try {
    await db.collection('stock_movimientos').add(Object.assign({
      detalle: 'por mensaje al bot', quien: 'Bot (Telegram / WhatsApp)',
      fecha: new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10),
      ts: admin.firestore.FieldValue.serverTimestamp(),
    }, r));
  } catch (e) { console.error('movstock (telegram):', e); }
}

// ── Crear un producto (accesorio) nuevo ──
// "nuevo <nombre> $<venta> [$<costo>] [x<cant>]" — los precios van con $ (así los
// números del nombre, ej. "iPhone 13", no se confunden con precios).
async function qNuevoProducto(db, texto) {
  const m = texto.match(/^(.+?)\s+\$\s*([\d.,]+)(?:\s+\$\s*([\d.,]+))?\s*(?:x\s*(\d+))?$/i);
  if (!m) return 'Formato: <b>nuevo Funda iPhone 15 $8000 $3000 x5</b>\n($venta obligatorio · $costo y x cantidad opcionales)';
  const num = s => parseInt(String(s || '').replace(/[.,]/g, ''), 10) || 0;
  const nombre = m[1].trim();
  const precio = num(m[2]);
  const costo  = num(m[3]);
  const cant   = parseInt(m[4], 10) || 1;
  if (!nombre || precio <= 0) return 'Necesito nombre y precio, ej: <b>nuevo Funda iPhone 15 $8000 x5</b>';

  // Evitar duplicado exacto
  const dup = await db.collection('productos').select('nombre').get();
  const ya = dup.docs.find(d => (d.data().nombre || '').toLowerCase() === nombre.toLowerCase());
  if (ya) return `Ya existe <b>${esc(nombre)}</b> — usá <b>sumar ${cant} ${esc(nombre)}</b> para agregarle stock.`;

  const nuevoRef = await db.collection('productos').add({
    codigo: '', nombre, categoria: '',
    precioVenta: precio, precioCosto: costo,
    stock: cant, stockMin: 0, activo: true,
    fechaAlta: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });
  await anotarMovStock(db, { tipo: 'accesorio', itemId: nuevoRef.id, nombre, cant, antes: 0, despues: cant, motivo: 'alta' });
  return `✅ <b>Producto creado</b>\n📦 ${esc(nombre)} · venta ${fmt(precio)}${costo > 0 ? ` · costo ${fmt(costo)} · 📈 margen ${fmt(precio - costo)}` : ''} · stock ${cant}\n(Queda en Accesorios${costo > 0 ? '' : '; el costo lo cargás después si querés'})`;
}

// ── 💲 Costo de una reparación por Telegram (ver _telegram-costos.js) ──
async function qCostoReparacion(db, orden, textoCosto) {
  const costo = leerCosto(textoCosto);
  if (costo === null) return `No entendí el costo 🤷 Respondé solo con el número, ej: <b>15000</b> (o <b>0</b> si no usaste repuesto).`;
  const snap = await db.collection('repairs').where('nOrden', '==', orden)
    .select('nOrden', 'marca', 'modelo', 'monto', 'sena', 'costo', 'cobrado').limit(1).get();
  if (snap.empty) return `No encontré la reparación #${orden} 🤷`;
  const doc = snap.docs[0];
  const r = { id: doc.id, ...doc.data() };
  const costoViejo = Number(r.costo) || 0;
  await doc.ref.update(patchReparacion(costo));
  // Si ya estaba cobrada, la ganancia guardada en el cobro tiene que enterarse
  let corregidos = 0;
  if (r.cobrado) {
    try {
      const movs = await db.collection('caja_movimientos').where('repairId', '==', doc.id).get();
      for (const m of movs.docs) {
        if (!esCobro(m.data())) continue;
        await m.ref.update(gananciaPatch(m.data(), r, costo, costoViejo));
        corregidos++;
      }
    } catch (e) { console.error('costo telegram (cobro):', e); }
  }
  return textoCostoCargado(r, costo, corregidos);
}

// ── 💸 Gasto por Telegram → a la CAJA DUEÑO (ver _telegram-gastos.js) ──
// Va a caja_dueno_movimientos (la caja aparte de Alan, no la del mostrador)
// y corrige el saldo guardado (config/cajaDuenoSaldo) con increment, igual
// que caja_extra.js. El último cargado queda en config/telegramUltimoGasto
// para poder "deshacer" con una sola lectura.
const DESHACER_MIN = 30;
const saldoRef = db => db.collection('config').doc('cajaDuenoSaldo');
async function aplicarSaldo(db, mov, quitar) {
  const d = efectoSaldo(mov, quitar);
  const inc = admin.firestore.FieldValue.increment;
  await saldoRef(db).set({
    saldo: inc(d.saldo), ingresos: inc(d.ingresos), egresos: inc(d.egresos),
    cuentas: { efectivo: inc(d.cuentas.efectivo), banco: inc(d.cuentas.banco), mp: inc(d.cuentas.mp) },
    updatedAt: new Date().toISOString(),
  }, { merge: true });
}
async function qGasto(db, texto) {
  const g = parsearGasto(texto);
  if (g.error === 'monto raro') return '🤔 Ese monto es enorme, ¿está bien? Si es así cargalo desde la app.';
  if (g.error) return 'No entendí el monto 🤷 Probá así: <b>gasto 5000 nafta</b>\n\n' + AYUDA_GASTOS;
  const hoy = todayAR();
  const fecha = g.ayer ? new Date(Date.parse(hoy + 'T12:00:00Z') - 864e5).toISOString().slice(0, 10) : hoy;
  // Si el saldo es de antes de las cuentas, se pasa a cuentas (todo era efectivo)
  const antes = await saldoRef(db).get();
  if (antes.exists && !antes.data().cuentas) {
    await saldoRef(db).set({ cuentas: { efectivo: Number(antes.data().saldo) || 0, banco: 0, mp: 0 } }, { merge: true });
  }
  const mov = armarMovDueno(g, fecha, new Date().toISOString());
  const ref = await db.collection('caja_dueno_movimientos').add(mov);
  let saldoCuenta;
  try {
    await aplicarSaldo(db, mov);
    await db.collection('config').doc('telegramUltimoGasto').set({ movId: ref.id, ts: Date.now(), monto: g.monto, descripcion: g.descripcion });
    const sd = await saldoRef(db).get();
    const c = sd.exists && sd.data().cuentas;
    if (c && typeof c[mov.cuenta] === 'number') saldoCuenta = c[mov.cuenta];
  } catch (e) { console.error('gasto telegram (saldo):', e); }
  return textoGastoCargado(g, fecha, { saldoCuenta });
}

async function qDeshacerGasto(db) {
  const ref = db.collection('config').doc('telegramUltimoGasto');
  const snap = await ref.get();
  const u = snap.exists ? snap.data() : null;
  if (!u || !u.movId) return 'No hay nada cargado por acá para deshacer.';
  if (Date.now() - (u.ts || 0) > DESHACER_MIN * 60e3) return `Lo último se cargó hace más de ${DESHACER_MIN} minutos: borralo desde la Caja dueño en la app.`;
  const movRef = db.collection('caja_dueno_movimientos').doc(u.movId);
  const mov = await movRef.get();
  if (mov.exists) {
    await movRef.delete();
    await aplicarSaldo(db, mov.data(), true);
  }
  await ref.delete();
  return `🗑️ Listo, borré <b>${fmt(u.monto)}</b> (${esc(u.descripcion || '')}) de tu caja.`;
}

async function qSaldoDueno(db) {
  const sd = await saldoRef(db).get();
  return textoSaldo(sd.exists ? sd.data() : null);
}

// ── Foto recibida: adjuntarla a la reparación del N° de orden del pie ──
// `traer`: la función que baja la foto (de Telegram) o la foto misma (WhatsApp)
async function fotoOrden(db, caption, traer) {
  const m = String(caption || '').trim().match(/\d{1,7}/);
  if (!m) {
    return 'Para adjuntar la foto a una reparación, mandala con el <b>N° de orden como pie de foto</b>.\nEj: sacás la foto y en el texto ponés <b>7123</b>.';
  }
  const num = parseInt(m[0], 10);
  const snap = await db.collection('repairs').where('nOrden', '==', num)
    .select('marca', 'modelo', 'nOrden').limit(1).get();
  if (snap.empty) return `No encontré la reparación #${num} 🤷 — revisá el número.`;
  const doc = snap.docs[0];
  const r = doc.data();

  const buf = typeof traer === 'function' ? await traer() : traer;
  if (!buf || !buf.length) return '⚠️ No pude bajar la foto, probá de nuevo.';
  if (buf.length > 750 * 1024) return '⚠️ La foto es demasiado pesada, probá mandarla de nuevo.';
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return '⚠️ No pude leer la foto, probá de nuevo.';

  const dataUrl = 'data:image/jpeg;base64,' + buf.toString('base64');
  await doc.ref.update({ foto: dataUrl });
  return `📷 <b>Foto guardada</b> en #${num} — ${esc(r.marca || '')} ${esc(r.modelo || '')} ✅\nYa se ve en la app, en el detalle de la reparación.`;
}

async function fotoDeTelegram(msg) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  // Elegir el tamaño más grande hasta ~900px (mismo criterio que la app)
  const sizes = (msg.photo || []).slice().sort((a, b) => (a.width || 0) - (b.width || 0));
  const candidatos = sizes.filter(p => (p.width || 0) <= 900);
  const ph = candidatos.length ? candidatos[candidatos.length - 1] : sizes[0];
  if (!ph) return null;

  // Descargar el archivo desde Telegram
  const fi = await (await fetch(`https://api.telegram.org/bot${token}/getFile?file_id=${ph.file_id}`)).json();
  if (!fi.ok) return null;
  return Buffer.from(await (await fetch(`https://api.telegram.org/file/bot${token}/${fi.result.file_path}`)).arrayBuffer());
}

// Lo que se le escribe al bot → la respuesta. Lo usan Telegram y WhatsApp
// (api/_wa-bot.js). `cita`: el texto del mensaje que se está respondiendo.
async function responder(db, text, cita) {
  let respuesta;
  const lower = text.toLowerCase();
  // Respuesta a "💲 Falta el costo de la #…": va ANTES que todo, porque el
  // texto es un número pelado y si no se tomaría como un N° de orden.
  const ordenPreg = ordenDePregunta(cita);
  const cmdCosto = comandoCosto(text);
  if (ordenPreg) {
    respuesta = await qCostoReparacion(db, ordenPreg, text);
  } else if (cmdCosto) {
    respuesta = await qCostoReparacion(db, cmdCosto.orden, cmdCosto.resto);
  } else if (lower === '/start' || lower === 'ayuda' || lower === 'help' || lower === '?' || /^(hola|buenas|buen d[ií]a)[\s!.]*$/.test(lower)) {
    respuesta = AYUDA;
  } else if (/^\/?\d{1,7}$/.test(text.replace('/', ''))) {
    respuesta = await qRepairByOrden(db, parseInt(text.replace('/', ''), 10));
  } else if (lower === 'caja' || lower === '/caja') {
    respuesta = await qCaja(db);
  } else if (lower === 'ayer' || lower === 'semana' || lower === 'mes') {
    respuesta = await qPeriodo(db, lower);
  } else if (lower.startsWith('stock')) {
    respuesta = await qStock(db, text.slice(5).trim());
  } else if (lower.startsWith('precio')) {
    const q = text.replace(/^precios?\s*/i, '').trim();
    respuesta = q ? await qPrecios(db, q) : 'Decime el modelo, ej: <b>precio a54</b>';
  } else if (/^(sumar|agregar)\s+\d+\s+/.test(lower)) {
    const ms = text.match(/^(?:sumar|agregar)\s+(\d+)\s+(.+)$/i);
    respuesta = await qSumarStock(db, parseInt(ms[1], 10), ms[2].trim());
  } else if (esGasto(text)) {
    respuesta = await qGasto(db, text);
  } else if (lower === 'deshacer' || lower === '/deshacer') {
    respuesta = await qDeshacerGasto(db);
  } else if (lower === 'saldo' || lower === '/saldo' || lower === 'cuentas' || lower === 'mi caja') {
    respuesta = await qSaldoDueno(db);
  } else if (lower.startsWith('nuevo ')) {
    respuesta = await qNuevoProducto(db, text.slice(6).trim());
  } else {
    respuesta = await qRepairByText(db, text);
  }
  return respuesta;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  // 🤖 El bot de WhatsApp (api/_wa-bot.js): entra con su propia clave, y la
  // pantalla que lo configura, con la sesión del dueño
  const canal = String((req.query && req.query.canal) || '');
  if (canal) {
    const { handlerBot, handlerDueno } = await import('./_wa-bot.js');
    try {
      if (canal === 'wa') return await handlerBot(req, res, { db: getAdmin().firestore(), responder, fotoOrden });
      if (canal === 'wa-dueno') return await handlerDueno(req, res, getAdmin().firestore());
    } catch (e) {
      console.error('canal', canal, e && (e.code || e.message));
      return res.status(500).json({ error: 'Algo falló, probá de nuevo' });
    }
    return res.status(404).json({ error: 'No existe' });
  }

  // (1) Header secreto que Telegram manda en cada webhook
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (secret && req.headers['x-telegram-bot-api-secret-token'] !== secret) {
    return res.status(401).json({ error: 'unauthorized' });
  }

  const msg = (req.body || {}).message;
  // Siempre 200 para que Telegram no reintente
  if (!msg) return res.status(200).json({ ok: true });

  // (2) Solo el chat del dueño
  if (String(msg.chat?.id) !== String(process.env.TELEGRAM_CHAT_ID)) {
    return res.status(200).json({ ok: true, skipped: 'chat desconocido' });
  }

  let respuesta;

  // 📷 Foto adjunta → guardarla en la reparación del N° del pie
  if (Array.isArray(msg.photo) && msg.photo.length) {
    try {
      respuesta = await fotoOrden(getAdmin().firestore(), msg.caption, () => fotoDeTelegram(msg));
    } catch (e) {
      console.error('telegram-webhook foto:', e);
      respuesta = '⚠️ Error guardando la foto. Probá de nuevo en un rato.';
    }
    await _tgReply(msg.chat.id, respuesta);
    return res.status(200).json({ ok: true });
  }

  // Documento-imagen (foto "sin comprimir"): pedir que la mande como foto
  if (msg.document && String(msg.document.mime_type || '').startsWith('image/')) {
    await _tgReply(msg.chat.id, 'Mandala como <b>foto</b> (no como archivo), así Telegram la comprime y la puedo guardar 📷');
    return res.status(200).json({ ok: true });
  }

  if (!msg.text) return res.status(200).json({ ok: true });

  const text = msg.text.trim();
  try {
    respuesta = await responder(getAdmin().firestore(), text, msg.reply_to_message && msg.reply_to_message.text);
  } catch (e) {
    console.error('telegram-webhook:', e);
    respuesta = '⚠️ Error consultando la base. Probá de nuevo en un rato.';
  }

  await _tgReply(msg.chat.id, respuesta);
  return res.status(200).json({ ok: true });
}

// Enviar respuesta al chat (best-effort)
async function _tgReply(chatId, texto) {
  try {
    await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: String(texto || '').slice(0, 4000),
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
    });
  } catch (e) { console.error('telegram-webhook send:', e); }
}
