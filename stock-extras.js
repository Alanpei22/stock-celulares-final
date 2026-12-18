// ══════════════════════════════════════════
//  STOCK EXTRAS — Batch ops + Fotos múltiples
// ══════════════════════════════════════════

// ── F9: Batch operations ────────────────────
let _batchMode = false;
let _batchSelected = new Set();

// 👁 "Solo elegidos": la lista muestra nada más los seleccionados. Sirve
// sobre todo al venir del control de stock con los que faltan: ves justo lo
// que vas a borrar o cambiar, sin buscarlos entre todos.
let _batchSoloSel = false;
let _batchOrigen = '';      // 'control' si la selección vino del control de stock

function enterBatchMode() {
  _batchMode = true;
  _batchSelected.clear();
  _batchSoloSel = false;
  _batchOrigen = '';
  document.body.classList.add('batch-mode');
  document.getElementById('batch-toolbar')?.classList.remove('hidden');
  _updateBatchUI();
  if (typeof debounceRender === 'function') debounceRender();
  else if (typeof render === 'function') render();
}

function exitBatchMode() {
  _batchMode = false;
  _batchSelected.clear();
  _batchSoloSel = false;
  _batchOrigen = '';
  document.body.classList.remove('batch-mode');
  document.getElementById('batch-toolbar')?.classList.add('hidden');
  if (typeof debounceRender === 'function') debounceRender();
  else if (typeof render === 'function') render();
}

function isBatchMode() { return _batchMode; }

function toggleBatchSelection(id) {
  if (!_batchMode) return false;
  if (_batchSelected.has(id)) _batchSelected.delete(id);
  else _batchSelected.add(id);
  _updateBatchUI();
  const card = document.querySelector(`.card[data-stock-id="${id}"]`);
  if (card) card.classList.toggle('card-selected', _batchSelected.has(id));
  return true;
}

function _updateBatchUI() {
  const count = _batchSelected.size;
  const el = document.getElementById('batch-count');
  if (el) el.textContent = count === 0 ? 'Tocá para seleccionar'
    : `${count} seleccionado${count !== 1 ? 's' : ''}${_batchOrigen === 'control' ? ' · del control de stock' : ''}`;
  const solo = document.getElementById('batch-solo');
  if (solo) solo.textContent = _batchSoloSel ? '👁 Ver todos' : '👁 Solo elegidos';
}

// Para el filtro de la lista (_stockFiltrado, app.js)
function batchOcultar(p) {
  return _batchMode && _batchSoloSel && !_batchSelected.has(p.id);
}
function batchSoloElegidos() {
  _batchSoloSel = !_batchSoloSel;
  _updateBatchUI();
  if (typeof render === 'function') render();
}

// Entra a la selección con estos equipos ya marcados (lo usa el control de
// stock: "☑️ Borrar o modificar estos").
function batchSeleccionar(ids, op = {}) {
  enterBatchMode();
  const hay = new Set((typeof STOCK !== 'undefined' ? STOCK : []).map(p => p.id));
  (ids || []).forEach(id => { if (hay.has(id)) _batchSelected.add(id); });
  _batchSoloSel = !!op.soloElegidos;
  _batchOrigen = op.origen || '';
  _updateBatchUI();
  if (typeof render === 'function') render();
  return _batchSelected.size;
}

function _batchItems() {
  return Array.from(_batchSelected).map(id => STOCK.find(x => x.id === id)).filter(Boolean);
}
function _batchNombre(p) {
  const marca = (typeof marcaCanon === 'function') ? marcaCanon(p.marca) : String(p.marca || '').trim();
  const repite = marca && String(p.modelo || '').toLowerCase().startsWith(marca.toLowerCase());
  return [repite ? '' : marca, p.modelo, p.almacenamiento].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim() || '(sin nombre)';
}
// La lista para el cartel de confirmación (no más de 15 renglones)
function _batchListaTexto(items) {
  const l = items.slice(0, 15).map(p => '• ' + _batchNombre(p) + (p.imei ? ' · IMEI …' + String(p.imei).slice(-5) : ''));
  if (items.length > 15) l.push(`… y ${items.length - 15} más`);
  return l.join('\n');
}

