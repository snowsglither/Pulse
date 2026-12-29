-- Accès privé sur approbation, quotas IA, amis, séances partagées, photos privées.
create schema if not exists private;
grant usage on schema private to authenticated;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  pulse_id text not null unique default 'PLS-' || upper(substr(md5(gen_random_uuid()::text), 1, 8)),
  display_name text not null default '' check (length(display_name) <= 40),
  role text not null default 'member' check (role in ('member', 'owner')),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'suspended', 'revoked')),
  ai_limit int not null default 40 check (ai_limit between 0 and 1000),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  notified_at timestamptz
);
create unique index profiles_one_owner on public.profiles (role) where role = 'owner';
alter table public.profiles enable row level security;

create function private.new_account() returns trigger language plpgsql security definer set search_path = '' as $$
begin insert into public.profiles (id) values (new.id); return new; end $$;
create trigger pulse_new_account after insert on auth.users for each row execute function private.new_account();
insert into public.profiles (id) select id from auth.users on conflict do nothing;

create function private.approved() returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.profiles where id = (select auth.uid()) and status = 'approved') $$;
create function private.is_owner() returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'owner' and status = 'approved') $$;

-- Lecture seule pour les utilisateurs : rôle, statut et limites ne se modifient que par les fonctions ci-dessous.
create policy "son compte, ou tout pour l’administrateur" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or private.is_owner());
revoke all on public.profiles from anon;
revoke insert, update, delete, truncate on public.profiles from authenticated;

-- Les données personnelles exigent un compte approuvé.
alter table public.records drop constraint records_kind_check;
alter table public.records add constraint records_kind_check check (kind in ('settings', 'day', 'workout', 'active', 'photo'));
drop policy "lire ses données" on public.records;
drop policy "ajouter ses données" on public.records;
drop policy "modifier ses données" on public.records;
drop policy "supprimer ses données" on public.records;
create policy "lire ses données" on public.records for select to authenticated using ((select auth.uid()) = user_id and private.approved());
create policy "ajouter ses données" on public.records for insert to authenticated with check ((select auth.uid()) = user_id and private.approved());
create policy "modifier ses données" on public.records for update to authenticated using ((select auth.uid()) = user_id and private.approved()) with check ((select auth.uid()) = user_id and private.approved());
create policy "supprimer ses données" on public.records for delete to authenticated using ((select auth.uid()) = user_id and private.approved());

create table public.app_config (
  id int primary key default 1 check (id = 1),
  ai_enabled boolean not null default false,           -- aucune consommation tant que le propriétaire ne l'active pas
  ai_monthly_requests int not null default 200 check (ai_monthly_requests between 0 and 100000)
);
insert into public.app_config default values;
alter table public.app_config enable row level security;

create table public.ai_usage (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  task text not null, model text not null,
  prompt_tokens int not null default 0, completion_tokens int not null default 0,
  ok boolean not null default false
);
create index ai_usage_month on public.ai_usage (created_at, user_id);
alter table public.ai_usage enable row level security;
create policy "sa consommation, ou tout pour l’administrateur" on public.ai_usage for select to authenticated
  using (user_id = (select auth.uid()) or private.is_owner());
revoke all on public.ai_usage, public.app_config from anon;
revoke insert, update, delete, truncate on public.ai_usage from authenticated;

-- L'application devient privée dès qu'un propriétaire existe (évite de s'enfermer dehors avant).
create function public.app_is_private() returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.profiles where role = 'owner') $$;

create function public.set_display_name(name text) returns void language sql security definer set search_path = '' as
$$ update public.profiles set display_name = left(trim(name), 40) where id = (select auth.uid()) $$;

create function public.ai_status() returns table (enabled boolean, used int, quota int) language sql stable security definer set search_path = '' as $$
  select c.ai_enabled, (select count(*)::int from public.ai_usage u where u.user_id = p.id and u.created_at >= date_trunc('month', now())), p.ai_limit
  from public.profiles p, public.app_config c where p.id = (select auth.uid()) and p.status = 'approved'
$$;

-- Réserve une requête avant d'appeler le modèle (verrou : pas de dépassement par des appels simultanés).
create function public.ai_reserve(account uuid, task text, model text) returns bigint language plpgsql security definer set search_path = '' as $$
declare cfg public.app_config; prof public.profiles; mine int; everyone int; ticket bigint;
begin
  select * into cfg from public.app_config where id = 1 for update;
  select * into prof from public.profiles where id = account;
  if prof.id is null or prof.status <> 'approved' then raise exception 'compte non approuvé'; end if;
  if not cfg.ai_enabled then raise exception 'ia désactivée'; end if;
  select count(*) filter (where user_id = account), count(*) into mine, everyone from public.ai_usage where created_at >= date_trunc('month', now());
  if mine >= prof.ai_limit or everyone >= cfg.ai_monthly_requests then raise exception 'quota atteint'; end if;
  insert into public.ai_usage (user_id, task, model) values (account, task, model) returning id into ticket;
  return ticket;
