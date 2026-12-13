// GET /api/siri?k=<clave> (vercel.json → /api/cron?tarea=siri-saldo). No es una
// función propia por el límite de 12 funciones del plan gratis de Vercel.
//
// 🗣️ "Oye Siri, ¿cuánta plata tengo?" (Alan, 13/12). Y con `que=`: caja
// (cómo va el día), listos (equipos para entregar) y precio&q= (la lista de
// precios de reparaciones). Un atajo del iPhone pide
// esta dirección y Siri lee la respuesta en voz alta: el total, lo del negocio
// por cuenta, lo personal y los gastos fijos que faltan pagar este mes.
//
// Autorización: el atajo no tiene la sesión de la app, así que lleva una
// clave larga al azar que el dueño crea desde la Billetera (⚙️ Ajustes →
// Siri). Acá se guarda SOLO su huella (SHA-256), en la colección de la Caja
// Dueño (caja_dueno_movimientos/billetera-siri), que las reglas dejan leer y
// escribir solo al dueño. En `config` no: ahí también escriben los empleados,
// y uno podría poner su propia clave. Crear una clave nueva anula la anterior.

import admin from 'firebase-admin';
import { createHash, timingSafeEqual } from 'crypto';

function getAdmin() {
  if (admin.apps.length) return admin;
  const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
  admin.initializeApp({ credential: admin.credential.cert(sa) });
  return admin;
}

export const huella = t => createHash('sha256').update(String(t || '')).digest('hex');
export function claveOk(clave, hashGuardado) {
  if (!clave || String(clave).length < 20 || !hashGuardado) return false;
  const a = Buffer.from(huella(clave)), b = Buffer.from(String(hashGuardado));
  return a.length === b.length && timingSafeEqual(a, b);
}

export function todayAR(ms) {
  return new Date(ms || Date.now()).toLocaleString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).slice(0, 10);
}

// La misma cuenta que bilEfecto / bilDesdeInicio de billetera.js
const CUENTAS = ['efectivo', 'banco', 'mp'];
const cta = c => (CUENTAS.includes(c) ? c : 'efectivo');
function esAjusteCero(m) { return !!m && m.tipo === 'ajuste' && (m.origen === 'cero' || m.desc === 'Billetera: empecé de cero'); }
export function cuentasDe(movs, inicio, dias) {
  const sumados = Array.isArray(dias) ? dias : [];
  const c = { efectivo: 0, banco: 0, mp: 0 };
  (movs || []).forEach(m => {
    if (!m) return;
    if (inicio && (esAjusteCero(m) || !(String(m.ts || ((m.fecha || '') + 'T23:59:59')) > inicio || sumados.includes(m.fecha)))) return;
    const monto = Number(m.monto) || 0;
    if (m.tipo === 'egreso') c[cta(m.cuenta)] -= monto;
    else if (m.tipo === 'pase') { c[cta(m.cuenta)] -= monto; c[cta(m.cuentaDestino)] += monto; }
    else c[cta(m.cuenta)] += monto;   // ingreso o ajuste
  });
  return c;
}

// Los montos como se dicen, TODO EN PALABRAS: 1850000 → "un millón
// ochocientos cincuenta mil pesos". Antes iba con números ("1 millón 850 mil
// pesos") y Alan (13/12) escuchó que Siri se los leía como dólares: con un
// iPhone en otra región o idioma, la voz interpreta los números a su manera.
// En palabras no hay nada que interpretar.
const _U = ['', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince',
  'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco',
  'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve'];
const _D = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
const _C = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos'];
// 0..999 en palabras. `corto`: "un" / "veintiún" (antes de mil, millones o pesos)
function _hasta999(n, corto) {
  if (n === 100) return 'cien';
  const c = Math.floor(n / 100), r = n % 100, p = [];
  if (c) p.push(_C[c]);
  if (r) {
    if (r < 30) p.push(r === 1 && corto ? 'un' : r === 21 && corto ? 'veintiún' : _U[r]);
    else { const d = Math.floor(r / 10), u = r % 10; p.push(_D[d] + (u ? ' y ' + (u === 1 && corto ? 'un' : _U[u]) : '')); }
  }
  return p.join(' ');
}
export function numeroEnPalabras(n) {
  const v = Math.round(Math.abs(Number(n) || 0));
  if (!v) return 'cero';
  const mill = Math.floor(v / 1e6), miles = Math.floor((v % 1e6) / 1000), resto = v % 1000, p = [];
  if (mill) p.push(mill === 1 ? 'un millón' : `${_hasta999(mill, true)} millones`);
  if (miles) p.push(miles === 1 ? 'mil' : `${_hasta999(miles, true)} mil`);
  if (resto) p.push(_hasta999(resto, true));
  return p.join(' ');
}
export function plataHablada(n) {
  const v = Math.round(Math.abs(Number(n) || 0));
  const neg = (Number(n) || 0) < 0 ? 'menos ' : '';
  if (!v) return 'cero pesos';
  if (v === 1) return neg + 'un peso';
  return neg + numeroEnPalabras(v) + (v % 1e6 === 0 ? ' de pesos' : ' pesos');
}

