// ══════════════════════════════════════════════════════════════
//  🔎 CRUCE: ventas de equipos en la caja ↔ lo que figura en stock
// ══════════════════════════════════════════════════════════════
// Alan (18/12): "necesito que hagamos un cruce de ventas de equipo con los
// IMEIs o los modelos para ver si ya se vendieron o no. Porque por ahí se
// vendieron y no los tengo descontados del stock".
//
// Por dónde se escapan: en la caja, "Venta de equipo" se puede cargar
// ESCRIBIENDO el equipo a mano, sin elegirlo de la lista del stock. La plata
// entra, pero el equipo sigue figurando en stock. Acá se leen las ventas de
// la caja de los últimos días y se buscan en el stock:
//
//  · 🔴 SEGURO: la venta tiene el IMEI de un equipo que figura en stock, o
//    está atada a ese equipo (stockId) y el equipo no quedó como vendido.
//  · 🟡 POSIBLE: la venta no está atada a ningún equipo y el modelo coincide
//    con uno (o varios) que figuran en stock y se cargaron antes de la venta.
//    Como hay muchos iguales, se elige cuál.
//
// Lo que NO es una venta: señas, reparaciones, y el usado que entra en un
// canje (ese IMEI ENTRA al stock: se saca del texto antes de buscar).
//
// "💰 Marcar vendido" hace lo mismo que la venta del Stock en el equipo
// (vendido, fecha, quién, cómo pagó, comprador) pero NO toca la caja: la
// plata ya está cargada, es justamente la venta que se encontró.
//
// CUPO: lee los movimientos de la caja del período UNA vez, al tocar
// "Buscar" (no queda escuchando). Los vendidos salen de la caché del Stock.
'use strict';

let _cvx = null;   // { dias, movs, res, ocultas:Set }

const CVX_VARIANTES = ['pro', 'max', 'plus', 'ultra', 'mini', 'lite', 'note', 'fe', 'neo', 'prime', 'power', 'play', 'edge', 'fusion', 'stylus', 'se'];

function _cvxNorm(s) {
  return String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    // "128 GB", "128gb", "128 G" → "128gb"; "4/64" queda en tokens
    .replace(/(\d+)\s*(gb|g|tb)\b/g, (m, n, u) => n + (u === 'tb' ? 'tb' : 'gb'))
    .replace(/[^a-z0-9]+/g, ' ').trim();
}
function _cvxTokens(s) { return _cvxNorm(s).split(' ').filter(Boolean); }

// La parte de la descripción que habla del equipo VENDIDO (sin el usado del
// canje, sin "saldo…", sin los accesorios que se llevó con él).
function cvxTextoVenta(m) {
  let d = String((m && m.descripcion) || '');
  d = d.split(' · canje:')[0].split(' · entregó')[0];
  return d;
}
function cvxNombreVenta(m) {
  if (m && m.itemNombre) return String(m.itemNombre);
  return cvxTextoVenta(m).replace(/^(venta|plan canje)\s*:\s*/i, '').split(' · IMEI')[0].split(' (saldo')[0].split(' + ')[0].trim();
}
// IMEIs (15 números) que aparecen en la venta, menos los del usado del canje
function cvxImeis(m) {
  const fuera = new Set();
  const cj = m && m.canje;
  if (cj) {
    String(cj.imei || '').split(/[^0-9]+/).forEach(x => x && fuera.add(x));
    (Array.isArray(cj.usados) ? cj.usados : []).forEach(u => String((u && u.imei) || '').split(/[^0-9]+/).forEach(x => x && fuera.add(x)));
  }
  const textos = [cvxTextoVenta(m), m && m.itemNombre, m && m.imei, m && m.imei2];
  (Array.isArray(m && m.items) ? m.items : []).forEach(it => it && textos.push(it.nombre, it.imei));
  const out = new Set();
  textos.forEach(t => (String(t || '').match(/(?<!\d)\d{15}(?!\d)/g) || []).forEach(x => { if (!fuera.has(x)) out.add(x); }));
  return [...out];
}
// Los equipos del stock a los que la venta está atada
function cvxIds(m) {
  const ids = new Set();
  if (m && m.stockId) ids.add(m.stockId);
  if (m && m.itemSource === 'equipo' && m.itemId) ids.add(m.itemId);
  (Array.isArray(m && m.items) ? m.items : []).forEach(it => { if (it && it.source === 'equipo' && it.id) ids.add(it.id); });
  return [...ids];
}
// ¿Es una venta? (no seña, no reparación, no egreso)
function cvxEsIngresoVenta(m) {
  if (!m || m.tipo !== 'ingreso' || m.esSena || m.anulado) return false;
  return !/^(reparaci|se[nñ]a|plan ahorro)/i.test(String(m.categoria || ''));
}
// ¿Es una venta de EQUIPO? (para buscar por modelo hace falta saber que fue un celular)
function cvxEsVentaEquipo(m) {
  if (!cvxEsIngresoVenta(m)) return false;
  if (m.categoria === 'Venta equipo') return true;
  if (cvxIds(m).length) return true;
  return false;
}

