// ══════════════════════════════════════════════════════════════
//  🔔 PEDIDOS DE LA PÁGINA — lo que /equipos le manda a la app
// ══════════════════════════════════════════════════════════════
// Alan (01/01/2027): "¿cómo mejoramos la página y su relación con la app?".
// La app le mandaba los equipos a la página y la página no devolvía nada: las
// consultas quedaban sueltas en WhatsApp. Stock → menú → 🌐 Página de equipos:
//   🔔 Esperan    quién pidió "Avisame cuando entre", y si YA hay uno en stock
//   🔁 Usados     los que quieren entregar, con fotos, para contestar
//   👀 Qué miran  lo más visto y lo que buscan y no hay
//   📷 Fotos      5 por día de los que están en la página sin fotos
// Lo que se puede vender hoy aparece solo en "Para hacer hoy" (hoy.js).
//
// Entra por api/_web.js. CUPO: un solo listener, sobre los pedidos sin
// contestar (son pocos); las fotos y las estadísticas, recién al abrirlas.
// Los datos del cliente no van a la actividad ni a la consola.
//
// Lo de arriba son cuentas puras (tests/test-pagina-pedidos.js).
'use strict';

const PW_DIAS = 90;          // un "avisame" más viejo que esto ya compró en otro lado
const PW_FOTOS_DIA = 5;
const PW_PROBLEMAS = { pantalla: 'pantalla rota o con manchas', tapa: 'tapa o marco rotos', bateria: 'la batería dura poco', camara: 'falla la cámara',
  huella: 'no anda la huella o Face ID', carga: 'problemas para cargar', reparado: 'ya fue reparado', cuenta: 'NO recuerda la cuenta o la clave' };
const PW_ESTADOS = { impecable: 'Impecable', marcas: 'Con marcas de uso', golpes: 'Con golpes o rayones' };

// ══════════════ ¿Es el que busca? ══════════════
// El cliente escribe "iphone 13 pro 128", "el a15 de samsung", "S24FE", y en
// el stock dice "Samsung a 15" o "Galaxy A15". Se saca lo que identifica al
// modelo: los códigos con número (a15, g54, 13) y las palabras que lo cambian
// (pro, max, plus, ultra, fe…). Un 13 no es un 13 Pro: mejor no avisar que
// escribirle a un cliente por el que no es.
const PW_MARCAS = [[/\b(iphone|apple)\b/, 'iPhone'], [/\b(samsung|galaxy)\b/, 'Samsung'], [/\b(motorola|moto)\b/, 'Motorola'], [/\b(xiaomi|redmi|poco)\b/, 'Xiaomi'],
  [/\b(huawei)\b/, 'Huawei'], [/\b(pixel|google)\b/, 'Google'], [/\btcl\b/, 'TCL'], [/\bzte\b/, 'ZTE'], [/\bnokia\b/, 'Nokia'], [/\boppo\b/, 'OPPO'],
  [/\brealme\b/, 'Realme'], [/\bhonor\b/, 'Honor'], [/\binfinix\b/, 'Infinix'], [/\btecno\b/, 'Tecno']];
