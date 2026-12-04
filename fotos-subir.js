// ══════════════════════════════════════════════════════════════
// Subida de fotos de equipos (compu y celu usan esto mismo)
// ══════════════════════════════════════════════════════════════
// Antes: una foto por vez (achicar → subir → pedir el link) y todas se
// anotaban en el equipo recién al final. Ahora:
//
//  · de a 3 en paralelo: mientras una sube, la otra ya se está achicando;
//  · se achica con createImageBitmap (decodifica fuera del hilo de la página,
//    respeta la rotación de la cámara) en vez de pasar por un dataURL;
//  · WebP cuando el navegador lo sabe hacer (~30% menos que JPG a la misma
//    calidad); si no, JPG como antes;
//  · cada foto se anota en el equipo apenas sube (la compu la ve al toque),
//    pero en el ORDEN en que se eligieron: la portada es la primera;
//  · progreso real por bytes, y un reintento si se corta la conexión;
//  · las fotos se guardan con caché larga: la página /equipos las vuelve a
//    mostrar sin bajarlas de nuevo.
'use strict';

const FOTO_MAX = 1000;          // px del lado más largo
const FOTO_CALIDAD = 0.7;
const FOTO_PARALELO = 3;
const FOTO_CACHE = 'public, max-age=31536000, immutable';   // el nombre nunca se reusa

let _fotoWebp = null;   // ¿el navegador codifica WebP? (Safari viejo devuelve PNG)

function _fotoCanvasBlob(canvas, tipo, q) {
  return new Promise(ok => canvas.toBlob(b => ok(b), tipo, q));
}

// ── Fotos HEIC (las del iPhone) ──
// Alan (03/12): "necesito que se puedan subir las fotos HEIC de los iPhone".
// Chrome (compu y Android) no sabe abrir HEIC: la foto no se podía achicar
// y no subía. Safari sí, así que primero se prueba lo normal y, solo si
// falla y el archivo es HEIC, se convierte a JPG con vendor/heic-to.js
// (libheif). Pesa 3 MB: se carga recién la primera vez que aparece una
// HEIC, no en cada pantalla.
const FOTO_HEIC_JS = 'vendor/heic-to.js';

// ¿Es HEIC/HEIF? Por el tipo, el nombre o los primeros bytes ("ftypheic"…):
// en la compu el tipo a veces llega vacío.
async function fotoEsHeic(file) {
  if (!file) return false;
  if (/^image\/hei[cf]/i.test(file.type || '') || /\.hei[cf]$/i.test(file.name || '')) return true;
  try {
    const b = new Uint8Array(await file.slice(0, 16).arrayBuffer());
    const txt = String.fromCharCode.apply(null, b);
    return txt.slice(4, 8) === 'ftyp' && /^(heic|heix|hevc|hevx|heim|heis|mif1|msf1)$/.test(txt.slice(8, 12));
  } catch (e) { return false; }
}

let _fotoHeicCarga = null;
function _fotoCargarHeic() {
  if (typeof HeicTo === 'function') return Promise.resolve(HeicTo);
  if (_fotoHeicCarga) return _fotoHeicCarga;
  _fotoHeicCarga = new Promise((ok, mal) => {
    const sc = document.createElement('script');
    sc.src = FOTO_HEIC_JS;
    sc.onload = () => (typeof HeicTo === 'function' ? ok(HeicTo) : mal(new Error('No se pudo abrir la foto HEIC')));
    sc.onerror = () => { _fotoHeicCarga = null; mal(new Error('No se pudo abrir la foto HEIC (sin conexión)')); };
    document.head.appendChild(sc);
  });
  return _fotoHeicCarga;
}

// HEIC → JPG (en buena calidad: después se achica igual que cualquier foto)
async function fotoHeicAJpg(file) {
  const H = await _fotoCargarHeic();
  const blob = await H({ blob: file, type: 'image/jpeg', quality: 0.92 });
  if (!blob || !blob.size) throw new Error('No se pudo abrir la foto HEIC');
  return blob;
}

async function _fotoDecodificar(file) {
  try { return await _fotoDecodificarNativo(file); }
  catch (e) { if (!(await fotoEsHeic(file))) throw e; }
  return _fotoDecodificarNativo(await fotoHeicAJpg(file));
}

async function _fotoDecodificarNativo(file) {
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { /* cae al <img> */ }
  }
  return new Promise((ok, mal) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); ok(img); };
    img.onerror = () => { URL.revokeObjectURL(url); mal(new Error('No se pudo abrir la foto')); };
    img.src = url;
  });
}

