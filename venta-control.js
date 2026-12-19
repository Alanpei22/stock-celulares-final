// ══════════════════════════════════════════════════════════════
//  venta-control.js — que la venta de un equipo no se escape del stock,
//  de la caja ni de las ganancias
// ══════════════════════════════════════════════════════════════
//  Alan (19/12) eligió "las 4" de esta lista:
//
//  1) La caja no deja vender "escrito a mano" un equipo que está en stock.
//     Al escribir el IMEI o el modelo en 🧾 Venta de equipo, propone los del
//     stock ("¿Es este?"). Si no es ninguno, el equipo se da de alta y se
//     vende en el mismo paso: queda en el registro de vendidos. Antes la
//     plata entraba y el equipo seguía "a la venta" (lo que encontró el
//     🔎 cruce de ventas del 18/12).
//  2) "Registrar en caja" destildado pide el motivo, avisa al dueño por
//     Telegram y queda anotado en el equipo. Antes, si alguien la destildaba
//     (y en Stock la casilla quedaba así para la venta siguiente), el equipo
//     salía vendido y la plata no aparecía en la caja.
//  3) (caja.js, saveMov) Modificar en la caja una venta de equipo corrige
//     también el equipo: precio cobrado, forma de pago y comprador.
//  4) El costo: al cargar un equipo en modo dueño sin costo, pregunta; al
//     venderlo, si sigue sin costo y el que vende es el dueño, lo pide (si
//     no, la ganancia de esa venta queda "sin costo" en las estadísticas).
//
//  Lo cargan index.html (Stock) y caja.html.
// ══════════════════════════════════════════════════════════════
'use strict';

const _vcDig = s => String(s == null ? '' : s).replace(/\D/g, '');
const _vcEsc = s => (typeof esc === 'function') ? esc(s) : String(s == null ? '' : s);
function _vcNombre(p) {
  const marca = (typeof marcaCanon === 'function') ? marcaCanon(p.marca) : String(p.marca || '').trim();
  const repite = marca && String(p.modelo || '').toLowerCase().startsWith(marca.toLowerCase());
  return [repite ? '' : marca, p.modelo, p.almacenamiento, p.color].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim() || '(sin nombre)';
}

// ══ 1) ¿Lo que se escribió es un equipo del stock? ══════════════
// datos: { imei, marca, modelo, almacenamiento }. Devuelve los candidatos:
// por IMEI (entero, o el final de 5+ números si hay uno solo) o por modelo.
function vcCandidatos(datos, stock) {
  const en = (stock || []).filter(p => p && p.id && !p.vendido);
  const imei = _vcDig(datos && datos.imei);
  if (imei.length >= 5) {
    const igual = en.filter(p => [p.imei, p.imei2].some(i => _vcDig(i) === imei));
    if (igual.length) return { porImei: true, lista: igual };
    if (imei.length < 15) {
      const fin = en.filter(p => [p.imei, p.imei2].some(i => _vcDig(i).length >= imei.length && _vcDig(i).endsWith(imei)));
      if (fin.length === 1) return { porImei: true, lista: fin };
    }
  }
  const modelo = String((datos && datos.modelo) || '').trim();
  if (!modelo || typeof cvxModeloCoincide !== 'function') return { porImei: false, lista: [] };
  const nombre = [datos.marca, modelo, datos.almacenamiento].filter(Boolean).join(' ');
  return { porImei: false, lista: en.filter(p => cvxModeloCoincide(nombre, p)) };
}

// ── En 🧾 Venta de equipo de la caja ──
let _vcOtro = false;          // tocó "No es ninguno: es otro equipo"
function _vcCajaStock() { return (typeof CAJA_STOCK !== 'undefined' && Array.isArray(CAJA_STOCK)) ? CAJA_STOCK : []; }
function _vcVal(id) { const el = document.getElementById(id); return el ? String(el.value || '').trim() : ''; }
function _vcDatosForm() {
  return { imei: _vcVal('ve-imei'), marca: _vcVal('ve-marca'), modelo: _vcVal('ve-modelo'), almacenamiento: _vcVal('ve-capacidad') };
}