const PW_CAMBIAN = ['pro', 'max', 'plus', 'ultra', 'mini', 'fe', 'lite', 'flip', 'fold', 'note', 'edge', 'razr', 'power', 'neo', 'play', 'air', 'stylus', 'fusion', 'core', 'prime', 'spark', 'hot'];
const PW_SUELTOS = ['se', 'xr', 'xs', 'x'];      // iPhone SE / XR / XS / X: modelos sin número
function pwModelo(texto, marca) {
  let s = String(texto || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\+/g, ' plus ').replace(/[^a-z0-9 ]+/g, ' ');
  let m = marca ? ((typeof marcaCanon === 'function') ? marcaCanon(marca) : marca) : '';
  if (!m) { const h = PW_MARCAS.find(([re]) => re.test(s)); m = h ? h[1] : ''; }
  s = s.replace(/promax/g, 'pro max')
    .replace(/\b\d+ ?(gb|tb)\b/g, ' ').replace(/\b[45]g\b|\blte\b/g, ' ')
    .replace(/(\d)(pro|max|plus|ultra|mini|fe|lite|air|neo|play|power)\b/g, '$1 $2')
    .replace(/\b(flip|fold|note|edge|razr|iphone)(\d)/g, '$1 $2')
    .replace(/\b([a-z]) (\d{1,3}[a-z]?)\b/g, '$1$2').replace(/\b([a-z]\d{1,3}) ([es])\b/g, '$1$2');
  const pal = s.split(/\s+/).filter(Boolean);
  let nucleo = pal.filter(p => /\d/.test(p) && !/^\d{4,}$/.test(p));
  // "iphone 13 128": el 128 es la memoria, no el modelo
  if (nucleo.length > 1) { const sin = nucleo.filter(p => !/^(64|128|256|512)$/.test(p)); if (sin.length) nucleo = sin; }
  if (m === 'iPhone' || !m) PW_SUELTOS.forEach(x => { if (pal.includes(x)) nucleo.push(x); });
  const cambian = PW_CAMBIAN.filter(x => pal.includes(x));
  // "13 pro" a secas: los que se nombran con un número solo son los iPhone
  if (!m && nucleo.length && nucleo.every(p => /^\d+$/.test(p) && Number(p) >= 6 && Number(p) <= 20) && !cambian.some(x => ['note', 'edge', 'razr', 'flip', 'fold'].includes(x))) m = 'iPhone';
  return { marca: m, clave: nucleo.length ? [...new Set(nucleo)].sort().join(' ') + '|' + cambian.slice().sort().join(' ') : '' };
}
function pwCoincide(aviso, eq) {
  if (!aviso || !eq || eq.vendido || eq.eliminado || eq.bloqueado || eq.reservado) return false;
  const a = pwModelo(aviso.busca), b = pwModelo(eq.modelo, eq.marca);
  if (!a.clave || a.clave !== b.clave) return false;      // "algo barato": se ve en la lista, no se cruza solo
  if (a.marca && b.marca && a.marca !== b.marca) return false;
  if (aviso.condicion && (aviso.condicion === 'nuevo') !== (eq.estado === 'Nuevo')) return false;
  // Un poco arriba de lo que dijo se lo avisa igual: 10%
  return !(Number(aviso.maximo) > 0 && Number(eq.precio) > Number(aviso.maximo) * 1.1);
}
// Los que esperan un equipo que YA está en el local. Al que se le escribió
// hace menos de 15 días no se lo vuelve a molestar.
function pwPares(pedidos, stock, ahora) {
  const t = ahora || Date.now();
  return (pedidos || []).filter(a => a.tipo === 'aviso' && a.estado === 'nuevo' && t - Date.parse(a.creado) < PW_DIAS * 864e5
      && !(a.avisadoEn && t - Date.parse(a.avisadoEn) < 15 * 864e5))
    .map(a => ({ aviso: a, equipos: (stock || []).filter(e => pwCoincide(a, e) && !(a.avisados || []).includes(e.id)) }))
    .filter(x => x.equipos.length);
}

// ══════════════ 📷 Las fotos de hoy ══════════════
// Los que están en la página sin fotos, del más caro al más barato. De varios
// iguales alcanza con uno (la página junta las unidades y usa esas fotos).
function _pwIgual(p) { return [p.marca, p.modelo, p.almacenamiento, p.estado, p.precio].map(x => String(x == null ? '' : x).toLowerCase().trim()).join('|'); }
function pwSinFotos(stock) {
  const hay = p => Array.isArray(p.fotos) && p.fotos.length > 0;
  const enVenta = (stock || []).filter(p => p && p.publicar === true && !p.vendido && !p.eliminado && !p.bloqueado);
  const con = new Set(enVenta.filter(hay).map(_pwIgual)), vistos = new Set();
  return enVenta.filter(p => !hay(p) && !con.has(_pwIgual(p))).sort((a, b) => (Number(b.precio) || 0) - (Number(a.precio) || 0))
    .filter(p => { const k = _pwIgual(p); if (vistos.has(k)) return false; vistos.add(k); return true; });
}
// La lista del día no cambia aunque se vayan sacando: si entrara otro por cada
// uno que se hace, no se terminaría nunca. guardado: { dia, ids }
function pwFotosHoy(stock, guardado, dia) {
  const faltan = pwSinFotos(stock), ids0 = guardado && guardado.dia === dia && Array.isArray(guardado.ids) ? guardado.ids : null;
  const ids = ids0 && ids0.length ? ids0 : faltan.slice(0, PW_FOTOS_DIA).map(p => p.id);
  const quedan = faltan.filter(p => ids.includes(p.id));
  return { dia, ids, quedan, hechas: ids.length - quedan.length, faltan: faltan.length };
}

// ══════════════ 👀 Qué miran ══════════════
// dias: los documentos de web_stats. nombres: { id: {nombre, precio, estado} }
function pwResumen(dias, nombres) {
  const v = {}, c = {}, b = {};
  let visitas = 0;
  (dias || []).forEach(d => {
    visitas += Number(d.visitas) || 0;
    Object.entries(d.v || {}).forEach(([k, n]) => { v[k] = (v[k] || 0) + (Number(n) || 0); });
    Object.entries(d.c || {}).forEach(([k, n]) => { c[k] = (c[k] || 0) + (Number(n) || 0); });
    Object.entries(d.b || {}).forEach(([k, x]) => { const o = b[k] || (b[k] = { n: 0, sin: 0 }); o.n += Number(x && x.n) || 0; o.sin += Number(x && x.sin) || 0; });
  });
  const ids = [...new Set([...Object.keys(v), ...Object.keys(c)])].filter(id => nombres[id]);
  const equipos = ids.map(id => ({ id, ...nombres[id], vistas: v[id] || 0, consultas: c[id] || 0 }))
    .sort((x, y) => (y.consultas * 5 + y.vistas) - (x.consultas * 5 + x.vistas));
  const bus = Object.entries(b).map(([t, x]) => ({ t, ...x }));
  return { visitas, equipos,
    noHay: bus.filter(x => x.sin > 0).sort((x, y) => y.sin - x.sin || y.n - x.n),
    buscados: bus.slice().sort((x, y) => y.n - x.n),
    // Se mira mucho y nadie escribe: el precio, o que no tiene fotos
    flojos: equipos.filter(e => e.estado === 'disponible' && e.vistas >= 15 && !e.consultas) };
}

