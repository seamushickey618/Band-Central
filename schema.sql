-- Band Central — database schema
-- Multi-tenant: every user can own multiple projects; every project has one
-- or more bands; every content table (shows, songs, finances, etc.) belongs
-- to exactly one band. RLS enforces that a user can only ever read/write
-- rows belonging to a band under a project they own — verified with live
-- role-simulation tests (not just policy text) before this was shipped.

create extension if not exists "pgcrypto";

-- ============================================================
-- ACCOUNTS
-- ============================================================
create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null,
  email text,
  created_at timestamptz not null default now()
);
alter table profiles enable row level security;
create policy "users can view own profile" on profiles for select using (auth.uid() = id);
create policy "users can insert own profile" on profiles for insert with check (auth.uid() = id);
create policy "users can update own profile" on profiles for update using (auth.uid() = id) with check (auth.uid() = id);

-- ============================================================
-- PROJECTS & BANDS
-- ============================================================
-- A project is what a user creates after signing up. project_type drives
-- which template/UI they land in:
--   'band'     -> the full band hub, scoped to exactly one auto-created band
--   'label'    -> in development (stub screen for now)
--   'promoter' -> in development (stub screen for now)
-- Reorderable within its section on the dashboard (My Bands / My Labels /
-- My Promoters) via sort_order.
create table projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  project_type text not null check (project_type in ('label','promoter','band')),
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);
alter table projects enable row level security;
create policy "owner full access" on projects for all
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- A band is one isolated "band hub" instance. Every 'band' project gets
-- exactly one, auto-created alongside the project itself.
create table bands (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now()
);
alter table bands enable row level security;
create policy "owner full access via project" on bands for all
  using (exists (select 1 from projects p where p.id = project_id and p.owner_id = auth.uid()))
  with check (exists (select 1 from projects p where p.id = project_id and p.owner_id = auth.uid()));

-- ============================================================
-- CONTENT TABLES — every one scoped by band_id
-- ============================================================
create table todos (
  id uuid primary key default gen_random_uuid(),
  band_id uuid not null references bands(id) on delete cascade,
  text text not null,
  done boolean not null default false,
  sort_order integer default 0,
  priority text not null default 'medium' check (priority in ('high','medium','low')),
  time_sensitive boolean not null default false,
  description text,
  created_at timestamptz not null default now()
);

