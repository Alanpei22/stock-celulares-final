// ══════════════════════════════════════════════════════════════
//  📅 INFORME ANUAL (solo el dueño)
// ══════════════════════════════════════════════════════════════
// Alan (06/12): "¿podés pasarme un informe anual del negocio, basándose en
// las estadísticas que hay en la app?". El "Reporte financiero" ya daba los
// totales de un período, pero no cómo vino cada mes, qué rubro tira, quién
// vende, qué se vende más ni qué días y horas se trabaja más. Esto sale de
// la caja del año (caja_movimientos): una sola fuente, la misma plata que se
// cobró.
//
// Cupo de Firebase: un año son miles de movimientos. Se leen mes por mes
// (con aviso de en qué mes va) y el resumen queda guardado EN ESTA COMPU
// (localStorage): volver a abrirlo no lee nada. No se guarda en Firestore
// porque config/ lo leen también los empleados.
'use strict';

const IA_RETIRO = 'Retiro dueño';
const IA_MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const IA_DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const IA_RUBROS = [['equipos', '📱 Equipos'], ['repar', '🔧 Reparaciones'], ['acces', '🎧 Accesorios'], ['otros', '💵 Otros']];
const IA_LS = a => 'tpInformeAnual_' + a;

// De qué rubro es (la misma cuenta que "Ventas por vendedor" y "Ventas del día")
function _iaRubro(m) {
  if (typeof cvRubro === 'function') return cvRubro(m);
  const items = Array.isArray(m.items) ? m.items : [];
  if (m.stockId || m.categoria === 'Venta equipo' || m.senaTipo === 'venta' || items.some(i => i && i.source === 'equipo')) return 'equipos';
  if (m.repairId || m.categoria === 'Reparación' || m.categoria === 'Seña' || items.some(i => i && i.source === 'repair')) return 'repar';
  return items.length ? 'acces' : 'otros';
}

// "Venta: Apple iPhone 13 128GB · IMEI 35… + Funda" → "Apple iPhone 13 128GB"
function _iaNombreEquipo(m) {
  return String(m.itemNombre || m.descripcion || '').replace(/^Venta:\s*/i, '').split(' · ')[0].split(' (saldo')[0].split(' + ')[0].trim();
}

// Hora de Argentina (UTC−3 todo el año) de un createdAt ISO
function _iaHora(iso) {
  const d = new Date(iso || '');
  return isNaN(d) ? null : (d.getUTCHours() + 21) % 24;
}

