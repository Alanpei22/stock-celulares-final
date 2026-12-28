// ══════════════════════════════════════════════════════════════
//  📒 EQUIPOS VENDIDOS — el registro de qué se vendió y a quién
// ══════════════════════════════════════════════════════════════
//  Alan (11/12): "no tengo una base de datos de los equipos que vendí: no hay
//  algo que me diga qué equipo vendí, a quién se lo vendí". Los datos estaban
//  (cada equipo vendido queda en `stock` con vendido: true, la fecha, el
//  comprador y, desde el 08/12, el comprobante entero en `ventaComprobante`),
//  pero escondidos en el Stock con el filtro "Vendidos", mezclados y sin el
//  comprador a la vista.
//
//  Acá: una fila por venta, la más nueva arriba, con el equipo y su IMEI, el
//  comprador, el precio, cómo pagó, quién vendió y si sigue en garantía.
//  Buscador (IMEI, nombre, teléfono, DNI, modelo), por mes, "en garantía" y
//  "sin datos del comprador", y Excel. Desde cada fila: el comprobante A5,
//  WhatsApp al comprador y la ficha del equipo.
//
//  CUPO: usa los vendidos que ya trae el Stock (cargarVendidos, con caché de
//  6 horas en este aparato). En la caja, donde no está el Stock, lee la misma
//  caché y solo si no hay, los pide una vez.
'use strict';

const VR_CACHE = 'stockVendidosCache';      // el mismo de app.js
const VR_TTL = 6 * 60 * 60 * 1000;
let _vrLista = [];
let _vrFiltro = { q: '', mes: '', tipo: 'todos' };

const _vrEsc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const _vrPlata = n => '$' + Math.round(Number(n) || 0).toLocaleString('es-AR');
const _vrNorm = s => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// La plata la ve el dueño (o el PIN del dueño en la caja), como en el resto
function _vrVerPlata() {
  if (typeof _cajaIsOwner !== 'undefined' && _cajaIsOwner) return true;
  if (typeof tpEsDueno === 'function') return tpEsDueno();
  return true;
}

// ── Una venta, prolija ─────────────────────────────────────
// Lo que salió en el comprobante (ventaComprobante) le gana a lo del equipo:
// ahí está el precio COBRADO; en el equipo, el de lista.
function vrFila(p, ahora) {
  const vc = (p && p.ventaComprobante) || {};
  const x = Object.assign({}, p, vc);
  const fecha = x.fecha_venta || p.fecha_venta || p.fechaVenta || '';
  let hasta = p.garantiaHasta || x.garantiaHasta || '';
  const meses = Number(x.garantiaMeses) || 0;
  if (!hasta && meses > 0 && fecha) {
    const d = new Date(fecha); d.setMonth(d.getMonth() + meses); hasta = d.toISOString();
  }
  const tHasta = hasta ? Date.parse(hasta) : 0;
  const nombre = String(x.clienteNombre || '').trim();
  const tel = String(x.clienteTel || '').trim();
  const dni = String(x.clienteDni || '').trim();
  return {
    id: p.id, fecha, mes: String(fecha).slice(0, 7),
    equipo: [x.marca, x.modelo, x.almacenamiento].filter(Boolean).join(' ') || 'Equipo',
    color: x.color || '', imei: x.imei || '', imei2: x.imei2 || '',
    nombre, tel, dni, sinComprador: !nombre && !tel && !dni,
    precio: Number(vc.precio) || Number(p.precio) || 0,
    pago: x.forma_pago || '', vendedor: x.vendedor || '',
    garantiaHasta: hasta, enGarantia: !!tHasta && tHasta >= (ahora || Date.now()),
    tieneComprobante: !!p.ventaComprobante,
    // 🤝 Se lo llevó en cuotas y todavía debe (caja.js lo pone al día con cada
    // pago). Alan (24/12): "agregá la etiqueta de lo que deben"
    debe: Math.max(0, Number(p.planDebe) || 0),
  };
}

