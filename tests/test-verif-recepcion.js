// ✅ Al recibirlo (Alan, 11/12): "hay cosas que teníamos que poner a mano,
// prefiero ponerlas ya en el programa y que quede marcado en la hoja. Por
// ejemplo, si el equipo prende, si carga, si entró con bandeja SIM".
const fs = require('fs'), vm = require('vm'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');
const rep = leer('repairs.js'), idx = leer('index.html');

console.log('\n1) En el formulario');
const els = { 'rep-verif': { innerHTML: '' } };
const fctx = { console, Object, document: { getElementById: id => els[id] || null } };
vm.createContext(fctx);
vm.runInContext(rep.slice(rep.indexOf('const REP_VERIF'), rep.indexOf('function resetChecklist')), fctx);
const run = c => vm.runInContext(c, fctx);
run('loadVerif({})');
ok((els['rep-verif'].innerHTML.match(/class="rv-fila"/g) || []).length === 6, 'seis renglones con Sí / No', els['rep-verif'].innerHTML.length);
ok(/Prende/.test(els['rep-verif'].innerHTML) && /Carga/.test(els['rep-verif'].innerHTML) && /Trae bandeja SIM/.test(els['rep-verif'].innerHTML), 'prende, carga, bandeja SIM…');
run("repVerifSet('enciende','si'); repVerifSet('carga','no'); repVerifSet('chip','si'); repVerifSet('chip','si')");
ok(JSON.stringify(run('readVerif()')) === '{"enciende":"si","carga":"no"}', 'se marca Sí o No; tocar de nuevo lo deja sin marcar', run('readVerif()'));
ok(/rv-btn on si/.test(els['rep-verif'].innerHTML) && /rv-btn on no/.test(els['rep-verif'].innerHTML), 'se ve cuál está marcado');
run("loadVerif({ bandeja: 'no' })");
ok(JSON.stringify(run('readVerif()')) === '{"bandeja":"no"}', 'al editar una orden, aparece lo que se había marcado');
ok(/id="rep-verif"/.test(idx) && idx.indexOf('id="rep-verif"') < idx.indexOf('data-rstep="2"'), 'está en el paso 1, a la vista (junto a los accesorios), no plegado');
ok((rep.match(/checklist, verif,/g) || []).length === 2, 'se guarda al crear y al editar');
ok(/loadVerif\(r\.verif\)/.test(rep) && /loadVerif\(\{\}\)/.test(rep), 'se carga al editar y se limpia en un ingreso nuevo');

console.log('\n2) En la hoja');
const ctx = { console, Date, Math, JSON, Number, String, Array, Object, TextEncoder, window: { _DAKI_NAME: 'TechPoint' }, location: { origin: 'https://x' }, BIZ_DATA: {} };
vm.createContext(ctx);
for (const f of ['qr.js', 'seguimiento.js', 'print.js']) vm.runInContext(leer(f), ctx, { filename: f });
ctx.R = { nOrden: 1, nombre: 'Ana', marca: 'Moto', modelo: 'G', arreglo: 'x', monto: 1, verif: { enciende: 'si', funciones: 'no', mojado: 'no' } };
const hoja = vm.runInContext('_buildA5(R, "original")', ctx);
const fila = t => (hoja.match(new RegExp('<span class="vf-l">' + t + '</span><span class="vf-b">(.*?)</span></div>')) || [])[1] || '';
ok(/bx--on">✕<\/i>SÍ<i class="bx">/.test(fila('Prende \\(se vio encendido\\)')), 'Prende: Sí marcado', fila('Prende \\(se vio encendido\\)'));
ok(/<i class="bx"><\/i>SÍ<i class="bx bx--on">✕<\/i>NO/.test(fila('Se probaron funciones')), 'Se probaron funciones: No marcado');
ok(!/bx--on/.test(fila('Carga')) && fila('Carga') !== '', 'lo que no se marcó sale en blanco, para completar a mano');
ctx.V = { nOrden: 2, nombre: 'B', marca: 'X', modelo: 'Y', arreglo: 'z', monto: 1 };
ok(!/class="bx bx--on"/.test(vm.runInContext('_buildA5(V, "original")', ctx)) && /Trae bandeja porta SIM/.test(vm.runInContext('_buildA5(V, "original")', ctx)), 'las órdenes viejas salen como antes: todo en blanco');
ok(/class="bx bx--on">✕/.test(vm.runInContext('_buildA5(R, "copia")', ctx)), 'también en la copia del local');

console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
process.exit(fails ? 1 : 0);
