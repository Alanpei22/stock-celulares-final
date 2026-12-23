// ══════════════════════════════════════════════════════════════
//  📊 QUÉ SE VENDE — por rubro, con el detalle de cada cosa
// ══════════════════════════════════════════════════════════════
// Alan (20/12): "necesito que se vea bien el tema de ventas, las categorías y
// demás, no sé cuánto se vende de cada cosa".
//
// Lo que había ("Historial / Stats") eran 30 días fijos, agrupados por la
// categoría que el cajero elige a mano, y solo la plata: no decía QUÉ se
// vendió ni cuántas unidades, y un cobro de reparación + funda + vidrio
// quedaba entero en una sola categoría.
//
// Acá cada cobro se parte en lo que realmente tuvo adentro:
//   📱 Equipos · 🔧 Reparaciones · 🎧 Accesorios · 🛡️ Hidrogel y vidrios
//   🔩 Repuestos (vendidos sueltos) · 💵 Otros
// y de cada rubro se ve el detalle: los equipos por modelo, las
// reparaciones por tipo de arreglo, los accesorios por categoría y por
// producto, con unidades, plata, ganancia (donde hay costo) y la diferencia
// con el período anterior.
//
// La plata es la que entró a la caja (la suma da lo mismo que la caja).
// Las señas suman plata a su rubro pero no cuentan como unidad: la unidad
// se cuenta cuando se cobra el resto.
//
// CUPO: dos lecturas de caja_movimientos por período (el elegido y el
// anterior, para comparar), y quedan guardadas 10 minutos.
'use strict';

const VRB_RUBROS = [
  ['equipos', '📱', 'Equipos'],
  ['repar', '🔧', 'Reparaciones'],
  ['acces', '🎧', 'Accesorios'],
  ['protec', '🛡️', 'Hidrogel y vidrios'],
  ['repuestos', '🔩', 'Repuestos sueltos'],
  ['otros', '💵', 'Otros'],
];
const VRB_RETIRO = 'Retiro dueño';
const _VRB_PROTEC = /hidrogel|vidrio|templad|protector|l[aá]mina|film|9d|privacidad/i;

// ── 🔎 Detectar el rubro por lo que dice el texto ──────────
// Alan (20/12): "¿no podés detectar los rubros?". Lo cargado a mano (sin
// elegir el producto, la reparación o el equipo) caía en "Otros" o en
// "Cargado a mano", según la categoría que tocó el cajero. Ahora se lee el
// texto: "funda", "cargador", "cambio de módulo", "iPhone 13"…
// El orden importa: "colocación de hidrogel" es hidrogel (no un arreglo),
// "cambio de vidrio trasero" es un arreglo (no un vidrio), y "funda iPhone
// 13" es una funda (no un equipo).
const VRB_ACCESORIOS = [
  ['Fundas', /funda|case\b|estuche|flip ?cover|book ?cover|cover\b/i],   // "flip" solo no: el Z Flip es un celular
  ['Cargadores', /cargador|fuente|cabezal|carga r[aá]pida|adaptador/i],
  ['Cables', /cable/i],
  ['Auriculares y audio', /auricular|airpods|buds|parlante|manos libres|headset/i],
  ['Baterías externas', /power ?bank|bater[ií]a externa|bater[ií]a port[aá]til/i],
  ['Memorias', /memoria|micro ?sd|pendrive|tarjeta sd/i],
  ['Relojes', /reloj|smart ?watch|smart ?band/i],
  ['Soportes y varios', /soporte|pop ?socket|anillo|holder|tr[ií]pode|selfie|lapiz|l[aá]piz|stylus|correa|llavero/i],
];
const _VRB_PROTEC_FUERTE = /hidrogel|templad|l[aá]mina|film\b|protector de pantalla|9d\b/i;
const _VRB_ARREGLO = /repar|arreglo|service|m[oó]dulo|pin de carga|conector de carga|\bflex\b|software|desbloq|\bfrp\b|cuenta google|icloud|mojad|limpieza|\bplaca\b|micro ?sold|tapa trasera|diagn[oó]stic|revisi[oó]n|cambio de (bater|pantalla|vidrio|c[aá]mara|pin|conector|tapa|display|parlante|micr[oó]fono|bot[oó]n)/i;
// (con la lista real del 21/12: "Z flip 5 seba" era un celular vendido como
// artículo suelto y caía en Accesorios)
const _VRB_EQUIPO = /\bcelular\b|\bequipo\b|iphone ?\d|iphone (x|xr|xs|se)\b|samsung (galaxy )?[asmz] ?\d|galaxy [asmz] ?\d|\bz ?(flip|fold) ?\d|moto(rola)? ?[eg] ?\d|moto edge|moto razr|redmi|xiaomi|\bpoco\b|tecno spark|infinix|realme|pixel ?\d/i;
// Un artículo suelto o sin categoría que es un celular (por el nombre y
// porque vale como un celular: una "funda iPhone 13" no pasa este piso)
const VRB_PISO_EQUIPO = 100000;
function _vrbEsCelular(nombre, precio) {
  const t = String(nombre || '');
  if (!_VRB_EQUIPO.test(t) || Number(precio) < VRB_PISO_EQUIPO) return false;
  return !VRB_ACCESORIOS.some(([, re]) => re.test(t)) && !_VRB_PROTEC.test(t) && !/m[oó]dulo|pantalla|bater|pin|flex|tapa|repuesto/i.test(t);
}
// texto → { rubro, grupo } o null si no se sabe
function vrbDetectar(texto) {
  const t = String(texto || '');
  if (!t.trim()) return null;
  if (_VRB_PROTEC_FUERTE.test(t)) return { rubro: 'protec', grupo: /hidrogel/i.test(t) ? 'Hidrogel' : 'Vidrios y protectores' };
  if (_VRB_ARREGLO.test(t)) return { rubro: 'repar', grupo: vrbTrabajo(t) };
  if (/vidrio/i.test(t)) return { rubro: 'protec', grupo: 'Vidrios y protectores' };
  const acc = VRB_ACCESORIOS.find(([, re]) => re.test(t));
  if (acc) return { rubro: 'acces', grupo: acc[0] };
  if (/repuesto/i.test(t)) return { rubro: 'repuestos', grupo: 'Repuestos' };
  if (_VRB_EQUIPO.test(t)) return { rubro: 'equipos', grupo: _vrbMarcaGrupo(t) };
  return null;
}
// La categoría de un accesorio que no la tiene cargada: por el nombre
function _vrbCategoriaPorNombre(nombre) {
  const acc = VRB_ACCESORIOS.find(([, re]) => re.test(String(nombre || '')));
  return acc ? acc[0] : '';
}

