-- La ficha del contacto en el Unibox tardaba 1,7 s de media (hasta 8 s): con los permisos por fila
-- (RLS) delante, Postgres no podía usar el índice idx_se_user_to_email_lower. La función ya limita
-- TODO a auth.uid() (leads, envíos, recibidos y campañas), así que puede ejecutarse con los permisos de
-- su dueño y usar el índice: 28–216 ms con los mismos datos. Sólo cuentas con sesión.
alter function public.unibox_contacts(text[]) security definer;
revoke execute on function public.unibox_contacts(text[]) from public, anon;
grant execute on function public.unibox_contacts(text[]) to authenticated, service_role;
