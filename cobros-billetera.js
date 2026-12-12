// ══════════════════════════════════════════════════════════════
//  🏦📱💳 COBROS DIGITALES DEL DÍA → BILLETERA (negocio)
// ══════════════════════════════════════════════════════════════
// Alan (12/12): "que automáticamente en la billetera se ponga el total de las
// transferencias todos los días a las 8 de la noche. Transferencia a Mercado
// Pago" y después "las transferencias de hoy y las tarjetas, todo de hoy, no
// se pasaron a la billetera".
//
// Por cada medio, el neto del día en la caja del mostrador (lo cobrado menos
// lo pagado con ese medio; con pago dividido, solo esa parte):
//   · Transferencias            → cuenta Banco
//   · MercadoPago               → cuenta MercadoPago
//   · Tarjetas (débito/crédito) → cuenta Banco, MENOS la comisión de Getnet
//                                 (lo que deposita: comisionTarjeta de cada venta)
// Va a la Caja Dueño (= Billetera → Negocio) con un id fijo por día y medio
// (`auto-AAAA-MM-DD-banco|mp|tarjetas`): correrlo dos veces no duplica, y si
// cambió el número (una venta más tarde) se corrige solo la diferencia. Si ese
// día ya se anotó a mano en el cartel del cierre (mismo `origen`, otro id), no
// se toca.
//
// Lo usan: la Billetera ("📥 Traer cobros de hoy" y en "Ver un día"), la caja
// (sola, desde las 20:00, en la compu del dueño) y el servidor
// (api/_cron-transferencias.js, la misma cuenta; lo vigila
// tests/test-transferencias-billetera.js).
const CB_MEDIOS = [
  { clave: 'banco',    metodos: ['Transferencia'],                    cuenta: 'banco', lbl: 'Transferencias' },
  { clave: 'mp',       metodos: ['MercadoPago'],                      cuenta: 'mp',    lbl: 'MercadoPago' },
  { clave: 'tarjetas', metodos: ['Tarjeta débito', 'Tarjeta crédito'], cuenta: 'banco', lbl: 'Tarjetas', comision: true },
];

// Lo de un movimiento que se cobró con esos medios
function _cbParte(m, metodos) {
  const monto = Number(m.monto) || 0, m2 = Number(m.monto2) || 0;
  if (Array.isArray(m.pagos) && m.pagos.length) {
    return m.pagos.reduce((s, p) => s + (p && metodos.includes(p.metodo) ? (Number(p.monto) || 0) : 0), 0);
  }
  let parte = 0;
  if (metodos.includes(m.metodoPago)) parte += m.metodoPago2 ? monto - m2 : monto;
  if (metodos.includes(m.metodoPago2)) parte += m2;
  return parte;
}
function cbNeto(movs, medio) {
  let n = 0;
  (movs || []).forEach(m => {
    if (!m) return;
    const parte = _cbParte(m, medio.metodos);
    if (!parte) return;
    if (m.tipo === 'egreso') { n -= parte; return; }
    n += parte - (medio.comision ? (Number(m.comisionTarjeta) || 0) : 0);
  });
  return n;
}
const cbIdAuto = (fecha, clave) => `auto-${fecha}-${clave}`;

// Qué hay que hacer ese día: por medio, el monto que tiene que quedar y la
// diferencia con lo que ya estaba; o `salta` con el motivo.
function cbPlan(fecha, movsCaja, existentes) {
  return CB_MEDIOS.map(x => {
    const id = cbIdAuto(fecha, x.clave);
    const aMano = (existentes || []).some(e => e && e.id !== id && e.origen === 'cierre-' + x.clave && !e.billetera);
    if (aMano) return { ...x, id, salta: 'ya anotado en el cierre' };
    const monto = Math.max(0, Math.round(cbNeto(movsCaja, x)));
    const antes = (existentes || []).find(e => e && e.id === id);
    const dif = monto - (antes ? Math.round(Number(antes.monto) || 0) : 0);
    if (!dif) return { ...x, id, monto, dif: 0, salta: monto ? 'ya estaba' : 'nada cobrado' };
    return { ...x, id, monto, dif };
  });
}
function cbMovimiento(fecha, p, ahoraIso) {
  return { fecha, tipo: 'ingreso', monto: p.monto, cuenta: p.cuenta, origen: 'cierre-' + p.clave, auto: true,
    desc: `${p.lbl} del día ${fecha.slice(8, 10)}/${fecha.slice(5, 7)}${p.comision ? ' (sin la comisión)' : ''}`, ts: ahoraIso };
}

