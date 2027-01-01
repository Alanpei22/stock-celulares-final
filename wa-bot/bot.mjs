// ══════════════════════════════════════════════════════════════
//  🤖 WhatsApp de TechPoint: los avisos de la app, por WhatsApp
// ══════════════════════════════════════════════════════════════
// Alan (01/01/2027): "necesito algo que me avise todo por WhatsApp" → "casero
// que sea". Corre en la compu del local con un CHIP APARTE, conectado con un QR
// como WhatsApp Web.
//
// ⚠️ WhatsApp no permite este tipo de bots y puede bloquear el número: por eso
// nunca va con el número del local, y hace lo mínimo para no llamar la atención:
//   · le escribe SOLO al dueño, y recién cuando él escribió primero;
//   · a cualquier otro que le escriba lo ignora, sin contestarle;
//   · junta los avisos seguidos en un solo mensaje.
//
// No tiene acceso a Firebase: le pregunta a la app (con su propia clave) si hay
// algo para mandar, y le pasa lo que escribe el dueño. Si esta compu se apaga,
// los avisos salen por Telegram y llegan acá cuando vuelve (api/_avisar.js).
//
// Se instala con el archivo que se baja desde la app (wa-avisos.js). Este
// archivo se actualiza solo cada vez que arranca.
import fs from 'fs';
import net from 'net';
import path from 'path';
import { pathToFileURL } from 'url';

const CADA_MS = 20e3, CADA_QR_MS = 5e3, PUERTO = 47615, LARGO = 3500;
const VIEJO_MS = 12 * 3600e3;      // un mensaje del dueño de hace más que esto ya no se contesta
const espera = ms => new Promise(r => setTimeout(r, ms));
const hora = () => new Date().toLocaleString('es-AR', { hour12: false });
const decir = (...x) => console.log('[' + hora() + ']', ...x);   // nunca el contenido de los avisos: lo ve cualquiera que mire la compu

// ── Cuentas puras (tests/test-wa-bot.js) ──
// Solo los números de un "549...@s.whatsapp.net" (o "549...:12@...")
export const soloTel = jid => (/@(s\.whatsapp\.net|c\.us)$/.test(String(jid || '')) ? String(jid).split('@')[0].split(':')[0] : '');
// ¿Es el mismo teléfono? Argentina aparece con o sin el 9: se comparan los últimos 10
export const mismoTel = (a, b) => { const x = String(a || '').replace(/\D/g, ''), y = String(b || '').replace(/\D/g, ''); return x.length >= 10 && y.length >= 10 && x.slice(-10) === y.slice(-10); };

// Varios avisos seguidos → pocos mensajes. Uno con imagen va solo.
export function juntar(lista) {
  const out = [];
  for (const m of lista || []) {
    const txt = (m.tarde ? `🕐 _De las ${new Date(m.tarde).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })} (la compu estaba apagada)_\n` : '') + String(m.texto || '');
    const ult = out[out.length - 1];
    if (!m.imagen && ult && !ult.imagen && ult.texto.length + txt.length < LARGO) { ult.texto += '\n\n' + txt; ult.ids.push(m.id); }
    else out.push({ ids: [m.id], texto: txt, imagen: m.imagen || null });
  }
  return out;
}
// Lo que trae un mensaje: { texto, cita, foto }
export function leerMensaje(msg) {
  let m = (msg && msg.message) || {};
  m = (m.ephemeralMessage && m.ephemeralMessage.message) || (m.viewOnceMessageV2 && m.viewOnceMessageV2.message) || m;
  const ext = m.extendedTextMessage, img = m.imageMessage;
  const q = (ext && ext.contextInfo && ext.contextInfo.quotedMessage) || null;
  return { texto: m.conversation || (ext && ext.text) || (img && img.caption) || '', foto: !!img,
    cita: q ? (q.conversation || (q.extendedTextMessage && q.extendedTextMessage.text) || '') : '' };
}

// ── Lo que ya se mandó y lo que ya se atendió ──
// En el disco: si se corta la luz justo después de mandar un aviso o de cargar
// un gasto, al volver no se hace dos veces.
function memoria(archivo) {
  let d = { mandados: [], atendidos: [] };
  try { d = Object.assign(d, JSON.parse(fs.readFileSync(archivo, 'utf8'))); } catch {}
  const guardar = () => { try { fs.writeFileSync(archivo + '.tmp', JSON.stringify(d)); fs.renameSync(archivo + '.tmp', archivo); } catch (e) { decir('No pude guardar la memoria:', e.code || e.message); } };
  return { esta: (k, id) => d[k].includes(id), sumar: (k, ids) => { d[k] = d[k].concat(ids).slice(-500); guardar(); } };
}

