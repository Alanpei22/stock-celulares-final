// ══════════════════════════════════════════════════════════════
//  💳 Varias formas de pago en la venta de un equipo
// ══════════════════════════════════════════════════════════════
// Alan (03/12): "tengo que hacer un ingreso de un equipo que me lo pagaron en
// 3 formas de pago diferentes, y además le tomé un equipo en parte de pago".
// La venta de equipo tenía UNA forma de pago (y el cobro común de la caja,
// dos). Ahora, abajo de "Forma de pago", se agregan las que hagan falta:
//
//   Forma de pago: [Efectivo ▾]  → se lleva lo que falta
//   ➕ Otra forma de pago
//     [Transferencia ▾] [$ 150.000] ✕
//     [MercadoPago   ▾] [$  80.000] ✕
//
// La primera se queda con lo que falta para completar lo cobrado (el total
// menos el equipo que dejó en parte de pago): así no hay que hacer la cuenta.
//
// Cómo se guarda (pvAplicar): con 1 o 2 formas, igual que siempre
// (metodoPago, y metodoPago2/monto2), para que nada cambie en las ventas de
// todos los días. Con 3 o más, además la lista en `pagos`, que leen los
// totales, el cierre, Getnet, los informes y Telegram (movPagos en utils.js).
//
// Está en los dos lugares donde se vende un equipo con canje: la caja
// ("Vender equipo · 🔄 canje") y Stock → Vender (Alan, 04/12: "que se pueda
// hacer lo mismo").
'use strict';

const PV_METODOS = ['Efectivo', 'Transferencia', 'MercadoPago', 'Tarjeta débito', 'Tarjeta crédito', 'Dólares'];
// En dólares: el billete y la transferencia en dólares (Alan, 16/12: "100
// en billete, 50 en transferencia de dólares y el resto en efectivo"). Se
// escriben en u$, se pasan a pesos con el dólar del día para la cuenta, y
// los u$ quedan guardados: NO entran a la caja de pesos ni a las
// transferencias en pesos (van aparte, como los dólares).
const PV_USD = ['Dólares', 'Transferencia USD'];
const pvEsUsd = m => PV_USD.includes(m);
let _pvExtra = [];          // [{ metodo, monto, usd? }] — las que se agregan a la principal
let _pvCtx = null;          // { selId, boxId, cobrado: () => número, metodos?, dolar?: () => número }

function _pvPlata(n) { return typeof fmt === 'function' ? fmt(n) : '$' + Math.round(Number(n) || 0).toLocaleString('es-AR'); }
function _pvEsc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

// Arranca de cero cada vez que se abre el formulario (o con las formas que
// ya tenía, al modificar un movimiento)
function pvMontar(ctx, iniciales) {
  _pvCtx = ctx || null;
  _pvExtra = (iniciales || []).map(x => ({ metodo: x.metodo, monto: Math.round(Number(x.monto) || 0), ...(Number(x.usd) > 0 ? { usd: Number(x.usd) } : {}) }));
  pvPintar();
}

// El dólar para pasar los u$ a pesos
function _pvDolar() {
  try { const d = _pvCtx && typeof _pvCtx.dolar === 'function' ? Number(_pvCtx.dolar()) : 0; if (d > 0) return d; } catch (e) {}
  if (typeof dolarBlue === 'number' && dolarBlue > 0) return dolarBlue;
  try { if (typeof getCurrentDolar === 'function') return Number(getCurrentDolar()) || 0; } catch (e) {}
  return 0;
}

function _pvMetodos() {
  const l = _pvCtx && Array.isArray(_pvCtx.metodos) && _pvCtx.metodos.length ? _pvCtx.metodos : PV_METODOS;
  return l.filter(Boolean);
}

function pvAgregar() {
  // El formulario puede acomodar algo antes (la caja: si arriba estaba
  // "Dólares", esos u$ pasan a una fila de abajo)
  if (_pvCtx && typeof _pvCtx.alAgregar === 'function') { try { _pvCtx.alAgregar(); } catch (e) {} }
  const usados = [_pvPrincipal(), ..._pvExtra.map(x => x.metodo)];
  const libre = _pvMetodos().find(m => !usados.includes(m) && m !== 'Dólares') || 'Transferencia';
  _pvExtra.push({ metodo: libre, monto: 0 });
  pvPintar();
  try {
    const inps = document.querySelectorAll('#' + _pvCtx.boxId + ' .pv-monto');
    const ult = inps[inps.length - 1];
    if (ult) ult.focus();
  } catch (e) {}
}

