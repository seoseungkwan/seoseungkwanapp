-- MediAi 탭: 병원 메뉴얼 한 벌(mediai_docs · mediai_sections)과 질문 줄(mediai_questions), AI 컴퓨터 상태 한 줄(mediai_state), 정의자 함수
-- (spec mediai REQ-13001, design.md 2절, ADR-079)
--
-- 실행: 20261028000000_auth.sql(hospitals · admins · my_hospital_id()) · 20261118100000_desk_accounts.sql · 20261124000000_admin_view.sql
-- (admin_view_hospital_id()) 뒤에 한 번. 그 함수들은 여기서 다시 만들지 않는다. 두 번 돌려도 그대로다(표 · 색인은 없을 때만 만들고, 함수는 바꿔 쓰고,
-- 권한은 거두고 다시 주고, 정책은 치우고 다시 만든다. 이미 있던 줄은 그대로).
-- 관문: 이 파일을 먼저 넣고 그다음 사이트에 올린다(없으면 MediAi 탭만 '불러오지 못했어요'다). 이 파일만 먼저 들어간 동안 옛 사이트는 그대로 돈다.
--
-- 무엇을 왜: 메뉴얼은 모든 병원이 같이 쓰는 한 벌이라 병원 칸이 없다. 관리자만 넣고 바꾸며, 승인된 원장과 관리자가 읽는다. 질문은 줄로 쌓이고
-- AI 컴퓨터 한 대에 띄운 관리자 창이 mediai_next로 하나씩 가져가 mediai_answer로 답을 적는다. 환자 정보는 넣지 않는다: 앱이 전화 · 주민번호 ·
-- 메일 모양을 보내지 않고, 주민번호 모양은 여기서도 거부한다. 남기기를 누르지 않은 질문과 답의 글은 하루 뒤 다음 질문 때 빈 글로 바꾸고(줄 · 근거 ·
-- 횟수는 남음), 남긴 글도 답을 적거나 치우면 비운다. 메뉴얼은 줄을 없애지 않고 빠진 때(gone_at)만 적는다.
--
-- 권한: 네 표 모두 RLS를 켜고 기본 권한을 거둔 뒤, docs · sections의 정해 둔 칸 읽기만 authenticated에 준다(찾기 값 vec · 넣은 사람은 못 읽음).
-- 쓰기와 나머지 둘은 정의자 함수로만. 쓰는 사람 = mediai_can()(승인된 원장이나 관리자), 관리자만 = mediai_boss(). 둘 다 다른 의원을 보는 중이면 거짓이다.
-- 데스크 · 승인 대기 · 거절 · 병원 없는 사람은 my_hospital_id()가 null이라 못 쓴다. 거부 42501 · 잘못된 값 22023 · 하루 한도 P0429.
-- mediai_questions에 hospital_id가 있지만 표 권한 · 정책이 없는 '함수로만' 표다(admin_view.sql의 admin_views와 같은 꼴).
--
-- 되돌리기: 사이트를 먼저 되돌린다. 표와 함수는 남아도 해가 없다.

-- ① 표 ─────────────────────────────────────────────────────────────────────
-- 메뉴얼 하나(file) 또는 '직접 적은 답'(note, 안 빠진 것은 하나뿐)
create table if not exists public.mediai_docs (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 200),
  kind text not null check (kind in ('file', 'note')),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  gone_at timestamptz
);
create unique index if not exists mediai_docs_one_note on public.mediai_docs (kind) where kind = 'note' and gone_at is null;

-- 꼭지. vec = 찾기 값(int8 1,024칸의 base64), 아직 못 만들었으면 null
create table if not exists public.mediai_sections (
  id uuid primary key default gen_random_uuid(),
  doc_id uuid not null references public.mediai_docs (id) on delete cascade,
  ord integer not null check (ord >= 0),
  title text not null check (char_length(title) between 1 and 120),
  body text not null check (char_length(body) between 1 and 1000),
  vec text check (char_length(vec) <= 2000),
  created_at timestamptz not null default now(),
  gone_at timestamptz
);
create index if not exists mediai_sections_doc on public.mediai_sections (doc_id, ord);
create index if not exists mediai_sections_todo on public.mediai_sections (id) where vec is null and gone_at is null;

