// ══════════════════════════════════════════════════════════════
//  📦 EQUIPOS PARA ARREGLAR — cargar muchos de una (escaneando el IMEI)
// ══════════════════════════════════════════════════════════════
//  Alan (07/12): "me ingresaron más de 100 equipos y necesito ingresarlos al
//  sistema; no quiero ingresar uno por uno. Los equipos vienen con una
//  etiqueta con el IMEI… no sé si el código de barra tiene esa información o
//  solamente el modelo". El código de barras de la etiqueta trae SOLO el
//  IMEI; el modelo sale del IMEI (los primeros 8 números, la tabla de
//  escaner.js). Así que con escanear alcanza:
//
//   1. Lo que es igual para todos se escribe UNA vez: qué necesitan, lo que
//      se pagó por cada uno, una nota ("Lote proveedor X").
//   2. Se escanea uno atrás del otro: con la cámara (no se cierra) o con la
//      pistola en la compu (cada IMEI entra con su Enter). También se puede
//      pegar una lista de IMEIs (de un Excel, de WhatsApp).
//   3. Cada uno entra con marca y modelo. Se guardan todos juntos y después
//      se imprimen todas las etiquetas de un toque.
//
//  Lo que se cuida (son 100 equipos):
//   · El borrador queda en el aparato en cada escaneo: si se cierra la app
//     con 60 escaneados, están cuando volvés.
//   · No entra dos veces el mismo IMEI, ni uno que ya está en la lista.
//   · Las cajas de doble chip traen DOS IMEI: si se escanean los dos, el
//     segundo avisa "¿es el IMEI 2 del anterior?" y se une con un toque (no
//     se adivina solo: en una compra grande dos celus pueden tener números
//     seguidos).
'use strict';

const ARRL_KEY = 'tpArrLote';
let _arrl = null;          // { comun: { falla, costo, notas }, filas: [{ imei, imei2?, marca, modelo, quizas2? }] }
let _arrlGuardados = null; // ids recién guardados (para imprimir sus etiquetas)
let _arrlYaImpresos = new Set();   // de esos, los que ya tienen etiqueta (se imprimió al escanear)

function _arrlVacio() { return { comun: { falla: 'Revisar', costo: '', notas: '' }, filas: [] }; }
function _arrlLeer() {
  try { const d = JSON.parse(localStorage.getItem(ARRL_KEY) || 'null'); if (d && Array.isArray(d.filas)) return d; } catch (e) {}
  return null;
}
function _arrlGuardarBorrador() { try { localStorage.setItem(ARRL_KEY, JSON.stringify(_arrl)); } catch (e) {} }
function arrlBorradorPendiente() { const d = _arrlLeer(); return d ? d.filas.length : 0; }