// Gastos fijos (Billetera → 📌): los que no tienen pago este mes
export function fijosPendientes(items, movsMes) {
  return (items || []).filter(it => it && it.id && !(movsMes || []).some(m => m && m.fijoId === it.id));
}

export function textoSaldo({ neg, per, pendientes }) {
  const tn = neg.efectivo + neg.banco + neg.mp, tp = per.efectivo + per.banco + per.mp;
  let t = `Tenés ${plataHablada(tn + tp)} en total. ` +
    `Del negocio, ${plataHablada(tn)}: ${plataHablada(neg.efectivo)} en efectivo, ${plataHablada(neg.banco)} en el banco y ${plataHablada(neg.mp)} en Mercado Pago. ` +
    `Personal, ${plataHablada(tp)}.`;
  if (pendientes && pendientes.length) {
    const total = pendientes.reduce((s, x) => s + (Number(x.monto) || 0), 0);
    const nombres = pendientes.slice(0, 4).map(x => String(x.nombre || '').toLowerCase()).filter(Boolean);
    t += ` Este mes te falta pagar ${nombres.length > 1 ? nombres.slice(0, -1).join(', ') + ' y ' + nombres[nombres.length - 1] : nombres[0] || 'gastos fijos'}: ${plataHablada(total)}.`;
  }
  return t;
}

// ── 📊 "Oye Siri, ¿cómo va la caja hoy?" (que=caja) ──
const DIGITAL = ['Transferencia', 'MercadoPago', 'Tarjeta débito', 'Tarjeta crédito'];
export function resumenCaja(movs, repIn, repOut) {
  let ventas = 0, n = 0, efectivo = 0, digital = 0, gastos = 0, retiros = 0;
  (movs || []).forEach(m => {
    const monto = Number(m.monto) || 0;
    if (m.tipo === 'ingreso') {
      ventas += monto; n++;
      const partes = Array.isArray(m.pagos) && m.pagos.length ? m.pagos.map(p => [p.metodo, Number(p.monto) || 0])
        : [[m.metodoPago || 'Efectivo', monto - (Number(m.monto2) || 0)]].concat(m.metodoPago2 ? [[m.metodoPago2, Number(m.monto2) || 0]] : []);
      partes.forEach(([met, v]) => { if (DIGITAL.includes(met)) digital += v; else efectivo += v; });
    } else if (m.categoria === 'Retiro dueño') retiros += monto;
    else gastos += monto;
  });
  return { ventas, n, efectivo, digital, gastos, retiros, repIn: repIn || 0, repOut: repOut || 0 };
}
export function textoCaja(r) {
  if (!r.n && !r.gastos && !r.repIn) return 'Hoy todavía no hay movimientos en la caja.';
  let t = r.n ? `Hoy se vendieron ${plataHablada(r.ventas)} en ${r.n} ${r.n === 1 ? 'venta' : 'ventas'}: ${plataHablada(r.efectivo)} en efectivo y ${plataHablada(r.digital)} por transferencia, Mercado Pago o tarjeta.` : 'Hoy todavía no hubo ventas.';
  if (r.gastos) t += ` Gastos, ${plataHablada(r.gastos)}.`;
  if (r.retiros) t += ` Retiraste ${plataHablada(r.retiros)}.`;
  if (r.repIn || r.repOut) t += ` ${r.repIn === 1 ? 'Entró 1 reparación' : `Entraron ${r.repIn} reparaciones`} y ${r.repOut === 1 ? 'se entregó 1' : `se entregaron ${r.repOut}`}.`;
  return t;
}