// ── 🗑️ Eliminar varios ──
// Alan (18/12): "estoy haciendo un control de stock de los equipos, necesito
// una forma de después hacer un borrado o modificación de forma masiva".
// Antes había que abrir uno por uno y tocar Eliminar. Hace lo mismo que el
// Eliminar de la ficha (borra el equipo, lo anota en 📜 Movimientos de stock
// y borra sus fotos), pero NUNCA toca la caja: si alguno figura vendido, la
// venta queda como está (en la ficha se pregunta uno por uno; acá, de a
// muchos, es fácil borrar plata sin querer).
async function batchEliminar() {
  if (!_batchSelected.size) { toast('Seleccioná al menos uno', 'info'); return; }
  if (typeof tpFrenar === 'function' && tpFrenar('borrar', 'borrar equipos')) return;
  const items = _batchItems();
  if (!items.length) return;
  const n = items.length;
  const vendidos = items.filter(p => p.vendido).length;
  const reservados = items.filter(p => !p.vendido && p.reservado).length;
  const avisos = [
    vendidos ? `• ${vendidos} figura${vendidos === 1 ? '' : 'n'} VENDIDO${vendidos === 1 ? '' : 'S'}: se borra${vendidos === 1 ? '' : 'n'} del stock, la venta en la caja no se toca.` : '',
    reservados ? `• ${reservados} está${reservados === 1 ? '' : 'n'} RESERVADO${reservados === 1 ? '' : 'S'} (con seña de un cliente).` : '',
  ].filter(Boolean).join('\n');
  if (!confirm(`🗑️ ¿Eliminar ${n} equipo${n === 1 ? '' : 's'} del stock?\n\n${_batchListaTexto(items)}\n\n${avisos ? avisos + '\n\n' : ''}No se puede deshacer. Queda anotado en 📜 Movimientos de stock.`)) return;
  // De a muchos, una segunda llave: escribir cuántos son
  if (n >= 5) {
    const r = prompt(`Para confirmar, escribí cuántos equipos vas a borrar (${n}):`);
    if (r == null) return;
    if (String(r).trim() !== String(n)) { toast('El número no coincide: no se borró nada', 'info'); return; }
  }
  const detalle = _batchOrigen === 'control' ? 'borrado de a varios, después del control de stock' : 'borrado de a varios';
  let hechos = 0;
  try {
    // Firestore acepta hasta 500 operaciones por tanda
    for (let i = 0; i < items.length; i += 400) {
      const batch = db.batch();
      const parte = items.slice(i, i + 400);
      parte.forEach(p => batch.delete(db.collection('stock').doc(p.id)));
      await batch.commit();
      hechos += parte.length;
      parte.forEach(p => {
        if (typeof movStock === 'function') movStock({ tipo: 'equipo', id: p.id, doc: p, cant: p.vendido ? 0 : -1, motivo: 'baja', detalle });
        if (typeof catBorrarFotosDe === 'function') catBorrarFotosDe(p);
      });
    }
  } catch (e) {
    console.error('batchEliminar:', e && e.code);
    const perm = /permission/i.test(String((e && (e.code || e.message)) || ''));
    toast(hechos ? `Se borraron ${hechos} de ${n}. El resto no: ${perm ? 'tu usuario no tiene permiso para borrar' : 'revisá la señal y probá de nuevo'}.`
                 : `No se borró nada: ${perm ? 'tu usuario no tiene permiso para borrar' : 'revisá la señal y probá de nuevo'}.`, 'error');
    if (!hechos) return;
  }
  if (hechos === n) toast(`🗑️ ${n} equipo${n === 1 ? '' : 's'} eliminado${n === 1 ? '' : 's'}`, 'success');
  exitBatchMode();
}

// ── ✏️ Modificar varios ──
// Un cuadro con lo que se puede cambiar a todos juntos. Lo que queda en
// "No cambiar" no se toca (cada equipo conserva lo suyo).
const BATCH_ESTADOS = ['Nuevo', 'Usado', 'Reacondicionado'];
const BATCH_UBIC = { exhibicion: 'Exhibición', deposito: 'Depósito', ninguna: '' };

// Lo que hay que escribir en UN equipo. Pura: se prueba sola.
//   f = { estado, ubic, precio, moneda: 'ars'|'usd', garantia, nota }
function batchCambios(p, f, dolar) {
  const upd = {};
  if (f.estado && BATCH_ESTADOS.includes(f.estado) && f.estado !== p.estado) upd.estado = f.estado;
  if (f.ubic && f.ubic in BATCH_UBIC && BATCH_UBIC[f.ubic] !== (p.ubicacion || '')) upd.ubicacion = BATCH_UBIC[f.ubic];
  const precio = Number(f.precio) || 0;
  if (precio > 0 && !p.vendido) {
    if (f.moneda === 'usd') {
      if (dolar > 0) { upd.precioUSD = precio; upd.moneda = 'usd'; upd.precio = Math.round(precio * dolar); }
    } else {
      upd.precio = Math.round(precio); upd.moneda = 'ars';
      if (p.precioUSD != null) upd.precioUSD = null;   // se borra (ver batchModificarGuardar)
    }
  }
  const g = f.garantia === '' || f.garantia == null ? null : parseInt(f.garantia, 10);
  if (g != null && !isNaN(g) && g >= 0 && g !== (Number(p.garantiaMeses) || 0)) upd.garantiaMeses = g > 0 ? g : null;
  const nota = String(f.nota || '').trim();
  if (nota) upd.notas = [String(p.notas || '').trim(), nota].filter(Boolean).join(' · ');
  return upd;
}

