// 💲 Cobro con varias formas de pago y dólares, en la caja (cargar y MODIFICAR).
// Alan (16/12), desde la compu del local: una venta de "$100 en billete
// físico, $50 en transferencia de dólares y el resto en efectivo" no se podía
// modificar: el formulario aceptaba una forma, dos divididas (sin dólares) o
// solo dólares. Los u$ transferidos van como dólares (no como transferencia
// en pesos): eligió "Como dólares".
const fs = require('fs'), vm = require('vm'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');

const ctx = { console, Math, Number, String, Array, Object, JSON, Date, dolarBlue: 1500, document: { getElementById: () => null } };
vm.createContext(ctx);
vm.runInContext(leer('pagos-varios.js'), ctx, { filename: 'pagos-varios.js' });
const caja = leer('caja.js');
// Las cuentas del día de la caja, tal cual están en caja.js
vm.runInContext(caja.slice(caja.indexOf('function _efecMonto(m)'), caja.indexOf('function renderStats()')), ctx);
vm.runInContext(caja.slice(caja.indexOf('function _metodoDesdeTexto(t)'), caja.indexOf('// ══', caja.indexOf('function _metodoDesdeTexto(t)'))), ctx);
const run = c => vm.runInContext(c, ctx);

console.log('\n1) La venta: u$100 billete + u$50 transferidos + el resto en efectivo');
run(`pvMontar({ selId: 'x', boxId: 'mov-pagos-extra', cobrado: () => 400000 }, [])`);
run(`_pvExtra.push({ metodo: 'Dólares', monto: 0 }, { metodo: 'Transferencia USD', monto: 0 }); pvMonto(0, 100); pvMonto(1, 50);`);
const r = run(`pvPagos(400000, 'Efectivo')`);
ok(!r.error, 'cierra', r.error);
ok(JSON.stringify(r.pagos) === JSON.stringify([{ metodo: 'Efectivo', monto: 175000 }, { metodo: 'Dólares', monto: 150000, usd: 100 }, { metodo: 'Transferencia USD', monto: 75000, usd: 50 }]),
  'los u$ se escriben en dólares y se pasan a pesos con el dólar del día; el efectivo se lleva lo que falta', r.pagos);
ok(run(`pvTexto(pvPagos(400000, 'Efectivo').pagos)`) === 'Efectivo $175.000 + Dólares u$100 + Transferencia USD u$50', 'el texto muestra los u$', run(`pvTexto(pvPagos(400000, 'Efectivo').pagos)`));
ok(/forma en pesos/.test(run(`pvPagos(400000, 'Dólares').error`)), 'la de arriba (la que se lleva lo que falta) tiene que ser en pesos');
ctx.dolarBlue = 0;
run(`pvMonto(0, 100)`);
ok(/No hay dólar/.test(run(`pvPagos(400000, 'Efectivo').error`)), 'sin dólar cargado no se puede pasar a pesos: avisa');
ctx.dolarBlue = 1500;
run(`pvMonto(0, 100)`);

console.log('\n2) Cómo se guarda');
const d = run(`pvAplicar({ monto: 400000 }, pvPagos(400000, 'Efectivo').pagos)`);
ok(d.metodoPago === 'Efectivo' && d.pagos.length === 3 && d.pagos[1].usd === 100 && d.pagos[2].usd === 50 && !d.metodoPago2, 'la lista con los u$ de cada uno', d);
const d2 = run(`pvAplicar({ monto: 250000 }, [{ metodo: 'Efectivo', monto: 100000 }, { metodo: 'Dólares', monto: 150000, usd: 100 }])`);
ok(Array.isArray(d2.pagos) && d2.pagos[1].usd === 100 && !d2.metodoPago2, 'con dos formas y una en dólares también va la lista (si no, se perderían los u$)', d2);
const d3 = run(`pvAplicar({ monto: 250000 }, [{ metodo: 'Efectivo', monto: 100000 }, { metodo: 'Transferencia', monto: 150000 }])`);
ok(d3.metodoPago2 === 'Transferencia' && !d3.pagos, 'dos formas en pesos: igual que siempre (sin cambios)');

console.log('\n3) Las cuentas de la caja');
ctx.MOVIMIENTOS = [Object.assign({ tipo: 'ingreso', monto: 400000, categoria: 'Venta equipo' }, d),
  { tipo: 'ingreso', monto: 30000, metodoPago: 'Transferencia', categoria: 'Venta producto' },
  { tipo: 'ingreso', monto: 15000, metodoPago: 'Dólares', montoUSD: 10, categoria: 'Venta producto' }];
ok(run('_efecMonto(MOVIMIENTOS[0])') === 175000, 'a la caja de pesos (efectivo) entra solo lo de efectivo: $175.000');
ok(run('_usdEnCaja()') === 110, 'dólares en la caja: los u$100 de billete (+ u$10 de otra venta), no los transferidos', run('_usdEnCaja()'));
ok(run('_usdTransferidos()') === 50, 'las transferencias en dólares aparte: u$50');
ok(run('_digitalMonto(MOVIMIENTOS[0])') === 0 && run('_digitalMonto(MOVIMIENTOS[1])') === 30000, 'lo digital en pesos no suma los dólares (ni el billete ni la transferencia)');
ok(run(`_metodoDesdeTexto('Transferencia USD')`) === 'Transferencia USD' && run(`_metodoDesdeTexto('Transferencia')`) === 'Transferencia', 'la transferencia en dólares no se confunde con una en pesos');

console.log('\n4) Modificar la venta');
const html = leer('caja.html');
ok(/id="mov-pagos-extra"/.test(html), 'el formulario de la caja tiene "otra forma de pago" (también para modificar)');
ok(/metodos: \[\.\.\.PV_METODOS, 'Transferencia USD'\]/.test(caja) && /dolar: _dolarActual/.test(caja), 'con billete en dólares y transferencia en dólares, al dólar del día');
ok(/m\.pagos\.slice\(1\)/.test(caja), 'al modificar, aparecen las formas que tenía para corregirlas');
ok(/pvEs\('mov-pagos-extra'\) && pvHayVarias\(\)/.test(caja) && /pvAplicar\(data, r\.pagos\)/.test(caja), 'al guardar se usan las formas de la pantalla');
ok(/if \(prevMov\.metodoPago2 && !data\.metodoPago2\)/.test(caja) && /if \(prevMov\.montoUSD && data\.metodoPago !== 'Dólares'\)/.test(caja), 'lo viejo que ya no va se borra del movimiento (no sigue sumando)');
ok(/if \(n && _splitActive\) resetSplit\(\)/.test(caja), 'con otras formas cargadas, "＋ Dividir" se esconde (son lo mismo)');

console.log('\n4b) "Se cambia el monto total" y "se ve todo raro" (Alan, 16/12, desde la compu)');
ok(/if \(metodo === 'Dólares' && !_movAbriendo && _movDolaresComoParte\(\)\) return;/.test(caja), 'Dólares arriba con un total ya cargado: NO pisa el total, va a una fila de abajo en u$');
ok(/if \(!\(total > 0\) && !pvHayVarias\(\)\) return false;/.test(caja), 'sin total cargado sigue siendo "toda la venta en dólares", como siempre');
ok(/alAgregar: \(\) => \{[\s\S]{0,200}mov-hidden-metodo'\)\?\.value !== 'Dólares'/.test(caja) && /pvAgregarFila\(\{ metodo: 'Dólares', usd \}\)/.test(caja), 'si estaba "todo en dólares" y agregan otra forma, los u$ bajan solos a una fila');
ok(/vuelto-section'\)\?\.classList\.add\('hidden'\)/.test(caja) && /mov-dolares-section'\)\?\.classList\.add\('hidden'\)/.test(caja), 'con varias formas se esconden el vuelto y el recuadro de "todo en dólares"');
ok(/Método de pago · se lleva lo que falta/.test(caja), 'arriba dice que esa forma se lleva lo que falta');
ok(/pv-cuanto--usd/.test(leer('pagos-varios.js')) && /\.pv-cuanto--usd > span/.test(leer('style.css')), 'cada monto con su "u$" o "$" adelante');
ok(/metTxt = pvTexto\(r\.pagos\)/.test(caja), 'abajo, junto al total, dice cómo se paga');
const todo = run(`pvPagos(225000, 'Efectivo', [{ metodo: 'Dólares', monto: 150000, usd: 100 }, { metodo: 'Transferencia USD', monto: 75000, usd: 50 }])`);
ok(!todo.error && todo.pagos[0].monto === 0, 'todo en dólares (billete + transferencia) se puede: la de arriba queda en $0', todo);
ok(/no queda nada/.test(run(`pvPagos(100000, 'Efectivo', [{ metodo: 'Transferencia', monto: 100000 }]).error`)), 'en pesos sigue avisando (se elige esa forma arriba)');
const dt = run(`pvAplicar({ monto: 225000 }, pvPagos(225000, 'Efectivo', [{ metodo: 'Dólares', monto: 150000, usd: 100 }, { metodo: 'Transferencia USD', monto: 75000, usd: 50 }]).pagos)`);
ok(dt.metodoPago === 'Dólares' && dt.pagos.length === 2 && !dt.pagos.some(p => p.metodo === 'Efectivo'), 'y se guarda sin el $0', dt);
const solo = run(`pvAplicar({ monto: 150000 }, [{ metodo: 'Efectivo', monto: 0 }, { metodo: 'Dólares', monto: 150000, usd: 100 }])`);
ok(solo.metodoPago === 'Dólares' && solo.montoUSD === 100 && solo.pagos.length === 1, 'todo en billetes de dólar: queda también como antes (montoUSD)', solo);

console.log('\n5) Los demás lados no lo cuentan como pesos');
ok(/'Transferencia USD': 'banco'/.test(leer('caja_extra.js')), 'Caja Dueño: va a la cuenta, no al efectivo');
ok(/met === 'Dólares' \|\| met === 'Transferencia USD'/.test(leer('api/_cron-resumen-telegram.js')), 'resumen de Telegram: aparte, como los dólares');
ok(!/Transferencia USD/.test((leer('cobros-billetera.js').match(/const CB_MEDIOS = \[[\s\S]*?\];/) || [''])[0]), 'Billetera de las 20 hs: no se suma a las transferencias en pesos');
ok(/'Transferencia USD'/.test(leer('utils.js')), 'el nombre se reconoce en toda la app');

console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
process.exit(fails ? 1 : 0);
