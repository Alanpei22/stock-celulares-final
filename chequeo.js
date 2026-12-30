// ══════════════════════════════════════════════════════════════
//  chequeo.js — chequeo de caja obligatorio
//  ─────────────────────────────────────────────────────────────
//  El dueño configura horarios (14:00, 20:00…). Llegada la hora, la app se
//  traba en TODOS los celulares hasta que alguien cuente el efectivo. No hay
//  botón de cerrar: es el punto.
//
//  ── A ciegas ────────────────────────────────────────────────
//  La pantalla NUNCA muestra cuánto tendría que haber. Si el que cuenta ve el
//  número esperado, no está contando: está copiando. El esperado se guarda
//  aparte (`caja_chequeos_detalle`, que el empleado escribe pero no lee) y la
//  diferencia la mira el dueño después.
//
//  ── Dos colecciones a propósito ─────────────────────────────
//   · caja_chequeos          — QUE está hecho. Lo lee cualquiera: es lo que
//                              destraba la app en el resto de los celulares.
//   · caja_chequeos_detalle  — CUÁNTO había y cuánto tenía que haber.
//
//  ── Si falla el guardado ────────────────────────────────────
//  El chequeo se hizo igual: la persona contó la plata. Queda en la cola de
//  `chqPendientes` y la app se destraba. Trabarle el mostrador porque se cayó
//  internet sería el peor de los dos males (pasó con el cupo de Firebase).
//
//  Vive en las DOS páginas y es autosuficiente: index.html no carga caja.js.
// ══════════════════════════════════════════════════════════════
'use strict';

const _CHQ_CFG_KEY   = 'chqCfg';          // cache local de la config
const _CHQ_HECHOS    = 'chqHechos';       // { '2026-09-23': ['14:00'] }
const _CHQ_PEND      = 'chqPendientes';   // los que no se pudieron guardar
const _CHQ_RETIRO    = 'chqRetiro';       // retiro obligatorio sin hacer (retiro-caja.js)
const _CHQ_PRIMERO   = 'chqPrimero';      // { id, total }: el primer conteo no coincidió y se pidió otro
const _CHQ_MARGEN    = 500;               // hasta acá es redondeo (igual que FALTA_AVISO en api/chequeo-aviso.js)
const _CHQ_POSPUESTOS = 'chqPospuestos';  // { '2026-09-23_1400': <ISO> }
// Saltear no perdona el chequeo: lo patea 5 minutos. Sirve para terminar la
// venta que estabas haciendo, no para saltearlo y seguir todo el día.
const _CHQ_SALTEO_MIN = 5;
const _CHQ_DENOM     = [20000, 10000, 2000, 1000, 500, 200, 100];

let CHQ_CFG        = { activo: false, horarios: [] };
let _chqTimer      = null;
let _chqCfgListener = null;
let _chqEnganchado  = false;   // los handlers de la ventana, una sola vez
let _chqAbierto  = null;    // hora del chequeo que está trabando, o null
let _chqGuardando = false;
let _chqOido = null;        // mientras está trabado: ¿ya lo contaron en otro aparato?

// ── Reloj de acá ────────────────────────────────────────────
function _chqHoy()   { return (typeof _todayAR === 'function') ? _todayAR() : new Date().toISOString().slice(0, 10); }
function _chqAhora() {
  return new Date().toLocaleTimeString('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit', hour12: false,
  });
}
function _chqFmt(n) { return '$' + (Number(n) || 0).toLocaleString('es-AR'); }
function _chqId(fecha, hora) { return fecha + '_' + hora.replace(':', ''); }
function _chqLS(k, def) { try { return JSON.parse(localStorage.getItem(k)) || def; } catch { return def; } }
function _chqSet(k, v)  { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }

// El retiro obligatorio de HOY que falta anotar en este aparato, o null
function _chqRetiroPendiente() {
  const p = _chqLS(_CHQ_RETIRO, null);
  return p && p.fecha === _chqHoy() && p.contado > 0 ? p : null;
}

// ── Qué ya se hizo hoy ──────────────────────────────────────
function _chqHechosHoy() {
  const d = _chqLS(_CHQ_HECHOS, {});
  return d[_chqHoy()] || [];
}
function _chqMarcar(hora) {
  const d = _chqLS(_CHQ_HECHOS, {});
  const hoy = _chqHoy();
  d[hoy] = (d[hoy] || []).concat(hora).filter((v, i, a) => a.indexOf(v) === i);
  // Los días viejos no sirven para nada
  Object.keys(d).forEach(k => { if (k < hoy) delete d[k]; });
  _chqSet(_CHQ_HECHOS, d);
}

// ── Salteos: el chequeo vuelve a los 5 minutos ──────────────
function _chqPospuestoHasta(hora) {
  const d = _chqLS(_CHQ_POSPUESTOS, {});
  const iso = d[_chqId(_chqHoy(), hora)];
  if (!iso) return 0;
  const t = Date.parse(iso);
  return t > Date.now() ? t : 0;
}
function _chqPosponer(hora, iso) {
  const d = _chqLS(_CHQ_POSPUESTOS, {});
  const hoy = _chqHoy();
  d[_chqId(hoy, hora)] = iso;
  Object.keys(d).forEach(k => { if (k.slice(0, 10) < hoy) delete d[k]; });
  _chqSet(_CHQ_POSPUESTOS, d);
}

