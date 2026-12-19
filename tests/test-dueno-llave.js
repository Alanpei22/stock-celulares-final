// 🔒 PIN de modo dueño con el teclado (compu) y con Face ID (celu)
// (dueno-llave.js). Alan (19/12): "En la compu cuando pongo modo dueño déjame
// poner los números con el teclado. Y en el celu que se habilite con Face ID".
const fs = require('fs'), vm = require('vm'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');

// ── DOM de mentira ──
const els = {};
function nuevoEl(id) {
  const cls = new Set();
  const el = {
    id, tagName: 'DIV', innerHTML: '', textContent: '', className: '', style: {}, children: [], onclick: null,
    classList: { add: c => cls.add(c), remove: c => cls.delete(c), contains: c => cls.has(c), toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)) },
    querySelector(sel) {
      if (sel === '.pin-grid') return this._grid || null;
      const k = sel.replace(/^\./, '');
      const hijo = this.children.find(h => h.className === k);
      if (hijo) return hijo;
      // botones adentro de .dl-face (innerHTML): uno por clase, se crean al pedirlos
      if (/class="/.test(this.innerHTML) && this.innerHTML.includes(`class="${k}"`)) {
        this._btns = this._btns || {};
        return (this._btns[k] = this._btns[k] || nuevoEl(k));
      }
      return null;
    },
    insertBefore(n) { this.children.push(n); n.parentNode = this; },
    appendChild(n) { this.children.push(n); n.parentNode = this; },
    remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(h => h !== this); if (els[this.id] === this) delete els[this.id]; },
    blur() { BLURS.push(this.id); },
    focus() {},
  };
  return el;
}
const BLURS = [], TOASTS = [], LLAMADAS = [];
['owner-pin-modal', 'owner-pin-overlay', 'owner-pin-reset-confirm', 'owner-pin-error', 'owner-pin-sub', 'caja-owner-modal', 'caja-pin-reset-confirm'].forEach(id => { els[id] = nuevoEl(id); els[id].classList.add('hidden'); });
['owner-pin-error', 'owner-pin-sub'].forEach(id => els[id].classList.remove('hidden'));
const grid = nuevoEl('grid'); grid.parentNode = els['owner-pin-modal']; els['owner-pin-modal']._grid = grid;
let ACTIVO = null;
const LS = {};
let FACE = 'ok', CREADA = 'ok', HAY_FACE = true, COARSE = true, UID = 'uid-alan';
const ctx = {
  console, Math, Number, String, Array, Object, JSON, Date, Set, Promise, Uint8Array,
  btoa: s => Buffer.from(s, 'binary').toString('base64'), atob: s => Buffer.from(s, 'base64').toString('binary'),
  crypto: { getRandomValues: a => { a.fill(7); return a; } },
  // Los 200 ms del PIN corren ya; el bloqueo de 15 minutos no
  setTimeout: (f, ms) => { if (!(ms > 1000)) f(); return 0; }, clearTimeout: () => {},
  toast: (m, t) => TOASTS.push([m, t]),
  confirm: () => true,
  localStorage: { getItem: k => (k in LS ? LS[k] : null), setItem: (k, v) => { LS[k] = String(v); }, removeItem: k => { delete LS[k]; } },
  firebase: { auth: () => ({ currentUser: UID ? { uid: UID } : null }) },
  navigator: {
    userAgent: 'iPhone',
    credentials: {
      get: o => { LLAMADAS.push(['get', o.publicKey.allowCredentials[0].id.length]); return FACE === 'ok' ? Promise.resolve({ id: 'x' }) : Promise.reject({ name: 'NotAllowedError' }); },
      create: o => { LLAMADAS.push(['create', o.publicKey.authenticatorSelection.authenticatorAttachment]); return CREADA === 'ok' ? Promise.resolve({ rawId: new Uint8Array([1, 2, 3]).buffer }) : Promise.reject({ name: 'NotAllowedError' }); },
    },
  },
  document: {
    getElementById: id => els[id] || null,
    querySelectorAll: () => [],
    createElement: () => nuevoEl(''),
    addEventListener: (ev, f) => { if (ev === 'keydown') ctx._tecla = f; },
    body: { classList: { add() {}, remove() {} }, appendChild: n => { if (n.id) els[n.id] = n; n.parentNode = ctx.document.body; ctx.document.body.children.push(n); }, children: [] },
    head: { appendChild() {} },
    get activeElement() { return ACTIVO; },
  },
  verifyOwnerPin: (db, pin) => Promise.resolve(pin === '1234' ? { ok: true } : { ok: false }),
  db: { collection: () => ({ doc: () => ({ get: () => Promise.resolve({ exists: true, data: () => ({ pin: 'x' }) }) }) }) },
};
ctx.window = { PublicKeyCredential: { isUserVerifyingPlatformAuthenticatorAvailable: () => Promise.resolve(HAY_FACE) }, matchMedia: () => ({ matches: COARSE }), dispatchEvent() {} };
ctx.PublicKeyCredential = ctx.window.PublicKeyCredential;
vm.createContext(ctx);
vm.runInContext(leer('owner-mode.js'), ctx, { filename: 'owner-mode.js' });
vm.runInContext(leer('dueno-llave.js'), ctx, { filename: 'dueno-llave.js' });
const run = c => vm.runInContext(c, ctx);
const espera = () => new Promise(r => setImmediate(r));
const tecla = (key, extra) => { const e = Object.assign({ key, prevented: false, preventDefault() { this.prevented = true; }, stopPropagation() {} }, extra); ctx._tecla(e); return e; };

