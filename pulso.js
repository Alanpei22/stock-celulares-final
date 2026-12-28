// ══════════════════════════════════════════════════════════════
//  💓 PULSO + 🛟 COPIAS DE SEGURIDAD
// ══════════════════════════════════════════════════════════════
//  Las tareas automáticas (el "para hacer hoy" de las 10:30, el resumen de las
//  19:15, la caja sin cerrar, la copia de seguridad…) las disparaba GitHub, y no corrieron nunca:
//  GitHub solo corre las de la rama principal, que es la app vieja (visto el
//  28/12). Ahora las dispara la app: mientras está abierta y a la vista, cada
//  10 minutos le pregunta al servidor si hay algo pendiente de hoy. El que
//  decide es el servidor (api/_pulso.js), que hace cada cosa UNA vez por día
//  aunque pregunten varios aparatos.
//
//  No lee Firestore desde el aparato, y cuando ya está todo hecho deja de
//  preguntar hasta el horario siguiente.
'use strict';

const PULSO_MS = 10 * 60e3;
// Los mismos horarios que TAREAS_DIA en api/_pulso.js (lo vigila tests/test-copias.js)
const PULSO_TAREAS = { oficina: [630, 1020], resumen: [1155, 1440], demoradas: [600, 1080], cierre: [1215, 1440], salidas: [1230, 1440],
  transferencias: [1220, 1440], backup: [540, 1440] };
const _PULSO_KEY = 'tpPulso';

function _pulsoAhora(ms) {
  const d = new Date((ms || Date.now()) - 3 * 3600e3);
  return { dia: d.toISOString().slice(0, 10), min: d.getUTCHours() * 60 + d.getUTCMinutes() };
}
// ¿Vale la pena preguntar? No, si ya le dijeron "no hay nada" y desde entonces
// no empezó el horario de ninguna otra tarea. Pura.
function pulsoToca(ultimo, ms) {
  const { dia, min } = _pulsoAhora(ms);
  // El "estado de hoy" va a la hora que se eligió: la dice el servidor (proxima)
  const px = ultimo && ultimo.dia === dia && ultimo.proxima;
  if (px && min >= px && ultimo.min < px) return true;
  if (!Object.values(PULSO_TAREAS).some(([a, b]) => min >= a && min < b)) return false;
  if (!ultimo || ultimo.dia !== dia) return true;
  if (!ultimo.nada) return true;
  return Object.values(PULSO_TAREAS).some(([a]) => a > ultimo.min && a <= min);
}

let _pulsoEnCurso = false;
async function pulsoLatir() {
  if (_pulsoEnCurso || typeof apiFetch !== 'function' || document.hidden || navigator.onLine === false) return;
  let u = null;
  try { u = typeof _fbAuth === 'function' ? _fbAuth().currentUser : null; } catch (e) {}
  if (!u) return;
  let ultimo = null;
  try { ultimo = JSON.parse(localStorage.getItem(_PULSO_KEY) || 'null'); } catch (e) {}
  if (!pulsoToca(ultimo)) return;
  _pulsoEnCurso = true;
  try {
    const r = await apiFetch('/api/cron?tarea=pulso', { method: 'POST', body: '{}' });
    if (!r.ok) return;
    const d = await r.json(), a = _pulsoAhora();
    // "ocupada": la está haciendo otro aparato; se vuelve a preguntar después
    try { localStorage.setItem(_PULSO_KEY, JSON.stringify({ dia: a.dia, min: a.min, nada: !!d.nada && !d.ocupada, proxima: d.proxima || 0 })); } catch (e) {}
    if (d.quedan > 0) setTimeout(pulsoLatir, 5000);
  } catch (e) { /* sin internet: la próxima */ } finally { _pulsoEnCurso = false; }
}

// ── 🛟 Copias de seguridad (menú del dueño) ───────────────────
function _copDias(dia) {
  const t = Date.parse(String(dia || '') + 'T12:00:00Z');
  return Number.isFinite(t) ? Math.round((Date.parse(_pulsoAhora().dia + 'T12:00:00Z') - t) / 864e5) : null;
}
const _copFecha = d => String(d || '').split('-').reverse().join('/');
const _copN = n => (Number(n) || 0).toLocaleString('es-AR');

