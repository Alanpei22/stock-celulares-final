// 🔄 Plan canje (canje.html / canje-pagina.js / canje-calc.js / dolar.js).
// Alan (16/12): cotizar el usado que deja el cliente, la diferencia por el
// equipo que se lleva y, al cerrar, stock + caja en UNA transacción.
//
// Se prueba contra un Firestore de mentira con transacciones "de verdad":
// cada una lee, arma sus escrituras aparte y al final, si algún documento
// que leyó cambió mientras tanto, se reintenta (como Firestore). Si la
// función tira error o el commit falla, NO se aplica nada.
//
// Con datos inventados: la lista de precios real (costos) no está en el
// repo. La tabla de 12 casos con la lista real se corre aparte:
//   node tests/canje.test.js ruta/a/TechPoint_canje_precios.json
const fs = require('fs'), vm = require('vm'), path = require('path');
const { execFileSync } = require('child_process');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');

// ══════════════════════════════════════════════════════════════
//  Firestore de mentira
// ══════════════════════════════════════════════════════════════
const BORRAR = { __borrar: true };
function crearDb() {
  const B = {};                 // 'col/id' → { data, v }
  let n = 0;
  const st = { fallarCommit: false, commits: 0, reintentos: 0 };
  const clonar = o => JSON.parse(JSON.stringify(o));
  const aplicar = (actual, cambios) => {
    const r = Object.assign({}, actual || {});
    Object.keys(cambios).forEach(k => { if (cambios[k] && cambios[k].__borrar) delete r[k]; else r[k] = cambios[k]; });
    return r;
  };
  const ref = (col, id) => ({ id, path: col + '/' + id, _col: col,
    get: async () => { const d = B[col + '/' + id]; return { id, exists: !!d, data: () => d ? clonar(d.data) : undefined }; },
    set: async data => { B[col + '/' + id] = { data: clonar(data), v: (B[col + '/' + id] ? B[col + '/' + id].v : 0) + 1 }; },
    update: async data => { const k = col + '/' + id; if (!B[k]) throw Object.assign(new Error('no existe'), { code: 'not-found' }); B[k] = { data: aplicar(B[k].data, data), v: B[k].v + 1 }; },
  });
  const docsDe = col => Object.keys(B).filter(k => k.startsWith(col + '/')).map(k => ({ id: k.slice(col.length + 1), d: B[k].data }));
  const db = {
    B, st,
    collection: col => ({
      doc: id => ref(col, id || ('auto' + (++n))),
      add: async data => { const r = ref(col, 'auto' + (++n)); await r.set(data); return r; },
      where: (campo, op, val) => ({
        get: async () => {
          const docs = docsDe(col).filter(x => x.d[campo] === val).map(x => ({ id: x.id, data: () => clonar(x.d) }));
          return { docs, forEach: f => docs.forEach(f), size: docs.length };
        },
      }),
    }),
    runTransaction: async fn => {
      for (let intento = 0; intento < 5; intento++) {
        const leidos = {}, escrituras = [];
        const tx = {
          get: async r => { const d = B[r.path]; leidos[r.path] = d ? d.v : 0; await new Promise(ok => setTimeout(ok, 1)); return { id: r.id, exists: !!d, data: () => d ? clonar(d.data) : undefined }; },
          set: (r, data) => { escrituras.push(['set', r.path, clonar(data)]); return tx; },
          update: (r, data) => { escrituras.push(['update', r.path, data]); return tx; },
          delete: r => { escrituras.push(['delete', r.path]); return tx; },
        };
        const res = await fn(tx);              // si tira, no se aplica nada
        await new Promise(ok => setTimeout(ok, 1));
        // ¿Cambió algo de lo que leyó? → se reintenta, como Firestore
        if (Object.keys(leidos).some(p => (B[p] ? B[p].v : 0) !== leidos[p])) { st.reintentos++; continue; }
        if (st.fallarCommit) throw Object.assign(new Error('unavailable'), { code: 'unavailable' });
        for (const [op, p, data] of escrituras) {
          if (op === 'set') B[p] = { data, v: (B[p] ? B[p].v : 0) + 1 };
          else if (op === 'update') { if (!B[p]) throw Object.assign(new Error('no existe'), { code: 'not-found' }); B[p] = { data: aplicar(B[p].data, data), v: B[p].v + 1 }; }
          else delete B[p];
        }
        st.commits++;
        return res;
      }
      throw Object.assign(new Error('demasiados reintentos'), { code: 'aborted' });
    },
  };
  return db;
}
const firebase = { firestore: { FieldValue: { delete: () => BORRAR, serverTimestamp: () => 'TS' } } };