-- 질문 한 줄. left_at = [담당자에게 남기기]를 누른 때, closed_at = 관리자가 답을 적거나 치운 때
create table if not exists public.mediai_questions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  hospital_id uuid references public.hospitals (id) on delete set null,
  text text not null check (char_length(text) <= 300),
  state text not null default 'wait' check (state in ('wait', 'work', 'done', 'gone')),
  kind text check (kind in ('answer', 'none', 'check')),
  answer text not null default '' check (char_length(answer) <= 1000),
  cites jsonb not null default '[]' check (case when jsonb_typeof(cites) = 'array' then jsonb_array_length(cites) <= 4 else false end),
  created_at timestamptz not null default now(),
  taken_at timestamptz,
  done_at timestamptz,
  left_at timestamptz,
  closed_at timestamptz
);
create index if not exists mediai_questions_mine on public.mediai_questions (user_id, created_at);
create index if not exists mediai_questions_open on public.mediai_questions (created_at) where state in ('wait', 'work');
create index if not exists mediai_questions_done on public.mediai_questions (done_at) where state = 'done';
create index if not exists mediai_questions_words on public.mediai_questions (created_at) where left_at is null and (text <> '' or answer <> '');
create index if not exists mediai_questions_left on public.mediai_questions (created_at) where left_at is not null and closed_at is null;

-- 한 줄뿐: AI 컴퓨터가 마지막으로 살아 있던 때와 메뉴얼 판 번호
create table if not exists public.mediai_state (
  id integer primary key default 1 check (id = 1),
  seen_at timestamptz,
  ver bigint not null default 0
);
insert into public.mediai_state (id) values (1) on conflict (id) do nothing;

alter table public.mediai_docs enable row level security;
alter table public.mediai_sections enable row level security;
alter table public.mediai_questions enable row level security;
alter table public.mediai_state enable row level security;
revoke all on table public.mediai_docs from public, anon, authenticated;
revoke all on table public.mediai_sections from public, anon, authenticated;
revoke all on table public.mediai_questions from public, anon, authenticated;
revoke all on table public.mediai_state from public, anon, authenticated;
grant select (id, name, kind, created_at, gone_at) on table public.mediai_docs to authenticated;
grant select (id, doc_id, ord, title, body, gone_at) on table public.mediai_sections to authenticated;

-- ② 누구인가 · 안에서만 쓰는 셈 ──────────────────────────────────────────────────────
create or replace function public.mediai_can()
returns boolean language sql stable security definer set search_path = ''
as $$
  select (public.my_hospital_id() is not null or exists (select 1 from public.admins a where a.user_id = (select auth.uid())))
     and public.admin_view_hospital_id() is null
$$;

create or replace function public.mediai_boss()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.admins a where a.user_id = (select auth.uid())) and public.admin_view_hospital_id() is null
$$;

-- 같은 질문을 묶는 열쇠: 빈칸 · 문장 부호 · 대소문자를 보지 않는다
create or replace function public.mediai_key(p_text text)
returns text language sql immutable set search_path = ''
as $$ select lower(regexp_replace(p_text, '[[:space:][:punct:]]', '', 'g')) $$;

-- 나보다 먼저 낸 남의 wait · work 수(3분 안)
create or replace function public.mediai_ahead(p_user uuid, p_at timestamptz, p_id uuid)
returns integer language sql stable security definer set search_path = ''
as $$
  select count(*)::integer
    from public.mediai_questions q
   where q.state in ('wait', 'work')
     and q.created_at > now() - interval '3 minutes'
     and q.user_id <> p_user
     and (q.created_at, q.id) < (p_at, p_id)
$$;

-- AI 컴퓨터 소식이 30초 안에 있었나
create or replace function public.mediai_awake()
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.mediai_state s where s.id = 1 and s.seen_at > now() - interval '30 seconds') $$;

