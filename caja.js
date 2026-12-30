// ══════════════════════════════════════════
//  CAJA DIARIA — TechPoint
// ══════════════════════════════════════════

// Firebase — ver firebase-config.js

const DENOMINACIONES = [20000, 10000, 2000, 1000, 500, 200, 100];
const DENOMINACIONES_USD = [100, 50, 20, 10, 5, 1];

const CATEGORIAS = {
  ingreso: ['Venta equipo', 'Reparación', 'Venta producto', 'Hidrogel / Accesorio', 'Seña', 'Plan ahorro', 'Otro ingreso'],
  egreso:  ['Compra repuesto', 'Gasto fijo', 'Retiro dueño', 'Otro gasto']
};
const RETIRO_CAT = 'Retiro dueño';

const METODOS_PAGO = ['Efectivo', 'Transferencia', 'MercadoPago', 'Tarjeta débito', 'Tarjeta crédito'];

const CAT_ICONS = {
  'Venta equipo': '📱', 'Reparación': '🔧', 'Venta producto': '🏷️', 'Hidrogel / Accesorio': '🛡️',
  'Seña': '📝', 'Plan ahorro': '🐷', 'Otro ingreso': '💰',
  'Compra repuesto': '🛒', 'Gasto fijo': '📋', 'Retiro dueño': '🏧', 'Otro gasto': '💸'
};

// Datos del negocio para el encabezado de los comprobantes. Se editan en
// index.html (Configuración) y quedan cacheados en localStorage: acá se leen
// de ahí y no de Firestore, para no gastar una lectura por apertura de caja.
const BIZDATA_KEY = 'cel_bizdata';
let BIZ_DATA = { dir: 'J.J. de Urquiza 4741 — Local 22', tel: '11 7239-2511', extra: '' };
try {
  const _bd = JSON.parse(localStorage.getItem(BIZDATA_KEY) || 'null');
  if (_bd && typeof _bd === 'object') BIZ_DATA = { dir: _bd.dir || '', tel: _bd.tel || '', extra: _bd.extra || '' };
} catch {}

let db = null;
let _fabOpen = false;
let MOVIMIENTOS = [];
let ARQUEO = null;
let _movTipo = 'ingreso'; // HIGH-02: track tipo via module variable
let _cajaChicaFecha = null; // fecha del preset de caja chica encontrado
let _dateToken = 0; // BUG-FIX: token que se incrementa al cambiar de fecha; los async viejos descartan su resultado si ya cambió
// _todayAR() vive en utils.js: también la usa el cobro de una reparación,
// que corre en index.html, donde caja.js no se carga.
let currentDate = _todayAR();
let movListener = null;
let editingMovId = null;
let CIERRE = null;

// ── Autocomplete de venta ─────────────────────────────────
let CAJA_REPUESTOS = [];        // listener específico para autocomplete
let _cajaRepuestosListener = null;
let CAJA_STOCK = [];            // equipos (stock) para vender desde caja
let _cajaStockListener = null;
let _cajaStockEstado = '';       // '' = todavía no llegó · 'ok' · 'error'
let _selectedSaleItem = null;   // (legacy — ya no se usa para guardar; ver _cart)
let _cart = [];                 // carrito de venta: [{ source, id, nombre, qty, precio, costoUSD, costoARS, icon, stock }]

// ── Autocomplete de reparaciones ──────────────────────────
let CAJA_REPAIRS = [];
let _cajaRepairsListener = null;
let _selectedRepairItem = null; // { repair, mode }  mode: 'sena' | 'cobro'
let _pendingRepairLink  = null; // repair esperando confirmación en el popup
// Parte del cobro que corresponde a la reparación cuando la MISMA venta lleva
// también productos. Sin carrito vale 0 y el monto entero es de la reparación
// (comportamiento de siempre).
let _repairAmt = 0;
let _repairDescAuto = '';       // texto que la app autocompletó al vincular la reparación

// ── Cierres parciales (turnos) ─────────────────────────────
let CIERRES_PARCIALES = [];
let _parcialListener  = null;

// Expone cleanup para que auth.js cancele listeners en logout
window._cajaCleanup = function() {
  if (movListener)             { movListener();             movListener = null; }
  if (_cajaRepuestosListener)  { _cajaRepuestosListener();  _cajaRepuestosListener = null; }
  if (_cajaStockListener)      { _cajaStockListener();      _cajaStockListener = null; }
  if (_cajaRepairsListener)    { _cajaRepairsListener();    _cajaRepairsListener = null; }
  if (_parcialListener)        { _parcialListener();        _parcialListener = null; }
  CAJA_REPUESTOS = [];
  CAJA_REPAIRS   = [];
  MOVIMIENTOS    = [];
  CIERRES_PARCIALES = [];
  _selectedSaleItem  = null;
  _cart = [];
  _selectedRepairItem = null;
  _pendingRepairLink  = null;
  _repairAmt = 0;
};

// ══════════════════════════════════════════
//  DARK MODE
// ══════════════════════════════════════════

// ══════════════════════════════════════════
//  AUTH — Firebase
// ══════════════════════════════════════════

function showApp() {
  document.getElementById('login-screen').style.display = 'none';
  document.getElementById('app').classList.remove('app-hidden');
  // Quién entró decide qué se ve. Antes de pintar nada. (roles.js)
  if (typeof aplicarRol === 'function') aplicarRol();
  // Empleado sin permiso de caja: no tiene nada que hacer acá
  if (typeof tpPuede === 'function' && !tpPuede('caja')) {
    if (typeof toast === 'function') toast('No tenés permiso para usar la caja. Pedíselo al dueño.', 'error');
    setTimeout(() => location.replace('index.html'), 1500);
    return;
  }
  // Sidebar (pantalla grande): activarlo y marcar el tab inicial
  document.body.classList.add('has-sidebar');
  document.getElementById('sb-caja')?.classList.add('active');
  initApp();
}

function initApp() {
  // Una apertura = un ciclo de lecturas (contador en utils.js)
  if (typeof cupoApertura === 'function') cupoApertura();
  initDarkMode();
  db = _fbInit();
  // Aviso en vivo en los IMEI de la venta de equipo
  if (typeof imeiWatch === 'function') { imeiWatch('ve-imei'); imeiWatch('ve-imei2'); }
  if (typeof imeiBotonCam === 'function') { imeiBotonCam('ve-imei'); imeiBotonCam('ve-imei2'); }
  // Campanita de novedades. CUPO: listener acotado a 60 docs, ver avisos.js.
  if (typeof initAvisos === 'function') initAvisos();
  updateDateLabel();
  listenMovimientos();
  // Apertura, cierre, comparación con ayer y turnos son la plata del día:
  // con una cuenta de empleado ni se piden. Son lecturas que no se van a
  // mostrar, y las reglas de Firestore las niegan igual.
  // Con permiso de ver la plata o de abrir/cerrar (👥 Empleados → 🔐)
  // el empleado también las carga.
  const _verPlata = typeof tpPuede !== 'function' || tpPuede('totales') || tpPuede('cierre');
  if (_verPlata) {
    loadArqueo();
    loadCierre();
    _loadYesterdayStats().then(() => renderStats()); // Feature 6: vs ayer
    listenCierresParciales();      // ← turnos/cierres parciales
  }
  // CUPO: accesorios, repuestos, stock y reparaciones son para el AUTOCOMPLETE
  // de la venta.
  // Antes se leían enteros al abrir la caja, aunque solo vinieras a mirar los
  // números del día. Ahora arrancan la primera vez que se toca el buscador
  // (ver _asegurarDatosVenta), o al abrir el modal de cobro.
  _initMovDescAutocomplete();      // ← input handler de descripción
  // Cotización: primero la que usa la app para las cuentas, después la barra
  // (que necesita saber ese número para poder aclararlo si difiere).
  // Envuelto en Promise.resolve: si ensureDolar no está o no devuelve promesa,
  // la caja tiene que abrir igual. Sin esto, un cambio en utils.js dejaba la
  // pantalla en blanco.
  Promise.resolve(typeof ensureDolar === 'function' ? ensureDolar(db) : null)
    .then(() => { if (typeof pintarDolarBar === 'function') pintarDolarBar(); })
    .catch(e => console.error('cotización:', e));
  // El inventario (colección productos completa) arranca al entrar a la
  // pestaña Accesorios — ver switchCajaTab en caja.html.
  if (typeof initInventario === 'function') initInventario({ soloUI: true });

  // Estado colapsado/expandido del panel de detalle de caja
  _initCajaDetailState();

  // Chequeo de caja obligatorio: a la hora configurada traba la app hasta que
  // alguien cuente el efectivo. Va para todos, dueño y empleados.
  if (typeof initChequeoCaja === 'function') initChequeoCaja();

  // Ofrecer anclar la app, igual que en el login y en la pantalla principal.
  if (typeof tpOfrecerInstalar === 'function') tpOfrecerInstalar();

  // ── URL action handler (?action=cierre desde notifs/banners) ──
  _handleUrlAction();
  // (Antes acá se miraba si había una venta pendiente dejada por
  //  comprobante-venta.html. Esa página ya no existe: la venta se registra en
  //  el momento, dentro de confirmVentaEquipo.)

  // ── Notifications boot (Fase 1) ──
  if (typeof loadNotifConfig === 'function') {
    loadNotifConfig().then(() => {
      const tryRenderBanner = () => {
        if (typeof renderInAppBanners === 'function') renderInAppBanners('notif-banners', 'caja');
      };
      tryRenderBanner();
      // Re-check cada 10 min (para que aparezca el banner de cierre pendiente al pasar las 19:30)
      setInterval(tryRenderBanner, 10 * 60 * 1000);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') tryRenderBanner();
      });
      // Cross-device listener
      if (typeof startCrossDeviceListener === 'function') {
        setTimeout(startCrossDeviceListener, 2000);
      }
    });
  }

  // (HIGH-01 obsoleto: dropdown HTML zombie removido, ahora usamos bottom sheet)

  // MED-12: patch closeCajaDuenoPrompt una sola vez (flag para evitar acumulación en re-login)
  if (typeof closeCajaDuenoPrompt === 'function' && !closeCajaDuenoPrompt._patched) {
    const _origClose = closeCajaDuenoPrompt;
    closeCajaDuenoPrompt = function() {
      _origClose();
      if (CIERRE) setTimeout(() => openReporteModal(), 350);
    };
    closeCajaDuenoPrompt._patched = true;
  }

  // MED-01: refresh automático cuando el reloj pasa medianoche
  _scheduleMedianoche();
}

// Maneja URL params como ?action=cierre, ?action=arqueo, etc.
// Disparado desde notificaciones push y banners.
function _handleUrlAction() {
  try {
    const params = new URLSearchParams(location.search);
    // ?tab=inventario — desde la sidebar del dashboard
    const tab = params.get('tab');
    if (tab) {
      params.delete('tab');
      setTimeout(() => { if (typeof switchCajaTab === 'function') switchCajaTab(tab); }, 400);
    }
    const action = params.get('action');
    if (!action) {
      if (tab) {
        const s = params.toString();
        history.replaceState({}, '', location.pathname + (s ? '?' + s : ''));
      }
      return;
    }
    // ?action=venta&scan=CODIGO: se escaneó un producto en otra pantalla
    // (pistola.js). Se abre la venta con ese producto ya cargado.
    const scan = params.get('scan');
    params.delete('scan');
    // Limpiar el param de la URL (sin recargar)
    params.delete('action');
    const newSearch = params.toString();
    history.replaceState({}, '', location.pathname + (newSearch ? '?' + newSearch : ''));
    // Esperar a que arqueo/cierre cargue antes de abrir el modal
    const tryAct = (retry = 0) => {
      if (action === 'cierre') {
        if (typeof openCierreModal === 'function') openCierreModal();
        else if (retry < 10) setTimeout(() => tryAct(retry + 1), 300);
      } else if (action === 'arqueo') {
        if (typeof reopenArqueo === 'function') reopenArqueo();
        else if (retry < 10) setTimeout(() => tryAct(retry + 1), 300);
      } else if (action === 'reporte') {
        if (typeof openReporteModal === 'function') openReporteModal();
        else if (retry < 10) setTimeout(() => tryAct(retry + 1), 300);
      } else if (action === 'escanear') {
        // 📲 Acceso directo "Escanear venta" (atajo-escanear.html): la venta
        // abierta y la cámara prendida, listo para leer el código.
        if (typeof openMovFormType === 'function' && typeof movEscanear === 'function') {
          openMovFormType('ingreso');
          setTimeout(() => movEscanear(), 350);
        }
        else if (retry < 10) setTimeout(() => tryAct(retry + 1), 300);
      } else if (action === 'costos') {
        // 💲 Desde el aviso de Inicio: los accesorios sin costo (inventario.js)
        if (typeof invCostosFaltan !== 'function') { if (retry < 10) setTimeout(() => tryAct(retry + 1), 300); return; }
        if (typeof _invIsOwner === 'function' && _invIsOwner()) invCostosFaltan();
        else if (typeof openCajaOwnerPin === 'function') {
          window._tpTrasDueno = invCostosFaltan;   // al poner el PIN, sigue solo
          openCajaOwnerPin();
          toast('🔒 Poné el PIN de dueño para cargar los costos', 'info');
        }
      } else if (action === 'venta' || action === 'egreso') {
        // Accesos rápidos del dashboard
        if (typeof openMovFormType === 'function') {
          openMovFormType(action === 'venta' ? 'ingreso' : 'egreso');
          if (scan && action === 'venta' && typeof _movEnterBuscador === 'function') setTimeout(() => _movEnterBuscador(scan), 350);
        }
        else if (retry < 10) setTimeout(() => tryAct(retry + 1), 300);
      }
    };
    // Para vender no hay nada que esperar: el cartel se abre enseguida (los 600
    // ms son para el cierre y el arqueo, que necesitan los datos del día)
    setTimeout(() => tryAct(0), action === 'venta' || action === 'escanear' ? 50 : 600);
  } catch (e) { console.error('handleUrlAction:', e); }
}

// BUG-FIX: detectar cambio de día cuando la PWA vuelve a primer plano
// (los setTimeout no son confiables en mobile background)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  const realToday = _todayAR();
  if (currentDate === realToday) return;
  // Solo refrescar si estábamos viendo el día "anterior" (el que era hoy cuando se durmió)
  // Si el usuario navegó manualmente a otro día, no tocar.
  // Heurística simple: si currentDate < realToday, refrescamos.
  if (currentDate < realToday) {
    currentDate = realToday;
    _dateToken++;
    updateDateLabel();
    if (movListener) { movListener(); movListener = null; }
    if (_parcialListener) { _parcialListener(); _parcialListener = null; }
    MOVIMIENTOS = []; CIERRES_PARCIALES = [];
    ARQUEO = null; CIERRE = null;
    listenMovimientos();
    listenCierresParciales();
    loadArqueo();
    loadCierre();
    _yesterdayNeto = null;
    _loadYesterdayStats().then(() => renderStats());
    toast('📅 Nuevo día — caja actualizada', 'info');
  }
});

let _medianochTimer = null;
function _scheduleMedianoche() {
  if (_medianochTimer) clearTimeout(_medianochTimer);
  const now  = new Date();
  const msAR = now.toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour: 'numeric', minute: 'numeric', second: 'numeric' });
  // Calcular ms hasta medianoche AR (aproximado: esperar hasta que _todayAR() cambie)
  const mañana = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const mañanaStr = mañana.toLocaleString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).slice(0, 10);
  const todayStr  = _todayAR();
  // Buscar el momento exacto de medianoche AR
  const msHastaMedianoche = (() => {
    const ar = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires', hour: 'numeric', minute: 'numeric', second: 'numeric', hour12: false }).formatToParts(now);
    const h = Number(ar.find(p => p.type === 'hour')?.value || 0);
    const m = Number(ar.find(p => p.type === 'minute')?.value || 0);
    const s = Number(ar.find(p => p.type === 'second')?.value || 0);
    return ((23 - h) * 3600 + (59 - m) * 60 + (60 - s)) * 1000;
  })();
  _medianochTimer = setTimeout(() => {
    currentDate = _todayAR();
    updateDateLabel();
    listenMovimientos();
    loadArqueo();
    loadCierre();
    _yesterdayNeto = null;
    _loadYesterdayStats().then(() => renderStats());
    toast('📅 Nuevo día iniciado', 'info');
    _scheduleMedianoche(); // reprogramar para la próxima medianoche
  }, msHastaMedianoche + 1000); // +1s de margen
}

// ══════════════════════════════════════════
//  DATE NAVIGATION
// ══════════════════════════════════════════

function prevDay() {
  const d = new Date(currentDate + 'T12:00:00');
  d.setDate(d.getDate() - 1);
  setDate(d.toISOString().slice(0, 10));
}

function nextDay() {
  const today = _todayAR();
  if (currentDate >= today) return;
  const d = new Date(currentDate + 'T12:00:00');
  d.setDate(d.getDate() + 1);
  setDate(d.toISOString().slice(0, 10));
}

function setDate(date) {
  currentDate = date;
  _dateToken++; // invalida cualquier load async pendiente del día anterior
  updateDateLabel();
  if (movListener) { movListener(); movListener = null; }
  if (_parcialListener) { _parcialListener(); _parcialListener = null; }
  MOVIMIENTOS = [];
  CIERRES_PARCIALES = [];
  ARQUEO = null;
  CIERRE = null;
  listenMovimientos();
  listenCierresParciales();
  loadArqueo();
  loadCierre();
  _yesterdayNeto = null; // Feature 6: invalidar comparativa al cambiar de fecha
  _loadYesterdayStats().then(() => renderStats());
}

function updateDateLabel() {
  const today = _todayAR();
  const yDate = new Date(today + 'T12:00:00');
  yDate.setDate(yDate.getDate() - 1);
  const yesterday = yDate.toISOString().slice(0, 10);
  const label = document.getElementById('caja-date-label');
  const nextBtn = document.getElementById('next-day-btn');

  let text;
  if (currentDate === today) {
    text = 'Hoy';
  } else if (currentDate === yesterday) {
    text = 'Ayer';
  } else {
    const [y, m, d] = currentDate.split('-');
    text = `${d}/${m}/${y}`;
  }

  if (label) label.textContent = text;
  if (nextBtn) {
    nextBtn.style.opacity = currentDate >= today ? '0.3' : '1';
    nextBtn.style.pointerEvents = currentDate >= today ? 'none' : 'auto';
  }
}

// ══════════════════════════════════════════
//  ARQUEO
// ══════════════════════════════════════════

async function loadArqueo() {
  const myToken = _dateToken;
  try {
    const doc = await db.collection('caja_arqueos').doc(currentDate).get();
    if (myToken !== _dateToken) return; // BUG-FIX: la fecha cambió mientras esperábamos
    if (doc.exists) {
      ARQUEO = doc.data();
    } else {
      ARQUEO = null;
      const today = _todayAR();
      if (currentDate === today) {
        // Caja chica pre-seteada de cualquier cierre previo NO usado todavía
        // (cubre el caso de saltar días: viernes cerrás → lunes abrís)
        let cajaChicaPreset = 0;
        try {
          const cfgDoc = await db.collection('caja_config').doc('nextOpening').get();
          if (cfgDoc.exists) {
            const d = cfgDoc.data();
            if (d.fecha && d.fecha < today && d.monto > 0 && !d.usado) {
              cajaChicaPreset = d.monto;
              _cajaChicaFecha = d.fecha; // para mostrar fecha real en el hint
            }
          }
        } catch { /* no bloquea si falla */ }
        openArqueoModal(cajaChicaPreset);
        return;
      }
    }
  } catch (e) {
    console.error('loadArqueo:', e);
    ARQUEO = null;
  }
  renderStats();
}

function openArqueoModal(cajaChicaPreset = 0) {
  if (typeof tpFrenar === 'function' && tpFrenar('cierre', 'abrir la caja')) return;
  document.getElementById('arqueo-billetes').innerHTML = renderArqueoRows();
  updateArqueoTotal();

  const hintEl  = document.getElementById('arqueo-cajachica-hint');
  const rapidEl = document.getElementById('arqueo-confirm-rapido');
  // 🙈 Ciego: no se dice cuánto se dejó de caja chica: hay que contarlo
  if (typeof cajaCiega === 'function' && cajaCiega()) cajaChicaPreset = 0;
  if (cajaChicaPreset > 0) {
    if (hintEl) {
      // MED-13: mostrar fecha real en vez de hardcodear "ayer"
      const hintFecha = _cajaChicaFecha
        ? new Date(_cajaChicaFecha + 'T12:00:00').toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'short' })
        : 'el último cierre';
      hintEl.textContent = `💡 El ${hintFecha} se dejaron $${cajaChicaPreset.toLocaleString('es-AR')} de caja chica`;
      hintEl.classList.remove('hidden');
    }
    if (rapidEl) {
      rapidEl.textContent = `✅ Confirmar apertura — hay $${cajaChicaPreset.toLocaleString('es-AR')}`;
      rapidEl.className = 'btn-cajachica-confirm';
      rapidEl.onclick = () => confirmAperturaRapida(cajaChicaPreset);
    }
  } else {
    if (hintEl)  hintEl.classList.add('hidden');
    if (rapidEl) rapidEl.className = 'btn-cajachica-confirm hidden';
    if (rapidEl) rapidEl.onclick = null;
  }

  document.getElementById('arqueo-overlay').classList.remove('hidden');
  document.getElementById('arqueo-modal').classList.remove('hidden');
}

function renderArqueoRows() {
  return DENOMINACIONES.map(denom => {
    const label = '$' + denom.toLocaleString('es-AR');
    return `
      <div class="arqueo-row">
        <span class="arqueo-denom">${label}</span>
        <div class="arqueo-counter">
          <button class="arqueo-btn" onclick="changeArqueoBillete(${denom}, -1)">−</button>
          <!-- oninput: antes solo sumaban los botones − / +; escribiendo la
               cantidad el total quedaba en $0 y había que sumar a mano -->
          <input class="arqueo-input" id="billete-${denom}" type="number" value="0" min="0" inputmode="numeric"
                 oninput="updateArqueoTotal()" onfocus="this.select()">
          <button class="arqueo-btn" onclick="changeArqueoBillete(${denom}, 1)">+</button>
        </div>
        <span class="arqueo-subtotal" id="sub-${denom}">$0</span>
      </div>`;
  }).join('');
}

function changeArqueoBillete(denom, delta) {
  const input = document.getElementById('billete-' + denom);
  if (!input) return;
  const current = parseInt(input.value, 10) || 0;
  input.value = Math.max(0, current + delta);
  updateArqueoTotal();
}

function updateArqueoTotal() {
  let total = 0;
  DENOMINACIONES.forEach(denom => {
    const input = document.getElementById('billete-' + denom);
    const cantidad = input ? (parseInt(input.value, 10) || 0) : 0;
    const subtotal = cantidad * denom;
    total += subtotal;
    const subEl = document.getElementById('sub-' + denom);
    if (subEl) subEl.textContent = '$' + subtotal.toLocaleString('es-AR');
  });
  const totalEl = document.getElementById('arqueo-total');
  if (totalEl) totalEl.textContent = '$' + total.toLocaleString('es-AR');
}

async function saveArqueo() {
  const billetes = {};
  let total = 0;
  DENOMINACIONES.forEach(denom => {
    const input = document.getElementById('billete-' + denom);
    const cantidad = input ? (parseInt(input.value, 10) || 0) : 0;
    billetes[denom] = cantidad;
    total += cantidad * denom;
  });

  const ahora = new Date();
  const horaAR = ahora.toLocaleTimeString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit' });
  const inputVend = document.getElementById('arqueo-vendedor-input');
  const vendedor = (inputVend && inputVend.value.trim()) || localStorage.getItem('cajaVendedor') || '';
  if (inputVend && inputVend.value.trim()) localStorage.setItem('cajaVendedor', inputVend.value.trim());

  try {
    await db.collection('caja_arqueos').doc(currentDate).set({
      billetes,
      total,
      fecha: currentDate,
      savedAt: ahora.toISOString(),
      horaAR,
      vendedor
    });
    ARQUEO = { billetes, total, fecha: currentDate, savedAt: ahora.toISOString(), horaAR, vendedor };
    // Marcar caja chica del día anterior como ya usada
    try { await db.collection('caja_config').doc('nextOpening').set({ usado: true }, { merge: true }); } catch {}
    closeArqueoModal();
    renderStats();
    toast('✅ Arqueo guardado: $' + total.toLocaleString('es-AR'), 'success');
    // 📨 Aviso Telegram: apertura de caja
    if (typeof tgNotify === 'function') {
      tgNotify(`🔓 <b>Caja abierta</b> con ${tgMonto(total)}\n👤 ${esc(vendedor || '—')} · 🕐 ${tgHora()}`);
    }
  } catch (e) {
    console.error('saveArqueo:', e);
    toast('Error al guardar arqueo', 'error');
  }
}

function closeArqueoModal() {
  document.getElementById('arqueo-overlay').classList.add('hidden');
  document.getElementById('arqueo-modal').classList.add('hidden');
}

function reopenArqueo() {
  if (typeof tpFrenar === 'function' && tpFrenar('cierre', 'hacer el arqueo')) return;
  if (!document.getElementById('arqueo-billetes')) return;
  // Pre-llenar nombre guardado
  const inputVend = document.getElementById('arqueo-vendedor-input');
  if (inputVend) {
    const saved = ARQUEO?.vendedor || localStorage.getItem('cajaVendedor') || '';
    inputVend.value = saved;
  }
  document.getElementById('arqueo-billetes').innerHTML = renderArqueoRows();
  if (ARQUEO && ARQUEO.billetes) {
    DENOMINACIONES.forEach(denom => {
      const input = document.getElementById('billete-' + denom);
      if (input && ARQUEO.billetes[denom] !== undefined) input.value = ARQUEO.billetes[denom];
    });
  }
  updateArqueoTotal();

  // Mostrar aviso si ya fue hecho hoy
  const yaHechoEl = document.getElementById('arqueo-ya-hecho');
  if (yaHechoEl) {
    if (ARQUEO && ARQUEO.savedAt && currentDate === _todayAR()) {
      const hora = ARQUEO.horaAR || new Date(ARQUEO.savedAt).toLocaleTimeString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit' });
      const quien = ARQUEO.vendedor || '';
      yaHechoEl.innerHTML = `✅ Arqueo realizado a las <b>${hora}</b>${quien ? ` por <b>${quien}</b>` : ''}`;
      yaHechoEl.classList.remove('hidden');
      document.getElementById('arqueo-save-btn').textContent = '✏️ Actualizar arqueo';
    } else {
      yaHechoEl.classList.add('hidden');
      document.getElementById('arqueo-save-btn').textContent = '✅ Confirmar apertura';
    }
  }

  document.getElementById('arqueo-overlay').classList.remove('hidden');
  document.getElementById('arqueo-modal').classList.remove('hidden');
}

// ══════════════════════════════════════════
//  MOVIMIENTOS
// ══════════════════════════════════════════

function listenMovimientos() {
  // Evitar listeners duplicados (setDate() también cancela, pero doble guarda)
  if (movListener) { movListener(); movListener = null; }
  const query = db.collection('caja_movimientos').where('fecha', '==', currentDate);

  try {
    // includeMetadataChanges: alimenta el indicador de sincronización.
    let _primerMov = true;
    movListener = query.onSnapshot({ includeMetadataChanges: true }, snap => {
      if (typeof cupoSnap === 'function') { cupoSnap('caja_movimientos', snap, _primerMov); _primerMov = false; }
      if (typeof syncReport === 'function') syncReport('caja', snap.metadata.hasPendingWrites);
      // Aviso solo de metadata (subió lo que estaba pendiente): no re-dibujar
      if (snap.docChanges().length === 0 && MOVIMIENTOS.length) return;
      MOVIMIENTOS = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      MOVIMIENTOS.sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
      // Cambió algo del día: lo que está guardado en memoria quedó viejo.
      if (typeof _histInvalidar === 'function') _histInvalidar();
      _vsInvalidar();
      renderMovimientos();
      renderStats();
      // 🏧 Los retiros dueño del día pasan solos a la Caja Dueño (caja_extra.js)
      if (typeof cdSincronizarRetiros === 'function') cdSincronizarRetiros(currentDate, MOVIMIENTOS, snap.metadata.fromCache);
    }, err => {
      console.error('listenMovimientos onSnapshot error:', err);
      // fallback to get()
      query.get().then(snap => {
        MOVIMIENTOS = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        MOVIMIENTOS.sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
        renderMovimientos();
        renderStats();
      }).catch(e => { console.error('listenMovimientos get fallback error:', e); toast('Error cargando movimientos', 'error'); }); // MED-02
    });
  } catch (err) {
    console.error('listenMovimientos setup error:', err);
    query.get().then(snap => {
      MOVIMIENTOS = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      MOVIMIENTOS.sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
      renderMovimientos();
      renderStats();
    }).catch(e => console.error('listenMovimientos get error:', e));
  }
}

// ── Porción en efectivo de un movimiento (split-aware) ──────
function _efecMonto(m) {
  // 3 o más formas de pago (pagos-varios.js): el efectivo es la suma de esas partes
  if (Array.isArray(m.pagos) && m.pagos.length) return m.pagos.reduce((s, p) => s + (p && p.metodo === 'Efectivo' ? (Number(p.monto) || 0) : 0), 0);
  const total = Number(m.monto) || 0;
  const m2amt = Number(m.monto2) || 0;
  // Defensivo: metodoPago vacío/undefined → tratar como Efectivo (movimientos viejos sin el campo)
  const met1 = m.metodoPago || 'Efectivo';
  const met2 = m.metodoPago2 || '';
  // Dólares: no entra a la caja de pesos; solo el vuelto en pesos SALE de la caja
  if (met1 === 'Dólares') return -(Number(m.vueltoPesos) || 0);
  if (met1 === 'Efectivo' && met2) return total - m2amt;
  if (met1 === 'Efectivo') return total;
  if (met2 === 'Efectivo') return m2amt;
  return 0;
}

// Dólares en caja (suma los montoUSD de ingresos pagados en dólares, resta egresos).
// También los billetes en dólares de un cobro con varias formas de pago
// (pagos: [{ metodo: 'Dólares', usd }], 16/12).
function _usdEnCaja() {
  return MOVIMIENTOS.reduce((s, m) => {
    const signo = m.tipo === 'ingreso' ? 1 : -1;
    if (Array.isArray(m.pagos) && m.pagos.length) return s + signo * _usdDePagos(m, 'Dólares');
    if (m.metodoPago !== 'Dólares') return s;
    return s + signo * (Number(m.montoUSD) || 0);
  }, 0);
}
// Los u$ de un método dentro de la lista de pagos
function _usdDePagos(m, metodo) {
  return (Array.isArray(m.pagos) ? m.pagos : []).reduce((a, p) => a + (p && p.metodo === metodo ? (Number(p.usd) || 0) : 0), 0);
}
// Transferencias en dólares del día (no están en la caja: van a una cuenta)
function _usdTransferidos() {
  return MOVIMIENTOS.reduce((s, m) => s + (m.tipo === 'ingreso' ? 1 : -1) * _usdDePagos(m, 'Transferencia USD'), 0);
}
// Lo que entró por medios digitales EN PESOS (sin efectivo y sin dólares)
function _digitalMonto(m) {
  if (Array.isArray(m.pagos) && m.pagos.length) {
    return m.pagos.reduce((a, p) => a + (p && p.metodo !== 'Efectivo' && !_esMetUsd(p.metodo) ? (Number(p.monto) || 0) : 0), 0);
  }
  if (m.metodoPago === 'Dólares') return 0;
  return (Number(m.monto) || 0) - _efecMonto(m);
}
const _esMetUsd = met => met === 'Dólares' || met === 'Transferencia USD';

function renderStats() {
  const apertura  = ARQUEO?.total || 0;
  const ingMovs   = MOVIMIENTOS.filter(m => m.tipo === 'ingreso');
  const egMovs    = MOVIMIENTOS.filter(m => m.tipo === 'egreso');
  const retiros   = egMovs.filter(m => m.categoria === RETIRO_CAT);
  const gastos    = egMovs.filter(m => m.categoria !== RETIRO_CAT);

  const totalIng    = ingMovs.reduce((s, m) => s + (Number(m.monto) || 0), 0);
  const totalEg     = egMovs.reduce((s, m) => s + (Number(m.monto) || 0), 0);
  const totalGastos = gastos.reduce((s, m) => s + (Number(m.monto) || 0), 0);

  // Una sola fuente para "cuánta plata hay en el cajón": la misma cuenta que
  // usa el cierre. Antes estaba escrita dos veces y podían quedar distintas.
  const efectivoEnCaja = _getCierreEsperado();
  const neto = totalIng - totalGastos; // retiros no afectan neto

  const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = fmt(val); };
  set('stat-apertura', apertura);
  set('stat-ingresos', totalIng);
  set('stat-egresos',  totalEg);
  set('stat-efectivo', efectivoEnCaja);

  const netoEl = document.getElementById('stat-neto');
  if (netoEl) { netoEl.textContent = fmt(neto); netoEl.style.color = neto >= 0 ? '#10b981' : '#ef4444'; }

  // Quick bar (siempre visible)
  set('qb-efectivo', efectivoEnCaja);
  const qbNeto = document.getElementById('qb-neto');
  if (qbNeto) {
    qbNeto.textContent = (neto < 0 ? '−' : '') + fmt(neto);
    qbNeto.style.color = neto >= 0 ? '#10b981' : '#ef4444';
  }

  // Feature 6: comparativa "vs ayer" (usa _yesterdayNeto cargado por _loadYesterdayStats)
  _renderVsYesterday(neto);
  // 📱 Los equipos vendidos en el día (equipos-dia.js)
  if (typeof renderEquiposDia === 'function') renderEquiposDia();

  // Desglose del día — usa _efecMonto para respetar el split.
  // Los tres primeros números tienen que PODER SUMARSE: efectivo de ventas +
  // digital de ventas + reparaciones = todo lo que entró (sin los dólares,
  // que tienen su propio renglón). Antes "Digital" incluía las reparaciones
  // cobradas por transferencia y "Ef. ventas" no incluía las cobradas en
  // efectivo: una reparación digital se contaba dos veces y una en efectivo
  // no aparecía en ningún lado.
  const esRep     = m => m.categoria === 'Reparación';
  const ventas    = ingMovs.filter(m => !esRep(m));
  const reparac   = ingMovs.filter(esRep).reduce((s, m) => s + (Number(m.monto) || 0), 0);
  const ventaEfec = ventas.reduce((s, m) => s + _efecMonto(m), 0);
  // Digital = lo que no fue efectivo, sin los dólares (van a su propia caja)
  const digital   = ventas.reduce((s, m) => s + _digitalMonto(m), 0);
  // Dólares en caja (en u$)
  const usdCaja = _usdEnCaja();
  const usdWrap = document.getElementById('desglose-usd-wrap');
  if (usdWrap) {
    usdWrap.style.display = usdCaja !== 0 ? '' : 'none';
    const usdEl = document.getElementById('desglose-usd');
    if (usdEl) usdEl.textContent = 'u$ ' + Math.round(usdCaja).toLocaleString('es-AR');
  }
  // Transferencias en dólares: al lado, para que se vean (no están en la caja)
  const usdTr = _usdTransferidos();
  if (usdTr !== 0 && usdWrap) {
    usdWrap.style.display = '';
    const usdEl = document.getElementById('desglose-usd');
    if (usdEl) usdEl.textContent = 'u$ ' + Math.round(usdCaja).toLocaleString('es-AR') + ` · transf. u$ ${Math.round(usdTr).toLocaleString('es-AR')}`;
  }
  const totalRetiros = retiros.reduce((s, m) => s + (Number(m.monto) || 0), 0);
  set('desglose-efectivo', ventaEfec);
  set('desglose-digital', digital);
  set('desglose-reparac', reparac);
  set('desglose-gastos', totalGastos);
  const retWrap = document.getElementById('desglose-retiros-wrap');
  if (retWrap) {
    retWrap.style.display = totalRetiros > 0 ? '' : 'none';
    const retEl = document.getElementById('desglose-retiros');
    if (retEl) retEl.textContent = fmt(totalRetiros);
  }
  // (Quickbar #qb-efectivo / #qb-neto ya se actualizan más arriba en esta misma función)
}

// ── Feature 6: Comparativa vs ayer ──
// Alan (10/12, con una captura de las 9 de la mañana): salía "▼ 100% VS
// AYER" en rojo con el día recién abierto. Se comparaba lo de HOY hasta
// ahora contra AYER ENTERO, así que a la mañana siempre daba en rojo.
// Ahora se compara contra lo que había hecho ayer HASTA LA MISMA HORA
// ("vs ayer a esta hora"), y sin movimientos hoy no se muestra nada.
let _yesterdayNeto = null; // null = no cargado todavía (ayer entero)
let _yesterdayMovs = null; // [{ min, v }]: minuto del día (hora AR) y + / − del neto

// Minuto del día en hora argentina (0 a 1439)
function _minDelDiaAR(iso) {
  const t = Date.parse(iso || '');
  if (!t) return null;
  const d = new Date(t - 3 * 3600e3);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}
// El neto de ayer hasta el minuto `hasta` (los sin hora cuentan siempre)
function _netoAyerHasta(movs, hasta) {
  return (movs || []).reduce((s, m) => (m.min == null || m.min <= hasta ? s + m.v : s), 0);
}

async function _loadYesterdayStats() {
  // Solo cargar si estamos viendo HOY (no tiene sentido comparar días arbitrarios)
  if (currentDate !== _todayAR()) { _yesterdayNeto = null; _renderVsYesterday(0); return; }
  const myToken = _dateToken;
  try {
    const yDate = new Date(currentDate + 'T12:00:00');
    yDate.setDate(yDate.getDate() - 1);
    const yesterday = yDate.toLocaleString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).slice(0, 10);
    const snap = await db.collection('caja_movimientos').where('fecha', '==', yesterday).get();
    if (myToken !== _dateToken) return; // BUG-FIX: ignorar respuesta vieja
    let yIng = 0, yGastos = 0;
    const lista = [];
    snap.docs.forEach(d => {
      const m = d.data();
      const monto = Number(m.monto) || 0;
      if (m.tipo === 'ingreso') { yIng += monto; lista.push({ min: _minDelDiaAR(m.createdAt), v: monto }); }
      else if (m.categoria !== RETIRO_CAT) { yGastos += monto; lista.push({ min: _minDelDiaAR(m.createdAt), v: -monto }); }
    });
    _yesterdayNeto = yIng - yGastos;
    _yesterdayMovs = lista;
  } catch (e) {
    if (myToken !== _dateToken) return;
    console.error('Vs ayer:', e);
    _yesterdayNeto = null;
    _yesterdayMovs = null;
  }
}

function _renderVsYesterday(todayNeto, ahoraMs) {
  const el = document.getElementById('stat-vs-yest');
  if (!el) return;
  const hayHoy = typeof MOVIMIENTOS !== 'undefined' && Array.isArray(MOVIMIENTOS) && MOVIMIENTOS.length > 0;
  if (_yesterdayMovs === null || currentDate !== _todayAR() || !hayHoy) {
    el.classList.add('hidden');
    return;
  }
  const ahora = new Date((ahoraMs || Date.now()) - 3 * 3600e3);
  const ayer = _netoAyerHasta(_yesterdayMovs, ahora.getUTCHours() * 60 + ahora.getUTCMinutes());
  // Ayer a esta hora todavía no había nada: no hay con qué comparar
  if (Math.abs(ayer) < 1) { el.classList.add('hidden'); return; }
  const pct = Math.round(((todayNeto - ayer) / Math.abs(ayer)) * 100);
  el.classList.remove('hidden', 'vs-up', 'vs-down', 'vs-eq');
  el.classList.add(pct === 0 ? 'vs-eq' : pct > 0 ? 'vs-up' : 'vs-down');
  const arrow = pct > 0 ? '▲' : pct < 0 ? '▼' : '=';
  el.textContent = `${arrow} ${Math.abs(pct)}% vs ayer a esta hora`;
  el.title = `Ayer hasta esta hora: ${fmt(ayer)}`;
}

// (updateCajaResumen + toggleCajaResumen removidos — referenciaban
// IDs #caja-resumen-bar / #cres-* que ya no existen desde el rediseño
// de la quickbar. Los datos ya se actualizan en renderStats().)

// Panel de detalle de caja (stats + desglose) — colapsable, recuerda preferencia
// ── Ocultar los montos de la caja ──────────────────────────
// Para que el que está del otro lado del mostrador no vea cuánto hay ni cuánto
// se vendió. Se guarda por dispositivo; los montos siguen calculándose, solo
// se tapan (el 👁️ los vuelve a mostrar). Tapa el efectivo en caja, el neto del
// día y el detalle (ingresos, egresos, desglose).
const _MONTOS_KEY = 'cajaOcultarMontos';
function _montosOcultos() {
  try { return localStorage.getItem(_MONTOS_KEY) === '1'; } catch { return false; }
}
function _aplicarMontosOcultos() {
  const ocultos = _montosOcultos();
  document.body.classList.toggle('caja-montos-ocultos', ocultos);
  const ojo = document.getElementById('cqb-ojo');
  if (ojo) { ojo.textContent = ocultos ? '🙈' : '👁️'; ojo.title = ocultos ? 'Mostrar montos' : 'Ocultar montos'; }
}
function toggleMontosCaja() {
  try { localStorage.setItem(_MONTOS_KEY, _montosOcultos() ? '0' : '1'); } catch {}
  _aplicarMontosOcultos();
}
if (typeof document !== 'undefined' && document.addEventListener) {
  document.addEventListener('DOMContentLoaded', _aplicarMontosOcultos);
}

function toggleCajaDetail() {
  const panel = document.getElementById('caja-detail-panel');
  const chevron = document.getElementById('cqb-chevron');
  if (!panel) return;
  const willOpen = panel.classList.contains('hidden');
  panel.classList.toggle('hidden', !willOpen);
  if (chevron) chevron.textContent = willOpen ? '▴' : '▾';
  try { localStorage.setItem('cajaDetailOpen', willOpen ? '1' : '0'); } catch {}
}

// Aplica el estado guardado al cargar (colapsado por defecto)
function _initCajaDetailState() {
  const panel = document.getElementById('caja-detail-panel');
  const chevron = document.getElementById('cqb-chevron');
  if (!panel) return;
  const open = localStorage.getItem('cajaDetailOpen') === '1';
  panel.classList.toggle('hidden', !open);
  if (chevron) chevron.textContent = open ? '▴' : '▾';
}

// Estado de búsqueda + filtro (Feature 5)
let _movSearchQuery = '';
let _movFilterType  = 'all'; // all | ingreso | egreso | efectivo | digital

function _setMovFilter(filter) {
  _movFilterType = filter;
  if (filter !== 'digital') _movFilterMetodo = '';
  document.querySelectorAll('.mov-fchip').forEach(b => {
    b.classList.toggle('mov-fchip-active', b.dataset.f === filter);
  });
  _pintarFiltroMetodo();
  renderMovimientos();
}

// ── 💳 Digital, por medio de pago (Alan, 09/12: "agregame un filtro en las
// ventas digitales: MercadoPago, débito, crédito, transferencia") ──
// Al tocar "💳 Digital" aparece una segunda fila para quedarse con uno solo.
// Una venta pagada con dos medios (parte MP y parte débito) aparece en los dos.
const MOV_METODOS_DIG = [
  ['MercadoPago', 'MercadoPago'], ['Tarjeta débito', 'Débito'],
  ['Tarjeta crédito', 'Crédito'], ['Transferencia', 'Transferencia'],
];
let _movFilterMetodo = '';    // '' = todos los digitales
function _setMovMetodo(metodo) {
  _movFilterMetodo = metodo || '';
  _pintarFiltroMetodo();
  renderMovimientos();
}
function _pintarFiltroMetodo() {
  const box = document.getElementById('mov-filter-metodo');
  if (!box) return;
  if (_movFilterType !== 'digital') { box.classList.add('hidden'); box.innerHTML = ''; return; }
  box.classList.remove('hidden');
  box.innerHTML = [['', 'Todos los digitales'], ...MOV_METODOS_DIG].map(([k, lbl]) =>
    `<button type="button" class="mov-fchip mov-fchip--sub${_movFilterMetodo === k ? ' mov-fchip-active' : ''}" onclick="_setMovMetodo('${k}')">${lbl}</button>`).join('');
}
// Los medios de pago de un movimiento, con lo que entró por cada uno
function _movMetodos(m) {
  const out = {};
  const sumar = (met, monto) => { const k = metodoCanonico(met); out[k] = (out[k] || 0) + (Number(monto) || 0); };
  if (Array.isArray(m.pagos) && m.pagos.length) m.pagos.forEach(p => sumar(p.metodo, p.monto));
  else if (m.metodoPago2 && m.monto2) {
    sumar(m.metodoPago, (Number(m.monto) || 0) - (Number(m.monto2) || 0));
    sumar(m.metodoPago2, m.monto2);
  } else sumar(m.metodoPago, m.monto);
  return out;
}

function _clearMovSearch() {
  _movSearchQuery = '';
  const inp = document.getElementById('mov-search');
  if (inp) inp.value = '';
  document.getElementById('mov-search-clear')?.classList.add('hidden');
  renderMovimientos();
}

function _initMovSearch() {
  const inp = document.getElementById('mov-search');
  const clr = document.getElementById('mov-search-clear');
  if (!inp || inp._initialized) return;
  inp._initialized = true;
  let timer;
  inp.addEventListener('input', () => {
    _movSearchQuery = inp.value.trim().toLowerCase();
    clr?.classList.toggle('hidden', !_movSearchQuery);
    clearTimeout(timer);
    timer = setTimeout(renderMovimientos, 80);
  });
}

function _movMatchesFilter(m) {
  if (_movFilterType === 'all') return true;
  if (_movFilterType === 'ingreso') return m.tipo === 'ingreso';
  if (_movFilterType === 'egreso')  return m.tipo === 'egreso';
  if (_movFilterType === 'efectivo') return _efecMonto(m) > 0;
  if (_movFilterType === 'digital') {
    if (_movFilterMetodo) return (_movMetodos(m)[_movFilterMetodo] || 0) > 0;
    return ((Number(m.monto) || 0) - _efecMonto(m)) > 0;
  }
  return true;
}

function _movMatchesSearch(m) {
  if (!_movSearchQuery) return true;
  const txt = [m.descripcion, m.categoria, m.metodoPago, m.metodoPago2, m.vendedor, m.itemNombre]
    .filter(Boolean).join(' ').toLowerCase();
  return txt.includes(_movSearchQuery);
}

// Ícono, color y nombre corto de cada método de pago
function _metodoInfo(metodo) {
  const map = {
    'Efectivo':        { icon: '💵', cls: 'metodo-efec',   short: 'Efectivo' },
    'Transferencia':   { icon: '🏦', cls: 'metodo-transf', short: 'Transfer.' },
    'MercadoPago':     { icon: '<img src="mp-logo.png" class="mp-logo-ico" alt="">', cls: 'metodo-mp', short: 'MercadoPago' },
    'Tarjeta débito':  { icon: '💳', cls: 'metodo-tarj',   short: 'Débito' },
    'Tarjeta crédito': { icon: '💳', cls: 'metodo-tarj',   short: 'Crédito' },
    'Dólares':         { icon: '💲', cls: 'metodo-usd',    short: 'Dólares' },
    'Transferencia USD': { icon: '💲🏦', cls: 'metodo-usd', short: 'Transf. u$' },
  };
  // Ultima red: si viene sin normalizar (una venta vieja guardada como
  // 'Mercado Pago'), igual encuentra su icono en vez de caer al genérico.
  const canon = (typeof metodoCanonico === 'function') ? metodoCanonico(metodo) : metodo;
  return map[canon] || { icon: '💰', cls: 'metodo-otro', short: metodo || 'Efectivo' };
}

// Badge(s) de método para una tarjeta (contempla pago dividido) + lo que
// te deposita Getnet si se pagó con tarjeta (💳, ver tarjetaAplicar en utils.js)
function _metodoBadges(m) {
  // 🧾 factura ARCA: "FC 00006-…" o "sin facturar" (solo cobros digitales)
  const base = _metodoBadgesBase(m) + ((typeof facturaBadge === 'function') ? facturaBadge(m) : '');
  const com = Number(m.comisionTarjeta) || 0;
  if (!(com > 0) || m.tipo === 'egreso') return base;
  return base + `<span class="mov-metodo-badge metodo-otro" title="Getnet se queda $${com.toLocaleString('es-AR')}">🏦 te depositan $${(Number(m.netoTarjeta) || 0).toLocaleString('es-AR')}</span>`;
}
function _metodoBadgesBase(m) {
  const inf = _metodoInfo(metodoCanonico(m.metodoPago));
  if (m.metodoPago === 'Dólares') {
    const usd = Number(m.montoUSD) || 0;
    const vuelto = Number(m.vueltoPesos) || 0;
    return `<span class="mov-metodo-badge ${inf.cls}">${inf.icon} u$${usd.toLocaleString('es-AR')}</span>`
         + (vuelto > 0 ? `<span class="mov-metodo-badge metodo-otro">↩️ vuelto $${vuelto.toLocaleString('es-AR')}</span>` : '');
  }
  if (Array.isArray(m.pagos) && m.pagos.length) {
    return m.pagos.map(p => { const i = _metodoInfo(metodoCanonico(p.metodo));
      // En dólares se muestra lo que se recibió en u$
      const cuanto = _esMetUsd(p.metodo) && Number(p.usd) > 0 ? `u$${Number(p.usd).toLocaleString('es-AR')}` : `$${(Number(p.monto) || 0).toLocaleString('es-AR')}`;
      return `<span class="mov-metodo-badge ${i.cls}">${i.icon} ${i.short} ${cuanto}</span>`; }).join('');
  }
  if (m.metodoPago2 && m.monto2) {
    const inf2  = _metodoInfo(m.metodoPago2);
    const parte1 = Math.round((Number(m.monto) || 0) - (Number(m.monto2) || 0));
    return `<span class="mov-metodo-badge ${inf.cls}">${inf.icon} ${inf.short} $${parte1.toLocaleString('es-AR')}</span>`
         + `<span class="mov-metodo-badge ${inf2.cls}">${inf2.icon} ${inf2.short} $${(Number(m.monto2)||0).toLocaleString('es-AR')}</span>`;
  }
  return `<span class="mov-metodo-badge ${inf.cls}">${inf.icon} ${inf.short}</span>`;
}

// Resumen del día por método de pago (solo ingresos, contempla splits)
function _renderMetodoResumen() {
  const tot = {};
  MOVIMIENTOS.filter(m => m.tipo === 'ingreso').forEach(m => {
    if (Array.isArray(m.pagos) && m.pagos.length) { m.pagos.forEach(p => { tot[p.metodo] = (tot[p.metodo] || 0) + (Number(p.monto) || 0); }); return; }
    const monto = Number(m.monto) || 0;
    const m2    = Number(m.monto2) || 0;
    const met1  = m.metodoPago || 'Efectivo';
    tot[met1] = (tot[met1] || 0) + (monto - m2);
    if (m2 > 0 && m.metodoPago2) tot[m.metodoPago2] = (tot[m.metodoPago2] || 0) + m2;
  });
  const entries = Object.entries(tot).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  if (!entries.length) return '';
  // 💳 Lo que de verdad deposita Getnet de las tarjetas del día
  const ing = MOVIMIENTOS.filter(m => m.tipo === 'ingreso');
  const comision = ing.reduce((s, m) => s + (Number(m.comisionTarjeta) || 0), 0);
  const neto = ing.reduce((s, m) => s + (Number(m.netoTarjeta) || 0), 0);
  return `<div class="mov-metodo-resumen">` + entries.map(([met, v]) => {
    const inf = _metodoInfo(met);
    return `<span class="mov-mr-item ${inf.cls}">${inf.icon} ${inf.short} <b>${fmt(v)}</b></span>`;
  }).join('') + (comision > 0
    ? `<span class="mov-mr-item metodo-otro" title="Lo que se queda Getnet: ${fmt(comision)}">🏦 Getnet te deposita <b>${fmt(neto)}</b> (−${fmt(comision)})</span>`
    : '') + `</div>`;
}

// ── Movimientos: la lista entera, los números solo en modo dueño ──
// Historia: el 06/12 se le escondió la lista al empleado; el 09/12 se probó
// tapar los montos con un permiso y después volver a como estaba. Alan
// (09/12, con una foto de la caja): la lista como en la foto (qué se vendió,
// con qué medio, a qué hora) pero "que se tapen los números, solo se pueden
// ver con el modo dueño". Sin permisos de por medio: la plata de cada
// movimiento se ve con el PIN del dueño en esa compu (_cajaIsOwner) o con la
// cuenta del dueño fuera del modo mostrador (tpEsDueno). Si no, cada monto
// sale 🤫, como los totales de arriba.
function cajaVerMontos() {
  return (typeof _cajaIsOwner !== 'undefined' && _cajaIsOwner) || (typeof tpEsDueno === 'function' ? tpEsDueno() : true);
}
// Tapa todo lo que sea plata en un pedazo de HTML ya armado: "+$7.000",
// "−$2.500", "u$100", lo de cada medio de pago, lo de la descripción
// ("canje: … ($200.000)") y los cortes de turno. Se pasa sobre el texto
// entero para que no se escape ninguno que se agregue a la tarjeta después.
function cajaTaparMontos(html) {
  if (cajaVerMontos()) return html;
  return String(html).replace(/(u\$|\$)\s?\d[\d.,]*/g, '🤫');
}
// El detalle de un movimiento muestra el monto para editarlo: sin modo
// dueño, cada uno abre solo lo que anotó él (para corregir lo suyo).
function cajaPuedeAbrirMov(m) {
  if (!m || cajaVerMontos()) return true;
  const yo = (typeof tpUsuario === 'function' && tpUsuario()) || null;
  return !!(yo && m.cargadoPorUid && m.cargadoPorUid === yo.uid);
}

function renderMovimientos() {
  const list  = document.getElementById('caja-list');
  const empty = document.getElementById('caja-empty');
  const searchWrap = document.getElementById('mov-search-wrap');
  if (!list) return;

  // Init search lazy
  _initMovSearch();

  // Mostrar/ocultar la barra de búsqueda según haya o no movimientos
  if (searchWrap) {
    searchWrap.style.display = MOVIMIENTOS.length >= 4 ? '' : 'none';
  }

  if (!MOVIMIENTOS.length && !CIERRES_PARCIALES.length) {
    list.innerHTML = '';
    if (empty) {
      empty.style.display = '';
      empty.innerHTML = '<div class="empty-icon">💸</div><p>Sin movimientos hoy</p><p class="empty-sub">Tocá + para registrar</p>';
    }
    return;
  }

  // Aplicar búsqueda + filtro a los MOVIMIENTOS (no a los turnos)
  const filteredMovs = MOVIMIENTOS.filter(m => _movMatchesFilter(m) && _movMatchesSearch(m));
  const isFiltering = _movSearchQuery || _movFilterType !== 'all';

  if (isFiltering && filteredMovs.length === 0) {
    list.innerHTML = '';
    if (empty) {
      empty.style.display = '';
      empty.innerHTML = `<div class="empty-icon">🔍</div><p>Sin resultados <b>en este día</b></p><p class="empty-sub">Probá con otra búsqueda o buscá en todas las fechas</p>
        <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-top:10px">
          <button class="btn-primary" style="padding:8px 18px;border-radius:10px;border:none;background:#C8965A;color:#fff;font-weight:700;cursor:pointer" onclick="_vsFromDay()">🔎 Buscar en todas las fechas</button>
          <button class="btn-secondary" style="padding:8px 18px;border-radius:10px;font-weight:700;cursor:pointer" onclick="_clearMovSearch();_setMovFilter('all')">Limpiar</button>
        </div>`;
    }
    return;
  }

  if (empty) empty.style.display = 'none';

  // Si hay filtro activo, no mostrar separadores de turno (no tienen sentido)
  const items = isFiltering
    ? filteredMovs.map(m => ({ ...m, _type: 'mov' }))
    : [
        ...MOVIMIENTOS.map(m => ({ ...m, _type: 'mov' })),
        ...CIERRES_PARCIALES.map(c => ({ ...c, _type: 'turno' })),
      ];
  items.sort((a, b) => {
    const ka = a._type === 'turno' ? a.timestamp : a.createdAt;
    const kb = b._type === 'turno' ? b.timestamp : b.createdAt;
    return (ka || '').localeCompare(kb || '');
  });

  list.innerHTML = cajaTaparMontos(items.map(item => {
    if (item._type === 'turno') return _renderTurnoSep(item);
    const m = item;
    const hora = typeof m.createdAt === 'string'
      ? new Date(m.createdAt).toLocaleTimeString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit' })
      : '';
    const signo = m.tipo === 'ingreso' ? '+' : '−';
    return `
      <div class="mov-card mov-${esc(m.tipo)}" onclick="openMovForm('${esc(m.id)}')">
        <div class="caja-card-left">
          <span class="caja-cat">${esc(m.categoria || '')}</span>
          <span class="caja-desc">${m.ticketFotoId ? `<span class="mov-tk-ico" title="Tiene foto del ticket" onclick="event.stopPropagation();tkVer('${esc(m.ticketFotoId)}')">🧾</span> ` : ''}${esc(m.descripcion || '—')}</span>
          <span class="caja-meta">${_metodoBadges(m)}${hora ? `<span class="mov-hora">${hora}</span>` : ''}</span>
        </div>
        <div class="caja-card-right">
          <span class="caja-monto mov-${esc(m.tipo)}">${signo}${fmt(m.monto)}</span>
        </div>
      </div>`;
  }).join(''));

  // Resumen del día por método arriba de la lista (solo sin filtro activo).
  // Solo con permiso de ver la plata del día: antes lo veía cualquiera (y el
  // modo mostrador), y "Efectivo $1.853.000" le decía al que cierra a ciegas
  // cuánto tenía que haber en el cajón (Alan, 05/12: "¿esto lo ven los empleados?").
  const verPlata = (typeof _cajaIsOwner !== 'undefined' && _cajaIsOwner) || typeof tpPuede !== 'function' || tpPuede('totales');
  if (!isFiltering && verPlata) {
    const resumen = _renderMetodoResumen();
    if (resumen) list.insertAdjacentHTML('afterbegin', resumen);
  }
}

function _renderTurnoSep(c) {
  const neto    = c.netoPeriodo || 0;
  const difAbs  = Math.abs(c.diferencia || 0);
  const difStr  = c.efectivoContado > 0
    ? (c.diferencia === 0 ? ' ✓' : (c.diferencia > 0 ? ` +$${difAbs.toLocaleString('es-AR')}` : ` -$${difAbs.toLocaleString('es-AR')}`))
    : '';
  return `
    <div class="turno-sep">
      <div class="turno-sep-badge">
        🔄 <b>${esc(c.vendedor || 'Turno')}</b>
        <span class="turno-sep-hora">${esc(c.periodoDesdeHora || '')} → ${esc(c.horaAR || '')}</span>
      </div>
      <div class="turno-sep-stats">
        ${c.ingresosPeriodo > 0 ? `<span class="tsep-ing">+${fmt(c.ingresosPeriodo)}</span>` : ''}
        ${c.egresosPeriodo  > 0 ? `<span class="tsep-eg">−${fmt(c.egresosPeriodo)}</span>`  : ''}
        <span class="tsep-neto" style="color:${neto>=0?'#10b981':'#ef4444'}">Neto ${fmt(neto)}</span>
        ${c.efectivoContado > 0 ? `<span class="tsep-contado">💵 ${fmt(c.efectivoContado)}${difStr}</span>` : ''}
      </div>
    </div>`;
}

// ══════════════════════════════════════════
//  FORMULARIO MOVIMIENTO
// ══════════════════════════════════════════

// ══════════════════════════════════════════
//  FAB SPEED DIAL
// ══════════════════════════════════════════

// ══════════════════════════════════════════
//  BOTTOM SHEET — menú deslizante reutilizable
// ══════════════════════════════════════════

// ── Menú caja (bottom sheet) ──
function toggleCajaMenu() {
  const isOwner = (typeof _cajaIsOwner !== 'undefined' && _cajaIsOwner) || (typeof OWNER_MODE !== 'undefined' && OWNER_MODE);
  // Con cuenta de empleado: nada de apertura, cierre, turnos, reporte ni
  // búsqueda histórica. `hide:` espera true cuando hay que esconder.
  const emp = (typeof tpEsEmpleado === 'function') && tpEsEmpleado();
  // Lo que se esconde depende de los permisos del empleado (roles.js)
  const no = p => (typeof tpPuede === 'function') ? !tpPuede(p) : emp;
  openSheet('Caja', [
    { icon: '🌙', label: 'Modo oscuro/claro', onClick: toggleDarkMode },
    { icon: '🔒', label: 'Modo dueño', hide: emp && !(typeof tpCuentaDueno === 'function' && tpCuentaDueno()), onClick: openCajaOwnerPin },
    { divider: true, hide: emp },
    sheetGrupo(toggleCajaMenu, 'Arqueo y chequeos', '🧾', 'Arqueo y chequeos', 'Contar la caja, cambio de cajero y los chequeos', [
      { icon: '🧾', label: 'Arqueo de caja', hide: no('cierre'), onClick: reopenArqueo },
      { icon: '🔄', label: 'Cierre de turno', sub: 'Cambio de cajero', hide: no('cierre'), onClick: openCierreParcialModal },
      { icon: '⏰', label: 'Chequeo de caja', sub: 'Los horarios y cuánta plata puede haber en la caja', hide: !isOwner, onClick: openChequeoConfig },
      // 🏧 Alan (28/12): retirar para que quede tanta plata (retiro-caja.js)
      { icon: '🏧', label: 'Retiro de caja', sub: 'Cuando quieras, además del de los chequeos', hide: emp && !(typeof _rtEmpleadosPueden === 'function' && _rtEmpleadosPueden()),
        onClick: () => (typeof rtAbrir === 'function') && rtAbrir() },
      { icon: '🧾', label: 'Chequeos de hoy', sub: 'Contado vs esperado', hide: !isOwner, onClick: openChequeosHoy },
      // 🙈 Modo mostrador: en ESTA compu la cuenta del dueño no muestra la
      // plata sin el PIN (roles.js). Prenderlo y apagarlo es del dueño.
      { icon: '🙈', label: 'Modo mostrador (esta compu)',
        sub: (typeof tpMostrador === 'function' && tpMostrador()) ? '✅ Prendido: sin PIN no se ve la plata' : 'Que en esta compu no se vea la plata sin tu PIN',
        hide: !(typeof tpEsDueno === 'function' && tpEsDueno()), onClick: cajaMostradorToggle },
    ]),
    { icon: '🔐', label: CIERRE ? 'Cierre registrado' : 'Cerrar caja del día', sub: CIERRE ? `Contado: $${(CIERRE.contado || 0).toLocaleString('es-AR')}` : null, hide: no('cierre'), onClick: openCierreModal },
    sheetGrupo(toggleCajaMenu, 'Informes', '📊', 'Informes', 'Qué se vende, reporte del día y estadísticas', [
      // Alan (20/12): "no sé cuánto se vende de cada cosa" (ventas-rubros.js)
      { icon: '📊', label: 'Qué se vende', sub: 'Por rubro y por producto: equipos, arreglos, accesorios… con unidades y ganancia', hide: !isOwner && !(typeof tpEsDueno === 'function' && tpEsDueno()),
        onClick: () => (typeof vrbAbrir === 'function') && vrbAbrir() },
      { icon: '🔎', label: 'Buscar en ventas', sub: 'Producto o reparación en todas las fechas', hide: no('reporte'), onClick: openVentasSearch },
      { icon: '📋', label: 'Reporte del día', sub: 'Compartir por WhatsApp', hide: no('reporte'), onClick: openReporteModal },
      // Alan (27/11): quién vendió cada cosa, en el local y online, y la comisión
      // de las online. Y (04/12) cuánto ganó cada uno, mes por mes (canal-venta.js)
      { icon: '🧑‍💼', label: 'Ventas por vendedor', sub: 'Cuánto vendió y cuánto ganó cada uno, mes por mes', hide: !isOwner,
        onClick: () => (typeof cvAbrirComisiones === 'function') && cvAbrirComisiones() },
      { icon: '📊', label: 'Historial / Stats', hide: !isOwner, onClick: openCajaHistorial },
      { icon: '📄', label: 'Reporte financiero', sub: 'Exportar a PDF por período', hide: !isOwner, onClick: () => (typeof openFinanzasReport === 'function') && openFinanzasReport() },
      // Alan (06/12): el año entero, mes por mes, rubros, vendedores, días y horas (informe-anual.js)
      { icon: '📅', label: 'Informe anual', sub: 'El año del negocio: mes por mes, rubros, lo más vendido', hide: !isOwner, onClick: () => (typeof informeAnualAbrir === 'function') && informeAnualAbrir() },
      // 📥 La caja vieja de las planillas de Drive (importar-historial.js)
      { icon: '📥', label: 'Importar historial', sub: 'La caja de las planillas de Drive (2025…)', hide: !(isOwner || (typeof tpEsDueno === 'function' && tpEsDueno())), onClick: () => (typeof impAbrir === 'function') && impAbrir() },
      // Alan (11/12): qué equipo se vendió y a quién (vendidos-registro.js)
      { icon: '📒', label: 'Equipos vendidos', sub: 'Qué se vendió, a quién, con su IMEI y la garantía',
        onClick: () => (typeof vrAbrir === 'function') && vrAbrir() },
      { icon: '📈', label: 'Equipos vendidos por mes', sub: 'Los últimos meses juntos: si venís para arriba o para abajo', hide: !isOwner,
        onClick: () => (typeof vmAbrir === 'function') && vmAbrir() },
    ]),
    // Facturación y la comisión de Getnet juntas: las dos son "lo que pasa
    // con un cobro digital" (y el menú tiene un tope de opciones, test-menus)
    sheetGrupo(toggleCajaMenu, 'Facturación y tarjetas', '🧾', 'Facturación y tarjetas', 'Facturas de ARCA, Getnet, promos y QR de reseñas', [
      { icon: '🧾', label: 'Sin facturar', sub: 'Cobros digitales que todavía no tienen factura', onClick: () => (typeof abrirSinFacturar === 'function') && abrirSinFacturar() },
      { icon: '📊', label: 'Facturado y tope', sub: 'Cuánto facturaste y cuánto te falta para el tope del monotributo', hide: !isOwner, onClick: () => (typeof abrirFacturado === 'function') && abrirFacturado() },
      { icon: '🏪', label: 'Datos del local en la factura', sub: 'Ingresos Brutos, inicio de actividades, domicilio', hide: !isOwner, onClick: () => (typeof editarDatosFactura === 'function') && editarDatosFactura() },
      { icon: '💳', label: 'Comisión de tarjetas (Getnet)', sub: (() => { const c = (typeof tarjetaCfg === 'function') ? tarjetaCfg() : {}; return (c.debito || c.credito) ? `Débito ${c.debito}% · Crédito ${c.credito}%` : 'Cuánto te descuenta Getnet de cada cobro'; })(),
        hide: !isOwner, onClick: configurarComisionTarjetas },
      // 🏷️ Promos acá porque el menú tiene un tope de opciones (test-menus)
      { icon: '🏷️', label: 'Promos', sub: (() => { const n = (typeof PROMOS !== 'undefined' ? PROMOS : []).filter(p => p.activa !== false).length; return n ? `${n} prendida${n === 1 ? '' : 's'} · la caja las aplica sola` : '2x1, 2 x $tanto, 3x2… la caja las aplica sola'; })(),
      // Con la cuenta del dueño alcanza: antes pedía además el PIN y Alan no la encontraba
      hide: !(isOwner || (typeof tpEsDueno === 'function' && tpEsDueno())), onClick: () => (typeof promosAbrir === 'function') && promosAbrir() },
      // ⭐ El cartel con el QR para que dejen reseña en Google (resenas.js).
      // Acá adentro por el tope de opciones del menú (test-menus). Imprimir lo
      // puede cualquiera; cambiar el link, solo el dueño.
      { icon: '⭐', label: 'QR de reseñas en Google', sub: 'El cartel para el mostrador', onClick: () => (typeof resAbrir === 'function') && resAbrir() },
    ]),
    { icon: '💲', label: 'Precios de reparación', sub: 'Consultar / cargar precios', onClick: () => (typeof openPreciosModal === 'function') && openPreciosModal() },
    { icon: '💬', label: 'WhatsApp: abrir la app de escritorio',
      sub: (typeof waAppActiva === 'function' && waAppActiva()) ? '✅ Activado en esta PC · tocá para volver a wa.me' : 'Sin la página intermedia (necesita WhatsApp instalado)',
      onClick: () => (typeof toggleWaApp === 'function') && toggleWaApp() },
    { divider: true, hide: !isOwner },
    { icon: '📦', label: 'Caja Dueño', hide: !isOwner, onClick: openCajaDueno },
    { divider: true },
    { icon: '🚪', label: 'Cerrar sesión', danger: true, onClick: async () => { await signOut(); location.replace('login.html'); } },
  ]);
}
function closeCajaMenu() { closeSheet(); }

function cajaMostradorToggle() {
  closeCajaMenu();
  if (typeof tpMostrador !== 'function') return;
  if (tpMostrador()) {
    if (!confirm('¿Apagar el modo mostrador en esta compu?\n\nSe va a volver a ver la plata del día sin PIN.')) return;
    tpMostradorPoner(false);
    toast('Modo mostrador apagado en esta compu', 'info');
    return;
  }
  if (!confirm('🙈 Modo mostrador en ESTA compu\n\n• No se ve el total del día, el efectivo, el neto ni los reportes.\n• El arqueo y el cierre se hacen a ciegas (sin ver lo esperado).\n• Para ver todo: 🔒 Modo dueño con tu PIN (se bloquea solo).\n\nTu celular no cambia. ¿Prenderlo?')) return;
  if (typeof _cajaIsOwner !== 'undefined' && _cajaIsOwner && typeof lockCajaOwner === 'function') lockCajaOwner();
  tpMostradorPoner(true);
  toast('🙈 Modo mostrador prendido: sin tu PIN no se ve la plata', 'success');
}

// 💳 Cuánto se queda Getnet. Se carga una vez (y cuando cambie la comisión)
// y vale para todos los dispositivos. Solo el dueño (modo dueño).
async function configurarComisionTarjetas() {
  closeCajaMenu();
  const act = (typeof tarjetaCfg === 'function') ? tarjetaCfg() : { debito: 0, credito: 0 };
  const pedir = (txt, v) => {
    const r = prompt(txt, v ? String(v).replace('.', ',') : '');
    if (r === null) return null;
    const n = parseFloat(String(r).replace('%', '').replace(',', '.').trim());
    return isNaN(n) || n < 0 || n > 50 ? NaN : n;
  };
  const deb = pedir('💳 ¿Qué % te descuenta Getnet en DÉBITO?\n(comisión + IVA + retenciones, mirá una liquidación)\nEj: 1,8', act.debito);
  if (deb === null) return;
  const cre = pedir('💳 ¿Qué % te descuenta Getnet en CRÉDITO?\nEj: 3,5', act.credito);
  if (cre === null) return;
  if (isNaN(deb) || isNaN(cre)) { toast('Porcentaje inválido: escribilo como 1,8', 'error'); return; }
  try {
    await db.collection('config').doc('tarjetas').set({ debito: deb, credito: cre, actualizado: new Date().toISOString() });
    try { localStorage.setItem('tpTarjetas', JSON.stringify({ debito: deb, credito: cre })); } catch {}
    toast(`💳 Guardado: débito ${deb}% · crédito ${cre}%. Vale para los cobros de ahora en adelante.`, 'success');
  } catch (e) {
    console.error('comisión tarjetas:', e);
    toast('No se pudo guardar', 'error');
  }
}

// ══════════════════════════════════════════
//  BUSCAR EN VENTAS — todas las fechas (no solo el día que estás viendo)
// ══════════════════════════════════════════
const _VS_PERIODOS = [
  { d: 30,  label: '30 días' },
  { d: 90,  label: '3 meses' },
  { d: 365, label: '1 año' },
];
let _vsPeriodo = 90;
let _vsCache = {};      // { dias: [movs] } — se lee una vez por período/sesión
let _vsLoading = false;
let _vsTipo = 'todos';  // todos | ingreso | egreso

// Si se registra o se borra un movimiento, lo que está cacheado dejó de ser
// cierto: la venta que acabás de cargar tiene que aparecer en la búsqueda.
function _vsInvalidar() { _vsCache = {}; }

function openVentasSearch() {
  if (typeof tpFrenar === 'function' && tpFrenar('reporte', 'buscar en las ventas')) return;
  const inp = document.getElementById('vsearch-input');
  if (inp) inp.value = '';
  _vsTipo = 'todos';
  _vsRenderChips();
  document.getElementById('vsearch-overlay').classList.remove('hidden');
  document.getElementById('vsearch-modal').classList.remove('hidden');
  _vsLoad(_vsPeriodo);
  setTimeout(() => inp?.focus(), 150);
}

function closeVentasSearch() {
  document.getElementById('vsearch-overlay').classList.add('hidden');
  document.getElementById('vsearch-modal').classList.add('hidden');
}

function _vsRenderChips() {
  const cont = document.getElementById('vsearch-chips');
  if (!cont) return;
  const periodos = _VS_PERIODOS.map(p =>
    `<button class="precio-chip${p.d === _vsPeriodo ? ' precio-chip--active' : ''}" onclick="_vsSetPeriodo(${p.d})">${p.label}</button>`
  ).join('');
  // Filtro por tipo: buscar "repuesto" traía las compras mezcladas con las
  // ventas y no había forma de quedarse con unas u otras.
  const tipos = [['todos', 'Todo'], ['ingreso', '💰 Ingresos'], ['egreso', '💸 Egresos']].map(([k, t]) =>
    `<button class="precio-chip${_vsTipo === k ? ' precio-chip--active' : ''}" onclick="_vsSetTipo('${k}')">${t}</button>`
  ).join('');
  // En dos filas: mezclados, "Todo" quedaba al lado de "1 año" y parecía otro
  // período.
  cont.innerHTML = `<div class="vsearch-chip-row">${periodos}</div>`
                 + `<div class="vsearch-chip-row">${tipos}</div>`;
}

function _vsSetPeriodo(d) {
  _vsPeriodo = d;
  _vsRenderChips();
  _vsLoad(d);
}

function _vsSetTipo(t) {
  _vsTipo = t;
  _vsRenderChips();
  _vsearchRender();
}

async function _vsLoad(dias) {
  if (_vsCache[dias]) { _vsearchRender(); return; }
  const info = document.getElementById('vsearch-info');
  const res  = document.getElementById('vsearch-results');
  if (info) info.textContent = 'Cargando movimientos…';
  if (res) res.innerHTML = '';
  _vsLoading = true;
  try {
    // Desde el día de ACÁ, anclado al mediodía: con toISOString() a secas,
    // después de las 21:00 el rango arrancaba un día tarde.
    const hoy = (typeof _todayAR === 'function') ? _todayAR() : new Date().toISOString().slice(0, 10);
    const desde = new Date(hoy + 'T12:00:00');
    desde.setDate(desde.getDate() - dias);
    const desdeStr = `${desde.getFullYear()}-${String(desde.getMonth() + 1).padStart(2, '0')}-${String(desde.getDate()).padStart(2, '0')}`;
    const snap = await db.collection('caja_movimientos')
      .where('fecha', '>=', desdeStr)
      .get();
    _vsCache[dias] = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  } catch (e) {
    console.error('buscar ventas:', e);
    if (info) info.textContent = e?.code === 'resource-exhausted'
      ? '⚠️ Cupo de Firebase agotado, probá más tarde'
      : 'Error cargando los movimientos';
    _vsLoading = false;
    return;
  }
  _vsLoading = false;
  _vsearchRender();
}

// Texto donde se busca: descripción, ítems del carrito, cliente, N° de orden,
// el monto y la fecha.
//
// El monto va en las DOS formas ("50000" y "50.000") porque el cajero escribe
// cualquiera de las dos, y la fecha también en formato de acá ("14/08/2026"),
// que es como uno se acuerda de una venta.
function _vsTexto(m) {
  const items = Array.isArray(m.items) ? m.items.map(i => i.nombre).join(' ') : '';
  const monto = Number(m.monto) || 0;
  const f = String(m.fecha || '');
  return [
    m.descripcion, m.itemNombre, items, m.categoria, m.metodoPago, m.metodoPago2, (Array.isArray(m.pagos) ? m.pagos.map(p => p.metodo).join(' ') : ''),
    m.vendedor, m.clienteNombre, m.clienteTel, m.clienteDni,
    m.repairNOrden ? '#' + m.repairNOrden + ' orden ' + m.repairNOrden : '',
    m.comprobanteNro || '',
    monto ? String(monto) + ' ' + monto.toLocaleString('es-AR') : '',
    f, f.split('-').reverse().join('/'),
  ].filter(Boolean).join(' ');
}

// El filtro de verdad. Usa searchMatch (utils.js), que normaliza acentos y
// expande sinónimos: antes se comparaba con includes() a secas sobre el texto
// en minúsculas, así que buscar "reparacion" no encontraba "Reparación" y
// "modulo" no encontraba "Módulo". Es lo que hacía sentir que no andaba.
function _vsFiltrar(movs, q, tipo) {
  return movs.filter(m => {
    if (tipo && tipo !== 'todos' && m.tipo !== tipo) return false;
    if (!q) return true;
    return (typeof searchMatch === 'function')
      ? searchMatch([_vsTexto(m)], q)
      : _vsTexto(m).toLowerCase().includes(q.toLowerCase());
  });
}

function _vsearchRender() {
  const res  = document.getElementById('vsearch-results');
  const info = document.getElementById('vsearch-info');
  if (!res || _vsLoading) return;
  const q = (document.getElementById('vsearch-input')?.value || '').trim();
  const todos = _vsCache[_vsPeriodo] || [];

  const hits = _vsFiltrar(todos, q, _vsTipo);
  hits.sort((a, b) => (b.fecha || '').localeCompare(a.fecha || '') || (b.createdAt || '').localeCompare(a.createdAt || ''));

  // Los dos totales por separado. Antes decía "ingresos $0" al buscar un
  // egreso, que no ayudaba a nadie.
  const totIng = hits.reduce((s, m) => s + (m.tipo === 'ingreso' ? (Number(m.monto) || 0) : 0), 0);
  const totEg  = hits.reduce((s, m) => s + (m.tipo === 'egreso'  ? (Number(m.monto) || 0) : 0), 0);
  if (info) {
    if (!hits.length) {
      info.innerHTML = q
        ? 'Sin resultados en el período — probá ampliarlo ↑'
        : 'No hay movimientos en el período';
    } else {
      const partes = [`<b>${hits.length}</b> ${q ? 'resultado' + (hits.length !== 1 ? 's' : '') : 'movimiento' + (hits.length !== 1 ? 's' : '')}`];
      if (totIng > 0) partes.push(`💰 ${fmt(totIng)}`);
      if (totEg  > 0) partes.push(`💸 ${fmt(totEg)}`);
      // Sin búsqueda se muestran los últimos: que se note que no es todo
      if (!q && hits.length > 60) partes.push('mostrando los 60 más nuevos');
      info.innerHTML = partes.join(' · ');
    }
  }

  res.innerHTML = hits.slice(0, 60).map(m => {
    const f = (m.fecha || '').split('-').reverse().join('/');
    const hora = typeof m.createdAt === 'string'
      ? new Date(m.createdAt).toLocaleTimeString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit' })
      : '';
    const signo = m.tipo === 'ingreso' ? '+' : '−';
    const inf = _metodoInfo(metodoCanonico(m.metodoPago));
    return `<div class="vsearch-item" onclick="_vsGoTo('${esc(m.fecha || '')}')">
      <div class="vsearch-item-main">
        <span class="vsearch-item-desc">${esc(m.descripcion || '—')}</span>
        <span class="vsearch-item-meta">${f}${hora ? ' · ' + hora : ''} · ${esc(m.categoria || '')}${m.repairNOrden ? ' · 🔧 #' + m.repairNOrden : ''}</span>
        <span class="vsearch-item-meta ${inf.cls}">${inf.icon} ${esc(inf.short)}${
          m.clienteNombre ? ' · 🧑 ' + esc(m.clienteNombre) : ''}${
          m.vendedor ? ' · 👤 ' + esc(m.vendedor) : ''}</span>
      </div>
      <span class="vsearch-item-monto mov-${esc(m.tipo)}">${signo}${fmt(m.monto)}</span>
    </div>`;
  }).join('') + (hits.length > 60 ? `<p class="vsearch-info">…y ${hits.length - 60} más. Afiná la búsqueda.</p>` : '');
}

// Abrir el buscador global arrastrando lo que ya se tipeó en el buscador del día
function _vsFromDay() {
  const q = (document.getElementById('mov-search')?.value || '').trim();
  openVentasSearch();
  if (q) setTimeout(() => {
    const inp = document.getElementById('vsearch-input');
    if (inp) { inp.value = q; _vsearchRender(); }
  }, 200);
}

// Ir al día de ese movimiento
function _vsGoTo(fecha) {
  if (!fecha) return;
  closeVentasSearch();
  if (typeof setDate === 'function') setDate(fecha);
}

// ══════════════════════════════════════════
//  COMPROBANTE DE VENTA — picker de equipo + prefill del generador
// ══════════════════════════════════════════
// Alan (04/12): "en vender equipo desde la caja no cargan los equipos". Desde
// el 06/08 (cupo de Firebase) la caja pide el stock recién al abrir un cobro
// (＋ Ingreso); "Vender equipo" no lo pedía, así que si no se había abierto
// un cobro antes la lista salía vacía ("No hay equipos en stock"). Ahora lo
// pide al abrirse, muestra "Cargando…" y se repinta sola cuando llegan.
function _comprobanteRepintar() {
  const m = document.getElementById('comprobante-modal');
  if (m && !m.classList.contains('hidden')) _renderComprobanteList();
}

function openComprobanteModal() {
  listenCajaStock();
  const inp = document.getElementById('comprobante-search');
  if (inp) inp.value = '';
  _renderComprobanteList();
  document.getElementById('comprobante-overlay').classList.remove('hidden');
  document.getElementById('comprobante-modal').classList.remove('hidden');
  setTimeout(() => inp?.focus(), 150);
}
function closeComprobanteModal() {
  document.getElementById('comprobante-overlay').classList.add('hidden');
  document.getElementById('comprobante-modal').classList.add('hidden');
}
function _renderComprobanteList() {
  const cont = document.getElementById('comprobante-list');
  if (!cont) return;
  const q = (document.getElementById('comprobante-search')?.value || '').trim().toLowerCase();
  const todos = (Array.isArray(CAJA_STOCK) ? CAJA_STOCK : []).filter(p => !p.vendido);
  if (!todos.length && !_cajaStockEstado) {
    cont.innerHTML = '<p class="comprobante-empty">⏳ Cargando los equipos del stock…</p>';
    return;
  }
  if (!todos.length && _cajaStockEstado === 'error') {
    cont.innerHTML = '<p class="comprobante-empty">⚠️ No se pudieron traer los equipos (¿sin conexión?). Cerrá y probá de nuevo, o hacelo <b>En blanco</b>.</p>';
    return;
  }
  const sinTilde = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  let items = todos;
  if (q) {
    const terms = sinTilde(q).split(/\s+/).filter(Boolean);
    items = items.filter(p => {
      const hay = sinTilde(`${p.marca || ''} ${p.modelo || ''} ${p.almacenamiento || ''} ${p.color || ''} ${p.imei || ''} ${p.codigoCorto || ''}`);
      return terms.every(t => hay.includes(t));
    });
  }
  if (!items.length) {
    cont.innerHTML = `<p class="comprobante-empty">${q ? 'Sin equipos para esa búsqueda' : 'No hay equipos en stock'} · podés hacerlo <b>En blanco</b></p>`;
    return;
  }
  // Ordenados por marca y modelo. Antes se veían los primeros 20 sin avisar:
  // con más equipos, los demás no aparecían aunque estuvieran en el stock.
  items = items.slice().sort((a, b) => `${a.marca || ''} ${a.modelo || ''}`.localeCompare(`${b.marca || ''} ${b.modelo || ''}`, 'es'));
  const MAX = 60;
  const resto = items.length > MAX ? items.length - MAX : 0;
  cont.innerHTML = `<p class="comprobante-cuenta">${q ? `${items.length} de ${todos.length} equipos` : `${todos.length} equipo${todos.length === 1 ? '' : 's'} en stock`}</p>` + items.slice(0, MAX).map(p => {
    const specs = [p.almacenamiento, p.ram ? p.ram + ' RAM' : '', p.bateria ? '🔋' + p.bateria + '%' : '', p.estado].filter(Boolean).join(' · ');
    const precio = p.moneda === 'usd' && p.precioUSD ? `u$${p.precioUSD.toLocaleString('es-AR')}` : (p.precio ? '$' + p.precio.toLocaleString('es-AR') : '—');
    // IMEI destacado: es lo único que diferencia dos equipos del mismo modelo
    const imei = p.imei
      ? `<span class="comprobante-item-imei">🔑 ${esc(p.imei)}</span>`
      : `<span class="comprobante-item-imei comprobante-item-imei--none">sin IMEI cargado</span>`;
    // La foto del equipo, si tiene (la misma de la página de equipos)
    const foto = Array.isArray(p.fotos) && p.fotos[0]
      ? `<img class="comprobante-item-foto" src="${esc(p.fotos[0])}" alt="" loading="lazy">`
      : '<span class="comprobante-item-foto comprobante-item-foto--no">📱</span>';
    const marcas = [p.reservado ? '<span class="comprobante-tag">🔖 Reservado</span>' : '',
      (p.origen === 'canje' || p.canje) ? '<span class="comprobante-tag">🔄 Canje</span>' : ''].join('');
    return `<div class="comprobante-item" onclick="_abrirComprobante('${esc(p.id)}')">
      ${foto}
      <div class="comprobante-item-info">
        <span class="comprobante-item-name">${esc(p.marca)} ${esc(p.modelo)}${marcas}</span>
        ${specs ? `<span class="comprobante-item-meta">${esc(specs)}</span>` : ''}
        ${imei}
      </div>
      <span class="comprobante-item-precio">${precio}</span>
    </div>`;
  }).join('') + (resto ? `<p class="comprobante-cuenta">…y ${resto} más: escribí arriba para encontrarlos</p>` : '');
}
// Anota en `actividad` (lo que lee la campanita). `logActivity` vive en
// repairs.js, que caja.html no carga: si algún día se cargara, se usa esa.
async function _logActividadCaja({ tipo, desc, repairId, tecnico, extra = {} }) {
  if (typeof logActivity === 'function') return logActivity({ tipo, desc, repairId, tecnico, extra });
  try {
    await db.collection('actividad').add({
      tipo, desc,
      repairId: repairId || null,
      tecnico:  tecnico  || null,
      extra,
      fecha: new Date().toISOString(),
    });
  } catch (e) { /* silencioso: no vale romper un cobro por el log */ }
}

function _metodoDesdeTexto(t) {
  const s = (t || '').toLowerCase();
  // La transferencia en dólares va aparte (no es una transferencia en pesos)
  if (s.includes('transfer') && (s.includes('usd') || s.includes('dólar') || s.includes('dolar') || s.includes('u$'))) return 'Transferencia USD';
  if (s.includes('transfer')) return 'Transferencia';
  if (s.includes('mercado')) return 'MercadoPago';
  if (s.includes('crédit') || s.includes('credit')) return 'Tarjeta crédito';
  if (s.includes('débit') || s.includes('debit') || s.includes('tarjeta')) return 'Tarjeta débito';
  if (s.includes('dólar') || s.includes('dolar') || s.includes('usd')) return 'Dólares';
  return 'Efectivo';
}

// ══════════════════════════════════════════
//  BARRA DEL DÓLAR
//  ─────────────────────────────────────────
//  Compra y venta salen de la API pública (no gasta cupo de Firebase).
//  "La app usa" es getCurrentDolar(): la venta con el recargo del local, o el
//  valor cargado a mano en Configuración. Se muestra aparte porque si no, el
//  dueño ve "venta 1.545" y la app convirtiendo a 1.555 y no entiende nada.
// ══════════════════════════════════════════
async function pintarDolarBar(forzar) {
  const bar = document.getElementById('dolar-bar');
  if (!bar || typeof dolarDetalle !== 'function') return;
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  const d = await dolarDetalle(forzar);
  const usa = (typeof getCurrentDolar === 'function') ? (getCurrentDolar() || 0) : 0;

  if (d && d.manual) {
    // Cargado a mano: las cifras de la API no se usan, así que no se muestran
    bar.classList.add('dolar-bar--manual');
    set('dolar-compra', '—');
    set('dolar-venta', '—');
    set('dolar-usa', usa ? `a mano · $${usa.toLocaleString('es-AR')}` : 'a mano');
    return;
  }
  bar.classList.remove('dolar-bar--manual');
  if (!d) {
    set('dolar-compra', '—'); set('dolar-venta', '—');
    set('dolar-usa', 'sin conexión');
    return;
  }
  set('dolar-compra', d.compra ? '$' + d.compra.toLocaleString('es-AR') : '—');
  set('dolar-venta',  d.venta  ? '$' + d.venta.toLocaleString('es-AR')  : '—');
  // Solo se aclara si es distinto de la venta, para no repetir el mismo número
  set('dolar-usa', (usa && usa !== d.venta) ? `la app usa $${usa.toLocaleString('es-AR')}` : '');
}

async function refrescarDolarBar() {
  const bar = document.getElementById('dolar-bar');
  bar?.classList.add('dolar-bar--cargando');
  await pintarDolarBar(true);
  bar?.classList.remove('dolar-bar--cargando');
  const d = await dolarDetalle();
  if (d && !d.manual) {
    const h = (typeof dolarHora === 'function') ? dolarHora(d.at) : '';
    toast(h ? `💵 Cotización actualizada · ${h}` : '💵 Cotización actualizada', 'success');
  }
}

// ══════════════════════════════════════════
//  PLANES DE AHORRO
//  ─────────────────────────────────────────
//  El cliente va dejando plata a cuenta de un equipo y al completar se lo
//  lleva. Reglas del negocio (están escritas en el comprobante):
//   · El precio queda CONGELADO hasta la fecha límite. Pasado el plazo, lo
//     entregado conserva su valor en pesos y se aplica al precio del día.
//   · Si abandona, lo entregado NO se devuelve en efectivo: queda como
//     crédito para otra compra en el local.
//   · El equipo puede ser uno del stock (queda reservado, reusando los
//     campos `reserva*` que ya existían) o uno a pedido, descrito a mano.
//
//  CUPO: la colección `planes` se lee con un .get() puntual al abrir la
//  sección, NUNCA con un listener. Son pocos documentos y se miran poco.
//  Después de escribir se actualiza la copia local en memoria, sin releer.
// ══════════════════════════════════════════
let PLANES = [];
let _planesLeidos = false;
let _planSel      = null;   // id del plan abierto en el detalle
let _planStockId  = null;   // equipo del stock elegido en el alta
let _planModo     = 'ahorro'; // 'ahorro' | 'llevaYa' (🤝 se lo lleva hoy y paga en cuotas)

const _planPagado  = p => Number(p?.pagado) || 0;
const _planPrecio  = p => Number(p?.precioPactado) || 0;
const _planFalta   = p => p.estado === 'anulado' ? 0 : Math.max(0, _planPrecio(p) - _planPagado(p));
const _planPct     = p => (_planPrecio(p) > 0 ? Math.min(100, Math.round(_planPagado(p) * 100 / _planPrecio(p))) : 0);
const _planCompleto = p => _planPrecio(p) > 0 && _planPagado(p) >= _planPrecio(p);
// En el plan en cuotas la fecha límite es la última cuota: el atraso se mira
// cuota por cuota (pqEstado), no con "plazo vencido"
const _planVencido = p => !!p?.fechaLimite && p.estado === 'activo' && !_planYa(p) && p.fechaLimite < _planHoy();
const _planYa  = p => typeof pqEsLlevaYa === 'function' && pqEsLlevaYa(p);
const _planHoy = () => (typeof _todayAR === 'function' ? _todayAR() : new Date().toISOString().slice(0, 10));
const _planCuotas = p => (_planYa(p) && typeof pqEstado === 'function') ? pqEstado(p, _planHoy()) : null;

async function _cargarPlanes(forzar) {
  if (_planesLeidos && !forzar) return;
  try {
    const snap = await db.collection('planes').orderBy('createdAt', 'desc').limit(100).get();
    PLANES = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    _planesLeidos = true;
  } catch (e) {
    console.error('cargar planes:', e);
    toast('No se pudieron cargar los planes', 'error');
  }
}

// ── Lista ─────────────────────────────────
let _planFiltro = 'activo';

async function openPlanesModal() {
  document.getElementById('planes-overlay')?.classList.remove('hidden');
  document.getElementById('planes-modal')?.classList.remove('hidden');
  const cont = document.getElementById('planes-lista');
  if (cont) cont.innerHTML = '<p class="planes-empty">Cargando…</p>';
  await _cargarPlanes();
  _renderPlanes();
}

function closePlanesModal() {
  document.getElementById('planes-overlay')?.classList.add('hidden');
  document.getElementById('planes-modal')?.classList.add('hidden');
}

function setPlanFiltro(f) { _planFiltro = f; _renderPlanes(); }

function _renderPlanes() {
  const cont = document.getElementById('planes-lista');
  if (!cont) return;
  const chips = document.getElementById('planes-chips');
  if (chips) {
    chips.innerHTML = [['activo', 'Activos'], ['cuotas', '🤝 Deben'], ['entregado', 'Entregados'], ['cancelado', 'Cancelados'], ['todos', 'Todos']]
      .map(([k, t]) => `<button type="button" class="planes-chip${_planFiltro === k ? ' planes-chip--on' : ''}" onclick="setPlanFiltro('${k}')">${t}</button>`)
      .join('');
  }
  let lista = PLANES.filter(p => _planFiltro === 'todos'
    || (_planFiltro === 'cuotas' ? (_planYa(p) && (p.estado || 'activo') === 'activo') : (p.estado || 'activo') === _planFiltro || (_planFiltro === 'cancelado' && p.estado === 'anulado')));
  // 🔍 El cliente viene con su hoja: se lo busca por N°, nombre, DNI o teléfono
  const q = document.getElementById('planes-buscar')?.value || '';
  if (q.trim() && typeof pcBuscar === 'function') lista = pcBuscar(PLANES, q);
  if (!lista.length) {
    cont.innerHTML = `<p class="planes-empty">No hay planes ${_planFiltro === 'todos' ? 'cargados' : 'en este estado'}.</p>`;
    return;
  }
  cont.innerHTML = lista.map(p => {
    const eq = `${p.equipo?.marca || ''} ${p.equipo?.modelo || ''}`.trim() || 'Equipo a definir';
    const pct = _planPct(p);
    const cq = p.estado === 'activo' ? _planCuotas(p) : null;
    return `<button type="button" class="plan-row" onclick="openPlanDetalle('${esc(p.id)}')">
      <div class="plan-row-top">
        <span class="plan-row-cli">N°${esc(String(p.nro || '?'))} · ${esc(p.cliente?.nombre || 'Sin nombre')}</span>
        <span class="plan-row-monto">${fmt(_planPagado(p))} / ${fmt(_planPrecio(p))}</span>
      </div>
      <span class="plan-row-eq">📱 ${esc(eq)}</span>
      <div class="plan-bar"><div class="plan-bar-f" style="width:${pct}%"></div></div>
      <div class="plan-row-bot">
        ${p.estado === 'anulado' ? '' : `<span>${pct}% · ${_planYa(p) ? 'debe' : 'falta'} ${fmt(_planFalta(p))}</span>`}
        ${_planYa(p) && p.estado === 'activo' ? '<span class="plan-tag">🤝 Ya se lo llevó</span>' : ''}
        ${cq && cq.atrasadas ? `<span class="plan-tag plan-tag--warn">⚠️ ${cq.atrasadas === 1 ? 'Cuota atrasada' : cq.atrasadas + ' cuotas atrasadas'}</span>` : ''}
        ${cq && !cq.atrasadas && cq.proxima && typeof pqDiasPara === 'function' && pqDiasPara(cq.proxima.vence, _planHoy()) <= 3 ? `<span class="plan-tag plan-tag--warn">⏰ ${['Vence hoy', 'Vence mañana'][pqDiasPara(cq.proxima.vence, _planHoy())] || `Vence en ${pqDiasPara(cq.proxima.vence, _planHoy())} días`}</span>` : ''}
        ${_planCompleto(p) && p.estado === 'activo' && !_planYa(p) ? '<span class="plan-tag plan-tag--ok">✅ Completo</span>' : ''}
        ${_planVencido(p) ? '<span class="plan-tag plan-tag--warn">⚠️ Plazo vencido</span>' : ''}
        ${p.estado === 'entregado' ? `<span class="plan-tag${_planYa(p) ? ' plan-tag--ok' : ''}">${_planYa(p) ? '✅ Pagado' : '📦 Entregado'}</span>` : ''}
        ${p.estado === 'cancelado' ? `<span class="plan-tag plan-tag--warn">Crédito ${fmt(p.creditoRestante || 0)}</span>` : ''}
        ${p.estado === 'anulado' ? `<span class="plan-tag plan-tag--warn">✕ Anulado${p.creditoRestante > 0 ? ` · crédito ${fmt(p.creditoRestante)}` : ''}</span>` : ''}
      </div>
    </button>`;
  }).join('');
}

// ── Alta ──────────────────────────────────
function openPlanForm() {
  _planStockId = null;
  const set = (k, v) => { const el = document.getElementById(k); if (el) el.value = v == null ? '' : String(v); };
  ['pf-cli-nombre', 'pf-cli-dni', 'pf-cli-tel', 'pf-marca', 'pf-modelo', 'pf-capacidad',
   'pf-color', 'pf-desc', 'pf-precio', 'pf-cuota', 'pf-pago1', 'pf-buscar', 'pf-garantia'].forEach(k => set(k, ''));
  set('pf-plazo', 90);
  set('pf-ncuotas', 3); set('pf-cada', 30);
  set('pf-primera', (typeof pqSumarDias === 'function') ? pqSumarDias(_planHoy(), 30) : '');
  planModalidad('ahorro');
  // Los equipos del stock: si nadie abrió "Vender equipo" todavía, no estaban
  try { listenCajaStock(); } catch (e) { console.warn('stock (plan):', e && e.message); }
  set('pf-vendedor', localStorage.getItem('cajaVendedor') || ARQUEO?.vendedor || '');
  const reg = document.getElementById('pf-reg-caja'); if (reg) reg.checked = true;
  _planBuscarStock();
  document.getElementById('planform-overlay')?.classList.remove('hidden');
  document.getElementById('planform-modal')?.classList.remove('hidden');
}

// Falta un dato en el alta: avisa CUÁL, lleva la pantalla hasta el campo y lo
// marca en rojo hasta que se escribe algo
function _planFaltaDato(ids, msg) {
  toast('⚠️ ' + msg, 'error');
  const lista = Array.isArray(ids) ? ids : [ids];
  lista.forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.add('pf-falta');
    el.addEventListener('input', () => el.classList.remove('pf-falta'), { once: true });
  });
  const primero = document.getElementById(lista[0]);
  if (primero) {
    try { primero.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {}
    setTimeout(() => { try { primero.focus({ preventScroll: true }); } catch (e) {} }, 350);
  }
}

// 🐷 Ahorra y después se lo lleva  /  🤝 Se lo lleva hoy y paga en cuotas
function planModalidad(m) {
  _planModo = m === 'llevaYa' ? 'llevaYa' : 'ahorro';
  const ya = _planModo === 'llevaYa';
  document.getElementById('pf-modo-ahorro')?.classList.toggle('pf-modo-b--on', !ya);
  document.getElementById('pf-modo-ya')?.classList.toggle('pf-modo-b--on', ya);
  document.querySelectorAll('#planform-modal .pf-solo-ahorro').forEach(el => el.classList.toggle('hidden', ya));
  document.querySelectorAll('#planform-modal .pf-solo-ya').forEach(el => el.classList.toggle('hidden', !ya));
  const txt = (id, t) => { const el = document.getElementById(id); if (el) el.textContent = t; };
  txt('pf-titulo', ya ? '🤝 Se lo lleva hoy y paga en cuotas' : '🐷 Nuevo plan de ahorro');
  txt('pf-precio-lbl', ya ? 'Precio final * (ya con lo que le sumes)' : 'Precio pactado *');
  txt('pf-pago1-sec', ya ? 'Lo que deja hoy (anticipo)' : 'Primera entrega (opcional)');
  txt('pf-pago1-lbl', ya ? 'Deja hoy' : 'Monto');
  txt('pf-buscar-lbl', ya ? 'Buscar en el stock * (sale vendido hoy)' : 'Buscar en el stock (opcional)');
  const btn = document.getElementById('pf-confirm');
  if (btn) btn.textContent = ya ? '🤝 Entregar' : '🐷 Crear el plan';
  _planBuscarStock();   // la lista / el cartel del equipo elegido cambian ("reservado" / "vendido")
  planCuotasPreview();
}

// Cómo quedan las cuotas mientras se cargan los números
function planCuotasPreview() {
  const cont = document.getElementById('pf-cuotas-prev');
  if (!cont) return;
  if (_planModo !== 'llevaYa' || typeof pqArmar !== 'function') { cont.innerHTML = ''; return; }
  const n = k => { const x = parseInt(String(document.getElementById(k)?.value || '').replace(/[^\d]/g, ''), 10); return isNaN(x) ? 0 : x; };
  const saldo = n('pf-precio') - n('pf-pago1');
  if (saldo <= 0) { cont.innerHTML = '<p class="planes-empty">Cargá el precio final y lo que deja hoy: el resto se divide en cuotas.</p>'; return; }
  const cuotas = pqArmar(saldo, n('pf-ncuotas') || 1, n('pf-cada') || 30, document.getElementById('pf-primera')?.value || pqSumarDias(_planHoy(), 30));
  cont.innerHTML = `<p class="pf-saldo">Queda debiendo <b>${fmt(saldo)}</b>:</p>${pqCuotasHtml(cuotas)}`;
}

function closePlanForm() {
  document.getElementById('planform-overlay')?.classList.add('hidden');
  document.getElementById('planform-modal')?.classList.add('hidden');
}

// Buscador de equipos del stock para el alta. Elegir uno completa los campos
// y deja el equipo enganchado (queda reservado al crear el plan).
// Alan (24/12): "al hacer el plan nuevo no aparece la lista de equipos que
// hay ingresados". El stock de la caja solo se pedía al abrir "Vender
// equipo": entrando directo a Planes, la lista estaba vacía. Ahora el alta lo
// pide (listenCajaStock), muestra "Cargando…" hasta que llega, y la lista de
// equipos disponibles aparece entera sin escribir nada (escribir filtra).
function _planBuscarStock() {
  const cont = document.getElementById('pf-stock-res');
  if (!cont) return;
  const q = (document.getElementById('pf-buscar')?.value || '').trim().toLowerCase();
  if (!q && _planStockId) { _planElegidoCartel(); return; }
  const disponibles = (CAJA_STOCK || []).filter(p => !p.vendido && !p.reservado && !p.eliminado);
  if (!disponibles.length && !_cajaStockEstado) { cont.innerHTML = '<p class="planes-empty">⏳ Cargando los equipos del stock…</p>'; return; }
  if (!disponibles.length && _cajaStockEstado === 'error') { cont.innerHTML = '<p class="planes-empty">⚠️ No pude leer el stock. Revisá la conexión y volvé a abrir.</p>'; return; }
  const items = disponibles
    .filter(p => !q || `${p.marca || ''} ${p.modelo || ''} ${p.almacenamiento || ''} ${p.color || ''} ${p.imei || ''}`.toLowerCase().includes(q))
    .sort((a, b) => `${a.marca || ''} ${a.modelo || ''}`.localeCompare(`${b.marca || ''} ${b.modelo || ''}`, 'es', { numeric: true }));
  cont.innerHTML = items.length
    ? `<p class="pf-stock-cuenta">${q ? `${items.length} con "${esc(q)}"` : `${items.length} equipo${items.length === 1 ? '' : 's'} disponible${items.length === 1 ? '' : 's'} · escribí arriba para filtrar`}</p>
      <div class="pf-stock-lista">${items.slice(0, 60).map(p => `<button type="button" class="pf-stock-item" onclick="_planElegirStock('${esc(p.id)}')">
        <span>📱 ${esc(p.marca)} ${esc(p.modelo)}${p.almacenamiento ? ' · ' + esc(p.almacenamiento) : ''}${p.color ? ' · ' + esc(p.color) : ''}</span>
        <b>${p.precio ? fmt(p.precio) : '—'}</b>
      </button>`).join('')}</div>`
    : (q ? '<p class="planes-empty">Sin equipos disponibles para esa búsqueda.' : '<p class="planes-empty">No hay equipos disponibles en el stock.')
      + (_planModo === 'llevaYa' ? ' Para llevárselo en cuotas tiene que estar cargado en Stock.</p>' : ' Podés describirlo a mano abajo.</p>');
}

function _planElegirStock(id) {
  const p = (CAJA_STOCK || []).find(x => x.id === id);
  if (!p) return;
  _planStockId = id;
  const set = (k, v) => { const el = document.getElementById(k); if (el) el.value = v == null ? '' : String(v); };
  set('pf-marca', p.marca); set('pf-modelo', p.modelo);
  set('pf-capacidad', p.almacenamiento); set('pf-color', p.color);
  if (p.precio) set('pf-precio', p.precio);
  set('pf-garantia', p.garantiaMeses || '');   // la que se cargó con el equipo
  set('pf-buscar', '');
  _planElegidoCartel();
  planCuotasPreview();
}

// "✅ Samsung A25 — queda reservado / sale vendido hoy" (cambia con el tipo de plan)
function _planElegidoCartel() {
  const p = (CAJA_STOCK || []).find(x => x.id === _planStockId);
  const cont = document.getElementById('pf-stock-res');
  if (!p || !cont) return;
  cont.innerHTML = `<p class="pf-elegido">✅ ${esc(p.marca)} ${esc(p.modelo)} — ${_planModo === 'llevaYa' ? 'sale vendido hoy, se lo lleva' : 'queda reservado al crear el plan'}
    <button type="button" onclick="_planSoltarStock()">quitar</button></p>`;
}

function _planSoltarStock() {
  _planStockId = null;
  _planBuscarStock();   // vuelve a mostrar la lista para elegir otro
}

// Número de plan correlativo, con el mismo mecanismo que el N° de orden de
// las reparaciones: un contador en config, dentro de una transacción.
async function _proximoNroPlan() {
  const metaRef = db.collection('config').doc('planesMeta');
  let nro = 1;
  await db.runTransaction(async t => {
    const meta = await t.get(metaRef);
    nro = meta.exists ? (meta.data().nextPlanNum || 1) : 1;
    t.set(metaRef, { nextPlanNum: nro + 1 }, { merge: true });
  });
  return nro;
}

function _planFechaLimite(dias) {
  // Se parte del día de ACÁ (no de toISOString, que es UTC): después de las
  // 21:00 el UTC ya está en mañana y el plazo salía un día largo.
  const hoy = (typeof _todayAR === 'function') ? _todayAR() : new Date().toISOString().slice(0, 10);
  const d = new Date(hoy + 'T12:00:00');
  d.setDate(d.getDate() + (Number(dias) || 90));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function confirmPlan(duenoOk) {
  const btn = document.getElementById('pf-confirm');
  const v = k => (document.getElementById(k)?.value || '').trim();
  const n = k => { const x = parseInt(String(v(k)).replace(/[^\d]/g, ''), 10); return isNaN(x) ? 0 : x; };

  const nombre = v('pf-cli-nombre');
  const precio = n('pf-precio');
  const marca  = v('pf-marca'), modelo = v('pf-modelo');
  if (!nombre)  { _planFaltaDato('pf-cli-nombre', 'Falta el nombre del cliente (arriba de todo)'); return; }
  if (!precio)  { _planFaltaDato('pf-precio', 'Falta el precio'); return; }
  // (en cuotas el equipo sale del stock: ese aviso va más abajo)
  if (_planModo !== 'llevaYa' && !marca && !modelo && !v('pf-desc')) { _planFaltaDato('pf-buscar', 'Falta el equipo: elegilo del stock o describilo'); return; }

  // 🤝 Se lo lleva hoy y queda debiendo: equipo del stock, DNI, teléfono,
  // cuotas y el PIN del dueño (Alan, 24/12: "solo el dueño")
  const llevaYa = _planModo === 'llevaYa';
  let cuotas = [];
  if (llevaYa) {
    if (!_planStockId) { _planFaltaDato('pf-buscar', 'Falta elegir el equipo del stock (sale vendido hoy)'); return; }
    // Alan (24/12, captura): el aviso salía abajo y el DNI y el teléfono están
    // arriba de todo, fuera de la pantalla: no se sabía cuál faltaba ni dónde.
    // Ahora dice cuál, lleva hasta el campo y lo marca en rojo.
    const faltan = [!v('pf-cli-dni') && 'pf-cli-dni', !v('pf-cli-tel') && 'pf-cli-tel'].filter(Boolean);
    if (faltan.length) {
      _planFaltaDato(faltan, `Para dejarlo debiendo falta ${faltan.length === 2 ? 'el DNI y el teléfono' : faltan[0] === 'pf-cli-dni' ? 'el DNI' : 'el teléfono'} del cliente (arriba de todo)`);
      return;
    }
    const saldo = precio - n('pf-pago1');
    if (saldo <= 0) { toast('Si paga todo hoy no es en cuotas: vendelo normal', 'error'); return; }
    cuotas = pqArmar(saldo, n('pf-ncuotas') || 1, n('pf-cada') || 30, v('pf-primera') || pqSumarDias(_planHoy(), 30));
    if (!cuotas.length) { toast('Revisá las cuotas', 'error'); return; }
    const esDueno = typeof _cajaIsOwner !== 'undefined' && _cajaIsOwner;
    if (!esDueno && duenoOk !== true) {
      if (typeof requireCajaOwnerPin === 'function') requireCajaOwnerPin(() => confirmPlan(true), '🤝 Se lleva el equipo debiendo plata: PIN de dueño');
      else toast('Esto lo hace solo el dueño', 'error');
      return;
    }
  }

  if (btn) btn.disabled = true;
  try {
    const ahora   = new Date().toISOString();
    const plazo   = n('pf-plazo') || 90;
    const pago1   = n('pf-pago1');
    const metodo  = v('pf-pago1-metodo') || 'Efectivo';
    const regCaja = document.getElementById('pf-reg-caja')?.checked !== false;
    const vendedor = v('pf-vendedor');
    const nro = await _proximoNroPlan();

    const equipo = { stockId: _planStockId || null };
    if (marca) equipo.marca = marca;
    if (modelo) equipo.modelo = modelo;
    if (v('pf-capacidad')) equipo.almacenamiento = v('pf-capacidad');
    if (v('pf-color')) equipo.color = v('pf-color');
    if (v('pf-desc')) equipo.descripcion = v('pf-desc');
    if (_planStockId) {
      const s = (CAJA_STOCK || []).find(x => x.id === _planStockId);
      if (s?.imei) equipo.imei = s.imei;
      if (s?.estado) equipo.estado = s.estado;
      if (s?.bateria) equipo.bateria = s.bateria;
    }

    const cliente = { nombre };
    if (v('pf-cli-dni')) cliente.dni = v('pf-cli-dni');
    if (v('pf-cli-tel')) cliente.tlf = v('pf-cli-tel');

    const pagos = [];
    // 🔐 Cada entrega con su código del sistema (plan-entregas.js)
    if (pago1 > 0) pagos.push({ fecha: ahora, monto: pago1, metodo, codigo: (typeof pcNuevoCodigo === 'function') ? pcNuevoCodigo([]) : '', por: vendedor || '' });

    const plan = {
      nro, cliente, equipo,
      precioPactado: precio,
      plazoDias: plazo,
      fechaInicio: ahora,
      fechaLimite: llevaYa ? cuotas[cuotas.length - 1].vence : _planFechaLimite(plazo),
      cuotaSugerida: llevaYa ? cuotas[0].monto : (n('pf-cuota') || null),
      pagado: pago1,
      pagos,
      estado: 'activo',
      vendedor: vendedor || null,
      createdAt: ahora,
      _sourceDevice: (typeof getDeviceId === 'function') ? getDeviceId() : null,
    };
    const garMeses = llevaYa ? Math.min(36, n('pf-garantia')) : 0;
    let garHasta = null;
    if (garMeses > 0) { const g = new Date(ahora); g.setMonth(g.getMonth() + garMeses); garHasta = g.toISOString(); }
    const gar = garMeses > 0 ? { garantiaMeses: garMeses, garantiaHasta: garHasta } : {};
    if (llevaYa) Object.assign(plan, { modalidad: 'llevaYa', anticipo: pago1, cuotas, entregadoEn: ahora, plazoDias: null, ...gar });

    // 🤝 En cuotas se guarda TODO JUNTO o nada (una transacción): el plan, el
    // equipo vendido y el cobro. Antes iban de a uno: si se cortaba internet
    // en el medio, quedaba la deuda anotada y el equipo todavía a la venta. Y
    // si otro celu lo vendió recién, no deja (antes lo vendía dos veces).
    if (llevaYa) {
      const ref = db.collection('planes').doc();
      const stockRef = db.collection('stock').doc(_planStockId);
      const venta = {
        // Sale vendido HOY (el registro de vendidos y el informe lo cuentan hoy)
        vendido: true,
        fecha_venta: ahora,
        forma_pago: 'Plan en cuotas',
        vendedor: vendedor || null,
        clienteNombre: nombre,
        clienteDni: cliente.dni || null,
        clienteTel: cliente.tlf || null,
        planId: ref.id,
        planDebe: precio - pago1,
        ...gar,
        // Para volver a sacar el comprobante A5 desde la caja (reimprimirVentaA5)
        ventaComprobante: {
          precio, forma_pago: 'Plan en cuotas', saldoAbonado: pago1, vendedor: vendedor || '',
          clienteNombre: nombre, clienteDni: cliente.dni || '', clienteTel: cliente.tlf || '', fecha_venta: ahora, ...gar,
          notas: `Plan en cuotas N°${plan.nro} — saldo ${fmt(precio - pago1)} en cuotas: ${cuotas.map(c => `${c.n}) ${String(c.vence).split('-').reverse().join('/')} ${fmt(c.monto)}`).join(' · ')}`,
        },
      };
      // El cobro del anticipo es además LA VENTA DEL EQUIPO: queda marcado
      // (planEntregaEquipo) y cuenta en "📱 Equipos" de Ventas del día y en el
      // resumen de Telegram (Alan, 24/12: "que también contabilicen como
      // equipo vendido del día"). Sin anticipo se anota igual, en $0. No lleva
      // `stockId`: el equipo vuelve al stock anulando el plan, no borrando esto.
      const movAnt = regCaja ? _planMovDoc(Object.assign({ id: ref.id }, plan), pago1, metodo, ahora, pagos[0] && pagos[0].codigo, {
        planEntregaEquipo: true, planStockId: _planStockId, planPrecio: precio,
        itemNombre: [marca, modelo, plan.equipo.almacenamiento].filter(Boolean).join(' '),
      }) : null;
      await db.runTransaction(async t => {
        const s = await t.get(stockRef);
        if (!s.exists || s.data().vendido === true) throw new Error('EQUIPO_VENDIDO');
        t.set(ref, plan);
        t.update(stockRef, venta);
        if (movAnt) t.set(db.collection('caja_movimientos').doc(), movAnt);
      });
      plan.id = ref.id;
      if (typeof movStock === 'function') movStock({ tipo: 'equipo', id: _planStockId, cant: -1, motivo: 'venta', detalle: 'plan en cuotas N°' + (plan.nro || '') + ' · ' + nombre });
    } else {
      const ref = await db.collection('planes').add(plan);
      plan.id = ref.id;
    }

    // Plan ahorro: el equipo del stock queda reservado. Se reusan los campos
    // `reserva*` que ya existían, así el detalle de Stock lo muestra como
    // RESERVADO sin tocar nada de app.js.
    if (_planStockId && !llevaYa) {
      try {
        await db.collection('stock').doc(_planStockId).update({
          reservado: true,
          reservaCliente: nombre,
          reservaTelefono: cliente.tlf || null,
          reservaSena: pago1,
          reservaFechaLimite: plan.fechaLimite,
          reservaCreadaEn: ahora,
          planId: plan.id,
        });
        if (typeof movStock === 'function') movStock({ tipo: 'equipo', id: _planStockId, cant: 0, motivo: 'reserva', detalle: 'plan ahorro N°' + (plan.nro || '') + ' · ' + nombre });
      } catch (e) { console.error('reservar equipo del plan:', e); toast('Plan creado, pero no pude reservar el equipo', 'error'); }
    }

    if (!llevaYa && regCaja && pago1 > 0) await _planMovCaja(plan, pago1, metodo, ahora, pagos[0] && pagos[0].codigo);
    if (cliente.tlf && typeof upsertCliente === 'function') {
      upsertCliente({ tlf: cliente.tlf, nombre, dni: cliente.dni || '' }).catch(() => {});
    }
    _planLog(plan, llevaYa
      ? `Plan en cuotas N°${nro} — ${nombre} se llevó el equipo · dejó ${fmt(pago1)} · debe ${fmt(precio - pago1)} en ${cuotas.length} cuota${cuotas.length === 1 ? '' : 's'}`
      : `Plan ahorro N°${nro} abierto — ${nombre}${pago1 > 0 ? ' · ' + fmt(pago1) : ''}`);
    if (llevaYa && typeof tgNotify === 'function') {
      tgNotify(`🤝 <b>Se llevó el equipo debiendo — Plan N°${nro}</b>\n${esc(nombre)} · ${esc(`${marca} ${modelo}`.trim())}\nDejó ${tgMonto(pago1)} · debe ${tgMonto(precio - pago1)} en ${cuotas.length} cuota${cuotas.length === 1 ? '' : 's'} · 🕐 ${tgHora()}`);
    }

    PLANES.unshift(plan);
    closePlanForm();
    _renderPlanes();
    toast(llevaYa ? `🤝 Plan en cuotas N°${nro}: el equipo sale vendido` : `✅ Plan N°${nro} creado`, 'success');
    // La hoja del plan nuevo se imprime siempre (el cliente se la lleva con la
    // primera entrega ya anotada, con su código). En cuotas, aunque no deje
    // nada hoy: el cliente firma el cronograma y lo que debe.
    if (pago1 > 0 || llevaYa) setTimeout(() => _planImprimir(plan, pago1, metodo), 250);
  } catch (e) {
    console.error('confirmPlan:', e);
    toast(e?.message === 'EQUIPO_VENDIDO' ? '⚠️ Ese equipo ya figura vendido (¿lo vendieron recién en otro celu?). No se guardó nada'
      : e?.code === 'resource-exhausted'
      ? '⚠️ Cupo diario de Firebase agotado — el plan NO se guardó'
      : 'Error al crear el plan', 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
}

// ── Detalle y pagos ───────────────────────
function openPlanDetalle(id) {
  const p = PLANES.find(x => x.id === id);
  if (!p) return;
  _planSel = id;
  const eq = `${p.equipo?.marca || ''} ${p.equipo?.modelo || ''}`.trim() || (p.equipo?.descripcion || 'Equipo a definir');
  const pagos = Array.isArray(p.pagos) ? p.pagos : [];
  const activo = (p.estado || 'activo') === 'activo';
  const ya = _planYa(p);
  const cq = _planCuotas(p);

  document.getElementById('pd-tit').textContent = `${ya ? '🤝 Plan en cuotas' : '🐷 Plan'} N°${p.nro || '?'}`;
  document.getElementById('pd-body').innerHTML = `
    <div class="pd-cli">${esc(p.cliente?.nombre || 'Sin nombre')}${p.cliente?.tlf ? ` · ${esc(p.cliente.tlf)}` : ''}</div>
    <div class="pd-eq">📱 ${esc(eq)}${ya ? ` · se lo llevó el ${esc(String(p.entregadoEn || p.createdAt || '').slice(0, 10).split('-').reverse().join('/'))}` : p.equipo?.stockId ? ' · del stock (reservado)' : ' · a pedido'}</div>
    <div class="plan-bar plan-bar--big"><div class="plan-bar-f" style="width:${_planPct(p)}%"></div></div>
    <div class="pd-cifras">
      <div><span>${ya ? 'Precio final' : 'Pactado'}</span><b>${fmt(_planPrecio(p))}</b></div>
      <div><span>${ya ? 'Pagó' : 'Entregado'}</span><b>${fmt(_planPagado(p))}</b></div>
      <div class="pd-falta"><span>${ya ? 'Debe' : 'Falta'}</span><b>${fmt(_planFalta(p))}</b></div>
    </div>
    ${ya ? `${cq && cq.atrasadas && activo ? `<div class="pd-nota pd-nota--warn">⚠️ ${cq.atrasadas === 1 ? 'Tiene una cuota atrasada' : `Tiene ${cq.atrasadas} cuotas atrasadas`}: ${fmt(cq.montoAtrasado)} (hace ${cq.diasAtraso} día${cq.diasAtraso === 1 ? '' : 's'}).</div>` : ''}
    <div class="pd-meta">Anticipo ${fmt(p.anticipo || 0)} · ${(p.cuotas || []).length} cuota${(p.cuotas || []).length === 1 ? '' : 's'}${p.garantiaHasta ? ` · 🛡️ garantía hasta ${esc(pqFecha(p.garantiaHasta))}` : ''}</div>
    ${cq && p.estado !== 'anulado' ? pqCuotasHtml(cq.cuotas) : ''}` : `<div class="pd-meta">
      Precio congelado hasta <b>${esc(p.fechaLimite || '—')}</b>${_planVencido(p) ? ' <span class="plan-tag plan-tag--warn">plazo vencido</span>' : ''}
      ${p.cuotaSugerida ? ` · cuota sugerida ${fmt(p.cuotaSugerida)}` : ''}
    </div>`}
    ${pagos.length ? `<div class="pd-pagos">${pagos.map((x, i) => `
      <div class="pd-pago"><span>${i + 1}. ${esc(String(x.fecha || '').slice(0, 10))}</span>
      <span>${esc(x.metodo || '')}</span><b>${fmt(x.monto)}</b><code class="pd-cod" title="Código de la entrega">${esc(x.codigo || '—')}</code></div>`).join('')}</div>` : '<p class="planes-empty">Todavía no dejó ninguna entrega.</p>'}
    ${p.estado === 'cancelado' ? `<div class="pd-nota">Plan cancelado. Crédito a favor del cliente: <b>${fmt(p.creditoRestante || 0)}</b> para otra compra en el local.</div>` : ''}
    ${p.estado === 'anulado' ? `<div class="pd-nota pd-nota--warn">✕ Anulado el ${esc(p.anuladoEn ? new Date(p.anuladoEn).toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' }) : '')}: ${esc(p.anuladoMotivo || '')}. El equipo volvió al stock.${p.anuladoPlata === 'devolver' ? ` Se le devolvieron ${fmt(_planPagado(p))}.` : p.creditoRestante > 0 ? ` Le quedan <b>${fmt(p.creditoRestante)}</b> a favor para otra compra.` : ''}</div>` : ''}
    ${p.estado === 'entregado' ? `<div class="pd-nota">${ya ? `✅ Terminó de pagar el ${esc(String(p.pagadoEn || p.ultimoPago || '').slice(0, 10))}.` : `Equipo entregado el ${esc(String(p.entregadoEn || '').slice(0, 10))}.`}</div>` : ''}
  `;
  document.getElementById('pd-acciones').innerHTML = ya ? `
    ${activo ? `<button class="btn-primary" onclick="openPlanPago()">💵 Registrar pago de cuota</button>
    <button class="btn-secondary" onclick="planRecordarCuota()">🟢 Recordarle la cuota por WhatsApp</button>
    <button class="btn-secondary" onclick="_planVerificarSel()">🔎 Verificar la hoja</button>` : ''}
    ${p.estado !== 'anulado' ? `<button class="btn-secondary" onclick="_planImprimirSel()">🖨 Hoja de cuotas</button>
    <button class="btn-secondary" onclick="_planComprobanteVenta()">🧾 Comprobante de venta</button>
    <button class="btn-secondary pd-anular" onclick="planAnularAbrir()">✕ Anular el plan (dueño)</button>` : ''}
  ` : activo ? `
    <button class="btn-primary" onclick="openPlanPago()">💵 Registrar entrega</button>
    <button class="btn-secondary" onclick="_planVerificarSel()">🔎 Verificar la hoja</button>
    <button class="btn-secondary" onclick="_planImprimirSel()">🖨 Comprobante</button>
    ${_planCompleto(p) ? `<button class="btn-primary" onclick="entregarPlan()">📦 Entregar el equipo</button>` : ''}
    <button class="btn-secondary" onclick="cancelarPlan()">✕ Cancelar plan</button>
  ` : `<button class="btn-secondary" onclick="_planImprimirSel()">🖨 Comprobante</button>`;

  document.getElementById('plandet-overlay')?.classList.remove('hidden');
  document.getElementById('plandet-modal')?.classList.remove('hidden');
}

function closePlanDetalle() {
  document.getElementById('plandet-overlay')?.classList.add('hidden');
  document.getElementById('plandet-modal')?.classList.add('hidden');
  _planSel = null;
}

function _planVerificarSel() {
  const p = PLANES.find(x => x.id === _planSel);
  if (p && typeof pcVerificarAbrir === 'function') pcVerificarAbrir(p);
}

function _planImprimirSel() {
  const p = PLANES.find(x => x.id === _planSel);
  if (p) _planImprimir(p, 0, '');
}

// 🤝 El comprobante de venta A5 (garantía, estado del equipo) del plan en
// cuotas: el equipo ya se entregó, lo abonado es lo que lleva pagado.
function _planComprobanteVenta() {
  const p = PLANES.find(x => x.id === _planSel);
  if (!p) return;
  if (typeof printVentaTicket !== 'function') { toast('No se pudo abrir el comprobante', 'error'); return; }
  const debe = _planFalta(p);
  const cuotasTxt = (p.cuotas || []).map(c => `${c.n}) ${String(c.vence || '').split('-').reverse().join('/')} ${fmt(c.monto)}`).join(' · ');
  printVentaTicket(p.equipo?.stockId || null, {
    ...(p.equipo || {}),
    precio: _planPrecio(p),
    forma_pago: 'Plan en cuotas',
    saldoAbonado: _planPagado(p),
    vendedor: p.vendedor || '',
    clienteNombre: p.cliente?.nombre || '',
    clienteDni: p.cliente?.dni || '',
    clienteTel: p.cliente?.tlf || '',
    ...(p.garantiaMeses > 0 ? { garantiaMeses: p.garantiaMeses, garantiaHasta: p.garantiaHasta } : {}),
    notas: `Plan en cuotas N°${p.nro}${debe > 0 ? ` — saldo ${fmt(debe)} en cuotas: ${cuotasTxt}` : ' — cancelado en su totalidad'}`,
    fecha_venta: p.entregadoEn || p.createdAt || new Date().toISOString(),
  }, 'A5');
}

function _planImprimir(plan, monto, metodo) {
  if (typeof printPlanAhorro === 'function') printPlanAhorro(plan, monto, metodo);
  else toast('No se pudo abrir el comprobante', 'error');
}

function openPlanPago() {
  const p = PLANES.find(x => x.id === _planSel);
  if (!p) return;
  const set = (k, v) => { const el = document.getElementById(k); if (el) el.value = v == null ? '' : String(v); };
  const cq = _planCuotas(p);
  const tit = document.getElementById('pp-titulo'); if (tit) tit.textContent = cq ? '💵 Pago de cuota' : '💵 Entrega del plan';
  const btnPago = document.getElementById('pp-confirm'); if (btnPago) btnPago.textContent = cq ? '💵 Registrar el pago' : '💵 Registrar la entrega';
  // 🤝 En cuotas se propone lo que falta de la cuota que corresponde
  set('pp-monto', cq && cq.proxima ? cq.proxima.falta : (p.cuotaSugerida || ''));
  set('pp-metodo', 'Efectivo');
  const reg = document.getElementById('pp-reg-caja'); if (reg) reg.checked = true;
  document.getElementById('pp-info').textContent = cq
    ? `N°${p.nro} · ${p.cliente?.nombre || ''} — debe ${fmt(_planFalta(p))}${cq.proxima ? ` · cuota ${cq.proxima.n} (vence ${pqFecha(cq.proxima.vence)})${cq.atrasadas ? ' ⚠️ atrasada' : ''}` : ''}`
    : `N°${p.nro} · ${p.cliente?.nombre || ''} — falta ${fmt(_planFalta(p))}`;
  document.getElementById('planpago-overlay')?.classList.remove('hidden');
  document.getElementById('planpago-modal')?.classList.remove('hidden');
}

function closePlanPago() {
  document.getElementById('planpago-overlay')?.classList.add('hidden');
  document.getElementById('planpago-modal')?.classList.add('hidden');
}

// Movimiento de caja de una entrega del plan.
// `cuando` es la MISMA marca de tiempo que se guarda en el pago del plan: es
// lo que permite después borrar el movimiento y sacarle al plan ese pago
// exacto y no otro del mismo importe.
async function _planMovCaja(plan, monto, metodo, cuando, codigo, extra) {
  await db.collection('caja_movimientos').add(_planMovDoc(plan, monto, metodo, cuando, codigo, extra));
}
function _planMovDoc(plan, monto, metodo, cuando, codigo, extra) {
  const eq = `${plan.equipo?.marca || ''} ${plan.equipo?.modelo || ''}`.trim();
  const movPlan = {
    tipo: 'ingreso',
    categoria: 'Plan ahorro',
    descripcion: `Plan N°${plan.nro} — ${plan.cliente?.nombre || ''}${eq ? ' · ' + eq : ''}`,
    monto,
    metodoPago: metodo || 'Efectivo',
    fecha: currentDate,
    createdAt: cuando || new Date().toISOString(),
    planId: plan.id,
    esPlan: true,
    ...(_planYa(plan) ? { planLlevaYa: true } : {}),
    // 🔐 El código de la entrega: si se borra el movimiento y se deshace, el
    // pago vuelve con el mismo código (el que el cliente tiene anotado)
    ...(codigo ? { planCodigo: codigo } : {}),
    clienteNombre: plan.cliente?.nombre || null,
    clienteTel: plan.cliente?.tlf || null,
    vendedor: plan.vendedor || null,
    _sourceDevice: (typeof getDeviceId === 'function') ? getDeviceId() : null,
    ...(extra || {}),
  };
  if (typeof tarjetaAplicar === 'function') tarjetaAplicar(movPlan);   // 💳 lo que se queda Getnet
  return movPlan;
}

// Le saca a un plan una entrega que se borró de la caja. Se lee el documento
// para poder quitar el pago exacto del array: arrayRemove necesita el objeto
// idéntico y `fecha` es la única marca que lo identifica.
async function _planRevertirPago(planId, monto, createdAt) {
  const ref = db.collection('planes').doc(planId);
  const snap = await ref.get();
  if (!snap.exists) return;
  const d = snap.data();
  const pagos = Array.isArray(d.pagos) ? d.pagos : [];
  // El pago del plan y el movimiento de caja se graban con la misma marca de
  // tiempo. Si no aparece, se cae al último del mismo importe.
  let i = pagos.findIndex(p => p.fecha === createdAt && Number(p.monto) === monto);
  if (i < 0) i = pagos.map(p => Number(p.monto)).lastIndexOf(monto);
  const nuevos = i >= 0 ? pagos.filter((_, k) => k !== i) : pagos;
  const pagado = Math.max(0, (Number(d.pagado) || 0) - monto);
  await ref.update({ pagado, pagos: nuevos });

  // 🤝 Plan en cuotas que ya estaba pagado: si se borra un pago, vuelve a deber
  const reabrir = d.modalidad === 'llevaYa' && d.estado === 'entregado' && pagado < (Number(d.precioPactado) || 0);
  if (reabrir) await ref.update({ estado: 'activo', pagadoEn: firebase.firestore.FieldValue.delete() });
  const local = PLANES.find(x => x.id === planId);
  if (local) { local.pagado = pagado; local.pagos = nuevos; if (reabrir) { local.estado = 'activo'; delete local.pagadoEn; } }
  // (de un plan anulado, el equipo ya volvió a la venta: no se le anota deuda)
  if (d.equipo?.stockId && d.estado !== 'anulado') {
    // El equipo del plan en cuotas ya está vendido: no tiene "seña de reserva"
    const upd = d.modalidad === 'llevaYa' ? { planDebe: Math.max(0, (Number(d.precioPactado) || 0) - pagado) } : { reservaSena: pagado };
    db.collection('stock').doc(d.equipo.stockId).update(upd).catch(() => {});
  }
  _renderPlanes();
}

// Vuelve a aplicar una entrega (el "deshacer" del borrado).
async function _planAplicarPago(planId, monto, metodo, createdAt, codigo) {
  const pago = { fecha: createdAt || new Date().toISOString(), monto, metodo: metodo || 'Efectivo', ...(codigo ? { codigo } : {}) };
  await db.collection('planes').doc(planId).update({
    pagado: firebase.firestore.FieldValue.increment(monto),
    pagos:  firebase.firestore.FieldValue.arrayUnion(pago),
  });
  const local = PLANES.find(x => x.id === planId);
  if (local) { local.pagado = (Number(local.pagado) || 0) + monto; local.pagos = [...(local.pagos || []), pago]; }
  _renderPlanes();
}

function _planLog(plan, desc) {
  if (typeof _logActividadCaja === 'function') {
    _logActividadCaja({ tipo: 'plan', desc, repairId: null, tecnico: plan.vendedor || null,
                        extra: { planId: plan.id, nro: plan.nro } });
  }
}

async function confirmPlanPago() {
  const p = PLANES.find(x => x.id === _planSel);
  if (!p) return;
  const btn = document.getElementById('pp-confirm');
  const monto = (() => { const x = parseInt(String(document.getElementById('pp-monto')?.value || '').replace(/[^\d]/g, ''), 10); return isNaN(x) ? 0 : x; })();
  const metodo = document.getElementById('pp-metodo')?.value || 'Efectivo';
  const regCaja = document.getElementById('pp-reg-caja')?.checked !== false;
  if (monto <= 0) { toast('Cargá cuánto deja', 'error'); return; }
  // 🤝 En cuotas no puede pagar más de lo que debe: casi siempre es un cero de más
  if (_planYa(p) && monto > _planFalta(p)) { toast(`Debe ${fmt(_planFalta(p))}: no se puede cobrar ${fmt(monto)}`, 'error'); return; }

  if (btn) btn.disabled = true;
  try {
    const ahora = new Date().toISOString();
    // 🔐 El código de esta entrega: lo genera el sistema ahora y se anota en
    // la hoja del cliente (plan-entregas.js). Sin él, el renglón no vale.
    const codigo = (typeof pcNuevoCodigo === 'function') ? pcNuevoCodigo(typeof pcCodigosDe === 'function' ? pcCodigosDe(p) : []) : '';
    const quien = localStorage.getItem('cajaVendedor') || ARQUEO?.vendedor || '';
    const pago  = { fecha: ahora, monto, metodo, ...(codigo ? { codigo } : {}), ...(quien ? { por: quien } : {}) };
    // increment atómico: dos dispositivos cobrando a la vez no se pisan.
    await db.collection('planes').doc(p.id).update({
      pagado: firebase.firestore.FieldValue.increment(monto),
      pagos:  firebase.firestore.FieldValue.arrayUnion(pago),
      ultimoPago: ahora,
    });
    if (regCaja) await _planMovCaja(p, monto, metodo, ahora, codigo);

    // Copia local al día, sin releer la colección (cupo).
    p.pagado = _planPagado(p) + monto;
    p.pagos  = [...(p.pagos || []), pago];
    p.ultimoPago = ahora;
    // La seña del equipo reservado acompaña al acumulado
    if (p.equipo?.stockId && !_planYa(p)) {
      db.collection('stock').doc(p.equipo.stockId).update({ reservaSena: p.pagado }).catch(() => {});
    }
    // 🤝 Plan en cuotas: con el último pago queda cerrado (el equipo ya lo tiene)
    if (_planYa(p) && _planCompleto(p) && p.estado === 'activo') {
      try {
        await db.collection('planes').doc(p.id).update({ estado: 'entregado', pagadoEn: ahora });
        p.estado = 'entregado'; p.pagadoEn = ahora;
        if (p.equipo?.stockId) db.collection('stock').doc(p.equipo.stockId).update({ planDebe: 0 }).catch(() => {});
      } catch (e) { console.error('cerrar plan en cuotas:', e); }
    } else if (_planYa(p) && p.equipo?.stockId) {
      db.collection('stock').doc(p.equipo.stockId).update({ planDebe: _planFalta(p) }).catch(() => {});
    }
    _planLog(p, `Plan N°${p.nro} — ${_planYa(p) ? 'pago de cuota' : 'entrega'} de ${fmt(monto)} (lleva ${fmt(p.pagado)} de ${fmt(_planPrecio(p))})`);
    if (typeof tgNotify === 'function') {
      tgNotify(`🐷 <b>Plan ahorro N°${p.nro} — ${tgMonto(monto)}</b>\n${esc(p.cliente?.nombre || '')}\nLleva ${tgMonto(p.pagado)} de ${tgMonto(_planPrecio(p))} · 🕐 ${tgHora()}`);
    }

    closePlanPago();
    openPlanDetalle(p.id);
    _renderPlanes();
    toast(_planCompleto(p) ? (_planYa(p) ? '🎉 Terminó de pagar: no debe nada' : '🎉 Plan completo — ya se puede entregar') : `✅ ${_planYa(p) ? 'Pago' : 'Entrega'} registrada — ${fmt(monto)}`, 'success');
    // Alan (24/12): "mis empleados no entienden qué hacer cuando vienen a
    // hacer una entrega". La pantalla dice qué escribir en la hoja (con el
    // código); imprimir una hoja nueva queda como opción.
    if (typeof pcAnotar === 'function') setTimeout(() => pcAnotar(p, p.pagos.length, () => _planImprimir(p, monto, metodo)), 200);
    else setTimeout(() => _planImprimir(p, monto, metodo), 250);
  } catch (e) {
    console.error('confirmPlanPago:', e);
    toast('Error al registrar la entrega', 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
}

// ── Entrega final ─────────────────────────
// OJO con la plata: cada entrega YA entró a la caja como ingreso. Acá no se
// registra ningún ingreso nuevo, si no el equipo se contaría dos veces.
async function entregarPlan() {
  const p = PLANES.find(x => x.id === _planSel);
  if (!p) return;
  if (_planFalta(p) > 0) {
    toast(`Todavía falta ${fmt(_planFalta(p))} — registrá la última entrega primero`, 'error');
    return;
  }
  if (!confirm(`📦 ¿Entregar el equipo del plan N°${p.nro}?\n\n${p.cliente?.nombre || ''}\nYa pagó ${fmt(_planPagado(p))} en ${(p.pagos || []).length} entregas.\n\nNo entra plata nueva en la caja (ya se registró en cada entrega): queda un renglón de $0 para que cuente como equipo vendido hoy.`)) return;

  try {
    const ahora = new Date().toISOString();
    await db.collection('planes').doc(p.id).update({ estado: 'entregado', entregadoEn: ahora });
    p.estado = 'entregado'; p.entregadoEn = ahora;

    if (p.equipo?.stockId) {
      await db.collection('stock').doc(p.equipo.stockId).update({
        vendido: true,
        fecha_venta: ahora,
        forma_pago: 'Plan ahorro',
        vendedor: p.vendedor || null,
        clienteNombre: p.cliente?.nombre || null,
        clienteDni: p.cliente?.dni || null,
        clienteTel: p.cliente?.tlf || null,
        reservado: firebase.firestore.FieldValue.delete(),
        reservaCliente: firebase.firestore.FieldValue.delete(),
        reservaTelefono: firebase.firestore.FieldValue.delete(),
        reservaSena: firebase.firestore.FieldValue.delete(),
        reservaFechaLimite: firebase.firestore.FieldValue.delete(),
        // Para volver a sacar el comprobante A5 desde la caja (reimprimirVentaA5)
        ventaComprobante: {
          precio: _planPrecio(p), forma_pago: 'Plan ahorro', saldoAbonado: _planPagado(p), vendedor: p.vendedor || '',
          clienteNombre: p.cliente?.nombre || '', clienteDni: p.cliente?.dni || '', clienteTel: p.cliente?.tlf || '',
          notas: `Plan ahorro N°${p.nro} — abonado en ${(p.pagos || []).length} entregas`, fecha_venta: ahora,
        },
      });
      if (typeof movStock === 'function') movStock({ tipo: 'equipo', id: p.equipo.stockId, nombre: p.equipo.nombre || '', cant: -1, motivo: 'venta', detalle: 'plan ahorro N°' + p.nro + ' · ' + (p.cliente?.nombre || '') });
    }
    // Alan (24/12): "que el plan ahorro entregado también cuente como vendido".
    // La plata ya entró entrega por entrega: se anota en la caja un renglón de
    // $0 que es LA VENTA DEL EQUIPO (cuenta en Ventas del día y en el resumen
    // de Telegram) sin sumar un peso. planPagadoAntes = lo que ya había pagado.
    try {
      const eqNom = [p.equipo?.marca, p.equipo?.modelo, p.equipo?.almacenamiento].filter(Boolean).join(' ') || p.equipo?.descripcion || 'Equipo';
      await _planMovCaja(p, 0, 'Efectivo', ahora, '', {
        planEntregaEquipo: true, planPagadoAntes: _planPagado(p), planStockId: p.equipo?.stockId || null, planPrecio: _planPrecio(p),
        itemNombre: eqNom,
        descripcion: `Plan N°${p.nro} — ${p.cliente?.nombre || ''} se llevó el ${eqNom} (ya pagado en ${(p.pagos || []).length} entregas)`,
      });
    } catch (e) { console.error('anotar la entrega del plan en la caja:', e); }
    _planLog(p, `Plan N°${p.nro} completado y entregado — ${p.cliente?.nombre || ''}`);
    closePlanDetalle();
    _renderPlanes();
    toast('📦 Equipo entregado', 'success');

    // Comprobante de venta: el mismo A5 de siempre, con lo ya abonado.
    if (typeof printVentaTicket === 'function') {
      setTimeout(() => printVentaTicket(p.equipo?.stockId || null, {
        ...(p.equipo || {}),
        precio: _planPrecio(p),
        forma_pago: 'Plan ahorro',
        saldoAbonado: _planPagado(p),
        vendedor: p.vendedor || '',
        clienteNombre: p.cliente?.nombre || '',
        clienteDni: p.cliente?.dni || '',
        clienteTel: p.cliente?.tlf || '',
        notas: `Plan ahorro N°${p.nro} — abonado en ${(p.pagos || []).length} entregas`,
        fecha_venta: ahora,
      }, 'A5'), 300);
    }
  } catch (e) {
    console.error('entregarPlan:', e);
    toast('Error al entregar', 'error');
  }
}

// ── Cancelación ───────────────────────────
// Lo entregado NO se devuelve en efectivo: queda como crédito a favor. Por eso
// tampoco se toca la caja (la plata entró y se queda).
async function cancelarPlan() {
  const p = PLANES.find(x => x.id === _planSel);
  if (!p) return;
  const credito = _planPagado(p);
  if (!confirm(`✕ ¿Cancelar el plan N°${p.nro}?\n\n${p.cliente?.nombre || ''}\n\nLos ${fmt(credito)} entregados quedan como CRÉDITO a favor del cliente para otra compra. No se devuelven en efectivo ni salen de la caja.${p.equipo?.stockId ? '\n\nEl equipo vuelve al stock disponible.' : ''}`)) return;

  try {
    const ahora = new Date().toISOString();
    await db.collection('planes').doc(p.id).update({
      estado: 'cancelado', canceladoEn: ahora, creditoRestante: credito,
    });
    p.estado = 'cancelado'; p.canceladoEn = ahora; p.creditoRestante = credito;

    if (p.equipo?.stockId) {
      await db.collection('stock').doc(p.equipo.stockId).update({
        reservado: firebase.firestore.FieldValue.delete(),
        reservaCliente: firebase.firestore.FieldValue.delete(),
        reservaTelefono: firebase.firestore.FieldValue.delete(),
        reservaSena: firebase.firestore.FieldValue.delete(),
        reservaFechaLimite: firebase.firestore.FieldValue.delete(),
        planId: firebase.firestore.FieldValue.delete(),
      });
      if (typeof movStock === 'function') movStock({ tipo: 'equipo', id: p.equipo.stockId, nombre: p.equipo.nombre || '', cant: 0, motivo: 'liberado', detalle: 'plan ahorro N°' + p.nro + ' cancelado' });
    }
    _planLog(p, `Plan N°${p.nro} cancelado — crédito ${fmt(credito)} a favor de ${p.cliente?.nombre || ''}`);
    closePlanDetalle();
    _renderPlanes();
    toast(`Plan cancelado · crédito ${fmt(credito)}`, 'success');
  } catch (e) {
    console.error('cancelarPlan:', e);
    toast('Error al cancelar', 'error');
  }
}

// ══════════════════════════════════════════
//  VENTA DE EQUIPO DESDE LA CAJA
//  ─────────────────────────────────────────
//  Antes esto abría comprobante-venta.html: una página aparte de 389 KB que
//  imprimía su propio diseño y volvía por localStorage a registrar la venta.
//  Ahora se carga acá y se imprime con print.js, el mismo comprobante A5 que
//  sale al vender desde Stock. Un solo comprobante para mantener.
//  Todo el formulario es opcional menos el precio: lo que no cargues, no se
//  imprime (no salen renglones en "—").
// ══════════════════════════════════════════
const VE_ACCESORIOS = ['Caja', 'Cargador', 'Cable', 'Auriculares', 'Vidrio', 'Funda'];
const VE_PRUEBAS    = ['Pantalla', 'Táctil', 'Cámaras', 'Audio', 'Micrófono', 'Botones', 'Wi-Fi y señal', 'Carga'];

let _veStockId = null;   // null = venta "en blanco" (equipo que no está en el stock)

const _veV = id => (document.getElementById(id)?.value || '').trim();
const _veN = id => { const n = parseInt(String(_veV(id)).replace(/[^\d]/g, ''), 10); return isNaN(n) ? 0 : n; };
const _veChks = cont => Array.from(document.querySelectorAll('#' + cont + ' input:checked')).map(c => c.value);

function _veChkHtml(cont, opts) {
  const el = document.getElementById(cont);
  if (el) el.innerHTML = opts.map(o =>
    `<label class="ventaeq-chk"><input type="checkbox" value="${esc(o)}"><span>${esc(o)}</span></label>`).join('');
}

function _veToggleCuotas() {
  const wrap = document.getElementById('ve-cuotas-wrap');
  if (wrap) wrap.classList.toggle('hidden', !/crédit|credit/i.test(_veV('ve-pago')));
}

function _veToggleMas() {
  const box = document.getElementById('ve-mas');
  const btn = document.getElementById('ve-mas-btn');
  if (!box) return;
  const abierto = box.classList.toggle('hidden') === false;
  if (btn) btn.textContent = abierto ? '➖ Ocultar los detalles' : '➕ Más detalles del equipo y de la operación';
}

// Abre el formulario. Con `id` lo precarga desde el stock; sin `id` queda en
// blanco, para vender un equipo que no está cargado.
function openVentaEqModal(id) {
  // La lista del stock: para proponer el equipo si se escribe a mano
  // (venta-control.js). Antes llegaba solo si se había abierto otro cartel.
  // Si algo falla acá, el formulario se abre igual.
  try { listenCajaStock(); } catch (e) { console.warn('stock (caja):', e && e.message); }
  const p = id ? (CAJA_STOCK || []).find(x => x.id === id) : null;
  // Un usado de canje: espera, IMEI consultado y bloqueado (canje.js)
  if (p && typeof canjeAntesDeVender === 'function' && !canjeAntesDeVender(p)) return;
  _veStockId = p ? p.id : null;

  _veChkHtml('ve-accesorios', VE_ACCESORIOS);
  _veChkHtml('ve-pruebas', VE_PRUEBAS);

  const set = (k, v) => { const el = document.getElementById(k); if (el) el.value = (v == null ? '' : String(v)); };
  set('ve-marca', p?.marca);      set('ve-modelo', p?.modelo);
  set('ve-imei', p?.imei);        set('ve-precio', p?.precio);
  set('ve-capacidad', p?.almacenamiento); set('ve-color', p?.color);
  set('ve-bateria', p?.bateria);  set('ve-garantia', p?.garantiaMeses);
  set('ve-condicion', p?.estado); set('ve-notas', p?.notas);
  ['ve-imei2','ve-serie','ve-ciclos','ve-estetico','ve-libre','ve-cuentas','ve-permuta',
   've-permuta-val','ve-saldo','ve-nro','ve-cuotas','ve-cli-nombre','ve-cli-dni','ve-cli-tel'].forEach(k => set(k, ''));
  set('ve-vendedor', localStorage.getItem('cajaVendedor') || ARQUEO?.vendedor || '');

  const reg = document.getElementById('ve-reg-caja'); if (reg) reg.checked = true;
  // ⚠️ Destildada, pide el motivo (venta-control.js); arranca siempre tildada
  if (typeof vcSinCajaMontar === 'function') { vcSinCajaMontar('ve-reg-caja'); vcSinCajaReset('ve-reg-caja'); }
  // 📱 Escrito a mano: propone los equipos del stock que coinciden (venta-control.js)
  if (typeof vcVentaMontar === 'function') vcVentaMontar();
  // 🌐 ¿Local u online? (canal-venta.js), arriba de "Registrar en la caja"
  if (typeof cvMontar === 'function' && reg) cvMontar('ve', reg.closest('label') || reg);
  document.getElementById('ve-mas')?.classList.add('hidden');
  const mb = document.getElementById('ve-mas-btn');
  if (mb) mb.textContent = '➕ Más detalles del equipo y de la operación';
  _veToggleCuotas();

  const tit = document.getElementById('ventaeq-tit');
  if (tit) tit.textContent = p ? `🧾 Vender ${p.marca || ''} ${p.modelo || ''}`.trim() : '🧾 Venta de equipo';

  // La funda, el vidrio o el cargador que se lleva con el celular
  // (venta-articulos.js). Van en la misma venta y en el mismo comprobante.
  if (typeof vaMontar === 'function') vaMontar('ve-articulos');
  // 🔄 Plan canje (canje.js): arranca cerrado, con el botón para agregarlo
  if (typeof canjeEn === 'function') canjeEn();
  // 💳 Varias formas de pago (pagos-varios.js): la principal se lleva lo que
  // falta de lo cobrado (el total con artículos, menos el equipo que deja)
  if (typeof pvMontar === 'function') pvMontar({ selId: 've-pago', boxId: 've-pagos-extra', cobrado: _veCobradoAhora });

  document.getElementById('ventaeq-overlay')?.classList.remove('hidden');
  document.getElementById('ventaeq-modal')?.classList.remove('hidden');
}

// "¿Es este?" (venta-control.js): la venta queda atada a ese equipo del
// stock. Se completan los datos del equipo sin borrar lo que ya se cargó del
// cliente, el pago o los artículos.
function _veElegirStock(p) {
  if (!p) return;
  _veStockId = p.id;
  const set = (k, v, siVacio) => {
    const el = document.getElementById(k);
    if (!el || v == null || v === '') return;
    if (siVacio && String(el.value || '').trim()) return;
    el.value = String(v);
  };
  set('ve-marca', p.marca); set('ve-modelo', p.modelo); set('ve-imei', p.imei);
  set('ve-capacidad', p.almacenamiento); set('ve-color', p.color); set('ve-bateria', p.bateria);
  set('ve-condicion', p.estado);
  set('ve-precio', p.precio, true); set('ve-garantia', p.garantiaMeses, true);
  const tit = document.getElementById('ventaeq-tit');
  if (tit) tit.textContent = `🧾 Vender ${p.marca || ''} ${p.modelo || ''}`.trim();
  if (typeof pvPintar === 'function') { try { pvPintar(false); } catch {} }
}

// Lo que entra a la caja con lo que hay cargado ahora en el formulario
function _veCobradoAhora() {
  const total = (_veN('ve-precio') || 0) + ((typeof vaTotal === 'function') ? (vaTotal() || 0) : 0);
  const c = (typeof canjeLeer === 'function') ? canjeLeer() : null;
  return c && typeof canjeSaldo === 'function' ? canjeSaldo(total, c.valor) : total;
}

function closeVentaEqModal() {
  document.getElementById('ventaeq-overlay')?.classList.add('hidden');
  document.getElementById('ventaeq-modal')?.classList.add('hidden');
  if (typeof vaDesmontar === 'function') vaDesmontar();   // que no quede nada para la próxima
}

// Junta el formulario en el objeto que entiende printVentaTicket.
// Las claves vacías NO se agregan: print.js imprime solo lo que existe.
function _veDatos() {
  const d = {};
  const put = (k, v) => { if (v !== '' && v !== null && v !== undefined && v !== 0) d[k] = v; };
  put('marca', _veV('ve-marca'));
  put('modelo', _veV('ve-modelo'));
  put('imei', _veV('ve-imei'));
  put('imei2', _veV('ve-imei2'));
  put('serie', _veV('ve-serie'));
  put('almacenamiento', _veV('ve-capacidad'));
  put('color', _veV('ve-color'));
  put('bateria', _veN('ve-bateria'));
  put('ciclos', _veN('ve-ciclos'));
  put('estado', _veV('ve-condicion'));
  put('estetico', _veV('ve-estetico'));
  // Los tildes: solo si se contestaron. Sin respuesta el renglón no se imprime.
  if (_veV('ve-libre'))   d.libre   = _veV('ve-libre') === 'si';
  if (_veV('ve-cuentas')) d.cuentas = _veV('ve-cuentas') === 'si';
  const accs = _veChks('ve-accesorios'); if (accs.length) d.accesorios = accs;
  const prb  = _veChks('ve-pruebas');    if (prb.length)  d.pruebas    = prb;
  put('precio', _veN('ve-precio'));
  put('forma_pago', _veV('ve-pago'));
  put('cuotas', _veN('ve-cuotas'));
  put('permuta', _veV('ve-permuta'));
  put('permutaValor', _veN('ve-permuta-val'));
  put('saldoAbonado', _veN('ve-saldo'));
  put('garantiaMeses', _veN('ve-garantia'));
  put('comprobanteNro', _veV('ve-nro'));
  put('vendedor', _veV('ve-vendedor'));
  put('notas', _veV('ve-notas'));
  put('clienteNombre', _veV('ve-cli-nombre'));
  put('clienteDni', _veV('ve-cli-dni'));
  put('clienteTel', _veV('ve-cli-tel'));
  d.fecha_venta = new Date().toISOString();
  return d;
}

// La ganancia de una venta de equipo (con lo que se lleve en la misma venta).
//
// Sin el costo del equipo cargado no se puede saber cuánto se ganó con él, y
// contar su precio entero como ganancia sería mentir para el lado caro. Pero
// la de los artículos SÍ se conoce: antes se perdían las dos, y una venta de
// celular con funda y vidrio aportaba cero al tablero.
function _ventaEqGanancia(precioEq, costoEq, artTotal, artCosto, hayEquipo) {
  const pEq = Number(precioEq) || 0, cEq = Number(costoEq) || 0;
  const pArt = Number(artTotal) || 0, cArt = Number(artCosto) || 0;
  const out = {};
  if (cEq > 0) {
    out.costoARSTotal = cEq + cArt;
    out.gananciaARS   = (pEq - cEq) + (pArt - cArt);
  } else {
    // Solo la parte que se conoce. El equipo queda marcado para poder listar
    // después lo que falta cargar.
    if (hayEquipo) out.sinCosto = true;
    if (pArt > 0 || cArt > 0) {
      out.costoARSTotal = cArt;
      out.gananciaARS   = pArt - cArt;
    }
  }
  return out;
}

async function confirmVentaEquipo() {
  const btn = document.getElementById('ve-confirm');
  const d = _veDatos();
  if (!d.precio) { toast('Cargá el precio de venta', 'error'); return; }
  if (!d.marca && !d.modelo) { toast('Cargá al menos la marca o el modelo', 'error'); return; }
  if (typeof cvFalta === 'function' && cvFalta('ve')) return;   // 🧑‍💼 quién vendió
  // El que se tocó es el vendedor (el del comprobante): no se pide dos veces
  if (typeof cvLeer === 'function' && cvLeer('ve').vendidoPor) d.vendedor = cvLeer('ve').vendidoPor;
  // 👤 Sin teléfono del comprador: lo pide (se puede seguir sin). venta-control.js
  if (typeof vcFaltaComprador === 'function' && vcFaltaComprador({ nombre: 've-cli-nombre', dni: 've-cli-dni', tel: 've-cli-tel' }, () => confirmVentaEquipo())) return;
  // El IMEI queda impreso en el comprobante y es lo que identifica al equipo
  if (typeof imeiConfirmar === 'function') {
    if (!imeiConfirmar(d.imei, 'IMEI')) return;
    if (!imeiConfirmar(d.imei2, 'IMEI 2')) return;
  }
  // 📱 Escrito a mano, pero está en el stock: hay que elegirlo (venta-control.js).
  // Antes se vendía "en blanco" y el equipo seguía figurando a la venta.
  if (typeof vcPuedeVender === 'function' && !vcPuedeVender()) return;

  // Lo que se lleva junto con el equipo.
  const arts     = (typeof vaItems === 'function') ? vaItems() : [];
  const artTotal = (typeof vaTotal === 'function') ? vaTotal() : 0;
  const artCosto = (typeof vaCostoTotal === 'function') ? vaCostoTotal() : 0;
  const artStock = (typeof vaStockUpdates === 'function') ? vaStockUpdates() : [];
  if (arts.length && typeof vaSinPrecio === 'function' && vaSinPrecio()) {
    toast('Hay un artículo sin precio: poné el precio o tocá 🎁 si va sin cargo', 'error'); return;
  }
  // El total de la venta: el equipo más lo que se lleve. Es lo que entra a la
  // caja y lo que sale impreso en el comprobante.
  const total = d.precio + artTotal;
  if (arts.length) d.articulos = arts;   // para el comprobante (print.js)
  d.precioTotal = total;

  // 🔄 Plan canje (canje.js): el celular que deja en parte de pago. A la caja
  // entra solo la diferencia, que es la plata que de verdad entra.
  const canje = (typeof canjeLeer === 'function') ? canjeLeer() : null;
  if (canje) {
    const err = canjeValidar(canje, total, { nombre: d.clienteNombre, dni: d.clienteDni });
    if (err) { toast(err, 'error'); return; }
    // Con dos usados, el IMEI de cada uno (canjeUsados: canje.js)
    const _cjUs = typeof canjeUsados === 'function' ? canjeUsados(canje) : [canje];
    for (let i = 0; i < _cjUs.length; i++) {
      const u = _cjUs[i];
      if (u.imei && typeof imeiConfirmar === 'function' && !imeiConfirmar(u.imei, _cjUs.length > 1 ? `IMEI del usado ${i + 1} que deja` : 'IMEI del equipo que deja')) return;
    }
    if (!canje.imeiOk && !confirm(`🔄 No marcaste que consultaste el IMEI ${_cjUs.length > 1 ? 'de los equipos' : 'del equipo'} que deja.\n\nSi resulta robado, el problema es del local. ¿Seguir igual?`)) return;
    // Lo que sale en el comprobante (print.js ya sabe imprimirlo)
    // (con dos usados, los dos: modelo e IMEI de cada uno, sin el valor)
    d.permuta = typeof canjePermuta === 'function' ? canjePermuta(canje)
      : [canjeNombre(canje), canje.imei ? 'IMEI ' + canje.imei : ''].filter(Boolean).join(' · ');
    if (typeof canjeUsados === 'function' && canjeUsados(canje).length > 1) d.permutaItems = canjePermutaItems(canje);
    d.permutaValor = canje.valor;
    d.saldoAbonado = canjeSaldo(total, canje.valor);
  }
  const cobrado = canje ? canjeSaldo(total, canje.valor) : total;

  const equipo  = `${d.marca || ''} ${d.modelo || ''}`.trim();
  const metodo  = _metodoDesdeTexto(d.forma_pago);
  const regCaja = document.getElementById('ve-reg-caja')?.checked !== false;
  // ⚠️ Sin pasar por la caja: con motivo (venta-control.js)
  const sinCaja = (!regCaja && cobrado > 0 && typeof vcSinCajaLeer === 'function') ? vcSinCajaLeer('ve-reg-caja') : null;
  if (sinCaja && sinCaja.error) { toast(sinCaja.error, 'error'); return; }
  // 💳 Pagó con varias formas (pagos-varios.js): la principal se lleva lo que
  // falta. En el comprobante y en el stock queda el detalle de cada una.
  let pv = null;
  if (typeof pvHayVarias === 'function' && pvHayVarias()) {
    pv = pvPagos(cobrado, d.forma_pago || 'Efectivo');
    if (pv.error) { toast(pv.error, 'error'); return; }
    pv.pagos = pv.pagos.map(p => ({ metodo: _metodoDesdeTexto(p.metodo), monto: p.monto, ...(p.usd > 0 ? { usd: p.usd } : {}) }));
    d.forma_pago = pvTexto(pv.pagos);
  }
  if (btn) btn.disabled = true;

  // 💵 El costo: si vende el dueño (modo dueño) y el equipo no lo tiene, se
  // pide ahora; si no, la ganancia de la venta queda "sin costo".
  const _veEsDueno = typeof _cajaIsOwner !== 'undefined' && !!_cajaIsOwner;
  const _veStock0 = _veStockId ? (CAJA_STOCK || []).find(x => x.id === _veStockId) : null;
  const costoNuevo = (typeof vcPedirCosto === 'function')
    ? vcPedirCosto(_veStock0 || { marca: d.marca, modelo: d.modelo, almacenamiento: d.almacenamiento }, _veEsDueno) : 0;
  try {
    // 📱 No estaba en el stock: se carga y se vende en el mismo paso, así
    // queda en el registro de vendidos (venta-control.js)
    if (!_veStockId && typeof vcAltaEnVenta === 'function') {
      _veStockId = await vcAltaEnVenta(d, { costo: costoNuevo });
    }
    const stock = _veStockId ? (CAJA_STOCK || []).find(x => x.id === _veStockId) : null;
    if (stock && costoNuevo > 0) stock.costo = costoNuevo;

    // ── Ingreso en la caja del día ──
    let movId = null, movDatos = null;
    if (regCaja) {
      const data = {
        tipo: 'ingreso', categoria: 'Venta equipo',
        descripcion: `Venta: ${equipo}${d.imei ? ' · IMEI ' + d.imei : ''}`
                     + (arts.length ? ' + ' + arts.map(a => a.nombre).join(', ') : '')
                     + (canje ? ` · canje: ${canjeNombre(canje)} (${fmt(canje.valor)})` : ''),
        // Con canje entra solo la diferencia (lo que se le tomó no es plata)
        monto: cobrado, metodoPago: metodo, fecha: currentDate,
        createdAt: d.fecha_venta,
        comprobanteNro: d.comprobanteNro || null,
        _sourceDevice: (typeof getDeviceId === 'function') ? getDeviceId() : null,
      };
      if (_veStockId) { data.itemId = _veStockId; data.itemSource = 'equipo'; data.itemQty = 1; data.itemNombre = equipo; }
      Object.assign(data, _ventaEqGanancia(
        d.precio, (stock && Number(stock.costo)) || 0, artTotal, artCosto, !!_veStockId));
      // Venta mixta: los mismos campos que usa el cobro de la caja, para que
      // los informes y el resumen de Telegram la lean igual que cualquier otra.
      if (arts.length) {
        data.items           = arts;
        data.montoEquipo     = d.precio;
        data.montoProductos  = artTotal;
      }
      // La ganancia de arriba es la del equipo vendido a su precio entero: el
      // usado que entra vale lo que se le tomó (queda como su costo en el stock)
      if (canje) {
        data.montoEquipo = d.precio;
        data.montoCanje  = canje.valor;
        data.canje = { equipo: canjeNombre(canje), imei: (typeof canjeImeis === 'function' ? canjeImeis(canje) : canje.imei) || '', valor: canje.valor, destino: canje.destino };
        // Dos usados: lo de cada uno queda anotado (es registro del local)
        if (canje.usados && canje.usados.length > 1) data.canje.usados = canje.usados.map(u => ({ equipo: canjeNombre(u), imei: u.imei || '', valor: u.valor, destino: u.destino }));
      }
      if (d.clienteNombre) data.clienteNombre = d.clienteNombre;
      if (d.clienteTel)    data.clienteTel    = d.clienteTel;
      if (d.vendedor)      data.vendedor      = d.vendedor;
      if (typeof cvAplicar === 'function') cvAplicar(data, 've');      // 🌐 local u online
      if (pv && typeof pvAplicar === 'function') pvAplicar(data, pv.pagos);   // 💳 varias formas de pago
      if (typeof tarjetaAplicar === 'function') tarjetaAplicar(data);   // 💳 lo que se queda Getnet (solo la parte con tarjeta)
      // 🎫 Para el ticket de 58mm (comprobante-venta.js): la garantía del equipo
      if (d.garantiaMeses > 0) data.garantiaMeses = d.garantiaMeses;
      const movRef = await db.collection('caja_movimientos').add(
        { ...data, ...(typeof tpFirma === 'function' ? tpFirma() : {}) });   // quién lo cargó
      movId = movRef.id;
      movDatos = { ...data, id: movId };
    }

    // ── Marcar el equipo del stock como vendido ──
    if (_veStockId) {
      const upd = {
        vendido: true, fecha_venta: d.fecha_venta,
        forma_pago: d.forma_pago || metodo, vendedor: d.vendedor || null,
      };
      if (movId) upd.ventaMovId = movId;
      if (costoNuevo > 0) upd.costo = costoNuevo;
      if (sinCaja) upd.sinCajaMotivo = sinCaja.motivo;
      // Lo que salió en el comprobante (precio cobrado, accesorios, pruebas,
      // permuta, garantía…): para poder volver a sacarlo igual desde 🧾 Ventas
      // del día (reimprimirVentaA5 en print.js). Antes no quedaba en ningún lado.
      upd.ventaComprobante = JSON.parse(JSON.stringify(d));
      // Campos del comprador: se agregan solo si se cargaron, igual que en la
      // venta desde Stock.
      if (d.clienteNombre) upd.clienteNombre = d.clienteNombre;
      if (d.clienteDni)    upd.clienteDni    = d.clienteDni;
      if (d.clienteTel)    upd.clienteTel    = d.clienteTel;
      if (d.garantiaMeses > 0) {
        const fh = new Date(); fh.setMonth(fh.getMonth() + d.garantiaMeses);
        upd.garantiaMeses = d.garantiaMeses;
        upd.garantiaHasta = fh.toISOString();
      }
      try {
        await db.collection('stock').doc(_veStockId).update(upd);
        if (typeof movStock === 'function') movStock({ tipo: 'equipo', id: _veStockId, cant: -1, motivo: 'venta', movId, detalle: [d.forma_pago || metodo, d.clienteNombre].filter(Boolean).join(' · ') });
      }
      catch (e) { console.error('marcar vendido:', e); toast('Venta registrada, pero no pude marcar el equipo como vendido', 'error'); }
    }
    if (sinCaja && typeof vcSinCajaAvisar === 'function') vcSinCajaAvisar(equipo, total, sinCaja.motivo);

    if (d.clienteTel && typeof upsertCliente === 'function') {
      upsertCliente({ tlf: d.clienteTel, nombre: d.clienteNombre || '', dni: d.clienteDni || '' }).catch(() => {});
    }

    // 🔄 El usado que dejó entra al stock (o a "para arreglar"). Después de
    // la venta: si fallara, la venta ya quedó y se carga a mano.
    let canjeDonde = '';
    if (canje) {
      try {
        const r = await canjeGuardarEquipo(canje, { nombre: d.clienteNombre, dni: d.clienteDni, tel: d.clienteTel }, equipo);
        canjeDonde = typeof canjeDondeTexto === 'function' ? canjeDondeTexto(r)
          : (r.donde === 'arreglo' ? ' · 🔧 el usado quedó en "Para arreglar"' : ' · 📱 el usado entró al stock');
      } catch (e) {
        console.error('canje → stock:', e);
        toast('Venta registrada, pero no pude cargar el equipo del canje: cargalo a mano en el Stock', 'error');
      }
    }

    // El stock de los artículos se descuenta al final: si fallara, la venta
    // ya quedó registrada y eso es lo que no se puede perder.
    let bajaron = 0;
    for (const su of artStock) {
      try {
        if (typeof movStock === 'function') movStock({ tipo: 'accesorio', id: su.id, nombre: su.nombre, cant: -su.qty, motivo: 'venta', movId, detalle: su.regalo ? '🎁 sin cargo con un equipo' : 'junto con un equipo' });
        await db.collection('productos').doc(su.id)
          .update({ stock: firebase.firestore.FieldValue.increment(-su.qty) });
        bajaron += su.qty;
      } catch (e) {
        console.error('stock del artículo:', e);
        toast('Venta registrada, pero falló el descuento de stock de un artículo', 'error');
      }
    }
    toast((regCaja ? `✅ Venta registrada — ${fmt(cobrado)}${canje ? ' (con canje)' : ''}` : '✅ Venta guardada')
          + (bajaron ? ` · stock −${bajaron} u.` : '') + canjeDonde, 'success');
    if (typeof tgNotify === 'function') {
      tgNotify(`📱 <b>Equipo vendido — ${tgMonto(total)}</b>\n${esc(equipo)}${d.imei ? '\n🔑 ' + esc(d.imei) : ''}`
        + (arts.length ? `\n🛍️ ${esc(arts.map(a => `${a.nombre} x${a.qty}`).join(', '))} (${tgMonto(artTotal)})` : '')
        + (canje ? `\n🔄 Canje: ${esc(canjeNombre(canje))} tomado en ${tgMonto(canje.valor)} · pagó ${tgMonto(cobrado)}` : '')
        + `\n💳 ${esc(pv ? pvTexto(pv.pagos) : metodo)}${d.clienteNombre ? ' · 👤 ' + esc(d.clienteNombre) : ''} · 🕐 ${tgHora()}`
        + (!(_veStockId && (CAJA_STOCK || []).some(x => x.id === _veStockId && Number(x.costo) > 0)) ? '\n💵 Sin costo cargado: la ganancia de esta venta no se sabe' : ''));
    }

    closeVentaEqModal();
    // El comprobante va último: si la impresión falla, la venta ya quedó hecha.
    // ¿A5 (con garantía y copia) o ticket de 58mm? (comprobante-venta.js)
    const _stockIdComp = _veStockId;
    setTimeout(() => {
      if (typeof ofrecerComprobanteEquipo === 'function') ofrecerComprobanteEquipo({ stockId: _stockIdComp, datos: d, movId, mov: movDatos });
      else if (typeof printVentaTicket === 'function') printVentaTicket(_stockIdComp, d, 'A5');
      else toast('No se pudo abrir el comprobante', 'error');
    }, 250);
  } catch (e) {
    console.error('venta de equipo:', e);
    toast(e?.code === 'resource-exhausted'
      ? '⚠️ Cupo diario de Firebase agotado — la venta NO se guardó'
      : 'Error al registrar la venta', 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
}

function _abrirComprobante(id) {
  closeComprobanteModal();
  openVentaEqModal(id);
}
// HIGH-01: listener registrado una sola vez en initApp (ver abajo), no en top-level
let _cajaMenuClickHandler = null;

function toggleFabMenu() { _fabOpen ? closeFabMenu() : openFabMenu(); }

function openFabMenu() {
  _fabOpen = true;
  document.getElementById('fab-actions').classList.remove('hidden');
  document.getElementById('fab-backdrop').classList.remove('hidden');
  document.getElementById('fab-main').classList.add('fab-open');
}

function closeFabMenu() {
  _fabOpen = false;
  const actions  = document.getElementById('fab-actions');
  const backdrop = document.getElementById('fab-backdrop');
  const fab      = document.getElementById('fab-main');
  if (actions)  actions.classList.add('hidden');
  if (backdrop) backdrop.classList.add('hidden');
  if (fab)      fab.classList.remove('fab-open');
}

// 🧾 "Comprobante de esta venta" desde el movimiento. Alan (24/12): "cuando
// voy a la caja a la venta que hice de un equipo, que me deje imprimir el
// comprobante A5 o el de ticket". Antes ofrecía solo el ticket.
function _movStockEquipo(m) {
  if (!m) return '';
  if (m.planEntregaEquipo) return m.planStockId || '';
  if (m.stockId && !m.esSena) return m.stockId;
  if (m.itemSource === 'equipo' && m.itemId) return m.itemId;
  const it = Array.isArray(m.items) ? m.items.find(x => x && x.source === 'equipo') : null;
  return (it && it.id) || '';
}
function _movComprobante(id) {
  const m = (MOVIMIENTOS || []).find(x => x.id === id);
  closeMovForm();
  const sid = _movStockEquipo(m);
  if (sid && typeof ofrecerComprobanteEquipo === 'function') {
    const precio = Number(m.planPrecio) || Number(m.montoEquipo) || 0;
    ofrecerComprobanteEquipo({ stockId: sid, movId: id, mov: m, reimprimir: precio > 0 ? { precio } : true });
  } else if (typeof ofrecerComprobanteVenta === 'function') ofrecerComprobanteVenta(id);
}

function openMovFormType(tipo) {
  closeFabMenu();
  openMovForm(null);
  setMovTipo(tipo);
}

function addQuickAmt(amt) {
  const input = document.getElementById('mov-fi-monto');
  if (!input) return;
  input.value = (parseFloat(input.value) || 0) + amt;
  _updateMovResumen();
}

// ── Cobro didáctico: textos de los pasos según venta/gasto ──
function _updateMovStepUI(tipo) {
  const esGasto = tipo === 'egreso';
  const desc = document.getElementById('mov-fi-desc');
  if (desc) desc.placeholder = esGasto ? 'En qué se gastó *' : 'Buscá producto / repuesto o escribí qué fue *';
  const catL = document.getElementById('mov-cat-lbl');
  if (catL) catL.textContent = esGasto ? 'Rubro del gasto' : 'Categoría';
  const metL = document.getElementById('mov-metodo-lbl');
  if (metL) metL.textContent = esGasto ? 'Con qué se pagó' : 'Método de pago';
  // El texto del botón lo maneja _actualizarBotonCobrar (dice el monto)
  _updateMovResumen();
}

// ── Cobro didáctico: barra de resumen en vivo ──
// Descripción final del movimiento: con carrito manda el resumen de productos,
// y si además hay reparación vinculada se conservan las dos partes.
function _descripcionVenta() {
  // Al agregar un producto el buscador se limpia, así que si hay reparación
  // vinculada se recupera su texto autocompletado.
  const txt = (document.getElementById('mov-fi-desc')?.value || '').trim()
            || (_selectedRepairItem ? _repairDescAuto : '');
  if (!_cart.length) return txt;
  const resumen = _cartSummary();
  return (_selectedRepairItem && txt) ? `${txt} + ${resumen}` : resumen;
}

function _updateMovResumen() {
  const tipo   = document.getElementById('mov-btn-ingreso')?.classList.contains('tipo-active') ? 'ingreso' : 'egreso';
  const monto  = parseFloat(document.getElementById('mov-fi-monto')?.value) || 0;
  const desc   = _descripcionVenta();
  const metodo = document.getElementById('mov-hidden-metodo')?.value || '';
  const totEl  = document.getElementById('mov-resumen-total');
  const txtEl  = document.getElementById('mov-resumen-txt');
  const hayCarrito = _cart.length > 0;

  if (totEl) totEl.textContent = monto > 0 ? fmt(monto) : '$0';
  // 💳 Con varias formas, abajo se ve cómo se paga ("efectivo $175.000 + Dólares u$100")
  let metTxt = metodo ? metodo.toLowerCase() : '';
  if (typeof pvEs === 'function' && pvEs('mov-pagos-extra') && pvHayVarias()) {
    const r = pvPagos(monto, metodo || 'Efectivo');
    if (!r.error) metTxt = pvTexto(r.pagos);
  }
  if (txtEl) {
    if (hayCarrito) {
      // Con carrito, el renglón cuenta la venta en vez de repetir los nombres
      const unidades = _cart.reduce((s, it) => s + (it.qty || 1), 0);
      const partes = [`${unidades} ${unidades === 1 ? 'unidad' : 'unidades'} · ${_cart.length} ${_cart.length === 1 ? 'producto' : 'productos'}`];
      if (_selectedRepairItem) partes.push('+ reparación');
      if (metTxt) partes.push(metTxt);
      txtEl.textContent = partes.join(' · ');
    } else {
      const partes = [];
      if (desc)   partes.push(desc);
      if (metTxt) partes.push(metTxt);
      txtEl.textContent = partes.length ? partes.join(' · ')
                          : (tipo === 'egreso' ? 'Completá el gasto' : 'Completá la venta');
    }
  }

  // Con productos cargados el monto lo manda la lista. Antes el bloque entero
  // desaparecía y la pantalla saltaba; ahora se queda, en modo lectura, con el
  // total a la vista y sin los botones de montos rápidos.
  const montoInput = document.getElementById('mov-fi-monto');
  const quick = document.getElementById('mov-quick-amounts');
  const hint = document.getElementById('mov-monto-hint');
  if (montoInput) {
    montoInput.readOnly = hayCarrito;
    montoInput.classList.toggle('mov-monto-big--calc', hayCarrito);
  }
  if (quick) quick.classList.toggle('hidden', hayCarrito);
  if (hint) hint.classList.toggle('hidden', !hayCarrito);
  // La categoría se deduce sola cuando hay productos
  const catWrap = document.getElementById('mov-cat-wrap');
  if (catWrap) catWrap.classList.toggle('hidden', hayCarrito && tipo === 'ingreso');
  _pintarCatAuto();

  _actualizarBotonCobrar(monto, tipo);
}

// El botón de abajo dice el número y se bloquea si falta un precio.
function _actualizarBotonCobrar(monto, tipo) {
  const btn = document.getElementById('mov-save-btn');
  if (!btn) return;
  const sinPrecio = _cart.length > 0 && _cartSinPrecio();
  // Sin categoría no se guarda: es el dato que rompe el desglose del día si
  // sale mal, y es el que más fácil se pasa por alto.
  const sinCat = !(document.getElementById('mov-hidden-cat')?.value || '');
  const falta = sinPrecio || sinCat;
  btn.disabled = falta;
  btn.classList.toggle('btn-bloqueado', falta);
  if (sinPrecio) {
    btn.textContent = '⚠️ Falta un precio';
  } else if (sinCat) {
    btn.textContent = tipo === 'egreso' ? '⚠️ Elegí el rubro del gasto' : '⚠️ Elegí la categoría';
  } else if (tipo === 'egreso') {
    btn.textContent = '✅ Confirmar gasto';
  } else {
    btn.textContent = monto > 0 ? `✅ Cobrar ${fmt(monto)}` : '✅ Confirmar venta';
  }
}

// Métodos ocasionales (débito, crédito, dólares): se despliegan al pedirlos.
function toggleMetodosOtros(forzar) {
  const grupo = document.querySelector('.metodos-group');
  if (!grupo) return;
  const abrir = forzar !== undefined ? forzar : !grupo.classList.contains('metodos-open');
  grupo.classList.toggle('metodos-open', abrir);
  const btn = document.getElementById('btn-metodos-mas');
  if (btn) btn.classList.toggle('hidden', abrir);
}

// ── Cliente opcional en venta (alimenta el CRM) ──
function toggleClienteFields() {
  const fields = document.getElementById('mov-cliente-fields');
  const toggle = document.getElementById('mov-cliente-toggle');
  if (!fields) return;
  const abrir = fields.classList.contains('hidden');
  fields.classList.toggle('hidden', !abrir);
  if (toggle) toggle.textContent = abrir ? '👤 Cliente' : '👤 Agregar cliente (opcional)';
  if (abrir) document.getElementById('mov-cliente-tel')?.focus();
}

// Al salir del campo teléfono, si ya existe el cliente, autocompleta el nombre.
async function _movClientePrefill() {
  if (typeof getClientePorTel !== 'function') return;
  const tel = document.getElementById('mov-cliente-tel')?.value.trim();
  const nomEl = document.getElementById('mov-cliente-nombre');
  if (!tel || !nomEl || nomEl.value.trim()) return;
  try {
    const cli = await getClientePorTel(tel);
    if (cli && cli.nombre && !nomEl.value.trim()) nomEl.value = cli.nombre;
  } catch {}
}

// Limpia y colapsa la sección de cliente del modal.
function _resetClienteFields(mov) {
  const tel = document.getElementById('mov-cliente-tel');
  const nom = document.getElementById('mov-cliente-nombre');
  const fields = document.getElementById('mov-cliente-fields');
  const toggle = document.getElementById('mov-cliente-toggle');
  if (tel) tel.value = (mov && mov.clienteTel) || '';
  if (nom) nom.value = (mov && mov.clienteNombre) || '';
  const tieneDatos = !!(mov && (mov.clienteTel || mov.clienteNombre));
  if (fields) fields.classList.toggle('hidden', !tieneDatos);
  if (toggle) toggle.textContent = tieneDatos ? '👤 Cliente' : '👤 Agregar cliente (opcional)';
}

let _movAbriendo = false;   // mientras se carga un movimiento para modificar
function openMovForm(id) {
  _movAbriendo = true;
  setTimeout(() => { _movAbriendo = false; }, 0);
  if (typeof tarjetaCargar === 'function') tarjetaCargar();   // 💳 comisión de Getnet al día (1 lectura por sesión)
  if (typeof tpFrenar === 'function' && tpFrenar('caja', 'usar la caja')) return;
  closeFabMenu();
  // Si se abre el modal de cobro es porque se va a vender: acá ya hacen falta
  // los productos y equipos para el buscador.
  _asegurarDatosVenta();
  if (id && !cajaPuedeAbrirMov(MOVIMIENTOS.find(x => x.id === id))) {
    toast('🔒 Ese movimiento lo abre el dueño. Podés abrir lo que anotaste vos.', 'info');
    return;
  }
  editingMovId = id || null;
  const overlay = document.getElementById('mov-overlay');
  const modal   = document.getElementById('mov-modal');
  const deleteWrap = document.getElementById('mov-delete-wrap');

  if (id) {
    const m = MOVIMIENTOS.find(x => x.id === id);
    if (!m) return;
    if (deleteWrap) deleteWrap.style.display = '';
    // Reimprimir el comprobante: solo ventas
    const cvBtn = document.getElementById('mov-comprobante-btn');
    if (cvBtn) cvBtn.style.display = (m.tipo || 'ingreso') === 'ingreso' ? '' : 'none';
    // Limpiar split antes de cargar datos del movimiento existente
    resetSplit();
    _clearSaleItem(false); // vaciar carrito (no toca el texto de descripción)
    setMovTipo(m.tipo || 'ingreso');
    document.getElementById('mov-fi-monto').value = m.monto || '';
    document.getElementById('mov-fi-desc').value  = m.descripcion || '';
    // select category
    renderCatBtns(m.tipo || 'ingreso');
    selectCat(m.categoria || '');
    // select method
    selectMetodo(m.metodoPago || 'Efectivo');
    // 💳 Varias formas (o con dólares): la primera es la de arriba y las
    // demás se cargan abajo, para poder corregirlas (antes no se podía)
    if (Array.isArray(m.pagos) && m.pagos.length) selectMetodo(m.pagos[0].metodo || m.metodoPago || 'Efectivo');
    if (m.metodoPago2 && m.monto2) {
      _splitActive = true;
      const section = document.getElementById('split-section');
      const btn = document.getElementById('btn-split-toggle');
      if (section) section.classList.remove('hidden');
      if (btn) { btn.textContent = '✕ Quitar'; btn.classList.add('split-active'); }
      selectMetodo2(m.metodoPago2);
      const splitInput = document.getElementById('mov-split-amt');
      if (splitInput) splitInput.value = m.monto2;
      updateSplitRemainder();
    }
    _resetClienteFields(m);
    if (typeof tkReset === 'function') tkReset(m);
  } else {
    if (deleteWrap) deleteWrap.style.display = 'none';
    resetSplit();
    setMovTipo('ingreso');
    document.getElementById('mov-fi-monto').value = '';
    document.getElementById('mov-fi-desc').value  = '';
    selectMetodo('Efectivo');
    _selectedRepairItem = null;
    _repairAmt = 0;
    _clearSaleItem();
    _resetClienteFields(null);
    if (typeof tkReset === 'function') tkReset(null);
  }

  // Clear any previous error highlights
  document.querySelectorAll('#mov-modal .field-error').forEach(el => el.classList.remove('field-error'));
  // Reset vuelto
  const vueltoSec = document.getElementById('vuelto-section');
  if (vueltoSec) vueltoSec.classList.add('hidden');
  const recibidoEl = document.getElementById('mov-recibido');
  if (recibidoEl) recibidoEl.value = '';
  const vueltoVal = document.getElementById('vuelto-val');
  if (vueltoVal) { vueltoVal.textContent = '$0'; vueltoVal.className = 'vuelto-val'; }
  // Reset / carga de la sección Dólares
  const dolSec = document.getElementById('mov-dolares-section');
  if (dolSec) dolSec.classList.add('hidden');
  const usdEl = document.getElementById('mov-fi-usd');
  const vpEl  = document.getElementById('mov-fi-vuelto-pesos');
  if (usdEl) usdEl.value = '';
  if (vpEl)  vpEl.value = '';
  if (id) {
    const m = MOVIMIENTOS.find(x => x.id === id);
    if (m && m.metodoPago === 'Dólares') {
      if (usdEl) usdEl.value = m.montoUSD || '';
      if (vpEl)  vpEl.value = m.vueltoPesos || '';
      selectMetodo('Dólares');
      _onUsdInput();
    }
  }

  // 💳 Otras formas de pago (también en dólares). Al modificar, las que tenía.
  _movPvMontar(id ? MOVIMIENTOS.find(x => x.id === id) : null);

  // Auto-clear error on input
  document.getElementById('mov-fi-monto').oninput = () => {
    document.querySelector('.mov-monto-area')?.classList.remove('field-error');
    _updateMovResumen();
    if (typeof pvEs === 'function' && pvEs('mov-pagos-extra')) pvPintar(false);   // lo que falta
  };
  document.getElementById('mov-fi-desc').oninput = () => {
    document.getElementById('mov-fi-desc')?.closest('.fg')?.classList.remove('field-error');
    _updateMovResumen();
  };
  _updateMovStepUI(_movTipo || 'ingreso');
  _updateMovResumen();

  overlay.classList.remove('hidden');
  modal.classList.remove('hidden');

  // Al crear una venta, enfocar el buscador para escribir el artículo directo
  if (!editingMovId) {
    setTimeout(() => document.getElementById('mov-fi-desc')?.focus(), 250);
  }
}

// Dólares como una parte del pago (ver selectMetodo). true si lo resolvió.
function _movDolaresComoParte() {
  const modal = document.getElementById('mov-modal');
  if (!modal || modal.classList.contains('hidden')) return false;
  if (typeof pvEs !== 'function' || !pvEs('mov-pagos-extra')) return false;
  const total = parseFloat(document.getElementById('mov-fi-monto')?.value) || 0;
  if (!(total > 0) && !pvHayVarias()) return false;   // sin total: toda la venta en dólares, como siempre
  selectMetodo(document.getElementById('mov-hidden-metodo')?.value === 'Dólares' ? 'Efectivo' : (document.getElementById('mov-hidden-metodo')?.value || 'Efectivo'));
  pvAgregarFila({ metodo: 'Dólares', usd: 0 });
  setTimeout(() => { const i = document.querySelectorAll('#mov-pagos-extra .pv-monto'); if (i.length) i[i.length - 1].focus(); }, 50);
  toast('💲 Los dólares van abajo, en u$', 'info');
  return true;
}

// Las formas de pago extra del cobro común (pagos-varios.js). Con alguna
// cargada, "＋ Dividir" se esconde: son dos maneras de hacer lo mismo.
function _movPvMontar(m) {
  if (typeof pvMontar !== 'function') return;
  const ini = m && Array.isArray(m.pagos) && m.pagos.length > 1 ? m.pagos.slice(1) : [];
  pvMontar({
    selId: 'mov-hidden-metodo', boxId: 'mov-pagos-extra',
    cobrado: () => parseFloat(document.getElementById('mov-fi-monto')?.value) || 0,
    metodos: [...PV_METODOS, 'Transferencia USD'],
    dolar: _dolarActual,
    alCambiar: n => {
      const b = document.getElementById('btn-split-toggle');
      if (b) b.style.display = n ? 'none' : '';
      if (n && _splitActive) resetSplit();
      // Con varias formas, el vuelto y el recuadro de "todo en dólares" no van
      if (n) {
        document.getElementById('vuelto-section')?.classList.add('hidden');
        document.getElementById('mov-dolares-section')?.classList.add('hidden');
      }
      const lbl = document.getElementById('mov-metodo-lbl');
      if (lbl) lbl.textContent = n ? 'Método de pago · se lleva lo que falta' : 'Método de pago';
      _updateMovResumen();
    },
    // Si arriba estaba "Dólares" (toda la venta en dólares) y agregan otra
    // forma, esos u$ bajan a una fila y arriba queda Efectivo
    alAgregar: () => {
      if (document.getElementById('mov-hidden-metodo')?.value !== 'Dólares') return;
      const usd = parseFloat(document.getElementById('mov-fi-usd')?.value) || 0;
      _movAbriendo = true;
      try { selectMetodo('Efectivo'); } finally { _movAbriendo = false; }
      if (usd > 0) {
        pvAgregarFila({ metodo: 'Dólares', usd });
        toast('💲 Los u$ pasaron abajo. Revisá que el total de arriba sea el de toda la venta', 'info');
      }
    },
  }, ini);
}

function closeMovForm() {
  document.getElementById('mov-overlay').classList.add('hidden');
  document.getElementById('mov-modal').classList.add('hidden');
  editingMovId = null;
  _clearSaleItem(false);
  _clearRepairItem(false);
  _hideMovSuggestions();
}

function setMovTipo(tipo) {
  // Sin permiso de gastos, la caja solo cobra
  if (tipo === 'egreso' && typeof tpPuede === 'function' && !tpPuede('gastos')) tipo = 'ingreso';
  _movTipo = tipo; // HIGH-02: keep module variable in sync
  const btnIng = document.getElementById('mov-btn-ingreso');
  const btnEg  = document.getElementById('mov-btn-egreso');
  if (btnIng) btnIng.classList.toggle('tipo-active', tipo === 'ingreso');
  if (btnEg)  btnEg.classList.toggle('tipo-active',  tipo === 'egreso');
  renderCatBtns(tipo);
  // NADA de elegir la primera categoría sola. Antes toda venta rápida quedaba
  // como "Venta equipo" y todo gasto como "Compra repuesto" si no te acordabas
  // de tocar el chip: el desglose del día y las estadísticas quedaban mintiendo.
  selectCat('');
  // 🌐 ¿Local u online? (canal-venta.js) Solo al cargar una venta nueva: al
  // editar no se toca lo que ya tenía.
  if (typeof cvMontar === 'function') { cvMontar('mov', 'mov-cliente-section'); cvMostrar('mov', tipo === 'ingreso' && !editingMovId); }
  // Captura de cliente solo tiene sentido en ventas (ingreso)
  const cliSec = document.getElementById('mov-cliente-section');
  if (cliSec) cliSec.style.display = (tipo === 'ingreso') ? '' : 'none';
  // La foto del ticket es de los gastos (ticket-gasto.js)
  if (typeof tkMostrarSegunTipo === 'function') tkMostrarSegunTipo(tipo);
  // Productos y reparaciones son ventas: al pasar a egreso se desvinculan
  if (tipo === 'egreso') {
    if (_cart.length) _clearSaleItem(false);
    if (_selectedRepairItem) _clearRepairItem(false);
  }
  _updateMovStepUI(tipo);
  _updateMovResumen();
}

function renderCatBtns(tipo) {
  const container = document.getElementById('mov-categorias');
  if (!container) return;
  const cats = CATEGORIAS[tipo] || [];
  container.innerHTML = cats.map(c => {
    const icon = CAT_ICONS[c] ? CAT_ICONS[c] + ' ' : '';
    return `<button class="cat-btn" data-cat="${esc(c)}" onclick="selectCat('${esc(c)}')">${icon}${esc(c)}</button>`;
  }).join('');
}

function selectCat(cat) {
  document.querySelectorAll('.cat-btn').forEach(btn => {
    btn.classList.toggle('cat-active', btn.dataset.cat === cat);
  });
  const hidden = document.getElementById('mov-hidden-cat');
  if (hidden) hidden.value = cat;
  _pintarCatAuto();
  if (typeof _updateMovResumen === 'function') _updateMovResumen();
}

// Cuando la categoría se deduce sola (productos, reparación) el bloque de
// chips se esconde. Sin este renglón el movimiento quedaba categorizado sin
// que se viera cómo.
function _pintarCatAuto() {
  const el = document.getElementById('mov-cat-auto');
  if (!el) return;
  const cat = document.getElementById('mov-hidden-cat')?.value || '';
  const wrap = document.getElementById('mov-cat-wrap');
  const escondido = wrap && wrap.classList.contains('hidden');
  el.classList.toggle('hidden', !(escondido && cat));
  if (escondido && cat) el.innerHTML = `Categoría: <b>${(CAT_ICONS[cat] || '')} ${esc(cat)}</b>`;
}

function selectMetodo(metodo) {
  // 💲 "Dólares" arriba quiere decir "TODA la venta en dólares": tipear los u$
  // reemplaza el total. Si ya hay un total cargado (o se está modificando una
  // venta), los dólares son una PARTE: van a una fila de abajo, en u$, y
  // arriba queda Efectivo con lo que falta. Antes se pisaba el total (Alan,
  // 16/12: "cuando estoy poniendo los montos, se cambia el monto total").
  if (metodo === 'Dólares' && !_movAbriendo && _movDolaresComoParte()) return;
  document.querySelectorAll('.metodo-btn').forEach(btn => {
    btn.classList.toggle('metodo-active', btn.dataset.m === metodo);
  });
  // Si el método elegido es uno de los ocasionales (por ejemplo al editar un
  // movimiento viejo pagado con débito), se despliegan para que se vea cuál es.
  const btnSel = document.querySelector(`.metodo-btn[data-m="${metodo}"]`);
  if (btnSel && btnSel.classList.contains('metodo-otro')) toggleMetodosOtros(true);
  const hidden = document.getElementById('mov-hidden-metodo');
  if (hidden) hidden.value = metodo;
  updateSplitRemainder();
  _updateMovResumen();
  const esDolares = metodo === 'Dólares';
  // Mostrar calculadora de vuelto solo si es efectivo y no hay split
  const vueltoSec = document.getElementById('vuelto-section');
  if (vueltoSec) {
    const splitActivo = document.getElementById('split-section') && !document.getElementById('split-section').classList.contains('hidden');
    vueltoSec.classList.toggle('hidden', metodo !== 'Efectivo' || splitActivo);
    if (metodo !== 'Efectivo') { document.getElementById('mov-recibido').value = ''; document.getElementById('vuelto-val').textContent = '$0'; }
  }
  // Sección Dólares
  const dolSec = document.getElementById('mov-dolares-section');
  if (dolSec) {
    dolSec.classList.toggle('hidden', !esDolares);
    if (esDolares) {
      const d = _dolarActual();
      const dEl = document.getElementById('mov-usd-dolar');
      if (dEl) dEl.textContent = d > 0 ? `(dólar $${d.toLocaleString('es-AR')})` : '(⚠️ cargá el dólar del día)';
      setTimeout(() => document.getElementById('mov-fi-usd')?.focus(), 100);
    } else {
      document.getElementById('mov-fi-usd').value = '';
      document.getElementById('mov-fi-vuelto-pesos').value = '';
    }
  }
  // Dólares no admite pago dividido
  if (esDolares && _splitActive) resetSplit();
}

function _dolarActual() {
  if (typeof dolarBlue === 'number' && dolarBlue > 0) return dolarBlue;
  return (typeof getCurrentDolar === 'function' ? (getCurrentDolar() || 0) : 0);
}

// Al tipear los dólares, calcula el equivalente en pesos y lo pone como monto
function _onUsdInput() {
  const usd = parseFloat(document.getElementById('mov-fi-usd')?.value) || 0;
  const d   = _dolarActual();
  const ars = Math.round(usd * d);
  const montoEl = document.getElementById('mov-fi-monto');
  if (montoEl) montoEl.value = ars > 0 ? ars : '';
  const arsEl = document.getElementById('mov-usd-ars');
  if (arsEl) arsEl.textContent = '$' + ars.toLocaleString('es-AR');
  _updateMovResumen();
}

function calcVuelto() {
  const monto = parseFloat(document.getElementById('mov-fi-monto').value) || 0;
  const recibido = parseFloat(document.getElementById('mov-recibido').value) || 0;
  const vuelto = recibido >= monto ? recibido - monto : 0;
  const el = document.getElementById('vuelto-val');
  if (el) {
    el.textContent = '$' + vuelto.toLocaleString('es-AR');
    el.classList.toggle('vuelto-ok', recibido >= monto && monto > 0);
    el.classList.toggle('vuelto-falta', recibido > 0 && recibido < monto);
  }
}

function selectMetodo2(metodo) {
  document.querySelectorAll('.metodo-btn2').forEach(btn => {
    btn.classList.toggle('metodo2-active', btn.dataset.m2 === metodo);
  });
  const hidden = document.getElementById('mov-hidden-metodo2');
  if (hidden) hidden.value = metodo;
}

let _splitActive = false;

function toggleSplit() {
  _splitActive = !_splitActive;
  const section  = document.getElementById('split-section');
  const btn      = document.getElementById('btn-split-toggle');
  if (_splitActive) {
    section.classList.remove('hidden');
    btn.textContent = '✕ Quitar';
    btn.classList.add('split-active');
    // Default second method to Transferencia if first is Efectivo
    const m1 = document.getElementById('mov-hidden-metodo')?.value || '';
    selectMetodo2(m1 === 'Efectivo' ? 'Transferencia' : 'Efectivo');
    updateSplitRemainder();
  } else {
    section.classList.add('hidden');
    btn.textContent = '＋ Dividir';
    btn.classList.remove('split-active');
    document.getElementById('mov-split-amt').value = '';
    document.getElementById('mov-hidden-metodo2').value = '';
  }
}

function updateSplitRemainder() {
  if (!_splitActive) return;
  const total  = parseFloat(document.getElementById('mov-fi-monto')?.value) || 0;
  const split2 = parseFloat(document.getElementById('mov-split-amt')?.value) || 0;
  const resto  = Math.max(0, total - split2);
  const el = document.getElementById('split-remainder-val');
  if (el) el.textContent = '$' + resto.toLocaleString('es-AR');
}

function resetSplit() {
  _splitActive = false;
  const section = document.getElementById('split-section');
  const btn     = document.getElementById('btn-split-toggle');
  if (section) section.classList.add('hidden');
  if (btn)   { btn.textContent = '＋ Dividir'; btn.classList.remove('split-active'); }
  const splitAmt = document.getElementById('mov-split-amt');
  if (splitAmt) splitAmt.value = '';
  const hidden2 = document.getElementById('mov-hidden-metodo2');
  if (hidden2) hidden2.value = '';
}

function _markError(el, on) {
  if (!el) return;
  if (on) {
    el.classList.add('field-error');
    el.style.animation = 'none';
    el.offsetHeight;
    el.style.animation = 'shake .35s ease';
    setTimeout(() => { el.style.animation = ''; }, 400);
  } else {
    el.classList.remove('field-error');
  }
}

// ══════════════════════════════════════════
//  AUTOCOMPLETE de descripción de venta
//  → Productos (inventario) + Repuestos
//  → Descuenta stock al guardar (solo en INGRESO)
// ══════════════════════════════════════════

// Arranca los listeners que alimentan el autocomplete de la venta.
// Se llama al tocar el buscador o al abrir el modal de cobro: si el día se pasa
// mirando los números sin vender, esas colecciones no se leen nunca.
// Los datos de la venta se piden recién cuando hacen falta (cupo de Firebase),
// y tardan: Firestore contesta cuando contesta. El problema es el lector de
// mano — abrís la venta, escaneás en el acto y el código se busca contra
// listas TODAVÍA VACÍAS. No encuentra nada, y a la segunda pasada ya están
// cargadas y anda. Eso es el "a veces tengo que escanear dos veces".
//
// Esta promesa se cumple cuando llegaron los accesorios y los repuestos, que
// es el 99% de lo que se escanea. Si Firestore tarda, se corta a los 6
// segundos para no dejar el mostrador esperando.
let _datosVentaListos = null;
let _datosVentaResto = false;   // ya se pidieron equipos y reparaciones
function datosVentaListos() {
  return _datosVentaListos || Promise.resolve();
}

function _asegurarDatosVenta() {
  if (!_datosVentaListos) {
    _datosVentaListos = Promise.race([
      Promise.all([_primerSnap('productos'), _primerSnap('repuestos')]),
      new Promise(ok => setTimeout(ok, 6000)),
    ]);
  }
  // Primero lo que más se vende. Los equipos y las reparaciones (que traen
  // fotos viejas adentro y pesan mucho) se piden cuando eso llegó, o al
  // segundo: antes iban los cuatro juntos y los accesorios esperaban atrás.
  listenCajaRepuestos();
  if (!_datosVentaResto) {
    _datosVentaResto = true;
    const resto = () => { listenCajaStock(); listenCajaRepairs(); };
    Promise.race([_datosVentaListos, new Promise(ok => setTimeout(ok, 1000))]).then(resto, resto);
  }
  // Los accesorios son lo que más se vende. Vivían en `PRODUCTOS`, que solo
  // se llenaba al entrar a la pestaña Accesorios: si abrías la caja y cobrabas
  // sin pasar por ahí, ni el buscador ni el lector los encontraban.
  // Es el mismo listener, con la misma traba de no duplicarse.
  if (typeof _listenProductos === 'function') _listenProductos();
  if (typeof promosEscuchar === 'function') promosEscuchar();   // 🏷️ las promos prendidas
}

// Se cumple cuando esa lista trajo su primer snapshot (o ya tenía datos).
const _snapEspera = {};
function _primerSnap(cual) {
  const ya = cual === 'productos' ? (typeof PRODUCTOS !== 'undefined' && PRODUCTOS.length)
    : cual === 'stock' ? CAJA_STOCK.length : cual === 'repairs' ? CAJA_REPAIRS.length
    : (typeof CAJA_REPUESTOS !== 'undefined' && CAJA_REPUESTOS.length);
  if (ya) return Promise.resolve();
  if (!_snapEspera[cual]) {
    _snapEspera[cual] = {};
    _snapEspera[cual].p = new Promise(ok => { _snapEspera[cual].ok = ok; });
  }
  return _snapEspera[cual].p;
}
function _snapLlego(cual) {
  // Lo que ya está escrito en el buscador se busca de nuevo con la lista
  // recién llegada: antes había que borrar y volver a escribir
  if (typeof setTimeout === 'function') setTimeout(_movListaNueva, 0, cual);
  if (_snapEspera[cual] && _snapEspera[cual].ok) { _snapEspera[cual].ok(); _snapEspera[cual].ok = null; }
}

// Llegó una lista: corrige lo cargado desde la copia (venta-rapida.js) y
// refresca las sugerencias si se está buscando
function _movListaNueva(cual) {
  if (typeof vrapCorregir === 'function' && Array.isArray(_cart) && _cart.some(it => it && it.deCopia)) {
    const dolar = getCurrentDolar() || 0;
    const n = cual === 'productos'
      ? vrapCorregir(_cart, 'producto', PRODUCTOS, p => (typeof invCostoARS === 'function' ? invCostoARS(p) : Number(p.precioCosto) || 0))
      : cual === 'repuestos' ? vrapCorregir(_cart, 'repuesto', CAJA_REPUESTOS, r => { const u = Number(r.precioCostoUSD) || 0; return u > 0 && dolar > 0 ? Math.round(u * dolar) : (Number(r.precioCompra) || 0); }) : 0;
    if (n > 0) {
      _renderCart(); _syncMontoFromCart(); _updateMovResumen();
      toast('💲 Un precio había cambiado: ya está al día, mirá el total', 'info');
    }
  }
  const input = document.getElementById('mov-fi-desc');
  if (input && document.activeElement === input && input.value.trim()) _onMovDescInput();
}
// Las listas del buscador y el lector: la de verdad o, mientras llega, la copia
function _ventaProductos() {
  const l = typeof PRODUCTOS !== 'undefined' && Array.isArray(PRODUCTOS) ? PRODUCTOS : [];
  return typeof vrapLista === 'function' ? vrapLista('productos', l) : l;
}
function _ventaRepuestos() { return typeof vrapLista === 'function' ? vrapLista('repuestos', CAJA_REPUESTOS) : CAJA_REPUESTOS; }

function listenCajaRepuestos() {
  if (_cajaRepuestosListener) return;
  _cajaRepuestosListener = db.collection('repuestos').onSnapshot(snap => {
    CAJA_REPUESTOS = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    if (typeof vrapLlego === 'function') vrapLlego('repuestos', CAJA_REPUESTOS);
    _snapLlego('repuestos');
  }, err => { console.error('Repuestos (caja):', err); _snapLlego('repuestos'); });
}

function listenCajaStock() {
  if (_cajaStockListener) return;
  // Solo equipos disponibles (no vendidos) para el autocomplete de venta
  _cajaStockListener = db.collection('stock').where('vendido', '==', false).onSnapshot(snap => {
    CAJA_STOCK = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    _cajaStockEstado = 'ok';
    if (typeof _snapLlego === 'function') _snapLlego('stock');
    _comprobanteRepintar();
    // El alta de un plan abierta esperando la lista de equipos
    const pf = document.getElementById('planform-modal');
    if (pf && !pf.classList.contains('hidden')) _planBuscarStock();
    // Si la venta de equipo está abierta con algo escrito, ya puede proponer
    if (typeof vcSugerir === 'function' && !document.getElementById('ventaeq-modal')?.classList.contains('hidden')) vcSugerir();
  }, err => { console.error('Stock (caja):', err); _cajaStockEstado = 'error'; _comprobanteRepintar(); });
}

function listenCajaRepairs() {
  if (_cajaRepairsListener) return;
  // QUOTA: limitar a 90 días (antes 365). Para autocompletar al cobrar
  // alcanza con reparaciones recientes. Las viejas las podés buscar
  // en la sección Reparaciones del index.
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 90);
  _cajaRepairsListener = db.collection('repairs')
    .where('fechaIngreso', '>=', cutoff.toISOString())
    .onSnapshot(snap => {
      CAJA_REPAIRS = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      CAJA_REPAIRS.sort((a, b) => (b.nOrden || 0) - (a.nOrden || 0));
      _snapLlego('repairs');
    }, err => { console.error('Repairs (caja):', err); _snapLlego('repairs'); });
}

function listenCierresParciales() {
  if (_parcialListener) { _parcialListener(); _parcialListener = null; }
  _parcialListener = db.collection('caja_cierres_parciales')
    .where('fecha', '==', currentDate)
    .onSnapshot(snap => {
      CIERRES_PARCIALES = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      CIERRES_PARCIALES.sort((a, b) => (a.timestamp || '').localeCompare(b.timestamp || ''));
      renderMovimientos();
    }, err => console.error('CierresParciales:', err));
}

function _initMovDescAutocomplete() {
  const input = document.getElementById('mov-fi-desc');
  if (!input) return;
  input.setAttribute('autocomplete', 'off');
  // Primer contacto con el buscador → recién ahí se traen productos y equipos
  input.addEventListener('focus', _asegurarDatosVenta, { once: true });

  _initTecladoCaja();
  input.addEventListener('input', _onMovDescInput);
  input.addEventListener('focus', _onMovDescInput);
  // MED-10: 300ms en vez de 180ms para que el tap mobile registre antes de que se oculte
  input.addEventListener('blur', () => setTimeout(_hideMovSuggestions, 300));
  input.addEventListener('keydown', e => {
    if (e.key === 'Escape') _hideMovSuggestions();
    else if (e.key === 'Enter') {
      // La pistola lectora tipea el código y manda Enter: primero se busca ESE
      // código exacto (accesorio, repuesto, equipo, boleta). Antes iba directo
      // a la búsqueda aproximada: agregaba lo parecido, o un "producto libre"
      // con el código como nombre.
      e.preventDefault();
      _movEnterBuscador(input.value.trim());
    }
  });
}

// El teclado del celular y el boton de cobrar
// ---------------------------------------------------------
// Antes la barra de abajo (el total y Cobrar) se escondía al tocar CUALQUIER
// campo y volvía 60ms después de soltarlo. En el mostrador se sentía así:
// ponías el precio, tocabas el método de pago y el botón de cobrar no estaba;
// ese primer toque solo servía para que la barra volviera y la pantalla
// saltara, y había que tocar otra vez.
//
// Ahora no se esconde nada: se levanta la ventana por encima del teclado, así
// el total y Cobrar quedan siempre a la vista y nada salta. `visualViewport`
// es lo único que sabe cuánto ocupa el teclado; donde no está (la compu),
// queda todo como estaba.
function _initTecladoCaja() {
  const modal = document.getElementById('mov-modal');
  const vv = (typeof window !== 'undefined') ? window.visualViewport : null;
  if (!modal || !vv || modal._tecladoBind) return;
  modal._tecladoBind = true;
  const mirar = () => {
    // Lo que tapa el teclado. Hay navegadores que ya achican la página solos:
    // ahí esto da 0 y no hay nada que levantar.
    const tapa = Math.max(0, Math.round(window.innerHeight - (vv.height || 0) - (vv.offsetTop || 0)));
    modal.style.setProperty('--teclado', tapa + 'px');
  };
  vv.addEventListener('resize', mirar);
  vv.addEventListener('scroll', mirar);
  mirar();
}

// Lo que pasa al tocar Enter (o al escanear, que es lo mismo con el lector de
// mano). Es `async` por una sola razón: si todavía no llegaron los accesorios
// y los repuestos, hay que ESPERARLOS antes de decir que el código no existe.
async function _movEnterBuscador(cod) {
  const input = document.getElementById('mov-fi-desc');
  if (cod && _movDesdeCodigo(cod, { silencioso: true })) { _movLimpiarBuscador(); return; }

  // Un código de barras no es el nombre de un producto. Si no se encontró,
  // puede ser que las listas todavía no hayan llegado: se esperan y se busca
  // de nuevo. Recién ahí se dice que no está.
  if (cod && _pareceCodigo(cod)) {
    _movAviso('Buscando…');
    await datosVentaListos();
    if (_movDesdeCodigo(cod, { silencioso: true })) { _movLimpiarBuscador(); _movAviso(''); return; }
    // No es un accesorio ni un repuesto: puede ser un equipo o una orden, que
    // se piden después. Se los espera antes de decir que no está.
    if (_datosVentaResto) {
      await Promise.race([Promise.all([_primerSnap('stock'), _primerSnap('repairs')]), new Promise(ok => setTimeout(ok, 4000))]);
      if (_movDesdeCodigo(cod, { silencioso: true })) { _movLimpiarBuscador(); _movAviso(''); return; }
    }
    _movAviso('');
    toast('Ese código no está en el inventario ni en el stock', 'error');
    // No se agrega como "producto libre": un artículo llamado
    // "7798123456789" en la venta y en el comprobante no le sirve a nadie.
    return;
  }

  // Texto escrito a mano: lo de siempre.
  const drop = document.getElementById('mov-desc-suggest');
  const visible = drop && !drop.classList.contains('hidden');
  if (visible && drop._results && drop._results.length) _selectMovSuggestion(0);
  else if (input && input.value.trim()) _addFreeFromSearch();
}

// ¿Esto lo tipeó alguien o lo escupió el lector? Los códigos son largos y sin
// espacios: de fábrica (EAN/UPC, 8 a 14 cifras) o los nuestros (TP00041).
function _pareceCodigo(txt) {
  const t = String(txt || '').trim();
  if (/\s/.test(t)) return false;
  return /^\d{8,14}$/.test(t) || /^TP\d{3,}$/i.test(t);
}

// Un cartelito abajo del buscador mientras se esperan las listas.
function _movAviso(txt) {
  const el = document.getElementById('mov-desc-suggest');
  if (!el) return;
  if (!txt) { if (el._aviso) { el._aviso = false; el.classList.add('hidden'); el.innerHTML = ''; } return; }
  el._aviso = true;
  el.innerHTML = `<div class="mov-sug-item mov-sug-espera">⏳ ${txt}</div>`;
  el.classList.remove('hidden');
}

function _onMovDescInput() {
  const input = document.getElementById('mov-fi-desc');
  if (!input) return;
  const q = (input.value || '').trim().toLowerCase();
  // Nota: el buscador ahora agrega productos al carrito; tipear no descarta el carrito.

  // Cuando está vacío, no mostrar nada
  if (q.length < 1) { _hideMovSuggestions(); return; }

  // Solo autocompletar para INGRESO (ventas) — HIGH-02: use module variable
  if (_movTipo !== 'ingreso') { _hideMovSuggestions(); return; }

  // Editando un movimiento ya guardado: el carrito NO se aplica (el stock ya se descontó),
  // así que agregar productos desde el buscador pisaría monto/descripción sin tocar
  // stock ni ganancia. Al editar, la descripción es texto libre.
  if (editingMovId) { _hideMovSuggestions(); return; }

  // searchMatch (utils.js) tokeniza, normaliza acentos y expande sinónimos.
  // Ejemplos: "modulo iphone" encuentra "Pantalla iPhone 14",
  //           "Módulo" matchea "modulo", "vidrio" matchea "templado", etc.
  const results = [];

  const dolar = getCurrentDolar() || 0;

  // ── Productos (inventario) ──
  {
    const deCopia = typeof vrapFalta === 'function' && vrapFalta('productos');
    _ventaProductos().forEach(p => {
      if (p.activo === false) return;
      if (searchMatch([p.nombre, p.codigo, p.categoria], q)) {
        results.push({
          source: 'producto',
          id: p.id,
          nombre: p.nombre || '(sin nombre)',
          extra: [p.categoria, p.codigo].filter(Boolean).join(' · '),
          categoria: p.categoria || '',   // 🏷️ para las promos por categoría
          stock: Number(p.stock) || 0,
          precio: Number(p.precioVenta) || 0,
          costoUSD: Number(p.precioCostoUSD) || 0,
          costoARS: (typeof invCostoARS === 'function') ? invCostoARS(p) : (Number(p.precioCosto) || 0),
          icon: '📦', deCopia,
        });
      }
    });
  }

  // ── Repuestos ──
  // Un repuesto guarda nombre, marca y modelo por separado ("Placa de carga" +
  // "Samsung" + "A54"). Si se muestra solo el nombre no se sabe de qué equipo
  // es, y así quedaba guardado en el movimiento y en el ticket. Se arma el
  // nombre completo, sin repetir lo que ya esté escrito adentro del nombre.
  const _normTxt = s => String(s || '').toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '');   // saca tildes para comparar
  const _nombreRepuesto = r => {
    const base = String(r.nombre || r.tipo || 'Repuesto').trim();
    const yaEsta = _normTxt(base);
    const faltan = [r.marca, r.modelo]
      .filter(v => v && !yaEsta.includes(_normTxt(v)));
    return [base, ...faltan].join(' ').trim();
  };

  const repDeCopia = typeof vrapFalta === 'function' && vrapFalta('repuestos');
  _ventaRepuestos().forEach(r => {
    if (searchMatch([r.nombre, r.marca, r.modelo, r.tipo], q)) {
      const precioVenta = Number(r.precioVenta) || 0;
      const costoUSD    = Number(r.precioCostoUSD) || 0;
      // costoARS = USD × dólar actual (snapshot). Fallback: precioCompra legacy.
      const costoARS = costoUSD > 0 && dolar > 0
        ? Math.round(costoUSD * dolar)
        : (Number(r.precioCompra) || 0);
      const nombreFull = _nombreRepuesto(r);
      const nombreNorm = _normTxt(nombreFull);
      results.push({
        source: 'repuesto',
        id: r.id,
        nombre: nombreFull,
        // Solo lo que no quedó ya adentro del nombre, para no repetirlo
        extra: [r.tipo, r.marca, r.modelo]
          .filter(v => v && !nombreNorm.includes(_normTxt(v)))
          .join(' · '),
        stock: Number(r.cantidad) || 0,
        // HIGH-05: si no hay precioVenta configurado, mostrar 0 (no el costo) para evitar
        // que el cajero cobre al costo sin darse cuenta
        precio: precioVenta || 0,
        sinPrecio: precioVenta === 0, // flag para avisar en la UI
        costoUSD,
        costoARS,
        icon: '🔧', deCopia: repDeCopia,
      });
    }
  });

  // ── Equipos (stock) — solo no vendidos ──
  if (Array.isArray(CAJA_STOCK)) {
    CAJA_STOCK.forEach(p => {
      if (p.vendido) return;
      if (searchMatch([p.marca, p.modelo, p.almacenamiento, p.imei, p.codigo], q)) {
        const specs = [p.almacenamiento, p.ram ? p.ram + ' RAM' : '', p.estado].filter(Boolean).join(' · ');
        results.push({
          source: 'equipo',
          id: p.id,
          nombre: `${p.marca || ''} ${p.modelo || ''}`.trim() || 'Equipo',
          extra: specs,
          stock: 1,                       // equipo único
          precio: Number(p.precio) || 0,
          costoUSD: 0,
          costoARS: Number(p.costo) || 0,
          icon: '📱',
        });
      }
    });
  }

  // ── Reparaciones ──
  // Si tipeás solo números es un NÚMERO DE ORDEN, y esa reparación tiene que
  // salir primera.
  //
  // Antes no aparecía nunca: las reparaciones se mandaban siempre al final de
  // la lista y el corte era de 10. Como searchMatch busca por subcadena, un
  // número suelto pega en los IMEI (15 dígitos) y en las capacidades del stock
  // — "128" matchea todo equipo de 128 GB —, así que diez equipos se metían
  // adelante y la orden buscada quedaba afuera del corte.
  const qDigits    = q.replace(/\D/g, '');
  const qIsNumeric = qDigits.length > 0 && !/[a-zñáéíóú]/i.test(q);
  CAJA_REPAIRS.forEach(r => {
    // Omitir canceladas y las ya cobradas+entregadas
    if (r.estado === 'cancelado' || r.estado === 'no van' || r.estado === 'no va') return;
    if (r.cobrado && r.estado === 'entregado') return;

    // 3 = el número exacto · 2 = empieza igual · 1 = lo contiene · 0 = no es por número
    let ordenMatch = 0;
    const nStr = String(r.nOrden || '');
    if (qIsNumeric && nStr) {
      if (nStr === qDigits)             ordenMatch = 3;
      else if (nStr.startsWith(qDigits)) ordenMatch = 2;
      else if (nStr.includes(qDigits))   ordenMatch = 1;
    }

    let matches = ordenMatch > 0;
    if (!matches) {
      matches = searchMatch([r.nombre, r.marca, r.modelo, r.arreglo, String(r.nOrden || '')], q);
    }
    if (!matches) return;

    const saldo = Math.max(0, (r.monto || 0) - (r.sena || 0));
    results.push({
      source: 'repair',
      repair: r,
      id: r.id,
      nombre: `N°${r.nOrden || '?'} — ${r.nombre || 'Sin nombre'}`,
      extra: [r.marca, r.modelo, r.arreglo].filter(Boolean).join(' · '),
      stock: -1,
      precio: saldo || r.monto || 0,
      saldo,
      estado: r.estado,
      ordenMatch,
      icon: '🔧',
      costoUSD: 0,
      costoARS: 0,
    });
  });

  // Priorizar coincidencia al inicio del nombre, después por stock disponible, después alfabético
  const qNorm = normalizeText(q);
  results.sort((a, b) => {
    // Una orden que coincide por número manda sobre todo lo demás: si tipeaste
    // 1287 es porque querés la orden 1287, no un equipo con 1287 en el IMEI.
    const aO = a.ordenMatch || 0, bO = b.ordenMatch || 0;
    if (aO !== bO) return bO - aO;
    // Reparaciones "listo" primero dentro de su grupo
    if (a.source === 'repair' && b.source === 'repair') {
      const aL = a.estado === 'listo' ? 0 : 1;
      const bL = b.estado === 'listo' ? 0 : 1;
      if (aL !== bL) return aL - bL;
      return (b.repair?.nOrden || 0) - (a.repair?.nOrden || 0);
    }
    // Reparaciones al final de la lista (productos/repuestos primero)
    if (a.source === 'repair' && b.source !== 'repair') return 1;
    if (a.source !== 'repair' && b.source === 'repair') return -1;
    const aStart = normalizeText(a.nombre).startsWith(qNorm) ? 0 : 1;
    const bStart = normalizeText(b.nombre).startsWith(qNorm) ? 0 : 1;
    if (aStart !== bStart) return aStart - bStart;
    // Items con stock antes de los sin stock
    const aHas = a.stock > 0 ? 0 : 1;
    const bHas = b.stock > 0 ? 0 : 1;
    if (aHas !== bHas) return aHas - bHas;
    return a.nombre.localeCompare(b.nombre);
  });

  // Sin resultados porque las listas todavía no llegaron: que se vea que está
  // cargando (antes parecía que el producto no existía)
  if (!results.length && typeof vrapFalta === 'function' && _datosVentaListos && (vrapFalta('productos') || vrapFalta('repuestos'))) { _movAviso('Cargando los productos…'); return; }
  _showMovSuggestions(_cortarSugerencias(results), q);
}

// El corte de la lista no puede dejar afuera a las reparaciones.
// Se les reservan hasta 3 lugares de los 10: aunque la búsqueda devuelva
// veinte accesorios, la orden que estás buscando se ve. El orden relativo que
// definió el sort se respeta.
function _cortarSugerencias(results, max = 10, minReps = 3) {
  if (results.length <= max) return results;
  const reps  = results.filter(r => r.source === 'repair').slice(0, minReps);
  const resto = results.filter(r => !reps.includes(r)).slice(0, max - reps.length);
  const elegidas = new Set([...reps, ...resto]);
  return results.filter(r => elegidas.has(r));
}

function _showMovSuggestions(results, q) {
  const drop = document.getElementById('mov-desc-suggest');
  if (!drop) return;

  // Botón para agregar lo tipeado como producto libre (no está en el inventario)
  const addLibreBtn = q ? `
    <button type="button" class="mov-sug-add-libre" onpointerdown="event.preventDefault()" onclick="_addFreeFromSearch()">
      ➕ Agregar "<b>${esc(q)}</b>" como producto libre
    </button>` : '';

  // Sin resultados → mostrar empty state (no esconder)
  if (!results.length) {
    drop.innerHTML = `
      <div class="mov-sug-empty">
        <span class="sug-empty-ico">🔍</span>
        <div class="sug-empty-text">
          <div class="sug-empty-title">No está en el inventario</div>
          <div class="sug-empty-sub">Podés agregarlo igual como producto libre 👇</div>
        </div>
      </div>${addLibreBtn}`;
    drop._results = [];
    drop.classList.remove('hidden');
    return;
  }

  drop.innerHTML = results.map((r, i) => {
    // ── Reparación ──
    if (r.source === 'repair') {
      const saldo = r.saldo || 0;
      const saldoStr = saldo > 0
        ? `Saldo $${saldo.toLocaleString('es-AR')}`
        : (r.precio > 0 ? `$${r.precio.toLocaleString('es-AR')}` : '');
      const estadoCls = r.estado === 'listo'     ? 'sug-stock-ok'
                      : r.estado === 'entregado' ? 'sug-stock-low'
                      : 'sug-stock-zero';
      const estadoLbl = r.estado === 'listo'     ? '✓ Listo'
                      : r.estado === 'entregado' ? 'Entregado'
                      : 'Reparando';
      return `<button type="button" class="mov-sug-item mov-sug-item--repair" data-i="${i}" onpointerdown="event.preventDefault()" onclick="_selectMovSuggestion(${i})">
        <span class="sug-ico">🔧</span>
        <span class="sug-info">
          <span class="sug-name">${esc(r.nombre)}</span>
          <span class="sug-meta">🔩 Reparación${r.extra ? ' · ' + esc(r.extra) : ''}</span>
        </span>
        <span class="sug-right">
          ${saldoStr ? `<span class="sug-precio sug-saldo-chip">${esc(saldoStr)}</span>` : ''}
          <span class="sug-stock ${estadoCls}">${estadoLbl}</span>
        </span>
      </button>`;
    }
    // ── Producto / Repuesto ──
    const stockCls = r.stock <= 0 ? 'sug-stock-zero'
                  : r.stock <= 2 ? 'sug-stock-low'
                  : 'sug-stock-ok';
    // HIGH-05: si no tiene precio de venta, avisar al cajero en vez de mostrar el costo
    const precioStr = r.precio > 0
      ? `$${r.precio.toLocaleString('es-AR')}`
      : (r.sinPrecio ? '⚠️ Sin precio' : '');
    return `<button type="button" class="mov-sug-item" data-i="${i}" onpointerdown="event.preventDefault()" onclick="_selectMovSuggestion(${i})">
      <span class="sug-ico">${r.icon}</span>
      <span class="sug-info">
        <span class="sug-name">${esc(r.nombre)}</span>
        <span class="sug-meta">${r.source === 'producto' ? '📦 Accesorio' : r.source === 'equipo' ? '📱 Equipo' : '🔧 Repuesto'}${r.extra ? ' · ' + esc(r.extra) : ''}</span>
      </span>
      <span class="sug-right">
        ${precioStr ? `<span class="sug-precio">${precioStr}</span>` : ''}
        <span class="sug-stock ${stockCls}">${r.stock} u.</span>
      </span>
    </button>`;
  }).join('') + addLibreBtn;

  // Guardar resultados en el elemento para usarlos al hacer click
  drop._results = results;
  drop.classList.remove('hidden');
}

function _hideMovSuggestions() {
  const drop = document.getElementById('mov-desc-suggest');
  if (drop) drop.classList.add('hidden');
}

// ══════════════════════════════════════════════════════════════
//  COBRAR ESCANEANDO
//  ─────────────────────────────────────────────────────────────
//  Una venta tenía cuatro pasos: buscar el producto tipeando, elegir la
//  categoría, poner el monto y el método. Escaneando, los tres primeros salen
//  solos: queda tocar Cobrar.
//
//  Lee cuatro cosas distintas, que es lo que hay arriba del mostrador:
//   · el código de barras de un accesorio (inventario)
//   · el de un repuesto
//   · el IMEI de un equipo del stock
//   · el QR de una boleta de reparación (o su número de orden)
// ══════════════════════════════════════════════════════════════
function movEscanear() {
  if (typeof abrirEscaner !== 'function') { toast('El lector no está disponible acá', 'error'); return; }
  abrirEscaner(cod => _movDesdeCodigo(cod), {
    titulo: 'Escaneá el producto, el equipo o la boleta',
    continuo: true,   // varios productos seguidos sin volver a abrir la cámara
  });
}

// Un equipo del stock, al carrito. Es el mismo renglón se haya llegado por el
// código de la etiqueta o por el IMEI de la caja de fábrica.
function _addEquipoAlCarrito(eq) {
  // Un celular se vende por "Venta de equipo": ahí van los datos del cliente,
  // la garantía y sale el comprobante A5 con el IMEI. Desde el carrito común
  // se vendía como un artículo más y ese comprobante no aparecía.
  // Lo que ya estaba en el carrito (funda, vidrio…) pasa a la misma venta.
  // Si hay una reparación vinculada o algo que no es del inventario, no se
  // puede pasar: queda como antes, en el carrito.
  const pasable = !_selectedRepairItem && !editingMovId &&
    _cart.every(it => it.source === 'producto' && it.id);
  if (pasable && typeof openVentaEqModal === 'function' && document.getElementById('ventaeq-modal')) {
    const llevar = _cart.map(it => ({ ...it }));
    if (typeof cerrarEscaner === 'function') cerrarEscaner();
    closeMovForm();
    openVentaEqModal(eq.id);
    if (llevar.length && typeof VA_ITEMS !== 'undefined' && typeof _vaRender === 'function') {
      llevar.forEach(it => VA_ITEMS.push({
        id: it.id, nombre: it.nombre, qty: it.qty || 1, precio: Number(it.precio) || 0,
        costoUSD: Number(it.costoUSD) || 0, costoARS: Number(it.costoARS) || 0, stock: Number(it.stock) || 0,
      }));
      _vaRender();
    }
    return;
  }
  _addToCart({
    source: 'equipo', id: eq.id,
    nombre: `${eq.marca || ''} ${eq.modelo || ''}`.trim() || 'Equipo',
    extra: [eq.almacenamiento, eq.estado].filter(Boolean).join(' · '),
    stock: 1, precio: Number(eq.precio) || 0,
    costoUSD: 0, costoARS: Number(eq.costo) || 0, icon: '📱',
  });
}

// Lo que se escaneó, convertido en algo que la caja entiende.
// Devuelve true si lo encontró. `silencioso`: sin el cartel de "no está"
// (la pistola lectora, que si no lo encuentra sigue con la búsqueda común).
// Devuelve true si el código era de algo y ya se hizo lo que correspondía.
// OJO: esto lo mira quien llama para no seguir de largo. Antes las ramas que
// encontraban algo hacían `return` pelado (undefined), así que el que
// llamaba creía que NO se había encontrado nada y seguía con la búsqueda
// aproximada — justo lo que este código vino a evitar.
function _movLimpiarBuscador() {
  const input = document.getElementById('mov-fi-desc');
  if (input) input.value = '';
  if (typeof _hideMovSuggestions === 'function') _hideMovSuggestions();
}

function _movDesdeCodigo(cod, opts = {}) {
  const txt = String(cod || '').trim();
  if (!txt) return false;
  const digitos = txt.replace(/\D/g, '');

  // El código de fábrica o el corto que lleva la etiqueta cuando el de
  // fábrica es muy largo para imprimirlo legible (print.js)
  // La comparación normalizada (utils.js) es la que hace que un código con un
  // cero de adelante, un espacio de más o en minúscula igual encuentre a su
  // producto. Con `===` pelado había códigos que no leían nunca.
  const esSuyo = x => (typeof tpEsSuCodigo === 'function')
    ? tpEsSuCodigo(x, txt)
    : (String(x.codigo || '').trim() === txt || String(x.codigoCorto || '').trim() === txt);

  // 1) Accesorio del inventario, por su código de barras
  const prod = _ventaProductos()
    .find(p => p.activo !== false && esSuyo(p));
  if (prod) {
    _addToCart({
      source: 'producto', id: prod.id, nombre: prod.nombre || '(sin nombre)',
      extra: [prod.categoria, prod.codigo].filter(Boolean).join(' · '),
      categoria: prod.categoria || '',
      stock: Number(prod.stock) || 0, precio: Number(prod.precioVenta) || 0,
      costoUSD: Number(prod.precioCostoUSD) || 0,
      costoARS: (typeof invCostoARS === 'function') ? invCostoARS(prod) : (Number(prod.precioCosto) || 0), icon: '📦',
      deCopia: typeof vrapFalta === 'function' && vrapFalta('productos'),
    });
    return true;
  }

  // 2) Repuesto
  const repu = _ventaRepuestos()
    .find(esSuyo);
  if (repu) {
    const dolar = (typeof getCurrentDolar === 'function' ? getCurrentDolar() : 0) || 0;
    const costoUSD = Number(repu.precioCostoUSD) || 0;
    _addToCart({
      source: 'repuesto', id: repu.id,
      nombre: [repu.nombre || repu.tipo || 'Repuesto', repu.marca, repu.modelo].filter(Boolean).join(' '),
      extra: '', stock: Number(repu.cantidad) || 0,
      precio: Number(repu.precioVenta) || 0, sinPrecio: !(Number(repu.precioVenta) > 0),
      costoUSD, costoARS: costoUSD > 0 && dolar > 0 ? Math.round(costoUSD * dolar) : (Number(repu.precioCompra) || 0),
      icon: '🔧', deCopia: typeof vrapFalta === 'function' && vrapFalta('repuestos'),
    });
    return true;
  }

  // 3) Equipo del stock, por el código corto de SU etiqueta
  const eqCod = (typeof CAJA_STOCK !== 'undefined' ? CAJA_STOCK : [])
    .find(p => !p.vendido && String(p.codigo || '').trim() && String(p.codigo).trim() === txt);
  if (eqCod) { _addEquipoAlCarrito(eqCod); _movLimpiarBuscador(); return true; }

  // 4) …o por el IMEI, que es lo que trae impreso la caja de fábrica
  if (digitos.length >= 14) {
    const eq = (typeof CAJA_STOCK !== 'undefined' ? CAJA_STOCK : [])
      .find(p => !p.vendido && String(p.imei || '').replace(/\D/g, '') === digitos);
    if (eq) { _addEquipoAlCarrito(eq); _movLimpiarBuscador(); return true; }
  }

  // 4) Boleta de una reparación: el QR lleva el token de seguimiento, y el
  //    número de orden está impreso como número suelto.
  const reps = (typeof CAJA_REPAIRS !== 'undefined' ? CAJA_REPAIRS : []);
  const token = (txt.match(/[?&]t=([A-Za-z0-9_-]+)/) || [])[1];
  let rep = token ? reps.find(r => r.tokenSeguimiento === token) : null;
  if (!rep && digitos && digitos.length <= 7) rep = reps.find(r => String(r.nOrden || '') === digitos);
  if (rep) {
    if (rep.cobrado && rep.estado === 'entregado') {
      toast(`N°${rep.nOrden} ya está cobrada y entregada`, 'error');
      return true;
    }
    if (typeof cerrarEscaner === 'function') cerrarEscaner();   // abre un cartel: la cámara estorba
    _movLimpiarBuscador();
    _openRepairLinkModal(rep);
    return true;
  }

  // Un artículo desactivado no se vende, pero decir "no está en el
  // inventario" manda a cargarlo de nuevo y termina duplicado.
  const apagado = _ventaProductos().find(p => p.activo === false && esSuyo(p));
  if (apagado) {
    toast(`⏸️ ${apagado.nombre || 'Ese artículo'} está desactivado: activalo en Accesorios`, 'error');
    return false;
  }
  // El código leído va en el cartel: así se ve si lo que salió del lector es
  // lo mismo que está cargado (un cero de adelante, una cifra de menos).
  if (!opts.silencioso) toast(`No encontré el código ${txt}`, 'error');
  return false;
}

function _selectMovSuggestion(idx) {
  const drop = document.getElementById('mov-desc-suggest');
  const r = drop?._results?.[idx];
  if (!r) return;

  _hideMovSuggestions();

  // ── Reparación → abrir popup "¿Entregado?" ──
  if (r.source === 'repair') {
    _openRepairLinkModal(r.repair);
    return;
  }

  // ── Equipo del stock → la venta de equipo, con su comprobante ──
  if (r.source === 'equipo') {
    const eq = (CAJA_STOCK || []).find(p => p.id === r.id);
    if (eq) { _addEquipoAlCarrito(eq); _movLimpiarBuscador(); return true; }
  }

  _addToCart(r);
}

// ══════════════════════════════════════════
//  CARRITO DE VENTA (varios productos)
// ══════════════════════════════════════════

// 🏷️ Promos (promos.js): acomoda el precio de los renglones que entran en una
// promo prendida (2x1 en fundas…). Se llama antes de sumar y antes de dibujar,
// así no hay forma de que el total y los renglones digan cosas distintas.
function _cartPromos() {
  if (typeof promosAplicar !== 'function' || editingMovId) return 0;
  return promosAplicar(_cart, typeof PROMOS !== 'undefined' ? PROMOS : []);
}

function _cartTotal() {
  const conPromo = _cartPromos() > 0;
  const t = _cart.reduce((s, it) => s + (Number(it.precio) || 0) * it.qty, 0);
  // Con promo el precio por unidad puede tener centavos (3 por $10.000): el
  // total se redondea para que dé la promo justa.
  return conPromo ? Math.round(t) : t;
}

function _cartSummary() {
  if (!_cart.length) return '';
  const sc = it => it.regalo ? ' (sin cargo)' : '';
  if (_cart.length === 1) {
    const it = _cart[0];
    return (it.qty > 1 ? `${it.nombre} x${it.qty}` : it.nombre) + sc(it);
  }
  return _cart.map(it => `${it.nombre} x${it.qty}${sc(it)}`).join(', ');
}

// Parte del cobro que va a la reparación. Sin carrito el monto entero es de la
// reparación (flujo de siempre); con carrito se separa en _repairAmt.
function _repairAmtActual() {
  if (!_selectedRepairItem) return 0;
  if (!_cart.length) return parseFloat(document.getElementById('mov-fi-monto')?.value) || 0;
  return Number(_repairAmt) || 0;
}

// Si el carrito tiene productos, el monto se autocompleta con el total
// (reparación + productos). Queda editable para aplicar un descuento puntual.
function _syncMontoFromCart() {
  if (!_cart.length) return;
  const montoEl = document.getElementById('mov-fi-monto');
  if (montoEl) montoEl.value = (Number(_repairAmt) || 0) + _cartTotal();
}

// Monto de la reparación editable en la línea del panel (solo con carrito).
function _setRepairAmt(val) {
  _repairAmt = Math.max(0, parseFloat(val) || 0);
  const totalEl = document.querySelector('#mov-sale-item-info .cart-total-row b');
  if (totalEl) totalEl.textContent = fmt((Number(_repairAmt) || 0) + _cartTotal());
  _syncMontoFromCart();
  _updateMovResumen();
}

// Agrega un producto que NO está en el inventario (precio se carga a mano).
function _addFreeFromSearch() {
  if (editingMovId) return;   // al editar no se arma carrito (ver _onMovDescInput)
  const input = document.getElementById('mov-fi-desc');
  const nombre = (input?.value || '').trim();
  if (!nombre) return;
  // No convertir en "producto libre" el texto que puso la propia app al vincular
  // la reparación (pasaba al tocar Enter en el buscador).
  if (nombre === _repairDescAuto) return;
  _addToCart({ source: 'libre', id: null, nombre, precio: 0, costoUSD: 0, costoARS: 0, icon: '🏷️', stock: -1 });
  // Enfocar el precio de la línea recién agregada (el primero de la última
  // línea: el segundo campo es el costo, opcional)
  setTimeout(() => {
    const lineas = document.querySelectorAll('#mov-sale-item-info .cart-line');
    lineas[lineas.length - 1]?.querySelector('.cart-price-input')?.focus();
  }, 0);
}

// Precio por línea. Sirve tanto para un producto libre como para hacerle precio
// a algo del inventario. Al soltar el campo se re-dibuja para que la línea
// muestre el subtotal nuevo.
function _setCartPrice(i, val) {
  if (!_cart[i]) return;
  _cartPrecioMano(_cart[i], val);
  _cart[i].precio = Math.max(0, parseFloat(val) || 0);
  _syncMontoFromCart();
  _renderCart();
  _updateMovResumen();
}

// Mientras TIPEA el precio: se actualiza el total de abajo pero NO se re-dibuja
// la línea. Re-dibujar en medio del tipeo sacaba el campo de abajo del dedo, se
// cerraba el teclado y el toque siguiente (el chip del pago, o Cobrar) se
// perdía: eso es el "hay que apretar varias veces".
function _setCartPrecioVivo(i, val) {
  if (!_cart[i]) return;
  _cartPrecioMano(_cart[i], val);
  _cart[i].precio = Math.max(0, parseFloat(val) || 0);
  _syncMontoFromCart();
  _updateMovResumen();
}

// 🏷️ Un precio escrito a mano manda sobre la promo: ese renglón queda afuera
// (si no, la promo lo pisaba al toque). Tocar el campo sin cambiar el número
// no cuenta. Volver al precio de lista (↩) lo deja entrar de nuevo.
function _cartPrecioMano(it, val) {
  const nuevo = Math.max(0, parseFloat(val) || 0);
  if (Math.abs(nuevo - (Number(it.precio) || 0)) < 0.005) return;
  it.precioMano = true;
}

// 🏷️ Sacar un renglón de la promo (el cliente no la quiere, o no corresponde)
function _sacarDePromo(i) {
  const it = _cart[i];
  if (!it) return;
  it.sinPromo = true;
  _renderCart();
  _syncMontoFromCart();
  _updateMovResumen();
}

// Volver al precio de la lista después de haber hecho precio.
function _volverPrecioLista(i) {
  const it = _cart[i];
  if (!it || !(Number(it.precioLista) > 0)) return;
  it.precioMano = false;
  it.precio = Number(it.precioLista);
  _syncMontoFromCart();
  _renderCart();
  _updateMovResumen();
}

// Costo del ítem libre: alimenta la ganancia del movimiento y el precioCosto del alta
function _setCartCosto(i, val) {
  if (!_cart[i]) return;
  _cart[i].costoARS = Math.max(0, parseFloat(val) || 0);
}

function _addToCart(r) {
  // Primer producto sobre una reparación ya vinculada: el monto que había en
  // pantalla (saldo o seña tipeada) pasa a ser la parte de la reparación.
  if (_selectedRepairItem && !_cart.length && !_repairAmt) {
    _repairAmt = parseFloat(document.getElementById('mov-fi-monto')?.value) || 0;
  }
  const stockMax = r.stock > 0 ? r.stock : 999;
  // Los productos libres (sin id) nunca se agrupan: cada uno es una línea aparte.
  const existing = r.id ? _cart.find(it => it.id === r.id && it.source === r.source) : null;
  if (existing) {
    existing.qty = Math.min(stockMax, existing.qty + 1);
  } else {
    _cart.push({
      source: r.source, id: r.id, nombre: r.nombre,
      precio: Number(r.precio) || 0,
      // El de la lista, para avisar cuando se hace precio y poder volver.
      precioLista: Number(r.precio) || 0,
      costoUSD: r.costoUSD || 0, costoARS: r.costoARS || 0,
      icon: r.icon || '📦', stock: r.stock, qty: 1,
      extra: r.extra || '',
      categoria: r.categoria || '',   // 🏷️ para las promos por categoría
      ...(r.deCopia ? { deCopia: true } : {}),   // venta-rapida.js: se corrige al llegar la lista
    });
    // Con una reparación vinculada (retiro + un vidrio, por ejemplo) la
    // categoría sigue siendo Reparación/Seña: el cobro es el de la reparación
    // y los productos van aparte en montoProductos. Antes pasaba a "Venta
    // producto" y el retiro dejaba de contar como reparación en el desglose.
    if (!_selectedRepairItem) selectCat('Venta producto');
  }
  // Limpiar el buscador para poder agregar otro producto
  const input = document.getElementById('mov-fi-desc');
  if (input) input.value = '';
  _hideMovSuggestions();
  _renderCart();
  _syncMontoFromCart();
  _updateMovResumen();
}

function _changeCartQty(i, delta) {
  const it = _cart[i];
  if (!it) return;
  const stockMax = it.stock > 0 ? it.stock : 999;
  it.qty = Math.max(1, Math.min(stockMax, it.qty + delta));
  _renderCart();
  _syncMontoFromCart();
  _updateMovResumen();
}

function _removeCartItem(i) {
  _cart.splice(i, 1);
  _renderCart();
  _syncMontoFromCart();
  _updateMovResumen();
}

// Panel único del modal: la reparación vinculada (si hay) + el carrito de productos.
// Con productos, la reparación se muestra como una línea más con su propio monto,
// así el cajero ve separado qué es arreglo y qué es venta dentro de la misma venta.
function _renderCart() {
  const wrap = document.getElementById('mov-sale-item-info');
  if (!wrap) return;
  if (!_cart.length && !_selectedRepairItem) { wrap.classList.add('hidden'); wrap.innerHTML = ''; return; }

  // Reparación sola → tarjeta de siempre (flujo diario intacto)
  if (!_cart.length) {
    wrap.innerHTML = _repairCardHtml();
    wrap.classList.remove('hidden');
    return;
  }

  const repairLine = _selectedRepairItem ? _repairCartLineHtml() : '';
  _cartPromos();   // 🏷️ los precios de promo, antes de dibujar
  if (typeof _promosEstilos === 'function') _promosEstilos();
  const avisosPromo = (typeof promosAvisos === 'function' && !editingMovId)
    ? promosAvisos(_cart, typeof PROMOS !== 'undefined' ? PROMOS : []) : [];

  // Cada línea va en dos filas: arriba el nombre a todo el ancho, abajo la
  // cantidad y el subtotal. Antes iba todo en una fila y al nombre le quedaban
  // 124px en un celular, así que un modelo largo se cortaba.
  const lines = _cart.map((it, i) => {
    const isLibre  = it.source === 'libre';
    const isEquipo = it.source === 'equipo';
    const precio = Number(it.precio) || 0;
    const sub = precio * it.qty;
    const regalo = !!it.regalo;
    const sinPrecio = precio <= 0 && !regalo;

    // Renglón chico de la izquierda: qué es y cuánto queda
    let meta;
    if (isLibre) meta = '🏷️ Producto libre';
    else if (isEquipo) meta = '📱 Equipo' + (it.extra ? ' · ' + esc(it.extra) : '');
    else {
      const cls = it.stock <= 0 ? 'sug-stock-zero' : it.stock <= 2 ? 'sug-stock-low' : 'sug-stock-ok';
      meta = `${it.source === 'producto' ? '📦 Accesorio' : '🔧 Repuesto'} · quedan <b class="${cls}">${it.stock}</b>`;
    }
    // Con más de una unidad se aclara la cuenta: "2 × $5.000"
    const detallePrecio = it.qty > 1 ? `${it.qty} × ${fmt(precio)}` : meta;
    // Hacer precio es lo normal llevando varias cosas, pero tiene que verse: si
    // no, un precio tocado sin querer se va en la venta y nadie se entera.
    const lista = Number(it.precioLista) || 0;
    const enPromo = !!it.promo;
    const hecho = !enPromo && lista > 0 && precio > 0 && precio !== lista;

    return `
      <div class="cart-line${sinPrecio ? ' cart-line--sinprecio' : ''}">
        <span class="cart-line-icon">${it.icon || '📦'}</span>
        <div class="cart-line-main">
          <div class="cart-line-top">
            <span class="sale-item-name">${esc(it.nombre)}</span>
            <button class="sale-item-clear" onclick="_removeCartItem(${i})" type="button" title="Quitar">✕</button>
          </div>
          <div class="cart-line-bot">
            <div class="sale-qty-controls">
              <button type="button" class="qty-btn" onclick="_changeCartQty(${i},-1)">−</button>
              <span class="cart-qty-val">${it.qty}</span>
              <button type="button" class="qty-btn" onclick="_changeCartQty(${i},1)">+</button>
            </div>
            ${regalo ? `
              <button type="button" class="cart-line-precio cart-line-regalo" onclick="_toggleRegalo(${i})" title="Tocá para cobrarlo">
                <small>se descuenta del stock</small>
                <b>🎁 Sin cargo</b>
              </button>`
            : sinPrecio ? `
              <div class="cart-precio-edit">
                <input type="number" class="cart-price-input" min="0" inputmode="numeric"
                       value="" placeholder="$ precio c/u" onchange="_setCartPrice(${i}, this.value)">
              </div>`
            : `
              <button type="button" class="cart-line-precio${hecho ? ' cart-line-precio--hecho' : ''}${enPromo ? ' cart-line-precio--promo' : ''}" onclick="_editarPrecioLinea(${i})" title="Tocá para hacer precio">
                <small>${enPromo ? '🏷️ Promo ' + esc(it.promo.nombre) + ' · antes ' + fmt(lista * it.qty) : hecho ? '✏️ precio hecho · antes ' + fmt(lista) : detallePrecio}</small>
                <b>${fmt(sub)} <span class="cart-precio-lapiz">✏️</span></b>
              </button>
              ${enPromo ? `<button type="button" class="cart-precio-volver" onclick="_sacarDePromo(${i})" title="Sacarlo de la promo (va a precio de lista)">↩</button>` : ''}
              ${hecho ? `<button type="button" class="cart-precio-volver" onclick="_volverPrecioLista(${i})" title="Volver al precio de la lista">↩</button>` : ''}`}
            ${!isEquipo && !regalo ? `<button type="button" class="cart-regalo-btn" onclick="_toggleRegalo(${i})" title="Sin cargo: va en $0 y se descuenta del stock">🎁</button>` : ''}
          </div>
          ${sinPrecio ? '<div class="sale-item-warn sale-item-warn--precio">⚠️ Falta el precio — poné el precio o tocá 🎁 si va sin cargo</div>' : ''}
          ${it.stock <= 0 && !isLibre && !isEquipo ? '<div class="sale-item-warn">⚠️ Sin stock — pedido especial</div>' : ''}
          ${isLibre ? `<div class="cart-libre-inputs">
            <input type="number" class="cart-price-input cart-costo-input" min="0" inputmode="numeric"
                   value="${it.costoARS || ''}" placeholder="Costo $ (opcional)" oninput="_setCartCosto(${i}, this.value)">
          </div>` : ''}
        </div>
      </div>`;
  }).join('');

  const avisos = avisosPromo.map(a => `<div class="cart-promo-aviso">${esc(a)}</div>`).join('');
  wrap.innerHTML = `<div class="cart-box">${repairLine}${lines}${avisos}</div>`;
  wrap.classList.remove('hidden');
}

// Tocar el precio de una línea lo vuelve editable, para hacer precio sin tener
// que tocar el total (que después no coincidía con la suma de las líneas).
function _editarPrecioLinea(i) {
  const it = _cart[i];
  if (!it) return;
  const linea = document.querySelectorAll('#mov-sale-item-info .cart-line')[i + (_selectedRepairItem ? 1 : 0)];
  const cont = linea && linea.querySelector('.cart-line-bot');
  if (!cont) return;
  const btn = cont.querySelector('.cart-line-precio');
  if (!btn) return;
  // `oninput` y no `onchange`: el total de abajo sigue al dedo mientras tipea y
  // no hace falta salir del campo para que el precio valga. Al soltarlo recién
  // ahí se re-dibuja la línea con el subtotal nuevo.
  btn.outerHTML = `<div class="cart-precio-edit">
      <span class="cart-precio-lbl">Precio c/u</span>
      <input type="number" class="cart-price-input" min="0" inputmode="numeric"
             value="${Number(it.precio) || ''}"
             oninput="_setCartPrecioVivo(${i}, this.value)"
             onblur="_setCartPrice(${i}, this.value)"
             onkeydown="if (event.key === 'Enter') { event.preventDefault(); this.blur(); }">
    </div>`;
  const input = cont.querySelector('.cart-price-input');
  if (input) { input.focus(); input.select(); }
}

// ¿Hay algo en el carrito sin precio? Bloquea el cobro: si no, se vendía en $0.
function _cartSinPrecio() {
  // Lo marcado 🎁 sin cargo va en $0 a propósito: no cuenta como "falta precio"
  return _cart.some(it => !it.regalo && (Number(it.precio) || 0) <= 0);
}

// 🎁 Sin cargo: el cargador que se regala con el equipo. Antes, en $0 no se
// podía cobrar ("falta el precio") y había que sacarlo del carrito, así que
// no se descontaba del stock. Ahora va en $0, el stock baja igual y su costo
// cuenta en la ganancia de la venta (regalarlo cuesta plata).
function _toggleRegalo(i) {
  const it = _cart[i];
  if (!it || it.source === 'equipo') return;
  if (!it.regalo) {
    it._precioAntes = Number(it.precio) || Number(it.precioLista) || 0;
    it.precio = 0;
    it.regalo = true;
  } else {
    it.regalo = false;
    it.precio = it._precioAntes || Number(it.precioLista) || 0;
  }
  _syncMontoFromCart();
  _renderCart();
  _updateMovResumen();
}

// Línea de la reparación dentro del carrito, con su monto editable aparte.
function _repairCartLineHtml() {
  const { repair, mode } = _selectedRepairItem;
  const equip   = [repair.marca, repair.modelo].filter(Boolean).join(' ');
  const saldo   = Math.max(0, (repair.monto || 0) - (repair.sena || 0));
  const modeLbl = mode === 'sena' ? '📝 Seña' : '✅ Cobro total';
  const modeClr = mode === 'sena' ? 'var(--acc,#C8965A)' : 'var(--grn2,#10b981)';
  return `
    <div class="cart-line cart-line--repair">
      <span class="cart-line-icon">🔧</span>
      <div class="cart-line-text">
        <span class="sale-item-name">N°${esc(String(repair.nOrden || '—'))} — ${esc(repair.nombre || 'Sin cliente')}</span>
        <span class="sale-item-meta">
          <span class="repair-mode-badge" style="background:${modeClr};color:#fff;padding:1px 8px;border-radius:20px;font-size:.72rem;font-weight:700">${modeLbl}</span>
          ${equip ? ' · ' + esc(equip) : ''}${saldo > 0 ? ` · Saldo $${saldo.toLocaleString('es-AR')}` : ''}
        </span>
      </div>
      <button class="sale-item-clear" onclick="_clearRepairItem()" type="button" title="Desvincular">✕</button>
      <div class="cart-libre-inputs">
        <input type="number" class="cart-price-input" min="0" inputmode="numeric"
               value="${Number(_repairAmt) || ''}" placeholder="Monto de la reparación $"
               oninput="_setRepairAmt(this.value)">
      </div>
    </div>`;
}

function _clearSaleItem(clearText = true) {
  _cart = [];
  _selectedSaleItem = null;
  // Si queda una reparación vinculada, su parte vuelve a ser el monto del movimiento
  // (sin carrito el campo monto es la única fuente).
  if (_selectedRepairItem && _repairAmt > 0) {
    const montoEl = document.getElementById('mov-fi-monto');
    if (montoEl) montoEl.value = _repairAmt;
  }
  _repairAmt = 0;
  _renderCart();
  if (clearText) { const d = document.getElementById('mov-fi-desc'); if (d) d.value = ''; }
  _updateMovResumen();
}

// ══════════════════════════════════════════
//  VINCULACIÓN CON REPARACIÓN
// ══════════════════════════════════════════

function _openRepairLinkModal(repair) {
  _pendingRepairLink = repair;
  const saldo = Math.max(0, (repair.monto || 0) - (repair.sena || 0));
  const equip = [repair.marca, repair.modelo].filter(Boolean).join(' ');
  const infoEl = document.getElementById('repair-link-info');
  if (infoEl) {
    infoEl.innerHTML = `
      <div class="rlc-card">
        <div class="rlc-row"><span class="rlc-lbl">N° Orden</span><span class="rlc-val rlc-orden">#${esc(String(repair.nOrden || '—'))}</span></div>
        ${repair.nombre ? `<div class="rlc-row"><span class="rlc-lbl">Cliente</span><span class="rlc-val">${esc(repair.nombre)}</span></div>` : ''}
        ${equip ? `<div class="rlc-row"><span class="rlc-lbl">Equipo</span><span class="rlc-val">${esc(equip)}</span></div>` : ''}
        ${repair.arreglo ? `<div class="rlc-row"><span class="rlc-lbl">Trabajo</span><span class="rlc-val">${esc(repair.arreglo)}</span></div>` : ''}
        ${repair.monto > 0 ? `<div class="rlc-row"><span class="rlc-lbl">Precio total</span><span class="rlc-val">$${(repair.monto).toLocaleString('es-AR')}</span></div>` : ''}
        ${repair.sena > 0 ? `<div class="rlc-row"><span class="rlc-lbl">Seña pagada</span><span class="rlc-val rlc-sena-val">$${(repair.sena).toLocaleString('es-AR')}</span></div>` : ''}
        ${saldo > 0 ? `<div class="rlc-row rlc-row--saldo"><span class="rlc-lbl">Saldo pendiente</span><span class="rlc-val rlc-saldo-val">$${saldo.toLocaleString('es-AR')}</span></div>` : ''}
      </div>`;
  }
  document.getElementById('repair-link-overlay')?.classList.remove('hidden');
  document.getElementById('repair-link-modal')?.classList.remove('hidden');
}

function _cancelRepairLink() {
  _pendingRepairLink = null;
  document.getElementById('repair-link-overlay')?.classList.add('hidden');
  document.getElementById('repair-link-modal')?.classList.add('hidden');
}

function _selectRepairMode(mode) {
  const repair = _pendingRepairLink;
  if (!repair) return;
  _pendingRepairLink = null;
  document.getElementById('repair-link-overlay')?.classList.add('hidden');
  document.getElementById('repair-link-modal')?.classList.add('hidden');

  // El carrito NO se descarta: reparación y productos conviven en la misma venta,
  // cada uno con su monto (ver _renderCart / _repairAmt).
  _selectedRepairItem = { repair, mode };

  const equip   = [repair.marca, repair.modelo].filter(Boolean).join(' ');
  const cliente = repair.nombre || '';
  const saldo   = Math.max(0, (repair.monto || 0) - (repair.sena || 0));
  const partes  = [`N°${repair.nOrden || ''}`];
  if (cliente) partes.push(cliente);
  if (equip)   partes.push(equip);

  const descEl  = document.getElementById('mov-fi-desc');
  const montoEl = document.getElementById('mov-fi-monto');

  if (mode === 'sena') {
    selectCat('Seña');
    _repairDescAuto = `Seña ${partes.join(' — ')}`;
    _repairAmt = 0;   // la seña la tipea el cajero
  } else {
    selectCat('Reparación');
    _repairDescAuto = `Reparación ${partes.join(' — ')}`;
    // Pre-llenar con el saldo pendiente (o total si no hay seña)
    _repairAmt = saldo > 0 ? saldo : (Number(repair.monto) || 0);
  }
  // El buscador queda VACÍO y listo para lo que se lleve además (vidrio,
  // funda…). Antes se llenaba con "Reparación N°… — cliente — equipo": al
  // escribir "vidrio" quedaba pegado a ese texto y no encontraba nada, así que
  // no se podía sumar un accesorio al retiro. La descripción del movimiento no
  // se pierde: _descripcionVenta usa _repairDescAuto cuando el campo está vacío.
  if (descEl) {
    descEl.value = '';
    descEl.placeholder = '➕ ¿Se lleva algo más? Buscá vidrio, funda, cargador…';
  }
  // Sin carrito, el monto del movimiento es todo de la reparación (flujo de siempre).
  // Con carrito, el total lo arma _syncMontoFromCart (reparación + productos).
  if (!_cart.length) {
    if (montoEl && _repairAmt > 0) montoEl.value = _repairAmt;
    if (mode !== 'sena') _repairAmt = 0;   // se recupera del campo monto en _addToCart
  } else {
    _syncMontoFromCart();
  }

  _renderCart();
  _updateMovResumen();
}

// Tarjeta de la reparación cuando es lo único del movimiento (sin productos).
function _repairCardHtml() {
  const { repair, mode } = _selectedRepairItem;
  const saldo   = Math.max(0, (repair.monto || 0) - (repair.sena || 0));
  const equip   = [repair.marca, repair.modelo].filter(Boolean).join(' ');
  const modeLbl = mode === 'sena' ? '📝 Seña' : '✅ Cobro total';
  const modeClr = mode === 'sena' ? 'var(--acc,#C8965A)' : 'var(--grn2,#10b981)';

  return `
    <div class="sale-item-card">
      <div class="sale-item-row">
        <span class="sale-item-icon">🔧</span>
        <div class="sale-item-text">
          <span class="sale-item-name">N°${esc(String(repair.nOrden || '—'))} — ${esc(repair.nombre || 'Sin cliente')}</span>
          <span class="sale-item-meta">${esc(equip)}${repair.arreglo ? ' · ' + esc(repair.arreglo) : ''}</span>
        </div>
        <button class="sale-item-clear" onclick="_clearRepairItem()" type="button" title="Desvincular">✕</button>
      </div>
      <div class="repair-mode-row">
        <span class="repair-mode-badge" style="background:${modeClr};color:#fff;padding:2px 10px;border-radius:20px;font-size:.75rem;font-weight:700">${modeLbl}</span>
        ${saldo > 0 ? `<span class="repair-saldo-lbl" style="font-size:.8rem;color:var(--t2,#666);margin-left:8px">Saldo: <b>$${saldo.toLocaleString('es-AR')}</b></span>` : ''}
      </div>
    </div>
  `;
}

function _clearRepairItem(clearText = true) {
  _selectedRepairItem = null;
  _repairAmt = 0;
  const descEl = document.getElementById('mov-fi-desc');
  // Si en el campo quedó el texto autocompletado de la reparación, se va con ella.
  if (clearText || (descEl && descEl.value === _repairDescAuto)) {
    if (descEl) descEl.value = '';
  }
  _repairDescAuto = '';
  if (descEl) descEl.placeholder = 'Buscá producto / repuesto o escribí qué fue *';
  _renderCart();            // el carrito sobrevive: se re-dibuja sin la línea de reparación
  _syncMontoFromCart();
  _updateMovResumen();
}

// ── Doble toque = doble cobro ───────────────────────────────
// En el mostrador se apura y la pantalla tarda: el botón de cobrar se toca
// dos veces. Antes eso guardaba DOS movimientos — la venta entraba dos veces
// en la caja del día y el stock se descontaba dos veces — porque no había
// nada que frenara la segunda pasada mientras la primera esperaba a Firebase.
//
// La traba es la bandera, no el botón: deshabilitarlo es solo para que se
// vea. El `finally` la suelta aunque la guardada falle, para poder reintentar.
let _guardandoMov = false;

async function saveMov() {
  if (_guardandoMov) return;
  _guardandoMov = true;
  const _btnMov = document.getElementById('mov-save-btn');
  const _txtMov = _btnMov ? _btnMov.textContent : '';
  if (_btnMov) { _btnMov.disabled = true; _btnMov.textContent = '⏳ Guardando…'; }
  try {
    return await _saveMovInterno();
  } finally {
    _guardandoMov = false;
    if (_btnMov) { _btnMov.disabled = false; _btnMov.textContent = _txtMov; }
  }
}

async function _saveMovInterno() {
  if (typeof tpFrenar === 'function' && tpFrenar('caja', 'usar la caja')) return;
  if (!document.getElementById('mov-btn-ingreso')?.classList.contains('tipo-active') &&
      typeof tpFrenar === 'function' && tpFrenar('gastos', 'cargar gastos')) return;
  // 🧑‍💼 Quién vendió (en la cuenta compartida hay que tocarlo). Los cobros de
  // reparación no lo piden: no son una venta.
  if (!_selectedRepairItem && typeof cvFalta === 'function' && cvFalta('mov')) return;
  const montoInput = document.getElementById('mov-fi-monto');
  const descInput  = document.getElementById('mov-fi-desc');
  const catWrap    = document.querySelector('#mov-categorias')?.closest('.fg');
  const metWrap    = document.querySelector('.metodos-group')?.closest('.fg');

  // 🎁 Todo sin cargo (ej. el cargador que se regala con un equipo vendido por
  // otro lado): el total da $0 y antes no se dejaba guardar ("Completá:
  // monto"), así que el stock no se descontaba. Ahora se guarda en $0.
  const soloRegalos = Array.isArray(_cart) && _cart.length > 0 && _cart.every(it => it.regalo)
    && !(typeof _selectedRepairItem !== 'undefined' && _selectedRepairItem);
  let monto        = parseFloat(montoInput?.value);
  if (soloRegalos && !(monto > 0)) monto = 0;
  // Con carrito, la descripción se arma del resumen de productos (+ la reparación
  // si la venta lleva las dos cosas); sino, texto libre.
  const descripcion = _descripcionVenta();
  const categoria  = document.getElementById('mov-hidden-cat')?.value || '';
  // Sin cargo no hay con qué pagar: si no se eligió, va como efectivo ($0)
  let metodoPago   = document.getElementById('mov-hidden-metodo')?.value || '';
  if (soloRegalos && monto === 0 && !metodoPago) metodoPago = 'Efectivo';

  const metodo2  = document.getElementById('mov-hidden-metodo2')?.value || '';
  const splitAmt = _splitActive ? (parseFloat(document.getElementById('mov-split-amt')?.value) || 0) : 0;

  const montoOk = monto > 0 || (soloRegalos && monto === 0);
  // La descripción se puede deducir: con categoría elegida, escribir "Venta
  // producto" a mano era un paso al pedo en cada venta.
  const descOk  = descripcion.length > 0 || categoria.length > 0;
  const catOk   = categoria.length > 0;
  const metOk   = metodoPago.length > 0;
  const splitOk = !_splitActive || (metodo2.length > 0 && splitAmt > 0 && splitAmt <= monto);

  _markError(montoInput?.closest('.mov-monto-area'), !montoOk);
  _markError(descInput?.closest('.fg'), !descOk);
  _markError(catWrap, !catOk);
  _markError(metWrap, !metOk);

  if (!montoOk || !descOk || !catOk || !metOk) {
    const faltantes = [
      !montoOk && 'monto',
      !descOk  && 'descripción',
      !catOk   && 'categoría',
      !metOk   && 'método de pago',
    ].filter(Boolean).join(', ');
    toast('Completá: ' + faltantes, 'error');
    return;
  }
  if (!splitOk) {
    toast('El monto del 2do método debe ser > $0 y < total', 'error');
    return;
  }
  // 👤 Un equipo en el carrito: ¿a quién se lo vende? (venta-control.js)
  if (!editingMovId && Array.isArray(_cart) && _cart.some(it => it && it.source === 'equipo')
      && typeof vcFaltaComprador === 'function' && vcFaltaComprador({ nombre: 'mov-cliente-nombre', tel: 'mov-cliente-tel' }, () => saveMov())) return;
  // Evitar split entre dos métodos iguales (rompe el cálculo de efectivo)
  if (_splitActive && metodo2 && metodo2 === metodoPago) {
    toast('El 2do método no puede ser igual al primero', 'error');
    return;
  }
  // Un producto sin precio entraba al carrito en $0 y se podía cobrar así: el
  // total no lo incluía y se vendía regalado sin que nadie se diera cuenta.
  if (_cart.length && !editingMovId && _cartSinPrecio()) {
    const sinP = _cart.filter(it => (Number(it.precio) || 0) <= 0).map(it => it.nombre);
    toast(`Falta el precio de: ${sinP.join(', ')}`, 'error');
    return;
  }
  // Venta mixta (reparación + productos): la parte de la reparación tiene que ser
  // un monto válido dentro del total, sino la seña/cobro quedaría en cero.
  if (_selectedRepairItem && _cart.length && !editingMovId) {
    const rAmt = _repairAmtActual();
    if (!(rAmt > 0)) {
      toast('Ingresá el monto de la reparación', 'error');
      return;
    }
    if (rAmt > monto) {
      toast('La reparación no puede superar el total cobrado', 'error');
      return;
    }
  }
  // 📱 "Venta equipo" cargada a mano en el ➕: el equipo no se descontaba del
  // stock (así se escapaban, ver el 🔎 cruce de ventas). Las ventas de
  // equipos van por 🧾 Venta de equipo, que lo descuenta y saca el comprobante.
  if (!editingMovId && categoria === 'Venta equipo'
      && document.getElementById('mov-btn-ingreso')?.classList.contains('tipo-active')
      && !(Array.isArray(_cart) && _cart.some(it => it && it.source === 'equipo'))) {
    if (!confirm('📱 Las ventas de equipos van por "🧾 Venta de equipo": así se descuenta del stock y sale el comprobante.\n\n¿Pasar a 🧾 Venta de equipo con este precio?')) return;
    const precio = monto, texto = String(descripcion || '').replace(/^venta( de)? equipo\s*[:·-]?\s*/i, '').trim();
    closeMovForm();
    openVentaEqModal();
    const pr = document.getElementById('ve-precio'); if (pr && precio > 0) pr.value = String(Math.round(precio));
    const mo = document.getElementById('ve-modelo'); if (mo && texto && texto !== categoria) mo.value = texto;
    if (typeof vcSugerir === 'function') vcSugerir();
    return;
  }

  const tipo = document.getElementById('mov-btn-ingreso').classList.contains('tipo-active') ? 'ingreso' : 'egreso';
  // Sin texto propio, el movimiento se llama como su categoría
  const descFinal = descripcion || categoria;

  const data = { tipo, categoria, descripcion: descFinal, monto, metodoPago, fecha: currentDate };
  // Gasto con foto del ticket: la foto va aparte y acá queda su id + lo leído
  if (tipo === 'egreso' && typeof tkCamposParaGuardar === 'function') {
    Object.assign(data, await tkCamposParaGuardar(tipo));
  }
  if (_splitActive && metodo2 && splitAmt > 0) {
    data.metodoPago2 = metodo2;
    data.monto2 = splitAmt;
  }
  // 💳 Varias formas de pago, o con dólares (pagos-varios.js): manda la lista.
  // La de arriba se lleva lo que falta; los dólares se guardan en u$.
  if (typeof pvEs === 'function' && pvEs('mov-pagos-extra') && pvHayVarias()) {
    const r = pvPagos(monto, metodoPago);
    if (r.error) { toast(r.error, 'error'); return; }
    pvAplicar(data, r.pagos);
  }
  // ── Pago en Dólares: guardar los u$ recibidos, el vuelto en pesos y el dólar del día ──
  if (metodoPago === 'Dólares') {
    const usd    = parseFloat(document.getElementById('mov-fi-usd')?.value) || 0;
    const vuelto = parseFloat(document.getElementById('mov-fi-vuelto-pesos')?.value) || 0;
    data.montoUSD = usd;
    data.vueltoPesos = vuelto;
    data.dolarSnapshot = _dolarActual();
  }
  // ── Cliente opcional (solo ventas): se guarda en el movimiento y alimenta el CRM ──
  if (tipo === 'ingreso') {
    const cliTel = document.getElementById('mov-cliente-tel')?.value.trim() || '';
    const cliNom = document.getElementById('mov-cliente-nombre')?.value.trim() || '';
    if (cliTel) data.clienteTel = cliTel;
    if (cliNom) data.clienteNombre = cliNom;
  }
  // BUG-FIX: si hubo cierres parciales, el último vendedor es quien sigue de cajero.
  // Sino: localStorage (actualizado en arqueo/turno) > ARQUEO.vendedor como fallback.
  let vendedorActivo = '';
  if (CIERRES_PARCIALES && CIERRES_PARCIALES.length > 0) {
    vendedorActivo = CIERRES_PARCIALES[CIERRES_PARCIALES.length - 1].vendedor || '';
  }
  if (!vendedorActivo) vendedorActivo = localStorage.getItem('cajaVendedor') || ARQUEO?.vendedor || '';
  // Al EDITAR no se toca: antes, corregir un precio a la noche pasaba la
  // venta al que estaba en la caja en ese momento (y le cambiaba las
  // ventas y la comisión a cada uno). Alan, 20/12.
  if (vendedorActivo && !editingMovId) data.vendedor = vendedorActivo;
  // 🧑‍💼 Quién vendió y 🌐 dónde (las online llevan comisión)
  if (tipo === 'ingreso' && !editingMovId && typeof cvAplicar === 'function') cvAplicar(data, 'mov');

  // ── Carrito de productos (solo en INGRESO y al CREAR, no editar) ──
  let stockUpdates = [];      // un descuento de stock por cada ítem del carrito
  let equiposVendidos = [];   // equipos del stock a marcar como vendidos
  let repairUpdate = null;
  let _entregaAvisar = false;   // el cliente pidió el WhatsApp de entrega
  // Parte del cobro que va a la reparación. Sin carrito es el monto entero.
  let repAmt = 0;

  if (_cart.length && tipo === 'ingreso' && !editingMovId) {
    let costoTotal = 0;
    const items = [];
    let nSinCosto = 0, ventaSinCosto = 0;   // artículos sin costo (ver abajo)
    for (const it of _cart) {
      const esLibre  = it.source === 'libre' || (it.source !== 'equipo' && !it.id);
      const esEquipo = it.source === 'equipo';
      let qty = esEquipo ? 1 : Math.max(1, it.qty);
      // LOW-13: cap qty al stock disponible (solo productos del inventario con stock > 0)
      if (!esLibre && !esEquipo && it.stock > 0 && qty > it.stock) {
        toast(`"${it.nombre}": cantidad ajustada al stock (${it.stock} u.)`, 'error');
        qty = it.stock;
      }
      const costoARSUnit = Number(it.costoARS) || 0;
      // El costo del REPUESTO no se resta acá: ese ya se cargó como gasto el
      // día que se compró ("Compra repuesto"), así que restarlo otra vez al
      // venderlo sería contarlo dos veces en la caja del día. El accesorio sí
      // lo resta: su costo no pasó por la caja.
      // (Distinto del repuesto USADO en una reparación, que se cuenta contra
      // la ganancia de esa orden — ver confirmarCobro en repairs.js.)
      if (it.source !== 'repuesto') costoTotal += costoARSUnit * qty;
      // Un accesorio (o equipo) del stock SIN costo cargado: antes su precio
      // entero contaba como ganancia (Alan, 07/12). Ahora no suma a la
      // ganancia y la venta queda marcada para cargarle el costo; al cargarlo
      // se corrige (invPatchVentaCosto en inventario.js).
      const sinCostoIt = (it.source === 'producto' || esEquipo) && !!it.id && !(costoARSUnit > 0);
      if (sinCostoIt) { nSinCosto++; ventaSinCosto += (Number(it.precio) || 0) * qty; }
      items.push({
        ...(sinCostoIt ? { sinCosto: true } : {}),
        id: it.id || null, source: it.source, nombre: it.nombre, qty,
        precioUnit: Number(it.precio) || 0,
        costoUSDUnit: it.costoUSD || 0,
        costoARSUnit,
        ...(it.regalo ? { regalo: true } : {}),   // 🎁 sin cargo (comprobante y registro)
        // 🏷️ con qué promo salió y cuánto valía (para el ticket y para saber
        // después cuánto se fue en promos)
        ...(it.promo ? { promo: it.promo.nombre, precioListaUnit: Number(it.precioLista) || 0 } : {}),
      });
      if (esEquipo) {
        // Equipo del stock → se marca como vendido (no descuenta cantidad)
        equiposVendidos.push(it.id);
      } else if (esLibre) {
        // Un artículo suelto NO se da de alta en el inventario: se vende y
        // listo. Queda en `items` del movimiento (y en el comprobante), que es
        // lo que hace falta para la venta y para la ganancia. Dar de alta algo
        // que no tenés en el local llenaba el inventario de productos en cero
        // que despues aparecian en el buscador.
      } else {
        const collection = it.source === 'producto' ? 'productos' : 'repuestos';
        const stockField = it.source === 'producto' ? 'stock' : 'cantidad';
        // CRIT-03: increment atómico para evitar race conditions
        stockUpdates.push({ collection, id: it.id, stockField, qty, nombre: it.nombre, regalo: !!it.regalo });
      }
    }
    data.items         = items;
    data.itemNombre    = _cartSummary();   // backward-compat (búsqueda/notificaciones)
    data.costoARSTotal = costoTotal;
    // Venta mixta (reparación + productos en el mismo cobro): se separan los montos.
    // La ganancia se calcula SOLO sobre los productos, igual que en un cobro de
    // reparación suelto (que no registra ganancia).
    repAmt = _selectedRepairItem ? Math.min(_repairAmtActual(), Number(monto) || 0) : 0;
    if (repAmt > 0) {
      data.montoReparacion = repAmt;
      data.montoProductos  = (Number(monto) || 0) - repAmt;
    }
    // Acá la ganancia es la de los productos; la de la reparación se suma
    // abajo, en el cobro (antes no se sumaba y en el tablero contaba $0).
    data.gananciaARS   = (Number(monto) || 0) - repAmt - costoTotal - ventaSinCosto;
    if (nSinCosto) { data.itemsSinCosto = nSinCosto; if (!data.sinCosto) { data.sinCosto = true; data.sinCostoPorItems = true; } }
    // Compat: si es un solo producto, mantené los campos viejos (reportes/borrado legacy)
    if (items.length === 1) {
      data.itemId       = items[0].id;
      data.itemSource   = items[0].source;
      data.itemQty      = items[0].qty;
      data.costoUSDUnit = items[0].costoUSDUnit;
      data.costoARSUnit = items[0].costoARSUnit;
    }
  }

  if (_selectedRepairItem && tipo === 'ingreso' && !editingMovId) {
    const { repair, mode } = _selectedRepairItem;
    data.repairId    = repair.id;
    data.repairNOrden = repair.nOrden || null;
    data.repairMode  = mode;
    // Sin carrito el movimiento es solo la reparación → le corresponde todo el monto.
    if (!_cart.length) repAmt = Number(monto) || 0;

    if (mode === 'sena') {
      data.esSena = true;
      repairUpdate = {
        id: repair.id,
        // CRIT-07: increment atómico para evitar pérdida de seña en escrituras simultáneas
        sena: firebase.firestore.FieldValue.increment(repAmt),
      };
    } else {
      // Validar que la parte de la reparación cubra el saldo pendiente
      const saldoPendiente = Math.max(0, (Number(repair.monto) || 0) - (Number(repair.sena) || 0));
      if (saldoPendiente > 0 && repAmt < saldoPendiente) {
        const ok = confirm(`⚠️ El cobro de la reparación ($${repAmt.toLocaleString('es-AR')}) es menor que el saldo pendiente ($${saldoPendiente.toLocaleString('es-AR')}).\n\n¿Marcar como cobro total de todas formas? (Si decís NO, registrá como seña)`);
        if (!ok) return;
      }
      data.esCobro = true;
      // La ganancia de la reparación (la orden entera, como en el cobro desde
      // la ficha). Antes un cobro desde la caja no la guardaba: en el tablero
      // la reparación contaba $0. Si el costo se carga después, se corrige
      // (repActualizarCobro en utils.js).
      // Entró sin precio y el precio se puso recién acá, al cobrar: se copia
      // a la orden. Antes quedaba en $0 y las estadísticas de reparaciones la
      // contaban como si no se hubiera cobrado nada (ver repPrecioDesdeCobro).
      const precioCobro = (typeof repPrecioDesdeCobro === 'function') ? repPrecioDesdeCobro(repair, repAmt) : 0;
      if (typeof repCostoEfectivo === 'function') {
        const cRep = repCostoEfectivo(repair);
        const precioOrden = Number(repair.monto) || precioCobro || repAmt;
        data.costoReparacionARS = cRep;
        data.gananciaARS   = (typeof data.gananciaARS === 'number' ? data.gananciaARS : 0) + (precioOrden - cRep);
        data.costoARSTotal = (Number(data.costoARSTotal) || 0) + cRep;
        if (!(cRep > 0)) data.sinCosto = true;
      }
      const upd = {
        cobrado: true,
        metodoCobro: metodoPago,
        fechaCobro: new Date().toISOString(),
      };
      if (precioCobro > 0) { upd.monto = precioCobro; upd.montoDesdeCobro = true; }
      // ¿El cliente se lleva el equipo? → marcar ENTREGADO.
      // Se pregunta ANTES de escribir nada, con el modal de tp-fases.js: así
      // "volver" de verdad cancela el cobro. Con el confirm() viejo, apretar
      // Cancelar igual cobraba y solo se salteaba la entrega.
      if (repair.estado !== 'entregado') {
        // En el cartel de vincular ya se contestó "SÍ — el cliente lo retira":
        // si además se cobra todo el saldo, volver a preguntar "¿se lleva el
        // equipo?" era el mismo sí dos veces. Si queda debiendo, el cartel de
        // entrega sí aparece, porque ahí se ve cuánto queda.
        const yaDijoQueSeLoLleva = _selectedRepairItem?.mode === 'cobro' && repAmt >= saldoPendiente
          && typeof tpEntregaPatch === 'function';
        const res = yaDijoQueSeLoLleva
          ? { entregado: true, avisar: false }
          : (typeof tpEntregaModal === 'function')
          ? await tpEntregaModal(repair, { contexto: 'cobro', cobra: repAmt })
          : { entregado: false, avisar: false };
        if (!res) return;                       // volvió atrás: no se cobra nada
        if (res.entregado) {
          Object.assign(upd, tpEntregaPatch(repair));
          _entregaAvisar = res.avisar;
        }
      }
      repairUpdate = { id: repair.id, ...upd };
    }
  }

  try {
    if (editingMovId) {
      // Al editar no se rearma el carrito (el stock ya se descontó al crear), pero si
      // cambió el monto hay que recalcular la ganancia sobre el costo ya guardado;
      // sino el dashboard / resumen diario siguen mostrando la ganancia vieja.
      const prevMov = (typeof MOVIMIENTOS !== 'undefined' ? MOVIMIENTOS : []).find(x => x.id === editingMovId);
      if (prevMov && prevMov.costoARSTotal != null) {
        data.costoARSTotal = Number(prevMov.costoARSTotal) || 0;
        data.gananciaARS   = (Number(monto) || 0) - data.costoARSTotal;
      }
      // 💳 Venta con 3 o más formas de pago (pagos-varios.js): este formulario
      // maneja como mucho dos. Si no se tocó el monto ni la forma de pago, la
      // lista queda como estaba; si se cambió, vale lo nuevo y la lista se saca
      // (si no, los totales seguirían sumando las formas viejas).
      // (Ahora las formas viejas se cargan en el formulario, así que lo que
      // se guarda es lo que está en pantalla.) Lo que el movimiento tenía y
      // ya no va se BORRA del documento: si quedara, los totales seguirían
      // sumando las formas viejas.
      if (prevMov) {
        const borrar = () => firebase.firestore.FieldValue.delete();
        if (prevMov.pagos && !data.pagos) data.pagos = borrar();
        if (prevMov.metodoPago2 && !data.metodoPago2) { data.metodoPago2 = borrar(); data.monto2 = borrar(); }
        if (prevMov.montoUSD && data.metodoPago !== 'Dólares') { data.montoUSD = borrar(); data.vueltoPesos = borrar(); }
      }
      // 📱 La venta de un equipo: el equipo también se corrige (precio cobrado,
      // forma de pago, comprador), y la ganancia se corre lo mismo que el
      // precio. Antes el equipo y su comprobante quedaban con lo viejo.
      const eqSync = (typeof vcEdicionEquipo === 'function') ? vcEdicionEquipo(prevMov, data) : null;
      if (eqSync) Object.assign(data, eqSync.movUpd);
      // 💳 recalcular la comisión (pudo cambiar el monto o el método)
      if (data.tipo === 'ingreso') { data.comisionTarjeta = 0; data.netoTarjeta = 0; }
      if (typeof tarjetaAplicar === 'function') tarjetaAplicar(data);
      await db.collection('caja_movimientos').doc(editingMovId).update(data);
      let eqOk = false;
      if (eqSync && Object.keys(eqSync.stockUpd).length) {
        try { await db.collection('stock').doc(eqSync.id).update(eqSync.stockUpd); eqOk = true; }
        catch (e) { console.warn('venta editada → equipo:', e && e.code); toast('El movimiento se guardó, pero no pude corregir el equipo en el stock', 'error'); }
      }
      toast(eqOk ? 'Movimiento actualizado · y el equipo vendido también' : 'Movimiento actualizado', 'success');
    } else {
      if (typeof tarjetaAplicar === 'function') tarjetaAplicar(data);   // 💳 lo que se queda Getnet
      const movRef = await db.collection('caja_movimientos').add({
        ...data,
        createdAt: new Date().toISOString(),
        _sourceDevice: (typeof getDeviceId === 'function') ? getDeviceId() : null,
        ...(typeof tpFirma === 'function' ? tpFirma() : {}),   // quién lo cargó
      });

      let toastMsg = 'Movimiento registrado';

      // 📨 Aviso Telegram del movimiento (fire-and-forget)
      if (typeof tgNotify === 'function') {
        const esIng = tipo === 'ingreso';
        let met = metodoPago;
        if (metodoPago === 'Dólares') {
          met = `Dólares u$${(Number(data.montoUSD) || 0).toLocaleString('es-AR')}`
              + (Number(data.vueltoPesos) > 0 ? ` (vuelto ${tgMonto(data.vueltoPesos)})` : '');
        } else if (Array.isArray(data.pagos) && typeof pvTexto === 'function') {
          met = pvTexto(data.pagos);
        } else if (data.metodoPago2) {
          met = `${metodoPago} ${tgMonto(monto - (data.monto2 || 0))} + ${data.metodoPago2} ${tgMonto(data.monto2)}`;
        }
        const esRetiro = !esIng && data.categoria === RETIRO_CAT;
        const lineas = [
          esRetiro
            ? `🏧 <b>Retiro dueño ${tgMonto(monto)}</b> · ${esc(met)} (sale de caja, no cuenta como gasto)`
            : `${esIng ? '💰' : '💸'} <b>${esIng ? 'Ingreso' : 'Egreso'} ${tgMonto(monto)}</b> · ${esc(met)}`,
          `${!esRetiro && data.categoria ? esc(data.categoria) + ' · ' : ''}${esc(descripcion)}`,
        ];
        if (Array.isArray(data.items) && data.items.length > 1) {
          lineas.push(data.items.map(it => `· ${esc(it.nombre)} x${it.qty}`).join('\n'));
        }
        if (data.repairNOrden) {
          const detRep = data.montoReparacion
            ? ` — ${tgMonto(data.montoReparacion)} (+ productos ${tgMonto(data.montoProductos)})`
            : '';
          lineas.push(`🔧 Reparación #${data.repairNOrden} ${data.esSena ? '(seña)' : (repairUpdate?.estado === 'entregado' ? '(cobro · entregado 📦)' : '(cobro)')}${detRep}`);
        }
        lineas.push(`👤 ${esc(data.vendedor || '—')} · 🕐 ${tgHora()}`);
        tgNotify(lineas.join('\n'));
      }

      // Marcar los equipos del stock como vendidos
      if (equiposVendidos.length) {
        let vendidos = 0;
        for (const eqId of equiposVendidos) {
          try {
            // `fecha_venta`, como todas las demás ventas. Hasta el 28/12 acá decía
            // `fechaVenta`: lo vendido por el carrito quedaba SIN fecha para el
            // registro de vendidos, las estadísticas y el informe (Alan, 24/12:
            // "hay equipos que vendí hoy y no figuran acá").
            const itEq = (data.items || []).find(x => x.id === eqId) || {}, ahoraEq = new Date().toISOString();
            await db.collection('stock').doc(eqId).update({
              vendido: true,
              fecha_venta: ahoraEq,
              forma_pago: data.metodoPago || '',
              vendedor: data.vendedor || null,
              ventaMovId: movRef.id,
              ...(data.clienteNombre ? { clienteNombre: data.clienteNombre } : {}),
              ...(data.clienteTel ? { clienteTel: data.clienteTel } : {}),
              // lo que se cobró, que puede no ser el precio de lista
              ...(Number(itEq.precioUnit) > 0 ? { ventaComprobante: {
                precio: Number(itEq.precioUnit), forma_pago: data.metodoPago || '', vendedor: data.vendedor || '', fecha_venta: ahoraEq,
                clienteNombre: data.clienteNombre || '', clienteTel: data.clienteTel || '',
              } } : {}),
            });
            vendidos++;
            if (typeof movStock === 'function') movStock({ tipo: 'equipo', id: eqId, nombre: ((data.items || []).find(x => x.id === eqId) || {}).nombre, cant: -1, motivo: 'venta', movId: movRef.id, detalle: data.metodoPago || '' });
          } catch (eqErr) {
            console.error('Marcar equipo vendido:', eqErr);
            toast('Movimiento guardado, pero falló marcar un equipo como vendido', 'error');
          }
        }
        if (vendidos) toastMsg += ` · ${vendidos} equipo${vendidos > 1 ? 's' : ''} vendido${vendidos > 1 ? 's' : ''} 📱`;
      }

      // Alimentar el CRM con el cliente de la venta (fire-and-forget, no bloquea la caja)
      if (data.clienteTel && typeof upsertCliente === 'function') {
        upsertCliente({ tlf: data.clienteTel, nombre: data.clienteNombre || '' })
          .catch(e => console.error('upsertCliente desde venta:', e));
      }

      // Actualizar reparación vinculada
      if (repairUpdate) {
        try {
          const { id: repId, ...repFields } = repairUpdate;
          await db.collection('repairs').doc(repId).update(repFields);
          // Seguimiento público (QR): cobrar desde la caja puede marcar el
          // equipo como ENTREGADO, y el cliente tiene que verlo al escanear.
          if (typeof upsertSeguimientoPublico === 'function' && _selectedRepairItem && _selectedRepairItem.repair) {
            upsertSeguimientoPublico({ ..._selectedRepairItem.repair, ...repFields, id: repId });
          }
          // Aviso a los demás dispositivos si el cobro cambió el estado
          if (repFields.estado && typeof pushCambioEquipo === 'function' && _selectedRepairItem && _selectedRepairItem.repair) {
            pushCambioEquipo({ ..._selectedRepairItem.repair, id: repId }, repFields.fase, repFields.estado);
          }
          // La entrega hecha desde la caja tiene que aparecer en la campanita
          // igual que la hecha desde Reparaciones. Antes no quedaba registrada.
          if (repFields.estado === 'entregado' && _selectedRepairItem?.repair) {
            const rr = _selectedRepairItem.repair;
            _logActividadCaja({
              tipo: 'estado',
              desc: `${rr.marca || ''} ${rr.modelo || ''} N°${rr.nOrden} → Entregado`,
              repairId: repId, tecnico: rr.tecnico || null,
              extra: { estadoAnterior: rr.estado, estadoNuevo: 'entregado', nOrden: rr.nOrden },
            });
            // WhatsApp de gracias + garantía, si lo pidió en el modal
            if (_entregaAvisar && typeof tpWaAbrir === 'function') {
              tpWaAbrir({ ...rr, ...repFields, id: repId });
            }
            // ⭐ Es el momento de pedir la reseña (resenas.js)
            if (typeof resOfrecer === 'function') resOfrecer({ ...rr, ...repFields, id: repId });
          }
          toastMsg = `Movimiento registrado · Reparación ${
            repFields.estado === 'entregado' ? 'cobrada y entregada 📦'
            : repairUpdate.cobrado ? 'cobrada ✅' : 'seña actualizada ✅'}`;
        } catch (repErr) {
          console.error('Repair update error:', repErr);
          toast('Movimiento guardado, pero falló la actualización de la reparación', 'error');
        }
      }

      // CRIT-03/04: stock se descuenta siempre (independiente de repairUpdate) con increment atómico
      if (stockUpdates.length) {
        let totalU = 0;
        for (const su of stockUpdates) {
          try {
            // 📜 se anota ANTES: la cantidad "antes" sale del listener, que
            // todavía no trajo el descuento
            if (typeof movStock === 'function') movStock({ tipo: su.collection === 'productos' ? 'accesorio' : 'repuesto', id: su.id, nombre: su.nombre,
              cant: -su.qty, motivo: data.repairId ? 'reparacion' : 'venta', movId: movRef.id, repairId: data.repairId || null,
              detalle: (su.regalo ? '🎁 sin cargo · ' : '') + (data.repairNOrden ? 'reparación #' + data.repairNOrden : (data.metodoPago || '')) });
            await db.collection(su.collection).doc(su.id).update({
              [su.stockField]: firebase.firestore.FieldValue.increment(-su.qty)
            });
            totalU += su.qty;
          } catch (stockErr) {
            console.error('Stock decrement error:', stockErr);
            toast('Movimiento guardado, pero falló el descuento de stock de un ítem', 'error');
          }
        }
        if (totalU) toastMsg += ` · stock −${totalU} u.`;
      }

      toast(toastMsg + (toastMsg === 'Movimiento registrado' ? '' : ''), 'success');
      // Venta → cobro digital: "¿Factura?" (factura-venta.js); efectivo:
      // "¿Comprobante?" (imprimir / WhatsApp / no, comprobante-venta.js).
      if (data.tipo === 'ingreso') {
        const movIns = { ...data, id: movRef.id, createdAt: new Date().toISOString() };
        // 📱 Un equipo en el carrito: ¿A5 o ticket? (si no lleva factura, que
        // tiene su propio cartel). Antes solo ofrecía el ticket.
        const eqIt = Array.isArray(data.items) ? data.items.find(it => it && it.source === 'equipo' && it.id) : null;
        const facturable = typeof ventaFacturable === 'function' && ventaFacturable(movIns);
        if (eqIt && !facturable && typeof ofrecerComprobanteEquipo === 'function') {
          const eq = (CAJA_STOCK || []).find(x => x.id === eqIt.id) || {};
          ofrecerComprobanteEquipo({ stockId: eqIt.id, movId: movRef.id, mov: movIns, datos: {
            ...eq, vendido: true, fecha_venta: movIns.createdAt, precio: Number(eqIt.precioUnit) || eq.precio || 0,
            forma_pago: data.metodoPago || '', vendedor: data.vendedor || '',
            clienteNombre: data.clienteNombre || '', clienteTel: data.clienteTel || '',
          } });
        }
        else if (typeof ofrecerDespuesDeCobrar === 'function') ofrecerDespuesDeCobrar(movRef.id, movIns);
        else if (typeof ofrecerComprobanteVenta === 'function') ofrecerComprobanteVenta(movRef.id, movIns);
      }
    }
    _clearSaleItem(false);
    _clearRepairItem(false);
    closeMovForm();
  } catch (e) {
    console.error('saveMov:', e);
    toast(e?.code === 'resource-exhausted'
      ? '⚠️ Cupo diario de Firebase agotado — se renueva a las 4 AM (hora AR). El movimiento NO se guardó.'
      : 'Error al guardar', 'error');
  }
}

function deleteMov() {
  if (!editingMovId) return;
  const id = editingMovId;
  // Empleado con permiso de borrar (👥 Empleados → 🔐): confirma y listo, sin
  // PIN de dueño. Sin permiso, se le dice por qué. El dueño, con su PIN.
  if (typeof tpEsEmpleado === 'function' && tpEsEmpleado() && typeof tpFrenar === 'function' && tpFrenar('borrar', 'borrar movimientos')) return;
  // Una venta con factura real (con CAE) no se borra así nomás: la venta
  // desaparecería de la app pero la factura seguiría existiendo en ARCA y
  // contando para el monotributo. Primero se anula con nota de crédito.
  const movFact = (typeof MOVIMIENTOS !== 'undefined' ? MOVIMIENTOS : []).find(m => m.id === id);
  if (typeof ventaConFacturaViva === 'function' && ventaConFacturaViva(movFact)) {
    alert('Esta venta tiene la Factura C hecha en ARCA.\n\nPrimero anulala: tocá "🧾 FC …" en la lista → "❌ Anular (nota de crédito)". Después la podés borrar.');
    return;
  }
  // 🤝 El cobro con el que se llevaron un equipo en cuotas: borrarlo solo
  // dejaba el equipo vendido y las cuotas sin sumar lo que debe. Se anula el
  // plan entero, que además devuelve el equipo al stock.
  if (movFact && movFact.planLlevaYa && movFact.planEntregaEquipo) {
    alert('Con este cobro el cliente se llevó un equipo en cuotas.\n\nPara deshacerlo, anulá el plan: 🐷 Planes → el plan del cliente → "✕ Anular el plan". Ahí el equipo vuelve al stock y elegís qué pasa con la plata.');
    return;
  }
  const pedir = (typeof tpEmpleadoPuede === 'function' && tpEmpleadoPuede('borrar'))
    ? (cb => { if (confirm('¿Borrar este movimiento de la caja?')) cb(); })
    : requireCajaOwnerPin;
  pedir(async () => {
    try {
      // Capturar data antes de borrar (para undo + revertir stock)
      const docSnap = await db.collection('caja_movimientos').doc(id).get();
      if (!docSnap.exists) { toast('Movimiento no encontrado', 'error'); return; }
      const movData = docSnap.data();

      await db.collection('caja_movimientos').doc(id).delete();
      closeMovForm();

      // 📨 Aviso Telegram: control de movimientos borrados
      if (typeof tgNotify === 'function') {
        tgNotify(`🗑 <b>Movimiento ELIMINADO</b>\n`
          + `${movData.tipo === 'ingreso' ? '💰 Ingreso' : '💸 Egreso'} ${tgMonto(movData.monto)} · ${esc(movData.metodoPago || 'Efectivo')}\n`
          + `${esc(movData.descripcion || '')}\n🕐 ${tgHora()}`);
      }

      // Revertir stock si era venta de inventario — soporta carrito (items[]) y ventas viejas (itemId único)
      let stockReturned = 0;
      const restored = [];        // { coll, field, id, qty } — para rehacer el descuento en el undo
      const equiposRevert = [];   // equipos a re-marcar como vendidos en el undo
      if (movData.tipo === 'ingreso') {
        const itemsRevert = (Array.isArray(movData.items) && movData.items.length)
          ? movData.items
          : (movData.itemId ? [{ id: movData.itemId, source: movData.itemSource, qty: movData.itemQty }] : []);
        // La venta hecha desde Stock lleva el equipo en `stockId` (no en items
        // ni itemId): al borrarla el equipo quedaba vendido aunque la plata ya
        // no estuviera en la caja. Las señas (el equipo sigue reservado) y el
        // plan canje (se anula desde Plan canje) no entran acá.
        if (!itemsRevert.length && movData.stockId && !movData.esSena && !movData.canjeId) {
          itemsRevert.push({ id: movData.stockId, source: 'equipo', nombre: String(movData.descripcion || '').replace(/^Venta:\s*/, '') });
        }
        for (const it of itemsRevert) {
          if (!it.id) continue;
          if (it.source === 'equipo') {
            // Equipo: vuelve a estar disponible (no vendido)
            try {
              await db.collection('stock').doc(it.id).update({ vendido: false, ventaMovId: null, fecha_venta: firebase.firestore.FieldValue.delete(), ventaComprobante: firebase.firestore.FieldValue.delete() });
              equiposRevert.push(it.id);
              if (typeof movStock === 'function') movStock({ tipo: 'equipo', id: it.id, nombre: it.nombre, cant: 1, motivo: 'anulacion', movId: id, detalle: 'se borró la venta de la caja' });
            } catch (eqErr) { console.error('Equipo revert:', eqErr); }
            continue;
          }
          if (!(it.qty > 0)) continue;
          const coll  = it.source === 'producto' ? 'productos' : 'repuestos';
          const field = it.source === 'producto' ? 'stock' : 'cantidad';
          try {
            if (typeof movStock === 'function') movStock({ tipo: coll === 'productos' ? 'accesorio' : 'repuesto', id: it.id, nombre: it.nombre, cant: it.qty, motivo: 'anulacion', movId: id, detalle: 'se borró la venta de la caja' });
            await db.collection(coll).doc(it.id).update({
              [field]: firebase.firestore.FieldValue.increment(it.qty)
            });
            stockReturned += it.qty;
            restored.push({ coll, field, id: it.id, qty: it.qty });
          } catch (stockErr) { console.error('Stock revert:', stockErr); }
        }
      }

      // Revertir seña si correspondía (simétrico al increment del save)
      let senaReverted = 0;
      // En ventas mixtas la seña fue solo la parte de la reparación, no el total del mov.
      const senaAmt = Number(movData.montoReparacion != null ? movData.montoReparacion : movData.monto) || 0;
      if (movData.esSena && movData.repairId && senaAmt > 0) {
        try {
          await db.collection('repairs').doc(movData.repairId).update({
            sena: firebase.firestore.FieldValue.increment(-senaAmt)
          });
          senaReverted = senaAmt;
        } catch (e) { console.error('revertir seña:', e); }
      }

      // Revertir la seña de una RESERVA de equipo. Si el movimiento se borra,
      // esa plata no existe más: el equipo no puede seguir mostrando la seña,
      // porque al venderlo se le descontaría del precio una plata que nunca
      // quedó registrada.
      let reservaReverted = 0;
      if (movData.esSena && movData.senaTipo === 'venta' && movData.stockId && Number(movData.monto) > 0) {
        try {
          await db.collection('stock').doc(movData.stockId).update({
            reservaSena: firebase.firestore.FieldValue.increment(-Number(movData.monto)),
          });
          reservaReverted = Number(movData.monto);
        } catch (e) { console.error('revertir seña de reserva:', e); }
      }

      // Revertir el COBRO de una reparación. Si se borra el movimiento, la
      // plata dejó de existir: la orden no puede seguir figurando como
      // cobrada. El ESTADO no se toca a propósito — si el equipo se entregó,
      // se entregó, y eso no se deshace borrando un movimiento de caja.
      let cobroReverted = false;
      if (movData.esCobro && movData.repairId) {
        try {
          await db.collection('repairs').doc(movData.repairId).update({
            cobrado: false,
            metodoCobro: firebase.firestore.FieldValue.delete(),
            fechaCobro: firebase.firestore.FieldValue.delete(),
          });
          cobroReverted = true;
        } catch (e) { console.error('revertir cobro:', e); }
      }

      // Revertir una entrega de PLAN AHORRO: se le descuenta al plan, si no
      // el plan sigue diciendo que el cliente puso una plata que ya no está.
      let planReverted = 0;
      if (movData.esPlan && movData.planId && Number(movData.monto) > 0) {
        try {
          await _planRevertirPago(movData.planId, Number(movData.monto), movData.createdAt);
          planReverted = Number(movData.monto);
        } catch (e) { console.error('revertir pago de plan:', e); }
      }

      // Toast con undo (Feature 7)
      const parts = ['🗑 Eliminado'];
      if (stockReturned > 0) parts.push(`Stock +${stockReturned} u.`);
      if (senaReverted > 0)  parts.push(`Seña −${fmt(senaReverted).slice(1)}`);
      if (reservaReverted > 0) parts.push(`Seña del equipo −${fmt(reservaReverted).slice(1)}`);
      if (planReverted > 0)  parts.push(`Plan −${fmt(planReverted).slice(1)}`);
      if (cobroReverted)     parts.push('Reparación sin cobrar');
      _showUndoToast({
        msg: parts.join(' · '),
        onUndo: async () => {
          try {
            await db.collection('caja_movimientos').doc(id).set(movData);
            for (const rr of restored) {
              if (typeof movStock === 'function') movStock({ tipo: rr.coll === 'productos' ? 'accesorio' : 'repuesto', id: rr.id, cant: -rr.qty, motivo: 'venta', movId: id, detalle: 'se deshizo el borrado' });
              await db.collection(rr.coll).doc(rr.id).update({
                [rr.field]: firebase.firestore.FieldValue.increment(-rr.qty)
              });
            }
            for (const eqId of equiposRevert) {
              await db.collection('stock').doc(eqId).update({ vendido: true, ventaMovId: id });
              if (typeof movStock === 'function') movStock({ tipo: 'equipo', id: eqId, cant: -1, motivo: 'venta', movId: id, detalle: 'se deshizo el borrado' });
            }
            if (senaReverted > 0) {
              await db.collection('repairs').doc(movData.repairId).update({
                sena: firebase.firestore.FieldValue.increment(senaReverted)
              });
            }
            if (cobroReverted) {
              await db.collection('repairs').doc(movData.repairId).update({
                cobrado: true,
                metodoCobro: movData.metodoPago || 'Efectivo',
                fechaCobro: movData.createdAt || new Date().toISOString(),
              });
            }
            if (reservaReverted > 0) {
              await db.collection('stock').doc(movData.stockId).update({
                reservaSena: firebase.firestore.FieldValue.increment(reservaReverted),
              });
            }
            if (planReverted > 0) {
              await _planAplicarPago(movData.planId, planReverted, movData.metodoPago, movData.createdAt, movData.planCodigo);
            }
            toast('↩️ Movimiento restaurado', 'success');
          } catch (undoErr) {
            console.error('Undo:', undoErr);
            toast('No se pudo deshacer', 'error');
          }
        }
      });
    } catch (e) {
      console.error('deleteMov:', e);
      toast('Error al eliminar', 'error');
    }
  }, 'PIN de dueño para eliminar el movimiento');
}

// ── Undo toast (Feature 7) ──
let _undoToastEl = null;
let _undoToastTimer = null;
function _showUndoToast({ msg, onUndo, duration = 6000 }) {
  // Cancelar toast anterior
  if (_undoToastEl) { _undoToastEl.remove(); _undoToastEl = null; }
  if (_undoToastTimer) { clearTimeout(_undoToastTimer); _undoToastTimer = null; }

  const el = document.createElement('div');
  el.className = 'undo-toast';
  el.innerHTML = `
    <span class="undo-toast-msg">${esc(msg)}</span>
    <button class="undo-toast-btn" type="button">↩️ Deshacer</button>
    <div class="undo-toast-bar"></div>
  `;
  document.body.appendChild(el);
  _undoToastEl = el;
  requestAnimationFrame(() => el.classList.add('show'));

  el.querySelector('.undo-toast-btn').addEventListener('click', () => {
    if (_undoToastTimer) clearTimeout(_undoToastTimer);
    el.classList.remove('show');
    setTimeout(() => { el.remove(); if (_undoToastEl === el) _undoToastEl = null; }, 320);
    if (onUndo) onUndo();
  });

  _undoToastTimer = setTimeout(() => {
    el.classList.remove('show');
    setTimeout(() => { el.remove(); if (_undoToastEl === el) _undoToastEl = null; }, 320);
  }, duration);
}

// ══════════════════════════════════════════
//  CIERRE DE CAJA
// ══════════════════════════════════════════

async function loadCierre() {
  const myToken = _dateToken;
  try {
    const doc = await db.collection('caja_cierres').doc(currentDate).get();
    if (myToken !== _dateToken) return; // BUG-FIX: fecha cambió mientras esperábamos
    CIERRE = doc.exists ? doc.data() : null;
  } catch(e) {
    if (myToken !== _dateToken) return;
    CIERRE = null;
  }
  renderCierreStatus();
}

function renderCierreStatus() {
  const btn = document.getElementById('cierre-btn');
  if (!btn) return;
  btn.style.opacity = CIERRE ? '0.5' : '1';
  btn.title = CIERRE
    ? 'Cierre registrado — contado: $' + (CIERRE.contado || 0).toLocaleString('es-AR')
    : 'Cerrar caja del día';
}

function openCierreModal() {
  if (typeof tpFrenar === 'function' && tpFrenar('cierre', 'cerrar la caja')) return;
  document.getElementById('cierre-billetes').innerHTML = renderCierreArqueoRows();
  if (CIERRE && CIERRE.billetes) {
    DENOMINACIONES.forEach(d => {
      const inp = document.getElementById('cierre-b-' + d);
      if (inp) inp.value = CIERRE.billetes[d] || 0;
    });
  }
  // Arqueo de dólares (solo si hay u$ en caja)
  const usdArqueo = document.getElementById('cierre-usd-arqueo');
  if (usdArqueo) {
    const hayUsd = _usdEnCaja() > 0;
    usdArqueo.style.display = hayUsd ? '' : 'none';
    if (hayUsd) {
      document.getElementById('cierre-usd-billetes').innerHTML = renderCierreUsdRows();
      if (CIERRE && CIERRE.usdBilletes) {
        DENOMINACIONES_USD.forEach(d => {
          const inp = document.getElementById('cierre-usd-b-' + d);
          if (inp) inp.value = CIERRE.usdBilletes[d] || 0;
        });
      }
      updateCierreUsdTotal();
    }
  }
  updateCierreTotal();
  document.getElementById('cierre-overlay').classList.remove('hidden');
  document.getElementById('cierre-modal').classList.remove('hidden');
}

function closeCierreModal() {
  document.getElementById('cierre-overlay').classList.add('hidden');
  document.getElementById('cierre-modal').classList.add('hidden');
}

function renderCierreArqueoRows() {
  return DENOMINACIONES.map(d => `
    <div class="arqueo-row">
      <span class="arqueo-denom">$${d.toLocaleString('es-AR')}</span>
      <div class="arqueo-counter">
        <button class="arqueo-btn" onclick="changeCierreBillete(${d},-1)">−</button>
        <input class="arqueo-input" id="cierre-b-${d}" type="number" value="0" min="0" inputmode="numeric" oninput="updateCierreTotal()" onfocus="this.select()">
        <button class="arqueo-btn" onclick="changeCierreBillete(${d},1)">+</button>
      </div>
      <span class="arqueo-subtotal" id="cierre-s-${d}">$0</span>
    </div>`).join('');
}

function changeCierreBillete(d, delta) {
  const inp = document.getElementById('cierre-b-' + d);
  if (!inp) return;
  inp.value = Math.max(0, (parseInt(inp.value) || 0) + delta);
  updateCierreTotal();
}

// ── Arqueo de billetes en dólares (opcional, solo si hay u$ en caja) ──
function renderCierreUsdRows() {
  return DENOMINACIONES_USD.map(d => `
    <div class="arqueo-row">
      <span class="arqueo-denom">u$${d}</span>
      <div class="arqueo-counter">
        <button class="arqueo-btn" onclick="changeCierreUsdBillete(${d},-1)">−</button>
        <input class="arqueo-input" id="cierre-usd-b-${d}" type="number" value="0" min="0" inputmode="numeric" oninput="updateCierreUsdTotal()" onfocus="this.select()">
        <button class="arqueo-btn" onclick="changeCierreUsdBillete(${d},1)">+</button>
      </div>
      <span class="arqueo-subtotal" id="cierre-usd-s-${d}">u$0</span>
    </div>`).join('');
}

function changeCierreUsdBillete(d, delta) {
  const inp = document.getElementById('cierre-usd-b-' + d);
  if (!inp) return;
  inp.value = Math.max(0, (parseInt(inp.value) || 0) + delta);
  updateCierreUsdTotal();
}

function updateCierreUsdTotal() {
  const esperado = _usdEnCaja();
  let contado = 0;
  DENOMINACIONES_USD.forEach(d => {
    const inp = document.getElementById('cierre-usd-b-' + d);
    const cant = inp ? (parseInt(inp.value) || 0) : 0;
    const sub = cant * d;
    contado += sub;
    const subEl = document.getElementById('cierre-usd-s-' + d);
    if (subEl) subEl.textContent = 'u$' + sub.toLocaleString('es-AR');
  });
  const contEl = document.getElementById('cierre-usd-contado-val');
  if (contEl) contEl.textContent = 'u$ ' + contado.toLocaleString('es-AR');
  const dif = contado - esperado;
  const difEl = document.getElementById('cierre-usd-dif-val');
  if (difEl) {
    difEl.textContent = (dif >= 0 ? '+' : '') + 'u$' + dif.toLocaleString('es-AR');
    difEl.className = 'cierre-dif-val ' + (dif === 0 ? 'dif-ok' : 'dif-warn');
  }
  return contado;
}

// ══════════════════════════════════════════
//  CAJA CHICA (post-cierre / pre-apertura)
// ══════════════════════════════════════════

function openCajaChicaModal(contadoTotal) {
  const el = document.getElementById('cajachica-contado');
  if (el) el.textContent = fmt(contadoTotal || 0);
  const modal = document.getElementById('cajachica-modal');
  if (modal) modal.dataset.contado = String(contadoTotal || 0); // para validación
  const inp = document.getElementById('cajachica-monto');
  if (inp) inp.value = '';
  document.getElementById('cajachica-overlay')?.classList.remove('hidden');
  modal?.classList.remove('hidden');
  setTimeout(() => document.getElementById('cajachica-monto')?.focus(), 200);
}

function closeCajaChicaModal() {
  document.getElementById('cajachica-overlay')?.classList.add('hidden');
  document.getElementById('cajachica-modal')?.classList.add('hidden');
}

function _skipCajaChica() {
  closeCajaChicaModal();
  setTimeout(() => openCajaDuenoPrompt(_getCierreEsperado()), 300);
}

function setCajaChicaMonto(v) {
  const inp = document.getElementById('cajachica-monto');
  if (inp) inp.value = v;
}

async function saveCajaChica() {
  const monto = parseInt(document.getElementById('cajachica-monto').value) || 0;
  const contadoTotal = Number(document.getElementById('cajachica-modal')?.dataset.contado) || 0;
  // Validar que caja chica no supere el efectivo contado
  if (monto > contadoTotal && contadoTotal > 0) {
    if (!confirm(`⚠️ La caja chica ($${monto.toLocaleString('es-AR')}) es mayor que el efectivo contado ($${contadoTotal.toLocaleString('es-AR')}).\n\n¿Confirmás de todas formas?`)) return;
  }
  try {
    // Guardar en cierre del día
    await db.collection('caja_cierres').doc(currentDate).update({
      cajaChicaSiguiente: monto,
    });
    // Guardar en config para que mañana loadArqueo lo encuentre rápido
    await db.collection('caja_config').doc('nextOpening').set({
      fecha: currentDate,
      monto,
      savedAt: new Date().toISOString(),
    });
    closeCajaChicaModal();
    toast(monto > 0
      ? `💰 Caja chica guardada: $${monto.toLocaleString('es-AR')} para mañana`
      : 'Caja chica omitida', 'info');
    // El dueño se lleva lo esperado MENOS lo que queda de caja chica
    setTimeout(() => openCajaDuenoPrompt(Math.max(0, contadoTotal - monto), monto), 400);
  } catch (e) {
    console.error('saveCajaChica:', e);
    // Si falla solo el update del cierre, igual guardamos config y continuamos
    try {
      await db.collection('caja_config').doc('nextOpening').set({
        fecha: currentDate, monto, savedAt: new Date().toISOString(),
      });
    } catch {}
    closeCajaChicaModal();
    setTimeout(() => openCajaDuenoPrompt(Math.max(0, contadoTotal - monto), monto), 400);
  }
}

async function confirmAperturaRapida(monto) {
  const ahora = new Date();
  const horaAR = ahora.toLocaleTimeString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit' });
  const inputVend = document.getElementById('arqueo-vendedor-input');
  const vendedor = (inputVend && inputVend.value.trim()) || localStorage.getItem('cajaVendedor') || '';
  if (inputVend && inputVend.value.trim()) localStorage.setItem('cajaVendedor', inputVend.value.trim());
  try {
    await db.collection('caja_arqueos').doc(currentDate).set({
      billetes: {}, total: monto,
      fecha: currentDate, savedAt: ahora.toISOString(), horaAR, vendedor,
      fromCajaChica: true,
    });
    ARQUEO = { billetes: {}, total: monto, fecha: currentDate, savedAt: ahora.toISOString(), horaAR, vendedor, fromCajaChica: true };
    try { await db.collection('caja_config').doc('nextOpening').set({ usado: true }, { merge: true }); } catch {}
    closeArqueoModal();
    renderStats();
    toast(`✅ Apertura confirmada — $${monto.toLocaleString('es-AR')}`, 'success');
    // 📨 Aviso Telegram: apertura rápida (desde caja chica)
    if (typeof tgNotify === 'function') {
      tgNotify(`🔓 <b>Caja abierta</b> con ${tgMonto(monto)} (caja chica de ayer)\n👤 ${esc(vendedor || '—')} · 🕐 ${tgHora()}`);
    }
  } catch (e) {
    console.error('confirmAperturaRapida:', e);
    toast('Error al confirmar apertura', 'error');
  }
}

function _getCierreEsperado() {
  const apertura = ARQUEO?.total || 0;
  const ingEfec = MOVIMIENTOS.filter(m => m.tipo === 'ingreso').reduce((s, m) => s + _efecMonto(m), 0);
  const egEfec  = MOVIMIENTOS.filter(m => m.tipo === 'egreso' ).reduce((s, m) => s + _efecMonto(m), 0);
  return apertura + ingEfec - egEfec;
}

function updateCierreTotal() {
  const esperado = _getCierreEsperado();
  let contado = 0;
  DENOMINACIONES.forEach(d => {
    const inp = document.getElementById('cierre-b-' + d);
    const cant = inp ? (parseInt(inp.value) || 0) : 0;
    const sub = cant * d;
    contado += sub;
    const subEl = document.getElementById('cierre-s-' + d);
    if (subEl) subEl.textContent = '$' + sub.toLocaleString('es-AR');
  });
  const dif = contado - esperado;
  // 🙈 Ciego: se cuenta sin ver cuánto tendría que haber
  const ciega = typeof cajaCiega === 'function' && cajaCiega();
  // (los dólares "en caja" y su diferencia, igual: se cuentan sin saber cuántos hay)
  ['cierre-esperado-val', 'cierre-dif-val', 'cierre-usd-dif-val'].forEach(id => {
    const row = document.getElementById(id)?.closest('.cierre-resumen-row');
    if (row) row.style.display = ciega ? 'none' : '';
  });
  document.getElementById('cierre-esperado-val').textContent = ciega ? '' : fmt(esperado);
  document.getElementById('cierre-contado-val').textContent  = fmt(contado);
  // Dólares en caja (aparte del efectivo en pesos)
  const usdCaja = _usdEnCaja();
  const usdRow = document.getElementById('cierre-usd-row');
  if (usdRow) {
    usdRow.style.display = usdCaja !== 0 && !ciega ? '' : 'none';
    const usdValEl = document.getElementById('cierre-usd-val');
    if (usdValEl) usdValEl.textContent = 'u$ ' + Math.round(usdCaja).toLocaleString('es-AR');
  }
  const difEl = document.getElementById('cierre-dif-val');
  if (difEl) {
    difEl.textContent = ciega ? '' : (dif >= 0 ? '+' : '') + '$' + dif.toLocaleString('es-AR');
    difEl.className = 'cierre-dif-val ' + (Math.abs(dif) <= 500 ? 'dif-ok' : 'dif-warn');
  }
}

async function saveCierre() {
  const esperado = _getCierreEsperado();
  const billetes = {};
  let contado = 0;
  DENOMINACIONES.forEach(d => {
    const inp = document.getElementById('cierre-b-' + d);
    const cant = inp ? (parseInt(inp.value) || 0) : 0;
    billetes[d] = cant;
    contado += cant * d;
  });
  const diferencia = contado - esperado;

  const ciega = typeof cajaCiega === 'function' && cajaCiega();
  // 🙈 Ciego: no se avisa la diferencia (sería decirle cuánto había). Solo
  // se confirma lo que contó.
  if (ciega) {
    if (!confirm(`🔐 Cerrar la caja con $${contado.toLocaleString('es-AR')} contados en efectivo?\n\nRevisá el conteo antes de confirmar.`)) return;
  } else
  // BUG-FIX: confirmación si hay diferencia grande
  if (Math.abs(diferencia) > 500) {
    const signo = diferencia > 0 ? 'sobra' : 'falta';
    const ok = confirm(
      `⚠️ Diferencia importante en el cierre\n\n` +
      `Esperado: $${esperado.toLocaleString('es-AR')}\n` +
      `Contado:  $${contado.toLocaleString('es-AR')}\n` +
      `${signo === 'sobra' ? 'Sobran' : 'Faltan'}: $${Math.abs(diferencia).toLocaleString('es-AR')}\n\n` +
      `¿Estás seguro de querer cerrar con esta diferencia?`
    );
    if (!ok) return;
  }

  // BUG-FIX: si ya hay un cierre del día, confirmar antes de sobreescribir
  if (CIERRE) {
    const ok = confirm(
      `⚠️ Ya hay un cierre registrado para hoy:\n` +
      `   Contado: $${(CIERRE.contado || 0).toLocaleString('es-AR')}\n` +
      (ciega ? '' : `   Diferencia: $${(CIERRE.diferencia || 0).toLocaleString('es-AR')}\n`) + `\n` +
      `¿Sobrescribir con el nuevo cierre?`
    );
    if (!ok) return;
  }

  // Arqueo de dólares (solo si hay u$ en caja)
  const usdBilletes = {};
  let usdContado = 0;
  const usdEsperado = _usdEnCaja();
  if (usdEsperado > 0) {
    DENOMINACIONES_USD.forEach(d => {
      const inp = document.getElementById('cierre-usd-b-' + d);
      const cant = inp ? (parseInt(inp.value) || 0) : 0;
      usdBilletes[d] = cant;
      usdContado += cant * d;
    });
  }

  try {
    const cierreData = {
      fecha: currentDate, billetes, contado, esperado, diferencia,
      savedAt: new Date().toISOString()
    };
    if (usdEsperado > 0) {
      cierreData.usdBilletes = usdBilletes;
      cierreData.usdContado = usdContado;
      cierreData.usdEsperado = usdEsperado;
    }
    await db.collection('caja_cierres').doc(currentDate).set(cierreData);
    CIERRE = { billetes, contado, esperado, diferencia, usdBilletes, usdContado };
    closeCierreModal();
    renderCierreStatus();
    const difStr = diferencia === 0
      ? 'sin diferencia ✅'
      : (diferencia > 0 ? '+' : '') + '$' + diferencia.toLocaleString('es-AR');
    if (ciega) toast('🔐 Cierre guardado. La diferencia la ve el dueño.', 'success');
    else toast('🔐 Cierre guardado — ' + difStr, Math.abs(diferencia) <= 500 ? 'success' : 'info');
    // 📨 Aviso Telegram: cierre de caja con desglose completo del día
    if (typeof tgNotify === 'function') {
      const ingMovs = MOVIMIENTOS.filter(m => m.tipo === 'ingreso');
      const egMovs  = MOVIMIENTOS.filter(m => m.tipo === 'egreso');
      const retirosM = egMovs.filter(m => m.categoria === RETIRO_CAT);
      const gastosM  = egMovs.filter(m => m.categoria !== RETIRO_CAT);
      const totIng   = ingMovs.reduce((s, m) => s + (Number(m.monto) || 0), 0);
      const totGastos  = gastosM.reduce((s, m) => s + (Number(m.monto) || 0), 0);
      const totRetiros = retirosM.reduce((s, m) => s + (Number(m.monto) || 0), 0);
      // Desglose de ingresos por método (contempla splits; dólares aparte en u$)
      const porMet = {};
      ingMovs.forEach(m => {
        if (Array.isArray(m.pagos) && m.pagos.length) { m.pagos.forEach(p => { if (!_esMetUsd(p.metodo)) porMet[p.metodo] = (porMet[p.metodo] || 0) + (Number(p.monto) || 0); }); return; }
        if (m.metodoPago === 'Dólares') return;
        const monto = Number(m.monto) || 0, m2 = Number(m.monto2) || 0;
        const met1 = m.metodoPago || 'Efectivo';
        porMet[met1] = (porMet[met1] || 0) + (monto - m2);
        if (m2 > 0 && m.metodoPago2) porMet[m.metodoPago2] = (porMet[m.metodoPago2] || 0) + m2;
      });
      const metStr = Object.entries(porMet).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1])
        .map(([met, v]) => `${_metodoInfo(met).icon.startsWith('<') ? '💙' : _metodoInfo(met).icon} ${esc(_metodoInfo(met).short)} ${tgMonto(v)}`)
        .join('\n');
      const usdIng = _usdEnCaja();
      const difTg = diferencia === 0 ? 'sin diferencia ✅'
        : (diferencia > 0 ? `sobran ${tgMonto(diferencia)}` : `faltan ${tgMonto(-diferencia)}`) + (Math.abs(diferencia) > 500 ? ' ⚠️' : '');

      const lineas = [
        // Si falta plata va primero: se ve en la notificación sin abrirla
        ...(diferencia < -500 ? [`🚨 <b>FALTAN ${tgMonto(-diferencia)} EN LA CAJA</b>`] : []),
        `🔐 <b>Cierre de caja</b>`,
        `🔓 Apertura: ${tgMonto(ARQUEO?.total || 0)}`,
        `💰 <b>Ingresos: ${tgMonto(totIng)}</b> (${ingMovs.length} mov.)`,
      ];
      if (metStr) lineas.push(metStr);
      if (usdIng !== 0) lineas.push(`💲 Dólares u$${Math.round(usdIng).toLocaleString('es-AR')}`);
      const usdTrf = _usdTransferidos();
      if (usdTrf !== 0) lineas.push(`💲🏦 Transferencias en dólares u$${Math.round(usdTrf).toLocaleString('es-AR')}`);
      lineas.push(`💸 Gastos: ${tgMonto(totGastos)}${gastosM.length ? ` (${gastosM.length})` : ''}`);
      if (totRetiros > 0) lineas.push(`🏧 Retiros dueño: ${tgMonto(totRetiros)} (no cuenta como gasto)`);
      lineas.push(`📊 <b>Neto del día: ${tgMonto(totIng - totGastos)}</b>`);
      lineas.push(`━━━━━━━━`);
      lineas.push(`💵 Efectivo esperado ${tgMonto(esperado)} · contado ${tgMonto(contado)}`);
      lineas.push(`📊 ${difTg}`);
      if (usdContado > 0) lineas.push(`💲 Dólares contados: u$${Math.round(usdContado).toLocaleString('es-AR')}`);
      lineas.push(`🕐 ${tgHora()}`);
      tgNotify(lineas.join('\n'));
    }
    // Primero preguntar caja chica, después caja dueño
    setTimeout(() => openCajaChicaModal(contado), 600);
  } catch(e) { toast('Error al guardar cierre', 'error'); }
}

// ══════════════════════════════════════════
//  CIERRES PARCIALES (TURNOS)
// ══════════════════════════════════════════

function _getPeriodoDesde() {
  if (CIERRES_PARCIALES.length > 0) {
    return CIERRES_PARCIALES[CIERRES_PARCIALES.length - 1].timestamp;
  }
  return ARQUEO?.savedAt || (currentDate + 'T00:00:00.000Z');
}

function _calcPeriodoStats(desdeISO) {
  const movs = MOVIMIENTOS.filter(m => (m.createdAt || '') > desdeISO);
  const ing  = movs.filter(m => m.tipo === 'ingreso');
  const eg   = movs.filter(m => m.tipo === 'egreso');
  const totalIng = ing.reduce((s, m) => s + (Number(m.monto) || 0), 0);
  const totalEg  = eg .reduce((s, m) => s + (Number(m.monto) || 0), 0);
  const efec     = ing.reduce((s, m) => s + _efecMonto(m), 0);
  // Desglose por vendedor (si los movimientos tienen el campo)
  const porVendedor = {};
  movs.forEach(m => {
    const v = m.vendedor || '—';
    if (!porVendedor[v]) porVendedor[v] = { ing: 0, eg: 0, count: 0 };
    if (m.tipo === 'ingreso') porVendedor[v].ing += Number(m.monto) || 0;
    else                       porVendedor[v].eg  += Number(m.monto) || 0;
    porVendedor[v].count++;
  });
  // Digital = lo que no entró en efectivo, SIN los dólares: no son ni una
  // cosa ni la otra y quedaban sumados como digital en el cierre de turno.
  const digital = ing.reduce((s, m) => s + _digitalMonto(m), 0);
  return { totalIng, totalEg, efec, digital, neto: totalIng - totalEg, count: movs.length, porVendedor };
}

function openCierreParcialModal() {
  if (typeof tpFrenar === 'function' && tpFrenar('cierre', 'cerrar el turno')) return;
  closeCajaMenu();
  const desdeISO  = _getPeriodoDesde();
  const desdeHora = new Date(desdeISO).toLocaleTimeString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit' });
  const stats     = _calcPeriodoStats(desdeISO);
  const esperado  = _getCierreEsperado();

  const info = document.getElementById('parcial-info');
  if (info) {
    const rows = [];
    rows.push(`<div class="parcial-desde">⏱ Período desde <strong>${esc(desdeHora)}</strong> · ${stats.count} movimiento${stats.count !== 1 ? 's' : ''}</div>`);
    rows.push('<div class="parcial-grid">');
    const ciega = typeof cajaCiega === 'function' && cajaCiega();
    if (ciega) rows.push(`<span class="pg-lbl" style="grid-column:1/-1">🙈 Contá el efectivo de la caja y anotalo abajo. Lo que tendría que haber lo ve el dueño.</span>`);
    else {
    if (stats.totalIng > 0) {
      rows.push(`<span class="pg-lbl">Ingresos</span><span class="pg-val pg-ing">+${fmt(stats.totalIng)}</span>`);
      if (stats.efec > 0 && stats.digital > 0) {
        rows.push(`<span class="pg-sub">💵 Efectivo</span><span class="pg-sub-val">${fmt(stats.efec)}</span>`);
        rows.push(`<span class="pg-sub">💳 Digital</span><span class="pg-sub-val">${fmt(stats.digital)}</span>`);
      }
    }
    if (stats.totalEg > 0)
      rows.push(`<span class="pg-lbl">Egresos</span><span class="pg-val pg-eg">−${fmt(stats.totalEg)}</span>`);
    rows.push(`<span class="pg-lbl">Neto turno</span><span class="pg-val" style="color:${stats.neto>=0?'#10b981':'#ef4444'}">${stats.neto>=0?'+':''}${fmt(stats.neto)}</span>`);
    rows.push(`<span class="pg-lbl">💵 Ef. esperado caja</span><span class="pg-val">${fmt(esperado)}</span>`);
    }
    rows.push('</div>');
    info.innerHTML = rows.join('');
  }

  const nombreInp = document.getElementById('parcial-fi-nombre');
  if (nombreInp) nombreInp.value = localStorage.getItem('cajaVendedor') || '';
  const efecInp = document.getElementById('parcial-fi-efectivo');
  if (efecInp) efecInp.value = '';
  const notasInp = document.getElementById('parcial-fi-notas');
  if (notasInp) notasInp.value = '';

  document.getElementById('parcial-overlay').classList.remove('hidden');
  document.getElementById('parcial-modal').classList.remove('hidden');
  setTimeout(() => document.getElementById('parcial-fi-efectivo')?.focus(), 200);
}

function closeCierreParcialModal() {
  document.getElementById('parcial-overlay').classList.add('hidden');
  document.getElementById('parcial-modal').classList.add('hidden');
}

async function saveCierreParcial() {
  const nombre = document.getElementById('parcial-fi-nombre')?.value.trim() || '';
  const efectivoContado = parseInt(document.getElementById('parcial-fi-efectivo')?.value) || 0;
  const notas  = document.getElementById('parcial-fi-notas')?.value.trim() || null;

  if (!nombre) {
    toast('Ingresá tu nombre para cerrar el turno', 'error');
    document.getElementById('parcial-fi-nombre')?.focus();
    return;
  }

  const ahora = new Date();
  const horaAR = ahora.toLocaleTimeString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit' });
  const desdeISO = _getPeriodoDesde();
  const desdeHora = new Date(desdeISO).toLocaleTimeString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit' });
  const stats    = _calcPeriodoStats(desdeISO);
  const esperado = _getCierreEsperado();

  if (nombre) localStorage.setItem('cajaVendedor', nombre);

  try {
    await db.collection('caja_cierres_parciales').add({
      fecha: currentDate,
      timestamp: ahora.toISOString(),
      horaAR,
      vendedor: nombre,
      periodoDesde: desdeISO,
      periodoDesdeHora: desdeHora,
      ingresosPeriodo: stats.totalIng,
      egresosPeriodo:  stats.totalEg,
      efecPeriodo:     stats.efec,
      digitalPeriodo:  stats.digital,
      netoPeriodo:     stats.neto,
      efectivoEsperado: esperado,
      efectivoContado,
      diferencia: efectivoContado > 0 ? efectivoContado - esperado : null,
      notas,
    });
    closeCierreParcialModal();
    toast(`🔄 Turno de ${nombre} cerrado — ${horaAR}`, 'success');
    // 📨 Aviso Telegram: cierre de turno con sus números
    if (typeof tgNotify === 'function') {
      const lineas = [
        `🔄 <b>Turno cerrado — ${esc(nombre)}</b> (${desdeHora} → ${horaAR})`,
        `💰 Ingresos ${tgMonto(stats.totalIng)} · 💸 Egresos ${tgMonto(stats.totalEg)}`,
        `💵 Efectivo ${tgMonto(stats.efec)} · 💳 Digital ${tgMonto(stats.digital)}`,
        `📊 Neto del turno: ${tgMonto(stats.neto)}`,
      ];
      if (efectivoContado > 0) {
        const dif = efectivoContado - esperado;
        lineas.push(`🧮 Contado ${tgMonto(efectivoContado)} vs esperado ${tgMonto(esperado)} → ${dif === 0 ? 'sin diferencia ✅' : (dif > 0 ? 'sobran ' : 'faltan ') + tgMonto(Math.abs(dif)) + (Math.abs(dif) > 500 ? ' ⚠️' : '')}`);
      }
      if (notas) lineas.push(`📝 ${esc(notas)}`);
      tgNotify(lineas.join('\n'));
    }
  } catch (e) {
    console.error('saveCierreParcial:', e);
    toast('Error al guardar cierre de turno', 'error');
  }
}

// ══════════════════════════════════════════
//  UTILS
// ══════════════════════════════════════════
// LOW-03: esc() defined in utils.js — duplicate removed

// fmt() vive en utils.js — se movió porque index.html no carga caja.js.

// ══════════════════════════════════════════
//  REPORTE DE CIERRE DEL DÍA
// ══════════════════════════════════════════

const REPORTE_WA = '5491140689253';

function _buildReporteText() {
  const fechaStr = new Date(currentDate + 'T12:00:00').toLocaleDateString('es-AR', {
    weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric'
  });

  const apertura  = ARQUEO?.total || 0;
  const ingMovs   = MOVIMIENTOS.filter(m => m.tipo === 'ingreso');
  const egMovs    = MOVIMIENTOS.filter(m => m.tipo === 'egreso');
  const retiros   = egMovs.filter(m => m.categoria === RETIRO_CAT);
  const gastos    = egMovs.filter(m => m.categoria !== RETIRO_CAT);

  const totalIng  = ingMovs.reduce((s, m) => s + (Number(m.monto) || 0), 0);
  const totalEg   = egMovs.reduce((s,  m) => s + (Number(m.monto) || 0), 0);
  const ingEfec   = ingMovs.reduce((s, m) => s + _efecMonto(m), 0);
  const ingDig    = totalIng - ingEfec;
  const egEfec    = egMovs.reduce((s,  m) => s + _efecMonto(m), 0);
  const esperado  = apertura + ingEfec - egEfec;
  const contado   = CIERRE?.contado ?? null;
  const diferencia = contado !== null ? contado - esperado : null;

  // Desglose ingresos por categoría
  const ingPorCat = {};
  ingMovs.forEach(m => {
    const c = m.categoria || 'Otro';
    ingPorCat[c] = (ingPorCat[c] || 0) + (Number(m.monto) || 0);
  });
  // Desglose egresos por categoría (sin retiros)
  const egPorCat = {};
  gastos.forEach(m => {
    const c = m.categoria || 'Otro';
    egPorCat[c] = (egPorCat[c] || 0) + (Number(m.monto) || 0);
  });
  const totalRetiros = retiros.reduce((s, m) => s + (Number(m.monto) || 0), 0);

  const pad = (lbl, val, w = 22) => {
    const l = String(lbl);
    const v = String(val);
    return l + ' '.repeat(Math.max(1, w - l.length)) + v;
  };
  const fmt2 = n => '$' + Math.round(n).toLocaleString('es-AR');
  const line = '─'.repeat(30);

  let txt = '';
  txt += `🔐 *Cierre del día — TechPoint*\n`;
  txt += `📅 ${fechaStr}\n`;
  txt += `${line}\n`;
  txt += `\n💼 *RESUMEN*\n`;
  txt += pad('📂 Apertura:', fmt2(apertura)) + '\n';
  txt += pad('📈 Ingresos:', fmt2(totalIng)) + '\n';
  if (ingDig > 0 && ingEfec > 0) {
    txt += pad('   💵 Efectivo:', fmt2(ingEfec)) + '\n';
    txt += pad('   💳 Digital:', fmt2(ingDig)) + '\n';
  } else if (ingDig > 0) {
    txt += pad('   💳 Digital:', fmt2(ingDig)) + '\n';
  }
  if (totalEg > 0) txt += pad('📉 Egresos/Gastos:', fmt2(totalEg)) + '\n';
  if (totalRetiros > 0) txt += pad('↩️ Retiros:', fmt2(totalRetiros)) + '\n';
  txt += `${line}\n`;
  txt += pad('💰 Esperado en caja:', fmt2(esperado)) + '\n';
  if (contado !== null) {
    txt += pad('🧮 Contado:', fmt2(contado)) + '\n';
    if (diferencia === 0) {
      txt += pad('✅ Diferencia:', '$0 ✅') + '\n';
    } else {
      const difSign = diferencia > 0 ? '+' : '';
      txt += pad('⚠️ Diferencia:', difSign + fmt2(diferencia)) + '\n';
    }
  }

  // Desglose ingresos
  const catIng = Object.entries(ingPorCat).sort((a, b) => b[1] - a[1]);
  if (catIng.length > 0) {
    txt += `\n📦 *INGRESOS POR CATEGORÍA*\n`;
    catIng.forEach(([c, v]) => { txt += pad(`• ${c}:`, fmt2(v)) + '\n'; });
  }

  // Desglose egresos/gastos
  const catEg = Object.entries(egPorCat).sort((a, b) => b[1] - a[1]);
  if (catEg.length > 0) {
    txt += `\n💸 *GASTOS / EGRESOS*\n`;
    catEg.forEach(([c, v]) => { txt += pad(`• ${c}:`, fmt2(v)) + '\n'; });
  }

  // Cierres parciales
  if (CIERRES_PARCIALES.length > 0) {
    txt += `\n🔄 *TURNOS*\n`;
    CIERRES_PARCIALES.forEach(cp => {
      const h = cp.periodoDesdeHora ? `${cp.periodoDesdeHora}` : '';
      txt += `• ${cp.vendedor || '—'} — ${h} → +${fmt2(cp.ingresosPeriodo || 0)}\n`;
    });
  }

  txt += `\n${line}\n`;
  txt += `_TechPoint · generado automáticamente_`;
  return txt;
}

function openReporteModal() {
  if (typeof tpFrenar === 'function' && tpFrenar('reporte', 'ver el reporte del día')) return;
  const txt = _buildReporteText();
  const pre = document.getElementById('reporte-texto');
  if (pre) pre.textContent = txt;

  const waBtn = document.getElementById('reporte-wa-btn');
  if (waBtn) {
    waBtn.href = `https://wa.me/${REPORTE_WA}?text=${encodeURIComponent(txt)}`;
    // Con la app de escritorio activa, el botón la abre directo (ver waAbrir)
    waBtn.onclick = e => { if (waAppActiva()) { e.preventDefault(); waAbrir(waBtn.href); } };
  }

  document.getElementById('reporte-overlay').classList.remove('hidden');
  document.getElementById('reporte-modal').classList.remove('hidden');
}

function closeReporteModal() {
  document.getElementById('reporte-overlay').classList.add('hidden');
  document.getElementById('reporte-modal').classList.add('hidden');
}

function _reporteCopiar() {
  const txt = document.getElementById('reporte-texto')?.textContent || '';
  navigator.clipboard.writeText(txt)
    .then(() => toast('📋 Copiado al portapapeles', 'success'))
    .catch(() => toast('No se pudo copiar — copiá el texto manualmente', 'error'));
}

function _reporteImprimirTermica() {
  const txt = document.getElementById('reporte-texto')?.textContent || '';
  if (!txt) { toast('Nada para imprimir', 'info'); return; }
  if (typeof imprimirTermica !== 'function') { toast('Módulo de impresión no cargó', 'error'); return; }
  // Limpiar marcadores de WhatsApp para el ticket
  const limpio = (typeof reporteToTermica === 'function') ? reporteToTermica(txt) : txt;
  imprimirTermica(limpio, { title: 'Reporte de caja' });
}

// ══════════════════════════════════════════
//  BOOT
// ══════════════════════════════════════════

requireAuth().then(u => { if (u) showApp(); });
