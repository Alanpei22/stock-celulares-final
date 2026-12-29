// ══════════════════════════════════════════════════════════════
//  ✅ EQUIPO LISTO LEYENDO EL QR (con foto de adelante y de atrás)
// ══════════════════════════════════════════════════════════════
//  Alan (22/11): "quiero que cada equipo pase a estar listo a través de la
//  lectura de QR, pida una foto del equipo, atrás y adelante".
//
//  Cómo queda:
//   · Se lee el QR de la etiqueta pegada al equipo: con el 📷 de Reparaciones,
//     con el acceso directo "Escanear reparación" o con la cámara del celu
//     (el link ?r=N de la etiqueta, app.js abrirRepairPorOrden).
//   · Si el equipo está en reparación, sale "✅ Equipo listo" con dos
//     recuadros: 📷 ADELANTE y 📷 ATRÁS.
//   · Las fotos son OPTATIVAS desde el 29/12 (Alan: "una opción para poner
//     listos los equipos sin necesidad de poner la foto"): cualquiera toca
//     "Marcar listo sin fotos". También se puede con una sola.
//   · Pero SIEMPRE hay que tocar quién lo puso listo (Alan, 29/12: "tiene que
//     seleccionar quién lo puso listo"). No viene ninguno elegido: en el local
//     todos usan la misma cuenta y quedaría siempre el mismo. Se guarda en
//     `listoPor`, y sale en la ficha, en la actividad y en el Telegram.
//   · Las fotos se achican (fotos-subir.js) y se suben a Storage
//     (reparaciones/{id}/), se anotan en la reparación (`fotosListo`) y recién
//     ahí pasa a Listo por el MISMO camino que el botón del tablero
//     (tpCambiarFase → changeRepairStatus): cobro, repuesto, aviso al
//     cliente, seguimiento del QR, todo igual.
//   · El botón "✅ Listo para retirar" de la ficha pasa por el mismo lugar.
//   · Si ya está listo, entregado o cerrado, el QR abre la ficha como siempre.
//
//  Para qué las fotos: queda cómo se entregó el equipo (pantalla sana, tapa
//  sin rayones). Si el cliente vuelve con un reclamo, está la foto. Se ven en
//  la ficha, en "📷 Cómo quedó".
//
//  📥 FOTOS DE CÓMO INGRESA (más abajo, fi*). Alan (22/11): "necesito que el
//  cliente vea en su QR, además del estado del equipo, fotos de cómo ingresa y
//  cómo sale". En el ingreso (paso 1) hay dos recuadros, adelante y atrás. Se
//  suben DESPUÉS de guardar, en segundo plano (el mostrador no espera), se
//  anotan en `fotosIngreso` y se publican en el seguimiento del cliente
//  (seguimiento.js), junto con las de salida (`fotosListo`).
'use strict';

const LQ_LADOS = [['adelante', 'Adelante', 'La pantalla, prendida si se puede'], ['atras', 'Atrás', 'La tapa y las cámaras']];
let _lq = null;   // { id, fotos: { adelante: File, atras: File }, urls: { … } }