// Agrega una fila ya armada (la usa la caja al pasar los u$ de arriba abajo)
function pvAgregarFila(f) {
  const x = { metodo: f.metodo, monto: 0 };
  if (pvEsUsd(f.metodo)) { x.usd = Math.max(0, Number(f.usd) || 0); x.monto = Math.round(x.usd * _pvDolar()); }
  else x.monto = Math.max(0, Math.round(Number(f.monto) || 0));
  _pvExtra.push(x);
  pvPintar();
}

function pvQuitar(i) { _pvExtra.splice(i, 1); pvPintar(); }
// Al pasar de pesos a dólares (o al revés) cambia lo que se escribe: se repinta
function pvMetodo(i, v) {
  const x = _pvExtra[i]; if (!x) return;
  const cambia = pvEsUsd(x.metodo) !== pvEsUsd(v);
  x.metodo = v;
  if (cambia) { x.monto = 0; delete x.usd; pvPintar(); } else pvPintar(false);
}
function pvMonto(i, v) {
  const x = _pvExtra[i]; if (!x) return;
  const n = Math.max(0, Number(v) || 0);
  if (pvEsUsd(x.metodo)) { x.usd = n; x.monto = Math.round(n * _pvDolar()); }
  else x.monto = n;
  _pvResto();
  if (_pvCtx && typeof _pvCtx.alCambiar === 'function') { try { _pvCtx.alCambiar(_pvExtra.length); } catch (e) {} }
}

function _pvPrincipal() {
  const sel = _pvCtx && document.getElementById(_pvCtx.selId);
  return (sel && sel.value) || 'Efectivo';
}
function _pvCobrado() {
  try { return Math.max(0, Number(_pvCtx && _pvCtx.cobrado && _pvCtx.cobrado()) || 0); } catch (e) { return 0; }
}

// Repinta las filas (`todo` = false: solo el texto de lo que falta)
function pvPintar(todo = true) {
  const box = _pvCtx && typeof document !== 'undefined' && document.getElementById(_pvCtx.boxId);
  if (!box) return;
  if (todo) {
    // Cada monto con su "$" o "u$" adelante: se veía igual y no se sabía si
    // iba en pesos o en dólares (Alan, 16/12: "se ve todo raro")
    box.innerHTML = (_pvExtra.length ? `<div class="pv-tit">También pagó con:</div>` : '')
      + _pvExtra.map((x, i) => `<div class="pv-fila">
        <select class="precio-input fs pv-met" onchange="pvMetodo(${i}, this.value)">${_pvMetodos().map(m =>
          `<option${m === x.metodo ? ' selected' : ''}>${_pvEsc(m)}</option>`).join('')}</select>
        <label class="pv-cuanto${pvEsUsd(x.metodo) ? ' pv-cuanto--usd' : ''}"><span>${pvEsUsd(x.metodo) ? 'u$' : '$'}</span>
        <input class="precio-input fi pv-monto" type="number" inputmode="decimal" placeholder="${pvEsUsd(x.metodo) ? 'en dólares' : 'en pesos'}" value="${(pvEsUsd(x.metodo) ? x.usd : x.monto) || ''}"
               oninput="pvMonto(${i}, this.value)"></label>
        <button type="button" class="pv-x" title="Quitar" onclick="pvQuitar(${i})">✕</button>
      </div>`).join('')
      + `<button type="button" class="pv-mas" onclick="pvAgregar()">➕ ${_pvExtra.length ? 'Otra forma de pago más' : 'Pagó con otra forma de pago también'}</button>
         <div class="pv-resto" id="${_pvCtx.boxId}-resto"></div>`;
  }
  _pvResto();
  if (typeof _pvCtx.alCambiar === 'function') { try { _pvCtx.alCambiar(_pvExtra.length); } catch (e) {} }
}

function _pvResto() {
  const el = _pvCtx && typeof document !== 'undefined' && document.getElementById(_pvCtx.boxId + '-resto');
  if (!el) return;
  if (!_pvExtra.length) { el.textContent = ''; return; }
  const r = pvPagos();
  el.className = 'pv-resto' + (r.error ? ' pv-mal' : '');
  const usd = r.pagos.filter(p => pvEsUsd(p.metodo) && p.usd > 0);
  el.innerHTML = r.error ? '⚠️ ' + _pvEsc(r.error)
    : `Con <b>${_pvEsc(r.pagos[0].metodo)}</b>: ${_pvPlata(r.pagos[0].monto)} <small>(lo que falta)</small> · Total: ${_pvPlata(r.total)}`
      + (usd.length ? `<br><small>💲 ${usd.map(p => `${_pvEsc(p.metodo)} u$${p.usd.toLocaleString('es-AR')} = ${_pvPlata(p.monto)}`).join(' · ')} (dólar ${_pvPlata(_pvDolar())})</small>` : '');
}