function batchModificar() {
  if (!_batchSelected.size) { toast('Seleccioná al menos uno', 'info'); return; }
  if (typeof tpFrenar === 'function' && tpFrenar('stock', 'editar equipos')) return;
  const n = _batchSelected.size;
  document.getElementById('bm-modal')?.remove();
  const m = document.createElement('div');
  m.id = 'bm-modal';
  m.className = 'modal-overlay';
  const opt = (v, t) => `<option value="${v}">${t}</option>`;
  m.innerHTML = `
  <div class="modal-card form-card" style="max-width:480px;width:100%">
    <div class="modal-header">
      <h3>✏️ Modificar ${n} equipo${n === 1 ? '' : 's'}</h3>
      <button class="modal-close" onclick="document.getElementById('bm-modal').remove()">✕</button>
    </div>
    <div class="modal-body" style="display:flex;flex-direction:column;gap:12px">
      <p style="margin:0;color:var(--text3);font-size:13px">Lo que dejes en "No cambiar" queda como está en cada equipo.</p>
      <label class="bm-campo"><span>Estado</span>
        <select id="bm-estado" class="fi">${opt('', 'No cambiar')}${BATCH_ESTADOS.map(e => opt(e, e)).join('')}</select></label>
      <label class="bm-campo"><span>Dónde está</span>
        <select id="bm-ubic" class="fi">${opt('', 'No cambiar')}${opt('exhibicion', '📺 Exhibición')}${opt('deposito', '📦 Depósito')}${opt('ninguna', 'Sin ubicación')}</select></label>
      <label class="bm-campo"><span>Precio de venta (el mismo para todos)</span>
        <div style="display:flex;gap:6px">
          <select id="bm-moneda" class="fi" style="flex:0 0 92px">${opt('ars', '$')}${opt('usd', 'u$')}</select>
          <input id="bm-precio" class="fi" type="number" min="0" inputmode="decimal" placeholder="No cambiar" style="flex:1;min-width:0">
        </div></label>
      <label class="bm-campo"><span>Garantía (meses)</span>
        <input id="bm-garantia" class="fi" type="number" min="0" max="36" inputmode="numeric" placeholder="No cambiar · 0 = sin garantía"></label>
      <label class="bm-campo"><span>Agregar una nota</span>
        <input id="bm-nota" class="fi" maxlength="120" placeholder="Ej: controlado 18/12 · se suma a la nota que ya tenga"></label>
    </div>
    <div class="modal-footer" style="display:flex;gap:8px;justify-content:flex-end;padding:12px 16px">
      <button class="btn-secondary" onclick="document.getElementById('bm-modal').remove()">Cancelar</button>
      <button class="btn-primary" id="bm-ok" onclick="batchModificarGuardar()">Guardar en los ${n}</button>
    </div>
  </div>`;
  m.addEventListener('click', e => { if (e.target === m) m.remove(); });
  document.body.appendChild(m);
}

async function batchModificarGuardar() {
  const v = id => (document.getElementById(id) || {}).value || '';
  const f = { estado: v('bm-estado'), ubic: v('bm-ubic'), precio: v('bm-precio'), moneda: v('bm-moneda') || 'ars', garantia: v('bm-garantia'), nota: v('bm-nota') };
  const dolar = (typeof dolarBlue !== 'undefined' && dolarBlue) ? dolarBlue : 0;
  if (Number(f.precio) > 0 && f.moneda === 'usd' && !dolar) { toast('No tengo la cotización del dólar: poné el precio en pesos', 'error'); return; }
  if (!f.estado && !f.ubic && !(Number(f.precio) > 0) && f.garantia === '' && !f.nota.trim()) { toast('No elegiste nada para cambiar', 'info'); return; }
  const items = _batchItems();
  const cambios = items.map(p => ({ p, upd: batchCambios(p, f, dolar) })).filter(x => Object.keys(x.upd).length);
  if (!cambios.length) { toast('Ya estaban todos así: no hay nada que cambiar', 'info'); return; }
  const vendidosConPrecio = Number(f.precio) > 0 ? items.filter(p => p.vendido).length : 0;
  const que = [
    f.estado ? `estado → ${f.estado}` : '',
    f.ubic ? `dónde → ${BATCH_UBIC[f.ubic] || 'sin ubicación'}` : '',
    Number(f.precio) > 0 ? `precio → ${f.moneda === 'usd' ? 'u$' : '$'}${Number(f.precio).toLocaleString('es-AR')}` : '',
    f.garantia !== '' ? `garantía → ${parseInt(f.garantia, 10) > 0 ? parseInt(f.garantia, 10) + ' meses' : 'sin garantía'}` : '',
    f.nota.trim() ? `nota: "${f.nota.trim()}"` : '',
  ].filter(Boolean).join('\n• ');
  // Un precio fuera de lugar en la página pública lo ve cualquiera
  if (Number(f.precio) > 0 && cambios.some(x => x.p.publicar) && typeof catConfirmarPublicacion === 'function'
      && !catConfirmarPublicacion(f.moneda === 'usd' ? Math.round(Number(f.precio) * dolar) : Number(f.precio), f.moneda === 'usd')) return;
  if (!confirm(`✏️ ¿Cambiar ${cambios.length} equipo${cambios.length === 1 ? '' : 's'}?\n\n• ${que}${vendidosConPrecio ? `\n\n(${vendidosConPrecio} vendido${vendidosConPrecio === 1 ? '' : 's'}: a esos no se les cambia el precio.)` : ''}`)) return;
  const btn = document.getElementById('bm-ok');
  if (btn) { btn.disabled = true; btn.textContent = '⏳ Guardando…'; }
  const DEL = firebase.firestore.FieldValue.delete();
  try {
    for (let i = 0; i < cambios.length; i += 400) {
      const batch = db.batch();
      cambios.slice(i, i + 400).forEach(({ p, upd }) => {
        const w = {};
        Object.keys(upd).forEach(k => { w[k] = upd[k] === null ? DEL : upd[k]; });
        batch.update(db.collection('stock').doc(p.id), w);
      });
      await batch.commit();
    }
  } catch (e) {
    console.error('batchModificar:', e && e.code);
    toast('No se pudo guardar: ' + (/permission/i.test(String((e && (e.code || e.message)) || '')) ? 'tu usuario no tiene permiso' : 'revisá la señal y probá de nuevo'), 'error');
    if (btn) { btn.disabled = false; btn.textContent = `Guardar en los ${_batchSelected.size}`; }
    return;
  }
  document.getElementById('bm-modal')?.remove();
  toast(`✏️ ${cambios.length} equipo${cambios.length === 1 ? '' : 's'} modificado${cambios.length === 1 ? '' : 's'}`, 'success');
  exitBatchMode();
}