// Marcas y cómo aparecen escritas. Las del grupo "fuera" se sacan del modelo
// ("iPhone 13" → "13", "Moto G32" → "g32"); Redmi, Poco y Pixel quedan como
// parte del modelo (un Redmi 13 no es un Xiaomi 13).
const CVX_FAMILIAS = {
  apple: ['apple', 'iphone'], samsung: ['samsung', 'galaxy'], motorola: ['motorola', 'moto'],
  xiaomi: ['xiaomi', 'redmi', 'poco'], google: ['google', 'pixel'], huawei: ['huawei'], honor: ['honor'],
  tcl: ['tcl'], alcatel: ['alcatel'], nokia: ['nokia'], lg: ['lg'], zte: ['zte'], oppo: ['oppo'],
  realme: ['realme'], vivo: ['vivo'], infinix: ['infinix'], tecno: ['tecno'],
};
const CVX_FUERA = new Set(['apple', 'iphone', 'samsung', 'galaxy', 'motorola', 'moto', 'xiaomi', 'google', 'huawei', 'honor', 'tcl', 'alcatel', 'nokia', 'lg', 'zte', 'oppo', 'realme', 'vivo', 'infinix', 'tecno']);
function _cvxFamilias(tokens) { return Object.keys(CVX_FAMILIAS).filter(k => CVX_FAMILIAS[k].some(a => tokens.includes(a))); }

// ¿El nombre de la venta habla de este equipo del stock?
//  · tienen que estar todas las palabras del modelo ("13", "a54", "note 13");
//  · si la venta dice Pro / Max / Plus / Note… que el equipo no dice (o al
//    revés), es otro modelo: un "iPhone 13 Pro" no es un "iPhone 13";
//  · si la venta nombra una marca, tiene que ser la del equipo; y si el
//    modelo es solo un número ("13"), la marca tiene que estar (si no, un
//    "Redmi 13" pasaría por un iPhone 13);
//  · si los dos dicen la memoria, tiene que ser la misma.
function cvxModeloCoincide(nombreVenta, p) {
  const v = _cvxTokens(nombreVenta);
  if (!v.length || !p) return false;
  const todoP = _cvxTokens(`${p.marca || ''} ${p.modelo || ''}`);
  const famP = _cvxFamilias(todoP)[0] || '';
  const mod = _cvxTokens(p.modelo).filter(t => !CVX_FUERA.has(t));
  if (!mod.length) return false;
  const vs = new Set(v);
  if (!mod.every(t => vs.has(t))) return false;
  const ms = new Set(mod);
  if (v.some(t => CVX_VARIANTES.includes(t) && !ms.has(t))) return false;
  const famV = _cvxFamilias(v);
  if (famV.length && famP && !famV.includes(famP)) return false;
  if (mod.every(t => /^\d+$/.test(t)) && !(famP && famV.includes(famP))) return false;
  const gb = arr => arr.find(t => /^\d+(gb|tb)$/.test(t));
  const gbV = gb(v);
  const tp = _cvxTokens(p.almacenamiento);
  const gbP = gb(tp) || (tp.find(t => /^\d+$/.test(t)) ? tp.find(t => /^\d+$/.test(t)) + 'gb' : '');
  if (gbV && gbP && gbV !== gbP) return false;
  return true;
}

