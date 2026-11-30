-- 晶洞怪獸:信箱登入的雲端存檔
-- 在 Supabase 的 SQL Editor 貼上整段後按 Run(只需要執行一次)。
-- 每個登入的帳號只能讀寫自己那一筆存檔。

create table if not exists public.cave_user_saves (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null check (pg_column_size(data) < 400000),
  updated_at timestamptz not null default now()
);
alter table public.cave_user_saves enable row level security;
revoke all on public.cave_user_saves from anon;
grant select, insert, update, delete on public.cave_user_saves to authenticated;

drop policy if exists cave_user_saves_select on public.cave_user_saves;
drop policy if exists cave_user_saves_insert on public.cave_user_saves;
drop policy if exists cave_user_saves_update on public.cave_user_saves;
drop policy if exists cave_user_saves_delete on public.cave_user_saves;
create policy cave_user_saves_select on public.cave_user_saves for select to authenticated using (auth.uid() = user_id);
create policy cave_user_saves_insert on public.cave_user_saves for insert to authenticated with check (auth.uid() = user_id);
create policy cave_user_saves_update on public.cave_user_saves for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy cave_user_saves_delete on public.cave_user_saves for delete to authenticated using (auth.uid() = user_id);
