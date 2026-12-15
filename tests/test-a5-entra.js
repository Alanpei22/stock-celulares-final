// La boleta A5 entra entera en la hoja, en cualquier versión de Chrome.
// Alan (15/12): "las hojas A5 de reparaciones, cuando pongo que me imprima la
// original, a veces solo imprime la mitad" (salía cortada abajo). El ajuste
// medía con el zoom puesto, y cómo mide Chrome un elemento con zoom cambió
// entre versiones; en el original (el que lleva el QR) la cuenta daba que
// entraba cuando no. Ahora se mide sin zoom y se pone el zoom al final.
const fs = require('fs'), vm = require('vm'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const pr = fs.readFileSync(DIR + 'print.js', 'utf8');
const MM = 96 / 25.4;

// Una hoja de mentira: mide `natural` mm a tamaño real, y el QR suma lo que crece.
// `modo`: 'real' (offsetHeight sin zoom, el Chrome de ahora) o 'conZoom'
// (offsetHeight ya achicado: el de algunas versiones).
function hoja(naturalMm, modo, conQr) {
  const qr = { style: { width: '', height: '' } };
  const qrMm = () => (parseFloat(qr.style.width) || 19);
  const el = {
    style: { zoom: '' }, attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; },
    querySelector: s => (conQr && s === '.fir-qr svg' ? qr : null),
    get offsetHeight() {
      const nat = (naturalMm + (conQr ? qrMm() - 19 : 0)) * MM;
      const z = parseFloat(this.style.zoom) || 1;
      return modo === 'conZoom' ? nat * z : nat;
    },
  };
  return { el, finalMm: () => (naturalMm + (conQr ? qrMm() - 19 : 0)) * (parseFloat(el.style.zoom) || 1), qr };
}
function correr(codigo, hojas) {
  const ctx = { document: { querySelectorAll: () => hojas.map(h => h.el) }, Math, parseFloat };
  vm.createContext(ctx);
  vm.runInContext(codigo.replace(/^<script>/, '').replace(/<\\?\/script>$/, ''), ctx);
}

const ctx = { console };
vm.createContext(ctx);
vm.runInContext(pr.slice(pr.indexOf('function _autofitJs('), pr.indexOf('\n}\n', pr.indexOf('function _autofitJs(')) + 3), ctx);
const script = ctx._autofitJs(192);

console.log('\n1) Entra entera, mida como mida Chrome');
for (const modo of ['real', 'conZoom']) for (const [n, mm] of [['corta', 195], ['típica', 208], ['larga', 231], ['muy larga', 260]]) {
  const h = hoja(mm, modo, true);
  correr(script, [h]);
  ok(h.finalMm() <= 192.5, `original (con QR) ${n}, Chrome que mide ${modo === 'real' ? 'sin' : 'con'} zoom: ${h.finalMm().toFixed(1)} mm de 192`, { zoom: h.el.style.zoom, qr: h.qr.style.width });
}
const sinQr = hoja(231, 'conZoom', false); correr(script, [sinQr]);
ok(sinQr.finalMm() <= 192.5, 'la copia (sin QR) también');
const chica = hoja(150, 'real', true); correr(script, [chica]);
ok(chica.el.style.zoom === '' && chica.qr.style.width === '', 'si ya entra, no se toca nada');

console.log('\n2) El de antes fallaba (para que no vuelva)');
// El código viejo, tal cual estaba: achicaba de a poco midiendo CON el zoom puesto
const viejo = `(function(){
  var MM = 96/25.4, MAX = 192*MM;
  var tk = document.querySelectorAll('.tk, .pg');
  for (var i = 0; i < tk.length; i++) {
    var el = tk[i], s = 1;
    for (var n = 0; n < 25 && el.offsetHeight * s > MAX && s > 0.6; n++) { s -= 0.02; el.style.zoom = s; }
    if (s < 1) { var qr = el.querySelector('.fir-qr svg'); if (qr) { var previo = qr.style.width;
      qr.style.width = qr.style.height = (19/s) + 'mm'; if (el.offsetHeight * s > MAX) { qr.style.width = qr.style.height = previo || '19mm'; } } }
  }
})();`;
const hv = hoja(231, 'conZoom', true); correr(viejo, [hv]);
ok(hv.finalMm() > 192.5, `con el Chrome que mide con zoom, el ajuste viejo dejaba la hoja en ${hv.finalMm().toFixed(1)} mm: se cortaba`);
ok(!/el\.offsetHeight \* s > MAX && s > 0\.6/.test(pr) && /el\.style\.zoom = '';\s*var alto = el\.offsetHeight;/.test(pr), 'el ajuste nuevo mide sin zoom');

console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
process.exit(fails ? 1 : 0);
