// canje-calc.js — lógica pura del plan canje (sin DOM ni Firebase)
'use strict';

// "1.685" y "1.049" son miles; "1685,50" y "12.5" son decimales
function canjeNum(v) {
  let t = String(v ?? '').replace(/[^\d.,]/g, '');
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  return parseFloat(t) || 0;
}

// 10.000 o más se interpreta como pesos; menos, como dólares. Devuelve USD.
function canjeUsd(v, dolar) {
  const n = canjeNum(v);
  return n >= 10000 ? (dolar >= 100 ? n / dolar : 0) : n;
}

const canjeRed = (x, paso) => Math.round(x / paso + 1e-9) * paso;

/**
 * d = {
 *   tipo: 'iphone' | 'samsung' | 'motorola' | 'otro',
 *   costo, venta,          // USD, de la lista. costo solo se usa en iPhone
 *   bateriaMala, piezas,   // booleanos
 *   estetica,              // 'impecable' | 'marcas' | 'rayones'
 *   arreglos, ajuste,      // USD. ajuste: lo que se regatea, de a 5
 *   precioEquipo,          // USD, precio del equipo que se lleva (0 si no eligió)
 *   costoEquipo, gastos,   // USD, datos del dueño
 *   dolar                  // pesos por dólar
 * }
 * cfg = config de la lista de precios
 */
function cotizarCanje(d, cfg) {
  const android = d.tipo !== 'iphone', desc = cfg.descuentos;
  const n = k => Number(d[k]) || 0;
  const pct = cfg.tramosAndroid.find(t => t.hasta === null || n('venta') <= t.hasta).pct;
  const base = canjeRed(android ? n('venta') * pct / 100 : n('costo') * (1 - cfg.margenIphone / 100), cfg.redondeoUsd);
  const factor = 1 - cfg.estetica[d.estetica] / 100;
  const descuentos = (d.bateriaMala ? (android ? desc.bateriaAndroid : desc.bateriaIphone) : 0)
                   + (d.piezas ? (android ? desc.piezaAndroid : desc.piezaIphone) : 0) + n('arreglos');
  const toma = Math.max(0, canjeRed(base * factor - descuentos, cfg.redondeoUsd) + n('ajuste'));
  const dolarOk = n('dolar') >= 100;
  const ars = usd => dolarOk ? Math.round(usd * n('dolar') / cfg.redondeoArs) * cfg.redondeoArs : null;
  const hayEquipo = toma > 0 && n('precioEquipo') > 0;
  const diferencia = hayEquipo ? n('precioEquipo') - toma : null;          // negativa = saldo a favor del cliente
  const gananciaUsado = toma > 0 && n('venta') > 0 ? n('venta') * factor - descuentos - toma : null;
  const gananciaEquipo = n('precioEquipo') > 0 && n('costoEquipo') > 0 ? n('precioEquipo') - n('costoEquipo') : null;
  return {
    base, descuentos, toma, conviene: toma > 0, tomaArs: ars(toma),
    diferencia,
    // se restan los pesos ya redondeados, para que la cuenta le cierre al cliente
    diferenciaArs: hayEquipo && dolarOk ? ars(n('precioEquipo')) - ars(toma) : null,
    gananciaUsado, gananciaEquipo,
    gananciaTotal: gananciaUsado === null || gananciaEquipo === null ? null : gananciaUsado + gananciaEquipo - n('gastos'),
    topeMayorista: android ? null : Math.max(0, n('costo') * factor - descuentos)
  };
}

if (typeof module !== 'undefined') module.exports = { canjeNum, canjeUsd, cotizarCanje };
