// 🖨️ Imprimir vales de protector (vales-imprimir.js). Alan (01/12): "hice
// unos vales pero no da la opción para imprimir". Hoja A4 apaisada con 9
// vales de 9,4 × 6,5 cm (la medida que ya usaban), cada uno con su código
// de barras. Solo salen los que se pueden canjear.
const fs = require('fs'), vm = require('vm'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');

const VENTANAS = [], TOASTS = [];
const ctx = {
  console, Math, Number, String, Object, JSON, Array, Date, RegExp, parseInt, setTimeout: () => 0,
  location: { href: 'https://app.techpoint/vales.html' },
  toast: (m, t) => TOASTS.push([m, t]), alert: () => {},
  window: { open: () => { const w = { html: '', document: { open() {}, write(h) { w.html += h; }, close() {} }, addEventListener() {}, focus() {}, print() {} }; VENTANAS.push(w); return w; } },
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
};
vm.createContext(ctx);
const v = leer('vales.js');
// estadoReal y hoy() de vales.js, tal cual
vm.runInContext(v.slice(v.indexOf('function hoy()'), v.indexOf('// ══════════════════════════════════════════\n//  EL VIDRIO')), ctx, { filename: 'vales.js' });
vm.runInContext(leer('barcode.js'), ctx, { filename: 'barcode.js' });
vm.runInContext(leer('vales-imprimir.js'), ctx, { filename: 'vales-imprimir.js' });

const mañana = (() => { const d = new Date(); d.setDate(d.getDate() + 1); return d.toISOString().slice(0, 10); })();
const VALES = {};
for (let n = 1; n <= 12; n++) { const c = 'VP' + String(n).padStart(4, '0'); VALES[c] = { codigo: c, numero: n, local: n <= 10 ? 'Kiosco <Pepe>' : 'Librería Sol', vence: mañana, estado: 'activo' }; }
VALES.VP0002.estado = 'canjeado';
VALES.VP0003.estado = 'anulado';
VALES.VP0004.vence = '2020-01-01';

console.log('\n1) Qué se imprime');
let r = ctx.vpParaImprimir(VALES, { desde: 1, hasta: 10 });
ok(r.sirven.map(x => x.numero).join() === '1,5,6,7,8,9,10' && r.salteados === 3, 'del 1 al 10: no salen el canjeado, el anulado ni el vencido', r);
r = ctx.vpParaImprimir(VALES, { local: 'Librería Sol' });
ok(r.sirven.map(x => x.numero).join() === '11,12', 'por local: solo los de ese local');

console.log('\n2) La hoja');
const lista = ctx.vpParaImprimir(VALES, {}).sirven;   // 9 vales
const doc = ctx.vpDocumento(lista, 'clasico');
ok((doc.match(/class="hoja"/g) || []).length === 1 && (doc.match(/class="vale"/g) || []).length === 9, '9 vales → 1 hoja');
const diez = lista.concat([{ codigo: 'VP0099', numero: 99, local: 'X', vence: mañana }]);
ok((ctx.vpDocumento(diez, 'clasico').match(/class="hoja"/g) || []).length === 2, '10 vales → 2 hojas');
ok(/@page\{size:A4 landscape/.test(doc) && /grid-template-columns:repeat\(3,94mm\)/.test(doc) && /grid-template-rows:repeat\(3,65mm\)/.test(doc), 'A4 apaisada, 3×3 de 94×65mm (la medida de siempre)');
ok(doc.includes(ctx.code128Svg('VP0001', { modulo: 0.4, alto: 11, quiet: 8 })) && /VP0012/.test(doc), 'cada vale con SU código de barras (el Code 128 que ya se probó con la ZXing de verdad)');
ok(/Cortesía de <b>Kiosco &lt;Pepe&gt;<\/b>/.test(doc), 'el nombre del local (escapado)');
const f = mañana.split('-').reverse().join('/');
ok(doc.includes(`Válido hasta el <b>${f}</b>`), 'la fecha de vencimiento en dd/mm/aaaa');
ok(/<base href="https:\/\/app\.techpoint\/vales\.html">/.test(doc) && /marca\/mascota-azul\.svg/.test(doc), 'el logo carga en la ventana de impresión');
ok(/class="vale vale--nav"/.test(ctx.vpDocumento(lista, "navidad")) && !/class="vale vale--nav"/.test(doc), 'diseño 🎄 Navidad aparte');

console.log('\n3) Imprimir');
ok(ctx.vpImprimir(lista, 'clasico') === true && VENTANAS.length === 1 && /VP0001/.test(VENTANAS[0].html), 'abre la ventana con la hoja');
ok(ctx.vpImprimir([], 'clasico') === false && VENTANAS.length === 1 && /No hay vales/.test(TOASTS[0][0]), 'sin vales para imprimir: avisa y no abre nada');
const imp = leer('vales-imprimir.js');
const cuerpo = imp.slice(imp.indexOf('function vpImprimir('), imp.indexOf('// ── El cuadro'));
ok(!/await|\.then\(/.test(cuerpo), 'la ventana se abre EN el toque (sin esperar a Firestore, si no Chrome la bloquea)');

console.log('\n4) Dónde está');
const h = leer('vales.html'), vj = leer('vales.js');
ok(/onclick="openImprimir\(\)" title="Imprimir vales">🖨️/.test(h), 'botón 🖨️ arriba');
ok(/id="imp-modal"/.test(h) && /id="p-diseno"/.test(h) && /onclick="vpImprimirRango\(\)"/.test(h), 'cuadro con desde / hasta / diseño');
ok(/<script src="barcode\.js"><\/script>[\s\S]*<script src="vales\.js"><\/script>\s*<script src="vales-imprimir\.js"><\/script>/.test(h), 'vales.html carga barcode.js y vales-imprimir.js');
ok(/closeTanda\(\);[\s\S]{0,300}openImprimir\(desde, hasta\)/.test(vj), 'al cargar una tanda se abre "Imprimir" con esos números');
ok(/onclick="vpImprimirLocal\(this\.dataset\.local\)"/.test(vj), '🖨️ en cada local de "Por local"');

console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
process.exit(fails ? 1 : 0);