// Movimientos del año → el resumen. Pura: no lee nada (la prueba la usa sola).
function informeAnualCalcular(movs, anio) {
  const r = {
    anio: Number(anio), desde: null, hasta: null, n: 0, ingresos: 0, gastos: 0, retiros: 0, ganancia: 0, sinCosto: 0,
    meses: IA_MESES.map(() => ({ ing: 0, gas: 0, ret: 0, gan: 0, n: 0 })),
    rubros: {}, metodos: {}, catGastos: {}, vendedores: {}, productos: {},
    dias: IA_DIAS.map(() => ({ total: 0, n: 0, fechas: 0 })), horas: Array.from({ length: 24 }, () => ({ total: 0, n: 0 })),
  };
  const fechasPorDia = IA_DIAS.map(() => new Set());
  (movs || []).forEach(m => {
    if (!m || !m.fecha || String(m.fecha).slice(0, 4) !== String(anio)) return;
    const f = String(m.fecha).slice(0, 10), mes = Number(f.slice(5, 7)) - 1;
    if (!(mes >= 0 && mes < 12)) return;
    if (!r.desde || f < r.desde) r.desde = f;
    if (!r.hasta || f > r.hasta) r.hasta = f;
    const monto = Number(m.monto) || 0;
    if (m.tipo === 'egreso') {
      if (m.categoria === IA_RETIRO) { r.retiros += monto; r.meses[mes].ret += monto; }
      else {
        r.gastos += monto; r.meses[mes].gas += monto;
        const c = m.categoria || 'Otros'; r.catGastos[c] = (r.catGastos[c] || 0) + monto;
      }
      return;
    }
    if (m.tipo !== 'ingreso') return;
    r.n++; r.ingresos += monto; r.meses[mes].ing += monto; r.meses[mes].n++;
    const gan = typeof m.gananciaARS === 'number' ? m.gananciaARS : null;
    if (gan !== null) { r.ganancia += gan; r.meses[mes].gan += gan; }
    if (!m.esSena && (gan === null || m.sinCosto)) r.sinCosto++;
    // Rubro
    const rb = _iaRubro(m), x = r.rubros[rb] = r.rubros[rb] || { n: 0, total: 0, gan: 0 };
    x.n++; x.total += monto; if (gan !== null) x.gan += gan;
    // Forma de pago (con varios pagos, cada uno a lo suyo)
    if (Array.isArray(m.pagos) && m.pagos.length) m.pagos.forEach(p => { r.metodos[p.metodo] = (r.metodos[p.metodo] || 0) + (Number(p.monto) || 0); });
    else {
      const m2 = Number(m.monto2) || 0, met = m.metodoPago || 'Efectivo';
      r.metodos[met] = (r.metodos[met] || 0) + (monto - (m.metodoPago2 && m2 > 0 ? m2 : 0));
      if (m.metodoPago2 && m2 > 0) r.metodos[m.metodoPago2] = (r.metodos[m.metodoPago2] || 0) + m2;
    }
    // Quién vendió (se anota desde el 27/11)
    const quien = String(m.vendidoPor || (m.canal === 'online' ? m.vendedorOnline : '') || '').trim();
    if (quien) {
      const k = quien.toLowerCase(), v = r.vendedores[k] = r.vendedores[k] || { nombre: quien, n: 0, total: 0, gan: 0 };
      v.n++; v.total += monto; if (gan !== null) v.gan += gan;
    }
    // Lo más vendido: los productos del carrito y los equipos (las
    // reparaciones son servicios: van en su rubro, no acá)
    const sumar = (nombre, cant, plata) => {
      const n = String(nombre || '').trim(); if (!n) return;
      const k = n.toLowerCase(), p = r.productos[k] = r.productos[k] || { nombre: n, n: 0, total: 0 };
      p.n += cant; p.total += plata;
    };
    const items = Array.isArray(m.items) ? m.items.filter(i => i && i.source !== 'repair') : [];
    if (items.length) items.forEach(i => { const q = Math.max(1, Number(i.qty) || 1); sumar(i.nombre, q, (Number(i.precioUnit) || 0) * q); });
    else if (rb === 'equipos' && !m.esSena) sumar(_iaNombreEquipo(m), 1, Number(m.montoEquipo) || monto);
    // Días y horas
    const [y, mm, dd] = f.split('-').map(Number), dia = new Date(y, mm - 1, dd).getDay();
    r.dias[dia].total += monto; r.dias[dia].n++; fechasPorDia[dia].add(f);
    const h = _iaHora(m.createdAt);
    if (h !== null) { r.horas[h].total += monto; r.horas[h].n++; }
  });
  fechasPorDia.forEach((s, i) => { r.dias[i].fechas = s.size; });
  // Lo más vendido: solo los 15 de más plata (para que el resumen guardado pese poco)
  r.productos = Object.values(r.productos).sort((a, b) => b.total - a.total).slice(0, 15);
  r.vendedores = Object.values(r.vendedores).sort((a, b) => b.total - a.total);
  r.calculado = new Date().toISOString();
  return r;
}