// ── Config ──────────────────────────────────────────────────
//  El horario tiene que llegarle a TODOS los celulares, y rápido.
//
//  La primera versión leía la config UNA vez y la cacheaba 6 horas. Resultado:
//  el chequeo aparecía solo en el celular donde se había configurado, y los
//  demás seguían trabajando con la config vieja hasta que se vencía el caché.
//  Eso no es un chequeo obligatorio, es una sugerencia.
//
//  Ahora es un listener sobre UN documento: cuesta una lectura al abrir la app
//  (lo mismo que costaba el .get()) más una por cada vez que se cambian los
//  horarios. Nada que ver con enganchar una colección entera, que es lo que el
//  cupo no perdona.
function _chqSemilla() {
  // Lo último que se supo, para no arrancar en blanco mientras llega Firestore.
  const cache = _chqLS(_CHQ_CFG_KEY, null);
  if (cache && cache.cfg) CHQ_CFG = cache.cfg;
  return CHQ_CFG;
}

function _chqEscucharCfg() {
  if (_chqCfgListener) return;
  try {
    _chqCfgListener = db.collection('config').doc('chequeoCaja').onSnapshot(snap => {
      CHQ_CFG = snap.exists ? _chqNormalizar(snap.data()) : { activo: false, horarios: [] };
      _chqSet(_CHQ_CFG_KEY, { t: Date.now(), cfg: CHQ_CFG });
      // Si el dueño apagó el chequeo o sacó ese horario desde su celular, el
      // que está trabado tiene que destrabarse solo. Si no, hay que ir local
      // por local a contar plata por un horario que ya no existe.
      if (_chqAbierto && !(CHQ_CFG.activo && CHQ_CFG.horarios.indexOf(_chqAbierto) >= 0)) {
        _chqDestrabar();
      }
      _chqRevisar();
    }, e => { console.warn('[chequeo] config:', e); });
  } catch (e) { console.warn('[chequeo] config:', e); }
}

function _chqNormalizar(d) {
  const horarios = (Array.isArray(d && d.horarios) ? d.horarios : [])
    .map(h => String(h).trim())
    .filter(h => /^([01]\d|2[0-3]):[0-5]\d$/.test(h))
    .filter((v, i, a) => a.indexOf(v) === i)
    .sort();
  const out = { activo: !!(d && d.activo) && horarios.length > 0, horarios };
  // 🏧 Tiene que haber menos de `maximo` (retiro-caja.js). Sin poner vale el de
  // siempre (100.000); 0 = apagado. Los `fondo` y `tope` viejos no se usan más.
  if (d && d.maximo != null) out.maximo = Math.max(0, Math.round(Number(d.maximo) || 0));
  if (d && d.retiroEmpleados === true) out.retiroEmpleados = true;
  return out;
}

// ── El que manda: ¿hay algo pendiente ahora? ────────────────
// Devuelve el ÚLTIMO horario que ya pasó, si no se hizo. Los anteriores no se
// piden más: contar ahora ya dice cómo está la caja. Antes devolvía el primero
// y, con cuatro horarios, abrir la app a la tarde hacía contar la misma plata
// tres o cuatro veces seguidas.
function _chqPendiente() {
  if (!CHQ_CFG.activo) return null;
  const ahora = _chqAhora();
  const h = CHQ_CFG.horarios.filter(x => x <= ahora).pop();
  return h && _chqHechosHoy().indexOf(h) === -1 && !_chqPospuestoHasta(h) ? h : null;
}

// ── Ciclo ───────────────────────────────────────────────────
function initChequeoCaja() {
  if (typeof db === 'undefined' || !db) return;
  _chqReintentar();
  _chqSemilla();
  _chqEscucharCfg();
  _chqRevisar();
  clearInterval(_chqTimer);
  _chqTimer = setInterval(_chqRevisar, 60 * 1000);
  if (_chqEnganchado) return;
  _chqEnganchado = true;
  // El celular pasa el día en el bolsillo: al desbloquearlo, al volver a la
  // pestaña y al recuperar internet hay que mirar de nuevo. El setInterval
  // solo no alcanza: el navegador lo congela con la app en segundo plano.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) _chqRevisar(); });
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('focus',  () => _chqRevisar());
    window.addEventListener('online', () => { _chqReintentar(); _chqRevisar(); });
  }
}

// Al cerrar sesión se sueltan los listeners (lo llama signOut en auth.js).
if (typeof window !== 'undefined') {
  window._chequeoCleanup = function() {
    try { if (_chqCfgListener) _chqCfgListener(); } catch {}
    _chqCfgListener = null;
    _chqDejarDeOir();
    clearInterval(_chqTimer);
    _chqTimer = null;
  };
}