-- 남긴 질문 p_id와 같은 글 묶음을 닫고 글을 비운다. 열린 남긴 질문이 아니면 거짓.
-- 상태 줄을 먼저 잡아 관리자 둘이 같은 묶음을 닫아도 차례로 돈다
create or replace function public.mediai_close_group(p_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  v_key text;
begin
  perform 1 from public.mediai_state s where s.id = 1 for update;
  select public.mediai_key(q.text) into v_key
    from public.mediai_questions q
   where q.id = p_id and q.left_at is not null and q.closed_at is null;
  if not found then
    return false;
  end if;
  update public.mediai_questions q
     set closed_at = now(), text = '', answer = ''
   where q.left_at is not null and q.closed_at is null and public.mediai_key(q.text) = v_key;
  return true;
end;
$$;

-- ③ 읽기 정책 ─────────────────────────────────────────────────────────────────
drop policy if exists "MediAi 메뉴얼 읽기" on public.mediai_docs;
create policy "MediAi 메뉴얼 읽기" on public.mediai_docs
  for select to authenticated using ((select public.mediai_can()) and gone_at is null);
drop policy if exists "MediAi 꼭지 읽기" on public.mediai_sections;
create policy "MediAi 꼭지 읽기" on public.mediai_sections
  for select to authenticated using ((select public.mediai_can()) and gone_at is null);

-- ④ 묻는 사람(원장 · 관리자) ────────────────────────────────────────────────────────
create or replace function public.mediai_ask(p_text text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_text text := regexp_replace(p_text, '^\s+|\s+$', '', 'g');
  v_id uuid;
  v_at timestamptz;
begin
  if not public.mediai_can() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if v_text is null or char_length(v_text) not between 2 and 300 or public.mediai_key(v_text) = '' then
    raise exception 'bad question' using errcode = '22023';
  end if;
  -- 주민번호 모양(lib/worklog/notes.ts와 같은 뜻: 전각 숫자 · 긴 줄표도 같은 모양으로 본다)
  if normalize(translate(v_text, '－—–―‐‑−ㅡ', '--------'), nfkc)
     ~ '(^|[^0-9])[0-9]{2}(0[1-9]|1[0-2])(0[1-9]|[12][0-9]|3[01])( *[-. ] *[0-9]|[1-8])[0-9]{6}([^0-9]|$)' then
    raise exception 'private number' using errcode = '22023';
  end if;
  -- 같은 사람이 두 창에서 함께 물어도 기다리는 질문은 하나, 하루 한도도 정확하게
  perform pg_advisory_xact_lock(hashtextextended('mediai_ask:' || v_user::text, 0));
  if (select count(*) from public.mediai_questions q
       where q.user_id = v_user
         and q.created_at >= date_trunc('day', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul') >= 200 then
    raise exception 'day limit' using errcode = 'P0429';
  end if;
  -- 하루 지난 남기지 않은 글 비우기(상태는 안 봄). 지금 남기는 중인 줄은 건너뛴다
  update public.mediai_questions q
     set text = '', answer = ''
   where q.id in (select o.id
                    from public.mediai_questions o
                   where o.left_at is null and (o.text <> '' or o.answer <> '') and o.created_at < now() - interval '1 day'
                     for update skip locked);
  update public.mediai_questions q set state = 'gone' where q.user_id = v_user and q.state in ('wait', 'work');
  insert into public.mediai_questions (user_id, hospital_id, text)
  values (v_user, public.my_hospital_id(), v_text)
  returning id, created_at into v_id, v_at;
  return jsonb_build_object('id', v_id, 'ahead', public.mediai_ahead(v_user, v_at, v_id));
end;
$$;

-- 내 질문의 지금. 남의 질문 · 없는 질문은 null
create or replace function public.mediai_my(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.mediai_can() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object(
             'state', q.state, 'kind', q.kind, 'answer', q.answer, 'cites', q.cites,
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
     set state = 'gone'
   where q.id = p_id and q.user_id = (select auth.uid()) and q.state in ('wait', 'work');
end;
$$;

-- '없어요'를 받은 내 질문을 담당자에게 남긴다. 이미 남겼으면 그대로, 글이 비워졌으면 22023
create or replace function public.mediai_leave(p_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.mediai_can() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.mediai_questions q
     set left_at = coalesce(q.left_at, now())
   where q.id = p_id and q.user_id = (select auth.uid()) and q.state = 'done' and q.kind = 'none'
     and (q.left_at is not null or q.text <> '');
  if not found then
    raise exception 'cannot leave' using errcode = '22023';
  end if;
end;
$$;

create or replace function public.mediai_on()
returns boolean language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.mediai_can() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return public.mediai_awake();
end;
$$;

-- 자주 묻는 것 8개: 90일 안 답(answer)에 많이 쓰인 제목부터, 모자라면 메뉴얼 앞 꼭지. 제목으로 세므로 길어서 잘린 꼭지는 하나가 되고,
-- 새 파일로 바꾸거나 답을 고쳐도 횟수가 이어진다. 질문 글은 주지 않는다
create or replace function public.mediai_top()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.mediai_can() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return (
    with heads as (
      select distinct on (s.title) s.id, s.title, s.ord, d.kind = 'note' as is_note, d.created_at, d.id as doc_id
        from public.mediai_sections s
        join public.mediai_docs d on d.id = s.doc_id
       where s.gone_at is null
       order by s.title, d.kind = 'note', d.created_at, d.id, s.ord, s.id
    ), used as (
      select s.title, count(distinct q.id) as times
        from public.mediai_questions q
       cross join lateral jsonb_array_elements(q.cites) c
        join public.mediai_sections s on s.id = (c ->> 'id')::uuid
       where q.kind = 'answer' and q.created_at > now() - interval '90 days'
       group by s.title
    ), ranked as (
      select h.id, h.title,
             row_number() over (order by coalesce(u.times, 0) desc, h.is_note, h.created_at, h.doc_id, h.ord, h.id) as n
        from heads h
        left join used u on u.title = h.title
    )
    select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'title', r.title) order by r.n), '[]'::jsonb)
      from ranked r
     where r.n <= 8);
end;
$$;

-- ⑤ AI 컴퓨터(관리자 창) ──────────────────────────────────────────────────────────
-- 살아 있음을 적고, p_take가 참이면 3분 안 가장 오래된 기다리는 질문 하나를 잡는다.
-- ver = 메뉴얼 판 번호, todo = 찾기 값을 만들 꼭지 수, today = 오늘(한국 날짜) 답한 수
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

-- 잡은 질문(work)에만 적는다. 거둔 것 · 이미 답한 것 · 하루가 지나 글이 비워진 것은 그대로(오류 없음)
create or replace function public.mediai_answer(p_id uuid, p_kind text, p_answer text, p_cites jsonb)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.mediai_boss() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('answer', 'none', 'check') or p_answer is null or char_length(p_answer) > 1000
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
     set state = 'done', kind = p_kind, answer = p_answer, cites = p_cites, done_at = now()
   where q.id = p_id and q.state = 'work' and q.text <> '';
end;
$$;

-- 안 빠진 꼭지를 id 차례로 p_from번째부터 200개. 받는 사이 바뀌면 ver가 달라져 창이 다시 받는다
create or replace function public.mediai_index(p_from integer)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.mediai_boss() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_from is null or p_from < 0 then
    raise exception 'bad page' using errcode = '22023';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'body', t.body, 'vec', t.vec) order by t.id), '[]'::jsonb)
      from (select s.id, s.title, s.body, s.vec
              from public.mediai_sections s
             where s.gone_at is null
             order by s.id
             limit 200 offset p_from) t);
