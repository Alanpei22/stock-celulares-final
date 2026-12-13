// ══════════════════════════════════════════════════════════════
//  👛 BILLETERA — la plata del dueño, aparte de la caja del local
// ══════════════════════════════════════════════════════════════
//  Alan (11/12): "necesito una webapp para usar de billetera: anotar
//  ingresos, gastos, y que esté sincronizado con los ingresos de la webapp
//  de TechPoint". Eligió: dos carteras separadas (🏪 Negocio y 🏠 Personal),
//  que entre sola "lo que me llevo al cerrar", y que la use solo él.
//
//  · 🏪 NEGOCIO es la misma "Caja Dueño" de la caja (caja_dueno_movimientos +
//    config/cajaDuenoSaldo): lo que se aparta al cerrar la caja (efectivo,
//    transferencias, MercadoPago) ya entra ahí solo, y lo que se anota acá se
//    ve allá. No es una copia: es la misma plata.
//  · 🏠 PERSONAL va en la misma colección marcado con billetera: 'personal'.
//    Esa colección ya es SOLO DEL DUEÑO en las reglas de Firebase, así que la
//    plata personal queda protegida sin tener que publicar reglas nuevas. La
//    Caja Dueño y el informe financiero la dejan afuera (bilEsPersonal).
//  · "➡️ Pasar a Personal": sale del negocio y entra en personal, de una.
//
//  CUPO: lo del negocio se lee por mes (lo que se mira) y el saldo sale de un
//  documento; lo personal se escucha entero (son pocos movimientos por mes).
'use strict';

const BIL_CUENTAS = {
  efectivo: { lbl: 'Efectivo', ico: '💵' },
  banco:    { lbl: 'Banco', ico: '🏦' },
  mp:       { lbl: 'MercadoPago', ico: '📱' },
};
const BIL_CATS = {
  negocio:  { gasto: ['Alquiler', 'Proveedores', 'Impuestos', 'Sueldos', 'Servicios', 'Mercadería', 'Otros'],
              ingreso: ['Retiro de caja', 'Cobro', 'Otros'] },
  personal: { gasto: ['Comida', 'Casa', 'Servicios', 'Transporte', 'Salidas', 'Salud', 'Ropa', 'Otros'],
              ingreso: ['Del negocio', 'Sueldo', 'Otros'] },
};
function bilCuenta(c) { return BIL_CUENTAS[c] ? c : 'efectivo'; }
function bilEsPersonal(m) { return !!m && m.billetera === 'personal'; }

// Cuánto mueve un movimiento (la misma cuenta que cdEfecto de la Caja Dueño)
function bilEfecto(m) {
  const monto = Number(m && m.monto) || 0;
  const c = bilCuenta(m && m.cuenta);
  const d = { saldo: 0, ingresos: 0, egresos: 0, cuentas: { efectivo: 0, banco: 0, mp: 0 } };
  const tipo = m && m.tipo;
  if (tipo === 'egreso') { d.saldo = -monto; d.egresos = monto; d.cuentas[c] -= monto; }
  else if (tipo === 'pase') { d.cuentas[c] -= monto; d.cuentas[bilCuenta(m.cuentaDestino)] += monto; }
  else if (tipo === 'ajuste') { d.saldo = monto; d.cuentas[c] += monto; }
  else { d.saldo = monto; d.ingresos = monto; d.cuentas[c] += monto; }
  return d;
}
function bilSumar(movs) {
  const t = { saldo: 0, ingresos: 0, egresos: 0, cuentas: { efectivo: 0, banco: 0, mp: 0 } };
  (movs || []).forEach(m => {
    const d = bilEfecto(m);
    t.saldo += d.saldo; t.ingresos += d.ingresos; t.egresos += d.egresos;
    Object.keys(t.cuentas).forEach(k => { t.cuentas[k] += d.cuentas[k]; });
  });
  return t;
}
function bilMesDe(m) { return String((m && (m.fecha || (m.ts || '').slice(0, 10))) || '').slice(0, 7); }
function bilDelMes(movs, mes) { return (movs || []).filter(m => bilMesDe(m) === mes); }

// En qué se fue la plata del mes: [{ cat, total }] de mayor a menor
function bilPorCategoria(movs) {
  const t = {};
  (movs || []).filter(m => m.tipo === 'egreso').forEach(m => {
    const c = m.cat || 'Otros';
    t[c] = (t[c] || 0) + (Number(m.monto) || 0);
  });
  return Object.entries(t).map(([cat, total]) => ({ cat, total })).sort((a, b) => b.total - a.total);
}