async function _chqRevisar() {
  if (_chqAbierto === 'retiro' && !_chqRetiroPendiente()) _chqDestrabar();   // ya lo anotaron en la caja
  if (_chqAbierto || _chqGuardando) return;
  // 🏧 Primero, el retiro que quedó sin hacer: recargar o irse a Stock no lo saltea
  if (_chqRetiroPendiente()) {
    if (typeof rtPendienteMostrar === 'function') { if (_chqEnCaja()) rtPendienteMostrar(); } else _chqTrabar('retiro');
    return;
  }
  if (typeof rtPendienteMostrar === 'function') rtPendienteMostrar();   // cierra el cartel si se hizo en otra ventana
  const hora = _chqPendiente();
  if (!hora) return;
  // Puede haberlo hecho otro celular hace un minuto: una lectura antes de
  // trabarle el mostrador a alguien.
  let salteadoAntes = false;
  try {
    const snap = await db.collection('caja_chequeos').doc(_chqId(_chqHoy(), hora)).get();
    if (snap.exists) {
      const d = snap.data() || {};
      const hasta = d.repetirDesde ? Date.parse(d.repetirDesde) : 0;
      // Sin `repetirDesde` es un conteo de verdad: listo por hoy.
      if (!hasta) { _chqMarcar(hora); return; }
      // Salteado hace poco: se respeta en TODOS los celulares, no solo en el
      // que lo salteó.
      if (Date.now() < hasta) { _chqPosponer(hora, d.repetirDesde); return; }
      salteadoAntes = true;   // se venció el salteo: vuelve a pedirlo
    }
  } catch (e) { console.warn('[chequeo] revisar:', e); }
  _chqTrabar(hora, salteadoAntes);
}

// ══════════════════════════════════════════════════════════════
//  LA PANTALLA QUE TRABA
// ══════════════════════════════════════════════════════════════
function _chqEnCaja() { return typeof _getCierreEsperado === 'function'; }

// ── No coincide: que cuente otra vez ────────────────────────
//  (Alan, 30/12.) Muchas veces falta porque se contó mal un billete. Se avisa
//  que NO COINCIDE y nada más: ni cuánto, ni si falta o sobra, porque con eso
//  se acomoda el conteo. Se pide UNA sola vez por chequeo (queda anotado en el
//  aparato, recargar no da otro intento): si no, probando números se llega al
//  que "da bien". El segundo conteo vale, dé lo que dé, y el dueño ve los dos.
function _chqPrimero(hora) {
  const p = _chqLS(_CHQ_PRIMERO, null);
  return p && p.id === _chqId(_chqHoy(), hora) ? p : null;
}
// true = coincide · false = no · null = no se puede saber (se sigue de largo)
async function _chqCoincide(hora, total, apertura, movEfecNeto) {
  if (movEfecNeto === null) return null;
  if (apertura !== null) return Math.abs(total - apertura - movEfecNeto) <= _CHQ_MARGEN;
  // El celular del empleado no tiene la apertura: contesta el server, sí o no.
  // Sin internet o si tarda, no se traba a nadie por esto.
  if (typeof apiFetch !== 'function') return null;
  try {
    const pregunta = apiFetch('/api/chequeo-aviso', { method: 'POST',
      body: JSON.stringify({ id: _chqId(_chqHoy(), hora), revisar: true, contado: total, movEfecNeto }) }).then(r => r.json());
    const d = await Promise.race([pregunta, new Promise(ok => setTimeout(() => ok(null), 5000))]);
    return d && typeof d.coincide === 'boolean' ? d.coincide : null;
  } catch { return null; }
}
const _chqHtmlNoCoincide = () => `
      <p class="chq-otravez chq-nocoincide" role="alert"><b>⚠️ No coincide</b> Contá otra vez, billete por billete.
        Si quedó algo sin anotar (una venta, un gasto), ponelo en la nota.</p>`;

function _chqTrabar(hora, salteadoAntes, recuento) {
  if (_chqAbierto) return;
  _chqAbierto = hora;
  // Si estaban mirando otro día, la cuenta (y el retiro) salía con los
  // movimientos de ese día: se vuelve a hoy
  if (_chqEnCaja() && typeof currentDate !== 'undefined' && currentDate !== _chqHoy() && typeof setDate === 'function') setDate(_chqHoy());
  if (hora !== 'retiro' && !recuento) _chqOirOtros(hora);
  let ov = document.getElementById('chq-overlay');
  if (!ov) {
    ov = document.createElement('div');
    ov.id = 'chq-overlay';
    ov.className = 'chq-overlay';
    document.body.appendChild(ov);
  }
  ov.innerHTML = _chqEnCaja() ? _chqHtmlContar(hora, salteadoAntes) : _chqHtmlIrACaja(hora, salteadoAntes);
  ov.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  // El teclado del PIN (para saltear) vive muy por debajo de esta pantalla:
  // sin esta clase se abre DETRÁS y no se puede ni tocar. Ver style.css.
  try { document.body.classList.add('chq-trabado'); } catch {}
  if (_chqEnCaja()) _chqTotal();
}

