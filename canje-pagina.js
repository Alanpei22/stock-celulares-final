// ══════════════════════════════════════════════════════════════
//  canje-pagina.js — 🔄 Plan canje (canje.html)
// ══════════════════════════════════════════════════════════════
//  Cotiza el usado que entrega el cliente, calcula la diferencia por el
//  equipo que se lleva y, al cerrar, en UNA transacción:
//   · marca vendido el equipo del stock (si alguien lo vendió un segundo
//     antes, se cancela todo: no se vende dos veces);
//   · da de alta el usado en el stock (con la espera de días y el bloque
//     `canje` que ya usa canje.js para el reclamo y el chequeo de IMEI);
//   · guarda el canje como cerrado;
//   · y anota la diferencia en la caja (si está tildado).
//
//  OJO, hay otro canje.js: es el plan canje de ADENTRO de la venta de equipo
//  (Stock y Caja), desde el 17/11. Esta página es aparte y no lo toca. Por
//  eso este archivo se llama canje-pagina.js.
//
//  Las cuentas NO están acá: están en canje-calc.js (cotizarCanje). Acá solo
//  se juntan los datos de la pantalla y se muestran los resultados.
//
//  Datos del cliente (nombre, DNI, teléfono): solo en canjes/{id} y en el
//  bloque `canje` del usado (como hace canje.js). Nunca en actividad, en la
//  consola ni en mensajes de error.
// ══════════════════════════════════════════════════════════════
'use strict';

const CJ_TIPOS = [
  { k: 'iphone', lbl: 'iPhone', marca: 'iPhone' },
  { k: 'samsung', lbl: 'Samsung', marca: 'Samsung' },
  { k: 'motorola', lbl: 'Motorola', marca: 'Motorola' },
  { k: 'otro', lbl: 'Otro Android', marca: '' },
];
const CJ_ESTETICA = [
  { k: 'impecable', lbl: 'Impecable' },
  { k: 'marcas', lbl: 'Marcas mínimas' },
  { k: 'rayones', lbl: 'Rayones o golpes' },
];
const CJ_DIR = 'Urquiza 4741, Local 22, Caseros';
const CJ_ESPERA_DEF = 10;          // días antes de vender el usado (igual que canje.js)
const CJ_HIST_MAX = 150;           // canjes que se traen al historial (cupo de lecturas)

let db = null;
let CJ_LISTA = null;               // config/canjePrecios (o null si no hay)
let CJ_LISTA_VER = null;           // `actualizado` de la lista que se cargó (para no pisar)
let CJ_STOCK = [];                 // equipos sin vender
let CJ_SELLERS = [];
let CJ_PAYMENTS = [];
let CJ_DIAS_ESPERA = CJ_ESPERA_DEF;
let CJ_HIST = [];
let CJ_HIST_FILTRO = 'todos';
let _cjCerrando = false;
let _cjTabActual = 'cotizar';
let _cjEditPrecios = null;         // copia de la lista mientras se edita

// Hasta 2 usados por operación. Alan (16/12): "que acepte 2 equipos y
// diferencia" (el cliente deja dos celulares y paga lo que falta).
const CJ_MAX_USADOS = 2;

// Un usado: lo que se elige en la tarjeta "Lo que entrega"
function cjUsadoVacio() {
  return {
    tipo: '', modelo: '', otroModelo: '', otroVenta: '',
    bateriaMala: null, estetica: '', piezas: false,
    arreglos: '', imei: '',
    controles: { cuenta: false, imei: false, dni: false },
    precioVenta: '', precioTocado: false,   // a cuánto entra al stock (vacío = el de la lista)
  };
}

// Lo que está en pantalla
function cjEstadoVacio() {
  return {
    cotId: null,                   // canjes/{id} si se guardó o se reabrió
    usados: [cjUsadoVacio()],      // 1 o 2
    activo: 0,                     // cuál se está editando
    ajuste: 0,                     // regateo: sobre el total
    equipo: null,                  // { stockId, descripcion, precioArs, costoArs, manual }
    precioEquipo: '',              // texto del campo de precio (vacío = el del stock)
    costoEquipo: '', gastos: '',   // solo dueño
    dolarManual: '',               // otro dólar SOLO para esta cotización
    reabierta: null,               // { tomaUsd, tomaArs, dolar } de la guardada
  };
}
let CJ = cjEstadoVacio();

// ══════════════════════════════════════════════════════════════
//  Ayudas puras (las prueba tests/test-plan-canje.js)
// ══════════════════════════════════════════════════════════════
const _cjNormTxt = s => String(s || '').toLowerCase().normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();

