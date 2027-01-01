// 🛟 Copias de seguridad y 💓 el pulso (28/12). La copia automática llevaba solo
// los equipos, y las tareas programadas de GitHub no corrieron nunca (GitHub
// solo corre las de la rama principal, que es la app vieja). Se prueba con un
// Firestore y un Storage de mentira: que la copia lleve todo, que se pueda
// volver a abrir, que no se pase del cupo, que siga donde quedó, y que cada
// tarea del día salga una sola vez.
const fs = require('fs'), vm = require('vm'), path = require('path'), zlib = require('zlib');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');
// ESM → algo que corre en vm (los import los pone la prueba)
const plano = f => leer(f).replace(/^import .*$/gm, '').replace(/export default async function handler/, 'async function handler').replace(/^export /gm, '');

const ID = '__name__';
let LECTURAS = 0;
function base(datos) {
  const consulta = (nom, docs, f = [], desde = null, lim = Infinity, grupo = false) => ({
    where: (c, o, v) => consulta(nom, docs, [...f, [c, o, v]], desde, lim, grupo),
    orderBy: () => consulta(nom, docs, f, desde, lim, grupo),
    startAfter: d => consulta(nom, docs, f, d, lim, grupo),
    limit: n => consulta(nom, docs, f, desde, n, grupo),
    doc: id => ({ id,
      get: async () => ({ exists: !!(datos[nom] || {})[id], data: () => (datos[nom] || {})[id] }),
      set: async (d, o) => { datos[nom] = datos[nom] || {}; const prev = datos[nom][id] || {}; datos[nom][id] = o && o.merge ? mezclar(prev, d) : d; } }),
    get: async () => {
      const cmp = { '==': (a, b) => a === b, '>=': (a, b) => a >= b, 'in': (a, b) => b.includes(a) };
      const clave = ([id, d, p]) => grupo ? p : id;
      let l = docs().sort((a, b) => clave(a) < clave(b) ? -1 : 1)
        .filter(([id, d]) => f.every(([c, o, v]) => { const x = c === ID ? id : d[c]; return x !== undefined && cmp[o](x, v); }));
      if (desde) l = l.filter(e => clave(e) > desde);
      l = l.slice(0, lim); LECTURAS += Math.max(1, l.length);
      return { docs: l.map(([id, d, p]) => ({ id, ref: { path: p }, data: () => d })) };
    },
  });
  const mezclar = (a, b) => { const r = { ...a }; for (const k in b) r[k] = b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object' && !Array.isArray(a[k]) ? mezclar(a[k], b[k]) : b[k]; return r; };
  const db = {
    datos,
    collection: n => consulta(n, () => Object.entries(datos[n] || {}).map(([id, d]) => [id, d, `${n}/${id}`])),
    collectionGroup: n => consulta(n, () => Object.entries(datos['*' + n] || {}).map(([p, d]) => [p.split('/').pop(), d, p]), [], null, Infinity, true),
    listCollections: async () => Object.keys(datos).filter(k => k[0] !== '*').map(id => ({ id })),
    runTransaction: async fn => fn({ get: r => r.get(), set: (r, d, o) => r.set(d, o) }),
  };
  return db;
}
const balde = () => { const a = {}; return { a, borrados: [],
  file: n => ({ save: async b => { a[n] = b; }, download: async () => [a[n]], delete: async () => { delete a[n]; } }),
  deleteFiles: async function ({ prefix }) { this.borrados.push(prefix); Object.keys(a).filter(k => k.startsWith(prefix)).forEach(k => delete a[k]); } }; };
const abrir = b => JSON.parse(zlib.gunzipSync(b).toString());

const mensajes = [];
const ctx = { console: { ...console, error() {}, warn() {} }, Buffer, zlib, JSON, Object, Array, String, Number, Math, Date, Uint8Array, RegExp, Error, Promise,
  process: { env: { CRON_SECRET: 'x', TELEGRAM_BOT_TOKEN: 't', TELEGRAM_CHAT_ID: 'c' } },
  avisarDueno: async (_db, texto) => { mensajes.push(texto); return { ok: true }; },
  admin: { firestore: { FieldPath: { documentId: () => ID } } }, getAdmin: () => ctx.__admin };
vm.createContext(ctx);
vm.runInContext(plano('api/_cron-backup.js') + '\nthis.B = { bkPlano, copiaDiaria, copiaCompleta, bkMotivo, handler, bkDia };', ctx);
const B = ctx.B;
const muchos = (n, f) => Object.fromEntries(Array.from({ length: n }, (_, i) => ['d' + String(i).padStart(5, '0'), f(i)]));

(async () => {
  const HOY = new Date().toISOString(), VIEJO = '2026-01-10T12:00:00.000Z', dia = B.bkDia();
  const datos = () => ({
    planes: { p1: { nro: 14, pagado: 100000, creado: { toDate: () => new Date(VIEJO) } } }, canjes: {}, vales: { VP1: { estado: 'activo' } },
    config: { owner: { pinHash: 'secreto' }, repairsMeta: { next: 9 } }, equipos_arreglo: {},
    stock: { a: { vendido: false, modelo: 'A15' }, b: { vendido: true, fecha_venta: HOY }, c: { vendido: true, fecha_venta: VIEJO } },
    repairs: muchos(1200, i => ({ nOrden: i, estado: 'entregado', fechaIngreso: i > 1195 ? HOY : VIEJO })),
    caja_movimientos: muchos(900, i => ({ monto: i, fecha: i > 890 ? dia : '2026-01-10' })),
    clientes: muchos(300, i => ({ nombre: 'Cliente ' + i })), placas: { x: { modelo: 'iPhone 11' } },
    '*fotos': { 'placas/x/fotos/f1': { img: 'z'.repeat(500000) } },
    cola_impresion: { q: {} }, backups: { viejo: {} }, accessLogs: { l: {} }, coleccion_nueva: { n1: { dato: 1 } },
  });

  console.log('\n1) La copia de todos los días');
  let db = base(datos()), st = balde();
  let r = await B.copiaDiaria(db, st, dia, Date.now());
  const D = abrir(st.a[`copias/diaria/${dia}.json.gz`]);
  ok(D.planes.length === 1 && D.vales.length === 1 && D.stock.length === 1 && D.stock_vendidos.length === 1, 'planes (quién debe), vales, equipos del local y lo vendido estos días', Object.fromEntries(Object.entries(D).map(([k, v]) => [k, v.length])));
  ok(D.repairs_ingresadas.length === 4 && D.caja_movimientos.length === 9, 'las reparaciones y la caja de los últimos días');
  ok(!JSON.stringify(D).includes('secreto') && D.config.length === 1, 'el PIN de dueño NO va en la copia');
  ok(D.planes[0].creado.__fecha === VIEJO && D.planes[0].__id === 'planes/p1', 'fechas de Firebase e identificadores se guardan para poder volver a cargarlos', D.planes[0]);
  ok(r.fallaron.length === 0, 'sin nada afuera', r.fallaron);

  console.log('\n2) La completa: de a partes, sin comerse el cupo');
  db = base(datos()); st = balde(); LECTURAS = 0;
  let c = null, dias = 0, maxDia = 0, res;
  do { const antes = LECTURAS; res = await B.copiaCompleta(db, st, c, '2026-12-28', { tope: 500 }); c = JSON.parse(JSON.stringify(res.ciclo)); dias++; maxDia = Math.max(maxDia, LECTURAS - antes); } while (!res.lista && dias < 30);
  ok(res.lista && dias >= 5, `termina sola en varios días (${dias} con tope 500)`, dias);
  ok(maxDia <= 520, 'nunca lee mucho más que el tope del día', maxDia);
  const todo = Object.keys(st.a).filter(k => !k.includes('0000-')).map(k => abrir(st.a[k]));
  const de = col => todo.filter(x => x.col === col).flatMap(x => x.docs.map(d => d.__id));
  ok(de('repairs').length === 1200 && new Set(de('repairs')).size === 1200, 'todas las reparaciones, ni una repetida ni salteada entre un día y otro', de('repairs').length);
  ok(de('caja_movimientos').length === 900 && de('clientes').length === 300 && de('stock').length === 3, 'toda la caja, los clientes y los equipos (también los vendidos)');
  ok(de('coleccion_nueva').length === 1, 'una sección nueva entra sola, sin acordarse de sumarla');
  ok(de('*fotos')[0] === 'placas/x/fotos/f1', 'y las fotos guardadas adentro de las placas');
  ok(!de('cola_impresion').length && !de('backups').length && !JSON.stringify(todo).includes('secreto'), 'sin la cola de impresión, los backups viejos ni el PIN');
  const ind = abrir(st.a['copias/completa/2026-12-28/0000-indice.json.gz']);
  ok(ind.docs >= 2400 && ind.partes === todo.length, 'con un índice de lo que tiene', ind);

  console.log('\n3) Si algo falla, avisa');
  db = base(datos()); st = balde();
  ctx.__admin = { firestore: () => db, storage: () => ({ bucket: () => st }) };
  const llamar = async () => { let e = 200, j; await B.handler({ headers: { authorization: 'Bearer x' } }, { status(n) { e = n; return this; }, json(o) { j = o; return this; } }); return [e, j]; };
  let [e1, j1] = await llamar();
  ok(e1 === 200 && j1.ok && db.datos.config.backupEstado.diaria.dia === dia && mensajes.length === 0, 'cuando sale bien lo anota y no molesta con un mensaje', [e1, j1]);
  const parte1 = JSON.stringify(db.datos.config.backupEstado.ciclo || db.datos.config.backupEstado.completas);
  await llamar();
  ok(JSON.stringify(db.datos.config.backupEstado.ciclo || db.datos.config.backupEstado.completas) === parte1, 'pedir otra copia el mismo día no avanza la completa (cupo)');
  st.file = () => ({ save: async () => { const e = new Error('storage: does not have permission'); e.code = 403; throw e; } });
  [e1, j1] = await llamar();
  ok(e1 === 500 && /no tiene permiso/.test(mensajes[0] || '') && /no tiene permiso/.test(db.datos.config.backupEstado.error.motivo), 'si no puede guardar, manda Telegram y lo deja anotado', [e1, mensajes]);
  ok(B.bkMotivo({ code: 8, message: 'x' }).includes('cupo'), 'el cupo agotado se explica en criollo');

  console.log('\n4) 💓 El pulso: cada tarea una vez por día');
  const cp = { console, Date, Object, String, Number, process: { env: {} }, getAdmin: () => null, verificarSesion() {}, esDuenoUid() {}, principal: m => m.default };
  vm.createContext(cp);
  vm.runInContext(plano('api/_pulso.js').replace(/\(\) => import\(([^)]*)\)/g, '() => $1') + '\nthis.P = { pendientes, sePuede, reclamarTarea, terminarTarea, TAREAS_DIA, horarioEstado, handler };', cp);
  const P = cp.P, T = h => Date.parse(`2026-12-28T${h}:00-03:00`);
  ok(P.pendientes({}, T('08:30')).length === 0, 'a las 8:30, nada');
  ok(P.pendientes({}, T('10:35')).join() === 'oficina,demoradas,backup', '10:35: el "para hacer hoy", las demoradas y la copia', P.pendientes({}, T('10:35')));
  ok(P.pendientes({}, T('19:20')).join() === 'resumen,backup', '19:20: el resumen del día (el de la mañana ya no)', P.pendientes({}, T('19:20')));
  ok(P.pendientes({}, T('20:35')).join() === 'resumen,cierre,salidas,transferencias,backup', '20:35, ya cerrado: caja sin cerrar, salidas sin fichar y las transferencias', P.pendientes({}, T('20:35')));
  ok(!P.pendientes({}, T('20:05')).includes('cierre'), 'a las 20:05 todavía están cerrando: no avisa');
  ok(!P.pendientes({}, T('10:35') - 864e5).includes('demoradas'), 'el domingo no molesta con las demoradas');
  const hE = P.horarioEstado({ activo: true, hora: 9 });
  ok(P.pendientes({}, T('09:10'), { estado: hE }).includes('estado') && !P.pendientes({}, T('08:50'), { estado: hE }).includes('estado') && !P.pendientes({}, T('13:10'), { estado: hE }).includes('estado') && P.horarioEstado({ activo: false, hora: 9 }) === null, 'el "estado de hoy", a la hora elegida (y no a la noche)', hE);
  // Vercel, sin nadie con la app abierta: hace todas las que falten, una vez
  const dv = base({ config: {} }); const corridas = []; let sesiones = 0;
  Object.assign(cp, { getAdmin: () => ({ firestore: () => dv }), verificarSesion: async () => { sesiones++; return { ok: false }; } });
  cp.process.env.CRON_SECRET = 'x'; cp.Date = class extends Date { static now() { return T('21:30'); } };
  Object.keys(P.TAREAS_DIA).forEach(k => { P.TAREAS_DIA[k].cargar = async () => ({ default: async (rq, rs) => { corridas.push(k); rs.status(200).json({ ok: true }); } }); });
  const pega = async h => { let e = 200, j; const rs = { status(n) { e = n; return this; }, json(o) { j = o; return this; } }; await P.handler({ method: 'GET', headers: h, query: {} }, rs); return [e, j]; };
  const [v1] = await pega({ authorization: 'Bearer x' }); await pega({ authorization: 'Bearer x' });
  ok(v1 === 200 && corridas.join() === 'resumen,cierre,salidas,transferencias,backup' && !sesiones, 'la llamada de Vercel a la noche las hace todas, y la segunda no repite ninguna', corridas);
  const [v2] = await pega({ authorization: 'Bearer otra' });
  ok(v2 === 405 || v2 === 401, 'con otra clave no entra', v2);
  const vj = JSON.parse(leer('vercel.json')).crons;
  ok(vj.length === 3 && vj.every(c => c.path === '/api/cron?tarea=pulso' && /^\d+ \d+ \* \* \*$/.test(c.schedule)), 'vercel.json: una vez por día cada una (el plan gratis rechaza el deploy si es más seguido)', vj);
  cp.Date = Date;
  const dp = base({ config: {} });
  ok(await P.reclamarTarea(dp, 'oficina', T('10:35')) === true && await P.reclamarTarea(dp, 'oficina', T('10:35')) === false, 'si preguntan dos aparatos a la vez, la hace uno solo');
  await P.terminarTarea(dp, 'oficina', T('10:35'), true);
  ok(!P.pendientes(dp.datos.config.tareas, T('11:30')).includes('oficina') && P.pendientes(dp.datos.config.tareas, T('10:40') + 864e5).includes('oficina'), 'hecha: no se repite hoy, y mañana sale de nuevo');
  const err = { dia: '2026-12-28', estado: 'error', t: T('10:35'), intentos: 1 };
  ok(!P.sePuede(err, '2026-12-28', T('10:37')) && P.sePuede(err, '2026-12-28', T('10:45')) && !P.sePuede({ ...err, intentos: 3 }, '2026-12-28', T('12:00')), 'si falló, reintenta en un rato y a la tercera corta');
  const cron = leer('api/cron.js'), pul = leer('api/_pulso.js');
  ok(/verificarSesion\(req\)/.test(pul) && /!esDuenoUid\(s\.uid\)/.test(pul), 'pide una sesión del local, y "copia ahora" es solo del dueño');
  ok(/reclamarTarea\(db, clave, ahora/.test(cron), 'si GitHub llegara a dispararlas, no se duplican los mensajes');

  console.log('\n5) En la app');
  const ca = { console, Date, JSON, Object, Math, Number, String, setTimeout() {}, setInterval() {}, document: { addEventListener() {} } };
  vm.createContext(ca);
  vm.runInContext(leer('pulso.js') + '\nthis.A = { pulsoToca, copiasResumen, PULSO_TAREAS };', ca);
  const A = ca.A;
  ok(Object.keys(P.TAREAS_DIA).filter(k => !P.TAREAS_DIA[k].segunConfig).every(k => A.PULSO_TAREAS[k][0] === P.TAREAS_DIA[k].desde && A.PULSO_TAREAS[k][1] === P.TAREAS_DIA[k].hasta), 'la app y el servidor tienen los mismos horarios');
  ok(!A.pulsoToca(null, T('07:00')) && A.pulsoToca(null, T('10:35')), 'fuera de horario no pregunta');
  const nada = { dia: '2026-12-28', min: 11 * 60, nada: true };
  ok(!A.pulsoToca(nada, T('15:00')) && A.pulsoToca(nada, T('19:16')) && A.pulsoToca(nada, T('09:30') + 864e5), 'con todo hecho deja de preguntar hasta la próxima tarea');
  ok(A.pulsoToca({ dia: '2026-12-28', min: 420, nada: true, proxima: 480 }, T('08:01')) && !A.pulsoToca({ dia: '2026-12-28', min: 485, nada: true, proxima: 480 }, T('08:30')), 'vuelve a preguntar a la hora del "estado de hoy", una vez');
  ok(A.copiasResumen(null).estado === 'nunca' && A.copiasResumen({ diaria: { dia: '2026-01-01', docs: 5, t: 1 } }).estado === 'vieja', 'la pantalla marca en rojo si no hay copia o quedó vieja');
  const hoyDia = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
  ok(A.copiasResumen({ diaria: { dia: hoyDia, docs: 1500, t: 5 } }).estado === 'ok' && A.copiasResumen({ diaria: { dia: hoyDia, docs: 5, t: 5 }, error: { t: 9, motivo: 'x' } }).estado === 'fallo', 'en verde si es de hoy; en amarillo si el último intento falló');
  const cb = {}; vm.createContext(cb);
  const app = leer('app.js'); vm.runInContext(app.slice(app.indexOf('function _backupPartes'), app.indexOf('\n}\n', app.indexOf('function _backupPartes')) + 3), cb);
  const partes = cb._backupPartes(Array.from({ length: 900 }, (_, i) => ({ i, t: 'x'.repeat(1200) })));
  ok(partes.length > 1 && partes.reduce((s, p) => s + p.length, 0) === 900 && partes.every(p => JSON.stringify(p).length < 1000000), 'la copia de equipos del navegador va en partes: ninguna pasa el tope de 1 MB');
  ok(/<script src="pulso\.js">/.test(leer('caja.html')) && /<script defer src="pulso\.js">/.test(leer('index.html')), 'en la caja y en la página principal');
  ok(/match \/\{allPaths=\*\*\} \{\s*allow read, write: if false;/.test(leer('storage.rules')) && !/match \/copias/.test(leer('storage.rules')), 'la carpeta de las copias no se puede abrir desde la app');

  console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
  process.exit(fails ? 1 : 0);
})();
