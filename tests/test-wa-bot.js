// 🤖 Avisos por WhatsApp (Alan, 01/01/2027): "necesito algo que me avise todo
// por WhatsApp" → "casero que sea". El bot de la compu del local
// (wa-bot/bot.mjs), lo que le contesta el servidor (api/_wa-bot.js), por dónde
// sale cada aviso (api/_avisar.js) y la pantalla (wa-avisos.js).
// WhatsApp de verdad no se puede probar acá: la librería es una de mentira.
const fs = require('fs'), os = require('os'), path = require('path');
const { pathToFileURL } = require('url');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');
const TEL = '5491100000001', JID = TEL + '@s.whatsapp.net';

// Firestore de mentira, con subcolección
function base() {
  const D = {}; let n = 0;
  const doc = ruta => ({ ruta, id: ruta.split('/').pop(), get: async () => ({ exists: !!D[ruta], data: () => D[ruta], ref: doc(ruta), id: ruta.split('/').pop() }),
    set: async (x, o) => { D[ruta] = Object.assign(o && o.merge ? D[ruta] || {} : {}, x); }, delete: async () => { delete D[ruta]; }, collection: c => col(ruta + '/' + c) });
  const col = c => ({ doc: id => doc(c + '/' + (id || 'auto' + String(++n).padStart(4, '0'))), orderBy: k => ({ limit: l => ({ get: async () => { const docs = Object.keys(D).filter(r => r.startsWith(c + '/')).sort((a, b) => D[a][k] - D[b][k] || a.localeCompare(b)).slice(0, l).map(r => ({ id: r.split('/').pop(), ref: doc(r), data: () => D[r] })); return { docs, empty: !docs.length }; } }) }) });
  return { D, collection: col, batch: () => { const l = []; return { set: (r, x, o) => l.push(() => r.set(x, o)), delete: r => l.push(() => r.delete()), commit: async () => { for (const f of l) await f(); } }; } };
}

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-'));
  fs.writeFileSync(path.join(tmp, 'package.json'), '{"type":"module"}');
  ['_avisar.js', '_wa-bot.js'].forEach(f => fs.copyFileSync(DIR + 'api/' + f, path.join(tmp, f)));
  fs.writeFileSync(path.join(tmp, '_auth.js'), "export const S = { uid: 'dueno' }; export async function verificarSesion() { return { ok: !!S.uid, uid: S.uid }; } export const esDuenoUid = u => u === 'dueno';");
  const A = await import(pathToFileURL(path.join(tmp, '_avisar.js')).href), W = await import(pathToFileURL(path.join(tmp, '_wa-bot.js')).href), AU = await import(pathToFileURL(path.join(tmp, '_auth.js')).href);
  const B = await import(pathToFileURL(DIR + 'wa-bot/bot.mjs').href);
  const TG = [];
  process.env.TELEGRAM_BOT_TOKEN = 't'; process.env.TELEGRAM_CHAT_ID = 'c';
  global.fetch = async (u, o) => { TG.push([u.split('/').pop(), JSON.parse(o.body)]); return { json: async () => ({ ok: true }) }; };
  const R = () => ({ c: 0, j: null, setHeader() {}, status(c) { this.c = c; return this; }, json(j) { this.j = j; return this; } });

  console.log('\n1) El formato');
  ok(A.aWhatsApp('🚨 <b>FALTAN $5.000</b>\n<i>a las 11</i> &amp; <code>7123</code>') === '🚨 *FALTAN $5.000*\n_a las 11_ & `7123`', 'negrita, cursiva y signos', A.aWhatsApp('🚨 <b>FALTAN $5.000</b>\n<i>a las 11</i> &amp; <code>7123</code>'));
  ok(A.aWhatsApp('<b> hola </b>') === ' *hola* ' && A.aWhatsApp('<b>a\nb</b>') === '*a*\n*b*', 'sin espacios ni renglones adentro de los asteriscos (WhatsApp no lo toma)');
  ok(A.aWhatsApp('precio &lt;b&gt;') === 'precio <b>' && !/[<>]/.test(A.aWhatsApp('<u>x</u><br>')), 'las demás etiquetas se van; lo escrito queda');

  console.log('\n2) Por dónde sale');
  let db = base();
  const cfg = o => { db.D['backups/waBot'] = { activo: true, listo: true, conectado: true, latido: Date.now(), tel: TEL, ...o }; };
  const cola = () => Object.keys(db.D).filter(r => r.startsWith('backups/waBot/cola/')).map(r => db.D[r]);
  let r = await A.avisarDueno(db, '<b>hola</b>');
  ok(r.ok && r.por === 'telegram' && TG.length === 1 && TG[0][1].parse_mode === 'HTML' && !cola().length, 'sin instalar: Telegram, como siempre', r);
  cfg(); r = await A.avisarDueno(db, '<b>hola</b>');
  ok(r.por === 'whatsapp' && TG.length === 1 && cola()[0].texto === '*hola*' && !cola()[0].tarde, 'andando: por WhatsApp y nada más');
  cfg({ latido: Date.now() - 20 * 60e3 }); r = await A.avisarDueno(db, 'caja');
  ok(r.por === 'telegram' && TG.length === 2 && cola().length === 2 && cola()[1].tarde === true, 'la compu apagada: Telegram en el momento, y queda para WhatsApp cuando vuelva');
  cfg({ conectado: false }); await A.avisarDueno(db, 'x'); cfg({ listo: false }); await A.avisarDueno(db, 'x');
  ok(TG.length === 4 && cola().length === 3, 'sin conexión con WhatsApp, o si todavía no le escribió: también Telegram');
  cfg(); const roto = { collection: () => { throw new Error('x'); } };
  const ce = console.error; console.error = () => {}; r = await A.avisarDueno(roto, 'x'); console.error = ce;
  ok(r.ok && r.por === 'telegram', 'si falla Firebase, no se pierde: Telegram');
  await A.avisarDueno(roto, 'Estado', { imagen: 'https://x/1.jpg' }).catch(() => {});
  ok(TG[TG.length - 1][0] === 'sendPhoto' && TG[TG.length - 1][1].photo === 'https://x/1.jpg', 'con imagen, va con imagen');

  console.log('\n3) La clave y el dueño');
  db = base();
  const dueno = async b => { const x = R(); await W.handlerDueno({ headers: {}, body: b }, x, db); return x; };
  AU.S.uid = 'empleado'; r = await dueno({ accion: 'crear', tel: '1100000001' });
  ok(r.c === 403 && !Object.keys(db.D).length, 'un empleado no lo puede configurar'); AU.S.uid = 'dueno';
  ok((await dueno({ accion: 'crear', tel: '123' })).c === 400, 'pide un teléfono bien');
  r = await dueno({ accion: 'crear', tel: '11 0000-0001' });
  const clave = r.j.clave, c0 = db.D['backups/waBot'];
  ok(r.c === 200 && clave.length === 64 && c0.tel === TEL && !JSON.stringify(c0).includes(clave), 'da la clave una vez; guarda solo la huella', r.j);
  ok(W.telWa('01100000001') === TEL && W.telWa('+54 9 11 0000 0001') === TEL && W.telWa('541100000001') === TEL, 'el teléfono, de cualquier forma');
  const pedidos = [], dados = { responder: async (_d, t, q) => { pedidos.push([t, q]); return t === 'caja' ? '💰 <b>$100</b>' : 'resp ' + t; }, fotoOrden: async (_d, t, buf) => 'foto ' + t + ' ' + buf.length };
  const bot = async (b, k) => { const x = R(); await W.handlerBot({ headers: { authorization: 'Bearer ' + (k || clave) }, body: b }, x, { db, ...dados }); return x; };
  ok((await bot({ accion: 'sondeo' }, 'f'.repeat(64))).c === 401 && (await bot({ accion: 'mensaje', texto: 'caja' }, 'x')).c === 401 && !pedidos.length, 'con otra clave, nada');
  const rules = leer('firestore.rules'), sens = rules.slice(rules.indexOf('function sensible('), rules.indexOf(']', rules.indexOf('function sensible(')));
  ok(/'backups'/.test(sens) && /match \/backups\/\{doc\} \{\s*allow read, create: if esDueno\(\);\s*allow update, delete: if false;/.test(rules), 'lo guardado lo lee solo el dueño y no lo cambia nadie desde la app: un empleado no puede poner su teléfono');

  console.log('\n4) Del principio al fin, con el bot de verdad');
  const MANDADOS = []; let sock, ses = 0;
  const falsa = { DisconnectReason: { loggedOut: 401, forbidden: 403, connectionReplaced: 440, restartRequired: 515 }, Browsers: { windows: x => [x] },
    fetchLatestWaWebVersion: async () => ({ version: [1] }), downloadMediaMessage: async () => Buffer.from('foto!'),
    useMultiFileAuthState: async d => { ses++; fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'creds.json'), '{"registered":false}'); return { state: {}, saveCreds() {} }; },
    makeWASocket: () => { const h = {}; sock = { h, user: { id: '5491199999999:5@s.whatsapp.net' }, ev: { on: (k, f) => { h[k] = f; } }, sendMessage: async (a, m) => { MANDADOS.push([a, m]); }, end() {}, signalRepository: { lidMapping: { getPNForLID: async l => (l === '77@lid' ? JID : null) } } }; return sock; } };
  const carpeta = path.join(tmp, 'bot'); fs.mkdirSync(carpeta);
  const pedir = async (u, o) => { const x = R(); await W.handlerBot({ headers: { authorization: o.headers.Authorization }, body: JSON.parse(o.body) }, x, { db, ...dados }); return { ok: x.c === 200, status: x.c, json: async () => x.j }; };
  const cl = console.log; const LOG = []; const callar = f => async (...a) => { console.log = (...x) => LOG.push(x.join(' ')); try { return await f(...a); } finally { console.log = cl; } };
  const nuevo = () => B.crearBot({ cfg: { sitio: 'https://x', clave, tel: TEL }, carpeta, W: falsa, pedir, logger: {} });
  let b = await nuevo(); b.E.pausa = 0;
  const tic = () => new Promise(f => setTimeout(f, 30));
  await callar(async () => { await b.sondeo(); await b.conectar(); sock.h['connection.update']({ qr: 'QR-1' }); await tic(); })();
  ok(db.D['backups/waBot'].qr === 'QR-1' && db.D['backups/waBot'].latido > 0, 'el QR llega a la pantalla de la app');
  await callar(async () => { sock.h['connection.update']({ connection: 'open' }); await tic(); await b.sondeo(); })();
  ok(db.D['backups/waBot'].conectado && db.D['backups/waBot'].qr === '' && db.D['backups/waBot'].yo === '5491199999999', 'al escanear: conectado, y el QR se borra', db.D['backups/waBot']);
  const msg = (id, texto, o = {}) => ({ key: { id, remoteJid: JID, fromMe: false, ...o.key }, message: o.message || { conversation: texto }, messageTimestamp: Math.floor((o.t || Date.now()) / 1000) });
  await A.avisarDueno(db, 'antes de que escriba'); await callar(b.sondeo)();
  ok(!MANDADOS.length, 'hasta que el dueño no escribe, el bot no manda nada');
  const llega = callar(m => b.recibir(sock, m));
  await llega(msg('m1', 'hola', { key: { remoteJid: '5491155555555@s.whatsapp.net' } })); await llega(msg('m2', 'caja', { key: { remoteJid: '12345@g.us' } })); await llega(msg('m3', 'caja', { key: { fromMe: true } }));
  ok(!MANDADOS.length && !pedidos.length, 'a otro número, a un grupo o a sí mismo: ni contesta ni consulta');
  await llega(msg('m4', 'hola'));
  ok(MANDADOS.length === 1 && MANDADOS[0][0] === JID && /^✅ \*Listo: desde ahora/.test(MANDADOS[0][1].text) && db.D['backups/waBot'].listo, 'el primer "hola" del dueño lo activa', MANDADOS);
  await llega(msg('m5', 'caja')); await llega(msg('m5', 'caja'));
  ok(MANDADOS.length === 2 && MANDADOS[1][1].text === '💰 *$100*', 'contesta; el mismo mensaje dos veces se atiende una sola (un gasto no se duplica)');
  await llega(msg('m6', '', { key: { remoteJid: '77@lid' }, message: { extendedTextMessage: { text: '15000', contextInfo: { quotedMessage: { conversation: '💲 *Falta el costo de la #8412*' } } } } }));
  ok(pedidos[pedidos.length - 1].join() === '15000,💲 Falta el costo de la #8412', 'respondiendo un aviso, sabe a cuál; y reconoce al dueño aunque WhatsApp no mande el teléfono', pedidos);
  await llega(msg('m7', 'caja', { t: Date.now() - 20 * 3600e3 })); ok(MANDADOS.length === 3, 'un mensaje de ayer no se contesta hoy');
  await llega(msg('m8', '', { message: { imageMessage: { caption: '7123' } } })); ok(MANDADOS[3][1].text === 'foto 7123 5', 'una foto con el número de orden');

  MANDADOS.length = 0;
  await A.avisarDueno(db, '<b>uno</b>'); await A.avisarDueno(db, 'dos'); await A.avisarDueno(db, 'Estado', { imagen: 'https://x/1.jpg' });
  await callar(b.sondeo)();
  ok(MANDADOS.length === 2 && MANDADOS[0][1].text === '*uno*\n\ndos' && MANDADOS[1][1].image.url === 'https://x/1.jpg' && MANDADOS[1][1].caption === 'Estado', 'junta los avisos seguidos en un mensaje; la imagen va sola', MANDADOS);
  // Se corta justo después de mandar, antes de avisarle al servidor
  b = await nuevo(); b.E.pausa = 0; b.E.conectado = true; b.E.sock = sock;
  await callar(async () => { await b.sondeo(); await b.sondeo(); await b.sondeo(); })();
  ok(MANDADOS.length === 2 && !Object.keys(db.D).some(x => /cola/.test(x)), 'si se corta la luz después de mandar, no lo manda de nuevo; y la cola queda vacía');
  const lecturas = []; const col0 = db.collection; db.collection = c => { lecturas.push(c); return col0(c); };
  await callar(b.sondeo)(); db.collection = col0;
  ok(lecturas.length === 1 && db.D['backups/waBot'].entregado === db.D['backups/waBot'].ultimo, 'sin nada nuevo, cada consulta es UNA lectura (cupo)', lecturas);
  db.D['backups/waBot/cola/viejo'] = { texto: 'viejo', creado: Date.now() - 5 * 864e5 }; db.D['backups/waBot'].ultimo = Date.now();
  await callar(b.sondeo)(); ok(MANDADOS.length === 2 && !db.D['backups/waBot/cola/viejo'], 'un aviso de hace 5 días ya no se manda');
  ok(!LOG.some(l => /uno|dos|\$100|8412|549/.test(l)), 'en la ventana de la compu no aparece lo que dicen los avisos', LOG);

  console.log('\n5) Cuando se cae');
  const cae = cod => callar(async () => { b.E.sock = sock; b.E.conectado = true; b.cambio(sock, { connection: 'close', lastDisconnect: { error: { output: { statusCode: cod } } } }); await tic(); });
  await cae(408)(); ok(!b.E.conectado && b.E.desde > Date.now() && b.E.desde < Date.now() + 15e3 && db.D['backups/waBot'].conectado === false, 'se cortó internet: reintenta en unos segundos y avisa que está caído');
  await cae(403)(); ok(db.D['backups/waBot'].motivo === 'bloqueado' && b.E.desde > Date.now() + 3600e3, 'número bloqueado: no insiste, y la pantalla lo dice');
  fs.mkdirSync(path.join(carpeta, 'sesion'), { recursive: true }); fs.writeFileSync(path.join(carpeta, 'sesion', 'vinculado'), '1');
  await cae(401)(); ok(!fs.existsSync(path.join(carpeta, 'sesion')) && db.D['backups/waBot'].motivo === 'desvinculado', 'desvinculado desde el celular: hay que escanear de nuevo');
  const antes = ses; b.E.desde = 0; b.E.quiereQr = false; await callar(b.conectar)();
  ok(ses === antes, 'sin la pantalla abierta no anda pidiendo QR todo el día');
  await dueno({ accion: 'apagar' }); await callar(b.sondeo)();
  ok(b.E.sinClave === true && A.waEstado(db.D['backups/waBot'], Date.now()) === 'no', 'al apagarlo desde la app, esa clave deja de servir y vuelve todo a Telegram');

  console.log('\n6) La pantalla y el instalador');
  const P = require(DIR + 'wa-avisos.js'), ya = Date.now(), est = o => P.wabEstado({ activo: true, latido: ya, ...o }, ya).k;
  ok(P.wabEstado(null, ya).k === 'no' && est({ latido: 0 }) === 'espera' && est({ qr: 'x' }) === 'qr' && est({ conectado: true }) === 'hola' && est({ conectado: true, listo: true }) === 'ok' && est({ conectado: true, listo: true, latido: ya - 9e5 }) === 'caido' && est({ motivo: 'bloqueado' }) === 'caido', 'cada situación, con su cartel');
  const bat = P.wabInstalador('CLAVE', TEL);
  ok(!/[^\x00-\x7f]/.test(bat) && !/[^\r]\n/.test(bat), 'el instalador: sin tildes y con renglones de Windows');
  ok(/certutil\.exe" -hashfile node\.zip SHA256 \| "%SYS%\\findstr\.exe" \/i [0-9a-f]{64} >nul \|\| goto mal/.test(bat) && bat.includes(`instalar.mjs instalar CLAVE ${TEL} || goto mal`), 'controla que Node sea el oficial antes de usarlo');
  ok(['sigue', 'mal'].every(e => bat.includes('\r\n:' + e + '\r\n') && bat.includes('goto ' + e)) && !/powershell|taskkill/i.test(bat), 'los saltos existen, y no toca ningún otro programa');
  const lock = JSON.parse(leer('wa-bot/package-lock.json'));
  ok(Object.entries(lock.packages).filter(([k]) => k).every(([, p]) => p.integrity && /^https:\/\/registry\.npmjs\.org\//.test(p.resolved) && !p.hasInstallScript) || Object.entries(lock.packages).filter(([k, p]) => k && p.hasInstallScript).map(([k]) => k).join(), 'cada librería con su huella, del sitio oficial');
  ok(/wabAbrir/.test(leer('index.html')) && /src="wa-avisos\.js"/.test(leer('index.html')) && /wabAbrir/.test(leer('app.js')), 'se abre desde el menú y desde Notificaciones');
  const I = await import(pathToFileURL(DIR + 'wa-bot/instalar.mjs').href), V = await import(pathToFileURL(DIR + 'wa-bot/vigia.mjs').href);
  const pc = path.join(tmp, 'pc'), ini = path.join(tmp, 'Inicio de José'), PU = 20000 + process.pid % 20000; fs.mkdirSync(pc);
  const bajar = async u => { const a = DIR + 'wa-bot/' + u.split('/').pop(); return { ok: fs.existsSync(a), status: 200, arrayBuffer: async () => fs.readFileSync(a) }; };
  const K = 'a'.repeat(64); let libs = 0;
  fs.mkdirSync(path.join(pc, 'sesion')); fs.writeFileSync(path.join(pc, 'memoria.json'), '{}');
  await I.instalar({ dir: pc, inicio: ini, clave: K, tel: TEL, bajar, npm: () => { libs++; }, decir() {}, puerto: PU });
  const hay = f => fs.existsSync(path.join(pc, f));
  ok(libs === 1 && ['bot.mjs', 'vigia.mjs', 'package-lock.json', 'config.json', 'arrancar.bat', 'desinstalar.bat'].every(hay) && !hay('parar.txt') && !hay('sesion') && !hay('memoria.json') && JSON.parse(fs.readFileSync(path.join(pc, 'config.json'), 'utf8')).clave === K, 'instalar: baja todo, arranca de cero y guarda la clave');
  const arr = fs.readFileSync(path.join(ini, 'TechPoint WhatsApp.bat'), 'utf8');
  ok(/%LOCALAPPDATA%\\TechPointWhatsApp\\arrancar\.bat/.test(arr) && !/[^\x00-\x7f]/.test(arr) && /vigia\.mjs\r\nexit\r\n$/.test(fs.readFileSync(path.join(pc, 'arrancar.bat'), 'utf8')), 'arranca solo con la compu, aunque el usuario de Windows tenga tilde');
  let mal = ''; await I.instalar({ dir: pc, inicio: ini, clave: 'x', tel: TEL, bajar, npm() {}, decir() {}, puerto: PU }).catch(e => { mal = e.message; });
  ok(/incompleto/.test(mal), 'un instalador roto no instala nada');

  // El vigía, con un bot de juguete que se cae
  const juguete = "import fs from 'fs'; export const crearBot = 1; fs.appendFileSync('veces.txt', 'x'); if (fs.readFileSync('veces.txt', 'utf8').length < 3) process.exit(1); setInterval(() => {}, 1000);";
  const bj = async () => ({ ok: true, arrayBuffer: async () => Buffer.from(juguete) });
  const v = V.vigilar(pc, { pausa: 60, mirar: 30, bajar: bj });
  for (let i = 0; i < 150 && !(hay('veces.txt') && fs.readFileSync(path.join(pc, 'veces.txt'), 'utf8').length >= 3); i++) await new Promise(f => setTimeout(f, 40));
  ok(hay('veces.txt') && fs.readFileSync(path.join(pc, 'veces.txt'), 'utf8').length === 3, 'si el bot se cae, lo vuelve a levantar');
  const seguia = await V.actualizar(pc, 'https://x', async () => ({ ok: true, arrayBuffer: async () => Buffer.from('<html>error</html>') }));
  ok(seguia === false && fs.readFileSync(path.join(pc, 'bot.mjs'), 'utf8') === juguete && !hay('nuevo.mjs'), 'si baja una página de error, sigue con el que tenía');
  await I.quitar({ dir: pc, inicio: ini, decir() {}, puerto: PU });
  ok(await Promise.race([v, new Promise(f => setTimeout(() => f('colgado'), 4000))]) === 'frenado' && !hay('config.json') && !fs.existsSync(path.join(ini, 'TechPoint WhatsApp.bat')), 'al desinstalarlo se frena, no arranca más y se borra la clave');

  const fuera = fs.readdirSync(DIR + 'api').filter(f => f.endsWith('.js') && /api\.telegram\.org\/bot\$\{[^}]+\}\/send/.test(leer('api/' + f)));
  ok(fuera.sort().join() === 'telegram-notify.js,telegram-webhook.js' && /api\.telegram\.org/.test(leer('api/_avisar.js')), 'ningún aviso le habla a Telegram por su cuenta (salvo el PDF y las respuestas del bot de Telegram)', fuera);

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('\n' + (fails ? `❌ ${fails} fallaron` : '✅ todo bien'));
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