// Tipo de arreglo, del texto de la reparación
const VRB_TRABAJOS = [
  ['Módulo / pantalla', /m[oó]dulo|pantalla|display|lcd|oled|incell|t[aá]ctil|touch/i],
  ['Batería', /bater/i],
  ['Pin / placa de carga', /pin|carga|conector|flex de carga|placa de carga/i],
  ['Tapa / vidrio trasero', /tapa|trasera|vidrio trasero|carcasa/i],
  ['Cámara', /c[aá]mara|lente/i],
  ['Software / cuenta', /software|cuenta|frp|desbloq|flasheo|actualiz|google|icloud|formateo|programa/i],
  ['Mojado / limpieza', /moj|agua|limpieza|sulfat/i],
  ['Placa / microsoldadura', /placa|micro|soldad|corto|ic |integrado/i],
  ['Audio / micrófono', /parlante|auricular|micr[oó]fono|audio|altavoz|sonido/i],
  ['Botones', /bot[oó]n|botones|power|volumen/i],
];
function vrbTrabajo(texto) {
  const t = String(texto || '');
  if (!t.trim()) return 'Sin detalle';
  const hit = VRB_TRABAJOS.find(([, re]) => re.test(t));
  return hit ? hit[0] : 'Otros trabajos';
}
function _vrbTextoReparacion(r) {
  if (!r) return '';
  const arr = Array.isArray(r.arreglos) ? r.arreglos.map(a => (a && (a.texto || a.nombre || a.trabajo)) || '').filter(Boolean) : [];
  return [arr.join(' · '), r.arreglo, r.falla, r.trabajo].filter(Boolean).join(' · ');
}
// "Venta: Apple iPhone 13 128GB · IMEI 35… + Funda" → "Apple iPhone 13 128GB"
function _vrbNombreEquipo(m) {
  return vrbSinRepetir(String(m.itemNombre || m.descripcion || '').replace(/^(venta|plan canje)\s*:\s*/i, '')
    .split(' · ')[0].split(' (saldo')[0].split(' + ')[0]) || 'Equipo';
}
// "iPhone iPhone 16 Pro Max" (marca + modelo que ya la dice) → "iPhone 16 Pro Max";
// "Apple iPhone 13" queda igual
function vrbSinRepetir(t) {
  const w = String(t || '').replace(/\s+/g, ' ').trim().split(' ');
  return w.filter((x, i) => i === 0 || x.toLowerCase() !== w[i - 1].toLowerCase()).join(' ');
}
function _vrbMarcaGrupo(nombre) {
  const t = String(nombre || '').toLowerCase();
  if (/iphone|apple/.test(t)) return 'iPhone';
  if (/samsung|galaxy|\bz ?(flip|fold)/.test(t)) return 'Samsung';
  if (/motorola|moto /.test(t + ' ')) return 'Motorola';
  if (/xiaomi|redmi|poco/.test(t)) return 'Xiaomi';
  return 'Otras marcas';
}

