// ── Configuración ─────────────────────────────────────────
const AUTH_KEY = 'cel_auth';
const STOCK_KEY = 'cel_stock';
const SELLERS_KEY = 'cel_sellers';
const PAYMENTS_KEY = 'cel_payments';
const BIZ_KEY = 'cel_biz';
const AUTH_DAYS = 30;

const DEFAULT_SELLERS = ['Vendedor 1', 'Vendedor 2'];
// 'MercadoPago' junto, igual que los botones de la caja y del cobro de
// reparacion. Antes acá decía 'Mercado Pago' (separado) y una venta de equipo
// quedaba guardada distinto que todo lo demás: el cierre mostraba dos métodos
// donde hay uno solo.
const DEFAULT_PAYMENTS = ['Efectivo', 'Transferencia', 'Tarjeta débito', 'Tarjeta crédito', 'MercadoPago'];
const PRICES_KEY = 'cel_prices';
// El recargo que cobra el local por 3 cuotas es 26%. Estaba en 15 (un valor
// de cuando se escribio esto) y una compu nueva arrancaba mostrando cuotas
// mas baratas de lo que se cobran. Lo guardado en Firestore manda sobre esto.
const DEFAULT_PRICES = { transfer: 0, c3: 26, c6: 25 };

// ── WA Templates ─────────────────────────────────────────
const WA_TEMPLATES_KEY = 'cel_wa_templates';
// Mensajes rápidos de la tarjeta y del stock. Los mensajes por FASE
// (los del tablero) viven en tp-fases.js y se editan desde la ficha de la
// reparación: se guardan acá mismo con la clave `fase_<fase>`.
const WA_TPL_DEFAULTS = {
  repair_reparando:   'Hola {nombre}! 👋\nTe escribo por tu *{equipo}* (orden N°{nOrden}). Lo tenemos en el banco de trabajo 🔧\nApenas esté listo te aviso por acá.',
  repair_listo:       'Hola {nombre}! 👋\nTu *{equipo}* (orden N°{nOrden}) ya está *listo para retirar* ✅\nAcordate de traer el comprobante. ¡Te esperamos!',
  repair_default:     'Hola {nombre}! 👋\nTe escribo de parte del taller por tu *{equipo}* (orden N°{nOrden}).',
  repair_presupuesto: 'Hola {nombre}! 👋\nTe paso el presupuesto de tu *{equipo}* (orden N°{nOrden}):\n\n🔧 Trabajo: {arreglo}\n💰 Presupuesto: *${monto}*\n\n¿Querés que lo hagamos? Cualquier consulta, avisame 😊',
  // Encabezado y pie de la lista de equipos para WhatsApp (stock-extras.js)
  lista_header:       '📱 *EQUIPOS DISPONIBLES* — {NEGOCIO}\n_Actualizado {FECHA}_',
  lista_footer:       '📍 {DIRECCION}\n🕐 {HORARIO}\n_Consultanos por otros modelos_ 👋',
  stock:              '📱 *{marca} {modelo}*\n{specs}\n✅ Estado: {estado}\n💰 Precio: {precio}\n\n_Consultá disponibilidad_ 👋'
};
let WA_TEMPLATES = {};
// ── Firebase — ver firebase-config.js ────────────────────
let db = null;
let _autoBackupDone = false;
let _stockListener  = null; // unsubscribe del listener de stock
let _stockLoaded    = false; // true tras el primer snapshot

// Expone cleanup para que auth.js pueda cancelar todos los listeners en logout
window._appCleanup = function() {
  if (_stockListener) { _stockListener(); _stockListener = null; }
  _stockLoaded = false;
  STOCK = [];
};

const _STOCK_CACHE_KEY = 'stockCache';

// Guarda el stock en localStorage para pintarlo al instante en la próxima apertura
function _cacheStock() {
  try { localStorage.setItem(_STOCK_CACHE_KEY, JSON.stringify(STOCK)); }
  catch { /* quota / modo privado: seguimos sin cache */ }
}

// Pinta la lista de equipos desde el cache local ANTES de que llegue Firestore
function _hydrateStockFromCache() {
  if (STOCK.length) return;
  try {
    const cached = localStorage.getItem(_STOCK_CACHE_KEY);
    if (!cached) return;
    const parsed = JSON.parse(cached);
    if (Array.isArray(parsed) && parsed.length) {
      STOCK = parsed;
      STOCK.sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
      if (typeof render === 'function') render();
    }
  } catch { /* cache corrupto: se ignora */ }
}

// ══════════════════════════════════════════════════════════════
//  CUPO: el stock se lee en DOS partes
//  ─────────────────────────────────────────────────────────────
//  Antes la app se enganchaba a la colección `stock` ENTERA en cada apertura:
//  cada celular vendido hace dos años se volvía a leer (y a cobrar) cada vez,
//  en cada aparato. Era la lectura más cara de la app y la que agotaba el cupo
//  diario.
//
//  Ahora:
//   · Lo que está EN EL LOCAL (no vendido) va en vivo: es lo que se usa todo
//     el día y son pocos equipos.
//   · Lo VENDIDO se trae solo cuando hace falta (filtro "Vendidos"/"Todos",
//     estadísticas, exportar, backup) y queda guardado unas horas.
// ══════════════════════════════════════════════════════════════
let _stockVendidos = [];            // los vendidos, cuando se pidieron
let _vendidosCargados = false;
let _vendidosCargando = null;
const _VEND_KEY = 'stockVendidosCache';
const _VEND_TTL_MS = 6 * 60 * 60 * 1000;

function _stockPintar() {
  STOCK = [..._stockEnLocal, ..._stockVendidos];
  STOCK.sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
  _cacheStock();
  render();
  if (typeof _refreshDashIfVisible === 'function') _refreshDashIfVisible();
}

// ¿Están los vendidos a mano? Lo usan la lista y las estadísticas para saber
// si tienen que pedirlos.
function vendidosListos() { return _vendidosCargados; }

async function cargarVendidos(forzar) {
  if (_vendidosCargados && !forzar) return _stockVendidos;
  if (_vendidosCargando) return _vendidosCargando;

  if (!forzar) {
    try {
      const guardado = JSON.parse(localStorage.getItem(_VEND_KEY) || 'null');
      if (guardado && Array.isArray(guardado.lista) && Date.now() - guardado.t < _VEND_TTL_MS) {
        _stockVendidos = guardado.lista;
        _vendidosCargados = true;
        _stockPintar();
        return _stockVendidos;
      }
    } catch {}
  }

  _vendidosCargando = (async () => {
    try {
      const snap = await db.collection('stock').where('vendido', '==', true).get();
      if (typeof cupoContar === 'function') cupoContar('stock (vendidos)', snap.size);
      _stockVendidos = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      _vendidosCargados = true;
      try {
        // Sin fotos: no entran en localStorage
        const liviano = _stockVendidos.map(({ fotos, foto, ...x }) => x);
        localStorage.setItem(_VEND_KEY, JSON.stringify({ t: Date.now(), lista: liviano }));
      } catch {}
      _stockPintar();
    } catch (e) {
      console.error('vendidos:', e);
      toast(e?.code === 'resource-exhausted'
        ? 'Cupo de Firebase agotado: los vendidos se ven después de las 4 AM'
        : 'No se pudieron traer los equipos vendidos', 'error');
    } finally {
      _vendidosCargando = null;
    }
    return _stockVendidos;
  })();
  return _vendidosCargando;
}

let _stockEnLocal = [];

function listenStock() {
  // Cancelar listener previo (evita duplicados en re-login)
  if (_stockListener) { _stockListener(); _stockListener = null; }

  let _primerStock = true;
  _stockListener = db.collection('stock').where('vendido', '==', false).onSnapshot(snapshot => {
    if (typeof cupoSnap === 'function') cupoSnap('stock (en el local)', snapshot, _primerStock);
    _primerStock = false;
    _stockLoaded = true;
    _stockEnLocal = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    // Un equipo que se acaba de vender sale de esta consulta: si estaba en la
    // lista de vendidos cargada, se actualiza; si no, aparece al recargarlos.
    _stockVendidos = _stockVendidos.filter(v => !_stockEnLocal.some(p => p.id === v.id));
    _stockPintar();
    // Backup automático una vez por sesión, 3s después de cargar datos
    if (!_autoBackupDone) { _autoBackupDone = true; setTimeout(autoBackup, 3000); }
  }, err => {
    console.error('Firestore:', err);
    toast('Error de conexion', 'error');
  });
}

// ── Modo Oscuro ────────────────────────────────────────────

// ── Backup Automático ──────────────────────────────────────
async function autoBackup() {
  // El backup es del dueño: leer los vendidos y escribir la copia son cosas que
  // las reglas le niegan a una cuenta de empleado. Además evita que el celular
  // del empleado se coma las lecturas del cupo para nada.
  if (typeof tpEsEmpleado === 'function' && tpEsEmpleado()) return;
  const today = new Date().toISOString().slice(0, 10);
  if (localStorage.getItem('lastAutoBackup') === today) return;
  try {
    // El backup tiene que llevar TODO, no solo lo que está en el local: si no,
    // la copia del día se guardaría sin los equipos vendidos.
    if (!vendidosListos()) await cargarVendidos();
    if (!vendidosListos()) return;   // no se pudieron traer: mejor no guardar media copia
    // BUG-FIX: backup completo (snapshot puro del documento)
    const backupData = {
      fecha: new Date().toISOString(),
      stock_count: STOCK.length,
      stock: STOCK.map(p => ({ ...p })),
    };
    // Las reglas de Firestore hacen los backups INMUTABLES (allow update: if
    // false): un backup no se pisa. Y el guardia de arriba es localStorage,
    // que es por dispositivo -- el segundo aparato que abra la app el mismo
    // dia intentaria .set() sobre un doc que ya existe, o sea un update, y se
    // comeria un permission-denied todos los dias.
    // Una lectura por dispositivo por dia: despreciable.
    const ref = db.collection('backups').doc(today);
    if ((await ref.get()).exists) {
      localStorage.setItem('lastAutoBackup', today);   // ya lo hizo otro aparato
      return;
    }
    await ref.set(backupData);
    localStorage.setItem('lastAutoBackup', today);
    toast('💾 Backup diario guardado', 'success');
  } catch(e) {
    console.warn('Auto-backup error:', e);
  }
}

// ── Modo Dueño ──────────────────────────────────────────────
// Ojo, son dos cosas distintas que se parecen:
//   · el ROL (roles.js) viene con la cuenta: un empleado nunca es dueño.
//   · el MODO DUEÑO es el PIN, para destapar costos y ganancias en TU
//     propio celular cuando hay un cliente al lado.
// `hide:` en los menús espera true cuando hay que esconder.
function _soloDueno() { return typeof tpEsEmpleado === 'function' && tpEsEmpleado(); }
// Permiso del empleado (👥 Empleados → 🔐). Sin roles.js, como antes: todo.
function _puede(p) { return typeof tpPuede !== 'function' || tpPuede(p); }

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
  document.getElementById('owner-pin-overlay').classList.remove('hidden');
  document.getElementById('owner-pin-modal').classList.remove('hidden');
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
      return;
    }
    if (result.ok) {
      // Se agarra ANTES de cerrar: closeOwnerPinModal() borra el callback (así
      // cancelar con ✕ no deja nada pendiente), y cerrar primero hacía que el
      // PIN correcto no hiciera nada ("Próximo N° de orden", backup…).
      const cb = _ownerPinCallback;
      _ownerPinCallback = null;
      closeOwnerPinModal();
      if (cb) {
        cb();
      } else {
        unlockOwnerMode();
      }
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
}

// ── Auth — Firebase ──────────────────────────────────────
function showApp() {
  document.getElementById('login-screen').style.display = 'none';
  document.getElementById('app').classList.remove('app-hidden');
  // Quién entró decide qué se ve. Antes de pintar nada. (roles.js)
  if (typeof aplicarRol === 'function') aplicarRol();
  // Habilita la sidebar de escritorio (en celu el CSS la mantiene oculta)
  document.body.classList.add('has-sidebar');
  const secActiva = document.querySelector('.main-section:not(.section-hidden)');
  if (secActiva && typeof _syncSidebar === 'function') {
    _syncSidebar(secActiva.id.replace('-section', ''));
  }
  initApp();
}

// ── Stock ─────────────────────────────────────────────────
let STOCK = [];
let SELLERS = [];
let PAYMENTS = [];
let BIZ_IMAGE = null;
let editingId = null;
let pendingSellId = null;
let appInited = false;
let currentTab = 'ventas';
let PRICES = {};
let dolarBlue = null;

// ── Datos del negocio (salen impresos en los comprobantes) ──
const BIZDATA_KEY = 'cel_bizdata';
let BIZ_DATA = { dir: 'J.J. de Urquiza 4741 — Local 22', tel: '11 7239-2511', extra: '' };

function loadBizData() {
  try {
    const d = JSON.parse(localStorage.getItem(BIZDATA_KEY) || 'null');
    if (d && typeof d === 'object') BIZ_DATA = { dir: d.dir || '', tel: d.tel || '', extra: d.extra || '' };
  } catch {}
}
function saveBizData() {
  localStorage.setItem(BIZDATA_KEY, JSON.stringify(BIZ_DATA));
  if (db) db.collection('config').doc('appSettings').set({ bizData: BIZ_DATA }, { merge: true }).catch(() => {});
}

// ── Config: localStorage (caché) + Firestore (persistencia) ──
function loadConfig() {
  // Carga instantánea desde localStorage (caché)
  try { SELLERS = JSON.parse(localStorage.getItem(SELLERS_KEY)); if (!Array.isArray(SELLERS) || !SELLERS.length) SELLERS = DEFAULT_SELLERS.slice(); } catch { SELLERS = DEFAULT_SELLERS.slice(); }
  try { PAYMENTS = JSON.parse(localStorage.getItem(PAYMENTS_KEY)); if (!Array.isArray(PAYMENTS) || !PAYMENTS.length) PAYMENTS = DEFAULT_PAYMENTS.slice(); } catch { PAYMENTS = DEFAULT_PAYMENTS.slice(); }
  BIZ_IMAGE = localStorage.getItem(BIZ_KEY) || null;
  loadBizData();
  loadPrices();
  // Luego sincroniza desde Firestore (fuente de verdad)
  syncConfigFromFirestore();
}

async function syncConfigFromFirestore() {
  try {
    const doc = await db.collection('config').doc('appSettings').get();
    if (!doc.exists) return;
    const d = doc.data();
    let changed = false;
    if (Array.isArray(d.sellers) && d.sellers.length)   { SELLERS = d.sellers;   localStorage.setItem(SELLERS_KEY,  JSON.stringify(SELLERS));  changed = true; }
    if (Array.isArray(d.payments) && d.payments.length) { PAYMENTS = d.payments; localStorage.setItem(PAYMENTS_KEY, JSON.stringify(PAYMENTS)); changed = true; }
    if (d.prices && typeof d.prices === 'object')        { PRICES = d.prices;     localStorage.setItem(PRICES_KEY,   JSON.stringify(PRICES));   changed = true; }
    if (d.bizImage)  { BIZ_IMAGE = d.bizImage; localStorage.setItem(BIZ_KEY, d.bizImage); applyBizImage(); changed = true; }
    if (d.bizData && typeof d.bizData === 'object') {
      BIZ_DATA = { dir: d.bizData.dir || '', tel: d.bizData.tel || '', extra: d.bizData.extra || '' };
      localStorage.setItem(BIZDATA_KEY, JSON.stringify(BIZ_DATA));
      if (typeof _fillBizDataForm === 'function') _fillBizDataForm();
    }
    // Horario nuevo (08/12/2026) en el {HORARIO} de los WhatsApp: una sola vez
    // (bizHorarioV) y solo el dueño, que es quien puede escribir la config.
    if (typeof tpHorarioEnExtra === 'function' && !(Number(d.bizHorarioV) >= TP_HORARIO_V)
        && typeof tpEsDueno === 'function' && tpEsDueno()) {
      const nuevo = tpHorarioEnExtra(BIZ_DATA.extra);
      if (nuevo != null && nuevo !== BIZ_DATA.extra) {
        BIZ_DATA = Object.assign({}, BIZ_DATA, { extra: nuevo });
        saveBizData();
        if (typeof _fillBizDataForm === 'function') _fillBizDataForm();
      }
      db.collection('config').doc('appSettings').set({ bizHorarioV: TP_HORARIO_V }, { merge: true }).catch(() => {});
    }
    // Los ajustes de los carteles (garantias y color) viajan con el resto:
    // se cargan en el mostrador y el celular los ve igual.
    if (d.carteles && typeof cartCfgDesdeFirestore === 'function') cartCfgDesdeFirestore(d.carteles);
    if (d.dolarManual > 0) { localStorage.setItem('dolarManual', d.dolarManual); dolarBlue = d.dolarManual; changed = true; }
    if (changed) render();
  } catch {}
}

function saveSellers() {
  localStorage.setItem(SELLERS_KEY, JSON.stringify(SELLERS));
  db.collection('config').doc('appSettings').set({ sellers: SELLERS }, { merge: true }).catch(() => {});
}
function savePayments() {
  localStorage.setItem(PAYMENTS_KEY, JSON.stringify(PAYMENTS));
  db.collection('config').doc('appSettings').set({ payments: PAYMENTS }, { merge: true }).catch(() => {});
}
function loadPrices() {
  try { PRICES = JSON.parse(localStorage.getItem(PRICES_KEY)); if (!PRICES || typeof PRICES !== 'object') PRICES = {...DEFAULT_PRICES}; } catch { PRICES = {...DEFAULT_PRICES}; }
}
function savePrices() {
  localStorage.setItem(PRICES_KEY, JSON.stringify(PRICES));
  db.collection('config').doc('appSettings').set({ prices: PRICES }, { merge: true }).catch(() => {});
}
async function fetchDolarBlue() {
  // Si hay override manual guardado, usarlo
  const manual = parseInt(localStorage.getItem('dolarManual')) || 0;
  if (manual > 0) {
    dolarBlue = manual;
    renderSettingsPrices();
    return;
  }
  try {
    const r = await fetch('https://dolarapi.com/v1/dolares/blue');
    const d = await r.json();
    dolarBlue = Math.round(d.venta || d.compra || 0) + 10;
  } catch(e) { dolarBlue = null; }
  renderSettingsPrices();
}

function saveDolarManual() {
  const val = parseInt(document.getElementById('dolar-blue-input').value) || 0;
  if (val <= 0) { toast('Ingresá un valor válido', 'error'); return; }
  localStorage.setItem('dolarManual', val);
  db.collection('config').doc('appSettings').set({ dolarManual: val }, { merge: true }).catch(() => {});
  dolarBlue = val;
  renderSettingsPrices();
  render();
  toast('💲 Cotización guardada: $' + val.toLocaleString('es-AR'), 'success');
}

function resetDolarManual() {
  localStorage.removeItem('dolarManual');
  db.collection('config').doc('appSettings').set({ dolarManual: 0 }, { merge: true }).catch(() => {});
  toast('Cotización: volviendo a API…', 'info');
  dolarBlue = null;
  fetchDolarBlue().then(() => render());
}
function saveBizImage() {
  if (BIZ_IMAGE) {
    localStorage.setItem(BIZ_KEY, BIZ_IMAGE);
    // Solo guardar en Firestore si la imagen no es demasiado grande (límite ~900KB)
    if (BIZ_IMAGE.length < 900000) {
      db.collection('config').doc('appSettings').set({ bizImage: BIZ_IMAGE }, { merge: true }).catch(() => {});
    }
  } else {
    localStorage.removeItem(BIZ_KEY);
    db.collection('config').doc('appSettings').set({ bizImage: '' }, { merge: true }).catch(() => {});
  }
}

// ── Init ──────────────────────────────────────────────────
function initApp() {
  // Una apertura = un ciclo de lecturas (contador en utils.js)
  if (typeof cupoApertura === 'function') cupoApertura();
  if (appInited) return;
  appInited = true;
  initDarkMode();
  db = _fbInit();
  // Campanita de novedades. CUPO: listener acotado a 60 docs, ver avisos.js.
  if (typeof initAvisos === 'function') initAvisos();
  window._DAKI_NAME = 'TechPoint';
  // Aviso en vivo en los campos de IMEI (alta de stock e ingreso de equipo).
  // Los modales ya están en el HTML aunque estén ocultos, así que alcanza con
  // engancharlos una vez.
  if (typeof imeiWatch === 'function') { imeiWatch('fi-imei'); imeiWatch('rep-fi-imei'); }
  if (typeof imeiBotonCam === 'function') { imeiBotonCam('fi-imei'); imeiBotonCam('rep-fi-imei'); }
  loadConfig();
  loadWaTemplates();
  // Chequeo de caja obligatorio: también traba acá, si no alcanzaba con
  // quedarse en Reparaciones para seguir trabajando sin contar la plata.
  if (typeof initChequeoCaja === 'function') initChequeoCaja();
  fetchDolarBlue();
  applyBizImage();
  setTimeout(logAccess, 800);

  document.getElementById('add-btn').addEventListener('click', () => openForm());
  document.getElementById('stats-btn').addEventListener('click', () => { closeHdrMenu(); openStats(); });
  document.getElementById('export-btn').addEventListener('click', () => { closeHdrMenu(); openExport(); });
  document.getElementById('settings-btn').addEventListener('click', () => { closeHdrMenu(); openSettings(); });
  document.getElementById('search').addEventListener('input', debounceRender);
  document.getElementById('f-marca').addEventListener('change', debounceRender);
  document.getElementById('f-estado').addEventListener('change', debounceRender);
  document.getElementById('f-vendido').addEventListener('change', debounceRender);
  document.getElementById('f-min').addEventListener('input', debounceRender);
  document.getElementById('f-max').addEventListener('input', debounceRender);
  document.getElementById('f-vendedor').addEventListener('change', debounceRender);

  document.getElementById('fi-marca').addEventListener('input', e => _updateBateriaVisibility(e.target.value));
  document.getElementById('form-close').addEventListener('click', closeForm);
  document.getElementById('form-cancel').addEventListener('click', closeForm);
  document.getElementById('form-save').addEventListener('click', savePhone);
  document.getElementById('form-modal').addEventListener('click', e => { if (_blockFormClose) return; if (e.target.id === 'form-modal') closeForm(); });

  document.getElementById('sell-close').addEventListener('click', closeSellModal);
  document.getElementById('sell-cancel').addEventListener('click', closeSellModal);
  document.getElementById('sell-confirm').addEventListener('click', confirmSell);
  document.getElementById('sell-modal').addEventListener('click', e => { if (e.target.id === 'sell-modal') closeSellModal(); });

  document.getElementById('detail-close').addEventListener('click', closeDetail);
  document.getElementById('detail-modal').addEventListener('click', e => { if (e.target.id === 'detail-modal') closeDetail(); });

  document.getElementById('stats-close').addEventListener('click', closeStats);
  document.getElementById('stats-modal').addEventListener('click', e => { if (e.target.id === 'stats-modal') closeStats(); });

  document.getElementById('export-close').addEventListener('click', closeExport);
  document.getElementById('export-modal').addEventListener('click', e => { if (e.target.id === 'export-modal') closeExport(); });
  document.getElementById('export-csv').addEventListener('click', exportCSV);
  document.getElementById('export-json').addEventListener('click', exportJSON);
  document.getElementById('import-json-btn').addEventListener('click', () => { document.getElementById('import-file').click(); });
  document.getElementById('import-file').addEventListener('change', importJSON);

  document.getElementById('settings-close').addEventListener('click', closeSettings);
  document.getElementById('settings-modal').addEventListener('click', e => { if (e.target.id === 'settings-modal') closeSettings(); });
  document.getElementById('biz-image-input').addEventListener('change', handleBizImage);

  // Cerrar modales de stock con ESC
  document.addEventListener('keydown', function _appEsc(e) {
    if (e.key !== 'Escape') return;
    const order = [
      { id: 'sell-modal',     fn: closeSellModal  },
      { id: 'stats-modal',    fn: closeStats       },
      { id: 'settings-modal', fn: closeSettings    },
      { id: 'export-modal',   fn: closeExport      },
      { id: 'detail-modal',   fn: closeDetail      },
    ];
    for (const { id, fn } of order) {
      const el = document.getElementById(id);
      if (el && !el.classList.contains('hidden')) { fn(); return; }
    }
  });

  initPWA();
  _hydrateStockFromCache(); // pinta los equipos al instante desde el cache local
  listenStock();
  initRepairs();
  initRepuestos();
  if (typeof initPedidos === 'function') initPedidos();

  // ── Notifications boot ──
  if (typeof loadNotifConfig === 'function') {
    loadNotifConfig().then(() => {
      // Banners en dashboard cuando esté visible
      _initBannersAutoRefresh();
      // Toast resumen de ayer (solo 1 vez por día)
      if (typeof _maybeShowResumenAyer === 'function') {
        setTimeout(_maybeShowResumenAyer, 1500);
      }
      // Cross-device listener para cobros/señas en otros dispositivos
      if (typeof startCrossDeviceListener === 'function') {
        setTimeout(startCrossDeviceListener, 2000);
      }
    });
  }
}