// ── ✅ "Oye Siri, ¿qué equipos están listos?" (que=listos) ──
// Desde cuándo está listo: fechaListo, o el último "listo" del historial
const _desdeListo = r => r.fechaListo || ((Array.isArray(r.estadoHistorial) ? r.estadoHistorial : []).filter(e => e && e.estado === 'listo').pop() || {}).fecha || '';
export function textoListos(reps, hoy) {
  const l = (reps || []).filter(r => r && r.estado === 'listo')
    .sort((a, b) => String(_desdeListo(a) || a.fechaIngreso || '').localeCompare(String(_desdeListo(b) || b.fechaIngreso || '')));
  if (!l.length) return 'No hay equipos listos para entregar.';
  const hace = r => {
    const f = String(_desdeListo(r)).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f) || !hoy) return '';
    const d = Math.round((Date.parse(hoy + 'T12:00:00Z') - Date.parse(f + 'T12:00:00Z')) / 864e5);
    return d <= 0 ? ', desde hoy' : d === 1 ? ', desde ayer' : `, hace ${d} días`;
  };
  const uno = r => `el ${[r.marca, r.modelo].filter(Boolean).join(' ') || 'equipo'}${r.nombre ? ' de ' + String(r.nombre).split(' ')[0] : ''}${hace(r)}`;
  return `Hay ${l.length} ${l.length === 1 ? 'equipo listo' : 'equipos listos'} para entregar: ` +
    l.slice(0, 6).map(uno).join('; ') + (l.length > 6 ? `; y ${l.length - 6} más.` : '.');
}

// ── 💲 "Oye Siri, ¿cuánto sale el módulo del A32?" (que=precio&q=…) ──
const _norm = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const TIPOS = [
  [/modulo|pantalla|display|vidrio/, 'Pantalla / Módulo'], [/bateria|pila/, 'Batería'], [/\bpin\b|carga|conector/, 'Pin de carga'],
  [/flex/, 'Flex'], [/camara/, 'Cámara'], [/parlante|auricular|altavoz/, 'Parlante / Auricular'], [/microfono|\bmic\b/, 'Micrófono'],
  [/tapa|carcasa/, 'Tapa / Carcasa'], [/boton/, 'Botones'], [/software|liberacion|desbloqueo/, 'Software / Liberación'], [/placa/, 'Placa'],
];
const NOMBRE_TIPO = { 'Pantalla / Módulo': 'el módulo', 'Batería': 'la batería', 'Pin de carga': 'el pin de carga', 'Flex': 'el flex', 'Cámara': 'la cámara',
  'Parlante / Auricular': 'el parlante', 'Micrófono': 'el micrófono', 'Tapa / Carcasa': 'la tapa', 'Botones': 'los botones', 'Software / Liberación': 'el software', 'Placa': 'la placa' };
const RELLENO = /\b(cuanto|cuánto|sale|salen|cuesta|cuestan|precio|precios|valor|vale|el|la|los|las|del|de|un|una|para|que|cambio|cambiar|arreglo|arreglar|me|dice|decime|y|a|en|al|por|favor|modulo|pantalla|display|vidrio|bateria|pila|pin|carga|conector|flex|camara|parlante|auricular|altavoz|microfono|mic|tapa|carcasa|boton|botones|software|liberacion|desbloqueo|placa|celular|celu|telefono|equipo)\b/g;
export function buscarPrecio(lista, q) {
  const qn = _norm(q);
  const tipo = (TIPOS.find(([re]) => re.test(qn)) || [])[1] || '';
  const tokens = qn.replace(RELLENO, ' ').replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
  if (!tokens.length) return { tipo, encontrados: [], tokens };
  const encontrados = (lista || []).filter(p => {
    if (!p || !(Number(p.precio) > 0)) return false;
    if (tipo && p.tipo !== tipo) return false;
    const eq = _norm(p.equipo).replace(/\s+/g, '');
    return tokens.every(t => eq.includes(t));
  }).sort((a, b) => String(a.equipo).length - String(b.equipo).length);
  // Si alguno coincide justo (el "A32" y no el "A32 5G"), van solo esos
  const pegado = tokens.join('');
  const justos = encontrados.filter(p => _norm(p.equipo).replace(/\s+/g, '').endsWith(pegado));
  return { tipo, encontrados: justos.length ? justos : encontrados, tokens };
}
export function textoPrecio(lista, q) {
  const { tipo, encontrados, tokens } = buscarPrecio(lista, q);
  if (!tokens.length) return 'Decime de qué equipo. Por ejemplo: el módulo del A32.';
  if (!encontrados.length) return `No encontré ${tipo ? NOMBRE_TIPO[tipo] + ' del ' : ''}${tokens.join(' ').toUpperCase()} en la lista de precios.`;
  const uno = p => `${tipo ? '' : (NOMBRE_TIPO[p.tipo] || p.tipo) + ' del '}${p.equipo}, ${plataHablada(p.precio)}`;
  if (encontrados.length === 1) {
    const p = encontrados[0];
    return `${(tipo ? NOMBRE_TIPO[tipo] : NOMBRE_TIPO[p.tipo] || p.tipo).replace(/^./, c => c.toUpperCase())} del ${p.equipo} sale ${plataHablada(p.precio)}.`;
  }
  return `Encontré ${encontrados.length}: ` + encontrados.slice(0, 4).map(uno).join('; ') + (encontrados.length > 4 ? '; y más.' : '.');
}

