// ══════════════════════════════════════════════════════════════
//  🎄 MODO NAVIDEÑO (toda la app)
// ══════════════════════════════════════════════════════════════
//  Alan (10/12): "¿le podemos dar un aspecto navideño a la caja?", y después
//  "se ven solo en la caja diaria": ahora va en todos los encabezados de la
//  app (Caja, Accesorios, Reparaciones, Stock, Inicio…), en caja.html y en
//  index.html. Cada encabezado con su guirnalda y su gorrito en el emoji del
//  título.
//  · Lucecitas de colores colgando arriba del encabezado, que se prenden y
//    apagan al azar, cada una por su cuenta.
//  · Gorrito rojo sobre el 💰 de "Caja Diaria".
//  · Nieve suave cayendo, chiquita y transparente: no tapa los números ni
//    se puede tocar (pointer-events:none), y con "reducir movimiento" del
//    sistema queda quieta.
//  Se prende SOLO del 1/12 al 26/12 y se apaga solo el 27 (Alan, 10/12:
//  "después del 26 de diciembre dejamos todo como antes"). Se puede
//  apagar o prender a mano en esta compu desde ⋮ → 🎄 Modo navideño.
//  Es solo de pantalla: no toca nada de la caja ni lee Firestore.
'use strict';

const NAV_KEY = 'cajaNavidad';     // 'si' | 'no' | (nada = según la fecha)

// ¿Es temporada? Del 1 al 26 de diciembre, en hora argentina
function navTemporada(ms) {
  const d = new Date((ms || Date.now()) - 3 * 3600e3);
  const mes = d.getUTCMonth(), dia = d.getUTCDate();
  return mes === 11 && dia <= 26;
}
function navPrendido(ms) {
  let pref = null;
  try { pref = localStorage.getItem(NAV_KEY); } catch (e) {}
  // La preferencia vale solo en la temporada: el año que viene arranca solo
  if (!navTemporada(ms)) return false;
  return pref !== 'no';
}

// Los encabezados de la app: los que tienen la fila de arriba (.hdr-top)
function _navHeaders() {
  return [...document.querySelectorAll('header')].filter(h => h.querySelector('.hdr-top'));
}

function _navCss() {
  if (document.getElementById('nav-css')) return;
  const s = document.createElement('style');
  s.id = 'nav-css';
  s.textContent = `
  body.navidad header.nav-hdr{border-bottom:3px solid transparent;
    border-image:repeating-linear-gradient(90deg,#c0392b 0 14px,#fff 14px 20px,#1e8449 20px 34px,#fff 34px 40px) 3}
  /* Arriba de todo, en el aire libre del encabezado: abajo tapaban la barra del dólar */
  /* Fija arriba: z-index 95, encima del menú de la izquierda (80) y de la barra
     de abajo (90); debajo del ＋ (900) y de las ventanas (1000+) */
  .nav-luces{position:fixed;left:0;right:0;top:calc(max(44px, env(safe-area-inset-top) + 16px) - 38px);height:34px;pointer-events:none;z-index:95;overflow:hidden}
  .nav-luces svg{display:block}
  /* Cada foco prende y apaga por su cuenta, al azar (_navTitilar). Prendido
     brilla con un halo de su color; apagado queda el vidrio oscurecido. */
  .nav-vidrio{transition:opacity .25s ease, filter .25s ease;filter:drop-shadow(0 0 3px var(--c)) drop-shadow(0 0 7px var(--c))}
  .nav-foco.off .nav-vidrio{opacity:.22;filter:none}
  .nav-tit{position:relative;display:inline-block}
  .nav-gorro{position:absolute;left:-7px;top:-15px;width:30px;transform:rotate(-18deg);pointer-events:none}
  #nav-nieve{position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:40}
  /* En la compu grande la nieve cae sobre la caja, no sobre el menú de la izquierda */
  @media (min-width:1040px){body.has-sidebar #nav-nieve{left:220px;width:calc(100% - 220px)}}
  /* 🌲 El arbolito: abajo del menú de la izquierda (margin-top:auto lo empuja
     al fondo; si el menú es largo, queda después y se ve bajando) */
  /* Ocupa todo el lugar libre debajo del menú (y todo su ancho): en una
     pantalla alta se ve grande; en una más baja se achica para entrar entero
     en vez de quedar cortado abajo. */
  .nav-arbol{margin:0 -10px;padding:14px 0 4px;pointer-events:none;text-align:center;
    flex:1 1 0;min-height:200px;display:flex;flex-direction:column;justify-content:flex-end}
  .nav-arbol svg{flex:1 1 auto;min-height:0;width:100%;height:100%;max-height:430px;display:block;overflow:visible}
  .nav-estrella{filter:drop-shadow(0 0 6px #f9ca24);animation:navEstrella 3s ease-in-out infinite}
  @keyframes navEstrella{0%,100%{opacity:1}50%{opacity:.7}}
  .nav-bola{animation:navBola 2.2s ease-in-out infinite;transform-origin:center}
  @keyframes navBola{0%,100%{filter:none}50%{filter:brightness(1.25)}}
  .nav-arbol-pie{font-family:'Kaushan Script',cursive,system-ui;color:#f9ca24;font-size:15px;margin-top:4px}
  @media (min-width:1040px){
    /* La guirnalda cruza arriba: el menú baja un poco para que no tape "TechPoint" */
    body.navidad.has-sidebar #app-sidebar{padding-top:40px}
    /* La lupa de búsqueda tapaba el pie del árbol: pasa al lado del menú */
    body.navidad.has-sidebar .gsearch-fab{left:240px}
  }
  @media (prefers-reduced-motion: reduce){.nav-vidrio{transition:none}.nav-estrella,.nav-bola{animation:none}}
  `;
  document.head.appendChild(s);
}