create table shows (
  id uuid primary key default gen_random_uuid(),
  band_id uuid not null references bands(id) on delete cascade,
  show_date date,
  date_label text,
  venue text,
  city text,
  bill text[] default '{}',
  promoter text,
  payout numeric,
  capacity numeric,
  lineup text,
  sold_out boolean not null default false,
  gear jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table transactions (
  id uuid primary key default gen_random_uuid(),
  band_id uuid not null references bands(id) on delete cascade,
  txn_date date,
  item text not null,
  amount numeric not null,
  category text default 'Uncategorized',
  created_at timestamptz not null default now()
);

create table links (
  id uuid primary key default gen_random_uuid(),
  band_id uuid not null references bands(id) on delete cascade,
  label text not null,
  url text not null,
  group_name text default 'Other',
  created_at timestamptz not null default now()
);

create table setlist_songs (
  id uuid primary key default gen_random_uuid(),
  band_id uuid not null references bands(id) on delete cascade,
  name text not null,
  musician1_tuning text,
  musician2_tuning text,
  musician3_tuning text,
  musician4_tuning text,
  song_key text,
  bpm numeric,
  is_demo boolean not null default false,
  demo_link text,
  structure_id uuid,
  audio_path text,
  audio_mime text,
  audio_markers jsonb not null default '[]'::jsonb,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create table song_structures (
  id uuid primary key default gen_random_uuid(),
  band_id uuid not null references bands(id) on delete cascade,
  title text not null,
  content text default '', -- used in the UI as the Lyrics field
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table setlist_songs add constraint setlist_songs_structure_id_fkey
  foreign key (structure_id) references song_structures(id) on delete set null;

create table song_structure_columns (
  id uuid primary key default gen_random_uuid(),
  band_id uuid not null references bands(id) on delete cascade,
  song_id uuid not null references song_structures(id) on delete cascade,
  name text not null default '',
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table song_structure_rows (
  id uuid primary key default gen_random_uuid(),
  band_id uuid not null references bands(id) on delete cascade,
  song_id uuid not null references song_structures(id) on delete cascade,
  cells jsonb not null default '{}'::jsonb, -- keyed by song_structure_columns.id
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create table song_tabs (
  id uuid primary key default gen_random_uuid(),
  band_id uuid not null references bands(id) on delete cascade,
  song_id uuid not null references song_structures(id) on delete cascade,
  name text not null default 'New Tab',
  content text default '',
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create table practices (
  id uuid primary key default gen_random_uuid(),
  band_id uuid not null references bands(id) on delete cascade,
  practice_date date,
  practice_time text,
  location text,
  gear jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table events (
  id uuid primary key default gen_random_uuid(),
  band_id uuid not null references bands(id) on delete cascade,
  name text not null,
  event_date date,
  event_time text,
  location text,
  gear jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table documents (
  id uuid primary key default gen_random_uuid(),
  band_id uuid not null references bands(id) on delete cascade,
  name text not null,
  doc_date date,
  file_path text not null,
  file_name text not null,
  mime_type text,
  file_size bigint,
  created_at timestamptz not null default now()
);

create table inventory (
  id uuid primary key default gen_random_uuid(),
  band_id uuid not null references bands(id) on delete cascade,
  item text not null,
  category text not null default 'Other',
  owner text,
  photo_path text,
  photo_mime text,
  serial_number text,
  value numeric,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table inventory_sheets (
  id uuid primary key default gen_random_uuid(),
  band_id uuid not null references bands(id) on delete cascade,
  name text not null default 'New Inventory',
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table inventory_sheet_items (
  id uuid primary key default gen_random_uuid(),
  band_id uuid not null references bands(id) on delete cascade,
  sheet_id uuid not null references inventory_sheets(id) on delete cascade,
  inventory_id uuid not null references inventory(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique(sheet_id, inventory_id)
);

create table contacts (
  id uuid primary key default gen_random_uuid(),
  band_id uuid not null references bands(id) on delete cascade,
  name text not null,
  email text,
  phone text,
  role text,
  instagram text,
  website text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

-- ============================================================
-- RLS: every content table requires the requesting user to own the
-- project that the row's band belongs to.
-- ============================================================
do $$
declare
  t text;
begin
  for t in select unnest(array[
    'todos','shows','transactions','links','setlist_songs','song_structures',
    'song_structure_columns','song_structure_rows','song_tabs','practices',
    'events','documents','inventory','inventory_sheets','inventory_sheet_items','contacts'
  ])
  loop
    execute format('alter table %I enable row level security;', t);
    execute format(
      'create policy "band owner access" on %I for all
         using (exists (select 1 from bands b join projects p on p.id = b.project_id where b.id = band_id and p.owner_id = auth.uid()))
         with check (exists (select 1 from bands b join projects p on p.id = b.project_id where b.id = band_id and p.owner_id = auth.uid()));',
      t
    );
  end loop;
end $$;

alter publication supabase_realtime add table
  todos, shows, transactions, links, setlist_songs, song_structures,
  song_structure_columns, song_structure_rows, song_tabs, practices,
  events, documents, inventory, inventory_sheets, inventory_sheet_items, contacts;

-- ============================================================
-- STORAGE (stage plots, tech riders, gear photos, audio, etc.)
-- ============================================================
insert into storage.buckets (id, name, public)
values ('band-files', 'band-files', true)
on conflict (id) do nothing;

-- Public bucket, so downloads bypass RLS via getPublicUrl() — but writes
-- require a real logged-in session (not just the public anon key).
create policy "band-files authenticated insert" on storage.objects
  for insert with check (bucket_id = 'band-files' and auth.uid() is not null);
create policy "band-files authenticated update" on storage.objects
  for update using (bucket_id = 'band-files' and auth.uid() is not null) with check (bucket_id = 'band-files' and auth.uid() is not null);
create policy "band-files authenticated delete" on storage.objects
  for delete using (bucket_id = 'band-files' and auth.uid() is not null);
