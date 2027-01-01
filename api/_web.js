// 🌐 Lo que la página /equipos le manda a la app (Alan, 01/01/2027: "¿cómo
// mejoramos la página y su relación con la app?"). Antes iba para un solo
// lado: la app mandaba los equipos y la página no devolvía nada.
//
// Se entra por /api/tienda?accion=web-… (no es una función aparte: el plan
// gratis de Vercel permite 12 y este archivo, por empezar con "_", no cuenta).
//
//   web-aviso    → 🔔 "Avisame cuando entre": qué busca, nombre y WhatsApp
//   web-cotizar  → 🔁 el usado que quiere entregar, con fotos
//   web-visita   → 👀 qué equipos miró y qué buscó (sin nada de la persona)
//
// Es pública (el cliente no tiene cuenta) y ESCRIBE, así que:
//   · cada campo se arma a mano, con tope de largo: lo que no está acá no entra;
//   · hay un tope por día y por conexión, para que un robot no llene la base
//     ni gaste el cupo de Firestore;
//   · a la página nunca se le devuelve nada de lo guardado;
//   · los datos del cliente no van a la consola ni a Telegram (Alan: "nunca
//     los escribas en actividad, en la consola ni en mensajes de error").
//
// Colecciones (regla general de Firestore: las lee y actualiza cualquier
// cuenta del local; no hay que publicar reglas nuevas):
//   web_pedidos  { tipo: 'aviso' | 'usado', estado: 'nuevo' | … }
//   web_fotos    una foto por documento. NO van a Storage: ahí el link es
//                público y son fotos del celular de un cliente.
//   web_stats    un documento por día, con contadores
//   web_limites  cuántos mandó hoy cada conexión (cifrada)
import { createHash } from 'crypto';

export const TOPE_IP = { aviso: 6, usado: 4 };
export const TOPE_DIA = { aviso: 150, usado: 50 };
export const FOTOS_MAX = 4, FOTO_LARGO = 420000;   // ~300 KB cada una
const DIAS_FOTOS = 60;

const txt = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const entero = (v, min, max) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= min && n <= max ? n : null; };
const diaAR = ms => new Date(ms - 3 * 3600e3).toISOString().slice(0, 10);
const huella = s => createHash('sha256').update(String(s)).digest('hex').slice(0, 20);
const idBueno = s => typeof s === 'string' && /^[\w-]{1,60}$/.test(s);

function persona(b) {
  const nombre = txt(b.nombre, 50);
  let tlf = String(b.tlf || '').replace(/\D+/g, '');
  if (tlf.startsWith('0')) tlf = tlf.slice(1);
  if (nombre.length < 2) return { error: 'Poné tu nombre' };
  if (tlf.length < 10 || tlf.length > 13) return { error: 'Poné tu WhatsApp con la característica (ej: 11 2345-6789)' };
  return { nombre, tlf };
}

// ── 🔔 Avisame cuando entre ──
export function armarAviso(b, ahora) {
  const p = persona(b || {});
  const busca = txt(b && b.busca, 60);
  if (busca.length < 2) return { error: 'Contanos qué equipo buscás' };
  if (p.error) return p;
  const doc = {
    tipo: 'aviso', estado: 'nuevo', busca, nombre: p.nombre, tlf: p.tlf,
    condicion: ['nuevo', 'usado'].includes(b.condicion) ? b.condicion : '',
    maximo: entero(b.maximo, 10000, 20000000),
    creado: new Date(ahora).toISOString(),
  };
  // El mismo cliente pidiendo lo mismo dos veces es UN pedido: el id sale del
  // teléfono y de lo que busca
  const id = 'a_' + huella(p.tlf.slice(-10) + '|' + limpiarBusqueda(busca));
  return { id, doc };
}

// ── 🔁 Cotizar mi usado ──
export const PROBLEMAS = { pantalla: 'Pantalla rota o con manchas', tapa: 'Tapa o marco rotos', bateria: 'La batería dura poco', camara: 'Falla la cámara',
  huella: 'No anda la huella o Face ID', carga: 'Problemas para cargar', reparado: 'Ya fue reparado', cuenta: 'No recuerda la cuenta o la clave' };
