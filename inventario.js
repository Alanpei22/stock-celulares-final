// ══════════════════════════════════════════
//  INVENTARIO DE PRODUCTOS — TechPoint
// ══════════════════════════════════════════

// Colección Firestore: productos
// Schema: { codigo, nombre, categoria, precioVenta, precioCostoUSD, precioCosto, stock, stockMin, activo, fechaAlta, updatedAt }
//
// El costo se carga en DÓLARES (precioCostoUSD), igual que en repuestos: la
// mercadería se compra en dólares y el costo en pesos cambia con el dólar.
// precioCosto (pesos) queda como el costo al momento de guardar, y es el que
// tienen los productos cargados antes; vale solo si no hay costo en dólares.
function invDolar() {
  if (typeof _dolarActual === 'function') return _dolarActual() || 0;
  if (typeof dolarBlue === 'number' && dolarBlue > 0) return dolarBlue;
  return (typeof getCurrentDolar === 'function') ? (getCurrentDolar() || 0) : 0;
}
function invCostoUSD(p) { return Number(p && p.precioCostoUSD) || 0; }

// ── En qué moneda se carga el costo ─────────────────────────
// Los accesorios se compran en pesos casi siempre; los repuestos, en dólares.
// El formulario tenía solo dólares: para cargar una funda que salió $4.500
// había que dividir de memoria. Ahora se elige, y la elección queda guardada
// para no tocarla en cada artículo de la tanda.
//
// Guardado: `precioCostoUSD` sigue siendo el canónico (es lo que ya leen los
// reportes) y `precioCosto` los pesos. Se guarda SIEMPRE lo que escribiste tal
// cual y lo otro convertido, así nunca se pierde el número que pusiste.
function invMoneda() {
  try { return localStorage.getItem('invMonedaCosto') === 'usd' ? 'usd' : 'ars'; } catch { return 'ars'; }
}
function invSetMoneda(m) {
  const antes = invMoneda();
  try { localStorage.setItem('invMonedaCosto', m === 'usd' ? 'usd' : 'ars'); } catch {}
  // Antes, cambiar $ ↔ u$ con un costo ya escrito dejaba el MISMO número:
  // $4.500 pasaban a ser u$4.500 y se guardaba un costo de millones. Ahora el
  // número se convierte al dólar de hoy, así el costo sigue siendo el mismo.
  const inp = document.getElementById('inv-fi-costoUSD');
  const nueva = invMoneda(), d = invDolar();
  const v = parseFloat(inp && inp.value) || 0;
  if (inp && nueva !== antes && v > 0 && d > 0) {
    const sinTocar = _invCostoMostrado && String(inp.value) === String(_invCostoMostrado.valor);
    inp.value = nueva === 'usd' ? Math.round((v / d) * 100) / 100 : Math.round(v * d);
    // Si era el costo que tenía guardado, convertirlo no cuenta como cambiarlo
    if (sinTocar) _invCostoMostrado = { valor: String(inp.value), moneda: nueva };
  }
  _invPintarMoneda();
}
function _invPintarMoneda() {
  const usd = invMoneda() === 'usd';
  document.getElementById('inv-mon-ars')?.classList.toggle('inv-mon-on', !usd);
  document.getElementById('inv-mon-usd')?.classList.toggle('inv-mon-on', usd);
  const inp = document.getElementById('inv-fi-costoUSD');
  if (inp) inp.placeholder = usd ? '0.00' : '0';
  _invHintCosto();
}
// El equivalente en la otra moneda, al dólar de hoy. Es el control de que no
// te comiste un cero.
function _invHintCosto() {
  const el = document.getElementById('inv-fi-costoARS-hint');
  if (!el) return;
  const v = parseFloat(document.getElementById('inv-fi-costoUSD')?.value) || 0;
  const d = invDolar();
  if (!v || !d) { el.textContent = ''; return; }
  el.textContent = invMoneda() === 'usd'
    ? '≈ $' + Math.round(v * d).toLocaleString('es-AR')
    : '≈ u$' + (v / d).toFixed(2);
}
function invCostoARS(p) {
  const usd = invCostoUSD(p), d = invDolar();
  return usd > 0 && d > 0 ? Math.round(usd * d) : (Number(p && p.precioCosto) || 0);
}

let PRODUCTOS = [];        // array completo (onSnapshot)
let PRODUCTOS_MAP = new Map(); // codigo → producto (O(1) lookup para POS e inventario)
let _invListener = null;
let _invSinDibujar = false;
let _invEditingId = null;
let _invScanBuf = '';
let _invScanTimer = null;

// Las que vienen de fábrica. Las que agregás vos se guardan en Firestore
// (`config/invCategorias`) y valen para todos los dispositivos: si cargás
// "Parlantes" en la PC, aparece también en el celular.
const INV_CATEGORIAS = [
  'Accesorio', 'Vidrio templado / Hidrogel', 'Cable', 'Cargador',
  'Auricular', 'Funda / Cover', 'Repuesto', 'Otro'
];
let INV_CATS_PROPIAS = [];

// La lista completa, sin repetidos. Se suman también las categorías que ya
// tengan los productos cargados: si alguna se borró de la lista, los artículos
// que la usaban no se quedan huérfanos en el filtro.
function invCategorias() {
  const todas = INV_CATEGORIAS.concat(INV_CATS_PROPIAS);
  (typeof PRODUCTOS !== 'undefined' ? PRODUCTOS : []).forEach(p => {
    const c = String(p && p.categoria || '').trim();
    if (c) todas.push(c);
  });
  return todas.filter((c, n) => todas.indexOf(c) === n);
}

async function invCargarCategorias() {
  try {
    const doc = await db.collection('config').doc('invCategorias').get();
    INV_CATS_PROPIAS = (doc.exists && Array.isArray(doc.data().lista)) ? doc.data().lista : [];
  } catch (e) { console.warn('[inventario] categorías:', e); }
  _invLlenarCats();
}

// Llena el select del formulario y el del filtro. Se vuelve a llamar cada vez
// que se agrega una, así aparece en los dos sin recargar la página.
function _invLlenarCats() {
  const cats = invCategorias();
  const sel = document.getElementById('inv-fi-cat');
  if (sel) {
    const antes = sel.value;
    sel.innerHTML = '<option value="">Sin categoría</option>' +
      cats.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('') +
      '<option value="__nueva">➕ Crear categoría…</option>';
    sel.value = antes;
  }
  const filtro = document.getElementById('inv-f-cat');
  if (filtro) {
    const antes = filtro.value;
    filtro.innerHTML = '<option value="">Todas las categorías</option>' +
      cats.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
    filtro.value = antes;
  }
}

// Elegir "➕ Crear categoría…" en el select.
async function _invCatElegida() {
  const sel = document.getElementById('inv-fi-cat');
  if (!sel || sel.value !== '__nueva') return;
  sel.value = '';
  const nombre = (prompt('Nombre de la categoría nueva:\n(ej: Parlantes, Memorias, Soportes)', '') || '').trim();
  if (!nombre) return;
  if (invCategorias().some(c => c.toLowerCase() === nombre.toLowerCase())) {
    toast('Esa categoría ya existe', 'error');
    sel.value = invCategorias().find(c => c.toLowerCase() === nombre.toLowerCase());
    return;
  }
  INV_CATS_PROPIAS.push(nombre);
  _invLlenarCats();
  sel.value = nombre;            // queda elegida, que es a lo que viniste
  try {
    await db.collection('config').doc('invCategorias').set({ lista: INV_CATS_PROPIAS });
    toast(`Categoría "${nombre}" creada ✅`, 'success');
  } catch (e) {
    console.error('[inventario] guardar categoría:', e);
    toast('Se usa ahora, pero no se pudo guardar para la próxima', 'error');
  }
}

// ── Inicializar ─────────────────────────────────────────────
// opts.soloUI = true → engancha la interfaz pero NO lee la colección de
// productos. El listener arranca al entrar a la pestaña Accesorios
// (ver switchCajaTab en caja.html), para no gastar cupo si nadie la abre.
function initInventario(opts = {}) {
  if (!opts.soloUI) _listenProductos();
  _initInvScanInput();
  _invCamBtn();

  document.getElementById('inv-add-btn').addEventListener('click', () => openProductoForm());
  // Búsqueda con debounce para evitar lag con muchos productos
  let _invSearchTimer;
  document.getElementById('inv-search').addEventListener('input', () => {
    clearTimeout(_invSearchTimer);
    _invSearchTimer = setTimeout(renderInventario, 80);
  });
  document.getElementById('inv-f-cat').addEventListener('change', renderInventario);
  document.getElementById('inv-f-estado').addEventListener('change', renderInventario);

  document.getElementById('inv-form-close').addEventListener('click', closeProductoForm);
  document.getElementById('inv-form-cancel').addEventListener('click', closeProductoForm);
  document.getElementById('inv-form-save').addEventListener('click', saveProducto);
  // (El aviso de la otra moneda se engancha en _initInvFormAtajos: antes había
  // acá otro, viejo, que tomaba el número siempre como dólares y en pesos
  // mostraba $4.500 → "≈ $5.400.000".)
  document.getElementById('inv-form-modal').addEventListener('click', e => {
    if (e.target.id === 'inv-form-modal') closeProductoForm();
  });

  // Categorías: las de fábrica ya, las propias cuando llegue Firestore.
  _invLlenarCats();
  document.getElementById('inv-fi-cat')?.addEventListener('change', _invCatElegida);
  invCargarCategorias();

  // URL param: ?section=inventario&newProducto=CODIGO
  const urlParams = new URLSearchParams(location.search);
  if (urlParams.get('newProducto')) {
    const cod = urlParams.get('newProducto');
    // Esperar a que el listener cargue antes de abrir el form
    setTimeout(() => openProductoForm(null, cod), 800);
    history.replaceState({}, '', location.pathname);
  }
}

// ── Listener Firestore ──────────────────────────────────────
function _listenProductos() {
  if (_invListener) return;
  let _primerInv = true;
  _invListener = db.collection('productos').orderBy('nombre').onSnapshot(snap => {
    if (typeof cupoSnap === 'function') { cupoSnap('productos', snap, _primerInv); _primerInv = false; }
    PRODUCTOS = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    PRODUCTOS_MAP.clear();
    PRODUCTOS.forEach(p => { if (p.codigo) PRODUCTOS_MAP.set(String(p.codigo), p); });
    // ⚡ Avisar a la venta que ya están. Nadie lo avisaba: al escanear apenas se
    // abría la caja, SIEMPRE se esperaban los 6 segundos del tope (30/12).
    if (typeof vrapLlego === 'function') vrapLlego('productos', PRODUCTOS);
    if (typeof _snapLlego === 'function') _snapLlego('productos');
    _invLlenarCats();   // por si algún producto trae una categoría que no está en la lista
    renderInventario();
  }, err => {
    console.error('Inventario Firestore:', err);
    if (typeof _snapLlego === 'function') _snapLlego('productos');   // que la venta no se quede esperando
    toast('Error cargando inventario', 'error');
  });
}

