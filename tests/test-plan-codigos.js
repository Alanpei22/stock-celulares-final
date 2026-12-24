// 🐷 Plan ahorro: el código de cada entrega (plan-entregas.js, caja.js,
// print.js). Alan (24/12): "mis empleados no entienden bien qué hacer cuando
// vienen a hacer una entrega. La hoja original debería tener espacios para ir
// completando a mano las entregas y fechas y un código que verifique esa
// entrega, que solo lo genere el sistema al momento de la entrega, para
// evitar engaños por parte del cliente".
const fs = require('fs'), vm = require('vm'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');

const els = {};
function nuevoEl(id) {
  return { id, innerHTML: '', className: '', value: '', _oy: {}, addEventListener(ev, f) { this._oy[ev] = f; },
    querySelector(sel) { const k = sel.replace('#', ''); this._b = this._b || {}; return this.innerHTML.includes(`id="${k}"`) ? (this._b[k] = this._b[k] || nuevoEl(k)) : null; },
    remove() { delete els[this.id]; } };
}
const ctx = {
  console, Math, Number, String, Array, Object, JSON, Date, Set, Map, Uint8Array, setTimeout: () => 0,
  crypto: require('crypto').webcrypto,
  esc: s => String(s == null ? '' : s),
  document: { getElementById: id => els[id] || null, createElement: () => nuevoEl(''), body: { appendChild: n => { els[n.id] = n; } }, head: { appendChild() {} } },
};
vm.createContext(ctx);
vm.runInContext(leer('plan-entregas.js'), ctx, { filename: 'plan-entregas.js' });

console.log('\n1) El código de cada entrega');
const cods = new Set();
for (let i = 0; i < 300; i++) cods.add(ctx.pcNuevoCodigo([]));
const uno = [...cods][0];
ok(/^[ACDEFGHJKLMNPQRTUVWXY34679]{5}$/.test(uno), '5 caracteres, sin los que se confunden a mano (0/O, 1/I, 5/S, 2/Z, 8/B)', uno);
ok(cods.size > 295, 'salen distintos cada vez (al azar)', cods.size);
const usados = ['AAAAA'];
ok(ctx.pcNuevoCodigo(usados) !== 'AAAAA', 'no repite uno que ya tiene el plan');

console.log('\n2) Verificar la hoja que trae el cliente');
const plan = { nro: 12, cliente: { nombre: 'Juan Pérez', dni: '30111222', tlf: '1155554444' }, precioPactado: 300000, equipo: { marca: 'Samsung', modelo: 'A15' },
  pagos: [
    { fecha: '2026-12-01T15:00:00Z', monto: 100000, metodo: 'Efectivo', codigo: 'K7Q4M' },
    { fecha: '2026-12-10T15:00:00Z', monto: 60000, metodo: 'Transferencia', codigo: 'TRC39' },
    { fecha: '2026-11-20T15:00:00Z', monto: 20000, metodo: 'Efectivo' },   // de antes de los códigos
  ] };
let r = JSON.parse(JSON.stringify(ctx.pcVerificar(plan, ' k7q-4m ')));
ok(r.ok && r.n === 1 && r.pago.monto === 100000, 'un código bien escrito (aunque sea en minúscula o con guión): dice qué entrega es', r);
ok(!ctx.pcVerificar(plan, 'ZZZZZ').ok, 'un código inventado: no es de este plan');
ok(!ctx.pcVerificar({ pagos: [{ codigo: 'K7Q4M' }] }, 'TRC39').ok, 'el código de OTRO plan tampoco vale');
ok(ctx.pcVerificar(plan, '').vacio, 'vacío: nada');
r = JSON.parse(JSON.stringify(ctx.pcRenglon(plan, 2)));
ok(r.n === 2 && r.fecha === '10/12/2026' && r.monto === 60000 && r.lleva === 160000 && r.falta === 140000 && r.codigo === 'TRC39', 'lo que va en el renglón: N°, fecha, entrega, lleva, falta y código', r);

console.log('\n3) La pantalla al registrar: "Anotá en la hoja del cliente"');
let imprimio = 0;
ctx.pcAnotar(plan, 2, () => imprimio++);
const m = els['pc-modal'];
ok(m && /Anotá en la hoja del cliente/.test(m.innerHTML) && /renglón 2/.test(m.innerHTML) && /TRC39/.test(m.innerHTML) && /\$60\.000/.test(m.innerHTML) && /\$140\.000/.test(m.innerHTML),
  'dice en qué renglón y qué escribir, con el código bien grande');
ok(/Sin este código, el renglón no vale/.test(m.innerHTML), 'y que sin el código no vale');
m.querySelector('#pc-imp').onclick();
ok(imprimio === 1 && !els['pc-modal'], '"Imprimir hoja nueva" (si no trajo la hoja)');
ctx.pcAnotar(Object.assign({}, plan, { pagos: plan.pagos.slice(0, 2), precioPactado: 160000 }), 2);
ok(/Completó el plan/.test(els['pc-modal'].innerHTML), 'si con esa entrega completó, lo dice');

console.log('\n4) "🔎 Verificar la hoja"');
ctx.pcVerificarAbrir(plan);
const v = els['pc-modal'];
ok(/Verificar la hoja del cliente/.test(v.innerHTML) && /K7Q4M/.test(v.innerHTML) && /TRC39/.test(v.innerHTML) && /sin código/.test(v.innerHTML), 'lista las entregas del sistema con su código (las viejas: "sin código")');
v.querySelector('#pc-cod-in').value = 'trc39';
v.querySelector('#pc-ver-btn').onclick();
ok(/Es la <b>entrega N°2<\/b>/.test(v.querySelector('#pc-ver-res').innerHTML), 'tipeando el código de la hoja: "Es la entrega N°2…"');
v.querySelector('#pc-cod-in').value = 'ABCDE';
v.querySelector('#pc-ver-btn').onclick();
ok(/no es un código de este plan/.test(v.querySelector('#pc-ver-res').innerHTML), 'un código falso: "no es un código de este plan"');

console.log('\n5) Buscar el plan cuando viene el cliente');
const planes = [plan, { nro: 7, cliente: { nombre: 'Ana Gómez', dni: '40999888' } }];
const B = q => ctx.pcBuscar(planes, q).map(p => p.nro).join();
ok(B('12') === '12' && B('N°12') === '12' && B('#7') === '7', 'por el N° de la hoja');
ok(B('juan') === '12' && B('gomez ana') === '7' && B('GÓMEZ') === '7' && B('ana') === '7' && B('30111222') === '12' && B('55554444') === '12', 'por nombre (con o sin tildes), DNI o teléfono');

console.log('\n6) La caja y la hoja impresa');
const cj = leer('caja.js');
ok(/codigo: \(typeof pcNuevoCodigo === 'function'\) \? pcNuevoCodigo\(\[\]\)/.test(cj), 'la primera entrega (al abrir el plan) ya lleva código');
ok(/const codigo = \(typeof pcNuevoCodigo === 'function'\) \? pcNuevoCodigo\(typeof pcCodigosDe === 'function' \? pcCodigosDe\(p\) : \[\]\)/.test(cj), 'cada entrega nueva: código nuevo, sin repetir los del plan');
ok(/pcAnotar\(p, p\.pagos\.length, \(\) => _planImprimir\(p, monto, metodo\)\)/.test(cj), 'al registrar, la pantalla de "anotá en la hoja" (imprimir queda como opción)');
ok(/planCodigo: codigo/.test(cj) && /_planAplicarPago\(movData\.planId, planReverted, movData\.metodoPago, movData\.createdAt, movData\.planCodigo\)/.test(cj), 'el código queda en el cobro: si se borra y se deshace, vuelve con el mismo');
ok(/onclick="_planVerificarSel\(\)">🔎 Verificar la hoja/.test(cj) && /class="pd-cod"/.test(cj), 'en el plan: los códigos y "🔎 Verificar la hoja"');
const ch = leer('caja.html');
ok(/id="planes-buscar"/.test(ch) && /class="pp-pasos"/.test(ch) && /Al registrar te sale un <b>código<\/b>/.test(ch), 'el buscador de planes y los pasos en la pantalla de la entrega');
ok(/<script src="plan-entregas\.js"><\/script>/.test(ch), 'la caja carga plan-entregas.js');
const pr = leer('print.js');
ok(/<th>Código<\/th><th>Firma del local<\/th>/.test(pr) && /<td class="cod"><\/td><td><\/td><\/tr>/.test(pr), 'la hoja del cliente: columna "Código" (en blanco para escribirlo a mano)');
ok(/<td class="cod">\$\{_pr\(x\.codigo \|\| '—'\)\}<\/td><td class="sist">en sistema/.test(pr), 'las entregas que ya están, impresas con su código');
ok(/una entrega anotada sin su código no se reconoce/.test(pr), 'y en las condiciones: sin código no vale');

console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
process.exit(fails ? 1 : 0);