// ── Cuentas (sin pantalla, para poder probarlas) ──────────────
// Todos los IMEI que hay en un texto (pegado o de la pistola), en orden y sin
// repetir. Acepta "IMEI1: 35 693803 564380 9" (con espacios), varios por
// renglón y el IMEI pegado a la serie (imeiDesdeCodigo busca el que cierra).
function arrlImeisDeTexto(texto) {
  const out = [];
  const sumar = raw => { const i = typeof imeiDesdeCodigo === 'function' ? imeiDesdeCodigo(raw) : null; if (i && !out.includes(i)) out.push(i); };
  String(texto || '').split(/\r?\n/).forEach(l => {
    // "IMEI1: 35…" / "IMEI 2: 35…": el 1 o el 2 de la palabra se pegaba al
    // número y armaba otro IMEI que por casualidad también cerraba
    l = l.replace(/imei\s*[12]?\s*[:#.-]?/gi, '  ');
    const todo = l.replace(/\D/g, '');
    if (todo.length >= 14 && todo.length <= 17) { sumar(todo); return; }
    l.split(/[^\d\s]+|\s{2,}|\t/).forEach(t => { const d = t.replace(/\D/g, ''); if (d.length >= 14) sumar(d); });
  });
  return out;
}

// ¿b puede ser el IMEI 2 del mismo celu que a? Mismo modelo (TAC) y número
// de serie muy cercano: los dos IMEI de un doble chip suelen ir seguidos.
function arrlPareceImei2(a, b) {
  if (!a || !b || a === b || a.length !== 15 || b.length !== 15) return false;
  if (a.slice(0, 8) !== b.slice(0, 8)) return false;
  return Math.abs(Number(a.slice(8, 14)) - Number(b.slice(8, 14))) <= 10;
}

// Los datos de cada equipo para guardar (pura)
function arrlDocs(lote, ahoraIso, verPlata) {
  const c = lote.comun || {};
  const costo = verPlata ? Math.max(0, Math.round(Number(String(c.costo || '').replace(/\D/g, '')) || 0)) : 0;
  return lote.filas.map(f => Object.assign({
    marca: String(f.marca || '').trim(), modelo: String(f.modelo || '').trim(),
    falla: String(f.falla || '').trim() || String(c.falla || '').trim() || 'Revisar',
    imei: f.imei, notas: String(c.notas || '').trim(),
    estado: 'pendiente', activo: true, fecha: ahoraIso,
  }, f.imei2 ? { imei2: f.imei2 } : {}, costo ? { costoCompra: costo } : {}));
}

// ── Pantalla ─────────────────────────────────────────────────
function arrLoteAbrir() {
  if (typeof tpFrenar === 'function' && tpFrenar('stock', 'anotar equipos para arreglar')) return;
  _arrl = _arrlLeer() || _arrlVacio();
  _arrlGuardados = null;
  _arrModal('<div id="arrl"></div>');
  _arrlPintar();
  // La tabla de modelos se baja ya (una vez por aparato): así, al escanear, el
  // modelo está en el acto y la etiqueta puede salir en el mismo Enter
  if (typeof _tacCargarTabla === 'function') _tacCargarTabla();
}

// ── 🏷️ Etiqueta ni bien se escanea ───────────────────────────
// Alan (07/12): "quiero opción de imprimir etiqueta ni bien escaneo un equipo".
//  · Con QZ Tray (imprime directo): sale sola, con la pistola o con la cámara.
//  · Sin QZ Tray: Chrome deja abrir la impresión solo en el momento de un
//    toque. El Enter de la pistola cuenta como toque → sale igual. Con la
//    cámara no hay toque: quedan para "🏷️ Imprimir las que faltan".
const ARRL_IMP_KEY = 'tpArrlImprimir';
function arrlImprimirAlEscanear() { try { return localStorage.getItem(ARRL_IMP_KEY) === '1'; } catch (e) { return false; } }
function arrlSetImprimir(si) { try { localStorage.setItem(ARRL_IMP_KEY, si ? '1' : '0'); } catch (e) {} _arrlPintar(); }
function _arrlQz() { return typeof qzActivo === 'function' && qzActivo('etiqueta'); }
// Lo que va en la etiqueta de un equipo todavía sin guardar
function _arrlParaEtiqueta(f) {
  return { marca: f.marca, modelo: f.modelo, imei: f.imei, falla: _arrlFallaDe(f), fecha: f.fecha || new Date().toISOString() };
}
// Imprime esas filas (todas en una sola tanda) y las marca como impresas
function _arrlImprimirFilas(filas) {
  const lista = filas.filter(f => f && (f.marca || f.modelo));
  if (!lista.length) return 0;
  _arrImprimir(lista.map(_arrlParaEtiqueta));
  lista.forEach(f => { f.impresa = true; });
  _arrlGuardarBorrador();
  _arrlPintar();
  return lista.length;
}
function arrlImprimirFila(i) { const f = _arrl && _arrl.filas[i]; if (!f) return; if (!f.marca && !f.modelo) { toast('Primero escribí el modelo', 'error'); return; } _arrlImprimirFilas([f]); }
function arrlImprimirFaltan() {
  const faltan = _arrl.filas.filter(f => !f.impresa);
  const sinModelo = faltan.filter(f => !f.marca && !f.modelo).length;
  const n = _arrlImprimirFilas(faltan);
  if (!n) toast(sinModelo ? 'Las que faltan no tienen modelo: escribilo primero' : 'Ya se imprimieron todas', 'info');
  else if (sinModelo) toast(`${sinModelo} sin modelo no se imprimieron`, 'info');
}
// Después de agregar: imprimir, si está prendido. conToque = vino de la
// pistola o de pegar (hay toque); la cámara no.
function _arrlImprimirNuevas(nuevas, conToque) {
  if (!nuevas.length || !arrlImprimirAlEscanear()) return;
  // De a uno y pidiendo el detalle: la etiqueta sale cuando se confirma lo
  // que necesita (así lleva el detalle). Desde la cámara queda para el final.
  if (arrlPedirDetalle() && nuevas.length === 1 && (conToque || _arrlQz())) { nuevas[0].pendImp = true; return; }
  if (_arrlQz()) {
    // Directo: se puede esperar al modelo si todavía no llegó
    nuevas.forEach(f => {
      if (f.marca || f.modelo) { _arrlImprimirFilas([f]); return; }
      let n = 0; const t = setInterval(() => { if (f.marca || f.modelo || ++n > 20) { clearInterval(t); if (f.marca || f.modelo) _arrlImprimirFilas([f]); } }, 150);
    });
    return;
  }
  if (!conToque) {
    if (!_arrlAvisoCamara) { _arrlAvisoCamara = true; toast('📷 Desde la cámara la etiqueta no sale sola (falta QZ Tray). Al terminar tocá "🏷️ Imprimir las que faltan".', 'info'); }
    return;
  }
  const conModelo = nuevas.filter(f => f.marca || f.modelo);
  if (conModelo.length) _arrlImprimirFilas(conModelo);
  if (conModelo.length < nuevas.length) toast('Hay uno sin modelo: escribilo y tocá su 🏷️', 'info');
}
let _arrlAvisoCamara = false;

// ── 🛠️ El detalle de cada equipo ─────────────────────────────
// Alan (07/12): "falta poner el detalle a reparar de cada modelo". Antes había
// un solo "¿Qué necesitan?" para toda la tanda. Ahora cada equipo tiene el
// suyo: ni bien se escanea, el cursor salta a "¿qué necesita?" de ESE equipo
// (o se tocan botones rápidos), Enter, y vuelve al casillero de escanear. Si
// la etiqueta se imprime al escanear, sale en ese Enter, ya con el detalle.
// El de arriba queda como "si no pongo nada, va…".
const ARRL_DET_KEY = 'tpArrlDetalle';
const ARRL_RAPIDOS = ['Módulo', 'Batería', 'Pin de carga', 'Tapa trasera', 'Cámara', 'Vidrio de cámara', 'Botones', 'Software', 'Revisar'];
let _arrlEdit = null;     // qué equipo se está completando (índice)
let _arrlFoco = null;     // dónde va el cursor después de pintar: 'det' | 'txt'
function arrlPedirDetalle() { try { return localStorage.getItem(ARRL_DET_KEY) !== '0'; } catch (e) { return true; } }
function arrlSetPedirDetalle(si) { try { localStorage.setItem(ARRL_DET_KEY, si ? '1' : '0'); } catch (e) {} if (!si) _arrlEdit = null; _arrlPintar(); }
function _arrlFallaDe(f) { return String((f && f.falla) || '').trim() || String((_arrl && _arrl.comun.falla) || '').trim() || 'Revisar'; }
// Botones rápidos: los de siempre + lo que ya se escribió en esta tanda
function arrlRapidos(lote) {
  const propios = [];
  // De a partes: "Módulo + Flex" suma "Flex", no la combinación entera
  const fijos = ARRL_RAPIDOS.map(x => x.toLowerCase());
  ((lote && lote.filas) || []).forEach(f => String(f.falla || '').split('+').map(t => t.trim()).forEach(t => {
    if (t && !fijos.includes(t.toLowerCase()) && !propios.some(p => p.toLowerCase() === t.toLowerCase())) propios.push(t);
  }));
  return propios.slice(-4).concat(ARRL_RAPIDOS);
}
// Tocar un botón: si no estaba, se suma ("Módulo + Batería"); si estaba, se saca
function arrlFallaToggle(actual, cual) {
  const partes = String(actual || '').split('+').map(x => x.trim()).filter(Boolean);
  const i = partes.findIndex(p => p.toLowerCase() === cual.toLowerCase());
  if (i >= 0) partes.splice(i, 1); else partes.push(cual);
  return partes.join(' + ');
}
function arrlEditarFalla(i) { _arrlEdit = i; _arrlFoco = 'det'; _arrlPintar(); }
function arrlRapido(i, cual) {
  const f = _arrl.filas[i]; if (!f) return;
  const inp = document.getElementById('arrl-fd');
  f.falla = arrlFallaToggle(inp ? inp.value : f.falla, cual);
  _arrlGuardarBorrador();
  _arrlFoco = 'det'; _arrlPintar();
}
function _arrlFallaEscrita(i, v) { const f = _arrl.filas[i]; if (f) { f.falla = String(v || '').trim(); _arrlGuardarBorrador(); } }
// "✓ Listo" o Enter: queda el detalle, sale la etiqueta (si está prendido) y
// el cursor vuelve a escanear. Es un toque: la impresión no se bloquea.
function arrlDetalleListo(i) {
  const f = _arrl.filas[i]; if (!f) return;
  const inp = document.getElementById('arrl-fd');
  if (inp) f.falla = String(inp.value || '').trim();
  _arrlGuardarBorrador();
  _arrlEdit = null;
  if (f.pendImp && (f.marca || f.modelo)) { delete f.pendImp; _arrlImprimirFilas([f]); }
  _arrlFoco = 'txt'; _arrlPintar();
}
function _arrlDetTecla(e, i) { if (e.key === 'Enter') { e.preventDefault(); arrlDetalleListo(i); } }
// Lo mismo a todos los del mismo modelo que todavía no tienen detalle
function arrlMismoModelo(i) {
  const f = _arrl.filas[i]; if (!f) return;
  const inp = document.getElementById('arrl-fd');
  if (inp) f.falla = String(inp.value || '').trim();
  if (!f.falla) { toast('Primero escribí qué necesita', 'error'); return; }
  const k = (f.marca + ' ' + f.modelo).toLowerCase();
  let n = 0;
  _arrl.filas.forEach(o => { if (o !== f && !String(o.falla || '').trim() && (o.marca + ' ' + o.modelo).toLowerCase() === k) { o.falla = f.falla; n++; } });
  _arrlGuardarBorrador();
  toast(n ? `🛠️ "${f.falla}" en ${n} ${f.modelo || 'equipo'} más` : 'No había otros iguales sin detalle', n ? 'success' : 'info');
  _arrlFoco = 'det'; _arrlPintar();
}

function _arrlYaCargado(imei) {
  return (typeof ARREGLOS !== 'undefined' ? ARREGLOS : []).find(a => a && a.activo && (a.imei === imei || a.imei2 === imei)) || null;
}

// 'ok' | 'repetido' | 'yaEsta'
function arrlAgregar(imei, silencioso) {
  if (!_arrl) return 'nada';
  if (_arrl.filas.some(f => f.imei === imei || f.imei2 === imei)) { if (!silencioso) toast('Ese ya está escaneado', 'error'); return 'repetido'; }
  const ya = _arrlYaCargado(imei);
  if (ya) { if (!silencioso) toast(`Ya está en la lista: ${arrNombre(ya)}`, 'error'); return 'yaEsta'; }
  const ant = _arrl.filas[_arrl.filas.length - 1];
  const fila = { imei, marca: '', modelo: '', fecha: new Date().toISOString() };
  if (ant && !ant.imei2 && arrlPareceImei2(ant.imei, imei)) fila.quizas2 = true;
  const alToque = typeof modeloPorImeiYa === 'function' ? modeloPorImeiYa(imei) : null;
  if (alToque) { fila.marca = alToque.marca; fila.modelo = _arrlModeloLindo(alToque.modelo); }
  _arrl.filas.push(fila);
  _arrlGuardarBorrador();
  if (!silencioso) toast(`📦 ${_arrl.filas.length} · ${imei.slice(-4)}`, 'success');
  _arrlPintar();
  // El modelo llega después (puede tener que bajar la tabla una vez)
  if (!fila.marca && typeof modeloPorImei === 'function') {
    modeloPorImei(imei).then(m => {
      if (m && !fila.marca && !fila.modelo) { fila.marca = m.marca; fila.modelo = _arrlModeloLindo(m.modelo); _arrlGuardarBorrador(); _arrlPintar(); }
    }).catch(() => {});
  }
  return 'ok';
}
// "GALAXY A06" → "Galaxy A06", "IPHONE 13" → "iPhone 13" (como el cartelito del IMEI)
function _arrlModeloLindo(m) { return typeof imeiNombreLindo === 'function' ? imeiNombreLindo({ marca: '', modelo: m }) : m; }
function _arrlUltima() { return _arrl.filas[_arrl.filas.length - 1]; }

function arrlEscanear() {
  if (typeof abrirEscaner !== 'function') { toast('El lector no está disponible acá', 'error'); return; }
  abrirEscaner(imei => {
    if (arrlAgregar(imei) !== 'ok') return;
    _arrlImprimirNuevas([_arrlUltima()], false);
    if (arrlPedirDetalle()) { _arrlEdit = _arrl.filas.length - 1; _arrlPintar(); }
  }, {
    titulo: 'Escaneá los IMEI, uno atrás del otro',
    continuo: true,   // no se cierra: el próximo equipo va enseguida
    validar: raw => (typeof imeiDesdeCodigo === 'function' ? imeiDesdeCodigo(raw) : null),
    noSirve: 'Ese no es el IMEI (puede ser la serie o el código del producto). Probá con el otro.',
  });
}

// Pistola (escribe el número y Enter) o pegar una lista: se procesa todo lo
// que hay en el casillero y se vacía, listo para el próximo.
function arrlProcesarTexto() {
  const ta = document.getElementById('arrl-txt');
  if (!ta || !ta.value.trim()) return;
  const imeis = arrlImeisDeTexto(ta.value);
  const res = { ok: 0, repetido: 0, yaEsta: 0 };
  const nuevas = [];
  imeis.forEach(i => { const r = arrlAgregar(i, imeis.length > 1); res[r] = (res[r] || 0) + 1; if (r === 'ok') nuevas.push(_arrlUltima()); });
  ta.value = '';
  _arrlImprimirNuevas(nuevas, true);   // el Enter (o el pegar) es el toque
  if (arrlPedirDetalle() && nuevas.length === 1) { _arrlEdit = _arrl.filas.length - 1; _arrlFoco = 'det'; _arrlPintar(); return; }
  if (!imeis.length) toast('No encontré ningún IMEI válido (15 números)', 'error');
  else if (imeis.length > 1) toast(`📦 ${res.ok} agregado${res.ok === 1 ? '' : 's'}${res.repetido ? ` · ${res.repetido} ya escaneado${res.repetido === 1 ? '' : 's'}` : ''}${res.yaEsta ? ` · ${res.yaEsta} ya en la lista` : ''}`, res.ok ? 'success' : 'info');
  setTimeout(() => document.getElementById('arrl-txt')?.focus(), 30);
}
function _arrlTecla(e) {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); arrlProcesarTexto(); }
}
function _arrlPegado() { setTimeout(arrlProcesarTexto, 0); }

