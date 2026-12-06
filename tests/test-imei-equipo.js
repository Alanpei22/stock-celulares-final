// 📱 Qué equipo es según el IMEI, también tipeando o pegando. Alan (06/12):
// "hay una página donde ponés el IMEI y figura el modelo exacto, ¿podemos
// hacer algo con eso?". La tabla ya existía (vendor/tac.json) pero solo se
// usaba al escanear con la cámara. Ahora: con 15 dígitos que cierran, abajo
// del IMEI dice qué equipo es, completa marca/modelo si están vacíos y avisa
// si lo cargado es otro equipo (en un canje, puede ser un IMEI ajeno o piezas
// cambiadas). Mismos IMEI que en la tabla de verdad.
const fs = require('fs'), vm = require('vm'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');
const TABLA = JSON.parse(leer('vendor/tac.json'));

const els = {}, ESCUCHAS = [];
const mk = id => els[id] = { id, value: '', textContent: '', className: '', dispatchEvent() { return true; }, focus() {}, addEventListener() {},
  classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
  insertAdjacentElement(_, el) { if (el.id) els[el.id] = el; } };
['fi-imei', 'fi-marca', 'fi-modelo', 'cj-imei', 'cj-marca', 'cj-modelo', 've-imei', 've-marca', 've-modelo'].forEach(mk);
const TOASTS = [];
const ctx = { console, Date, Math, JSON, Promise, String, Number, Array, Object, Set,
  setInterval: () => 1, clearInterval() {}, setTimeout: f => { f(); return 0; }, clearTimeout() {},
  document: { hidden: false, getElementById: id => els[id] || null, createElement: () => mk('tmp' + Math.random()), addEventListener: (t, f) => ESCUCHAS.push([t, f]), body: { style: {} } },
  navigator: {}, window: { isSecureContext: true }, Event: class { constructor(t) { this.type = t; } },
  toast: (m, t) => TOASTS.push([t, m]), fetch: async () => ({ json: async () => TABLA }) };
ctx.globalThis = ctx; ctx.self = ctx;
vm.createContext(ctx);
const u = leer('utils.js');
vm.runInContext(u.slice(u.indexOf('function imeiDigitos')), ctx, { filename: 'utils.js (imei)' });
vm.runInContext(leer('escaner.js'), ctx, { filename: 'escaner.js' });
const run = c => vm.runInContext(c, ctx);

// Un IMEI válido armado sobre el TAC de un modelo de la tabla
const tacDeModelo = nombre => { const i = TABLA.m.indexOf(nombre); return Object.keys(TABLA.t).find(t => TABLA.t[t] === i); };
const imeiDe = nombre => { const base = (tacDeModelo(nombre) + '000000').slice(0, 14); return base + run(`imeiVerificador('${base}')`); };
const I13 = imeiDe('Apple|IPHONE 13'), I13P = imeiDe('Apple|IPHONE 13 PRO'), IA06 = imeiDe('Samsung|GALAXY A06'), IG15 = imeiDe('Motorola|MOTO G15');
const tipear = async (id, v) => { els[id].value = v; const f = ESCUCHAS.find(e => e[0] === 'input')[1]; f({ target: els[id] }); await new Promise(r => setImmediate(r)); await new Promise(r => setImmediate(r)); };

(async () => {
console.log('\n1) ¿Es el mismo equipo?');
const co = (cargado, segun) => run(`imeiCoincide(${JSON.stringify(cargado)}, ${JSON.stringify(segun)})`);
ok(co({ marca: 'Samsung', modelo: 'A06' }, { marca: 'Samsung', modelo: 'GALAXY A06 5G' }) === true, '"A06" = "GALAXY A06 5G" (como lo escribís vos)');
ok(co({ marca: 'Samsung', modelo: 'A52 128GB 6GB RAM' }, { marca: 'Samsung', modelo: 'GALAXY A52' }) === true, 'la capacidad y la RAM no cuentan');
ok(co({ marca: 'Apple', modelo: 'iPhone 13' }, { marca: 'Apple', modelo: 'IPHONE 13 PRO' }) === false, '"iPhone 13" contra un 13 PRO: avisa');
ok(co({ marca: 'Apple', modelo: '13 Pro Max' }, { marca: 'Apple', modelo: 'IPHONE 13' }) === false, '"13 Pro Max" contra un 13 común: avisa');
ok(co({ marca: 'Apple', modelo: 'iPhone 16' }, { marca: 'Apple', modelo: 'IPHONE 16' }) === true, '"iPhone 16" = IPHONE 16 (el 16 no se confunde con 16 GB)');
ok(co({ marca: 'Samsung', modelo: 'A16' }, { marca: 'Motorola', modelo: 'MOTO G15' }) === false, 'otra marca: avisa');
ok(co({ marca: '', modelo: '' }, { marca: 'Samsung', modelo: 'GALAXY A06' }) === null, 'sin nada cargado: no hay con qué comparar');
ok(run(`imeiNombreLindo({ marca: 'Samsung', modelo: 'GALAXY A06 5G' })`) === 'Samsung Galaxy A06 5G', 'el nombre se muestra prolijo');

console.log('\n2) Tipeando el IMEI (antes solo andaba con la cámara)');
await tipear('fi-imei', I13P);
ok(els['fi-marca'].value === 'Apple' && els['fi-modelo'].value === 'IPHONE 13 PRO', 'completa marca y modelo vacíos', [els['fi-marca'].value, els['fi-modelo'].value]);
ok(els['fi-imei-equipo'].textContent === '📱 Según el IMEI: Apple iPhone 13 Pro', 'y abajo del IMEI dice qué equipo es', els['fi-imei-equipo'].textContent);
await tipear('fi-imei', I13P.slice(0, 10));
ok(els['fi-imei-equipo'].textContent === '', 'si se borra el IMEI, el cartel se va');

console.log('\n3) 🔄 Canje: lo cargado no coincide con el IMEI');
els['cj-marca'].value = 'Apple'; els['cj-modelo'].value = '13 Pro';
await tipear('cj-imei', I13);
ok(els['cj-modelo'].value === '13 Pro', 'no pisa lo que escribiste');
ok(/⚠️ Según el IMEI es un Apple iPhone 13,/.test(els['cj-imei-equipo'].textContent) && /piezas cambiadas/.test(els['cj-imei-equipo'].textContent) && /imei-equipo--ojo/.test(els['cj-imei-equipo'].className),
   'avisa: ¿es el IMEI de este equipo? (puede tener piezas cambiadas)', els['cj-imei-equipo'].textContent);
els['cj-modelo'].value = 'iPhone 13';
ESCUCHAS.find(e => e[0] === 'input')[1]({ target: els['cj-modelo'] });
ok(/📱 Según el IMEI/.test(els['cj-imei-equipo'].textContent), 'al corregir el modelo, el aviso se va solo');

console.log('\n4) En la caja → Vender equipo');
await tipear('ve-imei', IG15);
ok(els['ve-marca'].value === 'Motorola' && /G15/.test(els['ve-modelo'].value), 'también completa', [els['ve-marca'].value, els['ve-modelo'].value]);
await tipear('ve-imei', IA06.slice(0, 14) + ((+IA06[14] + 1) % 10));
ok(!els['ve-imei-equipo'].textContent, 'un IMEI que no cierra (mal tipeado) no busca nada');

console.log('\n5) Enganchado');
const esc = leer('escaner.js');
ok(/'ve-imei':\s*\{ marca: 've-marca'/.test(esc) && /'cj-imei':\s*\{ marca: 'cj-marca',\s+modelo: 'cj-modelo', canje: true \}/.test(esc), 'caja y canje en la lista de campos');
ok(/if \(_CAMPOS_EQUIPO\[inputId\] && !campos\) imeiRevisar\(inputId\);/.test(esc), 'al escanear con la cámara pasa por el mismo camino (y pinta el cartel)');
ok(/\.imei-equipo--ojo \{/.test(leer('style.css')), 'estilos del cartel');
const eqa = leer('equipos-arreglar.js');
ok(/'eqa-imei':\s*\{ marca: 'eqa-marca',\s+modelo: 'eqa-modelo' \}/.test(esc) && /imeiWatch\('eqa-imei'\)/.test(eqa) && /imeiBotonCam\('eqa-imei'\)/.test(eqa) && /if \(a && a\.imei && typeof imeiRevisar === 'function'\) imeiRevisar\('eqa-imei'\)/.test(eqa),
   '🛠️ Equipos para arreglar: 📷, IMEI válido y "Según el IMEI" (al editar uno con IMEI, lo muestra)');

console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
process.exit(fails ? 1 : 0);
})();
