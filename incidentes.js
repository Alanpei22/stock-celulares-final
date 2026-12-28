// ══════════════════════════════════════════════════════════════
//  ⚠️ REGISTRO DE INCIDENTES (solo el dueño)
//  ─────────────────────────────────────────────────────────────
//  Alan (26/12): "¿qué pasa si un empleado cobra mal algo o rompe algo del
//  local?". Lo que sirve, pase lo que pase después, es tenerlo anotado en el
//  momento: qué día, quién, qué pasó, cuánto fue, una foto y qué se habló.
//  Esto lo guarda y saca una constancia para firmar, con lugar para que la
//  persona escriba SU versión. No descuenta nada de ningún sueldo: eso tiene
//  reglas propias y se ve con el contador o el abogado.
//
//  Dónde vive: en `caja_dueno_movimientos` con billetera: 'incidente'. Es la
//  colección que YA es solo del dueño en las reglas publicadas (una nueva la
//  podría leer cualquier empleado hasta publicar reglas nuevas), y todo lo que
//  lleva `billetera` queda afuera de la Caja Dueño y del informe financiero.
//  La foto va comprimida adentro, como las boletas de la billetera.
// ══════════════════════════════════════════════════════════════
'use strict';

const INC_TIPOS = ['💰 Cobro mal', '🔨 Rompió o dañó algo', '📦 Falta mercadería', '⏰ Llegó tarde o faltó', '🗣️ Problema con un cliente', '📝 Otro'];
const INC_FOTO_MAX = 600000;   // bytes (Firestore admite 1 MB por documento)
let _incLista = [], _incForm = null, _incQuien = '';

const _incCol = () => db.collection('caja_dueno_movimientos');
const _incEsc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const _incPlata = n => '$' + Math.round(Number(n) || 0).toLocaleString('es-AR');
const _incFecha = f => String(f || '').slice(0, 10).split('-').reverse().join('/');

// Lo que se guarda. Pura. Devuelve { doc } o { error }.
function incDoc(f, ahora) {
  const quien = String(f.quien || '').trim(), que = String(f.que || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.fecha || '')) return { error: 'Poné la fecha' };
  if (!quien) return { error: '¿Quién fue? Poné el nombre' };
  if (!que) return { error: 'Contá qué pasó' };
  const doc = { billetera: 'incidente', tipo: 'incidente', fecha: f.fecha, quien: quien.slice(0, 60), clase: INC_TIPOS.includes(f.clase) ? f.clase : INC_TIPOS[INC_TIPOS.length - 1],
    que: que.slice(0, 2000), perdida: Math.max(0, parseInt(String(f.perdida || '').replace(/[^\d]/g, ''), 10) || 0), medida: String(f.medida || '').trim().slice(0, 1000),
    ts: f.ts || ahora, editado: f.ts ? ahora : null };
  if (f.foto) doc.foto = f.foto;
  return { doc };
}
// Cuántos y cuánto, por persona
function incResumen(lista) {
  const m = {};
  (lista || []).forEach(x => { const k = String(x.quien || '').trim() || '—'; const o = m[k] || (m[k] = { quien: k, n: 0, perdida: 0 }); o.n++; o.perdida += Number(x.perdida) || 0; });
  return Object.values(m).sort((a, b) => b.n - a.n || b.perdida - a.perdida);
}