// ── Un cobro → sus partes ──────────────────────────────────
// ctx: { productos: Map id→producto (para la categoría), repairs: Map id→reparación }
// Cada parte: { rubro, grupo, nombre, cant, plata, gan (null = sin costo) }
function vrbPartes(m, ctx) {
  if (!m || m.tipo !== 'ingreso') return [];
  ctx = ctx || {};
  const monto = Number(m.monto) || 0;
  const out = [];
  const items = (Array.isArray(m.items) ? m.items : []).filter(i => i && i.source !== 'repair');
  // Lo que suman los productos a precio de venta (los de regalo, $0)
  const plataItem = i => i.regalo ? 0 : (Number(i.precioUnit) || 0) * Math.max(1, Number(i.qty) || 1);
  const sumaItems = items.reduce((s, i) => s + plataItem(i), 0);
  // Una seña cargada a mano (sin la reparación ni el equipo): lo que diga el texto
  const senaDeArreglo = m.categoria === 'Seña' && !m.repairId && !m.stockId && (vrbDetectar(m.descripcion) || {}).rubro === 'repar';
  const esRepar = !!(m.repairId || m.categoria === 'Reparación' || senaDeArreglo);
  const esEquipo = !esRepar && !!(m.stockId || m.categoria === 'Venta equipo' || m.senaTipo === 'venta' || m.categoria === 'Plan ahorro'
    || (m.categoria === 'Seña' && !m.repairId));
  // La parte "principal" (reparación o equipo) es lo que queda después de los productos
  let principal = 0;
  if (esRepar) principal = m.montoReparacion != null ? Number(m.montoReparacion) || 0 : Math.max(0, monto - sumaItems);
  else if (esEquipo && !items.some(i => i.source === 'equipo')) principal = Math.max(0, monto - sumaItems);
  // Lo que les toca a los productos (con promo o redondeo, se reparte lo que entró)
  const plataProductos = Math.max(0, monto - principal);
  const escala = sumaItems > 0 ? plataProductos / sumaItems : 0;

  if (esRepar && principal > 0) {
    const rep = ctx.repairs && m.repairId ? ctx.repairs.get(m.repairId) : null;
    // Sin la ficha (o sin el trabajo cargado), lo que diga el texto del cobro
    let trabajo = vrbTrabajo(_vrbTextoReparacion(rep) || '');
    if (trabajo === 'Sin detalle' || trabajo === 'Otros trabajos') {
      const porTexto = vrbTrabajo(String(m.descripcion || '').replace(/^(reparaci[oó]n|seña)\s*/i, ''));
      if (porTexto !== 'Sin detalle' && porTexto !== 'Otros trabajos') trabajo = porTexto;
    }
    out.push({ rubro: 'repar', grupo: trabajo, nombre: trabajo, cant: m.esSena ? 0 : 1, plata: principal,
      gan: (!items.length && typeof m.gananciaARS === 'number' && !m.sinCosto && !m.esSena) ? m.gananciaARS : null, sena: !!(m.esSena || senaDeArreglo) });
    if (m.esSena || senaDeArreglo) out[out.length - 1].cant = 0;
  }
  if (esEquipo && principal > 0) {
    const sena = !!(m.esSena || m.categoria === 'Seña' || m.categoria === 'Plan ahorro' || m.senaTipo === 'venta');
    const nombre = sena ? 'Señas y planes de ahorro' : _vrbNombreEquipo(m);
    out.push({ rubro: 'equipos', grupo: sena ? 'Señas y planes' : _vrbMarcaGrupo(nombre), nombre, cant: sena ? 0 : 1, plata: principal,
      gan: (!items.length && typeof m.gananciaARS === 'number' && !m.sinCosto && !sena) ? m.gananciaARS : null, sena,
      id: m.stockId || (m.itemSource === 'equipo' && m.itemId) || null, movId: m.id || null });
  }
  items.forEach(i => {
    const qty = Math.max(1, Number(i.qty) || 1);
    const plata = Math.round(plataItem(i) * escala);
    const costo = Number(i.costoARSUnit) || 0;
    const gan = (i.source === 'producto' || i.source === 'equipo') && costo > 0 && !i.sinCosto ? plata - costo * qty : null;
    if (i.source === 'equipo') {
      out.push({ rubro: 'equipos', grupo: _vrbMarcaGrupo(i.nombre), nombre: vrbSinRepetir(i.nombre || 'Equipo'), cant: 1, plata, gan, id: i.id || null });
      return;
    }
    if (i.source === 'repuesto') {
      out.push({ rubro: 'repuestos', grupo: 'Repuestos', nombre: String(i.nombre || 'Repuesto'), cant: qty, plata, gan: null });
      return;
    }
    const p = ctx.productos && i.id ? ctx.productos.get(i.id) : null;
    const nombre = String(i.nombre || (p && p.nombre) || 'Artículo').trim();
    const catInv = String((p && p.categoria) || '');
    if (/celular|tel[eé]fono|equipos?\b/i.test(catInv) || (!catInv && _vrbEsCelular(nombre, plataItem(i) / qty))) {
      out.push({ rubro: 'equipos', grupo: _vrbMarcaGrupo(nombre), nombre: vrbSinRepetir(nombre), cant: qty, plata, gan, auto: !catInv });
      return;
    }
    // Sin categoría en el inventario (o un artículo suelto): por el nombre
    const cat = String((p && p.categoria) || '').trim() || _vrbCategoriaPorNombre(nombre);
    const protec = _VRB_PROTEC.test(cat) || _VRB_PROTEC.test(nombre);
    out.push({ rubro: protec ? 'protec' : 'acces', grupo: cat || (protec ? 'Protectores' : 'Otros accesorios'), nombre, cant: qty, plata, gan, auto: !(p && p.categoria) && !!cat });
  });
  // Sin productos ni reparación ni equipo: lo que dice la categoría elegida
  if (!out.length && monto > 0) {
    const desc = String(m.descripcion || m.categoria || 'Otro').trim();
    const gan = typeof m.gananciaARS === 'number' && !m.sinCosto ? m.gananciaARS : null;
    const det = vrbDetectar(desc);
    if (det) {
      const esArreglo = det.rubro === 'repar';
      out.push({ rubro: det.rubro, grupo: det.grupo, nombre: esArreglo ? det.grupo : desc, cant: 1, plata: monto, gan: esArreglo ? null : gan, auto: true });
    } else if (m.categoria === 'Hidrogel / Accesorio') {
      out.push({ rubro: 'protec', grupo: 'Hidrogel', nombre: desc, cant: 1, plata: monto, gan, auto: true });
    } else if (m.categoria === 'Venta producto') {
      out.push({ rubro: 'acces', grupo: 'Otros accesorios', nombre: desc, cant: 1, plata: monto, gan, auto: true });
    } else {
      out.push({ rubro: 'otros', grupo: m.categoria || 'Otro ingreso', nombre: desc, cant: 1, plata: monto, gan: null });
    }
  }
  return out;
}

