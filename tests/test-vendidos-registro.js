// 📒 Equipos vendidos: qué se vendió y a quién.
// Alan (11/12): "no tengo una base de datos de los equipos que vendí: no hay
// algo que me diga qué equipo vendí, a quién se lo vendí".
const fs = require('fs'), vm = require('vm'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');
const ctx = { console, Math, Date, JSON, Number, String, Array, Object, Set, RegExp, localStorage: { getItem: () => null, setItem() {} } };
vm.createContext(ctx);
vm.runInContext(leer('vendidos-registro.js'), ctx, { filename: 'vendidos-registro.js' });
const run = c => vm.runInContext(c, ctx);
const AHORA = Date.parse('2026-12-11T12:00:00-03:00');
ctx.STOCK = [
  { id: 'a', vendido: true, marca: 'Samsung', modelo: 'A32', almacenamiento: '128GB', imei: '356789102345678', precio: 180000,
    fecha_venta: '2026-12-08T15:00:00.000Z', forma_pago: 'Efectivo', vendedor: 'Nacho', clienteNombre: 'Ana Gómez', clienteTel: '11 2345-6789', clienteDni: '30111222',
    ventaComprobante: { precio: 150000, garantiaMeses: 3, fecha_venta: '2026-12-08T15:00:00.000Z' } },
  { id: 'b', vendido: true, marca: 'Motorola', modelo: 'G32', imei: '351111222233334', precio: 120000, fecha_venta: '2026-06-01T15:00:00.000Z',
    forma_pago: 'Transferencia', garantiaHasta: '2026-09-01T15:00:00.000Z', clienteNombre: 'Pedro Ruiz', clienteTel: '1199998888' },
  { id: 'c', vendido: true, marca: 'iPhone', modelo: '11', precio: 300000, fecha_venta: '2026-11-20T15:00:00.000Z' },
  { id: 'd', vendido: false, marca: 'iPhone', modelo: '13', precio: 600000 },
];
const F = run(`vrFilas(STOCK, ${AHORA})`);

console.log('\n1) La lista');
ok(F.length === 3 && F.map(r => r.id).join() === 'a,c,b', 'solo los vendidos, el más nuevo arriba', F.map(r => r.id));
ok(F[0].equipo === 'Samsung A32 128GB' && F[0].imei === '356789102345678' && F[0].nombre === 'Ana Gómez' && F[0].tel === '11 2345-6789' && F[0].dni === '30111222', 'con el equipo, el IMEI y el comprador');
ok(F[0].precio === 150000, 'el precio COBRADO (el del comprobante), no el de lista', F[0].precio);
ok(F[0].enGarantia && /^2027-03-0/.test(F[0].garantiaHasta), 'garantía: 3 meses desde la venta, vigente', F[0].garantiaHasta);
ok(!F[2].enGarantia && F[2].garantiaHasta.startsWith('2026-09-01'), 'la de junio ya venció');
ok(F[1].sinComprador && !F[0].sinComprador, 'la que no tiene datos del comprador queda marcada');

console.log('\n2) Buscar y filtrar');
const f = o => { ctx.__f = o; return run('vrFiltrar(_F, __f)').map(r => r.id).join(); };
ctx._F = F; run('var _F = this._F');
ok(f({ q: '345678' }) === 'a', 'por parte del IMEI');
ok(f({ q: '11 2345 6789' }) === 'a' && f({ q: '1199998888' }) === 'b', 'por teléfono, con o sin espacios');
ok(f({ q: '30111222' }) === 'a', 'por DNI');
ok(f({ q: 'ana' }) === 'a' && f({ q: 'gomez' }) === 'a', 'por nombre, sin importar tildes');
ok(f({ q: 'iphone' }) === 'c' && f({ q: 'motorola g32' }) === 'b', 'por modelo');
ok(f({ mes: '2026-12' }) === 'a' && f({ tipo: 'garantia' }) === 'a' && f({ tipo: 'sindatos' }) === 'c', 'por mes, en garantía y sin datos del comprador');
ok(JSON.stringify(run('vrMeses(_F)')) === '["2026-12","2026-11","2026-06"]', 'los meses para elegir, el más nuevo primero');

console.log('\n3) Excel');
const csv = run('vrCsv(_F, true)');
ok(csv.startsWith('﻿') && /^.?Fecha;Equipo;Color;IMEI;IMEI 2;Comprador;Teléfono;DNI;Precio;Forma de pago;Vendió;Garantía hasta/.test(csv), 'columnas con ; (para el Excel en castellano)');
ok(/2026-12-08;Samsung A32 128GB;;356789102345678;;Ana Gómez;11 2345-6789;30111222;150000;Efectivo;Nacho;2027-03-0/.test(csv), 'una fila por venta', csv.split('\r\n')[1]);
ok(!/Precio/.test(run('vrCsv(_F, false)')), 'sin modo dueño, el Excel va sin precios');
// 🤝 Los que se llevaron el equipo en cuotas y todavía deben (Alan, 24/12)
const FD = run(`vrFilas([{ id: 'q', vendido: true, marca: 'Motorola', modelo: 'Edge 50', fecha_venta: '2026-12-24T15:00:00Z', forma_pago: 'Plan en cuotas', planId: 'p1', planDebe: 100000 },
  { id: 'r', vendido: true, marca: 'Moto', modelo: 'E13', fecha_venta: '2026-12-20T15:00:00Z', forma_pago: 'Plan en cuotas', planId: 'p2', planDebe: 0 }], ${AHORA})`);
ok(FD[0].debe === 100000 && FD[1].debe === 0, 'cada venta sabe cuánto le deben (0 si ya pagó todo)', FD.map(r => r.debe));
ok(run(`vrFiltrar(${JSON.stringify(FD)}, { tipo: 'deben' }).map(r => r.id).join()`) === 'q', 'filtro "🤝 Deben": solo los que todavía deben');
ok(/Debe$/m.test(run(`vrCsv(${JSON.stringify(FD)}, true)`).split('\r\n')[0]) && !/Debe/.test(run(`vrCsv(${JSON.stringify(FD)}, false)`)), 'el Excel del dueño trae la columna "Debe"');
ok(/🤝 \$\{plata \? 'debe ' \+ _vrPlata\(r\.debe\) : 'debe plata'\}/.test(leer('vendidos-registro.js')) && /data-t="deben"/.test(leer('vendidos-registro.js')), 'la etiqueta "🤝 debe $X" en cada venta y el botón "🤝 Deben"');

console.log('\n4) Enganchado');
ok(/src="vendidos-registro\.js"/.test(leer('index.html')) && /src="vendidos-registro\.js"/.test(leer('caja.html')), 'en la página principal y en la caja');
ok((leer('app.js').match(/label: 'Equipos vendidos'/g) || []).length === 2 && /label: 'Equipos vendidos'/.test(leer('caja.js')), 'en el menú de Inicio, en Stock → Datos y en Caja → Informes');
const src = leer('vendidos-registro.js');
ok(/if \(typeof cargarVendidos === 'function'\) return cargarVendidos\(forzar\)/.test(src) && /Date\.now\(\) - g\.t < VR_TTL/.test(src), 'cupo: usa los vendidos que ya trae el Stock (o su caché)');
ok(/reimprimirVentaA5\('\$\{id\}'\)/.test(src) && /vrWhatsApp\('\$\{id\}'\)/.test(src) && /openDetail\('\$\{id\}'\)/.test(src), 'desde cada venta: comprobante A5, WhatsApp y la ficha');

(async () => {
console.log('\n4) Lo vendido después de guardar la lista (Alan, 24/12: "vendí hoy y no figuran")');
const GUARDADA = { t: Date.parse('2026-12-24T12:00:00Z'), lista: [{ id: 'a', vendido: true, marca: 'Samsung', modelo: 'A32', fecha_venta: '2026-12-08T15:00:00.000Z' }] };
let PEDIDO = null, GUARDO = null;
ctx.localStorage = { getItem: k => k === 'stockVendidosCache' ? JSON.stringify(GUARDADA) : null, setItem: (k, v) => { GUARDO = JSON.parse(v); } };
ctx.db = { collection: () => ({ where: (c, o, v) => { PEDIDO = [c, o, v]; return { get: async () => ({ size: 2, docs: [
  { id: 'n1', data: () => ({ vendido: true, marca: 'Motorola', modelo: 'Edge 50', fecha_venta: '2026-12-24T15:30:00.000Z', fotos: ['x'] }) },
  { id: 'n2', data: () => ({ vendido: false, marca: 'Volvió', modelo: 'al stock', fecha_venta: '2026-12-24T14:00:00.000Z' }) },
] }) }; } }) };
const nueva = await run('vrAlDia(' + JSON.stringify(GUARDADA.lista) + ')');
ok(PEDIDO && PEDIDO[0] === 'fecha_venta' && PEDIDO[1] === '>=' && PEDIDO[2] === '2026-12-24T11:45:00.000Z', 'pide solo los vendidos desde que se guardó la lista (pocas lecturas)', PEDIDO);
ok(nueva.map(p => p.id).join() === 'a,n1' && !nueva[1].fotos, 'suma los nuevos (sin fotos) y no los que volvieron al stock', nueva.map(p => p.id));
ok(GUARDO && GUARDO.t === GUARDADA.t && GUARDO.lista.length === 2, 'y deja la lista guardada al día (sin cambiar cuándo vence)');
ok(/const crudo = await vrAlDia\(await vrCargar\(\)\);\s*_vrLista = vrFilas\(crudo\);/.test(src) && /if \(typeof vrAlDia === 'function'\) vrAlDia\(_stockVendidos\)/.test(leer('app.js')), 'al abrir el registro y la lista de vendidos del Stock');

console.log('\n5) Lo vendido por el carrito (28/12: se guardaba en `fechaVenta` y no aparecía)');
const viejas = [{ id: 'v1', vendido: true, marca: 'Moto', modelo: 'G32', fechaVenta: '2026-12-24T18:00:00.000Z', precio: 280000 },
  { id: 'v2', vendido: true, fecha_venta: '2026-12-20T18:00:00.000Z' }, { id: 'v3', vendido: false, fechaVenta: '2026-12-01T18:00:00.000Z' }];
ctx.VIEJAS = viejas;
ok(run('vrFilas(VIEJAS)')[0].id === 'v1' && run('vrFilas(VIEJAS)')[0].mes === '2026-12', 'ya figura en la lista, con su mes');
const ups = [];
ctx.db = { batch: () => ({ update: (r, d) => ups.push([r, d]), commit: async () => {} }), collection: () => ({ doc: id => id }) };
ctx.tpEsDueno = () => false;
ok(await run('vrRepararFechas(VIEJAS)') === 0 && !ups.length, 'desde la cuenta de un empleado no toca nada');
ctx.tpEsDueno = () => true;
ok(await run('vrRepararFechas(VIEJAS)') === 1 && ups.length === 1 && ups[0][0] === 'v1' && JSON.stringify(ups[0][1]) === '{"fecha_venta":"2026-12-24T18:00:00.000Z"}', 'copia la fecha al lugar correcto, sin tocar otra cosa ni a los no vendidos', ups);
ok(await run('vrRepararFechas(VIEJAS)') === 0, 'y una sola vez');
const cja = leer('caja.js');
ok(!/^\s*fechaVenta:/m.test(cja) && !/vendido: true, fechaVenta/.test(leer('api/_tienda.js')), 'el carrito y la tienda online ya guardan `fecha_venta`, como todas');

console.log('\n6) Lo cobrado, no el precio de lista (28/12)');
const cu = {}; vm.createContext(cu);
const ut = leer('utils.js'); vm.runInContext(ut.slice(ut.indexOf('function precioCobrado')), cu);
ok(cu.precioCobrado({ precio: 300000, ventaComprobante: { precio: 270000 } }) === 270000 && cu.precioCobrado({ precio: 300000 }) === 300000 && cu.precioCobrado(null) === 0, 'con descuento vale lo que se cobró; si no se anotó, el de lista');
ctx.precioCobrado = cu.precioCobrado;
vm.runInContext(leer('ventas-meses.js'), ctx, { filename: 'ventas-meses.js' });
const mesHoy = new Date(Date.now() - 3 * 3600e3).toISOString();
ctx.VM = [{ marca: 'A', modelo: 'B', fecha_venta: mesHoy, precio: 300000, costo: 200000, ventaComprobante: { precio: 270000 } }];
const vmes = run('vmAgrupar(VM, 2)').slice(-1)[0];
ok(vmes.recaudado === 270000 && vmes.ganancia === 70000, 'la ganancia sale de lo cobrado: $70.000 y no $100.000', vmes);
const fin = leer('finanzas-report.js');
ok((fin.match(/precioCobrado\(p\)/g) || []).length >= 4 && !/p\.precio\|\|0/.test(fin), 'el informe financiero usa lo cobrado en el total, la ganancia y la lista');

console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
process.exit(fails ? 1 : 0);
})();
