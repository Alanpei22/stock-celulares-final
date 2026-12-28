// ══════════════════════════════════════════════════════════════
//  qz-print.js — Impresión directa con QZ Tray
//  ─────────────────────────────────────────────────────────────
//  Chrome no deja que una página imprima sola ni que elija la impresora:
//  siempre abre el diálogo, y propone la última impresora usada. Con dos
//  impresoras (la de hojas y la XPrinter) había que cambiarla a mano en cada
//  impresión.
//
//  QZ Tray es un programa gratuito que se instala en la PC del local y escucha
//  en localhost. La app le manda la impresión con el nombre de la impresora y
//  sale directo, sin diálogo. Se configura por dispositivo (🖨️ Impresión
//  directa, en el menú): en la tablet o el celular no hay QZ Tray y todo
//  sigue con el diálogo de siempre.
//
//  Lo que se manda es una IMAGEN de cada página, no el HTML: QZ Tray dibuja el
//  HTML con su propio navegador (viejo, a 96 dpi) y el código de barras de un
//  IMEI necesita barras de 0,25mm. Acá se dibuja con el Chrome de la PC a la
//  resolución de la impresora, así sale igual que en la vista previa.
//
//  Si QZ Tray no está abierto o algo falla, se cae al diálogo de siempre:
//  nunca se queda un ingreso sin hoja.
// ══════════════════════════════════════════════════════════════
'use strict';

const _QZ_KEY = 'qzImpresoras';

function qzImpresoras() {
  try {
    const c = JSON.parse(localStorage.getItem(_QZ_KEY) || '{}');
    return { hoja: c.hoja || '', etiqueta: c.etiqueta || '', ticket: c.ticket || '' };
  } catch { return { hoja: '', etiqueta: '', ticket: '' }; }
}
function _qzGuardar(c) {
  try { localStorage.setItem(_QZ_KEY, JSON.stringify({ hoja: c.hoja || '', etiqueta: c.etiqueta || '', ticket: c.ticket || '' })); } catch {}
}
// Activo = sale sin diálogo: por una impresora de ESTA compu, o mandándolo a
// la compu de la caja (imprimir desde otro equipo, más abajo).
function qzActivo(tipo) { return !!qzImpresoras()[tipo] || qzRemotaActiva(tipo); }

// ── Conexión ────────────────────────────────────────────────
// qz-tray.js se carga recién cuando hace falta: en los dispositivos sin QZ
// Tray no se baja nunca.
let _qzLib = null;
function _qzCargarLib() {
  if (window.qz) return Promise.resolve();
  if (_qzLib) return _qzLib;
  _qzLib = new Promise((ok, mal) => {
    const s = document.createElement('script');
    s.src = 'vendor/qz-tray.js';
    s.onload = ok;
    s.onerror = () => { _qzLib = null; mal(new Error('no cargó qz-tray.js')); };
    document.head.appendChild(s);
  });
  return _qzLib;
}

let _qzSeguridadLista = false;
let _qzCert = null;
function _qzSeguridad() {
  if (_qzSeguridadLista) return;
  _qzSeguridadLista = true;
  // El certificado es público (qz-cert.pem). La firma se hace en el server con
  // la clave privada (api/qz-sign.js). Si el server no tiene la clave, QZ
  // Tray igual imprime pero pregunta "¿Permitir?" una vez por sesión.
  // El certificado se baja UNA vez por sesión: QZ Tray lo pide en cada
  // conexión y no cambia.
  qz.security.setCertificatePromise((ok) => {
    if (!_qzCert) {
      _qzCert = fetch('qz-cert.pem', { cache: 'no-store' })
        .then(r => r.ok ? r.text() : '')
        .catch(() => { _qzCert = null; return ''; });
    }
    _qzCert.then(ok);
  });
  qz.security.setSignatureAlgorithm('SHA512');
  qz.security.setSignaturePromise(datos => (ok) => {
    apiFetch('/api/qz-sign', { method: 'POST', body: JSON.stringify({ data: datos }) })
      .then(r => r.ok ? r.json() : {})
      .then(j => ok((j && j.signature) || ''), () => ok(''));
  });
}

let _qzConectando = null;
async function qzConectar() {
  await _qzCargarLib();
  _qzSeguridad();
  if (qz.websocket.isActive()) return true;
  if (!_qzConectando) {
    _qzConectando = qz.websocket.connect({ retries: 1, delay: 1 })
      .finally(() => { _qzConectando = null; });
  }
  await _qzConectando;
  return true;
}