// ── Todo el período ────────────────────────────────────────
// vendidos (opcional): los equipos del stock que quedaron vendidos en el
// período (registro de 📒 Equipos vendidos). Ver abajo por qué.
function vrbResumen(movs, ctx, vendidos) {
  const r = { total: 0, ventas: 0, gan: 0, plataConCosto: 0, porTexto: 0, rubros: {} };
  VRB_RUBROS.forEach(([id]) => { r.rubros[id] = { plata: 0, cant: 0, gan: 0, plataConCosto: 0, grupos: {}, cosas: {} }; });
  const eqContados = new Set();   // cada equipo del stock, una sola vez
  const movsAMano = new Set();    // cobros de un equipo sin el equipo atado (por si el 🔎 cruce lo ató después)
  (movs || []).forEach(m => {
    if (!m || m.tipo !== 'ingreso' || m.anulado) return;
    const partes = vrbPartes(m, ctx);
    if (!partes.length) return;
    r.ventas++;
    if (partes.some(p => p.auto)) r.porTexto++;
    partes.forEach(p => {
      // Dos cobros atados al mismo equipo (lo pagó en dos veces): la plata
      // suma las dos, pero es UN equipo. Antes contaba dos.
      if (p.rubro === 'equipos' && p.id && p.cant > 0) {
        if (eqContados.has(p.id)) p.cant = 0; else eqContados.add(p.id);
      }
      if (p.rubro === 'equipos' && !p.id && p.cant > 0 && p.movId) movsAMano.add(p.movId);
      const x = r.rubros[p.rubro];
      x.plata += p.plata; x.cant += p.cant; r.total += p.plata;
      if (p.gan !== null && p.gan !== undefined) { x.gan += p.gan; x.plataConCosto += p.plata; r.gan += p.gan; r.plataConCosto += p.plata; }
      const g = x.grupos[p.grupo] = x.grupos[p.grupo] || { nombre: p.grupo, plata: 0, cant: 0 };
      g.plata += p.plata; g.cant += p.cant;
      const k = String(p.nombre).toLowerCase();
      const c = x.cosas[k] = x.cosas[k] || { nombre: p.nombre, plata: 0, cant: 0 };
      c.plata += p.plata; c.cant += p.cant;
    });
  });
  // 📱 Las UNIDADES de equipos, cruzadas con el registro de vendidos.
  // Alan (23/12): "tengo un problema con la cantidad de equipos vendidos,
  // creo que no se está contabilizando bien". Contando solo los cobros de la
  // caja se perdían los que no dejan un cobro en esas fechas: el que se
  // reservó con seña el mes anterior y se retiró sin pagar más, el plan
  // canje donde el usado cubre todo, la venta desde Stock sin "Registrar en
  // caja". Ahora: los vendidos del registro en el período + lo cobrado en la
  // caja que no es de un equipo del stock (cargado a mano). La PLATA sigue
  // siendo la de la caja.
  if (Array.isArray(vendidos)) {
    const x = r.rubros.equipos;
    const vendIds = new Set(vendidos.map(v => v && v.id).filter(Boolean));
    x.cantCaja = x.cant;
    // De los cobrados en la caja, los que son de un equipo del registro;
    // el resto se cobró sin equipo del stock (cargado a mano)
    x.aMano = x.cantCaja - [...eqContados].filter(id => vendIds.has(id)).length;
    x.registro = vendIds.size;
    x.sinCaja = [];
    vendidos.forEach(v => {
      if (!v || !v.id || eqContados.has(v.id)) return;
      eqContados.add(v.id);
      // Marcado "💰 Vendido" desde el 🔎 cruce: su cobro ya está contado
      // (fue a mano); es el mismo equipo, no otro
      if (v.ventaCruceMov && movsAMano.has(v.ventaCruceMov)) { movsAMano.delete(v.ventaCruceMov); x.aMano -= 1; return; }
      const nombre = vrbSinRepetir([v.marca, v.modelo, v.almacenamiento].filter(Boolean).join(' ')) || 'Equipo';
      x.sinCaja.push({ id: v.id, nombre, precio: Number((v.ventaComprobante && v.ventaComprobante.precio) || v.precio) || 0, fecha: v.fecha_venta || '' });
      x.cant += 1;
      const g = x.grupos[_vrbMarcaGrupo(nombre)] = x.grupos[_vrbMarcaGrupo(nombre)] || { nombre: _vrbMarcaGrupo(nombre), plata: 0, cant: 0 };
      g.cant += 1;
      const k = nombre.toLowerCase();
      const c = x.cosas[k] = x.cosas[k] || { nombre, plata: 0, cant: 0 };
      c.cant += 1;
    });
  }
  return r;
}

// Los vendidos del registro cuyo día de venta (hora de Argentina) cae en el período
function vrbVendidosDe(stock, desde, hasta) {
  return (stock || []).filter(p => {
    if (!p || !p.vendido || !p.fecha_venta) return false;
    const t = Date.parse(p.fecha_venta);
    if (!t) return false;
    const dia = new Date(t - 3 * 3600e3).toISOString().slice(0, 10);
    return dia >= desde && dia <= hasta;
  });
}

// Diferencia en %: null si antes no había nada
function vrbDif(ahora, antes) {
  if (!(antes > 0)) return null;
  return Math.round((ahora - antes) * 100 / antes);
}