// ── Notification banners auto-refresh ──
function _initBannersAutoRefresh() {
  // Re-render cuando cambia de sección al dashboard
  const tryRender = () => {
    const dashSec = document.getElementById('dash-section');
    if (dashSec && !dashSec.classList.contains('section-hidden')) {
      if (typeof renderInAppBanners === 'function') renderInAppBanners('notif-banners', 'dashboard');
    }
  };
  tryRender();
  // Refresh cada 5 min
  setInterval(tryRender, 5 * 60 * 1000);
  // Refresh cuando vuelve visible
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') tryRender();
  });
}

// ══════════════════════════════════════════
//  BOTTOM SHEET — menú deslizante reutilizable
// ══════════════════════════════════════════

// ── Menús por sección (cada uno construye sus items) ─────
function toggleHdrMenu() {
  openSheet('Stock', [
    { icon: '🌙', label: 'Modo oscuro/claro', onClick: toggleDarkMode },
    { icon: '🔒', label: 'Modo dueño', hide: _soloDueno(), onClick: toggleOwnerLock },
    { divider: true },
    { icon: '☑️', label: 'Seleccionar varios', sub: 'Editar varios equipos a la vez', onClick: enterBatchMode },
    // Alan (25/11): "no me aparece lo del control". Estaba adentro de Datos y
    // en un cuadrito de la barra: ahora a un toque (control-equipos.js).
    { icon: '✅', label: 'Control de stock', sub: 'Checklist de los equipos, con filtros y escáner',
      onClick: () => (typeof ceAbrir === 'function') && ceAbrir() },
    // Página y estados juntos: el menú no pasa de diez renglones (tests/test-menus.js)
    sheetGrupo(toggleHdrMenu, 'Página de equipos', '🌐', 'Página de equipos', 'Publicar o sacar equipos, el link y los estados', [
      // Alan (23/11): todos los equipos con un interruptor (catalogo-stock.js)
      { icon: '🔀', label: 'Publicar o sacar equipos', sub: 'Todos los equipos en venta, con un interruptor cada uno',
        onClick: () => (typeof catPanelAbrir === 'function') && catPanelAbrir() },
      { icon: '🌐', label: 'Ver la página', sub: 'Y copiar el link para Instagram / WhatsApp',
        onClick: () => (typeof catAbrirPagina === 'function') && catAbrirPagina() },
      { icon: '📲', label: 'Estados de WhatsApp', sub: 'Una imagen por equipo publicado, lista para "Mi estado"',
        onClick: () => (typeof eeAbrir === 'function') && eeAbrir() },
      { icon: '📋', label: 'Lista de precios', sub: 'Una imagen con todo el stock, un renglón por equipo',
        onClick: () => (typeof lpAbrir === 'function') && lpAbrir() },
    ]),
    sheetGrupo(toggleHdrMenu, 'Etiquetas, carteles e impresión', '🏷️', 'Etiquetas, carteles e impresión', 'Carteles de vidriera, etiquetas e impresora', [
      { icon: '🪧', label: 'Carteles de exhibición', sub: 'Los de la vidriera: 8 por hoja A4',
        onClick: () => (typeof cartAbrir === 'function') && cartAbrir() },
      { icon: '🏷️', label: 'Etiqueta en blanco', sub: 'Escribís lo que quieras y sale: un cajón, una caja, lo que sea',
        onClick: () => (typeof etiquetaLibreAbrir === 'function') && etiquetaLibreAbrir() },
      { icon: '📐', label: 'Sentido de la etiqueta',
        sub: (typeof etqFormato === 'function' && typeof ETQ_FORMATO_NOMBRE === 'object') ? ETQ_FORMATO_NOMBRE[etqFormato()] : '',
        onClick: elegirFormatoEtiqueta },
      { icon: '🖨️', label: 'Impresión directa',
        sub: (typeof qzMenuSub === 'function') ? qzMenuSub() : '',
        onClick: () => (typeof configurarImpresoras === 'function') && configurarImpresoras() },
      // Qué se imprimió, por dónde y desde qué ventana (qz-print.js)
      { icon: '📋', label: 'Registro de impresiones', sub: 'Para ver por qué salió algo dos veces',
        onClick: () => (typeof qzRegistroVer === 'function') && qzRegistroVer() },
    ]),
    // Cuentas y horas del personal, juntos: el menú no pasa de diez renglones
    sheetGrupo(toggleHdrMenu, 'Empleados', '👥', 'Empleados', 'Cuentas, permisos y horas', [
      { icon: '👥', label: 'Cuentas y permisos', sub: 'Crear cuentas, cambiar contraseñas, desactivar', hide: _soloDueno(),
        onClick: () => (typeof abrirEmpleados === 'function') && abrirEmpleados() },
      { icon: '⏰', label: 'Horas del personal', sub: 'Entradas y salidas, horas por semana y mes', hide: _soloDueno(),
        onClick: () => (typeof abrirHoras === 'function') && abrirHoras() },
    ]),
    { icon: '⚙️', label: 'Configuración', hide: _soloDueno(), onClick: () => document.getElementById('settings-btn')?.click() },
    sheetGrupo(toggleHdrMenu, 'Datos', '💾', 'Estadísticas, costos y backup', 'Estadísticas, cargar costos, movimientos, exportar, backup', [
      // El menú ya está en diez renglones (tests/test-menus.js): va adentro.
      // Estadísticas vino acá para dejarle lugar arriba al Control de stock.
      { icon: '📒', label: 'Equipos vendidos', sub: 'Qué se vendió, a quién, con su IMEI y la garantía',
        onClick: () => (typeof vrAbrir === 'function') && vrAbrir() },
      { icon: '📊', label: 'Estadísticas', hide: !_puede('reporte'), onClick: () => document.getElementById('stats-btn')?.click() },
      { icon: '💵', label: 'Cargar costos', sub: 'Todos los equipos en una lista (modo dueño)', hide: _soloDueno(),
        onClick: () => (typeof abrirCostosLista === 'function') && abrirCostosLista('equipo') },
      { icon: '📜', label: 'Movimientos de stock', sub: 'Qué entró y salió: equipos, repuestos y accesorios',
        onClick: () => (typeof abrirMovStock === 'function') && abrirMovStock('equipo') },
      // Alan (23/11): "iPhone está escrito de varias maneras" (catalogo-stock.js)
      { icon: '🔤', label: 'Unificar marcas', sub: '"Iphone", "IPHONE" y "Apple" pasan a ser iPhone',
        onClick: () => (typeof stockUnificarMarcas === 'function') && stockUnificarMarcas() },
      { icon: '💾', label: 'Exportar stock', hide: _soloDueno(), onClick: () => document.getElementById('export-btn')?.click() },
      { icon: '🛟', label: 'Descargar backup', hide: _soloDueno(), onClick: downloadBackup },
    ]),
    { divider: true },
    { icon: '🚪', label: 'Cerrar sesión', danger: true, onClick: async () => { await signOut(); location.replace('login.html'); } },
  ]);
}
function closeHdrMenu() { closeSheet(); }

function toggleRepMenu() {
  openSheet('Reparaciones', [
    { icon: '🌙', label: 'Modo oscuro/claro', onClick: toggleDarkMode },
    { icon: '🔒', label: 'Modo dueño', hide: _soloDueno(), onClick: toggleOwnerLock },
    { divider: true },
    { icon: '🔬', label: 'Diagnóstico de placa', sub: 'Mediciones, pasos y base de conocimiento', onClick: () => location.href = 'placas.html' },
    { icon: '📊', label: 'Estadísticas', hide: !_puede('reporte'), onClick: () => document.getElementById('rep-stats-btn')?.click() },
    // 📲 Alan (24/11): los accesos directos estaban solo en el menú de Inicio,
    // que los empleados no ven (entran directo a Equipos / Reparaciones). Acá
    // los ven todos. Para no pasar de diez renglones (tests/test-menus.js),
    // "Personal técnico", que se usa poco, pasó adentro de Mantenimiento.
    { icon: '📲', label: 'Accesos directos en el celu', sub: 'Íconos para Caja, Nueva reparación, Equipo listo y Escanear venta',
      onClick: () => { location.href = 'atajos.html'; } },
    { icon: '📋', label: 'Actividad reciente', onClick: () => (typeof openActivityFeed === 'function') && openActivityFeed() },
    // Alan (10/11): cargar fácil los costos de las reparaciones, las de antes
    // y las que vengan (costos-lista.js). Solo el dueño, como el resto de los costos.
    { icon: '💵', label: 'Cargar costos', sub: 'De todas las reparaciones, en una lista (y los precios que faltan)', hide: _soloDueno(),
      onClick: () => (typeof abrirCostosLista === 'function') && abrirCostosLista('reparacion') },
    sheetGrupo(toggleRepMenu, 'WhatsApp', '💬', 'WhatsApp', 'Avisos pendientes y cómo se abre', [
      { icon: '🟢', label: 'WhatsApp pendientes', onClick: () => (typeof sendPendingWA === 'function') && sendPendingWA() },
      { icon: '💬', label: 'WhatsApp: abrir la app de escritorio',
        sub: (typeof waAppActiva === 'function' && waAppActiva()) ? '✅ Activado en esta PC · tocá para volver a wa.me' : 'Sin la página intermedia (necesita WhatsApp instalado)',
        onClick: () => (typeof toggleWaApp === 'function') && toggleWaApp() },
    ]),
    sheetGrupo(toggleRepMenu, 'Mantenimiento', '⚙️', 'Mantenimiento', 'Personal técnico, cruce con la caja, contador, fichas', [
      { icon: '👥', label: 'Personal técnico', onClick: () => (typeof openPersonalModal === 'function') && openPersonalModal() },
      { icon: '🔀', label: 'Cruzar con la caja', sub: 'Cobradas que no figuran entregadas',
        onClick: () => (typeof cruceAbrir === 'function') && cruceAbrir() },
      { icon: '🔢', label: 'Próximo N° de orden', sub: 'Corregir el contador de órdenes', hide: _soloDueno(),
        onClick: () => (typeof corregirContadorOrdenes === 'function') && corregirContadorOrdenes() },
      { icon: '👤', label: 'Generar fichas de clientes', sub: 'Desde tu historial de reparaciones', onClick: () => (typeof migrarClientesDesdeHistorial === 'function') && migrarClientesDesdeHistorial() },
      { icon: '💾', label: 'Importar historial', onClick: () => document.getElementById('rep-import-btn')?.click() },
    ]),
    { divider: true },
    { divider: true },
    { icon: '🚪', label: 'Cerrar sesión', danger: true, onClick: async () => { await signOut(); location.replace('login.html'); } },
  ]);
}
function closeRepMenu() { closeSheet(); }

function toggleRep2Menu() {
  openSheet('Repuestos', [
    { icon: '🌙', label: 'Modo oscuro/claro', onClick: toggleDarkMode },
    { icon: '🔒', label: 'Modo dueño', onClick: toggleOwnerLock },
    { divider: true },
    { icon: '☑️', label: 'Seleccionar varios', sub: 'Imprimir o eliminar muchos a la vez',
      onClick: () => (typeof repuSelEntrar === 'function') && repuSelEntrar() },
    { icon: '🧙', label: 'Control de stock guiado', sub: 'Recorré uno por uno', onClick: () => (typeof openStockWizard === 'function') && openStockWizard() },
    sheetGrupo(toggleRep2Menu, 'Etiquetas e impresión', '🏷️', 'Etiquetas e impresión', 'Imprimir, códigos de barras, impresora', [
      { icon: '🏷️', label: 'Imprimir etiquetas', sub: 'Las de la lista que estás viendo', onClick: () => (typeof imprimirEtiquetasRep2 === 'function') && imprimirEtiquetasRep2() },
      { icon: '🆕', label: 'Etiquetas de lo cargado hoy', sub: 'Al terminar una tanda',
        onClick: () => (typeof etiquetasDeHoyRep2 === 'function') && etiquetasDeHoyRep2() },
      { icon: '🔢', label: 'Generar códigos de barras', sub: 'A los repuestos que no tienen', onClick: () => (typeof generarCodigosRep2 === 'function') && generarCodigosRep2() },
      { icon: '📐', label: 'Sentido de la etiqueta',
        sub: (typeof etqFormato === 'function' && typeof ETQ_FORMATO_NOMBRE === 'object') ? ETQ_FORMATO_NOMBRE[etqFormato()] : '',
        onClick: elegirFormatoEtiqueta },
      { icon: '🖨️', label: 'Impresión directa',
        sub: (typeof qzMenuSub === 'function') ? qzMenuSub() : '',
        onClick: () => (typeof configurarImpresoras === 'function') && configurarImpresoras() },
      // Qué se imprimió, por dónde y desde qué ventana (qz-print.js)
      { icon: '📋', label: 'Registro de impresiones', sub: 'Para ver por qué salió algo dos veces',
        onClick: () => (typeof qzRegistroVer === 'function') && qzRegistroVer() },
    ]),
    { icon: '📉', label: 'Roturas del mes', sub: 'Lo que se rompió o vino roto',
      onClick: () => (typeof tpAbrirRoturas === 'function') && tpAbrirRoturas() },
    { icon: '📋', label: 'Pedido de mercadería', onClick: () => (typeof openPedidosModal === 'function') && openPedidosModal() },
    // Costos, Excel y movimientos juntos, como en Stock: así entra "Cargar
    // costos" sin pasar de diez renglones (tests/test-menus.js).
    sheetGrupo(toggleRep2Menu, 'Datos', '💾', 'Costos y Excel', 'Cargar costos, Excel, movimientos', [
      { icon: '💵', label: 'Cargar costos', sub: 'Todos los repuestos en una lista (modo dueño)', hide: _soloDueno(),
        onClick: () => (typeof abrirCostosLista === 'function') && abrirCostosLista('repuesto') },
      { icon: '📊', label: 'Exportar / Importar Excel', onClick: () => location.href = 'bulk-edit-repuestos.html' },
      { icon: '📜', label: 'Movimientos de stock', sub: 'Qué entró y salió, quién y por qué',
        onClick: () => (typeof abrirMovStock === 'function') && abrirMovStock('repuesto') },
    ]),
    { divider: true },
    { icon: '🚪', label: 'Cerrar sesión', danger: true, onClick: async () => { await signOut(); location.replace('login.html'); } },
  ]);
}
function closeRep2Menu() { closeSheet(); }

function toggleDashMenu() {
  openSheet('Inicio', [
    { icon: '🌙', label: 'Modo oscuro/claro', onClick: toggleDarkMode },
    { icon: '🔒', label: 'Modo dueño', hide: _soloDueno(), onClick: toggleOwnerLock },
    { icon: '🔔', label: 'Notificaciones', sub: 'Push + avisos in-app', onClick: () => (typeof openNotifConfig === 'function') && openNotifConfig() },
    // 📲 Íconos en la pantalla del celu para Caja, Nueva reparación y Escanear venta (atajo.js)
    { icon: '📲', label: 'Accesos directos en el celu', sub: 'Íconos para Caja, Nueva reparación, Equipo listo y Escanear venta',
      onClick: () => { location.href = 'atajos.html'; } },
    // Alan (11/12): "no tengo una base de datos de los equipos que vendí" (vendidos-registro.js)
    { icon: '📒', label: 'Equipos vendidos', sub: 'Qué se vendió, a quién, con su IMEI y la garantía',
      onClick: () => (typeof vrAbrir === 'function') && vrAbrir() },
    { icon: '📅', label: 'Estado del día', sub: 'El de "ya estamos abiertos", para WhatsApp e Instagram', hide: _soloDueno(),
      onClick: () => (typeof estAbrir === 'function') && estAbrir() },
    // Cuentas y horas del personal, juntos: el menú no pasa de diez renglones
    sheetGrupo(toggleDashMenu, 'Empleados', '👥', 'Empleados', 'Cuentas, permisos y horas', [
      { icon: '👥', label: 'Cuentas y permisos', sub: 'Crear cuentas, cambiar contraseñas, desactivar', hide: _soloDueno(),
        onClick: () => (typeof abrirEmpleados === 'function') && abrirEmpleados() },
      { icon: '⏰', label: 'Horas del personal', sub: 'Entradas y salidas, horas por semana y mes', hide: _soloDueno(),
        onClick: () => (typeof abrirHoras === 'function') && abrirHoras() },
    ]),
    { divider: true },
    { icon: '💰', label: 'Ir a caja', onClick: () => location.href = 'caja.html' },
    { divider: true },
    { icon: '🚪', label: 'Cerrar sesión', danger: true, onClick: async () => { await signOut(); location.replace('login.html'); } },
  ]);
}

// ── Secciones ─────────────────────────────────────────────
function switchSection(section) {
  // El dashboard es ganancia neta, ventas del período y top de productos:
  // entero es plata. Un empleado cae en Equipos.
  if (section === 'dash' && !_puede('reporte')) section = 'stock';
  ['dash', 'stock', 'repairs', 'repuestos'].forEach(s => {
    const sec = document.getElementById(s + '-section');
    const btn = document.getElementById('nav-' + s);
    if (sec) sec.classList.toggle('section-hidden', s !== section);
    if (btn) btn.classList.toggle('active', s === section);
  });
  if (typeof _syncSidebar === 'function') _syncSidebar(section);
  // La lista de equipos solo tiene sentido mirando el stock
  const fabLista = document.getElementById('lista-fab');
  if (fabLista) fabLista.classList.toggle('hidden', section !== 'stock');
  // El dashboard tiene dos vistas: 📊 Números y 🔧 Taller (taller.js). La
  // compu del local queda en la que se usó la última vez.
  if (section === 'dash') {
    if (typeof tallerModo === 'function' && tallerModoGuardado() !== 'numeros') tallerModo(tallerModoGuardado());
    else { if (typeof tallerModo === 'function' && tallerActivo()) tallerModo('numeros'); else renderDashboard(); }
  } else {
    if (typeof _tlDejar === 'function') _tlDejar();   // no escuchar fichadas sin mirar el tablero
  }
  // CUPO: los repuestos son una colección entera; se leen recién cuando se
  // entra a la sección, no en cada apertura de la app.
  if (section === 'repuestos' && typeof listenRepuestos === 'function') listenRepuestos();
  // La barra de "seleccionar varios" está fija abajo: si se cambia de sección
  // sin salir del modo, queda flotando encima de Equipos o Reparaciones.
  if (section !== 'repuestos' && typeof _repuSelModo !== 'undefined' && _repuSelModo) repuSelSalir();
}

// ── Dashboard ──────────────────────────────────────────────

// ══════════════════════════════════════════════════════════════
//  DASHBOARD — command center
// ══════════════════════════════════════════════════════════════
const RETIRO_CAT_DASH = 'Retiro dueño';
let _dashPeriodo = 'hoy';
let _dashMovs = [];                 // movimientos del período activo
let _dashCache = {};                // { 'from|to': movs[] } — evita re-leer
let _dashTopMode = 'venta';

const _DASH_PERIODOS = [
  { k: 'hoy',    lbl: 'Hoy' },
  { k: 'semana', lbl: 'Esta semana' },
  { k: 'ult7',   lbl: 'Últimos 7' },
  { k: 'mes',    lbl: 'Mes actual' },
  { k: 'mesant', lbl: 'Mes anterior' },
];

function _dAR(d) { return d.toLocaleString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).slice(0, 10); }
function _dShift(iso, dias) { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + dias); return _dAR(d); }
function _dMoney(n) { return '$' + Math.round(Number(n) || 0).toLocaleString('es-AR'); }
function _dUsd(n) {
  const dl = (typeof dolarBlue === 'number' && dolarBlue > 0) ? dolarBlue : 0;
  if (!dl) return '';
  return 'u$' + Math.round((Number(n) || 0) / dl).toLocaleString('es-AR');
}

function _dashRango(k) {
  const hoy = _dAR(new Date());
  if (k === 'hoy')  return { from: hoy, to: hoy };
  if (k === 'ult7') return { from: _dShift(hoy, -6), to: hoy };
  if (k === 'semana') {
    const dow = new Date(hoy + 'T12:00:00').getDay();      // 0 = domingo
    return { from: _dShift(hoy, -((dow + 6) % 7)), to: hoy };
  }
  if (k === 'mesant') {
    const finAnt = _dShift(hoy.slice(0, 8) + '01', -1);
    return { from: finAnt.slice(0, 8) + '01', to: finAnt };
  }
  return { from: hoy.slice(0, 8) + '01', to: hoy };
}

async function renderDashboard() {
  _renderDashSaludo();
  if (typeof hoyMostrar === 'function') hoyMostrar();   // ✅ Para hacer hoy
  _renderPeriodoChips();
  _renderDashReps();
  await _loadDashPeriodo();
}

// Refresca lo que sale de memoria (sin re-leer Firestore)
function _refreshDashIfVisible() {
  const s = document.getElementById('dash-section');
  if (!s || s.classList.contains('section-hidden')) return;
  // En la vista 🔧 Taller se redibuja el tablero (cambió una reparación)
  if (typeof tallerActivo === 'function' && tallerActivo()) { tallerRender(); return; }
  if (typeof hoyRender === 'function') hoyRender();   // ✅ Para hacer hoy (de memoria)
  _renderDashReps();
  _renderKPIs();
  _renderDashCats();
}
// Compat: repuestos.js / repairs.js las llaman como fallback
function renderDashLowStock() { _refreshDashIfVisible(); }
function renderDashFollowUps() {
  const today = _dAR(new Date());
  const rep = typeof REPAIRS !== 'undefined' ? REPAIRS : [];
  const pend = rep.filter(r => r.seguimientoFecha && r.seguimientoFecha <= today && !r.seguimientoAck);
  const badge = document.getElementById('nav-badge-dash');
  if (badge) badge.style.display = pend.length ? '' : 'none';
  _refreshDashIfVisible();
}

// ── Saludo ──
function _renderDashSaludo() {
  const hiEl = document.getElementById('dash-saludo-hi');
  const fEl  = document.getElementById('dash-saludo-fecha');
  const now  = new Date();
  const h = Number(now.toLocaleString('en-US', { timeZone: 'America/Argentina/Buenos_Aires', hour: 'numeric', hour12: false }));
  const saludo = h < 6 ? 'Buenas noches' : h < 13 ? 'Buen día' : h < 20 ? 'Buenas tardes' : 'Buenas noches';
  if (hiEl) hiEl.textContent = saludo + '!';
  if (fEl) {
    const f = now.toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', weekday: 'long', day: 'numeric', month: 'long' });
    fEl.textContent = f.charAt(0).toUpperCase() + f.slice(1);
  }
}

// ── Chips de período ──
function _renderPeriodoChips() {
  const c = document.getElementById('d-period-chips');
  if (!c) return;
  c.innerHTML = _DASH_PERIODOS.map(p =>
    '<button class="d-chip' + (p.k === _dashPeriodo ? ' sel' : '') + '" onclick="_setDashPeriodo(\'' + p.k + '\')">' + p.lbl + '</button>'
  ).join('');
}
async function _setDashPeriodo(k) {
  _dashPeriodo = k;
  _renderPeriodoChips();
  await _loadDashPeriodo();
}

// ── Carga del período (1 read por rango, cacheado por sesión) ──
async function _loadDashPeriodo() {
  const r = _dashRango(_dashPeriodo);
  const dias = Math.round((new Date(r.to + 'T12:00:00') - new Date(r.from + 'T12:00:00')) / 86400000) + 1;
  const rangeEl = document.getElementById('d-period-range');
  if (rangeEl) {
    const f = s => s.slice(8, 10) + '/' + s.slice(5, 7);
    rangeEl.textContent = '· ' + (r.from === r.to ? f(r.from) : f(r.from) + ' — ' + f(r.to)) +
                          ' · ' + dias + (dias > 1 ? ' días' : ' día');
  }
  const key = r.from + '|' + r.to;
  if (_dashCache[key]) {
    _dashMovs = _dashCache[key];
  } else {
    try {
      const snap = await db.collection('caja_movimientos')
        .where('fecha', '>=', r.from).where('fecha', '<=', r.to).get();
      _dashMovs = snap.docs.map(d => d.data());
      _dashCache[key] = _dashMovs;
    } catch (e) {
      console.warn('Dashboard período:', e);
      _dashMovs = [];
    }
  }
  _renderKPIs();
  _renderDashCats();
  _renderTopProductos();
}

