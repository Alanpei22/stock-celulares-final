// ══════════════════════════════════════════════════════════════
//  💬 AVISOS POR WHATSAPP — la pantalla para instalarlo y ver si anda
// ══════════════════════════════════════════════════════════════
// Alan (01/01/2027): "necesito algo que me avise todo por WhatsApp, Telegram me
// cuesta usarlo". El bot corre en la compu del local (wa-bot/bot.mjs) con un
// chip aparte; acá se baja el instalador, se escanea el QR y se ve el estado.
// Solo el dueño: lo frena el servidor (api/_wa-bot.js) y las reglas de
// `backups`, no este botón.
'use strict';

const WAB_SITIO = 'https://stock-celulares-final.vercel.app';
// Node oficial, con su huella: el instalador no sigue si bajó otra cosa
const WAB_NODE = { v: 'v24.24.0', sha: '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc' };
const WAB_VIVO_MS = 6 * 60e3;       // igual que WA_VIVO_MS en api/_avisar.js
let _wab = null, _wabOir = null, _wabReloj = null, _wabClave = null;

// El instalador: un .bat con la clave de ESTA instalación adentro. Solo baja
// Node y llama a wa-bot/instalar.mjs, que hace el resto. Sin tildes (la consola
// de Windows las rompe) y con fin de línea de Windows.
function wabInstalador(clave, tel) {
  const N = `node-${WAB_NODE.v}-win-x64`;
  return ['@echo off', 'title Instalando los avisos por WhatsApp de TechPoint', 'echo.', 'echo  Avisos por WhatsApp de TechPoint', 'echo  Tarda un par de minutos. No cierres esta ventana.', 'echo.',
    'set "DIR=%LOCALAPPDATA%\\TechPointWhatsApp"', 'set "SYS=%SystemRoot%\\System32"',
    'if /i not "%PROCESSOR_ARCHITECTURE%"=="AMD64" goto mal', 'if not exist "%DIR%" mkdir "%DIR%"', 'cd /d "%DIR%" || goto mal',
    'echo  1 de 3: Node...', 'if exist "node\\node.exe" goto sigue',
    `"%SYS%\\curl.exe" -fsSL -o node.zip https://nodejs.org/dist/${WAB_NODE.v}/${N}.zip || goto mal`,
    `"%SYS%\\certutil.exe" -hashfile node.zip SHA256 | "%SYS%\\findstr.exe" /i ${WAB_NODE.sha} >nul || goto mal`,
    '"%SYS%\\tar.exe" -xf node.zip || goto mal', `ren ${N} node || goto mal`, 'del node.zip',
    ':sigue', `"%SYS%\\curl.exe" -fsSL -o instalar.mjs ${WAB_SITIO}/wa-bot/instalar.mjs || goto mal`,
    `node\\node.exe instalar.mjs instalar ${clave} ${tel} || goto mal`,
    'start "WhatsApp de TechPoint" /min "%DIR%\\arrancar.bat"',
    'echo.', 'echo  LISTO. Ahora volve a la app y escanea el QR con el celular del chip nuevo.', 'echo.', 'pause', 'exit',
    ':mal', 'echo.', 'echo  No se pudo instalar. Sacale una foto a esta ventana y mandasela a Claude.', 'pause', 'exit', ''].join('\r\n');
}

// c: backups/waBot → { k, t, sub }. Pura.
function wabEstado(c, ahora) {
  if (!c || !c.activo) return { k: 'no', t: 'Sin instalar', sub: 'Los avisos te llegan por Telegram.' };
  const vivo = ahora - (Number(c.latido) || 0) < WAB_VIVO_MS;
  if (!c.latido) return { k: 'espera', t: 'Esperando a la compu', sub: 'Abrí el instalador en la compu del local. Cuando termine, acá aparece el QR.' };
  if (!vivo) return { k: 'caido', t: 'La compu no responde', sub: 'Está apagada, sin internet, o cerraron la ventana. Mientras tanto te avisa por Telegram.' };
  if (c.conectado && !c.listo) return { k: 'hola', t: 'Conectado. Falta que le escribas', sub: 'Mandale “hola” desde TU WhatsApp. Recién ahí empieza a avisarte.' };
  if (c.conectado) return { k: 'ok', t: 'Funcionando', sub: 'Los avisos te llegan por WhatsApp.' };
  if (c.motivo === 'bloqueado') return { k: 'caido', t: 'WhatsApp bloqueó el número', sub: 'Hay que poner otro chip. Mientras tanto te avisa por Telegram.' };
  if (c.qr) return { k: 'qr', t: 'Escaneá el QR', sub: 'Con el celular del chip nuevo: WhatsApp → Dispositivos vinculados → Vincular un dispositivo.' };
  return { k: 'sinqr', t: c.motivo === 'desvinculado' ? 'Se desvinculó el celular' : 'Conectando…', sub: c.motivo === 'desvinculado' ? 'Hay que escanear el QR de nuevo.' : 'Puede tardar un minuto.' };
}

