// 🕘 Horario nuevo del local (08/12/2026): lunes y martes de 9:30 a 19:30,
// de miércoles a sábado de 9:30 a 20.
//
// Lo que pidió Alan: "editar los horarios de WhatsApp". El horario está en
// varios lados: los estados del día (estados.js, guardados en Firestore), el
// {HORARIO} de los mensajes (Datos del negocio → Extra, también en Firestore),
// y la hora de cierre que usan las horas del personal, el "falta cerrar la
// caja" y los avisos. Con 19:30 fijo, de miércoles a sábado se le cortaba
// media hora a los empleados y avisaba el cierre con el local abierto.
const fs = require('fs'), vm = require('vm'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');
const modulo = src => import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
const ms = (dia, hh) => Date.parse(`${dia}T${hh}:00-03:00`);

(async () => {

// 2026-12-08 es martes; 2026-12-09, miércoles; 2026-12-12, sábado; 2026-12-13, domingo
console.log('\n1) Horas del personal: el cierre depende del día');
const hctx = { console, Math, Date, JSON, Number, String, Array, Object, Set, isNaN };
vm.createContext(hctx);
vm.runInContext(leer('horas.js'), hctx, { filename: 'horas.js' });
const hrun = (c, v) => { hctx._v = v; return vm.runInContext(c, hctx); };
ok(hrun("horasCierreDe('2026-12-07')") === '19:30' && hrun("horasCierreDe('2026-12-08')") === '19:30', 'lunes y martes: 19:30');
ok(['09', '10', '11', '12'].every(d => hrun(`horasCierreDe('2026-12-${d}')`) === '20:00'), 'de miércoles a sábado: 20:00');
const F = (tipo, dia, hh) => ({ uid: 'nacho', nombre: 'nacho', tipo, ts: ms(dia, hh) });
const DESPUES = ms('2026-12-20', '10:00');
let t = hrun(`horasTurnos(_v, ${DESPUES})`, [F('entrada', '2026-12-09', '09:30'), F('salida', '2026-12-09', '20:00')]);
ok(t[0].min === 630 && !t[0].tope, 'un miércoles de 9:30 a 20: cuentan las 10 h 30 (antes cortaba a las 19:30)', t[0]);
t = hrun(`horasTurnos(_v, ${DESPUES})`, [F('entrada', '2026-12-12', '09:30')]);
ok(t[0].sinSalida && t[0].min === 630, 'sábado sin salida: se cuenta hasta las 20', t[0]);
t = hrun(`horasTurnos(_v, ${DESPUES})`, [F('entrada', '2026-12-08', '09:30'), F('salida', '2026-12-08', '20:00')]);
ok(t[0].min === 600 && t[0].tope, 'un martes, lo que pasa de las 19:30 sigue sin contar', t[0]);

console.log('\n2) "Falta cerrar la caja" (Para hacer hoy)');
const yctx = { console, Math, Date, JSON, Number, String, Array, Object, Set, Map, isNaN, document: { getElementById: () => null } };
vm.createContext(yctx);
vm.runInContext(leer('hoy.js'), yctx, { filename: 'hoy.js' });
const caja = (iso) => { yctx._v = { ahora: Date.parse(iso), repairs: [], caja: { arqueo: true, cierre: false, movs: [] }, pedidos: [] };
  return vm.runInContext('hoyItems(_v)', yctx).some(x => x.clave.startsWith('caja:')); };
ok(!caja('2026-12-09T19:45:00-03:00'), 'miércoles 19:45: todavía está abierto, no avisa');
ok(caja('2026-12-09T20:05:00-03:00'), 'miércoles 20:05: avisa');
ok(caja('2026-12-08T19:40:00-03:00'), 'martes 19:40: avisa (cierra 19:30)');

console.log('\n3) El aviso del servidor y GitHub');
const cron = leer('api/_cron-cierre-pendiente.js');
const m = await modulo(cron.replace(/^import .*$/m, 'const admin = {};').replace(/^import .*_avisar.*$/m, ''));
ok(m.cierreDe('2026-12-08') === '19:30' && m.cierreDe('2026-12-11') === '20:00', 'el push dice la hora de cierre de ese día');
ok(!/Pasaron las 19:30/.test(cron) && !/hasta las 19:30\./.test(cron), 'ya no tiene 19:30 escrito fijo');
const wf = leer('.github/workflows/notifications-cron.yml');
ok(/'30 22 \* \* 0,1,2'/.test(wf) && /'0 23 \* \* 3-6'/.test(wf), 'cierre pendiente: 19:30 dom/lun/mar, 20:00 de miércoles a sábado');
ok(/schedule == '30 22 \* \* 0,1,2' \|\| github\.event\.schedule == '0 23 \* \* 3-6'/.test(wf), 'y el job escucha los dos horarios');
ok(!/'30 22 \* \* \*'/.test(wf) && !/'0 23 \* \* \*'/.test(wf), 'no quedó el horario viejo de todos los días');
const nt = leer('notifications.js');
ok(/hLimit === 19 && mLimit === 30/.test(nt) && /hLimit = 20; mLimit = 0/.test(nt), 'el banner de la app también se corre a las 20 de miércoles a sábado');

console.log('\n4) Los estados del día (WhatsApp)');
const SETS = [];
let GUARDADO = { horarios: { lun: '9 a 19:30', mar: '9 a 19:30', mie: '9 a 19:30', jue: '9 a 19:30', vie: '9 a 19:30', sab: '9 a 13:30', dom: '10 a 13' }, color: '#123456' };
const ectx = { console, Math, JSON, Date, Number, String, Object, Array, isFinite, parseInt, parseFloat,
  setTimeout: f => f(), clearTimeout,
  document: { getElementById: () => null, querySelectorAll: () => [] }, window: {},
  db: { collection: () => ({ doc: () => ({ get: async () => ({ exists: !!GUARDADO, data: () => JSON.parse(JSON.stringify(GUARDADO)) }),
                                            set: async v => { SETS.push(JSON.parse(JSON.stringify(v))); } }) }) } };
ectx.globalThis = ectx;
vm.createContext(ectx);
vm.runInContext(leer('estados.js'), ectx, { filename: 'estados.js' });
const erun = c => vm.runInContext(c, ectx);
await erun('estCargar()');
let h = erun('EST_CFG.horarios');
ok(h.lun === '9:30 a 19:30' && h.mar === '9:30 a 19:30', 'lo guardado viejo se pasa al nuevo: lunes y martes 9:30 a 19:30', h);
ok(['mie', 'jue', 'vie', 'sab'].every(k => h[k] === '9:30 a 20'), 'de miércoles a sábado 9:30 a 20', h);
ok(h.dom === '10 a 13', 'el domingo no se toca');
ok(erun('EST_CFG.color') === '#123456', 'lo demás queda como estaba');
ok(erun('_estMigrado') === true, 'y avisa que hay que rehacer las imágenes');
// Ya migrado: lo que Alan toque a mano después no se vuelve a pisar
GUARDADO = { horarios: { mie: '10 a 18' }, horariosV: 2 };
await erun('estCargar()');
ok(erun('EST_CFG.horarios.mie') === '10 a 18' && erun('_estMigrado') === false, 'una vez hecho, no vuelve a pisar lo que se cambie a mano');
// Sin nada guardado: ya arranca con el nuevo, y queda marcado para no pisarlo después
GUARDADO = null;
await erun('estCargar()');
ok(erun('EST_CFG.horarios.sab') === '9:30 a 20' && erun('EST_CFG.horariosV') === 2, 'sin nada guardado arranca con el nuevo (y marcado)');
ok(!/horariosV/.test(leer('estados.js').slice(leer('estados.js').indexOf('const EST_DEF'), leer('estados.js').indexOf('let EST_CFG'))),
   'la marca no está en EST_DEF (si estuviera, lo guardado viejo la heredaría y nunca se actualizaría)');
ok(/if \(_estMigrado\)[\s\S]{0,300}estGenerar\(/.test(leer('estados.js')), 'al abrir el cuadro, rehace las 7 imágenes solas');

console.log('\n5) El {HORARIO} de los mensajes (Datos del negocio → Extra)');
const uctx = { console, Math, JSON, Date, Number, String, Object, Array, RegExp, isNaN,
  document: { getElementById: () => null, addEventListener() {}, querySelectorAll: () => [] }, window: {}, navigator: {}, localStorage: { getItem: () => null, setItem() {} } };
uctx.globalThis = uctx;
vm.createContext(uctx);
vm.runInContext(leer('utils.js'), uctx, { filename: 'utils.js' });
const ex = v => { uctx._v = v; return vm.runInContext('tpHorarioEnExtra(_v)', uctx); };
const NUEVO = 'Lun y mar 9:30 a 19:30 · Mié a sáb 9:30 a 20';
ok(ex('@techpoint · Lun a Sáb 9 a 19') === '@techpoint · ' + NUEVO, 'cambia el horario viejo y deja el Instagram', ex('@techpoint · Lun a Sáb 9 a 19'));
ok(ex('Lunes a sábado de 9:30 a 19:30hs') === NUEVO, 'escrito largo también', ex('Lunes a sábado de 9:30 a 19:30hs'));
ok(ex('Lun-Sáb 9-19') === NUEVO, 'con guiones también');
ok(ex('') === NUEVO, 'vacío: pone el horario (antes salía "consultá horarios por acá")');
ok(ex('@techpoint') === '@techpoint · ' + NUEVO, 'sin horario: lo agrega');
ok(ex('@techpoint · ' + NUEVO) === '@techpoint · ' + NUEVO, 'ya está: no lo duplica');
ok(ex('Lun a Vie 9 a 19 · Sáb 9 a 13') === null, 'un horario que no sabe leer: no lo toca');
const app = leer('app.js');
ok(/tpHorarioEnExtra\(BIZ_DATA\.extra\)/.test(app) && /bizHorarioV: TP_HORARIO_V/.test(app) && /tpEsDueno\(\)/.test(app.slice(app.indexOf('bizHorarioV'), app.indexOf('bizHorarioV') + 300)),
   'se aplica una sola vez, desde la sesión del dueño');

console.log('\n6) Lo público y la IA');
ok(/9:30 a 20/.test(leer('equipos.html')) && !/Lunes a sábado de 9:30 a 19:30/.test(leer('equipos.html')), 'el catálogo /equipos');
ok(/Mié a sáb 9:30 a 20/.test(leer('lista-precios.js')), 'la lista de precios');
ok(/de miércoles a sábado de 9:30 a 20/.test(leer('api/ai.js')), 'la IA sabe el horario');

console.log(fails ? `\n✗ ${fails} fallaron` : '\n✓ todo bien');
process.exit(fails ? 1 : 0);
})();
