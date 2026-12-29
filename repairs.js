// ══════════════════════════════════════════
//  REPARACIONES
// ══════════════════════════════════════════

const REPAIR_STATES = {
  reparando: { label: 'Reparando', cls: 'bg-reparando' },
  listo:     { label: 'Listo ✓',  cls: 'bg-listo'     },
  entregado: { label: 'Entregado', cls: 'bg-entregado' },
  'no va':   { label: 'No va',     cls: 'bg-cancelado' },
  // Legacy (datos viejos) — solo para mostrar la etiqueta correcta
  cancelado: { label: 'No va',     cls: 'bg-cancelado' },
  'no van':  { label: 'No va',     cls: 'bg-cancelado' },
};
// Botones de estado que se muestran (uno solo "No va")
const REPAIR_STATE_BUTTONS = ['reparando', 'listo', 'entregado', 'no va'];
// ¿El estado es de la familia "No va" (incluye datos viejos)?
function _esNoVa(estado) { return estado === 'no va' || estado === 'cancelado' || estado === 'no van'; }

let REPAIRS = [];
let STAFF   = [];
let editingRepairId    = null;
let pendingGarantiaRef = null;
let repRenderTimer;
let _repairsListener   = null; // referencia al unsubscribe de onSnapshot
let _repairsLoaded     = false; // true tras el primer snapshot
let _repVentana = [], _repHistorial = [];   // REPAIRS = ventana en vivo + (si elegiste "Todo") el historial
let _repEscHandler     = null; // LOW-12: stored reference so it can be removed

// Expone cleanup para que auth.js pueda cancelar el listener en logout
window._repairsCleanup = function() {
  if (_repairsListener) { _repairsListener(); _repairsListener = null; }
  _repVentana = []; _repHistorial = [];
  if (_repEscHandler)  { document.removeEventListener('keydown', _repEscHandler); _repEscHandler = null; } // LOW-12
  _repairsLoaded = false;
  REPAIRS = [];
};

// ── Firebase ──────────────────────────────
// Días de reparaciones que la app mantiene cargadas. Es el número que más pesa
// en el cupo de lecturas de Firebase: cada apertura de la app lee un documento
// por cada reparación de esta ventana. Subilo solo si te falta ver equipos
// viejos en la lista del día a día.
const REPAIRS_DIAS_VENTANA = 60;
const _REP_CACHE_KEY = 'repairsCache';

// Guarda una copia liviana (sin fotos base64) en localStorage para pintar al instante
function _cacheRepairs() {
  try {
    // Solo la ventana: el historial completo puede no entrar en localStorage.
    const base = _repVentana.length ? _repVentana : REPAIRS;
    const liviano = base.map(({ foto, patronImg, ...r }) => r);
    localStorage.setItem(_REP_CACHE_KEY, JSON.stringify(liviano));
  } catch { /* quota / modo privado: seguimos sin cache */ }
}

// Pinta la lista desde el cache local ANTES de que llegue Firestore (0ms percibidos)
function _hydrateRepairsFromCache() {
  if (REPAIRS.length) return;
  try {
    const cached = localStorage.getItem(_REP_CACHE_KEY);
    if (!cached) return;
    const parsed = JSON.parse(cached);
    if (Array.isArray(parsed) && parsed.length) {
      REPAIRS = parsed;
      REPAIRS.sort((a, b) => (b.fechaIngreso || '').localeCompare(a.fechaIngreso || ''));
      if (typeof renderRepairs === 'function') renderRepairs();
    }
  } catch { /* cache corrupto: se ignora, llega Firestore igual */ }
}

// ── Alcance de la lista: últimos 30 días o todo el historial ──
// Se elige en la lista (primer filtro) y queda guardado EN ESTE DISPOSITIVO:
// la tablet del mostrador puede quedar en 30 días y el celu del dueño en todo.
//
// CUPO: "30 días" no lee nada extra. "Todo" lee UNA vez cada reparación de la
// base al abrir la app (con .get(), no con un listener a la colección entera).
// Lo que entra nuevo o cambia en los últimos días sigue llegando en vivo por el
// listener de la ventana; lo viejo que se toca desde este dispositivo se
// actualiza a mano (_repPatchLocal).
const REP_ALCANCE_DIAS = 30;
const _REP_ALCANCE_KEY = 'repAlcance';

function repAlcance() {
  try { return localStorage.getItem(_REP_ALCANCE_KEY) === 'todo' ? 'todo' : '30'; }
  catch { return '30'; }
}

// ¿Entra en lo que se muestra? En "30 días" cuenta SOLO la fecha de ingreso:
// un equipo que entró hace 3 meses y sigue sin retirar se ve en "Todo".
function _enAlcance(r, ahora = Date.now()) {
  if (repAlcance() === 'todo') return true;
  if (!r.fechaIngreso) return false;
  return ahora - new Date(r.fechaIngreso).getTime() <= REP_ALCANCE_DIAS * 86400000;
}

async function setRepAlcance(valor) {
  const v = valor === 'todo' ? 'todo' : '30';
  try { localStorage.setItem(_REP_ALCANCE_KEY, v); } catch {}
  const sel = document.getElementById('rep-alcance');
  if (sel) sel.value = v;
  if (v === 'todo') {
    const ok = await _cargarHistorialRep();
    if (!ok) {   // sin internet o error: vuelve a 30 días en vez de mostrar a medias
      try { localStorage.setItem(_REP_ALCANCE_KEY, '30'); } catch {}
      if (sel) sel.value = '30';
      renderRepairs();
    } else {
      toast(`🗂️ ${REPAIRS.length.toLocaleString('es-AR')} reparaciones · se leen cada vez que abrís la app en este dispositivo`, 'info');
    }
  } else {
    _repHistorial = [];
    _repPintar();
  }
}

async function _cargarHistorialRep() {
  const listEl = document.getElementById('rep-list');
  try {
    if (listEl) listEl.innerHTML = '<div class="list-loading"><span class="list-loading__spinner"></span>Cargando historial…</div>';
    _repHistorial = await loadAllRepairsHistory();
    _repPintar();
    return true;
  } catch (e) {
    console.error('historial reparaciones:', e);
    toast('No se pudo cargar el historial completo', 'error');
    _repHistorial = [];
    _repPintar();
    return false;
  }
}

// Arma REPAIRS. Lo de la ventana en vivo pisa a la copia del historial (es más
// nuevo): se unen por id.
function _repPintar() {
  if (!_pendOculto && typeof repPintarPendientes === 'function') repPintarPendientes();
  const porId = new Map();
  _repHistorial.forEach(r => porId.set(r.id, r));
  _repVentana.forEach(r => porId.set(r.id, r));
  REPAIRS = [...porId.values()];
  REPAIRS.sort((a, b) => (b.fechaIngreso || '').localeCompare(a.fechaIngreso || ''));
  _cacheRepairs();
  renderRepairs();
  if (typeof _refreshDashIfVisible === 'function') _refreshDashIfVisible();
  else if (typeof renderDashFollowUps === 'function') renderDashFollowUps();
}

// Una reparación vieja (fuera de la ventana en vivo) no recibe el snapshot de
// Firestore cuando se modifica: se actualiza la copia local a mano. Sin esto,
// en "Todo" marcabas entregado un equipo de hace 4 meses y la card seguía
// diciendo "Listo" hasta reabrir la app.
function _repPatchLocal(id, data) {
  if (_repVentana.some(x => x.id === id)) return;   // ya llega por el listener
  const i = _repHistorial.findIndex(x => x.id === id);
  if (i < 0) return;
  if (data === null) _repHistorial.splice(i, 1);   // borrada
  else Object.assign(_repHistorial[i], data);
  _repPintar();
}

function listenRepairs() {
  // Evitar listeners duplicados
  if (_repairsListener) { _repairsListener(); _repairsListener = null; }

  // CUPO: cada apertura de la app vuelve a leer TODAS las reparaciones de la
  // ventana, y eso se cobra por documento. 60 días cubre el día a día del
  // taller y las estadísticas del mes contra el mes anterior. Lo que se
  // muestra en la lista lo decide el alcance (30 días / todo).
  // El corte va redondeado a la MEDIANOCHE. Antes llevaba la hora y los
  // milisegundos del momento de abrir: para Firestore era una consulta
  // DISTINTA cada vez, así que no podía reusar lo que ya tenía guardado y
  // volvía a leer todas las reparaciones de la ventana en cada apertura.
  // Con el corte fijo por día, las aperturas siguientes solo traen los cambios.
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - REPAIRS_DIAS_VENTANA);
  const cutoffISO = cutoff.toISOString().slice(0, 10) + 'T00:00:00.000Z';

  _repairsListener = db.collection('repairs')
    .where('fechaIngreso', '>=', cutoffISO)
    // includeMetadataChanges: para saber si quedan cambios sin subir (indicador
    // de sincronización). Los avisos que son SOLO de metadata no re-dibujan.
    .onSnapshot({ includeMetadataChanges: true }, snap => {
      if (typeof syncReport === 'function') syncReport('reparaciones', snap.metadata.hasPendingWrites);
      if (typeof cupoSnap === 'function') cupoSnap('repairs', snap, !_repairsLoaded);
      if (_repairsLoaded && snap.docChanges().length === 0) return;
      _repairsLoaded = true;
      _repVentana = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      _repPintar();
    }, err => {
      console.error('Repairs:', err);
      toast('Error cargando reparaciones', 'error');
    });

  if (repAlcance() === 'todo') _cargarHistorialRep();
}

// Carga histórico completo (solo cuando se pide explícitamente, ej: estadísticas anuales).
// Se cachea en memoria por sesión para no re-leer toda la historia cada vez.
let _fullHistoryCache = null;
// CUPO: esto lee la colección ENTERA. Es lo más caro que hace la app, así que
// además de cachearlo en memoria se guarda en el dispositivo por unas horas:
// abrir la app cinco veces en una tarde con "Todo el historial" puesto costaba
// cinco veces la base entera.
const _HIST_TTL_MS = 6 * 60 * 60 * 1000;   // 6 horas
const _HIST_KEY = 'repairsHistCache';

function _histDesdeDisco() {
  try {
    const raw = localStorage.getItem(_HIST_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw);
    if (!d || !Array.isArray(d.lista) || !d.t) return null;
    if (Date.now() - d.t > _HIST_TTL_MS) return null;
    return d.lista;
  } catch { return null; }
}

async function loadAllRepairsHistory(forzar) {
  if (_fullHistoryCache) return _fullHistoryCache;
  if (!forzar) {
    const guardado = _histDesdeDisco();
    if (guardado) { _fullHistoryCache = guardado; return _fullHistoryCache; }
  }
  const snap = await db.collection('repairs').orderBy('fechaIngreso', 'desc').get();
  if (typeof cupoContar === 'function') cupoContar('repairs (historial completo)', snap.size);
  _fullHistoryCache = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  try {
    // Sin fotos: el historial entero con base64 no entra en localStorage
    const liviano = _fullHistoryCache.map(({ foto, patronImg, ...x }) => x);
    localStorage.setItem(_HIST_KEY, JSON.stringify({ t: Date.now(), lista: liviano }));
  } catch { /* no entra: seguimos solo con el cache en memoria */ }
  return _fullHistoryCache;
}

// ══════════════════════════════════════════════════════════════
//  INGRESAR UN EQUIPO CUANDO FIREBASE NO CONTESTA
//  ─────────────────────────────────────────────────────────────
//  Pasó de verdad: se agotó el cupo diario (se renueva a las 4 AM de acá) y la
//  app no dejaba ingresar equipos. Con un cliente en el mostrador, eso no es
//  una opción.
//
//  Ahora el ingreso NUNCA se frena:
//   · El número de orden sale de la base; si no se puede leer, se calcula con
//     lo que hay en el celu y queda marcado como provisorio.
//   · La reparación se guarda igual: Firestore la deja en su cola local y la
//     sube sola cuando puede. Además queda una copia acá por si esa cola se
//     pierde (navegador que limpia datos, sesión cerrada).
// ══════════════════════════════════════════════════════════════
const _PEND_KEY = 'repsPendientes';

// Guarda en el celu. Si no hay lugar, primero se tiran las copias que se
// pueden volver a bajar de la base (la lista y el historial) y se reintenta:
// una orden sin subir vale más que el caché. Antes, con el historial ocupando
// todo el lugar, la copia de seguridad de la orden no se guardaba y no avisaba.
function _lsGuardar(key, valor) {
  try { localStorage.setItem(key, valor); return true; } catch {}
  try {
    localStorage.removeItem('repairsHistCache');   // _HIST_KEY
    localStorage.removeItem('repairsCache');       // _REP_CACHE_KEY
    localStorage.setItem(key, valor);
    return true;
  } catch {}
  return false;
}

function _pendLeer() {
  try { return JSON.parse(localStorage.getItem(_PEND_KEY) || '[]'); } catch { return []; }
}

// En la cola, además del doc, van tres datos que NO se suben a Firestore:
// __tg (el aviso de Telegram, que sale recién cuando la base confirma),
// __t (cuándo se tomó) y __err (por qué falló el último intento).
function _pendGuardar(doc, tg) {
  const lista = _pendLeer().filter(d => d.id !== doc.id);
  const item = Object.assign({}, doc, { __tg: tg || '', __t: Date.now() });
  if (_lsGuardar(_PEND_KEY, JSON.stringify(lista.concat([item])))) return true;
  // Sin lugar ni así: sin las imágenes (el dibujo del patrón y la foto vieja),
  // que es lo que más pesa. Los datos de la orden son lo que no se puede perder.
  const { foto, patronImg, ...liviano } = item;
  return _lsGuardar(_PEND_KEY, JSON.stringify(lista.concat([liviano])));
}
function _pendSinMarcas(doc) {
  const { __tg, __t, __err, ...limpio } = doc || {};
  return limpio;
}
function _pendError(id, e) {
  try {
    const lista = _pendLeer();
    const d = lista.find(x => x.id === id);
    if (!d) return;
    d.__err = _pendMotivo(e);
    localStorage.setItem(_PEND_KEY, JSON.stringify(lista));
  } catch {}
}
// El error de Firebase, en criollo
function _pendMotivo(e) {
  const c = String((e && (e.code || e.message)) || e || '');
  if (/permission/i.test(c)) return 'la base no le dio permiso a esta cuenta';
  if (/exceed|too large|maximum|invalid-argument/i.test(c)) return 'la orden es demasiado pesada (¿foto muy grande?)';
  if (/unavailable|offline|network|deadline/i.test(c)) return 'sin conexión con la base';
  if (/quota|resource-exhausted/i.test(c)) return 'se terminó el cupo gratis de Firebase por hoy';
  return c.slice(0, 80) || 'error desconocido';
}

function _pendBorrar(id) {
  try {
    const lista = _pendLeer().filter(d => d.id !== id);
    if (lista.length) localStorage.setItem(_PEND_KEY, JSON.stringify(lista));
    else localStorage.removeItem(_PEND_KEY);
  } catch {}
}

// Escribe la reparación SIN hacer esperar al mostrador: si tarda o falla, la
// copia local queda y se reintenta al abrir la app.
// Alan (24/11): "no me aparece la orden 8679, figura en Telegram ingresada
// pero en la app no". El aviso de Telegram salía al tocar Guardar, ANTES de
// que la base confirmara; si la orden no llegaba (señal que se corta, la app
// que se cierra, un rechazo), Telegram decía "ingresado" y la orden quedaba
// escondida en la cola de ESE celu sin que nadie lo supiera. Ahora:
//   · Telegram sale cuando la base confirma (`tg`);
//   · si falla, avisa fuerte en el celu y por Telegram ("NO se guardó");
//   · mientras haya órdenes sin subir, ese celu muestra un cartel con
//     "Reintentar" (_pendAviso).
function _guardarRepairSinBloquear(doc, tg) {
  if (!_pendGuardar(doc, tg) && typeof toast === 'function') {
    toast('⚠️ El celu no tiene lugar para guardar una copia de la orden: no cierres la app hasta que diga "registrada"', 'error');
  }
  db.collection('repairs').doc(doc.id).set(_stripUndefined(_pendSinMarcas(doc)))
    .then(() => {
      _pendBorrar(doc.id);
      if (tg && typeof tgNotify === 'function') tgNotify(tg);
      _pendAviso();
    })
    .catch(e => {
      console.error('ingreso pendiente de subir:', e);
      const motivo = _pendMotivo(e);
      _pendError(doc.id, e);
      _pendAviso();
      if (typeof toast === 'function') toast(`⚠️ La orden N°${doc.nOrden} NO se guardó en la base (${motivo}). Quedó en este aparato: no lo cierres y tocá "Reintentar".`, 'error');
      if (typeof tgNotify === 'function') tgNotify(`⚠️ <b>La orden #${doc.nOrden} NO se guardó en la base</b>\n${esc(doc.marca || '')} ${esc(doc.modelo || '')}${doc.nombre ? ' · 👤 ' + esc(doc.nombre) : ''}\nMotivo: ${esc(motivo)}. Quedó en el aparato que la tomó.`);
    });
  // Sin señal la promesa no termina nunca: si a los 20 s no subió, que se vea
  setTimeout(_pendAviso, 20000);
}

// ── Borrador: el ingreso guardado en el celu ANTES de esperar a la base ──
// Alan (25/11): "me pasó lo mismo de ayer, ingresé una reparación desde el
// celular y se perdió, no hay datos". Antes de guardar nada, el ingreso
// esperaba a la base para sacar el N° de orden (una lectura, la búsqueda de
// un número libre y una transacción). Con mala señal eso tardaba muchísimo, y
// si en ese rato se cerraba la app o el formulario, la orden no quedaba en
// ningún lado: ni en el celu, ni en la base, ni en Telegram. Ahora apenas se
// toca Guardar queda este borrador; se borra cuando la orden pasa a la cola de
// subida. Si la app se cerró en el medio, al volver a abrirla aparece un
// cartel para terminar de guardarla.
// Es una lista: si se cortan dos seguidos, no se pisan.
const _BORR_KEY = 'repBorradores';
function _borradoresLeer() {
  try { const l = JSON.parse(localStorage.getItem(_BORR_KEY) || '[]'); return Array.isArray(l) ? l : []; } catch { return []; }
}
function _borradorGuardar(doc, extra) {
  const { foto, patronImg, ...liviano } = doc || {};
  const lista = _borradoresLeer().filter(b => b && b.id !== liviano.id);
  lista.push(Object.assign(liviano, extra || {}, { __t: Date.now() }));
  return _lsGuardar(_BORR_KEY, JSON.stringify(lista));
}
// El primero que quedó colgado (los de hace menos de 30 s todavía se están
// guardando en esta misma pantalla)
function _borradorLeer() {
  return _borradoresLeer().find(b => b && b.id && Date.now() - (b.__t || 0) >= 30000) || null;
}
function _borradorBorrar(id) {
  try {
    const lista = _borradoresLeer().filter(b => b && b.id !== id);
    if (lista.length) localStorage.setItem(_BORR_KEY, JSON.stringify(lista));
    else localStorage.removeItem(_BORR_KEY);
  } catch {}
  _borradorAviso();
}
function _borradorAviso() {
  if (typeof document === 'undefined' || !document.getElementById) return;
  const b = _borradorLeer();
  let el = document.getElementById('rep-borrador-barra');
  if (!b) { if (el && el.remove) el.remove(); return; }
  const cuantos = _borradoresLeer().filter(x => x && x.id && Date.now() - (x.__t || 0) >= 30000).length;
  if (!el) {
    el = document.createElement('div');
    el.id = 'rep-borrador-barra';
    el.setAttribute('role', 'alert');
    el.style.cssText = 'position:fixed;left:10px;right:10px;top:calc(10px + env(safe-area-inset-top));z-index:1500;'
      + 'background:#b45309;color:#fff;border-radius:14px;padding:12px 14px;box-shadow:0 10px 30px rgba(0,0,0,.35);'
      + 'display:flex;gap:8px;align-items:center;flex-wrap:wrap;font-size:14px;max-width:640px;margin:0 auto';
    document.body.appendChild(el);
  }
  const equipo = [b.marca, b.modelo].filter(Boolean).join(' ');
  const min = Math.max(1, Math.round((Date.now() - (b.__t || 0)) / 60000));
  el.innerHTML = `<span style="flex:1;min-width:200px"><b>⚠️ ${cuantos > 1 ? cuantos + ' ingresos quedaron' : 'Quedó un ingreso'} a medio guardar: ${esc(equipo)}${b.nombre ? ' · ' + esc(b.nombre) : ''}</b><br>
      <small style="opacity:.9">Se tomó hace ${min < 120 ? min + ' min' : Math.round(min / 60) + ' h'} y la app se cerró antes de terminar. Todavía NO está en la base.</small></span>
    <button type="button" onclick="_borradorTerminar('${esc(b.id)}')" style="border:0;border-radius:10px;padding:10px 14px;background:#fff;color:#b45309;font:inherit;font-weight:800;cursor:pointer">Terminar de guardar</button>
    <button type="button" onclick="_borradorDescartar('${esc(b.id)}')" style="border:1px solid rgba(255,255,255,.6);border-radius:10px;padding:10px 12px;background:transparent;color:#fff;font:inherit;cursor:pointer">Descartar</button>`;
}
function _borradorDescartar(id) {
  if (!confirm('¿Descartar este ingreso? Se pierde y hay que volver a tomarlo.')) return;
  _borradorBorrar(id);
}
// Sigue desde donde quedó: saca el N° y lo manda a la cola de subida, con su
// aviso de Telegram y su hoja/etiqueta (queda para imprimir en la compu si
// este aparato no imprime).
async function _borradorTerminar(id) {
  const b = _borradoresLeer().find(x => x && x.id === id);
  if (!b) { _borradorAviso(); return; }
  const { __t, __orden, __senaMetodo, ...doc } = b;
  // ¿Llegó a subirse igual (la cola de Firestore la mandó sola)? No se duplica.
  let ya = null;
  try { ya = await db.collection('repairs').doc(doc.id).get({ source: 'server' }); }
  catch (e) { /* sin señal: se sigue igual, la cola la sube después */ }
  if (ya && ya.exists) {
    _borradorBorrar(doc.id);
    const d = typeof ya.data === 'function' ? ya.data() : null;
    toast(`✅ Ya estaba en la base${d && d.nOrden ? ': N°' + d.nOrden : ''}`, 'success');
    return;
  }
  const { nOrden, provisorio } = await _numeroConTope(Number(__orden) || 0);
  doc.nOrden = nOrden;
  if (provisorio) doc.numeroProvisorio = true;
  _guardarRepairSinBloquear(doc, _tgIngresoTexto(doc) + '\n⏱️ <i>(se terminó de guardar más tarde)</i>');
  _borradorBorrar(doc.id);
  if (Number(doc.sena) > 0) _senaAlIngresoACaja(doc, __senaMetodo);
  if (typeof upsertSeguimientoPublico === 'function') upsertSeguimientoPublico(doc);
  if (doc.tlf && typeof upsertCliente === 'function') upsertCliente({ tlf: doc.tlf, nombre: doc.nombre, dni: doc.dni });
  toast(`✅ Ingreso guardado: N°${nOrden}${provisorio ? ' (provisorio: sube cuando vuelva la señal)' : ''}`, 'success');
  const impr = doc.gremio
    ? (typeof imprimirEtiquetaIngreso === 'function' ? imprimirEtiquetaIngreso(doc) : null)
    : (typeof imprimirIngresoReparacion === 'function' ? imprimirIngresoReparacion(doc) : null);
  Promise.resolve(impr).then(pend => _anotarPendiente(doc.id, pend)).catch(() => {});
}

// El aviso de Telegram de un ingreso
function _tgIngresoTexto(d) {
  const plata = n => (typeof tgMonto === 'function' ? tgMonto(n) : '$' + n);
  return `🔧 <b>Equipo ingresado #${d.nOrden}</b>\n`
    + `${esc(d.marca)} ${esc(d.modelo)} — ${esc(d.arreglo)}\n`
    + `💵 ${plata(d.monto)}${d.sena > 0 ? ` (seña ${plata(d.sena)})` : ''}`
    + `${d.nombre ? `\n👤 ${esc(d.nombre)}` : ''} · 🕐 ${typeof tgHora === 'function' ? tgHora() : ''}`;
}

// ── Cartel "órdenes sin subir" (solo en el aparato que las tiene) ──
function _pendAviso() {
  if (typeof document === 'undefined') return;
  const lista = _pendLeer().filter(d => d && (d.__err || !d.__t || Date.now() - d.__t > 15000));
  let b = document.getElementById('rep-subir-barra');
  if (!lista.length) { if (b) b.remove(); return; }
  if (!b) {
    b = document.createElement('div');
    b.id = 'rep-subir-barra';
    b.setAttribute('role', 'alert');
    b.style.cssText = 'position:fixed;left:10px;right:10px;bottom:calc(10px + env(safe-area-inset-bottom));z-index:1500;'
      + 'background:#b91c1c;color:#fff;border-radius:14px;padding:12px 14px;box-shadow:0 10px 30px rgba(0,0,0,.35);'
      + 'display:flex;gap:10px;align-items:center;flex-wrap:wrap;font-size:14px;max-width:640px;margin:0 auto';
    document.body.appendChild(b);
  }
  const nros = lista.map(d => 'N°' + (d.nOrden || '?')).join(', ');
  const err = lista.map(d => d.__err).filter(Boolean)[0];
  b.innerHTML = `<span style="flex:1;min-width:200px"><b>⚠️ ${lista.length === 1 ? 'Una orden no se subió' : lista.length + ' órdenes no se subieron'} a la base: ${esc(nros)}</b><br>
      <small style="opacity:.9">${err ? 'Motivo: ' + esc(err) + '. ' : 'Puede ser la señal. '}Están guardadas en este aparato: no borres los datos de la app.</small></span>
    <button type="button" onclick="_pendReintentar(true)" style="border:0;border-radius:10px;padding:10px 14px;background:#fff;color:#b91c1c;font:inherit;font-weight:800;cursor:pointer">Reintentar</button>`;
}

// Al abrir la app: subir lo que haya quedado colgado de una sesión anterior.
async function _pendReintentar(aMano) {
  const lista = _pendLeer();
  if (!lista.length) { if (aMano) toast('No hay órdenes pendientes de subir', 'info'); _pendAviso(); return; }
  let subidas = 0;
  for (const doc of lista) {
    try {
      // ¿Ya está en la base? Se le pregunta AL SERVIDOR: la lista de la app
      // puede venir del caché de este mismo aparato, que incluye la orden que
      // nunca subió (antes se la daba por subida con eso y se perdía). Si ya
      // está, no se la vuelve a escribir: la pisaría con los datos del ingreso
      // aunque después le hayan cambiado el estado.
      const ya = await db.collection('repairs').doc(doc.id).get({ source: 'server' });
      if (ya.exists) { _pendBorrar(doc.id); continue; }
      await db.collection('repairs').doc(doc.id).set(_stripUndefined(_pendSinMarcas(doc)));
      _pendBorrar(doc.id);
      subidas++;
      // El aviso de Telegram que no salió en su momento
      if (doc.__tg && typeof tgNotify === 'function') tgNotify(doc.__tg + '\n⏱️ <i>(se subió más tarde)</i>');
    } catch (e) {
      console.error('reintento de ingreso:', e);
      _pendError(doc.id, e);
      _pendAviso();
      if (aMano) toast(`⚠️ Sigue sin poder subir la N°${doc.nOrden}: ${_pendMotivo(e)}`, 'error');
      return;   // sigue sin poder: se reintenta la próxima vez
    }
  }
  _pendAviso();
  if (subidas) toast(`✅ ${subidas} ingreso${subidas > 1 ? 's' : ''} que había${subidas > 1 ? 'n' : ''} quedado pendiente${subidas > 1 ? 's' : ''} se subi${subidas > 1 ? 'eron' : 'ó'}`, 'success');
}

// Número de orden. Sale del contador de la base; si no se puede leer (sin cupo,
// sin internet), se usa el siguiente al más alto que tenga este dispositivo y
// queda marcado como provisorio para revisarlo después.
async function _numeroDeOrden(ordenInputVal) {
  const metaRef = db.collection('config').doc('repairsMeta');
  try {
    // El contador puede apuntar a un número ya usado (se lo bajó desde el menú
    // y hay órdenes más altas): se busca el primero libre desde ahí.
    let leido = 0, libre = 0;
    if (!(ordenInputVal > 0)) {
      const m = await metaRef.get();
      leido = m.exists ? (m.data().nextOrderNum || 7100) : 7100;
      libre = await _primeroLibre(leido);
    }
    let nOrden;
    await db.runTransaction(async t => {
      const meta = await t.get(metaRef);
      const next = meta.exists ? (meta.data().nextOrderNum || 7100) : 7100;
      // Si otro dispositivo tomó un número mientras tanto, va el del contador
      nOrden = ordenInputVal > 0 ? ordenInputVal : (next === leido ? libre : next);
      if (nOrden >= next) t.set(metaRef, { nextOrderNum: nOrden + 1 }, { merge: true });
    });
    return { nOrden, provisorio: false };
  } catch (e) {
    console.error('contador de órdenes:', e);
    return _numeroProvisorio(ordenInputVal);
  }
}

// Sin la base: el siguiente al más alto que tiene este aparato (marcado provisorio)
function _numeroProvisorio(ordenInputVal) {
  const maxLocal = REPAIRS.reduce((m, r) => Math.max(m, Number(r.nOrden) || 0), 7099);
  return { nOrden: ordenInputVal > 0 ? ordenInputVal : maxLocal + 1, provisorio: true };
}

// Con señal mala el contador (lectura + búsqueda de libre + transacción) podía
// tardar minutos, y el mostrador quedaba esperando con el botón trabado. A los
// 8 segundos se sigue con un N° provisorio, el mismo camino que "sin internet".
function _numeroConTope(ordenInputVal, ms) {
  let corte;
  const tope = new Promise(res => { corte = setTimeout(() => res(null), ms || 8000); });
  return Promise.race([_numeroDeOrden(ordenInputVal), tope])
    .then(r => { clearTimeout(corte); return r || _numeroProvisorio(ordenInputVal); });
}

// Primer N° de orden sin reparación, desde `n`. Mira lo cargado en el celu y
// pregunta a la base de a tandas de 50. Si la base no responde, usa lo local.
async function _primeroLibre(n) {
  n = Number(n) || 0;
  for (let vuelta = 0; vuelta < 20; vuelta++) {
    const usados = new Set(REPAIRS.map(r => Number(r.nOrden) || 0));
    try {
      const snap = await db.collection('repairs').where('nOrden', '>=', n).where('nOrden', '<', n + 50).get();
      snap.docs.forEach(d => usados.add(Number(d.data().nOrden) || 0));
    } catch (e) { console.error('buscando N° libre:', e); }
    for (let k = n; k < n + 50; k++) if (!usados.has(k)) return k;
    n += 50;
  }
  return n;
}

// El último "próximo N°" que se leyó de la base (para avisar si se tipea uno
// muy lejos).
let _ultimoContadorVisto = 0;

// ¿Hay OTRA reparación con ese número? Primero lo que hay en el celu; si no
// está, se pregunta a la base (el historial viejo no siempre está cargado).
async function _ordenOcupado(n, exceptoId) {
  if (REPAIRS.some(r => Number(r.nOrden) === n && r.id !== exceptoId)) return true;
  try {
    const snap = await db.collection('repairs').where('nOrden', '==', n).limit(2).get();
    return snap.docs.some(d => d.id !== exceptoId);
  } catch (e) {
    console.error('chequeo de N° repetido:', e);
    return false;
  }
}

// Sube el contador si hace falta; nunca lo baja (eso es a propósito, desde el
// menú, con PIN).
function _contadorAlMenos(n) {
  const ref = db.collection('config').doc('repairsMeta');
  db.runTransaction(async t => {
    const meta = await t.get(ref);
    const next = meta.exists ? (meta.data().nextOrderNum || 0) : 0;
    if (n > next) t.set(ref, { nextOrderNum: n }, { merge: true });
  }).catch(e => console.error('contador de órdenes:', e));
}

// ── Menú → 🔢 Próximo N° de orden ──
// Para arreglar el contador cuando quedó mal (un número tipeado de más lo
// mandaba lejos y no había cómo volverlo). Solo el dueño. No deja ponerlo en
// un número que ya existe: el próximo ingreso saldría repetido.
async function corregirContadorOrdenes() {
  if (typeof closeSheet === 'function') closeSheet();
  const correr = async () => {
    const ref = db.collection('config').doc('repairsMeta');
    let actual = 0, mayor = 0;
    try {
      const meta = await ref.get();
      actual = meta.exists ? (meta.data().nextOrderNum || 0) : 0;
      // El where deja solo los numéricos: si alguna vieja quedó como texto,
      // Firestore pone los textos antes que los números al ordenar de mayor a menor.
      const top = await db.collection('repairs').where('nOrden', '>', 0).orderBy('nOrden', 'desc').limit(1).get();
      mayor = top.empty ? 0 : (Number(top.docs[0].data().nOrden) || 0);
    } catch (e) {
      console.error('contador de órdenes:', e);
      toast('No se pudo leer el contador (¿sin conexión?)', 'error');
      return;
    }
    mayor = Math.max(mayor, ...REPAIRS.map(r => Number(r.nOrden) || 0));
    const resp = prompt(
      `Próximo N° de orden: ${actual || '—'}\n` +
      `La orden más alta que existe: ${mayor || '—'}\n\n` +
      `¿Con qué número sigue la próxima reparación?`, String(actual || mayor + 1));
    if (resp === null) return;
    const n = parseInt(String(resp).trim(), 10);
    if (!(n > 0)) { toast('Poné un número', 'error'); return; }
    if (n <= mayor) {
      // Antes no dejaba ponerlo detrás de la orden más alta, y con una sola
      // orden mal numerada (o órdenes viejas importadas) no había forma de
      // volver. Ahora alcanza con que ESE número esté libre: al numerar se
      // saltean los que ya existen.
      if (await _ordenOcupado(n, null)) {
        alert(`No puede ser ${n}: ya existe una reparación con el N°${n}.`);
        return;
      }
      if (!confirm(`Ya hay órdenes más altas (la más alta es la N°${mayor}).\n\n` +
                   `Las próximas van a salir desde ${n}, salteando los números que ya estén usados.\n\n¿Seguir?`)) return;
    }
    try {
      await ref.set({ nextOrderNum: n }, { merge: true });
      _ultimoContadorVisto = n;
      toast(`✅ La próxima reparación va a ser la N°${n}`, 'success');
      if (typeof logActivity === 'function') {
        logActivity({ tipo: 'edicion', desc: `Cambió el próximo N° de orden: ${actual} → ${n}` });
      }
    } catch (e) {
      console.error('contador de órdenes:', e);
      toast('No se pudo guardar el contador', 'error');
    }
  };
  if (typeof requireOwnerPin === 'function') requireOwnerPin(correr, 'PIN de dueño para cambiar el N° de orden');
  else correr();
}

// ══════════════════════════════════════════
//  LOS FILTROS QUEDAN COMO LOS DEJASTE
// ══════════════════════════════════════════
// Estado, marca, fecha y orden se borraban al recargar o al volver de otra
// pantalla, así que había que volver a ponerlos todo el tiempo. El alcance
// (30 días / todo) ya se guardaba; estos cuatro no.
//
// Se guarda lo que de verdad quedó aplicado, venga de donde venga: también
// cuando el filtro lo pone la app sola (tocar "Demorados" en estadísticas).
// El texto del buscador NO se guarda: eso se escribe para una búsqueda
// puntual, y volver y encontrar la lista filtrada por algo que escribiste
// ayer confunde más de lo que ayuda.
const _REP_FILTROS_KEY = 'repFiltros';
let _repMarcaPend = null;    // la marca guardada espera a que existan sus opciones
let _repFiltrosUlt = '';     // para no escribir en cada dibujo

function _repFiltrosGuardados() {
  try { return JSON.parse(localStorage.getItem(_REP_FILTROS_KEY) || '{}') || {}; }
  catch { return {}; }
}

