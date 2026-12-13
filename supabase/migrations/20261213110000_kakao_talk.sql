-- 카톡알림 4차: 통과한 솔라피 문구와 잇기 — 고른 카톡 채널(kakao_settings.channel_id · channel_name), 문구마다 이음(kakao_templates.talk),
-- 보낸 종류 ATA(알림톡), 이은 문구로 시험 줄을 차지하는 함수 하나(kakao_claim_talk)
-- (spec kakao-alimtalk REQ-11327 · AC-11324.6 · AC-11323.3, design.md 3-8, ADR-080)
--
-- 실행: 20261212120000_kakao_late.sql 뒤에 한 번. 두 번 돌려도 그대로다(칸은 없을 때만 만들고, 검사는 같은 이름으로 갈아 끼우고, 함수는 바꿔 쓴다.
-- 이은 문구 · 고른 채널 · 보낸 기록은 다시 돌려도 남는다).
-- 관문: 이 파일을 먼저 넣고 그다음 사이트에 올린다(없으면 새 사이트의 카톡알림 화면이 E-KAKAO-READ다). 이 파일만 먼저 들어간 동안 옛 사이트는
-- 그대로 돈다. 다만 손으로 적는 '솔라피 문구 번호' 칸만 저장되지 않는다(이음 없이 번호만 있으면 DB가 거절한다 — 시험판에서 쓰인 적 없는 칸이다).
-- 안 건드리는 것: 예약 탭 표와 그 트리거, 정책, 저장된 카톡 줄 · 고친 문구 글.
--
-- 무엇을 왜: 알림톡은 심사를 통과한 글로만 나가서, 글이 아니라 솔라피 문구 번호 + 빈칸 값으로 보낸다. 그래서 우리 문구마다 어느 솔라피 문구인지(solapi_id),
-- 어느 채널인지, 빈칸마다 우리 칸 다섯 중 무엇을 넣을지(talk)를 둔다. 번호 · 이름 · 짝뿐이다 — 솔라피 열쇠 · 남은 돈 · 전화번호는 칸이 없다.
-- 환자에게 나가는 길은 여전히 없다: 방식은 rec · me뿐이고, 보내는 것은 비트 PC 도우미가 자기에게 저장된 시험 번호로만 한다.
--
-- 되돌리기: 사이트만 되돌리면 된다(옛 사이트는 새 칸을 모른다). 되돌린 동안 이은 문구의 번호를 지우려면
-- alter table public.kakao_templates drop constraint kakao_templates_talk_pair; 를 먼저 한다

-- ① 고른 카톡 채널(번호 · 이름만, 사람이 설정에서 고른다) ──────────────────────────────────────
alter table public.kakao_settings add column if not exists channel_id text check (channel_id ~ '^[A-Za-z0-9_-]{1,64}$');
alter table public.kakao_settings add column if not exists channel_name text check (char_length(channel_name) <= 40);

-- ② 문구마다 솔라피 문구와 이음 ──────────────────────────────────────────────────────
-- talk = {"channelId": 채널 번호, "vars": {솔라피 빈칸 이름: 우리 칸 이름}, "title": 강조 제목 | null, "sub": 작은 제목 | null}
alter table public.kakao_templates add column if not exists talk jsonb;

-- 전에 손으로 적은 번호(이음 없음)는 비운다. 아래 '함께' 검사보다 먼저여야 한다. 이은 줄은 talk가 있어 건드리지 않는다
update public.kakao_templates set solapi_id = null where solapi_id is not null and talk is null;

alter table public.kakao_templates drop constraint if exists kakao_templates_talk_pair;
alter table public.kakao_templates add constraint kakao_templates_talk_pair check ((solapi_id is null) = (talk is null));

