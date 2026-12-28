// ══════════════════════════════════════════
//  utils.js — TechPoint · Helpers compartidos
//  Cargar PRIMERO en todos los HTML, antes de cualquier módulo.
// ══════════════════════════════════════════
'use strict';

// ── Sanitización HTML ──────────────────────────────────────
// ── Marcas: una sola forma de escribir cada una ─────────────
// Alan (23/11): "iPhone está escrito de varias maneras y las toma como
// diferentes marcas". En el stock había "iPhone", "Iphone", "IPHONE", "Apple"
// y en el filtro de marcas (y en la página de equipos) salía cada una por
// separado. marcaCanon() las lleva a UNA: se usa al guardar, al armar los
// filtros y en la página pública (api/equipos.js tiene la misma lista).
const MARCAS_CANON = [
  [/^(apple|iphone|i ?phone|iphon|ipone|aple)$/, 'iPhone'],
  [/^(samsung|samsumg|sansung|samnsung|samgsung|samsun|galaxy)$/, 'Samsung'],
  [/^(motorola|moto|motorol|motorolla)$/, 'Motorola'],
  [/^(xiaomi|xiomi|xiaomy|redmi|poco|mi)$/, 'Xiaomi'],
  [/^(huawei|huawey|huawuei|hauwei)$/, 'Huawei'],
  [/^lg$/, 'LG'], [/^tcl$/, 'TCL'], [/^zte$/, 'ZTE'], [/^oppo$/, 'OPPO'],
  [/^(google|pixel)$/, 'Google'], [/^realme$/, 'Realme'], [/^nokia$/, 'Nokia'],
  [/^alcatel$/, 'Alcatel'], [/^infinix$/, 'Infinix'], [/^tecno$/, 'Tecno'],
  [/^honor$/, 'Honor'], [/^vivo$/, 'Vivo'], [/^nubia$/, 'Nubia'], [/^sony$/, 'Sony'],
];
function marcaCanon(m) {
  const crudo = String(m == null ? '' : m).trim().replace(/\s+/g, ' ');
  if (!crudo) return '';
  const k = crudo.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]+/g, '').trim();
  for (const [re, nombre] of MARCAS_CANON) if (re.test(k)) return nombre;
  // Una que no está en la lista: primera letra en mayúscula ("blu" → "Blu"),
  // sin tocar las que ya vienen con mayúsculas propias ("BLU" queda "BLU")
  return crudo === crudo.toLowerCase() ? crudo.charAt(0).toUpperCase() + crudo.slice(1) : crudo;
}

// Escapa los 5 caracteres especiales de HTML.
// Usar SIEMPRE que se inserte contenido de usuario en innerHTML.
function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ── Formateo de números ────────────────────────────────────
// Formato monetario: $12.500
function fmtMoney(n) {
  return '$' + Math.abs(Math.round(Number(n) || 0))
    .toLocaleString('es-AR');
}

// Igual que fmtMoney, con el nombre corto que usa media app.
// VIVE ACÁ, no en caja.js: index.html no carga caja.js, así que todo lo que
// llame a fmt() desde reparaciones o stock reventaba con ReferenceError.
function fmt(n) {
  return '$' + Math.abs(Math.round(Number(n) || 0)).toLocaleString('es-AR');
}

// Fecha de HOY en horario de Argentina (UTC-3), formato YYYY-MM-DD.
// Misma historia que fmt(): la usa la caja y también el cobro de una
// reparación, que se dispara desde index.html.
const _todayAR = () => new Date()
  .toLocaleString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' })
  .slice(0, 10);

// Formato numérico: 12.500 (sin signo $)
function fmtNum(n) {
  return Number(n || 0).toLocaleString('es-AR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0
  });
}

// ── Fechas ─────────────────────────────────────────────────

// Fecha actual en zona Argentina (UTC-3)
function todayAR() {
  return new Date().toLocaleString('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires'
  }).slice(0, 10);
}

// ══════════════════════════════════════════════════════════════
//  CONTADOR DE LECTURAS DE FIREBASE
//  ─────────────────────────────────────────────────────────────
//  El plan gratis corta en 50.000 lecturas por día y cada documento leído
//  cuenta una. Cuando se llena, la app deja de traer datos y no hay forma de
//  saber QUÉ lo gastó: la consola de Firebase muestra el total, no el detalle.
//
//  Esto lleva la cuenta por colección, por día y POR DISPOSITIVO (es
//  localStorage). Sirve para saber a dónde apuntar, no para facturar: los
//  números de verdad están en la consola de Firebase.
// ══════════════════════════════════════════════════════════════
const _CUPO_KEY = 'cupoLecturas';

function cupoLeer() {
  try {
    const d = JSON.parse(localStorage.getItem(_CUPO_KEY) || '{}');
    if (d.dia !== todayAR()) return { dia: todayAR(), cols: {}, aperturas: 0 };
    return { dia: d.dia, cols: d.cols || {}, aperturas: d.aperturas || 0 };
  } catch { return { dia: todayAR(), cols: {}, aperturas: 0 }; }
}

function cupoContar(coleccion, n) {
  if (!n || n < 0) return;
  try {
    const d = cupoLeer();
    d.cols[coleccion] = (d.cols[coleccion] || 0) + n;
    localStorage.setItem(_CUPO_KEY, JSON.stringify(d));
  } catch { /* modo privado: sin contador, la app sigue igual */ }
}

// Una apertura de la app = un ciclo de lecturas. Sirve para el promedio.
function cupoApertura() {
  try {
    const d = cupoLeer();
    d.aperturas = (d.aperturas || 0) + 1;
    localStorage.setItem(_CUPO_KEY, JSON.stringify(d));
  } catch {}
}

// Un snapshot de listener: la PRIMERA vez llegan todos los documentos; después,
// solo los que cambiaron. Contar siempre docs.length multiplicaría por diez.
function cupoSnap(coleccion, snap, primero) {
  if (!snap) return;
  const n = primero ? (snap.size ?? (snap.docs || []).length)
                    : (typeof snap.docChanges === 'function' ? snap.docChanges().length : 0);
  cupoContar(coleccion, n);
}

function cupoTotal(d) {
  return Object.values((d || cupoLeer()).cols).reduce((s, n) => s + n, 0);
}

// ── Debounce ───────────────────────────────────────────────
function debounce(fn, ms = 300) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

// ── Gestión de listeners Firestore ────────────────────────
// Cancela un listener existente antes de crear uno nuevo.
// Uso: myListener = safeListener(myListener, () => db.collection(...).onSnapshot(...));
function safeListener(current, creator) {
  if (typeof current === 'function') current();
  return creator();
}

// ══════════════════════════════════════════════════════════
//  BÚSQUEDA: normalización + sinónimos del rubro
// ══════════════════════════════════════════════════════════

