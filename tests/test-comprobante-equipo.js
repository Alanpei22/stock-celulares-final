// 🧾 Venta de un equipo en la caja: ¿comprobante A5 o ticket de 58mm?
// (comprobante-venta.js + caja.js). Alan (24/12): "en la caja, los equipos que
// se venden, den la opción de imprimir comprobante ticket o comprobante A5".
const fs = require('fs'), vm = require('vm'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');

const els = {}, LLAMADAS = [], LS = {};
function nuevoEl(id) {
  return { id, innerHTML: '', style: {}, _timer: null, onclick: null,
    querySelector(sel) { const k = sel.replace('#', ''); this._b = this._b || {}; return this.innerHTML.includes(`id="${k}"`) ? (this._b[k] = this._b[k] || nuevoEl(k)) : null; },
    remove() { delete els[this.id]; } };
}
const ctx = {
  console, Math, Number, String, Array, Object, JSON, Date, Set, Map, Promise,
  setTimeout: () => 1, clearTimeout: () => {},
  toast: () => {},
  localStorage: { getItem: k => LS[k] || null, setItem: (k, v) => { LS[k] = String(v); } },
  document: { getElementById: id => els[id] || null, createElement: () => nuevoEl(''), body: { appendChild: n => { els[n.id] = n; } } },
  printVentaTicket: (id, datos, f) => LLAMADAS.push(['a5', id, datos && datos.marca, f]),
};
vm.createContext(ctx);
vm.runInContext(leer('comprobante-venta.js'), ctx, { filename: 'comprobante-venta.js' });
ctx.imprimirComprobanteVenta = (id, mov) => LLAMADAS.push(['ticket', id]);
ctx.whatsappComprobanteVenta = (id, mov) => LLAMADAS.push(['wa', id]);

console.log('\n1) Al vender un equipo: "¿Qué comprobante le das?"');
const mov = { id: 'm1', tipo: 'ingreso', categoria: 'Venta equipo', descripcion: 'Venta: Samsung A54 · IMEI 356111111167890', monto: 500000, metodoPago: 'Efectivo', createdAt: '2026-12-24T15:00:00Z', garantiaMeses: 3 };
ctx.ofrecerComprobanteEquipo({ stockId: 's1', datos: { marca: 'Samsung', modelo: 'A54' }, movId: 'm1', mov });
let b = els['cv-barra'];
ok(b && /¿Qué comprobante le das\?/.test(b.innerHTML) && /Hoja A5/.test(b.innerHTML) && /Ticket/.test(b.innerHTML) && /58mm/.test(b.innerHTML) && /WhatsApp/.test(b.innerHTML) && /id="cv-no"/.test(b.innerHTML), 'A5, ticket, WhatsApp o no');
b.querySelector('#cv-a5').onclick();
ok(LLAMADAS.pop().join() === 'a5,s1,Samsung,A5' && !els['cv-barra'], '📄 A5: el comprobante de siempre (con original y copia)');
ok(LS.cvEquipoComprobante === 'a5', 'y se acuerda de la elección');
ctx.ofrecerComprobanteEquipo({ stockId: 's1', datos: {}, movId: 'm1', mov });
els['cv-barra'].querySelector('#cv-imp').onclick();
ok(LLAMADAS.pop().join() === 'ticket,m1', '🎫 Ticket: el de 58mm');
ctx.ofrecerComprobanteEquipo({ stockId: 's1', datos: {}, movId: 'm1', mov });
b = els['cv-barra'];
ok(b.innerHTML.indexOf('id="cv-imp"') < b.innerHTML.indexOf('id="cv-a5"') && /btn-primary" style="flex:1 1 40%" id="cv-imp"/.test(b.innerHTML), 'la próxima vez, lo último que eligió aparece primero');
b.querySelector('#cv-wa').onclick();
ok(LLAMADAS.pop().join() === 'wa,m1', '🟢 WhatsApp: el ticket por WhatsApp');
ctx.ofrecerComprobanteEquipo({ stockId: 's1', datos: {} });
b = els['cv-barra'];
ok(/Hoja A5/.test(b.innerHTML) && !/id="cv-imp"/.test(b.innerHTML) && !/id="cv-wa"/.test(b.innerHTML), 'sin cobro en la caja ("Registrar en caja" destildado): solo el A5 (el ticket necesita el cobro para numerarse)');

console.log('\n2) El ticket de 58mm de un equipo');
const R = m => JSON.parse(JSON.stringify(ctx._cvRenglones(m))).map(r => `${r.nombre}|${r.total}`).join(' ; ');
ok(R(mov) === 'Venta: Samsung A54 · IMEI 356111111167890|500000', 'equipo solo: un renglón con el IMEI');
ok(R({ descripcion: 'Venta: Samsung A54 · IMEI 356111111167890 + Funda', monto: 510000, montoEquipo: 500000, montoProductos: 10000,
  items: [{ source: 'producto', nombre: 'Funda', qty: 1, precioUnit: 10000 }] }) === 'Samsung A54 · IMEI 356111111167890|500000 ; Funda|10000',
  'equipo + funda: antes salía solo la funda; ahora el equipo primero');
ok(R({ descripcion: 'Venta: iPhone 15 · canje: iPhone 12 ($400.000)', monto: 600000, montoEquipo: 1000000, montoCanje: 400000, canje: { equipo: 'iPhone 12' } })
  === 'iPhone 15|1000000 ; Entregó en parte de pago (iPhone 12)|-400000', 'con canje: el equipo y lo que entregó (el total da lo que pagó)');
const html = ctx.ticketVentaHtml(mov, '000123');
ok(/Garantía: 3 meses/.test(html) && /hasta el 24\/03\/2027/.test(html), 'el ticket dice la garantía y hasta cuándo');
ok(!/Garantía/.test(ctx.ticketVentaHtml({ monto: 1000, descripcion: 'Funda', createdAt: mov.createdAt }, '000124')), 'una venta común no dice garantía');

console.log('\n3) Enganches en la caja');
const cj = leer('caja.js');
ok(/ofrecerComprobanteEquipo\(\{ stockId: _stockIdComp, datos: d, movId, mov: movDatos \}\)/.test(cj), '🧾 Venta de equipo: ofrece A5 o ticket (antes, siempre A5)');
ok(/if \(d\.garantiaMeses > 0\) data\.garantiaMeses = d\.garantiaMeses;/.test(cj), 'el cobro guarda la garantía (para el ticket)');
ok(/const eqIt = Array\.isArray\(data\.items\)[\s\S]{0,400}ofrecerComprobanteEquipo\(\{ stockId: eqIt\.id/.test(cj), 'un equipo vendido en el carrito del ➕ también ofrece el A5 (antes solo el ticket)');

console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
process.exit(fails ? 1 : 0);
