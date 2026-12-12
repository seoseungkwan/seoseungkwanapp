-- 카톡알림 3차: 정기 주사 명단에서 고른 분께 보낼 줄 — 문구 '지난 예정일 안내'(late), 단계 late, 화면이 부르는 함수 하나(kakao_add_late)
-- (spec kakao-alimtalk REQ-11321 · AC-11301.4 · AC-11305.1 · AC-11319.2, design.md 3-7, ADR-075)
--
-- 실행: 20261212100000_kakao_alimtalk.sql 뒤에 한 번. 두 번 돌려도 그대로다(함수는 바꿔 쓰고, 제약은 같은 이름으로 갈아 끼우고, 문구는 없을 때만 넣는다).
-- 관문: 이 파일을 먼저 넣고 그다음 사이트에 올린다(없으면 정기 주사의 [카톡 보내기]만 안 된다). 이 파일만 먼저 들어간 동안 옛 사이트는
-- 문구 목록에 '지난 예정일 안내'가 하나 더 보일 뿐이다.
-- 안 건드리는 것: 예약 탭 표와 그 트리거, 표의 칸 · 권한 · 정책, 저장된 카톡 줄 · 고친 문구.
--
-- 무엇을 왜: 정기 주사 명단에는 예정일이 이미 지난 분이 많다. 그분들 글은 '예정일이 지나 알려 드립니다'여야 하고, 예정일 전에 안내(one)를 만든 분도
-- 지난 뒤 한 번 더 보낼 수 있어야 한다 — 그래서 단계를 나눈다. 같은 예정일 · 같은 단계는 고유 열쇠(kakao_msgs_one)가 그대로 한 번만 되게 막는다.
-- 시험판이라 환자에게 나가는 길은 여전히 없다(방식 rec · me뿐). 받는 것은 차트번호 · 예정일 · 문구 id뿐이고 이름 · 전화 · 근거 문구는 자리가 없다.
--
-- 되돌리기: 사이트를 먼저 되돌린 뒤 drop function public.kakao_add_late(date, text, jsonb); (단계 · 문구는 남아도 해가 없다)

-- ① 단계 목록에 late 더하기 ──────────────────────────────────────────────────────
alter table public.kakao_msgs drop constraint if exists kakao_msgs_stage_check;
alter table public.kakao_msgs add constraint kakao_msgs_stage_check check (stage in ('ok', 'pre', 'day', 'one', 'late', 'test'));
alter table public.kakao_msgs drop constraint if exists kakao_msgs_no_name;
alter table public.kakao_msgs add constraint kakao_msgs_no_name check (name is null or stage not in ('one', 'late', 'test'));

-- ② 문구 '지난 예정일 안내' ─────────────────────────────────────────────────────────

-- 처음 열기(원장): 앞 파일의 몸통 그대로에 late 한 줄을 더했다. sort가 inj와 같아 id 차례로 바로 뒤에 온다.
-- 문구가 20개 다 찬 의원이면 late만 건너뛴다(카톡알림은 그대로 열린다)
create or replace function public.kakao_start()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.kakao_who(true);
begin
  insert into public.kakao_settings (hospital_id) values (v_hospital) on conflict do nothing;
  -- 글은 승인된 시안(docs/mockups/kakao-alimtalk/index.html) 그대로
  insert into public.kakao_templates (hospital_id, id, name, body, builtin, sort) values
    (v_hospital, 'ok', '예약 확정 안내', E'안녕하세요 {환자명}님, {병원명}입니다.\n\n아래와 같이 예약되었습니다.\n\n▶ 예약 일시: {예약일시}\n▶ 진료 항목: {진료항목}\n\n변경이나 취소는 {병원전화}로 전화 주세요.', true, 0),
    (v_hospital, 'pre', '예약 전날 안내', E'안녕하세요 {환자명}님, {병원명}입니다.\n\n내일은 내원 예정일입니다.\n\n▶ 예약 일시: {예약일시}\n▶ 진료 항목: {진료항목}\n\n변경이나 취소는 {병원전화}로 전화 주세요.', true, 1),
    (v_hospital, 'day', '예약 당일 안내', E'안녕하세요 {환자명}님, {병원명}입니다.\n\n오늘은 내원 예정일입니다.\n\n▶ 예약 일시: {예약일시}\n▶ 진료 항목: {진료항목}\n\n조심히 오세요.', true, 2),
    (v_hospital, 'inj', '주사 예정일 안내', E'안녕하세요 {환자명}님, {병원명}입니다.\n\n주사 치료 예정일을 알려 드립니다.\n\n▶ 예정일: {예약일시}\n\n시간을 정하시려면 {병원전화}로 전화 주세요.', true, 3),
    (v_hospital, 'fu', '진료 예정일 안내', E'안녕하세요 {환자명}님, {병원명}입니다.\n\n진료 예정일을 알려 드립니다.\n\n▶ 예정일: {예약일시}\n\n시간을 정하시려면 {병원전화}로 전화 주세요.', true, 4)
  on conflict do nothing;
  insert into public.kakao_templates (hospital_id, id, name, body, builtin, sort)
  select v_hospital, 'late', '지난 예정일 안내', E'안녕하세요 {환자명}님, {병원명}입니다.\n\n주사 치료 예정일이 지나 알려 드립니다.\n\n▶ 예정일: {예약일시}\n\n시간을 정하시려면 {병원전화}로 전화 주세요.', true, 3
   where (select count(*) from public.kakao_templates t where t.hospital_id = v_hospital) < 20
  on conflict do nothing;
  if exists (select 1 from public.kakao_settings k where k.hospital_id = v_hospital and k.enabled) then
    perform public.kakao_replan_days(v_hospital, null);
  end if;
  return (select to_jsonb(k) from public.kakao_settings k where k.hospital_id = v_hospital);