// File → { blob, ext, tipo } achicado
async function fotoAchicar(file, max = FOTO_MAX, q = FOTO_CALIDAD) {
  const img = await _fotoDecodificar(file);
  const w0 = img.width, h0 = img.height;
  const k = Math.min(1, max / Math.max(w0, h0));
  const w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  if (img.close) try { img.close(); } catch {}
  if (_fotoWebp !== false) {
    const b = await _fotoCanvasBlob(c, 'image/webp', q);
    _fotoWebp = !!(b && b.type === 'image/webp');
    if (_fotoWebp) return { blob: b, ext: 'webp', tipo: 'image/webp' };
  }
  const b = await _fotoCanvasBlob(c, 'image/jpeg', q);
  if (!b) throw new Error('No se pudo achicar la foto');
  return { blob: b, ext: 'jpg', tipo: 'image/jpeg' };
}

function _fotoPut(ref, blob, meta, alAvanzar) {
  return new Promise((ok, mal) => {
    const task = ref.put(blob, meta);
    if (task && typeof task.on === 'function') {
      task.on('state_changed', s => alAvanzar && alAvanzar(s.bytesTransferred), mal, () => ok(task.snapshot));
    } else {
      Promise.resolve(task).then(ok, mal);   // por si no es un UploadTask
    }
  });
}

// Sube UNA foto (achicada) a la primera carpeta que Storage deje escribir y
// devuelve su link. Sirve para carpetas nuevas cuya regla todavía no se
// publicó en Firebase: esa queda cerrada y se usa la siguiente (por ejemplo
// stock-photos/, que ya está permitida), así la carga no se traba.
async function fotoSubirUna(carpetas, nombreBase, file, op = {}) {
  const storage = op.storage || firebase.storage();
  const { blob, ext, tipo } = await fotoAchicar(file);
  const nombre = `${nombreBase}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}.${ext}`;
  let ultimo = null;
  for (const c of carpetas) {
    try {
      const snap = await _fotoPut(storage.ref(`${c}/${nombre}`), blob, { contentType: tipo, cacheControl: FOTO_CACHE });
      return await snap.ref.getDownloadURL();
    } catch (e) {
      ultimo = e;
      if (!/unauthori[sz]ed|permission|forbidden/i.test(String((e && (e.code || e.message)) || e))) throw e;
    }
  }
  throw ultimo || new Error('Sin carpeta para la foto');
}

// Por qué falló una foto, dicho para el mostrador. Alan (02/12): "cuando
// quiero subir las fotos con el QR desde el celu no me deja". La pantalla
// decía siempre "Revisá la conexión" fallara por lo que fallara (permiso de
// la cuenta, foto que el celu no puede abrir, espacio de Firebase, red), así
// que no había forma de saber qué pasaba. Ahora dice el motivo.
function fotoMotivo(e) {
  const c = String((e && (e.code || e.name)) || '').toLowerCase();
  const m = String((e && e.message) || e || '').toLowerCase();
  if (/unauthori[sz]ed|permission|forbidden|unauthenticated/.test(c + ' ' + m))
    return 'Firebase no deja subir con esta cuenta (permiso). Entrá con la cuenta del local o la de un empleado, o publicá las reglas de Storage.';
  if (/quota|billing|payment|402/.test(c + ' ' + m))
    return 'Firebase Storage no acepta más fotos (se llenó el espacio o hay un problema con el plan/la tarjeta en Firebase).';
  if (/retry-limit|network|unavailable|offline|failed to fetch|timeout|canceled/.test(c + ' ' + m))
    return 'Se cortó la conexión mientras subía. Probá de nuevo con mejor señal o Wi-Fi.';
  if (/heic/.test(c + ' ' + m))
    return 'No se pudo convertir la foto HEIC del iPhone. Probá de nuevo con conexión, o en el iPhone: Ajustes → Cámara → Formatos → "Más compatible".';
  if (/abrir la foto|achicar|decode|invalidstate|encoding/.test(c + ' ' + m))
    return 'No se pudo abrir esa foto (formato raro). Probá sacarla con 📸 en vez de elegirla de la galería.';
  if (/not-found|no document|no existe/.test(c + ' ' + m))
    return 'Ese equipo ya no está en el stock.';
  return 'Error de Firebase: ' + (c || m || 'desconocido');
}