// Las formas de pago de esta venta. La principal se lleva lo que falta.
// → { pagos: [{ metodo, monto }], total, error }
function pvPagos(cobrado, principal, extra) {
  const tot = Math.round(cobrado == null ? _pvCobrado() : Number(cobrado) || 0);
  const pri = principal || _pvPrincipal();
  const ext = (extra || _pvExtra).map(x => ({ metodo: x.metodo, monto: Math.round(Number(x.monto) || 0), ...(Number(x.usd) > 0 ? { usd: Number(x.usd) } : {}) }));
  if (ext.some(x => pvEsUsd(x.metodo) && x.usd > 0 && !(x.monto > 0))) return { pagos: [{ metodo: pri, monto: tot }], total: tot, error: 'No hay dólar cargado para pasar los u$ a pesos' };
  if (ext.some(x => !(x.monto > 0))) return { pagos: [{ metodo: pri, monto: tot }], total: tot, error: 'Poné cuánto pagó con cada forma de pago (o quitá la que sobra)' };
  // La principal se lleva "lo que falta", en pesos: no puede ser en dólares
  if (ext.length && pvEsUsd(pri)) return { pagos: [{ metodo: pri, monto: tot }], total: tot, error: `Arriba elegí la forma en pesos que se lleva lo que falta (Efectivo, Transferencia…). ${pri} se agrega abajo, en u$` };
  const suma = ext.reduce((s, x) => s + x.monto, 0);
  // Con dólares, las de abajo pueden cubrir todo (todo en u$ billete +
  // transferencia en u$): la de arriba queda en $0. Sin dólares no: ahí se
  // elige esa forma arriba y listo.
  const todoUsd = ext.some(x => pvEsUsd(x.metodo)) && suma === tot;
  if (ext.length && suma >= tot && !todoUsd) return { pagos: [{ metodo: pri, monto: tot }], total: tot, error: `Las otras formas suman ${_pvPlata(suma)} y se cobra ${_pvPlata(tot)}: con ${pri} no queda nada. Revisá los montos` };
  // La misma forma dos veces: se juntan
  const lista = [{ metodo: pri, monto: tot - suma }];
  ext.forEach(x => { const ya = lista.find(p => p.metodo === x.metodo); if (ya) { ya.monto += x.monto; if (x.usd) ya.usd = (ya.usd || 0) + x.usd; } else lista.push({ ...x }); });
  return { pagos: lista, total: tot, error: '' };
}

// Lo anota en el movimiento de la caja
function pvAplicar(data, pagos) {
  const l = (pagos || []).filter(p => p && p.monto > 0);
  if (!l.length) return data;
  data.metodoPago = l[0].metodo;
  delete data.metodoPago2; delete data.monto2; delete data.pagos;
  // Con dólares adentro va siempre la lista: es la que guarda los u$
  const hayUsd = l.some(p => pvEsUsd(p.metodo));
  if (l.length === 2 && !hayUsd) { data.metodoPago2 = l[1].metodo; data.monto2 = l[1].monto; }
  if (l.length >= 3 || hayUsd) data.pagos = l.map(p => ({ metodo: p.metodo, monto: p.monto, ...(p.usd > 0 ? { usd: p.usd } : {}) }));
  // Todo en billetes de dólar: además como siempre (montoUSD), así lo leen
  // los lugares que miran solo eso
  if (l.length === 1 && l[0].metodo === 'Dólares' && l[0].usd > 0) data.montoUSD = l[0].usd;
  return data;
}

// "Efectivo $100.000 + Transferencia $50.000 + MercadoPago $30.000"
function pvTexto(pagos) {
  const l = (pagos || []).filter(p => p && p.monto > 0);
  if (l.length <= 1) return l.length ? l[0].metodo : '';
  return l.map(p => `${p.metodo} ${pvEsUsd(p.metodo) && p.usd > 0 ? 'u$' + p.usd.toLocaleString('es-AR') : _pvPlata(p.monto)}`).join(' + ');
}

function pvHayVarias() { return _pvExtra.length > 0; }
// ¿Las formas de pago que están cargadas son de este formulario? (en la caja
// hay dos: el cobro común y la venta de equipo)
function pvEs(boxId) { return !!(_pvCtx && _pvCtx.boxId === boxId); }
