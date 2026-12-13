// Billetera: 📌 gastos fijos, 🤝 me deben / debo, 🔒 bloqueo con Face ID y
// 🗣️ "Oye Siri, ¿cuánta plata tengo?" (Alan, 13/12: eligió 1, 2, 9 y 10).
const fs = require('fs'), vm = require('vm'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');
const ctx = { console, Math, Date, JSON, Number, String, Array, Object, URLSearchParams, window: { BIL_AUTOARRANQUE: false }, localStorage: { getItem: () => null, setItem() {} } };
vm.createContext(ctx);
vm.runInContext(leer('billetera.js'), ctx, { filename: 'billetera.js' });
const run = c => vm.runInContext(c, ctx);
const src = leer('billetera.js');

(async () => {
  console.log('\n1) 📌 Gastos fijos');
  ok(run("bilVenceEn('2027-02', 31)") === '2027-02-28' && run("bilVenceEn('2026-12', 10)") === '2026-12-10', 'el "31" en febrero vence el último día');
  ctx.IT = [{ id: 'a', nombre: 'Alquiler', monto: 350000, dia: 10 }, { id: 'l', nombre: 'Luz', monto: 42000, dia: 14 }, { id: 'i', nombre: 'Internet', monto: 28000, dia: 5 }, { id: 's', nombre: 'Sueldo', monto: 450000, dia: 28 }];
  ctx.MV = [{ fijoId: 'i', fecha: '2026-12-05', tipo: 'egreso', monto: 28000 }];
  const est = JSON.parse(JSON.stringify(run("bilFijosEstado(IT, MV, '2026-12', '2026-12-13')")));
  const e = id => est.find(x => x.id === id).estado;
  ok(e('i') === 'pagado' && e('a') === 'vencido' && e('l') === 'pronto' && e('s') === 'pendiente', 'pagado (tiene su movimiento), vencido, vence pronto (≤3 días) y pendiente', est.map(x => [x.id, x.estado]));
  ok(est.map(x => x.id).join() === 'i,a,l,s', 'ordenados por día de vencimiento');
  ok(run("bilFijoArmar({ nombre: '', monto: 5, dia: 3 }, 'x').error") && run("bilFijoArmar({ nombre: 'Luz', monto: 5, dia: 40 }, 'x').error") && run("bilFijoArmar({ nombre: 'Luz', monto: 42000, dia: 14, cuenta: 'banco', cat: 'Servicios' }, 'n1').item.id") === 'n1', 'cargar uno pide nombre, monto y un día del 1 al 31');
  ok(/if \(f\.fijoId\) mov\.fijoId = f\.fijoId;/.test(src) && /fijoId: f\.id/.test(src), '"Pagar" arma el gasto y lo deja marcado como pago de ese fijo (queda ✅ Pagado)');
  ok(/_bilCol\(\)\.doc\('billetera-fijos'\)/.test(src) && /billetera: 'fijos', items/.test(src), 'la lista vive en la colección del dueño, con `billetera` (fuera de todas las sumas)');

  console.log('\n2) 🤝 Me deben / Debo');
  ctx.D = { id: 'd1', tipo: 'meDeben', quien: 'Juan', monto: 60000, de: 'negocio', pagos: [{ monto: 20000 }] };
  ok(run('bilDeudaSaldo(D)') === 40000, 'lo que queda: $60.000 menos lo que ya pagó = $40.000');
  const p1 = JSON.parse(JSON.stringify(run("bilDeudaPago(D, 15000, 'mp', '2026-12-13', 't')")));
  ok(!p1.cerrada && p1.pagos.length === 2 && p1.mov.tipo === 'ingreso' && p1.mov.monto === 15000 && p1.mov.cuenta === 'mp' && p1.mov.deudaId === 'd1' && !p1.mov.billetera, 'un pago parcial: entra a la billetera (negocio) en la cuenta elegida', p1);
  ok(run("bilDeudaPago(D, 40000, 'efectivo', 'f', 't').cerrada") === true, 'pagando todo, la deuda se cierra');
  ok(/no puede ser más/.test(run("bilDeudaPago(D, 50000, 'efectivo', 'f', 't').error")), 'no deja cobrar más de lo que queda');
  ctx.D2 = { id: 'd2', tipo: 'debo', quien: 'Celutec', monto: 1000, de: 'personal', pagos: [] };
  const p2 = run("bilDeudaPago(D2, 1000, 'banco', 'f', 't').mov");
  ok(p2.tipo === 'egreso' && p2.billetera === 'personal' && /Le pagué a Celutec/.test(p2.desc), 'lo que debo: al pagar sale plata (y en personal si era personal)');
  const nueva = JSON.parse(JSON.stringify(run("bilDeudaArmar({ dtipo: 'meDeben', quien: 'Ana', monto: '5000', mover: true, cuenta: 'efectivo' }, 'negocio', 'f', 't')")));
  ok(nueva.deuda.billetera === 'deuda' && nueva.deuda.saldo === undefined && nueva.mov && nueva.mov.tipo === 'egreso' && /Le presté a Ana/.test(nueva.mov.desc), 'anotar "le presté" con la plata que salió ahora: deuda + el gasto en la cuenta');
  ok(run("bilDeudaArmar({ dtipo: 'debo', quien: 'X', monto: 10, mover: false }, 'negocio', 'f', 't').mov") === null, 'sin tildar, solo queda anotada la deuda');

  console.log('\n3) 🔒 Bloqueo con Face ID (o PIN)');
  ok(run("bilDebeBloquear({ tipo: 'faceid' }, 0, 1e6)") === true && run('bilDebeBloquear(null, 0, 1e6)') === false, 'con el bloqueo activado, al abrir pide la cara; sin activar, nada');
  ok(run("bilDebeBloquear({ tipo: 'pin' }, 1e6, 1e6 + 60e3)") === false && run("bilDebeBloquear({ tipo: 'pin' }, 1e6, 1e6 + 3 * 60e3)") === true, 'vuelve a pedirla si quedó más de 2 minutos en segundo plano');
  ok(/isUserVerifyingPlatformAuthenticatorAvailable/.test(src) && /authenticatorAttachment: 'platform', userVerification: 'required'/.test(src) && /navigator\.credentials\.get/.test(src), 'Face ID con las llaves de acceso del iPhone (WebAuthn), con verificación obligatoria');
  ok(/hash: await bilHuella\('bil-pin:' \+ a\)/.test(src) && !/localStorage\.setItem\(BIL_BLOQ_LS, JSON\.stringify\(\{ tipo: 'pin', pin/.test(src), 'sin Face ID, un PIN (se guarda solo su huella)');
  ok(/function bilBloqueoOlvide/.test(src) && /signOut\(\)/.test(src), 'si falla, "Entrar con la contraseña" cierra la sesión y saca el bloqueo de ese aparato');
  ok(/body\.bil-bloqueada #bil-app/.test(leer('billetera.html')), 'mientras está bloqueada no se ve nada de atrás');

  console.log('\n4) 🗣️ "Oye Siri, ¿cuánta plata tengo?"');
  const ssrc = leer('api/_siri-saldo.js').replace("import admin from 'firebase-admin';", 'const admin = {};');
  const s = await import('data:text/javascript;base64,' + Buffer.from(ssrc).toString('base64'));
  ok(s.plataHablada(1850000) === 'un millón ochocientos cincuenta mil pesos' && s.plataHablada(2000000) === 'dos millones de pesos' && s.plataHablada(37500) === 'treinta y siete mil quinientos pesos' && s.plataHablada(-5000) === 'menos cinco mil pesos',
     'los montos en palabras, en pesos (Alan 13/12: con números, Siri los leía como dólares)');
  ok(s.plataHablada(21000) === 'veintiún mil pesos' && s.plataHablada(101000) === 'ciento un mil pesos' && s.plataHablada(1) === 'un peso' && s.plataHablada(100) === 'cien pesos' && s.plataHablada(1000) === 'mil pesos' && s.plataHablada(31500) === 'treinta y un mil quinientos pesos',
     'bien dicho: "veintiún mil", "ciento un mil", "un peso", "cien", "mil"');
  ok(!/\d/.test(s.plataHablada(2087654)), 'ni un número suelto en un monto');
  const h = s.huella('clave-de-prueba-larga-1234');
  ok(s.claveOk('clave-de-prueba-larga-1234', h) && !s.claveOk('otra-clave-de-prueba-9999', h) && !s.claveOk('corta', s.huella('corta')), 'solo con la clave buena (y larga)');
  const per = s.cuentasDe([{ tipo: 'ingreso', monto: 300000, cuenta: 'efectivo', ts: '2026-12-12T20:00:00Z' }, { tipo: 'egreso', monto: 45000, cuenta: 'mp', ts: '2026-12-12T21:00:00Z' },
    { tipo: 'ingreso', monto: 999, cuenta: 'efectivo', ts: '2026-11-01T00:00:00Z' }, { tipo: 'ajuste', monto: -5, desc: 'Billetera: empecé de cero', ts: '2026-12-12T22:00:00Z' }], '2026-12-01T02:59:59.999Z', []);
  ok(per.efectivo === 300000 && per.mp === -45000, 'lo personal con la misma regla que la Billetera (desde el arranque, sin los ajustes del cero)', per);
  ok(s.fijosPendientes([{ id: 'a', nombre: 'Alquiler', monto: 1 }, { id: 'b', nombre: 'Luz', monto: 2 }], [{ fijoId: 'a' }]).map(x => x.id).join() === 'b', 'los gastos fijos que faltan pagar este mes');
  const t = s.textoSaldo({ neg: { efectivo: 920000, banco: 610000, mp: 320000 }, per: { efectivo: 300000, banco: 0, mp: -63000 }, pendientes: [{ nombre: 'Alquiler', monto: 350000 }, { nombre: 'Luz', monto: 42000 }] });
  ok(/^Tenés dos millones ochenta y siete mil pesos en total\./.test(t) && /novecientos veinte mil pesos en efectivo/.test(t) && /Personal, doscientos treinta y siete mil pesos/.test(t) && /falta pagar alquiler y luz: trescientos noventa y dos mil pesos/.test(t), 'lo que dice Siri: total, negocio por cuenta, personal y lo que falta pagar', t);
  ok(/tarea\) \|\| ''\) === 'siri-saldo'\) \{\s*const mod = await import\('\.\/_siri-saldo\.js'\)/.test(leer('api/cron.js')) && JSON.parse(leer('vercel.json')).rewrites.some(r => r.source === '/api/siri' && r.destination === '/api/cron?tarea=siri-saldo'),
     '/api/siri va por api/cron.js (no suma función en Vercel), con su propia clave');
  ok(/doc\('billetera-siri'\)\.set\(\{ billetera: 'config', tipo: 'siri', hash: await bilHuella\(clave\)/.test(src) && /col\.doc\('billetera-siri'\)\.get\(\)/.test(leer('api/_siri-saldo.js')),
     'la huella de la clave va en la colección del dueño (no en config, donde escriben los empleados)');

  console.log('\n4b) 📊 Cómo va la caja · ✅ Listos · 💲 Cuánto sale · 🔎 Buscar orden');
  const rc = s.resumenCaja([{ tipo: 'ingreso', monto: 100000, metodoPago: 'Efectivo' }, { tipo: 'ingreso', monto: 50000, metodoPago: 'Efectivo', metodoPago2: 'Transferencia', monto2: 20000 },
    { tipo: 'ingreso', monto: 40000, metodoPago: 'Tarjeta débito' }, { tipo: 'egreso', monto: 5000, categoria: 'Compra repuesto' }, { tipo: 'egreso', monto: 30000, categoria: 'Retiro dueño' }], 2, 1);
  ok(rc.ventas === 190000 && rc.n === 3 && rc.efectivo === 130000 && rc.digital === 60000 && rc.gastos === 5000 && rc.retiros === 30000, 'la caja del día: ventas, efectivo y digital, gastos y retiros aparte', rc);
  const tc = s.textoCaja(rc);
  ok(/^Hoy se vendieron ciento noventa mil pesos en 3 ventas: ciento treinta mil pesos en efectivo y sesenta mil pesos por transferencia/.test(tc) && /Retiraste treinta mil pesos/.test(tc) && /Entraron 2 reparaciones y se entregó 1\./.test(tc), 'lo que dice Siri del día', tc);
  ok(s.textoCaja(s.resumenCaja([], 0, 0)) === 'Hoy todavía no hay movimientos en la caja.', 'sin movimientos, lo dice');
  const tl = s.textoListos([{ estado: 'listo', marca: 'Samsung', modelo: 'A32', nombre: 'Juan Pérez', fechaListo: '2026-12-10T10:00:00Z' },
    { estado: 'listo', marca: 'iPhone', modelo: '11', nombre: 'Ana', estadoHistorial: [{ estado: 'listo', fecha: '2026-12-13T12:00:00Z' }] }, { estado: 'reparando', marca: 'X' }], '2026-12-13');
  ok(tl === 'Hay 2 equipos listos para entregar: el Samsung A32 de Juan, hace 3 días; el iPhone 11 de Ana, desde hoy.', 'equipos listos: cuántos, de quién y hace cuánto (el más viejo primero)', tl);
  ok(s.textoListos([], 'x') === 'No hay equipos listos para entregar.', 'si no hay, lo dice');
  const L = [{ tipo: 'Pantalla / Módulo', equipo: 'Samsung A32', precio: 85000 }, { tipo: 'Pantalla / Módulo', equipo: 'Samsung A32 5G', precio: 95000 },
    { tipo: 'Batería', equipo: 'Samsung A32', precio: 30000 }, { tipo: 'Batería', equipo: 'iPhone 11', precio: 45000 }, { tipo: 'Batería', equipo: 'iPhone 11 Pro', precio: 55000 }];
  ok(s.textoPrecio(L, 'cuánto sale el módulo del A32') === 'El módulo del Samsung A32 sale ochenta y cinco mil pesos.', '"el módulo del A32": el A32 justo (no el A32 5G)');
  ok(s.textoPrecio(L, 'módulo del a 32 5g') === 'El módulo del Samsung A32 5G sale noventa y cinco mil pesos.' && s.textoPrecio(L, 'batería del iPhone 11') === 'La batería del iPhone 11 sale cuarenta y cinco mil pesos.', 'con "5G" o "iPhone 11" encuentra el que es');
  ok(/^Encontré 2: el módulo del Samsung A32, ochenta y cinco mil pesos; la batería del Samsung A32, treinta mil pesos\.$/.test(s.textoPrecio(L, 'cuánto sale el A32')), 'sin decir qué arreglo, dice todos los de ese equipo');
  ok(/^No encontré el módulo del MOTO G20/.test(s.textoPrecio(L, 'módulo del Moto G20')) && /^Decime de qué equipo/.test(s.textoPrecio(L, 'cuánto sale')), 'si no está o no se entendió el equipo, lo dice');
  const sv = leer('api/_siri-saldo.js');
  ok(/que === 'caja'/.test(sv) && /que === 'listos'/.test(sv) && /que === 'precio'/.test(sv) && sv.indexOf("que === 'caja'") > sv.indexOf('claveOk(clave'), 'las tres respuestas nuevas piden la misma clave (van después de revisarla)');
  const ap = leer('app.js');
  ok(/const nOrdenSiri = parseInt\(params\.get\('orden'\), 10\)/.test(ap) && /abrirRepairPorOrden\(nOrdenQr, soloFicha\)/.test(ap) && /soloFicha && typeof openRepairDetail === 'function'\) \? openRepairDetail\(id\)/.test(ap),
     '"Buscar orden": index.html?orden=N abre la ficha común (el QR de la etiqueta, ?r=N, sigue igual)');
  ok(/&que=caja/.test(src) && /&que=listos/.test(src) && /&que=precio&q=/.test(src) && /index\.html\?orden=/.test(src), 'en ⚙️ Ajustes → Atajos de Siri están los cinco, con su link');

  console.log('\n5) Nada de esto se suma como plata');
  ok(/filter\(m => m && !m\.billetera\)/.test(leer('caja_extra.js')) && /filter\(m => !m\.billetera\)/.test(src), 'fijos, deudas y la clave llevan `billetera`: quedan afuera de la Caja Dueño, el Recalcular y la Billetera');

  console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
  process.exit(fails ? 1 : 0);
})();
