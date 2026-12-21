-- 기존 피드의 소유자 키 대신 별도의 공개 식별자를 사용한다.
alter table public.feed_runners
  add column runner uuid not null default gen_random_uuid() unique,
  add column bio text not null default '' check (length(bio)<=100),
  add column region text not null default '' check (length(region)<=12),
  add constraint runner_name check (length(btrim(nickname)) between 1 and 20);
create table public.runner_follows (
  fan uuid references public.feed_runners(owner_id) on delete cascade,
  idol uuid references public.feed_runners(owner_id) on delete cascade,
  primary key(fan,idol), check(fan<>idol)
);
create index runner_followers on public.runner_follows(idol);
create table public.run_crews (
  id bigint generated always as identity primary key,
  leader uuid not null references public.feed_runners(owner_id) on delete cascade,
  title text not null check(length(btrim(title)) between 1 and 30),
  region text not null check(length(btrim(region)) between 1 and 12),
  intro text not null check(length(intro)<=150)
);
create table public.crew_members (
  crew bigint references public.run_crews on delete cascade,
  member uuid references public.feed_runners(owner_id) on delete cascade,
  primary key(crew,member)
);
create table public.run_meets (
  id bigint generated always as identity primary key,
  host uuid not null references public.feed_runners(owner_id) on delete cascade,
  crew bigint references public.run_crews on delete cascade,
  title text not null check(length(btrim(title)) between 1 and 40),
  region text not null check(length(btrim(region)) between 1 and 12),
  place text not null check(length(btrim(place)) between 1 and 60),
  starts timestamptz not null check(isfinite(starts)),
  km numeric(5,1) not null check(km between 0.1 and 200),
  capacity int not null check(capacity between 2 and 50)
);
create index run_meets_time on public.run_meets(starts,id);
create index run_meets_crew on public.run_meets(crew);
create table public.meet_members (
  meet bigint references public.run_meets on delete cascade,
  member uuid references public.feed_runners(owner_id) on delete cascade,
  primary key(meet,member)
);
alter table public.runner_follows enable row level security;
alter table public.run_crews enable row level security;
alter table public.crew_members enable row level security;
alter table public.run_meets enable row level security;
alter table public.meet_members enable row level security;
revoke all on public.runner_follows,public.run_crews,public.crew_members,public.run_meets,public.meet_members from public,anon,authenticated;

alter function public.running_feed(jsonb) rename to running_feed_v1;
revoke all on function public.running_feed_v1(jsonb) from public,anon,authenticated;

