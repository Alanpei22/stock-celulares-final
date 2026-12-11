// sw.js: JS/CSS/JSON se piden PRIMERO a la red (Alan, 11/12: "los cambios no
// están"). Antes salía lo guardado y se actualizaba atrás, así que después de
// un deploy la app seguía con el código viejo. Lo guardado queda para cuando no
// hay internet o la red tarda más de 4 segundos.
const fs = require('fs'), vm = require('vm'), path = require('path');
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const src = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');

function armar(red) {
  const guardado = { '/print.js': { ok: true, v: 'VIEJO', clone() { return this; } } };
  const handlers = {};
  const cache = { match: async r => guardado[r.path], put: (r, res) => { guardado[r.path] = res; }, addAll: async () => {} };
  const ctx = { console, URL, Promise, setTimeout: (f, ms) => setTimeout(f, Math.min(ms, 40)),
    self: { addEventListener: (n, f) => { handlers[n] = f; }, skipWaiting() {}, clients: { claim() {} } },
    caches: { open: async () => cache, keys: async () => [], match: async r => guardado[r.path], delete: async () => {} },
    fetch: red, clients: {} };
  vm.createContext(ctx); vm.runInContext(src, ctx);
  return async p => { let resp; handlers.fetch({ request: { url: 'https://x.app' + p, path: p }, respondWith(pr) { resp = pr; } }); return resp; };
}
const res = v => ({ ok: true, v, clone() { return this; } });

(async () => {
  let pedir = armar(async () => res('NUEVO'));
  ok((await pedir('/print.js')).v === 'NUEVO', 'con internet: sale el código NUEVO aunque haya uno guardado');
  pedir = armar(async () => { throw new Error('sin red'); });
  ok((await pedir('/print.js')).v === 'VIEJO', 'sin internet: usa lo guardado');
  pedir = armar(() => new Promise(ok2 => setTimeout(() => ok2(res('NUEVO')), 400)));
  ok((await pedir('/print.js')).v === 'VIEJO', 'red muy lenta: no se queda colgada, usa lo guardado');
  pedir = armar(() => new Promise(ok2 => setTimeout(() => ok2(res('NUEVO')), 200)));
  ok((await pedir('/nuevo.js')).v === 'NUEVO', 'red lenta y nada guardado: espera a la red');
  console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
  process.exit(fails ? 1 : 0);
})();
