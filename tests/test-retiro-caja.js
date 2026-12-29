// 🏧 Retiro dejando $tanto en la caja (retiro-caja.js). Alan, 28/12.
const fs = require('fs'), path = require('path'), vm = require('vm');
const DIR = path.join(__dirname, '..') + '/', leer = f => fs.readFileSync(DIR + f, 'utf8');
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const { rtCuenta } = require('../retiro-caja.js');

console.log('1) La regla (Alan, 30/12): siempre menos de $100.000, salvo que sean billetes chicos');
const C = b => rtCuenta(b, 100000), suma = b => Object.keys(b).reduce((t, d) => t + d * b[d], 0);
let c = C({ 20000: 11, 2000: 1 });
ok(c.sacar === 140000 && c.quedan === 82000 && c.lista.length === 1 && c.lista[0].n === 7, '$222.000 (el caso de Alan): saca 7 de $20.000 y quedan $82.000', c);
ok(C({ 20000: 4, 10000: 1, 1000: 9 }).sacar === 0, '$99.000: no se pide nada');
c = C({ 20000: 5 }); ok(c.sacar === 20000 && c.quedan === 80000, '$100.000 justos: ya hay que sacar (tiene que haber MENOS)', c);
c = C({ 10000: 3, 2000: 60 }); ok(c.sacar === 30000 && c.quedan === 120000, 'con $120.000 en billetes de $2.000: saca los grandes y deja TODOS los chicos', c);
ok(C({ 2000: 70, 1000: 20, 500: 10 }).sacar === 0, '$165.000 todo en chicos: se dejan, no se pide retiro');
c = C({ 20000: 2, 10000: 9 }); ok(c.sacar === 40000 && c.quedan === 90000 && c.lista[0].d === 20000, 'primero los de $20.000', c);
c = C({ 20000: 1, 10000: 12 }); ok(c.sacar === 50000 && c.quedan === 90000 && c.lista.length === 2, 'si no alcanza, sigue con los de $10.000', c);
let malas = 0;
for (let i = 0; i < 3000; i++) {
  const b = {}; [20000, 10000, 2000, 1000, 500, 200, 100].forEach((d, k) => { b[d] = (i * (k * 7 + 3) + k) % (d >= 10000 ? 15 : 40); });
  const x = C(b), chicos = suma(b) - 20000 * b[20000] - 10000 * b[10000];
  const bien = x.sacar + x.quedan === suma(b) && x.lista.every(l => l.d >= 10000 && l.n <= b[l.d]) && x.lista.reduce((t, l) => t + l.d * l.n, 0) === x.sacar
    && (x.quedan < 100000 || x.quedan === chicos) && (suma(b) >= 100000 || x.sacar === 0);
  if (!bien) malas++;
}
ok(malas === 0, '3.000 cajas distintas: siempre queda menos de $100.000 o solo billetes chicos', malas);
ok(rtCuenta({ 20000: 30 }, 0).sacar === 0, 'apagado, no pide nada');

