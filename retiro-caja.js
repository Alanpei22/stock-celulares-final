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
//  Y es OBLIGATORIO si al contar hay más de $200.000 (Alan, 29/12: "si hay más
//  de $200.000 en efectivo de caja, obligues a hacer retiro en cada chequeo").
//  Ahí la app queda trabada hasta anotarlo, aunque se recargue la página. Lo
//  anota el que contó, SIN el PIN: si lo pidiera y el dueño no está, el local
//  se queda sin caja. Queda quién fue y le llega a Alan por Telegram.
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

// Más de esto en la caja = retiro obligatorio. Sin configurar vale 200.000; en 0, apagado
const RT_TOPE = 200000;
const _rtTope = () => (typeof CHQ_CFG !== 'undefined' && CHQ_CFG.tope != null) ? Math.max(0, Number(CHQ_CFG.tope) || 0) : RT_TOPE;
// ¿Hay que retirar sí o sí? → cuánto tiene que quedar, o null. Pura.
function rtObligatorio(contado, tope, fondo) {
  if (!(tope > 0) || !(contado > tope)) return null;
  return fondo > 0 ? Math.min(fondo, tope) : tope;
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
  if (_chqRetiroPendiente()) _chqSet(_CHQ_RETIRO, null);   // volvió a contar: vale este conteo
  const fondo = _rtFondo();
  const queda = rtObligatorio(contado, _rtTope(), fondo);
  if (queda !== null && rtCuenta({ hay: contado, queda, billetes }).sacar >= RT_MINIMO) {
    // Anotado en el aparato: recargar la página no lo saltea (chequeo.js lo
    // vuelve a mostrar, también en Stock y Reparaciones)
    _chqSet(_CHQ_RETIRO, { fecha: _chqHoy(), contado, billetes, hora, queda });
    rtPendienteMostrar();
    return true;
  }
  if (!(fondo > 0) || rtCuenta({ hay: contado, queda: fondo, billetes }).sacar < RT_MINIMO) return false;
  // Una cuenta de empleado sin permiso no puede hacer nada con esto: no se le
  // muestra (al dueño le llega igual en el aviso de Telegram del chequeo)
  if (_rtEmpleado() && !_rtEmpleadosPueden()) return false;
  _rt = { hay: contado, billetes, hora };
  _rtPintar();
  return true;
}

