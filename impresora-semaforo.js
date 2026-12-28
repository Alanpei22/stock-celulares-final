// ══════════════════════════════════════════════════════════════
//  🟢🔴 SEMÁFORO DE LA IMPRESORA DE LA CAJA
//  ─────────────────────────────────────────────────────────────
//  Alan (24/12): "no me están imprimiendo las etiquetas". Los celus mandan
//  la etiqueta a la compu de la caja (qz-print.js); si esa compu estaba
//  apagada, con la app cerrada o con QZ Tray cerrado, el celu decía "Mandado"
//  igual y no salía nada. No había forma de saber cuál de las tres era.
//
//  Ahora la compu de la caja avisa cada 5 minutos que está viva y si QZ Tray
//  le contesta (config/impresoraRemota: latido, qz). Los demás equipos miran
//  esa marca al abrir un formulario y al mandar algo.
//   · Cupo: 1 escritura cada 5 min de UNA compu, y en los celus 1 lectura al
//     abrir un formulario (como mucho cada 2 minutos).
//  Las cuentas (semEstado) no tocan la pantalla: tests/test-impresora-semaforo.js
// ══════════════════════════════════════════════════════════════
'use strict';

const SEM_LATIDO_MS = 5 * 60e3;
const SEM_VENCE_MS = 13 * 60e3;   // dos latidos perdidos y un poco más

// r: lo que publicó la caja. → { color, corto, largo } · null si no hay caja
function semEstado(r, ahora) {
  if (!r || !r.tipos || !(r.tipos.hoja || r.tipos.etiqueta || r.tipos.ticket)) return null;
  const nombre = r.nombre || 'la caja';
  const t = Number(r.latido) || 0;
  if (!t) return { color: 'gris', corto: 'Impresora: sin datos', largo: `${nombre} todavía no avisó. Abrí la app ahí (con Ctrl+Shift+R) para que empiece a avisar.` };
  const min = Math.max(0, Math.round((ahora - t) / 60e3));
  if (ahora - t > SEM_VENCE_MS) {
    const hace = min < 90 ? `${min} minutos` : min < 2880 ? `${Math.round(min / 60)} horas` : `${Math.round(min / 1440)} días`;
    return { color: 'rojo', corto: 'Impresora apagada', largo: `${nombre} no avisa hace ${hace}: está apagada, sin internet o con la app cerrada.` };
  }
  if (r.qz === false) return { color: 'rojo', corto: 'QZ Tray cerrado', largo: `${nombre} está prendida, pero QZ Tray (el programa que imprime) no contesta. Hay que abrirlo.` };
  return { color: 'verde', corto: 'Impresora lista', largo: `${nombre} está prendida y escuchando.` };
}
const _semEsc = x => String(x == null ? '' : x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const _semEmoji = { verde: '🟢', rojo: '🔴', gris: '⚪' };

let _semQzLocal = null;   // en la compu de la caja: ¿contesta QZ Tray?
function semActual() {
  if (typeof qzEsServidor === 'function' && qzEsServidor()) {
    if (_semQzLocal === null) return null;
    return _semQzLocal ? { color: 'verde', corto: 'Impresora lista', largo: 'Esta es la compu que imprime, y QZ Tray contesta.' }
      : { color: 'rojo', corto: 'QZ Tray cerrado', largo: 'Esta es la compu que imprime, pero QZ Tray no contesta: abrilo (el ícono al lado del reloj, o buscalo en Inicio).' };
  }
  return semEstado(typeof _qzRemota === 'function' ? _qzRemota() : null, Date.now());
}

// ── La compu de la caja avisa que está viva ──────────────────
function _semLimite(p, ms) { return Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('sin respuesta')), ms))]); }
let _semUltima = { t: 0, qz: null }, _semRetry = null;
async function semLatir() {
  // Solo la ventana que atiende la cola (qz-print.js usa una sola por compu)
  if (typeof qzEsServidor !== 'function' || !qzEsServidor() || !_qzServUnsub) return;
  let ok = false;
  try { ok = !!(await _semLimite(qzConectar(), 15000)); } catch (e) { ok = false; }
  _semQzLocal = ok;
  // QZ cerrado: se prueba seguido para que la barra se vaya sola al abrirlo
  // (pero a la base se escribe igual que siempre: cada 5 min o si cambió)
  clearTimeout(_semRetry);
  if (!ok) _semRetry = setTimeout(semLatir, 40e3);
  _semBarra();
  semPintar();
  if (_semUltima.qz === ok && Date.now() - _semUltima.t < SEM_LATIDO_MS - 30e3) return;
  _semUltima = { t: Date.now(), qz: ok };
  try { await db.collection('config').doc('impresoraRemota').update({ latido: Date.now(), qz: ok }); }
  catch (e) { console.warn('latido de la impresora:', e && e.code); }
}
// Barra roja fija en la compu de la caja mientras QZ Tray no contesta
function _semBarra() {
  let b = document.getElementById('sem-barra');
  if (_semQzLocal !== false) { if (b) b.remove(); return; }
  if (b) return;
  _semEstilos();
  b = document.createElement('div');
  b.id = 'sem-barra';
  b.innerHTML = `<span>🔴 <b>QZ Tray está cerrado:</b> no salen etiquetas ni hojas. Abrilo (ícono al lado del reloj).</span><button type="button" onclick="semLatir()">Ya lo abrí</button>`;
  document.body.appendChild(b);
}