function bilHoyAR(ms) { return new Date((ms || Date.now()) - 3 * 3600e3).toISOString().slice(0, 10); }
function bilMesMover(mes, n) {
  const [a, m] = mes.split('-').map(Number);
  const d = new Date(Date.UTC(a, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}
const _BIL_MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
function bilMesTxt(mes) { const [a, m] = mes.split('-'); return `${_BIL_MESES[Number(m) - 1]} ${a}`; }
const bilPlata = n => (n < 0 ? '−' : '') + '$' + Math.abs(Math.round(Number(n) || 0)).toLocaleString('es-AR');
const _bilEsc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Los dos movimientos de "Pasar a personal": sale del negocio, entra en personal
function bilPaseAPersonal(monto, cuentaNeg, cuentaPer, fecha, ts) {
  const par = 'pp' + ts.replace(/\D/g, '').slice(-12);
  return [
    { fecha, ts, tipo: 'egreso', monto, cuenta: bilCuenta(cuentaNeg), cat: 'Retiro a personal', desc: 'Pasé a mi billetera personal', par },
    { fecha, ts, tipo: 'ingreso', monto, cuenta: bilCuenta(cuentaPer), cat: 'Del negocio', desc: 'Del negocio (TechPoint)', par, billetera: 'personal' },
  ];
}

// ══════════════════════════════════════════════════════════
//  LA PANTALLA (billetera.html)
// ══════════════════════════════════════════════════════════
const BIL = {
  vista: 'negocio', mes: bilHoyAR().slice(0, 7),
  negSaldo: null, negMes: [], personal: [],
  inicio: null, inicioLeido: false,   // "empezar de cero": desde cuándo se muestra
  unsubNeg: null, unsubSaldo: null, unsubPer: null, unsubIni: null,
  form: null,
  dias: [],      // días de antes del arranque sumados a mano
  dia: null,     // "📅 Ver un día": { fecha, movs, cargando }
  detalle: null, // id del movimiento abierto
  fijos: [],     // 📌 gastos fijos (caja_dueno_movimientos/billetera-fijos)
  deudas: [],    // 🤝 me deben / debo
  panel: null,   // hoja de fijos / deudas / Siri
  ajustes: false,
  oculto: false, // 👁 montos tapados
};
const _bilCol = () => db.collection('caja_dueno_movimientos');
const _bilSaldoRef = () => db.collection('config').doc('cajaDuenoSaldo');
const _bilIniRef = () => db.collection('config').doc('billetera');

// ── 🧹 Empezar de cero (Alan, 11/12: "necesito que se borre el historial que
// tiene") ── Eligió NO borrar: la Billetera arranca en un momento (`inicio`)
// y de ahí para atrás no se muestra. El historial queda guardado en la Caja
// Dueño. Para que el saldo arranque en $0 se anota un ajuste por cuenta con
// lo que había (así la Caja Dueño y la Billetera siguen diciendo lo mismo).
// Los ajustes que puso el "empezar de cero" no son plata que entró o salió:
// eran para dejar las cuentas en $0. Con un punto de arranque no cuentan nunca
// (si el arranque se corre para atrás, ver bilContarDesde, contarlos dejaría
// el saldo mal).
function bilEsAjusteCero(m) {
  return !!m && m.tipo === 'ajuste' && (m.origen === 'cero' || m.desc === 'Billetera: empecé de cero');
}
// `dias`: días de antes del arranque que se sumaron a mano ("➕ Sumar este
// día", Alan 12/12): todo lo de esa fecha cuenta, sin mover el arranque.
function bilDesdeInicio(movs, inicio, dias) {
  if (!inicio) return movs || [];
  const sumados = Array.isArray(dias) ? dias : [];
  return (movs || []).filter(m => !bilEsAjusteCero(m) &&
    (String(m.ts || ((m.fecha || '') + 'T23:59:59')) > inicio || sumados.includes(m.fecha)));
}
// ¿Este movimiento cuenta en la Billetera?
function bilCuenta_(m, inicio, dias) { return bilDesdeInicio([m], inicio, dias).length === 1; }
// El día (Argentina) del punto de arranque, para mostrarlo
function bilDiaInicio(inicio) { return inicio ? bilHoyAR(Date.parse(inicio) + 1) : ''; }
// "11/12" o "11/12/2026" → el arranque a las 00:00 de ese día en Argentina
// (03:00 UTC; se guarda un milisegundo antes porque se compara con ">").
function bilInicioDeDia(txt, hoy) {
  const m = String(txt || '').trim().match(/^(\d{1,2})[\/\-.](\d{1,2})(?:[\/\-.](\d{2,4}))?$/);
  if (!m) return null;
  const h = hoy || bilHoyAR();
  let anio = m[3] ? Number(m[3].length === 2 ? '20' + m[3] : m[3]) : Number(h.slice(0, 4));
  const armar = a => `${a}-${String(m[2]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`;
  let dia = armar(anio);
  // "28/12" escrito en enero: el diciembre pasado. Un día que todavía no llegó
  // de ESTE mes ("13/12" el 12/12) no: es un error de tipeo, se rechaza abajo.
  if (!m[3] && dia > h && dia.slice(5, 7) > h.slice(5, 7)) dia = armar(anio - 1);
  const t = Date.parse(dia + 'T03:00:00.000Z');
  if (!isFinite(t) || bilHoyAR(t) !== dia || dia > h) return null;   // fecha que no existe, o del futuro
  return new Date(t - 1).toISOString();
}
// Los ajustes que dejan cada cuenta en cero (solo las que no están en cero)
function bilAjustesACero(cuentas, ts, personal) {
  return Object.keys(BIL_CUENTAS).map(k => {
    const v = Math.round(Number(cuentas && cuentas[k]) || 0);
    if (!v) return null;
    const m = { fecha: String(ts).slice(0, 10), ts, tipo: 'ajuste', monto: -v, cuenta: k, desc: 'Billetera: empecé de cero', origen: 'cero' };
    if (personal) m.billetera = 'personal';
    return m;
  }).filter(Boolean);
}
async function bilEmpezarDeCero() {
  if (!confirm('🧹 Empezar de cero\n\nLa Billetera arranca HOY: los saldos quedan en $0 y no se muestra nada de antes.\n\nNo se borra nada: el historial viejo queda guardado en la Caja Dueño.\n\nDespués tocá cada cuenta y poné cuánto tenés de verdad.\n\n¿Empezar de cero?')) return;
  const ts = new Date().toISOString();
  try {
    const neg = _bilNegCuentas();
    for (const m of bilAjustesACero(neg, ts, false)) { await _bilCol().add(m); await _bilAplicarNegocio(m); }
    const per = bilSumar(bilDesdeInicio(BIL.personal, BIL.inicio, BIL.dias)).cuentas;
    for (const m of bilAjustesACero(per, ts, true)) await _bilCol().add(m);
    await _bilIniRef().set({ inicio: ts, por: 'dueño' }, { merge: true });
    BIL.mes = bilHoyAR().slice(0, 7);
    bilEscucharMes();
  } catch (e) { console.error('[billetera] empezar de cero:', e); alert('No se pudo (¿sin conexión?)'); }
}

// ── 📅 Contar desde el día… (Alan, 12/12: "necesito que la billetera me
// cuente lo del día de ayer") ── El "empezar de cero" arrancó a la HORA en que
// se tocó: lo de ese mismo día que pasó antes (un retiro a la mañana, por
// ejemplo) quedaba afuera. Esto corre el arranque a las 00:00 del día que se
// elija y vuelve a contar el saldo del negocio con lo que hay desde ahí (sin
// los ajustes del cero). Antes de guardar muestra los números y pregunta.
async function bilContarDesde() {
  const def = bilDiaInicio(BIL.inicio) || bilHoyAR(Date.now() - 864e5);
  const r = prompt('📅 ¿Desde qué día cuento? (día/mes)\n\nLa Billetera arranca a las 00:00 de ese día: lo de antes no se cuenta.',
    def.slice(8, 10) + '/' + def.slice(5, 7));
  if (r === null) return;
  const inicio = bilInicioDeDia(r);
  if (!inicio) { alert('No entendí la fecha (o es del futuro). Escribila así: 11/12'); return; }
  try {
    const snap = await _bilCol().get();
    const todos = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    const neg = bilSumar(bilDesdeInicio(todos.filter(m => !m.billetera), inicio, BIL.dias));
    const per = bilSumar(bilDesdeInicio(todos.filter(m => m.billetera === 'personal'), inicio, BIL.dias));
    const antes = _bilNegCuentas(), totAntes = antes.efectivo + antes.banco + antes.mp;
    const totNeg = neg.cuentas.efectivo + neg.cuentas.banco + neg.cuentas.mp;
    const dd = bilDiaInicio(inicio);
    if (!confirm(`📅 Contar desde el ${dd.slice(8, 10)}/${dd.slice(5, 7)} a las 00:00\n\n🏪 Negocio: ahora dice ${bilPlata(totAntes)} → quedaría ${bilPlata(totNeg)}\n🏠 Personal: ${bilPlata(per.cuentas.efectivo + per.cuentas.banco + per.cuentas.mp)}\n\nSi después algo no coincide con lo que tenés de verdad, tocá la cuenta y poné el número real.\n\n¿Lo dejo así?`)) return;
    await _bilSaldoRef().set({ ...neg, updatedAt: new Date().toISOString() });
    await _bilIniRef().set({ inicio, por: 'dueño', contarDesde: dd }, { merge: true });
    BIL.mes = dd.slice(0, 7);
    bilEscucharMes();
  } catch (e) { console.error('[billetera] contar desde:', e); alert('No se pudo (¿sin conexión?)'); }
}

// ── 📅 Ver lo de un día, y ➕ sumarlo si quedó afuera (Alan, 12/12) ──
// Se lee ese día solo (una consulta por fecha). Si es de antes del arranque
// y no está sumado, se ofrece "➕ Sumar este día": entra todo lo de esa fecha
// sin mover el arranque (config/billetera.dias) y el saldo del negocio suma lo
// que tenía. "➖ Sacar este día" lo deshace.
function _bilDelDia(movs, vista) {
  return (movs || []).filter(m => m && m.tipo !== 'adjunto' && !bilEsAjusteCero(m) &&
    (vista === 'personal' ? m.billetera === 'personal' : !m.billetera));
}
// Lo de un día que todavía no cuenta (el que se sumaría)
function bilFaltanDelDia(movs, inicio, dias) {
  return (movs || []).filter(m => !bilCuenta_(m, inicio, dias));
}
async function bilVerDia(fecha) {
  const f = bilFechaValida(fecha);
  if (!f) return;
  BIL.dia = { fecha: f, movs: [], cargando: true };
  bilPintar();
  try {
    const snap = await _bilCol().where('fecha', '==', f).get();
    BIL.dia = { fecha: f, todos: snap.docs.map(d => ({ id: d.id, ...d.data() })), cargando: false };
  } catch (e) { console.error('[billetera] ver día:', e); BIL.dia = { fecha: f, todos: [], cargando: false, error: true }; }
  bilPintar();
  document.getElementById('bil-dia')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function bilCerrarDia() { BIL.dia = null; bilPintar(); }
async function bilSumarDia(sacar) {
  const d = BIL.dia;
  if (!d || !d.todos || !BIL.inicio) return;
  const neg = _bilDelDia(d.todos, 'negocio');
  // Lo que cambia en el saldo del negocio: lo que entra (o sale) por el día
  const diasSin = (BIL.dias || []).filter(x => x !== d.fecha), diasCon = diasSin.concat(d.fecha);
  const cambia = sacar
    ? neg.filter(m => bilCuenta_(m, BIL.inicio, diasCon) && !bilCuenta_(m, BIL.inicio, diasSin))
    : neg.filter(m => !bilCuenta_(m, BIL.inicio, diasSin) && bilCuenta_(m, BIL.inicio, diasCon));
  const t = bilSumar(cambia), tot = t.cuentas.efectivo + t.cuentas.banco + t.cuentas.mp;
  const dd = bilFechaTxt(d.fecha);
  if (!confirm(sacar
    ? `➖ Sacar el ${dd} de la Billetera\n\nEl negocio ${tot >= 0 ? 'baja' : 'sube'} ${bilPlata(Math.abs(tot))}.\n\n¿Lo saco?`
    : `➕ Sumar el ${dd} a la Billetera\n\nEntran ${cambia.length} movimiento${cambia.length === 1 ? '' : 's'} del negocio: ${tot >= 0 ? '+' : '−'}${bilPlata(Math.abs(tot)).replace('−', '')}.\n(Y lo personal de ese día, si hay.)\n\n¿Lo sumo?`)) return;
  try {
    for (const m of cambia) await _bilAplicarNegocio(m, !!sacar);
    const fv = firebase.firestore.FieldValue;
    await _bilIniRef().set({ dias: sacar ? fv.arrayRemove(d.fecha) : fv.arrayUnion(d.fecha) }, { merge: true });
  } catch (e) { console.error('[billetera] sumar día:', e); alert('No se pudo (¿sin conexión?)'); }
}
function _bilDiaHtml() {
  const d = BIL.dia;
  if (!d) return '';
  const per = BIL.vista === 'personal';
  const cab = `<div class="bil-dia-cab"><b>📅 ${bilFechaTxt(d.fecha).replace(/^./, c => c.toUpperCase())}</b><button type="button" onclick="bilCerrarDia()">✕</button></div>`;
  if (d.cargando) return `<div class="bil-card" id="bil-dia">${cab}<div class="bil-vacio">Buscando…</div></div>`;
  if (d.error) return `<div class="bil-card" id="bil-dia">${cab}<div class="bil-vacio">No se pudo leer ese día (¿sin conexión?).</div></div>`;
  const movs = _bilDelDia(d.todos, BIL.vista).sort((a, b) => String(b.ts || '').localeCompare(String(a.ts || '')));
  const t = bilSumar(movs);
  const faltan = BIL.inicio ? bilFaltanDelDia(movs, BIL.inicio, BIL.dias) : [];
  const sumado = (BIL.dias || []).includes(d.fecha);
  const fila = m => _bilFila(m).replace('<div class="bil-mov"', `<div class="bil-mov${BIL.inicio && !bilCuenta_(m, BIL.inicio, BIL.dias) ? ' fuera' : ''}"`);
  return `<div class="bil-card" id="bil-dia">${cab}
    <div class="bil-res">
      <div><small>Entró</small><b class="ing">${bilPlata(t.ingresos)}</b></div>
      <div><small>${per ? 'Gasté' : 'Salió'}</small><b class="eg">${bilPlata(t.egresos)}</b></div>
      <div><small>Quedó</small><b>${bilPlata(t.ingresos - t.egresos)}</b></div>
    </div>
    <div class="bil-lista">${movs.length ? movs.map(fila).join('') : `<div class="bil-vacio">Nada anotado ese día${per ? ' en personal' : ' en el negocio'}.</div>`}</div>
    ${faltan.length && !sumado ? `<div class="bil-duda">Este día es de antes de que la Billetera empezara a contar: ${faltan.length === movs.length ? 'no está sumado' : faltan.length + ' de estos no se cuentan'}.</div>
      <div class="bil-fbtn"><button type="button" class="ok" style="grid-column:1/-1;width:100%" onclick="bilSumarDia(false)">➕ Sumar este día</button></div>` : ''}
    ${!per ? `<button type="button" class="bil-traer" onclick="bilTraerCobros('${d.fecha}')">📥 Traer los cobros de este día <small>transferencias, MercadoPago y tarjetas</small></button>` : ''}
    ${sumado ? `<div class="bil-fbtn"><span class="bil-ok-dia">✓ Día sumado a la Billetera</span><button type="button" onclick="bilSumarDia(true)">➖ Sacar este día</button></div>` : ''}
  </div>`;
}

// ── 📥 Traer los cobros digitales de un día (cobros-billetera.js) ──
// Alan (12/12): "las transferencias de hoy y las tarjetas, todo de hoy, no se
// pasaron a la billetera". La caja lo hace sola desde las 20:00; esto es para
// hacerlo a mano cuando se quiera (o un día que quedó sin pasar). Muestra
// primero cuánto va a entrar y pregunta.
async function bilTraerCobros(fecha) {
  if (typeof cbPasarDia !== 'function') { alert('Falta cobros-billetera.js (recargá con Ctrl+Shift+R)'); return; }
  const f = bilFechaValida(fecha);
  if (!f) return;
  try {
    const plan = await cbPasarDia(f, true);
    const van = plan.filter(p => !p.salta);
    const lineas = plan.map(p => `${p.clave === 'mp' ? '📱' : p.clave === 'tarjetas' ? '💳' : '🏦'} ${p.lbl}: ${
      p.salta === 'ya anotado en el cierre' ? 'ya anotado al cerrar la caja'
      : p.salta === 'ya estaba' ? bilPlata(p.monto) + ' (ya estaba)'
      : p.salta ? 'nada' : bilPlata(p.monto) + (p.dif !== p.monto ? ` (corrige ${p.dif > 0 ? '+' : '−'}${bilPlata(Math.abs(p.dif)).replace('−', '')})` : '')}`);
    const dd = bilFechaTxt(f);
    if (!van.length) { alert(`📥 Cobros de ${dd}\n\n${lineas.join('\n')}\n\nNo hay nada nuevo para pasar.`); return; }
    if (!confirm(`📥 Pasar a la Billetera (negocio) los cobros de ${dd}\n\n${lineas.join('\n')}\n\nLas tarjetas van sin la comisión (lo que deposita Getnet), a la cuenta Banco.\n\n¿Los paso?`)) return;
    const hechos = await cbPasarDia(f);
    alert(hechos.length ? '✅ Listo: ' + hechos.map(h => `${h.lbl} ${bilPlata(h.monto)}`).join(' · ') : 'No había nada nuevo (ya estaba pasado).');
    if (BIL.dia && BIL.dia.fecha === f) bilVerDia(f);
  } catch (e) { console.error('[billetera] traer cobros:', e); alert('No se pudo (¿sin conexión?)'); }
}

async function bilArrancar() {
  const u = await requireAuth('login.html?next=billetera.html');
  if (!u) return;
  if (typeof tpCuentaDueno === 'function' && !tpCuentaDueno()) {
    document.getElementById('bil-app').innerHTML = '<div class="bil-vacio">🔒 La billetera es solo del dueño.</div>';
    return;
  }
  try { const v = localStorage.getItem('bilVista'); BIL.vista = v === 'personal' || v === 'todo' ? v : 'negocio'; } catch (e) {}
  try { BIL.oculto = localStorage.getItem('bilOculto') === '1'; } catch (e) {}
  bilBloqueoArrancar();   // 🔒 Face ID / PIN, antes de mostrar nada
  BIL.unsubIni = _bilIniRef().onSnapshot(d => {
    BIL.inicio = (d.exists && d.data().inicio) || null; BIL.inicioLeido = true;
    BIL.dias = (d.exists && Array.isArray(d.data().dias)) ? d.data().dias : [];
    bilPintar();
  }, e => { console.error('[billetera] inicio:', e); BIL.inicioLeido = true; });
  bilEscucharSaldo();
  bilEscucharPersonal();
  bilEscucharMes();
  bilEscucharFijos();
  bilEscucharDeudas();
  bilPintar();
  _bilAtenderPedido();   // 🗣️ lo que llegó de Siri (si llegó)
}

function bilEscucharSaldo() {
  BIL.unsubSaldo = _bilSaldoRef().onSnapshot(d => { BIL.negSaldo = d.exists ? d.data() : null; bilPintar(); },
    e => console.error('[billetera] saldo:', e));
}
function bilEscucharPersonal() {
  BIL.unsubPer = _bilCol().where('billetera', '==', 'personal').onSnapshot(s => {
    BIL.personal = s.docs.map(d => ({ id: d.id, ...d.data() }));
    bilPintar();
  }, e => console.error('[billetera] personal:', e));
}
// Lo del negocio, solo el mes que se mira. Se escucha en vivo: el cierre de
// la caja que se hace en el local aparece acá al toque.
function bilEscucharMes() {
  if (BIL.unsubNeg) BIL.unsubNeg();
  const ini = BIL.mes + '-01', fin = BIL.mes + '-31';
  BIL.unsubNeg = _bilCol().where('fecha', '>=', ini).where('fecha', '<=', fin).onSnapshot(s => {
    // Sin lo personal ni las boletas/facturas guardadas (billetera: 'adjunto')
    BIL.negMes = s.docs.map(d => ({ id: d.id, ...d.data() })).filter(m => !m.billetera);
    bilPintar();
  }, e => console.error('[billetera] negocio:', e));
}

function bilVista(v) {
  BIL.vista = v === 'personal' || v === 'todo' ? v : 'negocio';
  try { localStorage.setItem('bilVista', BIL.vista); } catch (e) {}
  BIL.form = null;
  bilPintar();
}
function bilMover(n) { BIL.mes = bilMesMover(BIL.mes, n); bilEscucharMes(); bilPintar(); }

function _bilNegCuentas() {
  const s = BIL.negSaldo || {};
  const c = s.cuentas || { efectivo: Number(s.saldo) || 0, banco: 0, mp: 0 };
  return { efectivo: Number(c.efectivo) || 0, banco: Number(c.banco) || 0, mp: Number(c.mp) || 0 };
}
// ── 🧮 Todo junto (Alan, 12/12): cuánto tengo en total, negocio + personal,
// en efectivo, en transferencia (banco) y en MercadoPago. Solo para mirar:
// lo que se anota o se ajusta va en su pestaña (negocio o personal).
function bilTodoJunto(neg, per) {
  const c = {};
  Object.keys(BIL_CUENTAS).forEach(k => { c[k] = { negocio: Number(neg && neg[k]) || 0, personal: Number(per && per[k]) || 0 }; c[k].total = c[k].negocio + c[k].personal; });
  const sum = q => Object.keys(c).reduce((s, k) => s + c[k][q], 0);
  return { cuentas: c, negocio: sum('negocio'), personal: sum('personal'), total: sum('total') };
}
function _bilTodoHtml() {
  const t = bilTodoJunto(_bilNegCuentas(), bilSumar(bilDesdeInicio(BIL.personal, BIL.inicio, BIL.dias)).cuentas);
  const nombre = { efectivo: 'Efectivo', banco: 'Transferencia', mp: 'MercadoPago' };
  const pct = k => t.total > 0 ? Math.max(0, Math.round(t.cuentas[k].total * 100 / t.total)) : 0;
  return `<section class="bil-saldo todo">
      <div class="bil-saldo-cab"><span>Tengo en total (negocio + personal)</span></div>
      <b class="bil-saldo-num">${bilM(t.total)}</b>
      <div class="bil-reparto">${Object.keys(BIL_CUENTAS).map(k => `<i class="c-${k}" style="width:${pct(k)}%"></i>`).join('')}</div>
      <div class="bil-cuentas">${Object.entries(BIL_CUENTAS).map(([k, c]) => `<div class="fija"><i class="bil-cta-ico c-${k}">${c.ico}</i><small>${nombre[k]}</small><b>${bilM(t.cuentas[k].total)}</b></div>`).join('')}</div>
    </section>
    <section class="bil-sec">
      <table class="bil-tabla">
        <tr><th></th><th>🏪 Negocio</th><th>🏠 Personal</th><th>Total</th></tr>
        ${Object.entries(BIL_CUENTAS).map(([k, c]) => `<tr><td>${c.ico} ${{ efectivo: 'Efectivo', banco: 'Transfer.', mp: 'MP' }[k]}</td><td>${bilM(t.cuentas[k].negocio)}</td><td>${bilM(t.cuentas[k].personal)}</td><td><b>${bilM(t.cuentas[k].total)}</b></td></tr>`).join('')}
        <tr class="tot"><td>Total</td><td>${bilM(t.negocio)}</td><td>${bilM(t.personal)}</td><td><b>${bilM(t.total)}</b></td></tr>
      </table>
      <small class="bil-ayuda">Para anotar algo o corregir una cuenta, andá a 🏪 Negocio o 🏠 Personal.</small>
    </section>`;
}

function _bilSaldoActual() {
  // Lo personal se suma desde el "empezar de cero"; lo del negocio sale del
  // saldo de la Caja Dueño (que quedó en $0 con los ajustes de ese momento)
  if (BIL.vista === 'personal') return bilSumar(bilDesdeInicio(BIL.personal, BIL.inicio, BIL.dias));
  const c = _bilNegCuentas();
  return { saldo: c.efectivo + c.banco + c.mp, cuentas: c };
}
function _bilMovsMes() {
  const l = bilDesdeInicio(BIL.vista === 'personal' ? bilDelMes(BIL.personal, BIL.mes) : BIL.negMes, BIL.inicio, BIL.dias);
  return l.slice().sort((a, b) => String(b.ts || b.fecha).localeCompare(String(a.ts || a.fecha)));
}

// ── 🎨 La pantalla (rediseño, Alan 13/12: "que parezca bien profesional, pero
// fácil de usar"). Arriba la plata (con 👁 para tapar los montos cuando hay
// gente al lado), las acciones como botones redondos con nombre, el mes con
// un gráfico por día, en qué se fue y los movimientos agrupados por día.
// Los formularios, el dictado, el detalle de un movimiento y los ajustes se
// abren en una hoja que sube desde abajo (#bil-capa), aparte de la pantalla:
// así lo que llega en vivo de la caja no borra lo que estás escribiendo.
function bilPintar() {
  if (typeof document === 'undefined' || !document.getElementById) return;   // (sin pantalla: pruebas)
  const app = document.getElementById('bil-app');
  if (!app) return;
  if (typeof document.body !== 'undefined' && document.body && document.body.classList) document.body.classList.toggle('oculto', !!BIL.oculto);
  const hoyEl = document.getElementById('bil-hoy');
  if (hoyEl) hoyEl.textContent = bilFechaLarga(bilHoyAR());
  const ojo = document.getElementById('bil-ojo');
  if (ojo) { ojo.textContent = BIL.oculto ? '🙈' : '👁'; ojo.title = BIL.oculto ? 'Mostrar montos' : 'Tapar montos'; }
  const per = BIL.vista === 'personal';
  const tot = _bilSaldoActual();
  const movs = _bilMovsMes();
  const mes = bilSumar(movs);
  const cats = bilPorCategoria(movs);
  const totCats = cats.reduce((a, c) => a + c.total, 0) || 1;
  app.innerHTML = `
    ${BIL.inicioLeido && !BIL.inicio ? `<div class="bil-cero"><b>🧹 ¿Arrancás de cero?</b><span>La Billetera muestra el historial viejo de la Caja Dueño. Podés empezar hoy con los saldos en $0 (no se borra nada).</span><button type="button" onclick="bilEmpezarDeCero()">Empezar de cero</button></div>` : ''}
    <nav class="bil-tabs">
      <button type="button" class="${BIL.vista === 'negocio' ? 'on' : ''}" onclick="bilVista('negocio')">🏪 Negocio</button>
      <button type="button" class="${per ? 'on' : ''}" onclick="bilVista('personal')">🏠 Personal</button>
      <button type="button" class="${BIL.vista === 'todo' ? 'on' : ''}" onclick="bilVista('todo')">🧮 Todo</button>
    </nav>
    ${BIL.vista === 'todo' ? _bilTodoHtml() : `
    ${_bilFijosAvisoHtml()}
    <section class="bil-saldo ${per ? 'per' : 'neg'}">
      <div class="bil-saldo-cab"><span>${per ? 'Mi plata · personal' : 'Plata del negocio'}</span><small>${bilMesTxt(BIL.mes)}</small></div>
      <b class="bil-saldo-num">${bilM(tot.saldo)}</b>
      <div class="bil-saldo-mes"><span class="ing">↗ ${bilM(mes.ingresos)}</span><span class="eg">↘ ${bilM(mes.egresos)}</span></div>
      <div class="bil-cuentas">${Object.entries(BIL_CUENTAS).map(([k, c]) => `<button type="button" onclick="bilAjustar('${k}')" title="Tocá para poner cuánto hay de verdad">
        <i class="bil-cta-ico c-${k}">${c.ico}</i><small>${k === 'banco' ? 'Banco' : c.lbl}</small><b>${bilM(tot.cuentas[k])}</b></button>`).join('')}</div>
      <small class="bil-ayuda">Tocá una cuenta para poner cuánto hay de verdad.</small>
    </section>
    <div class="bil-acciones">
      <button type="button" class="ac-ing" onclick="bilForm('ingreso')"><i>＋</i><span>Ingreso</span></button>
      <button type="button" class="ac-eg" onclick="bilForm('egreso')"><i>−</i><span>Gasto</span></button>
      <button type="button" class="ac-mov" onclick="bilForm('pase')"><i>⇄</i><span>Mover</span></button>
      ${per ? '' : `<button type="button" class="ac-per" onclick="bilForm('apersonal')"><i>➜</i><span>A personal</span></button>`}
      <button type="button" class="ac-ia" onclick="bilDictar()"><i>🎤</i><span>Dictar</span></button>
      <button type="button" class="ac-ia" onclick="bilComprobante()"><i>📷</i><span>Boleta</span></button>
      ${!per ? `<button type="button" class="ac-cob" onclick="bilTraerCobros(bilHoyAR())"><i>📥</i><span>Cobros de hoy</span></button>` : ''}
    </div>
    ${_bilFijosHtml()}
    ${_bilDeudasHtml()}
    <section class="bil-sec">
      <div class="bil-mes">
        <button type="button" onclick="bilMover(-1)" aria-label="Mes anterior">‹</button><b>${bilMesTxt(BIL.mes)}</b><button type="button" onclick="bilMover(1)" aria-label="Mes siguiente">›</button>
      </div>
      <div class="bil-res">
        <div><small>Entró</small><b class="ing">${bilM(mes.ingresos)}</b></div>
        <div><small>${per ? 'Gasté' : 'Salió'}</small><b class="eg">${bilM(mes.egresos)}</b></div>
        <div><small>Quedó</small><b>${bilM(mes.ingresos - mes.egresos)}</b></div>
      </div>
      ${_bilGrafico(movs)}
      <label class="bil-ver-dia">📅 Ver lo de un día <input type="date" max="${bilHoyAR()}" value="${BIL.dia ? BIL.dia.fecha : ''}" onchange="bilVerDia(this.value)"></label>
    </section>
    <div>${_bilDiaHtml()}</div>
    ${cats.length ? `<section class="bil-sec"><div class="bil-sec-t">¿En qué se fue?</div>${cats.map((c, i) => `
      <div class="bil-cat"><span><i style="background:${BIL_COLORES[i % BIL_COLORES.length]}"></i>${BIL_CAT_ICO[c.cat] || '•'} ${_bilEsc(c.cat)}</span><b>${bilM(c.total)}</b><em>${Math.round(c.total * 100 / totCats)}%</em>
        <div class="bil-cat-bar"><i style="width:${Math.max(3, Math.round(c.total * 100 / totCats))}%;background:${BIL_COLORES[i % BIL_COLORES.length]}"></i></div></div>`).join('')}</section>` : ''}
    <section class="bil-sec">
      <div class="bil-sec-t">Movimientos</div>
      <div class="bil-lista">${_bilListaHtml(movs)}</div>
    </section>
    `}
    <button type="button" class="bil-pie" onclick="bilAjustesAbrir()">⚙️ Ajustes de la Billetera${BIL.inicio ? ` · cuenta desde el ${bilDiaInicio(BIL.inicio).slice(8, 10)}/${bilDiaInicio(BIL.inicio).slice(5, 7)}` : ''}</button>`;
  _bilPintarCapa();
}

// Un monto en pantalla (se tapa con 👁)
function bilM(n) { return `<span class="m">${bilPlata(n)}</span>`; }
function bilOcultar() {
  BIL.oculto = !BIL.oculto;
  try { localStorage.setItem('bilOculto', BIL.oculto ? '1' : ''); } catch (e) {}
  bilPintar();
}
const _BIL_MESES_L = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
function bilFechaLarga(f) {
  const d = new Date(f + 'T12:00:00Z');
  const t = `${_BIL_DIAS_SEM[d.getUTCDay()]} ${d.getUTCDate()} de ${_BIL_MESES_L[d.getUTCMonth()]}`;
  return t.charAt(0).toUpperCase() + t.slice(1);
}
const BIL_COLORES = ['#f7c641', '#a78bfa', '#fb7185', '#34d399', '#60a5fa', '#f472b6', '#fb923c', '#94a3b8'];
const BIL_CAT_ICO = {
  Alquiler: '🏠', Proveedores: '📦', Impuestos: '🧾', Sueldos: '👥', Servicios: '💡', Mercadería: '🛒', Otros: '•',
  'Retiro de caja': '🏧', Cobro: '💵', Comida: '🍔', Casa: '🏡', Transporte: '🚗', Salidas: '🎉', Salud: '💊', Ropa: '👕',
  'Del negocio': '🏪', Sueldo: '💼',
};
function _bilIcono(m) {
  const o = m.origen || '';
  if (m.tipo === 'pase') return '⇄';
  if (m.tipo === 'ajuste') return '⚖️';
  if (o === 'retiro') return '🏧';
  if (o === 'cierre-banco') return '🏦';
  if (o === 'cierre-mp') return '📱';
  if (o === 'cierre-tarjetas') return '💳';
  if (/^cierre/.test(o) || (!o && /cierre/i.test(m.desc || '') && m.tipo === 'ingreso')) return '🏪';
  return BIL_CAT_ICO[m.cat] || (m.tipo === 'egreso' ? '↘' : '↗');
}

// Los movimientos del mes, agrupados por día ("Hoy", "Ayer", "martes 09/12")
function _bilListaHtml(movs) {
  if (!movs.length) return `<div class="bil-vacio"><span>🗒️</span>Nada anotado en ${bilMesTxt(BIL.mes)}.<small>Usá ＋ Ingreso, − Gasto o 🎤 Dictar.</small></div>`;
  const porDia = {};
  movs.forEach(m => { const f = String(m.fecha || ''); (porDia[f] = porDia[f] || []).push(m); });
  return Object.keys(porDia).sort().reverse().map(f => {
    const t = bilSumar(porDia[f]), neto = t.ingresos - t.egresos;
    const nom = /^\d{4}-\d{2}-\d{2}$/.test(f) ? bilFechaTxt(f) : 'Sin fecha';
    return `<div class="bil-dia-t"><span>${nom.charAt(0).toUpperCase() + nom.slice(1)}</span><small class="${neto >= 0 ? 'ing' : 'eg'}">${neto >= 0 ? '+' : ''}${bilM(neto)}</small></div>` +
      porDia[f].map(_bilFila).join('');
  }).join('');
}

// Un gráfico de barras por día del mes: lo que entró (arriba) y lo que salió
// (abajo). Tocar un día abre "Ver lo de un día".
function _bilGrafico(movs) {
  const [a, mm] = String(BIL.mes).split('-').map(Number);
  if (!a || !mm) return '';
  const dias = new Date(Date.UTC(a, mm, 0)).getUTCDate();
  const ing = new Array(dias + 1).fill(0), eg = new Array(dias + 1).fill(0);
  (movs || []).forEach(m => {
    const d = Number(String(m.fecha || '').slice(8, 10));
    if (!d || d > dias) return;
    if (m.tipo === 'ingreso') ing[d] += Number(m.monto) || 0;
    else if (m.tipo === 'egreso') eg[d] += Number(m.monto) || 0;
  });
  const max = Math.max(0, ...ing, ...eg);
  if (!max) return '';
  const hoy = bilHoyAR(), W = dias * 10, H = 28;
  let barras = '';
  for (let d = 1; d <= dias; d++) {
    const f = `${BIL.mes}-${String(d).padStart(2, '0')}`, x = (d - 1) * 10 + 1.5;
    const hi = Math.round(ing[d] / max * H * 10) / 10, he = Math.round(eg[d] / max * H * 10) / 10;
    barras += `<g class="bil-g-d" onclick="bilVerDia('${f}')"><title>${d}/${mm}: entró ${bilPlata(ing[d])} · salió ${bilPlata(eg[d])}</title>
      <rect x="${x - 1.5}" y="0" width="10" height="${H * 2 + 2}" class="bil-g-hit"></rect>
      ${f === hoy ? `<circle cx="${x + 3.5}" cy="${H + 1}" r="2" class="bil-g-hoy"></circle>` : ''}
      ${hi ? `<rect x="${x}" y="${H - hi}" width="7" height="${hi}" rx="1.5" class="bil-g-ing"></rect>` : ''}
      ${he ? `<rect x="${x}" y="${H + 2}" width="7" height="${he}" rx="1.5" class="bil-g-eg"></rect>` : ''}</g>`;
  }
  return `<div class="bil-graf"><svg viewBox="0 0 ${W} ${H * 2 + 2}" preserveAspectRatio="none" role="img" aria-label="Entró y salió por día">
    <line x1="0" x2="${W}" y1="${H + 1}" y2="${H + 1}" class="bil-g-eje"></line>${barras}</svg>
    <div class="bil-graf-ej"><span>1</span><span>${Math.ceil(dias / 2)}</span><span>${dias}</span></div></div>`;
}

// ── La hoja que sube desde abajo ──────────────────────────
let _bilCapaUlt = null;
function _bilCapaHtml() {
  const hoja = (html, cerrar) => `<div class="bil-capa-fondo" onclick="${cerrar}"></div><div class="bil-hoja" role="dialog"><div class="bil-hoja-asa"></div>${html}</div>`;
  if (BIL.form) return hoja(_bilFormHtml(), 'bilCancelar()');
  if (BIL.ia) return hoja(_bilIaHtml(), 'bilIaCancelar()');
  if (BIL.panel) return hoja(_bilPanelHtml(), 'bilPanelCerrar()');
  if (BIL.detalle) return hoja(_bilDetalleHtml(), 'bilDetalleCerrar()');
  if (BIL.ajustes) return hoja(_bilAjustesHtml(), 'bilAjustesCerrar()');
  return '';
}
function _bilPintarCapa() {
  if (typeof document === 'undefined' || !document.body) return;
  let capa = document.getElementById('bil-capa');
  if (!capa && document.createElement) { capa = document.createElement('div'); capa.id = 'bil-capa'; document.body.appendChild(capa); }
  if (!capa) return;
  const html = _bilCapaHtml();
  if (html === _bilCapaUlt) return;          // nada cambió: no se toca lo que estás escribiendo
  const guardado = {};
  if (capa.querySelectorAll) capa.querySelectorAll('input[id],textarea[id]').forEach(e => { if (e.type !== 'date') guardado[e.id] = e.value; });
  capa.innerHTML = html;
  _bilCapaUlt = html;
  Object.keys(guardado).forEach(id => { const e = document.getElementById(id); if (e) e.value = guardado[id]; });
  if (document.body.classList) document.body.classList.toggle('bil-capa-on', !!html);
}

// ── El detalle de un movimiento (tocarlo en la lista) ──
function _bilBuscarMov(id) {
  return [...(BIL.negMes || []), ...(BIL.personal || []), ...((BIL.dia && BIL.dia.todos) || [])].find(x => x && x.id === id) || null;
}
function bilDetalle(id) { BIL.detalle = id; BIL.ajustes = false; bilPintar(); }
function bilDetalleCerrar() { BIL.detalle = null; bilPintar(); }
async function bilDetalleBorrar(id) {
  const ok = await bilBorrar(id);
  if (ok) { BIL.detalle = null; bilPintar(); }
}
function _bilDetalleHtml() {
  const m = _bilBuscarMov(BIL.detalle);
  if (!m) return `<div class="bil-vacio">Ese movimiento ya no está.</div><div class="bil-fbtn"><button type="button" onclick="bilDetalleCerrar()">Cerrar</button></div>`;
  const c = BIL_CUENTAS[bilCuenta(m.cuenta)];
  const lista = BIL.vista === 'personal' ? BIL.personal : BIL.negMes;
  const sePuedeBorrar = (lista || []).some(x => x.id === m.id) && m.origen !== 'retiro';
  const tipo = { ingreso: 'Entró', egreso: 'Salió', pase: 'Pase entre cuentas', ajuste: 'Ajuste de saldo' }[m.tipo] || m.tipo;
  const fila = (k, v) => v ? `<div class="bil-det-f"><span>${k}</span><b>${v}</b></div>` : '';
  const anotado = m.ts ? new Date(Date.parse(m.ts) - 3 * 3600e3).toISOString().slice(0, 16).replace('T', ' ') : '';
  return `<div class="bil-det">
    <i class="bil-det-ico">${_bilIcono(m)}</i>
    <div class="bil-det-t">${_bilEsc(m.desc || m.cat || tipo)}</div>
    <b class="bil-det-m ${m.tipo === 'egreso' ? 'eg' : m.tipo === 'ingreso' ? 'ing' : ''}">${m.tipo === 'egreso' ? '−' : m.tipo === 'ingreso' ? '+' : ''}${bilM(Math.abs(Number(m.monto) || 0))}</b>
    ${fila('Tipo', tipo)}
    ${fila('Día', /^\d{4}-\d{2}-\d{2}$/.test(m.fecha || '') ? bilFechaLarga(m.fecha) : '')}
    ${fila('Cuenta', `${c.ico} ${c.lbl}${m.tipo === 'pase' ? ' → ' + BIL_CUENTAS[bilCuenta(m.cuentaDestino)].lbl : ''}`)}
    ${fila('Categoría', m.cat ? _bilEsc(m.cat) : '')}
    ${fila('De dónde vino', m.origen === 'retiro' ? '🏧 Retiro dueño de la caja' : /^cierre/.test(m.origen || '') ? (m.auto ? '🏪 Cobros del día (automático)' : '🏪 Cierre de caja') : m.origen === 'telegram' ? 'Bot de Telegram' : m.dictado ? '🎤 Dictado' : '')}
    ${m.dictado ? `<div class="bil-dicho">“${_bilEsc(m.dictado)}”</div>` : ''}
    ${fila('Anotado', anotado ? anotado.slice(8, 10) + '/' + anotado.slice(5, 7) + ' ' + anotado.slice(11) : '')}
    ${m.adjuntoId ? `<button type="button" class="bil-adj grande" onclick="bilVerAdjunto('${_bilEsc(m.adjuntoId)}', event)">📎 Ver boleta / factura</button>` : ''}
    ${m.origen === 'retiro' ? '<small class="bil-ayuda">Vino de la caja del local: si está mal, se corrige desde la caja del día.</small>' : ''}
    <div class="bil-fbtn">${sePuedeBorrar ? `<button type="button" class="borrar" onclick="bilDetalleBorrar('${_bilEsc(m.id)}')">🗑 Borrar</button>` : '<span></span>'}<button type="button" class="ok" onclick="bilDetalleCerrar()">Listo</button></div>
  </div>`;
}

// ── ⚙️ Ajustes: desde cuándo cuenta y empezar de cero ──
// Los pasos para armar el atajo en el iPhone (app Atajos)
function bilLinkSiri() { return (typeof location !== 'undefined' ? location.origin : 'https://stock-celulares-final.vercel.app') + '/billetera.html?dictar='; }
function _bilSiriAyudaHtml() {
  return `<div class="bil-siri">
    <ol>
      <li>Abrí la app <b>Atajos</b> → <b>＋</b> (atajo nuevo).</li>
      <li>Agregá la acción <b>Dictar texto</b> (idioma: Español).</li>
      <li>Agregá <b>Codificar URL</b> (usa el texto dictado).</li>
      <li>Agregá <b>Abrir URL</b> y pegá este link, y al final elegí la variable <b>Texto codificado</b>:
        <code>${_bilEsc(bilLinkSiri())}</code>
        <button type="button" class="bil-adj" onclick="bilCopiarLinkSiri()">📋 Copiar link</button></li>
      <li>Ponele de nombre <b>Anotar en la billetera</b>. Listo: <i>"Oye Siri, anotar en la billetera"</i>.</li>
    </ol>
    <small class="bil-ayuda">Se abre la Billetera con lo que dijiste ya armado; revisás y tocás ✅ Anotar. Nada se guarda solo.</small>
  </div>`;
}
async function bilCopiarLinkSiri() {
  try { await navigator.clipboard.writeText(bilLinkSiri()); alert('📋 Link copiado. Pegalo en la acción "Abrir URL" del atajo.'); }
  catch (e) { prompt('Copiá este link:', bilLinkSiri()); }
}

function bilAjustesAbrir() { BIL.ajustes = true; BIL.detalle = null; bilPintar(); }
function bilAjustesCerrar() { BIL.ajustes = false; bilPintar(); }
function _bilAjustesHtml() {
  const dd = BIL.inicio ? bilDiaInicio(BIL.inicio) : '';
  return `<div class="bil-tit">⚙️ Ajustes de la Billetera</div>
    ${dd ? `<div class="bil-det-f"><span>Cuenta desde</span><b>${bilFechaLarga(dd)} · ${dd.slice(0, 4)}</b></div>` : '<div class="bil-ayuda">Todavía no empezaste de cero: se ve todo el historial de la Caja Dueño.</div>'}
    ${(BIL.dias || []).length ? `<div class="bil-det-f"><span>Días sumados</span><b>${BIL.dias.map(x => x.slice(8, 10) + '/' + x.slice(5, 7)).join(', ')}</b></div>` : ''}
    <div class="bil-aj-lista">
      ${BIL.inicio ? `<button type="button" onclick="bilAjustesCerrar(); bilContarDesde()"><b>📅 Contar desde otro día</b><small>La Billetera arranca a las 00:00 del día que elijas</small></button>` : ''}
      <button type="button" onclick="bilAjustesCerrar(); bilEmpezarDeCero()"><b>🧹 ${BIL.inicio ? 'Volver a empezar de cero' : 'Empezar de cero'}</b><small>Saldos en $0 desde hoy · no se borra nada</small></button>
      <button type="button" onclick="bilAjustesCerrar(); bilOcultar()"><b>${BIL.oculto ? '👁 Mostrar los montos' : '🙈 Tapar los montos'}</b><small>Para cuando hay gente al lado</small></button>
      <button type="button" onclick="BIL.siriAyuda = !BIL.siriAyuda; bilPintar()"><b>🗣️ Anotar con Siri</b><small>"Oye Siri, anotar en la billetera"</small></button>
      <button type="button" onclick="bilAjustesCerrar(); bilSiriCrearClave()"><b>🗣️ Atajos de Siri (que te conteste en voz)</b><small>Cuánta plata tengo · cómo va la caja · equipos listos · cuánto sale · buscar orden</small></button>
      <button type="button" onclick="bilAjustesCerrar(); BIL.panel = { tipo: 'fijos' }; bilPintar()"><b>📌 Gastos fijos</b><small>${(BIL.fijos || []).length ? (BIL.fijos || []).length + ' cargados · ' : ''}alquiler, luz, sueldos… con el día que vencen</small></button>
      ${bilBloqueoCfg()
        ? `<button type="button" onclick="bilAjustesCerrar(); bilBloqueoSacar()"><b>🔓 Sacar el bloqueo</b><small>Ahora se abre con ${bilBloqueoCfg().tipo === 'faceid' ? 'Face ID' : 'PIN'} en este aparato</small></button>`
        : `<button type="button" onclick="bilAjustesCerrar(); bilBloqueoActivar()"><b>🔒 Bloquear con Face ID</b><small>Pide la cara (o un PIN) al abrir la Billetera en este aparato</small></button>`}
    </div>
    ${BIL.siriAyuda ? _bilSiriAyudaHtml() : ''}
    <div class="bil-fbtn"><span></span><button type="button" class="ok" onclick="bilAjustesCerrar()">Listo</button></div>`;
}

function _bilFila(m) {
  const c = BIL_CUENTAS[bilCuenta(m.cuenta)];
  const auto = /^cierre/.test(m.origen || '') || (!m.origen && /cierre/i.test(m.desc || '') && m.tipo === 'ingreso');
  const signo = m.tipo === 'egreso' ? '−' : m.tipo === 'pase' ? '⇄ ' : m.tipo === 'ajuste' ? (Number(m.monto) < 0 ? '−' : '+') : '+';
  const cls = m.tipo === 'egreso' ? 'eg' : m.tipo === 'pase' || m.tipo === 'ajuste' ? '' : 'ing';
  const destino = m.tipo === 'pase' ? ` → ${BIL_CUENTAS[bilCuenta(m.cuentaDestino)].lbl}` : '';
  return `<div class="bil-mov" onclick="bilDetalle('${_bilEsc(m.id)}')" title="Tocá para ver el detalle">
    <i class="bil-mov-ico ${cls || 'neu'}">${_bilIcono(m)}</i>
    <div class="bil-mov-tx"><b>${_bilEsc(m.desc || m.cat || (m.tipo === 'egreso' ? 'Gasto' : 'Ingreso'))}</b>
      <small>${c.ico} ${c.lbl}${destino}${m.cat ? ' · ' + _bilEsc(m.cat) : ''}${auto ? ' · 🏪 del cierre de caja' : ''}${m.origen === 'retiro' ? ' · 🏧 retiro de la caja' : ''}${m.dictado ? ' · 🎤' : ''}</small>
      ${m.adjuntoId ? `<button type="button" class="bil-adj" onclick="bilVerAdjunto('${_bilEsc(m.adjuntoId)}', event)">📎 Ver boleta / factura</button>` : ''}</div>
    <b class="bil-mov-m ${cls}"><span class="m">${signo}${bilPlata(Math.abs(Number(m.monto) || 0)).replace('−', '')}</span></b></div>`;
}

// ── Anotar ────────────────────────────────────────────────
// ── 📅 Fechas (Alan, 12/12) ──
// Una fecha AAAA-MM-DD que existe, no es del futuro y es de los últimos 2 años
function bilFechaValida(f, hoy) {
  const s = String(f || ''), h = hoy || bilHoyAR();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return '';
  const t = Date.parse(s + 'T12:00:00Z');
  if (!isFinite(t) || new Date(t).toISOString().slice(0, 10) !== s || s > h || Date.parse(h + 'T12:00:00Z') - t > 730 * 864e5) return '';
  return s;
}
const _BIL_DIAS_SEM = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
function bilFechaTxt(f, hoy) {
  const h = hoy || bilHoyAR();
  if (f === h) return 'hoy';
  if (f === bilHoyAR(Date.parse(h + 'T15:00:00Z') - 864e5)) return 'ayer';
  return `${_BIL_DIAS_SEM[new Date(f + 'T12:00:00Z').getUTCDay()]} ${f.slice(8, 10)}/${f.slice(5, 7)}`;
}
// Hoy / Ayer / otro día. `alCambiar` lleva % donde va la fecha elegida.
function _bilFechaHtml(fecha, alCambiar) {
  const hoy = bilHoyAR(), ayer = bilHoyAR(Date.now() - 864e5), f = fecha || hoy;
  const ir = v => alCambiar.replace('%', `'${v}'`);
  return `<div class="bil-lbl">¿Cuándo fue?</div><div class="bil-chips bil-fechas">
    <button type="button" class="bil-chip${f === hoy ? ' on' : ''}" onclick="${ir(hoy)}">Hoy</button>
    <button type="button" class="bil-chip${f === ayer ? ' on' : ''}" onclick="${ir(ayer)}">Ayer</button>
    <input type="date" class="bil-fecha-in${f !== hoy && f !== ayer ? ' on' : ''}" max="${hoy}" value="${f}" title="Otro día"
      onchange="if (bilFechaValida(this.value)) { ${alCambiar.replace('%', 'this.value')} }">
  </div>${f !== hoy && f !== ayer ? `<small class="bil-fecha-txt">📅 ${bilFechaTxt(f)}</small>` : ''}`;
}

function bilForm(tipo) {
  const per = BIL.vista === 'personal';
  BIL.detalle = null; BIL.ajustes = false; BIL.panel = null;
  BIL.form = { tipo, fecha: bilHoyAR(), cuenta: tipo === 'pase' ? 'banco' : 'efectivo', destino: 'efectivo',
    cat: tipo === 'apersonal' ? '' : ((BIL_CATS[per ? 'personal' : 'negocio'][tipo === 'egreso' ? 'gasto' : 'ingreso'] || [])[0] || '') };
  if (tipo === 'pase') BIL.form.cat = '';
  bilPintar();
  setTimeout(() => document.getElementById('bil-monto')?.focus(), 60);
}
function bilFormSet(k, v) { if (BIL.form) { BIL.form[k] = v; const keep = _bilLeerForm(); bilPintar(); _bilRestaurarForm(keep); } }
function _bilLeerForm() { return { monto: document.getElementById('bil-monto')?.value || '', desc: document.getElementById('bil-desc')?.value || '' }; }
function _bilRestaurarForm(x) { const a = document.getElementById('bil-monto'), b = document.getElementById('bil-desc'); if (a) a.value = x.monto; if (b) b.value = x.desc; }
function bilCancelar() { BIL.form = null; bilPintar(); }

function _bilFormHtml() {
  const f = BIL.form, per = BIL.vista === 'personal';
  const chips = (campo, val) => Object.entries(BIL_CUENTAS).map(([k, c]) =>
    `<button type="button" class="bil-chip${val === k ? ' on' : ''}" onclick="bilFormSet('${campo}','${k}')">${c.ico} ${c.lbl}</button>`).join('');
  const cats = f.tipo === 'pase' || f.tipo === 'apersonal' ? [] : BIL_CATS[per ? 'personal' : 'negocio'][f.tipo === 'egreso' ? 'gasto' : 'ingreso'];
  const tit = { ingreso: '＋ Ingreso', egreso: '− Gasto', pase: '⇄ Pasar entre cuentas', apersonal: '➡️ Pasar del negocio a mi billetera personal' }[f.tipo];
  return `<div class="bil-card">
    <div class="bil-tit">${tit}</div>
    <input id="bil-monto" class="bil-in" type="number" inputmode="numeric" placeholder="Monto $" min="1" value="${f.monto ? _bilEsc(f.monto) : ''}">
    ${cats.length ? `<div class="bil-lbl">¿De qué es?</div><div class="bil-chips">${cats.map(c => `<button type="button" class="bil-chip${f.cat === c ? ' on' : ''}" onclick="bilFormSet('cat', ${JSON.stringify(c).replace(/"/g, '&quot;')})">${_bilEsc(c)}</button>`).join('')}</div>` : ''}
    <div class="bil-lbl">${f.tipo === 'egreso' ? 'Lo pagué con' : f.tipo === 'ingreso' ? 'Entra en' : f.tipo === 'apersonal' ? 'Sale del negocio de' : 'Sale de'}</div>
    <div class="bil-chips">${chips('cuenta', f.cuenta)}</div>
    ${f.tipo === 'pase' || f.tipo === 'apersonal' ? `<div class="bil-lbl">${f.tipo === 'apersonal' ? 'Entra en mi billetera personal en' : 'Va a'}</div><div class="bil-chips">${chips('destino', f.destino)}</div>` : ''}
    ${f.tipo === 'apersonal' ? '' : `<input id="bil-desc" class="bil-in" type="text" maxlength="80" placeholder="Detalle (opcional)" value="${_bilEsc(f.desc || '')}">`}
    ${_bilFechaHtml(f.fecha, "bilFormSet('fecha', %)")}
    <div class="bil-fbtn"><button type="button" onclick="bilCancelar()">Cancelar</button><button type="button" class="ok" onclick="bilGuardar(this)">Guardar</button></div>
  </div>`;
}

// Lo que mueve en el saldo del negocio (el mismo documento que la Caja Dueño)
async function _bilAplicarNegocio(mov, quitar) {
  if (!(Number(mov && mov.monto))) return;
  const d = bilEfecto(mov), s = quitar ? -1 : 1, inc = firebase.firestore.FieldValue.increment;
  await _bilSaldoRef().set({
    saldo: inc(s * d.saldo), ingresos: inc(s * d.ingresos), egresos: inc(s * d.egresos),
    cuentas: { efectivo: inc(s * d.cuentas.efectivo), banco: inc(s * d.cuentas.banco), mp: inc(s * d.cuentas.mp) },
    updatedAt: new Date().toISOString(),
  }, { merge: true });
}

async function bilGuardar(btn) {
  const f = BIL.form;
  if (!f) return;
  const monto = Math.round(Number(document.getElementById('bil-monto')?.value) || 0);
  const desc = String(document.getElementById('bil-desc')?.value || '').trim();
  if (monto <= 0) { alert('Poné un monto'); return; }
  if ((f.tipo === 'pase') && f.cuenta === f.destino) { alert('Elegí dos cuentas distintas'); return; }
  const per = BIL.vista === 'personal';
  // El día que elegiste (Alan, 12/12: "cargar lo de tal día"). `ts` es cuándo
  // se anotó: por eso cuenta aunque el día sea de antes del arranque.
  const fecha = bilFechaValida(f.fecha) || bilHoyAR(), ts = new Date().toISOString();
  if (btn) btn.disabled = true;
  try {
    if (f.tipo === 'apersonal') {
      const [neg, perMov] = bilPaseAPersonal(monto, f.cuenta, f.destino, fecha, ts);
      await _bilCol().add(neg); await _bilAplicarNegocio(neg);
      await _bilCol().add(perMov);
    } else {
      const mov = { fecha, ts, tipo: f.tipo, monto, cuenta: bilCuenta(f.cuenta),
        desc: desc || f.cat || (f.tipo === 'pase' ? `${BIL_CUENTAS[f.cuenta].lbl} → ${BIL_CUENTAS[f.destino].lbl}` : f.tipo === 'egreso' ? 'Gasto' : 'Ingreso') };
      if (f.cat) mov.cat = f.cat;
      if (f.fijoId) mov.fijoId = f.fijoId;   // 📌 pago de un gasto fijo (queda "✅ Pagado" ese mes)
      if (f.tipo === 'pase') mov.cuentaDestino = bilCuenta(f.destino);
      if (per) mov.billetera = 'personal';
      await _bilCol().add(mov);
      if (!per) await _bilAplicarNegocio(mov);
    }
    BIL.form = null;
    bilPintar();
  } catch (e) {
    console.error('[billetera] guardar:', e);
    alert('No se pudo guardar (¿sin conexión?)');
    if (btn) btn.disabled = false;
  }
}

// "En el banco tengo $X": la diferencia queda como ajuste (no cuenta como
// ingreso ni gasto del mes). Sirve para arrancar con lo que ya hay.
function bilAjusteMov(cuenta, actual, real, fecha, ts, personal) {
  const dif = Math.round(Number(real) || 0) - Math.round(Number(actual) || 0);
  if (!dif) return null;
  const c = BIL_CUENTAS[bilCuenta(cuenta)];
  const m = { fecha, ts, tipo: 'ajuste', monto: dif, cuenta: bilCuenta(cuenta), desc: `Ajuste: hay ${bilPlata(real)} en ${c.lbl}` };
  if (personal) m.billetera = 'personal';
  return m;
}
async function bilAjustar(k) {
  const per = BIL.vista === 'personal';
  const actual = _bilSaldoActual().cuentas[bilCuenta(k)] || 0;
  const c = BIL_CUENTAS[bilCuenta(k)];
  const r = prompt(`¿Cuánto hay HOY en ${c.lbl}${per ? ' (personal)' : ' (negocio)'}? La app dice ${bilPlata(actual)}`, '');
  if (r === null) return;
  const real = parseInt(String(r).replace(/[^\d-]/g, ''), 10);
  if (!isFinite(real)) { alert('Poné un número'); return; }
  const m = bilAjusteMov(k, actual, real, bilHoyAR(), new Date().toISOString(), per);
  if (!m) return;
  try {
    await _bilCol().add(m);
    if (!per) await _bilAplicarNegocio(m);
  } catch (e) { console.error('[billetera] ajuste:', e); alert('No se pudo guardar'); }
}

async function bilBorrar(id) {
  const lista = BIL.vista === 'personal' ? BIL.personal : BIL.negMes;
  const m = lista.find(x => x.id === id);
  if (!m) return;
  // Los retiros dueño entran solos desde la caja del día (caja_extra.js): si se
  // borraran acá, la caja los volvería a anotar. Se tocan desde la caja.
  if (m.origen === 'retiro') { alert('Este viene de un 🏧 Retiro dueño de la caja del local. Si está mal, borralo o corregilo desde la caja del día y acá se acomoda solo.'); return; }
  if (!confirm(`¿Borrar "${m.desc || m.cat || 'movimiento'}" de ${bilPlata(m.monto)}?`)) return;
  try {
    await _bilCol().doc(id).delete();
    if (!bilEsPersonal(m)) await _bilAplicarNegocio(m, true);
    // La boleta / factura va con él (si ningún otro movimiento la usa)
    if (m.adjuntoId && ![...BIL.negMes, ...BIL.personal].some(x => x.id !== id && x.adjuntoId === m.adjuntoId)) {
      await _bilCol().doc(m.adjuntoId).delete().catch(() => {});
    }
    return true;
  } catch (e) { console.error('[billetera] borrar:', e); alert('No se pudo borrar'); }
}


// ══════════════════════════════════════════════════════════
//  🎤 DICTAR y 📷 BOLETAS / FACTURAS (Alan, 11/12)
// ══════════════════════════════════════════════════════════
//  "Un botón para grabar mi voz y le digo 'gasté 2000 en repuestos, pero
//  vendí 5000 en otra cosa' y se encarga de anotar todo como corresponde;
//  también que pueda sacar fotos a boletas o subir archivos de facturas".
//  · La voz la pasa a texto el navegador (Web Speech, en castellano). Donde no
//    hay (algunos iPhone con la app instalada), queda el cuadro de texto: el
//    micrófono del teclado escribe lo que decís.
//  · La IA (api/ai.js → billeteraDictado / billeteraComprobante) arma los
//    movimientos. NUNCA se guarda solo: aparecen para revisar, corregir y
//    tocar "Anotar".
//  · La boleta o la factura queda guardada con el movimiento (📎): en la
//    misma colección privada del dueño, como documento aparte (billetera:
//    'adjunto'). Foto achicada a ~700 KB; PDF hasta 700 KB.
const BIL_ADJ_MAX = 700 * 1024;
let _bilRec = null;

function bilCategoriasParaIA() {
  return { negocio_gasto: BIL_CATS.negocio.gasto, negocio_ingreso: BIL_CATS.negocio.ingreso,
           personal_gasto: BIL_CATS.personal.gasto, personal_ingreso: BIL_CATS.personal.ingreso };
}
function bilVozDisponible() {
  return typeof window !== 'undefined' && !!(window.SpeechRecognition || window.webkitSpeechRecognition);
}

// Las propuestas de la IA → filas para revisar (todas tildadas)
function bilPropuestas(movs, def) {
  return (movs || []).filter(m => Number(m && m.monto) > 0).map(m => ({
    ok: true, tipo: m.tipo === 'ingreso' ? 'ingreso' : 'egreso', monto: Math.round(Number(m.monto)),
    desc: String(m.desc || ''), cat: String(m.cat || ''), cuenta: bilCuenta(m.cuenta),
    billetera: m.billetera === 'personal' ? 'personal' : m.billetera === 'negocio' ? 'negocio' : def,
    fecha: /^\d{4}-\d{2}-\d{2}$/.test(m.fecha || '') ? m.fecha : '',
  }));
}
// Una fila revisada → el movimiento que se guarda
function bilMovDePropuesta(p, fecha, ts) {
  const m = { fecha: bilFechaValida(p.fecha) || fecha, ts, tipo: p.tipo === 'ingreso' ? 'ingreso' : 'egreso', monto: Math.round(Number(p.monto) || 0),
    cuenta: bilCuenta(p.cuenta), desc: String(p.desc || '').trim() || p.cat || (p.tipo === 'ingreso' ? 'Ingreso' : 'Gasto') };
  if (p.cat) m.cat = p.cat;
  if (p.billetera === 'personal') m.billetera = 'personal';
  return m;
}

// ── 🎤 Dictar ─────────────────────────────────────────────
function bilDictar() {
  BIL.form = null;
  BIL.ia = { modo: 'voz', texto: '', escuchando: false, pensando: false, props: null, duda: '', error: '' };
  bilPintar();
  if (bilVozDisponible()) bilEscuchar();
  else setTimeout(() => document.getElementById('bil-voz-txt')?.focus(), 60);
}
function bilEscuchar() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR || !BIL.ia) return;
  try { _bilRec && _bilRec.abort(); } catch (e) {}
  const rec = new SR();
  rec.lang = 'es-AR'; rec.interimResults = true; rec.continuous = true;
  const base = BIL.ia.texto ? BIL.ia.texto + ' ' : '';
  rec.onresult = ev => {
    let t = '';
    for (let i = 0; i < ev.results.length; i++) t += ev.results[i][0].transcript;
    if (BIL.ia) { BIL.ia.texto = (base + t).trim(); const el = document.getElementById('bil-voz-txt'); if (el) el.value = BIL.ia.texto; }
  };
  rec.onerror = ev => { if (BIL.ia) { BIL.ia.escuchando = false; if (ev.error === 'not-allowed') BIL.ia.error = 'El navegador no dejó usar el micrófono. Permitilo o escribilo abajo.'; bilPintar(); } };
  rec.onend = () => { if (BIL.ia && BIL.ia.escuchando) { BIL.ia.escuchando = false; bilPintar(); } };
  _bilRec = rec;
  BIL.ia.escuchando = true;
  try { rec.start(); } catch (e) { BIL.ia.escuchando = false; }
  bilPintar();
}
function bilDejarDeEscuchar() {
  try { _bilRec && _bilRec.stop(); } catch (e) {}
  if (BIL.ia) { BIL.ia.escuchando = false; bilPintar(); }
}
async function bilInterpretar() {
  const ia = BIL.ia;
  if (!ia) return;
  const el = document.getElementById('bil-voz-txt');
  if (el) ia.texto = el.value.trim();
  try { _bilRec && _bilRec.stop(); } catch (e) {}
  ia.escuchando = false;
  if (!ia.texto) { ia.error = 'Decí o escribí qué querés anotar.'; bilPintar(); return; }
  ia.pensando = true; ia.error = ''; bilPintar();
  try {
    const res = await apiFetch('/api/ai', { method: 'POST', body: JSON.stringify({ action: 'billeteraDictado',
      data: { texto: ia.texto, billetera: BIL.vista, categorias: bilCategoriasParaIA(), hoy: bilHoyAR() } }) });
    const r = await res.json();
    if (!res.ok || r.error) throw new Error(r.error || 'No se pudo');
    ia.props = bilPropuestas(r.movimientos, BIL.vista);
    ia.duda = r.duda || '';
    if (!ia.props.length) ia.error = ia.duda || 'No encontré montos para anotar.';
  } catch (e) { ia.error = (e && e.message) || 'No se pudo entender (¿sin conexión?)'; }
  ia.pensando = false;
  bilPintar();
}

// ── 📷 Boleta / factura ───────────────────────────────────
function bilComprobante() {
  let inp = document.getElementById('bil-archivo');
  if (!inp) {
    inp = document.createElement('input');
    inp.type = 'file'; inp.id = 'bil-archivo'; inp.accept = 'image/*,application/pdf'; inp.style.display = 'none';
    inp.onchange = () => { const f = inp.files && inp.files[0]; inp.value = ''; if (f) bilLeerArchivo(f); };
    document.body.appendChild(inp);
  }
  inp.click();
}
function _bilFotoAJpeg(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = e => {
      const img = new Image();
      img.onload = () => {
        let lado = 1600, q = 0.75, url = '';
        for (let i = 0; i < 6; i++) {
          const k = Math.min(1, lado / Math.max(img.width, img.height));
          const c = document.createElement('canvas');
          c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
          const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
          url = c.toDataURL('image/jpeg', q);
          if (url.length * 0.75 <= BIL_ADJ_MAX) break;
          lado = Math.round(lado * 0.8); q = Math.max(0.5, q - 0.06);
        }
        resolve(url.split(',')[1]);
      };
      img.onerror = () => reject(new Error('No se pudo abrir la foto'));
      img.src = e.target.result;
    };
    r.onerror = () => reject(new Error('No se pudo leer el archivo'));
    r.readAsDataURL(file);
  });
}
function _bilArchivoBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = e => resolve(String(e.target.result).split(',')[1]);
    r.onerror = () => reject(new Error('No se pudo leer el archivo'));
    r.readAsDataURL(file);
  });
}
async function bilLeerArchivo(file) {
  BIL.form = null;
  const esPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
  BIL.ia = { modo: 'archivo', pensando: true, props: null, duda: '', error: '', adjunto: null, nombre: file.name || '' };
  bilPintar();
  try {
    if (esPdf && file.size > BIL_ADJ_MAX) throw new Error('El PDF pesa más de 700 KB: no entra. Sacale una foto o mandá uno más liviano.');
    const base64 = esPdf ? await _bilArchivoBase64(file) : await _bilFotoAJpeg(file);
    const mediaType = esPdf ? 'application/pdf' : 'image/jpeg';
    BIL.ia.adjunto = { base64, mediaType, nombre: file.name || (esPdf ? 'factura.pdf' : 'boleta.jpg') };
    const res = await apiFetch('/api/ai', { method: 'POST', body: JSON.stringify({ action: 'billeteraComprobante',
      data: { base64, mediaType, categorias: bilCategoriasParaIA() } }) });
    const r = await res.json();
    const c = res.ok && r.comprobante;
    BIL.ia.props = bilPropuestas([c ? { ...c, desc: c.desc || c.proveedor, billetera: BIL.vista } : { tipo: 'egreso', monto: 1, desc: '', billetera: BIL.vista }], BIL.vista);
    if (!c) { BIL.ia.props[0].monto = ''; BIL.ia.duda = 'No pude leer el monto: completalo vos. El archivo queda guardado igual.'; }
  } catch (e) { BIL.ia.error = (e && e.message) || 'No se pudo leer'; }
  BIL.ia.pensando = false;
  bilPintar();
}