// ── Render lista ────────────────────────────────────────────
// ¿Se cargó hoy? `fechaAlta` es una marca del servidor: puede venir como
// Timestamp de Firestore, como Date o, los primeros segundos después de
// guardar, como null (el servidor todavía no la resolvió). En ese caso cuenta
// como de hoy: lo acabás de cargar vos.
function _invEsDeHoy(p) {
  // Sin fechaAlta no hay con qué decidir: o es de antes de que existiera el
  // campo, o el servidor todavía no resolvió la marca (dura un parpadeo, el
  // listener la completa enseguida).
  if (!p || !p.fechaAlta) return false;
  const d = typeof p.fechaAlta.toDate === 'function' ? p.fechaAlta.toDate() : new Date(p.fechaAlta);
  if (isNaN(d)) return false;
  const hoy = (typeof _todayAR === 'function') ? _todayAR()
            : new Date().toLocaleString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).slice(0, 10);
  return d.toLocaleString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).slice(0, 10) === hoy;
}

// Los productos que están a la vista, con los filtros puestos. Lo usan la
// lista y la impresión de etiquetas: si imprimieran cosas distintas de lo que
// se ve en pantalla, nadie entendería qué salió.
function _invFiltrados() {
  const search = (document.getElementById('inv-search')?.value || '').trim();
  const catF   = document.getElementById('inv-f-cat')?.value || '';
  const estF   = document.getElementById('inv-f-estado')?.value || '';

  let lista = PRODUCTOS;
  if (search) lista = lista.filter(p => searchMatch([p.nombre, p.codigo, p.codigoCorto, p.categoria], search));
  if (catF)  lista = lista.filter(p => p.categoria === catF);
  if (estF === 'activo')    lista = lista.filter(p => p.activo !== false);
  if (estF === 'inactivo')  lista = lista.filter(p => p.activo === false);
  if (estF === 'bajo')      lista = lista.filter(p => p.stockMin > 0 && (p.stock || 0) <= p.stockMin);
  if (estF === 'hoy')       lista = lista.filter(_invEsDeHoy);
  return lista;
}

function renderInventario() {
  // Con la pestaña Accesorios cerrada no se dibuja: eran cientos de renglones
  // que nadie veía, justo mientras se estaba cobrando. Se dibuja al entrar.
  const tab = document.getElementById('inv-tab');
  if (tab && tab.classList && tab.classList.contains('section-hidden')) { _invSinDibujar = true; return; }
  _invSinDibujar = false;
  const search = (document.getElementById('inv-search')?.value || '').trim();
  const catF   = document.getElementById('inv-f-cat')?.value || '';
  const estF   = document.getElementById('inv-f-estado')?.value || '';

  const lista = _invFiltrados();

  // Stats
  const total   = PRODUCTOS.filter(p => p.activo !== false).length;
  const bajost  = PRODUCTOS.filter(p => p.activo !== false && p.stockMin > 0 && (p.stock || 0) <= p.stockMin).length;
  const valorT  = PRODUCTOS.filter(p => p.activo !== false).reduce((s, p) => s + invCostoARS(p) * (p.stock || 0), 0);
  document.getElementById('inv-s-total').textContent  = total;
  document.getElementById('inv-s-bajo').textContent   = bajost;
  document.getElementById('inv-s-valor').textContent  = '$' + _fmtNum(valorT);

  const el    = document.getElementById('inv-list');
  const empty = document.getElementById('inv-empty');

  if (!lista.length) {
    el.innerHTML = '';
    if (empty) {
      empty.style.display = '';
      // Diferenciar entre "no hay productos" y "sin resultados de búsqueda"
      if (search || catF || estF) {
        empty.innerHTML = `<span class="empty-ico">🔍</span><p class="empty-txt">Sin resultados para <em>"${esc(search || catF || estF)}"</em></p><button class="btn-secondary" onclick="document.getElementById('inv-search').value='';document.getElementById('inv-f-cat').value='';document.getElementById('inv-f-estado').value='';renderInventario()">Limpiar filtros</button>`;
      } else {
        empty.innerHTML = `<span class="empty-ico">🏷️</span><p class="empty-txt">No hay productos registrados</p><button class="btn-primary" onclick="openProductoForm()">Agregar primer producto</button>`;
      }
    }
    return;
  }
  if (empty) empty.style.display = 'none';

  if (_invSelModo) _invSelBarra();
  el.innerHTML = lista.map(p => {
    const stockOk  = p.stock > 0;
    const stockBaj = p.stockMin > 0 && (p.stock || 0) <= p.stockMin;
    const stockCls = !stockOk ? 'inv-stock-cero' : stockBaj ? 'inv-stock-bajo' : 'inv-stock-ok';
    const inact    = p.activo === false;
    const sel = _invSelModo && _invSel.has(p.id);
    // En modo selección, tocar el artículo lo marca en vez de abrirlo.
    const click = _invSelModo ? `_invSelToggle('${esc(p.id)}')` : `openProductoForm('${esc(p.id)}')`;
    return `<div class="inv-item${inact ? ' inv-item--inactivo' : ''}${sel ? ' inv-item--sel' : ''}">
      <div class="inv-item-main" onclick="${click}">
        ${_invSelModo ? `<span class="inv-sel-chk" style="font-size:20px;margin-right:8px">${sel ? '☑️' : '⬜'}</span>` : ''}
        <div class="inv-item-info">
          <span class="inv-item-nombre">${esc(p.nombre)}${p.publicar ? ' <span class="inv-web-chip" title="Se muestra en la página de accesorios">🌐</span>' : ''}${Array.isArray(p.fotos) && p.fotos.length ? ' <span class="inv-web-chip" title="Tiene fotos">📷</span>' : ''}</span>
          <span class="inv-item-sub">${esc(p.categoria || '')}${p.codigo ? ' · <code>' + esc(p.codigo) + '</code>' : ''}</span>
        </div>
        <div class="inv-item-right">
          <span class="inv-item-precio">$${_fmtNum(p.precioVenta || 0)}</span>
          <span class="inv-item-stock ${stockCls}">${p.stock ?? 0} u.</span>
        </div>
      </div>
    </div>`;
  }).join('');
}

// _fmtNum → alias de fmtNum() en utils.js
const _fmtNum = fmtNum;

// ── Formulario producto ─────────────────────────────────────
// ── 🌐 Página de accesorios: fotos del artículo ────────────
// Alan (22/11): página de accesorios con precio, "hay / últimas unidades",
// fotos sacadas por ellos, y sin publicar hasta que se tilde desde la app.
// Las fotos nuevas se suben DESPUÉS de guardar, en segundo plano (cargando
// una tanda no se espera a cada subida), a accesorios/{id}/, y se suman al
// artículo. Si la regla de Storage todavía no se publicó, van a
// stock-photos/acc-{id}/ (fotoSubirUna).
const INV_FOTOS_MAX = 6;
let _invFotos = { guardadas: [], nuevas: [] };   // nuevas: [{ file, url }]

function _invFotosReset(guardadas) {
  _invFotos.nuevas.forEach(n => { try { URL.revokeObjectURL(n.url); } catch {} });
  _invFotos = { guardadas: (Array.isArray(guardadas) ? guardadas : []).filter(u => typeof u === 'string'), nuevas: [] };
  _invPintarFotos();
}
function _invPintarFotos() {
  const box = document.getElementById('inv-fotos');
  if (!box) return;
  _invWebEstilos();
  const todas = _invFotos.guardadas.map((u, i) => ({ src: u, q: `'g',${i}` }))
    .concat(_invFotos.nuevas.map((n, i) => ({ src: n.url, q: `'n',${i}`, nueva: true })));
  box.innerHTML = todas.map(f => `<span class="inv-foto${f.nueva ? ' nueva' : ''}"><img src="${esc(f.src)}" alt="">
      <button type="button" onclick="invFotoQuitar(${f.q})" aria-label="Sacar foto">✕</button></span>`).join('')
    + (todas.length < INV_FOTOS_MAX ? `<label class="inv-foto-mas">📷<small>Foto</small>
        <input type="file" accept="image/*,.heic,.heif" multiple onchange="invFotoAgregar(this)"></label>` : '');
}
// Estilos del bloque (desde acá: el CSS se sirve del caché y tarda en llegar)
function _invWebEstilos() {
  if (document.getElementById('inv-web-css')) return;
  const st = document.createElement('style');
  st.id = 'inv-web-css';
  st.textContent = `
  .inv-web { display: grid; gap: 8px; border-top: 1px solid var(--border, rgba(128,128,128,.25)); padding-top: 12px; }
  .inv-fotos { display: flex; flex-wrap: wrap; gap: 8px; }
  .inv-foto { position: relative; width: 72px; height: 72px; border-radius: 12px; overflow: hidden; background: var(--bg2, #eee); }
  .inv-foto img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .inv-foto.nueva { outline: 2px dashed var(--accent, #3b82f6); outline-offset: -2px; }
  .inv-foto button { position: absolute; top: 3px; right: 3px; width: 22px; height: 22px; border-radius: 50%; border: 0; background: rgba(0,0,0,.65); color: #fff; font-size: 11px; line-height: 22px; padding: 0; cursor: pointer; }
  .inv-foto-mas { position: relative; width: 72px; height: 72px; border-radius: 12px; border: 2px dashed var(--border, rgba(128,128,128,.4)); display: flex; flex-direction: column; align-items: center; justify-content: center; font-size: 22px; cursor: pointer; color: var(--t2, #666); }
  .inv-foto-mas small { font-size: 11px; }
  .inv-foto-mas input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
  .inv-web-chip { font-size: 12px; }`;
  document.head.appendChild(st);
}

function invFotoAgregar(input) {
  const files = Array.from((input && input.files) || []);
  const lugar = INV_FOTOS_MAX - _invFotos.guardadas.length - _invFotos.nuevas.length;
  files.slice(0, Math.max(0, lugar)).forEach(f => {
    let url = '';
    try { url = URL.createObjectURL(f); } catch {}
    _invFotos.nuevas.push({ file: f, url });
  });
  if (input) input.value = '';
  _invPintarFotos();
}
function invFotoQuitar(tipo, i) {
  if (tipo === 'g') _invFotos.guardadas.splice(i, 1);
  else { const n = _invFotos.nuevas.splice(i, 1)[0]; if (n) { try { URL.revokeObjectURL(n.url); } catch {} } }
  _invPintarFotos();
}
// Sube las nuevas y las suma al artículo (arrayUnion: si en otra compu se
// sumó otra foto mientras tanto, no se pisa)
function invSubirFotos(id, nuevas, nombre) {
  if (!id || !nuevas || !nuevas.length || typeof fotoSubirUna !== 'function') return null;
  return (async () => {
    const urls = [];
    for (const n of nuevas) {
      try { urls.push(await fotoSubirUna([`accesorios/${id}`, `stock-photos/acc-${id}`], 'foto', n.file)); }
      catch (e) { console.error('foto de accesorio:', e); }
    }
    if (urls.length) {
      try {
        await db.collection('productos').doc(id).update({ fotos: firebase.firestore.FieldValue.arrayUnion(...urls) });
      } catch (e) { console.error('anotar fotos:', e); urls.length = 0; }
    }
    if (typeof toast === 'function') {
      if (urls.length === nuevas.length) toast(`📷 ${urls.length === 1 ? 'Foto subida' : urls.length + ' fotos subidas'} · ${nombre || ''}`, 'success');
      else toast(`⚠️ No se subieron ${nuevas.length - urls.length} foto(s) de ${nombre || 'un artículo'}. Probá de nuevo.`, 'error');
    }
    return urls;
  })();
}

