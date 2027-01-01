#!/usr/bin/env node
// ══════════════════════════════════════════════════════════════
//  Corre todas las pruebas de la app.  →  npm test
// ══════════════════════════════════════════════════════════════
//  La app maneja plata y está detrás de un login, así que no se puede probar
//  desde el navegador de forma automática. En su lugar cada prueba carga los
//  archivos de verdad (caja.js, repairs.js, print.js…) dentro de una sandbox
//  de node, con un Firestore y un DOM falsos, y revisa lo que hacen.
//
//  Si una falla, NO pushear: producción se deploya sola con el push.
// ══════════════════════════════════════════════════════════════
'use strict';

const fs = require('fs');
const path = require('path');

// ── Antes de nada: los finales de línea ──
// Varias pruebas buscan trozos de código con saltos adentro. Si el checkout
// dejó CRLF (Windows con autocrlf), no matchean y salen 4 fallas que no tienen
// nada que ver con el código. Pasó: media hora buscando un bug inexistente.
(function avisarCRLF() {
  try {
    const muestra = fs.readFileSync(path.join(__dirname, '..', 'escaner.js'), 'utf8');
    if (!muestra.includes('\r\n')) return;
    console.log('\n⚠️  Los archivos están con fin de línea CRLF y varias pruebas no van a matchear.');
    console.log('   Se arregla una vez:  git config core.autocrlf false && git rm --cached -r . && git reset --hard\n');
  } catch {}
})();

