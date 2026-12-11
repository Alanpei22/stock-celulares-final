// 🧑‍💼 Quién vendió y 🌐 dónde (local / online), y 💸 comisiones (canal-venta.js).
// Alan (27/11): "contraté una chica, sus ventas online van a tener comisión;
// que se marque si es online o en el local (esa sin comisión)". Y después:
// "que también se registre los que venden en el local, todo uno solo;
// detectá qué usuario es el de la compu principal y ahí, en cada venta, que
// se puedan seleccionar los nombres".
const fs = require('fs'), vm = require('vm'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');

// DOM chiquito: lo justo para el bloque
const els = {};
function nodo(id) {
  const n = { id, value: '', style: {}, dataset: {}, _h: '', parentNode: null,
    classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, toggle(c, on) { (on === undefined ? !this._s.has(c) : on) ? this._s.add(c) : this._s.delete(c); }, contains(c) { return this._s.has(c); } },
    insertBefore() {}, focus() {},
    querySelectorAll(sel) { return sel === '.cv-op' ? (this._ops || []) : []; },
    set innerHTML(h) {
      this._h = h;
      this._ops = [...h.matchAll(/data-cv="(\w+)"/g)].map(m => { const o = nodo('op'); o.dataset.cv = m[1]; return o; });
      [...h.matchAll(/id="([\w-]+)"/g)].forEach(m => { els[m[1]] = els[m[1]] || nodo(m[1]); });
    },
    get innerHTML() { return this._h; } };
  return n;
}
const ref = nodo('mov-cliente-section'); ref.parentNode = nodo('form');
els['mov-cliente-section'] = ref;
const LS = {};
const TOASTS = [];
let MOSTRADOR = false, USUARIO = 'Sofi', UID = 'uid-sofi';
const ctx = { console, String, Number, Math, Object, JSON, Array, Set, Promise, Date,
  localStorage: { getItem: k => (k in LS ? LS[k] : null), setItem: (k, v) => { LS[k] = String(v); } },
  tpUsuario: () => ({ nombre: USUARIO, rol: 'empleado' }),
  currentUser: () => ({ uid: UID }),
  tpMostrador: () => MOSTRADOR,
  toast: (m, t) => TOASTS.push([m, t]),
  document: { getElementById: id => els[id] || null, head: { appendChild() {} } } };
ctx.document.createElement = () => { const n = nodo('nuevo'); return new Proxy(n, { set(t, k, v) { t[k] = v; if (k === 'id') els[v] = t; return true; } }); };
vm.createContext(ctx);
vm.runInContext(leer('canal-venta.js'), ctx, { filename: 'canal-venta.js' });
const run = c => vm.runInContext(c, ctx);
LS.cvAjustesVenta = JSON.stringify({ nombres: ['Alan', 'Nacho', 'Sofi'], compartidas: ['uid-compu'] });

console.log('\n1) En la compu principal (cuenta compartida): se toca quién vendió');
USUARIO = 'TechPoint'; UID = 'uid-compu';
ok(run('cvCuentaCompartida()') === true, 'reconoce la cuenta compartida (la marcada desde el informe)');
run("cvMontar('mov', 'mov-cliente-section')");
const chips = els['mov-cv-chips'].innerHTML;
ok(['Alan', 'Nacho', 'Sofi', 'Otra persona'].every(n => chips.includes(n)) && /En el local/.test(els['mov-canal'].innerHTML) && /Online/.test(els['mov-canal'].innerHTML),
   'en CADA venta: "¿Quién vendió?" con los nombres, y "¿Dónde?" local / online', chips);