function openProductoForm(id, precodigo) {
  if (typeof tpFrenar === 'function' && tpFrenar('inventario', 'cargar o editar productos')) return;
  _invEditingId = id || null;
  const title = document.getElementById('inv-form-title');
  const delBtn = document.getElementById('inv-form-del');
  // La etiqueta solo tiene sentido con el artículo ya guardado: uno nuevo
  // todavía no tiene ni código ni precio.
  const etqBtn = document.getElementById('inv-form-etq');
  if (etqBtn) etqBtn.style.display = id ? '' : 'none';
  const histBtn = document.getElementById('inv-form-hist');
  if (histBtn) histBtn.style.display = id ? '' : 'none';
  // "Guardar y cargar otro" solo al dar de alta: editando no tiene sentido.
  const rotBtn = document.getElementById('inv-form-rotura');
  if (rotBtn) rotBtn.style.display = id ? '' : 'none';
  const otroBtn = document.getElementById('inv-form-save-otro');
  if (otroBtn) otroBtn.style.display = id ? 'none' : '';
  _invPintarMoneda();

  _clearProductoForm();
  if (typeof etqAlGuardarPreparar === 'function') etqAlGuardarPreparar('inv', !!id);

  if (id) {
    const p = PRODUCTOS.find(x => x.id === id);
    if (!p) return;
    title.textContent = '✏️ Editar producto';
    document.getElementById('inv-fi-cod').value   = p.codigo || '';
    document.getElementById('inv-fi-nom').value   = p.nombre || '';
    document.getElementById('inv-fi-cat').value   = p.categoria || '';
    document.getElementById('inv-fi-pv').value    = p.precioVenta ?? '';
    // Se muestra en la moneda que estas usando, no siempre en dolares.
    // En pesos se muestra lo que se pagó (precioCosto), igual que en repuestos;
    // los que no lo tienen, sus dólares al dólar de hoy.
    document.getElementById('inv-fi-costoUSD').value = invMoneda() === 'usd'
      ? (invCostoUSD(p) || '')
      : (Number(p.precioCosto) > 0 ? Math.round(p.precioCosto) : (invCostoARS(p) || ''));
    _invCostoMostrado = { valor: String(document.getElementById('inv-fi-costoUSD').value), moneda: invMoneda() };
    document.getElementById('inv-fi-stock').value = p.stock ?? 0;
    document.getElementById('inv-fi-stockmin').value = p.stockMin ?? 0;
    document.getElementById('inv-fi-activo').checked = p.activo !== false;
    // 🌐 Página de accesorios
    const pub = document.getElementById('inv-fi-publicar'); if (pub) pub.checked = p.publicar === true;
    const cmp = document.getElementById('inv-fi-compat'); if (cmp) cmp.value = p.compat || '';
    _invFotosReset(p.fotos);
    if (delBtn) delBtn.style.display = _invIsOwner() ? '' : 'none';
  } else {
    title.textContent = '➕ Nuevo producto';
    if (precodigo) document.getElementById('inv-fi-cod').value = precodigo;
    if (delBtn) delBtn.style.display = 'none';
  }

  _invHintCosto();
  document.getElementById('inv-form-modal').classList.remove('hidden');
  setTimeout(() => document.getElementById('inv-fi-nom').focus(), 100);
}

function closeProductoForm() {
  document.getElementById('inv-form-modal').classList.add('hidden');
  _invEditingId = null;
}

// El costo que se mostró al abrir un artículo para editarlo ({ valor, moneda }).
// Si al guardar sigue igual, no se recalcula con el dólar de hoy: antes, abrir
// y guardar un accesorio (para cambiarle el stock, por ejemplo) le cambiaba el
// costo cada vez que se movía el dólar.
let _invCostoMostrado = null;

function _clearProductoForm() {
  _invCostoMostrado = null;
  ['inv-fi-cod','inv-fi-nom','inv-fi-pv','inv-fi-costoUSD'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  document.getElementById('inv-fi-cat').value   = '';
  document.getElementById('inv-fi-stock').value = 0;
  document.getElementById('inv-fi-stockmin').value = 0;
  document.getElementById('inv-fi-activo').checked = true;
  // 🌐 Arranca sin publicar y sin fotos
  const pub = document.getElementById('inv-fi-publicar'); if (pub) pub.checked = false;
  const cmp = document.getElementById('inv-fi-compat'); if (cmp) cmp.value = '';
  _invFotosReset([]);
}

async function saveProducto(opts) {
  if (typeof tpFrenar === 'function' && tpFrenar('inventario', 'cargar o editar productos')) return;
  const cod    = document.getElementById('inv-fi-cod').value.trim();
  const nom    = document.getElementById('inv-fi-nom').value.trim();
  const cat    = document.getElementById('inv-fi-cat').value;
  const pv     = parseFloat(document.getElementById('inv-fi-pv').value) || 0;
  const costoIn  = parseFloat(document.getElementById('inv-fi-costoUSD').value) || 0;
  const enUSD    = invMoneda() === 'usd';
  const dolarHoy = invDolar();
  // Lo que escribiste se guarda tal cual; lo otro, convertido al dólar de hoy.
  // A dos decimales: cargando $2.800 el canónico salía 2.3333333333333335 y
  // eso es lo que veías al reabrir el artículo en modo dólares.
  let costoUSD = enUSD ? costoIn : (dolarHoy > 0 ? Math.round((costoIn / dolarHoy) * 100) / 100 : 0);
  let costoARS = enUSD ? (dolarHoy > 0 ? Math.round(costoIn * dolarHoy) : 0) : Math.round(costoIn);
  // Editando sin tocar el costo: queda el que tenía (ver _invCostoMostrado)
  const previo = _invEditingId ? PRODUCTOS.find(x => x.id === _invEditingId) : null;
  if (previo && _invCostoMostrado && _invCostoMostrado.moneda === invMoneda()
      && String(document.getElementById('inv-fi-costoUSD').value) === _invCostoMostrado.valor) {
    costoUSD = invCostoUSD(previo);
    costoARS = Number(previo.precioCosto) || 0;
  }
  const stock  = parseInt(document.getElementById('inv-fi-stock').value)    || 0;
  const stmin  = parseInt(document.getElementById('inv-fi-stockmin').value) || 0;
  const activo = document.getElementById('inv-fi-activo').checked;
  // 🌐 Página de accesorios
  const publicar = !!(document.getElementById('inv-fi-publicar') || {}).checked;
  const compat = String((document.getElementById('inv-fi-compat') || {}).value || '').trim().slice(0, 200);
  const fotosNuevas = _invFotos.nuevas.slice();   // se suben después de guardar (el form se limpia)

  if (!nom) { toast('Ingresá el nombre del producto', 'error'); return; }

  // Verificar código duplicado (al crear Y al editar si cambió el código)
  // También con la comparación normalizada: cargar el mismo código con un
  // cero de adelante creaba un segundo producto igual.
  if (cod && invPorCodigo(cod)) {
    const existente = invPorCodigo(cod);
    // Si estamos editando y el producto con ese código ES el mismo que editamos, está ok
    if (!_invEditingId || existente.id !== _invEditingId) {
      toast('Ya existe un producto con ese código', 'error');
      return;
    }
  }

  const seguir = !!(opts && opts.seguir);
  const btn = document.getElementById(seguir ? 'inv-form-save-otro' : 'inv-form-save');
  btn.disabled = true;

  // Etiquetas al guardar: la ventana de impresión se pide ACÁ, en el toque
  // (si se espera a Firestore, Chrome la bloquea), y se llena con el artículo
  // ya guardado, con su código. Si el guardado falla, no sale nada.
  let alGuardar = () => {};
  const copiasEtq = (!_invEditingId && typeof etqAlGuardarCopias === 'function') ? etqAlGuardarCopias('inv', stock) : 0;
  if (copiasEtq && typeof printEtiquetasAlGuardar === 'function') {
    printEtiquetasAlGuardar(new Promise(r => { alGuardar = r; }), copiasEtq);
  }

  try {
    // Un articulo sin codigo no se puede escanear en la caja ni etiquetar, y
    // la etiqueta es el motivo por el que se carga. Si no escaneaste el codigo
    // del envase ni escribiste uno, se le reserva uno interno TP##### ahora,
    // que es lo que sale impreso. Antes habia que acordarse de ir despues al
    // menu y correr "Generar codigos de barras" sobre todo lo que faltaba.
    let codigo = cod;
    if (!codigo) {
      try {
        codigo = (await tpReservarCodigos(db, 1, tpMaxCodigoLocal(PRODUCTOS)))[0] || '';
      } catch (e) {
        // Sin internet se guarda igual, sin codigo: frenar la carga por esto
        // seria peor. Queda para "Generar codigos de barras".
        console.error('[inventario] reservar codigo:', e);
      }
    }

    const data = {
      codigo, nombre: nom, categoria: cat,
      precioVenta: pv, precioCostoUSD: costoUSD,
      stock, stockMin: stmin, activo,
      publicar, compat, fotos: _invFotos.guardadas.slice(),
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    };
    if (costoARS > 0) data.precioCosto = costoARS;
    else if (!_invEditingId) data.precioCosto = 0;

    // Cada guardado cuenta como actividad: cargando una tanda larga, el modo
    // dueño no se tiene que apagar solo y llevarse el campo del costo.
    if (typeof _cajaOwnerRenovar === 'function') _cajaOwnerRenovar();

    if (_invEditingId) {
      // 📜 si cambió la cantidad a mano, queda anotado (antes de guardar: el
      // listener todavía tiene la cantidad vieja)
      const viejo = PRODUCTOS.find(x => x.id === _invEditingId);
      if (viejo) if (typeof movStockDiff === 'function') movStockDiff({ tipo: 'accesorio', id: _invEditingId, nombre: nom, codigo }, viejo.stock, stock);
      await db.collection('productos').doc(_invEditingId).update(data);
      invSubirFotos(_invEditingId, fotosNuevas, nom);
      toast('✅ Producto actualizado', 'success');
    } else {
      data.fechaAlta = firebase.firestore.FieldValue.serverTimestamp();
      const ref = await db.collection('productos').add(data);
      if (ref && typeof movStock === 'function') movStock({ tipo: 'accesorio', id: ref.id, nombre: nom, codigo, cant: stock, antes: 0, despues: stock, motivo: 'alta' });
      alGuardar({ ...data, id: ref && ref.id });
      if (ref) invSubirFotos(ref.id, fotosNuevas, nom);
      toast('✅ Producto guardado' + (!cod && codigo ? ' · ' + codigo : ''), 'success');
    }
    // Cargando una tanda, cerrar el formulario y volver a tocar "escanear" en
    // cada artículo son dos toques de más por artículo. Con "guardar y cargar
    // otro" queda listo para el siguiente, con la categoría puesta.
    if (seguir) _invSiguiente(cat);
    else closeProductoForm();
  } catch(e) {
    console.error(e);
    toast('Error al guardar', 'error');
  } finally {
    alGuardar(null);   // si no se guardó, la ventana de etiquetas se cierra
    btn.disabled = false;
  }
}

function _invIsOwner() {
  if (typeof _cajaIsOwner !== 'undefined') return _cajaIsOwner;
  if (typeof OWNER_MODE !== 'undefined') return OWNER_MODE;
  return false;
}
function _invRequirePin(cb, msg) {
  if (typeof requireCajaOwnerPin === 'function') requireCajaOwnerPin(cb, msg);
  else if (typeof requireOwnerPin === 'function') requireOwnerPin(cb, msg);
  else cb();
}

// Empleado con permiso de borrar: no necesita el modo ni el PIN de dueño
function _invBorraEmpleado() { return typeof tpEmpleadoPuede === 'function' && tpEmpleadoPuede('borrar'); }

async function deleteProducto(id) {
  if (!id) { toast('Error: ID de producto no válido', 'error'); return; }
  if (!_invIsOwner() && !_invBorraEmpleado()) { toast('Requiere modo dueño', 'error'); return; }
  const pedir = _invBorraEmpleado() ? ((cb) => { if (confirm('¿Eliminar este producto?')) cb(); }) : _invRequirePin;
  pedir(async () => {
    try {
      const viejo = PRODUCTOS.find(x => x.id === id);
      await db.collection('productos').doc(id).delete();
      if (viejo && typeof movStock === 'function') movStock({ tipo: 'accesorio', id, doc: viejo, cant: -(Number(viejo.stock) || 0), antes: Number(viejo.stock) || 0, despues: 0, motivo: 'baja' });
      closeProductoForm();
      toast('Producto eliminado', 'success');
    } catch(e) {
      toast('Error al eliminar', 'error');
    }
  }, 'Confirmar eliminación de producto');
}

// ── Escaneo por código de barras (inventario) ───────────────
// El lector actúa como teclado (keyboard-wedge): tipea el código y envía Enter.
// Usamos un input siempre visible con inputmode="none" para capturar el escaneo.

// El lector de mano manda el codigo y despues un Enter. En el campo de codigo
// ese Enter tiene que pasar al nombre, no mandar el formulario a medio llenar.
function _initInvFormAtajos() {
  const cod = document.getElementById('inv-fi-cod');
  if (cod && !cod._atado) {
    cod._atado = true;
    cod.addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      document.getElementById('inv-fi-nom')?.focus();
    });
  }
  const costo = document.getElementById('inv-fi-costoUSD');
  if (costo && !costo._atado) {
    costo._atado = true;
    costo.addEventListener('input', _invHintCosto);
  }
}

