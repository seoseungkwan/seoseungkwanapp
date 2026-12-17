-- 직접 입력 번호는 도우미가 만든 HMAC 식별값만 저장한다. 차트와 이름은 비워 둔다.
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
     or p_chart is null or (p_chart !~ '^[0-9]{1,10}$' and not (p_src = 'fu' and p_chart ~ '^n:@[0-9a-f]{24}$'))
     or p_day is null or p_day < v_today - 730 or p_day > v_today + 366
     or p_template is null or (p_day < v_today) <> (p_template = 'late') or (p_day < v_today and p_src <> 'recall')
     or not exists (select 1 from public.kakao_templates t where t.hospital_id = v_hospital and t.id = p_template and t.talk is not null) then
    raise exception 'kakao: bad request' using errcode = '22023';
  end if;
  if p_chart like 'n:@%' then
    v_person := p_chart;
    p_chart := null;
  else
    v_person := public.kakao_person(p_chart, '');
  end if;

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
