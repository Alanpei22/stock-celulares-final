// 🏧 Retiro dueño → Caja Dueño. Alan (11/12): "los retiros dueño van directo
// a la caja dueño". Antes un retiro salía de la caja del día y no entraba en
// ningún lado; ahora entra solo en la Caja Dueño (y en la Billetera → Negocio).
const fs = require('fs'), vm = require('vm'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');

// Firestore de mentira: lo justo (colección por fecha, doc, transacciones, increment)
const DB = { caja_dueno_movimientos: {}, saldo: { saldo: 0, ingresos: 0, egresos: 0, cuentas: { efectivo: 0, banco: 0, mp: 0 } } };
let lecturas = 0;
const INC = n => ({ __inc: n });
function aplicarSaldo(cambios) {
  const s = DB.saldo;
  ['saldo', 'ingresos', 'egresos'].forEach(k => { if (cambios[k] && cambios[k].__inc != null) s[k] += cambios[k].__inc; });
  if (cambios.cuentas) Object.keys(cambios.cuentas).forEach(k => { s.cuentas[k] += cambios.cuentas[k].__inc; });
}
const refDe = (col, id) => ({ __col: col, id });
const db = {
  collection(col) {
    return {
      where(campo, op, val) { return { get: async () => { lecturas++; const docs = Object.entries(DB[col] || {}).filter(([, d]) => d[campo] === val).map(([id, d]) => ({ id, data: () => d })); return { docs, size: docs.length }; } }; },
      doc: id => col === 'config' ? { __saldo: true, set: async c => aplicarSaldo(c) } : refDe(col, id),
    };
  },
  // Firestore reintenta una transacción si otra tocó lo mismo: el resultado es
  // como si fueran de a una. Acá se ponen en fila para lo mismo.
  _fila: Promise.resolve(),
  runTransaction(fn) { const r = this._fila.then(() => this._tx(fn)); this._fila = r.catch(() => {}); return r; },
  async _tx(fn) {
    const ops = [];
    await fn({
      get: async ref => { const d = DB[ref.__col][ref.id]; return { exists: !!d, data: () => d }; },
      set: (ref, v) => ops.push(['set', ref, v]),
      delete: ref => ops.push(['del', ref]),
    });
    ops.forEach(([op, ref, v]) => {
      if (ref.__saldo) aplicarSaldo(v);
      else if (op === 'set') DB[ref.__col][ref.id] = v;
      else delete DB[ref.__col][ref.id];
    });
  },
};
const toasts = [];
const ctx = { console, Math, Date, JSON, Number, String, Array, Object, Promise, db,
  firebase: { firestore: { FieldValue: { increment: INC } } },
  toast: m => toasts.push(m), fmt: n => '$' + n, document: { getElementById: () => null, head: null },
  tpCuentaDueno: () => true };
vm.createContext(ctx);
vm.runInContext(leer('caja_extra.js'), ctx, { filename: 'caja_extra.js' });
const run = c => vm.runInContext(c, ctx);

(async () => {
  console.log('\n1) Qué retiros van a la Caja Dueño');
  ctx.M = [
    { id: 'a', tipo: 'egreso', categoria: 'Retiro dueño', monto: 50000, metodoPago: 'Efectivo', descripcion: 'para el súper' },
    { id: 'b', tipo: 'egreso', categoria: 'Retiro dueño', monto: 30000, metodoPago: 'Efectivo', metodoPago2: 'MercadoPago', monto2: 10000 },
    { id: 'c', tipo: 'egreso', categoria: 'Compra repuesto', monto: 9000, metodoPago: 'Efectivo' },
    { id: 'd', tipo: 'ingreso', categoria: 'Venta', monto: 80000, metodoPago: 'Efectivo' },
  ];
  const e = run("cdRetirosEsperados('2026-12-11', M)");
  ok(Object.keys(e).sort().join() === 'retiro-a-efectivo,retiro-b-efectivo,retiro-b-mp', 'solo los retiros dueño (los gastos y ventas no)', Object.keys(e));
  ok(e['retiro-a-efectivo'].monto === 50000 && e['retiro-a-efectivo'].tipo === 'ingreso' && e['retiro-a-efectivo'].origen === 'retiro' && /súper/.test(e['retiro-a-efectivo'].desc), 'entra como ingreso a la Caja Dueño, con la descripción');
  ok(e['retiro-b-efectivo'].monto === 20000 && e['retiro-b-mp'].monto === 10000, 'pago dividido: cada parte a su cuenta (efectivo y MercadoPago)');
  ok(run("cdRetiroPartes({ monto: 7000, metodoPago: 'Transferencia' })").banco === 7000, 'por transferencia → Banco');
  ok(Object.keys(run("cdRetirosEsperados('2026-12-10', M)")).length === 0, 'los de antes del 11/12 no (ya se contaron a mano)');

  console.log('\n2) Conciliar: agrega, corrige y saca');
  await run("cdSincronizarRetiros('2026-12-11', M, false)");
  ok(Object.keys(DB.caja_dueno_movimientos).length === 3 && DB.saldo.saldo === 80000 && DB.saldo.cuentas.efectivo === 70000 && DB.saldo.cuentas.mp === 10000, 'los 3 entran y el saldo sube $80.000', DB.saldo);
  ok(toasts.some(t => /80000/.test(t)), 'avisa "del retiro → Caja Dueño"', toasts);
  const leidas = lecturas;
  await run("cdSincronizarRetiros('2026-12-11', M, false)");
  ok(lecturas === leidas && DB.saldo.saldo === 80000, 'si no cambió nada, no vuelve a leer ni suma dos veces');
  run("M[0].monto = 60000");
  await run("cdSincronizarRetiros('2026-12-11', M, false)");
  ok(DB.caja_dueno_movimientos['retiro-a-efectivo'].monto === 60000 && DB.saldo.saldo === 90000 && DB.saldo.ingresos === 90000, 'si se corrige el monto en la caja, se corrige en la Caja Dueño', DB.saldo);
  run("M.splice(1, 1)");
  await run("cdSincronizarRetiros('2026-12-11', M, false)");
  ok(!DB.caja_dueno_movimientos['retiro-b-mp'] && DB.saldo.saldo === 60000 && DB.saldo.cuentas.mp === 0, 'si se borra el retiro de la caja, sale de la Caja Dueño', DB.saldo);
  DB.caja_dueno_movimientos.otro = { fecha: '2026-12-11', tipo: 'ingreso', monto: 1000, origen: 'cierre-mp' };
  run("_cdRetFirma['2026-12-11'] = 'antes'");
  await run("cdSincronizarRetiros('2026-12-11', [], false)");
  ok(DB.caja_dueno_movimientos.otro && Object.keys(DB.caja_dueno_movimientos).length === 1 && DB.saldo.saldo === 0, 'lo demás de la Caja Dueño (cierre, a mano) no se toca');

  console.log('\n3) Cuándo NO concilia');
  ctx.M2 = [{ id: 'z', tipo: 'egreso', categoria: 'Retiro dueño', monto: 5000, metodoPago: 'Efectivo' }];
  ok(run("cdSincronizarRetiros('2026-12-11', M2, true)") === null, 'con datos del caché (pueden faltar movimientos) no hace nada');
  ctx.tpCuentaDueno = () => false;
  ok(run("cdSincronizarRetiros('2026-12-11', M2, false)") === null, 'en la compu de un empleado no (no puede escribir ahí): lo pasa la del dueño');
  ctx.tpCuentaDueno = () => true;
  // dos compus del dueño a la vez: la transacción mira si ya existe
  await Promise.all([run("_cdConciliarRetiros('2026-12-11', cdRetirosEsperados('2026-12-11', M2), 'x')"), run("_cdConciliarRetiros('2026-12-11', cdRetirosEsperados('2026-12-11', M2), 'x')")]);
  ok(DB.saldo.saldo === 5000, 'si concilian dos compus a la vez, se cuenta una sola vez', DB.saldo.saldo);

  console.log('\n4) Conectado');
  ok(/cdSincronizarRetiros\(currentDate, MOVIMIENTOS, snap\.metadata\.fromCache\)/.test(leer('caja.js')), 'la caja concilia cada vez que cambian los movimientos del día');
  ok(/m\.origen === 'retiro'\) \{ alert/.test(leer('caja_extra.js')) && /m\.origen === 'retiro'\) \{ alert/.test(leer('billetera.js')), 'no se borra desde la Caja Dueño ni la Billetera (se haría de nuevo): se corrige desde la caja');
  ok(/🏧 retiro de la caja/.test(leer('billetera.js')), 'en la Billetera se ve que vino de un retiro');

  console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
  process.exit(fails ? 1 : 0);
})();
