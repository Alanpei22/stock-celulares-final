// ══════════════════════════════════════════════════════════════
//  pedido-modulos.js — 📊 Pedido de módulos según las reparaciones
// ══════════════════════════════════════════════════════════════
//  Alan (17/12): "tengo que hacer un pedido mayorista de pantallas, módulos.
//  ¿Podés hacer un recuento, usar el historial de reparaciones para ver qué
//  módulos salieron más y hacer una lista de pedido?"
//
//  Desde 📋 Pedido de mercadería → "📊 Sugerir según reparaciones":
//   · cuenta las reparaciones de módulo / pantalla de los últimos N días
//     (las que "no van" o se cancelaron no cuentan), por marca y modelo;
//   · resta los módulos que ya tenés en 🔩 Repuestos;
//   · sugiere cuántos pedir (lo que salió en ese tiempo, menos lo que hay),
//     y muestra el precio de la lista del proveedor si el modelo está;
//   · lo tildado se agrega al pedido (categoría Módulo) o se manda directo
//     por WhatsApp. La cantidad se puede cambiar antes.
//
//  Las cuentas (pm…) no tocan la pantalla ni Firebase: las prueba
//  tests/test-pedido-modulos.js.
// ══════════════════════════════════════════════════════════════
'use strict';

const PM_PERIODOS = [30, 60, 90, 180];
const PM_RE_MODULO = /m[oó]dulo|pantalla|display|\blcd\b|\boled\b|incell/i;

// Texto comparable: sin tildes, mayúsculas ni espacios
const _pmTxt = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
// El modelo, además, sin la marca adelante ("Galaxy A12" = "A12", "iPhone 11" = "11")
const _pmNorm = s => _pmTxt(String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/\b(samsung|galaxy|motorola|moto|apple|iphone|xiaomi)\b/g, ' '));
const _pmMarca = m => (typeof marcaCanon === 'function' ? marcaCanon(m) : String(m || '').trim()) || 'Sin marca';

// Lo que se le hizo a un equipo (la lista nueva o el texto de las viejas)
function pmTrabajos(r) {
  if (Array.isArray(r && r.arreglos) && r.arreglos.length) return r.arreglos.map(a => String((a && a.texto) || ''));
  return [String((r && r.arreglo) || '')];
}
function pmEsModulo(r) { return pmTrabajos(r).some(t => PM_RE_MODULO.test(t)); }

const _pmNoVa = e => e === 'no va' || e === 'no van' || e === 'cancelado';

// Reparaciones de módulo por marca y modelo, desde `desdeIso`
// → [{ clave, marca, modelo, cant, ultima }] de más a menos
function pmContar(repairs, desdeIso) {
  const g = {};
  (repairs || []).forEach(r => {
    if (!r || _pmNoVa(r.estado) || !pmEsModulo(r)) return;
    if (desdeIso && String(r.fechaIngreso || '') < desdeIso) return;
    const marca = _pmMarca(r.marca);
    const modelo = String(r.modelo || '').trim() || 'Sin modelo';
    const clave = _pmTxt(marca) + '|' + _pmNorm(modelo);
    const x = g[clave] || (g[clave] = { clave, marca, modelo, cant: 0, ultima: '' });
    x.cant++;
    if (String(r.fechaIngreso || '') > x.ultima) x.ultima = String(r.fechaIngreso || '');
    // El nombre que más se repite queda como el "lindo" (Samsung "a12" / "A12")
    if (modelo.length && modelo !== x.modelo && /[A-Z]/.test(modelo) && !/[A-Z]/.test(x.modelo)) x.modelo = modelo;
  });
  return Object.values(g).sort((a, b) => b.cant - a.cant || a.marca.localeCompare(b.marca) || a.modelo.localeCompare(b.modelo));
}