// ── En los otros equipos ─────────────────────────────────────
let _semLeido = 0;
async function semRefrescar(forzar) {
  if (typeof qzEsServidor === 'function' && qzEsServidor()) { semPintar(); return; }
  if (forzar || Date.now() - _semLeido > 2 * 60e3) {
    _semLeido = Date.now();
    if (typeof qzRemotaLeer === 'function') await qzRemotaLeer();
  }
  semPintar();
}
// La pastillita en los formularios: <span data-semaforo></span>
function semPintar() {
  const e = semActual();
  document.querySelectorAll('[data-semaforo]').forEach(el => {
    // En verde no molesta con texto: solo la lucecita
    el.innerHTML = !e ? '' : `<button type="button" class="sem-p sem-${e.color}" onclick="semAbrir()" title="${e.corto}">${_semEmoji[e.color]} ${e.color === 'verde' ? '🖨️' : e.corto}</button>`;
  });
  if (e && e.color === 'rojo') _semEstilos();
}
// Al mandar algo a imprimir (qz-print.js): el aviso si la caja no va a responder
async function semAvisoEnvio() {
  let e = semActual();
  if (e && e.color === 'rojo') { await semRefrescar(true); e = semActual(); }
  if (!e || e.color !== 'rojo') return '';
  return `🔴 Quedó en espera, pero NO va a salir todavía: ${e.largo} Tenés 30 minutos para prenderla; después hay que mandarlo de nuevo.`;
}

async function semAbrir() {
  _semEstilos();
  await semRefrescar(true);
  const e = semActual();
  const servidor = typeof qzEsServidor === 'function' && qzEsServidor();
  const r = (typeof _qzRemota === 'function' && _qzRemota()) || {};
  document.getElementById('sem-ov')?.remove();
  const ov = document.createElement('div');
  ov.id = 'sem-ov';
  ov.onclick = ev => { if (ev.target === ov) ov.remove(); };
  const t = r.tipos || {};
  ov.innerHTML = `<div class="sem-box">
    <div class="sem-hd"><b>🖨️ Impresora de la caja</b><button type="button" onclick="document.getElementById('sem-ov').remove()">✕</button></div>
    ${!e ? '<p>Ningún equipo está configurado para imprimir lo de los demás. En la compu de la caja: menú → Etiquetas e impresión → 🖨️ Impresión directa.</p>' : `
    <div class="sem-est sem-${e.color}">${_semEmoji[e.color]} <b>${_semEsc(e.corto)}</b><small>${_semEsc(e.largo)}</small></div>
    ${servidor ? '' : `<p class="sem-ch">Etiquetas: ${t.etiqueta ? 'sí' : 'no'} · Hojas: ${t.hoja ? 'sí' : 'no'} · Tickets: ${t.ticket ? 'sí' : 'no'}</p>`}
    ${e.color === 'verde' ? '' : `<ol><li>¿La compu de la caja está <b>prendida</b> y con internet?</li><li>¿Tiene <b>la app abierta</b> en Chrome? (puede estar minimizada)</li><li>¿Está abierto <b>QZ Tray</b>? (el ícono al lado del reloj)</li></ol>`}
    <button type="button" class="sem-ok" onclick="semProbar()">🏷️ Mandar una etiqueta de prueba</button>`}
    <button type="button" class="sem-sec" onclick="semAbrir()">🔄 Volver a mirar</button>
  </div>`;
  document.body.appendChild(ov);
}
function semProbar() {
  if (typeof _hojaEtiquetas !== 'function' || typeof _imprimirTocando !== 'function') { toast('Probalo desde Reparaciones o Equipos', 'info'); return; }
  const rep = { id: 'prueba', nOrden: 'PRUEBA', marca: 'Prueba', modelo: 'de etiqueta', nombre: 'TechPoint', falla: 'Si salió, anda', arreglo: '',
    monto: 0, sena: 0, fechaIngreso: new Date().toISOString(), accesorios: '', observaciones: '', checklist: {} };
  if (typeof qzQueSeImprime === 'function') qzQueSeImprime('Etiqueta de prueba');
  _imprimirTocando('etiqueta', _hojaEtiquetas([rep], _etiquetaRepHtml, 'hoja--rep'), 'Etiqueta de prueba');
}

