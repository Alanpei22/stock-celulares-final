#!/usr/bin/env node
// ══════════════════════════════════════════════════════════════
//  canje.test.js — las cuentas del Plan canje (canje-calc.js)
// ══════════════════════════════════════════════════════════════
//  Se corre con node, sin instalar nada:
//
//    node tests/canje.test.js ruta/a/TechPoint_canje_precios.json
//
//  La lista de precios NO está en el repo (son costos reales): se le pasa la
//  ruta del archivo. Sin la ruta, prueba la lectura de números y avisa que
//  saltea la tabla (así lo corre también `npm test`, desde
//  test-plan-canje.js). También se puede pasar con CANJE_PRECIOS=ruta.
//
//  La tabla es la del pedido de Alan (16/12), con dólar 1705: tiene que dar
//  EXACTAMENTE esto.
// ══════════════════════════════════════════════════════════════
'use strict';
const fs = require('fs');
const path = require('path');
const { canjeNum, canjeUsd, cotizarCanje, cotizarCanjeVarios } = require(path.join(__dirname, '..', 'canje-calc.js'));

let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };

console.log('\n1) Lectura de números');
ok(canjeNum('1.685') === 1685, '"1.685" → 1685', canjeNum('1.685'));
ok(canjeNum('1685,50') === 1685.5, '"1685,50" → 1685.5', canjeNum('1685,50'));
ok(canjeNum('$ 1.700') === 1700, '"$ 1.700" → 1700', canjeNum('$ 1.700'));
ok(canjeNum('12.5') === 12.5, '"12.5" → 12.5', canjeNum('12.5'));
ok(canjeNum('') === 0, 'vacío → 0', canjeNum(''));
ok(canjeNum('1.049') === 1049, '"1.049" → 1049 (miles, no decimales)', canjeNum('1.049'));
ok(Math.abs(canjeUsd('869.550', 1705) - 510) < 1e-9, '"869.550" con dólar 1705 → USD 510', canjeUsd('869.550', 1705));
ok(canjeUsd('350', 1705) === 350, 'menos de 10.000 son dólares', canjeUsd('350', 1705));
ok(canjeUsd('869.550', 0) === 0, 'pesos sin dólar → 0 (no se inventa)', canjeUsd('869.550', 0));

// Usado, estética, batería mala, piezas, arreglos, ajuste, precio equipo,
// costo equipo, gastos → toma, tomaArs, diferencia, diferenciaArs,
// gananciaUsado, gananciaTotal
const TABLA = [
  ['iPhone 14 Pro 128GB',     'impecable', false, false, 0,  0,   510,  460, 0,  350, 597000,  160,  273000,  90,   140],
  ['iPhone 14 Pro 128GB',     'rayones',   true,  false, 0,  0,   510,  460, 0,  260, 443000,  250,  427000,  74,   124],
  ['iPhone 15 Pro 256GB',     'rayones',   false, false, 0,  0,   0,    0,   0,  385, 656000,  null, null,    82.5, null],
  ['iPhone 11 64GB',          'impecable', true,  false, 0,  0,   230,  180, 10, 75,  128000,  155,  264000,  65,   105],
  ['iPhone 13 128GB',         'marcas',    true,  true,  0,  5,   200,  170, 0,  150, 256000,  50,   85000,   64.5, 94.5],
  ['iPhone 16 Pro Max 256GB', 'impecable', false, false, 0,  0,   510,  460, 0,  665, 1134000, -155, -264000, 125,  175],
  ['iPhone 11 64GB',          'rayones',   true,  true,  30, 0,   230,  180, 0,  0,   0,       null, null,    null, null],
  ['Samsung A23 128GB',       'impecable', false, false, 0,  0,   300,  250, 0,  65,  111000,  235,  401000,  60,   110],
  ['Samsung A54 5G 128GB',    'marcas',    true,  false, 0,  0,   300,  250, 0,  70,  119000,  230,  393000,  62,   112],
  ['Samsung Z Fold 4 256GB',  'impecable', false, false, 0,  0,   510,  460, 0,  180, 307000,  330,  563000,  120,  170],
  ['Samsung S22 Ultra 256GB', 'rayones',   false, true,  0,  -10, 1049, 999, 25, 255, 435000,  794,  1354000, 133,  158],
  ['Motorola G15 128GB',      'impecable', false, false, 0,  0,   0,    0,   0,  65,  111000,  null, null,    65,   null],
];

