-- Tienda de buzones (Cuentas de correo, 18-12-2026): el cliente elige proveedor, dominios y buzones,
-- paga por Stripe (suscripción mensual) y la función mailbox-shop lo monta en Zapmail (API v3),
-- lo conecta a la plataforma y le enciende el calentamiento de Instantly.
-- Las credenciales de los buzones NUNCA se guardan aquí: van directas a email_accounts.

-- Ajustes de la tienda (una sola fila). Por defecto se vende, pero NO se compra solo en Zapmail:
-- cada pedido pagado espera a que el equipo lo apruebe, hasta que se active la compra automática.
create table if not exists public.mailbox_shop_settings (
  id int primary key default 1 check (id = 1),
  sales_enabled boolean not null default true,
  auto_fulfil boolean not null default false,
  microsoft_enabled boolean not null default false,
  prewarmed_enabled boolean not null default false,
  max_mailboxes_per_order int not null default 100,
  max_daily_spend_usd numeric not null default 600,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
insert into public.mailbox_shop_settings (id) values (1) on conflict (id) do nothing;
alter table public.mailbox_shop_settings enable row level security;
-- Sin políticas: solo el servidor (service_role) la lee y la cambia.

create table if not exists public.mailbox_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'awaiting_payment'
    check (status in ('awaiting_payment','review','queued','buying_domains','creating','connecting','warming','done','needs_attention','cancelled','expired')),
  provider text not null check (provider in ('google','microsoft','mix')),
  pack text not null check (pack in ('single','pack15','pack30','pack60')),
  prewarmed boolean not null default false,
  add_to_campaigns boolean not null default true,
  mailbox_count int not null check (mailbox_count between 1 and 500),
  -- [{name, provider, owned, count, price_usd, zap_id, prewarmed_id, status, dns:{spf,dkim,dmarc,mx}, expire_on, buy_requested_at}]
  domains jsonb not null default '[]'::jsonb,
  -- [{username, domain, first_name, last_name, provider, email, zap_id, status, account_id, error}]
  mailboxes jsonb not null default '[]'::jsonb,
  monthly_cents int not null default 0,
  one_time_cents int not null default 0,
  currency text not null default 'eur',
  lines jsonb not null default '[]'::jsonb,
  stripe_session_id text unique,
  stripe_subscription_id text,
  stripe_customer_id text,
  subscription_status text,
  checkout_url text,
  paid_at timestamptz,
  approved_at timestamptz,
  approved_by uuid,
  provision_requested_at timestamptz,
  connected_at timestamptz,
  warm_until timestamptz,
  completed_at timestamptz,
  cancelled_at timestamptz,
  next_run_at timestamptz not null default now(),
  locked_until timestamptz,
  attempts int not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists mailbox_orders_user_idx on public.mailbox_orders (user_id, created_at desc);
create index if not exists mailbox_orders_run_idx on public.mailbox_orders (status, next_run_at);
alter table public.mailbox_orders enable row level security;
drop policy if exists "Users read own mailbox orders" on public.mailbox_orders;
create policy "Users read own mailbox orders" on public.mailbox_orders for select using (auth.uid() = user_id);
-- Sin insert/update/delete para usuarios: todo pasa por la función (precio y estado los pone el servidor).

-- Registro de todo lo que se hace con cada pedido (compras en Zapmail, gasto, errores). Solo el equipo.
create table if not exists public.mailbox_order_events (
  id bigserial primary key,
  order_id uuid not null references public.mailbox_orders(id) on delete cascade,
  at timestamptz not null default now(),
  kind text not null,
  message text,
  spend_usd numeric,
  data jsonb,
  actor text
);
create index if not exists mailbox_order_events_order_idx on public.mailbox_order_events (order_id, at desc);
create index if not exists mailbox_order_events_spend_idx on public.mailbox_order_events (at) where spend_usd is not null;
alter table public.mailbox_order_events enable row level security;

-- Caché de disponibilidad de dominios: Zapmail solo deja 100 consultas cada 30 minutos.
create table if not exists public.zapmail_domain_cache (
  domain text primary key,
  available boolean not null,
  premium boolean not null default false,
  price_usd numeric,
  renew_usd numeric,
  checked_at timestamptz not null default now()
);
alter table public.zapmail_domain_cache enable row level security;

-- Caché de la comprobación de DNS (SPF/DKIM/DMARC) de la pestaña Dominios.
create table if not exists public.domain_dns_cache (
  domain text primary key,
  spf boolean, dkim boolean, dmarc boolean, mx boolean,
  checked_at timestamptz not null default now()
);
alter table public.domain_dns_cache enable row level security;

-- «Activa» de cada buzón: pausado = no envía campañas (sigue recibiendo respuestas y calentando).
alter table public.email_accounts add column if not exists sending_paused_at timestamptz;

-- La vista sin contraseñas que usa la pantalla, con la pausa al final (añadir columnas al final no rompe nada).
create or replace view public.email_accounts_safe as
 select id, user_id, email, first_name, last_name,
    imap_username, imap_host, imap_port,
    smtp_username, smtp_host, smtp_port,
    status, tags, daily_limit, sent_today,
    send_start_hour, send_end_hour, last_send_at,
    warmup_enabled, warmup_day, warmup_limit, warmup_increment, warmup_started_at,
    warmup_score, warmup_status_instantly, warmup_synced_at,
    last_health_check, created_at, updated_at, signature_html,
    last_uid_inbox, last_uid_sent, last_error, last_sync, notes,
    '••••••••'::text as imap_password,
    '••••••••'::text as smtp_password,
    backoff_until, backoff_level,
    instantly_synced_at, instantly_requested_at,
    instantly_account_status,
    sending_paused_at
   from public.email_accounts;