// ══════════════════════════════════════════════════════════════
//  Cargar los archivos de verdad en una sandbox
// ══════════════════════════════════════════════════════════════
const ctx = { console, Math, Number, String, Array, Object, JSON, Date, Intl, isNaN, isFinite, parseFloat, parseInt, RegExp, Error, Promise, setTimeout,
  firebase, URLSearchParams, OWNER_MODE: false,
  imeiLuhnOk: d => { if (!/^\d{15}$/.test(d)) return false; let s = 0; for (let i = 0; i < 15; i++) { let x = +d[i]; if (i % 2) { x *= 2; if (x > 9) x -= 9; } s += x; } return s % 10 === 0; },
  getDeviceId: () => 'dev1',
};
vm.createContext(ctx);
vm.runInContext(leer('canje-calc.js'), ctx, { filename: 'canje-calc.js' });
vm.runInContext(leer('canje-pagina.js'), ctx, { filename: 'canje-pagina.js' });
const run = s => vm.runInContext(s, ctx);

// Lista inventada (NO son los precios del local)
const LISTA = {
  version: 1, moneda: 'USD', actualizado: '2026-12-16T10:00:00.000Z',
  config: {
    margenIphone: 10,
    tramosAndroid: [{ hasta: 149.99, pct: 50 }, { hasta: 300, pct: 60 }, { hasta: null, pct: 70 }],
    descuentos: { bateriaIphone: 40, piezaIphone: 40, bateriaAndroid: 20, piezaAndroid: 20 },
    estetica: { impecable: 0, marcas: 5, rayones: 15 },
    redondeoUsd: 5, redondeoArs: 1000,
  },
  modelos: [
    { tipo: 'iphone', modelo: 'iPhone 12 128GB', costo: 300, venta: 360, confirmado: true, origen: 'prueba' },
    { tipo: 'iphone', modelo: 'iPhone 13 128GB', costo: 400, venta: 470, confirmado: false, origen: 'inventado' },
    { tipo: 'samsung', modelo: 'Samsung A15 128GB', costo: 0, venta: 140, confirmado: true, origen: 'prueba' },
    { tipo: 'motorola', modelo: 'Motorola G24 128GB', costo: 0, venta: 120, confirmado: true, origen: 'prueba' },
  ],
};
ctx.LISTA = LISTA;

console.log('\n1) Las cuentas (canje.test.js, sin la lista real)');
try {
  const sal = execFileSync(process.execPath, [path.join(__dirname, 'canje.test.js')], { encoding: 'utf8', env: Object.assign({}, process.env, { CANJE_PRECIOS: '' }) });
  ok(/todo bien/.test(sal) && /se saltea la tabla/.test(sal), 'lectura de números OK (la tabla real se corre aparte, con el archivo)');
} catch (e) { ok(false, 'canje.test.js', (e.stdout || '') + (e.stderr || '')); }
ok(!/\bcosto:\s*[1-9]/.test(leer('tests/canje.test.js')), 'canje.test.js no trae costos reales adentro (los lee del archivo)');

console.log('\n2) De la pantalla a cotizarCanje');
const base = () => run(`(() => { const s = cjEstadoVacio(); s.tipo = 'iphone'; s.modelo = 'iPhone 12 128GB'; s.bateriaMala = false; s.estetica = 'impecable'; return s; })()`);
ctx.S = run('cjEstadoVacio()');
let c = run('cjCotizar(S, LISTA, 1500)');
ok(!c.r && c.falta.join() === 'la marca,la batería,la estética', 'sin preseleccionar nada: "USD –" y dice qué falta', c.falta);
ctx.S = base();
c = run('cjCotizar(S, LISTA, 1500)');
ok(c.r && c.r.toma === 270 && c.r.tomaArs === 405000, 'iPhone 12 impecable: costo 300 − 10% → USD 270 / $ 405.000', c.r);
ctx.S.ajuste = 5;
ok(run('cjCotizar(S, LISTA, 1500)').r.toma === 275, '+5 de regateo suma 5');
ctx.S.ajuste = 0;
ctx.S.arreglos = '30.000';
ok(Math.abs(run('cjCotizar(S, LISTA, 1500)').d.arreglos - 20) < 1e-9, 'arreglos en pesos ($ 30.000 con dólar 1500 = USD 20)');
ctx.S.arreglos = '';
ctx.S.equipo = { stockId: 's1', descripcion: 'iPhone 15 128GB', precioArs: 870000, manual: false };
c = run('cjCotizar(S, LISTA, 1500)');
ok(Math.abs(c.d.precioEquipo - 580) < 1e-9 && c.r.diferencia === 310, 'el precio del stock (pesos) pasa a USD con el dólar del momento', [c.d.precioEquipo, c.r.diferencia]);
ctx.S.precioEquipo = '600';
ok(run('cjCotizar(S, LISTA, 1500)').d.precioEquipo === 600, 'el precio se cambia para esta operación (en USD tal cual)');
ctx.S.precioEquipo = '';

