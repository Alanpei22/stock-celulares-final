// ══════════════════════════════════════════════════════════════
//  dueno-llave.js — 🔒 El PIN de modo dueño: teclado en la compu y Face ID
// ══════════════════════════════════════════════════════════════
//  Alan (19/12): "En la compu cuando pongo modo dueño déjame poner los números
//  con el teclado. Y en el celu que se habilite con Face ID".
//
//  Hay dos carteles de PIN: el de la app y Plan canje (#owner-pin-modal,
//  owner-mode.js) y el de la caja (#caja-owner-modal, caja_extra.js). Este
//  archivo les agrega a los dos:
//
//  ⌨️ TECLADO: con el cartel abierto, los números (arriba o el teclado
//     numérico) escriben el PIN, ⌫ borra uno, Supr borra todo y Esc cierra.
//     Antes solo andaban los botones de la pantalla.
//
//  🙂 FACE ID (o la huella, en Android): las "llaves de acceso" del celu
//     (WebAuthn), igual que la Billetera. Después de poner bien el PIN en un
//     celu, ofrece "Activar Face ID en este celu". Desde ahí, al tocar 🔒 pide
//     la cara y entra sin PIN; si falla o se cancela, el PIN sigue estando.
//     · Es por aparato y por cuenta: guarda solo el id de la llave (nada de la
//       cara sale del celu) y de qué cuenta es; con otra cuenta no vale.
//     · Ojo: si la cara no da, el celu ofrece su propio código de bloqueo.
//       Quien sepa el código del celu puede entrar: es el mismo cuidado que
//       con la Billetera.
//     · Lo que de verdad frena a un empleado no es esto sino su cuenta
//       (tpFrenarEmpleado y las reglas de Firebase): esto solo cambia cómo
//       ponés vos el PIN.
// ══════════════════════════════════════════════════════════════
'use strict';

const DL_LS = 'tpDuenoFaceId';          // { id, uid }  (la llave de este aparato)
const DL_NO = 'tpDuenoFaceIdNo';        // "no me preguntes más" en este aparato

// Los dos carteles: dónde están y qué hace cada tecla
const DL_CARTELES = [
  { modal: 'owner-pin-modal', reset: 'owner-pin-reset-confirm',
    num: d => typeof addOwnerPin === 'function' && addOwnerPin(d),
    atras: () => typeof backOwnerPin === 'function' && backOwnerPin(),
    borrar: () => typeof clearOwnerPin === 'function' && clearOwnerPin(),
    cerrar: () => typeof closeOwnerPinModal === 'function' && closeOwnerPinModal() },
  { modal: 'caja-owner-modal', reset: 'caja-pin-reset-confirm',
    num: d => typeof cajaOwnerPin === 'function' && cajaOwnerPin(d),
    atras: () => typeof cajaOwnerPinBack === 'function' && cajaOwnerPinBack(),
    borrar: () => typeof cajaOwnerPinClear === 'function' && cajaOwnerPinClear(),
    cerrar: () => typeof closeCajaOwnerPin === 'function' && closeCajaOwnerPin() },
];

function _dlVisible(id) {
  const el = typeof document !== 'undefined' && document.getElementById(id);
  return !!(el && !el.classList.contains('hidden'));
}
function dlCartelAbierto() {
  return DL_CARTELES.find(c => _dlVisible(c.modal)) || null;
}

// ⌨️ Una tecla con el cartel abierto. Devuelve true si la usó.
function dlTecla(e) {
  const c = dlCartelAbierto();
  if (!c || !e || e.ctrlKey || e.metaKey || e.altKey) return false;
  // Con "¿Borrar el PIN?" a la vista, las teclas no escriben el PIN
  if (c.reset && _dlVisible(c.reset)) {
    if (e.key === 'Escape') { if (typeof hidePinResetConfirm === 'function') hidePinResetConfirm(c.modal.startsWith('caja') ? 'caja' : 'owner'); e.preventDefault(); return true; }
    return false;
  }
  let usada = true;
  // El teclado numérico de la derecha vale aunque el Bloq Num esté apagado
  // (ahí manda "flechas": se mira qué tecla es, no qué escribe)
  const num = /^[0-9]$/.test(e.key) ? e.key : ((/^Numpad([0-9])$/.exec(e.code || '') || [])[1] || '');
  if (num) c.num(num);
  else if (e.key === 'Backspace') c.atras();
  else if (e.key === 'Delete') c.borrar();
  else if (e.key === 'Escape') c.cerrar();
  else usada = false;
  if (usada) {
    // Que el número no caiga además en el buscador que estaba con el cursor
    e.preventDefault();
    if (e.stopPropagation) e.stopPropagation();
    try { const a = document.activeElement; if (a && a !== document.body && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) a.blur(); } catch {}
  }
  return usada;
}
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('keydown', dlTecla, true);
}

