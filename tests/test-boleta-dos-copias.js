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
ok((cli.match(/GARANTÍA 90 DÍAS/g) || []).length === 1, 'la garantía aparece una sola vez por hoja');
ok(/lo completa el local al entregarte el equipo/.test(cli) && /Garantía hasta/.test(cli), 'en el original, al entregar se anota la fecha y hasta cuándo');
ctx.E = Object.assign({}, ctx.R, { fechaEntrega: '2026-12-20T15:00:00.000Z' });
const [cliE, locE] = hojas(vm.runInContext('_buildA5(E)', ctx));
ok(/<b>20\/12\/2026<\/b>/.test(cliE) && /<b>20\/03\/2027<\/b>/.test(cliE), 'si ya se entregó y se reimprime, salen las fechas: 20/12 → garantía hasta 20/03/2027', cliE.match(/Entregado el:.{0,80}/));
ok(/<b>20\/03\/2027<\/b>/.test(locE), 'también en la copia del local');
ctx.S = Object.assign({}, ctx.R, { diasGarantia: 0 });
ok(/GARANTÍA 30 DÍAS/.test(hojas(vm.runInContext('_buildA5(S)', ctx))[0]), 'sin garantía cargada, la mínima legal (30 días)');

console.log('\n4) Solo la del cliente');
const una = hojas(vm.runInContext('_buildA5(R, true)', ctx));
ok(una.length === 1 && /Original · para el cliente/.test(una[0]), 'reimprimir "solo la del cliente" o la imagen por WhatsApp: una sola hoja');

console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
process.exit(fails ? 1 : 0);
