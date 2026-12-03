// ══════════════════════════════════════════
//  VALES PROTECTOR — TechPoint
//  Cada vale impreso tiene un código de barras (Code 128) con su código,
//  por ejemplo VP0001. Cada código se puede canjear UNA sola vez:
//  el canje se hace en una transacción de Firestore, así que aunque
//  escaneen el mismo vale (o una fotocopia) en dos equipos a la vez,
//  solo uno lo marca como canjeado.
//
//  Vino de la app vieja (rama main2, GitHub Pages). Alan (01/12): "la de
//  Vercel" es la que se usa, así que vive acá. Usa lo de siempre de la app:
//  toast(), esc() y el modo oscuro de utils.js, y quién canjeó sale de la
//  cuenta (tpFirma, roles.js).
// ══════════════════════════════════════════

// ── Firebase — ver firebase-config.js ────────────────────

const PREFIJO = 'VP';            // tiene que coincidir con el prefijo impreso en los vales
const MAX_TANDA = 500;           // máximo de vales por carga

let db = null;
let VALES = {};                  // código → datos
let valesCargados = false;
let canjeando = false;

// ══════════════════════════════════════════
//  ARRANQUE
// ══════════════════════════════════════════

function showApp() {
  document.getElementById('login-screen').style.display = 'none';
  document.getElementById('app').classList.remove('app-hidden');
  initApp();
}

function initApp() {
  initDarkMode();
  db = _fbInit();
  // Esconde ＋, 🖨️ y "Anular" a quien no tiene el permiso "vales" (roles.js)
  if (typeof aplicarRol === 'function') try { aplicarRol(); } catch (e) {}

  document.getElementById('scan-form').addEventListener('submit', e => {
    e.preventDefault();
    const input = document.getElementById('scan-input');
    const codigo = normalizarCodigo(input.value);
    input.value = '';
    if (codigo) canjear(codigo);
    input.focus();
  });

  document.getElementById('scan-input').focus();
  escucharVales();
}

function escucharVales() {
  db.collection('vales').onSnapshot(snap => {
    const nuevo = {};
    snap.forEach(doc => { nuevo[doc.id] = doc.data(); });
    VALES = nuevo;
    valesCargados = true;
    renderTodo();
  }, err => {
    console.error('[vales] onSnapshot:', err);
    toast('No se pudieron leer los vales', 'error');
  });
}

// ══════════════════════════════════════════
//  CÓDIGOS
// ══════════════════════════════════════════

// "vp1", "VP0001", "1", " 0001 " → "VP0001". Cualquier otra cosa queda tal cual.
function normalizarCodigo(raw) {
  const s = String(raw || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!s) return '';
  const m = s.match(new RegExp('^(?:' + PREFIJO + ')?(\\d{1,4})$'));
  if (m) return PREFIJO + m[1].padStart(4, '0');
  return s;
}

function codigoDeNumero(n) {
  return PREFIJO + String(n).padStart(4, '0');
}

// Fecha local de hoy en formato YYYY-MM-DD (no usar toISOString: da la fecha UTC).
function hoy() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function estadoReal(v) {
  if (!v) return 'noexiste';
  if (v.estado === 'canjeado') return 'canjeado';
  if (v.estado === 'anulado') return 'anulado';
  if (v.vence && v.vence < hoy()) return 'vencido';
  return 'activo';
}

// ══════════════════════════════════════════
//  EL VIDRIO QUE SE ENTREGA — baja del inventario
// ══════════════════════════════════════════
// Alan (01/12): "los vales tienen que descargar el accesorio llamado vidrio
// premium". Antes el canje solo marcaba el vale y el vidrio que se colocaba
// seguía figurando en el inventario de la caja (`productos`): el stock
// quedaba inflado. Ahora cada canje baja 1 y deja el renglón en el registro
// de movimientos de stock (📜), con el código del vale.
//
// Se busca por nombre ("Vidrio premium", sin importar mayúsculas ni
// acentos). Si no hay uno con ese nombre exacto, sirve UNO solo que lo
// contenga ("Vidrio Premium 9D"); si hay varios parecidos no adivina.
// CUPO: el id queda guardado en el aparato; después es 1 lectura por canje.
const VALE_ACCESORIO = 'Vidrio premium';
const VALE_ACC_KEY = 'tp_vales_accesorio';

