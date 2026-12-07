// 💲 Cargar costos de accesorios rápido, y que la ganancia sea la de verdad.
// Alan (07/12): "ayudame a cargar el costo de las reparaciones y accesorios de
// una manera práctica y ágil". Antes un accesorio vendido sin costo contaba su
// precio ENTERO como ganancia. Ahora:
//  · la venta nueva no lo cuenta y queda marcada (item.sinCosto);
//  · la lista de costos abre con los que faltan, completa con un % del precio
//    y al guardar ofrece corregir las ventas ya hechas.
const fs = require('fs'), vm = require('vm'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');
const desde = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i + a.length); if (i < 0 || j < 0) throw new Error('no está: ' + a); return s.slice(i, j); };

const inv = leer('inventario.js');
const ctx = { console, Math, Number, String, Array, Object, JSON };
vm.createContext(ctx);
vm.runInContext(desde(inv, 'function invCostoEstimado(', '// 🧮 Llena SOLO'), ctx);
vm.runInContext(desde(inv, 'function invPatchVentaCosto(', 'async function invCorregirVentas('), ctx);
vm.runInContext(desde(leer('utils.js'), 'function repGananciaPatch(', '// ¿Este movimiento es el cobro'), ctx);
const run = c => vm.runInContext(c, ctx);
const patch = (m, costos) => JSON.parse(JSON.stringify(run(`invPatchVentaCosto(${JSON.stringify(m)}, ${JSON.stringify(costos)})`)));

console.log('\n1) Corregir la ganancia de las ventas ya hechas');
// Venta VIEJA: la funda sin costo contó $15.000 enteros como ganancia
let r = patch({ tipo: 'ingreso', monto: 15000, gananciaARS: 15000, costoARSTotal: 0, costoARSUnit: 0,
  items: [{ id: 'funda', source: 'producto', nombre: 'Funda', qty: 1, precioUnit: 15000, costoARSUnit: 0 }] }, { funda: 6000 });
ok(r.arreglados === 1 && r.patch.gananciaARS === 9000 && r.patch.costoARSTotal === 6000 && r.patch.items[0].costoARSUnit === 6000 && r.patch.costoARSUnit === 6000,
   'venta de antes: a los $15.000 de "ganancia" se le resta el costo → $9.000', r);
// Venta NUEVA (marcada): su precio no estaba en la ganancia; el cargador sí tenía costo
r = patch({ tipo: 'ingreso', monto: 35000, gananciaARS: 10000, costoARSTotal: 10000, itemsSinCosto: 1, sinCosto: true, sinCostoPorItems: true,
  items: [{ id: 'cargador', source: 'producto', qty: 1, precioUnit: 20000, costoARSUnit: 10000 },
          { id: 'vidrio', source: 'producto', qty: 3, precioUnit: 5000, costoARSUnit: 0, sinCosto: true }] }, { vidrio: 1500 });
ok(r.patch.gananciaARS === 10000 + (5000 - 1500) * 3 && r.patch.costoARSTotal === 14500 && !r.patch.items[1].sinCosto && r.patch.items[0].costoARSUnit === 10000,
   'venta nueva: se suma lo que ganó con los vidrios (3 × $3.500); el cargador queda igual', r.patch);
ok(r.patch.itemsSinCosto === 0 && r.patch.sinCosto === false, 'y deja de figurar "sin costo"');
r = patch({ tipo: 'ingreso', repairId: 'r1', gananciaARS: 0, itemsSinCosto: 1, sinCosto: true, sinCostoPorItems: true,
  items: [{ id: 'vidrio', source: 'producto', qty: 1, precioUnit: 5000, sinCosto: true }] }, { vidrio: 1500 });
ok(r.patch.itemsSinCosto === 0 && !('sinCosto' in r.patch), 'si en el cobro hay una reparación, la marca la maneja la reparación (no se toca)');
ok(run(`invPatchVentaCosto({ tipo: 'ingreso', items: [{ id: 'funda', source: 'producto', costoARSUnit: 4000 }] }, { funda: 6000 })`) === null, 'una venta que ya tenía costo no se toca');
ok(run(`invPatchVentaCosto({ tipo: 'egreso', items: [{ id: 'funda', source: 'producto' }] }, { funda: 6000 })`) === null
   && run(`invPatchVentaCosto({ tipo: 'ingreso', items: [{ id: 'funda', source: 'repuesto' }] }, { funda: 6000 })`) === null, 'gastos y repuestos no');
