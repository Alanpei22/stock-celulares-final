// ══════════════════════════════════════════════════════════════
//  dolar.js — 💲 la cotización del dólar, compartida
// ══════════════════════════════════════════════════════════════
//  Antes vivía en app.js (fetchDolarBlue): se consultaba UNA vez al abrir y,
//  si dolarapi fallaba, quedaba en null (sin precios en dólares hasta
//  recargar). Con la app abierta todo el día en el mostrador, a la tarde se
//  seguía usando el dólar de la mañana.
//
//  Ahora (16/12, para Plan canje):
//   · regla del local, igual que antes: blue VENTA + $10 (DOLAR_RECARGO);
//   · se actualiza al abrir, cada 30 minutos y al volver a la pestaña (si
//     pasaron más de 5 minutos desde la última vez);
//   · el último valor bueno queda guardado con fecha y hora: si dolarapi se
//     cae (o devuelve algo raro, menos de 100) se usa ese y se avisa
//     "Dólar del DD/MM HH:MM, sin actualizar";
//   · cuando cambia, avisa con el evento 'dolar-actualizado' para que Stock y
//     Plan canje recalculen sin recargar;
//   · el dólar MANUAL de ⚙️ Ajustes (localStorage 'dolarManual', que viaja a
//     los otros equipos por config/appSettings) sigue mandando, como antes.
//
//  `dolarBlue` sigue siendo la variable global que lee media app (stock,
//  reparaciones, repuestos, carteles…): no cambia de nombre ni de forma.
//  Lo cargan index.html (antes de app.js) y canje.html.
// ══════════════════════════════════════════════════════════════
'use strict';

const DOLAR_RECARGO = 10;                       // regla del local: blue venta + $10
const DOLAR_URL = 'https://dolarapi.com/v1/dolares/blue';
const DOLAR_KEY = 'tpDolarUltimo';              // { valor, ts } del último valor bueno
const DOLAR_CADA_MS = 30 * 60 * 1000;           // refresco con la app abierta
const DOLAR_VOLVER_MS = 5 * 60 * 1000;          // al volver a la pestaña, si pasó esto
const DOLAR_MINIMO = 100;                       // menos que esto es un error de la API

let dolarBlue = null;
// Qué valor se está usando y de dónde salió: 'api' (recién consultado),
// 'guardado' (el último bueno, sin actualizar), 'manual' (⚙️ Ajustes) o null.
let dolarInfo = { valor: null, ts: 0, fuente: null, sinActualizar: false };
let _dolarUltIntento = 0;
let _dolarTimer = null;
let _dolarIniciado = false;
let _dolarEnCurso = null;

function dolarManualGuardado() {
  try { return parseInt(localStorage.getItem('dolarManual'), 10) || 0; } catch { return 0; }
}

// De la respuesta de dolarapi al dólar del local. 0 si no sirve.
function dolarDesdeApi(d) {
  const venta = Math.round(Number(d && d.venta) || 0);
  return venta >= DOLAR_MINIMO ? venta + DOLAR_RECARGO : 0;
}

function dolarGuardadoLeer() {
  try {
    const g = JSON.parse(localStorage.getItem(DOLAR_KEY) || 'null');
    if (g && Number(g.valor) >= DOLAR_MINIMO && Number(g.ts) > 0) return { valor: Number(g.valor), ts: Number(g.ts) };
  } catch {}
  return null;
}
function _dolarGuardar(valor, ts) {
  try { localStorage.setItem(DOLAR_KEY, JSON.stringify({ valor, ts })); } catch {}
}

// "16/12 14:05" en hora de Argentina
function dolarFechaHora(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  if (isNaN(d)) return '';
  const p = new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires',
    day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d);
  const v = t => (p.find(x => x.type === t) || {}).value || '';
  return `${v('day')}/${v('month')} ${v('hour')}:${v('minute')}`;
}