// A la hora del chequeo se traban TODOS los aparatos. Antes, cuando uno
// contaba, los demás seguían con la pantalla abierta hasta recargar: contaban
// otra vez y, si había más de $200.000, la app los obligaba a OTRO retiro por
// la misma plata (visto el 30/12). Ahora, mientras está trabado, escucha ese
// documento: apenas alguien cuenta (o el dueño posterga), se destraba solo.
function _chqOirOtros(hora) {
  _chqDejarDeOir();
  try {
    _chqOido = db.collection('caja_chequeos').doc(_chqId(_chqHoy(), hora)).onSnapshot(snap => {
      // Con el conteo de ESTE aparato en marcha, sigue su propio camino
      if (!snap.exists || _chqGuardando || _chqAbierto !== hora) return;
      const d = snap.data() || {};
      const hasta = d.repetirDesde ? Date.parse(d.repetirDesde) : 0;
      if (hasta && Date.now() >= hasta) return;       // un salteo que ya venció
      if (hasta) _chqPosponer(hora, d.repetirDesde); else _chqMarcar(hora);
      _chqDestrabar();
      if (typeof toast === 'function') toast(hasta ? 'El dueño postergó el chequeo' : `✅ Ya contó la caja ${d.cargadoPor || 'otro aparato'}`, 'info');
    }, e => { console.warn('[chequeo] otros:', e && e.code); });
  } catch (e) { console.warn('[chequeo] otros:', e); }
}
function _chqDejarDeOir() { try { if (_chqOido) _chqOido(); } catch {} _chqOido = null; }

// En index.html no están los movimientos del día, así que la cuenta no se
// puede hacer acá. Se traba igual y se manda a la caja.
function _chqHtmlIrACaja(hora, salteadoAntes) {
  if (hora === 'retiro') return `
    <div class="chq-box">
      <div class="chq-ico">🏧</div>
      <h2 class="chq-ttl">Falta hacer el retiro de caja</h2>
      <p class="chq-sub">Hay que separar la plata y anotarlo para poder seguir usando la app.</p>
      <button class="chq-ok" onclick="location.href='caja.html'">Ir a la caja</button>
    </div>`;
  return `
    <div class="chq-box">
      <div class="chq-ico">🔒</div>
      <h2 class="chq-ttl">Chequeo de caja de las ${hora}</h2>
      ${salteadoAntes ? '<p class="chq-otravez">Lo salteaste hace un rato. Ahora hay que contar.</p>' : ''}
      <p class="chq-sub">Hay que contar el efectivo para poder seguir usando la app.</p>
      <button class="chq-ok" onclick="location.href='caja.html'">Ir a la caja y contar</button>
    </div>`;
}

function _chqHtmlContar(hora, salteadoAntes) {
  const filas = _CHQ_DENOM.map(d => `
    <div class="chq-row">
      <span class="chq-denom">$${d.toLocaleString('es-AR')}</span>
      <div class="chq-counter">
        <button type="button" class="chq-pm" onclick="_chqMas(${d},-1)">−</button>
        <input class="chq-inp" id="chq-b-${d}" type="number" value="0" min="0" inputmode="numeric" oninput="_chqTotal()">
        <button type="button" class="chq-pm" onclick="_chqMas(${d},1)">+</button>
      </div>
      <span class="chq-sub-val" id="chq-s-${d}">$0</span>
    </div>`).join('');
  return `
    <div class="chq-box">
      <div class="chq-ico">🧾</div>
      <h2 class="chq-ttl">Chequeo de caja de las ${hora}</h2>
      ${_chqPrimero(hora) ? _chqHtmlNoCoincide() : salteadoAntes ? '<p class="chq-otravez">Lo salteaste hace un rato. Ahora hay que contar.</p>' : ''}
      <p class="chq-sub">Contá el efectivo que hay ahora. La app sigue cuando termines.</p>
      <div class="chq-rows">${filas}</div>
      <div class="chq-total-row"><span>Contaste</span><b id="chq-total">$0</b></div>
      <input id="chq-notas" class="chq-notas" type="text" maxlength="120"
             placeholder="Nota (opcional): falta un vuelto, saqué para el flete…">
      <button class="chq-ok" id="chq-ok" onclick="_chqGuardar()">Confirmar el conteo</button>
      <button class="chq-link" onclick="_chqSaltear()">Soy el dueño — postergar ${_CHQ_SALTEO_MIN} minutos</button>
    </div>`;
}

function _chqMas(denom, delta) {
  const i = document.getElementById('chq-b-' + denom);
  if (!i) return;
  i.value = Math.max(0, (parseInt(i.value, 10) || 0) + delta);
  _chqTotal();
}

function _chqContado() {
  let total = 0;
  const billetes = {};
  _CHQ_DENOM.forEach(d => {
    const i = document.getElementById('chq-b-' + d);
    const c = i ? (parseInt(i.value, 10) || 0) : 0;
    billetes[d] = c;
    total += c * d;
  });
  return { total, billetes };
}

function _chqTotal() {
  const { total } = _chqContado();
  _CHQ_DENOM.forEach(d => {
    const i = document.getElementById('chq-b-' + d);
    const s = document.getElementById('chq-s-' + d);
    if (s) s.textContent = _chqFmt((parseInt(i && i.value, 10) || 0) * d);
  });
  const t = document.getElementById('chq-total');
  if (t) t.textContent = _chqFmt(total);
}