const _valeNorm = s => String(s == null ? '' : s).toLowerCase()
  .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();

function valeElegirAccesorio(lista) {
  const buscado = _valeNorm(VALE_ACCESORIO);
  const exactos = lista.filter(p => _valeNorm(p.nombre) === buscado);
  if (exactos.length) return exactos.find(p => (Number(p.stock) || 0) > 0) || exactos[0];
  const parecidos = lista.filter(p => _valeNorm(p.nombre).includes(buscado));
  return parecidos.length === 1 ? parecidos[0] : null;
}

async function valeBuscarAccesorio() {
  let id = null;
  try { id = localStorage.getItem(VALE_ACC_KEY); } catch (e) {}
  if (id) {
    const s = await db.collection('productos').doc(id).get();
    // Si lo borraron o le cambiaron el nombre, se vuelve a buscar
    if (s.exists && _valeNorm(s.data().nombre).includes(_valeNorm(VALE_ACCESORIO))) return { id, ...s.data() };
  }
  const snap = await db.collection('productos').get();
  const lista = [];
  snap.forEach(d => lista.push({ id: d.id, ...d.data() }));
  const p = valeElegirAccesorio(lista);
  try { if (p) localStorage.setItem(VALE_ACC_KEY, p.id); else localStorage.removeItem(VALE_ACC_KEY); } catch (e) {}
  return p;
}

// Baja 1 vidrio. Va DESPUÉS del canje y nunca lo frena (como la caja con
// los artículos): el vale ya quedó usado, que es lo que no se puede perder.
async function valeDescontarAccesorio(codigo, v) {
  try {
    const p = await valeBuscarAccesorio();
    if (!p) return { error: 'noesta' };
    const antes = Number(p.stock) || 0;
    await db.collection('productos').doc(p.id).update({ stock: firebase.firestore.FieldValue.increment(-1) });
    if (typeof movStock === 'function') {
      movStock({ tipo: 'accesorio', id: p.id, nombre: p.nombre, codigo: p.codigo, cant: -1, antes, despues: antes - 1,
                 motivo: 'vale', detalle: `Vale ${codigo}${v && v.local ? ' · ' + v.local : ''}` });
    }
    return { nombre: p.nombre, queda: antes - 1 };
  } catch (e) {
    console.error('[vales] stock del vidrio:', e);
    return { error: 'fallo' };
  }
}

function valeTextoAccesorio(r) {
  if (!r || r.error === 'noesta') return `⚠️ No encontré "${VALE_ACCESORIO}" en el inventario: descontalo a mano.`;
  if (r.error) return `⚠️ No se pudo descontar el ${VALE_ACCESORIO} del inventario: descontalo a mano.`;
  return `📦 ${r.nombre}: −1` + (r.queda > 0 ? ` (quedan ${r.queda}).` : ` · ⚠️ el inventario dice que no quedan (${r.queda}): revisalo.`);
}

// ══════════════════════════════════════════
//  CANJE — un solo uso por código
// ══════════════════════════════════════════