function _repReponerFiltros() {
  const f = _repFiltrosGuardados();
  const set = (id, v) => { const el = document.getElementById(id); if (el && v) el.value = v; };
  set('rep-f-estado', f.estado);
  set('rep-f-fecha',  f.fecha);
  set('rep-sort',     f.sort);
  // La lista de marcas se arma con los equipos que hay, y todavía no llegaron:
  // la marca se aplica en el primer dibujo (ver renderRepairs).
  _repMarcaPend = f.marca || null;
}

function _repGuardarFiltros() {
  const v = id => document.getElementById(id)?.value || '';
  const s = JSON.stringify({ estado: v('rep-f-estado'), marca: v('rep-f-marca'),
                             fecha: v('rep-f-fecha'),   sort: v('rep-sort') });
  if (s === _repFiltrosUlt) return;
  _repFiltrosUlt = s;
  try { localStorage.setItem(_REP_FILTROS_KEY, s); } catch {}
}

// Para el cartel de "no hay nada": distinguir una lista vacía de verdad de
// una lista tapada por un filtro que quedó puesto de antes.
function _repHayFiltro() {
  const v = id => document.getElementById(id)?.value || '';
  return !!(v('rep-f-estado') || v('rep-f-marca') || v('rep-f-fecha'));
}

function repLimpiarFiltros() {
  ['rep-f-estado', 'rep-f-marca', 'rep-f-fecha'].forEach(id => {
    const el = document.getElementById(id); if (el) el.value = '';
  });
  const b = document.getElementById('rep-search'); if (b) b.value = '';
  _repMarcaPend = null;
  renderRepairs();
}

// ── Init ──────────────────────────────────
function initRepairs() {
  document.getElementById('rep-add-btn').addEventListener('click', () => openRepairForm());
  document.getElementById('rep-stats-btn').addEventListener('click', openRepairStats);

  document.getElementById('rep-search').addEventListener('input', () => {
    clearTimeout(repRenderTimer);
    repRenderTimer = setTimeout(renderRepairs, 60);
  });
  document.getElementById('rep-f-estado').addEventListener('change', renderRepairs);
  const alcSel = document.getElementById('rep-alcance');
  if (alcSel) {
    alcSel.value = repAlcance();
    alcSel.addEventListener('change', () => setRepAlcance(alcSel.value));
  }
  document.getElementById('rep-f-marca').addEventListener('change', renderRepairs);
  document.getElementById('rep-f-fecha').addEventListener('change', renderRepairs);
  document.getElementById('rep-sort').addEventListener('change', renderRepairs);

  // Como los dejaste la última vez.
  _repReponerFiltros();

  document.getElementById('rep-form-close').addEventListener('click', pedirCerrarRepairForm);
  document.getElementById('rep-form-cancel').addEventListener('click', pedirCerrarRepairForm);
  document.getElementById('rep-form-save').addEventListener('click', saveRepair);
  // Tocar el fondo ya NO cierra el ingreso. Pasaba en el mostrador: un toque
  // sin querer al costado y se perdía todo lo cargado (cliente, falla, seña).
  // Para salir están la ✕ y Cancelar, que preguntan si ya escribiste algo.
  // Cualquier cosa que el usuario escriba o elija marca el formulario como
  // "tocado" (isTrusted: lo que carga la app sola al abrir no cuenta).
  const repFormModal = document.getElementById('rep-form-modal');
  repFormModal.addEventListener('input',  _repFormMarcarTocado);
  repFormModal.addEventListener('change', _repFormMarcarTocado);
  // El <select> ahora AGREGA a la lista (ver _onArregloSelect en index.html).
  // Si el usuario escribe el monto a mano, la suma de las reparaciones deja de
  // pisárselo: está haciendo precio.
  document.getElementById('rep-fi-monto').addEventListener('input', () => {
    _montoTocadoAMano = true;
  });
  // El aviso de stock de repuestos depende del modelo, que se carga en el paso 1.
  ['rep-fi-marca', 'rep-fi-modelo'].forEach(id => {
    document.getElementById(id).addEventListener('change', () => _sugerirRepuestos());
    // 🔩 Los repuestos de ese modelo, mientras se escribe
    document.getElementById(id).addEventListener('input', () => _repuModeloProgramar());
    document.getElementById(id).addEventListener('change', () => _repuModeloPintar());
  });

  document.getElementById('rep-detail-close').addEventListener('click', closeRepairDetail);
  document.getElementById('rep-detail-modal').addEventListener('click', e => {
    if (e.target.id === 'rep-detail-modal') closeRepairDetail();
  });

  document.getElementById('garantia-close').addEventListener('click', closeGarantiaModal);
  document.getElementById('garantia-cancel').addEventListener('click', closeGarantiaModal);
  document.getElementById('garantia-save').addEventListener('click', saveGarantia);
  document.getElementById('garantia-modal').addEventListener('click', e => {
    if (e.target.id === 'garantia-modal') closeGarantiaModal();
  });

  document.getElementById('history-close').addEventListener('click', closeHistoryModal);
  document.getElementById('history-modal').addEventListener('click', e => {
    if (e.target.id === 'history-modal') closeHistoryModal();
  });

  document.getElementById('rep-stats-close').addEventListener('click', closeRepairStats);
  document.getElementById('rep-stats-modal').addEventListener('click', e => {
    if (e.target.id === 'rep-stats-modal') closeRepairStats();
  });

  document.getElementById('rep-ticket-close').addEventListener('click', closeTicket);
  document.getElementById('rep-ticket-modal').addEventListener('click', e => {
    if (e.target.id === 'rep-ticket-modal') closeTicket();
  });

  document.getElementById('staff-modal-close').addEventListener('click', closeStaffModal);
  document.getElementById('staff-modal').addEventListener('click', e => {
    if (e.target.id === 'staff-modal') closeStaffModal();
  });
  document.getElementById('staff-new-name').addEventListener('keydown', e => {
    if (e.key === 'Enter') addStaffMember();
  });

  document.getElementById('rep-import-btn').addEventListener('click', () => {
    document.getElementById('rep-import-file').click();
  });
  document.getElementById('rep-import-file').addEventListener('change', importRepairHistory);

  loadStaff();
  loadCustomMarcas();
  loadWaNotifyNumber();
  _hydrateRepairsFromCache(); // pinta la lista al instante desde el cache local
  listenRepairs();
  _pendReintentar();          // ingresos que quedaron sin subir
  _borradorAviso();           // un ingreso que quedó a medio guardar (la app se cerró)
  // Y apenas vuelve la señal, sin esperar a que se reabra la app
  if (typeof window !== 'undefined' && !window._pendOnline) {
    window._pendOnline = true;
    window.addEventListener('online', () => _pendReintentar());
  }

  // Cerrar modales con ESC (repairs) — LOW-12: store reference to allow removal
  if (_repEscHandler) document.removeEventListener('keydown', _repEscHandler);
  _repEscHandler = function(e) {
    if (e.key !== 'Escape') return;
    const order = [
      { id: 'cobro-overlay',    fn: closeCobroModal    },
      { id: 'rep-form-modal',   fn: pedirCerrarRepairForm },
      { id: 'garantia-modal',   fn: closeGarantiaModal },
      { id: 'history-modal',    fn: closeHistoryModal  },
      { id: 'rep-stats-modal',  fn: closeRepairStats   },
      { id: 'rep-ticket-modal', fn: closeTicket        },
      { id: 'staff-modal',      fn: closeStaffModal    },
      { id: 'rep-detail-modal', fn: closeRepairDetail  },
    ];
    for (const { id, fn } of order) {
      const el = document.getElementById(id);
      if (el && !el.classList.contains('hidden')) { fn(); return; }
    }
  };
  document.addEventListener('keydown', _repEscHandler);
}

// ── Filtro rápido desde stat bar ──────────

// ── Render ────────────────────────────────
// Demorado con respaldo por si tp-fases.js no cargó (la regla vieja: más de
// 3 días reparando). La definición de verdad es tpDemorado.
function _repDemorado(r) {
  if (typeof tpDemorado === 'function') return tpDemorado(r);
  return !!r && r.estado === 'reparando' && !!r.fechaIngreso
    && (Date.now() - new Date(r.fechaIngreso)) / 86400000 > 3;
}

// Garantía vigente de un equipo entregado: { quedan } en días, o null si no
// tiene, no se entregó todavía o ya venció.
function _garantiaRestante(r, ahora = new Date()) {
  if (!r || r.estado !== 'entregado' || !(r.diasGarantia > 0) || !r.fechaEntrega) return null;
  const pasaron = Math.floor((ahora - new Date(r.fechaEntrega)) / 86400000);
  if (!isFinite(pasaron)) return null;
  const quedan = r.diasGarantia - pasaron;
  return quedan > 0 ? { quedan } : null;
}

// Día calendario en Argentina ('YYYY-MM-DD') de una fecha ISO o Date.
function _diaAR(d) {
  const t = new Date(d);
  if (isNaN(t)) return '';
  return t.toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
}

function renderRepairs() {
  const q       = (document.getElementById('rep-search').value || '').trim().toLowerCase();
  const fEstado = document.getElementById('rep-f-estado').value;
  let   fMarca  = document.getElementById('rep-f-marca').value;
  const fFecha  = document.getElementById('rep-f-fecha').value;
  const fSort   = document.getElementById('rep-sort').value;

  // Actualizar filtro de marcas
  const marcas = [...new Set(REPAIRS.filter(r => _enAlcance(r)).map(r => r.marca).filter(Boolean))].sort();
  const selM = document.getElementById('rep-f-marca');
  const prev = selM.value;
  while (selM.options.length > 1) selM.remove(1);
  marcas.forEach(m => {
    const o = document.createElement('option');
    o.value = m; o.textContent = m; selM.appendChild(o);
  });
  selM.value = prev;
  // La marca que quedó elegida la última vez: recién ahora se sabe qué marcas
  // hay, así que recién ahora puede existir su opción.
  if (_repMarcaPend) {
    if (marcas.includes(_repMarcaPend)) { selM.value = _repMarcaPend; fMarca = _repMarcaPend; }
    if (marcas.length) _repMarcaPend = null;   // ya hay datos: no se reintenta
  }
  _repGuardarFiltros();

  // Date filter refs
  // "Hoy" y "este mes" se comparan con el día ARGENTINO de ingreso. Antes se
  // comparaba contra la fecha UTC: un equipo que entró a las 22 h aparecía
  // en "Hoy" recién al día siguiente.
  const now      = new Date();
  const todayStr = _diaAR(now);
  const weekAgo  = new Date(now); weekAgo.setDate(weekAgo.getDate() - 7);
  const monthStr = todayStr.slice(0, 7);

  const _tpOn = typeof tpVencido === 'function';
  // Lo que cuenta la lista y los números de arriba: el alcance elegido.
  const _ahoraTs = now.getTime();
  const BASE = REPAIRS.filter(r => _enAlcance(r, _ahoraTs));
  let filtered = BASE.filter(r => {
    if (fEstado === 'demorado') {
      // Demorado: una sola definición para toda la app (tpDemorado en tp-fases.js)
      if (_tpOn) { if (!tpDemorado(r)) return false; }
      else {
        if (r.estado !== 'reparando' || !r.fechaIngreso) return false;
        if ((now - new Date(r.fechaIngreso)) / 86400000 <= 3) return false;
      }
    } else if (fEstado === 'en-taller') {
      if (!_tpOn) { if (r.estado !== 'reparando') return false; }
      else if (TP_CERRADAS.includes(tpFaseDe(r))) return false;
    } else if (fEstado.startsWith('fase:')) {
      if (!_tpOn || tpFaseDe(r) !== fEstado.slice(5)) return false;
    } else if (fEstado === 'gremio') {
      // Los de otro taller, para pasarle la cuenta al colega sin ir uno por uno.
      if (!r.gremio) return false;
    } else if (fEstado === 'para-entregar') {
      if (r.estado !== 'listo') return false;
    } else if (fEstado === 'para-devolver') {
      if (!_esNoVa(r.estado) || r.devuelto === true) return false;
    } else if (fEstado === 'no va' || fEstado === 'cancelado') {
      if (!_esNoVa(r.estado)) return false;
    } else if (fEstado && r.estado !== fEstado) return false;
    if (fMarca  && r.marca  !== fMarca)  return false;
    if (q) {
      if (!searchMatch([r.nOrden, r.marca, r.modelo, r.arreglo, r.nombre, r.tlf, r.dni], q)) return false;
    }
    if (fFecha === 'hoy') {
      if (!r.fechaIngreso || _diaAR(r.fechaIngreso) !== todayStr) return false;
    } else if (fFecha === 'semana') {
      if (!r.fechaIngreso || new Date(r.fechaIngreso) < weekAgo) return false;
    } else if (fFecha === 'mes') {
      if (!r.fechaIngreso || !_diaAR(r.fechaIngreso).startsWith(monthStr)) return false;
    }
    return true;
  });

  // Sort
  const STATE_ORDER = { reparando: 0, listo: 1, entregado: 2, 'no va': 3, cancelado: 3, 'no van': 3 };
  if (fSort === 'antiguo') {
    filtered.sort((a, b) => (a.fechaIngreso || '').localeCompare(b.fechaIngreso || ''));
  } else if (fSort === 'estado') {
    // Por fase, en el orden del recorrido (ingresado → … → entregado). Antes
    // ordenaba por los 4 estados viejos y "presupuestado", "esperando
    // repuesto" y "en reparación" quedaban mezclados como si fueran lo mismo.
    const ord = r => {
      if (!_tpOn) return STATE_ORDER[r.estado] ?? 9;
      const f = tpFaseDe(r);
      const i = TP_PIPE.indexOf(f);
      return i >= 0 ? i : (f === 'abandonado' ? 6.5 : 9);
    };
    filtered.sort((a, b) => ord(a) - ord(b) || (b.nOrden || 0) - (a.nOrden || 0));
  } else if (fSort === 'monto') {
    filtered.sort((a, b) => (b.monto || 0) - (a.monto || 0));
  } else if (fSort === 'reciente') {
    filtered.sort((a, b) => (b.fechaIngreso || '').localeCompare(a.fechaIngreso || ''));
  } else {
    // nOrden (default)
    filtered.sort((a, b) => (b.nOrden || 0) - (a.nOrden || 0));
  }

  // Stats bar: demorados = pasados del SLA de su fase
  const demorados = BASE.filter(r => _tpOn ? tpDemorado(r) : (
    r.estado === 'reparando' && r.fechaIngreso && (now - new Date(r.fechaIngreso)) / 86400000 > 3
  )).length;

  document.getElementById('rs-reparando').textContent = BASE.filter(r => r.estado === 'reparando').length;
  document.getElementById('rs-listo').textContent     = BASE.filter(r => r.estado === 'listo').length;
  document.getElementById('rs-demorados').textContent = demorados;
  const devolverEl = document.getElementById('rs-devolver');
  if (devolverEl) devolverEl.textContent = BASE.filter(r => _esNoVa(r.estado) && r.devuelto !== true).length;

  updateNavBadge();

  const listEl  = document.getElementById('rep-list');
  const emptyEl = document.getElementById('rep-empty');

  if (filtered.length === 0) {
    if (!_repairsLoaded) {
      // Aún esperando la primera respuesta de Firestore
      emptyEl.style.display = 'none';
      listEl.innerHTML = '<div class="list-loading"><span class="list-loading__spinner"></span>Cargando reparaciones…</div>';
    } else if (_repHayFiltro() || q) {
      // Ahora que los filtros quedan puestos, "no hay reparaciones
      // registradas" mentiría: están, tapadas por un filtro de antes.
      emptyEl.style.display = 'none';
      listEl.innerHTML = `<div class="rep-alcance-pie">
        <b>Ningún equipo con los filtros puestos.</b><br>
        Quedaron de la última vez que los cambiaste.
        <button type="button" class="rep-alcance-btn" onclick="repLimpiarFiltros()">Limpiar filtros</button>
      </div>` + _repAlcancePie(false);
    } else {
      listEl.innerHTML = _repAlcancePie(true);
      emptyEl.style.display = listEl.innerHTML ? 'none' : '';
    }
    return;
  }
  emptyEl.style.display = 'none';

  // Por tandas (utils.js), como repuestos: sin utils.js se dibuja entera
  const _pintarRep = r => {
    const st   = REPAIR_STATES[r.estado] || { label: r.estado || '—', cls: '' };
    const fecha = r.fechaIngreso
      ? new Date(r.fechaIngreso).toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: 'short' })
      : '';
    const monto = r.monto ? '$ ' + r.monto.toLocaleString('es-AR') : '—';
    const ganancia = (r.monto != null && r.costoRepuesto != null)
      ? r.monto - r.costoRepuesto : null;
    const gananciaHTML = ganancia != null
      ? `<span class="owner-only ganancia-chip ${ganancia >= 0 ? 'ganancia-pos' : 'ganancia-neg'}">📈 $${ganancia.toLocaleString('es-AR')}</span>`
      : '';

    // Demorado (borde rojo, cuenta arriba) vs vencido (reloj rojo): un Listo
    // que no retiran lleva el reloj rojo pero no es una demora del taller.
    const isDemorado = typeof tpDemorado === 'function' ? tpDemorado(r)
      : (r.estado === 'reparando' && r.fechaIngreso && (now - new Date(r.fechaIngreso)) / 86400000 > 3);
    const isVencido = typeof tpVencido === 'function' ? tpVencido(r) : isDemorado;
    const vencTxt = !isVencido ? '' : (r.estado === 'listo' ? ' · sin retirar ⚠️' : ' ⚠️');

    // Card class — sanitizar estado para evitar espacios en el nombre de clase CSS
    const estadoSlug = (r.estado || '').replace(/\s+/g, '-').toLowerCase();
    let cardClass = `rep-card--${estadoSlug}`;
    if (isDemorado) cardClass += ' rep-card--demorado';

    // Time ago
    const taStr  = r.fechaIngreso ? timeAgo(r.fechaIngreso) : '';
    const taCls  = isDemorado ? 'card-time-ago card-time-demorado' : 'card-time-ago';

    // Saldo pendiente
    // Si ya se cobró (desde la caja o desde acá) no hay saldo, aunque la seña
    // siga anotada: antes una orden cobrada seguía mostrando "Saldo $X".
    const saldoVal = (r.monto && r.sena && r.monto > r.sena && r.estado !== 'entregado'
                      && !r.cobrado && !_esNoVa(r.estado))
      ? r.monto - r.sena : null;
    const saldoHTML = saldoVal
      ? `<span class="card-saldo-badge">💰 Saldo $${saldoVal.toLocaleString('es-AR')}</span>`
      : '';

    // Nota rápida
    const notaHTML = r.notaRapida
      ? `<div class="card-nota" onclick="event.stopPropagation();openNotaModal('${r.id}')">📝 ${esc(r.notaRapida)}</div>`
      : '';

    // Garantía: corre desde que se ENTREGÓ, no desde que entró. Antes se
    // contaba desde el ingreso y salía hasta en equipos que seguían en el
    // banco ("Día 5/90d garantía" de algo que todavía no se arregló), y un
    // equipo que tardó un mes en el taller ya aparecía con garantía gastada.
    // El "Día N en taller" se fue: era el mismo número que el ⏱ de al lado.
    let diasBadgeHTML = '';
    const _gar = _garantiaRestante(r, now);
    if (_gar) {
      const diasCls = _gar.quedan <= 7 ? 'rep-dias-warn' : 'rep-dias-ok';
      diasBadgeHTML = `<span class="rep-dias-badge ${diasCls}">🛡️ Garantía: ${_gar.quedan === 1 ? 'queda 1 día' : `quedan ${_gar.quedan} días`}</span>`;
    }

    // Checklist fallas
    const clFallas = r.checklist ? Object.values(r.checklist).filter(v => v === 'falla').length : 0;
    const clHTML = clFallas > 0
      ? `<span class="rep-cl-badge">${clFallas} falla${clFallas > 1 ? 's' : ''} al ingreso</span>`
      : '';

    const acciones = _cardAccionesHtml(r);

    return `
      <div class="card rep-card ${cardClass}" onclick="openRepairDetail('${r.id}')">
        <div class="card-top">
          <div class="card-info">
            <span class="card-marca">📱 ${esc(r.marca || '')} · N°${r.nOrden || '?'}</span>
            <span class="card-modelo">${esc(r.modelo || '')}</span>
            ${_arregloCardHtml(r)}
          </div>
          <div class="card-right">
            ${typeof tpChipHtml === 'function' ? tpChipHtml(r) : `<span class="badge ${st.cls}">${st.label}</span>`}
            ${r.esGarantia ? '<span class="badge bg-warn" style="margin-top:3px">Garantía</span>' : ''}
            ${r.gremio ? '<span class="badge badge-gremio" style="margin-top:3px">🤝 Gremio</span>' : ''}
            ${typeof tpDesde === 'function'
              ? `<span class="tp-dias ${isVencido ? 'rojo' : ''}">${tpTxtTiempo(tpDesde(r))} acá${vencTxt}</span>`
              : (isDemorado ? '<span class="badge" style="margin-top:3px;background:#fee2e2;color:#dc2626;font-size:.6rem">⚠️ Demorado</span>' : '')}
            ${/* El ícono de WhatsApp se fue de acá: ahora es el chip "Avisar",
                  con el resto de las acciones. Tenerlo en dos lugares de la
                  misma card era ruido. */ ''}
          </div>
        </div>
        ${typeof tpStepsHtml === 'function' ? tpStepsHtml(r) : ''}
        <div class="card-bottom">
          <span class="card-price">${monto}</span>${gananciaHTML}
          <div class="card-meta">
            ${r.nombre ? `<span class="card-imei">👤 ${esc(r.nombre)}</span>` : ''}
            ${fecha ? `<span class="card-date">📅 ${fecha}</span>` : ''}
            ${taStr ? `<span class="${taCls}">⏱ ${taStr}</span>` : ''}
          </div>
        </div>
        ${saldoVal ? `<div class="card-saldo-row">${saldoHTML}</div>` : ''}
        ${diasBadgeHTML || clHTML ? `<div class="card-extras-row">${diasBadgeHTML}${clHTML}</div>` : ''}
        ${notaHTML}
        ${acciones}
      </div>`;
  };
  if (typeof listaPorTandas === 'function') listaPorTandas(listEl, filtered, _pintarRep, _repAlcancePie(false));
  else listEl.innerHTML = filtered.map(_pintarRep).join('') + _repAlcancePie(false);
}

// Renglón al pie de la lista: qué se está mirando y cómo ver el resto.
// Sobre todo sirve cuando buscás una orden vieja y no aparece.
function _repAlcancePie(vacio) {
  if (repAlcance() === 'todo') return '';
  const fuera = REPAIRS.length - REPAIRS.filter(r => _enAlcance(r)).length;
  return `<div class="rep-alcance-pie">
    ${vacio ? '<b>No hay nada acá en los últimos 30 días.</b><br>' : ''}
    Mostrando equipos ingresados en los últimos ${REP_ALCANCE_DIAS} días${fuera > 0 ? ` · ${fuera} más viejos ocultos` : ''}.
    <button type="button" class="rep-alcance-btn" onclick="setRepAlcance('todo')">🗂️ Ver todo el historial</button>
  </div>`;
}

// ── Checklist helpers ─────────────────────
const _CL_ITEMS = [
  { key: 'pantalla',      label: 'Pantalla' },
  { key: 'tactil',        label: 'Táctil' },
  { key: 'pixels',        label: 'Sin píxeles muertos' },
  { key: 'cam_trasera',   label: 'Cámara trasera' },
  { key: 'cam_delantera', label: 'Cámara delantera' },
  { key: 'botones',       label: 'Botones físicos' },
  { key: 'altavoz',       label: 'Altavoz' },
  { key: 'microfono',     label: 'Micrófono' },
  { key: 'wifi',          label: 'WiFi' },
  { key: 'bluetooth',     label: 'Bluetooth' },
  { key: 'carga',         label: 'Puerto de carga' },
  { key: 'bateria',       label: 'Batería' },
];

function toggleChecklistForm() {
  const body = document.getElementById('cl-form-body');
  const arrow = document.getElementById('cl-form-arrow');
  const hidden = body.classList.toggle('hidden');
  arrow.textContent = hidden ? '▼' : '▲';
}

function cycleClItem(el) {
  const states = ['na', 'ok', 'falla'];
  const dot = el.querySelector('.cl-dot');
  const cur = states.find(s => dot.classList.contains(s)) || 'na';
  const next = states[(states.indexOf(cur) + 1) % states.length];
  dot.className = 'cl-dot ' + next;
  dot.textContent = next === 'ok' ? '✓' : next === 'falla' ? '✗' : '−';
  _updateClFormSummary();
}

function _updateClFormSummary() {
  const items = document.querySelectorAll('#cl-form-body .cl-item');
  let fallas = 0, oks = 0;
  items.forEach(item => {
    const dot = item.querySelector('.cl-dot');
    if (dot.classList.contains('falla')) fallas++;
    else if (dot.classList.contains('ok')) oks++;
  });
  const badge = document.getElementById('cl-form-summary');
  if (!badge) return;
  if (fallas > 0) {
    badge.textContent = fallas + ' falla' + (fallas > 1 ? 's' : '');
    badge.className = 'cl-summary-badge cl-badge-falla';
  } else if (oks > 0) {
    badge.textContent = oks + ' OK';
    badge.className = 'cl-summary-badge cl-badge-ok';
  } else {
    badge.textContent = '';
    badge.className = 'cl-summary-badge';
  }
}

function readChecklist() {
  const result = {};
  document.querySelectorAll('#cl-form-body .cl-item').forEach(item => {
    const dot = item.querySelector('.cl-dot');
    result[item.dataset.key] = dot.classList.contains('ok') ? 'ok'
      : dot.classList.contains('falla') ? 'falla' : 'na';
  });
  return result;
}

function loadChecklist(data) {
  document.querySelectorAll('#cl-form-body .cl-item').forEach(item => {
    const dot = item.querySelector('.cl-dot');
    const state = (data || {})[item.dataset.key] || 'na';
    dot.className = 'cl-dot ' + state;
    dot.textContent = state === 'ok' ? '✓' : state === 'falla' ? '✗' : '−';
  });
  _updateClFormSummary();
}

// ── ✅ Al recibirlo (Alan, 11/12) ──────────────────────────────
// En la hoja había casilleros SÍ / NO para tildar a mano (se vio encendido,
// carga, bandeja SIM, se probaron funciones). Ahora se marcan en el formulario
// y la hoja sale con la cruz puesta (print.js _verifHtml). Lo que no se marca
// sale en blanco, como antes, para completarlo a mano si hace falta.
// Guardado en la reparación como `verif: { clave: 'si' | 'no' }`.
const REP_VERIF = [
  { k: 'enciende',  l: 'Prende' },
  { k: 'carga',     l: 'Carga' },
  { k: 'funciones', l: 'Se probaron funciones' },
  { k: 'bandeja',   l: 'Trae bandeja SIM' },
  { k: 'chip',      l: 'Trae chip' },
  { k: 'mojado',    l: 'Se mojó / tiene humedad' },
];
let _repVerif = {};
function repVerifPintar() {
  const cont = document.getElementById('rep-verif');
  if (!cont) return;
  cont.innerHTML = REP_VERIF.map(({ k, l }) => {
    const v = _repVerif[k] || '';
    return `<div class="rv-fila"><span class="rv-l">${l}</span><span class="rv-b">
      <button type="button" class="rv-btn${v === 'si' ? ' on si' : ''}" onclick="repVerifSet('${k}','si')">Sí</button>
      <button type="button" class="rv-btn${v === 'no' ? ' on no' : ''}" onclick="repVerifSet('${k}','no')">No</button>
    </span></div>`;
  }).join('');
}
function repVerifSet(k, v) {
  if (_repVerif[k] === v) delete _repVerif[k]; else _repVerif[k] = v;   // tocar de nuevo = sin marcar
  repVerifPintar();
}
function readVerif() {
  const out = {};
  REP_VERIF.forEach(({ k }) => { if (_repVerif[k] === 'si' || _repVerif[k] === 'no') out[k] = _repVerif[k]; });
  return out;
}
function loadVerif(data) { _repVerif = Object.assign({}, data || {}); repVerifPintar(); }

function resetChecklist() {
  document.querySelectorAll('#cl-form-body .cl-item').forEach(item => {
    const dot = item.querySelector('.cl-dot');
    dot.className = 'cl-dot na';
    dot.textContent = '−';
  });
  _updateClFormSummary();
}

// ── Seguimiento helpers ───────────────────
function toggleSeguimientoForm() {
  const body  = document.getElementById('seg-form-body');
  const arrow = document.getElementById('seg-form-arrow');
  if (!body) return;
  const hidden = body.classList.toggle('hidden');
  if (arrow) arrow.textContent = hidden ? '▼' : '▲';
}

function updateSegSummary() {
  const fecha = (document.getElementById('rep-fi-seg-fecha') || {}).value || '';
  const nota  = (document.getElementById('rep-fi-seg-nota')  || {}).value || '';
  const badge = document.getElementById('seg-form-summary');
  if (!badge) return;
  if (fecha) {
    badge.textContent = fecha + (nota ? ' · ' + nota.slice(0, 20) : '');
    badge.className = 'cl-summary-badge cl-badge-ok';
  } else {
    badge.textContent = '';
    badge.className = 'cl-summary-badge';
  }
}

function _loadSeguimientoForm(r) {
  const fechaEl = document.getElementById('rep-fi-seg-fecha');
  const notaEl  = document.getElementById('rep-fi-seg-nota');
  if (fechaEl) fechaEl.value = r.seguimientoFecha || '';
  if (notaEl)  notaEl.value  = r.seguimientoNota  || '';
  updateSegSummary();
}

function _resetSeguimientoForm() {
  const fechaEl = document.getElementById('rep-fi-seg-fecha');
  const notaEl  = document.getElementById('rep-fi-seg-nota');
  if (fechaEl) fechaEl.value = '';
  if (notaEl)  notaEl.value  = '';
  updateSegSummary();
}

// ── Garantía helpers ──────────────────────
function onGarantiaChange() {
  const sel = document.getElementById('rep-fi-garantia');
  const inp = document.getElementById('rep-fi-garantia-custom');
  inp.style.display = sel.value === 'custom' ? '' : 'none';
}

function _setGarantiaForm(dias) {
  const sel = document.getElementById('rep-fi-garantia');
  const inp = document.getElementById('rep-fi-garantia-custom');
  const presets = ['0', '30', '60', '90', '180', '365'];
  if (presets.includes(String(dias))) {
    sel.value = String(dias);
    inp.style.display = 'none';
  } else if (dias > 0) {
    sel.value = 'custom';
    inp.value = dias;
    inp.style.display = '';
  } else {
    sel.value = '0';
    inp.style.display = 'none';
  }
}

function _readGarantiaForm() {
  const sel = document.getElementById('rep-fi-garantia');
  if (sel.value === 'custom') return parseInt(document.getElementById('rep-fi-garantia-custom').value) || 0;
  return parseInt(sel.value) || 0;
}

// ── Form ──────────────────────────────────
// ── Fecha de ingreso ajustable (flechas, día por día) ──
let _repIngresoDate = null; // día elegido (Date a medianoche local)

function _repIngresoReset(date) {
  const base = (date instanceof Date && !isNaN(date)) ? date : new Date();
  _repIngresoDate = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  _repIngresoRender();
}

function _repIngresoShift(delta) {
  if (!_repIngresoDate) _repIngresoReset();
  const d = new Date(_repIngresoDate);
  d.setDate(d.getDate() + delta);
  // No permitir fechas futuras
  const hoy = new Date();
  const hoyMid = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  if (d > hoyMid) return;
  _repIngresoDate = d;
  _repIngresoRender();
}

function _repIngresoRender() {
  const lbl = document.getElementById('rep-fecha-ingreso-lbl');
  if (!lbl || !_repIngresoDate) return;
  const hoy = new Date();
  const hoyMid = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  const ayer = new Date(hoyMid); ayer.setDate(ayer.getDate() - 1);
  const fechaStr = _repIngresoDate.toLocaleDateString('es-AR', { weekday: 'short', day: '2-digit', month: 'short' });
  let prefijo = '';
  if (_repIngresoDate.getTime() === hoyMid.getTime()) prefijo = 'Hoy · ';
  else if (_repIngresoDate.getTime() === ayer.getTime()) prefijo = 'Ayer · ';
  lbl.textContent = prefijo + fechaStr;
}

// Devuelve el ISO a guardar: hoy → momento exacto; día pasado → ese día a la hora actual.
function _repIngresoISO() {
  if (!_repIngresoDate) return new Date().toISOString();
  const now = new Date();
  if (_repIngresoDate.toDateString() === now.toDateString()) return now.toISOString();
  const d = new Date(_repIngresoDate);
  d.setHours(now.getHours(), now.getMinutes(), now.getSeconds(), 0);
  return d.toISOString();
}

// ══════════════════════════════════════════
//  WIZARD de ingreso de reparación (solo al CREAR; editar usa el form clásico)
//  Mismo formulario/IDs de siempre, presentado de a un paso: saveRepair no cambia.
// ══════════════════════════════════════════
// Eran 5 pasos. Ahora 3: en el mostrador, con el cliente esperando, cinco
// pantallas es mucho. Se agruparon por lo que hacés, no por tipo de dato:
// primero el aparato que tenés en la mano, después qué le vas a hacer y
// cuánto sale, y al final quién es y cuándo lo busca. Lo que casi nunca se
// toca (costo, notas, checklist, foto) quedó plegado en el paso 3.
const _REPWIZ_TITLES = ['El equipo', 'El trabajo', 'Cliente y entrega'];
let _repwizIdx = -1; // -1 = wizard apagado (form clásico)

function _repwizStart() {
  _repwizIdx = 0;
  _repwizRender();
}

function _repwizOff() {
  _repwizIdx = -1;
  document.querySelectorAll('#rep-form-modal .repwiz-step').forEach(s => s.classList.remove('repwiz-step--hidden'));
  const hdr = document.getElementById('repwiz-hdr');
  const nav = document.getElementById('repwiz-nav');
  const actions = document.getElementById('rep-form-actions');
  if (hdr) hdr.style.display = 'none';
  if (nav) nav.style.display = 'none';
  if (actions) actions.style.display = '';
  const otro = document.getElementById('repwiz-otro-wrap');
  if (otro) otro.style.display = 'none';
}

function _repwizRender() {
  if (_repwizIdx < 0) return;
  const total = _REPWIZ_TITLES.length;
  const last = _repwizIdx === total - 1;
  document.querySelectorAll('#rep-form-modal .repwiz-step').forEach(s => {
    s.classList.toggle('repwiz-step--hidden', Number(s.dataset.rstep) !== _repwizIdx + 1);
  });
  const hdr = document.getElementById('repwiz-hdr');
  const nav = document.getElementById('repwiz-nav');
  const actions = document.getElementById('rep-form-actions');
  if (hdr) hdr.style.display = '';
  if (nav) nav.style.display = '';
  if (actions) actions.style.display = 'none';
  // Pasos numerados en vez de la barrita de progreso: se ve dónde estás, qué
  // falta y cómo se llama cada paso, todo de un vistazo. Los ya hechos son
  // clickeables para volver sin perder lo cargado.
  document.getElementById('repwiz-steps').innerHTML = _REPWIZ_TITLES.map((t, i) => {
    const estado = i < _repwizIdx ? 'hecho' : (i === _repwizIdx ? 'actual' : 'pend');
    return `<button type="button" class="repwiz-dot repwiz-dot--${estado}"
              ${i < _repwizIdx ? `onclick="_repwizIr(${i})"` : 'disabled'}>
        <span class="repwiz-dot-n">${i < _repwizIdx ? '✓' : i + 1}</span>
        <span class="repwiz-dot-t">${t}</span>
      </button>`;
  }).join('<span class="repwiz-sep"></span>');
  document.getElementById('repwiz-back').style.visibility = _repwizIdx === 0 ? 'hidden' : '';
  document.getElementById('repwiz-next').textContent = last ? '💾 Guardar' : 'Siguiente ➡️';
  // ➕ En el último paso de un ingreso nuevo: "Guardar y cargar otro equipo
  // de este cliente"
  const otro = document.getElementById('repwiz-otro-wrap');
  if (otro) otro.style.display = last && !editingRepairId ? '' : 'none';
  // Scroll arriba y foco en el primer campo del paso
  const body = document.querySelector('#rep-form-modal .modal-body');
  if (body) body.scrollTop = 0;
  const focos = { 0: 'rep-fi-marca', 1: 'rep-fi-arreglo', 2: 'rep-fi-nombre' };
  const fid = focos[_repwizIdx];
  if (fid) setTimeout(() => document.getElementById(fid)?.focus(), 150);
}

