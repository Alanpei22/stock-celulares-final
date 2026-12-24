// ══════════════════════════════════════════════════════════════
//  📱 Equipos vendidos en el día (en la caja)
// ══════════════════════════════════════════════════════════════
//  Alan (16/11): "¿me podés agregar en la caja un resumen de equipos
//  vendidos en el día?". Los celulares entran a la caja por tres lados y
//  hasta ahora quedaban mezclados con el resto de los movimientos:
//   · la venta de equipo desde la caja        → categoría "Venta equipo"
//   · la venta desde el Stock (index.html)     → categoría "Venta" con stockId
//   · un equipo cargado en el carrito          → items[] con source 'equipo'
//  Las señas de un equipo reservado NO son una venta (el equipo sigue en el
//  local): no se cuentan acá.
//  Sale de los movimientos que la caja ya tiene cargados: no lee nada más.

// Movimientos del día → un renglón por equipo vendido
function eqDiaLista(movs) {
  const out = [];
  (Array.isArray(movs) ? movs : []).forEach(m => {
    if (!m || m.tipo !== 'ingreso') return;
    const base = {
      metodo: Array.isArray(m.pagos) && m.pagos.length ? m.pagos.map(p => p.metodo).join(' + ') : (m.metodoPago || ''), vendedor: m.vendedor || '', hora: _eqDiaHora(m.createdAt),
      cliente: m.clienteNombre || '', ts: String(m.createdAt || ''), movId: m.id || '',
      // Para volver a sacar el comprobante A5 (reimprimirVentaA5)
      stockId: m.stockId || (m.itemSource === 'equipo' ? m.itemId : '') || '',
    };
    // 🤝 Se lo llevó en cuotas (plan-cuotas.js): el equipo se vendió hoy. En
    // la plata cuenta lo que dejó (lo que entró a la caja); lo que debe va aparte.
    // 🐷 Plan ahorro entregado: también es la venta del equipo, en $0 (la
    // plata entró en las entregas de antes: planPagadoAntes)
    if (m.planEntregaEquipo) {
      const cobrado = Number(m.monto) || 0;
      const antes = Number(m.planPagadoAntes) || 0;
      out.push(Object.assign(base, {
        nombre: m.itemNombre || 'Equipo', precio: cobrado, cobrado, stockId: m.planStockId || '',
        ganancia: null, saldo: false, plan: true, ahorro: antes > 0, pagadoAntes: antes,
        debe: antes > 0 ? 0 : Math.max(0, (Number(m.planPrecio) || 0) - cobrado),
      }));
      return;
    }
    // Venta desde la caja (ventana de venta de equipo) o desde el Stock
    if (m.categoria === 'Venta equipo' || (m.categoria === 'Venta' && m.stockId)) {
      const precio = Number(m.montoEquipo) || Number(m.monto) || 0;
      // La ganancia del movimiento es del equipo + lo que se llevó con él
      // (funda, cargador): se muestra entera, es la de esa venta.
      out.push(Object.assign(base, {
        nombre: m.itemNombre || _eqDiaNombre(m.descripcion) || 'Equipo',
        precio, cobrado: Number(m.monto) || 0,
        ganancia: typeof m.gananciaARS === 'number' && !m.sinCosto ? m.gananciaARS : null,
        saldo: /\(saldo/.test(m.descripcion || ''),
        canje: Number(m.montoCanje) || 0,
      }));
      return;
    }
    // Equipo en el carrito de la caja (junto con accesorios)
    (Array.isArray(m.items) ? m.items : []).forEach(it => {
      if (!it || it.source !== 'equipo') return;
      const precio = (Number(it.precioUnit) || 0) * Math.max(1, Number(it.qty) || 1);
      const costo = Number(it.costoARSUnit) || 0;
      out.push(Object.assign({}, base, {
        nombre: it.nombre || 'Equipo', precio, cobrado: precio, stockId: it.id || '',
        ganancia: costo > 0 ? precio - costo : null, saldo: false,
      }));
    });
  });
  // Por el momento de la venta (la hora escrita depende del formato del equipo)
  return out.sort((a, b) => a.ts.localeCompare(b.ts));
}

function eqDiaTotales(lista) {
  const conGan = lista.filter(e => e.ganancia !== null);
  return {
    cant: lista.length,
    total: lista.reduce((s, e) => s + e.precio, 0),
    ganancia: conGan.reduce((s, e) => s + e.ganancia, 0),
    sinCosto: lista.filter(e => e.ganancia === null && !e.plan).length,
  };
}

// "Venta: Apple iPhone 13 128GB · IMEI 3567… + Funda" → "Apple iPhone 13 128GB"
function _eqDiaNombre(desc) {
  return String(desc || '').replace(/^Venta:\s*/i, '').split(' · IMEI')[0].split(' (saldo')[0].split(' + ')[0].trim();
}

function _eqDiaHora(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d)) return '';
  return d.toLocaleTimeString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit', hour12: false });
}

