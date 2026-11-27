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