// ── Revisar y anotar ──────────────────────────────────────
function bilPropSet(i, k, v) {
  const p = BIL.ia && BIL.ia.props && BIL.ia.props[i];
  if (!p) return;
  if (k === 'monto') p.monto = String(v).replace(/[^\d]/g, '');
  else if (k === 'ok') p.ok = !!v;
  else p[k] = v;
  if (k !== 'monto' && k !== 'desc') bilPintar();
}
function bilIaCancelar() { try { _bilRec && _bilRec.abort(); } catch (e) {} BIL.ia = null; bilPintar(); }

async function bilAnotarPropuestas(btn) {
  const ia = BIL.ia;
  if (!ia || !ia.props) return;
  const elegidas = ia.props.filter(p => p.ok && Number(p.monto) > 0);
  if (!elegidas.length) { alert('No hay nada tildado con monto'); return; }
  if (btn) btn.disabled = true;
  const fecha = bilHoyAR(), ts = new Date().toISOString();
  try {
    let adjuntoId = null;
    if (ia.adjunto) {
      const ref = await _bilCol().add({ billetera: 'adjunto', tipo: 'adjunto', fecha, ts, mediaType: ia.adjunto.mediaType,
        nombre: ia.adjunto.nombre, data: ia.adjunto.base64 });
      adjuntoId = ref.id;
    }
    for (const p of elegidas) {
      const m = bilMovDePropuesta(p, fecha, ts);
      if (adjuntoId) m.adjuntoId = adjuntoId;
      if (ia.modo === 'voz') m.dictado = String(ia.texto || '').slice(0, 300);
      await _bilCol().add(m);
      if (!m.billetera) await _bilAplicarNegocio(m);
    }
    BIL.ia = null;
    bilPintar();
  } catch (e) {
    console.error('[billetera] anotar:', e);
    alert('No se pudo guardar (¿sin conexión?)');
    if (btn) btn.disabled = false;
  }
}

