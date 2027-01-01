// 📨 Los avisos al dueño: por WhatsApp si el bot está andando, y si no, Telegram.
//
// Alan (01/01/2027): "necesito algo que me avise todo por WhatsApp, Telegram me
// cuesta usarlo" → "casero que sea". El bot corre en la compu del local
// (wa-bot/bot.mjs) con un chip aparte. Esa compu se apaga, se queda sin
// internet o se le cae la sesión, así que ningún aviso depende SOLO de ella:
//   · el bot dio señales hace poco y está conectado → va por WhatsApp;
//   · si no → sale por Telegram en el momento, y además queda en la cola para
//     que llegue por WhatsApp cuando vuelva.
// Todo lo que le avisa algo al dueño pasa por acá (antes había ocho copias del
// mismo fetch a Telegram).
//
// Vive en `backups/waBot` y no en `config`: las reglas dejan que cualquier
// cuenta del local escriba en config, y con cambiar el teléfono le llegaría la
// plata del día a otro. En `backups` lee solo el dueño y no escribe nadie (acá
// se entra con la clave del servidor). No hubo que tocar las reglas.
export const WA_DOC = ['backups', 'waBot'];
export const WA_VIVO_MS = 6 * 60e3;          // sin señales hace más que esto: está caído
const WA_VENCE_MS = 3 * 864e5;               // un aviso de hace 3 días ya no le sirve a nadie

export const waRef = db => db.collection(WA_DOC[0]).doc(WA_DOC[1]);
export const waVence = WA_VENCE_MS;

// El HTML de Telegram → el formato de WhatsApp (*negrita*, _cursiva_)
export function aWhatsApp(html) {
  const marca = (t, c) => t.split('\n').map(l => { const m = l.match(/^(\s*)([\s\S]*?)(\s*)$/); return m[2] ? m[1] + c + m[2] + c + m[3] : l; }).join('\n');
  return String(html == null ? '' : html)
    .replace(/<(b|strong)>([\s\S]*?)<\/\1>/gi, (_, t, x) => marca(x.replace(/\*/g, ''), '*'))
    .replace(/<(i|em)>([\s\S]*?)<\/\1>/gi, (_, t, x) => marca(x, '_'))
    .replace(/<code>([\s\S]*?)<\/code>/gi, (_, x) => '`' + x + '`')
    .replace(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_, u, x) => (x === u ? u : `${x}: ${u}`))
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .slice(0, 4000);
}

// c: lo guardado en backups/waBot. Pura.
export function waEstado(c, ahora) {
  if (!c || !c.activo || !c.listo) return 'no';
  return c.conectado && ahora - (Number(c.latido) || 0) < WA_VIVO_MS ? 'vivo' : 'caido';
}

export async function waEncolar(db, m, ahora = Date.now()) {
  const ref = waRef(db), lote = db.batch();
  lote.set(ref.collection('cola').doc(), { texto: String(m.texto || ''), ...(m.imagen ? { imagen: m.imagen } : {}), ...(m.tarde ? { tarde: true } : {}), creado: ahora });
  // `ultimo`: con mirar este solo documento el bot sabe si hay algo nuevo. Si
  // no, preguntar cada 20 segundos gastaría el doble de lecturas.
  lote.set(ref, { ultimo: ahora }, { merge: true });
  await lote.commit();
}

async function porTelegram(texto, op) {
  const token = process.env.TELEGRAM_BOT_TOKEN, chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) return { ok: false, error: 'sin configurar' };
  const r = await fetch(`https://api.telegram.org/bot${token}/${op.imagen ? 'sendPhoto' : 'sendMessage'}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, ...(op.imagen ? { photo: op.imagen, caption: texto } : { text: texto, disable_web_page_preview: true }),
      ...(op.plano ? {} : { parse_mode: 'HTML' }) }),
  });
  const d = await r.json();
  if (!d.ok) console.error('aviso por telegram:', d.description);
  return { ok: !!d.ok, error: d.ok ? undefined : d.description };
}

// op: { imagen: url, plano: true (sin HTML) } → { ok, error, por: 'whatsapp' | 'telegram' }
export async function avisarDueno(db, texto, op = {}) {
  const ahora = Date.now();
  let estado = 'no', enCola = false;
  try {
    const d = await waRef(db).get();
    estado = waEstado(d.exists ? d.data() : null, ahora);
    if (estado !== 'no') {
      await waEncolar(db, { texto: op.plano ? texto : aWhatsApp(texto), imagen: op.imagen, tarde: estado === 'caido' }, ahora);
      enCola = true;
    }
  } catch (e) { console.error('aviso por whatsapp:', e && (e.code || e.message)); }
  if (estado === 'vivo' && enCola) return { ok: true, por: 'whatsapp' };
  return { ...(await porTelegram(texto, op)), por: 'telegram' };
}
