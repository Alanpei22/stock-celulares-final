// 🤝 Plan en cuotas: "se lo lleva hoy y queda debiendo" (plan-cuotas.js, caja.js,
// print.js, el aviso de la mañana). Alan (24/12): "¿podemos armar algo dentro
// del plan ahorro? Que yo entrego ya el celu y me quedan debiendo algo de
// plata". Recargo: lo decide él en cada caso (precio final a mano). Solo el
// dueño. Cuotas con fecha. Se arma como venta nueva.
// entrega NO se cuente dos veces en la caja.
const fs = require('fs'), vm = require('vm');
const DIR = require('path').join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };

// ── DOM mínimo ──────────────────────────────────────────────
const els = {};
const el = (id, extra = {}) => els[id] = Object.assign({
  id, value: '', textContent: '', innerHTML: '', checked: false, style: {},
  classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); },
               toggle(c, f) { f ? this._s.add(c) : this._s.delete(c); }, contains(c) { return this._s.has(c); } },
  closest() { return null; }, focus() {}, setAttribute() {}, addEventListener() {},
  querySelector: () => null, querySelectorAll: () => [],
}, extra);
['planes-overlay','planes-modal','planes-lista','planes-chips','planform-overlay','planform-modal',
 'pf-cli-nombre','pf-cli-dni','pf-cli-tel','pf-buscar','pf-stock-res','pf-marca','pf-modelo',
 'pf-capacidad','pf-color','pf-desc','pf-precio','pf-plazo','pf-cuota','pf-vendedor','pf-pago1',
 'pf-pago1-metodo','pf-reg-caja','pf-confirm','plandet-overlay','plandet-modal','pd-tit','pd-body',
 'pd-acciones','planpago-overlay','planpago-modal','pp-info','pp-monto','pp-metodo','pp-reg-caja',
 'pp-confirm','mov-fi-desc','mov-desc-suggest',
 'pf-garantia','pf-ncuotas','pf-cada','pf-primera','pf-cuotas-prev','pf-modo-ahorro','pf-modo-ya','pf-titulo','pf-precio-lbl','pf-pago1-sec','pf-pago1-lbl'].forEach(id => el(id));

let TOASTS = [], CONFIRM = true;
const W = { adds: [], updates: [], sets: [] };
const META = { nextPlanNum: 5 };
const ctx = {
  console, setTimeout, clearTimeout, requestAnimationFrame: f => f(),
  TextEncoder, crypto: require('crypto').webcrypto,
  btoa: s => Buffer.from(s, 'binary').toString('base64'), unescape, encodeURIComponent,
  document: {
    getElementById: id => els[id] || null,
    querySelector: () => null, querySelectorAll: () => [],
    createElement: () => el('tmp'), addEventListener: () => {},
    body: { style: {}, appendChild() {}, classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } } },
    documentElement: { classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } }, style: { setProperty() {} } },
  },
  window: { addEventListener() {}, _DAKI_NAME: 'TechPoint', location: { href: '', origin: 'https://x' },
            matchMedia: () => ({ matches: false, addEventListener() {} }), open: u => { ctx.__url = u; } },
  location: { origin: 'https://x' },
  localStorage: { _d: {}, getItem(k) { return this._d[k] ?? null; }, setItem(k, v) { this._d[k] = String(v); }, removeItem() {} },
  navigator: { userAgent: 'node' },
  BIZ_DATA: { dir: 'Urquiza 4741', tel: '11 7239-2511', extra: 'Lun a Sáb 9 a 19' },
  firebase: { firestore: { FieldValue: {
    increment: n => ({ __inc: n }),
    arrayUnion: v => ({ __arr: v }),
    delete: () => ({ __del: true }),
    serverTimestamp: () => ({ __ts: 1 }),
  } } },
  _todayAR: () => '2026-09-01',
  confirm: () => CONFIRM, alert: () => {},
  getCurrentDolar: () => 1000, getDeviceId: () => 'test',
  upsertCliente: async () => {},
  tgNotify: m => { ctx.__TG = m; }, tgMonto: n => '$' + n, tgHora: () => '10:00',
  requireAuth: () => Promise.resolve(null), showApp: () => {},
  getConfig: () => ({ telefonoNegocio: '1172392511' }),
};
ctx.globalThis = ctx; ctx.self = ctx;
vm.createContext(ctx);
for (const f of ['caja.js', 'qr.js', 'print.js', 'plan-entregas.js', 'plan-cuotas.js']) {
  vm.runInContext(fs.readFileSync(DIR + f, 'utf8'), ctx, { filename: f });
}
const run = c => vm.runInContext(c, ctx);
const get = e => vm.runInContext(e, ctx);

