// 📦 Equipos para arreglar: cargar muchos escaneando el IMEI (arreglar-lote.js).
// Alan (07/12): "me ingresaron más de 100 equipos… no quiero ingresar uno por
// uno. Vienen con una etiqueta con el IMEI". El código de barras trae solo el
// IMEI; el modelo sale de la tabla (escaner.js).
const fs = require('fs'), vm = require('vm'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');

const LS = {}, TOASTS = [], BATCH = [];
const els = {};
const el = id => (els[id] = els[id] || { id, innerHTML: '', value: '' });
const ctx = { console, Math, Number, String, Array, Object, JSON, Date, Promise, Set, setTimeout: f => f(),
  localStorage: { getItem: k => (k in LS ? LS[k] : null), setItem: (k, v) => { LS[k] = String(v); }, removeItem: k => { delete LS[k]; } },
  toast: (m, t) => TOASTS.push([t, m]), confirm: () => true,
  document: { getElementById: id => els[id] || null, activeElement: null, head: null },
  ARR_COL: 'equipos_arreglo', ARREGLOS: [{ id: 'x1', activo: true, imei: '111111111111116', marca: 'Moto', modelo: 'G9' }],
  arrNombre: a => [a.marca, a.modelo].filter(Boolean).join(' '), arrVePlata: () => true, arrPintarContador() {},
  _arrModal: html => { el('arrl'); }, _arrEsc: s => String(s == null ? '' : s), arrAbrir() {},
  modeloPorImei: async i => (i.startsWith('35002084') ? { marca: 'Samsung', modelo: 'GALAXY A06' } : null),
  imeiNombreLindo: m => String(m.modelo).replace('GALAXY', 'Galaxy'),
  db: { batch: () => ({ set: (ref, d) => BATCH.push([ref, d]), commit: async () => {} }), collection: c => ({ doc: id => ({ c, id }) }) },
};
vm.createContext(ctx);
const u = leer('utils.js');
vm.runInContext(u.slice(u.indexOf('function imeiDigitos'), u.indexOf('function imeiEstado(')), ctx);
vm.runInContext(leer('arreglar-lote.js'), ctx, { filename: 'arreglar-lote.js' });
const run = c => vm.runInContext(c, ctx);
const imei = base14 => base14 + run(`imeiVerificador('${base14}')`);
const A06a = imei('35002084100001'), A06b = imei('35002084100002'), OTRO = imei('99999999123456'), A06lejos = imei('35002084900001');

(async () => {
console.log('\n1) Sacar los IMEI de lo que se escanea o se pega');
let L = run(`arrlImeisDeTexto(${JSON.stringify(`IMEI1: ${A06a.slice(0, 2)} ${A06a.slice(2, 8)} ${A06a.slice(8)}\n${A06b}\t${OTRO}\nnada que ver 12345\n${A06a}`)})`);
ok(L.join() === [A06a, A06b, OTRO].join(), 'con espacios, varios por renglón, sin repetir y sin lo que no es IMEI', L);
ok(run(`arrlImeisDeTexto('${A06a.slice(0, 14)}')`)[0] === A06a, 'una etiqueta con 14 números (sin el último) también sirve');

console.log('\n2) El IMEI 2 de un doble chip');
ok(run(`arrlPareceImei2('${A06a}', '${A06b}')`) && !run(`arrlPareceImei2('${A06a}', '${A06lejos}')`) && !run(`arrlPareceImei2('${A06a}', '${OTRO}')`),
   'mismo modelo y número muy cercano: puede ser el IMEI 2; lejos u otro modelo, no');

console.log('\n3) Escanear uno atrás del otro');
run('arrLoteAbrir()');
run(`arrlSetComun('falla', 'Cambio de módulo'); arrlSetComun('costo', '$45.000'); arrlSetComun('notas', 'Lote Juan')`);
ok(run(`arrlAgregar('${A06a}')`) === 'ok' && run(`arrlAgregar('${A06a}')`) === 'repetido', 'el mismo IMEI no entra dos veces');
ok(run(`arrlAgregar('111111111111116')`) === 'yaEsta', 'uno que ya está en "Equipos para arreglar" tampoco');
run(`arrlAgregar('${A06b}')`); run(`arrlAgregar('${OTRO}')`);
await new Promise(r => setImmediate(r));
let f = JSON.parse(JSON.stringify(run('_arrl.filas')));
ok(f[0].marca === 'Samsung' && f[0].modelo === 'Galaxy A06', 'marca y modelo salen del IMEI (prolijo)', f[0]);
ok(f[1].quizas2 === true && !f[2].quizas2, 'el segundo IMEI de la caja avisa "¿es el IMEI 2?"');
ok(!f[2].marca && !f[2].modelo, 'si el modelo no está en la tabla, queda para escribirlo');
ok(JSON.parse(LS.tpArrLote).filas.length === 3, 'cada escaneo queda guardado en el aparato (si se cierra la app, no se pierde)');
run('arrlUnir(1)');
f = JSON.parse(JSON.stringify(run('_arrl.filas')));
ok(f.length === 2 && f[0].imei2 === A06b, '"Sí, unir": un solo equipo con sus dos IMEI');

console.log('\n4) Guardar todos juntos');
await run('arrlGuardarTodo()');
ok(BATCH.length === 0 && TOASTS.some(t => /sin modelo/.test(t[1])), 'con un equipo sin modelo no guarda (avisa)');
run(`arrlSet(1, 'marca', 'Xiaomi'); arrlSet(1, 'modelo', 'Redmi 12')`);
await run('arrlGuardarTodo()');
const docs = BATCH.map(b => b[1]);
ok(docs.length === 2 && docs.every(d => d.falla === 'Cambio de módulo' && d.notas === 'Lote Juan' && d.costoCompra === 45000 && d.estado === 'pendiente' && d.activo === true),
   'se guardan los dos con lo común (qué necesitan, lo pagado, la nota)', docs);
ok(docs[0].imei === A06a && docs[0].imei2 === A06b && docs[1].marca === 'Xiaomi' && BATCH.every(b => b[0].c === 'equipos_arreglo'), 'cada uno con su IMEI, en la lista de equipos para arreglar');
ok(!LS.tpArrLote && run('_arrlGuardados.length') === 2 && run('ARREGLOS.length') === 3, 'se borra el borrador y quedan para imprimir las etiquetas');
const sinPlata = JSON.parse(JSON.stringify(run(`arrlDocs({ comun: { costo: '45000' }, filas: [{ imei: '${A06a}', marca: 'S' }] }, 'x', false)`)));
ok(!('costoCompra' in sinPlata[0]) && sinPlata[0].falla === 'Revisar', 'un empleado no guarda lo pagado; sin "qué necesita" va "Revisar"');

console.log('\n5) Enganchado');
const eqa = leer('equipos-arreglar.js'), idx = leer('index.html'), al = leer('arreglar-lote.js');
ok(/onclick="arrLoteAbrir\(\)">📦 Cargar varios \(escaneando\)/.test(eqa) && /arrlBorradorPendiente\(\)/.test(eqa), 'botón "📦 Cargar varios" y aviso si quedó una tanda sin guardar');
ok(/<script defer src="arreglar-lote\.js"><\/script>/.test(idx), 'cargado en la pantalla');
ok(/continuo: true/.test(al) && /onkeydown="_arrlTecla\(event\)" onpaste="_arrlPegado\(\)"/.test(al), 'cámara que no se cierra, pistola (Enter) y pegar una lista');
ok(/for \(let i = 0; i < conId\.length; i \+= 450\)/.test(al), 'de a 450 por tanda (Firestore acepta 500)');

console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
process.exit(fails ? 1 : 0);
})();