// ── HTML → imágenes, una por página ─────────────────────────
// Se arma el documento en un iframe escondido (así corre el auto-ajuste de la
// A5), y cada página (`selector`) se dibuja aparte sobre un canvas con un SVG
// <foreignObject>. `anchoMm`×`altoMm` es el área que ocupa en el papel.
async function _qzPaginasPng(html, selector, anchoMm, altoMm, dpi, byn) {
  const f = document.createElement('iframe');
  f.setAttribute('aria-hidden', 'true');
  f.style.cssText = `position:fixed;left:-10000px;top:0;width:${anchoMm + 20}mm;height:${altoMm + 20}mm;border:0;visibility:hidden`;
  document.body.appendChild(f);
  try {
    const w = f.contentWindow, d = w.document;
    d.open(); d.write(html); d.close();
    // Igual que al imprimir: el load se escucha después de escribir, porque
    // document.open() borra los listeners de antes.
    if (d.readyState !== 'complete') await new Promise(r => w.addEventListener('load', r, { once: true }));
    if (d.fonts && d.fonts.ready) await d.fonts.ready;

    const ser = new XMLSerializer();
    const estilos = [...d.querySelectorAll('style')].map(s => ser.serializeToString(s)).join('');
    const PX = 96 / 25.4;
    const wPx = Math.round(anchoMm * PX);
    const escala = dpi / 96;
    const paginas = [];
    paginas.altos = [];
    for (const el of d.querySelectorAll(selector)) {
      // alto 'auto': el ticket mide lo que mide su contenido (rollo continuo).
      const altoEsta = altoMm === 'auto' ? Math.ceil(el.getBoundingClientRect().height / PX) + 2 : altoMm;
      const hPx = Math.round(altoEsta * PX);
      paginas.altos.push(altoEsta);
      const xhtml = `<html xmlns="http://www.w3.org/1999/xhtml"><head>${estilos}</head>` +
        // Sin padding: el margen del papel lo pone QZ (config), y si el body
        // trae el suyo el contenido se corre y se corta del otro lado.
        `<body style="margin:0;padding:0;width:${anchoMm}mm">${ser.serializeToString(el)}</body></html>`;
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${wPx}" height="${hPx}">` +
        `<foreignObject x="0" y="0" width="100%" height="100%">${xhtml}</foreignObject></svg>`;
      const img = new Image();
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
      await img.decode();
      const c = document.createElement('canvas');
      c.width = Math.round(wPx * escala); c.height = Math.round(hPx * escala);
      const x = c.getContext('2d');
      x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
      x.scale(escala, escala);
      x.drawImage(img, 0, 0);
      // Térmica: solo blanco o negro. Los bordes suavizados de las barras
      // salen como puntos sueltos y el lector se confunde.
      if (byn) {
        const px = x.getImageData(0, 0, c.width, c.height);
        const p = px.data;
        for (let i = 0; i < p.length; i += 4) {
          const v = (p[i] * 0.3 + p[i + 1] * 0.59 + p[i + 2] * 0.11) < 160 ? 0 : 255;
          p[i] = p[i + 1] = p[i + 2] = v; p[i + 3] = 255;
        }
        x.putImageData(px, 0, 0);
      }
      // La hoja va en JPEG: es una foto de la página para una impresora común,
      // y pesa la mitad que el PNG (menos para mandar y para que QZ la abra).
      // La térmica sigue en PNG: blanco y negro puro, sin manchas de JPEG.
      paginas.push(c.toDataURL(byn ? 'image/png' : 'image/jpeg', 0.9).split(',')[1]);
    }
    return paginas;
  } finally {
    f.remove();
  }
}

// ── Imprimir ────────────────────────────────────────────────
// tipo 'hoja': los comprobantes A5 (cada .tk es una hoja).
// tipo 'etiqueta': la etiquetadora (cada .pag es una etiqueta), en el sentido
// elegido en 📐 — el mismo tamaño de página que ya le funciona al driver.
// Devuelve true si salió por QZ Tray; false si hay que usar el diálogo.
let _qzUltimoError = '';
// Cómo es la página de cada tipo (null: ese tipo va por el diálogo)
function _qzPagina(tipo) {
  let pag;
  if (tipo === 'hoja') {
    pag = { selector: '.tk', ancho: 134, alto: 196, papelAncho: 148, papelAlto: 210, margen: 7, dpi: 200, byn: false };
  } else if (tipo === 'ticket') {
    // Rollo de 58mm: 48mm útiles y el largo que haga falta.
    pag = { selector: '.tkt', ancho: 48, alto: 'auto', papelAncho: 58, margen: 0, dpi: 203, byn: true };
  } else {
    if (typeof etqEsA4 === 'function' && etqEsA4()) return null;   // la hoja A4 va por el diálogo
    const parada = typeof etqFormato === 'function' && etqFormato() === '30x40';
    const a = parada ? 30 : 40, h = parada ? 40 : 30;
    pag = { selector: '.pag', ancho: a, alto: h, papelAncho: a, papelAlto: h, margen: 0, dpi: 203, byn: true };
  }
  return pag;
}