// Quita acentos y pasa a minúsculas. Para búsquedas tolerantes a tildes.
//   "Módulo" → "modulo", "iPhoneÉ" → "iphonee"
function normalizeText(s) {
  return String(s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036F]/g, '');
}

// Sinónimos comunes en el rubro celulares — buscar uno encuentra los otros
// del grupo. Ej: buscar "modulo" matchea "pantalla", "display", "lcd", etc.
// Para agregar más grupos, sumá un array al final de SEARCH_SYNONYMS.
const SEARCH_SYNONYMS = [
  ['modulo', 'pantalla', 'display', 'lcd'],
  ['bateria', 'pila'],
  ['cargador', 'fuente'],
  ['auricular', 'audifono'],
  ['funda', 'cover', 'case'],
  ['vidrio', 'templado', 'glass', 'hidrogel', 'protector'],
  ['tactil', 'touch'],
  ['parlante', 'altavoz', 'speaker', 'buzzer'],
  ['microfono', 'mic'],
  ['camara', 'cam'],
  ['conector', 'pin'],
  ['flex', 'placa'],
];

// Mapa precomputado: palabra → array con todos sus sinónimos (incluida ella).
const _SYN_MAP = (() => {
  const m = new Map();
  for (const group of SEARCH_SYNONYMS) {
    const norm = group.map(normalizeText);
    for (const w of norm) m.set(w, norm);
  }
  return m;
})();

// ══════════════════════════════════════════════════════════
//  COTIZACIÓN DEL DÓLAR — accesible desde cualquier página
// ══════════════════════════════════════════════════════════

let _cachedDolar = null;

// Devuelve el dólar actual (sync, cacheado). null si no hay valor.
function getCurrentDolar() {
  if (_cachedDolar > 0) return _cachedDolar;
  // Intentar leer de localStorage (manual override)
  const manual = parseInt(localStorage.getItem('dolarManual')) || 0;
  if (manual > 0) { _cachedDolar = manual; return manual; }
  // Compat: si app.js está cargado y ya seteó dolarBlue
  if (typeof dolarBlue !== 'undefined' && dolarBlue > 0) {
    _cachedDolar = dolarBlue;
    return dolarBlue;
  }
  return null;
}

// Asegura que tengamos el dólar cargado. Lee localStorage → Firestore → API.
// Pasale tu instancia de db de Firestore para el fallback.
async function ensureDolar(db) {
  // 1. localStorage (manual)
  const manual = parseInt(localStorage.getItem('dolarManual')) || 0;
  if (manual > 0) { _cachedDolar = manual; return manual; }
  // 2. Firestore (compartido entre dispositivos)
  if (db) {
    try {
      const doc = await db.collection('config').doc('appSettings').get();
      const v = doc.exists ? (doc.data().dolarManual || 0) : 0;
      if (v > 0) {
        _cachedDolar = v;
        localStorage.setItem('dolarManual', v);
        return v;
      }
    } catch {}
  }
  // 3. API pública (fallback)
  try {
    const r = await fetch('https://dolarapi.com/v1/dolares/blue');
    const d = await r.json();
    const v = Math.round(d.venta || d.compra || 0) + 10;
    if (v > 0) { _cachedDolar = v; return v; }
  } catch {}
  return null;
}

// Devuelve true si haystack matchea TODOS los tokens del query (cada uno
// expandido con sus sinónimos). Tolerante a acentos y mayúsculas.
//
//   searchMatch("Módulo iPhone 14", "modulo 14")  → true
//   searchMatch("Pantalla Samsung",  "modulo")     → true (sinónimos)
//   searchMatch("Cargador 25W",      "fuente")     → true (sinónimos)
//   searchMatch("Vidrio templado",   "glass")      → true (sinónimos)
//
// haystack puede ser string o array de strings (se concatena).
function searchMatch(haystack, query) {
  if (!query) return true;
  const hay = normalizeText(Array.isArray(haystack) ? haystack.join(' ') : haystack);
  const tokens = normalizeText(query).split(/\s+/).filter(Boolean);
  if (!tokens.length) return true;
  return tokens.every(t => {
    const synGroup = _SYN_MAP.get(t) || [t];
    return synGroup.some(syn => hay.includes(syn));
  });
}

// ══════════════════════════════════════════════════════
//  PIN — hashing seguro (PBKDF2) con migración legacy
// ══════════════════════════════════════════════════════
// Hashea un PIN con PBKDF2 (150k iteraciones) para que un PIN corto sea
// caro de romper por fuerza bruta aunque alguien lea el hash de Firestore.
async function hashPin(pin) {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw', enc.encode(String(pin)), { name: 'PBKDF2' }, false, ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: enc.encode('scf_owner_pin_salt_v1'), iterations: 150000, hash: 'SHA-256' },
    keyMaterial, 256
  );
  return Array.from(new Uint8Array(bits)).map(b => b.toString(16).padStart(2, '0')).join('');
}

// Verifica un PIN contra el documento config/owner.
// Maneja migración: si el doc tiene `pin` (texto plano legacy) y coincide,
// lo migra a `pinHash` y borra el campo plano.
// Devuelve: { ok: bool, created: bool }  (created=true si era primer uso)
async function verifyOwnerPin(db, pin) {
  const ref = db.collection('config').doc('owner');
  const snap = await ref.get();
  const hash = await hashPin(pin);

  // Primer uso: no existe doc o no tiene ni pin ni pinHash
  if (!snap.exists || (!snap.data().pinHash && !snap.data().pin)) {
    await ref.set({ pinHash: hash, updatedAt: new Date().toISOString() }, { merge: true });
    return { ok: true, created: true };
  }

  const data = snap.data();

  // Caso moderno: comparar hash
  if (data.pinHash) {
    return { ok: data.pinHash === hash, created: false };
  }

  // Caso legacy: PIN en texto plano → comparar y migrar si coincide
  if (data.pin) {
    if (data.pin === String(pin)) {
      // Migrar a hash y borrar el plano
      try {
        await ref.set({
          pinHash: hash,
          pin: firebase.firestore.FieldValue.delete(),
          updatedAt: new Date().toISOString(),
        }, { merge: true });
      } catch (e) { console.warn('PIN migration:', e); }
      return { ok: true, created: false };
    }
    return { ok: false, created: false };
  }

  return { ok: false, created: false };
}

// ── Métodos de pago ─────────────────────────────
// El método se guarda como texto, y hubo dos escrituras del mismo:
// "MercadoPago" (los botones de la caja) y "Mercado Pago" (el listado por
// defecto del alta de stock, ya corregido). Sin unificar, el desglose del
// cierre muestra DOS métodos donde hay uno.
//
// Los documentos viejos NO se reescriben — la app no rompe datos que ya están
// en Firestore. Se normaliza al LEER, que arregla el pasado y el futuro.
const _METODOS_CANON = ['Efectivo', 'Transferencia', 'MercadoPago',
                        'Tarjeta débito', 'Tarjeta crédito', 'Dólares', 'Transferencia USD'];
