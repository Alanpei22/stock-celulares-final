// ══════════════════════════════════════════════════════════════
//  🏧 RETIRO DE CAJA
//  ─────────────────────────────────────────────────────────────
//  La regla (Alan, 30/12): "lo único que quiero es que haya siempre menos de
//  $100.000 en la caja, pero si los $100.000 o más son billetes chicos hay que
//  dejarlos". En cada chequeo, con los billetes que se acaban de contar:
//   · menos de $100.000 → no se pide nada;
//   · $100.000 o más → hay que separar billetes GRANDES (de $10.000 para
//     arriba, primero los de $20.000) hasta que quede menos;
//   · los chicos no se tocan nunca, son el vuelto: si solo hay chicos no se
//     pide retiro, sumen lo que sumen.
//  (El 28 y 29/12 había dos montos, "tiene que quedar" y "obligar si hay más
//  de": confundían y con uno mal puesto dejaba $22.000. Quedó uno solo.)
//
//  Es OBLIGATORIO: la app queda trabada hasta anotarlo, aunque se recargue. Lo
//  anota el que contó, SIN el PIN: si lo pidiera y el dueño no está, el local
//  se queda sin caja. Queda quién fue y le llega a Alan por Telegram.
//
//  Se anota como "Retiro dueño": sale de la caja del día, no cuenta como
//  gasto y entra solo en la Caja Dueño / Billetera (cdSincronizarRetiros).
//
//  Sigue siendo A CIEGAS: la cuenta sale de lo que se CONTÓ, nunca de lo que
//  la app esperaba. El esperado se le muestra solo al dueño.
//  La cuenta (rtCuenta) no toca la pantalla: tests/test-retiro-caja.js
// ══════════════════════════════════════════════════════════════
'use strict';

const RT_MAXIMO = 100000;   // tiene que haber MENOS de esto. Se cambia en ⏰ Chequeo de caja; 0 = apagado
const RT_GRANDE = 10000;    // de acá para arriba es un billete grande
const _rtMaximo = () => (typeof CHQ_CFG !== 'undefined' && CHQ_CFG.maximo != null) ? Math.max(0, Number(CHQ_CFG.maximo) || 0) : RT_MAXIMO;

// Qué separar para que quede menos de `maximo`. billetes: { 20000: 3, … }.
// → { sacar, lista: [{ d, n }], quedan }. sacar 0 = no hace falta (o son chicos)
function rtCuenta(billetes, maximo) {
  const hay = Object.keys(billetes || {}).map(d => ({ d: Number(d), n: Math.max(0, Math.floor(Number(billetes[d]) || 0)) })).filter(x => x.d > 0);
  let quedan = hay.reduce((t, x) => t + x.d * x.n, 0), sacar = 0;
  const lista = [];
  if (maximo > 0) hay.filter(x => x.d >= RT_GRANDE).sort((a, b) => b.d - a.d).forEach(({ d, n }) => {
    // cuántos de estos hacen falta para quedar por DEBAJO del máximo
    const k = Math.min(n, quedan >= maximo ? Math.floor((quedan - maximo) / d) + 1 : 0);
    if (k > 0) { lista.push({ d, n: k }); sacar += d * k; quedan -= d * k; }
  });
  return { sacar, lista, quedan };
}

const _rtEmpleadosPueden = () => typeof CHQ_CFG !== 'undefined' && CHQ_CFG.retiroEmpleados === true;
const _rtDuenoYa = () => typeof _cajaIsOwner !== 'undefined' && !!_cajaIsOwner;
const _rtEmpleado = () => typeof tpEsEmpleado === 'function' && tpEsEmpleado();
const _rtNum = id => { const n = parseInt(String((document.getElementById(id) || {}).value || '').replace(/[^\d]/g, ''), 10); return n > 0 ? n : 0; };

let _rt = null;          // { hay, billetes, hora, dueno }
let _rtGuardando = false;