// El texto corto para mostrar al lado del valor
function dolarTexto(info) {
  const i = info || dolarInfo;
  if (!(i.valor > 0)) return 'Dólar no disponible';
  if (i.fuente === 'manual') return 'Dólar manual (⚙️ Ajustes)';
  if (i.sinActualizar) return `Dólar del ${dolarFechaHora(i.ts)}, sin actualizar`;
  return `Blue + $${DOLAR_RECARGO} · ${dolarFechaHora(i.ts)}`;
}

function _dolarSet(valor, ts, fuente, sinActualizar) {
  const antes = dolarBlue;
  const antesInfo = dolarInfo;
  dolarBlue = valor > 0 ? valor : null;
  dolarInfo = { valor: dolarBlue, ts: ts || 0, fuente: dolarBlue ? fuente : null, sinActualizar: !!sinActualizar };
  if (typeof renderSettingsPrices === 'function') { try { renderSettingsPrices(); } catch {} }
  const cambio = antes !== dolarBlue || antesInfo.fuente !== dolarInfo.fuente
    || antesInfo.sinActualizar !== dolarInfo.sinActualizar;
  if (cambio) {
    try {
      if (typeof window !== 'undefined' && window.dispatchEvent && typeof CustomEvent === 'function') {
        window.dispatchEvent(new CustomEvent('dolar-actualizado', { detail: Object.assign({}, dolarInfo) }));
      }
    } catch {}
  }
  return cambio;
}

// Consulta (o usa el manual / el guardado). Mismo nombre que tenía en app.js:
// lo llaman ⚙️ Ajustes ("volver al automático") y el arranque.
async function fetchDolarBlue() {
  if (_dolarEnCurso) return _dolarEnCurso;
  _dolarEnCurso = (async () => {
    _dolarUltIntento = Date.now();
    const manual = dolarManualGuardado();
    if (manual > 0) { _dolarSet(manual, Date.now(), 'manual', false); return dolarBlue; }
    let valor = 0;
    try {
      // no-store: que ni el navegador ni el service worker devuelvan uno viejo
      const r = await fetch(DOLAR_URL, { cache: 'no-store' });
      if (r && r.ok) valor = dolarDesdeApi(await r.json());
    } catch (e) { valor = 0; }
    if (valor > 0) {
      const ts = Date.now();
      _dolarGuardar(valor, ts);
      _dolarSet(valor, ts, 'api', false);
    } else {
      const g = dolarGuardadoLeer();
      if (g) _dolarSet(g.valor, g.ts, 'guardado', true);
      else _dolarSet(null, 0, null, false);
    }
    return dolarBlue;
  })();
  try { return await _dolarEnCurso; } finally { _dolarEnCurso = null; }
}

// El manual de ⚙️ Ajustes cambió (lo pusieron o lo sacaron)
function dolarManualAplicar(valor) {
  if (valor > 0) { _dolarSet(valor, Date.now(), 'manual', false); return Promise.resolve(dolarBlue); }
  return fetchDolarBlue();
}

function _dolarAlVolver() {
  if (typeof document !== 'undefined' && document.visibilityState && document.visibilityState !== 'visible') return;
  if (Date.now() - _dolarUltIntento > DOLAR_VOLVER_MS) fetchDolarBlue();
}

// Arranca una sola vez: consulta ya, cada 30 minutos y al volver a la pestaña
function dolarIniciar() {
  if (_dolarIniciado) return fetchDolarBlue();
  _dolarIniciado = true;
  // Mientras llega la respuesta, el último bueno (mejor que nada)
  const g = dolarGuardadoLeer();
  if (g && !dolarManualGuardado()) _dolarSet(g.valor, g.ts, 'guardado', Date.now() - g.ts > DOLAR_CADA_MS);
  _dolarTimer = setInterval(fetchDolarBlue, DOLAR_CADA_MS);
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('visibilitychange', _dolarAlVolver);
  }
  if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('focus', _dolarAlVolver);
  return fetchDolarBlue();
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { DOLAR_RECARGO, dolarDesdeApi, dolarFechaHora };
}
