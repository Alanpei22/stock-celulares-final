// ══════════════════════════════════════════════════════════════
//  🐷 Plan ahorro: el código de cada entrega y la hoja del cliente
// ══════════════════════════════════════════════════════════════
// Alan (24/12): "hay que corregir el tema del plan ahorro, mis empleados no
// entienden bien qué hacer cuando vienen a hacer una entrega. La hoja
// original debería tener espacios para ir completando a mano las entregas y
// fechas y un código que verifique esa entrega, que solo lo genere el sistema
// al momento de la entrega, para evitar engaños por parte del cliente".
//
//  · Cada entrega lleva un CÓDIGO de 5 letras/números que sale del sistema
//    al registrarla (al azar, guardado en el plan). En la hoja del cliente se
//    anota en su renglón. Un renglón escrito sin el código del sistema no vale:
//    el cliente no tiene cómo inventarlo.
//  · Al registrar, la pantalla le dice al empleado EXACTAMENTE qué escribir:
//    N° de entrega, fecha, cuánto dejó, cuánto lleva, cuánto falta y el código.
//  · "🔎 Verificar la hoja": se tipean los códigos de la hoja que trae el
//    cliente y dice de qué entrega es cada uno (o que no es de este plan).
//  · Sin letras que se confunden escritas a mano (0/O, 1/I, 5/S, 2/Z, 8/B).
'use strict';

const PC_LETRAS = 'ACDEFGHJKLMNPQRTUVWXY34679';
const PC_LARGO = 5;

// Un código nuevo, que no se repita con los de ese plan
function pcNuevoCodigo(usados) {
  const ya = new Set((usados || []).map(c => String(c || '').toUpperCase()));
  for (let intento = 0; intento < 50; intento++) {
    let c = '';
    const r = new Uint8Array(PC_LARGO);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(r);
    else for (let i = 0; i < PC_LARGO; i++) r[i] = Math.floor(Math.random() * 256);
    for (let i = 0; i < PC_LARGO; i++) c += PC_LETRAS[r[i] % PC_LETRAS.length];
    if (!ya.has(c)) return c;
  }
  return String(Date.now()).slice(-PC_LARGO);
}
function pcCodigosDe(plan) {
  return (Array.isArray(plan && plan.pagos) ? plan.pagos : []).map(x => x && x.codigo).filter(Boolean);
}
// Lo que se tipea a mano: en mayúsculas y sin espacios ni guiones
function pcNormalizar(c) { return String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }

// ¿De qué entrega de este plan es el código? → { ok, n, pago } o { ok:false }
function pcVerificar(plan, codigo) {
  const c = pcNormalizar(codigo);
  if (!c) return { ok: false, vacio: true };
  const pagos = Array.isArray(plan && plan.pagos) ? plan.pagos : [];
  const i = pagos.findIndex(x => x && pcNormalizar(x.codigo) === c);
  return i < 0 ? { ok: false } : { ok: true, n: i + 1, pago: pagos[i] };
}

// Los datos del renglón de una entrega (lo que se anota en la hoja)
function pcRenglon(plan, n) {
  const pagos = Array.isArray(plan && plan.pagos) ? plan.pagos : [];
  const pago = pagos[n - 1];
  if (!pago) return null;
  const lleva = pagos.slice(0, n).reduce((s, x) => s + (Number(x.monto) || 0), 0);
  const total = Number(plan.precioPactado) || 0;
  const d = new Date(pago.fecha || Date.now());
  const fecha = isNaN(d) ? '' : d.toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric' });
  return { n, fecha, monto: Number(pago.monto) || 0, lleva, falta: Math.max(0, total - lleva), codigo: pago.codigo || '' };
}