end;
$$;

-- 찾기 값 적기. 그사이 빠진 꼭지에는 적지 않는다(고친 답은 새 꼭지라 옛 값이 붙을 길이 없다)
create or replace function public.mediai_set_vecs(p_rows jsonb)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.mediai_boss() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'bad vecs' using errcode = '22023';
  end if;
  if jsonb_array_length(p_rows) > 32
     or exists (select 1
                  from jsonb_array_elements(p_rows) r
                 where coalesce(r ->> 'id', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                    or coalesce(r ->> 'vec', '') !~ '^[A-Za-z0-9+/]+=*$'
                    or char_length(r ->> 'vec') > 2000) then
    raise exception 'bad vecs' using errcode = '22023';
  end if;
  update public.mediai_sections s
     set vec = r.item ->> 'vec'
    from jsonb_array_elements(p_rows) as r (item)
   where s.id = (r.item ->> 'id')::uuid and s.gone_at is null;
end;
$$;

-- ⑥ 메뉴얼 관리(관리자) ───────────────────────────────────────────────────────────
-- 넣기 · 바꾸기(p_replace의 옛 메뉴얼은 같은 묶음에서 빠진다). 판 번호 줄을 먼저 잡아 관리자 둘이 함께 바꿔도 차례로 돈다
create or replace function public.mediai_put_doc(p_name text, p_sections jsonb, p_replace uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_name text := regexp_replace(p_name, '^\s+|\s+$', '', 'g');
  v_id uuid;
begin
  if not public.mediai_boss() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if v_name is null or char_length(v_name) not between 1 and 200 or jsonb_typeof(p_sections) is distinct from 'array' then
    raise exception 'bad manual' using errcode = '22023';
  end if;
  if jsonb_array_length(p_sections) not between 1 and 1000
     or exists (select 1
                  from jsonb_array_elements(p_sections) x
                 where jsonb_typeof(x -> 'title') is distinct from 'string' or jsonb_typeof(x -> 'body') is distinct from 'string'
                    or x ->> 'title' !~ '\S' or char_length(x ->> 'title') > 120
                    or x ->> 'body' !~ '\S' or char_length(x ->> 'body') > 1000) then
    raise exception 'bad sections' using errcode = '22023';
  end if;
  update public.mediai_state s set ver = s.ver + 1 where s.id = 1;
  if p_replace is not null then
    update public.mediai_docs d set gone_at = now() where d.id = p_replace and d.kind = 'file' and d.gone_at is null;
    if not found then
      raise exception 'nothing to replace' using errcode = '22023';
    end if;
    update public.mediai_sections s set gone_at = now() where s.doc_id = p_replace and s.gone_at is null;
  end if;
  insert into public.mediai_docs (name, kind, created_by) values (v_name, 'file', (select auth.uid())) returning id into v_id;
  insert into public.mediai_sections (doc_id, ord, title, body)
    select v_id, (x.n - 1)::integer, x.item ->> 'title', x.item ->> 'body'
      from jsonb_array_elements(p_sections) with ordinality as x (item, n);
  if (select count(*) from public.mediai_sections s where s.gone_at is null) > 5000 then
    raise exception 'too many sections' using errcode = '22023';
  end if;
  return v_id;
end;
$$;

-- 빼기(파일만). 이미 빠졌으면 그대로 둔다
create or replace function public.mediai_drop_doc(p_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.mediai_boss() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not exists (select 1 from public.mediai_docs d where d.id = p_id and d.kind = 'file') then
    raise exception 'no such manual' using errcode = '22023';
  end if;
  perform 1 from public.mediai_state s where s.id = 1 for update; -- 넣기 · 바꾸기와 같은 차례로 잡는다
  update public.mediai_docs d set gone_at = now() where d.id = p_id and d.gone_at is null;
  if found then
    update public.mediai_sections s set gone_at = now() where s.doc_id = p_id and s.gone_at is null;
    update public.mediai_state s set ver = s.ver + 1 where s.id = 1;
  end if;
end;
$$;

-- 넣은 차례. 꼭지가 하나도 없는 '직접 적은 답'은 안 나온다
create or replace function public.mediai_docs_list()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.mediai_boss() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'kind', t.kind, 'count', t.n, 'ready', t.ready, 'createdAt', t.created_at)
                              order by t.created_at, t.id), '[]'::jsonb)
      from (select d.id, d.name, d.kind, d.created_at, count(*) as n, count(s.vec) as ready
              from public.mediai_docs d
              join public.mediai_sections s on s.doc_id = d.id and s.gone_at is null
             where d.gone_at is null
             group by d.id) t);