// ── Los mensajes ──
const _pwPila = n => String(n || '').trim().split(/\s+/)[0] || '';
function pwMensajeAviso(a, eq, url) {
  const precio = eq.ocultarPrecio ? '' : (eq.moneda === 'usd' && Number(eq.precioUSD) > 0) ? 'U$S ' + Number(eq.precioUSD).toLocaleString('es-AR') : Number(eq.precio) > 0 ? '$' + Number(eq.precio).toLocaleString('es-AR') : '';
  const nom = pwNombre(eq);
  return `Hola ${_pwPila(a.nombre)}! Somos TechPoint 👋 Nos pediste que te avisemos: tenemos un ${nom} (${eq.estado === 'Nuevo' ? 'nuevo' : 'usado'})${precio ? ' a ' + precio : ''}.`
    + (eq.publicar && url ? `\n${url}?eq=${encodeURIComponent(eq.id)}` : '') + '\n¿Te lo separamos?';
}
function pwMensajeUsado(u, monto) {
  const eq = [u.modelo, u.capacidad].filter(Boolean).join(' ');
  return `Hola ${_pwPila(u.nombre)}! Somos TechPoint 👋 Vimos los datos de tu ${eq}. `
    + (monto > 0 ? `Te lo tomamos en $${monto.toLocaleString('es-AR')} como parte de pago${u.quiere ? ' de un ' + u.quiere : ''}. El valor se confirma al revisarlo en el local.` : 'Para pasarte un valor necesitamos verlo en el local.')
    + '\n¿Qué día te queda bien pasar?';
}
function pwNombre(p) {
  const m = (typeof marcaCanon === 'function') ? marcaCanon(p.marca) : (p.marca || '');
  const repite = m && String(p.modelo || '').toLowerCase().startsWith(m.toLowerCase());
  return [repite ? '' : m, p.modelo, p.almacenamiento].filter(Boolean).join(' ') || 'Equipo';
}
function _pwTel(t) {
  let n = String(t || '').replace(/\D/g, '');
  if (n.startsWith('549')) return n;
  if (n.startsWith('54') && n.length > 11) return '549' + n.slice(2);
  return '549' + n.replace(/^0/, '');
}

// ══════════════════════════════════════════════════════════════
//  Datos
// ══════════════════════════════════════════════════════════════
let PW_PEDIDOS = [], _pwListener = null, _pwTab = 'esperan';
const _pwStock = () => (typeof _stockEnLocal !== 'undefined' && Array.isArray(_stockEnLocal)) ? _stockEnLocal : [];
const _pwDia = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);

function pwIniciar() {
  if (_pwListener || typeof db === 'undefined' || !db) return;
  if (typeof tpPuede === 'function' && !tpPuede('stock')) return;
  let primero = true;
  _pwListener = db.collection('web_pedidos').where('estado', '==', 'nuevo').limit(200).onSnapshot(s => {
    if (typeof cupoSnap === 'function') cupoSnap('pedidos de la página', s, primero);
    primero = false;
    PW_PEDIDOS = s.docs.map(d => ({ id: d.id, ...d.data() }));
    if (typeof hoyRender === 'function') hoyRender();
    // No mientras está escribiendo un monto: se lo borraría
    if (_pwAbierto() && !_pwEscribiendo()) pwPintar();
  }, e => console.warn('[pagina] pedidos:', e && e.code));
  // Desde un link: index.html?web=esperan
  try { const t = new URLSearchParams(location.search).get('web'); if (t) setTimeout(() => pwAbrir(t), 800); } catch (e) {}
}
if (typeof window !== 'undefined') window._paginaCleanup = () => { try { if (_pwListener) _pwListener(); } catch (e) {} _pwListener = null; PW_PEDIDOS = []; };

