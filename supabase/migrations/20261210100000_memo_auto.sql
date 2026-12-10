-- 청구메모 설정 저절로 맞추기 DB: 표 claim_memo_auto(병원마다 한 줄 — 칸 주인 · 바뀜 기록 · 막은 열쇠 · 다음에 넣을 것 · 물음 ·
-- 잰 숫자 · 달마다 숫자)와 관리자 정의자 함수 둘 admin_save_memo_auto(p_phrases jsonb, p_auto jsonb) · admin_memo_auto_list()
-- (spec memo-auto REQ-10709, design.md '9. DB', ADR-071)
--
-- 실행: 운영자가 Supabase 관리 화면 → SQL Editor에 이 파일 전체를 붙여 한 번 실행한다(앱·CLI는 실행하지 않는다). 사용자 OK 뒤에.
-- 먼저: 20261028000000_auth.sql(hospitals·admins 표) · 20261030000000_precheck_settings.sql(my_hospital_id()·touch_updated_at()·
-- claim_hospital_settings 표) · 20261122000000_multi_admin.sql(admins.is_owner 칸 — 주 관리자) ·
-- 20261124000000_admin_view.sql(admin_view_hospital_id())이 들어가 있어야 한다 — 이 파일은 그 함수·표를 부르기만 한다(다시 만들지 않는다).
-- 두 번 붙여 넣어도 그대로다(표는 없을 때만 만들고, 트리거·정책은 지우고 다시 만들고, 함수는 바꿔 쓰고, 권한은 거두고 다시 주고,
-- 주 관리자 병원 줄은 없을 때만 넣는다. 이미 있던 기록 줄·병원 문구 줄은 그대로 — 원장님이 켠 값을 덮지 않는다).
-- 관문: 이 파일을 먼저 붙여 넣고 그다음 사이트에 올린다. 안 붙인 동안 새 사이트는 기록 읽기가 실패해 저절로 맞추기를 하지 않고
-- 지금처럼 불러오며(띠 없음), 설정 → 병원 문구 [저절로 바뀐 것]은 오류 카드, 관리자 승인 탭 칸은 '—'다. 사람 적기는 삼킨다.
-- 이 파일만 먼저 붙인 동안에도 옛 사이트는 그대로 돈다(아무도 이 표·함수를 부르지 않는다).
--
-- 무엇을 왜: 다른 병원도 우리 의원처럼 메모를 거의 안 고치게, 청구 [자료 불러오기] 때 Worker가 '우리가 만든 메모 ↔ 비트에 최종으로
-- 들어간 메모'를 견줘 병원 문구(phrases)를 저절로 만들고 다듬는다(사용자 2026-12-10 "내가 지금 쓰는 것처럼 다른 병원들도 쓰게 하고 싶어").
-- 그 기록 — 칸 주인(사람 · 프로그램), 바뀜 기록(무엇 · 전 · 뒤 틀 글 · 근거 수), 막은 열쇠, 다음에 넣을 것, 물음, 잰 숫자, 달마다 숫자 —
-- 을 이 표 한 줄에 둔다(phrases에는 새 칸을 하나도 더하지 않는다 — 옛 화면 PC가 막히지 않게). 틀 글은 서로 다른 환자 2명 이상 ·
-- 진료 3번 이상에서 나온 것만이고 이름·차트번호·진료 날짜·차트 원문은 들어가지 않는다(개인정보 모양이나 불러온 환자 이름·차트번호가
-- 든 글은 앱이 뺀다 — 모양 검사는 앱 한 곳, DB는 jsonb 종류·크기만 본다). 병원마다 한 줄이고 승인된 원장이 자기 병원 줄만 읽고 넣고
-- 고친다(지우기 없음, 데스크 없음). 관리자가 그 의원을 보는 중이면 지금 병원별 표처럼 정책 둘('관리자 보는 의원 읽기'·restrictive
-- '보는 중에는 그 의원만 · 쓰기 없음')로 그 의원 줄만 읽고 쓰지 못한다.
-- 보는 중 관리자의 되돌리기 · 물음 답 · 켜고 끄기는 정의자 함수 admin_save_memo_auto 하나로만 쓴다: 관리자(admins에 자기 줄)이고 보기
-- 열쇠가 유효할 때(admin_view_hospital_id()가 그 의원 id)만 그 의원 claim_hospital_settings의 phrases(p_phrases가 객체일 때, 줄이 없으면
-- 새 줄)와 claim_memo_auto의 여섯 칸(auto_on·origin·changes·blocked·pending·asks 가운데 p_auto에 든 것만, 줄이 없으면 새 줄)을 쓴다.
-- 관리자 승인 탭 칸은 정의자 함수 admin_memo_auto_list로 승인된 병원마다 숫자만(켬, 마지막으로 잰 것, 달마다 숫자, 이번 한국 달 저절로
-- 바뀐 수 · 되돌린 수, 답 안 한 물음 수) 읽는다(바뀜 글은 주지 않는다).
-- 우리 의원(주 관리자 admins.is_owner의 병원)은 손으로 맞춘 설정을 그대로 쓰도록 줄을 끔(auto_on = false)으로 만든다.
-- 지금 표·칸·정책·표 권한·함수는 하나도 바꾸지 않는다(표 하나와 함수 둘을 더하기만).
--
-- 권한: claim_memo_auto는 RLS를 켜고 PUBLIC·anon·authenticated 권한을 다 거둔 뒤 authenticated에 읽기와 여덟 칸(auto_on·origin·
-- changes·blocked·pending·asks·last_eval·months) 넣기·고치기만 준다(hospital_id는 DB 기본값 my_hospital_id()로만, updated_at은
-- 트리거로만). anon은 아무것도 못 한다. 새 함수 둘은 로그인한 사용자(authenticated)만 실행하고 PUBLIC·anon은 못 한다.
-- admin_save_memo_auto는 관리자가 아니거나 보는 중이 아니면 42501(인자 검사보다 먼저), p_phrases가 SQL NULL도 객체도 아니거나 p_auto가
-- 객체가 아니거나 모르는 열쇠 · 틀린 jsonb 종류가 있으면 22023 — 둘 다 아무것도 쓰지 않는다. admin_memo_auto_list는 관리자가 아니면 42501.

