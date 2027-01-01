// 🌐 La página /equipos le avisa a la app (Alan, 01/01/2027)
//  · 🔔 "Avisame cuando entre": el cliente deja qué busca y su WhatsApp
//  · 🔁 "Cotizar mi usado": modelo, estado y fotos, y le contestan
//  · 👀 qué equipos se miran y qué se busca, sin nada de la persona
// Todo va a /api/tienda?accion=web-… (api/_web.js) y se ve en la app
// (pagina-pedidos.js). Los botones son links de WhatsApp de verdad: si este
// archivo no llega a cargar o falla el envío, el cliente igual puede escribir.
(function () {
  'use strict';
  const WA = '5491172392511';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const waLink = t => `https://wa.me/${WA}?text=${encodeURIComponent(t)}`;
  const enviar = (accion, datos) => fetch('/api/tienda?accion=' + accion, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(datos) });

  // ── Los formularios ──
  const PROBLEMAS = [['pantalla', 'Pantalla rota o con manchas'], ['tapa', 'Tapa o marco rotos'], ['bateria', 'La batería dura poco'], ['camara', 'Falla la cámara'],
    ['huella', 'No anda la huella o Face ID'], ['carga', 'Problemas para cargar'], ['reparado', 'Ya fue reparado'], ['cuenta', 'No me acuerdo la cuenta o la clave']];
  const campo = (id, txt, attr, extra) => `<label class="wf-campo" for="${id}"><span>${txt}</span><input id="${id}" class="buscar" ${attr}></label>${extra || ''}`;
  const radios = (nombre, leyenda, ops, elegido) => `<fieldset class="wf-grupo"><legend>${leyenda}</legend><div class="wf-ops">${ops.map(([v, t]) =>
    `<label><input type="radio" name="${nombre}" value="${v}"${v === elegido ? ' checked' : ''}><span>${t}</span></label>`).join('')}</div></fieldset>`;
  // Nombre y WhatsApp se recuerdan en este celular, para no escribirlos dos veces
  function yo() { try { return JSON.parse(localStorage.getItem('tpCliente') || '{}') || {}; } catch (e) { return {}; } }
  const contacto = () => campo('wf-nombre', 'Tu nombre', `autocomplete="given-name" maxlength="50" value="${esc(yo().nombre || '')}"`)
    + campo('wf-tlf', 'Tu WhatsApp, con característica', `type="tel" inputmode="tel" autocomplete="tel" maxlength="22" placeholder="11 2345-6789" value="${esc(yo().tlf || '')}"`)
    // Trampa para robots: una persona no lo ve ni llega con el teclado
    + '<input id="wf-web" class="wf-trampa" tabindex="-1" autocomplete="off" aria-hidden="true">';

  let fotos = [], enviando = false, antes = null;
  function abrir(tipo, dato) {
    cerrar();
    antes = document.activeElement;
    fotos = []; enviando = false;
    const f = document.createElement('div');
    f.id = 'web-form'; f.className = 'carrito-fondo';
    f.setAttribute('role', 'dialog'); f.setAttribute('aria-modal', 'true'); f.setAttribute('aria-labelledby', 'wf-tit');
    const aviso = tipo === 'aviso';
    f.innerHTML = `<form class="carrito" novalidate>
      <div class="ct-cab"><h2 id="wf-tit">${aviso ? 'Avisame cuando entre' : 'Cotizá tu usado'}</h2><button type="button" class="ct-x" data-wf="cerrar" aria-label="Cerrar">✕</button></div>
      <p class="wf-sub">${aviso ? 'Dejanos qué buscás y te escribimos por WhatsApp apenas lo tengamos.' : 'Contanos cómo está y te decimos por WhatsApp cuánto te lo tomamos. El valor final se confirma al revisarlo en el local.'}</p>
      ${aviso ? campo('wf-busca', '¿Qué equipo buscás?', `maxlength="60" placeholder="Ej: iPhone 13, Samsung A16" value="${esc(dato || '')}"`)
        + radios('wf-cond', '¿Nuevo o usado?', [['', 'Me da igual'], ['nuevo', 'Nuevo'], ['usado', 'Usado']], '')
        + campo('wf-max', '¿Hasta cuánto pensás gastar? (opcional)', 'inputmode="numeric" maxlength="14" placeholder="$"')
      : campo('wf-modelo', '¿Qué celular tenés?', 'maxlength="60" placeholder="Ej: iPhone 12, Moto G54"')
        + `<div class="wf-dos">${campo('wf-cap', 'Capacidad', 'maxlength="12" placeholder="128 GB"')}${campo('wf-bat', 'Batería % (iPhone)', 'inputmode="numeric" maxlength="3" placeholder="85"')}</div>`
        + radios('wf-est', '¿Cómo está?', [['impecable', 'Impecable'], ['marcas', 'Con marcas de uso'], ['golpes', 'Con golpes o rayones']], '')
        + `<fieldset class="wf-grupo"><legend>¿Tiene algo de esto? (si no, seguí)</legend><div class="wf-ops wf-ops-col">${PROBLEMAS.map(([v, t]) => `<label><input type="checkbox" name="wf-prob" value="${v}"><span>${t}</span></label>`).join('')}</div></fieldset>
          <div class="wf-grupo"><b>Fotos (hasta 4)</b><div class="wf-fotos" id="wf-fotos"></div><input type="file" id="wf-file" accept="image/*" multiple hidden></div>`
        + campo('wf-quiere', '¿Qué te querés llevar? (opcional)', 'maxlength="80" placeholder="Ej: iPhone 15"')}
      ${contacto()}
      <p class="ct-error" id="wf-error" role="alert"></p>
      <button type="submit" class="ct-pagar wf-enviar" id="wf-enviar">${aviso ? '🔔 Avisame' : 'Pedir cotización'}</button>
      <p class="ct-nota">Usamos tu WhatsApp solo para responderte esto.</p>
    </form>`;
    f.addEventListener('click', ev => {
      if (ev.target === f || ev.target.closest('[data-wf="cerrar"]')) return cerrar();
      const q = ev.target.closest('[data-quitar]');
      if (q) { fotos.splice(Number(q.dataset.quitar), 1); pintarFotos(); }
      if (ev.target.closest('[data-wf="foto"]')) $('wf-file').click();
    });
    f.addEventListener('input', () => error(''));   // ya lo está corrigiendo
    f.querySelector('form').addEventListener('submit', ev => { ev.preventDefault(); mandar(tipo); });
    document.body.appendChild(f);
    document.body.style.overflow = 'hidden';
    if (!aviso) { pintarFotos(); $('wf-file').onchange = ev => { sumarFotos(ev.target.files); ev.target.value = ''; }; }
    const primero = $(aviso ? (dato ? 'wf-nombre' : 'wf-busca') : 'wf-modelo');
    if (primero && primero.focus) primero.focus();
  }
  function cerrar() {
    const f = $('web-form'); if (!f) return;
    f.remove(); document.body.style.overflow = '';
    if (antes && antes.focus) try { antes.focus(); } catch (e) {}
  }

  // ── Las fotos: achicadas acá (1000 px) así suben rápido con datos ──
  const FOTO_LARGO = 400000;
  async function achicar(file) {
    const url = URL.createObjectURL(file);
    try {
      const im = await new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => mal(new Error('no se puede leer')); i.src = url; });
      for (const [lado, cal] of [[1000, .7], [800, .6], [640, .5]]) {
        const k = Math.min(1, lado / Math.max(im.naturalWidth, im.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k));
        const g = c.getContext('2d');
        g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);   // un PNG transparente quedaba negro
        g.drawImage(im, 0, 0, c.width, c.height);
        const d = c.toDataURL('image/jpeg', cal);
        if (d.length <= FOTO_LARGO) return d;
      }
      throw new Error('muy pesada');
    } finally { URL.revokeObjectURL(url); }
  }
  async function sumarFotos(files) {
    for (const x of Array.from(files || [])) {
      if (fotos.length >= 4) { error('Son 4 fotos como mucho'); break; }
      try { fotos.push(await achicar(x)); error(''); } catch (e) { error('Esa foto no se pudo leer. Probá con otra o seguí sin foto.'); }
      pintarFotos();
    }
  }
  function pintarFotos() {
    const c = $('wf-fotos'); if (!c) return;
    c.innerHTML = fotos.map((d, i) => `<div><img src="${d}" alt="Foto ${i + 1}"><button type="button" data-quitar="${i}" aria-label="Sacar la foto ${i + 1}">✕</button></div>`).join('')
      + (fotos.length < 4 ? '<button type="button" class="wf-mas" data-wf="foto">📷<small>Agregar</small></button>' : '');
  }

  // ── Enviar ──
  function error(t) { const e = $('wf-error'); if (e) e.textContent = t || ''; }
  function datos(tipo) {
    const v = id => (($(id) || {}).value || '').trim();
    const marcado = n => { const x = document.querySelector(`#web-form input[name="${n}"]:checked`); return x ? x.value : ''; };
    const d = { nombre: v('wf-nombre'), tlf: v('wf-tlf'), web: v('wf-web') };
    if (tipo === 'aviso') return Object.assign(d, { busca: v('wf-busca'), condicion: marcado('wf-cond'), maximo: Number(v('wf-max').replace(/\D+/g, '')) || null });
    return Object.assign(d, { modelo: v('wf-modelo'), capacidad: v('wf-cap'), bateria: Number(v('wf-bat').replace(/\D+/g, '')) || null, estetica: marcado('wf-est'),
      problemas: Array.from(document.querySelectorAll('#web-form input[name="wf-prob"]:checked')).map(x => x.value), quiere: v('wf-quiere'), fotos });
  }
  // Lo mismo que revisa el servidor, para avisar sin esperar
  function falta(tipo, d) {
    if (tipo === 'aviso' && d.busca.length < 2) return ['Contanos qué equipo buscás', 'wf-busca'];
    if (tipo !== 'aviso' && d.modelo.length < 2) return ['Contanos qué celular tenés', 'wf-modelo'];
    if (tipo !== 'aviso' && !d.estetica) return ['Elegí cómo está el celular', ''];
    if (d.nombre.length < 2) return ['Poné tu nombre', 'wf-nombre'];
    const n = d.tlf.replace(/\D+/g, '').replace(/^0/, '').length;
    if (n < 10 || n > 13) return ['Poné tu WhatsApp con la característica (ej: 11 2345-6789)', 'wf-tlf'];
    return null;
  }
  const textoWa = (tipo, d) => tipo === 'aviso'
    ? `Hola TechPoint! Soy ${d.nombre}. Busco un ${d.busca}${d.condicion ? ' ' + d.condicion : ''}. ¿Me avisan cuando entre?`
    : `Hola TechPoint! Soy ${d.nombre}. Quiero entregar mi ${[d.modelo, d.capacidad].filter(Boolean).join(' ')}${d.bateria ? ' (batería ' + d.bateria + '%)' : ''}${d.quiere ? ' y llevarme un ' + d.quiere : ''}. ¿Cuánto me lo toman?`;
  async function mandar(tipo) {
    if (enviando) return;
    const d = datos(tipo), f = falta(tipo, d);
    if (f) { error(f[0]); const c = f[1] && $(f[1]); if (c && c.focus) c.focus(); return; }
    enviando = true; error('');
    const b = $('wf-enviar'), txt = b.textContent;
    b.disabled = true; b.textContent = 'Enviando…';
    let mal = '';
    try {
      const r = await enviar(tipo === 'aviso' ? 'web-aviso' : 'web-cotizar', d);
      if (!r.ok) mal = (await r.json().catch(() => ({}))).error || 'No se pudo enviar.';
    } catch (e) { mal = 'Parece que no hay conexión.'; }
    enviando = false;
    if (!$('web-form')) return;       // lo cerró mientras se enviaba
    if (mal) {
      b.disabled = false; b.textContent = txt;
      $('wf-error').innerHTML = `${esc(mal)} <a href="${esc(waLink(textoWa(tipo, d)))}" target="_blank" rel="noopener">Mandarlo por WhatsApp</a>`;
      return;
    }
    try { localStorage.setItem('tpCliente', JSON.stringify({ nombre: d.nombre, tlf: d.tlf })); } catch (e) {}
    $('web-form').querySelector('.carrito').innerHTML = `<div class="ct-cab"><h2>¡Listo, ${esc(d.nombre.split(/\s+/)[0])}!</h2><button type="button" class="ct-x" data-wf="cerrar" aria-label="Cerrar">✕</button></div>
      <div class="wf-listo" role="status"><span>✅</span><p>${tipo === 'aviso' ? `Te escribimos por WhatsApp cuando entre un <b>${esc(d.busca)}</b>.` : `Recibimos los datos de tu <b>${esc(d.modelo)}</b>. Te respondemos por WhatsApp.`}</p>
      <button type="button" class="btn btn-negro" data-wf="cerrar">Seguir mirando equipos</button></div>`;
  }

  // ══ 👀 Qué miran y qué buscan ══
  // Se junta todo y se manda de una sola vez, al salir de la página: una
  // escritura por visita, no una por equipo. No se guarda quién es.
  const M = { v: new Set(), c: new Set(), b: new Map(), nueva: true, envios: 0 };
  // Los aparatos del local entran a la página todo el tiempo: no cuentan
  function esDelLocal() { try { return !!localStorage.getItem('deviceId'); } catch (e) { return false; } }
  const cuenta = !esDelLocal();
  function mandarVisita() {
    if (!cuenta || M.envios >= 4) return false;
    if (!M.nueva && !M.v.size && !M.c.size && !M.b.size) return false;
    // "ipho" y después "iphone 12": vale lo último que terminó de escribir
    const b = Array.from(M.b, ([t, sin]) => ({ t, sin })).filter((x, i, a) => !a.some(y => y !== x && y.t.startsWith(x.t))).slice(-5);
    const cuerpo = JSON.stringify({ nueva: M.nueva, v: Array.from(M.v).slice(0, 40), c: Array.from(M.c).slice(0, 20), b });
    M.nueva = false; M.envios++; M.v.clear(); M.c.clear(); M.b.clear();
    try {
      const url = '/api/tienda?accion=web-visita';
      if (navigator.sendBeacon && navigator.sendBeacon(url, new Blob([cuerpo], { type: 'application/json' }))) return true;
      fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: cuerpo, keepalive: true }).catch(() => {});
    } catch (e) {}
    return true;
  }
  const yaVistos = new Set();
  function mirarFichas() {
    if (!cuenta || typeof IntersectionObserver !== 'function') return;
    const relojes = new Map();
    // "Lo miró" = la ficha estuvo casi entera en la pantalla 2 segundos.
    // Pasar de largo no cuenta.
    const io = new IntersectionObserver(es => es.forEach(e => {
      const id = e.target.dataset.id;
      clearTimeout(relojes.get(id)); relojes.delete(id);
      if (e.isIntersecting && id && !yaVistos.has(id)) relojes.set(id, setTimeout(() => { yaVistos.add(id); M.v.add(id); }, 2000));
    }), { threshold: 0.6 });
    const g = $('grilla');
    const observar = () => { io.disconnect(); relojes.forEach(t => clearTimeout(t)); relojes.clear(); g.querySelectorAll('.ficha[data-id]').forEach(f => io.observe(f)); };
    new MutationObserver(observar).observe(g, { childList: true });
    observar();
  }
  let _tb;
  function anotarBusqueda() {
    clearTimeout(_tb);
    _tb = setTimeout(() => {
      const E = window._equipos; if (!E || !E.S.equipos.length) return;
      const t = String(($('f-buscar') || {}).value || '').trim().toLowerCase();
      if (t.length < 2 || E.S.uno) return;
      // ¿Había alguno para vender? Con un filtro puesto no se sabe
      const sin = !E.S.cond && !E.S.marca && !E.filtrados().some(e => e.estado === 'disponible');
      M.b.set(t, sin);
    }, 1500);
  }

  function enganchar() {
    document.addEventListener('click', ev => {
      const a = ev.target.closest && ev.target.closest('[data-avisame],[data-cotizar],.ficha .btn-wa,.ficha .btn-carrito');
      if (!a) return;
      const ficha = a.closest('.ficha');
      if (ficha && ficha.dataset.id) M.c.add(ficha.dataset.id);
      if (a.hasAttribute('data-avisame')) { ev.preventDefault(); abrir('aviso', a.getAttribute('data-avisame')); }
      else if (a.hasAttribute('data-cotizar')) { ev.preventDefault(); abrir('usado'); }
    });
    document.addEventListener('keydown', ev => { if (ev.key === 'Escape') cerrar(); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') mandarVisita(); });
    window.addEventListener('pagehide', mandarVisita);
    const q = $('f-buscar'); if (q && q.addEventListener) q.addEventListener('input', anotarBusqueda);
    mirarFichas();
  }

  if (typeof window !== 'undefined') window._equiposWeb = { M, abrir, cerrar, falta, textoWa, mandarVisita, cuenta };
  enganchar();
})();