function _chqDestrabar() {
  _chqDejarDeOir();
  const ov = document.getElementById('chq-overlay');
  if (ov) ov.classList.add('hidden');
  document.body.style.overflow = '';
  try { document.body.classList.remove('chq-trabado'); } catch {}
  _chqAbierto = null;
}

// ── Guardar ─────────────────────────────────────────────────
async function _chqGuardar() {
  if (_chqGuardando || !_chqAbierto) return;
  const hora = _chqAbierto;
  const { total, billetes } = _chqContado();
  const notas = (document.getElementById('chq-notas')?.value || '').trim() || null;
  _chqGuardando = true;
  const btn = document.getElementById('chq-ok');
  if (btn) { btn.disabled = true; btn.textContent = 'Guardando…'; }

  await _chqAbrirCaja(total, billetes);
  // La apertura del día es plata: con cuenta de empleado no está cargada, y
  // las reglas no se la dan. Se guarda lo que ESTE celular sabe y el dueño
  // completa la cuenta cuando mira los chequeos con su cuenta.
  const apertura = (typeof ARQUEO !== 'undefined' && ARQUEO) ? (Number(ARQUEO.total) || 0) : null;
  const esperadoCrudo = (typeof _getCierreEsperado === 'function') ? _getCierreEsperado() : null;
  const movEfecNeto = esperadoCrudo === null ? null : esperadoCrudo - (apertura || 0);
  const esperado = (apertura === null || movEfecNeto === null) ? null : apertura + movEfecNeto;

  const primero = _chqPrimero(hora);
  if (!primero && await _chqCoincide(hora, total, apertura, movEfecNeto) === false) {
    _chqSet(_CHQ_PRIMERO, { id: _chqId(_chqHoy(), hora), total });
    _chqGuardando = false;
    if (_chqAbierto !== hora) return;   // mientras tanto el dueño lo apagó
    const ov = document.getElementById('chq-overlay');
    ov.innerHTML = _chqHtmlContar(hora);   // de cero: con los números puestos se confirma sin contar
    ov.scrollTop = 0;
    const n = document.getElementById('chq-notas');
    if (n && notas) n.value = notas;
    _chqTotal();
    if (_chqOido) _chqOirOtros(hora);   // por si otro aparato contó justo mientras se revisaba
    return;
  }

  const base = {
    fecha: _chqHoy(), hora, cuando: new Date().toISOString(), notas,
    ...(typeof tpFirma === 'function' ? tpFirma() : {}),
  };
  const detalle = { ...base, contado: total, billetes, apertura, movEfecNeto, esperado,
                    diferencia: esperado === null ? null : total - esperado,
                    ...(primero ? { primerConteo: primero.total } : {}),
                    // para que el aviso de Telegram diga si hay que retirar
                    ...(typeof _rtMaximo === 'function' && _rtMaximo() > 0 ? { maximo: _rtMaximo() } : {}) };

  const ok = await _chqEscribir(base, detalle);
  _chqMarcar(hora);
  _chqDestrabar();
  _chqGuardando = false;
  if (btn) { btn.disabled = false; btn.textContent = 'Confirmar el conteo'; }

  if (typeof toast === 'function') {
    if (!ok) toast('Chequeo tomado. Se guarda cuando vuelva la conexión', 'info');
    else if (typeof tpEsDueno === 'function' && tpEsDueno() && detalle.diferencia !== null) {
      const d = detalle.diferencia;
      toast(d === 0 ? '✅ Chequeo justo: ' + _chqFmt(total)
                    : `Chequeo guardado · ${d > 0 ? 'sobra' : 'falta'} ${_chqFmt(Math.abs(d))}`,
            d === 0 ? 'success' : 'error');
    } else toast('✅ Chequeo guardado: ' + _chqFmt(total), 'success');
  }
  // 🏧 Si hay de más en billetes grandes, qué separar
  if (typeof rtOfrecer === 'function') rtOfrecer({ contado: total, billetes, hora });
}

// Aviso por Telegram con el resultado del chequeo.
// El mensaje lo arma el SERVER desde lo que quedó guardado, no el celular:
//  · el celular del empleado no sabe cuánto tendría que haber (la apertura del
//    día es plata y las reglas no se la dan);
//  · un control que se puede editar desde el aparato que se está controlando
//    no controla nada.
function _chqAvisar(id) {
  try {
    if (typeof getNotifConfig === 'function' && getNotifConfig()?.telegram?.enabled === false) return;
    if (typeof apiFetch !== 'function') return;
    apiFetch('/api/chequeo-aviso', { method: 'POST', body: JSON.stringify({ id }) }).catch(() => {});
  } catch { /* un aviso nunca rompe el mostrador */ }
}