ok(els['mov-cv-nombre'].value === '' && run("cvFalta('mov')") === true && TOASTS.some(t => /quién hizo la venta/.test(t[0])), 'no se elige solo: sin tocar un nombre, no se guarda');
run("cvQuien('mov', 'Nacho')");
let d = run("cvAplicar({}, 'mov')");
ok(run("cvFalta('mov')") === false && d.vendidoPor === 'Nacho' && d.canal === 'local' && !('vendedorOnline' in d), 'venta en el local: queda a nombre de Nacho, sin comisión', d);
run("cvMontar('mov', 'mov-cliente-section')");
run("cvQuien('mov', 'Sofi')"); run("cvElegir('mov', 'online')");
d = run("cvAplicar({}, 'mov')");
ok(d.vendidoPor === 'Sofi' && d.canal === 'online' && d.vendedorOnline === 'Sofi', 'venta online de Sofi', d);
run("cvMontar('mov', 'mov-cliente-section')");
ok(els['mov-cv-nombre'].value === '' && run("cvAplicar({}, 'mov')").canal === 'local', 'la próxima venta arranca de cero (sin nombre y en el local)');
MOSTRADOR = true; UID = 'otra-cuenta';
ok(run('cvCuentaCompartida()') === true, 'la compu en "modo mostrador" también cuenta como compartida');
MOSTRADOR = false;

console.log('\n2) Con una cuenta personal: va su nombre solo');
USUARIO = 'Sofi'; UID = 'uid-sofi';
run("cvMontar('mov', 'mov-cliente-section')");
ok(els['mov-cv-nombre'].value === 'Sofi' && run("cvFalta('mov')") === false, 'en su celu, con su cuenta, ya aparece elegida ella');
run("cvQuien('mov', '')"); els['mov-cv-nombre'].value = 'Caro';
const ESCRITO_NOM = [];
ctx.firebase = { firestore: { FieldValue: { arrayUnion: v => ({ arrayUnion: v }) } } };
ctx.db = { collection: c => ({ doc: id => ({ set: (d, o) => { ESCRITO_NOM.push([c, id, d, o]); return Promise.resolve(); },
  get: () => Promise.resolve({ exists: false }) }) }) };
ok(run("cvAplicar({}, 'mov')").vendidoPor === 'Caro', '"Otra persona…" deja escribir un nombre');
// Alan (02/12): "fijate que queden guardados los que vamos poniendo y queden en forma de pastillitas"
run("cvMontar('mov', 'mov-cliente-section')");
ok(/>Caro<\/button>/.test(els['mov-cv-chips'].innerHTML), 'y en la venta siguiente "Caro" ya es una pastillita', els['mov-cv-chips'].innerHTML);
ok(ESCRITO_NOM.length === 1 && ESCRITO_NOM[0][0] === 'ajustes_venta' && ESCRITO_NOM[0][1] === 'vendedoras' && ESCRITO_NOM[0][2].nombres.arrayUnion === 'Caro' && ESCRITO_NOM[0][3].merge,
   'queda guardada en la base (para todas las compus y celus), sin pisar la lista', ESCRITO_NOM);
run("cvQuien('mov', '')"); els['mov-cv-nombre'].value = ' caro ';
run("cvAplicar({}, 'mov')");
ok(ESCRITO_NOM.length === 1 && (run('cvVendedoras()').filter(n => n.toLowerCase() === 'caro').length === 1), 'escrito otra vez (" caro "): no se repite');
delete ctx.db; delete ctx.firebase;
run("cvMostrar('mov', false)");
ok(JSON.stringify(run("cvAplicar({}, 'mov')")) === '{}' && run("cvFalta('mov')") === false, 'escondido (un gasto, o al editar una venta): no anota nada ni frena');
ok(JSON.stringify(run("cvNombresDeTexto('Sofi, caro,  Caro ,\\nNacho')")) === '["Sofi","Caro","Nacho"]', 'la lista de nombres se arma separando por comas (sin repetidos, prolija)');

