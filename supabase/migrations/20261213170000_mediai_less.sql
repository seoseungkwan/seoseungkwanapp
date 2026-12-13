-- MediAi 질문 글 덜 남기기 · 되묻는 갈래(spec mediai REQ-13001 AC-13001.6 · .7 · .11, design.md 2-1절, ADR-079)
--
-- 실행: 20261213100000_mediai.sql 뒤에 한 번. 두 번 돌려도 그대로다(함수는 바꿔 쓰고, 칸 · 색인은 없을 때만 만들고, 제약은 치우고 다시 만든다).
-- 관문: 이 파일을 먼저 넣고 그다음 사이트에 올린다. MediAi 탭은 아직 사이트에 없어 이 파일만 들어간 동안 달라지는 것이 없다.
--
-- 무엇을 왜: 질문 글이 꼭 필요한 곳은 AI 컴퓨터가 가져가 답할 때까지와 [담당자에게 남기기] 둘뿐이다(2026-12-13 사용자 '필요 없다면 기본 미저장').
-- 그래서 답을 적거나 거두는 그 자리에서 질문 글을 비우고, 만든 지 5분이 지난 줄은 답 글과 근거 문장까지 비운다(누가 · 언제 · 갈래 · 꼭지 id만 남아
-- 하루 한도 · 자주 묻는 것 · 오늘 답한 수에 쓴다). 남기기는 화면이 글을 다시 보낼 때만 적힌다. 답 갈래에 되묻기(ask)를 더한다.
--
-- 권한: 표 권한 · 정책은 앞 파일 그대로(질문 표는 함수로만). 새 함수 둘은 안에서만 쓴다.
-- 되돌리기: 사이트를 먼저 되돌린 뒤 앞 파일을 다시 넣는다. 비운 글은 돌아오지 않는다.

-- ① 갈래 · 비운 때 ────────────────────────────────────────────────────────────────
alter table public.mediai_questions drop constraint if exists mediai_questions_kind_check;
alter table public.mediai_questions add constraint mediai_questions_kind_check check (kind in ('answer', 'none', 'check', 'ask'));
alter table public.mediai_questions add column if not exists wiped_at timestamptz;
create index if not exists mediai_questions_wipe on public.mediai_questions (created_at) where left_at is null and wiped_at is null;
drop index if exists public.mediai_questions_words;

-- ② 안에서만 쓰는 셈 ───────────────────────────────────────────────────────────────
-- 질문 글 다듬기와 검사: 2~300자, 글자나 숫자가 있음, 주민번호 모양이 아님. 아니면 22023
create or replace function public.mediai_words(p_text text)
returns text language plpgsql immutable set search_path = ''
as $$
declare
  v_text text := regexp_replace(p_text, '^\s+|\s+$', '', 'g');
begin
  if v_text is null or char_length(v_text) not between 2 and 300 or public.mediai_key(v_text) = '' then
    raise exception 'bad question' using errcode = '22023';
  end if;
  -- 주민번호 모양(lib/worklog/notes.ts와 같은 뜻: 전각 숫자 · 긴 줄표도 같은 모양으로 본다)
  if normalize(translate(v_text, '－—–―‐‑−ㅡ', '--------'), nfkc)
     ~ '(^|[^0-9])[0-9]{2}(0[1-9]|1[0-2])(0[1-9]|[12][0-9]|3[01])( *[-. ] *[0-9]|[1-8])[0-9]{6}([^0-9]|$)' then
    raise exception 'private number' using errcode = '22023';
  end if;
  return v_text;
end;
$$;

-- 5분이 지난 남기지 않은 줄에서 질문 · 답 · 근거 문장을 비운다(상태는 안 봄). 물은 사람은 170초면 떠난다. 지금 남기는 중인 줄은 건너뛴다
create or replace function public.mediai_tidy()
returns void language sql security definer set search_path = ''
as $$
  update public.mediai_questions q
     set text = '', answer = '', wiped_at = now(),
         cites = (select coalesce(jsonb_agg(jsonb_build_object('id', c.item -> 'id', 'quotes', '[]'::jsonb) order by c.n), '[]'::jsonb)
                    from jsonb_array_elements(q.cites) with ordinality as c (item, n))
   where q.id in (select o.id
                    from public.mediai_questions o
                   where o.left_at is null and o.wiped_at is null and o.created_at < now() - interval '5 minutes'
                     for update skip locked)
$$;

-- ③ 묻는 사람 ────────────────────────────────────────────────────────────────────
create or replace function public.mediai_ask(p_text text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_text text;
  v_id uuid;
  v_at timestamptz;
begin
  if not public.mediai_can() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  v_text := public.mediai_words(p_text);
  -- 같은 사람이 두 창에서 함께 물어도 기다리는 질문은 하나, 하루 한도도 정확하게
  perform pg_advisory_xact_lock(hashtextextended('mediai_ask:' || v_user::text, 0));
  if (select count(*) from public.mediai_questions q
       where q.user_id = v_user
         and q.created_at >= date_trunc('day', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul') >= 200 then
    raise exception 'day limit' using errcode = 'P0429';
  end if;
  perform public.mediai_tidy();
  update public.mediai_questions q set state = 'gone', text = '' where q.user_id = v_user and q.state in ('wait', 'work');
  insert into public.mediai_questions (user_id, hospital_id, text)
  values (v_user, public.my_hospital_id(), v_text)
  returning id, created_at into v_id, v_at;
  return jsonb_build_object('id', v_id, 'ahead', public.mediai_ahead(v_user, v_at, v_id));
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
     set state = 'gone', text = ''
   where q.id = p_id and q.user_id = (select auth.uid()) and q.state in ('wait', 'work');
end;
$$;

-- '없어요'를 받은 내 질문을 담당자에게 남긴다. 질문 글은 이때만 적히고 답 글은 비운다. 이미 남겼으면 그대로
drop function if exists public.mediai_leave(uuid);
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
     set text = case when q.left_at is null then v_text else q.text end, answer = '', left_at = coalesce(q.left_at, now())
   where q.id = p_id and q.user_id = (select auth.uid()) and q.state = 'done' and q.kind = 'none';
  if not found then
    raise exception 'cannot leave' using errcode = '22023';
  end if;
end;
$$;

-- ④ AI 컴퓨터(관리자 창) ────────────────────────────────────────────────────────────
-- 앞 파일과 같고, 부를 때마다(3초) 5분 지난 글을 비운다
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
    returning jsonb_build_object('id', q.id, 'text', q.text) into v_question;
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

-- 잡은 질문(work)에만 적고 질문 글을 비운다. 거둔 것 · 이미 답한 것 · 5분이 지나 글이 비워진 것은 그대로(오류 없음)
create or replace function public.mediai_answer(p_id uuid, p_kind text, p_answer text, p_cites jsonb)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.mediai_boss() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('answer', 'none', 'check', 'ask') or p_answer is null or char_length(p_answer) > 1000
     or jsonb_typeof(p_cites) is distinct from 'array' then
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
     set state = 'done', kind = p_kind, answer = p_answer, cites = p_cites, done_at = now(), text = ''
   where q.id = p_id and q.state = 'work' and q.text <> '';
end;
$$;

-- ⑤ 실행 권한: 새로 만든 함수만. 바꿔 쓴 함수의 권한은 앞 파일 그대로 이어진다 ────────────────────────
revoke all on function public.mediai_words(text) from public, anon, authenticated;
revoke all on function public.mediai_tidy() from public, anon, authenticated;
revoke all on function public.mediai_leave(uuid, text) from public, anon, authenticated;
grant execute on function public.mediai_leave(uuid, text) to authenticated;
