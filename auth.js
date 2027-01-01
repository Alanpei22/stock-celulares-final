// ══════════════════════════════════════════
//  auth.js — TechPoint (SCF)
//  Firebase Auth helpers — app single-tenant.
//  Cargar DESPUÉS de firebase-auth-compat.js y firebase-config.js.
// ══════════════════════════════════════════
'use strict';

let _auth = null;
function _a() { return _auth || (_auth = _fbAuth()); }

// ── Estado actual ─────────────────────────────────────────
function currentUser() {
  try { return _a().currentUser; } catch { return null; }
}

// ── onAuthStateChanged con Promise ───────────────────────
// Resuelve una única vez cuando Firebase decide si hay sesión.
function waitForAuth() {
  return new Promise(resolve => {
    const unsub = _a().onAuthStateChanged(user => {
      unsub();
      resolve(user || null);
    });
  });
}

// ── Login ─────────────────────────────────────────────────
// Los empleados entran con un usuario corto ("nacho"): por adentro es
// nacho@techpoint.local (lo crea el dueño en 👥 Empleados, api/usuarios.js).
const TP_DOMINIO_EMPLEADOS = 'techpoint.local';
function tpMailDeUsuario(usuario) {
  const u = String(usuario || '').trim().toLowerCase();
  return !u || u.includes('@') ? u : `${u}@${TP_DOMINIO_EMPLEADOS}`;
}

async function signIn(email, password) {
  if (!email || !password) throw new Error('Usuario y contraseña requeridos');
  const cred = await _a().signInWithEmailAndPassword(
    tpMailDeUsuario(email),
    String(password)
  );
  return cred.user;
}

// ── Logout ────────────────────────────────────────────────
async function signOut() {
  // Cancelar todos los listeners Firestore activos antes de cerrar sesión
  try { if (typeof window._appCleanup       === 'function') window._appCleanup();       } catch {}
  try { if (typeof window._repairsCleanup   === 'function') window._repairsCleanup();   } catch {}
  try { if (typeof window._repuestosCleanup === 'function') window._repuestosCleanup(); } catch {}
  try { if (typeof window._cajaCleanup      === 'function') window._cajaCleanup();      } catch {}
  try { if (typeof window._pedidosCleanup   === 'function') window._pedidosCleanup();   } catch {}
  try { if (typeof window._placasCleanup    === 'function') window._placasCleanup();    } catch {}
  try { if (typeof window._avisosCleanup    === 'function') window._avisosCleanup();    } catch {}
  try { if (typeof window._chequeoCleanup   === 'function') window._chequeoCleanup();   } catch {}
  try { if (typeof window._paginaCleanup    === 'function') window._paginaCleanup();    } catch {}

  try { await _a().signOut(); } catch(e) { console.warn('[auth] signOut:', e); }
  try {
    localStorage.removeItem('cel_auth');
    localStorage.removeItem('caja_auth');
  } catch {}
}

// ── Reset password ────────────────────────────────────────
async function sendPasswordReset(email) {
  if (!email) throw new Error('Email requerido');
  await _a().sendPasswordResetEmail(String(email).trim().toLowerCase());
}

// La dirección con la que se abrió la página, ANTES de que app.js / caja.js
// le saquen el ?action= (lo borran de la barra apenas arrancan). Sirve para
// que un acceso directo (atajo-*.html) que cae en el login vuelva a donde iba:
// en iPhone cada ícono tiene su propia sesión y la primera vez pide entrar.
const _TP_URL_INICIAL = (typeof location !== 'undefined')
  ? ((location.pathname.split('/').pop() || 'index.html') + location.search) : '';

// ── Guard: redirige a login si no está autenticado ───────
// Uso al arrancar cada página:
//   requireAuth().then(u => { if (u) showApp(); });
async function requireAuth(loginUrl = 'login.html') {
  const user = await waitForAuth();
  if (!user) {
    if (loginUrl === 'login.html' && /[?&]action=/.test(_TP_URL_INICIAL)) {
      loginUrl = 'login.html?next=' + encodeURIComponent(_TP_URL_INICIAL);
    }
    location.replace(loginUrl);
    return null;
  }
  return user;
}
