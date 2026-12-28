// ══════════════════════════════════════════════════════════════
//  🏧 RETIRO DEJANDO $TANTO EN LA CAJA
//  ─────────────────────────────────────────────────────────────
//  Alan (28/12): "sumar la opción de hacer un retiro para que haya tanto
//  dinero en la caja del local". Se elige una vez cuánto tiene que QUEDAR
//  (⏰ Chequeo de caja → "Tiene que quedar en la caja") y la app dice cuánto
//  hay que separar:
//   · después de cada chequeo, con los billetes que se acaban de contar;
//   · o cuando se quiera, desde el menú (Arqueo y chequeos → 🏧 Retiro).
//
//  Se anota como "Retiro dueño": sale de la caja del día, no cuenta como
//  gasto y entra solo en la Caja Dueño / Billetera (cdSincronizarRetiros).
//
//  Sigue siendo A CIEGAS: la cuenta sale de lo que se CONTÓ, nunca de lo que
//  la app esperaba. El esperado se le muestra solo al dueño.
//  Las cuentas (rtBilletes, rtCuenta) no tocan la pantalla: tests/test-retiro-caja.js
// ══════════════════════════════════════════════════════════════
'use strict';

const RT_MINIMO = 1000;   // por menos de esto no se molesta a nadie

// Qué billetes separar para llegar a `sacar` SIN pasarse, con los que hay.
// Primero los grandes: en la caja quedan los chicos, que sirven para el vuelto.
function rtBilletes(billetes, sacar) {
  let resta = Math.max(0, Math.round(Number(sacar) || 0)), total = 0;
  const lista = [];
  Object.keys(billetes || {}).map(Number).filter(d => d > 0).sort((a, b) => b - a).forEach(d => {
    const n = Math.min(Math.max(0, Number(billetes[d]) || 0), Math.floor(resta / d));
    if (n > 0) { lista.push({ d, n }); resta -= n * d; total += n * d; }
  });
  return { total, lista };
}
// hay: el efectivo que hay. queda: el que tiene que quedar. billetes (opcional):
// si se contó, el retiro sale justo con esos billetes.
function rtCuenta({ hay, queda, billetes }) {
  hay = Math.max(0, Math.round(Number(hay) || 0));
  queda = Math.max(0, Math.round(Number(queda) || 0));
  const sobra = Math.max(0, hay - queda);
  if (!billetes) return { sobra, sacar: sobra, lista: [], quedan: hay - sobra };
  const b = rtBilletes(billetes, sobra);
  return { sobra, sacar: b.total, lista: b.lista, quedan: hay - b.total };
}

const _rtFondo = () => (typeof CHQ_CFG !== 'undefined' && Number(CHQ_CFG.fondo)) || 0;
const _rtEmpleadosPueden = () => typeof CHQ_CFG !== 'undefined' && CHQ_CFG.retiroEmpleados === true;
const _rtDuenoYa = () => typeof _cajaIsOwner !== 'undefined' && !!_cajaIsOwner;
const _rtEmpleado = () => typeof tpEsEmpleado === 'function' && tpEsEmpleado();
const _rtNum = id => { const n = parseInt(String((document.getElementById(id) || {}).value || '').replace(/[^\d]/g, ''), 10); return n > 0 ? n : 0; };

let _rt = null;          // { hay, billetes, hora, dueno }
let _rtGuardando = false;

// ── Después de un chequeo (lo llama chequeo.js) ──────────────
function rtOfrecer({ contado, billetes, hora }) {
  const fondo = _rtFondo();
  if (!(fondo > 0) || rtCuenta({ hay: contado, queda: fondo, billetes }).sacar < RT_MINIMO) return false;
  // Una cuenta de empleado sin permiso no puede hacer nada con esto: no se le
  // muestra (al dueño le llega igual en el aviso de Telegram del chequeo)
  if (_rtEmpleado() && !_rtEmpleadosPueden()) return false;
  _rt = { hay: contado, billetes, hora };
  _rtPintar();
  return true;
}

