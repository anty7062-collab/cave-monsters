-- 晶洞怪獸:手機通知
-- 在 Supabase 的 SQL Editor 貼上整段後按 Run(只需要執行一次)。
-- 資料表不開放直接讀寫,只能透過下面的函式;同一個房間每種通知 1 分鐘內最多送一次。

create table if not exists public.cave_push_subs (
  endpoint text primary key,
  sub jsonb not null,
  room text not null,
  dev text not null,
  updated_at timestamptz not null default now()
);
create index if not exists cave_push_subs_room on public.cave_push_subs (room);
create table if not exists public.cave_push_log (
  room text not null,
  dev text not null,
  kind text not null,
  sent_at timestamptz not null default now()
);
alter table public.cave_push_subs enable row level security;
alter table public.cave_push_log enable row level security;
revoke all on public.cave_push_subs from anon, authenticated;
revoke all on public.cave_push_log from anon, authenticated;

create or replace function public.cave_push_register(p_room text, p_dev text, p_sub jsonb)
returns boolean language plpgsql security definer set search_path = public as $$
declare ep text := p_sub->>'endpoint';
begin
  if p_room is null or length(p_room) < 1 or length(p_room) > 16 then raise exception 'bad room'; end if;
  if p_dev is null or length(p_dev) < 8 or length(p_dev) > 40 then raise exception 'bad dev'; end if;
  if ep is null or ep not like 'https://%' or length(ep) > 1000 or pg_column_size(p_sub) > 4000 then raise exception 'bad sub'; end if;
  delete from public.cave_push_subs where dev = p_dev and endpoint <> ep;
  insert into public.cave_push_subs (endpoint, sub, room, dev, updated_at) values (ep, p_sub, p_room, p_dev, now())
  on conflict (endpoint) do update set sub = excluded.sub, room = excluded.room, dev = excluded.dev, updated_at = now();
  return true;
end; $$;

create or replace function public.cave_push_unregister(p_dev text)
returns boolean language sql security definer set search_path = public as $$
  delete from public.cave_push_subs where dev = p_dev; select true;
$$;

create or replace function public.cave_push_targets(p_room text, p_dev text, p_kind text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.cave_push_log where room = p_room and kind = p_kind and sent_at > now() - interval '1 minute') then
    return '[]'::jsonb;
  end if;
  insert into public.cave_push_log (room, dev, kind) values (p_room, coalesce(p_dev, ''), p_kind);
  delete from public.cave_push_log where sent_at < now() - interval '1 day';
  return coalesce((select jsonb_agg(sub) from public.cave_push_subs where room = p_room and dev <> coalesce(p_dev, '')), '[]'::jsonb);
end; $$;

create or replace function public.cave_push_remove(p_endpoint text)
returns boolean language sql security definer set search_path = public as $$
  delete from public.cave_push_subs where endpoint = p_endpoint; select true;
$$;

revoke all on function public.cave_push_register(text, text, jsonb) from public;
revoke all on function public.cave_push_unregister(text) from public;
revoke all on function public.cave_push_targets(text, text, text) from public;
revoke all on function public.cave_push_remove(text) from public;
grant execute on function public.cave_push_register(text, text, jsonb) to anon, authenticated;
grant execute on function public.cave_push_unregister(text) to anon, authenticated;
grant execute on function public.cave_push_targets(text, text, text) to anon, authenticated;
grant execute on function public.cave_push_remove(text) to anon, authenticated;