r = patch({ tipo: 'ingreso', gananciaARS: 0, items: [{ id: 'funda', source: 'producto', qty: 1, precioUnit: 0, regalo: true, sinCosto: true }] }, { funda: 6000 });
ok(r.patch.gananciaARS === -6000, 'un regalo: el costo se resta (se regaló algo que costó plata)');

console.log('\n2) Completar con un % del precio');
ok(run('invCostoEstimado(15000, 40, false, 0)') === 6000 && run('invCostoEstimado(12345, 50, false, 0)') === 6170, 'en pesos, redondeado a $10');
ok(run('invCostoEstimado(15000, 40, true, 1500)') === 4 && run('invCostoEstimado(15000, 40, true, 0)') === 0, 'en u$ al dólar de hoy (sin dólar no inventa)');
ok(run('invCostoEstimado(0, 40, false, 0)') === 0, 'sin precio de venta no hay estimado');
const lista = desde(inv, 'function abrirCostosInv(', '// "Solo sin costo" mira');
ok(/id="invc-solo"/.test(lista) && /data-falta="\$\{invSinCosto\(p\) \? '1' : '0'\}"/.test(lista) && /const solo = opts\.soloFaltan !== false && faltan > 0/.test(lista),
   'la lista abre con los que NO tienen costo (si hay)');
ok(/_invCostosCompletarPct\(\)/.test(lista) && /parseFloat\(el\.value\) > 0\) return;/.test(inv), 'el % llena solo los vacíos (lo que ya tiene costo no se pisa)');
ok(/v\[v\.indexOf\(el\) \+ 1\]/.test(lista) && /e\.target\.select\(\)/.test(lista), 'Enter pasa al siguiente que se ve, y escribir reemplaza');
ok(/_invOfrecerCorregir\(costos\)/.test(inv) && /Últimos 30 días/.test(inv) && /where\('fecha', '>=', desde\)/.test(inv), 'al guardar ofrece corregir las ventas de los últimos 30 o 90 días');

console.log('\n3) Ventas nuevas: un artículo sin costo no es ganancia');
const caja = leer('caja.js');
ok(/const sinCostoIt = \(it\.source === 'producto' \|\| esEquipo\) && !!it\.id && !\(costoARSUnit > 0\);/.test(caja) && /\.\.\.\(sinCostoIt \? \{ sinCosto: true \} : \{\}\)/.test(caja),
   'cada artículo del stock sin costo queda marcado');
ok(/data\.gananciaARS   = \(Number\(monto\) \|\| 0\) - repAmt - costoTotal - ventaSinCosto;/.test(caja)
   && /if \(nSinCosto\) \{ data\.itemsSinCosto = nSinCosto; if \(!data\.sinCosto\) \{ data\.sinCosto = true; data\.sinCostoPorItems = true; \} \}/.test(caja),
   'su precio no suma a la ganancia y la venta queda "sin costo"');
const pr = JSON.parse(JSON.stringify(run(`repGananciaPatch({ tipo: 'ingreso', gananciaARS: 5000, costoReparacionARS: 0, itemsSinCosto: 1, costoARSTotal: 0 }, { monto: 30000 }, 12000, 0)`)));
ok(pr.sinCosto === true && pr.costoReparacionARS === 12000, 'cargar el costo de la reparación no borra la marca de los artículos del mismo cobro', pr);
ok(/sinCosto: !\(cn > 0\) \|\| \(Number\(mov\.itemsSinCosto\) \|\| 0\) > 0/.test(leer('api/_telegram-costos.js')), 'lo mismo cuando el costo llega por Telegram');

console.log('\n4) Desde el aviso de Inicio, directo a la lista');
ok(/txt: '💲 Cargar costos', fn: 'caja', id: 'costos'/.test(leer('hoy.js')), 'el aviso "ventas sin costo" tiene "💲 Cargar costos"');
ok(/action === 'costos'/.test(caja) && /window\._tpTrasDueno = invCostosFaltan/.test(caja) && /window\._tpTrasDueno = null; setTimeout\(f, 50\)/.test(leer('caja_extra.js')),
   'la caja lo abre (y si falta el PIN de dueño, sigue solo después de ponerlo)');
ok(/abrirCostosInv\(\{ todos: true, soloFaltan: true \}\)/.test(inv), 'con todos los artículos, no solo los filtrados');

console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
process.exit(fails ? 1 : 0);
