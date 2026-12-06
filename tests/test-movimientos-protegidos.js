// 🔒 Movimientos de la caja protegidos. Alan (06/12): "quiero proteger la
// vista de movimientos en la caja, que no la vean los empleados, pero a veces
// hay que chequear si falta anotar algo". Sin el permiso "movimientos" la
// lista no se ve; queda el "¿Ya está anotado?", lo que anotó cada uno y el
// PIN del dueño para ver todo.
const fs = require('fs'), vm = require('vm'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');
const desde = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i + a.length); if (i < 0 || j < 0) throw new Error('no está: ' + a); return s.slice(i, j); };

const els = {};
const el = id => (els[id] = els[id] || { id, innerHTML: '', value: '', style: {}, contains: () => true });
let PERMS = [], ES_DUENO = false;
const ctx = { console, Math, Number, String, Array, Object, JSON, Date,
  esc: s => String(s == null ? '' : s).replace(/</g, '&lt;').replace(/"/g, '&quot;'),
  fmt: n => '$' + Math.round(n).toLocaleString('es-AR'),
  tpPuede: p => ES_DUENO || PERMS.includes(p), tpUsuario: () => ({ uid: 'u-nacho', nombre: 'Nacho' }),
  document: { getElementById: id => els[id] || null, querySelector: () => null },
  MOVIMIENTOS: [
    { id: 'm1', tipo: 'ingreso', descripcion: 'Funda silicona iPhone 13', items: [{ nombre: 'Funda silicona iPhone 13' }], monto: 7000, metodoPago: 'Efectivo', createdAt: '2026-12-06T13:26:00Z', cargadoPorUid: 'u-nacho' },
    { id: 'm2', tipo: 'ingreso', categoria: 'Reparación', descripcion: 'Reparación N°8754 — Mirta — Samsung A32', repairNOrden: 8754, clienteNombre: 'Mirta', monto: 30000, metodoPago: 'MercadoPago', createdAt: '2026-12-06T14:00:00Z', cargadoPorUid: 'u-sofi' },
    { id: 'm3', tipo: 'egreso', descripcion: 'Café', monto: 2500, metodoPago: 'Efectivo', createdAt: '2026-12-06T15:00:00Z', cargadoPorUid: 'u-sofi' },
    { id: 'm4', tipo: 'ingreso', descripcion: 'Venta: Motorola G15', monto: 200000, pagos: [{ metodo: 'Efectivo', monto: 120000 }, { metodo: 'Débito', monto: 50000 }, { metodo: 'MercadoPago', monto: 30000 }], createdAt: '2026-12-06T16:00:00Z' },
  ] };
vm.createContext(ctx);
const cj = leer('caja.js');
vm.runInContext('let _cajaIsOwner = false;\n' + desde(cj, 'function cajaVerMovimientos(', 'function renderMovimientos('), ctx, { filename: 'caja.js' });
const run = c => vm.runInContext(c, ctx);

console.log('\n1) Quién ve la lista');
ok(!run('cajaVerMovimientos()'), 'un empleado sin el permiso nuevo: no');
PERMS = ['movimientos']; ok(run('cajaVerMovimientos()'), 'con el permiso "Ver los movimientos de la caja": sí');
PERMS = []; ES_DUENO = true; ok(run('cajaVerMovimientos()'), 'el dueño: sí'); ES_DUENO = false;
run('_cajaIsOwner = true'); ok(run('cajaVerMovimientos()'), 'con el PIN del dueño puesto en esa compu: sí'); run('_cajaIsOwner = false');

console.log('\n2) ¿Ya está anotado?');
const coincide = (id, q) => run(`movbCoincide(MOVIMIENTOS.find(m => m.id === '${id}'), ${JSON.stringify(q)})`);
ok(coincide('m1', 'funda') && coincide('m1', 'FUNDA iphone') && !coincide('m2', 'funda'), 'por producto (sin importar mayúsculas, todas las palabras)');
ok(coincide('m2', 'mirta') && coincide('m2', '8754') && coincide('m2', 'reparacion'), 'por cliente, por N° de reparación y sin tildes');
ok(coincide('m2', '30000') && coincide('m2', '30.000') && coincide('m2', '$30.000') && !coincide('m1', '30000'), 'por monto, con o sin puntos');
ok(coincide('m4', '50000') && coincide('m4', '200000'), 'una venta con varios pagos: por el total o por uno de los pagos');
ok(!coincide('m1', '70') && !coincide('m1', 'f'), 'muy corto no busca (no sirve para ver toda la caja)');

els['caja-list'] = el('caja-list'); els['mov-search-wrap'] = el('mov-search-wrap'); els['caja-empty'] = el('caja-empty');
run("_renderMovsBloqueados(document.getElementById('caja-list'), document.getElementById('caja-empty'), document.getElementById('mov-search-wrap'))");
let h = els['caja-list'].innerHTML;
ok(/🔒 Movimientos del día/.test(h) && /id="movb-q"/.test(h) && /openCajaOwnerPin\(\)/.test(h) && els['mov-search-wrap'].style.display === 'none',
   'en vez de la lista: el buscador, el botón del PIN del dueño y sin los filtros');
ok(!/Mirta/.test(h) && !/Café/.test(h) && !/200\.000/.test(h), 'no se ve nada de lo que anotaron los demás');
ok(/Lo que anotaste vos hoy \(1\)/.test(h) && /Funda silicona/.test(h) && /openMovForm\('m1'\)/.test(h), 'sí lo que anotó él (y lo puede abrir para corregirlo)');
el('movb-q').value = 'mirta'; el('movb-res'); run('movbBuscar()');
ok(/✅ Sí, está anotado/.test(els['movb-res'].innerHTML) && /\+\$30\.000/.test(els['movb-res'].innerHTML) && !/Funda/.test(els['movb-res'].innerHTML), 'buscar "mirta": está, y muestra solo esa');
el('movb-q').value = 'templado'; run('movbBuscar()');
ok(/❌ Hoy no hay nada anotado con «templado»/.test(els['movb-res'].innerHTML), 'si no está, lo dice (y que lo anote con ＋)');
run("_renderMovsBloqueados(document.getElementById('caja-list'), document.getElementById('caja-empty'), document.getElementById('mov-search-wrap'))");
ok(els['movb-q'].value === 'templado' && /❌/.test(els['movb-res'].innerHTML), 'si entra una venta mientras se escribe, no se borra lo escrito');

console.log('\n3) Enganchado');
const roles = leer('roles.js'), cajaHtml = leer('caja.html'), eqd = leer('equipos-dia.js');
ok(/k: 'movimientos',[^\n]*def: false/.test(roles) && /'movimientos'\]/.test(leer('api/usuarios.js')), 'permiso nuevo, apagado para todos los empleados (y en /api/usuarios)');
ok(/if \(!cajaVerMovimientos\(\)\) \{ _renderMovsBloqueados\(list, empty, searchWrap\); return; \}/.test(cj), 'la caja lo usa al pintar la lista');
ok(/\(typeof cajaVerMovimientos !== 'function' \|\| cajaVerMovimientos\(\)\)\) \{\s*MOVIMIENTOS\.forEach/.test(cajaHtml), 'la búsqueda global 🔍 no muestra movimientos sin el permiso');
ok(/const verListas = typeof cajaVerMovimientos !== 'function' \|\| cajaVerMovimientos\(\);\s*if \(!verListas\) _eqDiaAbierto = false;/.test(eqd), '"Ventas del día": sin el permiso, solo las cantidades (no se abren las listas)');
ok(/\['renderStats', 'renderMovimientos', 'renderEquiposDia'\]/.test(roles), 'al poner o sacar el PIN del dueño se vuelve a pintar');

console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
process.exit(fails ? 1 : 0);