// Firestore falso, con transacción para el contador de números de plan
ctx.__DB = {
  collection: name => ({
    doc: (id = 'plan-nuevo') => ({ __col: name, id,
      update: async d => { W.updates.push([name, id, d]); },
      set: async (d, o) => { W.sets.push([name, id, d]); },
      get: async () => ({ exists: true, data: () => (name === 'planes' ? ctx.__PLANDOC : name === 'stock' ? { vendido: !!ctx.__YAVENDIDO } : META) }),
    }),
    add: async d => { W.adds.push([name, d]); return { id: 'plan-nuevo' }; },
    orderBy: () => ({ limit: () => ({ get: async () => ({ docs: (ctx.__DOCS || []).map(d => ({ id: d.id, data: () => d })) }) }) }),
  }),
  runTransaction: async fn => fn({
    get: ref => ref.get(),
    set: (ref, d) => { if (ref.__col === 'config') Object.assign(META, d); else W.adds.push([ref.__col, d]); },
    update: (ref, d) => { W.updates.push([ref.__col, ref.id, d]); },
  }),
};
run(`db = __DB; currentDate = '2026-09-01'; ARQUEO = { vendedor: 'Alan' };
     esc = s => String(s == null ? '' : s);
     fmt = n => '$' + Number(n || 0).toLocaleString('es-AR');
     normalizeText = s => String(s || '').toLowerCase();
     toast = (m, t) => __TOASTS.push([t || 'info', m]);
     _openPrint = (html) => { __HTML = html; };`);
ctx.__TOASTS = TOASTS;
run(`CAJA_STOCK = [{ id: 's1', marca: 'Samsung', modelo: 'Galaxy A54', imei: '356789102345678',
      almacenamiento: '256 GB', color: 'Negro', estado: 'Muy bueno', bateria: 89, precio: 520000, vendido: false }];
     pcAnotar = (p, n) => { __ANOTAR = [p, n]; };`);
ctx.requireCajaOwnerPin = (cb, msg) => { ctx.__PIN = cb; ctx.__PINMSG = msg; };

const reset = () => { W.adds = []; W.updates = []; W.sets = []; TOASTS.length = 0; ctx.__PIN = null; ctx.__HTML = ''; };
const setV = (k, v) => { els[k].value = String(v); };
const tick = () => new Promise(r => setImmediate(r));
const esperar = ms => new Promise(r => setTimeout(r, ms));
const suma = l => l.reduce((t, c) => t + c.monto, 0);

