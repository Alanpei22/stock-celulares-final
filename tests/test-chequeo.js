// Chequeo de caja obligatorio.
//
// El dueño pone horarios (14:00, 20:00…). Llegada la hora la app se traba en
// todos los celulares hasta que alguien cuente el efectivo. Dos cosas que no
// se negocian y que esta prueba vigila:
//
//   · es a CIEGAS — la pantalla nunca dice cuánto tendría que haber. Si el que
//     cuenta ve el número, no está contando: está copiando.
//   · si falla el guardado, la app se destraba igual. La persona contó la
//     plata; trabarle el mostrador porque se cayó internet es peor.
const fs = require('fs'), vm = require('vm'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };

// ── DOM de mentira ──────────────────────────────────────────
const els = {};
function mk(id) {
  const e = {
    value: '', textContent: '', innerHTML: '', disabled: false, checked: false, style: {},
    classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); },
                 toggle(c, f) { f ? this._s.add(c) : this._s.delete(c); }, contains(c) { return this._s.has(c); } },
    appendChild() {}, focus() {}, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [],
  };
  let _id = id || '';
  Object.defineProperty(e, 'id', { get: () => _id, set: v => { _id = v; els[v] = e; } });
  if (id) els[id] = e;
  return e;
}

// ── Firestore de mentira ────────────────────────────────────
const BASE = { caja_chequeos: {}, caja_chequeos_detalle: {}, config: {} };
let FALLAR = null;          // colección que rechaza escrituras
const LEIDAS = [];
const ESCUCHAS = [];        // listeners abiertos { ruta, cb }
function col(nombre) {
  return {
    doc: id => ({
      get: async () => { LEIDAS.push(nombre + '/' + id); const d = BASE[nombre][id]; return { exists: !!d, data: () => d }; },
      onSnapshot: (cb) => {
        LEIDAS.push(nombre + '/' + id + ' (listener)');
        ESCUCHAS.push({ ruta: nombre + '/' + id, cb });
        cb({ exists: !!BASE[nombre][id], data: () => BASE[nombre][id] });
        return () => { ESCUCHAS.length = 0; };
      },
      set: async data => {
        if (FALLAR === nombre) throw new Error('permission-denied');
        BASE[nombre][id] = JSON.parse(JSON.stringify(data));
      },
    }),
    where: (campo, _op, val) => ({ get: async () => ({
      docs: Object.values(BASE[nombre]).filter(d => d[campo] === val).map(d => ({ data: () => d })),
    }) }),
  };
}

const TOASTS = [];
const LS = {};
let AHORA = '2026-09-23T13:00:00-03:00';
let PIN_PEDIDO = null;
const APIS = [];                              // llamadas a /api
let NOTIF_CFG = { telegram: { enabled: true } };

const ctx = {
  console, JSON, Math, Object, Number, String, Array, Promise, Set,
  setInterval: () => 0, clearInterval: () => {}, clearTimeout: () => {}, setTimeout: f => { f(); return 0; },
  Date: class extends Date {
    constructor(...a) { super(...(a.length ? a : [AHORA])); }
    static now() { return new Date(AHORA).getTime(); }
  },
  document: {
    getElementById: id => els[id] || null,
    createElement: () => mk(''),
    addEventListener() {},
    body: { style: {}, appendChild() {}, classList: {
      _s: new Set(),
      add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); },
      toggle(c, f) { f ? this._s.add(c) : this._s.delete(c); }, contains(c) { return this._s.has(c); },
    } },
  },
  localStorage: { getItem: k => (k in LS ? LS[k] : null), setItem: (k, v) => { LS[k] = String(v); }, removeItem: k => { delete LS[k]; } },
  location: { href: '' },
  db: { collection: col },
  toast: (m, t) => TOASTS.push([t, m]),
  _todayAR: () => new Date(AHORA).toLocaleString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).slice(0, 10),
  tpFirma: () => ({ cargadoPor: 'Nacho', cargadoPorUid: 'uid-nacho' }),
  tpEsDueno: () => false,
  tpFrenarEmpleado: que => { TOASTS.push(['error', que + ' es solo del dueño']); return true; },
  requireCajaOwnerPin: (cb, msg) => { PIN_PEDIDO = msg; cb(); },
  apiFetch: (url, opts) => { APIS.push({ url, body: JSON.parse(opts.body) }); return Promise.resolve({ ok: true }); },
  getNotifConfig: () => NOTIF_CFG,
};
ctx.globalThis = ctx; ctx.window = ctx;
vm.createContext(ctx);
const src = fs.readFileSync(DIR + 'chequeo.js', 'utf8');
vm.runInContext(src, ctx, { filename: 'chequeo.js' });
const run = e => vm.runInContext(e, ctx);

const DENOM = [20000, 10000, 2000, 1000, 500, 200, 100];
const overlay = () => els['chq-overlay'];
const cfg = (activo, horarios) => run(`CHQ_CFG = ${JSON.stringify({ activo, horarios })}`);
const limpiar = () => { Object.keys(LS).forEach(k => delete LS[k]); run('_chqAbierto = null'); TOASTS.length = 0; };

// El DOM falso no interpreta el innerHTML, así que los campos se crean acá.
// Que los ids coincidan con los del HTML real se chequea en la sección 3.
function montarCampos() {
  DENOM.forEach(d => { mk('chq-b-' + d); mk('chq-s-' + d); });
  mk('chq-total'); mk('chq-notas'); mk('chq-ok');
}