function arrlUnir(i) {
  const f = _arrl.filas[i], ant = _arrl.filas[i - 1];
  if (!f || !ant) return;
  ant.imei2 = f.imei;
  _arrl.filas.splice(i, 1);
  _arrlGuardarBorrador(); _arrlPintar();
}
function arrlNoUnir(i) { const f = _arrl.filas[i]; if (f) { delete f.quizas2; _arrlGuardarBorrador(); _arrlPintar(); } }
function arrlQuitar(i) { _arrl.filas.splice(i, 1); if (_arrlEdit === i) _arrlEdit = null; else if (_arrlEdit > i) _arrlEdit--; _arrlGuardarBorrador(); _arrlPintar(); }
function arrlSet(i, campo, v) { const f = _arrl.filas[i]; if (f) { f[campo] = String(v || '').trim(); _arrlGuardarBorrador(); _arrlPintar(); } }
function arrlSetComun(campo, v) { _arrl.comun[campo] = v; _arrlGuardarBorrador(); }
function arrlDescartar() {
  if (_arrl.filas.length && !confirm(`¿Borrar los ${_arrl.filas.length} escaneados sin guardarlos?`)) return;
  try { localStorage.removeItem(ARRL_KEY); } catch (e) {}
  _arrl = _arrlVacio();
  arrAbrir();
}

