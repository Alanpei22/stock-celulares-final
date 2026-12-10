// ══════════════════════════════════════════════════════════════
//  🎄 MODO NAVIDEÑO DE LA CAJA
// ══════════════════════════════════════════════════════════════
//  Alan (10/12): "¿le podemos dar un aspecto navideño a la caja?".
//  · Lucecitas de colores colgando arriba del encabezado, que se prenden y
//    apagan al azar, cada una por su cuenta.
//  · Gorrito rojo sobre el 💰 de "Caja Diaria".
//  · Nieve suave cayendo, chiquita y transparente: no tapa los números ni
//    se puede tocar (pointer-events:none), y con "reducir movimiento" del
//    sistema queda quieta.
//  Se prende SOLO del 1/12 al 6/1 (Reyes) y se apaga solo después. Se puede
//  apagar o prender a mano en esta compu desde ⋮ → 🎄 Modo navideño.
//  Es solo de pantalla: no toca nada de la caja ni lee Firestore.
'use strict';

const NAV_KEY = 'cajaNavidad';     // 'si' | 'no' | (nada = según la fecha)

// ¿Es temporada? Del 1 de diciembre al 6 de enero, en hora argentina
function navTemporada(ms) {
  const d = new Date((ms || Date.now()) - 3 * 3600e3);
  const mes = d.getUTCMonth(), dia = d.getUTCDate();
  return mes === 11 || (mes === 0 && dia <= 6);
}
function navPrendido(ms) {
  let pref = null;
  try { pref = localStorage.getItem(NAV_KEY); } catch (e) {}
  // La preferencia vale solo en la temporada: el año que viene arranca solo
  if (!navTemporada(ms)) return false;
  return pref !== 'no';
}

function _navCss() {
  if (document.getElementById('nav-css')) return;
  const s = document.createElement('style');
  s.id = 'nav-css';
  s.textContent = `
  body.navidad #caja-tab > header{position:relative;border-bottom:3px solid transparent;
    border-image:repeating-linear-gradient(90deg,#c0392b 0 14px,#fff 14px 20px,#1e8449 20px 34px,#fff 34px 40px) 3}
  /* Arriba de todo, en el aire libre del encabezado: abajo tapaban la barra del dólar */
  .nav-luces{position:absolute;left:0;right:0;top:calc(max(44px, env(safe-area-inset-top) + 16px) - 34px);height:28px;pointer-events:none;z-index:60;overflow:visible}
  .nav-luces svg{width:100%;height:28px;display:block}
  /* Cada foco prende y apaga por su cuenta, al azar (_navTitilar). Prendido
     brilla con un halo de su color; apagado queda el vidrio oscurecido. */
  .nav-vidrio{transition:opacity .25s ease, filter .25s ease;filter:drop-shadow(0 0 3px var(--c)) drop-shadow(0 0 7px var(--c))}
  .nav-foco.off .nav-vidrio{opacity:.22;filter:none}
  .nav-tit{position:relative;display:inline-block}
  .nav-gorro{position:absolute;left:-7px;top:-15px;width:30px;transform:rotate(-18deg);pointer-events:none}
  #nav-nieve{position:fixed;inset:0;pointer-events:none;z-index:40}
  @media (prefers-reduced-motion: reduce){.nav-vidrio{transition:none}}
  `;
  document.head.appendChild(s);
}

const _NAV_COLORES = ['#e74c3c', '#f1c40f', '#2ecc71', '#3498db', '#e67e22', '#9b59b6'];
function _navLuces() {
  const hdr = document.querySelector('#caja-tab > header');
  if (!hdr || hdr.querySelector('.nav-luces')) return;
  const n = 18;
  let g = '<path d="M0 4 Q 50 16 100 4 T 200 4 T 300 4 T 400 4 T 500 4 T 600 4" fill="none" stroke="#2c3e50" stroke-width="1.5"/>';
  for (let i = 0; i < n; i++) {
    const x = (i + 0.5) * (600 / n), t = (x % 100) / 100, y = 4 + 12 * 4 * t * (1 - t) / 1.0;
    g += `<g class="nav-foco" transform="translate(${x.toFixed(1)} ${y.toFixed(1)})"><rect x="-2.5" y="-1" width="5" height="4" fill="#2c3e50"/>`
      + `<ellipse class="nav-vidrio" style="--c:${_NAV_COLORES[i % _NAV_COLORES.length]}" cx="0" cy="8" rx="4" ry="6" fill="${_NAV_COLORES[i % _NAV_COLORES.length]}"/></g>`;
  }
  const d = document.createElement('div');
  d.className = 'nav-luces';
  d.innerHTML = `<svg viewBox="0 0 600 28" preserveAspectRatio="none" aria-hidden="true">${g}</svg>`;
  hdr.appendChild(d);
  _navTitilar();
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
  const focos = [...document.querySelectorAll('#caja-tab > header .nav-foco')];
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

// El gorrito va sobre el 💰 del título
function _navGorro() {
  const h1 = document.querySelector('#caja-tab > header h1');
  if (!h1 || h1.querySelector('.nav-tit')) return;
  const txt = h1.textContent;
  const i = txt.indexOf('💰');
  if (i < 0) return;
  h1.innerHTML = txt.slice(0, i) + `<span class="nav-tit">💰<svg class="nav-gorro" viewBox="0 0 60 50" aria-hidden="true">
    <path d="M6 36 C12 16 30 4 46 8 C54 10 56 20 52 28 C48 24 42 22 38 24 C42 30 44 34 44 38 Z" fill="#d63031" stroke="#2d3436" stroke-width="2.5" stroke-linejoin="round"/>
    <rect x="2" y="33" width="46" height="12" rx="6" fill="#fff" stroke="#2d3436" stroke-width="2.5"/>
    <circle cx="53" cy="28" r="6" fill="#fff" stroke="#2d3436" stroke-width="2.5"/></svg></span>` + txt.slice(i + 2);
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
  const medir = () => { cv.width = innerWidth; cv.height = innerHeight; };
  medir(); addEventListener('resize', medir);
  for (let i = 0; i < 36; i++) copos.push({ x: Math.random() * innerWidth, y: Math.random() * innerHeight, r: 1 + Math.random() * 2.2, v: .25 + Math.random() * .55, d: Math.random() * 6.28 });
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

function navAplicar() {
  if (typeof document === 'undefined' || !document.body) return;
  const si = navPrendido();
  document.body.classList.toggle('navidad', si);
  if (si) { _navCss(); _navLuces(); _navGorro(); _navNieve(); return; }
  // Apagado: se saca todo
  cancelAnimationFrame(_navRaf);
  clearTimeout(_navLucesTimer);
  document.getElementById('nav-nieve')?.remove();
  document.querySelector('#caja-tab > header .nav-luces')?.remove();
  const tit = document.querySelector('#caja-tab > header h1 .nav-tit');
  if (tit) tit.replaceWith('💰');
}

// ⋮ → 🎄 Modo navideño (en esta compu)
function navToggle() {
  if (!navTemporada()) { if (typeof toast === 'function') toast('🎄 El modo navideño va del 1/12 al 6/1', 'info'); return; }
  try { localStorage.setItem(NAV_KEY, navPrendido() ? 'no' : 'si'); } catch (e) {}
  navAplicar();
  if (typeof toast === 'function') toast(navPrendido() ? '🎄 ¡Modo navideño prendido!' : 'Modo navideño apagado', 'success');
}

if (typeof document !== 'undefined' && document.addEventListener) {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', navAplicar);
  else navAplicar();
}
