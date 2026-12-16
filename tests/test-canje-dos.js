// 🔄 Canje por DOS equipos en la venta de la caja (y en "Registrar venta"
// del Stock, que usa el mismo formulario de canje.js). Alan (16/12): "el
// tema del canje por dos equipos, necesito que esté en la caja en la parte
// de canje", y el comprobante con los dos (modelo e IMEI, sin el valor).
const fs = require('fs'), vm = require('vm'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');

// ── DOM de mentira: los campos del formulario del canje ──
const els = {};
const nodo = id => els[id] || (els[id] = { id, value: '', checked: false, innerHTML: '', textContent: '',
  classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); },
    toggle(c, f) { (f === undefined ? !this._s.has(c) : f) ? this._s.add(c) : this._s.delete(c); }, contains(c) { return this._s.has(c); } },
  focus() {}, addEventListener() {} });
['cj-imei', 'cj-marca', 'cj-modelo', 'cj-cap', 'cj-bat', 'cj-estetico', 'cj-color', 'cj-valor', 'cj-destino', 'cj-falla',
 'cj-chk-imei', 'cj-chk-cuentas', 'cj-sug', 'cj-tot', 'cj-cli', 'cj-usados', 'cj-sub', 'cj-falla-wrap', 've-precio'].forEach(nodo);
els['cj-estetico'].value = 'A'; els['cj-destino'].value = 'stock';

const ESCRITO = {};
const db = { collection: col => ({ doc: id => ({ set: async d => { ESCRITO[col + '/' + id] = d; } }) }) };
const ctx = { console, Math, Number, String, Array, Object, JSON, Date, parseInt, parseFloat, Set, Promise, setTimeout: () => 0,
  localStorage: { getItem: () => null, setItem() {} },
  document: { getElementById: id => els[id] || null, createElement: () => nodo('tmp'), head: { appendChild() {} } },
  confirm: () => true, toast() {}, db, getDeviceId: () => 'dev' };
vm.createContext(ctx);
vm.runInContext(leer('canje.js'), ctx, { filename: 'canje.js' });
const run = c => vm.runInContext(c, ctx);
const llenar = o => Object.keys(o).forEach(k => { if (typeof o[k] === 'boolean') els[k].checked = o[k]; else els[k].value = String(o[k]); });

console.log('\n1) Cargar dos usados en el mismo formulario');
run('_canjeOn = true; _cjSlots = [{}]; _cjAct = 0; canjeRecalcular();');
ok(/Deja otro usado más/.test(els['cj-usados'].innerHTML), 'con uno: botón "＋ Deja otro usado más"');
llenar({ 'cj-imei': '490154203237518', 'cj-marca': 'Apple', 'cj-modelo': 'iPhone 11', 'cj-cap': '128GB', 'cj-valor': '300000', 'cj-chk-imei': true, 'cj-chk-cuentas': true });
let c = run('canjeLeer()');
ok(c.valor === 300000 && !c.usados && c.modelo === 'iPhone 11', 'con UN usado, canjeLeer devuelve lo de siempre (sin cambios para la caja)', c);
run('canjeOtroUsado()');
ok(els['cj-imei'].value === '' && els['cj-modelo'].value === '' && els['cj-valor'].value === '' && els['cj-chk-imei'].checked === false && els['cj-estetico'].value === 'A',
  'al sumar el segundo, el formulario queda en blanco para cargarlo');
ok(/Usado 1: Apple iPhone 11 128GB/.test(els['cj-usados'].innerHTML) && /Quitar usado 2/.test(els['cj-usados'].innerHTML) && !/Deja otro usado más/.test(els['cj-usados'].innerHTML),
  'arriba se ve cuál es cuál, se puede quitar, y no se pueden más de dos', els['cj-usados'].innerHTML);
ok(els['cj-sub'].textContent === 'Los 2 equipos que deja en parte de pago', 'el título dice que son dos');
llenar({ 'cj-imei': '356938035643809', 'cj-marca': 'Samsung', 'cj-modelo': 'A12', 'cj-valor': '80000', 'cj-destino': 'arreglo', 'cj-falla': 'batería', 'cj-chk-imei': true, 'cj-chk-cuentas': true });
run('canjeVerUsado(0)');
ok(els['cj-modelo'].value === 'iPhone 11' && els['cj-valor'].value === '300000' && els['cj-chk-imei'].checked, 'al volver al usado 1 aparecen sus datos');
run('canjeVerUsado(1)');
ok(els['cj-modelo'].value === 'A12' && els['cj-destino'].value === 'arreglo' && els['cj-falla'].value === 'batería', 'y al 2, los suyos');