console.log('\n2b) El orden de la lista (Alan, 09/12: "se está complicando mantener el orden")');
ctx.localStorage.setItem('cvAjustesVenta', JSON.stringify({ nombres: ['nacho', 'Sofía', 'MATI', 'Nacho ', 'sofia', 'caro', 'Juan pablo'], compartidas: [] }));
run('_cvAj = null');
ok(JSON.stringify(run('cvVendedoras()')) === '["Caro","Juan Pablo","Mati","Nacho","Sofía"]', 'sin repetidos (mayúsculas, tildes, espacios), prolijos y por orden alfabético', run('cvVendedoras()'));
run("cvMostrar('mov', true); cvMontar('mov', 'mov-cliente-section')");
const chipsOrd = (els["mov-cv-chips"].innerHTML.match(/>([^<]+)<\/button>/g) || []).map(x => x.slice(1, -9));
ok(JSON.stringify(chipsOrd.slice(0, 5)) === '["Caro","Juan Pablo","Mati","Nacho","Sofía"]' && /Otra persona/.test(chipsOrd[chipsOrd.length - 1]), 'las pastillitas salen en ese orden (después va la de su propia cuenta) y "Otra persona…" al final', chipsOrd);
run("cvQuien('mov', '')"); els['mov-cv-nombre'].value = '  sofia ';
ok(run("cvLeer('mov')").vendidoPor === 'Sofía', 'escrito a mano un nombre que ya está ("sofia"): la venta queda a nombre de "Sofía"');
els['mov-cv-nombre'].value = 'pedro gomez';
ok(run("cvLeer('mov')").vendidoPor === 'Pedro Gomez', 'uno nuevo se guarda prolijo ("Pedro Gomez")');
const rs = run(`cvResumen(${JSON.stringify([{ tipo: 'ingreso', vendidoPor: 'nacho', monto: 100, fecha: '2026-12-09' }, { tipo: 'ingreso', vendidoPor: 'Nacho ', monto: 200, fecha: '2026-12-09' }, { tipo: 'ingreso', vendidoPor: 'NACHO', monto: 300, fecha: '2026-12-09' }])}, '2026-12')`);
ok(rs.length === 1 && rs[0].nombre === 'Nacho' && rs[0].total === 600, 'en el informe, las ventas con el nombre escrito distinto son de la misma persona', rs.map(r => [r.nombre, r.total]));
ok(/JSON\.stringify\(crudos\) !== JSON\.stringify\(limpios\)/.test(leer('canal-venta.js')), 'al abrir el informe, el dueño deja la lista guardada limpia');

console.log('\n2c) Apodos: "Dani y Daniela son la misma persona" (Alan, 11/12)');
ctx.localStorage.setItem('cvAjustesVenta', JSON.stringify({ nombres: ['Dani', 'Nacho', 'daniela', 'dani'], compartidas: [] }));
run('_cvAj = null');
ok(JSON.stringify(run('cvVendedoras()')) === '["Daniela","Nacho"]', 'una sola pastillita: Daniela', run('cvVendedoras()'));
ctx.localStorage.setItem('cvAjustesVenta', JSON.stringify({ nombres: ['Dani', 'Nacho'], compartidas: [] }));
run('_cvAj = null');
ok(JSON.stringify(run('cvVendedoras()')) === '["Daniela","Nacho"]', 'aunque en la lista guardada esté solo "Dani", se muestra "Daniela"', run('cvVendedoras()'));
els['mov-cv-nombre'].value = 'dani';
ok(run("cvLeer('mov')").vendidoPor === 'Daniela', 'si escriben "dani", la venta queda a nombre de Daniela');
const rd = run(`cvResumen(${JSON.stringify([{ tipo: 'ingreso', vendidoPor: 'Dani', monto: 100, fecha: '2026-12-09' }, { tipo: 'ingreso', vendidoPor: 'Daniela', monto: 200, fecha: '2026-12-09' }, { tipo: 'ingreso', canal: 'online', vendedorOnline: 'DANI', monto: 50, fecha: '2026-12-09' }])}, '2026-12')`);
ok(rd.length === 1 && rd[0].nombre === 'Daniela' && rd[0].total === 350, 'en el informe, las ventas de "Dani" (también las viejas) se suman a Daniela', rd.map(x => [x.nombre, x.total]));
ok(JSON.stringify(run("cvNombresDeTexto('Dani, Nacho, Daniela')")) === '["Daniela","Nacho"]', 'al editar la lista a mano, "Dani" y "Daniela" quedan en una');
ok(run("cvNombreDeLista('Danielita')") === 'Danielita', 'otros nombres parecidos no se tocan');
run('_cvAj = null'); ctx.localStorage.setItem('cvAjustesVenta', 'null');