// Las imágenes ya armadas → a la impresora, por QZ Tray
// ── Registro de impresiones ──
// Alan (25/11): "se sigue imprimiendo varias veces, las etiquetas", después de
// dos arreglos. Para no seguir adivinando: cada cosa que esta compu manda a
// una impresora (o a la caja, o al diálogo) queda anotada con la hora, qué
// ventana fue, por qué camino y de qué orden. Las ventanas de la misma compu
// comparten la lista, así se ve si dos ventanas imprimieron lo mismo.
// Se mira en el menú → "Registro de impresiones".
const _QZ_REG_KEY = 'qzRegistro';
const _qzVentana = (() => {
  const pag = (typeof location !== 'undefined' && location.pathname) ? (location.pathname.split('/').pop() || 'index.html').replace('.html', '') : '?';
  return pag + '·' + Math.random().toString(36).slice(2, 6);
})();
let _qzQue = '';   // qué se está imprimiendo ("ingreso N°8700"), lo pone print.js
function qzQueSeImprime(txt) { _qzQue = String(txt || ''); }
function qzRegistrar(camino, tipo, extra) {
  try {
    const l = JSON.parse(localStorage.getItem(_QZ_REG_KEY) || '[]');
    l.push(Object.assign({ t: Date.now(), v: _qzVentana, camino, tipo, que: _qzQue }, extra || {}));
    localStorage.setItem(_QZ_REG_KEY, JSON.stringify(l.slice(-80)));
  } catch {}
}
function qzRegistroVer() {
  if (typeof closeSheet === 'function') closeSheet();
  let l = [];
  try { l = JSON.parse(localStorage.getItem(_QZ_REG_KEY) || '[]'); } catch {}
  const CAM = { qz: '🖨️ a la impresora', cola: '📥 pedido de otro equipo', enviado: '📤 mandado a la caja', dialogo: '🪟 diálogo de Chrome', repetido: '⛔ frenado (repetido)' };
  const filas = l.slice().reverse().map(e => {
    const h = new Date(e.t);
    const hora = h.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' }) + ' ' + h.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    return `<tr><td>${hora}</td><td>${e.tipo || ''}</td><td>${CAM[e.camino] || e.camino}${e.pags > 1 ? ' · ' + e.pags + ' págs.' : ''}</td>`
      + `<td>${(e.que || '').replace(/</g, '&lt;')}${e.de ? ' · de ' + String(e.de).replace(/</g, '&lt;') : ''}</td><td>${e.v === _qzVentana ? '<b>esta</b>' : e.v}</td></tr>`;
  }).join('');
  document.getElementById('qz-registro-modal')?.remove();
  const m = document.createElement('div');
  m.id = 'qz-registro-modal';
  m.className = 'modal-overlay';
  m.innerHTML = `<div class="modal-card form-card" style="max-width:760px">
    <div class="modal-header"><h3>📋 Registro de impresiones <small style="font-weight:500;color:var(--t3)">esta compu · últimas ${l.length}</small></h3>
      <button class="modal-close" onclick="document.getElementById('qz-registro-modal').remove()">✕</button></div>
    <div style="padding:6px 16px;font-size:12px;color:var(--t3)">Si una etiqueta sale dos veces, sacale una foto a esta pantalla y mandámela: dice qué ventana la imprimió y por dónde llegó. Ventana "esta" = la que estás mirando.</div>
    <div class="modal-body" style="max-height:62vh;overflow:auto">
      ${filas ? `<table style="width:100%;border-collapse:collapse;font-size:12px"><thead><tr style="text-align:left"><th>Hora</th><th>Qué</th><th>Camino</th><th>Orden</th><th>Ventana</th></tr></thead><tbody>${filas}</tbody></table>`
              : '<p style="color:var(--t3)">Todavía no se imprimió nada desde que está el registro.</p>'}
    </div></div>`;
  m.addEventListener('click', e => { if (e.target === m) m.remove(); });
  document.body.appendChild(m);
}

async function _qzMandarPngs(impresora, tipo, pag, pngs, altos, extra) {
  qzRegistrar('qz', tipo, Object.assign({ pags: (pngs || []).length }, extra || {}));
  await qzConectar();
  const alto = pag.alto === 'auto' ? Math.max(...altos) : pag.papelAlto;
  const cfg = qz.configs.create(impresora, {
    units: 'mm',
    size: { width: pag.papelAncho, height: alto },
    // El ticket va centrado en el rollo: 5mm a cada lado de los 48 útiles.
    margins: tipo === 'ticket' ? { top: 0, right: 5, bottom: 0, left: 5 } : pag.margen,
    scaleContent: true,
    colorType: pag.byn ? 'blackwhite' : 'default',
    interpolation: 'nearest-neighbor',
    jobName: 'TechPoint · ' + tipo,
  });
  await qz.print(cfg, pngs.map(b64 => ({ type: 'pixel', format: 'image', flavor: 'base64', data: b64 })));
}

async function qzImprimir(tipo, html) {
  const impresora = qzImpresoras()[tipo];
  // Sin impresora acá: si la compu de la caja imprime lo de los demás, va allá
  if (!impresora) return qzRemotaActiva(tipo) ? qzMandarRemoto(tipo, html) : false;
  const pag = _qzPagina(tipo);
  if (!pag) return false;
  try {
    const pngs = await _qzPaginasPng(html, pag.selector, pag.ancho, pag.alto, pag.dpi, pag.byn);
    if (!pngs.length) throw new Error('no se armó ninguna página');
    await _qzMandarPngs(impresora, tipo, pag, pngs, pngs.altos);
    return true;
  } catch (e) {
    console.error('QZ Tray:', e);
    _qzUltimoError = (e && e.message) || String(e);
    if (typeof toast === 'function') {
      toast('🖨️ ' + impresora + ': ' + _qzUltimoError + ' · sale el diálogo de siempre', 'error');
    }
    return false;
  }
}