function _incDueno() { return typeof tpEsDueno !== 'function' || tpEsDueno(); }
async function incAbrir() {
  if (!_incDueno()) { toast('Esto lo ve solo el dueño', 'error'); return; }
  // La compu del local queda con la cuenta del dueño abierta: sin el PIN, un
  // empleado podría leer lo que hay anotado de otro
  if (typeof OWNER_MODE !== 'undefined' && !OWNER_MODE && typeof requireOwnerPin === 'function') {
    requireOwnerPin(() => _incCargar(), '⚠️ Registro de incidentes: PIN de dueño');
    return;
  }
  return _incCargar();
}
async function _incCargar() {
  _incEstilos();
  _incForm = null; _incQuien = '';
  _incPintar('<p class="inc-vacio">Cargando…</p>');
  try {
    const s = await _incCol().where('billetera', '==', 'incidente').get();
    _incLista = s.docs.map(d => Object.assign({}, d.data(), { id: d.id })).sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)) || String(b.ts).localeCompare(String(a.ts)));
    if (typeof cupoContar === 'function') cupoContar('caja_dueno_movimientos', s.size);
  } catch (e) { console.error('incidentes:', e && e.code); _incPintar('<p class="inc-vacio">No se pudo leer. Entrá con tu cuenta de dueño y probá de nuevo.</p>'); return; }
  _incLis();
}
function incCerrar() { document.getElementById('inc-ov')?.remove(); }
function _incPintar(html, tit) {
  let ov = document.getElementById('inc-ov');
  if (!ov) { ov = document.createElement('div'); ov.id = 'inc-ov'; ov.onclick = e => { if (e.target === ov && !_incForm) incCerrar(); }; document.body.appendChild(ov); }
  ov.innerHTML = `<div class="inc-box"><div class="inc-hd"><b>${tit || '⚠️ Registro de incidentes'}</b><button type="button" onclick="${_incForm ? '_incVolver()' : 'incCerrar()'}">✕</button></div>${html}</div>`;
}
function _incVolver() { _incForm = null; _incLis(); }
function _incFiltro(q) { _incQuien = q; _incLis(); }
function _incLis() {
  const res = incResumen(_incLista);
  const l = _incLista.filter(x => !_incQuien || x.quien === _incQuien);
  _incPintar(`
    <button type="button" class="inc-ok" onclick="incNuevo()">＋ Anotar algo que pasó</button>
    ${res.length ? `<div class="inc-chips"><button type="button" class="${_incQuien ? '' : 'on'}" onclick="_incFiltro('')">Todos · ${_incLista.length}</button>${
      res.map((r, i) => `<button type="button" class="${_incQuien === r.quien ? 'on' : ''}" onclick="_incFiltro(incResumen(_incLista)[${i}].quien)">${_incEsc(r.quien)} · ${r.n}${r.perdida ? ` · ${_incPlata(r.perdida)}` : ''}</button>`).join('')}</div>` : ''}
    ${l.length ? l.map(x => `<button type="button" class="inc-fila" onclick="incVer('${_incEsc(x.id)}')">
      <span><b>${_incEsc(x.clase)}</b><i>${_incFecha(x.fecha)}</i></span>
      <span class="inc-sub">👤 ${_incEsc(x.quien)}${x.perdida ? ` · ${_incPlata(x.perdida)}` : ''}${x.foto ? ' · 📷' : ''}</span>
      <span class="inc-que">${_incEsc(x.que)}</span></button>`).join('')
    : `<p class="inc-vacio">${_incLista.length ? 'Nada de esa persona.' : 'Todavía no hay nada anotado.<br>Sirve para dejar asentado un cobro mal hecho, algo que se rompió, un faltante… en el momento, con foto.'}</p>`}
    <p class="inc-nota">🔒 Solo lo ves vos. Los empleados no pueden abrirlo.</p>`);
}

