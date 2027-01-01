// Vercel Function — POST /api/cron?tarea=...
// Los avisos automáticos que disparan los GitHub Actions (.github/workflows),
// todos por una sola función.
//
// ⚠️ Por qué juntos: el plan gratis de Vercel acepta hasta 12 funciones por
// deploy. Con /api/accesorios llegamos a 13 y desde el 22/11 Vercel rechazaba
// TODOS los deploys sin que nadie se enterara (Alan, 25/11: "no me aparece lo
// del control"; tampoco habían llegado los arreglos de impresión ni de las
// órdenes perdidas). Cada tarea sigue en su archivo (api/_cron-*.js: el guion
// bajo hace que Vercel no la cuente como función) y acá solo se elige cuál.
// Las direcciones viejas (/api/cron-resumen-diario, etc.) siguen andando por
// vercel.json. tests/test-vercel-funciones.js vigila que no pasemos de 12.
//
// Auth: Authorization: Bearer <CRON_SECRET> (además cada tarea lo revisa).

import { getAdmin, principal } from './_auth.js';   // principal(): ver por qué NO alcanza con mod.default

// Import con el nombre escrito tal cual: así Vercel sabe qué archivos llevar.
const TAREAS = {
  'cierre-pendiente':       () => import('./_cron-cierre-pendiente.js'),
  'reparaciones-demoradas': () => import('./_cron-reparaciones-demoradas.js'),
  'resumen-diario':         () => import('./_cron-resumen-diario.js'),
  'resumen-telegram':       () => import('./_cron-resumen-telegram.js'),
  // 🏦📱 Transferencias y MercadoPago del día → Billetera (20:00 y 23:30)
  'transferencias':         () => import('./_cron-transferencias.js'),
  // 🛟 Copia de seguridad de toda la base, en Storage
  'backup':                 () => import('./_cron-backup.js'),
};

export default async function handler(req, res) {
  // 🗣️ /api/siri (vercel.json): "Oye Siri, ¿cuánta plata tengo?". No es un
  // cron: la pide el atajo del iPhone con su PROPIA clave (la revisa
  // _siri-saldo.js), por eso va antes del CRON_SECRET.
  if (String((req.query && req.query.tarea) || '') === 'siri-saldo') {
    const mod = await import('./_siri-saldo.js');
    return principal(mod)(req, res);
  }
  // 💓 El pulso: hace las tareas del día que falten. Lo llama una sesión del
  // local (pulso.js) o Vercel (vercel.json → crons): lo revisa _pulso.js.
  if (String((req.query && req.query.tarea) || '') === 'pulso') {
    const mod = await import('./_pulso.js');
    return principal(mod)(req, res);
  }
  if ((req.headers.authorization || '') !== `Bearer ${process.env.CRON_SECRET}`) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  const tarea = String((req.query && req.query.tarea) || '');
  const cargar = Object.prototype.hasOwnProperty.call(TAREAS, tarea) ? TAREAS[tarea] : null;
  if (!cargar) return res.status(404).json({ error: 'tarea desconocida' });
  // Las que también dispara el pulso: si ya se hizo hoy, no se repite el mensaje
  const b = req.body || {};
  const clave = tarea === 'resumen-telegram' ? (b.oficina ? 'oficina' : 'resumen') : tarea === 'backup' ? 'backup'
    : tarea === 'reparaciones-demoradas' ? 'demoradas' : tarea === 'cierre-pendiente' && !b.estado ? (b.fichadas ? 'salidas' : 'cierre') : null;
  if (!clave) return principal(await cargar())(req, res);
  const { reclamarTarea, terminarTarea } = await import('./_pulso.js');
  const db = getAdmin().firestore(), ahora = Date.now();
  if (!(await reclamarTarea(db, clave, ahora, !!(req.query && req.query.forzar)))) return res.status(200).json({ skipped: 'ya se hizo hoy' });
  let estado = 200;
  const conEstado = { status(n) { estado = n; res.status(n); return this; }, json(o) { if (o && o.ok === false) estado = 500; res.json(o); return this; } };
  await principal(await cargar())(req, conEstado);
  await terminarTarea(db, clave, ahora, estado < 400);
}