function metodoCanonico(m) {
  const s = String(m == null || m === '' ? 'Efectivo' : m);
  const k = s.toLowerCase().replace(/\s+/g, '');
  return _METODOS_CANON.find(c => c.toLowerCase().replace(/\s+/g, '') === k) || s;
}

// ══════════════════════════════════════════
//  LLAMADAS A NUESTRAS FUNCIONES DE /api
// ══════════════════════════════════════════
// Las funciones de /api están abiertas en internet, así que ahora exigen el
// token de sesión de Firebase para saber que la llamada sale de una cuenta del
// negocio. Este envoltorio lo engancha solo: usalo en vez de fetch() para
// cualquier URL que arranque con /api/.
async function apiFetch(url, opts = {}) {
  const headers = Object.assign({ 'Content-Type': 'application/json' }, opts.headers || {});
  try {
    const u = (typeof _fbAuth === 'function') ? _fbAuth().currentUser : null;
    if (u) headers['Authorization'] = 'Bearer ' + (await u.getIdToken());
  } catch (e) {
    console.warn('[api] no se pudo leer el token de sesión:', e);
  }
  const res = await fetch(url, Object.assign({}, opts, { headers }));
  if (res.status === 401) {
    // Se avisa fuerte: varias de estas llamadas son fire-and-forget y si no
    // dejaran rastro, un rechazo se vería como "dejó de andar" sin explicación.
    console.warn('[api] ' + url + ' rechazó la sesión (401). ' +
      'Cerrá sesión y volvé a entrar; si sigue, la cuenta no está en la allowlist.');
  }
  return res;
}

// ══════════════════════════════════════════
//  TELEGRAM — aviso de movimientos al dueño
//  Fire-and-forget: jamás bloquea ni rompe la operación que avisa.
// ══════════════════════════════════════════
function tgNotify(texto) {
  try {
    // Toggle: apagable desde Configuración → Notificaciones (default: prendido)
    if (typeof getNotifConfig === 'function') {
      const cfg = getNotifConfig();
      if (cfg?.telegram?.enabled === false) return;
    }
    apiFetch('/api/telegram-notify', {
      method: 'POST',
      body: JSON.stringify({ text: String(texto || '') }),
    }).catch(() => {});
  } catch { /* nunca romper la app por una notificación */ }
}

// Hora corta AR para los mensajes de Telegram
function tgHora() {
  return new Date().toLocaleTimeString('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit',
  });
}

// Formato $ para los mensajes
function tgMonto(n) {
  return '$' + Math.round(Number(n) || 0).toLocaleString('es-AR');
}

// ══════════════════════════════════════════════════════════
//  LO QUE USAN TODAS LAS PANTALLAS
//  ─────────────────────────────────────────────────────────
//  El aviso de abajo, el menú deslizante y el modo oscuro estaban copiados en
//  app.js, caja.js y placas.js — tres copias que se fueron separando solas.
//  El `toast` de la caja, por ejemplo, armaba la clase `toast-error`, que no
//  existe en el CSS: en la pantalla que maneja plata, un error se veía igual
//  que un "guardado". Y el modo oscuro de la caja actualizaba el ícono de UN
//  botón y el de app.js el de todos.
//
//  Ahora hay una sola copia acá. utils.js lo cargan index.html, caja.html,
//  placas.html, login.html y bulk-edit: lo que se arregle acá, se arregla en
//  todos lados.
// ══════════════════════════════════════════════════════════

// ── Aviso de abajo ──
// Usa el div #toast si la página lo trae (index.html) y si no lo crea. Las
// clases son las del CSS de siempre: success, error, info.
let _toastTimer = null;
function toast(msg, tipo) {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.className = 'toast ' + (tipo || 'info');
  // Arriba de todo. El CSS le da 999 y los cuadros nuevos (equipos para
  // arreglar, estados, lista de precios) van en 2000: el aviso quedaba
  // DETRÁS. Imprimiendo desde otro equipo no se veía "🖨️ Mandado a la
  // impresora" y parecía que no hacía nada (y se tocaba dos veces).
  if (el.style) el.style.zIndex = '100000';
  // Un respiro antes de `show` para que la transición se vea también la
  // primera vez, cuando el div acaba de nacer.
  setTimeout(() => el.classList.add('show'), 10);
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => el.classList.remove('show'), 3000);
}

// ── Menú deslizante de abajo ──
// Las páginas que no tienen el markup del sheet (placas) no revientan: se sale.
let _sheetItems = [];
let _sheetHideTimer = null;   // cancelable: un close en transición no tapa un open nuevo

function openSheet(title, items) {
  if (_sheetHideTimer) { clearTimeout(_sheetHideTimer); _sheetHideTimer = null; }
  _sheetItems = items.filter(it => !it.hide);
  const titleEl = document.getElementById('sheet-title');
  const cont    = document.getElementById('sheet-items');
  const overlay = document.getElementById('sheet-overlay');
  const sheet   = document.getElementById('sheet');
  if (!titleEl || !cont || !overlay || !sheet) return;

  titleEl.textContent = title || '';
  cont.innerHTML = _sheetItems.map((it, i) => {
    if (it.divider) return '<div class="sheet-sep"></div>';
    const cls = 'sheet-item' + (it.danger ? ' sheet-item--danger' : '');
    return `<button class="${cls}" type="button" data-i="${i}" onclick="_sheetItemClick(${i})">
      <span class="sheet-item-icon">${it.icon || ''}</span>
      <span class="sheet-item-label">${it.label}</span>
      ${it.sub ? `<span class="sheet-item-sub">${it.sub}</span>` : ''}
    </button>`;
  }).join('');

  overlay.classList.remove('hidden');
  sheet.classList.remove('hidden');
  requestAnimationFrame(() => sheet.classList.add('sheet--open'));
}

// Un GRUPO dentro de un menú: una sola opción que abre otra hoja con las de
// adentro, y un "Volver" al final. Los menús habían llegado a catorce opciones
// de un tirón; una lista así no se lee, se busca.
//
// `volver` es la función que vuelve a abrir el menú de afuera. Si por permisos
// quedaran escondidas TODAS las de adentro, el grupo tampoco se muestra: una
// puerta que no lleva a ningún lado es peor que no tenerla.
function sheetGrupo(volver, titulo, icon, label, sub, items) {
  const visibles = (items || []).filter(it => !it.hide);
  return {
    icon, label, sub,
    hide: !visibles.some(it => !it.divider),
    submenu: () => openSheet(titulo, visibles.concat([
      { divider: true },
      { icon: '↩️', label: 'Volver', submenu: volver },
    ])),
  };
}

function closeSheet() {
  const overlay = document.getElementById('sheet-overlay');
  const sheet   = document.getElementById('sheet');
  if (!sheet) return;
  sheet.classList.remove('sheet--open');
  if (_sheetHideTimer) clearTimeout(_sheetHideTimer);
  _sheetHideTimer = setTimeout(() => {
    overlay?.classList.add('hidden');
    sheet.classList.add('hidden');
    _sheetHideTimer = null;
  }, 280);
}

