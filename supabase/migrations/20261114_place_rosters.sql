-- Place roster: local organisations for one postcode, reused across requests.
-- Service role writes. No client policies. Lookup only reads.

create table if not exists public.place_rosters (
  postcode4 text primary key,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.place_rosters enable row level security;