// Módulos de ese modelo que ya hay en 🔩 Repuestos
function pmStock(repuestos, marca, modelo) {
  const mo = _pmNorm(modelo), ma = _pmTxt(marca);
  return (repuestos || []).reduce((s, p) => {
    if (!p) return s;
    const esMod = /pantalla|m[oó]dulo|display|lcd|oled/i.test(String(p.tipo || '') + ' ' + String(p.nombre || ''));
    if (!esMod) return s;
    if (p.marca && ma && _pmTxt(_pmMarca(p.marca)) !== ma) return s;
    const pm = _pmNorm(p.modelo) || _pmNorm(String(p.nombre || '').replace(/pantalla|m[oó]dulo/ig, ''));
    return pm && pm === mo ? s + Math.max(0, Number(p.cantidad) || 0) : s;
  }, 0);
}

// Cuántos pedir: lo que salió en el período, menos lo que hay
function pmSugerido(cant, stock) { return Math.max(0, (Number(cant) || 0) - (Number(stock) || 0)); }

// El precio en la lista del proveedor (modulos_catalog.js), si el modelo está.
// "J4 Plus / J6 Plus / J4 Core" sirve para cualquiera de los tres. Se toma el
// más barato con stock (precio 0 = sin stock en el proveedor).
function pmProveedor(catalogo, marca, modelo) {
  const ma = _pmTxt(marca), mo = _pmNorm(modelo);
  if (!mo) return null;
  let mejor = null;
  (catalogo || []).forEach(([cm, cn, precio, notas]) => {
    if (_pmTxt(_pmMarca(cm)) !== ma) return;
    const partes = String(cn).replace(/\b[sc]\/m\b/ig, ' ').split('/')
      .map(x => _pmNorm(x.replace(/premium|oled|incell|negro|blanco|dorado/ig, '')));
    if (!partes.includes(mo)) return;
    if (!(precio > 0)) { if (!mejor) mejor = { nombre: cn, precio: 0, notas }; return; }
    if (!mejor || !(mejor.precio > 0) || precio < mejor.precio) mejor = { nombre: cn, precio, notas };
  });
  return mejor;
}

// Las filas de la pantalla
function pmFilas(repairs, repuestos, catalogo, dias, ahora) {
  const t = typeof ahora === 'number' ? ahora : Date.now();
  const desde = new Date(t - dias * 864e5).toISOString().slice(0, 10);
  return pmContar(repairs, desde).map(x => {
    const stock = pmStock(repuestos, x.marca, x.modelo);
    return Object.assign(x, { stock, pedir: pmSugerido(x.cant, stock), prov: pmProveedor(catalogo, x.marca, x.modelo) });
  });
}

// "Samsung A12", pero "iPhone 11" (no "iPhone iPhone 11") si el modelo ya la trae
function pmNombre(f) {
  const ya = _pmTxt(f.modelo).startsWith(_pmTxt(f.marca)) && _pmTxt(f.marca);
  return (ya ? f.modelo : `${f.marca} ${f.modelo}`).replace(/\s+/g, ' ').trim();
}
function pmNombreItem(f) { return 'Módulo ' + pmNombre(f); }

// El texto para el mayorista
function pmTexto(filas, dias) {
  const l = filas.filter(f => f.pedir > 0);
  const fecha = new Date().toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const porMarca = {};
  l.forEach(f => { (porMarca[f.marca] = porMarca[f.marca] || []).push(f); });
  let t = `*📋 Pedido de módulos — ${fecha}*\n_${l.reduce((s, f) => s + f.pedir, 0)} módulos_\n`;
  Object.keys(porMarca).sort().forEach(m => {
    t += `\n*▸ ${m}*\n` + porMarca[m].map(f => `  • ${f.modelo} × ${f.pedir}`).join('\n') + '\n';
  });
  return t.trim();
}

// ══════════════════════════════════════════════════════════════
//  Pantalla
// ══════════════════════════════════════════════════════════════
let _pmDias = 60;
let _pmFilas = [];
let _pmTodos = false;   // mostrar también los que no hace falta pedir

