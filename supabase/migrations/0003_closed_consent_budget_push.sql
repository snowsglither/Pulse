-- Fermé par défaut, consentements, budget IA et notifications.
create or replace function public.app_is_private() returns boolean language sql stable security definer set search_path = '' as $$ select true $$;

-- Consentements distincts : données de santé en ligne, puis envoi au modèle d'IA.
alter table public.profiles add column health_consent_at timestamptz, add column ai_consent_at timestamptz,
  add column ai_budget_usd numeric(8,2) not null default 5 check (ai_budget_usd between 0 and 1000);
alter table public.profiles drop constraint profiles_ai_limit_check;
alter table public.profiles add constraint profiles_ai_limit_check check (ai_limit between 0 and 100000);
alter table public.profiles alter column ai_limit set default 300;
update public.profiles set ai_limit = 300 where ai_limit = 40;

create function public.give_consent(kind text, granted boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  if kind = 'health' then
    update public.profiles p set health_consent_at = case when granted then now() end, ai_consent_at = case when granted then p.ai_consent_at end where p.id = auth.uid();
  elsif kind = 'ai' then
    update public.profiles p set ai_consent_at = case when granted then now() end where p.id = auth.uid();
  end if;
end $$;
create function private.consented() returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.profiles where id = (select auth.uid()) and status = 'approved' and health_consent_at is not null) $$;
grant execute on function private.consented() to authenticated;

