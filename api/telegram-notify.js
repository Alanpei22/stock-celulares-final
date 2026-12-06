// Vercel Function — POST /api/telegram-notify
// Body: { text } → lo manda al chat privado del dueño vía bot de Telegram.
// Credenciales SOLO en env vars (TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID).
//
// Auth OBLIGATORIA (ver _auth.js): Authorization: Bearer <ID token de Firebase>
// o Bearer <CRON_SECRET> (el script de Gmail de transferencias de MP).
// Sin esto cualquiera con la URL te escribía al Telegram privado.
// (El sentido contrario — Telegram hablándole a la app — es telegram-webhook.js,
//  que ya se valida con x-telegram-bot-api-secret-token.)

import { exigirSesion, verificarSesion, esDuenoUid } from './_auth.js';

// 📄 Un PDF (el informe anual, Alan 06/12: "¿podés poner para que mande un
// archivo PDF por Telegram?"). El PDF lo arma el navegador y llega en base64.
// Solo la cuenta del dueño: es la plata del año entero. Sin funciones nuevas
// (el plan gratis de Vercel permite 12).
const PDF_MAX = 3200000;   // ~3 MB: Vercel corta los pedidos de más de 4,5 MB (y el base64 suma un tercio)
async function mandarDocumento(req, res, token, chatId) {
  const s = await verificarSesion(req);
  if (!s.ok || !esDuenoUid(s.uid)) return res.status(403).json({ error: 'Solo el dueño puede mandar archivos' });
  const body = req.body || {};
  const buf = Buffer.from(String(body.documento || ''), 'base64');
  if (!buf.length) return res.status(400).json({ error: 'archivo vacío' });
  if (buf.length > PDF_MAX) return res.status(413).json({ error: 'el PDF pesa demasiado' });
  if (buf.subarray(0, 4).toString('latin1') !== '%PDF') return res.status(400).json({ error: 'no es un PDF' });
  const nombre = String(body.nombre || 'informe.pdf').replace(/[^\w.\-]+/g, '-').slice(0, 80) || 'informe.pdf';
  const fd = new FormData();
  fd.append('chat_id', chatId);
  fd.append('caption', String(body.caption || '').slice(0, 1000));
  fd.append('parse_mode', 'HTML');
  fd.append('document', new Blob([buf], { type: 'application/pdf' }), nombre.endsWith('.pdf') ? nombre : nombre + '.pdf');
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/sendDocument`, { method: 'POST', body: fd });
    const data = await r.json();
    if (!data.ok) { console.error('telegram-notify (pdf):', data); return res.status(200).json({ ok: false, error: data.description }); }
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error('telegram-notify (pdf):', e);
    return res.status(200).json({ ok: false, error: e.message });
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  // También con CRON_SECRET: el script de Gmail que lee los mails de
  // transferencias de MercadoPago (tools/gmail-aviso-mp.gs) no tiene sesión
  // de Firebase, y el aviso tiene que llegar también por Telegram.
  // Un archivo nunca con CRON_SECRET: solo una sesión (y de dueño, ver mandarDocumento)
  const esDocumento = !!(req.body || {}).documento;
  if (esDocumento) { if (!await exigirSesion(req, res)) return; }
  else if (!await exigirSesion(req, res, { permitirCron: true })) return;

  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) {
    return res.status(200).json({ skipped: 'sin configurar' });
  }
  if (esDocumento) return mandarDocumento(req, res, token, chatId);

  const text = String((req.body || {}).text || '').slice(0, 4000);
  if (!text.trim()) return res.status(400).json({ error: 'text required' });

  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
    });
    const data = await r.json();
    if (!data.ok) {
      console.error('telegram-notify:', data);
      return res.status(200).json({ ok: false, error: data.description });
    }
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error('telegram-notify:', e);
    return res.status(200).json({ ok: false, error: e.message });
  }
}