const ruta = process.argv[2] || process.env.CANJE_PRECIOS || '';
console.log('\n2) La tabla de casos (dólar 1705)');
if (!ruta) {
  console.log('  ·· sin lista de precios: se saltea la tabla.');
  console.log('     Para correrla: node tests/canje.test.js ruta/a/TechPoint_canje_precios.json');
} else {
  const lista = JSON.parse(fs.readFileSync(ruta, 'utf8'));
  const norm = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const iguales = (a, b) => (a === null || b === null) ? a === b : Math.abs(a - b) < 1e-6;
  TABLA.forEach(([usado, est, bat, pie, arr, aj, pe, ce, gas, ...esperado]) => {
    const m = lista.modelos.find(x => norm(x.modelo) === norm(usado));
    if (!m) { ok(false, `${usado}: está en la lista`, null); return; }
    const r = cotizarCanje({ tipo: m.tipo, costo: m.costo, venta: m.venta, bateriaMala: bat, piezas: pie,
      estetica: est, arreglos: arr, ajuste: aj, precioEquipo: pe, costoEquipo: ce, gastos: gas, dolar: 1705 }, lista.config);
    const sale = [r.toma, r.tomaArs, r.diferencia, r.diferenciaArs, r.gananciaUsado, r.gananciaTotal];
    const bien = sale.every((v, i) => iguales(v, esperado[i]));
    ok(bien, `${usado} · ${est}${bat ? ' · batería' : ''}${pie ? ' · piezas' : ''}${arr ? ' · arreglos ' + arr : ''}${aj ? ' · ajuste ' + aj : ''}`,
      { sale, esperado });
  });

  // Con un solo usado, la cuenta de "varios" da exactamente lo mismo
  const todosIguales = TABLA.every(([usado, est, bat, pie, arr, aj, pe, ce, gas]) => {
    const m = lista.modelos.find(x => norm(x.modelo) === norm(usado));
    if (!m) return false;
    const d = { tipo: m.tipo, costo: m.costo, venta: m.venta, bateriaMala: bat, piezas: pie, estetica: est, arreglos: arr };
    const com = { ajuste: aj, precioEquipo: pe, costoEquipo: ce, gastos: gas, dolar: 1705 };
    const a = cotizarCanje(Object.assign({}, d, com), lista.config);
    const b = cotizarCanjeVarios([d], com, lista.config); delete b.items;
    return JSON.stringify(a) === JSON.stringify(b);
  });
  ok(todosIguales, 'con un solo usado, cotizarCanjeVarios da igual que cotizarCanje en los 12 casos');

  console.log('\n3) Dos usados por un equipo (dólar 1705)');
  // iPhone 14 Pro 128GB impecable (USD 350 / $ 597.000) + Samsung A23 128GB
  // impecable (USD 65 / $ 111.000) por un equipo de USD 510 con costo 460
  const md = nombre => { const m = lista.modelos.find(x => norm(x.modelo) === norm(nombre));
    return { tipo: m.tipo, costo: m.costo, venta: m.venta, bateriaMala: false, piezas: false, estetica: 'impecable', arreglos: 0 }; };
  const r2 = cotizarCanjeVarios([md('iPhone 14 Pro 128GB'), md('Samsung A23 128GB')],
    { ajuste: 0, precioEquipo: 510, costoEquipo: 460, gastos: 0, dolar: 1705 }, lista.config);
  const sale2 = [r2.toma, r2.tomaArs, r2.diferencia, r2.diferenciaArs, r2.gananciaUsado, r2.gananciaTotal];
  const esp2 = [415, 708000, 95, 162000, 150, 200];
  ok(sale2.every((v, i) => iguales(v, esp2[i])), 'iPhone 14 Pro + Samsung A23 por USD 510: toma 415 / $ 708.000, paga 95 / $ 162.000', { sale: sale2, esperado: esp2 });
}

console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
process.exit(fails ? 1 : 0);
