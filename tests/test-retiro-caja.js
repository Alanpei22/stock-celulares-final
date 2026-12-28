// 🏧 Retiro dejando $tanto en la caja (retiro-caja.js). Alan, 28/12.
const fs = require('fs'), path = require('path'), vm = require('vm');
const DIR = path.join(__dirname, '..') + '/', leer = f => fs.readFileSync(DIR + f, 'utf8');
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const { rtCuenta } = require('../retiro-caja.js');

console.log('1) Cuánto separar');
let c = rtCuenta({ hay: 380000, queda: 100000 });
ok(c.sacar === 280000 && c.quedan === 100000, 'sin contar billetes: la diferencia justa', c);
c = rtCuenta({ hay: 383500, queda: 100000, billetes: { 20000: 15, 10000: 7, 2000: 4, 1000: 5, 500: 1 } });
ok(c.sacar + c.quedan === 383500 && c.quedan >= 100000 && c.lista[0].d === 20000 && c.lista[0].n === 14, 'con los billetes contados: separa los grandes y nunca deja menos de lo pedido', c);
ok(c.lista.reduce((s, x) => s + x.d * x.n, 0) === c.sacar, 'los billetes que dice suman lo que se anota');
c = rtCuenta({ hay: 110000, queda: 100000, billetes: { 20000: 5, 10000: 0, 2000: 5 } });
ok(c.sacar === 10000 && c.lista.length === 1 && c.lista[0].d === 2000 && c.lista[0].n === 5, 'si los grandes no entran, usa los más chicos', c);
c = rtCuenta({ hay: 115000, queda: 100000, billetes: { 20000: 5, 10000: 1, 1000: 5 } });
ok(c.sacar === 15000, 'combina', c);
ok(rtCuenta({ hay: 90000, queda: 100000 }).sacar === 0, 'si hay menos, no se retira nada');
ok(rtCuenta({ hay: 100000, queda: 90000, billetes: { 20000: 5 } }).sacar === 0, 'si no se puede con los billetes que hay, no inventa');

(async () => {
console.log('2) En la app');
const els = {}, ADD = [], TO = [], TG = [], PIN = [];
const nodo = () => { const n = { style: {}, classList: { add() {}, remove() {} } }; let h = '';
  Object.defineProperty(n, 'innerHTML', { get: () => h, set: v => { h = v; (v.match(/<[^>]*id="[\w-]+"[^>]*>/g) || []).forEach(t => { const id = t.match(/id="([\w-]+)"/)[1]; els[id] = nodo(); els[id].value = (t.match(/value="([^"]*)"/) || [])[1] || ''; }); } });
  n.remove = () => { delete els[n.id]; }; return n; };
const ctx = { console, Date, Math, Number, String, Object, localStorage: { getItem: () => '' }, document: { getElementById: id => els[id] || null, createElement: nodo, head: { appendChild() {} }, body: { appendChild: n => { els[n.id] = n; } } },
  CHQ_CFG: { fondo: 100000 }, _cajaIsOwner: false, esEmp: false, currentDate: '2026-12-28', _todayAR: () => '2026-12-28', _getCierreEsperado: () => 777000, tpEsEmpleado: () => ctx.esEmp, tpFrenar: () => ctx.frena,
  fmt: n => '$' + Number(n).toLocaleString('es-AR'), esc: s => String(s), toast: (m, t) => TO.push([t, m]), tgNotify: m => TG.push(m), tgMonto: n => '$' + n, tgHora: () => '14:05', tpFirma: () => ({ cargadoPor: 'Persona A' }),
  requireCajaOwnerPin: (cb, m) => PIN.push([cb, m]), db: { collection: n => ({ add: async d => { if (ctx.falla) throw new Error('x'); ADD.push([n, d]); } }) } };
vm.createContext(ctx);
vm.runInContext(leer('retiro-caja.js').replace("if (typeof module", "if (false && typeof module"), ctx);
const cont = { contado: 380000, billetes: { 20000: 19 }, hora: '14:00' };
ok(ctx.rtOfrecer(cont) === true && /Contaste <b>\$380\.000/.test(els['rt-ov'].innerHTML) && /280\.000/.test(els['rt-res'].innerHTML), 'después del chequeo dice cuánto separar', els['rt-res'] && els['rt-res'].innerHTML);
ok(!/777/.test(els['rt-ov'].innerHTML + els['rt-res'].innerHTML), 'sin mostrar lo que la app esperaba (sigue siendo a ciegas)');
ctx.rtConfirmar();
ok(PIN.length === 1 && !ADD.length, 'para anotarlo pide el PIN del dueño');
await PIN[0][0]();
const m = ADD[0] && ADD[0][1];
ok(m && ADD[0][0] === 'caja_movimientos' && m.tipo === 'egreso' && m.categoria === 'Retiro dueño' && m.monto === 280000 && m.metodoPago === 'Efectivo' && m.fecha === '2026-12-28' && /quedan \$100\.000/.test(m.descripcion), 'queda como Retiro dueño, en efectivo, en la caja de hoy', m);
ok(/Retiro \$280000/.test(TG[0]) && /Persona A/.test(TG[0]) && !els['rt-ov'], 'avisa por Telegram quién y cuánto, y se cierra', TG);
ok(ctx.rtOfrecer({ contado: 100500, billetes: { 100: 5, 20000: 5 }, hora: '14:00' }) === false, 'por monedas no molesta');
ctx.CHQ_CFG = {}; ok(ctx.rtOfrecer(cont) === false, 'sin monto elegido, no aparece nada (como antes)');
ctx.CHQ_CFG = { fondo: 100000 }; ctx.esEmp = true;
ok(ctx.rtOfrecer(cont) === false, 'a un empleado sin permiso no se le muestra');
ctx.CHQ_CFG = { fondo: 100000, retiroEmpleados: true }; ctx.rtOfrecer(cont); ctx.frena = true; await ctx.rtConfirmar();
ok(ADD.length === 1, 'con el permiso prendido pero sin "gastos": no puede');
ctx.frena = false; ctx.falla = true; await ctx.rtConfirmar();
ok(ADD.length === 1 && /No se pudo/.test(TO.slice(-1)[0][1]) && !!els['rt-ov'], 'si falla, lo dice y se puede reintentar');
ctx.falla = false; await ctx.rtConfirmar();
ok(ADD.length === 2 && PIN.length === 1, 'con el permiso, lo anota sin PIN');
ctx.rtAbrir();
ok(els['rt-hay'].value === '' , 'desde el menú, al empleado no le dice cuánto debería haber');
ctx.rtCerrar(); ctx._cajaIsOwner = true; ctx.rtAbrir();
ok(els['rt-hay'].value === '777000', 'al dueño sí se lo pone');
ctx.rtCerrar(); ctx.currentDate = '2026-12-20'; ctx.rtAbrir();
ok(!els['rt-ov'] && /otro día/.test(TO.slice(-1)[0][1]), 'mirando otro día no deja (el efectivo es el de hoy)');
ok(/rtOfrecer\(\{ contado: total, billetes, hora \}\)/.test(leer('chequeo.js')) && /src="retiro-caja\.js"/.test(leer('caja.html')) && /onClick: \(\) => \(typeof rtAbrir/.test(leer('caja.js')), 'está enganchado al chequeo y en el menú');
console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
process.exit(fails ? 1 : 0);
})();