// ── El bot. `W`: la librería de WhatsApp (en las pruebas, una de mentira) ──
export async function crearBot({ cfg, carpeta, W, pedir, logger }) {
  const mem = memoria(path.join(carpeta, 'memoria.json')), sesion = path.join(carpeta, 'sesion');
  const E = { sock: null, conectado: false, qr: '', yo: '', tel: cfg.tel || '', listo: false, quiereQr: true, porAvisar: [], motivo: '', reintento: 0, desde: 0, arrancando: false, mandando: false, fin: false };
  const api = async cuerpo => {
    const r = await pedir(cfg.sitio + '/api/telegram-webhook?canal=wa', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + cfg.clave }, body: JSON.stringify(cuerpo), signal: AbortSignal.timeout(30e3) });
    if (r.status === 401) { const e = new Error('La app no reconoce esta instalación: bajá el instalador de nuevo'); e.clave = true; throw e; }
    if (!r.ok) throw new Error('la app contestó ' + r.status);
    return r.json();
  };
  const conSesion = () => { try { return JSON.parse(fs.readFileSync(path.join(sesion, 'creds.json'), 'utf8')).registered !== undefined && fs.existsSync(path.join(sesion, 'vinculado')); } catch { return false; } };

  async function conectar() {
    if (E.sock || E.arrancando || E.fin || Date.now() < E.desde) return;
    // Sin vincular, el QR se pide solo cuando el dueño tiene la pantalla abierta
    if (!conSesion() && !E.quiereQr) return;
    E.arrancando = true;
    try {
      const { state, saveCreds } = await W.useMultiFileAuthState(sesion);
      let version;
      try { version = (await W.fetchLatestWaWebVersion()).version; } catch {}
      const s = W.makeWASocket({ auth: state, logger, ...(version ? { version } : {}), browser: W.Browsers.windows('Chrome'),
        syncFullHistory: false, shouldSyncHistoryMessage: () => false, markOnlineOnConnect: false });
      E.sock = s;
      s.ev.on('creds.update', saveCreds);
      s.ev.on('connection.update', u => { if (E.sock === s) cambio(s, u); });
      s.ev.on('messages.upsert', async ({ messages, type }) => { if (type !== 'notify' && type !== 'append') return; for (const m of messages || []) await recibir(s, m).catch(e => decir('No pude contestar:', e.message)); });
    } catch (e) { decir('No pude arrancar WhatsApp:', e.message); despues(30e3); }
    E.arrancando = false;
  }
  function despues(ms) { E.desde = Date.now() + ms; }
  function cambio(s, u) {
    if (u.qr) { E.qr = u.qr; decir('Falta escanear el QR: está en la app, en "Avisos por WhatsApp".'); sondeo(); }
    if (u.connection === 'open') {
      E.conectado = true; E.qr = ''; E.motivo = ''; E.reintento = 0; E.yo = soloTel((s.user && s.user.id) || '');
      try { fs.writeFileSync(path.join(sesion, 'vinculado'), '1'); } catch {}
      decir('✅ Conectado a WhatsApp.'); sondeo();
    }
    if (u.connection === 'close') {
      const cod = u.lastDisconnect && u.lastDisconnect.error && u.lastDisconnect.error.output && u.lastDisconnect.error.output.statusCode;
      E.conectado = false; E.sock = null; E.qr = '';
      const R = W.DisconnectReason;
      if (cod === R.loggedOut) {
        // Lo desvincularon desde el celular (o venció): hay que escanear de nuevo
        try { fs.rmSync(sesion, { recursive: true, force: true }); } catch {}
        E.motivo = 'desvinculado'; despues(5e3);
      } else if (cod === R.forbidden) { E.motivo = 'bloqueado'; despues(6 * 3600e3); }
      else if (cod === R.connectionReplaced) { E.motivo = 'abierto en otro lado'; despues(5 * 60e3); }
      else if (cod === R.restartRequired) despues(0);       // es lo normal justo después de escanear
      else { E.reintento++; despues(Math.min(5 * 60e3, 5e3 * 2 ** Math.min(E.reintento, 6))); }
      if (E.motivo) decir('WhatsApp se desconectó:', E.motivo); else decir('Reconectando…');
      if (cod === R.restartRequired) conectar(); else sondeo();
    }
  }

  // ── Lo que escribe el dueño ──
  async function telDe(s, k) {
    const t = soloTel(k.remoteJid) || soloTel(k.remoteJidAlt);
    if (t) return t;
    // WhatsApp a veces manda un identificador en vez del teléfono
    try { return soloTel(await s.signalRepository.lidMapping.getPNForLID(k.remoteJid)); } catch { return ''; }
  }
  async function recibir(s, m) {
    const k = m.key || {};
    if (k.fromMe || !k.id || !m.message || /@(g\.us|broadcast|newsletter)$/.test(String(k.remoteJid))) return;
    if (!E.tel || !mismoTel(await telDe(s, k), E.tel)) return;      // otro: ni se contesta
    if (mem.esta('atendidos', k.id) || Date.now() - Number(m.messageTimestamp || 0) * 1000 > VIEJO_MS) return;
    const { texto, cita, foto } = leerMensaje(m);
    if (!texto && !foto) return;
    // Anotado ANTES de pedirlo: si se corta en el medio, mejor no contestar que
    // cargar el mismo gasto dos veces
    mem.sumar('atendidos', [k.id]);
    let r;
    try {
      if (foto) { const b = await W.downloadMediaMessage(m, 'buffer', {}); r = await api({ accion: 'foto', texto, datos: Buffer.from(b).toString('base64') }); }
      else r = await api({ accion: 'mensaje', texto, cita });
    } catch (e) { r = { respuesta: '⚠️ No pude consultar la app. Fijate si se hizo antes de mandarlo de nuevo.' }; decir('Error al consultar la app:', e.message); }
    E.listo = true;
    if (r && r.respuesta) await s.sendMessage(k.remoteJid, { text: r.respuesta });
  }

  // ── ¿Hay algo para mandar? ──
  async function sondeo() {
    if (E.mandando || E.fin) { E.otra = true; return; }
    E.mandando = true;
    try {
      const ids = E.porAvisar.slice(0, 40);
      const r = await api({ accion: 'sondeo', conectado: E.conectado, qr: E.qr, yo: E.yo, motivo: E.motivo, mandados: ids });
      E.porAvisar = E.porAvisar.filter(x => !ids.includes(x));
      E.tel = r.tel || E.tel; E.listo = !!r.listo; E.quiereQr = !!r.quiereQr; E.mal = 0;
      const nuevos = (r.mensajes || []).filter(m => { if (!mem.esta('mandados', m.id)) return true; if (!E.porAvisar.includes(m.id)) E.porAvisar.push(m.id); return false; });
      for (const g of juntar(nuevos)) {
        if (!E.conectado || !E.sock) break;
        await E.sock.sendMessage(E.tel + '@s.whatsapp.net', g.imagen ? { image: { url: g.imagen }, caption: g.texto } : { text: g.texto });
        mem.sumar('mandados', g.ids); E.porAvisar.push(...g.ids);
        decir(`Mandé ${g.ids.length === 1 ? '1 aviso' : g.ids.length + ' avisos juntos'}.`);
        await espera(E.pausa === undefined ? 2500 : E.pausa);
      }
    } catch (e) {
      E.mal = (E.mal || 0) + 1;
      if (e.clave) { E.sinClave = true; }
      if (E.mal === 1 || E.mal % 30 === 0) decir('No pude hablar con la app:', e.message);
    }
    E.mandando = false;
    if (E.otra) { E.otra = false; setTimeout(sondeo, 300); }
  }
  return { E, conectar, sondeo, recibir, cambio,
    async correr() {
      for (;;) {
        if (E.fin) return;
        await sondeo();
        // La apagaron desde la app: se corta también WhatsApp, y mira cada tanto por si la prenden
        if (E.sinClave) { E.sinClave = false; if (E.sock) { try { E.sock.end(new Error('apagado')); } catch {} E.sock = null; E.conectado = false; } await espera(10 * 60e3); continue; }
        await conectar();
        await espera(E.conectado || !E.quiereQr ? CADA_MS : CADA_QR_MS);
      }
    },
  };
}