export default async function handler(req, res) {
  const clave = String((req.query && req.query.k) || '').trim();
  try {
    const db = getAdmin().firestore();
    const col = db.collection('caja_dueno_movimientos');
    const llave = await col.doc('billetera-siri').get();
    if (!llave.exists || !claveOk(clave, llave.data().hash)) {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      return res.status(401).send('La clave de Siri no es válida. Creá una nueva en la Billetera: Ajustes, Siri.');
    }
    const hoy = todayAR(), mes = hoy.slice(0, 7);
    const que = String((req.query && req.query.que) || 'saldo');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    if (que === 'caja') {
      // El día en hora argentina, en UTC (fechaIngreso y fechaEntrega se guardan así)
      const d0 = new Date(Date.parse(hoy + 'T00:00:00-03:00')).toISOString(), d1 = new Date(Date.parse(hoy + 'T23:59:59.999-03:00')).toISOString();
      const [movs, entraron, salieron] = await Promise.all([
        db.collection('caja_movimientos').where('fecha', '==', hoy).get(),
        db.collection('repairs').where('fechaIngreso', '>=', d0).where('fechaIngreso', '<=', d1).get().catch(() => ({ size: 0 })),
        db.collection('repairs').where('fechaEntrega', '>=', d0).where('fechaEntrega', '<=', d1).get().catch(() => ({ size: 0 })),
      ]);
      return res.status(200).send(textoCaja(resumenCaja(movs.docs.map(d => d.data()), entraron.size, salieron.size)));
    }
    if (que === 'listos') {
      const snap = await db.collection('repairs').where('estado', '==', 'listo').get();
      return res.status(200).send(textoListos(snap.docs.map(d => d.data()), hoy));
    }
    if (que === 'precio') {
      const snap = await db.collection('precios_reparaciones').get();
      return res.status(200).send(textoPrecio(snap.docs.map(d => d.data()), String((req.query && req.query.q) || '').slice(0, 200)));
    }
    const [saldo, ini, personal, delMes, fijos] = await Promise.all([
      db.collection('config').doc('cajaDuenoSaldo').get(),
      db.collection('config').doc('billetera').get(),
      col.where('billetera', '==', 'personal').get(),
      col.where('fecha', '>=', mes + '-01').where('fecha', '<=', mes + '-31').get(),
      col.doc('billetera-fijos').get(),
    ]);
    const s = saldo.exists ? (saldo.data() || {}) : {};
    const c = s.cuentas && typeof s.cuentas === 'object' ? s.cuentas : { efectivo: Number(s.saldo) || 0, banco: 0, mp: 0 };
    const neg = { efectivo: Number(c.efectivo) || 0, banco: Number(c.banco) || 0, mp: Number(c.mp) || 0 };
    const x = ini.exists ? (ini.data() || {}) : {};
    const per = cuentasDe(personal.docs.map(d => d.data()), x.inicio || null, x.dias);
    const pendientes = fijosPendientes(fijos.exists ? fijos.data().items : [], delMes.docs.map(d => d.data()));
    return res.status(200).send(textoSaldo({ neg, per, pendientes }));
  } catch (err) {
    console.error('siri saldo:', err);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    return res.status(500).send('No pude leer la billetera. Probá de nuevo en un rato.');
  }
}