function _cvxFechaMov(m) {
  return String((m && (m.createdAt || (m.fecha ? m.fecha + 'T12:00:00' : ''))) || '');
}

// El cruce. movs: movimientos de la caja; stock: lo que figura en stock (sin
// vendidos); vendidos: los vendidos (para no proponer una venta que ya se
// descontó por otro lado).
function cvxCruzar(movs, stock, vendidos) {
  const enStock = (stock || []).filter(p => p && p.id && !p.vendido);
  const porId = new Map(enStock.map(p => [p.id, p]));
  const porImei = new Map();
  enStock.forEach(p => [p.imei, p.imei2].forEach(i => { const k = String(i || '').replace(/\D/g, ''); if (k.length === 15) porImei.set(k, p); }));
  const vend = (vendidos || []).filter(p => p && p.vendido);
  const vendIds = new Set(vend.map(p => p.id));

  const seguros = [], posibles = [];
  const usados = new Set();     // equipos ya propuestos como seguros
  (movs || []).forEach(m => {
    if (!cvxEsIngresoVenta(m)) return;
    const fecha = _cvxFechaMov(m);
    const base = { mov: m, movId: m.id || m._id || '', fecha, nombre: cvxNombreVenta(m) || 'Venta', monto: Number(m.montoEquipo) || Number(m.monto) || 0 };
    // 1) Atada a un equipo que sigue en stock
    const ids = cvxIds(m);
    const atado = ids.map(id => porId.get(id)).find(Boolean);
    if (atado && !usados.has(atado.id)) {
      usados.add(atado.id);
      seguros.push(Object.assign(base, { equipo: atado, por: 'atada' }));
      return;
    }
    // 2) El IMEI de un equipo que sigue en stock
    const conImei = cvxImeis(m).map(i => porImei.get(i)).find(Boolean);
    if (conImei && !usados.has(conImei.id)) {
      usados.add(conImei.id);
      seguros.push(Object.assign(base, { equipo: conImei, por: 'imei' }));
      return;
    }
    // Atada a un vendido (o con IMEI de uno): está bien descontada
    if (ids.some(id => vendIds.has(id))) return;
    // 3) Por modelo: solo ventas de equipo sin atar
    if (!cvxEsVentaEquipo(m) || ids.length) return;
    if (cvxImeis(m).some(i => vend.some(p => [p.imei, p.imei2].some(x => String(x || '') === i)))) return;
    const t = Date.parse(fecha) || 0;
    // ¿Hay un vendido del mismo modelo vendido esos días? Entonces se descontó por el Stock
    const yaDescontado = vend.some(p => cvxModeloCoincide(base.nombre, p) && Math.abs((Date.parse(p.fecha_venta || '') || 0) - t) < 3 * 864e5);
    if (yaDescontado) return;
    const cands = enStock.filter(p => cvxModeloCoincide(base.nombre, p) && (!p.fecha || !t || Date.parse(p.fecha) <= t));
    if (cands.length) posibles.push(Object.assign(base, { candidatos: cands }));
  });
  // Un equipo que ya salió como seguro no se ofrece en los posibles
  posibles.forEach(x => { x.candidatos = x.candidatos.filter(p => !usados.has(p.id)); });
  const ord = (a, b) => b.fecha.localeCompare(a.fecha);
  return { seguros: seguros.sort(ord), posibles: posibles.filter(x => x.candidatos.length).sort(ord) };
}

// ── Pantalla ────────────────────────────────────────────────
function _cvxNombreEq(p) {
  const marca = (typeof marcaCanon === 'function') ? marcaCanon(p.marca) : String(p.marca || '').trim();
  const repite = marca && String(p.modelo || '').toLowerCase().startsWith(marca.toLowerCase());
  return [repite ? '' : marca, p.modelo, p.almacenamiento, p.color].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim() || '(sin nombre)';
}
function _cvxDia(iso) {
  const d = new Date(iso);
  return isNaN(d) ? String(iso || '').slice(0, 10) : d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit' });
}
function _cvxPlata(n) { return '$' + Math.round(Number(n) || 0).toLocaleString('es-AR'); }
function _cvxVerPlata() { return typeof tpEsDueno !== 'function' || tpEsDueno(); }