end $$;
revoke execute on function public.ai_reserve(uuid, text, text) from public, anon, authenticated;
grant execute on function public.ai_reserve(uuid, text, text) to service_role;

create function public.admin_accounts() returns table (id uuid, email text, display_name text, pulse_id text, role text, status text,
  confirmed boolean, created_at timestamptz, ai_limit int, ai_requests int, ai_tokens bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_owner() then raise exception 'réservé à l’administrateur' using errcode = '42501'; end if;
  return query select p.id, u.email::text, p.display_name, p.pulse_id, p.role, p.status, u.email_confirmed_at is not null, p.created_at, p.ai_limit,
    count(a.id)::int, coalesce(sum(a.prompt_tokens + a.completion_tokens), 0)::bigint
    from public.profiles p join auth.users u on u.id = p.id
    left join public.ai_usage a on a.user_id = p.id and a.created_at >= date_trunc('month', now())
    group by p.id, u.email, u.email_confirmed_at order by (p.status = 'pending') desc, p.created_at;
end $$;

create function public.admin_set_account(target uuid, new_status text, new_limit int) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_owner() then raise exception 'réservé à l’administrateur' using errcode = '42501'; end if;
  if new_status = 'approved' and not exists (select 1 from auth.users where id = target and email_confirmed_at is not null) then
    raise exception 'adresse e-mail non confirmée';
  end if;
  update public.profiles set status = new_status, ai_limit = new_limit, decided_at = now() where id = target and role <> 'owner';
end $$;

create function public.admin_config() returns public.app_config language plpgsql stable security definer set search_path = '' as $$
declare c public.app_config;
begin
  if not private.is_owner() then raise exception 'réservé à l’administrateur' using errcode = '42501'; end if;
  select * into c from public.app_config where id = 1; return c;
end $$;
create function public.admin_set_config(enabled boolean, requests int) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_owner() then raise exception 'réservé à l’administrateur' using errcode = '42501'; end if;
  update public.app_config set ai_enabled = enabled, ai_monthly_requests = requests where id = 1;
end $$;

-- Notifications (web push) : lisibles uniquement par les fonctions serveur.
create table public.push_config (id int primary key default 1 check (id = 1), public_key text not null, private_key text not null);
alter table public.push_config enable row level security;
revoke all on public.push_config from anon, authenticated;
create table public.push_subscriptions (
  endpoint text primary key check (length(endpoint) < 1000),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  keys jsonb not null check (octet_length(keys::text) < 1000)
);
alter table public.push_subscriptions enable row level security;
create policy "ses abonnements" on public.push_subscriptions for all to authenticated
  using (user_id = (select auth.uid()) and private.approved()) with check (user_id = (select auth.uid()) and private.approved());
revoke all on public.push_subscriptions from anon;

-- PULSE Together --------------------------------------------------------
create table public.friendships (
  requester uuid not null references auth.users (id) on delete cascade,
  addressee uuid not null references auth.users (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  primary key (requester, addressee), check (requester <> addressee)
);
create unique index friendships_pair on public.friendships (least(requester, addressee), greatest(requester, addressee));
create table public.shared_sessions (
  id uuid primary key default gen_random_uuid(),
  host uuid not null default auth.uid() references auth.users (id) on delete cascade,
  code text not null check (code in ('A', 'B', 'C', 'D', 'E1', 'E2', 'E3')),
  location text not null check (location in ('home', 'gym')),
  date date not null, time text not null default '' check (length(time) <= 5),
  minutes int not null default 50 check (minutes between 10 and 180),
  plan jsonb not null default '[]' check (octet_length(plan::text) < 4000),
  status text not null default 'open' check (status in ('open', 'cancelled')),
  updated_at timestamptz not null default now()
);
create table public.shared_participants (
  session_id uuid not null references public.shared_sessions (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  status text not null default 'invited' check (status in ('invited', 'accepted', 'declined', 'left')),
  -- uniquement ce que la personne choisit de partager pour cette séance
  share jsonb not null default '{}' check (octet_length(share::text) < 2000),
  progress jsonb not null default '{"done": []}' check (octet_length(progress::text) < 500),
  updated_at timestamptz not null default now(),
  primary key (session_id, user_id)
);
create table public.shared_proposals (
  id bigint generated always as identity primary key,
  session_id uuid not null references public.shared_sessions (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  slot int not null check (slot between 0 and 20),
  exercise_id text not null check (length(exercise_id) <= 60),
  status text not null default 'open' check (status in ('open', 'accepted', 'declined'))
);

create function private.are_friends(other uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.friendships f join public.profiles p on p.id = other and p.status = 'approved'
    where f.status = 'accepted' and ((f.requester = (select auth.uid()) and f.addressee = other) or (f.addressee = (select auth.uid()) and f.requester = other))) $$;
create function private.is_host(session uuid) returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.shared_sessions where id = session and host = (select auth.uid())) $$;
create function private.in_session(session uuid, statuses text[]) returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.shared_participants where session_id = session and user_id = (select auth.uid()) and status = any (statuses)) $$;

alter table public.friendships enable row level security;
alter table public.shared_sessions enable row level security;
alter table public.shared_participants enable row level security;
alter table public.shared_proposals enable row level security;
revoke all on public.friendships, public.shared_sessions, public.shared_participants, public.shared_proposals from anon;

create policy "voir ses relations" on public.friendships for select to authenticated using (private.approved() and (select auth.uid()) in (requester, addressee));
create policy "accepter une demande reçue" on public.friendships for update to authenticated
  using (private.approved() and addressee = (select auth.uid())) with check (addressee = (select auth.uid()) and status = 'accepted');
create policy "retirer une relation" on public.friendships for delete to authenticated using (private.approved() and (select auth.uid()) in (requester, addressee));
revoke insert, update on public.friendships from authenticated;
grant update (status) on public.friendships to authenticated;

create policy "voir" on public.shared_sessions for select to authenticated
  using (private.approved() and (host = (select auth.uid()) or private.in_session(id, array['invited', 'accepted'])));
create policy "créer" on public.shared_sessions for insert to authenticated with check (private.approved() and host = (select auth.uid()));
create policy "modifier (hôte)" on public.shared_sessions for update to authenticated using (private.approved() and host = (select auth.uid())) with check (host = (select auth.uid()));
create policy "supprimer (hôte)" on public.shared_sessions for delete to authenticated using (private.approved() and host = (select auth.uid()));

create policy "voir les participants" on public.shared_participants for select to authenticated
  using (private.approved() and (user_id = (select auth.uid()) or private.is_host(session_id) or private.in_session(session_id, array['invited', 'accepted'])));
create policy "inviter ses amis" on public.shared_participants for insert to authenticated with check (
  private.approved() and private.is_host(session_id) and
  ((user_id = (select auth.uid())) or (private.are_friends(user_id) and status = 'invited' and share = '{}'::jsonb and progress = '{"done": []}'::jsonb)));
create policy "répondre pour soi" on public.shared_participants for update to authenticated
  using (private.approved() and user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke update on public.shared_participants from authenticated;
grant update (status, share, progress, updated_at) on public.shared_participants to authenticated;

create policy "voir les propositions" on public.shared_proposals for select to authenticated
  using (private.approved() and (private.is_host(session_id) or private.in_session(session_id, array['accepted'])));
create policy "proposer" on public.shared_proposals for insert to authenticated
  with check (private.approved() and user_id = (select auth.uid()) and status = 'open' and private.in_session(session_id, array['accepted']));
create policy "trancher (hôte)" on public.shared_proposals for update to authenticated using (private.approved() and private.is_host(session_id)) with check (private.is_host(session_id));
revoke update on public.shared_proposals from authenticated;
grant update (status) on public.shared_proposals to authenticated;

-- Demande d'ami par identifiant PULSE exact : aucune liste ni recherche partielle.
create function public.friend_request(code text) returns text language plpgsql security definer set search_path = '' as $$
declare target uuid;
begin
  if not private.approved() then raise exception 'compte non approuvé' using errcode = '42501'; end if;
  select id into target from public.profiles where pulse_id = upper(trim(code)) and status = 'approved' and id <> auth.uid();
  if target is null then return 'introuvable'; end if;
  if exists (select 1 from public.friendships where (requester = target and addressee = auth.uid())) then
    update public.friendships set status = 'accepted' where requester = target and addressee = auth.uid(); return 'accepté';
  end if;
  insert into public.friendships (requester, addressee) values (auth.uid(), target) on conflict do nothing;
  return 'envoyé';
end $$;
-- Noms affichés des seules personnes liées (amis, demandes, participants d'une séance commune).
create function public.my_people() returns table (id uuid, display_name text, pulse_id text) language sql stable security definer set search_path = '' as $$
  select p.id, p.display_name, p.pulse_id from public.profiles p where private.approved() and p.id <> (select auth.uid()) and (
    exists (select 1 from public.friendships f where (f.requester = (select auth.uid()) and f.addressee = p.id) or (f.addressee = (select auth.uid()) and f.requester = p.id))
    or exists (select 1 from public.shared_participants a join public.shared_participants b on a.session_id = b.session_id
      where a.user_id = (select auth.uid()) and a.status in ('invited', 'accepted') and b.user_id = p.id))
$$;
revoke execute on function public.friend_request(text), public.my_people(), public.set_display_name(text), public.ai_status(),
  public.admin_accounts(), public.admin_set_account(uuid, text, int), public.admin_config(), public.admin_set_config(boolean, int) from public, anon;
grant execute on function public.friend_request(text), public.my_people(), public.set_display_name(text), public.ai_status(),
  public.admin_accounts(), public.admin_set_account(uuid, text, int), public.admin_config(), public.admin_set_config(boolean, int) to authenticated;

alter publication supabase_realtime add table public.shared_sessions, public.shared_participants, public.shared_proposals, public.profiles;

-- Photos : espace privé, un dossier par compte.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 8388608, array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']);
create policy "ses photos" on storage.objects for all to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text and private.approved())
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text and private.approved());
