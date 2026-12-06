// 📅 Informe anual (informe-anual.js). Alan (06/12): "¿podés pasarme un
// informe anual del negocio, basándose en las estadísticas que hay en la
// app?". Sale de la caja del año: mes por mes, rubros, formas de pago,
// gastos, lo más vendido, vendedores, días y horas, y conclusiones.
const fs = require('fs'), vm = require('vm'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');

const LS = {};
const ctx = { console, Math, Number, String, Array, Object, JSON, Date, Set,
  localStorage: { getItem: k => (k in LS ? LS[k] : null), setItem: (k, v) => { LS[k] = String(v); } },
  location: { origin: 'https://app.techpoint' } };
vm.createContext(ctx);
vm.runInContext(leer('informe-anual.js'), ctx, { filename: 'informe-anual.js' });
const run = c => vm.runInContext(c, ctx);

// Hora argentina 11:00 = 14:00 UTC
const M = (fecha, monto, extra) => Object.assign({ tipo: 'ingreso', fecha, monto, createdAt: fecha + 'T14:00:00Z' }, extra);
const MOVS = [
  M('2025-03-03', 500000, { stockId: 's1', descripcion: 'Venta: Samsung A06 · IMEI 35…', gananciaARS: 80000, vendidoPor: 'Nacho' }),     // lunes
  M('2025-03-03', 30000, { items: [{ source: 'producto', nombre: 'Funda', qty: 2, precioUnit: 15000 }], gananciaARS: 18000, metodoPago: 'MercadoPago' }),
  M('2025-03-08', 90000, { repairId: 'r1', categoria: 'Reparación', gananciaARS: 50000, createdAt: '2025-03-08T20:30:00Z' }),          // sábado, 17 hs
  M('2025-07-14', 200000, { pagos: [{ metodo: 'Efectivo', monto: 150000 }, { metodo: 'Débito', monto: 50000 }], stockId: 's2', descripcion: 'Venta: Motorola G15', sinCosto: true }),
  M('2025-07-15', 20000, { repairId: 'r2', esSena: true }),                                                                         // seña: no es "sin costo"
  { tipo: 'egreso', fecha: '2025-03-10', monto: 40000, categoria: 'Repuestos' },
  { tipo: 'egreso', fecha: '2025-07-10', monto: 100000, categoria: 'Retiro dueño' },                                               // no es gasto
  M('2024-12-31', 999999, {}),                                                                                                     // otro año
];
const r = JSON.parse(JSON.stringify(run(`informeAnualCalcular(${JSON.stringify(MOVS)}, 2025)`)));

console.log('\n1) Los números del año');
ok(r.n === 5 && r.ingresos === 840000 && r.gastos === 40000 && r.retiros === 100000, 'vendido, gastos (sin los retiros del dueño) y retiros aparte; el otro año no entra', r);
ok(r.ganancia === 148000 && r.sinCosto === 1, 'ganancia registrada; la venta sin costo se cuenta (la seña no)', [r.ganancia, r.sinCosto]);
ok(r.meses[2].ing === 620000 && r.meses[2].n === 3 && r.meses[2].gas === 40000 && r.meses[6].ing === 220000 && r.meses[6].ret === 100000, 'mes por mes', r.meses);
ok(r.desde === '2025-03-03' && r.hasta === '2025-07-15', 'desde y hasta');

console.log('\n2) Rubros, formas de pago, productos, vendedores');
ok(r.rubros.equipos.total === 700000 && r.rubros.repar.total === 110000 && r.rubros.acces.total === 30000, 'por rubro', r.rubros);
ok(r.metodos.Efectivo === 150000 + 90000 + 20000 + 500000 && r.metodos.MercadoPago === 30000 && r.metodos['Débito'] === 50000, 'formas de pago (con varios pagos, cada uno a lo suyo)', r.metodos);
ok(r.productos[0].nombre === 'Samsung A06' && r.productos.some(p => p.nombre === 'Funda' && p.n === 2 && p.total === 30000) && !r.productos.some(p => /Reparaci/.test(p.nombre)), 'lo más vendido: equipos (nombre limpio) y productos con su cantidad; las reparaciones no', r.productos);
ok(r.vendedores.length === 1 && r.vendedores[0].nombre === 'Nacho' && r.vendedores[0].total === 500000, 'vendedores (los que tienen nombre anotado)', r.vendedores);
ok(r.catGastos.Repuestos === 40000 && !r.catGastos['Retiro dueño'], 'gastos por categoría, sin los retiros');

console.log('\n3) Días y horas');
ok(r.dias[1].total === 730000 && r.dias[1].fechas === 2 && r.dias[6].total === 90000 && r.dias[2].total === 20000, 'por día de la semana (dos lunes, un martes, un sábado)', r.dias);
ok(r.horas[11].n === 4 && r.horas[17].n === 1, 'por hora, en hora argentina', r.horas.map((h, i) => h.n ? i + ':' + h.n : '').filter(Boolean));

console.log('\n4) Conclusiones y la página');
const c = run(`informeAnualConclusiones(${JSON.stringify(r)}, { anio: 2024, ingresos: 420000 })`);
ok(c.some(x => /mejor mes fue <b>Marzo<\/b>/.test(x)) && c.some(x => /Equipos<\/b>, el 83%/.test(x)) && c.some(x => /Contra 2024: \+100%/.test(x)) && c.some(x => /de <b>11 a 12 hs<\/b>/.test(x)),
   'mejor mes, rubro principal, contra el año anterior y la hora pico', c);
ok(run(`informeAnualConclusiones(informeAnualCalcular([], 2025))`)[0].includes('no hay ventas'), 'sin datos lo dice');
const h = run(`informeAnualHtml(${JSON.stringify(r)})`);
ok(/Informe anual 2025/.test(h) && /src="https:\/\/app\.techpoint\/marca\/logo-techpoint\.png"/.test(h) && /window\.print\(\)/.test(h), 'la página: con el logo y el botón de imprimir/guardar PDF');
ok(/Mes por mes/.test(h) && /Marzo/.test(h) && /\$620\.000/.test(h) && /Por rubro/.test(h) && /Lo más vendido/.test(h) && /Vendedores/.test(h) && /Días de la semana/.test(h) && /Horarios/.test(h) && /sin ajustar por inflación/.test(h),
   'todas las partes, con la aclaración de la inflación');

console.log('\n5) Enganchado y cuidando el cupo');
const ia = leer('informe-anual.js');
ok(/label: 'Informe anual'[\s\S]{0,200}hide: !isOwner/.test(leer('caja.js')) && /<script src="informe-anual\.js"><\/script>/.test(leer('caja.html')), 'Caja → Informes → "📅 Informe anual" (solo el dueño)');
ok(/localStorage\.setItem\(IA_LS\(anio\)/.test(ia) && !/collection\('config'\)/.test(ia), 'el resumen queda en esta compu, no en Firestore (config lo leen los empleados)');
ok(/const w = window\.open\('', '_blank'\);[\s\S]{0,1500}await db\.collection/.test(ia), 'la ventana se abre en el toque, antes de leer (si no, Chrome la bloquea)');

console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
process.exit(fails ? 1 : 0);
