// ══════════════════════════════════════════════════════════════
//  ⚡ LOS PRODUCTOS AL INSTANTE AL ENTRAR A COBRAR
//  ─────────────────────────────────────────────────────────────
//  Alan (30/12): "cada vez que entro rápido a la caja para cobrar, demora
//  mucho para cargar los productos". Los accesorios y los repuestos se piden a
//  Firebase recién al abrir la venta, y hasta que contestaba el buscador salía
//  vacío, sin decir por qué.
//
//  Ahora este aparato guarda una copia liviana de esas dos listas (nombre,
//  código, precio, stock) cada vez que llegan. Al abrir la venta se busca y se
//  escanea en esa copia MIENTRAS llegan las de verdad, que la reemplazan solas.
//   · Es SOLO para el buscador y el lector de la venta. Accesorios, los
//     ajustes de precios y el control de stock siguen con la lista de verdad.
//   · Lo que se cargó al carrito desde la copia se corrige si el precio, el
//     costo o el stock cambiaron (vrapCorregir).
//   · No lee nada de más de Firebase: la copia sale de lo que ya se leyó.
//  Las cuentas no tocan la pantalla: tests/test-venta-rapida.js
// ══════════════════════════════════════════════════════════════
'use strict';

const VRAP_DIAS = 7;   // una copia más vieja que esto no se usa
const VRAP_CAMPOS = {
  productos: ['id', 'nombre', 'codigo', 'codigoCorto', 'categoria', 'activo', 'stock', 'precioVenta', 'precioCosto', 'precioCostoUSD'],
  repuestos: ['id', 'nombre', 'tipo', 'marca', 'modelo', 'codigo', 'codigoCorto', 'cantidad', 'precioVenta', 'precioCompra', 'precioCostoUSD'],
};
const _vrapKey = cual => 'ventaRapida_' + cual;
const _vrapMem = {};      // lo leído del aparato, una vez por apertura
const _vrapReal = {};     // ¿ya llegó la lista de verdad?
const _vrapTimer = {};

function vrapLiviana(cual, lista) {
  const campos = VRAP_CAMPOS[cual];
  return (lista || []).map(p => { const o = {}; campos.forEach(k => { if (p[k] !== undefined && p[k] !== null && p[k] !== '') o[k] = p[k]; }); return o; });
}
// Llegó la lista de verdad (inventario.js y caja.js): se usa esa y se guarda
function vrapLlego(cual, lista) {
  _vrapReal[cual] = true;
  _vrapMem[cual] = null;
  clearTimeout(_vrapTimer[cual]);
  // Un rato después y no en el momento: guardar cuesta y ahora se está cobrando
  _vrapTimer[cual] = setTimeout(() => {
    try {
      if ((lista || []).length) localStorage.setItem(_vrapKey(cual), JSON.stringify({ t: Date.now(), l: vrapLiviana(cual, lista) }));
      else localStorage.removeItem(_vrapKey(cual));
    } catch (e) { try { localStorage.removeItem(_vrapKey(cual)); } catch (e2) {} }   // sin lugar: queda como antes
  }, 3000);
}
function _vrapCopia(cual) {
  if (_vrapMem[cual]) return _vrapMem[cual];
  let l = [];
  try {
    const c = JSON.parse(localStorage.getItem(_vrapKey(cual)) || 'null');
    if (c && Array.isArray(c.l) && Date.now() - c.t < VRAP_DIAS * 864e5) l = c.l;
  } catch (e) {}
  return (_vrapMem[cual] = l);
}
// La lista para buscar en la venta: la de verdad si ya está; si no, la copia
function vrapLista(cual, real) {
  if (_vrapReal[cual] || (Array.isArray(real) && real.length)) return real || [];
  return _vrapCopia(cual);
}
function vrapFalta(cual) { return !_vrapReal[cual]; }

// Renglones del carrito que se cargaron desde la copia: se ponen al día con la
// lista de verdad. Devuelve cuántos cambiaron de PRECIO (para avisar). Pura.
function vrapCorregir(cart, fuente, lista, costoDe) {
  let precios = 0;
  (cart || []).forEach(it => {
    if (!it || !it.deCopia || it.source !== fuente) return;
    const p = (lista || []).find(x => x.id === it.id);
    delete it.deCopia;
    if (!p) return;
    it.stock = Number(fuente === 'producto' ? p.stock : p.cantidad) || 0;
    if (costoDe) it.costoARS = costoDe(p);
    it.costoUSD = Number(p.precioCostoUSD) || 0;
    const nuevo = Number(p.precioVenta) || 0;
    if (nuevo > 0 && nuevo !== Number(it.precioLista)) {
      it.precioLista = nuevo;
      // El precio puesto a mano y lo que va sin cargo no se tocan
      if (!it.precioMano && !it.regalo) { it.precio = nuevo; precios++; }
    }
  });
  return precios;
}
if (typeof module !== 'undefined') module.exports = { vrapLiviana, vrapCorregir };