// Lo leído → { nOrden } o { id }. Acepta el QR de la etiqueta (…?r=1234), el
// del comprobante del cliente (estado.html?o=1234&k=… o ?id=…) y un número a
// mano ("1234", "N°1234", "#1234").
function lqLeerCodigo(cod) {
  const s = String(cod == null ? '' : cod).trim();
  if (!s) return null;
  const q = /[?&]r=(\d+)/.exec(s) || /estado\.html\?(?:[^#]*&)?o=(\d+)/.exec(s);
  if (q) return { nOrden: parseInt(q[1], 10) };
  const id = /estado\.html\?(?:[^#]*&)?id=([\w-]+)/.exec(s);
  if (id) return { id: id[1] };
  const n = /^(?:n[°º.]?\s*|#)?(\d{1,7})$/i.exec(s.replace(/\s+/g, ''));
  if (n) return { nOrden: parseInt(n[1], 10) };
  return null;
}

// ¿Se puede pasar a Listo? Solo si está en el taller (no listo, ni entregado,
// ni cerrado sin arreglo).
function lqPuedeListo(r) {
  if (!r) return false;
  return r.estado === 'reparando';
}

// ── Leer con la cámara de la app (📷 de Reparaciones / acceso directo) ──
function repEscanearListo() {
  if (typeof abrirEscaner !== 'function') { if (typeof toast === 'function') toast('El lector no está disponible acá', 'error'); return; }
  abrirEscaner(cod => {
    const l = lqLeerCodigo(cod);
    if (!l) { toast('Ese código no es de la etiqueta de un equipo', 'error'); return; }
    if (l.id) { lqAbrir(l.id); return; }
    if (typeof abrirRepairPorOrden === 'function') abrirRepairPorOrden(l.nOrden);   // la busca aunque sea vieja → lqAbrir
  }, {
    titulo: 'Escaneá el QR de la etiqueta del equipo',
    // Alan (26/12): "cuando lo escaneo no hace nada". Solo QR (un pedazo del
    // texto de la etiqueta se leía como código de barras) y lo que no es de
    // una etiqueta no cierra el lector: sigue buscando.
    soloQR: true,
    validar: raw => (lqLeerCodigo(raw) ? raw : ''),
    noSirve: 'Eso no es el QR de la etiqueta. Apuntá al cuadradito de la etiqueta.',
  });
}

// Llamado al encontrar la reparación por QR (y por el botón Listo de la ficha)
function lqAbrir(id, op = {}) {
  const r = (typeof REPAIRS !== 'undefined' ? REPAIRS : []).find(x => x.id === id);
  if (!r || !lqPuedeListo(r)) {
    if (typeof openRepairDetail === 'function') openRepairDetail(id);
    if (r && r.estado === 'listo' && typeof toast === 'function') toast(`N°${r.nOrden} ya estaba listo`, 'info');
    return 'ficha';
  }
  _lq = { id, fotos: {}, urls: {}, quien: '', otro: false, desdeCard: !!op.desdeCard };
  _lqPintar(r);
  // Los nombres de la base (una lectura por sesión); mientras, los de este aparato
  if (typeof cvCargarVendedoras === 'function') cvCargarVendedoras().then(() => { if (_lq && _lq.id === id && !_lq.otro) _lqPintar(r); }).catch(() => {});
  return 'fotos';
}

// Los del local: los de "¿Quién vendió?" más el personal técnico, sin repetir
function lqNombres() {
  const real = n => (typeof cvNombreDeLista === 'function') ? cvNombreDeLista(n) : String(n || '').trim();
  const clave = n => String(n).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const vistos = new Set();
  return [].concat(typeof cvVendedoras === 'function' ? cvVendedoras() : [], typeof STAFF !== 'undefined' && Array.isArray(STAFF) ? STAFF : [])
    .map(real).filter(n => { const k = clave(n); if (!k || vistos.has(k)) return false; vistos.add(k); return true; })
    .sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
}
function lqQuien(i) {
  if (!_lq) return;
  _lq.otro = i < 0;
  _lq.quien = i < 0 ? '' : (_lq.nombres[i] || '');
  const r = REPAIRS.find(x => x.id === _lq.id);
  if (r) _lqPintar(r);
  if (i < 0) document.getElementById('lq-quien')?.focus();
}
// Escribiendo otro nombre: se prende el botón sin repintar (se iría el cursor)
function lqQuienTxt(v) {
  if (!_lq) return;
  _lq.quien = String(v || '').trim().slice(0, 30);
  const b = document.getElementById('lq-ok'), r = REPAIRS.find(x => x.id === _lq.id);
  if (b && r) { b.disabled = !_lq.quien; b.textContent = _lqBoton(); }
}
function _lqBoton() {
  if (!_lq.quien) return 'Elegí quién lo puso listo';
  if (_lq.error) return '🔄 Probar de nuevo';
  return ['✅ Marcar listo sin fotos', '✅ Marcar listo con una sola foto', '✅ Marcar como listo'][LQ_LADOS.filter(([k]) => _lq.fotos[k]).length];
}

function _lqPintar(r) {
  _lqEstilos();
  let m = document.getElementById('lq-modal');
  if (!m) {
    m = document.createElement('div');
    m.id = 'lq-modal';
    m.className = 'lq-fondo';
    m.setAttribute('role', 'dialog');
    m.setAttribute('aria-label', 'Equipo listo');
    document.body.appendChild(m);
  }
  const trabajo = (typeof _arreglosResumen === 'function' ? _arreglosResumen(r.arreglos) : '') || r.arreglo || '';
  const cuantas = LQ_LADOS.filter(([k]) => _lq.fotos[k]).length;
  _lq.nombres = lqNombres();
  m.innerHTML = `<div class="lq-hoja">
    <div class="lq-cab">
      <div><b>✅ Equipo listo</b><small>N°${esc(r.nOrden)} · ${esc([r.marca, r.modelo].filter(Boolean).join(' '))}${r.nombre ? ' · ' + esc(r.nombre) : ''}</small></div>
      <button type="button" class="lq-x" onclick="lqCerrar()" aria-label="Cerrar">✕</button>
    </div>
    ${trabajo ? `<p class="lq-trab">🔧 ${esc(trabajo)}</p>` : ''}
    <p class="lq-pide">Si podés, sacale una foto <b>adelante</b> y otra <b>atrás</b></p>
    <div class="lq-fotos">${LQ_LADOS.map(([k, nom, ayuda]) => `
      <label class="lq-foto${_lq.fotos[k] ? ' ok' : ''}">
        <input type="file" accept="image/*,.heic,.heif" capture="environment" onchange="lqFoto('${k}', this)">
        ${_lq.urls[k] ? `<img src="${_lq.urls[k]}" alt="">` : `<span class="lq-cam" aria-hidden="true">📷</span>`}
        <b>${_lq.fotos[k] ? '✓ ' : ''}${nom}</b><small>${_lq.fotos[k] ? 'Tocá para sacarla de nuevo' : ayuda}</small>
      </label>`).join('')}
    </div>
    ${_lq.error ? `<div class="lq-error" role="alert"><b>⚠️ No se pudieron subir las fotos</b>
        <span>${esc(_lq.error.motivo)}</span>${_lq.error.cuenta ? `<small>Cuenta: ${esc(_lq.error.cuenta)}</small>` : ''}</div>` : ''}
    <p class="lq-pide"><b>¿Quién lo puso listo?</b></p>
    <div class="lq-quien">${_lq.nombres.map((n, i) => `<button type="button" class="${!_lq.otro && _lq.quien === n ? 'on' : ''}" onclick="lqQuien(${i})">${esc(n)}</button>`).join('')}
      <button type="button" class="${_lq.otro ? 'on' : ''}" onclick="lqQuien(-1)">${_lq.nombres.length ? 'Otra persona…' : 'Escribir el nombre…'}</button></div>
    ${_lq.otro ? `<input id="lq-quien" class="lq-nom" maxlength="30" autocomplete="off" placeholder="Nombre" value="${esc(_lq.quien)}" oninput="lqQuienTxt(this.value)">` : ''}
    <button type="button" id="lq-ok" class="lq-ok" ${_lq.quien ? '' : 'disabled'} onclick="${cuantas ? 'lqConfirmar' : 'lqSinFotos'}(this)">${_lqBoton()}</button>
    ${_lq.error && _lq.quien ? `<button type="button" class="lq-igual" onclick="lqListoIgual()">Marcar listo igual (las fotos quedan sin subir)</button>` : ''}
    <div class="lq-pie">
      <button type="button" class="lq-link" onclick="lqVerFicha()">Ver la ficha</button>
    </div>
  </div>`;
  m.classList.remove('hidden');
}

function lqFoto(lado, input) {
  const f = input && input.files && input.files[0];
  if (!_lq || !f) return;
  if (_lq.urls[lado]) { try { URL.revokeObjectURL(_lq.urls[lado]); } catch {} }
  _lq.fotos[lado] = f;
  try { _lq.urls[lado] = URL.createObjectURL(f); } catch { _lq.urls[lado] = ''; }
  const r = REPAIRS.find(x => x.id === _lq.id);
  if (r) _lqPintar(r);
}

function lqCerrar() {
  const m = document.getElementById('lq-modal');
  if (m) m.classList.add('hidden');
  if (_lq) Object.values(_lq.urls).forEach(u => { try { URL.revokeObjectURL(u); } catch {} });
  _lq = null;
}
function lqVerFicha() {
  const id = _lq && _lq.id;
  lqCerrar();
  if (id && typeof openRepairDetail === 'function') openRepairDetail(id);
}

// Una foto → Storage. Carpeta propia `reparaciones/{id}/`. Si las reglas
// nuevas de Storage todavía no se publicaron en Firebase, esa carpeta está
// cerrada: se usa la de fotos del stock, que ya está permitida, para que
// marcar Listo no se trabe por eso.
async function lqSubirFoto(id, lado, file, op = {}) {
  const storage = op.storage || firebase.storage();
  const { blob, ext, tipo } = await fotoAchicar(file);
  const nombre = `${lado}_${Date.now().toString(36)}.${ext}`;
  const meta = { contentType: tipo, cacheControl: (typeof FOTO_CACHE !== 'undefined' ? FOTO_CACHE : undefined) };
  const subir = async ruta => { const snap = await _fotoPut(storage.ref(ruta), blob, meta); return snap.ref.getDownloadURL(); };
  try {
    return await subir(`reparaciones/${id}/${nombre}`);
  } catch (e) {
    if (!/unauthori[sz]ed|permission|forbidden/i.test(String((e && (e.code || e.message)) || e))) throw e;
    console.warn('Storage: reparaciones/ sin permiso (¿falta publicar storage.rules?), uso stock-photos/');
    return await subir(`stock-photos/rep-${id}/${nombre}`);
  }
}

function _lqFaltaQuien() {
  if (_lq && _lq.quien) return false;
  toast('Elegí quién lo puso listo', 'error');
  return true;
}
// Lo que se guarda al ponerlo listo: quién (el tocado) y, si las hay, las fotos
function _lqDatos(fotosListo) {
  const quien = (typeof cvNombreDeLista === 'function') ? cvNombreDeLista(_lq.quien) : _lq.quien;
  const d = { listoPor: quien, listoPorEn: new Date().toISOString() };
  if (fotosListo) d.fotosListo = Object.assign(fotosListo, { por: quien });
  return d;
}
function _lqQuien() {
  const u = (typeof tpUsuario === 'function') ? tpUsuario() : null;
  return u ? String(u.nombre || '').slice(0, 40) : '';
}

async function lqConfirmar(btn) {
  if (!_lq) return;
  const id = _lq.id;
  const r = REPAIRS.find(x => x.id === id);
  if (!r || _lqFaltaQuien()) return;
  const lados = LQ_LADOS.map(([k]) => k).filter(k => _lq.fotos[k]);   // las dos, o la que haya
  if (!lados.length) return;
  if (btn) { btn.disabled = true; btn.textContent = lados.length > 1 ? '⏳ Subiendo las fotos…' : '⏳ Subiendo la foto…'; }
  try {
    const urls = await Promise.all(lados.map(k => lqSubirFoto(id, k, _lq.fotos[k])));
    if (!_lq || _lq.id !== id) return;   // cerró mientras subían: no se marca solo
    const fotosListo = { fecha: new Date().toISOString() };
    lados.forEach((k, i) => { fotosListo[k] = urls[i]; });
    const d = _lqDatos(fotosListo);
    await db.collection('repairs').doc(id).update(d);
    Object.assign(r, d);
    if (typeof _repPatchLocal === 'function') _repPatchLocal(id, d);
  } catch (e) {
    // Antes decía siempre "Revisá la señal", fallara por lo que fallara, y el
    // equipo quedaba trabado sin poder pasar a Listo (Alan, 17/12: "a los
    // empleados les aparece error de conexión y no les deja subir las fotos
    // ni poner listo"). Ahora dice el motivo real (fotoMotivo: permiso de la
    // cuenta, reglas sin publicar, espacio de Firebase, señal, foto rara) y
    // con qué cuenta se entró, y deja seguir.
    console.error('fotos de listo:', e && (e.code || e.message), e);
    if (!_lq || _lq.id !== id) return;
    _lq.error = { motivo: _lqMotivo(e), codigo: String((e && (e.code || e.name)) || ''), cuenta: _lqCuenta() };
    toast('No se pudieron subir las fotos: ' + _lq.error.motivo, 'error');
    _lqPintar(r);
    return;
  }
  const card = _lq && _lq.desdeCard;
  lqCerrar();
  await _lqMarcarListo(id, card);
}

function _lqMotivo(e) {
  if (typeof fotoMotivo === 'function') return fotoMotivo(e);
  return 'Error: ' + String((e && (e.code || e.message)) || e || 'desconocido');
}
function _lqCuenta() {
  const u = (typeof tpUsuario === 'function') ? tpUsuario() : null;
  let mail = '';
  try { mail = (typeof currentUser === 'function' && currentUser() && currentUser().email) || ''; } catch {}
  const nom = u && u.nombre ? u.nombre : '';
  return [nom, mail && mail !== nom ? mail : ''].filter(Boolean).join(' · ');
}

// Las fotos fallaron y no hay forma de subirlas ahora: el equipo pasa a
// Listo igual, y queda anotado que no hay fotos, por qué y quién fue (en la
// ficha y por Telegram al dueño). Así un problema de Firebase no frena las
// entregas, pero tampoco se pierde de vista.
async function lqListoIgual() {
  if (!_lq || !_lq.error || _lqFaltaQuien()) return;
  const id = _lq.id, err = _lq.error, card = _lq.desdeCard;
  const r = REPAIRS.find(x => x.id === id);
  const d = _lqDatos({ fallo: err.motivo, codigo: err.codigo || null, fecha: new Date().toISOString() });
  try {
    await db.collection('repairs').doc(id).update(d);
    if (r) Object.assign(r, d);
    if (typeof _repPatchLocal === 'function') _repPatchLocal(id, d);
  } catch (e) { console.warn('fotos de listo (anotar la falla):', e && e.code); }
  if (typeof tgNotify === 'function') {
    try {
      tgNotify(`📷⚠️ <b>Listo sin fotos · N°${esc(String((r && r.nOrden) || ''))}</b>
`
        + `${esc([r && r.marca, r && r.modelo].filter(Boolean).join(' '))}
`
        + `No se pudieron subir: ${esc(err.motivo)}
👤 ${esc(d.listoPor)}${err.cuenta ? ` (cuenta: ${esc(err.cuenta)})` : ''}`);
    } catch {}
  }
  lqCerrar();
  await _lqMarcarListo(id, card);
}

// Sin fotos, cualquiera y de un toque. Queda en la ficha quién lo marcó, por
// si el cliente reclama. Anotarlo no frena: si falla, pasa a Listo igual.
async function lqSinFotos(btn) {
  if (!_lq || _lqFaltaQuien()) return;
  if (btn) btn.disabled = true;   // un doble toque no lo marca dos veces
  const id = _lq.id, card = _lq.desdeCard;
  const r = REPAIRS.find(x => x.id === id);
  // Si vuelve al taller y ya tenía fotos de antes, no se borran
  const tenia = r && r.fotosListo && (r.fotosListo.adelante || r.fotosListo.atras);
  const d = _lqDatos(tenia ? null : { sinFotos: true, fecha: new Date().toISOString() });
  lqCerrar();
  db.collection('repairs').doc(id).update(d).catch(e => console.warn('listo sin fotos (anotar):', e && e.code));
  if (r) Object.assign(r, d);
  if (typeof _repPatchLocal === 'function') _repPatchLocal(id, d);
  await _lqMarcarListo(id, card);
}

// El mismo camino que el botón del tablero (con la marca de que ya pasó por
// las fotos, para que no las vuelva a pedir)
async function _lqMarcarListo(id, desdeCard) {
  if (typeof tpCambiarFase === 'function') return tpCambiarFase(id, 'listo', desdeCard ? { conFotos: true, desdeCard: true } : { conFotos: true });
  if (typeof changeRepairStatus === 'function') return changeRepairStatus(id, 'listo');
}

// En la ficha: las dos fotos de cómo quedó
function lqFotosHtml(r) {
  return _lqFotosBloque(r && r.fotosIngreso, '📥 Cómo ingresó') + _lqFotosBloque(r && r.fotosListo, '📷 Cómo quedó');
}
function _lqFotosBloque(f, titulo) {
  if (f && (f.fallo || f.sinFotos) && !(f.adelante || f.atras)) {
    const cuando = (typeof tpFechaCorta === 'function' && f.fecha) ? tpFechaCorta(f.fecha) : String(f.fecha || '').slice(0, 10);
    return `<div class="det-row det-row--full tp-bloque"><span class="det-label">${titulo}${cuando ? ' · ' + esc(cuando) : ''}${f.por ? ' · ' + esc(f.por) : ''}</span>
      <span class="det-val">${f.fallo ? `⚠️ Sin fotos: no se pudieron subir (${esc(f.fallo)})` : 'Se marcó listo sin fotos'}</span></div>`;
  }
  if (!f || !(f.adelante || f.atras)) return '';
  const cuando = (typeof tpFechaCorta === 'function' && f.fecha) ? tpFechaCorta(f.fecha) : String(f.fecha || '').slice(0, 10);
  const img = (u, nom) => u ? `<a class="lq-mini" href="${esc(u)}" target="_blank" rel="noopener"><img src="${esc(u)}" alt="${nom}" loading="lazy"><span>${nom}</span></a>` : '';
  _lqEstilos();
  return `<div class="det-row det-row--full tp-bloque">
    <span class="det-label">${titulo}${cuando ? ' · ' + esc(cuando) : ''}${f.por ? ' · ' + esc(f.por) : ''}</span>
    <div class="lq-minis">${img(f.adelante, 'Adelante')}${img(f.atras, 'Atrás')}</div>
  </div>`;
}

// ══════════════════════════════════════════════════════════
//  📥 Fotos de cómo ingresa (formulario de reparación, paso 1)
// ══════════════════════════════════════════════════════════
let _fi = { files: {}, urls: {}, previas: {} };   // previas = las ya guardadas (al editar)

function fiReset(r) {
  Object.values(_fi.urls).forEach(u => { try { URL.revokeObjectURL(u); } catch {} });
  const p = (r && r.fotosIngreso) || {};
  _fi = { files: {}, urls: {}, previas: { adelante: p.adelante || '', atras: p.atras || '' } };
  fiPintar();
}
function fiFoto(lado, input) {
  const f = input && input.files && input.files[0];
  if (!f) return;
  if (_fi.urls[lado]) { try { URL.revokeObjectURL(_fi.urls[lado]); } catch {} }
  _fi.files[lado] = f;
  try { _fi.urls[lado] = URL.createObjectURL(f); } catch { _fi.urls[lado] = ''; }
  fiPintar();
}
// ¿Falta alguna? (cuenta las nuevas y las que ya estaban guardadas)
function fiFaltanFotos() {
  return LQ_LADOS.some(([k]) => !_fi.files[k] && !_fi.previas[k]);
}
function fiPintar() {
  const box = (typeof document !== 'undefined') && document.getElementById('rep-fotos-ingreso');
  if (!box) return;
  _lqEstilos();
  box.innerHTML = `<label class="fl">📷 Cómo ingresa <span class="fl-hint">el cliente las ve en su QR</span></label>
    <div class="lq-fotos lq-fotos--chicas">${LQ_LADOS.map(([k, nom]) => {
      const src = _fi.urls[k] || _fi.previas[k];
      return `<label class="lq-foto${src ? ' ok' : ''}">
        <input type="file" accept="image/*,.heic,.heif" capture="environment" onchange="fiFoto('${k}', this)">
        ${src ? `<img src="${esc(src)}" alt="">` : `<span class="lq-cam" aria-hidden="true">📷</span>`}
        <b>${src ? '✓ ' : ''}${nom}</b>
      </label>`;
    }).join('')}</div>`;
}

// Al guardar (repairs.js saveRepair): sube las nuevas en segundo plano, las
// anota en la reparación y actualiza el seguimiento del cliente. Las fotos se
// toman en el momento: el formulario se limpia enseguida y no importa.
function fiSubirIngreso(r) {
  if (!r || !r.id) return null;
  const files = Object.assign({}, _fi.files);
  const lados = LQ_LADOS.map(([k]) => k).filter(k => files[k]);
  if (!lados.length) return null;
  return (async () => {
    try {
      const urls = await Promise.all(lados.map(k => lqSubirFoto(r.id, 'ingreso-' + k, files[k])));
      const previo = (r.fotosIngreso && typeof r.fotosIngreso === 'object') ? r.fotosIngreso : {};
      const fotosIngreso = Object.assign({}, previo, { fecha: new Date().toISOString(), por: _lqQuien() });
      lados.forEach((k, i) => { fotosIngreso[k] = urls[i]; });
      await db.collection('repairs').doc(r.id).update({ fotosIngreso });
      const enMem = (typeof REPAIRS !== 'undefined' ? REPAIRS : []).find(x => x.id === r.id);
      const obj = enMem || r;
      Object.assign(obj, { fotosIngreso });
      if (typeof _repPatchLocal === 'function') _repPatchLocal(r.id, { fotosIngreso });
      if (typeof upsertSeguimientoPublico === 'function') upsertSeguimientoPublico(obj);
      return fotosIngreso;
    } catch (e) {
      console.error('fotos de ingreso:', e);
      if (typeof toast === 'function') toast(`⚠️ No se subieron las fotos de ingreso de la N°${r.nOrden || ''}. Abrila y sacalas de nuevo.`, 'error');
      return null;
    }
  })();
}

function _lqEstilos() {
  if (document.getElementById('lq-css')) return;
  const st = document.createElement('style');
  st.id = 'lq-css';
  st.textContent = `
  .lq-fondo { position: fixed; inset: 0; z-index: 1200; background: rgba(0,0,0,.55); display: flex; align-items: flex-end; justify-content: center; }
  .lq-fondo.hidden { display: none; }
  .lq-hoja { width: 100%; max-width: 520px; max-height: 94vh; overflow-y: auto; background: var(--card, #fff); color: var(--text, #111); border-radius: 20px 20px 0 0; padding: 16px 16px max(18px, env(safe-area-inset-bottom)); box-shadow: 0 -10px 40px rgba(0,0,0,.3); }
  @media (min-width: 700px) { .lq-fondo { align-items: center; } .lq-hoja { border-radius: 20px; } }
  .lq-cab { display: flex; align-items: flex-start; gap: 10px; }
  .lq-cab > div { flex: 1; min-width: 0; }
  .lq-cab b { font-size: 19px; display: block; }
  .lq-cab small { display: block; color: var(--t2, #666); font-size: 13.5px; margin-top: 2px; }
  .lq-x { flex: none; border: 0; background: var(--bg2, rgba(128,128,128,.12)); color: inherit; width: 36px; height: 36px; border-radius: 50%; font-size: 16px; cursor: pointer; }
  .lq-trab { margin: 10px 0 0; font-size: 14px; background: var(--bg2, rgba(128,128,128,.08)); border-radius: 10px; padding: 8px 10px; }
  .lq-pide { margin: 12px 0 8px; font-size: 14.5px; }
  .lq-fotos { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .lq-foto { position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; min-height: 150px; padding: 10px; border: 2px dashed var(--border, rgba(128,128,128,.4)); border-radius: 16px; text-align: center; cursor: pointer; overflow: hidden; background: var(--bg2, rgba(128,128,128,.06)); }
  .lq-foto input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
  .lq-foto.ok { border-style: solid; border-color: var(--grn, #10b981); }
  .lq-foto img { width: 100%; height: 96px; object-fit: cover; border-radius: 10px; }
  .lq-cam { font-size: 44px; line-height: 1; }
  .lq-foto b { font-size: 15px; }
  .lq-foto small { font-size: 12px; color: var(--t2, #666); }
  .lq-ok { width: 100%; margin-top: 14px; padding: 15px; border: 0; border-radius: 14px; background: var(--grn, #10b981); color: #fff; font: inherit; font-size: 16.5px; font-weight: 800; cursor: pointer; }
  .lq-ok:disabled { background: var(--border, rgba(128,128,128,.35)); color: var(--t2, #666); cursor: default; }
  .lq-quien { display: flex; flex-wrap: wrap; gap: 8px; }
  .lq-quien button { min-height: 44px; padding: 0 16px; border-radius: 99px; border: 1.5px solid var(--border, rgba(128,128,128,.4)); background: none; color: inherit; font: inherit; font-size: 15px; font-weight: 700; cursor: pointer; }
  .lq-quien button.on { background: var(--text, #111); color: var(--card, #fff); border-color: var(--text, #111); }
  .lq-nom { width: 100%; box-sizing: border-box; margin-top: 8px; padding: 12px; border-radius: 12px; border: 1.5px solid var(--border, rgba(128,128,128,.4)); background: none; color: inherit; font: inherit; font-size: 16px; }
  .lq-pie { display: flex; justify-content: space-between; gap: 10px; margin-top: 10px; }
  .lq-error { margin-top: 12px; display: flex; flex-direction: column; gap: 3px; background: #fef2f2; color: #991b1b; border: 1px solid #fecaca; border-radius: 12px; padding: 10px 12px; font-size: 13.5px; }
  .lq-error small { color: #7f1d1d; opacity: .8; }
  body.dark .lq-error { background: #3b0a0a; color: #fecaca; border-color: #7f1d1d; }
  body.dark .lq-error small { color: #fecaca; }
  .lq-igual { width: 100%; margin-top: 8px; padding: 12px; border-radius: 12px; border: 1.5px solid var(--border, rgba(128,128,128,.35)); background: none; color: inherit; font: inherit; font-size: 14px; font-weight: 700; cursor: pointer; }
  .lq-link { border: 0; background: none; color: var(--accent, #3b82f6); font: inherit; font-size: 14px; font-weight: 600; padding: 6px 2px; cursor: pointer; }
  .lq-minis { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 6px; }
  .lq-mini { position: relative; display: block; border-radius: 12px; overflow: hidden; background: var(--bg2, rgba(128,128,128,.08)); }
  .lq-mini img { display: block; width: 100%; height: 150px; object-fit: cover; }
  .lq-fotos--chicas .lq-foto { min-height: 120px; }
  .lq-fotos--chicas .lq-foto img { height: 84px; }
  .lq-fotos--chicas .lq-cam { font-size: 32px; }
  .lq-mini span { position: absolute; left: 6px; bottom: 6px; background: rgba(0,0,0,.6); color: #fff; font-size: 11.5px; font-weight: 700; padding: 2px 8px; border-radius: 99px; }`;
  document.head.appendChild(st);
}
