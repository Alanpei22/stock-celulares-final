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
// Medida: 9,4 × 6,5 cm, 9 por A4 (3×3 en A4 apaisada), la misma que los
// vales navideños y las etiquetas de fundas que ya usaban.
//
// El código de barras es el Code 128 de barcode.js (SVG, nítido en
// cualquier impresora) con módulo de 0,4mm: un código de 6 caracteres
// queda en ~4cm, que el lector de mano y la cámara leen de lejos.
// ══════════════════════════════════════════════════════════════
'use strict';

const VP_X_HOJA = 9;
const VP_DIR = 'Urquiza 4741, Local 22 · Caseros';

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

function vpVale(v, diseno) {
  const nav = diseno === 'navidad';
  const barras = code128Svg(v.codigo, { modulo: 0.4, alto: 11, quiet: 8 });
  return `<div class="vale${nav ? ' vale--nav' : ''}">
  ${nav ? '<div class="nieve" aria-hidden="true"></div>' : ''}
  <div class="v-top">
    <img class="v-logo" src="marca/mascota-azul.svg" alt="">
    <div class="v-marca"><b>TechPoint</b><span>Reparación de celulares</span></div>
    <div class="v-tag">${nav ? '🎄 VALE' : 'VALE'}</div>
  </div>
  <div class="v-titulo">Protector de pantalla<br><b>GRATIS</b></div>
  <div class="v-sub">Traé este vale y te colocamos un vidrio templado sin cargo. Vale por un solo uso.</div>
  <div class="v-pie">
    <div class="v-datos">
      ${v.local ? `<div>Cortesía de <b>${_vpEsc(v.local)}</b></div>` : ''}
      ${v.vence ? `<div>Válido hasta el <b>${_vpFecha(v.vence)}</b></div>` : ''}
      <div class="v-dir">📍 ${VP_DIR}</div>
    </div>
    <div class="v-barras">${barras}</div>
  </div>
</div>`;
}

// El CSS viaja dentro del documento que se imprime (como los carteles).
function _vpCss() {
  return `
@page{size:A4 landscape;margin:0}
*{box-sizing:border-box}
html,body{margin:0;padding:0;background:#fff}
body{font-family:'Segoe UI',system-ui,Arial,sans-serif;color:#0f172a;
  print-color-adjust:exact;-webkit-print-color-adjust:exact}
/* 3×3 vales de 94×65mm = 282×195mm, centrados en la A4 apaisada. La altura
   va un pelo corta: a la medida exacta Chrome a veces manda una hoja en
   blanco atrás. */
.hoja{width:297mm;height:209.5mm;display:grid;grid-template-columns:repeat(3,94mm);
  grid-template-rows:repeat(3,65mm);justify-content:center;align-content:center;
  break-after:page;page-break-after:always}
.hoja:last-child{break-after:auto;page-break-after:auto}
/* El borde punteado gris es la línea de corte */
.vale{position:relative;width:94mm;height:65mm;outline:0.2mm dashed #94a3b8;outline-offset:-0.1mm;
  padding:4mm 4.5mm 3.5mm;display:flex;flex-direction:column;overflow:hidden;background:#fff}
.v-top{display:flex;align-items:center;gap:2mm}
.v-logo{width:10mm;height:10mm;object-fit:contain}
.v-marca{display:flex;flex-direction:column;line-height:1.05}
.v-marca b{font-size:4.2mm;color:#1d4ed8;letter-spacing:-.1mm}
.v-marca span{font-size:2.3mm;color:#475569}
.v-tag{margin-left:auto;background:#1d4ed8;color:#fff;font-weight:800;font-size:2.8mm;
  letter-spacing:.5mm;padding:1mm 2.4mm;border-radius:1.2mm}
.v-titulo{margin-top:2.6mm;font-size:4.4mm;line-height:1.1;font-weight:600}
.v-titulo b{font-size:8.5mm;font-weight:900;color:#1d4ed8;letter-spacing:.3mm}
.v-sub{font-size:2.6mm;color:#334155;margin-top:1mm}
.v-pie{margin-top:auto;display:flex;align-items:flex-end;justify-content:space-between;gap:2mm}
.v-datos{font-size:2.35mm;line-height:1.35;color:#1e293b;min-width:0}
.v-datos b{color:#0f172a}
.v-dir{color:#475569;white-space:nowrap}
.v-barras svg{display:block}
/* Navidad: rojo y un borde de copitos de nieve */
.vale--nav{padding:6mm 6.5mm 5mm}
.vale--nav .v-tag{background:#b91c1c}
.vale--nav .v-titulo b{color:#b91c1c}
.nieve{position:absolute;inset:1.2mm;border:0.6mm dotted #93c5fd;border-radius:2.5mm;pointer-events:none}
.nieve::before,.nieve::after{content:'❄  ❅  ❆  ❄  ❅  ❆  ❄  ❅  ❆  ❄';position:absolute;left:0;right:0;
  text-align:center;font-size:2.6mm;color:#60a5fa;letter-spacing:1mm;line-height:1;white-space:nowrap;overflow:hidden}
.nieve::before{top:-1.5mm}
.nieve::after{bottom:-1.5mm}
@media screen{body{background:#e2e8f0}.hoja{background:#fff;margin:10px auto;box-shadow:0 2px 10px #0003}}`;
}

