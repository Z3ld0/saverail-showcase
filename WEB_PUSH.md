# Web Push para SaveRail

**Estado al 15 de diciembre de 2026.** Este piloto es una propuesta. SaveRail sigue siendo una app estática. No se habilitó Web Push, no se creó un servidor ni se hicieron pruebas en teléfonos físicos.

## Plataformas y requisitos

- En iPhone y iPad, Web Push requiere iOS/iPadOS 16.4 o posterior y que SaveRail se agregue a la pantalla de inicio. El permiso debe pedirse tras una acción explícita de la persona. Apple indica que no hace falta una membresía Apple Developer para Web Push. [Apple Developer, Web Push en web apps](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers)
- En Android, la ruta estándar es un navegador con Push API, Notifications API y service workers. La Push API está disponible ampliamente en navegadores actuales y puede despertar el service worker cuando la app no está abierta. Para el primer piloto, probaría Chrome estable en un Android físico y confirmaría cada navegador adicional por separado. [MDN, Push API](https://developer.mozilla.org/en-US/docs/Web/API/Push_API)
- Se requiere HTTPS, un service worker activo y permiso de notificaciones. El navegador debe solicitar permiso desde una interacción del usuario, como tocar un botón. [MDN, Notifications API](https://developer.mozilla.org/en-US/docs/Web/API/Notifications_API)
- Safari exige mostrar una notificación visible al recibir cada push. No se deben enviar pushes silenciosos. [Apple Developer, Web Push en web apps](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers)

## Diseño mínimo del piloto

El [plan](README.md) permanece en memoria. Los [registros de aportaciones](src/records.ts) se conservan en el navegador solo con [consentimiento](src/Contributions.tsx). El piloto requeriría un consentimiento independiente para recibir avisos.

El proyecto registra [un único service worker](src/pwa.ts) en el alcance de `SAVERAIL_BASE`. El [script de compilación](scripts/pwa.mjs) genera `sw.js` e incorpora [la lógica de sesión](scripts/session-worker.js). Los futuros eventos de Web Push se integrarían en ese mismo worker para mantener la versión y el alcance.

1. La persona toca **Activar recordatorios**, ve una explicación breve y concede permiso. El cliente obtiene `PushSubscription` con una clave pública VAPID y envía la suscripción a la API por HTTPS. La suscripción incluye una URL de endpoint y claves necesarias para enviar el mensaje. El endpoint funciona como URL de capacidad, así que debe tratarse como secreto. [MDN, Push API](https://developer.mozilla.org/en-US/docs/Web/API/Push_API) y [MDN, PushSubscription](https://developer.mozilla.org/en-US/docs/Web/API/PushSubscription)
2. El service worker recibe `push`, valida un payload pequeño y llama a `showNotification()` inmediatamente. `notificationclick` puede abrir la ruta de SaveRail dentro de su alcance. [Apple Developer, Web Push en web apps](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers) y [MDN, evento `push`](https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerGlobalScope/push_event)
3. Un servidor de aplicación registra y borra suscripciones, busca avisos pendientes por fecha y hora y envía al endpoint. Debe usar VAPID para identificarse y cifrar el payload con Web Push. VAPID y el cifrado del mensaje están definidos en [RFC 8292](https://datatracker.ietf.org/doc/html/rfc8292) y [RFC 8291](https://datatracker.ietf.org/doc/html/rfc8291). El service worker puede recibir sin página abierta, pero no calcula fechas por sí mismo. Como referencia, Cloudflare documenta [Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/) ejecutados en UTC.

Para probar el transporte, usar solo mensajes genéricos, por ejemplo **Tienes un recordatorio de SaveRail**. El plan actual vive en memoria y no está disponible cuando se cierra la app. Un aviso real programado para una aportación puede enviar al servidor solo la programación elegida, tras un consentimiento de Push separado de guardar registros localmente. Un registro mínimo sería `reminder_id` aleatorio y opaco, `subscription_id` opaco, `scheduled_at_utc`, idioma y estado de despacho con clave única de idempotencia. No enviar el presupuesto, monto, moneda, meta ni la fecha de cobro. Para autorizar cambios sin cuenta, asociar a la instalación una credencial de gestión aleatoria. Guardar solo su hash en el servidor y comprobarla al editar o cancelar. Eliminar la programación al enviarse, vencer o revocarse.

## Datos y protección

Guardar solo el endpoint, las claves de suscripción, fecha de alta y estado. Si se habilita el aviso programado individual descrito arriba, agregar su instante UTC, idioma, ID opaco y estado/idempotencia. No guardar nombre, correo, presupuesto, monto, metas, moneda ni fecha de cobro en el servidor. No incluir importes ni información financiera en el título o cuerpo visible en pantalla bloqueada. Los registros locales permanecen en el dispositivo.

La clave pública VAPID puede ir en el cliente. La privada VAPID va solo en secretos del servidor. El endpoint y la clave `auth` de la suscripción deben restringirse en la base y excluirse de logs. Web Push cifra el contenido para el navegador, aunque el servicio de push aún observa el endpoint y metadatos de entrega como tamaño y horario. [RFC 8291, consideraciones de seguridad](https://datatracker.ietf.org/doc/html/rfc8291) y [MDN, Push API](https://developer.mozilla.org/en-US/docs/Web/API/Push_API)

La API de suscripción necesita validar esquema, tamaño y origen, aplicar protección CSRF y limitar altas para reducir abuso. No exponer una ruta pública que permita enviar a cualquier endpoint ni incluir la clave VAPID privada en el bundle de Vite. La documentación de MDN advierte explícitamente sobre CSRF al crear suscripciones. [MDN, Push API](https://developer.mozilla.org/en-US/docs/Web/API/Push_API)

## Presupuesto estimado para un piloto gratuito

Se usan las tarifas de **Cloudflare Workers Free y D1 Free** para estimar costos. El sitio estático conserva su alojamiento HTTPS actual. El volumen se calcula con `N` instalaciones y `K` avisos por instalación al mes, para `N × K` envíos. Con Workers Free, un despacho debe dividir los endpoints en lotes de hasta 50 subsolicitudes por invocación. El costo estimado es USD 0 mientras cada invocación y la base permanezcan bajo las cuotas publicadas.

| Parte | Estimado mensual | Base y condición |
| --- | ---: | --- |
| API y despacho | USD 0 | Workers Free incluye 100.000 solicitudes al día, 10 ms de CPU por invocación y 50 subsolicitudes por invocación. La criptografía de Web Push debe medirse porque podría superar 10 ms. [Workers, precios y límites](https://developers.cloudflare.com/workers/platform/pricing/) y [límites de Workers](https://developers.cloudflare.com/workers/platform/limits/) |
| Registro de suscripciones y avisos pendientes | USD 0 | D1 Free incluye 5 millones de filas leídas al día, 100.000 escritas al día y 5 GB. El consumo depende de `N`, `K` y las consultas reales. Al agotarse los topes gratuitos diarios, las consultas fallan. [D1, precios](https://developers.cloudflare.com/d1/platform/pricing/) |
| Servicio de entrega | USD 0 supuesto | Apple no requiere membresía Developer para Web Push. FCM publica precio sin costo, pero su matriz actual del SDK JavaScript no marca Cloud Messaging como compatible con iOS Safari. No se presupone FCM como solución para iPhone. [Apple Developer](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers), [Firebase, precios](https://firebase.google.com/pricing) y [Firebase, entornos compatibles](https://firebase.google.com/docs/web/environments-js-sdk) |
| Sitio estático existente | USD 0 incremental | Supuesto de que el hosting HTTPS actual ya está pagado. No incluye un dominio nuevo ni migración de hosting. |
| **Total de referencia** | **USD 0/mes** | Solo si se mantienen los supuestos y el servidor permanece dentro de límites gratuitos. No incluye tiempo de desarrollo, impuestos, copias de seguridad ni costos que dependen de un proveedor aún no elegido. |

Si el trabajo criptográfico supera el límite gratuito, Workers Paid tiene un mínimo publicado de USD 5 al mes. Si se exceden los límites de filas o almacenamiento de D1, aplican las tarifas publicadas. Los límites gratuitos de D1 detienen consultas al agotarse, así que se deben revisar métricas y alarmas antes de usarlo con público. [Workers, precios](https://developers.cloudflare.com/workers/platform/pricing/) y [D1, cuotas gratuitas](https://developers.cloudflare.com/d1/platform/pricing/)

## Baja y pruebas físicas propuestas

La opción **Desactivar recordatorios** debe llamar `PushSubscription.unsubscribe()`, borrar la suscripción del servidor y cancelar todos sus avisos pendientes. Editar una programación debe actualizar el mismo `reminder_id` e invalidar el despacho anterior. Una clave única por aviso evita programarlo dos veces. La entrega al dispositivo todavía puede fallar o repetirse. También se puede revocar el permiso en ajustes del navegador o del sistema. Como la persona puede borrar permisos o datos fuera de SaveRail, el servidor debe retirar una suscripción cuando el proveedor la marque inválida. [MDN, `PushSubscription.unsubscribe()`](https://developer.mozilla.org/en-US/docs/Web/API/PushSubscription/unsubscribe)

Las pruebas con la app cerrada se harían en equipos físicos.

- **iPhone físico** con iOS 16.4 o posterior. Agregar SaveRail a inicio, activarlo desde un toque, cerrar la app, enviar un mensaje de prueba y verificar recepción y apertura al tocarlo. Después desactivar desde SaveRail y desde ajustes, y confirmar que no llegue otro mensaje.
- **Android físico** con Chrome estable. Instalar SaveRail, dar permiso, cerrar la app desde el selector de tareas, enviar el mensaje y verificar recepción y apertura. Repetir la baja y el envío. Registrar modelo, versión del sistema, navegador, estado de red y resultado.
- Confirmar el mismo flujo con batería baja, sin conexión y luego reconexión. Registrar retrasos y expiraciones. El envío remoto no garantiza entrega puntual.

El sistema operativo, el navegador, el permiso, la conectividad y las políticas de batería pueden demorar o impedir la entrega. Los navegadores también difieren en cuotas y manejo de suscripciones. La emulación actual de Playwright no demuestra entrega push en hardware real. [Apple Developer, Web Push en web apps](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers) y [MDN, Push API](https://developer.mozilla.org/en-US/docs/Web/API/Push_API)