function _pwFotos() {
  let g = null;
  try { g = JSON.parse(localStorage.getItem('pwFotosHoy') || 'null'); } catch (e) {}
  const r = pwFotosHoy(_pwStock(), g, _pwDia());
  if (r.ids.length && (!g || g.dia !== r.dia || !(g.ids || []).length)) try { localStorage.setItem('pwFotosHoy', JSON.stringify({ dia: r.dia, ids: r.ids })); } catch (e) {}
  return r;
}
// Lo que mira "Para hacer hoy" (hoy.js). null = esta cuenta no lo maneja
function pwParaHoy() {
  if (typeof tpPuede === 'function' && !tpPuede('stock')) return null;
  const pares = pwPares(PW_PEDIDOS, _pwStock()), f = _pwFotos();
  return { esperan: pares.map(x => ({ id: x.aviso.id, nombre: _pwPila(x.aviso.nombre), equipo: pwNombre(x.equipos[0]) })),
    usados: PW_PEDIDOS.filter(p => p.tipo === 'usado').length,
    fotos: { quedan: f.quedan.map(pwNombre), hechas: f.hechas, total: f.ids.length } };
}

// Recién cargado al stock (app.js, lote.js): ¿alguien lo esperaba?
function pwEquiposNuevos(lista) {
  const pares = pwPares(PW_PEDIDOS, lista);
  if (!pares.length) return 0;
  const n = pares.length;
  setTimeout(() => {
    _cpEstilos(); _pwEstilos();
    document.getElementById('pw-nuevo')?.remove();
    const d = document.createElement('div');
    d.id = 'pw-nuevo'; d.setAttribute('role', 'alert');
    d.innerHTML = `<b>🔔 ${n === 1 ? 'Un cliente esperaba' : n + ' clientes esperaban'} este equipo</b><span>${esc([...new Set(pares.map(x => pwNombre(x.equipos[0])))].join(', '))}</span>
      <div><button type="button" class="cp-btn" onclick="document.getElementById('pw-nuevo').remove();pwAbrir('esperan')">🟢 ${n === 1 ? 'Avisarle' : 'Avisarles'}</button>
      <button type="button" class="cp-btn sec" onclick="document.getElementById('pw-nuevo').remove()">Después</button></div>`;
    document.body.appendChild(d);
  }, 600);
  return n;
}

async function _pwGuardar(id, cambios, txt) {
  const p = PW_PEDIDOS.find(x => x.id === id);
  try {
    await db.collection('web_pedidos').doc(id).update({ ...cambios, ...(typeof tpFirma === 'function' ? { atendio: tpFirma().cargadoPor || null } : {}) });
    if (p) Object.assign(p, cambios);
    PW_PEDIDOS = PW_PEDIDOS.filter(x => x.estado === 'nuevo');
    if (txt) toast(txt, 'success');
  } catch (e) { console.error('[pagina] guardar:', e && e.code); toast('No se pudo guardar. Revisá la conexión', 'error'); }
  pwPintar();
  if (typeof hoyRender === 'function') hoyRender();
}
function pwAvisar(id, eqId) {
  const a = PW_PEDIDOS.find(x => x.id === id), eq = _pwStock().find(x => x.id === eqId);
  if (!a || !eq) { toast('Ese equipo ya no está', 'error'); return pwPintar(); }
  // Primero WhatsApp, en el toque: si se espera a Firestore, el navegador lo bloquea
  waAbrir('https://wa.me/' + _pwTel(a.tlf) + '?text=' + encodeURIComponent(pwMensajeAviso(a, eq, typeof CAT_URL !== 'undefined' ? CAT_URL : '')));
  return _pwGuardar(id, { avisadoEn: new Date().toISOString(), avisados: [...(a.avisados || []), eqId] });
}
function pwEscribir(id) {
  const a = PW_PEDIDOS.find(x => x.id === id); if (!a) return;
  waAbrir('https://wa.me/' + _pwTel(a.tlf) + '?text=' + encodeURIComponent(`Hola ${_pwPila(a.nombre)}! Somos TechPoint 👋 Te escribimos por el ${a.busca} que buscás. `));
}
function pwSacar(id) {
  if (!confirm('¿Sacarlo de la lista?\n\nUsalo cuando ya compró o no lo busca más.')) return;
  return _pwGuardar(id, { estado: 'cerrado', cerradoEn: new Date().toISOString() }, 'Listo, salió de la lista');
}
function pwResponder(id) {
  const u = PW_PEDIDOS.find(x => x.id === id) || _pwRespondidos.find(x => x.id === id); if (!u) return;
  const monto = parseInt(String((document.getElementById('pw-monto-' + id) || {}).value || '').replace(/\D/g, ''), 10) || 0;
  if (!monto && !confirm('No pusiste un monto. ¿Le mandás un mensaje para que lo traiga al local?')) return;
  waAbrir('https://wa.me/' + _pwTel(u.tlf) + '?text=' + encodeURIComponent(pwMensajeUsado(u, monto)));
  return _pwGuardar(id, { estado: 'respondido', respondidoEn: new Date().toISOString(), ofrecido: monto || null });
}