const _NAV_COLORES = ['#e74c3c', '#f1c40f', '#2ecc71', '#3498db', '#e67e22', '#9b59b6'];
// Se dibuja a la medida REAL del encabezado, en pixeles. Antes era un dibujo
// de 600 de ancho estirado a lo que diera la pantalla: en el celu andaba,
// pero en la compu (Alan, 10/12: "en la compu se ve mal las luces") los focos
// quedaban como óvalos aplastados y el cable pegado arriba. Ahora va un foco
// cada ~46px, el cable cuelga en guirnaldas de tres focos, y al cambiar el
// tamaño de la ventana se vuelve a dibujar.
const _NAV_PASO = 46, _NAV_ALTO = 34, _NAV_CAIDA = 12;
function navLucesSvg(ancho) {
  const w = Math.max(240, Math.round(ancho || 0));
  const n = Math.max(6, Math.round(w / _NAV_PASO));
  const paso = w / n, tramo = paso * 3, arriba = 4;
  const yDe = x => { const t = (x % tramo) / tramo; return arriba + _NAV_CAIDA * 4 * t * (1 - t); };
  let cable = `M0 ${arriba}`;
  for (let x = 0; x < w; x += tramo) cable += ` Q ${(x + tramo / 2).toFixed(1)} ${arriba + _NAV_CAIDA * 2} ${(x + tramo).toFixed(1)} ${arriba}`;
  let g = `<path d="${cable}" fill="none" stroke="#2c3e50" stroke-width="1.6"/>`;
  for (let i = 0; i < n; i++) {
    const x = (i + 0.5) * paso, y = yDe(x), c = _NAV_COLORES[i % _NAV_COLORES.length];
    g += `<g class="nav-foco" transform="translate(${x.toFixed(1)} ${y.toFixed(1)})"><rect x="-2.6" y="-1" width="5.2" height="4.5" rx="1" fill="#2c3e50"/>`
      + `<ellipse class="nav-vidrio" style="--c:${c}" cx="0" cy="9.5" rx="4.6" ry="6.8" fill="${c}"/>`
      + `<ellipse cx="-1.4" cy="7.5" rx="1.1" ry="2.2" fill="#fff" opacity=".45"/></g>`;
  }
  return `<svg width="${w}" height="${_NAV_ALTO}" viewBox="0 0 ${w} ${_NAV_ALTO}" aria-hidden="true">${g}</svg>`;
}
// UNA sola guirnalda, fija arriba de todo y de punta a punta de la pantalla
// (Alan, 10/12: "pero es corto" / "no cruza toda la pantalla"). Antes había
// una por encabezado: en la compu arrancaba después del menú de la izquierda,
// y el contenedor de la caja recorta lo que se sale, así que no había forma
// de estirarla desde ahí. Fija en la pantalla cruza todo, menú incluido.
function _navLuces() {
  const pantalla = document.documentElement.clientWidth || window.innerWidth;
  let d = document.getElementById('nav-luces');
  if (d && d.dataset.ancho === String(pantalla)) return;
  if (!d) { d = document.createElement('div'); d.id = 'nav-luces'; d.className = 'nav-luces'; document.body.appendChild(d); }
  d.dataset.ancho = String(pantalla);
  d.innerHTML = navLucesSvg(pantalla);
  _navTitilar();
}
// La guarda roja, blanca y verde va abajo de cada encabezado de la app
function _navHdrs() { _navHeaders().forEach(h => h.classList.add('nav-hdr')); }