// Volver a un paso ya hecho tocando su número. Solo hacia atrás: para ir
// adelante hay que pasar por la validación.
function _repwizIr(i) {
  if (i < 0 || i >= _REPWIZ_TITLES.length || i > _repwizIdx) return;
  _repwizIdx = i;
  _repwizRender();
}

// "Más datos" del paso 3, plegado por defecto.
function toggleRepExtras() {
  const body  = document.getElementById('rep-extras-body');
  const arrow = document.getElementById('rep-extras-arrow');
  if (!body) return;
  const abierto = !body.classList.contains('hidden');
  body.classList.toggle('hidden', abierto);
  if (arrow) arrow.textContent = abierto ? '▼' : '▲';
}

function _repwizValidarPaso() {
  if (_repwizIdx === 0) {
    if (!document.getElementById('rep-fi-marca').value.trim())  { toast('Ingresá la marca', 'error');  return false; }
    if (!document.getElementById('rep-fi-modelo').value.trim()) { toast('Ingresá el modelo', 'error'); return false; }
  }
  if (_repwizIdx === 1) {
    if (!_repArreglos.length) { toast('Agregá al menos una reparación', 'error'); return false; }
  }
  return true;
}

// ══════════════════════════════════════════════════════════
//  REPARACIONES A HACER — varias por equipo, cada una con su precio
// ══════════════════════════════════════════════════════════
// Un equipo entra por más de una cosa (módulo + batería + ficha de carga) y
// antes solo se podía anotar una.
//
// Cómo se guarda, sin romper lo que ya está en Firestore:
//   · `arreglos`  → la lista de verdad: [{ texto, precio, hecho }]
//   · `arreglo`   → SIGUE existiendo como texto, y pasa a ser el resumen
//                   automático ("Módulo + Batería"). Las ~110 lecturas que ya
//                   había en la app (tablero, filtros, WhatsApp, QR, Telegram)
//                   no se tocan y siguen funcionando.
//   · `monto`     → la suma de los precios, editable para hacer precio.
// Es el mismo doble nivel que ya usa el carrito de la caja (items[] + totales)
// y las fases (fase detallada + estado calculado).

let _repArreglos = [];   // [{ texto, precio, hecho }]

function _arreglosResumen(lista) {
  return (lista || []).map(a => a.texto).filter(Boolean).join(' + ');
}

function _arreglosTotal(lista) {
  return (lista || []).reduce((s, a) => s + (Number(a.precio) || 0), 0);
}

// Reparaciones viejas: no tienen `arreglos`, solo el texto `arreglo`. Se las
// muestra como una sola línea para poder editarlas sin perder nada.
function _arreglosDesdeRepair(r) {
  if (Array.isArray(r?.arreglos) && r.arreglos.length) {
    return r.arreglos.map(a => ({
      texto: String(a.texto || ''),
      precio: Number(a.precio) || 0,
      hecho: !!a.hecho,
    }));
  }
  if (r?.arreglo) return [{ texto: String(r.arreglo), precio: Number(r.monto) || 0, hecho: false }];
  return [];
}

function _onArregloSelect(sel) {
  const custom = document.getElementById('rep-fi-arreglo-custom');
  if (sel.value === 'Otro') {
    custom.style.display = '';
    custom.value = '';
    custom.focus();
    return;
  }
  custom.style.display = 'none';
  if (sel.value) _addArreglo(sel.value);
  sel.value = '';   // vuelve a "+ Agregar reparación..." para sumar otra
}

function _addArregloCustom() {
  const custom = document.getElementById('rep-fi-arreglo-custom');
  const txt = custom.value.trim();
  if (!txt) { toast('Escribí qué reparación es', 'error'); return; }
  _addArreglo(txt);
  custom.value = '';
  custom.style.display = 'none';
  document.getElementById('rep-fi-arreglo').value = '';
}

function _addArreglo(texto) {
  const t = String(texto || '').trim();
  if (!t) return;
  // Repetir la misma reparación casi siempre es un doble toque sin querer.
  if (_repArreglos.some(a => a.texto.toLowerCase() === t.toLowerCase())) {
    toast('Esa reparación ya está en la lista', 'error');
    return;
  }
  // 💲 Con el precio sugerido de este modelo (lista o el último que se pasó);
  // se puede cambiar. Antes arrancaba en $0 y había que acordarse el precio.
  const sug = (typeof iaPrecioSugerido === 'function') ? iaPrecioSugerido(t) : 0;
  _repArreglos.push({ texto: t, precio: sug, hecho: false });
  _renderArreglos();
  if (sug) { _syncMontoDesdeArreglos(); _renderArreglosTotal(); }
}

function _removeArreglo(i) {
  _repArreglos.splice(i, 1);
  _renderArreglos();
}

function _setArregloTexto(i, val) {
  if (_repArreglos[i]) _repArreglos[i].texto = String(val || '').trim();
}

function _setArregloPrecio(i, val) {
  if (!_repArreglos[i]) return;
  _repArreglos[i].precio = Math.max(0, parseFloat(val) || 0);
  _syncMontoDesdeArreglos();
  _renderArreglosTotal();
}

// El monto se autocompleta con la suma, igual que el carrito de la caja: se
// puede pisar a mano para hacer precio y no se vuelve a tocar solo.
let _montoTocadoAMano = false;
function _syncMontoDesdeArreglos() {
  const el = document.getElementById('rep-fi-monto');
  if (!el || _montoTocadoAMano) return;
  const total = _arreglosTotal(_repArreglos);
  if (total > 0) el.value = total;
}

function _renderArreglosTotal() {
  const wrap = document.getElementById('rep-arreglos-total');
  if (!wrap) return;
  const total = _arreglosTotal(_repArreglos);
  if (_repArreglos.length < 2 || total <= 0) { wrap.classList.add('hidden'); return; }
  wrap.classList.remove('hidden');
  wrap.innerHTML = `<span>Total ${_repArreglos.length} reparaciones</span><b>${fmt(total)}</b>`;
}

function _renderArreglos() {
  const wrap = document.getElementById('rep-arreglos-list');
  if (!wrap) return;
  if (!_repArreglos.length) {
    wrap.innerHTML = '';
    _renderArreglosTotal();
    _sugerirRepuestos();
    return;
  }
  wrap.innerHTML = _repArreglos.map((a, i) => `
    <div class="arr-line">
      <input class="fi arr-line-txt" type="text" value="${esc(a.texto)}"
             onchange="_setArregloTexto(${i}, this.value)" placeholder="Reparación">
      <input class="fi arr-line-precio" type="number" min="0" inputmode="numeric"
             value="${a.precio || ''}" placeholder="$"
             oninput="_setArregloPrecio(${i}, this.value)">
      <button type="button" class="arr-line-del" onclick="_removeArreglo(${i})" title="Quitar">✕</button>
    </div>`).join('');
  _renderArreglosTotal();
  _sugerirRepuestos();
  // 💲 Que el recuadro del modelo marque bien cuáles ya están en la orden
  if (typeof _repuModeloPintar === 'function') _repuModeloPintar();
}

// ══════════════════════════════════════════════════════════
//  "NO VA" — por qué se cierra la orden
// ══════════════════════════════════════════════════════════
// Antes solo se preguntaba si el equipo ya se había devuelto, y el motivo era
// un texto libre que además solo se llegaba desde el tablero de fases. Texto
// libre no se puede contar: para saber si estás perdiendo trabajos por precio
// hace falta una categoría.
//
// `motivoCierre` es campo NUEVO (categoría). El `motivo` de texto libre del
// tablero se queda como estaba, para el detalle.
const NOVA_MOTIVOS = [
  { k: 'presupuesto', ico: '💸', txt: 'Rechazó el presupuesto' },
  { k: 'sin-arreglo', ico: '🔧', txt: 'No tiene arreglo' },
  { k: 'sin-repuesto', ico: '📦', txt: 'No se consigue el repuesto' },
  { k: 'no-aparecio', ico: '👻', txt: 'El cliente no apareció' },
  { k: 'otro',        ico: '❓', txt: 'Otro' },
];

function novaMotivoLabel(k) {
  const m = NOVA_MOTIVOS.find(x => x.k === k);
  return m ? m.txt : '';
}

// Cuando el cierre viene del tablero, la fase ya dice la categoría.
function _motivoDesdeFase(fase) {
  if (fase === 'irreparable') return 'sin-arreglo';
  if (fase === 'rechazado')   return 'presupuesto';
  return null;
}

let _novaCb = null;
let _novaMotivo = null;

// Devuelve Promise<{ motivoCierre, devuelto } | null>. null = canceló.
function openNoVaModal(r) {
  return new Promise(resolve => {
    _novaCb = resolve;
    _novaMotivo = null;
    document.getElementById('nova-info').innerHTML =
      `<b>N°${r.nOrden || '?'}</b> — ${esc(r.marca || '')} ${esc(r.modelo || '')}`;
    document.getElementById('nova-devuelto').checked = false;
    _renderNovaMotivos();
    document.getElementById('nova-overlay').classList.remove('hidden');
    document.getElementById('nova-modal').classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  });
}

function _renderNovaMotivos() {
  document.getElementById('nova-motivos').innerHTML = NOVA_MOTIVOS.map(m => `
    <button type="button" class="nova-motivo${_novaMotivo === m.k ? ' nova-motivo--sel' : ''}"
            onclick="_pickNovaMotivo('${m.k}')">
      <span class="nova-motivo-ico">${m.ico}</span>${m.txt}
    </button>`).join('');
}

function _pickNovaMotivo(k) {
  _novaMotivo = k;
  _renderNovaMotivos();
}

function closeNoVaModal(result) {
  document.getElementById('nova-overlay').classList.add('hidden');
  document.getElementById('nova-modal').classList.add('hidden');
  document.body.style.overflow = '';
  if (_novaCb) { const cb = _novaCb; _novaCb = null; cb(result); }
  _novaMotivo = null;
}

function confirmNoVa() {
  if (!_novaMotivo) { toast('Elegí por qué no va', 'error'); return; }
  closeNoVaModal({
    motivoCierre: _novaMotivo,
    devuelto: document.getElementById('nova-devuelto').checked,
  });
}

// ══════════════════════════════════════════════════════════
//  ACCIONES DE LA CARD
// ══════════════════════════════════════════════════════════
// Antes eran hasta 4 chips del mismo peso en una fila envuelta: la acción que
// hacés veinte veces por día (avanzar el estado) competía visualmente con
// GARANTÍA, que tocás una vez cada tanto.
//
// Ahora hay dos niveles:
//   · Primarias: lo del día a día. Sólidas, grandes, fáciles de acertar en el
//     celu. Como mucho tres: avanzar el estado, cobrar y avisar al cliente.
//   · Secundarias: el resto, en fantasma y más chicas. Están cuando las
//     necesitás pero no le gritan al ojo.

const _EST_CFG = {
  listo:     { ico: '✅', label: 'Listo',     cls: 'chip-listo'     },
  entregado: { ico: '📦', label: 'Entregado', cls: 'chip-entregado' },
  reparando: { ico: '🔧', label: 'Reparando', cls: 'chip-reparando' },
  cancelado: { ico: '✖',  label: 'No va',     cls: 'chip-cancelado' },
};
// A qué estados se puede saltar desde cada uno
// El estado que se guarda es 'no va'. Antes la tabla solo tenía 'cancelado'
// (el nombre viejo), así que las cards de "No va" quedaban SIN botones: ni
// reabrir ni marcar devuelto, había que entrar a la ficha.
const _EST_MAP = {
  reparando: ['listo', 'cancelado'],
  listo:     ['entregado', 'reparando', 'cancelado'],
  entregado: ['reparando'],
  'no va':   ['reparando'],               // se devuelve con "Devuelto", o se reabre
  cancelado: ['reparando'],               // datos legacy
  'no van':  ['reparando'],               // datos legacy
};
// El paso natural: el que hacés sin pensar. Va como acción principal.
const _EST_SIGUIENTE = { reparando: 'listo', listo: 'entregado' };

function _cardAccionesHtml(r) {
  const pri = [], sec = [];
  const chip = (cls, extra, onclick, ico, label) =>
    `<button class="card-chip ${cls} ${extra}" onclick="${onclick}">${ico} ${label}</button>`;

  // ── Primarias ──
  const sig = _EST_SIGUIENTE[r.estado];
  if (sig) {
    const c = _EST_CFG[sig];
    pri.push(chip(c.cls, 'card-chip--pri', `quickStatusChange(event,'${r.id}','${sig}')`, c.ico, c.label));
  }
  // "No va" sin devolver: lo que queda por hacer es dárselo al cliente.
  if (_esNoVa(r.estado) && r.devuelto !== true && typeof tpMarcarDevuelto === 'function') {
    pri.push(chip('chip-entregado', 'card-chip--pri',
      `event.stopPropagation();tpMarcarDevuelto('${r.id}')`, '↩️', 'Devuelto'));
  }
  if (r.monto > 0 && !r.cobrado && (r.estado === 'listo' || r.estado === 'entregado')) {
    pri.push(chip('chip-cobrar', 'card-chip--pri',
      `event.stopPropagation();abrirCobro('${r.id}')`, '💰', 'Cobrar'));
  }
  // Avisar por WhatsApp: la acción más usada del día, y hasta ahora estaba
  // como un ícono suelto arriba, lejos del resto de los botones.
  if (r.tlf) {
    pri.push(chip('chip-wa', 'card-chip--pri',
      `event.stopPropagation();${typeof tpWaElegir === 'function' ? 'tpWaElegir' : 'repairWhatsApp'}('${r.id}')`, '📲', 'Avisar'));
  }

  // ── Secundarias ──
  (_EST_MAP[r.estado] || []).filter(st => st !== sig).forEach(st => {
    const c = _EST_CFG[st];
    sec.push(chip(c.cls, 'card-chip--sec', `quickStatusChange(event,'${r.id}','${st}')`, c.ico, c.label));
  });
  if (r.tlf) {
    sec.push(chip('chip-tel', 'card-chip--sec',
      `event.stopPropagation();window.location.href='tel:${String(r.tlf).replace(/\D/g, '')}'`, '📞', 'Llamar'));
  }
  // Reimprimir la boleta: pasaba seguido y había que abrir la ficha para eso.
  sec.push(chip('chip-boleta', 'card-chip--sec',
    `event.stopPropagation();opcionesBoletaReparacion('${r.id}')`, '🖨', 'Boleta'));
  // Garantía: solo tiene sentido en un equipo YA entregado que volvió. Antes
  // aparecía en casi todas las cards, incluso en las que seguían en el taller.
  if (!r.esGarantia && r.estado === 'entregado') {
    sec.push(chip('chip-garantia', 'card-chip--sec',
      `event.stopPropagation();openGarantiaModal('${r.id}')`, '🔄', 'Garantía'));
  }
  sec.push(chip('chip-nota', 'card-chip--sec',
    `event.stopPropagation();openNotaModal('${r.id}')`, '📝', r.notaRapida ? 'Ver nota' : 'Nota'));

  return `
    <div class="card-acciones" onclick="event.stopPropagation()">
      ${pri.length ? `<div class="card-acc-pri">${pri.join('')}</div>` : ''}
      <div class="card-acc-sec">${sec.join('')}</div>
    </div>`;
}

// Abrir el cobro desde la card. Antes el onclick traía la búsqueda entera
// escrita adentro (`REPAIRS.find(x=>x.id===...)`), con un ">" que ensucia el
// atributo HTML.
function abrirCobro(id) {
  const r = REPAIRS.find(x => x.id === id);
  if (r) openCobroModal(r);
}

// ── Lo que quedó sin imprimir ─────────────────────────────
// Si el equipo se carga desde un celular, la etiquetadora del local no está
// ahí. Queda anotado en la reparación y la compu del mostrador lo muestra en
// una barra para imprimirlo de un toque.
function _anotarPendiente(id, pend) {
  if (!pend || (!pend.etiqueta && !pend.hoja)) return;
  const campos = {};
  if (pend.etiqueta) campos.etiquetaPendiente = true;
  if (pend.hoja)     campos.hojaPendiente = true;
  // Sin await: no se frena el mostrador por esto.
  db.collection('repairs').doc(id).update(campos).catch(e => console.error('pendiente:', e));
  const rep = REPAIRS.find(x => x.id === id);
  if (rep) Object.assign(rep, campos);
  toast('🏷️ Queda para imprimir en la compu', 'info');
}

// Lo que este aparato SÍ puede imprimir y está esperando.
function _repPendientes(tipo) {
  const campo = tipo === 'hoja' ? 'hojaPendiente' : 'etiquetaPendiente';
  if (typeof qzActivo !== 'function' || !qzActivo(tipo)) return [];
  return REPAIRS.filter(r => r[campo] === true);
}

// La barra: solo en el aparato que tiene esa impresora configurada.
function repPintarPendientes() {
  const etq = _repPendientes('etiqueta');
  const hoj = _repPendientes('hoja');
  let b = document.getElementById('rep-pend-barra');
  if (!etq.length && !hoj.length) { b?.remove(); return; }
  if (!b) {
    b = document.createElement('div');
    b.id = 'rep-pend-barra';
    b.className = 'rep-pend-barra';
    document.body.appendChild(b);
  }
  const partes = [];
  if (etq.length) partes.push(`${etq.length} etiqueta${etq.length === 1 ? '' : 's'}`);
  if (hoj.length) partes.push(`${hoj.length} hoja${hoj.length === 1 ? '' : 's'}`);
  b.innerHTML = `<b>🏷️ ${partes.join(' y ')} para imprimir</b>
    <button type="button" class="btn-primary" onclick="repImprimirPendientes()">Imprimir</button>
    <button type="button" class="rep-pend-x" onclick="repPendientesDespues()" title="Después">✕</button>`;
}

// La cruz la calla hasta el próximo ingreso: lo pendiente no se borra.
let _pendOculto = false;
function repPendientesDespues() {
  _pendOculto = true;
  document.getElementById('rep-pend-barra')?.remove();
}

async function repImprimirPendientes() {
  const etq = _repPendientes('etiqueta');
  const hoj = _repPendientes('hoja');
  if (!etq.length && !hoj.length) return;
  document.getElementById('rep-pend-barra')?.remove();
  try {
    // Las etiquetas van todas juntas en una tirada; las hojas, una por una.
    if (etq.length && typeof printEtiquetasReparaciones === 'function') {
      printEtiquetasReparaciones(etq);
      await _repMarcarImpreso(etq, 'etiquetaPendiente');
    }
    // Las hojas: se elige UNA vez qué sale (original, copia, las dos o nada)
    // para todas. Las que se dejan sin imprimir igual se sacan de pendientes.
    const hojas = c => { for (const r of hoj) { window._printRep = r; if (typeof printRepair === 'function') printRepair('A5', c); } };
    if (hoj.length) {
      if (typeof prElegirCopias === 'function') {
        prElegirCopias(`🧾 ${hoj.length === 1 ? 'La boleta pendiente' : hoj.length + ' boletas pendientes'}: ¿qué imprimo?`, hojas);
      } else hojas('ambas');
      await _repMarcarImpreso(hoj, 'hojaPendiente');
    }
    toast('🖨️ Listo', 'success');
  } catch (e) {
    console.error('imprimir pendientes:', e);
    toast('No se pudo imprimir todo', 'error');
    repPintarPendientes();
  }
}

async function _repMarcarImpreso(lista, campo) {
  for (let i = 0; i < lista.length; i += 450) {
    const batch = db.batch();
    lista.slice(i, i + 450).forEach(r => {
      batch.update(db.collection('repairs').doc(r.id), { [campo]: false });
      r[campo] = false;
    });
    await batch.commit();
  }
}

// ── Equipo de gremio ──────────────────────────────────────
// Equipos que trae otro taller. Van con el MISMO contador de órdenes (es una
// reparación más) pero no llevan la hoja A5: esa tiene las condiciones y la
// garantía para el cliente de mostrador, y al colega no le sirve.
function repEsGremio() { return !!document.getElementById('rep-fi-gremio')?.checked; }

function repGremioToggle() {
  const on = repEsGremio();
  const lbl = document.getElementById('rep-lbl-nombre');
  if (lbl) lbl.textContent = on ? 'Taller / colega' : 'Nombre del cliente';
  const nom = document.getElementById('rep-fi-nombre');
  if (nom) nom.placeholder = on ? 'Nombre del taller' : 'Juan García';
}

// La etiqueta del equipo (la que queda pegada en el taller).
// Sale de la ficha abierta; `window._printRep` es lo que ya usa print.js.
function etiquetaReparacion(id) {
  const r = id ? REPAIRS.find(x => x.id === id) : window._printRep;
  if (!r) { toast('No encontré esa reparación', 'error'); return; }
  if (typeof printEtiquetasReparaciones !== 'function') { toast('No se puede imprimir desde acá', 'error'); return; }
  printEtiquetasReparaciones([r]);
}

let _ultimoIngreso = null;

// Reimprimir la boleta desde la lista, sin abrir la ficha.
function reimprimirBoleta(id) {
  const r = REPAIRS.find(x => x.id === id);
  if (!r) return;
  window._printRep = r;          // print.js lee de acá
  printRepair('A5');
}

// ── El arreglo en la card de la lista ───────────────────────
// Con varias reparaciones, `arreglo` es el resumen ("Módulo + Batería + Ficha
// de carga") y en una card angosta eso envolvía a tres líneas. Acá va solo la
// primera, en una línea, y al lado cuántas hechas sobre el total. La lista
// completa está en la ficha.
function _arregloCardHtml(r) {
  const lista = _arreglosDesdeRepair(r);
  if (lista.length <= 1) {
    return `<span class="card-specs">🔧 ${esc(r.arreglo || '')}</span>`;
  }
  const hechas = lista.filter(a => a.hecho).length;
  const todas  = hechas === lista.length;
  return `<span class="card-specs">
    <span class="card-arr-txt">🔧 ${esc(lista[0].texto)}</span>
    <span class="card-arr-n ${todas ? 'card-arr-n--ok' : ''}">${todas ? '✓ ' : ''}${hechas}/${lista.length}</span>
  </span>`;
}

// ── La lista en la ficha, con el tilde de "hecho" ───────────
// Acá sí sirve tildar: si el equipo entró por módulo + batería y el módulo ya
// está, verlo de un vistazo vale. En el alta no, porque no hay nada hecho.
function _arreglosDetHtml(r) {
  const lista = _arreglosDesdeRepair(r);
  if (lista.length <= 1) {
    return `<div class="det-row">
      <span class="det-label">Arreglo</span>
      <span class="det-val">${esc(r.arreglo || '—')}</span>
    </div>`;
  }
  const hechas = lista.filter(a => a.hecho).length;
  return `<div class="det-row det-row--full">
    <span class="det-label">Reparaciones <small>(${hechas}/${lista.length})</small></span>
    <div class="det-arr-list">
      ${lista.map((a, i) => `
        <label class="det-arr ${a.hecho ? 'det-arr--hecha' : ''}">
          <input type="checkbox" ${a.hecho ? 'checked' : ''}
                 onchange="toggleArregloHecho('${r.id}', ${i}, this.checked)">
          <span class="det-arr-txt">${esc(a.texto)}</span>
          ${a.precio > 0 ? `<span class="det-arr-precio">${fmt(a.precio)}</span>` : ''}
        </label>`).join('')}
    </div>
  </div>`;
}

// Tildar una reparación como hecha. Solo toca `arreglos`: no mueve el estado ni
// la fase del equipo, que siguen manejándose desde el tablero.
async function toggleArregloHecho(repairId, i, hecho) {
  const r = REPAIRS.find(x => x.id === repairId);
  if (!r) return;
  const lista = _arreglosDesdeRepair(r);
  if (!lista[i]) return;
  lista[i].hecho = !!hecho;
  r.arreglos = lista;          // snapshot local, para que la ficha se refresque ya
  try {
    await db.collection('repairs').doc(repairId).update({ arreglos: lista });
    _repPatchLocal(repairId, { arreglos: lista });
    const hechas = lista.filter(a => a.hecho).length;
    if (hechas === lista.length) toast('✅ Todas las reparaciones hechas', 'success');
  } catch (e) {
    console.error('toggleArregloHecho:', e);
    lista[i].hecho = !hecho;
    r.arreglos = lista;
    toast('No se pudo guardar', 'error');
  }
  if (typeof openRepairDetail === 'function') openRepairDetail(repairId);
}

// ── ¿Hay repuesto en stock para lo que se va a hacer? ───────
// Saberlo al INGRESO cambia lo que le prometés al cliente. Antes te enterabas
// recién al marcar "listo".
//
// CUPO: no dispara ninguna lectura a Firestore. Usa REPUESTOS solo si la
// sección ya se abrió en esta sesión y por eso está en memoria; si no, no
// muestra nada. Nunca engancha un listener.
function _sugerirRepuestos() {
  const wrap = document.getElementById('rep-arreglos-repuesto');
  if (!wrap) return;
  wrap.classList.add('hidden');
  wrap.innerHTML = '';

  if (typeof REPUESTOS === 'undefined' || !REPUESTOS.length) return;
  if (!_repArreglos.length) return;

  const marca  = (document.getElementById('rep-fi-marca')  || {}).value?.trim() || '';
  const modelo = (document.getElementById('rep-fi-modelo') || {}).value?.trim() || '';
  if (!marca && !modelo) return;

  const avisos = [];
  _repArreglos.forEach(a => {
    if (!a.texto) return;
    // La primera palabra del arreglo es la que nombra la pieza:
    // "Módulo / Pantalla" → "Módulo", "Ficha de carga" → "Ficha".
    const pieza = a.texto.split(/[\/\s]+/)[0];
    if (!pieza || pieza.length < 3) return;
    const candidatos = REPUESTOS.filter(r =>
      searchMatch([r.nombre, r.marca, r.modelo, r.tipo], [pieza, marca, modelo].filter(Boolean).join(' '))
    );
    if (!candidatos.length) return;
    const total = candidatos.reduce((s, r) => s + (Number(r.cantidad) || 0), 0);
    avisos.push({ texto: a.texto, total, nombre: candidatos[0].nombre || '' });
  });

  if (!avisos.length) return;
  wrap.classList.remove('hidden');
  wrap.innerHTML = avisos.map(v => v.total > 0
    ? `<div class="arr-rep arr-rep--ok">🔩 <b>${esc(v.texto)}</b>: hay ${v.total} en stock <small>(${esc(v.nombre)})</small></div>`
    : `<div class="arr-rep arr-rep--no">🔩 <b>${esc(v.texto)}</b>: sin stock — hay que pedirlo</div>`
  ).join('');
}

// ── 🔩 Repuestos del modelo, en el ingreso ─────────────────
// Alan (22/11): "cuando entra un equipo, cuando ponemos el modelo, estaría
// bueno que nos diga qué repuestos hay". Apenas se escriben marca y modelo
// (paso 1) aparece la lista de repuestos de ESE modelo con su stock y su
// precio de venta: se le puede dar precio y demora al cliente en el momento.
// (El aviso de arriba, _sugerirRepuestos, sigue en el paso 2 por reparación.)
const _RM_VARIANTES = ['pro', 'max', 'plus', 'mini', 'ultra', 'lite', 'fe', 'neo', 'prime', 'power', 'play'];
const _RM_RELLENO = ['galaxy', 'moto', '5g', '4g', 'lte'];
function _rmNorm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim(); }
// "Apple" y "iPhone" son la misma marca para los repuestos
function _rmMarca(s) { const m = _rmNorm(s); return m === 'apple' ? 'iphone' : m; }

// Los repuestos que son de este modelo. Palabras enteras ("A54" no trae el
// "A5"), y si el repuesto es de una variante que no se escribió ("13 Pro"
// cuando se puso "13"), no entra. Primero los que hay en stock.
function repuestosDelModelo(marca, modelo, lista) {
  const mq = _rmMarca(marca);
  let toks = _rmNorm(modelo).split(' ').filter(Boolean);
  if (mq) toks = toks.filter(t => t !== mq && !(mq === 'iphone' && t === 'apple'));
  // "Galaxy A54 5G" es el A54: esas palabras no cuentan (si no, el repuesto
  // cargado como "A54" no aparecía al escribir "Galaxy A54")
  toks = toks.filter(t => !_RM_RELLENO.includes(t));
  if (!toks.length || !Array.isArray(lista)) return [];
  const out = lista.filter(r => {
    if (!r) return false;
    const mr = _rmMarca(r.marca);
    if (mq && mr && mr !== mq) return false;
    const set = new Set(_rmNorm([r.modelo, r.nombre].join(' ')).split(' '));
    if (!toks.every(t => set.has(t))) return false;
    // Variante de más ("pro", "max"…) que no se escribió: es otro modelo
    return !_RM_VARIANTES.some(v => set.has(v) && !toks.includes(v));
  });
  return out.sort((a, b) => (((Number(b.cantidad) || 0) > 0) - ((Number(a.cantidad) || 0) > 0))
    || String(a.tipo || a.nombre || '').localeCompare(String(b.tipo || b.nombre || '')));
}

let _rmT = null;
function _repuModeloPintar() {
  const box = document.getElementById('rep-repu-modelo');
  if (!box) return;
  // Solo se redibuja si cambió lo que muestra. Antes, al tocar un precio, el
  // campo modelo perdía el foco, el navegador avisaba "change", el recuadro se
  // rehacía debajo del dedo y el toque se perdía.
  const poner = h => { if (box._rmHtml !== h) { box._rmHtml = h; box.innerHTML = h; } };
  const marca  = (document.getElementById('rep-fi-marca')  || {}).value || '';
  const modelo = (document.getElementById('rep-fi-modelo') || {}).value || '';
  if (!modelo.trim()) { box.classList.add('hidden'); poner(''); return; }
  _rmEstilos();
  const titulo = esc([marca.trim(), modelo.trim()].filter(Boolean).join(' '));
  // 💲 Arriba, los precios de reparación de este modelo (ingreso-ayudas.js):
  // módulo, batería, pin de carga… con el precio de la lista o el último cobrado.
  const precios = (typeof iaPreciosHtml === 'function') ? iaPreciosHtml(marca, modelo) : '';
  const cab = `<div class="rm-cab">📱 ${titulo}</div>` + precios + `<div class="ia-sec">🔩 Repuestos</div>`;
  box.classList.remove('hidden');
  if (typeof REPUESTOS === 'undefined' || !REPUESTOS.length) {
    poner(cab + '<div class="rm-nada">Cargando los repuestos…</div>');
    return;
  }
  const lista = repuestosDelModelo(marca, modelo, REPUESTOS);
  if (!lista.length) {
    poner(cab + '<div class="rm-nada">No hay repuestos cargados para este modelo.</div>');
    return;
  }
  const MAX = 8;
  poner(cab + lista.slice(0, MAX).map(r => {
    const cant = Number(r.cantidad) || 0;
    const venta = Number(r.precioVenta) || 0;
    return `<div class="rm-fila">
      <span class="rm-nom">${esc(r.tipo || '')}${r.tipo && r.nombre ? ' · ' : ''}<span>${esc(r.nombre || '')}</span></span>
      ${venta ? `<span class="rm-precio">$${venta.toLocaleString('es-AR')}</span>` : ''}
      <span class="rm-stock ${cant > 0 ? 'ok' : 'no'}">${cant > 0 ? cant + ' en stock' : 'sin stock · pedir'}</span>
    </div>`;
  }).join('') + (lista.length > MAX ? `<div class="rm-nada">y ${lista.length - MAX} más en 🔩 Repuestos</div>` : ''));
}
function _repuModeloProgramar() { clearTimeout(_rmT); _rmT = setTimeout(_repuModeloPintar, 250); }

function _rmEstilos() {
  if (document.getElementById('rm-css')) return;
  const st = document.createElement('style');
  st.id = 'rm-css';
  st.textContent = `
  #rep-repu-modelo { border: 1px solid var(--border, rgba(128,128,128,.3)); border-radius: 12px; padding: 10px 12px; background: var(--bg2, rgba(128,128,128,.06)); display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; }
  #rep-repu-modelo.hidden { display: none; }
  .rm-cab { font-weight: 700; font-size: 13.5px; }
  .rm-fila { display: flex; align-items: center; gap: 8px; font-size: 13px; }
  .rm-nom { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
  .rm-nom span { font-weight: 400; color: var(--t2, #888); }
  .rm-precio { font-variant-numeric: tabular-nums; font-weight: 600; }
  .rm-stock { flex: none; font-size: 11.5px; font-weight: 700; padding: 3px 8px; border-radius: 99px; }
  .rm-stock.ok { background: rgba(16,185,129,.15); color: #10b981; }
  .rm-stock.no { background: rgba(239,68,68,.13); color: #ef4444; }
  .rm-nada { font-size: 12.5px; color: var(--t2, #888); }`;
  document.head.appendChild(st);
}

function _repwizNext() {
  if (_repwizIdx < 0) return;
  if (!_repwizValidarPaso()) return;
  if (_repwizIdx === _REPWIZ_TITLES.length - 1) {
    document.getElementById('rep-form-save')?.click(); // último paso → guardar de verdad
    return;
  }
  _repwizIdx++;
  _repwizRender();
}

function _repwizBack() {
  if (_repwizIdx <= 0) return;
  _repwizIdx--;
  _repwizRender();
}

