// 🧾 Volver a sacar el comprobante A5 de un equipo ya vendido.
//
// Alan (08/12): "después de una venta de equipo, no tengo acceso al
// comprobante de venta hoja A5". Salía una sola vez, al terminar la venta, y
// si el navegador frenaba la ventana (se abría después de guardar, fuera del
// toque) quedaba un aviso y nada más. El equipo vendido tampoco aparece en
// "Vender un equipo", así que no había por dónde volver a sacarlo.
const fs = require('fs'), vm = require('vm');
const DIR = require('path').join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');

// Un "body" de mentira que guarda lo que se le agrega
function el(tag) {
  const e = { tag, style: {}, children: [], _attrs: {}, innerHTML: '', id: '',
    appendChild(c) { this.children.push(c); BARRAS.push(c); }, remove() { e._quitada = true; },
    querySelector(sel) { const k = (sel.match(/data-pr="(\w+)"/) || [])[1]; return (e._btn = e._btn || {})[k] = (e._btn[k] || { onclick: null }); } };
  return e;
}
const BARRAS = [];
let VENTANAS = [], BLOQUEAR = false;
const ventana = () => { const w = { html: '', abierta: true, document: { write(h) { w.html += h; }, open() { w.html = ''; }, close() {} },
  addEventListener() {}, focus() {}, print() {}, close() { w.abierta = false; } }; return w; };
let DOCS = {};
const ctx = {
  console, setTimeout, clearTimeout, TextEncoder, crypto: require('crypto').webcrypto,
  btoa: s => Buffer.from(s, 'binary').toString('base64'), unescape, encodeURIComponent,
  location: { origin: 'https://x' }, navigator: {},
  window: { _DAKI_NAME: 'TechPoint', open: () => { if (BLOQUEAR) return null; const w = ventana(); VENTANAS.push(w); return w; } },
  document: { getElementById: () => null, addEventListener: () => {}, querySelectorAll: () => [], createElement: el, body: el('body') },
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  BIZ_DATA: { dir: 'Urquiza 4741', tel: '11 7239-2511', extra: '' },
  toast: (m) => { ctx.__TOAST = m; }, esc: s => String(s == null ? '' : s), alert: m => { ctx.__ALERT = m; },
  getConfig: () => ({ telefonoNegocio: '1172392511' }), STOCK: [],
  db: { collection: () => ({ doc: id => ({ get: async () => ({ exists: !!DOCS[id], id, data: () => DOCS[id] }) }) }) },
};
ctx.document.body.appendChild = function (c) { BARRAS.push(c); };
ctx.globalThis = ctx; vm.createContext(ctx);
vm.runInContext('var open = (...a) => window.open(...a)', ctx);
for (const f of ['utils.js', 'qr.js', 'tp-fases.js', 'seguimiento.js', 'print.js', 'equipos-dia.js']) {
  vm.runInContext(leer(f), ctx, { filename: f });
}
const run = c => vm.runInContext(c, ctx);
// utils.js trae su toast (con DOM): para la prueba alcanza con anotar el texto
run('toast = m => { __TOAST = m; }');
const espera = () => new Promise(r => setTimeout(r, 20));