// Al cambiar de pestaña (Caja → Accesorios…) aparece otro encabezado: cada
// segundo se mira si le falta la guarda o el gorrito. No lee nada, es barato.
let _navVigia = 0;
let _navResizeT = 0;
if (typeof window !== 'undefined' && window.addEventListener) {
  window.addEventListener('resize', () => {
    clearTimeout(_navResizeT);
    _navResizeT = setTimeout(() => { if (document.body.classList.contains('navidad')) _navLuces(); }, 200);
  });
}

// Alan (10/12): "¿le podés hacer a las luces alguna forma de que se iluminen
// y apaguen al azar?". Cada tanto (entre 150 y 450 ms) se elige un foco al
// azar y se da vuelta: el que estaba prendido se apaga y al revés. Nunca
// quedan menos de un tercio prendidos, para que no se vea la guirnalda muerta.
// Con "reducir movimiento" del sistema quedan todos prendidos y quietos; con
// la pestaña oculta se frena (no gasta nada en segundo plano).
let _navLucesTimer = 0;
function _navTitilar() {
  clearTimeout(_navLucesTimer);
  const quieta = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const focos = [...document.querySelectorAll('#nav-luces .nav-foco')];
  if (!focos.length || quieta) return;
  // Arrancan mezclados, no todos iguales
  focos.forEach(f => f.classList.toggle('off', Math.random() < 0.4));
  const paso = () => {
    if (!document.body.classList.contains('navidad') || !focos[0].isConnected) return;
    if (!document.hidden) {
      const f = focos[Math.floor(Math.random() * focos.length)];
      const prendidos = focos.filter(x => !x.classList.contains('off')).length;
      if (!f.classList.contains('off') && prendidos <= Math.ceil(focos.length / 3)) {
        // Pocos prendidos: en vez de apagar, se prende uno apagado
        const apagados = focos.filter(x => x.classList.contains('off'));
        if (apagados.length) apagados[Math.floor(Math.random() * apagados.length)].classList.remove('off');
      } else f.classList.toggle('off');
    }
    _navLucesTimer = setTimeout(paso, 150 + Math.random() * 300);
  };
  _navLucesTimer = setTimeout(paso, 200);
}

// El gorrito va sobre el emoji del título de cada encabezado (💰, 🏷️, 🔧, 📱…)
const _NAV_GORRO_SVG = `<svg class="nav-gorro" viewBox="0 0 60 50" aria-hidden="true">
    <path d="M6 36 C12 16 30 4 46 8 C54 10 56 20 52 28 C48 24 42 22 38 24 C42 30 44 34 44 38 Z" fill="#d63031" stroke="#2d3436" stroke-width="2.5" stroke-linejoin="round"/>
    <rect x="2" y="33" width="46" height="12" rx="6" fill="#fff" stroke="#2d3436" stroke-width="2.5"/>
    <circle cx="53" cy="28" r="6" fill="#fff" stroke="#2d3436" stroke-width="2.5"/></svg>`;
function _navGorro() {
  _navHeaders().forEach(hdr => {
    const h1 = hdr.querySelector('h1');
    if (!h1 || h1.querySelector('.nav-tit') || h1.children.length) return;   // con otras cosas adentro, no se toca
    const txt = h1.textContent;
    const m = txt.match(/^(\s*)(\p{Extended_Pictographic}\uFE0F?)/u);
    if (!m) return;
    const resto = txt.slice(m[0].length);
    h1.textContent = '';
    h1.append(m[1]);
    const sp = document.createElement('span');
    sp.className = 'nav-tit'; sp.dataset.emoji = m[2];
    sp.innerHTML = _NAV_GORRO_SVG;
    sp.prepend(m[2]);
    h1.append(sp, resto);
  });
}