function _semEstilos() {
  if (typeof document === 'undefined' || !document.head || document.getElementById('sem-css')) return;
  const s = document.createElement('style');
  s.id = 'sem-css';
  s.textContent = `
  [data-semaforo]{margin-left:auto;margin-right:8px}
  .sem-p{border:0;border-radius:999px;padding:5px 10px;font:700 12px/1.2 inherit;font-family:inherit;cursor:pointer;background:rgba(128,128,128,.14);color:inherit;white-space:nowrap}
  .sem-p.sem-rojo{background:#fee2e2;color:#991b1b}
  #sem-barra{position:fixed;left:50%;transform:translateX(-50%);width:min(620px,calc(100% - 24px));box-sizing:border-box;bottom:88px;z-index:4000;display:flex;gap:12px;align-items:center;justify-content:space-between;background:#991b1b;color:#fff;border-radius:14px;padding:12px 16px;font-size:14px;box-shadow:0 8px 30px rgba(0,0,0,.35)}
  #sem-barra button{flex:none;border:0;border-radius:10px;padding:9px 14px;font-weight:800;background:#fff;color:#991b1b;cursor:pointer}
  #sem-ov{position:fixed;inset:0;z-index:4100;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:16px}
  .sem-box{background:var(--card,#fff);color:var(--text,var(--t1,#111));border-radius:18px;padding:16px;width:min(420px,100%);max-height:90vh;overflow:auto;font-size:14px;line-height:1.45}
  .sem-hd{display:flex;justify-content:space-between;align-items:center;font-size:16px;margin-bottom:10px}
  .sem-hd button{border:0;background:transparent;color:inherit;font-size:18px;cursor:pointer;padding:6px}
  .sem-est{border-radius:14px;padding:12px 14px;background:rgba(128,128,128,.12)}
  .sem-est small{display:block;margin-top:4px;font-size:13px}
  .sem-est.sem-verde{background:#dcfce7;color:#14532d}.sem-est.sem-rojo{background:#fee2e2;color:#7f1d1d}
  .sem-ch{font-size:13px;opacity:.8;margin:10px 0 0}.sem-box ol{margin:12px 0;padding-left:20px}.sem-box li{margin:5px 0}
  .sem-ok,.sem-sec{width:100%;padding:12px;border-radius:12px;font-weight:800;font-size:14px;cursor:pointer;margin-top:10px}
  .sem-ok{border:0;background:#111;color:#fff}.sem-sec{border:1px solid rgba(128,128,128,.4);background:transparent;color:inherit}
  body.dark .sem-ok{background:#fff;color:#111}`;
  document.head.appendChild(s);
}
if (typeof window !== 'undefined' && window.addEventListener) {
  _semEstilos();
  // La cola arranca unos segundos después de abrir; el primer aviso, enseguida
  window.addEventListener('load', () => { setTimeout(semLatir, 15000); setInterval(semLatir, SEM_LATIDO_MS); });
}
if (typeof module !== 'undefined') module.exports = { semEstado };
