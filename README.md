# SaveRail

Ahorro por día de cobro. Una herramienta gratuita de Yediel Cojuc para calcular cuánto apartar después de gastos, compromisos y margen de efectivo. Funciona sin registro, bancos ni transferencias.

Vista de escritorio · Android emulado · iPhone emulado · [Ficha EN, ES y FR](catalog.json)

## Integración estática

El proyecto usa React, TypeScript y Vite. Se probó con Node 22.21.1 y npm 11.7.0. `npm ci` instala las versiones de `package-lock.json`. `npm run build` genera `dist/` con el HTML, estilos, fuentes, JavaScript, iconos, tres manifiestos y `sw.js`. La compilación incluye la comprobación de tipos.

La ruta predeterminada es `/herramientas/saverail/`. Para otra ruta, define `SAVERAIL_BASE` con barras al inicio y al final tanto al compilar como al abrir la vista previa. La base define el id, el inicio y el alcance de instalación. Los tres idiomas comparten el id.

Para integrarla en el portafolio, el contenido de `dist/` corresponde a esa ruta en HTTPS. Deben servirse los archivos estáticos con sus tipos MIME y sin redirigir `sw.js` ni los manifiestos al HTML del portafolio. Conviene revalidar `sw.js` e `index.html` y publicar el conjunto de archivos en una sola operación. La app no requiere un proyecto de hosting ni servicios externos.

## Cálculo y privacidad