function vrFilas(stock, ahora) {
  return (Array.isArray(stock) ? stock : [])
    .filter(p => p && p.vendido)
    .map(p => vrFila(p, ahora))
    .sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
}

// ── Filtros ────────────────────────────────────────────────
function vrFiltrar(filas, f) {
  const q = _vrNorm(f && f.q).trim();
  const soloNum = q.replace(/\D/g, '');
  return (filas || []).filter(r => {
    if (f && f.mes && r.mes !== f.mes) return false;
    if (f && f.tipo === 'garantia' && !r.enGarantia) return false;
    if (f && f.tipo === 'sindatos' && !r.sinComprador) return false;
    if (f && f.tipo === 'deben' && !(r.debe > 0)) return false;
    if (!q) return true;
    // Números largos: IMEI, teléfono o DNI (con o sin espacios y guiones)
    if (soloNum.length >= 4 && soloNum.length === q.replace(/[\s.\-()+]/g, '').length) {
      return [r.imei, r.imei2, r.tel, r.dni].some(v => String(v).replace(/\D/g, '').includes(soloNum));
    }
    const texto = _vrNorm([r.equipo, r.color, r.nombre, r.tel, r.dni, r.imei, r.pago, r.vendedor, r.debe > 0 ? 'debe' : ''].join(' '));
    return q.split(/\s+/).every(w => texto.includes(w));
  });
}

function vrMeses(filas) {
  return [...new Set((filas || []).map(r => r.mes).filter(Boolean))].sort().reverse();
}
const _VR_MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
function _vrMesTxt(m) { const [a, mm] = String(m).split('-'); return `${_VR_MESES[Number(mm) - 1] || mm} ${a}`; }
function _vrFecha(iso) {
  const t = Date.parse(iso || '');
  return t ? new Date(t).toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: '2-digit' }) : '—';
}

