// ☎️ Teléfono, WhatsApp, dirección e Instagram del local: que sean los mismos
// en TODA la app. Alan (03/12): "el número es 11 7239-2511". Están escritos en
// ~10 lugares (página de equipos y accesorios, carrito, vales, tickets, lista
// de precios, estados de WhatsApp...) y el cartel del local tenía otro. Esta
// prueba frena la publicación si en algún lado aparece un número, WhatsApp,
// dirección o Instagram distinto del oficial.
const fs = require('fs'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };

const OFICIAL = { tel: '11 7239-2511', wa: '5491172392511', calle: 'Urquiza 4741', local: 'Local 22', ig: '@techpoint.arg' };
// Números que aparecen a propósito y NO son el del local
const PERMITIDOS = new Set([
  '5491140689253',                                   // caja.js: a dónde va el reporte del cierre (celu del dueño)
  '11 1234-5678', '11 1234 5678', '1112345678', '5491112345678', '11 2345-6789', '11 5566-7788', '1155667788', // ejemplos en las casillas
]);

function archivos(d, out = []) {
  for (const n of fs.readdirSync(d)) {
    if (/^(node_modules|vendor|tests|\.git|tools)$/.test(n)) continue;
    const p = path.join(d, n), st = fs.statSync(p);
    if (st.isDirectory()) archivos(p, out); else if (/\.(js|html)$/.test(n)) out.push(p);
  }
  return out;
}
const TODOS = archivos(DIR).map(p => ({ f: path.relative(DIR, p), s: fs.readFileSync(p, 'utf8') }));
const buscar = re => { const r = []; TODOS.forEach(({ f, s }) => (s.match(re) || []).forEach(m => r.push([f, m]))); return r; };
const norm = t => t.replace(/[\s-]/g, '');

console.log('\n1) Teléfono');
const tels = buscar(/\b11[ -]?\d{4}[ -]?\d{4}\b/g).filter(([, m]) => !PERMITIDOS.has(m));
ok(tels.length >= 5 && tels.every(([, m]) => norm(m) === norm(OFICIAL.tel)), `todos dicen ${OFICIAL.tel} (${tels.length} lugares)`, tels.filter(([, m]) => norm(m) !== norm(OFICIAL.tel)));

console.log('\n2) WhatsApp (links wa.me)');
const was = buscar(/\b549\d{10}\b/g).filter(([, m]) => !PERMITIDOS.has(m));
ok(was.length >= 3 && was.every(([, m]) => m === OFICIAL.wa), `todos van a ${OFICIAL.wa} (${was.length} lugares)`, was.filter(([, m]) => m !== OFICIAL.wa));

console.log('\n3) Dirección');
const calles = buscar(/Urquiza\s+\d+/g);
ok(calles.length >= 5 && calles.every(([, m]) => m.replace(/\s+/g, ' ') === OFICIAL.calle), `todas dicen ${OFICIAL.calle} (${calles.length} lugares)`, calles.filter(([, m]) => m !== OFICIAL.calle));
const locales = buscar(/Urquiza 4741[^<\n'"`]{0,12}Local\s+\d+/g);
ok(locales.every(([, m]) => /Local 22$/.test(m)), `y el ${OFICIAL.local}`, locales.filter(([, m]) => !/Local 22$/.test(m)));

console.log('\n4) Instagram');
const igs = buscar(/@techpoint\.[a-z]+/gi).filter(([, m]) => !/\.local$/i.test(m));
ok(igs.length >= 2 && igs.every(([, m]) => m.toLowerCase() === OFICIAL.ig), `todos dicen ${OFICIAL.ig}`, igs.filter(([, m]) => m.toLowerCase() !== OFICIAL.ig));

console.log('\n5) El servidor (carrito / Mercado Pago)');
ok(/export const LOCAL = 'Urquiza 4741, Local 22, Caseros'/.test(fs.readFileSync(DIR + 'api/_tienda.js', 'utf8')), 'api/_tienda.js con la misma dirección');

console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
process.exit(fails ? 1 : 0);
