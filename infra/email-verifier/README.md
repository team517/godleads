# Verificador de correos (email-verifier)

Servicio propio para la verificación de leads, basado en
[umuterturk/email-verifier](https://github.com/umuterturk/email-verifier) (MIT, Go).
La función `verify-leads` lo consulta en lotes de 100 y, si no está configurado o no
contesta, sigue con sus comprobaciones locales de siempre.

Qué comprueba: sintaxis, dominio, MX, dominios desechables (lista mantenida),
buzones de rol, alias (gmail con puntos/+, etc.) y erratas de dominio.
Qué NO comprueba: existencia del buzón por SMTP ni catch-all.

## Despliegue en EasyPanel (una vez)

1. Proyecto → **Create service → App**. Nombre: `email-verifier`.
2. **Source → Docker Image**: `umutert/emailvalidator:latest`
   (mejor fijar una etiqueta concreta, por ejemplo `umutert/emailvalidator:sha-fc1c9fa`).
3. **Environment**:
   ```
   PORT=8080
   PROMETHEUS_ENABLED=false
   ```
4. **Domains**: añadir un dominio (el que da EasyPanel vale), protocolo HTTP, puerto 8080.
5. **Security → Basic Auth**: activar con un usuario y una contraseña. Sin esto el servicio
   quedaría abierto a cualquiera.
6. **Deploy**.
7. Comprobar en el navegador (pedirá el usuario y contraseña del paso 5):
   `https://<dominio>/api/status` → `{"status":"healthy", ...}`.

No necesita Redis ni Prometheus; 128 MB de RAM sobran.

## Conectarlo con Funnyleads (una vez)

Desde la carpeta del proyecto, con el usuario y contraseña del paso 5:

```
npx supabase@2.108.0 secrets set --project-ref iqhhybmhlkmulwhizpzi EMAIL_VERIFIER_URL=https://<dominio> EMAIL_VERIFIER_AUTH=<usuario>:<contraseña>
```

Las funciones leen los secretos en la siguiente ejecución; no hay que volver a desplegarlas.
Para desactivarlo: `npx supabase@2.108.0 secrets unset --project-ref iqhhybmhlkmulwhizpzi EMAIL_VERIFIER_URL`.

## Cómo saber qué motor se usó

La respuesta de `verify-leads` incluye `motor`: `servicio`, `servicio_sin_respuesta` o `local`.
Los leads verificados guardan el motivo en `custom_fields.verification_reason`
("verificado: …" cuando pasó por el servicio, "dominio válido …" cuando fue en local)
y, si el correo es un alias, el correo canónico en `custom_fields.verification_alias`.
