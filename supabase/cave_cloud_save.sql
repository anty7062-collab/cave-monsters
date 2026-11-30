-- 晶洞怪獸:雲端存檔
-- 在 Supabase 的 SQL Editor 貼上整段後按 Run(只需要執行一次)。
-- 存檔用「雲端代碼」的雜湊值當鑰匙,不需要登入;資料表本身不開放直接讀寫,只能透過下面兩個函式。

create table if not exists public.cave_cloud_saves (
  code_hash text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.cave_cloud_saves enable row level security;
revoke all on public.cave_cloud_saves from anon, authenticated;

create or replace function public.cave_cloud_save(p_code text, p_data jsonb, p_prev timestamptz default null, p_force boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  k text := regexp_replace(upper(coalesce(p_code, '')), '[^A-Z0-9]', '', 'g');
  h text;
  cur timestamptz;
  t timestamptz := now();
begin
  if length(k) < 16 or length(k) > 32 then raise exception 'bad code'; end if;
  if pg_column_size(p_data) > 400000 then raise exception 'save too large'; end if;
  h := encode(sha256(convert_to(k, 'UTF8')), 'hex');
  select updated_at into cur from public.cave_cloud_saves where code_hash = h;
  if cur is not null and not p_force and (p_prev is null or cur > p_prev + interval '1 second') then
    return jsonb_build_object('conflict', true, 'at', cur);
  end if;
  insert into public.cave_cloud_saves (code_hash, data, updated_at) values (h, p_data, t)
  on conflict (code_hash) do update set data = excluded.data, updated_at = excluded.updated_at;
  return jsonb_build_object('at', t);
end;
$$;

create or replace function public.cave_cloud_load(p_code text)
returns jsonb
language sql
security definer
set search_path = public
as $$
  select jsonb_build_object('data', data, 'at', updated_at)
  from public.cave_cloud_saves
  where code_hash = encode(sha256(convert_to(regexp_replace(upper(coalesce(p_code, '')), '[^A-Z0-9]', '', 'g'), 'UTF8')), 'hex');
$$;

revoke all on function public.cave_cloud_save(text, jsonb, timestamptz, boolean) from public;
revoke all on function public.cave_cloud_load(text) from public;
grant execute on function public.cave_cloud_save(text, jsonb, timestamptz, boolean) to anon, authenticated;
grant execute on function public.cave_cloud_load(text) to anon, authenticated;
