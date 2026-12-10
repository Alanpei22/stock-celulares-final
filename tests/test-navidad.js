// 🎄 Modo navideño de la caja. Alan (10/12): "¿le podemos dar un aspecto
// navideño a la caja?". Lucecitas, gorrito y nieve, solo del 1/12 al 26/12.
const fs = require('fs'), vm = require('vm'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');
const LS = {};
const ctx = { console, Math, Date, JSON, Number, String,
  localStorage: { getItem: k => (k in LS ? LS[k] : null), setItem: (k, v) => { LS[k] = String(v); } } };
vm.createContext(ctx);
vm.runInContext(leer('navidad.js'), ctx, { filename: 'navidad.js' });
const run = c => vm.runInContext(c, ctx);
const ar = s => Date.parse(s + '-03:00');

console.log('\n1) Cuándo');
ok(run(`navTemporada(${ar('2026-12-01T00:30:00')})`) && run(`navTemporada(${ar('2026-12-25T12:00:00')})`), 'desde el 1/12, Navidad incluida');
ok(run(`navTemporada(${ar('2026-12-26T22:00:00')})`) && !run(`navTemporada(${ar('2026-12-27T00:10:00')})`), 'hasta el 26/12 y el 27 ya no ("después del 26 dejamos todo como antes")');
ok(!run(`navTemporada(${ar('2027-01-03T12:00:00')})`), 'en enero tampoco');
ok(!run(`navTemporada(${ar('2026-11-30T23:50:00')})`), 'en noviembre no (en hora argentina)');

console.log('\n2) Prendido / apagado');
ok(run(`navPrendido(${ar('2026-12-10T12:00:00')})`), 'en temporada se prende solo');
LS.cajaNavidad = 'no'; ok(!run(`navPrendido(${ar('2026-12-10T12:00:00')})`), 'si lo apagás en esta compu, queda apagado');
LS.cajaNavidad = 'si'; ok(!run(`navPrendido(${ar('2027-02-10T12:00:00')})`), 'fuera de temporada no se prende aunque lo hayas dejado prendido');

console.log('\n3) Que no moleste');
const src = leer('navidad.js');
ok(/#nav-nieve\{position:fixed;inset:0;[^}]*pointer-events:none/.test(src) && /\.nav-luces\{[^}]*pointer-events:none/.test(src), 'la nieve y las luces no se pueden tocar (no tapan botones)');
ok(/prefers-reduced-motion/.test(src) && /visibilitychange/.test(src), 'quieta si el sistema pide menos movimiento, y frena con la pestaña oculta');
ok(!/db\.collection\(/.test(src), 'no lee ni escribe nada en Firebase');
ok(/<script src="navidad\.js"><\/script>/.test(leer('caja.html')) && /label: 'Modo navideño \(esta compu\)'/.test(leer('caja.js')), 'cargado en la caja y con su botón en ⋮');

console.log('\n4) Las luces, al azar (Alan, 10/12)');
ok(/function _navTitilar\(\)/.test(src) && /Math\.random\(\) \* focos\.length/.test(src) && /150 \+ Math\.random\(\) \* 300/.test(src), 'cada tanto se da vuelta un foco elegido al azar, a ritmo desparejo');
ok(/prendidos <= Math\.ceil\(focos\.length \/ 3\)/.test(src), 'nunca queda la guirnalda casi apagada');
ok(/\.nav-foco\.off \.nav-vidrio\{opacity:\.22;filter:none\}/.test(src) && /drop-shadow\(0 0 7px var\(--c\)\)/.test(src), 'prendido brilla con su color; apagado, el vidrio oscuro');
ok(/clearTimeout\(_navLucesTimer\)/.test(src) && /if \(!document\.hidden\)/.test(src), 'se frena al apagar el modo y no gasta con la pestaña oculta');

console.log('\n5) En la compu (Alan, 10/12: "en la compu se ve mal las luces")');
ctx.__s = run('navLucesSvg(1480)');
const svg = ctx.__s;
ok(/width="1480" height="34" viewBox="0 0 1480 34"/.test(svg) && !/preserveAspectRatio="none"/.test(svg), 'se dibuja a la medida real: los focos no se estiran');
ok((svg.match(/class="nav-foco"/g) || []).length === 32 && (run('navLucesSvg(390)').match(/class="nav-foco"/g) || []).length === 8, 'un foco cada ~46px (32 en la compu, 8 en el celu)');
ok(/addEventListener\('resize'/.test(src) && /d\.dataset\.ancho === String\(pantalla\)/.test(src), 'al cambiar el tamaño de la ventana se vuelven a dibujar');
ok(/\.nav-luces\{position:fixed;left:0;right:0;[^}]*z-index:95/.test(src) && /navLucesSvg\(pantalla\)/.test(src), 'una guirnalda fija de punta a punta de la pantalla, por arriba del menú de la izquierda ("no cruza toda la pantalla")');
ok(/body\.has-sidebar #nav-nieve\{left:220px/.test(src), 'la nieve no cae sobre el menú de la izquierda');

console.log('\n6) En toda la app (Alan, 10/12: "se ven solo en la caja diaria")');
ok(/<script defer src="navidad\.js"><\/script>/.test(leer('index.html')), 'también en la página principal (Stock, Reparaciones, Inicio…)');
ok(/function _navHeaders\(\)/.test(src) && !/#caja-tab > header/.test(src), 'va en todos los encabezados, no solo en el de la Caja Diaria');
ok(/\\p\{Extended_Pictographic\}/.test(src) && /dataset\.emoji/.test(src), 'el gorrito va sobre el emoji de cada título (y al apagarlo vuelve el emoji)');
ok(/_navVigia = setInterval/.test(src) && /function _navHdrs\(\)/.test(src), 'al cambiar de pestaña el encabezado nuevo también tiene su guarda y su gorrito');

console.log('\n7) El arbolito del equipo (Alan, 10/12)');
LS.cvAjustesVenta = JSON.stringify({ nombres: ['Alan', 'nacho', 'Nacho', 'Sofía', 'Juan Pablo'] });
const noms = run('navNombresEquipo()');
ok(JSON.stringify(noms) === '["Alan","nacho","Sofía","Juan Pablo","Malena"]', 'los nombres de "¿Quién vendió?", sin repetidos, y Malena siempre', noms);
ctx.__n = noms;
const arbol = run('navArbolSvg(__n)');
ok((arbol.match(/class="nav-bola"/g) || []).length === 5 && />MALENA</.test(arbol) && />DAKOTA</.test(arbol) && />ALAN</.test(arbol) && />SOFÍA</.test(arbol) && />JUAN</.test(arbol), 'una pelota por integrante, con su nombre de pila en MAYÚSCULAS');
ok((run('navArbolSvg([])').match(/class="nav-bola"/g) || []).length === 6, 'sin nombres cargados, igual va decorado');
LS.cvAjustesVenta = JSON.stringify({ nombres: ['malena', 'Nacho'] });
ok(JSON.stringify(run('navNombresEquipo()')) === '["malena","Nacho"]', 'si Malena ya está en la lista, no sale dos veces');
ctx.__m = Array.from({ length: 20 }, (_, i) => 'N' + i);
LS.cvAjustesVenta = JSON.stringify({ nombres: ctx.__m });
ok(run('navNombresEquipo()').length === 12, 'entran hasta 12');
ok(!/<script/i.test(run("navArbolSvg(['<script>x</script>'])")), 'los nombres van escapados');
ok(/\.nav-arbol\{margin:0 -10px;[^}]*flex:1 1 0/.test(src) && /getElementById\('app-sidebar'\)/.test(src), 'va abajo del menú de la izquierda (en la compu)');
ok(/body\.navidad\.has-sidebar \.gsearch-fab\{left:290px\}/.test(src) && /body\.navidad\.has-sidebar #app-sidebar\{padding-top:40px\}/.test(src), 'la lupa no lo tapa y la guirnalda no tapa "TechPoint"');

console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
process.exit(fails ? 1 : 0);