// 📎 Ver la boleta / factura de un movimiento
async function bilVerAdjunto(id, ev) {
  if (ev) ev.stopPropagation();
  const w = window.open('', '_blank');
  try {
    const d = await _bilCol().doc(id).get();
    if (!d.exists) throw new Error('No está el archivo');
    const a = d.data();
    const bin = atob(a.data || ''), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([bytes], { type: a.mediaType || 'image/jpeg' }));
    if (w) w.location.href = url; else location.href = url;
  } catch (e) { if (w) w.close(); alert('No se pudo abrir el archivo'); }
}

function _bilIaHtml() {
  const ia = BIL.ia;
  if (!ia) return '';
  const tit = ia.modo === 'voz' ? '🎤 Dictar' : '📷 Boleta / factura';
  let cuerpo = '';
  if (ia.modo === 'voz' && !ia.props) {
    cuerpo = `<div class="bil-voz${ia.escuchando ? ' on' : ''}">${ia.escuchando ? '🔴 Escuchando… hablá tranquilo' : bilVozDisponible() ? 'Tocá 🎤 y decí, por ejemplo: "gasté 2000 en repuestos y vendí 5000 de una funda por MercadoPago"' : 'Escribí lo que querés anotar (o usá el micrófono del teclado)'}</div>
      <textarea id="bil-voz-txt" class="bil-in" rows="3" placeholder="gasté 2000 en repuestos, pero vendí 5000 en otra cosa">${_bilEsc(ia.texto)}</textarea>
      <div class="bil-fbtn">${bilVozDisponible() ? (ia.escuchando ? '<button type="button" onclick="bilDejarDeEscuchar()">⏹ Parar</button>' : '<button type="button" onclick="bilEscuchar()">🎤 Hablar</button>') : '<button type="button" onclick="bilIaCancelar()">Cancelar</button>'}
        <button type="button" class="ok" onclick="bilInterpretar()" ${ia.pensando ? 'disabled' : ''}>${ia.pensando ? 'Pensando…' : '✨ Anotar con IA'}</button></div>`;
  } else if (ia.pensando) {
    cuerpo = `<div class="bil-voz">${ia.modo === 'archivo' ? '🔎 Leyendo ' + _bilEsc(ia.nombre || 'el archivo') + '…' : 'Pensando…'}</div>`;
  } else if (ia.props) {
    const ctas = (i, v) => Object.entries(BIL_CUENTAS).map(([k, c]) => `<option value="${k}"${v === k ? ' selected' : ''}>${c.ico} ${c.lbl}</option>`).join('');
    cuerpo = `${ia.modo === 'voz' ? `<div class="bil-dicho">“${_bilEsc(ia.texto)}”</div>` : `<div class="bil-dicho">📎 ${_bilEsc(ia.nombre)}</div>`}
      ${ia.duda ? `<div class="bil-duda">🤔 ${_bilEsc(ia.duda)}</div>` : ''}
      ${ia.props.map((p, i) => `<div class="bil-prop${p.ok ? '' : ' off'}">
        <label class="bil-prop-ok"><input type="checkbox" ${p.ok ? 'checked' : ''} onchange="bilPropSet(${i},'ok',this.checked)"></label>
        <div class="bil-prop-cuerpo">
          <div class="bil-prop-fila">
            <button type="button" class="bil-prop-tipo ${p.tipo === 'ingreso' ? 'ing' : 'eg'}" onclick="bilPropSet(${i},'tipo','${p.tipo === 'ingreso' ? 'egreso' : 'ingreso'}')">${p.tipo === 'ingreso' ? '＋ Entró' : '− Salió'}</button>
            <input class="bil-in bil-prop-monto" inputmode="numeric" value="${_bilEsc(p.monto)}" placeholder="$" oninput="bilPropSet(${i},'monto',this.value)">
          </div>
          <input class="bil-in" value="${_bilEsc(p.desc)}" placeholder="Detalle" oninput="bilPropSet(${i},'desc',this.value)">
          <div class="bil-prop-fila">
            <select class="bil-in" onchange="bilPropSet(${i},'cuenta',this.value)">${ctas(i, p.cuenta)}</select>
            <button type="button" class="bil-chip on" onclick="bilPropSet(${i},'billetera','${p.billetera === 'personal' ? 'negocio' : 'personal'}')">${p.billetera === 'personal' ? '🏠 Personal' : '🏪 Negocio'}</button>
          </div>
          ${_bilFechaHtml(bilFechaValida(p.fecha) || bilHoyAR(), `bilPropSet(${i},'fecha',%)`)}
          ${p.cat ? `<small class="bil-prop-cat">${_bilEsc(p.cat)}</small>` : ''}
        </div></div>`).join('')}
      <div class="bil-fbtn"><button type="button" onclick="bilIaCancelar()">Cancelar</button><button type="button" class="ok" onclick="bilAnotarPropuestas(this)">✅ Anotar ${ia.props.filter(p => p.ok).length}</button></div>`;
  }
  return `<div class="bil-card"><div class="bil-tit">${tit}</div>${ia.error ? `<div class="bil-duda">⚠️ ${_bilEsc(ia.error)}</div>` : ''}${cuerpo}
    ${!ia.props && !ia.pensando && ia.modo === 'archivo' ? '<div class="bil-fbtn"><button type="button" onclick="bilIaCancelar()">Cerrar</button><button type="button" class="ok" onclick="bilComprobante()">Probar con otro</button></div>' : ''}</div>`;
}

