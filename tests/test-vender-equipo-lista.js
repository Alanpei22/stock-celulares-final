// 📱 Caja → "Vender equipo · 🔄 canje": la lista para elegir el equipo.
// Alan (04/12): "en vender equipo desde la caja no cargan los equipos y el
// diseño está feo". Desde el 06/08 (cupo de Firebase) la caja pide el stock
// recién al abrir un cobro (＋ Ingreso): "Vender equipo" no lo pedía y, si no
// se había abierto un cobro antes, la lista salía vacía. Además mostraba
// como mucho 20 equipos sin avisar.
const fs = require('fs'), vm = require('vm'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');
const cj = leer('caja.js');
const desde = (ini, fin) => cj.slice(cj.indexOf(ini), cj.indexOf(fin, cj.indexOf(ini) + 1));

const els = {};
const el = id => (els[id] = els[id] || { id, value: '', innerHTML: '', classList: { _h: id === 'comprobante-modal' || id === 'planform-modal', add(c) { if (c === 'hidden') this._h = true; }, remove(c) { if (c === 'hidden') this._h = false; }, contains(c) { return c === 'hidden' && this._h; } }, focus() {} });
let SNAP = null, ESCUCHAS = 0;
const ctx = { console, Math, Number, String, Array, Object, JSON, setTimeout: () => 0,
  esc: s => String(s == null ? '' : s).replace(/</g, '&lt;'),
  document: { getElementById: el },
  db: { collection: () => ({ where: () => ({ onSnapshot: (cb, err) => { ESCUCHAS++; SNAP = { cb, err }; return () => {}; } }) }) } };
vm.createContext(ctx);
vm.runInContext('let CAJA_STOCK = []; let _cajaStockListener = null; let _cajaStockEstado = "";\n'
  + desde('function listenCajaStock()', 'function listenCajaRepairs()')
  + desde('function _comprobanteRepintar()', 'function _abrirComprobante('), ctx, { filename: 'caja.js' });
const run = c => vm.runInContext(c, ctx);
const lista = () => els['comprobante-list'].innerHTML;

console.log('\n1) Al abrir "Vender equipo" se piden los equipos');
run('openComprobanteModal()');
ok(ESCUCHAS === 1, 'abrir la lista pide el stock (antes solo lo pedía el cobro)');
ok(/Cargando los equipos/.test(lista()), 'mientras llegan dice "Cargando…" (antes: "No hay equipos en stock")', lista());
const eq = (id, marca, modelo, x) => ({ id, data: () => Object.assign({ marca, modelo, vendido: false, precio: 100000 }, x) });
SNAP.cb({ docs: [eq('a', 'Samsung', 'A54', { fotos: ['https://x/f.webp'] }), eq('b', 'Apple', 'iPhone 13', { reservado: true, origen: 'canje' }), eq('c', 'Motorola', 'G32')] });
ok(/3 equipos en stock/.test(lista()) && /iPhone 13/.test(lista()), 'cuando llegan, la lista se repinta sola', lista().slice(0, 200));
ok(lista().indexOf('iPhone 13') < lista().indexOf('G32') && lista().indexOf('G32') < lista().indexOf('A54'), 'ordenados por marca y modelo');
ok(/<img class="comprobante-item-foto" src="https:\/\/x\/f\.webp"/.test(lista()), 'con la foto del equipo si tiene');
ok(/🔖 Reservado/.test(lista()) && /🔄 Canje/.test(lista()), 'marca los reservados y los que entraron por canje');
run('openComprobanteModal()');
ok(ESCUCHAS === 1, 'abrirla otra vez no vuelve a leer el stock (cupo de Firebase)');

console.log('\n2) Más de 60, buscar y error');
SNAP.cb({ docs: Array.from({ length: 75 }, (_, i) => eq('x' + i, 'Moto', 'G' + String(i).padStart(2, '0'))) });
ok(/75 equipos en stock/.test(lista()) && /…y 15 más: escribí arriba/.test(lista()), 'con muchos equipos avisa que hay más (antes cortaba en 20 sin decir nada)');
els['comprobante-search'].value = 'g07';
run('_renderComprobanteList()');
ok(/1 de 75 equipos/.test(lista()) && /G07/.test(lista()), 'el buscador los encuentra');
els['comprobante-search'].value = '';
run('CAJA_STOCK = []; _cajaStockEstado = ""');
SNAP.err(new Error('offline'));
ok(/No se pudieron traer los equipos/.test(lista()), 'sin conexión, lo dice (no "No hay equipos")');

console.log('\n3) El diseño');
const css = leer('caja.css'), html = leer('caja.html');
ok(/#comprobante-search \{ flex: 1;/.test(css), 'la casilla de búsqueda ocupa la barra (antes era un recuadrito)');
ok(/\.comprobante-item-foto \{ width: 52px;/.test(css) && /id="comprobante-modal" class="arqueo-modal hidden" style="max-width:520px"/.test(html), 'foto de cada equipo y ventana más ancha en la compu');

console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
process.exit(fails ? 1 : 0);
