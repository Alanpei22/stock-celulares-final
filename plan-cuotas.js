// ══════════════════════════════════════════════════════════════
//  🤝 PLAN EN CUOTAS: "se lleva el celu ahora y queda debiendo"
//  ─────────────────────────────────────────────────────────────
//  Alan (24/12): "¿podemos armar algo dentro del plan ahorro? Que yo
//  entrego ya el celu y me quedan debiendo algo de plata".
//  Es un plan más (colección `planes`) con `modalidad: 'llevaYa'`:
//   · el equipo sale del stock VENDIDO el mismo día;
//   · deja un anticipo (o nada) y el resto en CUOTAS CON FECHA;
//   · cada pago usa lo mismo que el plan ahorro: caja + código del
//     sistema anotado en la hoja (plan-entregas.js);
//   · lo arma SOLO el dueño (PIN o Face ID): es plata en la calle.
//  Acá están las cuentas, sin pantalla, para poder probarlas solas
//  (tests/test-plan-cuotas.js). La pantalla está en caja.js.
// ══════════════════════════════════════════════════════════════

const PQ_DIA = 864e5;

const pqEsLlevaYa = p => !!p && p.modalidad === 'llevaYa';

// 'AAAA-MM-DD' + días → 'AAAA-MM-DD' (al mediodía UTC: sin saltos por huso)
function pqSumarDias(iso, dias) {
  const t = Date.parse(String(iso || '').slice(0, 10) + 'T12:00:00Z');
  if (!Number.isFinite(t)) return '';
  return new Date(t + (Number(dias) || 0) * PQ_DIA).toISOString().slice(0, 10);
}

// El cronograma: `n` cuotas cada `cadaDias` días, la primera el `primera`.
// Los montos van redondeados a $100 y la última absorbe la diferencia, así
// la suma da EXACTO el saldo (antes de redondear, 3 cuotas de $100.000/3
// daban $99.999).
function pqArmar(saldo, n, cadaDias, primera) {
  saldo = Math.round(Number(saldo) || 0);
  n = Math.max(1, Math.min(48, Math.round(Number(n) || 1)));
  cadaDias = Math.max(1, Math.round(Number(cadaDias) || 30));
  if (saldo <= 0 || !primera) return [];
  let base = Math.round(saldo / n / 100) * 100;
  if (base * (n - 1) >= saldo || base <= 0) base = Math.floor(saldo / n);
  const out = [];
  for (let i = 0; i < n; i++) {
    const monto = i < n - 1 ? base : saldo - base * (n - 1);
    out.push({ n: i + 1, vence: pqSumarDias(primera, i * cadaDias), monto });
  }
  return out;
}

// Cómo viene cada cuota HOY. Lo pagado después del anticipo se aplica a las
// cuotas en orden (primero la más vieja), sin importar en qué fecha se pagó:
// si adelantó, ya tiene las siguientes cubiertas.
//   estado: 'pagada' | 'parcial' (algo puso, falta) | 'atrasada' | 'pendiente'
function pqEstado(plan, hoy) {
  const cuotas = Array.isArray(plan && plan.cuotas) ? plan.cuotas : [];
  const precio = Number(plan && plan.precioPactado) || 0;
  const pagado = Number(plan && plan.pagado) || 0;
  const anticipo = Number(plan && plan.anticipo) || 0;
  let resto = Math.max(0, pagado - anticipo);
  const dia = String(hoy || '').slice(0, 10);
  const lista = cuotas.map(c => {
    const monto = Number(c.monto) || 0;
    const puesto = Math.min(monto, resto);
    resto -= puesto;
    const falta = monto - puesto;
    const vencida = !!c.vence && !!dia && c.vence < dia;
    const estado = falta <= 0 ? 'pagada' : vencida ? 'atrasada' : puesto > 0 ? 'parcial' : 'pendiente';
    return { n: c.n, vence: c.vence, monto, puesto, falta, estado };
  });
  const atrasadas = lista.filter(c => c.estado === 'atrasada');
  const proxima = lista.find(c => c.falta > 0) || null;
  const debe = Math.max(0, precio - pagado);
  return {
    cuotas: lista,
    debe,
    atrasadas: atrasadas.length,
    montoAtrasado: atrasadas.reduce((s, c) => s + c.falta, 0),
    diasAtraso: atrasadas.length ? Math.max(0, Math.round((Date.parse(dia + 'T12:00:00Z') - Date.parse(atrasadas[0].vence + 'T12:00:00Z')) / PQ_DIA)) : 0,
    proxima,
    alDia: debe <= 0 || !atrasadas.length,
  };
}