async function _wabPedir(accion, mas) {
  const r = await apiFetch('/api/telegram-webhook?canal=wa-dueno', { method: 'POST', body: JSON.stringify({ accion, ...(mas || {}) }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'No se pudo. Probá de nuevo');
  return j;
}

function wabAbrir() {
  if (typeof tpFrenarEmpleado === 'function' && tpFrenarEmpleado('Los avisos por WhatsApp')) return;
  if (typeof closeSheet === 'function') closeSheet();
  _wabEstilos();
  let m = document.getElementById('wab-modal');
  if (!m) {
    m = document.createElement('div'); m.id = 'wab-modal';
    m.setAttribute('role', 'dialog'); m.setAttribute('aria-label', 'Avisos por WhatsApp');
    m.addEventListener('click', e => { if (e.target === m) wabCerrar(); });
    document.body.appendChild(m);
  }
  m.innerHTML = '<div class="wab-caja"><p>Cargando…</p></div>';
  m.classList.remove('hidden');
  // En vivo solo con la pantalla abierta: el QR cambia cada 20 segundos
  if (_wabOir) _wabOir();
  _wabOir = db.collection('backups').doc('waBot').onSnapshot(s => { _wab = s.exists ? s.data() : null; _wabPintar(); },
    e => { console.warn('[whatsapp]', e && e.code); m.firstChild.innerHTML = '<p>No se pudo abrir. ¿Entraste con la cuenta del dueño?</p><button type="button" class="wab-sec" onclick="wabCerrar()">Cerrar</button>'; });
  clearInterval(_wabReloj);
  _wabReloj = setInterval(() => { if (!/^wab-(tel|preg)/.test((document.activeElement || {}).id || '')) _wabPintar(); }, 30e3);
}
function wabCerrar() {
  document.getElementById('wab-modal')?.classList.add('hidden');
  try { if (_wabOir) _wabOir(); } catch (e) {}
  _wabOir = null; clearInterval(_wabReloj); _wabClave = null;
}

function _wabPintar() {
  const caja = document.querySelector('#wab-modal .wab-caja'); if (!caja) return;
  const c = _wab, e = wabEstado(c, Date.now());
  const color = { ok: 'ok', caido: 'mal' }[e.k] || (e.k === 'no' ? '' : 'medio');
  let h = `<div class="wab-cab"><b>💬 Avisos por WhatsApp</b><button type="button" onclick="wabCerrar()" aria-label="Cerrar">✕</button></div>
    <div class="wab-est ${color}" role="status"><b>${e.t}</b><span>${e.sub}</span></div>`;
  if (e.k === 'no') h += `
    <ol class="wab-pasos"><li>Conseguí un <b>chip aparte</b> y activale WhatsApp en cualquier celular. Nunca uses el número del local: WhatsApp puede bloquearlo.</li>
      <li>Abrí esta pantalla <b>en la compu del local</b> y bajá el instalador.</li><li>Cuando termine, escaneás un QR acá, con el celular del chip nuevo.</li></ol>
    <label class="wab-lbl" for="wab-tel">Tu WhatsApp, donde querés recibir los avisos</label>
    <input id="wab-tel" type="tel" inputmode="tel" autocomplete="tel" placeholder="11 2345-6789">
    <button type="button" class="wab-pri" id="wab-bajar" onclick="wabCrear()">⬇️ Bajar el instalador</button>`;
  if (e.k === 'espera') h += `<p class="wab-txt">El archivo está en Descargas: <b>whatsapp-techpoint.bat</b>. Si Windows dice “protegió su PC”, tocá <b>Más información → Ejecutar de todas formas</b>.</p>
    ${_wabClave ? '<button type="button" class="wab-sec" onclick="wabBajar()">⬇️ Bajarlo otra vez</button>' : ''}`;
  if (e.k === 'qr') h += `<div class="wab-qr">${typeof qrSvg === 'function' ? qrSvg(c.qr, 62) : ''}</div>`;
  if (e.k === 'sinqr') h += '<button type="button" class="wab-pri" onclick="wabQr()">Mostrar el QR</button>';
  if (e.k === 'hola') h += c.yo ? `<a class="wab-pri" href="https://wa.me/${esc(c.yo)}?text=hola" target="_blank" rel="noopener">Mandarle “hola” al +${esc(c.yo)}</a><p class="wab-txt">Hacelo desde tu celular (el ${esc(c.tel)}) y guardalo como contacto.</p>` : '';
  if (e.k === 'ok') h += `<p class="wab-txt">Te avisa al <b>+${esc(c.tel)}</b>. También le podés escribir: “caja”, “stock iphone”, “gasto 5000 nafta”. Con “ayuda” te dice todo lo que entiende.</p>
    <button type="button" class="wab-pri" onclick="wabProbar()">Mandar una prueba</button>`;
  if (e.k !== 'no') h += `<div class="wab-pie"><button type="button" class="wab-sec" onclick="wabDeNuevo()">Instalar de nuevo</button><button type="button" class="wab-sec" onclick="wabApagar()">Apagar</button></div>`;
  caja.innerHTML = h;
}

async function _wabHacer(fn) { try { await fn(); } catch (e) { toast(e.message || 'No se pudo', 'error'); } }
function wabCrear() {
  return _wabHacer(async () => {
    const tel = (document.getElementById('wab-tel') || {}).value || '', b = document.getElementById('wab-bajar');
    if (b) b.disabled = true;
    try { _wabClave = await _wabPedir('crear', { tel }); } finally { if (b) b.disabled = false; }
    wabBajar();
  });
}
function wabBajar() {
  if (!_wabClave) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([wabInstalador(_wabClave.clave, _wabClave.tel)], { type: 'application/octet-stream' }));
  a.download = 'whatsapp-techpoint.bat';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30e3);
  toast('⬇️ Bajado. Abrilo en la compu del local', 'success');
}
function wabQr() { return _wabHacer(async () => { await _wabPedir('qr'); toast('En unos segundos aparece el QR', 'info'); }); }
function wabProbar() { return _wabHacer(async () => { await _wabPedir('prueba'); toast('Te tiene que llegar en menos de un minuto', 'success'); }); }
function wabDeNuevo() {
  if (!confirm('¿Instalar de nuevo?\n\nLa instalación de ahora deja de andar y hay que volver a escanear el QR.')) return;
  _wab = null; _wabPintar();
  const i = document.getElementById('wab-tel'); if (i) i.focus();
}
function wabApagar() {
  if (!confirm('¿Apagar los avisos por WhatsApp?\n\nVuelven a llegarte por Telegram.')) return;
  return _wabHacer(async () => { await _wabPedir('apagar'); toast('Apagado: los avisos vuelven a Telegram', 'success'); });
}