// Las fotos del cliente: se bajan recién al tocar
async function pwVerFotos(id, n) {
  const box = document.getElementById('pw-fotos-' + id); if (!box) return;
  box.textContent = 'Cargando fotos…';
  try {
    const ds = await Promise.all(Array.from({ length: Math.min(4, Number(n) || 0) }, (_, i) => db.collection('web_fotos').doc(`${id}_${i}`).get()));
    const ok = ds.filter(d => d.exists).map(d => d.data().data).filter(x => /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(String(x)));
    box.innerHTML = ok.length ? ok.map((u, i) => `<img src="${u}" alt="Foto ${i + 1} del usado" onclick="this.classList.toggle('grande')">`).join('') : 'Las fotos ya se borraron (se guardan 60 días).';
  } catch (e) { console.warn('[pagina] fotos:', e && e.code); box.textContent = 'No se pudieron traer las fotos.'; }
}

// ══════════════════════════════════════════════════════════════
//  Pantalla
// ══════════════════════════════════════════════════════════════
function _pwAbierto() { const m = document.getElementById('pw-modal'); return !!m && !m.classList.contains('hidden'); }
function _pwEscribiendo() { const a = document.activeElement; return !!(a && /^pw-monto-/.test(a.id || '')); }
function pwAbrir(tab) {
  if (typeof tpFrenar === 'function' && tpFrenar('stock', 'ver los pedidos de la página')) return;
  if (typeof closeSheet === 'function') closeSheet();
  _cpEstilos(); _pwEstilos();
  _pwTab = ['esperan', 'usados', 'miran', 'fotos'].includes(tab) ? tab : (pwPares(PW_PEDIDOS, _pwStock()).length || !PW_PEDIDOS.some(p => p.tipo === 'usado') ? 'esperan' : 'usados');
  let m = document.getElementById('pw-modal');
  if (!m) {
    m = document.createElement('div');
    m.id = 'pw-modal'; m.className = 'cp-fondo';
    m.setAttribute('role', 'dialog'); m.setAttribute('aria-label', 'Pedidos de la página');
    m.addEventListener('click', e => { if (e.target === m) pwCerrar(); });
    document.body.appendChild(m);
  }
  m.innerHTML = `<div class="cp-hoja"><div class="cp-cab"><div><b>🔔 Pedidos de la página</b><small>Lo que dejan los clientes en /equipos</small></div>
    <button type="button" class="cp-x" onclick="pwCerrar()" aria-label="Cerrar">✕</button></div>
    <div class="cp-tabs" id="pw-tabs"></div><div class="cp-lista" id="pw-lista"></div></div>`;
  m.classList.remove('hidden');
  pwPintar();
}
function pwCerrar() { document.getElementById('pw-modal')?.classList.add('hidden'); }
function pwVer(t) { _pwTab = t; pwPintar(); const l = document.getElementById('pw-lista'); if (l) l.scrollTop = 0; }

function pwPintar() {
  const tabs = document.getElementById('pw-tabs'), box = document.getElementById('pw-lista');
  if (!tabs || !box) return;
  const av = PW_PEDIDOS.filter(p => p.tipo === 'aviso'), us = PW_PEDIDOS.filter(p => p.tipo === 'usado'), f = _pwFotos();
  tabs.innerHTML = [['esperan', `🔔 Esperan (${av.length})`], ['usados', `🔁 Usados (${us.length})`], ['miran', '👀 Qué miran'], ['fotos', `📷 Fotos (${f.faltan})`]]
    .map(([k, t]) => `<button type="button" class="${_pwTab === k ? 'on' : ''}" onclick="pwVer('${k}')">${t}</button>`).join('');
  if (_pwTab === 'esperan') box.innerHTML = _pwHtmlEsperan(av);
  else if (_pwTab === 'usados') box.innerHTML = _pwHtmlUsados(us);
  else if (_pwTab === 'fotos') box.innerHTML = _pwHtmlFotos(f);
  else { box.innerHTML = '<p class="cp-vacio">Cargando…</p>'; _pwCargarMiran(); }
}
function _pwHace(iso) {
  const d = Math.floor((Date.now() - Date.parse(iso)) / 864e5);
  return !(d >= 0) ? '' : d === 0 ? 'hoy' : d === 1 ? 'ayer' : `hace ${d} días`;
}
const _pwPrecio = p => (typeof _cpPrecio === 'function') ? _cpPrecio(p).replace(/^(\$|U\$S) /, '$1\u00a0') : '';

