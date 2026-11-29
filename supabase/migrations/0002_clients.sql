-- 0002_clients.sql — клиенты бухгалтера и их профиль (спека, раздел 5).
-- Профиль в v1 правится вручную (grill-me, вопрос 14).

create table if not exists public.clients (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name       text not null check (char_length(trim(name)) between 1 and 200),
  kind       text not null default 'TOO'     check (kind in ('TOO', 'IP')),
  regime     text not null default 'unknown' check (regime in ('general', 'simplified', 'unknown')),
  has_staff  boolean not null default false,
  vat_payer  text not null default 'unknown' check (vat_payer in ('yes', 'no', 'unknown')),
  astana_hub boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists clients_owner_idx on public.clients (owner_id);
-- Два клиента с одинаковым названием у одного бухгалтера легко перепутать.
create unique index if not exists clients_owner_name_uidx on public.clients (owner_id, lower(trim(name)));

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists clients_touch_updated_at on public.clients;
create trigger clients_touch_updated_at
  before update on public.clients
  for each row execute function public.touch_updated_at();

alter table public.clients enable row level security;

drop policy if exists "clients: owner all" on public.clients;
create policy "clients: owner all" on public.clients
  for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());
