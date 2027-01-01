// 🔔 La página de equipos le avisa a la app (Alan, 01/01/2027): "Avisame
// cuando entre", "Cotizar mi usado", qué miran y buscan, y las fotos que
// faltan. api/_web.js (servidor) + equipos-web.js (página) + pagina-pedidos.js.
const fs = require('fs'), vm = require('vm'), path = require('path');
const { pathToFileURL } = require('url');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');
const AHORA = Date.parse('2027-01-10T15:00:00Z'), hace = d => new Date(AHORA - d * 864e5).toISOString();

(async () => {
  const W = await import(pathToFileURL(DIR + 'api/_web.js').href);
  const ctx = { console, Math, Date, JSON, Number, String, Array, Object, Set, Map, Promise, parseInt, encodeURIComponent, URLSearchParams, document: { getElementById: () => null } };
  vm.createContext(ctx);
  const utils = leer('utils.js');
  vm.runInContext(utils.slice(utils.indexOf('const MARCAS_CANON'), utils.indexOf('// Escapa los 5')), ctx);
  vm.runInContext(leer('pagina-pedidos.js'), ctx);

  console.log('\n1) ¿Es el que busca?');
  const eq = (modelo, marca = 'Samsung', o = {}) => ({ id: 'e1', marca, modelo, estado: 'Usado', precio: 200000, publicar: true, ...o });
  const si = (busca, e, o) => ctx.pwCoincide({ busca, ...o }, e);
  [['samsung a15', eq('a 15')], ['A15', eq('Galaxy A15')], ['el a15 de samsung 128gb negro', eq('A15 5G')], ['s24fe', eq('S24 FE')], ['galaxy z flip6', eq('Z flip 6')],
    ['iphone 13', eq('iPhone 13', 'iphone')], ['13 pro max', eq('13 Pro Max', 'iPhone')], ['iphone 14promax 256', eq('14 Pro Max', 'iPhone')], ['iPhone SE', eq('SE', 'iPhone')],
    ['moto g54', eq('moto g54', 'Motorola')], ['edge 50 ultra', eq('edge 50 ultra', 'Motorola')], ['redmi note 12', eq('Redmi Note 12', 'Xiaomi')], ['a04 e', eq('Galaxy A04E')], ['iphone 16 128', eq('16', 'iPhone')]]
    .forEach(([b, e]) => ok(si(b, e), `"${b}" → ${e.marca} ${e.modelo}`, [ctx.pwModelo(b), ctx.pwModelo(e.modelo, e.marca)]));
  [['iphone 13', eq('iPhone 13 Pro', 'iPhone')], ['iphone 13 pro', eq('iPhone 13', 'iPhone')], ['a15', eq('A16')], ['iphone 13', eq('Redmi 13', 'Xiaomi')], ['13', eq('Redmi 13', 'Xiaomi')],
    ['s22', eq('S22 ultra')], ['algo barato', eq('A15')], ['samsung', eq('A15')], ['iphone', eq('iPhone 13', 'iPhone')], ['hasta 200000', eq('A15')], ['a04', eq('A04s')]]
    .forEach(([b, e]) => ok(!si(b, e), `"${b}" NO es ${e.marca} ${e.modelo}`, [ctx.pwModelo(b), ctx.pwModelo(e.modelo, e.marca)]));
  ok(!si('a15', eq('A15', 'Samsung', { vendido: true })) && !si('a15', eq('A15', 'Samsung', { reservado: true })) && !si('a15', eq('A15', 'Samsung', { bloqueado: true })), 'vendido, reservado o dado de baja: no se ofrece');
  ok(!si('a15', eq('A15'), { condicion: 'nuevo' }) && si('a15', eq('A15', 'Samsung', { estado: 'Nuevo' }), { condicion: 'nuevo' }) && si('a15', eq('A15'), { condicion: 'usado' }), 'nuevo o usado, como pidió');
  ok(si('a15', eq('A15'), { maximo: 185000 }) && !si('a15', eq('A15'), { maximo: 150000 }), 'si se pasa mucho de lo que quiere gastar, no');

  console.log('\n2) Quién espera algo que ya hay');
  const av = (o = {}) => ({ id: 'a1', tipo: 'aviso', estado: 'nuevo', busca: 'a15', nombre: 'Ana Prueba', tlf: '1100000000', creado: hace(3), ...o });
  const pares = l => ctx.pwPares(l, [eq('A15')], AHORA);
  ok(pares([av()]).length === 1 && pares([av()])[0].equipos[0].id === 'e1', 'hay uno: lo dice');
  ok(!pares([av({ creado: hace(95) })]).length, 'lo pidió hace más de 90 días: no');
  ok(!pares([av({ avisados: ['e1'], avisadoEn: hace(30) })]).length, 'ese equipo ya se lo ofrecieron');
  ok(!pares([av({ avisados: ['otro'], avisadoEn: hace(2) })]).length && pares([av({ avisados: ['otro'], avisadoEn: hace(20) })]).length === 1, 'le escribieron hace poco: no se lo molesta; a los 15 días, sí');
  const msj = ctx.pwMensajeAviso(av(), eq('A15', 'Samsung', { almacenamiento: '128GB' }), 'https://x/equipos');
  ok(/^Hola Ana! /.test(msj) && !/Prueba/.test(msj) && /Samsung A15 128GB \(usado\) a \$200\.000/.test(msj) && /https:\/\/x\/equipos\?eq=e1/.test(msj), 'el mensaje: nombre de pila, equipo, precio y el link', msj);
  ok(!/\$/.test(ctx.pwMensajeAviso(av(), eq('A15', 'Samsung', { ocultarPrecio: true, publicar: false }), 'https://x')) && !/https/.test(ctx.pwMensajeAviso(av(), eq('A15', 'Samsung', { publicar: false }), 'https://x')), '"Consultar precio": no lo dice; sin publicar: sin link');
  ok(/te lo tomamos en \$250\.000 como parte de pago de un iPhone 15/i.test(ctx.pwMensajeUsado({ nombre: 'Ana', modelo: 'iPhone 12', quiere: 'iPhone 15' }, 250000)) && !/\$/.test(ctx.pwMensajeUsado({ nombre: 'Ana', modelo: 'iPhone 12' }, 0)), 'la respuesta al usado, con y sin monto');
  ok(ctx._pwTel('11 2345-6789') === '5491123456789' && ctx._pwTel('01123456789') === '5491123456789' && ctx._pwTel('5491123456789') === '5491123456789' && ctx._pwTel('541123456789') === '5491123456789', 'el teléfono, para WhatsApp');

  console.log('\n3) 📷 Las fotos del día');
  const st = Array.from({ length: 8 }, (_, i) => eq('A' + (10 + i), 'Samsung', { id: 'f' + i, precio: 100000 * (i + 1) }));
  let f = ctx.pwFotosHoy(st, null, '2027-01-10');
  ok(f.ids.join() === 'f7,f6,f5,f4,f3' && f.faltan === 8, 'cinco, empezando por los más caros', f.ids);
  const con = st.map(p => (p.id === 'f7' ? { ...p, fotos: ['https://x/1.jpg'] } : p));
  f = ctx.pwFotosHoy(con, { dia: '2027-01-10', ids: ['f7', 'f6', 'f5', 'f4', 'f3'] }, '2027-01-10');
  ok(f.hechas === 1 && f.quedan.length === 4 && f.ids.length === 5, 'al sacar una baja a 4: no entra otra en su lugar', f);
  ok(ctx.pwFotosHoy(con, { dia: '2027-01-10', ids: ['f7'] }, '2027-01-11').ids.length === 5, 'al otro día, una lista nueva');
  ok(ctx.pwSinFotos([eq('A15', 'Samsung', { id: 'x' }), eq('A15', 'Samsung', { id: 'y' })]).length === 1 && !ctx.pwSinFotos([eq('A15', 'Samsung', { id: 'x' }), eq('A15', 'Samsung', { id: 'y', fotos: ['u'] })]).length, 'de dos iguales alcanza con las fotos de uno');
  ok(!ctx.pwSinFotos([eq('A15', 'Samsung', { publicar: false }), eq('A16', 'Samsung', { vendido: true })]).length, 'solo los que están en la página y en venta');

  console.log('\n4) 👀 Qué miran');
  const noms = { e1: { nombre: 'A15', estado: 'disponible' }, e2: { nombre: 'iPhone 13', estado: 'disponible' } };
  const r = ctx.pwResumen([{ visitas: 10, v: { e1: 12, e2: 3, basura: 99 }, b: { 'iphone 12': { n: 2, sin: 2 }, a15: { n: 5 } } }, { visitas: 5, v: { e1: 8 }, c: { e2: 4 }, b: { 'iphone 12': { n: 1, sin: 1 } } }], noms);
  ok(r.visitas === 15 && r.equipos.length === 2 && r.equipos[0].id === 'e2' && r.equipos[1].vistas === 20, 'suma los días; pesa más el que pregunta que el que mira; un id que no existe no aparece', r.equipos);
  ok(r.noHay.length === 1 && r.noHay[0].t === 'iphone 12' && r.noHay[0].sin === 3, 'lo que buscan y no hay', r.noHay);
  ok(r.flojos.length === 1 && r.flojos[0].id === 'e1', 'muy mirado y nadie pregunta');

  console.log('\n5) El servidor: qué deja entrar');
  let a = W.armarAviso({ busca: ' iPhone <b>13</b> ', nombre: 'Ana', tlf: '11 2345-6789', maximo: '500000', condicion: 'usado', estado: 'cerrado', rol: 'dueno' }, AHORA);
  ok(a.doc && Object.keys(a.doc).sort().join() === 'busca,condicion,creado,estado,maximo,nombre,tipo,tlf' && a.doc.estado === 'nuevo' && !/[<>]/.test(a.doc.busca) && a.doc.tlf === '1123456789', 'solo los campos de la lista, sin HTML', a);
  ok(W.armarAviso({ busca: 'IPHONE 13', nombre: 'Ana P', tlf: '011 2345 6789' }, AHORA).id === W.armarAviso({ busca: 'iphone 13', nombre: 'Ana', tlf: '1123456789' }, AHORA).id, 'pedir lo mismo dos veces es un solo pedido');
  ok(W.armarAviso({ busca: 'x1', nombre: 'Ana', tlf: '123' }, AHORA).error && W.armarAviso({ busca: '', nombre: 'Ana', tlf: '1123456789' }, AHORA).error && W.armarAviso({ busca: 'a15', nombre: '', tlf: '1123456789' }, AHORA).error, 'faltan datos: dice qué');
  const jpg = 'data:image/jpeg;base64,/9j/' + 'A'.repeat(200);
  const u = W.armarUsado({ modelo: 'iPhone 12', bateria: 300, estetica: 'marcas', problemas: ['pantalla', 'pantalla', 'x'], nombre: 'Ana', tlf: '1123456789', fotos: [jpg, 'data:text/html;base64,PHNjcmlwdD4=', 'https://x/1.jpg', jpg, jpg, jpg] }, AHORA);
  ok(u.fotos.length === 2 && u.doc.fotos === 2 && u.doc.bateria === null && u.doc.problemas.join() === 'pantalla', 'las fotos, JPG de verdad y 4 como mucho; una batería de 300% no', [u.fotos && u.fotos.length, u.doc]);
  ok(W.armarUsado({ modelo: 'iPhone 12', nombre: 'Ana', tlf: '1123456789' }, AHORA).error && !W.fotoBuena(jpg + 'A'.repeat(500000)), 'sin el estado no; una foto enorme tampoco');
  ok(W.limpiarBusqueda('  iPhóne 13!! ') === 'iphone 13' && !W.limpiarBusqueda('11 2345 6789') && !W.limpiarBusqueda('356000000012345') && !W.limpiarBusqueda('a'), 'un teléfono o un IMEI en el buscador no se guarda');
  const inc = n => ({ mas: n });
  const v = W.armarVisita({ nueva: true, v: ['e1', 'e1', '../config', 'a.b'], c: ['e2'], b: [{ t: 'iPhone 13', sin: true }, { t: '__proto__' }] }, inc);
  ok(JSON.stringify(v) === '{"visitas":{"mas":1},"v":{"e1":{"mas":1}},"c":{"e2":{"mas":1}},"b":{"iphone 13":{"n":{"mas":1},"sin":{"mas":1}},"proto":{"n":{"mas":1}}}}', 'la visita: contadores y nada más', v);
  ok(W.armarVisita({}, inc) === null, 'sin nada para anotar no escribe');
  ok(W.hayLugar(null, 'aviso', 'x') && !W.hayLugar({ ip: { x: { aviso: 6 } } }, 'aviso', 'x') && W.hayLugar({ ip: { x: { aviso: 6 } } }, 'aviso', 'y') && !W.hayLugar({ total: { usado: 50 } }, 'usado', 'y'), 'tope por conexión y por día');
  const tg = W.mensajeTelegram(a.doc) + W.mensajeTelegram(u.doc);
  ok(!/Ana|1123456789/.test(tg) && /iPhone/.test(tg), 'a Telegram va el equipo, no el nombre ni el teléfono', tg);

  console.log('\n6) El servidor entero, con Firebase de mentira');
  const DB = {}, TG = [];
  const mezclar = (d, x) => { Object.entries(x).forEach(([k, y]) => { d[k] = y && y.__inc ? (d[k] || 0) + y.__inc : y && typeof y === 'object' && !Array.isArray(y) ? mezclar(d[k] || {}, y) : y; }); return d; };
  const ref = (c, id) => ({ id, c, get: async () => ({ exists: !!(DB[c] || {})[id], data: () => DB[c][id] }), set: async (x, o) => { DB[c] = DB[c] || {}; DB[c][id] = mezclar(o && o.merge ? DB[c][id] || {} : {}, x); } });
  let n = 0;
  const fdb = { collection: c => ({ doc: id => ref(c, id || 'auto' + (++n)), where: () => ({ limit: () => ({ get: async () => ({ empty: true }) }) }) }),
    runTransaction: async fn => fn({ get: r => r.get(), set: (r, x, o) => r.set(x, o) }), batch: () => { const l = []; return { set: (r, x) => l.push([r, x]), delete() {}, commit: async () => { for (const [r, x] of l) await r.set(x); } }; } };
  const firestore = Object.assign(() => fdb, { FieldValue: { increment: k => ({ __inc: k }) } });
  const pedir = async (acc, body, ip) => { let s = 0, j; await W.handlerWeb(acc, { body, headers: { 'x-real-ip': ip || '1.1.1.1' } }, { setHeader() {}, status(x) { s = x; return this; }, json(x) { j = x; return this; } }, { firestore }, async t => TG.push(t)); return [s, j]; };
  const bueno = { busca: 'iPhone 13', nombre: 'Ana', tlf: '1123456789' };
  let p = await pedir('web-aviso', bueno);
  ok(p[0] === 200 && JSON.stringify(p[1]) === '{"ok":true}' && Object.keys(DB.web_pedidos).length === 1 && TG.length === 1, 'queda anotado, avisa, y a la página solo le dice "ok"', p);
  p = await pedir('web-aviso', { ...bueno, web: 'http://spam' });
  ok(p[0] === 200 && Object.keys(DB.web_pedidos).length === 1 && TG.length === 1, 'un robot que llena la trampa: no se guarda ni avisa');
  for (let i = 0; i < 8; i++) p = await pedir('web-aviso', { ...bueno, busca: 'a1' + i });
  ok(p[0] === 429 && Object.keys(DB.web_pedidos).length === 6, 'después de 6 en el día desde la misma conexión, no más', [p, Object.keys(DB.web_pedidos).length]);
  ok(!JSON.stringify(DB.web_limites).includes('1.1.1.1'), 'la dirección de internet no se guarda en claro');
  p = await pedir('web-cotizar', { modelo: 'iPhone 12', estetica: 'marcas', nombre: 'Ana', tlf: '1123456789', fotos: [jpg, jpg] }, '2.2.2.2');
  ok(p[0] === 200 && Object.keys(DB.web_fotos).length === 2 && !JSON.stringify(DB.web_pedidos).includes('base64'), 'el usado: las fotos van aparte, no en la lista que se abre siempre', p);
  await pedir('web-visita', JSON.stringify({ nueva: true, v: ['e1'] })); await pedir('web-visita', { nueva: true, v: ['e1', 'e2'] });
  const dia = Object.values(DB.web_stats)[0];
  ok(dia.visitas === 2 && dia.v.e1 === 2 && dia.v.e2 === 1 && /^\d{4}-\d\d-\d\d$/.test(dia.dia), 'las visitas se suman en un documento por día', dia);
  const src = leer('api/_web.js');
  ok(!/console\.\w+\([^)]*(nombre|tlf|body|doc\b)/.test(src), 'los datos del cliente no van a la consola');
  ok(/import\('\.\/_web\.js'\)/.test(leer('api/tienda.js')) && /accion\.startsWith\('web-'\) && req\.method === 'POST'/.test(leer('api/tienda.js')), 'entra por /api/tienda: no suma una función de Vercel');
  ok(/'web_fotos'/.test(leer('api/_cron-backup.js')), 'las fotos de clientes no van a la copia de seguridad');
  const sens = leer('firestore.rules'), blo = sens.slice(sens.indexOf('function sensible('), sens.indexOf('function sensible(') + 1600);
  ok(!/web_pedidos|web_stats/.test(blo), 'la regla general ya las cubre: no hay que publicar reglas');

  console.log('\n7) En la app y en la página');
  const hctx = { console, Math, Date, JSON, Number, String, Array, Object, Set, Promise, document: undefined, localStorage: { getItem: () => null } };
  vm.createContext(hctx); vm.runInContext(leer('hoy.js'), hctx);
  hctx._c = { ahora: AHORA, repairs: [], web: { esperan: [{ id: 'a1', nombre: 'Ana', equipo: 'Samsung A15' }], usados: 2, fotos: { quedan: ['iPhone 15', 'A7', 'A8', 'A9'], hechas: 1, total: 5 } } };
  const it = vm.runInContext('hoyItems(_c)', hctx);
  ok(it.length === 3 && /Ana espera un Samsung A15 y ya hay uno/.test(it[0].texto) && it[0].acciones[0].fn === 'pagina' && /2 clientes quieren/.test(it[1].texto) && /hoy 1 de 5\. Faltan: iPhone 15, A7, A8 y 1 más/.test(it[2].texto), '"Para hacer hoy" lo muestra', it.map(x => x.texto));
  hctx._c = { ahora: AHORA, repairs: [], web: null };
  ok(vm.runInContext('hoyItems(_c)', hctx).length === 0, 'una cuenta que no maneja equipos no lo ve');
  ok(/pwEquiposNuevos\(\[newDoc\]\)/.test(leer('app.js')) && /pwEquiposNuevos\(docs\)/.test(leer('lote.js')), 'al cargar un equipo (o un lote) avisa si alguien lo esperaba');
  ok(/<script src="equipos-web\.js">/.test(leer('equipos.html')) && /pagina-pedidos\.js/.test(leer('index.html')), 'cargados en sus páginas');
  const pag = leer('equipos-web.js');
  ok(/getItem\('deviceId'\)/.test(pag) && !/firebase/i.test(pag), 'los aparatos del local no cuentan como visita');
  const api = vm.createContext({ console, Object, String, Number, Math, Date, Array, isFinite, process: { env: {} } });
  vm.runInContext(leer('api/equipos.js').replace(/^import .*$/m, 'const admin = {};').replace(/export default async function/, 'async function').replace(/^export /gm, ''), api);
  const gr = vm.runInContext(`agruparEquipos([{id:'u1',marca:'S',modelo:'A',fotos:[],estado:'disponible'},{id:'u2',marca:'S',modelo:'A',fotos:[],estado:'disponible'}])`, api);
  ok(gr.length === 1 && gr[0].ids.join() === 'u1,u2', 'el link a cualquiera de las unidades iguales abre la ficha', gr);

  console.log('\n' + (fails ? `❌ ${fails} fallaron` : '✅ todo bien'));
  process.exit(fails ? 1 : 0);
})();
