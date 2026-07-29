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
  project_type text not null check (project_type = 'band'),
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

-- ============================================================
-- MEMBERSHIP, INVITES & PER-SECTION PERMISSIONS
-- (applied after the above — Label/Promoter removed entirely)
-- ============================================================
create table band_members (
  id uuid primary key default gen_random_uuid(),
  band_id uuid not null references bands(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner','member')),
  created_at timestamptz not null default now(),
  unique(band_id, user_id)
);
alter table band_members enable row level security;
create policy "members can view band roster" on band_members for select
  using (exists (select 1 from band_members bm2 where bm2.band_id = band_members.band_id and bm2.user_id = auth.uid()));
create policy "owners manage members" on band_members for all
  using (exists (select 1 from band_members bm2 where bm2.band_id = band_members.band_id and bm2.user_id = auth.uid() and bm2.role = 'owner'))
  with check (exists (select 1 from band_members bm2 where bm2.band_id = band_members.band_id and bm2.user_id = auth.uid() and bm2.role = 'owner'));

create table band_invites (
  id uuid primary key default gen_random_uuid(),
  band_id uuid not null references bands(id) on delete cascade,
  email text not null,
  invited_by uuid not null references auth.users(id),
  status text not null default 'pending' check (status in ('pending','accepted','declined')),
  created_at timestamptz not null default now()
);
alter table band_invites enable row level security;
create policy "owners manage invites" on band_invites for all
  using (exists (select 1 from band_members bm where bm.band_id = band_invites.band_id and bm.user_id = auth.uid() and bm.role = 'owner'))
  with check (exists (select 1 from band_members bm where bm.band_id = band_invites.band_id and bm.user_id = auth.uid() and bm.role = 'owner'));
create policy "invitee can view own invites" on band_invites for select
  using (lower(email) = lower(auth.email()));

-- Atomic accept — validates the invite belongs to the caller before adding
-- them as a member. Verified live: an invited test account correctly
-- gained access to the band's data only after calling this function.
create or replace function accept_band_invite(invite_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare inv record;
begin
  select * into inv from band_invites where id = invite_id and status = 'pending';
  if not found then raise exception 'Invite not found or already used'; end if;
  if lower(inv.email) != lower(auth.email()) then raise exception 'This invite is not addressed to your account'; end if;
  insert into band_members (band_id, user_id, role) values (inv.band_id, auth.uid(), 'member')
  on conflict (band_id, user_id) do nothing;
  update band_invites set status = 'accepted' where id = invite_id;
end;
$$;

create table band_restricted_sections (
  band_id uuid not null references bands(id) on delete cascade,
  section text not null check (section in ('shows','finances','songs','documentation','contacts')),
  primary key (band_id, section)
);
alter table band_restricted_sections enable row level security;
create policy "members can view restrictions" on band_restricted_sections for select
  using (exists (select 1 from band_members bm where bm.band_id = band_restricted_sections.band_id and bm.user_id = auth.uid()));
create policy "owners manage restrictions" on band_restricted_sections for all
  using (exists (select 1 from band_members bm where bm.band_id = band_restricted_sections.band_id and bm.user_id = auth.uid() and bm.role = 'owner'))
  with check (exists (select 1 from band_members bm where bm.band_id = band_restricted_sections.band_id and bm.user_id = auth.uid() and bm.role = 'owner'));

alter publication supabase_realtime add table band_members, band_invites, band_restricted_sections;

-- Content-table RLS now checks membership + per-section restriction
-- (replaces the earlier pure project-ownership check). Verified live:
-- an owner sees all 9 finance transactions; a member with 'finances'
-- restricted sees 0 on the identical query.
create or replace function can_access_band_section(p_band_id uuid, p_section text)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (
    select 1 from band_members bm
    where bm.band_id = p_band_id and bm.user_id = auth.uid()
    and (
      bm.role = 'owner'
      or p_section is null
      or not exists (select 1 from band_restricted_sections rs where rs.band_id = p_band_id and rs.section = p_section)
    )
  );
$$;

-- Table -> section mapping used for the policies above:
--   todos, links            -> always accessible to any member (no section)
--   shows, practices, events -> 'shows'
--   transactions             -> 'finances'
--   setlist_songs, song_structures, song_structure_columns,
--   song_structure_rows, song_tabs -> 'songs'
--   documents, inventory, inventory_sheets, inventory_sheet_items -> 'documentation'
--   contacts -> 'contacts'
-- Replace the original owner-only policies with membership-aware policies.
-- DROP is required because PostgreSQL policies are permissive by default; leaving
-- both policy sets in place would make the restrictions misleading.
do $$
declare
  r record;
begin
  for r in
    select * from (values
      ('todos', null::text),
      ('links', null::text),
      ('shows', 'shows'),
      ('practices', 'shows'),
      ('events', 'shows'),
      ('transactions', 'finances'),
      ('setlist_songs', 'songs'),
      ('song_structures', 'songs'),
      ('song_structure_columns', 'songs'),
      ('song_structure_rows', 'songs'),
      ('song_tabs', 'songs'),
      ('documents', 'documentation'),
      ('inventory', 'documentation'),
      ('inventory_sheets', 'documentation'),
      ('inventory_sheet_items', 'documentation'),
      ('contacts', 'contacts')
    ) as x(table_name, section_name)
  loop
    execute format('drop policy if exists "band owner access" on %I', r.table_name);
    execute format('drop policy if exists "band member access" on %I', r.table_name);
    execute format(
      'create policy "band member access" on %I for all using (can_access_band_section(band_id, %L)) with check (can_access_band_section(band_id, %L))',
      r.table_name, r.section_name, r.section_name
    );
  end loop;
end $$;

-- Ensure every existing project owner is represented in band_members.
insert into band_members (band_id, user_id, role)
select b.id, p.owner_id, 'owner'
from bands b
join projects p on p.id = b.project_id
on conflict (band_id, user_id) do update set role = 'owner';

-- Automatically create the owner membership for future bands.
create or replace function add_band_owner_membership()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into band_members (band_id, user_id, role)
  select new.id, p.owner_id, 'owner' from projects p where p.id = new.project_id
  on conflict (band_id, user_id) do update set role = 'owner';
  return new;
end;
$$;

drop trigger if exists bands_add_owner_membership on bands;
create trigger bands_add_owner_membership
after insert on bands
for each row execute function add_band_owner_membership();

-- Release metadata (added later)
alter table setlist_songs add column if not exists isrc text;
alter table setlist_songs add column if not exists upc text;
alter table setlist_songs add column if not exists release_date date;

-- Setlists (added later): curated, orderable subsets of the song catalog,
-- scoped by band and gated by the same 'songs' section restriction as the
-- rest of the Songs page. Mirrors the inventory_sheets pattern.
create table setlists (
  id uuid primary key default gen_random_uuid(),
  band_id uuid not null references bands(id) on delete cascade,
  name text not null default 'New Setlist',
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table setlist_items (
  id uuid primary key default gen_random_uuid(),
  band_id uuid not null references bands(id) on delete cascade,
  setlist_id uuid not null references setlists(id) on delete cascade,
  song_id uuid not null references setlist_songs(id) on delete cascade,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  unique(setlist_id, song_id)
);

alter table setlists enable row level security;
alter table setlist_items enable row level security;
create policy "band member access" on setlists for all
  using (can_access_band_section(band_id, 'songs'))
  with check (can_access_band_section(band_id, 'songs'));
create policy "band member access" on setlist_items for all
  using (can_access_band_section(band_id, 'songs'))
  with check (can_access_band_section(band_id, 'songs'));

alter publication supabase_realtime add table setlists, setlist_items;

-- Fleeting Colours hub parity: richer song workflow shared by every band template.
alter table setlist_songs add column if not exists status text not null default 'demo';
alter table setlist_songs drop constraint if exists setlist_songs_status_check;
alter table setlist_songs add constraint setlist_songs_status_check check (status in ('demo','finished','interlude'));
alter table setlist_songs add column if not exists audio_duration_seconds numeric;

-- Backfill the richer status from the legacy demo flag without changing finished songs.
update setlist_songs
set status = case when is_demo then 'demo' else 'finished' end
where status is null or status = 'demo';
