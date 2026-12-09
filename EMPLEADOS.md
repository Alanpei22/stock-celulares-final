# Cuentas de empleado

Cada empleado entra con **su** cuenta desde su celular. Así queda registrado
quién cargó cada venta y cada reparación, y se le puede sacar el acceso a uno
solo sin tocar el resto.

## Qué puede hacer cada uno — 🔐 Permisos

En **👥 Empleados**, cada empleado tiene su botón **🔐**: casillas con lo que
puede hacer (usar la caja, cargar gastos, ver la plata del día, abrir/cerrar la
caja, reportes, equipos, reparaciones, accesorios, borrar). Al crear uno nuevo
también se eligen. Los cambios le llegan la próxima vez que abre la app.

Un empleado al que nunca se le tocaron los permisos tiene los de siempre (la
tabla de abajo). La lista vive en `roles.js` (`TP_PERMISOS`), en
`api/usuarios.js` y en `firestore.rules`; `tests/test-permisos.js` controla que
digan lo mismo. La plata del día, los cierres, la caja y borrar los frenan
también las reglas de Firebase, no solo la pantalla.

## Qué ve un empleado (permisos de siempre)

| Puede | No puede |
|---|---|
| Tomar reparaciones y cambiarles el estado | Ver el efectivo en caja y el neto del día |
| Ingresar equipos al stock (uno o por lote) | Ver apertura, ingresos, egresos, desglose |
| Cargar ventas y gastos en la caja | Abrir el reporte del día ni el cierre |
| Cargar productos al inventario | Hacer el arqueo ni el cierre de turno |
| Ver la lista de movimientos del día (sin los montos) | Ver otros días |
| Ver y corregir lo que anotó él mismo | Ver los montos de los movimientos (permiso aparte) |
| Hacer el chequeo de caja obligatorio | Ver cuánto tenía que haber (cuenta a ciegas) |
| | Configurar o saltear el chequeo |
| Corregir un movimiento que cargó mal | **Borrar** movimientos, equipos o reparaciones |
| | Ver el Dashboard, Estadísticas ni Configuración |
| | Entrar en modo dueño (ver costos y ganancias) |

Desde el 09/12 la lista de movimientos del día se ve como siempre (qué se
vendió, a qué hora, con qué medio, y las «Ventas del día»), pero **sin la
plata**: cada monto sale «$ •••». Con el permiso «Ver los montos de los
movimientos» (👥 Empleados → 🔐) o el PIN del dueño se ve todo. El detalle de
un movimiento (que muestra el monto para editarlo) cada uno lo abre solo para
lo que anotó él. Es de pantalla: la cuenta igual lee la caja (la necesita para
cobrar y cerrar). (Del 06/12 al 09/12 la lista estaba escondida entera y había
un buscador «¿Ya está anotado?»; Alan prefirió volver a la vista de antes.)

## Agregar un empleado — desde la app

**☰ (Inicio o Stock) → 👥 Empleados** (solo el dueño, pide el PIN).

1. Nombre, usuario (ej: `nacho`) y una contraseña provisoria (el 🎲 sugiere una).
2. **Crear cuenta** → aparecen los datos para pasarle, con botón de WhatsApp.
3. El empleado entra en `login.html` con **usuario y contraseña** (no necesita mail).

Desde la misma pantalla: 🔑 cambiar la contraseña, ✏️ el nombre (es el que
firma las ventas y reparaciones) y ⛔ **Desactivar** (no entra más; la sesión
que tenga abierta se corta en menos de una hora). Lo que cargó queda igual.

### Cómo funciona por adentro
La cuenta se crea en `/api/usuarios` (solo el dueño puede llamarlo) con la
marca `rol: 'empleado'` (custom claim de Firebase Auth). Esa marca solo la
puede poner el servidor, con la clave de administrador: registrarse en Firebase
no alcanza. `firestore.rules`, `storage.rules` y `/api` aceptan esa marca, así
que **sumar un empleado ya no es tocar código ni publicar reglas**.

### Una sola vez: publicar las reglas
Las reglas que aceptan la marca hay que publicarlas una vez (no viajan con el
git push):

```bash
firebase deploy --only firestore:rules,storage --project stockcelustech
```

O a mano: copiar `firestore.rules` en
https://console.firebase.google.com/project/stockcelustech/firestore/rules y
`storage.rules` en
https://console.firebase.google.com/project/stockcelustech/storage/rules →
*Publicar* en cada una.

## Sacarle el acceso a alguien

👥 Empleados → ⛔ Desactivar. Si no tenés la app a mano: Firebase Console →
Authentication → deshabilitar la cuenta.

## Cargado a mano (la forma vieja)

Sigue andando para cuentas que ya existían: anotar el UID en `roles.js`
(`TP_USUARIOS`), `firestore.rules` (`esEmpleado`) y `api/_auth.js`
(`EMPLEADOS`), y publicar las reglas. `tests/test-roles.js` controla que las
tres listas coincidan.

## Lo que NO es esto

Esconder un botón no protege nada: cualquiera con la consola del navegador
abierta puede llamar a la función. Lo que decide es `firestore.rules`. Por eso
la plata del día (arqueos, cierres, turnos, caja del dueño) y el PIN de dueño
están cerrados **ahí**, no solo en la pantalla.

## ⏰ Horas del personal (fichar)

- Cada empleado ficha **con su celu**: escanea el QR pegado en el local
  (`fichar.html`) y toca Entrada o Salida. No hace falta prender la compu.
- La hora la pone Firebase (las reglas exigen `ts == request.time`), no el
  celu. Se guarda dónde estaba el celu: si fichó lejos del local se marca ⚠️.
- El local cierra lunes y martes a las 19:30 y de miércoles a sábado a las
  20 (desde el 08/12/2026): después no cuenta, y una entrada sin salida se
  cuenta hasta el cierre de ese día. Media hora después del cierre llega por
  Telegram quién no fichó la
  salida (`api/cron-cierre-pendiente.js` con `{ fichadas: true }`).
- El dueño ve y corrige todo en ☰ → 👥 Empleados → ⏰ Horas del personal.
  Ahí se imprime el QR y se fija la ubicación del local (una vez, desde el
  celu, parado en el local).