// Las conclusiones que se pueden sacar solas de los números
function informeAnualConclusiones(r, anterior) {
  const $ = n => '$' + Math.round(n).toLocaleString('es-AR');
  const out = [];
  const conDatos = r.meses.map((m, i) => ({ ...m, i })).filter(m => m.n > 0);
  if (!conDatos.length) return ['Todavía no hay ventas cargadas en la caja para ese año.'];
  // El mes en curso está a medias: no compite por "peor mes"
  const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
  const mesActual = hoy.slice(0, 4) === String(r.anio) ? Number(hoy.slice(5, 7)) - 1 : -1;
  const completos = conDatos.filter(m => m.i !== mesActual);
  const mejor = conDatos.reduce((a, b) => (b.ing > a.ing ? b : a));
  out.push(`El mejor mes fue <b>${IA_MESES[mejor.i]}</b>, con ${$(mejor.ing)} vendidos.`);
  if (completos.length > 1) {
    const peor = completos.reduce((a, b) => (b.ing < a.ing ? b : a));
    out.push(`El más flojo fue <b>${IA_MESES[peor.i]}</b> (${$(peor.ing)}).`);
  }
  if (completos.length) out.push(`En promedio se vendieron <b>${$(completos.reduce((s, m) => s + m.ing, 0) / completos.length)} por mes</b>${mesActual >= 0 && conDatos.some(m => m.i === mesActual) ? ` (sin contar ${IA_MESES[mesActual].toLowerCase()}, que está en curso)` : ''}.`);
  const rubros = IA_RUBROS.filter(([k]) => r.rubros[k]).map(([k, t]) => ({ k, t, ...r.rubros[k] })).sort((a, b) => b.total - a.total);
  if (rubros.length && r.ingresos > 0) out.push(`Lo que más plata trajo: <b>${rubros[0].t.replace(/^\S+\s/, '')}</b>, el ${Math.round(rubros[0].total / r.ingresos * 100)}% de lo vendido.`);
  const dias = r.dias.map((d, i) => ({ ...d, i, prom: d.fechas ? d.total / d.fechas : 0 })).filter(d => d.fechas >= 4);
  if (dias.length > 1) {
    const fuerte = dias.reduce((a, b) => (b.prom > a.prom ? b : a)), flojo = dias.reduce((a, b) => (b.prom < a.prom ? b : a));
    out.push(`El día más fuerte es el <b>${IA_DIAS[fuerte.i].toLowerCase()}</b> (${$(fuerte.prom)} de promedio) y el más flojo el <b>${IA_DIAS[flojo.i].toLowerCase()}</b> (${$(flojo.prom)}).`);
  }
  const hp = r.horas.map((h, i) => ({ ...h, i })).filter(h => h.n > 0);
  if (hp.length) { const pico = hp.reduce((a, b) => (b.n > a.n ? b : a)); out.push(`La hora con más ventas es de <b>${pico.i} a ${pico.i + 1} hs</b>.`); }
  if (r.n) {
    const pct = Math.round(r.sinCosto / r.n * 100);
    if (pct >= 15) out.push(`⚠️ El ${pct}% de las ventas no tiene el costo cargado: la ganancia real es más de lo que dice acá. Cargar el costo al dar de alta cada equipo y producto mejora este número.`);
  }
  if (anterior && anterior.ingresos > 0) {
    const v = Math.round((r.ingresos / anterior.ingresos - 1) * 100);
    out.push(`Contra ${anterior.anio}: ${v >= 0 ? '+' : ''}${v}% en lo vendido (en pesos de cada momento, sin ajustar por inflación).`);
  }
  return out;
}

