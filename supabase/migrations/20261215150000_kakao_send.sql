-- 카톡알림 6차: 환자 탭 명단에서 체크한 환자에게 알림톡 보내기 — 방식 'live'와 켜는 조건 셋, 한 분 차지하는 함수 하나(kakao_send_claim)
-- (spec kakao-fu-send REQ-15001 · REQ-15002, design.md 2, ADR-089)
--
-- 실행: 20261215100000_kakao_template_delete.sql 뒤에 한 번. 두 번 돌려도 그대로다(칸은 없을 때만 만들고, 검사는 같은 이름으로 갈아 끼우고, 함수 ·
-- 트리거는 바꿔 쓴다. 고른 방식 · 켠 날 · 보낸 기록은 다시 돌려도 남는다).
-- 관문: 이 파일을 먼저 넣고 그다음 사이트에 올린다. 이 파일만 먼저 들어간 동안 옛 사이트는 그대로 돈다.
-- 안 건드리는 것: 예약 탭 표와 그 트리거, 정책, 저장된 줄.
--
-- 무엇을 왜: 환자에게 나간 카톡은 되돌릴 수 없다. 그래서 켜는 조건 · 밤 시간 · 하루 한도 · 켠 첫날 5명 · 한 분 한 날 한 번을 화면이 아니라 여기서 막는다.
-- 서버에는 차트번호 · 날 · 문구 · 명단 종류 · 결과만 온다(이름 · 전화는 비트 PC 도우미가 비트에서 읽고 여기에는 오지 않는다).
-- 저절로 만든 줄(예약 안내 · 환자 탭 기록)은 'live'에서도 기록만 남는다. 두 차지 함수(kakao_claim · kakao_claim_talk)는 방식이 'me'일 때만 주므로
-- 고치지 않아도 null이다. 예약 트리거는 단계 ok · pre · day와 대기인 one만 바꿔서 단계 send는 예약을 취소하거나 옮겨도 그대로다.
--
-- 되돌리기: 먼저 방식을 'rec'으로 바꾸고(update public.kakao_settings set mode = 'rec' where mode = 'live'; 옛 사이트는 'live'를 모른다) 사이트를 되돌린다

-- ① 설정: 방식 'live'와 처음 켠 날 ────────────────────────────────────────────────────
alter table public.kakao_settings drop constraint if exists kakao_settings_mode_check;
alter table public.kakao_settings add constraint kakao_settings_mode_check check (mode in ('rec', 'me', 'live'));
alter table public.kakao_settings add column if not exists live_day date; -- 처음 켠 한국 날짜(한 번만, 트리거가 적는다)

-- ② 카톡 줄: 단계 send(환자에게 보낸 줄), 방식 live, 온 명단 ──────────────────────────────────
alter table public.kakao_msgs drop constraint if exists kakao_msgs_stage_check;
alter table public.kakao_msgs add constraint kakao_msgs_stage_check check (stage in ('ok', 'pre', 'day', 'one', 'late', 'test', 'send'));
alter table public.kakao_msgs drop constraint if exists kakao_msgs_mode_check;
alter table public.kakao_msgs add constraint kakao_msgs_mode_check check (mode in ('rec', 'me', 'live'));
alter table public.kakao_msgs drop constraint if exists kakao_msgs_no_name;
alter table public.kakao_msgs add constraint kakao_msgs_no_name check (name is null or stage not in ('one', 'late', 'test', 'send'));
-- fu F/U · res 예약 문자 · gcal 구글 예약 · recall 정기 주사
alter table public.kakao_msgs add column if not exists src text check (src in ('fu', 'res', 'gcal', 'recall'));

-- ③ 켜는 조건 ─────────────────────────────────────────────────────────────────

-- 방식이 'live'로 바뀔 때만: 보내는 PC와 채널 · 이은 문구 하나 이상 · 도착한 시험 카톡(문자 아님)이 없으면 22023.
-- 켠 뒤에 조건이 깨져도 방식은 그대로다(보낼 문구가 없으면 차지가 안 될 뿐이다)
create or replace function public.kakao_live_guard()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.pc_tag is null or new.channel_id is null
     or not exists (select 1 from public.kakao_templates t where t.hospital_id = new.hospital_id and t.talk is not null)
     or not exists (select 1 from public.kakao_msgs m
                     where m.hospital_id = new.hospital_id and m.mode = 'me' and m.msg_type = 'ATA' and m.state = 'arrived') then
    raise exception 'kakao: not ready' using errcode = '22023';
  end if;
  new.live_day := coalesce(new.live_day, (now() at time zone 'Asia/Seoul')::date);
  return new;
end
$$;

create or replace trigger kakao_live_guard before update on public.kakao_settings
  for each row when (new.mode = 'live' and old.mode is distinct from 'live') execute function public.kakao_live_guard();

-- ④ 정리와 차지 ────────────────────────────────────────────────────────────────

-- 시각이 된 줄 정리(안에서만 부름): 앞 파일의 몸통 그대로에 셋만 고쳤다. 'live'에서도 저절로 만든 줄은 기록만 남기고(줄의 방식은 'rec'),
-- 환자에게 보낸 줄(send)은 저절로 만든 줄의 하루 한도에 세지 않는다(보낸 줄의 한도는 kakao_send_claim이 따로 본다)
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
       where m.hospital_id = p_hospital and m.due_day = v_day and m.stage <> 'send' and m.state in ('going', 'rec', 'sent', 'arrived', 'fail', 'unsure');
    end if;

    -- 멈춘 날이 아니면: 'me'는 2시간 넘게 지난 줄을 보내지 않고, 'me'가 아니거나 시험 문자 10건을 다 쓴 날은 남은 한도만큼 기록만 남긴다
    if s.paused_day is distinct from v_day or s.resumed_day = v_day then
      if s.mode = 'me' then
        update public.kakao_msgs m set state = 'late', done_at = now()
         where m.hospital_id = p_hospital and m.state = 'wait' and m.due_day = v_day and m.due_at < now() - interval '2 hours';
      end if;
      if s.mode <> 'me' or v_sent >= 10 then
        update public.kakao_msgs m
           set state = 'rec', mode = case when s.mode = 'me' then 'me' else 'rec' end, why = case when s.mode = 'me' then 'me-cap' end, done_at = m.due_at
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

