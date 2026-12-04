// ══════════════════════════════════════════════════════════════
//  📷 Fotos del equipo en las reparaciones (como en los equipos de venta)
// ══════════════════════════════════════════════════════════════
// Alan (04/12): "en las reparaciones, dejame agregar las fotos de los equipos
// que ingresan, de la misma forma que ingresamos las fotos de los equipos de
// venta". Hasta acá una reparación tenía:
//   · "📥 Cómo ingresa": adelante y atrás (listo-qr.js), las que ve el cliente
//     en su QR. Siguen igual.
//   · Una foto suelta ("Tomar / elegir foto") guardada ADENTRO del documento
//     de la reparación (base64): una sola, y hacía pesada cada lectura.
// Ahora, igual que en el stock: una grilla con todas las fotos que hagan
// falta (rayones, golpes, pantalla rota, la etiqueta…), que se agregan de a
// varias desde la compu o la galería, o desde el celu escaneando un QR
// (fotos-celu.html?rep=ID). Van a Storage (achicadas a 1000px, fotos-subir.js)
// y en la reparación queda la lista de links (`fotos`). Las que tenían la
// foto vieja la siguen mostrando.
//
// Storage: reparaciones/{id}/ (solo cuentas del local); si esa regla todavía
// no se publicó en Firebase, stock-photos/rep-{id}/, como las de "Cómo ingresa".
'use strict';

let _rfId = null;          // la reparación abierta en el formulario (null = nueva)
let _rfFotos = [];         // las ya guardadas
let _rfPend = [];          // las elegidas que se suben al guardar: [{ file, url }]
let _rfQrUnsub = null;

const _rfEsc = s => (typeof esc === 'function') ? esc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function rfCarpetas(id) { return [`reparaciones/${id}`, `stock-photos/rep-${id}`]; }

// ── Formulario ─────────────────────────────────────────────────
// Al abrir (repairs.js openRepairForm): arranca con las fotos de esa reparación
function rfReset(r) {
  _rfPend.forEach(x => { try { URL.revokeObjectURL(x.url); } catch (e) {} });
  _rfId = (r && r.id) || null;
  _rfFotos = (r && Array.isArray(r.fotos)) ? r.fotos.slice() : [];
  _rfPend = [];
  rfPintar();
}

function rfPintar() {
  const box = typeof document !== 'undefined' && document.getElementById('rep-fotos-mas');
  if (!box) return;
  const ya = _rfFotos.map((url, i) => `<div class="photo-thumb">
      <img src="${_rfEsc(url)}" alt="" loading="lazy" onclick="rfVer('${_rfEsc(url)}')">
      <button type="button" class="photo-del" title="Quitar foto" onclick="rfQuitarFoto(${i})">🗑</button>
    </div>`).join('');
  const pend = _rfPend.map((x, i) => `<div class="photo-thumb photo-pend">
      <img src="${x.url}" alt="" onerror="this.outerHTML='<span class=&quot;photo-heic&quot;>📷 Foto de iPhone</span>'">
      <button type="button" class="photo-del" title="Quitar" onclick="rfQuitarPendiente(${i})">✕</button>
      <span class="photo-pend-lbl">Se sube al guardar</span>
    </div>`).join('');
  box.innerHTML = ya + pend + `<label class="photo-add">
      <input type="file" accept="image/*,.heic,.heif" multiple style="display:none" onchange="rfElegir(this)">
      <span>＋</span><span class="photo-add-lbl">Agregar fotos</span>
    </label>
    <button type="button" class="photo-add photo-celu" onclick="rfQrCelu()">
      <span>📱</span><span class="photo-add-lbl">Desde el celu</span>
    </button>`;
}

