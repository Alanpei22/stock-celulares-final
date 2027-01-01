// 🔎 Cruce de las ventas de equipos de la caja con el stock (cruce-ventas.js).
// Alan (18/12): "necesito que hagamos un cruce de ventas de equipo con los
// IMEIs o los modelos para ver si ya se vendieron o no. Porque por ahí se
// vendieron y no los tengo descontados del stock".
const fs = require('fs'), vm = require('vm'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');

const els = {};
const nuevoEl = id => ({ id, value: '', innerHTML: '', textContent: '', disabled: false, addEventListener() {}, remove() { delete els[this.id]; } });
const TOASTS = [], UPDATES = [], MOVS = [], LEIDO = [];
let CONFIRMA = true, FRENAR = false, MOVS_CAJA = [];
const ctx = {
  console, Math, Number, String, Array, Object, JSON, Date, Set, Map, Promise, isNaN, setTimeout: () => 0,
  esc: s => String(s == null ? '' : s),
  toast: (m, t) => TOASTS.push([m, t]),
  confirm: () => CONFIRMA,
  tpFrenar: () => FRENAR,
  tpEsDueno: () => true,
  marcaCanon: m => /iphone|apple/i.test(m || '') ? 'iPhone' : String(m || '').replace(/^./, c => c.toUpperCase()),
  movStock: m => MOVS.push(m),
  render: () => {},
  cargarVendidos: () => Promise.resolve(ctx.VENDIDOS),
  document: {
    getElementById: id => els[id] || (['cvx-res', 'cvx-buscar'].includes(id) ? (els[id] = nuevoEl(id)) : null),
    createElement: () => nuevoEl(''),
    body: { appendChild: n => { els['cvx-modal'] = n; } },
    head: { appendChild() {} },
  },
  db: { collection: c => ({
    where: (campo, op, v) => ({ get: () => { LEIDO.push([c, campo, op, v]); return Promise.resolve({ size: MOVS_CAJA.length, docs: MOVS_CAJA.map(m => ({ id: m.id, data: () => m })) }); } }),
    doc: id => ({ update: d => { UPDATES.push({ c, id, d }); return Promise.resolve(); } }),
  }) },
};
const hace = d => new Date(Date.parse('2026-12-18T15:00:00Z') - d * 864e5).toISOString();
ctx.STOCK = [
  { id: 'i13', marca: 'iPhone', modelo: '13', almacenamiento: '128GB', estado: 'Usado', imei: '356000000012345', fecha: hace(40), precio: 900000, garantiaMeses: 3 },
  { id: 'i13p', marca: 'Apple', modelo: 'iPhone 13 Pro', almacenamiento: '256GB', estado: 'Usado', fecha: hace(40) },
  { id: 'a54a', marca: 'Samsung', modelo: 'A54', almacenamiento: '128GB', estado: 'Nuevo', fecha: hace(30) },
  { id: 'a54b', marca: 'samsung', modelo: 'Galaxy A54', almacenamiento: '128', estado: 'Nuevo', fecha: hace(30) },
  { id: 'r13', marca: 'Xiaomi', modelo: 'Redmi 13', estado: 'Nuevo', fecha: hace(20) },
  { id: 'g32', marca: 'Motorola', modelo: 'Moto G32', estado: 'Usado', imei: '356222222200001', fecha: hace(10) },
  { id: 'nuevo', marca: 'Motorola', modelo: 'E13', estado: 'Nuevo', fecha: hace(1) },
  { id: 'cj', marca: 'iPhone', modelo: '11', estado: 'Usado', imei: '356999999999999', fecha: hace(5), origen: 'canje' },
];
ctx.VENDIDOS = [
  { id: 'v1', marca: 'Motorola', modelo: 'E13', vendido: true, fecha_venta: hace(6) },
];
vm.createContext(ctx);
vm.runInContext(leer('cruce-ventas.js'), ctx, { filename: 'cruce-ventas.js' });
const M = ctx.cvxModeloCoincide;
const S = id => ctx.STOCK.find(p => p.id === id);

(async () => {
  console.log('\n1) ¿La venta habla de este modelo?');
  ok(M('Apple iPhone 13 128GB', S('i13')) && M('iphone 13', S('i13')), '"iPhone 13" = iPhone 13');
  ok(!M('iPhone 13 Pro', S('i13')) && !M('iPhone 13', S('i13p')), 'un 13 Pro no es un 13 (ni al revés)');
  ok(M('iPhone 13 Pro 256 GB', S('i13p')), 'el 13 Pro con su memoria');
  ok(!M('iPhone 13 256GB', S('i13')), 'otra memoria, otro equipo');
  ok(!M('Redmi 13', S('i13')) && !M('13', S('i13')), 'un "Redmi 13" (o un "13" pelado) no es un iPhone 13');
  ok(M('Samsung A54', S('a54a')) && M('Galaxy A54 128 gb', S('a54b')) && M('A54', S('a54a')), 'Samsung A54 / Galaxy A54 / A54');
  ok(!M('Samsung A5', S('a54a')) && !M('Motorola A54', S('a54a')), 'ni otro número ni otra marca');
  ok(M('Xiaomi Redmi 13', S('r13')) && !M('Redmi Note 13', S('r13')), 'Redmi 13 sí; Redmi Note 13 no');
  ok(M('Motorola G32', S('g32')) && M('moto g32', S('g32')), 'Motorola G32 = Moto G32');

  console.log('\n2) El cruce');
  const movs = [
    // Vendido a mano con el IMEI → seguro
    { id: 'm1', tipo: 'ingreso', categoria: 'Venta equipo', descripcion: 'Venta: Moto G32 · IMEI 356222222200001', monto: 250000, fecha: '2026-12-15', createdAt: hace(3), vendedor: 'Nacho', clienteNombre: 'Juan', metodoPago: 'Efectivo' },
    // Atado al equipo (itemId) y el equipo no quedó vendido → seguro
    { id: 'm2', tipo: 'ingreso', categoria: 'Venta equipo', descripcion: 'Venta: Xiaomi Redmi 13', itemId: 'r13', itemSource: 'equipo', monto: 300000, fecha: '2026-12-16', createdAt: hace(2) },
    // A mano, sin IMEI: posible, con los DOS A54 como candidatos
    { id: 'm3', tipo: 'ingreso', categoria: 'Venta equipo', descripcion: 'Venta: Samsung A54 128GB + Funda', monto: 500000, fecha: '2026-12-14', createdAt: hace(4) },
    // Canje: el IMEI que aparece es el del usado que ENTRA → no es una venta de ese
    { id: 'm4', tipo: 'ingreso', categoria: 'Venta equipo', descripcion: 'Venta: iPhone 15 · canje: iPhone 11 IMEI 356999999999999 ($300.000)', canje: { imei: '356999999999999' }, monto: 500000, fecha: '2026-12-17', createdAt: hace(1) },
    // Una reparación con un IMEI del stock: no es una venta
    { id: 'm5', tipo: 'ingreso', categoria: 'Reparación', descripcion: 'Pin de carga iPhone 13 IMEI 356000000012345', monto: 30000, fecha: '2026-12-17', createdAt: hace(1) },
    // Seña de un equipo: no es una venta
    { id: 'm6', tipo: 'ingreso', categoria: 'Seña', esSena: true, descripcion: 'Seña iPhone 13', stockId: 'i13', monto: 50000, fecha: '2026-12-17', createdAt: hace(1) },
    // E13 vendido el mismo día que uno que ya figura vendido → ya está descontado
    { id: 'm7', tipo: 'ingreso', categoria: 'Venta equipo', descripcion: 'Venta: Motorola E13', monto: 150000, fecha: '2026-12-12', createdAt: hace(6) },
    // iPhone 13 vendido ANTES de que se cargara el que hay en stock → era otro
    { id: 'm8', tipo: 'ingreso', categoria: 'Venta equipo', descripcion: 'Venta: iPhone 13 128GB', monto: 800000, fecha: '2026-10-01', createdAt: hace(60) },
    // Un egreso o una venta de accesorio: nada
    { id: 'm9', tipo: 'egreso', categoria: 'Compra', descripcion: 'Compra iPhone 13', monto: 1, fecha: '2026-12-17', createdAt: hace(1) },
    { id: 'm10', tipo: 'ingreso', categoria: 'Venta producto', descripcion: 'Funda iPhone 13', monto: 5000, fecha: '2026-12-17', createdAt: hace(1) },
  ];
  const r = ctx.cvxCruzar(movs, ctx.STOCK, ctx.VENDIDOS);
  const seg = Object.fromEntries(r.seguros.map(x => [x.movId, x]));
  ok(seg.m1 && seg.m1.equipo.id === 'g32' && seg.m1.por === 'imei', '🔴 la venta escrita a mano con el IMEI del Moto G32', r.seguros.map(x => x.movId));
  ok(seg.m2 && seg.m2.equipo.id === 'r13' && seg.m2.por === 'atada', '🔴 la venta atada al Redmi 13 que quedó sin descontar');
  ok(r.seguros.length === 2, 'y ningún otro seguro (ni el usado del canje, ni la reparación, ni la seña)', r.seguros.map(x => x.movId));
  const pos = Object.fromEntries(r.posibles.map(x => [x.movId, x]));
  ok(pos.m3 && pos.m3.candidatos.map(p => p.id).sort().join() === 'a54a,a54b' && pos.m3.nombre === 'Samsung A54 128GB', '🟡 el A54 vendido a mano: los dos A54 del stock como candidatos', pos.m3);
  ok(!pos.m7, 'el E13 que ya se descontó ese día por el Stock no aparece');
  ok(!pos.m8, 'una venta de antes de que entrara el equipo no es de ese equipo');
  ok(!pos.m10 && !pos.m9 && !pos.m5, 'ni las ventas de accesorios, ni los gastos, ni las reparaciones');
  ok(r.posibles.length === 1, 'un solo posible', r.posibles.map(x => x.movId));

  console.log('\n3) La pantalla');
  MOVS_CAJA = movs;
  ctx.cvxAbrir();
  ok(/Cruce con las ventas de la caja/.test(els['cvx-modal'].innerHTML) && /60 días/.test(els['cvx-modal'].innerHTML), 'arranca en los últimos 60 días');
  await ctx.cvxBuscar();
  ok(LEIDO.length === 1 && LEIDO[0][0] === 'caja_movimientos' && LEIDO[0][1] === 'fecha' && LEIDO[0][2] === '>=' && Math.abs(Date.parse(LEIDO[0][3]) - (Date.now() - 60 * 864e5)) < 2 * 864e5, 'lee la caja una sola vez, desde hace 60 días', LEIDO);
  let h = els['cvx-res'].innerHTML;
  ok(/Se revisaron 10 movimientos/.test(h), 'dice cuántos movimientos revisó');
  ok(/Vendidos seguro, siguen en stock \(2\)/.test(h) && /Mismo IMEI/.test(h) && /Moto G32/.test(h), '🔴 los seguros, con por qué');
  ok(/Posibles: mismo modelo \(1\)/.test(h) && (h.match(/Marcar vendido/g) || []).length === 4, '🟡 el posible con sus dos candidatos (y un "Marcar vendido" en cada uno)');
  ok(/\$250\.000/.test(h) && /Nacho/.test(h) && /a Juan/.test(h), 'con la plata, quién vendió y a quién');

  console.log('\n4) 💰 Marcar vendido');
  CONFIRMA = false;
  await ctx.cvxMarcarVendido('m1', 'g32');
  ok(!UPDATES.length, 'si dice que no, nada');
  CONFIRMA = true;
  await ctx.cvxMarcarVendido('m1', 'g32');
  const u = UPDATES[0];
  ok(u && u.c === 'stock' && u.id === 'g32' && u.d.vendido === true && u.d.fecha_venta === movs[0].createdAt && u.d.vendedor === 'Nacho' && u.d.clienteNombre === 'Juan' && u.d.forma_pago === 'Efectivo' && u.d.ventaCruceMov === 'm1',
    'el equipo queda vendido con la fecha, el vendedor, el comprador y el pago de esa venta', u);
  ok(!UPDATES.some(x => x.c === 'caja_movimientos'), 'la caja NO se toca');
  ok(MOVS[0] && MOVS[0].motivo === 'venta' && MOVS[0].cant === -1 && /cruce/.test(MOVS[0].detalle), 'queda en 📜 Movimientos de stock como venta');
  h = els['cvx-res'].innerHTML;
  ok(/Vendidos seguro, siguen en stock \(1\)/.test(h) && !/Moto G32/.test(h), 'y sale de la lista');
  await ctx.cvxMarcarVendido('m3', 'a54b');
  h = els['cvx-res'].innerHTML;
  ok(!/Posibles/.test(h), 'elegido el A54 de un posible, ese posible se va entero');
  UPDATES.length = 0; FRENAR = true;
  await ctx.cvxMarcarVendido('m2', 'r13');
  ok(!UPDATES.length, 'sin permiso de stock, no marca');
  FRENAR = false;
  ctx.cvxOcultar('m2', 'r13');
  ok(/No encontré ventas/.test(els['cvx-res'].innerHTML), '"No, este está en el local" lo saca de la lista; sin nada más, lo dice');
  const i13 = ctx.STOCK.find(p => p.id === 'i13');
  UPDATES.length = 0;
  ctx.__r = ctx.cvxCruzar([{ id: 'mx', tipo: 'ingreso', categoria: 'Venta equipo', descripcion: 'Venta: iPhone 13 · IMEI 356000000012345', fecha: '2026-12-17', createdAt: '2026-12-17T14:00:00Z' }], ctx.STOCK, []);
  vm.runInContext('_cvx.res = __r', ctx);
  await ctx.cvxMarcarVendido('mx', 'i13');
  ok(UPDATES[0] && /^2027-03-17/.test(UPDATES[0].d.garantiaHasta), 'si el equipo tiene garantía, corre desde el día de la venta', UPDATES[0] && UPDATES[0].d);
  ok(i13.vendido === true, 'y el equipo se ve vendido enseguida');

  console.log('\n5) Enganches');
  ok(/<script defer src="cruce-ventas\.js"><\/script>/.test(leer('index.html')), 'se carga en la app');
  ok(/onclick="cvxAbrir\(\)"[^>]*>🔎 Cruzar con las ventas/.test(leer('control-equipos.js')), 'botón "🔎 Cruzar con las ventas" en el control de stock');

  console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
  process.exit(fails ? 1 : 0);
})();