function batchSelectAll() {
  document.querySelectorAll('#list .card[data-stock-id]').forEach(card => {
    const id = card.dataset.stockId;
    if (id) {
      _batchSelected.add(id);
      card.classList.add('card-selected');
    }
  });
  _updateBatchUI();
}

async function batchChangeUbicacion() {
  if (!_batchSelected.size) { toast('Seleccionalo al menos uno', 'info'); return; }
  const ubic = prompt('Nueva ubicacion:\n\n1 = Exhibicion\n2 = Deposito\n3 = Sin asignar\n\nIngresa numero o nombre:');
  if (!ubic) return;
  let val = ubic.trim();
  if (val === '1') val = 'Exhibición';
  else if (val === '2') val = 'Depósito';
  else if (val === '3') val = '';
  if (val && !['Exhibición','Depósito',''].includes(val)) {
    toast('Ubicación inválida', 'error'); return;
  }
  try {
    const batch = db.batch();
    _batchSelected.forEach(id => {
      batch.update(db.collection('stock').doc(id), { ubicacion: val });
    });
    await batch.commit();
    toast(`📍 ${_batchSelected.size} equipo(s) actualizados`, 'success');
    exitBatchMode();
  } catch (e) {
    console.error('batchChangeUbicacion:', e);
    toast('Error al actualizar', 'error');
  }
}

async function batchDescuento() {
  if (!_batchSelected.size) { toast('Seleccioná al menos uno', 'info'); return; }
  const raw = prompt(`Aplicar descuento sobre ${_batchSelected.size} equipo(s):\n\nIngresá el porcentaje (ej: 10 para 10% off, -5 para 5% más caro):`);
  const pct = parseFloat(raw);
  if (isNaN(pct) || pct === 0) return;
  if (Math.abs(pct) > 99) { toast('Porcentaje inválido', 'error'); return; }
  if (!confirm(`Confirmás aplicar ${pct > 0 ? 'descuento' : 'aumento'} de ${Math.abs(pct)}% sobre ${_batchSelected.size} equipo(s)?`)) return;

  try {
    const batch = db.batch();
    let countOk = 0;
    _batchSelected.forEach(id => {
      const p = STOCK.find(x => x.id === id);
      if (!p || !p.precio || p.vendido) return;
      const factor = 1 - (pct / 100);
      const nuevoPrecio = Math.round(p.precio * factor);
      const upd = { precio: nuevoPrecio };
      if (p.moneda === 'usd' && p.precioUSD) {
        upd.precioUSD = Math.round(p.precioUSD * factor * 100) / 100;
      }
      batch.update(db.collection('stock').doc(id), upd);
      countOk++;
    });
    if (!countOk) { toast('Ningún equipo válido para actualizar', 'info'); return; }
    await batch.commit();
    toast(`💸 ${pct > 0 ? '-' : '+'}${Math.abs(pct)}% aplicado a ${countOk} equipo(s)`, 'success');
    exitBatchMode();
  } catch (e) {
    console.error('batchDescuento:', e);
    toast('Error al aplicar descuento', 'error');
  }
}

// Exportar los seleccionados del modo selección múltiple.
// Antes armaba su PROPIO formato, distinto al del botón 📋 Lista: el mismo
// negocio mandaba dos mensajes con dos caras según de dónde salieran. Ahora
// los dos caminos abren el mismo cuadro y usan el mismo texto.
function batchExportWA() {
  if (!_batchSelected.size) { toast('Seleccioná al menos uno', 'info'); return; }
  const items = Array.from(_batchSelected).map(id => STOCK.find(x => x.id === id)).filter(Boolean);
  if (!items.length) return;
  openListaWaModal(items);
}

