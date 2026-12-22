-- 피드 글에 달린 그림(위치를 뺀 상대 모양)을 글쓴이가 고른 경우에만 붙인다.
-- 이 파일을 먼저 적용하고 앱을 배포한다. 이전 앱은 이 변경 뒤에도 그대로 동작한다.
begin;

-- 선 1~20개, 점은 모두 합쳐 2~300개, 좌표는 0~1000 정수. 위경도처럼 소수가 있는 값은 받지 않는다.
create function public.feed_shape_ok(s jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  line jsonb;
  pt jsonb;
  total int := 0;
begin
  if jsonb_typeof(s) <> 'array' or jsonb_array_length(s) not between 1 and 20 then return false; end if;
  for line in select value from jsonb_array_elements(s) loop
    if jsonb_typeof(line) <> 'array' or jsonb_array_length(line) not between 2 and 300 then return false; end if;
    total := total + jsonb_array_length(line);
    if total > 300 then return false; end if;
    for pt in select value from jsonb_array_elements(line) loop
      if jsonb_typeof(pt) <> 'array' or jsonb_array_length(pt) <> 2 then return false; end if;
      if (pt->>0) !~ '^([0-9]{1,3}|1000)$' or (pt->>1) !~ '^([0-9]{1,3}|1000)$'
        or jsonb_typeof(pt->0) <> 'number' or jsonb_typeof(pt->1) <> 'number' then return false; end if;
    end loop;
  end loop;
  return true;
end;
$$;
revoke all on function public.feed_shape_ok(jsonb) from public,anon,authenticated;

alter table public.feed_posts
  add column shape jsonb,
  add constraint feed_post_shape check (shape is null or coalesce(public.feed_shape_ok(shape),false));

alter function public.running_feed(jsonb) rename to running_feed_v2;
revoke all on function public.running_feed_v2(jsonb) from public,anon,authenticated;

create function public.running_feed(a jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  drawn jsonb := nullif(a->'shape','null'::jsonb);
  result jsonb;
begin
  if me is null then raise sqlstate 'RC401'; end if;
  case a->>'kind'
    when 'post' then
      if drawn is not null and not coalesce(public.feed_shape_ok(drawn),false) then raise sqlstate 'RC400'; end if;
      insert into public.feed_runners(owner_id) values(me) on conflict do nothing;
      insert into public.feed_posts(author,body,meters,seconds,drawing,shape)
      values(me,btrim(a->>'body'),(a->>'meters')::int,(a->>'seconds')::int,(a->>'drawing')::boolean,drawn);
      return 'true'::jsonb;
    when 'hideShape' then
      update public.feed_posts set shape=null where id=(a->>'id')::bigint and author=me;
      if not found then raise sqlstate 'RC404'; end if;
      return 'true'::jsonb;
    when 'list' then
      select coalesce(jsonb_agg(item.value || jsonb_build_object('shape',p.shape) order by item.ordinality),'[]') into result
      from jsonb_array_elements(public.running_feed_v2(a)) with ordinality as item
      left join public.feed_posts p on p.id=(item.value->>'id')::bigint;
      return result;
    else return public.running_feed_v2(a);
  end case;
end;
$$;
revoke all on function public.running_feed(jsonb) from public,anon;
grant execute on function public.running_feed(jsonb) to authenticated;

commit;
