// ══════════════════════════════════════════════════════════════
//  owner-mode.js — 🔒 Modo dueño (PIN de config/owner)
// ══════════════════════════════════════════════════════════════
//  Antes vivía adentro de app.js. Se pasó acá (16/12) para que Plan canje
//  (canje.html) use EL MISMO PIN y el mismo bloqueo a los 15 minutos sin
//  copiar el código: una copia se arregla en un lado y en el otro no.
//  Lo cargan index.html (antes de app.js) y canje.html. Necesita en la
//  página: utils.js (toast, verifyOwnerPin), el cartel #owner-pin-modal y
//  la variable global `db`.
//
//  Cada vez que se entra o se sale del modo dueño avisa con el evento
//  'modo-dueno' (detail: true/false), para que una pantalla que muestra
//  costos los pinte o los saque sin esperar otro toque.
// ══════════════════════════════════════════════════════════════
'use strict';

function _ownerAvisar(on) {
  try { if (typeof window !== 'undefined' && window.dispatchEvent && typeof CustomEvent === 'function') window.dispatchEvent(new CustomEvent('modo-dueno', { detail: on })); } catch {}
}

let OWNER_MODE = false;
let _ownerPinBuf = '';
let _ownerLockTimer = null;
let _ownerPinCallback = null; // función a ejecutar tras PIN correcto

// Verificar PIN sin entrar a modo dueño — para acciones puntuales
function requireOwnerPin(onSuccess, mensaje) {
  if (typeof tpFrenarEmpleado === 'function' && tpFrenarEmpleado('El modo dueño')) return;
  _ownerPinCallback = onSuccess;
  _ownerPinBuf = '';
  _updateOwnerDots();
  const err = document.getElementById('owner-pin-error');
  if (err) err.textContent = '';
  // Si falta un pedazo del cartel, igual se abre: antes un null acá cortaba
  // todo en silencio y "Próximo N° de orden" o el backup no hacían nada.
  const sub = document.getElementById('owner-pin-sub');
  if (sub) {
    sub.textContent = mensaje || 'Ingresá el PIN de dueño para continuar';
    sub.style.color = '#f59e0b';
  }
  document.getElementById('owner-pin-overlay').classList.remove('hidden');
  document.getElementById('owner-pin-modal').classList.remove('hidden');
  // 🙂 Face ID en el celu (dueno-llave.js)
  if (typeof dlAlAbrir === 'function') dlAlAbrir('owner-pin-modal', _ownerPinOk);
}

function toggleOwnerLock() {
  if (OWNER_MODE) { lockOwnerMode(); return; }
  if (typeof tpFrenarEmpleado === 'function' && tpFrenarEmpleado('El modo dueño')) return;
  openOwnerPinModal();
}

async function openOwnerPinModal() {
  if (typeof tpFrenarEmpleado === 'function' && tpFrenarEmpleado('El modo dueño')) return;
  _ownerPinBuf = '';
  _updateOwnerDots();
  document.getElementById('owner-pin-error').textContent = '';
  // El cartel se muestra YA y el texto se ajusta después: antes se mostraba
  // al volver de la base, y si Face ID entraba antes, el cartel reaparecía.
  document.getElementById('owner-pin-overlay').classList.remove('hidden');
  document.getElementById('owner-pin-modal').classList.remove('hidden');
  // 🙂 Face ID: va ANTES de esperar a la base, todavía dentro del toque
  // (si no, el iPhone no muestra la cara). Ver dueno-llave.js.
  if (typeof dlAlAbrir === 'function') dlAlAbrir('owner-pin-modal', _ownerPinOk);
  // Detectar si es primer uso para mostrar mensaje apropiado
  try {
    const doc = await db.collection('config').doc('owner').get();
    const sub = document.getElementById('owner-pin-sub');
    if (!doc.exists || !doc.data().pin) {
      sub.textContent = 'Primera vez: elegí tu PIN de 4 dígitos';
      sub.style.color = '#f59e0b';
    } else {
      sub.textContent = 'Ingresá tu PIN de dueño';
      sub.style.color = '';
    }
  } catch {}
}

function closeOwnerPinModal() {
  document.getElementById('owner-pin-overlay').classList.add('hidden');
  document.getElementById('owner-pin-modal').classList.add('hidden');
  _ownerPinBuf = '';
  _ownerPinCallback = null;
  hidePinResetConfirm('owner');
}

function addOwnerPin(d) {
  if (_ownerPinBuf.length >= 4) return;
  _ownerPinBuf += d;
  _updateOwnerDots();
  if (_ownerPinBuf.length === 4) setTimeout(submitOwnerPin, 200);
}

function backOwnerPin() {
  _ownerPinBuf = _ownerPinBuf.slice(0, -1);
  _updateOwnerDots();
}

function clearOwnerPin() {
  _ownerPinBuf = '';
  _updateOwnerDots();
}