// Buscar un plan por N°, nombre, DNI o teléfono
// Sin tildes: el empleado escribe "perez" y el plan dice "Pérez" (antes no
// lo encontraba).
const _pcSinTilde = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function pcBuscar(planes, q) {
  const t = _pcSinTilde(String(q || '').trim()).replace(/^n°\s*|^#/, '');
  if (!t) return planes || [];
  const dig = t.replace(/\D/g, '');
  return (planes || []).filter(p => {
    if (dig && String(p.nro || '') === dig) return true;
    const hay = [p.cliente && p.cliente.nombre, p.cliente && p.cliente.dni, p.cliente && p.cliente.tlf,
      p.equipo && p.equipo.marca, p.equipo && p.equipo.modelo].filter(Boolean).map(_pcSinTilde).join(' ');
    return t.split(/\s+/).every(w => hay.includes(w)) || (dig.length >= 4 && hay.replace(/\D/g, ' ').includes(dig));
  });
}

// ── Pantalla: "Anotá en la hoja del cliente" ───────────────
const _pcPlata = n => '$' + Math.round(Number(n) || 0).toLocaleString('es-AR');
const _pcEsc = s => (typeof esc === 'function') ? esc(s) : String(s == null ? '' : s);

function pcAnotar(plan, n, alImprimir) {
  const r = pcRenglon(plan, n);
  if (!r) return;
  _pcEstilos();
  document.getElementById('pc-modal')?.remove();
  const m = document.createElement('div');
  m.id = 'pc-modal';
  m.className = 'pc-overlay';
  const completo = (Number(plan.precioPactado) || 0) > 0 && r.falta <= 0;
  const ya = plan.modalidad === 'llevaYa';   // 🤝 plan en cuotas (plan-cuotas.js)
  m.innerHTML = `<div class="pc-card" role="dialog" aria-label="Anotá la entrega">
    <div class="pc-hdr"><b>✍️ Anotá en la hoja del cliente</b></div>
    <p class="pc-sub">Plan N°${_pcEsc(plan.nro || '')} · ${_pcEsc((plan.cliente && plan.cliente.nombre) || '')}. En el <b>renglón ${r.n}</b> de la hoja escribí:</p>
    <div class="pc-reng">
      <div><small>N°</small><b>${r.n}</b></div>
      <div><small>Fecha</small><b>${_pcEsc(r.fecha)}</b></div>
      <div><small>Entrega</small><b>${_pcPlata(r.monto)}</b></div>
      <div><small>Lleva</small><b>${_pcPlata(r.lleva)}</b></div>
      <div><small>${ya ? 'Debe' : 'Falta'}</small><b>${_pcPlata(r.falta)}</b></div>
    </div>
    <div class="pc-cod"><small>CÓDIGO DE ESTA ENTREGA</small><b>${_pcEsc(r.codigo || '—')}</b></div>
    <p class="pc-sub">…y firmá en "Firma del local". Sin este código, el renglón no vale.</p>
    ${completo ? (ya ? '<p class="pc-ok">🎉 ¡Terminó de pagar! Ya no debe nada.</p>' : '<p class="pc-ok">🎉 ¡Completó el plan! Ya se puede entregar el equipo (📦 Entregar el equipo).</p>') : ''}
    <div class="pc-btns">
      <button type="button" class="btn-secondary" id="pc-imp">🖨 Imprimir hoja nueva</button>
      <button type="button" class="btn-primary" id="pc-listo">✅ Ya lo anoté</button>
    </div>
    <p class="pc-nota">Si el cliente no trajo la hoja, imprimile una nueva: sale con todas las entregas y sus códigos.</p>
  </div>`;
  document.body.appendChild(m);
  m.querySelector('#pc-listo').onclick = () => m.remove();
  m.querySelector('#pc-imp').onclick = () => { m.remove(); if (typeof alImprimir === 'function') alImprimir(); };
}

// ── Pantalla: "🔎 Verificar la hoja" ───────────────────────
function pcVerificarAbrir(plan) {
  if (!plan) return;
  _pcEstilos();
  document.getElementById('pc-modal')?.remove();
  const m = document.createElement('div');
  m.id = 'pc-modal';
  m.className = 'pc-overlay';
  const pagos = Array.isArray(plan.pagos) ? plan.pagos : [];
  m.innerHTML = `<div class="pc-card" role="dialog" aria-label="Verificar la hoja">
    <div class="pc-hdr"><b>🔎 Verificar la hoja del cliente</b><button type="button" class="pc-x" id="pc-cerrar" aria-label="Cerrar">✕</button></div>
    <p class="pc-sub">Plan N°${_pcEsc(plan.nro || '')} · ${_pcEsc((plan.cliente && plan.cliente.nombre) || '')}. Escribí el código de un renglón de la hoja:</p>
    <div class="pc-ver"><input id="pc-cod-in" class="fi" maxlength="8" autocomplete="off" autocapitalize="characters" placeholder="Ej: K7Q4M"><button type="button" class="btn-primary" id="pc-ver-btn">Verificar</button></div>
    <div id="pc-ver-res"></div>
    <h5 class="pc-h5">Las entregas según el sistema (${pagos.length})</h5>
    <div class="pc-lista">${pagos.length ? pagos.map((x, i) => {
      const r = pcRenglon(plan, i + 1);
      return `<div class="pc-fila"><span>${r.n}. ${_pcEsc(r.fecha)}</span><span>${_pcPlata(r.monto)}</span><b>${_pcEsc(r.codigo || 'sin código')}</b></div>`;
    }).join('') : '<p class="pc-sub">Todavía no hay entregas.</p>'}</div>
    <p class="pc-nota">Un renglón de la hoja que no está acá (o con otro monto) no lo registró el local: no se cuenta. Las entregas anteriores a los códigos dicen "sin código".</p>
  </div>`;
  document.body.appendChild(m);
  const inp = m.querySelector('#pc-cod-in');
  const ver = () => {
    const res = pcVerificar(plan, inp.value);
    const box = m.querySelector('#pc-ver-res');
    if (res.vacio) { box.innerHTML = ''; return; }
    const r = res.ok ? pcRenglon(plan, res.n) : null;
    box.innerHTML = res.ok
      ? `<div class="pc-res pc-res--ok">✅ Es la <b>entrega N°${r.n}</b> del ${_pcEsc(r.fecha)} por <b>${_pcPlata(r.monto)}</b>. Fijate que en la hoja diga lo mismo.</div>`
      : `<div class="pc-res pc-res--mal">❌ <b>${_pcEsc(pcNormalizar(inp.value))}</b> no es un código de este plan. Ese renglón no lo registró el sistema.</div>`;
  };
  m.querySelector('#pc-ver-btn').onclick = ver;
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); ver(); } });
  m.querySelector('#pc-cerrar').onclick = () => m.remove();
  m.addEventListener('click', e => { if (e.target === m) m.remove(); });
  setTimeout(() => inp.focus && inp.focus(), 80);
}

