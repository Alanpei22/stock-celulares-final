// 💳 Filtro de las ventas digitales por medio de pago.
// Alan (09/12): "agregame un filtro en las ventas digitales (MercadoPago,
// débito, crédito, transferencia)". Al tocar "💳 Digital" aparece una segunda
// fila para quedarse con un solo medio.
const fs = require('fs'), vm = require('vm'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');
const desde = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i + a.length); if (i < 0 || j < 0) throw new Error('no está: ' + a); return s.slice(i, j); };

const box = { innerHTML: '', classList: { _h: true, add() { this._h = true; }, remove() { this._h = false; } } };
const ctx = { console, Math, Number, String, Array, Object, JSON,
  document: { getElementById: id => id === 'mov-filter-metodo' ? box : null, querySelectorAll: () => [] },
  renderMovimientos: () => {} };
vm.createContext(ctx);
const u = leer('utils.js');
vm.runInContext(desde(u, 'const _METODOS_CANON', '// ══'), ctx);
const cj = leer('caja.js');
vm.runInContext(desde(cj, "let _movFilterType", 'function _clearMovSearch') + desde(cj, 'function _movMatchesFilter', 'function _movMatchesSearch')
  + desde(cj, 'function _efecMonto(', '\n}\n') + '\n}\n', ctx);
const run = c => vm.runInContext(c, ctx);
ctx.MOVS = [
  { id: 'mp', monto: 7000, metodoPago: 'MercadoPago' },
  { id: 'deb', monto: 15000, metodoPago: 'Tarjeta débito' },
  { id: 'cred', monto: 90000, metodoPago: 'Tarjeta crédito' },
  { id: 'tr', monto: 30000, metodoPago: 'Transferencia' },
  { id: 'ef', monto: 5000, metodoPago: 'Efectivo' },
  { id: 'mix', monto: 200000, pagos: [{ metodo: 'Efectivo', monto: 120000 }, { metodo: 'Tarjeta débito', monto: 50000 }, { metodo: 'MercadoPago', monto: 30000 }] },
  { id: 'dos', monto: 10000, metodoPago: 'Efectivo', metodoPago2: 'Transferencia', monto2: 4000 },
];
const ids = () => run('MOVS.filter(_movMatchesFilter).map(m => m.id).join()');

console.log('\n1) La fila aparece con "💳 Digital"');
run("_setMovFilter('digital')");
ok(!box.classList._h && /Todos los digitales/.test(box.innerHTML) && /MercadoPago/.test(box.innerHTML) && /Débito/.test(box.innerHTML) && /Crédito/.test(box.innerHTML) && /Transferencia/.test(box.innerHTML), 'con los cuatro medios y "Todos los digitales"');
ok(ids() === 'mp,deb,cred,tr,mix,dos', 'sin elegir uno: todo lo digital (como antes)', ids());

console.log('\n2) Uno por uno');
run("_setMovMetodo('MercadoPago')"); ok(ids() === 'mp,mix', 'MercadoPago (también la venta pagada en parte con MP)', ids());
run("_setMovMetodo('Tarjeta débito')"); ok(ids() === 'deb,mix', 'Débito', ids());
run("_setMovMetodo('Tarjeta crédito')"); ok(ids() === 'cred', 'Crédito', ids());
run("_setMovMetodo('Transferencia')"); ok(ids() === 'tr,dos', 'Transferencia (también la de efectivo + transferencia)', ids());
ok(/mov-fchip-active[^>]*_setMovMetodo\('Transferencia'\)/.test(box.innerHTML), 'el elegido queda marcado');

console.log('\n3) Al salir de Digital');
run("_setMovFilter('efectivo')");
ok(box.classList._h && run('_movFilterMetodo') === '' && ids() === 'ef,mix,dos', 'la fila se esconde y el medio elegido se olvida', ids());
ok(/id="mov-filter-metodo"/.test(leer('caja.html')), 'la fila está en la caja');

console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
process.exit(fails ? 1 : 0);
