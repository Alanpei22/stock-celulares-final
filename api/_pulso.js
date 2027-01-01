// 💓 El pulso: las tareas automáticas del día, sin depender de GitHub.
//
// Encontrado el 28/12: GitHub Actions corre las tareas programadas SOLO de la
// rama principal del repositorio, y la principal es `main2` (la app vieja). Las
// de `main` (.github/workflows) no corrieron nunca: cero ejecuciones. El plan
// gratis de Vercel tampoco deja elegir bien el horario.
//
// Así que lo dispara la propia app: mientras está abierta en el local, cada
// tanto pregunta "¿hay algo pendiente de hoy?" (pulso.js) y el servidor hace lo
// que toque, UNA vez por día aunque pregunten diez aparatos a la vez: lo anota
// en config/tareas con una transacción antes de empezar.
//
// Y para lo que cae cuando el local ya cerró (caja sin cerrar, salidas sin
// fichar), Vercel llama tres veces por día (vercel.json → crons, 11, 21 y 22 hs
// de Argentina, con una hora de margen): hace lo que la app no haya hecho.
//
// Si algún día se arregla lo de GitHub, no se duplica nada: api/cron.js pasa
// por el mismo registro (reclamarTarea).

import { getAdmin, verificarSesion, esDuenoUid, principal } from './_auth.js';

const MIN = (h, m) => h * 60 + m;
// desde / hasta: minutos del día, hora argentina
export const TAREAS_DIA = {
  // ✅ Para hacer hoy (10:30). Después de las 17 ya no sirve: es para la mañana
  oficina: { desde: MIN(10, 30), hasta: MIN(17, 0),  cargar: () => import('./_cron-resumen-telegram.js'), body: { oficina: true } },
  // 📊 Resumen del día (19:15)
  resumen: { desde: MIN(19, 15), hasta: MIN(24, 0),  cargar: () => import('./_cron-resumen-telegram.js'), body: {} },
  // 🔧 Reparaciones listas sin retirar (notificación a los celulares)
  demoradas: { desde: MIN(10, 0), hasta: MIN(18, 0), noDomingo: true, cargar: () => import('./_cron-reparaciones-demoradas.js'), body: {} },
  // 📅 El "estado de hoy" para WhatsApp: a la hora que se eligió en la app
  estado:  { segunConfig: true, cargar: () => import('./_cron-cierre-pendiente.js'), body: { estado: true, pulso: true } },
  // ⏰ La caja sin cerrar. A las 20:15: el local cierra 19:30 o 20:00
  cierre:  { desde: MIN(20, 15), hasta: MIN(24, 0),  cargar: () => import('./_cron-cierre-pendiente.js'), body: {} },
  // 🚪 Quién no fichó la salida
  salidas: { desde: MIN(20, 30), hasta: MIN(24, 0),  cargar: () => import('./_cron-cierre-pendiente.js'), body: { fichadas: true } },
  // 🏦 Transferencias y MercadoPago del día → Billetera
  transferencias: { desde: MIN(20, 20), hasta: MIN(24, 0), cargar: () => import('./_cron-transferencias.js'), body: {} },
  // 🛟 Copia de seguridad: a la mañana, que es cuando seguro hay alguien
  backup:  { desde: MIN(9, 0),   hasta: MIN(24, 0),  cargar: () => import('./_cron-backup.js'), body: {} },
};
const INTENTOS = 3, TRABADA_MS = 5 * 60e3;

export function horaAR(ms) {
  const d = new Date(ms - 3 * 3600e3);
  return { dia: d.toISOString().slice(0, 10), min: d.getUTCHours() * 60 + d.getUTCMinutes() };
}
// ¿Se puede arrancar? `r` es lo anotado de esa tarea. Pura.
export function sePuede(r, dia, ahora) {
  if (!r || r.dia !== dia) return true;
  if (r.estado === 'ok') return false;
  if ((r.intentos || 0) >= INTENTOS) return false;
  if (r.estado === 'corriendo') return ahora - (r.t || 0) > TRABADA_MS;   // se cortó a la mitad
  return ahora - (r.t || 0) > TRABADA_MS;                                  // falló: se reintenta en un rato
}
// `segun`: el horario de las que dependen de la configuración, { estado: [desde, hasta] }
export function pendientes(reg, ahora, segun) {
  const { dia, min } = horaAR(ahora);
  const domingo = new Date(dia + 'T12:00:00Z').getUTCDay() === 0;
  return Object.keys(TAREAS_DIA).filter(k => {
    const T = TAREAS_DIA[k], h = T.segunConfig ? (segun || {})[k] : [T.desde, T.hasta];
    return !!h && min >= h[0] && min < h[1] && !(T.noDomingo && domingo) && sePuede((reg || {})[k], dia, ahora);
  });
}
// El estado de hoy: desde la hora elegida y hasta 4 horas después (más tarde
// "ya estamos abiertos" no tiene sentido)
export function horarioEstado(cfg) {
  const h = Number(cfg && cfg.hora);
  return cfg && cfg.activo && h >= 0 && h <= 23 ? [h * 60, Math.min(h + 4, 24) * 60] : null;
}
async function horarios(db, reg, ahora) {
  if (((reg || {}).estado || {}).dia === horaAR(ahora).dia) return {};   // ya está: no se lee
  const s = await db.collection('config').doc('estados').get();
  const h = horarioEstado(s.exists ? s.data() : null);
  return h ? { estado: h } : {};
}