// ── 🧾 Ventas del día: equipos, reparaciones, accesorios y por vendedor ──
// Alan (05/12): "fijate si hay una mejor forma de organizar el dashboard de
// las ventas". Antes este recuadro mostraba solo los equipos; las
// reparaciones y los accesorios había que buscarlos en la lista de
// movimientos. Ahora es un solo recuadro con pestañas: arriba, cuánto de cada
// cosa; al tocar, la lista de esa pestaña. Sigue sin leer nada de Firestore:
// sale de los movimientos que la caja ya tiene.
const EQD_TABS = [
  ['equipos', '📱', 'Equipos', 'equipo', 'equipos'],
  ['repar', '🔧', 'Reparaciones', 'reparación', 'reparaciones'],
  ['acces', '🎧', 'Accesorios', 'venta', 'ventas'],
  ['otros', '💵', 'Otros', 'ingreso', 'ingresos'],
  ['vend', '🧑‍💼', 'Vendedores', '', ''],
];
let _eqDiaAbierto = false, _eqDiaTab = 'equipos';
try { _eqDiaAbierto = localStorage.getItem('tpEqDiaAbierto') === '1'; _eqDiaTab = localStorage.getItem('tpEqDiaTab') || 'equipos'; } catch {}

function _eqDiaDueno() {
  return (typeof _cajaIsOwner !== 'undefined' && _cajaIsOwner) || (typeof tpEsDueno === 'function' && tpEsDueno());
}

function eqDiaToggle() {
  _eqDiaAbierto = !_eqDiaAbierto;
  try { localStorage.setItem('tpEqDiaAbierto', _eqDiaAbierto ? '1' : '0'); } catch {}
  renderEquiposDia();
}
function eqDiaVer(tab) {
  _eqDiaTab = tab; _eqDiaAbierto = true;
  try { localStorage.setItem('tpEqDiaTab', tab); localStorage.setItem('tpEqDiaAbierto', '1'); } catch {}
  renderEquiposDia();
}

// Es una venta de equipo (la cuenta eqDiaLista)
function _eqDiaEsEquipo(m) {
  return m.categoria === 'Venta equipo' || (m.categoria === 'Venta' && m.stockId) || !!m.planEntregaEquipo
    || (Array.isArray(m.items) && m.items.some(it => it && it.source === 'equipo'));
}
// De qué rubro es el resto (si está canal-venta.js, la misma cuenta que el informe por vendedor)
function _eqDiaRubro(m) {
  if (typeof cvRubro === 'function') return cvRubro(m);
  const items = Array.isArray(m.items) ? m.items : [];
  if (m.repairId || m.categoria === 'Reparación' || m.categoria === 'Seña') return 'repar';
  return items.length ? 'acces' : 'otros';
}
function _eqDiaQuien(m) { return String(m.vendidoPor || m.vendedor || '').trim(); }