function openRepairForm(id) {
  _repFormTocado = false;
  if (typeof tpFrenar === 'function' && tpFrenar('reparaciones', id ? 'editar reparaciones' : 'tomar reparaciones')) return;
  if (!id && typeof semRefrescar === 'function') semRefrescar();   // 🟢🔴 la impresora de la caja
  // (Después del permiso: sin permiso no se lee nada.)
  // 🔩 Para mostrar los repuestos del modelo hacen falta en memoria. CUPO: es
  // la misma escucha de la sección Repuestos (una lectura de la colección por
  // sesión, después solo los cambios); si ya se abrió, no lee nada de nuevo.
  if (typeof listenRepuestos === 'function') listenRepuestos();
  // 💲 Y la lista de precios de reparación (una vez, del caché si está fresco)
  if (typeof iaCargarPrecios === 'function') iaCargarPrecios();
  // 📥 Fotos de cómo ingresa: vacías si es nueva, las guardadas si se edita
  if (typeof fiReset === 'function') fiReset(id ? (REPAIRS.find(x => x.id === id) || null) : null);
  // 📷 Fotos del equipo (rep-fotos.js), como en el stock
  if (typeof rfReset === 'function') rfReset(id ? (REPAIRS.find(x => x.id === id) || null) : null);
  setTimeout(() => { if (typeof _repuModeloPintar === 'function') _repuModeloPintar(); }, 0);
  editingRepairId = id || null;
  const COMMON_ARREGLOS = [
    'Módulo / Pantalla','Ficha de carga','Batería','Módulo + Templado',
    'Sistemas / Software','Conector','Revisión','Placa','Cámara',
    // Separados: son repuestos y precios distintos. 'Altavoz / Micrófono' queda
    // en la lista para que las reparaciones viejas no figuren como "otro".
    'Altavoz','Micrófono','Altavoz / Micrófono'
  ];

  if (id) {
    const r = REPAIRS.find(x => x.id === id);
    if (!r) return;
    document.getElementById('rep-form-title').textContent = '✏️ Editar Reparación';
    document.getElementById('rep-orden-row').style.display    = '';
    document.getElementById('rep-orden-spacer').style.display = '';
    // Editable: si un número quedó mal cargado, tiene que poder corregirse
    // (antes quedaba trabado y no había forma de arreglarlo).
    document.getElementById('rep-orden-label').textContent    = 'N° Orden (editable)';
    const ordenInput = document.getElementById('rep-fi-orden');
    ordenInput.value    = r.nOrden || '';
    ordenInput.readOnly = false;
    ordenInput.style.background = '';
    ordenInput.style.color      = '';
    document.getElementById('rep-fi-marca').value  = r.marca  || '';
    document.getElementById('rep-fi-modelo').value = r.modelo || '';

    const isCustom = r.arreglo && !COMMON_ARREGLOS.includes(r.arreglo);
    // El select vuelve a "+ Agregar reparación..."; lo cargado va a la lista.
    { const sm = document.getElementById('rep-fi-sena-metodo'); if (sm) sm.value = 'Efectivo'; }
    document.getElementById('rep-fi-arreglo').value = '';
    document.getElementById('rep-fi-arreglo-custom').style.display = 'none';
    document.getElementById('rep-fi-arreglo-custom').value = '';
    _repArreglos = _arreglosDesdeRepair(r);
    // Al editar, el monto ya está puesto: no lo pisa la suma.
    _montoTocadoAMano = true;
    _renderArreglos();

    const imeiEl = document.getElementById('rep-fi-imei');
    if (imeiEl) imeiEl.value = r.imei || '';
    document.getElementById('rep-fi-falla').value      = r.falla        || '';
    document.getElementById('rep-fi-condicion').value  = r.condicion    || '';
    document.getElementById('rep-fi-codigo').value     = r.codigo       || '';
    document.getElementById('rep-fi-monto').value      = r.monto        || '';
    document.getElementById('rep-fi-sena').value       = r.sena         || '';
    document.getElementById('rep-fi-fecha-est').value  = r.fechaEstimada|| '';
    const gre = document.getElementById('rep-fi-gremio');
    if (gre) gre.checked = !!r.gremio;
    repGremioToggle();
    document.getElementById('rep-fi-nombre').value     = r.nombre       || '';
    document.getElementById('rep-fi-tlf').value        = r.tlf          || '';
    document.getElementById('rep-fi-dni').value        = r.dni          || '';
    document.getElementById('rep-fi-obs').value         = r.observaciones || '';
    document.getElementById('rep-fi-costo').value = r.costo || '';
    const _pEl = document.getElementById('rep-fi-presupuesto'); if (_pEl) _pEl.value = r.presupuesto || '';
    refreshStaffSelect(r.tecnico || '');
    _setGarantiaForm(r.diasGarantia || 0);
    loadChecklist(r.checklist || {});
    loadVerif(r.verif);
    _loadSeguimientoForm(r);

    const accs = r.accesorios || [];
    document.getElementById('acc-cargador').checked    = accs.includes('cargador');
    document.getElementById('acc-funda').checked       = accs.includes('funda');
    document.getElementById('acc-caja').checked        = accs.includes('caja');
    document.getElementById('acc-auriculares').checked = accs.includes('auriculares');

    window._currentPatronDots = r.patron || null;
    window._currentPatronImg  = r.patronImg || null;
    const patronPrev = document.getElementById('patron-preview');
    if (r.patronImg) {
      patronPrev.innerHTML = r.patronImg;
      patronPrev.style.display = '';
      document.getElementById('btn-patron-clear').style.display = '';
    } else {
      patronPrev.innerHTML = '';
      patronPrev.style.display = 'none';
      document.getElementById('btn-patron-clear').style.display = 'none';
    }
    // Foto
    window._currentFotoBase64 = null;
    if (r.foto) {
      window._currentFotoBase64 = r.foto;
      document.getElementById('rep-fi-foto-img').src = r.foto;
      document.getElementById('rep-fi-foto-preview').classList.remove('hidden');
    } else {
      document.getElementById('rep-fi-foto-img').src = '';
      document.getElementById('rep-fi-foto-preview').classList.add('hidden');
    }
    _repIngresoReset(r.fechaIngreso ? new Date(r.fechaIngreso) : null);
  } else {
    document.getElementById('rep-form-title').textContent = '🔧 Nueva Reparación';
    // Un ingreso nuevo "de cero" corta la tanda del mismo cliente
    if (!_repAbriendoOtro) _repTanda = null;
    document.getElementById('rep-otro-banner')?.classList.add('hidden');
    // Que no quede tildado del ingreso anterior: el de gremio es la excepción.
    const greN = document.getElementById('rep-fi-gremio');
    if (greN) greN.checked = false;
    repGremioToggle();
    document.getElementById('rep-orden-row').style.display    = '';
    document.getElementById('rep-orden-spacer').style.display = '';
    document.getElementById('rep-orden-label').textContent    = 'N° Orden (editable)';
    const ordenInput = document.getElementById('rep-fi-orden');
    ordenInput.value    = '';
    ordenInput.readOnly = false;
    ordenInput.style.background = '';
    ordenInput.style.color      = '';
    // Fetch suggested nOrden asynchronously
    db.collection('config').doc('repairsMeta').get().then(async snap => {
      const contador = snap.exists ? (snap.data().nextOrderNum || 7100) : 7100;
      const suggested = await _primeroLibre(contador);   // salteando los ya usados
      _ultimoContadorVisto = suggested;
      if (!ordenInput.value) ordenInput.value = suggested;
    }).catch(() => {});

    ['rep-fi-marca','rep-fi-modelo','rep-fi-imei','rep-fi-falla','rep-fi-condicion','rep-fi-codigo',
     'rep-fi-monto','rep-fi-sena','rep-fi-costo','rep-fi-fecha-est',
     'rep-fi-nombre','rep-fi-tlf','rep-fi-dni','rep-fi-obs'].forEach(fid => {
      const el = document.getElementById(fid);
      if (el) el.value = '';
    });
    // El aviso del cliente (por DNI o teléfono) era del ingreso anterior
    document.getElementById('rep-cliente-hint')?.classList.add('hidden');
    document.getElementById('rep-fi-arreglo').value = '';
    document.getElementById('rep-fi-arreglo-custom').style.display = 'none';
    document.getElementById('rep-fi-arreglo-custom').value = '';
    _repArreglos = [];
    _montoTocadoAMano = false;
    _renderArreglos();
    ['acc-cargador','acc-funda','acc-caja','acc-auriculares'].forEach(fid => {
      document.getElementById(fid).checked = false;
    });
    _setGarantiaForm(0);
    resetChecklist();
    loadVerif({});
    _resetSeguimientoForm();
    window._currentPatronDots = null;
    window._currentPatronImg  = null;
    const patronPrevNew = document.getElementById('patron-preview');
    patronPrevNew.innerHTML = '';
    patronPrevNew.style.display = 'none';
    document.getElementById('btn-patron-clear').style.display = 'none';
    // Resetear toggle password
    const passInput = document.getElementById('rep-fi-codigo');
    passInput.type = 'password';
    refreshStaffSelect('');
    // Foto
    window._currentFotoBase64 = null;
    document.getElementById('rep-fi-foto').value = '';
    document.getElementById('rep-fi-foto-img').src = '';
    document.getElementById('rep-fi-foto-preview').classList.add('hidden');
    _repIngresoReset(); // hoy por defecto
  }

  // Nuevo ingreso → paso a paso; edición → formulario clásico completo
  if (id) _repwizOff();
  else _repwizStart();

  document.getElementById('rep-form-modal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function _showPrintPrompt(repairId) {
  const bar = document.getElementById('print-prompt-bar');
  if (!bar) return;
  bar.classList.remove('hidden');
  bar.dataset.repairId = repairId;
  clearTimeout(bar._hideTimer);
  bar._hideTimer = setTimeout(() => bar.classList.add('hidden'), 15000);
}

// Imprimir el comprobante de recepción directo en el tamaño elegido
function printPromptFmt(format) {
  const bar = document.getElementById('print-prompt-bar');
  if (!bar) return;
  const rep = REPAIRS.find(x => x.id === bar.dataset.repairId);
  if (!rep) { toast('No encontré la reparación', 'error'); return; }
  bar.classList.add('hidden');
  window._printRep = rep;
  printRepair(format);
}

function printPromptEtiqueta() {
  const bar = document.getElementById('print-prompt-bar');
  if (!bar) return;
  bar.classList.add('hidden');
  etiquetaReparacion(bar.dataset.repairId);
}

// Mandar la boleta recién ingresada por WhatsApp (como imagen).
function printPromptBoletaWa() {
  const bar = document.getElementById('print-prompt-bar');
  if (!bar) return;
  bar.classList.add('hidden');
  const rep = REPAIRS.find(x => x.id === bar.dataset.repairId) || _ultimoIngreso;
  if (!rep) { toast('No encontré la reparación', 'error'); return; }
  whatsappBoletaReparacion(rep);
}

function printPromptDismiss() {
  const bar = document.getElementById('print-prompt-bar');
  if (bar) bar.classList.add('hidden');
}

// ¿Ya cargaste algo en el ingreso? Si sí, cerrar pregunta antes de tirarlo.
let _repFormTocado = false;
function _repFormMarcarTocado(e) { if (e && e.isTrusted) _repFormTocado = true; }

// La ✕, Cancelar y Escape pasan por acá. Guardar cierra directo con
// closeRepairForm (ya está guardado, no hay nada que perder).
function pedirCerrarRepairForm() {
  if (_repFormTocado && !confirm('¿Salir sin guardar?\n\nSe pierde lo que cargaste en esta reparación.')) return;
  closeRepairForm();
}

// ══════════════════════════════════════════════════════════
//  ➕ VARIOS EQUIPOS DEL MISMO CLIENTE
// ══════════════════════════════════════════════════════════
// Alan (17/12): "cuando reciba 2 o más equipos del mismo cliente al mismo
// tiempo, para no tener que estar cargando todos los datos de vuelta, y que
// lo imprima en boletas diferentes".
// En el último paso, "➕ Guardar y cargar otro equipo de este cliente":
// guarda ESTE equipo igual que siempre (su N° de orden, su boleta, su
// etiqueta, su seña) y, cuando se contesta qué imprimir, abre el formulario
// del siguiente con el cliente ya puesto (nombre, teléfono, DNI, gremio y
// técnico). Arriba se ve de quién es y qué órdenes ya se cargaron.
let _repTanda = null;           // { cli, ordenes: [N°…] }
let _repAbriendoOtro = false;

function _repClienteDelForm() {
  const v = id => (document.getElementById(id) || {}).value?.trim() || '';
  return { nombre: v('rep-fi-nombre'), tlf: v('rep-fi-tlf'), dni: v('rep-fi-dni'),
           gremio: typeof repEsGremio === 'function' ? repEsGremio() : false, tecnico: v('rep-fi-tecnico') };
}

async function repGuardarYOtro() {
  if (editingRepairId) return;
  if (typeof _repwizValidarPaso === 'function' && !_repwizValidarPaso()) return;
  const cli = _repClienteDelForm();
  if (!cli.nombre && !cli.tlf) { toast('Cargá el nombre o el teléfono del cliente: es lo que se repite en el próximo equipo', 'error'); return; }
  const antes = _ultimoIngreso;
  await saveRepair();
  // Si no se guardó (faltaba algo, N° repetido…), queda el formulario como está
  if (!_ultimoIngreso || _ultimoIngreso === antes) return;
  if (!_repTanda) _repTanda = { cli, ordenes: [] };
  _repTanda.cli = cli;
  _repTanda.ordenes.push(_ultimoIngreso.nOrden);
  _repCuandoTermineImprimir(() => repAbrirOtroEquipo());
}

// Espera a que se conteste "¿qué imprimo?" (el menú de abajo), así el
// formulario nuevo no lo tapa. Si no hay nada que contestar, sigue enseguida.
function _repCuandoTermineImprimir(fn) {
  const t0 = Date.now();
  const abierta = () => { const s = document.getElementById('sheet'); return !!s && !s.classList.contains('hidden'); };
  const mirar = () => {
    if (abierta() && Date.now() - t0 < 3 * 60 * 1000) { setTimeout(mirar, 300); return; }
    setTimeout(fn, 350);   // lo que tarda en cerrarse el menú
  };
  setTimeout(mirar, 500);
}

function repAbrirOtroEquipo() {
  const t = _repTanda;
  if (!t) return;
  _repAbriendoOtro = true;
  try { openRepairForm(); } finally { _repAbriendoOtro = false; }
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v || ''; };
  set('rep-fi-nombre', t.cli.nombre); set('rep-fi-tlf', t.cli.tlf); set('rep-fi-dni', t.cli.dni);
  const gre = document.getElementById('rep-fi-gremio');
  if (gre) { gre.checked = !!t.cli.gremio; if (typeof repGremioToggle === 'function') repGremioToggle(); }
  if (t.cli.tecnico && typeof refreshStaffSelect === 'function') refreshStaffSelect(t.cli.tecnico);
  const n = t.ordenes.length + 1;
  document.getElementById('rep-form-title').textContent = `🔧 Equipo ${n} de ${t.cli.nombre || t.cli.tlf}`;
  const b = document.getElementById('rep-otro-banner');
  if (b) {
    b.innerHTML = `<b>👤 Mismo cliente: ${esc(t.cli.nombre || '')}${t.cli.tlf ? ' · ' + esc(t.cli.tlf) : ''}</b>`
      + `<span>${t.ordenes.some(o => o) ? 'Ya cargaste: ' + t.ordenes.filter(o => o).map(o => 'N°' + esc(String(o))).join(', ') + '. ' : ''}Este es el equipo ${n}: cargá marca, modelo y qué tiene.</span>`
      + `<button type="button" onclick="repTandaTerminar()">Listo, no hay más equipos</button>`;
    b.classList.remove('hidden');
  }
}

function repTandaTerminar() {
  const t = _repTanda;
  _repTanda = null;
  closeRepairForm();
  if (t && t.ordenes.length) toast(`✅ ${t.ordenes.length} equipo${t.ordenes.length === 1 ? '' : 's'} de ${t.cli.nombre || t.cli.tlf}${t.ordenes.some(o => o) ? ': ' + t.ordenes.filter(o => o).map(o => 'N°' + o).join(', ') : ''}`, 'success');
}

function closeRepairForm() {
  _repFormTocado = false;
  document.getElementById('rep-form-modal').classList.add('hidden');
  document.body.style.overflow = '';
  editingRepairId = null;
  window._currentFotoBase64 = null;
}

// ── Foto handling ─────────────────────────
window._currentFotoBase64 = null;