const _pmEsc = s => (typeof esc === 'function' ? esc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
const _pmPlata = n => '$' + Math.round(Number(n) || 0).toLocaleString('es-AR');

function _pmEstilos() {
  if (document.getElementById('pm-css')) return;
  const s = document.createElement('style');
  s.id = 'pm-css';
  s.textContent = `
  #pm-ov { position: fixed; inset: 0; background: rgba(0,0,0,.45); z-index: 3000; display: flex; align-items: flex-end; justify-content: center; }
  #pm-box { background: var(--card, #fff); color: var(--text, #111); width: 100%; max-width: 560px; max-height: 92vh; border-radius: 18px 18px 0 0; display: flex; flex-direction: column; }
  @media (min-width: 700px) { #pm-ov { align-items: center; } #pm-box { border-radius: 18px; } }
  .pm-hd { padding: 14px 16px 8px; display: flex; align-items: flex-start; gap: 10px; }
  .pm-hd b { font-size: 1.05rem; } .pm-hd small { display: block; color: var(--text2, #666); font-size: .8rem; margin-top: 2px; }
  .pm-x { margin-left: auto; border: 0; background: var(--bg1, #eee); border-radius: 10px; width: 36px; height: 36px; cursor: pointer; font-size: 1rem; color: inherit; }
  .pm-chips { display: flex; gap: 6px; flex-wrap: wrap; padding: 0 16px 8px; }
  .pm-chip { border: 1.5px solid var(--border, #ddd); background: none; color: inherit; border-radius: 999px; padding: 6px 12px; font-weight: 700; font-size: .82rem; cursor: pointer; }
  .pm-chip--on { background: var(--text, #111); color: var(--card, #fff); border-color: transparent; }
  .pm-lista { overflow-y: auto; padding: 0 16px; flex: 1; }
  .pm-fila { display: grid; grid-template-columns: auto 1fr auto; gap: 10px; align-items: center; padding: 10px 0; border-bottom: 1px solid var(--border, #eee); }
  .pm-fila input[type=checkbox] { width: 20px; height: 20px; }
  .pm-nom { font-weight: 700; font-size: .92rem; overflow-wrap: anywhere; }
  .pm-det { font-size: .76rem; color: var(--text2, #666); margin-top: 2px; }
  .pm-det b { color: var(--text, #111); }
  .pm-cant { width: 64px; padding: 8px; border-radius: 10px; border: 1.5px solid var(--border, #ddd); background: var(--bg1, #f6f6f6); color: inherit; font-size: 1rem; font-weight: 800; text-align: center; }
  .pm-vacio { padding: 24px 0; color: var(--text2, #666); text-align: center; font-size: .9rem; }
  .pm-pie { padding: 12px 16px calc(12px + env(safe-area-inset-bottom)); display: flex; flex-direction: column; gap: 8px; border-top: 1px solid var(--border, #eee); }
  .pm-tot { font-size: .85rem; color: var(--text2, #666); }
  .pm-btns { display: flex; gap: 8px; }
  .pm-btns button { flex: 1; min-height: 46px; border-radius: 12px; font-weight: 800; cursor: pointer; font-size: .9rem; }
  .pm-btn1 { background: var(--text, #111); color: var(--card, #fff); border: 0; }
  .pm-btn2 { background: none; color: inherit; border: 1.5px solid var(--border, #ddd); }
  .pm-btns button:disabled { opacity: .45; cursor: not-allowed; }`;
  document.head.appendChild(s);
}

async function pmAbrir() {
  _pmEstilos();
  document.getElementById('pm-ov')?.remove();
  const ov = document.createElement('div');
  ov.id = 'pm-ov';
  ov.onclick = e => { if (e.target === ov) pmCerrar(); };
  ov.innerHTML = `<div id="pm-box">
    <div class="pm-hd"><div><b>📊 Módulos que salieron</b><small>Según las reparaciones de módulo / pantalla. Se resta lo que tenés en Repuestos.</small></div>
      <button type="button" class="pm-x" onclick="pmCerrar()">✕</button></div>
    <div class="pm-chips" id="pm-periodos"></div>
    <div class="pm-lista" id="pm-lista"><div class="pm-vacio">Contando las reparaciones…</div></div>
    <div class="pm-pie"><div class="pm-tot" id="pm-tot"></div>
      <div class="pm-btns">
        <button type="button" class="pm-btn2" id="pm-wa" onclick="pmWhatsApp()">📲 Mandar lista</button>
        <button type="button" class="pm-btn1" id="pm-agregar" onclick="pmAgregarAlPedido()">＋ Agregar al pedido</button>
      </div></div>
  </div>`;
  document.body.appendChild(ov);
  await pmCalcular();
}
function pmCerrar() { document.getElementById('pm-ov')?.remove(); }

let _pmDatos = null;   // { repairs, repuestos } (se leen una vez por apertura)
async function _pmCargar() {
  if (_pmDatos) return _pmDatos;
  // Todo el historial (queda guardado 6 horas en el aparato: no se vuelve a leer)
  let repairs = [];
  try { repairs = typeof loadAllRepairsHistory === 'function' ? await loadAllRepairsHistory() : (typeof REPAIRS !== 'undefined' ? REPAIRS : []); }
  catch (e) { console.warn('[pedido-modulos] historial:', e && e.code); repairs = typeof REPAIRS !== 'undefined' ? REPAIRS : []; }
  // Los repuestos: si la sección no se abrió todavía, se leen una vez
  let repuestos = typeof REPUESTOS !== 'undefined' && REPUESTOS.length ? REPUESTOS : null;
  if (!repuestos && typeof db !== 'undefined' && db) {
    try { const s = await db.collection('repuestos').get(); repuestos = s.docs.map(d => Object.assign({ id: d.id }, d.data())); }
    catch (e) { repuestos = []; }
  }
  _pmDatos = { repairs, repuestos: repuestos || [] };
  setTimeout(() => { _pmDatos = null; }, 10 * 60 * 1000);
  return _pmDatos;
}

async function pmCalcular() {
  const d = await _pmCargar();
  const cat = typeof MODULOS_CATALOG !== 'undefined' ? MODULOS_CATALOG : [];
  _pmFilas = pmFilas(d.repairs, d.repuestos, cat, _pmDias);
  _pmFilas.forEach(f => { f.tilde = f.pedir > 0; });
  pmPintar();
}

function pmPeriodo(dias) { _pmDias = dias; pmCalcular(); }
function pmVerTodos() { _pmTodos = !_pmTodos; pmPintar(); }

function pmPintar() {
  const per = document.getElementById('pm-periodos');
  if (per) per.innerHTML = PM_PERIODOS.map(d => `<button type="button" class="pm-chip${d === _pmDias ? ' pm-chip--on' : ''}" onclick="pmPeriodo(${d})">Últimos ${d} días</button>`).join('')
    + `<button type="button" class="pm-chip${_pmTodos ? ' pm-chip--on' : ''}" onclick="pmVerTodos()">Ver también los que tenés</button>`;
  const box = document.getElementById('pm-lista');
  if (!box) return;
  const filas = _pmFilas.map((f, i) => ({ f, i })).filter(x => _pmTodos || x.f.cant - x.f.stock > 0 || x.f.tilde);
  if (!_pmFilas.length) { box.innerHTML = `<div class="pm-vacio">No hubo reparaciones de módulo en los últimos ${_pmDias} días.</div>`; }
  else if (!filas.length) { box.innerHTML = `<div class="pm-vacio">Con lo que tenés en Repuestos alcanza para lo que salió en ${_pmDias} días. Tocá "Ver también los que tenés" para ver la lista.</div>`; }
  else box.innerHTML = filas.map(({ f, i }) => `<label class="pm-fila">
      <input type="checkbox" ${f.tilde ? 'checked' : ''} onchange="pmTildar(${i}, this.checked)">
      <div><div class="pm-nom">${_pmEsc(pmNombre(f))}</div>
        <div class="pm-det">Salieron <b>${f.cant}</b> · en stock <b>${f.stock}</b>${f.prov ? (f.prov.precio > 0 ? ` · proveedor ${_pmPlata(f.prov.precio)}` : ' · el proveedor no tiene') : ''}</div></div>
      <input class="pm-cant" type="number" inputmode="numeric" min="0" value="${f.pedir}" onclick="event.stopPropagation()" oninput="pmCant(${i}, this.value)" aria-label="Cuántos pedir">
    </label>`).join('');
  pmTotales();
}
function pmTildar(i, v) { if (_pmFilas[i]) _pmFilas[i].tilde = v; pmTotales(); }
function pmCant(i, v) { const f = _pmFilas[i]; if (!f) return; f.pedir = Math.max(0, parseInt(v, 10) || 0); f.tilde = f.pedir > 0; pmTotales(); }

function _pmElegidas() { return _pmFilas.filter(f => f.tilde && f.pedir > 0); }
function pmTotales() {
  const l = _pmElegidas();
  const n = l.reduce((s, f) => s + f.pedir, 0);
  const plata = l.reduce((s, f) => s + (f.prov && f.prov.precio > 0 ? f.prov.precio * f.pedir : 0), 0);
  const sinPrecio = l.filter(f => !(f.prov && f.prov.precio > 0)).length;
  const tot = document.getElementById('pm-tot');
  if (tot) tot.innerHTML = n ? `<b>${n}</b> módulo${n === 1 ? '' : 's'} de ${l.length} modelo${l.length === 1 ? '' : 's'}`
    + (plata ? ` · aprox. ${_pmPlata(plata)} según la lista del proveedor${sinPrecio ? ` (${sinPrecio} sin precio)` : ''}` : '') : 'Tildá lo que querés pedir.';
  ['pm-wa', 'pm-agregar'].forEach(id => { const b = document.getElementById(id); if (b) b.disabled = !n; });
}

function pmWhatsApp() {
  const l = _pmElegidas(); if (!l.length) return;
  const url = 'https://wa.me/?text=' + encodeURIComponent(pmTexto(l, _pmDias));
  if (typeof waAbrir === 'function') waAbrir(url); else window.open(url, '_blank');
}

// Al pedido (📋 Pedido de mercadería). Si ya había uno pendiente con el mismo
// nombre, se le cambia la cantidad (no se duplica).
async function pmAgregarAlPedido() {
  const l = _pmElegidas(); if (!l.length) return;
  if (typeof db === 'undefined' || !db) return;
  const btn = document.getElementById('pm-agregar'); if (btn) btn.disabled = true;
  try {
    const pend = (typeof PEDIDOS !== 'undefined' ? PEDIDOS : []).filter(p => !p.comprado);
    const batch = db.batch();
    let nuevos = 0, cambiados = 0;
    l.forEach(f => {
      const nombre = pmNombreItem(f);
      const notas = `Salieron ${f.cant} en ${_pmDias} días · en stock ${f.stock}`;
      const ya = pend.find(p => _pmTxt(p.nombre) === _pmTxt(nombre));
      if (ya) { batch.update(db.collection('pedidos').doc(ya.id), { cantidad: f.pedir, notas }); cambiados++; }
      else {
        batch.set(db.collection('pedidos').doc(), { nombre, cantidad: f.pedir, categoria: 'Módulo', prioridad: 'normal',
          proveedor: null, notas, createdAt: new Date().toISOString(), comprado: false, origen: 'reparaciones' });
        nuevos++;
      }
    });
    await batch.commit();
    toast(`📋 Al pedido: ${nuevos} nuevo${nuevos === 1 ? '' : 's'}${cambiados ? ` · ${cambiados} con la cantidad cambiada` : ''}`, 'success');
    pmCerrar();
  } catch (e) {
    console.warn('[pedido-modulos] agregar:', e && e.code);
    toast('No se pudo agregar al pedido — revisá la conexión', 'error');
    if (btn) btn.disabled = false;
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { pmNombre, pmEsModulo, pmContar, pmStock, pmSugerido, pmProveedor, pmFilas, pmTexto, pmNombreItem };
}