function incNuevo() {
  _incForm = { fecha: (typeof _todayAR === 'function') ? _todayAR() : new Date().toISOString().slice(0, 10), quien: _incQuien, clase: INC_TIPOS[0], que: '', perdida: '', medida: '', foto: '' };
  _incFormPintar();
}
function incEditar(id) { const x = _incLista.find(y => y.id === id); if (x) { _incForm = Object.assign({}, x, { perdida: x.perdida || '' }); _incFormPintar(); } }
function _incGuardarCampos() {
  ['fecha', 'quien', 'que', 'perdida', 'medida'].forEach(k => { const el = document.getElementById('inc-' + k); if (el) _incForm[k] = el.value; });
}
function _incClase(i) { _incGuardarCampos(); _incForm.clase = INC_TIPOS[i]; _incFormPintar(); }
function _incFormPintar() {
  const f = _incForm;
  _incPintar(`
    <div class="inc-chips">${INC_TIPOS.map((t, i) => `<button type="button" class="${f.clase === t ? 'on' : ''}" onclick="_incClase(${i})">${t}</button>`).join('')}</div>
    <div class="inc-g2"><label>¿Quién?<input id="inc-quien" list="inc-nombres" autocomplete="off" value="${_incEsc(f.quien)}" placeholder="Nombre"></label>
      <label>¿Cuándo?<input id="inc-fecha" type="date" value="${_incEsc(f.fecha)}"></label></div>
    <datalist id="inc-nombres">${incResumen(_incLista).map(r => `<option value="${_incEsc(r.quien)}">`).join('')}</datalist>
    <label>¿Qué pasó?<textarea id="inc-que" rows="4" placeholder="Con tus palabras: qué se hizo, qué equipo o venta era, quién estaba">${_incEsc(f.que)}</textarea></label>
    <label>¿Cuánto se perdió? (si se sabe)<input id="inc-perdida" type="number" inputmode="numeric" value="${_incEsc(f.perdida)}" placeholder="$"></label>
    <label>¿Qué se hizo?<textarea id="inc-medida" rows="2" placeholder="Ej: lo hablamos, se avisó al cliente, se devolvió la diferencia">${_incEsc(f.medida)}</textarea></label>
    ${f.foto ? `<img class="inc-foto" src="${_incEsc(f.foto)}" alt="Foto"><button type="button" class="inc-sec" onclick="_incGuardarCampos();_incForm.foto='';_incFormPintar()">Quitar la foto</button>`
      : '<button type="button" class="inc-sec" onclick="incFoto()">📷 Agregar una foto</button>'}
    <button type="button" class="inc-ok" id="inc-si" onclick="incGuardar()">💾 Guardar</button>`, f.id ? '✏️ Editar' : '＋ Qué pasó');
}
function incFoto() {
  _incGuardarCampos();
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'image/*';
  inp.onchange = async () => {
    const f = inp.files && inp.files[0];
    if (!f) return;
    try { _incForm.foto = await _incComprimir(f); } catch (e) { toast(e.message || 'No se pudo abrir la foto', 'error'); }
    if (_incForm) _incFormPintar();
  };
  inp.click();
}
function _incComprimir(file) {
  return new Promise((ok, no) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      let lado = 1400, q = 0.75, out = '';
      for (let i = 0; i < 8; i++) {
        const k = Math.min(1, lado / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        out = c.toDataURL('image/jpeg', q);
        if (out.length <= INC_FOTO_MAX) break;
        lado = Math.round(lado * 0.8); q = Math.max(0.5, q - 0.06);
      }
      URL.revokeObjectURL(url);
      out.length <= INC_FOTO_MAX ? ok(out) : no(new Error('La foto es demasiado grande'));
    };
    img.onerror = () => { URL.revokeObjectURL(url); no(new Error('No se pudo abrir la foto')); };
    img.src = url;
  });
}
async function incGuardar() {
  _incGuardarCampos();
  const r = incDoc(_incForm, new Date().toISOString());
  if (r.error) { toast(r.error, 'error'); return; }
  const id = _incForm.id, btn = document.getElementById('inc-si');
  if (btn) btn.disabled = true;
  try {
    let nid = id;
    if (id) await _incCol().doc(id).set(r.doc); else nid = (await _incCol().add(r.doc)).id;
    _incLista = [Object.assign({ id: nid }, r.doc)].concat(_incLista.filter(x => x.id !== id))
      .sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)) || String(b.ts).localeCompare(String(a.ts)));
    toast('Quedó anotado', 'success');
    _incForm = null;
    incVer(nid);
  } catch (e) { console.error('incidente:', e && e.code); toast('No se pudo guardar. Probá de nuevo', 'error'); if (btn) btn.disabled = false; }
}
function incVer(id) {
  const x = _incLista.find(y => y.id === id);
  if (!x) return;
  _incPintar(`<p class="inc-sub">${_incFecha(x.fecha)} · 👤 <b>${_incEsc(x.quien)}</b>${x.perdida ? ` · se perdió <b>${_incPlata(x.perdida)}</b>` : ''}</p>
    <p class="inc-txt">${_incEsc(x.que)}</p>
    ${x.medida ? `<p class="inc-txt"><b>Qué se hizo:</b> ${_incEsc(x.medida)}</p>` : ''}
    ${x.foto ? `<img class="inc-foto" src="${_incEsc(x.foto)}" alt="Foto">` : ''}
    <button type="button" class="inc-ok" onclick="incImprimir('${_incEsc(id)}')">🖨️ Constancia para firmar</button>
    <div class="inc-g2"><button type="button" class="inc-sec" onclick="incEditar('${_incEsc(id)}')">✏️ Editar</button>
      <button type="button" class="inc-sec inc-rojo" onclick="incBorrar('${_incEsc(id)}')">🗑 Borrar</button></div>
    <button type="button" class="inc-sec" onclick="_incLis()">← Volver a la lista</button>`, _incEsc(x.clase));
}
async function incBorrar(id) {
  if (!confirm('¿Borrar este registro? No se puede recuperar.')) return;
  try { await _incCol().doc(id).delete(); _incLista = _incLista.filter(x => x.id !== id); _incLis(); toast('Borrado', 'success'); }
  catch (e) { toast('No se pudo borrar', 'error'); }
}

