// ⚡ Los productos al instante al entrar a cobrar (venta-rapida.js). Alan, 30/12.
const fs = require('fs'), path = require('path'), vm = require('vm');
const DIR = path.join(__dirname, '..') + '/', leer = f => fs.readFileSync(DIR + f, 'utf8');
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const LS = {}; let T = Date.parse('2026-12-30T12:00:00Z');
const nueva = () => { const c = { console, JSON, Array, Number, String, Object, clearTimeout() {}, setTimeout: f => { c.__G = f; return 1; }, Date: { now: () => T },
  localStorage: { getItem: k => LS[k] || null, setItem: (k, v) => { if (c.lleno) throw new Error('lleno'); LS[k] = v; }, removeItem: k => { delete LS[k]; } } };
  vm.createContext(c); vm.runInContext(leer('venta-rapida.js').replace('if (typeof module', 'if (false && typeof module'), c); return c; };
const P = [{ id: 'p1', nombre: 'Funda A15', codigo: '779', categoria: 'Fundas', stock: 8, precioVenta: 9000, precioCosto: 3000, activo: true, fotos: ['https://x'], fechaAlta: { seconds: 1 } }];

console.log('1) La copia');
let c = nueva();
ok(c.vrapLista('productos', []).length === 0 && c.vrapFalta('productos'), 'la primera vez no hay copia: se espera, como antes');
c.vrapLlego('productos', P); c.__G();
ok(!c.vrapFalta('productos') && !/fotos|fechaAlta/.test(LS.ventaRapida_productos) && /precioVenta/.test(LS.ventaRapida_productos), 'al llegar la lista guarda lo justo para vender (sin fotos)', LS.ventaRapida_productos);
c = nueva();
ok(c.vrapLista('productos', [])[0].nombre === 'Funda A15' && c.vrapFalta('productos'), 'la próxima vez sale al instante, y se sabe que es una copia');
c.vrapLlego('productos', []);
ok(c.vrapLista('productos', []).length === 0, 'si la de verdad llegó vacía, manda la de verdad');
c = nueva(); ok(c.vrapLista('productos', [{ id: 'x' }])[0].id === 'x', 'con la lista de verdad cargada, nunca usa la copia');
T += 8 * 864e5; c = nueva(); ok(c.vrapLista('productos', []).length === 0, 'una copia de más de una semana no se usa'); T -= 8 * 864e5;
c = nueva(); c.lleno = true; c.vrapLlego('productos', P); c.__G();
ok(!LS.ventaRapida_productos, 'sin lugar en el aparato no rompe nada');

console.log('2) Si algo cambió mientras llegaba');
const it = o => Object.assign({ id: 'p1', source: 'producto', nombre: 'Funda A15', precio: 9000, precioLista: 9000, stock: 8, costoARS: 3000, qty: 1, deCopia: true }, o);
const nuevoP = [{ id: 'p1', stock: 2, precioVenta: 11000, precioCosto: 4000 }], costo = p => p.precioCosto;
let cart = [it()];
ok(c.vrapCorregir(cart, 'producto', nuevoP, costo) === 1 && cart[0].precio === 11000 && cart[0].stock === 2 && cart[0].costoARS === 4000 && !cart[0].deCopia, 'corrige precio, costo y stock, y avisa', cart);
ok(c.vrapCorregir(cart, 'producto', [{ id: 'p1', precioVenta: 1 }], costo) === 0 && cart[0].precio === 11000, 'una sola vez: después no lo toca más');
cart = [it({ precio: 8000, precioMano: true }), it({ precio: 0, regalo: true }), it({ source: 'libre' }), it({ deCopia: undefined })];
ok(c.vrapCorregir(cart, 'producto', nuevoP, costo) === 0 && cart[0].precio === 8000 && cart[1].precio === 0 && cart[2].precio === 9000 && cart[3].precio === 9000, 'no pisa el precio puesto a mano, lo que va sin cargo ni lo que ya era de la lista', cart);

console.log('3) Los enganches');
const inv = leer('inventario.js'), cj = leer('caja.js'), html = leer('caja.html');
ok(/_snapLlego\('productos'\);\s*\n\s*_invLlenarCats\(\)/.test(inv), 'inventario.js avisa que llegaron (antes nadie lo avisaba: el lector esperaba siempre 6 segundos)');
ok(/classList\.contains\('section-hidden'\)\) \{ _invSinDibujar = true; return; \}/.test(inv) && /_invSinDibujar\) renderInventario\(\)/.test(html), 'Accesorios se dibuja al entrar, no mientras se cobra');
ok(html.indexOf('src="venta-rapida.js"') < html.indexOf('src="caja.js"') && html.includes('src="venta-rapida.js"'), 'caja.html lo carga antes que la caja');
ok(/_primerSnap\('stock'\), _primerSnap\('repairs'\)/.test(cj), 'un equipo o una orden escaneados se esperan antes de decir que no están');
ok(/Cargando los productos…/.test(cj), 'si todavía no llegaron y no hay copia, dice que está cargando');
console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
process.exit(fails ? 1 : 0);