export const ESTADOS = { impecable: 'Impecable', marcas: 'Con marcas de uso', golpes: 'Con golpes o rayones' };
export function armarUsado(b, ahora) {
  const p = persona(b || {});
  const modelo = txt(b && b.modelo, 60);
  if (modelo.length < 2) return { error: 'Contanos qué celular tenés' };
  if (!ESTADOS[b.estetica]) return { error: 'Elegí cómo está el celular' };
  if (p.error) return p;
  const fotos = (Array.isArray(b.fotos) ? b.fotos : []).slice(0, FOTOS_MAX).filter(fotoBuena);
  return {
    doc: {
      tipo: 'usado', estado: 'nuevo', modelo, capacidad: txt(b.capacidad, 12),
      bateria: entero(b.bateria, 1, 100), estetica: b.estetica,
      problemas: (Array.isArray(b.problemas) ? b.problemas : []).filter((x, i, a) => PROBLEMAS[x] && a.indexOf(x) === i),
      quiere: txt(b.quiere, 80), comentario: txt(b.comentario, 200),
      nombre: p.nombre, tlf: p.tlf, fotos: fotos.length, creado: new Date(ahora).toISOString(),
    },
    fotos,
  };
}
// JPG de verdad (empieza con FF D8 FF), no cualquier cosa con ese nombre
export function fotoBuena(f) {
  if (typeof f !== 'string' || f.length > FOTO_LARGO || !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/.test(f)) return false;
  return true;
}

