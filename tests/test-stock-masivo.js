// ☑️ Borrar y modificar equipos de a muchos (stock-extras.js), y llegar ahí
// desde el control de stock (control-equipos.js). Alan (18/12): "estoy
// haciendo un control de stock de los equipos que tengo para vender.
// Necesito una forma de después hacer un borrado o modificación de forma
// masiva".
const fs = require('fs'), vm = require('vm'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');

const els = {};
const nuevoEl = id => ({ id, value: '', innerHTML: '', textContent: '', disabled: false,
  classList: { add() {}, remove() {}, toggle() {} }, addEventListener() {}, focus() {}, remove() { delete els[this.id]; } });
const el = id => (els[id] = els[id] || nuevoEl(id));
const TOASTS = [], BORRADOS = [], UPDATES = [], MOVS = [], FOTOS = [], LLAMADAS = [];
let CONFIRMS = [], PROMPT = null, FRENAR = false, ROMPER = false;
const ctx = {
  console, Math, Number, String, Array, Object, JSON, Date, Set, Promise, isNaN, parseInt, parseFloat, setTimeout: () => 0,
  esc: s => String(s == null ? '' : s),
  toast: (m, t) => TOASTS.push([m, t]),
  confirm: m => { CONFIRMS.push(m); return true; },
  prompt: m => { CONFIRMS.push(m); return PROMPT; },
  marcaCanon: m => /iphone|apple/i.test(m || '') ? 'iPhone' : String(m || '').replace(/^./, c => c.toUpperCase()),
  tpFrenar: (p, q) => { LLAMADAS.push(['frenar', p]); return FRENAR; },
  tpFirma: () => ({ cargadoPor: 'Alan' }),
  render: () => LLAMADAS.push(['render']),
  switchSection: s => LLAMADAS.push(['seccion', s]),
  movStock: m => MOVS.push(m),
  catBorrarFotosDe: p => FOTOS.push(p.id),
  dolarBlue: 1500,
  document: {
    // Los del control (ce-…) y el contador de la barra existen siempre en la página
    getElementById: id => (id.startsWith('ce-') && id !== 'ce-fin') || id === 'batch-count' || id === 'batch-solo' ? el(id) : (els[id] || null),
    querySelector: () => null, querySelectorAll: () => [],
    createElement: () => nuevoEl(''),
    body: { classList: { add() {}, remove() {} }, appendChild: n => { els['__ult'] = n; if (n.id) els[n.id] = n; } },
    head: { appendChild() {} },
  },
  firebase: { firestore: { FieldValue: { delete: () => '__BORRAR__' } } },
  db: {
    collection: c => ({ doc: id => ({ _c: c, _id: id, set: () => Promise.resolve(), onSnapshot: () => () => {}, get: () => Promise.resolve({ exists: false }) }) }),
    batch: () => {
      const ops = [];
      return {
        delete: r => ops.push(['del', r]),
        update: (r, d) => ops.push(['upd', r, d]),
        set: () => {},
        commit: () => {
          if (ROMPER) return Promise.reject({ code: 'permission-denied' });
          ops.forEach(o => o[0] === 'del' ? BORRADOS.push(o[1]._id) : UPDATES.push({ id: o[1]._id, d: o[2] }));
          return Promise.resolve();
        },
      };
    },
  },
};
ctx.STOCK = [
  { id: 'a', marca: 'Iphone', modelo: '13', almacenamiento: '128GB', estado: 'Usado', imei: '356000000012345', ubicacion: 'Exhibición', precio: 900000, notas: 'rayita' },
  { id: 'b', marca: 'samsung', modelo: 'A54', estado: 'Nuevo', imei: '356111111167890', ubicacion: 'Depósito', precio: 500000, moneda: 'usd', precioUSD: 350 },
  { id: 'c', marca: 'Motorola', modelo: 'G32', estado: 'Usado', imei: '356222222200001', precio: 200000, garantiaMeses: 3 },
  { id: 'd', marca: 'iPhone', modelo: '11', estado: 'Usado', vendido: true, precio: 400000 },
  { id: 'e', marca: 'Apple', modelo: 'iPhone 12', estado: 'Usado', reservado: true, ubicacion: 'Exhibición', precio: 700000 },
  { id: 'f', marca: 'Xiaomi', modelo: 'Redmi 13', estado: 'Nuevo', precio: 300000 },
];
vm.createContext(ctx);
vm.runInContext(leer('stock-extras.js'), ctx, { filename: 'stock-extras.js' });
vm.runInContext(leer('control-equipos.js'), ctx, { filename: 'control-equipos.js' });
const run = c => vm.runInContext(c, ctx);
const sel = ids => { ctx.enterBatchMode(); ids.forEach(id => ctx.toggleBatchSelection(id)); };
const limpiar = () => { TOASTS.length = BORRADOS.length = UPDATES.length = MOVS.length = FOTOS.length = LLAMADAS.length = 0; CONFIRMS = []; PROMPT = null; FRENAR = false; ROMPER = false; };

(async () => {
  console.log('\n1) La barra de "Seleccionar varios" tiene Modificar y Eliminar');
  const idx = leer('index.html');
  const barra = idx.slice(idx.indexOf('id="batch-toolbar"'), idx.indexOf('id="batch-toolbar"') + 2000);
  ok(/onclick="batchModificar\(\)">✏️ Modificar/.test(barra), '✏️ Modificar');
  ok(/req-borrar" onclick="batchEliminar\(\)">🗑️ Eliminar/.test(barra), '🗑️ Eliminar (escondido para el empleado sin permiso de borrar)');
  ok(/id="batch-solo" onclick="batchSoloElegidos\(\)"/.test(barra), '👁 Solo elegidos');
  ok(/batchOcultar\(p\)\) return false;/.test(leer('app.js')), 'la lista del stock respeta "Solo elegidos"');

  console.log('\n2) 🗑️ Eliminar varios');
  limpiar(); sel(['a', 'c']);
  await ctx.batchEliminar();
  ok(LLAMADAS.some(x => x[0] === 'frenar' && x[1] === 'borrar'), 'pide el permiso de borrar (como el Eliminar de la ficha)');
  ok(/Eliminar 2 equipos/.test(CONFIRMS[0]) && /iPhone 13 128GB · IMEI …12345/.test(CONFIRMS[0]) && /Motorola G32/.test(CONFIRMS[0]), 'pregunta con la lista de lo que borra', CONFIRMS[0]);
  ok(CONFIRMS.length === 1, 'con pocos, una sola pregunta');
  ok(BORRADOS.join() === 'a,c', 'borra esos dos del stock', BORRADOS);
  ok(MOVS.length === 2 && MOVS.every(m => m.motivo === 'baja' && m.cant === -1 && m.tipo === 'equipo') && /de a varios/.test(MOVS[0].detalle), 'queda anotado en 📜 Movimientos de stock (baja)', MOVS);
  ok(FOTOS.join() === 'a,c', 'y se borran sus fotos');
  ok(!run('_batchMode'), 'sale de la selección');

  limpiar(); FRENAR = true; sel(['a']);
  await ctx.batchEliminar();
  ok(!BORRADOS.length && !CONFIRMS.length, 'sin permiso de borrar, no borra nada');

  limpiar(); sel(['a', 'b', 'c', 'd', 'e']); PROMPT = '4';
  await ctx.batchEliminar();
  ok(/escribí cuántos/.test(CONFIRMS[1]) && !BORRADOS.length && /no coincide/.test(TOASTS.pop()[0]), 'de a 5 o más pide escribir cuántos son; si no coincide, no borra');
  ok(/1 figura VENDIDO: se borra del stock, la venta en la caja no se toca/.test(CONFIRMS[0]) && /1 está RESERVADO/.test(CONFIRMS[0]), 'avisa de los vendidos y los reservados', CONFIRMS[0]);
  CONFIRMS = []; PROMPT = '5';
  await ctx.batchEliminar();
  ok(BORRADOS.length === 5, 'escribiendo 5, borra los 5');
  ok(MOVS.find(m => m.id === 'd').cant === 0, 'el vendido ya no estaba en stock: no resta');

  limpiar(); ROMPER = true; sel(['f']);
  await ctx.batchEliminar();
  ok(!BORRADOS.length && /no tiene permiso para borrar/.test(TOASTS.pop()[0]) && run('_batchMode'), 'si Firebase no deja, lo dice y la selección queda');

  console.log('\n3) ✏️ Modificar varios: qué le escribe a cada uno');
  const [A, B, C, D] = ctx.STOCK;
  const J = o => JSON.stringify(o);
  ok(J(ctx.batchCambios(A, { estado: 'Reacondicionado' }, 1500)) === '{"estado":"Reacondicionado"}', 'el estado');
  ok(J(ctx.batchCambios(A, { estado: 'Usado' }, 1500)) === '{}', 'si ya era así, nada');
  ok(J(ctx.batchCambios(A, { ubic: 'deposito' }, 1500)) === '{"ubicacion":"Depósito"}' && J(ctx.batchCambios(A, { ubic: 'ninguna' }, 1500)) === '{"ubicacion":""}', 'dónde está (y sin ubicación)');
  ok(J(ctx.batchCambios(A, { precio: '850000', moneda: 'ars' }, 1500)) === '{"precio":850000,"moneda":"ars"}', 'precio en pesos');
  ok(J(ctx.batchCambios(B, { precio: '850000', moneda: 'ars' }, 1500)) === '{"precio":850000,"moneda":"ars","precioUSD":null}', 'si estaba en dólares y lo pasás a pesos, se borra el precio en u$');
  ok(J(ctx.batchCambios(A, { precio: '400', moneda: 'usd' }, 1500)) === '{"precioUSD":400,"moneda":"usd","precio":600000}', 'precio en u$ (con el pesos al dólar del día)');
  ok(J(ctx.batchCambios(D, { precio: '1', moneda: 'ars' }, 1500)) === '{}', 'a un vendido no se le cambia el precio');
  ok(J(ctx.batchCambios(C, { garantia: '0' }, 1500)) === '{"garantiaMeses":null}' && J(ctx.batchCambios(A, { garantia: '6' }, 1500)) === '{"garantiaMeses":6}', 'garantía (0 = sacarla)');
  ok(J(ctx.batchCambios(A, { nota: 'controlado 18/12' }, 1500)) === '{"notas":"rayita · controlado 18/12"}' && J(ctx.batchCambios(C, { nota: 'x' }, 1500)) === '{"notas":"x"}', 'la nota se suma a la que ya tenía');

  console.log('\n4) ✏️ Modificar varios: el cuadro');
  limpiar(); sel(['a', 'b', 'd']);
  ctx.batchModificar();
  ok(LLAMADAS.some(x => x[0] === 'frenar' && x[1] === 'stock'), 'pide el permiso de stock');
  const h = els['bm-modal'].innerHTML;
  ok(/Modificar 3 equipos/.test(h) && /id="bm-estado"/.test(h) && /id="bm-ubic"/.test(h) && /id="bm-precio"/.test(h) && /id="bm-garantia"/.test(h) && /id="bm-nota"/.test(h), 'estado, dónde, precio, garantía y nota');
  ok((h.match(/No cambiar/g) || []).length >= 4, 'todo arranca en "No cambiar"');
  await ctx.batchModificarGuardar();
  ok(/No elegiste nada/.test(TOASTS.pop()[0]) && !UPDATES.length, 'sin elegir nada, no guarda');
  el('bm-ubic').value = 'deposito'; el('bm-precio').value = '777000'; el('bm-moneda').value = 'ars';
  await ctx.batchModificarGuardar();
  ok(/Cambiar 3 equipos/.test(CONFIRMS[0]) && /dónde → Depósito/.test(CONFIRMS[0]) && /precio → \$777\.000/.test(CONFIRMS[0]) && /1 vendido: a esos no se les cambia el precio/.test(CONFIRMS[0]), 'confirma qué cambia y avisa del vendido', CONFIRMS[0]);
  const U = Object.fromEntries(UPDATES.map(u => [u.id, u.d]));
  ok(U.a && U.a.ubicacion === 'Depósito' && U.a.precio === 777000, 'al primero: dónde y precio', U.a);
  ok(U.b && !('ubicacion' in U.b) && U.b.precio === 777000 && U.b.precioUSD === '__BORRAR__', 'al que ya estaba en Depósito no le toca eso; el u$ viejo se borra', U.b);
  ok(U.d && U.d.ubicacion === 'Depósito' && !('precio' in U.d), 'al vendido solo la ubicación', U.d);
  ok(!els['bm-modal'] && !run('_batchMode') && /3 equipos modificados/.test(TOASTS.pop()[0]), 'cierra y avisa');

  console.log('\n5) Desde el control de stock: "☑️ Borrar o modificar los que faltan"');
  limpiar();
  ctx.ceAbrir();
  ctx.ceMarcar('c', 'falta'); ctx.ceMarcar('f', 'falta'); ctx.ceMarcar('a', 'ok');
  ctx.ceFiltro('ver', 'falta');
  ok(/Borrar o modificar los que faltan \(2\)/.test(els['ce-sel'].textContent), 'con el filtro ❌ Faltan, el botón dice cuántos', els['ce-sel'].textContent);
  const n = ctx.ceSeleccionarEnStock();
  ok(n === 2 && run('_batchMode') && [...run('_batchSelected')].sort().join() === 'c,f', 'entra a "Seleccionar varios" del Stock con esos dos marcados');
  ok(LLAMADAS.some(x => x[0] === 'seccion' && x[1] === 'stock'), 'va a la pantalla de Stock');
  ok(run('_batchSoloSel') && ctx.batchOcultar(ctx.STOCK[0]) && !ctx.batchOcultar(ctx.STOCK[2]), 'con "👁 Solo elegidos" puesto: se ven nada más los que faltan');
  ok(/2 seleccionados · del control de stock/.test(els['batch-count'].textContent) && /Ver todos/.test(els['batch-solo'].textContent), 'arriba dice que vienen del control', els['batch-count'].textContent);
  ok(/2 elegidos: tocá ✏️ o 🗑️ arriba/.test(TOASTS.pop()[0]), 'y le dice qué tocar');
  ctx.batchSoloElegidos();
  ok(!ctx.batchOcultar(ctx.STOCK[0]), '"👁 Ver todos" vuelve a mostrar todo');
  PROMPT = null;
  await ctx.batchEliminar();
  ok(BORRADOS.join() === 'c,f' && /después del control de stock/.test(MOVS[0].detalle), 'el borrado queda anotado como "después del control de stock"', MOVS[0]);
  ok(!run('_batchSoloSel') && !run('_batchOrigen'), 'al salir se limpia');
  const ce = leer('control-equipos.js');
  ok(/_ceMostrarResumen\(texto, hist\.faltan\.map\(f => f\.id\)\)/.test(ce) && /Borrar o modificar los que faltan \(\$\{faltanIds\.length\}\)/.test(ce), 'al terminar el control, el resumen también ofrece borrar o modificar los que faltaron');

  console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
  process.exit(fails ? 1 : 0);
})();