(async () => {
  console.log('\n1) ⌨️ El PIN con el teclado de la compu');
  ok(typeof ctx._tecla === 'function', 'escucha el teclado');
  ok(tecla('5').prevented === false, 'con el cartel cerrado, las teclas no hacen nada');
  await ctx.openOwnerPinModal();
  ok(!els['owner-pin-modal'].classList.contains('hidden'), 'se abre el cartel del PIN');
  const buscador = nuevoEl('search'); buscador.tagName = 'INPUT'; ACTIVO = buscador;
  const e1 = tecla('1');
  ok(run('_ownerPinBuf') === '1' && e1.prevented && BLURS.includes('search'), 'un número escribe en el PIN (y no cae en el buscador)');
  tecla('PageDown', { code: 'Numpad9' });
  ok(run('_ownerPinBuf') === '19', 'el teclado numérico, aunque el Bloq Num esté apagado');
  tecla('Backspace');
  ok(run('_ownerPinBuf') === '1', '⌫ borra el último');
  tecla('7'); tecla('Delete');
  ok(run('_ownerPinBuf') === '', 'Supr borra todo');
  ok(tecla('a').prevented === false && tecla('5', { ctrlKey: true }).prevented === false, 'letras y atajos (Ctrl+…) no se tocan');
  els['owner-pin-reset-confirm'].classList.remove('hidden');
  tecla('3');
  ok(run('_ownerPinBuf') === '', 'con "¿Borrar el PIN?" abierto, los números no escriben');
  els['owner-pin-reset-confirm'].classList.add('hidden');
  tecla('1'); tecla('2'); tecla('3'); tecla('4');
  await espera(); await espera();
  ok(run('OWNER_MODE') === true && els['owner-pin-modal'].classList.contains('hidden'), 'con los 4 números (teclado numérico incluido) entra al modo dueño');
  ctx.lockOwnerMode();
  await ctx.openOwnerPinModal();
  tecla('Escape');
  ok(els['owner-pin-modal'].classList.contains('hidden'), 'Esc cierra el cartel');

  console.log('\n2) El de la caja también');
  const CAJA = [];
  ctx.cajaOwnerPin = d => CAJA.push(d); ctx.cajaOwnerPinBack = () => CAJA.push('⌫'); ctx.closeCajaOwnerPin = () => { CAJA.push('✕'); els['caja-owner-modal'].classList.add('hidden'); };
  els['caja-owner-modal'].classList.remove('hidden');
  tecla('8'); tecla('Backspace'); tecla('Escape');
  ok(CAJA.join() === '8,⌫,✕', 'números, ⌫ y Esc en el PIN de la caja', CAJA);
  const ce = leer('caja_extra.js');
  ok(/dlAlAbrir\('caja-owner-modal', _cajaOwnerPinOk\)/.test(ce) && (ce.match(/dlAlAbrir\('caja-owner-modal'/g) || []).length === 2, 'la caja pide Face ID al abrir (modo dueño y acción puntual)');
  ok(/if \(result\.ok\) \{\s*_cajaOwnerPinOk\(\);[\s\S]{0,140}dlOfrecer\(\)/.test(ce), 'y ofrece activarlo después de un PIN bien puesto');

  console.log('\n3) 🙂 Ofrecer Face ID después del PIN (en el celu)');
  LLAMADAS.length = 0;
  await ctx.openOwnerPinModal();
  ok(!els['owner-pin-modal'].children.some(h => h.className === 'dl-face') && !LLAMADAS.length, 'sin Face ID activado: solo el PIN, no pide la cara');
  ['1', '2', '3', '4'].forEach(d => tecla(d));
  await espera(); await espera(); await espera();
  const of = els['dl-oferta'];
  ok(of && /Entrar con Face ID la próxima vez/.test(of.innerHTML), 'después del PIN: "¿Entrar con Face ID la próxima vez?"');
  of.querySelector('.dl-of-si').onclick();
  await espera();
  const cfg = JSON.parse(LS.tpDuenoFaceId || 'null');
  ok(LLAMADAS.some(x => x[0] === 'create' && x[1] === 'platform') && cfg && cfg.id && cfg.uid === 'uid-alan', '"Activar" crea la llave del celu (de esta cuenta)', cfg);
  ok(TOASTS.some(t => /próxima vez entrás con Face ID/.test(t[0])), 'y avisa');
  ctx.lockOwnerMode();
  await ctx.dlOfrecer();
  ok(!els['dl-oferta'], 'ya activado, no lo vuelve a ofrecer');

  console.log('\n4) 🙂 Entrar con Face ID');
  LLAMADAS.length = 0;
  await ctx.openOwnerPinModal(); await espera();
  ok(LLAMADAS.some(x => x[0] === 'get'), 'al tocar 🔒 pide la cara enseguida');
  ok(run('OWNER_MODE') === true && els['owner-pin-modal'].classList.contains('hidden'), 'si da bien, entra sin PIN');
  ctx.lockOwnerMode();
  FACE = 'no';
  await ctx.openOwnerPinModal(); await espera();
  ok(run('OWNER_MODE') === false && !els['owner-pin-modal'].classList.contains('hidden'), 'si se cancela, queda el PIN');
  const box = els['owner-pin-modal'].children.find(h => h.className === 'dl-face');
  ok(box && /Entrar con Face ID/.test(box.innerHTML) && /Sacar Face ID de este celu/.test(box.innerHTML), 'con un botón para volver a probar (y para sacarlo)');
  FACE = 'ok';
  box.querySelector('.dl-face-btn').onclick(); await espera();
  ok(run('OWNER_MODE') === true, 'el botón vuelve a pedir la cara y entra');
  ctx.lockOwnerMode();
  // Acción puntual (requireOwnerPin): Face ID hace la acción, no entra al modo dueño
  let hecho = 0;
  ctx.requireOwnerPin(() => hecho++, 'Para borrar'); await espera();
  ok(hecho === 1 && run('OWNER_MODE') === false, 'con una acción que pide el PIN: hace la acción');
  // Otra cuenta en el mismo celu: no vale
  UID = 'uid-otro';
  LLAMADAS.length = 0;
  await ctx.openOwnerPinModal(); await espera();
  ok(!LLAMADAS.some(x => x[0] === 'get') && run('OWNER_MODE') === false, 'con otra cuenta en el celu, la llave no vale');
  UID = 'uid-alan';
  ctx.closeOwnerPinModal();

  console.log('\n5) Dónde no se ofrece');
  delete LS.tpDuenoFaceId; delete els['dl-oferta'];
  COARSE = false;
  await ctx.dlOfrecer();
  ok(!els['dl-oferta'], 'en la compu (mouse y teclado) no se ofrece: ahí va el teclado');
  COARSE = true; HAY_FACE = false;
  await ctx.dlOfrecer();
  ok(!els['dl-oferta'], 'un celu sin Face ID ni huella, tampoco');
  HAY_FACE = true; LS.tpDuenoFaceIdNo = '1';
  await ctx.dlOfrecer();
  ok(!els['dl-oferta'], '"No preguntar más en este celu" se respeta');

  console.log('\n6) Enganches');
  ok(/<script defer src="dueno-llave\.js"><\/script>/.test(leer('index.html')) && /<script src="dueno-llave\.js"><\/script>/.test(leer('caja.html')) && /<script src="dueno-llave\.js"><\/script>/.test(leer('canje.html')), 'se carga en la app, la caja y Plan canje');
  const om = leer('owner-mode.js');
  ok(/async function openOwnerPinModal\(\) \{[^]*?dlAlAbrir\('owner-pin-modal', _ownerPinOk\);[^]*?await db\.collection\('config'\)/.test(om), 'la cara se pide ANTES de esperar a la base (si no, el iPhone no la muestra)');

  console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
  process.exit(fails ? 1 : 0);
})();