console.log('\n3) El mensaje para el cliente');
let m = run('cjMensaje(S, cjCotizar(S, LISTA, 1500), LISTA)');
ok(/^\*Plan canje TechPoint\*\n\nTu iPhone 12 128GB: lo tomamos en USD 270 \(\$ 405\.000\)\niPhone 15 128GB: USD 580 \(\$ 870\.000\)\n\*Diferencia a pagar: USD 310 \(\$ 465\.000\)\*\n\nEl valor se confirma al revisar el equipo en el local\.\nUrquiza 4741, Local 22, Caseros$/.test(m), 'mismo formato que el ejemplo', m);
ctx.S.equipo.precioArs = 300000;
ok(/\*Saldo a tu favor: USD 70 \(\$ 105\.000\)\*/.test(run('cjMensaje(S, cjCotizar(S, LISTA, 1500), LISTA)')), 'si el usado vale más: "Saldo a tu favor"');
ctx.S.equipo.precioArs = 405000;
ok(/\*Cambio mano a mano, sin diferencia\*/.test(run('cjMensaje(S, cjCotizar(S, LISTA, 1500), LISTA)')), 'iguales: "Cambio mano a mano, sin diferencia"');
ctx.S.bateriaMala = true; ctx.S.piezas = true; ctx.S.arreglos = '250';
c = run('cjCotizar(S, LISTA, 1500)');
ok(c.r.toma === 0 && run('cjMensaje(S, cjCotizar(S, LISTA, 1500), LISTA)') === null, 'toma 0: no hay mensaje (no se copia, guarda ni cierra)');
ok(run(`cjFaltaCerrar(S, cjCotizar(S, LISTA, 1500), {})`).includes('que convenga tomarlo'), 'y no deja cerrar');
ctx.S = base();
ok(!/costo|ganancia|mayorista/i.test(run(`(() => { S.equipo = { stockId: 's1', descripcion: 'X', precioArs: 870000 }; return cjMensaje(S, cjCotizar(S, LISTA, 1500), LISTA); })()`)), 'el mensaje nunca lleva costos ni ganancia');

console.log('\n4) Otro Android y el dólar a mano');
ctx.S = run(`(() => { const s = cjEstadoVacio(); s.tipo = 'otro'; s.otroModelo = 'Xiaomi Redmi 13 128GB'; s.otroVenta = '210.000'; s.bateriaMala = false; s.estetica = 'impecable'; return s; })()`);
c = run('cjCotizar(S, LISTA, 1500)');
ok(c.d.venta === 140 && c.r.toma === 70, '"Otro": a cuánto lo vendo en pesos ($ 210.000 = USD 140) → toma USD 70', [c.d.venta, c.r.toma]);
ok(run(`(() => { CJ = cjEstadoVacio(); CJ.dolarManual = '2000'; const d = cjDolar(); CJ = cjEstadoVacio(); return d; })()`) === 2000, 'un dólar escrito a mano solo para esta cotización manda');

console.log('\n5) Lo que falta para cerrar');
ctx.S = base();
const extraOk = { nombre: 'Juan', dni: '30111222', vendedor: 'Dani', pago: 'Efectivo', precioUsadoArs: 540000 };
ctx.EX = extraOk;
let falta = run('cjFaltaCerrar(S, cjCotizar(S, LISTA, 1500), EX)');
ok(falta.some(f => /iCloud/.test(f)) && falta.some(f => /IMEI del usado/.test(f)) && falta.some(f => /equipo que se lleva/.test(f)), 'controles, IMEI y equipo', falta);
ctx.S.controles = { cuenta: true, imei: true, dni: true };
ctx.S.imei = '490154203237518';
ctx.S.equipo = { stockId: 's1', descripcion: 'iPhone 15 128GB', precioArs: 870000 };
ok(run('cjFaltaCerrar(S, cjCotizar(S, LISTA, 1500), EX)').length === 0, 'con todo completo, se puede cerrar');
ctx.S.imei = '490154203237519';
ok(run('cjFaltaCerrar(S, cjCotizar(S, LISTA, 1500), EX)').some(f => /IMEI válido/.test(f)), 'un IMEI que no cierra (Luhn) no deja');
ctx.EX = Object.assign({}, extraOk, { dni: '' });
ctx.S.imei = '490154203237518';
ok(run('cjFaltaCerrar(S, cjCotizar(S, LISTA, 1500), EX)').includes('DNI del titular'), 'sin DNI del titular no se cierra');

console.log('\n6) Formas de pago: PAYMENTS → caja');
[['Mercado Pago', 'MercadoPago'], ['MercadoPago', 'MercadoPago'], ['Tarjeta de débito', 'Tarjeta débito'], ['Tarjeta crédito', 'Tarjeta crédito'],
 ['Transferencia', 'Transferencia'], ['Efectivo', 'Efectivo']].forEach(([a, b]) => ok(run(`cjMetodoCaja(${JSON.stringify(a)})`) === b, `"${a}" → "${b}"`));
const metodosCaja = (leer('caja.js').match(/const METODOS_PAGO = \[([^\]]+)\]/) || [])[1] || '';
ok(['MercadoPago', 'Tarjeta débito', 'Tarjeta crédito', 'Transferencia', 'Efectivo'].every(x => metodosCaja.includes(`'${x}'`)), 'los nombres son los de METODOS_PAGO de caja.js');

