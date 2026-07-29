-- Band Central migration audit
-- Run in Supabase SQL Editor after schema.sql and after importing Fleeting Colours rows.
-- Replace the UUID below with the Band Central band_id for Fleeting Colours.

create temp table migration_target (band_id uuid);
insert into migration_target values ('00000000-0000-0000-0000-000000000000');

-- 1. Required tables
with required(name) as (values
 ('todos'),('shows'),('transactions'),('links'),('setlist_songs'),
 ('song_structures'),('song_structure_columns'),('song_structure_rows'),
 ('song_tabs'),('practices'),('events'),('documents'),('inventory'),
 ('inventory_sheets'),('inventory_sheet_items'),('contacts'),('setlists'),
 ('setlist_items'),('band_members'),('band_invites'),('band_restricted_sections')
)
select r.name as missing_table
from required r
left join information_schema.tables t
  on t.table_schema='public' and t.table_name=r.name
where t.table_name is null;

-- 2. Required Fleeting Colours song columns
with required(name) as (values
 ('status'),('audio_duration_seconds'),('isrc'),('upc'),('release_date'),
 ('audio_path'),('audio_mime'),('audio_markers'),('structure_id')
)
select r.name as missing_setlist_songs_column
from required r
left join information_schema.columns c
  on c.table_schema='public' and c.table_name='setlist_songs' and c.column_name=r.name
where c.column_name is null;

-- 3. Every band must have an owner membership
select b.id as band_id, b.name as band_name, p.owner_id
from bands b
join projects p on p.id=b.project_id
left join band_members bm
  on bm.band_id=b.id and bm.user_id=p.owner_id and bm.role='owner'
where bm.id is null;

-- 4. Membership-aware policies must exist on all content tables
with required(name) as (values
 ('todos'),('shows'),('transactions'),('links'),('setlist_songs'),
 ('song_structures'),('song_structure_columns'),('song_structure_rows'),
 ('song_tabs'),('practices'),('events'),('documents'),('inventory'),
 ('inventory_sheets'),('inventory_sheet_items'),('contacts'),('setlists'),('setlist_items')
)
select r.name as table_missing_member_policy
from required r
left join pg_policies p
  on p.schemaname='public' and p.tablename=r.name and p.policyname='band member access'
where p.policyname is null;

-- 5. Row counts for the Fleeting Colours target band
-- A completed migration should show expected non-zero counts where the legacy site had data.
select 'todos' table_name, count(*) rows from todos where band_id=(select band_id from migration_target)
union all select 'shows', count(*) from shows where band_id=(select band_id from migration_target)
union all select 'transactions', count(*) from transactions where band_id=(select band_id from migration_target)
union all select 'links', count(*) from links where band_id=(select band_id from migration_target)
union all select 'setlist_songs', count(*) from setlist_songs where band_id=(select band_id from migration_target)
union all select 'song_structures', count(*) from song_structures where band_id=(select band_id from migration_target)
union all select 'song_structure_columns', count(*) from song_structure_columns where band_id=(select band_id from migration_target)
union all select 'song_structure_rows', count(*) from song_structure_rows where band_id=(select band_id from migration_target)
union all select 'song_tabs', count(*) from song_tabs where band_id=(select band_id from migration_target)
union all select 'practices', count(*) from practices where band_id=(select band_id from migration_target)
union all select 'events', count(*) from events where band_id=(select band_id from migration_target)
union all select 'documents', count(*) from documents where band_id=(select band_id from migration_target)
union all select 'inventory', count(*) from inventory where band_id=(select band_id from migration_target)
union all select 'inventory_sheets', count(*) from inventory_sheets where band_id=(select band_id from migration_target)
union all select 'inventory_sheet_items', count(*) from inventory_sheet_items where band_id=(select band_id from migration_target)
union all select 'contacts', count(*) from contacts where band_id=(select band_id from migration_target)
union all select 'setlists', count(*) from setlists where band_id=(select band_id from migration_target)
union all select 'setlist_items', count(*) from setlist_items where band_id=(select band_id from migration_target)
order by table_name;

-- 6. Cross-band integrity checks: these must all return zero rows.
select 'structure_columns_wrong_band' issue, count(*) failures
from song_structure_columns c join song_structures s on s.id=c.song_id where c.band_id<>s.band_id
union all
select 'structure_rows_wrong_band', count(*)
from song_structure_rows r join song_structures s on s.id=r.song_id where r.band_id<>s.band_id
union all
select 'tabs_wrong_band', count(*)
from song_tabs t join song_structures s on s.id=t.song_id where t.band_id<>s.band_id
union all
select 'inventory_items_wrong_band', count(*)
from inventory_sheet_items i join inventory_sheets s on s.id=i.sheet_id join inventory v on v.id=i.inventory_id
where i.band_id<>s.band_id or i.band_id<>v.band_id
union all
select 'setlist_items_wrong_band', count(*)
from setlist_items i join setlists s on s.id=i.setlist_id join setlist_songs g on g.id=i.song_id
where i.band_id<>s.band_id or i.band_id<>g.band_id;
