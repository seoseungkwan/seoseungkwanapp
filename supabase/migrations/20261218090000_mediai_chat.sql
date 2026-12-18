-- MediAi 대화로 묻기: 질문 줄의 앞 대화(context) · 알아들은 말(heard)과 답 종류 route
-- (spec mediai-chat REQ-13904 · REQ-13909 AC-13904.1 · AC-13909.2 · AC-13909.4, design.md 5-1절, ADR-079)
--
-- 실행: 20261213100000_mediai.sql · 20261213170000_mediai_less.sql 뒤에 한 번. 두 번 돌려도 그대로다(칸은 없을 때만 더하고, 제약은 치우고 다시 만들고,
-- 매개변수가 바뀌는 두 함수는 옛 판만 지운 뒤 새 판을 바꿔 쓰고 권한을 거두고 다시 주며, 나머지 다섯은 바꿔 쓴다. 이미 있던 줄은 그대로).
-- 관문: 이 파일을 먼저 넣고 그다음 사이트에 올린다(새 사이트는 p_context · p_heard를 보내 이 파일 없이는 묻기 · 답 적기가 실패한다).
-- 이 파일만 먼저 들어간 동안 옛 사이트 · 옛 AI 컴퓨터 창은 그대로 돈다(새 매개변수에 기본값이 있어 옛 부름이 그대로 맞는다).
--
-- 무엇을 왜: 대화로 이어 물을 때 AI 컴퓨터가 앞 질문을 알아야 짧은 말을 온전한 질문으로 바꾼다. 그래서 질문과 함께 앞 대화 가운데 메뉴얼 · 가격 차례의
-- 알아들은 질문(최근 것부터 셋까지, 줄바꿈으로 이어 600자까지)을 context로 받고, AI 컴퓨터가 알아들은 말(300자까지)을 heard에 적는다.
-- 숫자 · 통계 · 상병 차례의 글과 앞 답은 오지 않는다(화면이 보내지 않는다). 환자 정보는 넣지 않는다: 앱이 전화 · 주민번호 · 메일 모양을 빼고 보내고,
-- 주민번호 모양은 여기서도 줄마다 질문 글과 같은 검사(mediai_words)로 거부한다. context는 질문 글(text)과 같은 때(답할 때 · 거둘 때 · 새로 물어
-- 앞 질문이 거둬질 때 · 5분 지나 비울 때), heard는 답 글(answer)과 같은 때(5분 지나 비울 때 · 담당자에게 남길 때) 비운다.
-- 답 종류 route = 숫자 질문으로 알아들음: answer는 바꾼 질문(300자까지)이고 근거가 없다. 화면의 읽기 코드가 그 글을 다시 읽는다.
--
-- 권한: 표 권한 · 정책은 앞 파일 그대로(질문 표는 함수로만). context는 AI 컴퓨터(관리자)의 mediai_next만 주고, heard는 질문한 사람의 mediai_my만 준다.
-- 매개변수가 바뀌는 mediai_ask · mediai_answer는 옛 판을 지우고(이름이 같은 판이 둘 남으면 PostgREST가 고르지 못한다) 새 판의 실행 권한을
-- 모두 거둔 뒤(Supabase가 새 함수에 주는 기본 권한 · PUBLIC EXECUTE) authenticated에만 준다. 나머지 다섯의 권한은 앞 파일 그대로 이어진다.
-- 되돌리기: 사이트를 먼저 되돌린다. 칸 · 새 판 함수는 남아도 해가 없다(옛 사이트의 부름이 기본값으로 맞는다). 비운 글은 돌아오지 않는다.

-- ① 칸 · 답 종류 ─────────────────────────────────────────────────────────────────
alter table public.mediai_questions
  add column if not exists context text not null default '' check (char_length(context) <= 600),
  add column if not exists heard text not null default '' check (char_length(heard) <= 300);
alter table public.mediai_questions drop constraint if exists mediai_questions_kind_check;
alter table public.mediai_questions add constraint mediai_questions_kind_check check (kind in ('answer', 'none', 'check', 'ask', 'route'));