// Al abrir el formulario: escucha lo que se escribe y limpia lo anterior
function vcVentaMontar() {
  _vcOtro = false;
  const box = document.getElementById('ve-sugeridos');
  if (box) { box.innerHTML = ''; box.classList.add('hidden'); }
  ['ve-imei', 've-marca', 've-modelo', 've-capacidad'].forEach(id => {
    const el = document.getElementById(id);
    if (el && !el._vcOido) { el.addEventListener('input', () => vcSugerir()); el._vcOido = true; }
  });
}

// Pinta "¿Es alguno de estos?" debajo del IMEI. fuerte = al querer vender.
function vcSugerir(fuerte) {
  const box = document.getElementById('ve-sugeridos');
  if (!box) return { lista: [] };
  // Ya está elegido del stock, o dijo que es otro: nada que proponer
  if ((typeof _veStockId !== 'undefined' && _veStockId) || (_vcOtro && !fuerte)) { box.classList.add('hidden'); box.innerHTML = ''; return { lista: [] }; }
  const r = vcCandidatos(_vcDatosForm(), _vcCajaStock());
  if (!r.lista.length) { box.classList.add('hidden'); box.innerHTML = ''; return r; }
  const lista = r.lista.slice(0, 6);
  box.innerHTML = `<div class="vc-sug${fuerte ? ' vc-sug--fuerte' : ''}">
    <b>${r.porImei ? '🔑 Ese IMEI es de un equipo del stock' : `📱 Hay ${r.lista.length === 1 ? 'uno así' : r.lista.length + ' así'} en el stock`}: ¿es ${r.lista.length === 1 ? 'este' : 'alguno de estos'}?</b>
    ${lista.map(p => `<button type="button" class="vc-sug-eq" onclick="vcElegir('${_vcEsc(p.id)}')">
        <span>${_vcEsc(_vcNombre(p))}</span>
        <small>${_vcEsc([p.estado, p.imei ? 'IMEI …' + String(p.imei).slice(-5) : '', p.precio ? '$' + Number(p.precio).toLocaleString('es-AR') : '', p.ubicacion].filter(Boolean).join(' · '))}</small>
      </button>`).join('')}
    ${r.lista.length > lista.length ? `<small>… y ${r.lista.length - lista.length} más: escribí el IMEI para encontrarlo.</small>` : ''}
    ${r.porImei ? '' : `<button type="button" class="vc-sug-otro" onclick="vcEsOtro()">No es ninguno: es otro equipo (se carga al stock y se vende)</button>`}
  </div>`;
  box.classList.remove('hidden');
  return r;
}

// "Es este": la venta queda atada a ese equipo, con sus datos
function vcElegir(id) {
  const p = _vcCajaStock().find(x => x.id === id);
  if (!p) return;
  // Un usado de canje: espera, IMEI consultado y bloqueado (canje.js)
  if (typeof canjeAntesDeVender === 'function' && !canjeAntesDeVender(p)) return;
  if (typeof _veElegirStock === 'function') _veElegirStock(p);
  const box = document.getElementById('ve-sugeridos');
  if (box) { box.classList.add('hidden'); box.innerHTML = ''; }
  if (typeof toast === 'function') toast(`📱 ${_vcNombre(p)}: se descuenta del stock al vender`, 'success');
}
function vcEsOtro() {
  _vcOtro = true;
  const box = document.getElementById('ve-sugeridos');
  if (box) { box.classList.add('hidden'); box.innerHTML = ''; }
}

