// 🔒 Los montos de la caja, tapados para los empleados.
//
// Alan (06/12): "quiero proteger la vista de movimientos en la caja, que no la
// vean los empleados". Primero se escondió la lista entera (con un buscador de
// "¿ya está anotado?"). Alan (09/12): "podemos dejar la visual de la caja como
// estaba antes, solo ocultando los números $$ a los empleados". Ahora la
// lista se ve igual que siempre y la plata sale "$ •••".
const fs = require('fs'), vm = require('vm'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');
const desde = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i + a.length); if (i < 0 || j < 0) throw new Error('no está: ' + a); return s.slice(i, j); };

let PERMS = [], ES_DUENO = false;
const ctx = { console, Math, Number, String, Array, Object, JSON, Date,
  tpPuede: p => ES_DUENO || PERMS.includes(p), tpUsuario: () => ({ uid: 'u-nacho', nombre: 'Nacho' }) };
vm.createContext(ctx);
const cj = leer('caja.js');
vm.runInContext('let _cajaIsOwner = false;\n' + desde(cj, 'function cajaVerMovimientos(', 'function renderMovimientos('), ctx, { filename: 'caja.js' });
const run = c => vm.runInContext(c, ctx);
const tapar = h => { ctx._h = h; return run('cajaTaparMontos(_h)'); };

console.log('\n1) Quién ve la plata');
ok(!run('cajaVerMontos()'), 'un empleado sin el permiso: no');
PERMS = ['movimientos']; ok(run('cajaVerMontos()'), 'con el permiso "Ver los montos de los movimientos": sí');
PERMS = []; ES_DUENO = true; ok(run('cajaVerMontos()'), 'el dueño: sí'); ES_DUENO = false;
run('_cajaIsOwner = true'); ok(run('cajaVerMontos()'), 'con el PIN del dueño puesto en esa compu: sí'); run('_cajaIsOwner = false');

console.log('\n2) Qué se tapa');
const tarjeta = `<span class="caja-desc">Venta: Moto G15 · canje: iPhone 11 ($200.000)</span>
  <span class="mov-metodo-badge">💵 Efec $120.000</span><span class="mov-metodo-badge">💳 Déb $50.000</span>
  <span class="mov-metodo-badge">🇺🇸 u$100</span><span class="caja-monto mov-ingreso">+$370.000</span>
  <span class="tsep-neto">Neto $1.250.500</span><span onclick="openMovForm('m4')">N°8754</span>`;
const t = tapar(tarjeta);
ok(!/\$\s?\d/.test(t), 'ningún "$ + número" queda a la vista', t.match(/\$\s?\d[\d.]*/g));
ok(/\+\$ •••/.test(t) && /Efec \$ •••/.test(t) && /u\$ •••/.test(t) && /Neto \$ •••/.test(t) && /\(\$ •••\)/.test(t), 'el total, cada medio de pago, los dólares, el corte de turno y el de la descripción');
ok(/Venta: Moto G15/.test(t) && /💳 Déb/.test(t) && /N°8754/.test(t) && /openMovForm\('m4'\)/.test(t), 'lo demás queda igual: qué se vendió, con qué medio, el N° de orden y se puede tocar');
PERMS = ['movimientos']; ok(tapar(tarjeta) === tarjeta, 'con el permiso no se toca nada'); PERMS = [];

console.log('\n3) El detalle (muestra el monto para editarlo)');
ok(run("cajaPuedeAbrirMov({ id: 'a', cargadoPorUid: 'u-nacho' })"), 'lo que anotó él lo abre (para corregir lo suyo)');
ok(!run("cajaPuedeAbrirMov({ id: 'b', cargadoPorUid: 'u-sofi' })") && !run("cajaPuedeAbrirMov({ id: 'c' })"), 'lo de otro no');
PERMS = ['movimientos']; ok(run("cajaPuedeAbrirMov({ id: 'b', cargadoPorUid: 'u-sofi' })"), 'con el permiso, todo'); PERMS = [];

console.log('\n4) Enganchado');
const roles = leer('roles.js'), cajaHtml = leer('caja.html'), eqd = leer('equipos-dia.js');
ok(!/_renderMovsBloqueados|movbBuscar/.test(cj), 'la lista ya no se esconde: vuelve la vista de antes');
ok(/list\.innerHTML = cajaTaparMontos\(items\.map\(/.test(cj), 'la lista de movimientos pasa por el tapado de montos');
ok(/if \(id && !cajaPuedeAbrirMov\(/.test(cj), 'y el detalle de un movimiento, por el control');
ok(/k: 'movimientos',[^\n]*Ver los montos de los movimientos[^\n]*def: false/.test(roles) && /'movimientos'\]/.test(leer('api/usuarios.js')), 'el permiso es "Ver los montos", apagado para los empleados');
ok(/cajaTaparMontos/.test(cajaHtml) && /_gsMontos \? m\.monto : ''/.test(cajaHtml), 'la búsqueda global 🔍 muestra los movimientos sin la plata (y no busca por monto)');
ok(/const verListas = true;/.test(eqd) && /\$\{tapar\(cuerpo\)\}/.test(eqd), '"Ventas del día": las listas se ven, con los montos tapados');
ok(/\['renderStats', 'renderMovimientos', 'renderEquiposDia'\]/.test(roles), 'al poner o sacar el PIN del dueño se vuelve a pintar');

console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
process.exit(fails ? 1 : 0);