// ── Períodos (días de Argentina, "AAAA-MM-DD") ─────────────
function _vrbHoy() {
  return new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
}
function _vrbSumar(fecha, dias) {
  const d = new Date(fecha + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}
function _vrbDias(desde, hasta) {
  return Math.round((Date.parse(hasta + 'T12:00:00Z') - Date.parse(desde + 'T12:00:00Z')) / 864e5) + 1;
}
// { desde, hasta, antDesde, antHasta, nombre, antNombre }
function vrbPeriodo(tipo, hoy, desdeMano, hastaMano) {
  hoy = hoy || _vrbHoy();
  let desde = hoy, hasta = hoy, antDesde, antHasta, nombre, antNombre;
  if (tipo === 'mes' || tipo === 'mesant') {
    const base = tipo === 'mes' ? hoy : _vrbSumar(hoy.slice(0, 8) + '01', -1);
    desde = base.slice(0, 8) + '01';
    hasta = tipo === 'mes' ? hoy : base;
    // El mes anterior, los mismos días (del 1 al 20 contra del 1 al 20)
    const antBase = _vrbSumar(desde, -1);
    antDesde = antBase.slice(0, 8) + '01';
    const dia = Number(hasta.slice(8, 10));
    antHasta = antDesde.slice(0, 8) + String(Math.min(dia, Number(antBase.slice(8, 10)))).padStart(2, '0');
    nombre = tipo === 'mes' ? 'Este mes' : 'El mes pasado';
    antNombre = tipo === 'mes' ? 'los mismos días del mes pasado' : 'el mes anterior';
  } else {
    if (tipo === 'hoy') { nombre = 'Hoy'; antNombre = 'el mismo día de la semana pasada'; }
    else if (tipo === '7d') { desde = _vrbSumar(hoy, -6); nombre = 'Últimos 7 días'; antNombre = 'los 7 días anteriores'; }
    else if (tipo === '3m') { desde = _vrbSumar(hoy, -89); nombre = 'Últimos 3 meses'; antNombre = 'los 3 meses anteriores'; }
    else if (tipo === 'mano') {
      desde = desdeMano || hoy; hasta = hastaMano || hoy;
      if (hasta < desde) [desde, hasta] = [hasta, desde];
      nombre = `Del ${desde.slice(8, 10)}/${desde.slice(5, 7)} al ${hasta.slice(8, 10)}/${hasta.slice(5, 7)}`;
      antNombre = 'los días anteriores';
    }
    const n = _vrbDias(desde, hasta);
    // "Hoy" se compara con el mismo día de la semana pasada (un sábado con un sábado)
    antHasta = tipo === 'hoy' ? _vrbSumar(hoy, -7) : _vrbSumar(desde, -1);
    antDesde = tipo === 'hoy' ? antHasta : _vrbSumar(antHasta, -(n - 1));
  }
  return { tipo, desde, hasta, antDesde, antHasta, nombre, antNombre };
}

// ══ Pantalla ═══════════════════════════════════════════════
let _vrb = null;          // { per, act, ant, abierto, orden }
const _vrbCache = new Map();
const VRB_CACHE_MS = 10 * 60 * 1000;

function vrbAbrir(conPin) {
  // Muestra plata y ganancias: como el resto de los informes, en modo dueño
  // (o con el PIN puesto recién para abrir esto)
  if (!conPin && typeof _cajaIsOwner !== 'undefined' && !_cajaIsOwner && typeof requireCajaOwnerPin === 'function') {
    requireCajaOwnerPin(() => vrbAbrir(true), 'Ingresá el PIN para ver qué se vende');
    return;
  }
  if (typeof closeSheet === 'function') closeSheet();
  _vrbEstilos();
  _vrb = { per: vrbPeriodo('mes'), act: null, ant: null, abierto: '', orden: 'plata' };
  document.getElementById('vrb-modal')?.remove();
  const m = document.createElement('div');
  m.id = 'vrb-modal';
  m.className = 'vrb-overlay';
  m.innerHTML = `<div class="vrb-card" role="dialog" aria-label="Qué se vende">
    <div class="vrb-hdr"><b>📊 Qué se vende</b><button type="button" class="vrb-x" onclick="vrbCerrar()" aria-label="Cerrar">✕</button></div>
    <div class="vrb-chips" id="vrb-chips"></div>
    <div class="vrb-mano hidden" id="vrb-mano">
      <input type="date" id="vrb-desde" class="fi"> <span>al</span> <input type="date" id="vrb-hasta" class="fi">
      <button type="button" class="btn-primary" onclick="vrbElegir('mano')">Ver</button>
    </div>
    <div class="vrb-body" id="vrb-body"></div>
    <div class="vrb-pie">
      <button type="button" class="btn-secondary" onclick="vrbCompartir()">📋 Copiar resumen</button>
    </div>
  </div>`;
  m.addEventListener('click', e => { if (e.target === m) vrbCerrar(); });
  document.body.appendChild(m);
  vrbElegir('mes');
}
function vrbCerrar() { document.getElementById('vrb-modal')?.remove(); }

async function _vrbLeer(desde, hasta) {
  const k = desde + '|' + hasta;
  const c = _vrbCache.get(k);
  if (c && Date.now() - c.t < VRB_CACHE_MS) return c.movs;
  const snap = await db.collection('caja_movimientos').where('fecha', '>=', desde).where('fecha', '<=', hasta).get();
  if (typeof cupoContar === 'function') cupoContar('caja_movimientos (qué se vende)', snap.size);
  const movs = snap.docs.map(d => Object.assign({ id: d.id }, d.data()));
  _vrbCache.set(k, { t: Date.now(), movs });
  return movs;
}
function _vrbCtx() {
  const productos = new Map(((typeof PRODUCTOS !== 'undefined' && Array.isArray(PRODUCTOS)) ? PRODUCTOS : []).map(p => [p.id, p]));
  const lista = (typeof CAJA_REPAIRS !== 'undefined' && Array.isArray(CAJA_REPAIRS)) ? CAJA_REPAIRS
    : ((typeof REPAIRS !== 'undefined' && Array.isArray(REPAIRS)) ? REPAIRS : []);
  return { productos, repairs: new Map(lista.map(r => [r.id, r])) };
}

// Las reparaciones de los cobros que la caja no tiene a mano (la caja
// escucha solo las de los últimos 3 meses): se traen una vez cada una, para
// saber qué arreglo fue. Sin esto salían "Sin detalle".
const _vrbRepCache = new Map();
async function _vrbTraerReparaciones(movs, ctx) {
  const faltan = [...new Set((movs || []).map(m => m && m.repairId).filter(id => id && !ctx.repairs.has(id) && !_vrbRepCache.has(id)))].slice(0, 400);
  for (let i = 0; i < faltan.length; i += 25) {
    const tanda = faltan.slice(i, i + 25);
    const docs = await Promise.all(tanda.map(id => db.collection('repairs').doc(id).get().catch(() => null)));
    docs.forEach((d, k) => _vrbRepCache.set(tanda[k], d && d.exists ? Object.assign({ id: d.id }, d.data()) : null));
  }
  if (faltan.length && typeof cupoContar === 'function') cupoContar('repairs (qué se vende)', faltan.length);
  _vrbRepCache.forEach((r, id) => { if (r && !ctx.repairs.has(id)) ctx.repairs.set(id, r); });
}

// Los equipos vendidos desde una fecha (registro del stock). Una consulta
// por `fecha_venta`, como "Equipos vendidos por mes": no trae todo el stock.
async function _vrbVendidos(desde) {
  const k = 'vend|' + desde;
  const c = _vrbCache.get(k);
  if (c && Date.now() - c.t < VRB_CACHE_MS) return c.movs;
  // Medianoche de Argentina = 03:00 UTC
  const snap = await db.collection('stock').where('fecha_venta', '>=', desde + 'T03:00:00.000Z').get();
  if (typeof cupoContar === 'function') cupoContar('stock vendidos (qué se vende)', snap.size);
  const lista = snap.docs.map(d => { const { fotos, foto, ...x } = d.data(); return Object.assign({ id: d.id }, x); });
  _vrbCache.set(k, { t: Date.now(), movs: lista });
  return lista;
}

async function vrbElegir(tipo) {
  if (!_vrb) return;
  const mano = document.getElementById('vrb-mano');
  if (tipo === 'elegir') {
    mano?.classList.remove('hidden');
    const d = document.getElementById('vrb-desde'), h = document.getElementById('vrb-hasta');
    if (d && !d.value) d.value = _vrb.per.desde;
    if (h && !h.value) h.value = _vrb.per.hasta;
    _vrbPintarChips('elegir');
    return;
  }
  if (tipo !== 'mano') mano?.classList.add('hidden');
  _vrb.per = vrbPeriodo(tipo, null, document.getElementById('vrb-desde')?.value, document.getElementById('vrb-hasta')?.value);
  _vrb.abierto = '';
  _vrbPintarChips(tipo === 'mano' ? 'elegir' : tipo);
  const body = document.getElementById('vrb-body');
  if (body) body.innerHTML = '<p class="vrb-cargando">Juntando las ventas…</p>';
  try {
    const [act, ant] = await Promise.all([_vrbLeer(_vrb.per.desde, _vrb.per.hasta), _vrbLeer(_vrb.per.antDesde, _vrb.per.antHasta)]);
    const ctx = _vrbCtx();
    try { await _vrbTraerReparaciones(act.concat(ant), ctx); } catch (e) { console.warn('qué se vende (reparaciones):', e && e.code); }
    // Los equipos vendidos (registro del stock), para contar bien las unidades.
    // Si no se pueden traer, quedan las de la caja (como antes).
    let vend = null;
    try { vend = await _vrbVendidos(_vrb.per.antDesde < _vrb.per.desde ? _vrb.per.antDesde : _vrb.per.desde); } catch (e) { console.warn('qué se vende (vendidos):', e && e.code); }
    _vrb.act = vrbResumen(act, ctx, vend ? vrbVendidosDe(vend, _vrb.per.desde, _vrb.per.hasta) : undefined);
    _vrb.ant = vrbResumen(ant, ctx, vend ? vrbVendidosDe(vend, _vrb.per.antDesde, _vrb.per.antHasta) : undefined);
  } catch (e) {
    console.error('qué se vende:', e && e.code);
    const c = String((e && (e.code || e.message)) || '');
    if (body) body.innerHTML = `<p class="vrb-cargando">No se pudieron traer las ventas: ${/quota|exhausted/i.test(c) ? 'se terminó el cupo gratis de Firebase por hoy' : /permission/i.test(c) ? 'tu usuario no tiene permiso' : 'revisá la señal y probá de nuevo'}.</p>`;
    return;
  }
  vrbPintar();
}

function _vrbPintarChips(activo) {
  const el = document.getElementById('vrb-chips');
  if (!el) return;
  const chips = [['hoy', 'Hoy'], ['7d', '7 días'], ['mes', 'Este mes'], ['mesant', 'Mes pasado'], ['3m', '3 meses'], ['elegir', '📅 Elegir']];
  el.innerHTML = chips.map(([k, t]) => `<button type="button" class="vrb-chip${k === activo ? ' on' : ''}" onclick="vrbElegir('${k}')">${t}</button>`).join('');
}

const _vrbPlata = n => '$' + Math.round(Number(n) || 0).toLocaleString('es-AR');
function _vrbFlecha(d) {
  if (d === null || d === undefined) return '';
  if (d === 0) return '<span class="vrb-dif">= igual</span>';
  return `<span class="vrb-dif ${d > 0 ? 'sube' : 'baja'}">${d > 0 ? '▲' : '▼'} ${Math.abs(d)}%</span>`;
}

function vrbPintar() {
  const body = document.getElementById('vrb-body');
  if (!body || !_vrb || !_vrb.act) return;
  const { act, ant, per } = _vrb;
  if (!act.ventas) {
    body.innerHTML = `<p class="vrb-cargando">${esc(per.nombre)}: no hay ventas en la caja.</p>`;
    return;
  }
  const ticket = act.ventas ? act.total / act.ventas : 0;
  const ticketAnt = ant.ventas ? ant.total / ant.ventas : 0;
  const cobertura = act.total ? Math.round(act.plataConCosto * 100 / act.total) : 0;
  const rubros = VRB_RUBROS.map(([id, ico, nombre]) => ({ id, ico, nombre, x: act.rubros[id], y: ant.rubros[id] }))
    .filter(r => r.x.plata > 0 || r.y.plata > 0)
    .sort((a, b) => b.x.plata - a.x.plata);
  const max = Math.max(1, ...rubros.map(r => r.x.plata));
  body.innerHTML = `
    <p class="vrb-per">${esc(per.nombre)} <small>comparado con ${esc(per.antNombre)}</small></p>
    <div class="vrb-tarjetas">
      <div class="vrb-t"><small>Vendido</small><b>${_vrbPlata(act.total)}</b>${_vrbFlecha(vrbDif(act.total, ant.total))}</div>
      <div class="vrb-t"><small>Ventas</small><b>${act.ventas}</b>${_vrbFlecha(vrbDif(act.ventas, ant.ventas))}</div>
      <div class="vrb-t"><small>Ticket promedio</small><b>${_vrbPlata(ticket)}</b>${_vrbFlecha(vrbDif(ticket, ticketAnt))}</div>
      <div class="vrb-t"><small>Ganancia</small><b>${_vrbPlata(act.gan)}</b><small class="vrb-nota">${cobertura < 100 ? `de lo que tiene costo (${cobertura}% de lo vendido)` : 'de todo lo vendido'}</small></div>
    </div>
    ${act.porTexto ? `<p class="vrb-nota vrb-auto">🔎 ${act.porTexto} cobro${act.porTexto === 1 ? '' : 's'} cargado${act.porTexto === 1 ? '' : 's'} a mano se ubic${act.porTexto === 1 ? 'ó' : 'aron'} en su rubro por lo que dice el texto.</p>` : ''}
    <div class="vrb-rubros">
      ${rubros.map(r => {
        const pct = act.total ? Math.round(r.x.plata * 100 / act.total) : 0;
        const ab = _vrb.abierto === r.id;
        const unidades = r.id === 'repar' ? `${r.x.cant} arreglo${r.x.cant === 1 ? '' : 's'}` : r.id === 'otros' ? `${r.x.cant} cobro${r.x.cant === 1 ? '' : 's'}` : `${r.x.cant} u.`;
        return `<div class="vrb-rubro${ab ? ' ab' : ''}">
          <button type="button" class="vrb-rubro-btn" onclick="vrbAbrirRubro('${r.id}')">
            <span class="vrb-rn">${r.ico} ${esc(r.nombre)}</span>
            <span class="vrb-rp"><b>${_vrbPlata(r.x.plata)}</b> ${_vrbFlecha(vrbDif(r.x.plata, r.y.plata))}</span>
            <span class="vrb-bar"><i style="width:${Math.round(r.x.plata * 100 / max)}%"></i></span>
            <span class="vrb-rs">${pct}% de lo vendido · ${unidades}${r.x.plataConCosto > 0 ? ' · ganancia ' + _vrbPlata(r.x.gan) : ''} ${ab ? '▲' : '▼'}</span>
          </button>
          ${ab ? _vrbDetalleHtml(r.id, r.x, r.y) : ''}
        </div>`;
      }).join('')}
    </div>`;
}

function vrbAbrirRubro(id) {
  if (!_vrb) return;
  _vrb.abierto = _vrb.abierto === id ? '' : id;
  vrbPintar();
}
function vrbOrden(o) {
  if (!_vrb) return;
  _vrb.orden = o;
  vrbPintar();
}

function _vrbDetalleHtml(id, x, y) {
  const orden = _vrb.orden;
  const ord = (a, b) => orden === 'cant' ? (b.cant - a.cant) || (b.plata - a.plata) : (b.plata - a.plata);
  const grupos = Object.values(x.grupos).sort(ord);
  const cosas = Object.values(x.cosas).sort(ord).slice(0, 25);
  const fila = (c, ref) => {
    const antes = ref ? ref[String(c.nombre).toLowerCase()] || ref[c.nombre] : null;
    const u = !c.cant ? 'señas' : id === 'repar' ? `${c.cant} arr.` : `${c.cant} u.`;
    return `<div class="vrb-fila"><span class="vrb-fn">${esc(c.nombre)}</span><span class="vrb-fc">${u}</span><span class="vrb-fp">${_vrbPlata(c.plata)}</span>${antes ? _vrbFlecha(vrbDif(c.plata, antes.plata)) : '<span class="vrb-dif"></span>'}</div>`;
  };
  const tituloGrupos = { equipos: 'Por marca', repar: 'Por tipo de arreglo', acces: 'Por categoría', protec: 'Por categoría', repuestos: '', otros: 'Por categoría de la caja' }[id];
  const tituloCosas = { equipos: 'Por modelo', repar: '', acces: 'Lo que más se vendió', protec: 'Lo que más se vendió', repuestos: 'Lo que más se vendió', otros: 'Qué fue' }[id];
  const gruposAnt = {}; Object.values(y.grupos).forEach(g => { gruposAnt[g.nombre] = g; });
  const cuenta = (id === 'equipos' && x.registro !== undefined) ? `<div class="vrb-cuenta">
      <b>📒 ${x.cant} equipo${x.cant === 1 ? '' : 's'} vendido${x.cant === 1 ? '' : 's'}</b>
      <span>${x.registro} en el registro de vendidos${x.aMano > 0 ? ` + ${x.aMano} cobrado${x.aMano === 1 ? '' : 's'} en la caja sin equipo del stock (cargado${x.aMano === 1 ? '' : 's'} a mano)` : ''}</span>
      ${x.sinCaja.length ? `<details><summary>${x.sinCaja.length} sin cobro en la caja en estas fechas</summary>
        <small>Se reservaron con seña antes, entraron por un canje que cubrió todo o se vendieron sin "Registrar en caja". Cuentan como unidad; su plata no está en el total.</small>
        ${x.sinCaja.map(v => `<div class="vrb-fila"><span class="vrb-fn">${esc(v.nombre)}</span><span class="vrb-fc">${esc(String(v.fecha).slice(8, 10) + '/' + String(v.fecha).slice(5, 7))}</span><span class="vrb-fp">${_vrbPlata(v.precio)}</span><span class="vrb-dif"></span></div>`).join('')}
      </details>` : ''}
    </div>` : '';
  return `<div class="vrb-det">
    ${cuenta}
    <div class="vrb-orden">Ordenar por:
      <button type="button" class="vrb-chip${orden === 'plata' ? ' on' : ''}" onclick="vrbOrden('plata')">💰 Plata</button>
      <button type="button" class="vrb-chip${orden === 'cant' ? ' on' : ''}" onclick="vrbOrden('cant')">🔢 Unidades</button>
    </div>
    ${tituloGrupos && grupos.length > 1 ? `<h5>${tituloGrupos}</h5>${grupos.map(g => fila(g, gruposAnt)).join('')}` : ''}
    ${tituloCosas ? `<h5>${tituloCosas}${Object.keys(x.cosas).length > 25 ? ' (los 25 primeros)' : ''}</h5>${cosas.map(c => fila(c, y.cosas)).join('')}` : ''}
    ${id === 'repar' && grupos.length <= 1 ? grupos.map(g => fila(g, gruposAnt)).join('') : ''}
    ${id === 'repar' && (x.grupos['Sin detalle'] || x.grupos['Otros trabajos']) ? '<p class="vrb-nota">"Sin detalle" u "Otros trabajos": la reparación no tiene el arreglo escrito, o dice algo que no se reconoce.</p>' : ''}
  </div>`;
}

// 📋 El resumen en texto (para WhatsApp o para pegar donde sea)
function vrbTexto(act, ant, per) {
  const l = [`📊 Qué se vendió — ${per.nombre}`, `Total: ${_vrbPlata(act.total)} en ${act.ventas} ventas`];
  const d = vrbDif(act.total, ant.total);
  if (d !== null) l.push(`(${d >= 0 ? '+' : ''}${d}% contra ${per.antNombre})`);
  l.push('');
  VRB_RUBROS.forEach(([id, ico, nombre]) => {
    const x = act.rubros[id];
    if (!(x.plata > 0)) return;
    const pct = act.total ? Math.round(x.plata * 100 / act.total) : 0;
    l.push(`${ico} ${nombre}: ${_vrbPlata(x.plata)} (${pct}%) · ${x.cant} ${id === 'repar' ? 'arreglos' : 'u.'}`);
    Object.values(x.cosas).sort((a, b) => b.plata - a.plata).slice(0, 3).forEach(c => l.push(`   · ${c.nombre}${c.cant ? ': ' + c.cant : ''} — ${_vrbPlata(c.plata)}`));
  });
  return l.join('\n');
}
function vrbCompartir() {
  if (!_vrb || !_vrb.act) return;
  const t = vrbTexto(_vrb.act, _vrb.ant, _vrb.per);
  try { navigator.clipboard.writeText(t).then(() => toast('📋 Copiado: pegalo en WhatsApp', 'success'), () => toast('No se pudo copiar', 'error')); }
  catch { toast('No se pudo copiar', 'error'); }
}

function _vrbEstilos() {
  if (typeof document === 'undefined' || document.getElementById('vrb-css')) return;
  const s = document.createElement('style');
  s.id = 'vrb-css';
  s.textContent = `
  .vrb-overlay{position:fixed;inset:0;z-index:9000;background:rgba(0,0,0,.45);display:flex;align-items:flex-end;justify-content:center}
  @media (min-width:700px){.vrb-overlay{align-items:center}}
  .vrb-card{background:var(--bg,#fff);color:var(--text,#111);width:100%;max-width:720px;max-height:94vh;border-radius:20px 20px 0 0;display:flex;flex-direction:column;overflow:hidden}
  @media (min-width:700px){.vrb-card{border-radius:20px}}
  .vrb-hdr{display:flex;align-items:center;justify-content:space-between;padding:14px 16px 6px;font-size:18px}
  .vrb-x{width:34px;height:34px;border-radius:50%;border:0;background:var(--bg2,#f1f1f1);color:inherit;font-size:15px;cursor:pointer}
  .vrb-chips{display:flex;gap:6px;flex-wrap:wrap;padding:4px 16px 8px}
  .vrb-chip{flex:none;border:1px solid var(--border,rgba(128,128,128,.3));background:var(--bg,#fff);color:inherit;border-radius:999px;padding:7px 13px;font:inherit;font-size:13.5px;cursor:pointer}
  .vrb-chip.on{background:var(--accent,#3b82f6);border-color:var(--accent,#3b82f6);color:#fff;font-weight:700}
  .vrb-mano{display:flex;gap:6px;align-items:center;padding:0 16px 8px;flex-wrap:wrap}
  .vrb-mano input{width:auto;flex:1;min-width:130px}
  .vrb-body{overflow:auto;padding:0 16px 12px;flex:1}
  .vrb-cargando{color:var(--text3,#777);padding:16px 0}
  .vrb-per{margin:4px 0 8px;font-weight:800}
  .vrb-per small{font-weight:500;color:var(--text3,#777)}
  .vrb-tarjetas{display:grid;grid-template-columns:repeat(2,1fr);gap:8px;margin-bottom:12px}
  @media (min-width:600px){.vrb-tarjetas{grid-template-columns:repeat(4,1fr)}}
  .vrb-t{background:var(--bg2,#f4f4f5);border-radius:14px;padding:10px 12px;display:flex;flex-direction:column;gap:2px;min-width:0}
  .vrb-t small{color:var(--text3,#777);font-size:12px}
  .vrb-t b{font-size:19px}
  .vrb-nota{color:var(--text3,#777);font-size:11.5px}
  .vrb-auto{margin:-4px 0 10px}
  .vrb-dif{font-size:12px;font-weight:700;color:var(--text3,#777);white-space:nowrap}
  .vrb-dif.sube{color:var(--grn,#16a34a)} .vrb-dif.baja{color:var(--red,#dc2626)}
  .vrb-rubros{display:flex;flex-direction:column;gap:8px}
  .vrb-rubro{border:1px solid var(--border,rgba(128,128,128,.3));border-radius:14px;overflow:hidden}
  .vrb-rubro.ab{border-color:var(--accent,#3b82f6)}
  .vrb-rubro-btn{width:100%;display:grid;grid-template-columns:1fr auto;gap:4px 8px;align-items:center;text-align:left;border:0;background:none;color:inherit;font:inherit;padding:11px 12px;cursor:pointer}
  .vrb-rn{font-weight:800;font-size:15px}
  .vrb-rp{text-align:right;white-space:nowrap}
  .vrb-bar{grid-column:1/-1;height:8px;border-radius:6px;background:var(--bg2,#eee);overflow:hidden}
  .vrb-bar i{display:block;height:100%;background:var(--accent,#3b82f6);border-radius:6px}
  .vrb-rs{grid-column:1/-1;color:var(--text3,#777);font-size:12.5px}
  .vrb-det{padding:4px 12px 12px;border-top:1px dashed var(--border,rgba(128,128,128,.3))}
  .vrb-det h5{margin:10px 0 4px;font-size:13px;color:var(--text3,#777);text-transform:uppercase;letter-spacing:.5px}
  .vrb-cuenta{background:var(--bg2,#f4f4f5);border-radius:12px;padding:10px 12px;margin-top:10px;display:flex;flex-direction:column;gap:3px;font-size:13.5px}
  .vrb-cuenta span,.vrb-cuenta small{color:var(--text3,#777)}
  .vrb-cuenta summary{cursor:pointer;font-weight:700;margin-top:4px}
  .vrb-orden{display:flex;gap:6px;align-items:center;flex-wrap:wrap;font-size:12.5px;color:var(--text3,#777);margin-top:8px}
  .vrb-fila{display:grid;grid-template-columns:1fr auto auto 56px;gap:8px;align-items:center;padding:6px 0;border-bottom:1px solid var(--border,rgba(128,128,128,.15));font-size:13.5px}
  .vrb-fn{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .vrb-fc{color:var(--text3,#777);white-space:nowrap}
  .vrb-fp{font-weight:700;white-space:nowrap}
  .vrb-fila .vrb-dif{text-align:right}
  .vrb-pie{padding:10px 16px calc(10px + env(safe-area-inset-bottom));border-top:1px solid var(--border,rgba(128,128,128,.3));display:flex;justify-content:flex-end}
  `;
  document.head.appendChild(s);
}