// ── Cuando se quiera (menú de la caja) ───────────────────────
function rtAbrir(duenoOk) {
  if (typeof closeSheet === 'function') closeSheet();
  const dueno = _rtDuenoYa() || duenoOk === true;
  if (!dueno && !_rtEmpleadosPueden()) { requireCajaOwnerPin(() => rtAbrir(true), '🏧 Retiro de caja: PIN de dueño'); return; }
  if (typeof currentDate !== 'undefined' && typeof _todayAR === 'function' && currentDate !== _todayAR()) { toast('Estás mirando otro día. Volvé a Hoy para hacer el retiro', 'error'); return; }
  // Lo que la app calcula que hay: solo para el dueño. Otro tiene que contar.
  _rt = { hay: dueno && typeof _getCierreEsperado === 'function' ? Math.max(0, Math.round(_getCierreEsperado())) : 0, billetes: null, hora: '', dueno, aMano: true };
  _rtPintar();
}

function rtCerrar() { document.getElementById('rt-ov')?.remove(); _rt = null; }

function _rtPintar() {
  _rtEstilos();
  document.getElementById('rt-ov')?.remove();
  const ov = document.createElement('div');
  ov.id = 'rt-ov';
  ov.innerHTML = `<div class="rt-box">
    <div class="rt-hd"><b>🏧 Retiro de caja</b><button type="button" onclick="rtCerrar()" aria-label="Cerrar">✕</button></div>
    ${_rt.aMano ? `<label>¿Cuánto efectivo hay ahora?<input id="rt-hay" type="number" inputmode="numeric" value="${_rt.hay || ''}" placeholder="$" oninput="_rtCalcular()"></label>
      ${_rt.dueno ? '<small>Es lo que calcula la app. Si contaste otra cosa, corregilo.</small>' : '<small>Contalo y ponelo acá.</small>'}`
    : `<p>Contaste <b>${fmt(_rt.hay)}</b>.</p>`}
    <label>Tiene que quedar en la caja<input id="rt-queda" type="number" inputmode="numeric" value="${_rtFondo() || ''}" placeholder="$" oninput="_rtCalcular()"></label>
    <div id="rt-res"></div>
    <button type="button" class="rt-ok" id="rt-si" onclick="rtConfirmar()">Anotar el retiro</button>
    <button type="button" class="rt-no" onclick="rtCerrar()">Ahora no</button>
  </div>`;
  document.body.appendChild(ov);
  _rtCalcular();
}
function _rtDatos() {
  const hay = _rt.aMano ? _rtNum('rt-hay') : _rt.hay;
  const queda = _rtNum('rt-queda');
  return Object.assign({ hay, queda }, rtCuenta({ hay, queda, billetes: _rt.billetes }));
}
function _rtCalcular() {
  const el = document.getElementById('rt-res'), btn = document.getElementById('rt-si');
  if (!el || !_rt) return;
  const c = _rtDatos();
  if (btn) btn.disabled = !(c.sacar > 0);
  if (!(c.sacar > 0)) { el.innerHTML = `<p class="rt-nada">${c.hay > 0 ? `No hay nada para retirar: ${c.sobra > 0 ? 'con estos billetes no se puede separar sin dejar de menos' : 'hay ' + fmt(c.hay) + ' y tienen que quedar ' + fmt(c.queda)}.` : 'Poné cuánto hay.'}</p>`; return; }
  el.innerHTML = `<div class="rt-sacar"><span>Separá</span><b>${fmt(c.sacar)}</b>
    ${c.lista.length ? `<ul>${c.lista.map(x => `<li><b>${x.n}</b> de $${x.d.toLocaleString('es-AR')}</li>`).join('')}</ul>` : ''}
    <small>Quedan ${fmt(c.quedan)} en la caja</small></div>`;
}

function rtConfirmar(duenoOk) {
  if (!_rt || _rtGuardando) return;
  const c = _rtDatos();
  if (!(c.sacar > 0)) return;
  if (!(_rtDuenoYa() || _rt.dueno || duenoOk === true)) {
    if (!_rtEmpleadosPueden()) { requireCajaOwnerPin(() => rtConfirmar(true), `🏧 Retirar ${fmt(c.sacar)}: PIN de dueño`); return; }
    // Las reglas piden el permiso de gastos para sacar plata de la caja
    if (typeof tpFrenar === 'function' && tpFrenar('gastos', 'anotar retiros')) return;
  }
  return _rtGuardar(c);
}