function _initInvScanInput() {
  _initInvFormAtajos();
  const inp = document.getElementById('inv-scan-input');
  if (!inp) return;

  inp.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const cod = inp.value.trim();
      inp.value = '';
      if (cod) _handleInvScan(cod);
    }
  });

  // Foco automático cuando la sección es visible
  inp.addEventListener('blur', () => {
    // Si el blur no fue hacia otro input del DOM, volver a enfocar
    setTimeout(() => {
      const active = document.activeElement;
      const invModal = document.getElementById('inv-form-modal');
      if (invModal && !invModal.classList.contains('hidden')) return;
      if (!active || active === document.body || (!active.tagName.match(/^(INPUT|TEXTAREA|BUTTON|SELECT|A)$/i) && !active.closest('#inv-form-modal'))) inp.focus(); // MED-09
    }, 150);
  });
}

// Leer el código con la CÁMARA del celu. El lector de mano sigue andando
// igual: son dos caminos al mismo _handleInvScan.
async function escanearInvCam() {
  if (typeof abrirEscaner !== 'function') { toast('El lector no está disponible acá', 'error'); return; }
  await abrirEscaner(cod => _handleInvScan(cod), { titulo: 'Escaneá el código del producto' });
}

// El botón se ve SIEMPRE. Antes se escondía cuando el navegador no sabía leer
// códigos, y el resultado era peor: no aparecía y no había forma de saber por
// qué. Ahora está, y si el navegador no puede, al tocarlo te dice el motivo.
async function _invCamBtn() {
  const btn = document.getElementById('inv-scan-cam');
  if (!btn) return;
  btn.classList.remove('hidden');
}

function focusInvScan() {
  const inp = document.getElementById('inv-scan-input');
  if (inp) inp.focus();
}

// Buscar por código como lo hace la caja: exacto primero y, si no, con la
// comparación normalizada (cero de adelante, espacios, mayúsculas).
function invPorCodigo(codigo) {
  const exacto = PRODUCTOS_MAP.get(String(codigo || '').trim());
  if (exacto) return exacto;
  if (typeof tpEsSuCodigo !== 'function') return null;
  return PRODUCTOS.find(p => tpEsSuCodigo(p, codigo)) || null;
}

function _handleInvScan(codigo) {
  const p = invPorCodigo(codigo);
  if (p) {
    // Producto existe → abrir form para editar / ajustar stock
    openProductoForm(p.id);
    toast(`📦 ${p.nombre}`, 'info');
  } else {
    // Producto nuevo → abrir form con código pre-cargado
    openProductoForm(null, codigo);
    toast('Código nuevo — completá los datos', 'info');
  }
}

// ══════════════════════════════════════════
//  MENÚ INVENTARIO (bottom sheet)
// ══════════════════════════════════════════
// El menú llegó a doce opciones de un tirón y cinco eran de etiquetas. Esas
// cinco se fueron adentro de una sola: acá quedan siete, que se leen de una
// mirada en vez de ponerse a buscar.
function toggleInvMenu() {
  if (typeof openSheet !== 'function') return;
  openSheet('Inventario', [
    { icon: '🌙', label: 'Modo oscuro/claro', onClick: toggleDarkMode },
    { icon: '🔒', label: 'Modo dueño', onClick: openCajaOwnerPin },
    { divider: true },
    { icon: '☑️', label: 'Seleccionar varios', sub: 'Modificar o eliminar muchos a la vez', onClick: () => { closeInvMenu(); invSelEntrar(); } },
    { icon: '🧙', label: 'Control de stock guiado', sub: 'Accesorios: recorré uno por uno', onClick: openInvWizard },
    sheetGrupo(toggleInvMenu, 'Etiquetas e impresión', '🏷️', 'Etiquetas e impresión',
      'Imprimir, códigos de barras, impresora', _invItemsEtiquetas()),
    { icon: '📉', label: 'Roturas del mes', sub: 'Lo que se rompió o vino roto',
      onClick: () => { closeInvMenu(); abrirRoturas(); } },
    { icon: '💵', label: 'Cargar costos', sub: 'Primero los que faltan · en $ o u$ · con % del precio (modo dueño)',
      onClick: () => { closeInvMenu(); abrirCostosInv(); } },
    // Juntos: el menú no pasa de ocho renglones (tests/test-carga-inventario.js)
    sheetGrupo(toggleInvMenu, 'Movimientos y datos', '📜', 'Movimientos y datos', 'Qué entró y salió · control de equipos · exportar', [
      // El control de los celulares está en la otra pantalla (control-equipos.js).
      // Va acá adentro: este menú no pasa de ocho renglones.
      { icon: '✅', label: 'Control de stock de equipos', sub: 'Checklist de los celulares, con filtros',
        onClick: () => { location.href = 'index.html?action=control-equipos'; } },
      { icon: '📜', label: 'Movimientos de stock', sub: 'Qué entró y salió, quién y por qué',
        onClick: () => { closeInvMenu(); if (typeof abrirMovStock === 'function') abrirMovStock('accesorio'); } },
      { icon: '💾', label: 'Exportar a CSV', onClick: exportInventarioCSV },
    ]),
  ]);
}

// Todo lo de etiquetas, junto. El grupo lo arma sheetGrupo (utils.js), que
// es el mismo que usan los menús de la caja, el stock y los repuestos.
function _invItemsEtiquetas() {
  return [
    { icon: '🪧', label: 'Carteles de exhibición', sub: 'Los de la vitrina: chicos, medianos y grandes en la misma hoja',
      onClick: () => { closeInvMenu(); if (typeof cartAccAbrir === 'function') cartAccAbrir(); } },
    { icon: '🏷️', label: 'Imprimir etiquetas', sub: 'Las de la lista que estás viendo', onClick: imprimirEtiquetasInv },
    { icon: '🆕', label: 'Etiquetas de lo cargado hoy', sub: 'Al terminar una tanda', onClick: etiquetasDeHoy },
    { icon: '🔢', label: 'Generar códigos de barras', sub: 'A los artículos que no tienen', onClick: generarCodigosInv },
    { icon: '📐', label: 'Sentido de la etiqueta',
      sub: (typeof etqFormato === 'function' && typeof ETQ_FORMATO_NOMBRE === 'object')
             ? ETQ_FORMATO_NOMBRE[etqFormato()] : '',
      onClick: () => { closeInvMenu(); elegirFormatoEtiqueta(); } },
    { icon: '🖨️', label: 'Impresión directa',
      sub: (typeof qzMenuSub === 'function') ? qzMenuSub() : '',
      onClick: () => { closeInvMenu(); if (typeof configurarImpresoras === 'function') configurarImpresoras(); } },
  ];
}

function closeInvMenu() { if (typeof closeSheet === 'function') closeSheet(); }