// Chequeo con la caja del día SIN ABRIR: el conteo sirve de apertura. Antes se
// hacía el retiro igual y después, al abrir, se contaba la plata que quedaba:
// la app restaba el retiro de nuevo y la caja daba en negativo (30/12).
// Solo quien puede abrir la caja; sin conexión o si ya está abierta, nada.
async function _chqAbrirCaja(contado, billetes) {
  if (typeof ARQUEO === 'undefined' || ARQUEO || !_chqEnCaja()) return;
  if (typeof tpPuede === 'function' && !tpPuede('cierre')) return;
  try {
    const ref = db.collection('caja_arqueos').doc(_chqHoy());
    const doc = await ref.get();
    if (doc.exists) { ARQUEO = doc.data(); return; }   // la abrió otro recién
    const neto = Math.round((typeof _getCierreEsperado === 'function' && Number(_getCierreEsperado())) || 0);   // lo que ya se vendió en efectivo antes de abrir
    const ahora = new Date();
    const a = { billetes: neto ? {} : billetes, total: Math.max(0, contado - neto), fecha: _chqHoy(), savedAt: ahora.toISOString(), horaAR: _chqAhora(),
      vendedor: localStorage.getItem('cajaVendedor') || (typeof tpFirma === 'function' && tpFirma().cargadoPor) || '', desdeChequeo: true };
    await ref.set(a);
    ARQUEO = a;
    try { await db.collection('caja_config').doc('nextOpening').set({ usado: true }, { merge: true }); } catch {}
    if (typeof closeArqueoModal === 'function') closeArqueoModal();
    if (typeof renderStats === 'function') renderStats();
    if (typeof tgNotify === 'function') tgNotify(`🔓 <b>Caja abierta</b> con ${tgMonto(a.total)} (salió del chequeo: no se había hecho la apertura)\n👤 ${esc(a.vendedor || '—')} · 🕐 ${tgHora()}`);
  } catch (e) { console.warn('[chequeo] apertura:', e && (e.code || e.message)); }
}

async function _chqEscribir(base, detalle) {
  const id = _chqId(base.fecha, base.hora);
  try {
    await db.collection('caja_chequeos').doc(id).set(base);
    // El detalle es aparte y puede fallar por permisos sin que importe:
    // lo que destraba la app es el de arriba.
    try { await db.collection('caja_chequeos_detalle').doc(id).set(detalle); } catch (e) { console.warn('[chequeo] detalle:', e); }
    _chqAvisar(id);
    return true;
  } catch (e) {
    console.warn('[chequeo] guardar:', e);
    const pend = _chqLS(_CHQ_PEND, []);
    pend.push({ base, detalle });
    _chqSet(_CHQ_PEND, pend);
    return false;
  }
}

async function _chqReintentar() {
  const pend = _chqLS(_CHQ_PEND, []);
  if (!pend.length) return;
  const quedan = [];
  for (const p of pend) {
    const id = _chqId(p.base.fecha, p.base.hora);
    try {
      await db.collection('caja_chequeos').doc(id).set(p.base);
      try { await db.collection('caja_chequeos_detalle').doc(id).set(p.detalle); } catch {}
      _chqAvisar(id);   // el que quedó en la cola también se avisa
    } catch { quedan.push(p); }
  }
  _chqSet(_CHQ_PEND, quedan);
}

// ── Saltear = POSTERGAR 5 minutos (solo dueño, con PIN) ─────
// Es para terminar la venta que estabas haciendo, no para saltearlo y seguir
// todo el día: a los 5 minutos el chequeo vuelve solo, en todos los celulares.
// Sin esta salida, un horario mal puesto deja el mostrador trabado hasta que
// alguien llegue con la computadora. Queda registrado que se salteó y quién.
function _chqSaltear() {
  if (typeof tpEsDueno === 'function' && !tpEsDueno()) {
    if (typeof toast === 'function') toast('Saltear el chequeo es solo del dueño', 'error');
    return;
  }
  const pedirPin = (typeof requireCajaOwnerPin === 'function') ? requireCajaOwnerPin
                 : (typeof requireOwnerPin === 'function') ? requireOwnerPin : null;
  if (!pedirPin) { _chqHacerSalteo(); return; }
  pedirPin(() => _chqHacerSalteo(), 'PIN para saltear el chequeo');
}

async function _chqHacerSalteo() {
  const hora = _chqAbierto;
  if (!hora) return;
  const repetirDesde = new Date(Date.now() + _CHQ_SALTEO_MIN * 60 * 1000).toISOString();
  const base = {
    fecha: _chqHoy(), hora, cuando: new Date().toISOString(), salteado: true, notas: null,
    repetirDesde,   // ← esto es lo que hace que vuelva, acá y en el resto
    ...(typeof tpFirma === 'function' ? tpFirma() : {}),
  };
  await _chqEscribir(base, { ...base, contado: null, esperado: null, diferencia: null });
  // OJO: no va `_chqMarcar` — eso lo daría por hecho. Solo se posterga.
  _chqPosponer(hora, repetirDesde);
  _chqDestrabar();
  if (typeof toast === 'function') toast(`Postergado ${_CHQ_SALTEO_MIN} minutos`, 'info');
}

// ══════════════════════════════════════════════════════════════
//  CONFIGURACIÓN (modo dueño)
// ══════════════════════════════════════════════════════════════
let _chqCfgEdit = null;