(async () => {

console.log('\n1) Los horarios que se guardan');
ok(run("JSON.stringify(_chqNormalizar({activo:true, horarios:['20:00','9:5','14:00','14:00','25:00']}))")
   === JSON.stringify({ activo: true, horarios: ['14:00', '20:00'] }),
   'ordena, saca repetidos y tira las horas inventadas',
   run("JSON.stringify(_chqNormalizar({activo:true,horarios:['20:00','9:5','14:00','14:00','25:00']}))"));
ok(run('_chqNormalizar({activo:true, horarios:[]}).activo') === false,
   'activo sin ningún horario no traba nada (sería una app trabada para siempre)');

console.log('\n2) Cuándo hay que contar');
limpiar(); cfg(true, ['14:00', '20:00']);
AHORA = '2026-09-23T13:59:00-03:00';
ok(run('_chqPendiente()') === null, 'a las 13:59 todavía no');
AHORA = '2026-09-23T14:00:30-03:00';
ok(run('_chqPendiente()') === '14:00', 'a las 14:00 sí', run('_chqPendiente()'));
AHORA = '2026-09-23T21:00:00-03:00';
ok(run('_chqPendiente()') === '20:00', 'a las 21 sin ninguno hecho pide el último: contar dos veces seguidas la misma plata no sirve');
run("_chqMarcar('14:00')");
ok(run('_chqPendiente()') === '20:00', 'hecho el de las 14, pide el de las 20');
limpiar(); run("_chqMarcar('20:00')");
ok(run('_chqPendiente()') === null, 'hecho el último, los de antes ya no se piden');
run("_chqPosponer('20:00', '2026-09-23T21:04:00-03:00')"); run("localStorage.removeItem('chqHechos')");
ok(run('_chqPendiente()') === null, 'postergado el último, tampoco salta con uno de más temprano');
// Lo de ayer no traba hoy: el local estaba cerrado y listo.
AHORA = '2026-09-24T10:00:00-03:00';
ok(run('_chqPendiente()') === null, 'al otro día a las 10 tampoco (los de ayer no se arrastran)');
AHORA = '2026-09-24T14:30:00-03:00';
ok(run('_chqPendiente()') === '14:00', 'pero a las 14:30 del día nuevo, otra vez');
limpiar(); cfg(false, ['14:00']);
ok(run('_chqPendiente()') === null, 'apagado no pide nada');

console.log('\n3) Traba la app y no se puede cerrar');
limpiar(); cfg(true, ['14:00']); AHORA = '2026-09-23T15:00:00-03:00';
run('_getCierreEsperado = () => 250000; ARQUEO = { total: 50000 };');   // estamos en la caja
await run('_chqRevisar()');
ok(!!overlay() && !overlay().classList.contains('hidden'), 'aparece la pantalla de conteo');
ok(ctx.document.body.style.overflow === 'hidden', 'y no se puede scrollear por atrás');
const html = overlay().innerHTML;
ok(/Chequeo de caja de las 14:00/.test(html), 'dice de qué horario es');
ok(!/onclick="[^"]*(close|cerrar|hidden)/i.test(html), 'no tiene botón de cerrar: es el punto');
DENOM.forEach(d => ok(html.indexOf('id="chq-b-' + d + '"') > 0, `tiene la fila de $${d.toLocaleString('es-AR')}`));
montarCampos();

console.log('\n4) A ciegas: la pantalla no dice cuánto tendría que haber');
// _getCierreEsperado() da 250.000. Si ese número aparece, el que cuenta lo
// copia y el chequeo no sirve para nada.
ok(!/250\.?000/.test(html), 'el esperado no está en la pantalla');
ok(!/esperado/i.test(html), 'ni la palabra', (html.match(/.{0,30}esperado.{0,20}/i) || [])[0]);

console.log('\n5) Contar');
els['chq-b-10000'].value = '3';
els['chq-b-1000'].value = '2';
run('_chqTotal()');
ok(els['chq-total'].textContent === '$32.000', 'suma los billetes', els['chq-total'].textContent);
run('_chqMas(10000, 1)');
ok(els['chq-b-10000'].value === 4, 'el + suma uno', els['chq-b-10000'].value);
run('_chqMas(100, -1)');
ok(els['chq-b-100'].value === 0, 'y el − no baja de cero', els['chq-b-100'].value);

console.log('\n6) Confirmar');
els['chq-notas'].value = 'saqué 5 lucas para el flete';
await run('_chqGuardar()');
const id = '2026-09-23_1400';
// Contó $42.000 y tendría que haber $250.000: pide contar otra vez, UNA vez
const av2 = overlay().innerHTML;
ok(!BASE.caja_chequeos[id] && run('_chqAbierto') === '14:00' && !overlay().classList.contains('hidden'), 'no coincide: no guarda y sigue trabado');
ok(/No coincide/.test(av2) && /Contá otra vez/.test(av2), 'y le pide contar otra vez');
ok(!/falta(n|\s+\$)|sobra|208|250\.?000|esperado/i.test(av2) && !TOASTS.some(t => /falta|sobra|208/i.test(t[1])), 'sin decir cuánto, ni si falta o sobra', av2);
ok((av2.match(/class="chq-inp"[^>]*value="0"/g) || []).length === DENOM.length, 'arranca de cero: no se confirma sin contar');
ok(els['chq-notas'].value === 'saqué 5 lucas para el flete', 'pero no pierde la nota');
ok(APIS.length === 0, 'y todavía no avisa a nadie', APIS);
run("_chqAbierto = null"); await run('_chqRevisar()');
ok(/No coincide/.test(overlay().innerHTML), 'recargar no da otro intento gratis');
els['chq-b-10000'].value = '4'; els['chq-b-1000'].value = '2';
await run('_chqGuardar()');
ok(BASE.caja_chequeos_detalle[id] && BASE.caja_chequeos_detalle[id].primerConteo === 42000, 'el segundo vale, dé lo que dé, y queda cuánto dio el primero');
ok(BASE.caja_chequeos[id] && BASE.caja_chequeos[id].primerConteo === undefined, 'eso solo en el detalle, que lee el dueño');
const guardado = BASE.caja_chequeos[id];
const detalle  = BASE.caja_chequeos_detalle[id];
ok(!!guardado, 'queda registrado que se hizo');
ok(guardado && guardado.cargadoPor === 'Nacho', 'con quién lo hizo', guardado && guardado.cargadoPor);
ok(guardado && guardado.contado === undefined,
   'el doc que lee todo el mundo NO lleva los montos (el empleado lo puede leer)', guardado);
ok(detalle && detalle.contado === 42000, 'el detalle sí: contó $42.000', detalle && detalle.contado);
ok(detalle && detalle.esperado === 250000 && detalle.diferencia === -208000,
   'y la diferencia contra lo esperado', detalle && [detalle.esperado, detalle.diferencia]);
ok(detalle && detalle.notas === 'saqué 5 lucas para el flete', 'con la nota que escribió');
ok(overlay().classList.contains('hidden') && ctx.document.body.style.overflow === '', 'la app se destraba');
ok(run('_chqPendiente()') === null, 'y no lo vuelve a pedir');

console.log('\n7) Con cuenta de empleado no se ve la diferencia ni al final');
ok(!TOASTS.some(t => /208|sobra|falta/.test(t[1])), 'el aviso no le canta el número', TOASTS);
ok(TOASTS.some(t => /42\.000/.test(t[1])), 'solo le confirma lo que contó él', TOASTS);

console.log('\n8) Sin la apertura cargada, no se inventa la cuenta');
// El celular del empleado no tiene la apertura del día: las reglas no se la
// dan. Se guarda lo que sabe y el dueño completa la cuenta después.
limpiar(); cfg(true, ['16:00']); AHORA = '2026-09-23T16:10:00-03:00';
run('ARQUEO = null');
await run('_chqRevisar()');
montarCampos();
els['chq-b-10000'].value = '1'; els['chq-b-1000'].value = '0';
await run('_chqGuardar()');
const d2 = BASE.caja_chequeos_detalle['2026-09-23_1600'];
ok(d2 && d2.apertura === null && d2.esperado === null && d2.diferencia === null,
   'no dice una diferencia que no puede saber', d2);
ok(d2 && d2.movEfecNeto === 250000, 'pero guarda el movimiento de efectivo, que sí sabe', d2 && d2.movEfecNeto);

console.log('\n8b) Sin la apertura en el celu, contesta el server si coincide');
{
  const apiAntes = ctx.apiFetch, stAntes = ctx.setTimeout; let resp;
  ctx.setTimeout = f => setTimeout(f, 30);   // la espera máxima, pero sin esperar 5 segundos
  ctx.apiFetch = (url, o) => { const b = JSON.parse(o.body); if (b.revisar) { ctx.__REV = b; return resp(); } return Promise.resolve({ ok: true }); };
  const contar = async h => { limpiar(); cfg(true, [h]); AHORA = '2026-09-23T' + h + ':30-03:00'; await run('_chqRevisar()'); montarCampos(); els['chq-b-10000'].value = '3'; await run('_chqGuardar()'); return !!BASE.caja_chequeos['2026-09-23_' + h.replace(':', '')]; };
  resp = () => Promise.resolve({ json: async () => ({ coincide: false }) });
  ok(!await contar('16:10') && /No coincide/.test(overlay().innerHTML), 'dice que no: cuenta otra vez');
  ok(ctx.__REV.contado === 30000 && ctx.__REV.movEfecNeto === 250000 && ctx.__REV.id === '2026-09-23_1610', 'le manda lo que contó', ctx.__REV);
  resp = () => Promise.resolve({ json: async () => ({ coincide: true }) });
  ok(await contar('16:20'), 'dice que sí: queda guardado');
  resp = () => Promise.resolve({ json: async () => ({ coincide: null }) });
  ok(await contar('16:30'), 'no se puede saber: sigue de largo');
  resp = () => Promise.reject(new Error('sin internet'));
  ok(await contar('16:40'), 'sin internet no traba el mostrador');
  resp = () => new Promise(() => {});
  ok(await contar('16:50'), 'y si el server no contesta, tampoco');
  ctx.apiFetch = apiAntes; ctx.setTimeout = stAntes;
}
run('ARQUEO = { total: 50000 }'); limpiar(); cfg(true, ['16:55']); AHORA = '2026-09-23T16:56:00-03:00';
await run('_chqRevisar()'); montarCampos(); els['chq-b-10000'].value = '25'; els['chq-b-500'].value = '1'; await run('_chqGuardar()');
ok(BASE.caja_chequeos_detalle['2026-09-23_1655'].primerConteo === undefined, 'si coincide (hasta $500), no molesta');
run('ARQUEO = null');

console.log('\n9) Si falla el guardado, la app se destraba igual');
limpiar(); cfg(true, ['17:00']); AHORA = '2026-09-23T17:05:00-03:00';
await run('_chqRevisar()');
montarCampos();
FALLAR = 'caja_chequeos';
els['chq-b-1000'].value = '7';
await run('_chqGuardar()');
ok(overlay().classList.contains('hidden'), 'se destraba (la plata se contó igual)');
ok(JSON.parse(LS['chqPendientes']).length === 1, 'y queda en la cola para reintentar', LS['chqPendientes']);
ok(TOASTS.some(t => /conexión/.test(t[1])), 'avisando que falta guardarlo', TOASTS);
FALLAR = null;
await run('_chqReintentar()');
ok(!!BASE.caja_chequeos['2026-09-23_1700'], 'al volver la conexión se guarda');
ok(JSON.parse(LS['chqPendientes']).length === 0, 'y sale de la cola');

console.log('\n10) Si ya lo hizo otro celular, no traba de nuevo');
limpiar(); cfg(true, ['18:00']); AHORA = '2026-09-23T18:30:00-03:00';
BASE.caja_chequeos['2026-09-23_1800'] = { fecha: '2026-09-23', hora: '18:00', cargadoPor: 'Alan' };
LEIDAS.length = 0;
await run('_chqRevisar()');
ok(run('_chqAbierto') === null, 'no traba: lo contaron en el mostrador de al lado');
ok(LEIDAS.length === 1, 'y le costó UNA lectura de Firebase, no un listener', LEIDAS);

console.log('\n11) Saltear es del dueño');
limpiar(); cfg(true, ['19:00']); AHORA = '2026-09-23T19:30:00-03:00';
await run('_chqRevisar()');
montarCampos();
run('_chqSaltear()');
ok(run('_chqAbierto') === '19:00', 'un empleado no puede saltearlo');
ok(TOASTS.some(t => /solo del dueño/.test(t[1])), 'y se lo dice', TOASTS);
run('tpEsDueno = () => true;');
PIN_PEDIDO = null;
await run('_chqSaltear()');
await new Promise(r => setImmediate(r));
ok(!!PIN_PEDIDO, 'al dueño le pide el PIN', PIN_PEDIDO);
ok(BASE.caja_chequeos['2026-09-23_1900'] && BASE.caja_chequeos['2026-09-23_1900'].salteado === true,
   'y queda registrado que se salteó (si no, no se sabría)', BASE.caja_chequeos['2026-09-23_1900']);
ok(run('_chqAbierto') === null, 'ahí sí se destraba');
run('tpEsDueno = () => false;');

console.log('\n12) La configuración');
limpiar();
mk('chq-cfg-activo').checked = true;
run("_chqCfgEdit = { activo: true, horarios: [] }");
await run('guardarChequeoConfig()');
ok(!BASE.config['chequeoCaja'], 'no deja activarlo sin horarios');
ok(TOASTS.some(t => /al menos un horario/.test(t[1])), 'y explica por qué', TOASTS);
run("_chqCfgEdit = { activo: true, horarios: ['14:00','20:00'] }");
await run('guardarChequeoConfig()');
ok(BASE.config['chequeoCaja'] && JSON.stringify(BASE.config['chequeoCaja'].horarios) === '["14:00","20:00"]',
   'guarda los horarios', BASE.config['chequeoCaja']);
ok(JSON.parse(LS['chqCfg']).cfg.activo === true,
   'y los deja cacheados: si no, es una lectura de Firebase en cada apertura');

ok(!('maximo' in BASE.config['chequeoCaja']), 'sin tocar el monto, vale el de siempre');
run("_chqCfgEdit = { activo: true, horarios: ['14:00','20:00'] }"); mk('chq-cfg-h-0').value = '13:30'; mk('chq-cfg-h-1').value = '20:00';
run('_chqCfgLeer(); _chqCfgEdit.horarios.push(_chqHoraNueva(_chqCfgEdit.horarios)); _chqCfgEdit.horarios.push(_chqHoraNueva(_chqCfgEdit.horarios));');
ok(run('JSON.stringify(_chqCfgEdit.horarios)') === '["13:30","20:00","11:00","12:00"]', 'se cambia el horario ahí mismo y se agregan otros que no estaban', run('JSON.stringify(_chqCfgEdit.horarios)'));
mk('chq-cfg-h-2').value = '11:00'; mk('chq-cfg-h-3').value = '17:00'; mk('chq-cfg-max').value = '120000'; mk('chq-cfg-retemp').checked = true;
await run('guardarChequeoConfig()');
ok(JSON.stringify(BASE.config.chequeoCaja) === JSON.stringify({ activo: true, horarios: ['11:00', '13:30', '17:00', '20:00'], maximo: 120000, retiroEmpleados: true }), 'guarda los cuatro en orden, cuánto puede haber y quién retira', BASE.config.chequeoCaja);

mk('chq-cfg-max').value = '';
await run('guardarChequeoConfig()');
ok(BASE.config.chequeoCaja.maximo === 0, 'vaciar el monto apaga los retiros (no vuelve solo a 100.000)', BASE.config.chequeoCaja);
ok(run("JSON.stringify(_chqNormalizar({ activo: true, horarios: ['14:00'], fondo: 22000, tope: 200000 }))") === '{"activo":true,"horarios":["14:00"]}', 'los dos montos viejos, que confundían, ya no cuentan (Alan, 30/12)');
LS.chqRetiro = JSON.stringify({ fecha: '2026-09-23', contado: 380000, hora: '14:00' }); AHORA = '2026-09-23T15:00:00-03:00';
run('var _gce = _getCierreEsperado; _getCierreEsperado = undefined; _chqAbierto = null;');
await run('_chqRevisar()');
ok(/Falta hacer el retiro de caja/.test(overlay().innerHTML) && run('_chqAbierto') === 'retiro', 'en Stock: trabado hasta hacer el retiro');
LS.chqRetiro = 'null'; run("CHQ_CFG = { activo: false, horarios: [] }"); await run('_chqRevisar()');
ok(run('_chqAbierto') === null, 'y se destraba solo cuando se anotó');
AHORA = '2026-09-24T09:00:00-03:00'; LS.chqRetiro = JSON.stringify({ fecha: '2026-09-23', contado: 1 });
ok(run('_chqRetiroPendiente()') === null, 'uno de ayer no traba hoy');
run('_getCierreEsperado = _gce;'); limpiar();

ok(/hay \$100\.000 o más[\s\S]*hasta que quede menos[\s\S]*\$2\.000 o menos no se tocan/.test(run('_chqEjemploTexto(100000)')) && !/cero/.test(run('_chqEjemploTexto(100000)')), 'la configuración explica la regla con el monto puesto', run('_chqEjemploTexto(100000)'));
ok(/falta un cero/.test(run('_chqEjemploTexto(10000)')) && /ningún retiro/.test(run('_chqEjemploTexto(0)')), 'avisa si parece un cero de menos, o si queda apagado');

console.log('\n12b) Un aparato contó: los demás se destraban solos (30/12)');
limpiar(); cfg(true, ['15:30']); AHORA = '2026-09-23T15:40:00-03:00';
run('ARQUEO = { total: 50000 }; _getCierreEsperado = () => 250000;');
await run('_chqRevisar()');
const oido = ESCUCHAS.filter(x => x.ruta === 'caja_chequeos/2026-09-23_1530').pop();
ok(run('_chqAbierto') === '15:30' && !!oido, 'mientras está trabado, escucha si lo contaron en otro lado', ESCUCHAS.map(x => x.ruta));
oido.cb({ exists: false });
ok(run('_chqAbierto') === '15:30', 'si nadie contó, sigue trabado');
oido.cb({ exists: true, data: () => ({ hora: '15:30', cargadoPor: 'Persona A' }) });
ok(run('_chqAbierto') === null && overlay().classList.contains('hidden') && run('_chqPendiente()') === null && TOASTS.some(t => /Ya contó la caja Persona A/.test(t[1])), 'contó otro: se destraba, no lo pide de nuevo (ni otro retiro)', TOASTS);
limpiar(); run("_chqTrabar('15:30', false, true)");
ok(ESCUCHAS.filter(x => x.ruta === 'caja_chequeos/2026-09-23_1530').length === 0 && run('_chqAbierto') === '15:30', '"Conté mal": el recuento no se cierra por su propio conteo de antes');
run('_chqDestrabar()');

console.log('\n12c) Chequeo con la caja sin abrir: el conteo es la apertura (30/12)');
BASE.caja_arqueos = {}; BASE.caja_config = {}; limpiar(); cfg(true, ['10:00']); AHORA = '2026-09-25T10:05:00-03:00';
run('ARQUEO = null; _getCierreEsperado = () => (ARQUEO ? ARQUEO.total : 0) + 20000; tgMonto = n => n; tgHora = () => ""; esc = s => s; __TG = []; tgNotify = m => __TG.push(m);');
let puede = false; ctx.tpPuede = () => puede;
await run('_chqRevisar()'); montarCampos(); els['chq-b-20000'].value = '15'; await run('_chqGuardar()');
ok(!BASE.caja_arqueos['2026-09-25'], 'quien no puede abrir la caja, no la abre');
puede = true; delete BASE.caja_chequeos['2026-09-25_1000']; limpiar(); await run('_chqRevisar()'); montarCampos(); els['chq-b-20000'].value = '15'; await run('_chqGuardar()');
const ap = BASE.caja_arqueos['2026-09-25'], dt = BASE.caja_chequeos_detalle['2026-09-25_1000'];
ok(ap && ap.total === 280000 && ap.desdeChequeo === true, 'contó $300.000 y ya se habían vendido $20.000: abrió con $280.000', ap);
ok(dt.diferencia === 0, 'el chequeo da justo (antes: "la caja no se abrió", y al abrir después daba en negativo)', dt);
ok(run('_getCierreEsperado()') === 300000 && /Caja abierta/.test(run('__TG.join()')), 'y el efectivo de la caja es lo contado');
run('ARQUEO = { total: 50000 }; _getCierreEsperado = () => 250000; tgNotify = undefined;'); delete ctx.tpPuede; ctx.tpPuede = undefined; limpiar();

console.log('\n12d) Mirando otro día');
AHORA = '2026-09-25T10:05:00-03:00'; run("currentDate = '2026-09-20'; __SD = []; setDate = d => { __SD.push(d); currentDate = d; }; _chqTrabar('10:00');");
ok(run('__SD.join()') === '2026-09-25', 'vuelve a hoy antes de contar'); run('_chqDestrabar(); setDate = undefined;');
limpiar();

console.log('\n13) El dueño sí ve el resultado');
const hoySrc = src.slice(src.indexOf('async function openChequeosHoy'));
ok(/tpFrenarEmpleado/.test(hoySrc.slice(0, 300)), 'la lista de chequeos es solo del dueño');
ok(/caja_chequeos_detalle/.test(hoySrc), 'y lee el detalle, que es donde está la diferencia');
ok(/tpFrenarEmpleado/.test(src.slice(src.indexOf('function openChequeoConfig'), src.indexOf('function openChequeoConfig') + 300)),
   'configurar los horarios también');

console.log('\n14) Las reglas de Firestore');
const rules = fs.readFileSync(DIR + 'firestore.rules', 'utf8');
ok(/match \/config\/chequeoCaja \{[\s\S]{0,120}allow read: if isAllowed\(\);[\s\S]{0,60}allow write: if esDueno\(\);/.test(rules),
   'los horarios los lee cualquiera (su celular tiene que saber cuándo frenar) pero los cambia el dueño');
ok(/match \/caja_chequeos\/\{doc\} \{[\s\S]{0,140}allow read, create, update: if isAllowed\(\);/.test(rules),
   'el empleado puede dejar hecho el chequeo, y contarlo despues de un salteo del dueno');
const det = rules.slice(rules.indexOf('match /caja_chequeos_detalle/'), rules.indexOf('match /accessLogs/'));
ok(/allow create, update: if isAllowed\(\);/.test(det) && /allow read, delete: if esDueno\(\);/.test(det),
   'escribe el detalle pero no lo LEE: eso hace que el conteo sea a ciegas', det.slice(0, 160));
ok(/'caja_chequeos_detalle'/.test(rules.slice(rules.indexOf('function sensible('), rules.indexOf('function sensible(') + 600)),
   'y está en sensible(), o el comodín general se lo devolvería');

console.log('\n15) Está enganchado en las dos páginas');
['caja.html', 'index.html'].forEach(p => {
  ok(/src="chequeo\.js"/.test(fs.readFileSync(DIR + p, 'utf8')), p + ' carga chequeo.js');
});
ok(/if \(typeof initChequeoCaja === 'function'\) initChequeoCaja\(\);/.test(fs.readFileSync(DIR + 'caja.js', 'utf8')),
   'la caja lo arranca');
ok(/if \(typeof initChequeoCaja === 'function'\) initChequeoCaja\(\);/.test(fs.readFileSync(DIR + 'app.js', 'utf8')),
   'y la pantalla de stock/reparaciones también: si no, se seguía trabajando desde ahí sin contar');

console.log('\n16) El aviso de Telegram sale solo');
limpiar(); cfg(true, ['11:00']); AHORA = '2026-09-23T11:20:00-03:00';
run('ARQUEO = { total: 50000 };');
await run('_chqRevisar()');
montarCampos();
APIS.length = 0;
els['chq-b-10000'].value = '25';   // coincide: no pide otro conteo
await run('_chqGuardar()');
ok(APIS.length === 1 && APIS[0].url === '/api/chequeo-aviso', 'se avisa al confirmar el conteo', APIS);
ok(APIS[0].body.id === '2026-09-23_1100', 'mandando el id del chequeo, no los numeros', APIS[0].body);
// El mensaje lo arma el server: si lo armara el celular, el que esta siendo
// controlado podria escribir cualquier cosa en el aviso.
ok(!/contado|esperado|monto/i.test(JSON.stringify(APIS[0].body)),
   'el celular no dicta el contenido del mensaje', APIS[0].body);

console.log('\n17) Cuando NO se avisa');
limpiar(); cfg(true, ['12:00']); AHORA = '2026-09-23T12:20:00-03:00';
await run('_chqRevisar()');
montarCampos();
APIS.length = 0;
FALLAR = 'caja_chequeos';
els['chq-b-10000'].value = '25';
await run('_chqGuardar()');
ok(APIS.length === 0, 'si no se pudo guardar, no se avisa de algo que no esta', APIS);
FALLAR = null;
await run('_chqReintentar()');
ok(APIS.length === 1, 'y cuando vuelve la conexion, ahi si', APIS);
// Toggle de Configuracion -> Notificaciones
limpiar(); cfg(true, ['13:00']); AHORA = '2026-09-23T13:20:00-03:00';
await run('_chqRevisar()');
montarCampos();
APIS.length = 0;
NOTIF_CFG = { telegram: { enabled: false } };
els['chq-b-10000'].value = '25';
await run('_chqGuardar()');
ok(!!BASE.caja_chequeos['2026-09-23_1300'], 'se guarda igual');
ok(APIS.length === 0, 'con Telegram apagado no manda nada', APIS);
NOTIF_CFG = { telegram: { enabled: true } };

console.log('\n18) El mensaje que llega al celular del dueno');
// Se prueba la funcion de verdad del endpoint, no una copia.
const apiSrc = fs.readFileSync(DIR + 'api/chequeo-aviso.js', 'utf8');
const trozo = apiSrc.slice(apiSrc.indexOf('const fmt ='), apiSrc.indexOf('export default'));
const ctxApi = { console, Number, String, Math, JSON };
ctxApi.globalThis = ctxApi;
vm.createContext(ctxApi);
vm.runInContext(trozo.replace(/^export /gm, ''), ctxApi, { filename: 'chequeo-aviso.js' });
const mj = (contado, billetes) => ctxApi.armarMensaje({ hora: '14:00', contado, billetes, maximo: 100000 }, null);
ok(/Hay \$100\.000 o más<\/b>: tiene que hacer un retiro/.test(mj(100000, { 20000: 5 })) && !/🏧/.test(mj(99900, { 20000: 4 })), 'dice si hay que retirar (desde $100.000 justos)');
ok(/son billetes chicos: quedan para el vuelto/.test(mj(130000, { 20000: 0, 2000: 65 })), 'o que son chicos y quedan');
const msg = (d, ap) => { ctxApi._d = d; ctxApi._ap = ap === undefined ? null : ap;
                         return vm.runInContext('armarMensaje(_d, _ap)', ctxApi); };

const m1 = msg({ hora: '14:00', cargadoPor: 'Nacho', contado: 42000, apertura: 50000, movEfecNeto: 200000, notas: null });
ok(/Contado.*\$42\.000/.test(m1), 'dice cuanto se conto', m1);
ok(/Debería haber: <b>\$250\.000<\/b>/.test(m1), 'y cuánto debería haber', m1);
ok(/\$250\.000/.test(m1), 'que es la apertura mas el efectivo del dia', m1);
ok(/Falta.*\$208\.000/.test(m1), 'con la diferencia hecha', m1);
ok(/apertura \$50\.000 \+ efectivo del d/.test(m1), 'y el desglose, para saber de donde sale', m1);
ok(/Nacho/.test(m1), 'y quien lo conto');

ok(/Sobra \$1\.000/.test(msg({ hora: '14:00', contado: 5000, apertura: 1000, movEfecNeto: 3000 })), 'sobra cuando sobra');
ok(/Justo/.test(msg({ hora: '14:00', contado: 4000, apertura: 1000, movEfecNeto: 3000 })), 'y justo cuando da justo');

// El celular del empleado no tiene la apertura: la pone el server desde el arqueo.
const m2 = msg({ hora: '16:00', contado: 10000, apertura: null, movEfecNeto: 3000 }, 1000);
ok(/\$4\.000/.test(m2) && /Sobra \$6\.000/.test(m2),
   'si el que conto no tenia la apertura, la completa el server', m2);
const m3 = msg({ hora: '16:00', contado: 10000, apertura: null, movEfecNeto: 3000 }, null);
ok(/no se puede saber/.test(m3), 'y si no hay arqueo del dia, lo dice en vez de inventar', m3);

const m4 = msg({ hora: '19:00', cargadoPor: 'Alan', salteado: true,
                 cuando: '2026-09-23T19:30:00.000Z', repetirDesde: '2026-09-23T19:35:00.000Z' });
ok(/postergado/.test(m4) && !/Contado/.test(m4), 'una postergacion se avisa igual', m4);
ok(/en 5 minutos/.test(m4), 'diciendo en cuanto vuelve a pedirse', m4);

const m5 = msg({ hora: '14:00', contado: 1, apertura: 0, movEfecNeto: 1, notas: '<b>ojo</b>' });
ok(/&lt;b&gt;ojo&lt;\/b&gt;/.test(m5), 'la nota va escapada: Telegram interpreta HTML', m5);

console.log('\n18b) 🚨 Si falta plata, la alerta va arriba de todo');
const al = (contado, antes) => { ctxApi._d = { hora: '14:00', cargadoPor: 'Nacho', contado, apertura: 50000, movEfecNeto: 50000 };
  ctxApi._antes = antes || null; return vm.runInContext('armarMensaje(_d, null, _antes)', ctxApi); };
ok(al(95000).split('\n')[0] === '🚨 <b>FALTAN $5.000 EN LA CAJA</b>', 'es la primera línea: se ve en la notificación', al(95000));
ok(/primer chequeo del día/.test(al(95000)), 'sin uno anterior, avisa que puede ser la apertura');
ok(/Falta \$5\.000/.test(al(95000)) && /Contado/.test(al(95000)), 'y abajo sigue toda la cuenta');
ok(!/🚨/.test(al(99500)) && !/🚨/.test(al(100000)) && !/🚨/.test(al(120000)), 'hasta $500, justo o de más: sin alerta');
ok(/A las 11:00 no faltaba/.test(al(95000, { hora: '11:00', dif: 0 })), 'si antes estaba bien, dice después de qué hora pasó');
ok(/lo mismo que ya faltaba a las 11:00/.test(al(95000, { hora: '11:00', dif: -5000 })), 'si ya faltaba, no parece un faltante nuevo');
ok(/a las 11:00 faltaban \$2\.000: desde ahí faltan \$3\.000 más/i.test(al(95000, { hora: '11:00', dif: -2000 })), 'si creció, cuánto creció');
ok(/ahora falta menos/.test(al(95000, { hora: '11:00', dif: -9000 })), 'y si bajó, también');
ok(!/🚨/.test(vm.runInContext("armarMensaje({ hora: '14:00', contado: 0, apertura: null, movEfecNeto: 9000 }, null)", ctxApi)), 'sin apertura no se puede saber: no alarma');

const dos = (contado, primerConteo) => { ctxApi._d = { hora: '14:00', contado, apertura: 0, movEfecNeto: 9000, primerConteo }; return vm.runInContext('armarMensaje(_d)', ctxApi); };
ok(/contó dos veces\. El primer conteo dio \$5\.000/.test(dos(9000, 5000)) && /Justo/.test(dos(9000, 5000)), 'si contó dos veces, dice cuánto dio el primero');
ok(/le dio lo mismo/.test(dos(5000, 5000)) && !/dos veces/.test(dos(9000)), 'o que le dio lo mismo');

// El handler entero, con Firebase y Telegram de mentira
{
  const docs = [
    { fecha: 'F', hora: '18:00', contado: 0, apertura: 0, movEfecNeto: 9e6 },           // posterior: no cuenta
    { fecha: 'F', hora: '11:00', contado: 60000, apertura: null, movEfecNeto: 10000 },  // con 50.000 de apertura: justo
    { fecha: 'F', hora: '12:00', salteado: true, contado: null },
  ];
  const d = { fecha: 'F', hora: '14:00', cargadoPor: 'Nacho', contado: 95000, apertura: null, movEfecNeto: 50000 };
  const col = n => ({ doc: () => ({ get: async () => ({ exists: true, data: () => n === 'caja_arqueos' ? { total: 50000 } : n === 'caja_config' ? {} : d }) }),
    where: () => ({ get: async () => { if (ctxH._romper) throw new Error('x'); return { docs: docs.map(x => ({ data: () => x })) }; } }) });
  const enviados = [];
  const ctxH = { console: { warn() {}, error() {}, log() {} }, Number, String, Math, JSON, Date, exigirSesion: async () => true,
    process: { env: { TELEGRAM_BOT_TOKEN: 't', TELEGRAM_CHAT_ID: 'c' } }, admin: { apps: [1], firestore: () => ({ collection: col }) },
    fetch: async (u, o) => { enviados.push(JSON.parse(o.body).text); return { json: async () => ({ ok: true }) }; } };
  vm.createContext(ctxH);
  vm.runInContext(apiSrc.replace(/^import .*$/gm, '').replace('export default async function', 'async function').replace(/^export /gm, ''), ctxH);
  const llamar = () => ctxH.handler({ method: 'POST', body: { id: '2026-09-23_1400' } }, { status() { return this; }, json(x) { return x; } });
  await llamar();
  ok(/^🚨 <b>FALTAN \$5\.000/.test(enviados[0]) && /A las 11:00 no faltaba/.test(enviados[0]), 'el server compara con el chequeo anterior de hoy', enviados[0]);
  const revisar = body => ctxH.handler({ method: 'POST', body: Object.assign({ id: '2026-09-23_1400', revisar: true }, body) }, { status() { return this; }, json(x) { return x; } });
  const rv = [await revisar({ contado: 95000, movEfecNeto: 50000 }), await revisar({ contado: 100300, movEfecNeto: 50000 }), await revisar({ contado: 95000, movEfecNeto: null }), await revisar({ contado: 95000, movEfecNeto: 50000, apertura: 45000 })];
  ok(JSON.stringify(rv) === '[{"coincide":false},{"coincide":true},{"coincide":null},{"coincide":false}]' && enviados.length === 1, 'preguntar si coincide: contesta solo sí o no, y no manda nada', rv);
  ctxH._romper = true;
  await llamar();
  ok(/^🚨 <b>FALTAN \$5\.000/.test(enviados[1]), 'y si no lo puede leer, la alerta sale igual', enviados[1]);
}
ok(/diferencia < -500 \? \[`🚨 <b>FALTAN/.test(fs.readFileSync(DIR + 'caja.js', 'utf8')), 'el cierre de caja avisa igual');

console.log('\n19) El endpoint nuevo tiene guardia');
const av = apiSrc.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/.*$/gm, '$1');
ok(/exigirSesion\(req, res\)/.test(av), 'exige sesion de Firebase');
ok(av.indexOf('exigirSesion(req, res)') < av.indexOf('TELEGRAM_BOT_TOKEN'),
   'y corta ANTES de tocar las credenciales del bot');
ok(/caja_arqueos/.test(av), 'lee la apertura con las credenciales del server');

console.log('\n20) El horario le llega a TODOS los celulares');
// El bug del primer dia: la config se leia una vez y se cacheaba 6 horas, asi
// que el chequeo aparecia solo en el celular donde se habia configurado. En
// los demas se seguia trabajando. Eso no es obligatorio, es una sugerencia.
limpiar();
run('CHQ_CFG = { activo: false, horarios: [] }; _chqCfgListener = null; _chqEnganchado = false;');
BASE.config['chequeoCaja'] = { activo: false, horarios: [] };
Object.keys(BASE.caja_chequeos).forEach(k => delete BASE.caja_chequeos[k]);   // dia limpio
AHORA = '2026-09-23T15:00:00-03:00';
ESCUCHAS.length = 0; LEIDAS.length = 0;
run('initChequeoCaja()');
await new Promise(r => setImmediate(r));
ok(ESCUCHAS.length === 1 && ESCUCHAS[0].ruta === 'config/chequeoCaja',
   'la app queda escuchando el documento de los horarios', ESCUCHAS.map(e => e.ruta));
ok(LEIDAS.filter(x => x.indexOf('config/') === 0).length === 1,
   'un solo documento, no una coleccion: una lectura por apertura', LEIDAS);
ok(run('_chqAbierto') === null, 'con el chequeo apagado no traba');

// El dueno agrega un horario desde SU celular: al de al lado le tiene que
// llegar solo, sin recargar nada.
BASE.config['chequeoCaja'] = { activo: true, horarios: ['14:00'] };
ESCUCHAS[0].cb({ exists: true, data: () => BASE.config['chequeoCaja'] });
await new Promise(r => setImmediate(r));
ok(run("JSON.stringify(CHQ_CFG.horarios)") === '["14:00"]', 'el horario nuevo llega solo', run('JSON.stringify(CHQ_CFG)'));
ok(run('_chqAbierto') === '14:00', 'y este celular se traba tambien', run('_chqAbierto'));

// Y al reves: si lo apaga, el que quedo trabado se destraba solo. Si no, hay
// que ir local por local a contar plata por un horario que ya no existe.
BASE.config['chequeoCaja'] = { activo: false, horarios: [] };
ESCUCHAS[0].cb({ exists: true, data: () => BASE.config['chequeoCaja'] });
await new Promise(r => setImmediate(r));
ok(run('_chqAbierto') === null, 'apagarlo destraba a los que estaban trabados');

console.log('\n21) Nada de cachear el horario');
ok(!/_CHQ_CFG_TTL/.test(src), 'no queda el cache de 6 horas que causo el bug');
ok(/onSnapshot/.test(src), 'el horario se escucha, no se consulta cada tanto');
ok(/window\.addEventListener\('focus'/.test(src) && /window\.addEventListener\('online'/.test(src),
   'y se revisa al volver a la app y al recuperar internet (el setInterval se congela en segundo plano)');
ok(/window\._chequeoCleanup/.test(src) && /_chequeoCleanup/.test(fs.readFileSync(DIR + 'auth.js', 'utf8')),
   'al cerrar sesion se suelta el listener');

console.log('\n22) El teclado del PIN, por encima de la pantalla que traba');
// Al tocar "Soy el dueno - saltear", el teclado del PIN se abria DETRAS de la
// pantalla del chequeo y no se podia escribir el codigo: el chequeo tapa la app
// con z-index 99999 y el teclado vive en 1100.
limpiar(); cfg(true, ['09:00']); AHORA = '2026-09-23T09:30:00-03:00';
Object.keys(BASE.caja_chequeos).forEach(k => delete BASE.caja_chequeos[k]);
await run('_chqRevisar()');
ok(ctx.document.body.classList.contains('chq-trabado'),
   'mientras traba, el body queda marcado');
const cssTxt = fs.readFileSync(DIR + 'style.css', 'utf8');
const zDe = sel => {
  const i = cssTxt.indexOf(sel);
  if (i < 0) return null;
  const m = cssTxt.slice(i, cssTxt.indexOf('}', i)).match(/z-index:\s*(\d+)/);
  return m ? Number(m[1]) : null;
};
const zTraba = zDe('.chq-overlay {');
const zPin   = zDe('body.chq-trabado #caja-owner-modal');
ok(zTraba > 0 && zPin > zTraba,
   `y ahi el teclado del PIN va por encima (${zPin} > ${zTraba})`, [zPin, zTraba]);
ok(zDe('body.chq-trabado #caja-owner-overlay') > zTraba, 'su fondo tambien');
ok(/body\.chq-trabado #owner-pin-modal/.test(cssTxt),
   'y el otro teclado de PIN, el de la pantalla de stock');
// Al destrabar se saca la clase: el resto de la app vuelve a su orden normal.
run('tpEsDueno = () => true;');
await run('_chqSaltear()');
await new Promise(r => setImmediate(r));
ok(!ctx.document.body.classList.contains('chq-trabado'),
   'y al destrabar la marca se va (si no, el PIN queda flotando por encima de todo)');
run('tpEsDueno = () => false;');

console.log('\n23) Saltear no perdona el chequeo: lo patea 5 minutos');
limpiar(); cfg(true, ['08:00']);
Object.keys(BASE.caja_chequeos).forEach(k => delete BASE.caja_chequeos[k]);
AHORA = '2026-09-23T08:10:00-03:00';
run('tpEsDueno = () => true;');
await run('_chqRevisar()');
montarCampos();
ok(run('_chqAbierto') === '08:00', 'traba');
await run('_chqSaltear()');
await new Promise(r => setImmediate(r));
ok(run('_chqAbierto') === null, 'el dueno lo postergo y sigue trabajando');
const doc = BASE.caja_chequeos['2026-09-23_0800'];
ok(!!doc.repetirDesde, 'queda anotado cuando tiene que volver', doc);
ok(Math.round((Date.parse(doc.repetirDesde) - Date.parse(doc.cuando)) / 60000) === 5,
   'a los 5 minutos', doc.repetirDesde);

// A los 2 minutos todavia no
AHORA = '2026-09-23T08:12:00-03:00';
ok(run('_chqPendiente()') === null, 'a los 2 minutos sigue sin molestar');
await run('_chqRevisar()');
ok(run('_chqAbierto') === null, 'y no traba');

// A los 6 vuelve
AHORA = '2026-09-23T08:16:00-03:00';
ok(run('_chqPendiente()') === '08:00', 'a los 6 vuelve a pedirlo', run('_chqPendiente()'));
await run('_chqRevisar()');
ok(run('_chqAbierto') === '08:00', 'y traba de nuevo');
ok(/salteaste/i.test(overlay().innerHTML), 'avisando que ya lo salteaste una vez', overlay().innerHTML.slice(0, 200));

console.log('\n24) La postergacion vale para TODOS los celulares');
// Si el dueno postergo en el suyo, el del mostrador no puede seguir trabado.
// Este pedazo simula el OTRO celular: no tiene nada guardado localmente.
Object.keys(LS).forEach(k => delete LS[k]);
run('_chqAbierto = null');
AHORA = '2026-09-23T08:12:00-03:00';
BASE.caja_chequeos['2026-09-23_0800'] = {
  fecha: '2026-09-23', hora: '08:00', salteado: true,
  cuando: '2026-09-23T11:10:00.000Z', repetirDesde: '2026-09-23T11:15:00.000Z', cargadoPor: 'Alan',
};
await run('_chqRevisar()');
ok(run('_chqAbierto') === null, 'el otro celular respeta la postergacion');
AHORA = '2026-09-23T08:16:00-03:00';
await run('_chqRevisar()');
ok(run('_chqAbierto') === '08:00', 'y cuando se vence, tambien traba');

// Contar despues de un salteo pisa el salteo y ahi si queda hecho
montarCampos();
els['chq-b-10000'].value = '25';
await run('_chqGuardar()');
ok(!BASE.caja_chequeos['2026-09-23_0800'].repetirDesde,
   'el conteo pisa el salteo', BASE.caja_chequeos['2026-09-23_0800']);
ok(run('_chqPendiente()') === null, 'y ahi si queda hecho por hoy');
run('tpEsDueno = () => false;');

console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
process.exit(fails ? 1 : 0);

})();
