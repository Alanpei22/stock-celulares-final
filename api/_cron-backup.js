// Tarea "backup" de api/cron.js. 🛟 La copia de seguridad de TODA la base.
//
// Hasta el 28/12 la única copia automática la hacía el navegador (autoBackup,
// app.js) y llevaba SOLO los equipos: ni reparaciones, ni caja, ni clientes, ni
// quién debe. Si se borraba algo de eso, no había de dónde sacarlo.
//
// La hace el servidor y la guarda en Firebase Storage, carpeta `copias/`. A esa
// carpeta no llega nadie desde la app: storage.rules bloquea todo lo que no
// está nombrado (adentro hay nombres, teléfonos y DNI).
//
//  · copias/diaria/AAAA-MM-DD.json.gz — todos los días: lo que más duele perder
//    entero (planes, canjes, vales, equipos del local, configuración) y lo que
//    se movió en los últimos días (reparaciones, caja). ~1.000 lecturas.
//  · copias/completa/<inicio>/NNN-<colección>.json.gz — la base ENTERA, de a
//    partes: hasta BK_POR_DIA documentos por día, y sigue al otro día donde
//    quedó. Leer todo de un saque se comería el cupo (50.000 lecturas/día) y
//    dejaría al local sin app a media tarde.
//
// Las colecciones se piden a Firebase (listCollections): una colección nueva
// entra sola en la copia, no hay que acordarse de sumarla.
// Si algo falla avisa por Telegram y queda en config/backupEstado, que es lo
// que muestra la app en 🛟 Copias de seguridad (pulso.js).

import admin from 'firebase-admin';
import zlib from 'zlib';
import { getAdmin } from './_auth.js';

const BUCKET = process.env.FIREBASE_STORAGE_BUCKET || 'stockcelustech.firebasestorage.app';
export const BK_POR_DIA = 4000;              // documentos por día de la copia completa
const BK_BYTES_PARTE = 6 * 1024 * 1024;      // un archivo nuevo cada ~6 MB
const BK_TOPE_MS = 35000;                    // la función tiene 60 s: se corta antes y se sigue mañana
const BK_DIARIAS = 60, BK_COMPLETAS = 3;     // cuántas se guardan
// Lo que no vale la pena copiar: pedidos de impresión (imágenes que se borran
// solas), los backups viejos, quién abrió la app y los avisos push
// y las fotos que mandan los clientes para cotizar (pesan y vencen a los 60 días)
const BK_NO = ['cola_impresion', 'backups', 'accessLogs', 'caja_config', 'web_fotos', 'web_limites'];
const BK_SUBS = ['fotos'];                   // placas/{id}/fotos

const dosDig = n => String(n).padStart(2, '0');
export function bkDia(ms) { const d = new Date((ms || Date.now()) - 3 * 3600e3); return `${d.getUTCFullYear()}-${dosDig(d.getUTCMonth() + 1)}-${dosDig(d.getUTCDate())}`; }

// Un documento de Firestore → algo que entra en JSON y se puede volver a cargar
export function bkPlano(v) {
  if (v === null || v === undefined || typeof v !== 'object') return v === undefined ? null : v;
  if (typeof v.toDate === 'function') return { __fecha: v.toDate().toISOString() };
  if (Buffer.isBuffer(v) || v instanceof Uint8Array) return { __bytes: Buffer.from(v).toString('base64') };
  if (typeof v.path === 'string' && v.firestore) return { __ref: v.path };
  if (Array.isArray(v)) return v.map(bkPlano);
  const o = {};
  for (const k of Object.keys(v)) o[k] = bkPlano(v[k]);
  return o;
}
const fila = d => ({ __id: d.ref && d.ref.path ? d.ref.path : d.id, ...bkPlano(d.data()) });

async function guardar(bucket, nombre, datos) {
  const gz = zlib.gzipSync(Buffer.from(JSON.stringify(datos)));
  await bucket.file(nombre).save(gz, { resumable: false, contentType: 'application/gzip', metadata: { cacheControl: 'private, no-store' } });
  return gz.length;
}

