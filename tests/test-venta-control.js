// 📱 Que la venta de un equipo no se escape del stock, de la caja ni de las
// ganancias (venta-control.js + caja.js + app.js). Alan (19/12) pidió "las 4":
// 1) la caja no vende "escrito a mano" un equipo que está en stock,
// 2) "Registrar en caja" destildado pide el motivo y avisa,
// 3) modificar la venta en la caja corrige el equipo,
// 4) el costo se pide al cargar (modo dueño) y al vender (si vende el dueño).
const fs = require('fs'), vm = require('vm'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');

const els = {};
function nuevoEl(id, extra) {
  const cls = new Set();
  const el = Object.assign({
    id, value: '', checked: true, innerHTML: '', parentNode: null, _oyentes: {},
    classList: { add: c => cls.add(c), remove: c => cls.delete(c), contains: c => cls.has(c), toggle: (c, on) => { (on === undefined ? !cls.has(c) : on) ? cls.add(c) : cls.delete(c); } },
    addEventListener(ev, f) { this._oyentes[ev] = f; },
    querySelector(sel) { return (this._hijos || {})[sel] || null; },
    closest() { return null; },
    insertBefore(n) { els[n.id] = n; },
    scrollIntoView() {},
  }, extra || {});
  // Como en el navegador: escribir className cambia las clases
  Object.defineProperty(el, 'className', { get: () => [...cls].join(' '), set: v => { cls.clear(); String(v).split(/\s+/).filter(Boolean).forEach(c => cls.add(c)); } });
  return el;
}
['ve-imei', 've-marca', 've-modelo', 've-capacidad', 've-sugeridos', 've-reg-caja'].forEach(id => { els[id] = nuevoEl(id); });
els['ve-reg-caja'].parentNode = { insertBefore: n => { els[n.id] = n; } };
const TOASTS = [], ESCRITO = [], MOVS = [], TG = [], ELEGIDOS = [];
let PROMPT = null;
const ctx = {
  console, Math, Number, String, Array, Object, JSON, Date, Set, Map, Promise, parseInt, isNaN,
  esc: s => String(s == null ? '' : s),
  toast: (m, t) => TOASTS.push([m, t]),
  prompt: () => PROMPT, confirm: () => true,
  tgNotify: m => TG.push(m), tgMonto: n => '$' + n,
  tpFirma: () => ({ cargadoPor: 'Nacho' }),
  movStock: m => MOVS.push(m),
  marcaCanon: m => /iphone|apple/i.test(m || '') ? 'iPhone' : String(m || '').replace(/^./, c => c.toUpperCase()),
  canjeAntesDeVender: () => true,
  _veElegirStock: p => ELEGIDOS.push(p.id),
  pvTexto: pagos => pagos.map(p => p.metodo + ' $' + p.monto).join(' + '),
  document: {
    getElementById: id => els[id] || null,
    createElement: () => {
      const n = nuevoEl('');
      // El recuadro del motivo: su select y su texto
      n._hijos = { '.vc-sincaja-sel': nuevoEl('sel'), '.vc-sincaja-txt': nuevoEl('txt') };
      return n;
    },
    head: { appendChild() {} },
  },
  db: { collection: c => ({ doc: id => ({ set: d => { ESCRITO.push({ c, id, d }); return Promise.resolve(); } }) }) },
};
ctx.CAJA_STOCK = [
  { id: 'a54', marca: 'Samsung', modelo: 'A54', almacenamiento: '128GB', estado: 'Nuevo', imei: '356111111167890', precio: 500000 },
  { id: 'a54b', marca: 'Samsung', modelo: 'Galaxy A54', almacenamiento: '128GB', estado: 'Nuevo', imei: '356111111100000', precio: 500000 },
  { id: 'i13', marca: 'iPhone', modelo: '13', almacenamiento: '128GB', estado: 'Usado', imei: '356000000012345', precio: 900000 },
  { id: 'vend', marca: 'Motorola', modelo: 'G32', vendido: true, imei: '356222222200001' },
];
vm.createContext(ctx);
vm.runInContext(leer('cruce-ventas.js'), ctx, { filename: 'cruce-ventas.js' });
vm.runInContext(leer('venta-control.js'), ctx, { filename: 'venta-control.js' });
const run = c => vm.runInContext(c, ctx);
const escribir = (o) => Object.keys(o).forEach(k => { els[k].value = o[k]; });

(async () => {
  console.log('\n1) La caja no vende "escrito a mano" un equipo que está en stock');
  const C = (d) => { const r = ctx.vcCandidatos(d, ctx.CAJA_STOCK); return (r.porImei ? 'imei:' : 'modelo:') + r.lista.map(p => p.id).join(','); };
  ok(C({ imei: '356000000012345' }) === 'imei:i13', 'con el IMEI entero, ese equipo');
  ok(C({ imei: '67890' }) === 'imei:a54', 'con el final del IMEI (si hay uno solo)');
  ok(C({ marca: 'Samsung', modelo: 'A54' }) === 'modelo:a54,a54b', 'por modelo: los dos A54');
  ok(C({ marca: 'iPhone', modelo: '13 Pro' }) === 'modelo:' && C({ modelo: '13' }) === 'modelo:', 'un 13 Pro no es un 13; y "13" solo, sin marca, no alcanza');
  ok(C({ imei: '356222222200001', modelo: 'G32' }) === 'modelo:', 'los vendidos no cuentan');

  ctx.vcVentaMontar();
  escribir({ 've-marca': 'Samsung', 've-modelo': 'A54' });
  els['ve-modelo']._oyentes.input();
  const h = els['ve-sugeridos'].innerHTML;
  ok(!els['ve-sugeridos'].classList.contains('hidden') && /Hay 2 así en el stock/.test(h) && /vcElegir\('a54'\)/.test(h) && /vcElegir\('a54b'\)/.test(h), 'mientras escribís, aparecen los del stock: "¿es alguno de estos?"');
  ok(/No es ninguno: es otro equipo/.test(h), 'y "No es ninguno: es otro equipo"');
  ok(ctx.vcPuedeVender() === false && /elegilo, o tocá "Es otro equipo"/.test(TOASTS.pop()[0]), 'si querés vender sin elegir, frena');
  ctx.vcElegir('a54b');
  ok(ELEGIDOS.join() === 'a54b' && els['ve-sugeridos'].classList.contains('hidden'), '"Es este" ata la venta a ese equipo');
  ctx.vcVentaMontar(); ELEGIDOS.length = 0;
  escribir({ 've-marca': 'Samsung', 've-modelo': 'A54' });
  ctx.vcSugerir();
  ctx.vcEsOtro();
  ok(ctx.vcPuedeVender() === true, '"Es otro equipo": deja vender (se carga al stock)');
  ctx.vcVentaMontar();
  escribir({ 've-imei': '356000000012345', 've-marca': '', 've-modelo': 'algo' });
  ctx.vcSugerir(); ctx.vcEsOtro();
  ok(ctx.vcPuedeVender() === false && /Ese IMEI es de un equipo del stock/.test(TOASTS.pop()[0]) && !/vcEsOtro/.test(els['ve-sugeridos'].innerHTML),
    'con el MISMO IMEI no hay "es otro": hay que elegirlo');
  ctx.vcVentaMontar();
  escribir({ 've-imei': '', 've-marca': 'Xiaomi', 've-modelo': 'Redmi 13' });
  ok(ctx.vcPuedeVender() === true, 'un equipo que no está en el stock se vende de una');

  const id = await ctx.vcAltaEnVenta({ marca: 'Xiaomi', modelo: 'Redmi 13', precio: 300000, imei: '356333333333333', estado: 'Nuevo' }, { costo: 200000 });
  const w = ESCRITO[0];
  ok(w && w.c === 'stock' && w.id === id && w.d.origen === 'venta-caja' && w.d.vendido === false && w.d.costo === 200000 && w.d.imei === '356333333333333' && w.d.cargadoPor === 'Nacho',
    'y se da de alta en el stock (después la venta lo marca vendido): queda en el registro', w);
  ok(MOVS[0] && MOVS[0].motivo === 'alta' && /se cargó al venderlo/.test(MOVS[0].detalle), 'anotado en Movimientos de stock');
  ok(ctx.CAJA_STOCK.some(p => p.id === id), 'y ya está en la lista de la caja');

  const cj = leer('caja.js');
  ok(/if \(typeof vcPuedeVender === 'function' && !vcPuedeVender\(\)\) return;/.test(cj), 'caja.js: "Vender" frena si no lo elegiste');
  ok(/if \(!_veStockId && typeof vcAltaEnVenta === 'function'\) \{\s*_veStockId = await vcAltaEnVenta\(d, \{ costo: costoNuevo \}\);/.test(cj), 'caja.js: el que no estaba se carga y se vende en el mismo paso');
  ok(/categoria === 'Venta equipo'[\s\S]{0,300}_cart\.some\(it => it && it\.source === 'equipo'\)[\s\S]{0,400}openVentaEqModal\(\)/.test(cj), 'el ➕ con "Venta equipo" escrito a mano te pasa a 🧾 Venta de equipo');
  ok(/id="ve-sugeridos"/.test(leer('caja.html')) && /<script src="cruce-ventas\.js"><\/script>\s*<script src="venta-control\.js"><\/script>/.test(leer('caja.html')), 'caja.html: el lugar de las sugerencias y los archivos');

  console.log('\n2) "Registrar en caja" destildado pide el motivo');
  ctx.vcSinCajaMontar('ve-reg-caja');
  const box = els['ve-reg-caja-motivo'];
  ok(box && /Sin pasar por la caja: ¿por qué\?/.test(box.innerHTML) && box.classList.contains('hidden'), 'un recuadro escondido con el motivo');
  ok(ctx.vcSinCajaLeer('ve-reg-caja') === null, 'tildada: va a la caja, no pregunta');
  els['ve-reg-caja'].checked = false; els['ve-reg-caja']._oyentes.change();
  ok(!box.classList.contains('hidden'), 'al destildarla aparece');
  ok(/elegí por qué/.test(ctx.vcSinCajaLeer('ve-reg-caja').error), 'sin motivo no deja vender');
  box._hijos['.vc-sincaja-sel'].value = 'Otro';
  ok(/Contá en dos palabras/.test(ctx.vcSinCajaLeer('ve-reg-caja').error), '"Otro" pide escribirlo');
  box._hijos['.vc-sincaja-txt'].value = 'lo pagó con transferencia a Alan';
  ok(ctx.vcSinCajaLeer('ve-reg-caja').motivo === 'lo pagó con transferencia a Alan', 'con el motivo, sigue');
  ctx.vcSinCajaAvisar('Samsung A54', 500000, 'lo pagó con transferencia a Alan');
  ok(/SIN pasar por la caja/.test(TG[0]) && /Samsung A54/.test(TG[0]) && /transferencia a Alan/.test(TG[0]) && /Nacho/.test(TG[0]), 'le avisa al dueño por Telegram, con quién fue');
  ctx.vcSinCajaReset('ve-reg-caja');
  ok(els['ve-reg-caja'].checked === true && box.classList.contains('hidden') && box._hijos['.vc-sincaja-sel'].value === '', 'la próxima venta arranca tildada y limpia');
  const ap = leer('app.js');
  ok(/vcSinCajaMontar\('sell-caja-check'\); vcSinCajaReset\('sell-caja-check'\);/.test(ap), 'Stock: la casilla arranca SIEMPRE tildada (antes quedaba como la dejó la venta anterior)');
  ok(/vcSinCajaLeer\('sell-caja-check'\)/.test(ap) && /stockUpdate\.sinCajaMotivo = sinCaja\.motivo/.test(ap) && /vcSinCajaAvisar\(/.test(ap), 'Stock: pide el motivo, lo anota en el equipo y avisa');
  ok(/vcSinCajaLeer\('ve-reg-caja'\)/.test(cj) && /upd\.sinCajaMotivo = sinCaja\.motivo/.test(cj), 'caja: igual');

  console.log('\n3) Modificar en la caja la venta de un equipo corrige el equipo');
  const prev = { tipo: 'ingreso', categoria: 'Venta equipo', itemSource: 'equipo', itemId: 'a54', monto: 500000, metodoPago: 'Efectivo', gananciaARS: 100000, montoEquipo: 500000, clienteNombre: 'Juan' };
  let r = ctx.vcEdicionEquipo(prev, { tipo: 'ingreso', monto: 480000, metodoPago: 'Efectivo', clienteNombre: 'Juan' });
  ok(r && r.id === 'a54' && r.stockUpd['ventaComprobante.precio'] === 480000 && r.movUpd.gananciaARS === 80000 && r.movUpd.montoEquipo === 480000, 'otro precio: el comprobante del equipo y la ganancia se corren igual', r);
  r = ctx.vcEdicionEquipo(prev, { tipo: 'ingreso', monto: 500000, metodoPago: 'Transferencia', pagos: [{ metodo: 'Efectivo', monto: 100 }, { metodo: 'Dólares', monto: 400 }] });
  ok(r && r.stockUpd.forma_pago === 'Efectivo $100 + Dólares $400' && r.stockUpd['ventaComprobante.forma_pago'] === r.stockUpd.forma_pago && !('ventaComprobante.precio' in r.stockUpd), 'otra forma de pago (varias): el equipo también', r && r.stockUpd);
  r = ctx.vcEdicionEquipo(prev, { tipo: 'ingreso', monto: 500000, metodoPago: 'Efectivo', clienteNombre: 'Juan Pérez', clienteTel: '1122334455' });
  ok(r && r.stockUpd.clienteNombre === 'Juan Pérez' && r.stockUpd['ventaComprobante.clienteTel'] === '1122334455', 'el comprador también');
  ok(ctx.vcEdicionEquipo(prev, { tipo: 'ingreso', monto: 500000, metodoPago: 'Efectivo', clienteNombre: 'Juan' }) === null, 'si no cambió nada del equipo, no toca nada');
  // Venta desde Stock con seña: lo que entra es el saldo; el precio del equipo es saldo + seña
  r = ctx.vcEdicionEquipo({ tipo: 'ingreso', categoria: 'Venta', stockId: 'i13', monto: 700000, senaPrevia: 200000, metodoPago: 'Efectivo' }, { tipo: 'ingreso', monto: 650000, metodoPago: 'Efectivo' });
  ok(r && r.id === 'i13' && r.stockUpd['ventaComprobante.precio'] === 850000, 'con seña: el precio del equipo es lo cobrado + la seña', r);
  // Con funda: lo que entra es equipo + funda
  r = ctx.vcEdicionEquipo({ tipo: 'ingreso', categoria: 'Venta equipo', itemSource: 'equipo', itemId: 'a54', monto: 520000, montoProductos: 20000, metodoPago: 'Efectivo' }, { tipo: 'ingreso', monto: 510000, metodoPago: 'Efectivo' });
  ok(r && r.stockUpd['ventaComprobante.precio'] === 490000 && r.stockUpd['ventaComprobante.precioTotal'] === 510000, 'con funda: se le resta lo de la funda', r && r.stockUpd);
  ok(ctx.vcEdicionEquipo({ tipo: 'ingreso', categoria: 'Reparación', monto: 1 }, { tipo: 'ingreso', monto: 2 }) === null, 'un movimiento que no es de un equipo: nada');
  ok(/const eqSync = \(typeof vcEdicionEquipo === 'function'\) \? vcEdicionEquipo\(prevMov, data\) : null;/.test(cj)
     && /db\.collection\('stock'\)\.doc\(eqSync\.id\)\.update\(eqSync\.stockUpd\)/.test(cj), 'caja.js: al guardar la edición, actualiza el equipo');

  console.log('\n4) El costo');
  ok(ctx.vcPedirCosto(ctx.CAJA_STOCK[0], false) === 0, 'si vende un empleado no se pregunta (no ven los costos)');
  ok(ctx.vcPedirCosto({ costo: 100 }, true) === 0, 'si ya tiene costo, no se pregunta');
  PROMPT = '$ 320.000';
  ok(ctx.vcPedirCosto(ctx.CAJA_STOCK[0], true) === 320000, 'vende el dueño y no tiene costo: lo pide');
  PROMPT = '';
  ok(ctx.vcPedirCosto(ctx.CAJA_STOCK[0], true) === 0, 'vacío = sigue sin costo');
  ok(/vcPedirCosto\(p, typeof OWNER_MODE !== 'undefined' && OWNER_MODE\)/.test(ap) && /stockUpdate\.costo = costoNuevo; if \(p\) p\.costo = costoNuevo;/.test(ap), 'Stock: lo pide al vender en modo dueño y lo guarda (y la ganancia sale con él)');
  ok(/!\(costo > 0\) && typeof OWNER_MODE !== 'undefined' && OWNER_MODE\s*&& typeof vcConfirmarSinCosto === 'function' && !vcConfirmarSinCosto\(\)/.test(ap), 'Stock: al cargar en modo dueño sin costo, pregunta');
  ok(/window\._precioUSD != null\) document\.getElementById\('fi-precio'\)\.value = window\._precioUSD/.test(ap), 'y si volvés a ponerlo, el precio en u$ no se pierde');
  ok(/const _veEsDueno = typeof _cajaIsOwner !== 'undefined' && !!_cajaIsOwner;/.test(cj) && /if \(costoNuevo > 0\) upd\.costo = costoNuevo;/.test(cj), 'caja: lo mismo en modo dueño');
  ok(/Sin costo cargado: la ganancia de esta venta no se sabe/.test(cj), 'y el aviso de Telegram dice cuando una venta salió sin costo');
  ok(/<script defer src="venta-control\.js"><\/script>/.test(leer('index.html')), 'index.html carga venta-control.js');

  console.log('\n5) Las puntas sueltas (20/12)');
  ok(/if \(!itemsRevert\.length && movData\.stockId && !movData\.esSena && !movData\.canjeId\) \{\s*itemsRevert\.push\(\{ id: movData\.stockId, source: 'equipo'/.test(cj),
    'borrar en la caja una venta hecha desde Stock devuelve el equipo (no las señas ni el plan canje)');
  ok(/if \(vendedorActivo && !editingMovId\) data\.vendedor = vendedorActivo;/.test(cj), 'editar un movimiento no cambia quién vendió');

  console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
  process.exit(fails ? 1 : 0);
})();
