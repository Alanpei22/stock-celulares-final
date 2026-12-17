// ➕ Varios equipos del mismo cliente en un solo ingreso (repairs.js).
// Alan (17/12): "cuando reciba 2 o más equipos del mismo cliente al mismo
// tiempo, para no tener que estar cargando todos los datos de vuelta, y que
// lo imprima en boletas diferentes".
const fs = require('fs'), vm = require('vm'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');
const src = leer('repairs.js'), idx = leer('index.html');

// ── Las funciones nuevas, en una sandbox con lo justo ──
const els = {};
const nodo = id => els[id] || (els[id] = { id, value: '', checked: false, textContent: '', innerHTML: '', style: {},
  classList: { _s: new Set(['hidden']), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, contains(c) { return this._s.has(c); } } });
const TOASTS = [], GUARDADOS = [], ABIERTOS = [];
let ordenSig = 7100, falla = false;
const ctx = { console, Math, Number, String, Array, Object, JSON, Date, setTimeout: (f) => f(),
  document: { getElementById: nodo },
  esc: s => String(s ?? '').replace(/</g, '&lt;'),
  toast: (m, k) => TOASTS.push([k, m]),
  repEsGremio: () => !!els['rep-fi-gremio'] && els['rep-fi-gremio'].checked,
  repGremioToggle() {}, refreshStaffSelect: v => { els['rep-fi-tecnico'] = Object.assign(nodo('rep-fi-tecnico'), { value: v }); },
  editingRepairId: null, _ultimoIngreso: null,
  _repwizValidarPaso: () => true,
};
vm.createContext(ctx);
const ini = src.indexOf('let _repTanda = null;');
vm.runInContext(src.slice(ini, src.indexOf('function closeRepairForm()')), ctx);
vm.runInContext(`
  async function saveRepair() {
    if (HAY_FALLA()) return;
    _ultimoIngreso = { nOrden: ORDEN(), marca: document.getElementById('rep-fi-marca').value, nombre: document.getElementById('rep-fi-nombre').value };
    GUARDADOS.push(_ultimoIngreso);
  }
  function openRepairForm() {
    if (!_repAbriendoOtro) _repTanda = null;
    ABIERTOS.push(1);
    ['rep-fi-marca', 'rep-fi-nombre', 'rep-fi-tlf', 'rep-fi-dni'].forEach(id => document.getElementById(id).value = '');
  }
  function closeRepairForm() {}
`, Object.assign(ctx, { GUARDADOS, ABIERTOS, ORDEN: () => ordenSig++, HAY_FALLA: () => falla }));
const run = c => vm.runInContext(c, ctx);
const llenar = o => Object.keys(o).forEach(k => { nodo(k).value = o[k]; });

(async () => {
  console.log('\n1) El primer equipo');
  llenar({ 'rep-fi-marca': 'Samsung', 'rep-fi-nombre': 'Juan Pérez', 'rep-fi-tlf': '1155554444', 'rep-fi-dni': '30111222', 'rep-fi-tecnico': 'Nacho' });
  await run('repGuardarYOtro()');
  ok(GUARDADOS.length === 1 && GUARDADOS[0].nOrden === 7100, 'se guarda como cualquier ingreso (con su N° de orden)');
  ok(ABIERTOS.length === 1, 'y se abre el formulario del siguiente');

  console.log('\n2) El segundo: el cliente ya está');
  ok(els['rep-fi-nombre'].value === 'Juan Pérez' && els['rep-fi-tlf'].value === '1155554444' && els['rep-fi-dni'].value === '30111222', 'nombre, teléfono y DNI ya cargados');
  ok(els['rep-fi-tecnico'].value === 'Nacho', 'y quién lo tomó');
  ok(els['rep-fi-marca'].value === '', 'el equipo en blanco');
  ok(els['rep-form-title'].textContent === '🔧 Equipo 2 de Juan Pérez', 'el título dice cuál es', els['rep-form-title'].textContent);
  ok(!els['rep-otro-banner'].classList.contains('hidden') && /Mismo cliente: Juan Pérez/.test(els['rep-otro-banner'].innerHTML) && /N°7100/.test(els['rep-otro-banner'].innerHTML), 'arriba: de quién es y qué órdenes ya se cargaron');

  console.log('\n3) Un tercero');
  llenar({ 'rep-fi-marca': 'Motorola' });
  await run('repGuardarYOtro()');
  ok(GUARDADOS.length === 2 && GUARDADOS[1].nOrden === 7101 && GUARDADOS[1].nombre === 'Juan Pérez', 'cada equipo con su propia orden, el mismo cliente');
  ok(els['rep-form-title'].textContent === '🔧 Equipo 3 de Juan Pérez' && /N°7100, N°7101/.test(els['rep-otro-banner'].innerHTML), 'el tercero ya sabe de los dos anteriores');
  run('repTandaTerminar()');
  ok(TOASTS.some(t => /2 equipos de Juan Pérez: N°7100, N°7101/.test(t[1])), '"Listo, no hay más equipos" cierra y dice cuáles quedaron', TOASTS);
  ok(run('_repTanda') === null, 'y la tanda se termina');

  console.log('\n4) Si no se guardó, no se pasa al siguiente');
  llenar({ 'rep-fi-marca': 'iPhone', 'rep-fi-nombre': 'Ana', 'rep-fi-tlf': '11' });
  falla = true; ABIERTOS.length = 0;
  await run('repGuardarYOtro()');
  ok(ABIERTOS.length === 0, 'faltaba algo o el N° estaba repetido: el formulario queda como estaba');
  falla = false;
  llenar({ 'rep-fi-nombre': '', 'rep-fi-tlf': '' });
  await run('repGuardarYOtro()');
  ok(ABIERTOS.length === 0 && TOASTS.some(t => /nombre o el teléfono/.test(t[1])), 'sin nombre ni teléfono avisa (es lo que se repite)');

  console.log('\n5) En el formulario');
  ok(/id="repwiz-otro"[^>]*onclick="repGuardarYOtro\(\)">➕ Guardar y cargar otro equipo de este cliente/.test(idx), 'el botón, en el último paso del ingreso');
  ok(/otro\.style\.display = last && !editingRepairId \? '' : 'none'/.test(src), 'solo en el último paso y solo al ingresar (no al editar)');
  ok(/id="rep-otro-banner"/.test(idx) && /\.rep-otro-banner \{ grid-column: 1 \/ -1;/.test(leer('style.css')), 'el aviso del mismo cliente arriba, a todo el ancho');
  ok(/if \(!_repAbriendoOtro\) _repTanda = null;/.test(src), 'un ingreso "de cero" corta la tanda');
  ok(/abierta\(\) && Date\.now\(\) - t0 < 3 \* 60 \* 1000/.test(src), 'el siguiente se abre después de contestar "¿qué imprimo?" (cada equipo su boleta)');

  console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('Error:', e); process.exit(1); });
