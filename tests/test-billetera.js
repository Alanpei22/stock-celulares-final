// 👛 Billetera: la plata del dueño, negocio y personal, aparte de la caja.
// Alan (11/12): "necesito una webapp para usar de billetera: anotar ingresos,
// gastos, y que esté sincronizado con los ingresos de TechPoint". Eligió: dos
// carteras separadas, que entre sola "lo que me llevo al cerrar", solo él.
const fs = require('fs'), vm = require('vm'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');
const ctx = { console, Math, Date, JSON, Number, String, Array, Object, window: { BIL_AUTOARRANQUE: false }, localStorage: { getItem: () => null, setItem() {} } };
vm.createContext(ctx);
vm.runInContext(leer('billetera.js'), ctx, { filename: 'billetera.js' });
const run = c => vm.runInContext(c, ctx);

console.log('\n1) Las cuentas');
ctx.M = [
  { tipo: 'ingreso', monto: 300000, cuenta: 'efectivo', fecha: '2026-12-10', billetera: 'personal' },
  { tipo: 'egreso', monto: 85000, cuenta: 'mp', fecha: '2026-12-08', cat: 'Comida', billetera: 'personal' },
  { tipo: 'egreso', monto: 15000, cuenta: 'mp', fecha: '2026-12-09', cat: 'Comida', billetera: 'personal' },
  { tipo: 'egreso', monto: 42000, cuenta: 'banco', fecha: '2026-11-30', cat: 'Servicios', billetera: 'personal' },
  { tipo: 'pase', monto: 50000, cuenta: 'efectivo', cuentaDestino: 'banco', fecha: '2026-12-10', billetera: 'personal' },
  { tipo: 'ajuste', monto: 100000, cuenta: 'banco', fecha: '2026-12-01', billetera: 'personal' },
];
const t = run('bilSumar(M)');
ok(t.saldo === 300000 - 85000 - 15000 - 42000 + 100000, 'el saldo: ingresos − gastos + ajustes (los pases no cambian el total)', t.saldo);
ok(t.cuentas.efectivo === 250000 && t.cuentas.banco === 108000 && t.cuentas.mp === -100000, 'cada cuenta por separado, con el pase de efectivo a banco', t.cuentas);
ok(t.ingresos === 300000 && t.egresos === 142000, 'el ajuste no cuenta como ingreso');
const mes = run("bilDelMes(M, '2026-12')");
ok(mes.length === 5, 'los movimientos del mes', mes.length);
ok(JSON.stringify(run("bilPorCategoria(bilDelMes(M, '2026-12'))")) === '[{"cat":"Comida","total":100000}]', '¿en qué se fue? por categoría');
ok(run("bilMesMover('2026-12', 1)") === '2027-01' && run("bilMesMover('2026-01', -1)") === '2025-12', 'pasar de mes, con cambio de año');

console.log('\n2) Negocio y personal, separados');
ok(run("bilEsPersonal({ billetera: 'personal' })") && !run('bilEsPersonal({ tipo: "ingreso" })'), 'lo personal va marcado; lo de siempre es del negocio');
const [neg, per] = run("bilPaseAPersonal(200000, 'efectivo', 'banco', '2026-12-11', '2026-12-11T15:00:00.000Z')");
ok(neg.tipo === 'egreso' && neg.monto === 200000 && !neg.billetera && neg.cuenta === 'efectivo', '"Pasar a Personal": sale del negocio…');
ok(per.tipo === 'ingreso' && per.billetera === 'personal' && per.cuenta === 'banco' && per.par === neg.par, '…y entra en personal, los dos atados');
const aj = run("bilAjusteMov('banco', 58000, 120000, '2026-12-11', 'x', true)");
ok(aj.tipo === 'ajuste' && aj.monto === 62000 && aj.billetera === 'personal', '"en el banco hay $120.000": queda la diferencia como ajuste');
ok(run("bilAjusteMov('banco', 5, 5, 'f', 't', false)") === null, 'si ya estaba bien, no anota nada');

console.log('\n3) Sincronizado con TechPoint y privado');
const src = leer('billetera.js');
ok(/db\.collection\('caja_dueno_movimientos'\)/.test(src) && /doc\('cajaDuenoSaldo'\)/.test(src), 'el negocio es la Caja Dueño: lo que se aparta al cerrar la caja entra solo');
ok(/where\('fecha', '>=', ini\)\.where\('fecha', '<=', fin\)\.onSnapshot/.test(src), 'en vivo: el cierre del local aparece al toque');
ok(/tpCuentaDueno\(\)/.test(src) && /match \/caja_dueno_movimientos\/\{doc\} \{ allow read, write: if esDueno\(\); \}/.test(leer('firestore.rules')), 'solo el dueño (y la colección ya es solo del dueño en las reglas)');
ok(/m\.billetera !== 'personal'/.test(leer('caja_extra.js')) && /billetera === 'personal'\) return false/.test(leer('finanzas-report.js')), 'la Caja Dueño y el informe financiero dejan afuera lo personal');
ok(/<script src="billetera\.js"><\/script>/.test(leer('billetera.html')) && /manifest-billetera\.json/.test(leer('billetera.html')) && /href="billetera\.html"/.test(leer('caja.html')), 'página aparte, instalable, y se entra desde la Caja Dueño');

console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
process.exit(fails ? 1 : 0);