function _wabEstilos() {
  if (document.getElementById('wab-css')) return;
  const s = document.createElement('style'); s.id = 'wab-css';
  s.textContent = `
  #wab-modal { position: fixed; inset: 0; z-index: 1600; background: rgba(0,0,0,.55); display: flex; align-items: center; justify-content: center; padding: 14px; }
  #wab-modal.hidden { display: none; }
  .wab-caja { background: var(--card, #fff); color: var(--text, #111); border-radius: 18px; padding: 16px; width: min(440px, 100%); max-height: 92vh; overflow: auto; display: grid; gap: 12px; font-size: 15px; line-height: 1.45; }
  .wab-caja p { margin: 0; } .wab-cab { display: flex; justify-content: space-between; align-items: center; font-size: 18px; }
  .wab-cab button { border: 0; background: none; color: inherit; width: 44px; height: 44px; font-size: 18px; cursor: pointer; }
  .wab-est { border-radius: 14px; padding: 12px 14px; display: grid; gap: 2px; background: rgba(128,128,128,.12); border-left: 5px solid #8a8a8a; }
  .wab-est.ok { border-color: #10b981; } .wab-est.medio { border-color: #f59e0b; } .wab-est.mal { border-color: #dc2626; }
  .wab-pasos { margin: 0; padding-left: 20px; display: grid; gap: 8px; } .wab-lbl { font-weight: 700; font-size: 14px; }
  .wab-caja input { width: 100%; box-sizing: border-box; padding: 12px; font: inherit; font-size: 17px; border-radius: 12px; border: 1px solid var(--border, #bbb); background: transparent; color: inherit; }
  .wab-pri, .wab-sec { min-height: 46px; border-radius: 12px; border: 0; padding: 10px 14px; font: inherit; font-weight: 700; cursor: pointer; text-align: center; text-decoration: none; display: grid; place-items: center; }
  .wab-pri { background: #128c4a; color: #fff; } .wab-pri:disabled { opacity: .5; } .wab-sec { background: rgba(128,128,128,.15); color: inherit; }
  .wab-pie { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; } .wab-qr { background: #fff; border-radius: 14px; padding: 6px; display: grid; place-items: center; } .wab-qr svg { width: min(290px, 100%); height: auto; }`;
  document.head.appendChild(s);
}
if (typeof module !== 'undefined') module.exports = { wabInstalador, wabEstado };
