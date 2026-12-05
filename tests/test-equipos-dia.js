// 📱 Equipos vendidos en el día, en la caja. Alan (16/11): "¿me podés
// agregar en la caja un resumen de equipos vendidos en el día?"
const fs = require('fs'), vm = require('vm'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');

const els = { 'caja-equipos-dia': { innerHTML: '', style: {} } };
const ctx = { console, Math, Number, String, Array, Object, JSON, Date, localStorage: { getItem: () => null, setItem() {} },
  document: { getElementById: id => els[id] || null, createElement: () => ({}), head: { appendChild() {} } },
  fmt: n => '$' + Math.round(n).toLocaleString('es-AR'), esc: s => String(s) };
vm.createContext(ctx);
vm.runInContext(leer('equipos-dia.js'), ctx, { filename: 'equipos-dia.js' });
const run = c => vm.runInContext(c, ctx);

ctx.MOVS = [
  // Desde la caja (venta de equipo), con funda
  { tipo: 'ingreso', categoria: 'Venta equipo', descripcion: 'Venta: Apple iPhone 13 · IMEI 356 + Funda', itemNombre: 'Apple iPhone 13',
    monto: 806000, montoEquipo: 800000, gananciaARS: 150000, metodoPago: 'Efectivo', vendedor: 'Nacho', createdAt: '2026-11-16T15:30:00Z' },
  // Desde el Stock, sin costo cargado
  { tipo: 'ingreso', categoria: 'Venta', stockId: 's1', descripcion: 'Venta: Samsung A54 128GB', monto: 450000, metodoPago: 'Transferencia', sinCosto: true, createdAt: '2026-11-16T13:00:00Z' },
  // Desde el Stock, saldo de una seña
  { tipo: 'ingreso', categoria: 'Venta', stockId: 's2', descripcion: 'Venta: Motorola G24 (saldo · ya había dejado $50.000)', monto: 150000, costoARSTotal: 120000, gananciaARS: 80000, createdAt: '2026-11-16T18:00:00Z' },
  // En el carrito, con un cargador
  { tipo: 'ingreso', categoria: 'Venta producto', monto: 320000, items: [
    { source: 'equipo', nombre: 'Xiaomi Redmi 13', qty: 1, precioUnit: 300000, costoARSUnit: 220000 },
    { source: 'producto', nombre: 'Cargador', qty: 1, precioUnit: 20000 } ], createdAt: '2026-11-16T16:00:00Z' },
  // Lo que NO es una venta de equipo
  { tipo: 'ingreso', categoria: 'Seña venta', descripcion: 'Seña iPhone 12', monto: 50000 },
  { tipo: 'ingreso', categoria: 'Venta', descripcion: 'Venta suelta', monto: 3000 },
  { tipo: 'ingreso', categoria: 'Reparación', monto: 40000 },
  { tipo: 'egreso', categoria: 'Venta equipo', monto: 1 },
];

console.log('\n1) Qué cuenta como equipo vendido');
const L = run('eqDiaLista(MOVS)');
ok(L.length === 4, 'los tres caminos (caja, Stock y carrito); sin señas, ventas sueltas ni reparaciones', L.map(x => x.nombre));
ok(L.map(x => x.nombre).join() === 'Samsung A54 128GB,Apple iPhone 13,Xiaomi Redmi 13,Motorola G24', 'ordenados por hora, con el nombre limpio (sin IMEI, sin "saldo", sin la funda)', L.map(x => x.nombre));
const ip = L.find(x => /iPhone/.test(x.nombre));
ok(ip.precio === 800000 && ip.ganancia === 150000 && ip.vendedor === 'Nacho', 'el precio del equipo (sin la funda), la ganancia y quién lo vendió', ip);
ok(L.find(x => /A54/.test(x.nombre)).ganancia === null, 'sin costo cargado: no inventa la ganancia');
ok(L.find(x => /Redmi/.test(x.nombre)).precio === 300000 && L.find(x => /Redmi/.test(x.nombre)).ganancia === 80000, 'en el carrito: solo la línea del equipo');
ok(L.find(x => /G24/.test(x.nombre)).saldo === true && L.find(x => /G24/.test(x.nombre)).precio === 150000, 'el saldo de una seña se marca como tal');
const T = run('eqDiaTotales(eqDiaLista(MOVS))');
ok(T.cant === 4 && T.total === 1700000 && T.ganancia === 310000 && T.sinCosto === 1, 'totales: cuántos, cuánto y la ganancia de los que tienen costo', T);

console.log('\n2) En pantalla: 🧾 Ventas del día con pestañas (Alan, 05/12)');
ctx.MOVIMIENTOS = ctx.MOVS.concat([
  { tipo: 'ingreso', categoria: 'Venta producto', items: [{ source: 'producto', nombre: 'Funda' }], monto: 15000, gananciaARS: 9000, vendidoPor: 'Nacho', createdAt: '2026-11-16T12:00:00Z' },
]);
const V = run('eqDiaVentas(MOVIMIENTOS)');
ok(V.equipos.length === 4 && V.repar.length === 1 && V.acces.length === 1 && V.otros.length === 2 && V.cant === 8,
   'cada cosa en su pestaña: 4 equipos, 1 reparación, 1 accesorio y en "Otros" la seña y la venta suelta', { e: V.equipos.length, r: V.repar.length, a: V.acces.length, o: V.otros.length });
ok(V.vend[0].nombre === 'Nacho' && V.vend[0].n === 2 && V.vend[0].total === 821000 && V.vend[V.vend.length - 1].nombre === 'Sin anotar', 'por vendedor: lo de cada uno, y lo sin anotar al final', V.vend);
ctx.tpEsDueno = () => true;
run("_eqDiaAbierto = false; renderEquiposDia()");
let h = els['caja-equipos-dia'].innerHTML;
ok(/Ventas del día/.test(h) && /📱 4 equipos/.test(h) && /🔧 1 reparación/.test(h) && /🎧 1 venta/.test(h) && !/eqd-lista/.test(h), 'cerrado: cuánto de cada cosa, sin la lista');
run("eqDiaVer('equipos')");
h = els['caja-equipos-dia'].innerHTML;
ok(/eqd-tab on[^>]*><span>📱 <b>4<\/b><\/span><small>Equipos/.test(h) && /\$1\.834\.000/.test(h) && !/eqd-resumen/.test(h) && /gana \$150\.000/.test(h) && /sin costo/.test(h) && /Ganancia de los equipos/.test(h), 'abierto: las pestañas (con cuántos), el total del día y la ganancia de cada equipo');
run("eqDiaVer('vend')");
h = els['caja-equipos-dia'].innerHTML;
ok(/eqd-tab on[^>]*><span>🧑‍💼<\/span><small>Vendedores/.test(h) && /Nacho/.test(h) && /eqd-barra/.test(h) && /Sin anotar/.test(h), 'pestaña Vendedores');
ctx.tpEsDueno = () => false; ctx.tpPuede = () => false;
run("eqDiaVer('equipos')");
h = els['caja-equipos-dia'].innerHTML;
ok(/📱 <b>4<\/b><\/span><small>Equipos/.test(h) && /Samsung A54/.test(h) && !/\$1\.834\.000/.test(h) && !/gana/.test(h) && !/Ganancia/.test(h), 'el empleado sin permiso de "plata del día" ve cuáles, pero no los totales ni la ganancia');
ctx.MOVIMIENTOS = [{ tipo: 'egreso', monto: 1 }];
run('renderEquiposDia()');
ok(els['caja-equipos-dia'].style.display === 'none', 'si no hubo ventas, no ocupa lugar');

console.log('\n3) Enganchado');
ok(/if \(typeof renderEquiposDia === 'function'\) renderEquiposDia\(\);/.test(leer('caja.js')), 'se actualiza junto con los números de la caja');
const css = leer('caja.css');
ok(/#caja-tab \{[^}]*overflow-y: auto/.test(css) && /#caja-tab > \* \{ flex-shrink: 0; \}/.test(css) && /#caja-tab \.list-wrap \{ flex: none; overflow: visible; \}/.test(css),
   'en la caja se desliza la página entera: el recuadro de ventas ya no se aplasta ni se corta');
ok(/\.mov-search-wrap \{[^}]*position:sticky/.test(css), 'el buscador queda arriba al bajar por los movimientos');
ok(/\.caja-montos-ocultos \.eqd-suma,\s*\.caja-montos-ocultos \.mov-mr-item b \{ font-size: 0 !important/.test(css)
   && (leer('equipos-dia.js').match(/class="eqd-suma"/g) || []).length >= 5, 'con el 🙈 se tapan las sumas de Ventas del día y los totales por método');
ok(/const verPlata = \(typeof _cajaIsOwner !== 'undefined' && _cajaIsOwner\) \|\| typeof tpPuede !== 'function' \|\| tpPuede\('totales'\);\s*if \(!isFiltering && verPlata\)/.test(leer('caja.js')),
   'los totales por método (Efectivo $…) solo con permiso de ver la plata: el que cierra a ciegas no sabe cuánto tiene que haber');
ok(/id="caja-equipos-dia"/.test(leer('caja.html')) && /<script src="equipos-dia\.js"><\/script>/.test(leer('caja.html')), 'está en la caja');

console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
process.exit(fails ? 1 : 0);