async function canjear(codigo) {
  if (canjeando) return;
  canjeando = true;
  mostrarResultado('wait', `Revisando ${codigo}…`, '');

  const ref = db.collection('vales').doc(codigo);
  // Quién lo canjeó: el nombre de la cuenta (o el mail, si no tiene)
  const firma = (typeof tpFirma === 'function') ? tpFirma() : {};
  const usuario = firma.cargadoPor || (currentUser() && currentUser().email) || '';

  try {
    const res = await db.runTransaction(async t => {
      const snap = await t.get(ref);
      if (!snap.exists) return { tipo: 'noexiste' };
      const v = snap.data();
      const estado = estadoReal(v);
      if (estado !== 'activo') return { tipo: estado, v };
      t.update(ref, {
        estado: 'canjeado',
        canjeadoEn: firebase.firestore.FieldValue.serverTimestamp(),
        canjeadoPor: usuario
      });
      return { tipo: 'ok', v };
    });

    const local = res.v && res.v.local ? `Lo entregó: ${res.v.local}` : '';
    switch (res.tipo) {
      case 'ok': {
        beep(true);
        const acc = await valeDescontarAccesorio(codigo, res.v);
        mostrarResultado(acc.error ? 'warn' : 'ok', `✅ ${codigo} canjeado`,
          `${local ? local + '. ' : ''}Colocá el protector sin cargo. ${valeTextoAccesorio(acc)}`);
        if (acc.error) toast(valeTextoAccesorio(acc), 'error');
        break;
      }
      case 'canjeado':
        mostrarResultado('bad', `⛔ ${codigo} ya fue usado`,
          `Se canjeó el ${fechaHora(res.v.canjeadoEn)}. ${local}`);
        beep(false);
        break;
      case 'vencido':
        mostrarResultado('warn', `⏰ ${codigo} está vencido`,
          `Valía hasta el ${fechaCorta(res.v.vence)}. ${local}`);
        beep(false);
        break;
      case 'anulado':
        mostrarResultado('bad', `⛔ ${codigo} está anulado`, local);
        beep(false);
        break;
      default:
        mostrarResultado('bad', `❓ ${codigo} no está cargado`,
          'Ese código no existe en la app. Si es un vale nuestro, cargalo con el botón ＋ (arriba a la derecha) y escanealo de nuevo.');
        beep(false);
    }
  } catch (e) {
    console.error('[vales] canje:', e);
    const sinRed = !navigator.onLine || (e && e.code === 'unavailable');
    mostrarResultado('bad', '⚠️ No se pudo canjear',
      sinRed ? 'Sin conexión. El canje necesita internet para asegurarse de que el vale no se usó antes.' : 'Probá de nuevo en un momento.');
  } finally {
    canjeando = false;
  }
}

function mostrarResultado(tipo, titulo, sub) {
  const el = document.getElementById('scan-result');
  el.className = `v-result v-result--${tipo}`;
  el.innerHTML = `<span class="v-result-title">${esc(titulo)}</span>${sub ? `<span class="v-result-sub">${esc(sub)}</span>` : ''}`;
}

// Pitido corto: agudo si salió bien, grave si no.
function beep(ok) {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = ok ? 1200 : 300;
    g.gain.value = 0.08;
    o.connect(g); g.connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + (ok ? 0.12 : 0.35));
    o.onended = () => ctx.close();
  } catch {}
}

// ══════════════════════════════════════════
//  CARGAR TANDA (asignar números a un local)
// ══════════════════════════════════════════