// Al tocar "Vender": si lo escrito es un equipo del stock, hay que elegirlo.
// Devuelve true si se puede seguir.
function vcPuedeVender() {
  if (typeof _veStockId !== 'undefined' && _veStockId) return true;
  // Sin la lista del stock todavía no se sabe si está: se espera (si no, se
  // podría cargar repetido un equipo que ya estaba). Sin conexión ('error')
  // no se traba la venta.
  if (typeof _cajaStockEstado !== 'undefined' && _cajaStockEstado !== 'ok' && _cajaStockEstado !== 'error') {
    if (typeof toast === 'function') toast('Cargando la lista de equipos del stock… probá de nuevo en un segundo', 'info');
    return false;
  }
  const r = vcCandidatos(_vcDatosForm(), _vcCajaStock());
  if (!r.lista.length) return true;
  // El mismo IMEI no puede ser "otro equipo"; por modelo sí, si lo dijo
  if (!r.porImei && _vcOtro) return true;
  vcSugerir(true);
  document.getElementById('ve-sugeridos')?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  if (typeof toast === 'function') toast(r.porImei ? 'Ese IMEI es de un equipo del stock: tocalo para venderlo' : 'Este equipo puede estar en el stock: elegilo, o tocá "Es otro equipo"', 'error');
  return false;
}

// El equipo no estaba cargado: se da de alta en el stock (para venderlo en
// el mismo paso). Devuelve el id. d: los datos del formulario (_veDatos).
async function vcAltaEnVenta(d, extra) {
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const doc = {
    id, marca: d.marca || '', modelo: d.modelo || '', estado: d.estado || 'Usado',
    precio: Number(d.precio) || 0, almacenamiento: d.almacenamiento || '',
    fecha: new Date().toISOString(), vendido: false,
    origen: 'venta-caja',   // se cargó al venderlo, desde la caja
    _sourceDevice: (typeof getDeviceId === 'function') ? getDeviceId() : null,
  };
  ['imei', 'imei2', 'color', 'bateria'].forEach(k => { if (d[k]) doc[k] = d[k]; });
  if (extra && Number(extra.costo) > 0) doc.costo = Number(extra.costo);
  if (typeof tpFirma === 'function') Object.assign(doc, tpFirma());
  await db.collection('stock').doc(id).set(doc);
  if (typeof movStock === 'function') movStock({ tipo: 'equipo', id, doc, cant: 1, motivo: 'alta', detalle: 'se cargó al venderlo en la caja (no estaba en el stock)' });
  const cs = _vcCajaStock(); if (Array.isArray(cs)) cs.push(doc);
  return id;
}