// ── Configurar (menú → 🖨️ Impresión directa) ────────────────
async function configurarImpresoras() {
  if (typeof closeSheet === 'function') closeSheet();
  let lista;
  try {
    await qzConectar();
    lista = await qz.printers.find();
  } catch (e) {
    console.error('QZ Tray:', e);
    // En un equipo sin QZ (celu, tablet): ¿hay una compu que imprima por él?
    await qzRemotaLeer();
    const r = _qzRemota();
    if (r && r.tipos && (r.tipos.hoja || r.tipos.etiqueta || r.tipos.ticket)) {
      if (typeof semAbrir === 'function') { semAbrir(); return; }   // 🟢🔴 si está escuchando y qué hacer
      alert('🖨️ Este equipo no tiene impresoras: lo que imprimas sale en ' + (r.nombre || 'la caja') + '.\n\n' +
        'Hojas: ' + (r.tipos.hoja ? 'sí' : 'no') + ' · Etiquetas: ' + (r.tipos.etiqueta ? 'sí' : 'no') + ' · Tickets: ' + (r.tipos.ticket ? 'sí' : 'no') + '\n\n' +
        'Tiene que estar prendida con la app abierta.');
      return;
    }
    alert('No encontré QZ Tray en esta PC.\n\n' +
      '1. Bajalo gratis de qz.io/download e instalalo.\n' +
      '2. Abrilo (queda como ícono al lado del reloj).\n' +
      '3. Volvé a tocar 🖨️ Impresión directa.\n\n' +
      'Mientras tanto se sigue imprimiendo con el diálogo de siempre.');
    return;
  }
  lista = (Array.isArray(lista) ? lista : [lista]).filter(Boolean);
  if (!lista.length) { alert('QZ Tray no ve ninguna impresora en esta PC.'); return; }

  const actual = qzImpresoras();
  const menu = lista.map((p, i) => `${i + 1}. ${p}`).join('\n');
  const elegir = (para, ahora) => {
    const pos = lista.indexOf(ahora);
    const r = prompt(`Impresora para ${para}:\n\n${menu}\n\n0. Ninguna (usar el diálogo de siempre)\n\nNúmero:`,
                     pos >= 0 ? String(pos + 1) : '');
    if (r === null) return null;
    const n = Number(String(r).trim());
    if (n === 0) return '';
    return lista[n - 1] !== undefined ? lista[n - 1] : null;
  };

  const hoja = elegir('las HOJAS (comprobante A5)', actual.hoja);
  if (hoja === null) return;
  const etiqueta = elegir('las ETIQUETAS (XPrinter)', actual.etiqueta);
  if (etiqueta === null) return;
  const ticket = elegir('los TICKETS de venta (58mm)', actual.ticket);
  if (ticket === null) return;
  _qzGuardar({ hoja, etiqueta, ticket });
  if (typeof toast === 'function') {
    toast('🖨️ Hojas: ' + (hoja || 'diálogo') + ' · Etiquetas: ' + (etiqueta || 'diálogo') +
          ' · Tickets: ' + (ticket || 'diálogo'), 'success');
  }
  if (hoja || etiqueta || ticket) {
    // ¿Esta es la compu de la caja, la que imprime lo de los celus y las otras compus?
    const serv = confirm('¿Esta compu imprime también lo que manden los OTROS equipos (celus, tablet, otras compus)?\n\n' +
      'Aceptar = sí (tiene que quedar prendida con la app abierta) · Cancelar = no');
    if (serv !== qzEsServidor() || serv) await qzServidorConfigurar(serv);
  }
  if ((hoja || etiqueta || ticket) && confirm('¿Imprimo una prueba en cada impresora elegida?')) qzPrueba();
}

// Prueba de punta a punta: lo mismo que sale al ingresar un equipo, con una
// reparación inventada. Si algo falla dice QUÉ, en vez de caer al diálogo
// callado y dejarte sin saber por qué no imprime solo.
async function qzPrueba() {
  const rep = { id: 'prueba', nOrden: 'PRUEBA', marca: 'Prueba', modelo: 'de impresión', nombre: 'TechPoint',
    falla: 'Si esto salió sin diálogo, la impresión directa anda.', arreglo: '', monto: 0, sena: 0,
    fechaIngreso: new Date().toISOString(), accesorios: '', observaciones: '', checklist: {} };
  const c = qzImpresoras(), res = [];
  if (c.hoja && typeof _buildA5 === 'function') {
    res.push('Hoja (' + c.hoja + '): ' + (await qzImprimir('hoja', _buildA5(rep)) ? 'OK' : 'FALLÓ — ' + _qzUltimoError));
  }
  if (c.etiqueta && typeof _hojaEtiquetas === 'function') {
    res.push('Etiqueta (' + c.etiqueta + '): ' +
      (await qzImprimir('etiqueta', _hojaEtiquetas([rep], _etiquetaRepHtml, 'hoja--rep')) ? 'OK' : 'FALLÓ — ' + _qzUltimoError));
  }
  if (c.ticket && typeof ticketVentaHtml === 'function') {
    const mov = { descripcion: 'Prueba de impresión', monto: 1000, metodoPago: 'Efectivo', fecha: '',
      items: [{ nombre: 'Si esto salió sin diálogo, anda', qty: 1, precioUnit: 1000 }] };
    res.push('Ticket (' + c.ticket + '): ' +
      (await qzImprimir('ticket', ticketVentaHtml(mov, 'PRUEBA')) ? 'OK' : 'FALLÓ — ' + _qzUltimoError));
  }
  alert('Prueba de impresión directa\n\n' + res.join('\n') + '\n\n' + await qzDiagnosticoConfianza());
}