-- Lire et supprimer restent possibles après retrait du consentement ; écrire ne l'est plus.
drop policy "ajouter ses données" on public.records;
drop policy "modifier ses données" on public.records;
create policy "ajouter ses données" on public.records for insert to authenticated with check ((select auth.uid()) = user_id and private.consented());
create policy "modifier ses données" on public.records for update to authenticated using ((select auth.uid()) = user_id and private.approved()) with check ((select auth.uid()) = user_id and private.consented());
drop policy "ses photos" on storage.objects;
create policy "ses photos : lire" on storage.objects for select to authenticated using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text and private.approved());
create policy "ses photos : supprimer" on storage.objects for delete to authenticated using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text and private.approved());
create policy "ses photos : ajouter" on storage.objects for insert to authenticated with check (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text and private.consented());
create policy "ses photos : remplacer" on storage.objects for update to authenticated using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text and private.consented()) with check (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Budget IA : en nombre de demandes et en dollars, par compte et au total.
alter table public.app_config add column ai_monthly_budget_usd numeric(8,2) not null default 10 check (ai_monthly_budget_usd between 0 and 10000);
alter table public.app_config alter column ai_monthly_requests set default 3000;
update public.app_config set ai_monthly_requests = 3000 where ai_monthly_requests = 200;
alter table public.ai_usage add column cost_usd numeric(12,6) not null default 0;

drop function public.ai_reserve(uuid, text, text);
create function public.ai_reserve(account uuid, task text, model text, estimate numeric) returns bigint language plpgsql security definer set search_path = '' as $$
declare cfg public.app_config; prof public.profiles; mine int; everyone int; spent_mine numeric; spent_all numeric; ticket bigint;
begin
  select * into cfg from public.app_config c where c.id = 1 for update;
  select * into prof from public.profiles p where p.id = account;
  if prof.id is null or prof.status <> 'approved' then raise exception 'compte non approuvé'; end if;
  if prof.ai_consent_at is null then raise exception 'consentement requis'; end if;
  if not cfg.ai_enabled then raise exception 'ia désactivée'; end if;
  select count(*) filter (where u.user_id = account), count(*), coalesce(sum(u.cost_usd) filter (where u.user_id = account), 0), coalesce(sum(u.cost_usd), 0)
    into mine, everyone, spent_mine, spent_all from public.ai_usage u where u.created_at >= date_trunc('month', now());
  if mine >= prof.ai_limit or everyone >= cfg.ai_monthly_requests then raise exception 'quota atteint'; end if;
  if spent_mine + estimate > prof.ai_budget_usd or spent_all + estimate > cfg.ai_monthly_budget_usd then raise exception 'budget atteint'; end if;
  insert into public.ai_usage (user_id, task, model, cost_usd) values (account, ai_reserve.task, ai_reserve.model, estimate) returning id into ticket;
  return ticket;
end $$;
revoke execute on function public.ai_reserve(uuid, text, text, numeric) from public, anon, authenticated;
grant execute on function public.ai_reserve(uuid, text, text, numeric) to service_role;

drop function public.ai_status();
create function public.ai_status() returns table (enabled boolean, used int, quota int, cost numeric, budget numeric, consent boolean)
language sql stable security definer set search_path = '' as $$
  select c.ai_enabled, count(u.id)::int, p.ai_limit, coalesce(sum(u.cost_usd), 0), p.ai_budget_usd, p.ai_consent_at is not null
  from public.profiles p cross join public.app_config c
  left join public.ai_usage u on u.user_id = p.id and u.created_at >= date_trunc('month', now())
  where p.id = (select auth.uid()) and p.status = 'approved' group by c.ai_enabled, p.ai_limit, p.ai_budget_usd, p.ai_consent_at
$$;

drop function public.admin_accounts();
create function public.admin_accounts() returns table (id uuid, email text, display_name text, pulse_id text, role text, status text,
  confirmed boolean, created_at timestamptz, ai_limit int, ai_budget numeric, ai_requests int, ai_tokens bigint, ai_cost numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_owner() then raise exception 'réservé à l’administrateur' using errcode = '42501'; end if;
  return query select p.id, u.email::text, p.display_name, p.pulse_id, p.role, p.status, u.email_confirmed_at is not null, p.created_at, p.ai_limit, p.ai_budget_usd,
    count(a.id)::int, coalesce(sum(a.prompt_tokens + a.completion_tokens), 0)::bigint, coalesce(sum(a.cost_usd), 0)
    from public.profiles p join auth.users u on u.id = p.id
    left join public.ai_usage a on a.user_id = p.id and a.created_at >= date_trunc('month', now())
    group by p.id, u.email, u.email_confirmed_at order by (p.status = 'pending') desc, p.created_at;
end $$;
drop function public.admin_set_account(uuid, text, int);
create function public.admin_set_account(target uuid, new_status text, new_limit int, new_budget numeric) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_owner() then raise exception 'réservé à l’administrateur' using errcode = '42501'; end if;
  if new_status = 'approved' and not exists (select 1 from auth.users u where u.id = target and u.email_confirmed_at is not null) then
    raise exception 'adresse e-mail non confirmée';
  end if;
  update public.profiles p set ai_limit = new_limit, ai_budget_usd = new_budget where p.id = target;
  update public.profiles p set status = new_status, decided_at = now() where p.id = target and p.role <> 'owner';
end $$;
drop function public.admin_set_config(boolean, int);
create function public.admin_set_config(enabled boolean, requests int, budget numeric) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_owner() then raise exception 'réservé à l’administrateur' using errcode = '42501'; end if;
  update public.app_config a set ai_enabled = enabled, ai_monthly_requests = requests, ai_monthly_budget_usd = budget where a.id = 1;
end $$;
revoke execute on function public.give_consent(text, boolean), public.ai_status(), public.admin_accounts(),
  public.admin_set_account(uuid, text, int, numeric), public.admin_set_config(boolean, int, numeric) from public, anon;
grant execute on function public.give_consent(text, boolean), public.ai_status(), public.admin_accounts(),
  public.admin_set_account(uuid, text, int, numeric), public.admin_set_config(boolean, int, numeric) to authenticated;

-- Notifications : seuls les services de notification des navigateurs sont acceptés comme destination.
alter table public.push_subscriptions add constraint push_endpoint_known check (
  endpoint ~ '^https://(web\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)/');
-- Anti-répétition des notifications.
create table public.push_log (
  sender uuid not null references auth.users (id) on delete cascade,
  recipient uuid not null references auth.users (id) on delete cascade,
  tag text not null, sent_at timestamptz not null default now(),
  primary key (sender, recipient, tag)
);
alter table public.push_log enable row level security;
revoke all on public.push_log from anon, authenticated;