function vpDocumento(lista, diseno) {
  const hojas = [];
  for (let i = 0; i < lista.length; i += VP_X_HOJA) hojas.push(lista.slice(i, i + VP_X_HOJA));
  // <base>: la ventana de impresión está en blanco; sin esto el logo no carga
  const base = (typeof location !== 'undefined' && location.href) ? `<base href="${_vpEsc(location.href)}">` : '';
  return `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8">${base}
<title>Vales ${_vpEsc(lista[0] ? lista[0].codigo : '')}${lista.length > 1 ? ' a ' + _vpEsc(lista[lista.length - 1].codigo) : ''}</title>
<style>${_vpCss()}</style></head><body>
${hojas.map(h => `<div class="hoja">${h.map(v => vpVale(v, diseno)).join('')}</div>`).join('\n')}
</body></html>`;
}

// La ventana se abre EN el toque (si no, Chrome la bloquea): todo lo que
// necesita ya está en VALES, no se espera a Firestore.
function vpImprimir(lista, diseno) {
  if (!lista.length) { toast('No hay vales para imprimir (los canjeados, anulados o vencidos no se imprimen)', 'error'); return false; }
  const w = window.open('', '_blank', 'width=1000,height=750,scrollbars=yes');
  if (!w) { alert('Habilitá las ventanas emergentes para imprimir.'); return false; }
  w.document.open(); w.document.write(vpDocumento(lista, diseno)); w.document.close();
  w.addEventListener('load', () => { w.focus(); setTimeout(() => w.print(), 400); });
  return true;
}

// ── El cuadro "Imprimir vales" ─────────────────────────────────
function _vpDiseno() {
  const sel = document.getElementById('p-diseno');
  return sel ? sel.value : 'clasico';
}

function openImprimir(desde, hasta) {
  const nums = Object.values(VALES).map(v => Number(v.numero) || 0).filter(Boolean);
  document.getElementById('p-desde').value = desde || (nums.length ? Math.min(...nums) : '');
  document.getElementById('p-hasta').value = hasta || (nums.length ? Math.max(...nums) : '');
  try { const d = localStorage.getItem('tp_vales_diseno'); if (d) document.getElementById('p-diseno').value = d; } catch (e) {}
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
  const d = _vpDiseno();
  try { localStorage.setItem('tp_vales_diseno', d); } catch (e) {}
  if (vpImprimir(vpParaImprimir(VALES, r).sirven, d)) closeImprimir();
}

function vpImprimirLocal(local) {
  let d = 'clasico';
  try { d = localStorage.getItem('tp_vales_diseno') || 'clasico'; } catch (e) {}
  vpImprimir(vpParaImprimir(VALES, { local }).sirven, d);
}