// Deja el formulario listo para el que viene, conservando la categoría (en una
// tanda suelen ser todos del mismo rubro) y el foco en el código, que es donde
// escribe el lector de mano.
function _invSiguiente(cat) {
  _invEditingId = null;
  const t = document.getElementById('inv-form-title');
  if (t) t.textContent = '➕ Nuevo producto';
  const stminAntes = document.getElementById('inv-fi-stockmin')?.value;
  // 🌐 "Para qué celu" también se repite en la tanda (fundas del mismo modelo)
  const compatAntes = document.getElementById('inv-fi-compat')?.value;
  _clearProductoForm();
  if (cat) document.getElementById('inv-fi-cat').value = cat;
  if (compatAntes) document.getElementById('inv-fi-compat').value = compatAntes;
  // La cantidad SÍ se borra (cada artículo tiene la suya) pero el mínimo suele
  // repetirse en toda la tanda: volver a escribirlo 150 veces no tiene sentido.
  if (stminAntes) document.getElementById('inv-fi-stockmin').value = stminAntes;
  const del = document.getElementById('inv-form-del');
  if (del) del.style.display = 'none';
  const etq = document.getElementById('inv-form-etq');
  if (etq) etq.style.display = 'none';
  const hist = document.getElementById('inv-form-hist');
  if (hist) hist.style.display = 'none';
  // Las copias son de cada artículo; la casilla queda tildada para la tanda
  const cop = document.getElementById('inv-fi-etq-copias');
  if (cop) cop.value = '';
  _invPintarMoneda();
  const cod = document.getElementById('inv-fi-cod');
  if (cod) { cod.value = ''; setTimeout(() => cod.focus(), 60); }
}

// ══════════════════════════════════════════
//  ETIQUETAS DE ARTÍCULOS
// ══════════════════════════════════════════
// Se imprime lo que está a la vista: filtrás por categoría y salen las de esa
// categoría. Una copia por artículo; para la góndola se pide cuántas.
function imprimirEtiquetasInv() {
  closeInvMenu();
  const lista = _invFiltrados();
  if (!lista.length) { toast('No hay artículos en la lista', 'error'); return; }
  if (typeof printEtiquetasProductos !== 'function') { toast('No se puede imprimir desde acá', 'error'); return; }
  const copias = prompt(`${lista.length} artículo${lista.length > 1 ? 's' : ''} a la vista.\n¿Cuántas etiquetas de cada uno?`, '1');
  if (copias === null) return;
  printEtiquetasProductos(lista, Number(copias) || 1);
}

// Al terminar de cargar una tanda: las etiquetas de todo lo que entró hoy, sin
// tener que acordarse cuáles fueron ni buscarlos uno por uno.
function etiquetasDeHoy() {
  closeInvMenu();
  const hoy = PRODUCTOS.filter(_invEsDeHoy);
  if (!hoy.length) { toast('Todavía no cargaste ningún artículo hoy', 'info'); return; }
  if (typeof printEtiquetasProductos !== 'function') { toast('No se puede imprimir desde acá', 'error'); return; }
  const copias = prompt(`${hoy.length} artículo${hoy.length > 1 ? 's' : ''} cargado${hoy.length > 1 ? 's' : ''} hoy.\n¿Cuántas etiquetas de cada uno?`, '1');
  if (copias === null) return;
  printEtiquetasProductos(hoy, Number(copias) || 1);
}

// Una etiqueta sola, desde la ficha del artículo.
function imprimirEtiquetaProducto(id) {
  const p = PRODUCTOS.find(x => x.id === (id || _invEditingId));
  if (!p) { toast('Guardá el artículo primero', 'error'); return; }
  if (typeof printEtiquetasProductos !== 'function') { toast('No se puede imprimir desde acá', 'error'); return; }
  const copias = prompt('¿Cuántas etiquetas?', '1');
  if (copias === null) return;
  printEtiquetasProductos([p], Number(copias) || 1);
}

// ── Códigos internos para los que no tienen ──
// Sin código no hay barras, y sin barras la etiqueta no se puede escanear en
// la caja. Los de fábrica (EAN) se respetan: esto solo toca los vacíos.
// El número lo reparte un contador común con los repuestos (ver
// tpReservarCodigos en utils.js), que viven en otra pantalla: dos cosas con el
// mismo código serían la misma cosa al escanear.
async function generarCodigosInv() {
  closeInvMenu();
  const sin = PRODUCTOS.filter(p => !String(p.codigo || '').trim());
  if (!sin.length) { toast('Todos los artículos ya tienen código', 'success'); return; }
  if (!confirm(`${sin.length} artículo${sin.length > 1 ? 's' : ''} sin código de barras.\n¿Les genero uno interno (TP…)?`)) return;
  try {
    const codigos = await tpReservarCodigos(db, sin.length, tpMaxCodigoLocal(PRODUCTOS));
    const batch = db.batch();
    sin.forEach((p, n) => batch.update(db.collection('productos').doc(p.id), { codigo: codigos[n] }));
    await batch.commit();
    toast(`✅ ${sin.length} código${sin.length > 1 ? 's' : ''} generado${sin.length > 1 ? 's' : ''}`, 'success');
  } catch (e) {
    console.error('generarCodigosInv:', e);
    toast('No se pudieron generar', 'error');
  }
}

// ── Roturas ───────────────────────────────────────────────
// Lo de dar de baja vive en roturas.js, que cargan las dos páginas: los
// repuestos se rompen igual que los vidrios y no tiene sentido tener dos
// versiones de lo mismo.
function invRotura() {
  const p = PRODUCTOS.find(x => x.id === _invEditingId);
  if (!p) { toast('Guardá el artículo primero', 'error'); return; }
  if (typeof tpRotura !== 'function') return;
  tpRotura({
    coleccion: 'productos', campoStock: 'stock', origen: 'accesorio',
    item: { id: p.id, nombre: p.nombre, codigo: p.codigo, categoria: p.categoria,
            stock: Number(p.stock) || 0 },
    costo: (typeof invCostoARS === 'function') ? invCostoARS(p) : (Number(p.precioCosto) || 0),
    alTerminar: closeProductoForm,
  });
}

function abrirRoturas() {
  closeInvMenu();
  if (typeof tpAbrirRoturas === 'function') tpAbrirRoturas();
}

// ══════════════════════════════════════════
//  EXPORTAR INVENTARIO A CSV
// ══════════════════════════════════════════
function exportInventarioCSV() {
  if (!PRODUCTOS.length) { toast('No hay productos para exportar', 'info'); return; }
  const rows = [['codigo','nombre','categoria','stock','stockMin','precioVenta','precioCostoUSD','precioCosto','activo']];
  PRODUCTOS.forEach(p => {
    rows.push([
      p.codigo || '',
      (p.nombre || '').replace(/"/g, '""'),
      p.categoria || '',
      p.stock ?? 0,
      p.stockMin ?? 0,
      p.precioVenta ?? 0,
      invCostoUSD(p),
      invCostoARS(p),
      p.activo === false ? 'no' : 'sí',
    ]);
  });
  const csv = rows.map(r => r.map(c => `"${c}"`).join(',')).join('\n');
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `inventario_${new Date().toISOString().slice(0,10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 500);
  toast('💾 CSV descargado', 'success');
}

// ══════════════════════════════════════════
//  CONTROL DE STOCK GUIADO (PRODUCTOS)
// ══════════════════════════════════════════
let _invWizList = [];
let _invWizIdx  = 0;
let _invWizStats = { actualizados: 0, omitidos: 0 };

function openInvWizard() {
  if (!PRODUCTOS.length) { toast('No hay productos cargados', 'info'); return; }
  _invWizList = PRODUCTOS.filter(p => p.activo !== false);
  _invWizIdx = 0;
  _invWizStats = { actualizados: 0, omitidos: 0 };
  if (!_invWizList.length) { toast('No hay productos activos', 'info'); return; }
  _renderInvWizModal();
}

function _renderInvWizModal() {
  // Crear modal dinámicamente la primera vez
  let modal = document.getElementById('invwiz-modal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'invwiz-modal';
    modal.className = 'modal-overlay invwiz-overlay';
    modal.innerHTML = `
      <div class="invwiz-card">
        <div class="invwiz-hdr">
          <span>🧙 Control de stock</span>
          <button onclick="closeInvWizard()" class="invwiz-close">✕</button>
        </div>
        <div class="invwiz-body">
          <div class="stockwiz-progress">
            <div class="stockwiz-progress-bar"><div id="invwiz-fill"></div></div>
            <span id="invwiz-prog-txt">1 / 1</span>
          </div>
          <div class="stockwiz-item-info">
            <div id="invwiz-nom" class="stockwiz-item-nombre"></div>
            <div id="invwiz-meta" class="stockwiz-item-meta"></div>
          </div>
          <div class="fi"><label>Cantidad <span class="stockwiz-current" id="invwiz-cur-c"></span></label>
            <input type="number" id="invwiz-fi-cant" inputmode="numeric" min="0">
          </div>
          <div class="fi"><label>Precio venta <span class="stockwiz-current" id="invwiz-cur-pv"></span></label>
            <input type="number" id="invwiz-fi-pv" inputmode="decimal" min="0" step="0.01">
          </div>
          <div class="stockwiz-btns">
            <button class="btn-secondary" id="invwiz-prev-btn" onclick="_invWizPrev()">◀ Anterior</button>
            <button class="btn-secondary" onclick="_invWizSkip()">Omitir →</button>
            <button class="btn-primary" onclick="_invWizSaveNext()">💾 Guardar</button>
          </div>
          <div class="stockwiz-finish-row">
            <button class="btn-link" onclick="_invWizFinish()">Finalizar antes</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
  }
  modal.classList.remove('hidden');
  _invWizRender();
}

function closeInvWizard() {
  document.getElementById('invwiz-modal')?.classList.add('hidden');
}

function _invWizRender() {
  if (_invWizIdx >= _invWizList.length) { _invWizFinish(); return; }
  const p = _invWizList[_invWizIdx];
  const total = _invWizList.length;
  const num = _invWizIdx + 1;
  document.getElementById('invwiz-fill').style.width = ((num - 1) / total * 100) + '%';
  document.getElementById('invwiz-prog-txt').textContent = `${num} / ${total}`;
  document.getElementById('invwiz-nom').textContent = p.nombre || '(sin nombre)';
  document.getElementById('invwiz-meta').textContent = [p.categoria, p.codigo].filter(Boolean).join(' · ') || '—';
  document.getElementById('invwiz-cur-c').textContent  = `(actual: ${Number(p.stock) || 0})`;
  document.getElementById('invwiz-cur-pv').textContent = `(actual: $${Number(p.precioVenta || 0).toLocaleString('es-AR')})`;
  document.getElementById('invwiz-fi-cant').value = Number(p.stock) || 0;
  document.getElementById('invwiz-fi-pv').value   = Number(p.precioVenta) || 0;
  document.getElementById('invwiz-prev-btn').disabled = (_invWizIdx === 0);
  setTimeout(() => document.getElementById('invwiz-fi-cant')?.select?.(), 80);
}

function _invWizPrev() { if (_invWizIdx > 0) { _invWizIdx--; _invWizRender(); } }

function _invWizSkip() { _invWizStats.omitidos++; _invWizIdx++; _invWizRender(); }