(async () => {
console.log('\n1) Si el navegador frena la ventana, queda un botón para imprimir');
BLOQUEAR = true;
run("_openPrint('<html>COMPROBANTE</html>', 'Venta Samsung A32')");
const barra = BARRAS[BARRAS.length - 1];
ok(barra && barra.id === 'pr-imp-barra' && /Venta Samsung A32/.test(barra.innerHTML) && /Imprimir/.test(barra.innerHTML),
   'aparece "🧾 Venta Samsung A32 — 🖨 Imprimir" (antes era solo un aviso y se perdía)', barra && barra.innerHTML);
ok(!ctx.__ALERT, 'sin el cartel de "habilitá los popups"');
BLOQUEAR = false;
barra._btn.si.onclick();
ok(VENTANAS.length === 1 && /COMPROBANTE/.test(VENTANAS[0].html) && barra._quitada, 'al tocarlo (un toque de verdad) se abre y el cartel se va');

console.log('\n2) Reimprimir un equipo vendido');
VENTANAS = [];
DOCS.s1 = { marca: 'Samsung', modelo: 'A32', imei: '356789102345678', precio: 180000, vendido: true, fecha_venta: '2026-12-08T15:00:00.000Z',
  notas: 'Arreglado en el local: Módulo',
  ventaComprobante: { marca: 'Samsung', modelo: 'A32', precio: 150000, forma_pago: 'Efectivo', garantiaMeses: 3,
    accesorios: ['Cargador'], clienteNombre: 'Ana Gómez', comprobanteNro: '0042', fecha_venta: '2026-12-08T15:00:00.000Z' } };
run("reimprimirVentaA5('s1', null, 'ambas')");
ok(VENTANAS.length === 1, 'la ventana se abre en el toque, antes de esperar a Firestore (si no, Chrome la frena)');
ok(/Preparando el comprobante/.test(VENTANAS[0].html), 'mientras tanto dice "Preparando…"');
await espera();
const h = VENTANAS[0].html;
ok(/Original · cliente/.test(h) && /Copia · negocio/.test(h), 'sale la hoja A5 de siempre (original y copia)');
ok(/150\.000/.test(h) && !/180\.000/.test(h), 'con el precio COBRADO, no el de lista del stock', (h.match(/\d{3}\.000/g) || []));
ok(/Cargador/.test(h) && /Ana Gómez/.test(h) && /GARANTÍA 3 MESES/.test(h), 'con los accesorios, el cliente y la garantía de esa venta');
ok(!/Arreglado/.test(h), 'y sin lo que se le arregló');

console.log('\n3) Una venta de antes (sin el comprobante guardado)');
VENTANAS = [];
DOCS.s2 = { marca: 'Moto', modelo: 'G32', precio: 120000, vendido: true, forma_pago: 'Transferencia', fecha_venta: '2026-12-01T15:00:00.000Z' };
run("reimprimirVentaA5('s2', { precio: 110000 }, 'ambas')");
await espera();
ok(/Moto/.test(VENTANAS[0].html) && /110\.000/.test(VENTANAS[0].html) && /Transferencia/.test(VENTANAS[0].html), 'se arma con el equipo y el precio del movimiento');
VENTANAS = [];
run("reimprimirVentaA5('no-existe', null, 'ambas')");
await espera();
ok(VENTANAS[0] && !VENTANAS[0].abierta && /No pude traer/.test(run('__TOAST')), 'si no lo encuentra, cierra la ventana y avisa');

console.log('\n4) En 🧾 Ventas del día, cada equipo tiene su botón');
const movs = [
  { tipo: 'ingreso', categoria: 'Venta equipo', itemId: 's1', itemSource: 'equipo', monto: 150000, descripcion: 'Venta: Samsung A32', createdAt: '2026-12-08T15:00:00.000Z' },
  { tipo: 'ingreso', categoria: 'Venta', stockId: 's2', monto: 110000, descripcion: 'Venta: Moto G32', createdAt: '2026-12-08T16:00:00.000Z' },
  { tipo: 'ingreso', items: [{ source: 'equipo', id: 's3', nombre: 'iPhone 11', precioUnit: 300000, qty: 1 }], monto: 300000, createdAt: '2026-12-08T17:00:00.000Z' },
];
ctx._v = movs;
const L = run('eqDiaLista(_v)');
ok(L.map(x => x.stockId).join() === 's1,s2,s3', 'sabe de qué equipo es cada venta (desde la caja, el Stock o el carrito)', L.map(x => x.stockId));
const src = leer('equipos-dia.js');
ok(/eqDiaComprobante\('\$\{e\(x\.stockId\)\}'/.test(src) && /🧾 Comprobante<\/button>/.test(src), 'el botón 🧾 Comprobante en cada equipo vendido (A5 o ticket)');
ok(/reimprimirVentaA5\(stockId, precio > 0 \? \{ precio \} : null\)/.test(src), 'y abre el comprobante con el precio de esa venta');

console.log('\n5) La venta desde la caja guarda el comprobante');
const caja = leer('caja.js');
ok(/upd\.ventaComprobante = JSON\.parse\(JSON\.stringify\(d\)\)/.test(caja), 'queda en el equipo lo que salió impreso');

console.log(fails ? `\n✗ ${fails} fallaron` : '\n✓ todo bien');
process.exit(fails ? 1 : 0);
})();