// La constancia: neutra, con lugar para la versión de la persona
function incConstanciaHtml(x) {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Constancia</title><style>
    @page{size:A5 portrait;margin:10mm}*{box-sizing:border-box;margin:0}body{font:10.5pt/1.45 Arial,Helvetica,sans-serif;color:#111}
    .tk{width:128mm}h1{font-size:14pt;margin-bottom:1mm}.s{font-size:9pt;color:#444;border-bottom:.4mm solid #111;padding-bottom:3mm;margin-bottom:4mm}
    .d{margin-bottom:3mm}.d b{display:block;font-size:8.5pt;text-transform:uppercase;letter-spacing:.3px;color:#444}.d div{white-space:pre-wrap}
    .r{height:7mm;border-bottom:.2mm solid #888}.f{display:flex;gap:10mm;margin-top:14mm}.f div{flex:1;border-top:.3mm solid #111;padding-top:1.5mm;text-align:center;font-size:9pt}
    .n{font-size:8pt;color:#444;margin-top:5mm}</style></head><body><div class="tk">
    <h1>Constancia de lo ocurrido</h1><div class="s">TechPoint · Caseros — fecha del hecho: <strong>${_incFecha(x.fecha)}</strong></div>
    <div class="d"><b>Persona</b><div>${_incEsc(x.quien)}</div></div>
    <div class="d"><b>Qué pasó</b><div>${_incEsc(x.que)}</div></div>
    ${x.perdida ? `<div class="d"><b>Importe estimado</b><div>${_incPlata(x.perdida)}</div></div>` : ''}
    ${x.medida ? `<div class="d"><b>Qué se hizo</b><div>${_incEsc(x.medida)}</div></div>` : ''}
    <div class="d"><b>Versión de la persona (con sus palabras)</b><div class="r"></div><div class="r"></div><div class="r"></div><div class="r"></div></div>
    <div class="f"><div>Firma y aclaración<br>(persona)</div><div>Firma y aclaración<br>(por el local)</div></div>
    <div class="n">La firma de la persona deja constancia de que leyó este papel. No significa que esté de acuerdo, ni que se haga cargo, ni autoriza descuentos.</div>
    </div></body></html>`;
}
function incImprimir(id) {
  const x = _incLista.find(y => y.id === id);
  if (x) _imprimirTocando('hoja', incConstanciaHtml(x), 'Constancia');
}

function _incEstilos() {
  if (document.getElementById('inc-css')) return;
  const s = document.createElement('style');
  s.id = 'inc-css';
  s.textContent = `
  #inc-ov{position:fixed;inset:0;z-index:3000;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:14px}
  .inc-box{background:var(--card,#fff);color:var(--text,var(--t1,#111));border-radius:18px;padding:16px;width:min(520px,100%);max-height:92vh;overflow:auto;font-size:14px;line-height:1.45}
  .inc-hd{display:flex;justify-content:space-between;align-items:center;font-size:17px;margin-bottom:12px}
  .inc-hd button{border:0;background:transparent;color:inherit;font-size:18px;cursor:pointer;padding:6px}
  .inc-ok,.inc-sec{width:100%;min-height:44px;padding:11px;border-radius:12px;font:800 14.5px inherit;font-family:inherit;cursor:pointer;margin-top:10px}
  .inc-ok{border:0;background:#111;color:#fff}body.dark .inc-ok{background:#fff;color:#111}
  .inc-sec{border:1px solid rgba(128,128,128,.4);background:transparent;color:inherit}.inc-rojo{color:#dc2626}
  .inc-chips{display:flex;flex-wrap:wrap;gap:6px;margin:12px 0}
  .inc-chips button{border:1px solid rgba(128,128,128,.4);background:transparent;color:inherit;border-radius:999px;padding:8px 12px;font:700 13px inherit;font-family:inherit;cursor:pointer}
  .inc-chips button.on{background:#111;color:#fff;border-color:#111}body.dark .inc-chips button.on{background:#fff;color:#111}
  .inc-fila{display:block;width:100%;text-align:left;border:1px solid rgba(128,128,128,.3);background:transparent;color:inherit;border-radius:14px;padding:11px 13px;margin-bottom:8px;cursor:pointer;font:inherit}
  .inc-fila>span{display:flex;justify-content:space-between;gap:8px}.inc-fila i{font-style:normal;opacity:.7;font-size:13px}
  .inc-sub{font-size:13px;opacity:.85;margin:2px 0}.inc-fila .inc-que{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-size:13.5px;margin-top:3px}
  .inc-vacio{text-align:center;padding:22px 8px;opacity:.75}.inc-nota{font-size:12.5px;opacity:.7;margin-top:12px;text-align:center}
  .inc-g2{display:grid;grid-template-columns:1fr 1fr;gap:10px}
  .inc-box label{display:block;font-size:13px;font-weight:700;margin-top:10px}
  .inc-box input,.inc-box textarea{display:block;width:100%;box-sizing:border-box;margin-top:4px;padding:11px;border-radius:10px;border:1px solid rgba(128,128,128,.45);background:transparent;color:inherit;font:400 16px inherit;font-family:inherit}
  .inc-txt{white-space:pre-wrap;margin:10px 0}.inc-foto{width:100%;border-radius:12px;margin-top:10px}`;
  document.head.appendChild(s);
}
if (typeof module !== 'undefined') module.exports = { incDoc, incResumen, incConstanciaHtml, INC_TIPOS };
