// Caja: la lista de movimientos entera, los números solo en modo dueño.
//
// Historia: Alan (06/12) pidió que los empleados no vieran la lista y se
// escondió; el 09/12 se probó tapar los montos con un permiso y después volver
// a como estaba. Ese día mandó una foto de la caja y pidió: la lista como en la
// foto, pero "que se tapen los números, solo se pueden ver con el modo dueño".
const fs = require('fs'), vm = require('vm'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');
const desde = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i + a.length); if (i < 0 || j < 0) throw new Error('no está: ' + a); return s.slice(i, j); };

let ES_DUENO = false;
const ctx = { console, Math, Number, String, Array, Object, JSON, Date,
  tpEsDueno: () => ES_DUENO, tpPuede: () => true, tpUsuario: () => ({ uid: 'u-nacho', nombre: 'Nacho' }) };
vm.createContext(ctx);
const cj = leer('caja.js');
vm.runInContext('let _cajaIsOwner = false;\n' + desde(cj, 'function cajaVerMontos(', 'function renderMovimientos('), ctx, { filename: 'caja.js' });
const run = c => vm.runInContext(c, ctx);
const tapar = h => { ctx._h = h; return run('cajaTaparMontos(_h)'); };

console.log('\n1) Quién ve los números');
ok(!run('cajaVerMontos()'), 'un empleado: no (aunque tenga todos los permisos)');
ES_DUENO = true; ok(run('cajaVerMontos()'), 'la cuenta del dueño (fuera del modo mostrador): sí'); ES_DUENO = false;
run('_cajaIsOwner = true'); ok(run('cajaVerMontos()'), 'con el PIN del dueño puesto en esa compu: sí'); run('_cajaIsOwner = false');

console.log('\n2) Qué se tapa');
const tarjeta = `<span class="caja-desc">Venta: Moto G15 · canje: iPhone 11 ($200.000)</span>
  <span class="mov-metodo-badge">💵 Efec $120.000</span><span class="mov-metodo-badge">💳 Déb $50.000</span>
  <span class="mov-metodo-badge">🇺🇸 u$100</span><span class="caja-monto mov-ingreso">+$370.000</span>
  <span class="tsep-neto">Neto $1.250.500</span><span onclick="openMovForm('m4')">N°8754</span>`;
const t = tapar(tarjeta);
ok(!/\$\s?\d/.test(t), 'ningún número de plata queda a la vista', t.match(/\$\s?\d[\d.]*/g));
ok(/\+🤫/.test(t) && /Efec 🤫/.test(t) && /🇺🇸 🤫/.test(t) && /Neto 🤫/.test(t) && /\(🤫\)/.test(t), 'el total, cada medio de pago, los dólares, el corte de turno y el de la descripción: 🤫 (como los totales)');
ok(/Venta: Moto G15/.test(t) && /💳 Déb/.test(t) && /N°8754/.test(t) && /openMovForm\('m4'\)/.test(t), 'lo demás queda como en la foto: qué se vendió, con qué medio, el N° de orden');
run('_cajaIsOwner = true'); ok(tapar(tarjeta) === tarjeta, 'en modo dueño no se toca nada'); run('_cajaIsOwner = false');

console.log('\n3) El detalle (muestra el monto para editarlo)');
ok(run("cajaPuedeAbrirMov({ id: 'a', cargadoPorUid: 'u-nacho' })"), 'lo que anotó él lo abre (para corregir lo suyo)');
ok(!run("cajaPuedeAbrirMov({ id: 'b', cargadoPorUid: 'u-sofi' })"), 'lo de otro no');
run('_cajaIsOwner = true'); ok(run("cajaPuedeAbrirMov({ id: 'b', cargadoPorUid: 'u-sofi' })"), 'en modo dueño, todo'); run('_cajaIsOwner = false');

console.log('\n4) Enganchado');
const cajaHtml = leer('caja.html'), eqd = leer('equipos-dia.js');
ok(!/_renderMovsBloqueados|movbBuscar/.test(cj), 'la lista no se esconde (como en la foto)');
ok(/list\.innerHTML = cajaTaparMontos\(items\.map\(/.test(cj), 'la lista pasa por el tapado');
ok(/if \(id && !cajaPuedeAbrirMov\(/.test(cj), 'el detalle, por el control');
ok(/cajaTaparMontos/.test(cajaHtml) && /_gsMontos \? m\.monto : ''/.test(cajaHtml), 'la búsqueda global 🔍: sin la plata y sin buscar por monto');
ok(/const verListas = true;/.test(eqd) && /\$\{tapar\(cuerpo\)\}/.test(eqd), '"Ventas del día": las listas se abren, con los precios tapados');
ok(!/k: 'movimientos'/.test(leer('roles.js')) && !/'movimientos'\]/.test(leer('api/usuarios.js')), 'sin permiso aparte: es el modo dueño');
ok(/\['renderStats', 'renderMovimientos', 'renderEquiposDia'\]/.test(leer('roles.js')), 'al poner o sacar el PIN del dueño se vuelve a pintar');

console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
process.exit(fails ? 1 : 0);
