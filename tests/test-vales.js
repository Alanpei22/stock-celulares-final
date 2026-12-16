// 🎟️ Vales de protector (vales.html / vales.js). Cada código VP#### se canjea
// UNA sola vez. Alan (01/12): la sección venía de la app vieja (main2) y pasa
// a la de Vercel. Se prueba de punta a punta contra una base de mentira que
// aplica las mismas reglas que firestore.rules (un vale canjeado o anulado ya
// no se toca): cargar 3, canjear uno, re-escanearlo, uno vencido, uno que no
// existe, anular, y una carga con un vale que se canjeó en otro aparato.
const fs = require('fs'), vm = require('vm'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');

// ── La base de mentira, con las reglas de vales ──
const BASE = {};
let OYENTE = null;
const avisar = () => OYENTE && OYENTE({ forEach: f => Object.keys(BASE).forEach(id => f({ id, data: () => ({ ...BASE[id] }) })) });
const negado = () => Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
// firestore.rules: create solo 'activo'; update solo si HOY está 'activo'
function escribir(id, data, modo) {
  const ya = BASE[id];
  if (modo === 'set' && !ya && data.estado !== 'activo') throw negado();
  if ((modo === 'update' || (modo === 'set' && ya)) && (!ya || ya.estado !== 'activo')) throw negado();
  if (modo === 'update' && !ya) throw negado();
  BASE[id] = modo === 'set' ? { ...data } : { ...ya, ...data };
}
const ref = id => ({
  id,
  set: d => { try { escribir(id, d, 'set'); avisar(); return Promise.resolve(); } catch (e) { return Promise.reject(e); } },
  update: d => { try { escribir(id, d, 'update'); avisar(); return Promise.resolve(); } catch (e) { return Promise.reject(e); } },
});
// El inventario de la caja (productos): el canje baja 1 "Vidrio premium"
const PROD = {
  p1: { nombre: 'Funda silicona', stock: 10 },
  p2: { nombre: 'VIDRIO PREMIUM', stock: 5, codigo: 'ACC0007' },
  p3: { nombre: 'Vidrio templado común', stock: 20 },
};
let LECT_PROD = 0, FALLA_PROD = false;
const prodRef = id => ({
  id,
  get: async () => { LECT_PROD++; return { exists: !!PROD[id], data: () => ({ ...PROD[id] }) }; },
  update: async d => {
    if (FALLA_PROD) throw new Error('sin red');
    if (!PROD[id]) throw Object.assign(new Error('no existe'), { code: 'not-found' });
    Object.keys(d).forEach(k => { PROD[id][k] = d[k] && d[k].__inc != null ? (PROD[id][k] || 0) + d[k].__inc : d[k]; });
  },
});
const MOVS = [];
const db = {
  collection: c => c === 'productos'
    ? { doc: prodRef, get: async () => { const ids = Object.keys(PROD); LECT_PROD += ids.length; return { forEach: f => ids.forEach(id => f({ id, data: () => ({ ...PROD[id] }) })) }; } }
    : ({ doc: ref, onSnapshot: cb => { OYENTE = cb; avisar(); return () => {}; } }),
  runTransaction: async fn => {
    const cola = [];
    const r = await fn({ get: async rf => ({ exists: !!BASE[rf.id], data: () => ({ ...BASE[rf.id] }) }), update: (rf, d) => cola.push([rf.id, d]) });
    cola.forEach(([id, d]) => escribir(id, d, 'update'));
    avisar();
    return r;
  },
  batch: () => {
    const ops = [];
    return { set: (rf, d) => ops.push([rf.id, d, 'set']), update: (rf, d) => ops.push([rf.id, d, 'update']),
      commit: async () => {
        // Todo o nada, como Firestore
        const copia = JSON.parse(JSON.stringify(BASE));
        try { ops.forEach(([id, d, m]) => escribir(id, d, m)); }
        catch (e) { Object.keys(BASE).forEach(k => delete BASE[k]); Object.assign(BASE, copia); throw e; }
        avisar();
      } };
  },
};

// ── La pantalla, lo justo ──
const els = {};
const el = id => (els[id] = els[id] || { id, value: '', innerHTML: '', textContent: '', className: '', disabled: false,
  classList: { add() {}, remove() {} }, addEventListener() {}, focus() {} });
const TOASTS = [];
const ctx = {
  console, Math, Number, String, Object, JSON, Array, Set, Promise, Date, RegExp, parseInt, setTimeout, clearTimeout,
  document: { getElementById: el },
  window: {}, navigator: { onLine: true },
  firebase: { firestore: { FieldValue: { serverTimestamp: () => new Date('2026-12-01T15:00:00Z'), increment: n => ({ __inc: n }) } } },
  localStorage: (() => { const m = {}; return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; } }; })(),
  movStock: m => MOVS.push(m),
  _fbInit: () => db,
  requireAuth: () => Promise.resolve(null),
  currentUser: () => ({ email: 'mostrador@techpoint.local' }),
  tpFirma: () => ({ cargadoPor: 'Nacho' }),
  initDarkMode: () => {}, toast: (m, t) => TOASTS.push([m, t]),
  esc: s => String(s == null ? '' : s), confirm: () => true,
};
vm.createContext(ctx);
vm.runInContext(leer('vales.js'), ctx, { filename: 'vales.js' });
const run = c => vm.runInContext(c, ctx);
const resultado = () => els['scan-result'].innerHTML.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const mañana = (() => { const d = new Date(); d.setDate(d.getDate() + 1); return d.toISOString().slice(0, 10); })();