function cvxAbrir() {
  if (typeof closeSheet === 'function') closeSheet();
  _cvx = { dias: (_cvx && _cvx.dias) || 60, res: null, movs: 0, ocultas: new Set(), cargando: false };
  document.getElementById('cvx-modal')?.remove();
  const m = document.createElement('div');
  m.id = 'cvx-modal';
  m.className = 'modal-overlay';
  m.innerHTML = `
  <div class="modal-card form-card" style="max-width:720px;width:100%">
    <div class="modal-header">
      <h3>🔎 Cruce con las ventas de la caja</h3>
      <button class="modal-close" onclick="cvxCerrar()">✕</button>
    </div>
    <div class="modal-body" style="display:flex;flex-direction:column;gap:10px">
      <p style="margin:0;color:var(--text3);font-size:13px">Busca equipos que se vendieron en la caja (por IMEI o por modelo) y siguen figurando en stock.</p>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
        <label for="cvx-dias" style="font-size:14px">Ventas de los últimos</label>
        <select id="cvx-dias" class="fi" style="width:auto" onchange="_cvx.dias = Number(this.value)">
          ${[30, 60, 90, 180].map(d => `<option value="${d}"${d === _cvx.dias ? ' selected' : ''}>${d} días</option>`).join('')}
        </select>
        <button type="button" class="btn-primary" id="cvx-buscar" onclick="cvxBuscar()">Buscar</button>
      </div>
      <div id="cvx-res"></div>
    </div>
  </div>`;
  m.addEventListener('click', e => { if (e.target === m) cvxCerrar(); });
  document.body.appendChild(m);
}
function cvxCerrar() { document.getElementById('cvx-modal')?.remove(); }

async function cvxBuscar() {
  if (!_cvx || _cvx.cargando) return;
  const res = document.getElementById('cvx-res');
  const btn = document.getElementById('cvx-buscar');
  _cvx.cargando = true;
  if (btn) { btn.disabled = true; btn.textContent = '⏳ Buscando…'; }
  if (res) res.innerHTML = '<p style="color:var(--text3)">Leyendo las ventas de la caja…</p>';
  try {
    const d = new Date(Date.now() - _cvx.dias * 864e5);
    // La caja anota el día en hora de Argentina ("2026-12-18")
    const desde = d.toLocaleString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).slice(0, 10);
    const [snap, vendidos] = await Promise.all([
      db.collection('caja_movimientos').where('fecha', '>=', desde).get(),
      (typeof cargarVendidos === 'function') ? cargarVendidos().catch(() => []) : Promise.resolve([]),
    ]);
    if (typeof cupoContar === 'function') cupoContar('caja_movimientos (cruce)', snap.size);
    const movs = snap.docs.map(x => Object.assign({ id: x.id }, x.data()));
    _cvx.movs = movs.length;
    _cvx.res = cvxCruzar(movs, (typeof STOCK !== 'undefined' ? STOCK : []), vendidos || []);
  } catch (e) {
    console.error('cruce de ventas:', e && e.code);
    const c = String((e && (e.code || e.message)) || '');
    if (res) res.innerHTML = `<p style="color:var(--red)">No se pudieron leer las ventas: ${/permission/i.test(c) ? 'tu usuario no tiene permiso para ver la caja' : /quota|exhausted/i.test(c) ? 'se terminó el cupo gratis de Firebase por hoy' : 'revisá la señal y probá de nuevo'}.</p>`;
    return;
  } finally {
    _cvx.cargando = false;
    if (btn) { btn.disabled = false; btn.textContent = 'Buscar de nuevo'; }
  }
  cvxPintar();
}