// Carteles de los seleccionados. Mismo camino que Exportar WA: el modo
// seleccion multiple elige y el cuadro de carteles hace el resto.
function batchCarteles() {
  if (!_batchSelected.size) { toast('Seleccioná al menos uno', 'info'); return; }
  const items = Array.from(_batchSelected).map(id => STOCK.find(x => x.id === id)).filter(Boolean);
  if (!items.length) return;
  if (typeof cartAbrir === 'function') cartAbrir(items);
}

// ── F6: Fotos múltiples (Firebase Storage) ──
function _getStorage() {
  if (typeof firebase === 'undefined' || !firebase.storage) return null;
  try { return firebase.storage(); } catch { return null; }
}

// La subida (achicar, en paralelo, en orden, con progreso) está en
// fotos-subir.js: la usan esta pantalla y la del celu (fotos-celu.html).
async function uploadStockPhotos(stockId, files) {
  const storage = _getStorage();
  if (!storage || typeof fotosSubir !== 'function') {
    toast('Firebase Storage no disponible (revisá setup)', 'error');
    return [];
  }
  files = Array.from(files || []);
  const n = files.length;
  try {
    const { urls, fallas, motivo } = await fotosSubir(stockId, files, {
      storage, db,
      alProgreso: ({ hechas, total, pct }) => {
        if (pct < 100) toast(`📤 Subiendo fotos… ${hechas}/${total} · ${pct}%`, 'info');
      },
    });
    const p = (typeof STOCK !== 'undefined') ? STOCK.find(x => x.id === stockId) : null;
    if (p && urls.length) p.fotos = [...(p.fotos || []), ...urls.filter(u => !(p.fotos || []).includes(u))];
    if (!urls.length) toast('No se pudo subir ninguna foto. ' + (motivo || ''), 'error');
    else if (fallas) toast(`⚠️ Subieron ${urls.length} de ${n} fotos. ${motivo || 'Probá de nuevo con las que faltan.'}`, 'error');
    else toast(`✅ ${urls.length} foto${urls.length === 1 ? '' : 's'} subida${urls.length === 1 ? '' : 's'}`, 'success');
    return urls;
  } catch (e) {
    console.error('uploadStockPhotos:', e);
    toast('No se pudo subir las fotos', 'error');
    return [];
  }
}

async function deleteStockPhoto(stockId, photoUrl) {
  if (!confirm('¿Eliminar esta foto?')) return;
  const storage = _getStorage();
  try {
    if (storage) {
      try {
        const ref = storage.refFromURL(photoUrl);
        await ref.delete();
      } catch (e) { console.warn('No se pudo borrar de Storage:', e); }
    }
    const p = STOCK.find(x => x.id === stockId);
    const fotos = (p?.fotos || []).filter(u => u !== photoUrl);
    await db.collection('stock').doc(stockId).update({ fotos });
    toast('Foto eliminada', 'info');
    if (typeof openDetail === 'function') openDetail(stockId);
  } catch (e) {
    console.error('deleteStockPhoto:', e);
    toast('Error al eliminar foto', 'error');
  }
}

function viewPhotoFullscreen(url) {
  const overlay = document.createElement('div');
  overlay.className = 'photo-fullscreen';
  overlay.innerHTML = `<img src="${url}" alt=""><button class="photo-fs-close">✕</button>`;
  overlay.onclick = () => overlay.remove();
  document.body.appendChild(overlay);
}

function _onStockPhotoFileChange(e) {
  const files = Array.from(e.target.files || []);
  if (!files.length) return;
  const id = e.target.dataset.stockId;
  if (!id) return;
  uploadStockPhotos(id, files).then(() => {
    e.target.value = '';
    if (typeof openDetail === 'function') openDetail(id);
  });
}

function buildPhotoGalleryHTML(p) {
  const fotos = p.fotos || [];
  const id = p.id;
  let html = '<div class="photo-gallery">';
  fotos.forEach((url, i) => {
    html += `<div class="photo-thumb">
      <img src="${url}" alt="" onclick="viewPhotoFullscreen('${url}')">
      <button class="photo-del" onclick="deleteStockPhoto('${id}', '${url}')">🗑</button>
      ${i === 0 ? '<span class="photo-portada">Portada</span>' : `<button class="photo-star" title="Usar de portada" onclick="catPortada('${id}', '${url}')">⭐</button>`}
    </div>`;
  });
  if (!p.vendido) {
    html += `<label class="photo-add">
      <input type="file" accept="image/*,.heic,.heif" multiple data-stock-id="${id}" onchange="_onStockPhotoFileChange(event)" style="display:none">
      <span>📷</span>
      <span class="photo-add-lbl">Agregar foto${fotos.length > 0 ? 's' : ''}</span>
    </label>
    <button type="button" class="photo-add photo-celu" onclick="window._catQrDesdeFicha='${id}';catQrCelu('${id}')">
      <span>📱</span><span class="photo-add-lbl">Desde el celu</span>
    </button>`;
  }
  html += '</div>';
  return html;
}