function openChequeoConfig() {
  if (typeof tpFrenarEmpleado === 'function' && tpFrenarEmpleado('La configuración del chequeo')) return;
  if (typeof closeSheet === 'function') closeSheet();
  // No hace falta releer: el listener de arriba mantiene CHQ_CFG al día.
  _chqCfgEdit = { activo: CHQ_CFG.activo, horarios: CHQ_CFG.horarios.slice(), retiroEmpleados: !!CHQ_CFG.retiroEmpleados,
    maximo: CHQ_CFG.maximo != null ? CHQ_CFG.maximo : (typeof RT_MAXIMO !== 'undefined' ? RT_MAXIMO : 100000) };
  let m = document.getElementById('chq-cfg-modal');
  if (!m) {
    m = document.createElement('div');
    m.id = 'chq-cfg-modal';
    m.className = 'chq-cfg-modal';
    document.body.appendChild(m);
  }
  m.classList.remove('hidden');
  _chqCfgPintar();
}

function closeChequeoConfig() {
  document.getElementById('chq-cfg-modal')?.classList.add('hidden');
}

function _chqCfgPintar() {
  const m = document.getElementById('chq-cfg-modal');
  if (!m) return;
  // Cada horario se cambia ahí mismo (antes había que borrarlo y cargarlo de nuevo)
  const filas = _chqCfgEdit.horarios.length
    ? _chqCfgEdit.horarios.map((h, i) => `<div class="chq-hora"><input type="time" id="chq-cfg-h-${i}" value="${h}" aria-label="Horario ${i + 1}">
        <button type="button" onclick="_chqCfgQuitar(${i})" aria-label="Quitar el horario ${h}">✕</button></div>`).join('')
    : '<span class="chq-vacio">Sin horarios todavía</span>';
  m.innerHTML = `
    <div class="chq-cfg-box">
      <div class="chq-cfg-hd">
        <h2>⏰ Chequeo de caja</h2>
        <button type="button" class="chq-cfg-x" onclick="closeChequeoConfig()">✕</button>
      </div>
      <p class="chq-cfg-txt">A la hora que pongas, la app se traba en todos los
        celulares hasta que alguien cuente el efectivo. El que cuenta no ve
        cuánto tendría que haber: eso lo mirás vos después. Si no coincide, le
        pide contar otra vez, sin decirle cuánto.</p>
      <label class="chq-cfg-sw">
        <input type="checkbox" id="chq-cfg-activo" ${_chqCfgEdit.activo ? 'checked' : ''}>
        <span>Chequeo obligatorio</span>
      </label>
      <div class="chq-cfg-lbl">Horarios</div>
      <div class="chq-horas">${filas}</div>
      <button type="button" class="chq-mas" onclick="_chqCfgAgregar()">＋ Agregar otro horario</button>
      <label class="chq-cfg-lbl" for="chq-cfg-max">Siempre menos de este monto en la caja</label>
      <input type="number" class="chq-fondo" id="chq-cfg-max" inputmode="numeric" min="0" placeholder="Sin retiros" value="${_chqCfgEdit.maximo || ''}" oninput="_chqCfgEjemplo()">
      <div class="chq-ejemplo" id="chq-cfg-ej" role="status"></div>
      <label class="chq-cfg-sw">
        <input type="checkbox" id="chq-cfg-retemp" ${_chqCfgEdit.retiroEmpleados ? 'checked' : ''}>
        <span>Un empleado puede hacer otros retiros desde el menú, sin tu PIN</span>
      </label>
      <button class="chq-ok" onclick="guardarChequeoConfig()">Guardar</button>
    </div>`;
  _chqCfgEjemplo();
}

// Qué va a pasar con el número que se está poniendo: el campo va sin puntos y
// un cero de menos no se notaba hasta el retiro (Alan, 30/12)
function _chqEjemploTexto(max) {
  if (!(max > 0)) return 'Vacío: no se pide ningún retiro.';
  return `Si al contar hay ${_chqFmt(max)} o más, la app obliga a separar billetes de $20.000 y $10.000 hasta que quede menos. `
    + `Los de $2.000 o menos no se tocan, aunque sumen más. Lo anota el que contó, sin tu PIN, y te llega por Telegram.${max < 50000 ? ' ⚠️ Es poco: ¿no falta un cero?' : ''}`;
}
function _chqCfgEjemplo() {
  const n = id => parseInt(String((document.getElementById(id) || {}).value || '').replace(/[^\d]/g, ''), 10) || 0;
  const el = document.getElementById('chq-cfg-ej');
  if (el) el.textContent = _chqEjemploTexto(n('chq-cfg-max'));
}

// Lo que está escrito en la pantalla → _chqCfgEdit (antes de volver a pintar o guardar)
function _chqCfgLeer() {
  const v = id => document.getElementById(id);
  _chqCfgEdit.activo = !!v('chq-cfg-activo')?.checked;
  _chqCfgEdit.horarios = _chqCfgEdit.horarios.map((h, i) => (v('chq-cfg-h-' + i) ? v('chq-cfg-h-' + i).value : h));
  if (v('chq-cfg-max')) _chqCfgEdit.maximo = parseInt(String(v('chq-cfg-max').value).replace(/[^\d]/g, ''), 10) || 0;
  if (v('chq-cfg-retemp')) _chqCfgEdit.retiroEmpleados = !!v('chq-cfg-retemp').checked;
}
// Un horario que todavía no esté, dos horas después del último
function _chqHoraNueva(horarios) {
  const hay = (horarios || []).filter(Boolean).slice().sort();
  let h = hay.length ? Number(hay[hay.length - 1].slice(0, 2)) + 2 : 14;
  if (h > 20) h = 11;
  let t = String(h).padStart(2, '0') + ':00';
  while (hay.indexOf(t) >= 0) { h = (h + 1) % 24; t = String(h).padStart(2, '0') + ':00'; }
  return t;
}
function _chqCfgAgregar() {
  _chqCfgLeer();
  _chqCfgEdit.horarios.push(_chqHoraNueva(_chqCfgEdit.horarios));
  _chqCfgPintar();
  document.getElementById('chq-cfg-h-' + (_chqCfgEdit.horarios.length - 1))?.focus();
}

