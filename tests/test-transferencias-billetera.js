// 🏦📱 Transferencias y MercadoPago del día → Billetera, solos a las 20:00.
// Alan (12/12): "necesito que automáticamente en la billetera se ponga el
// total de las transferencias todos los días a las 8 de la noche.
// Transferencia a Mercado Pago".
const fs = require('fs'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');

// Firestore de mentira (lo justo): where('fecha'), doc, transacciones, increment
const DB = { caja_movimientos: {}, caja_dueno_movimientos: {}, config: {} };
const aplicar = (dst, v) => { Object.keys(v).forEach(k => {
  const x = v[k];
  if (x && x.__inc !== undefined) dst[k] = (Number(dst[k]) || 0) + x.__inc;
  else if (x && typeof x === 'object') { dst[k] = dst[k] || {}; aplicar(dst[k], x); } else dst[k] = x; }); };
const fake = {
  collection: col => ({
    where: (c, op, val) => ({ get: async () => ({ docs: Object.entries(DB[col]).filter(([, d]) => d[c] === val).map(([id, d]) => ({ id, data: () => d })) }) }),
    doc: id => ({ col, id }),
  }),
  runTransaction: async fn => {
    const ops = [];
    const r = await fn({ get: async ref => ({ exists: !!DB[ref.col][ref.id], data: () => DB[ref.col][ref.id] }),
      set: (ref, v, o) => ops.push(['set', ref, v, o]), delete: ref => ops.push(['del', ref]) });
    ops.forEach(([op, ref, v, o]) => {
      if (op === 'del') delete DB[ref.col][ref.id];
      else if (o && o.merge) { DB[ref.col][ref.id] = DB[ref.col][ref.id] || {}; aplicar(DB[ref.col][ref.id], v); }
      else DB[ref.col][ref.id] = v;
    });
    return r;
  },
};
const src = leer('api/_cron-transferencias.js').replace("import admin from 'firebase-admin';",
  "const admin = { apps: [1], firestore: Object.assign(() => globalThis.__FAKE, { FieldValue: { increment: n => ({ __inc: n }) } }) };").replace(/^import .*_avisar.*$/m, 'const avisarDueno = async () => ({ ok: true });');
globalThis.__FAKE = fake;
const res = () => { const r = { code: 0, body: null }; r.status = c => { r.code = c; return r; }; r.json = b => { r.body = b; return r; }; return r; };

(async () => {
  const m = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
  process.env.CRON_SECRET = 'x';
  const F = '2026-12-12';

  console.log('\n1) La cuenta del día');
  const MOVS = [
    { tipo: 'ingreso', monto: 30000, metodoPago: 'Transferencia' },
    { tipo: 'ingreso', monto: 50000, metodoPago: 'Efectivo', metodoPago2: 'Transferencia', monto2: 20000 },
    { tipo: 'ingreso', monto: 15000, metodoPago: 'MercadoPago' },
    { tipo: 'ingreso', monto: 9000, pagos: [{ metodo: 'MercadoPago', monto: 4000 }, { metodo: 'Efectivo', monto: 5000 }] },
    { tipo: 'egreso', monto: 5000, metodoPago: 'Transferencia', categoria: 'Compra repuesto' },
    { tipo: 'ingreso', monto: 99999, metodoPago: 'Efectivo' },
    { tipo: 'ingreso', monto: 100000, metodoPago: 'Tarjeta débito', comisionTarjeta: 1000, netoTarjeta: 99000 },
    { tipo: 'ingreso', monto: 60000, metodoPago: 'Efectivo', metodoPago2: 'Tarjeta crédito', monto2: 50000, comisionTarjeta: 2500 },
  ];
  ok(m.netoMetodo(MOVS, 'Transferencia') === 45000 && m.netoMetodo(MOVS, 'MercadoPago') === 19000, 'transferencias $45.000 (con la parte del pago dividido, menos lo pagado por transferencia) y MP $19.000');
  ok(m.cbNeto(MOVS, m.CB_MEDIOS[2]) === 146500, 'tarjetas: $150.000 cobrados (débito + la parte en crédito) menos $3.500 de comisión = $146.500 (lo que deposita Getnet)', m.cbNeto(MOVS, m.CB_MEDIOS[2]));

  console.log('\n2) A las 20:00 entra a la Billetera (negocio)');
  MOVS.forEach((x, i) => { DB.caja_movimientos['c' + i] = { ...x, fecha: F }; });
  DB.config.cajaDuenoSaldo = { saldo: 100000, ingresos: 100000, egresos: 0, cuentas: { efectivo: 100000, banco: 0, mp: 0 } };
  let r = res();
  await m.default({ headers: { authorization: 'Bearer x' }, body: { fecha: F } }, r);
  const b = DB.caja_dueno_movimientos['auto-' + F + '-banco'], mp = DB.caja_dueno_movimientos['auto-' + F + '-mp'], tj = DB.caja_dueno_movimientos['auto-' + F + '-tarjetas'];
  ok(r.code === 200 && b && b.monto === 45000 && b.cuenta === 'banco' && b.tipo === 'ingreso' && mp && mp.monto === 19000 && mp.cuenta === 'mp', 'dos movimientos: Transferencias → Banco y MercadoPago → MP', [r.body, b, mp]);
  const S = DB.config.cajaDuenoSaldo;
  ok(tj && tj.monto === 146500 && tj.cuenta === 'banco' && /sin la comisión/.test(tj.desc), 'y las tarjetas → Banco, sin la comisión', tj);
  ok(S.cuentas.banco === 191500 && S.cuentas.mp === 19000 && S.saldo === 310500 && S.cuentas.efectivo === 100000, 'el saldo de la Billetera suma cada uno en su cuenta (el efectivo no se toca)', S);
  ok(b.origen === 'cierre-banco' && mp.origen === 'cierre-mp' && !b.billetera && b.ts, 'con el mismo origen que el cierre (el cartel del cierre lo muestra "ya anotado") y es del negocio');

  console.log('\n3) No se duplica, y se corrige si entró algo después');
  r = res(); await m.default({ headers: { authorization: 'Bearer x' }, body: { fecha: F } }, r);
  ok(DB.config.cajaDuenoSaldo.saldo === 310500 && Object.keys(DB.caja_dueno_movimientos).length === 3, 'si corre dos veces, no suma dos veces');
  DB.caja_movimientos.tarde = { fecha: F, tipo: 'ingreso', monto: 10000, metodoPago: 'Transferencia' };
  r = res(); await m.default({ headers: { authorization: 'Bearer x' }, body: { fecha: F } }, r);
  ok(DB.caja_dueno_movimientos['auto-' + F + '-banco'].monto === 55000 && DB.config.cajaDuenoSaldo.cuentas.banco === 201500 && DB.config.cajaDuenoSaldo.saldo === 320500, 'una transferencia después de las 20: el repaso suma solo la diferencia', DB.config.cajaDuenoSaldo);

  console.log('\n4) Si ya se anotó a mano en el cierre, no se toca');
  const F2 = '2026-12-13';
  DB.caja_movimientos.d2 = { fecha: F2, tipo: 'ingreso', monto: 7000, metodoPago: 'Transferencia' };
  DB.caja_dueno_movimientos.manual = { fecha: F2, tipo: 'ingreso', monto: 7000, cuenta: 'banco', origen: 'cierre-banco' };
  const antes = DB.config.cajaDuenoSaldo.saldo;
  r = res(); await m.default({ headers: { authorization: 'Bearer x' }, body: { fecha: F2 } }, r);
  ok(!DB.caja_dueno_movimientos['auto-' + F2 + '-banco'] && DB.config.cajaDuenoSaldo.saldo === antes, 'el cierre ya lo anotó: no se suma de nuevo', r.body);
  const plan = m.planDelDia('2026-12-14', [], []);
  ok(plan.every(p => p.salta === 'nada cobrado'), 'un día sin transferencias ni MP no anota nada');
  ok(m.planDelDia('2026-12-14', [{ tipo: 'egreso', monto: 3000, metodoPago: 'Transferencia' }], [])[0].salta === 'nada cobrado', 'si por transferencia solo se pagó, no anota un número en negativo');

  console.log('\n4b) En el navegador: la misma cuenta (cobros-billetera.js)');
  const vm = require('vm');
  const bctx = { console, Math, Date, JSON, Number, String, Array, Object, Promise };
  vm.createContext(bctx); vm.runInContext(leer('cobros-billetera.js'), bctx, { filename: 'cobros-billetera.js' });
  const EXIST = [{ id: 'auto-' + F + '-banco', monto: 45000 }, { id: 'x', origen: 'cierre-mp', fecha: F }];
  bctx.A = MOVS; bctx.E = EXIST;
  const pb = JSON.parse(JSON.stringify(vm.runInContext(`cbPlan('${F}', A, E)`, bctx)));
  const ps = JSON.parse(JSON.stringify(m.planDelDia(F, MOVS, EXIST)));
  ok(JSON.stringify(pb) === JSON.stringify(ps), 'el navegador y el servidor hacen exactamente la misma cuenta', [pb, ps]);
  ok(JSON.stringify(vm.runInContext('CB_MEDIOS', bctx)) === JSON.stringify(m.CB_MEDIOS), 'con los mismos medios y cuentas');
  ok(JSON.stringify(vm.runInContext(`cbMovimiento('${F}', { monto: 5, cuenta: 'banco', clave: 'tarjetas', lbl: 'Tarjetas', comision: true }, 't')`, bctx)) === JSON.stringify(m.cbMovimiento(F, { monto: 5, cuenta: 'banco', clave: 'tarjetas', lbl: 'Tarjetas', comision: true }, 't')), 'y el movimiento que se guarda es igual');
  // En la caja, solo desde las 20:00 (hora argentina) y cada media hora
  const t = h => Date.parse(`2026-12-12T${h}:00-03:00`);
  ok(!vm.runInContext(`cbLeToca(${t('19:59')}, 0)`, bctx) && vm.runInContext(`cbLeToca(${t('20:00')}, 0)`, bctx) && vm.runInContext(`cbLeToca(${t('23:50')}, 0)`, bctx), 'la caja lo pasa sola desde las 20:00 (antes no)');
  ok(!vm.runInContext(`cbLeToca(${t('20:20')}, ${t('20:00')})`, bctx) && vm.runInContext(`cbLeToca(${t('20:31')}, ${t('20:00')})`, bctx), 'y repasa cada media hora (por si entró algo después)');
  ok(/tpCuentaDueno\(\)\) return/.test(leer('cobros-billetera.js')), 'solo en la cuenta del dueño');
  ok(/window\.CB_AUTO_CAJA = true;<\/script>\s*<script src="cobros-billetera\.js">/.test(leer('caja.html')) && /<script src="cobros-billetera\.js"><\/script>\s*<script src="billetera\.js">/.test(leer('billetera.html')), 'la caja lo hace sola; la Billetera lo carga para el botón');
  const bj = leer('billetera.js');
  ok(/onclick="bilTraerCobros\(bilHoyAR\(\)\)"/.test(bj) && /onclick="bilTraerCobros\('\$\{d\.fecha\}'\)"/.test(bj) && /cbPasarDia\(f, true\)/.test(bj) && /¿Los paso\?/.test(bj),
     'en la Billetera: "📥 Traer cobros de hoy" y en "Ver un día"; muestra cuánto y pregunta antes');

  console.log('\n5) Seguridad y horario');
  r = res(); await m.default({ headers: { authorization: 'Bearer mal' }, body: {} }, r);
  ok(r.code === 401, 'sin la clave del cron no hace nada');
  ok(/'transferencias':\s*\(\) => import\('\.\/_cron-transferencias\.js'\)/.test(leer('api/cron.js')), 'está en api/cron.js (no suma una función más a Vercel)');
  const wf = leer('.github/workflows/notifications-cron.yml');
  ok(/transferencias-billetera:[\s\S]*'0 23 \* \* 3-6'[\s\S]*'0 23 \* \* 0,1,2'[\s\S]*'30 2 \* \* \*'/.test(wf) && /tarea=transferencias/.test(wf) && /- cron: '30 2 \* \* \*'/.test(wf),
     'GitHub la corre todos los días a las 20:00 (23:00 UTC) y repasa a las 23:30 (02:30 UTC)');
  ok(m.todayAR(Date.parse('2026-12-13T02:30:00Z')) === '2026-12-12', 'a las 23:30 de Argentina sigue siendo el mismo día');

  console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
  process.exit(fails ? 1 : 0);
})();