// ── Sparkline SVG (línea 2px suave + relleno con gradiente) ──
function _sparkline(el, vals, color, alto) {
  if (!el) return;
  const W = 100, H = alto || 40, P = 4;
  if (!vals || vals.length < 2) vals = [0, 0];
  const max = Math.max.apply(null, vals);
  const min = Math.min.apply(null, vals.concat([0]));
  const rng = (max - min) || 1;
  const pts = vals.map((v, i) => [
    (i / (vals.length - 1)) * W,
    H - P - ((v - min) / rng) * (H - P * 2),
  ]);
  let d = 'M' + pts[0][0].toFixed(1) + ',' + pts[0][1].toFixed(1);
  for (let i = 1; i < pts.length; i++) {
    const x0 = pts[i - 1][0], y0 = pts[i - 1][1], x1 = pts[i][0], y1 = pts[i][1];
    const cx = (x0 + x1) / 2;
    d += ' C' + cx.toFixed(1) + ',' + y0.toFixed(1) + ' ' + cx.toFixed(1) + ',' + y1.toFixed(1) +
         ' ' + x1.toFixed(1) + ',' + y1.toFixed(1);
  }
  const gid = 'sg' + Math.random().toString(36).slice(2, 8);
  el.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
  el.innerHTML =
    '<defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="0" y2="1">' +
    '<stop offset="0%" stop-color="' + color + '" stop-opacity=".28"/>' +
    '<stop offset="100%" stop-color="' + color + '" stop-opacity="0"/></linearGradient></defs>' +
    '<path d="' + d + ' L' + W + ',' + H + ' L0,' + H + ' Z" fill="url(#' + gid + ')"/>' +
    '<path d="' + d + '" fill="none" stroke="' + color + '" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>';
}

// Serie diaria acumulando fn() por día del período
function _serieDiaria(fn) {
  const r = _dashRango(_dashPeriodo);
  const dias = [];
  let cur = r.from, guard = 0;
  while (cur <= r.to && guard++ < 120) { dias.push(cur); cur = _dShift(cur, 1); }
  return dias.map(d => _dashMovs.filter(m => m.fecha === d).reduce((s, m) => s + fn(m), 0));
}

// ── KPIs ──
function _renderKPIs() {
  const ing = _dashMovs.filter(m => m.tipo === 'ingreso');
  const egs = _dashMovs.filter(m => m.tipo === 'egreso' && m.categoria !== RETIRO_CAT_DASH);
  const ret = _dashMovs.filter(m => m.tipo === 'egreso' && m.categoria === RETIRO_CAT_DASH);
  const tIng = ing.reduce((s, m) => s + (Number(m.monto) || 0), 0);
  const tEg  = egs.reduce((s, m) => s + (Number(m.monto) || 0), 0);
  const tRet = ret.reduce((s, m) => s + (Number(m.monto) || 0), 0);
  const gan  = m => (Number(m.gananciaARS) || 0);
  const bruta = ing.reduce((s, m) => s + gan(m), 0);
  // 💳 La comisión de Getnet ya está restada en la ganancia de cada venta;
  // en los cobros sin ganancia calculada (reparaciones) se resta acá.
  const comTarj = ing.filter(m => typeof m.gananciaARS !== 'number')
    .reduce((s, m) => s + (Number(m.comisionTarjeta) || 0), 0);
  const neta = bruta - tEg - comTarj;
  const ticket = ing.length ? tIng / ing.length : 0;

  const set = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
  set('d-neta', _dMoney(neta));
  set('d-neta-usd', _dUsd(neta));
  set('d-neta-formula', 'Ganancia bruta ' + _dMoney(bruta) + ' − Egresos ' + _dMoney(tEg)
    + (comTarj > 0 ? ' − Comisión tarjetas ' + _dMoney(comTarj) : ''));
  const bEl = document.getElementById('d-neta-badge');
  if (bEl) {
    bEl.textContent = neta >= 0 ? 'Positivo' : 'Negativo';
    bEl.className = 'd-badge ' + (neta >= 0 ? 'd-badge-pos' : 'd-badge-neg');
  }
  const serieNeta = _serieDiaria(m => m.tipo === 'ingreso'
    ? gan(m)
    : (m.categoria === RETIRO_CAT_DASH ? 0 : -(Number(m.monto) || 0)));
  _sparkline(document.getElementById('d-neta-spark'), serieNeta, neta >= 0 ? '#22C55E' : '#F43F5E', 140);

  // Pendientes (todo de memoria, sin reads)
  const reps = typeof REPAIRS !== 'undefined' ? REPAIRS : [];
  const rpts = typeof REPUESTOS !== 'undefined' ? REPUESTOS : [];
  const hoyISO = _dAR(new Date());
  const now = Date.now();
  // Misma cuenta que la lista de reparaciones (tpDemorado en tp-fases.js)
  const demoradas = reps.filter(r => typeof _repDemorado === 'function' ? _repDemorado(r)
    : (r.estado === 'reparando' && r.fechaIngreso && (now - new Date(r.fechaIngreso).getTime()) / 86400000 > 3)).length;
  const listas    = reps.filter(r => r.estado === 'listo').length;
  const record    = reps.filter(r => r.seguimientoFecha && r.seguimientoFecha <= hoyISO && !r.seguimientoAck).length;
  const bajoStock = rpts.filter(r => r.stockMin > 0 && (r.cantidad || 0) <= r.stockMin).length;
  const devolver  = reps.filter(r => (r.estado === 'no va' || r.estado === 'cancelado' || r.estado === 'no van') && r.devuelto !== true).length;
  const accion = demoradas + listas + record + bajoStock + devolver;

  const cards = [
    { lbl: 'Ingresos totales', val: _dMoney(tIng), usd: _dUsd(tIng), micro: ing.length + ' ops',
      click: "dashDetalle('ingresos')", color: '#22D3EE', serie: _serieDiaria(m => m.tipo === 'ingreso' ? (Number(m.monto) || 0) : 0) },
    { lbl: 'Ganancia bruta', val: _dMoney(bruta), usd: _dUsd(bruta),
      micro: tIng > 0 ? Math.round((bruta / tIng) * 100) + '% margen' : '—',
      click: "dashDetalle('ganancia')", color: '#22C55E', serie: _serieDiaria(m => m.tipo === 'ingreso' ? gan(m) : 0) },
    { lbl: 'Egresos', val: _dMoney(tEg), usd: _dUsd(tEg),
      micro: tIng > 0 ? Math.round((tEg / tIng) * 100) + '% ingresos' : '—',
      click: "dashDetalle('egresos')", color: '#F43F5E', serie: _serieDiaria(m => (m.tipo === 'egreso' && m.categoria !== RETIRO_CAT_DASH) ? (Number(m.monto) || 0) : 0) },
    { lbl: 'Ticket promedio', val: _dMoney(ticket), usd: _dUsd(ticket), micro: ing.length + ' ventas',
      click: "dashDetalle('ingresos')", color: '#8B5CF6', serie: _serieDiaria(m => m.tipo === 'ingreso' ? (Number(m.monto) || 0) : 0) },
    { lbl: 'Retiro dueño', val: _dMoney(tRet), usd: _dUsd(tRet), micro: 'no es gasto',
      click: "dashDetalle('retiros')", color: '#F5C518', serie: _serieDiaria(m => (m.tipo === 'egreso' && m.categoria === RETIRO_CAT_DASH) ? (Number(m.monto) || 0) : 0) },
    { lbl: 'Necesitan acción', val: String(accion), usd: '', micro: accion ? 'pendientes' : 'todo al día',
      color: accion ? '#F43F5E' : '#22C55E', serie: null, click: "switchSection('repairs')" },
  ];

  const grid = document.getElementById('d-kpi-grid');
  if (!grid) return;
  grid.innerHTML = cards.map((c, i) =>
    '<div class="d-kpi' + (c.click ? ' d-tocable' : '') + '"' + (c.click ? ' onclick="' + c.click + '" role="button" tabindex="0"' : '') + '>' +
      '<div class="d-kpi-head"><span class="d-label">' + c.lbl + '</span>' +
      '<span class="d-kpi-micro">' + c.micro + '</span></div>' +
      '<span class="d-num">' + c.val + '</span>' +
      (c.usd ? '<span class="d-usd">' + c.usd + '</span>' : '') +
      (c.serie ? '<svg class="d-spark" id="d-sp-' + i + '" preserveAspectRatio="none" aria-hidden="true"></svg>' : '') +
    '</div>').join('');
  cards.forEach((c, i) => { if (c.serie) _sparkline(document.getElementById('d-sp-' + i), c.serie, c.color, 40); });
}

// ── Desglose por categoría ──
function _renderDashCats() {
  const cont = document.getElementById('d-cats');
  if (!cont) return;
  const stock = typeof STOCK !== 'undefined' ? STOCK : [];
  const ing = _dashMovs.filter(m => m.tipo === 'ingreso');
  const acc = { nuevos: [0, 0], usados: [0, 0], access: [0, 0], repar: [0, 0], repues: [0, 0] };
  ing.forEach(m => { const k = _dashCatDe(m, stock); acc[k][0] += 1; acc[k][1] += Number(m.monto) || 0; });

  const tiles = [
    { k: 'nuevos', ico: '📱', lbl: 'Teléfonos nuevos' },
    { k: 'usados', ico: '♻️', lbl: 'Usados' },
    { k: 'access', ico: '🏷️', lbl: 'Accesorios' },
    { k: 'repar',  ico: '🔧', lbl: 'Reparaciones' },
    { k: 'repues', ico: '⬡',  lbl: 'Repuestos' },
  ];
  const top = tiles.slice().sort((a, b) => acc[b.k][1] - acc[a.k][1])[0];
  const titulo = {};
  tiles.forEach(t => { titulo[t.k] = t.ico + ' ' + t.lbl; });
  _dashCatTitulos = titulo;
  const hayTop = top && acc[top.k][1] > 0;

  cont.innerHTML = tiles.map(t => {
    const n = acc[t.k][0], monto = acc[t.k][1];
    const usd = _dUsd(monto);
    return '<div class="d-cat d-tocable" role="button" tabindex="0" onclick="dashDetalle(\'cat\', \'' + t.k + '\')">' +
      (hayTop && t.k === top.k ? '<span class="d-cat-top">TOP</span>' : '') +
      '<span class="d-cat-ico">' + t.ico + '</span>' +
      '<div class="d-cat-body">' +
        '<div class="d-cat-num">' + n + '</div>' +
        '<div class="d-label">' + t.lbl + '</div>' +
        '<div class="d-sub">' + _dMoney(monto) + (usd ? ' · ' + usd : '') + '</div>' +
      '</div></div>';
  }).join('');
}

// A qué rubro va una venta (las tarjetas de categoría y su detalle usan la misma cuenta)
let _dashCatTitulos = {};
function _dashCatDe(m, stock) {
  stock = stock || (typeof STOCK !== 'undefined' ? STOCK : []);
  if (m.categoria === 'Reparación') return 'repar';
  const itemEq = Array.isArray(m.items) ? m.items.find(i => i.source === 'equipo') : null;
  const eqId = m.stockId || (itemEq ? itemEq.id : null);
  if (eqId) {
    const p = stock.find(x => x.id === eqId);
    return (p && p.estado === 'Nuevo') ? 'nuevos' : 'usados';
  }
  if (Array.isArray(m.items) && m.items.length) {
    return m.items.some(i => i.source === 'repuesto') ? 'repues' : 'access';
  }
  if (m.categoria === 'Venta equipo') return 'usados';
  return 'access';
}