end;
$$;

-- 답을 못 찾아 남긴 질문: 같은 글끼리 한 줄(병원 이름들 · 횟수 · 마지막으로 물은 때), 마지막이 늦은 차례 200묶음. id · 글은 묶음의 마지막 질문
create or replace function public.mediai_left_list()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.mediai_boss() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return (
    with asked as (
      select q.id, q.text, q.created_at, public.mediai_key(q.text) as word,
             coalesce(nullif(btrim(p.display_name), ''), h.name) as hospital
        from public.mediai_questions q
        left join public.hospitals h on h.id = q.hospital_id
        left join public.clinic_profiles p on p.hospital_id = h.id
       where q.left_at is not null and q.closed_at is null
    ), grouped as (
      select (array_agg(a.id order by a.created_at desc, a.id desc))[1] as id,
             (array_agg(a.text order by a.created_at desc, a.id desc))[1] as text,
             coalesce(jsonb_agg(distinct a.hospital) filter (where a.hospital is not null), '[]'::jsonb) as hospitals,
             count(*) as times,
             max(a.created_at) as last_at
        from asked a
       group by a.word
       order by max(a.created_at) desc, 1
       limit 200
    )
    select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'text', g.text, 'hospitals', g.hospitals, 'times', g.times, 'lastAt', g.last_at)
                              order by g.last_at desc, g.id), '[]'::jsonb)
      from grouped g);