function _sheetItemClick(i) {
  const it = _sheetItems[i];
  if (!it) return;
  // `submenu` abre otra hoja en el mismo lugar. No se cierra primero: si se
  // cerrara, la de adentro entraría 220 ms después y se vería el salto.
  if (typeof it.submenu === 'function') { it.submenu(); return; }
  closeSheet();
  if (it.onClick) setTimeout(() => it.onClick(), 220);
}

// ── Modo oscuro ──
function toggleDarkMode() {
  const oscuro = document.body.classList.toggle('dark');
  try { localStorage.setItem('darkMode', oscuro ? '1' : '0'); } catch {}
  _updateDarkIcon();
}
function initDarkMode() {
  let oscuro = false;
  try { oscuro = localStorage.getItem('darkMode') === '1'; } catch {}
  document.body.classList.toggle('dark', oscuro);
  _updateDarkIcon();
}
// TODOS los botones, no solo el primero: hay pantallas con el botón repetido
// en varios menús y quedaba uno con el sol y otro con la luna.
function _updateDarkIcon() {
  const oscuro = document.body.classList.contains('dark');
  document.querySelectorAll('.dark-toggle-btn').forEach(btn => {
    const ico = btn.querySelector('.dark-icon');
    if (ico) ico.textContent = oscuro ? '☀️' : '🌙';
    else btn.textContent = oscuro ? '☀️' : '🌙';
    btn.title = oscuro ? 'Modo claro' : 'Modo oscuro';
  });
}

// ══════════════════════════════════════════════════════════
//  CÓDIGOS INTERNOS PARA ETIQUETAS (TP00001, TP00002…)
// ══════════════════════════════════════════════════════════
//  Los accesorios y los repuestos que no vienen con código de fábrica igual
//  necesitan uno para poder etiquetarlos y escanearlos en la caja.
//
//  El número sale de UN contador en Firestore y no del máximo que haya en la
//  lista, porque las dos colecciones se cargan en páginas distintas: los
//  accesorios viven en la caja y los repuestos en la pantalla de stock. Sin un
//  contador común, generar códigos en una le pisaría los de la otra — y la
//  caja, al escanear, busca primero en accesorios y después en repuestos: dos
//  cosas con el mismo código serían la misma cosa.
//
//  `maxLocal` es un paracaídas: si el contador todavía no existe (o alguien lo
//  borró), arranca por encima del código más alto que haya a la vista.
const TP_COD_PREFIJO = 'TP';

// El TP##### más alto de una lista de productos/repuestos. 0 si no hay ninguno.
function tpMaxCodigoLocal(lista) {
  return (Array.isArray(lista) ? lista : []).reduce((max, p) => {
    const m = /^TP(\d{3,})$/.exec(String((p && p.codigo) || '').trim());
    return m ? Math.max(max, Number(m[1])) : max;
  }, 0);
}

function tpFormatoCodigo(n) { return TP_COD_PREFIJO + String(n).padStart(5, '0'); }

// Reserva `cuantos` códigos y devuelve el array. Una lectura y una escritura
// por tanda, no por artículo.
async function tpReservarCodigos(db, cuantos, maxLocal) {
  const n = Math.max(0, Number(cuantos) || 0);
  if (!n) return [];
  const ref = db.collection('config').doc('etiquetasMeta');
  let ultimo = 0;
  try {
    const snap = await ref.get();
    if (snap.exists) ultimo = Number(snap.data().ultimoCodigo) || 0;
  } catch (e) { console.warn('[codigos] leer contador:', e); }
  ultimo = Math.max(ultimo, Number(maxLocal) || 0);
  const codigos = [];
  for (let i = 1; i <= n; i++) codigos.push(tpFormatoCodigo(ultimo + i));
  await ref.set({ ultimoCodigo: ultimo + n, updatedAt: new Date().toISOString() }, { merge: true });
  return codigos;
}

// ══════════════════════════════════════════════════════════
//  IMEI — validación
// ══════════════════════════════════════════════════════════
// Un IMEI son 15 dígitos y el último es un verificador Luhn (el mismo
// algoritmo de las tarjetas). Con eso se agarra el 90% de los errores de
// tipeo: un dígito cambiado o dos dados vuelta rompen el verificador.
//
// NO bloquea. El cliente está parado en el mostrador y a veces lo que hay que
// cargar es lo que dice la caja, aunque no cierre. Lo que hace es avisar
// mientras escribís (en rojo, al lado del campo) y volver a preguntar antes
// de guardar. Casi siempre el error se corrige antes de llegar a guardar.

function imeiDigitos(v) { return String(v ?? '').replace(/\D/g, ''); }

// Verificador Luhn sobre los 15 dígitos (los 14 primeros + el de control).
function imeiLuhnOk(d) {
  if (!/^\d{15}$/.test(d)) return false;
  let suma = 0;
  for (let i = 0; i < 15; i++) {
    let n = +d[i];
    // Se duplican las posiciones pares empezando por la segunda (índice 1)
    if (i % 2 === 1) { n *= 2; if (n > 9) n -= 9; }
    suma += n;
  }
  return suma % 10 === 0;
}

// Dígito verificador (Luhn) de los primeros 14. Sirve para las etiquetas que
// traen el IMEI sin el verificador.
function imeiVerificador(d14) {
  if (!/^\d{14}$/.test(d14)) return '';
  let suma = 0;
  for (let i = 0; i < 14; i++) {
    let n = +d14[i];
    if (i % 2 === 1) { n *= 2; if (n > 9) n -= 9; }
    suma += n;
  }
  return String((10 - (suma % 10)) % 10);
}

// El IMEI que hay adentro de un código escaneado, o null.
// La etiqueta de la caja no viene limpia: puede decir "IMEI1:35693803564380 9",
// traer el IMEI pegado al número de serie, o ser el código de barras del
// producto (un EAN que no tiene nada que ver). Por eso no se toma cualquier
// número: tiene que cerrar por Luhn.
function imeiDesdeCodigo(raw) {
  const d = imeiDigitos(raw);
  if (d.length < 14) return null;
  // Una ventana de 15 dígitos que cierre
  for (let i = 0; i + 15 <= d.length; i++) {
    const cand = d.slice(i, i + 15);
    if (imeiLuhnOk(cand)) return cand;
  }
  // Etiquetas que traen los 14 sin el verificador
  if (d.length === 14) {
    const completo = d + imeiVerificador(d);
    if (imeiLuhnOk(completo)) return completo;
  }
  return null;
}

