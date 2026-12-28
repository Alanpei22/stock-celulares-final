// 👤 El teléfono del comprador al vender (venta-control.js) y ⭐ la reseña al entregar (resenas.js)
const fs = require('fs'), path = require('path'), vm = require('vm');
const DIR = path.join(__dirname, '..') + '/', leer = f => fs.readFileSync(DIR + f, 'utf8');
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const els = {}, TO = [], WA = [], UPD = [];
const el = id => els[id] = { id, value: '', classList: { add() {}, remove() {}, contains: () => true }, focus() {}, remove() { delete els[id]; }, appendChild() {} };
['v-nom', 'v-dni', 'v-tel'].forEach(el);
const doc = { getElementById: id => els[id] || null, head: { appendChild() {} }, addEventListener() {},
  createElement: () => { const n = { style: {} }; Object.defineProperty(n, 'id', { set(v) { this._id = v; }, get() { return this._id; } });
    Object.defineProperty(n, 'innerHTML', { set(h) { this._h = h; (h.match(/id="([\w-]+)"/g) || []).forEach(x => el(x.slice(4, -1))); }, get() { return this._h; } }); n.remove = () => { delete els[n._id]; }; return n; },
  body: { appendChild(n) { els[n._id] = n; } } };
const ctx = { console, document: doc, window: {}, setTimeout: () => 0, clearTimeout() {}, clearInterval() {}, setInterval: f => { ctx.__TICK = f; return 1; }, Date, Math, toast: m => TO.push(m), waAbrir: u => WA.push(u),
  db: { collection: c => ({ doc: id => ({ update: async v => { UPD.push([c, id, v]); } }) }) }, REPAIRS: [], _repPatchLocal() {}, encodeURIComponent, URL };
vm.createContext(ctx);
vm.runInContext(leer('venta-control.js'), ctx); vm.runInContext(leer('resenas.js'), ctx);
const ids = { nombre: 'v-nom', dni: 'v-dni', tel: 'v-tel' };
let vendio = 0; const vender = () => { if (ctx.vcFaltaComprador(ids, vender)) return; vendio++; };

console.log('1) Los datos del comprador');
els['v-tel'].value = '11 2345-6789'; vender();
ok(vendio === 1 && !els['vc-comp'], 'con teléfono: vende derecho, no pregunta nada');
els['v-tel'].value = ''; els['v-nom'].value = 'Prueba, Ana'; vender();
ok(vendio === 1 && !!els['vc-comp'] && els['vc-comp-nombre'].value === 'Prueba, Ana', 'sin teléfono: lo pide antes de vender (con lo que ya se cargó)');
els['vc-comp-tel'].value = '123'; ctx.vcCompListo();
ok(vendio === 1 && /teléfono completo/.test(TO.join()), 'un teléfono a medias no pasa');
els['vc-comp-tel'].value = '1123456789'; ctx.vcCompListo();
ok(vendio === 2 && els['v-tel'].value === '1123456789', 'completo: pasa al formulario y sigue la venta sola');
els['v-tel'].value = ''; vender(); ctx.vcCompCerrar();
ok(vendio === 2, 'cerrar con la ✕ no vende');
vender(); ctx.vcCompSin();
ok(vendio === 3, '"Vender sin los datos": la venta no se frena');
vender();
ok(vendio === 4, 'y si hubo que corregir otra cosa, no lo pide de nuevo');
const cj = leer('caja.js'), ap = leer('app.js');
ok(/vcFaltaComprador\([^\n]*confirmVentaEquipo\(\)\)\) return/.test(cj) && /vcFaltaComprador\([^\n]*saveMov\(\)\)\) return/.test(cj) && /vcFaltaComprador\([^\n]*confirmSell\(\)\)\) return/.test(ap), 'en los tres lugares: Vender equipo, el carrito de la caja y Stock');

console.log('2) La reseña al entregar');
const T = Date.parse('2026-12-28T12:00:00Z'), rep = { id: 'r1', nombre: 'Prueba, Ana', tlf: '1123456789', estado: 'entregado' };
ok(ctx.resCorresponde(rep, [], T) === true, 'con teléfono: se ofrece');
ok(!ctx.resCorresponde({ ...rep, tlf: '' }, [], T) && !ctx.resCorresponde({ ...rep, esGarantia: true }, [], T), 'sin teléfono o por garantía (vino por un problema): no');
ok(!ctx.resCorresponde(rep, [{ tlf: '+54 9 11 2345-6789', resenaPedida: '2026-12-01T00:00:00Z' }], T), 'si a ese cliente ya se le pidió hace poco: no');
ok(ctx.resCorresponde(rep, [{ tlf: '1123456789', resenaPedida: '2026-06-01T00:00:00Z' }], T), 'pasados 4 meses, sí');
ctx.resOfrecer(rep); ctx.Date = Date; const ahora = Date.now; Date.now = () => ahora() + 2000; ctx.__TICK(); Date.now = ahora;
ok(!!els['res-tarj'] && /a Ana\?/.test(els['res-tarj'].innerHTML), 'aparece la tarjetita con el nombre', els['res-tarj'] && els['res-tarj'].innerHTML);
ctx.resOfrecerSi();
ok(WA.length === 1 && /wa\.me\/\d*1123456789/.test(WA[0]) && UPD[0][0] === 'repairs' && !!UPD[0][2].resenaPedida, 'un toque: abre WhatsApp y queda anotado que se le pidió', [WA, UPD]);
ok(!ctx.resCorresponde({ ...rep, resenaPedida: 'x' }, [], T), 'no se le vuelve a pedir por la misma reparación');
ok(/resOfrecer\(\{ \.\.\.r, \.\.\.update, id \}\)/.test(leer('repairs.js')) && /resOfrecer\(\{ \.\.\.rr/.test(cj), 'sale al entregar desde Reparaciones y al cobrar desde la caja');
console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
process.exit(fails ? 1 : 0);