// Los movimientos del día → lo que va en cada pestaña
function eqDiaVentas(movs) {
  const ing = (Array.isArray(movs) ? movs : []).filter(m => m && m.tipo === 'ingreso');
  const fila = m => ({
    nombre: (Array.isArray(m.items) && m.items.length ? m.items.map(it => it && it.nombre).filter(Boolean).join(', ') : '') || m.descripcion || m.categoria || 'Ingreso',
    hora: _eqDiaHora(m.createdAt), ts: String(m.createdAt || ''),
    metodo: Array.isArray(m.pagos) && m.pagos.length ? m.pagos.map(p => p.metodo).join(' + ') : (m.metodoPago || ''),
    vendedor: _eqDiaQuien(m), cliente: m.clienteNombre || '', precio: Number(m.monto) || 0,
    ganancia: typeof m.gananciaARS === 'number' && !m.sinCosto ? m.gananciaARS : null, sena: !!m.esSena,
  });
  const out = { equipos: eqDiaLista(ing), repar: [], acces: [], otros: [] };
  ing.forEach(m => {
    if (_eqDiaEsEquipo(m)) return;
    const r = _eqDiaRubro(m);
    // Una seña de equipo (el equipo sigue en el local) no es una venta de equipo: va a "Otros"
    (out[r === 'repar' || r === 'acces' ? r : 'otros']).push(fila(m));
  });
  ['repar', 'acces', 'otros'].forEach(k => out[k].sort((a, b) => a.ts.localeCompare(b.ts)));
  // Por vendedor: todo lo que entró, a nombre de quién lo vendió
  const pv = {};
  ing.forEach(m => {
    const n = _eqDiaQuien(m) || 'Sin anotar', k = n.toLowerCase();
    const x = pv[k] = pv[k] || { nombre: n, n: 0, total: 0, ganancia: 0 };
    x.n++; x.total += Number(m.monto) || 0;
    if (typeof m.gananciaARS === 'number' && !m.sinCosto) x.ganancia += m.gananciaARS;
  });
  out.vend = Object.values(pv).sort((a, b) => (a.nombre === 'Sin anotar') - (b.nombre === 'Sin anotar') || b.total - a.total);
  out.total = ing.reduce((s, m) => s + (Number(m.monto) || 0), 0);
  out.cant = ing.length;
  return out;
}

