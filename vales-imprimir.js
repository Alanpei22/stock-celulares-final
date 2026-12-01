// ══════════════════════════════════════════════════════════════
//  🖨️ Imprimir vales de protector — hoja A4 con 9 vales para cortar
// ══════════════════════════════════════════════════════════════
// Alan (01/12): "hice unos vales pero no da la opción para imprimir". La
// sección vino de la app vieja, donde los vales se diseñaban e imprimían
// aparte (en Claude, no en la app): cargabas la tanda y tenías que armar la
// hoja a mano con los mismos números. Ahora sale de acá, con el código de
// barras de cada uno, así lo que se imprime es exactamente lo que está
// cargado.
//
// El diseño es EL SUYO (Alan, 01/12, con el PDF "vales-navidad-VP0001-
// VP0045": "esos vales tienen que ser"): fondo violeta con rayos, la
// mascota en el círculo (marca/vale-mascota.png, sacada de ese PDF),
// "¡TE LO REGALO!", "¡GRATIS!", "+ COLOCACIÓN INCLUIDA", la franja crema con
// TE LO REGALA / VÁLIDO HASTA y el código, y el pie con dirección, WhatsApp
// e Instagram. Antes había un diseño propio de la app (azul) que no era el
// que él reparte. Lo único que cambia de un vale a otro: el código y, si
// están cargados, el local y la fecha (si no, queda la línea para escribir).
//
// Medida: 9,4 × 6,5 cm, 9 por A4 (3×3 en A4 apaisada), la de siempre.
// El código de barras es el Code 128 de barcode.js (SVG, nítido en
// cualquier impresora), el mismo que leen la cámara y el lector de mano.
// ══════════════════════════════════════════════════════════════
'use strict';

const VP_X_HOJA = 9;

// Los vales que se imprimen: solo los que se pueden canjear (activos y no
// vencidos). Uno canjeado o anulado impreso de nuevo es un vale que el
// cliente trae y le decimos que no sirve.
function vpParaImprimir(vales, filtro) {
  const f = filtro || {};
  const todos = Object.values(vales || {}).filter(v => {
    if (f.local != null && (v.local || 'Sin local') !== f.local) return false;
    if (f.desde && (Number(v.numero) || 0) < f.desde) return false;
    if (f.hasta && (Number(v.numero) || 0) > f.hasta) return false;
    return true;
  });
  const sirven = todos.filter(v => estadoReal(v) === 'activo')
    .sort((a, b) => (Number(a.numero) || 0) - (Number(b.numero) || 0));
  return { sirven, salteados: todos.length - sirven.length };
}

