-- 05-12-2026: desde cuándo está desconectada una cuenta de WhatsApp / LinkedIn. Unipile a veces la da por
-- «disconnected» unos segundos (justo al conectar, o en un corte) y vuelve sola: solo se quita de Unipile
-- si lleva 3 días seguidos desconectada (ver _shared/channel-cleanup.ts).
alter table public.whatsapp_accounts add column if not exists disconnected_at timestamptz;
alter table public.linkedin_accounts add column if not exists disconnected_at timestamptz;

create or replace function public.channel_account_disconnected_at() returns trigger
language plpgsql as $$
begin
  if new.status = 'credentials' then
    if tg_op = 'INSERT' or old.status is distinct from 'credentials' or new.disconnected_at is null then
      new.disconnected_at := coalesce(case when tg_op = 'UPDATE' and old.status = 'credentials' then old.disconnected_at end, now());
    end if;
  elsif new.status = 'ok' then
    new.disconnected_at := null;
  end if;
  return new;
end $$;

drop trigger if exists whatsapp_accounts_disconnected_at on public.whatsapp_accounts;
create trigger whatsapp_accounts_disconnected_at before insert or update of status on public.whatsapp_accounts
  for each row execute function public.channel_account_disconnected_at();
drop trigger if exists linkedin_accounts_disconnected_at on public.linkedin_accounts;
create trigger linkedin_accounts_disconnected_at before insert or update of status on public.linkedin_accounts
  for each row execute function public.channel_account_disconnected_at();

update public.whatsapp_accounts set disconnected_at = updated_at where status = 'credentials' and disconnected_at is null;
update public.linkedin_accounts set disconnected_at = updated_at where status = 'credentials' and disconnected_at is null;