function qzMenuSub() {
  const c = qzImpresoras();
  if (c.hoja || c.etiqueta || c.ticket) return qzEsServidor() ? 'Con QZ Tray · imprime también lo de los otros equipos' : 'Con QZ Tray, sin diálogo';
  const r = _qzRemota();
  if (r && r.tipos && (r.tipos.hoja || r.tipos.etiqueta || r.tipos.ticket)) {
    const e = (typeof semActual === 'function') ? semActual() : null;
    return (e ? { verde: '🟢 ', rojo: '🔴 ', gris: '' }[e.color] : '') + 'Sale en la impresora de ' + (r.nombre || 'la caja') + (e && e.color === 'rojo' ? ': no responde' : '');
  }
  return 'Imprimir sin el diálogo (QZ Tray)';
}

// ¿Por qué QZ Tray pregunta "¿Permitir?"? Confía sin preguntar solo si la
// firma del server coincide con el certificado que tiene instalado. Esto
// revisa la parte que se puede ver desde la app: el certificado publicado y
// que el server firme (si no hay clave en Vercel, firma vacía = pregunta).
async function qzDiagnosticoConfianza() {
  const out = [];
  try {
    const r = await fetch('qz-cert.pem', { cache: 'no-store' });
    const t = r.ok ? await r.text() : '';
    out.push(/BEGIN CERTIFICATE/.test(t) ? '✔ Certificado publicado' : '✘ No se encuentra qz-cert.pem en la app');
  } catch { out.push('✘ No se pudo leer qz-cert.pem'); }
  try {
    const r = await apiFetch('/api/qz-sign', { method: 'POST', body: JSON.stringify({ data: 'prueba' }) });
    const j = r.ok ? await r.json() : {};
    if (r.status === 401) out.push('✘ Firma: la sesión no fue aceptada (cerrá sesión y volvé a entrar)');
    else if (j.signature) out.push('✔ Firma: el server firma bien');
    else if (j.skipped) out.push('✘ Firma: falta QZ_PRIVATE_KEY en Vercel (o no se hizo Redeploy después de cargarla)');
    else out.push('✘ Firma: el server respondió ' + r.status + (j.error ? ' (' + j.error + ')' : ''));
  } catch (e) { out.push('✘ Firma: no se pudo llamar al server'); }
  if (out.every(l => l.startsWith('✔'))) {
    out.push('Si igual pregunta: falta override.crt en C:\\Program Files\\QZ Tray\\ o reiniciar QZ Tray (clic derecho → Exit y abrirlo de nuevo).');
  }
  return 'Confianza:\n' + out.join('\n');
}

// ── Dejar todo listo antes de la primera impresión ──
// La primera impresión del día era la lenta: conectar con QZ Tray, bajar el
// certificado y despertar al server que firma (en Vercel, la función que no
// se usó hace rato tarda 1–3 segundos en arrancar). Se hace al abrir la app,
// en segundo plano, solo en la PC que tiene impresoras configuradas: cuando
// llega el primer ingreso, la conexión ya está abierta.
function qzPrecalentar() {
  const c = qzImpresoras();
  if (!c.hoja && !c.etiqueta && !c.ticket) return;
  qzConectar().catch(() => {});   // si QZ Tray no está, ya avisará al imprimir
  // Despierta la función que firma, para que no arranque en frío con el
  // primer ingreso. La respuesta no se usa.
  if (typeof apiFetch === 'function') {
    apiFetch('/api/qz-sign', { method: 'POST', body: JSON.stringify({ data: 'calentar' }) }).catch(() => {});
  }
}
if (typeof window !== 'undefined' && typeof document !== 'undefined' && window.addEventListener) {
  window.addEventListener('load', () => setTimeout(qzPrecalentar, 1500));
}


// ══════════════════════════════════════════════════════════════
//  Imprimir desde otro equipo (celu, tablet, otra compu)
// ══════════════════════════════════════════════════════════════
// Alan: "que desde otro equipo se imprima en el equipo que tiene programadas
// las impresoras". Las impresoras (y QZ Tray) están en UNA compu, la de la
// caja. Ahora esa compu puede quedar como "la que imprime lo de los demás":
//
//  · El otro equipo arma las IMÁGENES de lo que hay que imprimir (igual que
//    para QZ, con su Chrome) y las deja en Firestore, en `cola_impresion`.
//  · La compu de la caja, con la app abierta, escucha esa cola, las manda a
//    su impresora por QZ Tray y borra el pedido.
//
// Se mandan imágenes y no el HTML a propósito: así la compu de la caja (que
// suele tener la sesión del dueño) no ejecuta nada que venga de otro equipo,
// solo imprime fotos.
//
// Si la compu de la caja está apagada, el pedido espera. Uno de más de 30
// minutos no se imprime (sería un papel viejo saliendo de golpe a la mañana)
// y se avisa.
//
// Cupo: un documento por impresión, que se borra al imprimir. La compu de la
// caja escucha solo los pendientes; los demás leen la configuración una vez.
const _QZ_SERV_KEY = 'qzServidor';
const _QZ_REMOTA_KEY = 'qzRemota';
const QZ_REMOTA_VENCE_MIN = 30;
const QZ_REMOTA_MAX_BYTES = 700000;   // Firestore admite 1 MB por documento

