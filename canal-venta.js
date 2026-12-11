// ══════════════════════════════════════════════════════════════
//  🧑‍💼 QUIÉN VENDIÓ y 🌐 DÓNDE (local / online) — y 💸 COMISIONES
// ══════════════════════════════════════════════════════════════
// Alan (27/11): "contraté una chica, va a tener sus ventas online, que van a
// tener una comisión; que use el stock que tenemos pero que se marque
// diferente si es venta online o en el local (esa no tiene comisión)". Y
// después: "estaría bueno que también se registre los que venden acá en el
// local, hacer todo uno solo. Detectá qué usuario es el de la compu
// principal y ahí, en cada venta, que se puedan seleccionar los nombres".
//
// En cada venta (el cobro de la caja, la venta de equipo de la caja y
// "Vender" desde el Stock) aparece:
//   ¿Quién vendió?   [Alan] [Nacho] [Sofi] [Otra persona…]
//   ¿Dónde?          [🏪 En el local] [🌐 Online]
// · En la cuenta COMPARTIDA (la de la compu principal) hay que tocar un
//   nombre: sin eso no se guarda. Esa cuenta se marca una vez desde el
//   informe ("esta cuenta es la compartida"); la compu en "modo mostrador"
//   también cuenta como compartida.
// · En una cuenta personal ya aparece elegido el nombre de esa persona.
// · Se guarda en la venta: vendidoPor, canal y, si fue online, vendedorOnline.
//   El stock es el mismo de siempre.
//
// La comisión NO se guarda en la venta: la calcula el informe (solo el dueño)
// con el % de config/comisiones, sobre las ventas online. Así nadie puede
// tocarse la comisión (config solo lo lee y escribe el dueño) y si el % cambia
// no hay que corregir ventas. Los nombres y las cuentas compartidas viven en
// ajustes_venta/vendedoras, que leen todas las cuentas.
'use strict';

function _cvnEsc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function _cvUsuario() {
  try { return (typeof tpUsuario === 'function') ? tpUsuario() : null; } catch (e) { return null; }
}
function _cvUid() {
  try { const u = (typeof currentUser === 'function') ? currentUser() : null; return (u && u.uid) || ''; } catch (e) { return ''; }
}
function _cvYo() { const u = _cvUsuario(); return (u && u.nombre) || ''; }

function _cvEstilos() {
  if (typeof document === 'undefined' || document.getElementById('cv-css')) return;
  const s = document.createElement('style');
  s.id = 'cv-css';
  s.textContent = `
  .cv-bloque{display:flex;flex-direction:column;gap:6px}
  .cv-opciones{display:flex;gap:6px}
  .cv-op{flex:1;border:1px solid var(--border);background:var(--bg);color:var(--text);border-radius:10px;padding:10px 8px;font:inherit;font-weight:700;cursor:pointer}
  .cv-op.on{border-color:var(--accent);background:var(--accent);color:#fff}
  .cv-chips{display:flex;flex-wrap:wrap;gap:6px}
  .cv-chip{border:1px solid var(--border);background:var(--bg);color:var(--text);border-radius:999px;padding:8px 14px;font:inherit;font-weight:600;cursor:pointer}
  .cv-chip.on{border-color:var(--accent);background:var(--accent);color:#fff}
  .cv-bloque input.hidden{display:none}
  .cv-aviso{font-size:12px;color:var(--text2)}
  `;
  document.head.appendChild(s);
}