// Estado del campo: sirve para el cartelito y para el aviso al guardar.
function imeiEstado(v) {
  const d = imeiDigitos(v);
  if (!d) return { vacio: true, ok: true, digitos: 0, msg: '' };
  if (d.length < 15) return { vacio: false, ok: false, digitos: d.length,
                              msg: `${d.length}/15 dígitos` };
  if (d.length > 15) return { vacio: false, ok: false, digitos: d.length,
                              msg: `${d.length} dígitos: un IMEI tiene 15` };
  if (!imeiLuhnOk(d)) return { vacio: false, ok: false, digitos: 15,
                               msg: '15 dígitos pero el número no cierra — revisá *#06#' };
  return { vacio: false, ok: true, digitos: 15, msg: '✓ IMEI válido' };
}

// Engancha el aviso en vivo a un campo. Crea el cartelito solo, así no hay
// que tocar el HTML de cada formulario.
function imeiWatch(inputId) {
  const inp = document.getElementById(inputId);
  if (!inp || inp._imeiWatch) return;
  inp._imeiWatch = true;
  let hint = document.getElementById(inputId + '-hint');
  if (!hint) {
    hint = document.createElement('span');
    hint.id = inputId + '-hint';
    hint.className = 'imei-hint';
    inp.insertAdjacentElement('afterend', hint);
  }
  const pintar = () => {
    const e = imeiEstado(inp.value);
    hint.textContent = e.msg;
    hint.classList.toggle('imei-hint--mal', !e.vacio && !e.ok);
    hint.classList.toggle('imei-hint--ok', !e.vacio && e.ok);
    inp.classList.toggle('imei-mal', !e.vacio && !e.ok);
  };
  inp.addEventListener('input', pintar);
  inp.addEventListener('blur', pintar);
  pintar();
}

// Antes de guardar: si hay algo cargado y no cierra, preguntar una vez.
// Devuelve true si se puede seguir.
function imeiConfirmar(valor, etiqueta) {
  const e = imeiEstado(valor);
  if (e.ok) return true;
  return confirm(`⚠️ El ${etiqueta || 'IMEI'} no parece válido:\n${e.msg}\n\n`
    + 'Marcá *#06# en el equipo para verlo.\n\n¿Guardar igual?');
}
// ══════════════════════════════════════════════════════════════
//  💳 Comisión de tarjetas (Getnet)
// ══════════════════════════════════════════════════════════════
// En la caja se anota lo que paga el cliente (con el recargo de tarjeta),
// pero Getnet no deposita eso: se queda con su comisión. Antes la ganancia
// de una venta con tarjeta salía inflada y no había forma de saber cuánto
// iba a entrar de verdad.
//
// El dueño carga una vez cuánto le descuenta Getnet (💳 en el menú de la
// caja). Cada cobro con tarjeta guarda:
//   comisionTarjeta  → lo que se queda Getnet
//   netoTarjeta      → lo que te depositan de la parte con tarjeta
// y a la ganancia del movimiento se le resta la comisión.
//
// Config: `config/tarjetas` { debito: %, credito: % }. Se lee una vez por
// sesión y queda guardada en el dispositivo (para cobrar sin esperar).
const TP_TARJETA_METODOS = { 'Tarjeta débito': 'debito', 'Tarjeta crédito': 'credito' };
let _tpTarjetasLeidas = false;

function tarjetaCfg() {
  try {
    const c = JSON.parse(localStorage.getItem('tpTarjetas') || 'null');
    if (c && typeof c === 'object') return { debito: Number(c.debito) || 0, credito: Number(c.credito) || 0 };
  } catch {}
  return { debito: 0, credito: 0 };
}

function tarjetaCargar() {
  if (_tpTarjetasLeidas || typeof db === 'undefined' || !db) return Promise.resolve(tarjetaCfg());
  _tpTarjetasLeidas = true;
  return db.collection('config').doc('tarjetas').get().then(d => {
    if (d.exists) {
      const c = d.data() || {};
      try { localStorage.setItem('tpTarjetas', JSON.stringify({ debito: Number(c.debito) || 0, credito: Number(c.credito) || 0 })); } catch {}
    }
    return tarjetaCfg();
  }).catch(() => tarjetaCfg());
}

// ── Las formas de pago de un movimiento: [[metodo, monto], …] ──
// Alan (03/12): "un equipo que me lo pagaron en 3 formas de pago diferentes,
// y además le tomé un equipo en parte de pago". Hasta acá un cobro tenía como
// mucho dos (metodoPago + metodoPago2/monto2). Con 3 o más se guarda la lista
// entera en `pagos: [{ metodo, monto }]` (pagos-varios.js); con 1 o 2 se
// sigue guardando como siempre. Todo lo que suma plata por forma de pago
// (totales, efectivo del cierre, Getnet, informes, Telegram) lee por acá o
// con la misma regla: si hay `pagos`, manda la lista.
function movPagos(mov) {
  if (!mov) return [];
  if (Array.isArray(mov.pagos) && mov.pagos.length) {
    return mov.pagos.map(p => [String((p && p.metodo) || 'Efectivo'), Number(p && p.monto) || 0]).filter(([, n]) => n > 0);
  }
  const monto = Number(mov.monto) || 0;
  const m2 = Number(mov.monto2) || 0;
  const r = [[mov.metodoPago || 'Efectivo', monto - (mov.metodoPago2 && m2 > 0 ? m2 : 0)]];
  if (mov.metodoPago2 && m2 > 0) r.push([mov.metodoPago2, m2]);
  return r;
}

// Cuánto se queda Getnet de un movimiento. Contempla el pago dividido
// (parte en efectivo y parte con tarjeta): solo la parte con tarjeta paga.
function tarjetaCalculo(mov, cfg) {
  cfg = cfg || tarjetaCfg();
  const partes = movPagos(mov);
  let cobrado = 0, comision = 0;
  partes.forEach(([met, plata]) => {
    const k = TP_TARJETA_METODOS[met];
    if (!k || !(plata > 0)) return;
    cobrado += plata;
    comision += plata * (Number(cfg[k]) || 0) / 100;
  });
  comision = Math.round(comision);
  return { cobrado, comision, neto: cobrado - comision };
}

// Se llama justo antes de guardar un ingreso en la caja. Cambia `mov`.
// ══════════════════════════════════════════════════════════
//  COSTO DE UNA REPARACIÓN → GANANCIA DE SU COBRO
// ══════════════════════════════════════════════════════════
// Alan (10/11): "necesito cargar los costos de todo… de las reparaciones ya
// ingresadas y las que ingresen luego". El tablero suma la ganancia que
// quedó guardada en el cobro de la caja (gananciaARS), calculada el día del
// cobro. Dos problemas:
//   1) si el costo se cargaba DESPUÉS de cobrar, el cobro seguía con la
//      ganancia sin costo (la reparación parecía ganar el precio entero);
//   2) las cobradas DESDE LA CAJA no guardaban ganancia de la reparación:
//      en el tablero contaban $0.
// repActualizarCobro corrige el cobro cada vez que se carga o cambia el costo.