(async () => {
  run('initApp()');

  console.log('\n1) Los códigos');
  ok(run("normalizarCodigo('vp1')") === 'VP0001' && run("normalizarCodigo(' 0001 ')") === 'VP0001' && run("normalizarCodigo('VP0012')") === 'VP0012', '"vp1", "0001" y "VP0012" se leen bien');
  ok(run("normalizarCodigo('7791234567890')") === '7791234567890', 'un código de barras de otra cosa no se confunde con un vale');

  console.log('\n2) Cargar 3 vales para un local');
  el('t-desde').value = '1'; el('t-hasta').value = '3'; el('t-local').value = 'Kiosco Don Pepe'; el('t-vence').value = mañana;
  await run('guardarTanda()');
  ok(Object.keys(BASE).join() === 'VP0001,VP0002,VP0003' && Object.values(BASE).every(v => v.estado === 'activo' && v.local === 'Kiosco Don Pepe'), 'quedan VP0001, VP0002 y VP0003, activos y a nombre del local', BASE);
  ok(/Listo: 3 nuevos/.test(TOASTS[TOASTS.length - 1][0]), 'y lo dice', TOASTS[TOASTS.length - 1]);

  console.log('\n3) Canjear, y volver a escanear el mismo');
  await run("canjear('VP0001')");
  const cartel1 = resultado();
  ok(/VP0001 canjeado/.test(resultado()) && BASE.VP0001.estado === 'canjeado' && BASE.VP0001.canjeadoPor === 'Nacho', '✅ canjeado (y queda quién lo canjeó)', resultado());
  await run("canjear('VP0001')");
  ok(/VP0001 ya fue usado/.test(resultado()) && BASE.VP0001.estado === 'canjeado', '⛔ el mismo vale otra vez: "ya fue usado"', resultado());

  console.log('\n3b) El canje baja 1 "Vidrio premium" del inventario');
  // Alan (01/12): "los vales tienen que descargar el accesorio llamado vidrio premium"
  ok(PROD.p2.stock === 4 && PROD.p1.stock === 10 && PROD.p3.stock === 20, 'VIDRIO PREMIUM: 5 → 4 (lo encuentra sin importar mayúsculas; los demás no se tocan)', PROD);
  ok(/VIDRIO PREMIUM: −1 \(quedan 4\)/.test(cartel1), 'y el cartel del canje lo dice', cartel1);
  ok(MOVS.length === 1 && MOVS[0].id === 'p2' && MOVS[0].cant === -1 && MOVS[0].motivo === 'vale' && /VP0001/.test(MOVS[0].detalle) && MOVS[0].antes === 5 && MOVS[0].despues === 4,
     'queda en el registro de movimientos de stock, con el código del vale', MOVS);
  ok(/vale:\s+\{ ico: '🎟️', txt: 'Vale de protector' \}/.test(leer('movstock.js')) && /<script src="movstock\.js"><\/script>[\s\S]*<script src="vales\.js">/.test(leer('vales.html')), '(el registro conoce el motivo "Vale de protector" y vales.html lo carga)');
  ok(MOVS.length === 1 && run('normalizarCodigo("x")') && PROD.p2.stock === 4, 're-escanear un vale usado NO baja otro vidrio');
  LECT_PROD = 0;
  el('t-desde').value = '50'; el('t-hasta').value = '50'; el('t-local').value = 'Y'; el('t-vence').value = mañana;
  await run('guardarTanda()');
  await run("canjear('VP0050')");
  ok(PROD.p2.stock === 3 && LECT_PROD === 1, 'el segundo canje: 1 sola lectura (ya sabe cuál es el vidrio)', { stock: PROD.p2.stock, LECT_PROD });
  // Si falla el descuento, el vale igual queda canjeado y avisa
  FALLA_PROD = true;
  el('t-desde').value = '51'; el('t-hasta').value = '51';
  await run('guardarTanda()');
  TOASTS.length = 0;
  await run("canjear('VP0051')");
  FALLA_PROD = false;
  ok(BASE.VP0051.estado === 'canjeado' && PROD.p2.stock === 3 && /descontalo a mano/.test(resultado()) && TOASTS.some(t => t[1] === 'error'),
     'si no se pudo descontar: el vale queda canjeado igual y avisa "descontalo a mano"', resultado());
  // Sin un "Vidrio premium" en el inventario
  const guardado = PROD.p2; delete PROD.p2;
  el('t-desde').value = '52'; el('t-hasta').value = '52';
  await run('guardarTanda()');
  await run("canjear('VP0052')");
  ok(BASE.VP0052.estado === 'canjeado' && /No encontré "Vidrio premium"/.test(resultado()), 'si no existe en el inventario: canjea igual y avisa', resultado());
  PROD.p2 = guardado;
  ok(run(`valeElegirAccesorio([{ id: 'a', nombre: 'Vidrio Premium 9D' }])`).id === 'a', 'sirve uno que lo contenga ("Vidrio Premium 9D")…');
  ok(run(`valeElegirAccesorio([{ id: 'a', nombre: 'Vidrio Premium 9D' }, { id: 'b', nombre: 'Vidrio premium iPhone' }])`) === null, '…pero si hay varios parecidos no adivina');
  ok(run(`valeElegirAccesorio([{ id: 'a', nombre: 'Vidrio Premium 9D' }, { id: 'b', nombre: 'vidrio  prémium', stock: 2 }])`).id === 'b', 'el de nombre exacto gana');
  let fallo = null;
  try { await ref('VP0001').update({ estado: 'activo' }); } catch (e) { fallo = e.code; }
  ok(fallo === 'permission-denied', 'y nadie lo puede volver a poner activo (las reglas no dejan)');

  console.log('\n4) Vencido, inexistente y anulado');
  BASE.VP0002.vence = '2020-01-01'; avisar();
  await run("canjear('VP0002')");
  ok(/VP0002 está vencido/.test(resultado()) && BASE.VP0002.estado === 'activo', '⏰ vencido: no se canjea', resultado());
  await run("canjear('VP0099')");
  ok(/VP0099 no está cargado/.test(resultado()), '❓ uno que no existe: "no está cargado"', resultado());
  await run("anular('VP0003')");
  ok(BASE.VP0003.estado === 'anulado', 'anular VP0003');
  await run("canjear('VP0003')");
  ok(/VP0003 está anulado/.test(resultado()), '⛔ y después no se puede canjear', resultado());

  console.log('\n5) Cargar una tanda con un vale que se usó en otro aparato');
  // La pantalla todavía cree que VP0005 está activo, pero en la base ya se canjeó
  BASE.VP0004 = { codigo: 'VP0004', numero: 4, local: 'X', vence: mañana, estado: 'activo' };
  BASE.VP0005 = { codigo: 'VP0005', numero: 5, local: 'X', vence: mañana, estado: 'activo' };
  avisar();
  BASE.VP0005.estado = 'canjeado';   // sin avisar: la pantalla quedó con lo viejo
  el('t-desde').value = '4'; el('t-hasta').value = '6'; el('t-local').value = 'Librería Sol'; el('t-vence').value = mañana;
  TOASTS.length = 0;
  await run('guardarTanda()');
  const t = TOASTS[TOASTS.length - 1] || [];
  ok(BASE.VP0004.local === 'Librería Sol' && BASE.VP0006 && BASE.VP0006.estado === 'activo', 'los demás se cargan igual (antes fallaba TODA la carga)', BASE);
  ok(BASE.VP0005.estado === 'canjeado' && BASE.VP0005.local === 'X', 'el canjeado no se toca');
  ok(/No se pudieron cargar/.test(t[0]) && /VP0005/.test(t[0]) && t[1] === 'error', 'y avisa cuál no se pudo y por qué', t);

  console.log('\n6) En la app de Vercel');
  const idx = leer('index.html'), rules = leer('firestore.rules');
  ok(/<nav class="bottom-nav nav--6[^"]*">/.test(idx) && /id="nav-caja"[\s\S]{0,900}id="nav-vales"[^>]*vales\.html/.test(idx), 'botón 🎟️ Vales en la barra de abajo, al lado de Caja (barra de 6)');
  ok(/onclick="window\.location\.href='vales\.html'"><span class="sb-ico">/.test(idx), 'y en el menú de la izquierda (compu)');
  // Con 6 botones, en un celu de 360px "REPARACIONES" se pegaba con "REPUESTOS"
  const css = leer('style.css');
  ok(/data-corto="Taller">Reparaciones</.test(idx) && /@media \(max-width: 400px\)[\s\S]{0,900}\.nav-lbl\[data-corto\]::after \{ content: attr\(data-corto\)/.test(css),
     'en celus angostos la barra muestra "Taller" en vez de "Reparaciones" (no se pegan los textos)');
  const h = leer('vales.html'), vj = leer('vales.js');
  ['utils.js', 'firebase-config.js', 'auth.js', 'roles.js', 'vales.js'].forEach(f => ok(h.includes(`<script src="${f}"></script>`), `vales.html carga ${f}`));
  ok(!/^function (toast|esc|toggleDarkMode)\(/m.test(leer('vales.js')), 'usa el toast, esc y el modo oscuro de utils.js (no copias propias)');
  ok(/match \/vales\/\{codigo\}/.test(rules) && /allow delete: if false;/.test(rules.slice(rules.indexOf('match /vales/'))) && /resource\.data\.estado == 'activo'/.test(rules), 'reglas: solo se toca un vale activo y no se borra nunca');
  const sens = rules.slice(rules.indexOf('function sensible('), rules.indexOf(']', rules.indexOf('function sensible(')));
  ok(/'vales'/.test(sens), "y 'vales' está entre las sensibles: la regla general no puede reactivar un vale canjeado");

  console.log('\n7) Cargar y anular: solo el dueño o con el permiso "vales"');
  // Alan (03/12): "hacé todo" → los empleados canjean, pero no cargan ni anulan.
  // Verificado además con el emulador de Firestore (33 chequeos).
  const bloque = rules.slice(rules.indexOf('match /vales/{codigo}'), rules.indexOf('allow delete: if false;', rules.indexOf('match /vales/{codigo}')));
  ok(/allow create: if puede\('vales'\)/.test(bloque), 'reglas: crear vales pide el permiso "vales"');
  ok(/hasOnly\(\['estado', 'canjeadoEn', 'canjeadoPor'\]\)/.test(bloque) && /puede\('vales'\) && request\.resource\.data\.estado in \['activo', 'anulado'\]/.test(bloque),
     'reglas: canjear cualquiera (solo estado, cuándo y quién); reasignar o anular, con el permiso');
  const canje = vj.slice(vj.indexOf('t.update(ref, {'), vj.indexOf('});', vj.indexOf('t.update(ref, {')));
  ok(/estado: 'canjeado'/.test(canje) && (canje.match(/^\s+\w+:/gm) || []).map(x => x.trim().slice(0, -1)).every(k => ['estado', 'canjeadoEn', 'canjeadoPor'].includes(k)),
     'y el canje de la app toca solo esos tres campos (si no, las reglas lo rechazarían)', canje);
  ok(/onclick="openTanda\(\)"/.test(h) && /class="hdr-btn req-vales" onclick="openTanda\(\)"/.test(h) && /class="v-item-btn req-vales" onclick="anular/.test(vj), 'pantalla: ＋ y "Anular" escondidos sin el permiso');
  ok(/function openTanda\(\) \{\s*\/\/[^\n]*\n\s*if \(typeof tpFrenar === 'function' && tpFrenar\('vales'/.test(vj) && /async function anular\(codigo\) \{\s*if \(typeof tpFrenar === 'function' && tpFrenar\('vales'/.test(vj), 'y si igual lo intenta, avisa que no tiene permiso');
  ok(/k: 'vales'[^\n]*def: false/.test(leer('roles.js')) && /'borrar', 'vales'[,\]]/.test(leer('api/usuarios.js')) && /\.req-vales \{ display: none/.test(css),
     'el permiso está en la lista de 👥 Empleados (apagado de entrada) y en el servidor');

  console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
  process.exit(fails ? 1 : 0);
})();
