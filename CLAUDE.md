# TechPoint — app del local (stock, reparaciones, caja)

Local de reparación y venta de celulares en Caseros (Buenos Aires). El dueño es
Alan. Hablale en **español rioplatense**, claro y sin jerga técnica: es el que
usa la app en el mostrador, no un programador.

## Cómo trabajamos (reglas fijas)

- **Todo cambio terminado va a `main`** con `git push origin HEAD:main`. Vercel
  deploya `main` solo, en un par de minutos.
- **En cada cambio, subí la versión del service worker** en `sw.js`
  (`const CACHE = 'cel-vNNN'`, +1). Si no, los celulares siguen con lo viejo:
  si la versión publicada es la misma, el JS y el CSS salen del caché sin
  preguntar archivo por archivo (`mismaVersion`, 30/12/2026).
  Igual, después de un deploy hay que hacer Ctrl+Shift+R (JS y CSS se sirven
  del caché y se actualizan atrás).
- **Antes de subir: `npm test`, y tiene que dar TODO verde.** (Hasta el 03/12
  fallaban siempre `test-arca.js` y `test-stats-periodo.js`; ya no: la de
  estadísticas fija la hora de Argentina.) Cualquier falla se arregla antes de
  pushear (mirá la línea de resumen, no solo el final de la salida).
- Las pruebas corren de a 4 a la vez: no pueden compartir archivos ni puertos.
- Tests nuevos: se registran en `tests/run.js`, en el objeto `QUE_CUBRE`
  (agregar la línea justo después de `const QUE_CUBRE = {`). Usan `vm` con
  DOM y Firestore de mentira; mirá los que ya existen como modelo.
- Commits en español, explicando el porqué. Comentarios en el código también
  en español y con el porqué ("antes pasaba X, por eso Y").
- Al terminar, contale qué cambió en criollo, cómo probarlo y qué NO se probó
  de verdad (impresora, Firebase real, etc.).

## Stack

- **Sin framework**: HTML + CSS + JS puro (PWA). Páginas: `index.html` (stock,
  reparaciones, repuestos, inicio), `caja.html`, `login.html`, `equipos.html`
  (catálogo público), `fotos-celu.html`, `estado.html` (seguimiento público).
- **Firebase** (proyecto `stockcelustech`): Firestore (SDK compat,
  `db.collection(...)`), Auth (mail+contraseña), Storage (fotos de equipos).
- **Vercel**: estático + funciones en `/api` (node con `firebase-admin`, o
  edge). Auth de las funciones: `exigirSesion` (`api/_auth.js`) o
  `corteSiNoAutorizadoEdge` (`api/_auth-edge.js`). `/api/equipos` es pública a
  propósito (solo lectura, lista blanca de campos).
- Env vars en Vercel: `FIREBASE_SERVICE_ACCOUNT`, `ANTHROPIC_API_KEY`,
  `QZ_PRIVATE_KEY`, `CRON_SECRET`, Telegram, push. Nunca claves en el repo.
- **Tareas programadas: las disparan la app y Vercel, no GitHub.** Los workflows con
  `schedule` corren solo desde la rama por defecto del repo, que es `main2`
  (la app vieja): nunca corrieron (se vio el 28/12/2026). Por eso `pulso.js`
  (cualquier equipo con la app abierta, cada 10 min) llama a
  `/api/cron?tarea=pulso` y `api/_pulso.js` decide qué toca (`TAREAS_DIA`),
  una vez por día (`config/tareas`). Para lo que cae con el local cerrado
  (caja sin cerrar 20:15, salidas sin fichar 20:30…), `vercel.json` → `crons`
  llama a lo mismo a las 11, 21 y 22 hs. Plan gratis: cada cron, como mucho
  una vez por día y con una hora de margen (más seguido = Vercel rechaza el
  deploy). Una tarea nueva va en `TAREAS_DIA` y en `PULSO_TAREAS` (`pulso.js`).
- **Copias de seguridad** (`api/_cron-backup.js`, a Storage `copias/`): diaria
  y completa por partes. Se ven y se bajan en Stock → menú → 🛟.