- La sesión empieza con datos ficticios. Se puede editar el ejemplo, empezar de cero o borrar el plan. La selección de idioma se guarda en `saverail.language`. El navegador elige primero el idioma guardado, luego la primera preferencia compatible y, en su defecto, `en-CA`.
- El presupuesto es mensual. Se restan gastos esenciales, compromisos y el margen que debe quedar intacto. La aportación se prorratea entre las fechas de cobro reales del mes completo, incluso si el primer cobro proyectado llega a mitad de mes. Se redondea hacia abajo y queda limitada por el efectivo de ese cobro y las metas pendientes.
- El ejemplo usa dos cobros al mes, el día 15 y el último día. Los porcentajes de ejemplo son 30, 60 y 90. Se pueden editar e incluir una pausa hasta una fecha inclusive o un aumento a partir de otra. En los meses cortos se ajusta el día al cierre del mes. Para dos pagos distintos en todos los febreros, el primero se elige entre el 1 y el 27.
- El saldo asignado se toma antes de repartir el ahorro libre. Si el colchón forma parte del fondo, ambos muestran el avance del mismo saldo. Se ingresa cada cantidad una sola vez. Las proyecciones suponen presupuesto constante, sin rendimientos ni movimientos bancarios.
- El catálogo sin conexión usa [SIX, lista uno de ISO 4217](https://www.six-group.com/dam/download/financial-information/data-center/iso-currrency/lists/list-one.xml) del 17 de septiembre de 2026. Incluye 155 códigos con unidades menores numéricas y sin la marca de fondos. Los nombres localizados se incluyen en [el catálogo versionado](src/iso4217.json). Los montos se calculan en unidades menores con `bigint`. La conversión manual redondea al entero más cercano en las nuevas unidades, con empates hacia arriba.

## Aportaciones y calendario

Elige un cobro con aportación sugerida y pulsa **Guardar mi próxima aportación**. Puedes programarla, posponerla, saltarla o marcarla como hecha indicando el monto real y la fecha. **Mis registros** conserva la sugerencia inicial y permite corregir la entrada del mismo cobro. La fecha original y la moneda identifican el registro, incluso al cambiar de escenario o posponerlo. El historial no mueve dinero. El plan inicial sigue intacto hasta que se acepta un ajuste.

Los registros se pierden al recargar o cerrar la app, salvo que actives **Conservar todos mis registros en este dispositivo**. La opción guarda fechas, importes, moneda, estado y ajustes del recordatorio en `saverail.records.v1` del navegador. Desactivarla borra la copia local y conserva la sesión en memoria. **Borrar todos los registros** elimina ambas copias y deja intactos el plan y los demás ajustes.

**Descargar para mi calendario** crea un archivo de calendario para un solo evento. Ábrelo y confirma el evento en tu calendario. Comprueba allí el aviso, ya que el calendario puede omitir alarmas importadas. Los cambios y borrados en SaveRail no se sincronizan con copias ya importadas.

- El archivo `.ics` contiene un título neutro, el instante en UTC, la hora y zona elegidas, la URL de la app sin parámetros y, si se solicita, una [alarma de pantalla con anticipación](https://www.rfc-editor.org/rfc/rfc5545.html#section-3.6.6). Omite montos y metas. Una hora local ambigua o inexistente requiere elegir otra hora.
- **Exportar calendario** permite elegir explícitamente varias fechas y un horario común. Excluye aportaciones hechas y omitidas, respeta las fechas pospuestas y evita eventos duplicados dentro del archivo.
- **Descargar tabla** produce un CSV de la proyección con fechas ISO, moneda, ahorro y efectivo libre. Los montos llevan punto decimal y se escriben sin separadores de miles.

La [nota para un futuro piloto de Web Push](WEB_PUSH.md) es independiente de la app. Esta versión no solicita permisos de notificación.

## Replanificar

Abre **Replanificar** desde el calendario o desde el historial tras registrar una omisión o una aportación parcial. Selecciona la meta y revisa el ingreso neto mensual y la fecha. Si la meta no tiene fecha se usa la estimación anterior como referencia editable. Sin una estimación posible, se puede indicar una fecha para comparar.

- **Mover la fecha** mantiene el ritmo del escenario y calcula cuándo se completaría la meta.
- **Repartir el faltante** distribuye la brecha entre los cobros pendientes hasta la fecha indicada. Respeta las pausas, el orden de las metas y el dinero libre de cada cobro después de reservar el margen. Los centavos sobrantes se reparten en unidades menores.
- **Reducir el objetivo** calcula cuánto se podría reunir para esa fecha. No reduce el colchón inicial ni el fondo de emergencia por debajo de tres meses.

La vista previa muestra el aporte y el efectivo libre del siguiente cobro. Despliega **Próximos cobros** para revisar el detalle por mes. Solo se aplican opciones viables. La proyección ajustada cuenta una vez el dinero ya aportado en los cobros del plan y su moneda. Evita anotarlo también en los saldos iniciales. Al corregir un registro, la proyección ajustada vuelve a calcularse. **Volver al plan original** conserva los registros.

## Respaldo y restauración

Desde el pie de página puedes elegir presupuesto y calendario, metas y registros individuales. El plan anterior al ajuste se incluye al seleccionar juntos presupuesto y metas. Para reproducir la proyección completa, incluye también los registros que la sustentan. El archivo se crea solo al pedir la descarga. No contiene preferencias de guardado local.

El contenedor `SaveRail.saverail` versión 1 usa Web Crypto. Cada archivo lleva una sal aleatoria de 16 bytes y un vector aleatorio de 12 bytes. La clave se deriva con [PBKDF2-HMAC-SHA256 y 600 000 iteraciones](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#pbkdf2). [AES-GCM](https://developer.mozilla.org/en-US/docs/Web/API/AesGcmParams) usa una clave de 256 bits y autentica la cabecera junto con el contenido. La contraseña no se almacena ni se puede recuperar. Usa una frase larga y única.

La restauración valida el archivo y muestra un resumen antes de reemplazar las secciones incluidas. Los registros del archivo sustituyen el historial completo si se incluyeron. El presupuesto y las metas deben restaurarse juntos para cambiar la moneda. Los registros en monedas diferentes permanecen separados. La app conserva la preferencia de almacenamiento del navegador actual. Estas operaciones funcionan sin red tras preparar la app en HTTPS o localhost.

## Instalación y actualizaciones

La preparación sin red termina cuando se activa el service worker de la ruta. El diálogo de instalación muestra el estado. Android ofrece el instalador cuando el navegador lo habilita. En Safari del iPhone se usa Compartir → Agregar a pantalla de inicio.

Cada compilación calcula una versión a partir del contenido de los archivos. La app busca cambios al arrancar, al volver al primer plano, al recuperar conexión y en sesiones prolongadas. Una actualización preparada espera la acción **Recargar** mientras la versión anterior está abierta. Esa recarga pasa el plan en memoria una sola vez mediante un canal con el worker. Una recarga manual empieza una sesión nueva. Si el sistema detiene el worker durante el traspaso, el plan en memoria puede perderse y la app lo indica. El service worker solo almacena recursos estáticos en caché.

## Verificación

`npm run lint`, `npm run typecheck`, `npm test` y `npm run build` cubren análisis estático, tipos, pruebas unitarias y compilación. `npm run dev` sirve el código en desarrollo. Para probar la PWA se usa el build con `npm run preview`.

Con Chromium y WebKit de Playwright instalados, `npm run test:ui` y `npm run test:pwa` verifican la vista previa. `PREVIEW_URL` permite indicar una URL distinta. `npm run test:update` sirve dos revisiones locales de la compilación en un puerto efímero para verificar el aviso, la activación y la continuidad del plan. La emulación no acredita instalación en dispositivos físicos.

`npm run test:contributions` comprueba el registro, las descargas, el cambio de zona horaria, el fin de febrero, el consentimiento y el borrado sin conexión en los tres idiomas. `npm run test:guide` verifica que la guía conserve el plan.

`npm run test:recovery` prueba la replanificación y el respaldo sin conexión con datos ficticios, verifica el historial y el calendario y genera capturas para integración.
