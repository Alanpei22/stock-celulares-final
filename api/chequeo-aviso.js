// Vercel Function — POST /api/chequeo-aviso
// Body: { id } → el id del chequeo (ej. "2026-09-23_1400").
//       { id, revisar, contado, movEfecNeto } → { coincide: true|false|null },
//       sin mandar nada.
//
// Manda por Telegram el resultado de un chequeo de caja: cuánto se contó y
// cuánto tendría que haber.
//
// ── Por qué el mensaje se arma ACÁ y no en el celular ──────────
//  1. El celular del empleado no sabe cuánto tendría que haber. La apertura
//     del día (`caja_arqueos`) es plata: las reglas de Firestore no se la dan.
//     Acá se lee con las credenciales del server y la cuenta cierra.
//  2. El mensaje sale de lo que quedó GUARDADO, no de lo que mande el
//     teléfono. Un control que se puede editar desde el aparato que se está
//     controlando no controla nada.
//
// Auth OBLIGATORIA (ver _auth.js): Authorization: Bearer <ID token de Firebase>.

import admin from 'firebase-admin';
import { exigirSesion } from './_auth.js';

function getAdmin() {
  if (admin.apps.length) return admin;
  const sa = process.env.FIREBASE_SERVICE_ACCOUNT
    ? JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)
    : null;
  if (!sa) throw new Error('FIREBASE_SERVICE_ACCOUNT env var faltante');
  admin.initializeApp({ credential: admin.credential.cert(sa) });
  return admin;
}

const fmt = n => '$' + Math.round(Number(n) || 0).toLocaleString('es-AR');
const esc = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Hasta $500 es redondeo o un vuelto, igual que en el cierre (caja.js).
export const FALTA_AVISO = 500;

// Contado menos lo que tendría que haber. null = no se puede saber.
export function diferenciaDe(d, aperturaDelDia) {
  const ap = d.apertura == null ? aperturaDelDia : d.apertura;
  if (d.salteado || ap == null || d.movEfecNeto == null) return null;
  return (Number(d.contado) || 0) - (Number(ap) + Number(d.movEfecNeto));
}

// ¿Desde cuándo falta? La cuenta es del día entero: si faltan $5.000 a las 11,
// a las 14 van a seguir faltando. Sin esto cada chequeo parecía un faltante
// nuevo, y no se sabía en qué rato mirar.
export function desdeCuando(dif, antes) {
  if (!antes) return 'Es el primer chequeo del día: puede venir de la apertura.';
  const h = esc(antes.hora);
  if (antes.dif < 0 && Math.abs(antes.dif - dif) <= FALTA_AVISO) return `Es lo mismo que ya faltaba a las ${h}: no es plata nueva.`;
  if (antes.dif < -FALTA_AVISO && dif < antes.dif) return `A las ${h} faltaban ${fmt(-antes.dif)}: desde ahí faltan ${fmt(antes.dif - dif)} más.`;
  if (antes.dif < -FALTA_AVISO) return `A las ${h} faltaban ${fmt(-antes.dif)}: ahora falta menos.`;
  return `A las ${h} no faltaba: pasó después de esa hora.`;
}