// El informe en una página para imprimir o guardar en PDF
function informeAnualHtml(r, anterior) {
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const $ = n => (n < 0 ? '-$' : '$') + Math.abs(Math.round(n)).toLocaleString('es-AR');
  const pct = (a, b) => (b > 0 ? Math.round(a / b * 100) + '%' : '—');
  const fecha = s => (s ? s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4) : '');
  const logo = (typeof location !== 'undefined' ? location.origin : '') + '/marca/logo-techpoint.png';
  const resultado = r.ingresos - r.gastos;
  const maxMes = Math.max(1, ...r.meses.map(m => m.ing));
  const barra = (v, max, color) => `<div class="bar"><i style="width:${Math.max(v > 0 ? 1.5 : 0, Math.round(v / max * 100))}%;background:${color}"></i></div>`;
  const tabla = (cabeza, filas) => `<table><thead><tr>${cabeza.map((c, i) => `<th${i ? ' class="num"' : ''}>${c}</th>`).join('')}</tr></thead><tbody>${filas.join('')}</tbody></table>`;
  const rubros = IA_RUBROS.filter(([k]) => r.rubros[k]);
  const metodos = Object.entries(r.metodos).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const totMet = metodos.reduce((s, [, v]) => s + v, 0);
  const gastos = Object.entries(r.catGastos).sort((a, b) => b[1] - a[1]);
  const diasOrden = [1, 2, 3, 4, 5, 6, 0];
  const maxDia = Math.max(1, ...r.dias.map(d => (d.fechas ? d.total / d.fechas : 0)));
  const horas = r.horas.map((h, i) => ({ ...h, i })).filter(h => h.n > 0);
  const maxHora = Math.max(1, ...horas.map(h => h.n));
  const concl = informeAnualConclusiones(r, anterior);
  const enCurso = r.hasta && r.hasta.slice(0, 4) === String(r.anio) && r.hasta < `${r.anio}-12-31`;

  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Informe anual ${r.anio} · TechPoint</title>
<link href="https://fonts.googleapis.com/css2?family=Titan+One&display=swap" rel="stylesheet">
<style>
@page { margin: 12mm; }
* { box-sizing: border-box; }
/* Letra del sistema para el texto: con una de Google, el PDF para Telegram
   medía la página con una letra y la dibujaba con otra, y los títulos
   quedaban solos al pie de la hoja. */
