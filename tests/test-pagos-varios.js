// 💳 Venta de equipo con varias formas de pago (pagos-varios.js) + canje.
// Alan (03/12): "tengo que hacer un ingreso de un equipo que me lo pagaron en
// 3 formas de pago diferentes, y además le tomé un equipo en parte de pago".
// La venta de equipo tenía UNA forma de pago. Con 1 o 2 se sigue guardando
// como siempre; con 3 o más va la lista en `pagos`, y todo lo que suma plata
// por forma de pago (efectivo del cierre, totales, Getnet, comprobante,
// factura, informes, Telegram) la tiene que leer.
const fs = require('fs'), vm = require('vm'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const leer = f => fs.readFileSync(DIR + f, 'utf8');
const desde = (src, ini, fin) => src.slice(src.indexOf(ini), fin ? src.indexOf(fin, src.indexOf(ini) + 1) : undefined);

const ctx = { console, Math, Number, String, Array, Object, JSON, Date, RegExp, toast() {}, fmt: n => '$' + Math.round(n).toLocaleString('es-AR') };
vm.createContext(ctx);
vm.runInContext(leer('pagos-varios.js'), ctx, { filename: 'pagos-varios.js' });
const u = leer('utils.js');
vm.runInContext(desde(u, 'function movPagos(', 'function tarjetaAplicar'), ctx, { filename: 'utils.js' });
ctx.TP_TARJETA_METODOS = { 'Tarjeta débito': 'debito', 'Tarjeta crédito': 'credito' };
ctx.tarjetaCfg = () => ({ debito: 1, credito: 5 });
const cj = leer('caja.js');
vm.runInContext(desde(cj, 'function _efecMonto(', '// Dólares en caja'), ctx, { filename: 'caja.js' });
vm.runInContext(desde(leer('caja_extra.js'), 'function cdNetoMetodo(', '// Qué cuenta toca'), ctx, { filename: 'caja_extra.js' });
vm.runInContext(desde(leer('finanzas-report.js'), 'function _finEfec(', '\n}\n') + '\n}', ctx, { filename: 'finanzas-report.js' });
const fv = leer('factura-venta.js');
vm.runInContext(desde(fv, 'const FV_NO_SE_FACTURA', '\n') + '\n' + desde(fv, 'function ventaFacturable(', '\n}\n') + '\n}', ctx, { filename: 'factura-venta.js' });
const run = c => vm.runInContext(c, ctx);

(async () => {
  console.log('\n1) El caso de Alan: $500.000, deja un equipo de $170.000 y paga $330.000 en 3 formas');
  const extra = [{ metodo: 'Transferencia', monto: 150000 }, { metodo: 'MercadoPago', monto: 80000 }];
  const r = ctx.pvPagos(330000, 'Efectivo', extra);
  ok(!r.error && JSON.stringify(r.pagos) === JSON.stringify([{ metodo: 'Efectivo', monto: 100000 }, { metodo: 'Transferencia', monto: 150000 }, { metodo: 'MercadoPago', monto: 80000 }]),
     'la principal (efectivo) se lleva lo que falta: $100.000', r);
  ok(ctx.pvTexto(r.pagos) === 'Efectivo $100.000 + Transferencia $150.000 + MercadoPago $80.000', 'así sale en el comprobante y en el stock', ctx.pvTexto(r.pagos));
  ok(/no queda nada/.test(ctx.pvPagos(100000, 'Efectivo', [{ metodo: 'Transferencia', monto: 100000 }]).error), 'si las otras ya cubren todo, avisa (no deja la principal en $0)');
  ok(/Poné cuánto/.test(ctx.pvPagos(100000, 'Efectivo', [{ metodo: 'Transferencia', monto: 0 }]).error), 'una forma agregada sin monto: avisa');
  ok(JSON.stringify(ctx.pvPagos(100000, 'Efectivo', [{ metodo: 'Efectivo', monto: 30000 }]).pagos) === '[{"metodo":"Efectivo","monto":100000}]', 'la misma forma dos veces se junta');

  console.log('\n2) Cómo se guarda');
  const d1 = ctx.pvAplicar({ monto: 50000 }, [{ metodo: 'Efectivo', monto: 50000 }]);
  ok(d1.metodoPago === 'Efectivo' && !('metodoPago2' in d1) && !('pagos' in d1), '1 forma: igual que siempre');
  const d2 = ctx.pvAplicar({ monto: 50000 }, [{ metodo: 'Efectivo', monto: 30000 }, { metodo: 'Transferencia', monto: 20000 }]);
  ok(d2.metodoPago === 'Efectivo' && d2.metodoPago2 === 'Transferencia' && d2.monto2 === 20000 && !('pagos' in d2), '2 formas: igual que el pago dividido de siempre');
  const mov = ctx.pvAplicar({ tipo: 'ingreso', monto: 330000 }, r.pagos);
  ok(mov.metodoPago === 'Efectivo' && mov.pagos.length === 3 && !('metodoPago2' in mov), '3 formas: la lista entera en `pagos`', mov);

  console.log('\n3) Todos los que suman plata la leen bien');
  ok(JSON.stringify(ctx.movPagos(mov)) === '[["Efectivo",100000],["Transferencia",150000],["MercadoPago",80000]]', 'movPagos (utils.js)');
  ok(JSON.stringify(ctx.movPagos({ monto: 50000, metodoPago: 'Efectivo', metodoPago2: 'Transferencia', monto2: 20000 })) === '[["Efectivo",30000],["Transferencia",20000]]', 'y las de siempre, igual que antes');
  ok(ctx._efecMonto(mov) === 100000, 'efectivo del día en la caja: solo los $100.000', ctx._efecMonto(mov));
  ok(ctx._efecMonto({ monto: 50000, metodoPago: 'Transferencia', metodoPago2: 'Efectivo', monto2: 20000 }) === 20000, '(el pago dividido de siempre sigue igual)');
  ok(ctx.cdNetoMetodo([mov], 'Transferencia') === 150000 && ctx.cdNetoMetodo([mov], 'MercadoPago') === 80000 && ctx.cdNetoMetodo([mov], 'Efectivo') === 100000, 'cierre: cada medio con su parte');
  ok(ctx._finEfec(mov) === 100000, 'informe de finanzas: efectivo $100.000');
  const conTarjeta = ctx.pvAplicar({ tipo: 'ingreso', monto: 300000 }, [{ metodo: 'Efectivo', monto: 100000 }, { metodo: 'Tarjeta crédito', monto: 100000 }, { metodo: 'Transferencia', monto: 100000 }]);
  ok(ctx.tarjetaCalculo(conTarjeta).comision === 5000, 'Getnet cobra solo sobre la parte con tarjeta (5% de $100.000)', ctx.tarjetaCalculo(conTarjeta));
  ok(ctx.ventaFacturable(mov) === true && ctx.ventaFacturable({ tipo: 'ingreso', monto: 1, pagos: [{ metodo: 'Efectivo', monto: 1 }, { metodo: 'Dólares', monto: 1 }, { metodo: 'Efectivo', monto: 1 }] }) === false,
     'factura: con alguna parte digital se factura, como con el pago dividido');
  const { seFactura } = await import(path.join(DIR, 'api/factura.js').replace(/\\/g, '/')).catch(() => ({}));
  if (seFactura) ok(seFactura(mov) === true, 'y el servidor de facturas lo ve igual');

  console.log('\n4) Todos los lugares leen `pagos`');
  const lugares = {
    'caja.js (efectivo, resumen por método, cierre, etiquetas, búsqueda)': [cj, 5],
    'comprobante-venta.js (ticket y WhatsApp)': [leer('comprobante-venta.js'), 2],
    'finanzas-report.js': [leer('finanzas-report.js'), 2],
    'api/_cron-resumen-diario.js': [leer('api/_cron-resumen-diario.js'), 1],
    'api/_cron-resumen-telegram.js': [leer('api/_cron-resumen-telegram.js'), 1],
    'api/telegram-webhook.js': [leer('api/telegram-webhook.js'), 2],
  };
  Object.entries(lugares).forEach(([n, [src, min]]) => {
    const k = (src.match(/Array\.isArray\(m(?:ov)?\.pagos\)/g) || []).length;
    ok(k >= min, `${n}: ${k}`, k);
  });
  ok((leer('api/telegram-webhook.js').match(/'metodoPago2', 'pagos'/g) || []).length === 2, 'el bot de Telegram trae el campo `pagos` de la base');

  console.log('\n5) En la venta de equipo');
  const html = leer('caja.html');
  ok(/id="ve-pagos-extra"/.test(html) && /<script src="pagos-varios\.js"><\/script>/.test(html), 'el lugar para las otras formas de pago, abajo de "Forma de pago"');
  ok(/pvMontar\(\{ selId: 've-pago', boxId: 've-pagos-extra', cobrado: _veCobradoAhora \}\)/.test(cj), 'arranca de cero cada vez que se abre');
  ok(/canjeSaldo\(total, c\.valor\)/.test(desde(cj, 'function _veCobradoAhora', 'function closeVentaEqModal')), 'lo que falta tiene en cuenta el equipo que deja en parte de pago');
  const conf = desde(cj, 'async function confirmVentaEquipo', '// ── Marcar el equipo del stock como vendido');
  ok(/pv = pvPagos\(cobrado, d\.forma_pago \|\| 'Efectivo'\)/.test(conf) && /if \(pv\.error\) \{ toast\(pv\.error, 'error'\); return; \}/.test(conf), 'al vender: si los montos no cierran, avisa y no guarda');
  ok(conf.indexOf('pvAplicar(data, pv.pagos)') > 0 && conf.indexOf('pvAplicar(data, pv.pagos)') < conf.indexOf('tarjetaAplicar(data)'), 'se anota antes de calcular lo de Getnet');
  ok(/if \(typeof pvPintar === 'function'\) try \{ pvPintar\(false\); \} catch/.test(leer('canje.js')), 'si cambia el valor del canje, se actualiza lo que falta');
  // 16/12: al modificar, las formas que tenía se cargan en el formulario
  // (antes no se podían corregir) y lo que ya no va se borra del documento
  ok(/m\.pagos\.slice\(1\)/.test(cj) && /_movPvMontar\(id \? MOVIMIENTOS\.find/.test(cj), 'editar la venta carga las formas de pago que tenía (no se pierde la lista)');
  ok(/if \(prevMov\.pagos && !data\.pagos\) data\.pagos = borrar\(\)/.test(cj), 'y si se cambian, la lista vieja se borra (no sigue sumando)');

  console.log('\n6) También en Stock → Vender (Alan, 04/12: "que se pueda hacer lo mismo")');
  const app = leer('app.js'), idx = leer('index.html');
  ok(/id="sell-pagos-extra"/.test(idx) && /<script defer src="pagos-varios\.js"><\/script>/.test(idx), 'el lugar abajo de "Forma de pago" y el script');
  ok(/pvMontar\(\{ selId: 'sell-pago', boxId: 'sell-pagos-extra', metodos: PAYMENTS,/.test(app) && /canjeSaldo\(aPagar, c\.valor\)/.test(app), 'arranca al abrir, con las formas de pago de esa pantalla y restando el canje');
  const cs = desde(app, 'async function confirmSell', 'closeSellModal();');
  ok(/pv = pvPagos\(canje \? canjeSaldo\(aPagar, canje\.valor\) : aPagar, formaPago\)/.test(cs) && /if \(pv\.error\) \{ toast\(pv\.error, 'error'\); return; \}/.test(cs), 'al vender: si no cierran los montos, avisa y no guarda');
  ok(/metodoPago: metodoPrincipal,/.test(cs) && cs.indexOf('pvAplicar(movData, pv.pagos)') > 0 && cs.indexOf('pvAplicar(movData, pv.pagos)') < cs.indexOf('tarjetaAplicar(movData)'), 'en la caja queda cada forma con su monto (antes de calcular Getnet)');
  ok(/if \(pv\) formaPago = pvTexto\(pv\.pagos\)/.test(cs), 'y en el stock / comprobante, el detalle ("Efectivo $… + Transferencia $…")');
  ok(/class="precio-input fs pv-met"/.test(leer('pagos-varios.js')) && /class="precio-input fi pv-monto"/.test(leer('pagos-varios.js')), 'con el estilo de cada pantalla (caja y Stock)');

  console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
  process.exit(fails ? 1 : 0);
})();