async function _rtGuardar(c) {
  _rtGuardando = true;
  const btn = document.getElementById('rt-si');
  if (btn) { btn.disabled = true; btn.textContent = 'Anotando…'; }
  const hora = _rt.hora;
  const quien = localStorage.getItem('cajaVendedor') || (typeof ARQUEO !== 'undefined' && ARQUEO && ARQUEO.vendedor) || '';
  try {
    await db.collection('caja_movimientos').add({
      tipo: 'egreso', categoria: 'Retiro dueño', monto: c.sacar, metodoPago: 'Efectivo',
      descripcion: `Retiro${hora ? ' en el chequeo de las ' + hora : ''} — quedan ${fmt(c.quedan)} en la caja`,
      fecha: _todayAR(), createdAt: new Date().toISOString(), retiroQuedan: c.quedan,
      vendedor: quien || null, _sourceDevice: (typeof getDeviceId === 'function') ? getDeviceId() : null,
      ...(typeof tpFirma === 'function' ? tpFirma() : {}),
    });
  } catch (e) {
    console.error('retiro de caja:', e && e.code);
    toast('No se pudo anotar el retiro. Probá de nuevo', 'error');
    if (btn) { btn.disabled = false; btn.textContent = 'Anotar el retiro'; }
    _rtGuardando = false;
    return;
  }
  _rtGuardando = false;
  if (typeof tgNotify === 'function') {
    const firma = (typeof tpFirma === 'function' && tpFirma().cargadoPor) || quien;
    tgNotify(`🏧 <b>Retiro ${tgMonto(c.sacar)}</b> · quedan ${tgMonto(c.quedan)} en la caja\n${hora ? 'En el chequeo de las ' + hora + '\n' : ''}${firma ? '👤 ' + esc(firma) + ' · ' : ''}🕐 ${tgHora()}`);
  }
  rtCerrar();
  toast(`🏧 Retiro anotado: ${fmt(c.sacar)}. Quedan ${fmt(c.quedan)}`, 'success');
}

function _rtEstilos() {
  if (document.getElementById('rt-css')) return;
  const s = document.createElement('style');
  s.id = 'rt-css';
  // Por debajo del cartel del PIN de dueño, que se abre encima
  s.textContent = `
  #rt-ov{position:fixed;inset:0;z-index:900;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:16px}
  .rt-box{background:var(--card,#fff);color:var(--t1,#1a1a1a);border-radius:18px;padding:16px;width:min(400px,100%);max-height:90vh;overflow:auto;font-size:15px;line-height:1.4}
  .rt-hd{display:flex;justify-content:space-between;align-items:center;font-size:17px;margin-bottom:8px}
  .rt-hd button{border:0;background:transparent;color:inherit;font-size:18px;width:44px;height:44px;cursor:pointer}
  .rt-box label{display:block;font-size:13px;font-weight:700;margin-top:12px}
  .rt-box input{display:block;width:100%;box-sizing:border-box;margin-top:5px;padding:12px;border-radius:12px;border:1px solid rgba(128,128,128,.45);background:transparent;color:inherit;font-size:20px;font-weight:700}
  .rt-box small{font-size:13px;color:var(--t3,#777)}
  .rt-sacar{margin-top:14px;padding:14px;border-radius:14px;background:rgba(128,128,128,.12);text-align:center}
  .rt-sacar>span{display:block;font-size:13px}.rt-sacar>b{display:block;font-size:30px;line-height:1.15}
  .rt-sacar ul{list-style:none;padding:0;margin:8px 0;display:flex;flex-wrap:wrap;gap:6px;justify-content:center}
  .rt-sacar li{padding:5px 10px;border-radius:999px;background:var(--card,#fff);font-size:14px}
  .rt-nada{margin:14px 0 0;color:var(--t3,#777)}
  .rt-ok,.rt-no{width:100%;min-height:48px;border-radius:12px;font-weight:800;font-size:15px;cursor:pointer;margin-top:12px;font-family:inherit}
  .rt-ok{border:0;background:var(--t1,#1a1a1a);color:var(--card,#fff)}.rt-ok:disabled{opacity:.4}
  .rt-no{border:0;background:transparent;color:inherit;margin-top:4px}`;
  document.head.appendChild(s);
}
if (typeof module !== 'undefined') module.exports = { rtBilletes, rtCuenta };