// Lo que se muestra, a partir de config/backupEstado. Pura.
function copiasResumen(e) {
  e = e || {};
  const dd = e.diaria ? _copDias(e.diaria.dia) : null;
  const falloDespues = e.error && (!e.diaria || (e.error.t || 0) > (e.diaria.t || 0));
  const estado = dd === null ? 'nunca' : dd > 3 ? 'vieja' : falloDespues ? 'fallo' : 'ok';
  const l = [];
  if (dd === null) l.push('Todavía no se hizo ninguna copia automática.');
  else l.push(`Última copia del día: ${dd === 0 ? 'hoy' : dd === 1 ? 'ayer' : `hace ${dd} días`} (${_copFecha(e.diaria.dia)}), ${_copN(e.diaria.docs)} registros.`);
  if (falloDespues) l.push(`El último intento falló: ${e.error.motivo}.`);
  const c = (e.completas || []).slice(-1)[0];
  l.push(c ? `Última copia completa: terminada el ${_copFecha(c.fin)}, ${_copN(c.docs)} registros.` : 'Copia completa: todavía no terminó la primera (tarda unos días: va de a partes para no gastar el cupo de Firebase).');
  if (e.ciclo && e.ciclo.cols) l.push(`En curso: parte ${Math.min((e.ciclo.i || 0) + 1, e.ciclo.cols.length)} de ${e.ciclo.cols.length}, ${_copN(e.ciclo.docs)} registros copiados.`);
  return { estado, lineas: l };
}

async function copiasAbrir() {
  if (typeof closeSheet === 'function') closeSheet();
  if (typeof tpEsEmpleado === 'function' && tpEsEmpleado()) { toast('Las copias las maneja el dueño', 'error'); return; }
  _copPintar('<p class="cop-l">Cargando…</p>', '');
  let e = null;
  try { const s = await db.collection('config').doc('backupEstado').get(); e = s.exists ? s.data() : null; }
  catch (x) { console.error('copias:', x); _copPintar('<p class="cop-l">No pude leer el estado (¿sin conexión?).</p>', 'nunca'); return; }
  const r = copiasResumen(e);
  _copPintar(r.lineas.map(t => `<p class="cop-l">${_copEsc(t)}</p>`).join(''), r.estado);
}
function _copEsc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }
function copiasCerrar() { document.getElementById('cop-ov')?.remove(); }
function _copPintar(cuerpo, estado) {
  copiasCerrar();
  const T = { ok: ['🟢', 'Al día'], fallo: ['🟡', 'El último intento falló'], vieja: ['🔴', 'Atrasada'], nunca: ['🔴', 'Sin copias todavía'] }[estado];
  const ov = document.createElement('div');
  ov.id = 'cop-ov';
  ov.style.cssText = 'position:fixed;inset:0;z-index:3000;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:16px';
  ov.onclick = e => { if (e.target === ov) copiasCerrar(); };
  ov.innerHTML = `<style>.cop-l{margin:6px 0;font-size:14px;line-height:1.45}.cop-b{width:100%;margin-top:8px}</style>
    <div style="background:var(--card,#fff);color:var(--text,#111);border-radius:16px;padding:16px;width:min(440px,100%);max-height:90vh;overflow:auto">
      <div style="display:flex;justify-content:space-between;align-items:center;font-size:17px"><b>🛟 Copias de seguridad</b><button type="button" onclick="copiasCerrar()" aria-label="Cerrar" style="border:0;background:none;font-size:18px;color:inherit;cursor:pointer;padding:8px">✕</button></div>
      ${T ? `<p style="font-weight:800;font-size:16px;margin:10px 0 4px">${T[0]} ${T[1]}</p>` : ''}
      ${cuerpo}
      ${T ? `<button type="button" class="btn-primary cop-b" id="cop-ya" onclick="copiasHacer()">🛟 Hacer una copia ahora</button>
      ${typeof downloadBackup === 'function' ? '<button type="button" class="btn-secondary cop-b" onclick="copiasCerrar();downloadBackup()">⬇️ Bajar una copia a este aparato</button>' : ''}
      <p class="cop-l" style="opacity:.75;font-size:12.5px">Se hace sola todos los días mientras la app esté abierta en el local. Queda guardada en Firebase, en una carpeta que no se puede abrir desde la app. Si falla, avisa por Telegram.</p>` : ''}
    </div>`;
  document.body.appendChild(ov);
}
async function copiasHacer() {
  const b = document.getElementById('cop-ya');
  if (b) { b.disabled = true; b.textContent = '⏳ Copiando… (puede tardar un minuto)'; }
  try {
    const r = await apiFetch('/api/cron?tarea=pulso', { method: 'POST', body: JSON.stringify({ forzar: 'backup' }) });
    const d = await r.json().catch(() => ({}));
    if (d.ocupada) toast('Ya se está haciendo una copia. Fijate en un minuto.', 'info');
    else if (r.ok && d.ok) toast('✅ Copia hecha', 'success');
    else toast('No se pudo: ' + ((d.detalle && d.detalle.error) || d.error || 'probá de nuevo'), 'error');
  } catch (e) { toast('No se pudo hacer la copia (¿sin conexión?)', 'error'); }
  copiasAbrir();
}

if (typeof window !== 'undefined' && window.addEventListener) {
  window.addEventListener('load', () => setTimeout(pulsoLatir, 15000));
  setInterval(pulsoLatir, PULSO_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(pulsoLatir, 3000); });
}
