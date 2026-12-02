-- Facturas guardadas (02-12-2026). Stripe manda cada factura pagada en el aviso invoice.paid (con su
-- PDF): se guarda aquí y se enlaza con la cuenta por su cliente de Stripe (user_stripe_customers), igual
-- que los créditos. Así Ajustes › Plan › Facturación no depende de poder preguntar a Stripe.
create table if not exists public.user_invoices (
  invoice_id  text primary key,
  customer_id text,
  user_id     uuid references auth.users(id) on delete set null,
  number      text,
  created     timestamptz not null,
  total       integer not null default 0,
  currency    text,
  status      text,
  description text,
  pdf         text,
  url         text,
  updated_at  timestamptz not null default now()
);
create index if not exists user_invoices_user_idx on public.user_invoices (user_id, created desc);
create index if not exists user_invoices_customer_idx on public.user_invoices (customer_id);
alter table public.user_invoices enable row level security;
drop policy if exists "user invoices owner read" on public.user_invoices;
create policy "user invoices owner read" on public.user_invoices for select to authenticated using (auth.uid() = user_id);
revoke all on public.user_invoices from anon, authenticated;
grant select on public.user_invoices to authenticated;

-- Para encontrar la compra de un reembolso sin preguntar a Stripe.
alter table public.credit_purchases add column if not exists payment_intent text;
alter table public.coin_purchases add column if not exists payment_intent text;
create index if not exists credit_purchases_pi_idx on public.credit_purchases (payment_intent);
create index if not exists coin_purchases_pi_idx on public.coin_purchases (payment_intent);

-- Al enlazar un cliente de Stripe con una cuenta, sus facturas ya guardadas pasan a esa cuenta.
create or replace function public.link_invoices_to_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update user_invoices set user_id = new.user_id where customer_id = new.customer_id and user_id is null;
  return new;
end;
$$;
drop trigger if exists trg_link_invoices on public.user_stripe_customers;
create trigger trg_link_invoices after insert on public.user_stripe_customers
  for each row execute function public.link_invoices_to_user();

select count(*) as facturas from public.user_invoices;