-- ② 안에서만 쓰는 셈 ───────────────────────────────────────────────────────────────
-- 5분이 지난 남기지 않은 줄에서 질문 · 앞 대화 · 답 · 알아들은 말 · 근거 문장을 비운다(상태는 안 봄). 지금 남기는 중인 줄은 건너뛴다
create or replace function public.mediai_tidy()
returns void language sql security definer set search_path = ''
as $$
  update public.mediai_questions q
     set text = '', context = '', answer = '', heard = '', wiped_at = now(),
         cites = (select coalesce(jsonb_agg(jsonb_build_object('id', c.item -> 'id', 'quotes', '[]'::jsonb) order by c.n), '[]'::jsonb)
                    from jsonb_array_elements(q.cites) with ordinality as c (item, n))
   where q.id in (select o.id
                    from public.mediai_questions o
                   where o.left_at is null and o.wiped_at is null and o.created_at < now() - interval '5 minutes'
                     for update skip locked)
$$;

-- ③ 묻는 사람 ────────────────────────────────────────────────────────────────────
-- 매개변수가 바뀐다: 옛 판(p_text 하나)을 지우고 새 판을 만든다. p_context = 앞 대화(줄바꿈으로 이은 알아들은 질문들, 없으면 빈 글)
drop function if exists public.mediai_ask(text);
create or replace function public.mediai_ask(p_text text, p_context text default '')
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_text text;
  v_context text;
  v_id uuid;
  v_at timestamptz;