body { font-family: Arial, 'Helvetica Neue', Helvetica, sans-serif; color: #2a1b36; margin: 0 auto; max-width: 820px; padding: 18px; font-size: 12.5px; line-height: 1.45; }
.tapa { display: flex; align-items: center; gap: 18px; border-bottom: 4px solid #3a1e4a; padding-bottom: 12px; }
.tapa img { width: 120px; }
.tapa h1 { font-family: 'Titan One', sans-serif; font-weight: 400; font-size: 34px; margin: 0; color: #f7c641; -webkit-text-stroke: 5px #3a1e4a; paint-order: stroke fill; text-shadow: 3px 3px 0 #3a1e4a; }
.tapa p { margin: 4px 0 0; color: #6b5a78; }
.btns { margin: 12px 0; display: flex; gap: 8px; }
.btns { flex-wrap: wrap; }
.btns button:disabled { opacity: .7; cursor: default; }
.btns button { font: inherit; font-weight: 700; padding: 8px 16px; border-radius: 10px; border: 2px solid #3a1e4a; background: #f7c641; color: #3a1e4a; cursor: pointer; }
.hero { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin: 14px 0; }
.card { border: 1.5px solid #e6dcef; border-radius: 12px; padding: 10px 12px; }
.card.hl { background: #3a1e4a; color: #fff; border-color: #3a1e4a; }
.card small { display: block; font-size: 10px; text-transform: uppercase; letter-spacing: .06em; opacity: .75; font-weight: 700; }
.card b { display: block; font-size: 19px; font-weight: 800; margin-top: 2px; }
.card span { font-size: 11px; opacity: .75; }
h2 { font-size: 16px; margin: 22px 0 8px; padding-bottom: 4px; border-bottom: 2px solid #f7c641; color: #3a1e4a; page-break-after: avoid; }
table { width: 100%; border-collapse: collapse; page-break-inside: avoid; }
th { font-size: 10px; text-transform: uppercase; color: #8e6bb5; text-align: left; padding: 4px 6px; border-bottom: 1.5px solid #e6dcef; }
td { padding: 4px 6px; border-bottom: 1px solid #f3eef7; vertical-align: middle; }
.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.bar { height: 9px; background: #f3eef7; border-radius: 5px; overflow: hidden; min-width: 80px; }
.bar i { display: block; height: 100%; border-radius: 5px; }
.pos { color: #059669; } .neg { color: #dc2626; }
ul.concl { margin: 0; padding-left: 18px; } ul.concl li { margin: 4px 0; }
.nota { font-size: 10.5px; color: #8a7b96; margin: 6px 0; }
.pie { margin-top: 24px; padding-top: 10px; border-top: 1px dashed #d8cce3; text-align: center; font-size: 10px; color: #8a7b96; }
.sec { break-inside: avoid; page-break-inside: avoid; }
.dos { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; }
@media print { .btns { display: none; } body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
@media (max-width: 640px) { .hero { grid-template-columns: 1fr 1fr; } .dos { grid-template-columns: 1fr; } }
</style></head><body>
<main id="ia-doc">
<div class="tapa"><img src="${logo}" alt=""><div>
  <h1>Informe anual ${r.anio}</h1>
  <p>${r.desde ? `Del ${fecha(r.desde)} al ${fecha(r.hasta)}${enCurso ? ' · <b>año en curso</b>' : ''}` : 'Sin movimientos'} · Calculado el ${new Date(r.calculado).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</p>
</div></div>
<div class="btns"><button onclick="window.print()">🖨️ Imprimir / guardar PDF</button>
  <button id="ia-tg" onclick="if (window.opener && window.opener.informeAnualTelegram) window.opener.informeAnualTelegram(window, ${r.anio}); else alert('Abrí el informe desde la caja para mandarlo a Telegram.')">📲 Mandar PDF a Telegram</button></div>

<div class="hero">
  <div class="card"><small>Vendido</small><b class="pos">${$(r.ingresos)}</b><span>${r.n.toLocaleString('es-AR')} ventas · promedio ${$(r.n ? r.ingresos / r.n : 0)}</span></div>
  <div class="card"><small>Gastos</small><b class="neg">${$(r.gastos)}</b><span>sin contar retiros</span></div>
  <div class="card hl"><small>Resultado de caja</small><b>${$(resultado)}</b><span>vendido − gastos</span></div>
  <div class="card"><small>Ganancia registrada</small><b>${$(r.ganancia)}</b><span>de lo que tiene costo cargado</span></div>
</div>
${r.retiros ? `<p class="nota">Retiros del dueño en el año: <b>${$(r.retiros)}</b> (no son gastos: es plata del resultado que te llevaste).</p>` : ''}

<div class="sec"><h2>💡 Conclusiones</h2>
<ul class="concl">${concl.map(c => `<li>${c}</li>`).join('')}</ul></div>

<div class="sec"><h2>📆 Mes por mes</h2>
${tabla(['Mes', 'Vendido', '', 'Ventas', 'Gastos', 'Resultado', 'Ganancia'], r.meses.map((m, i) => m.n || m.gas ? `<tr><td>${IA_MESES[i]}</td><td class="num">${$(m.ing)}</td><td style="width:26%">${barra(m.ing, maxMes, '#f7c641')}</td><td class="num">${m.n}</td><td class="num">${$(m.gas)}</td><td class="num ${m.ing - m.gas >= 0 ? 'pos' : 'neg'}">${$(m.ing - m.gas)}</td><td class="num">${$(m.gan)}</td></tr>` : '').filter(Boolean))}
<p class="nota">Los montos son en pesos de cada mes, sin ajustar por inflación: parte de la suba de mes a mes es inflación.</p></div>

<div class="sec"><h2>🧾 Por rubro</h2>
${tabla(['Rubro', 'Vendido', '% del total', 'Ventas', 'Ganancia'], rubros.map(([k, t]) => `<tr><td>${t}</td><td class="num">${$(r.rubros[k].total)}</td><td class="num">${pct(r.rubros[k].total, r.ingresos)}</td><td class="num">${r.rubros[k].n.toLocaleString('es-AR')}</td><td class="num">${$(r.rubros[k].gan)}</td></tr>`))}</div>

<div class="dos sec">
<div><h2>💳 Formas de pago</h2>
${tabla(['Forma', 'Total', '%'], metodos.map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${$(v)}</td><td class="num">${pct(v, totMet)}</td></tr>`))}</div>
<div><h2>💸 En qué se gastó</h2>
${tabla(['Categoría', 'Total', '%'], gastos.slice(0, 10).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${$(v)}</td><td class="num">${pct(v, r.gastos)}</td></tr>`))}
${gastos.length > 10 ? `<p class="nota">Y ${gastos.length - 10} categorías más.</p>` : ''}</div>
</div>

<div class="sec"><h2>🏆 Lo más vendido</h2>
${r.productos.length ? tabla(['Producto / equipo', 'Unidades', 'Vendido'], r.productos.map(p => `<tr><td>${esc(p.nombre)}</td><td class="num">${p.n}</td><td class="num">${$(p.total)}</td></tr>`)) : '<p class="nota">Sin productos con detalle en las ventas.</p>'}</div>

${r.vendedores.length ? `<div class="sec"><h2>🧑‍💼 Vendedores</h2>
${tabla(['Quién', 'Vendido', 'Ventas', 'Ganancia'], r.vendedores.map(v => `<tr><td>${esc(v.nombre)}</td><td class="num">${$(v.total)}</td><td class="num">${v.n}</td><td class="num">${$(v.gan)}</td></tr>`))}
<p class="nota">Quién vendió se anota desde el 27/11: lo de antes no tiene vendedor.</p></div>` : ''}

<div class="dos sec">
<div><h2>📅 Días de la semana</h2>
${tabla(['Día', 'Promedio por día', ''], diasOrden.filter(i => r.dias[i].fechas).map(i => { const p = r.dias[i].total / r.dias[i].fechas; return `<tr><td>${IA_DIAS[i]}</td><td class="num">${$(p)}</td><td style="width:40%">${barra(p, maxDia, '#8e6bb5')}</td></tr>`; }))}</div>
<div><h2>🕐 Horarios</h2>
${tabla(['Hora', 'Ventas', ''], horas.map(h => `<tr><td>${h.i}–${h.i + 1} hs</td><td class="num">${h.n.toLocaleString('es-AR')}</td><td style="width:40%">${barra(h.n, maxHora, '#e14b3b')}</td></tr>`))}</div>
</div>

<div class="pie">TechPoint · Informe anual ${r.anio} · sale de la caja de la app · documento interno</div>
</main>
</body></html>`;
}

// ── En pantalla ───────────────────────────────────────────────
function _iaGuardado(anio) {
  try { const r = JSON.parse(localStorage.getItem(IA_LS(anio)) || 'null'); return r && r.anio === Number(anio) ? r : null; } catch (e) { return null; }
}

function informeAnualAbrir() {
  const dueno = (typeof _cajaIsOwner !== 'undefined' && _cajaIsOwner) || (typeof tpEsDueno === 'function' && tpEsDueno());
  if (!dueno) { if (typeof toast === 'function') toast('El informe anual es solo del dueño', 'error'); return; }
  if (typeof closeSheet === 'function') closeSheet();
  document.getElementById('ia-modal')?.remove();
  const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
  const anioHoy = Number(hoy.slice(0, 4));
  const m = document.createElement('div');
  m.id = 'ia-modal';
  m.className = 'modal-overlay';
  m.innerHTML = `<div class="modal-card form-card" style="max-width:460px">
    <div class="modal-header"><h3>📅 Informe anual</h3><button class="modal-close" onclick="document.getElementById('ia-modal').remove()">✕</button></div>
    <div class="modal-body" style="gap:10px">
      <label class="fl">Año</label>
      <select id="ia-anio" class="fi" onchange="_iaPintarEstado()">${[anioHoy, anioHoy - 1, anioHoy - 2].map(a => `<option value="${a}">${a}${a === anioHoy ? ' (en curso)' : ''}</option>`).join('')}</select>
      <div id="ia-estado" style="font-size:13px;color:var(--text2)"></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button type="button" class="btn-primary" id="ia-ver" onclick="informeAnualGenerar(false)">Ver informe</button>
        <button type="button" class="btn-secondary" id="ia-recalc" onclick="informeAnualGenerar(true)">🔄 Volver a calcular</button>
      </div>
      <p style="font-size:12px;color:var(--text2);margin:0">Sale de la caja del año: lo vendido, los gastos, los rubros, quién vendió y los días y horas más fuertes. Para calcularlo se leen todos los movimientos del año (tarda un poco y usa parte del cupo diario de Firebase); después queda guardado en esta compu.</p>
    </div></div>`;
  m.addEventListener('click', e => { if (e.target === m) m.remove(); });
  document.body.appendChild(m);
  _iaPintarEstado();
}

function _iaPintarEstado() {
  const anio = document.getElementById('ia-anio')?.value;
  const r = _iaGuardado(anio);
  const box = document.getElementById('ia-estado');
  const ver = document.getElementById('ia-ver'), rec = document.getElementById('ia-recalc');
  if (!box) return;
  box.innerHTML = r
    ? `✅ Calculado el ${new Date(r.calculado).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} en esta compu.`
    : 'Todavía no se calculó en esta compu.';
  if (ver) ver.textContent = r ? 'Ver informe' : 'Calcular y ver';
  if (rec) rec.style.display = r ? '' : 'none';
}

async function informeAnualGenerar(recalcular) {
  const anio = Number(document.getElementById('ia-anio')?.value);
  if (!anio) return;
  // La ventana se abre YA, en el toque: si se abre después de leer, Chrome la bloquea
  const w = window.open('', '_blank');
  if (!w) { alert('Habilitá las ventanas emergentes (popups) para ver el informe.\nAjustes del navegador → Permitir popups de este sitio.'); return; }
  const aviso = t => { try { w.document.body.innerHTML = `<p style="font-family:sans-serif;padding:30px;font-size:18px">⏳ ${t}</p>`; } catch (e) {} };
  w.document.write('<!DOCTYPE html><html><head><meta charset="utf-8"><title>Informe anual</title></head><body></body></html>');
  aviso('Preparando el informe…');
  let r = recalcular ? null : _iaGuardado(anio);
  try {
    if (!r) {
      const movs = [];
      const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
      // Mes por mes: el aviso dice por dónde va (y si se corta, se sabe dónde)
      for (let mes = 1; mes <= 12; mes++) {
        const ini = `${anio}-${String(mes).padStart(2, '0')}-01`;
        if (ini > hoy) break;
        aviso(`Leyendo ${IA_MESES[mes - 1].toLowerCase()} ${anio}… (${movs.length.toLocaleString('es-AR')} movimientos hasta ahora)`);
        const fin = `${anio}-${String(mes).padStart(2, '0')}-31`;
        const snap = await db.collection('caja_movimientos').where('fecha', '>=', ini).where('fecha', '<=', fin).get();
        if (typeof cupoContar === 'function') cupoContar('caja (informe anual)', snap.size);
        snap.docs.forEach(d => movs.push(d.data()));
      }
      aviso('Haciendo las cuentas…');
      r = informeAnualCalcular(movs, anio);
      try { localStorage.setItem(IA_LS(anio), JSON.stringify(r)); } catch (e) { /* sin lugar: igual se muestra */ }
    }
    const html = informeAnualHtml(r, _iaGuardado(anio - 1));
    w.document.open(); w.document.write(html); w.document.close();
    _iaPintarEstado();
  } catch (e) {
    console.error('informe anual:', e);
    aviso('❌ No se pudo leer la caja (¿sin señal?). Cerrá esta ventana y probá de nuevo.');
  }
}

// ── 📲 El informe en PDF, por Telegram ─────────────────────────
// Alan (06/12): "¿podés poner para que mande un archivo PDF por Telegram?".
// El PDF se arma en el navegador con html2pdf (vendor/, se carga recién al
// tocar el botón: pesa ~900 KB) a partir de la misma página del informe, y
// se manda por /api/telegram-notify al chat del dueño (el mismo de los
// avisos). Lo hace esta pantalla (la de la caja) porque acá está la sesión.
const IA_H2P = '/vendor/html2pdf.bundle.min.js';
function _iaCargarH2P(win) {
  if (win.html2pdf) return Promise.resolve();
  return new Promise((ok, mal) => {
    const sc = win.document.createElement('script');
    sc.src = location.origin + IA_H2P;
    sc.onload = () => ok(); sc.onerror = () => mal(new Error('no cargó el armador de PDF (¿sin señal?)'));
    win.document.head.appendChild(sc);
  });
}
// Las páginas las arma esta función, no html2pdf: html2pdf decidía bien
// dónde cortar pero después rebanaba la "foto" de la página corrida, y los
// títulos quedaban solos al pie de la hoja con su tabla en la siguiente. Acá
// cada sección entra entera en una hoja A4 (si no entra, empieza hoja nueva)
// y a html2pdf se le pasa una hoja por vez: no tiene nada que cortar.
const IA_HOJA = { w: 733, h: 1040 };   // A4 menos los márgenes (8/8/10 mm), en px de pantalla
async function _iaPdfPorPaginas(win, nombre) {
  const doc = win.document, main = doc.getElementById('ia-doc') || doc.body;
  const caja = doc.createElement('div');
  caja.style.cssText = `position:absolute;left:-10000px;top:0;width:${IA_HOJA.w}px`;
  doc.body.appendChild(caja);
  const hojas = [];
  const nueva = () => { const h = doc.createElement('div'); h.style.cssText = `width:${IA_HOJA.w}px;display:flow-root`; caja.appendChild(h); hojas.push(h); return h; };
  let hoja = nueva();
  try {
    for (const b of [...main.children].filter(el => !el.classList.contains('btns'))) {
      const c = b.cloneNode(true);
      hoja.appendChild(c);
      if (hoja.getBoundingClientRect().height > IA_HOJA.h && hoja.children.length > 1) { hoja.removeChild(c); hoja = nueva(); hoja.appendChild(c); }
    }
    // Las opciones se crean DENTRO de la ventana del informe (con su JSON):
    // html2pdf corre allá y una lista armada en esta ventana no le parece una
    // lista ("Invalid margin array").
    const opts = win.JSON.parse(JSON.stringify({
      margin: [8, 8, 10, 8], filename: nombre,
      image: { type: 'jpeg', quality: 0.85 },
      html2canvas: { scale: 1.6, useCORS: true },
      jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
    }));
    let wk = win.html2pdf().set(opts).from(hojas[0]).toPdf();
    hojas.slice(1).forEach(h => { wk = wk.get('pdf').then(pdf => { pdf.addPage(); }).from(h).toContainer().toCanvas().toPdf(); });
    return await wk.outputPdf('datauristring');
  } finally { caja.remove(); }
}

async function informeAnualTelegram(win, anio) {
  const btn = win && win.document && win.document.getElementById('ia-tg');
  if (!btn || btn.disabled) return;
  const est = t => { btn.textContent = t; };
  btn.disabled = true;
  try {
    est('⏳ Armando el PDF…');
    await _iaCargarH2P(win);
    const nombre = `informe-anual-${anio}-techpoint.pdf`;
    const uri = await _iaPdfPorPaginas(win, nombre);
    const b64 = String(uri).split(',')[1] || '';
    if (!b64) throw new Error('no se pudo armar el PDF');
    if (b64.length > 4200000) throw new Error('el PDF quedó muy pesado');
    est('⏳ Mandando a Telegram…');
    const res = await apiFetch('/api/telegram-notify', { method: 'POST',
      body: JSON.stringify({ documento: b64, nombre, caption: `📅 <b>Informe anual ${anio}</b> · TechPoint` }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || !j.ok) throw new Error(j.error || (j.skipped ? 'Telegram no está configurado' : 'HTTP ' + res.status));
    est('✅ Mandado a Telegram');
  } catch (e) {
    console.error('informe anual → telegram:', e);
    est('❌ No se pudo: ' + (e.message || 'error') + ' · tocá para reintentar');
    btn.disabled = false;
  }
}