// "iPhone 14 Pro 128GB" → { modelo: '14 Pro', almacenamiento: '128GB' }.
// La marca va aparte en el stock: si el modelo la repite sale "iPhone iPhone 14".
function cjModeloPartes(nombre, marca) {
  let m = String(nombre || '').trim().replace(/\s+/g, ' ');
  let almacenamiento = '';
  const cap = m.match(/\b(\d+)\s*(GB|TB)\b/i);
  if (cap) {
    almacenamiento = cap[1] + cap[2].toUpperCase();
    m = (m.slice(0, cap.index) + m.slice(cap.index + cap[0].length)).replace(/\s+/g, ' ').trim();
  }
  if (marca) {
    const re = new RegExp('^' + marca.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s+', 'i');
    if (re.test(m) && m.replace(re, '').trim()) m = m.replace(re, '').trim();
  }
  return { modelo: m, almacenamiento };
}

// Los nombres de PAYMENTS (Stock) no son iguales a los METODOS_PAGO de la
// caja ("Mercado Pago" / "MercadoPago"): si no coinciden, la caja no lo
// cuenta en el método que va. Esta es la equivalencia.
function cjMetodoCaja(nombre) {
  const k = _cjNormTxt(nombre).replace(/[^a-z]/g, '');
  if (!k) return '';
  if (k.includes('mercado') || k === 'mp') return 'MercadoPago';
  if (k.includes('debito')) return 'Tarjeta débito';
  if (k.includes('credito')) return 'Tarjeta crédito';
  if (k.includes('transf')) return 'Transferencia';
  if (k.includes('efectivo')) return 'Efectivo';
  if (k.includes('dolar') || k === 'usd') return 'Dólares';
  return String(nombre).trim();
}

const cjImeiOk = d => (typeof imeiLuhnOk === 'function') ? imeiLuhnOk(d) : /^\d{15}$/.test(d);

// Formatos: USD sin decimales salvo que tenga (82,5); pesos redondos
function cjUsd(x) {
  if (x === null || x === undefined || isNaN(x)) return 'USD –';
  const r = Math.round(Number(x) * 10) / 10;
  // Espacio que no se corta: en el celu quedaba "$" en un renglón y el número en otro
  return 'USD\u00a0' + r.toLocaleString('es-AR', { maximumFractionDigits: 1 });
}
function cjArs(x) {
  if (x === null || x === undefined || isNaN(x)) return '$ –';
  return '$\u00a0' + Math.round(Number(x)).toLocaleString('es-AR');
}
// Con signo, para ganancias
function cjUsdSig(x) { return (x < 0 ? '−' : '') + cjUsd(Math.abs(x)); }

// Pesos según la lista (redondeo de la lista). null sin dólar.
function cjArsDe(usd, dolar, cfg) {
  const paso = (cfg && cfg.redondeoArs) || 1000;
  return dolar >= 100 ? Math.round(usd * dolar / paso) * paso : null;
}

// Un campo de monto: pesos o dólares → USD (canjeUsd) y el texto de al lado
function cjConversion(texto, dolar) {
  const n = canjeNum(texto);
  if (!n) return '';
  if (n >= 10000) return dolar >= 100 ? `Son ${cjUsd(n / dolar)}` : 'Sin dólar no se puede pasar a USD';
  return dolar >= 100 ? `Son ${cjArs(n * dolar)}` : '';
}

// Precio en pesos de un equipo del stock
function cjPrecioArsStock(p, dolar) {
  if (Number(p.precio) > 0 && p.moneda !== 'usd') return Number(p.precio);
  if (Number(p.precioUSD) > 0 && dolar > 0) return Math.round(Number(p.precioUSD) * dolar);
  return Number(p.precio) || 0;
}
function cjDescStock(p) {
  return [p.marca, p.modelo, p.almacenamiento].filter(Boolean).join(' ').trim() || 'Equipo';
}

// El modelo elegido de la lista para un usado (o el "otro" escrito a mano)
function cjModeloDe(u, lista) {
  if (u.tipo === 'otro') {
    const nombre = String(u.otroModelo || '').trim();
    return nombre ? { tipo: 'otro', modelo: nombre, costo: 0, venta: canjeNum(u.otroVenta), confirmado: true, origen: 'a mano' } : null;
  }
  if (!u.tipo || !u.modelo || !lista || !Array.isArray(lista.modelos)) return null;
  return lista.modelos.find(m => m.tipo === u.tipo && m.modelo === u.modelo) || null;
}

// Qué falta elegir de un usado para poder cotizarlo (en criollo)
function cjFaltaCotizar(u, lista) {
  const f = [];
  if (!lista || !lista.config) f.push('la lista de precios');
  if (!u.tipo) f.push('la marca');
  else if (u.tipo === 'otro') {
    if (!String(u.otroModelo || '').trim()) f.push('el modelo');
    if (!(canjeNum(u.otroVenta) > 0)) f.push('a cuánto lo vendés');
  } else if (!u.modelo) f.push('el modelo');
  if (u.bateriaMala === null || u.bateriaMala === undefined) f.push('la batería');
  if (!u.estetica) f.push('la estética');
  return f;
}

// Arma la entrada de las cuentas (canje-calc.js) y devuelve
// { falta, items: [{ u, modelo, nombre, d, r }], comun, modelo, d, r, precioArs }.
// `r` es el total de la operación; items[i].r, lo de cada usado. `d` queda
// como antes (el primer usado + lo común) para lo que lee el dólar o el precio.
function cjCotizar(st, lista, dolar) {
  const precioArs = cjPrecioEquipoArs(st, dolar);
  // En dólares enteros: "USD 510,3" en el mensaje confunde al cliente
  // (869.550 con dólar 1705 → USD 510, como en el ejemplo de Alan)
  let precioEquipo = precioArs > 0 && dolar >= 100 ? Math.round(precioArs / dolar) : 0;
  // Si el precio del equipo se escribió en dólares, se usa tal cual (sin
  // pasar por pesos y volver, que mete centavos)
  const pe = canjeNum(st.precioEquipo);
  if (st.equipo && pe > 0 && pe < 10000) precioEquipo = pe;
  const comun = {
    ajuste: Number(st.ajuste) || 0, precioEquipo,
    costoEquipo: canjeUsd(st.costoEquipo, dolar), gastos: canjeUsd(st.gastos, dolar), dolar,
  };
  const usados = Array.isArray(st.usados) && st.usados.length ? st.usados : [cjUsadoVacio()];
  const varios = usados.length > 1;
  const falta = [];
  const items = usados.map((u, i) => {
    const f = cjFaltaCotizar(u, lista);
    const modelo = cjModeloDe(u, lista);
    if (!f.length && !modelo) f.push('el modelo');
    f.forEach(x => {
      if (x === 'la lista de precios') { if (!falta.includes(x)) falta.push(x); }
      else falta.push(varios ? `${x} del usado ${i + 1}` : x);
    });
    // "Otro": a cuánto lo vendo puede venir en pesos o en dólares
    const d = f.length ? null : {
      tipo: u.tipo, costo: Number(modelo.costo) || 0,
      venta: u.tipo === 'otro' ? canjeUsd(u.otroVenta, dolar) : Number(modelo.venta) || 0,
      bateriaMala: !!u.bateriaMala, piezas: !!u.piezas, estetica: u.estetica,
      arreglos: canjeUsd(u.arreglos, dolar),
    };
    return { u, modelo, d, r: null, nombre: cjNombreUsado(u, modelo) };
  });
  if (falta.length) return { falta, items, comun, modelo: items[0].modelo, d: null, r: null, precioArs };
  const r = cotizarCanjeVarios(items.map(x => x.d), comun, lista.config);
  items.forEach((x, i) => { x.r = r.items[i]; });
  return { falta: [], items, comun, modelo: items[0].modelo, d: Object.assign({}, items[0].d, comun), r, precioArs };
}

// Precio en pesos del equipo que se lleva (el escrito o el del stock)
function cjPrecioEquipoArs(st, dolar) {
  if (!st.equipo) return 0;
  const n = canjeNum(st.precioEquipo);
  if (n > 0) return n >= 10000 ? n : (dolar >= 100 ? Math.round(n * dolar) : 0);
  return Number(st.equipo.precioArs) || 0;
}

// El nombre de un usado para mostrar y para el mensaje
function cjNombreUsado(u, modelo) {
  if (u.tipo === 'otro') return String(u.otroModelo || '').trim() || 'equipo';
  return modelo ? modelo.modelo : '';
}

// Los usados que no convienen (toma 0), para decir cuál
function cjNoConvienen(cot) {
  return (cot && cot.items || []).map((x, i) => (x.r && !x.r.conviene) ? i : -1).filter(i => i >= 0);
}

// Quién le da plata a quién. Manda la diferencia en PESOS ya redondeada (la
// que ve el cliente): un equipo de $597.000 contra una toma de $597.000 es
// mano a mano aunque en dólares quede 0,1 de diferencia.
function cjSentido(r) {
  if (!r || r.diferencia === null) return null;
  const v = r.diferenciaArs !== null && r.diferenciaArs !== undefined ? r.diferenciaArs : Math.round(r.diferencia * 100);
  return v > 0 ? 'paga' : v < 0 ? 'favor' : 'igual';
}

// El mensaje para el cliente. null si no se puede mandar.
function cjMensaje(st, cot, lista) {
  const r = cot && cot.r;
  if (!r || !r.conviene) return null;
  const cfg = lista.config;
  const dolar = cot.d.dolar;
  const conPesos = (usd, ars) => `${cjUsd(usd)}${ars !== null && ars !== undefined ? ` (${cjArs(ars)})` : ''}`;
  const l = ['*Plan canje TechPoint*', ''];
  if (cot.items.length > 1) {
    // Dos usados: cada uno con lo suyo y el total (el regateo va en el total)
    cot.items.forEach(x => l.push(`Tu ${x.nombre}: lo tomamos en ${conPesos(x.r.toma, x.r.tomaArs)}`));
    l.push(`Total por tus ${cot.items.length} equipos: ${conPesos(r.toma, r.tomaArs)}`);
  } else {
    l.push(`Tu ${cot.items[0].nombre}: lo tomamos en ${conPesos(r.toma, r.tomaArs)}`);
  }
  if (r.diferencia !== null) {
    const pe = cot.d.precioEquipo;
    l.push(`${st.equipo.descripcion}: ${conPesos(pe, cjArsDe(pe, dolar, cfg))}`);
    const difArs = r.diferenciaArs;
    const s = cjSentido(r);
    if (s === 'igual') l.push('*Cambio mano a mano, sin diferencia*');
    else if (s === 'paga') l.push(`*Diferencia a pagar: ${conPesos(r.diferencia, difArs)}*`);
    else l.push(`*Saldo a tu favor: ${conPesos(-r.diferencia, difArs === null ? null : -difArs)}*`);
  }
  l.push('', 'El valor se confirma al revisar el equipo en el local.', CJ_DIR);
  // Para WhatsApp, espacios comunes (el que no se corta es solo para la pantalla)
  return l.join('\n').replace(/\u00a0/g, ' ');
}

// Lo que falta para poder cerrar
function cjFaltaCerrar(st, cot, extra) {
  const f = [];
  const usados = Array.isArray(st.usados) ? st.usados : [];
  const varios = usados.length > 1;
  if (!cot || !cot.r) f.push('cotizar ' + (varios ? 'los usados' : 'el usado') + ' (' + ((cot && cot.falta) || []).join(', ') + ')');
  else if (!cot.r.conviene) f.push(varios && cjNoConvienen(cot).length ? `que convenga tomarlo (el usado ${cjNoConvienen(cot).map(i => i + 1).join(' y ')} da 0)` : 'que convenga tomarlo');
  // Cada usado con sus controles y su IMEI
  usados.forEach((u, i) => {
    const de = varios ? ` (usado ${i + 1})` : '';
    const c = u.controles || {};
    if (!c.cuenta) f.push('tildar iCloud / cuenta Google cerrada' + de);
    if (!c.imei) f.push('tildar IMEI sin bloqueo' + de);
    if (!c.dni) f.push('tildar DNI del titular' + de);
    const imei = String(u.imei || '').replace(/\D/g, '');
    if (!imei) f.push((varios ? `el IMEI del usado ${i + 1}` : 'el IMEI del usado'));
    else if (!cjImeiOk(imei)) f.push('un IMEI válido (15 números que cierren)' + de);
  });
  const imeis = usados.map(u => String(u.imei || '').replace(/\D/g, '')).filter(Boolean);
  if (new Set(imeis).size < imeis.length) f.push('IMEIs distintos (los dos usados tienen el mismo)');
  if (!st.equipo) f.push('el equipo que se lleva');
  else if (!(cot && cot.d && cot.d.precioEquipo > 0)) f.push('el precio del equipo que se lleva');
  if (!extra.nombre) f.push('nombre del titular');
  if (!extra.dni) f.push('DNI del titular');
  if (!extra.vendedor) f.push('el vendedor');
  if (!extra.pago) f.push('la forma de pago');
  const precios = extra.preciosUsados || [];
  usados.forEach((u, i) => { if (!(precios[i] > 0)) f.push(varios ? `a cuánto se vende el usado ${i + 1}` : 'a cuánto se vende el usado'); });
  return f;
}

// ── Lista de precios: validar antes de guardar ──
// Nunca se descarta una fila en silencio: se dice cuál y por qué.
function cjValidarLista(lista) {
  const err = [];
  if (!lista || typeof lista !== 'object') return ['El archivo no tiene la forma de una lista de precios'];
  const c = lista.config;
  if (!c || typeof c !== 'object') err.push('Falta la parte "config" (los ajustes)');
  else {
    const num = (v, que) => { if (!(typeof v === 'number' && isFinite(v) && v >= 0)) err.push(`Ajuste inválido: ${que}`); };
    num(c.margenIphone, 'margen iPhone');
    if (!Array.isArray(c.tramosAndroid) || !c.tramosAndroid.length) err.push('Faltan los tramos de Android');
    else {
      c.tramosAndroid.forEach((t, i) => {
        if (!t || !(t.hasta === null || (typeof t.hasta === 'number' && t.hasta > 0))) err.push(`Tramo Android ${i + 1}: "hasta" inválido`);
        if (!t || !(typeof t.pct === 'number' && t.pct > 0 && t.pct <= 100)) err.push(`Tramo Android ${i + 1}: porcentaje inválido`);
      });
      if (!c.tramosAndroid.some(t => t && t.hasta === null)) err.push('Los tramos de Android tienen que terminar en uno "sin tope"');
    }
    const d = c.descuentos || {};
    ['bateriaIphone', 'piezaIphone', 'bateriaAndroid', 'piezaAndroid'].forEach(k => num(d[k], 'descuento ' + k));
    const e = c.estetica || {};
    ['impecable', 'marcas', 'rayones'].forEach(k => {
      if (!(typeof e[k] === 'number' && e[k] >= 0 && e[k] < 100)) err.push(`Ajuste inválido: estética ${k}`);
    });
    if (!(c.redondeoUsd > 0)) err.push('Ajuste inválido: redondeo en USD');
    if (!(c.redondeoArs > 0)) err.push('Ajuste inválido: redondeo en pesos');
  }
  if (!Array.isArray(lista.modelos)) { err.push('Falta la lista de modelos'); return err; }
  const vistos = {};
  lista.modelos.forEach((m, i) => {
    const fila = `Fila ${i + 1}`;
    if (!m || typeof m !== 'object') { err.push(`${fila}: vacía`); return; }
    const tipo = m.tipo, nombre = String(m.modelo || '').trim();
    const que = nombre ? `${fila} (${nombre})` : fila;
    if (!['iphone', 'samsung', 'motorola'].includes(tipo)) err.push(`${que}: marca "${tipo}" desconocida`);
    if (!nombre) { err.push(`${fila}: modelo sin nombre`); return; }
    const k = tipo + '|' + _cjNormTxt(nombre);
    if (vistos[k]) err.push(`${que}: repetido con la fila ${vistos[k]}`);
    else vistos[k] = i + 1;
    const costo = Number(m.costo) || 0, venta = Number(m.venta) || 0;
    if (tipo === 'iphone' && !(costo > 0)) err.push(`${que}: iPhone sin costo del mayorista`);
    if (tipo !== 'iphone' && !(venta > 0)) err.push(`${que}: sin precio de venta`);
    if (venta > 0 && costo > 0 && venta < costo) err.push(`${que}: la venta (USD ${venta}) es menor que el costo (USD ${costo})`);
  });
  return err;
}

// ══════════════════════════════════════════════════════════════
//  Firestore: cerrar y anular (transacciones)
// ══════════════════════════════════════════════════════════════
const _cjDel = () => firebase.firestore.FieldValue.delete();
const _cjNuevoIdStock = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

// op = { cotId?, ahora, fechaCaja, dolar, equipo, montos, cliente, vendedor,
//        formaPago, metodoCaja, regCaja, diasEspera, ajusteUsd,
//        usados: [{ id?, nombre, datos, precioArs, costoArs,
//                   doc: { marca, modelo, almacenamiento, imei, notas } }] }
// (1 o 2 usados: cada uno entra al stock por separado.)
// Devuelve { canjeId, stockUsadoId, stockUsadosIds, movId }. Si el equipo ya
// no está, tira un Error con .codigo = 'vendido' | 'no-existe' | 'canje-cambio'.
async function cjCerrarTx(dbx, op) {
  const canjeRef = op.cotId ? dbx.collection('canjes').doc(op.cotId) : dbx.collection('canjes').doc();
  const canjeId = canjeRef.id;
  const usados = op.usados.map(u => Object.assign({}, u, { id: u.id || _cjNuevoIdStock() + Math.random().toString(36).slice(2, 4) }));
  const ids = usados.map(u => u.id);
  const nombres = usados.map(u => u.nombre).join(' + ');
  const eqRef = op.equipo.stockId ? dbx.collection('stock').doc(op.equipo.stockId) : null;
  // 📱 Un equipo cargado "a mano" (no estaba en el stock): se da de alta YA
  // vendido, así queda en el registro de vendidos. Antes la venta quedaba
  // solo en el canje y en la caja (venta-control.js, Alan 20/12).
  const altaRef = eqRef ? null : dbx.collection('stock').doc(_cjNuevoIdStock() + 'v');
  const dif = Number(op.montos.diferenciaArs) || 0;
  const movRef = (op.regCaja && dif !== 0) ? dbx.collection('caja_movimientos').doc() : null;

  await dbx.runTransaction(async tx => {
    // ── 1) Todas las lecturas primero ──
    const eqSnap = eqRef ? await tx.get(eqRef) : null;
    const cjSnap = op.cotId ? await tx.get(canjeRef) : null;
    if (eqRef) {
      if (!eqSnap.exists) { const e = new Error('El equipo ya no está en el stock'); e.codigo = 'no-existe'; throw e; }
      if (eqSnap.data().vendido) { const e = new Error('El equipo ya se vendió'); e.codigo = 'vendido'; throw e; }
    }
    if (cjSnap && cjSnap.exists && cjSnap.data().estado !== 'cotizado') {
      const e = new Error('Esta cotización ya se cerró o se anuló'); e.codigo = 'canje-cambio'; throw e;
    }
    const eq = eqSnap ? eqSnap.data() : null;

    // ── 2) Escrituras ──
    if (eqRef) {
      // Los mismos campos que confirmSell() (app.js), más canjeId. El precio
      // no se toca: lo que se cobró de distinto queda en el canje.
      tx.update(eqRef, { vendido: true, fecha_venta: op.ahora, vendedor: op.vendedor, forma_pago: op.formaPago, canjeId });
    }
    if (altaRef) {
      const alta = {
        id: altaRef.id, marca: '', modelo: op.equipo.descripcion || 'Equipo', estado: '',
        precio: Math.round(op.montos.precioEquipoArs || 0), fecha: op.ahora,
        vendido: true, fecha_venta: op.ahora, vendedor: op.vendedor || null, forma_pago: op.formaPago || '',
        canjeId, origen: 'venta-canje',
      };
      if (op.cliente.nombre) alta.clienteNombre = op.cliente.nombre;
      if (op.cliente.dni) alta.clienteDni = op.cliente.dni;
      if (op.cliente.tel) alta.clienteTel = op.cliente.tel;
      tx.set(altaRef, alta);
    }
    // Cada usado, con los campos de savePhone() + canjeId. Además lo que ya
    // usa canje.js: origen 'canje', costo = lo que se tomó por ESE usado (la
    // ganancia al revenderlo sale bien) y el bloque `canje` (espera, IMEI,
    // reclamo).
    const dias = Number(op.diasEspera) || 0;
    usados.forEach(us => {
      const u = us.doc;
      const usadoDoc = {
        id: us.id, marca: u.marca, modelo: u.modelo, estado: 'Usado',
        precio: Math.round(us.precioArs), almacenamiento: u.almacenamiento || '', ram: '',
        imei: u.imei, notas: u.notas, ubicacion: 'Depósito', fecha: op.ahora, vendido: false,
        canjeId, origen: 'canje', costo: Math.round(us.costoArs || 0),
        canje: {
          cliente: op.cliente.nombre || '', dni: op.cliente.dni || '', tel: op.cliente.tel || '',
          valor: Math.round(us.costoArs || 0), fecha: op.ahora, venta: op.equipo.descripcion || '',
          imei: u.imei, canjeId,
        },
      };
      if (dias > 0) usadoDoc.canje.esperaHasta = new Date(Date.parse(op.ahora) + dias * 864e5).toISOString();
      tx.set(dbx.collection('stock').doc(us.id), usadoDoc);
    });

    // La caja: la diferencia (positiva = paga el cliente; negativa = se le da)
    if (movRef) {
      const ingreso = dif > 0;
      const mov = {
        tipo: ingreso ? 'ingreso' : 'egreso',
        categoria: ingreso ? 'Venta equipo' : 'Otro gasto',
        descripcion: ingreso
          ? `Plan canje: ${op.equipo.descripcion} · entregó ${nombres} (${cjArs(op.montos.tomaArs)})`
          : `Plan canje: saldo a favor del cliente · entregó ${nombres} por ${op.equipo.descripcion}`,
        monto: Math.abs(dif),
        metodoPago: op.metodoCaja,
        fecha: op.fechaCaja,
        createdAt: op.ahora,
        vendedor: op.vendedor || null,
        canjeId,
        montoEquipo: Math.round(op.montos.precioEquipoArs || 0),
        montoCanje: Math.round(op.montos.tomaArs || 0),
        canje: { equipo: nombres, imei: usados.map(u => u.doc.imei).join(' / '), valor: Math.round(op.montos.tomaArs || 0), destino: 'stock' },
        _sourceDevice: (typeof getDeviceId === 'function') ? getDeviceId() : null,
      };
      if (eqRef) mov.stockId = op.equipo.stockId;
      else if (altaRef) mov.stockId = altaRef.id;
      // Ganancia del equipo vendido (igual que la venta del Stock): el usado
      // queda como mercadería con su costo
      const costoEq = eq && Number(eq.costo) > 0 ? Number(eq.costo) : 0;
      if (ingreso && costoEq > 0) {
        mov.costoARSTotal = costoEq;
        mov.gananciaARS = Math.round(op.montos.precioEquipoArs || 0) - costoEq;
      }
      tx.set(movRef, mov);
    }

    // El canje, cerrado, con el dólar y los montos del momento
    const doc = {
      estado: 'cerrado',
      fecha: op.fechaCot || op.ahora,
      fechaCierre: op.ahora,
      vendedor: op.vendedor, dolar: op.dolar,
      // `usado` (el primero) queda por compatibilidad; `usados` tiene todos
      usado: usados[0].datos,
      usados: usados.map(u => u.datos),
      tomaUsd: op.montos.tomaUsd, tomaArs: Math.round(op.montos.tomaArs || 0), ajusteUsd: Number(op.ajusteUsd) || 0,
      equipo: altaRef ? Object.assign({}, op.equipo.datos, { stockId: altaRef.id, alta: true }) : op.equipo.datos,
      diferenciaUsd: op.montos.diferenciaUsd, diferenciaArs: dif,
      formaPago: op.formaPago,
      gananciaUsd: op.montos.gananciaUsd, costoEquipoUsd: op.montos.costoEquipoUsd, gastosUsd: op.montos.gastosUsd,
      cliente: { nombre: op.cliente.nombre || '', tel: op.cliente.tel || '', dni: op.cliente.dni || '' },
      stockUsadoId: ids[0],
      stockUsadosIds: ids,
      movimientoCajaId: movRef ? movRef.id : null,
      precioUsadoArs: Math.round(usados[0].precioArs),
      preciosUsadosArs: usados.map(u => Math.round(u.precioArs)),
    };
    tx.set(canjeRef, doc);
  });
  return { canjeId, stockUsadoId: ids[0], stockUsadosIds: ids, movId: movRef ? movRef.id : null, altaId: altaRef ? altaRef.id : null };
}

// Anular: devuelve el equipo al stock, borra el usado si no se vendió, hace
// el movimiento contrario en la caja y deja el canje anulado.
async function cjAnularTx(dbx, canjeId, op) {
  const canjeRef = dbx.collection('canjes').doc(canjeId);
  let res = null;
  await dbx.runTransaction(async tx => {
    const cjSnap = await tx.get(canjeRef);
    if (!cjSnap.exists) { const e = new Error('Ese canje no existe'); e.codigo = 'no-existe'; throw e; }
    const c = cjSnap.data();
    if (c.estado !== 'cerrado') { const e = new Error('Solo se anula un canje cerrado'); e.codigo = 'estado'; throw e; }
    const eqRef = c.equipo && c.equipo.stockId ? dbx.collection('stock').doc(c.equipo.stockId) : null;
    // Los usados (uno o dos; los canjes viejos tienen solo stockUsadoId)
    const ids = Array.isArray(c.stockUsadosIds) && c.stockUsadosIds.length ? c.stockUsadosIds : (c.stockUsadoId ? [c.stockUsadoId] : []);
    const usRefs = ids.map(id => dbx.collection('stock').doc(id));
    const movRef = c.movimientoCajaId ? dbx.collection('caja_movimientos').doc(c.movimientoCajaId) : null;
    const eqSnap = eqRef ? await tx.get(eqRef) : null;
    const usSnaps = [];
    for (const r of usRefs) usSnaps.push(await tx.get(r));
    const movSnap = movRef ? await tx.get(movRef) : null;
    if (usSnaps.some(x => x.exists && x.data().vendido)) {
      const e = new Error('Un usado de este canje ya se vendió: no se puede anular'); e.codigo = 'usado-vendido'; throw e;
    }
    if (eqSnap && eqSnap.exists) {
      // El que se dio de alta al cerrar (no estaba en el stock) se borra: si
      // volviera "a la venta", aparecería un equipo que el local no tiene
      if (eqSnap.data().origen === 'venta-canje') tx.delete(eqRef);
      else tx.update(eqRef, { vendido: false, fecha_venta: _cjDel(), vendedor: _cjDel(), forma_pago: _cjDel(), canjeId: _cjDel() });
    }
    usSnaps.forEach((x, i) => { if (x.exists) tx.delete(usRefs[i]); });
    let contraId = null;
    if (movSnap && movSnap.exists) {
      const m = movSnap.data();
      const contra = dbx.collection('caja_movimientos').doc();
      contraId = contra.id;
      const ingreso = m.tipo !== 'ingreso';
      tx.set(contra, {
        tipo: ingreso ? 'ingreso' : 'egreso',
        categoria: ingreso ? 'Otro ingreso' : 'Otro gasto',
        descripcion: `Anulación plan canje (${(c.usados || [c.usado]).filter(Boolean).map(u => u.modelo).join(' + ') || 'usado'})`,
        monto: Number(m.monto) || 0,
        metodoPago: m.metodoPago || 'Efectivo',
        fecha: op.fechaCaja, createdAt: op.ahora,
        canjeId, anulaMovId: movRef.id,
        vendedor: op.vendedor || null,
        _sourceDevice: (typeof getDeviceId === 'function') ? getDeviceId() : null,
      });
    }
    tx.update(canjeRef, { estado: 'anulado', fechaAnulacion: op.ahora, movimientoAnulacionId: contraId });
    res = { contraId, equipoStockId: eqRef ? eqRef.id : null, usadosBorrados: usSnaps.filter(x => x.exists).length, usadoBorrado: usSnaps.some(x => x.exists) };
  });
  return res;
}

// ══════════════════════════════════════════════════════════════
//  Pantalla
// ══════════════════════════════════════════════════════════════
const $cj = id => document.getElementById(id);
// El usado que se está editando en la tarjeta "Lo que entrega"
const cjU = () => CJ.usados[CJ.activo] || CJ.usados[0];
const _cjDuenoOn = () => typeof OWNER_MODE !== 'undefined' && OWNER_MODE;

function cjDolar() {
  const m = canjeNum(CJ.dolarManual);
  if (m >= 100) return m;
  return (typeof dolarBlue === 'number' && dolarBlue > 0) ? dolarBlue : 0;
}

function showApp() {
  $cj('login-screen').style.display = 'none';
  $cj('app').classList.remove('app-hidden');
  cjIniciar();
}

function cjIniciar() {
  initDarkMode();
  db = _fbInit();
  if (typeof aplicarRol === 'function') try { aplicarRol(); } catch (e) {}
  cjEnganchar();
  cjPintarFijos();
  window.addEventListener('dolar-actualizado', () => { cjPintarDolar(); cjActualizar(); if (_cjTabActual === 'precios') cjPintarPrecios(); });
  window.addEventListener('modo-dueno', () => { cjPintarDueno(); cjActualizar(); cjPintarTab(); });
  window.addEventListener('online', cjActualizar);
  window.addEventListener('offline', cjActualizar);
  if (typeof dolarIniciar === 'function') dolarIniciar();
  cjCargarConfig();
  cjEscucharLista();
  cjCargarStock();
  cjActualizar();
}

// Vendedores, formas de pago y el dólar manual: lo mismo que usa el Stock
// (config/appSettings). Mientras llega, lo guardado en este aparato.
async function cjCargarConfig() {
  const leer = (k, def) => { try { const v = JSON.parse(localStorage.getItem(k)); return Array.isArray(v) && v.length ? v : def; } catch { return def; } };
  CJ_SELLERS = leer('cel_sellers', []);
  CJ_PAYMENTS = leer('cel_payments', ['Efectivo', 'Transferencia', 'Tarjeta débito', 'Tarjeta crédito', 'MercadoPago']);
  cjPintarSelects();
  try {
    const s = await db.collection('config').doc('appSettings').get();
    if (s.exists) {
      const d = s.data();
      if (Array.isArray(d.sellers) && d.sellers.length) CJ_SELLERS = d.sellers;
      if (Array.isArray(d.payments) && d.payments.length) CJ_PAYMENTS = d.payments;
      if (d.dolarManual > 0) {
        try { localStorage.setItem('dolarManual', d.dolarManual); } catch {}
        if (typeof dolarManualAplicar === 'function') dolarManualAplicar(d.dolarManual);
      }
      cjPintarSelects();
    }
  } catch (e) { /* sin config: quedan los guardados */ }
  // Días de espera del usado (los mismos del canje de la venta: config/canje)
  try {
    const c = await db.collection('config').doc('canje').get();
    if (c.exists && Number(c.data().diasEspera) >= 0) CJ_DIAS_ESPERA = Number(c.data().diasEspera);
  } catch {}
}

function cjEscucharLista() {
  db.collection('config').doc('canjePrecios').onSnapshot(s => {
    CJ_LISTA = s.exists ? s.data() : null;
    CJ_LISTA_VER = CJ_LISTA ? (CJ_LISTA.actualizado || null) : null;
    if (!CJ_LISTA || !Array.isArray(CJ_LISTA.modelos) || !CJ_LISTA.modelos.length) CJ_LISTA = CJ_LISTA && CJ_LISTA.config ? CJ_LISTA : null;
    cjPintarSinLista();
    cjUsadoDeLaPagina();
    cjPintarModelo();
    cjActualizar();
    if (_cjTabActual === 'precios' && !_cjEditPrecios) cjPintarPrecios();
  }, e => { console.warn('[canje] lista de precios:', e && e.code); toast('No pude leer la lista de precios', 'error'); });
}

// ?usado=iPhone 12&bateria=85: viene de "Usados para cotizar" (lo que el cliente
// completó en la página, pagina-pedidos.js). Elige marca y modelo si está en la
// lista; si no, queda en "Otro" con el nombre puesto. Una sola vez.
let _cjUsadoPuesto = false;
function cjUsadoDeLaPagina() {
  if (_cjUsadoPuesto || !CJ_LISTA) return;
  _cjUsadoPuesto = true;
  const qs = new URLSearchParams(location.search), txt = String(qs.get('usado') || '').slice(0, 60), bat = Number(qs.get('bateria')) || 0;
  if (!txt || typeof pwModelo !== 'function' || cjU().tipo) return;
  const u = cjU(), busca = pwModelo(txt), m = (CJ_LISTA.modelos || []).find(x => {
    const marca = (CJ_TIPOS.find(t => t.k === x.tipo) || {}).marca || '';
    return busca.clave && pwModelo(x.modelo, marca).clave === busca.clave && (!busca.marca || !marca || busca.marca === marca);
  });
  if (m) { u.tipo = m.tipo; u.modelo = m.modelo; } else { u.tipo = 'otro'; u.otroModelo = txt; }
  if (bat && u.tipo === 'iphone') u.bateriaMala = bat < 90;
  cjPintarUsado();
}

// El stock sin vender: UNA lectura al abrir (no un listener: cupo)
async function cjCargarStock() {
  try {
    const s = await db.collection('stock').where('vendido', '==', false).get();
    CJ_STOCK = [];
    s.forEach(d => { const p = d.data(); if (!p.bloqueado) CJ_STOCK.push(Object.assign({}, p, { id: d.id })); });
  } catch (e) { console.warn('[canje] stock:', e && e.code); }
  // ?equipo=ID: viene del detalle de un equipo del Stock
  const pide = new URLSearchParams(location.search).get('equipo');
  if (pide && !CJ.equipo) {
    const p = CJ_STOCK.find(x => x.id === pide);
    if (p) cjElegirEquipo(p.id);
    else toast('Ese equipo ya no está disponible en el stock', 'error');
  }
  cjBuscar();
}

// ── Lo que se pinta una sola vez ──
function cjPintarFijos() {
  cjPintarUsado();
  cjPintarEquipo();
  cjPintarDolar();
  cjPintarDueno();
  cjPintarFiltroHist();
}
function cjPintarFiltroHist() {
  const f = $cj('cj-hist-filtro');
  if (f) f.innerHTML = [['todos', 'Todos'], ['cotizado', 'Cotizaciones'], ['cerrado', 'Cerrados'], ['anulado', 'Anulados']]
    .map(([k, l]) => `<button type="button" class="cj-chip${CJ_HIST_FILTRO === k ? ' cj-chip--on' : ''}" onclick="cjHistFiltro('${k}')">${l}</button>`).join('');
}

function cjEnganchar() {
  const en = (id, ev, fn) => { const el = $cj(id); if (el) el.addEventListener(ev, fn); };
  // Estos campos son del usado que se está editando (cjU)
  en('cj-piezas', 'change', e => { cjU().piezas = e.target.checked; cjActualizar(); });
  en('cj-arreglos', 'input', e => { cjU().arreglos = e.target.value; cjActualizar(); });
  en('cj-imei', 'input', e => { const u = cjU(); u.imei = e.target.value.replace(/\D/g, '').slice(0, 15); if (e.target.value !== u.imei) e.target.value = u.imei; cjPintarUsadosSel(); cjActualizar(); });
  ['cuenta', 'imei', 'dni'].forEach(k => en('cj-ctl-' + k, 'change', e => { cjU().controles[k] = e.target.checked; cjActualizar(); }));
  en('cj-dolar-manual', 'input', e => { CJ.dolarManual = e.target.value; cjPintarDolar(); cjActualizar(); });
  en('cj-buscar', 'input', cjBuscar);
  ['cj-cli-nombre', 'cj-cli-dni', 'cj-cli-tel', 'cj-vendedor', 'cj-pago', 'cj-reg-caja'].forEach(id => en(id, id === 'cj-reg-caja' || id === 'cj-vendedor' || id === 'cj-pago' ? 'change' : 'input', cjActualizar));
  en('cj-hist-buscar', 'input', cjPintarHistorial);
  en('cj-importar-file', 'change', cjImportarArchivo);
}

function cjPintarSelects() {
  const sel = (id, items, ph) => {
    const el = $cj(id); if (!el) return;
    const antes = el.value;
    el.innerHTML = `<option value="">${ph}</option>` + items.map(x => `<option value="${esc(x)}">${esc(x)}</option>`).join('');
    if (antes && items.includes(antes)) el.value = antes;
  };
  sel('cj-vendedor', CJ_SELLERS, 'Elegí…');
  sel('cj-pago', CJ_PAYMENTS, 'Elegí…');
}

function cjPintarSinLista() {
  const box = $cj('cj-sin-lista'); if (!box) return;
  if (CJ_LISTA && CJ_LISTA.config && Array.isArray(CJ_LISTA.modelos) && CJ_LISTA.modelos.length) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  box.innerHTML = `<b>Todavía no hay lista de precios.</b><br>
    Se carga una vez desde el archivo (TechPoint_canje_precios.json), en modo dueño.
    <button type="button" class="btn-primary cj-btn-ancho" onclick="cjImportar()">📥 Importar lista de precios</button>`;
}

const _cjChip = (on, txt, onclick) => `<button type="button" class="cj-chip${on ? ' cj-chip--on' : ''}" onclick="${onclick}">${esc(txt)}</button>`;

// ── Lo que entrega: 1 o 2 usados ──
// La tarjeta muestra UNO por vez (el activo); arriba se elige cuál o se suma
// el segundo. Así a 320px no hay dos formularios uno abajo del otro.
function cjPintarUsadosSel() {
  const el = $cj('cj-usados-sel'); if (!el) return;
  const n = CJ.usados.length;
  if (n === 1) {
    el.innerHTML = `<button type="button" class="cj-chip cj-chip--mas" onclick="cjAgregarUsado()">＋ Entrega otro usado más</button>`;
    return;
  }
  el.innerHTML = CJ.usados.map((u, i) => {
    const nom = cjNombreUsado(u, cjModeloDe(u, CJ_LISTA)) || 'sin elegir';
    return `<button type="button" class="cj-chip${CJ.activo === i ? ' cj-chip--on' : ''}" onclick="cjVerUsado(${i})">Usado ${i + 1}: ${esc(nom)}</button>`;
  }).join('') + `<button type="button" class="cj-chip cj-btn-peligro" onclick="cjQuitarUsado(${CJ.activo})">✕ Quitar usado ${CJ.activo + 1}</button>`;
}
function cjAgregarUsado() {
  if (CJ.usados.length >= CJ_MAX_USADOS) return;
  CJ.usados.push(cjUsadoVacio());
  CJ.activo = CJ.usados.length - 1;
  cjPintarUsado(); cjActualizar();
}
function cjVerUsado(i) {
  if (!CJ.usados[i]) return;
  CJ.activo = i;
  cjPintarUsado(); cjActualizar();
}
function cjQuitarUsado(i) {
  if (CJ.usados.length <= 1 || !CJ.usados[i]) return;
  const u = CJ.usados[i];
  if ((u.tipo || u.imei) && !confirm(`¿Quitar el usado ${i + 1}${u.tipo ? ' (' + (cjNombreUsado(u, cjModeloDe(u, CJ_LISTA)) || 'sin modelo') + ')' : ''}?`)) return;
  CJ.usados.splice(i, 1);
  CJ.activo = 0;
  cjPintarUsado(); cjActualizar();
}

// Repinta la tarjeta con los datos del usado activo
function cjPintarUsado() {
  cjPintarUsadosSel();
  cjPintarTipo(); cjPintarModelo(); cjPintarBateria(); cjPintarEstetica();
  const u = cjU();
  const v = (id, x) => { const el = $cj(id); if (el) el.value = x || ''; };
  const c = (id, x) => { const el = $cj(id); if (el) el.checked = !!x; };
  v('cj-arreglos', u.arreglos); v('cj-imei', u.imei);
  c('cj-piezas', u.piezas);
  ['cuenta', 'imei', 'dni'].forEach(k => c('cj-ctl-' + k, u.controles[k]));
  const t = $cj('cj-usado-titulo');
  if (t) t.textContent = CJ.usados.length > 1 ? `📱 Usado ${CJ.activo + 1} que entrega` : '📱 El usado que entrega';
}

function cjPintarTipo() {
  const el = $cj('cj-tipo'); if (!el) return;
  el.innerHTML = CJ_TIPOS.map(t => _cjChip(cjU().tipo === t.k, t.lbl, `cjSetTipo('${t.k}')`)).join('');
}
function cjSetTipo(k) {
  const u = cjU();
  if (u.tipo === k) return;
  u.tipo = k; u.modelo = ''; u.bateriaMala = null;   // la batería se pregunta distinto
  cjPintarTipo(); cjPintarModelo(); cjPintarBateria(); cjPintarUsadosSel(); cjActualizar();
}

function cjPintarModelo() {
  const box = $cj('cj-modelo-box'); if (!box) return;
  const u = cjU();
  if (!u.tipo) { box.innerHTML = ''; return; }
  if (u.tipo === 'otro') {
    box.innerHTML = `
      <div class="cj-grid2">
        <div class="fg"><label class="fl" for="cj-otro-modelo">Modelo</label>
          <input id="cj-otro-modelo" class="fi" type="text" value="${esc(u.otroModelo)}" placeholder="Ej: Xiaomi Redmi Note 12 128GB" autocomplete="off"></div>
        <div class="fg"><label class="fl" for="cj-otro-venta">A cuánto lo vendo</label>
          <input id="cj-otro-venta" class="fi" type="text" inputmode="decimal" value="${esc(u.otroVenta)}" placeholder="USD o $" autocomplete="off">
          <div class="cj-conv" id="cj-otro-venta-conv"></div></div>
      </div>`;
    $cj('cj-otro-modelo').addEventListener('input', e => { cjU().otroModelo = e.target.value; cjPintarUsadosSel(); cjActualizar(); });
    $cj('cj-otro-venta').addEventListener('input', e => { cjU().otroVenta = e.target.value; cjActualizar(); });
    return;
  }
  const modelos = (CJ_LISTA && Array.isArray(CJ_LISTA.modelos) ? CJ_LISTA.modelos : [])
    .filter(m => m.tipo === u.tipo).slice()
    .sort((a, b) => String(a.modelo).localeCompare(String(b.modelo), 'es', { numeric: true }));
  if (!modelos.length) { box.innerHTML = '<div class="cj-nota">No hay modelos de esta marca en la lista.</div>'; return; }
  const m = modelos.find(x => x.modelo === u.modelo);
  box.innerHTML = `
    <div class="fg"><label class="fl" for="cj-modelo">Modelo</label>
      <select id="cj-modelo" class="fs">
        <option value="">Elegí el modelo…</option>
        ${modelos.map(x => `<option value="${esc(x.modelo)}"${x.modelo === u.modelo ? ' selected' : ''}>${esc(x.modelo)}${x.confirmado === false ? ' ⚠️' : ''}</option>`).join('')}
      </select></div>
    ${m && m.confirmado === false ? `<div class="cj-aviso-chico">⚠️ Precio sin confirmar${m.origen ? ` (${esc(m.origen)})` : ''}</div>` : ''}`;
  $cj('cj-modelo').addEventListener('change', e => { cjU().modelo = e.target.value; cjPintarModelo(); cjPintarUsadosSel(); cjActualizar(); });
}

function cjPintarBateria() {
  const el = $cj('cj-bateria'); if (!el) return;
  const u = cjU();
  const ios = u.tipo === 'iphone';
  const [bien, mal] = ios ? ['90% o más', 'Menos de 90%'] : ['Dura bien', 'Hay que cambiarla'];
  el.innerHTML = _cjChip(u.bateriaMala === false, bien, 'cjSetBateria(false)') + _cjChip(u.bateriaMala === true, mal, 'cjSetBateria(true)');
}
function cjSetBateria(v) { cjU().bateriaMala = v; cjPintarBateria(); cjActualizar(); }

function cjPintarEstetica() {
  const el = $cj('cj-estetica'); if (!el) return;
  el.innerHTML = CJ_ESTETICA.map(e => _cjChip(cjU().estetica === e.k, e.lbl, `cjSetEstetica('${e.k}')`)).join('');
}
function cjSetEstetica(k) { cjU().estetica = k; cjPintarEstetica(); cjActualizar(); }

function cjAjuste(paso) {
  CJ.ajuste = (Number(CJ.ajuste) || 0) + paso;
  cjActualizar();
}

// ── Dólar ──
function cjPintarDolar() {
  const val = $cj('cj-dolar-val'), txt = $cj('cj-dolar-txt'), auto = $cj('cj-dolar-auto');
  if (!val) return;
  const manual = canjeNum(CJ.dolarManual) >= 100;
  const info = (typeof dolarInfo !== 'undefined') ? dolarInfo : { valor: null };
  val.textContent = cjDolar() > 0 ? cjArs(cjDolar()) : '$ –';
  txt.textContent = manual ? 'Valor a mano, solo para esta cotización'
    : (typeof dolarTexto === 'function' ? dolarTexto(info) : '');
  txt.classList.toggle('cj-rojo', !manual && !!(info.sinActualizar || !(info.valor > 0)));
  if (auto) auto.classList.toggle('hidden', !manual);
}
function cjDolarAuto() {
  CJ.dolarManual = '';
  const i = $cj('cj-dolar-manual'); if (i) i.value = '';
  cjPintarDolar(); cjActualizar();
}

// ── El equipo que se lleva ──
function cjBuscar() {
  const box = $cj('cj-resultados'); if (!box) return;
  const q = _cjNormTxt(($cj('cj-buscar') || {}).value || '');
  const dolar = cjDolar();
  if (!q) { box.innerHTML = ''; return; }
  const pal = q.split(' ').filter(Boolean);
  const res = CJ_STOCK.filter(p => {
    const t = _cjNormTxt([p.marca, p.modelo, p.almacenamiento, p.estado, p.color].join(' '));
    return pal.every(w => t.includes(w));
  }).slice(0, 12);
  if (!res.length) { box.innerHTML = '<div class="cj-nota">No hay equipos sin vender que coincidan.</div>'; return; }
  box.innerHTML = res.map(p => {
    const ars = cjPrecioArsStock(p, dolar);
    return `<button type="button" class="cj-res" onclick="cjElegirEquipo('${esc(p.id)}')">
      <span class="cj-res-main">${esc(cjDescStock(p))}<small>${esc(p.estado || '')}${p.reservado ? ' · reservado' : ''}</small></span>
      <span class="cj-res-precio">${cjArs(ars)}<small>${dolar > 0 ? cjUsd(ars / dolar) : ''}</small></span>
    </button>`;
  }).join('');
}

function cjElegirEquipo(id) {
  const p = CJ_STOCK.find(x => x.id === id);
  if (!p) return;
  const dolar = cjDolar();
  CJ.equipo = { stockId: p.id, descripcion: cjDescStock(p), precioArs: cjPrecioArsStock(p, dolar),
                costoArs: Number(p.costo) > 0 ? Number(p.costo) : 0, manual: false };
  CJ.precioEquipo = '';
  // El costo que ya está cargado en el stock, para la ganancia (el dueño lo
  // puede cambiar). Sin dólar no se pasa.
  if (CJ.equipo.costoArs > 0 && !CJ.costoEquipo) CJ.costoEquipo = String(CJ.equipo.costoArs);
  cjPintarEquipo(); cjPintarDueno(); cjActualizar();
}
function cjOtroEquipo() {
  CJ.equipo = { stockId: null, descripcion: '', precioArs: 0, costoArs: 0, manual: true };
  CJ.precioEquipo = '';
  cjPintarEquipo(); cjActualizar();
}
// 📱 Escrito a mano: ¿es un equipo del stock? (venta-control.js). Si lo es,
// hay que elegirlo; si no, al cerrar se da de alta ya vendido.
function cjEqCandidatos() {
  if (!CJ.equipo || !CJ.equipo.manual || CJ.equipo.noEsDelStock || typeof vcCandidatos !== 'function') return [];
  return vcCandidatos({ modelo: CJ.equipo.descripcion || '' }, CJ_STOCK).lista;
}
function cjEqSugerir(fuerte) {
  const box = $cj('cj-eq-sug');
  if (!box) return [];
  const lista = cjEqCandidatos();
  if (!lista.length) { box.innerHTML = ''; return lista; }
  const dolar = cjDolar();
  box.innerHTML = `<div class="vc-sug${fuerte ? ' vc-sug--fuerte' : ''}">
    <b>📱 ${lista.length === 1 ? 'Hay uno así' : 'Hay ' + lista.length + ' así'} en el stock: ¿es ${lista.length === 1 ? 'este' : 'alguno de estos'}?</b>
    ${lista.slice(0, 6).map(p => `<button type="button" class="vc-sug-eq" onclick="cjElegirEquipo('${esc(p.id)}')"><span>${esc(cjDescStock(p))}</span>
      <small>${esc([p.estado, p.imei ? 'IMEI …' + String(p.imei).slice(-5) : '', cjArs(cjPrecioArsStock(p, dolar))].filter(Boolean).join(' · '))}</small></button>`).join('')}
    <button type="button" class="vc-sug-otro" onclick="cjEqNoEsDelStock()">No es ninguno: es otro equipo (se carga como vendido)</button>
  </div>`;
  return lista;
}
function cjEqNoEsDelStock() {
  if (CJ.equipo) CJ.equipo.noEsDelStock = true;
  const box = $cj('cj-eq-sug'); if (box) box.innerHTML = '';
}
function cjSacarEquipo() {
  CJ.equipo = null; CJ.precioEquipo = '';
  cjPintarEquipo(); cjActualizar();
}

function cjPintarEquipo() {
  const box = $cj('cj-equipo-elegido'), buscar = $cj('cj-equipo-buscar');
  if (!box) return;
  if (!CJ.equipo) { box.innerHTML = ''; if (buscar) buscar.classList.remove('hidden'); return; }
  if (buscar) buscar.classList.add('hidden');
  const e = CJ.equipo;
  box.innerHTML = `
    <div class="cj-elegido">
      ${e.manual ? `<div class="fg"><label class="fl" for="cj-eq-nombre">Equipo</label>
        <input id="cj-eq-nombre" class="fi" type="text" value="${esc(e.descripcion)}" placeholder="Ej: iPhone 15 Pro 128GB" autocomplete="off"></div>
        <div id="cj-eq-sug"></div>`
        : `<div class="cj-elegido-nombre">${esc(e.descripcion)}<small>En el stock: ${cjArs(e.precioArs)}</small></div>`}
      <div class="fg"><label class="fl" for="cj-eq-precio">${e.manual ? 'Precio' : 'Precio para esta operación (no cambia el stock)'}</label>
        <input id="cj-eq-precio" class="fi" type="text" inputmode="decimal" value="${esc(CJ.precioEquipo)}" placeholder="${e.manual ? 'USD o $' : esc(cjArs(e.precioArs))}" autocomplete="off">
        <div class="cj-conv" id="cj-eq-precio-conv"></div></div>
      <button type="button" class="btn-secondary cj-btn-chico" onclick="cjSacarEquipo()">Cambiar equipo</button>
    </div>`;
  if (e.manual) $cj('cj-eq-nombre').addEventListener('input', ev => { CJ.equipo.descripcion = ev.target.value; CJ.equipo.noEsDelStock = false; cjActualizar(); cjEqSugerir(); });
  if (e.manual) cjEqSugerir();
  $cj('cj-eq-precio').addEventListener('input', ev => { CJ.precioEquipo = ev.target.value; cjActualizar(); });
}

// ── Modo dueño: costos y ganancia. SOLO se arma con el PIN puesto: sin él,
// no hay nada de esto en la página (ni escondido). ──
function cjPintarDueno() {
  const box = $cj('cj-dueno'); if (!box) return;
  if (!_cjDuenoOn()) { box.innerHTML = ''; box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  box.innerHTML = `
    <h2 class="cj-h2">🔓 Ganancia (solo vos)</h2>
    <div class="cj-grid2">
      <div class="fg"><label class="fl" for="cj-costo-eq">Costo del equipo que vendo</label>
        <input id="cj-costo-eq" class="fi" type="text" inputmode="decimal" value="${esc(CJ.costoEquipo)}" placeholder="USD o $" autocomplete="off">
        <div class="cj-conv" id="cj-costo-eq-conv"></div></div>
      <div class="fg"><label class="fl" for="cj-gastos">Otros gastos</label>
        <input id="cj-gastos" class="fi" type="text" inputmode="decimal" value="${esc(CJ.gastos)}" placeholder="Comisión, envío, regalo" autocomplete="off">
        <div class="cj-conv" id="cj-gastos-conv"></div></div>
    </div>
    <div id="cj-dueno-res"></div>`;
  $cj('cj-costo-eq').addEventListener('input', e => { CJ.costoEquipo = e.target.value; cjActualizar(); });
  $cj('cj-gastos').addEventListener('input', e => { CJ.gastos = e.target.value; cjActualizar(); });
}

function cjPintarDuenoRes(cot) {
  const box = $cj('cj-dueno-res'); if (!box || !_cjDuenoOn()) return;
  const r = cot && cot.r;
  if (!r) { box.innerHTML = '<div class="cj-nota">Completá el usado para ver la ganancia.</div>'; return; }
  const fila = (lbl, v, nota) => `<div class="cj-fila"><span>${lbl}${nota ? `<small>${nota}</small>` : ''}</span><b class="${v !== null && v < 0 ? 'cj-rojo' : ''}">${v === null ? '–' : cjUsdSig(v)}</b></div>`;
  const avisos = [];
  if (r.gananciaTotal !== null && r.gananciaTotal < 0) avisos.push('⚠️ Con esta operación perdés plata');
  const varios = cot.items.length > 1;
  // El tope del mayorista es de cada iPhone (no de la suma)
  cot.items.forEach((x, i) => {
    if (x.r.topeMayorista !== null && x.r.toma > x.r.topeMayorista) avisos.push(`⚠️ ${varios ? `El usado ${i + 1} (${x.nombre})` : 'El usado'} te sale más caro que en el mayorista (tope ${cjUsd(x.r.topeMayorista)})`);
  });
  box.innerHTML = `
    ${fila('Ganancia total', r.gananciaTotal)}
    ${fila('Del equipo que vendés', r.gananciaEquipo, r.gananciaEquipo === null ? 'falta el costo' : '')}
    ${fila(varios ? 'De los usados al revenderlos' : 'Del usado al revenderlo', r.gananciaUsado, 'se cobra recién cuando lo revendés')}
    ${varios ? cot.items.map((x, i) => fila(`· Usado ${i + 1}: ${esc(x.nombre)}`, x.r.gananciaUsado)).join('') : ''}
    ${cot.items.map((x, i) => x.r.topeMayorista !== null ? fila(varios ? `Tope mayorista usado ${i + 1}` : 'Tope (costo mayorista)', x.r.topeMayorista) : '').join('')}
    ${avisos.map(a => `<div class="cj-alerta">${esc(a)}</div>`).join('')}`;
}

// ── Todo lo que cambia con cada tecla ──
// A cuánto entra cada usado al stock, en pesos: el escrito o, si no lo
// tocaron, el precio de venta de la lista
function cjPreciosUsados(st, cot, dolar) {
  return st.usados.map((u, i) => {
    if (u.precioTocado) {
      const n = canjeNum(u.precioVenta);
      return n >= 10000 ? n : (n > 0 && dolar >= 100 ? Math.round(n * dolar) : 0);
    }
    const x = cot && cot.items && cot.items[i];
    return x && x.d && x.d.venta > 0 ? (cjArsDe(x.d.venta, dolar, CJ_LISTA && CJ_LISTA.config) || 0) : 0;
  });
}

function cjExtraCerrar(dolar, cot) {
  const v = id => String(($cj(id) || {}).value || '').trim();
  return {
    nombre: v('cj-cli-nombre'), dni: v('cj-cli-dni'), tel: v('cj-cli-tel'),
    vendedor: v('cj-vendedor'), pago: v('cj-pago'),
    regCaja: !!($cj('cj-reg-caja') || {}).checked,
    preciosUsados: cjPreciosUsados(CJ, cot || cjCotizar(CJ, CJ_LISTA, dolar), dolar),
  };
}

// Los campos "a cuánto se vende" de cada usado (en Cerrar canje). Se rearman
// solo si cambió cuántos son o cuáles: si no, se perdería lo que se escribe.
let _cjPreciosFirma = '';
function cjPintarPreciosUsados(cot, dolar) {
  const box = $cj('cj-precios-usados'); if (!box) return;
  const varios = CJ.usados.length > 1;
  const firma = CJ.usados.length + '|' + cot.items.map(x => x.nombre).join('|');
  if (firma !== _cjPreciosFirma) {
    _cjPreciosFirma = firma;
    box.innerHTML = CJ.usados.map((u, i) => `
      <div class="fg">
        <label class="fl" for="cj-precio-usado-${i}">A cuánto se vende ${varios ? `el usado ${i + 1}${cot.items[i].nombre ? ' (' + esc(cot.items[i].nombre) + ')' : ''}` : 'el usado'} (en el stock)</label>
        <input id="cj-precio-usado-${i}" class="fi" type="text" inputmode="decimal" autocomplete="off" oninput="cjPrecioUsadoSet(${i}, this.value)">
        <div class="cj-conv" id="cj-precio-usado-conv-${i}"></div>
      </div>`).join('');
  }
  const precios = cjPreciosUsados(CJ, cot, dolar);
  CJ.usados.forEach((u, i) => {
    const inp = $cj('cj-precio-usado-' + i);
    if (inp && !u.precioTocado) inp.value = precios[i] ? String(precios[i]) : '';
    const conv = $cj('cj-precio-usado-conv-' + i);
    if (conv) conv.textContent = precios[i] > 0 ? `${cjArs(precios[i])}${dolar > 0 ? ' · ' + cjUsd(precios[i] / dolar) : ''}` : '';
  });
}
function cjPrecioUsadoSet(i, valor) {
  const u = CJ.usados[i]; if (!u) return;
  u.precioVenta = valor; u.precioTocado = true;
  cjActualizar();
}

function cjActualizar() {
  if (typeof document === 'undefined' || !$cj('cj-barra-toma')) return;
  const dolar = cjDolar();
  const cot = cjCotizar(CJ, CJ_LISTA, dolar);
  const r = cot.r;
  const set = (id, t) => { const el = $cj(id); if (el) el.textContent = t; };

  // Barra fija
  const barra = $cj('cj-barra');
  if (!r) {
    set('cj-barra-toma', 'USD –');
    set('cj-barra-sub', 'Falta elegir: ' + cot.falta.join(', '));
  } else if (!r.conviene) {
    const no = cjNoConvienen(cot);
    set('cj-barra-toma', cot.items.length > 1 && no.length ? `El usado ${no.map(i => i + 1).join(' y ')} no conviene tomarlo` : 'No conviene tomarlo');
    set('cj-barra-sub', 'Con estos descuentos la toma da 0');
  } else {
    set('cj-barra-toma', `${cot.items.length > 1 ? `Los ${cot.items.length} usados: ` : 'Lo tomamos en '}${cjUsd(r.toma)} / ${cjArs(r.tomaArs)}`);
    const sen = cjSentido(r);
    set('cj-barra-sub', (sen === null ? 'Elegí el equipo que se lleva'
      : sen === 'paga' ? `Paga ${cjUsd(r.diferencia)} / ${cjArs(r.diferenciaArs)}`
      : sen === 'favor' ? `Saldo a su favor ${cjUsd(-r.diferencia)} / ${cjArs(r.diferenciaArs === null ? null : -r.diferenciaArs)}`
      : 'Mano a mano, sin diferencia') + (CJ.ajuste ? ` · regateo ${CJ.ajuste > 0 ? '+' : '−'}${Math.abs(CJ.ajuste)}` : ''));
  }
  if (barra) barra.classList.toggle('cj-barra--no', !!(r && !r.conviene));

  // Conversiones al lado de los montos
  set('cj-arreglos-conv', cjConversion(cjU().arreglos, dolar));
  set('cj-otro-venta-conv', cjConversion(cjU().otroVenta, dolar));
  set('cj-eq-precio-conv', cjConversion(CJ.precioEquipo, dolar));
  set('cj-costo-eq-conv', cjConversion(CJ.costoEquipo, dolar));
  set('cj-gastos-conv', cjConversion(CJ.gastos, dolar));
  const ie = typeof imeiEstado === 'function' ? imeiEstado(cjU().imei) : { msg: '' };
  set('cj-imei-est', ie.msg || '');

  // Precio de venta de cada usado: el de la lista en pesos, salvo que lo toquen
  cjPintarPreciosUsados(cot, dolar);
  const extra = cjExtraCerrar(dolar, cot);

  // Mensaje
  const msg = cjMensaje(CJ, cot, CJ_LISTA);
  set('cj-mensaje', msg || (r && !r.conviene ? 'No conviene tomarlo.' : (CJ.usados.length > 1 ? 'Completá los usados para armar el mensaje.' : 'Completá el usado para armar el mensaje.')));
  ['cj-copiar', 'cj-wa', 'cj-guardar'].forEach(id => { const b = $cj(id); if (b) b.disabled = !msg; });

  cjPintarDuenoRes(cot);
  cjPintarReabierta(cot);

  // Cerrar
  const falta = cjFaltaCerrar(CJ, cot, extra);
  if (typeof navigator !== 'undefined' && navigator.onLine === false) falta.unshift('conexión a internet (sin internet no se puede cerrar: el equipo podría venderse dos veces)');
  const fb = $cj('cj-faltan');
  if (fb) fb.innerHTML = falta.length ? 'Falta: ' + falta.map(esc).join(' · ') : '';
  const bc = $cj('cj-cerrar');
  if (bc) bc.disabled = !!falta.length || _cjCerrando;
}

// Cotización reabierta: si cambió el dólar o la lista, el valor viejo y el nuevo
function cjPintarReabierta(cot) {
  const box = $cj('cj-reabierta'); if (!box) return;
  const v = CJ.reabierta;
  if (!v) { box.classList.add('hidden'); return; }
  const r = cot && cot.r;
  const cambio = r && (Math.abs((v.tomaUsd || 0) - r.toma) > 0.004 || (v.tomaArs || 0) !== (r.tomaArs || 0) || (v.dolar || 0) !== (cot.d.dolar || 0));
  box.classList.remove('hidden');
  box.innerHTML = cambio
    ? `Cotización guardada: ${cjUsd(v.tomaUsd)} / ${cjArs(v.tomaArs)} (dólar ${cjArs(v.dolar)}).<br><b>Ahora: ${cjUsd(r.toma)} / ${cjArs(r.tomaArs)}</b> (dólar ${cjArs(cot.d.dolar)}).`
    : 'Cotización guardada reabierta: el valor no cambió.';
}

// ── Mensaje ──
function cjMensajeActual() {
  return cjMensaje(CJ, cjCotizar(CJ, CJ_LISTA, cjDolar()), CJ_LISTA);
}
async function cjCopiar() {
  const m = cjMensajeActual(); if (!m) return;
  try { await navigator.clipboard.writeText(m); toast('📋 Mensaje copiado', 'success'); }
  catch { toast('No pude copiar: mantené apretado el texto', 'error'); }
}
function cjWhatsApp() {
  const m = cjMensajeActual(); if (!m) return;
  const url = 'https://wa.me/?text=' + encodeURIComponent(m);
  if (typeof waAbrir === 'function') waAbrir(url); else window.open(url, '_blank');
}

// Lo que se guarda del usado y del equipo (cotización o cierre)
function cjDatosParaGuardar(cot) {
  const d = cot.d;
  const ajuste = Number(CJ.ajuste) || 0;
  // Uno por usado. Con uno solo queda igual que antes (tomaUsd con el
  // regateo adentro); con dos, cada uno con lo suyo y el total va aparte.
  const usados = cot.items.map(x => {
    const u = x.u;
    const dat = {
      tipo: u.tipo, modelo: x.nombre, imei: u.imei || '',
      bateriaMala: !!u.bateriaMala, piezas: !!u.piezas, estetica: u.estetica,
      arreglosUsd: x.d.arreglos, ajusteUsd: cot.items.length === 1 ? ajuste : 0,
      tomaUsd: x.r.toma, tomaArs: x.r.tomaArs,
    };
    if (u.tipo === 'otro') dat.ventaUsd = x.d.venta;
    return dat;
  });
  const equipo = CJ.equipo ? {
    stockId: CJ.equipo.stockId || null, descripcion: CJ.equipo.descripcion || '',
    precioArs: cjPrecioEquipoArs(CJ, d.dolar), precioUsd: d.precioEquipo,
  } : null;
  return { usados, usado: usados[0], equipo, ajusteUsd: ajuste };
}

async function cjGuardarCotizacion() {
  const cot = cjCotizar(CJ, CJ_LISTA, cjDolar());
  if (!cot.r || !cot.r.conviene) { toast('No conviene tomarlo: no se guarda', 'error'); return; }
  const { usados, usado, equipo, ajusteUsd } = cjDatosParaGuardar(cot);
  const x = cjExtraCerrar(cot.d.dolar, cot);
  const doc = {
    estado: 'cotizado', fecha: new Date().toISOString(), vendedor: x.vendedor || '', dolar: cot.d.dolar,
    usado, usados, tomaUsd: cot.r.toma, tomaArs: cot.r.tomaArs, ajusteUsd, equipo,
    diferenciaUsd: cot.r.diferencia, diferenciaArs: cot.r.diferenciaArs, formaPago: x.pago || '',
    cliente: { nombre: x.nombre, tel: x.tel, dni: x.dni },
  };
  // La ganancia solo se guarda si la vio el dueño
  if (_cjDuenoOn()) Object.assign(doc, { gananciaUsd: cot.r.gananciaTotal, costoEquipoUsd: cot.d.costoEquipo || null, gastosUsd: cot.d.gastos || null });
  const btn = $cj('cj-guardar'); if (btn) btn.disabled = true;
  try {
    if (CJ.cotId) await db.collection('canjes').doc(CJ.cotId).set(doc);
    else { const ref = db.collection('canjes').doc(); await ref.set(doc); CJ.cotId = ref.id; }
    CJ.reabierta = { tomaUsd: cot.r.toma, tomaArs: cot.r.tomaArs, dolar: cot.d.dolar };
    toast('💾 Cotización guardada', 'success');
  } catch (e) {
    console.warn('[canje] guardar cotización:', e && e.code);
    toast('No se pudo guardar — revisá la conexión', 'error');
  } finally { cjActualizar(); }
}

// ── Cerrar ──
// Marca y modelo de un usado para el stock ("iPhone 14 Pro 128GB" →
// iPhone / 14 Pro / 128GB; "Otro": la primera palabra es la marca)
function cjUsadoParaStock(u, nombre) {
  const marca = (CJ_TIPOS.find(t => t.k === u.tipo) || {}).marca || '';
  const partes = cjModeloPartes(nombre, marca);
  let marcaDoc = marca, modeloDoc = partes.modelo;
  if (u.tipo === 'otro') {
    const pal = partes.modelo.split(' ');
    marcaDoc = typeof marcaCanon === 'function' ? marcaCanon(pal[0]) : pal[0];
    modeloDoc = pal.slice(1).join(' ') || partes.modelo;
  }
  return { marca: marcaDoc, modelo: modeloDoc, almacenamiento: partes.almacenamiento };
}

async function cjCerrar() {
  if (_cjCerrando) return;                       // doble toque
  // 📱 Escrito a mano pero está en el stock: hay que elegirlo
  if (cjEqCandidatos().length) {
    cjEqSugerir(true);
    $cj('cj-eq-sug')?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    toast('Ese equipo puede estar en el stock: elegilo, o tocá "No es ninguno"', 'error');
    return;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    toast('Sin internet no se puede cerrar: el equipo podría venderse dos veces', 'error'); return;
  }
  const dolar = cjDolar();
  const cot = cjCotizar(CJ, CJ_LISTA, dolar);
  const x = cjExtraCerrar(dolar, cot);
  const falta = cjFaltaCerrar(CJ, cot, x);
  if (falta.length) { toast('Falta: ' + falta[0], 'error'); return; }
  const r = cot.r;
  const { usados, equipo, ajusteUsd } = cjDatosParaGuardar(cot);
  const varios = usados.length > 1;
  const dif = r.diferenciaArs || 0;
  const metodoCaja = cjMetodoCaja(x.pago);
  const resumen = [
    `🔄 Cerrar plan canje`, '',
    ...cot.items.map((it, i) => `Entrega${varios ? ` (${i + 1})` : ''}: ${it.nombre} — ${cjUsd(it.r.toma)} / ${cjArs(it.r.tomaArs)}`),
    ...(varios ? [`Total por los usados: ${cjUsd(r.toma)} / ${cjArs(r.tomaArs)}`] : []),
    `Se lleva: ${equipo.descripcion} — ${cjUsd(equipo.precioUsd)} / ${cjArs(cjArsDe(equipo.precioUsd, dolar, CJ_LISTA.config))}`,
    dif > 0 ? `Paga: ${cjArs(dif)} (${x.pago})` : dif < 0 ? `Se le da: ${cjArs(-dif)} (${x.pago})` : 'Mano a mano, sin diferencia',
    ...cot.items.map((it, i) => `${varios ? `El usado ${i + 1}` : 'El usado'} entra al stock a ${cjArs(x.preciosUsados[i])}`),
    CJ_DIAS_ESPERA > 0 ? `(en espera ${CJ_DIAS_ESPERA} días antes de venderlo)` : null,
    x.regCaja && dif !== 0 ? `Caja: ${dif > 0 ? 'ingreso' : 'egreso'} de ${cjArs(Math.abs(dif))} en ${metodoCaja}` : 'No se anota en la caja',
    '', '¿Confirmás?',
  ].filter(l => l !== null).join('\n');
  if (!confirm(resumen)) return;

  _cjCerrando = true;
  const btn = $cj('cj-cerrar');
  const txt = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = '⏳ Guardando…'; }
  try {
    // Antes de la transacción: ¿hay otro equipo sin vender con alguno de esos IMEI?
    for (const u of usados) {
      const imei = String(u.imei).replace(/\D/g, '');
      const dup = await db.collection('stock').where('imei', '==', imei).get();
      if (dup.docs.some(d => !d.data().vendido)) {
        toast(`Ya hay un equipo sin vender con el IMEI ${imei} en el stock`, 'error'); return;
      }
    }
    // Lo que costó cada usado: lo que se tomó por él. El regateo (que va sobre
    // el total) se le carga al primero, así la suma da lo que se tomó.
    const costos = cot.items.map(it => it.r.tomaArs || 0);
    if (varios) costos[0] += (r.tomaArs || 0) - costos.reduce((a, b) => a + b, 0);
    const ahora = new Date().toISOString();
    const op = {
      cotId: CJ.cotId, ahora, fechaCaja: typeof todayAR === 'function' ? todayAR() : ahora.slice(0, 10),
      dolar, vendedor: x.vendedor, formaPago: x.pago, metodoCaja, regCaja: x.regCaja,
      diasEspera: CJ_DIAS_ESPERA, ajusteUsd,
      cliente: { nombre: x.nombre, dni: x.dni, tel: x.tel },
      equipo: { stockId: equipo.stockId, descripcion: equipo.descripcion, datos: equipo },
      montos: {
        tomaUsd: r.toma, tomaArs: r.tomaArs, diferenciaUsd: r.diferencia, diferenciaArs: dif,
        precioEquipoArs: cjArsDe(equipo.precioUsd, dolar, CJ_LISTA.config),
        gananciaUsd: _cjDuenoOn() ? r.gananciaTotal : null,
        costoEquipoUsd: _cjDuenoOn() ? (cot.d.costoEquipo || null) : null,
        gastosUsd: _cjDuenoOn() ? (cot.d.gastos || null) : null,
      },
      usados: cot.items.map((it, i) => {
        const imei = String(it.u.imei).replace(/\D/g, '');
        const arreglos = canjeNum(it.u.arreglos) > 0 ? `Arreglos pendientes: ${cjUsd(it.d.arreglos)}` : '';
        return {
          nombre: it.nombre, datos: usados[i], precioArs: x.preciosUsados[i], costoArs: costos[i],
          doc: Object.assign(cjUsadoParaStock(it.u, it.nombre), {
            imei,
            notas: ['Ingresó por plan canje' + (varios ? ` (junto con ${cot.items.filter((o, k) => k !== i).map(o => o.nombre).join(', ')})` : ''),
                    arreglos, it.u.piezas ? 'Tiene piezas cambiadas' : ''].filter(Boolean).join(' · '),
          }),
        };
      }),
    };
    const res = await cjCerrarTx(db, op);
    const nombres = cot.items.map(it => it.nombre).join(' + ');
    // Actividad: SIN datos del cliente
    db.collection('actividad').add({
      tipo: 'venta',
      desc: `Plan canje: ${equipo.descripcion} · entró ${nombres}`,
      tecnico: x.vendedor || null, repairId: null,
      extra: { canjeId: res.canjeId, stockId: equipo.stockId || null, stockUsadoId: res.stockUsadoId, stockUsadosIds: res.stockUsadosIds, movId: res.movId, diferenciaArs: dif },
      fecha: ahora,
    }).catch(() => {});
    if (typeof movStock === 'function') {
      if (equipo.stockId) movStock({ tipo: 'equipo', id: equipo.stockId, doc: { marca: '', modelo: equipo.descripcion }, cant: -1, motivo: 'venta', movId: res.movId, detalle: 'plan canje' });
      // El que no estaba en el stock: entra y sale en el mismo momento
      if (res.altaId) {
        movStock({ tipo: 'equipo', id: res.altaId, doc: { marca: '', modelo: equipo.descripcion }, cant: 1, motivo: 'alta', detalle: 'se cargó al venderlo en un plan canje (no estaba en el stock)' });
        movStock({ tipo: 'equipo', id: res.altaId, doc: { marca: '', modelo: equipo.descripcion }, cant: -1, motivo: 'venta', movId: res.movId, detalle: 'plan canje' });
      }
      res.stockUsadosIds.forEach((id, i) => movStock({ tipo: 'equipo', id, doc: { marca: op.usados[i].doc.marca, modelo: op.usados[i].doc.modelo }, cant: 1, motivo: 'alta', detalle: 'plan canje' }));
    }
    toast(`✅ Canje cerrado: ${varios ? 'los usados entraron' : 'el usado entró'} al stock` + (res.movId ? ' y la diferencia a la caja' : ''), 'success');
    CJ_STOCK = CJ_STOCK.filter(p => p.id !== equipo.stockId);
    cjNueva(true);
  } catch (e) {
    // Sin datos del cliente en el aviso ni en la consola
    console.warn('[canje] cerrar:', e && (e.codigo || e.code));
    const msg = e && e.codigo === 'vendido' ? 'Ese equipo ya se vendió recién: no se cerró nada'
      : e && e.codigo === 'no-existe' ? 'Ese equipo ya no está en el stock: no se cerró nada'
      : e && e.codigo === 'canje-cambio' ? 'Esta cotización ya se cerró o se anuló en otro lado'
      : e && e.code === 'permission-denied' ? 'Tu usuario no tiene permiso para esto (caja o stock): no se cerró nada'
      : 'No se pudo cerrar — revisá la conexión. No se guardó nada.';
    toast(msg, 'error');
    if (e && (e.codigo === 'vendido' || e.codigo === 'no-existe')) { CJ_STOCK = CJ_STOCK.filter(p => p.id !== equipo.stockId); cjSacarEquipo(); }
  } finally {
    _cjCerrando = false;
    if (btn) btn.textContent = txt;
    cjActualizar();
  }
}

function cjNueva(sinPreguntar) {
  if (!sinPreguntar && (CJ.usados.some(u => u.tipo) || CJ.equipo) && !confirm('¿Empezar otra cotización? Se borra lo que está en pantalla (lo guardado queda).')) return;
  CJ = cjEstadoVacio();
  ['cj-dolar-manual', 'cj-buscar', 'cj-cli-nombre', 'cj-cli-dni', 'cj-cli-tel'].forEach(id => { const el = $cj(id); if (el) el.value = ''; });
  _cjPreciosFirma = '';   // se rearman los "a cuánto se vende" 
  const rc = $cj('cj-reg-caja'); if (rc) rc.checked = true;
  cjPintarFijos(); cjBuscar(); cjActualizar();
  window.scrollTo && window.scrollTo(0, 0);
}

// ══════════════════════════════════════════════════════════════
//  Pestañas, historial y precios
// ══════════════════════════════════════════════════════════════
function cjTab(t) {
  _cjTabActual = t;
  document.querySelectorAll('.cj-tab').forEach(b => b.classList.toggle('cj-tab--on', b.dataset.tab === t));
  ['cotizar', 'historial', 'precios'].forEach(k => { const s = $cj('cj-sec-' + k); if (s) s.classList.toggle('hidden', k !== t); });
  const barra = $cj('cj-barra'); if (barra) barra.classList.toggle('hidden', t !== 'cotizar');
  if (t === 'historial') cjCargarHistorial();
  cjPintarTab();
}
function cjPintarTab() {
  if (_cjTabActual === 'precios') cjPintarPrecios();
  if (_cjTabActual === 'historial') cjPintarHistorial();
}

async function cjCargarHistorial() {
  const box = $cj('cj-hist-lista');
  if (box && !CJ_HIST.length) box.innerHTML = '<div class="cj-nota">Cargando…</div>';
  try {
    const s = await db.collection('canjes').orderBy('fecha', 'desc').limit(CJ_HIST_MAX).get();
    CJ_HIST = s.docs.map(d => Object.assign({ id: d.id }, d.data()));
  } catch (e) { console.warn('[canje] historial:', e && e.code); toast('No pude traer el historial', 'error'); }
  cjPintarHistorial();
}
function cjHistFiltro(k) { CJ_HIST_FILTRO = k; cjPintarFiltroHist(); cjPintarHistorial(); }

function cjPintarHistorial() {
  const box = $cj('cj-hist-lista'); if (!box) return;
  const q = _cjNormTxt(($cj('cj-hist-buscar') || {}).value || '');
  const lista = CJ_HIST.filter(c => CJ_HIST_FILTRO === 'todos' || c.estado === CJ_HIST_FILTRO).filter(c => {
    if (!q) return true;
    const us = (c.usados || [c.usado]).filter(Boolean);
    const t = _cjNormTxt([...us.map(u => u.modelo), ...us.map(u => u.imei), c.equipo && c.equipo.descripcion, c.cliente && c.cliente.nombre, c.cliente && c.cliente.dni, c.cliente && c.cliente.tel].join(' '));
    return t.includes(q);
  });
  if (!lista.length) { box.innerHTML = '<div class="cj-nota">No hay nada para mostrar.</div>'; return; }
  const lbl = { cotizado: 'Cotización', cerrado: 'Cerrado', anulado: 'Anulado' };
  box.innerHTML = lista.map(c => {
    const us = (c.usados || [c.usado]).filter(Boolean), e = c.equipo;
    const u = { modelo: us.map(x => x.modelo).join(' + '), imei: us.map(x => x.imei).filter(Boolean).join(' / '),
                tomaUsd: c.tomaUsd !== undefined ? c.tomaUsd : (us[0] || {}).tomaUsd,
                tomaArs: c.tomaArs !== undefined ? c.tomaArs : (us[0] || {}).tomaArs };
    const f = c.fecha ? new Date(c.fecha).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '';
    return `<div class="cj-hist">
      <div class="cj-hist-top"><span class="cj-badge cj-badge--${esc(c.estado)}">${esc(lbl[c.estado] || c.estado)}</span><small>${esc(f)}</small></div>
      <div class="cj-hist-txt"><b>${esc(u.modelo || '')}</b> → ${cjUsd(u.tomaUsd)} / ${cjArs(u.tomaArs)}${e ? `<br>Por ${esc(e.descripcion || '')}` : ''}${c.diferenciaArs ? ` · dif. ${cjArs(c.diferenciaArs)}` : ''}</div>
      ${c.cliente && c.cliente.nombre ? `<div class="cj-hist-cli">${esc(c.cliente.nombre)}${u.imei ? ' · IMEI ' + esc(u.imei) : ''}</div>` : (u.imei ? `<div class="cj-hist-cli">IMEI ${esc(u.imei)}</div>` : '')}
      <div class="cj-fila-btns">
        ${c.estado === 'cotizado' ? `<button type="button" class="btn-secondary cj-btn-chico" onclick="cjReabrir('${esc(c.id)}')">Reabrir</button>` : ''}
        ${c.estado === 'cerrado' && _cjDuenoOn() ? `<button type="button" class="btn-secondary cj-btn-chico cj-btn-peligro" onclick="cjAnular('${esc(c.id)}')">Anular</button>` : ''}
      </div>
    </div>`;
  }).join('');
}

function cjReabrir(id) {
  const c = CJ_HIST.find(x => x.id === id);
  if (!c || c.estado !== 'cotizado') return;
  // Las cotizaciones de antes tienen un solo `usado`; las nuevas, `usados`
  const lista = (c.usados && c.usados.length ? c.usados : [c.usado]).filter(Boolean);
  const u0 = lista[0] || {};
  CJ = cjEstadoVacio();
  CJ.cotId = id;
  CJ.usados = lista.slice(0, CJ_MAX_USADOS).map(u => {
    const x = cjUsadoVacio();
    x.tipo = u.tipo || '';
    if (x.tipo === 'otro') { x.otroModelo = u.modelo || ''; x.otroVenta = u.ventaUsd ? String(u.ventaUsd) : ''; }
    else x.modelo = u.modelo || '';
    x.bateriaMala = typeof u.bateriaMala === 'boolean' ? u.bateriaMala : null;
    x.piezas = !!u.piezas; x.estetica = u.estetica || '';
    x.arreglos = u.arreglosUsd ? String(u.arreglosUsd) : '';
    x.imei = u.imei || '';
    return x;
  });
  if (!CJ.usados.length) CJ.usados = [cjUsadoVacio()];
  CJ.ajuste = Number(c.ajusteUsd !== undefined ? c.ajusteUsd : u0.ajusteUsd) || 0;
  CJ.reabierta = { tomaUsd: c.tomaUsd !== undefined ? c.tomaUsd : u0.tomaUsd, tomaArs: c.tomaArs !== undefined ? c.tomaArs : u0.tomaArs, dolar: c.dolar };
  if (c.equipo) {
    const p = c.equipo.stockId ? CJ_STOCK.find(x => x.id === c.equipo.stockId) : null;
    if (c.equipo.stockId && !p) toast('El equipo de esa cotización ya no está disponible: elegí otro', 'info');
    else {
      CJ.equipo = p ? { stockId: p.id, descripcion: cjDescStock(p), precioArs: cjPrecioArsStock(p, cjDolar()), costoArs: Number(p.costo) || 0, manual: false }
        : { stockId: null, descripcion: c.equipo.descripcion || '', precioArs: 0, costoArs: 0, manual: true };
      // El precio que se había pactado (en pesos), si era distinto al del stock
      const pact = Number(c.equipo.precioArs) || 0;
      if (pact > 0 && (!p || pact !== CJ.equipo.precioArs)) CJ.precioEquipo = String(pact);
    }
  }
  const set = (i, v) => { const el = $cj(i); if (el) el.value = v || ''; };
  _cjPreciosFirma = '';
  set('cj-cli-nombre', c.cliente && c.cliente.nombre); set('cj-cli-dni', c.cliente && c.cliente.dni); set('cj-cli-tel', c.cliente && c.cliente.tel);
  cjPintarFijos(); cjPintarSelects();
  if (c.vendedor) set('cj-vendedor', c.vendedor);
  if (c.formaPago) set('cj-pago', c.formaPago);
  cjTab('cotizar'); cjActualizar();
}

async function cjAnular(id) {
  if (!_cjDuenoOn()) { toast('Anular es solo en modo dueño', 'error'); return; }
  const c = CJ_HIST.find(x => x.id === id);
  if (!c || c.estado !== 'cerrado') return;
  const nUs = (c.usados && c.usados.length) || 1;
  if (!confirm(`¿Anular este canje?\n\n· ${c.equipo ? c.equipo.descripcion : 'El equipo'} vuelve al stock (sin vender)\n· ${nUs > 1 ? 'Los ' + nUs + ' usados se borran' : 'El usado se borra'} del stock\n· En la caja se hace el movimiento contrario\n\nNo se puede deshacer.`)) return;
  try {
    const ahora = new Date().toISOString();
    await cjAnularTx(db, id, { ahora, fechaCaja: typeof todayAR === 'function' ? todayAR() : ahora.slice(0, 10), vendedor: '' });
    db.collection('actividad').add({ tipo: 'venta', desc: `Plan canje anulado: ${(c.usados || [c.usado]).filter(Boolean).map(u => u.modelo).join(' + ')}`, tecnico: null, repairId: null, extra: { canjeId: id }, fecha: ahora }).catch(() => {});
    toast('Canje anulado', 'success');
    cjCargarHistorial(); cjCargarStock();
  } catch (e) {
    console.warn('[canje] anular:', e && (e.codigo || e.code));
    toast(e && e.codigo === 'usado-vendido' ? 'Un usado de este canje ya se vendió: no se puede anular'
      : e && e.code === 'permission-denied' ? 'Tu usuario no tiene permiso para anular'
      : 'No se pudo anular — revisá la conexión', 'error');
  }
}

// ── Precios (solo dueño) ──
function cjPintarPrecios() {
  const box = $cj('cj-precios'); if (!box) return;
  if (!_cjDuenoOn()) {
    _cjEditPrecios = null;
    box.innerHTML = `<div class="cj-card"><b>🔒 La lista de precios es solo del dueño.</b>
      <p class="cj-nota">Tocá el candado de arriba y poné el PIN.</p>
      <button type="button" class="btn-primary cj-btn-ancho" onclick="toggleOwnerLock()">Poner el PIN</button></div>`;
    return;
  }
  if (!_cjEditPrecios) _cjEditPrecios = JSON.parse(JSON.stringify(CJ_LISTA || { version: 1, moneda: 'USD', config: null, modelos: [] }));
  const L = _cjEditPrecios;
  const dolar = cjDolar();
  const vacia = !L.modelos || !L.modelos.length;
  const bloques = ['iphone', 'samsung', 'motorola'].map(tipo => {
    const filas = (L.modelos || []).map((m, i) => ({ m, i })).filter(x => x.m.tipo === tipo);
    const tl = (CJ_TIPOS.find(t => t.k === tipo) || {}).lbl;
    return `<div class="cj-card"><h2 class="cj-h2">${esc(tl)} <small>(${filas.length})</small></h2>
      ${filas.map(({ m, i }) => {
        let tomo = null;
        try {
          if (L.config && (tipo === 'iphone' ? m.costo > 0 : m.venta > 0)) {
            tomo = cotizarCanje({ tipo, costo: m.costo, venta: m.venta, estetica: 'impecable', bateriaMala: false, piezas: false, dolar }, L.config).tomaArs;
          }
        } catch {}
        const vendo = m.venta > 0 ? cjArsDe(m.venta, dolar, L.config) : null;
        return `<div class="cj-pr">
          <input class="fi cj-pr-mod" type="text" value="${esc(m.modelo)}" oninput="cjPrSet(${i},'modelo',this.value)" placeholder="Modelo">
          <div class="cj-pr-nums">
            ${tipo === 'iphone' ? `<label>Costo<input class="fi" type="text" inputmode="decimal" value="${m.costo || ''}" oninput="cjPrSet(${i},'costo',this.value)"></label>` : ''}
            <label>Venta<input class="fi" type="text" inputmode="decimal" value="${m.venta || ''}" oninput="cjPrSet(${i},'venta',this.value)"></label>
          </div>
          <div class="cj-pr-info">Tomo ${tomo !== null ? cjArs(tomo) : '–'} · Vendo ${vendo !== null ? cjArs(vendo) : '–'}${m.confirmado === false ? ` · <span class="cj-rojo">sin confirmar${m.origen ? ' (' + esc(m.origen) + ')' : ''}</span>` : ''}</div>
          <div class="cj-fila-btns">
            ${m.confirmado === false ? `<button type="button" class="btn-secondary cj-btn-chico" onclick="cjPrSet(${i},'confirmado',true,true)">✓ Confirmar</button>` : ''}
            <button type="button" class="btn-secondary cj-btn-chico cj-btn-peligro" onclick="cjPrQuitar(${i})">Quitar</button>
          </div>
        </div>`;
      }).join('')}
      <button type="button" class="btn-secondary cj-btn-ancho" onclick="cjPrAgregar('${tipo}')">＋ Agregar ${esc(tl)}</button></div>`;
  }).join('');
  const c = L.config;
  const n = (v) => v === null || v === undefined ? '' : String(v);
  const ajustes = c ? `<div class="cj-card"><h2 class="cj-h2">⚙️ Ajustes</h2>
    <div class="cj-ajustes">
      <label>Margen iPhone %<input class="fi" type="text" inputmode="decimal" value="${n(c.margenIphone)}" oninput="cjCfgSet('margenIphone',this.value)"></label>
      ${(c.tramosAndroid || []).map((t, i) => `<label>Android ${t.hasta === null ? 'más caros' : 'hasta USD ' + n(t.hasta)} %<input class="fi" type="text" inputmode="decimal" value="${n(t.pct)}" oninput="cjCfgTramo(${i},this.value)"></label>`).join('')}
      ${['bateriaIphone', 'piezaIphone', 'bateriaAndroid', 'piezaAndroid'].map(k => `<label>${{ bateriaIphone: 'Batería iPhone', piezaIphone: 'Pieza iPhone', bateriaAndroid: 'Batería Android', piezaAndroid: 'Pieza Android' }[k]} USD<input class="fi" type="text" inputmode="decimal" value="${n((c.descuentos || {})[k])}" oninput="cjCfgSet('descuentos.${k}',this.value)"></label>`).join('')}
      ${['impecable', 'marcas', 'rayones'].map(k => `<label>Estética ${k} %<input class="fi" type="text" inputmode="decimal" value="${n((c.estetica || {})[k])}" oninput="cjCfgSet('estetica.${k}',this.value)"></label>`).join('')}
      <label>Redondeo USD<input class="fi" type="text" inputmode="decimal" value="${n(c.redondeoUsd)}" oninput="cjCfgSet('redondeoUsd',this.value)"></label>
      <label>Redondeo $<input class="fi" type="text" inputmode="decimal" value="${n(c.redondeoArs)}" oninput="cjCfgSet('redondeoArs',this.value)"></label>
    </div></div>` : '';
  box.innerHTML = `
    <div class="cj-card">
      <div class="cj-fila-btns">
        <button type="button" class="btn-primary" onclick="cjPreciosGuardar()" ${vacia ? 'disabled' : ''}>💾 Guardar cambios</button>
        <button type="button" class="btn-secondary" onclick="cjPreciosDescartar()">Descartar</button>
      </div>
      <div class="cj-fila-btns">
        <button type="button" class="btn-secondary" onclick="cjImportar()">📥 Importar JSON</button>
        <button type="button" class="btn-secondary" onclick="cjExportar()" ${vacia ? 'disabled' : ''}>📤 Exportar JSON</button>
      </div>
      <p class="cj-nota">${CJ_LISTA && CJ_LISTA.actualizado ? 'Última actualización: ' + esc(new Date(CJ_LISTA.actualizado).toLocaleString('es-AR')) : 'Todavía no hay lista guardada.'} · Dólar ${cjArs(dolar)}</p>
      <div id="cj-pr-errores"></div>
    </div>
    ${vacia ? '<div class="cj-card cj-aviso">La lista está vacía. Importá el archivo de precios para empezar.</div>' : ajustes + bloques}`;
}

function cjPrSet(i, campo, valor, repintar) {
  const m = _cjEditPrecios && _cjEditPrecios.modelos[i]; if (!m) return;
  if (campo === 'costo' || campo === 'venta') m[campo] = canjeNum(valor);
  else m[campo] = valor;
  if (campo === 'confirmado' && valor === true) m.origen = m.origen || '';
  if (repintar) cjPintarPrecios();
}
function cjPrQuitar(i) {
  const m = _cjEditPrecios.modelos[i];
  if (!confirm(`¿Quitar ${m.modelo || 'este modelo'} de la lista? (se borra al guardar)`)) return;
  _cjEditPrecios.modelos.splice(i, 1); cjPintarPrecios();
}
function cjPrAgregar(tipo) {
  _cjEditPrecios.modelos.push({ tipo, modelo: '', costo: 0, venta: 0, confirmado: true, origen: 'a mano' });
  cjPintarPrecios();
}
function cjCfgSet(ruta, valor) {
  const c = _cjEditPrecios.config; const p = ruta.split('.');
  const obj = p.length === 2 ? (c[p[0]] = c[p[0]] || {}) : c;
  obj[p[p.length - 1]] = canjeNum(valor);
}
function cjCfgTramo(i, valor) { _cjEditPrecios.config.tramosAndroid[i].pct = canjeNum(valor); }
function cjPreciosDescartar() { _cjEditPrecios = null; cjPintarPrecios(); }

// Guarda sin pisar: si otra persona la cambió mientras editabas, se frena
async function cjGuardarLista(nueva, baseVer) {
  const ref = db.collection('config').doc('canjePrecios');
  await db.runTransaction(async tx => {
    const s = await tx.get(ref);
    const ahora = s.exists ? (s.data().actualizado || null) : null;
    if (ahora !== (baseVer || null)) { const e = new Error('cambio'); e.codigo = 'cambio'; throw e; }
    tx.set(ref, nueva);
  });
}

async function cjPreciosGuardar() {
  if (!_cjDuenoOn()) { toast('Solo en modo dueño', 'error'); return; }
  const L = JSON.parse(JSON.stringify(_cjEditPrecios));
  L.modelos.forEach(m => { m.modelo = String(m.modelo || '').trim(); });
  const errs = cjValidarLista(L);
  const box = $cj('cj-pr-errores');
  if (errs.length) {
    if (box) box.innerHTML = `<div class="cj-alerta">No se guardó. Revisá:<br>${errs.map(esc).join('<br>')}</div>`;
    toast(`Hay ${errs.length} problema${errs.length === 1 ? '' : 's'} en la lista`, 'error');
    return;
  }
  L.version = Number(L.version) || 1; L.moneda = 'USD'; L.actualizado = new Date().toISOString();
  try {
    await cjGuardarLista(L, CJ_LISTA_VER);
    _cjEditPrecios = null;
    toast('💾 Lista de precios guardada', 'success');
  } catch (e) {
    if (e && e.codigo === 'cambio') {
      if (box) box.innerHTML = '<div class="cj-alerta">Otra persona cambió la lista mientras editabas. No se guardó para no pisarla: tocá "Descartar" para ver la nueva y volvé a hacer tus cambios.</div>';
      toast('La lista cambió mientras editabas: no se guardó', 'error');
    } else { console.warn('[canje] guardar lista:', e && e.code); toast('No se pudo guardar — revisá la conexión', 'error'); }
  }
}

function cjImportar() {
  if (!_cjDuenoOn()) { toast('Importar es solo en modo dueño: tocá el candado', 'error'); if (typeof toggleOwnerLock === 'function') toggleOwnerLock(); return; }
  const f = $cj('cj-importar-file'); if (f) { f.value = ''; f.click(); }
}
async function cjImportarArchivo(ev) {
  const file = ev.target.files && ev.target.files[0];
  if (!file) return;
  let L;
  try { L = JSON.parse(await file.text()); }
  catch { toast('Ese archivo no es un JSON válido', 'error'); return; }
  const errs = cjValidarLista(L);
  if (errs.length) {
    alert(`El archivo tiene ${errs.length} problema${errs.length === 1 ? '' : 's'} y no se importó:\n\n` + errs.slice(0, 25).join('\n') + (errs.length > 25 ? `\n… y ${errs.length - 25} más` : ''));
    return;
  }
  const porMarca = ['iphone', 'samsung', 'motorola'].map(t => `${(CJ_TIPOS.find(x => x.k === t) || {}).lbl}: ${L.modelos.filter(m => m.tipo === t).length}`).join(' · ');
  const sinConf = L.modelos.filter(m => m.confirmado === false).length;
  if (!confirm(`El archivo trae ${L.modelos.length} modelos (${porMarca})${sinConf ? `, ${sinConf} sin confirmar` : ''}.\n\n${CJ_LISTA ? '¿Reemplazar la lista actual?' : '¿Cargarla?'}`)) return;
  L.version = Number(L.version) || 1; L.moneda = 'USD'; L.actualizado = new Date().toISOString();
  try {
    await cjGuardarLista(L, CJ_LISTA_VER);
    _cjEditPrecios = null;
    toast(`📥 Lista importada: ${L.modelos.length} modelos`, 'success');
  } catch (e) {
    toast(e && e.codigo === 'cambio' ? 'La lista cambió recién en otro lado: volvé a importar' : 'No se pudo importar — revisá la conexión', 'error');
  }
}
function cjExportar() {
  if (!_cjDuenoOn() || !CJ_LISTA) return;
  const blob = new Blob([JSON.stringify(CJ_LISTA, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'TechPoint_canje_precios.json';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { cjSentido, cjNoConvienen, cjPreciosUsados, cjUsadoVacio, cjModeloPartes, cjMetodoCaja, cjValidarLista, cjMensaje, cjCotizar, cjFaltaCerrar, cjCerrarTx, cjAnularTx };
} else if (typeof requireAuth === 'function' && typeof location !== 'undefined') {
  requireAuth().then(u => { if (u) showApp(); });
}