function cvxPintar() {
  const cont = document.getElementById('cvx-res');
  if (!cont || !_cvx || !_cvx.res) return;
  const plata = _cvxVerPlata();
  const { seguros, posibles } = _cvx.res;
  const vis = x => !_cvx.ocultas.has(x.movId + '|' + (x.equipo ? x.equipo.id : ''));
  const S = seguros.filter(vis), P = posibles.filter(x => !_cvx.ocultas.has(x.movId + '|'));
  const venta = x => `<small>Vendido el ${esc(_cvxDia(x.fecha))}: "${esc(x.nombre)}"${plata && x.monto ? ' · ' + esc(_cvxPlata(x.monto)) : ''}${x.mov.vendedor ? ' · ' + esc(x.mov.vendedor) : ''}${x.mov.clienteNombre ? ' · a ' + esc(x.mov.clienteNombre) : ''}</small>`;
  const eq = p => `<b>📱 ${esc(_cvxNombreEq(p))}</b><small>${esc([p.estado, p.imei ? 'IMEI …' + String(p.imei).slice(-5) : '', p.ubicacion, p.fecha ? 'cargado el ' + _cvxDia(p.fecha) : ''].filter(Boolean).join(' · '))}</small>`;
  const btns = (x, p) => `<div class="cvx-btns">
      <button type="button" class="btn-primary" onclick="cvxMarcarVendido('${esc(x.movId)}','${esc(p.id)}')">💰 Marcar vendido</button>
      <button type="button" class="btn-secondary" onclick="cvxVer('${esc(p.id)}')">Ver equipo</button>
    </div>`;
  const resumen = `<p class="cvx-resumen">Se revisaron ${_cvx.movs} movimientos de la caja de los últimos ${_cvx.dias} días.</p>`;
  if (!S.length && !P.length) {
    cont.innerHTML = resumen + '<p class="cvx-ok">✅ No encontré ventas de la caja con equipos que sigan en stock.</p>';
    return;
  }
  cont.innerHTML = resumen
    + (S.length ? `<h4 class="cvx-tit">🔴 Vendidos seguro, siguen en stock (${S.length})</h4>
      <p class="cvx-ayuda">La venta tiene el IMEI del equipo, o está atada a él.</p>`
      + S.map(x => `<div class="cvx-fila cvx-seguro">${eq(x.equipo)}${venta(x)}<small class="cvx-por">${x.por === 'imei' ? '🔑 Mismo IMEI' : '🔗 La venta es de este equipo'}</small>${btns(x, x.equipo)}
        <button type="button" class="cvx-no" onclick="cvxOcultar('${esc(x.movId)}','${esc(x.equipo.id)}')">No, este está en el local</button></div>`).join('') : '')
    + (P.length ? `<h4 class="cvx-tit">🟡 Posibles: mismo modelo (${P.length})</h4>
      <p class="cvx-ayuda">La venta se cargó a mano, sin elegir el equipo. Fijate cuál de estos fue (o ninguno).</p>`
      + P.map(x => `<div class="cvx-fila cvx-posible">${venta(x).replace('<small>', '<small class="cvx-venta">')}
        ${x.candidatos.map(p => `<div class="cvx-cand">${eq(p)}${btns(x, p)}</div>`).join('')}
        <button type="button" class="cvx-no" onclick="cvxOcultar('${esc(x.movId)}','')">No es ninguno de estos</button></div>`).join('') : '');
}

function cvxOcultar(movId, stockId) {
  if (!_cvx) return;
  _cvx.ocultas.add(movId + '|' + (stockId || ''));
  cvxPintar();
}
function cvxVer(id) {
  if (typeof openDetail !== 'function') return;
  openDetail(id);
  // La ficha está antes en la página: sin esto se abría DETRÁS del cruce.
  // Al pasarla al final queda arriba, y al cerrarla se vuelve al cruce.
  const det = document.getElementById('detail-modal');
  if (det && det.parentNode && document.body && det !== document.body.lastElementChild) document.body.appendChild(det);
}