-- 환자 한 분 차지하기(원장 · 데스크, 보내는 PC, 방식 'live'): 되면 보내는 중(going) 줄 + 문구 글 · 솔라피 번호 · 이음, 안 되면 {"why": 까닭}.
-- 까닭은 이 차례로 본다: off 방식이 다르거나 다른 PC · night 밤 9시~아침 8시 · appt 그날 예약이 있음(F/U · 정기 주사만) · again 이미 보낸 분 · limit 하루 한도(켠 첫날 5명).
-- 설정 줄을 먼저 잠가 여럿이 함께 불러도 차례로 세고, 한 분 한 날 한 번은 고유 열쇠 kakao_msgs_one이 다시 막는다
create or replace function public.kakao_send_claim(p_pc text, p_src text, p_chart text, p_day date, p_template text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.kakao_who(false);
  v_now timestamp := now() at time zone 'Asia/Seoul';
  v_today date := v_now::date;
  v_person text;
  v_id uuid := gen_random_uuid();
  s public.kakao_settings;
  o public.kakao_msgs; -- 같은 분 · 같은 날 앞 줄
begin
  if p_pc is null or p_pc !~ '^[0-9a-f]{16}$' then
    raise exception 'kakao: bad pc' using errcode = '22023';
  end if;
  select * into s from public.kakao_settings k where k.hospital_id = v_hospital for update;
  if not found or not s.enabled or s.mode <> 'live' or s.pc_tag is distinct from p_pc then
    return jsonb_build_object('why', 'off');
  end if;
  -- 답이 안 온 줄을 '모름'으로 바꿔 둔다
  perform public.kakao_settle(v_hospital);
  if v_now::time >= time '21:00' or v_now::time < time '08:00' then
    return jsonb_build_object('why', 'night');
  end if;

  -- 지난 날짜는 정기 주사의 '지난 예정일' 문구로만, 그 문구는 지난 날짜에만
  if p_src is null or p_src not in ('fu', 'res', 'gcal', 'recall')
     or p_chart is null or p_chart !~ '^[0-9]{1,10}$'
     or p_day is null or p_day < v_today - 730 or p_day > v_today + 366
     or p_template is null or (p_day < v_today) <> (p_template = 'late') or (p_day < v_today and p_src <> 'recall')
     or not exists (select 1 from public.kakao_templates t where t.hospital_id = v_hospital and t.id = p_template and t.talk is not null) then
    raise exception 'kakao: bad request' using errcode = '22023';
  end if;
  v_person := public.kakao_person(p_chart, '');

  if p_src in ('fu', 'recall') and exists (select 1 from public.kakao_alive(v_hospital, array[p_day]) v where v.person = v_person) then
    return jsonb_build_object('why', 'appt');
  end if;

  -- 다시 보내도 되는 것은 안 간 것이 분명한 줄(fail)뿐이다. 카톡을 안 쓰는 번호는 다시 보내도 같다
  select * into o from public.kakao_msgs m
   where m.hospital_id = v_hospital and m.person = v_person and m.day = p_day and m.stage = 'send';
  if found and (o.state <> 'fail' or o.code is not distinct from 'E-KAKAO-NOTALK') then
    return jsonb_build_object('why', 'again');
  end if;

  if (select count(*) from public.kakao_msgs m
       where m.hospital_id = v_hospital and m.due_day = v_today and m.stage = 'send' and m.state <> 'fail')
     >= (case when s.live_day < v_today then s.day_limit else least(s.day_limit, 5) end) then
    return jsonb_build_object('why', 'limit');
  end if;

  if o.id is null then
    insert into public.kakao_msgs (id, hospital_id, person, chart, day, stage, template, due_at, state, mode, claimed_at, src)
    values (v_id, v_hospital, v_person, p_chart, p_day, 'send', p_template, now(), 'going', 'live', now(), p_src);
  else
    -- 새 줄 번호로(도우미는 같은 번호를 두 번 보내지 않는다)
    update public.kakao_msgs m
       set id = v_id, chart = p_chart, template = p_template, due_at = now(), state = 'going', mode = 'live', claimed_at = now(), src = p_src,
           msg_type = null, code = null, done_at = null
     where m.id = o.id;
  end if;
  return (select to_jsonb(m) - 'hospital_id' || jsonb_build_object('body', t.body, 'solapi_id', t.solapi_id, 'talk', t.talk)
            from public.kakao_msgs m
            join public.kakao_templates t on t.hospital_id = m.hospital_id and t.id = m.template
           where m.id = v_id);
end
$$;

-- ⑤ 권한 ───────────────────────────────────────────────────────────────────────
-- 새 칸 live_day · src는 고치기 권한을 주지 않는다(읽기만). Supabase는 새 함수에 anon · authenticated 실행 권한을 주므로 거두고 로그인한 사람만 준다
revoke all on function public.kakao_live_guard() from public, anon, authenticated;
revoke all on function public.kakao_send_claim(text, text, text, date, text) from public, anon, authenticated;
grant execute on function public.kakao_send_claim(text, text, text, date, text) to authenticated;
