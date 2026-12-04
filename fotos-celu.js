// Celu → fotos de un equipo del stock (fotos-celu.html?id=XXXX) o de una
// reparación (fotos-celu.html?rep=XXXX, rep-fotos.js: Alan, 04/12, "las fotos
// de los equipos que ingresan, de la misma forma que los de venta").
//
// En la compu, el formulario del equipo muestra un QR (catalogo-stock.js).
// Se escanea con el celu, se sacan las fotos y suben a Firebase Storage
// achicadas (1000 px, JPG 70%), igual que desde la compu. Cada foto se suma
// al equipo con arrayUnion: si la compu agrega o reordena fotos al mismo
// tiempo, no se pisan.
//
// Pide sesión (Storage y el stock solo se escriben con una cuenta del
// negocio). Si el celu no estaba logueado, el login lo devuelve acá.
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const QS = new URLSearchParams(location.search);
  const REP = QS.get('rep') || '';                 // una reparación
  const ID = REP || QS.get('id') || '';
  const COL = REP ? 'repairs' : 'stock';
  const OPS = REP ? { col: 'repairs', carpetas: [`reparaciones/${ID}`, `stock-photos/rep-${ID}`] } : {};
  let fotos = [];
  let subiendo = 0;

  function error(html) {
    $('cargando').classList.add('hidden');
    $('app').classList.add('hidden');
    const e = $('error');
    e.innerHTML = html;
    e.classList.remove('hidden');
  }

  function estado(txt, cls) {
    const e = $('estado');
    e.textContent = txt || '';
    e.className = 'estado' + (cls ? ' ' + cls : '');
  }

  function pintar(pendientes) {
    const g = $('grilla');
    g.innerHTML = fotos.map((u, i) =>
      `<div><img src="${u.replace(/"/g, '&quot;')}" alt="">${i === 0 && !REP ? '<span class="port">Portada</span>' : ''}</div>`).join('')
      + (pendientes || []).map(u => `<div class="subiendo"><img src="${u}" alt=""></div>`).join('');
  }

  // Varias tandas pueden estar subiendo a la vez (sacás una foto, y otra
  // mientras sube la primera): el progreso suma todas.
  const tandas = new Set();
  function progreso() {
    let hechas = 0, total = 0, pctSum = 0;
    tandas.forEach(t => { hechas += t.hechas; total += t.total; pctSum += t.pct * t.total; });
    const barra = $('barra');
    if (!total) { barra.classList.add('hidden'); return; }
    barra.classList.remove('hidden');
    $('barra-i').style.width = Math.round(pctSum / total) + '%';
    estado(`📤 Subiendo ${hechas + 1 > total ? total : hechas + 1} de ${total}…`);
  }

  async function subir(files) {
    files = Array.from(files || []);
    if (!files.length) return;
    const previas = files.map(f => URL.createObjectURL(f));
    const t = { hechas: 0, total: files.length, pct: 0, previas };
    tandas.add(t);
    subiendo += files.length;
    pintarTodo();
    progreso();
    let r = { urls: [], fallas: files.length };
    try {
      r = await fotosSubir(ID, files, Object.assign({}, OPS, {
        alProgreso: p => { t.hechas = p.hechas; t.pct = p.pct; progreso(); },
        // Cada foto que queda anotada deja de mostrarse como "subiendo"
        alSubir: (url, i) => { if (previas[i]) { URL.revokeObjectURL(previas[i]); previas[i] = null; } pintarTodo(); },
      }));
    } catch (e) { console.error('subir fotos:', e); r.motivo = fotoMotivo(e); }
    previas.forEach(u => u && URL.revokeObjectURL(u));
    tandas.delete(t);
    subiendo -= files.length;
    pintarTodo();
    progreso();
    const bien = r.urls.length, n = files.length;
    if (subiendo) return;   // hay otra tanda en curso: su mensaje manda
    if (bien === n) estado(`✅ ${bien} foto${bien === 1 ? '' : 's'} subida${bien === 1 ? '' : 's'} · ya está${bien === 1 ? '' : 'n'} en la compu`, 'ok');
    else estado(`⚠️ Subieron ${bien} de ${n}. ${r.motivo || 'Probá de nuevo.'}`, 'err');
    if (navigator.vibrate) try { navigator.vibrate(60); } catch {}
  }

  // Las ya subidas + las que están subiendo (con ⏳)
  function pintarTodo() {
    const pend = [];
    tandas.forEach(t => t.previas.forEach(u => u && pend.push(u)));
    pintar(pend);
  }

  async function iniciar() {
    if (!/^[A-Za-z0-9_-]{4,60}$/.test(ID)) {
      error('Este link no es válido.<br>Escaneá de nuevo el QR que aparece en la compu.');
      return;
    }
    const volver = 'fotos-celu.html?' + (REP ? 'rep=' : 'id=') + ID;
    const user = await requireAuth('login.html?next=' + encodeURIComponent(volver));
    if (!user) return;
    const db = _fbInit();
    // Con qué cuenta entró el celu: si es una que no es del local, Firebase
    // no la deja subir y hay que saberlo para entrar con otra.
    const quien = String(user.email || '').replace(/@techpoint\.local$/i, '');
    if ($('cuenta')) $('cuenta').innerHTML = `Entraste como <b>${esc(quien || 'sin nombre')}</b> · <a href="#" id="b-salir">cambiar de cuenta</a>`;
    if ($('b-salir')) $('b-salir').onclick = async ev => { ev.preventDefault(); await signOut(); location.replace('login.html?next=' + encodeURIComponent(volver)); };
    // En vivo: si la compu reordena o borra, se ve acá también
    if (REP) {
      // En una reparación no hay portada: todas las fotos valen igual
      document.title = 'Fotos de la reparación · TechPoint';
      const h1 = document.querySelector('h1'); if (h1) h1.textContent = '📷 Fotos de la reparación';
      const tip = document.querySelector('.tip:not(#cuenta)');
      if (tip) tip.innerHTML = 'Las fotos aparecen solas en la compu, en la ficha de la reparación.<br>Rayones, golpes, la pantalla, lo que convenga dejar registrado.';
    }
    db.collection(COL).doc(ID).onSnapshot(d => {
      if (!d.exists) { error(REP ? 'Esa reparación ya no existe.' : 'Ese equipo ya no está en el stock.'); return; }
      const p = d.data();
      const repite = p.marca && String(p.modelo || '').toLowerCase().startsWith(String(p.marca).toLowerCase());
      $('nombre').textContent = (REP && p.nOrden ? 'N°' + p.nOrden + ' · ' : '') + ([repite ? '' : p.marca, p.modelo].filter(Boolean).join(' ') || 'Equipo');
      $('detalle').textContent = REP
        ? [p.falla || p.arreglo, p.imei ? 'IMEI …' + String(p.imei).slice(-4) : ''].filter(Boolean).join(' · ')
        : [p.almacenamiento, p.color, p.estado, p.imei ? '…' + String(p.imei).slice(-4) : ''].filter(Boolean).join(' · ');
      fotos = Array.isArray(p.fotos) ? p.fotos : [];
      pintarTodo();
      $('cargando').classList.add('hidden');
      $('app').classList.remove('hidden');
    }, e => {
      console.error(e);
      error(REP ? 'No se pudo abrir la reparación. ¿Esta cuenta es del local?<br><a href="index.html">Ir a la app</a>'
                : 'No se pudo abrir el equipo. ¿Esta cuenta tiene acceso al stock?<br><a href="index.html">Ir a la app</a>');
    });
    $('b-cam').onclick = () => $('in-cam').click();
    $('b-gal').onclick = () => $('in-gal').click();
    $('in-cam').onchange = e => { subir(e.target.files); e.target.value = ''; };
    $('in-gal').onchange = e => { subir(e.target.files); e.target.value = ''; };
  }

  iniciar().catch(e => { console.error(e); error('Algo falló al abrir la página. Probá de nuevo.'); });
})();
