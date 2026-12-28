// ✕ Anular un plan en cuotas, 🟢 recordar la cuota y las reglas de `planes`.
const fs = require('fs'), path = require('path'), vm = require('vm');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const { paLoteDe } = require('../plan-anular.js');
const pq = require('../plan-cuotas.js');
const D = '<borrar>';
const plan = () => ({ id: 'p1', nro: 31, modalidad: 'llevaYa', estado: 'activo', precioPactado: 500000, anticipo: 100000, pagado: 240000,
  cliente: { nombre: 'Prueba, Ana' }, equipo: { stockId: 's1', marca: 'Samsung', modelo: 'A15' }, cuotas: pq.pqArmar(400000, 4, 30, '2026-10-01') });
const movs = [{ id: 'm1', fecha: '2026-09-01', planEntregaEquipo: true, monto: 100000 }, { id: 'm2', fecha: '2026-09-28', monto: 140000 }];
const base = { ahora: '2026-09-28T15:00:00.000Z', dia: '2026-09-28', borrar: D, motivo: 'devolvió el equipo' };

console.log('1) Qué se escribe al anular');
let l = paLoteDe({ ...base, plan: plan(), movs, plata: 'devolver', metodo: 'Transferencia' });
ok(l.upPlan.estado === 'anulado' && l.upPlan.anuladoMotivo === 'devolvió el equipo' && l.upPlan.creditoRestante === 0, 'el plan queda anulado, con el motivo', l.upPlan);
ok(l.upStock.vendido === false && ['fecha_venta', 'planId', 'planDebe', 'ventaComprobante', 'clienteNombre', 'clienteDni', 'clienteTel', 'garantiaHasta'].every(k => l.upStock[k] === D), 'el equipo vuelve al stock, sin rastros de la venta', l.upStock);
ok(l.egreso && l.egreso.tipo === 'egreso' && l.egreso.monto === 240000 && l.egreso.metodoPago === 'Transferencia' && l.egreso.fecha === '2026-09-28', '"se la devolví": sale de la caja de hoy TODO lo que pagó', l.egreso);
ok(l.desmarcar.join() === 'm1' && !l.borrarMovs.length, 'la venta deja de contar como equipo vendido; los cobros viejos no se borran', l);
l = paLoteDe({ ...base, plan: plan(), movs, plata: 'credito' });
ok(!l.egreso && l.upPlan.creditoRestante === 240000, '"le queda a favor": crédito, y la caja no se toca', l);
l = paLoteDe({ ...base, plan: plan(), movs, plata: 'error' });
ok(/otros días/.test(l.error || ''), '"fue un error" con cobros de otro día: no (descuadraría un cierre hecho)', l);
l = paLoteDe({ ...base, plan: plan(), movs: movs.map(m => ({ ...m, fecha: '2026-09-28' })), plata: 'error' });
ok(l.borrarMovs.join() === 'm1,m2' && !l.egreso && !l.desmarcar.length && l.upPlan.creditoRestante === 0, 'si es todo de hoy: borra los cobros', l);
ok(!!paLoteDe({ ...base, plan: plan(), movs }).error, 'si pagó algo, hay que decir qué pasa con la plata');
ok(!!paLoteDe({ ...base, plan: { ...plan(), estado: 'anulado' }, movs, plata: 'credito' }).error, 'no se anula dos veces');
ok(!!paLoteDe({ ...base, plan: { ...plan(), modalidad: undefined }, movs, plata: 'credito' }).error, 'el plan ahorro va por su "Cancelar" de siempre');
const src = fs.readFileSync(DIR + 'plan-anular.js', 'utf8'), caja = fs.readFileSync(DIR + 'caja.js', 'utf8');
ok(/const b = db\.batch\(\);[\s\S]{0,900}await b\.commit\(\)/.test(src), 'se guarda todo junto o nada (batch)');
ok(/requireCajaOwnerPin\(\(\) => planAnularAbrir\(true\)/.test(src) && /ventaConFacturaViva/.test(src), 'pide el PIN de dueño y frena si hay una Factura C viva');
ok(/movFact\.planLlevaYa && movFact\.planEntregaEquipo/.test(caja), 'borrar el cobro de la entrega manda a "Anular el plan"');

console.log('2) El WhatsApp para recordar');
const p0 = { ...plan(), pagado: 100000 };
let t = pq.pqAvisoTexto(p0, '2026-09-28');
ok(/¡Hola Ana!/.test(t) && /el 01\/10\/2026 vence la cuota 1 de 4 del Samsung A15: \$100\.000/.test(t), 'antes de que venza', t);
ok(/hoy vence la cuota 1/.test(pq.pqAvisoTexto(p0, '2026-10-01')), 'el mismo día');
ok(/venció el 01\/10\/2026/.test(pq.pqAvisoTexto(p0, '2026-10-05')), 'atrasada');
ok(/tenés 2 cuotas vencidas.*\$200\.000/.test(pq.pqAvisoTexto(p0, '2026-11-05')), 'con dos atrasadas, el total');
ok(pq.pqAvisoTexto({ ...p0, pagado: 500000 }, '2026-10-01') === '', 'si no debe nada, no hay mensaje');

console.log('3) El aviso de la mañana, antes de que venza');
const cron = fs.readFileSync(DIR + 'api/_cron-resumen-telegram.js', 'utf8');
const cx = { console, Date, Math, Number, String, Array, Object, JSON, Set };
vm.createContext(cx);
vm.runInContext(cron.slice(cron.indexOf('export function hoyAR'), cron.indexOf('export default')).replace(/export /g, '') + '\nthis.pv = cuotasPorVencer; this.armar = armarParteOficina; this.texto = textoParteOficina;', cx);
ok(cx.pv([p0], '2026-09-27').length === 0, 'a 4 días todavía no molesta');
ok(cx.pv([p0], '2026-09-28')[0].en === 3 && cx.pv([p0], '2026-10-01')[0].en === 0, 'desde 3 días antes y hasta el mismo día');
ok(cx.pv([p0], '2026-10-02').length === 0, 'vencida: pasa a "atrasadas", no sale dos veces');
ok(cx.pv([{ ...p0, pagado: 200000 }], '2026-09-30').length === 0, 'si ya pagó esa cuota, no avisa');
ok(cx.pv([{ ...p0, estado: 'anulado' }], '2026-10-01').length === 0, 'un plan anulado no avisa');
const tx = cx.texto(cx.armar({ ahora: Date.parse('2026-09-30T10:30:00-03:00'), repairs: [], equipos: [], planes: [p0], dia: '2026-09-30' }), '2026-09-30');
ok(/⏰ Cuotas por vencer/.test(tx) && /Plan N°31 · Prueba: \$100\.000, vence mañana/.test(tx), 'sale en "Para hacer hoy"', tx);

console.log('4) Reglas de Firebase');
const rules = fs.readFileSync(DIR + 'firestore.rules', 'utf8');
const bl = rules.slice(rules.indexOf('match /planes/{id}'), rules.indexOf('}\n', rules.indexOf('match /planes/{id}') + 20));
ok(/'planes'\s+\/\/ plan ahorro/.test(rules), '`planes` sale de la regla general');
ok(/allow create: if esDueno\(\)[\s\S]*!= 'llevaYa'/.test(bl), 'entregar debiendo: solo la cuenta del dueño');
ok(/hasAny\(\['modalidad', 'precioPactado', 'cuotas', 'anticipo'/.test(bl) && (bl.match(/!= 'anulado'/g) || []).length === 2, 'un empleado cobra, pero no cambia precio ni cuotas, ni anula');

console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
process.exit(fails ? 1 : 0);
