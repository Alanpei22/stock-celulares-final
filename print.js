// ══════════════════════════════════════════
//  print.js — TechPoint (SCF)
//  Impresión de órdenes de reparación y comprobantes de retiro
//  Formatos: ticket 80mm (térmico) y hoja A4
//  Cada impresión incluye ORIGINAL + COPIA
// ══════════════════════════════════════════
'use strict';

// ── Helpers internos ─────────────────────────────────────────
function _pr(v)    { return (v !== undefined && v !== null && v !== '') ? v : '—'; }
function _prMoney(v) {
  const n = Number(v) || 0;
  return '$' + n.toLocaleString('es-AR');
}
function _prDate(str) {
  if (!str) return '—';
  // Los ingresos nuevos guardan fecha Y hora (ISO en UTC): partirlo por '-'
  // imprimía "01T14:07:11.395Z/10/2026". Se pasa a la fecha de Argentina,
  // que no es la de UTC después de las 21hs.
  if (String(str).includes('T')) {
    const f = new Date(str);
    if (!isNaN(f)) return f.toLocaleDateString('es-AR',
      { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric' });
  }
  try { const [y, m, d] = str.split('-'); return `${d}/${m}/${y}`; }
  catch { return str; }
}
function _prSaldo(rep) {
  return Math.max(0, (Number(rep.monto) || 0) - (Number(rep.sena) || 0));
}
// Acepta accesorios como array (SCF) o string (DAKI)
function _prAccs(v) {
  if (!v) return '';
  if (Array.isArray(v)) {
    const map = { cargador:'🔌 Cargador', funda:'🛡️ Funda', caja:'📦 Caja', auriculares:'🎧 Auriculares' };
    return v.map(a => map[a] || a).join(', ');
  }
  return String(v);
}
function _today() {
  return new Date().toLocaleDateString('es-AR', { timeZone:'America/Argentina/Buenos_Aires', day:'2-digit', month:'2-digit', year:'numeric' });
}
// Calcula fecha fin de garantía desde hoy
// (ya no lo usa la boleta de reparación: contaba desde HOY y la garantía corre
// desde la entrega; ver _entregaFechas)
function _garantiaFin(dias) {
  const n = Number(dias) || 0;
  if (!n) return null;
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString('es-AR', { timeZone:'America/Argentina/Buenos_Aires', day:'2-digit', month:'2-digit', year:'numeric' });
}

// ── Abrir ventana de impresión (un solo trabajo) ─────────────
// Cartel abajo con "🖨 Imprimir": el toque abre la ventana que el navegador frenó.
function _prBotonImprimir(html, title) {
  if (typeof document === 'undefined' || !document.body) {
    alert('Habilitá los popups para imprimir.\nAjustes del navegador → Permitir popups de este sitio.');
    return;
  }
  document.getElementById('pr-imp-barra')?.remove();
  const b = document.createElement('div');
  b.id = 'pr-imp-barra';
  b.style.cssText = 'position:fixed;left:12px;right:12px;bottom:calc(16px + env(safe-area-inset-bottom));z-index:960;' +
    'display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:10px 12px;border-radius:14px;' +
    'background:var(--card,#fff);border:1px solid var(--border,#ddd);box-shadow:0 8px 24px rgba(0,0,0,.18);max-width:520px;margin:0 auto';
  b.innerHTML = `<b style="flex:1 1 100%;font-size:15px">🧾 ${String(title || 'Listo para imprimir').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';')}</b>
    <button type="button" class="btn-primary" style="flex:1" data-pr="si">🖨️ Imprimir</button>
    <button type="button" class="btn-secondary" data-pr="no">Cerrar</button>`;
  b.querySelector('[data-pr="si"]').onclick = () => { b.remove(); _openPrint(html, title); };
  b.querySelector('[data-pr="no"]').onclick = () => b.remove();
  document.body.appendChild(b);
}

function _openPrint(html, title) {
  const w = window.open('', '_blank', 'width=520,height=720,scrollbars=yes');
  if (!w) {
    // Antes era solo un aviso y el comprobante se perdía: pasa cuando se
    // imprime después de esperar algo (guardar la venta), porque Chrome solo
    // deja abrir ventanas en el mismo toque. Un botón para tocar lo resuelve.
    _prBotonImprimir(html, title);
    return;
  }
  _prLlenarVentana(w, html);
}

// Escribe la hoja en una ventana ya abierta, le pone la barra (Imprimir /
// Cerrar) y abre el diálogo, llegue o no el "load" (iPhone).
function _prLlenarVentana(w, html) {
  w.document.open();
  w.document.write(html);
  w.document.close();
  _prBarraVentana(w);
  // En el iPhone (app instalada) el "load" de una ventana escrita a mano a
  // veces ya pasó o no llega nunca: la hoja quedaba en pantalla y no salía el
  // diálogo. Se imprime cuando la ventana ya está lista, llegue o no el load.
  let impreso = false;
  const imprimir = () => { if (impreso) return; impreso = true; try { w.focus(); w.print(); } catch (e) { console.error('imprimir:', e); } };
  if (w.document.readyState === 'complete') setTimeout(imprimir, 400);
  else { w.addEventListener('load', () => setTimeout(imprimir, 350)); setTimeout(imprimir, 2500); }
}

// La barra de arriba de la ventana de impresión: 🖨 Imprimir y ✕ Cerrar. No
// sale en el papel (@media print). Alan (24/12, iPhone): la ventana quedaba
// mostrando la hoja sin ningún botón: ni para imprimir ni para volver a la app.
function _prBarraVentana(w) {
  try {
    const d = w.document;
    if (!d || !d.body || d.getElementById('pr-barra')) return;
    const st = d.createElement('style');
    // Fija y en vw: la hoja es más ancha que el celu y el iPhone la achica
    // para que entre; medida en vw la barra queda del ancho de la pantalla y
    // los dos botones se ven (con px, el "Cerrar" quedaba afuera).
    st.textContent = '#pr-barra{position:fixed;left:0;right:0;top:0;z-index:99;display:flex;gap:2vw;padding:2vw;padding-top:calc(2vw + env(safe-area-inset-top));'
      + 'background:#3a1e4a;font-family:system-ui,sans-serif}#pr-barra button{flex:1;font-size:max(15px,4.2vw);font-weight:700;padding:2.4vw;border-radius:2.4vw;border:0;cursor:pointer}'
      + '#pr-barra .si{background:#f7c641;color:#3a1e4a;flex:2}#pr-barra .no{background:#fff;color:#3a1e4a}'
      + '#pr-barra small{display:block;color:#fff;font-size:max(12px,3vw)}'
      + '@media screen{body{padding-top:max(64px,15vw)!important}}'
      + '@media print{#pr-barra{display:none!important}}';
    d.head.appendChild(st);
    const b = d.createElement('div');
    b.id = 'pr-barra';
    b.innerHTML = '<button type="button" class="si">🖨️ Imprimir</button><button type="button" class="no">✕ Cerrar</button>';
    d.body.insertBefore(b, d.body.firstChild);
    b.querySelector('.si').onclick = () => { try { w.focus(); w.print(); } catch (e) {} };
    b.querySelector('.no').onclick = () => {
      try { w.close(); } catch (e) {}
      // Si el navegador no la deja cerrar (algunos iPhone), al menos vuelve
      setTimeout(() => { try { if (!w.closed) w.history.length > 1 ? w.history.back() : (b.innerHTML = '<small>Cerrá esta pestaña con el botón de arriba (Listo / ✕) para volver a la app.</small>'); } catch (e) {} }, 400);
    };
  } catch (e) { console.warn('barra de impresión:', e); }
}

// ══════════════════════════════════════════════════════════════
//  ETIQUETAS DE EQUIPOS
//  ─────────────────────────────────────────────────────────────
//  Después de cargar un lote, los equipos quedan en el cajón sin nada pegado:
//  para saber el precio hay que buscarlos en la app uno por uno.
//
//  Sale en hoja A4, 3 columnas × 8 filas (24 etiquetas de 63×34 mm, la medida
//  de las hojas autoadhesivas comunes). Si no tenés hojas de etiquetas, se
//  imprime en papel normal y se corta: las líneas de corte están marcadas.
//
//  Son TRES etiquetas distintas:
//   · equipo del stock  — marca, modelo, specs, precio y el IMEI en barras
//   · artículo          — nombre, categoría, precio y su código en barras
//   · reparación        — la que se cuelga del equipo en el taller: número de
//                         orden, cliente, equipo y LA FALLA
//
//  El código va en barras (Code 128, ver barcode.js) y no en QR: el QR lo lee
//  la cámara pero no un lector de mano, que es lo que hay en el mostrador. La
//  cámara lee los dos, así que en barras funcionan ambos.
//
//  Y lo que va impreso es lo mismo que busca la caja al escanear
//  (`_movDesdeCodigo`): el IMEI del equipo, el código del artículo y el número
//  de orden de la reparación. Escanear la etiqueta de un equipo lo mete en la
//  venta; escanear la de una reparación abre su cobro.
// ══════════════════════════════════════════════════════════════
// Escapar acá y no en bluetooth-print.js: este archivo no depende de ese
function _escEtq(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ── Etiqueta del equipo del stock ──
// SIN precio y SIN el IMEI escrito: va pegada en la vidriera o en la caja del
// equipo, a la vista del cliente, y ninguna de las dos cosas tiene por qué
// estar ahí. Lo que queda es qué equipo es y el código para escanearlo.
//
// Las barras llevan el código corto del equipo (TP…) y no el IMEI. No es un
// detalle estético: un IMEI son 154 módulos y en 38mm cada barra queda en
// 0,25mm, el mínimo que lee un lector. El código corto son ~100 y cada barra
// queda en 0,38mm — un 50% más gruesa. Con la cámara de un celular, que es con
// lo que se escanea en el mostrador, esa diferencia es todo.
// Si el equipo todavía no tiene código, cae al IMEI para no imprimir una
// etiqueta muda (ver asegurarCodigosStock en app.js, que los asigna antes).
function _etiquetaHtml(p) {
  const marca = String(p.marca || '').trim();
  const modelo = String(p.modelo || '').trim();
  const specs = [p.almacenamiento, p.ram ? p.ram + ' RAM' : '',
                 p.bateria ? '🔋 ' + p.bateria + '%' : ''].filter(Boolean).join(' · ');
  const cod = String(p.codigo || '').trim() || String(p.imei || '').trim();
  return `<div class="etq">
    <div class="etq-eq">${_escEtq(marca)} ${_escEtq(modelo)}</div>
    ${specs ? `<div class="etq-specs">${_escEtq(specs)}</div>` : ''}
    <div class="etq-fila">
      <span class="etq-estado">${_escEtq(p.estado || '')}</span>
    </div>
    ${_barrasEtq(cod, _etqAncho(), 11, false)}
  </div>`;
}

// Ancho útil para el código de barras.
// En la etiquetadora el contenido mide 40mm de ancho en los dos sentidos (el
// girado se rota entero), menos un pelo de margen: el IMEI necesita hasta el
// último milímetro. En A4, el ancho de la celda de 63mm menos el padding.
function _etqAncho()    { return etqEsA4() ? 55 : 38.4; }

// ══════════════════════════════════════════════════════════════
//  FORMATO DE ETIQUETA
//  ─────────────────────────────────────────────────────────────
//  Etiquetadora térmica (XPrinter), rollo de 40×30. Cada etiqueta es su propia
//  PÁGINA: el rollo avanza una por una y no hay nada que cortar.
//
//   · 30x40 — PARADA. La página es de 30mm de ancho por 40 de alto y el
//     contenido va girado 90°. Es el sentido en el que sale el rollo de esta
//     etiquetadora, así que es el que viene puesto.
//   · 40x30 — APAISADA. La página es de 40 de ancho por 30 de alto, sin girar.
//     Si tu driver ya alimenta el rollo en ese sentido, es este.
//   · 40x30r — APAISADA DADA VUELTA. Igual que la apaisada pero girada 180°:
//     hay drivers que tiran el rollo al revés y la etiqueta sale cabeza abajo.
//     Se arregla acá y no en el driver porque Chrome no deja girar la página.
//   · a4    — la hoja de 24 para cortar o pegar. Salida de emergencia: si se
//     acaba el rollo un sábado, el mostrador no se para.
//
//  Girada o no, el CONTENIDO siempre se diseña sobre un rectángulo de 40×30 y
//  después se rota entero. Eso no es un detalle: el código de barras de un
//  IMEI necesita 38,5mm, así que tiene que ir SIEMPRE a lo largo de los 40mm.
//  En 30mm no entra a un ancho que se pueda leer.
//
//  Se guarda por dispositivo: la PC del local puede tener la etiquetadora y la
//  tablet no.
// ══════════════════════════════════════════════════════════════
// Por defecto, la dada vuelta: es la que anda con la XPrinter del local
// (Alan, 31/10). Antes era la parada, y cualquier equipo que nunca había
// elegido (el celu, una compu nueva) armaba la etiqueta en otro sentido.
const ETQ_FORMATO_DEF = '40x30r';
const ETQ_FORMATOS = ['30x40', '40x30', '40x30r', 'a4'];
const ETQ_FORMATO_NOMBRE = {
  '30x40': 'Etiquetadora · 40×30 parada',
  '40x30': 'Etiquetadora · 40×30 apaisada',
  '40x30r': 'Etiquetadora · 40×30 apaisada dada vuelta',
  'a4':    'Hoja A4 para cortar',
};

// La clave cambió a propósito (antes `etqFormato`). La versión anterior venía
// con la apaisada por defecto y la dejaba guardada, así que el sentido nuevo no
// llegaba a los dispositivos que ya habían impreso: seguían imprimiendo 40mm de
// ancho sobre una etiqueta de 30 y el contenido se iba a la etiqueta siguiente.
const _ETQ_KEY = 'etqFmt';

function etqFormato() {
  // Si las etiquetas de este equipo salen en la compu de la caja (impresión
  // desde otro equipo, qz-print.js), manda el sentido elegido ALLÁ: es el que
  // anda con esa XPrinter. Antes cada equipo usaba el suyo y desde el celu la
  // etiqueta salía en otro sentido que desde la caja.
  if (typeof qzRemotaActiva === 'function' && qzRemotaActiva('etiqueta') && typeof _qzRemota === 'function') {
    const r = _qzRemota();
    if (r && ETQ_FORMATOS.indexOf(r.etqFmt) >= 0) return r.etqFmt;
  }
  try {
    const f = localStorage.getItem(_ETQ_KEY);
    return ETQ_FORMATOS.indexOf(f) >= 0 ? f : ETQ_FORMATO_DEF;
  } catch { return ETQ_FORMATO_DEF; }
}
function setEtqFormato(f) {
  try { localStorage.setItem(_ETQ_KEY, ETQ_FORMATOS.indexOf(f) >= 0 ? f : ETQ_FORMATO_DEF); } catch {}
  // En la compu de la caja: los otros equipos se enteran del sentido nuevo
  if (typeof qzEsServidor === 'function' && qzEsServidor() && typeof _qzServidorPublicar === 'function') _qzServidorPublicar(true).catch(() => {});
}

// ── Elegir el sentido ──
// Vive acá y no en inventario.js porque las dos pantallas imprimen etiquetas y
// print.js es el único archivo que cargan las dos. (Estaba en inventario.js, que
// solo carga la caja: desde Repuestos el botón no hacía nada.)
function elegirFormatoEtiqueta() {
  if (typeof closeSheet === 'function') closeSheet();
  if (typeof qzRemotaActiva === 'function' && qzRemotaActiva('etiqueta')) {
    alert('🏷️ Las etiquetas de este equipo salen en la impresora de la caja, con el sentido elegido allá.\n\nSi salen mal, cambialo desde la compu de la caja.');
    return;
  }
  const elegido = prompt(
    'Sentido de la etiqueta en ESTE dispositivo.\n\n' +
    ETQ_FORMATOS.map((f, n) => `${n + 1}. ${ETQ_FORMATO_NOMBRE[f]}${f === etqFormato() ? '  ← ahora' : ''}`).join('\n') +
    '\n\nSi el texto se pasa a la etiqueta de al lado, es el otro sentido.\n\nNúmero:',
    String(ETQ_FORMATOS.indexOf(etqFormato()) + 1));
  if (elegido === null) return;
  const f = ETQ_FORMATOS[Number(String(elegido).trim()) - 1];
  if (!f) { if (typeof toast === 'function') toast('Elegí un número de 1 a ' + ETQ_FORMATOS.length, 'error'); return; }
  setEtqFormato(f);
  if (typeof toast === 'function') toast('🏷️ ' + ETQ_FORMATO_NOMBRE[f], 'success');
}
function etqEsA4() { return etqFormato() === 'a4'; }

// El código de barras, estirado hasta llenar el ancho que le toca.
//
// El ancho de la barra más fina es lo que decide si el lector lee o no: abajo
// de 0,25mm empieza a fallar. Y la etiquetadora imprime de a PUNTOS de
// 0,125mm (203 dpi): una barra de 0,27mm son 2,13 puntos, y al pasar a blanco
// y negro unas salen de 2 y otras de 3 — el código queda desparejo y no lee.
// Por eso el módulo es siempre una cantidad ENTERA de puntos: 2 (0,25mm),
// 3 o 4, el más grueso que entre.
//
// Lo que entra en 38mm: ~8 caracteres con letras o ~16 números. Si un código
// es más largo (los de fábrica de algunos accesorios), la etiqueta lleva un
// código corto interno (ver _asegurarCodigosCortos), que la caja también lee.
const ETQ_PUNTO = 25.4 / 203;
const _ETQ_MODULO_MIN = 2 * ETQ_PUNTO;   // 0,25mm

// { modulo, quiet } o null si ese código no entra legible en ese ancho
function etqMedidaBarras(valor, anchoMm) {
  const v = String(valor == null ? '' : valor).trim();
  if (!v || typeof code128Bits !== 'function') return null;
  const bits = code128Bits(v).length;
  const ancho = Number(anchoMm) || _etqAncho();
  for (const quiet of [10, 6]) {
    const puntos = Math.min(4, Math.floor(ancho / ((bits + quiet * 2) * ETQ_PUNTO)));
    if (puntos >= 2) return { modulo: puntos * ETQ_PUNTO, quiet };
  }
  return null;
}
function etqCodigoEntra(valor, anchoMm) { return !!etqMedidaBarras(valor, anchoMm); }

function _barrasEtq(valor, anchoMm, altoMm, leyenda) {
  const v = String(valor == null ? '' : valor).trim();
  if (!v || typeof code128Svg !== 'function' || typeof code128Bits !== 'function') return '';
  // Si no entra, se dibuja igual al mínimo legible y se avisa: achicarlo para
  // que entre lo haría ilegible, que es peor que no tenerlo.
  const m = etqMedidaBarras(v, anchoMm) || { modulo: _ETQ_MODULO_MIN, quiet: 6, noEntra: true };
  return `<div class="etq-bc${m.noEntra ? ' etq-bc--largo' : ''}">${code128Svg(v, {
    modulo: m.modulo, quiet: m.quiet, alto: Number(altoMm) || 8, leyenda: leyenda === false ? false : true,
  })}</div>`;
}

// ── Etiqueta de artículo (accesorios, repuestos de mostrador) ──
// Artículos y repuestos: el CÓDIGO y el NOMBRE son lo que se mira en el
// mostrador para saber qué es y encontrarlo en la app. El código va escrito, no
// solo en barras: si el lector no quiere, se teclea. Y por eso las barras van
// sin su leyenda — el número ya está arriba y en 30mm de alto no sobra lugar
// para escribirlo dos veces.
// El precio de los artículos va EN CLAVE: lo entienden los vendedores, no el
// cliente que mira la góndola. Un 0 adelante y los primeros números del
// precio: 2 si es menos de $100.000, 3 si es más (si no, $150.000 y $15.000
// darían lo mismo). $8.500 → 085 · $25.000 → 025 · $150.000 → 0150.
// Sin "$" a propósito: que no parezca un precio.
function _precioClave(n) {
  const v = Math.round(Number(n) || 0);
  if (v <= 0) return '';
  return '0' + String(v).slice(0, v >= 100000 ? 3 : 2);
}

function _etiquetaProdHtml(p) {
  const precio = Number(p.precioVenta ?? p.precio) || 0;
  const clave = _precioClave(precio);
  // Código de fábrica largo: va el corto interno (la caja lee los dos)
  const largo = String(p.codigo || '').trim();
  const cod = (largo && !etqCodigoEntra(largo) && p.codigoCorto) ? String(p.codigoCorto).trim() : largo;
  const sub = [p.marca, p.modelo].filter(Boolean).join(' ') || p.categoria || p.tipo || '';
  return `<div class="etq">
    <div class="etq-eq etq-eq--prod">${_escEtq(p.nombre || 'Producto')}</div>
    ${sub ? `<div class="etq-specs">${_escEtq(sub)}</div>` : ''}
    <div class="etq-cod">${cod ? _escEtq(cod) : 'SIN CÓDIGO'}</div>
    <div class="etq-fila">
      <span class="etq-precio">${clave}</span>
    </div>
    ${_barrasEtq(cod, _etqAncho(), 7.5, false)}
  </div>`;
}

// ── Etiqueta de reparación — la que se cuelga del equipo ──
// Sin código de barras, a propósito: al equipo en el taller se lo busca por el
// número de orden leyéndolo, no escaneándolo. Y sin las barras entra lo que
// de verdad se mira — la falla y el arreglo — que en 30mm de alto no entraba.
// (Si algún día hace falta escanearla: la caja ya sabe abrir el cobro con el
// número de orden suelto, ver `_movDesdeCodigo`.)
//
// Lleva un QR (Alan, 12/11): se escanea con la cámara de cualquier celu y
// abre la ficha de esa reparación en la app, para pasarla a listo/entregado
// o ver los datos del cliente. El link es corto a propósito (?r=N° de orden
// y no el id largo): menos cuadraditos, que en la térmica tienen que medir
// 3 puntos cada uno (0,375mm) para que la cámara los lea. Lo abre
// _handleUrlAction en app.js; pide iniciar sesión como toda la app.
const ETQ_APP_URL = 'https://stock-celulares-final.vercel.app/';
function etqRepUrl(r) {
  const n = parseInt(r && r.nOrden, 10);
  return n > 0 ? ETQ_APP_URL + '?r=' + n : '';
}
function _etqRepQr(r) {
  const url = etqRepUrl(r);
  if (!url || typeof qrSvg !== 'function' || typeof qrMatriz !== 'function') return '';
  try {
    // Cada módulo = 3 puntos de la impresora (203 dpi). De margen blanco, 1
    // módulo: alrededor ya hay blanco (el borde de la etiqueta y la separación
    // con el texto), y cada milímetro que se le saca al QR es texto que entra.
    const lado = (qrMatriz(url).length + 2) * 3 * 25.4 / 203;
    return qrSvg(url, Math.round(lado * 1000) / 1000, 1);
  } catch (e) { console.error('QR etiqueta:', e); return ''; }
}

function _etiquetaRepHtml(r) {
  const eq = [r.marca, r.modelo].filter(Boolean).join(' ').trim() || 'Equipo';
  const cli = [r.nombre, r.tlf].filter(Boolean).join(' · ');
  const falla = String(r.falla || '').trim();
  const arreglo = String(r.arreglo || '').trim();
  const ing = r.fechaIngreso ? new Date(r.fechaIngreso).toLocaleDateString('es-AR',
        { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit' }) : '';
  const nro = String(r.nOrden || '').trim();
  // La clave y el patrón SÍ van acá, a diferencia de la boleta A5: la boleta
  // se la lleva el cliente, la etiqueta queda pegada al equipo en el taller y
  // es lo que mira el técnico para desbloquearlo.
  const clave = String(r.codigo || '').trim();
  const patron = _patronEtqSvg(r.patron);
  const qr = _etqRepQr(r);
  // A la derecha, de arriba a abajo: el QR y el patrón. A la izquierda, todo
  // el texto. (Antes el patrón iba al lado del texto, debajo del N°.)
  return `<div class="etqr${clave || patron ? ' etqr--clave' : ''}${qr ? ' etqr--qr' : ''}">
   <div class="etqr-fila">
   <div class="etqr-izq">
    <div class="etqr-top">
      <div class="etqr-nro">N° ${_escEtq(nro)}</div>
      ${ing ? `<div class="etqr-fecha">${_escEtq(ing)}</div>` : ''}
    </div>
    <div class="etqr-cuerpo">
      <div class="etqr-txt">
        <div class="etqr-eq">${_escEtq(eq)}${r.color ? ' · ' + _escEtq(r.color) : ''}</div>
        ${cli ? `<div class="etqr-cli">${_escEtq(cli)}</div>` : ''}
        ${falla ? `<div class="etqr-falla"><b>Falla:</b> ${_escEtq(falla)}</div>` : ''}
        ${arreglo ? `<div class="etqr-arr">${_escEtq(arreglo)}</div>` : ''}
        ${clave ? `<div class="etqr-clave">Clave: ${_escEtq(clave)}</div>` : ''}
        <div class="etqr-pie">${[qr && ing ? _escEtq(ing) : '', r.imei ? 'IMEI …' + _escEtq(String(r.imei).slice(-6)) : ''].filter(Boolean).join(' · ')}</div>
      </div>
    </div>
   </div>
   ${qr || patron ? `<div class="etqr-der">
      ${qr ? `<div class="etqr-qr">${qr}</div>` : ''}
      ${patron ? `<div class="etqr-patron">${patron}</div>` : ''}
   </div>` : ''}
   </div>
  </div>`;
}

// El patrón de desbloqueo, dibujado para la térmica: negro sobre blanco y sin
// grises (el de la app es violeta sobre fondo oscuro y en térmica sale una
// mancha). El punto donde arranca va relleno y más grande, y la última línea
// lleva flecha: sin eso no se sabe hacia dónde se dibuja.
// `dots` = índices 0..8 de la grilla de 3×3, en el orden en que se marcan.
function _patronEtqSvg(dots) {
  const d = (Array.isArray(dots) ? dots : []).map(Number).filter(n => n >= 0 && n <= 8);
  if (d.length < 2) return '';
  const pos = i => ({ x: 15 + (i % 3) * 30, y: 15 + Math.floor(i / 3) * 30 });
  let lineas = '';
  for (let i = 1; i < d.length; i++) {
    const a = pos(d[i - 1]), b = pos(d[i]);
    lineas += `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="#000" stroke-width="5" stroke-linecap="round"${i === d.length - 1 ? ' marker-end="url(#pf)"' : ''}/>`;
  }
  let puntos = '';
  for (let i = 0; i < 9; i++) {
    const p = pos(i);
    puntos += i === d[0]
      ? `<circle cx="${p.x}" cy="${p.y}" r="8" fill="#000"/>`
      : `<circle cx="${p.x}" cy="${p.y}" r="${d.includes(i) ? 4.5 : 2.5}" fill="#000"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 90"><defs><marker id="pf" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="3" markerHeight="3" orient="auto"><path d="M0,0L10,5L0,10z" fill="#000"/></marker></defs>${lineas}${puntos}</svg>`;
}

// lista = equipos (los del lote recién cargado, o uno solo desde la ficha)
const _CSS_ETQ_A4 = `
@page{size:A4 portrait;margin:8mm}
*{box-sizing:border-box}
body{font-family:-apple-system,'Segoe UI',Arial,sans-serif;margin:0;color:#000;background:#fff}
.hoja{display:grid;grid-template-columns:repeat(3,63mm);grid-auto-rows:34mm;gap:0}
.hoja--rep{grid-template-columns:repeat(2,97mm);grid-auto-rows:45mm}
.etq{border:.3mm dashed #bbb;padding:2.2mm 2.6mm;display:flex;flex-direction:column;overflow:hidden}
.etq-eq{font-size:9.5pt;font-weight:800;line-height:1.1;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.etq-eq--prod{font-size:9pt}
.etq-specs{font-size:6.6pt;color:#333;margin-top:.4mm;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.etq-fila{display:flex;align-items:baseline;justify-content:space-between;gap:2mm;margin-top:auto}
.etq-estado{font-size:6pt;text-transform:uppercase;letter-spacing:.06em;color:#555}
.etq-cod{font-family:'Courier New',monospace;font-size:8.5pt;font-weight:700;letter-spacing:.04em;margin-top:.6mm}
.etq-precio{font-size:13pt;font-weight:800;line-height:1}
.etq-bc{margin-top:.8mm;text-align:center}
.etq-bc svg{max-width:100%;height:auto;display:block;margin:0 auto}
/* Reparación: la que se cuelga del equipo */
.etqr{border:.3mm dashed #bbb;padding:3mm 3.4mm;display:flex;flex-direction:column;overflow:hidden}
.etqr-top{display:flex;align-items:center;justify-content:space-between;gap:3mm;border-bottom:.4mm solid #000;padding-bottom:1.2mm}
.etqr-nro{font-size:18pt;font-weight:800;line-height:1;white-space:nowrap}
.etqr-top .etq-bc{margin:0}
.etqr-eq{font-size:10.5pt;font-weight:800;margin-top:1.6mm;line-height:1.1}
.etqr-cli{font-size:7.6pt;color:#222;margin-top:.5mm}
.etqr-falla{font-size:8pt;margin-top:1.4mm;line-height:1.2;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.etqr-arr{font-size:7pt;color:#444;margin-top:.6mm;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.etqr-pie{font-size:6.4pt;color:#666;margin-top:auto;padding-top:1mm}
.etqr-cuerpo{display:flex;gap:2mm;flex:1;min-height:0}
.etqr-txt{flex:1;min-width:0;display:flex;flex-direction:column}
.etqr-clave{font-size:8pt;font-weight:800;margin-top:.8mm;word-break:break-all}
.etqr-fila{display:flex;gap:1mm;flex:1;min-height:0}
.etqr-izq{flex:1;min-width:0;display:flex;flex-direction:column}
.etqr-der{flex:0 0 auto;display:flex;flex-direction:column;align-items:center;justify-content:space-between;gap:.6mm}
.etqr-qr svg{display:block}
.etqr-patron{flex:0 0 16mm;align-self:center}
.etqr-patron svg{display:block;width:16mm;height:16mm}
@media print{.etq,.etqr{border-color:#ddd}}`;

// ── Etiquetadora térmica ──
// Una etiqueta = una página. El corte va ENTRE páginas y nunca después de la
// última, si no el rollo escupe una en blanco al final de cada tanda.
// Sin bordes: en térmica el borde es tinta que no aporta nada.
//
// El contenido SIEMPRE se arma sobre 40×30. Para el sentido parado, la página
// pasa a 30×40 y la etiqueta se gira 90° adentro: rotar 90° un rectángulo
// anclado en su esquina superior izquierda lo manda a las x negativas, así que
// el translateX(30mm) lo devuelve al papel. Se gira entera y no se rediseña
// porque el código de barras tiene que caer a lo largo de los 40mm sí o sí.
const _CSS_ETQ_40 = `
@page{size:SIZE;margin:0}
*{box-sizing:border-box}
body{font-family:-apple-system,'Segoe UI',Arial,sans-serif;margin:0;color:#000;background:#fff}
.pag{width:PAGW;height:PAGH;position:relative;overflow:hidden}
.pag + .pag{page-break-before:always}
.pag > .etq,.pag > .etqr{position:absolute;top:0;left:0;GIRO}
.etq,.etqr{width:40mm;height:30mm;padding:1.2mm 1.2mm 0.8mm;display:flex;flex-direction:column;overflow:hidden;border:0}
.etq-eq{font-size:8pt;font-weight:800;line-height:1.05;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.etq-eq--prod{font-size:7.5pt;-webkit-line-clamp:3}
.etq-specs{font-size:5.6pt;color:#000;margin-top:.2mm;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.etq-fila{display:flex;align-items:baseline;justify-content:space-between;gap:1mm;margin-top:auto}
.etq-estado{font-size:5pt;text-transform:uppercase;letter-spacing:.04em}
.etq-cod{font-family:'Courier New',monospace;font-size:7.5pt;font-weight:700;letter-spacing:.03em;margin-top:.4mm}
.etq-precio{font-size:11pt;font-weight:800;line-height:1}
/* El código se sale del padding a propósito: un IMEI necesita los 38,5mm */
.etq-bc{margin:.5mm -0.9mm 0;text-align:center}
.etq-bc svg{display:block;margin:0 auto}
/* Reparación: sin barras entra todo lo que se mira. */
.etqr{padding:1.4mm}
.etqr-top{display:flex;align-items:baseline;justify-content:space-between;gap:1.5mm;border-bottom:.3mm solid #000;padding-bottom:.6mm}
.etqr-nro{font-size:15pt;font-weight:800;line-height:1;white-space:nowrap}
.etqr-fecha{font-size:6.5pt;white-space:nowrap}
.etqr-eq{font-size:8pt;font-weight:800;margin-top:.8mm;line-height:1.05;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.etqr-cli{font-size:6.4pt;margin-top:.3mm;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.etqr-falla{font-size:7pt;margin-top:.9mm;line-height:1.2;display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden}
.etqr-arr{font-size:6.4pt;margin-top:.5mm;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.etqr-pie{font-size:6pt;margin-top:auto}
.etqr-cuerpo{display:flex;gap:1mm;flex:1;min-height:0}
.etqr-txt{flex:1;min-width:0;display:flex;flex-direction:column}
.etqr-clave{font-size:7.5pt;font-weight:800;margin-top:.5mm;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.etqr-fila{display:flex;gap:1mm;flex:1;min-height:0}
.etqr-izq{flex:1;min-width:0;display:flex;flex-direction:column}
.etqr-der{flex:0 0 auto;display:flex;flex-direction:column;align-items:center;justify-content:space-between;gap:.6mm}
.etqr-qr svg{display:block}
/* Con el QR el N° tiene menos ancho: un toque más chico para que entre */
.etqr--qr .etqr-nro{font-size:13pt}
.etqr-patron{flex:0 0 11mm;align-self:center}
.etqr-patron svg{display:block;width:11mm;height:11mm}
/* En 30mm de alto no hay lugar para estirar nada: cada línea mide lo suyo */
.etqr-txt > *{flex-shrink:0}
/* La clave le quita una línea a la falla: con 4 no entra todo */
.etqr--clave .etqr-falla{-webkit-line-clamp:2}
/* Con el QR la columna del texto mide ~23mm: el equipo va en dos renglones
   (antes se cortaba "Samsung Gal…"), la falla en dos, y la fecha baja al pie */
.etqr--qr .etqr-eq{white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.etqr--qr .etqr-falla{-webkit-line-clamp:2}
.etqr--qr .etqr-top .etqr-fecha{display:none}
.etqr--qr .etqr-der{padding-top:.3mm}`;

// El mismo CSS, con la página y el giro del sentido elegido.
function _cssEtqTermica() {
  const f = etqFormato();
  const parada = f === '30x40';
  // Dada vuelta: rotar 180° desde la esquina la manda a x e y negativas; el
  // translate la devuelve entera al papel.
  const giro = parada ? 'transform-origin:0 0;transform:translateX(30mm) rotate(90deg)'
             : f === '40x30r' ? 'transform-origin:0 0;transform:translate(40mm,30mm) rotate(180deg)'
             : '';
  return _CSS_ETQ_40
    .replace('SIZE', parada ? '30mm 40mm' : '40mm 30mm')
    .replace('PAGW', parada ? '30mm' : '40mm')
    .replace('PAGH', parada ? '40mm' : '30mm')
    .replace('GIRO', giro);
}

// Al imprimir se avisa en qué sentido va. Si sale corrida, el aviso dice dónde
// cambiarlo en vez de dejarte mirando una etiqueta arruinada sin saber por qué.
function _avisarFormato() {
  if (typeof toast !== 'function') return;
  toast('🏷️ ' + (ETQ_FORMATO_NOMBRE[etqFormato()] || '') +
        (etqEsA4() ? '' : ' · si sale corrida, cambiá el sentido en el menú'), 'info');
}

function _hojaEtiquetas(items, pintar, clase) {
  _avisarFormato();
  const biz = (typeof window !== 'undefined' && window._DAKI_NAME) || 'TechPoint';
  const a4 = etqEsA4();
  const cuerpo = a4
    ? `<div class="hoja${clase ? ' ' + clase : ''}">${items.map(pintar).join('')}</div>`
    : items.map(it => `<div class="pag">${pintar(it)}</div>`).join('');
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8">
<title>Etiquetas — ${_escEtq(biz)}</title><style>${a4 ? _CSS_ETQ_A4 : _cssEtqTermica()}</style></head><body>
${cuerpo}
</body></html>`;
}

// Cada etiqueta se repite `copias` veces (para el mismo artículo en góndola).
function _repetir(items, copias) {
  const n = Math.max(1, Math.min(20, Number(copias) || 1));
  if (n === 1) return items;
  const out = [];
  items.forEach(it => { for (let i = 0; i < n; i++) out.push(it); });
  return out;
}

function printEtiquetas(lista, copias) {
  const base = (Array.isArray(lista) ? lista : [lista]).filter(Boolean);
  const equipos = _repetir(base, copias);
  if (!equipos.length) { if (typeof toast === 'function') toast('No hay equipos para etiquetar', 'error'); return; }
  const armar = () => _hojaEtiquetas(equipos, _etiquetaHtml);
  // Equipos sin código corto (los de un lote recién cargado, o viejos): sin él
  // la etiqueta lleva el IMEI (15 dígitos, el código más largo que imprimimos)
  // o, sin IMEI, no lleva barras. Se les asigna antes de imprimir.
  const faltan = base.filter(p => p.id && !String(p.codigo || '').trim());
  if (!faltan.length || typeof asegurarCodigosStock !== 'function') { _imprimirTocando('etiqueta', armar(), 'Etiquetas'); return; }
  _imprimirDespuesDe(asegurarCodigosStock(faltan), armar);
}

// Imprime lo que arme `armar()` cuando termine `promesa` (algo que va a la
// base). Sin QZ el navegador solo deja abrir la ventana EN el toque: se abre ya
// con "Preparando…" y se llena después. Antes se esperaba y la ventana salía
// bloqueada.
function _imprimirDespuesDe(promesa, armar) {
  const conQz = typeof qzActivo === 'function' && qzActivo('etiqueta');
  const w = conQz ? null : window.open('', '_blank', 'width=520,height=720,scrollbars=yes');
  if (w) w.document.write('<p style="font:16px sans-serif;padding:20px">Preparando etiquetas…</p>');
  Promise.resolve(promesa).catch(e => console.error('antes de imprimir:', e)).then(() => {
    // armar() puede no tener nada que imprimir (no se pudo guardar el
    // artículo): la ventana que se abrió en el toque se cierra sola.
    const html = armar();
    if (!html) { if (w) w.close(); return; }
    if (!w) { _imprimirTocando('etiqueta', html, 'Etiquetas'); return; }
    w.document.open(); w.document.write(html); w.document.close();
    w.addEventListener('load', () => { w.focus(); setTimeout(() => w.print(), 350); });
  });
}

function printEtiquetasProductos(lista, copias) {
  const base = (Array.isArray(lista) ? lista : [lista]).filter(Boolean);
  const prods = _repetir(base, copias);
  if (!prods.length) { if (typeof toast === 'function') toast('No hay artículos para etiquetar', 'error'); return; }
  // Sin código no hay barras: la etiqueta sale igual (nombre y precio) pero se
  // avisa, porque esa no se va a poder escanear en la caja.
  const sinCod = prods.filter(p => !String(p.codigo || '').trim()).length;
  if (sinCod && typeof toast === 'function') {
    toast(`${sinCod} sin código de barras: cargáselo o generalo desde el menú`, 'info');
  }
  const armar = () => _hojaEtiquetas(prods, _etiquetaProdHtml);
  const faltan = _faltanCodigosCortos(base);
  if (!faltan.length) { _imprimirTocando('etiqueta', armar(), 'Etiquetas'); return; }
  // Hay códigos de fábrica que no entran: primero se les reserva uno corto.
  // Eso va a la base (tarda), y sin QZ el navegador solo deja abrir la ventana
  // en el mismo toque: se abre ya y se llena cuando están los códigos.
  // (las copias apuntan a los mismos objetos: salen con el corto)
  _imprimirDespuesDe(_asegurarCodigosCortos(faltan), armar);
}

// Artículos cuyo código de fábrica no entra legible en la etiqueta y todavía
// no tienen uno corto.
function _faltanCodigosCortos(lista) {
  return lista.filter(p => {
    const c = String(p.codigo || '').trim();
    return c && !String(p.codigoCorto || '').trim() && !etqCodigoEntra(c) && (p.id || p._orig);
  });
}

// Les reserva un código corto (el mismo contador TP##### de "Generar códigos")
// y lo guarda en el artículo como `codigoCorto`: la caja lo encuentra por ese
// o por el de fábrica. Si no hay internet, sale con el largo y se avisa.
async function _asegurarCodigosCortos(lista) {
  if (!lista.length || typeof tpReservarCodigos !== 'function' || typeof db === 'undefined' || !db) return;
  try {
    const todos = [
      ...((typeof PRODUCTOS !== 'undefined' && Array.isArray(PRODUCTOS)) ? PRODUCTOS : []),
      ...((typeof REPUESTOS !== 'undefined' && Array.isArray(REPUESTOS)) ? REPUESTOS : []),
    ];
    const maxLocal = (typeof tpMaxCodigoLocal === 'function')
      ? Math.max(tpMaxCodigoLocal(todos), tpMaxCodigoLocal(todos.map(x => ({ codigo: x.codigoCorto })))) : 0;
    const cods = await tpReservarCodigos(db, lista.length, maxLocal);
    const batch = db.batch();
    lista.forEach((p, i) => {
      const destino = p._orig || p;
      const col = p._col || 'productos';
      p.codigoCorto = destino.codigoCorto = cods[i];
      batch.update(db.collection(col).doc(destino.id || p.id), { codigoCorto: cods[i] });
    });
    await batch.commit();
    if (typeof toast === 'function') toast(`🏷️ ${lista.length} código${lista.length === 1 ? '' : 's'} de fábrica muy largo${lista.length === 1 ? '' : 's'} para la etiqueta: se imprime uno corto (la caja lee los dos)`, 'info');
  } catch (e) {
    console.error('códigos cortos:', e);
    if (typeof toast === 'function') toast('No se pudo asignar el código corto: esas etiquetas pueden no leerse', 'error');
  }
}

// Repuestos: "Módulo" solo no dice nada, así que el nombre es el tipo con la
// marca y el modelo. Sale por el mismo cartel que los artículos.
function _repuParaEtiqueta(r) {
  return {
    id: r.id,
    nombre: [r.tipo || r.nombre || 'Repuesto', r.nombre && r.tipo ? r.nombre : ''].filter(Boolean).join(' '),
    marca: r.marca, modelo: r.modelo,
    precioVenta: Number(r.precioVenta) || 0,
    codigo: r.codigo,
    codigoCorto: r.codigoCorto,
    _col: 'repuestos', _orig: r,
  };
}
function printEtiquetasRepuestos(lista, copias) {
  const reps = (Array.isArray(lista) ? lista : [lista]).filter(Boolean).map(_repuParaEtiqueta);
  printEtiquetasProductos(reps, copias);
}

// ── Etiquetas desde el formulario de carga ───────────────────
// Cargando un artículo o un repuesto nuevo, la etiqueta sale al guardar, con
// lo que escribiste. Antes había que guardar, buscarlo en la lista, abrirlo y
// tocar 🏷️.
//
// `promesa` es el guardado: devuelve el artículo como quedó en la base (con
// su id y el código TP que se le reservó), o null si no se pudo guardar.
// Sin QZ, Chrome solo deja abrir la ventana EN el toque: se abre ya y se
// llena cuando termina de guardar (_imprimirDespuesDe).
function printEtiquetasAlGuardar(promesa, copias, tipo) {
  let base = [];
  const listo = Promise.resolve(promesa).then(async art => {
    if (!art) return;
    base = [tipo === 'repuesto' ? _repuParaEtiqueta(art) : art];
    // Un código de fábrica largo no entra legible: se le da uno corto
    const faltan = _faltanCodigosCortos(base);
    if (faltan.length) await _asegurarCodigosCortos(faltan);
  });
  _imprimirDespuesDe(listo, () => {
    const prods = _repetir(base, copias);
    return prods.length ? _hojaEtiquetas(prods, _etiquetaProdHtml) : '';
  });
}

// Lo que dice el formulario: ¿imprimir al guardar, y cuántas? Si no pusiste
// cuántas, una por unidad cargada (al menos una).
//   prefijo: 'inv' (accesorios, caja.html) o 'rep2' (repuestos, index.html)
function etqAlGuardarCopias(prefijo, cantidad) {
  const chk = document.getElementById(prefijo + '-fi-etq');
  const row = document.getElementById(prefijo + '-etq-row');
  if (!chk || !chk.checked || (row && row.style.display === 'none')) return 0;
  const n = parseInt(document.getElementById(prefijo + '-fi-etq-copias')?.value, 10);
  return n > 0 ? n : Math.max(1, parseInt(cantidad, 10) || 0);
}

// La casilla queda tildada para toda la tanda (y para la próxima vez).
function etqAlGuardarPreparar(prefijo, editando) {
  const row = document.getElementById(prefijo + '-etq-row');
  if (row) row.style.display = editando ? 'none' : '';   // editando está el botón 🏷️
  const chk = document.getElementById(prefijo + '-fi-etq');
  if (chk) {
    try { chk.checked = localStorage.getItem('etqAlGuardar_' + prefijo) === '1'; } catch {}
    if (!chk._atado) {
      chk._atado = true;
      chk.addEventListener('change', () => {
        try { localStorage.setItem('etqAlGuardar_' + prefijo, chk.checked ? '1' : '0'); } catch {}
      });
    }
  }
  const cop = document.getElementById(prefijo + '-fi-etq-copias');
  if (cop) cop.value = '';
}

function printEtiquetasReparaciones(lista, copias) {
  if (typeof qzQueSeImprime === 'function') qzQueSeImprime('etiqueta a mano ' + (Array.isArray(lista) ? lista : [lista]).filter(Boolean).map(r => 'N°' + (r.nOrden || '?')).join(', '));
  const reps = _repetir((Array.isArray(lista) ? lista : [lista]).filter(Boolean), copias);
  if (!reps.length) { if (typeof toast === 'function') toast('No hay reparaciones para etiquetar', 'error'); return; }
  _imprimirTocando('etiqueta', _hojaEtiquetas(reps, _etiquetaRepHtml, 'hoja--rep'), 'Etiquetas');
}

// ── Al ingresar un equipo: la hoja y la etiqueta, solas ──────
// Se imprimen en un iframe escondido y no en una ventana nueva: cuando se
// guarda, la app primero espera el N° de orden a la base, y para entonces el
// navegador ya no considera que vino de un toque y bloquea la ventana. El
// iframe no es una ventana, así que no hay nada que bloquear.
//
// Van una detrás de la otra: la segunda espera a que se cierre el diálogo de
// la primera. Si salieran juntas, Chrome muestra solo una.
function _imprimirEnIframe(html) {
  if (typeof qzRegistrar === 'function') qzRegistrar('dialogo', /class="pag"|hoja--rep/.test(String(html)) ? 'etiqueta' : 'hoja');
  return new Promise(resolve => {
    const f = document.createElement('iframe');
    f.setAttribute('aria-hidden', 'true');
    // Con tamaño de hoja y fuera de la pantalla: el auto-ajuste de la A5 mide
    // el alto real, y en un iframe de 0×0 mediría cualquier cosa.
    f.style.cssText = 'position:fixed;left:-10000px;top:0;width:210mm;height:297mm;border:0;visibility:hidden';
    document.body.appendChild(f);
    let listo = false;
    const fin = () => {
      if (listo) return;
      listo = true;
      // Se saca después: si se borra en el momento, algunos Chrome cortan la impresión.
      setTimeout(() => { f.remove(); resolve(); }, 500);
    };
    const w = f.contentWindow;
    w.document.open();
    w.document.write(html);
    w.document.close();
    // El load se escucha DESPUÉS de escribir: document.open() borra los
    // listeners de la ventana, y uno puesto antes no se dispara nunca.
    w.addEventListener('load', () => {
      setTimeout(() => {
        w.addEventListener('afterprint', fin);
        try { w.focus(); w.print(); } catch (e) { console.error('imprimir:', e); fin(); }
        // En Chrome print() espera a que se cierre el diálogo; si el navegador
        // no avisa con afterprint, esto destraba la cola igual.
        setTimeout(fin, 1000);
      }, 350);
    });
  });
}

// ── ¿Este aparato puede imprimir? ─────────────────────────
// La impresora no está en la nube: está atada al aparato. Qué impresora usar
// para cada cosa vive en el navegador de la compu que tiene QZ Tray; un
// celular no tiene ninguna.
//
// En un celular, el plan B (el diálogo del navegador) no sirve para nada: sale
// un cartel que hay que cancelar y de la etiquetadora del local no sale nada.
// Ahí es mejor no intentar y dejarlo anotado para la compu.
//
// En una compu SIN QZ el diálogo sí sirve, y por eso se sigue abriendo.
function _esCelular() {
  try {
    return window.matchMedia('(max-width: 820px)').matches && (navigator.maxTouchPoints || 0) > 0;
  } catch { return false; }
}
function _puedeImprimirAca(tipo) {
  if (typeof qzActivo === 'function' && qzActivo(tipo)) return true;
  return !_esCelular();
}

// Una orden recién tomada sale UNA vez: si la impresión automática del mismo
// ingreso se vuelve a pedir enseguida (Alan, 24/11: "se imprime etiqueta y
// hoja por duplicado"), la segunda no sale. Para reimprimir están los
// botones de la barra y de la ficha, que no pasan por acá.
const _INGRESO_YA_MS = 2 * 60 * 1000;
const _ingresoImpreso = {};
function _ingresoYaImpreso(rep, tipo) {
  const k = (rep && (rep.id || rep.nOrden)) + ':' + tipo, ahora = Date.now();
  if (_ingresoImpreso[k] && ahora - _ingresoImpreso[k] < _INGRESO_YA_MS) {
    console.warn('impresión de ingreso repetida, no sale de nuevo:', k);
    return true;
  }
  _ingresoImpreso[k] = ahora;
  return false;
}

// Devuelven qué quedó SIN imprimir, para que quien llama lo anote.
async function imprimirIngresoReparacion(rep) {
  if (!rep) return {};
  if (_ingresoYaImpreso(rep, 'ingreso')) return {};
  if (typeof qzQueSeImprime === 'function') qzQueSeImprime('ingreso N°' + (rep.nOrden || '?'));
  if (typeof upsertSeguimientoPublico === 'function') upsertSeguimientoPublico(rep);
  const pend = {};
  // La etiqueta va pegada al equipo: sale sola, como siempre. La HOJA ya no
  // (Alan, 11/12): se elige original, copia, las dos o nada.
  const hojaAca = _puedeImprimirAca('hoja');
  if (!hojaAca) pend.hoja = true;
  const etq = _puedeImprimirAca('etiqueta')
    ? _hojaEtiquetas([rep], _etiquetaRepHtml, 'hoja--rep') : (pend.etiqueta = true, null);
  if (hojaAca) {
    prElegirCopias(`🧾 Boleta de la orden N° ${rep.nOrden || ''}: ¿qué imprimo?`, async cuales => {
      const hoja = _buildA5(rep, cuales);
      if (!(await _imprimirDirecto('hoja', hoja))) await _imprimirEnIframe(hoja);
    });
  }
  if (etq && !(await _imprimirDirecto('etiqueta', etq))) await _imprimirEnIframe(etq);
  return pend;
}

// Equipo de gremio: SOLO la etiqueta. La hoja A5 lleva las condiciones, la
// garantía y la firma del cliente: al colega del taller no le sirve y es una
// hoja desperdiciada en cada ingreso. Se imprime igual que la otra (directo
// por QZ, y si no, en un iframe escondido), porque al guardar ya se esperó a
// la base y Chrome bloquea una ventana nueva.
async function imprimirEtiquetaIngreso(rep) {
  if (!rep) return {};
  if (_ingresoYaImpreso(rep, 'etiqueta-gremio')) return {};
  if (typeof qzQueSeImprime === 'function') qzQueSeImprime('ingreso gremio N°' + (rep.nOrden || '?'));
  if (!_puedeImprimirAca('etiqueta')) return { etiqueta: true };
  const etq = _hojaEtiquetas([rep], _etiquetaRepHtml, 'hoja--rep');
  if (!(await _imprimirDirecto('etiqueta', etq))) await _imprimirEnIframe(etq);
  return {};
}

// ══════════════════════════════════════════════════════════════
//  BOLETA DE LA REPARACIÓN: imprimir, descargar o mandar por WhatsApp
// ══════════════════════════════════════════════════════════════
// A veces el cliente no se lleva el papel: se la mandás por WhatsApp. La
// imagen es la MISMA hoja A5 que sale por la impresora (con el QR de
// seguimiento), dibujada con qz-print.js.
async function _boletaImagen(rep) {
  if (typeof _qzPaginasPng !== 'function') throw new Error('falta qz-print.js');
  if (typeof upsertSeguimientoPublico === 'function') upsertSeguimientoPublico(rep);  // que el QR ande
  const pags = await _qzPaginasPng(_buildA5(rep, 'original'), '.tk', 134, 196, 200, false);
  if (!pags.length) throw new Error('no se armó la hoja');
  const bin = atob(pags[0]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: 'image/jpeg' });
}
function _boletaNombre(rep) { return `Orden-${rep.nOrden || 'sin-numero'}.jpg`; }

function _boletaRep(idOrRep) {
  if (idOrRep && typeof idOrRep === 'object') return idOrRep;
  const lista = (typeof REPAIRS !== 'undefined' ? REPAIRS : []);
  return lista.find(r => r.id === idOrRep) || window._printRep || null;
}

function imprimirBoletaReparacion(idOrRep, cuales) {
  const rep = _boletaRep(idOrRep);
  if (!rep) { if (typeof toast === 'function') toast('No encontré esa reparación', 'error'); return; }
  window._printRep = rep;
  printRepair('A5', cuales);
}

async function descargarBoletaReparacion(idOrRep) {
  const rep = _boletaRep(idOrRep);
  if (!rep) return;
  try {
    const blob = await _boletaImagen(rep);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = _boletaNombre(rep);
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    if (typeof toast === 'function') toast('⬇️ ' + _boletaNombre(rep) + ' descargada', 'success');
  } catch (e) {
    console.error('boleta:', e);
    if (typeof toast === 'function') toast('No se pudo armar la imagen de la boleta', 'error');
  }
}

async function whatsappBoletaReparacion(idOrRep) {
  const rep = _boletaRep(idOrRep);
  if (!rep) return;
  const nombre = String(rep.nombre || '').trim().split(' ')[0];
  const texto = `Hola${nombre ? ' ' + nombre : ''}! Te mando el comprobante de tu orden N° ${rep.nOrden || ''}` +
    ` (${[rep.marca, rep.modelo].filter(Boolean).join(' ')}). Con el QR podés ver cómo va la reparación.`;
  let blob;
  try { blob = await _boletaImagen(rep); }
  catch (e) { console.error('boleta:', e); if (typeof toast === 'function') toast('No se pudo armar la imagen de la boleta', 'error'); return; }

  // Celular: se comparte el archivo directo (el menú de compartir del
  // teléfono deja elegir WhatsApp y el chat, con la imagen adjunta).
  const archivo = new File([blob], _boletaNombre(rep), { type: 'image/jpeg' });
  const esCompu = typeof _waEsCompu === 'function' ? _waEsCompu() : true;
  if (!esCompu && navigator.canShare && navigator.canShare({ files: [archivo] })) {
    try { await navigator.share({ files: [archivo], text: texto }); return; }
    catch (e) { if (e && e.name === 'AbortError') return; }
  }

  // PC: la imagen se copia ANTES de abrir WhatsApp (después Chrome no deja
  // copiar) y en el chat se pega con Ctrl+V. Si no se puede copiar, se
  // descarga y se adjunta a mano.
  let copiada = false;
  try {
    if (navigator.clipboard && typeof ClipboardItem !== 'undefined') {
      const png = await _imgAPng(blob);
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
      copiada = true;
    }
  } catch (e) { console.error('portapapeles:', e); }
  if (!copiada) await descargarBoletaReparacion(rep);

  const fono = (typeof tpWaFono === 'function') ? tpWaFono(rep.tlf) : String(rep.tlf || '').replace(/\D/g, '');
  const url = 'https://wa.me/' + fono + '?text=' + encodeURIComponent(texto);
  if (typeof waAbrir === 'function') waAbrir(url); else window.open(url, '_blank');
  if (typeof toast === 'function') {
    toast(copiada ? '📋 Boleta copiada: en el chat apretá Ctrl+V y Enviar'
                  : '⬇️ Boleta descargada: adjuntala en el chat (📎)', 'success');
  }
}

// El portapapeles solo acepta PNG: la hoja (JPEG) pasa por un canvas.
async function _imgAPng(blob) {
  const img = await createImageBitmap(blob);
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  c.getContext('2d').drawImage(img, 0, 0);
  return new Promise(ok => c.toBlob(ok, 'image/png'));
}

// El menú: qué hacer con la boleta.
function opcionesBoletaReparacion(id) {
  const rep = _boletaRep(id);
  if (!rep) return;
  if (typeof openSheet !== 'function') { imprimirBoletaReparacion(rep); return; }
  openSheet(`Boleta N° ${rep.nOrden || ''}`, [
    { icon: '🖨️', label: 'Imprimir las dos', sub: 'Original del cliente + copia del local', onClick: () => { closeSheet(); imprimirBoletaReparacion(rep, 'ambas'); } },
    { icon: '📄', label: 'Imprimir solo el original', sub: 'La del cliente (si perdió la suya)', onClick: () => { closeSheet(); imprimirBoletaReparacion(rep, 'original'); } },
    { icon: '📋', label: 'Imprimir solo la copia', sub: 'La del local, la que firma el cliente', onClick: () => { closeSheet(); imprimirBoletaReparacion(rep, 'copia'); } },
    { icon: '🟢', label: 'Mandar por WhatsApp', sub: rep.tlf ? 'A ' + (rep.nombre || rep.tlf) + ', como imagen' : 'No tiene teléfono cargado',
      onClick: () => { closeSheet(); whatsappBoletaReparacion(rep); } },
    { icon: '⬇️', label: 'Descargar imagen', sub: _boletaNombre(rep), onClick: () => { closeSheet(); descargarBoletaReparacion(rep); } },
  ]);
}

// ¿QUÉ SE IMPRIME? (Alan, 11/12): "dame la opción de imprimir original,
// copia, ambas, o no imprimir nada". Antes la boleta de reparación y el
// comprobante de venta de equipo salían solos al guardar (las dos hojas). Ahora
// sale este cartel y se imprime lo que se toca. Como el toque es del usuario,
// sin QZ la ventana de impresión se puede abrir ahí mismo.
// `alElegir('original' | 'copia' | 'ambas')`; "No imprimir" no llama nada.
function prElegirCopias(titulo, alElegir, textos) {
  const t = Object.assign({ original: 'Para el cliente', copia: 'Para el local (la que firma el cliente)' }, textos || {});
  if (typeof openSheet !== 'function') {   // sin el menú de abajo: lo de siempre
    if (confirm(titulo + '\n\n¿Imprimir original y copia?')) alElegir('ambas');
    return;
  }
  const ir = c => () => { if (typeof closeSheet === 'function') closeSheet(); alElegir(c); };
  openSheet(titulo, [
    { icon: '🖨️', label: 'Las dos', sub: 'Original + copia', onClick: ir('ambas') },
    { icon: '📄', label: 'Solo el original', sub: t.original, onClick: ir('original') },
    { icon: '📋', label: 'Solo la copia', sub: t.copia, onClick: ir('copia') },
    { divider: true },
    { icon: '🚫', label: 'No imprimir', sub: 'Se puede imprimir después', onClick: () => { if (typeof closeSheet === 'function') closeSheet(); } },
  ]);
}

// Con QZ Tray configurado en esta PC (qz-print.js), sale directo a su
// impresora, sin diálogo. Devuelve false si no hay QZ o falló.
function _imprimirDirecto(tipo, html) {
  if (typeof qzImprimir !== 'function' || typeof qzActivo !== 'function' || !qzActivo(tipo)) {
    return Promise.resolve(false);
  }
  return qzImprimir(tipo, html);
}

// Para los botones: sin QZ, la ventana de siempre, abierta EN el toque (si se
// espera algo antes, el navegador la bloquea). Con QZ, directo; si QZ falla,
// el diálogo sale por iframe, que no depende del toque.
function _imprimirTocando(tipo, html, titulo) {
  if (typeof qzActivo !== 'function' || !qzActivo(tipo)) { _openPrint(html, titulo); return; }
  _imprimirDirecto(tipo, html).then(ok => { if (!ok) _imprimirEnIframe(html); });
}

// ── Punto de entrada — Ticket de ingreso ─────────────────────
// El comprobante de RECEPCIÓN se imprime siempre en A5: es el único formato
// que quedó (se sacaron A4, 80mm y BT del menú). El parámetro se mantiene por
// compatibilidad con las llamadas que ya existían.
// Sin decir cuáles, pregunta (original, copia, las dos o nada).
function printRepair(format, cuales) {
  const rep = window._printRep;
  if (!rep) return;
  if (!cuales) { prElegirCopias(`🧾 Boleta N° ${rep.nOrden || ''}: ¿qué imprimo?`, c => { window._printRep = rep; printRepair(format, c); }); return; }
  // Asegurar el doc de seguimiento público (para que el QR funcione,
  // también en reparaciones viejas que se reimprimen)
  if (typeof upsertSeguimientoPublico === 'function') upsertSeguimientoPublico(rep);
  _imprimirTocando('hoja', _buildA5(rep, cuales));
}

// ══════════════════════════════════════════
//  VENTA DE EQUIPO — ficha imprimible (Stock)
// ══════════════════════════════════════════
// ╔══════════════════════════════════════════════════════════════╗
// ║  HOJA A5 — VENTA DE EQUIPO  (original para el cliente +      ║
// ║  copia para el negocio, una hoja cada uno)                   ║
// ╚══════════════════════════════════════════════════════════════╝
const _CSS_VENTA_A5 = `
*{margin:0;padding:0;box-sizing:border-box}
@page{size:A5 portrait;margin:7mm}
body{font-family:-apple-system,'Segoe UI',Arial,sans-serif;font-size:9px;line-height:1.35;color:#000;background:#fff}
/* El corte va ENTRE hojas, nunca después de la última (si no sale una en blanco) */
.tk{page-break-after:auto}
.tk + .tk{page-break-before:always}
.vhd{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:1.6px solid #000;padding-bottom:4px;margin-bottom:5px}
.vshop{font-size:17px;font-weight:800;letter-spacing:-.4px}
.vsub{font-size:7.6px;text-transform:uppercase;letter-spacing:.09em}
.vbiz{font-size:8.4px;font-weight:600;margin-top:2px}
.vhd-r{text-align:right}
.vtit{font-size:11px;font-weight:800;border:1.4px solid #000;padding:2px 7px;display:inline-block}
.vcopia{font-size:8px;text-transform:uppercase;letter-spacing:.14em;margin-top:3px;font-weight:800}
.vmeta{display:flex;gap:12px;flex-wrap:wrap;font-size:8.4px;border-bottom:.6px solid #000;padding-bottom:4px;margin-bottom:5px}
.vbox{border:.8px solid #000;padding:4px 7px;margin-bottom:5px}
.vbox-t{font-size:7.2px;font-weight:800;text-transform:uppercase;letter-spacing:.11em;border-bottom:.5px solid #000;padding-bottom:2px;margin-bottom:3px}
.veq{font-size:13px;font-weight:800;margin-bottom:2px}
.vgrid{display:grid;grid-template-columns:1fr 1fr;gap:1px 10px}
.vf{display:flex;justify-content:space-between;gap:6px;font-size:8.6px}
.vf b{font-weight:700;text-align:right}
.vf2{font-size:8.4px;margin-top:1.5px;word-break:break-word}
.vf2 span{font-weight:700}
.vnro{font-size:8.6px;font-weight:800;margin-top:2px}
.vimei{font-family:'Courier New',monospace;font-size:9px;letter-spacing:-.2px}
.vtot{width:100%;border-collapse:collapse;margin-bottom:5px}
.vtot td{border:.8px solid #000;padding:2.5px 7px}
.vtot .a{text-align:right;font-weight:700;width:36%}
.vtot .hl td{font-weight:800;font-size:11px;border-width:1.5px}
.vgar{border:1.3px solid #000;padding:3px 7px;margin-bottom:5px}
.vgar-t{font-size:9.6px;font-weight:800}
.vgar-s{font-size:7.6px;margin-top:1px}
.vcond{border:.7px solid #000;padding:3px 7px;margin-bottom:5px}
.vcond-c{column-count:2;column-gap:8px;font-size:6.2px;line-height:1.3;text-align:justify}
.vcond-c p{margin-bottom:1.6px;break-inside:avoid}
.vfir{border:1.2px solid #000;padding:4px 7px;display:grid;grid-template-columns:1fr 1fr auto;gap:10px;align-items:end}
.vfir-c{text-align:center;font-size:7px}
.vfir-sp{height:13mm}
.vfir-c .ln{border-top:.8px solid #000;margin-bottom:2px}
.vfir-n{font-weight:700;margin-top:1px}
.vqr{text-align:center;line-height:1.1}
.vqr svg{width:19mm;height:19mm;display:block;margin:0 auto}
.vqr span{font-size:5.8px;font-weight:700;display:block;margin-top:1px}
.vpie{text-align:center;font-size:7.6px;margin-top:4px}
@media screen{body{width:134mm;margin:0 auto}}
@media print{body{-webkit-print-color-adjust:economy;print-color-adjust:economy}}`;

// Sí / No / nada. Los tildes del formulario llegan como true, false o
// undefined: si no se contestó, el renglón no se imprime.
// Las notas que van en el comprobante: sin lo interno del local (lo que se
// le arregló, de quién vino por canje, el lote). Ver tpNotasCliente en utils.js.
function _prNotas(p) {
  const n = p && p.notas;
  return typeof tpNotasCliente === 'function' ? tpNotasCliente(n) : String(n || '');
}

function _prSiNo(v) {
  if (v === true  || v === 'si' || v === 'sí' || v === 'Sí') return 'Sí';
  if (v === false || v === 'no' || v === 'No') return 'No';
  return null;
}
// Lista (accesorios, funciones probadas) como array o como texto ya armado.
function _prLista(v) {
  if (!v) return '';
  if (Array.isArray(v)) return v.filter(Boolean).join(' · ');
  return String(v);
}

function _ventaA5Body(d, label) {
  const p = d.p;
  // TODO el detalle del equipo es opcional: cada renglón aparece solo si el
  // dato está cargado. Así el comprobante de una venta rápida sale corto y el
  // de un usado con todo el detalle sale completo, sin renglones en "—".
  const libre   = _prSiNo(p.libre);
  const cuentas = _prSiNo(p.cuentas);
  const filas = [
    p.estado ? ['Condición', p.estado] : null,
    p.estetico ? ['Estado estético', p.estetico] : null,
    p.almacenamiento ? ['Almacenamiento', p.almacenamiento] : null,
    p.ram ? ['RAM', p.ram] : null,
    p.bateria ? ['Batería', p.bateria + '%'] : null,
    p.ciclos ? ['Ciclos de batería', p.ciclos] : null,
    p.color ? ['Color', p.color] : null,
    libre   ? ['Libre de fábrica', libre] : null,
    cuentas ? ['iCloud / Google removido', cuentas] : null,
  ].filter(Boolean);

  // Comprador. Campos nuevos: las ventas viejas no los tienen y el
  // comprobante les sale igual que siempre, sin el recuadro.
  const cli = [
    p.clienteNombre ? ['Nombre', p.clienteNombre] : null,
    p.clienteDni    ? ['DNI', p.clienteDni]       : null,
    p.clienteTel    ? ['Teléfono', p.clienteTel]  : null,
  ].filter(Boolean);

  const accs    = _prLista(p.accesorios);
  const pruebas = _prLista(p.pruebas);
  // Permuta: con canje, la cláusula 5 dice además qué pasa si después le dan
  // de baja el IMEI al usado (Alan, 18/11): desbloquearlo o devolver lo que
  // se le tomó en 72 h. Es el caso típico: deja el celu y a los días lo
  // denuncia o lo bloquea la compañía por cuotas impagas.
  // Permuta: el equipo que se toma en parte de pago. Va en la tabla de
  // totales para que se lea de dónde sale el número final.
  const permutaVal = Number(p.permutaValor) || 0;
  const saldoAb    = Number(p.saldoAbonado) || 0;

  return `
<div class="tk">
  <div class="vhd">
    <div>
      <div class="vshop">${d.businessName.toUpperCase()}</div>
      <div class="vsub">Venta de equipos · servicio técnico</div>
      ${_bizLinea() ? `<div class="vbiz">${_bizLinea()}</div>` : ''}
    </div>
    <div class="vhd-r">
      <div class="vtit">COMPROBANTE DE VENTA</div>
      ${p.comprobanteNro ? `<div class="vnro">N° ${_pr(p.comprobanteNro)}</div>` : ''}
      <div class="vcopia">${label}</div>
    </div>
  </div>

  <div class="vmeta">
    <span><b>Fecha:</b> ${d.fechaVenta}${d.horaVenta ? ' · ' + d.horaVenta : ''}</span>
    ${p.vendedor ? `<span><b>Vendedor:</b> ${_pr(p.vendedor)}</span>` : ''}
  </div>

  ${cli.length ? `
  <div class="vbox">
    <div class="vbox-t">Comprador</div>
    <div class="vgrid">
      ${cli.map(([k, v]) => `<div class="vf"><span>${k}</span><b>${_pr(v)}</b></div>`).join('')}
    </div>
  </div>` : ''}

  <div class="vbox">
    <div class="vbox-t">Equipo</div>
    <div class="veq">${_pr(p.marca)} ${_pr(p.modelo)}</div>
    ${p.imei  ? `<div class="vf"><span>IMEI 1</span><b class="vimei">${_pr(p.imei)}</b></div>` : ''}
    ${p.imei2 ? `<div class="vf"><span>IMEI 2 / eSIM</span><b class="vimei">${_pr(p.imei2)}</b></div>` : ''}
    ${p.serie ? `<div class="vf"><span>N° de serie</span><b class="vimei">${_pr(p.serie)}</b></div>` : ''}
    <div class="vgrid">
      ${filas.map(([k, v]) => `<div class="vf"><span>${k}</span><b>${_pr(v)}</b></div>`).join('')}
    </div>
    ${accs ? `<div class="vf2"><span>Accesorios incluidos:</span> ${accs}</div>` : ''}
    ${pruebas ? `<div class="vf2"><span>Probado en el local:</span> ${pruebas}</div>` : ''}
    ${_prNotas(p) ? `<div class="vf2"><span>Observaciones:</span> ${_pr(_prNotas(p))}</div>` : ''}
  </div>

  <table class="vtot">
    ${p.forma_pago ? `<tr><td class="a">Forma de pago</td><td>${_pr(p.forma_pago)}${
      Number(p.cuotas) > 1 ? ` · ${p.cuotas} cuotas` : ''}</td></tr>` : ''}
    ${/* Dos usados (16/12): un renglón por cada uno, con modelo e IMEI. El valor
         en que se tomó cada uno sigue SIN ir (Alan, 18/11 y 16/12). */
      Array.isArray(p.permutaItems) && p.permutaItems.length > 1
      ? p.permutaItems.map((u, i) => `<tr><td class="a">Recibido en parte de pago (${i + 1})</td><td>${_pr(u.equipo)}${u.imei ? ` · IMEI ${_pr(u.imei)}` : ''}</td></tr>`).join('')
      : (p.permuta ? `<tr><td class="a">Recibido en parte de pago</td><td>${_pr(p.permuta)}</td></tr>` : '')}
    ${''/* Alan (18/11): el valor en que se tomó el usado NO va en el comprobante:
          solo el precio del equipo que se lleva y la diferencia que puso. */}
    ${Array.isArray(p.articulos) && p.articulos.length ? `
      <tr><td class="a">${_pr(p.marca)} ${_pr(p.modelo)}</td><td>${_prMoney(p.precio)}</td></tr>
      ${p.articulos.map(a => `<tr><td class="a">${_pr(a.nombre)}${a.qty > 1 ? ` x${a.qty}` : ''}</td><td>${a.regalo ? 'Sin cargo' : _prMoney((a.precioUnit || 0) * (a.qty || 1))}</td></tr>`).join('')}` : ''}
    <tr class="hl"><td class="a">TOTAL</td><td>${_prMoney(p.precioTotal || p.precio)}</td></tr>
    ${saldoAb > 0 ? `<tr class="hl"><td class="a">${p.permuta ? 'DIFERENCIA ABONADA' : 'SALDO ABONADO'}</td><td>${_prMoney(saldoAb)}</td></tr>` : ''}
  </table>

  ${p.garantiaMeses > 0 ? `
  <div class="vgar">
    <div class="vgar-t">GARANTÍA ${p.garantiaMeses} ${p.garantiaMeses === 1 ? 'MES' : 'MESES'}${d.fGarantia ? ` · vence el ${d.fGarantia}` : ''}</div>
    <div class="vgar-s">Presentá este comprobante para hacerla válida. No cubre golpes, humedad ni mal uso.</div>
  </div>` : `
  <div class="vgar">
    <div class="vgar-t">VENTA SIN GARANTÍA</div>
    <div class="vgar-s">El comprador declara conocer y aceptar el estado del equipo.</div>
  </div>`}

  <div class="vcond">
    <div class="vbox-t">Condiciones de la venta</div>
    <div class="vcond-c">
      <p><b>1. Estado del equipo.</b> El comprador revisó y probó el equipo al momento de la compra y lo recibe en el estado descrito en este comprobante, incluidos los detalles estéticos y el porcentaje de batería informado.</p>
      <p><b>2. Garantía.</b> Cuando corresponda, cubre fallas de funcionamiento no provocadas por el uso, conforme la Ley 24.240 de Defensa del Consumidor. Se hace válida únicamente presentando este comprobante.</p>
      <p><b>3. Exclusiones.</b> No cubre golpes, caídas, contacto con líquidos o humedad, sobretensión del cargador, fallas de software o configuración, ni equipos abiertos o intervenidos por terceros.</p>
      <p><b>4. Datos y cuentas.</b> El equipo se entrega sin cuentas vinculadas y con los datos borrados. El respaldo de la información posterior a la compra queda a cargo del comprador.</p>
      ${p.permuta ? `<p><b>5. Equipo entregado en parte de pago.</b> El comprador declara ser el legítimo titular ${Array.isArray(p.permutaItems) && p.permutaItems.length > 1 ? 'de los equipos que entrega' : 'del equipo que entrega'} en permuta${p.permuta ? ` (${_pr(p.permuta)})` : ''}, que su procedencia es lícita, que no registra denuncia de robo, hurto o extravío, ni deuda, financiación o bloqueo con ninguna compañía, y se compromete a no denunciarlo ni pedir su bloqueo. Si su IMEI fuera bloqueado o dado de baja por causas atribuibles al comprador o a terceros vinculados a él, deberá gestionar el desbloqueo o devolver el valor que se le reconoció por ese equipo en esta operación dentro de las 72 horas de ser notificado, quedando el vendedor facultado a iniciar las acciones civiles y penales que correspondan y a entregar a las autoridades los datos e imágenes registrados en esta operación. Se hace responsable por cualquier reclamo de terceros sobre el equipo.</p>` : ''}
      <p><b>${p.permuta ? '6' : '5'}. Conformidad.</b> La firma del presente implica la aceptación del estado del equipo y de estas condiciones.</p>
    </div>
  </div>

  <div class="vfir">
    <div class="vfir-c"><div class="vfir-sp"></div><div class="ln"></div>Firma del vendedor</div>
    <div class="vfir-c"><div class="vfir-sp"></div><div class="ln"></div>Firma y aclaración del comprador${
      p.clienteNombre ? `<div class="vfir-n">${p.clienteNombre}${p.clienteDni ? ` · DNI ${p.clienteDni}` : ''}</div>` : ''
    }</div>
    ${d.qrSvgWa ? `<div class="vqr">${d.qrSvgWa}<span>Escribinos</span></div>` : ''}
  </div>

  <div class="vpie">¡Gracias por tu compra! · ${d.businessName}</div>
</div>`;
}

function _buildVentaA5(d, cuales) {
  const c = cuales || 'ambas';
  return `<!DOCTYPE html>
<html lang="es"><head><meta charset="UTF-8"><title>Venta — ${_pr(d.p.marca)} ${_pr(d.p.modelo)}</title>
<style>${_CSS_VENTA_A5}</style></head><body>
${c !== 'copia' ? _ventaA5Body(d, 'Original · cliente') : ''}
${c !== 'original' ? _ventaA5Body(d, 'Copia · negocio') : ''}
${_autofitJs(192)}
</body></html>`;
}

// formato: 'A5' (hoja, original + copia) o '80mm' (ticket térmico)
// `entregar(tipo, html, titulo)`: qué hacer con el comprobante armado. Por
// defecto se imprime; reimprimirVentaA5 lo usa para llenar la ventana que
// abrió en el toque.
// `cuales` (solo A5): 'original', 'copia' o 'ambas'. Si no se dice, pregunta
// (Alan, 11/12: que no se imprima solo al vender; elegir o no imprimir).
function printVentaTicket(stockId, extra, formato = 'A5', entregar = null, cuales = null) {
  if (formato === 'A5' && !cuales && !entregar) {
    prElegirCopias('🧾 Comprobante de venta: ¿qué imprimo?', c => printVentaTicket(stockId, extra, formato, null, c),
      { copia: 'Para el negocio (la que firma el comprador)' });
    return;
  }
  // extra: datos de la venta recién hecha (aún no sincronizados en STOCK)
  let p = (typeof STOCK !== 'undefined') ? STOCK.find(x => x.id === stockId) : null;
  if (!p && extra) p = extra;
  if (!p) { alert('Equipo no encontrado'); return; }
  if (extra) p = { ...p, ...extra };
  const businessName = (typeof window !== 'undefined' && window._DAKI_NAME) || 'TechPoint';
  const fechaVenta = p.fecha_venta ? new Date(p.fecha_venta).toLocaleDateString('es-AR', { timeZone:'America/Argentina/Buenos_Aires', day:'2-digit', month:'2-digit', year:'numeric' }) : _today();
  const horaVenta = p.fecha_venta ? new Date(p.fecha_venta).toLocaleTimeString('es-AR', { timeZone:'America/Argentina/Buenos_Aires', hour:'2-digit', minute:'2-digit' }) : '';
  let fGarantia = null;
  if (p.garantiaHasta) {
    fGarantia = new Date(p.garantiaHasta).toLocaleDateString('es-AR', { timeZone:'America/Argentina/Buenos_Aires', day:'2-digit', month:'2-digit', year:'numeric' });
  } else if (p.garantiaMeses > 0) {
    const d = new Date();
    d.setMonth(d.getMonth() + p.garantiaMeses);
    fGarantia = d.toLocaleDateString('es-AR', { timeZone:'America/Argentina/Buenos_Aires', day:'2-digit', month:'2-digit', year:'numeric' });
  }

  const cfg = (typeof getConfig === 'function') ? getConfig() : null;
  const tlfNeg = cfg?.telefonoNegocio || cfg?.tlfNegocio || '';
  let waLink = '';
  if (tlfNeg) {
    const phone = String(tlfNeg).replace(/\D/g, '');
    const msg = encodeURIComponent(`Hola! Te escribo por mi compra de ${p.marca} ${p.modelo}. Garantía:`);
    waLink = `https://wa.me/${phone}?text=${msg}`;
  }
  // QR generado en la app (qr.js), no bajado de un servicio externo
  const qrSvgWa = (waLink && typeof qrSvg === 'function') ? qrSvg(waLink, 25) : '';

  // Hoja A5: una para el cliente y otra para el negocio
  if (formato === 'A5') {
    const html = _buildVentaA5({ p, businessName, fechaVenta, horaVenta, fGarantia, qrSvgWa }, cuales);
    if (entregar) entregar('hoja', html, `Venta ${p.marca} ${p.modelo}`);
    else _imprimirTocando('hoja', html, `Venta ${p.marca} ${p.modelo}`);
    return;
  }

  const block = (label) => `
    <div class="t80">
      <div class="hdr">
        <div class="biz">${businessName}</div>
        <div class="copy-lbl">${label}</div>
        <div class="ticket-title">COMPROBANTE DE VENTA</div>
      </div>
      <div class="meta">
        <span>📅 ${fechaVenta}${horaVenta ? ' · ' + horaVenta : ''}</span>
        ${p.vendedor ? `<span>👤 ${_pr(p.vendedor)}</span>` : ''}
      </div>
      <div class="prod">
        <div class="prod-marca">📱 ${_pr(p.marca)} ${_pr(p.modelo)}</div>
        ${p.estado ? `<div class="prod-line">Condición: <b>${_pr(p.estado)}</b></div>` : ''}
        ${p.almacenamiento ? `<div class="prod-line">Almacenamiento: <b>${_pr(p.almacenamiento)}</b></div>` : ''}
        ${p.ram ? `<div class="prod-line">RAM: <b>${_pr(p.ram)}</b></div>` : ''}
        ${p.bateria ? `<div class="prod-line">🔋 Batería: <b>${p.bateria}%</b></div>` : ''}
        ${p.imei ? `<div class="prod-line">IMEI: <code>${_pr(p.imei)}</code></div>` : ''}
        ${_prNotas(p) ? `<div class="prod-line obs">📝 ${_pr(_prNotas(p))}</div>` : ''}
      </div>
      ${Array.isArray(p.articulos) && p.articulos.length ? `
        <div class="arts-box">
          <div class="arts-fila"><span>${_pr(p.marca)} ${_pr(p.modelo)}</span><b>${_prMoney(p.precio)}</b></div>
          ${p.articulos.map(a => `<div class="arts-fila"><span>${_pr(a.nombre)}${a.qty > 1 ? ' x' + a.qty : ''}</span><b>${a.regalo ? 'Sin cargo' : _prMoney((a.precioUnit || 0) * (a.qty || 1))}</b></div>`).join('')}
        </div>` : ''}
      <div class="precio-box">
        <span class="precio-lbl">${Array.isArray(p.articulos) && p.articulos.length ? 'Total' : 'Precio'}</span>
        <span class="precio-val">${_prMoney(p.precioTotal || p.precio)}</span>
      </div>
      ${p.forma_pago ? `<div class="meta"><span>💳 Forma de pago: <b>${_pr(p.forma_pago)}</b></span></div>` : ''}
      ${p.garantiaMeses > 0 ? `
        <div class="garantia-box">
          <div class="garantia-item hl">🛡️ GARANTÍA: ${p.garantiaMeses} ${p.garantiaMeses === 1 ? 'mes' : 'meses'}</div>
          ${fGarantia ? `<div class="garantia-item">Vence: <b>${fGarantia}</b></div>` : ''}
          <div class="garantia-item">Conservar este comprobante para hacer válida la garantía.</div>
          <div class="garantia-item">No cubre golpes, humedad ni mal uso.</div>
        </div>
      ` : `
        <div class="garantia-box no-warn">
          <div class="garantia-item no">⚠️ VENTA SIN GARANTÍA</div>
        </div>
      `}
      ${qrSvgWa ? `
        <div class="qr-section">
          <div style="display:flex;justify-content:center">${qrSvgWa}</div>
          <div class="qr-text">Escaneá para contactarnos por WhatsApp</div>
        </div>
      ` : ''}
      <div class="firmas">
        <div class="firma-box"><div class="firma-space"></div>Firma vendedor</div>
        <div class="firma-box"><div class="firma-space"></div>Firma cliente</div>
      </div>
      <div class="footer">¡Gracias por tu compra! · ${businessName}</div>
    </div>`;

  const css = `
    body { font-family: 'Segoe UI', Arial, sans-serif; margin:0; padding:0; color:#000; background:#fff; }
    .t80 { width: 76mm; margin: 0 auto; padding: 6mm 4mm; box-sizing: border-box; }
    .hdr { text-align: center; border-bottom: 2px solid #000; padding-bottom: 6px; margin-bottom: 8px; }
    .biz { font-size: 16px; font-weight: 800; letter-spacing: -0.02em; }
    .copy-lbl { display: inline-block; padding: 2px 8px; background: #000; color: #fff; border-radius: 4px; font-size: 9px; font-weight: 700; letter-spacing: 0.05em; margin: 4px 0; }
    .ticket-title { font-size: 11px; font-weight: 700; color: #000; margin-top: 2px; }
    .meta { display: flex; justify-content: space-between; font-size: 9px; color: #000; margin-bottom: 6px; gap: 8px; }
    .prod { border: 1px solid #000; border-radius: 4px; padding: 8px; margin-bottom: 8px; background: #fff; }
    .prod-marca { font-size: 13px; font-weight: 800; margin-bottom: 4px; color: #000; }
    .prod-line { font-size: 10px; color: #000; margin-bottom: 2px; line-height: 1.45; }
    .prod-line code { background: #000; padding: 1px 4px; border-radius: 3px; font-size: 9px; }
    .prod-line.obs { color: #000; font-style: italic; }
    .arts-box { border: 1px solid #000; border-radius: 4px; padding: 5px 8px; margin-bottom: 5px; }
    .arts-fila { display: flex; justify-content: space-between; gap: 10px; font-size: 10px; padding: 1px 0; }
    .precio-box { display: flex; justify-content: space-between; align-items: center; padding: 8px 10px; background: #000; color: #fff; border-radius: 4px; margin-bottom: 6px; }
    .precio-lbl { font-size: 10px; opacity: 0.85; }
    .precio-val { font-size: 16px; font-weight: 800; }
    .garantia-box { border: 1px solid #fff; border-radius: 4px; padding: 6px 8px; background: #fff; margin: 6px 0; }
    .garantia-box.no-warn { border-color: #000; background: #fff; }
    .garantia-item { font-size: 9px; margin-bottom: 2px; line-height: 1.4; color: #000; }
    .garantia-item.hl { font-weight: 700; font-size: 10.5px; }
    .garantia-item.no { color: #000; font-weight: 700; font-size: 10px; text-align: center; }
    .qr-section { text-align: center; margin: 8px 0; padding: 6px; border: 1px dashed #000; border-radius: 4px; }
    .qr-section img { display: block; margin: 0 auto 4px; }
    .qr-text { font-size: 8px; color: #000; }
    .firmas { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin: 12px 0 6px; }
    .firma-box { border-top: 1.5px solid #000; padding-top: 3px; font-size: 8px; color: #000; text-align: center; }
    .firma-space { height: 22px; }
    .footer { text-align: center; font-size: 9px; color: #000; border-top: 1px dashed #000; padding-top: 6px; margin-top: 8px; }
    @media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
  `;

  const html = `<!DOCTYPE html>
<html lang="es"><head><meta charset="UTF-8"><title>Venta — ${_pr(p.marca)} ${_pr(p.modelo)}</title>
<style>${css}</style></head><body>
${block('ORIGINAL — Cliente')}
<div style="page-break-after:always;height:0"></div>
${block('COPIA — Negocio')}
</body></html>`;

  if (entregar) { entregar('ticket', html, `Venta ${p.marca} ${p.modelo}`); return; }
  _openPrint(html, `Venta ${p.marca} ${p.modelo}`);
}

// ── Volver a sacar el comprobante A5 de un equipo YA vendido ──
// Alan (08/12): "después de una venta de equipo, no tengo acceso al
// comprobante de venta hoja A5". El comprobante salía una sola vez, al
// terminar la venta; si no se imprimió en ese momento (la ventana la frenó
// el navegador, se cerró sin querer, se trabó la impresora) no había por dónde
// volver a sacarlo: el equipo vendido ya no aparece en "Vender un equipo".
// Ahora se saca desde 🧾 Ventas del día. Los datos de la venta (precio
// cobrado, accesorios, pruebas, garantía…) quedan guardados en el equipo
// (`ventaComprobante`, caja.js); en las ventas de antes se arma con lo que
// tiene el equipo y el movimiento.
// Sin QZ la ventana se abre YA, en el toque, y se llena cuando llega el equipo
// de Firestore: si se abriera después de esperar, Chrome la bloquea.
function reimprimirVentaA5(stockId, extra, cuales) {
  if (!stockId) { if (typeof toast === 'function') toast('Esa venta no tiene el equipo vinculado', 'error'); return; }
  if (!cuales) { prElegirCopias('🧾 Comprobante de venta: ¿qué imprimo?', c => reimprimirVentaA5(stockId, extra, c), { copia: 'Para el negocio (la que firma el comprador)' }); return; }
  const conQz = typeof qzActivo === 'function' && qzActivo('hoja');
  const w = conQz ? null : window.open('', '_blank', 'width=520,height=720,scrollbars=yes');
  if (!conQz && !w) { alert('Habilitá los popups para imprimir.\nAjustes del navegador → Permitir popups de este sitio.'); return; }
  if (w) w.document.write('<p style="font:16px sans-serif;padding:20px">Preparando el comprobante…</p>');
  db.collection('stock').doc(stockId).get().then(snap => {
    if (!snap.exists) throw new Error('no está el equipo');
    const d = snap.data() || {};
    const p = Object.assign({ id: snap.id }, d, extra || {}, d.ventaComprobante || {});
    printVentaTicket(null, p, 'A5', (tipo, html) => {
      if (!w) { _imprimirTocando(tipo, html); return; }
      _prLlenarVentana(w, html);
    }, cuales);
  }).catch(e => {
    console.error('reimprimir comprobante:', e);
    if (w) w.close();
    if (typeof toast === 'function') toast('No pude traer el equipo (¿sin conexión?)', 'error');
  });
}

// ╔══════════════════════════════════════════════════════════════╗
// ║  RESERVA DE EQUIPO y PLAN AHORRO                             ║
// ║  ────────────────────────────────────────────────────────────║
// ║  Los dos son "el cliente dejó plata a cuenta de un equipo",   ║
// ║  así que comparten el CSS del comprobante de venta (_CSS_     ║
// ║  VENTA_A5) y solo suman lo suyo: la barra de avance del plan  ║
// ║  y la lista de pagos.                                        ║
// ╚══════════════════════════════════════════════════════════════╝
const _CSS_SENA = `
.sbar{height:5.5mm;border:1px solid #000;margin:3px 0 2px;position:relative}
.sbar-f{height:100%;background:#000}
.sbar-t{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;
        font-size:8px;font-weight:800;mix-blend-mode:difference;color:#fff}
.sgrid{display:grid;grid-template-columns:1fr 1fr 1fr;gap:4px;margin-bottom:5px}
.scaja{border:1.1px solid #000;padding:3px 6px;text-align:center}
.scaja-l{font-size:6.6px;font-weight:800;text-transform:uppercase;letter-spacing:.09em}
.scaja-v{font-size:12px;font-weight:800;margin-top:1px}
.scaja--hl{border-width:2px}
.spagos{width:100%;border-collapse:collapse;margin-bottom:5px}
.spagos th{font-size:6.6px;text-transform:uppercase;letter-spacing:.09em;border-bottom:1px solid #000;padding:2px 5px;text-align:left}
.spagos td{font-size:8.2px;border-bottom:.5px dotted #000;padding:2px 5px}
.spagos .n{text-align:right;font-weight:700;white-space:nowrap}
.spagos tr.hoy td{font-weight:800}
.sreng{width:100%;border-collapse:collapse;margin-bottom:2px}
.sreng th{font-size:6.4px;text-transform:uppercase;letter-spacing:.08em;border:.8px solid #000;padding:2px 4px;text-align:left;background:#fff}
.sreng td{font-size:8px;border:.6px solid #000;padding:0 4px;height:6.4mm;vertical-align:middle}
.sreng .n{text-align:right;white-space:nowrap}
.sreng tr.sis td{height:4.6mm;font-weight:700}
.scron{width:100%;border-collapse:collapse;margin:0 0 4px}
.scron th,.scron td{font-size:7.4px;border:.6px solid #000;padding:1.5px 4px;text-align:left}
.scron th{font-size:6.4px;text-transform:uppercase;letter-spacing:.08em}
.scron .n{text-align:right;white-space:nowrap}
.sreng tr.bl td{color:#555}
.sreng td.sist{font-size:6px;font-weight:400;text-align:center;font-style:italic}
.sreng th:last-child,.sreng td:last-child{width:22%}
/* 🔐 El código de la entrega (plan-entregas.js): grande y con espacio para escribirlo a mano */
.sreng td.cod{width:17%;font-family:Consolas,Menlo,monospace;font-size:9.5px;font-weight:800;letter-spacing:1.5px;text-align:center}
.sreng tr.bl td.cod{border-width:1.2px}
.spagos td.cod{font-family:Consolas,Menlo,monospace;font-weight:800;letter-spacing:1px}
.sreng-p{font-size:6.6px;margin-bottom:5px;text-align:center}
.slim{border:1.3px solid #000;padding:3px 7px;margin-bottom:5px;font-size:8.4px}`;

// Encabezado común de los dos comprobantes.
function _senaHd(d, titulo, sub, nro, label) {
  return `
  <div class="vhd">
    <div>
      <div class="vshop">${d.businessName.toUpperCase()}</div>
      <div class="vsub">${sub}</div>
      ${_bizLinea() ? `<div class="vbiz">${_bizLinea()}</div>` : ''}
    </div>
    <div class="vhd-r">
      <div class="vtit">${titulo}</div>
      ${nro ? `<div class="vnro">N° ${_pr(nro)}</div>` : ''}
      <div class="vcopia">${label}</div>
    </div>
  </div>`;
}

// Recuadro del cliente. Los campos vacíos no se imprimen.
function _senaCliente(c) {
  const filas = [
    c.nombre ? ['Nombre', c.nombre] : null,
    c.dni    ? ['DNI', c.dni]       : null,
    c.tlf    ? ['Teléfono', c.tlf]  : null,
  ].filter(Boolean);
  if (!filas.length) return '';
  return `<div class="vbox">
    <div class="vbox-t">Cliente</div>
    <div class="vgrid">${filas.map(([k, v]) => `<div class="vf"><span>${k}</span><b>${_pr(v)}</b></div>`).join('')}</div>
  </div>`;
}

// Recuadro del equipo. Sirve tanto para uno del stock como para uno descrito
// a mano (plan ahorro de un equipo que todavía no está).
function _senaEquipo(e) {
  const filas = [
    e.almacenamiento ? ['Almacenamiento', e.almacenamiento] : null,
    e.color ? ['Color', e.color] : null,
    e.estado ? ['Condición', e.estado] : null,
    e.bateria ? ['Batería', e.bateria + '%'] : null,
  ].filter(Boolean);
  const titulo = `${e.marca || ''} ${e.modelo || ''}`.trim();
  return `<div class="vbox">
    <div class="vbox-t">Equipo</div>
    <div class="veq">${titulo || _pr(e.descripcion)}</div>
    ${e.imei ? `<div class="vf"><span>IMEI</span><b class="vimei">${_pr(e.imei)}</b></div>` : ''}
    ${filas.length ? `<div class="vgrid">${filas.map(([k, v]) => `<div class="vf"><span>${k}</span><b>${_pr(v)}</b></div>`).join('')}</div>` : ''}
    ${titulo && e.descripcion ? `<div class="vf2"><span>Detalle:</span> ${_pr(e.descripcion)}</div>` : ''}
    ${!e.imei ? `<div class="vf2"><span>Nota:</span> el IMEI se completa al momento de la entrega.</div>` : ''}
  </div>`;
}

// Las tres cifras que importan, grandes: precio, entregado y saldo.
function _senaCifras(precio, entregado, etiquetaEntregado, etPrecio, etFalta) {
  const saldo = Math.max(0, (Number(precio) || 0) - (Number(entregado) || 0));
  return `<div class="sgrid">
    <div class="scaja"><div class="scaja-l">${etPrecio || 'Precio pactado'}</div><div class="scaja-v">${_prMoney(precio)}</div></div>
    <div class="scaja"><div class="scaja-l">${etiquetaEntregado}</div><div class="scaja-v">${_prMoney(entregado)}</div></div>
    <div class="scaja scaja--hl"><div class="scaja-l">${etFalta || 'Falta pagar'}</div><div class="scaja-v">${_prMoney(saldo)}</div></div>
  </div>`;
}

function _senaFirmas(d, nombreCliente) {
  return `
  <div class="vfir">
    <div class="vfir-c"><div class="vfir-sp"></div><div class="ln"></div>Firma del negocio</div>
    <div class="vfir-c"><div class="vfir-sp"></div><div class="ln"></div>Firma y aclaración del cliente${
      nombreCliente ? `<div class="vfir-n">${nombreCliente}</div>` : ''
    }</div>
    ${d.qrSvgWa ? `<div class="vqr">${d.qrSvgWa}<span>Escribinos</span></div>` : ''}
  </div>`;
}

// ── RESERVA ───────────────────────────────────────────────────
function _reservaBody(d, label) {
  const r = d.r;
  return `
<div class="tk">
  ${_senaHd(d, 'COMPROBANTE DE RESERVA', 'Venta de equipos · servicio técnico', r.nro, label)}

  <div class="vmeta">
    <span><b>Fecha:</b> ${d.fecha}</span>
    ${r.vendedor ? `<span><b>Atendió:</b> ${_pr(r.vendedor)}</span>` : ''}
  </div>

  ${_senaCliente(r.cliente || {})}
  ${_senaEquipo(r.equipo || {})}
  ${_senaCifras(r.precio, r.sena, 'Seña entregada')}

  <div class="slim">
    <b>EQUIPO RESERVADO HASTA EL ${d.fechaLimite || '____ / ____ / ______'}.</b>
    Hasta esa fecha el equipo queda separado y el precio no cambia.
  </div>

  <div class="vcond">
    <div class="vbox-t">Condiciones de la reserva</div>
    <div class="vcond-c">
      <p><b>1. Qué es esta seña.</b> El importe entregado se imputa íntegramente al precio del equipo detallado, que queda separado y fuera de la venta al público hasta la fecha indicada.</p>
      <p><b>2. Precio.</b> El precio pactado se mantiene sin variación hasta la fecha límite de la reserva, cualquiera sea la variación de precios en ese lapso.</p>
      <p><b>3. Vencimiento.</b> Pasada la fecha límite sin que el cliente retire el equipo ni acuerde una prórroga, el equipo vuelve a estar disponible para la venta y el precio deja de estar congelado.</p>
      <p><b>4. Si el cliente desiste.</b> El importe entregado no se devuelve en efectivo: queda acreditado a favor del cliente para aplicarlo a otra compra o servicio en el local, presentando este comprobante.</p>
      <p><b>5. Entrega.</b> Se realiza contra la cancelación total del saldo y la firma del comprobante de venta, donde constan la garantía y el estado del equipo.</p>
      <p><b>6. Conformidad.</b> La firma del presente implica la aceptación de estas condiciones.</p>
    </div>
  </div>

  ${_senaFirmas(d, (r.cliente || {}).nombre)}
  <div class="vpie">Guardá este comprobante: es lo que acredita la seña · ${d.businessName}</div>
</div>`;
}

// datos: { nro, cliente:{nombre,dni,tlf}, equipo:{...}, precio, sena,
//          fechaLimite (ISO o yyyy-mm-dd), vendedor }
function printReserva(datos) {
  const d = _senaDatos(datos);
  d.r = datos;
  d.fechaLimite = datos.fechaLimite ? _prDate(String(datos.fechaLimite).slice(0, 10)) : null;
  // Como las demás hojas A5: con QZ (o desde el celu, a la impresora de la
  // caja) sale directo; si no, el diálogo. Antes abría siempre una ventana
  // aparte, y en el iPhone quedaba trabada (ver _openPrint).
  _imprimirTocando('hoja', `<!DOCTYPE html>
<html lang="es"><head><meta charset="UTF-8"><title>Reserva — ${_pr((datos.equipo || {}).modelo)}</title>
<style>${_CSS_VENTA_A5}${_CSS_SENA}</style></head><body>
${_reservaBody(d, 'Original · cliente')}
${_reservaBody(d, 'Copia · negocio')}
${_autofitJs(192)}
</body></html>`, 'Reserva');
}

// ── PLAN AHORRO ───────────────────────────────────────────────
// Antes se imprimía en CADA pago (las dos hojas). Ahora (Alan, 11/12) el
// ORIGINAL del cliente es una libreta: trae los pagos que ya están en el
// sistema y RENGLONES EN BLANCO para anotar a mano cada entrega nueva (fecha,
// importe, cuánto lleva, cuánto falta, firma del local). Así no hace falta
// imprimir una hoja por pago: se anota en su papel y en el sistema queda
// registrado igual (plan.pagos). La copia del negocio sigue con el detalle.
// Mínimo de renglones del original (sistema + en blanco) y en blanco seguro.
const PLAN_RENGLONES = 12, PLAN_EN_BLANCO_MIN = 4;

function _planRenglonesHtml(p) {
  const pagos = Array.isArray(p.pagos) ? p.pagos : [];
  const ya = p.modalidad === 'llevaYa';   // 🤝 plan en cuotas: va el cronograma arriba, entra menos
  const total = Number(p.precioPactado) || 0;
  // Con un plan largo no entran todos: los de antes van en un renglón
  // ("pagos 1 a 6"), y se muestran los últimos.
  const muestra = 8;
  const ocultos = Math.max(0, pagos.length - muestra);
  let lleva = 0;
  const filas = [];
  if (ocultos) {
    const antes = pagos.slice(0, ocultos).reduce((s, x) => s + (Number(x.monto) || 0), 0);
    lleva += antes;
    filas.push(`<tr class="sis"><td>1–${ocultos}</td><td>—</td><td class="n">${_prMoney(antes)}</td><td class="n">${_prMoney(lleva)}</td><td class="n">${_prMoney(Math.max(0, total - lleva))}</td><td class="cod">—</td><td class="sist">en sistema</td></tr>`);
  }
  pagos.slice(ocultos).forEach((x, i) => {
    lleva += Number(x.monto) || 0;
    filas.push(`<tr class="sis"><td>${ocultos + i + 1}</td><td>${_prDate(String(x.fecha || '').slice(0, 10))}</td><td class="n">${_prMoney(x.monto)}</td><td class="n">${_prMoney(lleva)}</td><td class="n">${_prMoney(Math.max(0, total - lleva))}</td><td class="cod">${_pr(x.codigo || '—')}</td><td class="sist">en sistema</td></tr>`);
  });
  const cuotasN = Array.isArray(p.cuotas) ? p.cuotas.length : 0;
  const blancos = ya ? Math.max(PLAN_EN_BLANCO_MIN, Math.min(PLAN_RENGLONES - 3, cuotasN + 2) - filas.length)
                     : Math.max(PLAN_EN_BLANCO_MIN, PLAN_RENGLONES - filas.length);
  const desde = pagos.length + 1;
  for (let i = 0; i < blancos; i++) {
    filas.push(`<tr class="bl"><td>${desde + i}</td><td>____/____/______</td><td class="n">$</td><td class="n">$</td><td class="n">$</td><td class="cod"></td><td></td></tr>`);
  }
  return `<table class="sreng">
    <tr><th>N°</th><th>Fecha</th><th class="n">${ya ? 'Pagó' : 'Entrega'}</th><th class="n">Lleva</th><th class="n">${ya ? 'Debe' : 'Falta'}</th><th>Código</th><th>Firma del local</th></tr>
    ${filas.join('')}
  </table>
  <div class="sreng-p"><b>Cada entrega lleva el CÓDIGO que da el sistema del local en el momento del pago.</b> Un renglón sin código, o con un código que no es del sistema, no es válido.</div>`;
}

// 🤝 Plan en cuotas (plan-cuotas.js): el cronograma de cuotas con su vencimiento
function _planCronogramaHtml(p) {
  const cuotas = Array.isArray(p.cuotas) ? p.cuotas : [];
  if (!cuotas.length) return '';
  const f = iso => String(iso || '').slice(0, 10).split('-').reverse().join('/');
  return `<table class="scron">
    <tr><th>Cuota</th><th>Vence</th><th class="n">Importe</th><th>Cuota</th><th>Vence</th><th class="n">Importe</th></tr>
    ${Array.from({ length: Math.ceil(cuotas.length / 2) }, (_, i) => {
      const a = cuotas[i * 2], b = cuotas[i * 2 + 1];
      const td = c => c ? `<td>${c.n}</td><td>${f(c.vence)}</td><td class="n">${_prMoney(c.monto)}</td>` : '<td></td><td></td><td></td>';
      return `<tr>${td(a)}${td(b)}</tr>`;
    }).join('')}
  </table>`;
}

function _planBody(d, label, copia) {
  const esCliente = copia === 'cliente';
  const p = d.p;
  if (p.modalidad === 'llevaYa') return _planCuotasBody(d, label, copia);
  const pagos = Array.isArray(p.pagos) ? p.pagos : [];
  const total = Number(p.precioPactado) || 0;
  const acum  = Number(p.pagado) || 0;
  const pct   = total > 0 ? Math.min(100, Math.round(acum * 100 / total)) : 0;
  // Solo los últimos 8: con un plan largo la hoja no da, y lo que importa es
  // el acumulado (que va arriba, en grande).
  const ultimos = pagos.slice(-8);
  const ocultos = pagos.length - ultimos.length;

  return `
<div class="tk">
  ${_senaHd(d, 'PLAN AHORRO', 'Venta de equipos · servicio técnico', p.nro, label)}

  <div class="vmeta">
    <span><b>Fecha:</b> ${d.fecha}</span>
    <span><b>Pago N°:</b> ${pagos.length}</span>
    ${p.vendedor ? `<span><b>Atendió:</b> ${_pr(p.vendedor)}</span>` : ''}
  </div>

  ${_senaCliente(p.cliente || {})}
  ${_senaEquipo(p.equipo || {})}

  ${d.pagoHoy > 0 ? `<div class="slim"><b>ENTREGA DE HOY: ${_prMoney(d.pagoHoy)}</b>${
    d.metodoHoy ? ` · ${_pr(d.metodoHoy)}` : ''}</div>` : ''}

  ${_senaCifras(total, acum, 'Lleva entregado')}

  <div class="sbar">
    <div class="sbar-f" style="width:${pct}%"></div>
    <div class="sbar-t">${pct}% del plan</div>
  </div>

  ${esCliente ? _planRenglonesHtml(p) : ''}
  ${!esCliente && ultimos.length ? `
  <table class="spagos">
    <tr><th>Pago</th><th>Fecha</th><th>Forma</th><th>Código</th><th class="n">Importe</th></tr>
    ${ocultos > 0 ? `<tr><td colspan="5" style="font-size:7px">… ${ocultos} pago${ocultos === 1 ? '' : 's'} anterior${ocultos === 1 ? '' : 'es'} por ${_prMoney(acum - ultimos.reduce((s, x) => s + (Number(x.monto) || 0), 0))}</td></tr>` : ''}
    ${ultimos.map((x, i) => `<tr class="${i === ultimos.length - 1 ? 'hoy' : ''}">
      <td>${ocultos + i + 1}</td>
      <td>${_prDate(String(x.fecha || '').slice(0, 10))}</td>
      <td>${_pr(x.metodo)}</td>
      <td class="cod">${_pr(x.codigo || '—')}</td>
      <td class="n">${_prMoney(x.monto)}</td>
    </tr>`).join('')}
  </table>` : ''}

  <div class="slim">
    <b>PRECIO CONGELADO HASTA EL ${d.fechaLimite || '____ / ____ / ______'}.</b>
    Completando el plan antes de esa fecha, el equipo se entrega al precio pactado arriba.
  </div>

  <div class="vcond">
    <div class="vbox-t">Condiciones del plan</div>
    <div class="vcond-c">
      <p><b>1. Qué es este plan.</b> El cliente entrega importes a cuenta del equipo detallado. Cada entrega se registra en el sistema del local y en este comprobante, con el código que el sistema genera en ese momento, y se acumula hasta cubrir el precio pactado. Vale lo registrado en el sistema: una entrega anotada sin su código no se reconoce.</p>
      <p><b>2. Precio congelado.</b> El precio indicado se mantiene sin variación hasta la fecha límite, cualquiera sea la variación de precios en ese lapso. Completado el total dentro del plazo, el equipo se entrega a ese precio.</p>
      <p><b>3. Si se pasa el plazo.</b> Vencida la fecha límite sin haber completado el total, lo entregado conserva su valor en pesos y se aplica al precio vigente del equipo al momento de la entrega.</p>
      <p><b>4. Si el cliente desiste.</b> Los importes entregados no se devuelven en efectivo: quedan acreditados a su favor para aplicarlos a otra compra o servicio en el local, presentando este comprobante.</p>
      <p><b>5. Disponibilidad.</b> Cuando el equipo está en stock, queda separado y fuera de la venta al público mientras el plan esté vigente. Si se trata de un equipo a pedido, se encarga al completarse el plan.</p>
      <p><b>6. Entrega.</b> Se realiza contra la cancelación total y la firma del comprobante de venta, donde constan la garantía y el estado del equipo.</p>
      <p><b>7. Conformidad.</b> La firma del presente implica la aceptación de estas condiciones.</p>
    </div>
  </div>

  ${_senaFirmas(d, (p.cliente || {}).nombre)}
  <div class="vpie">${esCliente ? 'Traé este comprobante en cada pago para anotar la entrega' : 'Detalle de pagos según el sistema'} · ${d.businessName}</div>
</div>`;
}

// 🤝 La hoja del plan en cuotas: el equipo ya se lo llevó, queda debiendo.
// Misma libreta con códigos que el plan ahorro, más el cronograma y unas
// condiciones de reconocimiento de deuda (las firma el cliente).
function _planCuotasBody(d, label, copia) {
  const esCliente = copia === 'cliente';
  const p = d.p;
  const pagos = Array.isArray(p.pagos) ? p.pagos : [];
  const total = Number(p.precioPactado) || 0;
  const acum  = Number(p.pagado) || 0;
  const pct   = total > 0 ? Math.min(100, Math.round(acum * 100 / total)) : 0;
  const ultimos = pagos.slice(-8);
  const entregado = p.entregadoEn ? _prDate(String(p.entregadoEn).slice(0, 10)) : d.fecha;
  return `
<div class="tk">
  ${_senaHd(d, 'PLAN EN CUOTAS', 'Venta de equipos · servicio técnico', p.nro, label)}

  <div class="vmeta">
    <span><b>Fecha:</b> ${d.fecha}</span>
    <span><b>Equipo entregado:</b> ${entregado}</span>
    ${p.vendedor ? `<span><b>Atendió:</b> ${_pr(p.vendedor)}</span>` : ''}
  </div>

  ${_senaCliente(p.cliente || {})}
  ${_senaEquipo(p.equipo || {})}

  ${d.pagoHoy > 0 ? `<div class="slim"><b>PAGO DE HOY: ${_prMoney(d.pagoHoy)}</b>${d.metodoHoy ? ` · ${_pr(d.metodoHoy)}` : ''}</div>` : ''}

  ${_senaCifras(total, acum, 'Pagado', 'Precio final', 'Saldo adeudado')}

  <div class="sbar">
    <div class="sbar-f" style="width:${pct}%"></div>
    <div class="sbar-t">${pct}% pagado</div>
  </div>

  <div class="vbox-t" style="margin:2px 0">Cuotas (anticipo ${_prMoney(p.anticipo || 0)})</div>
  ${_planCronogramaHtml(p)}

  ${esCliente ? _planRenglonesHtml(p) : ultimos.length ? `
  <table class="spagos">
    <tr><th>Pago</th><th>Fecha</th><th>Forma</th><th>Código</th><th class="n">Importe</th></tr>
    ${ultimos.map((x, i) => `<tr class="${i === ultimos.length - 1 ? 'hoy' : ''}">
      <td>${pagos.length - ultimos.length + i + 1}</td>
      <td>${_prDate(String(x.fecha || '').slice(0, 10))}</td>
      <td>${_pr(x.metodo)}</td>
      <td class="cod">${_pr(x.codigo || '—')}</td>
      <td class="n">${_prMoney(x.monto)}</td>
    </tr>`).join('')}
  </table>` : ''}

  <div class="vcond">
    <div class="vbox-t">Condiciones</div>
    <div class="vcond-c">
      <p><b>1. Entrega y saldo.</b> En la fecha indicada el cliente recibe el equipo detallado. Del precio final abonó el anticipo y reconoce adeudar el saldo indicado arriba, que se compromete a pagar en las cuotas y fechas de este cronograma.</p>
      <p><b>2. Pagos.</b> Cada pago se registra en el sistema del local y en este comprobante, con el código que el sistema genera en ese momento. Vale lo registrado en el sistema: un pago anotado sin su código no se reconoce. Se pueden adelantar cuotas.</p>
      <p><b>3. Precio fijo.</b> El saldo no varía por cambios de precio posteriores, siempre que las cuotas se paguen en término.</p>
      <p><b>4. Atrasos.</b> Si una cuota no se paga a su vencimiento, el local se comunicará con el cliente al teléfono informado para regularizarla.</p>
      <p><b>5. Garantía.</b> Corre desde la entrega del equipo, según el comprobante de venta.</p>
      <p><b>6. Conformidad.</b> La firma del presente implica la aceptación de estas condiciones y del saldo adeudado.</p>
    </div>
  </div>

  ${_senaFirmas(d, (p.cliente || {}).nombre)}
  <div class="vpie">${esCliente ? 'Traé este comprobante en cada pago para anotarlo' : 'Detalle de pagos según el sistema'} · ${d.businessName}</div>
</div>`;
}

// plan: el documento del plan (con `pagos` ya incluyendo el de hoy)
// pagoHoy / metodoHoy: lo que se acaba de entregar (0 = solo reimprimir)
// cuales: 'original' | 'copia' | 'ambas'; si no se dice, pregunta (con
// "No imprimir": si el cliente trae su libreta, se anota a mano y listo).
function printPlanAhorro(plan, pagoHoy, metodoHoy, cuales) {
  if (!cuales) {
    // 🤝 En cuotas la copia del negocio es la que FIRMA el cliente (reconoce lo que debe)
    const ya = plan && plan.modalidad === 'llevaYa';
    prElegirCopias(ya ? '🤝 Plan en cuotas: ¿qué imprimo?' : '🧾 Plan ahorro: ¿qué imprimo?', c => printPlanAhorro(plan, pagoHoy, metodoHoy, c),
      ya ? { original: 'Para el cliente: cronograma y renglones para anotar cada pago', copia: 'Para el negocio: la firma el cliente (reconoce el saldo)' }
         : { original: 'Para el cliente, con renglones para anotar las entregas', copia: 'Para el negocio, con el detalle del sistema' });
    return;
  }
  const d = _senaDatos(plan);
  d.p = plan;
  d.pagoHoy = Number(pagoHoy) || 0;
  d.metodoHoy = metodoHoy || '';
  d.fechaLimite = plan.fechaLimite ? _prDate(String(plan.fechaLimite).slice(0, 10)) : null;
  // Alan (24/12, iPhone): "no me deja imprimir nada después de darle a
  // imprimir la boleta". Esto abría SIEMPRE una ventana aparte (_openPrint):
  // desde el celu no iba a la impresora de la caja como las otras hojas, y en
  // el iPhone la ventana quedaba sin botón para imprimir ni para volver.
  _imprimirTocando('hoja', `<!DOCTYPE html>
<html lang="es"><head><meta charset="UTF-8"><title>${plan.modalidad === 'llevaYa' ? 'Plan en cuotas' : 'Plan ahorro'} — ${_pr((plan.equipo || {}).modelo)}</title>
<style>${_CSS_VENTA_A5}${_CSS_SENA}</style></head><body>
${cuales !== 'copia' ? _planBody(d, 'Original · cliente', 'cliente') : ''}
${cuales !== 'original' ? _planBody(d, 'Copia · negocio', 'negocio') : ''}
${_autofitJs(192)}
</body></html>`, plan.modalidad === 'llevaYa' ? 'Plan en cuotas' : 'Plan ahorro');
}

// Datos comunes: nombre del negocio, fecha y QR de WhatsApp.
function _senaDatos() {
  const businessName = (typeof window !== 'undefined' && window._DAKI_NAME) || 'TechPoint';
  const cfg = (typeof getConfig === 'function') ? getConfig() : null;
  const tlfNeg = cfg?.telefonoNegocio || cfg?.tlfNegocio
              || (typeof BIZ_DATA !== 'undefined' && BIZ_DATA ? BIZ_DATA.tel : '');
  let qrSvgWa = '';
  if (tlfNeg && typeof qrSvg === 'function') {
    const link = `https://wa.me/${String(tlfNeg).replace(/\D/g, '')}`;
    qrSvgWa = qrSvg(link, 25);
  }
  return { businessName, fecha: _today(), qrSvgWa };
}

const _CL_LABELS = {
  pantalla:'Pantalla', tactil:'Táctil', pixels:'Píxeles', cam_trasera:'Cám. trasera',
  cam_delantera:'Cám. frontal', botones:'Botones', altavoz:'Altavoz', microfono:'Micrófono',
  wifi:'WiFi', bluetooth:'Bluetooth', carga:'Puerto carga', bateria:'Batería',
};

// Checklist de recepción en grilla compacta (✓ ok · ✗ falla · – sin probar)
function _clA5(rep) {
  const cl = rep.checklist;
  if (!cl || typeof cl !== 'object') return '';
  const items = Object.keys(_CL_LABELS).filter(k => cl[k]);
  if (!items.length) return '';
  const cells = items.map(k => {
    const v = cl[k];
    const mark = v === 'ok' ? '✓' : v === 'falla' ? '✗' : '–';
    return `<span class="cl"><b class="${v === 'falla' ? 'x' : ''}">${mark}</b>${_CL_LABELS[k]}</span>`;
  }).join('');
  return `<div class="box"><div class="box-t">Estado al recibir el equipo</div><div class="clgrid">${cells}</div></div>`;
}

// Las reparaciones a hacer, en la boleta.
// Con una sola sale como siempre (una línea). Con varias sale el detalle con
// el precio de cada una: el cliente firma sabiendo qué se le va a hacer y
// cuánto vale cada cosa.
// Las órdenes viejas no tienen `arreglos`, solo el texto `arreglo`: caen en el
// mismo camino de una línea y se imprimen igual que antes.
function _arreglosA5(rep) {
  const lista = Array.isArray(rep.arreglos) ? rep.arreglos.filter(a => a && a.texto) : [];
  if (lista.length < 2) return `<div class="desc">${_pr(rep.arreglo)}</div>`;
  const conPrecio = lista.filter(a => Number(a.precio) > 0).length;
  const filas = lista.map(a => `<div class="arr">
      <span>• ${a.texto}</span>
      ${Number(a.precio) > 0 ? `<b>${_prMoney(a.precio)}</b>` : '<b>—</b>'}
    </div>`).join('');
  const total = lista.reduce((s, a) => s + (Number(a.precio) || 0), 0);
  return `<div class="arrs">${filas}${
    conPrecio > 1 ? `<div class="arr arr-tot"><span>Total</span><b>${_prMoney(total)}</b></div>` : ''
  }</div>`;
}

// DOS HOJAS (Alan, 11/12): antes salía una sola, "Comprobante del cliente",
// con los lugares para firmar al dejar y al retirar el equipo. Pero esa hoja
// se la llevaba el cliente, así que el local no se quedaba con nada firmado:
// ni la conformidad con el estado del equipo y las condiciones (lo que
// respalda un reclamo o un equipo abandonado) ni el "recibí conforme".
// Mandarle la boleta por WhatsApp no alcanza: muchos dejan su único celular.
//   copia 'cliente' → ORIGINAL que se lleva el cliente: firma el local
//                      ("recibido por") y al entregar se le anota la fecha y
//                      hasta cuándo tiene garantía.
//   copia 'local'   → la que firma el cliente al dejarlo y al retirarlo, y
//                      queda en el local.
// Las condiciones van en las dos: el cliente firma que las acepta.
function _a5Body(rep, label, copia) {
  const esLocal = copia === 'local';
  const shop  = (window._DAKI_NAME || 'TechPoint').toUpperCase();
  const saldo = _prSaldo(rep);
  const accs  = _prAccs(rep.accesorios);
  // El patrón de desbloqueo NO se imprime. La boleta se la lleva el cliente y
  // además queda dando vueltas por el mostrador: es la llave del teléfono en
  // papel. El técnico lo ve dibujado en la ficha de la app.
  // El QR va DENTRO del recuadro de firmas: aprovecha el alto que ese bloque ya
  // ocupa, así no le suma milímetros a la hoja (el A5 entra justo).
  // (la copia del local no lo lleva: el que sigue la reparación es el cliente)
  const qrSvgSeg = (!esLocal && typeof qrSeguimientoSvg === 'function') ? qrSeguimientoSvg(rep, 25) : '';

  return `
<div class="tk">
  <div class="hd">
    <div>
      <div class="shop">${shop}</div>
      <div class="sub">Servicio técnico de celulares</div>
      ${_bizLinea() ? `<div class="biz">${_bizLinea()}</div>` : ''}
    </div>
    <div class="hd-r">
      <div class="orden">ORDEN N° ${_pr(rep.nOrden)}</div>
      <div class="copia${esLocal ? ' copia--local' : ''}">${label}</div>
    </div>
  </div>

  <div class="meta">
    <span><b>Ingreso:</b> ${_prDate(rep.fechaIngreso)}</span>
    ${rep.fechaEstimada ? `<span><b>Entrega est.:</b> ${_prDate(rep.fechaEstimada)}</span>` : ''}
    <span><b>Recibió:</b> ${_pr(rep.tecnico)}</span>
  </div>

  <div class="g2">
    <div class="box">
      <div class="box-t">Cliente</div>
      <div class="f"><span>Nombre</span><b>${_pr(rep.nombre)}</b></div>
      <div class="f"><span>Teléfono</span><b>${_pr(rep.tlf)}</b></div>
      ${rep.dni ? `<div class="f"><span>DNI</span><b>${rep.dni}</b></div>` : ''}
    </div>
    <div class="box">
      <div class="box-t">Equipo</div>
      <div class="f"><span>Marca</span><b>${_pr(rep.marca)}</b></div>
      <div class="f"><span>Modelo</span><b>${_pr(rep.modelo)}</b></div>
      ${rep.imei ? `<div class="f"><span>IMEI</span><b class="mono">${rep.imei}</b></div>` : ''}
      ${/* La clave NO se imprime: la boleta queda en el mostrador y se la lleva
            el cliente. El técnico la ve en la ficha de la app. */ ''}
    </div>
  </div>

  <div class="box">
    <div class="box-t">Trabajo a realizar</div>
    ${/* La falla que declaró el cliente va antes que el arreglo: deja por
          escrito con qué problema entró el equipo, que es lo que después se
          discute si hay reclamo. */ ''}
    ${rep.falla ? `<div class="f2"><span>Falla declarada:</span> ${rep.falla}</div>` : ''}
    ${_arreglosA5(rep)}
    ${rep.condicion ? `<div class="f2"><span>Condición estética al ingreso:</span> ${rep.condicion}</div>` : ''}
  </div>

  ${_clA5(rep)}
  ${_verifHtml(rep)}
  ${_importanteHtml()}

  ${(accs || rep.observaciones) ? `<div class="box">
    ${accs ? `<div class="f2"><span>Accesorios entregados:</span> ${accs}</div>` : ''}
    ${rep.observaciones ? `<div class="f2"><span>Observaciones:</span> ${rep.observaciones}</div>` : ''}
  </div>` : ''}

  <table class="tot">
    ${rep.presupuesto ? `<tr><td>Presupuesto</td><td class="a">${_prMoney(rep.presupuesto)}</td></tr>` : ''}
    <tr><td>Seña / Anticipo</td><td class="a">${_prMoney(rep.sena)}</td></tr>
    <tr class="hl"><td>TOTAL</td><td class="a">${_prMoney(rep.monto)}</td></tr>
    <tr class="hl"><td>SALDO A PAGAR AL RETIRAR</td><td class="a">${_prMoney(saldo)}</td></tr>
  </table>

  ${/* Antes acá decía "GARANTÍA N DÍAS — válida hasta <fecha>", con la fecha
        contada desde el día que se IMPRIMÍA (el del ingreso). Pero la garantía
        corre desde la ENTREGA (lo dicen las condiciones): si la reparación
        tardaba dos semanas, la fecha quedaba corrida, y además la hoja decía la
        garantía dos veces con fechas distintas. Ahora va una sola vez, en el
        recuadro de la entrega, con la fecha de entrega real. */ ''}
  ${_condicionesHtml(rep)}

  ${esLocal ? `<div class="fir-box">
    <div class="fir-t">Conformidad del cliente al dejar el equipo</div>
    <div class="fir-txt">Declaro que los datos y el estado del equipo son los descritos, y acepto las condiciones del servicio detalladas arriba.</div>
    <div class="fir-g">
      <div class="fir-c"><div class="fir-sp"></div><div class="ln"></div>Firma del cliente</div>
      <div class="fir-c"><div class="fir-sp"></div><div class="ln"></div>Aclaración</div>
      <div class="fir-c"><div class="fir-sp"></div><div class="ln"></div>Recibió por ${_prEsc(shop === 'TECHPOINT' ? 'TechPoint' : shop)}</div>
    </div>
  </div>` : `<div class="fir-box">
    <div class="fir-t">Recibimos tu equipo</div>
    <div class="fir-txt">El equipo quedó en ${_prEsc(shop === 'TECHPOINT' ? 'TechPoint' : shop)} en el estado descrito. <b>Guardá este comprobante:</b> lo necesitás para retirarlo y para la garantía.</div>
    <div class="fir-g fir-g--cli${qrSvgSeg ? ' fir-g--qr' : ''}">
      <div class="fir-c"><div class="fir-sp"></div><div class="ln"></div>Firma · recibió por ${_prEsc(shop === 'TECHPOINT' ? 'TechPoint' : shop)}</div>
      ${qrSvgSeg ? `<div class="fir-qr">${qrSvgSeg}<span>Seguí tu reparación</span></div>` : ''}
    </div>
  </div>`}

  ${esLocal ? _entregaHtml(rep) : _entregaClienteHtml(rep)}
</div>`;
}

const _CSS_A5 = `
*{margin:0;padding:0;box-sizing:border-box}
@page{size:A5 portrait;margin:7mm}
body{font-family:-apple-system,'Segoe UI',Arial,sans-serif;font-size:8.4px;line-height:1.32;color:#000;background:#fff}
/* El corte va ENTRE comprobantes, nunca después del último. Antes esto era
   page-break-after:always + :last-child, pero al agregar el script de
   auto-ajuste al final del body el último .tk dejó de ser :last-child y salía
   una segunda hoja en blanco. */
.tk{page-break-after:auto}
.tk + .tk{page-break-before:always}
.hd{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:1.6px solid #000;padding-bottom:3px;margin-bottom:4px}
.shop{font-size:16px;font-weight:800;letter-spacing:-.4px}
.sub{font-size:7.4px;text-transform:uppercase;letter-spacing:.09em}
.hd-r{text-align:right}
.orden{font-size:12.5px;font-weight:800;border:1.4px solid #000;padding:1px 6px;display:inline-block}
.copia{font-size:7.4px;text-transform:uppercase;letter-spacing:.14em;margin-top:2px;font-weight:700}
.meta{display:flex;gap:10px;flex-wrap:wrap;font-size:7.8px;border-bottom:.6px solid #000;padding-bottom:3px;margin-bottom:4px}
.g2{display:grid;grid-template-columns:1fr 1fr;gap:4px;margin-bottom:4px}
.box{border:.7px solid #000;padding:3px 6px;margin-bottom:4px}
.box-t{font-size:6.8px;font-weight:800;text-transform:uppercase;letter-spacing:.11em;border-bottom:.5px solid #000;padding-bottom:1.5px;margin-bottom:2.5px}
.f{display:flex;justify-content:space-between;gap:6px}
.f span{white-space:nowrap}
.f b{font-weight:700;text-align:right;word-break:break-word}
.f2{margin-top:1.5px}
.f2 span{font-weight:700}
.mono{font-family:'Courier New',monospace;font-size:8px;letter-spacing:-.2px}
.desc{white-space:pre-wrap;word-break:break-word;font-weight:700;min-height:11px}
.arrs{margin-top:1px}
.arr{display:flex;justify-content:space-between;gap:6px;font-weight:700}
.arr span{word-break:break-word}
.arr b{white-space:nowrap}
.arr-tot{border-top:.5px solid #000;margin-top:1.5px;padding-top:1.5px}
.clgrid{display:grid;grid-template-columns:repeat(4,1fr);gap:1px 6px}
.cl{font-size:7.4px;white-space:nowrap}
.cl b{display:inline-block;width:8px;font-weight:800}
.cl b.x{text-decoration:none}
.tot{width:100%;border-collapse:collapse;margin-bottom:4px}
.tot td{border:.7px solid #000;padding:1.8px 6px}
.tot .a{text-align:right;font-weight:700;width:34%}
.tot .hl td{font-weight:800;font-size:9.6px;border-width:1.4px}
.gar{border:1.2px solid #000;padding:2.5px 6px;margin-bottom:4px;font-size:7.8px}
.biz{font-size:8.4px;font-weight:600;margin-top:1.5px}
.fir-box{border:1.2px solid #000;padding:3px 6px;margin-bottom:4px}
.fir-t{font-size:6.8px;font-weight:800;text-transform:uppercase;letter-spacing:.11em;border-bottom:.5px solid #000;padding-bottom:1.5px;margin-bottom:2px}
.fir-txt{font-size:6.4px;margin-bottom:2px}
.fir-g{display:grid;grid-template-columns:1.2fr 1fr 1fr;gap:12px;font-size:6.6px;text-align:center}
.fir-g--qr{grid-template-columns:1fr 1fr 1fr auto;gap:7px;align-items:end}
.fir-sp{height:15mm}
.fir-g--qr .fir-sp{height:11mm}
.fir-g .ln{border-top:.8px solid #000;margin-bottom:1.5px}
.fir-g--cli{grid-template-columns:1fr}
.fir-g--cli.fir-g--qr{grid-template-columns:1fr auto;gap:14mm}
.copia--local{border:1px solid #000;padding:.5px 4px;display:table;margin-left:auto}
.fir-qr{text-align:center;line-height:1.1}
.fir-qr svg{width:19mm;height:19mm;display:block;margin:0 auto}
.fir-qr span{font-size:5.6px;font-weight:700;display:block;margin-top:.5px}
/* En pantalla, la hoja se mide igual que en la impresora (A5 menos 7mm de
   margen), para que el auto-ajuste calcule bien antes de imprimir. */
@media screen{body{width:134mm;margin:0 auto}}
@media print{body{-webkit-print-color-adjust:economy;print-color-adjust:economy}}`;

// Auto-ajuste a UNA hoja.
// El comprobante tiene bloques de largo variable (condición del equipo,
// observaciones, checklist, patrón), así que con datos cargados se pasaba de
// página y el segundo pliego salía casi vacío. Esto mide el alto real y encoge
// el comprobante lo justo para que entre, sin sacar contenido ni cortar nada.
// `altoMm` = alto útil de la hoja (tamaño menos los márgenes de @page).
function _autofitJs(altoMm) {
  // Alan (15/12): "cuando pongo que me imprima la original, a veces solo
  // imprime la mitad" (la boleta salía cortada abajo). Antes se achicaba de a
  // poco y se MEDÍA CON EL ZOOM PUESTO (offsetHeight × zoom). Cómo mide Chrome
  // un elemento con zoom cambió entre versiones: en algunas la cuenta daba que
  // entraba cuando no entraba. Pasaba sobre todo en el ORIGINAL, que es el que
  // lleva el QR: al achicar la hoja se agranda el QR, y esa comprobación era la
  // que fallaba. Ahora todo se mide SIN zoom (a tamaño real, donde todas las
  // versiones dan lo mismo), se calcula el zoom de una vez y se pone al final.
  return `<script>(function(){
  var MM = 96/25.4, MAX = ${altoMm}*MM, MIN = 0.6;
  var tk = document.querySelectorAll('.tk, .pg');
  for (var i = 0; i < tk.length; i++) {
    var el = tk[i];
    el.style.zoom = '';
    var alto = el.offsetHeight;                       // tamaño real, sin zoom
    var s = alto > MAX ? Math.max(MIN, Math.floor(MAX / alto * 1000) / 1000) : 1;
    // El QR se achicaría junto con todo y dejaría de leerse: se lo agranda para
    // compensar, y solo se deja si con eso la hoja sigue entrando.
    if (s < 1) {
      var qr = el.querySelector('.fir-qr svg');
      if (qr) {
        var previo = qr.style.width;
        qr.style.width = qr.style.height = (19/s) + 'mm';
        var s2 = Math.max(MIN, Math.floor(MAX / el.offsetHeight * 1000) / 1000);
        if (el.offsetHeight * s2 > MAX + 0.5 || s2 < s - 0.03) {
          qr.style.width = qr.style.height = previo || '19mm';   // no entra (o achica de más): como estaba
        } else s = s2;
      }
    }
    el.setAttribute('data-alto-mm', (el.offsetHeight * s / MM).toFixed(1));   // (medido antes del zoom)
    if (s < 1) el.style.zoom = s;
  }
})();<\/script>`;
}

// `cuales`: 'original' (la del cliente), 'copia' (la del local) o 'ambas'
// (lo que sale si no se dice nada). `true` = 'original', como antes.
function _buildA5(rep, cuales) {
  const c = cuales === true ? 'original' : (cuales || 'ambas');
  return `<!DOCTYPE html>
<html lang="es"><head><meta charset="UTF-8"><title>Orden N°${rep.nOrden || ''}</title>
<style>${_CSS_A5}${_CSS_COND}${_CSS_ENTREGA}${_CSS_VERIF}</style></head><body>
${c !== 'copia' ? _a5Body(rep, 'Original · para el cliente', 'cliente') : ''}
${c !== 'original' ? _a5Body(rep, 'Copia del local · firma el cliente', 'local') : ''}
${/* 196mm es el alto útil real (A5 menos 7mm de margen arriba y abajo).
      Se apunta a 192 para dejar 4mm de colchón: los márgenes de la impresora
      nunca son exactos y si se pasa por medio milímetro salta a dos hojas. */''}
${_autofitJs(192)}
</body></html>`;
}

// ╔══════════════════════════════════════════════════════════════╗
// ║  CONDICIONES DEL SERVICIO — letra chica legal (ingreso)      ║
// ║  Redacción estándar de taller. Conviene validarla con un     ║
// ║  abogado / Defensa del Consumidor antes de usarla en firme.  ║
// ╚══════════════════════════════════════════════════════════════╝
const _RETIRO_DIAS   = 30;   // plazo para retirar sin cargo
const _ABANDONO_DIAS = 90;   // plazo tras el cual se considera abandonado

function _condicionesHtml(rep) {
  const d = Number(rep && rep.diasGarantia) || 0;
  // Ley 24.240: los servicios de reparación llevan garantía mínima implícita.
  // Si no se cargó garantía, se imprime el mínimo legal en vez de "sin garantía".
  const garTxt = d > 0
    ? `<b>${d} días</b> desde la fecha de entrega`
    : `<b>30 días</b> desde la fecha de entrega (garantía legal mínima)`;

  return `
<div class="cond">
  <div class="cond-t">Condiciones del servicio</div>
  <div class="cond-c">
    <p><b>1. Garantía.</b> El trabajo realizado y los repuestos colocados tienen garantía de ${garTxt}, conforme la Ley 24.240 de Defensa del Consumidor. Comprende exclusivamente la falla reparada y el repuesto instalado.</p>
    <p><b>2. Exclusiones.</b> No cubre golpes, caídas, presión o torsión; contacto con líquidos o humedad; fallas de software, actualizaciones o configuración; uso indebido o sobretensión de cargador; ni daños ajenos al trabajo efectuado. Se pierde si el equipo fue abierto o intervenido por terceros o se retiraron los sellos de seguridad.</p>
    <p><b>3. Estado previo y riesgo.</b> El cliente declara conocer que los equipos con daño por líquidos, golpes o placa comprometida pueden presentar fallas nuevas o dejar de funcionar durante la reparación, por causas preexistentes ajenas al taller. El equipo se recibe en el estado descrito en este comprobante.</p>
    <p><b>4. Presupuesto.</b> Todo trabajo o costo adicional al aquí detallado será informado y requerirá aprobación previa del cliente. Si el equipo no tuviera reparación o el presupuesto no fuera aceptado, se devolverá en el estado en que se encuentre, pudiendo haber sido desarmado para su diagnóstico.</p>
    <p><b>5. Datos y respaldo.</b> El taller no se responsabiliza por pérdida de datos, fotos, contactos o aplicaciones: el respaldo previo es responsabilidad del cliente. La clave o patrón se utiliza únicamente para diagnóstico y pruebas de funcionamiento.</p>
    <p><b>6. Retiro y abandono.</b> El equipo debe retirarse dentro de los ${_RETIRO_DIAS} días corridos desde el aviso de finalización. Vencido ese plazo se devengarán gastos de depósito diarios. Transcurridos ${_ABANDONO_DIAS} días sin ser retirado, y previa intimación fehaciente al teléfono y/o domicilio denunciados por el cliente, el equipo se considerará abandonado, quedando el taller facultado a disponer de él para cubrir gastos y trabajos impagos, conforme las normas sobre depósito del Código Civil y Comercial de la Nación.</p>
    <p><b>7. Entrega.</b> Se realiza únicamente contra presentación de este comprobante y documento de identidad del titular, y previa cancelación total del saldo.</p>
    <p><b>8. Repuestos reemplazados.</b> Las piezas sustituidas quedan en poder del taller, salvo solicitud expresa del cliente al momento de la entrega.</p>
    <p><b>9. Conformidad.</b> La firma del presente implica la aceptación de estas condiciones y del estado del equipo descrito.</p>
  </div>
</div>`;
}

const _CSS_COND = `
.cond{border:.7px solid #000;padding:3px 6px;margin-bottom:4px}
.cond-t{font-size:6.8px;font-weight:800;text-transform:uppercase;letter-spacing:.11em;border-bottom:.5px solid #000;padding-bottom:1.5px;margin-bottom:2.5px}
.cond-c{column-count:2;column-gap:7px;font-size:5.75px;line-height:1.28;text-align:justify}
.cond-c p{margin-bottom:1.6px;break-inside:avoid}`;

// ╔══════════════════════════════════════════════════════════════╗
// ║  CONSTANCIA DE ENTREGA — se completa a mano al retirar       ║
// ║  Va en el MISMO comprobante de ingreso (A5 y A4)             ║
// ╚══════════════════════════════════════════════════════════════╝
// Datos del negocio para el encabezado (dirección · WhatsApp · extra)
function _bizLinea() {
  const b = (typeof BIZ_DATA !== 'undefined' && BIZ_DATA) ? BIZ_DATA : {};
  return [b.dir, b.tel ? 'WhatsApp ' + b.tel : '', b.extra].filter(Boolean).join(' · ');
}

// La fecha de entrega: si la orden ya se entregó (reimpresión), sale escrita;
// si no, en blanco para completar. La garantía se pone como "válida por N días"
// (Alan, 11/12), sin una fecha de vencimiento para llenar a mano.
function _prEsc(v) { return String(v == null ? '' : v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]); }
function _garDias(rep) { const d = Number(rep && rep.diasGarantia) || 0; return d > 0 ? d : 30; }   // mínimo legal si no se cargó
function _prFechaAR(d) { return d.toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric' }); }
function _entregaFechas(rep) {
  const t = rep && rep.fechaEntrega ? new Date(rep.fechaEntrega) : null;
  if (!t || isNaN(t)) return null;
  const vence = new Date(t.getTime() + _garDias(rep) * 86400000);
  return { entrega: _prFechaAR(t), vence: _prFechaAR(vence) };
}
function _blFecha() { const bl = n => '<u>' + '&nbsp;'.repeat(n) + '</u>'; return `${bl(4)}/${bl(4)}/${bl(6)}`; }

// En el ORIGINAL del cliente: al entregarle el equipo, el local le anota la
// fecha y hasta cuándo tiene garantía, y firma. Es lo que el cliente presenta
// si vuelve por garantía.
function _entregaClienteHtml(rep) {
  const f = _entregaFechas(rep);
  return `
<div class="entr">
  <div class="entr-t">Entrega y garantía · lo completa el local al entregarte el equipo</div>
  <div class="entr-r">
    <span class="entr-f">Entregado el: ${f ? '<b>' + f.entrega + '</b>' : _blFecha()}</span>
  </div>
  <div class="entr-fir entr-fir--cli">
    <div><div class="entr-sp"></div><div class="ln"></div>Firma del local</div>
  </div>
  <div class="entr-gar">
    <b>GARANTÍA VÁLIDA POR ${_garDias(rep)} DÍAS</b> desde la fecha de entrega.
    <div class="entr-gar-s">Cubre el trabajo realizado y el repuesto colocado (ver exclusiones en las condiciones). <b>Presentá este comprobante para hacerla válida.</b></div>
  </div>
</div>`;
}

// En la COPIA DEL LOCAL: el "recibí conforme" que firma el cliente al retirar.
function _entregaHtml(rep) {
  const garDias = _garDias(rep);
  const f = _entregaFechas(rep);
  const bl = n => '<u>' + '&nbsp;'.repeat(n) + '</u>';
  return `
<div class="entr">
  <div class="entr-t">Retiro del equipo · firma el cliente al llevárselo</div>
  <div class="entr-r">
    <span class="entr-f">Fecha de entrega: ${f ? '<b>' + f.entrega + '</b>' : _blFecha()}</span>
    <span class="entr-f">Hora: ${bl(7)}</span>
    <span class="entr-f">Saldo abonado: $${bl(12)}</span>
  </div>
  <div class="entr-txt">Recibí el equipo reparado, probado y en funcionamiento, conforme al trabajo detallado en este comprobante.</div>
  <div class="entr-fir">
    <div><div class="entr-sp"></div><div class="ln"></div>Firma del cliente</div>
    <div><div class="entr-sp"></div><div class="ln"></div>Aclaración</div>
    <div><div class="entr-sp"></div><div class="ln"></div>DNI</div>
  </div>
  <div class="entr-gar">
    <b>GARANTÍA VÁLIDA POR ${garDias} DÍAS</b> desde la fecha de entrega
    <div class="entr-gar-s">Cubre el trabajo realizado y el repuesto colocado (ver exclusiones en las condiciones).</div>
  </div>
</div>`;
}

const _CSS_ENTREGA = `
.entr{border:1.2px solid #000;padding:3px 6px;margin-bottom:4px}
.entr-t{font-size:6.8px;font-weight:800;text-transform:uppercase;letter-spacing:.11em;border-bottom:.5px solid #000;padding-bottom:1.5px;margin-bottom:3px}
.entr-r{display:flex;flex-wrap:wrap;gap:4px 12px;margin-bottom:2.5px}
.entr-f{font-size:7.6px;font-weight:700}
.entr-f u{text-decoration:none;border-bottom:.7px solid #000;display:inline-block;min-width:14mm}
.entr-txt{font-size:6.2px;margin-bottom:7px}
.entr-fir{display:grid;grid-template-columns:1.3fr 1.3fr .8fr;gap:10px;font-size:6.4px;text-align:center}
.entr-sp{height:12mm}
.entr-fir--cli{grid-template-columns:1fr;max-width:60%}
.entr-fir .ln{border-top:.8px solid #000;margin-bottom:1.5px}
.entr-gar{border-top:.7px solid #000;margin-top:5px;padding-top:2.5px;font-size:7.4px}
.entr-gar u{text-decoration:none;border-bottom:.7px solid #000;display:inline-block;min-width:9mm}
.entr-gar-s{font-size:6.4px;margin-top:1px}`;

// ╔══════════════════════════════════════════════════════════════╗
// ║  VERIFICACIÓN AL RECIBIR — casilleros SÍ/NO para tildar      ║
// ╚══════════════════════════════════════════════════════════════╝
// Antes se tildaban siempre a mano. Ahora se marcan en el formulario
// (repairs.js REP_VERIF, `rep.verif`) y salen con la cruz; lo que no se marcó
// sale en blanco para completarlo a mano. Mismas claves que REP_VERIF.
const _VERIF_ITEMS = [
  { k: 'enciende',  t: 'Prende (se vio encendido)' },
  { k: 'carga',     t: 'Carga' },
  { k: 'funciones', t: 'Se probaron funciones' },
  { k: 'bandeja',   t: 'Trae bandeja porta SIM' },
  { k: 'chip',      t: 'Trae chip' },
  { k: 'mojado',    t: 'Se mojó / tiene humedad' },
];

function _verifHtml(rep) {
  const v = (rep && rep.verif) || {};
  const caja = on => `<i class="bx${on ? ' bx--on' : ''}">${on ? '✕' : ''}</i>`;
  const filas = _VERIF_ITEMS.map(({ k, t }) =>
    `<div class="vf"><span class="vf-l">${t}</span><span class="vf-b">${caja(v[k] === 'si')}SÍ${caja(v[k] === 'no')}NO</span></div>`
  ).join('');
  return `<div class="verif">
  <div class="verif-t">Verificación al recibir el equipo</div>
  <div class="verif-g">${filas}</div>
</div>`;
}

// ╔══════════════════════════════════════════════════════════════╗
// ║  AVISO DESTACADO — evita malentendidos con el cliente        ║
// ╚══════════════════════════════════════════════════════════════╝
function _importanteHtml() {
  return `<div class="imp">
  <div class="imp-t">⚠ Importante · leer antes de dejar el equipo</div>
  <ul class="imp-l">
    <li>Si el equipo <b>no enciende</b>, no se puede verificar el estado de la pantalla, cámaras, batería ni otras funciones hasta repararlo. Al encenderlo pueden aparecer fallas que ya existían y no son responsabilidad del taller.</li>
    <li>Los equipos con <b>daño por líquido, golpes o placa comprometida</b> pueden dejar de funcionar durante la reparación por su estado previo.</li>
    <li>El <b>presupuesto puede cambiar</b> si al abrirlo aparece otra falla. En ese caso te avisamos <b>antes</b> de continuar: no se hace ningún trabajo extra sin tu autorización.</li>
    <li>Revisá que el equipo esté completo al retirarlo. <b>Sin este comprobante no se entrega.</b></li>
  </ul>
</div>`;
}

const _CSS_VERIF = `
.verif{border:.7px solid #000;padding:3px 6px;margin-bottom:4px}
.verif-t{font-size:6.8px;font-weight:800;text-transform:uppercase;letter-spacing:.11em;border-bottom:.5px solid #000;padding-bottom:1.5px;margin-bottom:2.5px}
.verif-g{display:grid;grid-template-columns:1fr 1fr;gap:1px 14px}
.vf{display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:7.4px}
.vf-b{white-space:nowrap;font-size:6.8px;font-weight:700}
.bx{display:inline-block;width:2.6mm;height:2.6mm;border:.8px solid #000;margin:0 1.5px 0 5px;vertical-align:-.4mm;font-style:normal;text-align:center}
.bx--on{font-size:2.6mm;line-height:2.3mm;font-weight:900}
.imp{border:1.6px solid #000;padding:3px 7px;margin-bottom:4px}
.imp-t{font-size:7.6px;font-weight:800;text-transform:uppercase;letter-spacing:.08em;margin-bottom:2px}
.imp-l{margin:0;padding-left:9px}
.imp-l li{font-size:6.8px;line-height:1.3;margin-bottom:1.5px}`;
