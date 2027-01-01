// ══════════════════════════════════════════
//  _auth.js — guardia de las funciones de /api
// ══════════════════════════════════════════
// Estos endpoints están abiertos en internet: cualquiera que sepa la URL los
// puede llamar. Y el registro de Firebase también está abierto, así que "traer
// un token válido" no alcanza: hay que ser una de las cuentas del negocio.
//
// Misma allowlist que firestore.rules. Si sumás un empleado, va en los dos
// lados (o se setea ALLOWED_UIDS en Vercel, que le gana a esta lista).
//
// El nombre empieza con "_" a propósito: Vercel no publica como ruta los
// archivos de /api que arrancan con guión bajo.

import admin from 'firebase-admin';

// Las MISMAS listas que `TP_USUARIOS` en roles.js y que firestore.rules.
// Los empleados también entran acá: sin esto, una venta cargada desde su
// celular no dispara el aviso de Telegram ni el push.
// tests/test-roles.js falla si las tres listas se separan.
const DUENOS = [
  'G9jAIYy86MZ1qTjRmMFyK9yO93e2',   // guyrepair22@gmail.com (Alan)
];
const EMPLEADOS = [
  // 'UID_DEL_EMPLEADO',            // nombre@...
];
const UIDS_POR_DEFECTO = [...DUENOS, ...EMPLEADOS];

export function uidsPermitidos() {
  const desdeEnv = String(process.env.ALLOWED_UIDS || '')
    .split(',').map(s => s.trim()).filter(Boolean);
  return desdeEnv.length ? desdeEnv : UIDS_POR_DEFECTO;
}

// ¿Este UID es el del dueño? (para lo que solo hace el dueño, como crear
// cuentas de empleado en /api/usuarios)
export function esDuenoUid(uid) { return DUENOS.includes(uid); }

// La función principal de un archivo traído con import().
// ⚠️ Vercel pasa los archivos de /api a CommonJS y deja el import() como está:
// ahí `mod.default` no es la función sino el paquete entero, y la función queda
// en `mod.default.default`. En la compu anda de las dos formas, así que las
// pruebas daban verde, pero publicado `mod.default(req, res)` explotaba: desde
// el 25/11 no corrió NINGUNA tarea de /api/cron (copia de seguridad, resumen,
// caja sin cerrar, Siri). Se vio el 01/01/2027, al probar la página de verdad.
// Lo que se trae por su nombre ({ handlerWeb }) no tiene este problema.
export const principal = mod => (typeof mod.default === 'function' ? mod.default : mod.default.default);

export function getAdmin() {
  if (admin.apps.length) return admin;
  const sa = process.env.FIREBASE_SERVICE_ACCOUNT
    ? JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)
    : null;
  if (!sa) throw new Error('FIREBASE_SERVICE_ACCOUNT env var faltante');
  admin.initializeApp({ credential: admin.credential.cert(sa) });
  return admin;
}

// ¿La llamada viene de uno de los crons? Los crons corren en el server, no
// tienen sesión de Firebase, así que se identifican con CRON_SECRET.
// También vale AVISOS_SECRET: es la clave del script de Gmail que avisa las
// transferencias de MercadoPago (tools/gmail-aviso-mp.gs). Va aparte porque
// el CRON_SECRET de Vercel está oculto y no se puede copiar, y porque así,
// si la del script se filtra, se cambia sola sin tocar los crons. Solo sirve
// donde se usa esto: mandar push y mandar Telegram.
export function esCron(req) {
  const auth = req.headers.authorization || '';
  const cron = process.env.CRON_SECRET, avisos = process.env.AVISOS_SECRET;
  if (cron && auth === `Bearer ${cron}`) return true;
  // una clave corta se adivina: la del script tiene que ser larga
  return !!(avisos && avisos.length >= 16 && auth === `Bearer ${avisos}`);
}

// ¿La llamada viene del navegador con una sesión abierta y autorizada?
// Devuelve { ok: true, uid } o { ok: false, motivo }.
export async function verificarSesion(req) {
  const header = String(req.headers.authorization || '');
  if (!header.startsWith('Bearer ')) return { ok: false, motivo: 'sin token' };
  const token = header.slice(7).trim();
  if (!token) return { ok: false, motivo: 'sin token' };

  let decoded;
  try {
    decoded = await getAdmin().auth().verifyIdToken(token);
  } catch (e) {
    // Vencido, firmado por otro proyecto, manoteado: todo cae acá.
    return { ok: false, motivo: 'token inválido' };
  }
  if (uidsPermitidos().includes(decoded.uid)) return { ok: true, uid: decoded.uid };
  // Empleados creados desde la app (👥 Empleados → /api/usuarios): llevan la
  // marca rol=empleado en la cuenta. Acá sí se pregunta si la cuenta fue
  // desactivada (checkRevoked): al desactivar se revocan sus sesiones.
  if (decoded.rol === 'empleado') {
    try {
      await getAdmin().auth().verifyIdToken(token, true);
      return { ok: true, uid: decoded.uid, rol: 'empleado' };
    } catch (e) {
      return { ok: false, motivo: 'cuenta desactivada' };
    }
  }
  return { ok: false, motivo: 'cuenta no autorizada' };
}

// Atajo para los handlers: corta con 401 si no pasa. Devuelve true si siguió.
// `permitirCron` para los endpoints que además llaman los crons del server.
export async function exigirSesion(req, res, { permitirCron = false } = {}) {
  if (permitirCron && esCron(req)) return true;
  const s = await verificarSesion(req);
  if (s.ok) return true;
  res.status(401).json({ error: 'No autorizado', motivo: s.motivo });
  return false;
}
