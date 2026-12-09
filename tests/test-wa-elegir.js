// 💬 Mensajes precargados para las reparaciones, con pastillitas.
// Alan (09/12): "son como mensajes ya puestos con pastillitas y un acceso
// directo a hablarle con un mensaje precargado a los equipos para reparar".
const fs = require('fs'), vm = require('vm'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');

const nodos = {};
const mk = tag => { const n = { tag, id: '', className: '', innerHTML: '', value: '', textContent: '', style: {}, remove() { delete nodos[this.id]; } }; return n; };
const ABIERTO = [], LOG = [];
const ctx = { console, Math, Date, JSON, Number, String, Array, Object, RegExp, encodeURIComponent, setTimeout,
  window: { _DAKI_NAME: 'TechPoint' },
  document: {
    getElementById: id => nodos[id] || null, createElement: mk,
    head: { appendChild() {} }, body: { appendChild(n) { nodos[n.id] = n; } },
  },
  navigator: { clipboard: { writeText: async t => { ctx.__COPIADO = t; } } },
  toast: m => { ctx.__TOAST = m; }, waAbrir: u => ABIERTO.push(u), logActivity: x => LOG.push(x),
  BIZ_DATA: { dir: 'Urquiza 4741', tel: '11 7239-2511', extra: 'Lun y mar 9:30 a 19:30' },
};
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(leer('tp-fases.js'), ctx, { filename: 'tp-fases.js' });
const run = c => vm.runInContext(c, ctx);
// Las pastillitas y el texto se pintan con getElementById: los creo vacíos
const arrancar = id => { run(`tpWaElegir('${id}')`); ['tpwa-pills', 'tpwa-txt', 'tpwa-cuenta'].forEach(k => { nodos[k] = nodos[k] || mk('x'); nodos[k].id = k; }); run('tpWaPill(_tpWaSel.k)'); };
run(`REPAIRS = [
  { id: 'r1', nOrden: 8796, nombre: 'Milagros Pérez', tlf: '1123456789', marca: 'Motorola', modelo: 'e14', estado: 'listo', fase: 'listo', arreglo: 'Cambio de módulo', monto: 65000, sena: 20000 },
  { id: 'r2', nOrden: 8800, nombre: 'Juan', marca: 'iPhone', modelo: '11', estado: 'reparando', fase: 'repuesto' },
]`);

console.log('\n1) El cartel');
arrancar('r1');
ok(!!nodos['tpwa-modal'] && /Orden N°8796/.test(nodos['tpwa-modal'].innerHTML) && /Milagros Pérez/.test(nodos['tpwa-modal'].innerHTML) && /\+5491123456789/.test(nodos['tpwa-modal'].innerHTML), 'con la orden, el cliente y su número');
const pills = nodos['tpwa-pills'].innerHTML;
['Orden recibida', 'En diagnóstico', 'Presupuesto', 'Esperando repuesto', 'En reparación', 'Listo para retirar', 'Entregado', 'Sin reparación', 'Recordatorio de retiro', 'Consulta de seguimiento']
  .forEach(t => ok(pills.includes('>' + t + '<'), 'pastillita "' + t + '"'));
ok(/tpwa-pill on actual[^>]*>Listo para retirar</.test(pills), 'arranca marcada la del estado de la orden', pills.match(/class="tpwa-pill on[^"]*"[^>]*>[^<]*/));
ok(/ya está listo/.test(nodos['tpwa-txt'].value) && /\$45\.000/.test(nodos['tpwa-txt'].value), 'con el texto de ese estado y sus datos (el saldo, no el total)', nodos['tpwa-txt'].value);

console.log('\n2) Otra pastillita: otro texto, mismo estado');
run("tpWaPill('repuesto')");
ok(/esperando que llegue el repuesto/.test(nodos['tpwa-txt'].value) && /Motorola e14/.test(nodos['tpwa-txt'].value), 'cambia el texto');
ok(run("REPAIRS[0].estado") === 'listo' && run("REPAIRS[0].fase") === 'listo', 'la orden sigue en el mismo estado');
run("tpWaPill('seguimiento')");
ok(/¿Cómo anda el equipo\?/.test(nodos['tpwa-txt'].value) && /N°8796/.test(nodos['tpwa-txt'].value), 'la consulta de seguimiento');
run("WA_TEMPLATES = { fase_entregado: 'Gracias {nombre}, de {NEGOCIO}' }"); run("tpWaPill('entregado')");
ok(nodos['tpwa-txt'].value === 'Gracias Milagros, de TechPoint', 'si editaste la plantilla de esa fase (✏️), usa la tuya', nodos['tpwa-txt'].value);

console.log('\n3) Retocar y mandar');
nodos['tpwa-txt'].value = 'Hola Milagros, te espero hasta las 20 👍';
run('tpWaElegidoAbrir()');
ok(ABIERTO.length === 1 && ABIERTO[0].startsWith('https://wa.me/5491123456789?text=') && decodeURIComponent(ABIERTO[0].split('text=')[1]) === 'Hola Milagros, te espero hasta las 20 👍', 'abre WhatsApp con el texto retocado', ABIERTO);
ok(LOG.length === 1 && /WhatsApp \(Entregado\) a Milagros/.test(LOG[0].desc), 'queda anotado en la actividad', LOG);
ok(!nodos['tpwa-modal'], 'y el cartel se cierra');
arrancar('r2');
ok(!nodos['tpwa-modal'] && /No hay teléfono/.test(run('__TOAST')), 'sin teléfono no abre, y avisa');

console.log('\n4) Enganchado');
const rp = leer('repairs.js');
ok(/tpWaElegir' : 'repairWhatsApp'\}\('\$\{r\.id\}'\)`, '📲', 'Avisar'/.test(rp), 'el "📲 Avisar" de cada reparación en la lista abre los mensajes');
ok(/rep-act--wa" onclick="\$\{typeof tpWaElegir === 'function' \? 'tpWaElegir' : 'repairWhatsApp'\}/.test(rp), 'el botón de WhatsApp de la ficha, también');
ok(/💬 Otro mensaje/.test(rp), 'y en "Aviso al cliente" de la ficha: "💬 Otro mensaje"');

console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
process.exit(fails ? 1 : 0);