// ── Los nombres y las cuentas compartidas ─────────────────────
const _CV_LS = 'cvAjustesVenta';
let _cvAj = null;     // { nombres: [], compartidas: [uid] }
function cvAjustes() {
  if (_cvAj) return _cvAj;
  try { const a = JSON.parse(localStorage.getItem(_CV_LS) || 'null'); if (a && Array.isArray(a.nombres)) return a; } catch (e) {}
  return { nombres: [], compartidas: [] };
}
// ── El orden de la lista (Alan, 09/12: "cuando se pone quién vendió, se está
// complicando mantener el orden") ──
// Los nombres se suman solos al escribir "Otra persona…", así que la lista
// juntaba "nacho", "Nacho " y "NACHO" como tres personas, en el orden en que
// fueron apareciendo. Ahora:
//  · un nombre es el mismo sin importar mayúsculas, tildes ni espacios
//    (_cvClave): "sofia" y "Sofía" son una sola pastillita;
//  · se guarda prolijo: "nacho garcia" → "Nacho Garcia" (cvNombreLindo);
//  · las pastillitas van por orden alfabético, siempre en el mismo lugar;
//  · si escriben a mano un nombre que ya está, se usa el de la lista: la
//    venta queda a nombre de esa persona y no aparece otra pastillita;
//  · en el informe, las ventas viejas con el nombre escrito distinto se
//    suman a la misma persona.
function _cvClaveCruda(n) {
  return String(n == null ? '' : n).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/\s+/g, ' ').trim();
}
// APODOS: la misma persona con dos nombres (Alan, 11/12: "Dani y Daniela son
// la misma persona"). Salían dos pastillitas y en el informe sus ventas se
// partían en dos. Con esto "Dani" ES "Daniela" en todos lados: la pastillita
// es una sola, si escriben "Dani" la venta queda a nombre de Daniela, y las
// ventas viejas anotadas como "Dani" se suman a ella. Se agregan acá:
// apodo (en minúscula, sin tildes) → el nombre que se muestra.
const CV_APODOS = { 'dani': 'Daniela' };
function _cvClave(n) {
  const k = _cvClaveCruda(n);
  return CV_APODOS[k] ? _cvClaveCruda(CV_APODOS[k]) : k;
}
// El nombre "oficial" de un apodo; si no es apodo, el mismo escrito prolijo
function _cvNombreReal(n) { return CV_APODOS[_cvClaveCruda(n)] || cvNombreLindo(n); }
function cvNombreLindo(n) {
  return String(n == null ? '' : n).trim().replace(/\s+/g, ' ').slice(0, 30).split(' ')
    .map(w => (w === w.toLowerCase() || w === w.toUpperCase()) ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : w)
    .join(' ');
}
function cvVendedoras() {
  const vistos = new Set();
  return (cvAjustes().nombres || []).map(_cvNombreReal).filter(n => {
    const k = _cvClave(n); if (!k || vistos.has(k)) return false; vistos.add(k); return true;
  }).sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
}
// El nombre como está en la lista (si está); si no, escrito prolijo
function cvNombreDeLista(n) {
  const k = _cvClave(n);
  if (!k) return '';
  return cvVendedoras().find(x => _cvClave(x) === k) || _cvNombreReal(n);
}
// Una lectura por apertura de la pantalla (y queda guardada en el aparato)
async function cvCargarVendedoras() {
  if (_cvAj || typeof db === 'undefined' || !db) return cvAjustes();
  try {
    const d = await db.collection('ajustes_venta').doc('vendedoras').get();
    const x = d.exists ? d.data() : {};
    _cvAj = { nombres: (Array.isArray(x.nombres) ? x.nombres : []).filter(Boolean),
              compartidas: (Array.isArray(x.compartidas) ? x.compartidas : []).filter(Boolean) };
    try { localStorage.setItem(_CV_LS, JSON.stringify(_cvAj)); } catch (e) {}
  } catch (e) { /* sin señal: lo último que se supo */ }
  return cvAjustes();
}
function cvNombresDeTexto(t) {
  const vistos = new Set();
  return String(t || '').split(/[,\n]+/).map(_cvNombreReal).filter(x => {
    const k = _cvClave(x); if (!k || vistos.has(k)) return false; vistos.add(k); return true;
  }).slice(0, 20);
}

// ¿La está usando una cuenta de todos? (la de la compu principal, o la compu
// en modo mostrador). Ahí el usuario de la app no dice quién vendió.
function cvCuentaCompartida() {
  if (typeof tpMostrador === 'function' && tpMostrador()) return true;
  const uid = _cvUid();
  return !!uid && (cvAjustes().compartidas || []).includes(uid);
}

// El nombre que va solo: en una cuenta personal, el de esa persona
function _cvNombreSolo() {
  if (cvCuentaCompartida()) return '';
  const yo = _cvYo();
  const enLista = cvVendedoras().find(n => _cvClave(n) === _cvClave(yo));
  return enLista || yo;
}