function renderEquiposDia() {
  const cont = document.getElementById('caja-equipos-dia');
  if (!cont) return;
  _eqDiaEstilos();
  const V = eqDiaVentas(typeof MOVIMIENTOS !== 'undefined' ? MOVIMIENTOS : []);
  // Sin ventas en el día, no ocupa lugar
  if (!V.cant) { cont.innerHTML = ''; cont.style.display = 'none'; return; }
  cont.style.display = '';
  const f = n => (typeof fmt === 'function' ? fmt(n) : '$' + Math.round(n).toLocaleString('es-AR'));
  const e = s => (typeof esc === 'function' ? esc(s) : String(s));
  const dueno = _eqDiaDueno();
  // La plata del día: el empleado sin ese permiso ve cuántos y cuáles, no las
  // sumas (igual que el resto de los totales)
  const verTotal = dueno || typeof tpPuede !== 'function' || tpPuede('totales');
  // Las listas se abren para todos; el precio de cada venta solo en modo
  // dueño (Alan, 09/12: "que se tapen los números, solo se pueden ver con el
  // modo dueño"). Las sumas, como siempre, con el permiso "totales".
  const verListas = true;
  const tapar = typeof cajaTaparMontos === 'function' ? cajaTaparMontos : (x => x);
  const totTab = k => k === 'equipos' ? eqDiaTotales(V.equipos).total : V[k].reduce((s, x) => s + x.precio, 0);
  const tabs = EQD_TABS.filter(([k]) => k === 'vend' ? V.vend.length : V[k].length);
  const tab = tabs.some(([k]) => k === _eqDiaTab) ? _eqDiaTab : tabs[0][0];
  const cuenta = ([k, ic, , uno, varios]) => `${ic} ${V[k].length} ${V[k].length === 1 ? uno : varios}`;

  // Arriba: cuánto de cada cosa (tocar una abre su pestaña)
  const resumen = tabs.filter(([k]) => k !== 'vend').map(t =>
    `<button type="button" class="eqd-res${_eqDiaAbierto && tab === t[0] ? ' on' : ''}"${verListas ? ` onclick="event.stopPropagation();eqDiaVer('${t[0]}')"` : ' disabled'}>${cuenta(t)}${verTotal ? ` <b class="eqd-suma">${f(totTab(t[0]))}</b>` : ''}</button>`).join('');

  const filaHtml = (x, eq) => `
    <div class="eqd-fila">
      <div class="eqd-main">
        <b>${eq ? '📱 ' : ''}${e(x.nombre)}</b>
        <small>${[x.hora, x.metodo, x.vendedor && 'vendió ' + x.vendedor, x.cliente].filter(Boolean).map(e).join(' · ')}${x.saldo ? ' · <i>saldo de una seña</i>' : ''}${x.plan && !x.ahorro ? ` · <i>🤝 en cuotas${x.debe ? ', debe ' + f(x.debe) : ''}</i>` : ''}${x.ahorro ? ` · <i>🐷 plan ahorro, ya pagado ${f(x.pagadoAntes)}</i>` : ''}${x.sena ? ' · <i>seña</i>' : ''}${x.canje ? ` · 🔄 canje ${f(x.canje)}` : ''}</small>
      </div>
      ${eq && x.stockId ? `<button type="button" class="eqd-comp" title="Volver a sacar el comprobante de venta" onclick="event.stopPropagation();eqDiaComprobante('${e(x.stockId)}', ${x.plan ? 0 : Number(x.precio) || 0}, '${e(x.movId || '')}')">🧾 Comprobante</button>` : ''}
      <div class="eqd-plata">
        ${x.ahorro ? '<small>pagado antes</small>' : `<b>${f(x.precio)}</b>`}
        ${dueno && !x.sena && !x.plan ? (x.ganancia !== null ? `<small class="${x.ganancia >= 0 ? 'eqd-gan' : 'eqd-per'}">${x.ganancia >= 0 ? 'gana' : 'pierde'} ${f(Math.abs(x.ganancia))}</small>` : '<small class="eqd-sc">sin costo</small>') : ''}
      </div>
    </div>`;

  let cuerpo = '';
  if (tab === 'vend') {
    const max = Math.max(...V.vend.map(v => v.total), 1);
    cuerpo = V.vend.map(v => `
      <div class="eqd-fila">
        <div class="eqd-main" style="flex:1">
          <b>${e(v.nombre)}</b>
          <small>${v.n} venta${v.n === 1 ? '' : 's'}${dueno && v.ganancia ? ` · <span class="eqd-gan">gana <span class="eqd-suma">${f(v.ganancia)}</span></span>` : ''}</small>
          ${verTotal ? `<div class="eqd-barra"><i style="width:${Math.max(3, Math.round(v.total / max * 100))}%"></i></div>` : ''}
        </div>
        ${verTotal ? `<div class="eqd-plata"><b class="eqd-suma">${f(v.total)}</b></div>` : ''}
      </div>`).join('')
      + (V.vend.some(v => v.nombre === 'Sin anotar') ? '<div class="eqd-tot"><small>"Sin anotar": cobros donde no se tocó quién vendió.</small></div>' : '');
  } else {
    cuerpo = V[tab].map(x => filaHtml(x, tab === 'equipos')).join('');
    if (tab === 'equipos') {
      const t = eqDiaTotales(V.equipos);
      if (dueno && V.equipos.length > 1) cuerpo += `<div class="eqd-tot">Ganancia de los equipos: <b class="eqd-suma">${f(t.ganancia)}</b>${t.sinCosto ? ` <small>(${t.sinCosto} sin costo cargado, no cuenta${t.sinCosto === 1 ? '' : 'n'})</small>` : ''}</div>`;
    }
  }

  cont.innerHTML = `
    <button type="button" class="eqd-cab"${verListas ? ' onclick="eqDiaToggle()"' : ''}>
      <span>🧾 <b>Ventas del día</b> <small class="eqd-n">${V.cant}</small></span>
      <span class="eqd-cab-der">${verTotal ? `<b class="eqd-suma">${f(V.total)}</b> ` : ''}${verListas ? (_eqDiaAbierto ? '▲' : '▼') : ''}</span>
    </button>
    ${_eqDiaAbierto ? '' : `<div class="eqd-resumen">${resumen}</div>`}
    ${_eqDiaAbierto ? `
      <div class="eqd-tabs" style="grid-template-columns:repeat(${tabs.length},1fr)">${tabs.map(([k, ic, nom]) => `<button type="button" class="eqd-tab${k === tab ? ' on' : ''}" onclick="eqDiaVer('${k}')"><span>${ic}${k === 'vend' ? '' : ` <b>${V[k].length}</b>`}</span><small>${nom}</small></button>`).join('')}</div>
      <div class="eqd-lista">${tapar(cuerpo)}</div>` : ''}`;
}