console.log('\n3) El informe: cuánto vendió cada uno y la comisión de las online');
const MOVS = [
  { tipo: 'ingreso', canal: 'online', vendidoPor: 'Sofi', vendedorOnline: 'Sofi', monto: 100000, gananciaARS: 30000, fecha: '2026-11-03' },
  { tipo: 'ingreso', canal: 'online', vendidoPor: 'sofi ', monto: 50000, fecha: '2026-11-10' },
  { tipo: 'ingreso', canal: 'local', vendidoPor: 'Sofi', monto: 40000, fecha: '2026-11-12' },
  { tipo: 'ingreso', canal: 'local', vendidoPor: 'Nacho', monto: 200000, fecha: '2026-11-12' },
  { tipo: 'ingreso', monto: 70000, fecha: '2026-11-12' },                       // de antes: sin vendedor
  { tipo: 'ingreso', canal: 'online', vendedorOnline: 'Sofi', monto: 20000, fecha: '2026-10-30' },
  { tipo: 'egreso', canal: 'online', vendidoPor: 'Sofi', monto: 5000, fecha: '2026-11-05' },
];
let r = JSON.parse(JSON.stringify(run(`cvResumen(${JSON.stringify(MOVS)}, '2026-11', { pct: 5, base: 'venta' })`)));
const sofi = r.find(x => x.nombre.toLowerCase().trim() === 'sofi'), nacho = r.find(x => x.nombre === 'Nacho');
ok(sofi && sofi.online.n === 2 && sofi.online.total === 150000 && sofi.local.n === 1 && sofi.local.total === 40000 && sofi.comision === 7500,
   'Sofi: 2 online ($150.000, 5% = $7.500) y 1 en el local, que no suma comisión', sofi);
ok(nacho && nacho.local.total === 200000 && nacho.online.n === 0 && nacho.comision === 0, 'Nacho: lo que vendió en el local, sin comisión', nacho);
ok(r.length === 2, 'las ventas de antes (sin vendedor) y los gastos no entran');
r = JSON.parse(JSON.stringify(run(`cvResumen(${JSON.stringify(MOVS)}, '2026-11', { pct: 10, base: 'ganancia' })`)));
ok(r.find(x => /sofi/i.test(x.nombre)).comision === 3000 && r.find(x => /sofi/i.test(x.nombre)).sinCosto === 1, 'sobre la ganancia: 10% de $30.000; la que no tiene costo se avisa aparte');
ok(run("cvCfgNormal({ pct: 300, base: 'x' })").pct === 5, 'un % imposible no se acepta');

console.log('\n4) Enganchado en los tres lugares donde se vende');
const caja = leer('caja.js'), app = leer('app.js'), cv = leer('canal-venta.js');
ok(/cvMontar\('mov', 'mov-cliente-section'\); cvMostrar\('mov', tipo === 'ingreso' && !editingMovId\)/.test(caja) && /cvAplicar\(data, 'mov'\)/.test(caja)
   && /if \(!_selectedRepairItem && typeof cvFalta === 'function' && cvFalta\('mov'\)\) return;/.test(caja), 'cobro de la caja (los cobros de reparación no lo exigen; al editar no se pisa)');
ok(/cvMontar\('ve', reg\.closest\('label'\) \|\| reg\)/.test(caja) && /cvFalta\('ve'\)\) return;/.test(caja) && /d\.vendedor = cvLeer\('ve'\)\.vendidoPor/.test(caja), 'venta de equipo de la caja: el nombre tocado es el vendedor del comprobante');
ok(/cvMontar\('sell', 'sell-canje'\)/.test(app) && /cvFalta\('sell'\)\) return;/.test(app) && /cvLeer\('sell'\)\.vendidoPor\) \|\| document\.getElementById\('sell-vendedor'\)\.value/.test(app) && /fgV\.style\.display = 'none'/.test(app),
   '"Vender" desde el Stock: reemplaza al desplegable de vendedor (no se pregunta dos veces)');
ok(/<script src="canal-venta\.js"><\/script>/.test(leer('caja.html')) && /<script defer src="canal-venta\.js"><\/script>/.test(leer('index.html')), 'se carga en las dos pantallas');
ok(/label: 'Ventas por vendedor'[\s\S]{0,200}hide: !isOwner/.test(caja), 'Caja → Informes → "Ventas por vendedor" (solo el dueño)');
ok(/collection\('config'\)\.doc\('comisiones'\)/.test(cv) && /'config',/.test(leer('firestore.rules')), 'el % vive en config (solo el dueño): nadie puede tocarse la comisión');
ok(/collection\('ajustes_venta'\)\.doc\('vendedoras'\)/.test(cv) && !/'ajustes_venta'/.test(leer('firestore.rules')), 'nombres y cuenta compartida en ajustes_venta (los lee la compu compartida)');
ok(/where\('fecha', '>=', ini\)\.where\('fecha', '<=', fin\)/.test(cv), 'el informe lee solo las ventas del mes elegido');