function _pwHtmlEsperan(av) {
  if (!av.length) return '<p class="cp-vacio">Nadie está esperando un equipo.<br>Cuando un cliente toque “Avisame cuando entre” en la página, aparece acá.</p>';
  const pares = new Map(pwPares(av, _pwStock()).map(x => [x.aviso.id, x.equipos]));
  const orden = av.slice().sort((a, b) => (pares.has(b.id) - pares.has(a.id)) || String(b.creado).localeCompare(String(a.creado)));
  return orden.map(a => {
    const eqs = (pares.get(a.id) || []).slice(0, 3), viejo = Date.now() - Date.parse(a.creado) >= PW_DIAS * 864e5;
    return `<div class="pw-tarjeta${eqs.length ? ' pw-hay' : ''}">
      <div class="pw-cab"><b>${esc(a.busca)}</b><small>${_pwHace(a.creado)}</small></div>
      <p>${esc(a.nombre)}${a.condicion ? ' · lo quiere ' + a.condicion : ''}${a.maximo ? ' · hasta $' + Number(a.maximo).toLocaleString('es-AR') : ''}</p>
      ${a.avisadoEn ? `<p class="pw-gris">✓ Le escribieron ${_pwHace(a.avisadoEn)}</p>` : ''}${viejo ? '<p class="pw-gris">Lo pidió hace más de 3 meses: preguntale si todavía lo busca.</p>' : ''}
      ${eqs.map(e => `<button type="button" class="cp-btn" onclick="pwAvisar('${esc(a.id)}','${esc(e.id)}')">🟢 Hay uno: ${esc(pwNombre(e))} · ${esc(_pwPrecio(e))}</button>`).join('')}
      <div class="pw-acc"><button type="button" onclick="pwEscribir('${esc(a.id)}')">💬 Escribirle</button><button type="button" onclick="pwSacar('${esc(a.id)}')">Sacar de la lista</button></div>
    </div>`;
  }).join('');
}

let _pwRespondidos = [];
function _pwHtmlUsado(u) {
  const mal = (u.problemas || []).map(k => PW_PROBLEMAS[k]).filter(Boolean);
  const bat = Number(u.bateria) || 0;
  const canje = 'canje.html?usado=' + encodeURIComponent(u.modelo) + (bat ? '&bateria=' + bat : '');
  return `<div class="pw-tarjeta">
    <div class="pw-cab"><b>${esc([u.modelo, u.capacidad].filter(Boolean).join(' '))}</b><small>${_pwHace(u.creado)}</small></div>
    <p>${esc(u.nombre)} · ${esc(PW_ESTADOS[u.estetica] || '')}${bat ? ' · 🔋 ' + bat + '%' : ''}</p>
    ${mal.length ? `<p class="cp-falta">⚠️ ${esc(mal.join(' · '))}</p>` : '<p class="pw-gris">Dice que anda todo bien</p>'}
    ${u.quiere ? `<p>🎯 Se quiere llevar: <b>${esc(u.quiere)}</b></p>` : ''}${u.comentario ? `<p>“${esc(u.comentario)}”</p>` : ''}
    ${u.fotos ? `<div class="pw-fotos" id="pw-fotos-${esc(u.id)}"><button type="button" class="pw-link" onclick="pwVerFotos('${esc(u.id)}',${Number(u.fotos) || 0})">📷 Ver ${u.fotos === 1 ? 'la foto' : 'las ' + Number(u.fotos) + ' fotos'}</button></div>` : '<p class="pw-gris">No mandó fotos</p>'}
    ${u.estado === 'respondido' ? `<p class="pw-gris">✓ Le contestaron ${_pwHace(u.respondidoEn)}${u.ofrecido ? ': $' + Number(u.ofrecido).toLocaleString('es-AR') : ''}</p>` : ''}
    <label class="pw-monto" for="pw-monto-${esc(u.id)}">Se lo tomamos en $<input id="pw-monto-${esc(u.id)}" type="text" inputmode="numeric" autocomplete="off" placeholder="Ej: 250000"></label>
    <button type="button" class="cp-btn" onclick="pwResponder('${esc(u.id)}')">🟢 Responderle por WhatsApp</button>
    <div class="pw-acc"><button type="button" onclick="location.href='${esc(canje)}'">🔄 Calcular en Plan canje</button>${u.estado === 'nuevo' ? `<button type="button" onclick="pwSacar('${esc(u.id)}')">Descartar</button>` : ''}</div>
  </div>`;
}
function _pwHtmlUsados(us) {
  return (us.length ? us.slice().sort((a, b) => String(a.creado).localeCompare(String(b.creado))).map(_pwHtmlUsado).join('')
    : '<p class="cp-vacio">No hay usados para cotizar.<br>Cuando un cliente complete “Cotizar mi usado” en la página, aparece acá.</p>')
    + `<div id="pw-respondidos"><button type="button" class="cp-btn sec" onclick="pwVerRespondidos()">Ver los ya contestados</button></div>`;
}
async function pwVerRespondidos() {
  const box = document.getElementById('pw-respondidos'); if (!box) return;
  box.textContent = 'Cargando…';
  try {
    const s = await db.collection('web_pedidos').where('estado', '==', 'respondido').limit(50).get();
    _pwRespondidos = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => String(b.respondidoEn).localeCompare(String(a.respondidoEn))).slice(0, 20);
    box.innerHTML = _pwRespondidos.length ? '<h3 class="pw-h3">Ya contestados</h3>' + _pwRespondidos.map(_pwHtmlUsado).join('') : '<p class="cp-vacio">Todavía no se contestó ninguno.</p>';
  } catch (e) { console.warn('[pagina] respondidos:', e && e.code); box.textContent = 'No se pudieron traer.'; }
}

