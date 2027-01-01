// 🤖 El bot de WhatsApp habla con la app por acá:
//   /api/telegram-webhook?canal=wa        → el bot de la compu del local, con SU clave
//   /api/telegram-webhook?canal=wa-dueno  → la pantalla de la app, con la sesión del dueño
// (va adentro de telegram-webhook porque contesta lo mismo que el bot de
// Telegram, y el plan gratis de Vercel permite 12 funciones)
//
// La clave del bot la genera el servidor y se guarda solo su huella: quien la
// tenga puede leer los avisos y usar el bot, nada más. Con "Apagar" o "Bajar el
// instalador de nuevo", la anterior deja de servir.
import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import { verificarSesion, esDuenoUid } from './_auth.js';
import { waRef, waEncolar, waVence, aWhatsApp } from './_avisar.js';

const huella = s => createHash('sha256').update(String(s)).digest('hex');
const LATIDO_MS = 2 * 60e3;       // cada cuánto se anota que sigue vivo (no en cada consulta: cupo)

// "11 2345-6789" → 549 y los 10 números, como lo nombra WhatsApp
export function telWa(t) {
  let n = String(t || '').replace(/\D/g, '');
  if (n.startsWith('549')) n = n.slice(3); else if (n.startsWith('54') && n.length > 11) n = n.slice(2);
  n = n.replace(/^0/, '');
  return n.length === 10 ? '549' + n : '';
}
export function claveBuena(header, guardada) {
  const k = String(header || '').replace(/^Bearer /, '');
  if (k.length < 32 || !/^[0-9a-f]{64}$/.test(String(guardada || ''))) return false;
  return timingSafeEqual(Buffer.from(huella(k)), Buffer.from(guardada));
}

export async function handlerBot(req, res, { db, responder, fotoOrden }) {
  res.setHeader('Cache-Control', 'no-store');
  const ref = waRef(db), d = await ref.get(), c = d.exists ? d.data() : {};
  if (!c.activo || !claveBuena(req.headers.authorization, c.clave)) return res.status(401).json({ error: 'clave vencida' });
  const b = req.body || {}, ahora = Date.now();

  // ── Lo que escribe el dueño por WhatsApp ──
  if (b.accion === 'mensaje' || b.accion === 'foto') {
    const primera = !c.listo;
    if (primera) await ref.set({ listo: true, conectado: true, latido: ahora }, { merge: true });
    let r;
    try {
      r = b.accion === 'foto' ? await fotoOrden(db, String(b.texto || ''), Buffer.from(String(b.datos || ''), 'base64'))
        : await responder(db, String(b.texto || '').slice(0, 1000).trim(), String(b.cita || '').replace(/[*_`]/g, '').slice(0, 1000));
    } catch (e) { console.error('bot whatsapp:', e && (e.code || e.message)); r = '⚠️ Error consultando la base. Probá de nuevo en un rato.'; }
    return res.status(200).json({ respuesta: aWhatsApp((!primera ? '' : '✅ <b>Listo: desde ahora los avisos te llegan por acá.</b>\n\n') + r) });
  }

  // ── "¿Hay algo para mandar?" (cada 20 segundos) ──
  if (b.accion !== 'sondeo') return res.status(400).json({ error: 'acción desconocida' });
  const conectado = b.conectado === true, cambios = {};
  if (conectado !== !!c.conectado) cambios.conectado = conectado;
  if (Object.keys(cambios).length || ahora - (Number(c.latido) || 0) > LATIDO_MS) cambios.latido = ahora;
  if (typeof b.qr === 'string' && b.qr.length < 600 && b.qr !== c.qr) { cambios.qr = b.qr; cambios.qrT = ahora; }
  if (conectado && c.qr) cambios.qr = '';
  if (conectado && b.yo && /^\d{8,15}$/.test(b.yo) && b.yo !== c.yo) cambios.yo = b.yo;
  const motivo = String(b.motivo || '').slice(0, 60);
  if (motivo !== String(c.motivo || '')) cambios.motivo = motivo;

  const cola = ref.collection('cola');
  const hechos = (Array.isArray(b.mandados) ? b.mandados : []).filter(x => typeof x === 'string' && /^[\w-]{5,40}$/.test(x)).slice(0, 40);
  if (hechos.length) { const l = db.batch(); hechos.forEach(id => l.delete(cola.doc(id))); await l.commit(); }

  let mensajes = [];
  if (conectado && c.listo && (Number(c.ultimo) || 0) > (Number(c.entregado) || 0)) {
    const s = await cola.orderBy('creado').limit(20).get(), viejos = [];
    s.docs.forEach(x => { const m = x.data(); if (ahora - m.creado > waVence) viejos.push(x.ref); else mensajes.push({ id: x.id, texto: m.texto, imagen: m.imagen || null, tarde: m.tarde ? m.creado : null }); });
    if (viejos.length) { const l = db.batch(); viejos.forEach(r => l.delete(r)); await l.commit(); }
    // Vacía: hasta que entre otro aviso no hace falta volver a mirar la cola
    if (s.empty) cambios.entregado = Number(c.ultimo);
  }
  if (Object.keys(cambios).length) await ref.set(cambios, { merge: true });
  return res.status(200).json({ ok: true, tel: c.tel, listo: !!c.listo, quiereQr: ahora < (Number(c.qrHasta) || 0), mensajes });
}

export async function handlerDueno(req, res, db) {
  res.setHeader('Cache-Control', 'no-store');
  const s = await verificarSesion(req);
  if (!s.ok || !esDuenoUid(s.uid)) return res.status(403).json({ error: 'Solo el dueño puede tocar esto' });
  const b = req.body || {}, ref = waRef(db), ahora = Date.now();
  if (b.accion === 'crear') {
    const tel = telWa(b.tel);
    if (!tel) return res.status(400).json({ error: 'Poné tu WhatsApp con la característica, sin el 15 (ej: 11 2345-6789)' });
    const clave = randomBytes(32).toString('hex');
    // Todo de cero: la clave de antes deja de servir
    await ref.set({ activo: true, listo: false, conectado: false, tel, clave: huella(clave), latido: 0, qr: '', qrHasta: ahora + 3600e3, ultimo: 0, entregado: 0, motivo: '', yo: '', creado: ahora });
    return res.status(200).json({ clave, tel });
  }
  const d = await ref.get();
  if (!d.exists || !d.data().activo) return res.status(409).json({ error: 'Todavía no está instalado' });
  if (b.accion === 'qr') { await ref.set({ qrHasta: ahora + 10 * 60e3 }, { merge: true }); return res.status(200).json({ ok: true }); }
  if (b.accion === 'prueba') { await waEncolar(db, { texto: '👋 *Prueba*\nSi leés esto, los avisos de la app te llegan por WhatsApp.' }, ahora); return res.status(200).json({ ok: true }); }
  if (b.accion === 'apagar') { await ref.set({ activo: false, listo: false, conectado: false, clave: '', qr: '' }, { merge: true }); return res.status(200).json({ ok: true }); }
  return res.status(400).json({ error: 'acción desconocida' });
}