- **Un archivo de `/api` traído con `import()` y usado por su `default` va con
  `principal(mod)`** (`api/_auth.js`), nunca `mod.default(...)`: publicado en
  Vercel eso explota aunque acá ande. Por eso ninguna tarea de `/api/cron` corrió
  del 25/11/2026 al 01/01/2027. Después de tocar `/api`, probar la dirección
  publicada: sin clave tiene que dar 401, no 500.
- **Máximo 12 funciones en `/api`** (plan gratis de Vercel). Con 13 Vercel
  rechaza el deploy entero y no se publica nada (pasó del 22/11 al 25/11).
  Un archivo que empieza con `_` no cuenta: las tareas de los crons van en
  `api/_cron-*.js` detrás de `api/cron.js?tarea=`, y `/api/accesorios` sale de
  `api/equipos.js`. Lo vigila `tests/test-vercel-funciones.js`.

## El logo (marca/logo-techpoint.png)

- **Cuando Alan dice "el logo", es SIEMPRE `marca/logo-techpoint.png`**: el
  celular retro con gorra roja, zapatillas rojas y herramientas, "TECHPOINT"
  en amarillo arriba y "Servicio técnico de celulares" en letra manuscrita.
  PNG 750×750 con fondo transparente. Se usa tal cual, sin redibujarlo.
  (Alan, 06/12: "siempre que te hable de logo, va a ser ese".)
- Colores que lo acompañan: violeta `#3a1e4a`, amarillo `#f7c641`, rojo
  `#e14b3b`, lila `#8e6bb5`, fondo crema `#fff4e0`. Letras: Titan One (los
  títulos, amarillo con contorno y sombra violeta) y Kaushan Script (frases).
- Las mascotas `marca/mascota-*.svg` (celular azul/blanco, estilo cartel
  negro) son otra propuesta: no son "el logo".
- Placas para redes (horarios, avisos): `marca/plantilla-horario.html`,
  vertical 1080×1920 (`class="v"`) y cuadrada 1080×1080 (`class="c"`);
  reemplazar `LOGO` por el PNG en base64 y sacar la captura con Playwright.
  La vertical es para el **estado de WhatsApp**: arriba (~250px) y abajo
  (~280px) WhatsApp pone el nombre y el "Responder", ahí no va nada importante.

## La Billetera (billetera.html + billetera.js)

- **Cuando Alan dice "la billetera", es SIEMPRE esta webapp** (Alan, 11/12:
  "cuando quiera modificar esto, le vamos a decir LA BILLETERA"). Link:
  `/billetera.html`. Solo la ve el dueño.
- Dos carteras: **🏪 Negocio** = la misma Caja Dueño del local (no una copia:
  `caja_dueno_movimientos` sin campo `billetera` + saldo en
  `config/cajaDuenoSaldo`) y **🏠 Personal** (misma colección con
  `billetera: 'personal'`). "➡️ Pasar a Personal" saca de una y pone en la otra.
- Entra solo en Negocio: lo que se lleva al cerrar la caja, transferencias/MP
  del día y los 🏧 Retiro dueño (conciliados desde la caja del día,
  `cdSincronizarRetiros` en `caja_extra.js`, desde el 11/12/2026).
- 🎤 Dictar y 📷 Boleta / factura: la IA (`api/ai.js`, `billeteraDictado` y
  `billeteraComprobante`) propone, nada se guarda sin tocar "Anotar". Las
  boletas van en la misma colección con `billetera: 'adjunto'` (no en Storage).
- Todo lo que tenga campo `billetera` queda afuera de la Caja Dueño y del
  informe financiero. Pruebas: `test-billetera.js`, `test-retiros-caja-dueno.js`.

## La página le avisa a la app (pagina-pedidos.js, desde el 01/01/2027)

- `/equipos` manda por `/api/tienda?accion=web-…` (`api/_web.js`, pública, con
  tope por día y por conexión): 🔔 "Avisame cuando entre", 🔁 "Cotizar mi
  usado" (con fotos) y 👀 qué se mira y se busca. En la página: `equipos-web.js`.