-- ① 표: 병원마다 기록 한 줄. 일곱 jsonb 칸 글자 바이트 합이 1,000,000까지(앱은 900,000으로 자른다)
create table if not exists public.claim_memo_auto (
  hospital_id uuid primary key default public.my_hospital_id() references public.hospitals (id) on delete cascade,
  auto_on boolean not null default true,
  origin jsonb not null default '{}'::jsonb check (jsonb_typeof(origin) = 'object'),
  changes jsonb not null default '[]'::jsonb check (jsonb_typeof(changes) = 'array'),
  blocked jsonb not null default '[]'::jsonb check (jsonb_typeof(blocked) = 'array'),
  pending jsonb not null default '[]'::jsonb check (jsonb_typeof(pending) = 'array'),
  asks jsonb not null default '[]'::jsonb check (jsonb_typeof(asks) = 'array'),
  last_eval jsonb check (last_eval is null or jsonb_typeof(last_eval) = 'object'),
  months jsonb not null default '{}'::jsonb check (jsonb_typeof(months) = 'object'),
  updated_at timestamptz not null default now(),
  constraint claim_memo_auto_size_check check (
    octet_length(origin::text) + octet_length(changes::text) + octet_length(blocked::text) + octet_length(pending::text)
    + octet_length(asks::text) + octet_length(coalesce(last_eval, 'null'::jsonb)::text) + octet_length(months::text) <= 1000000
  )
);

-- 고칠 때마다 updated_at = 지금(지금 함수 touch_updated_at) — 앱은 이 값으로 CAS 쓰기를 한다
drop trigger if exists claim_memo_auto_touch on public.claim_memo_auto;
create trigger claim_memo_auto_touch before update on public.claim_memo_auto
  for each row execute function public.touch_updated_at();

alter table public.claim_memo_auto enable row level security;

-- Supabase는 새 표에 anon·authenticated 모든 권한을 기본으로 준다. 먼저 다 거두고 필요한 것만 준다(지우기 없음)
revoke all on table public.claim_memo_auto from public, anon, authenticated;
grant select on table public.claim_memo_auto to authenticated;
grant insert (auto_on, origin, changes, blocked, pending, asks, last_eval, months), update (auto_on, origin, changes, blocked, pending, asks, last_eval, months) on table public.claim_memo_auto to authenticated;

-- ② 정책: 승인된 내 병원 줄만 + 관리자 보는 의원 읽기 + 보는 중에는 그 의원만 · 쓰기 없음(memo_book.sql 글 그대로)
-- (select …): 줄마다가 아니라 문장마다 한 번 계산한다(Supabase 권장). 승인 안 된 병원·데스크는 null이라 아무 줄과도 같지 않다
drop policy if exists "승인된 내 병원 줄만" on public.claim_memo_auto;
create policy "승인된 내 병원 줄만" on public.claim_memo_auto
  for all to authenticated
  using (hospital_id = (select public.my_hospital_id()))
  with check (hospital_id = (select public.my_hospital_id()));

drop policy if exists "관리자 보는 의원 읽기" on public.claim_memo_auto;
create policy "관리자 보는 의원 읽기" on public.claim_memo_auto
  for select to authenticated
  using (hospital_id = (select public.admin_view_hospital_id()));

