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
ok(P({ tipo: 'ingreso', categoria: 'Hidrogel / Accesorio', descripcion: 'Hidrogel mate', monto: 8000 }).join() === 'protec|Hidrogel|Hidrogel mate|1|8000|null', 'cargado a mano en "Hidrogel / Accesorio"');
ok(P({ tipo: 'ingreso', categoria: 'Venta producto', monto: 9000, items: [{ source: 'repuesto', id: 'rp', nombre: 'Pin de carga tipo C', qty: 3, precioUnit: 3000 }] }).join()
  === 'repuestos|Repuestos|Pin de carga tipo C|3|9000|null', 'repuestos vendidos sueltos');
ok(P({ tipo: 'ingreso', categoria: 'Otro ingreso', descripcion: 'Alquiler de vidriera', monto: 20000 }).join() === 'otros|Otro ingreso|Alquiler de vidriera|1|20000|null', 'lo demás, a Otros');
ok(P({ tipo: 'egreso', categoria: 'Compra repuesto', monto: 5000 }).length === 0, 'los gastos no son ventas');
ok(P({ tipo: 'ingreso', categoria: 'Reparación', repairId: 'zz', monto: 30000 }).join().includes('Sin detalle'), 'una reparación que no se encuentra: "Sin detalle"');
ok(ctx.vrbTrabajo('cambio de pin de carga') === 'Pin / placa de carga' && ctx.vrbTrabajo('Tapa trasera') === 'Tapa / vidrio trasero' && ctx.vrbTrabajo('limpieza por mojado') === 'Mojado / limpieza', 'los tipos de arreglo');

console.log('\n1b) 🔎 Lo cargado a mano: el rubro sale del texto (Alan, 20/12: "¿no podés detectar los rubros?")');
const D = t => { const r = ctx.vrbDetectar(t); return r ? r.rubro + '|' + r.grupo : 'nada'; };
ok(D('Funda iPhone 13') === 'acces|Fundas', '"Funda iPhone 13" es una funda, no un equipo');
ok(D('cargador 20w tipo c') === 'acces|Cargadores' && D('cable usb') === 'acces|Cables' && D('auriculares bluetooth') === 'acces|Auriculares y audio', 'cargador, cable, auriculares');
ok(D('colocación de hidrogel') === 'protec|Hidrogel' && D('vidrio templado A54') === 'protec|Vidrios y protectores', 'hidrogel y vidrios (aunque diga "colocación")');
ok(D('cambio de vidrio trasero') === 'repar|Tapa / vidrio trasero' && D('Cambio de módulo A12') === 'repar|Módulo / pantalla' && D('reparación pin de carga') === 'repar|Pin / placa de carga', 'los arreglos, con su tipo ("cambio de vidrio trasero" es un arreglo)');
ok(D('Samsung A15 128gb') === 'equipos|Samsung' && D('iPhone 11 usado') === 'equipos|iPhone' && D('celular moto g54') === 'equipos|Motorola', 'los equipos, por marca');
ok(D('Alquiler de vidriera') === 'nada' && D('') === 'nada', 'lo que no se reconoce queda donde estaba');
ok(P({ tipo: 'ingreso', categoria: 'Otro ingreso', descripcion: 'funda antigolpe', monto: 12000 }).join() === 'acces|Fundas|funda antigolpe|1|12000|null', 'un "Otro ingreso" que dice funda: a Accesorios → Fundas');
ok(P({ tipo: 'ingreso', categoria: 'Venta producto', descripcion: 'Cambio de batería J7', monto: 35000 }).join() === 'repar|Batería|Batería|1|35000|null', 'un arreglo cobrado como "Venta producto": a Reparaciones → Batería');
ok(P({ tipo: 'ingreso', categoria: 'Reparación', descripcion: 'Reparación módulo A10', monto: 60000 }).join() === 'repar|Módulo / pantalla|Módulo / pantalla|1|60000|null', 'una reparación sin la ficha: el arreglo sale del texto del cobro');
ok(P({ tipo: 'ingreso', categoria: 'Seña', descripcion: 'seña cambio de módulo', monto: 10000 }).join() === 'repar|Módulo / pantalla|Módulo / pantalla|0|10000|null', 'una seña a mano que dice "cambio de módulo": seña de reparación (no de equipo)');
ok(P({ tipo: 'ingreso', categoria: 'Venta producto', monto: 9000, items: [{ source: 'libre', nombre: 'Cable tipo C 2m', qty: 1, precioUnit: 9000 }] }).join() === 'acces|Cables|Cable tipo C 2m|1|9000|null', 'un artículo suelto (sin categoría): la categoría sale del nombre');
const rr = ctx.vrbResumen([{ tipo: 'ingreso', categoria: 'Otro ingreso', descripcion: 'funda', monto: 1 }, { tipo: 'ingreso', categoria: 'Reparación', repairId: 'r1', monto: 1 }], C);
ok(rr.porTexto === 1, 'y cuenta cuántos se ubicaron por el texto (se avisa arriba)');
ok(/_vrbTraerReparaciones\(act\.concat\(ant\), ctx\)/.test(leer('ventas-rubros.js')), 'las reparaciones de hace más de 3 meses se traen para saber qué arreglo fue');

