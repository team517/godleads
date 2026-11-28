-- LinkedIn (28-11-2026): clave de servicio de Unipile.
-- Los endpoints de avisos (webhooks) sólo se pueden crear con una "Service Key" (comprobado en vivo:
-- 403 "A service API key is required for this operation"). El administrador la pega una vez en
-- /linkedin; se guarda aquí, sólo para el servidor, para crear y quitar el endpoint de avisos.
alter table public.linkedin_platform add column if not exists service_key text;