console.log('\n2) Lo que lee la venta');
c = run('canjeLeer()');
ok(c.valor === 380000 && c.usados.length === 2, 'el valor es la suma de los dos ($300.000 + $80.000)', c.valor);
ok(c.imeiOk === true && c.cuentasOk === true, 'controles: tienen que estar tildados en los dos');
ok(run('canjeNombre(canjeLeer())') === 'Apple iPhone 11 128GB + Samsung A12', 'el nombre los junta (caja, Telegram)');
ok(run('canjeImeis(canjeLeer())') === '490154203237518 / 356938035643809', 'los dos IMEI');
ok(run('canjePermuta(canjeLeer())') === 'Apple iPhone 11 128GB · IMEI 490154203237518 + Samsung A12 · IMEI 356938035643809', 'la permuta del comprobante: modelo e IMEI de cada uno');
const items = run('canjePermutaItems(canjeLeer())');
ok(items.length === 2 && !('valor' in items[0]) && items[1].imei === '356938035643809', 'los renglones del comprobante NO llevan el valor (Alan, 18/11)', items);
ok(run('canjeSaldo(500000, canjeLeer().valor)') === 120000, 'paga de diferencia lo que se lleva menos los dos');
els['ve-precio'].value = '500000';
run('_canjeTotales()');
ok(/Deja Apple iPhone 11 128GB[\s\S]*300\.000/.test(els['cj-tot'].innerHTML) && /Deja Samsung A12[\s\S]*80\.000/.test(els['cj-tot'].innerHTML) && /Paga de diferencia[\s\S]*120\.000/.test(els['cj-tot'].innerHTML),
  'en la pantalla de la caja: lo que se lleva, cada usado y lo que paga', els['cj-tot'].innerHTML);

console.log('\n3) Validar');
const cli = "{ nombre: 'Juan', dni: '30111222' }";
ok(run(`canjeValidar(canjeLeer(), 500000, ${cli})`) === null, 'los dos completos: pasa');
ok(/no puede ser más/.test(run(`canjeValidar(canjeLeer(), 300000, ${cli})`)), 'la suma no puede pasar lo que se lleva');
els['cj-valor'].value = '';
ok(/usado 2/.test(run(`canjeValidar(canjeLeer(), 500000, ${cli})`)), 'si al segundo le falta el valor, dice cuál', run(`canjeValidar(canjeLeer(), 500000, ${cli})`));
els['cj-valor'].value = '80000';
els['cj-imei'].value = '490154203237518';
ok(/mismo IMEI/.test(run(`canjeValidar(canjeLeer(), 500000, ${cli})`)), 'no deja el mismo IMEI en los dos');
els['cj-imei'].value = '356938035643809';
ok(/DNI/.test(run(`canjeValidar(canjeLeer(), 500000, { nombre: 'Juan', dni: '' })`)), 'sin DNI del cliente, no');

console.log('\n4) Guardar: cada uno a su lugar');
(async () => {
  const r = await run(`canjeGuardarEquipo(canjeLeer(), { nombre: 'Juan', dni: '30111222', tel: '11' }, 'Motorola G54')`);
  const st = Object.keys(ESCRITO).filter(k => k.startsWith('stock/'));
  const ar = Object.keys(ESCRITO).filter(k => k.startsWith('equipos_arreglo/'));
  ok(r.todos.length === 2 && r.donde === 'mixto' && st.length === 1 && ar.length === 1, 'el iPhone al stock y el Samsung a "para arreglar"', r);
  const u1 = ESCRITO[st[0]], u2 = ESCRITO[ar[0]];
  ok(u1.costo === 300000 && u1.canje.valor === 300000 && u1.canje.dni === '30111222' && u1.origen === 'canje', 'cada uno con lo que se tomó por él (su costo)', u1);
  ok(/Entregado junto con Samsung A12/.test(u1.notas) && /Entregado junto con Apple iPhone 11 128GB/.test(u2.notas), 'en las notas dice con cuál vino');
  ok(u2.costoCompra === 80000 && u2.falla === 'batería', 'el de arreglo con su costo y la falla');
  ok(run('canjeDondeTexto({ donde: "mixto", todos: [1, 2] })') === ' · 📱🔧 los usados: al stock y a "Para arreglar"'
     && run('canjeDondeTexto({ donde: "stock", todos: [1, 2] })') === ' · 📱 los 2 usados entraron al stock'
     && run('canjeDondeTexto({ donde: "stock" })') === ' · 📱 el usado entró al stock', 'el aviso de la venta dice dónde quedó cada uno');

  console.log('\n5) Quitar el segundo y empezar otra venta');
  run('canjeQuitarUsado(1)');
  ok(!run('canjeLeer()').usados && run('canjeLeer()').valor === 300000, 'quitando el segundo vuelve a ser un canje de uno');
  run('canjeReset()');
  ok(run('canjeLeer()') === null && run('_cjSlots.length') === 0, 'al empezar otra venta no queda nada');

  console.log('\n6) La caja y el Stock usan lo nuevo');
  const caja = leer('caja.js'), app = leer('app.js');
  [['caja.js', caja], ['app.js', app]].forEach(([f, src]) => {
    ok(/canjeUsados\(canje\)/.test(src) && /IMEI del usado \$\{i \+ 1\} que deja/.test(src), `${f}: confirma el IMEI de cada usado`);
    ok(/canjePermuta\(canje\)/.test(src) && /canjePermutaItems\(canje\)/.test(src), `${f}: el comprobante lleva los dos`);
    ok(/canjeImeis\(canje\)/.test(src) && /canje\.usados\.map\(u => \(\{ equipo: canjeNombre\(u\), imei: u\.imei \|\| '', valor: u\.valor/.test(src), `${f}: la caja anota cada usado con su valor (registro del local)`);
    ok(/canjeDondeTexto\(r\)/.test(src), `${f}: el aviso dice dónde quedó cada uno`);
  });

  console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('Error:', e); process.exit(1); });