console.log('\n1c) Con la lista real (21/12)');
ok(ctx.vrbSinRepetir('iPhone iPhone 16 Pro Max') === 'iPhone 16 Pro Max' && ctx.vrbSinRepetir('Apple iPhone 13') === 'Apple iPhone 13', '"iPhone iPhone 16 Pro Max" → "iPhone 16 Pro Max"');
ok(P({ tipo: 'ingreso', categoria: 'Venta', stockId: 's1', descripcion: 'Venta: iPhone iPhone 13 128GB', monto: 580000 }).join().includes('|iPhone 13 128GB|'), 'el nombre del equipo vendido, sin la marca repetida');
ok(P({ tipo: 'ingreso', categoria: 'Venta producto', monto: 370000, items: [{ source: 'libre', nombre: 'Z flip 5 seba', qty: 1, precioUnit: 370000 }] }).join() === 'equipos|Samsung|Z flip 5 seba|1|370000|null', '"Z flip 5" vendido como artículo suelto: es un celular (Equipos)');
ok(P({ tipo: 'ingreso', categoria: 'Venta producto', monto: 9000, items: [{ source: 'libre', nombre: 'Funda iPhone 13', qty: 1, precioUnit: 9000 }] })[0].startsWith('acces|Fundas'), 'una funda de iPhone sigue siendo una funda');
ok(P({ tipo: 'ingreso', categoria: 'Venta producto', monto: 340000, items: [{ source: 'libre', nombre: 'PARLANTE PULSO GRANDE', qty: 1, precioUnit: 340000 }] })[0].startsWith('acces|Auriculares y audio'), 'un parlante caro sigue siendo audio');
ok(P({ tipo: 'ingreso', categoria: 'Otro ingreso', descripcion: 'repuesto', monto: 19000 }).join() === 'repuestos|Repuestos|repuesto|1|19000|null', '"repuesto" escrito a mano: a Repuestos (no a Otros)');
ok(/c\.cant \? ': ' \+ c\.cant : ''/.test(leer('ventas-rubros.js')), 'las señas no dicen "0" unidades');