function _pwHtmlFotos(f) {
  if (!f.faltan) return '<p class="cp-vacio">✅ Todos los equipos de la página tienen fotos.</p>';
  const fila = p => `<div class="cp-fila"><span class="cp-sinfoto">📱</span><span class="cp-txt" style="flex:1"><b>${esc(pwNombre(p))}</b><small>${esc(_pwPrecio(p))}${p.ubicacion ? ' · 📍 ' + esc(p.ubicacion) : ''}</small></span>
    <button type="button" class="pw-foto" onclick="pwSacarFotos('${esc(p.id)}')">📷 Sacar</button></div>`;
  const resto = pwSinFotos(_pwStock()).filter(p => !f.ids.includes(p.id));
  return `<h3 class="pw-h3">Para hoy: ${f.hechas} de ${f.ids.length}</h3>
    ${f.quedan.length ? f.quedan.map(fila).join('') : '<p class="pw-gris">✅ Las de hoy ya están. Si querés, seguí con las que faltan.</p>'}
    ${resto.length ? `<h3 class="pw-h3">Las demás: ${resto.length}</h3>${resto.map(fila).join('')}` : ''}`;
}
// En el celu, derecho a la cámara. En la compu, el equipo con su QR para el celu.
function pwSacarFotos(id) {
  const celu = typeof _waEsCompu === 'function' ? !_waEsCompu() : false;
  if (celu) { location.href = 'fotos-celu.html?id=' + encodeURIComponent(id); return; }
  pwCerrar();
  if (typeof openForm === 'function') openForm(id);
}

// ── 👀 Qué miran ──
let _pwMiran = null, _pwDias = 30;
async function _pwCargarMiran() {
  try {
    if (!_pwMiran || Date.now() - _pwMiran.t > 30 * 60e3) {
      const desde = new Date(Date.now() - 3 * 3600e3 - 30 * 864e5).toISOString().slice(0, 10);
      // Los nombres salen de la lista pública (está en la caché de Vercel): ahí
      // están también los vendidos del último mes, sin leerlos de Firestore
      const [s, pub] = await Promise.all([db.collection('web_stats').where('dia', '>=', desde).get(),
        fetch('/api/equipos').then(r => r.json()).then(j => j.equipos || []).catch(() => [])]);
      _pwMiran = { t: Date.now(), dias: s.docs.map(d => d.data()), pub };
    }
  } catch (e) {
    console.warn('[pagina] stats:', e && e.code);
    if (_pwTab === 'miran') document.getElementById('pw-lista').innerHTML = '<p class="cp-vacio">No se pudo cargar. Probá de nuevo en un rato.</p>';
    return;
  }
  if (_pwTab === 'miran' && _pwAbierto()) document.getElementById('pw-lista').innerHTML = _pwHtmlMiran();
}
function pwMiranDias(n) { _pwDias = n; pwPintar(); }
function _pwHtmlMiran() {
  const desde = new Date(Date.now() - 3 * 3600e3 - (_pwDias - 1) * 864e5).toISOString().slice(0, 10), nombres = {};
  _pwMiran.pub.forEach(e => { const x = { nombre: pwNombre({ marca: e.marca, modelo: e.modelo, almacenamiento: e.capacidad }), precio: e.precio, moneda: e.moneda, estado: e.estado, fotos: (e.fotos || []).length };
    [e.id, ...(e.ids || [])].forEach(id => { nombres[id] = x; }); });
  _pwStock().forEach(p => { if (!nombres[p.id]) nombres[p.id] = { nombre: pwNombre(p), precio: p.precio, estado: p.reservado ? 'reservado' : 'disponible', fotos: (p.fotos || []).length }; });
  const r = pwResumen(_pwMiran.dias.filter(d => d.dia >= desde), nombres);
  const est = { sinstock: ' · vendido', reservado: ' · reservado' };
  const cab = `<div class="cp-tabs">${[[7, '7 días'], [30, '30 días']].map(([n, t]) => `<button type="button" class="${_pwDias === n ? 'on' : ''}" onclick="pwMiranDias(${n})">${t}</button>`).join('')}</div>`;
  if (!r.visitas && !r.equipos.length) return cab + '<p class="cp-vacio">Todavía no hay datos.<br>Se empieza a contar desde hoy, con cada cliente que entra a la página.</p>';
  const eq = e => `<div class="pw-fila"><span><b>${esc(e.nombre)}</b><small>${e.precio ? (e.moneda === 'usd' ? 'U$S ' : '$ ') + Number(e.precio).toLocaleString('es-AR') : ''}${est[e.estado] || ''}</small></span><span class="pw-num">👀 ${e.vistas}${e.consultas ? ` · 💬 ${e.consultas}` : ''}</span></div>`;
  const bu = (x, n) => `<div class="pw-fila"><span><b>${esc(x.t)}</b></span><span class="pw-num">${n} ${n === 1 ? 'vez' : 'veces'}</span></div>`;
  const sec = (t, sub, h) => h ? `<h3 class="pw-h3">${t}</h3><p class="pw-gris">${sub}</p>${h}` : '';
  return cab + `<p class="pw-gris">${r.visitas} ${r.visitas === 1 ? 'visita' : 'visitas'} de clientes. Los aparatos del local no cuentan.</p>`
    + sec('🛒 Buscan y no hay', 'Lo que convendría conseguir.', r.noHay.slice(0, 10).map(x => bu(x, x.sin)).join(''))
    + sec('🏷️ Lo miran y nadie pregunta', 'Revisá el precio o sacale fotos.', r.flojos.slice(0, 8).map(eq).join(''))
    + sec('👀 Los más vistos', '👀 se detuvieron a mirarlo · 💬 tocaron para preguntar o comprar.', r.equipos.slice(0, 15).map(eq).join(''))
    + sec('🔎 Lo que más buscan', 'Lo que escriben en el buscador de la página.', r.buscados.slice(0, 10).map(x => bu(x, x.n)).join(''));
}