function qzEsServidor() { try { return localStorage.getItem(_QZ_SERV_KEY) === '1'; } catch { return false; } }

// Lo que dijo la compu de la caja: { tipos: {hoja, etiqueta, ticket}, nombre }
function _qzRemota() {
  try { return JSON.parse(localStorage.getItem(_QZ_REMOTA_KEY) || 'null'); } catch { return null; }
}
function qzRemotaActiva(tipo) {
  if (qzEsServidor()) return false;
  const r = _qzRemota();
  return !!(r && r.tipos && r.tipos[tipo]);
}
// Se lee una vez por apertura de la app (1 lectura) y queda guardada para
// poder decidir en el momento del toque, sin esperar a Firestore.
async function qzRemotaLeer() {
  if (typeof db === 'undefined' || !db) return;
  try {
    const d = await db.collection('config').doc('impresoraRemota').get();
    const v = d.exists ? d.data() : null;
    localStorage.setItem(_QZ_REMOTA_KEY, JSON.stringify(v && v.activa ? { tipos: v.tipos || {}, nombre: v.nombre || 'la caja', etqFmt: v.etqFmt || null, latido: v.latido || null, qz: v.qz !== false } : null));
  } catch (e) { /* sin permiso o sin conexión: se queda con lo último que supo */ }
}

// Parte las páginas en pedidos que entren en un documento
function qzPartirPaginas(pngs, altos, max) {
  const lim = max || QZ_REMOTA_MAX_BYTES;
  const out = [];
  let cur = { pngs: [], altos: [], bytes: 0 };
  pngs.forEach((p, i) => {
    if (p.length > lim) throw new Error('una página es demasiado grande para mandarla');
    if (cur.pngs.length && cur.bytes + p.length > lim) { out.push(cur); cur = { pngs: [], altos: [], bytes: 0 }; }
    cur.pngs.push(p); cur.altos.push(altos ? altos[i] : null); cur.bytes += p.length;
  });
  if (cur.pngs.length) out.push(cur);
  return out;
}

// ── Toques repetidos ──
// Alan (18/11): "cuando ingreso un equipo [para arreglar] desde el celu se
// imprimen 3 etiquetas". La etiqueta se arma bien (una sola, 40×30), pero
// desde el celu entre el toque y el aviso de "mandado" pasan un par de
// segundos (arma la imagen y la sube) sin que se vea nada, y se vuelve a
// tocar: cada toque era una etiqueta más. Ahora avisa en el momento y el
// mismo pedido repetido enseguida no se manda de nuevo.
const QZ_REMOTA_REPETIDO_MS = 8000;
let _qzRemUltimo = { clave: '', t: 0 };
function qzClavePedido(tipo, html) {
  const s = String(html || '');
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return tipo + ':' + s.length + ':' + h;
}

// ── El equipo SIN impresora: manda el pedido ──
async function qzMandarRemoto(tipo, html) {
  const pag = _qzPagina(tipo);
  if (!pag || typeof db === 'undefined' || !db) return false;
  const r = _qzRemota() || {};
  const clave = qzClavePedido(tipo, html), ahora = Date.now();
  if (clave === _qzRemUltimo.clave && ahora - _qzRemUltimo.t < QZ_REMOTA_REPETIDO_MS) {
    qzRegistrar('repetido', tipo);
    if (typeof toast === 'function') toast('🖨️ Esa ya la mandé recién. Si querés otra copia, tocá de nuevo en unos segundos.', 'info');
    return true;   // true: que no abra el diálogo como plan B
  }
  _qzRemUltimo = { clave, t: ahora };
  if (typeof toast === 'function') toast(`🖨️ Mandando a la impresora de ${r.nombre || 'la caja'}…`, 'info');
  try {
    const pngs = await _qzPaginasPng(html, pag.selector, pag.ancho, pag.alto, pag.dpi, pag.byn);
    if (!pngs.length) throw new Error('no se armó ninguna página');
    const partes = qzPartirPaginas(pngs, pngs.altos);
    const de = (typeof getDeviceName === 'function' && getDeviceName()) || 'otro equipo';
    const refs = [];
    for (const parte of partes) {
      refs.push(await db.collection('cola_impresion').add({
        tipo, pag: Object.assign({}, pag), pngs: parte.pngs, altos: parte.altos,
        fmt: (tipo === 'etiqueta' && typeof etqFormato === 'function') ? etqFormato() : null,
        de, que: _qzQue || null, estado: 'pendiente', creado: Date.now(),
      }));
      qzRegistrar('enviado', tipo, { id: refs[refs.length - 1].id, pags: parte.pngs.length });
    }
    _qzSeguirPedido(refs[0]);
    // 🔴 Si la caja no está escuchando, decirlo acá y no "Mandado" (impresora-semaforo.js)
    const aviso = (typeof semAvisoEnvio === 'function') ? await semAvisoEnvio().catch(() => '') : '';
    if (typeof toast === 'function') toast(aviso || `🖨️ Mandado a la impresora de ${r.nombre || 'la caja'}`, aviso ? 'error' : 'success');
    return true;
  } catch (e) {
    console.error('impresión remota:', e);
    _qzRemUltimo = { clave: '', t: 0 };   // que se pueda reintentar enseguida
    if (typeof toast === 'function') toast('🖨️ No se pudo mandar a la caja (' + ((e && e.message) || e) + ') · sale el diálogo', 'error');
    return false;
  }
}

