// 📷 Fotos desde el celu (QR): si una foto no sube, decir POR QUÉ. Alan
// (02/12): "cuando quiero subir las fotos de los equipos a través del QR
// ... no me deja". La pantalla decía siempre "Revisá la conexión" fallara
// por lo que fallara, así que no había forma de saber qué pasaba.
const fs = require('fs'), vm = require('vm'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');

const ctx = { console: { log() {}, warn() {}, error() {} }, Math, Number, String, Array, Object, JSON, Date, Promise, setTimeout, RegExp };
vm.createContext(ctx);
vm.runInContext(leer('fotos-subir.js'), ctx, { filename: 'fotos-subir.js' });

console.log('\n1) El motivo, dicho para el mostrador');
const M = e => ctx.fotoMotivo(e);
ok(/no deja subir con esta cuenta/.test(M({ code: 'storage/unauthorized' })), 'sin permiso en Storage → "no deja subir con esta cuenta"');
ok(/no deja subir con esta cuenta/.test(M({ code: 'permission-denied' })), 'sin permiso en el stock (Firestore) → lo mismo');
ok(/se llenó el espacio|plan/.test(M({ code: 'storage/quota-exceeded' })), 'sin espacio / plan de Firebase');
ok(/Se cortó la conexión/.test(M({ code: 'storage/retry-limit-exceeded' })), 'sin señal');
ok(/No se pudo abrir esa foto/.test(M(new Error('No se pudo abrir la foto'))), 'foto que no se puede abrir (formato raro)');
ok(/Error de Firebase: storage\/raro/.test(M({ code: 'storage/raro' })), 'cualquier otro: el código, para poder averiguarlo');

console.log('\n2) fotosSubir devuelve el motivo');
let puts = 0;
const fakeStorage = code => ({ ref: () => ({ put: () => { puts++; return { on: (ev, p, err) => setTimeout(() => err({ code }), 1) }; } }) });
const fakeDb = { collection: () => ({ doc: () => ({ update: async () => {} }) }) };
ctx.firebase = { firestore: { FieldValue: { arrayUnion: v => v } } };
ctx.fotoAchicar = async () => ({ blob: { size: 10 }, ext: 'jpg', tipo: 'image/jpeg' });
(async () => {
  const r = await ctx.fotosSubir('abcd', [{ size: 1 }, { size: 1 }], { storage: fakeStorage('storage/unauthorized'), db: fakeDb });
  ok(r.urls.length === 0 && r.fallas === 2 && /no deja subir con esta cuenta/.test(r.motivo), 'sin permiso: 0 subidas y el motivo', r);
  ok(puts === 2, 'sin permiso no reintenta (sería lo mismo): 1 intento por foto', puts);
  puts = 0;
  const r2 = await ctx.fotosSubir('abcd', [{ size: 1 }], { storage: fakeStorage('storage/retry-limit-exceeded'), db: fakeDb });
  ok(puts === 2 && /Se cortó la conexión/.test(r2.motivo), 'sin señal: reintenta una vez y después avisa', { puts, m: r2.motivo });

  console.log('\n3) La pantalla del celu y la compu lo muestran');
  const celu = leer('fotos-celu.js');
  ok(/Subieron \$\{bien\} de \$\{n\}\. \$\{r\.motivo/.test(celu) && !/Revisá la conexión y probá de nuevo/.test(celu), 'celu: dice el motivo (antes siempre "Revisá la conexión")');
  ok(/Entraste como <b>/.test(celu) && /id="cuenta"/.test(leer('fotos-celu.html')) && /signOut\(\)/.test(celu), 'celu: muestra con qué cuenta entró y deja cambiarla');
  ok(/const \{ urls, fallas, motivo \} = await fotosSubir/.test(leer('stock-extras.js')), 'compu: también dice el motivo');

  console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
  process.exit(fails ? 1 : 0);
})();