function _pcEstilos() {
  if (typeof document === 'undefined' || !document.head || document.getElementById('pc-css')) return;
  const s = document.createElement('style');
  s.id = 'pc-css';
  s.textContent = `
  .pc-overlay{position:fixed;inset:0;z-index:9500;background:rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;padding:12px}
  .pc-card{background:var(--bg,#fff);color:var(--text,#111);width:100%;max-width:440px;max-height:94vh;overflow:auto;border-radius:18px;padding:16px;display:flex;flex-direction:column;gap:10px}
  .pc-hdr{display:flex;justify-content:space-between;align-items:center;font-size:17px}
  .pc-x{width:32px;height:32px;border-radius:50%;border:0;background:var(--bg2,#eee);color:inherit;cursor:pointer}
  .pc-sub{margin:0;font-size:14px;color:var(--text2,inherit)}
  .pc-reng{display:grid;grid-template-columns:repeat(5,1fr);gap:4px;background:var(--bg2,#f4f4f5);border-radius:12px;padding:8px}
  .pc-reng div{display:flex;flex-direction:column;align-items:center;min-width:0}
  .pc-reng small{font-size:11px;color:var(--text3,#777)}
  .pc-reng b{font-size:13px;white-space:nowrap}
  .pc-cod{border:3px dashed var(--accent,#3b82f6);border-radius:14px;padding:10px;text-align:center}
  .pc-cod small{display:block;font-size:12px;letter-spacing:1px;color:var(--text3,#777)}
  .pc-cod b{font-size:42px;letter-spacing:8px;font-family:ui-monospace,Menlo,Consolas,monospace}
  .pc-ok{margin:0;font-weight:800;color:var(--grn,#16a34a)}
  .pc-btns{display:flex;gap:8px}
  .pc-btns button{flex:1;padding:12px}
  .pc-nota{margin:0;font-size:12px;color:var(--text3,#777)}
  .pc-ver{display:flex;gap:6px}
  .pc-ver input{flex:1;min-width:0;font-size:20px;letter-spacing:4px;text-transform:uppercase;font-family:ui-monospace,Menlo,Consolas,monospace}
  .pc-res{border-radius:12px;padding:10px 12px;font-size:14px}
  .pc-res--ok{background:#ecfdf5;color:#065f46} .pc-res--mal{background:#fef2f2;color:#991b1b}
  body.dark .pc-res--ok{background:#06302a;color:#a7f3d0} body.dark .pc-res--mal{background:#3b0a0a;color:#fecaca}
  .pc-h5{margin:6px 0 0;font-size:12px;text-transform:uppercase;letter-spacing:.5px;color:var(--text3,#777)}
  .pc-fila{display:grid;grid-template-columns:1fr auto auto;gap:10px;padding:6px 0;border-bottom:1px solid var(--border,rgba(128,128,128,.2));font-size:14px}
  .pc-fila b{font-family:ui-monospace,Menlo,Consolas,monospace;letter-spacing:2px}
  `;
  document.head.appendChild(s);
}
