// ══════════════════════════════════════════════════════════════
//  comprobante-venta.js — Ticket de venta (58mm, no fiscal)
//  ─────────────────────────────────────────────────────────────
//  Al confirmar una venta en la caja aparece abajo "¿Comprobante?" con
//  Imprimir / WhatsApp / No. Se pregunta y no sale solo: muchos clientes no
//  lo quieren y el rollo cuesta plata.
//
//  Es un COMPROBANTE, no una factura: lleva "Documento no válido como
//  factura". La factura electrónica (ARCA) es otra cosa y va aparte (ver
//  tools/factura-arca.md).
//
//  El número sale de un contador propio (config/ventasMeta.nextComprobante) y
//  se le asigna a la venta recién cuando se pide el comprobante: una venta sin
//  comprobante no gasta número, y reimprimir uno ya numerado no lo cambia.
//
//  Se imprime en la impresora de tickets de QZ Tray (🖨️ Impresión directa →
//  tickets). Sin QZ, por el diálogo de Chrome, con la página del largo justo.
// ══════════════════════════════════════════════════════════════
'use strict';

function _cvEsc(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function _cvPlata(n) { return '$' + Math.round(Number(n) || 0).toLocaleString('es-AR'); }
function _cvNro(n) { return String(n).padStart(6, '0'); }

// Los renglones del ticket: los productos del carrito, o la venta suelta como
// un solo renglón (una venta cargada a mano no tiene items).
function _cvRenglones(mov) {
  const items = Array.isArray(mov.items) ? mov.items : [];
  const r = items.map(it => {
    const qty = Math.max(1, Number(it.qty) || 1);
    const unit = Number(it.precioUnit) || 0;
    // 🏷️ con promo el precio por unidad puede traer centavos: el renglón se redondea
    return { nombre: (it.nombre || 'Artículo') + (it.regalo ? ' (sin cargo)' : '') + (it.promo ? ' (promo ' + it.promo + ')' : ''), qty, unit, total: it.promo ? Math.round(qty * unit) : qty * unit };
  });
  // 📱 Venta de equipo (🧾 Venta de equipo de la caja) con funda o con canje:
  // el equipo no está en `items` (ahí van solo los artículos) y el ticket
  // salía sin el renglón del equipo. Va primero, con lo que valía; el usado
  // que entregó resta. Así el TOTAL da lo que pagó.
  const montoEq = Number(mov.montoEquipo) || 0;
  if (montoEq > 0 && !items.some(it => it && it.source === 'equipo')) {
    const nomEq = String(mov.itemNombre || mov.descripcion || 'Equipo').replace(/^venta:\s*/i, '').split(' + ')[0].split(' · canje')[0].trim();
    r.unshift({ nombre: nomEq || 'Equipo', qty: 1, unit: montoEq, total: montoEq });
    const canje = Number(mov.montoCanje) || 0;
    if (canje > 0) {
      const usado = (mov.canje && mov.canje.equipo) ? ' (' + mov.canje.equipo + ')' : '';
      r.push({ nombre: 'Entregó en parte de pago' + usado, qty: 1, unit: -canje, total: -canje });
    }
  }
  // Venta mixta: la parte de la reparación también va escrita.
  const rep = Number(mov.montoReparacion) || 0;
  if (rep > 0) r.unshift({ nombre: 'Reparación' + (mov.repairNOrden ? ' N°' + mov.repairNOrden : ''), qty: 1, unit: rep, total: rep });
  if (!r.length) r.push({ nombre: mov.descripcion || mov.categoria || 'Venta', qty: 1, unit: Number(mov.monto) || 0, total: Number(mov.monto) || 0 });
  return r;
}

function _cvFechaHora(mov) {
  const d = mov.createdAt ? new Date(mov.createdAt) : new Date();
  const f = isNaN(d) ? new Date() : d;
  const tz = { timeZone: 'America/Argentina/Buenos_Aires' };
  return f.toLocaleDateString('es-AR', { ...tz, day: '2-digit', month: '2-digit', year: 'numeric' }) + ' ' +
         f.toLocaleTimeString('es-AR', { ...tz, hour: '2-digit', minute: '2-digit' });
}

// El ticket, como página para imprimir. 48mm útiles del rollo de 58.
function ticketVentaHtml(mov, nro) {
  const biz = (typeof window !== 'undefined' && window._DAKI_NAME) || 'TechPoint';
  const bd = (typeof BIZ_DATA !== 'undefined' && BIZ_DATA) || {};
  const renglones = _cvRenglones(mov);
  const total = Number(mov.monto) || renglones.reduce((s, r) => s + r.total, 0);
  const pagos = [];
  if (Array.isArray(mov.pagos) && mov.pagos.length) {          // 3 o más formas (pagos-varios.js)
    mov.pagos.forEach(p => pagos.push([p.metodo, Number(p.monto) || 0]));
  } else if (mov.metodoPago2 && Number(mov.monto2) > 0) {
    pagos.push([mov.metodoPago, total - Number(mov.monto2)], [mov.metodoPago2, Number(mov.monto2)]);
  } else {
    pagos.push([mov.metodoPago || 'Efectivo', total]);
  }
  const usd = mov.metodoPago === 'Dólares' && Number(mov.montoUSD) > 0 ? ` (u$${mov.montoUSD})` : '';
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Comprobante ${_cvEsc(nro)}</title>
<style>
@page{size:58mm 200mm;margin:0}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:Arial,sans-serif;color:#000;background:#fff;width:58mm;padding:0 5mm}
/* Letra grande y en negrita: en térmica la letra fina sale clara y chiquita,
   y el ticket quedaba apretado en pocos centímetros de papel. */
.tkt{width:48mm;padding:3mm 0 8mm;font-size:13px;line-height:1.4;font-weight:600}
.c{text-align:center}
.biz{font-size:21px;font-weight:900;letter-spacing:.5px;line-height:1.15}
.sm{font-size:11.5px}
.sep{border-top:1.5px dashed #000;margin:2.6mm 0}
.tit{font-weight:900;font-size:13.5px;margin-top:1mm;line-height:1.3}
.nofis{font-size:10.5px;font-weight:800;margin-top:1mm}
.r{display:flex;justify-content:space-between;gap:2mm;margin:1mm 0}
.r span:first-child{flex:1;min-width:0;word-break:break-word}
.r span:last-child{white-space:nowrap;font-weight:800}
.qty{font-size:11.5px;margin:-.6mm 0 1.2mm}
.tot{font-size:19px;font-weight:900;margin:1.5mm 0}
</style></head><body>
<div class="tkt">
  <div class="c biz">${_cvEsc(String(biz).toUpperCase())}</div>
  ${bd.dir ? `<div class="c sm">${_cvEsc(bd.dir)}</div>` : ''}
  ${bd.tel ? `<div class="c sm">Tel. ${_cvEsc(bd.tel)}</div>` : ''}
  <div class="sep"></div>
  <div class="c tit">COMPROBANTE DE VENTA<br>N° ${_cvEsc(nro)}</div>
  <div class="c nofis">DOCUMENTO NO VÁLIDO COMO FACTURA</div>
  <div class="c sm">${_cvEsc(_cvFechaHora(mov))}</div>
  <div class="sep"></div>
  ${renglones.map(r => `<div class="r"><span>${_cvEsc(r.nombre)}</span><span>${_cvPlata(r.total)}</span></div>
  ${r.qty > 1 ? `<div class="qty">  ${r.qty} x ${_cvPlata(r.unit)}</div>` : ''}`).join('')}
  <div class="sep"></div>
  <div class="r tot"><span>TOTAL</span><span>${_cvPlata(total)}</span></div>
  ${pagos.map(([m, v]) => `<div class="r sm"><span>${_cvEsc(m)}${pagos.length === 1 ? usd : ''}</span><span>${_cvPlata(v)}</span></div>`).join('')}
  ${mov.clienteNombre || mov.clienteTel ? `<div class="sep"></div><div class="sm">Cliente: ${_cvEsc([mov.clienteNombre, mov.clienteTel].filter(Boolean).join(' · '))}</div>` : ''}
  ${mov.vendedor ? `<div class="sm">Atendió: ${_cvEsc(mov.vendedor)}</div>` : ''}
  ${Number(mov.garantiaMeses) > 0 ? `<div class="sep"></div><div class="c sm"><b>Garantía: ${Number(mov.garantiaMeses)} mes${Number(mov.garantiaMeses) === 1 ? '' : 'es'}</b>${_cvGarantiaHasta(mov) ? '<br>hasta el ' + _cvEsc(_cvGarantiaHasta(mov)) : ''}</div>` : ''}
  ${bd.extra ? `<div class="sep"></div><div class="c sm">${_cvEsc(bd.extra)}</div>` : ''}
  <div class="sep"></div>
  <div class="c sm">¡Gracias por tu compra!</div>
</div>
<script>
// El rollo es continuo: la página mide lo que mide el ticket. Si no, Chrome
// tira 200mm de papel en blanco (o lo corta en dos).
(function(){var mm=96/25.4,h=Math.ceil(document.querySelector('.tkt').getBoundingClientRect().height/mm)+2;
var s=document.createElement('style');s.textContent='@page{size:58mm '+h+'mm;margin:0}';document.head.appendChild(s);})();
</script>
</body></html>`;
}

// Hasta cuándo corre la garantía de un equipo (desde el día de la venta)
function _cvGarantiaHasta(mov) {
  const meses = Number(mov && mov.garantiaMeses) || 0;
  const d = new Date((mov && mov.createdAt) || Date.now());
  if (!meses || isNaN(d)) return '';
  d.setMonth(d.getMonth() + meses);
  return d.toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric' });
}

// ── 📱 Venta de un equipo: ¿A5 o ticket? ─────────────────────
// Alan (24/12): "en la caja, los equipos que se venden, den la opción de
// imprimir comprobante ticket o comprobante A5". Antes la venta de equipo
// abría siempre el A5 (la hoja con la garantía y la copia que firma) y el
// ticket de 58mm solo salía en las ventas del ➕.
//   o.stockId / o.datos → el A5 (printVentaTicket, print.js)
//   o.movId / o.mov     → el ticket y WhatsApp (sin cobro en la caja no hay
//                         número de comprobante: solo el A5)
// La última elección queda primera la próxima vez (en esta compu).
const CV_EQ_LS = 'cvEquipoComprobante';
function ofrecerComprobanteEquipo(o) {
  _cvOcultarBarra();
  o = o || {};
  const hayTicket = !!(o.movId && o.mov);
  let ultimo = '';
  try { ultimo = localStorage.getItem(CV_EQ_LS) || ''; } catch (e) {}
  const recordar = k => { try { localStorage.setItem(CV_EQ_LS, k); } catch (e) {} };
  const b = document.createElement('div');
  b.id = 'cv-barra';
  b.style.cssText = 'position:fixed;left:12px;right:12px;bottom:calc(16px + env(safe-area-inset-bottom));z-index:950;' +
    'display:flex;flex-wrap:wrap;gap:8px;align-items:stretch;padding:10px 12px;border-radius:14px;' +
    'background:var(--card,#fff);border:1px solid var(--border);box-shadow:0 8px 24px rgba(0,0,0,.18);max-width:560px;margin:0 auto';
  const bA5 = `<button class="${ultimo !== 'ticket' ? 'btn-primary' : 'btn-secondary'}" style="flex:1 1 40%" id="cv-a5">📄 Hoja A5<br><small style="font-weight:500">con garantía y copia</small></button>`;
  const bTk = hayTicket ? `<button class="${ultimo === 'ticket' ? 'btn-primary' : 'btn-secondary'}" style="flex:1 1 40%" id="cv-imp">🎫 Ticket<br><small style="font-weight:500">rollo de 58mm</small></button>` : '';
  // Los dos del mismo alto aunque uno tenga más texto
  b.innerHTML = `<b style="flex:1 1 100%;font-size:15px">🧾 ¿Qué comprobante le das?</b>
    ${ultimo === 'ticket' ? bTk + bA5 : bA5 + bTk}
    ${hayTicket ? `<button class="btn-secondary" style="flex:1" id="cv-wa">🟢 WhatsApp</button>` : ''}
    <button class="btn-secondary" id="cv-no">No</button>`;
  document.body.appendChild(b);
  b.querySelector('#cv-a5').onclick = () => {
    recordar('a5'); _cvOcultarBarra();
    // Una venta de antes (desde la caja o Ventas del día): el A5 se arma con
    // lo guardado en el equipo (reimprimirVentaA5). o.reimprimir: true o {precio}
    if (o.reimprimir && typeof reimprimirVentaA5 === 'function') { reimprimirVentaA5(o.stockId, o.reimprimir === true ? null : o.reimprimir); return; }
    // Abre "¿qué imprimo?" (original / copia / las dos): el toque es este
    if (typeof printVentaTicket === 'function') printVentaTicket(o.stockId || null, o.datos || {}, 'A5');
    else toast('No se pudo abrir el comprobante', 'error');
  };
  if (hayTicket) {
    b.querySelector('#cv-imp').onclick = () => { recordar('ticket'); imprimirComprobanteVenta(o.movId, o.mov); };
    b.querySelector('#cv-wa').onclick = () => whatsappComprobanteVenta(o.movId, o.mov);
  }
  b.querySelector('#cv-no').onclick = _cvOcultarBarra;
  // Un equipo se lleva comprobante casi siempre: más tiempo que la de las
  // ventas chicas, pero igual se va sola para no tapar la próxima venta.
  b._timer = setTimeout(_cvOcultarBarra, 60000);
}

// El texto para WhatsApp: lo mismo que el ticket, en renglones.
function ticketVentaTexto(mov, nro) {
  const biz = (typeof window !== 'undefined' && window._DAKI_NAME) || 'TechPoint';
  const renglones = _cvRenglones(mov);
  const total = Number(mov.monto) || renglones.reduce((s, r) => s + r.total, 0);
  return [
    `*${biz}* — Comprobante de venta N° ${nro}`,
    _cvFechaHora(mov),
    '',
    ...renglones.map(r => `• ${r.qty > 1 ? r.qty + ' x ' : ''}${r.nombre}: ${_cvPlata(r.total)}`),
    '',
    `*Total: ${_cvPlata(total)}* (${Array.isArray(mov.pagos) && mov.pagos.length ? mov.pagos.map(p => p.metodo).join(' + ') : (mov.metodoPago || 'Efectivo') + (mov.metodoPago2 ? ' + ' + mov.metodoPago2 : '')})`,
    '',
    '_Documento no válido como factura._',
    '¡Gracias por tu compra!',
  ].join('\n');
}

// ── Número ──────────────────────────────────────────────────
// Se asigna una sola vez por venta, en una transacción: dos cajas pidiendo a
// la vez no reciben el mismo número.
async function _cvNumero(movId) {
  const movRef = db.collection('caja_movimientos').doc(movId);
  const metaRef = db.collection('config').doc('ventasMeta');
  let nro = null;
  await db.runTransaction(async t => {
    const mov = await t.get(movRef);
    const ya = mov.exists && mov.data().comprobanteNro;
    if (ya) { nro = ya; return; }
    const meta = await t.get(metaRef);
    const n = meta.exists ? (Number(meta.data().nextComprobante) || 1) : 1;
    nro = _cvNro(n);
    t.set(metaRef, { nextComprobante: n + 1 }, { merge: true });
    t.update(movRef, { comprobanteNro: nro });
  });
  return nro;
}

function _cvMov(movId) {
  return (typeof MOVIMIENTOS !== 'undefined' ? MOVIMIENTOS : []).find(m => m.id === movId) || null;
}

// ── Imprimir / WhatsApp ─────────────────────────────────────
async function imprimirComprobanteVenta(movId, movDatos) {
  _cvOcultarBarra();
  const mov = movDatos || _cvMov(movId);
  if (!mov) { toast('No encontré esa venta', 'error'); return; }
  let nro;
  try { nro = await _cvNumero(movId); }
  catch (e) { console.error('comprobante:', e); toast('No se pudo numerar el comprobante (¿sin conexión?)', 'error'); return; }
  const html = ticketVentaHtml(mov, nro);
  // Por QZ Tray sale directo; si no, por el diálogo (en iframe: después de
  // esperar el número, una ventana nueva la bloquearía el navegador).
  const directo = typeof _imprimirDirecto === 'function' ? await _imprimirDirecto('ticket', html) : false;
  if (!directo && typeof _imprimirEnIframe === 'function') await _imprimirEnIframe(html);
}

async function whatsappComprobanteVenta(movId, movDatos) {
  _cvOcultarBarra();
  const mov = movDatos || _cvMov(movId);
  if (!mov) { toast('No encontré esa venta', 'error'); return; }
  let tel = String(mov.clienteTel || '').replace(/\D/g, '');
  if (!tel) {
    const r = prompt('WhatsApp del cliente (con código de área, sin 0 ni 15):', '');
    if (r === null) return;
    tel = String(r).replace(/\D/g, '');
    if (tel.length < 8) { toast('Ese número no parece un celular', 'error'); return; }
  }
  if (!tel.startsWith('54')) tel = '549' + tel;
  // La ventana se abre YA, en el toque, y se le pone la dirección cuando está
  // el número: si se abre después de esperar, el navegador la bloquea.
  // Con la app de escritorio no hace falta ventana: se lanza la app.
  const app = typeof waAppActiva === 'function' && waAppActiva();
  const w = app ? null : window.open('', '_blank');
  let nro;
  try { nro = await _cvNumero(movId); }
  catch (e) { if (w) w.close(); toast('No se pudo numerar el comprobante (¿sin conexión?)', 'error'); return; }
  if (app) {
    // En la PC: el ticket va como IMAGEN. Se copia al portapapeles antes de
    // abrir WhatsApp (después la ventana pierde el foco y Chrome no deja
    // copiar), y en el chat se pega con Ctrl+V. El texto que acompaña es
    // corto: el detalle está en la imagen.
    const copiada = await _cvCopiarImagen(mov, nro);
    const texto = copiada
      ? `Hola! Te mando el comprobante de tu compra (N° ${nro}). ¡Gracias!`
      : ticketVentaTexto(mov, nro);
    waAbrir('https://wa.me/' + tel + '?text=' + encodeURIComponent(texto));
    if (copiada && typeof toast === 'function') toast('📋 Comprobante copiado: en el chat apretá Ctrl+V y Enviar', 'success');
    return;
  }
  const url = 'https://wa.me/' + tel + '?text=' + encodeURIComponent(ticketVentaTexto(mov, nro));
  if (w) w.location.href = url; else location.href = url;
}

// El ticket dibujado como imagen (el mismo que sale por la impresora) y
// copiado al portapapeles. Devuelve false si no se pudo (navegador viejo, sin
// permiso): ahí el comprobante va como texto, como antes.
async function _cvCopiarImagen(mov, nro) {
  try {
    if (typeof _qzPaginasPng !== 'function' || !navigator.clipboard || typeof ClipboardItem === 'undefined') return false;
    // A más resolución que la térmica: se mira en una pantalla, no en el rollo.
    const pngs = await _qzPaginasPng(ticketVentaHtml(mov, nro), '.tkt', 48, 'auto', 300, false);
    if (!pngs.length) return false;
    const bin = atob(pngs[0]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    // _qzPaginasPng da JPEG cuando no es blanco y negro; el portapapeles solo
    // acepta PNG, así que se pasa por un canvas.
    const blob = await _cvAPng(new Blob([bytes], { type: 'image/jpeg' }));
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    return true;
  } catch (e) {
    console.error('comprobante como imagen:', e);
    return false;
  }
}

async function _cvAPng(blob) {
  const img = await createImageBitmap(blob);
  const c = document.createElement('canvas');
  // Un margen blanco alrededor: pegado en el chat, el ticket no queda pegado al borde.
  const m = 24;
  c.width = img.width + m * 2; c.height = img.height + m * 2;
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  x.drawImage(img, m, m);
  return new Promise(ok => c.toBlob(ok, 'image/png'));
}

// ── La pregunta, después de cobrar ──────────────────────────
function ofrecerComprobanteVenta(movId, movDatos) {
  _cvOcultarBarra();
  const b = document.createElement('div');
  b.id = 'cv-barra';
  b.style.cssText = 'position:fixed;left:12px;right:12px;bottom:calc(16px + env(safe-area-inset-bottom));z-index:950;' +
    'display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:10px 12px;border-radius:14px;' +
    'background:var(--card,#fff);border:1px solid var(--border);box-shadow:0 8px 24px rgba(0,0,0,.18);max-width:520px;margin:0 auto';
  b.innerHTML = `<b style="flex:1 1 100%;font-size:15px">🧾 ¿Comprobante para el cliente?</b>
    <button class="btn-primary" style="flex:1" id="cv-imp">🖨️ Imprimir</button>
    <button class="btn-secondary" style="flex:1" id="cv-wa">🟢 WhatsApp</button>
    <button class="btn-secondary" id="cv-no">No</button>`;
  document.body.appendChild(b);
  b.querySelector('#cv-imp').onclick = () => imprimirComprobanteVenta(movId, movDatos);
  b.querySelector('#cv-wa').onclick = () => whatsappComprobanteVenta(movId, movDatos);
  b.querySelector('#cv-no').onclick = _cvOcultarBarra;
  // Si nadie contesta, se va sola: la próxima venta no puede tenerla tapando.
  b._timer = setTimeout(_cvOcultarBarra, 20000);
}

function _cvOcultarBarra() {
  const b = document.getElementById('cv-barra');
  if (b) { clearTimeout(b._timer); b.remove(); }
}
