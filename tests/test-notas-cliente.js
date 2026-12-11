// El comprobante de venta no muestra lo interno de las notas del equipo.
//
// Alan (08/12): "los equipos que pasan de arreglar a venta, figura en el
// comprobante de venta lo que se arregló, hay que sacar eso". Al ponerlo a la
// venta (equipos-arreglar.js → arrParaStock) se anota "Arreglado en el local:
// …" en las notas del stock, y el comprobante las imprimía como
// "Observaciones". Mismo problema con "Entró por plan canje de <cliente>" y
// "Lote: <proveedor>". Las notas no se tocan (el que vende las ve); se filtra
// lo que sale impreso o se le manda al cliente.
const fs = require('fs'), vm = require('vm');
const DIR = require('path').join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');

const ctx = {
  console, TextEncoder, crypto: require('crypto').webcrypto,
  btoa: s => Buffer.from(s, 'binary').toString('base64'), unescape, encodeURIComponent,
  location: { origin: 'https://x' }, window: { _DAKI_NAME: 'TechPoint' }, navigator: {},
  document: { getElementById: () => null, addEventListener: () => {}, querySelectorAll: () => [] },
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  BIZ_DATA: { dir: 'Urquiza 4741', tel: '11 7239-2511', extra: '' },
  toast: () => {}, esc: s => String(s == null ? '' : s), alert: () => {},
  getConfig: () => ({ telefonoNegocio: '1172392511' }), STOCK: [],
};
ctx.globalThis = ctx; vm.createContext(ctx);
for (const f of ['utils.js', 'qr.js', 'tp-fases.js', 'seguimiento.js', 'print.js', 'equipos-arreglar.js']) {
  vm.runInContext(leer(f), ctx, { filename: f });
}
vm.runInContext('_openPrint = (html, t) => { __HTML = html; }; _imprimirTocando = (tipo, html) => { __HTML = html; }', ctx);
const nc = v => { ctx._v = v; return vm.runInContext('tpNotasCliente(_v)', ctx); };

console.log('\n1) Qué se saca de las notas');
ok(nc('Arreglado en el local: Módulo + Batería') === '', 'lo que se le arregló');
ok(nc('Arreglado en el local: Pin de carga · lote proveedor Juan') === '', 'y las notas del arreglo que van detrás');
ok(nc('Incluye funda · Arreglado en el local: Módulo') === 'Incluye funda', 'lo que va antes, para el cliente, queda');
ok(nc('Entró por plan canje de Juan Pérez (compró iPhone 13) · Detalle en el marco') === 'Detalle en el marco', 'el canje (con el nombre de otro cliente) no sale');
ok(nc('Lote: Mayorista X') === '', 'el lote del proveedor tampoco');
ok(nc('Incluye cargador') === 'Incluye cargador' && nc('') === '' && nc(null) === '', 'lo demás, igual');

console.log('\n2) Un equipo que vino de "Equipos para arreglar"');
ctx._a = { marca: 'Samsung', modelo: 'A32', falla: 'Módulo', notas: 'Lote proveedor Juan' };
const notas = vm.runInContext('arrParaStock(_a).notas', ctx);
ok(/Arreglado en el local: Módulo/.test(notas), 'en el stock se sigue viendo qué se le arregló', notas);
const EQ = { id: 's1', marca: 'Samsung', modelo: 'A32', estado: 'Usado', imei: '356789102345678', notas,
             precio: 150000, forma_pago: 'Efectivo', garantiaMeses: 3, vendedor: 'Alan', fecha_venta: '2026-12-08T15:00:00.000Z' };
ctx.__EQ = EQ;
vm.runInContext("printVentaTicket('s1', __EQ, 'A5', null, 'ambas')", ctx);
ok(/Samsung/.test(ctx.__HTML) && !/Arreglado|Módulo|proveedor Juan/.test(ctx.__HTML), 'el comprobante A5 no dice qué se arregló');
ok(!/Observaciones:/.test(ctx.__HTML), 'ni deja un "Observaciones:" vacío');
vm.runInContext("printVentaTicket('s1', __EQ, '80mm')", ctx);
ok(/Samsung/.test(ctx.__HTML) && !/Arreglado|Módulo/.test(ctx.__HTML), 'el ticket de 80mm tampoco');
ctx.__EQ = Object.assign({}, EQ, { notas: 'Incluye funda · ' + notas });
vm.runInContext("printVentaTicket('s1', __EQ, 'A5', null, 'ambas')", ctx);
ok(/Observaciones:<\/span> Incluye funda/.test(ctx.__HTML) && !/Arreglado/.test(ctx.__HTML), 'una nota para el cliente sí sale');

console.log('\n3) Compartir el equipo por WhatsApp');
ok(/\{notas\}\/g, typeof tpNotasCliente === 'function' \? tpNotasCliente\(p\.notas\)/.test(leer('app.js')), 'el {notas} del mensaje también va filtrado');

console.log(fails ? `\n✗ ${fails} fallaron` : '\n✓ todo bien');
process.exit(fails ? 1 : 0);
