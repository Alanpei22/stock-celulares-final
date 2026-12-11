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
{ const cx = leer('caja_extra.js');
  // la lista (filter) y el recalcular (cdMovsQueCuentan) dejan afuera todo lo que tenga `billetera`
  ok(/filter\(m => !m\.billetera\)/.test(cx) && /filter\(m => m && !m\.billetera\)/.test(cx) && /cdMovsQueCuentan\(snap\.docs/.test(cx)
     && /if \(m\.billetera\) return false/.test(leer('finanzas-report.js')), 'la Caja Dueño y el informe financiero dejan afuera lo personal y las boletas guardadas'); }
ok(/<script src="billetera\.js"><\/script>/.test(leer('billetera.html')) && /manifest-billetera\.json/.test(leer('billetera.html')) && /href="billetera\.html"/.test(leer('caja.html')), 'página aparte, instalable, y se entra desde la Caja Dueño');

console.log('\n4) Empezar de cero (Alan, 11/12: "que se borre el historial que tiene")');
ctx.H = [
  { ts: '2026-11-20T10:00:00.000Z', tipo: 'ingreso', monto: 500000, cuenta: 'efectivo' },
  { ts: '2026-12-11T15:00:00.000Z', tipo: 'ajuste', monto: -500000, cuenta: 'efectivo' },
  { ts: '2026-12-11T16:00:00.000Z', tipo: 'egreso', monto: 2000, cuenta: 'efectivo' },
  { fecha: '2026-12-01', tipo: 'ingreso', monto: 7000, cuenta: 'mp' },
];
const vis = run("bilDesdeInicio(H, '2026-12-11T15:00:00.000Z')");
ok(vis.length === 1 && vis[0].monto === 2000, 'no se muestra nada de antes (ni el ajuste a cero de ese momento)', vis);
ok(run('bilDesdeInicio(H, null)').length === 4, 'sin empezar de cero se ve todo');
const aj0 = run("bilAjustesACero({ efectivo: 920000, banco: -15000, mp: 0 }, '2026-12-11T15:00:00.000Z', false)");
ok(aj0.length === 2 && aj0[0].monto === -920000 && aj0[1].monto === 15000 && aj0.every(m => m.tipo === 'ajuste' && !m.billetera), 'un ajuste por cuenta deja el saldo en $0 (y no cuenta como gasto)', aj0);
ok(run("bilAjustesACero({ efectivo: 1000 }, 't', true)")[0].billetera === 'personal', 'los de personal van marcados como personales');
ok(!/\.delete\(\)[^\n]*historial/.test(src) && /doc\('billetera'\)/.test(src) && /no se borra nada/i.test(src), 'no borra nada: guarda desde cuándo arranca (config/billetera)');

console.log('\n5) 🎤 Dictar y 📷 boletas (Alan, 11/12)');
const props = run(`bilPropuestas([{ tipo: 'egreso', monto: 2000, desc: 'Repuestos', cat: 'Mercadería', cuenta: 'efectivo', billetera: 'negocio' },
  { tipo: 'ingreso', monto: 5000, desc: 'Venta', cuenta: 'mp' }, { tipo: 'egreso', monto: 0, desc: 'sin monto' }], 'negocio')`);
ok(props.length === 2 && props.every(p => p.ok) && props[1].cuenta === 'mp' && props[1].billetera === 'negocio', '"gasté 2000 en repuestos y vendí 5000": dos movimientos para revisar (lo sin monto no)', props);
ctx.__p = props[0];
const mov = run("bilMovDePropuesta(__p, '2026-12-11', 't')");
ok(mov.tipo === 'egreso' && mov.monto === 2000 && mov.cat === 'Mercadería' && !mov.billetera, 'el del negocio se guarda como siempre (va al saldo de la Caja Dueño)');
ctx.__p = Object.assign({}, props[1], { billetera: 'personal', monto: '5000' });
ok(run("bilMovDePropuesta(__p, '2026-12-11', 't')").billetera === 'personal' && run("bilMovDePropuesta(__p, '2026-12-11', 't')").monto === 5000, 'el que marcaste personal, a personal');
ok(/action: 'billeteraDictado'/.test(src) && /action: 'billeteraComprobante'/.test(src), 'la IA arma los movimientos (dictado y boleta)');
ok(/bilAnotarPropuestas/.test(src) && !/bilInterpretar[\s\S]{0,1200}_bilCol\(\)\.add/.test(src), 'nunca se guarda solo: primero se revisa y se toca "Anotar"');
ok(/SpeechRecognition \|\| window\.webkitSpeechRecognition/.test(src) && /rec\.lang = 'es-AR'/.test(src), 'la voz la pasa a texto el navegador, en castellano');
ok(/billetera: 'adjunto', tipo: 'adjunto'/.test(src) && /m\.adjuntoId = adjuntoId/.test(src) && /bilVerAdjunto/.test(src), 'la boleta o la factura queda guardada con el movimiento (📎), en la colección privada del dueño');
ok(/filter\(m => !m\.billetera\)/.test(src), 'las boletas guardadas no aparecen como movimientos del negocio');
ok(/accept = 'image\/\*,application\/pdf'/.test(src) && /BIL_ADJ_MAX = 700 \* 1024/.test(src), 'fotos y PDF, hasta 700 KB (entra en un documento)');

(async () => {
  console.log('\n6) Lo que contesta la IA (api/ai.js)');
  const ai = await import('data:text/javascript;base64,' + Buffer.from(leer('api/ai.js').replace(/^import .*$/m, 'const corteSiNoAutorizadoEdge = async () => null;')).toString('base64'));
  const d = ai.parsearDictado('{"movimientos":[{"tipo":"egreso","monto":"2.000","desc":"Repuestos","cat":"Mercadería"},{"tipo":"ingreso","monto":5000,"desc":"Venta","cuenta":"mp","billetera":"personal"},{"tipo":"egreso","monto":0,"desc":"x"}],"duda":""}', 'negocio');
  ok(d.movimientos.length === 2 && d.movimientos[0].monto === 2000 && d.movimientos[0].cuenta === 'efectivo' && d.movimientos[0].billetera === 'negocio' && d.movimientos[1].billetera === 'personal', 'el dictado: montos limpios, cuenta y billetera (sin monto no va)', d);
  ok(ai.parsearDictado('nada') === null && ai.parsearDictado('{"movimientos":[],"duda":"No dijiste cuánto"}').duda === 'No dijiste cuánto', 'si no entendió, lo dice (no inventa)');
  const c = ai.parsearComprobante('{"legible":true,"tipo":"egreso","monto":"$ 12.500,50","fecha":"2026-12-01","proveedor":"Edenor","desc":"Luz","cat":"Servicios"}');
  ok(c && c.monto === 12501 && c.fecha === '2026-12-01' && c.desc === 'Luz', 'la boleta: total en pesos y fecha', c);
  ok(ai.parsearComprobante('{"legible":false}') === null && ai.parsearComprobante('{"legible":true,"monto":0}') === null, 'ilegible o sin monto: no se inventa');
  const api = leer('api/ai.js');
  ok(/action === 'billeteraComprobante'/.test(api) && /type: 'document', source: \{ type: 'base64', media_type: 'application\/pdf'/.test(api), 'lee fotos y también facturas en PDF');
  console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
  process.exit(fails ? 1 : 0);
})();
