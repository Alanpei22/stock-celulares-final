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
};
const _bilCol = () => db.collection('caja_dueno_movimientos');
const _bilSaldoRef = () => db.collection('config').doc('cajaDuenoSaldo');
const _bilIniRef = () => db.collection('config').doc('billetera');

// ── 🧹 Empezar de cero (Alan, 11/12: "necesito que se borre el historial que
// tiene") ── Eligió NO borrar: la Billetera arranca en un momento (`inicio`)
// y de ahí para atrás no se muestra. El historial queda guardado en la Caja
// Dueño. Para que el saldo arranque en $0 se anota un ajuste por cuenta con
// lo que había (así la Caja Dueño y la Billetera siguen diciendo lo mismo).
function bilDesdeInicio(movs, inicio) {
  if (!inicio) return movs || [];
  return (movs || []).filter(m => String(m.ts || ((m.fecha || '') + 'T23:59:59')) > inicio);
}
// Los ajustes que dejan cada cuenta en cero (solo las que no están en cero)
function bilAjustesACero(cuentas, ts, personal) {
  return Object.keys(BIL_CUENTAS).map(k => {
    const v = Math.round(Number(cuentas && cuentas[k]) || 0);
    if (!v) return null;
    const m = { fecha: String(ts).slice(0, 10), ts, tipo: 'ajuste', monto: -v, cuenta: k, desc: 'Billetera: empecé de cero' };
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
    const per = bilSumar(bilDesdeInicio(BIL.personal, BIL.inicio)).cuentas;
    for (const m of bilAjustesACero(per, ts, true)) await _bilCol().add(m);
    await _bilIniRef().set({ inicio: ts, por: 'dueño' }, { merge: true });
    BIL.mes = bilHoyAR().slice(0, 7);
    bilEscucharMes();
  } catch (e) { console.error('[billetera] empezar de cero:', e); alert('No se pudo (¿sin conexión?)'); }
}

async function bilArrancar() {
  const u = await requireAuth('login.html?next=billetera.html');
  if (!u) return;
  if (typeof tpCuentaDueno === 'function' && !tpCuentaDueno()) {
    document.getElementById('bil-app').innerHTML = '<div class="bil-vacio">🔒 La billetera es solo del dueño.</div>';
    return;
  }
  try { BIL.vista = localStorage.getItem('bilVista') === 'personal' ? 'personal' : 'negocio'; } catch (e) {}
  BIL.unsubIni = _bilIniRef().onSnapshot(d => {
    BIL.inicio = (d.exists && d.data().inicio) || null; BIL.inicioLeido = true; bilPintar();
  }, e => { console.error('[billetera] inicio:', e); BIL.inicioLeido = true; });
  bilEscucharSaldo();
  bilEscucharPersonal();
  bilEscucharMes();
  bilPintar();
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
    BIL.negMes = s.docs.map(d => ({ id: d.id, ...d.data() })).filter(m => !bilEsPersonal(m));
    bilPintar();
  }, e => console.error('[billetera] negocio:', e));
}

