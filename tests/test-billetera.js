// 👛 Billetera: la plata del dueño, negocio y personal, aparte de la caja.
// Alan (11/12): "necesito una webapp para usar de billetera: anotar ingresos,
// gastos, y que esté sincronizado con los ingresos de TechPoint". Eligió: dos
// carteras separadas, que entre sola "lo que me llevo al cerrar", solo él.
const fs = require('fs'), vm = require('vm'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');
const ctx = { console, Math, Date, JSON, Number, String, Array, Object, URLSearchParams, window: { BIL_AUTOARRANQUE: false }, localStorage: { getItem: () => null, setItem() {} } };
vm.createContext(ctx);
vm.runInContext(leer('billetera.js'), ctx, { filename: 'billetera.js' });
const run = c => vm.runInContext(c, ctx);

console.log('\n1) Las cuentas');
ctx.M = [
  { tipo: 'ingreso', monto: 300000, cuenta: 'efectivo', fecha: '2026-12-10', billetera: 'personal' },
  { tipo: 'egreso', monto: 85000, cuenta: 'mp', fecha: '2026-12-08', cat: 'Comida', billetera: 'personal' },
  { tipo: 'egreso', monto: 15000, cuenta: 'mp', fecha: '2026-12-09', cat: 'Comida', billetera: 'personal' },
  { tipo: 'egreso', monto: 42000, cuenta: 'banco', fecha: '2026-11-30', cat: 'Servicios', billetera: 'personal' },
  { tipo: 'pase', monto: 50000, cuenta: 'efectivo', cuentaDestino: 'banco', fecha: '2026-12-10', billetera: 'personal' },
  { tipo: 'ajuste', monto: 100000, cuenta: 'banco', fecha: '2026-12-01', billetera: 'personal' },
];
const t = run('bilSumar(M)');
ok(t.saldo === 300000 - 85000 - 15000 - 42000 + 100000, 'el saldo: ingresos − gastos + ajustes (los pases no cambian el total)', t.saldo);
ok(t.cuentas.efectivo === 250000 && t.cuentas.banco === 108000 && t.cuentas.mp === -100000, 'cada cuenta por separado, con el pase de efectivo a banco', t.cuentas);
ok(t.ingresos === 300000 && t.egresos === 142000, 'el ajuste no cuenta como ingreso');
const mes = run("bilDelMes(M, '2026-12')");
ok(mes.length === 5, 'los movimientos del mes', mes.length);
ok(JSON.stringify(run("bilPorCategoria(bilDelMes(M, '2026-12'))")) === '[{"cat":"Comida","total":100000}]', '¿en qué se fue? por categoría');
ok(run("bilMesMover('2026-12', 1)") === '2027-01' && run("bilMesMover('2026-01', -1)") === '2025-12', 'pasar de mes, con cambio de año');

console.log('\n2) Negocio y personal, separados');
ok(run("bilEsPersonal({ billetera: 'personal' })") && !run('bilEsPersonal({ tipo: "ingreso" })'), 'lo personal va marcado; lo de siempre es del negocio');
const [neg, per] = run("bilPaseAPersonal(200000, 'efectivo', 'banco', '2026-12-11', '2026-12-11T15:00:00.000Z')");
ok(neg.tipo === 'egreso' && neg.monto === 200000 && !neg.billetera && neg.cuenta === 'efectivo', '"Pasar a Personal": sale del negocio…');
ok(per.tipo === 'ingreso' && per.billetera === 'personal' && per.cuenta === 'banco' && per.par === neg.par, '…y entra en personal, los dos atados');
const aj = run("bilAjusteMov('banco', 58000, 120000, '2026-12-11', 'x', true)");
ok(aj.tipo === 'ajuste' && aj.monto === 62000 && aj.billetera === 'personal', '"en el banco hay $120.000": queda la diferencia como ajuste');
ok(run("bilAjusteMov('banco', 5, 5, 'f', 't', false)") === null, 'si ya estaba bien, no anota nada');

console.log('\n3) Sincronizado con TechPoint y privado');
const src = leer('billetera.js');
ok(/db\.collection\('caja_dueno_movimientos'\)/.test(src) && /doc\('cajaDuenoSaldo'\)/.test(src), 'el negocio es la Caja Dueño: lo que se aparta al cerrar la caja entra solo');
ok(/where\('fecha', '>=', ini\)\.where\('fecha', '<=', fin\)\.onSnapshot/.test(src), 'en vivo: el cierre del local aparece al toque');
ok(/tpCuentaDueno\(\)/.test(src) && /match \/caja_dueno_movimientos\/\{doc\} \{ allow read, write: if esDueno\(\); \}/.test(leer('firestore.rules')), 'solo el dueño (y la colección ya es solo del dueño en las reglas)');
{ const cx = leer('caja_extra.js');
  // la lista (filter) y el recalcular (cdMovsQueCuentan) dejan afuera todo lo que tenga `billetera`
  ok(/filter\(m => !m\.billetera\)/.test(cx) && /filter\(m => m && !m\.billetera\)/.test(cx) && /cdMovsQueCuentan\(snap\.docs/.test(cx)
     && /if \(m\.billetera\) return false/.test(leer('finanzas-report.js')), 'la Caja Dueño y el informe financiero dejan afuera lo personal y las boletas guardadas'); }
ok(/<script src="billetera\.js"><\/script>/.test(leer('billetera.html')) && /manifest-billetera\.json/.test(leer('billetera.html')) && /href="billetera\.html"/.test(leer('caja.html')), 'página aparte, instalable, y se entra desde la Caja Dueño');

console.log('\n4) Empezar de cero (Alan, 11/12: "que se borre el historial que tiene")');
ctx.H = [
  { ts: '2026-11-20T10:00:00.000Z', tipo: 'ingreso', monto: 500000, cuenta: 'efectivo' },
  { ts: '2026-12-11T15:00:00.000Z', tipo: 'ajuste', monto: -500000, cuenta: 'efectivo' },
  { ts: '2026-12-11T16:00:00.000Z', tipo: 'egreso', monto: 2000, cuenta: 'efectivo' },
  { fecha: '2026-12-01', tipo: 'ingreso', monto: 7000, cuenta: 'mp' },
];
const vis = run("bilDesdeInicio(H, '2026-12-11T15:00:00.000Z')");
ok(vis.length === 1 && vis[0].monto === 2000, 'no se muestra nada de antes (ni el ajuste a cero de ese momento)', vis);
ok(run('bilDesdeInicio(H, null)').length === 4, 'sin empezar de cero se ve todo');
const aj0 = run("bilAjustesACero({ efectivo: 920000, banco: -15000, mp: 0 }, '2026-12-11T15:00:00.000Z', false)");
ok(aj0.length === 2 && aj0[0].monto === -920000 && aj0[1].monto === 15000 && aj0.every(m => m.tipo === 'ajuste' && !m.billetera), 'un ajuste por cuenta deja el saldo en $0 (y no cuenta como gasto)', aj0);
ok(run("bilAjustesACero({ efectivo: 1000 }, 't', true)")[0].billetera === 'personal', 'los de personal van marcados como personales');
ok(!/\.delete\(\)[^\n]*historial/.test(src) && /doc\('billetera'\)/.test(src) && /no se borra nada/i.test(src), 'no borra nada: guarda desde cuándo arranca (config/billetera)');

console.log('\n4b) 📅 Contar desde el día (Alan, 12/12: "que la billetera me cuente lo del día de ayer")');
// 11/12: retiro a la mañana (09:00 AR), "empezar de cero" al mediodía (con el
// saldo guardado de entonces) y el cierre a la noche.
const DIA = [
  { ts: '2026-12-10T23:00:00.000Z', tipo: 'ingreso', monto: 400000, cuenta: 'efectivo', fecha: '2026-12-10' },        // anteayer: no
  { ts: '2026-12-11T12:00:00.000Z', tipo: 'ingreso', monto: 50000, cuenta: 'efectivo', fecha: '2026-12-11', origen: 'retiro' },   // 09:00 AR
  { ts: '2026-12-11T15:00:00.000Z', tipo: 'ajuste', monto: -9000000, cuenta: 'efectivo', fecha: '2026-12-11', desc: 'Billetera: empecé de cero' },
  { ts: '2026-12-11T23:30:00.000Z', tipo: 'ingreso', monto: 300000, cuenta: 'efectivo', fecha: '2026-12-11' },
  { ts: '2026-12-12T01:00:00.000Z', tipo: 'egreso', monto: 20000, cuenta: 'mp', fecha: '2026-12-11' },
];
const desdeHora = run(`bilSumar(bilDesdeInicio(${JSON.stringify(DIA)}, '2026-12-11T15:00:00.000Z'))`);
ok(desdeHora.saldo === 280000, 'con el arranque a la hora del "cero", el retiro de la mañana quedaba afuera ($280.000)', desdeHora.saldo);
const ini = run("bilInicioDeDia('11/12', '2026-12-12')");
ok(ini === '2026-12-11T02:59:59.999Z', '"11/12" = desde las 00:00 de ese día en Argentina', ini);
const desdeDia = run(`bilSumar(bilDesdeInicio(${JSON.stringify(DIA)}, ${JSON.stringify(ini)}))`);
ok(desdeDia.saldo === 330000 && desdeDia.cuentas.efectivo === 350000 && desdeDia.cuentas.mp === -20000, 'desde las 00:00 del 11/12: entra el retiro de la mañana, y el ajuste del cero no cuenta ($330.000)', desdeDia);
ok(run("bilDiaInicio('2026-12-11T02:59:59.999Z')") === '2026-12-11' && run("bilDiaInicio('2026-12-11T15:00:00.000Z')") === '2026-12-11', 'abajo dice el día en hora argentina (no el día anterior)');
ok(run("bilInicioDeDia('13/12', '2026-12-12')") === null && run("bilInicioDeDia('31/02', '2026-12-12')") === null && run("bilInicioDeDia('hola', '2026-12-12')") === null, 'fechas del futuro, que no existen o mal escritas: no');
ok(run("bilInicioDeDia('28/12', '2027-01-05')") === '2026-12-28T02:59:59.999Z' && run("bilInicioDeDia('11/12/2026', '2026-12-12')") === ini, '"28/12" escrito en enero es el diciembre pasado; con año también vale');
ok(run("bilAjustesACero({ efectivo: 5 }, 't', false)")[0].origen === 'cero', 'los ajustes del cero nuevos quedan marcados');
ok(/onclick="bilAjustesCerrar\(\); bilContarDesde\(\)"/.test(src) && /onclick="bilAjustesAbrir\(\)"/.test(src) && /¿Lo dejo así\?/.test(src), '"📅 Contar desde otro día" en ⚙️ Ajustes (abajo), y pregunta mostrando los números antes de guardar');
{ const cx = leer('caja_extra.js');
  const cctx = { console, Promise };
  vm.createContext(cctx); vm.runInContext(cx.slice(cx.indexOf('function cdMovsQueCuentan'), cx.indexOf('async function _cdInicioBilletera')), cctx);
  cctx.D = DIA; cctx.I = ini;
  const r = vm.runInContext('cdMovsQueCuentan(D, I)', cctx);
  ok(r.length === 3 && !r.some(m => m.tipo === 'ajuste'), 'el Recalcular de la Caja Dueño usa la misma regla (los dos dicen lo mismo)', r.length); }

console.log('\n4d) 🧮 Todo junto (Alan, 12/12: "cuánto tengo en efectivo, cuánto en transferencia")');
const tj = run("bilTodoJunto({ efectivo: 920000, banco: 610000, mp: 320000 }, { efectivo: 300000, banco: 120000, mp: -45000 })");
ok(tj.cuentas.efectivo.total === 1220000 && tj.cuentas.banco.total === 730000 && tj.cuentas.mp.total === 275000 && tj.total === 2225000 && tj.negocio === 1850000 && tj.personal === 375000,
   'suma negocio + personal por cuenta: efectivo, transferencia y MP', tj);
ok(/onclick="bilVista\('todo'\)"/.test(src) && /BIL\.vista === 'todo' \? _bilTodoHtml\(\)/.test(src), 'tercera pestaña "🧮 Todo"');
run("BIL.vista = 'todo'; BIL.negSaldo = { cuentas: { efectivo: 1000, banco: 2000, mp: 0 } }; BIL.personal = []; BIL.inicio = null");
const th = run('_bilTodoHtml()');
ok(/Tengo en total/.test(th) && /Transferencia/.test(th) && /\$3\.000/.test(th) && !/bilAjustar/.test(th), 'muestra el total y cada cuenta; ahí no se anota ni se ajusta (solo mirar)');
run("BIL.vista = 'negocio'; BIL.negSaldo = null");

console.log('\n4e) 🎨 Rediseño (Alan, 13/12: "que parezca bien profesional, pero fácil de usar")');
run("BIL.vista = 'negocio'; BIL.mes = '2026-12'; BIL.inicio = null; BIL.dias = []; BIL.negMes = [" +
  "{ id: 'a', fecha: '2026-12-12', ts: '2026-12-12T20:00:00Z', tipo: 'ingreso', monto: 1000, cuenta: 'efectivo', desc: 'Cierre' }," +
  "{ id: 'b', fecha: '2026-12-12', ts: '2026-12-12T21:00:00Z', tipo: 'egreso', monto: 300, cuenta: 'mp', cat: 'Proveedores', desc: 'Fundas' }," +
  "{ id: 'c', fecha: '2026-12-10', ts: '2026-12-10T21:00:00Z', tipo: 'egreso', monto: 50, cuenta: 'banco', cat: 'Servicios', desc: 'Luz' }]");
const lh = run('_bilListaHtml(BIL.negMes)');
ok((lh.match(/class="bil-dia-t"/g) || []).length === 2 && lh.indexOf('Fundas') < lh.indexOf('Luz'), 'los movimientos van agrupados por día, del más nuevo al más viejo');
ok(/\+<span class="m">\$700<\/span>/.test(lh), 'cada día con lo que quedó ese día (+$700)', lh.slice(0, 300));
ok(/onclick="bilDetalle\('b'\)"/.test(lh) && /📦/.test(lh), 'tocar un movimiento abre el detalle; cada uno con su ícono (📦 Proveedores)');
run("BIL.detalle = 'b'");
const det = run('_bilDetalleHtml()');
ok(/Fundas/.test(det) && /MercadoPago/.test(det) && /Proveedores/.test(det) && /bilDetalleBorrar\('b'\)/.test(det), 'el detalle muestra todo y deja borrar (antes se borraba con un toque en la lista)');
run("BIL.detalle = null");
ok(/<span class="m">/.test(run('bilM(5)')) && /body\.oculto \.m \{ filter: blur/.test(leer('billetera.html')) && /localStorage\.setItem\('bilOculto'/.test(src), '👁 tapa los montos (para cuando hay gente al lado) y se acuerda');
const gr = run("_bilGrafico(BIL.negMes)");
ok(/<svg/.test(gr) && /onclick="bilVerDia\('2026-12-12'\)"/.test(gr) && /class="bil-g-ing"/.test(gr) && /class="bil-g-eg"/.test(gr), 'gráfico por día del mes (lo que entró arriba, lo que salió abajo); tocar un día lo abre');
ok(/if \(html === _bilCapaUlt\) return;/.test(src), 'lo que llega en vivo no borra lo que estás escribiendo en la hoja de abajo');
ok(/<img class="bil-logo" src="marca\/logo-techpoint\.png"/.test(leer('billetera.html')), 'arriba, el logo de TechPoint');
run("BIL.negMes = []");

console.log('\n4f) 🗣️ Siri (Alan, 13/12: "¿se puede hacer una vinculación a Siri?")');
ok(JSON.stringify(run("bilLeerPedidoUrl('?dictar=gast%C3%A9%205%20mil%20en%20nafta')")) === '{"texto":"gasté 5 mil en nafta","accion":""}', 'el atajo abre billetera.html?dictar=… con lo que se le dijo a Siri');
ok(run("bilLeerPedidoUrl('?accion=gasto').accion") === 'gasto' && run("bilLeerPedidoUrl('?accion=borrar')") === null && run("bilLeerPedidoUrl('')") === null, '?accion=gasto | ingreso abre ese formulario; otra cosa no hace nada');
{ const guardado = {}; const lsViejo = ctx.localStorage;
  ctx.localStorage = { getItem: k => (k in guardado ? guardado[k] : null), setItem: (k, v) => { guardado[k] = String(v); } };
  run("_bilGuardarPedido({ texto: 'cobré 20 mil', accion: '' }, 1000000)");
  ok(run('bilTomarPedido(1000000 + 60e3).texto') === 'cobré 20 mil', 'si Safari pide iniciar sesión, el pedido espera guardado en el aparato');
  ok(run('bilTomarPedido(1000000 + 60e3)') === null, 'y se usa una sola vez');
  run("_bilGuardarPedido({ texto: 'viejo', accion: '' }, 1000000)");
  ok(run('bilTomarPedido(1000000 + 11 * 60e3)') === null, 'uno de hace más de 10 minutos no se usa');
  ctx.localStorage = lsViejo; }
let interpretado = false;
ctx.__marcar = () => { interpretado = true; };
run("bilInterpretar = () => __marcar(); BIL.vista = 'todo'; BIL.ia = null");
run("bilDictarTexto('gasté 5 mil en nafta')");
ok(interpretado && run('BIL.ia.texto') === 'gasté 5 mil en nafta' && run('BIL.ia.modo') === 'voz' && run('BIL.vista') === 'negocio', 'lo dictado por Siri va a la misma revisión que 🎤 Dictar (nada se guarda hasta "✅ Anotar")');
run("BIL.ia = null");
ok(/_bilAtenderPedido\(\);/.test(src) && /history\.replaceState\(null, '', location\.pathname\)/.test(src), 'se atiende al abrir la Billetera y se limpia la dirección (recargar no lo repite)');
ok(/onclick="bilCopiarLinkSiri\(\)"/.test(src) && /Dictar texto/.test(src) && /Codificar URL/.test(src), 'en ⚙️ Ajustes están los pasos para armar el atajo y el link para copiar');

console.log('\n5) 🎤 Dictar y 📷 boletas (Alan, 11/12)');
const props = run(`bilPropuestas([{ tipo: 'egreso', monto: 2000, desc: 'Repuestos', cat: 'Mercadería', cuenta: 'efectivo', billetera: 'negocio' },
  { tipo: 'ingreso', monto: 5000, desc: 'Venta', cuenta: 'mp' }, { tipo: 'egreso', monto: 0, desc: 'sin monto' }], 'negocio')`);
ok(props.length === 2 && props.every(p => p.ok) && props[1].cuenta === 'mp' && props[1].billetera === 'negocio', '"gasté 2000 en repuestos y vendí 5000": dos movimientos para revisar (lo sin monto no)', props);
ctx.__p = props[0];
const mov = run("bilMovDePropuesta(__p, '2026-12-11', 't')");
ok(mov.tipo === 'egreso' && mov.monto === 2000 && mov.cat === 'Mercadería' && !mov.billetera, 'el del negocio se guarda como siempre (va al saldo de la Caja Dueño)');
ctx.__p = Object.assign({}, props[1], { billetera: 'personal', monto: '5000' });
ok(run("bilMovDePropuesta(__p, '2026-12-11', 't')").billetera === 'personal' && run("bilMovDePropuesta(__p, '2026-12-11', 't')").monto === 5000, 'el que marcaste personal, a personal');
ok(/action: 'billeteraDictado'/.test(src) && /action: 'billeteraComprobante'/.test(src), 'la IA arma los movimientos (dictado y boleta)');
ok(/bilAnotarPropuestas/.test(src) && !/bilInterpretar[\s\S]{0,1200}_bilCol\(\)\.add/.test(src), 'nunca se guarda solo: primero se revisa y se toca "Anotar"');
ok(/SpeechRecognition \|\| window\.webkitSpeechRecognition/.test(src) && /rec\.lang = 'es-AR'/.test(src), 'la voz la pasa a texto el navegador, en castellano');
ok(/billetera: 'adjunto', tipo: 'adjunto'/.test(src) && /m\.adjuntoId = adjuntoId/.test(src) && /bilVerAdjunto/.test(src), 'la boleta o la factura queda guardada con el movimiento (📎), en la colección privada del dueño');
ok(/filter\(m => !m\.billetera\)/.test(src), 'las boletas guardadas no aparecen como movimientos del negocio');
ok(/accept = 'image\/\*,application\/pdf'/.test(src) && /BIL_ADJ_MAX = 700 \* 1024/.test(src), 'fotos y PDF, hasta 700 KB (entra en un documento)');

(async () => {
console.log('\n4c) Lo de tal día (Alan, 12/12): cargar con fecha, ver un día, sumar un día');
// Cargar con otra fecha
ok(run("bilFechaValida('2026-12-09', '2026-12-12')") === '2026-12-09' && run("bilFechaValida('2026-12-13', '2026-12-12')") === '' && run("bilFechaValida('2026-02-30', '2026-12-12')") === '', 'una fecha sirve si existe y no es del futuro');
ok(run("bilFechaTxt('2026-12-12', '2026-12-12')") === 'hoy' && run("bilFechaTxt('2026-12-11', '2026-12-12')") === 'ayer' && run("bilFechaTxt('2026-12-08', '2026-12-12')") === 'martes 08/12', 'se lee "hoy", "ayer", "martes 08/12"');
run("BIL.form = { tipo: 'egreso', fecha: '2026-12-09', cuenta: 'efectivo', destino: 'efectivo', cat: '' }; BIL.vista = 'negocio'");
const fh = run('_bilFormHtml()');
ok(/¿Cuándo fue\?/.test(fh) && />Hoy</.test(fh) && />Ayer</.test(fh) && /type="date"[^>]*value="2026-12-09"/.test(fh), 'al cargar un ingreso o gasto: Hoy / Ayer / otro día (calendario)');
run('BIL.form = null');
ok(/const fecha = bilFechaValida\(f\.fecha\) \|\| bilHoyAR\(\), ts = new Date\(\)\.toISOString\(\)/.test(src), 'se guarda con el día elegido (y cuenta: se anotó ahora)');
ctx.__p = { tipo: 'egreso', monto: 100, fecha: '2026-12-10', cuenta: 'efectivo', billetera: 'negocio' };
ok(run("bilMovDePropuesta(__p, '2026-12-12', 't')").fecha === '2026-12-10', 'lo dictado con "ayer" o "el lunes" se guarda con ese día');
ctx.__p = { tipo: 'egreso', monto: 100, fecha: '2099-01-01', cuenta: 'efectivo', billetera: 'negocio' };
ok(run("bilMovDePropuesta(__p, '2026-12-12', 't')").fecha === '2026-12-12', 'una fecha del futuro no: queda hoy');
ok(/hoy: bilHoyAR\(\)/.test(src) && /bilPropSet\(\$\{i\},'fecha',%\)/.test(src), 'al dictar manda la fecha de hoy, y en la revisión se puede cambiar el día');
// Sumar un día de antes del arranque
const INI2 = '2026-12-11T02:59:59.999Z';
const D10 = [
  { id: 'a', fecha: '2026-12-10', ts: '2026-12-10T23:00:00.000Z', tipo: 'ingreso', monto: 410000, cuenta: 'efectivo' },
  { id: 'b', fecha: '2026-12-10', ts: '2026-12-10T23:00:01.000Z', tipo: 'ingreso', monto: 230000, cuenta: 'mp' },
  { id: 'c', fecha: '2026-12-10', ts: '2026-12-12T13:00:00.000Z', tipo: 'egreso', monto: 5000, cuenta: 'efectivo' },   // cargado hoy con fecha del 10: ya cuenta
];
ok(run(`bilFaltanDelDia(${JSON.stringify(D10)}, '${INI2}', [])`).length === 2, 'el 10/12 es de antes del arranque: 2 de esos no cuentan (el cargado hoy con esa fecha sí)');
ok(run(`bilSumar(bilDesdeInicio(${JSON.stringify(D10)}, '${INI2}', ['2026-12-10']))`).saldo === 635000, 'sumado el 10/12: cuenta todo lo de ese día');
// el botón: suma al saldo solo lo que faltaba y guarda el día
const APL = [], INI_SET = [];
ctx.__APL = APL; ctx.__INI = INI_SET;
ctx.db = { collection: () => ({ doc: () => ({ set: async d => { INI_SET.push(d); } }) }) };
run('_bilAplicarNegocio = async (m, q) => { __APL.push([m.id, !!q]); }; confirm = () => true; firebase = { firestore: { FieldValue: { arrayUnion: x => ({ union: x }), arrayRemove: x => ({ remove: x }) } } }');
run(`BIL.inicio = '${INI2}'; BIL.dias = []; BIL.dia = { fecha: '2026-12-10', todos: ${JSON.stringify(D10)} }`);
await run('bilSumarDia(false)');
ok(APL.map(x => x[0]).join() === 'a,b' && APL.every(x => !x[1]) && INI_SET[0] && INI_SET[0].dias.union === '2026-12-10', '➕ Sumar este día: al saldo entra lo que faltaba (no lo que ya contaba) y queda anotado el día', [APL, INI_SET]);
APL.length = 0; INI_SET.length = 0;
run("BIL.dias = ['2026-12-10']");
await run('bilSumarDia(true)');
ok(APL.map(x => x[0]).join() === 'a,b' && APL.every(x => x[1]) && INI_SET[0].dias.remove === '2026-12-10', '➖ Sacar este día lo deshace');
run("BIL.dia = { fecha: '2026-12-10', todos: " + JSON.stringify(D10) + " }; BIL.dias = []");
const dh = run('_bilDiaHtml()');
ok(/Entró/.test(dh) && /640\.000/.test(dh) && /➕ Sumar este día/.test(dh) && /bil-mov fuera/.test(dh), '📅 Ver un día: entró / salió / quedó, los que no cuentan en gris y el botón para sumarlo');
run("BIL.dias = ['2026-12-10']");
ok(/Día sumado/.test(run('_bilDiaHtml()')) && /➖ Sacar este día/.test(run('_bilDiaHtml()')), 'si ya está sumado, lo dice y deja sacarlo');
run('BIL.dia = null; BIL.dias = []; BIL.inicio = null');
ok(/<input type="date" max="\$\{bilHoyAR\(\)\}"[^>]*onchange="bilVerDia\(this\.value\)"/.test(src), 'abajo del mes: "📅 Ver lo de un día" con calendario');
{ const cx = leer('caja_extra.js');
  const cctx = { console, Promise };
  vm.createContext(cctx); vm.runInContext(cx.slice(cx.indexOf('function cdMovsQueCuentan'), cx.indexOf('async function _cdInicioBilletera')), cctx);
  cctx.D = D10; cctx.I = INI2;
  ok(vm.runInContext("cdMovsQueCuentan(D, I, ['2026-12-10'])", cctx).length === 3 && vm.runInContext('cdMovsQueCuentan(D, I, [])', cctx).length === 1, 'el Recalcular de la Caja Dueño también cuenta los días sumados'); }

  console.log('\n6) Lo que contesta la IA (api/ai.js)');
  const ai = await import('data:text/javascript;base64,' + Buffer.from(leer('api/ai.js').replace(/^import .*$/m, 'const corteSiNoAutorizadoEdge = async () => null;')).toString('base64'));
  const d = ai.parsearDictado('{"movimientos":[{"tipo":"egreso","monto":"2.000","desc":"Repuestos","cat":"Mercadería"},{"tipo":"ingreso","monto":5000,"desc":"Venta","cuenta":"mp","billetera":"personal"},{"tipo":"egreso","monto":0,"desc":"x"}],"duda":""}', 'negocio');
  ok(d.movimientos.length === 2 && d.movimientos[0].monto === 2000 && d.movimientos[0].cuenta === 'efectivo' && d.movimientos[0].billetera === 'negocio' && d.movimientos[1].billetera === 'personal', 'el dictado: montos limpios, cuenta y billetera (sin monto no va)', d);
  ok(ai.parsearDictado('nada') === null && ai.parsearDictado('{"movimientos":[],"duda":"No dijiste cuánto"}').duda === 'No dijiste cuánto', 'si no entendió, lo dice (no inventa)');
  const c = ai.parsearComprobante('{"legible":true,"tipo":"egreso","monto":"$ 12.500,50","fecha":"2026-12-01","proveedor":"Edenor","desc":"Luz","cat":"Servicios"}');
  ok(c && c.monto === 12501 && c.fecha === '2026-12-01' && c.desc === 'Luz', 'la boleta: total en pesos y fecha', c);
  const df = ai.parsearDictado('{"movimientos":[{"tipo":"egreso","monto":2000,"fecha":"2026-12-11"},{"tipo":"egreso","monto":5,"fecha":"2026-12-20"},{"tipo":"egreso","monto":7,"fecha":"2026-01-01"}],"duda":""}', 'negocio', '2026-12-12');
  ok(df.movimientos[0].fecha === '2026-12-11' && df.movimientos[1].fecha === '' && df.movimientos[2].fecha === '', '"ayer" llega con su fecha; del futuro o de hace más de 90 días, no (queda hoy)', df.movimientos.map(m => m.fecha));
  ok(/Hoy es \$\{diaSem\} \$\{hoy\}/.test(leer('api/ai.js')) && /"fecha":""/.test(leer('api/ai.js')), 'a la IA se le dice qué día es hoy para entender "ayer" o "el lunes"');
  ok(ai.parsearComprobante('{"legible":false}') === null && ai.parsearComprobante('{"legible":true,"monto":0}') === null, 'ilegible o sin monto: no se inventa');
  const api = leer('api/ai.js');
  ok(/action === 'billeteraComprobante'/.test(api) && /type: 'document', source: \{ type: 'base64', media_type: 'application\/pdf'/.test(api), 'lee fotos y también facturas en PDF');
  console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
  process.exit(fails ? 1 : 0);
})();
