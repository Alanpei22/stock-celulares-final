// 🟢🔴 Semáforo de la impresora de la caja (impresora-semaforo.js)
const fs = require('fs'), path = require('path'), vm = require('vm');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const { semEstado } = require('../impresora-semaforo.js');
const T = Date.parse('2026-12-28T15:00:00Z'), min = n => T - n * 60e3;
const r = o => Object.assign({ tipos: { etiqueta: true }, nombre: 'PC CAJA', latido: min(2), qz: true }, o);
console.log('1) Qué color');
ok(semEstado(null, T) === null && semEstado({ tipos: {} }, T) === null, 'sin compu configurada: no muestra nada');
ok(semEstado(r(), T).color === 'verde', 'avisó hace 2 minutos y QZ contesta: verde');
ok(semEstado(r({ latido: min(12) }), T).color === 'verde', 'se perdió un aviso: todavía verde (no alarma de más)');
let e = semEstado(r({ latido: min(20) }), T);
ok(e.color === 'rojo' && /PC CAJA no avisa hace 20 minutos/.test(e.largo), '20 minutos sin avisar: rojo, y dice hace cuánto', e);
ok(/hace 16 horas/.test(semEstado(r({ latido: min(960) }), T).largo) && /hace 3 días/.test(semEstado(r({ latido: min(4320) }), T).largo), 'horas y días, en criollo');
e = semEstado(r({ qz: false }), T);
ok(e.color === 'rojo' && /QZ Tray/.test(e.corto), 'compu prendida pero QZ Tray cerrado: rojo, y dice qué abrir', e);
ok(semEstado(r({ latido: null }), T).color === 'gris', 'versión vieja que no avisa: gris, no rojo');

(async () => {
console.log('2) La compu de la caja avisa');
const esc = [];
const nodo = () => ({ style: {}, appendChild() {}, remove() {}, innerHTML: '' });
const ctx = { console, setTimeout: (f, ms) => { const t = setTimeout(f, ms); if (t.unref) t.unref(); return t; }, clearTimeout, setInterval: () => 0, Date, Math, Number, Promise, String, localStorage: { getItem: () => null, setItem() {} },
  document: { getElementById: () => null, querySelectorAll: () => [], createElement: nodo, head: nodo(), body: nodo() }, window: { addEventListener() {} },
  db: { collection: c => ({ doc: d => ({ update: async v => { esc.push([c + '/' + d, v]); } }) }) },
  qzEsServidor: () => true, _qzServUnsub: () => {}, qzConectar: async () => true, _qzRemota: () => null };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(DIR + 'impresora-semaforo.js', 'utf8').replace("if (typeof module", "if (false && typeof module"), ctx);
await ctx.semLatir();
ok(esc.length === 1 && esc[0][0] === 'config/impresoraRemota' && esc[0][1].qz === true && esc[0][1].latido > 0, 'escribe la señal con QZ andando', esc);
ctx.qzConectar = async () => { throw new Error('cerrado'); };
await ctx.semLatir();
ok(esc[1][1].qz === false && ctx.semActual().color === 'rojo', 'con QZ cerrado lo avisa (y en esa compu sale la barra roja)', esc[1]);
await ctx.semLatir();
ok(esc.length === 2, 'mientras sigue igual prueba seguido, pero no gasta escrituras');
ctx._qzServUnsub = null; await ctx.semLatir();
ok(esc.length === 2, 'una segunda ventana de la misma compu no escribe');
console.log('3) El celu, al mandar');
let v = r({ latido: Date.now() - 60 * 60e3 }), lecturas = 0;
Object.assign(ctx, { qzEsServidor: () => false, _qzRemota: () => v, qzRemotaLeer: async () => { lecturas++; } });
ok(/NO va a salir todavía/.test(await ctx.semAvisoEnvio()) && lecturas === 1, 'en rojo vuelve a mirar antes de alarmar, y si sigue, lo dice');
ctx.qzRemotaLeer = async () => { v = r({ latido: Date.now() }); };
v = r({ latido: Date.now() - 60 * 60e3 });
ok((await ctx.semAvisoEnvio()) === '', 'si la prendieron recién, no alarma al cuete');
const qz = fs.readFileSync(DIR + 'qz-print.js', 'utf8'), ix = fs.readFileSync(DIR + 'index.html', 'utf8');
ok(/semAvisoEnvio\(\)/.test(qz) && /latido: v\.latido/.test(qz), 'qz-print.js lo usa');
ok((ix.match(/data-semaforo/g) || []).length === 2 && /src="impresora-semaforo\.js"/.test(ix) && /src="impresora-semaforo\.js"/.test(fs.readFileSync(DIR + 'caja.html', 'utf8')), 'la lucecita está al cargar un equipo y al tomar una reparación');
console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
process.exit(fails ? 1 : 0);
})();