drop policy if exists "보는 중에는 그 의원만 · 쓰기 없음" on public.claim_memo_auto;
create policy "보는 중에는 그 의원만 · 쓰기 없음" on public.claim_memo_auto
  as restrictive for all to authenticated
  using ((select public.admin_view_hospital_id()) is null
         or hospital_id = (select public.admin_view_hospital_id()))
  with check ((select public.admin_view_hospital_id()) is null);

-- ③ 우리 의원(주 관리자의 병원)은 끔으로 시작한다. 이미 줄이 있으면 그대로(원장님이 켠 값을 덮지 않음)
insert into public.claim_memo_auto (hospital_id, auto_on)
select h.id, false
  from public.hospitals h
  join public.admins a on a.user_id = h.owner_id
 where a.is_owner
on conflict (hospital_id) do nothing;

-- ④ 보는 중 관리자 저장: 관리자 → 보는 중 → 인자 차례로 보고(쓰기 전에 다 본다), 보는 의원의 병원 문구 phrases와 기록 줄 몇 칸만 쓴다
create or replace function public.admin_save_memo_auto(p_phrases jsonb, p_auto jsonb)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid;
  v_key text;
  v_kind text;
begin
  if not exists (select 1 from public.admins a where a.user_id = (select auth.uid())) then
    raise exception 'not an admin' using errcode = '42501';
  end if;
  v_hospital := public.admin_view_hospital_id();
  if v_hospital is null then
    raise exception 'not viewing a clinic' using errcode = '42501';
  end if;
  if p_phrases is not null and jsonb_typeof(p_phrases) <> 'object' then
    raise exception 'phrases not allowed' using errcode = '22023';
  end if;
  if p_auto is null or jsonb_typeof(p_auto) <> 'object' then
    raise exception 'auto not allowed' using errcode = '22023';
  end if;
  for v_key, v_kind in select e.key, jsonb_typeof(e.value) from jsonb_each(p_auto) e loop
    if not ((v_key = 'auto_on' and v_kind = 'boolean')
            or (v_key = 'origin' and v_kind = 'object')
            or (v_key in ('changes', 'blocked', 'pending', 'asks') and v_kind = 'array')) then
      raise exception 'auto field not allowed' using errcode = '22023';
    end if;
  end loop;
  if p_phrases is not null then
    insert into public.claim_hospital_settings (hospital_id, phrases) values (v_hospital, p_phrases)
    on conflict (hospital_id) do update set phrases = excluded.phrases, updated_at = now();
  end if;
  if p_auto <> '{}'::jsonb then
    insert into public.claim_memo_auto (hospital_id) values (v_hospital)
    on conflict (hospital_id) do nothing;
    update public.claim_memo_auto m
       set auto_on = coalesce((p_auto ->> 'auto_on')::boolean, m.auto_on),
           origin = coalesce(p_auto -> 'origin', m.origin),
           changes = coalesce(p_auto -> 'changes', m.changes),
           blocked = coalesce(p_auto -> 'blocked', m.blocked),
           pending = coalesce(p_auto -> 'pending', m.pending),
           asks = coalesce(p_auto -> 'asks', m.asks)
     where m.hospital_id = v_hospital;
  end if;
end;
$$;

-- ⑤ 관리자 목록: 관리자만, 승인된 병원 가운데 줄이 있는 병원마다 숫자 칸만(바뀜 글 · 물음 글은 주지 않는다). 이번 달은 한국 달
create or replace function public.admin_memo_auto_list()
returns table (hospital_id uuid, auto_on boolean, last_eval jsonb, months jsonb, auto_month int, undone_month int, asks_open int)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_month text := to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM');
begin
  if not exists (select 1 from public.admins a where a.user_id = (select auth.uid())) then
    raise exception 'not an admin' using errcode = '42501';
  end if;
  return query
  select m.hospital_id,
         m.auto_on,
         m.last_eval,
         m.months,
         (select count(*)::int from jsonb_array_elements(m.changes) as c(v)
           where c.v ->> 'who' = 'auto' and coalesce(c.v ->> 'kind', '') <> 'reset' and left(c.v ->> 'at', 7) = v_month),
         (select count(*)::int from jsonb_array_elements(m.changes) as c(v)
           where left(c.v ->> 'undone', 7) = v_month),
         (select count(*)::int from jsonb_array_elements(m.asks) as q(v)
           where q.v ->> 'answer' is null)
    from public.claim_memo_auto m
    join public.hospitals h on h.id = m.hospital_id
   where h.status = 'approved'
   order by m.hospital_id;
end;
$$;

-- 권한: Postgres는 새 함수를 PUBLIC에, Supabase는 anon·authenticated에도 연다. 다 거두고 authenticated에만 실행을 준다
revoke all on function public.admin_save_memo_auto(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.admin_save_memo_auto(jsonb, jsonb) to authenticated;
revoke all on function public.admin_memo_auto_list() from public, anon, authenticated;
grant execute on function public.admin_memo_auto_list() to authenticated;