// El costo de la reparación: el que se escribió a mano o, si no hay, el del
// repuesto que se descontó al marcarla lista.
function repCostoEfectivo(r) {
  return Number(r && r.costo) > 0 ? Number(r.costo) : (Number(r && r.costoRepuesto) || 0);
}

// ── El precio que se puso recién al cobrar ──────────────────
// Alan (25/11): "a veces cuando entra una reparación no se pone el precio,
// pero sí cuando se cobra, y no está cruzada esa info". Las estadísticas de
// reparaciones (recaudado, ganancia, ticket promedio) salen de repairs.monto:
// una de $40.000 cobrada en la caja figuraba $0. Ahora, si la orden NO tenía
// precio, el precio es lo cobrado más la seña. Si ya tenía uno y se cobró
// distinto (un descuento, un redondeo), el de la orden no se toca.
function repPrecioDesdeCobro(r, cobradoAhora) {
  if (Number(r && r.monto) > 0) return 0;
  const total = Math.round((Number(cobradoAhora) || 0) + (Number(r && r.sena) || 0));
  return total > 0 ? total : 0;
}

// Para las que ya se cobraron sin precio: cuánto entró por cada orden, según
// sus movimientos de caja vinculados (seña + cobro, solo la parte de la
// reparación si se llevó algo más). Si la seña de la orden es mayor que las
// señas que hay en la caja (una seña vieja cargada a mano), manda la de la orden.
function repCobradoDeMovs(r, movs) {
  let senas = 0, cobros = 0;
  (movs || []).forEach(m => {
    if (!m || m.tipo !== 'ingreso' || m.repairId !== r.id) return;
    if (m.esSena) senas += Number(m.monto) || 0;
    else if (repEsCobro(m)) cobros += Number(m.montoReparacion) > 0 ? Number(m.montoReparacion) : (Number(m.monto) || 0);
  });
  if (!(cobros > 0)) return 0;   // sin el cobro no se sabe el precio (la seña sola no alcanza)
  return Math.round(cobros + Math.max(senas, Number(r.sena) || 0));
}

// Busca en la caja el precio de las órdenes cobradas sin precio. Lee solo
// los movimientos de esas órdenes, de a 30 (lo máximo de un "in" de
// Firestore): no recorre la caja entera. No guarda nada: devuelve
// [{ id, monto }] para mostrarlo y que se revise antes.
async function repPreciosDesdeCaja(repairs) {
  const sin = (repairs || []).filter(r => r && r.id && !(Number(r.monto) > 0));
  const out = [];
  for (let i = 0; i < sin.length; i += 30) {
    const tanda = sin.slice(i, i + 30);
    const snap = await db.collection('caja_movimientos').where('repairId', 'in', tanda.map(r => r.id)).get();
    const movs = snap.docs.map(d => d.data());
    tanda.forEach(r => { const monto = repCobradoDeMovs(r, movs); if (monto > 0) out.push({ id: r.id, monto }); });
  }
  return out;
}

// Lo que hay que cambiarle al cobro. `costoViejo` es el costo con el que se
// cobró (r.costo de ese momento), para los cobros de antes de esta marca.
function repGananciaPatch(mov, r, costoNuevo, costoViejo) {
  const cn = Math.max(0, Math.round(Number(costoNuevo) || 0));
  // Si en el mismo cobro hay artículos sin costo, la venta sigue "sin costo"
  const patch = { costoReparacionARS: cn, sinCosto: !(cn > 0) || (Number(mov.itemsSinCosto) || 0) > 0 };
  const gan = typeof mov.gananciaARS === 'number' ? mov.gananciaARS : null;
  if (mov.costoReparacionARS != null) {
    // Ya incluye la reparación con un costo conocido: se corrige la diferencia
    const delta = cn - (Number(mov.costoReparacionARS) || 0);
    patch.gananciaARS = (gan || 0) - delta;
    patch.costoARSTotal = Math.max(0, (Number(mov.costoARSTotal) || 0) + delta);
  } else if (mov.repairMode || gan === null) {
    // Cobrada desde la caja (o muy vieja): la ganancia no tenía la reparación.
    // Se suma la de la orden entera, como en el cobro desde la ficha. La
    // comisión de la tarjeta se descontaba aparte en los cobros sin ganancia;
    // ahora que la tiene, va adentro.
    const precioOrden = Number(r && r.monto) || Number(mov.montoReparacion) || Number(mov.monto) || 0;
    const base = gan !== null ? gan : -(Number(mov.comisionTarjeta) || 0);
    patch.gananciaARS = base + (precioOrden - cn);
    patch.costoARSTotal = (Number(mov.costoARSTotal) || 0) + cn;
  } else {
    // Cobrada desde la ficha, antes de esta marca: se cobró con costoViejo
    const delta = cn - (Number(costoViejo) || 0);
    patch.gananciaARS = gan - delta;
    patch.costoARSTotal = Math.max(0, (Number(mov.costoARSTotal) || 0) + delta);
  }
  return patch;
}

// ¿Este movimiento es el cobro de la reparación? (no la seña)
function repEsCobro(m) {
  return !!m && m.tipo === 'ingreso' && !m.esSena && (m.esCobro || m.repairMode === 'cobro' || typeof m.gananciaARS === 'number');
}

async function repActualizarCobro(r, costoNuevo, costoViejo) {
  if (!r || !r.id || typeof db === 'undefined') return 0;
  try {
    const snap = await db.collection('caja_movimientos').where('repairId', '==', r.id).get();
    const cobros = snap.docs.filter(d => repEsCobro(d.data()));
    for (const d of cobros) await d.ref.update(repGananciaPatch(d.data(), r, costoNuevo, costoViejo));
    return cobros.length;
  } catch (e) {
    console.error('[costo reparación] cobro:', e);
    return 0;
  }
}

function tarjetaAplicar(mov) {
  try {
    if (!mov || mov.tipo === 'egreso') return mov;
    tarjetaCargar();   // para la próxima, si todavía no se leyó
    const r = tarjetaCalculo(mov);
    if (!(r.cobrado > 0) || !(r.comision > 0)) return mov;
    mov.comisionTarjeta = r.comision;
    mov.netoTarjeta = r.neto;
    if (typeof mov.gananciaARS === 'number') mov.gananciaARS -= r.comision;
  } catch (e) { console.warn('[tarjeta]', e); }
  return mov;
}


// ══════════════════════════════════════════════════════════
//  COTIZACIÓN DEL BLUE — para MOSTRAR
// ══════════════════════════════════════════════════════════
// Trae compra y venta por separado, que es lo que se le canta a un cliente
// que paga en dólares.
//
// OJO: esto NO es el número con el que la app hace las cuentas. Para convertir
// se usa getCurrentDolar() (la venta con el recargo del local, o el valor
// cargado a mano). Son dos cosas distintas a propósito y la barra muestra las
// dos, si no el dueño ve "venta 1.545" y la app convirtiendo a otro número y
// no entiende por qué.
//
// No toca el cupo de Firebase: es una API pública, no Firestore. Se cachea
// 10 minutos para no llamarla en cada pantalla.
const _DOLAR_TTL_MS = 10 * 60 * 1000;
let _dolarDet = null;