// Sube `files` al equipo `stockId`.
//   op.storage, op.db       → firebase.storage() / firebase.firestore()
//   op.col                  → la colección del documento ('stock'; 'repairs'
//                             para las fotos de una reparación, rep-fotos.js)
//   op.carpetas             → dónde va en Storage, en orden de preferencia: si
//                             la primera no tiene permiso (regla sin publicar)
//                             se usa la siguiente. Por defecto stock-photos/{id}.
//   op.alProgreso({ hechas, total, pct })
//   op.alSubir(url, i)      → cada foto ya anotada en el equipo
// Devuelve { urls, fallas, motivo } (motivo: por qué falló la última que falló).
async function fotosSubir(stockId, files, op = {}) {
  files = Array.from(files || []);
  const total = files.length;
  if (!total) return { urls: [], fallas: 0 };
  const storage = op.storage || firebase.storage();
  const db = op.db || firebase.firestore();
  const doc = db.collection(op.col || 'stock').doc(stockId);
  const carpetas = (Array.isArray(op.carpetas) && op.carpetas.length) ? op.carpetas : [`stock-photos/${stockId}`];
  let ci = 0;   // la carpeta que anda (si una no tiene permiso, se pasa a la siguiente para todas)
  const union = (...v) => firebase.firestore.FieldValue.arrayUnion(...v);

  // Progreso: bytes subidos / bytes a subir (los tamaños se conocen al achicar;
  // mientras tanto se estima con el original).
  const tam = files.map(f => Math.max(1, f.size || 1));
  const subido = files.map(() => 0);
  let hechas = 0;
  const avisar = () => {
    if (!op.alProgreso) return;
    const pct = Math.round(100 * subido.reduce((a, b) => a + b, 0) / tam.reduce((a, b) => a + b, 0));
    op.alProgreso({ hechas, total, pct: Math.min(99, pct) });
  };
  avisar();

  const urls = new Array(total).fill(null);
  const base = Date.now().toString(36);

  let ultimoError = null;
  async function una(i) {
    for (let intento = 0; intento < 2; intento++) {
      try {
        const { blob, ext, tipo } = await fotoAchicar(files[i]);
        tam[i] = blob.size || 1;
        let snap = null;
        for (;;) {
          const ref = storage.ref(`${carpetas[ci]}/${base}_${i}_${intento}.${ext}`);
          try {
            snap = await _fotoPut(ref, blob, { contentType: tipo, cacheControl: FOTO_CACHE }, b => { subido[i] = b; avisar(); });
            break;
          } catch (e) {
            const sinPermiso = /unauthori[sz]ed|permission|forbidden/i.test(String((e && (e.code || e.message)) || e));
            if (sinPermiso && ci < carpetas.length - 1) { ci++; continue; }
            throw e;
          }
        }
        subido[i] = tam[i];
        return await snap.ref.getDownloadURL();
      } catch (e) {
        console.warn(`foto ${i + 1}: intento ${intento + 1} falló`, e);
        subido[i] = 0;
        ultimoError = e;
        // Sin permiso o con una foto que no abre, reintentar es lo mismo
        if (/unauthori[sz]ed|permission|abrir la foto|achicar/i.test(String((e && (e.code || e.message)) || e))) return null;
        if (intento === 1) return null;
      }
    }
    return null;
  }

  // Las subidas van en paralelo, pero se anotan en el equipo en orden: la foto
  // 2 espera a que esté anotada la 1 (así la portada es la que elegiste primero).
  const promesas = new Array(total);
  let sig = 0;
  const trabajador = async () => {
    while (sig < total) { const i = sig++; promesas[i] = una(i); await promesas[i]; }
  };
  const pool = Array.from({ length: Math.min(FOTO_PARALELO, total) }, trabajador);

  let fallas = 0;
  for (let i = 0; i < total; i++) {
    while (!promesas[i]) await new Promise(r => setTimeout(r, 30));   // todavía no arrancó
    const url = await promesas[i];
    if (!url) { fallas++; continue; }
    try {
      await doc.update({ fotos: union(url) });
      urls[i] = url;
      hechas++;
      avisar();
      if (op.alSubir) op.alSubir(url, i);
    } catch (e) {
      console.error('anotar foto en el equipo:', e);
      ultimoError = e;
      fallas++;
    }
  }
  await Promise.all(pool);
  if (op.alProgreso) op.alProgreso({ hechas, total, pct: 100 });
  return { urls: urls.filter(Boolean), fallas, motivo: fallas ? fotoMotivo(ultimoError) : '' };
}