function _arrlPintar() {
  const box = document.getElementById('arrl');
  if (!box || !_arrl) return;
  const e = s => (typeof _arrEsc === 'function' ? _arrEsc(s) : String(s == null ? '' : s));
  if (_arrlGuardados) {
    const n = _arrlGuardados.length, yaImp = _arrlGuardados.filter(id => _arrlYaImpresos.has(id)).length, faltan = n - yaImp;
    box.innerHTML = `<div class="eqa-hd"><span>📦 Listo</span><button type="button" class="eqa-x" onclick="arrCerrar()">✕</button></div>
      <div class="eqa-recien" style="flex-direction:column;align-items:flex-start;gap:10px">
        <span>✅ <b>${n} equipo${n === 1 ? '' : 's'}</b> anotado${n === 1 ? '' : 's'} para arreglar.</span>
        ${faltan ? `<button type="button" onclick="arrlImprimirGuardados()">🏷️ Imprimir ${faltan === 1 ? '1 etiqueta' : `las ${faltan} etiquetas`}${yaImp ? ' que faltan' : ''}</button>` : ''}
        ${yaImp ? `<small>${yaImp === n ? (n === 1 ? 'Ya tiene' : 'Todas ya tienen') : `${yaImp} ya ${yaImp === 1 ? 'tiene' : 'tienen'}`} su etiqueta (se imprimió al escanear).</small>` : ''}
      </div>
      <button type="button" class="eqa-nuevo" onclick="arrAbrir()">Ver la lista</button>`;
    return;
  }
  const f = _arrl.filas, c = _arrl.comun;
  const sinModelo = f.filter(x => !x.marca && !x.modelo).length;
  const sinDetalle = f.filter(x => !String(x.falla || '').trim()).length;
  const rapidos = arrlRapidos(_arrl);
  const verPlata = typeof arrVePlata !== 'function' || arrVePlata();
  // El último escaneado arriba: es el que se está mirando
  const filas = f.map((x, i) => ({ x, i })).reverse().map(({ x, i }) => `
    <div class="arrl-fila${x.quizas2 ? ' arrl-fila--ojo' : ''}">
      <span class="arrl-n">${i + 1}</span>
      <div class="arrl-cuerpo">
        ${x.marca || x.modelo
          ? `<b>${e([x.marca, x.modelo].filter(Boolean).join(' '))}</b>`
          : `<span class="arrl-falta">⚠️ No sé qué modelo es:</span>
             <input class="arrl-inp" placeholder="Marca" value="${e(x.marca)}" onchange="arrlSet(${i},'marca',this.value)">
             <input class="arrl-inp" placeholder="Modelo" value="${e(x.modelo)}" onchange="arrlSet(${i},'modelo',this.value)">`}
        ${i === _arrlEdit ? (() => {
          const iguales = (x.marca || x.modelo) ? f.filter(o => o !== x && !String(o.falla || '').trim() && (o.marca + ' ' + o.modelo).toLowerCase() === (x.marca + ' ' + x.modelo).toLowerCase()).length : 0;
          return `<div class="arrl-det">
            <input id="arrl-fd" class="arrl-inp" value="${e(x.falla)}" placeholder="¿Qué necesita? (Enter para seguir)" enterkeyhint="done"
                   onkeydown="_arrlDetTecla(event, ${i})" onchange="_arrlFallaEscrita(${i}, this.value)">
            <div class="arrl-rap">${rapidos.map(r => `<button type="button" class="${String(x.falla || '').split('+').map(t => t.trim().toLowerCase()).includes(r.toLowerCase()) ? 'on' : ''}" onclick="arrlRapido(${i}, '${e(r).replace(/'/g, '&#39;')}')">${e(r)}</button>`).join('')}</div>
            <div class="arrl-rap">
              <button type="button" class="ok" onclick="arrlDetalleListo(${i})">✓ Listo${x.pendImp ? ' e imprimir' : ''}</button>
              ${iguales ? `<button type="button" onclick="arrlMismoModelo(${i})">Lo mismo a los ${iguales} ${e(x.modelo || x.marca)} sin detalle</button>` : ''}
            </div></div>`; })()
          : `<button type="button" class="arrl-fv${String(x.falla || '').trim() ? '' : ' arrl-fv--vacio'}" onclick="arrlEditarFalla(${i})">🛠️ ${String(x.falla || '').trim() ? e(x.falla) : `${e(_arrlFallaDe(x))} <i>(por defecto · tocá para cambiar)</i>`}</button>`}
        <small>IMEI ${e(x.imei)}${x.imei2 ? ` · IMEI 2 ${e(x.imei2)}` : ''}</small>
        ${x.quizas2 ? `<div class="arrl-ojo">¿Es el IMEI 2 del de abajo (n° ${i})? <button type="button" onclick="arrlUnir(${i})">🔗 Sí, unir</button> <button type="button" onclick="arrlNoUnir(${i})">No, es otro celu</button></div>` : ''}
      </div>
      <button type="button" class="arrl-x${x.impresa ? ' arrl-x--ok' : ''}" onclick="arrlImprimirFila(${i})" title="${x.impresa ? 'Etiqueta impresa · volver a imprimir' : 'Imprimir su etiqueta'}">🏷️${x.impresa ? '✓' : ''}</button>
      <button type="button" class="arrl-x" onclick="arrlQuitar(${i})" title="Sacar">✕</button>
    </div>`).join('');
  // Si el foco está en el casillero de la pistola, después de pintar vuelve ahí
  const enTxt = _arrlFoco === 'txt' || (!_arrlFoco && document.activeElement && document.activeElement.id === 'arrl-txt');
  const enDet = _arrlFoco === 'det';
  _arrlFoco = null;
  box.innerHTML = `<div class="eqa-hd"><span>📦 Cargar varios</span><button type="button" class="eqa-x" onclick="arrCerrar()">✕</button></div>
    <p class="eqa-sub">Escaneá el código de barras del <b>IMEI</b> de cada uno: marca y modelo salen solos. Después de cada uno, poné qué necesita (o tocá un botón) y Enter.</p>
    <label>Si a uno no le pongo el detalle, va:</label>
    <input id="arrl-falla" value="${e(c.falla)}" placeholder="Revisar" onchange="arrlSetComun('falla', this.value)">
    <div class="eqa-2">
      ${verPlata ? `<div><label>Pagué por cada uno $</label><input id="arrl-costo" inputmode="numeric" value="${e(c.costo)}" placeholder="opcional" onchange="arrlSetComun('costo', this.value)"></div>` : ''}
      <div${verPlata ? '' : ' style="grid-column:1/-1"'}><label>Nota para todos</label><input id="arrl-notas" value="${e(c.notas)}" placeholder="Ej: lote proveedor Juan" onchange="arrlSetComun('notas', this.value)"></div>
    </div>
    <button type="button" class="eqa-nuevo" style="margin-top:12px" onclick="arrlEscanear()">📷 Escanear con la cámara</button>
    <label class="arrl-imp"><input type="checkbox" ${arrlPedirDetalle() ? 'checked' : ''} onchange="arrlSetPedirDetalle(this.checked)"> <span>🛠️ Pedir el detalle de cada uno al escanear</span></label>
    <label class="arrl-imp" style="margin-top:6px!important"><input type="checkbox" ${arrlImprimirAlEscanear() ? 'checked' : ''} onchange="arrlSetImprimir(this.checked)"> <span>🏷️ Imprimir la etiqueta ni bien escaneo${_arrlQz() ? '<small>(sale directo por QZ Tray)</small>' : '<small>(con la pistola; desde la cámara, al final)</small>'}</span></label>
    <textarea id="arrl-txt" class="arrl-txt" rows="2" placeholder="🔫 Con la pistola: hacé clic acá y escaneá uno atrás del otro. O pegá una lista de IMEIs." onkeydown="_arrlTecla(event)" onpaste="_arrlPegado()"></textarea>
    <div class="arrl-cuenta"><span><b>${f.length}</b> escaneado${f.length === 1 ? '' : 's'}${sinModelo ? ` · <span class="arrl-falta">${sinModelo} sin modelo: escribilo o sacalo</span>` : ''}${sinDetalle && f.length ? ` · <span style="opacity:.7">${sinDetalle} sin detalle (van como «${e(c.falla || 'Revisar')}»)</span>` : ''}</span>
      ${f.length ? `<button type="button" class="arrl-faltan" onclick="arrlImprimirFaltan()">🏷️ Imprimir las que faltan (${f.filter(x => !x.impresa).length})</button>` : ''}</div>
    <div class="arrl-lista">${filas || '<div class="eqa-vacio">Todavía no escaneaste ninguno.</div>'}</div>
    <button type="button" class="eqa-guardar" id="arrl-guardar" onclick="arrlGuardarTodo()"${f.length && !sinModelo ? '' : ' disabled'}>💾 Guardar ${f.length || ''} equipo${f.length === 1 ? '' : 's'}</button>
    <div style="display:flex;justify-content:space-between;margin-top:8px">
      <button type="button" class="eqa-volver" onclick="arrAbrir()">← Volver (queda guardado el borrador)</button>
      ${f.length ? '<button type="button" class="eqa-volver" style="color:#dc2626" onclick="arrlDescartar()">🗑️ Descartar todo</button>' : ''}
    </div>`;
  if (enDet) { const d = document.getElementById('arrl-fd'); if (d) { d.focus(); try { d.setSelectionRange(d.value.length, d.value.length); } catch (er) {} } }
  else if (enTxt) document.getElementById('arrl-txt')?.focus();
}