// ══════════════════════════════════════════════════════════════
//  📌 GASTOS FIJOS · 🤝 ME DEBEN / DEBO · 🔒 BLOQUEO · 🗣️ SIRI EN VOZ
//  (Alan, 13/12: eligió 1, 2, 9 y 10 de la lista de mejoras)
// ══════════════════════════════════════════════════════════════
// Todo vive en la colección de la Caja Dueño (solo el dueño la lee y escribe,
// sin publicar reglas nuevas), con un campo `billetera` que lo deja afuera de
// todas las sumas: 'fijos' (un documento con la lista), 'deuda' (una por
// documento) y 'config' (la huella de la clave de Siri).

// ── 📌 Gastos fijos: alquiler, luz, sueldos… con el día que vencen ──
const _bilFijosRef = () => _bilCol().doc('billetera-fijos');
function bilEscucharFijos() {
  BIL.unsubFijos = _bilFijosRef().onSnapshot(d => {
    BIL.fijos = (d.exists && Array.isArray(d.data().items)) ? d.data().items : [];
    bilPintar();
  }, e => console.error('[billetera] fijos:', e));
}
// El día que vence en ese mes (un "31" en febrero vence el último día)
function bilVenceEn(mes, dia) {
  const [a, m] = String(mes).split('-').map(Number);
  const ult = new Date(Date.UTC(a, m, 0)).getUTCDate();
  return `${mes}-${String(Math.min(Math.max(1, Number(dia) || 1), ult)).padStart(2, '0')}`;
}
// Cómo está cada fijo en el mes: pagado (con qué movimiento), vencido, vence pronto o pendiente
function bilFijosEstado(items, movsMes, mes, hoy) {
  return (items || []).filter(it => it && it.id).map(it => {
    const vence = bilVenceEn(mes, it.dia);
    const pago = (movsMes || []).find(m => m && m.fijoId === it.id) || null;
    const dias = Math.round((Date.parse(vence + 'T12:00:00Z') - Date.parse(hoy + 'T12:00:00Z')) / 864e5);
    const estado = pago ? 'pagado' : dias < 0 ? 'vencido' : dias <= 3 ? 'pronto' : 'pendiente';
    return { ...it, vence, pago, dias, estado };
  }).sort((a, b) => a.vence.localeCompare(b.vence));
}
function _bilFijosDeVista() {
  const per = BIL.vista === 'personal';
  const movsMes = per ? bilDelMes(BIL.personal, BIL.mes) : BIL.negMes;
  return bilFijosEstado((BIL.fijos || []).filter(x => (x.billetera === 'personal') === per), movsMes, BIL.mes, bilHoyAR());
}
function _bilFijoCuando(f) {
  if (f.estado === 'pagado') return `✅ Pagado${/^\d{4}-\d{2}-\d{2}$/.test(f.pago.fecha || '') ? ' el ' + f.pago.fecha.slice(8, 10) + '/' + f.pago.fecha.slice(5, 7) : ''}`;
  if (f.estado === 'vencido') return `⚠️ Venció hace ${-f.dias} día${f.dias === -1 ? '' : 's'}`;
  if (f.dias === 0) return '⏰ Vence hoy';
  if (f.dias === 1) return '⏰ Vence mañana';
  return `Vence el ${f.vence.slice(8, 10)}/${f.vence.slice(5, 7)}`;
}
function _bilFijosHtml() {
  const lista = _bilFijosDeVista();
  if (!lista.length) return '';
  const falta = lista.filter(f => f.estado !== 'pagado').reduce((s, f) => s + (Number(f.monto) || 0), 0);
  return `<section class="bil-sec">
    <div class="bil-sec-t bil-sec-flex"><span>📌 Gastos fijos · ${bilMesTxt(BIL.mes).split(' ')[0]}</span><small>${falta ? 'Falta pagar ' + bilM(falta) : '✅ Todo pagado'}</small></div>
    ${lista.map(f => `<div class="bil-fijo ${f.estado}">
      <i class="bil-mov-ico">${BIL_CAT_ICO[f.cat] || '📌'}</i>
      <div class="bil-mov-tx"><b>${_bilEsc(f.nombre)}</b><small>${_bilFijoCuando(f)} · ${BIL_CUENTAS[bilCuenta(f.cuenta)].ico} ${BIL_CUENTAS[bilCuenta(f.cuenta)].lbl}</small></div>
      <div class="bil-fijo-der"><b class="m">${bilPlata(f.monto)}</b>${f.estado === 'pagado' ? '' : `<button type="button" onclick="bilPagarFijo('${_bilEsc(f.id)}')">Pagar</button>`}</div>
    </div>`).join('')}
  </section>`;
}
// Arriba de todo, si hay alguno vencido o que vence en 3 días
function _bilFijosAvisoHtml() {
  const urg = _bilFijosDeVista().filter(f => f.estado === 'vencido' || f.estado === 'pronto');
  if (!urg.length || BIL.mes !== bilHoyAR().slice(0, 7)) return '';
  return `<div class="bil-aviso">${urg.slice(0, 3).map(f => `<div><span>${_bilFijoCuando(f)}: <b>${_bilEsc(f.nombre)}</b> <span class="m">${bilPlata(f.monto)}</span></span><button type="button" onclick="bilPagarFijo('${_bilEsc(f.id)}')">Pagar</button></div>`).join('')}</div>`;
}
// "Pagar": el gasto ya armado (monto, categoría, cuenta); se puede cambiar antes de guardar
function bilPagarFijo(id) {
  const f = (BIL.fijos || []).find(x => x.id === id);
  if (!f) return;
  if ((f.billetera === 'personal') !== (BIL.vista === 'personal')) BIL.vista = f.billetera === 'personal' ? 'personal' : 'negocio';
  BIL.detalle = null; BIL.ajustes = false; BIL.panel = null;
  BIL.form = { tipo: 'egreso', fecha: bilHoyAR(), cuenta: bilCuenta(f.cuenta), destino: 'efectivo', cat: f.cat || 'Otros', monto: Number(f.monto) || '', desc: f.nombre, fijoId: f.id };
  bilPintar();
}
// Editor de la lista (⚙️ Ajustes → 📌 Gastos fijos)
function bilFijoNuevo(id) {
  const f = id ? (BIL.fijos || []).find(x => x.id === id) : null;
  BIL.panel = { tipo: 'fijo', id: f ? f.id : '', nombre: f ? f.nombre : '', monto: f ? f.monto : '', dia: f ? f.dia : 10,
    cuenta: f ? bilCuenta(f.cuenta) : 'efectivo', cat: f ? f.cat : 'Alquiler', billetera: f ? (f.billetera || 'negocio') : (BIL.vista === 'personal' ? 'personal' : 'negocio') };
  BIL.ajustes = false;
  bilPintar();
}
function bilPanelSet(k, v) { if (BIL.panel) { _bilPanelLeer(); BIL.panel[k] = v; bilPintar(); } }
function _bilPanelLeer() {
  const p = BIL.panel; if (!p) return;
  ['nombre', 'monto', 'dia', 'quien', 'nota'].forEach(k => { const e = document.getElementById('bil-p-' + k); if (e) p[k] = e.value; });
}
function bilFijoArmar(p, idNuevo) {
  const nombre = String(p.nombre || '').trim().slice(0, 40), monto = Math.round(Number(p.monto) || 0), dia = Math.round(Number(p.dia) || 0);
  if (!nombre) return { error: 'Poné el nombre (por ejemplo: Alquiler)' };
  if (monto <= 0) return { error: 'Poné el monto' };
  if (dia < 1 || dia > 31) return { error: 'El día tiene que ser del 1 al 31' };
  return { item: { id: p.id || idNuevo, nombre, monto, dia, cuenta: bilCuenta(p.cuenta), cat: String(p.cat || 'Otros'), billetera: p.billetera === 'personal' ? 'personal' : 'negocio' } };
}
async function bilFijoGuardar() {
  _bilPanelLeer();
  const r = bilFijoArmar(BIL.panel, 'f' + Date.now().toString(36));
  if (r.error) { alert(r.error); return; }
  const items = (BIL.fijos || []).filter(x => x.id !== r.item.id).concat(r.item);
  try { await _bilFijosRef().set({ billetera: 'fijos', items, actualizado: new Date().toISOString() }); BIL.panel = { tipo: 'fijos' }; bilPintar(); }
  catch (e) { console.error('[billetera] fijo:', e); alert('No se pudo guardar (¿sin conexión?)'); }
}
async function bilFijoBorrar(id) {
  const f = (BIL.fijos || []).find(x => x.id === id);
  if (!f || !confirm(`¿Sacar "${f.nombre}" de los gastos fijos? (Los pagos que ya anotaste quedan.)`)) return;
  try { await _bilFijosRef().set({ billetera: 'fijos', items: (BIL.fijos || []).filter(x => x.id !== id), actualizado: new Date().toISOString() }); BIL.panel = { tipo: 'fijos' }; bilPintar(); }
  catch (e) { alert('No se pudo (¿sin conexión?)'); }
}
function _bilFijosEditorHtml() {
  const l = BIL.fijos || [];
  return `<div class="bil-tit">📌 Gastos fijos</div>
    <div class="bil-ayuda">Lo que pagás todos los meses. Te avisa cuando vence y lo anotás con un toque.</div>
    <div class="bil-aj-lista">${l.length ? l.slice().sort((a, b) => a.dia - b.dia).map(f => `<button type="button" onclick="bilFijoNuevo('${_bilEsc(f.id)}')"><b>${BIL_CAT_ICO[f.cat] || '📌'} ${_bilEsc(f.nombre)} · <span class="m">${bilPlata(f.monto)}</span></b><small>Vence el ${f.dia} de cada mes · ${f.billetera === 'personal' ? '🏠 Personal' : '🏪 Negocio'} · ${BIL_CUENTAS[bilCuenta(f.cuenta)].lbl}</small></button>`).join('') : '<div class="bil-vacio">Todavía no cargaste ninguno.</div>'}</div>
    <div class="bil-fbtn"><button type="button" onclick="bilPanelCerrar()">Cerrar</button><button type="button" class="ok" onclick="bilFijoNuevo()">＋ Agregar uno</button></div>`;
}
function _bilFijoFormHtml() {
  const p = BIL.panel, cats = BIL_CATS[p.billetera === 'personal' ? 'personal' : 'negocio'].gasto;
  const chips = (campo, val) => Object.entries(BIL_CUENTAS).map(([k, c]) => `<button type="button" class="bil-chip${val === k ? ' on' : ''}" onclick="bilPanelSet('${campo}','${k}')">${c.ico} ${c.lbl}</button>`).join('');
  return `<div class="bil-tit">${p.id ? '✏️ Gasto fijo' : '📌 Nuevo gasto fijo'}</div>
    <input id="bil-p-nombre" class="bil-in" maxlength="40" placeholder="Nombre (Alquiler, Luz, Internet…)" value="${_bilEsc(p.nombre)}">
    <div class="bil-fila2"><input id="bil-p-monto" class="bil-in" type="number" inputmode="numeric" placeholder="Monto $" value="${_bilEsc(p.monto)}">
      <input id="bil-p-dia" class="bil-in" type="number" inputmode="numeric" min="1" max="31" placeholder="Vence el día" value="${_bilEsc(p.dia)}"></div>
    <div class="bil-lbl">¿De qué billetera?</div><div class="bil-chips">
      <button type="button" class="bil-chip${p.billetera !== 'personal' ? ' on' : ''}" onclick="bilPanelSet('billetera','negocio')">🏪 Negocio</button>
      <button type="button" class="bil-chip${p.billetera === 'personal' ? ' on' : ''}" onclick="bilPanelSet('billetera','personal')">🏠 Personal</button></div>
    <div class="bil-lbl">¿De qué es?</div><div class="bil-chips">${cats.map(c => `<button type="button" class="bil-chip${p.cat === c ? ' on' : ''}" onclick="bilPanelSet('cat', ${JSON.stringify(c).replace(/"/g, '&quot;')})">${_bilEsc(c)}</button>`).join('')}</div>
    <div class="bil-lbl">Lo pagás con</div><div class="bil-chips">${chips('cuenta', p.cuenta)}</div>
    <div class="bil-fbtn">${p.id ? `<button type="button" class="borrar" onclick="bilFijoBorrar('${_bilEsc(p.id)}')">🗑 Sacar</button>` : `<button type="button" onclick="BIL.panel = { tipo: 'fijos' }; bilPintar()">Volver</button>`}<button type="button" class="ok" onclick="bilFijoGuardar()">Guardar</button></div>`;
}

// ── 🤝 Me deben / Debo ──
// Plata prestada o fiada: queda a la vista hasta que se salda. Cuando pagan
// (o pagás), se anota también el movimiento en la cuenta que elijas.
function bilEscucharDeudas() {
  BIL.unsubDeudas = _bilCol().where('billetera', '==', 'deuda').onSnapshot(s => {
    BIL.deudas = s.docs.map(d => ({ id: d.id, ...d.data() }));
    bilPintar();
  }, e => console.error('[billetera] deudas:', e));
}
function bilDeudaSaldo(d) {
  return Math.max(0, Math.round((Number(d && d.monto) || 0) - ((d && d.pagos) || []).reduce((s, p) => s + (Number(p.monto) || 0), 0)));
}
// Un pago de una deuda: lo que queda y el movimiento que va a la billetera
function bilDeudaPago(d, monto, cuenta, fecha, ts) {
  const m = Math.round(Number(monto) || 0), queda = bilDeudaSaldo(d);
  if (m <= 0) return { error: 'Poné cuánto' };
  if (m > queda) return { error: `Queda ${bilPlata(queda)}: no puede ser más que eso` };
  const pagos = (d.pagos || []).concat({ fecha, monto: m, cuenta: bilCuenta(cuenta) });
  const mov = { fecha, ts, tipo: d.tipo === 'meDeben' ? 'ingreso' : 'egreso', monto: m, cuenta: bilCuenta(cuenta),
    desc: d.tipo === 'meDeben' ? `Me pagó ${d.quien}` : `Le pagué a ${d.quien}`, cat: 'Otros', deudaId: d.id };
  if (d.de === 'personal') mov.billetera = 'personal';
  return { pagos, cerrada: queda - m <= 0, mov };
}
function _bilDeudasDeVista() {
  const per = BIL.vista === 'personal';
  return (BIL.deudas || []).filter(d => (d.de === 'personal') === per && !d.cerrada);
}
function _bilDeudasHtml() {
  const l = _bilDeudasDeVista();
  const meDeben = l.filter(d => d.tipo === 'meDeben').reduce((s, d) => s + bilDeudaSaldo(d), 0);
  const debo = l.filter(d => d.tipo !== 'meDeben').reduce((s, d) => s + bilDeudaSaldo(d), 0);
  return `<section class="bil-sec">
    <div class="bil-sec-t bil-sec-flex"><span>🤝 Me deben / Debo</span><button type="button" class="bil-mini" onclick="bilDeudaNueva()">＋ Anotar</button></div>
    ${l.length ? `<div class="bil-res bil-res2"><div><small>Me deben</small><b class="ing">${bilM(meDeben)}</b></div><div><small>Debo</small><b class="eg">${bilM(debo)}</b></div></div>
    ${l.map(d => `<div class="bil-mov" onclick="bilDeudaAbrir('${_bilEsc(d.id)}')">
      <i class="bil-mov-ico ${d.tipo === 'meDeben' ? 'ing' : 'eg'}">${d.tipo === 'meDeben' ? '🫴' : '🫱'}</i>
      <div class="bil-mov-tx"><b>${_bilEsc(d.quien)}</b><small>${d.tipo === 'meDeben' ? 'Me debe' : 'Le debo'}${d.nota ? ' · ' + _bilEsc(d.nota) : ''} · desde el ${String(d.fecha || '').slice(8, 10)}/${String(d.fecha || '').slice(5, 7)}</small></div>
      <b class="bil-mov-m ${d.tipo === 'meDeben' ? 'ing' : 'eg'}"><span class="m">${bilPlata(bilDeudaSaldo(d))}</span></b></div>`).join('')}`
    : '<div class="bil-ayuda">Anotá acá la plata que prestaste o que te fiaron, y queda a la vista hasta que se salda.</div>'}
  </section>`;
}
function bilDeudaNueva() { BIL.panel = { tipo: 'deuda', dtipo: 'meDeben', quien: '', monto: '', nota: '', mover: false, cuenta: 'efectivo' }; BIL.ajustes = false; bilPintar(); }
function bilDeudaAbrir(id) { BIL.panel = { tipo: 'deudaVer', id, cuenta: 'efectivo' }; bilPintar(); }
function bilDeudaArmar(p, de, fecha, ts) {
  const quien = String(p.quien || '').trim().slice(0, 40), monto = Math.round(Number(p.monto) || 0);
  if (!quien) return { error: '¿Quién?' };
  if (monto <= 0) return { error: 'Poné el monto' };
  const deuda = { billetera: 'deuda', tipo: p.dtipo === 'debo' ? 'debo' : 'meDeben', quien, monto, nota: String(p.nota || '').trim().slice(0, 80),
    de: de === 'personal' ? 'personal' : 'negocio', fecha, ts, pagos: [], cerrada: false };
  // Si se marcó: la plata se movió ahora (le presté → salió; me prestaron → entró)
  let mov = null;
  if (p.mover) {
    mov = { fecha, ts, tipo: deuda.tipo === 'meDeben' ? 'egreso' : 'ingreso', monto, cuenta: bilCuenta(p.cuenta), cat: 'Otros',
      desc: deuda.tipo === 'meDeben' ? `Le presté a ${quien}` : `Me prestó ${quien}` };
    if (deuda.de === 'personal') mov.billetera = 'personal';
  }
  return { deuda, mov };
}
async function bilDeudaGuardar() {
  _bilPanelLeer();
  const r = bilDeudaArmar(BIL.panel, BIL.vista, bilHoyAR(), new Date().toISOString());
  if (r.error) { alert(r.error); return; }
  try {
    const ref = await _bilCol().add(r.deuda);
    if (r.mov) { r.mov.deudaId = ref.id; await _bilCol().add(r.mov); if (!r.mov.billetera) await _bilAplicarNegocio(r.mov); }
    BIL.panel = null; bilPintar();
  } catch (e) { console.error('[billetera] deuda:', e); alert('No se pudo guardar (¿sin conexión?)'); }
}
async function bilDeudaCobrar() {
  const p = BIL.panel, d = (BIL.deudas || []).find(x => x.id === p.id);
  if (!d) return;
  const monto = document.getElementById('bil-p-pago')?.value;
  const r = bilDeudaPago(d, monto, p.cuenta, bilHoyAR(), new Date().toISOString());
  if (r.error) { alert(r.error); return; }
  try {
    await _bilCol().add(r.mov);
    if (!r.mov.billetera) await _bilAplicarNegocio(r.mov);
    await _bilCol().doc(d.id).update({ pagos: r.pagos, cerrada: r.cerrada });
    if (r.cerrada) { BIL.panel = null; alert(`✅ ${d.tipo === 'meDeben' ? d.quien + ' te terminó de pagar' : 'Le terminaste de pagar a ' + d.quien}.`); }
    bilPintar();
  } catch (e) { console.error('[billetera] pago deuda:', e); alert('No se pudo (¿sin conexión?)'); }
}
async function bilDeudaBorrar(id) {
  const d = (BIL.deudas || []).find(x => x.id === id);
  if (!d || !confirm(`¿Borrar la deuda de ${d.quien}? (Los pagos que ya se anotaron en la billetera quedan.)`)) return;
  try { await _bilCol().doc(id).delete(); BIL.panel = null; bilPintar(); } catch (e) { alert('No se pudo (¿sin conexión?)'); }
}
function _bilDeudaFormHtml() {
  const p = BIL.panel, me = p.dtipo !== 'debo';
  const chips = Object.entries(BIL_CUENTAS).map(([k, c]) => `<button type="button" class="bil-chip${p.cuenta === k ? ' on' : ''}" onclick="bilPanelSet('cuenta','${k}')">${c.ico} ${c.lbl}</button>`).join('');
  return `<div class="bil-tit">🤝 Anotar ${BIL.vista === 'personal' ? '(personal)' : '(negocio)'}</div>
    <div class="bil-tabs bil-tabs2">
      <button type="button" class="${me ? 'on' : ''}" onclick="bilPanelSet('dtipo','meDeben')">🫴 Me deben</button>
      <button type="button" class="${me ? '' : 'on'}" onclick="bilPanelSet('dtipo','debo')">🫱 Debo</button></div>
    <input id="bil-p-quien" class="bil-in" maxlength="40" placeholder="${me ? '¿Quién te debe?' : '¿A quién le debés?'}" value="${_bilEsc(p.quien)}" style="margin-top:10px">
    <input id="bil-p-monto" class="bil-in" type="number" inputmode="numeric" placeholder="Monto $" value="${_bilEsc(p.monto)}">
    <input id="bil-p-nota" class="bil-in" maxlength="80" placeholder="Nota (opcional): por qué, hasta cuándo…" value="${_bilEsc(p.nota)}">
    <label class="bil-check"><input type="checkbox" ${p.mover ? 'checked' : ''} onchange="bilPanelSet('mover', this.checked)"> ${me ? 'Salió plata ahora (se la presté)' : 'Entró plata ahora (me la prestaron)'}</label>
    ${p.mover ? `<div class="bil-chips">${chips}</div>` : ''}
    <div class="bil-fbtn"><button type="button" onclick="bilPanelCerrar()">Cancelar</button><button type="button" class="ok" onclick="bilDeudaGuardar()">Guardar</button></div>`;
}
function _bilDeudaVerHtml() {
  const p = BIL.panel, d = (BIL.deudas || []).find(x => x.id === p.id);
  if (!d) return `<div class="bil-vacio">Ya no está.</div><div class="bil-fbtn"><span></span><button type="button" class="ok" onclick="bilPanelCerrar()">Listo</button></div>`;
  const me = d.tipo === 'meDeben', queda = bilDeudaSaldo(d);
  const chips = Object.entries(BIL_CUENTAS).map(([k, c]) => `<button type="button" class="bil-chip${p.cuenta === k ? ' on' : ''}" onclick="bilPanelSet('cuenta','${k}')">${c.ico} ${c.lbl}</button>`).join('');
  return `<div class="bil-det">
    <i class="bil-det-ico">${me ? '🫴' : '🫱'}</i>
    <div class="bil-det-t">${me ? 'Me debe' : 'Le debo a'} ${_bilEsc(d.quien)}</div>
    <b class="bil-det-m ${me ? 'ing' : 'eg'}">${bilM(queda)}</b>
    <div class="bil-det-f"><span>Era</span><b>${bilM(d.monto)} · desde el ${String(d.fecha || '').slice(8, 10)}/${String(d.fecha || '').slice(5, 7)}</b></div>
    ${d.nota ? `<div class="bil-det-f"><span>Nota</span><b>${_bilEsc(d.nota)}</b></div>` : ''}
    ${(d.pagos || []).map(x => `<div class="bil-det-f"><span>${me ? 'Pagó' : 'Pagué'} el ${String(x.fecha).slice(8, 10)}/${String(x.fecha).slice(5, 7)}</span><b>${bilM(x.monto)} · ${BIL_CUENTAS[bilCuenta(x.cuenta)].lbl}</b></div>`).join('')}
  </div>
  ${queda > 0 ? `<div class="bil-lbl">${me ? 'Me pagó' : 'Le pagué'} (va a la billetera)</div>
    <input id="bil-p-pago" class="bil-in" type="number" inputmode="numeric" placeholder="Monto $ (todo: ${queda})" value="${queda}">
    <div class="bil-chips">${chips}</div>` : ''}
  <div class="bil-fbtn"><button type="button" class="borrar" onclick="bilDeudaBorrar('${_bilEsc(d.id)}')">🗑 Borrar</button>${queda > 0 ? `<button type="button" class="ok" onclick="bilDeudaCobrar()">${me ? '✅ Me pagó' : '✅ Pagué'}</button>` : `<button type="button" class="ok" onclick="bilPanelCerrar()">Listo</button>`}</div>`;
}
function bilPanelCerrar() { BIL.panel = null; bilPintar(); }
function _bilPanelHtml() {
  const t = BIL.panel && BIL.panel.tipo;
  if (t === 'fijos') return _bilFijosEditorHtml();
  if (t === 'fijo') return _bilFijoFormHtml();
  if (t === 'deuda') return _bilDeudaFormHtml();
  if (t === 'deudaVer') return _bilDeudaVerHtml();
  if (t === 'siri') return _bilSiriClaveHtml();
  return '';
}

// ── 🗣️ "Oye Siri, ¿cuánta plata tengo?" — la clave del atajo ──
// Se crea acá (al azar, larga); en la base queda solo su huella (SHA-256) en
// caja_dueno_movimientos/billetera-siri (solo el dueño). La clave se muestra
// una vez; crear otra anula la anterior. El servidor: api/_siri-saldo.js.
async function bilHuella(t) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(t)));
  return Array.from(new Uint8Array(b)).map(x => x.toString(16).padStart(2, '0')).join('');
}
function bilClaveNueva() {
  const b = new Uint8Array(24); crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function bilSiriCrearClave() {
  if (!confirm('🗣️ Crear la clave para Siri\n\nTe doy los links para los atajos (cuánta plata tengo, cómo va la caja, equipos listos, cuánto sale). Quien tenga esos links puede escuchar tus saldos: no los compartas.\n\nSi ya habías creado uno, el viejo deja de andar.\n\n¿Crear?')) return;
  try {
    const clave = bilClaveNueva();
    await _bilCol().doc('billetera-siri').set({ billetera: 'config', tipo: 'siri', hash: await bilHuella(clave), creada: new Date().toISOString() });
    BIL.panel = { tipo: 'siri', link: `${location.origin}/api/siri?k=${clave}` };
    bilPintar();
  } catch (e) { console.error('[billetera] siri:', e); alert('No se pudo (¿sin conexión?)'); }
}
async function bilCopiar(txt) {
  try { await navigator.clipboard.writeText(txt); alert('📋 Copiado'); } catch (e) { prompt('Copialo de acá:', txt); }
}
function _bilSiriClaveHtml() {
  const p = BIL.panel, base = p.link;   // …/api/siri?k=CLAVE
  const copiar = t => `<button type="button" class="bil-adj" onclick="bilCopiar(${JSON.stringify(t).replace(/"/g, '&quot;')})">📋 Copiar link</button>`;
  const atajo = (titulo, nombre, pasos) => `<details class="bil-atajo"><summary><b>${titulo}</b><small>Nombre del atajo: "${nombre}"</small></summary><ol>${pasos}</ol></details>`;
  const leer = link => `<li><b>Obtener contenido de URL</b> con este link:<code>${_bilEsc(link)}</code>${copiar(link)}</li><li><b>Hablar texto</b> (usa el <b>Contenido de URL</b>).</li>`;
  const ordenUrl = `${location.origin}/index.html?orden=`;
  return `<div class="bil-tit">🗣️ Atajos de Siri</div>
    <div class="bil-ayuda">En la app <b>Atajos</b> → <b>＋</b>, armá cada uno con estos pasos y ponele el nombre que dice: es lo que le vas a decir a Siri.</div>
    <div class="bil-atajos">
      ${atajo('💰 ¿Cuánta plata tengo?', 'Cuánta plata tengo', leer(base))}
      ${atajo('📊 ¿Cómo va la caja hoy?', 'Cómo va la caja', leer(base + '&que=caja'))}
      ${atajo('✅ ¿Qué equipos están listos?', 'Equipos listos', leer(base + '&que=listos'))}
      ${atajo('💲 ¿Cuánto sale…? (lista de precios)', 'Cuánto sale', `<li><b>Dictar texto</b> (decís: "el módulo del A32").</li><li><b>Codificar URL</b> (el texto dictado).</li>
        <li><b>Obtener contenido de URL</b> con este link y, pegada al final, la variable <b>Texto codificado</b>:<code>${_bilEsc(base + '&que=precio&q=')}</code>${copiar(base + '&que=precio&q=')}</li><li><b>Hablar texto</b> (usa el <b>Contenido de URL</b>).</li>`)}
      ${atajo('🔎 Buscar una orden', 'Buscar orden', `<li><b>Pedir entrada</b> → tipo <b>Número</b>, pregunta "¿Qué orden?".</li>
        <li><b>Abrir URL</b> con este link y, pegada al final, la variable <b>Entrada proporcionada</b>:<code>${_bilEsc(ordenUrl)}</code>${copiar(ordenUrl)}</li>`)}
    </div>
    <small class="bil-ayuda">Los links con la clave son como una llave: no los compartas. Se ven una sola vez; si los perdés, creá una clave nueva desde Ajustes (la vieja deja de andar y hay que pegar los links nuevos).</small>
    <div class="bil-fbtn"><span></span><button type="button" class="ok" onclick="bilPanelCerrar()">Listo</button></div>`;
}