- En la app: Stock → menú → 🌐 Página de equipos → 🔔 Pedidos de la página, y
  en "Para hacer hoy". `pwModelo`/`pwCoincide` cruzan lo que escribió el cliente
  con el stock: ante la duda NO avisan (un 13 no es un 13 Pro).
- Colecciones: `web_pedidos`, `web_fotos` (60 días, afuera de la copia de
  seguridad), `web_stats` (un documento por día), `web_limites`. Las cubre la
  regla general de Firestore: no hubo que publicar reglas.
- Nombre y teléfono del cliente: nunca a Telegram, a la consola ni a la actividad.
- Los aparatos del local (`deviceId` en localStorage) no cuentan como visita.

## Avisos al dueño: WhatsApp casero, Telegram de respaldo (desde el 01/01/2027)

- **Todo aviso al dueño sale por `avisarDueno(db, html)`** (`api/_avisar.js`),
  nunca con un fetch propio a Telegram. Con el bot andando va por WhatsApp; si
  la compu no da señales hace 6 minutos, por Telegram en el momento y además
  queda en la cola. Desde la app sigue siendo `tgNotify()`.
- El bot (`wa-bot/`) corre en la compu del local con un **chip aparte** (Alan
  eligió el "casero": WhatsApp puede bloquear ese número, por eso nunca el del
  local). Usa Baileys, le escribe solo al dueño y recién después de que él
  escribió. `vigia.mjs` lo mantiene andando y baja `bot.mjs` nuevo en cada
  arranque: cambiarlo acá alcanza. Si cambian las librerías, hay que reinstalar.
- Habla con la app por `/api/telegram-webhook?canal=wa` (`api/_wa-bot.js`) con su
  clave. Las respuestas ("caja", "stock…", "gasto…") son las mismas que las de
  Telegram: `responder()` en `telegram-webhook.js`.
- El estado vive en `backups/waBot` (+ subcolección `cola`), NO en `config`: ahí
  escriben los empleados, y con cambiar el teléfono les llegaría la plata.
- Pantalla: `wa-avisos.js` (Stock → menú → Estadísticas, costos…, e Inicio → ⋮).

## Plan canje (canje.html)

- Hay DOS canjes: `canje.js` es el de adentro de la venta de equipo (Stock y
  Caja, desde el 17/11). La página **Plan canje** (botón Canje de la barra) es
  aparte: `canje.html` + `canje-pagina.js` + `canje.css`. Las cuentas están
  SOLO en `canje-calc.js` (`cotizarCanje`), que no se toca sin la tabla de
  `tests/canje.test.js`.
- Lista de precios en `config/canjePrecios` (la importa el dueño desde la app;
  los costos NO van al repo). Cotizaciones y canjes en `canjes/{id}`.
- Cerrar = una transacción: equipo vendido + usado al stock (con `origen:
  'canje'`, la espera de días y el bloque `canje` de canje.js) + canje cerrado
  + diferencia a la caja. Anular (modo dueño) lo revierte.
- `dolar.js` (blue venta + $10, se actualiza solo) y `owner-mode.js` (PIN de
  dueño) son compartidos entre index.html y canje.html.
- Tabla con la lista real: `node tests/canje.test.js ruta/al/precios.json`.

## Cosas que no son obvias

- **Precio de una venta de equipo**: usar SIEMPRE `precioCobrado(p)` (utils.js),
  no `p.precio` (ese es el de lista). La fecha es `fecha_venta`; `fechaVenta`
  es un error viejo del carrito (`fechaVendido(p)` lee las dos).
- **Plan en cuotas** (`modalidad: 'llevaYa'`): se guarda en una transacción y se
  deshace con "Anular el plan" (`plan-anular.js`), nunca borrando el cobro.
- **Semáforo de la impresora** (`impresora-semaforo.js`): la compu de la caja
  escribe `latido` y `qz` en `config/impresoraRemota` cada 5 minutos.