async function dolarDetalle(forzar) {
  const manual = parseInt(localStorage.getItem('dolarManual')) || 0;
  if (manual > 0) {
    return { manual: true, compra: null, venta: null, usa: manual, at: null };
  }
  if (!forzar && _dolarDet && (Date.now() - _dolarDet.t) < _DOLAR_TTL_MS) return _dolarDet;
  try {
    const r = await fetch('https://dolarapi.com/v1/dolares/blue');
    const d = await r.json();
    const compra = Math.round(Number(d.compra) || 0);
    const venta  = Math.round(Number(d.venta) || 0);
    if (!venta && !compra) return _dolarDet;
    _dolarDet = { manual: false, compra, venta, at: d.fechaActualizacion || null, t: Date.now() };
    return _dolarDet;
  } catch {
    return _dolarDet;   // si se cayó la API, lo último que sabíamos
  }
}

// Hora de la última actualización, en formato de acá.
function dolarHora(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString('es-AR', {
      timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit',
    });
  } catch { return ''; }
}

// ══════════════════════════════════════════
//  WHATSAPP — abrir la app de escritorio directo
// ══════════════════════════════════════════
// Los enlaces https://wa.me/… pasan por una página de WhatsApp que pregunta
// si abrir la app o WhatsApp Web: un clic más en cada mensaje. En la PC que
// tiene WhatsApp de escritorio instalado, se activa "WhatsApp: abrir la app"
// (menú) y los enlaces van por whatsapp://send, que abre la app directo con
// el chat y el texto. Es por dispositivo: el celular y las PCs sin la app
// siguen con wa.me, que en el celular ya abre la app sola.
//
// OJO: solo para lo que abre el que está usando la app. Los QR impresos y la
// página de seguimiento los abre el CLIENTE en su celular: esos siguen con
// wa.me, que funciona en cualquier lado.
const _WA_APP_KEY = 'waApp';
// Sin elegir nada, en una COMPUTADORA va por la app de escritorio (es lo que
// se quiere en el local: sin pestañas de wa.me que quedan abiertas). En el
// celular no hace falta: ahí wa.me ya abre la app sola.
function _waEsCompu() {
  try {
    const ua = navigator.userAgent || '';
    return !/Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  } catch { return false; }
}
function waAppActiva() {
  let v = null;
  try { v = localStorage.getItem(_WA_APP_KEY); } catch {}
  if (v === '1') return true;
  if (v === '0') return false;
  return _waEsCompu();
}
function toggleWaApp() {
  if (typeof closeSheet === 'function') closeSheet();
  const activar = !waAppActiva();
  try { localStorage.setItem(_WA_APP_KEY, activar ? '1' : '0'); } catch {}
  if (typeof toast === 'function') {
    toast(activar ? '🟢 WhatsApp se abre en la app de escritorio (en esta PC)' : '🟢 WhatsApp vuelve a abrir con wa.me', 'success');
  }
}
// https://wa.me/549…?text=… → whatsapp://send?phone=549…&text=… (si está activo)
function waConvertir(url) {
  const u = String(url || '');
  if (!waAppActiva()) return u;
  const m = u.match(/^https:\/\/wa\.me\/(\d*)\/?(?:\?(.*))?$/);
  if (!m) return u;
  let texto = '';
  try { texto = new URLSearchParams(m[2] || '').get('text') || ''; } catch {}
  return 'whatsapp://send?' + (m[1] ? 'phone=' + m[1] + '&' : '') + 'text=' + encodeURIComponent(texto);
}
// Abre el enlace. La app de escritorio se abre en la misma pestaña (whatsapp://
// no navega: solo lanza la app); wa.me, en una pestaña nueva como siempre.
function waAbrir(url) {
  const u = waConvertir(url);
  if (u.startsWith('whatsapp:')) {
    // Si la app se abre, la ventana pierde el foco. Si a los 4 segundos sigue
    // acá, lo más probable es que esta PC no tenga WhatsApp de escritorio: se
    // avisa cómo volver a wa.me en vez de dejar el botón "sin hacer nada".
    let salio = false;
    const marcar = () => { salio = true; };
    window.addEventListener('blur', marcar, { once: true });
    document.addEventListener('visibilitychange', marcar, { once: true });
    location.href = u;
    setTimeout(() => {
      window.removeEventListener('blur', marcar);
      document.removeEventListener('visibilitychange', marcar);
      if (!salio && typeof toast === 'function') {
        toast('¿No se abrió WhatsApp? Si esta PC no lo tiene instalado, en el menú tocá "💬 WhatsApp: abrir la app" para volver a wa.me', 'info');
      }
    }, 4000);
    return null;
  }
  return window.open(u, '_blank');
}

// ══════════════════════════════════════════════════════════════
//  CÓDIGOS DE BARRAS — comparar lo que lee el lector con lo guardado
// ══════════════════════════════════════════════════════════════
//  La comparación era `===` pelado y por eso había códigos que no leían
//  nunca, siempre los mismos:
//
//   · El CERO DE ADELANTE. La misma etiqueta sale como UPC de 12 cifras o
//     como EAN de 13 con un cero adelante, según el lector y según de dónde
//     se copió el número. "7790895000997" y "07790895000997" son el mismo
//     producto y no se encontraban entre ellos.
//   · Un ESPACIO o un GUIÓN de más al cargarlo a mano o al importar de Excel.
//   · MAYÚSCULAS en los nuestros: "TP00041" contra "tp00041".
//
//  No se toca lo guardado: se comparan normalizados.

function tpCodNorm(v) {
  return String(v == null ? '' : v).trim().toUpperCase().replace(/[\s\-_.]/g, '');
}

function tpCodigosIguales(a, b) {
  const x = tpCodNorm(a), y = tpCodNorm(b);
  if (!x || !y) return false;
  if (x === y) return true;
  // Solo entre números: sacarle los ceros de adelante a "TP007" sería otro
  // código distinto.
  if (/^\d+$/.test(x) && /^\d+$/.test(y)) {
    return x.replace(/^0+/, '') === y.replace(/^0+/, '');
  }
  return false;
}

// ¿Este producto/repuesto es el del código leído? Mira el de fábrica y el
// corto que imprimimos nosotros (print.js usa el corto cuando el de fábrica
// no entra en la etiqueta).
function tpEsSuCodigo(item, cod) {
  return !!item && (tpCodigosIguales(item.codigo, cod) || tpCodigosIguales(item.codigoCorto, cod));
}


