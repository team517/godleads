-- LinkedIn (28-11-2026): límites para no quemar la cuenta.
-- is_premium: si la cuenta es de pago (las gratuitas sólo pueden poner nota en ~5 invitaciones al mes).
-- weekly_invites: tope de invitaciones en 7 días (LinkedIn deja ~100-200; por defecto 80).
alter table public.linkedin_accounts add column if not exists is_premium boolean;
alter table public.linkedin_accounts add column if not exists weekly_invites int not null default 80;
alter table public.linkedin_accounts drop constraint if exists linkedin_accounts_weekly_chk;
alter table public.linkedin_accounts add constraint linkedin_accounts_weekly_chk check (weekly_invites between 1 and 200);
grant update (weekly_invites) on public.linkedin_accounts to authenticated;