function openTanda() {
  // Alan (03/12): cargar vales, solo el dueño o con el permiso "vales"
  if (typeof tpFrenar === 'function' && tpFrenar('vales', 'cargar vales')) return;
  const locales = [...new Set(Object.values(VALES).map(v => v.local).filter(Boolean))].sort();
  document.getElementById('dl-locales').innerHTML = locales.map(l => `<option value="${esc(l)}">`).join('');

  // Propone arrancar después del último número cargado
  const nums = Object.values(VALES).map(v => v.numero || 0);
  const siguiente = nums.length ? Math.max(...nums) + 1 : 1;
  document.getElementById('t-desde').value = siguiente;
  document.getElementById('t-hasta').value = siguiente + 8;
  document.getElementById('t-local').value = '';
  if (!document.getElementById('t-vence').value) {
    const d = new Date(); d.setDate(d.getDate() + 30);
    document.getElementById('t-vence').value =
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  document.getElementById('tanda-overlay').classList.remove('hidden');
  document.getElementById('tanda-modal').classList.remove('hidden');
  document.getElementById('t-local').focus();
}

function closeTanda() {
  document.getElementById('tanda-overlay').classList.add('hidden');
  document.getElementById('tanda-modal').classList.add('hidden');
  document.getElementById('scan-input').focus();
}

async function guardarTanda() {
  if (!valesCargados) { toast('Esperá un segundo, cargando vales…', 'error'); return; }

  const desde = parseInt(document.getElementById('t-desde').value, 10);
  const hasta = parseInt(document.getElementById('t-hasta').value, 10);
  const local = document.getElementById('t-local').value.trim();
  const vence = document.getElementById('t-vence').value;

  if (!desde || !hasta || desde < 1 || hasta > 9999 || hasta < desde) { toast('Revisá los números', 'error'); return; }
  if (hasta - desde + 1 > MAX_TANDA) { toast(`Máximo ${MAX_TANDA} vales por carga`, 'error'); return; }
  if (!local) { toast('Poné el nombre del local', 'error'); return; }
  if (!vence) { toast('Poné hasta cuándo valen', 'error'); return; }

  const btn = document.getElementById('t-guardar');
  btn.disabled = true;

  let nuevos = 0, actualizados = 0, salteados = [], fallaron = [];
  const ahora = firebase.firestore.FieldValue.serverTimestamp();

  try {
    // Lo que hay que escribir, según lo que se ve en pantalla
    const ops = [];
    for (let n = desde; n <= hasta; n++) {
      const codigo = codigoDeNumero(n);
      const v = VALES[codigo];
      if (!v) ops.push({ codigo, tipo: 'nuevo', data: { codigo, numero: n, local, vence, estado: 'activo', creadoEn: ahora } });
      else if (v.estado === 'activo') ops.push({ codigo, tipo: 'reasignado', data: { local, vence } });
      else salteados.push(codigo);   // canjeado o anulado: no se toca
    }
    // De a tandas de 400. Si una tanda falla (un vale de la tanda se canjeó
    // en otro aparato recién y las reglas no dejan tocarlo), antes fallaba
    // TODA la carga con "No se pudo guardar" sin decir por qué. Ahora esa
    // tanda se reintenta de a uno y se avisa cuáles no se pudieron.
    for (let i = 0; i < ops.length; i += 400) {
      const parte = ops.slice(i, i + 400);
      const batch = db.batch();
      parte.forEach(o => {
        const ref = db.collection('vales').doc(o.codigo);
        if (o.tipo === 'nuevo') batch.set(ref, o.data); else batch.update(ref, o.data);
      });
      try {
        await batch.commit();
        parte.forEach(o => { if (o.tipo === 'nuevo') nuevos++; else actualizados++; });
      } catch (e) {
        console.warn('[vales] tanda, reintento de a uno:', e);
        for (const o of parte) {
          const ref = db.collection('vales').doc(o.codigo);
          try {
            if (o.tipo === 'nuevo') await ref.set(o.data); else await ref.update(o.data);
            if (o.tipo === 'nuevo') nuevos++; else actualizados++;
          } catch (e2) { fallaron.push(o.codigo); }
        }
      }
    }

    let msg = `Listo: ${nuevos} nuevos`;
    if (actualizados) msg += `, ${actualizados} reasignados`;
    if (salteados.length) msg += `, ${salteados.length} ya usados sin tocar`;
    if (fallaron.length) msg += `. ⚠️ No se pudieron cargar (¿ya usados en otro aparato?): ${fallaron.join(', ')}`;
    toast(msg, fallaron.length ? 'error' : 'success');
    closeTanda();
    // Alan (01/12): "hice unos vales pero no da la opción para imprimir".
    // Recién cargados es cuando se imprimen: se abre el cuadro con ese rango.
    if ((nuevos || actualizados) && typeof openImprimir === 'function') openImprimir(desde, hasta);
  } catch (e) {
    console.error('[vales] tanda:', e);
    toast('No se pudo guardar. Probá de nuevo.', 'error');
  } finally {
    btn.disabled = false;
  }
}

// ══════════════════════════════════════════
//  ANULAR (vale perdido, roto, etc.)
// ══════════════════════════════════════════

async function anular(codigo) {
  if (typeof tpFrenar === 'function' && tpFrenar('vales', 'anular vales')) return;
  if (!confirm(`¿Anular ${codigo}? Ya no se va a poder canjear y no se puede deshacer.`)) return;
  const ref = db.collection('vales').doc(codigo);
  try {
    await db.runTransaction(async t => {
      const snap = await t.get(ref);
      if (!snap.exists || snap.data().estado !== 'activo') throw new Error('no-activo');
      t.update(ref, { estado: 'anulado', anuladoEn: firebase.firestore.FieldValue.serverTimestamp() });
    });
    toast(`${codigo} anulado`, 'success');
  } catch (e) {
    toast(e.message === 'no-activo' ? 'Ese vale ya no está activo' : 'No se pudo anular', 'error');
  }
}

// ══════════════════════════════════════════
//  PANTALLA
// ══════════════════════════════════════════

function renderTodo() {
  renderStats();
  renderPorLocal();
  renderUltimos();
  renderBusqueda();
}

function renderStats() {
  const lista = Object.values(VALES);
  const cuenta = e => lista.filter(v => estadoReal(v) === e).length;
  document.getElementById('st-total').textContent = lista.length;
  document.getElementById('st-canje').textContent = cuenta('canjeado');
  document.getElementById('st-activos').textContent = cuenta('activo');
  document.getElementById('st-venc').textContent = cuenta('vencido');
}

function renderPorLocal() {
  const grupos = {};
  Object.values(VALES).forEach(v => {
    const k = v.local || 'Sin local';
    if (!grupos[k]) grupos[k] = { total: 0, canje: 0 };
    grupos[k].total++;
    if (v.estado === 'canjeado') grupos[k].canje++;
  });
  const filas = Object.entries(grupos).sort((a, b) => b[1].canje - a[1].canje || b[1].total - a[1].total);
  const el = document.getElementById('por-local');
  if (!filas.length) { el.innerHTML = '<p class="v-empty">Todavía no cargaste vales. Tocá ＋ arriba a la derecha.</p>'; return; }
  el.innerHTML = `<table class="v-table">
    <thead><tr><th>Local</th><th class="n">Entregados</th><th class="n">Canjeados</th><th class="n">%</th><th></th></tr></thead>
    <tbody>${filas.map(([local, g]) => `<tr>
      <td>${esc(local)}</td><td class="n">${g.total}</td><td class="n">${g.canje}</td>
      <td class="n">${g.total ? Math.round(g.canje * 100 / g.total) : 0}%</td>
      <td class="n"><button class="v-imp-btn req-vales" title="Imprimir los vales sin usar de este local" data-local="${esc(local)}"
        onclick="vpImprimirLocal(this.dataset.local)">🖨️</button></td></tr>`).join('')}
    </tbody></table>`;
}

function renderUltimos() {
  const canjes = Object.entries(VALES)
    .filter(([, v]) => v.estado === 'canjeado')
    .sort((a, b) => ms(b[1].canjeadoEn) - ms(a[1].canjeadoEn))
    .slice(0, 15);
  const el = document.getElementById('ultimos');
  if (!canjes.length) { el.innerHTML = '<p class="v-empty">Todavía no se canjeó ningún vale.</p>'; return; }
  el.innerHTML = canjes.map(([codigo, v]) => `<div class="v-item">
    <span class="v-item-code">${esc(codigo)}</span>
    <span class="v-item-main">${esc(v.local || '')}</span>
    <span class="v-badge v-badge--canjeado">${esc(fechaHora(v.canjeadoEn))}</span>
  </div>`).join('');
}

function renderBusqueda() {
  const el = document.getElementById('busqueda');
  const q = document.getElementById('buscar-input').value.trim().toUpperCase();
  if (!q) { el.innerHTML = ''; return; }
  const cod = normalizarCodigo(q);
  const res = Object.entries(VALES)
    .filter(([c, v]) => c === cod || c.includes(q) || (v.local || '').toUpperCase().includes(q))
    .sort((a, b) => (a[1].numero || 0) - (b[1].numero || 0))
    .slice(0, 50);
  if (!res.length) { el.innerHTML = '<p class="v-empty">No hay vales que coincidan.</p>'; return; }
  const etiquetas = { activo: 'Sin usar', canjeado: 'Canjeado', vencido: 'Vencido', anulado: 'Anulado' };
  el.innerHTML = res.map(([codigo, v]) => {
    const e = estadoReal(v);
    const detalle = e === 'canjeado' ? fechaHora(v.canjeadoEn) : `vence ${fechaCorta(v.vence)}`;
    return `<div class="v-item">
      <span class="v-item-code">${esc(codigo)}</span>
      <span class="v-item-main">${esc(v.local || '')} · ${esc(detalle)}</span>
      <span class="v-badge v-badge--${e}">${etiquetas[e]}</span>
      ${e === 'activo' ? `<button class="v-item-btn req-vales" onclick="anular('${esc(codigo)}')">Anular</button>` : ''}
    </div>`;
  }).join('');
}

// ══════════════════════════════════════════
//  CÁMARA (si no hay lector)
// ══════════════════════════════════════════

let camStream = null;
let camLoop = null;
let zxingReader = null;

async function openCamara() {
  document.getElementById('cam-overlay').classList.remove('hidden');
  document.getElementById('cam-modal').classList.remove('hidden');
  const msg = document.getElementById('cam-msg');
  const video = document.getElementById('cam-video');
  msg.textContent = 'Buscando código…';

  const alLeer = texto => {
    const codigo = normalizarCodigo(texto);
    closeCamara();
    if (codigo) canjear(codigo);
  };

  try {
    // Chrome en Android trae lector de códigos propio
    if ('BarcodeDetector' in window) {
      const formatos = await BarcodeDetector.getSupportedFormats();
      if (formatos.includes('code_128')) {
        camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        video.srcObject = camStream;
        await video.play();
        const det = new BarcodeDetector({ formats: ['code_128'] });
        camLoop = setInterval(async () => {
          try {
            const r = await det.detect(video);
            if (r.length) alLeer(r[0].rawValue);
          } catch {}
        }, 250);
        return;
      }
    }
    // iPhone y otros: librería ZXing
    if (!window.ZXing) await cargarScript('https://unpkg.com/@zxing/library@0.21.3/umd/index.min.js');
    zxingReader = new ZXing.BrowserMultiFormatReader();
    zxingReader.decodeFromVideoDevice(undefined, video, (result) => {
      if (result) alLeer(result.getText());
    });
  } catch (e) {
    console.error('[vales] cámara:', e);
    msg.textContent = 'No se pudo abrir la cámara. Revisá el permiso o escribí el código a mano.';
  }
}

function closeCamara() {
  if (camLoop) { clearInterval(camLoop); camLoop = null; }
  if (camStream) { camStream.getTracks().forEach(t => t.stop()); camStream = null; }
  if (zxingReader) { try { zxingReader.reset(); } catch {} zxingReader = null; }
  const video = document.getElementById('cam-video');
  if (video) video.srcObject = null;
  document.getElementById('cam-overlay').classList.add('hidden');
  document.getElementById('cam-modal').classList.add('hidden');
}

function cargarScript(src) {
  return new Promise((ok, mal) => {
    const s = document.createElement('script');
    s.src = src; s.onload = ok; s.onerror = mal;
    document.head.appendChild(s);
  });
}

// ══════════════════════════════════════════
//  UTILS
// ══════════════════════════════════════════

function ms(ts) {
  if (!ts) return 0;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  return new Date(ts).getTime() || 0;
}

function fechaHora(ts) {
  const t = ms(ts);
  if (!t) return '—';
  const d = new Date(t);
  return d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' }) + ' ' +
         d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
}

function fechaCorta(iso) {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

// ══════════════════════════════════════════
//  BOOT
// ══════════════════════════════════════════

requireAuth().then(u => { if (u) showApp(); });