// ── Excel (CSV con ; para el Excel en castellano) ──────────
function vrCsv(filas, conPlata) {
  const c = v => { const s = String(v == null ? '' : v); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const cab = ['Fecha', 'Equipo', 'Color', 'IMEI', 'IMEI 2', 'Comprador', 'Teléfono', 'DNI'].concat(conPlata ? ['Precio'] : [], ['Forma de pago', 'Vendió', 'Garantía hasta'], conPlata ? ['Debe'] : []);
  const filasTxt = (filas || []).map(r => [
    String(r.fecha).slice(0, 10), r.equipo, r.color, r.imei, r.imei2, r.nombre, r.tel, r.dni,
  ].concat(conPlata ? [r.precio || ''] : [], [r.pago, r.vendedor, r.garantiaHasta ? String(r.garantiaHasta).slice(0, 10) : ''], conPlata ? [r.debe || ''] : []).map(c).join(';'));
  return '﻿' + [cab.join(';')].concat(filasTxt).join('\r\n');
}

// ── Los datos ──────────────────────────────────────────────
async function vrCargar(forzar) {
  if (typeof cargarVendidos === 'function') return cargarVendidos(forzar);
  if (!forzar) {
    try {
      const g = JSON.parse(localStorage.getItem(VR_CACHE) || 'null');
      if (g && Array.isArray(g.lista) && Date.now() - g.t < VR_TTL) return g.lista;
    } catch (e) {}
  }
  const snap = await db.collection('stock').where('vendido', '==', true).get();
  if (typeof cupoContar === 'function') cupoContar('stock (vendidos)', snap.size);
  const lista = snap.docs.map(d => { const { fotos, foto, ...x } = d.data(); return { id: d.id, ...x }; });
  try { localStorage.setItem(VR_CACHE, JSON.stringify({ t: Date.now(), lista })); } catch (e) {}
  return lista;
}

// ══════════════════════════════════════════════════════════
//  LA PANTALLA
// ══════════════════════════════════════════════════════════
// Alan (24/12): "hay equipos que vendí hoy y no figuran acá". La lista se
// guarda en el aparato 6 horas (para no leer los 500 vendidos en cada
// apertura): lo vendido DESPUÉS de guardarla no aparecía hasta que vencía.
// Ahora, al abrir, se piden solo los vendidos desde que se guardó (una
// consulta por fecha_venta: pocos documentos) y se suman a la lista.
async function vrAlDia(lista) {
  lista = Array.isArray(lista) ? lista : [];
  if (typeof db === 'undefined' || !db) return lista;
  let g = null;
  try { g = JSON.parse(localStorage.getItem(VR_CACHE) || 'null'); } catch (e) {}
  // Desde un rato antes de guardarla, por si un reloj anda corrido
  const desde = new Date(((g && g.t) || (Date.now() - VR_TTL)) - 15 * 60e3).toISOString();
  let snap;
  try { snap = await db.collection('stock').where('fecha_venta', '>=', desde).get(); }
  catch (e) { console.warn('[vendidos] los nuevos:', e && e.message); return lista; }
  if (typeof cupoContar === 'function') cupoContar('stock (vendidos nuevos)', snap.size);
  if (!snap.size) return lista;
  const porId = new Map(lista.map(p => [p.id, p]));
  const cambios = [];
  snap.docs.forEach(d => {
    const { fotos, foto, ...x } = d.data();
    if (x.vendido) porId.set(d.id, Object.assign({ id: d.id }, x)); else porId.delete(d.id);
    cambios.push(Object.assign({ id: d.id }, d.data()));
  });
  const nueva = [...porId.values()];
  // La lista guardada queda al día (sin cambiar cuándo vence)
  try { if (g && g.t) localStorage.setItem(VR_CACHE, JSON.stringify({ t: g.t, lista: nueva })); } catch (e) {}
  // En Stock (index.html) la misma lista está en memoria: también se pone al día
  try {
    if (typeof _stockVendidos !== 'undefined' && Array.isArray(_stockVendidos)) {
      cambios.forEach(c => {
        const i = _stockVendidos.findIndex(v => v.id === c.id);
        if (c.vendido) { if (i >= 0) _stockVendidos[i] = c; else _stockVendidos.push(c); }
        else if (i >= 0) _stockVendidos.splice(i, 1);
      });
      if (typeof _stockPintar === 'function') _stockPintar();
    }
  } catch (e) {}
  return nueva;
}

// Las ventas por el carrito de la caja (30/06 al 28/12) y de la tienda online se
// guardaron con la fecha en `fechaVenta`: nadie la encontraba. Se copia a
// `fecha_venta`, que es donde la buscan el informe y las estadísticas. No se
// inventa ni se borra nada. Una sola vez, y solo desde la cuenta del dueño.
async function vrRepararFechas(lista) {
  if (typeof tpEsDueno === 'function' && !tpEsDueno()) return 0;
  const mal = (lista || []).filter(p => p && p.id && p.vendido && !p.fecha_venta && p.fechaVenta).slice(0, 400);
  if (!mal.length || typeof db === 'undefined' || !db) return 0;
  const lote = db.batch();
  mal.forEach(p => lote.update(db.collection('stock').doc(p.id), { fecha_venta: p.fechaVenta }));
  await lote.commit();
  mal.forEach(p => { p.fecha_venta = p.fechaVenta; });
  try {
    const g = JSON.parse(localStorage.getItem(VR_CACHE) || 'null');
    if (g && g.t) localStorage.setItem(VR_CACHE, JSON.stringify({ t: g.t, lista }));
  } catch (e) {}
  if (typeof toast === 'function') toast(`📒 Recuperé la fecha de ${mal.length} venta${mal.length === 1 ? '' : 's'} que no ${mal.length === 1 ? 'aparecía' : 'aparecían'} en los informes`, 'success');
  return mal.length;
}

function _vrEstilos() {
  if (document.getElementById('vr-css')) return;
  const s = document.createElement('style');
  s.id = 'vr-css';
  s.textContent = `
  #vr-ov{position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:1300}
  #vr-modal{position:fixed;z-index:1301;left:50%;top:50%;transform:translate(-50%,-50%);width:min(980px,96vw);height:min(92vh,900px);
    background:var(--card,#fff);color:var(--text,#1a1a1a);border-radius:18px;box-shadow:0 20px 60px rgba(0,0,0,.35);display:flex;flex-direction:column;overflow:hidden}
  @media (max-width:640px){#vr-modal{inset:0;left:0;top:0;transform:none;width:100%;height:100%;border-radius:0}}
  .vr-cab{display:flex;align-items:center;gap:10px;padding:14px 16px 8px}
  .vr-cab h3{margin:0;font-size:1.15rem;flex:1}
  .vr-cab small{display:block;font-weight:500;color:var(--text2,#777);font-size:.78rem}
  .vr-x{border:none;background:none;font-size:1.3rem;cursor:pointer;color:inherit}
  .vr-barra{display:flex;flex-wrap:wrap;gap:8px;padding:0 16px 10px;border-bottom:1px solid var(--border,#e5e5e5)}
  .vr-barra input,.vr-barra select{border:1px solid var(--border,#ddd);background:var(--bg,#fff);color:inherit;border-radius:10px;padding:9px 11px;font:inherit;font-size:.9rem}
  .vr-barra input{flex:1 1 240px}
  .vr-chips{display:flex;gap:6px;flex-wrap:wrap}
  .vr-chip{border:1px solid var(--border,#ddd);background:var(--bg,#fff);color:inherit;border-radius:999px;padding:7px 12px;font:inherit;font-size:.82rem;font-weight:600;cursor:pointer}
  .vr-chip.on{background:#C8965A;border-color:#C8965A;color:#fff}
  .vr-btn{border:1px solid var(--border,#ddd);background:var(--bg,#fff);color:inherit;border-radius:10px;padding:8px 12px;font:inherit;font-size:.85rem;font-weight:700;cursor:pointer}
  .vr-lista{flex:1;overflow:auto;padding:8px 12px 16px}
  .vr-fila{border:1px solid var(--border,#e7e7e7);border-radius:14px;padding:11px 12px;margin:8px 0;display:grid;grid-template-columns:1fr auto;gap:4px 12px}
  .vr-eq{font-weight:800}
  .vr-sub{font-size:.8rem;color:var(--text2,#777)}
  .vr-cli{font-size:.9rem}
  .vr-cli.vr-falta{color:#d97706;font-weight:600}
  .vr-der{text-align:right;white-space:nowrap}
  .vr-precio{font-weight:800;font-size:1.02rem}
  .vr-gar{display:inline-block;border-radius:999px;padding:2px 8px;font-size:.72rem;font-weight:700;margin-top:3px}
  .vr-gar.si{background:#dcfce7;color:#166534}.vr-gar.no{background:#f1f5f9;color:#64748b}
  .vr-gar.vr-debe{background:#fef3c7;color:#92400e}body.dark .vr-gar.vr-debe{background:rgba(217,119,6,.22);color:#fcd34d}
  body.dark .vr-gar.si{background:rgba(22,163,74,.2);color:#86efac}body.dark .vr-gar.no{background:rgba(148,163,184,.15);color:#94a3b8}
  .vr-acc{grid-column:1/-1;display:flex;gap:6px;flex-wrap:wrap;margin-top:4px}
  .vr-acc button{border:1px solid var(--border,#ddd);background:transparent;color:inherit;border-radius:9px;padding:6px 10px;font:inherit;font-size:.78rem;font-weight:700;cursor:pointer}
  .vr-vacio{text-align:center;color:var(--text2,#777);padding:40px 10px}
  `;
  document.head.appendChild(s);
}

async function vrAbrir() {
  if (typeof closeSheet === 'function') closeSheet();
  _vrEstilos();
  vrCerrar();
  const ov = document.createElement('div'); ov.id = 'vr-ov'; ov.onclick = vrCerrar;
  const m = document.createElement('div'); m.id = 'vr-modal';
  m.innerHTML = `
    <div class="vr-cab"><h3>📒 Equipos vendidos<small id="vr-cuenta">Cargando…</small></h3>
      <button class="vr-btn" type="button" onclick="vrExcel()">⬇️ Excel</button>
      <button class="vr-x" type="button" onclick="vrCerrar()" title="Cerrar">✕</button></div>
    <div class="vr-barra">
      <input id="vr-q" type="search" placeholder="Buscar por IMEI, nombre, teléfono, DNI o modelo" autocomplete="off" oninput="vrBuscar(this.value)">
      <select id="vr-mes" onchange="vrMes(this.value)"><option value="">Todos los meses</option></select>
      <div class="vr-chips">
        <button type="button" class="vr-chip on" data-t="todos" onclick="vrTipo('todos')">Todos</button>
        <button type="button" class="vr-chip" data-t="garantia" onclick="vrTipo('garantia')">🛡️ En garantía</button>
        <button type="button" class="vr-chip" data-t="sindatos" onclick="vrTipo('sindatos')">⚠️ Sin datos del comprador</button>
        <button type="button" class="vr-chip" data-t="deben" onclick="vrTipo('deben')">🤝 Deben</button>
      </div>
    </div>
    <div class="vr-lista" id="vr-lista"><p class="vr-vacio">Cargando los equipos vendidos…</p></div>`;
  document.body.appendChild(ov); document.body.appendChild(m);
  _vrFiltro = { q: '', mes: '', tipo: 'todos' };
  try {
    const crudo = await vrAlDia(await vrCargar());
    _vrLista = vrFilas(crudo);
    vrRepararFechas(crudo).catch(e => console.warn('[vendidos] fechas:', e && e.message));
  } catch (e) {
    console.error('[vendidos] cargar:', e);
    const l = document.getElementById('vr-lista');
    if (l) l.innerHTML = `<p class="vr-vacio">${e && e.code === 'resource-exhausted' ? 'Cupo de Firebase agotado: probá después de las 4 AM.' : 'No se pudieron traer los equipos vendidos (¿sin conexión?).'}</p>`;
    return;
  }
  const sel = document.getElementById('vr-mes');
  if (sel) sel.innerHTML = '<option value="">Todos los meses</option>' + vrMeses(_vrLista).map(m => `<option value="${m}">${_vrMesTxt(m)}</option>`).join('');
  setTimeout(() => document.getElementById('vr-q')?.focus(), 100);
  vrPintar();
}

function vrCerrar() {
  document.getElementById('vr-ov')?.remove();
  document.getElementById('vr-modal')?.remove();
}

function vrBuscar(q) { _vrFiltro.q = q || ''; vrPintar(); }
function vrMes(m) { _vrFiltro.mes = m || ''; vrPintar(); }
function vrTipo(t) {
  _vrFiltro.tipo = t || 'todos';
  document.querySelectorAll('#vr-modal .vr-chip').forEach(b => b.classList.toggle('on', b.dataset.t === _vrFiltro.tipo));
  vrPintar();
}

function vrPintar() {
  const cont = document.getElementById('vr-lista');
  if (!cont) return;
  const plata = _vrVerPlata();
  const filas = vrFiltrar(_vrLista, _vrFiltro);
  const cuenta = document.getElementById('vr-cuenta');
  if (cuenta) {
    const total = filas.reduce((s, r) => s + r.precio, 0);
    const sinDatos = _vrLista.filter(r => r.sinComprador).length;
    const deben = filas.reduce((s, r) => s + (r.debe || 0), 0);
    cuenta.textContent = `${filas.length} de ${_vrLista.length} venta${_vrLista.length === 1 ? '' : 's'}`
      + (plata && filas.length ? ` · ${_vrPlata(total)}` : '')
      + (plata && deben ? ` · te deben ${_vrPlata(deben)}` : '')
      + (sinDatos ? ` · ${sinDatos} sin datos del comprador` : '');
  }
  if (!filas.length) {
    cont.innerHTML = `<p class="vr-vacio">${_vrLista.length ? 'Nada con esa búsqueda.' : 'Todavía no hay equipos vendidos cargados.'}</p>`;
    return;
  }
  // Con miles de ventas, se pintan las primeras 300 (la búsqueda encuentra el resto)
  const MAX = 300;
  cont.innerHTML = filas.slice(0, MAX).map(r => {
    const cli = r.sinComprador
      ? '<div class="vr-cli vr-falta">⚠️ Sin datos del comprador</div>'
      : `<div class="vr-cli">👤 <b>${_vrEsc(r.nombre || 'Sin nombre')}</b>${r.tel ? ' · 📞 ' + _vrEsc(r.tel) : ''}${r.dni ? ' · DNI ' + _vrEsc(r.dni) : ''}</div>`;
    const gar = r.garantiaHasta
      ? `<span class="vr-gar ${r.enGarantia ? 'si' : 'no'}">${r.enGarantia ? '🛡️ Garantía hasta ' : 'Garantía vencida · '}${_vrFecha(r.garantiaHasta)}</span>`
      : '<span class="vr-gar no">Sin garantía cargada</span>';
    const id = _vrEsc(r.id);
    return `<div class="vr-fila">
      <div>
        <div class="vr-eq">📱 ${_vrEsc(r.equipo)}${r.color ? ` <span class="vr-sub">· ${_vrEsc(r.color)}</span>` : ''}</div>
        <div class="vr-sub">${_vrFecha(r.fecha)}${r.imei ? ' · IMEI ' + _vrEsc(r.imei) : ' · sin IMEI'}${r.imei2 ? ' / ' + _vrEsc(r.imei2) : ''}</div>
        ${cli}
        <div class="vr-sub">${[r.pago && '💳 ' + r.pago, r.vendedor && '🧑‍💼 vendió ' + r.vendedor].filter(Boolean).map(_vrEsc).join(' · ')}</div>
      </div>
      <div class="vr-der">${plata && r.precio ? `<div class="vr-precio">${_vrPlata(r.precio)}</div>` : ''}${gar}${r.debe > 0 ? `<br><span class="vr-gar vr-debe">🤝 ${plata ? 'debe ' + _vrPlata(r.debe) : 'debe plata'}</span>` : ''}</div>
      <div class="vr-acc">
        ${typeof reimprimirVentaA5 === 'function' ? `<button type="button" onclick="reimprimirVentaA5('${id}')">🧾 Comprobante A5</button>` : ''}
        ${r.tel ? `<button type="button" onclick="vrWhatsApp('${id}')">🟢 WhatsApp</button>` : ''}
        ${r.tel && typeof resPedirWhatsApp === 'function' ? `<button type="button" onclick="resPedirWhatsApp('${_vrEsc(r.tel)}', '${_vrEsc(String(r.nombre || '').replace(/'/g, ''))}')">⭐ Pedir reseña</button>` : ''}
        ${typeof openDetail === 'function' ? `<button type="button" onclick="vrCerrar();openDetail('${id}')">📱 Ver ficha</button>` : ''}
      </div>
    </div>`;
  }).join('') + (filas.length > MAX ? `<p class="vr-vacio">…y ${filas.length - MAX} más: buscá o elegí un mes para verlas.</p>` : '');
}

function vrWhatsApp(id) {
  const r = _vrLista.find(x => x.id === id);
  if (!r || !r.tel) return;
  const fono = typeof tpWaFono === 'function' ? tpWaFono(r.tel) : String(r.tel).replace(/\D/g, '');
  const nom = r.nombre ? r.nombre.split(' ')[0] : '';
  const txt = `Hola${nom ? ' ' + nom : ''}! Te escribo de TechPoint por el ${r.equipo} que compraste el ${_vrFecha(r.fecha)}.`;
  const url = 'https://wa.me/' + fono + '?text=' + encodeURIComponent(txt);
  if (typeof waAbrir === 'function') waAbrir(url); else window.open(url, '_blank');
}

function vrExcel() {
  const filas = vrFiltrar(_vrLista, _vrFiltro);
  if (!filas.length) { if (typeof toast === 'function') toast('No hay ventas para bajar', 'info'); return; }
  const blob = new Blob([vrCsv(filas, _vrVerPlata())], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `equipos-vendidos${_vrFiltro.mes ? '-' + _vrFiltro.mes : ''}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