function bilVista(v) {
  BIL.vista = v === 'personal' ? 'personal' : 'negocio';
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
function _bilSaldoActual() {
  // Lo personal se suma desde el "empezar de cero"; lo del negocio sale del
  // saldo de la Caja Dueño (que quedó en $0 con los ajustes de ese momento)
  if (BIL.vista === 'personal') return bilSumar(bilDesdeInicio(BIL.personal, BIL.inicio));
  const c = _bilNegCuentas();
  return { saldo: c.efectivo + c.banco + c.mp, cuentas: c };
}
function _bilMovsMes() {
  const l = bilDesdeInicio(BIL.vista === 'personal' ? bilDelMes(BIL.personal, BIL.mes) : BIL.negMes, BIL.inicio);
  return l.slice().sort((a, b) => String(b.ts || b.fecha).localeCompare(String(a.ts || a.fecha)));
}

function bilPintar() {
  const app = document.getElementById('bil-app');
  if (!app) return;
  const per = BIL.vista === 'personal';
  const tot = _bilSaldoActual();
  const movs = _bilMovsMes();
  const mes = bilSumar(movs);
  const cats = bilPorCategoria(movs);
  const maxCat = Math.max(1, ...cats.map(c => c.total));
  app.innerHTML = `
    ${BIL.inicioLeido && !BIL.inicio ? `<div class="bil-cero"><b>🧹 ¿Arrancás de cero?</b><span>La Billetera muestra el historial viejo de la Caja Dueño. Podés empezar hoy con los saldos en $0 (no se borra nada).</span><button type="button" onclick="bilEmpezarDeCero()">Empezar de cero</button></div>` : ''}
    <div class="bil-tabs">
      <button type="button" class="${per ? '' : 'on'}" onclick="bilVista('negocio')">🏪 Negocio</button>
      <button type="button" class="${per ? 'on' : ''}" onclick="bilVista('personal')">🏠 Personal</button>
    </div>
    <div class="bil-saldo ${per ? 'per' : 'neg'}">
      <span>${per ? 'Tengo (personal)' : 'Tengo del negocio (Caja Dueño)'}</span>
      <b>${bilPlata(tot.saldo)}</b>
      <div class="bil-cuentas">${Object.entries(BIL_CUENTAS).map(([k, c]) => `<div onclick="bilAjustar('${k}')" title="Tocá para poner cuánto hay de verdad"><small>${c.ico} ${c.lbl}</small><b>${bilPlata(tot.cuentas[k])}</b></div>`).join('')}</div>
      <small class="bil-ayuda">Tocá una cuenta para poner cuánto hay de verdad (por ejemplo, al empezar).</small>
    </div>
    <div class="bil-acc">
      <button type="button" class="ing" onclick="bilForm('ingreso')">＋ Ingreso</button>
      <button type="button" class="eg" onclick="bilForm('egreso')">− Gasto</button>
      <button type="button" onclick="bilForm('pase')">⇄ Entre cuentas</button>
      ${per ? '' : '<button type="button" class="pp" onclick="bilForm(\'apersonal\')">➡️ Pasar a Personal</button>'}
    </div>
    <div id="bil-form">${BIL.form ? _bilFormHtml() : ''}</div>
    <div class="bil-mes">
      <button type="button" onclick="bilMover(-1)">◀</button><b>${bilMesTxt(BIL.mes)}</b><button type="button" onclick="bilMover(1)">▶</button>
    </div>
    <div class="bil-res">
      <div><small>Entró</small><b class="ing">${bilPlata(mes.ingresos)}</b></div>
      <div><small>Gasté</small><b class="eg">${bilPlata(mes.egresos)}</b></div>
      <div><small>Quedó</small><b>${bilPlata(mes.ingresos - mes.egresos)}</b></div>
    </div>
    ${cats.length ? `<div class="bil-cats"><div class="bil-tit">¿En qué se fue?</div>${cats.map(c => `
      <div class="bil-cat"><span>${_bilEsc(c.cat)}</span><i style="width:${Math.max(4, Math.round(c.total / maxCat * 100))}%"></i><b>${bilPlata(c.total)}</b></div>`).join('')}</div>` : ''}
    <div class="bil-tit">Movimientos</div>
    <div class="bil-lista">${movs.length ? movs.map(_bilFila).join('') : `<div class="bil-vacio">Nada anotado en ${bilMesTxt(BIL.mes)}.</div>`}</div>
    ${BIL.inicio ? `<div class="bil-pie">Empezaste de cero el ${String(BIL.inicio).slice(8, 10)}/${String(BIL.inicio).slice(5, 7)}/${String(BIL.inicio).slice(0, 4)} · <button type="button" onclick="bilEmpezarDeCero()">🧹 Volver a empezar de cero</button></div>` : ''}`;
}

function _bilFila(m) {
  const c = BIL_CUENTAS[bilCuenta(m.cuenta)];
  const f = String(m.fecha || '').slice(8, 10) + '/' + String(m.fecha || '').slice(5, 7);
  const auto = /^cierre/.test(m.origen || '') || (!m.origen && /cierre/i.test(m.desc || '') && m.tipo === 'ingreso');
  const signo = m.tipo === 'egreso' ? '−' : m.tipo === 'pase' ? '⇄' : '+';
  const cls = m.tipo === 'egreso' ? 'eg' : m.tipo === 'pase' ? '' : 'ing';
  const destino = m.tipo === 'pase' ? ` → ${BIL_CUENTAS[bilCuenta(m.cuentaDestino)].lbl}` : '';
  return `<div class="bil-mov" onclick="bilBorrar('${_bilEsc(m.id)}')" title="Tocá para borrarlo">
    <div><b>${_bilEsc(m.desc || m.cat || (m.tipo === 'egreso' ? 'Gasto' : 'Ingreso'))}</b>
      <small>${f} · ${c.ico} ${c.lbl}${destino}${m.cat ? ' · ' + _bilEsc(m.cat) : ''}${auto ? ' · 🏪 del cierre de caja' : ''}</small></div>
    <b class="${cls}">${signo}${bilPlata(Math.abs(Number(m.monto) || 0)).replace('−', '')}</b></div>`;
}

// ── Anotar ────────────────────────────────────────────────
function bilForm(tipo) {
  const per = BIL.vista === 'personal';
  BIL.form = { tipo, cuenta: tipo === 'pase' ? 'banco' : 'efectivo', destino: 'efectivo',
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
    <input id="bil-monto" class="bil-in" type="number" inputmode="numeric" placeholder="Monto $" min="1">
    ${cats.length ? `<div class="bil-lbl">¿De qué es?</div><div class="bil-chips">${cats.map(c => `<button type="button" class="bil-chip${f.cat === c ? ' on' : ''}" onclick="bilFormSet('cat', ${JSON.stringify(c).replace(/"/g, '&quot;')})">${_bilEsc(c)}</button>`).join('')}</div>` : ''}
    <div class="bil-lbl">${f.tipo === 'egreso' ? 'Lo pagué con' : f.tipo === 'ingreso' ? 'Entra en' : f.tipo === 'apersonal' ? 'Sale del negocio de' : 'Sale de'}</div>
    <div class="bil-chips">${chips('cuenta', f.cuenta)}</div>
    ${f.tipo === 'pase' || f.tipo === 'apersonal' ? `<div class="bil-lbl">${f.tipo === 'apersonal' ? 'Entra en mi billetera personal en' : 'Va a'}</div><div class="bil-chips">${chips('destino', f.destino)}</div>` : ''}
    ${f.tipo === 'apersonal' ? '' : '<input id="bil-desc" class="bil-in" type="text" maxlength="80" placeholder="Detalle (opcional)">'}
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
  const fecha = bilHoyAR(), ts = new Date().toISOString();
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
  if (!confirm(`¿Borrar "${m.desc || m.cat || 'movimiento'}" de ${bilPlata(m.monto)}?`)) return;
  try {
    await _bilCol().doc(id).delete();
    if (!bilEsPersonal(m)) await _bilAplicarNegocio(m, true);
  } catch (e) { console.error('[billetera] borrar:', e); alert('No se pudo borrar'); }
}

if (typeof document !== 'undefined' && document.getElementById && typeof window !== 'undefined' && window.BIL_AUTOARRANQUE !== false) {
  document.addEventListener('DOMContentLoaded', () => { if (document.getElementById('bil-app')) bilArrancar(); });
}