// ── 👀 Qué miran y qué buscan ──
// Lo que escriben en el buscador queda sin acentos ni signos. Si tiene muchos
// números seguidos es un teléfono o un IMEI: no se guarda.
export function limpiarBusqueda(t) {
  const s = String(t == null ? '' : t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim();
  return s.length < 2 || s.length > 40 || /\d{5,}/.test(s.replace(/ /g, '')) ? '' : s;
}
// inc: la función que suma (FieldValue.increment). null = no hay nada que anotar
export function armarVisita(b, inc) {
  const x = b || {}, doc = {};
  const ids = (l, n) => (Array.isArray(l) ? l : []).filter(idBueno).filter((v, i, a) => a.indexOf(v) === i).slice(0, n);
  const suma = l => l.reduce((o, id) => { o[id] = inc(1); return o; }, {});
  const v = ids(x.v, 40), c = ids(x.c, 20);
  if (x.nueva === true) doc.visitas = inc(1);
  if (v.length) doc.v = suma(v);
  if (c.length) doc.c = suma(c);
  const bus = {};
  (Array.isArray(x.b) ? x.b : []).slice(0, 5).forEach(y => {
    const t = limpiarBusqueda(y && y.t);
    if (t) bus[t] = { n: inc(1), ...(y.sin === true ? { sin: inc(1) } : {}) };
  });
  if (Object.keys(bus).length) doc.b = bus;
  return Object.keys(doc).length ? doc : null;
}

// ── Topes ──
// reg: lo anotado hoy { total: {aviso: 3}, ip: {abc: {aviso: 1}} }. Pura.
export function hayLugar(reg, tipo, ip) {
  const r = reg || {};
  return ((r.total || {})[tipo] || 0) < TOPE_DIA[tipo] && (((r.ip || {})[ip] || {})[tipo] || 0) < TOPE_IP[tipo];
}
function ipDe(req) {
  const ip = String((req.headers && (req.headers['x-real-ip'] || req.headers['x-forwarded-for'])) || '').split(',')[0].trim();
  return huella('tp|' + (ip || 'sin'));
}
// Las visitas no gastan una lectura por el tope: se cuentan en la memoria del
// servidor, que alcanza para frenar a uno que recarga sin parar.
const _vistas = new Map();
function visitaDeMas(ip, ahora) {
  if (_vistas.size > 5000) _vistas.clear();
  const k = ip + Math.floor(ahora / 3600e3), n = (_vistas.get(k) || 0) + 1;
  _vistas.set(k, n);
  return n > 60;
}

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// Sin nombre ni teléfono: eso se ve en la app
export function mensajeTelegram(doc) {
  const pie = '\nEstá en la app: Stock → menú → 🌐 Página de equipos → 🔔 Pedidos de la página';
  if (doc.tipo === 'aviso') return `🔔 <b>Un cliente espera un equipo</b>\n📱 ${esc(doc.busca)}${doc.condicion ? ' (' + doc.condicion + ')' : ''}${doc.maximo ? '\n💵 Hasta $' + doc.maximo.toLocaleString('es-AR') : ''}${pie}`;
  return `🔁 <b>Un cliente quiere entregar su usado</b>\n📱 ${esc([doc.modelo, doc.capacidad].filter(Boolean).join(' '))} · ${ESTADOS[doc.estetica]}${doc.bateria ? ' · 🔋' + doc.bateria + '%' : ''}${doc.fotos ? ` · 📷 ${doc.fotos}` : ''}${doc.quiere ? '\n🎯 Quiere: ' + esc(doc.quiere) : ''}${pie}`;
}

// admin: firebase-admin ya iniciado · telegram: la función que manda el mensaje
export async function handlerWeb(accion, req, res, admin, telegram) {
  res.setHeader('Cache-Control', 'no-store');
  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = null; } }
  if (!b || typeof b !== 'object') return res.status(400).json({ error: 'Faltan los datos' });
  const db = admin.firestore(), ahora = Date.now(), dia = diaAR(ahora), ip = ipDe(req);

  if (accion === 'web-visita') {
    const doc = visitaDeMas(ip, ahora) ? null : armarVisita(b, n => admin.firestore.FieldValue.increment(n));
    if (doc) await db.collection('web_stats').doc(dia).set({ dia, ...doc }, { merge: true });
    return res.status(200).json({ ok: true });
  }

  const tipo = accion === 'web-aviso' ? 'aviso' : accion === 'web-cotizar' ? 'usado' : '';
  if (!tipo) return res.status(404).json({ error: 'No existe' });
  // Un campo que la persona no ve: si vino lleno, lo completó un robot
  if (b.web) return res.status(200).json({ ok: true });
  const r = tipo === 'aviso' ? armarAviso(b, ahora) : armarUsado(b, ahora);
  if (r.error) return res.status(400).json({ error: r.error });

  const lim = db.collection('web_limites').doc(dia);
  const pasa = await db.runTransaction(async t => {
    const d = await t.get(lim);
    if (!hayLugar(d.exists ? d.data() : null, tipo, ip)) return false;
    const mas = { [tipo]: admin.firestore.FieldValue.increment(1) };
    t.set(lim, { total: mas, ip: { [ip]: mas } }, { merge: true });
    return true;
  });
  if (!pasa) return res.status(429).json({ error: 'Ya recibimos varios pedidos tuyos hoy. Escribinos por WhatsApp.' });

  const col = db.collection('web_pedidos'), ref = r.id ? col.doc(r.id) : col.doc();
  const lote = db.batch();
  lote.set(ref, r.doc);
  (r.fotos || []).forEach((data, i) => lote.set(db.collection('web_fotos').doc(`${ref.id}_${i}`), { pedido: ref.id, data, creado: r.doc.creado }));
  await lote.commit();
  await avisar(db, telegram, r.doc);
  if (tipo === 'usado') await limpiarFotos(db, ahora).catch(e => console.warn('web fotos viejas:', e && e.code));
  return res.status(200).json({ ok: true });
}

async function avisar(db, telegram, doc) {
  try {
    const cfg = await db.collection('caja_config').doc('notifications').get();
    if (cfg.exists && cfg.data()?.telegram?.enabled === false) return;
    await telegram(mensajeTelegram(doc));
  } catch (e) { console.warn('web telegram:', e && e.code); }
}
// Las fotos de hace más de 60 días ya no sirven para cotizar: de a pocas, al
// entrar una nueva (así no hace falta otra tarea programada)
async function limpiarFotos(db, ahora) {
  const viejas = await db.collection('web_fotos').where('creado', '<', new Date(ahora - DIAS_FOTOS * 864e5).toISOString()).limit(12).get();
  if (viejas.empty) return;
  const lote = db.batch();
  viejas.docs.forEach(d => lote.delete(d.ref));
  await lote.commit();
}