// ── Top productos ──
function _setTopMode(m) {
  _dashTopMode = m;
  document.querySelectorAll('#d-top-seg button').forEach(b =>
    b.classList.toggle('sel', b.dataset.mode === m));
  _renderTopProductos();
}
function _dashNomItem(it) { return String((it && it.nombre) || 'Venta').trim(); }
function _dashItemsDe(m) {
  return (Array.isArray(m.items) && m.items.length) ? m.items
    : [{ nombre: m.itemNombre || m.descripcion || m.categoria || 'Venta', qty: 1, precioUnit: Number(m.monto) || 0 }];
}
function _renderTopProductos() {
  const el = document.getElementById('d-top-body');
  if (!el) return;
  const map = {};
  let totalVentas = 0;
  _dashMovs.filter(m => m.tipo === 'ingreso').forEach(m => {
    const monto = Number(m.monto) || 0;
    totalVentas += monto;
    const items = _dashItemsDe(m);
    const gTot = Number(m.gananciaARS) || 0;
    items.forEach(it => {
      const nom = _dashNomItem(it);
      const sub = ((Number(it.precioUnit) || 0) * (Number(it.qty) || 1)) || (items.length === 1 ? monto : 0);
      if (!map[nom]) map[nom] = { nom: nom, u: 0, venta: 0, gan: 0 };
      map[nom].u += Number(it.qty) || 1;
      map[nom].venta += sub;
      map[nom].gan += gTot / items.length;
    });
  });
  let arr = Object.keys(map).map(k => map[k]);
  if (!arr.length) { el.innerHTML = '<p class="d-empty">Sin ventas en el período</p>'; return; }
  arr.sort((a, b) => _dashTopMode === 'ganancia' ? b.gan - a.gan : b.venta - a.venta);
  arr = arr.slice(0, 6);
  el.innerHTML = '<table class="d-tbl"><thead><tr>' +
    '<th>#</th><th>Producto</th><th class="r">Un.</th>' +
    '<th class="r">' + (_dashTopMode === 'ganancia' ? 'Ganancia' : 'Venta total') + '</th>' +
    '<th class="r">% ventas</th></tr></thead><tbody>' +
    arr.map((p, i) =>
      '<tr class="d-tocable" onclick="dashDetalle(\'prod\', ' + esc(JSON.stringify(p.nom)).replace(/"/g, '&quot;') + ')"><td class="d-rank">' + (i + 1) + '</td>' +
      '<td class="d-prod">' + esc(p.nom) + '</td>' +
      '<td class="r">' + p.u + '</td>' +
      '<td class="r">' + _dMoney(_dashTopMode === 'ganancia' ? p.gan : p.venta) + '</td>' +
      '<td class="r d-pct">' + (totalVentas > 0 ? Math.round((p.venta / totalVentas) * 100) : 0) + '%</td></tr>'
    ).join('') + '</tbody></table>';
}

// ── Reparaciones activas ──
function _renderDashReps() {
  const el = document.getElementById('d-reps-body');
  if (!el) return;
  const reps = (typeof REPAIRS !== 'undefined' ? REPAIRS : [])
    .filter(r => r.estado === 'reparando' || r.estado === 'listo');
  if (!reps.length) { el.innerHTML = '<p class="d-empty">Sin reparaciones activas</p>'; return; }
  const now = Date.now();
  reps.sort((a, b) => (a.fechaIngreso || '').localeCompare(b.fechaIngreso || ''));
  el.innerHTML = reps.slice(0, 7).map(r => {
    const dias = r.fechaIngreso ? Math.floor((now - new Date(r.fechaIngreso).getTime()) / 86400000) : 0;
    const dem = r.estado === 'reparando' && dias > 3;
    const cls = r.estado === 'listo' ? 'd-st-list' : dem ? 'd-st-dem' : 'd-st-rep';
    const lbl = r.estado === 'listo' ? 'Listo' : dem ? (dias + 'd') : 'Reparando';
    return '<div class="d-rep-row" onclick="openRepairDetail(\'' + esc(r.id) + '\')">' +
      '<span class="d-rep-code">#' + (r.nOrden || '?') + '</span>' +
      '<div class="d-rep-body">' +
        '<div class="d-rep-eq">' + esc((r.marca || '') + ' ' + (r.modelo || '')) + '</div>' +
        '<div class="d-rep-det">' + esc(r.arreglo || '—') + (r.nombre ? ' · ' + esc(r.nombre) : '') + '</div>' +
      '</div>' +
      '<span class="d-st ' + cls + '">' + lbl + '</span></div>';
  }).join('');
  if (reps.length > 7) el.innerHTML += '<p class="d-empty">+ ' + (reps.length - 7) + ' más</p>';
}

// ── Detalle de una tarjeta del dashboard ──
// Antes las tarjetas mostraban el número y nada más: tocabas "Ingresos" o
// "Accesorios" y no pasaba nada. Ahora abren la lista de movimientos que
// forman ese número, del mismo período. Sale de lo que ya está cargado
// (_dashMovs): no gasta lecturas de Firestore.
function _dashDetalleLista(tipo, valor, movs) {
  movs = movs || _dashMovs;
  const ing = movs.filter(m => m.tipo === 'ingreso');
  const egr = movs.filter(m => m.tipo === 'egreso' && m.categoria !== RETIRO_CAT_DASH);
  if (tipo === 'ingresos') return { titulo: '💵 Ingresos', lista: ing };
  if (tipo === 'ganancia') return { titulo: '📈 Ganancia por venta', lista: ing.slice().sort((a, b) => (Number(b.gananciaARS) || 0) - (Number(a.gananciaARS) || 0)), ganancia: true };
  if (tipo === 'egresos')  return { titulo: '💸 Egresos', lista: egr };
  if (tipo === 'retiros')  return { titulo: '👛 Retiros del dueño', lista: movs.filter(m => m.tipo === 'egreso' && m.categoria === RETIRO_CAT_DASH) };
  if (tipo === 'neta')     return { titulo: '🧮 Ganancia neta: ventas y gastos', lista: ing.concat(egr), ganancia: true };
  if (tipo === 'cat')      return { titulo: _dashCatTitulos[valor] || 'Ventas', lista: ing.filter(m => _dashCatDe(m) === valor) };
  if (tipo === 'prod')     return { titulo: '🏷️ ' + valor, lista: ing.filter(m => _dashItemsDe(m).some(it => _dashNomItem(it) === valor)) };
  return { titulo: '', lista: [] };
}

function dashDetalle(tipo, valor) {
  const d = _dashDetalleLista(tipo, valor);
  const lista = d.lista.slice().sort((a, b) =>
    (d.ganancia && tipo === 'ganancia') ? 0 : String(b.createdAt || b.fecha || '').localeCompare(String(a.createdAt || a.fecha || '')));
  const total = lista.reduce((s, m) => s + (m.tipo === 'egreso' ? -1 : 1) * (Number(m.monto) || 0), 0);
  const gan = lista.reduce((s, m) => s + (m.tipo === 'ingreso' ? (Number(m.gananciaARS) || 0) : -(Number(m.monto) || 0)), 0);
  const rango = document.getElementById('d-period-range')?.textContent || '';
  const fila = m => {
    const f = String(m.fecha || '');
    const hora = /T(\d\d:\d\d)/.exec(String(m.createdAt || '')) ? new Date(m.createdAt).toLocaleTimeString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit' }) : '';
    const que = (Array.isArray(m.items) && m.items.length) ? m.items.map(it => (Number(it.qty) > 1 ? it.qty + '× ' : '') + _dashNomItem(it)).join(', ')
      : (m.itemNombre || m.descripcion || m.categoria || '—');
    const signo = m.tipo === 'egreso' ? '−' : '';
    const click = m.repairId && typeof openRepairDetail === 'function'
      ? ' class="d-det-fila d-tocable" onclick="_dashDetCerrar(); openRepairDetail(\'' + esc(m.repairId) + '\')"' : ' class="d-det-fila"';
    return '<div' + click + '>' +
      '<div class="d-det-cuando">' + (f ? f.slice(8, 10) + '/' + f.slice(5, 7) : '') + (hora ? '<br>' + hora : '') + '</div>' +
      '<div class="d-det-que"><div>' + esc(que) + '</div><div class="d-sub">' + esc([m.categoria, m.metodoPago].filter(Boolean).join(' · ')) + '</div></div>' +
      '<div class="d-det-monto">' + signo + _dMoney(m.monto) +
        (d.ganancia && m.tipo === 'ingreso' ? '<div class="d-sub">gan. ' + _dMoney(m.gananciaARS) + '</div>' : '') + '</div>' +
    '</div>';
  };
  _dashDetCerrar();
  const ov = document.createElement('div');
  ov.id = 'd-det-modal';
  ov.className = 'emp-ov';
  ov.innerHTML = '<div class="emp-caja d-det-caja" role="dialog" aria-label="Detalle">' +
    '<div class="emp-cab"><h3>' + esc(d.titulo) + '</h3><button type="button" class="emp-x" onclick="_dashDetCerrar()">✕</button></div>' +
    '<p class="emp-ayuda">' + esc(rango.replace(/^·\s*/, '')) + ' · ' + lista.length + ' movimiento' + (lista.length === 1 ? '' : 's') +
      ' · total ' + (d.ganancia ? 'ganancia ' + _dMoney(gan) : _dMoney(Math.abs(total))) + '</p>' +
    (lista.length ? lista.map(fila).join('') : '<p class="emp-vacio">No hay movimientos en este período.</p>') +
    '<div class="d-det-pie"><button type="button" class="btn-secondary" onclick="location.href=\'caja.html\'">Ir a la caja</button></div>' +
  '</div>';
  ov.addEventListener('click', e => { if (e.target === ov) _dashDetCerrar(); });
  document.body.appendChild(ov);
}
function _dashDetCerrar() { document.getElementById('d-det-modal')?.remove(); }

// ── Sidebar (solo escritorio) ──
function toggleSidebar() { document.body.classList.toggle('sb-collapsed'); }
function _syncSidebar(sec) {
  document.body.classList.add('has-sidebar');
  const map = { dash: 'sb-dash', stock: 'sb-stock', repairs: 'sb-repairs', repuestos: 'sb-repuestos' };
  Object.keys(map).forEach(k => {
    const el = document.getElementById(map[k]);
    if (el) el.classList.toggle('active', k === sec);
  });
}

// ── Render ────────────────────────────────────────────────
let renderTimer;
function debounceRender() { clearTimeout(renderTimer); renderTimer = setTimeout(render, 60); }

// Los equipos que quedan después de aplicar los filtros de arriba.
// Está separado de render() porque la "lista para WhatsApp" tiene que mandar
// EXACTAMENTE lo que ves en pantalla: con la cuenta escrita dos veces, un día
// el filtro cambia en un lado y no en el otro, y le mandás al cliente equipos
// que no estabas viendo.
function _stockFiltrado() {
  const el = id => document.getElementById(id);
  const q       = (el('search')?.value || '').trim().toLowerCase();
  const fMarca  = el('f-marca')?.value || '';
  const fEstado = el('f-estado')?.value || '';
  const fVend   = el('f-vendido')?.value ?? '0';
  // Mirar vendidos = traerlos (una vez cada 6 h). Con el filtro en "En stock",
  // que es como se usa todo el día, no se lee nada de más.
  if (fVend !== '0' && !vendidosListos() && typeof cargarVendidos === 'function') cargarVendidos();
  const fMin    = parseInt(el('f-min')?.value) || 0;
  const fMax    = parseInt(el('f-max')?.value) || 0;
  const fVendedor = el('f-vendedor')?.value || '';
  const fUbi    = _pendingUbiFilter;

  return STOCK.filter(p => {
    if (fMarca && _mc(p.marca) !== fMarca) return false;   // "Iphone" y "iPhone" son la misma
    if (fEstado && p.estado !== fEstado) return false;
    if (fVend === '0' && p.vendido) return false;
    if (fVend === '1' && !p.vendido) return false;
    if (fMin > 0 && (p.precio || 0) < fMin) return false;
    if (fMax > 0 && (p.precio || 0) > fMax) return false;
    if (fVendedor && p.vendedor !== fVendedor) return false;
    if (fUbi && p.ubicacion !== fUbi) return false;
    if (q) {
      // El código de la etiqueta también (el largo y el corto TP#####): antes
      // escanear la etiqueta en el buscador no encontraba el equipo.
      const hay = `${p.marca || ''} ${p.modelo || ''} ${p.almacenamiento || ''} ${p.imei || ''} ${p.imei2 || ''} ${p.codigo || ''} ${p.codigoCorto || ''} ${p.notas || ''}`;
      return searchMatch(hay, q);
    }
    return true;
  });
}

// ══════════════════════════════════════════
//  📷 Escanear un celular en el Stock
// ══════════════════════════════════════════
// Alan (14/11): "desde el stock de celulares, escanear el código de barras y
// que lo busque". El código puede ser el de nuestra etiqueta (codigo o el
// corto TP#####) o el IMEI de la caja del equipo.
function stockPorCodigo(cod, lista) {
  const t = String(cod || '').trim().toUpperCase();
  if (!t) return null;
  const igual = c => c != null && String(c).trim().toUpperCase() === t;
  const todos = (Array.isArray(lista) ? lista : []).filter(p => [p.codigo, p.codigoCorto, p.imei, p.imei2].some(igual));
  // Si el mismo código está en uno vendido y en uno en stock, el que está
  return todos.find(p => !p.vendido) || todos[0] || null;
}

// Lo muestra en la lista (con el código en el buscador). Devuelve false si
// no es de ningún celular, para que quien llame siga con lo de siempre.
function stockEscaneado(cod) {
  const p = stockPorCodigo(cod, typeof STOCK !== 'undefined' ? STOCK : []);
  if (!p) return false;
  const s = document.getElementById('search');
  if (s) s.value = String(cod).trim();
  // Si ya se vendió, que se vea igual (con el filtro "En stock" no aparecería)
  const fv = document.getElementById('f-vendido');
  if (fv && p.vendido && fv.value === '0') fv.value = '';
  render();
  const nombre = [p.marca, p.modelo, p.almacenamiento].filter(Boolean).join(' ') || 'Equipo';
  if (typeof toast === 'function') toast(p.vendido ? `📱 ${nombre} — ya está VENDIDO` : `📱 ${nombre}`, p.vendido ? 'error' : 'success');
  return true;
}

// Con la cámara (el botón 📷 del buscador del stock)
async function stockEscanearCam() {
  if (typeof abrirEscaner !== 'function') { toast('El lector no está disponible acá', 'error'); return; }
  await abrirEscaner(cod => {
    if (stockEscaneado(cod)) return;
    // No es de ningún celular: queda en el buscador por si coincide con algo
    const s = document.getElementById('search');
    if (s) { s.value = String(cod).trim(); render(); }
    toast(`No hay ningún celular con el código ${cod}`, 'error');
  }, { titulo: 'Escaneá la etiqueta o el IMEI del celular' });
}

const _mc = m => (typeof marcaCanon === 'function' ? marcaCanon(m) : String(m || '').trim());

function render() {
  const q = (document.getElementById('search').value || '').trim().toLowerCase();
  const fMarca = document.getElementById('f-marca').value;
  const fEstado = document.getElementById('f-estado').value;
  const fVend = document.getElementById('f-vendido').value;
  const fMin = parseInt(document.getElementById('f-min').value) || 0;
  const fMax = parseInt(document.getElementById('f-max').value) || 0;
  const fVendedorEl = document.getElementById('f-vendedor');
  const fVendedor = fVendedorEl ? fVendedorEl.value : '';
  const words = q ? q.split(/\s+/).filter(Boolean) : [];

  // Populate marca filter
  // Una opción por marca, aunque esté escrita de varias maneras (marcaCanon)
  const marcas = [...new Set(STOCK.map(p => _mc(p.marca)).filter(Boolean))].sort();
  const selM = document.getElementById('f-marca');
  const prevM = selM.value;
  while (selM.options.length > 1) selM.remove(1);
  marcas.forEach(m => { const o = document.createElement('option'); o.value = m; o.textContent = m; selM.appendChild(o); });
  selM.value = prevM;

  // Populate vendedor filter
  if (fVendedorEl) {
    const vendedores = [...new Set(STOCK.filter(p => p.vendedor).map(p => p.vendedor))].sort();
    const prevV = fVendedorEl.value;
    while (fVendedorEl.options.length > 1) fVendedorEl.remove(1);
    vendedores.forEach(v => { const o = document.createElement('option'); o.value = v; o.textContent = v; fVendedorEl.appendChild(o); });
    fVendedorEl.value = prevV;
  }

  // Apply pending ubicacion filter (from stats bar click)
  const fUbi = _pendingUbiFilter;

  const filtered = _stockFiltrado();

  // Sort: sold items by fecha_venta desc, others by fecha desc
  filtered.sort((a, b) => {
    if (a.vendido && b.vendido) {
      return (b.fecha_venta || '').localeCompare(a.fecha_venta || '');
    }
    return (b.fecha || '').localeCompare(a.fecha || '');
  });

  const inStock = STOCK.filter(p => !p.vendido);
  const sold = STOCK.filter(p => p.vendido);
  document.getElementById('s-stock').textContent      = inStock.length;
  // Los vendidos no están cargados hasta que se piden (cupo): mejor un guion
  // que un cero, que se leería como "no vendiste nada".
  document.getElementById('s-sold').textContent       = vendidosListos() ? sold.length : '–';
  document.getElementById('s-exhibicion').textContent = inStock.filter(p => p.ubicacion === 'Exhibición').length;
  document.getElementById('s-deposito').textContent   = inStock.filter(p => p.ubicacion === 'Depósito').length;

  // Low qty banner (models with ≤1 unit in stock)
  const modelCount = {};
  inStock.forEach(p => {
    const k = p.marca + ' ' + p.modelo;
    modelCount[k] = (modelCount[k] || 0) + 1;
  });
  const lowQtyModels = Object.entries(modelCount).filter(([, c]) => c <= 1).sort((a, b) => a[0].localeCompare(b[0]));
  const lowQtyBanner = document.getElementById('stock-lowqty-banner');
  if (lowQtyBanner) {
    if (lowQtyModels.length > 0) {
      lowQtyBanner.style.display = '';
      const listEl2 = document.getElementById('stock-lowqty-list');
      if (listEl2) listEl2.innerHTML = lowQtyModels.map(([k]) => `<span class="lowstock-item">📱 ${esc(k)}</span>`).join('');
    } else {
      lowQtyBanner.style.display = 'none';
    }
  }

  _pendingUbiFilter = null; // reset after applying

  const listEl = document.getElementById('list');
  const emptyEl = document.getElementById('empty');
  if (filtered.length === 0) {
    if (!_stockLoaded) {
      emptyEl.style.display = 'none';
      listEl.innerHTML = '<div class="list-loading"><span class="list-loading__spinner"></span>Cargando stock…</div>';
    } else {
      listEl.innerHTML = '';
      emptyEl.style.display = '';
    }
    return;
  }
  emptyEl.style.display = 'none';

  const today = new Date();
  const badgeCls = { Nuevo: 'bg-new', Usado: 'bg-used', Reacondicionado: 'bg-refurb' };
  // Por tandas (utils.js), como reparaciones y repuestos
  const _pintarEq = p => {
    const specs = [p.almacenamiento, p.ram ? p.ram + ' RAM' : ''].filter(Boolean).join(' · ');
    const usdVal = p.precioUSD || ((!p.vendido && p.precio && dolarBlue) ? Math.round(p.precio / dolarBlue) : null);
    const isUSD = p.moneda === 'usd' && p.precioUSD;
    const ubiBadge = p.ubicacion === 'Exhibición'
      ? '<span class="badge-ubicacion">📺 Exhibición</span>'
      : p.ubicacion === 'Depósito'
        ? '<span class="badge-ubicacion badge-ubicacion--deposito">📦 Depósito</span>'
        : '';
    const stCls = p.vendido ? 'stock-vendido'
      : p.estado === 'Nuevo' ? 'stock-nuevo'
      : p.estado === 'Reacondicionado' ? 'stock-refurb'
      : 'stock-usado';

    // Date display: sold → fecha_venta, unsold → entry date
    let dateLabel = '';
    if (p.vendido && p.fecha_venta) {
      const fv = new Date(p.fecha_venta).toLocaleDateString('es-AR', { day:'2-digit', month:'short' });
      dateLabel = `<span class="card-date">🛒 ${fv}</span>`;
    } else if (!p.vendido && p.fecha) {
      const fi = new Date(p.fecha);
      const diffDays = Math.floor((today - fi) / 86400000);
      const diasStr = diffDays === 0 ? 'hoy' : diffDays === 1 ? '1 día' : diffDays + ' días';
      const oldCls = diffDays >= 30 ? ' card-old' : '';
      dateLabel = `<span class="card-date${oldCls}" title="Ingresó hace ${diasStr}">📅 ${diasStr}</span>`;
    }

    // La batería en la tarjeta: de cualquier marca que la tenga cargada
    const bateriaBadge = (!p.vendido && p.bateria)
      ? `<span class="card-bateria">🔋 ${p.bateria}%</span>`
      : '';

    // Payment method for sold items
    const pagoBadge = (p.vendido && p.forma_pago)
      ? `<span class="card-pago">${esc(p.forma_pago)}</span>`
      : '';

    return `
      <div class="card ${stCls}${p.vendido ? ' card-sold' : ''}${(typeof _batchSelected !== 'undefined' && _batchSelected.has(p.id)) ? ' card-selected' : ''}" data-stock-id="${p.id}" onclick="(typeof isBatchMode === 'function' && isBatchMode()) ? toggleBatchSelection('${p.id}') : openDetail('${p.id}')">
        <div class="card-top">
          <div class="card-info">
            <span class="card-marca">📱 ${esc(p.marca)}</span>
            <span class="card-modelo">${esc(p.modelo)}</span>
            ${specs ? `<span class="card-specs">${esc(specs)}${bateriaBadge}</span>` : bateriaBadge}
          </div>
          <div class="card-right">
            ${ubiBadge}
            <span class="badge ${badgeCls[p.estado] || ''}">${esc(p.estado)}</span>
            ${p.vendido ? '<span class="badge bg-sold">VENDIDO</span>' : ''}
            ${p.reservado && !p.vendido ? '<span class="badge bg-reservado">⏳ RESERVADO</span>' : ''}
            ${p.garantiaMeses > 0 && !p.vendido ? `<span class="badge bg-garantia">🛡️ ${p.garantiaMeses}m</span>` : ''}
            ${p.publicar && !p.vendido ? '<span class="badge bg-publicado" title="Se ve en la página de equipos">🌐 En la página</span>' : ''}
            ${typeof canjeBadgeHtml === 'function' ? canjeBadgeHtml(p) : ''}
          </div>
        </div>
        <div class="card-bottom">
          <div class="card-price-col">
            <span class="card-price">${isUSD
              ? `U$D ${p.precioUSD.toLocaleString('es-AR')}${p.precio ? `<span class="card-usd">≈ $${p.precio.toLocaleString('es-AR')}</span>` : ''}`
              : p.precio ? '$ ' + p.precio.toLocaleString('es-AR') + (usdVal ? `<span class="card-usd">U$D ${usdVal.toLocaleString('es-AR')}</span>` : '') : '—'
            }</span>
            ${!p.vendido && p.precio ? buildPriceChips(p.precio) : ''}
          </div>
          <div class="card-meta">
            ${p.imei ? `<span class="card-imei">🔑 ${esc(p.imei)}</span>` : ''}
            ${dateLabel}
            ${pagoBadge}
          </div>
        </div>
      </div>`;
  };
  if (typeof listaPorTandas === 'function') listaPorTandas(listEl, filtered, _pintarEq);
  else listEl.innerHTML = filtered.map(_pintarEq).join('');
}

function esc(s) {
  return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// ── Formulario ────────────────────────────────────────────
function openForm(id) {
  if (typeof tpFrenar === 'function' && tpFrenar('stock', id ? 'editar equipos' : 'cargar equipos')) return;
  editingId = id || null;
  const t = document.getElementById('form-title');
  const btnM = document.getElementById('btn-moneda');
  const helper = document.getElementById('fi-precio-helper');
  monedaMode = 'ars';
  if (id) {
    const p = STOCK.find(x => x.id === id);
    if (!p) return;
    t.textContent = '✏️ Editar Equipo';
    document.getElementById('fi-marca').value     = p.marca         || '';
    document.getElementById('fi-modelo').value    = p.modelo        || '';
    document.getElementById('fi-estado').value    = p.estado        || '';
    document.getElementById('fi-storage').value   = p.almacenamiento|| '';
    document.getElementById('fi-ram').value       = p.ram           || '';
    document.getElementById('fi-imei').value      = p.imei          || '';
    document.getElementById('fi-notas').value     = p.notas         || '';
    document.getElementById('fi-ubicacion').value = p.ubicacion     || '';
    document.getElementById('fi-bateria').value   = p.bateria       || '';
    if (document.getElementById('fi-costo'))    document.getElementById('fi-costo').value    = p.costo || '';
    if (document.getElementById('fi-garantia')) document.getElementById('fi-garantia').value = p.garantiaMeses || '0';
    _updateBateriaVisibility(p.marca || '');
    if (typeof catFormCargar === 'function') catFormCargar(p);
    // Restaurar modo USD si el equipo fue cargado en dólares
    if (p.moneda === 'usd' && p.precioUSD) {
      monedaMode = 'usd';
      document.getElementById('fi-precio').value = p.precioUSD;
      if (btnM) { btnM.textContent = 'USD $'; btnM.classList.add('btn-moneda--usd'); }
      if (helper) helper.textContent = dolarBlue ? `Cotización: $${dolarBlue.toLocaleString('es-AR')} (blue)` : 'Cotización no disponible';
    } else {
      document.getElementById('fi-precio').value = p.precio || '';
      if (btnM) { btnM.textContent = 'ARS $'; btnM.classList.remove('btn-moneda--usd'); }
      if (helper) helper.textContent = '';
    }
  } else {
    t.textContent = '📱 Agregar Equipo';
    ['fi-marca','fi-modelo','fi-precio','fi-imei','fi-notas'].forEach(fid => { document.getElementById(fid).value = ''; });
    document.getElementById('fi-estado').value    = '';
    document.getElementById('fi-storage').value   = '';
    document.getElementById('fi-ram').value       = '';
    document.getElementById('fi-ubicacion').value = '';
    document.getElementById('fi-bateria').value   = '';
    if (document.getElementById('fi-costo'))    document.getElementById('fi-costo').value = '';
    if (document.getElementById('fi-garantia')) document.getElementById('fi-garantia').value = '0';
    _updateBateriaVisibility('');
    if (typeof catFormCargar === 'function') catFormCargar(null);
    if (btnM) { btnM.textContent = 'ARS $'; btnM.classList.remove('btn-moneda--usd'); }
    if (helper) helper.textContent = '';
  }
  document.getElementById('form-modal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  _blockFormClose = true;
  setTimeout(() => { _blockFormClose = false; }, 400);
  setTimeout(() => document.getElementById('fi-marca').focus(), 300);
}

// Reimprimir la etiqueta de un equipo (la del lote sale sola al cargarlo)
// Los equipos no nacen con código: se los asigna acá, la primera vez que se
// les imprime una etiqueta. Sin código la etiqueta tendría que llevar el IMEI
// en barras, que es el doble de fino y la cámara no lo lee.
// Devuelve la lista con el código ya puesto.
async function asegurarCodigosStock(lista) {
  const sin = lista.filter(p => !String(p.codigo || '').trim());
  if (!sin.length) return lista;
  try {
    const codigos = await tpReservarCodigos(db, sin.length, tpMaxCodigoLocal(STOCK));
    const batch = db.batch();
    sin.forEach((p, i) => {
      p.codigo = codigos[i];                                   // para imprimir ya
      batch.update(db.collection('stock').doc(p.id), { codigo: codigos[i] });
    });
    await batch.commit();
  } catch (e) {
    console.error('asegurarCodigosStock:', e);
    toast('No se pudo asignar el código: la etiqueta sale con el IMEI', 'error');
  }
  return lista;
}

async function etiquetaDe(id) {
  const p = STOCK.find(x => x.id === id);
  if (!p) return;
  if (typeof printEtiquetas !== 'function') { toast('No se puede imprimir desde acá', 'error'); return; }
  // printEtiquetas le asigna el código si le falta, sin perder el toque (si se
  // esperaba acá, el navegador bloqueaba la ventana de impresión)
  printEtiquetas([p]);
}

function closeForm() {
  if (typeof arrFormCerrado === 'function') arrFormCerrado();
  document.getElementById('form-modal').classList.add('hidden');
  document.body.style.overflow = '';
  editingId = null;
}

async function savePhone() {
  if (typeof tpFrenar === 'function' && tpFrenar('stock', 'cargar o editar equipos')) return;
  // Conversión USD→ARS si corresponde
  if (monedaMode === 'usd') {
    const usdVal = parseFloat(document.getElementById('fi-precio').value) || 0;
    if (!usdVal) { toast('Ingresá un precio en dólares', 'error'); return; }
    window._precioUSD = usdVal;
    document.getElementById('fi-precio').value = dolarBlue ? Math.round(usdVal * dolarBlue) : 0;
  } else {
    window._precioUSD = null;
  }

  // Se guarda con la forma única de la marca ("iphone" → "iPhone")
  const marca     = _mc(document.getElementById('fi-marca').value.trim());
  const modelo    = document.getElementById('fi-modelo').value.trim();
  const estado    = document.getElementById('fi-estado').value;
  const precio    = parseInt(document.getElementById('fi-precio').value) || 0;
  const storage   = document.getElementById('fi-storage').value;
  const ram       = document.getElementById('fi-ram').value;
  const imei      = document.getElementById('fi-imei').value.trim();
  const notas     = document.getElementById('fi-notas').value.trim();
  const ubicacion = document.getElementById('fi-ubicacion').value;
  const costo     = parseInt(document.getElementById('fi-costo')?.value) || 0;
  const garantiaMeses = parseInt(document.getElementById('fi-garantia')?.value) || 0;

  if (!marca) { toast('Ingresá la marca', 'error'); return; }
  if (!modelo) { toast('Ingresá el modelo', 'error'); return; }
  // Un IMEI mal cargado se arrastra a la garantía y al comprobante
  if (typeof imeiConfirmar === 'function' && !imeiConfirmar(imei, 'IMEI')) return;
  if (!estado) { toast('Seleccioná el estado', 'error'); return; }
  if (!precio || precio <= 0) { toast('Ingresá un precio válido', 'error'); return; }
  // Si va a la página pública, el precio lo ve cualquiera: un número que no
  // cierra se pregunta antes de publicarlo.
  if (typeof catConfirmarPublicacion === 'function'
      && !catConfirmarPublicacion(precio, window._precioUSD !== null)) return;
  if (imei && !/^\d{15}$/.test(imei)) { toast('El IMEI debe tener 15 dígitos', 'error'); return; }

  const saveBtn = document.getElementById('form-save');
  if (saveBtn) saveBtn.disabled = true;

  try {
    // BUG-FIX: chequeo de IMEI duplicado en Firestore (no solo array local)
    if (imei) {
      const dupSnap = await db.collection('stock').where('imei', '==', imei).limit(2).get();
      const dup = dupSnap.docs.find(d => d.id !== editingId);
      if (dup) { toast('Ya existe un equipo con ese IMEI', 'error'); return; }
    }

    const bateria  = parseInt(document.getElementById('fi-bateria').value) || null;
    const esUSD    = window._precioUSD !== null;
    const precioUSD = window._precioUSD;
    window._precioUSD = null;
    monedaMode = 'ars';

    if (editingId) {
      const existing = STOCK.find(x => x.id === editingId);
      if (!existing) { closeForm(); return; }
      const upd = { ...existing, marca, modelo, estado, precio, almacenamiento: storage, ram, imei, notas, ubicacion };
      if (bateria) upd.bateria = bateria; else delete upd.bateria;
      if (esUSD) { upd.precioUSD = precioUSD; upd.moneda = 'usd'; }
      else { delete upd.precioUSD; upd.moneda = 'ars'; }
      // Costo y garantía
      if (costo > 0) upd.costo = costo; else delete upd.costo;
      if (garantiaMeses > 0) upd.garantiaMeses = garantiaMeses; else delete upd.garantiaMeses;
      // Página pública: publicar, color, detalles, "consultar precio"
      if (typeof catFormCampos === 'function') Object.assign(upd, catFormCampos());
      // BUG-FIX: await + try/catch
      await db.collection('stock').doc(editingId).set(upd);
      if (typeof catSubirPendientes === 'function') catSubirPendientes(editingId);
      toast('Equipo actualizado ✅', 'success');
    } else {
      const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const newDoc = {
        id, marca, modelo, estado, precio,
        almacenamiento: storage, ram, imei, notas, ubicacion,
        fecha: new Date().toISOString(),
        vendido: false,
        _sourceDevice: (typeof getDeviceId === 'function') ? getDeviceId() : null,
      };
      if (bateria) newDoc.bateria = bateria;
      if (esUSD) { newDoc.precioUSD = precioUSD; newDoc.moneda = 'usd'; }
      if (costo > 0) newDoc.costo = costo;
      if (garantiaMeses > 0) newDoc.garantiaMeses = garantiaMeses;
      if (typeof catFormCampos === 'function') Object.assign(newDoc, catFormCampos());
      await db.collection('stock').doc(id).set(newDoc);
      if (typeof catSubirPendientes === 'function') catSubirPendientes(id);
      if (typeof movStock === 'function') movStock({ tipo: 'equipo', id, doc: newDoc, cant: 1, motivo: 'alta' });   // 📜 registro
      // Si venía de 🔧 Equipos para arreglar, sale de esa lista
      if (typeof arrALaVentaGuardado === 'function') arrALaVentaGuardado(id);
      toast('Equipo agregado al stock ✅', 'success');
      // 📨 Aviso Telegram: equipo cargado para la venta
      if (typeof tgNotify === 'function') {
        const specsTg = [storage, ram ? ram + ' RAM' : '', bateria ? '🔋' + bateria + '%' : ''].filter(Boolean).join(' · ');
        const precioTg = esUSD
          ? `u$${(precioUSD || 0).toLocaleString('es-AR')}${precio ? ` (≈ ${tgMonto(precio)})` : ''}`
          : tgMonto(precio);
        const lineas = [
          `🆕 <b>Equipo cargado para venta</b>`,
          `${esc(marca)} ${esc(modelo)}${specsTg ? ' · ' + esc(specsTg) : ''} · ${esc(estado || '')}`,
          `💵 Precio: ${precioTg}${costo > 0 ? ` · Costo: ${tgMonto(costo)} · 📈 Ganancia: ${tgMonto((precio || 0) - costo)}` : ''}`,
        ];
        if (imei) lineas.push(`🔑 IMEI: ${esc(imei)}`);
        const extras = [ubicacion ? '📍 ' + esc(ubicacion) : '', garantiaMeses > 0 ? `🛡️ ${garantiaMeses}m garantía` : ''].filter(Boolean).join(' · ');
        if (extras) lineas.push(extras);
        lineas.push(`🕐 ${tgHora()}`);
        tgNotify(lineas.join('\n'));
      }
    }
    closeForm();
  } catch (e) {
    console.error('savePhone:', e);
    toast('Error al guardar — revisá la conexión', 'error');
  } finally {
    if (saveBtn) saveBtn.disabled = false;
  }
}

// ── Detalle ───────────────────────────────────────────────
function openDetail(id) {
  const p = STOCK.find(x => x.id === id);
  if (!p) return;
  document.getElementById('det-marca').textContent = p.marca;
  document.getElementById('det-modelo').textContent = p.modelo;

  const badgeCls = { Nuevo: 'bg-new', Usado: 'bg-used', Reacondicionado: 'bg-refurb' };
  const specs = [p.almacenamiento, p.ram ? p.ram + ' RAM' : ''].filter(Boolean).join(' · ');
  const fechaIng = p.fecha ? fmtDateTime(p.fecha) : '—';
  const fechaVta = p.fecha_venta ? fmtDateTime(p.fecha_venta) : null;

  document.getElementById('det-body').innerHTML = `
    <div class="det-row">
      <span class="det-label">Estado</span>
      <span class="badge ${badgeCls[p.estado] || ''}">${esc(p.estado)}</span>
    </div>
    <div class="det-row">
      <span class="det-label">Precio efectivo</span>
      <span class="det-val det-price">${p.moneda === 'usd' && p.precioUSD
        ? `U$D ${p.precioUSD.toLocaleString('es-AR')}${p.precio ? ` <small style="color:var(--t2);font-weight:400">(≈ $${p.precio.toLocaleString('es-AR')})</small>` : ''}`
        : '$ ' + (p.precio ? p.precio.toLocaleString('es-AR') : '—')}</span>
    </div>
    ${specs ? `<div class="det-row"><span class="det-label">Specs</span><span class="det-val">${esc(specs)}</span></div>` : ''}
    ${p.bateria ? `<div class="det-row"><span class="det-label">Batería</span><span class="det-val">🔋 ${p.bateria}%</span></div>` : ''}
    ${p.imei ? `<div class="det-row"><span class="det-label">IMEI</span><span class="det-val det-imei">${esc(p.imei)}</span></div>` : ''}
    <div class="det-row">
      <span class="det-label">Ingreso</span>
      <span class="det-val">${fechaIng}</span>
    </div>
    ${fechaVta ? `<div class="det-row"><span class="det-label">Venta</span><span class="det-val">${fechaVta}</span></div>` : ''}
    ${p.vendedor ? `<div class="det-row"><span class="det-label">Vendedor</span><span class="det-val">${esc(p.vendedor)}</span></div>` : ''}
    ${p.forma_pago ? `<div class="det-row"><span class="det-label">Forma de pago</span><span class="det-val">${esc(p.forma_pago)}</span></div>` : ''}
    ${(typeof OWNER_MODE !== 'undefined' && OWNER_MODE && p.costo > 0) ? `
      <div class="det-row owner-only"><span class="det-label">💵 Costo</span><span class="det-val" style="color:#dc2626">$ ${p.costo.toLocaleString('es-AR')}</span></div>
      ${p.precio > 0 ? `<div class="det-row owner-only"><span class="det-label">📊 Ganancia</span><span class="det-val" style="color:#10b981;font-weight:800">$ ${(p.precio - p.costo).toLocaleString('es-AR')} <small style="color:var(--t3);font-weight:400">(${Math.round(((p.precio - p.costo) / p.precio) * 100)}%)</small></span></div>` : ''}
    ` : ''}
    ${p.garantiaMeses > 0 ? `<div class="det-row"><span class="det-label">🛡️ Garantía</span><span class="det-val">${p.garantiaMeses} ${p.garantiaMeses === 1 ? 'mes' : 'meses'}${p.garantiaHasta ? ` <small style="color:var(--t3)">— vence ${fmtDate(p.garantiaHasta)}</small>` : ''}</span></div>` : ''}
    ${p.reservado ? `
      <div class="det-row det-row--full" style="background:rgba(245,158,11,.1);padding:10px 12px;border-radius:10px;border:1px solid rgba(245,158,11,.3)">
        <span class="det-label" style="color:#92400e;font-weight:700">⏳ RESERVADO</span>
        <span class="det-val">${esc(p.reservaCliente || 'Cliente')} · Seña $${(p.reservaSena || 0).toLocaleString('es-AR')}${p.reservaFechaLimite ? ` · Hasta ${fmtDate(p.reservaFechaLimite)}` : ''}</span>
      </div>
    ` : ''}
    ${p.notas ? `<div class="det-row det-row--full"><span class="det-label">Notas</span><span class="det-val">${esc(p.notas)}</span></div>` : ''}
    ${typeof canjeFichaHtml === 'function' ? canjeFichaHtml(p) : ''}
    ${(p.fotos && p.fotos.length) || !p.vendido ? `<div class="det-row det-row--full"><span class="det-label">📷 Fotos</span></div>${typeof buildPhotoGalleryHTML === 'function' ? buildPhotoGalleryHTML(p) : ''}` : ''}
    ${!p.vendido && p.precio ? buildPriceTable(p.precio) : ''}
    ${p.vendido ? '<div class="det-sold-badge">VENDIDO</div>' : ''}
  `;

  // Antes eran 8 botones en una sola fila: en el celu los nombres quedaban
  // cortados ("Cop", "His", "Eti", "Edi") y no se sabía cuál era cuál (Alan,
  // 31/10). Ahora: lo principal (vender / reservar) grande arriba, y el resto
  // en mosaicos con el ícono arriba y el nombre entero abajo.
  _detEstilos();
  const histNom = esc(JSON.stringify((p.marca || '') + ' ' + (p.modelo || ''))).replace(/"/g, '&quot;');
  const tile = (ico, txt, onclick, extra) => `<button type="button" class="det-tile${extra ? ' ' + extra : ''}" onclick="${onclick}"><span>${ico}</span>${txt}</button>`;
  document.getElementById('det-actions').innerHTML = `
    <div class="det-acc-main">
      ${!p.vendido ? `<button type="button" class="det-big det-big--vender" onclick="markSold('${p.id}')">💰 Vender</button>`
        : `<button type="button" class="det-big" onclick="markUnsold('${p.id}')">↩️ Reactivar</button>`}
      ${!p.vendido && !p.reservado ? `<button type="button" class="det-big det-big--reservar" onclick="openReservarModal('${p.id}')">⏳ Reservar</button>` : ''}
      ${p.reservado ? `<button type="button" class="det-big det-big--cancelar" onclick="cancelarReserva('${p.id}')">✕ Cancelar reserva</button>` : ''}
    </div>
    <div class="det-acc-grid">
      ${!p.vendido ? tile('🟢', 'WhatsApp', `shareWhatsApp('${p.id}')`) : ''}
      ${!p.vendido ? tile('📲', 'Estado', `eeEstadoDe('${p.id}')`) : ''}
      ${!p.vendido ? tile('✨', 'Historia', `heAbrir('${p.id}')`) : ''}
      ${!p.vendido ? tile('🏷️', 'Etiqueta', `etiquetaDe('${p.id}')`) : ''}
      ${!p.vendido && !p.reservado ? tile('✏️', 'Editar', `closeDetail();openForm('${p.id}')`) : ''}
      ${p.reservado ? tile('📄', 'Comprobante reserva', `printReservaDe('${p.id}')`) : ''}
      ${p.vendido ? tile('📄', 'Comprobante A5', `printVentaTicket('${p.id}','','A5')`) : ''}
      ${p.vendido ? tile('🖨', 'Ticket 80mm', `printVentaTicket('${p.id}','','80mm')`) : ''}
      ${tile('📋', 'Copiar datos', `copyInfo('${p.id}')`)}
      ${tile('📜', 'Historial', `historialStock('equipo','${p.id}', ${histNom})`)}
      ${tile('🗑️', 'Eliminar', `deletePhone('${p.id}')`, 'det-tile--borrar')}
    </div>
  `;

  document.getElementById('detail-modal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

// Estilos de la botonera de la ficha. Viajan con el JS: el CSS se sirve del
// caché y se actualiza atrás, y con el CSS viejo los botones nuevos saldrían
// sin forma la primera vez.
function _detEstilos() {
  if (document.getElementById('det-estilos')) return;
  const st = document.createElement('style');
  st.id = 'det-estilos';
  st.textContent = `
#det-actions.det-actions { display: block; padding: 12px 16px calc(16px + env(safe-area-inset-bottom)); }
.det-acc-main { display: flex; gap: 8px; margin-bottom: 8px; }
.det-big { flex: 1; border: 0; border-radius: 14px; padding: 14px 10px; font-size: 1rem; font-weight: 800; cursor: pointer; background: var(--bg1); color: var(--text); }
.det-big--vender { background: var(--accent); color: #fff; }
.det-big--reservar { background: #fef3c7; color: #92400e; border: 1px solid #fcd34d; }
.det-big--cancelar { background: #fef3c7; color: #92400e; }
.det-big:active, .det-tile:active { transform: scale(.97); }
.det-acc-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(78px, 1fr)); gap: 6px; }
@media (max-width: 560px) { .det-acc-grid { grid-template-columns: repeat(3, 1fr); } }
.det-tile { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; min-height: 60px;
  border: 1px solid var(--border); border-radius: 12px; padding: 8px 4px; background: var(--card); color: var(--text);
  font-size: .74rem; font-weight: 700; line-height: 1.15; text-align: center; white-space: normal; cursor: pointer; }
.det-tile span { font-size: 1.25rem; line-height: 1; }
.det-tile--borrar { color: #dc2626; }
`;
  document.head.appendChild(st);
}

function closeDetail() {
  document.getElementById('detail-modal').classList.add('hidden');
  document.body.style.overflow = '';
}

// ── Filter shortcuts (stats bar clicks) ──────────────────
function filterToInStock() {
  document.getElementById('f-vendido').value = '0';
  debounceRender();
}
function filterToSold() {
  document.getElementById('f-vendido').value = '1';
  debounceRender();
}
function filterToUbicacion(ubi) {
  document.getElementById('f-vendido').value = '0';
  // use search box to filter by ubicacion via keyword isn't ideal;
  // instead set a known-safe text search — but we don't have a ubicacion filter.
  // Workaround: trigger a custom render with ubicacion override via search text:
  // Actually let's just scroll and highlight. Simple: filter by marca reset + set f-marca
  // Best option: store pending ubicacion override and apply in render.
  // For now: use fMarca to filter is wrong. Let's do a quick f-marca='' + search fill:
  _pendingUbiFilter = ubi;
  debounceRender();
}
let _pendingUbiFilter = null;

function toggleStockLowBanner() {
  const list = document.getElementById('stock-lowqty-list');
  const chevron = document.getElementById('stock-lowqty-chevron');
  if (!list) return;
  const isOpen = !list.classList.contains('hidden');
  list.classList.toggle('hidden', isOpen);
  if (chevron) chevron.classList.toggle('open', !isOpen);
}

// El casillero de batería va en TODOS los equipos (antes solo en los iPhone,
// y en un Samsung no había forma de anotarla para el cartel). Alan, 18/11.
function _updateBateriaVisibility() {
  const wrap = document.getElementById('fi-bateria-wrap');
  if (!wrap) return;
  wrap.style.display = '';
}

// Variantes de precio para la tarjeta del equipo (transferencia + cuotas)
function buildPriceChips(precio) {
  if (!precio) return '';
  const f = n => '$' + Math.round(n).toLocaleString('es-AR');
  const transfer = Math.round(precio * (1 + (PRICES.transfer || 0) / 100));
  const c3 = Math.round(precio * (1 + (PRICES.c3 || 0) / 100));
  const c6 = Math.round(precio * (1 + (PRICES.c6 || 0) / 100));
  return `<div class="card-price-variants">
    <span class="cpv"><span class="cpv-lbl">🏦 Transf.</span> <span class="cpv-val">${f(transfer)}</span></span>
    <span class="cpv"><span class="cpv-lbl">3 cuotas</span> <span class="cpv-val">${f(c3 / 3)}<small>/c</small></span></span>
    <span class="cpv"><span class="cpv-lbl">6 cuotas</span> <span class="cpv-val">${f(c6 / 6)}<small>/c</small></span></span>
  </div>`;
}

function buildPriceTable(precio) {
  if (!precio) return '';
  const fmt = n => '$ ' + Math.round(n).toLocaleString('es-AR');
  const transferTotal = Math.round(precio * (1 + (PRICES.transfer || 0) / 100));
  const c3Total = Math.round(precio * (1 + (PRICES.c3 || 0) / 100));
  const c6Total = Math.round(precio * (1 + (PRICES.c6 || 0) / 100));
  const usd = dolarBlue ? Math.round(precio / dolarBlue) : null;
  return `
    <div class="price-table-wrap">
      <div class="price-table-title">💳 Precios por forma de pago</div>
      <div class="price-table">
        <div class="pt-row pt-efectivo">
          <span class="pt-label">💵 Efectivo</span>
          <span class="pt-value">${fmt(precio)}</span>
        </div>
        <div class="pt-row">
          <span class="pt-label">🏦 Transf. / 1 pago${(PRICES.transfer||0) > 0 ? ' <small>(+'+PRICES.transfer+'%)</small>' : ''}</span>
          <span class="pt-value">${fmt(transferTotal)}</span>
        </div>
        <div class="pt-row">
          <span class="pt-label">📆 3 cuotas${(PRICES.c3||0) > 0 ? ' <small>(+'+PRICES.c3+'%)</small>' : ''}</span>
          <span class="pt-value">${fmt(c3Total / 3)}<span class="pt-sub">/cuota</span></span>
        </div>
        <div class="pt-row">
          <span class="pt-label">📆 6 cuotas${(PRICES.c6||0) > 0 ? ' <small>(+'+PRICES.c6+'%)</small>' : ''}</span>
          <span class="pt-value">${fmt(c6Total / 6)}<span class="pt-sub">/cuota</span></span>
        </div>
        ${usd !== null ? `<div class="pt-row pt-usd">
          <span class="pt-label">💲 Dólares <span class="pt-sub">(blue ${dolarBlue.toLocaleString('es-AR')})</span></span>
          <span class="pt-value">U$S ${usd.toLocaleString('es-AR')}</span>
        </div>` : ''}
      </div>
    </div>`;
}

const TZ = 'America/Argentina/Buenos_Aires';
function fmtDateTime(iso) {
  return new Date(iso).toLocaleString('es-AR', {
    timeZone: TZ,
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit'
  });
}
function fmtDate(iso) {
  return new Date(iso).toLocaleDateString('es-AR', {
    timeZone: TZ, day: '2-digit', month: 'short', year: 'numeric'
  });
}

// ── WhatsApp ──────────────────────────────────────────────
function shareWhatsApp(id) {
  const p = STOCK.find(x => x.id === id);
  if (!p) return;
  const specs  = [p.almacenamiento, p.ram ? p.ram + ' RAM' : ''].filter(Boolean).join(' / ');
  const precio = p.precio ? '$ ' + p.precio.toLocaleString('es-AR') : '—';
  const tpl = WA_TEMPLATES.stock ||
    '📱 *{marca} {modelo}*\n{specs}\n✅ Estado: {estado}\n💰 Precio: {precio}\n\n_Consultá disponibilidad_ 👋';
  const msg = tpl
    .replace(/{marca}/g, p.marca || '')
    .replace(/{modelo}/g, p.modelo || '')
    .replace(/{specs}/g, specs ? '💾 ' + specs : '')
    .replace(/{estado}/g, p.estado || '')
    .replace(/{precio}/g, precio)
    // Al cliente no le va lo interno (qué se le arregló, de dónde vino)
    .replace(/{notas}/g, typeof tpNotasCliente === 'function' ? tpNotasCliente(p.notas) : (p.notas || ''));
  waAbrir('https://wa.me/?text=' + encodeURIComponent(msg));
}

// ── Copiar info ───────────────────────────────────────────
function copyInfo(id) {
  const p = STOCK.find(x => x.id === id);
  if (!p) return;
  const specs = [p.almacenamiento, p.ram ? p.ram + ' RAM' : ''].filter(Boolean).join(' / ');
  let text = `${p.marca} ${p.modelo}`;
  if (specs) text += ` - ${specs}`;
  if (p.estado) text += ` - ${p.estado}`;
  text += ` - $${(p.precio || 0).toLocaleString('es-AR')}`;
  if (navigator.clipboard) {
    navigator.clipboard.writeText(text).then(() => { toast('Info copiada al portapapeles', 'success'); }).catch(() => toast('No se pudo copiar', 'error'));
  } else { toast('Tu navegador no soporta copiar', 'error'); }
}

// ── Acciones ──────────────────────────────────────────────
// Un usado de canje se frena antes de venderlo: espera, IMEI y bloqueado (canje.js)
function markSold(id) {
  const p = STOCK.find(x => x.id === id);
  if (p && typeof canjeAntesDeVender === 'function' && !canjeAntesDeVender(p)) return;
  openSellModal(id);
}

async function markUnsold(id) {
  const p = STOCK.find(x => x.id === id);
  if (!p) return;
  // BUG-FIX: revertir movimiento de caja asociado
  let revertedCaja = false;
  try {
    const movs = await db.collection('caja_movimientos').where('stockId', '==', id).get();
    if (!movs.empty) {
      const ok = confirm(
        `Este equipo tiene ${movs.size} movimiento(s) en caja por la venta.\n\n¿Eliminar también el movimiento de caja al reactivar?`
      );
      if (ok) {
        const batch = db.batch();
        movs.docs.forEach(d => batch.delete(d.ref));
        await batch.commit();
        revertedCaja = true;
      }
    }
  } catch (e) { console.error('markUnsold revert caja:', e); }

  const updated = { ...p, vendido: false };
  delete updated.fecha_venta;
  delete updated.vendedor;
  delete updated.forma_pago;
  delete updated.garantiaHasta;
  try {
    await db.collection('stock').doc(id).set(updated);
    if (typeof movStock === 'function') movStock({ tipo: 'equipo', id, doc: p, cant: 1, motivo: 'reactivado', detalle: revertedCaja ? 'con la venta anulada en caja' : '' });
    closeDetail();
    toast(revertedCaja ? 'Reactivado · caja revertida ✅' : 'Reactivado al stock ✅', 'success');
  } catch (e) {
    console.error('markUnsold:', e);
    toast('Error al reactivar', 'error');
  }
}

async function deletePhone(id) {
  if (typeof tpFrenar === 'function' && tpFrenar('borrar', 'borrar equipos')) return;
  const p = STOCK.find(x => x.id === id);
  if (!p) return;
  if (!confirm('¿Eliminar ' + p.marca + ' ' + p.modelo + '?')) return;
  // BUG-FIX: si está vendido y tiene mov en caja, ofrecer revertir
  let revertedCaja = false;
  try {
    if (p.vendido) {
      const movs = await db.collection('caja_movimientos').where('stockId', '==', id).get();
      if (!movs.empty) {
        const ok = confirm(`El equipo tiene ${movs.size} movimiento(s) en caja.\n\n¿Eliminar también esos movimientos?`);
        if (ok) {
          const batch = db.batch();
          movs.docs.forEach(d => batch.delete(d.ref));
          await batch.commit();
          revertedCaja = true;
        }
      }
    }
    await db.collection('stock').doc(id).delete();
    // Uno vendido ya no estaba en el stock: borrarlo no saca nada
    if (typeof movStock === 'function') movStock({ tipo: 'equipo', id, doc: p, cant: p.vendido ? 0 : -1, motivo: 'baja', detalle: p.vendido ? 'ya estaba vendido' : '' });
    // Las fotos del equipo se borran de Storage con él
    if (typeof catBorrarFotosDe === 'function') catBorrarFotosDe(p);
    closeDetail();
    toast(revertedCaja ? 'Eliminado · caja revertida' : 'Equipo eliminado', 'info');
  } catch (e) {
    console.error('deletePhone:', e);
    toast('Error al eliminar', 'error');
  }
}

// ── Modal Venta ───────────────────────────────────────────
function openSellModal(id) {
  if (typeof tarjetaCargar === 'function') tarjetaCargar();   // 💳 comisión de Getnet al día (1 lectura por sesión)
  pendingSellId = id;
  const selV = document.getElementById('sell-vendedor');
  const selP = document.getElementById('sell-pago');
  selV.innerHTML = SELLERS.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
  selP.innerHTML = PAYMENTS.map(p => `<option value="${esc(p)}">${esc(p)}</option>`).join('');
  // Limpiar el comprador: si no, la próxima venta arrastra los datos del
  // cliente anterior y sale un comprobante a nombre de otra persona.
  ['sell-cli-nombre', 'sell-cli-dni', 'sell-cli-tel'].forEach(fid => {
    const el = document.getElementById(fid);
    if (el) el.value = '';
  });
  document.getElementById('sell-cli-hint')?.classList.add('hidden');
  // 🔄 Plan canje (canje.js): lo que queda por pagar es el precio menos la
  // seña si estaba reservado, y se compara con el stock de esta pantalla
  if (typeof canjeEn === 'function') {
    const p = STOCK.find(x => x.id === id);
    canjeEn({ caja: 'sell-canje', stock: () => STOCK, cli: ['sell-cli-nombre', 'sell-cli-dni'],
      total: () => Math.max(0, (Number(p?.precio) || 0) - (Number(p?.reservaSena) || 0)) });
  }
  // 💳 Varias formas de pago (pagos-varios.js): la principal se lleva lo que
  // falta (lo que queda por pagar, menos el equipo que deja si hay canje)
  if (typeof pvMontar === 'function') {
    const p = STOCK.find(x => x.id === id);
    pvMontar({ selId: 'sell-pago', boxId: 'sell-pagos-extra', metodos: PAYMENTS,
      cobrado: () => {
        const aPagar = Math.max(0, (Number(p?.precio) || 0) - (Number(p?.reservaSena) || 0));
        const c = (typeof canjeLeer === 'function') ? canjeLeer() : null;
        return c && typeof canjeSaldo === 'function' ? canjeSaldo(aPagar, c.valor) : aPagar;
      } });
  }
  // 🧑‍💼 ¿Quién vendió? y 🌐 ¿dónde? (canal-venta.js). Reemplaza al
  // desplegable de vendedor, para no preguntarlo dos veces.
  if (typeof cvMontar === 'function' && cvMontar('sell', 'sell-canje')) {
    const fgV = selV.closest('.fg'); if (fgV) fgV.style.display = 'none';
  }
  document.getElementById('sell-modal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeSellModal() {
  document.getElementById('sell-modal').classList.add('hidden');
  document.body.style.overflow = '';
  pendingSellId = null;
}

async function confirmSell() {
  const id = pendingSellId;
  if (!id) return;
  if (typeof cvFalta === 'function' && cvFalta('sell')) return;   // 🧑‍💼 quién vendió
  const p          = STOCK.find(x => x.id === id);
  // El nombre tocado en "¿Quién vendió?" es el vendedor (canal-venta.js)
  const vendedor   = (typeof cvLeer === 'function' && cvLeer('sell').vendidoPor) || document.getElementById('sell-vendedor').value;
  let formaPago    = document.getElementById('sell-pago').value;
  const regCaja    = document.getElementById('sell-caja-check')?.checked ?? true;
  // Comprador: opcional. Si no se carga, el comprobante sale como antes.
  const cliNombre  = (document.getElementById('sell-cli-nombre') || {}).value?.trim() || '';
  const cliDni     = (document.getElementById('sell-cli-dni')    || {}).value?.trim() || '';
  const cliTel     = (document.getElementById('sell-cli-tel')    || {}).value?.trim() || '';

  const ahora = new Date().toISOString();

  // 🔄 Plan canje: el celular que deja en parte de pago. A la caja entra solo
  // la diferencia; el usado entra al stock (o a "para arreglar").
  const canje = (typeof canjeLeer === 'function') ? canjeLeer() : null;
  const aPagar = Math.max(0, (Number(p?.precio) || 0) - (Number(p?.reservaSena) || 0));
  if (canje) {
    const err = canjeValidar(canje, aPagar, { nombre: cliNombre, dni: cliDni });
    if (err) { toast(err, 'error'); return; }
    if (canje.imei && typeof imeiConfirmar === 'function' && !imeiConfirmar(canje.imei, 'IMEI del equipo que deja')) return;
    if (!canje.imeiOk && !confirm('🔄 No marcaste que consultaste el IMEI del equipo que deja.\n\nSi resulta robado, el problema es del local. ¿Seguir igual?')) return;
  }
  // 💳 Pagó con varias formas (pagos-varios.js): la principal se lleva lo que
  // falta. En el stock y en el comprobante queda el detalle de cada una.
  let pv = null;
  if (typeof pvHayVarias === 'function' && pvHayVarias()) {
    pv = pvPagos(canje ? canjeSaldo(aPagar, canje.valor) : aPagar, formaPago);
    if (pv.error) { toast(pv.error, 'error'); return; }
  }
  const metodoPrincipal = formaPago;
  if (pv) formaPago = pvTexto(pv.pagos);

  const confirmBtn = document.getElementById('sell-confirm');
  if (confirmBtn) confirmBtn.disabled = true;

  try {
    const batch = db.batch();

    // ── Marcar equipo como vendido ──
    const stockUpdate = {
      vendido: true,
      fecha_venta: ahora,
      vendedor,
      forma_pago: formaPago,
    };
    // Campos NUEVOS, y solo si se cargaron: las ventas viejas no los tienen y
    // el comprobante las imprime igual que siempre.
    if (cliNombre) stockUpdate.clienteNombre = cliNombre;
    if (cliDni)    stockUpdate.clienteDni    = cliDni;
    if (cliTel)    stockUpdate.clienteTel    = cliTel;
    // Garantía: calcular fechaHasta si tiene meses configurados
    if (p?.garantiaMeses > 0) {
      const fHasta = new Date();
      fHasta.setMonth(fHasta.getMonth() + p.garantiaMeses);
      stockUpdate.garantiaHasta = fHasta.toISOString();
    }
    // Un equipo vendido ya no está reservado. Se apaga la bandera pero se
    // deja `reservaSena` y compañía: es el registro de que hubo seña.
    if (p?.reservado) stockUpdate.reservado = false;
    // 🔄 El comprobante (print.js) ya sabe imprimir la permuta
    if (canje) {
      stockUpdate.permuta = [canjeNombre(canje), canje.imei ? 'IMEI ' + canje.imei : ''].filter(Boolean).join(' · ');
      stockUpdate.permutaValor = canje.valor;
      stockUpdate.saldoAbonado = canjeSaldo(aPagar, canje.valor);
    }
    batch.update(db.collection('stock').doc(id), stockUpdate);

    // ── Registrar en caja (si toggle activo y tiene precio) ──
    // Si el equipo venía RESERVADO o de un PLAN AHORRO, esa plata ya entró a
    // la caja el día que la dejó: acá se cobra solo la diferencia. Antes se
    // registraba el precio completo y la seña quedaba contada dos veces.
    let movRefId = null;
    const yaEntregado = Number(p?.reservaSena) || 0;
    const aCobrar = Math.max(0, (Number(p?.precio) || 0) - yaEntregado);
    if (regCaja && aCobrar > 0) {
      const specs = [p.almacenamiento, p.ram ? p.ram + ' RAM' : ''].filter(Boolean).join(' ');
      const desc  = `Venta: ${p.marca} ${p.modelo}${specs ? ' ' + specs : ''}`
                  + (yaEntregado > 0 ? ` (saldo · ya había dejado $${yaEntregado.toLocaleString('es-AR')})` : '')
                  + (canje ? ` · canje: ${canjeNombre(canje)} ($${canje.valor.toLocaleString('es-AR')})` : '');
      const movRef = db.collection('caja_movimientos').doc();
      movRefId = movRef.id;
      // Snapshot del costo para reportar margen real
      const movData = {
        tipo: 'ingreso',
        categoria: 'Venta',
        descripcion: desc,
        // Con canje entra solo la diferencia (lo que se le tomó no es plata)
        monto: canje ? canjeSaldo(aCobrar, canje.valor) : aCobrar,
        metodoPago: metodoPrincipal,
        fecha: todayAR(),
        createdAt: ahora,
        stockId: id,
        vendedor: vendedor || null,
        _sourceDevice: (typeof getDeviceId === 'function') ? getDeviceId() : null,
      };
      if (typeof cvAplicar === 'function') cvAplicar(movData, 'sell');   // 🌐 local u online
      // Costo + ganancia (solo si hay costo cargado).
      // La ganancia es la de la venta ENTERA aunque el movimiento sea solo el
      // saldo: la seña ya entró antes sin costo asociado, así que sumando los
      // dos días la plata y el margen cierran.
      if (p.costo > 0) {
        movData.costoARSUnit = p.costo;
        movData.costoARSTotal = p.costo;
        movData.gananciaARS = p.precio - p.costo;
      }
      if (yaEntregado > 0) movData.senaPrevia = yaEntregado;
      // La ganancia de arriba es la del equipo a su precio entero: el usado
      // que entra queda como mercadería, con su costo en el stock
      if (canje) {
        movData.montoEquipo = p.precio;
        movData.montoCanje  = canje.valor;
        movData.canje = { equipo: canjeNombre(canje), imei: canje.imei || '', valor: canje.valor, destino: canje.destino };
      }
      if (pv && typeof pvAplicar === 'function') pvAplicar(movData, pv.pagos);   // 💳 varias formas de pago
      if (typeof tarjetaAplicar === 'function') tarjetaAplicar(movData);   // 💳 lo que se queda Getnet (solo la parte con tarjeta)
      batch.set(movRef, movData);
    }

    // BUG-FIX: log de actividad dentro del batch (atomicidad)
    const actRef = db.collection('actividad').doc();
    batch.set(actRef, {
      tipo: 'venta',
      desc: `Venta: ${p.marca} ${p.modelo}${p.almacenamiento ? ' '+p.almacenamiento : ''} — $${(p.precio||0).toLocaleString('es-AR')}`,
      tecnico: vendedor || null,
      repairId: null,
      extra: { stockId: id, precio: p.precio, formaPago, marca: p.marca, modelo: p.modelo, movId: movRefId },
      fecha: ahora,
    });

    // BUG-FIX: await + propagación de error (no swallow silencioso)
    await batch.commit();
    if (typeof movStock === 'function') movStock({ tipo: 'equipo', id, doc: p, cant: -1, motivo: 'venta', movId: movRefId,
      detalle: [formaPago, cliNombre].filter(Boolean).join(' · ') });

    // El comprador va al CRM, igual que en la venta desde la caja. Fuera del
    // batch a propósito: si falla, la venta ya quedó registrada igual.
    if (cliTel && typeof upsertCliente === 'function') {
      upsertCliente({ tlf: cliTel, nombre: cliNombre, dni: cliDni })
        .catch(e => console.warn('upsertCliente (venta stock):', e));
    }

    // 🔄 El usado que dejó: al stock o a "para arreglar". Después de la venta,
    // así si falla la venta no se pierde (se carga a mano)
    let canjeDonde = '';
    if (canje) {
      try {
        const r = await canjeGuardarEquipo(canje, { nombre: cliNombre, dni: cliDni, tel: cliTel }, `${p.marca || ''} ${p.modelo || ''}`.trim());
        canjeDonde = r.donde === 'arreglo' ? ' · 🔧 el usado quedó en "Para arreglar"' : ' · 📱 el usado entró al stock';
        if (r.fotos) canjeDonde += ` (con ${r.fotos} foto${r.fotos === 1 ? '' : 's'})`;
      } catch (e) {
        console.error('canje → stock:', e);
        toast('Venta registrada, pero no pude cargar el equipo del canje: cargalo a mano', 'error');
      }
    }

    closeSellModal();
    closeDetail();
    toast((regCaja ? 'Venta registrada en caja ✅' : 'Venta registrada ✅') + canjeDonde, 'success');
    // 🧾 Ofrecer comprobante de venta (con garantía) para el cliente
    if (typeof printVentaTicket === 'function') {
      setTimeout(() => {
        // Pregunta qué imprimir: original, copia, las dos o nada (print.js)
        printVentaTicket(id, { ...p, ...stockUpdate }, 'A5');
      }, 350);
    }
    // 📨 Aviso Telegram: equipo del stock vendido (detallado)
    if (typeof tgNotify === 'function') {
      const specsTg = [p.almacenamiento, p.ram ? p.ram + ' RAM' : '', p.bateria ? '🔋' + p.bateria + '%' : ''].filter(Boolean).join(' · ');
      const lineas = [
        `📱 <b>Equipo vendido — ${tgMonto(p.precio)}</b>`,
        `${esc(p.marca)} ${esc(p.modelo)}${specsTg ? ' · ' + esc(specsTg) : ''} · ${esc(p.estado || '')}`,
      ];
      if (p.costo > 0) lineas.push(`Costo ${tgMonto(p.costo)} · 📈 <b>Ganancia ${tgMonto((p.precio || 0) - p.costo)}</b>`);
      if (p.imei) lineas.push(`🔑 IMEI: ${esc(p.imei)}`);
      if (canje) lineas.push(`🔄 Canje: ${esc(canjeNombre(canje))} tomado en ${tgMonto(canje.valor)} · pagó ${tgMonto(canjeSaldo(aPagar, canje.valor))}`);
      if (p.garantiaMeses > 0) lineas.push(`🛡️ Garantía ${p.garantiaMeses} meses`);
      lineas.push(`💳 ${esc(formaPago || '—')}${regCaja ? '' : ' ⚠️ (sin registrar en caja)'} · 👤 ${esc(vendedor || '—')} · 🕐 ${tgHora()}`);
      tgNotify(lineas.join('\n'));
    }
  } catch (e) {
    console.error('confirmSell:', e);
    toast('Error al registrar la venta — intentá de nuevo', 'error');
  } finally {
    if (confirmBtn) confirmBtn.disabled = false;
  }
}

// ══════════════════════════════════════════
//  F10 — Reservar equipo
// ══════════════════════════════════════════
let pendingReservaId = null;

function openReservarModal(id) {
  pendingReservaId = id;
  // Reset form
  document.getElementById('rsv-cliente').value = '';
  document.getElementById('rsv-tlf').value = '';
  document.getElementById('rsv-sena').value = '';
  // Default: 7 días desde hoy
  const d = new Date();
  d.setDate(d.getDate() + 7);
  document.getElementById('rsv-fecha').value = d.toISOString().slice(0, 10);
  document.getElementById('rsv-caja-check').checked = true;

  document.getElementById('reservar-modal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  setTimeout(() => document.getElementById('rsv-cliente').focus(), 200);
}

function closeReservarModal() {
  document.getElementById('reservar-modal').classList.add('hidden');
  document.body.style.overflow = '';
  pendingReservaId = null;
}

async function confirmReserva() {
  const id = pendingReservaId;
  if (!id) return;
  const p = STOCK.find(x => x.id === id);
  if (!p) return;

  const cliente = document.getElementById('rsv-cliente').value.trim();
  const tlf     = document.getElementById('rsv-tlf').value.trim();
  const sena    = parseInt(document.getElementById('rsv-sena').value) || 0;
  const fechaLimite = document.getElementById('rsv-fecha').value;
  const regCaja = document.getElementById('rsv-caja-check').checked;

  if (!cliente) { toast('Ingresá el nombre del cliente', 'error'); return; }

  try {
    const ahora = new Date().toISOString();
    // Número de reserva correlativo, igual que el N° de orden de las
    // reparaciones: el cliente se lleva un papel que tiene que poder citar.
    let reservaNro = null;
    try {
      const metaRef = db.collection('config').doc('reservasMeta');
      await db.runTransaction(async t => {
        const meta = await t.get(metaRef);
        reservaNro = meta.exists ? (meta.data().nextReservaNum || 1) : 1;
        t.set(metaRef, { nextReservaNum: reservaNro + 1 }, { merge: true });
      });
    } catch (e) { console.warn('nro de reserva:', e); }

    const batch = db.batch();

    // 1) Marcar equipo como reservado
    const stockUpd = {
      reservado: true,
      reservaCliente: cliente,
      reservaTelefono: tlf || null,
      reservaSena: sena,
      reservaFechaLimite: fechaLimite || null,
      reservaCreadaEn: ahora,
      reservaNro,
      reservaVendedor: localStorage.getItem('cajaVendedor') || null,
    };
    batch.update(db.collection('stock').doc(id), stockUpd);

    // 2) Si hay seña > 0 y se quiere registrar en caja → crear movimiento
    if (regCaja && sena > 0) {
      const movRef = db.collection('caja_movimientos').doc();
      batch.set(movRef, {
        tipo: 'ingreso',
        categoria: 'Seña venta',
        descripcion: `Seña ${p.marca} ${p.modelo} — ${cliente}`,
        monto: sena,
        metodoPago: 'Efectivo',
        fecha: todayAR(),
        createdAt: ahora,
        stockId: id,
        esSena: true,
        senaTipo: 'venta',
        _sourceDevice: (typeof getDeviceId === 'function') ? getDeviceId() : null,
      });
    }

    // 3) Log
    const actRef = db.collection('actividad').doc();
    batch.set(actRef, {
      tipo: 'reserva',
      desc: `Reserva: ${p.marca} ${p.modelo} — ${cliente}${sena > 0 ? ' · seña $' + sena.toLocaleString('es-AR') : ''}`,
      tecnico: null,
      extra: { stockId: id, cliente, sena, fechaLimite },
      fecha: ahora,
    });

    await batch.commit();
    if (typeof movStock === 'function') movStock({ tipo: 'equipo', id, doc: p, cant: 0, motivo: 'reserva', detalle: cliente + (sena > 0 ? ' · seña $' + sena.toLocaleString('es-AR') : '') });
    closeReservarModal();
    closeDetail();
    toast('⏳ Equipo reservado para ' + cliente, 'success');
    // El comprobante es lo que le queda al cliente para reclamar la seña
    if (typeof printReserva === 'function') {
      setTimeout(() => {
        if (confirm('📄 ¿Imprimir el comprobante de reserva?\n\nSalen dos hojas A5: original para el cliente y copia para el negocio.')) {
          printReserva({
            nro: reservaNro,
            cliente: { nombre: cliente, tlf },
            equipo: { marca: p.marca, modelo: p.modelo, imei: p.imei,
                      almacenamiento: p.almacenamiento, color: p.color,
                      estado: p.estado, bateria: p.bateria },
            precio: Number(p.precio) || 0,
            sena, fechaLimite,
            vendedor: stockUpd.reservaVendedor || '',
          });
        }
      }, 300);
    }
  } catch (e) {
    console.error('confirmReserva:', e);
    toast('Error al reservar', 'error');
  }
}

// Comprobante A5 de la reserva (original + copia). Se puede reimprimir
// cuantas veces haga falta desde el detalle del equipo.
function printReservaDe(id) {
  const p = STOCK.find(x => x.id === id);
  if (!p) return;
  if (typeof printReserva !== 'function') { toast('No se pudo abrir el comprobante', 'error'); return; }
  printReserva({
    nro: p.reservaNro || null,
    cliente: { nombre: p.reservaCliente || '', tlf: p.reservaTelefono || '', dni: p.reservaDni || '' },
    equipo: {
      marca: p.marca, modelo: p.modelo, imei: p.imei,
      almacenamiento: p.almacenamiento, color: p.color,
      estado: p.estado, bateria: p.bateria,
    },
    precio: Number(p.precio) || 0,
    sena: Number(p.reservaSena) || 0,
    fechaLimite: p.reservaFechaLimite || null,
    vendedor: p.reservaVendedor || '',
  });
}

async function cancelarReserva(id) {
  const p = STOCK.find(x => x.id === id);
  if (!p) return;
  let mensaje = `¿Cancelar reserva de ${p.marca} ${p.modelo}?`;
  if (p.reservaSena > 0) {
    mensaje += `\n\nSe revertirá la seña de $${p.reservaSena.toLocaleString('es-AR')} en caja (si fue registrada).`;
  }
  if (!confirm(mensaje)) return;

  try {
    const batch = db.batch();
    batch.update(db.collection('stock').doc(id), {
      reservado: firebase.firestore.FieldValue.delete(),
      reservaCliente: firebase.firestore.FieldValue.delete(),
      reservaTelefono: firebase.firestore.FieldValue.delete(),
      reservaSena: firebase.firestore.FieldValue.delete(),
      reservaFechaLimite: firebase.firestore.FieldValue.delete(),
      reservaCreadaEn: firebase.firestore.FieldValue.delete(),
    });

    // Borrar mov de seña asociado
    const movs = await db.collection('caja_movimientos').where('stockId', '==', id).where('esSena', '==', true).get();
    movs.docs.forEach(d => batch.delete(d.ref));

    await batch.commit();
    if (typeof movStock === 'function') movStock({ tipo: 'equipo', id, doc: p, cant: 0, motivo: 'liberado', detalle: p.reservaCliente || '' });
    closeDetail();
    toast('Reserva cancelada' + (movs.size > 0 ? ' · seña revertida' : ''), 'info');
  } catch (e) {
    console.error('cancelarReserva:', e);
    toast('Error al cancelar reserva', 'error');
  }
}

// ── Modal Estadísticas ────────────────────────────────────
async function openStats() {
  // Las estadísticas son de ventas: sin los vendidos no dicen nada.
  if (!vendidosListos()) { toast('Trayendo las ventas…', 'info'); await cargarVendidos(); }
  currentTab = 'ventas';
  document.getElementById('tab-ventas').classList.add('active');
  document.getElementById('tab-entradas').classList.remove('active');
  renderStatsVentas();
  document.getElementById('stats-modal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeStats() {
  document.getElementById('stats-modal').classList.add('hidden');
  document.body.style.overflow = '';
}

function switchTab(tab) {
  currentTab = tab;
  document.getElementById('tab-ventas').classList.toggle('active', tab === 'ventas');
  document.getElementById('tab-entradas').classList.toggle('active', tab === 'entradas');
  if (tab === 'ventas') renderStatsVentas();
  else renderStatsEntradas();
}

function renderStatsVentas() {
  const now     = new Date();
  const sold    = STOCK.filter(p => p.vendido && p.fecha_venta);
  const inStock = STOCK.filter(p => !p.vendido);
  const totalVentas = sold.reduce((s, p) => s + (p.precio || 0), 0);
  const promedio    = sold.length > 0 ? Math.round(totalVentas / sold.length) : 0;

  // Mes actual vs anterior
  const mesCur  = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
  const prevDate = new Date(now); prevDate.setMonth(prevDate.getMonth() - 1);
  const mesAnterior = prevDate.getFullYear() + '-' + String(prevDate.getMonth() + 1).padStart(2, '0');
  const ventasMes  = sold.filter(p => p.fecha_venta && p.fecha_venta.startsWith(mesCur));
  const ventasPrev = sold.filter(p => p.fecha_venta && p.fecha_venta.startsWith(mesAnterior));
  const totalMes   = ventasMes.reduce((s, p) => s + (p.precio || 0), 0);
  const totalPrev  = ventasPrev.reduce((s, p) => s + (p.precio || 0), 0);

  // Top marcas
  const marcaCount = {};
  sold.forEach(p => { marcaCount[p.marca] = (marcaCount[p.marca] || 0) + 1; });
  const topMarcas = Object.entries(marcaCount).sort((a,b) => b[1]-a[1]).slice(0, 5);

  // Top modelos
  const modelCount = {};
  sold.forEach(p => {
    const k = p.marca + ' ' + p.modelo;
    modelCount[k] = (modelCount[k] || 0) + 1;
  });
  const topModelos = Object.entries(modelCount).sort((a,b) => b[1]-a[1]).slice(0, 5);

  // Vendedores
  const vendCount = {};
  sold.filter(p => p.vendedor).forEach(p => { vendCount[p.vendedor] = (vendCount[p.vendedor] || 0) + 1; });
  const topVend = Object.entries(vendCount).sort((a,b) => b[1]-a[1]);

  // Formas de pago
  const pagoCount = {};
  sold.filter(p => p.forma_pago).forEach(p => { pagoCount[p.forma_pago] = (pagoCount[p.forma_pago] || 0) + 1; });
  const topPagos = Object.entries(pagoCount).sort((a,b) => b[1]-a[1]);

  // Por mes
  const byMonth = {};
  sold.forEach(p => {
    const d = new Date(p.fecha_venta);
    const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    const lbl = d.toLocaleDateString('es-AR', { month: 'long', year: 'numeric' });
    if (!byMonth[key]) byMonth[key] = { label: lbl, items: [], total: 0 };
    byMonth[key].items.push(p);
    byMonth[key].total += p.precio || 0;
  });
  const keys = Object.keys(byMonth).sort().reverse();
  const bestMonth = keys.reduce((best, k) => !best || byMonth[k].total > byMonth[best].total ? k : best, null);

  const diff = totalPrev > 0 ? Math.round(((totalMes - totalPrev) / totalPrev) * 100) : null;

  let html = `
    <div class="ss-grid">
      <div class="ss-card"><div class="ss-num">${inStock.length}</div><div class="ss-lbl">En stock</div></div>
      <div class="ss-card"><div class="ss-num">${sold.length}</div><div class="ss-lbl">Total vendidos</div></div>
      <div class="ss-card ss-green"><div class="ss-num">$${totalMes.toLocaleString('es-AR')}</div><div class="ss-lbl">Este mes</div></div>
      <div class="ss-card ss-green"><div class="ss-num">$${totalVentas.toLocaleString('es-AR')}</div><div class="ss-lbl">Total acumulado</div></div>
      ${promedio > 0 ? `<div class="ss-card"><div class="ss-num">$${promedio.toLocaleString('es-AR')}</div><div class="ss-lbl">Precio promedio</div></div>` : ''}
      ${diff !== null ? `<div class="ss-card ${diff >= 0 ? 'ss-green' : ''}"><div class="ss-num" style="color:${diff >= 0 ? 'var(--grn)' : '#ef4444'}">${diff >= 0 ? '+' : ''}${diff}%</div><div class="ss-lbl">vs mes anterior</div></div>` : ''}
      ${bestMonth ? `<div class="ss-card ss-blue"><div class="ss-num" style="font-size:.72rem">$${byMonth[bestMonth].total.toLocaleString('es-AR')}</div><div class="ss-lbl">Mejor mes</div></div>` : ''}
      ${topVend[0] ? `<div class="ss-card ss-blue"><div class="ss-num" style="font-size:.75rem">${esc(topVend[0][0])}</div><div class="ss-lbl">Mejor vendedor</div></div>` : ''}
    </div>`;

  if (topMarcas.length > 0) {
    html += `<h4 class="hist-title" style="margin-top:10px">📊 Top marcas vendidas</h4>`;
    const maxMarca = topMarcas[0][1];
    html += topMarcas.map(([marca, cnt]) => `
      <div class="hist-item">
        <div class="hist-item-info"><div class="hist-item-name">${esc(marca)}</div>
          <div style="height:5px;border-radius:3px;background:#e2e8f0;margin-top:4px;overflow:hidden">
            <div style="height:100%;width:${Math.round(cnt/maxMarca*100)}%;background:var(--acc);border-radius:3px"></div>
          </div>
        </div>
        <span class="badge bg-reparando">${cnt}</span>
      </div>`).join('');
  }

  if (topModelos.length > 0) {
    html += `<h4 class="hist-title" style="margin-top:10px">📱 Modelos más vendidos</h4>`;
    html += topModelos.map(([modelo, cnt], i) => `
      <div class="hist-item">
        <div class="hist-item-info"><div class="hist-item-name">${i+1}. ${esc(modelo)}</div></div>
        <span class="badge bg-entregado">${cnt}</span>
      </div>`).join('');
  }

  if (topPagos.length > 0) {
    html += `<h4 class="hist-title" style="margin-top:10px">💳 Formas de pago</h4>`;
    html += topPagos.map(([pago, cnt]) => `
      <div class="hist-item">
        <div class="hist-item-info"><div class="hist-item-name">${esc(pago)}</div></div>
        <span class="badge bg-reparando">${cnt}</span>
      </div>`).join('');
  }

  html += `<h4 class="hist-title" style="margin-top:12px">📅 Historial mensual</h4>`;
  if (keys.length === 0) {
    html += '<p class="hist-empty">Sin ventas registradas aún 📦</p>';
  } else {
    keys.forEach(k => {
      const m = byMonth[k];
      html += `<div class="hist-month">
        <div class="hist-month-hdr">
          <span class="hist-month-name">${m.label}${k === bestMonth ? ' 🏆' : ''}</span>
          <span class="hist-month-stats">${m.items.length} venta${m.items.length !== 1 ? 's' : ''} · $${m.total.toLocaleString('es-AR')}</span>
        </div>
        ${m.items.map(p => {
          const specs = [p.almacenamiento, p.ram ? p.ram + ' RAM' : ''].filter(Boolean).join(' · ');
          const hora = p.fecha_venta ? fmtDateTime(p.fecha_venta) : '';
          return `<div class="hist-item">
            <div class="hist-item-info">
              <span class="hist-item-name">${esc(p.marca)} ${esc(p.modelo)}</span>
              ${specs ? `<span class="hist-item-specs">${esc(specs)}</span>` : ''}
              <span class="hist-item-meta">${hora}${p.vendedor ? ' · ' + esc(p.vendedor) : ''}${p.forma_pago ? ' · ' + esc(p.forma_pago) : ''}</span>
            </div>
            <span class="hist-item-price">$${(p.precio || 0).toLocaleString('es-AR')}</span>
          </div>`;
        }).join('')}
      </div>`;
    });
  }
  document.getElementById('stats-body').innerHTML = html;
}

function renderStatsEntradas() {
  const byMonth = {};
  STOCK.forEach(p => {
    if (!p.fecha) return;
    const d = new Date(p.fecha);
    const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    const lbl = d.toLocaleDateString('es-AR', { month: 'long', year: 'numeric' });
    if (!byMonth[key]) byMonth[key] = { label: lbl, items: [] };
    byMonth[key].items.push(p);
  });
  const keys = Object.keys(byMonth).sort().reverse();
  const badgeCls = { Nuevo: 'bg-new', Usado: 'bg-used', Reacondicionado: 'bg-refurb' };

  let html = '<h4 class="hist-title">Entradas de equipos por mes</h4>';
  if (keys.length === 0) {
    html += '<p class="hist-empty">Sin entradas registradas 📦</p>';
  } else {
    keys.forEach(k => {
      const m = byMonth[k];
      html += `<div class="hist-month">
        <div class="hist-month-hdr">
          <span class="hist-month-name">${m.label}</span>
          <span class="hist-month-stats">${m.items.length} equipo${m.items.length !== 1 ? 's' : ''}</span>
        </div>
        ${m.items.map(p => {
          const specs = [p.almacenamiento, p.ram ? p.ram + ' RAM' : ''].filter(Boolean).join(' · ');
          const hora = p.fecha ? fmtDateTime(p.fecha) : '';
          return `<div class="hist-item">
            <div class="hist-item-info">
              <span class="hist-item-name">${esc(p.marca)} ${esc(p.modelo)}</span>
              ${specs ? `<span class="hist-item-specs">${esc(specs)}</span>` : ''}
              <span class="hist-item-meta">${hora}</span>
            </div>
            <div style="text-align:right">
              <span class="badge ${badgeCls[p.estado] || ''}" style="font-size:.6rem">${esc(p.estado)}</span>
              <div class="hist-item-price" style="margin-top:3px">$${(p.precio || 0).toLocaleString('es-AR')}</div>
            </div>
          </div>`;
        }).join('')}
      </div>`;
    });
  }
  document.getElementById('stats-body').innerHTML = html;
}

// ── Export / Import ───────────────────────────────────────
function openExport() { document.getElementById('export-modal').classList.remove('hidden'); document.body.style.overflow = 'hidden'; }
function closeExport() { document.getElementById('export-modal').classList.add('hidden'); document.body.style.overflow = ''; }

// ── Backup completo descargable (protegido con PIN de dueño) ──
function downloadBackup() {
  if (typeof requireOwnerPin === 'function') {
    requireOwnerPin(_doDownloadBackup, 'PIN de dueño para descargar el backup');
  } else {
    _doDownloadBackup();
  }
}

async function _doDownloadBackup() {
  if (!db) { toast('Sin conexión a la base', 'error'); return; }
  // caja_movimientos: solo los últimos 12 meses (el resto puede ser mucho)
  const hace12m = new Date(); hace12m.setMonth(hace12m.getMonth() - 12);
  const fecha12m = hace12m.toISOString().slice(0, 10);
  const cols = [
    { name: 'repairs' },
    { name: 'stock' },
    { name: 'productos' },
    { name: 'repuestos' },
    { name: 'clientes' },
    { name: 'caja_movimientos', where: ['fecha', '>=', fecha12m] },
    { name: 'precios_reparaciones' },
    { name: 'caja_dueno_movimientos' },
  ];

  toast('🛟 Generando backup…', 'info');
  const backup = { _meta: { app: 'TechPoint', generado: new Date().toISOString(), version: 1 } };
  let totalDocs = 0;
  try {
    for (const c of cols) {
      // .get() UNA sola vez por colección (nada de listeners) para no gastar cuota
      let q = db.collection(c.name);
      if (c.where) q = q.where(c.where[0], c.where[1], c.where[2]);
      const snap = await q.get();
      backup[c.name] = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      totalDocs += snap.size;
    }
  } catch (e) {
    console.error('backup:', e);
    toast(e?.code === 'resource-exhausted'
      ? '⚠️ Cupo de Firebase agotado, probá más tarde'
      : 'Error generando el backup', 'error');
    return;
  }

  const json = JSON.stringify(backup, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const hoy = new Date().toISOString().slice(0, 10);
  const a = document.createElement('a');
  a.href = url;
  a.download = `backup-techpoint-${hoy}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);

  const mb = (blob.size / 1048576).toFixed(1);
  toast(`✅ Backup descargado — ${totalDocs} registros · ${mb} MB`, 'success');
}

async function exportCSV() {
  if (!vendidosListos()) { toast('Trayendo las ventas…', 'info'); await cargarVendidos(); }
  const headers = ['Marca','Modelo','Estado','Precio','Almacenamiento','RAM','IMEI','Notas','Fecha Ingreso','Vendido','Fecha Venta','Vendedor','Forma de Pago'];
  const rows = STOCK.map(p => [
    p.marca, p.modelo, p.estado, p.precio || 0,
    p.almacenamiento || '', p.ram || '', p.imei || '', p.notas || '',
    p.fecha ? fmtDateTime(p.fecha) : '',
    p.vendido ? 'Sí' : 'No',
    p.fecha_venta ? fmtDateTime(p.fecha_venta) : '',
    p.vendedor || '', p.forma_pago || ''
  ]);
  const csv = [headers, ...rows].map(r => r.map(c => `"${String(c).replace(/"/g,'""')}"`).join(',')).join('\n');
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'stock_celulares_' + new Date().toISOString().slice(0,10) + '.csv' });
  a.click(); URL.revokeObjectURL(a.href);
  closeExport(); toast('Stock exportado como CSV ✅', 'success');
}

function exportJSON() {
  const blob = new Blob([JSON.stringify(STOCK, null, 2)], { type: 'application/json' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'backup_stock_' + new Date().toISOString().slice(0,10) + '.json' });
  a.click(); URL.revokeObjectURL(a.href);
  closeExport(); toast('Backup guardado ✅', 'success');
}

function importJSON(e) {
  const file = e.target.files[0]; if (!file) return;
  const reader = new FileReader();
  reader.onload = ev => {
    try {
      const data = JSON.parse(ev.target.result);
      if (!Array.isArray(data)) throw new Error('Formato inválido');
      if (!confirm(`¿Restaurar ${data.length} equipos? Esto reemplazará el stock actual.`)) return;
      db.collection('stock').get().then(snap => {
                const batch = db.batch();
                snap.docs.forEach(doc => batch.delete(doc.ref));
                data.forEach(p => {
                            const id = p.id || Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
                            batch.set(db.collection('stock').doc(id), { ...p, id });
                });
                return batch.commit();
      }).then(() => {
                closeExport();
                toast(`Stock restaurado: ${data.length} equipos ✅`, 'success');
      }).catch(err => toast('Error al importar: ' + err.message, 'error'));
    } catch (err) { toast('Archivo inválido: ' + err.message, 'error'); }
  };
  reader.readAsText(file, 'UTF-8'); e.target.value = '';
}

// ── Configuración ─────────────────────────────────────────
// Datos del negocio: rellenar el form y guardar mientras se tipea
function _fillBizDataForm() {
  const set = (id, v) => { const el = document.getElementById(id); if (el && el !== document.activeElement) el.value = v || ''; };
  set('biz-dir', BIZ_DATA.dir);
  set('biz-tel', BIZ_DATA.tel);
  set('biz-extra', BIZ_DATA.extra);
}
let _bizDataTimer = null;
function _saveBizDataForm() {
  BIZ_DATA = {
    dir:   document.getElementById('biz-dir')?.value.trim()   || '',
    tel:   document.getElementById('biz-tel')?.value.trim()   || '',
    extra: document.getElementById('biz-extra')?.value.trim() || '',
  };
  clearTimeout(_bizDataTimer);
  _bizDataTimer = setTimeout(saveBizData, 600); // no escribir en Firestore en cada tecla
}

// Cuánto se leyó hoy en este dispositivo, por colección. La idea no es la
// contabilidad exacta (esa está en la consola de Firebase) sino saber a dónde
// apuntar cuando el cupo se llena.
function renderCupoPanel() {
  const el = document.getElementById('cupo-panel');
  if (!el || typeof cupoLeer !== 'function') return;
  const d = cupoLeer();
  const total = cupoTotal(d);
  const filas = Object.entries(d.cols).sort((a, b) => b[1] - a[1]);
  if (!filas.length) { el.innerHTML = '<p class="settings-empty">Todavía no se leyó nada hoy en este dispositivo.</p>'; return; }
  const prom = d.aperturas ? Math.round(total / d.aperturas) : total;
  el.innerHTML = filas.map(([col, n]) => `
      <div class="cupo-row">
        <span class="cupo-col">${esc(col)}</span>
        <span class="cupo-num">${n.toLocaleString('es-AR')}</span>
        <span class="cupo-barra"><i style="width:${Math.max(2, Math.round(n / total * 100))}%"></i></span>
      </div>`).join('') +
    `<div class="cupo-total">
       <b>${total.toLocaleString('es-AR')}</b> lecturas hoy · ${d.aperturas || 1} aperturas ·
       <b>${prom.toLocaleString('es-AR')}</b> por apertura
     </div>`;
}

function cupoReset() {
  try { localStorage.removeItem('cupoLecturas'); } catch {}
  renderCupoPanel();
}

function openSettings() {
  renderCupoPanel();
  renderSettingsSellers();
  renderSettingsPayments();
  renderSettingsPrices();
  updateBizPreview();
  _fillBizDataForm();
  if (typeof updateWaNotifyStatus === 'function') updateWaNotifyStatus();
  if (typeof _syncWaListoPref === 'function') _syncWaListoPref();
  document.getElementById('settings-modal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeSettings() {
  document.getElementById('settings-modal').classList.add('hidden');
  document.body.style.overflow = '';
}

function renderSettingsSellers() {
  const el = document.getElementById('sellers-list');
  if (!SELLERS.length) { el.innerHTML = '<p class="settings-empty">Sin vendedores registrados</p>'; return; }
  el.innerHTML = SELLERS.map((s, i) => `
    <div class="settings-item">
      <span class="settings-item-name">${esc(s)}</span>
      <button class="settings-del-btn" onclick="removeSeller(${i})">🗑️</button>
    </div>`).join('');
}

function renderSettingsPayments() {
  const el = document.getElementById('payments-list');
  if (!PAYMENTS.length) { el.innerHTML = '<p class="settings-empty">Sin medios de pago registrados</p>'; return; }
  el.innerHTML = PAYMENTS.map((p, i) => `
    <div class="settings-item">
      <span class="settings-item-name">${esc(p)}</span>
      <button class="settings-del-btn" onclick="removePayment(${i})">🗑️</button>
    </div>`).join('');
}

function renderSettingsPrices() {
  const inp = document.getElementById('price-transfer');
  if (inp) inp.value = PRICES.transfer ?? 0;
  const inp3 = document.getElementById('price-c3');
  if (inp3) inp3.value = PRICES.c3 ?? DEFAULT_PRICES.c3;
  const inp6 = document.getElementById('price-c6');
  if (inp6) inp6.value = PRICES.c6 ?? 25;

  const dolarInput  = document.getElementById('dolar-blue-input');
  const dolarStatus = document.getElementById('dolar-blue-status');
  const dolarApiLbl = document.getElementById('dolar-blue-api-label');
  const resetBtn    = document.getElementById('dolar-reset-btn');
  const manual      = parseInt(localStorage.getItem('dolarManual')) || 0;
  if (dolarInput)  dolarInput.value = dolarBlue || '';
  if (dolarApiLbl) dolarApiLbl.textContent = manual > 0
    ? 'Manual (API ignorada)'
    : dolarBlue ? 'API: $' + dolarBlue.toLocaleString('es-AR') : 'API: no disponible';
  if (dolarStatus) dolarStatus.textContent = manual > 0
    ? '✏️ Usando cotización manual: $' + manual.toLocaleString('es-AR')
    : dolarBlue ? '🌐 Cotización automática desde dolarapi.com' : '';
  if (resetBtn)    resetBtn.style.display = manual > 0 ? '' : 'none';
}

function savePriceSettings() {
  PRICES.transfer = parseInt(document.getElementById('price-transfer').value) || 0;
  PRICES.c3 = parseInt(document.getElementById('price-c3').value) || 0;
  PRICES.c6 = parseInt(document.getElementById('price-c6').value) || 0;
  savePrices();
  toast('Precios actualizados ✅', 'success');
}

function addSeller() {
  const inp = document.getElementById('new-seller');
  const val = inp.value.trim();
  if (!val) { toast('Ingresá un nombre', 'error'); return; }
  if (SELLERS.includes(val)) { toast('Ya existe ese vendedor', 'error'); return; }
  SELLERS.push(val); saveSellers(); inp.value = '';
  renderSettingsSellers(); toast('Vendedor agregado ✅', 'success');
}

function removeSeller(i) {
  if (!confirm(`¿Eliminar "${SELLERS[i]}"?`)) return;
  SELLERS.splice(i, 1); saveSellers(); renderSettingsSellers();
  toast('Vendedor eliminado', 'info');
}

function addPayment() {
  const inp = document.getElementById('new-payment');
  const val = inp.value.trim();
  if (!val) { toast('Ingresá un medio de pago', 'error'); return; }
  if (PAYMENTS.includes(val)) { toast('Ya existe ese medio de pago', 'error'); return; }
  PAYMENTS.push(val); savePayments(); inp.value = '';
  renderSettingsPayments(); toast('Medio de pago agregado ✅', 'success');
}

function removePayment(i) {
  if (!confirm(`¿Eliminar "${PAYMENTS[i]}"?`)) return;
  PAYMENTS.splice(i, 1); savePayments(); renderSettingsPayments();
  toast('Medio de pago eliminado', 'info');
}

// ── Imagen del negocio ────────────────────────────────────
function handleBizImage(e) {
  const file = e.target.files[0]; if (!file) return;
  const reader = new FileReader();
  reader.onload = ev => {
    BIZ_IMAGE = ev.target.result;
    saveBizImage(); applyBizImage(); updateBizPreview();
    toast('Imagen guardada ✅', 'success');
  };
  reader.readAsDataURL(file); e.target.value = '';
}

function removeBizImage() {
  BIZ_IMAGE = null; saveBizImage(); applyBizImage(); updateBizPreview();
  toast('Imagen eliminada', 'info');
}

function applyBizImage() {
  const hdrImg = document.getElementById('hdr-biz-img');
  const loginImg = document.getElementById('login-biz-img');
  const loginIcon = document.getElementById('login-default-icon');
  if (BIZ_IMAGE) {
    if (hdrImg) { hdrImg.src = BIZ_IMAGE; hdrImg.style.display = 'block'; }
    if (loginImg) { loginImg.src = BIZ_IMAGE; loginImg.style.display = 'block'; }
    if (loginIcon) loginIcon.style.display = 'none';
  } else {
    if (hdrImg) hdrImg.style.display = 'none';
    if (loginImg) loginImg.style.display = 'none';
    if (loginIcon) loginIcon.style.display = '';
  }
}

function updateBizPreview() {
  const preview = document.getElementById('biz-preview');
  const removeBtn = document.getElementById('biz-remove');
  if (!preview) return;
  if (BIZ_IMAGE) {
    preview.innerHTML = `<img src="${BIZ_IMAGE}" class="biz-preview-img" alt="Logo">`;
    if (removeBtn) removeBtn.style.display = '';
  } else {
    preview.innerHTML = '<span class="biz-no-img">Sin imagen cargada</span>';
    if (removeBtn) removeBtn.style.display = 'none';
  }
}

// ── Toast ─────────────────────────────────────────────────

// ── PWA ───────────────────────────────────────────────────
// El ofrecimiento de anclar la app vive en instalar.js, que es el mismo para
// el login, esta pantalla y la caja. Antes estaba acá y por eso el login --
// que es donde el empleado abre el link por primera vez -- no lo ofrecia.
function initPWA() {
  if (typeof tpOfrecerInstalar === 'function') tpOfrecerInstalar();
  else if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}

// Abre la ficha de la reparación con ese N° de orden (el QR de la etiqueta).
// Primero la busca entre las que ya están cargadas; si es vieja (más de 30
// días) la pide a la base: una sola lectura.
// ✅ Lo que pasa al encontrar la reparación de un QR: si está en el taller,
// "Equipo listo" con las fotos (listo-qr.js); si no, la ficha como siempre.
function _repAbrirQr(id) {
  if (typeof lqAbrir === 'function') return lqAbrir(id);
  if (typeof openRepairDetail === 'function') openRepairDetail(id);
}
// `soloFicha`: abrir la ficha común, sin pasar por "Equipo listo" (lo usa
// ?orden=N, el atajo "Oye Siri, buscar orden" — Alan 13/12).
function abrirRepairPorOrden(nOrden, soloFicha) {
  const abrir = id => (soloFicha && typeof openRepairDetail === 'function') ? openRepairDetail(id) : _repAbrirQr(id);
  const listo = () => { try { sessionStorage.removeItem('tpRepQr'); } catch {} };
  const enMemoria = () => (typeof REPAIRS !== 'undefined' ? REPAIRS : []).find(r => Number(r.nOrden) === nOrden);
  let pedida = false;
  const probar = (retry = 0) => {
    const app = document.getElementById('app');
    if (!app || app.classList.contains('app-hidden')) {       // todavía sin sesión
      if (retry < 40) setTimeout(() => probar(retry + 1), 400);
      return;
    }
    if (retry === 0 || typeof REPAIRS === 'undefined' || !REPAIRS.length) {
      if (typeof switchSection === 'function') switchSection('repairs');   // ahí se cargan
    }
    const r = enMemoria();
    if (r && typeof openRepairDetail === 'function') { listo(); abrir(r.id); return; }
    // Ya llegaron las de los últimos 30 días y no está: es más vieja
    if (!pedida && retry >= 6 && typeof db !== 'undefined' && db) {
      pedida = true;
      db.collection('repairs').where('nOrden', '==', nOrden).limit(1).get().then(snap => {
        if (typeof cupoContar === 'function') cupoContar('repairs (QR)', snap.size);
        if (snap.empty) { listo(); toast(`No encontré la reparación N° ${nOrden}`, 'error'); return; }
        const d = snap.docs[0], rep = { id: d.id, ...d.data() };
        if (!enMemoria() && typeof _repHistorial !== 'undefined') { _repHistorial.push(rep); if (typeof _repPintar === 'function') _repPintar(); }
        listo();
        if (typeof openRepairDetail === 'function') abrir(rep.id);
      }).catch(e => { console.error('QR reparación:', e); toast('No se pudo abrir la reparación', 'error'); });
      return;
    }
    if (!pedida && retry < 40) setTimeout(() => probar(retry + 1), 400);
  };
  setTimeout(() => probar(0), 500);
}

// ── URL action handler (?action=nueva-reparacion desde el shortcut de la app) ──
function _handleUrlAction() {
  try {
    const params = new URLSearchParams(location.search);

    // ?section=stock|repairs|repuestos|dash → abrir esa sección (links del sidebar de caja)
    const section = params.get('section');
    if (section && ['dash', 'stock', 'repairs', 'repuestos'].includes(section)) {
      params.delete('section');
      const s = params.toString();
      history.replaceState({}, '', location.pathname + (s ? '?' + s : ''));
      const trySec = (retry = 0) => {
        const app = document.getElementById('app');
        if (typeof switchSection === 'function' && app && !app.classList.contains('app-hidden')) {
          switchSection(section);
        } else if (retry < 15) setTimeout(() => trySec(retry + 1), 400);
      };
      setTimeout(() => trySec(0), 300);
    }

    // ?repair=<id> → abrir esa ficha. Lo usa la campanita desde la caja, que
    // no tiene repairs.js cargado y por eso navega para acá.
    const repairId = params.get('repair');
    if (repairId) {
      params.delete('repair');
      const s2 = params.toString();
      history.replaceState({}, '', location.pathname + (s2 ? '?' + s2 : ''));
      const tryRep = (retry = 0) => {
        const app = document.getElementById('app');
        if (!app || app.classList.contains('app-hidden')) {
          if (retry < 20) setTimeout(() => tryRep(retry + 1), 400);
          return;
        }
        // Entrar a la sección PRIMERO: las reparaciones se cargan recién ahí
        // (cupo). Si esperáramos a que REPAIRS tenga el id sin entrar, no
        // llegaría nunca.
        if (typeof switchSection === 'function') switchSection('repairs');
        if (typeof openRepairDetail === 'function'
            && typeof REPAIRS !== 'undefined' && REPAIRS.some(r => r.id === repairId)) {
          openRepairDetail(repairId);
        } else if (retry < 20) {
          setTimeout(() => tryRep(retry + 1), 400);
        }
      };
      setTimeout(() => tryRep(0), 600);
    }

    // ?r=<N° de orden> → abrir esa ficha. Es el QR de la etiqueta que va
    // pegada al equipo (print.js, etqRepUrl). Si no hay sesión, la app manda
    // al login y esto se perdería: queda guardado 10 minutos y se abre al volver.
    // ?orden=<N° de orden> → lo mismo pero abre la ficha común (el atajo de
    // Siri "buscar orden", Alan 13/12). `?r=` sigue como siempre (el QR).
    let nOrdenQr = parseInt(params.get('r'), 10) || 0, soloFicha = false;
    const nOrdenSiri = parseInt(params.get('orden'), 10) || 0;
    if (!nOrdenQr && nOrdenSiri) { nOrdenQr = nOrdenSiri; soloFicha = true; }
    try {
      if (nOrdenQr && (params.has('r') || params.has('orden'))) {
        sessionStorage.setItem('tpRepQr', JSON.stringify({ n: nOrdenQr, t: Date.now(), ficha: soloFicha }));
        params.delete('r'); params.delete('orden');
        const s3 = params.toString();
        history.replaceState({}, '', location.pathname + (s3 ? '?' + s3 : ''));
      } else {
        const p = JSON.parse(sessionStorage.getItem('tpRepQr') || 'null');
        if (p && p.n && Date.now() - p.t < 10 * 60 * 1000) { nOrdenQr = p.n; soloFicha = !!p.ficha; }
      }
    } catch { /* sin sessionStorage: anda igual si ya hay sesión */ }
    if (nOrdenQr) abrirRepairPorOrden(nOrdenQr, soloFicha);

    const action = params.get('action');
    if (!action) return;
    params.delete('action');
    const newSearch = params.toString();
    history.replaceState({}, '', location.pathname + (newSearch ? '?' + newSearch : ''));
    const tryAct = (retry = 0) => {
      if (action === 'nueva-reparacion') {
        if (typeof openRepairForm === 'function' && document.getElementById('app') && !document.getElementById('app').classList.contains('app-hidden')) {
          openRepairForm();
        } else if (retry < 15) setTimeout(() => tryAct(retry + 1), 400);
      } else if (action === 'control-equipos') {
        // ✅ Control de stock de equipos, abierto desde el menú de la caja
        if (typeof ceAbrir === 'function' && typeof STOCK !== 'undefined' && STOCK.some(p => !p.vendido)) {
          if (typeof switchSection === 'function') switchSection('stock');
          ceAbrir();
        } else if (retry < 15) setTimeout(() => tryAct(retry + 1), 400);
      } else if (action === 'escanear-reparacion') {
        // 📲 Acceso directo "Escanear reparación": la cámara para leer la
        // etiqueta del equipo y pasarlo a Listo con las fotos (listo-qr.js)
        if (typeof repEscanearListo === 'function' && document.getElementById('app') && !document.getElementById('app').classList.contains('app-hidden')) {
          if (typeof switchSection === 'function') switchSection('repairs');
          repEscanearListo();
        } else if (retry < 15) setTimeout(() => tryAct(retry + 1), 400);
      }
    };
    setTimeout(() => tryAct(0), 800);
  } catch (e) { console.error('_handleUrlAction:', e); }
}
_handleUrlAction();

// ── Arranque ──────────────────────────────────────────────
(function() {
  const img = localStorage.getItem(BIZ_KEY);
  if (img) {
    const loginImg = document.getElementById('login-biz-img');
    const loginIcon = document.getElementById('login-default-icon');
    if (loginImg) { loginImg.src = img; loginImg.style.display = 'block'; }
    if (loginIcon) loginIcon.style.display = 'none';
  }
})();

requireAuth().then(u => { if (u) showApp(); });

// ── Toggle moneda (USD/ARS en formulario stock) ───────────
let monedaMode = 'ars';
let _blockFormClose = false;
function toggleMoneda() {
  const btn = document.getElementById('btn-moneda');
  const input = document.getElementById('fi-precio');
  const helper = document.getElementById('fi-precio-helper');
  if (!btn || !input) return;

  if (monedaMode === 'ars') {
    monedaMode = 'usd';
    btn.textContent = 'USD $';
    btn.classList.add('btn-moneda--usd');
    input.placeholder = '450';
    helper.textContent = dolarBlue
      ? `Cotización: $${dolarBlue.toLocaleString('es-AR')} (blue)`
      : 'Cotización no disponible';
    input.value = '';
  } else {
    monedaMode = 'ars';
    btn.textContent = 'ARS $';
    btn.classList.remove('btn-moneda--usd');
    input.placeholder = '85000';
    helper.textContent = '';
    input.value = '';
  }
}

// WA_TEMPLATES declared at top of file (see top of app.js)

function loadWaTemplates() {
  // Carga desde localStorage primero
  try { WA_TEMPLATES = JSON.parse(localStorage.getItem(WA_TEMPLATES_KEY)) || {}; } catch { WA_TEMPLATES = {}; }
  Object.keys(WA_TPL_DEFAULTS).forEach(k => { if (!WA_TEMPLATES[k]) WA_TEMPLATES[k] = WA_TPL_DEFAULTS[k]; });
  // Luego sincroniza desde Firestore.
  // Se copian TODAS las claves del documento, no solo las de WA_TPL_DEFAULTS:
  // los mensajes de las fases se guardan como `fase_<clave>` y antes se
  // grababan bien pero al recargar no volvían, así que cada dispositivo
  // seguía mostrando el texto de fábrica.
  db.collection('config').doc('waTemplates').get().then(doc => {
    if (!doc.exists) return;
    const d = doc.data() || {};
    let updated = false;
    Object.keys(d).forEach(k => {
      if (typeof d[k] === 'string' && d[k]) { WA_TEMPLATES[k] = d[k]; updated = true; }
    });
    if (updated) localStorage.setItem(WA_TEMPLATES_KEY, JSON.stringify(WA_TEMPLATES));
  }).catch(() => {});
}

function openWaTplModal() {
  loadWaTemplates();
  document.getElementById('wt-reparando').value = WA_TEMPLATES.repair_reparando;
  document.getElementById('wt-listo').value     = WA_TEMPLATES.repair_listo;
  document.getElementById('wt-default').value   = WA_TEMPLATES.repair_default;
  document.getElementById('wt-presup').value    = WA_TEMPLATES.repair_presupuesto;
  document.getElementById('wt-stock').value     = WA_TEMPLATES.stock;
  document.getElementById('wt-lista-h').value   = WA_TEMPLATES.lista_header;
  document.getElementById('wt-lista-f').value   = WA_TEMPLATES.lista_footer;
  document.getElementById('wa-tpl-modal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  // close settings modal
  document.getElementById('settings-modal').classList.add('hidden');
}

function closeWaTplModal() {
  document.getElementById('wa-tpl-modal').classList.add('hidden');
  document.body.style.overflow = '';
}

function saveWaTemplates() {
  WA_TEMPLATES.repair_reparando = document.getElementById('wt-reparando').value;
  WA_TEMPLATES.repair_listo     = document.getElementById('wt-listo').value;
  WA_TEMPLATES.repair_default   = document.getElementById('wt-default').value;
  WA_TEMPLATES.repair_presupuesto = document.getElementById('wt-presup').value;
  WA_TEMPLATES.stock            = document.getElementById('wt-stock').value;
  WA_TEMPLATES.lista_header     = document.getElementById('wt-lista-h').value;
  WA_TEMPLATES.lista_footer     = document.getElementById('wt-lista-f').value;
  localStorage.setItem(WA_TEMPLATES_KEY, JSON.stringify(WA_TEMPLATES));
  // Guardar en Firestore
  db.collection('config').doc('waTemplates').set(WA_TEMPLATES, { merge: true }).catch(() => {});
  toast('Templates guardados ✅', 'success');
  closeWaTplModal();
}

function resetWaTemplates() {
  if (!confirm('¿Restablecer estos mensajes a los valores por defecto?')) return;
  // Solo los de esta pantalla. Antes acá se hacía WA_TEMPLATES = {...defaults},
  // que de paso borraba los mensajes de las fases (las claves `fase_*`), que
  // se editan desde la ficha de la reparación y no se ven en este modal.
  Object.assign(WA_TEMPLATES, WA_TPL_DEFAULTS);
  document.getElementById('wt-reparando').value = WA_TEMPLATES.repair_reparando;
  document.getElementById('wt-listo').value     = WA_TEMPLATES.repair_listo;
  document.getElementById('wt-default').value   = WA_TEMPLATES.repair_default;
  document.getElementById('wt-presup').value    = WA_TEMPLATES.repair_presupuesto;
  document.getElementById('wt-stock').value     = WA_TEMPLATES.stock;
  document.getElementById('wt-lista-h').value   = WA_TEMPLATES.lista_header;
  document.getElementById('wt-lista-f').value   = WA_TEMPLATES.lista_footer;
}

// ── Historial de accesos ──────────────────────────────────
async function logAccess() {
  try {
    let ip = '—';
    try {
      const r = await fetch('https://api.ipify.org?format=json');
      ip = (await r.json()).ip || '—';
    } catch(e) {}
    await db.collection('accessLogs').add({
      fecha: new Date().toISOString(),
      ip,
      ua: navigator.userAgent.slice(0, 200),
      // Con varias cuentas, "alguien entró" no alcanza: hace falta quién.
      ...(typeof tpFirma === 'function' ? tpFirma() : {}),
    });
  } catch(e) { /* silent */ }
}

async function openAccessLogModal() {
  document.getElementById('access-log-modal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  document.getElementById('settings-modal').classList.add('hidden');
  const body = document.getElementById('access-log-body');
  body.innerHTML = 'Cargando...';
  try {
    const snap = await db.collection('accessLogs')
      .orderBy('fecha', 'desc').limit(30).get();
    if (snap.empty) {
      body.innerHTML = '<p class="access-empty">Sin registros aún</p>';
      return;
    }
    body.innerHTML = snap.docs.map(d => {
      const data = d.data();
      const fecha = data.fecha
        ? new Date(data.fecha).toLocaleString('es-AR', { day:'2-digit', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit' })
        : '—';
      const ua = data.ua || '—';
      const isMobile = /Android|iPhone|iPad/i.test(ua);
      return `<div class="access-item">
        <span class="access-fecha">${fecha} ${isMobile ? '📱' : '💻'}</span>
        <span class="access-ip">🌐 ${data.ip || '—'}</span>
        <span class="access-ua">${esc(ua)}</span>
      </div>`;
    }).join('');
  } catch(e) {
    body.innerHTML = '<p class="access-empty">Error al cargar accesos</p>';
  }
}

function closeAccessLogModal() {
  document.getElementById('access-log-modal').classList.add('hidden');
  document.body.style.overflow = '';
}

// ── AGREGAR STOCK DESDE IA CHAT ───────────────────────────

// ── IA ────────────────────────────────────────────────────
async function callAI(action, data) {
  showAiPanel();
  try {
    const res = await apiFetch('/api/ai', {
      method: 'POST',
      body: JSON.stringify({ action, data })
    });
    const json = await res.json();
    if (json.error) throw new Error(json.error);
    return json.text;
  } catch (err) {
    showAiError(err.message);
    throw err;
  }
}

function showAiPanel() {
  document.getElementById('ai-loading').style.display = '';
  document.getElementById('ai-result').style.display  = 'none';
  document.getElementById('ai-panel-actions').innerHTML = '';
  document.getElementById('ai-panel').classList.remove('hidden');
  document.getElementById('ai-overlay').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeAiPanel() {
  document.getElementById('ai-panel').classList.add('hidden');
  document.getElementById('ai-overlay').classList.add('hidden');
  document.body.style.overflow = '';
}

function showAiResult(text, actions) {
  document.getElementById('ai-loading').style.display = 'none';
  const res = document.getElementById('ai-result');
  res.style.display = '';
  res.innerHTML = text
    .replace(/\n/g, '<br>')
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
  const actEl = document.getElementById('ai-panel-actions');
  if (actions && actions.length) {
    actEl.innerHTML = actions.map(a =>
      `<button class="ai-action-btn" onclick="${a.fn}">${a.label}</button>`
    ).join('');
  }
}

function showAiError(msg) {
  document.getElementById('ai-loading').style.display = 'none';
  const res = document.getElementById('ai-result');
  res.style.display = '';
  res.innerHTML = `<span style="color:#ef4444">⚠️ ${msg || 'Error al consultar IA'}</span>`;
}

// ── IA Quick Add ──────────────────────────────────────────
let _aiAddTipo = 'equipo';
let _aiAddData = null;
let _aiAddImage = null; // { base64, mediaType }

function onAIAddImage(input) {
  const file = input.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = e => {
    const dataUrl = e.target.result;
    const comma = dataUrl.indexOf(',');
    _aiAddImage = { base64: dataUrl.slice(comma + 1), mediaType: file.type || 'image/jpeg' };
    document.getElementById('ai-add-img-thumb').src = dataUrl;
    document.getElementById('ai-add-img-preview').classList.remove('hidden');
  };
  reader.readAsDataURL(file);
}

function clearAIAddImage() {
  _aiAddImage = null;
  document.getElementById('ai-add-img-input').value = '';
  document.getElementById('ai-add-img-thumb').src = '';
  document.getElementById('ai-add-img-preview').classList.add('hidden');
}

function openAIAdd(tipo) {
  _aiAddTipo = tipo || 'equipo';
  _aiAddData = null;
  document.getElementById('ai-add-texto').value = '';
  document.getElementById('ai-add-result').classList.add('hidden');
  document.getElementById('ai-add-actions').classList.add('hidden');
  document.getElementById('ai-add-submit-lbl').textContent = '✨ Analizar con IA';
  document.getElementById('ai-add-submit-btn').disabled = false;
  clearAIAddImage();
  setAIAddTipo(_aiAddTipo);
  document.getElementById('ai-add-modal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  setTimeout(() => document.getElementById('ai-add-texto').focus(), 300);
}

function closeAIAdd() {
  document.getElementById('ai-add-modal').classList.add('hidden');
  document.body.style.overflow = '';
}

function setAIAddTipo(tipo) {
  _aiAddTipo = tipo;
  document.getElementById('ai-add-btn-equipo').classList.toggle('ai-add-tipo-active', tipo === 'equipo');
  document.getElementById('ai-add-btn-repuesto').classList.toggle('ai-add-tipo-active', tipo === 'repuesto');
  const hint = document.getElementById('ai-add-hint');
  const ta   = document.getElementById('ai-add-texto');
  if (tipo === 'equipo') {
    hint.textContent = 'Describí el equipo con todos los datos que tengas';
    ta.placeholder   = 'Ej: iPhone 13 128GB usado buen estado $350000 IMEI 123456789012345';
  } else {
    hint.textContent = 'Describí el repuesto con marca, modelo y tipo';
    ta.placeholder   = 'Ej: pantalla Samsung A54 OLED sin marco 3 unidades $15000 c/u';
  }
  _aiAddData = null;
  document.getElementById('ai-add-result').classList.add('hidden');
  document.getElementById('ai-add-actions').classList.add('hidden');
}

async function processAIAdd() {
  const texto = (document.getElementById('ai-add-texto').value || '').trim();
  if (!texto && !_aiAddImage) { toast('Escribí una descripción o adjuntá una imagen', 'error'); return; }
  const btn = document.getElementById('ai-add-submit-btn');
  const lbl = document.getElementById('ai-add-submit-lbl');
  btn.disabled = true;
  lbl.textContent = '⏳ Analizando…';
  document.getElementById('ai-add-result').classList.add('hidden');
  document.getElementById('ai-add-actions').classList.add('hidden');
  try {
    const action = _aiAddTipo === 'equipo' ? 'extractEquipo' : 'extractRepuesto';
    const payload = { texto };
    if (_aiAddImage) { payload.imageBase64 = _aiAddImage.base64; payload.imageMediaType = _aiAddImage.mediaType; }
    const res = await apiFetch('/api/ai', {
      method: 'POST',
      body: JSON.stringify({ action, data: payload })
    });
    const json = await res.json();
    if (json.error) throw new Error(json.error);
    const raw = json.text.trim();
    const start = raw.indexOf('{');
    const end   = raw.lastIndexOf('}');
    if (start === -1 || end === -1) throw new Error('Respuesta inválida de IA');
    _aiAddData = JSON.parse(raw.slice(start, end + 1));
    _renderAIAddResult(_aiAddData);
  } catch (e) {
    toast('Error al analizar: ' + e.message, 'error');
  } finally {
    btn.disabled = false;
    lbl.textContent = '✨ Analizar de nuevo';
  }
}

function _renderAIAddResult(d) {
  const el = document.getElementById('ai-add-result');
  let html = '<div class="ai-add-fields">';
  if (_aiAddTipo === 'equipo') {
    const rows = [
      ['Marca', d.marca], ['Modelo', d.modelo], ['Estado', d.estado],
      ['Precio', d.precio ? '$' + d.precio.toLocaleString('es-AR') : '—'],
      ['Almacenamiento', d.almacenamiento || '—'], ['RAM', d.ram || '—'],
      ['Batería', d.bateria ? d.bateria + '%' : '—'],
      ['IMEI', d.imei || '—'], ['Notas', d.notas || '—']
    ];
    rows.forEach(([k, v]) => { html += `<div class="ai-field-row"><span class="ai-field-k">${k}</span><span class="ai-field-v">${v || '—'}</span></div>`; });
  } else {
    const rows = [
      ['Nombre', d.nombre], ['Marca', d.marca], ['Modelo', d.modelo || '—'],
      ['Tipo', d.tipo], ['Cantidad', d.cantidad ?? '—'],
      ['Stock mín.', d.stockMin ?? '—'],
      ['Precio compra', d.precioCompra ? '$' + d.precioCompra.toLocaleString('es-AR') : '—'],
      ['Proveedor', d.proveedor || '—'], ['Notas', d.notas || '—']
    ];
    rows.forEach(([k, v]) => { html += `<div class="ai-field-row"><span class="ai-field-k">${k}</span><span class="ai-field-v">${v || '—'}</span></div>`; });
  }
  html += '</div>';
  el.innerHTML = html;
  el.classList.remove('hidden');
  document.getElementById('ai-add-actions').classList.remove('hidden');
}

function fillFormFromAI() {
  if (!_aiAddData) return;
  closeAIAdd();
  if (_aiAddTipo === 'equipo') {
    openForm(null);
    const d = _aiAddData;
    document.getElementById('fi-marca').value     = d.marca        || '';
    document.getElementById('fi-modelo').value    = d.modelo       || '';
    document.getElementById('fi-estado').value    = d.estado       || '';
    document.getElementById('fi-precio').value    = d.precio       || '';
    document.getElementById('fi-storage').value   = d.almacenamiento || '';
    document.getElementById('fi-ram').value       = d.ram          || '';
    document.getElementById('fi-imei').value      = d.imei         || '';
    document.getElementById('fi-notas').value     = d.notas        || '';
    if (d.bateria) document.getElementById('fi-bateria').value = d.bateria;
    _updateBateriaVisibility(d.marca || '');
  } else {
    openRepuestoForm(null);
    const d = _aiAddData;
    document.getElementById('rep2-fi-nombre').value    = d.nombre       || '';
    document.getElementById('rep2-fi-marca').value     = d.marca        || '';
    document.getElementById('rep2-fi-modelo').value    = d.modelo       || '';
    document.getElementById('rep2-fi-tipo').value      = d.tipo         || '';
    document.getElementById('rep2-fi-cantidad').value  = d.cantidad     ?? '';
    document.getElementById('rep2-fi-stockmin').value  = d.stockMin     ?? '';
    document.getElementById('rep2-fi-precio').value    = d.precioCompra || '';
    document.getElementById('rep2-fi-proveedor').value = d.proveedor    || '';
    document.getElementById('rep2-fi-notas').value     = d.notas        || '';
  }
}

async function saveFromAI() {
  if (!_aiAddData) return;
  const d = _aiAddData;
  const btn = document.querySelector('#ai-add-actions .btn-primary');
  if (btn) { btn.disabled = true; btn.textContent = '⏳ Guardando…'; }
  try {
    if (_aiAddTipo === 'equipo') {
      if (!d.marca || !d.modelo) { toast('La IA no pudo extraer marca/modelo. Usá el formulario.', 'error'); return; }
      if (!d.estado) d.estado = 'Usado';
      const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const doc = { id, marca: d.marca, modelo: d.modelo, estado: d.estado, precio: d.precio || 0,
        almacenamiento: d.almacenamiento || '', ram: d.ram || '', imei: d.imei || '',
        notas: d.notas || '', ubicacion: '', fecha: new Date().toISOString(), vendido: false };
      if (d.bateria) doc.bateria = d.bateria;
      await db.collection('stock').doc(id).set(doc);
      if (typeof movStock === 'function') movStock({ tipo: 'equipo', id, doc, cant: 1, motivo: 'alta', detalle: 'cargado con IA' });
      toast('Equipo agregado al stock ✅', 'success');
    } else {
      if (!d.nombre || !d.marca || !d.tipo) { toast('La IA no pudo extraer todos los campos. Usá el formulario.', 'error'); return; }
      const ref = db.collection('repuestos').doc();
      await ref.set({ id: ref.id, nombre: d.nombre, marca: d.marca, modelo: d.modelo || '',
        tipo: d.tipo, cantidad: d.cantidad || 1, stockMin: d.stockMin || 2,
        precioCompra: d.precioCompra || 0, proveedor: d.proveedor || '', notas: d.notas || '',
        fechaAlta: new Date().toISOString() });
      if (typeof movStock === 'function') movStock({ tipo: 'repuesto', id: ref.id, nombre: [d.tipo, d.nombre, d.marca, d.modelo].filter(Boolean).join(' '),
        cant: d.cantidad || 1, antes: 0, despues: d.cantidad || 1, motivo: 'alta', detalle: 'cargado con IA' });
      toast('Repuesto agregado ✅', 'success');
    }
    closeAIAdd();
  } catch (e) {
    toast('Error al guardar', 'error');
    if (btn) { btn.disabled = false; btn.textContent = '💾 Guardar directo'; }
  }
}

async function aiStockSpecs() {
  const marca  = (document.getElementById('fi-marca').value  || '').trim();
  const modelo = (document.getElementById('fi-modelo').value || '').trim();
  if (!marca || !modelo) { toast('Completá marca y modelo primero', 'error'); return; }
  try {
    const text = await callAI('stockSpecs', { marca, modelo });
    showAiResult(text, [{
      label: '📋 Copiar a notas',
      fn: `document.getElementById('fi-notas').value=document.getElementById('ai-result').innerText;closeAiPanel()`
    }]);
  } catch {}
}

async function aiStockPrice() {
  const marca  = (document.getElementById('fi-marca').value  || '').trim();
  const modelo = (document.getElementById('fi-modelo').value || '').trim();
  const estado = document.getElementById('fi-estado').value;
  const almEl  = document.getElementById('fi-almacenamiento');
  const almacenamiento = almEl ? almEl.value.trim() : '';
  if (!marca || !modelo) { toast('Completá marca y modelo primero', 'error'); return; }
  try {
    const text = await callAI('stockPrice', { marca, modelo, estado, almacenamiento });
    showAiResult(text, [{
      label: '💰 Usar precio mínimo',
      fn: `(function(){const m=document.getElementById('ai-result').innerText.match(/[\d]+\.?[\d]*/g);if(m){const nums=m.map(n=>parseInt(n.replace(/\./g,'')));const mn=Math.min(...nums.filter(n=>n>1000));if(mn)document.getElementById('fi-precio').value=mn;}closeAiPanel();})()`
    }]);
  } catch {}
}

// ══════════════════════════════════════════════════════════════
// IMPORTAR LISTA DE EQUIPOS CON IA
// ══════════════════════════════════════════════════════════════

let _bulkAIItems = [];

function openBulkAIImport() {
  _bulkAIItems = [];
  document.getElementById('bulk-ai-modal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  document.getElementById('bulk-ai-step1').classList.remove('hidden');
  document.getElementById('bulk-ai-step2').classList.add('hidden');
  document.getElementById('bulk-ai-error').textContent = '';
  document.getElementById('bulk-ai-analyze-lbl').textContent = '✨ Analizar con IA';
  document.getElementById('bulk-ai-analyze-btn').disabled = false;
}

function closeBulkAIImport() {
  document.getElementById('bulk-ai-modal').classList.add('hidden');
  document.body.style.overflow = '';
}

function backToBulkAIInput() {
  document.getElementById('bulk-ai-step1').classList.remove('hidden');
  document.getElementById('bulk-ai-step2').classList.add('hidden');
}

async function runBulkAIAnalysis() {
  const texto = (document.getElementById('bulk-ai-texto').value || '').trim();
  if (!texto) { document.getElementById('bulk-ai-error').textContent = 'Pegá una lista primero.'; return; }

  const btn = document.getElementById('bulk-ai-analyze-btn');
  const lbl = document.getElementById('bulk-ai-analyze-lbl');
  btn.disabled = true;
  lbl.textContent = '⏳ Analizando...';
  document.getElementById('bulk-ai-error').textContent = '';

  try {
    const res = await apiFetch('/api/ai', {
      method: 'POST',
      body: JSON.stringify({ action: 'extractBulkEquipos', data: { text: texto } })
    });
    const json = await res.json();
    if (json.error) throw new Error(json.error);

    const raw = json.text || '';
    const start = raw.indexOf('[');
    const end   = raw.lastIndexOf(']');
    if (start === -1 || end === -1) throw new Error('La IA no devolvió un formato válido. Intentá de nuevo.');
    _bulkAIItems = JSON.parse(raw.slice(start, end + 1));
    if (!Array.isArray(_bulkAIItems) || !_bulkAIItems.length) throw new Error('No se detectaron equipos. Revisá el formato.');

    _renderBulkAIPreview();
  } catch(e) {
    document.getElementById('bulk-ai-error').textContent = e.message;
    btn.disabled = false;
    lbl.textContent = '✨ Analizar con IA';
  }
}

function _renderBulkAIPreview() {
  const count = _bulkAIItems.length;
  document.getElementById('bulk-ai-count').textContent = `${count} equipo${count !== 1 ? 's' : ''} detectados`;
  document.getElementById('bulk-ai-save-lbl').textContent = `💾 Guardar ${count} equipo${count !== 1 ? 's' : ''}`;

  const tbody = document.getElementById('bulk-ai-tbody');
  tbody.innerHTML = _bulkAIItems.map((it, i) => `
    <tr id="bai-row-${i}">
      <td><input class="bulk-ai-inp" value="${esc(it.modelo||'')}" data-f="modelo" data-i="${i}" style="min-width:110px"></td>
      <td><input class="bulk-ai-inp" value="${esc(it.almacenamiento||'')}" data-f="almacenamiento" data-i="${i}" style="width:70px"></td>
      <td><input class="bulk-ai-inp" value="${esc(it.bateria!=null?it.bateria:'')}" data-f="bateria" data-i="${i}" style="width:45px" type="number" min="1" max="100"></td>
      <td><input class="bulk-ai-inp" value="${esc(it.notas||it.color||'')}" data-f="notas" data-i="${i}" style="min-width:80px"></td>
      <td><input class="bulk-ai-inp" value="${esc(it.precio||0)}" data-f="precio" data-i="${i}" style="width:80px" type="number" min="0"></td>
      <td><button class="bulk-ai-del" onclick="_removeBulkAIRow(${i})" title="Quitar">✕</button></td>
    </tr>`).join('');

  document.getElementById('bulk-ai-step1').classList.add('hidden');
  document.getElementById('bulk-ai-step2').classList.remove('hidden');
}

function _removeBulkAIRow(i) {
  const row = document.getElementById('bai-row-' + i);
  if (row) row.remove();
  const rem = document.getElementById('bulk-ai-tbody').querySelectorAll('tr').length;
  document.getElementById('bulk-ai-count').textContent = `${rem} equipo${rem !== 1 ? 's' : ''} detectados`;
  document.getElementById('bulk-ai-save-lbl').textContent = `💾 Guardar ${rem} equipo${rem !== 1 ? 's' : ''}`;
}

async function saveBulkAI() {
  const rows = document.getElementById('bulk-ai-tbody').querySelectorAll('tr');
  if (!rows.length) { toast('No hay equipos para guardar', 'error'); return; }

  const btn = document.getElementById('bulk-ai-save-btn');
  btn.disabled = true;
  document.getElementById('bulk-ai-save-lbl').textContent = '⏳ Guardando...';

  let saved = 0, errors = 0;
  for (const row of rows) {
    const get = f => row.querySelector(`[data-f="${f}"]`)?.value?.trim() || '';
    const modelo = get('modelo');
    const precio = parseFloat(get('precio')) || 0;
    if (!modelo || precio <= 0) { errors++; continue; }

    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const bateria = parseInt(get('bateria')) || null;
    const doc = {
      id, marca: 'iPhone', modelo, estado: 'Usado', precio,
      almacenamiento: get('almacenamiento') || '',
      notas: get('notas') || '',
      vendido: false, fecha: new Date().toISOString()
    };
    if (bateria) doc.bateria = bateria;

    try {
      await db.collection('stock').doc(id).set(doc);
      if (typeof movStock === 'function') movStock({ tipo: 'equipo', id, doc, cant: 1, motivo: 'alta', detalle: 'carga de lista' });
      saved++;
    } catch(e) { errors++; }
    await new Promise(r => setTimeout(r, 80));
  }

  btn.disabled = false;
  document.getElementById('bulk-ai-save-lbl').textContent = '💾 Guardar todos';

  if (saved > 0) { toast(`✅ ${saved} equipo${saved !== 1 ? 's' : ''} agregado${saved !== 1 ? 's' : ''} al stock`); closeBulkAIImport(); }
  if (errors > 0) toast(`⚠ ${errors} equipo${errors !== 1 ? 's' : ''} sin modelo o precio`, 'error');
}
