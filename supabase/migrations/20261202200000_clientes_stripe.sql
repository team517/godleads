-- Clientes de Stripe de cada usuario (02-12-2026). Al pagar un pack, Stripe crea un cliente con el
-- correo que se escribió en el pago (que puede no ser el de acceso). Se apunta aquí desde el webhook
-- (sabemos quién es por client_reference_id) para que Ajustes › Plan › Facturación encuentre todas sus
-- facturas. Solo lo escribe el servidor.
create table if not exists public.user_stripe_customers (
  user_id     uuid not null references auth.users(id) on delete cascade,
  customer_id text not null,
  created_at  timestamptz not null default now(),
  primary key (user_id, customer_id)
);
alter table public.user_stripe_customers enable row level security;
revoke all on public.user_stripe_customers from anon, authenticated;

-- La compra de prueba de hoy (pack Starter de créditos) se pagó con otro correo: se enlaza ya.
insert into public.user_stripe_customers (user_id, customer_id)
select c.user_id, 'cus_Vjk4Pfp14EIB6A' from public.credit_purchases c
 where c.stripe_session_id = 'cs_live_a0RfwV1ldTzetYhl7MaVzTcBcQebb3Lp8Ws4VYc7uUxuoyWzAMFBPWSUbQ' and c.user_id is not null
on conflict do nothing;

select count(*) as enlazados from public.user_stripe_customers;