function rfElegir(input) {
  Array.from((input && input.files) || []).forEach(file => _rfPend.push({ file, url: URL.createObjectURL(file) }));
  if (input) input.value = '';
  rfPintar();
}
function rfQuitarPendiente(i) {
  const x = _rfPend.splice(i, 1)[0];
  if (x) try { URL.revokeObjectURL(x.url); } catch (e) {}
  rfPintar();
}
function rfVer(url) {
  if (typeof viewPhotoFullscreen === 'function') viewPhotoFullscreen(url);
  else window.open(url, '_blank');
}

// Quitar una ya guardada: se saca de la lista (el archivo queda en Storage)
async function rfQuitarFoto(i) {
  const url = _rfFotos[i];
  if (!url || !confirm('¿Quitar esta foto de la reparación?')) return;
  _rfFotos.splice(i, 1);
  rfPintar();
  if (!_rfId) return;
  try {
    await db.collection('repairs').doc(_rfId).update({ fotos: firebase.firestore.FieldValue.arrayRemove(url) });
    _rfEnMemoria(_rfId, _rfFotos.slice());
  } catch (e) {
    console.error('quitar foto rep:', e);
    if (typeof toast === 'function') toast('No se pudo quitar la foto', 'error');
  }
}

// Que la ficha y la lista vean las fotos nuevas sin volver a leer
function _rfEnMemoria(id, fotos) {
  const r = (typeof REPAIRS !== 'undefined' ? REPAIRS : []).find(x => x.id === id);
  if (r) r.fotos = fotos;
  if (typeof _repPatchLocal === 'function') try { _repPatchLocal(id, { fotos }); } catch (e) {}
}

// Al guardar (repairs.js saveRepair, después de fiSubirIngreso): sube las
// elegidas en segundo plano. El formulario se cierra enseguida; si algo
// falla, avisa con el motivo y el N° de orden.
function rfSubirPendientes(r) {
  if (!r || !r.id || !_rfPend.length || typeof fotosSubir !== 'function') return null;
  const files = _rfPend.map(x => x.file);
  _rfPend.forEach(x => { try { URL.revokeObjectURL(x.url); } catch (e) {} });
  _rfPend = [];
  const n = files.length;
  if (typeof toast === 'function') toast(`📤 Subiendo ${n} foto${n === 1 ? '' : 's'} de la N°${r.nOrden || ''}…`, 'info');
  return (async () => {
    try {
      const res = await fotosSubir(r.id, files, { col: 'repairs', carpetas: rfCarpetas(r.id) });
      const fotos = ((Array.isArray(r.fotos) ? r.fotos : []).concat(res.urls)).filter((u, i, a) => a.indexOf(u) === i);
      _rfEnMemoria(r.id, fotos);
      if (typeof toast === 'function') {
        if (res.fallas) toast(`⚠️ N°${r.nOrden || ''}: subieron ${res.urls.length} de ${n} fotos. ${res.motivo || ''}`, 'error');
        else toast(`✅ ${n} foto${n === 1 ? '' : 's'} guardada${n === 1 ? '' : 's'} en la N°${r.nOrden || ''}`, 'success');
      }
      return res;
    } catch (e) {
      console.error('fotos reparación:', e);
      if (typeof toast === 'function') toast(`⚠️ No se subieron las fotos de la N°${r.nOrden || ''}. Abrila y agregalas de nuevo.`, 'error');
      return null;
    }
  })();
}

// ── 📱 Desde el celu (QR) ─────────────────────────────────────
// Igual que en el stock (catalogo-stock.js): la compu muestra un QR, el celu
// abre fotos-celu.html?rep=ID y las fotos aparecen acá a medida que llegan.
function rfUrlCelu(id) {
  const base = (typeof location !== 'undefined' && /^https?:/.test(location.origin)) ? location.origin : 'https://stock-celulares-final.vercel.app';
  return `${base}/fotos-celu.html?rep=${encodeURIComponent(id)}`;
}