// ── 🔒 Bloqueo con Face ID (o PIN) al abrir la Billetera ──
// Face ID: con las "llaves de acceso" del iPhone (WebAuthn), sin mandar nada a
// ningún lado: si la cara (o la huella) da bien, se abre. En un aparato sin eso,
// un PIN de 4 a 6 números (se guarda solo su huella). Es por aparato. Se
// vuelve a bloquear si la Billetera quedó más de 2 minutos en segundo plano.
// Si algo falla, "Entrar con la contraseña" cierra la sesión y saca el bloqueo
// de ese aparato: la contraseña de la cuenta sigue siendo la llave de verdad.
const BIL_BLOQ_LS = 'bilBloqueo', BIL_BLOQ_MIN = 2;
function bilBloqueoCfg() { try { const c = JSON.parse(localStorage.getItem(BIL_BLOQ_LS) || 'null'); return c && (c.tipo === 'faceid' || c.tipo === 'pin') ? c : null; } catch (e) { return null; } }
function bilDebeBloquear(cfg, ocultoDesde, ahora) {
  if (!cfg) return false;
  if (!ocultoDesde) return true;   // recién abierta
  return (ahora || Date.now()) - ocultoDesde >= BIL_BLOQ_MIN * 60e3;
}
async function bilFaceIdDisponible() {
  try { return !!(window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()); } catch (e) { return false; }
}
const _b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const _deb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function bilBloqueoActivar() {
  try {
    if (await bilFaceIdDisponible()) {
      const desafio = new Uint8Array(32); crypto.getRandomValues(desafio);
      const uid = new Uint8Array(16); crypto.getRandomValues(uid);
      const cred = await navigator.credentials.create({ publicKey: {
        challenge: desafio, rp: { name: 'TechPoint Billetera' },
        user: { id: uid, name: 'billetera', displayName: 'Billetera TechPoint' },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
        timeout: 60000 } });
      if (!cred) return;
      localStorage.setItem(BIL_BLOQ_LS, JSON.stringify({ tipo: 'faceid', id: _b64(cred.rawId) }));
      alert('🔒 Listo: la Billetera se abre con Face ID en este aparato.');
    } else {
      const a = prompt('🔒 Este aparato no tiene Face ID ni huella.\nElegí un PIN de 4 a 6 números:');
      if (a === null) return;
      if (!/^\d{4,6}$/.test(a)) { alert('Tienen que ser de 4 a 6 números'); return; }
      if (prompt('Repetilo:') !== a) { alert('No coinciden'); return; }
      localStorage.setItem(BIL_BLOQ_LS, JSON.stringify({ tipo: 'pin', hash: await bilHuella('bil-pin:' + a) }));
      alert('🔒 Listo: la Billetera pide el PIN al abrirla en este aparato.');
    }
    bilPintar();
  } catch (e) { console.error('[billetera] bloqueo:', e); if (e && e.name !== 'NotAllowedError') alert('No se pudo activar el bloqueo en este aparato.'); }
}
function bilBloqueoSacar() {
  if (!confirm('¿Sacar el bloqueo de la Billetera en este aparato?')) return;
  try { localStorage.removeItem(BIL_BLOQ_LS); } catch (e) {}
  bilPintar();
}
let _bilOcultoDesde = 0, _bilBloqueada = false;
function _bilBloqueoPintar() {
  const cfg = bilBloqueoCfg();
  let el = document.getElementById('bil-lock');
  if (!_bilBloqueada || !cfg) { if (el) el.remove(); document.body.classList.remove('bil-bloqueada'); return; }
  if (!el) { el = document.createElement('div'); el.id = 'bil-lock'; document.body.appendChild(el); }
  document.body.classList.add('bil-bloqueada');
  el.innerHTML = `<div class="bil-lock-in">
    <img src="marca/logo-techpoint.png" alt="" class="bil-lock-logo">
    <b>Billetera bloqueada</b>
    ${cfg.tipo === 'faceid'
      ? `<button type="button" class="bil-lock-btn" onclick="bilDesbloquear()">🔓 Abrir con Face ID</button>`
      : `<input id="bil-lock-pin" class="bil-in" type="password" inputmode="numeric" maxlength="6" placeholder="PIN" onkeydown="if (event.key === 'Enter') bilDesbloquear()">
         <button type="button" class="bil-lock-btn" onclick="bilDesbloquear()">🔓 Abrir</button>`}
    <button type="button" class="bil-lock-alt" onclick="bilBloqueoOlvide()">Entrar con la contraseña de la cuenta</button>
  </div>`;
  if (cfg.tipo === 'pin') setTimeout(() => document.getElementById('bil-lock-pin')?.focus(), 80);
}
async function bilDesbloquear() {
  const cfg = bilBloqueoCfg();
  if (!cfg) { _bilBloqueada = false; _bilBloqueoPintar(); return; }
  try {
    if (cfg.tipo === 'faceid') {
      const desafio = new Uint8Array(32); crypto.getRandomValues(desafio);
      const r = await navigator.credentials.get({ publicKey: { challenge: desafio, allowCredentials: [{ type: 'public-key', id: _deb64(cfg.id) }], userVerification: 'required', timeout: 60000 } });
      if (!r) return;
    } else {
      const v = document.getElementById('bil-lock-pin')?.value || '';
      if (await bilHuella('bil-pin:' + v) !== cfg.hash) { alert('PIN incorrecto'); return; }
    }
    _bilBloqueada = false; _bilBloqueoPintar();
  } catch (e) { console.warn('[billetera] desbloquear:', e); }
}
async function bilBloqueoOlvide() {
  if (!confirm('Se cierra la sesión y se saca el bloqueo de este aparato. Después entrás con tu usuario y contraseña.\n\n¿Seguir?')) return;
  try { localStorage.removeItem(BIL_BLOQ_LS); } catch (e) {}
  try { await firebase.auth().signOut(); } catch (e) {}
  location.href = 'login.html?next=billetera.html';
}
function bilBloqueoArrancar() {
  _bilBloqueada = bilDebeBloquear(bilBloqueoCfg(), 0);
  _bilBloqueoPintar();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { _bilOcultoDesde = Date.now(); return; }
    if (bilDebeBloquear(bilBloqueoCfg(), _bilOcultoDesde)) { _bilBloqueada = true; _bilBloqueoPintar(); }
  });
}