console.log('\n5) Historial: cuánto vendió, cuánto ganó y de qué (Alan, 04/12)');
const MOVS2 = [
  { tipo: 'ingreso', vendidoPor: 'Nacho', monto: 500000, gananciaARS: 80000, stockId: 'eq1', fecha: '2026-12-01' },          // equipo
  { tipo: 'ingreso', vendidoPor: 'Nacho', monto: 30000, gananciaARS: 18000, items: [{ source: 'producto' }], fecha: '2026-12-02' }, // accesorio
  { tipo: 'ingreso', vendidoPor: 'Nacho', monto: 20000, repairId: 'r1', esSena: true, fecha: '2026-12-02' },                 // seña: sin ganancia propia
  { tipo: 'ingreso', vendidoPor: 'Sofi', monto: 450000, sinCosto: true, gananciaARS: 5000, stockId: 'eq2',
    items: [{ source: 'equipo' }, { source: 'producto' }], fecha: '2026-12-03' },                                             // equipo sin costo + funda
  { tipo: 'ingreso', monto: 60000, gananciaARS: 20000, categoria: 'Reparación', fecha: '2026-12-03' },                       // sin vendedor
  { tipo: 'ingreso', vendidoPor: 'Nacho', monto: 999, fecha: '2026-11-30' },                                                 // otro mes
];
r = JSON.parse(JSON.stringify(run(`cvResumen(${JSON.stringify(MOVS2)}, '2026-12', {})`)));
const n2 = r.find(x => x.nombre === 'Nacho'), s2 = r.find(x => x.nombre === 'Sofi');
ok(r[0].nombre === 'Nacho' && n2.n === 3 && n2.total === 550000 && n2.ganancia === 98000 && n2.sinGanancia === 0,
   'Nacho: 3 ventas, $550.000 vendidos, $98.000 de ganancia (la seña no cuenta como "sin costo")', n2);
ok(n2.rubros.equipos.total === 500000 && n2.rubros.acces.total === 30000 && n2.rubros.repar.n === 1, 'separado por rubro: equipos, accesorios, reparaciones', n2.rubros);
ok(s2.rubros.equipos.n === 1 && !s2.rubros.acces && s2.ganancia === 5000 && s2.sinGanancia === 1, 'un celu con funda va a equipos; sin costo del equipo se avisa', s2);
const t2 = JSON.parse(JSON.stringify(run(`cvTotalesMes(${JSON.stringify(MOVS2)}, '2026-12')`)));
ok(t2.n === 5 && t2.total === 1060000 && t2.ganancia === 123000 && t2.sinNombre.n === 1 && t2.sinNombre.total === 60000, 'arriba: el mes entero y lo que quedó sin vendedor', t2);
ok(run("cvMesCorrido('2026-12', 1)") === '2027-01' && run("cvMesCorrido('2026-01', -1)") === '2025-12', '◀ ▶ pasan de mes (y de año)');
const csv = run(`cvCsv(${JSON.stringify(MOVS2)}, '2026-12')`);
ok(csv.charCodeAt(0) === 0xfeff && /^﻿Fecha;Vendió;Dónde;Rubro;Descripción;Cobrado;Ganancia\r\n/.test(csv) && /2026-12-01;Nacho;Local;Equipos;;500000;80000/.test(csv)
   && /Sin anotar;Local;Reparaciones/.test(csv) && /2026-12-03;Sofi;Local;Equipos;;450000;5000\r/.test(csv) && !/999/.test(csv),
   '⬇️ Excel: una fila por venta, con ; para el Excel en castellano (la misma ganancia que suma el informe)', csv);
ok(/if \(!_cvMesesLeidos\[mes\]\)/.test(cv) && /cvMoverMes\(-1\)/.test(cv) && /cvDescargar\(\)/.test(cv), 'ir y volver de mes no vuelve a leer la caja');

console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
process.exit(fails ? 1 : 0);