async function _invWizSaveNext() {
  const p = _invWizList[_invWizIdx];
  if (!p) return;
  const cant = parseInt(document.getElementById('invwiz-fi-cant').value);
  const pv   = parseFloat(document.getElementById('invwiz-fi-pv').value);
  const update = {};
  if (!isNaN(cant) && cant !== (Number(p.stock) || 0)) update.stock = cant;
  if (!isNaN(pv)   && pv   !== (Number(p.precioVenta) || 0)) update.precioVenta = pv;
  if (Object.keys(update).length === 0) {
    _invWizStats.omitidos++; _invWizIdx++; _invWizRender(); return;
  }
  try {
    await db.collection('productos').doc(p.id).set(update, { merge: true });
    if ('stock' in update) if (typeof movStockDiff === 'function') movStockDiff({ tipo: 'accesorio', id: p.id, doc: p, motivo: 'control', detalle: 'control de stock guiado' }, p.stock, update.stock);
    Object.assign(p, update);
    _invWizStats.actualizados++;
    _invWizIdx++;
    _invWizRender();
  } catch (e) {
    console.error('invwiz save:', e);
    toast('Error al guardar', 'error');
  }
}

function _invWizFinish() {
  const total = _invWizList.length;
  const restantes = Math.max(0, total - _invWizIdx);
  toast(`✅ Control terminado · ${_invWizStats.actualizados} actualizados · ${_invWizStats.omitidos} omitidos · ${restantes} sin revisar`, 'success');
  closeInvWizard();
}

// ══════════════════════════════════════════
//  CARGAR COSTOS — todos en una lista
// ══════════════════════════════════════════
// Abrir artículo por artículo para ponerle el costo era eterno. Acá van todos
// los de la lista que estás viendo (mismos filtros y búsqueda), con un
// casillero de costo cada uno. Se guardan solo los que cambiaron.
// El casillero va en la moneda elegida ($ o u$, la misma del formulario).
// Antes era solo en dólares: cargando $2.550 lo tomaba como u$2.550 y decía
// que el artículo costaba más de 3 millones de pesos.
// Solo el dueño: el costo no lo ven los empleados.
// Alan (07/12): "ayudame a cargar el costo de las reparaciones y accesorios
// de una manera práctica y ágil". De entrada se ven solo los que NO tienen
// costo; "Completar con el X% del precio" llena los vacíos de una (para los
// que no sabés exacto, revisás y guardás); y al guardar se ofrece corregir la
// ganancia de las ventas que ya se hicieron con esos artículos sin costo.
// opts.todos: todos los artículos (no solo los de la lista filtrada que se
// está viendo), como cuando se abre desde el aviso de Inicio.
function invSinCosto(p) { return !(invCostoUSD(p) > 0) && !(Number(p && p.precioCosto) > 0); }

function abrirCostosInv(opts = {}) {
  if (!_invIsOwner()) { toast('🔒 Activá el modo dueño para cargar costos', 'error'); return; }
  const lista = (opts.todos ? PRODUCTOS : _invFiltrados()).filter(p => p.activo !== false)
    .slice().sort((a, b) => (a.nombre || '').localeCompare(b.nombre || '', 'es'));
  if (!lista.length) { toast('No hay artículos en la lista', 'error'); return; }
  const d = invDolar();
  const enUSD = invMoneda() === 'usd';
  const faltan = lista.filter(invSinCosto).length;
  const solo = opts.soloFaltan !== false && faltan > 0;

  document.getElementById('inv-costos-modal')?.remove();
  const m = document.createElement('div');
  m.id = 'inv-costos-modal';
  m.className = 'modal-overlay';
  m.innerHTML = `
  <div class="modal-card form-card">
    <div class="modal-header">
      <h3>💵 Cargar costos <small style="font-weight:500;color:var(--t3)">${lista.length} artículos${d > 0 ? ' · dólar $' + d.toLocaleString('es-AR') : ''}</small>
        <span class="inv-moneda">
          <button type="button" id="invc-mon-ars" class="inv-mon-btn${enUSD ? '' : ' inv-mon-on'}" onclick="_invCostosMoneda('ars')">$</button>
          <button type="button" id="invc-mon-usd" class="inv-mon-btn${enUSD ? ' inv-mon-on' : ''}" onclick="_invCostosMoneda('usd')">u$</button>
        </span></h3>
      <button class="modal-close" onclick="cerrarCostosInv()">✕</button>
    </div>
    <div style="padding:8px 16px 0;font-size:12.5px;color:var(--t3);display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center">
      <label style="display:inline-flex;align-items:center;gap:5px;cursor:pointer">
        <input type="checkbox" id="invc-solo" onchange="_invCostosSolo(this.checked)"${solo ? ' checked' : ''}>
        Solo los que no tienen costo <b>(${faltan})</b></label>
      <span style="display:inline-flex;align-items:center;gap:5px">Completar los vacíos con el
        <input id="invc-pct" class="fi" type="number" min="1" max="100" value="${_invCostosPct()}" style="width:58px;min-height:0;padding:4px 6px">% del precio
        <button type="button" class="btn-secondary" style="min-height:0;padding:4px 10px;font-size:12px" onclick="_invCostosCompletarPct()">Completar</button></span>
      <span id="invc-pct-res"></span>
    </div>
    <div class="modal-body" style="max-height:62vh;overflow:auto">
      ${lista.map(p => {
        const usd = invCostoUSD(p), viejo = Number(p.precioCosto) || 0;
        // En pesos: lo que se pagó; si no está, los dólares al dólar de hoy
        const ars = viejo > 0 ? Math.round(viejo) : (usd && d ? Math.round(usd * d) : 0);
        const val = enUSD ? usd : ars;
        return `<div class="invc-fila" data-falta="${invSinCosto(p) ? '1' : '0'}" style="display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid var(--border)">
          <div style="flex:1;min-width:0">
            <div style="font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(p.nombre || '(sin nombre)')}</div>
            <div style="font-size:12px;color:var(--t3)">${esc(p.codigo || 'sin código')} · venta $${(Number(p.precioVenta) || 0).toLocaleString('es-AR')}</div>
          </div>
          <span class="invc-mon" style="font-size:13px;color:var(--t3)">${enUSD ? 'u$' : '$'}</span>
          <input class="fi invc-usd" data-id="${esc(p.id)}" data-antes="${val || ''}" data-pv="${Number(p.precioVenta) || 0}" type="number" min="0" step="0.01"
                 inputmode="decimal" value="${val || ''}" placeholder="0" style="width:90px"
                 oninput="_invCostosFila(this)">
          <span class="invc-ars" style="width:78px;font-size:12px;color:var(--t3);text-align:right">${_invCostosOtra(val, enUSD, d)}</span>
        </div>`;
      }).join('')}
    </div>
    <div class="modal-footer" style="display:flex;gap:8px;justify-content:flex-end;padding:12px 16px">
      <button class="btn-secondary" onclick="cerrarCostosInv()">Cancelar</button>
      <button class="btn-primary" id="inv-costos-save" onclick="guardarCostosInv()">Guardar costos</button>
    </div>
  </div>`;
  m.addEventListener('click', e => { if (e.target === m) cerrarCostosInv(); });
  document.body.appendChild(m);
  // Enter pasa al siguiente VISIBLE: cargar 50 costos sin tocar el mouse.
  const inputs = [...m.querySelectorAll('.invc-usd')];
  const visibles = () => inputs.filter(i => i.closest('.invc-fila').style.display !== 'none');
  inputs.forEach(el => el.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const v = visibles();
    (v[v.indexOf(el) + 1] || document.getElementById('inv-costos-save')).focus();
  }));
  // Al entrar a un casillero queda todo marcado: escribir reemplaza (si no,
  // el número nuevo se pegaba al que estaba)
  m.addEventListener('focusin', e => { if (e.target.classList.contains('invc-usd')) e.target.select(); });
  if (solo) _invCostosSolo(true);
  setTimeout(() => visibles()[0]?.focus(), 100);
}

// "Solo sin costo" mira cómo estaba al abrir: la fila no se esconde mientras
// le escribís el número
function _invCostosSolo(si) {
  document.querySelectorAll('#inv-costos-modal .invc-fila').forEach(f => { f.style.display = si && f.dataset.falta !== '1' ? 'none' : ''; });
}

// El % que se usó la última vez (en esta compu)
function _invCostosPct() {
  try { const v = parseFloat(localStorage.getItem('tpInvCostoPct')); return v > 0 && v <= 100 ? v : 50; } catch (e) { return 50; }
}

// Costo estimado de un precio de venta: redondeado a $10 (o a centavos en u$)
function invCostoEstimado(precioVenta, pct, enUSD, dolar) {
  const pv = Number(precioVenta) || 0, p = Number(pct) || 0;
  if (!(pv > 0 && p > 0)) return 0;
  const pesos = pv * p / 100;
  if (enUSD) return dolar > 0 ? Math.round(pesos / dolar * 100) / 100 : 0;
  return Math.round(pesos / 10) * 10;
}

// 🧮 Llena SOLO los casilleros vacíos (de las filas que se ven) con el % del
// precio de venta. No guarda: quedan marcados para revisar y tocar Guardar.
function _invCostosCompletarPct() {
  const m = document.getElementById('inv-costos-modal');
  if (!m) return;
  const pct = parseFloat(document.getElementById('invc-pct')?.value) || 0;
  const res = document.getElementById('invc-pct-res');
  if (!(pct > 0 && pct <= 100)) { if (res) { res.style.color = '#dc2626'; res.textContent = 'Poné un % entre 1 y 100'; } return; }
  try { localStorage.setItem('tpInvCostoPct', String(pct)); } catch (e) {}
  const enUSD = invMoneda() === 'usd', d = invDolar();
  if (enUSD && !(d > 0)) { if (res) { res.style.color = '#dc2626'; res.textContent = 'Sin dólar no se puede calcular en u$'; } return; }
  let n = 0, sinPrecio = 0;
  m.querySelectorAll('.invc-usd').forEach(el => {
    if (el.closest('.invc-fila').style.display === 'none' || parseFloat(el.value) > 0) return;
    const v = invCostoEstimado(el.dataset.pv, pct, enUSD, d);
    if (!(v > 0)) { sinPrecio++; return; }
    el.value = v; el.style.borderColor = '#f59e0b'; _invCostosFila(el); n++;
  });
  if (res) {
    res.style.color = n ? '#10b981' : '#b45309';
    res.textContent = n ? `✅ ${n} completado${n === 1 ? '' : 's'}: revisá y tocá Guardar${sinPrecio ? ` · ${sinPrecio} sin precio de venta` : ''}` : 'No había vacíos con precio de venta';
  }
}

// Desde el aviso de Inicio (caja.html?action=costos): todos los artículos,
// solo los que faltan. Si la lista de productos todavía no llegó, se espera.
async function invCostosFaltan() {
  if (typeof _listenProductos === 'function') _listenProductos();
  for (let i = 0; i < 40 && !PRODUCTOS.length; i++) await new Promise(r => setTimeout(r, 200));
  abrirCostosInv({ todos: true, soloFaltan: true });
}