function _vpFecha(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

function _vpEsc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Nombre del local más largo → letra más chica, para que entre en la línea
function _vpTamLocal(txt) {
  const n = String(txt || '').length;
  return n <= 16 ? 3.2 : n <= 22 ? 2.6 : 2.2;   // más largo: se corta con "…"
}

// Copito / asterisco blanco del diseño
const _VP_COPO = '<svg viewBox="0 0 10 10"><g stroke="#fff" stroke-width="1.3" stroke-linecap="round">'
  + '<line x1="5" y1="1" x2="5" y2="9"/><line x1="1.5" y1="3" x2="8.5" y2="7"/><line x1="1.5" y1="7" x2="8.5" y2="3"/></g></svg>';

// Los tres regalitos del pie (rojo, amarillo, lila)
function _vpRegalo(c, cinta, x, w, h) {
  const y = 12 - h;
  return `<g transform="translate(${x} ${y})">
    <rect x="0" y="${h * 0.3}" width="${w}" height="${h * 0.7}" rx="0.4" fill="${c}"/>
    <rect x="-0.4" y="${h * 0.18}" width="${w + 0.8}" height="${h * 0.22}" rx="0.3" fill="${c}" stroke="#2e1a55" stroke-width="0.25"/>
    <rect x="${w / 2 - 0.6}" y="${h * 0.18}" width="1.2" height="${h * 0.82}" fill="${cinta}"/>
    <path d="M${w / 2} ${h * 0.18} C${w / 2 - 2} ${h * 0.18 - 1.6} ${w / 2 - 2.4} ${h * 0.18 + 0.2} ${w / 2} ${h * 0.18}
             C${w / 2 + 2} ${h * 0.18 - 1.6} ${w / 2 + 2.4} ${h * 0.18 + 0.2} ${w / 2} ${h * 0.18}" fill="none" stroke="${cinta}" stroke-width="0.6"/>
  </g>`;
}
const _VP_REGALOS = `<svg class="v-regalos" viewBox="0 0 22 12">${
  _vpRegalo('#e5412f', '#fec644', 0.6, 6.4, 6.6)}${_vpRegalo('#fec644', '#e5412f', 8.2, 5.4, 8.8)}${_vpRegalo('#c9b8f0', '#fff', 15, 6.4, 5.6)}</svg>`;

function vpVale(v) {
  const barras = code128Svg(v.codigo, { modulo: 0.33, alto: 7.2, quiet: 6, leyenda: false });
  const local = String(v.local || '').trim();
  const fecha = _vpFecha(v.vence);
  return `<div class="vale">
  <div class="v-arriba">
    <img class="v-mascota" src="marca/vale-mascota.png" alt="TechPoint">
    <div class="v-burbuja">¡TE LO REGALO!</div>
    <i class="v-copo v-copo--1">${_VP_COPO}</i><i class="v-copo v-copo--2">${_VP_COPO}</i>
    <div class="v-gratis">¡GRATIS!</div>
    <div class="v-protector">PROTECTOR DE PANTALLA</div>
    <div class="v-pill">+ COLOCACIÓN INCLUIDA</div>
  </div>
  <div class="v-picado"></div>
  <div class="v-crema">
    <div class="v-campos">
      <div class="v-campo"><b>TE LO REGALA</b><span class="v-linea" style="font-size:${_vpTamLocal(local)}mm">${_vpEsc(local)}</span></div>
      <div class="v-campo"><b>VÁLIDO HASTA</b><span class="v-linea">${fecha}</span></div>
    </div>
    <div class="v-barras">${barras}<div class="v-cod">${_vpEsc(v.codigo)}</div></div>
  </div>
  <div class="v-pie">
    <div><div class="v-dir">URQUIZA 4741, LOCAL 22, CASEROS</div><div>WHATSAPP 11 7239-2511</div></div>
    <div class="v-der">${_VP_REGALOS}<div>@TECHPOINT.ARG</div></div>
  </div>
</div>`;
}

// El CSS viaja dentro del documento que se imprime (como los carteles).
// Medidas en mm, tomadas del PDF de Alan.
function _vpCss() {
  return `
@page{size:A4 landscape;margin:0}
*{box-sizing:border-box}
html,body{margin:0;padding:0;background:#fff}
body{font-family:'Fredoka','Arial Rounded MT Bold','Segoe UI',system-ui,sans-serif;color:#2e1a55;
  print-color-adjust:exact;-webkit-print-color-adjust:exact}
/* 3×3 vales de 94×65mm con 1mm blanco entre medio para cortar, centrados en
   la A4 apaisada. La altura va un pelo corta: a la medida exacta Chrome a
   veces manda una hoja en blanco atrás. */
.hoja{width:297mm;height:209.5mm;display:grid;grid-template-columns:repeat(3,94mm);
  grid-template-rows:repeat(3,65mm);gap:1mm;justify-content:center;align-content:center;
  break-after:page;page-break-after:always}
.hoja:last-child{break-after:auto;page-break-after:auto}
.vale{position:relative;width:94mm;height:65mm;overflow:hidden;display:flex;flex-direction:column;background:#533386}
/* ── Arriba: violeta con rayos que salen de la mascota ── */
.v-arriba{position:relative;height:39.6mm;flex:none;
  background:repeating-conic-gradient(from 0deg at 19.5mm 20mm,#62409e 0deg 9deg,#533386 9deg 18deg)}
.v-mascota{position:absolute;left:1.2mm;top:1.4mm;width:36.6mm;height:36.6mm}
.v-burbuja{position:absolute;left:40.6mm;top:2.6mm;width:35mm;height:7.8mm;background:#fff;border-radius:3.6mm;
  display:flex;align-items:center;justify-content:center;font-weight:700;font-size:3.85mm;color:#4a2a85;letter-spacing:.05mm}
.v-burbuja::after{content:'';position:absolute;left:-1.6mm;bottom:1mm;border-style:solid;border-width:1.4mm 2.2mm 1.4mm 0;
  border-color:transparent #fff transparent transparent}
.v-copo{position:absolute;display:block}
.v-copo svg{display:block;width:100%;height:100%}
.v-copo--1{left:86.6mm;top:4.6mm;width:4.2mm;height:4.2mm}
.v-copo--2{left:35.6mm;top:32.4mm;width:2.6mm;height:2.6mm}
.v-gratis{position:absolute;left:40.2mm;top:11.4mm;font-weight:700;font-size:12mm;line-height:1;color:#fec644;
  letter-spacing:.1mm;text-shadow:0 .7mm 0 #2e1a55,.35mm .35mm 0 #2e1a55,-.2mm .5mm 0 #2e1a55}
.v-protector{position:absolute;left:40.6mm;top:24.9mm;font-weight:600;font-size:3.9mm;line-height:1;color:#fff;letter-spacing:.08mm;white-space:nowrap}
.v-pill{position:absolute;left:41.2mm;top:31mm;width:50.6mm;height:7.2mm;background:#e5412f;border-radius:3.6mm;
  transform:rotate(-3.5deg);display:flex;align-items:center;justify-content:center;
  font-weight:700;font-size:3.55mm;color:#fff;letter-spacing:.06mm;white-space:nowrap;box-shadow:0 .5mm 0 #2e1a55}
/* ── El borde picado blanco y la línea amarilla ── */
.v-picado{height:2.6mm;flex:none;
  background:linear-gradient(#fec644,#fec644) bottom/100% 1.1mm no-repeat,
             repeating-linear-gradient(90deg,#fff 0 1.3mm,transparent 1.3mm 2.6mm) top/100% 1.2mm no-repeat,
             #533386}
/* ── La franja crema: a quién se lo regalan, hasta cuándo, y el código ── */
.v-crema{height:12.6mm;flex:none;background:#fff8e6;display:flex;align-items:center;justify-content:space-between;padding:0 1.6mm 0 3.6mm}
.v-campos{display:flex;flex-direction:column;gap:1.7mm;min-width:0;flex:1}
.v-campo{display:flex;align-items:flex-end;gap:1.6mm;min-width:0}
.v-campo b{font-family:'Inter','Segoe UI',system-ui,sans-serif;font-weight:700;font-size:2.95mm;line-height:1;white-space:nowrap;color:#2e1a55}
.v-linea{flex:1;min-width:0;max-width:29mm;border-bottom:.35mm dotted #6b4fa8;font-weight:600;font-size:3mm;line-height:1.05;
  color:#2e1a55;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:0 .4mm .2mm}
.v-barras{background:#fff;width:35.2mm;height:11.2mm;display:flex;flex-direction:column;align-items:center;justify-content:center;flex:none;margin-left:1.6mm}
.v-barras svg{display:block}
.v-cod{font-family:'Inter','Segoe UI',system-ui,sans-serif;font-weight:700;font-size:2.55mm;letter-spacing:.45mm;color:#2e1a55;line-height:1;margin-top:.5mm}
/* ── El pie: dirección, WhatsApp e Instagram ── */
.v-pie{flex:1;background:#2e1a55;color:#fff;display:flex;align-items:flex-end;overflow:hidden;justify-content:space-between;
  padding:0 2.6mm 1.4mm 3.6mm;font-family:'Inter','Segoe UI',system-ui,sans-serif;font-weight:500;font-size:2.95mm;line-height:1.3;letter-spacing:.05mm}
.v-dir{color:#fec644;font-weight:700}
.v-der{display:flex;flex-direction:column;align-items:flex-end}
.v-regalos{width:12mm;height:6.5mm;margin-bottom:.2mm}
@media screen{body{background:#e2e8f0}.hoja{background:#fff;margin:10px auto;box-shadow:0 2px 10px #0003}}`;
}

// Las mismas letras del PDF (Fredoka e Inter)
const VP_FUENTES = 'https://fonts.googleapis.com/css2?family=Fredoka:wght@600;700&family=Inter:wght@500;700&display=swap';

function vpDocumento(lista) {
  const hojas = [];
  for (let i = 0; i < lista.length; i += VP_X_HOJA) hojas.push(lista.slice(i, i + VP_X_HOJA));
  // <base>: la ventana de impresión está en blanco; sin esto la mascota no carga
  const base = (typeof location !== 'undefined' && location.href) ? `<base href="${_vpEsc(location.href)}">` : '';
  return `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8">${base}
<title>Vales ${_vpEsc(lista[0] ? lista[0].codigo : '')}${lista.length > 1 ? ' a ' + _vpEsc(lista[lista.length - 1].codigo) : ''}</title>
<link rel="stylesheet" href="${VP_FUENTES}">
<style>${_vpCss()}</style></head><body>
${hojas.map(h => `<div class="hoja">${h.map(v => vpVale(v)).join('')}</div>`).join('\n')}
</body></html>`;
}

// La ventana se abre EN el toque (si no, Chrome la bloquea): todo lo que
// necesita ya está en VALES, no se espera a Firestore. Lo que sí se espera,
// ya con la ventana abierta, es a las letras y la mascota: si no, la
// primera hoja sale con otra letra o sin el dibujo.
function vpImprimir(lista) {
  if (!lista.length) { toast('No hay vales para imprimir (los canjeados, anulados o vencidos no se imprimen)', 'error'); return false; }
  const w = window.open('', '_blank', 'width=1000,height=750,scrollbars=yes');
  if (!w) { alert('Habilitá las ventanas emergentes para imprimir.'); return false; }
  w.document.open(); w.document.write(vpDocumento(lista)); w.document.close();
  w.addEventListener('load', () => {
    const letras = (w.document.fonts && w.document.fonts.ready) ? w.document.fonts.ready : Promise.resolve();
    const tope = new Promise(r => setTimeout(r, 2500));   // sin internet, que no quede esperando
    Promise.race([letras, tope]).then(() => { w.focus(); setTimeout(() => w.print(), 300); });
  });
  return true;
}

// ── El cuadro "Imprimir vales" ─────────────────────────────────
function openImprimir(desde, hasta) {
  const nums = Object.values(VALES).map(v => Number(v.numero) || 0).filter(Boolean);
  document.getElementById('p-desde').value = desde || (nums.length ? Math.min(...nums) : '');
  document.getElementById('p-hasta').value = hasta || (nums.length ? Math.max(...nums) : '');
  vpContar();
  document.getElementById('imp-overlay').classList.remove('hidden');
  document.getElementById('imp-modal').classList.remove('hidden');
}

function closeImprimir() {
  document.getElementById('imp-overlay').classList.add('hidden');
  document.getElementById('imp-modal').classList.add('hidden');
}

function _vpRango() {
  return {
    desde: parseInt(document.getElementById('p-desde').value, 10) || 0,
    hasta: parseInt(document.getElementById('p-hasta').value, 10) || 0,
  };
}

function vpContar() {
  const { sirven, salteados } = vpParaImprimir(VALES, _vpRango());
  const hojas = Math.ceil(sirven.length / VP_X_HOJA);
  document.getElementById('p-cuenta').textContent = sirven.length
    ? `${sirven.length} vale${sirven.length === 1 ? '' : 's'} → ${hojas} hoja${hojas === 1 ? '' : 's'} A4`
      + (salteados ? ` · ${salteados} canjeado${salteados === 1 ? '' : 's'}/vencido${salteados === 1 ? '' : 's'} no se imprime${salteados === 1 ? '' : 'n'}` : '')
    : 'No hay vales para imprimir en ese rango';
}

function vpImprimirRango() {
  const r = _vpRango();
  if (!r.desde || !r.hasta || r.hasta < r.desde) { toast('Revisá los números', 'error'); return; }
  if (vpImprimir(vpParaImprimir(VALES, r).sirven)) closeImprimir();
}

function vpImprimirLocal(local) {
  vpImprimir(vpParaImprimir(VALES, { local }).sirven);
}