// ── Después de un chequeo (lo llama chequeo.js) ──────────────
function rtOfrecer({ contado, billetes, hora }) {
  if (_chqRetiroPendiente()) _chqSet(_CHQ_RETIRO, null);   // volvió a contar: vale este conteo
  if (!(rtCuenta(billetes, _rtMaximo()).sacar > 0)) return false;
  // Anotado en el aparato: recargar la página no lo saltea (chequeo.js lo
  // vuelve a mostrar, también en Stock y Reparaciones)
  _chqSet(_CHQ_RETIRO, { fecha: _chqHoy(), contado, billetes, hora });
  return rtPendienteMostrar();
}

// El retiro que falta hacer. true = está trabado por eso.
function rtPendienteMostrar() {
  let p = _chqRetiroPendiente();
  // Si el dueño subió el monto mientras tanto y ya no hace falta, se libera
  if (p && !(rtCuenta(p.billetes, _rtMaximo()).sacar > 0)) { _chqSet(_CHQ_RETIRO, null); p = null; }
  if (!p) { if (_rt && _rt.obligatorio && !_rtGuardando) _rtListo(); return false; }   // ya se hizo en otra ventana
  if (_rt && _rt.obligatorio && document.getElementById('rt-ov')) return true;
  _rt = { hay: p.contado, billetes: p.billetes, hora: p.hora, obligatorio: true };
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
    : `<p>Contaste <b>${fmt(_rt.hay)}</b>.${ob ? ` En la caja tiene que haber menos de ${fmt(_rtMaximo())}. Separá estos billetes y guardalos aparte para seguir usando la app.` : ''}</p>`}
    ${ob ? '' : `<label>¿Cuánto dejás en la caja?<input id="rt-queda" type="number" inputmode="numeric" value="${_rtMaximo() > 20000 ? _rtMaximo() - 20000 : ''}" placeholder="$" oninput="_rtCalcular()"></label>`}
    <div id="rt-res"></div>
    <button type="button" class="rt-ok" id="rt-si" onclick="rtConfirmar()">${ob ? 'Ya lo separé: anotar el retiro' : 'Anotar el retiro'}</button>
    ${ob ? '<button type="button" class="rt-no" onclick="rtRecontar()">Conté mal: contar de nuevo</button><button type="button" class="rt-no rt-chico" onclick="rtSaltear()">Soy el dueño: seguir sin retirar</button>'
      : '<button type="button" class="rt-no" onclick="rtCerrar()">Ahora no</button>'}
  </div>`;
  document.body.appendChild(ov);
  _rtCalcular();
}
function _rtDatos() {
  if (_rt.obligatorio) return Object.assign({ hay: _rt.hay, queda: _rtMaximo() }, rtCuenta(_rt.billetes, _rtMaximo()));
  const hay = _rtNum('rt-hay'), queda = _rtNum('rt-queda'), sacar = Math.max(0, hay - queda);
  return { hay, queda, sacar, lista: [], quedan: hay - sacar };
}
function _rtCalcular() {
  const el = document.getElementById('rt-res'), btn = document.getElementById('rt-si');
  if (!el || !_rt) return;
  const c = _rtDatos();
  if (btn) btn.disabled = !(c.sacar > 0);
  if (!(c.sacar > 0)) { el.innerHTML = `<p class="rt-nada">${c.hay > 0 ? `No hay nada para retirar: hay ${fmt(c.hay)} y dejás ${fmt(c.queda)}.` : 'Poné cuánto hay.'}</p>`; return; }
  el.innerHTML = `<div class="rt-sacar"><span>Separá</span><b>${fmt(c.sacar)}</b>
    ${c.lista.length ? `<ul>${c.lista.map(x => `<li><b>${x.n}</b> de $${x.d.toLocaleString('es-AR')}</li>`).join('')}</ul>` : ''}
    <small>Quedan ${fmt(c.quedan)} en la caja${_rt.obligatorio && c.quedan >= _rtMaximo() ? ', en billetes chicos para el vuelto' : ''}</small></div>`;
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
if (typeof module !== 'undefined') module.exports = { rtCuenta };
