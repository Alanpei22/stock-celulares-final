// Caja: la lista de movimientos se ve entera, con sus montos.
//
// Historia: Alan (06/12) pidió que los empleados no vieran la lista y se
// escondió (quedaba un buscador "¿ya está anotado?"); el 09/12 se probó
// mostrarla con cada monto tapado ("$ •••"). Ese mismo día mandó una foto de
// cómo estaba antes: "quiero que vuelva a estar así". O sea: la lista entera,
// con la plata de cada movimiento, y tapados solo los TOTALES (🤫 "¿QUÉ
// MIRÁS?"), que dependen del permiso "totales" y del 🙈 de cada compu.
const fs = require('fs'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');
const cj = leer('caja.js'), cajaHtml = leer('caja.html'), eqd = leer('equipos-dia.js'), css = leer('caja.css');

console.log('\n1) La lista, como en la foto');
ok(!/_renderMovsBloqueados|movbBuscar|cajaTaparMontos|cajaPuedeAbrirMov/.test(cj + cajaHtml + eqd), 'ni lista escondida ni montos tapados');
ok(/<span class="caja-monto mov-\$\{esc\(m\.tipo\)\}">\$\{signo\}\$\{fmt\(m\.monto\)\}<\/span>/.test(cj), 'cada movimiento con su monto (+$28.000)');
ok(/const verListas = true;/.test(eqd), '"Ventas del día" se abre para todos');

console.log('\n2) Lo que sigue tapado: los totales');
ok(/\.caja-montos-ocultos #qb-efectivo::after \{ content: '¿QUÉ MIRÁS\?'; \}/.test(css) && /#qb-neto::after \{ content: 'BOBO/.test(css), 'efectivo en caja y neto del día: "¿QUÉ MIRÁS?" / "BOBO 😜"');
ok(/\.caja-montos-ocultos \.eqd-suma/.test(css) && /\.caja-montos-ocultos \.mov-mr-item b/.test(css), 'las sumas de Ventas del día y de cada medio de pago: 🤫');
ok(/tpPuede\('totales'\)/.test(eqd) && /tpPuede\('totales'\)/.test(cj), 'y las sumas las ve solo quien tiene el permiso "totales"');

console.log('\n3) El permiso que se había agregado, fuera');
ok(!/k: 'movimientos'/.test(leer('roles.js')) && !/'movimientos'\]/.test(leer('api/usuarios.js')), 'ya no está "movimientos" en los permisos (ni en la app ni en /api/usuarios)');
ok(!/req-movimientos/.test(leer('style.css')), 'ni su regla de pantalla');

console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
process.exit(fails ? 1 : 0);