console.log('\n1d) Las unidades de equipos, cruzadas con el registro de vendidos (Alan, 23/12)');
{
  const movs = [
    // Vendido desde la caja, atado al equipo
    { id: 'c1', tipo: 'ingreso', categoria: 'Venta equipo', itemSource: 'equipo', itemId: 'e1', itemNombre: 'Samsung A54', monto: 500000 },
    // Lo pagó en dos cobros atados al mismo equipo: UN equipo
    { id: 'c2', tipo: 'ingreso', categoria: 'Venta', stockId: 'e2', descripcion: 'Venta: iPhone 13', monto: 400000 },
    { id: 'c3', tipo: 'ingreso', categoria: 'Venta', stockId: 'e2', descripcion: 'Venta: iPhone 13', monto: 500000 },
    // Cobrado a mano, sin equipo del stock
    { id: 'c4', tipo: 'ingreso', categoria: 'Venta equipo', descripcion: 'Venta: Moto G54', monto: 300000 },
    // Cobrado a mano y después atado con "💰 Marcar vendido" del cruce
    { id: 'c5', tipo: 'ingreso', categoria: 'Venta equipo', descripcion: 'Venta: Redmi 13', monto: 250000 },
    // Una seña (no es unidad)
    { id: 'c6', tipo: 'ingreso', categoria: 'Seña', stockId: 'e9', esSena: true, monto: 50000 },
  ];
  const vendidos = [
    { id: 'e1', vendido: true, marca: 'Samsung', modelo: 'A54', fecha_venta: '2026-12-10T15:00:00Z' },
    { id: 'e2', vendido: true, marca: 'iPhone', modelo: 'iPhone 13', fecha_venta: '2026-12-11T15:00:00Z' },
    // Reservado con seña en noviembre, retirado este mes sin pagar más: sin cobro en diciembre
    { id: 'e3', vendido: true, marca: 'Samsung', modelo: 'A15', precio: 280000, fecha_venta: '2026-12-12T15:00:00Z' },
    // Plan canje que cubrió todo (sin ingreso en la caja)
    { id: 'e4', vendido: true, marca: 'Motorola', modelo: 'G84', precio: 420000, fecha_venta: '2026-12-13T15:00:00Z' },
    { id: 'e5', vendido: true, marca: 'Xiaomi', modelo: 'Redmi 13', fecha_venta: '2026-12-14T15:00:00Z', ventaCruceMov: 'c5' },
  ];
  const sinReg = JSON.parse(JSON.stringify(ctx.vrbResumen(movs, C))).rubros.equipos;
  ok(sinReg.cant === 4, 'sin el registro: solo lo cobrado en la caja (y el que pagó en dos veces, una vez)', sinReg.cant);
  const eq = JSON.parse(JSON.stringify(ctx.vrbResumen(movs, C, vendidos))).rubros.equipos;
  ok(eq.cant === 6, 'con el registro: 6 equipos (los 5 del registro + el Moto cobrado a mano)', eq);
  ok(eq.registro === 5 && eq.aMano === 1, 'de dónde sale: 5 del registro + 1 cobrado a mano', { registro: eq.registro, aMano: eq.aMano });
  ok(eq.sinCaja.map(v => v.nombre).join() === 'Samsung A15,Motorola G84', 'los que no tuvieron cobro en la caja en estas fechas (seña de antes, canje)', eq.sinCaja);
  ok(eq.plata === 2000000, 'la plata sigue siendo la de la caja (la seña incluida)', eq.plata);
  ok(eq.cosas['iphone 13'].cant === 1 && eq.cosas['iphone 13'].plata === 900000, 'el iPhone pagado en dos cobros: 1 equipo, $900.000');
  ok(eq.grupos['Motorola'].cant === 2, 'por marca también cuenta los del registro');
  const vd = JSON.parse(JSON.stringify(ctx.vrbVendidosDe([
    { id: 'a', vendido: true, fecha_venta: '2026-12-01T02:30:00Z' },   // 30/11 23:30 en Argentina
    { id: 'b', vendido: true, fecha_venta: '2026-12-01T03:30:00Z' },
    { id: 'c', vendido: false, fecha_venta: '2026-12-05T15:00:00Z' },  // volvió al stock
  ], '2026-12-01', '2026-12-31'))).map(v => v.id).join();
  ok(vd === 'b', 'el día de venta en hora de Argentina, y los que volvieron al stock no cuentan', vd);
  ok(/_vrbVendidos\(/.test(leer('ventas-rubros.js')) && /where\('fecha_venta', '>=', desde \+ 'T03:00:00\.000Z'\)/.test(leer('ventas-rubros.js')), 'trae solo los vendidos desde el período (no todo el stock)');
}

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
