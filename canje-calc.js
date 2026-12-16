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

/**
 * Varios usados (hasta 2) por un equipo — Alan (16/12): "que acepte 2 equipos
 * y diferencia". Cada usado se cotiza con cotizarCanje (sus descuentos y su
 * redondeo) y después se suman. Con UN solo usado devuelve exactamente lo de
 * cotizarCanje (la tabla de tests/canje.test.js sigue igual).
 *
 * ds    = [d de cada usado: tipo, costo, venta, bateriaMala, piezas, estetica, arreglos]
 * comun = { ajuste, precioEquipo, costoEquipo, gastos, dolar }  (de la operación)
 * Devuelve lo mismo que cotizarCanje + items (el resultado de cada usado).
 * El regateo (ajuste) va sobre el total, no sobre cada uno.
 */
function cotizarCanjeVarios(ds, comun, cfg) {
  if (ds.length === 1) {
    const r1 = cotizarCanje(Object.assign({}, ds[0], comun), cfg);
    return Object.assign({}, r1, { items: [r1] });
  }
  const c = k => Number(comun[k]) || 0;
  const items = ds.map(d => cotizarCanje(Object.assign({}, d, { ajuste: 0, precioEquipo: 0, costoEquipo: 0, gastos: 0, dolar: comun.dolar }), cfg));
  const suma = k => items.reduce((a, r) => a + (r[k] || 0), 0);
  const dolarOk = c('dolar') >= 100;
  const ars = usd => dolarOk ? Math.round(usd * c('dolar') / cfg.redondeoArs) * cfg.redondeoArs : null;
  // Si alguno da 0, ese no conviene: la operación entera no se puede cerrar así
  const todos = items.every(r => r.conviene);
  const toma = todos ? Math.max(0, suma('toma') + c('ajuste')) : 0;
  // Pesos: la suma de los de cada uno (lo que se le dice al cliente renglón por
  // renglón), más el regateo en pesos
  const tomaArs = !dolarOk ? null : toma === 0 ? 0 : suma('tomaArs') + (c('ajuste') ? ars(c('ajuste')) : 0);
  const hayEquipo = toma > 0 && c('precioEquipo') > 0;
  const gu = items.every(r => r.gananciaUsado !== null) && toma > 0 ? suma('gananciaUsado') - c('ajuste') : null;
  const ge = c('precioEquipo') > 0 && c('costoEquipo') > 0 ? c('precioEquipo') - c('costoEquipo') : null;
  const topes = items.map(r => r.topeMayorista).filter(t => t !== null);
  return {
    base: suma('base'), descuentos: suma('descuentos'), toma, conviene: toma > 0, tomaArs,
    diferencia: hayEquipo ? c('precioEquipo') - toma : null,
    diferenciaArs: hayEquipo && dolarOk ? ars(c('precioEquipo')) - tomaArs : null,
    gananciaUsado: gu, gananciaEquipo: ge,
    gananciaTotal: gu === null || ge === null ? null : gu + ge - c('gastos'),
    topeMayorista: topes.length ? topes.reduce((a, b) => a + b, 0) : null,
    items,
  };
}

if (typeof module !== 'undefined') module.exports = { canjeNum, canjeUsd, cotizarCanje, cotizarCanjeVarios };