// ── 🙂 Face ID ─────────────────────────────────────────────
function _dlUid() {
  try { const u = firebase.auth().currentUser; return (u && u.uid) || ''; } catch { return ''; }
}
function dlCfg() {
  try {
    const c = JSON.parse(localStorage.getItem(DL_LS) || 'null');
    return c && c.id && c.uid && c.uid === _dlUid() ? c : null;
  } catch { return null; }
}
async function dlDisponible() {
  try {
    return !!(typeof window !== 'undefined' && window.PublicKeyCredential && navigator.credentials
      && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
  } catch { return false; }
}
// En la compu se usa el teclado: Face ID / huella se ofrece en el celu
function _dlEsCelu() {
  try { return !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches); } catch { return false; }
}
const _dlB64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const _dlDeB64 = s => Uint8Array.from(atob(s), ch => ch.charCodeAt(0));
function _dlNombre() {
  const ua = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
  return /iPhone|iPad|Mac/i.test(ua) ? 'Face ID' : 'la huella';
}

// Pide la cara. Hay que llamarla DENTRO del toque (sin esperar nada antes):
// si no, el iPhone no muestra el Face ID. onOk corre si dio bien.
let _dlPidiendo = false;
function dlIntentar(onOk) {
  const cfg = dlCfg();
  if (!cfg || _dlPidiendo || !navigator.credentials) return false;
  _dlPidiendo = true;
  const desafio = new Uint8Array(32); crypto.getRandomValues(desafio);
  navigator.credentials.get({ publicKey: {
    challenge: desafio, allowCredentials: [{ type: 'public-key', id: _dlDeB64(cfg.id) }],
    userVerification: 'required', timeout: 60000,
  } }).then(r => {
    _dlPidiendo = false;
    if (r) onOk();
  }).catch(e => {
    _dlPidiendo = false;
    // Cancelado o la cara no dio: queda el PIN (no hace falta avisar)
    console.warn('[dueño] Face ID:', e && e.name);
  });
  return true;
}

// Al abrir un cartel: si este celu tiene la llave, pide la cara enseguida y
// deja un botón para volver a probar. modalId: el cartel; onOk: entrar.
function dlAlAbrir(modalId, onOk) {
  const modal = typeof document !== 'undefined' && document.getElementById(modalId);
  if (!modal) return;
  let box = modal.querySelector('.dl-face');
  const cfg = dlCfg();
  if (!cfg) { if (box) box.remove(); return; }
  if (!box) {
    box = document.createElement('div');
    box.className = 'dl-face';
    const grid = modal.querySelector('.pin-grid');
    if (grid && grid.parentNode) grid.parentNode.insertBefore(box, grid); else modal.appendChild(box);
  }
  box.innerHTML = `<button type="button" class="dl-face-btn">🙂 Entrar con ${_dlNombre()}</button>
    <button type="button" class="dl-face-sacar">Sacar ${_dlNombre()} de este celu</button>`;
  box.querySelector('.dl-face-btn').onclick = () => dlIntentar(onOk);
  box.querySelector('.dl-face-sacar').onclick = () => {
    if (!confirm(`¿Sacar ${_dlNombre()} del modo dueño en este celu? Vas a entrar con el PIN.`)) return;
    try { localStorage.removeItem(DL_LS); } catch {}
    box.remove();
  };
  _dlEstilos();
  dlIntentar(onOk);
}