// En el navegador (cuenta del dueño): lee el día y lo pasa. Devuelve lo que
// cambió: [{ lbl, monto, antes }]. `soloVer`: no escribe, solo dice el plan.
async function cbPasarDia(fecha, soloVer) {
  const [caja, dueno] = await Promise.all([
    db.collection('caja_movimientos').where('fecha', '==', fecha).get(),
    db.collection('caja_dueno_movimientos').where('fecha', '==', fecha).get(),
  ]);
  if (typeof cupoContar === 'function') { cupoContar('caja_movimientos', caja.size); cupoContar('caja_dueno_movimientos', dueno.size); }
  const plan = cbPlan(fecha, caja.docs.map(d => d.data()), dueno.docs.map(d => ({ id: d.id, ...d.data() })));
  if (soloVer) return plan;
  const fv = firebase.firestore.FieldValue;
  const col = db.collection('caja_dueno_movimientos'), saldoRef = db.collection('config').doc('cajaDuenoSaldo');
  const hechos = [];
  for (const p of plan) {
    if (p.salta) continue;
    const ref = col.doc(p.id);
    // Movimiento y saldo juntos: dos compus a la vez no suman dos veces
    const r = await db.runTransaction(async t => {
      const doc = await t.get(ref);
      const antes = doc.exists ? Math.round(Number(doc.data().monto) || 0) : 0;
      const dif = p.monto - antes;
      if (!dif) return null;
      if (p.monto > 0) t.set(ref, cbMovimiento(fecha, p, new Date().toISOString()));
      else t.delete(ref);
      t.set(saldoRef, { saldo: fv.increment(dif), ingresos: fv.increment(dif), cuentas: { [p.cuenta]: fv.increment(dif) },
        updatedAt: new Date().toISOString() }, { merge: true });
      return { antes };
    });
    if (r) hechos.push({ lbl: p.lbl, monto: p.monto, antes: r.antes, cuenta: p.cuenta });
  }
  return hechos;
}

// ── En la caja, solo: desde las 20:00, cada media hora hasta medianoche ──
// Así anda aunque las tareas de GitHub no corran (y si corren, no duplica).
// Solo en la cuenta del dueño (la Caja Dueño es suya: las reglas no dejan a
// un empleado) y con la caja abierta en esa compu.
const CB_DESDE_MIN = 20 * 60;
let _cbUltima = 0;
function cbHoraAR(ms) { const d = new Date((ms || Date.now()) - 3 * 3600e3); return { fecha: d.toISOString().slice(0, 10), min: d.getUTCHours() * 60 + d.getUTCMinutes() }; }
function cbLeToca(ms, ultima) {
  const h = cbHoraAR(ms);
  return h.min >= CB_DESDE_MIN && (ms || Date.now()) - (ultima || 0) >= 30 * 60e3;
}
async function cbAutoCaja() {
  try {
    if (typeof db === 'undefined' || !db || typeof firebase === 'undefined') return;
    if (typeof tpCuentaDueno === 'function' && !tpCuentaDueno()) return;
    const ahora = Date.now();
    if (!cbLeToca(ahora, _cbUltima)) return;
    _cbUltima = ahora;
    const hechos = await cbPasarDia(cbHoraAR(ahora).fecha);
    if (hechos.length && typeof toast === 'function') {
      toast('👛 A la Billetera: ' + hechos.map(h => `${h.lbl} $${h.monto.toLocaleString('es-AR')}`).join(' · '), 'success');
    }
  } catch (e) { console.warn('[cobros → billetera]', e); }
}
if (typeof window !== 'undefined' && window.CB_AUTO_CAJA) {
  setTimeout(cbAutoCaja, 20000);
  setInterval(cbAutoCaja, 5 * 60e3);
}