function _pwEstilos() {
  if (document.getElementById('pw-css')) return;
  const s = document.createElement('style');
  s.id = 'pw-css';
  s.textContent = `
  #pw-modal .cp-lista { padding-bottom: 10px; grid-template-columns: minmax(0, 1fr); grid-auto-rows: max-content; }
  #pw-lista .cp-tabs { overflow: visible; }
  #pw-tabs { flex-wrap: wrap; overflow: visible; }   /* las cuatro a la vista: cortada, la de Fotos no se veía */
  .pw-tarjeta { border: 1px solid var(--border, rgba(128,128,128,.25)); border-radius: 14px; padding: 12px; display: grid; grid-template-columns: minmax(0, 1fr); gap: 7px; font-size: 14.5px; }
  .pw-tarjeta.pw-hay { border: 2px solid var(--grn, #10b981); }
  .pw-tarjeta p { margin: 0; overflow-wrap: anywhere; } .pw-cab { display: flex; gap: 10px; justify-content: space-between; align-items: baseline; }
  .pw-cab b { font-size: 16.5px; overflow-wrap: anywhere; } .pw-cab small { flex: none; }
  .pw-gris, .pw-cab small { color: var(--t2, #666); font-size: 13.5px; } p.pw-gris { margin: 0; }
  .pw-tarjeta .cp-falta { color: var(--warn, #b45309); font-weight: 600; }
  .pw-tarjeta .cp-btn { flex: none; width: 100%; text-align: left; } 
  .pw-acc { display: flex; gap: 8px; flex-wrap: wrap; }
  .pw-acc button, .pw-foto { min-height: 40px; border: 1px solid var(--border, rgba(128,128,128,.35)); background: none; color: inherit; border-radius: 10px; padding: 8px 12px; font: inherit; font-size: 13.5px; font-weight: 600; cursor: pointer; flex: none; }
  .pw-link { border: 0; background: none; color: inherit; text-decoration: underline; font: inherit; font-weight: 600; padding: 6px 0; cursor: pointer; }
  .pw-monto { display: flex; align-items: center; gap: 8px; font-weight: 600; }
  .pw-monto input { flex: 1; min-width: 0; padding: 10px 12px; border-radius: 10px; border: 1px solid var(--border, rgba(128,128,128,.45)); background: transparent; color: inherit; font: inherit; font-size: 17px; }
  .pw-fotos { display: flex; gap: 6px; flex-wrap: wrap; } .pw-fotos img { width: 84px; height: 84px; object-fit: cover; border-radius: 10px; cursor: zoom-in; }
  .pw-fotos img.grande { width: 100%; height: auto; cursor: zoom-out; }
  .pw-h3 { margin: 12px 0 0; font-size: 16px; }
  .pw-fila { display: flex; justify-content: space-between; gap: 10px; align-items: center; padding: 8px 0; border-bottom: 1px solid var(--border, rgba(128,128,128,.2)); font-size: 14.5px; }
  .pw-fila small { display: block; color: var(--t2, #666); font-size: 13px; } .pw-num { flex: none; font-variant-numeric: tabular-nums; }
  #pw-nuevo { position: fixed; z-index: 2100; left: 50%; bottom: max(18px, env(safe-area-inset-bottom)); transform: translateX(-50%); width: min(420px, calc(100% - 24px)); background: var(--card, #fff); color: var(--text, #111);
    border: 2px solid var(--grn, #10b981); border-radius: 16px; padding: 14px; box-shadow: 0 14px 40px rgba(0,0,0,.35); display: grid; gap: 6px; }
  #pw-nuevo > div { display: flex; gap: 8px; margin-top: 4px; } #pw-nuevo .cp-btn { flex: 1; }`;
  document.head.appendChild(s);
}
if (typeof module !== 'undefined') module.exports = { pwModelo, pwCoincide, pwPares, pwFotosHoy, pwSinFotos, pwResumen };