// ── La de todos los días ──
export async function copiaDiaria(db, bucket, dia, ahora) {
  const hace = n => new Date(ahora - n * 864e5);
  const iso = hace(4).toISOString(), fecha = bkDia(hace(4).getTime());
  const pedir = {
    planes: db.collection('planes'),
    canjes: db.collection('canjes'),
    vales: db.collection('vales'),
    config: db.collection('config'),
    equipos_arreglo: db.collection('equipos_arreglo'),
    stock: db.collection('stock').where('vendido', '==', false),
    stock_vendidos: db.collection('stock').where('fecha_venta', '>=', iso),
    repairs_en_taller: db.collection('repairs').where('estado', 'in', ['reparando', 'listo']).limit(600),
    repairs_ingresadas: db.collection('repairs').where('fechaIngreso', '>=', iso),
    repairs_entregadas: db.collection('repairs').where('fechaEntrega', '>=', iso),
    caja_movimientos: db.collection('caja_movimientos').where('fecha', '>=', fecha),
    caja_cierres: db.collection('caja_cierres').where(admin.firestore.FieldPath.documentId(), '>=', fecha),
    caja_dueno_movimientos: db.collection('caja_dueno_movimientos').where('fecha', '>=', fecha),
  };
  const out = { _meta: { app: 'TechPoint', tipo: 'diaria', dia, generado: new Date(ahora).toISOString() } }, fallaron = [];
  let total = 0;
  for (const [k, q] of Object.entries(pedir)) {
    try {
      const s = await q.get();
      // El PIN de dueño (config/owner) no sale de Firebase
      out[k] = s.docs.filter(d => !(k === 'config' && d.id === 'owner')).map(fila);
      total += s.docs.length;
    } catch (e) { fallaron.push(k); console.error('backup diaria', k, e.message); if (e.code === 8) throw e; }
  }
  const nombre = `copias/diaria/${dia}.json.gz`;
  const bytes = await guardar(bucket, nombre, out);
  // Se vuelve a bajar y se abre: una copia que no abre no es una copia
  const [vuelta] = await bucket.file(nombre).download();
  const leida = JSON.parse(zlib.gunzipSync(vuelta).toString('utf8'));
  if (!leida.planes || leida._meta.dia !== dia) throw new Error('la copia se guardó pero no se puede volver a abrir');
  return { docs: total, bytes, fallaron };
}

// ── La completa, de a partes ──
// estado.ciclo = { inicio, cols, i, desde, parte, docs }
export async function copiaCompleta(db, bucket, ciclo, dia, { ahora = Date.now, tope = BK_POR_DIA } = {}) {
  const t0 = ahora();
  let c = ciclo;
  if (!c) {
    const cols = (await db.listCollections()).map(x => x.id).filter(id => !BK_NO.includes(id)).sort();
    c = { inicio: dia, cols: [...cols, ...BK_SUBS.map(s => '*' + s)], i: 0, desde: null, parte: 0, docs: 0 };
  }
  c = { ...c };
  let hoy = 0, buf = [], bytes = 0, pag = 50;
  const soltar = async () => {
    if (!buf.length) return;
    c.parte++;
    const col = c.cols[c.i].replace('*', 'sub-');
    await guardar(bucket, `copias/completa/${c.inicio}/${String(c.parte).padStart(4, '0')}-${col}.json.gz`, { col: c.cols[c.i], docs: buf });
    buf = []; bytes = 0;
  };
  while (c.i < c.cols.length && hoy < tope && ahora() - t0 < BK_TOPE_MS) {
    const nom = c.cols[c.i], base = nom[0] === '*' ? db.collectionGroup(nom.slice(1)) : db.collection(nom);
    const n = Math.max(1, Math.min(pag, tope - hoy));
    let q = base.orderBy(admin.firestore.FieldPath.documentId());
    if (c.desde) q = q.startAfter(c.desde);
    const s = await q.limit(n).get();
    let peso = 0;
    s.docs.forEach(d => {
      const f = fila(d);
      if (nom === 'config' && d.id === 'owner') return;
      peso += JSON.stringify(f).length;
      buf.push(f);
    });
    hoy += s.docs.length; c.docs += s.docs.length; bytes += peso;
    if (s.docs.length) {
      const u = s.docs[s.docs.length - 1];
      c.desde = nom[0] === '*' ? u.ref.path : u.id;
      // Los que llevan una foto adentro van de a pocos: 500 juntos no entran en memoria
      pag = Math.max(5, Math.min(500, Math.floor(BK_BYTES_PARTE / Math.max(1, peso / s.docs.length))));
    }
    const termino = s.docs.length < n;
    if (termino || bytes > BK_BYTES_PARTE) await soltar();
    if (termino) { c.i++; c.desde = null; pag = 50; }
  }
  if (c.i < c.cols.length) await soltar();
  const lista = c.i >= c.cols.length;
  if (lista) {
    await guardar(bucket, `copias/completa/${c.inicio}/0000-indice.json.gz`,
      { inicio: c.inicio, fin: dia, docs: c.docs, partes: c.parte, colecciones: c.cols });
  }
  return { ciclo: c, hoy, lista };
}