function _chqCfgQuitar(i) {
  _chqCfgLeer();
  _chqCfgEdit.horarios.splice(i, 1);
  _chqCfgPintar();
}

async function guardarChequeoConfig() {
  _chqCfgLeer();
  const activo = _chqCfgEdit.activo;
  const cfg = _chqNormalizar(_chqCfgEdit);
  if (activo && !cfg.horarios.length) {
    if (typeof toast === 'function') toast('Agregá al menos un horario', 'error');
    return;
  }
  try {
    await db.collection('config').doc('chequeoCaja').set(cfg, { merge: false });
    CHQ_CFG = cfg;
    _chqSet(_CHQ_CFG_KEY, { t: Date.now(), cfg });
    closeChequeoConfig();
    if (typeof toast === 'function') {
      toast(cfg.activo ? '⏰ Chequeo obligatorio a las ' + cfg.horarios.join(', ') : 'Chequeo desactivado', 'success');
    }
    _chqRevisar();
  } catch (e) {
    console.error('[chequeo] guardar config:', e);
    if (typeof toast === 'function') toast('No se pudo guardar', 'error');
  }
}

// ══════════════════════════════════════════════════════════════
//  LOS CHEQUEOS DE HOY (modo dueño) — acá sí se ve la diferencia
// ══════════════════════════════════════════════════════════════
async function openChequeosHoy() {
  if (typeof tpFrenarEmpleado === 'function' && tpFrenarEmpleado('Ver los chequeos')) return;
  if (typeof closeSheet === 'function') closeSheet();
  let m = document.getElementById('chq-cfg-modal');
  if (!m) { m = document.createElement('div'); m.id = 'chq-cfg-modal'; m.className = 'chq-cfg-modal'; document.body.appendChild(m); }
  m.classList.remove('hidden');
  m.innerHTML = `<div class="chq-cfg-box"><div class="chq-cfg-hd"><h2>🧾 Chequeos de hoy</h2>
    <button type="button" class="chq-cfg-x" onclick="closeChequeoConfig()">✕</button></div>
    <div id="chq-hoy-body">Cargando…</div></div>`;
  let filas = [];
  try {
    const snap = await db.collection('caja_chequeos_detalle').where('fecha', '==', _chqHoy()).get();
    filas = snap.docs.map(d => d.data()).sort((a, b) => String(a.hora).localeCompare(String(b.hora)));
  } catch (e) { console.warn('[chequeo] hoy:', e); }
  const body = document.getElementById('chq-hoy-body');
  if (!body) return;
  if (!filas.length) { body.innerHTML = '<p class="chq-vacio">Todavía no se hizo ninguno hoy.</p>'; return; }
  // La apertura puede faltar si lo contó un empleado: su celular no la tiene.
  const apertura = (typeof ARQUEO !== 'undefined' && ARQUEO) ? (Number(ARQUEO.total) || 0) : null;
  body.innerHTML = filas.map(f => {
    if (f.salteado) return `<div class="chq-hoy-row"><b>${f.hora}</b><span class="chq-hoy-sal">salteado por ${f.cargadoPor || '—'}</span></div>`;
    const esp = f.esperado !== null && f.esperado !== undefined ? f.esperado
              : (apertura !== null && f.movEfecNeto != null ? apertura + f.movEfecNeto : null);
    const dif = esp === null ? null : (Number(f.contado) || 0) - esp;
    const txt = dif === null ? '<span class="chq-hoy-sin">sin la apertura</span>'
      : dif === 0 ? '<span class="chq-hoy-ok">justo</span>'
      : `<span class="chq-hoy-dif">${dif > 0 ? 'sobra' : 'falta'} ${_chqFmt(Math.abs(dif))}</span>`;
    return `<div class="chq-hoy-row">
        <b>${f.hora}</b>
        <span class="chq-hoy-quien">${f.cargadoPor || '—'}</span>
        <span class="chq-hoy-num">contó ${_chqFmt(f.contado)}${esp !== null ? ' · esperado ' + _chqFmt(esp) : ''}</span>
        ${txt}
        ${f.primerConteo != null ? `<span class="chq-hoy-nota">🔁 contó dos veces: primero ${_chqFmt(f.primerConteo)}</span>` : ''}
        ${f.notas ? `<span class="chq-hoy-nota">“${f.notas}”</span>` : ''}
      </div>`;
  }).join('');
}
