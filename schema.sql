-- Fleeting Colours band hub — database schema
-- Already applied to the live Supabase project. Kept here for reference
-- and so the schema is version-controlled alongside the app.

create extension if not exists "pgcrypto";

create table todos (
  id uuid primary key default gen_random_uuid(),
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
  txn_date date,
  item text not null,
  amount numeric not null,
  category text default 'Uncategorized',
  created_at timestamptz not null default now()
);

create table links (
  id uuid primary key default gen_random_uuid(),
  label text not null,
  url text not null,
  group_name text default 'Other',
  created_at timestamptz not null default now()
);

-- This is an internal band tool with no login system: anyone with the
-- deployed URL uses the same public anon key, so RLS is enabled but
-- deliberately wide open (any request can read/write). Do not put anything
-- in this database you wouldn't want visible to anyone with the site link.
alter table todos enable row level security;
alter table shows enable row level security;
alter table transactions enable row level security;
alter table links enable row level security;

create policy "anon full access" on todos for all using (true) with check (true);
create policy "anon full access" on shows for all using (true) with check (true);
create policy "anon full access" on transactions for all using (true) with check (true);
create policy "anon full access" on links for all using (true) with check (true);

-- Live sync: lets every open tab pick up changes made by other band members.
alter publication supabase_realtime add table todos, shows, transactions, links;

create table setlist_songs (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  seamus_tuning text,
  fiona_tuning text,
  pablo_tuning text,
  tom_tuning text,
  song_key text,
  bpm numeric,
  is_demo boolean not null default false,
  demo_link text, -- shown in the UI as "Link to Track" for both regular songs and demos
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create table song_structures (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  content text default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Links a setlist/demo song to its Structure & Tabs editor. Nullable — a song
-- may have no structure yet, and one structure can only belong to one song
-- (the "link existing" picker in the UI only offers unlinked structures).
alter table setlist_songs add column structure_id uuid references song_structures(id) on delete set null;

-- Playable MP3 per song, stored in the same band-files bucket as everything
-- else. audio_markers is an array of {label, seconds} — clickable chips in
-- the UI seek the <audio> element to that point.
alter table setlist_songs add column if not exists audio_path text;
alter table setlist_songs add column if not exists audio_mime text;
alter table setlist_songs add column if not exists audio_markers jsonb not null default '[]'::jsonb;

-- Column definitions are per-song and fully dynamic (not a fixed
-- Section/F Vox/S Vox/Tracks shape) — add/rename/delete columns freely.
create table song_structure_columns (
  id uuid primary key default gen_random_uuid(),
  song_id uuid not null references song_structures(id) on delete cascade,
  name text not null default '',
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table song_structure_rows (
  id uuid primary key default gen_random_uuid(),
  song_id uuid not null references song_structures(id) on delete cascade,
  cells jsonb not null default '{}'::jsonb, -- keyed by song_structure_columns.id
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create table song_tabs (
  id uuid primary key default gen_random_uuid(),
  song_id uuid not null references song_structures(id) on delete cascade,
  name text not null default 'New Tab',
  content text default '',
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

alter table setlist_songs enable row level security;
alter table song_structures enable row level security;
alter table song_structure_columns enable row level security;
alter table song_structure_rows enable row level security;
alter table song_tabs enable row level security;

create policy "anon full access" on setlist_songs for all using (true) with check (true);
create policy "anon full access" on song_structures for all using (true) with check (true);
create policy "anon full access" on song_structure_columns for all using (true) with check (true);
create policy "anon full access" on song_structure_rows for all using (true) with check (true);
create policy "anon full access" on song_tabs for all using (true) with check (true);

alter publication supabase_realtime add table setlist_songs, song_structures, song_structure_columns, song_structure_rows, song_tabs;

create table practices (
  id uuid primary key default gen_random_uuid(),
  practice_date date,
  practice_time text,
  location text,
  gear jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table practices enable row level security;
create policy "anon full access" on practices for all using (true) with check (true);
alter publication supabase_realtime add table practices;

create table documents (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  doc_date date,
  file_path text not null,
  file_name text not null,
  mime_type text,
  file_size bigint,
  created_at timestamptz not null default now()
);

alter table documents enable row level security;
create policy "anon full access" on documents for all using (true) with check (true);
alter publication supabase_realtime add table documents;

-- Storage bucket for stage plots, tech riders, and any other band files.
-- Public bucket so downloads work via a plain URL, consistent with the rest
-- of this site having no login system.
insert into storage.buckets (id, name, public)
values ('band-files', 'band-files', true)
on conflict (id) do nothing;

-- No SELECT policy needed: the bucket is public, so getPublicUrl() downloads
-- bypass RLS entirely. A broad SELECT policy here would only let clients list
-- every filename in the bucket, which isn't needed for this app.
create policy "band-files anon insert" on storage.objects
  for insert with check (bucket_id = 'band-files');
create policy "band-files anon update" on storage.objects
  for update using (bucket_id = 'band-files') with check (bucket_id = 'band-files');
create policy "band-files anon delete" on storage.objects
  for delete using (bucket_id = 'band-files');

create table inventory (
  id uuid primary key default gen_random_uuid(),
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
  name text not null default 'New Inventory',
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table inventory_sheet_items (
  id uuid primary key default gen_random_uuid(),
  sheet_id uuid not null references inventory_sheets(id) on delete cascade,
  inventory_id uuid not null references inventory(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique(sheet_id, inventory_id)
);

alter table inventory_sheets enable row level security;
alter table inventory_sheet_items enable row level security;
create policy "anon full access" on inventory_sheets for all using (true) with check (true);
create policy "anon full access" on inventory_sheet_items for all using (true) with check (true);

alter publication supabase_realtime add table inventory_sheets, inventory_sheet_items;

create table contacts (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text,
  phone text,
  role text,
  instagram text,
  website text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

alter table inventory enable row level security;
alter table contacts enable row level security;
create policy "anon full access" on inventory for all using (true) with check (true);
create policy "anon full access" on contacts for all using (true) with check (true);

alter publication supabase_realtime add table inventory, contacts;

create table events (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  event_date date,
  event_time text,
  location text,
  gear jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table events enable row level security;
create policy "anon full access" on events for all using (true) with check (true);
alter publication supabase_realtime add table events;
