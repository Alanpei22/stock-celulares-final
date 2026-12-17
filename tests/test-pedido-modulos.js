// 📊 Pedido de módulos según las reparaciones (pedido-modulos.js).
// Alan (17/12): "tengo que hacer un pedido mayorista de pantallas, módulos.
// ¿Podés hacer un recuento con el historial de reparaciones para ver qué
// módulos salieron más y hacer una lista de pedido?"
const fs = require('fs'), vm = require('vm'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');

const ctx = { console, Math, Number, String, Array, Object, JSON, Date, RegExp };
vm.createContext(ctx);
// marcaCanon de la app (utils.js): "galaxy" = Samsung, "apple" = iPhone
const u = leer('utils.js');
vm.runInContext(u.slice(0, u.indexOf('// Escapa los 5 caracteres')), ctx);
vm.runInContext(leer('modulos_catalog.js'), ctx);
vm.runInContext(leer('pedido-modulos.js'), ctx);
const run = c => vm.runInContext(c, ctx);

const hace = d => new Date(Date.parse('2026-12-17T12:00:00Z') - d * 864e5).toISOString();
ctx.AHORA = Date.parse('2026-12-17T12:00:00Z');
ctx.REPS = [
  { marca: 'Samsung', modelo: 'A12', arreglos: [{ texto: 'Módulo / Pantalla' }], estado: 'entregado', fechaIngreso: hace(3) },
  { marca: 'samsung', modelo: 'Galaxy A12', arreglos: [{ texto: 'Módulo + Templado' }], estado: 'listo', fechaIngreso: hace(10) },
  { marca: 'Samsung', modelo: 'a12', arreglo: 'Cambio de pantalla', estado: 'entregado', fechaIngreso: hace(40) },   // de las viejas: solo texto
  { marca: 'Samsung', modelo: 'A12', arreglos: [{ texto: 'Batería' }], estado: 'entregado', fechaIngreso: hace(5) },   // no es módulo
  { marca: 'Samsung', modelo: 'A12', arreglos: [{ texto: 'Módulo / Pantalla' }], estado: 'no va', fechaIngreso: hace(6) },   // no se hizo
  { marca: 'Motorola', modelo: 'G32', arreglos: [{ texto: 'Módulo / Pantalla' }], estado: 'reparando', fechaIngreso: hace(2) },
  { marca: 'Apple', modelo: 'iPhone 11', arreglos: [{ texto: 'Módulo / Pantalla' }, { texto: 'Batería' }], estado: 'entregado', fechaIngreso: hace(20) },
  { marca: 'Samsung', modelo: 'A04', arreglos: [{ texto: 'Módulo / Pantalla' }], estado: 'entregado', fechaIngreso: hace(100) },   // fuera de 60 días
];
ctx.REPU = [
  { tipo: 'Pantalla', marca: 'Samsung', modelo: 'A12', nombre: 'Pantalla Samsung A12', cantidad: 1 },
  { tipo: 'Batería', marca: 'Samsung', modelo: 'A12', nombre: 'Batería Samsung A12', cantidad: 9 },    // no es módulo
  { tipo: 'Pantalla', marca: 'Motorola', modelo: 'G32', nombre: 'Pantalla Motorola G32', cantidad: 3 },
];

console.log('\n1) El recuento');
const f60 = run('pmFilas(REPS, REPU, MODULOS_CATALOG, 60, AHORA)');
const a12 = f60.find(f => f.marca === 'Samsung' && /a12/i.test(f.modelo));
ok(a12 && a12.cant === 3, 'Samsung A12: 3 (junta "A12", "Galaxy A12" y "a12", y las viejas con solo texto)', a12);
ok(!f60.some(f => /A04/i.test(f.modelo)), 'lo de hace más de 60 días no cuenta');
ok(run(`pmFilas(REPS, REPU, MODULOS_CATALOG, 180, AHORA)`).some(f => /A04/i.test(f.modelo)), 'con 180 días sí');
ok(f60[0] === a12, 'el que más salió, primero');
ok(f60.find(f => f.marca === 'iPhone') && f60.find(f => f.marca === 'iPhone').cant === 1, 'una reparación con módulo y batería cuenta como un módulo');
ok(run(`pmEsModulo({ arreglos: [{ texto: 'Batería' }] })`) === false && run(`pmEsModulo({ arreglo: 'Cambio de display' })`) === true, 'solo cuentan las de módulo / pantalla / display');

console.log('\n2) Lo que hay y lo que hay que pedir');
ok(a12.stock === 1 && a12.pedir === 2, 'A12: salieron 3, hay 1 pantalla en Repuestos (la batería no cuenta) → pedir 2', a12);
const g32 = f60.find(f => f.marca === 'Motorola');
ok(g32.stock === 3 && g32.pedir === 0, 'G32: salió 1, hay 3 → no hace falta pedir', g32);

console.log('\n3) La lista del proveedor (modulos_catalog.js)');
const pA04 = run(`pmProveedor(MODULOS_CATALOG, 'Samsung', 'A04')`);
ok(pA04 && pA04.precio === 11000, 'Samsung A04: el más barato con stock ($11.000, no el Premium)', pA04);
const pJ6 = run(`pmProveedor(MODULOS_CATALOG, 'Samsung', 'J6 Plus')`);
ok(pJ6 && pJ6.precio > 0 && /J6 Plus/.test(pJ6.nombre), '"J4 Plus / J6 Plus / J4 Core" sirve para el J6 Plus', pJ6);
ok(run(`pmProveedor(MODULOS_CATALOG, 'Samsung', 'Z Fold 9')`) === null, 'si el modelo no está, no inventa precio');

console.log('\n4) El texto para el mayorista');
const t = run(`pmTexto(pmFilas(REPS, REPU, MODULOS_CATALOG, 60, AHORA), 60)`);
ok(/Pedido de módulos/.test(t) && /\*▸ Samsung\*\n  • A12 × 2/.test(t) && /▸ iPhone\*\n  • iPhone 11 × 1/.test(t), 'agrupado por marca, con la cantidad a pedir', t);
ok(!/G32/.test(t), 'lo que no hace falta pedir no va');
ok(run(`pmNombreItem({ marca: 'Samsung', modelo: 'A12' })`) === 'Módulo Samsung A12', 'en el pedido se llama "Módulo Samsung A12"');
ok(run(`pmNombre({ marca: 'iPhone', modelo: 'iPhone 11' })`) === 'iPhone 11', 'sin repetir la marca ("iPhone 11", no "iPhone iPhone 11")');

console.log('\n5) En la app');
const idx = leer('index.html'), src = leer('pedido-modulos.js');
ok(/onclick="pmAbrir\(\)">📊 Sugerir módulos según reparaciones/.test(idx) && /src="pedido-modulos\.js"/.test(idx), 'botón en 📋 Pedido de mercadería');
ok(idx.indexOf('src="modulos_catalog.js"') < idx.indexOf('src="pedido-modulos.js"'), 'se carga después de la lista del proveedor');
ok(/loadAllRepairsHistory/.test(src), 'usa todo el historial (guardado 6 horas en el aparato: no gasta lecturas cada vez)');
ok(/categoria: 'Módulo'/.test(src) && /batch\.update\(db\.collection\('pedidos'\)\.doc\(ya\.id\), \{ cantidad: f\.pedir/.test(src), 'al agregar: categoría Módulo, y si ya estaba pendiente le cambia la cantidad (no duplica)');
ok(/class="pm-nom">\$\{_pmEsc\(pmNombre\(f\)\)\}/.test(src), 'en la pantalla, marca y modelo pasan por esc()');

console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
process.exit(fails ? 1 : 0);