end;
$$;

-- 답 적기: '직접 적은 답'에 꼭지를 더하고 그 묶음을 닫는다. 다른 관리자가 먼저 닫았으면 22023(답이 두 번 들어가지 않게)
create or replace function public.mediai_write_answer(p_id uuid, p_title text, p_answer text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_title text := regexp_replace(p_title, '^\s+|\s+$', '', 'g');
  v_answer text := regexp_replace(p_answer, '^\s+|\s+$', '', 'g');
  v_doc uuid;
begin
  if not public.mediai_boss() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if v_title is null or char_length(v_title) not between 1 and 120 or v_answer is null or char_length(v_answer) not between 1 and 1000 then
    raise exception 'bad note' using errcode = '22023';
  end if;
  if not public.mediai_close_group(p_id) then
    raise exception 'no such question' using errcode = '22023';
  end if;
  select d.id into v_doc from public.mediai_docs d where d.kind = 'note' and d.gone_at is null;
  if not found then
    insert into public.mediai_docs (name, kind, created_by) values ('직접 적은 답', 'note', (select auth.uid())) returning id into v_doc;
  end if;
  insert into public.mediai_sections (doc_id, ord, title, body)
    select v_doc, coalesce(max(s.ord) + 1, 0), v_title, v_answer from public.mediai_sections s where s.doc_id = v_doc;
  update public.mediai_state s set ver = s.ver + 1 where s.id = 1;
end;
$$;

-- 답 없이 치우기. 이미 닫혔으면 그대로, 남긴 질문이 아니면 22023
create or replace function public.mediai_left_close(p_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.mediai_boss() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not public.mediai_close_group(p_id)
     and not exists (select 1 from public.mediai_questions q where q.id = p_id and q.closed_at is not null) then
    raise exception 'no such question' using errcode = '22023';
  end if;
end;
$$;

create or replace function public.mediai_notes()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.mediai_boss() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'title', s.title, 'body', s.body) order by s.ord, s.id), '[]'::jsonb)
      from public.mediai_sections s
      join public.mediai_docs d on d.id = s.doc_id and d.kind = 'note'
     where s.gone_at is null);
end;
$$;