function handleFotoSelect(input) {
  const file = input.files && input.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = e => {
    const img = new Image();
    img.onload = () => {
      const MAX = 900;
      let w = img.width, h = img.height;
      if (w > MAX || h > MAX) {
        if (w > h) { h = Math.round(h * MAX / w); w = MAX; }
        else       { w = Math.round(w * MAX / h); h = MAX; }
      }
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      canvas.getContext('2d').drawImage(img, 0, 0, w, h);
      const b64 = canvas.toDataURL('image/jpeg', 0.65);
      window._currentFotoBase64 = b64;
      document.getElementById('rep-fi-foto-img').src = b64;
      document.getElementById('rep-fi-foto-preview').classList.remove('hidden');
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

function removeFoto() {
  window._currentFotoBase64 = null;
  document.getElementById('rep-fi-foto').value = '';
  document.getElementById('rep-fi-foto-img').src = '';
  document.getElementById('rep-fi-foto-preview').classList.add('hidden');
}

function openFotoModal(src) {
  document.getElementById('foto-modal-img').src = src;
  document.getElementById('foto-modal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeFotoModal() {
  document.getElementById('foto-modal').classList.add('hidden');
  document.body.style.overflow = '';
}

// Quita claves cuyo valor es undefined (Firestore las rechaza)
function _stripUndefined(obj) {
  if (Array.isArray(obj)) return obj.map(_stripUndefined);
  if (obj && typeof obj === 'object' && !(obj instanceof Date)) {
    const out = {};
    for (const k of Object.keys(obj)) {
      const v = obj[k];
      if (v === undefined) continue;
      out[k] = _stripUndefined(v);
    }
    return out;
  }
  return obj;
}

// Alan (24/11): "cuando tomo un equipo se me imprime etiqueta y hoja A5 por
// duplicado". Si el guardado se dispara dos veces seguidas (doble toque, el
// Enter del último paso más el botón), cada uno guardaba e imprimía. Ahora
// mientras uno está guardando, el otro no hace nada.
let _repGuardando = false;
async function saveRepair() {
  if (typeof tpFrenar === 'function' && tpFrenar('reparaciones', 'tomar o editar reparaciones')) return;
  if (_repGuardando) { console.warn('saveRepair: ya se estaba guardando, se ignora el segundo toque'); return; }
  _repGuardando = true;
  try { return await _saveRepairAhora(); } finally { _repGuardando = false; }
}
async function _saveRepairAhora() {
  const marca    = (typeof marcaCanon === 'function') ? marcaCanon(document.getElementById('rep-fi-marca').value) : document.getElementById('rep-fi-marca').value.trim();
  const modelo   = document.getElementById('rep-fi-modelo').value.trim();
  // Si quedó texto escrito en "Otro" sin haberle dado Enter, se toma igual:
  // en el mostrador es fácil escribirlo y pasar de largo.
  const pendiente = document.getElementById('rep-fi-arreglo-custom').value.trim();
  if (pendiente) _addArreglo(pendiente);
  const arreglos = _repArreglos.filter(a => a.texto);
  const arreglo  = _arreglosResumen(arreglos);   // resumen para todo el resto de la app
  const imei     = (document.getElementById('rep-fi-imei') || {}).value?.trim() || '';
  // La falla es lo que cuenta el cliente ("se apaga solo"). Es distinta del
  // tipo de arreglo (la categoría) y de la condición visual (los golpes).
  const falla    = (document.getElementById('rep-fi-falla') || {}).value?.trim() || '';
  const condicion= document.getElementById('rep-fi-condicion').value.trim();
  const codigo   = document.getElementById('rep-fi-codigo').value.trim();
  const monto       = parseFloat(document.getElementById('rep-fi-monto').value)       || 0;
  const sena        = parseFloat(document.getElementById('rep-fi-sena').value)        || 0;
  const costo       = parseFloat(document.getElementById('rep-fi-costo').value)       || 0;
  const presupuesto = parseFloat((document.getElementById('rep-fi-presupuesto') || {}).value) || 0;
  const tecnico     = document.getElementById('rep-fi-tecnico').value.trim();
  const fechaEstimada = document.getElementById('rep-fi-fecha-est').value;
  const gremio   = repEsGremio();
  const nombre   = document.getElementById('rep-fi-nombre').value.trim();
  const tlf      = document.getElementById('rep-fi-tlf').value.trim();
  const dni      = document.getElementById('rep-fi-dni').value.trim();
  const obs      = document.getElementById('rep-fi-obs').value.trim();
  const patron    = window._currentPatronDots  || null;
  const patronImg = window._currentPatronImg   || null;
  const foto      = window._currentFotoBase64  || null;

  const accesorios = [];
  if (document.getElementById('acc-cargador').checked)    accesorios.push('cargador');
  if (document.getElementById('acc-funda').checked)       accesorios.push('funda');
  if (document.getElementById('acc-caja').checked)        accesorios.push('caja');
  if (document.getElementById('acc-auriculares').checked) accesorios.push('auriculares');

  const diasGarantia = _readGarantiaForm();
  const checklist    = readChecklist();
  const verif        = readVerif();
  const seguimientoFecha = (document.getElementById('rep-fi-seg-fecha') || {}).value || null;
  const seguimientoNota  = (document.getElementById('rep-fi-seg-nota')  || {}).value?.trim() || null;

  if (!marca)   { toast('Ingresá la marca', 'error'); return; }
  if (!modelo)  { toast('Ingresá el modelo', 'error'); return; }
  if (!arreglos.length) { toast('Agregá al menos una reparación', 'error'); return; }
  // 📥 El cliente ve en su QR cómo ingresó el equipo: si faltan, se avisa
  // (no se traba: hay ingresos apurados o sin cámara a mano)
  if (!editingRepairId && typeof fiFaltanFotos === 'function' && fiFaltanFotos()
      && !confirm('No le sacaste las fotos de cómo ingresa (adelante y atrás).\nEl cliente no las va a ver en su QR. ¿Guardar igual?')) return;
  // Un IMEI mal cargado se arrastra a la boleta, a la garantía y al día que
  // haya que consultarlo en la blacklist
  if (typeof imeiConfirmar === 'function' && !imeiConfirmar(imei, 'IMEI')) return;

  const btn = document.getElementById('rep-form-save');
  btn.disabled = true;
  // Que se vea que está trabajando: con señal mala tarda, y si no se ve nada
  // dan ganas de cerrar
  const btnTexto = btn.innerHTML;
  btn.innerHTML = '⏳ Guardando…';

  try {
    if (editingRepairId) {
      const existing = REPAIRS.find(x => x.id === editingRepairId);
      if (!existing) { closeRepairForm(); return; }
      // ¿Cambió el N° de orden? Se valida como en un ingreso nuevo: que sea un
      // número y que no lo tenga OTRA reparación.
      const ordenNuevo = parseInt(document.getElementById('rep-fi-orden').value) || 0;
      const ordenViejo = Number(existing.nOrden) || 0;
      const cambiaOrden = ordenNuevo > 0 && ordenNuevo !== ordenViejo;
      if (!ordenNuevo) { toast('Ingresá el N° de orden', 'error'); btn.disabled = false; return; }
      if (cambiaOrden) {
        if (await _ordenOcupado(ordenNuevo, editingRepairId)) {
          toast(`⚠️ Ya existe una reparación con el N°${ordenNuevo}`, 'error');
          btn.disabled = false;
          return;
        }
        if (!confirm(`¿Cambiar el N° de orden ${ordenViejo} por ${ordenNuevo}?\n\nLa boleta y la etiqueta impresas siguen diciendo ${ordenViejo}: reimprimilas.`)) {
          btn.disabled = false;
          return;
        }
      }
      const updateData = {
        ...existing,
        marca, modelo, arreglo, arreglos, falla, condicion, codigo, imei, patron, patronImg, monto, sena, costo, presupuesto, tecnico,
        fechaIngreso: _repIngresoISO(),
        fechaEstimada, nombre, tlf, dni, accesorios, observaciones: obs, diasGarantia, checklist, verif,
        seguimientoFecha, seguimientoNota, seguimientoAck: seguimientoFecha ? (existing.seguimientoFecha === seguimientoFecha ? (existing.seguimientoAck || false) : false) : null
      };
      if (foto) updateData.foto = foto;
      if (cambiaOrden) {
        updateData.nOrden = ordenNuevo;
        delete updateData.numeroProvisorio;   // corregido a mano: ya no es provisorio
        // Si el número nuevo pasa al contador, el contador lo sigue (si no, el
        // próximo ingreso saldría con este mismo número).
        _contadorAlMenos(ordenNuevo + 1);
      }
      await db.collection('repairs').doc(editingRepairId).set(_stripUndefined(updateData));
      _repPatchLocal(editingRepairId, _stripUndefined(updateData));
      // 🧠 Los precios pasados quedan como sugerencia para la próxima (ingreso-ayudas.js)
      if (typeof iaMemorizar === 'function') iaMemorizar(updateData);
      // Si al editar se SUBE la seña, la diferencia es plata que entró ahora:
      // a la caja. Si se baja, no se toca la caja (eso se corrige allá).
      const senaAntes = Number(existing.sena) || 0;
      if (sena > senaAntes) {
        _senaAlIngresoACaja({ ...updateData, id: editingRepairId, sena: sena - senaAntes });
      } else if (sena < senaAntes) {
        toast('Bajaste la seña: si ya estaba en la caja, corregí ese movimiento allá', 'info');
      }
      // Cambió el costo de una reparación ya cobrada: el cobro de la caja
      // guardó la ganancia con el costo de antes
      if (existing.cobrado && typeof repActualizarCobro === 'function'
          && repCostoEfectivo(updateData) !== repCostoEfectivo(existing)) {
        repActualizarCobro({ ...updateData, id: editingRepairId }, repCostoEfectivo(updateData), Number(existing.costo) || 0);
      }
      // Seguimiento público (QR): si cambió el modelo, el IMEI o la fecha
      // estimada, el cliente tiene que verlo al escanear.
      if (typeof upsertSeguimientoPublico === 'function') {
        upsertSeguimientoPublico({ ...updateData, id: editingRepairId });
      }
      // 📥 Fotos de ingreso nuevas o cambiadas (en segundo plano)
      if (typeof fiSubirIngreso === 'function') fiSubirIngreso({ ...existing, ...updateData, id: editingRepairId });
      // 📷 Las fotos del equipo que se agregaron (rep-fotos.js)
      if (typeof rfSubirPendientes === 'function') rfSubirPendientes({ ...existing, ...updateData, id: editingRepairId });
      // CRM: mantener ficha del cliente al día
      if (tlf && typeof upsertCliente === 'function') {
        upsertCliente({ tlf, nombre, dni });
      }
      toast(cambiaOrden ? `Reparación actualizada · ahora es la N°${ordenNuevo}` : 'Reparación actualizada', 'success');
      logActivity({
        tipo: 'edicion',
        desc: cambiaOrden
          ? `Cambió el N° de orden ${ordenViejo} → ${ordenNuevo} (${marca} ${modelo})`
          : `Editó ${marca} ${modelo} N°${existing.nOrden}`,
        repairId: editingRepairId,
        tecnico,
        extra: { nOrden: existing.nOrden, marca, modelo, arreglo }
      });
    } else {
      // Usar nOrden ingresado por el usuario (o auto si está vacío)
      const ordenInputVal = parseInt(document.getElementById('rep-fi-orden').value) || 0;

      // Un número tipeado de más (75000 en vez de 7500) arrastraba el contador
      // y todas las órdenes siguientes salían mal. Se pregunta antes.
      const sugerido = _ultimoContadorVisto || 0;
      if (ordenInputVal > 0 && sugerido > 0 && ordenInputVal > sugerido + 100 &&
          !confirm(`El N° ${ordenInputVal} está muy lejos del que sigue (${sugerido}).\n\n` +
                   `Si lo dejás, las próximas órdenes van a seguir desde ${ordenInputVal + 1}.\n\n¿Es correcto?`)) {
        btn.disabled = false;
        return;
      }

      // El ingreso se arma primero (no depende de la base) y queda guardado en
      // el celu ANTES de esperar nada: si la app se cierra mientras se saca el
      // número, al volver a abrirla se termina de guardar (_borradorAviso).
      const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const ahora = _repIngresoISO(); // fecha de ingreso elegida con las flechas (hoy por defecto)
      const newDoc = {
        id, nOrden: null, marca, modelo, arreglo, arreglos, falla, condicion, codigo, imei, patron, patronImg, monto, sena, costo, presupuesto, tecnico,
        fechaEstimada, nombre, tlf, dni, accesorios, observaciones: obs,
        estado: 'reparando',
        // Fase inicial del tablero (mapea a estado 'reparando')
        fase: 'ingresado',
        faseHist: [{ f: 'ingresado', t: ahora }],
        // Token del QR de seguimiento (no se puede deducir del N° de orden)
        tokenSeguimiento: (typeof _segNuevoToken === 'function') ? _segNuevoToken() : null,
        fechaIngreso: ahora,
        estadoHistorial: [{ estado: 'reparando', fecha: ahora }],
        esGarantia: false,
        diasGarantia, checklist, verif,
        seguimientoFecha: seguimientoFecha || null,
        seguimientoNota: seguimientoNota || null,
        seguimientoAck: false,
        // Campo NUEVO: las reparaciones de antes no lo tienen y siguen igual.
        gremio
      };
      if (foto) newDoc.foto = foto;
      // Tag con device para que el cross-device listener no nos notifique a nosotros mismos
      if (typeof getDeviceId === 'function') newDoc._sourceDevice = getDeviceId();
      if (!_borradorGuardar(newDoc, { __orden: ordenInputVal, __senaMetodo: document.getElementById('rep-fi-sena-metodo')?.value || '' })) {
        toast('⚠️ El celu no tiene lugar para guardar una copia: no cierres la app hasta que diga "registrada"', 'error');
      }

      // CRIT-06: verificar que el número manual no esté ya en uso.
      // Si la consulta falla o tarda (sin cupo, sin internet) NO se frena el
      // ingreso: se revisa contra lo que hay en el celu y listo.
      if (ordenInputVal > 0) {
        let repetido = REPAIRS.some(r => Number(r.nOrden) === ordenInputVal);
        if (!repetido) {
          try {
            const dupSnap = await Promise.race([
              db.collection('repairs').where('nOrden', '==', ordenInputVal).limit(1).get(),
              new Promise(res => setTimeout(() => res(null), 5000)),
            ]);
            repetido = !!dupSnap && !dupSnap.empty;
          } catch (e) { console.error('chequeo de N° repetido:', e); }
        }
        if (repetido) {
          _borradorBorrar(id);
          toast(`⚠️ Ya existe una reparación con el N°${ordenInputVal}`, 'error');
          btn.disabled = false;
          return;
        }
      }

      const { nOrden, provisorio } = await _numeroConTope(ordenInputVal);
      newDoc.nOrden = nOrden;
      // Número dado por el celu porque la base no contestó: queda marcado para
      // poder revisarlo cuando vuelva a andar.
      if (provisorio) newDoc.numeroProvisorio = true;
      // 📨 Aviso Telegram: equipo ingresado. Sale cuando la base CONFIRMA que
      // la guardó (antes salía al tocar Guardar, aunque no llegara).
      const tgIngreso = _tgIngresoTexto(newDoc);
      // Sin await: el mostrador no espera a Firebase. Si no se puede subir
      // ahora, queda en cola (la de Firestore y la nuestra) y sube sola.
      _guardarRepairSinBloquear(newDoc, tgIngreso);
      _borradorBorrar(id);   // ya está en la cola de subida
      // La seña es plata que entra HOY: va a la caja como cualquier seña
      // cobrada desde ahí (vinculada a la reparación, así el cobro final
      // descuenta lo ya pagado y si se borra el movimiento se revierte).
      // Antes quedaba anotada solo en la reparación y la caja no cerraba.
      if (sena > 0) _senaAlIngresoACaja(newDoc);
      // 🧠 Los precios pasados quedan como sugerencia para la próxima (ingreso-ayudas.js)
      if (typeof iaMemorizar === 'function') iaMemorizar(newDoc);
      // 📥 Fotos de cómo ingresa: se suben en segundo plano y van al QR del cliente
      if (typeof fiSubirIngreso === 'function') fiSubirIngreso(newDoc);
      // 📷 Las fotos del equipo que se agregaron (rep-fotos.js)
      if (typeof rfSubirPendientes === 'function') rfSubirPendientes(newDoc);
      toast(provisorio
        ? `Reparación N°${nOrden} guardada en el celu — se sube cuando Firebase vuelva (el N° puede cambiar)`
        : 'Reparación N°' + nOrden + ' registrada', 'success');
      logActivity({
        tipo: 'ingreso',
        desc: `Nuevo ingreso: ${marca} ${modelo} N°${nOrden} — ${arreglo}`,
        repairId: id,
        tecnico,
        extra: { nOrden, marca, modelo, arreglo, monto, nombre }
      });
      // (No se abre WhatsApp al ingresar: el aviso llega por Telegram cuando
      // la base confirma; ver _guardarRepairSinBloquear)
      // Aviso a todos los dispositivos del local (llega con la app cerrada)
      if (typeof pushEquipos === 'function') {
        pushEquipos({
          pushKey: 'repairNueva',
          title: `🔧 EQUIPO NUEVO · N°${nOrden}`,
          body: [`${marca} ${modelo}`.trim(), arreglo ? '🔧 ' + arreglo : '',
                 nombre ? '👤 ' + nombre : '', monto > 0 ? '💵 $' + monto.toLocaleString('es-AR') : '']
            .filter(Boolean).join('\n'),
          url: '/index.html',
          tag: 'rep-nueva-' + id,
          // Banner grande debajo del texto (Chrome lo muestra en PC y Android)
          image: '/push-nuevo.png',
          // Queda fijo en pantalla hasta que alguien lo toca: un equipo que
          // entra necesita que alguien lo atienda.
          requireInteraction: true,
        });
      }
      // CRM: crear/actualizar ficha del cliente (no bloqueante)
      if (tlf && typeof upsertCliente === 'function') {
        upsertCliente({ tlf, nombre, dni });
      }
      // Seguimiento público (QR): crear doc no sensible
      if (typeof upsertSeguimientoPublico === 'function') {
        upsertSeguimientoPublico(newDoc);
      }
      closeRepairForm();
      // La hoja de recepción y la etiqueta salen solas. Con newDoc y no con
      // REPAIRS: el onSnapshot todavía no lo trajo. La barra queda para
      // reimprimir si algo salió mal.
      _showPrintPrompt(id);
      _ultimoIngreso = newDoc;   // para mandarla por WhatsApp antes de que llegue el snapshot
      // De gremio sale solo la etiqueta; del mostrador, la hoja y la etiqueta.
      // Si este aparato no imprime (un celular), queda anotado para la compu.
      const impr = gremio
        ? (typeof imprimirEtiquetaIngreso === 'function' ? imprimirEtiquetaIngreso(newDoc) : null)
        : (typeof imprimirIngresoReparacion === 'function' ? imprimirIngresoReparacion(newDoc) : null);
      Promise.resolve(impr).then(pend => _anotarPendiente(id, pend));
      return;
    }
    closeRepairForm();
  } catch (e) {
    console.error('saveRepair:', e);
    // Mensaje útil con causa específica si es posible
    let msg = 'Error al guardar';
    if (e?.code === 'permission-denied') msg = 'Sin permisos para guardar (revisá tu login)';
    else if (e?.code === 'unavailable')   msg = 'Sin conexión a Firestore';
    else if (e?.code === 'resource-exhausted') msg = '⚠️ Cupo diario de Firebase agotado (se renueva a las 4 AM). El ingreso queda guardado en el celu y sube solo.';
    else if (e?.code === 'invalid-argument') msg = 'Datos inválidos: ' + (e.message || '');
    else if (e?.message) msg = 'Error: ' + e.message;
    toast(msg, 'error');
  } finally {
    btn.disabled = false;
    btn.innerHTML = btnTexto;
  }
}

// Movimiento de caja por la seña que se cobró al tomar el equipo. Sin await,
// como el ingreso: si no hay internet queda en la cola de Firestore.
function _senaAlIngresoACaja(rep, metodoGuardado) {
  const metodo = metodoGuardado || document.getElementById('rep-fi-sena-metodo')?.value || 'Efectivo';
  const sena = Number(rep.sena) || 0;
  if (!(sena > 0)) return null;
  const mov = {
    tipo: 'ingreso',
    categoria: 'Seña',
    descripcion: `Seña reparación N°${rep.nOrden} — ${[rep.marca, rep.modelo].filter(Boolean).join(' ')}${rep.nombre ? ' · ' + rep.nombre : ''}`,
    monto: sena,
    metodoPago: metodo,
    fecha: (typeof todayAR === 'function') ? todayAR() : new Date().toISOString().slice(0, 10),
    createdAt: new Date().toISOString(),
    repairId: rep.id,
    repairNOrden: rep.nOrden || null,
    repairMode: 'sena',
    esSena: true,
    senaAlIngreso: true,
    _sourceDevice: (typeof getDeviceId === 'function') ? getDeviceId() : null,
    ...(typeof tpFirma === 'function' ? tpFirma() : {}),
  };
  try {
    const vend = localStorage.getItem('cajaVendedor');
    if (vend) mov.vendedor = vend;
  } catch {}
  if (typeof tarjetaAplicar === 'function') tarjetaAplicar(mov);   // 💳 lo que se queda Getnet
  const p = db.collection('caja_movimientos').add(mov);
  p.then(() => toast(`💵 Seña de $${sena.toLocaleString('es-AR')} anotada en la caja`, 'success'))
   .catch(e => {
     console.error('seña a caja:', e);
     toast('⚠️ La seña NO se pudo anotar en la caja: cargala a mano', 'error');
   });
  return p;
}

// ── Detalle ───────────────────────────────
function openRepairDetail(id) {
  const r = REPAIRS.find(x => x.id === id);
  if (!r) return;
  window._printRep = r;

  document.getElementById('rep-det-marca').textContent  =
    (r.marca || '') + (r.nOrden ? ' · N°' + r.nOrden : '');
  document.getElementById('rep-det-modelo').textContent = r.modelo || '';

  // Foto
  const fotoWrap = document.getElementById('rep-det-foto-wrap');
  const fotoImg  = document.getElementById('rep-det-foto-img');
  if (fotoWrap && fotoImg) {
    if (r.foto && typeof rfFotosHtml !== 'function') {
      fotoImg.src = r.foto;
      fotoWrap.classList.remove('hidden');
    } else {
      fotoWrap.classList.add('hidden');
      fotoImg.src = '';
    }
  }

  const accsMap = { cargador:'🔌 Cargador', funda:'🛡️ Funda', caja:'📦 Caja', auriculares:'🎧 Auriculares' };
  const accs = (r.accesorios || []).map(a => accsMap[a] || a).join(', ');
  const saldo = (r.monto && r.sena) ? r.monto - r.sena : null;
  const fechaIng = r.fechaIngreso ? fmtDateTime(r.fechaIngreso) : '—';

  // ── Tablero de fases (tp-fases.js). Si no cargó, caen los botones de siempre ──
  const _tpOk = typeof tpFaseDe === 'function';
  const faseInfo = _tpOk ? tpFaseInfo(r) : null;
  const waTxt = _tpOk ? tpWaTexto(r) : null;
  const faseBloque = _tpOk ? `
    <div class="det-row det-row--full tp-bloque">
      <span class="det-label">Fase</span>
      <div class="tp-fase-head">
        ${tpChipHtml(r)}
        <span class="tp-dias ${tpVencido(r) ? 'rojo' : ''}">${tpTxtTiempo(tpDesde(r))} en esta fase${tpDemorado(r) ? ' ⚠️ demorado' : (tpVencido(r) ? ' ⚠️ sin retirar' : '')}</span>
        ${_esNoVa(r.estado) ? `<span class="tp-dias">${r.devuelto ? '· devuelto' : '· para devolver'}</span>` : ''}
      </div>
      ${tpStepsHtml(r)}
      <div class="tp-acciones">${tpAccionesHtml(r)}</div>
    </div>
    ${waTxt ? `<div class="det-row det-row--full tp-bloque">
      <span class="det-label">Aviso al cliente</span>
      <div class="tp-wa-prev">${esc(waTxt)}</div>
      <div class="tp-acciones">
        ${r.tlf ? `<button class="tp-btn pri" onclick="tpWaEnviar('${id}')">🟢 Abrir WhatsApp</button>` : '<span class="tp-nota">Sin teléfono cargado.</span>'}
        <button class="tp-btn" onclick="tpWaCopiar('${id}', this)">Copiar</button>
        ${r.tlf ? `<button class="tp-btn" onclick="tpWaElegir('${id}')">💬 Otro mensaje</button>` : ''}
        <button class="tp-btn" onclick="tpWaEditar('${id}')">✏️ Editar texto</button>
      </div>
    </div>` : ''}
    <div class="det-row det-row--full tp-bloque">
      <span class="det-label">Diagnóstico técnico</span>
      <textarea class="fi fi-area tp-campo-inline" rows="2" placeholder="Qué encontraste al revisarlo (no se muestra al cliente en el QR)"
        onchange="tpGuardarCampo('${id}','diagnostico',this.value)">${esc(r.diagnostico || '')}</textarea>
    </div>
    ${faseInfo.tono === 'bad' ? `<div class="det-row det-row--full tp-bloque">
      <span class="det-label">Motivo del cierre</span>
      <textarea class="fi fi-area tp-campo-inline" rows="2" placeholder="Por qué no se reparó / por qué lo rechazó"
        onchange="tpGuardarCampo('${id}','motivo',this.value)">${esc(r.motivo || '')}</textarea>
    </div>` : ''}
  ` : `
    <div class="det-row">
      <span class="det-label">Estado</span>
      <div class="rep-status-btns">
        ${REPAIR_STATE_BUTTONS.map(k => {
          const v = REPAIR_STATES[k];
          const activo = k === r.estado || (k === 'no va' && _esNoVa(r.estado));
          let lbl = v.label;
          if (k === 'no va' && _esNoVa(r.estado)) lbl = r.devuelto ? 'No va · devuelto' : 'No va · devolver';
          return `<button class="status-btn ${v.cls}${activo ? ' status-btn--active' : ''}"
            onclick="changeRepairStatus('${id}','${k}')">${lbl}</button>`;
        }).join('')}
      </div>
    </div>`;

  document.getElementById('rep-det-body').innerHTML = `
    ${faseBloque}
    ${typeof lqFotosHtml === 'function' ? lqFotosHtml(r) : ''}
    ${typeof rfFotosHtml === 'function' ? rfFotosHtml(r) : ''}
    ${r.falla ? `<div class="det-row det-row--full">
      <span class="det-label">Falla declarada</span>
      <span class="det-val">${esc(r.falla)}</span>
    </div>` : ''}
    ${_arreglosDetHtml(r)}
    ${r.condicion ? `<div class="det-row det-row--full">
      <span class="det-label">Condición visual</span>
      <span class="det-val">${esc(r.condicion)}</span>
    </div>` : ''}
    ${r.codigo ? `<div class="det-row">
      <span class="det-label">Cód. seguridad</span>
      <div class="pass-inline">
        <span class="pass-dots" id="det-pass-hidden">••••••</span>
        <span class="pass-val" id="det-pass-shown" style="display:none">${esc(r.codigo)}</span>
        <button class="pass-toggle-sm" onclick="toggleDetPass()">👁️</button>
      </div>
    </div>` : ''}
    ${r.patronImg ? `<div class="det-row det-row--full">
      <span class="det-label">Patrón de desbloqueo</span>
      <div class="det-patron">${r.patronImg}</div>
    </div>` : ''}
    ${accs ? `<div class="det-row det-row--full">
      <span class="det-label">Accesorios</span>
      <span class="det-val">${accs}</span>
    </div>` : ''}
    ${r.nombre ? `<div class="det-row">
      <span class="det-label">Cliente</span>
      <span class="det-val">${esc(r.nombre)}</span>
    </div>` : ''}
    ${r.tlf ? `<div class="det-row">
      <span class="det-label">Teléfono</span>
      <span class="det-val">${esc(r.tlf)}</span>
    </div>` : ''}
    ${r.dni ? `<div class="det-row">
      <span class="det-label">DNI</span>
      <span class="det-val">${esc(r.dni)}</span>
    </div>` : ''}
    ${r.monto ? `<div class="det-row">
      <span class="det-label">Monto</span>
      <span class="det-val det-price">$ ${r.monto.toLocaleString('es-AR')}</span>
    </div>` : ''}
    ${r.sena ? `<div class="det-row">
      <span class="det-label">Seña</span>
      <span class="det-val" style="color:var(--grn2);font-weight:700">$ ${r.sena.toLocaleString('es-AR')}</span>
    </div>` : ''}
    ${r.cobrado ? `<div class="det-row">
      <span class="det-label">Cobro</span>
      <span class="det-val" style="color:var(--grn2);font-weight:700">✅ Cobrado${r.metodoCobro ? ' · ' + esc(r.metodoCobro) : ''}</span>
    </div>` : ''}
    ${saldo !== null && !r.cobrado ? `<div class="det-row">
      <span class="det-label">Saldo</span>
      <span class="det-val" style="color:${saldo < 0 ? 'var(--grn2)' : 'var(--warn)'};font-weight:700">$ ${saldo.toLocaleString('es-AR')}${saldo < 0 ? ' <em style="font-weight:normal;font-size:.85em">(crédito)</em>' : ''}</span>
    </div>` : ''} <!-- MED-15 -->
    ${r.costo ? `<div class="det-row">
      <span class="det-label">Costo repuesto</span>
      <span class="det-val">$ ${r.costo.toLocaleString('es-AR')}</span>
    </div>` : ''}
    ${(r.monto && r.costo) ? `<div class="det-row">
      <span class="det-label">Ganancia</span>
      <span class="det-val" style="color:var(--grn2);font-weight:700">$ ${(r.monto - r.costo).toLocaleString('es-AR')}</span>
    </div>` : ''}
    ${r.presupuesto ? `<div class="det-row">
      <span class="det-label">Presupuesto</span>
      <span class="det-val">$ ${r.presupuesto.toLocaleString('es-AR')}${r.monto ? ` → <strong style="color:${r.monto > r.presupuesto ? '#ef4444' : '#10b981'}">$ ${r.monto.toLocaleString('es-AR')}</strong>` : ''}</span>
    </div>` : ''}
    ${r.tecnico ? `<div class="det-row">
      <span class="det-label">Tomado por</span>
      <span class="det-val">👤 ${esc(r.tecnico)}</span>
    </div>` : ''}
    ${r.listoPor && (r.estado === 'listo' || r.estado === 'entregado') ? `<div class="det-row">
      <span class="det-label">Lo puso listo</span>
      <span class="det-val">✅ ${esc(r.listoPor)}</span>
    </div>` : ''}
    ${r.fechaEstimada ? `<div class="det-row">
      <span class="det-label">Entrega est.</span>
      <span class="det-val">${fmtDate(r.fechaEstimada)}</span>
    </div>` : ''}
    <div class="det-row">
      <span class="det-label">Ingresó</span>
      <span class="det-val">${fechaIng}</span>
    </div>
    ${r.fechaEntrega ? `<div class="det-row">
      <span class="det-label">Entregado</span>
      <span class="det-val">${fmtDateTime(r.fechaEntrega)}</span>
    </div>` : ''}
    ${r.observaciones ? `<div class="det-row det-row--full">
      <span class="det-label">Observaciones</span>
      <span class="det-val">${esc(r.observaciones)}</span>
    </div>` : ''}
    ${r.esGarantia && r.ordenOriginal ? `<div class="det-row">
      <span class="det-label">Garantía de</span>
      <span class="det-val" style="color:var(--acc);font-weight:700">N°${r.ordenOriginal}</span>
    </div>` : ''}
    ${r.tieneGarantia ? `<div class="det-row">
      <span class="det-label">Reingreso</span>
      <span class="det-val" style="color:var(--warn)">⚠️ Tiene garantía</span>
    </div>` : ''}
    ${r.imei ? `<div class="det-row">
      <span class="det-label">IMEI</span>
      <span class="det-val">${esc(r.imei)}</span>
    </div>` : ''}
    ${_tpOk ? `<div class="det-row det-row--full tp-bloque">
      <span class="det-label">Historial</span>
      ${tpHistorialHtml(r)}
    </div>` : ''}
    ${!_tpOk && Array.isArray(r.estadoHistorial) && r.estadoHistorial.length > 0 ? `
    <div class="det-row det-row--full">
      <span class="det-label">Historial de estados</span>
      <ul class="state-timeline">
        ${[...r.estadoHistorial]
          .sort((a, b) => (a.fecha || '').localeCompare(b.fecha || ''))
          .map(h => {
            const hs   = REPAIR_STATES[h.estado] || { label: h.estado || '?' };
            const hFec = h.fecha
              ? new Date(h.fecha).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day:'2-digit', month:'short', hour:'2-digit', minute:'2-digit' })
              : '—';
            return `<li class="state-tl-item">
              <span class="state-tl-dot state-tl-dot--${h.estado}"></span>
              <span class="state-tl-label">${hs.label}</span>
              <span class="state-tl-date">${hFec}</span>
            </li>`;
          }).join('')}
      </ul>
    </div>` : ''}
  `;

  const hasHistory = (r.tlf || r.dni);

  // ── Grupo 1: Comunicación (WhatsApp / Presupuesto / IA / Copiar teléfono) ──
  const commBtns = [];
  // 💬 Abre los mensajes precargados (tp-fases.js → tpWaElegir)
  if (r.tlf) commBtns.push(`<button class="rep-act rep-act--wa" onclick="${typeof tpWaElegir === 'function' ? 'tpWaElegir' : 'repairWhatsApp'}('${id}')"><span class="rep-act__ico">🟢</span><span class="rep-act__lbl">WhatsApp</span></button>`);
  if (r.tlf && r.presupuesto) commBtns.push(`<button class="rep-act rep-act--presup" onclick="sendPresupuestoWA('${id}')"><span class="rep-act__ico">💬</span><span class="rep-act__lbl">Presupuesto</span></button>`);
  commBtns.push(`<button class="rep-act rep-act--ai" onclick="aiRepairWaMessage('${id}')"><span class="rep-act__ico">✨</span><span class="rep-act__lbl">Mensaje IA</span></button>`);
  if (r.tlf) commBtns.push(`<button class="rep-act rep-act--neu" onclick="copyPhone('${esc(r.tlf)}')"><span class="rep-act__ico">📋</span><span class="rep-act__lbl">Copiar tel.</span></button>`);
  // ⭐ Pedirle la reseña en Google cuando ya está listo o lo retiró (resenas.js)
  if (r.tlf && (r.estado === 'listo' || r.estado === 'entregado') && typeof resPedirWhatsApp === 'function') {
    commBtns.push(`<button class="rep-act rep-act--neu" onclick="resPedirWhatsApp('${esc(r.tlf)}', '${esc(String(r.nombre || '').replace(/'/g, ''))}')"><span class="rep-act__ico">⭐</span><span class="rep-act__lbl">Pedir reseña</span></button>`);
  }

  // ── Grupo 2: Gestión (Editar / Ticket / Garantía / Historial) ──
  const mgmtBtns = [];
  mgmtBtns.push(`<button class="rep-act rep-act--neu" onclick="closeRepairDetail();openRepairForm('${id}')"><span class="rep-act__ico">✏️</span><span class="rep-act__lbl">Editar</span></button>`);
  mgmtBtns.push(`<button class="rep-act rep-act--neu" onclick="openTicket('${id}')"><span class="rep-act__ico">🧾</span><span class="rep-act__lbl">Ticket</span></button>`);
  if (!r.esGarantia) mgmtBtns.push(`<button class="rep-act rep-act--neu" onclick="openGarantiaModal('${id}')"><span class="rep-act__ico">🔄</span><span class="rep-act__lbl">Garantía</span></button>`);
  if (r.tlf && typeof openClienteFicha === 'function') {
    mgmtBtns.push(`<button class="rep-act rep-act--neu" onclick="closeRepairDetail();openClienteFicha('${esc(r.tlf)}')"><span class="rep-act__ico">👤</span><span class="rep-act__lbl">Ficha cliente</span></button>`);
  } else if (hasHistory) {
    mgmtBtns.push(`<button class="rep-act rep-act--neu" onclick="openCustomerHistory('${id}')"><span class="rep-act__ico">👤</span><span class="rep-act__lbl">Historial</span></button>`);
  }

  document.getElementById('rep-det-actions').innerHTML = `
    ${commBtns.length ? `
      <div class="rep-act-section">
        <div class="rep-act-section__label">Comunicación</div>
        <div class="rep-act-grid">${commBtns.join('')}</div>
      </div>
    ` : ''}
    <div class="rep-act-section">
      <div class="rep-act-section__label">Gestión</div>
      <div class="rep-act-grid">${mgmtBtns.join('')}</div>
    </div>
    <div class="rep-act-danger-row">
      <button class="rep-act rep-act--danger" onclick="deleteRepair('${id}')"><span class="rep-act__ico">🗑️</span><span class="rep-act__lbl">Eliminar</span></button>
    </div>
  `;

  document.getElementById('rep-detail-modal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeRepairDetail() {
  document.getElementById('rep-detail-modal').classList.add('hidden');
  document.body.style.overflow = '';
}

function toggleDetPass() {
  const hidden = document.getElementById('det-pass-hidden');
  const shown  = document.getElementById('det-pass-shown');
  if (!hidden || !shown) return;
  const isHidden = hidden.style.display !== 'none';
  hidden.style.display = isHidden ? 'none' : '';
  shown.style.display  = isHidden ? ''     : 'none';
}

function togglePassField(inputId, btn) {
  const input = document.getElementById(inputId);
  if (!input) return;
  if (input.type === 'password') {
    input.type = 'text';
    if (btn) btn.textContent = '🙈';
  } else {
    input.type = 'password';
    if (btn) btn.textContent = '👁️';
  }
}

// ── Log de actividad ──────────────────────
async function logActivity({ tipo, desc, repairId, tecnico, extra = {} }) {
  try {
    await db.collection('actividad').add({
      tipo,
      desc,
      repairId: repairId || null,
      tecnico:  tecnico  || null,
      extra,
      fecha: new Date().toISOString()
    });
  } catch (e) { /* silencioso */ }
}

// Abre el WhatsApp de "entregado" (gracias + garantía) un rato después de
// escribir el estado. Se le pasa una copia ya en entregado: el snapshot de
// Firestore puede tardar y si no el mensaje saldría con el texto de la fase
// anterior.
function _tpAvisarTrasEntrega(id) {
  setTimeout(() => {
    const r = (typeof REPAIRS !== 'undefined' ? REPAIRS : []).find(x => x.id === id);
    if (r && typeof tpWaAbrir === 'function') {
      tpWaAbrir({ ...r, estado: 'entregado', fase: 'entregado' });
    }
  }, 700);
}

// ── Cambio de estado ──────────────────────
// faseExtra: {fase, faseHist} cuando el cambio viene del tablero de fases
// (tp-fases.js). Se escribe junto con el estado para que no queden desfasados
// si el usuario cancela alguno de los diálogos del camino.
async function changeRepairStatus(id, newStatus, faseExtra = {}, opts = {}) {
  const r = REPAIRS.find(x => x.id === id);
  if (!r) return;

  // ── "No va" → por qué, y si el equipo ya se devolvió ──
  if (newStatus === 'no va' || newStatus === 'cancelado') {
    // Si viene del tablero de fases, la categoría ya está: la fase misma
    // distingue "no tiene arreglo" de "rechazó el presupuesto", y el tablero
    // además ya pidió el motivo en texto libre. Preguntar de nuevo sería
    // preguntar dos veces por lo mismo.
    const desdeTablero = _motivoDesdeFase(faseExtra.fase);
    if (desdeTablero) {
      await _doChangeRepairStatus(id, 'no va', r, {
        ...faseExtra,
        motivoCierre: desdeTablero,
        ...(faseExtra.devuelto ? {} : { devuelto: false }),
      }, opts);
      return;
    }
    const res = await openNoVaModal(r);
    if (!res) return;   // canceló: la orden queda como estaba
    await _doChangeRepairStatus(id, 'no va', r, {
      ...faseExtra,
      motivoCierre: res.motivoCierre,
      ...(res.devuelto ? { devuelto: true, fechaEntrega: new Date().toISOString() } : { devuelto: false }),
    }, opts);
    return;
  }

  if (r.estado === newStatus && !faseExtra.fase) return;

  // ── "Listo" → preguntar si el cliente ya se lo llevó ──
  if (newStatus === 'listo') {
    const res = (typeof tpEntregaModal === 'function')
      ? await tpEntregaModal(r, { contexto: 'estado' })
      : { entregado: false, avisar: false };
    if (!res) return;   // volvió atrás: la orden queda como estaba
    if (res.entregado) {
      // Si venía del tablero, la fase también pasa a "entregado"
      const fx = faseExtra.fase
        ? { fase: 'entregado', faseHist: [...(faseExtra.faseHist || []).slice(0, -1), { f: 'entregado', t: new Date().toISOString() }] }
        : {};
      if (res.avisar) _tpAvisarTrasEntrega(id);
      return changeRepairStatus(id, 'entregado', fx, opts);
    }
  }

  // ── Al pasar a "entregado", recordar cargar el costo si falta ──
  // No es obligatorio: el modal trae "Entregar sin cargar el costo".
  if (newStatus === 'entregado' && _faltaCargarCosto(r)) {
    const ok = await openCostoRequeridoModal(r);
    if (!ok) return; // canceló la entrega
    // Refrescar referencia local
    const r2 = REPAIRS.find(x => x.id === id);
    if (r2) Object.assign(r, r2);
    // Eligió "Entregar sin cargar el costo": se pregunta por Telegram
    _tgPreguntarCosto(r);
  }

  // Al marcar como "listo", preguntar qué repuesto se usó
  if (newStatus === 'listo') {
    openRepUsoModal(async (repuestoId, costoManual) => {
      await _doChangeRepairStatus(id, newStatus, r, faseExtra, opts);
      // Quedó lista sin repuesto ni costo: se le pregunta al dueño por Telegram
      if (!repuestoId && !(costoManual > 0)) _tgPreguntarCosto(r);
      // Costo escrito a mano (repuesto que no está cargado, o comprado para
      // esta reparación): queda como costo de la reparación. Si además se
      // eligió un repuesto, el stock se descuenta igual y manda este número.
      if (costoManual > 0) {
        const upd = { costo: costoManual, costoRepuesto: costoManual };
        db.collection('repairs').doc(id).update(upd)
          .then(() => { if (typeof _repPatchLocal === 'function') _repPatchLocal(id, upd); if (!repuestoId) toast('💰 Costo anotado: $' + costoManual.toLocaleString('es-AR'), 'success'); })
          .catch(() => toast('No se pudo guardar el costo', 'error'));
      }
      if (repuestoId && typeof REPUESTOS !== 'undefined') {
        const rep = REPUESTOS.find(x => x.id === repuestoId);
        if (rep) {
          const nueva = Math.max(0, (rep.cantidad || 0) - 1);
          // Snapshot del costo al momento de uso (USD × dólar, fallback a precioCompra legacy)
          const dolar    = (typeof dolarBlue === 'number' && dolarBlue > 0) ? dolarBlue
                         : (typeof getCurrentDolar === 'function' ? (getCurrentDolar() || 0) : 0);
          const costoUSD = Number(rep.precioCostoUSD) || 0;
          const costoARS = costoUSD > 0 && dolar > 0
            ? Math.round(costoUSD * dolar)
            : (Number(rep.precioCompra) || 0);
          const repairUpdate = {
            costoRepuesto: costoManual > 0 ? costoManual : costoARS,
            repuestoId: rep.id,
            repuestoNombre: rep.nombre || '',
            costoRepuestoUSD: costoUSD,
            dolarSnapshot: dolar
          };
          Promise.all([
            db.collection('repuestos').doc(repuestoId).update({ cantidad: nueva }),
            db.collection('repairs').doc(id).update(repairUpdate)
          ])
            .then(() => {
              if (typeof movStock === 'function') movStock({ tipo: 'repuesto', id: repuestoId, doc: rep, cant: nueva - (rep.cantidad || 0),
                antes: rep.cantidad || 0, despues: nueva, motivo: 'reparacion', repairId: id, detalle: 'reparación #' + (r.nOrden || '') });
              toast(`🔩 −1 ${rep.nombre}`, 'success');
            })
            .catch(() => toast('Error al descontar repuesto', 'error'));
        }
      }
    }, r);
    return;
  }

  await _doChangeRepairStatus(id, newStatus, r, faseExtra, opts);
}

// 📨 Aviso Telegram de cambios de estado relevantes (listo / entregado / no va)
function _tgEstadoRepair(newStatus, r, update = {}) {
  if (typeof tgNotify !== 'function' || !r) return;
  const eq = `#${r.nOrden || '?'} — ${esc(r.marca || '')} ${esc(r.modelo || '')}`;
  if (newStatus === 'listo') {
    tgNotify(`✅ <b>Listo para retirar</b> ${eq}${r.listoPor ? ' · 👤 ' + esc(r.listoPor) : ''} · 🕐 ${tgHora()}`);
  } else if (newStatus === 'entregado') {
    tgNotify(`📦 <b>Entregado</b> ${eq}${r.monto > 0 ? ' · ' + tgMonto(r.monto) : ''} · 🕐 ${tgHora()}`);
  } else if (newStatus === 'no va' || newStatus === 'cancelado') {
    tgNotify(`↩️ <b>No va</b> ${eq} (${update.devuelto ? 'devuelto al cliente' : 'PARA DEVOLVER'}) · 🕐 ${tgHora()}`);
  }
}

async function _doChangeRepairStatus(id, newStatus, r, extra = {}, opts = {}) {
  const ahora = new Date().toISOString();
  const update = { estado: newStatus, ...extra };
  if (newStatus === 'entregado') update.fechaEntrega = ahora;
  // Reabrir un equipo entregado (o devuelto) le saca la fecha de entrega.
  // Si no, la ficha seguía diciendo "Entregado: 12/09" de algo que volvió al
  // banco, y la estadística de días en taller medía hasta esa fecha vieja.
  const saleDeCerrado = (r.estado === 'entregado' || _esNoVa(r.estado))
                        && newStatus !== 'entregado' && !_esNoVa(newStatus);
  if (saleDeCerrado && r.fechaEntrega) update.fechaEntrega = null;
  const prevHistory = Array.isArray(r.estadoHistorial) ? r.estadoHistorial : [];
  update.estadoHistorial = [...prevHistory, { estado: newStatus, fecha: ahora }];
  // Si el cambio NO vino del tablero de fases, la fase se acomoda sola al
  // nuevo estado para que no quede mostrando una fase que ya no corresponde.
  // "No va" tiene dos fases: si el motivo es que rechazó el presupuesto, la
  // fase es "rechazado", no "sin reparación". Antes siempre caía en "sin
  // reparación" y el aviso al cliente le decía que su equipo "no tiene
  // arreglo viable" a alguien que solo no quiso pagar el precio.
  if (!update.fase && typeof _tpSyncFase === 'function') {
    const destino = (newStatus === 'no va' && update.motivoCierre === 'presupuesto') ? 'rechazado' : undefined;
    Object.assign(update, _tpSyncFase(r, newStatus, ahora, destino));
  }

  try {
    await db.collection('repairs').doc(id).update(update);
    _repPatchLocal(id, update);
    // Seguimiento público (QR): reflejar el nuevo estado
    if (typeof upsertSeguimientoPublico === 'function') {
      upsertSeguimientoPublico({ ...r, ...update });
    }
    toast('Estado: ' + (REPAIR_STATES[newStatus]?.label || newStatus), 'success');
    // Aviso a los demás dispositivos
    if (typeof pushCambioEquipo === 'function') pushCambioEquipo(r, update.fase, newStatus);
    _tgEstadoRepair(newStatus, r, update);

    const estadoLabel = REPAIR_STATES[newStatus]?.label || newStatus;
    logActivity({
      tipo: 'estado',
      desc: `${r.marca} ${r.modelo} N°${r.nOrden} → ${estadoLabel}`,
      repairId: id,
      tecnico: (newStatus === 'listo' && r.listoPor) || r.tecnico || null,
      extra: { estadoAnterior: r.estado, estadoNuevo: newStatus, nOrden: r.nOrden }
    });

    // Desde la card de la lista no se abre la ficha: estabas en la lista.
    if (!opts.desdeCard) {
      closeRepairDetail();
      if (newStatus !== 'entregado') setTimeout(() => openRepairDetail(id), 120);
    }
    // Entregado sin cobrar → cobro. Si ya estaba cobrado (desde la caja) no se
    // vuelve a ofrecer: antes se abría igual y era un toque para cobrar dos veces.
    if (newStatus === 'entregado' && r.monto > 0 && !r.cobrado) {
      setTimeout(() => openCobroModal(REPAIRS.find(x => x.id === id) || r), 400);
    }
    if (newStatus === 'entregado' && typeof triggerWaNotify === 'function') {
      triggerWaNotify('entregado', r);
    }
    // ⭐ Se lo acaba de llevar: es el momento de pedir la reseña (resenas.js)
    if (newStatus === 'entregado' && typeof resOfrecer === 'function') resOfrecer({ ...r, ...update, id });
    // ── Aviso automático al cliente cuando pasa a "Listo" ──
    if (newStatus === 'listo' && r.tlf) {
      // BUG-FIX: mutar la copia local ANTES de llamar a repairWhatsApp para que
      // use el template 'repair_listo' (el snapshot de Firestore puede tardar).
      const localR = REPAIRS.find(x => x.id === id);
      if (localR) localR.estado = 'listo';
      setTimeout(() => _ofrecerAvisoListo(id, { ...r, estado: 'listo' }), 600);
    }
  } catch (e) {
    console.error(e);
    toast('Error al actualizar estado', 'error');
  }
}

// Pregunta si avisar al cliente por WhatsApp que su equipo está listo.
// Si el usuario marca "no preguntar más", recordamos la preferencia.
// Sin elegir nada, al pasar a Listo se abre WhatsApp con el mensaje ya
// escrito: solo hay que tocar Enviar (antes salía primero un cartel para
// confirmar). Quien eligió "preguntar" en Configuración lo sigue teniendo.
const WA_LISTO_DEF = 'auto';
function _ofrecerAvisoListo(id, r) {
  const pref = localStorage.getItem('waListoPref') || WA_LISTO_DEF;
  if (pref === 'never') return;
  if (pref === 'auto') {
    // Refrescar la copia local con el estado actualizado para que sendWA use el template correcto
    const r2 = REPAIRS.find(x => x.id === id) || r;
    if (typeof repairWhatsApp === 'function') repairWhatsApp(id);
    if (r2 && typeof toast === 'function') toast('🟢 WhatsApp listo para ' + (r2.nombre || r2.tlf) + ' — tocá Enviar', 'success');
    return;
  }
  // pref === 'ask' → cartel propio, con el mensaje a la vista
  openAvisoWaModal(id);
}

// ══════════════════════════════════════════
//  "¿LE AVISO AL CLIENTE?" — cartel propio
//  ─────────────────────────────────────────
//  Antes era un confirm() del navegador que solo decía el nombre y el modelo.
//  Dos problemas: no se veía QUÉ se le iba a mandar (y el texto se edita, así
//  que puede decir cualquier cosa), y el "no preguntar más" que menciona el
//  código no se podía activar desde ningún lado.
// ══════════════════════════════════════════
let _avisoWaId = null;

function openAvisoWaModal(id) {
  const modal = document.getElementById('avisowa-modal');
  const r = REPAIRS.find(x => x.id === id);
  if (!r) return;
  // Sin el cartel (o sin teléfono) no se traba nada: se abre WhatsApp derecho.
  if (!modal) { if (r.tlf) repairWhatsApp(id); return; }
  if (!r.tlf) { toast('No hay teléfono registrado', 'error'); return; }

  _avisoWaId = id;
  document.getElementById('avisowa-info').innerHTML =
    `<b>${esc(r.nombre || 'Sin nombre')}</b><span class="tpent-cli">N°${esc(String(r.nOrden || '?'))} · ${esc(r.marca || '')} ${esc(r.modelo || '')} · ${esc(r.tlf)}</span>`;
  // La previa muestra el mensaje REAL, con el *negrita* como lo ve el cliente
  const _e = (typeof esc === 'function') ? esc : (s => String(s == null ? '' : s));
  document.getElementById('avisowa-prev').innerHTML = _e(_repairWaMsg(r))
    .replace(/\*([^*\n]+)\*/g, '<b>$1</b>')
    .replace(/_([^_\n]+)_/g, '<i>$1</i>')
    .replace(/\n/g, '<br>');
  const chk = document.getElementById('avisowa-nomas'); if (chk) chk.checked = false;

  document.getElementById('avisowa-overlay')?.classList.remove('hidden');
  modal.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeAvisoWaModal() {
  // Si tildó "no preguntarme más", queda guardado aunque cierre con la ✕
  if (document.getElementById('avisowa-nomas')?.checked) setWaListoPref('never', true);
  document.getElementById('avisowa-overlay')?.classList.add('hidden');
  document.getElementById('avisowa-modal')?.classList.add('hidden');
  document.body.style.overflow = '';
  _avisoWaId = null;
}

function avisoWaEnviar() {
  const id = _avisoWaId;
  closeAvisoWaModal();
  if (id && typeof repairWhatsApp === 'function') repairWhatsApp(id);
}

function avisoWaCopiar(btn) {
  const r = REPAIRS.find(x => x.id === _avisoWaId);
  if (!r) return;
  navigator.clipboard.writeText(_repairWaMsg(r)).then(() => {
    if (btn) { const t = btn.textContent; btn.textContent = '✓ Copiado'; setTimeout(() => btn.textContent = t, 1500); }
  }).catch(() => toast('No se pudo copiar', 'error'));
}

// Preferencia de qué hacer al marcar una reparación como Listo.
// `silencioso` = no mostrar el toast (cuando se guarda de paso al cerrar).
function setWaListoPref(pref, silencioso) {
  if (!['ask', 'auto', 'never'].includes(pref)) return;
  localStorage.setItem('waListoPref', pref);
  const sel = document.getElementById('wa-listo-pref');
  if (sel && sel.value !== pref) sel.value = pref;
  if (!silencioso) {
    toast(`Al marcar Listo: ${pref === 'auto' ? 'se manda solo' : pref === 'never' ? 'no avisar' : 'preguntar'}`, 'success');
  }
}

// Deja el selector de Configuración mostrando lo que hay guardado.
function _syncWaListoPref() {
  const sel = document.getElementById('wa-listo-pref');
  if (sel) sel.value = localStorage.getItem('waListoPref') || WA_LISTO_DEF;
}

// ── Registrar cobro en caja ─────────────────────────────
let _cobroRepair = null;

// Lo que falta cobrar de una reparación: el total menos la seña que ya
// entró a la caja.
function _saldoACobrar(r) {
  return Math.max(0, (Number(r?.monto) || 0) - (Number(r?.sena) || 0));
}

// Entró sin precio: el cartel de cobro lo pide (y queda en la orden). Antes
// cobraba $0: la marcaba cobrada sin entrar nada a la caja.
function _cobroSinPrecio(r) { return !!r && !(Number(r.monto) > 0); }
function _cobroPrecioEscrito() {
  return Math.max(0, Math.round(parseFloat(document.getElementById('cobro-precio')?.value) || 0));
}
// Lo que se cobra ahora de la reparación: el saldo, o (sin precio) lo
// escrito menos la seña
function _cobroSaldo(r) {
  return _cobroSinPrecio(r) ? Math.max(0, _cobroPrecioEscrito() - (Number(r.sena) || 0)) : _saldoACobrar(r);
}

function openCobroModal(r) {
  if (typeof tarjetaCargar === 'function') tarjetaCargar();   // 💳 comisión de Getnet al día (1 lectura por sesión)
  // Siempre la versión más nueva: la seña o el cobro pueden haber entrado
  // desde la caja (otro dispositivo) después de dibujar la card.
  r = REPAIRS.find(x => x.id === r?.id) || r;
  if (!r) return;
  if (r.cobrado) { toast('Esta reparación ya está cobrada', 'success'); return; }
  _cobroRepair = r;
  const monto = Number(r.monto) || 0;
  const sena  = Number(r.sena)  || 0;
  // El número grande es lo que se cobra AHORA. Antes decía el total aunque
  // hubiera seña, y se registraba el total: la seña entraba dos veces a la caja.
  document.getElementById('cobro-monto-label').textContent = '$ ' + _saldoACobrar(r).toLocaleString('es-AR');
  document.getElementById('cobro-desc-label').textContent  = `N°${r.nOrden || '?'} — ${r.marca} ${r.modelo}`;
  const precioBox = document.getElementById('cobro-precio-box');
  if (precioBox) {
    precioBox.style.display = _cobroSinPrecio(r) ? '' : 'none';
    const inp = document.getElementById('cobro-precio');
    if (inp) inp.value = '';
    if (_cobroSinPrecio(r)) setTimeout(() => inp?.focus(), 150);
  }
  // Mostrar seña si existe
  const senaEl = document.getElementById('cobro-sena-info');
  if (senaEl) {
    if (sena > 0 && _cobroSinPrecio(r)) {
      senaEl.innerHTML = `Seña ya cobrada: <b>$${sena.toLocaleString('es-AR')}</b> &nbsp;·&nbsp; se cobra el precio menos la seña`;
      senaEl.style.display = '';
    } else if (sena > 0) {
      const saldo = monto - sena;
      senaEl.innerHTML = `Total $${monto.toLocaleString('es-AR')} &nbsp;·&nbsp; Seña ya cobrada: <b>$${sena.toLocaleString('es-AR')}</b> &nbsp;·&nbsp; Se cobra el saldo: <b>$${Math.max(0, saldo).toLocaleString('es-AR')}</b>`;
      senaEl.style.display = '';
    } else {
      senaEl.style.display = 'none';
    }
  }
  // Reset método de pago a Efectivo
  document.querySelectorAll('.cobro-metodo-btn').forEach(b => b.classList.remove('cobro-m-active'));
  document.querySelector('.cobro-metodo-btn[data-m="Efectivo"]')?.classList.add('cobro-m-active'); // HIGH-09: null guard
  // Artículos que se lleva junto con el equipo (venta-articulos.js). Los
  // accesorios se piden acá, al abrir el cobro: esta pantalla no los tenía.
  if (typeof vaMontar === 'function') vaMontar('cobro-articulos', _cobroPintarTotal);

  // Abrir overlay (el modal está adentro del overlay ahora)
  document.getElementById('cobro-overlay').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

// Lo que se cobra ahora = el saldo de la reparación + lo que se lleve. El
// número grande del cartel tiene que decir lo que el cliente va a pagar.
function _cobroTotal() {
  const saldo = _cobroRepair ? _cobroSaldo(_cobroRepair) : 0;
  return saldo + ((typeof vaTotal === 'function') ? vaTotal() : 0);
}

function _cobroPintarTotal() {
  const el = document.getElementById('cobro-monto-label');
  if (el) el.textContent = '$ ' + _cobroTotal().toLocaleString('es-AR');
}

function closeCobroModal() {
  document.getElementById('cobro-overlay').classList.add('hidden');
  document.body.style.overflow = '';
  _cobroRepair = null;
  if (typeof vaDesmontar === 'function') vaDesmontar();   // que no quede nada para el próximo
}

function selectCobroMetodo(metodo) {
  document.querySelectorAll('.cobro-metodo-btn').forEach(b => b.classList.toggle('cobro-m-active', b.dataset.m === metodo));
}

// Igual que en la caja: el botón se toca dos veces y antes entraban dos
// cobros. Acá zafaba de casualidad (al cerrar el cartel se borra
// `_cobroRepair`, y la segunda pasada salía por eso), pero dependía del
// orden de dos líneas. La bandera lo dice en voz alta.
let _cobrando = false;

async function confirmarCobro() {
  if (!_cobroRepair || _cobrando) return;
  _cobrando = true;
  const _btnCobro = document.querySelector('.cobro-btn-confirm');
  if (_btnCobro) _btnCobro.disabled = true;
  try {
    await _confirmarCobroInterno();
  } finally {
    _cobrando = false;
    if (_btnCobro) _btnCobro.disabled = false;
  }
}

async function _confirmarCobroInterno() {
  if (!_cobroRepair) return;
  const metodo = document.querySelector('.cobro-metodo-btn.cobro-m-active')?.dataset.m || 'Efectivo';
  // Se relee al confirmar: si mientras el cartel estaba abierto se cobró
  // desde la caja, no se registra de nuevo.
  const r = REPAIRS.find(x => x.id === _cobroRepair.id) || _cobroRepair;
  // Los artículos se leen ANTES de cerrar: cerrar vacía el bloque.
  const arts     = (typeof vaItems === 'function') ? vaItems() : [];
  const artTotal = (typeof vaTotal === 'function') ? vaTotal() : 0;
  const artCosto = (typeof vaCostoTotal === 'function') ? vaCostoTotal() : 0;
  const artStock = (typeof vaStockUpdates === 'function') ? vaStockUpdates() : [];
  if (arts.length && typeof vaSinPrecio === 'function' && vaSinPrecio()) {
    toast('Hay un artículo sin precio', 'error'); return;
  }
  // Sin precio en la orden: el de la casilla (se lee antes de cerrar). En 0
  // solo si de verdad no se cobra (garantía, sin cargo).
  const sinPrecio = _cobroSinPrecio(r);
  const precioNuevo = sinPrecio ? _cobroPrecioEscrito() : 0;
  if (sinPrecio && !(precioNuevo > 0) && !r.cobrado
      && !confirm('Esta orden no tiene precio.\n\n¿Se entrega SIN COBRAR (garantía, sin cargo)?\n\nSi se cobra, tocá Cancelar y escribí cuánto.')) {
    document.getElementById('cobro-precio')?.focus();
    return;
  }
  closeCobroModal();
  if (r.cobrado) { toast('Ya estaba cobrada: no se registró de nuevo', 'error'); return; }
  try {
    const batch  = db.batch();
    const hoy    = _todayAR();         // ← zona horaria Argentina
    const ahora  = new Date().toISOString();
    // Se cobra el SALDO: la seña ya entró a la caja cuando se cobró. Si además
    // se lleva algo, entra todo junto en el mismo movimiento.
    const repAmt = sinPrecio ? Math.max(0, precioNuevo - (Number(r.sena) || 0)) : _saldoACobrar(r);
    const monto  = repAmt + artTotal;
    // El costo escrito a mano o, si no hay, el del repuesto que se descontó
    const costo  = (typeof repCostoEfectivo === 'function') ? repCostoEfectivo(r) : (Number(r.costo) || 0);

    // ── Ingreso: cobro al cliente ──────────────────────────
    // Con la seña cubriendo todo no hay nada que ingresar: solo se marca cobrada.
    if (monto > 0) {
      const ingRef = db.collection('caja_movimientos').doc();
      const desc = `N°${r.nOrden} ${r.marca} ${r.modelo} — ${r.arreglo || ''}`.trim();
      const datos = {
        tipo: 'ingreso',
        categoria: 'Reparación',
        descripcion: arts.length ? `${desc} + ${arts.map(a => a.nombre).join(', ')}` : desc,
        monto,
        metodoPago: metodo,
        fecha: hoy,
        createdAt: ahora,
        repairId: r.id,
        ...(typeof tpFirma === 'function' ? tpFirma() : {}),   // quién lo cobró
      };
      // Borrar este movimiento tiene que destrabar la orden: la plata dejó
      // de existir, no puede seguir figurando cobrada. Sin esta marca, el
      // borrado de la caja no lo hacía (ver deleteMov en caja.js).
      datos.esCobro = true;
      // ── La ganancia de la reparación ──────────────────────
      // El costo del repuesto se cuenta CUANDO SE USA, y la reparación es
      // acá. Antes salía como un egreso en efectivo aparte, y eso rompía dos
      // cosas: el cierre de caja esperaba menos efectivo del que había (de la
      // caja no salió un peso ese día, el repuesto se pagó al comprarlo), y
      // el tablero mostraba la reparación como pérdida — una de $40.000 con
      // $10.000 de repuesto figuraba -$10.000 en vez de +$30.000.
      //
      // La ganancia es la de la ORDEN ENTERA, no la del saldo: la seña ya
      // entró a la caja en su momento, con su propio movimiento y sin
      // ganancia. Por eso acá puede quedar una ganancia mayor que el monto.
      // (Si la seña cubrió todo no se crea movimiento y esa ganancia no entra
      // al tablero; el informe de finanzas la cuenta igual, sale de la orden.)
      const precioRep = repAmt + (Number(r.sena) || 0);
      datos.costoARSTotal = costo + artCosto;
      datos.gananciaARS   = (precioRep - costo) + (artTotal - artCosto);
      // Con qué costo se cobró: si después se carga o cambia, se corrige la
      // diferencia (repActualizarCobro en utils.js)
      datos.costoReparacionARS = costo;
      if (costo <= 0) datos.sinCosto = true;   // para poder listar las que faltan
      // Venta mixta: los mismos campos que usa la caja, para que los informes
      // y el resumen de Telegram la lean igual que cualquier otra.
      if (arts.length) {
        datos.items            = arts;
        datos.montoReparacion  = repAmt;
        datos.montoProductos   = artTotal;
      }
      if (typeof tarjetaAplicar === 'function') tarjetaAplicar(datos);   // 💳 lo que se queda Getnet
      batch.set(ingRef, datos);
    }

    // ── Marcar reparación como cobrada ────────────────────
    // Si entró sin precio, el que se puso al cobrar queda en la orden: las
    // estadísticas (recaudado, ganancia) salen de ahí.
    const repRef = db.collection('repairs').doc(r.id);
    const repUpd = { cobrado: true, metodoCobro: metodo, fechaCobro: ahora };
    if (sinPrecio && precioNuevo > 0) { repUpd.monto = precioNuevo; repUpd.montoDesdeCobro = true; }
    batch.update(repRef, repUpd);

    await batch.commit();
    _repPatchLocal(r.id, repUpd);

    // El stock se descuenta después del commit, igual que en la caja: si
    // fallara, el cobro ya quedó registrado y eso es lo que no se puede perder.
    let bajaron = 0;
    for (const su of artStock) {
      try {
        if (typeof movStock === 'function') movStock({ tipo: 'accesorio', id: su.id, nombre: su.nombre, cant: -su.qty, motivo: 'venta', repairId: r.id, detalle: (su.regalo ? '🎁 sin cargo · ' : '') + 'con el cobro de la reparación #' + (r.nOrden || '') });
        await db.collection('productos').doc(su.id)
          .update({ stock: firebase.firestore.FieldValue.increment(-su.qty) });
        bajaron += su.qty;
      } catch (e) {
        console.error('stock del artículo:', e);
        toast('Cobro registrado, pero falló el descuento de stock de un artículo', 'error');
      }
    }
    toast('💰 Cobro registrado en caja' + (bajaron ? ` · stock −${bajaron} u.` : ''), 'success');
  } catch(e) {
    console.error('confirmarCobro:', e);
    toast('Error al registrar en caja', 'error');
  }
}

// ── WhatsApp ──────────────────────────────
// Texto del WhatsApp rápido de la card (los tres mensajes de siempre).
// Está separado para que el cartel de "¿le aviso?" muestre EXACTAMENTE lo que
// se va a mandar: si el texto se armara en dos lugares, la vista previa y el
// mensaje real podrían terminar diciendo cosas distintas.
function _repairWaMsg(r) {
  const nombre = r.nombre ? r.nombre.split(' ')[0] : '';
  const equipo = `${r.marca || ''} ${r.modelo || ''}`.trim();
  const tpls = (typeof WA_TEMPLATES !== 'undefined' && WA_TEMPLATES) || {};
  let tpl;
  if (r.estado === 'listo') {
    tpl = tpls.repair_listo     || 'Hola {nombre}! 👋\nTu *{equipo}* (orden N°{nOrden}) ya está *listo para retirar* ✅\nAcordate de traer el comprobante. ¡Te esperamos!';
  } else if (r.estado === 'reparando') {
    tpl = tpls.repair_reparando || 'Hola {nombre}! 👋\nTe escribo por tu *{equipo}* (orden N°{nOrden}). Lo tenemos en el banco de trabajo 🔧\nApenas esté listo te aviso por acá.';
  } else {
    tpl = tpls.repair_default   || 'Hola {nombre}! 👋\nTe escribo de parte del taller por tu *{equipo}* (orden N°{nOrden}).';
  }
  return tpl
    .replace(/{nombre}/g, nombre)
    .replace(/{equipo}/g, equipo)
    .replace(/{nOrden}/g, r.nOrden || '—')
    .replace(/{marca}/g, r.marca || '')
    .replace(/{modelo}/g, r.modelo || '');
}

function repairWhatsApp(id) {
  const r = REPAIRS.find(x => x.id === id);
  if (!r || !r.tlf) { toast('No hay teléfono registrado', 'error'); return; }
  logActivity({
    tipo: 'whatsapp',
    desc: `WhatsApp enviado a ${r.nombre || r.tlf} — ${r.marca} ${r.modelo} N°${r.nOrden}`,
    repairId: id,
    tecnico: r.tecnico || null,
    extra: { nOrden: r.nOrden, tlf: r.tlf, estado: r.estado }
  });

  let phone = String(r.tlf).replace(/\D/g, '');
  if (phone.length === 10)                      phone = '549' + phone;
  else if (phone.length === 11 && phone.startsWith('0')) phone = '549' + phone.slice(1); // LOW-08: always add mobile 9
  else if (!phone.startsWith('54'))             phone = '549' + phone;

  waAbrir('https://wa.me/' + phone + '?text=' + encodeURIComponent(_repairWaMsg(r)));
}

// ══════════════════════════════════════════
//  GARANTÍAS ACTIVAS
// ══════════════════════════════════════════
function _normWaPhone(tlf) {
  let phone = String(tlf || '').replace(/\D/g, '');
  if (!phone) return '';
  if (phone.length === 10)                              phone = '549' + phone;
  else if (phone.length === 11 && phone.startsWith('0')) phone = '549' + phone.slice(1);
  else if (!phone.startsWith('54'))                     phone = '549' + phone;
  return phone;
}

// Reparaciones entregadas cuya garantía sigue vigente
function _garantiasActivas() {
  const hoy = Date.now();
  const out = [];
  REPAIRS.forEach(r => {
    if (r.estado !== 'entregado') return;
    const dias = Number(r.diasGarantia) || 0;
    if (dias <= 0) return;
    const base = r.fechaEntrega || r.fechaIngreso;
    if (!base) return;
    const venc = new Date(base).getTime() + dias * 86400000;
    if (venc < hoy) return; // ya vencida
    out.push({ ...r, _venc: venc });
  });
  out.sort((a, b) => a._venc - b._venc); // las más próximas a vencer primero
  return out;
}

function openGarantiasModal() {
  const lista = _garantiasActivas();
  const body = document.getElementById('garantias-body');
  const cnt  = document.getElementById('garantias-count');
  if (cnt) cnt.textContent = lista.length ? `${lista.length} activa${lista.length !== 1 ? 's' : ''}` : '';
  if (body) {
    if (!lista.length) {
      body.innerHTML = '<div class="rep-tab-empty" style="padding:24px"><span class="rep-empty-ico">🛡️</span><p>No hay garantías activas</p><p class="empty-sub">Aparecen las reparaciones entregadas con garantía vigente.</p></div>';
    } else {
      body.innerHTML = lista.map(r => {
        const diasRest = Math.ceil((r._venc - Date.now()) / 86400000);
        const vencStr = new Date(r._venc).toLocaleDateString('es-AR', { day: '2-digit', month: 'short', year: 'numeric' });
        const urgente = diasRest <= 7;
        const equipo = [r.marca, r.modelo].filter(Boolean).join(' ');
        return `
          <div class="gar-row">
            <div class="gar-info">
              <span class="gar-equipo">📱 ${esc(equipo)}${r.nombre ? ' · ' + esc(r.nombre) : ''}</span>
              <span class="gar-venc${urgente ? ' gar-venc--urgente' : ''}">🛡️ Vence ${vencStr} · ${diasRest} día${diasRest !== 1 ? 's' : ''}</span>
            </div>
            ${r.tlf ? `<button class="gar-wa" onclick="_garantiaWA('${r.id}')" title="Avisar por WhatsApp">🟢</button>` : '<span class="gar-notel">sin tel</span>'}
          </div>`;
      }).join('');
    }
  }
  document.getElementById('garantias-overlay')?.classList.remove('hidden');
  document.getElementById('garantias-modal')?.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeGarantiasModal() {
  document.getElementById('garantias-overlay')?.classList.add('hidden');
  document.getElementById('garantias-modal')?.classList.add('hidden');
  document.body.style.overflow = '';
}

function _garantiaWA(id) {
  const r = REPAIRS.find(x => x.id === id);
  if (!r || !r.tlf) { toast('No hay teléfono registrado', 'error'); return; }
  const phone = _normWaPhone(r.tlf);
  const nombre = r.nombre ? r.nombre.split(' ')[0] : '';
  const dias = Number(r.diasGarantia) || 0;
  const base = r.fechaEntrega || r.fechaIngreso;
  const venc = new Date(new Date(base).getTime() + dias * 86400000);
  const vencStr = venc.toLocaleDateString('es-AR', { day: '2-digit', month: 'long', year: 'numeric' });
  const equipo = [r.marca, r.modelo].filter(Boolean).join(' ');
  const msg = `Hola ${nombre}! 👋\nTe recordamos que tu *${equipo}* tiene garantía hasta el *${vencStr}* 🛡️\nCualquier inconveniente escribinos!`;
  waAbrir('https://wa.me/' + phone + '?text=' + encodeURIComponent(msg));
}

// ── WhatsApp Presupuesto ──────────────────
function sendPresupuestoWA(id) {
  const r = REPAIRS.find(x => x.id === id);
  if (!r || !r.tlf) { toast('No hay teléfono registrado', 'error'); return; }
  if (!r.presupuesto) { toast('No hay presupuesto cargado', 'error'); return; }

  let phone = String(r.tlf).replace(/\D/g, '');
  if (phone.length === 10)                             phone = '549' + phone;
  else if (phone.length === 11 && phone.startsWith('0')) phone = '549' + phone.slice(1); // LOW-08
  else if (!phone.startsWith('54'))                    phone = '549' + phone;

  const nombre = r.nombre ? r.nombre.split(' ')[0] : 'cliente';
  const equipo = `${r.marca} ${r.modelo}`;
  const monto  = Number(r.presupuesto).toLocaleString('es-AR');
  const arreglo = r.arreglo || '';

  const tpls = (typeof WA_TEMPLATES !== 'undefined' && WA_TEMPLATES) || {};
  const tpl = tpls.repair_presupuesto ||
    'Hola {nombre}! 👋\nTe paso el presupuesto para tu *{equipo}* (Orden N°{nOrden}):\n\n🔧 Trabajo: {arreglo}\n💰 Presupuesto: *${monto}*\n\n¿Querés que lo hagamos? Cualquier consulta, avisá. 😊';

  const msg = tpl
    .replace(/{nombre}/g, nombre)
    .replace(/{equipo}/g,  equipo)
    .replace(/{nOrden}/g,  r.nOrden || '—')
    .replace(/{arreglo}/g, arreglo)
    .replace(/{monto}/g,   monto);

  logActivity({
    tipo: 'whatsapp',
    desc: `Presupuesto WA a ${r.nombre || r.tlf} — N°${r.nOrden} $${monto}`,
    repairId: id,
    extra: { nOrden: r.nOrden, presupuesto: r.presupuesto }
  });
  waAbrir('https://wa.me/' + phone + '?text=' + encodeURIComponent(msg));
}

// ══════════════════════════════════════════
//  WHATSAPP — resumen de pendientes
// ══════════════════════════════════════════

// Helper: lista actualizada de pendientes (reparando + listos)
// CORRIGE: filtrar PRIMERO por estado, después ordenar por fecha (oldest first = más urgente).
// Ignora pendientes muy viejos (más de 6 meses) — probablemente abandonados.
function _getPendientesData() {
  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - 6);
  const cutoffTs = cutoff.getTime();

  const reparando = REPAIRS.filter(r =>
    r.estado === 'reparando' &&
    r.fechaIngreso &&
    new Date(r.fechaIngreso).getTime() >= cutoffTs
  ).sort((a, b) => (a.fechaIngreso || '').localeCompare(b.fechaIngreso || ''));

  const listos = REPAIRS.filter(r =>
    r.estado === 'listo' &&
    r.fechaIngreso &&
    new Date(r.fechaIngreso).getTime() >= cutoffTs
  ).sort((a, b) => {
    // Para listos: priorizar los que más tiempo llevan listos (fechaListo más vieja)
    const aListo = a.estadoHistorial?.find(h => h.estado === 'listo')?.fecha || a.fechaIngreso;
    const bListo = b.estadoHistorial?.find(h => h.estado === 'listo')?.fecha || b.fechaIngreso;
    return (aListo || '').localeCompare(bListo || '');
  });

  return { reparando, listos };
}

function sendPendingWA() {
  const { reparando, listos } = _getPendientesData();

  if (reparando.length === 0 && listos.length === 0) {
    toast('No hay equipos pendientes', 'info');
    return;
  }

  // Usar bottom sheet (consistente con el resto de la app)
  if (typeof openSheet === 'function') {
    const items = [];
    if (reparando.length > 0) items.push({
      icon: '🔧',
      label: 'En reparación',
      sub: `${reparando.length} equipo${reparando.length !== 1 ? 's' : ''}`,
      onClick: () => buildAndSendPendingWA('reparando')
    });
    if (listos.length > 0) items.push({
      icon: '✅',
      label: 'Listos para retirar',
      sub: `${listos.length} equipo${listos.length !== 1 ? 's' : ''} — avisar al cliente`,
      onClick: () => buildAndSendPendingWA('listo')
    });
    if (reparando.length > 0 && listos.length > 0) {
      items.push({ divider: true });
      items.push({
        icon: '📋',
        label: 'Todos los pendientes',
        sub: `${reparando.length + listos.length} equipos en total`,
        onClick: () => buildAndSendPendingWA('ambos')
      });
    }
    openSheet('Enviar pendientes por WhatsApp', items);
    return;
  }

  // Fallback: popup flotante (legacy, por si no hay openSheet)
  closePendingMenu();
  const menu = document.createElement('div');
  menu.id = 'pending-wa-menu';
  menu.className = 'pending-wa-menu';
  menu.innerHTML = `
    <div class="pending-wa-title">Enviar por WhatsApp</div>
    ${reparando.length > 0 ? `<button class="pending-wa-opt" onclick="buildAndSendPendingWA('reparando');closePendingMenu()">🔧 En reparación <span class="pending-wa-cnt">${reparando.length}</span></button>` : ''}
    ${listos.length > 0 ? `<button class="pending-wa-opt" onclick="buildAndSendPendingWA('listo');closePendingMenu()">✅ Listos para retirar <span class="pending-wa-cnt">${listos.length}</span></button>` : ''}
    ${reparando.length > 0 && listos.length > 0 ? `<button class="pending-wa-opt" onclick="buildAndSendPendingWA('ambos');closePendingMenu()">📋 Todos los pendientes <span class="pending-wa-cnt">${reparando.length + listos.length}</span></button>` : ''}
  `;
  document.body.appendChild(menu);
  setTimeout(() => menu.classList.add('pending-wa-menu--show'), 10);
  setTimeout(() => document.addEventListener('click', closePendingMenu, { once: true }), 50);
}

function closePendingMenu() {
  const m = document.getElementById('pending-wa-menu');
  if (m) m.remove();
}

function buildAndSendPendingWA(tipo) {
  const { reparando, listos } = _getPendientesData();

  const fmtLine = r => {
    const dias = r.fechaIngreso
      ? Math.floor((Date.now() - new Date(r.fechaIngreso).getTime()) / 86400000)
      : 0;
    const diasStr = dias === 0 ? 'hoy' : dias === 1 ? '1 día' : dias + ' días';
    const urgent = dias > 7 ? '🚨 ' : dias > 3 ? '⚠️ ' : '';

    const partes = [`N°${r.nOrden || '?'}`, `${r.marca || ''} ${r.modelo || ''}`.trim()];
    if (r.arreglo) partes.push(r.arreglo);
    if (r.nombre) partes.push(r.nombre);
    return `${urgent}• ${partes.join(' | ')}\n   ⏱ ${diasStr}`;
  };

  // Para "listos": calcular días desde que está listo, no desde el ingreso
  const fmtLineListo = r => {
    const fListo = r.estadoHistorial?.find(h => h.estado === 'listo')?.fecha || r.fechaIngreso;
    const dias = fListo
      ? Math.floor((Date.now() - new Date(fListo).getTime()) / 86400000)
      : 0;
    const diasStr = dias === 0 ? 'hoy' : dias === 1 ? '1 día' : dias + ' días';
    const urgent = dias > 7 ? '🚨 ' : dias > 3 ? '⚠️ ' : '';

    const partes = [`N°${r.nOrden || '?'}`, `${r.marca || ''} ${r.modelo || ''}`.trim()];
    if (r.arreglo) partes.push(r.arreglo);
    if (r.nombre) partes.push(r.nombre);
    return `${urgent}• ${partes.join(' | ')}\n   ✅ listo hace ${diasStr}`;
  };

  let msg = '';
  const fecha = new Date().toLocaleDateString('es-AR');
  const businessName = window._DAKI_NAME || 'TechPoint';

  if (tipo === 'reparando') {
    msg = `🔧 *EN REPARACIÓN (${reparando.length})* — ${businessName}\n_${fecha}_\n\n`;
    msg += reparando.map(fmtLine).join('\n\n');
    msg += `\n\n_Ordenado por antigüedad — primero los más viejos_`;
  } else if (tipo === 'listo') {
    msg = `✅ *LISTOS PARA RETIRAR (${listos.length})* — ${businessName}\n_${fecha}_\n\n`;
    msg += listos.map(fmtLineListo).join('\n\n');
  } else {
    msg = `📋 *EQUIPOS PENDIENTES* — ${businessName}\n_${fecha}_`;
    if (reparando.length > 0) {
      msg += `\n\n🔧 *En reparación (${reparando.length})*\n\n`;
      msg += reparando.map(fmtLine).join('\n\n');
    }
    if (listos.length > 0) {
      msg += `\n\n\n✅ *Listos para retirar (${listos.length})*\n\n`;
      msg += listos.map(fmtLineListo).join('\n\n');
    }
    msg += `\n\n_Total: ${reparando.length + listos.length} equipos pendientes_`;
  }

  waAbrir('https://wa.me/?text=' + encodeURIComponent(msg));
}

// ── Eliminar ──────────────────────────────
async function deleteRepair(id) {
  if (typeof tpFrenar === 'function' && tpFrenar('borrar', 'borrar reparaciones')) return;
  const r = REPAIRS.find(x => x.id === id);
  if (!r) return;
  if (!confirm(`¿Eliminar N°${r.nOrden} — ${r.nombre || (r.marca + ' ' + r.modelo)}?`)) return;
  try {
    await db.collection('repairs').doc(id).delete();
    _repPatchLocal(id, null);
    closeRepairDetail();
    toast('Reparación eliminada', 'info');
  } catch (e) {
    toast('Error al eliminar', 'error');
  }
}

// ── Garantía ──────────────────────────────
function openGarantiaModal(originalId) {
  const r = REPAIRS.find(x => x.id === originalId);
  if (!r) return;
  pendingGarantiaRef = originalId;

  document.getElementById('garantia-ref-info').innerHTML = `
    <div class="garantia-ref-card">
      <span class="garantia-ref-title">Reparación original</span>
      <span class="garantia-ref-desc">N°${r.nOrden} · ${esc(r.marca)} ${esc(r.modelo)} — ${esc(r.arreglo || '')}</span>
    </div>`;

  document.getElementById('gar-fi-codigo').value  = r.codigo || '';
  document.getElementById('gar-fi-arreglo').value = '';
  document.getElementById('gar-fi-obs').value     = '';
  document.getElementById('gar-fi-codigo').type   = 'password';

  document.getElementById('garantia-modal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeGarantiaModal() {
  document.getElementById('garantia-modal').classList.add('hidden');
  document.body.style.overflow = '';
  pendingGarantiaRef = null;
}

async function saveGarantia() {
  const originalId = pendingGarantiaRef;
  if (!originalId) return;

  const arreglo = document.getElementById('gar-fi-arreglo').value.trim();
  const codigo  = document.getElementById('gar-fi-codigo').value.trim();
  const obs     = document.getElementById('gar-fi-obs').value.trim();

  if (!arreglo) { toast('Describí el problema', 'error'); return; }

  const original = REPAIRS.find(x => x.id === originalId);
  if (!original) return;

  const btn = document.getElementById('garantia-save');
  btn.disabled = true;

  try {
    // Garantía usa el mismo N° de orden que la original
    const nOrden = original.nOrden;

    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const ahoraGar = new Date().toISOString();
    const docGarantia = {
      id, nOrden,
      marca: original.marca, modelo: original.modelo,
      arreglo, codigo, observaciones: obs,
      nombre: original.nombre, tlf: original.tlf, dni: original.dni,
      imei: original.imei || '',
      accesorios: original.accesorios || [],
      condicion: '',
      monto: 0, sena: 0,
      estado: 'reparando',
      // El reingreso por garantía entra al tablero como cualquier equipo
      fase: 'ingresado',
      faseHist: [{ f: 'ingresado', t: ahoraGar }],
      estadoHistorial: [{ estado: 'reparando', fecha: ahoraGar }],
      tokenSeguimiento: (typeof _segNuevoToken === 'function') ? _segNuevoToken() : null,
      fechaIngreso: ahoraGar,
      esGarantia: true,
      ordenOriginal: original.nOrden,
      ordenOriginalId: originalId
    };
    await db.collection('repairs').doc(id).set(_stripUndefined(docGarantia));
    if (typeof upsertSeguimientoPublico === 'function') upsertSeguimientoPublico(docGarantia);

    await db.collection('repairs').doc(originalId).update({ tieneGarantia: true });
    _repPatchLocal(originalId, { tieneGarantia: true });

    closeGarantiaModal();
    closeRepairDetail();
    toast('Garantía N°' + nOrden + ' registrada', 'success');
  } catch (e) {
    console.error(e);
    toast('Error al registrar garantía', 'error');
  } finally {
    btn.disabled = false;
  }
}

// ── Modal de actividad ────────────────────
let _actividadData = [];

async function openActividadModal() {
  document.getElementById('actividad-modal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  document.getElementById('actividad-feed').innerHTML = '<div class="act-empty">Cargando...</div>';

  // Poblar filtro de técnicos
  const tecSel = document.getElementById('act-filter-tec');
  const tecOpts = ['<option value="">Todos los técnicos</option>'];
  STAFF.forEach(s => { tecOpts.push(`<option value="${s}">${s}</option>`); });
  tecSel.innerHTML = tecOpts.join('');

  try {
    const snap = await db.collection('actividad')
      .orderBy('fecha', 'desc')
      .limit(200)
      .get();
    _actividadData = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    renderActividad();
  } catch (e) {
    document.getElementById('actividad-feed').innerHTML =
      '<div class="act-empty">Error al cargar actividad</div>';
  }
}

function closeActividadModal() {
  document.getElementById('actividad-modal').classList.add('hidden');
  document.body.style.overflow = '';
}

function renderActividad() {
  const tipoFil = document.getElementById('act-filter-tipo').value;
  const tecFil  = document.getElementById('act-filter-tec').value;

  const ICOS = {
    ingreso:  '📥', estado: '🔄', edicion: '✏️',
    whatsapp: '💬', venta:  '💰'
  };

  let items = _actividadData;
  if (tipoFil) items = items.filter(a => a.tipo === tipoFil);
  if (tecFil)  items = items.filter(a => a.tecnico === tecFil);

  if (!items.length) {
    document.getElementById('actividad-feed').innerHTML =
      '<div class="act-empty">Sin actividad para este filtro</div>';
    return;
  }

  document.getElementById('actividad-feed').innerHTML = items.map(a => {
    const ico   = ICOS[a.tipo] || '📌';
    const fecha = a.fecha ? new Date(a.fecha).toLocaleString('es-AR', {
      day:'2-digit', month:'short', hour:'2-digit', minute:'2-digit'
    }) : '';
    const tec = a.tecnico ? `<span class="act-tec">👤 ${esc(a.tecnico)}</span>` : '';
    return `
      <div class="act-item">
        <div class="act-ico act-ico--${esc(a.tipo || '')}">${ico}</div>
        <div class="act-body">
          <div class="act-desc">${esc(a.desc) || '—'}</div>
          <div class="act-meta">${fecha}${tec}</div>
        </div>
      </div>`;
  }).join('');
}

// ── Historial del cliente ─────────────────
function openCustomerHistory(repairId) {
  const r = REPAIRS.find(x => x.id === repairId);
  if (!r) return;

  const related = REPAIRS.filter(x =>
    x.id !== repairId &&
    ((r.dni && x.dni === r.dni) || (r.tlf && x.tlf === r.tlf))
  ).sort((a, b) => (b.fechaIngreso || '').localeCompare(a.fechaIngreso || ''));

  let html = `
    <div class="customer-hdr">
      <div class="customer-name">${esc(r.nombre || 'Cliente')}</div>
      ${r.tlf ? `<div class="customer-meta">📞 ${esc(r.tlf)}</div>` : ''}
      ${r.dni ? `<div class="customer-meta">🪪 ${esc(r.dni)}</div>` : ''}
    </div>`;

  if (related.length === 0) {
    html += '<p class="hist-empty">No hay otras reparaciones de este cliente</p>';
  } else {
    html += `<h4 class="hist-title">${related.length} reparación${related.length !== 1 ? 'es' : ''} anterior${related.length !== 1 ? 'es' : ''}</h4>`;
    html += related.map(x => {
      const st   = REPAIR_STATES[x.estado] || { label: x.estado || '—', cls: '' };
      const fecha = x.fechaIngreso
        ? new Date(x.fechaIngreso).toLocaleDateString('es-AR', { day:'2-digit', month:'short', year:'numeric' })
        : '';
      return `
        <div class="hist-item" style="cursor:pointer" onclick="closeHistoryModal();openRepairDetail('${x.id}')">
          <div class="hist-item-info">
            <div class="hist-item-name">N°${x.nOrden} — ${esc(x.marca)} ${esc(x.modelo)}</div>
            <div class="hist-item-specs">${esc(x.arreglo || '')} · ${fecha}</div>
          </div>
          <span class="badge ${st.cls}" style="font-size:.65rem;white-space:nowrap">${st.label}</span>
        </div>`;
    }).join('');
  }

  document.getElementById('history-body').innerHTML = html;
  document.getElementById('history-modal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeHistoryModal() {
  document.getElementById('history-modal').classList.add('hidden');
  document.body.style.overflow = '';
}

// ── Estadísticas ──────────────────────────
let repStatsTab = 'mes';

// ══════════════════════════════════════════
//  ESTADÍSTICAS DE REPARACIONES — v2 redesign
// ══════════════════════════════════════════

function openRepairStats() {
  repStatsTab = 'mes';
  _statsSource = null; // 'mes' entra en la ventana de REPAIRS → instantáneo
  _renderStatsPeriodBar('mes');
  document.getElementById('rstats-custom-bar')?.classList.add('hidden');
  document.getElementById('rep-stats-body').innerHTML = buildRepairStatsHTML('mes');
  document.getElementById('rep-stats-modal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

// Tabs cuyo período (o su comparación "vs anterior") supera la ventana de
// REPAIRS_DIAS_VENTANA → necesitan el histórico completo.
const _STATS_TABS_FULL = new Set(['ult-90', 'anual']);

function closeRepairStats() {
  document.getElementById('rep-stats-modal').classList.add('hidden');
  document.body.style.overflow = '';
}

async function switchRepairStatsTab(tab) {
  repStatsTab = tab;
  _renderStatsPeriodBar(tab);
  const body = document.getElementById('rep-stats-body');
  // La barra de fechas solo aparece con "Elegir"
  document.getElementById('rstats-custom-bar')?.classList.toggle('hidden', tab !== 'custom');
  if (tab === 'custom' && !_statsCustomFrom) {
    // Recién abierto y sin fechas: por defecto, lo que va del mes
    const hoy = new Date();
    const ini = new Date(hoy.getFullYear(), hoy.getMonth(), 1);
    document.getElementById('rstats-desde').value = _fechaISO(ini);
    document.getElementById('rstats-hasta').value = _hoyISO();
    _statsCustomFrom = _fechaISO(ini);
    _statsCustomTo   = _hoyISO();
  }
  // 'custom' pide el histórico SOLO si el rango se sale de lo que ya está en
  // memoria. Un rango de este mes no lee nada de Firestore.
  const necesitaFull = _STATS_TABS_FULL.has(tab)
    || (tab === 'custom' && _statsCustomNecesitaHistorial());
  if (necesitaFull) {
    // Se sale de la ventana → histórico completo on-demand (cacheado por sesión)
    body.innerHTML = '<div class="list-loading"><span class="list-loading__spinner"></span>Cargando historial…</div>';
    try {
      _statsSource = await loadAllRepairsHistory();
    } catch (e) {
      console.error('year stats:', e);
      _statsSource = null; // fallback: usa lo que ya está en memoria
    }
    if (repStatsTab !== tab) return; // el usuario cambió de tab mientras cargaba
  } else {
    _statsSource = null; // usa REPAIRS (rápido, ya en memoria)
  }
  body.innerHTML = buildRepairStatsHTML(tab);
  body.scrollTop = 0;
}

function _renderStatsPeriodBar(tab) {
  document.querySelectorAll('.rstats-period').forEach(b => {
    b.classList.toggle('rstats-period--active', b.dataset.period === tab);
  });
}

// ── Período a medida ───────────────────────
// Los botones fijos (mes, 30d, 90d, año) no alcanzan cuando querés mirar una
// quincena, una temporada o el año pasado entero.
let _statsCustomFrom = null;   // 'YYYY-MM-DD'
let _statsCustomTo   = null;

function _fmtRangoCorto(d) {
  return d.toLocaleDateString('es-AR', { day: '2-digit', month: 'short' })
    + (d.getFullYear() !== new Date().getFullYear() ? " '" + String(d.getFullYear()).slice(2) : '');
}

// Fecha LOCAL en YYYY-MM-DD. No sirve toISOString(): es UTC, y en Argentina
// (UTC-3) despues de las 21:00 la fecha UTC ya es la de manana. O sea que
// abrir las estadisticas a la noche ponia "hasta" en el dia siguiente y el
// rango se iba un dia para adelante.
// (Los atajos con medianoche local no se veian afectados: 00:00 en UTC-3 son
//  las 03:00 UTC del MISMO dia. Igual va todo por aca, para no depender de
//  en que huso corre el navegador.)
const _fechaISO = d => [d.getFullYear(),
                        String(d.getMonth() + 1).padStart(2, '0'),
                        String(d.getDate()).padStart(2, '0')].join('-');
const _hoyISO = () => _fechaISO(new Date());

// Atajos del rango a medida
function _statsCustomRapido(cual) {
  const hoy = new Date();
  let desde, hasta = hoy;
  if (cual === 'semana') {
    // Semana corriente arrancando el lunes
    const dia = (hoy.getDay() + 6) % 7;
    desde = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - dia);
  } else if (cual === 'trimestre') {
    const q = Math.floor(hoy.getMonth() / 3);
    desde = new Date(hoy.getFullYear(), q * 3, 1);
  } else { // 'anio-1'
    desde = new Date(hoy.getFullYear() - 1, 0, 1);
    hasta = new Date(hoy.getFullYear() - 1, 11, 31);
  }
  document.getElementById('rstats-desde').value = _fechaISO(desde);
  document.getElementById('rstats-hasta').value = _fechaISO(hasta);
  _statsCustomAplicar();
}

function _statsCustomAplicar() {
  const d = document.getElementById('rstats-desde').value;
  const h = document.getElementById('rstats-hasta').value;
  if (!d || !h) return;                       // todavía falta una punta
  if (d > h) { toast('La fecha "Desde" es posterior a "Hasta"', 'error'); return; }
  _statsCustomFrom = d;
  _statsCustomTo   = h;
  switchRepairStatsTab('custom');
}

// ¿El rango pedido se sale de los días que ya están en memoria?
// CUPO: solo así se trae el histórico completo. Si el rango entra en la ventana
// que la app ya tiene cargada, no se lee NADA de Firestore.
function _statsCustomNecesitaHistorial() {
  if (!_statsCustomFrom) return false;
  const corte = new Date();
  corte.setDate(corte.getDate() - REPAIRS_DIAS_VENTANA);
  // El período de comparación va todavía más atrás: se mide desde ahí.
  const desde = new Date(_statsCustomFrom + 'T00:00:00');
  const largo = new Date(_statsCustomTo + 'T23:59:59').getTime() - desde.getTime();
  return new Date(desde.getTime() - largo) < corte;
}

// ── Helpers de período ──────────────────────
function _periodRange(tab) {
  const now = new Date();
  const ms = 86400 * 1000;
  let from, to, label, prevFrom, prevTo, prevLabel;
  if (tab === 'mes') {
    from = new Date(now.getFullYear(), now.getMonth(), 1);
    to   = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);
    label = from.toLocaleDateString('es-AR', { month: 'long', year: 'numeric' });
    prevFrom = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    prevTo   = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59);
    prevLabel = prevFrom.toLocaleDateString('es-AR', { month: 'long' });
  } else if (tab === 'mes-1') {
    from = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    to   = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59);
    label = from.toLocaleDateString('es-AR', { month: 'long', year: 'numeric' });
    prevFrom = new Date(now.getFullYear(), now.getMonth() - 2, 1);
    prevTo   = new Date(now.getFullYear(), now.getMonth() - 1, 0, 23, 59, 59);
    prevLabel = prevFrom.toLocaleDateString('es-AR', { month: 'long' });
  } else if (tab === 'ult-30') {
    from = new Date(now.getTime() - 30 * ms);
    to   = now;
    label = 'Últimos 30 días';
    prevFrom = new Date(now.getTime() - 60 * ms);
    prevTo   = new Date(now.getTime() - 30 * ms);
    prevLabel = '30 días previos';
  } else if (tab === 'ult-90') {
    from = new Date(now.getTime() - 90 * ms);
    to   = now;
    label = 'Últimos 90 días';
    prevFrom = new Date(now.getTime() - 180 * ms);
    prevTo   = new Date(now.getTime() - 90 * ms);
    prevLabel = '90 días previos';
  } else if (tab === 'custom') {
    // Rango a medida. El período de comparación es el mismo largo, pegado antes:
    // si mirás del 1 al 15, "vs anterior" es del 16 al 31 del mes pasado.
    from = _statsCustomFrom ? new Date(_statsCustomFrom + 'T00:00:00') : new Date(now.getFullYear(), now.getMonth(), 1);
    to   = _statsCustomTo   ? new Date(_statsCustomTo   + 'T23:59:59') : now;
    const largo = Math.max(1, to.getTime() - from.getTime());
    label = _fmtRangoCorto(from) + ' → ' + _fmtRangoCorto(to);
    prevTo   = new Date(from.getTime() - 1);
    prevFrom = new Date(from.getTime() - largo);
    prevLabel = _fmtRangoCorto(prevFrom) + ' → ' + _fmtRangoCorto(prevTo);
  } else { // 'anual'
    from = new Date(now.getFullYear(), 0, 1);
    to   = new Date(now.getFullYear(), 11, 31, 23, 59, 59);
    label = String(now.getFullYear());
    prevFrom = new Date(now.getFullYear() - 1, 0, 1);
    prevTo   = new Date(now.getFullYear() - 1, 11, 31, 23, 59, 59);
    prevLabel = String(now.getFullYear() - 1);
  }
  return { from, to, label, prevFrom, prevTo, prevLabel };
}

// Fuente de datos de las stats: null = REPAIRS (la ventana en memoria, rápido);
// si el tab necesita más historia, switchRepairStatsTab la carga y la setea acá.
let _statsSource = null;

function _calcStatsForPeriod(from, to) {
  const fromTs = from.getTime();
  const toTs   = to.getTime();
  const src = _statsSource || REPAIRS;
  const reps = src.filter(r => {
    if (!r.fechaIngreso) return false;
    const t = new Date(r.fechaIngreso).getTime();
    return t >= fromTs && t <= toTs;
  });
  const ingresadas = reps.length;
  const entregadas = reps.filter(r => r.estado === 'entregado');
  // BUG-FIX: filtraban por 'no_van' con guión bajo, que la app nunca escribe
  // (el estado real es 'no va'). El contador de canceladas daba casi siempre 0.
  // _esNoVa cubre las tres variantes que hay en la base: 'no va', 'cancelado'
  // y la legacy 'no van'.
  const canceladas = reps.filter(r => _esNoVa(r.estado));
  const reparando  = reps.filter(r => r.estado === 'reparando');
  const listas     = reps.filter(r => r.estado === 'listo');
  const noVan      = canceladas;

  // Por qué se cerraron sin arreglar. Solo cuenta las que tienen `motivoCierre`
  // (campo nuevo): las viejas no lo tienen y no se pueden inventar.
  const motivos = {};
  canceladas.forEach(r => {
    if (!r.motivoCierre) return;
    motivos[r.motivoCierre] = (motivos[r.motivoCierre] || 0) + 1;
  });
  const topMotivos = Object.entries(motivos).sort((a, b) => b[1] - a[1]);
  const sinMotivo  = canceladas.filter(r => !r.motivoCierre).length;

  // Recaudado y ganancia: SOLO entregadas (el dinero entra cuando se entrega)
  const recaudado  = entregadas.reduce((s, r) => s + (Number(r.monto) || 0), 0);
  const conCosto   = entregadas.filter(r => r.costo > 0);
  const ganancia   = conCosto.reduce((s, r) => s + (Number(r.monto) || 0) - (Number(r.costo) || 0), 0);
  const senas      = reps.reduce((s, r) => s + (Number(r.sena) || 0), 0);
  const ticketProm = entregadas.length > 0 ? Math.round(recaudado / entregadas.length) : 0;
  const garantias  = reps.filter(r => r.esGarantia).length;

  // Tiempos
  const tEntregadas = entregadas.filter(r => r.fechaIngreso && r.fechaEntrega);
  const tListas     = REPAIRS.filter(r => {
    if (!r.fechaIngreso || !Array.isArray(r.estadoHistorial)) return false;
    const t = new Date(r.fechaIngreso).getTime();
    if (t < fromTs || t > toTs) return false;
    return r.estadoHistorial.some(h => h.estado === 'listo');
  });
  const avgIngresoListo = tListas.length > 0
    ? tListas.reduce((s, r) => {
        const fListo = r.estadoHistorial.find(h => h.estado === 'listo')?.fecha;
        return s + (fListo ? (new Date(fListo) - new Date(r.fechaIngreso)) / 86400000 : 0);
      }, 0) / tListas.length
    : 0;
  const avgListoEntrega = tEntregadas.length > 0
    ? tEntregadas.reduce((s, r) => {
        const fListo = r.estadoHistorial?.find(h => h.estado === 'listo')?.fecha;
        if (!fListo) return s;
        return s + Math.max(0, (new Date(r.fechaEntrega) - new Date(fListo)) / 86400000);
      }, 0) / tEntregadas.length
    : 0;
  const avgTotal = tEntregadas.length > 0
    ? tEntregadas.reduce((s, r) => s + (new Date(r.fechaEntrega) - new Date(r.fechaIngreso)) / 86400000, 0) / tEntregadas.length
    : 0;

  // Tasas
  const tasaEntrega    = ingresadas > 0 ? entregadas.length / ingresadas : 0;
  const tasaCancel     = ingresadas > 0 ? canceladas.length / ingresadas : 0;

  // Top marcas
  const marcas = {};
  reps.forEach(r => { if (r.marca) marcas[r.marca] = (marcas[r.marca] || 0) + 1; });
  const topMarcas = Object.entries(marcas).sort((a, b) => b[1] - a[1]).slice(0, 5);

  // Top arreglos
  const arreglos = {};
  reps.forEach(r => { if (r.arreglo) arreglos[r.arreglo] = (arreglos[r.arreglo] || 0) + 1; });
  const topArreglos = Object.entries(arreglos).sort((a, b) => b[1] - a[1]).slice(0, 5);

  // Top técnicos (por entregadas)
  const tecnicos = {};
  entregadas.forEach(r => {
    const t = r.tecnico || '—';
    if (!tecnicos[t]) tecnicos[t] = { count: 0, ingresos: 0, tiempos: [] };
    tecnicos[t].count++;
    tecnicos[t].ingresos += Number(r.monto) || 0;
    if (r.fechaIngreso && r.fechaEntrega) {
      tecnicos[t].tiempos.push((new Date(r.fechaEntrega) - new Date(r.fechaIngreso)) / 86400000);
    }
  });
  const topTecnicos = Object.entries(tecnicos)
    .map(([nombre, t]) => ({
      nombre, count: t.count, ingresos: t.ingresos,
      tiempoProm: t.tiempos.length > 0 ? t.tiempos.reduce((a,b)=>a+b,0)/t.tiempos.length : 0
    }))
    .sort((a, b) => b.count - a.count).slice(0, 5);

  return {
    ingresadas, entregadas: entregadas.length, canceladas: canceladas.length,
    reparando: reparando.length, listas: listas.length, noVan: noVan.length,
    recaudado, ganancia, senas, ticketProm, garantias,
    avgIngresoListo, avgListoEntrega, avgTotal,
    tasaEntrega, tasaCancel,
    topMarcas, topArreglos, topTecnicos,
    topMotivos, sinMotivo,
    conCosto: conCosto.length,
  };
}

function _delta(now, prev) {
  if (!prev || prev === 0) return now > 0 ? { pct: null, sign: 'up', label: 'nuevo' } : { pct: 0, sign: 'eq', label: '—' };
  const diff = ((now - prev) / Math.abs(prev)) * 100;
  const pct = Math.round(diff);
  return { pct, sign: pct > 0 ? 'up' : pct < 0 ? 'down' : 'eq', label: (pct > 0 ? '+' : '') + pct + '%' };
}

function _fmtDays(d) {
  if (d <= 0) return '—';
  if (d < 1) return Math.round(d * 24) + 'h';
  return d < 10 ? d.toFixed(1) + ' días' : Math.round(d) + ' días';
}

function _fmtMoney(n) { return '$' + Math.round(n).toLocaleString('es-AR'); }

function buildRepairStatsHTML(tab) {
  const r = _periodRange(tab);
  const cur  = _calcStatsForPeriod(r.from, r.to);
  const prev = _calcStatsForPeriod(r.prevFrom, r.prevTo);

  const dRecaudado = _delta(cur.recaudado, prev.recaudado);
  const dIng = _delta(cur.ingresadas, prev.ingresadas);
  const dEntr = _delta(cur.entregadas, prev.entregadas);

  // ── HERO KPI ──
  const heroHtml = `
    <div class="rstats-hero">
      <div class="rstats-hero-label">Recaudado · ${esc(r.label)}</div>
      <div class="rstats-hero-num">${_fmtMoney(cur.recaudado)}</div>
      <div class="rstats-hero-delta vs-${dRecaudado.sign}">
        ${dRecaudado.sign === 'up' ? '▲' : dRecaudado.sign === 'down' ? '▼' : '='} ${dRecaudado.label} vs ${esc(r.prevLabel)}
        <span class="rstats-hero-prev">(${_fmtMoney(prev.recaudado)})</span>
      </div>
      ${cur.ganancia > 0 ? `
        <div class="rstats-hero-sub">
          📈 Ganancia: <b>${_fmtMoney(cur.ganancia)}</b>
          ${cur.recaudado > 0 ? `<span class="rstats-hero-pct">(${Math.round((cur.ganancia/cur.recaudado)*100)}% margen)</span>` : ''}
          <small style="color:var(--t3);font-weight:400">— sobre ${cur.conCosto}/${cur.entregadas} con costo</small>
        </div>
      ` : ''}
    </div>
  `;

  // ── ESTADO ACTUAL DEL TALLER (no afectado por período) ──
  const reparandoNow = REPAIRS.filter(r => r.estado === 'reparando').length;
  const listoNow     = REPAIRS.filter(r => r.estado === 'listo').length;
  const demoradosNow = REPAIRS.filter(_repDemorado).length;

  const estadoHtml = `
    <h4 class="rstats-section-title">Estado actual del taller</h4>
    <div class="rstats-status">
      <button class="rstats-status-card" onclick="closeRepairStats();_filterRepairsByEstado('reparando')">
        <div class="rstats-status-num">${reparandoNow}</div>
        <div class="rstats-status-lbl">🔧 En reparación</div>
      </button>
      <button class="rstats-status-card rstats-status-card--ok" onclick="closeRepairStats();_filterRepairsByEstado('listo')">
        <div class="rstats-status-num">${listoNow}</div>
        <div class="rstats-status-lbl">✅ Listas</div>
      </button>
      <button class="rstats-status-card${demoradosNow > 0 ? ' rstats-status-card--warn' : ''}" onclick="closeRepairStats();_filterRepairsByEstado('demoradas')">
        <div class="rstats-status-num">${demoradosNow}</div>
        <div class="rstats-status-lbl">⚠️ Demoradas</div>
      </button>
    </div>
  `;

  // ── EMBUDO DEL PERÍODO ──
  const total = cur.ingresadas || 1;
  const w = (n) => Math.max(2, Math.round((n / total) * 100));
  const embudoHtml = cur.ingresadas > 0 ? `
    <h4 class="rstats-section-title">Embudo del período</h4>
    <div class="rstats-funnel">
      <div class="rstats-funnel-row"><span class="rstats-funnel-lbl">📥 Ingresadas</span>
        <div class="rstats-funnel-bar"><div class="rstats-funnel-fill" style="width:${w(cur.ingresadas)}%;background:#3b82f6"></div></div>
        <span class="rstats-funnel-val">${cur.ingresadas}</span></div>
      <div class="rstats-funnel-row"><span class="rstats-funnel-lbl">🔧 Reparando</span>
        <div class="rstats-funnel-bar"><div class="rstats-funnel-fill" style="width:${w(cur.reparando)}%;background:#f59e0b"></div></div>
        <span class="rstats-funnel-val">${cur.reparando}</span></div>
      <div class="rstats-funnel-row"><span class="rstats-funnel-lbl">✅ Listas</span>
        <div class="rstats-funnel-bar"><div class="rstats-funnel-fill" style="width:${w(cur.listas)}%;background:#06b6d4"></div></div>
        <span class="rstats-funnel-val">${cur.listas}</span></div>
      <div class="rstats-funnel-row"><span class="rstats-funnel-lbl">📦 Entregadas</span>
        <div class="rstats-funnel-bar"><div class="rstats-funnel-fill" style="width:${w(cur.entregadas)}%;background:#10b981"></div></div>
        <span class="rstats-funnel-val">${cur.entregadas}</span></div>
      ${cur.canceladas > 0 ? `
      <div class="rstats-funnel-row"><span class="rstats-funnel-lbl">❌ Canceladas</span>
        <div class="rstats-funnel-bar"><div class="rstats-funnel-fill" style="width:${w(cur.canceladas)}%;background:#ef4444"></div></div>
        <span class="rstats-funnel-val">${cur.canceladas}</span></div>` : ''}
    </div>
    <div class="rstats-rates">
      <div class="rstats-rate"><span class="rstats-rate-lbl">Tasa de entrega</span><span class="rstats-rate-val">${Math.round(cur.tasaEntrega*100)}%</span></div>
      <div class="rstats-rate"><span class="rstats-rate-lbl">Tasa de cancelación</span><span class="rstats-rate-val">${Math.round(cur.tasaCancel*100)}%</span></div>
      <div class="rstats-rate"><span class="rstats-rate-lbl">Ticket promedio</span><span class="rstats-rate-val">${_fmtMoney(cur.ticketProm)}</span></div>
    </div>
    ${cur.topMotivos.length > 0 ? `
      <h4 class="rstats-section-title">Por qué no se hicieron</h4>
      <div class="rstats-motivos">
        ${cur.topMotivos.map(([k, n]) => `
          <div class="rstats-motivo">
            <span class="rstats-motivo-lbl">${esc(novaMotivoLabel(k) || k)}</span>
            <div class="rstats-funnel-bar"><div class="rstats-funnel-fill"
                 style="width:${cur.canceladas > 0 ? Math.round(n*100/cur.canceladas) : 0}%;background:#f59e0b"></div></div>
            <span class="rstats-funnel-val">${n}</span>
          </div>`).join('')}
        ${cur.sinMotivo > 0 ? `<p class="rstats-motivo-nota">${cur.sinMotivo} sin motivo cargado (son de antes de que se pidiera)</p>` : ''}
      </div>` : ''}
  ` : '';

  // ── KPI MINIS ──
  const minisHtml = `
    <h4 class="rstats-section-title">Resumen del período</h4>
    <div class="rstats-mini-grid">
      <div class="rstats-mini">
        <div class="rstats-mini-num">${cur.ingresadas}</div>
        <div class="rstats-mini-lbl">📥 Ingresadas</div>
        <div class="rstats-mini-delta vs-${dIng.sign}">${dIng.label}</div>
      </div>
      <div class="rstats-mini">
        <div class="rstats-mini-num">${cur.entregadas}</div>
        <div class="rstats-mini-lbl">📦 Entregadas</div>
        <div class="rstats-mini-delta vs-${dEntr.sign}">${dEntr.label}</div>
      </div>
      ${cur.senas > 0 ? `<div class="rstats-mini"><div class="rstats-mini-num">${_fmtMoney(cur.senas)}</div><div class="rstats-mini-lbl">🤝 Señas</div></div>` : ''}
      ${cur.garantias > 0 ? `<div class="rstats-mini rstats-mini-warn"><div class="rstats-mini-num">${cur.garantias}</div><div class="rstats-mini-lbl">🛡️ Garantías</div></div>` : ''}
    </div>
  `;

  // ── TIEMPOS PROMEDIO ──
  const tiemposHtml = cur.entregadas > 0 ? `
    <h4 class="rstats-section-title">Tiempos promedio</h4>
    <div class="rstats-times">
      <div class="rstats-time"><div class="rstats-time-num">${_fmtDays(cur.avgIngresoListo)}</div><div class="rstats-time-lbl">Ingreso → Listo</div><div class="rstats-time-sub">tiempo de taller</div></div>
      <div class="rstats-time"><div class="rstats-time-num">${_fmtDays(cur.avgListoEntrega)}</div><div class="rstats-time-lbl">Listo → Entregado</div><div class="rstats-time-sub">demora del cliente</div></div>
      <div class="rstats-time rstats-time-total"><div class="rstats-time-num">${_fmtDays(cur.avgTotal)}</div><div class="rstats-time-lbl">Total ciclo</div><div class="rstats-time-sub">ingreso → entrega</div></div>
    </div>
  ` : '';

  // ── TENDENCIA 12 MESES (siempre, no depende del periodo) ──
  const trendHtml = _build12mTrendHTML();

  // ── TOPS ──
  const topsHtml = (cur.topMarcas.length || cur.topArreglos.length) ? `
    <div class="rstats-tops">
      ${cur.topMarcas.length > 0 ? `
        <div class="rstats-top-col">
          <h4 class="rstats-section-title">🏆 Top marcas</h4>
          ${cur.topMarcas.map(([marca, count], i) => {
            const pct = Math.round((count / cur.ingresadas) * 100);
            return `<div class="rstats-top-row">
              <span class="rstats-top-rank">${i + 1}</span>
              <span class="rstats-top-name">${esc(marca)}</span>
              <div class="rstats-top-bar"><div class="rstats-top-fill" style="width:${pct}%"></div></div>
              <span class="rstats-top-count">${count}</span>
            </div>`;
          }).join('')}
        </div>
      ` : ''}
      ${cur.topArreglos.length > 0 ? `
        <div class="rstats-top-col">
          <h4 class="rstats-section-title">🔧 Top arreglos</h4>
          ${cur.topArreglos.map(([arr, count], i) => {
            const pct = Math.round((count / cur.ingresadas) * 100);
            return `<div class="rstats-top-row">
              <span class="rstats-top-rank">${i + 1}</span>
              <span class="rstats-top-name">${esc(arr)}</span>
              <div class="rstats-top-bar"><div class="rstats-top-fill" style="width:${pct}%;background:#10B981"></div></div>
              <span class="rstats-top-count">${count}</span>
            </div>`;
          }).join('')}
        </div>
      ` : ''}
    </div>
  ` : '';

  // ── TÉCNICOS ──
  const tecnicosHtml = cur.topTecnicos.length > 0 ? `
    <h4 class="rstats-section-title">👤 Top técnicos</h4>
    <div class="rstats-tecs">
      ${cur.topTecnicos.map(t => `
        <div class="rstats-tec-row">
          <div class="rstats-tec-name">${esc(t.nombre)}</div>
          <div class="rstats-tec-stats">
            <span><b>${t.count}</b> entregadas</span>
            <span>${_fmtMoney(t.ingresos)}</span>
            ${t.tiempoProm > 0 ? `<span>${_fmtDays(t.tiempoProm)} prom.</span>` : ''}
          </div>
        </div>
      `).join('')}
    </div>
  ` : '';

  // ── DEMORADAS ACCIONABLES ──
  const demoradasList = REPAIRS.filter(_repDemorado).map(r => ({
    ...r,
    diasIng: r.fechaIngreso ? Math.round((Date.now() - new Date(r.fechaIngreso)) / 86400000) : 0,
    faseTxt: typeof tpFaseInfo === 'function' ? tpFaseInfo(r).nombre : 'Reparando',
  })).sort((a, b) => b.diasIng - a.diasIng).slice(0, 8);

  const demoradasHtml = demoradasList.length > 0 ? `
    <h4 class="rstats-section-title rstats-section-warn">⚠️ Demoradas (${demoradasList.length})</h4>
    <div class="rstats-demoradas">
      ${demoradasList.map(r => `
        <div class="rstats-demorada">
          <div class="rstats-demorada-info">
            <div class="rstats-demorada-name">N°${r.nOrden || '?'} · ${esc(r.marca || '')} ${esc(r.modelo || '')}</div>
            <div class="rstats-demorada-meta">${esc(r.nombre || '—')} · ${r.diasIng} días en el taller · ${esc(r.faseTxt)}</div>
          </div>
          ${r.tlf ? `<button class="rstats-demorada-wa" onclick="closeRepairStats();sendWAToCustomer('${esc(r.id)}')">🟢</button>` : ''}
        </div>
      `).join('')}
    </div>
  ` : '';

  return heroHtml + estadoHtml + embudoHtml + minisHtml + tiemposHtml + trendHtml + topsHtml + tecnicosHtml + demoradasHtml;
}

function _build12mTrendHTML() {
  const now = new Date();
  const months = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    const monthEnd = new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59);
    const reps = REPAIRS.filter(r => {
      if (!r.fechaIngreso) return false;
      const t = new Date(r.fechaIngreso);
      return t >= d && t <= monthEnd;
    });
    const entregadas = reps.filter(r => r.estado === 'entregado').length;
    const ingresos = reps.filter(r => r.estado === 'entregado').reduce((s, r) => s + (Number(r.monto) || 0), 0);
    months.push({
      key,
      label: d.toLocaleDateString('es-AR', { month: 'short' }),
      total: reps.length,
      entregadas,
      ingresos,
    });
  }
  const max = Math.max(1, ...months.map(m => m.total));

  return `
    <h4 class="rstats-section-title">📈 Tendencia 12 meses</h4>
    <div class="rstats-trend">
      ${months.map(m => {
        const h1 = (m.total / max) * 100;
        const h2 = (m.entregadas / max) * 100;
        return `<div class="rstats-trend-col" title="${m.label}: ${m.total} ingresadas, ${m.entregadas} entregadas, ${_fmtMoney(m.ingresos)}">
          <div class="rstats-trend-bars">
            <div class="rstats-trend-bar rstats-trend-ing" style="height:${h1}%"></div>
            <div class="rstats-trend-bar rstats-trend-ent" style="height:${h2}%"></div>
          </div>
          <div class="rstats-trend-num">${m.total}</div>
          <div class="rstats-trend-lbl">${m.label}</div>
        </div>`;
      }).join('')}
    </div>
    <div class="rstats-trend-legend">
      <span><i style="background:#3b82f6"></i> Ingresadas</span>
      <span><i style="background:#10B981"></i> Entregadas</span>
    </div>
  `;
}

function _filterRepairsByEstado(estado) {
  // Ir a la sección reparaciones y aplicar filtro
  if (typeof switchSection === 'function') switchSection('repairs');
  const sel = document.getElementById('rep-f-estado');
  if (sel) {
    // "Demoradas" filtraba por "Reparando": tocabas 3 y la lista mostraba 20.
    sel.value = estado === 'demoradas' ? 'demorado' : estado;
    if (typeof renderRepairs === 'function') renderRepairs();
  }
}

// El botón verde de las demoradas en estadísticas. Llamaba a sendWA(), que no
// existe en ningún lado: el botón no hacía nada.
function sendWAToCustomer(repairId) {
  if (typeof repairWhatsApp === 'function') repairWhatsApp(repairId);
}

// ── Importar historial ────────────────────
function importRepairHistory(e) {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async ev => {
    try {
      const parsed = JSON.parse(ev.target.result);
      const records = parsed.records || parsed;
      const meta    = parsed.meta   || {};

      if (!Array.isArray(records) || records.length === 0) {
        toast('Archivo inválido o sin registros', 'error');
        return;
      }

      if (!confirm(`¿Importar ${records.length} reparaciones históricas?\nEsto no borrará datos existentes.`)) return;

      toast('Importando...', 'info');

      // Batch write en grupos de 400
      const CHUNK = 400;
      let imported = 0;

      for (let i = 0; i < records.length; i += CHUNK) {
        const chunk = records.slice(i, i + CHUNK);
        const batch = db.batch();
        chunk.forEach(r => {
          const docId = r.id || ('import_' + r.nOrden + '_' + Date.now().toString(36));
          batch.set(db.collection('repairs').doc(docId), { ...r, id: docId });
        });
        await batch.commit();
        imported += chunk.length;
      }

      // Actualizar nextOrderNum si viene en el meta
      if (meta.nextOrderNum) {
        await db.collection('config').doc('repairsMeta').set(
          { nextOrderNum: meta.nextOrderNum }, { merge: true }
        );
      }

      toast(`✅ ${imported} reparaciones importadas`, 'success');
    } catch (err) {
      console.error(err);
      toast('Error al importar: ' + err.message, 'error');
    }
  };
  reader.readAsText(file, 'UTF-8');
  e.target.value = '';
}

// ── Helpers ───────────────────────────────
function fmtDate(dateStr) {
  if (!dateStr) return '—';
  const [y, m, d] = dateStr.split('-');
  return `${d}/${m}/${y}`;
}

function timeAgo(isoStr) {
  if (!isoStr) return '';
  const diff = (new Date() - new Date(isoStr)) / 1000;
  if (diff < 60)    return 'Hace un momento';
  if (diff < 3600)  return 'Hace ' + Math.floor(diff / 60) + ' min';
  if (diff < 86400) return 'Hace ' + Math.floor(diff / 3600) + 'h';
  const days = Math.floor(diff / 86400);
  if (days < 7)     return 'Hace ' + days + ' día' + (days !== 1 ? 's' : '');
  const weeks = Math.floor(days / 7);
  if (weeks < 5)    return 'Hace ' + weeks + ' sem.';
  const months = Math.floor(days / 30);
  return 'Hace ' + months + ' mes' + (months !== 1 ? 'es' : '');
}

function updateNavBadge() {
  const listos = REPAIRS.filter(r => r.estado === 'listo').length;
  const badge  = document.getElementById('nav-badge-repairs');
  if (!badge) return;
  if (listos > 0) {
    badge.textContent    = listos;
    badge.style.display  = '';
  } else {
    badge.style.display  = 'none';
  }
}

// ══════════════════════════════════════════
//  PATRÓN DE DESBLOQUEO
// ══════════════════════════════════════════

let _patronDots     = [];   // secuencia de índices 0-8 dibujados
let _patronDrawing  = false;
const PATRON_COLS   = 3;
const PATRON_RADIUS = 18;   // radio del punto
const PATRON_SIZE   = 270;  // canvas px

function openPatronModal() {
  document.getElementById('patron-overlay').classList.remove('hidden');
  document.getElementById('patron-modal').classList.remove('hidden');
  resetPatronCanvas();
}

function closePatronModal() {
  document.getElementById('patron-overlay').classList.add('hidden');
  document.getElementById('patron-modal').classList.add('hidden');
}

function _patronDotCenters() {
  const step = PATRON_SIZE / PATRON_COLS;
  const off  = step / 2;
  const pts  = [];
  for (let r = 0; r < PATRON_COLS; r++) {
    for (let c = 0; c < PATRON_COLS; c++) {
      pts.push({ x: off + c * step, y: off + r * step });
    }
  }
  return pts;
}

function _patronHitDot(px, py) {
  const pts = _patronDotCenters();
  for (let i = 0; i < pts.length; i++) {
    const dx = px - pts[i].x, dy = py - pts[i].y;
    if (Math.sqrt(dx * dx + dy * dy) <= PATRON_RADIUS + 8) return i;
  }
  return -1;
}

function drawPatronGrid(curX, curY) {
  const canvas = document.getElementById('patron-canvas');
  if (!canvas) return;
  const ctx  = canvas.getContext('2d');
  const pts  = _patronDotCenters();
  ctx.clearRect(0, 0, PATRON_SIZE, PATRON_SIZE);

  // Background
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, PATRON_SIZE, PATRON_SIZE);

  // Lines connecting selected dots
  if (_patronDots.length > 1) {
    ctx.beginPath();
    ctx.strokeStyle = '#6366f1';
    ctx.lineWidth   = 3;
    ctx.lineCap     = 'round';
    ctx.lineJoin    = 'round';
    ctx.moveTo(pts[_patronDots[0]].x, pts[_patronDots[0]].y);
    for (let i = 1; i < _patronDots.length; i++) {
      ctx.lineTo(pts[_patronDots[i]].x, pts[_patronDots[i]].y);
    }
    ctx.stroke();
  }

  // Line to cursor while drawing
  if (_patronDrawing && _patronDots.length > 0 && curX !== undefined) {
    ctx.beginPath();
    ctx.strokeStyle = 'rgba(99,102,241,0.5)';
    ctx.lineWidth   = 2;
    const last = pts[_patronDots[_patronDots.length - 1]];
    ctx.moveTo(last.x, last.y);
    ctx.lineTo(curX, curY);
    ctx.stroke();
  }

  // Draw dots
  pts.forEach((p, i) => {
    const selected = _patronDots.includes(i);
    // Outer ring
    ctx.beginPath();
    ctx.arc(p.x, p.y, PATRON_RADIUS, 0, Math.PI * 2);
    ctx.strokeStyle = selected ? '#6366f1' : '#334155';
    ctx.lineWidth   = 2;
    ctx.stroke();
    // Fill
    ctx.beginPath();
    ctx.arc(p.x, p.y, selected ? 10 : 6, 0, Math.PI * 2);
    ctx.fillStyle = selected ? '#818cf8' : '#475569';
    ctx.fill();
  });
}

function _patronPos(e) {
  const canvas = document.getElementById('patron-canvas');
  const rect   = canvas.getBoundingClientRect();
  const scaleX = PATRON_SIZE / rect.width;
  const scaleY = PATRON_SIZE / rect.height;
  const src    = e.touches ? e.touches[0] : e;
  return {
    x: (src.clientX - rect.left) * scaleX,
    y: (src.clientY - rect.top)  * scaleY
  };
}

function initPatronCanvas() {
  const canvas = document.getElementById('patron-canvas');
  if (!canvas || canvas._patronInited) return;
  canvas._patronInited = true;

  const start = e => {
    e.preventDefault();
    _patronDrawing = true;
    _patronDots    = [];
    const { x, y } = _patronPos(e);
    const hit = _patronHitDot(x, y);
    if (hit >= 0) _patronDots.push(hit);
    drawPatronGrid(x, y);
  };

  const move = e => {
    e.preventDefault();
    if (!_patronDrawing) return;
    const { x, y } = _patronPos(e);
    const hit = _patronHitDot(x, y);
    if (hit >= 0 && !_patronDots.includes(hit)) _patronDots.push(hit);
    drawPatronGrid(x, y);
  };

  const end = e => {
    e.preventDefault();
    _patronDrawing = false;
    drawPatronGrid();
  };

  canvas.addEventListener('mousedown',  start, { passive: false });
  canvas.addEventListener('mousemove',  move,  { passive: false });
  canvas.addEventListener('mouseup',    end,   { passive: false });
  canvas.addEventListener('mouseleave', end,   { passive: false });
  canvas.addEventListener('touchstart', start, { passive: false });
  canvas.addEventListener('touchmove',  move,  { passive: false });
  canvas.addEventListener('touchend',   end,   { passive: false });

  drawPatronGrid();
}

function resetPatronCanvas() {
  _patronDots    = [];
  _patronDrawing = false;
  initPatronCanvas();
  drawPatronGrid();
}

function generatePatronSVG(dots) {
  const step = 90;
  const off  = 45;
  const size = 270;

  const positions = [];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      positions.push({ x: off + c * step, y: off + r * step });
    }
  }

  let lines = '';
  for (let i = 1; i < dots.length; i++) {
    const a = positions[dots[i - 1]];
    const b = positions[dots[i]];
    lines += `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="#6366f1" stroke-width="4" stroke-linecap="round"/>`;
  }

  let circles = '';
  positions.forEach((p, i) => {
    const sel = dots.includes(i);
    circles += `<circle cx="${p.x}" cy="${p.y}" r="14" fill="none" stroke="${sel ? '#6366f1' : '#334155'}" stroke-width="2"/>`;
    circles += `<circle cx="${p.x}" cy="${p.y}" r="${sel ? 8 : 5}" fill="${sel ? '#818cf8' : '#475569'}"/>`;
  });

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" style="background:#0f172a;border-radius:10px">${lines}${circles}</svg>`;
}

function savePatron() {
  if (_patronDots.length < 4) {
    toast('Conectá al menos 4 puntos', 'error');
    return;
  }
  const svg = generatePatronSVG(_patronDots);
  window._currentPatronDots = [..._patronDots];
  window._currentPatronImg  = svg;

  const prev = document.getElementById('patron-preview');
  prev.innerHTML     = svg;
  prev.style.display = '';
  document.getElementById('btn-patron-clear').style.display = '';

  closePatronModal();
  toast('Patrón guardado', 'success');
}

function clearPatronForm() {
  window._currentPatronDots = null;
  window._currentPatronImg  = null;
  const prev = document.getElementById('patron-preview');
  prev.innerHTML     = '';
  prev.style.display = 'none';
  document.getElementById('btn-patron-clear').style.display = 'none';
}

// Inicializar canvas cuando se abre el modal
document.addEventListener('DOMContentLoaded', () => {
  const overlay = document.getElementById('patron-overlay');
  if (overlay) {
    const obs = new MutationObserver(() => {
      if (!document.getElementById('patron-modal').classList.contains('hidden')) {
        initPatronCanvas();
      }
    });
    obs.observe(document.getElementById('patron-modal'), { attributes: true, attributeFilter: ['class'] });
  }
});

// Chip rápido de la card. Va por el MISMO camino que la ficha.
// Antes eran dos copias de la lógica que se habían separado: marcar "Listo"
// desde la card no ofrecía avisarle al cliente, "Entregado" no abría el cobro
// y no quedaba en el registro de actividad. La única diferencia que tiene
// sentido es que desde la lista no se abre la ficha después.
async function quickStatusChange(e, id, newStatus) {
  if (e && e.stopPropagation) e.stopPropagation();
  // ✅ Listo: primero quién lo puso listo (listo-qr.js). Desde la lista se
  // pasaba derecho y no quedaba anotado nadie.
  const r = REPAIRS.find(x => x.id === id);
  if (newStatus === 'listo' && typeof lqAbrir === 'function' && lqPuedeListo(r)) { lqAbrir(id, { desdeCard: true }); return; }
  return changeRepairStatus(id, newStatus, {}, { desdeCard: true });
}

// Se mantiene por compatibilidad (lo usan las pruebas y quizás algún onclick
// viejo): escribe el estado directo, sin los carteles del camino.
async function _doStatusChange(id, newStatus, extra = {}) {
  const r = REPAIRS.find(x => x.id === id);
  if (!r) return;
  return _doChangeRepairStatus(id, newStatus, r, extra, { desdeCard: true });
}

// ── Modal: Repuesto Usado ────────────────────
let _repUsoCallback   = null;
let _repUsoSelectedId = null;

// Alan (11/11): "necesito descontar los repuestos cuando les pongo listo, o
// por lo menos poner el costo de la reparación". Dos cosas fallaban:
//  · la lista de repuestos solo se cargaba al entrar a la sección Repuestos:
//    si no habías pasado por ahí, el cuadro decía "Sin repuestos cargados" y
//    no había qué descontar. Ahora se piden al abrir el cuadro (una vez).
//  · no había dónde poner el costo a mano (repuesto que no está cargado).
// Además arranca buscando el modelo del equipo, que es lo que casi siempre
// se usa.
function openRepUsoModal(callback, r) {
  _repUsoCallback   = callback;
  _repUsoSelectedId = null;
  if (typeof listenRepuestos === 'function') listenRepuestos();
  const searchEl = document.getElementById('rep-uso-search');
  if (searchEl) {
    searchEl.value = '';
    const mod = String((r && r.modelo) || '').trim();
    if (mod && typeof REPUESTOS !== 'undefined' && REPUESTOS.some(x => searchMatch([x.nombre, x.marca, x.modelo, x.tipo], mod))) searchEl.value = mod;
  }
  const costoEl = document.getElementById('rep-uso-costo');
  if (costoEl) costoEl.value = '';
  const selEl = document.getElementById('rep-uso-selected');
  if (selEl) selEl.classList.add('hidden');
  repUsoCostoCambio();
  renderRepUsoList();
  document.getElementById('rep-uso-overlay').classList.remove('hidden');
  document.getElementById('rep-uso-modal').classList.remove('hidden');
  setTimeout(() => { if (searchEl) searchEl.focus(); }, 100);
}

function closeRepUsoModal() {
  document.getElementById('rep-uso-overlay').classList.add('hidden');
  document.getElementById('rep-uso-modal').classList.add('hidden');
  _repUsoCallback   = null;
  _repUsoSelectedId = null;
}

function renderRepUsoList() {
  const q    = (document.getElementById('rep-uso-search').value || '').trim().toLowerCase();
  const list = document.getElementById('rep-uso-list');
  if (!list) return;
  if (typeof REPUESTOS === 'undefined' || !REPUESTOS.length) {
    list.innerHTML = '<p class="rep-uso-empty">Cargando los repuestos… (si no tenés ninguno cargado, poné el costo abajo)</p>';
    return;
  }
  let items = REPUESTOS;
  if (q) {
    items = items.filter(r => searchMatch([r.nombre, r.marca, r.modelo, r.tipo], q));
  }
  if (!items.length) {
    list.innerHTML = '<p class="rep-uso-empty">Sin resultados</p>';
    return;
  }
  list.innerHTML = items.slice(0, 20).map(r => {
    const sel = r.id === _repUsoSelectedId ? ' rep-uso-item--sel' : '';
    return `<div class="rep-uso-item${sel}" onclick="selectRepUsoItem('${r.id}')">
      <span class="rep-uso-name">${esc(r.nombre)}</span>
      <span class="rep-uso-meta">${esc(r.marca || '')}${r.modelo ? ' · ' + esc(r.modelo) : ''} <b>· Stock: ${r.cantidad ?? 0}</b></span>
    </div>`;
  }).join('');
}

function selectRepUsoItem(id) {
  _repUsoSelectedId = id;
  const r = typeof REPUESTOS !== 'undefined' && REPUESTOS.find(x => x.id === id);
  if (r) {
    const selEl = document.getElementById('rep-uso-selected');
    const equipoRep = [r.marca, r.modelo].filter(Boolean).join(' ');
    selEl.textContent = `✔ ${r.nombre}${equipoRep ? ` (${equipoRep})` : ''} — Stock actual: ${r.cantidad ?? 0}`;
    selEl.classList.remove('hidden');
  }
  repUsoCostoCambio();
  renderRepUsoList();
}

function _repUsoCosto() {
  return Math.max(0, Math.round(parseFloat(document.getElementById('rep-uso-costo')?.value) || 0));
}
// Se puede confirmar con un repuesto elegido o con un costo escrito
function repUsoCostoCambio() {
  const b = document.getElementById('rep-uso-confirm-btn');
  if (!b) return;
  b.disabled = !_repUsoSelectedId && !(_repUsoCosto() > 0);
  b.textContent = _repUsoSelectedId ? '✅ Descontar y confirmar' : '✅ Guardar el costo';
}
function confirmRepUso() {
  if (_repUsoCallback) _repUsoCallback(_repUsoSelectedId, _repUsoCosto());
  closeRepUsoModal();
}

function skipRepUso() {
  if (_repUsoCallback) _repUsoCallback(null);
  closeRepUsoModal();
}

// ── Nota rápida ────────────────────────────
let _notaCurrentId = null;

function openNotaModal(id) {
  _notaCurrentId = id;
  const r = REPAIRS.find(x => x.id === id);
  const input = document.getElementById('nota-input');
  input.value = r?.notaRapida || '';
  updateNotaChars();
  document.getElementById('nota-overlay').classList.remove('hidden');
  document.getElementById('nota-modal').classList.remove('hidden');
  setTimeout(() => input.focus(), 100);
}

function closeNotaModal() {
  document.getElementById('nota-overlay').classList.add('hidden');
  document.getElementById('nota-modal').classList.add('hidden');
  _notaCurrentId = null;
}

function updateNotaChars() {
  const v = document.getElementById('nota-input').value.length;
  document.getElementById('nota-chars-left').textContent = 200 - v;
}

async function saveNota() {
  if (!_notaCurrentId) return;
  const val = document.getElementById('nota-input').value.trim();
  try {
    await db.collection('repairs').doc(_notaCurrentId).update({ notaRapida: val || null });
    _repPatchLocal(_notaCurrentId, { notaRapida: val || null });
    toast(val ? '📝 Nota guardada' : '🗑 Nota eliminada', 'success');
    closeNotaModal();
  } catch { toast('Error al guardar nota', 'error'); }
}

async function clearNota() {
  document.getElementById('nota-input').value = '';
  updateNotaChars();
  await saveNota();
}

// ── WhatsApp notificaciones automáticas ────
function _getWaNum() {
  // Firestore tiene prioridad; localStorage como caché local
  return window._waNotifyNum || localStorage.getItem('tp_wa_notify') || '';
}

async function loadWaNotifyNumber() {
  try {
    const doc = await db.collection('config').doc('settings').get();
    const num = doc.exists ? (doc.data().waNotify || '') : '';
    if (num) {
      window._waNotifyNum = num;
      localStorage.setItem('tp_wa_notify', num); // caché local
    }
  } catch {}
  updateWaNotifyStatus();
}

function triggerWaNotify(tipo, r) {
  const waNum = _getWaNum();
  if (!waNum) return;
  let msg = '';
  if (tipo === 'entregado') {
    msg = `✅ *EQUIPO ENTREGADO*\n📱 ${r.marca} ${r.modelo} (N°${r.nOrden})\n🔧 ${r.arreglo || ''}\n👤 ${r.nombre || '—'}\n💰 $${(r.monto||0).toLocaleString('es-AR')}`;
  } else if (tipo === 'ingreso') {
    msg = `📥 *NUEVO INGRESO*\n📱 ${r.marca} ${r.modelo} (N°${r.nOrden})\n🔧 ${r.arreglo || ''}\n👤 ${r.nombre || '—'}\n💰 $${(r.monto||0).toLocaleString('es-AR')}`;
  }
  const url = `https://wa.me/${waNum.replace(/\D/g,'')}?text=${encodeURIComponent(msg)}`;
  waAbrir(url);
}

function setWaNotifyNumber() {
  const current = _getWaNum();
  const num = prompt('Número para notificaciones WhatsApp\n(con código de país, ej: 5491112345678)\nDejá vacío para desactivar:', current);
  if (num === null) return;
  const trimmed = num.trim();
  if (trimmed) {
    window._waNotifyNum = trimmed;
    localStorage.setItem('tp_wa_notify', trimmed);
    // Guardar en Firestore para que no se pierda nunca
    db.collection('config').doc('settings').set({ waNotify: trimmed }, { merge: true })
      .then(() => toast('✅ Número guardado permanentemente', 'success'))
      .catch(() => toast('✅ Número configurado (sin sincronizar)', 'success'));
  } else {
    window._waNotifyNum = '';
    localStorage.removeItem('tp_wa_notify');
    db.collection('config').doc('settings').set({ waNotify: '' }, { merge: true }).catch(() => {});
    toast('🔕 Notificaciones desactivadas', 'success');
  }
  updateWaNotifyStatus();
}

function updateWaNotifyStatus() {
  const el = document.getElementById('wa-notify-status');
  if (!el) return;
  const num = localStorage.getItem('tp_wa_notify');
  el.textContent = num ? `✅ Activo: +${num}` : '🔕 No configurado';
  el.style.color = num ? '#10b981' : '#94a3b8';
}

function copyPhone(tlf) {
  if (!tlf) return;
  if (navigator.clipboard) {
    navigator.clipboard.writeText(tlf).then(() => toast('📋 Teléfono copiado', 'success'));
  } else {
    const el = document.createElement('textarea');
    el.value = tlf;
    document.body.appendChild(el);
    el.select();
    document.execCommand('copy');
    document.body.removeChild(el);
    toast('📋 Teléfono copiado', 'success');
  }
}

function openTicket(id) {
  const r = REPAIRS.find(x => x.id === id);
  if (!r) return;
  const accsMap = { cargador: 'Cargador', funda: 'Funda', caja: 'Caja', auriculares: 'Auriculares' };
  const accs  = (r.accesorios || []).map(a => accsMap[a] || a).join(', ');
  const saldo = (r.monto && r.sena) ? r.monto - r.sena : null;
  const fechaIng = r.fechaIngreso
    ? new Date(r.fechaIngreso).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day:'2-digit', month:'2-digit', year:'numeric', hour:'2-digit', minute:'2-digit' })
    : '—';

  // Checklist HTML para ticket
  const clData = r.checklist || {};
  const clRows = _CL_ITEMS.map(item => {
    const st = clData[item.key] || 'na';
    const icon = st === 'ok' ? '✓' : st === 'falla' ? '✗' : '−';
    const cls  = st === 'ok' ? 'tk-cl-ok' : st === 'falla' ? 'tk-cl-falla' : 'tk-cl-na';
    return `<div class="tk-cl-row"><span class="tk-cl-icon ${cls}">${icon}</span><span class="tk-cl-lbl">${item.label}</span></div>`;
  }).join('');
  const hasClData = Object.values(clData).some(v => v !== 'na');

  // Garantía
  const garantiaHTML = r.diasGarantia > 0
    ? `<div class="ticket-row"><span class="ticket-lbl">Garantía</span><span class="ticket-val">${r.diasGarantia} días</span></div>`
    : '';

  document.getElementById('ticket-body').innerHTML = `
    <div class="tk-sep">— — — — — — — — — — — — — — —</div>
    <div class="tk-center tk-title">ORDEN DE REPARACIÓN</div>
    <div class="tk-center tk-orden">N° ${r.nOrden}</div>
    <div class="tk-sep">— — — — — — — — — — — — — — —</div>

    <div class="ticket-section">EQUIPO</div>
    <div class="ticket-row"><span class="ticket-lbl">Equipo</span><span class="ticket-val">${esc(r.marca)} ${esc(r.modelo)}</span></div>
    ${r.falla ? `<div class="ticket-row tk-wrap"><span class="ticket-lbl">Falla</span><span class="ticket-val">${esc(r.falla)}</span></div>` : ''}
    <div class="ticket-row"><span class="ticket-lbl">Arreglo</span><span class="ticket-val">${esc(r.arreglo || '—')}</span></div>
    ${r.condicion ? `<div class="ticket-row tk-wrap"><span class="ticket-lbl">Condición</span><span class="ticket-val">${esc(r.condicion)}</span></div>` : ''}
    ${accs ? `<div class="ticket-row tk-wrap"><span class="ticket-lbl">Accesorios</span><span class="ticket-val">${accs}</span></div>` : ''}

    <div class="ticket-section">CLIENTE</div>
    ${r.nombre ? `<div class="ticket-row"><span class="ticket-lbl">Nombre</span><span class="ticket-val">${esc(r.nombre)}</span></div>` : ''}
    ${r.tlf    ? `<div class="ticket-row"><span class="ticket-lbl">Teléfono</span><span class="ticket-val">${esc(r.tlf)}</span></div>` : ''}
    ${r.dni    ? `<div class="ticket-row"><span class="ticket-lbl">DNI</span><span class="ticket-val">${esc(r.dni)}</span></div>` : ''}

    <div class="ticket-section">PAGO</div>
    ${r.monto  ? `<div class="ticket-row"><span class="ticket-lbl">Presupuesto</span><span class="ticket-val">$ ${r.monto.toLocaleString('es-AR')}</span></div>` : ''}
    ${r.sena   ? `<div class="ticket-row"><span class="ticket-lbl">Seña</span><span class="ticket-val">$ ${r.sena.toLocaleString('es-AR')}</span></div>` : ''}
    ${saldo    ? `<div class="ticket-row"><span class="ticket-lbl">Saldo</span><span class="ticket-val tk-saldo">$ ${saldo.toLocaleString('es-AR')}</span></div>` : ''}
    ${garantiaHTML}

    <div class="ticket-section">INFORMACIÓN</div>
    <div class="ticket-row"><span class="ticket-lbl">Ingreso</span><span class="ticket-val">${fechaIng}</span></div>
    ${r.fechaEstimada ? `<div class="ticket-row"><span class="ticket-lbl">Entrega est.</span><span class="ticket-val">${fmtDate(r.fechaEstimada)}</span></div>` : ''}
    ${r.tecnico ? `<div class="ticket-row"><span class="ticket-lbl">Técnico</span><span class="ticket-val">${esc(r.tecnico)}</span></div>` : ''}
    ${r.observaciones ? `<div class="ticket-row tk-wrap"><span class="ticket-lbl">Obs.</span><span class="ticket-val">${esc(r.observaciones)}</span></div>` : ''}

    ${hasClData ? `
    <div class="ticket-section">CHECKLIST DE RECEPCIÓN</div>
    <div class="tk-cl-grid">${clRows}</div>` : ''}

    <div class="tk-sep">— — — — — — — — — — — — — — —</div>
    <div class="tk-center tk-thanks">¡Gracias por su confianza!</div>
    <div class="tk-center tk-firma">Firma cliente: ________________</div>
    <div class="tk-sep">— — — — — — — — — — — — — — —</div>
  `;

  document.getElementById('rep-ticket-modal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeTicket() {
  document.getElementById('rep-ticket-modal').classList.add('hidden');
  document.body.style.overflow = '';
}