function showPinResetConfirm(ctx) {
  const el = document.getElementById(ctx + '-pin-reset-confirm');
  if (el) el.classList.remove('hidden');
}
function hidePinResetConfirm(ctx) {
  const el = document.getElementById(ctx + '-pin-reset-confirm');
  if (el) el.classList.add('hidden');
}
async function doResetOwnerPin(ctx) {
  try {
    await db.collection('config').doc('owner').delete();
    hidePinResetConfirm(ctx);
    closeOwnerPinModal();
    toast('PIN reseteado. El próximo PIN que ingreses quedará guardado.', 'success');
  } catch(e) {
    toast('Error al resetear PIN', 'error');
  }
}

function _updateOwnerDots() {
  document.querySelectorAll('#owner-pin-dots span').forEach((d, i) => {
    d.classList.toggle('filled', i < _ownerPinBuf.length);
  });
}

async function submitOwnerPin() {
  const pin = _ownerPinBuf;
  try {
    // SEGURIDAD: verificación con hash (SHA-256) + migración de PIN legacy
    const result = await verifyOwnerPin(db, pin);
    if (result.created) {
      closeOwnerPinModal();
      unlockOwnerMode();
      toast('🔑 PIN de dueño configurado', 'success');
      if (typeof dlOfrecer === 'function') dlOfrecer();
      return;
    }
    if (result.ok) {
      _ownerPinOk();
      // En el celu: "¿Entrar con Face ID la próxima vez?"
      if (typeof dlOfrecer === 'function') dlOfrecer();
    } else {
      document.getElementById('owner-pin-error').textContent = 'PIN incorrecto';
      _ownerPinBuf = '';
      _updateOwnerDots();
    }
  } catch(e) {
    console.error('submitOwnerPin:', e);
    document.getElementById('owner-pin-error').textContent = 'Error de conexión';
    _ownerPinBuf = '';
    _updateOwnerDots();
  }
}

// PIN (o Face ID) correcto: la acción que lo pidió, o entrar al modo dueño.
// El callback se agarra ANTES de cerrar: closeOwnerPinModal() lo borra (así
// cancelar con ✕ no deja nada pendiente), y cerrar primero hacía que el PIN
// correcto no hiciera nada ("Próximo N° de orden", backup…).
function _ownerPinOk() {
  const cb = _ownerPinCallback;
  _ownerPinCallback = null;
  closeOwnerPinModal();
  if (cb) cb();
  else unlockOwnerMode();
}

function unlockOwnerMode() {
  OWNER_MODE = true;
  document.body.classList.add('owner-mode');
  document.querySelectorAll('.owner-lock-btn').forEach(b => {
    const iconEl = b.querySelector('.lock-icon');
    if (iconEl) iconEl.textContent = '🔓'; else b.textContent = '🔓';
    b.title = 'Bloquear';
  });
  clearTimeout(_ownerLockTimer);
  _ownerLockTimer = setTimeout(lockOwnerMode, 15 * 60 * 1000);
  toast('🔓 Modo dueño activo', 'success');
  if (typeof tpRepintar === 'function' && typeof tpMostrador === 'function' && tpMostrador()) tpRepintar();
  _ownerAvisar(true);
}

// El modo dueño se bloquea a los 15 minutos SIN USO, no a los 15 minutos de
// poner el PIN. Antes se cortaba aunque lo estuvieras usando: cargando costos
// en lista se venció a la mitad y no dejaba guardar (se perdieron 21 costos).
// Cualquier toque o tecla vuelve a contar los 15 minutos; una pantalla que
// queda sola en el mostrador se sigue bloqueando igual.
// (Se re-arma como mucho cada 30 segundos: no hace falta en cada tecla.)
let _ownerUltimoUso = 0;
function _ownerRenovarPorUso() {
  if (!OWNER_MODE) return;
  const ahora = Date.now();
  if (ahora - _ownerUltimoUso < 30 * 1000) return;
  _ownerUltimoUso = ahora;
  clearTimeout(_ownerLockTimer);
  _ownerLockTimer = setTimeout(lockOwnerMode, 15 * 60 * 1000);
}
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  ['pointerdown', 'keydown', 'input'].forEach(ev =>
    document.addEventListener(ev, _ownerRenovarPorUso, { capture: true, passive: true }));
}

function lockOwnerMode() {
  const estaba = OWNER_MODE;
  OWNER_MODE = false;
  document.body.classList.remove('owner-mode');
  clearTimeout(_ownerLockTimer);
  // aplicarRol llama a esto: solo se repinta si de verdad se estaba en modo dueño
  if (estaba && typeof tpRepintar === 'function' && typeof tpMostrador === 'function' && tpMostrador()) setTimeout(tpRepintar, 0);
  document.querySelectorAll('.owner-lock-btn').forEach(b => {
    const iconEl = b.querySelector('.lock-icon');
    if (iconEl) iconEl.textContent = '🔒'; else b.textContent = '🔒';
    b.title = 'Modo dueño';
  });
  toast('🔒 Vista bloqueada', 'info');
  if (estaba) _ownerAvisar(false);
}