const QUE_CUBRE = {
  'test-wa-bot.js': '🤖 Avisos por WhatsApp: por dónde sale cada aviso (con Telegram de respaldo), la clave, el bot de la compu del local y el instalador',
  'test-pagina-pedidos.js': '🔔 La página le avisa a la app: "Avisame cuando entre" cruzado con el stock, cotizar el usado, qué miran y buscan, y las 5 fotos por día; topes y privacidad del servidor',
  'test-venta-rapida.js': '⚡ Entrar a cobrar: los productos salen al instante de la copia del aparato y se corrigen solos cuando llegan los de Firebase',
  'test-retiro-caja.js': '🏧 Retiro obligatorio en cada chequeo: siempre menos de $100.000 en la caja, separando billetes grandes; los chicos no se tocan',
  'test-incidentes.js': '⚠️ Registro de incidentes: solo el dueño con PIN, foto y constancia; no toca la caja del dueño ni los informes',
  'test-impresora-semaforo.js': '🟢🔴 Semáforo de la impresora: si la compu de la caja no avisa o QZ Tray está cerrado, el celu lo dice en vez de "Mandado"',
  'test-comprador-resena.js': '👤 Al vender un equipo pide el teléfono (se puede seguir sin) y ⭐ al entregar una reparación ofrece pedir la reseña una sola vez',
  'test-plan-anular.js': 'Plan en cuotas: anular (stock, caja, crédito), recordar la cuota antes de que venza y reglas de planes',
  'test-copias.js': '🛟 Copias de seguridad de toda la base (diaria y completa de a partes, sin pasarse del cupo) y 💓 el pulso: las tareas del día salen una sola vez, sin depender de GitHub',
  'test-plan-cuotas.js': '🤝 Plan en cuotas: se lo lleva hoy y queda debiendo (cuotas con fecha, atrasos, PIN del dueño, equipo vendido, hoja con cronograma, aviso de la mañana)',
  'test-plan-codigos.js': '🐷 Plan ahorro: código del sistema en cada entrega, la hoja con renglones y columna Código, "anotá en la hoja" y verificar la hoja del cliente',
  'test-comprobante-equipo.js': '🧾 Venta de un equipo en la caja: elegir comprobante A5 (con garantía y copia) o ticket de 58mm (con el equipo, el canje y la garantía), o por WhatsApp',
  'test-ventas-rubros.js': '📊 Qué se vende: cada cobro partido por rubro (equipos, arreglos por tipo, accesorios por categoría, hidrogel, repuestos), con unidades, ganancia y contra el período anterior',
  'test-venta-control.js': '📱 Venta de equipos: la caja no vende "a mano" uno que está en stock (lo propone o lo da de alta), sin caja pide motivo, editar la venta corrige el equipo y el costo se pide',
  'test-dueno-llave.js': '🔒 PIN de modo dueño: con el teclado en la compu (app y caja, también el numérico) y con Face ID / huella en el celu, que se ofrece después de un PIN bien puesto',
  'test-cruce-ventas.js': '🔎 Cruce de las ventas de equipos de la caja con el stock: por IMEI (seguro) y por modelo (posible), sin confundir canjes, señas ni reparaciones; "Marcar vendido" no toca la caja',
  'test-stock-masivo.js': '☑️ Stock de a muchos: ✏️ modificar (estado, dónde, precio, garantía, nota) y 🗑️ eliminar varios equipos juntos, y llevar ahí los que faltan del control de stock',
  'test-varios-equipos.js': '➕ Ingreso de 2 o más equipos del mismo cliente: el cliente se carga una vez y cada equipo sale con su orden y su boleta',
  'test-pedido-modulos.js': '📊 Pedido de módulos: cuenta los que salieron en las reparaciones (por modelo), resta lo que hay en Repuestos y arma la lista para el mayorista',
  'test-pagos-dolares.js': '💲 Caja: cargar y MODIFICAR un cobro con varias formas y dólares (billete y transferencia en u$): el efectivo se lleva lo que falta y los u$ van aparte',
  'test-canje-dos.js': '🔄🔄 Caja → Vender equipo: canje por dos usados (cada uno con su IMEI y valor, al stock o a arreglar) y el comprobante con los dos, sin el valor tomado',
  'test-plan-canje.js': '🔄 Plan canje: cotizar el usado, mensaje, cerrar en una transacción (stock + caja, sin vender dos veces), anular, dólar al día y la ganancia solo en modo dueño',
  'test-a5-entra.js': '🖨️ La boleta A5 entra entera en la hoja con cualquier versión de Chrome (el original salía cortado)',
  'test-billetera-extras.js': '👛 Billetera: gastos fijos, me deben / debo, bloqueo con Face ID y "Oye Siri, ¿cuánta plata tengo?"',
  'test-transferencias-billetera.js': '🏦📱 A las 20:00 las transferencias y MercadoPago del día entran solos a la Billetera (sin duplicar)',
  'test-sw-red-primero.js': '🔄 La app trae el código nuevo después de cada deploy (lo guardado solo sin internet)',
  'test-verif-recepcion.js': '✅ Al recibirlo: prende, carga, bandeja SIM… se marcan en el formulario y salen marcados en la hoja',
  'test-boleta-dos-copias.js': '🧾 Boleta de reparación: original para el cliente + copia del local con sus firmas; garantía desde la entrega',
  'test-retiros-caja-dueno.js': '🏧 Los retiros dueño de la caja pasan solos a la Caja Dueño (y a la Billetera)',
  'test-billetera.js':      '👛 Billetera: negocio (Caja Dueño, con lo del cierre) y personal, separados y solo del dueño',
  'test-vendidos-registro.js': '📒 Equipos vendidos: qué se vendió y a quién, buscador (IMEI, cliente), garantía y Excel',
  'test-vs-ayer.js':        'Caja: "vs ayer" contra ayer a la misma hora (no en rojo a la mañana) y el ＋/lupa arriba de la barra en el celu',
  'test-wa-elegir.js':      'Reparaciones: mensajes de WhatsApp precargados con pastillitas (sin cambiar el estado)',
  'test-filtro-digital.js': 'Caja: con "💳 Digital", filtro por MercadoPago, débito, crédito o transferencia',
  'test-reimprimir-venta.js': 'Volver a sacar el comprobante A5 de un equipo vendido (Ventas del día) y botón si el navegador frena la ventana',
  'test-notas-cliente.js':  'Comprobante de venta sin lo interno de las notas (qué se arregló, canje, lote)',
  'test-horario-nuevo.js':  'Horario nuevo (lun-mar 9:30-19:30, mié-sáb 9:30-20): estados, {HORARIO}, cierre por día',
  'test-arreglar-lote.js': '📦 Equipos para arreglar: cargar muchos escaneando el IMEI (cámara, pistola o pegar), modelo solo, sin repetidos, IMEI 2 del doble chip, borrador en el aparato, guardado en tanda, 🛠️ detalle de cada uno al escanear y 🏷️ etiqueta con el detalle',
  'test-costos-faltan.js': '💲 Costos de accesorios rápido (primero los que faltan, % del precio) y ganancia real: un artículo sin costo no cuenta como ganancia entera, y al cargar el costo se corrigen las ventas ya hechas',
  'test-informe-anual.js': '📅 Informe anual del dueño desde la caja (mes por mes, rubros, pagos, gastos, lo más vendido, vendedores, días y horas, conclusiones), guardado en la compu; y 📲 en PDF por Telegram (solo el dueño)',
  'test-imei-equipo.js': '📱 Con el IMEI tipeado o pegado (no solo escaneado) dice qué equipo es, completa marca/modelo y avisa si lo cargado es otro (canje: IMEI ajeno o piezas cambiadas)',
  'test-movimientos-protegidos.js': 'Caja: la lista de movimientos entera (como en la foto de Alan), los números solo en modo dueño',
  'test-rep-fotos.js': '📷 Reparaciones: varias fotos del equipo, desde la compu o con el QR del celu (como en el stock)',
  'test-vender-equipo-lista.js': '📱 Caja → Vender equipo: la lista carga los equipos al abrirse (antes salía vacía) y muestra todos, con foto',
  'test-pagos-varios.js': '💳 Venta de equipo con varias formas de pago (y canje): la principal se lleva lo que falta y todos los totales leen cada parte',
  'test-datos-local.js': '☎️ El teléfono (11 7239-2511), WhatsApp, dirección e Instagram del local son los mismos en toda la app',
  'test-fotos-heic.js': '📷 Fotos HEIC del iPhone: se convierten a JPG para poder subirlas (compu y Android)',
  'test-fotos-motivo.js': '📷 Fotos desde el celu (QR): si no sube, dice por qué (permiso, señal, formato) y con qué cuenta entró',
  'test-vales-imprimir.js': '🖨️ Imprimir vales: hoja A4 con 9 vales de 9,4×6,5cm y su código de barras',
  'test-vales.js': '🎟️ Vales de protector: cada código se canjea una sola vez (cargar, canjear, re-escanear, vencido, inexistente, anulado) y el botón en la barra',
  'test-doble-cobro.js':    'Apretar dos veces el boton de cobrar no cobra dos veces',
  'test-canal-venta.js': '🧑‍💼 Cada venta anota quién vendió (en la compu compartida se toca el nombre) y si fue en el local u online; informe por vendedor y comisión de las online',
  'test-tienda.js': '🛒 Tienda online: carrito, precios del servidor, seña o total, Mercado Pago y lo que pasa al pagarse (stock, caja, Telegram)',
  'test-vercel-funciones.js': '🚦 Que Vercel acepte el deploy: no más de 12 funciones en /api (con 13 dejó de publicar desde el 22/11)',
  'test-control-equipos.js': '✅ Control de stock de equipos: checklist con filtros, escáner, faltantes y resumen',
  'test-precio-cobro.js': '🏷️ El precio que se pone al cobrar queda en la orden, y la lista de costos también completa precios (a mano o trayéndolos de la caja)',
  'test-ingreso-una-vez.js': '🖨️ Un ingreso imprime una etiqueta y una hoja: el segundo toque de Guardar no vuelve a guardar y la impresión automática de la misma orden no sale dos veces',
  'test-orden-perdida.js': '⚠️ Una orden que no llega a la base no queda escondida: Telegram avisa recién cuando se guardó (o que NO se guardó), cartel con Reintentar y no se pierde por el caché',
  'test-marcas.js': '🔤 Una sola forma por marca (Iphone/IPHONE/Apple → iPhone) en filtros, guardado y página; 🔀 panel para publicar o sacar equipos con un interruptor',
  'test-accesorios.js': '🛍️ /accesorios: solo publicados, precio y "hay / últimas unidades" (nada de costo ni stock exacto), búsqueda por modelo y fotos desde el inventario',
  'test-equipos-video.js': '🎬 /equipos: el video del local arriba (4:5, comprimido, mudo y en loop), arranca solo al verse y respeta el ahorro de datos',
  'test-listo-qr.js': '✅ Equipo listo leyendo el QR de la etiqueta: con foto adelante y atrás, con una sola o sin fotos (queda anotado quién)',
  'test-atajos.js': '📲 Accesos directos en el celu: Caja, Nueva reparación y Escanear venta (íconos de iPhone y atajos de Android), y el login vuelve al atajo',
  'test-ingreso-ayudas.js': '✍️ Ingreso: "sa" sugiere Samsung y los modelos de esa marca; precios de reparación del modelo (lista de precios > último cobrado) con aviso de repuesto, y tocándolos se suman a la orden',
  'test-repuestos-modelo.js': '🔩 Al ingresar una reparación, apenas se escribe el modelo muestra los repuestos de ese modelo (stock y precio), sin mezclar parecidos (A54/A5, 13/13 Pro)',
  'test-mostrador-ciego.js': '🙈 Modo mostrador (la cuenta del dueño en la compu del local no muestra la plata sin PIN) y arqueo ciego (el que cuenta no ve lo esperado ni la diferencia)',
  'test-historia-equipo.js': '✨ Historia de WhatsApp de un equipo: la IA ubica los teléfonos, la app ajusta el borde, recorta, tapa el IMEI y arma la historia sin que nada se pise',
  'test-resenas.js': '⭐ QR de reseñas en Google: solo links de Google, el cartel sale con el QR del link guardado, y el link lo cambia solo el dueño',
  'test-importar-historial.js': '📥 Importar la caja vieja de las planillas de Drive (archivo .json): valida, muestra el resumen por mes, no duplica y se puede borrar',
  'test-escaner-etiqueta.js': '📷 El lector de la cámara lee las etiquetas de los equipos (Code 128 finito con el IMEI): recorta la franja del medio justo en las barras',
  'test-etiqueta-equipo.js': '📸 Agregar equipo escaneando la etiqueta: 📷 código de barras → IMEI, y una foto de la etiqueta completa modelo, capacidad, color, batería y grado con IA',
  'test-canje.js': '🔄 Plan canje en la venta de equipo: valor sugerido por el stock, a la caja entra solo la diferencia y el usado entra al stock o a "para arreglar"',
  'test-ventas-meses.js':   'Equipos vendidos mes a mes: si venis para arriba o para abajo',
  'test-equipos-dia.js': '🧾 Ventas del día en la caja, con pestañas (equipos, reparaciones, accesorios, por vendedor), ganancia solo para el dueño; la página entera se desliza',
  'test-stock-escanear.js': '📷 Escanear un celular en el Stock (etiqueta TP#####, código largo o IMEI) con la pistola o la cámara y que aparezca en la lista',
  'test-cliente-dni.js': '🪪 Poner el DNI al tomar un equipo (reparación o venta de celular) y que se carguen nombre y teléfono si el cliente ya vino',
  'test-promos.js': '🏷️ Promos automáticas por categoría (2x1, 3x2, 2 x $tanto, % llevando varias): la caja las aplica sola y el stock baja por todas las unidades',
  'test-precios-historial.js':'La lista de precios sacada de lo que cobraste en cada reparacion',
  'test-cruce-caja.js': '🔀 Cruce caja ↔ reparaciones: cobradas que no figuran entregadas y cobros de Reparación sin orden; se ponen al día con la fecha del cobro',
  'test-etiqueta-qr.js': '📱 QR en la etiqueta de reparación: escaneado con la cámara de otro celu abre la ficha (aunque sea vieja o haya que iniciar sesión)',
  'test-telegram-costos.js': '💲 Reparación lista o entregada sin costo: el bot pregunta por Telegram y la respuesta carga el costo (y corrige la ganancia si ya estaba cobrada)',
  'test-repuesto-al-listo.js': '🔩 Al marcar listo: los repuestos se cargan aunque no hayas entrado a Repuestos, se descuenta el elegido o se anota el costo a mano',
  'test-costos-reparaciones.js': '🔧 Costos de reparaciones en lista (las viejas también) y la ganancia de la caja corregida al cargarlos; cobrar desde la caja ya suma la reparación',
  'test-telegram-gastos.js': '💸 Gastos por Telegram: "gasto 5000 nafta" queda como egreso en la caja (rubro y medio de pago por lo que dice), con deshacer',
  'test-lista-precios.js': '📋 Lista de precios para los estados: todo el stock en una imagen, un renglón por equipo, nuevos aparte y en varias si no entra',
  'test-equipos-arreglar.js': '🔧 Equipos para arreglar: los del local que necesitan un arreglo; listos, pasan al stock con el formulario completo y el costo = compra + arreglo',
  'test-estado-equipos.js': 'Estados de WhatsApp: una imagen por equipo publicado (foto, precio, datos del local) lista para "Mi estado"',
  'test-ingreso-no-se-pierde.js': 'El ingreso de una reparación no se pierde por tocar el fondo: la ✕, Cancelar y Escape preguntan si ya cargaste algo',
  'test-costos-lista.js':   'Cargar costos de equipos y repuestos en una lista: guarda igual que el formulario, solo lo que cambió y solo el dueño',
  'test-etiqueta-libre.js': 'La etiqueta en blanco: escribis lo que quieras y sale',
  'test-impresion-remota.js': 'Imprimir desde otro equipo en la compu de la caja: manda imágenes, una sola vez, sin pedidos viejos',
  'test-pistola.js':        'Pistola lectora desde cualquier pantalla: reconoce el escaneo y abre la caja con el producto cargado',
  'test-factura-venta.js':  'Factura C en la caja: solo cobros digitales, consumidor final o CUIT, ticket con CAE y QR de ARCA, sin facturar',
  'test-arca-emitir.js':    'Factura C en ARCA: numeración sin huecos ni repetidos aunque se corte, rechazos, solo digitales, producción bloqueada',
  'test-lector.js':         'El lector de mano: por que habia que escanear dos veces',
  'test-hoy.js':            'Para hacer hoy (Dashboard): solo lo que hace perder plata o clientes, 5 a la vista, lo que se termina va solo al pedido',
  'test-avisos-secret.js':  'Clave propia del script de Gmail (MercadoPago): sirve solo para push y Telegram, no rompe los crons',
  'test-parte-oficina.js':  'Telegram de las 10:30: solo lo urgente (si no hay nada no manda) y anota solo en el pedido lo que se terminó',
  'test-taller.js':         'Tablero del taller (Dashboard): columnas, quién trabaja, sin montos',
  'test-comision-tarjeta.js': 'Comisión de Getnet: cada cobro con tarjeta guarda lo que te depositan y la ganancia real',
  'test-estado-dia.js':     'El estado de cada dia (hoy lunes, ya abrimos) y a que hora sale',
  'test-costo-reparacion.js':'El costo del repuesto: contra la ganancia de la reparacion, no como egreso de caja',
  'test-arqueo-suma.js':    'Arqueo: escribir la cantidad de billetes suma el total (no solo los botones)',
  'test-sin-cargo.js':      'Sin cargo: el cargador regalado con el equipo va en $0 y se descuenta del stock',
  'test-retiro-con-accesorio.js': 'Retirar una reparación y sumar un vidrio o funda en el mismo cobro',
  'test-movstock.js':       'Movimientos de stock: cada cambio de equipos, repuestos y accesorios queda anotado',
  'test-dash-detalle.js':   'Dashboard: tocar una tarjeta abre los movimientos que forman ese número',
  'test-horas.js':          'Horas del personal: fichar desde el celu, cierre según el día, sin trampas, aviso por Telegram',
  'test-carteles-acc.js':   'Carteles de accesorios: apaisados, tres medidas que se mezclan en la misma hoja',
  'test-carteles.js':       'Carteles de vidriera: A7, 8 por hoja A4, con el recargo de 3 cuotas de la app',
  'test-cola-impresion.js': 'Lo que queda sin imprimir cuando cargas desde el celular',
  'test-gremio.js':         'Equipos de otro taller: misma serie de ordenes, solo la etiqueta',
  'test-etq-al-guardar.js': 'Etiquetas al guardar, desde el formulario de carga de accesorios y repuestos',
  'test-caja-dueno-saldo.js':'El saldo de caja dueno sin leer la coleccion entera cada vez',
  'test-menus.js':          'Que los menus se lean de una mirada y se agrupen igual en todas',
  'test-roturas.js':        'Dar de baja vidrios y accesorios que se rompen, y su informe',
  'test-repu-seleccion.js': 'Seleccionar varios repuestos para imprimir o eliminar en masa',
  'test-carga-repuestos.js':'Cargar repuestos de cero: codigo de barras solo y alta en cadena',
  'test-filtros-reparaciones.js':'Los filtros de Reparaciones quedan como los dejaste',
  'test-instalar.js':       'Ofrecer anclar la app al celular, en el login y en la app',
  'test-permisos.js': 'Permisos de cada empleado: misma lista en pantalla/API/reglas, cada uno frena donde corresponde',
  'test-sena-ingreso.js': 'La seña cobrada al ingresar una reparación entra a la caja, vinculada a la reparación',
  'test-usuarios.js': 'Cuentas de empleado desde la app: solo el dueño, marca rol=empleado, reglas y login con usuario',
  'test-catalogo.js': 'Página pública /equipos desde el stock: nada privado, estados, fotos y formulario',
  'test-ticket-gasto.js': 'Foto del ticket en los gastos: la IA lee productos y total; si no, queda la foto adjunta',
  'test-boleta-wa.js':        'Boleta de reparación: imprimir, descargar o mandar por WhatsApp como imagen',
  'test-wa-app.js':          'WhatsApp: abrir la app de escritorio directo, sin la página de wa.me',
  'test-comprobante-venta.js': 'Comprobante de venta 58mm: número propio, "no válido como factura", imprimir o WhatsApp',
  'test-inv-seleccion.js':    'Accesorios: seleccionar varios para modificar o eliminar en masa',
  'test-orden.js':            'N° de orden: corregirlo al editar y arreglar el contador',
  'test-costos-usd.js':       'Costo de accesorios en dólares y carga de costos en lista',
  'test-qz.js':              'Impresión directa con QZ Tray: cada cosa a su impresora, y el diálogo si falla',
  'test-carga-inventario.js':'Cargar accesorios: costo en $ o u$, alta en cadena y etiquetas de hoy',
  'test-css-orden.js':       'Que el desorden del CSS no crezca: selectores repetidos y reglas tapadas',
  'test-estilo-pantallas.js':'Que las pantallas se vean como el resto de la app (buscadores, colores)',
  'test-pagina-arranca.js':  'Que cada pagina arranque: sus scripts leidos juntos, como el navegador',
  'test-una-sola-copia.js':  'Una sola copia de toast, menu y modo oscuro (y lo borrado sigue borrado)',
  'test-etiquetas-barcode.js': 'Etiquetas con codigo de barras: equipo, articulo y reparacion',
  'test-resumen-telegram.js': 'Resumen de las 19:15 por Telegram: taller, equipos vendidos y plata',
  'test-chequeo.js':         'Chequeo de caja obligatorio: horarios, traba la app y conteo a ciegas',
  'test-roles.js':           'Roles: qué ve un empleado y qué no (pantalla + reglas de Firestore)',
  'test-modo-oscuro.js':     'Modo oscuro: una sola paleta y contraste medido de los textos',
  'test-cobro-escaneo.js':   'Cobrar escaneando: accesorio, repuesto, equipo o boleta',
  'test-mov-form.js':        'Formulario de la caja: categoría obligatoria y sin pasos numerados',
  'test-carrito.js':          'Caja: cobrar reparación y productos juntos, montos separados',
  'test-fases.js':            'Tablero de fases, SLA, avisos push y seguimiento del QR',
  'test-cupo.js':             'Cupo de Firebase: qué colecciones lee la app al abrirse',
  'test-qr.js':               'Generador de QR (incluye un lector que lo decodifica)',
  'test-fase3.js':            'Página pública del cliente y datos que expone',
  'test-venta-a5.js':         'Comprobantes A5: recepción y venta (original + copia)',
  'test-barra.js':            'Barra de pasos en la app y en la página del cliente',
  'test-push-sw.js':          'Notificaciones: cómo las muestra el service worker',
  'test-sync.js':             'Indicador de sincronización',
  'test-repuesto-nombre.js':  'Repuestos en caja: que se vea y se guarde el modelo',
  'test-retiro-dueno.js':     'Retiro dueño: no es gasto, no baja el total del mes',
  'test-api-auth.js':         'Que ninguna función de /api quede abierta a internet',
  'test-costo-opcional.js':   'Entregar una reparación sin que el costo sea obligatorio',
  'test-falla.js':            'La falla que declara el cliente: se guarda y va a la boleta',
  'test-arreglos.js':         'Varias reparaciones por equipo, con precio y tilde de hecha',
  'test-motivo-nova.js':      'Por qué no va: la categoría del cierre y su desglose',
  'test-cross-pagina.js':     'Que una pantalla no llame a algo que su página no carga',
  'test-repwiz.js':           'Los 3 pasos del ingreso: que no se pierda ningún campo',
  'test-venta-comprador.js':  'Datos del comprador en el comprobante de venta de equipos',
  'test-card-chips.js':       'Botones de la card: cuáles salen en cada estado',
  'test-avisos.js':           'Campanita de novedades: agrupado, globito y cupo',
  'test-stats-periodo.js':    'Estadisticas por periodo a medida (y su costo de cupo)',
  'test-arca.js':             'Conexion con ARCA: firma, entornos y que la fase 1 no emita',
  'test-mp-mail.js':          'Filtro de mails de MercadoPago (script de Gmail)',
  'test-wa-plantillas.js':    'Mensajes de WhatsApp por fase y su editor en la ficha',
  'test-venta-articulos.js':'Sumar un articulo a la venta de un equipo o al cobro de una reparacion',
  'test-venta-caja.js':       'Vender un equipo desde la caja y su comprobante A5',
  'test-entrega.js':          '"¿Se lleva el equipo?": el cartel al cobrar y al pasar a Listo',
  'test-dolar-bar.js':        'Barra del dólar en la caja: compra, venta y con qué convierte',
  'test-imei.js':             'Validación de IMEI: 15 dígitos y verificador Luhn',
  'test-lista-equipos.js':    'Lista de equipos para WhatsApp desde el stock filtrado',
  'test-buscar-ventas.js':    'Buscador de ventas: acentos, monto, fecha y filtro por tipo',
  'test-buscar-orden.js':     'Buscar una reparación por número de orden al cobrar',
  'test-caja-auditoria.js':   'Auditoría de la caja: desglose del día y borrado de movimientos',
  'test-reparaciones-estados.js': 'Reparaciones: card = ficha, cobro del saldo, garantía y equipos viejos abiertos',
  'test-demorados.js':       'Demorados: una sola cuenta en lista, card, inicio y estadísticas',
  'test-escaner-lectura.js': 'Que el lector LEA un código de barras de verdad (ZXing real)',
  'test-etiquetas.js':       'Etiquetas de equipos: hoja A4 con precio y QR del IMEI',
  'test-lote.js':            'Ingreso por lote: escanear varios, borrador y guardado en bloque',
  'test-modelo-imei.js':     'Qué equipo es, a partir del IMEI (historial propio + tabla TAC)',
  'test-imei-camara.js':     'Leer el IMEI con la cámara sin cargar el código equivocado',
  'test-escaner.js':         'Leer códigos de barras con la cámara y cargar al inventario',
  'test-sin-cupo.js':        'Ingresar un equipo aunque Firebase no conteste (cupo agotado)',
  'test-stock-vendidos.js':  'Stock en dos partes: lo del local en vivo, lo vendido on-demand',
  'test-planes.js':           'Planes de ahorro, reservas y que la seña no se cuente dos veces',
};