// ── El bloque en el formulario ────────────────────────────────
// `p`: prefijo de los ids; `antesDe`: el elemento delante del que va.
function cvMontar(p, antesDe) {
  if (typeof document === 'undefined') return null;
  _cvEstilos();
  let b = document.getElementById(p + '-canal');
  if (!b) {
    const ref = typeof antesDe === 'string' ? document.getElementById(antesDe) : antesDe;
    if (!ref || !ref.parentNode) return null;
    b = document.createElement('div');
    b.id = p + '-canal';
    b.className = 'fg cv-bloque';
    b.innerHTML = `<label class="fl">¿Quién vendió?</label>
      <div class="cv-chips" id="${p}-cv-chips"></div>
      <input id="${p}-cv-nombre" class="fi hidden" type="text" maxlength="40" autocomplete="off" placeholder="Nombre de quien vendió">
      <label class="fl" style="margin-top:4px">¿Dónde se vendió?</label>
      <div class="cv-opciones">
        <button type="button" class="cv-op on" data-cv="local" onclick="cvElegir('${p}','local')">🏪 En el local</button>
        <button type="button" class="cv-op" data-cv="online" onclick="cvElegir('${p}','online')">🌐 Online</button>
      </div>`;
    ref.parentNode.insertBefore(b, ref);
  }
  // Cada venta arranca de cero: en el local y con el nombre que va solo
  const inp = document.getElementById(p + '-cv-nombre');
  if (inp) { inp.value = _cvNombreSolo(); inp.dataset.otro = ''; }
  cvElegir(p, 'local');
  _cvPintarChips(p);            // con los nombres que ya conoce este aparato…
  cvCargarVendedoras().then(() => {   // …y otra vez cuando llegan los de la base
    const i2 = document.getElementById(p + '-cv-nombre');
    if (i2 && !i2.value && !i2.dataset.otro) i2.value = _cvNombreSolo();
    _cvPintarChips(p);
  });
  return b;
}

function _cvPintarChips(p) {
  const box = typeof document !== 'undefined' && document.getElementById(p + '-cv-chips');
  if (!box) return;
  const lista = cvVendedoras();
  const inp = document.getElementById(p + '-cv-nombre');
  const actual = inp ? inp.value : '';
  const esOtro = !!actual && !lista.some(n => _cvClave(n) === _cvClave(actual));
  const escribiendo = !!inp && inp.dataset.otro === '1';
  // Antes, con la cuenta personal y la lista vacía, salía "Escribir el
  // nombre…" pintado como elegido y abajo la casilla con el nombre: parecía
  // que faltaba algo. Ahora su nombre va como pastillita elegida.
  const propio = esOtro && !escribiendo ? actual : '';
  box.innerHTML = lista.map(n => `<button type="button" class="cv-chip${_cvClave(actual) === _cvClave(n) ? ' on' : ''}" onclick="cvQuien('${p}', this.textContent)">${_cvnEsc(n)}</button>`).join('')
    + (propio ? `<button type="button" class="cv-chip on" onclick="cvQuien('${p}', this.textContent)">${_cvnEsc(propio)}</button>` : '')
    + `<button type="button" class="cv-chip${escribiendo ? ' on' : ''}" onclick="cvQuien('${p}', '')">${lista.length || propio ? 'Otra persona…' : 'Escribir el nombre…'}</button>`;
  if (inp) inp.classList.toggle('hidden', !escribiendo);
}

// Tocar un nombre ('' = escribir otro)
function cvQuien(p, nombre) {
  const inp = typeof document !== 'undefined' && document.getElementById(p + '-cv-nombre');
  if (!inp) return;
  inp.value = nombre || '';
  inp.dataset.otro = nombre ? '' : '1';
  _cvPintarChips(p);
  if (!nombre) { inp.classList.remove('hidden'); try { inp.focus(); } catch (e) {} }
}

function cvElegir(p, canal) {
  const b = typeof document !== 'undefined' && document.getElementById(p + '-canal');
  if (!b) return;
  b.dataset.canal = canal === 'online' ? 'online' : 'local';
  b.querySelectorAll('.cv-op').forEach(o => o.classList.toggle('on', o.dataset.cv === b.dataset.canal));
}

function cvMostrar(p, si) {
  const b = typeof document !== 'undefined' && document.getElementById(p + '-canal');
  if (b) b.style.display = si ? '' : 'none';
}

// { canal, vendidoPor } de lo que quedó elegido
function cvLeer(p) {
  const b = typeof document !== 'undefined' && document.getElementById(p + '-canal');
  if (!b || b.style.display === 'none') return { canal: 'local', vendidoPor: '', visible: false };
  const n = document.getElementById(p + '-cv-nombre');
  return { canal: b.dataset.canal === 'online' ? 'online' : 'local',
           vendidoPor: cvNombreDeLista((n && n.value) || '').slice(0, 40), visible: true };
}

