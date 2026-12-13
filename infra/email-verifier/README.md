# Verificador de correos (Reacher)

Servicio propio para la verificación de leads, basado en
[reacherhq/check-if-email-exists](https://github.com/reacherhq/check-if-email-exists) (MIT, Rust).
La función `verify-leads` le pide la verificación de cada correo y, si no está configurado o
no contesta, sigue con sus comprobaciones locales de siempre.

Qué comprueba: sintaxis, dominio y MX, dominios desechables, buzones de rol y, hablando por
SMTP con el servidor del dominio, si el buzón existe, si está desactivado o lleno y si el
dominio es catch-all (acepta cualquier dirección).

## Requisito que hay que comprobar primero: puerto 25 de salida

La conversación SMTP sale por el puerto 25. Muchos proveedores de servidores lo cierran por
defecto. En la terminal del servidor (EasyPanel → Terminal, o SSH):

```
nc -zv -w 5 gmail-smtp-in.l.google.com 25
```

Si dice `succeeded`/`open`, perfecto. Si no, hay dos salidas:

- pedir al proveedor del servidor que abra el puerto 25 de salida (Hetzner, OVH y otros lo
  abren a petición), o
- usar un proxy SOCKS5 pensado para SMTP (proxy25.com o proxy4smtp.com, los que recomienda
  el propio Reacher) y ponerlo en las variables `RCH__PROXY__HOST`, `RCH__PROXY__PORT`,
  `RCH__PROXY__USERNAME`, `RCH__PROXY__PASSWORD`.

Sin puerto 25 ni proxy, el servicio sigue funcionando pero solo a nivel de dominio
(sintaxis, MX, desechables, rol): los leads quedan como "buzón no confirmado", igual que hoy.

Conviene además que la IP del servidor tenga DNS inverso (PTR) configurado: los servidores
de correo contestan mejor a quien se identifica bien.

## Despliegue en EasyPanel (una vez)

1. Proyecto → **Create service → App**. Nombre: `email-verifier`.
2. **Source → Docker Image**: `reacherhq/backend:latest`.
3. **Environment** (elige tú el secreto; es el que irá luego a Supabase):
   ```
   RCH__BACKEND_NAME=funnyleads
   RCH__HTTP_HOST=0.0.0.0
   RCH__HTTP_PORT=8080
   RCH__HELLO_NAME=onepulso.online
   RCH__FROM_EMAIL=verify@onepulso.online
   RCH__SMTP_TIMEOUT=20
   RCH__HEADER_SECRET=<secreto largo>
   ```
4. **Domains**: añadir un dominio (el que da EasyPanel vale), protocolo HTTP, puerto 8080.
5. **Resources**: 1 GB de RAM (lleva un navegador sin cabeza para Yahoo/Hotmail).
6. **Deploy**.
7. Probar desde tu ordenador (sustituye dominio y secreto):
   ```
   curl -X POST https://<dominio>/v0/check_email -H "Content-Type: application/json" -H "x-reacher-secret: <secreto>" -d "{\"to_email\":\"xaviriera03@gmail.com\"}"
   ```
   Debe devolver `"is_reachable":"safe"` y, dentro de `smtp`, `"can_connect_smtp":true`.
   Si `can_connect_smtp` es `false`, el puerto 25 está cerrado (ver arriba).

## Conectarlo con Funnyleads (una vez)

Desde la carpeta del proyecto, con el dominio y el secreto del paso 3:

```
npx supabase@2.108.0 secrets set --project-ref iqhhybmhlkmulwhizpzi EMAIL_VERIFIER_URL=https://<dominio> EMAIL_VERIFIER_SECRET=<secreto>
```

Si además activas Basic Auth en EasyPanel (Security → Basic Auth), añade
`EMAIL_VERIFIER_AUTH=<usuario>:<contraseña>` al mismo comando.

Las funciones leen los secretos en la siguiente ejecución; no hay que volver a desplegarlas.
Para desactivarlo: `npx supabase@2.108.0 secrets unset --project-ref iqhhybmhlkmulwhizpzi EMAIL_VERIFIER_URL`.

## Cómo saber qué motor se usó

La respuesta de `verify-leads` incluye `motor` (`servicio`, `servicio_parcial`,
`servicio_sin_respuesta` o `local`) y `uso` con cuántos correos fueron por cada vía.
Cada lead verificado guarda el motivo en `custom_fields.verification_reason`
("buzón confirmado por SMTP", "el buzón no existe (confirmado por SMTP)",
"dominio catch-all…", "buzón no confirmado…") y, si el correo es un alias
(gmail con puntos o +etiqueta), el correo canónico en `custom_fields.verification_alias`.

## Ritmo

`verify-leads` verifica 5 correos a la vez con hasta 32 s por correo; la interfaz manda
lotes de 10. Una verificación SMTP tarda normalmente de 2 a 10 s. Para 10.000 leads
cuenta con 1 a 3 horas con la pestaña abierta.