console.log('\n7) Modelo para el stock');
ok(JSON.stringify(run(`cjModeloPartes('iPhone 14 Pro 128GB', 'iPhone')`)) === JSON.stringify({ modelo: '14 Pro', almacenamiento: '128GB' }), '"iPhone 14 Pro 128GB" → marca iPhone, modelo "14 Pro", 128GB');
ok(run(`cjModeloPartes('Samsung A54 5G 128GB', 'Samsung')`).modelo === 'A54 5G', 'Samsung A54 5G');

console.log('\n8) Lista de precios: no se guarda con errores (y dice cuál)');
ctx.L2 = JSON.parse(JSON.stringify(LISTA));
ok(run('cjValidarLista(L2)').length === 0, 'la lista buena pasa');
ctx.L2.modelos.push({ tipo: 'iphone', modelo: '', costo: 1, venta: 2 });
ctx.L2.modelos.push({ tipo: 'iphone', modelo: 'iphone 12  128gb', costo: 300, venta: 360 });
ctx.L2.modelos.push({ tipo: 'iphone', modelo: 'iPhone 14 128GB', costo: 0, venta: 500 });
ctx.L2.modelos.push({ tipo: 'samsung', modelo: 'Samsung S99', costo: 0, venta: 0 });
ctx.L2.modelos.push({ tipo: 'iphone', modelo: 'iPhone 15 128GB', costo: 600, venta: 550 });
const errs = run('cjValidarLista(L2)');
ok(errs.some(e => /sin nombre/.test(e)), 'modelo sin nombre', errs);
ok(errs.some(e => /repetido/.test(e)), 'repetido (sin importar mayúsculas y espacios)');
ok(errs.some(e => /iPhone 14 128GB.*sin costo/.test(e)), 'iPhone sin costo');
ok(errs.some(e => /Samsung S99.*sin precio de venta/.test(e)), 'Android sin venta');
ok(errs.some(e => /iPhone 15 128GB.*menor que el costo/.test(e)), 'venta menor al costo');
ok(run('cjValidarLista({ hola: 1 })').length > 0, 'un archivo cualquiera no pasa');

console.log('\n9) Cerrar: una sola transacción');
const DOLAR = 1500;
function opBase(over) {
  ctx.S = base();
  ctx.S.equipo = { stockId: 's1', descripcion: 'iPhone 15 128GB', precioArs: 870000 };
  const cot = run('cjCotizar(S, LISTA, 1500)');
  const r = cot.r;
  return Object.assign({
    cotId: null, ahora: '2026-12-16T23:30:00.000Z', fechaCaja: '2026-12-16', dolar: DOLAR,
    vendedor: 'Dani', formaPago: 'Mercado Pago', metodoCaja: 'MercadoPago', regCaja: true,
    precioUsadoArs: 540000, diasEspera: 10,
    cliente: { nombre: 'Juan Pérez', dni: '30111222', tel: '1155554444' },
    usado: { nombre: 'iPhone 12 128GB', datos: { tipo: 'iphone', modelo: 'iPhone 12 128GB', imei: '490154203237518', tomaUsd: r.toma, tomaArs: r.tomaArs } },
    equipo: { stockId: 's1', descripcion: 'iPhone 15 128GB', datos: { stockId: 's1', descripcion: 'iPhone 15 128GB', precioArs: 870000, precioUsd: 580 } },
    montos: { tomaArs: r.tomaArs, diferenciaUsd: r.diferencia, diferenciaArs: r.diferenciaArs, precioEquipoArs: 870000, gananciaUsd: null, costoEquipoUsd: null, gastosUsd: null },
    usadoDoc: { marca: 'iPhone', modelo: '12', almacenamiento: '128GB', imei: '490154203237518', notas: 'Ingresó por plan canje' },
  }, over || {});
}
const conEquipo = db => { db.B['stock/s1'] = { v: 1, data: { id: 's1', marca: 'iPhone', modelo: '15', almacenamiento: '128GB', precio: 870000, vendido: false, costo: 700000 } }; };