// Se mira el pedido un rato para avisar si salió o si falló
function _qzSeguirPedido(ref) {
  if (!ref || typeof ref.onSnapshot !== 'function') return;
  let fin = null;
  const corte = setTimeout(() => {
    if (fin) fin();
    if (typeof toast === 'function') toast('🖨️ La compu de la caja todavía no lo imprimió: ¿está prendida con la app abierta?', 'info');
  }, 60000);
  fin = ref.onSnapshot(d => {
    if (!d.exists) { clearTimeout(corte); fin(); if (typeof toast === 'function') toast('✅ Impreso en la caja', 'success'); return; }
    const j = d.data();
    if (j.estado === 'error' || j.estado === 'vencido') {
      clearTimeout(corte); fin();
      qzRemotaLeer();   // por si cambió algo en la caja (el sentido de la etiqueta)
      if (typeof toast === 'function') toast('🖨️ La caja no pudo imprimirlo: ' + (j.error || j.estado), 'error');
    }
  }, () => clearTimeout(corte));
}

// ── La compu de la CAJA: imprime lo que llega ──
let _qzServUnsub = null;
let _qzServCola = Promise.resolve();
// ── Una sola ventana por compu atiende la cola ──
// Alan (25/11): "se siguen imprimiendo dos veces si tengo dos ventanas de la
// app abiertas". Cada ventana de la compu de la caja escuchaba la cola y
// competía por cada pedido; la transacción de qzServidorImprimir tenía que
// decidir quién lo imprimía, y si una de las ventanas tenía la versión vieja
// (abierta desde antes del arreglo) imprimía igual. Ahora las ventanas de la
// misma compu se ponen de acuerdo con un "candado" del navegador: atiende la
// primera, las otras esperan sin escuchar, y si esa se cierra, toma la posta
// la siguiente (con lo que haya quedado pendiente).
let _qzServEsperando = false;   // esta ventana está en la fila del candado
let _qzServSoltar = null;       // esta ventana tiene el candado: soltarlo
const QZ_SERV_CANDADO = 'tp-cola-impresion';
function _qzHayCandados() {
  return typeof navigator !== 'undefined' && !!(navigator.locks && navigator.locks.request);
}
function qzServidorIniciar() {
  if (_qzServUnsub || _qzServEsperando || !qzEsServidor() || typeof db === 'undefined' || !db) return;
  // Sin candados (navegador viejo) o si esta ventana ya lo tiene: a escuchar
  if (!_qzHayCandados() || _qzServSoltar) { _qzServEscuchar(); return; }
  _qzServEsperando = true;
  navigator.locks.request(QZ_SERV_CANDADO, () => new Promise(soltar => {
    _qzServEsperando = false;
    _qzServSoltar = soltar;
    // Mientras esperaba, pudo apagarse "esta compu imprime lo de los demás"
    if (!qzEsServidor()) { _qzServSoltar = null; soltar(); return; }
    _qzServEscuchar();
  })).catch(e => {
    console.error('candado de la cola de impresión:', e);
    _qzServEsperando = false;
    _qzServEscuchar();
  });
}
function _qzServEscuchar() {
  if (_qzServUnsub || !qzEsServidor() || typeof db === 'undefined' || !db) return;
  // Cada vez que la caja abre la app vuelve a avisar qué imprime y en qué
  // sentido van las etiquetas. Antes solo se avisaba al pasar por la
  // configuración, y si el sentido cambió después, los otros equipos seguían
  // armando la etiqueta con el viejo (Alan: "el sentido sigue mal").
  _qzServidorPublicar(true).catch(() => {});
  _qzServUnsub = db.collection('cola_impresion').where('estado', '==', 'pendiente').onSnapshot(snap => {
    snap.docChanges().forEach(ch => {
      if (ch.type !== 'added') return;
      const ref = ch.doc.ref;
      _qzServCola = _qzServCola.then(() => qzServidorImprimir(ref)).catch(e => console.error('cola de impresión:', e));
    });
  }, e => { console.error('cola de impresión:', e); _qzServUnsub = null; });
}
// Los pedidos que esta compu ya tomó (las ventanas comparten localStorage):
// segunda red por si dos ventanas llegaran a escuchar a la vez.
const _QZ_HECHOS_KEY = 'qzColaHechos';
function _qzHechos() {
  try { const l = JSON.parse(localStorage.getItem(_QZ_HECHOS_KEY) || '[]'); return Array.isArray(l) ? l : []; } catch { return []; }
}
function _qzMarcarHecho(id) {
  if (!id) return;
  try { localStorage.setItem(_QZ_HECHOS_KEY, JSON.stringify(_qzHechos().filter(x => x !== id).concat([id]).slice(-200))); } catch {}
}
async function qzServidorImprimir(ref) {
  if (ref && ref.id && _qzHechos().includes(ref.id)) return;   // ya lo tomó otra ventana de esta compu
  // Se lo "toma" en una transacción: si hubiera dos compus de caja (o la app
  // abierta en dos ventanas de la misma compu), no sale dos veces.
  //
  // Alan (24/11): "cuando tomo un equipo desde los celus se imprime etiqueta y
  // hoja por duplicado, con el mismo número". Firestore REPITE la función de la
  // transacción cuando otra ventana tomó el pedido al mismo tiempo. `job` se
  // llenaba en el primer intento y, en la repetición (que ya ve el pedido
  // tomado y sale antes), quedaba lleno con lo viejo: las DOS ventanas lo
  // imprimían. Ahora cada intento arranca de cero, y lo que vale es lo que
  // decidió el intento que se guardó.
  let job = null;
  await db.runTransaction(async t => {
    job = null;
    const d = await t.get(ref);
    if (!d.exists || d.data().estado !== 'pendiente') return;
    job = d.data();
    const viejo = Date.now() - (Number(job.creado) || 0) > QZ_REMOTA_VENCE_MIN * 60e3;
    t.update(ref, viejo ? { estado: 'vencido' } : { estado: 'imprimiendo' });
    if (viejo) job = null;
  });
  if (!job) return;
  // Lo tomó esta ventana: que ninguna otra de esta compu lo vuelva a imprimir
  if (ref && ref.id) {
    if (_qzHechos().includes(ref.id)) return;
    _qzMarcarHecho(ref.id);
  }
  const impresora = qzImpresoras()[job.tipo];
  try {
    if (!impresora) throw new Error('esta compu no tiene impresora para ' + job.tipo);
    // Una etiqueta armada en otro sentido sale torcida o pasada a la de al
    // lado: mejor no gastarla y avisar (el otro equipo se actualiza solo)
    const miFmt = (typeof etqFormato === 'function') ? etqFormato() : null;
    if (job.tipo === 'etiqueta' && job.fmt && miFmt && job.fmt !== miFmt) {
      _qzServidorPublicar(true).catch(() => {});
      throw new Error('la etiqueta vino armada en otro sentido (' + job.fmt + ', la caja usa ' + miFmt + '). Ya se corrigió: imprimila de nuevo');
    }
    await _qzMandarPngs(impresora, job.tipo, job.pag, job.pngs, job.altos, { de: job.de || '', que: job.que || '', id: ref && ref.id });
    await ref.delete();
  } catch (e) {
    console.error('cola de impresión:', e);
    await ref.update({ estado: 'error', error: String((e && e.message) || e).slice(0, 200) }).catch(() => {});
  }
}