// El retiro obligatorio que falta hacer. true = está trabado por eso.
function rtPendienteMostrar() {
  const p = _chqRetiroPendiente();
  if (!p) { if (_rt && _rt.obligatorio && !_rtGuardando) _rtListo(); return false; }   // ya se hizo en otra ventana
  if (_rt && _rt.obligatorio && document.getElementById('rt-ov')) return true;
  _rt = { hay: p.contado, billetes: p.billetes, hora: p.hora, queda: p.queda, obligatorio: true };
  _rtPintar();
  return true;
}
function _rtListo() {
  if (_rt && _rt.obligatorio) {
    if (_chqRetiroPendiente()) _chqSet(_CHQ_RETIRO, null);
    document.body.style.overflow = '';
    document.body.classList.remove('chq-trabado');
  }
  rtCerrar();
}
// Un billete mal cargado no puede obligar a sacar plata que no está
function rtRecontar() {
  const hora = _rt && _rt.hora;
  if (!hora || !confirm('¿Contar de nuevo? Al dueño le llega también el conteo nuevo.')) return;
  // Queda pendiente hasta que termine de contar: recargar en el medio no lo saltea
  rtCerrar();
  _chqTrabar(hora, false, true);   // recuento: su propio conteo ya figura como hecho
}
function rtSaltear() {
  requireCajaOwnerPin(() => { _rtListo(); toast('Seguís sin hacer el retiro', 'info'); }, '🏧 Seguir sin hacer el retiro: PIN de dueño');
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
  const ob = !!_rt.obligatorio;
  if (ob) { ov.className = 'rt-ob'; document.body.style.overflow = 'hidden'; document.body.classList.add('chq-trabado'); }
  ov.innerHTML = `<div class="rt-box">
    <div class="rt-hd"><b>🏧 ${ob ? 'Hay que hacer un retiro' : 'Retiro de caja'}</b>${ob ? '' : '<button type="button" onclick="rtCerrar()" aria-label="Cerrar">✕</button>'}</div>
    ${_rt.aMano ? `<label>¿Cuánto efectivo hay ahora?<input id="rt-hay" type="number" inputmode="numeric" value="${_rt.hay || ''}" placeholder="$" oninput="_rtCalcular()"></label>
      ${_rt.dueno ? '<small>Es lo que calcula la app. Si contaste otra cosa, corregilo.</small>' : '<small>Contalo y ponelo acá.</small>'}`
    : `<p>Contaste <b>${fmt(_rt.hay)}</b>.${ob ? ' Es mucha plata para dejar en la caja. Separá esto y guardalo aparte para seguir usando la app.' : ''}</p>`}
    ${ob ? '' : `<label>Tiene que quedar en la caja<input id="rt-queda" type="number" inputmode="numeric" value="${_rtFondo() || ''}" placeholder="$" oninput="_rtCalcular()"></label>`}
    <div id="rt-res"></div>
    <button type="button" class="rt-ok" id="rt-si" onclick="rtConfirmar()">${ob ? 'Ya lo separé: anotar el retiro' : 'Anotar el retiro'}</button>
    ${ob ? '<button type="button" class="rt-no" onclick="rtRecontar()">Conté mal: contar de nuevo</button><button type="button" class="rt-no rt-chico" onclick="rtSaltear()">Soy el dueño: seguir sin retirar</button>'
      : '<button type="button" class="rt-no" onclick="rtCerrar()">Ahora no</button>'}
  </div>`;
  document.body.appendChild(ov);
  _rtCalcular();
}
function _rtDatos() {
  const hay = _rt.aMano ? _rtNum('rt-hay') : _rt.hay;
  const queda = _rt.obligatorio ? _rt.queda : _rtNum('rt-queda');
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
  // Con la caja abierta en dos ventanas, que no se anote dos veces
  if (_rt.obligatorio && !_chqRetiroPendiente()) { _rtListo(); return; }
  const c = _rtDatos();
  if (!(c.sacar > 0)) return;
  if (!_rt.obligatorio && !(_rtDuenoYa() || _rt.dueno || duenoOk === true)) {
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
  const hora = _rt.hora, obligatorio = !!_rt.obligatorio;
  const quien = localStorage.getItem('cajaVendedor') || (typeof ARQUEO !== 'undefined' && ARQUEO && ARQUEO.vendedor) || '';
  try {
    const guardar = db.collection('caja_movimientos').add({
      tipo: 'egreso', categoria: 'Retiro dueño', monto: c.sacar, metodoPago: 'Efectivo',
      descripcion: `Retiro${hora ? ' en el chequeo de las ' + hora : ''} — quedan ${fmt(c.quedan)} en la caja`,
      fecha: _todayAR(), createdAt: new Date().toISOString(), retiroQuedan: c.quedan,
      vendedor: quien || null, _sourceDevice: (typeof getDeviceId === 'function') ? getDeviceId() : null,
      ...(obligatorio ? { retiroObligatorio: true } : {}),
      ...(typeof tpFirma === 'function' ? tpFirma() : {}),
    });
    // Sin internet Firestore lo deja en cola y no contesta: a los 10 segundos
    // se sigue igual (reintentar lo anotaría dos veces)
    await Promise.race([guardar, new Promise(r => setTimeout(r, 10e3))]);
    guardar.catch(e => console.error('retiro de caja (en cola):', e && e.code));
  } catch (e) {
    console.error('retiro de caja:', e && e.code);
    if (obligatorio && e && e.code === 'permission-denied') {
      // Su cuenta no puede anotar gastos: trabarle el mostrador no arregla nada
      if (typeof tgNotify === 'function') tgNotify(`⚠️ <b>Falta un retiro de ${tgMonto(c.sacar)}</b>\nEn el chequeo de las ${hora} había ${tgMonto(c.hay)}, pero la cuenta que contó no tiene permiso para anotarlo (👥 Empleados → 🔐 Gastos). 🕐 ${tgHora()}`);
      _rtGuardando = false;
      _rtListo();
      toast('Tu cuenta no puede anotar retiros. Ya le avisamos al dueño', 'error');
      return;
    }
    toast('No se pudo anotar el retiro. Probá de nuevo', 'error');
    if (btn) { btn.disabled = false; btn.textContent = 'Probar de nuevo'; }
    _rtGuardando = false;
    return;
  }
  _rtGuardando = false;
  if (typeof tgNotify === 'function') {
    const firma = (typeof tpFirma === 'function' && tpFirma().cargadoPor) || quien;
    tgNotify(`🏧 <b>Retiro${obligatorio ? ' obligatorio' : ''} ${tgMonto(c.sacar)}</b> · quedan ${tgMonto(c.quedan)} en la caja\n${hora ? 'En el chequeo de las ' + hora + '\n' : ''}${firma ? '👤 ' + esc(firma) + ' · ' : ''}🕐 ${tgHora()}`);
  }
  _rtListo();
  toast(`🏧 Retiro anotado: ${fmt(c.sacar)}. Quedan ${fmt(c.quedan)}`, 'success');
}

function _rtEstilos() {
  if (document.getElementById('rt-css')) return;
  const s = document.createElement('style');
  s.id = 'rt-css';
  // Por debajo del cartel del PIN de dueño, que se abre encima
  s.textContent = `
  #rt-ov{position:fixed;inset:0;z-index:900;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:16px}
  #rt-ov.rt-ob{z-index:99990;background:rgba(10,12,15,.88)}
  .rt-chico{font-size:13px!important;font-weight:600!important;text-decoration:underline;margin-top:0!important}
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
if (typeof module !== 'undefined') module.exports = { rtBilletes, rtCuenta, rtObligatorio };