async function avisar(texto) {
  const token = process.env.TELEGRAM_BOT_TOKEN, chat = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chat) return;
  try {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text: texto }),
    });
  } catch (e) { console.error('backup, telegram:', e.message); }
}

export function bkMotivo(e) {
  const m = String((e && e.message) || e);
  if ((e && e.code === 8) || /RESOURCE_EXHAUSTED|quota/i.test(m)) return 'se terminó el cupo de Firebase de hoy';
  if (/bucket.*(not exist|no exist)|404/i.test(m)) return 'no encontré la carpeta de Storage';
  if ((e && e.code === 403) || /permission|forbidden|does not have/i.test(m)) return 'la cuenta del servidor no tiene permiso para guardar en Storage';
  return m.slice(0, 160);
}

export default async function handler(req, res) {
  if ((req.headers.authorization || '') !== `Bearer ${process.env.CRON_SECRET}`) return res.status(401).json({ error: 'unauthorized' });
  const ahora = Date.now(), dia = bkDia(ahora);
  let ref = null;
  try {
    const a = getAdmin(), db = a.firestore(), bucket = a.storage().bucket(BUCKET);
    ref = db.collection('config').doc('backupEstado');
    const snap = await ref.get(), est = (snap.exists && snap.data()) || {};

    const d = await copiaDiaria(db, bucket, dia, ahora);
    await ref.set({ diaria: { dia, docs: d.docs, bytes: d.bytes, fallaron: d.fallaron, t: ahora }, error: null }, { merge: true });

    // La completa: una parte por día
    let r = null;
    if (est.parteDia !== dia) {
      r = await copiaCompleta(db, bucket, est.ciclo || null, dia);
      const nuevo = { parteDia: dia, ciclo: r.lista ? null : r.ciclo };
      if (r.lista) {
        const hechas = [...(est.completas || []), { inicio: r.ciclo.inicio, fin: dia, docs: r.ciclo.docs, partes: r.ciclo.parte }];
        nuevo.completas = hechas.slice(-BK_COMPLETAS);
        // Se borran solo las completas más viejas, y recién con las nuevas ya guardadas
        for (const v of hechas.slice(0, -BK_COMPLETAS)) {
          if (/^\d{4}-\d{2}-\d{2}$/.test(v.inicio)) await bucket.deleteFiles({ prefix: `copias/completa/${v.inicio}/` }).catch(e => console.warn('backup, limpiar:', e.message));
        }
      }
      await ref.set(nuevo, { merge: true });
    }
    await bucket.file(`copias/diaria/${bkDia(ahora - BK_DIARIAS * 864e5)}.json.gz`).delete({ ignoreNotFound: true }).catch(() => {});

    if (d.fallaron.length) await avisar(`🛟 La copia de hoy se hizo, pero sin: ${d.fallaron.join(', ')}. Avisale a quien te mantiene la app.`);
    return res.status(200).json({ ok: true, dia, docs: d.docs, fallaron: d.fallaron, completa: r ? { hoy: r.hoy, lista: r.lista } : null });
  } catch (e) {
    console.error('backup:', e);
    const motivo = bkMotivo(e);
    try { if (ref) await ref.set({ error: { dia, t: ahora, motivo } }, { merge: true }); } catch {}
    await avisar(`🛟 ⚠️ Hoy NO se pudo hacer la copia de seguridad: ${motivo}.`);
    return res.status(500).json({ ok: false, error: motivo });
  }
}