// Nieve: pocos copos, chicos y transparentes. Se frena con la pestaña oculta.
let _navRaf = 0;
function _navNieve() {
  if (document.getElementById('nav-nieve')) return;
  const quieta = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const cv = document.createElement('canvas');
  cv.id = 'nav-nieve';
  document.body.appendChild(cv);
  const x = cv.getContext('2d');
  if (!x) return;
  const copos = [];
  const medir = () => { cv.width = cv.clientWidth || innerWidth; cv.height = cv.clientHeight || innerHeight; };
  medir(); addEventListener('resize', medir);
  for (let i = 0; i < 36; i++) copos.push({ x: Math.random() * cv.width, y: Math.random() * cv.height, r: 1 + Math.random() * 2.2, v: .25 + Math.random() * .55, d: Math.random() * 6.28 });
  const pintar = () => {
    x.clearRect(0, 0, cv.width, cv.height);
    x.fillStyle = document.body.classList.contains('dark') ? 'rgba(255,255,255,.55)' : 'rgba(150,170,200,.45)';
    copos.forEach(c => { x.beginPath(); x.arc(c.x, c.y, c.r, 0, 6.28); x.fill(); });
  };
  const paso = () => {
    copos.forEach(c => {
      c.y += c.v; c.d += .01; c.x += Math.sin(c.d) * .3;
      if (c.y > cv.height + 4) { c.y = -4; c.x = Math.random() * cv.width; }
    });
    pintar();
    _navRaf = requestAnimationFrame(paso);
  };
  if (quieta) { pintar(); return; }
  _navRaf = requestAnimationFrame(paso);
  document.addEventListener('visibilitychange', () => {
    cancelAnimationFrame(_navRaf);
    if (!document.hidden && document.body.classList.contains('navidad')) _navRaf = requestAnimationFrame(paso);
  });
}

// ── 🌲 El arbolito del equipo ─────────────────────────────────
// Alan (10/12): "a la izquierda podría haber un árbol de navidad decorado
// con pelotas que tengan el nombre de cada integrante del local". Va abajo
// del menú de la izquierda (en la compu: en el celu ese menú no existe).
// Los nombres son los de "¿Quién vendió?" (canal-venta.js, guardados en este
// aparato): si se suma alguien, a la vuelta del segundo aparece su pelota.
// Entra hasta 12; si no hay nombres cargados, el árbol va con pelotas solas.
const NAV_ARBOL_MAX = 12;
// Dónde va cada pelota (x, y) en el dibujo de 220×380, de arriba hacia abajo.
// Alan (10/12): "hacelo más alto y ancho": ocupa todo el ancho del menú.
const _NAV_HUECOS = [[110, 92], [84, 140], [138, 134], [62, 196], [112, 188], [162, 194],
  [40, 258], [88, 250], [136, 254], [182, 250], [70, 306], [152, 308]];