async function arrlGuardarTodo() {
  if (typeof tpFrenar === 'function' && tpFrenar('stock', 'anotar equipos para arreglar')) return;
  if (!_arrl || !_arrl.filas.length) return;
  if (_arrl.filas.some(x => !x.marca && !x.modelo)) { toast('Hay equipos sin modelo: escribilo o sacalo de la lista', 'error'); return; }
  const btn = document.getElementById('arrl-guardar');
  if (btn) { btn.disabled = true; btn.textContent = '⏳ Guardando…'; }
  const docs = arrlDocs(_arrl, new Date().toISOString(), typeof arrVePlata !== 'function' || arrVePlata());
  const base = 'arr_' + Date.now().toString(36);
  const conId = docs.map((d, i) => ({ id: `${base}${i.toString(36).padStart(2, '0')}${Math.random().toString(36).slice(2, 5)}`, d }));
  try {
    // Firestore acepta hasta 500 escrituras por tanda
    for (let i = 0; i < conId.length; i += 450) {
      const batch = db.batch();
      conId.slice(i, i + 450).forEach(({ id, d }) => batch.set(db.collection(ARR_COL).doc(id), d));
      await batch.commit();
    }
    conId.forEach(({ id, d }) => { if (!ARREGLOS.some(x => x.id === id)) ARREGLOS.push({ id, ...d }); });
    const impresas = new Set(_arrl.filas.filter(x => x.impresa).map(x => x.imei));
    try { localStorage.removeItem(ARRL_KEY); } catch (e) {}
    _arrl = _arrlVacio();
    _arrlGuardados = conId.map(x => x.id);
    _arrlYaImpresos = new Set(conId.filter(x => impresas.has(x.d.imei)).map(x => x.id));
    if (typeof arrPintarContador === 'function') arrPintarContador();
    toast(`🔧 ${conId.length} equipos anotados`, 'success');
    _arrlPintar();
  } catch (e) {
    console.error('[arreglos] lote:', e);
    toast('No se pudo guardar — revisá la conexión. Lo escaneado sigue acá.', 'error');
    if (btn) { btn.disabled = false; btn.textContent = `💾 Guardar ${_arrl.filas.length} equipos`; }
  }
}