// Cuántos días faltan para esa fecha (negativo = ya pasó)
const pqDiasPara = (vence, hoy) => Math.round((Date.parse(String(vence).slice(0, 10) + 'T12:00:00Z') - Date.parse(String(hoy).slice(0, 10) + 'T12:00:00Z')) / PQ_DIA);

// 'AAAA-MM-DD' → 'DD/MM/AAAA'
const pqFecha = iso => { const s = String(iso || '').slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s.split('-').reverse().join('/') : ''; };
const _pqPlata = n => '$' + Math.round(Number(n) || 0).toLocaleString('es-AR');
const _pqEsc = s => (typeof esc === 'function') ? esc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Lista de cuotas para la pantalla (el alta y el detalle del plan)
function pqCuotasHtml(cuotas) {
  if (!cuotas || !cuotas.length) return '';
  const et = { pagada: '✅ Pagada', parcial: '◐ A medias', atrasada: '⚠️ Atrasada', pendiente: '' };
  return `<div class="pq-lista">${cuotas.map(c => `<div class="pq-fila pq-${c.estado || 'pendiente'}">
    <span>Cuota ${c.n}</span><span>vence ${_pqEsc(pqFecha(c.vence))}</span><b>${_pqPlata(c.monto)}</b>
    <small>${c.estado ? et[c.estado] + (c.estado === 'parcial' || c.estado === 'atrasada' ? (c.puesto > 0 ? ` · falta ${_pqPlata(c.falta)}` : '') : '') : ''}</small>
  </div>`).join('')}</div>`;
}

// 🟢 El WhatsApp para recordarle la cuota al cliente: cambia si todavía no
// vence, si vence hoy o si ya se pasó. Sin cuotas pendientes devuelve ''.
function pqAvisoTexto(plan, hoy) {
  const e = pqEstado(plan, hoy);
  if (!e.proxima || e.debe <= 0) return '';
  const nom = String((plan.cliente && plan.cliente.nombre) || '').trim();
  const pila = (nom.includes(',') ? nom.split(',')[1] : nom).trim().split(/\s+/)[0] || '';
  const hola = `¡Hola${pila ? ' ' + pila.charAt(0).toUpperCase() + pila.slice(1).toLowerCase() : ''}! Te escribimos de TechPoint 👋`;
  const eq = [plan.equipo && plan.equipo.marca, plan.equipo && plan.equipo.modelo].filter(Boolean).join(' ');
  const del = eq ? ` del ${eq}` : '';
  const c = e.proxima, dia = String(hoy || '').slice(0, 10), total = (plan.cuotas || []).length;
  const cual = total > 1 ? `la cuota ${c.n} de ${total}${del}` : `el saldo${del}`;
  const pago = 'Podés pagar en el local o por transferencia (avisanos y te pasamos el alias). ¡Gracias!';
  if (e.atrasadas) return `${hola}\nTe recordamos que ${e.atrasadas === 1 ? `${cual} venció el ${pqFecha(c.vence)}` : `tenés ${e.atrasadas} cuotas vencidas${del}`}: ${_pqPlata(e.montoAtrasado)}.\n${pago}`;
  return `${hola}\nTe recordamos que ${c.vence === dia ? 'hoy vence' : `el ${pqFecha(c.vence)} vence`} ${cual}: ${_pqPlata(c.falta)}.\n${pago}`;
}

if (typeof module !== 'undefined') module.exports = { pqEsLlevaYa, pqSumarDias, pqArmar, pqEstado, pqFecha, pqCuotasHtml, pqAvisoTexto, pqDiasPara };