(async () => {
  {
    const db = crearDb(); conEquipo(db);
    ctx.DB = db; ctx.OP = opBase();
    const res = await run('cjCerrarTx(DB, OP)');
    const eq = db.B['stock/s1'].data, us = db.B['stock/' + res.stockUsadoId].data, cj = db.B['canjes/' + res.canjeId].data, mov = db.B['caja_movimientos/' + res.movId].data;
    ok(eq.vendido === true && eq.fecha_venta && eq.vendedor === 'Dani' && eq.forma_pago === 'Mercado Pago' && eq.canjeId === res.canjeId && eq.precio === 870000,
      'el equipo queda vendido (campos de confirmSell + canjeId) sin tocar el precio', eq);
    ok(us.estado === 'Usado' && us.vendido === false && us.precio === 540000 && us.imei === '490154203237518' && us.canjeId === res.canjeId
      && us.ubicacion && us.fecha && 'ram' in us && us.almacenamiento === '128GB' && /plan canje/.test(us.notas),
      'el usado entra al stock con los campos de savePhone + canjeId', us);
    ok(us.origen === 'canje' && us.costo === 405000 && us.canje && us.canje.esperaHasta && us.canje.dni === '30111222',
      'y con lo de canje.js: espera de días, costo = lo que se tomó, datos para el reclamo', us.canje);
    ok(cj.estado === 'cerrado' && cj.dolar === 1500 && cj.stockUsadoId === res.stockUsadoId && cj.movimientoCajaId === res.movId && cj.cliente.dni === '30111222',
      'el canje queda cerrado, con el dólar y los montos del momento', cj);
    ok(mov.tipo === 'ingreso' && mov.categoria === 'Venta equipo' && mov.monto === 465000 && mov.metodoPago === 'MercadoPago' && mov.fecha === '2026-12-16',
      'caja: ingreso "Venta equipo" por la diferencia, en MercadoPago, con la fecha de Buenos Aires (23:30 UTC sigue siendo el 16)', mov);
    ok(mov.gananciaARS === 170000 && mov.stockId === 's1', 'con la ganancia del equipo vendido (como la venta del Stock)', mov);
    ok(!JSON.stringify(mov).includes('30111222') && !JSON.stringify(mov).includes('Juan'), 'el movimiento de caja no lleva datos del cliente');
  }
  {
    // Saldo a favor del cliente → egreso, monto positivo
    const db = crearDb(); conEquipo(db);
    ctx.DB = db; ctx.OP = opBase({ montos: Object.assign(opBase().montos, { diferenciaArs: -105000, diferenciaUsd: -70 }) });
    const res = await run('cjCerrarTx(DB, OP)');
    const mov = db.B['caja_movimientos/' + res.movId].data;
    ok(mov.tipo === 'egreso' && mov.categoria === 'Otro gasto' && mov.monto === 105000, 'saldo a favor: egreso "Otro gasto", monto positivo', mov);
  }
  {
    // Sin "Registrar en caja", o mano a mano: no hay movimiento
    const db = crearDb(); conEquipo(db);
    ctx.DB = db; ctx.OP = opBase({ regCaja: false });
    const res = await run('cjCerrarTx(DB, OP)');
    ok(res.movId === null && !Object.keys(db.B).some(k => k.startsWith('caja_movimientos/')), 'sin "Registrar en caja", la caja no se toca');
  }

  console.log('\n10) Dos personas cierran por el mismo equipo a la vez');
  {
    const db = crearDb(); conEquipo(db);
    ctx.DB = db; ctx.OP1 = opBase({ usadoId: 'u1' }); ctx.OP2 = opBase({ usadoId: 'u2', vendedor: 'Nacho' });
    const r = await Promise.allSettled([run('cjCerrarTx(DB, OP1)'), run('cjCerrarTx(DB, OP2)')]);
    const bien = r.filter(x => x.status === 'fulfilled'), mal = r.filter(x => x.status === 'rejected');
    ok(bien.length === 1 && mal.length === 1, 'solo una lo logra', r.map(x => x.status));
    ok(mal[0] && mal[0].reason.codigo === 'vendido', 'a la otra le dice que el equipo ya se vendió', mal[0] && mal[0].reason.message);
    const usados = Object.keys(db.B).filter(k => /^stock\/u[12]$/.test(k));
    const canjes = Object.keys(db.B).filter(k => k.startsWith('canjes/'));
    const movs = Object.keys(db.B).filter(k => k.startsWith('caja_movimientos/'));
    ok(usados.length === 1 && canjes.length === 1 && movs.length === 1, 'y de la que perdió no queda nada (ni usado, ni canje, ni caja)', { usados, canjes, movs });
    ok(db.st.reintentos >= 1, 'la segunda se reintentó al ver el equipo cambiado (como Firestore)');
  }
  {
    const db = crearDb(); db.B['stock/s1'] = { v: 1, data: { vendido: true, precio: 870000 } };
    ctx.DB = db; ctx.OP = opBase();
    let err = null; try { await run('cjCerrarTx(DB, OP)'); } catch (e) { err = e; }
    ok(err && err.codigo === 'vendido' && Object.keys(db.B).length === 1, 'si ya estaba vendido, se cancela todo');
    const db2 = crearDb(); ctx.DB = db2;
    err = null; try { await run('cjCerrarTx(DB, OP)'); } catch (e) { err = e; }
    ok(err && err.codigo === 'no-existe' && Object.keys(db2.B).length === 0, 'si ya no existe, también');
  }

  console.log('\n11) El cierre falla a la mitad: no queda nada guardado');
  {
    const db = crearDb(); conEquipo(db);
    const antes = JSON.stringify(db.B);
    db.st.fallarCommit = true;
    ctx.DB = db; ctx.OP = opBase();
    let err = null; try { await run('cjCerrarTx(DB, OP)'); } catch (e) { err = e; }
    ok(err && JSON.stringify(db.B) === antes, 'se corta la conexión al guardar: todo igual que antes', err && err.message);
    // Falla adentro, después de anotar algunas escrituras
    db.st.fallarCommit = false;
    ctx.OP = opBase({ montos: null });
    err = null; try { await run('cjCerrarTx(DB, OP)'); } catch (e) { err = e; }
    ok(err && JSON.stringify(db.B) === antes, 'un error a mitad de la transacción tampoco deja nada', err && err.message);
  }

  console.log('\n12) Anular');
  {
    const db = crearDb(); conEquipo(db);
    ctx.DB = db; ctx.OP = opBase();
    const res = await run('cjCerrarTx(DB, OP)');
    ctx.ID = res.canjeId; ctx.OPA = { ahora: '2026-12-17T12:00:00.000Z', fechaCaja: '2026-12-17', vendedor: '' };
    const a = await run('cjAnularTx(DB, ID, OPA)');
    const eq = db.B['stock/s1'].data, cj = db.B['canjes/' + res.canjeId].data, contra = db.B['caja_movimientos/' + a.contraId].data;
    ok(eq.vendido === false && !('canjeId' in eq) && !('fecha_venta' in eq) && eq.precio === 870000, 'el equipo vuelve al stock, sin vender', eq);
    ok(!db.B['stock/' + res.stockUsadoId], 'el usado (sin vender) se borra del stock');
    ok(contra.tipo === 'egreso' && contra.monto === 465000 && contra.metodoPago === 'MercadoPago' && contra.anulaMovId === res.movId, 'en la caja, el movimiento contrario', contra);
    ok(cj.estado === 'anulado', 'el canje queda anulado');
    let err = null; try { await run('cjAnularTx(DB, ID, OPA)'); } catch (e) { err = e; }
    ok(err && err.codigo === 'estado', 'un canje anulado no se anula dos veces');
  }
  {
    const db = crearDb(); conEquipo(db);
    ctx.DB = db; ctx.OP = opBase();
    const res = await run('cjCerrarTx(DB, OP)');
    db.B['stock/' + res.stockUsadoId].data.vendido = true;   // el usado ya se vendió
    db.B['stock/' + res.stockUsadoId].v++;
    const antes = JSON.stringify(db.B);
    ctx.ID = res.canjeId;
    let err = null; try { await run('cjAnularTx(DB, ID, OPA)'); } catch (e) { err = e; }
    ok(err && err.codigo === 'usado-vendido' && JSON.stringify(db.B) === antes, 'con el usado ya vendido no se permite (y no cambia nada)', err && err.message);
  }

  console.log('\n13) El dólar (dolar.js)');
  await probarDolar();

  console.log('\n14) Sin modo dueño no hay costos ni ganancia en la pantalla');
  probarDueno();

  console.log('\n15) Navegación, reglas, service worker');
  const idx = leer('index.html'), app = leer('app.js'), html = leer('canje.html'), rules = leer('firestore.rules'), sw = leer('sw.js');
  const botones = (idx.match(/<nav class="bottom-nav[^"]*">([\s\S]*?)<\/nav>/) || [])[1] || '';
  ok((botones.match(/class="nav-btn/g) || []).length === 7 && /id="nav-canje"[^>]*canje\.html/.test(botones), 'botón Canje en la barra de abajo (7 botones)');
  ok(/nav--7/.test(idx) && /\.bottom-nav\.nav--7 \.nav-lbl \{ font-size/.test(leer('style.css')), 'con su letra más chica para 320px');
  ok(/tile\('🔄', 'Plan canje', `window\.location\.href='canje\.html\?equipo='/.test(app), 'en el detalle de un equipo: "Plan canje" → canje.html?equipo=ID');
  ok(idx.indexOf('src="dolar.js"') > 0 && idx.indexOf('src="dolar.js"') < idx.indexOf('src="app.js"') && idx.indexOf('src="owner-mode.js"') < idx.indexOf('src="app.js"'), 'index.html carga dolar.js y owner-mode.js antes de app.js');
  ok(!/^let dolarBlue/m.test(app) && !/^async function fetchDolarBlue/m.test(app) && !/^let OWNER_MODE/m.test(app), 'app.js ya no tiene su copia del dólar ni del PIN');
  ['dolar.js', 'owner-mode.js', 'canje-calc.js', 'canje-pagina.js', 'roles.js', 'auth.js'].forEach(f => ok(html.includes(`src="${f}"`), `canje.html carga ${f}`));
  ok(/firebasejs\/9\.23\.0\/firebase-firestore-compat\.js/.test(html), 'Firebase compat 9.23.0, igual que el resto');
  const bloque = (rules.match(/match \/canjes\/\{id\} \{([\s\S]*?)\n    \}/) || [])[1] || '';
  ok(/'canjes'/.test((rules.match(/function sensible\(col\)[\s\S]*?\]/) || [''])[0]), 'canjes sale de la regla general (como vales)');
  ok(/allow read: if isAllowed\(\)/.test(bloque) && /allow delete: if false/.test(bloque), 'canjes: leer con sesión del local, borrar nunca');
  ok(/resource\.data\.estado == 'cerrado' && esDueno\(\)[\s\S]*'anulado'/.test(bloque) && !/(?<!request\.)resource\.data\.estado == 'anulado'/.test(bloque), 'un cerrado solo pasa a anulado (dueño) y un anulado no se toca más');
  ok(/const CACHE = 'cel-v(\d+)'/.test(sw) && Number(sw.match(/cel-v(\d+)/)[1]) >= 475, 'versión del service worker subida');
  ok(/dolarapi\.com[\s\S]{0,80}return;/.test(sw), 'el service worker no guarda las respuestas de dolarapi');
  ok(/'dolar\.js', 'owner-mode\.js'/.test(sw), 'y precarga los archivos nuevos de index.html');

  console.log('\n16) Escapado: lo que viene de Firestore o del usuario no se mete crudo');
  const src = leer('canje-pagina.js');
  const crudos = [...src.matchAll(/\$\{(c\.cliente\.nombre|u\.modelo|e\.descripcion|m\.modelo|m\.origen|p\.estado|x\.modelo)\}/g)].map(x => x[1]);
  ok(crudos.length === 0, 'nombres, modelos y descripciones pasan por esc()', crudos);
  ok(!/console\.(log|warn|error)\([^)]*(cliente|dni|nombre|\.tel)/i.test(src), 'la consola nunca lleva datos del cliente');
  const act = (src.match(/collection\('actividad'\)\.add\(\{[\s\S]*?\}\)/g) || []).join('\n');
  ok(act && !/cliente|dni|x\.nombre|x\.tel/.test(act), 'la actividad no lleva datos del cliente');

  console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('Error:', e); process.exit(1); });

// ── dolar.js: consulta, guardado y avisos ──
async function probarDolar() {
  const mk = (respuesta) => {
    const LS = {}, eventos = [];
    const c = { console, Math, Number, String, JSON, Date, Intl, isNaN, parseInt, Promise, Object, Error, setTimeout,
      setInterval: () => 1,
      localStorage: { getItem: k => (k in LS ? LS[k] : null), setItem: (k, v) => { LS[k] = String(v); }, removeItem: k => { delete LS[k]; } },
      fetch: async (url, o) => { c.PEDIDOS.push([url, o]); if (respuesta instanceof Error) throw respuesta; return { ok: true, json: async () => respuesta }; },
      CustomEvent: function (t, o) { this.type = t; this.detail = o && o.detail; },
      window: { dispatchEvent: e => eventos.push(e), addEventListener() {} },
      document: { addEventListener() {}, visibilityState: 'visible' },
      PEDIDOS: [], LS, eventos };
    vm.createContext(c);
    vm.runInContext(leer('dolar.js'), c);
    return c;
  };
  let c = mk({ compra: 1650, venta: 1695 });
  await vm.runInContext('fetchDolarBlue()', c);
  ok(vm.runInContext('dolarBlue', c) === 1705, 'blue venta 1695 + $10 = 1705 (regla del local)');
  ok(vm.runInContext('DOLAR_RECARGO', c) === 10, 'el +10 es la constante DOLAR_RECARGO');
  ok(c.eventos.length === 1 && c.eventos[0].type === 'dolar-actualizado', 'avisa con el evento dolar-actualizado');
  ok(JSON.parse(c.LS.tpDolarUltimo).valor === 1705, 'guarda el último valor bueno con fecha y hora');
  ok(c.PEDIDOS[0][1] && c.PEDIDOS[0][1].cache === 'no-store', 'pide sin caché');
  await vm.runInContext('fetchDolarBlue()', c);
  ok(c.eventos.length === 1, 'si no cambió, no vuelve a avisar');

  // dolarapi caído, con valor guardado
  c = mk(new Error('sin red'));
  c.LS.tpDolarUltimo = JSON.stringify({ valor: 1690, ts: Date.parse('2026-12-15T17:05:00Z') });
  await vm.runInContext('fetchDolarBlue()', c);
  ok(vm.runInContext('dolarBlue', c) === 1690, 'dolarapi caído: usa el último guardado');
  ok(vm.runInContext('dolarTexto()', c) === 'Dólar del 15/12 14:05, sin actualizar', 'y avisa "Dólar del DD/MM HH:MM, sin actualizar" (hora de Argentina)', vm.runInContext('dolarTexto()', c));
  // caído, sin nada guardado
  c = mk(new Error('sin red'));
  await vm.runInContext('fetchDolarBlue()', c);
  ok(vm.runInContext('dolarBlue', c) === null && vm.runInContext('dolarTexto()', c) === 'Dólar no disponible', 'caído y sin guardado: sin dólar (no se inventa)');
  // algo raro (menos de 100)
  c = mk({ venta: 12 });
  c.LS.tpDolarUltimo = JSON.stringify({ valor: 1690, ts: Date.now() - 3600e3 });
  await vm.runInContext('fetchDolarBlue()', c);
  ok(vm.runInContext('dolarBlue', c) === 1690, 'si devuelve menos de 100, se ignora y usa el guardado');
  // el manual de ⚙️ Ajustes sigue mandando
  c = mk({ venta: 1695 });
  c.LS.dolarManual = '1800';
  await vm.runInContext('fetchDolarBlue()', c);
  ok(vm.runInContext('dolarBlue', c) === 1800 && c.PEDIDOS.length === 0, 'el dólar manual de Ajustes manda, como antes');
  ok(/setInterval\(fetchDolarBlue, DOLAR_CADA_MS\)/.test(leer('dolar.js')) && /DOLAR_CADA_MS = 30 \* 60 \* 1000/.test(leer('dolar.js')), 'se actualiza cada 30 minutos');
  ok(/visibilitychange/.test(leer('dolar.js')) && /DOLAR_VOLVER_MS = 5 \* 60 \* 1000/.test(leer('dolar.js')), 'y al volver a la pestaña si pasaron más de 5 minutos');
  ok(/addEventListener\('dolar-actualizado'[\s\S]{0,60}render\(\)/.test(leer('app.js')), 'el Stock se repinta solo cuando cambia');
}

// ── Modo dueño: con el PIN, la ganancia; sin él, nada (ni escondido) ──
function probarDueno() {
  const nodos = {};
  const nodo = id => nodos[id] || (nodos[id] = { id, innerHTML: '', textContent: '', value: '', dataset: {}, checked: false, disabled: false,
    classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, toggle(c, on) { if (on === undefined ? !this._s.has(c) : on) this._s.add(c); else this._s.delete(c); }, contains(c) { return this._s.has(c); } },
    addEventListener() {} });
  ctx.document = { getElementById: nodo, querySelectorAll: () => [] };
  ctx.navigator = { onLine: true };
  ctx.esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  ctx.dolarBlue = 1500;
  run(`CJ_LISTA = LISTA; CJ = cjEstadoVacio(); CJ.tipo = 'iphone'; CJ.modelo = 'iPhone 12 128GB'; CJ.bateriaMala = false; CJ.estetica = 'impecable';
       CJ.equipo = { stockId: 's1', descripcion: 'iPhone 15 128GB', precioArs: 870000, costoArs: 700000 }; CJ.costoEquipo = '700000';`);
  const pantalla = () => Object.values(nodos).map(n => n.innerHTML + ' ' + n.textContent + ' ' + n.value).join(' ');
  ctx.OWNER_MODE = false;
  run('cjPintarDueno(); cjActualizar();');
  ok(nodo('cj-barra-toma').textContent.replace(/\u00a0/g, ' ') === 'Lo tomamos en USD 270 / $ 405.000', 'la barra muestra la toma', nodo('cj-barra-toma').textContent);
  ok(!/Ganancia|mayorista|700\.000|Costo del equipo/i.test(pantalla()), 'sin PIN: ni costo, ni tope, ni ganancia en ningún lado de la pantalla');
  ok(nodo('cj-dueno').classList.contains('hidden') && nodo('cj-dueno').innerHTML === '', 'el cuadro del dueño queda vacío');
  ctx.OWNER_MODE = true;
  run('cjPintarDueno(); cjActualizar();');
  const res = nodo('cj-dueno-res').innerHTML;
  ok(/Ganancia total/.test(res) && /Del usado al revenderlo/.test(res) && /se cobra recién cuando lo revendés/.test(res) && /Tope \(costo mayorista\)/.test(res),
    'con el PIN: ganancia total, del equipo, del usado (se cobra al revenderlo) y el tope', res);
  run(`CJ.costoEquipo = '1.200.000'; cjActualizar();`);
  ok(/perdés plata/.test(nodo('cj-dueno-res').innerHTML), 'avisa en rojo si se pierde plata');
  run(`CJ.costoEquipo = '700000'; CJ.ajuste = 60; cjActualizar();`);
  ok(/más caro que en el mayorista/.test(nodo('cj-dueno-res').innerHTML), 'y si el usado sale más caro que en el mayorista');
  ctx.OWNER_MODE = false;
  run('CJ.ajuste = 0; cjPintarDueno(); cjActualizar();');
  ok(nodo('cj-dueno').innerHTML === '', 'al bloquear, se borra de la pantalla');
  ok(/_ownerAvisar\(true\)/.test(leer('owner-mode.js')) && /window\.addEventListener\('modo-dueno'/.test(leer('canje-pagina.js')), 'el bloqueo (15 minutos) avisa y la pantalla saca la ganancia sola');
}