begin
  if not public.mediai_can() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  v_text := public.mediai_words(p_text);
  -- 앞 대화: 빈 줄은 버리고 줄마다 질문 글과 같은 검사(2~300자 · 글자나 숫자 · 주민번호 모양 아님), 이은 글은 600자까지
  if p_context is null then
    raise exception 'bad context' using errcode = '22023';
  end if;
  select coalesce(string_agg(public.mediai_words(l.line), E'\n' order by l.n), '')
    into v_context
    from regexp_split_to_table(p_context, E'\n') with ordinality as l (line, n)
   where l.line ~ '\S';
  if char_length(v_context) > 600 then
    raise exception 'bad context' using errcode = '22023';
  end if;
  -- 같은 사람이 두 창에서 함께 물어도 기다리는 질문은 하나, 하루 한도도 정확하게
  perform pg_advisory_xact_lock(hashtextextended('mediai_ask:' || v_user::text, 0));
  if (select count(*) from public.mediai_questions q
       where q.user_id = v_user
         and q.created_at >= date_trunc('day', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul') >= 200 then
    raise exception 'day limit' using errcode = 'P0429';
  end if;
  perform public.mediai_tidy();
  update public.mediai_questions q set state = 'gone', text = '', context = '' where q.user_id = v_user and q.state in ('wait', 'work');
  insert into public.mediai_questions (user_id, hospital_id, text, context)
  values (v_user, public.my_hospital_id(), v_text, v_context)
  returning id, created_at into v_id, v_at;
  return jsonb_build_object('id', v_id, 'ahead', public.mediai_ahead(v_user, v_at, v_id));
end;
$$;

-- 내 질문의 지금(알아들은 말 heard와 함께, 앞 대화는 주지 않는다). 남의 질문 · 없는 질문은 null
create or replace function public.mediai_my(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.mediai_can() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object(
             'state', q.state, 'kind', q.kind, 'answer', q.answer, 'cites', q.cites, 'heard', q.heard,
             'ahead', case when q.state in ('wait', 'work') then public.mediai_ahead(q.user_id, q.created_at, q.id) else 0 end,
             'on', public.mediai_awake())
      from public.mediai_questions q
     where q.id = p_id and q.user_id = (select auth.uid()));
end;
$$;

create or replace function public.mediai_drop(p_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.mediai_can() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.mediai_questions q
     set state = 'gone', text = '', context = ''
   where q.id = p_id and q.user_id = (select auth.uid()) and q.state in ('wait', 'work');
end;
$$;

-- '없어요'를 받은 내 질문을 담당자에게 남긴다. 질문 글은 이때만 적히고 답 글 · 알아들은 말은 비운다. 이미 남겼으면 그대로
create or replace function public.mediai_leave(p_id uuid, p_text text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_text text;
begin
  if not public.mediai_can() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  v_text := public.mediai_words(p_text);
  update public.mediai_questions q
     set text = case when q.left_at is null then v_text else q.text end, answer = '', heard = '', left_at = coalesce(q.left_at, now())
   where q.id = p_id and q.user_id = (select auth.uid()) and q.state = 'done' and q.kind = 'none';
  if not found then
    raise exception 'cannot leave' using errcode = '22023';
  end if;
end;
$$;

-- ④ AI 컴퓨터(관리자 창) ────────────────────────────────────────────────────────────
-- 앞 파일과 같고, 잡은 질문에 앞 대화(context)를 함께 준다
create or replace function public.mediai_next(p_take boolean)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_ver bigint;
  v_question jsonb;
begin
  if not public.mediai_boss() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.mediai_state s set seen_at = now() where s.id = 1 returning s.ver into v_ver;
  perform public.mediai_tidy();
  if p_take then
    update public.mediai_questions q
       set state = 'work', taken_at = now()
     where q.id = (select w.id
                     from public.mediai_questions w
                    where w.state = 'wait' and w.created_at > now() - interval '3 minutes'
                    order by w.created_at, w.id
                    limit 1
                      for update skip locked)
    returning jsonb_build_object('id', q.id, 'text', q.text, 'context', q.context) into v_question;
  end if;
  return jsonb_build_object(
    'question', v_question,
    'ver', v_ver,
    'todo', (select count(*) from public.mediai_sections s where s.vec is null and s.gone_at is null),
    'today', (select count(*) from public.mediai_questions q
               where q.state = 'done'
                 and q.done_at >= date_trunc('day', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul'));
end;
$$;

-- 매개변수가 바뀐다: 옛 판(넷)을 지우고 새 판을 만든다. p_heard = 친 글과 다르게 알아들은 질문(없으면 빈 글)
-- 잡은 질문(work)에만 적고 질문 글 · 앞 대화를 비운다. 거둔 것 · 이미 답한 것 · 5분이 지나 글이 비워진 것은 그대로(오류 없음)
drop function if exists public.mediai_answer(uuid, text, text, jsonb);
create or replace function public.mediai_answer(p_id uuid, p_kind text, p_answer text, p_cites jsonb, p_heard text default '')
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.mediai_boss() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('answer', 'none', 'check', 'ask', 'route') or p_answer is null or char_length(p_answer) > 1000
     or jsonb_typeof(p_cites) is distinct from 'array' or p_heard is null or char_length(p_heard) > 300 then
    raise exception 'bad answer' using errcode = '22023';
  end if;
  -- route: 답 글은 바꾼 질문(1~300자)이고 근거가 없다
  if p_kind = 'route' and (p_answer !~ '\S' or char_length(p_answer) > 300 or jsonb_array_length(p_cites) > 0) then
    raise exception 'bad answer' using errcode = '22023';
  end if;
  if jsonb_array_length(p_cites) > 4
     or exists (select 1
                  from jsonb_array_elements(p_cites) c
                 where coalesce(c ->> 'id', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                    or jsonb_typeof(c -> 'quotes') is distinct from 'array'
                    or jsonb_path_exists(c, 'strict $.quotes[*] ? (@.type() != "string")', '{}', true)) then
    raise exception 'bad cites' using errcode = '22023';
  end if;
  update public.mediai_questions q
     set state = 'done', kind = p_kind, answer = p_answer, cites = p_cites, heard = p_heard, done_at = now(), text = '', context = ''
   where q.id = p_id and q.state = 'work' and q.text <> '';
end;
$$;

-- ⑤ 실행 권한: 새 판 둘만 모두 거둔 뒤 authenticated에. 바꿔 쓴 다섯의 권한은 앞 파일 그대로 이어진다 ─────────────────
revoke all on function public.mediai_ask(text, text) from public, anon, authenticated;
grant execute on function public.mediai_ask(text, text) to authenticated;
revoke all on function public.mediai_answer(uuid, text, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.mediai_answer(uuid, text, text, jsonb, text) to authenticated;