- **Chequeo de caja** (`chequeo.js`, `config/chequeoCaja`): los horarios los
  cambia el dueño en la app (Arqueo y chequeos → ⏰), no van en el código. Pide
  solo el último horario que pasó. Si al contar
  hay `maximo` o más (100.000 si no se configuró), el 🏧 retiro
  (`retiro-caja.js`, categoría "Retiro dueño") es OBLIGATORIO: billetes de
  $10.000 y $20.000 hasta que quede menos; los chicos no se tocan nunca. Eso
  traba el aparato (`chqRetiro` en localStorage) y lo anota el que contó, sin PIN.
  Mientras está trabado escucha su documento: si cuenta otro aparato, se
  destraba solo. Con la caja sin abrir, el conteo queda como apertura.
  Si no coincide (más de $500) pide contar otra vez, UNA sola vez, sin decir
  cuánto ni si falta o sobra (es a ciegas); el dueño ve los dos conteos. Si
  falta plata, el Telegram empieza con "🚨 FALTAN $X" (`api/chequeo-aviso.js`).
- **Buscador de la venta** (`venta-rapida.js`): arranca con una copia liviana de
  accesorios y repuestos guardada en el aparato y se corrige al llegar la
  lista. En la venta usar `_ventaProductos()` / `_ventaRepuestos()`; para
  editar o ajustar, siempre `PRODUCTOS`.
- **Incidentes** (`incidentes.js`): viven en `caja_dueno_movimientos` con
  `billetera: 'incidente'` (colección solo del dueño); pide PIN.

- **Las reglas de Firebase NO viajan con el push.** Si cambiás
  `firestore.rules` o `storage.rules`, hay que publicarlas en la consola de
  Firebase (o `firebase deploy --only firestore:rules,storage`). Avisale.
- **Roles**: dueño (UID fijo en `roles.js`, `firestore.rules`, `api/_auth.js`)
  y empleados. Los empleados se crean desde la app (👥 Empleados →
  `api/usuarios.js`) con la marca `rol: 'empleado'` en la cuenta; entran con
  usuario corto (`nacho` = `nacho@techpoint.local`). Esconder un botón no
  protege: lo que frena son las reglas. Ver `EMPLEADOS.md`.
- **Permisos por empleado** (`TP_PERMISOS` en `roles.js`): `tpPuede(p)` /
  `tpFrenar(p, 'qué')` en el código y `.req-<permiso>` en el HTML. La misma
  lista en `api/usuarios.js` y en `firestore.rules` (`permisos()`, `puede()`).
- **Impresión**: QZ Tray imprime directo (`qz-print.js`, firma en
  `api/qz-sign.js`); si no está, sale el diálogo de Chrome. Sin QZ, la ventana
  de impresión tiene que abrirse EN el toque: si se espera algo (Firestore)
  antes, Chrome la bloquea → usar `_imprimirDespuesDe` en `print.js`.
- **Etiquetadora XPrinter, rollo 40×30, 203 dpi.** Las barras (Code 128,
  `barcode.js`) van en puntos enteros de la impresora (2 puntos = 0,25mm
  mínimo). Códigos que no entran (~8 caracteres con letras) usan un código
  corto `codigoCorto` (TP#####); la caja busca por los dos.
- **Ticket de venta**: rollo de 58mm (`comprobante-venta.js`).
- **Caja**: movimientos en `caja_movimientos`. Las señas de reparación van
  vinculadas (`repairId`, `esSena`): el cobro final descuenta lo pagado y
  borrar el movimiento revierte la seña.
- **Catálogo público** `/equipos`: sale del `stock` (los que tienen
  `publicar: true`); vendido = "Sin stock" 30 días y después desaparece.
- **Fotos**: `fotos-subir.js` (compu y celu), 1000px, WebP/JPG, a Storage.
- **Cupo gratis de Firestore** (50.000 lecturas/día): evitar lecturas por
  visita o por render; preferir caché y listeners ya abiertos.
- WhatsApp: `waAbrir(url)` en `utils.js` (abre la app de escritorio).
- IA: `api/ai.js` (edge, Claude). Lee tickets de gastos (`ticket-gasto.js`).

## Probar en la compu

- Abrir la app local: `npx serve .` (o `python -m http.server`) y entrar a
  `http://localhost:3000/index.html`. Las funciones de `/api` solo andan con
  `vercel dev` o en el deploy.
- Para algo visual o de impresión, Playwright está disponible para sacar
  capturas; pero lo que manda es probarlo en el local con la impresora real.
