-- Traductions de la bibliothèque (une ligne par fiche et par langue), jeton de travail ponctuel,
-- position et vérification des fiches de connaissances. Le contenu des fiches corrigées est dans la base.
create table public.exercise_translations (
  exercise_id text not null check (length(exercise_id) <= 60),
  lang text not null check (lang ~ '^[a-z]{2}$'),
  name text not null check (length(name) between 1 and 90),
  description text not null default '' check (length(description) <= 1600),
  method text not null default 'gemma4 (traduction automatique, non relue)',
  created_at timestamptz not null default now(),
  primary key (exercise_id, lang)
);
alter table public.exercise_translations enable row level security;
create policy translations_read on public.exercise_translations for select to authenticated using (true);
create policy translations_write on public.exercise_translations for all to authenticated using ((select private.is_owner())) with check ((select private.is_owner()));
revoke all on public.exercise_translations from anon;

create table public.job_tokens (name text primary key, token text not null);
alter table public.job_tokens enable row level security;
revoke all on public.job_tokens from anon, authenticated;

alter table public.knowledge
  add column stance text not null default 'selon le contexte' check (stance in ('recommandé','selon le contexte','controversé','potentiellement dangereux')),
  add column checked text not null default 'résumé' check (checked in ('texte intégral','résumé','non vérifiable'));

drop function public.search_knowledge(text);
create function public.search_knowledge(query text) returns table (title text, body text, evidence text, risk text, sources jsonb, status text, stance text, checked text)
language sql stable security invoker set search_path = '' as $$
  with q as (select replace(plainto_tsquery('french', query)::text, '&', '|')::tsquery as v)
  select k.title, k.body, k.evidence, k.risk, k.sources, k.status, k.stance, k.checked from public.knowledge k, q
  where k.status <> 'propose' and numnode(q.v) > 0 and k.search @@ q.v order by ts_rank(k.search, q.v) desc limit 3
$$;
revoke execute on function public.search_knowledge(text) from public, anon;
grant execute on function public.search_knowledge(text) to authenticated, service_role;