(async () => {
console.log('2) En la app');
const els = {}, ADD = [], TO = [], TG = [], PIN = [];
const nodo = () => { const n = { style: {}, classList: { add() {}, remove() {} } }; let h = '';
  Object.defineProperty(n, 'innerHTML', { get: () => h, set: v => { h = v; (v.match(/<[^>]*id="[\w-]+"[^>]*>/g) || []).forEach(t => { const id = t.match(/id="([\w-]+)"/)[1]; els[id] = nodo(); els[id].value = (t.match(/value="([^"]*)"/) || [])[1] || ''; }); } });
  n.remove = () => { delete els[n.id]; }; return n; };
const LS = {}; let CONF = true; const TRAB = [];
const ctx = { console, Date, Promise, setTimeout: (f, ms) => { const t = setTimeout(f, ms); t.unref(); return t; }, confirm: () => CONF, _CHQ_RETIRO: 'chqRetiro', _chqHoy: () => '2026-12-28', _chqSet: (k, v) => { LS[k] = v; }, _chqTrabar: h => TRAB.push(h),
  _chqRetiroPendiente: () => (LS.chqRetiro && LS.chqRetiro.fecha === '2026-12-28' ? LS.chqRetiro : null), Math, Number, String, Object, localStorage: { getItem: () => '' }, document: { getElementById: id => els[id] || null, createElement: nodo, head: { appendChild() {} }, body: { style: {}, classList: { add() {}, remove() {} }, appendChild: n => { els[n.id] = n; } } },
  CHQ_CFG: {}, _cajaIsOwner: false, esEmp: false, currentDate: '2026-12-28', _todayAR: () => '2026-12-28', _getCierreEsperado: () => 777000, tpEsEmpleado: () => ctx.esEmp, tpFrenar: () => ctx.frena,
  fmt: n => '$' + Number(n).toLocaleString('es-AR'), esc: s => String(s), toast: (m, t) => TO.push([t, m]), tgNotify: m => TG.push(m), tgMonto: n => '$' + n, tgHora: () => '14:05', tpFirma: () => ({ cargadoPor: 'Persona A' }),
  requireCajaOwnerPin: (cb, m) => PIN.push([cb, m]), db: { collection: n => ({ add: async d => { if (ctx.falla) throw Object.assign(new Error('x'), { code: ctx.falla }); ADD.push([n, d]); } }) } };
vm.createContext(ctx);
vm.runInContext(leer('retiro-caja.js').replace("if (typeof module", "if (false && typeof module"), ctx);
const cont = { contado: 380000, billetes: { 20000: 19 }, hora: '14:00' };
ctx.CHQ_CFG = { retiroEmpleados: true };
ctx.rtAbrir();
ok(els['rt-hay'].value === '' , 'desde el menú, al empleado no le dice cuánto debería haber');
ctx.rtCerrar(); ctx._cajaIsOwner = true; ctx.rtAbrir();
ok(els['rt-hay'].value === '777000', 'al dueño sí se lo pone');
ctx.rtCerrar(); ctx.currentDate = '2026-12-20'; ctx.rtAbrir();
ok(!els['rt-ov'] && /otro día/.test(TO.slice(-1)[0][1]), 'mirando otro día no deja (el efectivo es el de hoy)');
ok(/rtOfrecer\(\{ contado: total, billetes, hora \}\)/.test(leer('chequeo.js')) && /src="retiro-caja\.js"/.test(leer('caja.html')) && /onClick: \(\) => \(typeof rtAbrir/.test(leer('caja.js')), 'está enganchado al chequeo y en el menú');

console.log('3) En cada chequeo, obligatorio');
ctx.currentDate = '2026-12-28'; ctx._cajaIsOwner = false; ctx.esEmp = true; ctx.CHQ_CFG = {};   // sin tocar la configuración
const n0 = ADD.length, p0 = PIN.length;
ok(ctx.rtOfrecer({ contado: 165000, billetes: { 2000: 70, 1000: 20, 500: 10 }, hora: '14:00' }) === false && !LS.chqRetiro, 'todo en billetes chicos: sigue sin pedir nada');
ok(ctx.rtOfrecer(cont) === true && /Hay que hacer un retiro/.test(els['rt-ov'].innerHTML) && /300\.000/.test(els['rt-res'].innerHTML) && !/777/.test(els['rt-ov'].innerHTML + els['rt-res'].innerHTML), 'sale solo, sin configurar nada, y a cualquier cuenta (y a ciegas: no muestra lo esperado)');
ok(!/Ahora no|rtCerrar\(\)|id="rt-queda"/.test(els['rt-ov'].innerHTML), 'no se puede cerrar ni cambiar el monto');
ok(!!LS.chqRetiro && LS.chqRetiro.contado === 380000, 'queda anotado en el aparato');
delete els['rt-ov']; ctx.rtCerrar();
ok(ctx.rtPendienteMostrar() === true && !!els['rt-ov'], 'recargar la página no lo saltea');
CONF = true; ctx.rtRecontar();
ok(TRAB.join() === '14:00' && !!LS.chqRetiro, 'si contó mal, cuenta de nuevo (y sigue pendiente hasta terminar)');
ctx.rtOfrecer({ contado: 80000, billetes: { 20000: 4 }, hora: '14:00' });
ok(!LS.chqRetiro && !els['rt-ov'], 'si al recontar hay menos de $100.000, se libera');
ctx.rtOfrecer(cont); await ctx.rtConfirmar();
ok(ADD.length === n0 + 1 && ADD[n0][1].monto === 300000 && ADD[n0][1].categoria === 'Retiro dueño' && ADD[n0][1].metodoPago === 'Efectivo' && ADD[n0][1].tipo === 'egreso' && ADD[n0][1].fecha === '2026-12-28' && ADD[n0][1].retiroObligatorio === true && PIN.length === p0, 'el que contó lo anota sin el PIN del dueño', ADD[n0]);
ok(/Retiro obligatorio \$300000/.test(TG.slice(-1)[0]) && !LS.chqRetiro && !els['rt-ov'], 'avisa por Telegram y destraba');
ctx.rtOfrecer(cont); LS.chqRetiro = null; await ctx.rtConfirmar();
ok(ADD.length === n0 + 1 && !els['rt-ov'], 'si ya se anotó en otra ventana, no se anota dos veces');
ctx.rtOfrecer(cont); ctx.falla = 'unavailable'; await ctx.rtConfirmar();
ok(!!LS.chqRetiro && !!els['rt-ov'], 'si falla, sigue trabado y se puede reintentar');
ctx.falla = 'permission-denied'; await ctx.rtConfirmar();
ok(!els['rt-ov'] && /Falta un retiro/.test(TG.slice(-1)[0]), 'si su cuenta no tiene permiso, no traba el local: le avisa al dueño', TG.slice(-1));
ctx.falla = false; ctx.rtOfrecer(cont); ctx.rtSaltear();
ok(PIN.length === p0 + 1 && !!els['rt-ov'], 'seguir sin retirar pide el PIN'); PIN[p0][0]();
ok(!els['rt-ov'] && !LS.chqRetiro, 'y con el PIN, el dueño sigue');
ctx.rtOfrecer({ contado: 150000, billetes: { 10000: 3, 2000: 60 }, hora: '14:00' });
ok(/Quedan \$120\.000 en la caja, en billetes chicos/.test(els['rt-res'].innerHTML), 'si lo que queda son chicos, lo dice', els['rt-res'].innerHTML);
ctx.CHQ_CFG = { maximo: 500000 };
ok(ctx.rtPendienteMostrar() === false && !els['rt-ov'] && !LS.chqRetiro, 'si el dueño sube el monto, se destraba solo');
ok(ctx.rtOfrecer(cont) === false, 'y con el monto nuevo no lo pide');
const chq = leer('chequeo.js');
ok(/if \(_chqRetiroPendiente\(\)\)[\s\S]{0,160}_chqTrabar\('retiro'\)/.test(chq) && /Falta hacer el retiro de caja/.test(chq), 'irse a Stock o Reparaciones tampoco lo saltea');
console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
process.exit(fails ? 1 : 0);
})();