const _NAV_PELOTAS = [['#c0392b', '#fff'], ['#f1c40f', '#3a2a00'], ['#2e86de', '#fff'], ['#8e44ad', '#fff'], ['#dfe6e9', '#2d3436'], ['#e67e22', '#fff']];
function navNombresEquipo() {
  let lista = [];
  try { if (typeof cvVendedoras === 'function') lista = cvVendedoras(); } catch (e) {}
  if (!lista.length) {
    try { const a = JSON.parse(localStorage.getItem('cvAjustesVenta') || 'null'); lista = (a && Array.isArray(a.nombres)) ? a.nombres : []; } catch (e) {}
  }
  const vistos = new Set();
  return lista.map(n => String(n || '').trim()).filter(n => {
    const k = n.toLowerCase(); if (!n || vistos.has(k)) return false; vistos.add(k); return true;
  }).slice(0, NAV_ARBOL_MAX);
}
function navArbolSvg(nombres) {
  const esc = t => String(t).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const n = (nombres || []).length;
  // Sin nombres, igual va decorado: seis pelotas sin letras
  const cuantas = n || 6;
  const pelotas = _NAV_HUECOS.slice(0, Math.max(cuantas, 0)).map(([x, y], i) => {
    const [fondo, letra] = _NAV_PELOTAS[i % _NAV_PELOTAS.length];
    const nom = n ? String(nombres[i]).split(' ')[0] : '';
    const corto = nom.length > 8 ? nom.slice(0, 7) + '…' : nom;
    const fs = corto.length > 6 ? 8.2 : corto.length > 4 ? 9.6 : 11;
    return `<g class="nav-bola" style="animation-delay:${(i * 0.37) % 2.2}s">
      <rect x="${x - 3}" y="${y - 22}" width="6" height="4" rx="1" fill="#b2bec3"/>
      <circle cx="${x}" cy="${y}" r="19" fill="${fondo}" stroke="rgba(0,0,0,.35)" stroke-width="1"/>
      <ellipse cx="${x - 7}" cy="${y - 9}" rx="4" ry="2.4" fill="#fff" opacity=".5"/>
      ${corto ? `<text x="${x}" y="${y + 2.6}" text-anchor="middle" font-size="${fs}" font-weight="800" fill="${letra}" font-family="system-ui,Segoe UI,Arial">${esc(corto)}</text>` : ''}
    </g>`;
  }).join('');
  return `<svg viewBox="0 0 220 384" aria-label="Árbol de Navidad del equipo">
    <polygon class="nav-estrella" points="110,6 118,26 140,26 122,39 129,61 110,48 91,61 98,39 80,26 102,26" fill="#f9ca24" stroke="#b7950b" stroke-width="1.5"/>
    <path d="M110 52 L166 140 L138 140 L190 222 L158 222 L216 324 L4 324 L62 222 L30 222 L82 140 L54 140 Z" fill="#1e8449" stroke="#145a32" stroke-width="3" stroke-linejoin="round"/>
    <path d="M110 52 L166 140 L138 140 L190 222 L158 222 L216 324 L110 324 Z" fill="#196f3d" opacity=".55"/>
    <path d="M66 150 Q110 170 156 148 M42 232 Q110 258 180 230 M20 312 Q110 340 200 310" fill="none" stroke="#f9ca24" stroke-width="2.2" stroke-dasharray="1 6" stroke-linecap="round"/>
    <rect x="94" y="324" width="32" height="36" rx="3" fill="#7b4a2a"/>
    <rect x="74" y="354" width="72" height="18" rx="5" fill="#c0392b"/>
    ${pelotas}
  </svg>`;
}
function _navArbol() {
  const sb = document.getElementById('app-sidebar');
  if (!sb || getComputedStyle(sb).display === 'none') return;
  const nombres = navNombresEquipo();
  const clave = nombres.join('|');
  let d = sb.querySelector(':scope > .nav-arbol');
  if (d && d.dataset.nombres === clave) return;
  if (!d) { d = document.createElement('div'); d.className = 'nav-arbol'; sb.appendChild(d); }
  d.dataset.nombres = clave;
  d.innerHTML = navArbolSvg(nombres) + `<div class="nav-arbol-pie">¡Felices fiestas, equipo!</div>`;
}

function navAplicar() {
  if (typeof document === 'undefined' || !document.body) return;
  const si = navPrendido();
  document.body.classList.toggle('navidad', si);
  clearInterval(_navVigia);
  if (si) {
    _navCss(); _navHdrs(); _navLuces(); _navGorro(); _navArbol(); _navNieve();
    _navVigia = setInterval(() => { if (!document.hidden) { _navHdrs(); _navGorro(); _navArbol(); } }, 1000);
    return;
  }
  // Apagado: se saca todo
  cancelAnimationFrame(_navRaf);
  clearTimeout(_navLucesTimer);
  document.getElementById('nav-nieve')?.remove();
  document.getElementById('nav-luces')?.remove();
  document.querySelectorAll('#app-sidebar .nav-arbol').forEach(d => d.remove());
  document.querySelectorAll('header.nav-hdr').forEach(h => h.classList.remove('nav-hdr'));
  document.querySelectorAll('header h1 .nav-tit').forEach(t => t.replaceWith(t.dataset.emoji || ''));
}

// ⋮ → 🎄 Modo navideño (en esta compu)
function navToggle() {
  if (!navTemporada()) { if (typeof toast === 'function') toast('🎄 El modo navideño va del 1/12 al 26/12', 'info'); return; }
  try { localStorage.setItem(NAV_KEY, navPrendido() ? 'no' : 'si'); } catch (e) {}
  navAplicar();
  if (typeof toast === 'function') toast(navPrendido() ? '🎄 ¡Modo navideño prendido!' : 'Modo navideño apagado', 'success');
}

if (typeof document !== 'undefined' && document.addEventListener) {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', navAplicar);
  else navAplicar();
}