// El mensaje, a partir de lo guardado. `apertura` puede venir del arqueo del
// día cuando el que contó no la tenía. `antes`: { hora, dif } del último
// chequeo de hoy en el que se pudo hacer la cuenta.
export function armarMensaje(d, aperturaDelDia, antes) {
  const hora  = esc(d.hora || '');
  const quien = esc(d.cargadoPor || '—');

  if (d.salteado) {
    // Saltear no lo perdona: lo patea unos minutos y vuelve solo.
    const min = d.repetirDesde
      ? Math.max(1, Math.round((Date.parse(d.repetirDesde) - Date.parse(d.cuando)) / 60000))
      : 0;
    return `⏭ <b>Chequeo de las ${hora} postergado</b>\n👤 ${quien}`
         + (min ? `\n⏱ Vuelve a pedirse en ${min} minuto${min === 1 ? '' : 's'}` : '');
  }

  const apertura = (d.apertura === null || d.apertura === undefined) ? aperturaDelDia : d.apertura;
  const esperado = (apertura === null || apertura === undefined || d.movEfecNeto === null || d.movEfecNeto === undefined)
    ? null
    : Number(apertura) + Number(d.movEfecNeto);
  const contado = Number(d.contado) || 0;

  const l = [`🧾 <b>Chequeo de caja — ${hora}</b>`, `👤 ${quien}`, `💵 Contado: <b>${fmt(contado)}</b>`];
  // 🚨 Si falta plata va ARRIBA de todo: es lo que muestra la notificación del
  // celu sin abrir el mensaje (Alan, 30/12). Antes era un renglón en el medio.
  const falta = esperado === null ? 0 : esperado - contado;
  if (falta > FALTA_AVISO) l.unshift(`🚨 <b>FALTAN ${fmt(falta)} EN LA CAJA</b>`, `🕐 ${desdeCuando(-falta, antes)}`, '');

  if (esperado === null) {
    // Sin apertura no hay con qué comparar: la caja no se abrió ese día.
    l.push('📊 Debería haber: <i>no se puede saber, la caja no se abrió hoy</i>');
  } else {
    l.push(`📊 Debería haber: <b>${fmt(esperado)}</b>`);
    l.push(`   <i>apertura ${fmt(apertura)} + efectivo del día ${fmt(d.movEfecNeto)}</i>`);
    const dif = contado - esperado;
    if (dif === 0)     l.push('✅ Justo');
    else if (dif > 0)  l.push(`🔵 Sobra ${fmt(dif)}`);
    else               l.push(`🔴 <b>Falta ${fmt(-dif)}</b>`);
  }

  // No coincidió y la app le pidió contar otra vez (chequeo.js)
  if (d.primerConteo != null) {
    l.push(Number(d.primerConteo) === contado ? '🔁 No coincidía: contó dos veces y le dio lo mismo'
      : `🔁 No coincidía: contó dos veces. El primer conteo dio ${fmt(d.primerConteo)}`);
  }

  // 🏧 Tiene que haber menos de `maximo`; los billetes chicos (menos de
  // $10.000) no se retiran (retiro-caja.js)
  if (Number(d.maximo) > 0 && contado >= Number(d.maximo)) {
    const grandes = Object.keys(d.billetes || {}).some(b => Number(b) >= 10000 && Number(d.billetes[b]) > 0);
    l.push(grandes ? `🏧 <b>Hay ${fmt(d.maximo)} o más</b>: tiene que hacer un retiro para seguir. Te aviso cuando lo anote`
      : `🏧 Hay ${fmt(d.maximo)} o más, pero son billetes chicos: quedan para el vuelto`);
  }

  if (d.notas) l.push(`🗒 “${esc(d.notas)}”`);
  return l.join('\n');
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!await exigirSesion(req, res)) return;

  const id = String((req.body || {}).id || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}_\d{4}$/.test(id)) return res.status(400).json({ error: 'id inválido' });

  // El que cuenta con un celular que no tiene la apertura pregunta si coincide.
  // Se contesta sí o no: ni cuánto, ni si falta o sobra (el conteo es a ciegas).
  if (req.body.revisar) {
    try {
      const arq = await getAdmin().firestore().collection('caja_arqueos').doc(id.slice(0, 10)).get();
      const dif = arq.exists ? diferenciaDe({ contado: req.body.contado, movEfecNeto: req.body.movEfecNeto }, Number(arq.data().total) || 0) : null;
      return res.status(200).json({ coincide: dif === null ? null : Math.abs(dif) <= FALTA_AVISO });
    } catch (e) {
      console.error('chequeo-aviso revisar:', e && e.code);
      return res.status(200).json({ coincide: null });
    }
  }

  const token  = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) return res.status(200).json({ skipped: 'sin configurar' });

  try {
    const db = getAdmin().firestore();
    const snap = await db.collection('caja_chequeos_detalle').doc(id).get();
    if (!snap.exists) return res.status(404).json({ error: 'no existe' });
    const d = snap.data();

    // Toggle de Telegram, el mismo que usa el resto de la app
    const cfgDoc = await db.collection('caja_config').doc('notifications').get();
    if (cfgDoc.exists && cfgDoc.data()?.telegram?.enabled === false) {
      return res.status(200).json({ skipped: 'telegram apagado' });
    }

    // La apertura solo si hace falta: el que contó puede no haberla tenido.
    let aperturaDelDia = null;
    if (d.apertura === null || d.apertura === undefined) {
      const arq = await db.collection('caja_arqueos').doc(String(d.fecha || '')).get();
      if (arq.exists) aperturaDelDia = Number(arq.data().total) || 0;
    }

    // Solo si falta plata: cómo estaba en el chequeo anterior de hoy. Son 3 o 4
    // documentos, y si no se pueden leer el aviso sale igual.
    let antes = null;
    if (diferenciaDe(d, aperturaDelDia) < -FALTA_AVISO) {
      try {
        const hoy = await db.collection('caja_chequeos_detalle').where('fecha', '==', d.fecha).get();
        const ant = hoy.docs.map(x => x.data())
          .filter(x => String(x.hora) < String(d.hora))
          .sort((a, b) => String(a.hora).localeCompare(String(b.hora)))
          .map(x => ({ hora: x.hora, dif: diferenciaDe(x, aperturaDelDia ?? d.apertura) }))
          .filter(x => x.dif !== null);
        antes = ant[ant.length - 1] || null;
      } catch (e) { console.warn('chequeo-aviso anterior:', e && e.code); }
    }

    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: armarMensaje(d, aperturaDelDia, antes),
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
    });
    const data = await r.json();
    if (!data.ok) {
      console.error('chequeo-aviso:', data);
      return res.status(200).json({ ok: false, error: data.description });
    }
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error('chequeo-aviso:', e);
    return res.status(200).json({ ok: false, error: e.message });
  }
}
