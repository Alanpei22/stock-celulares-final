// "vs ayer" del neto del día, contra ayer A LA MISMA HORA.
// Alan (10/12, captura de las 9 AM): "▼ 100% VS AYER" en rojo con el día
// recién abierto: se comparaba lo de hoy contra ayer ENTERO.
const fs = require('fs'), vm = require('vm'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');
const desde = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i + a.length); if (i < 0 || j < 0) throw new Error('no está: ' + a); return s.slice(i, j); };

const el = { textContent: '', title: '', classList: { s: new Set(['hidden']), add(...c) { c.forEach(x => this.s.add(x)); }, remove(...c) { c.forEach(x => this.s.delete(x)); } } };
const ctx = { console, Math, Date, JSON, Number, Array,
  document: { getElementById: () => el }, fmt: n => '$' + Math.round(Math.abs(n)).toLocaleString('es-AR'),
  _todayAR: () => '2026-12-10', currentDate: '2026-12-10', MOVIMIENTOS: [] };
vm.createContext(ctx);
const cj = leer('caja.js');
vm.runInContext('var currentDate = "2026-12-10";' + desde(cj, 'let _yesterdayNeto = null;', 'async function _loadYesterdayStats') + desde(cj, 'function _renderVsYesterday(', '// (updateCajaResumen'), ctx);
const run = c => vm.runInContext(c, ctx);
const hora = h => Date.parse(`2026-12-10T${h}:00-03:00`);
const oculto = () => el.classList.s.has('hidden');
// Ayer: 9:30 +20.000, 12:00 +50.000, 18:00 +100.000, 19:00 gasto 10.000
run(`_yesterdayMovs = [{ min: ${_m('09:30')}, v: 20000 }, { min: ${_m('12:00')}, v: 50000 }, { min: ${_m('18:00')}, v: 100000 }, { min: ${_m('19:00')}, v: -10000 }]`);
function _m(hhmm) { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; }

console.log('\n1) A la mañana, sin movimientos');
run(`_renderVsYesterday(0, ${hora('09:01')})`);
ok(oculto(), 'sin movimientos hoy no aparece (antes: "▼ 100% vs ayer" en rojo)');
run('MOVIMIENTOS = [{ id: 1 }]');
run(`_renderVsYesterday(15000, ${hora('09:15')})`);
ok(oculto(), 'si ayer a esa hora todavía no había nada, tampoco (no hay con qué comparar)');

console.log('\n2) Contra ayer a la misma hora');
run(`_renderVsYesterday(30000, ${hora('10:00')})`);
ok(!oculto() && el.textContent === '▲ 50% vs ayer a esta hora' && el.classList.s.has('vs-up'), '10:00 hoy $30.000 vs ayer a las 10 $20.000: ▲ 50%', el.textContent);
run(`_renderVsYesterday(35000, ${hora('12:30')})`);
ok(el.textContent === '▼ 50% vs ayer a esta hora' && el.classList.s.has('vs-down'), '12:30 hoy $35.000 vs $70.000: ▼ 50% (no contra el día entero)', el.textContent);
run(`_renderVsYesterday(160000, ${hora('20:00')})`);
ok(el.textContent === '= 0% vs ayer a esta hora', 'a la noche ya es contra el día entero de ayer (con el gasto)', el.textContent);
ok(/Ayer hasta esta hora: \$160\.000/.test(el.title), 'y al pasar el mouse dice cuánto era');

console.log('\n3) Los botones, arriba de la barra de abajo');
const css = leer('caja.css');
ok(/\.fab-wrap, \.gsearch-fab \{ bottom: calc\(24px \+ 64px \+ env\(safe-area-inset-bottom\)\); \}/.test(css), 'en el celu el ＋ y la lupa quedan arriba de Inicio/Caja/Accesorios/Reparaciones');
ok(css.indexOf('.fab-wrap, .gsearch-fab { bottom: calc(') > css.indexOf('.gsearch-fab {\n'), 'la regla va después de la de la lupa (si no, la pisa)');
ok(/body\.has-sidebar \.fab-wrap, body\.has-sidebar \.gsearch-fab \{ bottom: 24px; \}/.test(css), 'en la compu grande (sin barra abajo) vuelven a su lugar');

console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
process.exit(fails ? 1 : 0);
