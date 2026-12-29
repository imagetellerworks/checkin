-- 팝업 설문 쿠폰: Supabase 설정
-- 쓰는 법: Supabase의 SQL Editor에 이 파일 내용을 모두 붙여 넣고 Run을 한 번 누릅니다.
-- 여러 번 실행해도 이미 쌓인 기록은 지워지지 않습니다.
--
-- 권한 원칙
--   손님(anon)          : 표를 직접 읽거나 쓸 수 없고, 아래 guest_ 함수로만 자기 휴대폰 것을 다룹니다.
--   클라이언트(로그인)   : 자기가 만든 행사와 그 행사의 상점, 응답, 쿠폰만 봅니다.

begin;

-- ---------- 표 ----------

create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users (id) on delete cascade,
  slug text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 10),   -- 입구 QR 주소에 들어감
  name text not null check (char_length(name) between 1 and 60),
  -- [{ "id", "type": "one" | "many" | "text", "required", "q", "options": [] }]
  questions jsonb not null default '[]' check (jsonb_typeof(questions) = 'array'),
  is_open boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.stores (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  coupon text not null check (char_length(coupon) between 1 and 60),
  pin text not null check (pin ~ '^[0-9]{4}$'),                       -- 직원 암호. 손님에게는 절대 내보내지 않음
  token text not null unique default replace(gen_random_uuid()::text, '-', ''),   -- 상점 QR에 들어감
  given boolean not null default false,                               -- 손님에게 드리는 묶음에 넣을지
  created_at timestamptz not null default now()
);

create table if not exists public.guests (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  no int not null,
  device text not null check (char_length(device) between 20 and 80),  -- 휴대폰마다 만든 임의의 값. 손님의 열쇠 역할
  answers jsonb,
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  unique (event_id, device),
  unique (event_id, no)
);

create table if not exists public.coupons (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  guest_id uuid not null references public.guests (id) on delete cascade,
  store_id uuid not null references public.stores (id),                -- 쿠폰을 드린 상점은 지울 수 없음
  store_name text not null,                                            -- 드릴 때의 내용을 적어 둠
  coupon text not null,
  used_at timestamptz,
  used_by text check (used_by in ('qr', 'pin')),
  tries int not null default 0,
  created_at timestamptz not null default now(),
  unique (guest_id, store_id)
);

create index if not exists events_owner on public.events (owner);
create index if not exists stores_event on public.stores (event_id);
create index if not exists coupons_event on public.coupons (event_id);
create index if not exists coupons_store on public.coupons (store_id);

-- ---------- 권한 ----------

alter table public.events enable row level security;
alter table public.stores enable row level security;
alter table public.guests enable row level security;
alter table public.coupons enable row level security;

revoke all on public.events, public.stores, public.guests, public.coupons from anon, authenticated;
grant select, delete on public.events, public.stores, public.guests to authenticated;
grant insert (name, questions, is_open), update (name, questions, is_open) on public.events to authenticated;
grant insert (event_id, name, coupon, pin, given), update (name, coupon, pin, given) on public.stores to authenticated;
grant select on public.coupons to authenticated;

drop policy if exists own_events on public.events;
create policy own_events on public.events for all to authenticated
  using (owner = (select auth.uid())) with check (owner = (select auth.uid()));

drop policy if exists own_stores on public.stores;
create policy own_stores on public.stores for all to authenticated
  using (event_id in (select id from public.events where owner = (select auth.uid())))
  with check (event_id in (select id from public.events where owner = (select auth.uid())));

drop policy if exists own_guests on public.guests;
create policy own_guests on public.guests for all to authenticated
  using (event_id in (select id from public.events where owner = (select auth.uid())));

drop policy if exists own_coupons on public.coupons;
create policy own_coupons on public.coupons for select to authenticated
  using (event_id in (select id from public.events where owner = (select auth.uid())));

-- ---------- 손님용 함수 ----------

-- 손님 한 명의 지금 상태. 밖에서는 부를 수 없고 아래 함수들이 씀
create or replace function public.guest_view(g public.guests) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'no', g.no,
    'answered', g.answered_at is not null,
    'event', jsonb_build_object('name', e.name, 'open', e.is_open, 'questions', e.questions),
    'given', (select count(*) from public.stores s where s.event_id = e.id and s.given),
    'coupons', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'store_id', c.store_id, 'store', c.store_name, 'coupon', c.coupon,
        'used_at', c.used_at, 'used_by', c.used_by, 'locked', c.tries >= 5) order by s.created_at, s.id)
      from public.coupons c join public.stores s on s.id = c.store_id where c.guest_id = g.id), '[]'::jsonb))
  from public.events e where e.id = g.event_id
