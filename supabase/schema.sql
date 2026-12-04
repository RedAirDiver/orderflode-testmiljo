-- Orderflöde – testmiljö
-- Kör i Supabase: SQL Editor → New query → klistra in → Run.
-- Tabellerna har prefixet oi_ så att de kan ligga i ett befintligt projekt
-- utan att krocka med andra tabeller.

create extension if not exists pgcrypto;

create table if not exists public.oi_imports (
  id            uuid primary key default gen_random_uuid(),
  file_name     text not null,
  format        text,
  file_size     integer,
  status        text not null default 'done',      -- done | stopped
  failed_step   text,
  message       text,
  steps         jsonb not null default '{}'::jsonb,
  order_count   integer not null default 0,
  line_count    integer not null default 0,
  warning_count integer not null default 0,
  raw_preview   text,
  created_at    timestamptz not null default now()
);

create table if not exists public.oi_orders (
  id              uuid primary key default gen_random_uuid(),
  import_id       uuid references public.oi_imports(id) on delete set null,
  order_number    text,
  customer        text,
  customer_number text,
  order_date      text,             -- text: källfiler har ibland ofullständiga datum
  delivery_date   text,
  currency        text not null default 'SEK',
  reference       text,
  total           numeric(14,2) not null default 0,
  status          text not null default 'parsed'
                  check (status in ('received','parsed','deviation','confirmed','in_production','picking','shipped','rejected')),
  warnings        jsonb not null default '[]'::jsonb,  -- [{severity: high|medium|low, message}]
  source          text,             -- PDF | Excel | CSV | XML | EDIFACT | Text
  file_name       text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table if not exists public.oi_order_lines (
  id            uuid primary key default gen_random_uuid(),
  order_id      uuid not null references public.oi_orders(id) on delete cascade,
  line_no       integer not null,
  sku           text,
  description   text,
  quantity      numeric(14,3),
  unit_price    numeric(14,2),
  line_total    numeric(14,2),
  delivery_date text,
  flags         jsonb not null default '[]'::jsonb
);

create index if not exists oi_orders_status_idx       on public.oi_orders(status);
create index if not exists oi_orders_order_number_idx on public.oi_orders(order_number);
create index if not exists oi_orders_created_idx      on public.oi_orders(created_at desc);
create index if not exists oi_order_lines_order_idx   on public.oi_order_lines(order_id);

-- Row Level Security: på, utan policys. Det betyder att anon/publishable-nyckeln
-- INTE kommer åt något – bara servern med secret/service_role-nyckeln.
alter table public.oi_imports     enable row level security;
alter table public.oi_orders      enable row level security;
alter table public.oi_order_lines enable row level security;

-- Rättigheter: nyare Supabase-projekt ger inte nya tabeller automatiskt till
-- några roller. Servern (secret/service_role-nyckeln) behöver läsa och skriva.
-- anon och authenticated får medvetet INGA rättigheter.
grant select, insert, update, delete on public.oi_imports, public.oi_orders, public.oi_order_lines to service_role;

-- ---------------------------------------------------------------------------
-- Kundprognoser (leveransplaner). Kan köras om – allt är "if not exists".
-- ---------------------------------------------------------------------------
alter table public.oi_imports add column if not exists kind text not null default 'order';
alter table public.oi_imports add column if not exists forecast_count integer not null default 0;

create table if not exists public.oi_forecasts (
  id               uuid primary key default gen_random_uuid(),
  import_id        uuid references public.oi_imports(id) on delete set null,
  customer_key     text,             -- kund:<nr> | lev:<vårt lev.nr> | namn:<namn>
  customer         text,
  customer_number  text,
  supplier_number  text,             -- vårt leverantörsnummer hos kunden
  plan_number      text,
  forecast_date    date,
  status           text not null default 'parsed' check (status in ('parsed','deviation','approved','replaced')),
  warnings         jsonb not null default '[]'::jsonb,
  totals           jsonb not null default '{}'::jsonb,
  sites            jsonb not null default '[]'::jsonb,
  fingerprint      text,             -- känner igen samma prognos i olika format
  previous_id      uuid references public.oi_forecasts(id) on delete set null,
  source           text,
  file_name        text,
  created_at       timestamptz not null default now()
);

create table if not exists public.oi_forecast_lines (
  id             uuid primary key default gen_random_uuid(),
  forecast_id    uuid not null references public.oi_forecasts(id) on delete cascade,
  line_no        integer not null,
  sku            text,
  supplier_sku   text,
  description    text,
  unit           text,
  site           text,
  delivery_date  date,
  quantity       numeric(14,3),
  prev_quantity  numeric(14,3),
  kind           text,             -- Prognos | Fast order | ...
  ref            text,
  flags          jsonb not null default '[]'::jsonb
);

create index if not exists oi_forecasts_key_idx      on public.oi_forecasts(customer_key, forecast_date desc);
create index if not exists oi_forecast_lines_fc_idx  on public.oi_forecast_lines(forecast_id);
create index if not exists oi_forecast_lines_sku_idx on public.oi_forecast_lines(sku);

alter table public.oi_forecasts      enable row level security;
alter table public.oi_forecast_lines enable row level security;
grant select, insert, update, delete on public.oi_forecasts, public.oi_forecast_lines to service_role;

-- ---------------------------------------------------------------------------
-- Kundkopplingar: vilket företag ett kundnummer, vårt leverantörsnummer eller
-- ett namn i filen gäller. Används vid varje import och hanteras under
-- Inställningar. Töms inte av "Töm testdata".
-- ---------------------------------------------------------------------------
create table if not exists public.oi_customer_links (
  customer_key  text primary key,    -- kund:<nr> | lev:<vårt lev.nr> | namn:<namn>
  customer      text not null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

alter table public.oi_customer_links enable row level security;
grant select, insert, update, delete on public.oi_customer_links to service_role;

-- ---------------------------------------------------------------------------
-- Inställningar, t.ex. gränserna för avvikelser (nyckel "rules").
-- Töms inte av "Töm testdata".
-- ---------------------------------------------------------------------------
create table if not exists public.oi_settings (
  key         text primary key,
  value       jsonb not null,
  updated_at  timestamptz not null default now()
);

alter table public.oi_settings enable row level security;
grant select, insert, update, delete on public.oi_settings to service_role;