// ══════════════════════════════════════════
//  LISTAS LARGAS: se dibujan por tandas
// ══════════════════════════════════════════
// Alan (22/11, en iPhone): "está tardando mucho pasar de reparaciones a
// repuestos". Las listas (equipos, reparaciones, repuestos) se dibujaban
// ENTERAS de una: cientos de tarjetas que el iPhone tenía que acomodar cada
// vez que se mostraba la sección. Ahora arrancan con 50 y las siguientes se
// agregan solas al bajar (o con el botón). El buscador y los filtros siguen
// buscando en TODO: lo que se reparte es solo el dibujo.
const TP_TANDA = 50;
function listaPorTandas(listEl, items, pintar, pie) {
  pie = pie || '';
  if (listEl._tandas && listEl._tandas.obs) { try { listEl._tandas.obs.disconnect(); } catch {} }
  listEl._tandas = null;
  const n = items.length;
  const primera = items.slice(0, TP_TANDA).map(pintar).join('');
  if (n <= TP_TANDA) { listEl.innerHTML = primera + pie; return; }
  _tpListasEstilos();
  const st = { items, pintar, hecho: TP_TANDA, obs: null };
  listEl._tandas = st;
  listEl.innerHTML = primera + `<button type="button" class="tp-mas" data-tp-mas>${_tpMasTxt(n - TP_TANDA)}</button>` + pie;
  if (typeof listEl.querySelector !== 'function') return;
  const btn = listEl.querySelector('[data-tp-mas]');
  if (!btn) return;
  const seguir = () => {
    if (listEl._tandas !== st) return;            // la lista se volvió a dibujar
    const hasta = Math.min(n, st.hecho + TP_TANDA);
    btn.insertAdjacentHTML('beforebegin', items.slice(st.hecho, hasta).map(pintar).join(''));
    st.hecho = hasta;
    if (hasta >= n) { if (st.obs) st.obs.disconnect(); btn.remove(); return; }
    btn.textContent = _tpMasTxt(n - hasta);
  };
  btn.onclick = seguir;
  // Se agregan solas cuando el botón se acerca a la pantalla (scroll infinito)
  if (typeof IntersectionObserver === 'function') {
    st.obs = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) seguir(); }, { rootMargin: '900px 0px' });
    st.obs.observe(btn);
  }
}
function _tpMasTxt(quedan) { return `Mostrar ${Math.min(TP_TANDA, quedan)} más · quedan ${quedan}`; }

// Además, que el navegador no pinte las tarjetas que están fuera de la
// pantalla (content-visibility; los iPhone viejos lo ignoran sin problema).
function _tpListasEstilos() {
  if (typeof document === 'undefined' || !document.createElement || document.getElementById('tp-listas-css')) return;
  const st = document.createElement('style');
  st.id = 'tp-listas-css';
  st.textContent = `
  #list > .card, #rep-list > .card, #rep2-list > .card { content-visibility: auto; contain-intrinsic-size: auto 170px; }
  .tp-mas { grid-column: 1 / -1; display: block; width: 100%; margin: 6px 0 14px; padding: 13px; border-radius: 12px;
    border: 1px dashed var(--border, rgba(128,128,128,.35)); background: transparent; color: var(--accent, #C8965A);
    font: inherit; font-weight: 700; font-size: 14px; cursor: pointer; }`;
  (document.head || document.body).appendChild(st);
}
if (typeof document !== 'undefined' && document.readyState !== undefined) { try { _tpListasEstilos(); } catch {} }


// ── Horario del local en "Datos del negocio → Extra" ─────────
// Ese texto es el {HORARIO} de los WhatsApp (tp-fases.js) y sale en los
// comprobantes. Vive en Firestore, así que cuando cambió el horario
// (08/12/2026) no alcanzaba con tocar el código: tpHorarioEnExtra cambia el
// pedazo del horario viejo por el nuevo y deja el resto (Instagram, CUIT).
// Devuelve null si encontró un horario que no sabe leer: ahí mejor no tocar.
const TP_HORARIO_TXT = 'Lun y mar 9:30 a 19:30 · Mié a sáb 9:30 a 20';
const TP_HORARIO_V = 2;
function tpHorarioEnExtra(extra) {
  const s = String(extra || '').trim();
  if (!s) return TP_HORARIO_TXT;
  if (s.includes(TP_HORARIO_TXT)) return s;
  const h = '\\d{1,2}(?:[:.]\\d{2})?\\s*(?:hs?\\.?)?';
  // "Lun a Sáb 9 a 19", "Lunes a sábado de 9:30 a 19:30hs", "Lun-Sáb 9-19"
  const rango = new RegExp('lun(?:es)?\\.?\\s*(?:a|al|-)\\s*s[áa]b(?:ados?)?\\.?\\s*(?:de\\s*)?' + h + '\\s*(?:a|-)\\s*' + h, 'i');
  if (rango.test(s)) return s.replace(rango, TP_HORARIO_TXT).trim();
  // Hay horas escritas de otra forma: no adivinar
  if (/\d{1,2}(?:[:.]\d{2})?\s*(?:hs?)?\s*(?:a|-)\s*\d{1,2}/i.test(s)) return null;
  return s + ' · ' + TP_HORARIO_TXT;
}


// ── Notas del equipo: lo que ve el cliente ───────────────────
// Las notas del stock mezclan cosas del local con cosas para el cliente.
// Al poner a la venta un equipo de "Equipos para arreglar" se anota
// "Arreglado en el local: módulo · <notas del arreglo>", y el comprobante de
// venta lo imprimía como "Observaciones" (Alan, 08/12: "hay que sacar eso").
// Lo mismo con "Entró por plan canje de <otro cliente>" y "Lote: <proveedor>".
// Las notas quedan como están (el que vende las ve en el stock); esto solo
// filtra lo que sale impreso o se manda al cliente.
//  · "Arreglado en el local": desde ahí hasta el final (detrás van las notas
//    del arreglo, que también son internas, y el arreglo puede tener " · ").
//  · canje y lote: solo ese pedazo.
function tpNotasCliente(notas) {
  let s = String(notas || '');
  const i = s.search(/arreglado en el local/i);
  if (i >= 0) s = s.slice(0, i);
  return s.split('·').map(x => x.trim())
    .filter(x => x && !/^(entr[óo] por plan canje|lote:)/i.test(x))
    .join(' · ');
}

// ── Lo que se COBRÓ por un equipo vendido ────────────────────
// `precio` es el de lista: al vender desde la caja se puede cobrar otro (un
// descuento, un plan en cuotas), y ese queda en `ventaComprobante.precio`. El
// informe financiero, las estadísticas y "Equipos vendidos por mes" sumaban el
// de lista y daban más plata y más ganancia de la real (visto el 28/12).
function precioCobrado(p) {
  const vc = p && p.ventaComprobante;
  return Number(vc && vc.precio) || Number(p && p.precio) || 0;
}
// Cuándo se vendió. Los del carrito de la caja se guardaron con otro nombre
// (`fechaVenta`) entre el 30/06 y el 28/12.
function fechaVendido(p) { return (p && (p.fecha_venta || p.fechaVenta)) || ''; }