// ── Arranque ──
async function main() {
  const carpeta = path.dirname(process.argv[1]);
  // Uno solo a la vez: dos usando la misma sesión se voltean entre ellos
  await new Promise(ok => { const s = net.createServer(); s.once('error', () => { decir('Ya está abierto en otra ventana.'); process.exit(7); }); s.listen(PUERTO, '127.0.0.1', () => { s.unref(); ok(); }); });
  let cfg;
  try { cfg = JSON.parse(fs.readFileSync(path.join(carpeta, 'config.json'), 'utf8').replace(/^\uFEFF/, '')); }
  catch { decir('Falta config.json: bajá el instalador de nuevo desde la app.'); process.exit(1); }
  if (!/^https:\/\//.test(cfg.sitio || '') || !cfg.clave) { decir('config.json está incompleto: bajá el instalador de nuevo.'); process.exit(1); }
  const W = await import('@whiskeysockets/baileys');
  const pino = (await import('pino')).default;
  process.on('unhandledRejection', e => decir('Error:', (e && e.message) || e));
  decir('WhatsApp de TechPoint. Dejá esta ventana abierta (podés minimizarla).');
  const bot = await crearBot({ cfg, carpeta, W, pedir: fetch, logger: pino({ level: 'silent' }) });
  await bot.correr();
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(e => { decir('Se cerró:', e.message); process.exit(1); });