// ══════════════════════════════════════════
//  LISTA DE EQUIPOS PARA WHATSAPP
//  ─────────────────────────────────────────
//  Los clientes piden "mandame qué tenés". Esto arma el texto con LO QUE
//  ESTÁS VIENDO: filtrás arriba como siempre (marca, estado, precio) y el
//  botón convierte esa misma lista en un mensaje.
//
//  Decisiones tomadas con el dueño:
//   · Agrupado por marca, una línea por equipo.
//   · En los iPhone va la salud de batería: es lo primero que preguntan.
//   · Solo equipos disponibles: nunca vendidos ni reservados. Ofrecer algo
//     reservado y que te lo pidan es quedar mal con dos clientes a la vez.
//   · Todo en pesos, aunque el equipo esté cargado en dólares.
// ══════════════════════════════════════════

// El precio en pesos, como NÚMERO. Si el equipo está cargado en dólares se
// convierte con la cotización que la app ya tiene.
// Se usa para mostrar Y para ordenar: ordenando por `precio` a secas, un
// equipo en dólares vale 0 y se iba al principio de la lista aunque fuera el
// más caro.
function _listaPrecioNum(p) {
  const ars = Number(p.precio) || 0;
  if (ars > 0) return ars;
  const usd = Number(p.precioUSD) || 0;
  const dolar = (typeof dolarBlue === 'number' && dolarBlue > 0) ? dolarBlue
              : (typeof getCurrentDolar === 'function' ? (getCurrentDolar() || 0) : 0);
  if (usd > 0 && dolar > 0) return Math.round(usd * dolar);
  return 0;
}

function _listaPrecio(p) {
  const n = _listaPrecioNum(p);
  if (n > 0) return '$' + n.toLocaleString('es-AR');
  // Cargado en dólares pero sin cotización a mano: mejor el número real que
  // un "consultar" que no dice nada.
  const usd = Number(p.precioUSD) || 0;
  return usd > 0 ? 'u$' + usd.toLocaleString('es-AR') : 'consultar';
}

// ¿Es un iPhone? Se mira marca y modelo porque en el stock aparece cargado de
// las dos formas ("Apple" + "iPhone 11", o directamente marca "iPhone").
function _esIphone(p) {
  return /iphone|apple/i.test(`${p.marca || ''} ${p.modelo || ''}`);
}

// Una línea de equipo: modelo · memoria · estado — precio
function _listaLinea(p) {
  const partes = [p.modelo || 'Equipo'];
  if (p.almacenamiento) partes.push(p.almacenamiento);
  if (p.estado) partes.push(p.estado);
  // La batería en todos los usados que la tengan cargada (antes solo los iPhone)
  if (Number(p.bateria) > 0 && p.estado !== 'Nuevo') partes.push('🔋' + p.bateria + '%');
  return `• ${partes.join(' · ')} — ${_listaPrecio(p)}`;
}

const LISTA_HEADER_DEF = '📱 *EQUIPOS DISPONIBLES* — {NEGOCIO}\n_Actualizado {FECHA}_';
const LISTA_FOOTER_DEF = '📍 {DIRECCION}\n🕐 {HORARIO}\n_Consultanos por otros modelos_ 👋';

function _listaTpl(clave, porDefecto) {
  const t = (typeof WA_TEMPLATES !== 'undefined' && WA_TEMPLATES) ? WA_TEMPLATES[clave] : null;
  const bd = (typeof BIZ_DATA !== 'undefined' && BIZ_DATA) || {};
  return (t || porDefecto)
    .replace(/{NEGOCIO}/g, (typeof window !== 'undefined' && window._DAKI_NAME) || 'TechPoint')
    // La fecha sale de todayAR() (yyyy-mm-dd) y se da vuelta a mano: con
    // toLocaleDateString el mismo código imprime "5/9" o "05/09" según el
    // dispositivo, y la lista se manda desde el celu y desde la compu.
    .replace(/{FECHA}/g, (() => {
      const h = (typeof todayAR === 'function') ? todayAR() : new Date().toISOString().slice(0, 10);
      const [, m, d] = h.split('-');
      return `${d}/${m}`;
    })())
    .replace(/{DIRECCION}/g, bd.dir || '')
    .replace(/{HORARIO}/g, bd.extra || '')
    .replace(/{TELEFONO}/g, bd.tel || '');
}

// Arma el texto completo. `equipos` ya viene filtrado.
function armarListaWa(equipos) {
  const dispo = (equipos || []).filter(p => !p.vendido && !p.reservado);
  if (!dispo.length) return '';

  // Agrupado por marca, las marcas alfabéticas y adentro por precio.
  const porMarca = {};
  dispo.forEach(p => {
    const m = (p.marca || 'Otros').trim() || 'Otros';
    (porMarca[m] = porMarca[m] || []).push(p);
  });
  const bloques = Object.keys(porMarca).sort((a, b) => a.localeCompare(b, 'es')).map(m => {
    const lineas = porMarca[m]
      .sort((a, b) => _listaPrecioNum(a) - _listaPrecioNum(b))
      .map(_listaLinea).join('\n');
    return `*${m.toUpperCase()}*\n${lineas}`;
  });

  return [_listaTpl('lista_header', LISTA_HEADER_DEF), bloques.join('\n\n'),
          _listaTpl('lista_footer', LISTA_FOOTER_DEF)]
    .filter(Boolean).join('\n\n');
}

