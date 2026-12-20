// 📊 Qué se vende (ventas-rubros.js). Alan (20/12): "necesito que se vea bien
// el tema de ventas, las categorías y demás, no sé cuánto se vende de cada
// cosa". Se prueba que cada cobro se parta en lo que tuvo adentro, que la
// plata cierre con la caja y que el período anterior sea el justo.
const fs = require('fs'), vm = require('vm'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');

const ctx = { console, Math, Number, String, Array, Object, JSON, Date, Set, Map, Promise, esc: s => String(s == null ? '' : s) };
vm.createContext(ctx);
vm.runInContext(leer('ventas-rubros.js'), ctx, { filename: 'ventas-rubros.js' });

const PRODUCTOS = new Map([
  ['f1', { id: 'f1', nombre: 'Funda silicona A54', categoria: 'Fundas' }],
  ['h1', { id: 'h1', nombre: 'Hidrogel', categoria: 'Hidrogel' }],
  ['c1', { id: 'c1', nombre: 'Cargador 20W', categoria: 'Cargadores' }],
]);
const REPAIRS = new Map([
  ['r1', { id: 'r1', arreglos: [{ texto: 'Cambio de módulo' }] }],
  ['r2', { id: 'r2', arreglo: 'Batería' }],
  ['r3', { id: 'r3', arreglo: 'Desbloqueo cuenta Google' }],
]);
const C = { productos: PRODUCTOS, repairs: REPAIRS };
const P = m => JSON.parse(JSON.stringify(ctx.vrbPartes(m, C))).map(p => `${p.rubro}|${p.grupo}|${p.nombre}|${p.cant}|${p.plata}|${p.gan}`);

console.log('\n1) Cada cobro, partido en lo que tuvo adentro');
ok(P({ tipo: 'ingreso', categoria: 'Reparación', repairId: 'r1', monto: 80000 }).join() === 'repar|Módulo / pantalla|Módulo / pantalla|1|80000|null', 'una reparación: va por tipo de arreglo');
ok(P({ tipo: 'ingreso', categoria: 'Reparación', repairId: 'r2', monto: 90000, montoReparacion: 60000, montoProductos: 30000,
  items: [{ id: 'f1', source: 'producto', nombre: 'Funda silicona A54', qty: 1, precioUnit: 10000, costoARSUnit: 4000 }, { id: 'h1', source: 'producto', nombre: 'Hidrogel', qty: 2, precioUnit: 10000, costoARSUnit: 2000 }] }).join(' ; ')
  === 'repar|Batería|Batería|1|60000|null ; acces|Fundas|Funda silicona A54|1|10000|6000 ; protec|Hidrogel|Hidrogel|2|20000|16000',
  'reparación + funda + 2 hidrogeles: cada cosa a su rubro, con su ganancia');
ok(P({ tipo: 'ingreso', categoria: 'Venta equipo', itemId: 'a54', itemSource: 'equipo', itemNombre: 'Samsung A54', monto: 500000, gananciaARS: 120000 }).join()
  === 'equipos|Samsung|Samsung A54|1|500000|120000', 'venta de equipo: por marca y modelo, con su ganancia');
ok(P({ tipo: 'ingreso', categoria: 'Venta', stockId: 's1', descripcion: 'Venta: Apple iPhone 13 128GB', monto: 900000, sinCosto: true }).join()
  === 'equipos|iPhone|Apple iPhone 13 128GB|1|900000|null', 'venta desde Stock (sin costo: no inventa ganancia)');
ok(P({ tipo: 'ingreso', categoria: 'Venta equipo', descripcion: 'Venta: Samsung A15 · IMEI 356111111111111 + Funda', monto: 310000, montoEquipo: 300000,
  items: [{ id: 'f1', source: 'producto', nombre: 'Funda silicona A54', qty: 1, precioUnit: 10000, costoARSUnit: 4000 }] }).join(' ; ')
  === 'equipos|Samsung|Samsung A15|1|300000|null ; acces|Fundas|Funda silicona A54|1|10000|6000', 'equipo + funda en el mismo cobro: sin el IMEI en el nombre');
ok(P({ tipo: 'ingreso', categoria: 'Venta producto', monto: 27000,
  items: [{ id: 'c1', source: 'producto', nombre: 'Cargador 20W', qty: 2, precioUnit: 15000, costoARSUnit: 6000, promo: '2x27' }] }).join()
  === 'acces|Cargadores|Cargador 20W|2|27000|15000', 'con promo: la plata es lo que entró (2 cargadores por $27.000)');
ok(P({ tipo: 'ingreso', categoria: 'Venta producto', monto: 15000,
  items: [{ id: 'c1', source: 'producto', nombre: 'Cargador 20W', qty: 1, precioUnit: 15000 }, { id: 'h1', source: 'producto', nombre: 'Hidrogel', qty: 1, precioUnit: 10000, regalo: true }] }).join(' ; ')
  === 'acces|Cargadores|Cargador 20W|1|15000|null ; protec|Hidrogel|Hidrogel|1|0|null', 'lo de regalo cuenta la unidad pero $0');
ok(P({ tipo: 'ingreso', categoria: 'Seña', repairId: 'r3', esSena: true, monto: 10000 }).join() === 'repar|Software / cuenta|Software / cuenta|0|10000|null', 'una seña de reparación: suma plata pero no cuenta el arreglo (se cuenta al cobrar el resto)');
ok(P({ tipo: 'ingreso', categoria: 'Seña', stockId: 's9', esSena: true, monto: 50000 }).join() === 'equipos|Señas y planes|Señas y planes de ahorro|0|50000|null', 'una seña de equipo: a "Señas y planes"');
ok(P({ tipo: 'ingreso', categoria: 'Hidrogel / Accesorio', descripcion: 'Hidrogel mate', monto: 8000 }).join() === 'protec|Cargado a mano|Hidrogel mate|1|8000|null', 'cargado a mano en "Hidrogel / Accesorio"');
ok(P({ tipo: 'ingreso', categoria: 'Venta producto', monto: 9000, items: [{ source: 'repuesto', id: 'rp', nombre: 'Pin de carga tipo C', qty: 3, precioUnit: 3000 }] }).join()
  === 'repuestos|Repuestos|Pin de carga tipo C|3|9000|null', 'repuestos vendidos sueltos');
ok(P({ tipo: 'ingreso', categoria: 'Otro ingreso', descripcion: 'Alquiler de vidriera', monto: 20000 }).join() === 'otros|Otro ingreso|Alquiler de vidriera|1|20000|null', 'lo demás, a Otros');
ok(P({ tipo: 'egreso', categoria: 'Compra repuesto', monto: 5000 }).length === 0, 'los gastos no son ventas');
ok(P({ tipo: 'ingreso', categoria: 'Reparación', repairId: 'zz', monto: 30000 }).join().includes('Sin detalle'), 'una reparación que no se encuentra: "Sin detalle"');
ok(ctx.vrbTrabajo('cambio de pin de carga') === 'Pin / placa de carga' && ctx.vrbTrabajo('Tapa trasera') === 'Tapa / vidrio trasero' && ctx.vrbTrabajo('limpieza por mojado') === 'Mojado / limpieza', 'los tipos de arreglo');

console.log('\n2) El período entero');
const movs = [
  { tipo: 'ingreso', categoria: 'Reparación', repairId: 'r1', monto: 80000 },
  { tipo: 'ingreso', categoria: 'Reparación', repairId: 'r1', monto: 70000 },
  { tipo: 'ingreso', categoria: 'Venta equipo', itemId: 'a54', itemSource: 'equipo', itemNombre: 'Samsung A54', monto: 500000, gananciaARS: 120000 },
  { tipo: 'ingreso', categoria: 'Venta producto', monto: 30000, items: [{ id: 'h1', source: 'producto', nombre: 'Hidrogel', qty: 3, precioUnit: 10000, costoARSUnit: 2000 }] },
  { tipo: 'ingreso', categoria: 'Venta producto', monto: 10000, items: [{ id: 'h1', source: 'producto', nombre: 'hidrogel', qty: 1, precioUnit: 10000, costoARSUnit: 2000 }] },
  { tipo: 'egreso', categoria: 'Retiro dueño', monto: 100000 },
];
const r = JSON.parse(JSON.stringify(ctx.vrbResumen(movs, C)));
ok(r.total === 690000 && r.ventas === 5, 'la plata total da lo mismo que los ingresos de la caja', r.total);
ok(r.rubros.repar.plata === 150000 && r.rubros.repar.cant === 2 && r.rubros.repar.grupos['Módulo / pantalla'].cant === 2, 'reparaciones: 2 módulos, $150.000');
ok(r.rubros.protec.cant === 4 && r.rubros.protec.cosas.hidrogel.cant === 4 && r.rubros.protec.gan === 32000, 'hidrogel: 4 unidades (aunque esté escrito distinto), ganancia $32.000');
ok(r.gan === 152000 && r.plataConCosto === 540000, 'la ganancia es solo la de lo que tiene costo, y se dice de cuánto');
ok(ctx.vrbDif(120, 100) === 20 && ctx.vrbDif(80, 100) === -20 && ctx.vrbDif(5, 0) === null, 'la diferencia con el período anterior');

console.log('\n3) Contra qué se compara');
const pe = (t, d, h) => { const x = ctx.vrbPeriodo(t, '2026-12-20', d, h); return `${x.desde}..${x.hasta} vs ${x.antDesde}..${x.antHasta}`; };
ok(pe('hoy') === '2026-12-20..2026-12-20 vs 2026-12-13..2026-12-13', 'hoy (domingo) contra el domingo pasado', pe('hoy'));
ok(pe('7d') === '2026-12-14..2026-12-20 vs 2026-12-07..2026-12-13', '7 días contra los 7 anteriores');
ok(pe('mes') === '2026-12-01..2026-12-20 vs 2026-11-01..2026-11-20', 'este mes (al 20) contra los mismos días del mes pasado', pe('mes'));
ok(pe('mesant') === '2026-11-01..2026-11-30 vs 2026-10-01..2026-10-30', 'el mes pasado entero contra el anterior', pe('mesant'));
ok(ctx.vrbPeriodo('mes', '2026-03-31').antHasta === '2026-02-28', 'un 31 de marzo contra el 28 de febrero (no un día que no existe)');
ok(pe('mano', '2026-12-10', '2026-12-01') === '2026-12-01..2026-12-10 vs 2026-11-21..2026-11-30', 'fechas a mano (dadas vuelta, se acomodan)', pe('mano', '2026-12-10', '2026-12-01'));

console.log('\n4) El resumen para WhatsApp');
const t = ctx.vrbTexto(ctx.vrbResumen(movs, C), ctx.vrbResumen([{ tipo: 'ingreso', categoria: 'Otro ingreso', monto: 600000 }], C), ctx.vrbPeriodo('mes', '2026-12-20'));
ok(/Qué se vendió — Este mes/.test(t) && /Total: \$690\.000 en 5 ventas/.test(t) && /\+15% contra/.test(t) && /🔧 Reparaciones: \$150\.000 \(22%\) · 2 arreglos/.test(t) && /Hidrogel: 4/.test(t), 'total, comparación y cada rubro con lo que más salió', t);

console.log('\n5) Enganches');
const cj = leer('caja.js');
ok(/label: 'Qué se vende'[\s\S]{0,300}vrbAbrir\(\)/.test(cj), 'en la caja: ☰ → Informes → 📊 Qué se vende');
ok(/<script src="ventas-rubros\.js"><\/script>/.test(leer('caja.html')), 'caja.html lo carga');
ok(/requireCajaOwnerPin\(\(\) => vrbAbrir\(true\)/.test(leer('ventas-rubros.js')), 'pide el PIN de dueño (muestra plata y ganancias)');

console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
process.exit(fails ? 1 : 0);
