-- LinkedIn (13-12-2026): tope semanal de "seguir", repartido entre los días de envío que quedan.
alter table public.linkedin_accounts add column if not exists weekly_follows int not null default 100;
alter table public.linkedin_accounts drop constraint if exists linkedin_accounts_limits_chk;
alter table public.linkedin_accounts add constraint linkedin_accounts_limits_chk check (
  daily_invites between 1 and 50 and daily_messages between 1 and 100 and daily_visits between 0 and 100
  and daily_follows between 0 and 100 and weekly_follows between 0 and 500
  and send_start_hour between 0 and 23 and send_end_hour between 1 and 24 and send_end_hour > send_start_hour
);