-- 모양: 정해 둔 네 칸만, 빈칸 짝은 우리 칸 다섯 중 하나만(한 번에 하나씩 보게 case로 적는다 — 묶음이 아닌 값에서 멈추지 않게)
alter table public.kakao_templates drop constraint if exists kakao_templates_talk_shape;
alter table public.kakao_templates add constraint kakao_templates_talk_shape check (
  case
    when talk is null then true
    when jsonb_typeof(talk) <> 'object' or octet_length(talk::text) > 4096 then false
    when not talk ?& array['channelId', 'vars', 'title', 'sub'] or talk - array['channelId', 'vars', 'title', 'sub'] <> '{}'::jsonb then false
    when jsonb_typeof(talk -> 'channelId') <> 'string' or jsonb_typeof(talk -> 'vars') <> 'object'
      or jsonb_typeof(talk -> 'title') not in ('string', 'null') or jsonb_typeof(talk -> 'sub') not in ('string', 'null') then false
    else (talk ->> 'channelId') ~ '^[A-Za-z0-9_-]{1,64}$'
      and not talk @? 'strict $.vars.keyvalue().value ? (@.type() != "string" || !(@ == "환자명" || @ == "병원명" || @ == "예약일시" || @ == "진료항목" || @ == "병원전화"))'
  end
);

-- ③ 보낸 종류에 ATA(알림톡) 더하기 ───────────────────────────────────────────────────
alter table public.kakao_msgs drop constraint if exists kakao_msgs_msg_type_check;
alter table public.kakao_msgs add constraint kakao_msgs_msg_type_check check (msg_type in ('SMS', 'LMS', 'ATA'));

-- ④ 차지 · 결과 적기 ──────────────────────────────────────────────────────────────