$$;

-- 입구 QR을 찍음: 이 휴대폰이 처음이면 번호를 주고, 아니면 전에 하던 상태를 돌려줌
create or replace function public.guest_start(p_slug text, p_device text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e public.events; g public.guests;
begin
  select * into e from public.events where slug = p_slug;
  if not found then return jsonb_build_object('error', 'no_event'); end if;

  select * into g from public.guests where event_id = e.id and device = p_device;
  if not found then
    if not e.is_open then return jsonb_build_object('error', 'closed'); end if;
    if p_device is null or char_length(p_device) not between 20 and 80 then return jsonb_build_object('error', 'bad_device'); end if;
    perform 1 from public.events where id = e.id for update;            -- 동시에 와도 번호가 겹치지 않게 줄 세움
    insert into public.guests (event_id, device, no)
      values (e.id, p_device, (select coalesce(max(no), 0) + 1 from public.guests where event_id = e.id))
      on conflict (event_id, device) do nothing;
    select * into g from public.guests where event_id = e.id and device = p_device;
  end if;
  return public.guest_view(g);
end $$;

-- 설문 제출: 답을 확인해 저장하고, 정해 둔 상점의 쿠폰을 한꺼번에 드림. 두 번 보내도 쿠폰은 한 묶음
create or replace function public.guest_submit(p_slug text, p_device text, p_answers jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e public.events; g public.guests; q jsonb; a jsonb; clean jsonb := '{}'; missing jsonb := '[]';
begin
  select * into e from public.events where slug = p_slug;
  if not found then return jsonb_build_object('error', 'no_event'); end if;
  select * into g from public.guests where event_id = e.id and device = p_device for update;
  if not found then return jsonb_build_object('error', 'no_guest'); end if;
  if g.answered_at is not null then return public.guest_view(g); end if;
  if not e.is_open then return jsonb_build_object('error', 'closed'); end if;
  if not exists (select 1 from public.stores where event_id = e.id and given) then return jsonb_build_object('error', 'not_ready'); end if;

  for q in select value from jsonb_array_elements(e.questions) loop
    a := p_answers -> (q ->> 'id');
    if a is null or jsonb_typeof(a) <> 'array' then a := '[]'; end if;
    if q ->> 'type' = 'text' then
      select coalesce(jsonb_agg(t), '[]') into a
        from (select left(btrim(value), 200) as t from jsonb_array_elements_text(a) limit 1) x where t <> '';
    else   -- 지금 있는 선택지만 받음
      select coalesce(jsonb_agg(o.value order by o.ordinality), '[]') into a
        from jsonb_array_elements(q -> 'options') with ordinality o where a @> jsonb_build_array(o.value);
      if q ->> 'type' = 'one' and jsonb_array_length(a) > 1 then a := jsonb_build_array(a -> 0); end if;
    end if;
    if (q ->> 'required')::boolean and jsonb_array_length(a) = 0
       and (q ->> 'type' = 'text' or jsonb_array_length(q -> 'options') > 0) then
      missing := missing || jsonb_build_array(q ->> 'id');
    end if;
    clean := clean || jsonb_build_object(q ->> 'id', a);
  end loop;
  if jsonb_array_length(missing) > 0 then return jsonb_build_object('error', 'missing', 'missing', missing); end if;

  update public.guests set answers = clean, answered_at = now() where id = g.id returning * into g;
  insert into public.coupons (event_id, guest_id, store_id, store_name, coupon)
    select e.id, g.id, s.id, s.name, s.coupon from public.stores s
    where s.event_id = e.id and s.given order by s.created_at, s.id limit 3;
  return public.guest_view(g);
end $$;

-- 상점 QR을 찍음: 그 상점의 쿠폰일 때만, 한 번만 사용 처리
create or replace function public.guest_use_qr(p_device text, p_coupon uuid, p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.coupons; s public.stores;
begin
  select x.* into c from public.coupons x join public.guests g on g.id = x.guest_id
    where x.id = p_coupon and g.device = p_device for update of x;
  if not found then return jsonb_build_object('error', 'no_coupon'); end if;
  if c.used_at is not null then return jsonb_build_object('error', 'used', 'used_at', c.used_at); end if;
  select * into s from public.stores where token = p_token;
  if not found then return jsonb_build_object('error', 'not_store_qr'); end if;
  if s.id <> c.store_id then return jsonb_build_object('error', 'wrong_store', 'store', s.name); end if;
  update public.coupons set used_at = now(), used_by = 'qr' where id = c.id returning * into c;
  return jsonb_build_object('used_at', c.used_at, 'used_by', c.used_by);
end $$;

-- 예비 방법: 직원이 손님 휴대폰에 암호를 누름. 다섯 번 틀리면 그 쿠폰은 QR로만
create or replace function public.guest_use_pin(p_device text, p_coupon uuid, p_pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.coupons;
begin
  select x.* into c from public.coupons x join public.guests g on g.id = x.guest_id
    where x.id = p_coupon and g.device = p_device for update of x;
  if not found then return jsonb_build_object('error', 'no_coupon'); end if;
  if c.used_at is not null then return jsonb_build_object('error', 'used', 'used_at', c.used_at); end if;
  if c.tries >= 5 then return jsonb_build_object('error', 'locked'); end if;
  if not exists (select 1 from public.stores where id = c.store_id and pin = p_pin) then
    update public.coupons set tries = tries + 1 where id = c.id returning * into c;
    return jsonb_build_object('error', case when c.tries >= 5 then 'locked' else 'wrong_pin' end, 'left', 5 - c.tries);
  end if;
  update public.coupons set used_at = now(), used_by = 'pin' where id = c.id returning * into c;
  return jsonb_build_object('used_at', c.used_at, 'used_by', c.used_by);
end $$;

-- 휴대폰 기본 카메라로 상점 QR을 찍어 들어왔을 때: 어느 행사, 어느 상점인지
create or replace function public.guest_store(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_build_object('slug', e.slug, 'store_id', s.id, 'store', s.name)
    from public.stores s join public.events e on e.id = s.event_id where s.token = p_token),
    jsonb_build_object('error', 'not_store_qr'))
$$;

-- ---------- 클라이언트용 함수 ----------

-- 결과를 한 번에 받음 (표를 직접 읽으면 1,000줄에서 잘리므로). 권한 규칙이 그대로 적용됨
create or replace function public.event_result(p_event uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'guests', coalesce((select jsonb_agg(jsonb_build_object('no', no, 'at', created_at, 'answered_at', answered_at, 'answers', answers) order by no)
      from public.guests where event_id = p_event), '[]'::jsonb),
    'coupons', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'no', g.no, 'store_id', c.store_id, 'store', c.store_name, 'coupon', c.coupon,
        'used_at', c.used_at, 'used_by', c.used_by) order by g.no, c.created_at)
      from public.coupons c join public.guests g on g.id = c.guest_id where c.event_id = p_event), '[]'::jsonb))
$$;

-- 잘못 처리한 쿠폰을 되돌림. 자기 행사의 쿠폰만
create or replace function public.coupon_undo(p_coupon uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.coupons c set used_at = null, used_by = null, tries = 0
    from public.events e where c.id = p_coupon and e.id = c.event_id and e.owner = auth.uid();
  return found;
end $$;

-- 함수는 기본으로 누구나 부를 수 있으므로 모두 닫고 필요한 것만 엶
revoke all on function public.guest_view(public.guests), public.guest_start(text, text), public.guest_submit(text, text, jsonb),
  public.guest_use_qr(text, uuid, text), public.guest_use_pin(text, uuid, text), public.guest_store(text),
  public.event_result(uuid), public.coupon_undo(uuid) from public, anon, authenticated;
grant execute on function public.guest_start(text, text), public.guest_submit(text, text, jsonb),
  public.guest_use_qr(text, uuid, text), public.guest_use_pin(text, uuid, text), public.guest_store(text) to anon, authenticated;
grant execute on function public.event_result(uuid), public.coupon_undo(uuid) to authenticated;

commit;

-- 바뀐 내용을 웹 주소 쪽에 바로 알림
notify pgrst, 'reload schema';
select '설정이 끝났습니다' as "결과";