const _ref = db => db.collection('config').doc('tareas');
// La anota como empezada. false = ya la hizo (o la está haciendo) otro
export async function reclamarTarea(db, k, ahora, forzar) {
  const { dia } = horaAR(ahora);
  let mia = false;
  await db.runTransaction(async t => {
    mia = false;
    const s = await t.get(_ref(db)), r = ((s.exists && s.data()) || {})[k];
    if (!forzar && !sePuede(r, dia, ahora)) return;
    if (forzar && r && r.dia === dia && r.estado === 'corriendo' && ahora - (r.t || 0) < 60e3) return;
    t.set(_ref(db), { [k]: { dia, estado: 'corriendo', t: ahora, intentos: (r && r.dia === dia ? r.intentos || 0 : 0) + 1 } }, { merge: true });
    mia = true;
  });
  return mia;
}
export async function terminarTarea(db, k, ahora, ok) {
  await _ref(db).set({ [k]: { dia: horaAR(ahora).dia, estado: ok ? 'ok' : 'error', t: Date.now() } }, { merge: true });
}

// Corre el handler de la tarea como si lo llamara el cron
async function correr(k) {
  const T = TAREAS_DIA[k], mod = await T.cargar();
  let estado = 200, cuerpo = null;
  const res = { status(n) { estado = n; return this; }, json(o) { cuerpo = o; return this; } };
  await principal(mod)({ method: 'POST', headers: { authorization: `Bearer ${process.env.CRON_SECRET}` }, query: {}, body: T.body }, res);
  return { ok: estado < 400 && !(cuerpo && cuerpo.ok === false), detalle: cuerpo };
}

// Reclama, corre y anota. null = la está haciendo (o la hizo) otro
async function hacer(db, k, ahora, forzar) {
  if (!(await reclamarTarea(db, k, ahora, forzar))) return null;
  let r;
  try { r = await correr(k); } catch (e) { console.error('pulso', k, e); r = { ok: false, detalle: { error: e.message } }; }
  await terminarTarea(db, k, ahora, r.ok);
  return r;
}

// Vercel (vercel.json → crons): todas las pendientes, una atrás de otra. La
// función tiene 60 s: lo que no entre queda para la llamada siguiente. La copia
// va última en la lista porque es la que más tarda.
async function desdeCron(res) {
  const t0 = Date.now(), hechas = {};
  try {
    const db = getAdmin().firestore(), snap = await _ref(db).get(), reg = (snap.exists && snap.data()) || {};
    for (const k of pendientes(reg, t0, await horarios(db, reg, t0))) {
      if (Date.now() - t0 > (k === 'backup' ? 15e3 : 40e3)) break;
      const r = await hacer(db, k, Date.now(), false);
      if (r) hechas[k] = r.ok;
    }
    return res.status(200).json({ ok: true, hechas });
  } catch (e) {
    console.error('pulso (cron):', e);
    return res.status(500).json({ error: 'no se pudo', hechas });
  }
}

export default async function handler(req, res) {
  if (process.env.CRON_SECRET && (req.headers.authorization || '') === `Bearer ${process.env.CRON_SECRET}`) return desdeCron(res);
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST' });
  const s = await verificarSesion(req);
  if (!s.ok) return res.status(401).json({ error: 'No autorizado', motivo: s.motivo });
  const forzar = String((req.body && req.body.forzar) || '');
  // "Hacer una copia ahora" es del dueño; el pulso, de cualquiera del local
  if (forzar && (!esDuenoUid(s.uid) || forzar !== 'backup')) return res.status(403).json({ error: 'Eso lo hace el dueño' });
  try {
    const db = getAdmin().firestore(), ahora = Date.now();
    const snap = await _ref(db).get(), reg = (snap.exists && snap.data()) || {};
    // De a una por llamada: cada una puede tardar y la función tiene 60 s
    const segun = await horarios(db, reg, ahora);
    // proxima: a qué hora arranca lo que depende de la configuración, para que
    // el aparato sepa cuándo volver a preguntar
    const proxima = segun.estado && segun.estado[0] > horaAR(ahora).min ? segun.estado[0] : undefined;
    const k = forzar || pendientes(reg, ahora, segun)[0];
    if (!k) return res.status(200).json({ ok: true, nada: true, proxima });
    const r = await hacer(db, k, ahora, !!forzar);
    if (!r) return res.status(200).json({ ok: true, nada: true, ocupada: k });
    return res.status(200).json({ ok: r.ok, hecha: k, detalle: esDuenoUid(s.uid) ? r.detalle : undefined, quedan: pendientes(reg, ahora, segun).filter(x => x !== k).length });
  } catch (e) {
    console.error('pulso:', e);
    return res.status(500).json({ error: 'no se pudo' });
  }
}
