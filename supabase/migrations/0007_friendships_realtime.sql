-- les demandes d'ami arrivent en direct ; la politique RLS de lecture s'applique aux diffusions
alter publication supabase_realtime add table public.friendships;