// Después de un PIN bien puesto en el celu: "¿Activar Face ID?". Es un
// cartelito con botón porque crear la llave también tiene que ser en un toque.
async function dlOfrecer() {
  if (dlCfg() || !_dlEsCelu() || !_dlUid()) return;
  try { if (localStorage.getItem(DL_NO)) return; } catch { return; }
  if (!(await dlDisponible())) return;
  _dlEstilos();
  document.getElementById('dl-oferta')?.remove();
  const el = document.createElement('div');
  el.id = 'dl-oferta';
  el.innerHTML = `<div class="dl-of-in">
      <b>🙂 ¿Entrar con ${_dlNombre()} la próxima vez?</b>
      <small>En este celu, en vez del PIN de dueño.</small>
      <div class="dl-of-btns">
        <button type="button" class="dl-of-si">Activar</button>
        <button type="button" class="dl-of-no">Ahora no</button>
      </div>
      <button type="button" class="dl-of-nunca">No preguntar más en este celu</button>
    </div>`;
  document.body.appendChild(el);
  el.querySelector('.dl-of-si').onclick = () => { el.remove(); dlActivar(); };
  el.querySelector('.dl-of-no').onclick = () => el.remove();
  el.querySelector('.dl-of-nunca').onclick = () => { try { localStorage.setItem(DL_NO, '1'); } catch {} el.remove(); };
}

// Crea la llave de este celu (llamar dentro de un toque)
function dlActivar() {
  const uidCuenta = _dlUid();
  if (!uidCuenta) return Promise.resolve(false);
  const desafio = new Uint8Array(32); crypto.getRandomValues(desafio);
  const uid = new Uint8Array(16); crypto.getRandomValues(uid);
  return navigator.credentials.create({ publicKey: {
    challenge: desafio, rp: { name: 'TechPoint · modo dueño' },
    user: { id: uid, name: 'dueno', displayName: 'Modo dueño TechPoint' },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
    timeout: 60000,
  } }).then(cred => {
    if (!cred) return false;
    localStorage.setItem(DL_LS, JSON.stringify({ id: _dlB64(cred.rawId), uid: uidCuenta }));
    if (typeof toast === 'function') toast(`🙂 Listo: la próxima vez entrás con ${_dlNombre()}`, 'success');
    return true;
  }).catch(e => {
    console.warn('[dueño] activar Face ID:', e && e.name);
    if (e && e.name !== 'NotAllowedError' && typeof toast === 'function') toast(`No se pudo activar ${_dlNombre()} en este celu`, 'error');
    return false;
  });
}

function _dlEstilos() {
  if (typeof document === 'undefined' || document.getElementById('dl-css')) return;
  const s = document.createElement('style');
  s.id = 'dl-css';
  s.textContent = `
  .dl-face{display:flex;flex-direction:column;align-items:center;gap:4px;margin:6px auto 10px}
  .dl-face-btn{width:100%;max-width:240px;padding:12px;border-radius:12px;border:0;background:var(--accent,#3b82f6);color:#fff;font:inherit;font-size:15px;font-weight:800;cursor:pointer}
  .dl-face-sacar{border:0;background:none;color:var(--text3,#888);font:inherit;font-size:12px;text-decoration:underline;cursor:pointer;padding:2px}
  #dl-oferta{position:fixed;left:0;right:0;bottom:0;z-index:10050;display:flex;justify-content:center;padding:12px 12px calc(12px + env(safe-area-inset-bottom))}
  #dl-oferta .dl-of-in{width:100%;max-width:420px;background:var(--bg,#fff);color:var(--text,#111);border:1px solid var(--border,rgba(128,128,128,.3));border-radius:16px;box-shadow:0 10px 30px rgba(0,0,0,.25);padding:14px 16px;display:flex;flex-direction:column;gap:6px}
  #dl-oferta small{color:var(--text3,#777);font-size:13px}
  #dl-oferta .dl-of-btns{display:flex;gap:8px;margin-top:4px}
  #dl-oferta .dl-of-btns button{flex:1;padding:11px;border-radius:12px;font:inherit;font-weight:800;cursor:pointer;border:1px solid var(--border,rgba(128,128,128,.3));background:none;color:inherit}
  #dl-oferta .dl-of-si{background:var(--accent,#3b82f6)!important;border-color:var(--accent,#3b82f6)!important;color:#fff!important}
  #dl-oferta .dl-of-nunca{border:0;background:none;color:var(--text3,#777);font:inherit;font-size:12.5px;text-decoration:underline;cursor:pointer;align-self:center}
  `;
  document.head.appendChild(s);
}
