// 📷 Fotos del equipo en las reparaciones (rep-fotos.js). Alan (04/12): "en
// las reparaciones, dejame agregar las fotos de los equipos que ingresan, de
// la misma forma que ingresamos las fotos de los equipos de venta". Antes
// había una sola foto suelta (base64 adentro de la reparación) además de
// adelante/atrás. Ahora: grilla de varias, desde la compu o con el QR del celu.
const fs = require('fs'), vm = require('vm'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');

const els = {}, TOASTS = [], SUBIDAS = [], UPD = [];
const el = id => (els[id] = els[id] || { id, innerHTML: '', value: '' });
const ctx = { console: { log() {}, warn() {}, error() {} }, Math, Number, String, Array, Object, JSON, Promise, Date, setTimeout,
  esc: s => String(s == null ? '' : s).replace(/</g, '&lt;'),
  toast: (m, t) => TOASTS.push([m, t]), confirm: () => true,
  location: { origin: 'https://app.techpoint' },
  URL: { createObjectURL: f => 'blob:' + f.name, revokeObjectURL() {} },
  window: {},
  // Como un navegador: lo que no está en la página no existe (la ventana del QR
  // aparece recién cuando se agrega, con los elementos que tiene adentro)
  document: { getElementById: id => (id === 'rep-fotos-mas' ? el(id) : (els[id] || null)),
    body: { appendChild: n => { els[n.id] = n; for (const m of String(n.innerHTML).matchAll(/id="([\w-]+)"/g)) el(m[1]); } },
    createElement: () => ({ addEventListener() {}, remove() { delete els[this.id]; delete els['rf-qr-fotos']; }, set innerHTML(v) { this._h = v; }, get innerHTML() { return this._h; } }) },
  qrSvg: u => `<svg data-url="${u}"></svg>`,
  firebase: { firestore: { FieldValue: { arrayRemove: v => ({ quitar: v }) } } },
  db: { collection: c => ({ doc: id => ({ update: async d => UPD.push([c, id, d]), onSnapshot: cb => { cb({ exists: true, data: () => ({ fotos: ['u1', 'u2', 'u3'] }) }); return () => {}; } }) }) },
  fotosSubir: async (id, files, op) => { SUBIDAS.push({ id, n: files.length, op }); return { urls: files.map(f => 'https://x/' + f.name), fallas: 0 }; },
  REPAIRS: [{ id: 'r1', nOrden: 9123, marca: 'Samsung', modelo: 'A54', fotos: ['u1'] }],
};
vm.createContext(ctx);
vm.runInContext(leer('rep-fotos.js'), ctx, { filename: 'rep-fotos.js' });
const run = c => vm.runInContext(c, ctx);

(async () => {
  console.log('\n1) En el formulario');
  ctx.rfReset(ctx.REPAIRS[0]);
  let h = els['rep-fotos-mas'].innerHTML;
  ok(/src="u1"/.test(h) && /multiple/.test(h) && /accept="image\/\*,\.heic,\.heif"/.test(h) && /Agregar fotos/.test(h) && /Desde el celu/.test(h),
     'la grilla: las que tiene + "＋ Agregar fotos" (varias, también HEIC) + "📱 Desde el celu"');
  ctx.rfElegir({ files: [{ name: 'a.jpg' }, { name: 'b.heic' }], value: 'x' });
  h = els['rep-fotos-mas'].innerHTML;
  ok((h.match(/Se sube al guardar/g) || []).length === 2 && /Foto de iPhone/.test(h), 'las elegidas se ven y dicen "Se sube al guardar"');
  ctx.rfQuitarPendiente(1);
  ok((els['rep-fotos-mas'].innerHTML.match(/Se sube al guardar/g) || []).length === 1, 'se puede quitar una antes de guardar');

  console.log('\n2) Al guardar');
  await ctx.rfSubirPendientes({ id: 'r1', nOrden: 9123, fotos: ['u1'] });
  ok(SUBIDAS.length === 1 && SUBIDAS[0].n === 1 && SUBIDAS[0].op.col === 'repairs' && SUBIDAS[0].op.carpetas.join() === 'reparaciones/r1,stock-photos/rep-r1',
     'sube a la reparación (reparaciones/; si esa regla no está publicada, stock-photos/rep-)', SUBIDAS);
  ok(JSON.stringify(ctx.REPAIRS[0].fotos) === '["u1","https://x/a.jpg"]' && TOASTS.some(t => /guardada en la N°9123/.test(t[0])), 'quedan en la reparación y avisa', ctx.REPAIRS[0].fotos);
  ok(ctx.rfSubirPendientes({ id: 'r1' }) === null, 'sin fotos nuevas no hace nada');

  console.log('\n3) Quitar una ya guardada');
  ctx.rfReset(ctx.REPAIRS[0]);
  await ctx.rfQuitarFoto(0);
  ok(UPD.some(u => u[0] === 'repairs' && u[1] === 'r1' && u[2].fotos.quitar === 'u1'), 'la saca de la lista de la reparación', UPD);

  console.log('\n4) 📱 Desde el celu');
  ctx.rfReset(null);
  ctx.rfQrCelu();
  ok(TOASTS.some(t => /Primero guardá la reparación/.test(t[0])), 'una reparación nueva: primero hay que guardarla');
  ctx.rfQrCelu('r1');
  const qr = els['rf-qr'] && els['rf-qr'].innerHTML;
  ok(/data-url="https:\/\/app\.techpoint\/fotos-celu\.html\?rep=r1"/.test(qr) && /N°9123/.test(qr), 'el QR abre fotos-celu.html?rep=… con el N° de orden', qr && qr.slice(0, 300));
  ok(/3 fotos/.test(els['rf-qr-fotos'] ? els['rf-qr-fotos'].innerHTML : ''), 'y muestra las fotos a medida que llegan');
  run('rfQrCerrar()');

  console.log('\n5) En la ficha');
  const f = ctx.rfFotosHtml({ id: 'r9', fotos: ['x1', 'x2'] });
  ok(/Fotos del equipo \(2\)/.test(f) && /src="x1"/.test(f) && /rfQrCelu\('r9'\)/.test(f), 'la galería y "Agregar desde el celu"');
  ok(/src="data:viejo"/.test(ctx.rfFotosHtml({ id: 'r8', foto: 'data:viejo' })), 'las reparaciones con la foto suelta de antes la siguen mostrando');

  console.log('\n6) Enganchado');
  const rp = leer('repairs.js'), idx = leer('index.html'), celu = leer('fotos-celu.js'), sub = leer('fotos-subir.js');
  ok(/id="rep-fotos-mas" class="photo-gallery"/.test(idx) && /<script defer src="rep-fotos\.js"><\/script>/.test(idx), 'index.html: la grilla en el formulario y el script');
  ok(/rfReset\(id \? \(REPAIRS\.find/.test(rp) && (rp.match(/rfSubirPendientes\(/g) || []).length === 2 && /rfFotosHtml\(r\)/.test(rp), 'repairs.js: al abrir, al guardar (nueva y editada) y en la ficha');
  ok(/<div class="fg fg--full" style="display:none">\s*<label class="fl">📷 Foto del equipo<\/label>/.test(idx), 'la foto suelta de antes, escondida (editar una vieja no la borra)');
  ok(/const REP = QS\.get\('rep'\)/.test(celu) && /const COL = REP \? 'repairs' : 'stock'/.test(celu) && /'fotos-celu\.html\?' \+ \(REP \? 'rep=' : 'id='\)/.test(celu), 'fotos-celu.js: sirve para reparaciones (?rep=) y vuelve ahí después del login');
  ok(/db\.collection\(op\.col \|\| 'stock'\)/.test(sub) && /if \(sinPermiso && ci < carpetas\.length - 1\) \{ ci\+\+; continue; \}/.test(sub), 'fotos-subir.js: colección y carpetas a elección (si una no tiene permiso, la siguiente)');

  console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
  process.exit(fails ? 1 : 0);
})();