function rfQrCelu(id) {
  id = id || _rfId;
  if (!id) { if (typeof toast === 'function') toast('Primero guardá la reparación, después le sacás las fotos desde el celu', 'info'); return; }
  rfQrCerrar();
  const r = (typeof REPAIRS !== 'undefined' ? REPAIRS : []).find(x => x.id === id);
  const url = rfUrlCelu(id);
  const ov = document.createElement('div');
  ov.id = 'rf-qr';
  ov.className = 'cat-qr-ov';
  ov.innerHTML = `<div class="cat-qr-caja">
      <button type="button" class="cat-qr-x" onclick="rfQrCerrar()">✕</button>
      <h3>📱 Fotos desde el celu</h3>
      <p class="cat-qr-eq">${_rfEsc([r && r.nOrden ? 'N°' + r.nOrden : '', r && r.marca, r && r.modelo].filter(Boolean).join(' · ') || 'Reparación')}</p>
      <div class="cat-qr-img">${typeof qrSvg === 'function' ? qrSvg(url, 52) : ''}</div>
      <p class="cat-qr-paso">Abrí la cámara del celu y apuntá al código.<br>Sacá las fotos y van a ir apareciendo acá.</p>
      <div class="cat-qr-fotos" id="rf-qr-fotos"></div>
      <p class="cat-qr-link"><input readonly value="${_rfEsc(url)}" onclick="this.select()"></p>
      <button type="button" class="btn-primary cat-qr-listo" onclick="rfQrCerrar()">Listo</button>
    </div>`;
  ov.addEventListener('click', e => { if (e.target === ov) rfQrCerrar(); });
  document.body.appendChild(ov);
  let antes = null;
  _rfQrUnsub = db.collection('repairs').doc(id).onSnapshot(d => {
    const fotos = (d.exists && Array.isArray(d.data().fotos)) ? d.data().fotos : [];
    const box = document.getElementById('rf-qr-fotos');
    if (box) {
      box.innerHTML = fotos.length
        ? `<b>${fotos.length} foto${fotos.length === 1 ? '' : 's'}</b><div>${fotos.map(u => `<img src="${_rfEsc(u)}" alt="">`).join('')}</div>`
        : '<span>Esperando fotos…</span>';
    }
    if (antes !== null && fotos.length > antes && typeof toast === 'function') toast('📷 Llegó una foto del celu', 'success');
    antes = fotos.length;
    _rfEnMemoria(id, fotos.slice());
    if (_rfId === id) { _rfFotos = fotos.slice(); rfPintar(); }
  }, e => console.error('qr celu rep:', e));
}

function rfQrCerrar() {
  if (_rfQrUnsub) { _rfQrUnsub(); _rfQrUnsub = null; }
  const ov = typeof document !== 'undefined' && document.getElementById('rf-qr');
  if (ov) ov.remove();
  // Si se abrió desde la ficha, que muestre las fotos nuevas
  const id = window._rfQrDesdeFicha;
  window._rfQrDesdeFicha = null;
  if (id && typeof openRepairDetail === 'function') try { openRepairDetail(id); } catch (e) {}
}

// ── En la ficha de la reparación ───────────────────────────────
function rfFotosHtml(r) {
  if (!r) return '';
  const fotos = Array.isArray(r.fotos) ? r.fotos : [];
  const vieja = r.foto && !fotos.length ? [r.foto] : [];   // la foto suelta de antes
  const todas = fotos.concat(vieja);
  const id = _rfEsc(r.id || '');
  return `<div class="det-row det-row--full tp-bloque">
    <span class="det-label">📷 Fotos del equipo${todas.length ? ` (${todas.length})` : ''}</span>
    <div class="photo-gallery">${todas.map(u => `<div class="photo-thumb"><img src="${_rfEsc(u)}" alt="" loading="lazy" onclick="rfVer(this.src)"></div>`).join('')}
      <button type="button" class="photo-add photo-celu" onclick="window._rfQrDesdeFicha='${id}'; rfQrCelu('${id}')"><span>📱</span><span class="photo-add-lbl">Agregar desde el celu</span></button>
    </div>
  </div>`;
}