function _eqDiaEstilos() {
  if (document.getElementById('eqd-css')) return;
  const s = document.createElement('style');
  s.id = 'eqd-css';
  // Desde acá porque el CSS se sirve del caché
  s.textContent = `
  #caja-equipos-dia { margin: 10px 0; border-radius: 14px; border: 1px solid var(--border, rgba(128,128,128,.3));
    background: var(--card, #fff); overflow: hidden; }
  .eqd-cab { width: 100%; display: flex; justify-content: space-between; align-items: center; gap: 10px;
    padding: 12px 14px; border: 0; background: transparent; color: inherit; font-size: 15px; cursor: pointer; text-align: left; }
  .eqd-cab-der { white-space: nowrap; }
  .eqd-lista { padding: 4px 14px 10px; }
  .eqd-fila { display: flex; justify-content: space-between; gap: 10px; padding: 9px 0; border-bottom: 1px dashed var(--border, rgba(128,128,128,.25)); }
  .eqd-fila:last-of-type { border-bottom: 0; }
  .eqd-main { min-width: 0; flex: 1; }
  .eqd-comp { flex: none; align-self: center; border: 1px solid var(--border, rgba(128,128,128,.35)); background: transparent; color: inherit; border-radius: 10px; padding: 6px 9px; font: inherit; font-size: 12px; font-weight: 700; cursor: pointer; white-space: nowrap; }
  .eqd-main b { display: block; font-size: 14px; }
  .eqd-main small, .eqd-plata small { display: block; font-size: 12px; opacity: .75; }
  .eqd-plata { text-align: right; white-space: nowrap; }
  .eqd-gan { color: #10b981; opacity: 1 !important; font-weight: 700; }
  .eqd-per { color: #ef4444; opacity: 1 !important; font-weight: 700; }
  .eqd-sc { color: #f59e0b; opacity: 1 !important; }
  .eqd-tot { padding-top: 8px; font-size: 13px; }
  .eqd-n { display: inline-block; min-width: 20px; padding: 1px 7px; border-radius: 999px; background: var(--bg1, rgba(128,128,128,.15)); font-size: 12px; font-weight: 700; text-align: center; }
  .eqd-resumen { display: flex; flex-wrap: wrap; gap: 6px; padding: 0 14px 12px; }
  .eqd-res { flex: none; border: 1px solid var(--border, rgba(128,128,128,.3)); background: transparent; color: inherit; border-radius: 999px; padding: 6px 11px; font: inherit; font-size: 13px; cursor: pointer; white-space: nowrap; }
  .eqd-res:disabled { cursor: default; opacity: 1; color: inherit; }
  .eqd-res.on { border-color: #C8965A; background: rgba(200,150,90,.12); }
  .eqd-tabs { display: grid; gap: 2px; padding: 6px 8px 0; border-top: 1px solid var(--border, rgba(128,128,128,.3)); }
  .eqd-tab { min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 1px; border: 0; background: transparent; color: inherit; opacity: .6; padding: 6px 2px 7px; border-bottom: 2px solid transparent; font: inherit; font-size: 15px; cursor: pointer; }
  .eqd-tab.on { opacity: 1; border-bottom-color: #C8965A; }
  .eqd-tab small { font-size: 11px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
  .eqd-barra { height: 5px; border-radius: 4px; background: var(--bg1, rgba(128,128,128,.15)); margin-top: 5px; overflow: hidden; }
  .eqd-barra i { display: block; height: 100%; background: #C8965A; }`;
  document.head.appendChild(s);
}


// 🧾 El comprobante A5 de un equipo vendido hoy. Con el precio del
// movimiento, por si es una venta de antes de que se guardara el comprobante
// entero (el precio del equipo en el stock puede no ser el cobrado).
// Alan (24/12): que deje elegir A5 o ticket (con el movimiento, sale la barra
// de comprobante-venta.js; sin él, el A5 como antes).
function eqDiaComprobante(stockId, precio, movId) {
  const mov = movId && typeof MOVIMIENTOS !== 'undefined' ? MOVIMIENTOS.find(m => m.id === movId) : null;
  if (mov && typeof ofrecerComprobanteEquipo === 'function') {
    ofrecerComprobanteEquipo({ stockId, movId, mov, reimprimir: precio > 0 ? { precio } : true });
    return;
  }
  if (typeof reimprimirVentaA5 !== 'function') { if (typeof toast === 'function') toast('No se pudo abrir el comprobante', 'error'); return; }
  reimprimirVentaA5(stockId, precio > 0 ? { precio } : null);
}