end
$$;

-- 이미 켠 의원에도 한 줄(다 찬 의원은 건너뛴다). 고친 문구는 건드리지 않는다
insert into public.kakao_templates (hospital_id, id, name, body, builtin, sort)
select k.hospital_id, 'late', '지난 예정일 안내', E'안녕하세요 {환자명}님, {병원명}입니다.\n\n주사 치료 예정일이 지나 알려 드립니다.\n\n▶ 예정일: {예약일시}\n\n시간을 정하시려면 {병원전화}로 전화 주세요.', true, 3
  from public.kakao_settings k
 where (select count(*) from public.kakao_templates t where t.hospital_id = k.hospital_id) < 20
on conflict do nothing;

-- ③ 정기 주사 명단에서 고른 분의 보낼 줄 만들기(원장 · 데스크) ─────────────────────────────────

-- 항목마다 차트번호 · 예정일 · 문구 id만 받는다. 예정일이 오늘보다 앞이면 단계 late, 아니면 one이다(오실 날 칸 = 그 예정일).
-- 보낼 때: now면 바로(p_send 없음), pre · day면 p_send(오늘이나 내일)의 설정 시각이고 아직 안 지났어야 한다.
-- 한 분은 먼저 온 한 줄만. 그 예정일에 산 예약이 있는 분과 이미 만든 분(취소 · 보내지 않기는 빼고)은 만들지 않는다.
-- {made 만든 수, appt 예약이 있어 뺀 수, again 이미 있어 뺀 수(같은 분 두 번 포함)}를 준다 — kakao_add_one과 같다
create or replace function public.kakao_add_late(p_send date, p_when text, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.kakao_who(false);
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  s public.kakao_settings;
  v_due timestamptz;
  v_total integer;
  v_days date[];
  v_appt integer;
  v_made integer;
begin
  s := public.kakao_lock(v_hospital);
  if p_when is null or p_when not in ('pre', 'day', 'now') or (p_when = 'now') <> (p_send is null)
     or p_send < v_today or p_send > v_today + 1 or p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'kakao: bad request' using errcode = '22023';
  end if;
  v_total := jsonb_array_length(p_items);
  v_due := case p_when when 'pre' then (p_send + s.pre_at) at time zone 'Asia/Seoul'
                       when 'day' then (p_send + s.day_at) at time zone 'Asia/Seoul'
                       else now() end;
  if v_total not between 1 and 200 or (p_when <> 'now' and v_due <= now())
     or exists (select 1 from jsonb_array_elements(p_items) as e (item) where jsonb_typeof(e.item) <> 'object') then
    raise exception 'kakao: bad request' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) as e (item)
     where e.item - 'chart' - 'day' - 'template' <> '{}'::jsonb
        or jsonb_typeof(e.item -> 'chart') is distinct from 'string' or (e.item ->> 'chart') !~ '^[0-9]{1,10}$'
        or jsonb_typeof(e.item -> 'day') is distinct from 'string' or (e.item ->> 'day') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
        or not exists (select 1 from public.kakao_templates t where t.hospital_id = v_hospital and t.id = e.item ->> 'template')
  ) then
    raise exception 'kakao: bad item' using errcode = '22023';
  end if;
  -- 모양은 맞지만 없는 날짜(2월 31일)도 틀린 값으로 돌려준다
  begin
    select array_agg(distinct (e.item ->> 'day')::date) into v_days from jsonb_array_elements(p_items) as e (item);
  exception when datetime_field_overflow then
    raise exception 'kakao: bad item' using errcode = '22023';
  end;
  if exists (select 1 from unnest(v_days) as d (day) where d.day < v_today - 730 or d.day > v_today + 366) then
    raise exception 'kakao: bad item' using errcode = '22023';
  end if;

  with item as (
    select distinct on (public.kakao_person(e.item ->> 'chart', ''))
           public.kakao_person(e.item ->> 'chart', '') as person, e.item ->> 'chart' as chart, (e.item ->> 'day')::date as day, e.item ->> 'template' as template
      from jsonb_array_elements(p_items) with ordinality as e (item, n)
     order by public.kakao_person(e.item ->> 'chart', ''), e.n
  ), busy as (
    select distinct i.person from item i join public.kakao_alive(v_hospital, v_days) v on v.person = i.person and v.day = i.day
  ), made as (
    insert into public.kakao_msgs as m (hospital_id, person, chart, day, stage, template, due_at)
    select v_hospital, i.person, i.chart, i.day, case when i.day < v_today then 'late' else 'one' end, i.template, v_due
      from item i where i.person not in (select b.person from busy b)
     order by i.person
    on conflict on constraint kakao_msgs_one do update
       set state = 'wait', why = null, done_at = null, template = excluded.template, due_at = excluded.due_at
     where m.state in ('cancel', 'skip')
    returning 1
  )
  select (select count(*) from busy), (select count(*) from made) into v_appt, v_made;
  perform public.kakao_settle(v_hospital);
  return jsonb_build_object('made', v_made, 'appt', v_appt, 'again', v_total - v_made - v_appt);
end
$$;

-- Supabase는 새 함수에 anon · authenticated 실행 권한을 준다 — 거두고 로그인한 사람만(함수가 병원을 다시 본다). kakao_start는 앞 파일의 권한 그대로다
revoke all on function public.kakao_add_late(date, text, jsonb) from public, anon, authenticated;
grant execute on function public.kakao_add_late(date, text, jsonb) to authenticated;