function printTicket() {
  window.print();
}

// ── Personal (Staff) ──────────────────────
async function loadStaff() {
  try {
    const doc = await db.collection('config').doc('staff').get();
    STAFF = doc.exists ? (doc.data().members || []) : [];
  } catch (e) {
    STAFF = [];
  }
  refreshStaffSelect('');
}

function refreshStaffSelect(selectedValue) {
  const sel = document.getElementById('rep-fi-tecnico');
  if (!sel) return;
  const current = selectedValue !== undefined ? selectedValue : sel.value;
  while (sel.options.length > 1) sel.remove(1);
  STAFF.forEach(name => {
    const o = document.createElement('option');
    o.value = name; o.textContent = name; sel.appendChild(o);
  });
  sel.value = current;
}

function openStaffModal() {
  renderStaffList();
  document.getElementById('staff-modal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  setTimeout(() => document.getElementById('staff-new-name').focus(), 200);
}

function closeStaffModal() {
  document.getElementById('staff-modal').classList.add('hidden');
  document.body.style.overflow = '';
}

function renderStaffList() {
  const el = document.getElementById('staff-list');
  if (!el) return;
  if (STAFF.length === 0) {
    el.innerHTML = '<p class="staff-empty">No hay técnicos registrados</p>';
    return;
  }
  el.innerHTML = STAFF.map(name => `
    <div class="staff-member">
      <span class="staff-name">👤 ${esc(name)}</span>
      <button class="staff-del" onclick="deleteStaffMember('${esc(name)}')">✕ Eliminar</button>
    </div>`).join('');
}

async function addStaffMember() {
  const input = document.getElementById('staff-new-name');
  const name  = (input.value || '').trim();
  if (!name) { toast('Ingresá un nombre', 'error'); return; }
  if (STAFF.includes(name)) { toast('Ya existe ese técnico', 'error'); return; }

  STAFF = [...STAFF, name];
  try {
    await db.collection('config').doc('staff').set({ members: STAFF });
    input.value = '';
    renderStaffList();
    refreshStaffSelect('');
    toast('✅ ' + name + ' agregado', 'success');
  } catch (e) {
    STAFF = STAFF.filter(x => x !== name);
    toast('Error al guardar', 'error');
  }
}

async function deleteStaffMember(name) {
  if (!confirm('¿Eliminar a ' + name + '?')) return;
  STAFF = STAFF.filter(x => x !== name);
  try {
    await db.collection('config').doc('staff').set({ members: STAFF });
    renderStaffList();
    refreshStaffSelect('');
    toast(name + ' eliminado', 'info');
  } catch (e) {
    toast('Error al guardar', 'error');
  }
}

// ── IA Reparaciones ──────────────────────
async function aiRepairDiagnosis() {
  const marca    = (document.getElementById('rep-fi-marca').value    || '').trim();
  const modelo   = (document.getElementById('rep-fi-modelo').value   || '').trim();
  const arreglo  = _arreglosResumen(_repArreglos);
  const condicion = (document.getElementById('rep-fi-condicion').value || '').trim();
  // La falla que contó el cliente va primero: es lo más útil para el diagnóstico.
  const falla     = ((document.getElementById('rep-fi-falla') || {}).value || '').trim();
  const problema  = [falla, arreglo, condicion].filter(Boolean).join('. ');

  if (!marca || !modelo)  { toast('Completá marca y modelo primero', 'error'); return; }
  if (!problema)          { toast('Escribí la falla o elegí el tipo de arreglo', 'error'); return; }

  try {
    const text = await callAI('diagnosis', { marca, modelo, problema });
    showAiResult(text);
  } catch {}
}

async function aiRepairTimePrice() {
  const marca   = (document.getElementById('rep-fi-marca').value   || '').trim();
  const modelo  = (document.getElementById('rep-fi-modelo').value  || '').trim();
  const arreglo = _arreglosResumen(_repArreglos);

  if (!marca || !modelo || !arreglo) {
    toast('Completá marca, modelo y agregá al menos una reparación', 'error'); return;
  }

  try {
    const text = await callAI('timePrice', { marca, modelo, arreglo });
    showAiResult(text, [{
      label: '💰 Usar precio mínimo',
      fn: `(function(){const m=document.getElementById('ai-result').innerText.match(/[\d]+\.?[\d]*/g);if(m){const nums=m.map(n=>parseInt(n.replace(/\./g,'')));const mn=Math.min(...nums.filter(n=>n>500));if(mn)document.getElementById('rep-fi-monto').value=mn;}closeAiPanel();})()`
    }]);
  } catch {}
}

async function aiRepairWaMessage(id) {
  const r = REPAIRS.find(x => x.id === id);
  if (!r) return;
  try {
    const text = await callAI('waMessage', {
      nombre:  r.nombre  || 'cliente',
      marca:   r.marca   || '',
      modelo:  r.modelo  || '',
      estado:  (typeof REPAIR_STATES !== 'undefined' && REPAIR_STATES[r.estado])
                 ? REPAIR_STATES[r.estado].label : r.estado,
      arreglo: r.arreglo || '',
      nOrden:  r.nOrden  || ''
    });
    showAiResult(text, [{
      label: '📲 Enviar por WhatsApp',
      fn: `repairWhatsAppText('${id}', document.getElementById('ai-result').innerText);closeAiPanel()`
    }]);
  } catch {}
}

function repairWhatsAppText(id, msg) {
  const r = REPAIRS.find(x => x.id === id);
  if (!r || !r.tlf) { toast('No hay teléfono registrado', 'error'); return; }
  let phone = String(r.tlf).replace(/\D/g, '');
  if (phone.length === 10)                            phone = '549' + phone;
  else if (phone.length === 11 && phone.startsWith('0')) phone = '549' + phone.slice(1); // LOW-08
  else if (!phone.startsWith('54'))                   phone = '549' + phone;
  waAbrir('https://wa.me/' + phone + '?text=' + encodeURIComponent(msg));
}

// ── Gestión de marcas personalizadas ──────
let _customMarcas = [];

async function loadCustomMarcas() {
  try {
    const doc = await db.collection('config').doc('marcas').get();
    _customMarcas = doc.exists ? (doc.data().lista || []) : [];
    applyMarcasToDatalists();
  } catch {}
}

function applyMarcasToDatalists() {
  ['rep-dl-marca', 'dl-marca'].forEach(id => {
    const dl = document.getElementById(id);
    if (!dl) return;
    [...dl.querySelectorAll('[data-custom]')].forEach(o => o.remove());
    _customMarcas.forEach(m => {
      const o = document.createElement('option');
      o.value = m; o.dataset.custom = '1';
      dl.appendChild(o);
    });
  });
}

function openAddMarcaModal() {
  document.getElementById('add-marca-modal').classList.remove('hidden');
  document.getElementById('new-marca-input').value = '';
  renderMarcasGuardadas();
  setTimeout(() => document.getElementById('new-marca-input').focus(), 100);
}

function closeAddMarcaModal() {
  document.getElementById('add-marca-modal').classList.add('hidden');
}

function renderMarcasGuardadas() {
  const cont = document.getElementById('marcas-guardadas');
  if (!_customMarcas.length) {
    cont.innerHTML = '<span style="color:#94a3b8;font-size:.75rem">Sin marcas personalizadas aún</span>';
    return;
  }
  cont.innerHTML = _customMarcas.map((m, i) =>
    `<span class="marca-chip">${m}<button onclick="deleteMarca(${i})" title="Eliminar">✕</button></span>`
  ).join('');
}

async function saveNewMarca() {
  const val = (document.getElementById('new-marca-input').value || '').trim();
  if (!val) { toast('Escribí el nombre de la marca', 'error'); return; }
  if (_customMarcas.map(m => m.toLowerCase()).includes(val.toLowerCase())) {
    toast('Esa marca ya existe', 'error'); return;
  }
  _customMarcas.push(val);
  await db.collection('config').doc('marcas').set({ lista: _customMarcas });
  applyMarcasToDatalists();
  document.getElementById('new-marca-input').value = '';
  renderMarcasGuardadas();
  toast(`Marca "${val}" guardada ✅`, 'success');
}

async function deleteMarca(idx) {
  _customMarcas.splice(idx, 1);
  await db.collection('config').doc('marcas').set({ lista: _customMarcas });
  applyMarcasToDatalists();
  renderMarcasGuardadas();
  toast('Marca eliminada', 'success');
}

// ══════════════════════════════════════════════════════════
//  RECORDATORIO de costo al marcar "Entregado" (no obligatorio)
// ══════════════════════════════════════════════════════════

// Devuelve true si la reparación NO tiene info de costo cargada todavía
// 💲 Preguntar el costo por Telegram. Alan (11/11): "si se rellena sin
// costo, ¿se me puede preguntar por Telegram y que se cargue?". El bot
// (api/telegram-webhook.js) saca el N° de orden de ESTE texto cuando Alan
// responde el mensaje: la frase "Falta el costo de la #N" no se puede
// cambiar sin cambiarla allá (api/_telegram-costos.js).
// Se pregunta una sola vez por reparación (costoPreguntado).
function _tgPreguntarCosto(r) {
  if (!r || !r.nOrden || r.costoPreguntado || typeof tgNotify !== 'function' || !_faltaCargarCosto(r)) return;
  r.costoPreguntado = true;
  db.collection('repairs').doc(r.id).update({ costoPreguntado: true }).catch(() => {});
  const que = String(r.arreglo || '').trim();
  tgNotify(`💲 <b>Falta el costo de la #${r.nOrden}</b>\n${esc(r.marca || '')} ${esc(r.modelo || '')}${que ? ' — ' + esc(que) : ''}` +
    `${Number(r.monto) > 0 ? ' · se cobra ' + tgMonto(r.monto) : ''}\n\n↩️ <b>Respondé este mensaje</b> con lo que te costó (ej. 15000). Poné 0 si no usaste repuesto.`);
}

function _faltaCargarCosto(r) {
  if (!r) return false;
  if (r.sinRepuesto === true) return false; // declarada solo MO
  const c1 = Number(r.costo) || 0;
  const c2 = Number(r.costoRepuesto) || 0;
  return c1 <= 0 && c2 <= 0;
}

// Devuelve Promise<bool>:
//   true  → seguí con la entrega (cargó el costo, o eligió entregar sin cargarlo)
//   false → cortá, el usuario canceló
// Cargar el costo NO es obligatorio: frenaba la venta en el mostrador con el
// cliente esperando. Si no se carga acá, se puede cargar después editando la
// reparación (campo "Costo" de la ficha).
function openCostoRequeridoModal(r) {
  // Lo mismo que en "¿Qué repuesto usaste?": sin haber entrado a Repuestos,
  // el buscador del catálogo no encontraba nada
  if (typeof listenRepuestos === 'function') listenRepuestos();
  return new Promise(resolve => {
    _costoRequiredCb = resolve;
    _costoRequiredRepair = r;
    _costoRequiredSelectedRep = null;

    const monto = Number(r.monto) || 0;
    document.getElementById('costo-req-info').innerHTML =
      `<b>N°${r.nOrden || '?'}</b> — ${esc(r.marca || '')} ${esc(r.modelo || '')}<br>
       <span style="color:var(--text3);font-size:.78rem">Monto cobrado: $${monto.toLocaleString('es-AR')}</span>`;
    // Reset campos
    document.getElementById('costo-req-search').value = '';
    document.getElementById('costo-req-usd').value = '';
    document.getElementById('costo-req-ars').value = '';
    document.getElementById('costo-req-suggest').classList.add('hidden');
    document.getElementById('costo-req-no-rep').checked = false;
    _toggleCostoReqMode('catalog');
    document.getElementById('costo-req-overlay').classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    setTimeout(() => document.getElementById('costo-req-search').focus(), 80);
  });
}

let _costoRequiredCb = null;
let _costoRequiredRepair = null;
let _costoRequiredSelectedRep = null;

function closeCostoRequeridoModal(confirmed) {
  document.getElementById('costo-req-overlay').classList.add('hidden');
  document.body.style.overflow = '';
  if (_costoRequiredCb) {
    const cb = _costoRequiredCb;
    _costoRequiredCb = null;
    cb(!!confirmed);
  }
  _costoRequiredRepair = null;
  _costoRequiredSelectedRep = null;
}

// "Entregar sin cargar el costo": cierra el modal y deja seguir la entrega sin
// escribir nada en la reparación. El costo queda para cargar después.
function entregarSinCargarCosto() {
  closeCostoRequeridoModal(true);
}

// Cambia entre modos: catalog / manual / sin-repuesto
function _toggleCostoReqMode(mode) {
  document.querySelectorAll('.costo-req-tab').forEach(t => {
    t.classList.toggle('costo-req-tab--active', t.dataset.mode === mode);
  });
  document.getElementById('costo-req-mode-catalog').style.display = mode === 'catalog' ? '' : 'none';
  document.getElementById('costo-req-mode-manual').style.display  = mode === 'manual'  ? '' : 'none';
  document.getElementById('costo-req-mode-norep').style.display   = mode === 'norep'   ? '' : 'none';
}

// Autocomplete del catálogo dentro del modal
function _onCostoReqSearchInput() {
  const inp = document.getElementById('costo-req-search');
  const drop = document.getElementById('costo-req-suggest');
  const q = (inp.value || '').trim();
  if (q.length < 1) { drop.classList.add('hidden'); _costoRequiredSelectedRep = null; return; }

  if (typeof REPUESTOS === 'undefined' || !REPUESTOS.length) {
    drop.innerHTML = '<div class="mov-sug-empty"><span class="sug-empty-ico">🔧</span><div class="sug-empty-text"><div class="sug-empty-title">No hay repuestos cargados</div></div></div>';
    drop.classList.remove('hidden');
    return;
  }

  const results = REPUESTOS.filter(r => {
    if (typeof searchMatch === 'function') return searchMatch([r.nombre, r.marca, r.modelo, r.tipo], q);
    return (r.nombre || '').toLowerCase().includes(q.toLowerCase());
  }).slice(0, 6);

  if (!results.length) {
    drop.innerHTML = `<div class="mov-sug-empty"><span class="sug-empty-ico">🔍</span><div class="sug-empty-text"><div class="sug-empty-title">Sin coincidencias para "${esc(q)}"</div><div class="sug-empty-sub">Probá con costo manual o "sin repuesto"</div></div></div>`;
    drop.classList.remove('hidden');
    drop._results = [];
    return;
  }

  drop.innerHTML = results.map((r, i) => {
    const usd = Number(r.precioCostoUSD) || 0;
    const cantStock = Number(r.cantidad) || 0;
    return `<button type="button" class="mov-sug-item" onmousedown="event.preventDefault()" onclick="_selectCostoReqSuggestion(${i})">
      <span class="sug-ico">🔧</span>
      <span class="sug-info">
        <span class="sug-name">${esc(r.nombre || '')}</span>
        <span class="sug-meta">${esc(r.tipo || '')}${r.marca ? ' · ' + esc(r.marca) : ''}</span>
      </span>
      <span class="sug-right">
        ${usd > 0 ? `<span class="sug-precio">U$D ${usd}</span>` : '<span class="sug-precio" style="color:#f87171">sin costo</span>'}
        <span class="sug-stock ${cantStock <= 0 ? 'sug-stock-zero' : (cantStock <= 2 ? 'sug-stock-low' : 'sug-stock-ok')}">${cantStock} u.</span>
      </span>
    </button>`;
  }).join('');
  drop._results = results;
  drop.classList.remove('hidden');
}

function _selectCostoReqSuggestion(idx) {
  const drop = document.getElementById('costo-req-suggest');
  const r = drop?._results?.[idx];
  if (!r) return;
  _costoRequiredSelectedRep = r;
  document.getElementById('costo-req-search').value = r.nombre || '';
  drop.classList.add('hidden');
}

async function confirmCostoRequerido() {
  const r = _costoRequiredRepair;
  if (!r) return;

  // Detectar modo activo
  const activeTab = document.querySelector('.costo-req-tab--active')?.dataset.mode || 'catalog';

  let update = {};

  if (activeTab === 'catalog') {
    if (!_costoRequiredSelectedRep) {
      toast('Elegí un repuesto del catálogo', 'error');
      return;
    }
    const rep = _costoRequiredSelectedRep;
    const dolar = (typeof dolarBlue === 'number' && dolarBlue > 0) ? dolarBlue
                : (typeof getCurrentDolar === 'function' ? (getCurrentDolar() || 0) : 0);
    const costoUSD = Number(rep.precioCostoUSD) || 0;
    const costoARS = costoUSD > 0 && dolar > 0
      ? Math.round(costoUSD * dolar)
      : (Number(rep.precioCompra) || 0);

    update = {
      costoRepuesto: costoARS,
      costo: costoARS,
      repuestoId: rep.id,
      repuestoNombre: rep.nombre || '',
      costoRepuestoUSD: costoUSD,
      dolarSnapshot: dolar,
    };

    // Descontar 1 del stock
    try {
      const nueva = Math.max(0, (rep.cantidad || 0) - 1);
      await db.collection('repuestos').doc(rep.id).update({ cantidad: nueva });
      if (typeof movStock === 'function') movStock({ tipo: 'repuesto', id: rep.id, doc: rep, cant: nueva - (rep.cantidad || 0), antes: rep.cantidad || 0, despues: nueva,
        motivo: 'reparacion', repairId: r.id, detalle: 'reparación #' + (r.nOrden || '') });
    } catch (e) {
      console.error('Stock decrement:', e);
    }
  }
  else if (activeTab === 'manual') {
    const usd = parseFloat(document.getElementById('costo-req-usd').value) || 0;
    const ars = parseFloat(document.getElementById('costo-req-ars').value) || 0;
    if (usd <= 0 && ars <= 0) {
      toast('Cargá el costo en USD o ARS', 'error');
      return;
    }
    const dolar = (typeof dolarBlue === 'number' && dolarBlue > 0) ? dolarBlue
                : (typeof getCurrentDolar === 'function' ? (getCurrentDolar() || 0) : 0);
    const costoARS = ars > 0 ? Math.round(ars) : (usd > 0 && dolar > 0 ? Math.round(usd * dolar) : 0);
    update = {
      costoRepuesto: costoARS,
      costo: costoARS,
      costoRepuestoUSD: usd,
      dolarSnapshot: dolar,
    };
  }
  else { // sin-repuesto
    update = {
      sinRepuesto: true,
      costoRepuesto: 0,
      costo: 0,
    };
  }

  try {
    const costoAntes = Number(r.costo) || 0;
    await db.collection('repairs').doc(r.id).update(update);
    _repPatchLocal(r.id, update);
    // Si ya estaba cobrada, el cobro tiene que enterarse del costo
    if (r.cobrado && typeof repActualizarCobro === 'function') repActualizarCobro(r, Number(update.costo) || 0, costoAntes);
    // Actualizar snapshot local
    Object.assign(r, update);
    closeCostoRequeridoModal(true);
    toast('💰 Costo registrado', 'success');
  } catch (e) {
    console.error('costo update:', e);
    toast('Error al guardar', 'error');
  }
}