// ── Modal ─────────────────────────────────
// _listaBase = todos los equipos que se pueden ofrecer (ni vendidos ni
// reservados). _listaSel = los tildados.
//
// EL FILTRO MANDA: al cambiarlo, quedan elegidos exactamente los que se ven.
// Antes la selección se mantenía entre filtros (para poder juntar dos marcas)
// y era una trampa: filtrabas Motorola, veías tres tildados, y en el mensaje
// seguían yendo los otros quince de antes. Para mandar solo los Motorola
// había que acordarse de sacar el filtro, tocar Ninguno y volver a filtrar.
// Ahora filtrás y ya está; si querés sacar alguno, lo destildás.
let _listaBase = [];
let _listaSel  = new Set();

const _lwaV = id => (document.getElementById(id)?.value || '').trim();
const _lwaN = id => { const n = parseInt(String(_lwaV(id)).replace(/[^\d]/g, ''), 10); return isNaN(n) ? 0 : n; };

// Los que se ven ahora, según los filtros del cuadro.
function _listaVisibles() {
  const q      = _lwaV('lwa-f-buscar');
  const marca  = _lwaV('lwa-f-marca');
  const estado = _lwaV('lwa-f-estado');
  const min    = _lwaN('lwa-f-min');
  const max    = _lwaN('lwa-f-max');
  return _listaBase.filter(p => {
    if (marca && p.marca !== marca) return false;
    if (estado && p.estado !== estado) return false;
    const pr = _listaPrecioNum(p);   // el precio en pesos, el mismo que se muestra
    if (min > 0 && pr < min) return false;
    if (max > 0 && pr > max) return false;
    if (q) {
      const hay = `${p.marca || ''} ${p.modelo || ''} ${p.almacenamiento || ''}`;
      return (typeof searchMatch === 'function')
        ? searchMatch(hay, q)
        : hay.toLowerCase().includes(q.toLowerCase());
    }
    return true;
  });
}