// Las etiquetas de los recién guardados. Sin await antes: la impresión tiene
// que salir en el mismo toque (si no, Chrome la bloquea).
function arrlImprimirGuardados() {
  const ids = new Set((_arrlGuardados || []).filter(id => !_arrlYaImpresos.has(id)));
  _arrImprimir(ARREGLOS.filter(a => ids.has(a.id)));
}

// Estilos propios (se suman a los de equipos-arreglar.js)
(function () {
  if (typeof document === 'undefined' || !document.head || document.getElementById('arrl-css')) return;
  const s = document.createElement('style');
  s.id = 'arrl-css';
  s.textContent = `
  #arrl label{display:block;font-size:13px;font-weight:700;margin:10px 0 4px}
  #arrl input,#arrl textarea{width:100%;box-sizing:border-box;padding:10px;border-radius:10px;border:1.5px solid rgba(128,128,128,.3);background:transparent;color:inherit;font-size:15px;font-family:inherit}
  #arrl .arrl-txt{margin-top:10px;font-size:14px;resize:vertical}
  .arrl-cuenta{margin:12px 0 6px;font-size:14px;display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center;justify-content:space-between}
  .arrl-falta{color:#b45309;font-weight:700;font-size:13px}
  .arrl-lista{max-height:40vh;overflow:auto;border-top:1px solid rgba(128,128,128,.2)}
  .arrl-fila{display:flex;gap:10px;align-items:flex-start;padding:8px 2px;border-bottom:1px solid rgba(128,128,128,.15)}
  .arrl-fila--ojo{background:rgba(245,158,11,.10)}
  .arrl-n{flex:none;min-width:26px;font-weight:800;opacity:.55;font-size:13px;padding-top:2px}
  .arrl-cuerpo{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}
  .arrl-cuerpo small{opacity:.7;font-size:12px}
  #arrl .arrl-inp{padding:6px 8px;font-size:14px}
  .arrl-ojo{font-size:12.5px;color:#92400e}
  .arrl-ojo button{font:inherit;font-size:12px;padding:3px 8px;border-radius:8px;border:1px solid rgba(146,64,14,.4);background:transparent;color:inherit;cursor:pointer;margin-top:3px}
  .arrl-imp{display:flex!important;align-items:center;gap:8px;font-weight:600!important;margin:12px 0 0!important;cursor:pointer}
  #arrl .arrl-imp input{width:auto}
  .arrl-imp small{font-weight:400;opacity:.7;margin-left:4px}
  .arrl-imp span{flex:1}
  .arrl-faltan{font:inherit;font-size:12.5px;padding:4px 10px;border-radius:999px;border:1px solid rgba(128,128,128,.35);background:transparent;color:inherit;cursor:pointer}
  .arrl-x--ok{opacity:.9!important;color:#059669}
  .arrl-det{display:flex;flex-direction:column;gap:6px;margin:4px 0}
  .arrl-rap{display:flex;flex-wrap:wrap;gap:5px}
  .arrl-rap button{font:inherit;font-size:12.5px;padding:5px 10px;border-radius:999px;border:1px solid rgba(128,128,128,.35);background:transparent;color:inherit;cursor:pointer}
  .arrl-rap button.on{background:#2563eb;border-color:#2563eb;color:#fff}
  .arrl-rap button.ok{background:#16a34a;border-color:#16a34a;color:#fff;font-weight:700}
  .arrl-fv{font:inherit;font-size:13.5px;text-align:left;padding:2px 0;border:0;background:transparent;color:inherit;cursor:pointer}
  .arrl-fv i{font-style:normal;opacity:.6;font-size:12px}
  .arrl-fv--vacio{opacity:.85}
  .arrl-x{flex:none;border:0;background:transparent;color:inherit;opacity:.5;font-size:16px;cursor:pointer;padding:2px 6px}
  `;
  document.head.appendChild(s);
})();