// ── 📈 Corregir la ganancia de las ventas ya hechas ──────────────
// Antes, un accesorio vendido sin costo contaba su precio ENTERO como
// ganancia (una funda de $15.000 = $15.000 ganados). Las ventas nuevas ya no
// lo cuentan (caja.js las marca: item.sinCosto). Con el costo cargado se
// arreglan las dos: a la vieja se le resta el costo, a la nueva se le suma lo
// que ganó. Pura (la prueba la usa sola): devuelve { patch, arreglados } o null.
function invPatchVentaCosto(m, costos) {
  if (!m || m.tipo !== 'ingreso' || !Array.isArray(m.items) || !costos) return null;
  let delta = 0, costoMas = 0, arreglados = 0;
  const items = m.items.map(it => {
    if (!it || it.source !== 'producto' || !it.id || !(costos[it.id] > 0) || Number(it.costoARSUnit) > 0) return it;
    const c = Math.round(costos[it.id]), q = Math.max(1, Number(it.qty) || 1), pu = Number(it.precioUnit) || 0;
    delta += it.sinCosto ? (pu - c) * q : -(c * q);
    costoMas += c * q; arreglados++;
    const n = Object.assign({}, it, { costoARSUnit: c });
    delete n.sinCosto;
    return n;
  });
  if (!arreglados) return null;
  const patch = { items, costoARSTotal: (Number(m.costoARSTotal) || 0) + costoMas };
  if (typeof m.gananciaARS === 'number') patch.gananciaARS = m.gananciaARS + delta;
  if (m.items.length === 1 && 'costoARSUnit' in m) patch.costoARSUnit = items[0].costoARSUnit;
  if (m.itemsSinCosto != null) {
    const quedan = items.filter(i => i && i.sinCosto).length;
    patch.itemsSinCosto = quedan;
    // La marca "sin costo" se va solo si la puso un artículo (no una reparación ni un equipo)
    if (!quedan && m.sinCostoPorItems && !m.repairId && !m.stockId) patch.sinCosto = false;
  }
  return { patch, arreglados };
}

async function invCorregirVentas(costos, dias) {
  const hoy = new Date(Date.now() - 3 * 3600 * 1000);           // hora de Argentina
  const desde = new Date(hoy.getTime() - dias * 86400000).toISOString().slice(0, 10);
  const snap = await db.collection('caja_movimientos').where('fecha', '>=', desde).get();
  if (typeof cupoContar === 'function') cupoContar('caja (corregir ganancia)', snap.size);
  const cambios = [];
  let arts = 0;
  snap.docs.forEach(d => { const r = invPatchVentaCosto(d.data(), costos); if (r) { cambios.push({ ref: d.ref, patch: r.patch }); arts += r.arreglados; } });
  for (let i = 0; i < cambios.length; i += 450) {
    const batch = db.batch();
    cambios.slice(i, i + 450).forEach(c => batch.update(c.ref, c.patch));
    await batch.commit();
  }
  return { ventas: cambios.length, arts, revisadas: snap.size };
}

function _invOfrecerCorregir(costos) {
  const n = Object.keys(costos).length;
  if (!n) return;
  document.getElementById('invc-corr')?.remove();
  const m = document.createElement('div');
  m.id = 'invc-corr';
  m.className = 'modal-overlay';
  m.innerHTML = `<div class="modal-card form-card" style="max-width:440px">
    <div class="modal-header"><h3>📈 ¿Corregir las ventas ya hechas?</h3><button class="modal-close" onclick="document.getElementById('invc-corr').remove()">✕</button></div>
    <div class="modal-body" style="gap:10px">
      <p style="margin:0;font-size:14px">Si esos ${n === 1 ? 'artículo se vendió' : n + ' artículos se vendieron'} antes sin costo, en la caja figuran con una ganancia que no es. Se corrige con el costo que acabás de cargar.</p>
      <p style="margin:0;font-size:12px;color:var(--t3)">Lee los movimientos de la caja del período (más días, más lectura del cupo de Firebase).</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button type="button" class="btn-primary" onclick="_invCorregirVentasYa(30)">Últimos 30 días</button>
        <button type="button" class="btn-secondary" onclick="_invCorregirVentasYa(90)">Últimos 90 días</button>
        <button type="button" class="btn-secondary" onclick="document.getElementById('invc-corr').remove()">Ahora no</button>
      </div>
      <div id="invc-corr-res" style="font-size:13px"></div>
    </div></div>`;
  m._costos = costos;
  document.body.appendChild(m);
}

async function _invCorregirVentasYa(dias) {
  const m = document.getElementById('invc-corr');
  const res = document.getElementById('invc-corr-res');
  if (!m) return;
  m.querySelectorAll('button').forEach(b => { b.disabled = true; });
  if (res) res.textContent = '⏳ Revisando la caja…';
  try {
    const r = await invCorregirVentas(m._costos, dias);
    m.remove();
    toast(r.ventas ? `📈 Ganancia corregida en ${r.ventas} venta${r.ventas === 1 ? '' : 's'} (${r.arts} artículo${r.arts === 1 ? '' : 's'})` : 'No había ventas sin costo de esos artículos en ese período', 'success');
  } catch (e) {
    console.error('corregir ventas:', e);
    if (res) { res.style.color = '#dc2626'; res.textContent = 'No se pudo (¿sin señal?). Probá de nuevo.'; }
    m.querySelectorAll('button').forEach(b => { b.disabled = false; });
  }
}

// Al costado de cada casillero, lo mismo en la otra moneda
function _invCostosOtra(v, enUSD, d) {
  v = Number(v) || 0;
  if (!(v > 0 && d > 0)) return '';
  return enUSD ? '$' + Math.round(v * d).toLocaleString('es-AR') : 'u$' + (v / d).toFixed(2);
}

function _invCostosFila(el) {
  const otra = el.parentElement.querySelector('.invc-ars');
  if (otra) otra.textContent = _invCostosOtra(parseFloat(el.value), invMoneda() === 'usd', invDolar());
}

// Cambiar $ ↔ u$ con la lista abierta: los números se convierten (lo escrito
// y lo que había), así no se pierde nada ni cuenta como cambio.
function _invCostosMoneda(m) {
  const antes = invMoneda();
  invSetMoneda(m);
  const nueva = invMoneda(), d = invDolar();
  const modal = document.getElementById('inv-costos-modal');
  if (!modal) return;
  document.getElementById('invc-mon-ars')?.classList.toggle('inv-mon-on', nueva === 'ars');
  document.getElementById('invc-mon-usd')?.classList.toggle('inv-mon-on', nueva === 'usd');
  if (nueva === antes) return;
  if (!(d > 0)) { toast('Sin cotización del dólar no se puede convertir', 'error'); return; }
  const conv = v => { v = parseFloat(v) || 0; if (!v) return ''; return nueva === 'usd' ? Math.round((v / d) * 100) / 100 : Math.round(v * d); };
  modal.querySelectorAll('.invc-usd').forEach(el => {
    el.value = conv(el.value);
    el.dataset.antes = String(conv(el.dataset.antes));
    _invCostosFila(el);
  });
  modal.querySelectorAll('.invc-mon').forEach(s => { s.textContent = nueva === 'usd' ? 'u$' : '$'; });
}

function cerrarCostosInv() {
  document.getElementById('inv-costos-modal')?.remove();
}

// Lo que cambió en la lista, listo para guardar. Aparte para poder probarlo.
// moneda: en qué está escrito ('usd' o 'ars'). Se guardan las dos: lo que
// escribiste tal cual y lo otro convertido al dólar de hoy.
function _invCostosCambios(inputs, dolar, moneda) {
  const out = [];
  const enUSD = moneda !== 'ars';
  inputs.forEach(el => {
    const nuevo = Math.max(0, parseFloat(el.value) || 0);
    const antes = parseFloat(el.dataset.antes) || 0;
    if (Math.abs(nuevo - antes) < 0.005) return;
    let data;
    if (enUSD) {
      data = { precioCostoUSD: nuevo };
      if (nuevo > 0 && dolar > 0) data.precioCosto = Math.round(nuevo * dolar);
    } else {
      data = { precioCosto: Math.round(nuevo),
               precioCostoUSD: nuevo > 0 && dolar > 0 ? Math.round((nuevo / dolar) * 100) / 100 : 0 };
    }
    out.push({ id: el.dataset.id, data });
  });
  return out;
}

async function guardarCostosInv() {
  const m = document.getElementById('inv-costos-modal');
  if (!m) return;
  const cambios = _invCostosCambios([...m.querySelectorAll('.invc-usd')], invDolar(), invMoneda());
  if (!cambios.length) { cerrarCostosInv(); toast('No cambiaste ningún costo', 'info'); return; }
  const btn = document.getElementById('inv-costos-save');
  if (btn) btn.disabled = true;
  try {
    // Firestore acepta hasta 500 escrituras por tanda.
    for (let i = 0; i < cambios.length; i += 450) {
      const batch = db.batch();
      cambios.slice(i, i + 450).forEach(c => batch.update(db.collection('productos').doc(c.id),
        Object.assign({}, c.data, { updatedAt: firebase.firestore.FieldValue.serverTimestamp() })));
      await batch.commit();
    }
    cerrarCostosInv();
    toast(`✅ ${cambios.length} costo${cambios.length === 1 ? '' : 's'} guardado${cambios.length === 1 ? '' : 's'}`, 'success');
    // Los que quedaron con costo en pesos: ofrecer corregir las ventas ya hechas
    const costos = {};
    cambios.forEach(c => { if (Number(c.data.precioCosto) > 0) costos[c.id] = Number(c.data.precioCosto); });
    _invOfrecerCorregir(costos);
  } catch (e) {
    console.error('costos:', e);
    toast('Error al guardar los costos', 'error');
    if (btn) btn.disabled = false;
  }
}

// ══════════════════════════════════════════
//  SELECCIONAR VARIOS — modificar o eliminar en masa
// ══════════════════════════════════════════
// Menú → ☑️ Seleccionar varios. Tocar un artículo lo marca; abajo aparece una
// barra con cuántos van y las acciones. "Todos" marca los de la lista que se
// está viendo (con la búsqueda y los filtros puestos): así "todas las fundas"
// es filtrar por Funda / Cover y tocar Todos.
let _invSelModo = false;
let _invSel = new Set();

function invSelEntrar() {
  _invSelModo = true;
  _invSel = new Set();
  // Que la barra de abajo no tape el último artículo.
  const l = document.getElementById('inv-list');
  if (l) l.style.paddingBottom = '80px';
  renderInventario();
  _invSelBarra();
  toast('Tocá los artículos para marcarlos', 'info');
}

function invSelSalir() {
  _invSelModo = false;
  _invSel = new Set();
  document.getElementById('inv-sel-barra')?.remove();
  const l = document.getElementById('inv-list');
  if (l) l.style.paddingBottom = '';
  renderInventario();
}

function _invSelToggle(id) {
  if (_invSel.has(id)) _invSel.delete(id); else _invSel.add(id);
  renderInventario();
}