const archivos = fs.readdirSync(__dirname)
  .filter(f => f.startsWith('test-') && f.endsWith('.js'))
  .sort();

// De a varias a la vez (cada prueba es un proceso aparte y no comparte nada):
// lo mismo en la tercera parte del tiempo. La salida sale igual, en orden.
const { execFile } = require('child_process');
const A_LA_VEZ = Math.max(1, Math.min(4, require('os').cpus().length));
const t0 = Date.now();

const correr = f => new Promise(res => execFile(process.execPath, [path.join(__dirname, f)],
  { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 }, (e, out, err) => res({ f, mal: !!e, out: out || '', err: err || '' })));

(async () => {
  const listas = new Array(archivos.length);
  let i = 0;
  await Promise.all(Array.from({ length: A_LA_VEZ }, async () => {
    while (i < archivos.length) { const n = i++; listas[n] = await correr(archivos[n]); }
  }));
  const fallaron = [];
  for (const { f, mal, out, err } of listas) {
    const desc = QUE_CUBRE[f] || '';
    console.log(`\n── ${f}${desc ? '  ·  ' + desc : ''}`);
    if (!mal) { console.log(`   ✅ ${(out.match(/^ {2}OK/gm) || []).length} chequeos`); continue; }
    fallaron.push(f);
    // Mostrar solo lo que falló, no las 40 líneas que pasaron
    console.log('   ❌ FALLÓ');
    (out + err).split('\n').filter(l => /FAIL|Error|error:/.test(l)).slice(0, 12).forEach(l => console.log('      ' + l.trim()));
  }
  const seg = ((Date.now() - t0) / 1000).toFixed(1);
  console.log('\n' + '─'.repeat(60));
  if (fallaron.length) {
    console.log(`❌ ${fallaron.length} de ${archivos.length} fallaron: ${fallaron.join(', ')}`);
    console.log('   NO pushear hasta arreglarlo (el push deploya a producción).');
    process.exit(1);
  }
  console.log(`✅ Las ${archivos.length} pruebas pasaron  ·  ${seg}s`);
})();
