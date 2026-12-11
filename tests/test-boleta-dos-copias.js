// 🧾 Boleta de reparación en DOS hojas (Alan, 11/12). Antes salía una sola y
// se la llevaba el cliente: las firmas (conformidad al dejarlo, "recibí
// conforme" al retirarlo) se iban con él y el local no tenía nada firmado.
// Por WhatsApp no alcanza: muchos dejan su único celular.
const fs = require('fs'), vm = require('vm'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const ctx = { console, Date, Math, JSON, Number, String, Array, Object, TextEncoder, window: { _DAKI_NAME: 'TechPoint' },
  location: { origin: 'https://x' }, BIZ_DATA: { dir: 'Caseros', tel: '11' } };
ctx.globalThis = ctx; vm.createContext(ctx);
for (const f of ['qr.js', 'seguimiento.js', 'print.js']) vm.runInContext(fs.readFileSync(DIR + f, 'utf8'), ctx, { filename: f });
ctx.R = { id: 'r1', nOrden: 1523, nombre: 'Juan', tlf: '11', marca: 'Samsung', modelo: 'A32', arreglo: 'Módulo', monto: 85000, sena: 20000,
  fechaIngreso: '2026-12-11', diasGarantia: 90, tokenSeguimiento: 'k3n8x2p9qm4vb7ctd5ef' };
const hojas = html => html.split('<div class="tk">').slice(1);

console.log('\n1) Salen las dos');
const dos = hojas(vm.runInContext('_buildA5(R)', ctx));
ok(dos.length === 2, 'dos hojas: original del cliente y copia del local', dos.length);
const [cli, loc] = dos;
ok(/Original · para el cliente/.test(cli) && /Copia del local · firma el cliente/.test(loc), 'cada una dice de quién es');
ok(/\.tk \+ \.tk\{page-break-before:always\}/.test(fs.readFileSync(DIR + 'print.js', 'utf8')), 'cada una en su hoja');

console.log('\n2) Las firmas del cliente quedan en el local');
ok(/Conformidad del cliente al dejar el equipo/.test(loc) && /Firma del cliente/.test(loc), 'la copia del local: conformidad firmada al dejarlo');
ok(/Retiro del equipo · firma el cliente/.test(loc) && /DNI/.test(loc) && /Saldo abonado/.test(loc), 'y el "recibí conforme" con aclaración y DNI al retirarlo');
ok(!/Firma del cliente/.test(cli), 'el original del cliente no pide su firma (se la lleva)');
ok(/Recibió por TechPoint/.test(loc) && /recibió por TechPoint/.test(cli) && !/Firma del técnico/.test(cli + loc), 'firma "recibió por TechPoint" (antes decía "del técnico", pero recibe el del mostrador)');
ok(/Guardá este comprobante/.test(cli) && /Seguí tu reparación/.test(cli) && !/Seguí tu reparación/.test(loc), 'el original lleva el QR y el "guardalo"; la copia no');
ok(/CONDICIONES DEL SERVICIO|Condiciones del servicio/.test(cli) && /Condiciones del servicio/.test(loc), 'las condiciones van en las dos (el cliente firma que las acepta)');

console.log('\n3) La garantía corre desde la entrega');
ok(!/válida hasta/.test(cli + loc), 'ya no dice "válida hasta" contado desde el día del ingreso');
ok((cli.match(/GARANTÍA VÁLIDA POR 90 DÍAS/g) || []).length === 1 && /GARANTÍA VÁLIDA POR 90 DÍAS/.test(loc), 'dice "garantía válida por 90 días", una sola vez por hoja');
ok(!/Garantía hasta|vence el/.test(cli + loc), 'sin fecha de vencimiento para completar a mano (Alan: "garantía válida por tantos días")');
ok(/lo completa el local al entregarte el equipo/.test(cli) && /Entregado el/.test(cli), 'en el original, al entregar se anota la fecha');
ctx.E = Object.assign({}, ctx.R, { fechaEntrega: '2026-12-20T15:00:00.000Z' });
const [cliE, locE] = hojas(vm.runInContext('_buildA5(E)', ctx));
ok(/<b>20\/12\/2026<\/b>/.test(cliE) && /<b>20\/12\/2026<\/b>/.test(locE), 'si ya se entregó y se reimprime, sale la fecha de entrega en las dos', cliE.match(/Entregado el:.{0,80}/));
ctx.S = Object.assign({}, ctx.R, { diasGarantia: 0 });
ok(/GARANTÍA VÁLIDA POR 30 DÍAS/.test(hojas(vm.runInContext('_buildA5(S)', ctx))[0]), 'sin garantía cargada, la mínima legal (30 días)');

console.log('\n4) Original, copia o las dos (Alan, 11/12)');
const una = hojas(vm.runInContext("_buildA5(R, 'original')", ctx));
ok(una.length === 1 && /Original · para el cliente/.test(una[0]), 'solo el original: una hoja, la del cliente');
const cop = hojas(vm.runInContext("_buildA5(R, 'copia')", ctx));
ok(cop.length === 1 && /Copia del local/.test(cop[0]), 'solo la copia: una hoja, la del local');
ok(hojas(vm.runInContext("_buildA5(R, 'ambas')", ctx)).length === 2, 'las dos');
const pr = fs.readFileSync(DIR + 'print.js', 'utf8');
ok(/label: 'Las dos'/.test(pr) && /label: 'Solo el original'/.test(pr) && /label: 'Solo la copia'/.test(pr) && /label: 'No imprimir'/.test(pr), 'el cartel: las dos, original, copia o no imprimir');
const ing = pr.slice(pr.indexOf('async function imprimirIngresoReparacion'), pr.indexOf('async function imprimirEtiquetaIngreso'));
ok(/prElegirCopias\(/.test(ing) && !/_buildA5\(rep\)/.test(ing), 'al ingresar una reparación ya no sale sola: pregunta');
const pvt = pr.slice(pr.indexOf('function printVentaTicket'), pr.indexOf('function printVentaTicket') + 700);
ok(/formato === 'A5' && !cuales && !entregar\) \{\s*prElegirCopias/.test(pvt), 'al vender un equipo tampoco: pregunta');
ok(!/confirm\('🧾 ¿Imprimir comprobante de venta/.test(fs.readFileSync(DIR + 'app.js', 'utf8')), 'en Stock → Vender, el cartel reemplaza al "¿Imprimir?"');
// la venta en A5 también: original / copia
const PV = { p: { marca: 'Moto', modelo: 'G', precio: 1 }, businessName: 'TechPoint', fechaVenta: '11/12/2026', horaVenta: '', fGarantia: null, qrSvgWa: '' };
ctx.PV = PV;
const ventaHojas = c => (vm.runInContext(`_buildVentaA5(PV, ${c ? "'" + c + "'" : 'null'})`, ctx).match(/Original · cliente|Copia · negocio/g) || []).join();
ok(ventaHojas('original') === 'Original · cliente' && ventaHojas('copia') === 'Copia · negocio' && ventaHojas(null) === 'Original · cliente,Copia · negocio', 'comprobante de venta: original, copia o las dos');

console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
process.exit(fails ? 1 : 0);