-- 시각이 된 줄 정리(안에서만 부름): 앞 파일의 몸통 그대로에 하루 10건 셈만 고쳤다. 카톡만 보내는 열쇠로는 안 이은 문구(문자)를 못 보내
-- 도우미가 솔라피를 부르지 않고 거절한다(E-KAKAO-TEMPLATE, 종류 없음). 그 줄까지 세면 한 통도 안 나간 채 10건이 차서 시험 카톡도 막힌다.
-- 종류가 ATA인 거절은 도우미도 자기 10건에 세므로 그대로 센다. 아래 두 차지 함수도 같은 셈이다
create or replace function public.kakao_settle(p_hospital uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  s public.kakao_settings;
  v_day date;
  v_sent integer; -- 오늘 보내려고 한 시험(결과와 상관없이. 도우미가 부르지도 않은 줄은 뺀다)
  v_left integer; -- 그날 한도까지 남은 수(null = 한도 없음)
  v_took integer;
begin
  select * into s from public.kakao_settings k where k.hospital_id = p_hospital for update;
  if not found or not s.enabled then
    return;
  end if;
  delete from public.kakao_msgs m where m.hospital_id = p_hospital and m.due_day < (v_today - interval '1 year')::date;
  -- 보냈는지 모르는 줄은 다시 보내지 않는다
  update public.kakao_msgs m set state = 'unsure', done_at = now()
   where m.hospital_id = p_hospital and m.state = 'going' and m.claimed_at < now() - interval '10 minutes';
  select count(*) into v_sent from public.kakao_msgs m
   where m.hospital_id = p_hospital and m.due_day >= v_today - 1 and m.mode = 'me'
     and m.claimed_at >= v_today::timestamp at time zone 'Asia/Seoul'
     and (m.code is distinct from 'E-KAKAO-TEMPLATE' or m.msg_type is not null);

  for v_day in
    select distinct m.due_day from public.kakao_msgs m
     where m.hospital_id = p_hospital and m.state = 'wait' and m.due_at <= now() order by 1
  loop
    if s.resumed_day = v_day then
      v_left := null;
    elsif s.paused_day = v_day then
      v_left := 0;
    else
      select greatest(s.day_limit - count(*), 0) into v_left from public.kakao_msgs m
       where m.hospital_id = p_hospital and m.due_day = v_day and m.state in ('going', 'rec', 'sent', 'arrived', 'fail', 'unsure');
    end if;

    -- 멈춘 날이 아니면: 'me'는 2시간 넘게 지난 줄을 보내지 않고, 'rec'이거나 시험 문자 10건을 다 쓴 날은 남은 한도만큼 기록만 남긴다
    if s.paused_day is distinct from v_day or s.resumed_day = v_day then
      if s.mode = 'me' then
        update public.kakao_msgs m set state = 'late', done_at = now()
         where m.hospital_id = p_hospital and m.state = 'wait' and m.due_day = v_day and m.due_at < now() - interval '2 hours';
      end if;
      if s.mode = 'rec' or v_sent >= 10 then
        update public.kakao_msgs m
           set state = 'rec', mode = s.mode, why = case when s.mode = 'me' then 'me-cap' end, done_at = m.due_at
         where m.id in (select w.id from public.kakao_msgs w
                         where w.hospital_id = p_hospital and w.state = 'wait' and w.due_day = v_day and w.due_at <= now()
                         order by w.due_at, w.person, w.stage
                         limit v_left);
        get diagnostics v_took = row_count;
        v_left := v_left - v_took;
      end if;
    end if;

    -- 한도가 다 찼는데 시각이 된 줄이 남음: 지난 날이면 보내지 않고 끝(held), 오늘이면 멈추고 대기로 둔다
    if v_left = 0 then
      if v_day < v_today then
        update public.kakao_msgs m set state = 'held', done_at = now()
         where m.hospital_id = p_hospital and m.state = 'wait' and m.due_day = v_day;
      elsif exists (select 1 from public.kakao_msgs m
                     where m.hospital_id = p_hospital and m.state = 'wait' and m.due_day = v_day and m.due_at <= now()) then
        update public.kakao_settings k set paused_day = v_today where k.hospital_id = p_hospital and k.paused_day is distinct from v_today;
      end if;
    end if;
  end loop;
end
$$;

-- 한 줄 차지하기(보내는 PC, 방식 'me'일 때만): 앞 파일의 몸통 그대로에 솔라피 문구 번호 · 이음을 함께 준다(안 이은 문구면 둘 다 null).
-- 이은 문구면 보내는 PC가 알림톡으로, 아니면 문자로 보낸다
create or replace function public.kakao_claim(p_pc text, p_test boolean)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.kakao_who(coalesce(p_test, false));
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  s public.kakao_settings;
  v_id uuid;
begin
  if p_pc is null or p_pc !~ '^[0-9a-f]{16}$' then
    raise exception 'kakao: bad pc' using errcode = '22023';
  end if;
  select * into s from public.kakao_settings k where k.hospital_id = v_hospital for update;
  if not found or not s.enabled or s.mode <> 'me' or s.pc_tag is distinct from p_pc then
    return null;
  end if;
  -- 늦은 줄·한도·10건을 먼저 처리하고 멈췄는지 다시 본다
  perform public.kakao_settle(v_hospital);
  if exists (select 1 from public.kakao_settings k where k.hospital_id = v_hospital and k.paused_day = v_today)
     or (select count(*) from public.kakao_msgs m
          where m.hospital_id = v_hospital and m.due_day >= v_today - 1 and m.mode = 'me'
            and m.claimed_at >= v_today::timestamp at time zone 'Asia/Seoul'
            and (m.code is distinct from 'E-KAKAO-TEMPLATE' or m.msg_type is not null)) >= 10 then
    return null;
  end if;
  if coalesce(p_test, false) then
    v_id := gen_random_uuid();
    insert into public.kakao_msgs (id, hospital_id, person, day, stage, template, due_at, state, mode, claimed_at)
    values (v_id, v_hospital, 't:' || left(replace(v_id::text, '-', ''), 12), v_today, 'test', 'pre', now(), 'going', 'me', now());
  else
    select m.id into v_id
      from public.kakao_msgs m
      join public.kakao_templates t on t.hospital_id = m.hospital_id and t.id = m.template
     where m.hospital_id = v_hospital and m.state = 'wait' and m.due_at <= now()
     order by m.due_at, m.person, m.stage
     limit 1
       for update of m skip locked;
    if not found then
      return null;
    end if;
    update public.kakao_msgs m set state = 'going', mode = 'me', claimed_at = now() where m.id = v_id;
  end if;
  return (select to_jsonb(m) - 'hospital_id' || jsonb_build_object('body', t.body, 'solapi_id', t.solapi_id, 'talk', t.talk)
            from public.kakao_msgs m
            join public.kakao_templates t on t.hospital_id = m.hospital_id and t.id = m.template
           where m.id = v_id);
end
$$;

-- 고른 이은 문구로 시험 줄 만들어 바로 차지하기(원장): 이름 · 차트번호 없음. 이어지지 않은 문구면 22023(문자로 새지 않게).
-- 보내는 PC · 방식 · 멈춤 · 하루 10건 검사는 kakao_claim과 같고 같은 셈을 쓴다(못 하면 null)
create or replace function public.kakao_claim_talk(p_pc text, p_template text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.kakao_who(true);
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_id uuid := gen_random_uuid();
  s public.kakao_settings;
begin
  if p_pc is null or p_pc !~ '^[0-9a-f]{16}$' then
    raise exception 'kakao: bad pc' using errcode = '22023';
  end if;
  if not exists (select 1 from public.kakao_templates t where t.hospital_id = v_hospital and t.id = p_template and t.talk is not null) then
    raise exception 'kakao: template not linked' using errcode = '22023';
  end if;
  select * into s from public.kakao_settings k where k.hospital_id = v_hospital for update;
  if not found or not s.enabled or s.mode <> 'me' or s.pc_tag is distinct from p_pc then
    return null;
  end if;
  perform public.kakao_settle(v_hospital);
  if exists (select 1 from public.kakao_settings k where k.hospital_id = v_hospital and k.paused_day = v_today)
     or (select count(*) from public.kakao_msgs m
          where m.hospital_id = v_hospital and m.due_day >= v_today - 1 and m.mode = 'me'
            and m.claimed_at >= v_today::timestamp at time zone 'Asia/Seoul'
            and (m.code is distinct from 'E-KAKAO-TEMPLATE' or m.msg_type is not null)) >= 10 then
    return null;
  end if;
  insert into public.kakao_msgs (id, hospital_id, person, day, stage, template, due_at, state, mode, claimed_at)
  values (v_id, v_hospital, 't:' || left(replace(v_id::text, '-', ''), 12), v_today, 'test', p_template, now(), 'going', 'me', now());
  return (select to_jsonb(m) - 'hospital_id' || jsonb_build_object('body', t.body, 'solapi_id', t.solapi_id, 'talk', t.talk)
            from public.kakao_msgs m
            join public.kakao_templates t on t.hospital_id = m.hospital_id and t.id = m.template
           where m.id = v_id);
end
$$;

-- 결과 적기(보내는 PC): 앞 파일의 몸통 그대로에 종류 ATA를 더했다
create or replace function public.kakao_report(p_id uuid, p_pc text, p_arrived boolean, p_type text, p_code text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.kakao_who(false);
  s public.kakao_settings;
begin
  s := public.kakao_lock(v_hospital);
  if p_id is null or p_pc is null or p_pc !~ '^[0-9a-f]{16}$' or p_arrived is null
     or p_type not in ('SMS', 'LMS', 'ATA') or p_code !~ '^E-[A-Z0-9-]{1,40}$' then
    raise exception 'kakao: bad report' using errcode = '22023';
  end if;
  if s.pc_tag is distinct from p_pc then
    return false;
  end if;
  update public.kakao_msgs m
     set state = case when p_code = 'E-KAKAO-NET' and not p_arrived and p_type is null then 'unsure'
                      when p_code is not null then 'fail' when p_arrived then 'arrived' else 'sent' end,
         msg_type = p_type, code = p_code, done_at = now()
   where m.id = p_id and m.hospital_id = v_hospital and m.state in ('going', 'unsure');
  return found;
end
$$;

-- ⑤ 권한 ───────────────────────────────────────────────────────────────────────
-- 정책(원장만 고치기 · 데스크 읽기만 · 보는 중 쓰기 없음)은 앞 파일 그대로 새 칸에도 걸린다. 칸 고치기 권한만 더한다
grant update (channel_id, channel_name) on table public.kakao_settings to authenticated;
grant insert (talk), update (talk) on table public.kakao_templates to authenticated;

-- Supabase는 새 함수에 anon · authenticated 실행 권한을 준다 — 거두고 로그인한 사람만(함수가 원장인지 다시 본다). 고친 두 함수는 앞 파일의 권한 그대로다
revoke all on function public.kakao_claim_talk(text, text) from public, anon, authenticated;
grant execute on function public.kakao_claim_talk(text, text) to authenticated;
