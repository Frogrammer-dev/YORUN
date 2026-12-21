-- 공개되는 값은 RPC 반환 목록으로 한정한다. 원본 경로와 운동 시각은 받지 않는다.
create table public.feed_runners (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  nickname text not null default ('러너 ' || upper(left(gen_random_uuid()::text, 6)))
);
create table public.feed_posts (
  id bigint generated always as identity primary key,
  author uuid not null references public.feed_runners on delete cascade,
  body text not null check (length(body) <= 300),
  meters integer not null check (meters between 1 and 1000000),
  seconds integer not null check (seconds between 1 and 604800),
  drawing boolean not null,
  created timestamptz not null default now()
);
create index feed_author on public.feed_posts(author,id desc);
create table public.feed_cheers (
  post bigint references public.feed_posts on delete cascade,
  author uuid references public.feed_runners on delete cascade,
  primary key(post,author)
);
create table public.feed_comments (
  id bigint generated always as identity primary key,
  post bigint not null references public.feed_posts on delete cascade,
  author uuid not null references public.feed_runners on delete cascade,
  body text not null check (length(body) between 1 and 150 and body ~ '[^[:space:]]')
);
create index feed_thread on public.feed_comments(post,id);
alter table public.feed_runners enable row level security;
alter table public.feed_posts enable row level security;
alter table public.feed_comments enable row level security;
alter table public.feed_cheers enable row level security;
revoke all on public.feed_runners, public.feed_posts, public.feed_comments, public.feed_cheers from public,anon,authenticated;

create function public.running_feed(a jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  target bigint := (a->>'id')::bigint;
  result jsonb;
begin
  if me is null then raise sqlstate 'RC401'; end if;
  if a->>'kind' in ('post','comment','cheer') then
    insert into public.feed_runners(owner_id) values(me) on conflict do nothing;
  end if;
  case a->>'kind'
    when 'post' then
      insert into public.feed_posts(author,body,meters,seconds,drawing)
      values(me,btrim(a->>'body'),(a->>'meters')::int,(a->>'seconds')::int,(a->>'drawing')::boolean);
    when 'comment' then
      insert into public.feed_comments(post,author,body) values(target,me,btrim(a->>'body'));
    when 'cheer' then
      if (a->>'on')::boolean then
        insert into public.feed_cheers values(target,me) on conflict do nothing;
      else
        delete from public.feed_cheers where post=target and author=me;
      end if;
    when 'remove','eraseComment' then
      if a->>'kind'='remove' then
        delete from public.feed_posts where id=target and author=me;
      else
        delete from public.feed_comments where id=target and author=me;
      end if;
      if not found then raise sqlstate 'RC404'; end if;
    when 'list' then
      select coalesce(jsonb_agg(to_jsonb(items) order by items.id desc),'[]') into result from (
        select p.id,r.nickname,p.author=me as mine,p.body,p.meters,p.seconds,p.drawing,p.created,
          (select count(*) from public.feed_cheers where post=p.id) as cheers,
          exists(select from public.feed_cheers where post=p.id and author=me) as liked,
          (select count(*) from public.feed_comments where post=p.id) as comments
        from public.feed_posts p join public.feed_runners r on r.owner_id=p.author
        where (a->>'before' is null or p.id < (a->>'before')::bigint)
          and (a->>'filter'='all' or (a->>'filter'='mine' and p.author=me)
            or (a->>'filter'='drawing' and p.drawing))
        order by p.id desc limit 21
      ) items;
      return result;
    when 'thread' then
      select coalesce(jsonb_agg(to_jsonb(items) order by items.id),'[]') into result from (
        select c.id,r.nickname,c.author=me as mine,c.body from public.feed_comments c
        join public.feed_runners r on r.owner_id=c.author where c.post=target
        and (a->>'before' is null or c.id < (a->>'before')::bigint)
        order by c.id desc limit 51
      ) items;
      return result;
    else raise sqlstate 'RC400';
  end case;
  return 'true'::jsonb;
exception when foreign_key_violation then raise sqlstate 'RC404';
end;
$$;
revoke all on function public.running_feed(jsonb) from public,anon;
grant execute on function public.running_feed(jsonb) to authenticated;