// Antes de guardar: sin decir quién vendió no se guarda (en la cuenta
// compartida no hay otra forma de saberlo; en una personal ya viene puesto)
function cvFalta(p) {
  const c = cvLeer(p);
  if (!c.visible || c.vendidoPor) return false;
  if (typeof toast === 'function') toast('🧑‍💼 Tocá el nombre de quién hizo la venta', 'error');
  const b = document.getElementById(p + '-canal');
  try { b && b.scrollIntoView && b.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {}
  return true;
}

// Un nombre nuevo queda guardado como pastillita para las próximas ventas.
// Alan (02/12): "fijate que queden guardados los que vamos poniendo y queden
// en forma de pastillitas". Antes el que se escribía con "Otra persona…"
// quedaba solo en esa venta: la lista de botones la armaba únicamente el
// dueño desde el informe, así que había que volver a escribirlo cada vez.
// Se suma con arrayUnion (dos cajas a la vez no se pisan). Si quedó un nombre
// mal escrito, se corrige desde 💸 Comisiones → ⚙️ Vendedores.
const CV_MAX_NOMBRES = 20;
function cvRecordarNombre(nombre) {
  const n = _cvNombreReal(nombre);
  if (!n) return false;
  const aj = cvAjustes();
  const lista = aj.nombres || [];
  if (lista.some(x => _cvClave(x) === _cvClave(n)) || cvVendedoras().length >= CV_MAX_NOMBRES) return false;
  _cvAj = Object.assign({}, aj, { nombres: lista.concat(n) });
  try { localStorage.setItem(_CV_LS, JSON.stringify(_cvAj)); } catch (e) {}
  try {
    if (typeof db !== 'undefined' && db && typeof firebase !== 'undefined') {
      db.collection('ajustes_venta').doc('vendedoras')
        .set({ nombres: firebase.firestore.FieldValue.arrayUnion(n) }, { merge: true })
        .catch(e => console.warn('[canal-venta] no se guardó el nombre:', e));
    }
  } catch (e) { /* nunca frena la venta */ }
  return true;
}

// Lo anota en la venta. Las de antes no tienen estos campos: cuentan como
// ventas en el local sin vendedor anotado.
function cvAplicar(data, p) {
  const c = cvLeer(p);
  if (!c.visible) return data;
  data.canal = c.canal;
  if (c.vendidoPor) { data.vendidoPor = c.vendidoPor; cvRecordarNombre(c.vendidoPor); }
  if (c.canal === 'online') data.vendedorOnline = c.vendidoPor || 'Sin nombre';
  return data;
}

// ── 💸 Informe: ventas por persona y comisiones (dueño) ───────
const CV_DEF = { pct: 5, base: 'venta' };     // se cambian en el mismo informe
let _cvCfg = Object.assign({}, CV_DEF);
let _cvMovs = [];
const _cvMesesLeidos = {};   // mes → movimientos (mientras la pantalla esté abierta)

function cvCfgNormal(c) {
  const x = Object.assign({}, CV_DEF);
  if (c && Number(c.pct) >= 0 && Number(c.pct) <= 100) x.pct = Number(c.pct);
  if (c && (c.base === 'venta' || c.base === 'ganancia')) x.base = c.base;
  return x;
}

// Sobre qué se calcula: lo que se cobró, o la ganancia (si tiene costo)
function cvBase(m, cfg) {
  if (cfg.base === 'ganancia') return typeof m.gananciaARS === 'number' ? Math.max(0, m.gananciaARS) : null;
  return Math.max(0, Number(m.monto) || 0);
}

// De qué fue la venta. Una venta mezclada (celu + funda) va al rubro más
// grande: equipo > reparación > accesorio.
const CV_RUBROS = [
  ['equipos', '📱 Equipos'], ['repar', '🔧 Reparaciones'], ['acces', '🎧 Accesorios'], ['otros', '💵 Otros'],
];
function cvRubro(m) {
  const items = Array.isArray(m.items) ? m.items : [];
  if (m.stockId || m.categoria === 'Venta equipo' || m.senaTipo === 'venta' || items.some(i => i && i.source === 'equipo')) return 'equipos';
  if (m.repairId || m.categoria === 'Reparación' || m.categoria === 'Seña' || items.some(i => i && i.source === 'repair')) return 'repar';
  if (items.length) return 'acces';
  return 'otros';
}

// Movimientos → por persona: en el local, online y la comisión (de las online).
// Alan (04/12): "llevar un historial de ventas de quién vende cada cosa,
// cuánto vende, cuánto genera". Antes el informe mostraba solo cantidad y
// plata cobrada; ahora también la ganancia que dejó cada uno (la que ya se
// guarda en cada venta, gananciaARS) y de qué fueron las ventas.
// La seña no tiene ganancia propia (la ganancia entra con el cobro final),
// así que no cuenta como "sin costo".
function cvResumen(movs, mes, cfg) {
  const c = cvCfgNormal(cfg);
  const porQuien = {};
  (movs || []).forEach(m => {
    if (!m || m.tipo !== 'ingreso') return;
    if (mes && String(m.fecha || '').slice(0, 7) !== mes) return;
    const online = m.canal === 'online';
    const escrito = String(m.vendidoPor || (online ? m.vendedorOnline : '') || '').trim();
    if (!escrito) return;                      // ventas sin vendedor anotado (las de antes)
    // "nacho" y "Nacho " son la misma persona, con el nombre de la lista
    const k = _cvClave(escrito), nombre = cvNombreDeLista(escrito);
    const r = porQuien[k] = porQuien[k] || { nombre, local: { n: 0, total: 0 }, online: { n: 0, total: 0 }, comision: 0, sinCosto: 0,
      n: 0, total: 0, ganancia: 0, sinGanancia: 0, rubros: {}, lista: [] };
    const monto = Number(m.monto) || 0;
    if (online) {
      r.online.n++; r.online.total += monto;
      const base = cvBase(m, c);
      if (base === null) r.sinCosto++; else r.comision += Math.round(base * c.pct / 100);
    } else { r.local.n++; r.local.total += monto; }
    r.n++; r.total += monto;
    if (typeof m.gananciaARS === 'number') r.ganancia += m.gananciaARS;
    if (!m.esSena && (typeof m.gananciaARS !== 'number' || m.sinCosto)) r.sinGanancia++;
    const rb = cvRubro(m), x = r.rubros[rb] = r.rubros[rb] || { n: 0, total: 0 };
    x.n++; x.total += monto;
    r.lista.push(m);
  });
  return Object.values(porQuien).sort((a, b) => b.total - a.total);
}

// El mes entero (con y sin vendedor), para los números de arriba
function cvTotalesMes(movs, mes) {
  const t = { n: 0, total: 0, ganancia: 0, sinNombre: { n: 0, total: 0 } };
  (movs || []).forEach(m => {
    if (!m || m.tipo !== 'ingreso') return;
    if (mes && String(m.fecha || '').slice(0, 7) !== mes) return;
    const monto = Number(m.monto) || 0;
    t.n++; t.total += monto;
    if (typeof m.gananciaARS === 'number') t.ganancia += m.gananciaARS;
    if (!String(m.vendidoPor || (m.canal === 'online' ? m.vendedorOnline : '') || '').trim()) { t.sinNombre.n++; t.sinNombre.total += monto; }
  });
  return t;
}

// ◀ ▶ entre meses
function cvMesCorrido(mes, d) {
  const [y, m] = String(mes).split('-').map(Number);
  const f = new Date(Date.UTC(y, m - 1 + d, 1));
  return f.toISOString().slice(0, 7);
}
function cvMoverMes(d) {
  const inp = document.getElementById('cv-mes');
  if (!inp || !inp.value) return;
  inp.value = cvMesCorrido(inp.value, d);
  cvLeerMes();
}

// ⬇️ Las ventas del mes en una planilla (se abre con Excel)
function cvCsv(movs, mes) {
  const q = v => { const t = String(v == null ? '' : v); return /[";\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
  const nom = Object.fromEntries(CV_RUBROS);
  const filas = [['Fecha', 'Vendió', 'Dónde', 'Rubro', 'Descripción', 'Cobrado', 'Ganancia']];
  (movs || []).filter(m => m && m.tipo === 'ingreso' && (!mes || String(m.fecha || '').slice(0, 7) === mes))
    .sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)))
    .forEach(m => filas.push([m.fecha || '', String(m.vendidoPor || m.vendedorOnline || '').trim() || 'Sin anotar',
      m.canal === 'online' ? 'Online' : 'Local', (nom[cvRubro(m)] || '').replace(/^\S+\s/, ''), m.descripcion || m.categoria || '',
      Math.round(Number(m.monto) || 0), typeof m.gananciaARS === 'number' ? Math.round(m.gananciaARS) : '']));
  // ; y BOM: así el Excel en castellano lo abre en columnas y con las tildes bien
  return '﻿' + filas.map(f => f.map(q).join(';')).join('\r\n');
}
function cvDescargar() {
  const mes = document.getElementById('cv-mes')?.value || '';
  const blob = new Blob([cvCsv(_cvMovs, mes)], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `ventas-por-vendedor-${mes}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function _cvMesRango(mes) {
  const [y, m] = mes.split('-').map(Number);
  const fin = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return [`${mes}-01`, `${mes}-${String(fin).padStart(2, '0')}`];
}

async function cvAbrirComisiones() {
  if (typeof closeSheet === 'function') closeSheet();
  _cvEstilos();
  document.getElementById('cv-modal')?.remove();
  const m = document.createElement('div');
  m.id = 'cv-modal';
  m.className = 'modal-overlay';
  const mes = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).slice(0, 7);
  m.innerHTML = `<div class="modal-card form-card" style="max-width:660px">
    <div class="modal-header"><h3>🧑‍💼 Ventas por vendedor</h3><button class="modal-close" onclick="document.getElementById('cv-modal').remove()">✕</button></div>
    <div class="modal-body" style="gap:10px">
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <button type="button" class="btn-secondary" style="min-height:0;padding:8px 12px" title="Mes anterior" onclick="cvMoverMes(-1)">◀</button>
        <input id="cv-mes" class="fi" type="month" value="${mes}" style="width:200px;max-width:52vw" onchange="cvLeerMes()">
        <button type="button" class="btn-secondary" style="min-height:0;padding:8px 12px" title="Mes siguiente" onclick="cvMoverMes(1)">▶</button>
        <button type="button" class="btn-secondary" style="min-height:0;padding:8px 12px;margin-left:auto" onclick="cvDescargar()">⬇️ Excel</button>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <span style="font-size:13px;color:var(--text2)">Comisión online</span>
        <input id="cv-pct" class="fi" type="number" min="0" max="100" step="0.5" style="width:80px" onchange="cvGuardarCfg()">
        <span style="font-size:13px;color:var(--text2)">% sobre</span>
        <select id="cv-base" class="fi" style="max-width:170px" onchange="cvGuardarCfg()">
          <option value="venta">lo que se cobró</option>
          <option value="ganancia">la ganancia</option>
        </select>
      </div>
      <p class="cv-aviso" style="margin:0">La comisión sale solo de las ventas marcadas <b>🌐 Online</b>. Las del local se cuentan para saber cuánto vendió cada uno, sin comisión.</p>
      <details style="border:1px solid var(--border);border-radius:10px;padding:8px 10px">
        <summary style="cursor:pointer;font-weight:700;font-size:14px">⚙️ Vendedores y cuenta compartida</summary>
        <div style="display:flex;flex-direction:column;gap:8px;margin-top:8px">
          <span class="cv-aviso">Los nombres que aparecen como botones en cada venta, separados por coma. Los que se escriben con «Otra persona…» se suman solos; acá se corrigen o se borran:</span>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <input id="cv-nombres" class="fi" placeholder="Ej: Alan, Nacho, Sofi" style="flex:1;min-width:180px">
            <button type="button" class="btn-secondary" onclick="cvGuardarNombres()">Guardar</button>
          </div>
          <div id="cv-compartida" class="cv-aviso"></div>
        </div>
      </details>
      <div id="cv-cuerpo"><p style="color:var(--text2)">Cargando…</p></div>
    </div></div>`;
  m.addEventListener('click', e => { if (e.target === m) m.remove(); });
  document.body.appendChild(m);
  try {
    const d = await db.collection('config').doc('comisiones').get();
    _cvCfg = cvCfgNormal(d.exists ? d.data() : null);
  } catch (e) { _cvCfg = cvCfgNormal(null); }
  document.getElementById('cv-pct').value = _cvCfg.pct;
  document.getElementById('cv-base').value = _cvCfg.base;
  _cvAj = null;
  for (const k in _cvMesesLeidos) delete _cvMesesLeidos[k];   // cada apertura trae lo último
  await cvCargarVendedoras();
  // Si la lista guardada quedó desprolija (repetidos escritos distinto, de
  // antes de ordenarla), el informe la deja limpia una vez: lo abre el dueño.
  const crudos = cvAjustes().nombres || [], limpios = cvVendedoras();
  if (crudos.length && JSON.stringify(crudos) !== JSON.stringify(limpios)) {
    try {
      await db.collection('ajustes_venta').doc('vendedoras').set({ nombres: limpios }, { merge: true });
      _cvAj = Object.assign({}, cvAjustes(), { nombres: limpios });
      try { localStorage.setItem(_CV_LS, JSON.stringify(_cvAj)); } catch (e) {}
    } catch (e) { /* queda para la próxima */ }
  }
  document.getElementById('cv-nombres').value = cvVendedoras().join(', ');
  _cvPintarCompartida();
  await cvLeerMes();
}

// La cuenta con la que se está usando la app ahora: ¿es la compartida?
function _cvPintarCompartida() {
  const box = document.getElementById('cv-compartida');
  if (!box) return;
  const uid = _cvUid();
  const comp = (cvAjustes().compartidas || []).includes(uid);
  const u = _cvUsuario();
  box.innerHTML = uid
    ? `Esta cuenta (<b>${_cvnEsc((u && u.nombre) || 'sin nombre')}</b>) ${comp ? 'es la <b>compartida</b>: en cada venta hay que tocar quién vendió.' : 'es personal: las ventas salen a su nombre solas.'}
       <button type="button" class="btn-secondary" style="margin-left:6px;min-height:0;padding:6px 10px" onclick="cvMarcarCompartida(${comp ? 'false' : 'true'})">${comp ? 'No es compartida' : 'Es la cuenta compartida de la compu principal'}</button>
       <br><span>Entrá a este informe desde la compu principal (con su cuenta) para marcarla.</span>`
    : 'Sin sesión.';
}

async function cvMarcarCompartida(si) {
  const uid = _cvUid();
  if (!uid) return;
  const lista = new Set(cvAjustes().compartidas || []);
  if (si) lista.add(uid); else lista.delete(uid);
  try {
    await db.collection('ajustes_venta').doc('vendedoras').set({ compartidas: [...lista] }, { merge: true });
    _cvAj = Object.assign({}, cvAjustes(), { compartidas: [...lista] });
    try { localStorage.setItem(_CV_LS, JSON.stringify(_cvAj)); } catch (e) {}
    if (typeof toast === 'function') toast(si ? 'Listo: en esta cuenta cada venta pide quién vendió' : 'Listo: esta cuenta ya no es la compartida', 'success');
  } catch (e) { if (typeof toast === 'function') toast('No se pudo guardar', 'error'); }
  _cvPintarCompartida();
}

async function cvGuardarNombres() {
  const nombres = cvNombresDeTexto(document.getElementById('cv-nombres')?.value);
  try {
    await db.collection('ajustes_venta').doc('vendedoras').set({ nombres }, { merge: true });
    _cvAj = Object.assign({}, cvAjustes(), { nombres });
    try { localStorage.setItem(_CV_LS, JSON.stringify(_cvAj)); } catch (e) {}
    document.getElementById('cv-nombres').value = nombres.join(', ');
    if (typeof toast === 'function') toast(nombres.length ? `Listo: ${nombres.join(', ')}` : 'Lista vacía', 'success');
  } catch (e) { if (typeof toast === 'function') toast('No se pudo guardar la lista', 'error'); }
}

async function cvGuardarCfg() {
  const pct = Number(document.getElementById('cv-pct')?.value);
  const base = document.getElementById('cv-base')?.value;
  _cvCfg = cvCfgNormal({ pct, base });
  try { await db.collection('config').doc('comisiones').set(_cvCfg, { merge: true }); if (typeof toast === 'function') toast('Comisión guardada', 'success'); }
  catch (e) { if (typeof toast === 'function') toast('No se pudo guardar (¿modo dueño?)', 'error'); }
  cvPintar();
}

// Las ventas del mes (solo ese mes: no se lee la caja entera)
async function cvLeerMes() {
  const mes = document.getElementById('cv-mes')?.value;
  const box = document.getElementById('cv-cuerpo');
  if (!mes || !box) return;
  box.innerHTML = '<p style="color:var(--text2)">Cargando…</p>';
  try {
    if (!_cvMesesLeidos[mes]) {
      const [ini, fin] = _cvMesRango(mes);
      const snap = await db.collection('caja_movimientos').where('fecha', '>=', ini).where('fecha', '<=', fin).get();
      if (typeof cupoContar === 'function') cupoContar('caja (ventas por vendedor)', snap.size);
      _cvMesesLeidos[mes] = snap.docs.map(x => ({ id: x.id, ...x.data() }));
    }
    _cvMovs = _cvMesesLeidos[mes];
  } catch (e) {
    console.error('ventas por vendedor:', e);
    box.innerHTML = '<p style="color:#dc2626">No se pudieron leer las ventas (¿sin señal?)</p>';
    return;
  }
  cvPintar();
}

function cvPintar() {
  const box = document.getElementById('cv-cuerpo');
  if (!box) return;
  const mes = document.getElementById('cv-mes')?.value || '';
  const res = cvResumen(_cvMovs, mes, _cvCfg);
  const tot = cvTotalesMes(_cvMovs, mes);
  const $ = n => (n < 0 ? '-$' : '$') + Math.abs(Math.round(n)).toLocaleString('es-AR');
  const ventas = n => `${n} venta${n === 1 ? '' : 's'}`;
  const nomRubro = Object.fromEntries(CV_RUBROS);
  const caja = (t, v, sub) => `<div style="flex:1;min-width:130px;border:1px solid var(--border);border-radius:12px;padding:10px 12px">
      <div style="font-size:12px;color:var(--text2)">${t}</div><div style="font-size:19px;font-weight:800">${v}</div>${sub ? `<div style="font-size:12px;color:var(--text2)">${sub}</div>` : ''}</div>`;
  const arriba = `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">
      ${caja('Vendido en el mes', $(tot.total), ventas(tot.n))}
      ${caja('Ganancia', $(tot.ganancia), 'de las que tienen costo cargado')}
      ${tot.sinNombre.n ? caja('Sin vendedor anotado', $(tot.sinNombre.total), ventas(tot.sinNombre.n)) : ''}
    </div>`;
  if (!res.length) { box.innerHTML = arriba + '<p style="color:var(--text2)">No hay ventas con vendedor anotado en ese mes.</p>'; return; }
  const max = Math.max(...res.map(r => r.total), 1);
  box.innerHTML = arriba + res.map((r, i) => `<div style="border:1px solid var(--border);border-radius:12px;padding:12px;margin-bottom:10px">
    <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:baseline">
      <b style="font-size:16px">${i < 3 ? ['🥇', '🥈', '🥉'][i] + ' ' : ''}${_cvnEsc(r.nombre)}</b>
      <span style="font-size:13px;color:var(--text2)">${ventas(r.n)} · promedio ${$(r.n ? r.total / r.n : 0)}</span>
    </div>
    <div style="height:8px;border-radius:6px;background:var(--border);margin:8px 0;overflow:hidden"><div style="height:100%;width:${Math.max(2, Math.round(r.total / max * 100))}%;background:var(--accent)"></div></div>
    <div style="display:flex;gap:16px;flex-wrap:wrap;font-size:14px">
      <span>Vendió <b>${$(r.total)}</b>${tot.total > 0 ? ` <span style="color:var(--text2)">(${Math.round(r.total / tot.total * 100)}% del mes)</span>` : ''}</span>
      <span>Ganancia <b style="color:#059669">${$(r.ganancia)}</b></span>
      ${r.online.n ? `<span>Comisión <b style="color:var(--accent)">${$(r.comision)}</b></span>` : ''}
    </div>
    <div style="font-size:13px;color:var(--text2);margin-top:4px">
      ${CV_RUBROS.filter(([k]) => r.rubros[k]).map(([k, t]) => `${t}: ${r.rubros[k].n} · ${$(r.rubros[k].total)}`).join(' &nbsp;·&nbsp; ')}
    </div>
    <div style="font-size:13px;color:var(--text2);margin-top:2px">
      🏪 En el local: ${ventas(r.local.n)} · ${$(r.local.total)}
      &nbsp;·&nbsp; 🌐 Online: ${ventas(r.online.n)} · ${$(r.online.total)}
    </div>
    ${r.sinGanancia ? `<div style="font-size:12px;color:#b45309;margin-top:4px">⚠️ ${r.sinGanancia === 1 ? '1 venta sin costo cargado: su ganancia no está completa' : `${r.sinGanancia} ventas sin costo cargado: su ganancia no está completa`}</div>` : ''}
    ${r.sinCosto ? `<div style="font-size:12px;color:#b45309;margin-top:4px">⚠️ ${r.sinCosto} online sin costo cargado: no entran en la comisión sobre la ganancia</div>` : ''}
    <details style="margin-top:6px"><summary style="cursor:pointer;font-size:13px;color:var(--text2)">Ver las ventas</summary>
      <div style="font-size:13px;margin-top:6px;display:flex;flex-direction:column;gap:4px">
        ${r.lista.slice().sort((a, b) => String(a.fecha).localeCompare(String(b.fecha))).map(x => `<div style="display:flex;justify-content:space-between;gap:8px">
          <span>${_cvnEsc(String(x.fecha || '').slice(8, 10) + '/' + String(x.fecha || '').slice(5, 7))} · ${x.canal === 'online' ? '🌐' : '🏪'} ${(nomRubro[cvRubro(x)] || '').split(' ')[0]} ${_cvnEsc(x.descripcion || x.categoria || '')}</span>
          <span style="white-space:nowrap"><b>${$(Number(x.monto) || 0)}</b>${typeof x.gananciaARS === 'number' ? ` <span style="color:#059669">(${x.gananciaARS >= 0 ? '+' : ''}${$(x.gananciaARS)})</span>` : ''}</span></div>`).join('')}
      </div></details>
  </div>`).join('') + (tot.sinNombre.n ? `<p class="cv-aviso"><b>Sin vendedor anotado</b> (${ventas(tot.sinNombre.n)}): cobros donde no se tocó quién vendió, por ejemplo los de antes del 27/11 o algunos cobros de reparaciones. Suman en el total del mes, no en el de nadie.</p>` : '');
}