(async () => {

console.log('\n1) Las cuotas');
let c = ctx.pqArmar(420000, 3, 30, '2026-10-01');
ok(c.length === 3 && suma(c) === 420000 && c[0].monto === 140000, '3 cuotas de $140.000 suman exacto', c);
ok(c[0].vence === '2026-10-01' && c[1].vence === '2026-10-31' && c[2].vence === '2026-11-30', 'cada 30 días desde la primera', c.map(x => x.vence));
c = ctx.pqArmar(100000, 3, 30, '2026-10-01');
ok(suma(c) === 100000 && c[0].monto === 33300 && c[2].monto === 33400, 'redondeadas a $100, la última absorbe la diferencia', c.map(x => x.monto));
c = ctx.pqArmar(120, 3, 30, '2026-10-01');
ok(suma(c) === 120 && c.every(x => x.monto > 0), 'saldos chiquitos: ninguna cuota en cero', c.map(x => x.monto));
ok(ctx.pqArmar(0, 3, 30, '2026-10-01').length === 0, 'sin saldo, no hay cuotas');
ok(ctx.pqSumarDias('2026-12-20', 30) === '2027-01-19', 'pasa de año bien');

console.log('\n2) Cómo viene cada cuota');
const P = { modalidad: 'llevaYa', precioPactado: 520000, anticipo: 100000, pagado: 100000, cuotas: ctx.pqArmar(420000, 3, 30, '2026-10-01') };
let e = ctx.pqEstado(P, '2026-09-20');
ok(e.atrasadas === 0 && e.debe === 420000 && e.proxima.n === 1 && e.cuotas[0].estado === 'pendiente', 'antes del vencimiento: al día, próxima la 1', e);
e = ctx.pqEstado(P, '2026-10-05');
ok(e.atrasadas === 1 && e.montoAtrasado === 140000 && e.diasAtraso === 4 && e.cuotas[0].estado === 'atrasada', 'pasó la fecha sin pagar: atrasada hace 4 días', e);
e = ctx.pqEstado(Object.assign({}, P, { pagado: 300000 }), '2026-10-05');
ok(e.atrasadas === 0 && e.cuotas[0].estado === 'pagada' && e.cuotas[1].estado === 'parcial' && e.cuotas[1].falta === 80000, 'pagó $200.000: la 1 pagada y la 2 a medias (adelantó)', e.cuotas);
e = ctx.pqEstado(Object.assign({}, P, { pagado: 520000 }), '2027-05-01');
ok(e.debe === 0 && e.atrasadas === 0 && e.cuotas.every(x => x.estado === 'pagada') && !e.proxima, 'todo pago: no debe nada aunque ya pasaron las fechas', e);

console.log('\n3) En la caja: se lo lleva hoy');
reset();
run('openPlanForm()');
ok(get('_planModo') === 'ahorro', 'el alta arranca como plan ahorro (lo de siempre)');
ok(/^\d{4}-\d{2}-\d{2}$/.test(els['pf-primera'].value) && els['pf-ncuotas'].value === '3' && els['pf-cada'].value === '30', 'cuotas por defecto: 3, cada 30 días, la primera en un mes', [els['pf-primera'].value]);
run("planModalidad('llevaYa')");
ok(get('_planModo') === 'llevaYa' && /Precio final/.test(els['pf-precio-lbl'].textContent) && /anticipo/.test(els['pf-pago1-sec'].textContent), 'al elegir "se lo lleva hoy": precio final y anticipo');
setV('pf-cli-nombre', 'Gómez, Ana');
setV('pf-precio', '520000'); setV('pf-pago1', '100000'); setV('pf-ncuotas', '3'); setV('pf-cada', '30'); setV('pf-primera', '2026-10-01');
await get('confirmPlan()');
ok(/Falta elegir el equipo del stock/.test(TOASTS.map(t => t[1]).join()) && !W.adds.length, 'sin equipo del stock no se puede (sale vendido hoy)');
run("_planElegirStock('s1')");
setV('pf-precio', '520000');
run('planCuotasPreview()');
ok(/Queda debiendo <b>\$420\.000/.test(els['pf-cuotas-prev'].innerHTML) && /Cuota 3/.test(els['pf-cuotas-prev'].innerHTML), 'muestra cómo quedan las cuotas mientras se carga', els['pf-cuotas-prev'].innerHTML.slice(0, 120));
TOASTS.length = 0;
await get('confirmPlan()');
ok(/falta el DNI y el teléfono del cliente \(arriba de todo\)/.test(TOASTS.map(t => t[1]).join()) && !W.adds.length, 'para dejarlo debiendo pide DNI y teléfono, y dice dónde están', TOASTS);
ok(els['pf-cli-dni'].classList.contains('pf-falta') && els['pf-cli-tel'].classList.contains('pf-falta'), 'y los marca en rojo (Alan, 24/12: no se veía cuál faltaba)');
TOASTS.length = 0; setV('pf-cli-tel', '1166667788');
await get('confirmPlan()');
ok(/falta el DNI del cliente/.test(TOASTS.map(t => t[1]).join()) && !/teléfono/.test(TOASTS.map(t => t[1]).join()), 'si falta uno solo, dice cuál', TOASTS);
setV('pf-cli-dni', '30111222'); setV('pf-cli-tel', '1166667788'); setV('pf-garantia', '6');
await get('confirmPlan()');
ok(typeof ctx.__PIN === 'function' && /PIN de dueño/.test(ctx.__PINMSG) && !W.adds.length, 'pide el PIN del dueño antes de guardar nada');
ctx.__PIN();
await tick(); await tick(); await tick();
const alta = W.adds.find(a => a[0] === 'planes');
ok(!!alta && alta[1].modalidad === 'llevaYa' && alta[1].anticipo === 100000 && alta[1].precioPactado === 520000, 'con el PIN: crea el plan en cuotas', alta && alta[1]);
ok(alta[1].cuotas.length === 3 && suma(alta[1].cuotas) === 420000 && alta[1].fechaLimite === '2026-11-30', 'con sus 3 cuotas (fecha límite = la última)', alta[1].cuotas);
ok(!!alta[1].entregadoEn && alta[1].estado === 'activo' && alta[1].pagos[0].codigo, 'el equipo ya se entregó; el anticipo con su código');
const vta = W.updates.find(u => u[0] === 'stock' && u[1] === 's1');
ok(alta[1].garantiaMeses === 6 && vta[2].garantiaMeses === 6 && vta[2].garantiaHasta > vta[2].fecha_venta && vta[2].ventaComprobante.garantiaMeses === 6, 'con la garantía (en el plan, en el equipo y en el comprobante)', vta && vta[2]);
ok(!!vta && vta[2].vendido === true && vta[2].forma_pago === 'Plan en cuotas' && vta[2].planDebe === 420000 && !vta[2].reservado, 'el equipo sale VENDIDO hoy (no reservado)', vta && vta[2]);
ok(vta[2].clienteDni === '30111222' && !!vta[2].fecha_venta, 'con los datos del cliente y la fecha de venta');
const mov = W.adds.find(a => a[0] === 'caja_movimientos');
ok(!!mov && mov[1].monto === 100000 && mov[1].categoria === 'Plan ahorro' && mov[1].planLlevaYa === true, 'el anticipo entra a la caja (una sola vez)', mov && mov[1]);
ok(W.adds.filter(a => a[0] === 'caja_movimientos').length === 1, 'no entra a la caja el precio entero: solo lo que dejó');
ok(mov[1].planEntregaEquipo === true && mov[1].planStockId === 's1' && mov[1].planPrecio === 520000 && /Galaxy A54/.test(mov[1].itemNombre) && !mov[1].stockId,
  'ese cobro queda marcado como la venta del equipo (sin stockId: borrarlo no lo "devuelve" al stock)', mov[1]);
ok(!!vta[2].ventaComprobante && vta[2].ventaComprobante.forma_pago === 'Plan en cuotas' && vta[2].ventaComprobante.saldoAbonado === 100000 && /saldo \$420\.000 en cuotas/.test(vta[2].ventaComprobante.notas),
  'el equipo guarda los datos del comprobante A5 (para volver a sacarlo desde la caja)', vta[2].ventaComprobante);
const MOV_ENTREGA = Object.assign({ id: 'm-entrega' }, mov[1]);
ok(/Se llevó el equipo debiendo/.test(ctx.__TG || '') && /debe \$420000/.test(ctx.__TG), 'avisa por Telegram', ctx.__TG);
await esperar(300);
ok(/PLAN EN CUOTAS/.test(ctx.__HTML) && /Saldo adeudado/.test(ctx.__HTML), 'imprime la hoja del plan en cuotas');
ok(/<table class="scron">/.test(ctx.__HTML) && /30\/11\/2026/.test(ctx.__HTML) && /140\.000/.test(ctx.__HTML), 'con el cronograma de cuotas y sus vencimientos');
ok(/reconoce adeudar el saldo/.test(ctx.__HTML) && /<th class="n">Debe<\/th>/.test(ctx.__HTML), 'condiciones: reconoce lo que debe; renglones con columna "Debe"');
ok(!/PRECIO CONGELADO/.test(ctx.__HTML) && !/no se devuelven en efectivo/.test(ctx.__HTML), 'sin las condiciones del plan ahorro (precio congelado, desistir)');

reset(); ctx.__YAVENDIDO = true;
run("openPlanForm(); planModalidad('llevaYa'); _planElegirStock('s1')");
setV('pf-cli-nombre', 'Gómez, Ana'); setV('pf-cli-dni', '1'); setV('pf-cli-tel', '2'); setV('pf-precio', '520000'); setV('pf-pago1', '0'); setV('pf-primera', '2026-10-01');
await get('confirmPlan(true)'); await tick(); await tick();
ok(!W.adds.length && !W.updates.length && /ya figura vendido/.test(TOASTS.map(t => t[1]).join()), 'si otro celu lo vendió recién: no guarda NADA y avisa', [W.adds.length, TOASTS]);
ctx.__YAVENDIDO = false;

console.log('\n3b) Cuenta como equipo vendido del día (Alan, 24/12)');
vm.runInContext(fs.readFileSync(DIR + 'equipos-dia.js', 'utf8'), ctx, { filename: 'equipos-dia.js' });
ctx.__MOVS = [MOV_ENTREGA, { id: 'm-cuota', tipo: 'ingreso', categoria: 'Plan ahorro', monto: 140000, planId: 'plan-nuevo', esPlan: true, planLlevaYa: true }];
const eqd = run('eqDiaVentas(__MOVS)');
ok(eqd.equipos.length === 1 && /Galaxy A54/.test(eqd.equipos[0].nombre) && eqd.equipos[0].precio === 100000 && eqd.equipos[0].debe === 420000 && eqd.equipos[0].stockId === 's1',
  '"📱 Equipos" de Ventas del día: 1 equipo, con lo que dejó y lo que debe', eqd.equipos);
ok(!eqd.otros.some(x => x.precio === 100000) && eqd.otros.length === 1, 'el anticipo no se cuenta dos veces; la cuota que paga después no es otro equipo', eqd.otros);
ok(run('eqDiaTotales(eqDiaVentas(__MOVS).equipos).sinCosto') === 0, 'no lo marca como "sin costo"');
ctx.__MOVS2 = [{ id: 'm-ahorro', tipo: 'ingreso', categoria: 'Plan ahorro', monto: 0, esPlan: true, planId: 'p9', planEntregaEquipo: true, planPagadoAntes: 300000, planPrecio: 300000, planStockId: 's9', itemNombre: 'Samsung A15' }];
const eqa = run('eqDiaVentas(__MOVS2)');
ok(eqa.equipos.length === 1 && eqa.equipos[0].ahorro && eqa.equipos[0].precio === 0 && eqa.equipos[0].debe === 0 && eqa.equipos[0].pagadoAntes === 300000,
  '🐷 plan ahorro entregado: cuenta como equipo vendido hoy, en $0 (ya estaba pagado) y sin deuda', eqa.equipos);
// Sin anticipo: igual queda el movimiento en $0 para que el equipo cuente
reset();
run("openPlanForm(); planModalidad('llevaYa')");
run("_planElegirStock('s1')");
setV('pf-cli-nombre', 'Sosa, Luis'); setV('pf-cli-dni', '1'); setV('pf-cli-tel', '2'); setV('pf-precio', '300000'); setV('pf-pago1', '0'); setV('pf-ncuotas', '2'); setV('pf-primera', '2026-10-01');
await get('confirmPlan(true)'); await tick(); await tick(); await tick();
const m0 = W.adds.find(a => a[0] === 'caja_movimientos');
ok(!!m0 && m0[1].monto === 0 && m0[1].planEntregaEquipo === true, 'si no deja nada hoy, igual se anota (en $0) y el equipo cuenta', W.adds.map(a => a[0]));
await esperar(300);
run('PLANES.shift()');   // ese plan de prueba no sigue (el de abajo es el de Ana)

console.log('\n3c) Desde la caja: el comprobante de una venta de equipo (A5 o ticket)');
run(`MOVIMIENTOS = [__MOVS[0], { id: 'v2', tipo: 'ingreso', categoria: 'Venta equipo', stockId: 's7', montoEquipo: 300000, monto: 300000 },
  { id: 'v3', tipo: 'ingreso', categoria: 'Accesorios', monto: 5000 }];
  closeMovForm = () => {}; ofrecerComprobanteEquipo = o => { __CE = o; }; ofrecerComprobanteVenta = id => { __CV = id; };`);
run("_movComprobante('m-entrega')");
ok(ctx.__CE && ctx.__CE.stockId === 's1' && ctx.__CE.movId === 'm-entrega' && ctx.__CE.reimprimir && ctx.__CE.reimprimir.precio === 520000, 'equipo en cuotas: ofrece A5 o ticket (A5 con el precio final)', ctx.__CE);
run("_movComprobante('v2')");
ok(ctx.__CE.stockId === 's7' && ctx.__CE.reimprimir.precio === 300000, 'venta de equipo común: también A5 o ticket');
run("_movComprobante('v3')");
ok(ctx.__CV === 'v3', 'una venta sin equipo: el ticket de siempre');
const cvsrc = fs.readFileSync(DIR + 'comprobante-venta.js', 'utf8');
ok(/if \(o\.reimprimir && typeof reimprimirVentaA5 === 'function'\) \{ reimprimirVentaA5\(o\.stockId/.test(cvsrc), 'el A5 de una venta ya hecha se arma con lo guardado en el equipo');
ok(/onclick="_movComprobante\(editingMovId\)">🧾 Comprobante de esta venta/.test(fs.readFileSync(DIR + 'caja.html', 'utf8')), 'el botón del movimiento usa la elección');

console.log('\n4) El detalle y los pagos');
ctx._todayAR = () => '2026-10-10';
run("_planSel = 'plan-nuevo'; openPlanDetalle('plan-nuevo')");
ok(/Plan en cuotas N°/.test(els['pd-tit'].textContent) && /Debe/.test(els['pd-body'].innerHTML) && /cuota atrasada/.test(els['pd-body'].innerHTML), 'el detalle: debe y avisa la cuota atrasada', els['pd-body'].innerHTML.slice(0, 200));
ok(/Registrar pago de cuota/.test(els['pd-acciones'].innerHTML) && /Comprobante de venta/.test(els['pd-acciones'].innerHTML), 'botones: pagar cuota y comprobante de venta');
ok(/planRecordarCuota\(\)/.test(els['pd-acciones'].innerHTML) && /planAnularAbrir\(\)/.test(els['pd-acciones'].innerHTML), 'y recordarle la cuota / anular el plan');
ok(!/Entregar el equipo/.test(els['pd-acciones'].innerHTML) && !/Cancelar plan/.test(els['pd-acciones'].innerHTML), 'sin "Entregar el equipo" ni "Cancelar" (ya se lo llevó)');
run('setPlanFiltro("cuotas")');
ok(/Ya se lo llevó/.test(els['planes-lista'].innerHTML) && /Cuota atrasada/.test(els['planes-lista'].innerHTML) && /debe \$420\.000/.test(els['planes-lista'].innerHTML), 'en la lista, filtro "🤝 Deben": quién debe y si está atrasado');
run('openPlanPago()');
ok(els['pp-monto'].value === '140000' && /cuota 1/.test(els['pp-info'].textContent) && /atrasada/.test(els['pp-info'].textContent), 'al cobrar propone la cuota que toca', els['pp-info'].textContent);
reset();
setV('pp-monto', '4200000');
await get('confirmPlanPago()');
ok(!W.updates.length && /no se puede cobrar/.test(TOASTS.map(t => t[1]).join()), 'un cero de más: no deja cobrar más de lo que debe', TOASTS);
reset();
setV('pp-monto', '420000');
await get('confirmPlanPago()');
await tick();
const cierre = W.updates.find(u => u[0] === 'planes' && u[2].estado === 'entregado');
ok(!!cierre && !!cierre[2].pagadoEn, 'con el último pago el plan queda cerrado ("✅ Pagado")', W.updates.filter(u => u[0] === 'planes').map(u => u[2]));
ok(W.updates.some(u => u[0] === 'stock' && u[2].planDebe === 0), 'y el equipo vendido queda sin deuda');
ok(!W.updates.some(u => u[0] === 'stock' && 'reservaSena' in u[2]), 'no le toca la "seña de reserva" a un equipo vendido');
ok(/Terminó de pagar/.test(TOASTS.map(t => t[1]).join()), 'avisa que terminó de pagar');

console.log('\n5) Si se borra un pago de la caja, vuelve a deber');
reset();
ctx.__PLANDOC = { modalidad: 'llevaYa', estado: 'entregado', precioPactado: 520000, pagado: 520000, equipo: { stockId: 's1' },
  pagos: [{ fecha: 'a', monto: 100000 }, { fecha: 'b', monto: 420000 }] };
await get("_planRevertirPago('plan-nuevo', 420000, 'b')");
ok(W.updates.some(u => u[0] === 'planes' && u[2].estado === 'activo'), 'el plan vuelve a "activo"', W.updates);
ok(W.updates.some(u => u[0] === 'stock' && u[2].planDebe === 420000), 'y el equipo vuelve a mostrar lo que debe');

console.log('\n6) El aviso de la mañana (Telegram)');
const src = fs.readFileSync(DIR + 'api/_cron-resumen-telegram.js', 'utf8');
const trozo = src.slice(src.indexOf('export function hoyAR'), src.indexOf('export default')).replace(/export /g, '');
const cx = { console, Date, Math, Number, String, Array, Object, JSON, Set };
vm.createContext(cx);
vm.runInContext(trozo + '\nthis.armar = armarParteOficina; this.texto = textoParteOficina; this.atr = cuotasAtrasadas;', cx);
const planes = [Object.assign({ nro: 31, estado: 'activo', cliente: { nombre: 'Gómez, Ana' } }, P),
  Object.assign({ nro: 32, estado: 'activo', cliente: { nombre: 'Al día' } }, P, { pagado: 240000 }),
  { nro: 33, estado: 'activo', precioPactado: 1, pagado: 0 }];
const a = cx.atr(planes, '2026-10-05');
ok(a.length === 1 && a[0].nro === 31 && a[0].monto === 140000 && a[0].dias === 4, 'solo los planes en cuotas con una cuota vencida', a);
const parte = cx.armar({ ahora: Date.parse('2026-10-05T10:30:00-03:00'), repairs: [], equipos: [], planes, dia: '2026-10-05' });
const txt = cx.texto(parte, '2026-10-05');
ok(/🤝 Cuotas atrasadas/.test(txt) && /Plan N°31 · Gómez: debe \$140\.000 \(una cuota, hace 4 días\)/.test(txt), 'en el parte de las 10:30: "🤝 Cuotas atrasadas"', txt);
ok(/collection\('planes'\)\.where\('estado', '==', 'activo'\)/.test(src), 'lee solo los planes abiertos (pocas lecturas)');
vm.runInContext('this.eqs = equiposDe; this.res = armarResumen;', cx);
ok(cx.eqs({ tipo: 'ingreso', categoria: 'Plan ahorro', planEntregaEquipo: true }) === 1 && cx.eqs({ tipo: 'ingreso', categoria: 'Plan ahorro', planLlevaYa: true }) === 0,
  'en el resumen del día por Telegram, el equipo en cuotas cuenta como vendido (las cuotas no)');
const resTg = cx.res({ dia: '2026-12-24', movs: [{ tipo: 'ingreso', categoria: 'Plan ahorro', monto: 0, planEntregaEquipo: true, planPagadoAntes: 300000, itemNombre: 'Samsung A15' },
  { tipo: 'ingreso', categoria: 'Plan ahorro', monto: 100000, planEntregaEquipo: true, itemNombre: 'Moto G32' }], ingresadas: [], entregadas: [] });
ok(/Equipos vendidos: 2/.test(resTg) && /Samsung A15 \(plan ahorro, ya pagado\)/.test(resTg) && /Moto G32 \$100\.000 \(anticipo, en cuotas\)/.test(resTg),
  'Telegram: el plan ahorro entregado y el de cuotas cuentan, cada uno con su aclaración', resTg);

console.log('\n7) La lista de equipos al armar el plan (Alan, 24/12: "no aparece la lista")');
run(`_planStockId = null; CAJA_STOCK = []; _cajaStockEstado = '';`);
els['pf-buscar'].value = '';
run('_planBuscarStock()');
ok(/Cargando los equipos/.test(els['pf-stock-res'].innerHTML), 'si el stock todavía no llegó: "Cargando…" (antes: vacío, sin decir nada)');
run(`CAJA_STOCK = [{ id: 'a', marca: 'Samsung', modelo: 'A15', precio: 250000, vendido: false },
  { id: 'b', marca: 'Motorola', modelo: 'G32', precio: 280000, vendido: false },
  { id: 'c', marca: 'iPhone', modelo: '11', vendido: false, reservado: true }]; _cajaStockEstado = 'ok';`);
run('_planBuscarStock()');
const lst = els['pf-stock-res'].innerHTML;
ok(/2 equipos disponibles/.test(lst) && /Samsung/.test(lst) && /Motorola/.test(lst) && !/iPhone/.test(lst), 'sin escribir nada ya muestra todos los disponibles (no los reservados)', lst.slice(0, 160));
const cj = fs.readFileSync(DIR + 'caja.js', 'utf8');
ok(/planModalidad\('ahorro'\);\s*\/\/[^\n]*\n\s*try \{ listenCajaStock\(\); \}/.test(cj), 'al abrir "Nuevo plan" pide el stock aunque no se haya abierto "Vender equipo"');
ok(/const pf = document\.getElementById\('planform-modal'\);\s*if \(pf && !pf\.classList\.contains\('hidden'\)\) _planBuscarStock\(\)/.test(cj), 'y cuando llega, la lista se completa sola');

console.log('\n8) Imprimir desde el celu (Alan, 24/12: "no me deja imprimir nada")');
const pj = fs.readFileSync(DIR + 'print.js', 'utf8');
const cuerpo = (ini, fin) => pj.slice(pj.indexOf(ini), pj.indexOf(fin, pj.indexOf(ini)));
ok(/_imprimirTocando\('hoja', `<!DOCTYPE html>/.test(cuerpo('function printPlanAhorro', '\n}\n')) && !/_openPrint\(/.test(cuerpo('function printPlanAhorro', '\n}\n')),
  'la hoja del plan sale como las demás A5: directo o a la impresora de la caja (antes: siempre una ventana aparte)');
ok(/_imprimirTocando\('hoja'/.test(cuerpo('function printReserva', '\n}\n')), 'la de reserva también');
// La ventana de impresión: barra con Imprimir y Cerrar, y el print aunque no llegue el "load"
const W2 = { printed: 0, closed: false, history: { length: 1, back() {} }, focus() {}, print() { this.printed++; }, close() { this.closed = true; }, addEventListener() {} };
const nodos = [];
const mk = tag => ({ tag, style: {}, textContent: '', _html: '', set innerHTML(v) { this._html = v; this._btn = { si: { onclick: null }, no: { onclick: null } }; }, get innerHTML() { return this._html; },
  querySelector(sel) { return sel === '.si' ? this._btn.si : this._btn.no; }, appendChild(n) { nodos.push(n); } });
W2.document = { readyState: 'complete', open() {}, write(h) { this._h = h; }, close() {}, getElementById: () => null,
  createElement: mk, head: { appendChild(n) { nodos.push(n); } }, body: { firstChild: null, insertBefore(n) { nodos.push(n); } } };
ctx.window.open = () => W2;
run('_openPrint = undefined');
vm.runInContext(pj.slice(pj.indexOf('function _openPrint'), pj.indexOf('// ══', pj.indexOf('function _openPrint'))), ctx);
run('_openPrint("<html><body>hoja</body></html>", "Plan")');
const barra = nodos.find(n => n.id === 'pr-barra');
ok(!!barra && /Imprimir/.test(barra.innerHTML) && /Cerrar/.test(barra.innerHTML), 'la ventana trae arriba 🖨️ Imprimir y ✕ Cerrar', nodos.map(n => n.id || n.tag));
ok(nodos.some(n => n.tag === 'style' && /@media print\{#pr-barra\{display:none/.test(n.textContent)), 'y esa barra no sale en el papel');
await esperar(500);
ok(W2.printed === 1, 'abre el diálogo aunque el navegador no avise "load" (iPhone)', W2.printed);
barra._btn.si.onclick(); barra._btn.no.onclick();
ok(W2.printed === 2 && W2.closed, 'los botones imprimen y cierran');

console.log('\n9) La pantalla');
const ch = fs.readFileSync(DIR + 'caja.html', 'utf8');
ok(/onclick="planModalidad\('llevaYa'\)"/.test(ch) && /Se lo lleva hoy y paga en cuotas/.test(ch), 'en "Nuevo plan": 🐷 Ahorra / 🤝 Se lo lleva hoy');
ok(/id="pf-ncuotas"/.test(ch) && /id="pf-primera"/.test(ch) && /<script src="plan-cuotas\.js"><\/script>/.test(ch), 'cuántas cuotas, cada cuántos días, la primera; y carga plan-cuotas.js');

console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
process.exit(fails ? 1 : 0);
})();