create function public.running_feed(a jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  who uuid := me;
  op text := a->>'kind';
  target bigint := (a->>'id')::bigint;
  team bigint := (a->>'crew')::bigint;
  area text := coalesce(a->>'region','');
  meeting public.run_meets%rowtype;
  result jsonb;
  skip_rows int := greatest(0,(a->>'offset')::int);
begin
  if me is null then raise sqlstate 'RC401'; end if;
  if op in ('post','comment','cheer','remove','eraseComment') then
    return public.running_feed_v1(a);
  end if;
  if op not in ('list','thread','crews','meets','people') then
    insert into public.feed_runners(owner_id) values(me) on conflict do nothing;
  end if;
  if a->>'runner' is not null then
    select owner_id into who from public.feed_runners where runner=(a->>'runner')::uuid;
    if not found then raise sqlstate 'RC404'; end if;
  end if;
  case op
    when 'list' then
      select coalesce(jsonb_agg(to_jsonb(items) order by items.id desc),'[]') into result from (
        select p.id,r.runner,r.nickname,p.author=me as mine,p.body,p.meters,p.seconds,p.drawing,p.created,
          (select count(*) from public.feed_cheers where post=p.id) as cheers,
          exists(select from public.feed_cheers where post=p.id and author=me) as liked,
          (select count(*) from public.feed_comments where post=p.id) as comments
        from public.feed_posts p join public.feed_runners r on r.owner_id=p.author
        where (a->>'before' is null or p.id < (a->>'before')::bigint)
          and (a->>'filter'='all' or (a->>'filter'='mine' and p.author=me)
            or (a->>'filter'='following' and exists(select from public.runner_follows where fan=me and idol=p.author))
            or (a->>'filter'='drawing' and p.drawing))
        order by p.id desc limit 21
      ) items;
    when 'thread' then
      select coalesce(jsonb_agg(to_jsonb(items) order by items.id),'[]') into result from (
        select c.id,r.runner,r.nickname,c.author=me as mine,c.body from public.feed_comments c
        join public.feed_runners r on r.owner_id=c.author where c.post=target
        and (a->>'before' is null or c.id < (a->>'before')::bigint)
        order by c.id desc limit 51
      ) items;
    when 'profile' then
      select jsonb_build_object('runner',runner,'nickname',nickname,'bio',bio,'region',region,'mine',who=me,
        'followed',exists(select from public.runner_follows where fan=me and idol=who),
        'following',(select count(*) from public.runner_follows where fan=who),
        'followers',(select count(*) from public.runner_follows where idol=who),
        'posts',(select count(*) from public.feed_posts where author=who),
        'meters',(select coalesce(sum(meters),0) from public.feed_posts where author=who))
        into result from public.feed_runners where owner_id=who;
    when 'saveProfile' then
      update public.feed_runners set nickname=btrim(a->>'nickname'),bio=btrim(a->>'bio'),region=area where owner_id=me;
    when 'follow' then
      if who=me then raise sqlstate 'RC400' using message='자기 자신은 팔로우할 수 없어요.'; end if;
      if (a->>'on')::boolean then
        insert into public.runner_follows values(me,who) on conflict do nothing;
      else delete from public.runner_follows where fan=me and idol=who; end if;
    when 'people' then
      select coalesce(jsonb_agg(to_jsonb(items) order by items.nickname,items.runner),'[]') into result from (
        select r.runner,r.nickname,r.region from public.feed_runners r
        where case a->>'group'
          when 'following' then exists(select from public.runner_follows where fan=me and idol=r.owner_id)
          when 'followers' then exists(select from public.runner_follows where idol=me and fan=r.owner_id)
          when 'crew' then exists(select from public.crew_members where crew=target and member=me)
            and exists(select from public.crew_members where crew=target and member=r.owner_id)
          when 'meet' then exists(select from public.meet_members where meet=target and member=me)
            and exists(select from public.meet_members where meet=target and member=r.owner_id)
          else false end
        order by r.nickname,r.runner limit 21 offset skip_rows
      ) items;
    when 'crews' then
      select coalesce(jsonb_agg(to_jsonb(items) order by items.id desc),'[]') into result from (
        select c.id,c.title,c.intro,c.region,c.leader=me as mine,r.runner,r.nickname,
          (select count(*) from public.crew_members where crew=c.id) as members,
          exists(select from public.crew_members where crew=c.id and member=me) as joined
        from public.run_crews c join public.feed_runners r on r.owner_id=c.leader
        where (area='' or c.region=area) and (not coalesce((a->>'joined')::boolean,false)
          or exists(select from public.crew_members where crew=c.id and member=me))
        order by c.id desc limit 21 offset skip_rows
      ) items;
    when 'createCrew' then
      insert into public.run_crews(leader,title,region,intro) values(me,btrim(a->>'title'),area,btrim(a->>'intro')) returning id into target;
      insert into public.crew_members values(target,me);
    when 'membership','disband' then
      perform from public.run_crews where id=target for update;
      if not found then raise sqlstate 'RC404'; end if;
      if op='disband' then
        delete from public.run_crews where id=target and leader=me;
        if not found then raise sqlstate 'RC404'; end if;
      elsif (a->>'on')::boolean then
        insert into public.crew_members values(target,me) on conflict do nothing;
      else
        perform from public.crew_members where crew=target and member=me for update;
        if exists(select from public.run_crews where id=target and leader=me)
          or exists(select from public.run_meets where crew=target and host=me and starts>now())
          then raise sqlstate 'RC400' using message='운영 중인 크루나 예정된 주최 모임을 먼저 정리해 주세요.'; end if;
        delete from public.meet_members where member=me and meet in
          (select id from public.run_meets where crew=target and starts>now());
        delete from public.crew_members where crew=target and member=me;
      end if;
    when 'meets' then
      select coalesce(jsonb_agg(to_jsonb(items) order by items.starts,items.id),'[]') into result from (
        select m.id,m.title,m.region,m.place,m.starts,m.km,m.capacity,m.host=me as mine,r.runner,r.nickname,
          m.crew,c.title as club,
          (select count(*) from public.meet_members where meet=m.id) as members,
          exists(select from public.meet_members where meet=m.id and member=me) as joined
        from public.run_meets m join public.feed_runners r on r.owner_id=m.host
        left join public.run_crews c on c.id=m.crew
        where m.starts>now() and (area='' or area=m.region) and (team is null or team=m.crew)
          and (m.crew is null or exists(select from public.crew_members where crew=m.crew and member=me))
          and (not coalesce((a->>'joined')::boolean,false) or exists(select from public.meet_members where meet=m.id and member=me))
        order by m.starts,m.id limit 21 offset skip_rows
      ) items;
    when 'createMeet' then
      if team is not null then
        perform from public.crew_members where crew=team and member=me for update;
        if not found then raise sqlstate 'RC404'; end if;
      end if;
      if (a->>'starts')::timestamptz<=now() then raise sqlstate 'RC400' using message='앞으로 달릴 시간을 선택해 주세요.'; end if;
      insert into public.run_meets(host,crew,title,region,place,starts,km,capacity)
        values(me,team,btrim(a->>'title'),area,btrim(a->>'place'),(a->>'starts')::timestamptz,
          (a->>'km')::numeric,(a->>'capacity')::int) returning id into target;
      insert into public.meet_members values(target,me);
    when 'attend','cancelMeet' then
      select * into meeting from public.run_meets where id=target for update;
      if not found then raise sqlstate 'RC404'; end if;
      if op='cancelMeet' then
        delete from public.run_meets where id=target and host=me;
        if not found then raise sqlstate 'RC404'; end if;
      elsif meeting.host=me or meeting.starts<=now() then
        raise sqlstate 'RC400' using message='참여 상태를 변경할 수 없어요.';
      elsif (a->>'on')::boolean then
        if meeting.crew is not null then
          perform from public.crew_members where crew=meeting.crew and member=me for update;
          if not found then raise sqlstate 'RC404'; end if;
        end if;
        if exists(select from public.meet_members where meet=target and member=me) then return 'true'::jsonb; end if;
        if (select count(*) from public.meet_members where meet=target)>=meeting.capacity then
          raise sqlstate 'RC400' using message='모집이 마감됐어요. 다른 모임을 찾아보세요.'; end if;
        insert into public.meet_members values(target,me);
      else delete from public.meet_members where meet=target and member=me; end if;
    else raise sqlstate 'RC400';
  end case;
  return coalesce(result,'true'::jsonb);
exception when foreign_key_violation then raise sqlstate 'RC404';
end;
$$;
revoke all on function public.running_feed(jsonb) from public,anon;
grant execute on function public.running_feed(jsonb) to authenticated;
