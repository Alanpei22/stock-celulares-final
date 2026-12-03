// 📷 Fotos HEIC del iPhone (fotos-subir.js). Alan (03/12): "necesito que se
// puedan subir las fotos HEIC de los iPhone". Chrome (compu y Android) no
// sabe abrir HEIC: la foto no se podía achicar y no subía. Ahora, si no abre
// y es HEIC, se convierte a JPG con vendor/heic-to.js (libheif), que se
// carga solo cuando hace falta (pesa 3 MB). La conversión de verdad se
// probó en Chromium con fotos HEIC reales (ver el commit); acá se prueba el
// camino.
const fs = require('fs'), vm = require('vm'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');

const SCRIPTS = [];
const ctx = { console: { log() {}, warn() {}, error() {} }, Math, Number, String, Array, Object, JSON, Date, Promise, setTimeout, RegExp, Uint8Array,
  document: { createElement: () => ({}), head: { appendChild: sc => { SCRIPTS.push(sc.src); setTimeout(() => { ctx.HeicTo = async ({ blob, type }) => ({ size: 10, type, de: blob.name }); sc.onload(); }, 1); } } } };
vm.createContext(ctx);
vm.runInContext(leer('fotos-subir.js'), ctx, { filename: 'fotos-subir.js' });
const archivo = (name, type, cabecera) => ({ name, type, size: 100,
  slice: () => ({ arrayBuffer: async () => Uint8Array.from(Buffer.from(cabecera || '\0\0\0\0xxxxxxxx', 'latin1')).buffer }) });

(async () => {
  console.log('\n1) Reconocer una HEIC');
  ok(await ctx.fotoEsHeic(archivo('IMG_0001.HEIC', '')), 'por el nombre (.HEIC)');
  ok(await ctx.fotoEsHeic(archivo('foto', 'image/heic')), 'por el tipo');
  ok(await ctx.fotoEsHeic(archivo('foto', '', '\0\0\0\x18ftypheic\0\0')), 'por los primeros bytes (en la compu el tipo a veces viene vacío)');
  ok(!(await ctx.fotoEsHeic(archivo('foto.jpg', 'image/jpeg', '\xff\xd8\xff\xe0\0\x10JFIF\0'))), 'un JPG no es HEIC');

  console.log('\n2) Si Chrome no la abre, se convierte');
  const abiertas = [];
  ctx._fotoDecodificarNativo = async f => { if (/heic/i.test(f.name || '') && !f.de) throw new Error('decode'); abiertas.push(f.de ? 'jpg de ' + f.de : f.name); return { width: 1, height: 1 }; };
  await ctx._fotoDecodificar(archivo('IMG_0001.HEIC', 'image/heic'));
  ok(abiertas[0] === 'jpg de IMG_0001.HEIC' && SCRIPTS.join() === 'vendor/heic-to.js', 'la HEIC se pasa a JPG y se abre', { abiertas, SCRIPTS });
  await ctx._fotoDecodificar(archivo('IMG_0002.HEIC', 'image/heic'));
  ok(SCRIPTS.length === 1, 'el convertidor se carga UNA vez (pesa 3 MB)');
  await ctx._fotoDecodificar(archivo('a.jpg', 'image/jpeg'));
  ok(abiertas[2] === 'a.jpg' && SCRIPTS.length === 1, 'un JPG ni lo toca');
  let err = null;
  ctx._fotoDecodificarNativo = async () => { throw new Error('decode'); };
  try { await ctx._fotoDecodificar(archivo('roto.jpg', 'image/jpeg')); } catch (e) { err = e.message; }
  ok(err === 'decode', 'una foto rota que no es HEIC sigue dando su error');
  ok(/HEIC del iPhone/.test(ctx.fotoMotivo(new Error('No se pudo abrir la foto HEIC'))), 'si la conversión falla, el aviso lo dice');

  console.log('\n3) Dónde');
  ok(fs.statSync(DIR + 'vendor/heic-to.js').size > 1e6 && /var HeicTo = /.test(leer('vendor/heic-to.js').slice(0, 200)) && fs.existsSync(DIR + 'vendor/heic-to.LICENSE'), 'vendor/heic-to.js (con su licencia)');
  const noPrecarga = ['index.html', 'caja.html', 'fotos-celu.html'].every(f => !leer(f).includes('heic-to.js'));
  ok(noPrecarga, 'ninguna página lo carga de entrada');
  ['fotos-celu.html', 'catalogo-stock.js', 'stock-extras.js', 'inventario.js', 'listo-qr.js'].forEach(f =>
    ok(leer(f).includes('accept="image/*,.heic,.heif"') && !leer(f).includes('accept="image/*"'), `${f}: el selector de archivos muestra las .heic`));
  ok(/onerror="this\.outerHTML='<span class=&quot;photo-heic&quot;>📷 Foto de iPhone/.test(leer('catalogo-stock.js')), 'la vista previa de una HEIC no queda rota en la compu');

  console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
  process.exit(fails ? 1 : 0);
})();