function invSelTodos() {
  const ids = _invFiltrados().map(p => p.id);
  // Si ya estaban todos marcados, el mismo botón los desmarca.
  const todos = ids.length && ids.every(id => _invSel.has(id));
  ids.forEach(id => todos ? _invSel.delete(id) : _invSel.add(id));
  renderInventario();
}

function _invSelBarra() {
  let b = document.getElementById('inv-sel-barra');
  if (!b) {
    b = document.createElement('div');
    b.id = 'inv-sel-barra';
    b.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:900;display:flex;gap:8px;align-items:center;' +
      'padding:10px 12px calc(10px + env(safe-area-inset-bottom));background:var(--card,#fff);' +
      'border-top:1px solid var(--border);box-shadow:0 -4px 16px rgba(0,0,0,.12)';
    document.body.appendChild(b);
  }
  const n = _invSel.size;
  // Compactos a proposito: con el padding normal de los botones, en un
  // telefono "3 marcados" se parte en dos renglones.
  const chico = 'padding:9px 13px;font-size:14px;flex-shrink:0';
  b.innerHTML = `
    <b style="flex:1;min-width:0;font-size:15px;white-space:nowrap">${n} marcado${n === 1 ? '' : 's'}</b>
    <button class="btn-secondary" style="${chico}" onclick="invSelTodos()">Todos</button>
    <button class="btn-primary" style="${chico}" ${n ? '' : 'disabled'} onclick="invSelAcciones()">Acciones</button>
    <button class="btn-secondary" style="${chico}" onclick="invSelSalir()" title="Salir">✕</button>`;
}

function _invSelLista() {
  return PRODUCTOS.filter(p => _invSel.has(p.id));
}

function invSelAcciones() {
  const n = _invSel.size;
  if (!n || typeof openSheet !== 'function') return;
  openSheet(`${n} artículo${n === 1 ? '' : 's'}`, [
    { icon: '💲', label: 'Cambiar precio', sub: 'Un precio fijo, o subir/bajar un % (dueño)', onClick: () => { closeInvMenu(); invSelPrecio(); } },
    { icon: '🗂️', label: 'Cambiar categoría', onClick: () => { closeInvMenu(); invSelCategoria(); } },
    { icon: '📦', label: 'Cambiar stock', sub: 'Un número fijo, o sumar/restar', onClick: () => { closeInvMenu(); invSelStock(); } },
    { icon: '⏸️', label: 'Desactivar', sub: 'No se venden ni aparecen en la caja', onClick: () => { closeInvMenu(); invSelActivo(false); } },
    { icon: '▶️', label: 'Activar', onClick: () => { closeInvMenu(); invSelActivo(true); } },
    { icon: '🏷️', label: 'Imprimir etiquetas', onClick: () => { closeInvMenu(); printEtiquetasProductos(_invSelLista(), 1); } },
    { icon: '🪧', label: 'Carteles de exhibición', sub: 'Para la vitrina, con nombre y precio',
      onClick: () => { closeInvMenu(); if (typeof cartAccAbrir === 'function') cartAccAbrir(_invSelLista()); } },
    { divider: true },
    { icon: '🗑️', label: 'Eliminar', sub: 'No se puede deshacer (dueño, con PIN)', danger: true, onClick: () => { closeInvMenu(); invSelEliminar(); } },
  ]);
}

// "8000" = ese precio · "+10%" / "-5%" = sube o baja ese porcentaje, redondeado
// a $100 · "+500" / "-500" = suma o resta pesos. Devuelve null si no se entiende.
function _invNuevoPrecio(txt, actual) {
  const t = String(txt || '').trim().replace(/\s/g, '').replace(/\$/g, '');
  if (!t) return null;
  const pct = t.match(/^([+-])(\d+(?:[.,]\d+)?)%$/);
  if (pct) {
    const f = 1 + (pct[1] === '-' ? -1 : 1) * parseFloat(pct[2].replace(',', '.')) / 100;
    return Math.max(0, Math.round((Number(actual) || 0) * f / 100) * 100);
  }
  const rel = t.match(/^([+-])(\d+)$/);
  if (rel) return Math.max(0, (Number(actual) || 0) + (rel[1] === '-' ? -1 : 1) * parseInt(rel[2], 10));
  const abs = t.replace(/\./g, '');
  return /^\d+$/.test(abs) ? parseInt(abs, 10) : null;
}

// "10" = queda en 10 · "+5" / "-2" = suma o resta (nunca menos de 0).
function _invNuevoStock(txt, actual) {
  const t = String(txt || '').trim().replace(/\s/g, '');
  const rel = t.match(/^([+-])(\d+)$/);
  if (rel) return Math.max(0, (Number(actual) || 0) + (rel[1] === '-' ? -1 : 1) * parseInt(rel[2], 10));
  return /^\d+$/.test(t) ? parseInt(t, 10) : null;
}

// Escribe los cambios en tandas (Firestore acepta hasta 500 por tanda).
async function _invSelGuardar(cambios, borrar) {
  // 📜 lo que había antes de tocar nada (el listener se actualiza al guardar)
  const antes = {};
  cambios.forEach(c => { const p = PRODUCTOS.find(x => x.id === c.id); if (p) antes[c.id] = p; });
  for (let i = 0; i < cambios.length; i += 450) {
    const batch = db.batch();
    cambios.slice(i, i + 450).forEach(c => {
      const ref = db.collection('productos').doc(c.id);
      if (borrar) batch.delete(ref);
      else batch.update(ref, Object.assign({}, c.data, { updatedAt: firebase.firestore.FieldValue.serverTimestamp() }));
    });
    await batch.commit();
  }
  if (typeof movStock !== 'function') return;
  cambios.forEach(c => {
    const p = antes[c.id];
    if (!p) return;
    if (borrar) movStock({ tipo: 'accesorio', id: c.id, doc: p, cant: -(Number(p.stock) || 0), antes: Number(p.stock) || 0, despues: 0, motivo: 'baja', detalle: 'borrado de a varios' });
    else if (c.data && 'stock' in c.data) movStockDiff({ tipo: 'accesorio', id: c.id, doc: p, motivo: 'ajuste', detalle: 'cambio de a varios' }, p.stock, c.data.stock);
  });
}

async function _invSelAplicar(cambios, mensaje, borrar) {
  if (!cambios.length) { toast('No hay nada que cambiar', 'info'); return; }
  try {
    await _invSelGuardar(cambios, borrar);
    toast('✅ ' + mensaje, 'success');
    invSelSalir();
  } catch (e) {
    console.error('selección:', e);
    toast(e?.code === 'permission-denied' ? 'Sin permiso para hacer eso' : 'Error al guardar los cambios', 'error');
  }
}

function invSelPrecio() {
  if (!_invIsOwner()) { toast('🔒 Cambiar precios en masa es del modo dueño', 'error'); return; }
  const lista = _invSelLista();
  const r = prompt(`Precio para ${lista.length} artículo${lista.length === 1 ? '' : 's'}:\n\n` +
    `• 8000 → todos a $8.000\n• +10% → suben 10% (redondeado a $100)\n• -5% → bajan 5%\n• +500 → $500 más cada uno`, '+10%');
  if (r === null) return;
  const cambios = [];
  for (const p of lista) {
    const nuevo = _invNuevoPrecio(r, p.precioVenta);
    if (nuevo === null) { toast('No entendí el precio: probá con 8000, +10% o -500', 'error'); return; }
    if (nuevo !== (Number(p.precioVenta) || 0)) cambios.push({ id: p.id, data: { precioVenta: nuevo } });
  }
  const ej = lista[0];
  const ejTxt = ej ? `\n\nEj.: ${ej.nombre}: $${_fmtNum(ej.precioVenta || 0)} → $${_fmtNum(_invNuevoPrecio(r, ej.precioVenta))}` : '';
  if (cambios.length && !confirm(`¿Cambiar el precio de ${cambios.length} artículo${cambios.length === 1 ? '' : 's'}?${ejTxt}`)) return;
  _invSelAplicar(cambios, `Precio cambiado en ${cambios.length} artículo${cambios.length === 1 ? '' : 's'}`);
}

function invSelCategoria() {
  const cats = invCategorias();
  const r = prompt('Categoría nueva:\n\n' + cats.map((c, i) => `${i + 1}. ${c}`).join('\n') +
    '\n\nNúmero, o escribí una nueva:', '');
  if (r === null || !r.trim()) return;
  const n = parseInt(r.trim(), 10);
  const cat = (String(n) === r.trim() && cats[n - 1]) ? cats[n - 1] : r.trim();
  const cambios = _invSelLista().filter(p => p.categoria !== cat).map(p => ({ id: p.id, data: { categoria: cat } }));
  _invSelAplicar(cambios, `${cambios.length} artículo${cambios.length === 1 ? '' : 's'} pasaron a ${cat}`);
}

function invSelStock() {
  const r = prompt('Stock:\n\n• 10 → todos quedan en 10\n• +5 → suma 5 a cada uno\n• -2 → resta 2 (nunca menos de 0)', '');
  if (r === null) return;
  const cambios = [];
  for (const p of _invSelLista()) {
    const nuevo = _invNuevoStock(r, p.stock);
    if (nuevo === null) { toast('No entendí: probá con 10, +5 o -2', 'error'); return; }
    if (nuevo !== (Number(p.stock) || 0)) cambios.push({ id: p.id, data: { stock: nuevo } });
  }
  _invSelAplicar(cambios, `Stock cambiado en ${cambios.length} artículo${cambios.length === 1 ? '' : 's'}`);
}

function invSelActivo(activo) {
  const cambios = _invSelLista().filter(p => (p.activo !== false) !== activo).map(p => ({ id: p.id, data: { activo } }));
  _invSelAplicar(cambios, `${cambios.length} artículo${cambios.length === 1 ? '' : 's'} ${activo ? 'activados' : 'desactivados'}`);
}

function invSelEliminar() {
  if (!_invIsOwner() && !_invBorraEmpleado()) { toast('🔒 Eliminar es del modo dueño', 'error'); return; }
  const lista = _invSelLista();
  const muestra = lista.slice(0, 5).map(p => '• ' + p.nombre).join('\n') + (lista.length > 5 ? `\n… y ${lista.length - 5} más` : '');
  if (!confirm(`¿ELIMINAR ${lista.length} artículo${lista.length === 1 ? '' : 's'}?\n\n${muestra}\n\nNo se puede deshacer. ` +
               `Si solo no los querés ver en la caja, usá Desactivar.`)) return;
  (_invBorraEmpleado() ? (cb => cb()) : _invRequirePin)(() => {
    _invSelAplicar(lista.map(p => ({ id: p.id })), `${lista.length} artículo${lista.length === 1 ? '' : 's'} eliminado${lista.length === 1 ? '' : 's'}`, true);
  }, `PIN para eliminar ${lista.length} artículos`);
}