// 💰 El equipo queda como vendido con los datos de la venta encontrada. La
// caja NO se toca: esa venta ya está cargada.
async function cvxMarcarVendido(movId, stockId) {
  if (typeof tpFrenar === 'function' && tpFrenar('stock', 'marcar equipos como vendidos')) return;
  const todos = _cvx && _cvx.res ? [..._cvx.res.seguros, ..._cvx.res.posibles] : [];
  const x = todos.find(y => y.movId === movId);
  const p = (typeof STOCK !== 'undefined' ? STOCK : []).find(y => y.id === stockId);
  if (!x || !p) { toast('Ese equipo ya no está en la lista', 'error'); return; }
  if (p.vendido) { toast('Ya figura como vendido', 'info'); return; }
  const m = x.mov;
  if (!confirm(`💰 ¿Marcar como VENDIDO?\n\n📱 ${_cvxNombreEq(p)}${p.imei ? '\nIMEI ' + p.imei : ''}\n\nCon la venta del ${_cvxDia(x.fecha)}: "${x.nombre}"\n\nLa caja no se toca (esa venta ya está cargada).`)) return;
  const upd = {
    vendido: true,
    fecha_venta: x.fecha || new Date().toISOString(),
    vendedor: m.vendedor || '',
    forma_pago: m.metodoPago || '',
    ventaCruceMov: movId,   // de qué movimiento de la caja salió
  };
  if (m.clienteNombre) upd.clienteNombre = m.clienteNombre;
  if (m.clienteTel) upd.clienteTel = m.clienteTel;
  if (m.clienteDni) upd.clienteDni = m.clienteDni;
  if (p.reservado) upd.reservado = false;
  if (Number(p.garantiaMeses) > 0) {
    const h = new Date(upd.fecha_venta); h.setMonth(h.getMonth() + Number(p.garantiaMeses));
    if (!isNaN(h)) upd.garantiaHasta = h.toISOString();
  }
  try {
    await db.collection('stock').doc(stockId).update(upd);
  } catch (e) {
    console.error('cruce de ventas (marcar):', e && e.code);
    toast('No se pudo marcar: ' + (/permission/i.test(String((e && (e.code || e.message)) || '')) ? 'tu usuario no tiene permiso' : 'revisá la señal'), 'error');
    return;
  }
  if (typeof movStock === 'function') movStock({ tipo: 'equipo', id: stockId, doc: p, cant: -1, motivo: 'venta', detalle: 'vendido en la caja sin descontar (cruce de ventas)' });
  Object.assign(p, upd);
  // Ese equipo y esa venta ya no se proponen
  _cvx.res.seguros = _cvx.res.seguros.filter(y => y.equipo.id !== stockId && y.movId !== movId);
  _cvx.res.posibles = _cvx.res.posibles.filter(y => y.movId !== movId)
    .map(y => Object.assign(y, { candidatos: y.candidatos.filter(c => c.id !== stockId) })).filter(y => y.candidatos.length);
  toast(`💰 ${_cvxNombreEq(p)}: vendido`, 'success');
  cvxPintar();
  if (typeof render === 'function') render();
}

(function _cvxEstilos() {
  if (typeof document === 'undefined' || !document.head || document.getElementById('cvx-css')) return;
  const s = document.createElement('style');
  s.id = 'cvx-css';
  s.textContent = `
  #cvx-modal .cvx-resumen{margin:0;color:var(--text3);font-size:12.5px}
  #cvx-modal .cvx-ok{font-weight:700;color:var(--grn)}
  #cvx-modal .cvx-tit{margin:10px 0 0;font-size:15px}
  #cvx-modal .cvx-ayuda{margin:0;color:var(--text3);font-size:12.5px}
  #cvx-modal .cvx-fila{border:1px solid var(--border);border-radius:12px;padding:10px 12px;display:flex;flex-direction:column;gap:4px}
  #cvx-modal .cvx-seguro{border-left:4px solid var(--red)}
  #cvx-modal .cvx-posible{border-left:4px solid #f59e0b}
  #cvx-modal .cvx-fila b{font-size:14.5px}
  #cvx-modal .cvx-fila small{display:block;color:var(--text3);font-size:12.5px}
  #cvx-modal .cvx-venta{color:var(--text)!important;font-size:13.5px!important;font-weight:600}
  #cvx-modal .cvx-por{font-weight:700;color:var(--red)!important}
  #cvx-modal .cvx-cand{border-top:1px dashed var(--border);padding-top:8px;margin-top:4px}
  #cvx-modal .cvx-btns{display:flex;gap:8px;flex-wrap:wrap;margin-top:6px}
  #cvx-modal .cvx-btns button{padding:8px 12px;font-size:13.5px}
  #cvx-modal .cvx-no{align-self:flex-start;border:0;background:none;color:var(--text3);font:inherit;font-size:12.5px;text-decoration:underline;padding:4px 0;cursor:pointer}
  `;
  document.head.appendChild(s);
})();