-- 직접 적은 답 고치기: 옛 꼭지는 빠지고 같은 제목 · 자리로 새 꼭지가 생긴다. 빈 글이면 빠지기만 한다
create or replace function public.mediai_note_save(p_id uuid, p_body text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_body text := regexp_replace(p_body, '^\s+|\s+$', '', 'g');
  v_doc uuid;
  v_ord integer;
  v_title text;
begin
  if not public.mediai_boss() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if v_body is null or char_length(v_body) > 1000 then
    raise exception 'bad note' using errcode = '22023';
  end if;
  update public.mediai_state s set ver = s.ver + 1 where s.id = 1;
  update public.mediai_sections s
     set gone_at = now()
    from public.mediai_docs d
   where s.id = p_id and s.gone_at is null and d.id = s.doc_id and d.kind = 'note'
  returning s.doc_id, s.ord, s.title into v_doc, v_ord, v_title;
  if not found then
    raise exception 'no such note' using errcode = '22023';
  end if;
  if v_body <> '' then
    insert into public.mediai_sections (doc_id, ord, title, body) values (v_doc, v_ord, v_title, v_body);
  end if;
end;
$$;

-- ⑦ 실행 권한: 모두 거둔 뒤 화면이 부르는 것만 authenticated에. 나머지(boss · key · ahead · awake · close_group)는 정의자 함수 안에서만 돈다
revoke all on function public.mediai_can() from public, anon, authenticated;
revoke all on function public.mediai_boss() from public, anon, authenticated;
revoke all on function public.mediai_key(text) from public, anon, authenticated;
revoke all on function public.mediai_ahead(uuid, timestamptz, uuid) from public, anon, authenticated;
revoke all on function public.mediai_awake() from public, anon, authenticated;
revoke all on function public.mediai_close_group(uuid) from public, anon, authenticated;
revoke all on function public.mediai_ask(text) from public, anon, authenticated;
revoke all on function public.mediai_my(uuid) from public, anon, authenticated;
revoke all on function public.mediai_drop(uuid) from public, anon, authenticated;
revoke all on function public.mediai_leave(uuid) from public, anon, authenticated;
revoke all on function public.mediai_on() from public, anon, authenticated;
revoke all on function public.mediai_top() from public, anon, authenticated;
revoke all on function public.mediai_next(boolean) from public, anon, authenticated;
revoke all on function public.mediai_answer(uuid, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.mediai_index(integer) from public, anon, authenticated;
revoke all on function public.mediai_set_vecs(jsonb) from public, anon, authenticated;
revoke all on function public.mediai_put_doc(text, jsonb, uuid) from public, anon, authenticated;
revoke all on function public.mediai_drop_doc(uuid) from public, anon, authenticated;
revoke all on function public.mediai_docs_list() from public, anon, authenticated;
revoke all on function public.mediai_left_list() from public, anon, authenticated;
revoke all on function public.mediai_write_answer(uuid, text, text) from public, anon, authenticated;
revoke all on function public.mediai_left_close(uuid) from public, anon, authenticated;
revoke all on function public.mediai_notes() from public, anon, authenticated;
revoke all on function public.mediai_note_save(uuid, text) from public, anon, authenticated;
grant execute on function public.mediai_can() to authenticated;
grant execute on function public.mediai_ask(text) to authenticated;
grant execute on function public.mediai_my(uuid) to authenticated;
grant execute on function public.mediai_drop(uuid) to authenticated;
grant execute on function public.mediai_leave(uuid) to authenticated;
grant execute on function public.mediai_on() to authenticated;
grant execute on function public.mediai_top() to authenticated;
grant execute on function public.mediai_next(boolean) to authenticated;
grant execute on function public.mediai_answer(uuid, text, text, jsonb) to authenticated;
grant execute on function public.mediai_index(integer) to authenticated;
grant execute on function public.mediai_set_vecs(jsonb) to authenticated;
grant execute on function public.mediai_put_doc(text, jsonb, uuid) to authenticated;
grant execute on function public.mediai_drop_doc(uuid) to authenticated;
grant execute on function public.mediai_docs_list() to authenticated;
grant execute on function public.mediai_left_list() to authenticated;
grant execute on function public.mediai_write_answer(uuid, text, text) to authenticated;
grant execute on function public.mediai_left_close(uuid) to authenticated;
grant execute on function public.mediai_notes() to authenticated;
grant execute on function public.mediai_note_save(uuid, text) to authenticated;