// `preSel` = equipos ya elegidos desde afuera (modo selección múltiple).
// Sin eso, la base es todo lo que se puede ofrecer.
function openListaWaModal(preSel) {
  const modal = document.getElementById('listawa-modal');
  if (!modal) return;
  const todos = (Array.isArray(preSel) && preSel.length)
    ? preSel
    : (typeof STOCK !== 'undefined' ? STOCK : []);
  _listaBase = todos.filter(p => !p.vendido && !p.reservado);

  // Los filtros del cuadro arrancan con lo que tengas puesto en la pantalla
  // de atrás, y de ahí en más mandan los de acá.
  // Si venís de elegir equipos a mano, arrancan LIMPIOS: un filtro heredado
  // podría esconder justo los que acabás de seleccionar.
  const set = (k, v) => { const el = document.getElementById(k); if (el) el.value = v == null ? '' : String(v); };
  const de = id => (preSel ? '' : (document.getElementById(id)?.value || ''));
  set('lwa-f-buscar', de('search'));
  set('lwa-f-marca',  de('f-marca'));
  set('lwa-f-estado', de('f-estado'));
  set('lwa-f-min',    de('f-min'));
  set('lwa-f-max',    de('f-max'));
  _listaMarcasSelect();

  // Arrancan tildados los que se ven: lo más común es mandar eso. Sacar dos
  // es más rápido que tildar quince.
  _listaSel = new Set(_listaVisibles().map(p => p.id));

  const ocultos = todos.length - _listaBase.length;
  const nota = document.getElementById('listawa-nota');
  if (nota) {
    nota.textContent = _listaBase.length
      ? 'Filtrá y destildá los que no querés mandar.'
        + (ocultos > 0 ? ` (${ocultos} vendido/reservado queda afuera)` : '')
      : 'No hay equipos disponibles para ofrecer.';
  }
  _listaRenderSel();

  document.getElementById('listawa-overlay')?.classList.remove('hidden');
  modal.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

// Carga el desplegable de marcas con las que hay de verdad para ofrecer.
function _listaMarcasSelect() {
  const sel = document.getElementById('lwa-f-marca');
  if (!sel) return;
  const previo = sel.value;
  const marcas = [...new Set(_listaBase.map(p => p.marca).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
  sel.innerHTML = '<option value="">Todas las marcas</option>'
    + marcas.map(m => `<option value="${esc(m)}">${esc(m)}</option>`).join('');
  if (marcas.includes(previo)) sel.value = previo;
}

// Al mover un filtro, quedan elegidos los que se ven y nada más.
function listaFiltrar() {
  _listaSel = new Set(_listaVisibles().map(p => p.id));
  _listaRenderSel();
}

function listaLimpiarFiltros() {
  ['lwa-f-buscar', 'lwa-f-marca', 'lwa-f-estado', 'lwa-f-min', 'lwa-f-max'].forEach(k => {
    const el = document.getElementById(k); if (el) el.value = '';
  });
  listaFiltrar();
}

// Dibuja la lista de tildes y regenera el texto.
function _listaRenderSel() {
  const visibles = _listaVisibles();
  const cont = document.getElementById('listawa-sel');
  if (cont) {
    cont.innerHTML = visibles.length ? visibles.map(p => {
      const on = _listaSel.has(p.id);
      const specs = [p.almacenamiento, p.estado].filter(Boolean).join(' · ');
      return `<label class="lwa-item${on ? ' lwa-item--on' : ''}" data-id="${esc(p.id)}">
        <input type="checkbox" ${on ? 'checked' : ''} onchange="listaTogglePick('${esc(p.id)}')">
        <span class="lwa-item-txt">
          <span class="lwa-item-nom">${esc(p.marca || '')} ${esc(p.modelo || '')}</span>
          ${specs ? `<span class="lwa-item-meta">${esc(specs)}</span>` : ''}
        </span>
        <b class="lwa-item-precio">${_listaPrecio(p)}</b>
      </label>`;
    }).join('') : '<p class="lwa-vacio">Ningún equipo con estos filtros.</p>';
  }
  _listaCuenta();
  _listaRegenerar();
}

// El renglón de arriba de la lista.
function _listaCuenta() {
  const cuenta = document.getElementById('listawa-cuenta');
  if (!cuenta) return;
  const visibles = _listaVisibles();
  cuenta.textContent = `${_listaSel.size} de ${visibles.length} elegido${visibles.length !== 1 ? 's' : ''}`;
}

// Rearma el texto con TODO lo tildado, esté o no a la vista.
// Pisa lo que haya en el cuadro: el orden de uso es elegir primero y retocar
// el texto al final.
//
// OJO CON ESTO: lo primero que se ve en el cuadro es el ENCABEZADO, que nunca
// cambia. Al destildar un equipo la parte visible queda igual y parece que no
// pasó nada (los equipos están más abajo). Por eso el rótulo dice cuántos
// equipos y cuántos caracteres tiene, y el cuadro pega un destello: son las
// dos únicas señales de que se rearmó.
function _listaRegenerar() {
  const ta = document.getElementById('listawa-txt');
  if (!ta) return;
  const elegidos = _listaBase.filter(p => _listaSel.has(p.id));
  ta.value = armarListaWa(elegidos);

  const rot = document.getElementById('listawa-rotulo');
  if (rot) {
    rot.textContent = elegidos.length
      ? `Mensaje · ${elegidos.length} equipo${elegidos.length !== 1 ? 's' : ''} · ${ta.value.length} caracteres`
      : 'Mensaje · sin equipos elegidos';
  }
  // Destello: sacar la clase, forzar el reflow y volver a ponerla, si no dos
  // cambios seguidos no se notan (el navegador no reinicia la animación).
  ta.classList.remove('lwa-flash');
  void ta.offsetWidth;
  ta.classList.add('lwa-flash');
}

function listaTogglePick(id) {
  if (_listaSel.has(id)) _listaSel.delete(id); else _listaSel.add(id);
  // Se toca SOLO esa fila. Rearmando la lista entera, el innerHTML nuevo
  // manda el scroll al principio: si estabas abajo eligiendo el equipo 12,
  // perdías el lugar en cada toque.
  const fila = document.querySelector('.lwa-item[data-id="' + String(id).replace(/"/g, '') + '"]');
  if (fila) fila.classList.toggle('lwa-item--on', _listaSel.has(id));
  _listaCuenta();
  _listaRegenerar();
}

// "Todos" y "Ninguno" trabajan sobre lo que está A LA VISTA: con un filtro
// puesto, es lo que uno espera que hagan.
function listaPickTodos(v) {
  const visibles = _listaVisibles();
  if (v) visibles.forEach(p => _listaSel.add(p.id));
  else   visibles.forEach(p => _listaSel.delete(p.id));
  _listaRenderSel();
}

function closeListaWaModal() {
  document.getElementById('listawa-overlay')?.classList.add('hidden');
  document.getElementById('listawa-modal')?.classList.add('hidden');
  document.body.style.overflow = '';
}

function listaWaCopiar(btn) {
  const txt = document.getElementById('listawa-txt')?.value || '';
  if (!txt) { toast('No hay nada para copiar', 'error'); return; }
  navigator.clipboard.writeText(txt).then(() => {
    if (btn) { const t = btn.textContent; btn.textContent = '✓ Copiado'; setTimeout(() => btn.textContent = t, 1600); }
  }).catch(() => toast('No se pudo copiar', 'error'));
}

// OJO: el link wa.me mete el texto en la URL y con listas largas se corta.
// Por eso el botón grande es Copiar y este avisa antes de romper el mensaje.
const _LISTA_WA_MAX = 1800;

function listaWaEnviar() {
  const txt = document.getElementById('listawa-txt')?.value || '';
  if (!txt) return;
  if (txt.length > _LISTA_WA_MAX &&
      !confirm(`La lista es larga (${txt.length} caracteres) y WhatsApp puede cortarla al abrirla por el link.\n\nConviene usar 📋 Copiar y pegarla en el chat.\n\n¿Abrir WhatsApp igual?`)) return;
  waAbrir('https://wa.me/?text=' + encodeURIComponent(txt));
}
