-- Un enregistrement par réglages, journée, séance ou séance en cours, propre à chaque compte.
create table public.records (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('settings', 'day', 'workout', 'active')),
  id text not null check (length(id) between 1 and 80),
  data jsonb not null check (octet_length(data::text) < 300000),
  modified_at timestamptz not null,
  synced_at timestamptz not null default now(),
  primary key (user_id, kind, id)
);
create index records_pull on public.records (user_id, synced_at);

alter table public.records enable row level security;
create policy "lire ses données" on public.records for select to authenticated using ((select auth.uid()) = user_id);
create policy "ajouter ses données" on public.records for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "modifier ses données" on public.records for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "supprimer ses données" on public.records for delete to authenticated using ((select auth.uid()) = user_id);
revoke all on public.records from anon;

-- Une version plus ancienne n'écrase jamais une plus récente ; synced_at sert à récupérer les nouveautés.
create function public.records_stamp() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.modified_at < old.modified_at then return null; end if;
  new.synced_at := now();
  return new;
end $$;
create trigger records_stamp before insert or update on public.records for each row execute function public.records_stamp();
