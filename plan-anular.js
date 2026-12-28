// ══════════════════════════════════════════════════════════════
//  ✕ ANULAR UN PLAN EN CUOTAS + 🟢 recordar la cuota por WhatsApp
//  ─────────────────────────────────────────────────────────────
//  El plan en cuotas ("🤝 se lo lleva hoy", plan-cuotas.js) salió el 24/12
//  sin forma de volver atrás: si se cargaba mal o el cliente devolvía el
//  celular, el equipo quedaba vendido y la deuda abierta para siempre.
//
//  Anular (solo el dueño, con PIN) hace TODO JUNTO, o nada (un batch):
//   · el plan pasa a 'anulado' (no se borra: queda el registro y el motivo);
//   · el equipo vuelve al stock, disponible;
//   · la venta deja de contar en "📱 Equipos" (se le saca planEntregaEquipo);
//   · y la plata, según lo que haya pasado de verdad:
//       devolver → sale de la caja HOY (egreso);
//       credito  → queda a favor del cliente (la caja no se toca);
//       error    → nunca entró: se borran los cobros. Solo si son todos de
//                  hoy: borrar uno de un día ya cerrado descuadra ese cierre.
//  Las cuentas (paLoteDe) no tocan la pantalla: tests/test-plan-anular.js.
// ══════════════════════════════════════════════════════════════
'use strict';

// Lo que hay que escribir. Pura. `movs` = movimientos de caja de ESE plan.
// `borrar` = marca para borrar un campo (FieldValue.delete() en la app).
function paLoteDe({ plan, movs, plata, metodo, motivo, ahora, dia, vendedor, borrar }) {
  const pagado = Number(plan && plan.pagado) || 0;
  if (!plan || plan.modalidad !== 'llevaYa') return { error: 'Este plan no es en cuotas' };
  if (plan.estado === 'anulado') return { error: 'Este plan ya está anulado' };
  if (pagado > 0 && !['devolver', 'credito', 'error'].includes(plata)) return { error: 'Elegí qué pasa con la plata' };
  const lista = Array.isArray(movs) ? movs : [];
  if (plata === 'error' && lista.some(m => m.fecha !== dia)) return { error: 'Hay cobros de otros días: esa plata ya se contó en un cierre. Elegí "se la devolví" o "queda a favor"' };
  // Una venta con factura viva se anula primero en ARCA (igual que al borrarla)
  const upPlan = { estado: 'anulado', anuladoEn: ahora, anuladoMotivo: String(motivo || '').trim(), anuladoPlata: pagado > 0 ? plata : 'nada',
    creditoRestante: plata === 'credito' ? pagado : 0 };
  const upStock = plan.equipo && plan.equipo.stockId ? {
    vendido: false, fecha_venta: borrar, forma_pago: borrar, planId: borrar, planDebe: borrar, ventaComprobante: borrar,
    clienteNombre: borrar, clienteDni: borrar, clienteTel: borrar, garantiaHasta: borrar,
  } : null;
  const borrarMovs = plata === 'error' ? lista.map(m => m.id) : [];
  // El renglón de la entrega deja de contar como equipo vendido
  const desmarcar = plata === 'error' ? [] : lista.filter(m => m.planEntregaEquipo).map(m => m.id);
  const eq = `${(plan.equipo && plan.equipo.marca) || ''} ${(plan.equipo && plan.equipo.modelo) || ''}`.trim();
  const egreso = plata === 'devolver' && pagado > 0 ? {
    tipo: 'egreso', categoria: 'Otro gasto', monto: pagado, metodoPago: metodo || 'Efectivo',
    descripcion: `Devolución plan en cuotas N°${plan.nro} (anulado) — ${(plan.cliente && plan.cliente.nombre) || ''}${eq ? ' · ' + eq : ''}`,
    fecha: dia, createdAt: ahora, planId: plan.id, planAnulacion: true, vendedor: vendedor || null,
  } : null;
  return { upPlan, upStock, borrarMovs, desmarcar, egreso };
}

let _paMovs = [];

