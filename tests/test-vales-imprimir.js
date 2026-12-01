// 🖨️ Imprimir vales de protector (vales-imprimir.js). Alan (01/12): "hice
// unos vales pero no da la opción para imprimir". Hoja A4 apaisada con 9
// vales de 9,4 × 6,5 cm (la medida que ya usaban), con SU diseño (el PDF
// violeta con la mascota) y el código de barras de cada uno. Solo salen los que se pueden canjear.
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
const doc = ctx.vpDocumento(lista);
ok((doc.match(/class="hoja"/g) || []).length === 1 && (doc.match(/class="vale"/g) || []).length === 9, '9 vales → 1 hoja');
const diez = lista.concat([{ codigo: 'VP0099', numero: 99, local: 'X', vence: mañana }]);
ok((ctx.vpDocumento(diez).match(/class="hoja"/g) || []).length === 2, '10 vales → 2 hojas');
ok(/@page\{size:A4 landscape/.test(doc) && /grid-template-columns:repeat\(3,94mm\)/.test(doc) && /grid-template-rows:repeat\(3,65mm\)/.test(doc), 'A4 apaisada, 3×3 de 94×65mm (la medida de siempre)');
ok(doc.includes(ctx.code128Svg('VP0001', { modulo: 0.33, alto: 7.2, quiet: 6, leyenda: false })) && /class="v-cod">VP0001</.test(doc) && /VP0012/.test(doc), 'cada vale con SU código de barras (el Code 128 que ya se probó con la ZXing de verdad)');
ok(/TE LO REGALA<\/b><span class="v-linea"[^>]*>Kiosco &lt;Pepe&gt;<\/span>/.test(doc), '"TE LO REGALA": el nombre del local (escapado)');
const f = mañana.split('-').reverse().join('/');
ok(doc.includes(`VÁLIDO HASTA</b><span class="v-linea">${f}</span>`), '"VÁLIDO HASTA": la fecha en dd/mm/aaaa');
  const sinDatos = ctx.vpVale({ codigo: 'VP0100', numero: 100 });
  ok(/TE LO REGALA<\/b><span class="v-linea"[^>]*><\/span>/.test(sinDatos) && /VÁLIDO HASTA<\/b><span class="v-linea"><\/span>/.test(sinDatos), 'sin local ni fecha: queda la línea para escribir a mano');
ok(/<base href="https:\/\/app\.techpoint\/vales\.html">/.test(doc) && /marca\/vale-mascota\.png/.test(doc) && fs.existsSync(DIR + 'marca/vale-mascota.png'), 'la mascota carga en la ventana de impresión');
// Alan (01/12), con su PDF: "esos vales tienen que ser" → el diseño violeta
  ok(['¡TE LO REGALO!', '¡GRATIS!', 'PROTECTOR DE PANTALLA', '+ COLOCACIÓN INCLUIDA', 'URQUIZA 4741, LOCAL 22, CASEROS', 'WHATSAPP 11 7239-2511', '@TECHPOINT.ARG'].every(t => doc.includes(t)), 'los textos de SU diseño (el del PDF)');
  ok(/#533386/.test(doc) && /#fec644/.test(doc) && /#e5412f/.test(doc) && /#fff8e6/.test(doc) && /#2e1a55/.test(doc), 'con sus colores (violeta, amarillo, rojo, crema)');
  ok(/family=Fredoka/.test(doc) && /family=Inter|&family=Inter/.test(doc), 'y sus letras (Fredoka e Inter)');
  ok(!/mascota-azul|p-diseno|vale--nav|Clásico \(azul\)/.test(leer('vales-imprimir.js') + leer('vales.html').slice(leer('vales.html').indexOf('imp-modal'))), 'ya no está el diseño azul de antes');

console.log('\n3) Imprimir');
ok(ctx.vpImprimir(lista) === true && VENTANAS.length === 1 && /VP0001/.test(VENTANAS[0].html), 'abre la ventana con la hoja');
ok(ctx.vpImprimir([]) === false && VENTANAS.length === 1 && /No hay vales/.test(TOASTS[0][0]), 'sin vales para imprimir: avisa y no abre nada');
const imp = leer('vales-imprimir.js');
const ini = imp.indexOf('function vpImprimir(');
const antesDeAbrir = imp.slice(ini, imp.indexOf('window.open(', ini));
ok(!/await|\.then\(/.test(antesDeAbrir), 'la ventana se abre EN el toque (sin esperar a Firestore, si no Chrome la bloquea)');
ok(/fonts\.ready/.test(imp.slice(ini, imp.indexOf('// ── El cuadro'))), 'y recién con la ventana abierta espera las letras antes de imprimir');

console.log('\n4) Dónde está');
const h = leer('vales.html'), vj = leer('vales.js');
ok(/onclick="openImprimir\(\)" title="Imprimir vales">🖨️/.test(h), 'botón 🖨️ arriba');
ok(/id="imp-modal"/.test(h) && /id="p-desde"/.test(h) && /onclick="vpImprimirRango\(\)"/.test(h), 'cuadro con desde / hasta');
ok(/<script src="barcode\.js"><\/script>[\s\S]*<script src="vales\.js"><\/script>\s*<script src="vales-imprimir\.js"><\/script>/.test(h), 'vales.html carga barcode.js y vales-imprimir.js');
ok(/closeTanda\(\);[\s\S]{0,300}openImprimir\(desde, hasta\)/.test(vj), 'al cargar una tanda se abre "Imprimir" con esos números');
ok(/onclick="vpImprimirLocal\(this\.dataset\.local\)"/.test(vj), '🖨️ en cada local de "Por local"');

console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
process.exit(fails ? 1 : 0);
