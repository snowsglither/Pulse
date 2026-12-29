-- Les séances communes ne sont plus limitées aux anciens modèles : code libre et nom lisible par les invités.
alter table public.shared_sessions drop constraint shared_sessions_code_check;
alter table public.shared_sessions add constraint shared_sessions_code_check check (length(code) between 1 and 60);
alter table public.shared_sessions add column name text not null default '' check (length(name) <= 40);