// ── 🗣️ Siri (Atajos del iPhone) — Alan, 13/12: "¿se puede hacer una
// vinculación a Siri?" ── Un atajo "Anotar en la billetera" le pide a Siri que
// dicte y abre billetera.html?dictar=<lo que dijo>. Se abre con el dictado ya
// interpretado por la IA y, como siempre, nada se guarda hasta tocar
// "✅ Anotar". También ?accion=gasto | ingreso abre ese formulario.
// Si Safari no tenía la sesión abierta, el login se lleva la dirección sin
// el pedido: por eso se guarda primero en el aparato (10 minutos).
const BIL_SIRI_LS = 'bilPedidoSiri';
function bilLeerPedidoUrl(search) {
  let q;
  try { q = new URLSearchParams(String(search || '')); } catch (e) { return null; }
  const texto = String(q.get('dictar') || '').replace(/\s+/g, ' ').trim().slice(0, 500);
  const accion = ['gasto', 'ingreso'].includes(q.get('accion')) ? q.get('accion') : '';
  return texto || accion ? { texto, accion } : null;
}
function _bilGuardarPedido(p, ahora) {
  try { localStorage.setItem(BIL_SIRI_LS, JSON.stringify({ ...p, t: ahora || Date.now() })); } catch (e) {}
}
function bilTomarPedido(ahora) {
  let p = null;
  try { p = JSON.parse(localStorage.getItem(BIL_SIRI_LS) || 'null'); localStorage.setItem(BIL_SIRI_LS, 'null'); } catch (e) {}
  if (!p || !(p.texto || p.accion) || (ahora || Date.now()) - (Number(p.t) || 0) > 10 * 60e3) return null;
  return p;
}
// Lo dictado por Siri → la misma revisión que el 🎤 Dictar de la app
function bilDictarTexto(texto) {
  BIL.form = null; BIL.detalle = null; BIL.ajustes = false;
  if (BIL.vista === 'todo') BIL.vista = 'negocio';
  BIL.ia = { modo: 'voz', texto: String(texto || '').slice(0, 500), escuchando: false, pensando: false, props: null, duda: '', error: '', siri: true };
  bilPintar();
  bilInterpretar();
}
function _bilAtenderPedido() {
  const p = bilTomarPedido();
  if (!p) return;
  if (p.texto) bilDictarTexto(p.texto);
  else if (p.accion) { if (BIL.vista === 'todo') BIL.vista = 'negocio'; bilForm(p.accion === 'gasto' ? 'egreso' : 'ingreso'); }
}

if (typeof document !== 'undefined' && document.getElementById && typeof window !== 'undefined' && window.BIL_AUTOARRANQUE !== false) {
  // El pedido de Siri se guarda YA (antes del login) y se limpia la dirección,
  // así recargar la página no lo vuelve a hacer.
  const _pedido = bilLeerPedidoUrl(location.search);
  if (_pedido) {
    _bilGuardarPedido(_pedido);
    try { history.replaceState(null, '', location.pathname); } catch (e) {}
  }
  document.addEventListener('DOMContentLoaded', () => { if (document.getElementById('bil-app')) bilArrancar(); });
}