async function planAnularAbrir(duenoOk) {
  const p = PLANES.find(x => x.id === _planSel);
  if (!p) return;
  const esDueno = typeof _cajaIsOwner !== 'undefined' && _cajaIsOwner;
  if (!esDueno && duenoOk !== true) { requireCajaOwnerPin(() => planAnularAbrir(true), '✕ Anular un plan en cuotas: PIN de dueño'); return; }
  try {
    const s = await db.collection('caja_movimientos').where('planId', '==', p.id).get();
    _paMovs = s.docs.map(d => Object.assign({}, d.data(), { id: d.id })).filter(m => !m.planAnulacion);
  } catch (e) { console.error('anular plan, cobros:', e && e.code); toast('No pude leer los cobros del plan. Probá de nuevo', 'error'); return; }
  if (typeof ventaConFacturaViva === 'function' && _paMovs.some(m => ventaConFacturaViva(m))) {
    alert('Uno de los cobros de este plan tiene la Factura C hecha en ARCA.\n\nPrimero anulala desde la caja (🧾 FC … → "❌ Anular"). Después anulá el plan.'); return;
  }
  const pagado = Number(p.pagado) || 0;
  const hoy = _paMovs.length > 0 && _paMovs.every(m => m.fecha === currentDate);
  const op = (v, t, sub, on) => `<label class="pa-op"><input type="radio" name="pa-plata" value="${v}"${on ? ' checked' : ''} onchange="_paMetodo()"><span><b>${t}</b><small>${sub}</small></span></label>`;
  _paCerrar();
  const ov = document.createElement('div');
  ov.id = 'pa-ov';
  ov.innerHTML = `<div class="pa-box">
    <div class="nota-modal-hdr"><span>✕ Anular plan N°${esc(String(p.nro || '?'))}</span><button type="button" onclick="_paCerrar()">✕</button></div>
    <p class="pa-tx">El <b>${esc(`${p.equipo?.marca || ''} ${p.equipo?.modelo || ''}`.trim() || 'equipo')}</b> vuelve al stock y ${esc(p.cliente?.nombre || 'el cliente')} deja de deber.</p>
    ${pagado > 0 ? `<div class="ventaeq-sec">Ya pagó ${fmt(pagado)}. ¿Qué pasa con esa plata?</div>
      ${op('devolver', '💵 Se la devolví', 'Sale de la caja hoy')}
      <div id="pa-met" class="hidden"><select id="pa-metodo" class="precio-input">${METODOS_PAGO.slice(0, 3).map(m => `<option>${esc(m)}</option>`).join('')}</select></div>
      ${op('credito', '🎟️ Le queda a favor', 'Para otra compra. La caja no se toca')}
      ${hoy ? op('error', '🧽 Fue un error al cargarlo', 'Esa plata nunca entró: se borra de la caja de hoy') : ''}`
    : ''}
    <div class="precio-fg"><label>¿Por qué se anula?</label><input id="pa-motivo" class="precio-input" maxlength="120" placeholder="Ej: devolvió el equipo"></div>
    <div class="pa-btns"><button type="button" class="btn-secondary" onclick="_paCerrar()">Volver</button>
      <button type="button" class="btn-primary pa-si" id="pa-si" onclick="planAnularConfirmar()">Anular el plan</button></div>
  </div>`;
  document.body.appendChild(ov);
}
function _paCerrar() { document.getElementById('pa-ov')?.remove(); }
function _paPlata() { const r = document.querySelector('input[name="pa-plata"]:checked'); return r ? r.value : ''; }
function _paMetodo() { document.getElementById('pa-met')?.classList.toggle('hidden', _paPlata() !== 'devolver'); }

async function planAnularConfirmar() {
  const p = PLANES.find(x => x.id === _planSel);
  if (!p) return;
  const motivo = (document.getElementById('pa-motivo')?.value || '').trim();
  const pagado = Number(p.pagado) || 0;
  // Sin plata cobrada, el renglón de $0 de hoy se borra; si es de otro día queda, sin contar
  const plata = pagado > 0 ? _paPlata() : (_paMovs.every(m => m.fecha === currentDate) ? 'error' : 'credito');
  if (!plata) { toast('Elegí qué pasa con la plata', 'error'); return; }
  if (!motivo) { toast('Escribí por qué se anula', 'error'); document.getElementById('pa-motivo')?.focus(); return; }
  const ahora = new Date().toISOString();
  const l = paLoteDe({ plan: p, movs: _paMovs, plata, metodo: document.getElementById('pa-metodo')?.value, motivo, ahora, dia: currentDate,
    vendedor: localStorage.getItem('cajaVendedor') || '', borrar: firebase.firestore.FieldValue.delete() });
  if (l.error) { toast(l.error, 'error'); return; }
  const btn = document.getElementById('pa-si'); if (btn) btn.disabled = true;
  try {
    const mov = db.collection('caja_movimientos');
    const b = db.batch();
    b.update(db.collection('planes').doc(p.id), l.upPlan);
    if (l.upStock) b.update(db.collection('stock').doc(p.equipo.stockId), l.upStock);
    l.borrarMovs.forEach(id => b.delete(mov.doc(id)));
    l.desmarcar.forEach(id => b.update(mov.doc(id), { planEntregaEquipo: false, planAnulado: true }));
    if (l.egreso) b.set(mov.doc(), Object.assign(l.egreso, { _sourceDevice: (typeof getDeviceId === 'function') ? getDeviceId() : null }));
    await b.commit();
  } catch (e) {
    console.error('anular plan:', e && e.code);
    toast('No se pudo anular: no se cambió nada. Probá de nuevo', 'error');
    if (btn) btn.disabled = false;
    return;
  }
  Object.assign(p, l.upPlan);
  if (p.equipo?.stockId && typeof movStock === 'function') movStock({ tipo: 'equipo', id: p.equipo.stockId, cant: 1, motivo: 'anulacion', detalle: 'se anuló el plan en cuotas N°' + p.nro });
  const que = { devolver: `se devolvieron ${fmt(pagado)}`, credito: `quedan ${fmt(pagado)} a favor`, error: 'los cobros se borraron' }[plata];
  _planLog(p, `Plan en cuotas N°${p.nro} ANULADO${pagado > 0 ? ' — ' + que : ''}`);
  if (typeof tgNotify === 'function') tgNotify(`✕ <b>Plan en cuotas N°${p.nro} ANULADO</b>\n${esc(motivo)}\nEl equipo volvió al stock${pagado > 0 ? ' · ' + esc(que) : ''} · 🕐 ${tgHora()}`);
  _paCerrar(); closePlanDetalle(); _renderPlanes();
  toast('✕ Plan anulado: el equipo volvió al stock', 'success');
}

// ── 🟢 Recordar la cuota ─────────────────────────────────────
function planRecordarCuota() {
  const p = PLANES.find(x => x.id === _planSel);
  if (!p) return;
  const txt = pqAvisoTexto(p, (typeof _todayAR === 'function') ? _todayAR() : new Date().toISOString().slice(0, 10));
  if (!txt) { toast('No tiene cuotas pendientes', 'info'); return; }
  const tel = p.cliente?.tlf || '';
  waAbrir('https://wa.me/' + (tel ? (typeof tpWaFono === 'function' ? tpWaFono(tel) : String(tel).replace(/\D/g, '')) : '') + '?text=' + encodeURIComponent(txt));
}

if (typeof module !== 'undefined') module.exports = { paLoteDe };