// Lo que los otros equipos tienen que saber de la caja: qué imprime y en
// qué sentido van las etiquetas (el que anda con su XPrinter)
async function _qzServidorPublicar(activar) {
  const c = qzImpresoras();
  const tipos = { hoja: !!c.hoja, etiqueta: !!c.etiqueta, ticket: !!c.ticket };
  const nombre = (typeof getDeviceName === 'function' && getDeviceName()) || 'la caja';
  // etqFormato() del dueño de la impresora (en la caja qzRemotaActiva es false)
  const etqFmt = (typeof etqFormato === 'function') ? etqFormato() : null;
  await db.collection('config').doc('impresoraRemota').set({ activa: !!activar, tipos, nombre, etqFmt, desde: new Date().toISOString(),
    latido: Date.now(), ...(typeof _semQzLocal !== 'undefined' && _semQzLocal === false ? { qz: false } : {}) });   // impresora-semaforo.js
  return nombre;
}

// Prender / apagar "esta compu imprime lo de los demás"
async function qzServidorConfigurar(activar) {
  try { localStorage.setItem(_QZ_SERV_KEY, activar ? '1' : '0'); } catch {}
  let nombre;
  try {
    nombre = await _qzServidorPublicar(activar);
  } catch (e) {
    if (typeof toast === 'function') toast('No se pudo guardar (¿publicaste las reglas nuevas?)', 'error');
    return;
  }
  if (activar) qzServidorIniciar();
  else {
    if (_qzServUnsub) { _qzServUnsub(); _qzServUnsub = null; }
    if (_qzServSoltar) { const soltarCandado = _qzServSoltar; _qzServSoltar = null; soltarCandado(); }
  }
  if (typeof toast === 'function') toast(activar ? `🖨️ Listo: ${nombre} imprime lo que manden los otros equipos` : '🖨️ Esta compu ya no imprime lo de los demás', 'success');
}

// Al abrir la app: la caja empieza a escuchar; los demás averiguan si hay
// una compu que imprima por ellos. Se espera a que haya sesión.
function _qzRemotaArrancar(intentos) {
  const u = (typeof _fbAuth === 'function') ? (() => { try { return _fbAuth().currentUser; } catch { return null; } })() : null;
  if (!u || typeof db === 'undefined' || !db) {
    if ((intentos || 0) < 30) setTimeout(() => _qzRemotaArrancar((intentos || 0) + 1), 2000);
    return;
  }
  if (qzEsServidor()) qzServidorIniciar();
  else qzRemotaLeer();
}
if (typeof window !== 'undefined' && window.addEventListener) {
  window.addEventListener('load', () => setTimeout(() => _qzRemotaArrancar(0), 2500));
  // El celu deja la app abierta días: al volver a ella se vuelve a preguntar
  // (como mucho cada 5 minutos, 1 lectura) por si la caja cambió algo.
  let _qzUltLect = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || qzEsServidor() || Date.now() - _qzUltLect < 5 * 60e3) return;
    _qzUltLect = Date.now();
    qzRemotaLeer();
  });
}