// ══ 2) "Registrar en caja" destildado: ¿por qué? ════════════════
const VC_MOTIVOS = [
  'Ya estaba cobrado (seña o pago de otro día)',
  'Cambio por garantía (no se cobró)',
  'Lo cobró el dueño aparte',
  'Otro',
];
function vcSinCajaMontar(cbId) {
  const cb = document.getElementById(cbId);
  if (!cb) return;
  let box = document.getElementById(cbId + '-motivo');
  if (!box) {
    box = document.createElement('div');
    box.id = cbId + '-motivo';
    box.className = 'vc-sincaja hidden';
    box.innerHTML = `<b>⚠️ Sin pasar por la caja: ¿por qué?</b>
      <select class="fi vc-sincaja-sel"><option value="">Elegí el motivo…</option>${VC_MOTIVOS.map(m => `<option>${_vcEsc(m)}</option>`).join('')}</select>
      <input class="fi vc-sincaja-txt" maxlength="120" placeholder="Contalo en dos palabras (obligatorio si es Otro)">
      <small>Le llega un aviso al dueño y queda anotado en el equipo.</small>`;
    const ancla = cb.closest('label') || cb;
    ancla.parentNode.insertBefore(box, ancla.nextSibling);
  }
  if (!cb._vcOido) {
    cb.addEventListener('change', () => box.classList.toggle('hidden', cb.checked));
    cb._vcOido = true;
  }
  _vcEstilos();
}
function vcSinCajaReset(cbId) {
  const cb = document.getElementById(cbId);
  if (cb) cb.checked = true;
  const box = document.getElementById(cbId + '-motivo');
  if (box) {
    box.classList.add('hidden');
    const s = box.querySelector('.vc-sincaja-sel'); if (s) s.value = '';
    const t = box.querySelector('.vc-sincaja-txt'); if (t) t.value = '';
  }
}
// null = va a la caja. { motivo } o { error }.
function vcSinCajaLeer(cbId) {
  const cb = document.getElementById(cbId);
  if (!cb || cb.checked) return null;
  const box = document.getElementById(cbId + '-motivo');
  const sel = box ? String((box.querySelector('.vc-sincaja-sel') || {}).value || '') : '';
  const txt = box ? String((box.querySelector('.vc-sincaja-txt') || {}).value || '').trim() : '';
  if (box) box.classList.remove('hidden');
  if ((!sel || (sel === 'Otro' && !txt)) && box && box.scrollIntoView) { try { box.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch {} }
  if (!sel) return { error: 'Destildaste "Registrar en caja": elegí por qué (o volvé a tildarla)' };
  if (sel === 'Otro' && !txt) return { error: 'Contá en dos palabras por qué no pasa por la caja' };
  return { motivo: sel === 'Otro' ? txt : (txt ? `${sel} · ${txt}` : sel) };
}
function vcSinCajaAvisar(nombreEquipo, precio, motivo) {
  if (typeof tgNotify !== 'function') return;
  const quien = (typeof tpFirma === 'function' && tpFirma().cargadoPor) || '';
  try {
    tgNotify(`⚠️ <b>Equipo vendido SIN pasar por la caja</b>\n📱 ${_vcEsc(nombreEquipo)}${precio ? ' · ' + (typeof tgMonto === 'function' ? tgMonto(precio) : '$' + precio) : ''}\n📝 ${_vcEsc(motivo)}${quien ? '\n👤 ' + _vcEsc(quien) : ''}`);
  } catch {}
}

// ══ 3) Modificar en la caja una venta de equipo ════════════════
// Antes, si en la caja se cambiaba el precio, la forma de pago o el
// comprador de una venta de equipo, el equipo seguía con lo viejo: el
// registro de 📒 Equipos vendidos y el comprobante mostraban otra cosa.
function vcFormaTexto(m) {
  if (!m) return '';
  if (Array.isArray(m.pagos) && m.pagos.length) {
    return (typeof pvTexto === 'function') ? pvTexto(m.pagos) : m.pagos.map(x => x.metodo).join(' + ');
  }
  if (m.metodoPago2 && typeof m.metodoPago2 === 'string') return `${m.metodoPago || ''} + ${m.metodoPago2}`;
  return String(m.metodoPago || '');
}
// prev: el movimiento como estaba; data: lo que se va a guardar. Devuelve
// { id, stockUpd, movUpd } o null si no es la venta de UN equipo o no cambió
// nada que el equipo tenga.
function vcEdicionEquipo(prev, data) {
  if (!prev || prev.tipo !== 'ingreso' || !data) return null;
  const id = prev.stockId || (prev.itemSource === 'equipo' && prev.itemId) || '';
  if (!id) return null;
  // Un carrito con varios equipos: no se sabe qué parte es de cada uno
  if (Array.isArray(prev.items) && prev.items.filter(i => i && i.source === 'equipo').length > 1) return null;
  // Lo que entra a la caja es el equipo menos lo que ya había dejado (seña) o
  // lo que entregó (canje), más lo que se llevó con él (funda, vidrio)
  const ajuste = (Number(prev.montoCanje) || 0) + (Number(prev.senaPrevia) || 0) - (Number(prev.montoProductos) || 0);
  const antes = (Number(prev.monto) || 0) + ajuste;
  const ahora = (Number(data.monto) || 0) + ajuste;
  const stockUpd = {}, movUpd = {};
  if (ahora !== antes && ahora > 0) {
    stockUpd['ventaComprobante.precio'] = ahora;
    stockUpd['ventaComprobante.precioTotal'] = ahora + (Number(prev.montoProductos) || 0);
    if (prev.montoEquipo != null) movUpd.montoEquipo = ahora;
    // La ganancia se corre lo mismo que el precio (el costo no cambió)
    if (typeof prev.gananciaARS === 'number' && !prev.sinCosto) movUpd.gananciaARS = prev.gananciaARS + (ahora - antes);
  }
  const fAntes = vcFormaTexto(prev);
  const fAhora = vcFormaTexto(Object.assign({}, prev, data, {
    pagos: Array.isArray(data.pagos) ? data.pagos : null,
    metodoPago2: typeof data.metodoPago2 === 'string' ? data.metodoPago2 : null,
  }));
  if (fAhora && fAhora !== fAntes) { stockUpd.forma_pago = fAhora; stockUpd['ventaComprobante.forma_pago'] = fAhora; }
  [['clienteNombre'], ['clienteTel']].forEach(([k]) => {
    const v = String(data[k] || '').trim();
    if (v && v !== String(prev[k] || '').trim()) { stockUpd[k] = v; stockUpd['ventaComprobante.' + k] = v; }
  });
  if (!Object.keys(stockUpd).length && !Object.keys(movUpd).length) return null;
  return { id, stockUpd, movUpd, antes, ahora };
}

// ══ 4) El costo ════════════════════════════════════════════════
// Al vender un equipo sin costo: si vende el dueño, lo pide. Devuelve el
// costo (0 si no lo sabe o si vende un empleado: ellos no ven los costos).
function vcPedirCosto(p, esDueno) {
  if (!p || Number(p.costo) > 0 || !esDueno) return 0;
  const r = prompt(`💵 ${_vcNombre(p)} no tiene el costo cargado.\n¿Cuánto te costó? (en pesos)\n\nSin el costo no se sabe cuánto ganaste con esta venta. Dejalo vacío si no lo sabés.`);
  const n = parseInt(String(r || '').replace(/[^\d]/g, ''), 10);
  return n > 0 ? n : 0;
}
// Al cargar un equipo en modo dueño sin costo: true = seguir guardando
function vcConfirmarSinCosto() {
  return confirm('💵 No pusiste el costo.\n\nSin el costo no se puede saber cuánto ganás con este equipo.\n\nAceptar = guardarlo igual (te lo pido cuando lo vendas)\nCancelar = volver y ponerlo');
}

function _vcEstilos() {
  if (typeof document === 'undefined' || !document.head || document.getElementById('vc-css')) return;
  const s = document.createElement('style');
  s.id = 'vc-css';
  s.textContent = `
  .vc-sug{display:flex;flex-direction:column;gap:6px;background:var(--bg2,#f4f4f5);border:1.5px solid var(--accent,#3b82f6);border-radius:12px;padding:10px 12px;margin:4px 0 8px;font-size:13.5px}
  .vc-sug--fuerte{border-color:var(--red,#e14b3b);box-shadow:0 0 0 3px rgba(225,75,59,.15)}
  .vc-sug-eq{display:flex;flex-direction:column;align-items:flex-start;gap:1px;text-align:left;border:1px solid var(--border,rgba(128,128,128,.3));background:var(--bg,#fff);color:inherit;border-radius:10px;padding:8px 10px;font:inherit;cursor:pointer}
  .vc-sug-eq span{font-weight:800}
  .vc-sug-eq small,.vc-sug small{color:var(--text3,#777);font-size:12px}
  .vc-sug-otro{border:0;background:none;color:var(--text3,#777);font:inherit;font-size:12.5px;text-decoration:underline;cursor:pointer;align-self:flex-start;padding:2px 0}
  .vc-sincaja{display:flex;flex-direction:column;gap:6px;background:#fff7ed;color:#7c2d12;border:1.5px solid #fdba74;border-radius:12px;padding:10px 12px;margin:6px 0;font-size:13.5px}
  .vc-sincaja small{opacity:.8;font-size:12px}
  body.dark .vc-sincaja{background:#3a1d08;color:#fed7aa;border-color:#9a3412}
  `;
  document.head.appendChild(s);
}
if (typeof document !== 'undefined' && document.head) _vcEstilos();
