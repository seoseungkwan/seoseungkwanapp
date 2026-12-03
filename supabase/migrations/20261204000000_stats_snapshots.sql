-- 통계 통째 저장본: 표 stats_snapshots(병원·기간 열쇠·칸마다 그 병원 통계 화면의 비트 칸 결과 한 벌)·새것 유지 트리거
-- stats_snapshots_keep_newer·데스크 함수 둘 desk_snapshot_marks·desk_upsert_snapshots, 그리고 원장님 만든 줄 표
-- stats_doctor_lines의 데스크 읽기 정책 '데스크 만든 줄 읽기' (spec stats-snapshot REQ-4201, design.md '1-1', ADR-061)
--
-- 실행: 운영자가 Supabase 관리 화면 → SQL Editor에 이 파일 전체를 붙여 한 번 실행한다(사용자가 OK한 뒤에만. 앱·CLI는 실행하지 않는다).
-- 먼저 20261028000000_auth.sql(hospitals)·20261118100000_desk_accounts.sql(my_desk_hospital_id())·
-- 20261124000000_admin_view.sql(admin_view_hospital_id())·20261202100000_stats_doctor_lines.sql(stats_doctor_lines)이
-- 들어가 있어야 한다(그 앞 모든 migration도).
-- my_hospital_id()는 C1 글자 그대로 다시 만든다(다른 공용 함수는 만들지도 바꾸지도 않는다).
-- 두 번 붙여 넣어도 그대로다(표는 없을 때만 만들고, 함수는 같은 글로 바꿔 쓰고, 트리거·정책은 지우고 다시 만들고,
-- 권한은 거두고 다시 준다. 이미 있던 줄과 저장 시각은 그대로다).
-- 관문: 이 파일을 먼저 붙여 넣고 그다음 사이트에 올린다(없으면 저절로 올리기는 저장 표시를 못 읽어 통째 저장 일만 빠지고
-- 다른 일은 그대로이며, 관리자 보는 의원 통계 탭의 비트 칸은 '저장된 비트 숫자를 읽지 못했어요' 상자다. 다른 기능은 그대로다).
--
-- 무엇을 왜(ADR-061, 사용자 2026-12-03 밤 "그냥 지금 내가 우리병원통계 볼때 보이는거 다 보이게해줘"): 관리자 '보는 의원'(읽기만)에서는
-- 비트로 불러와야 그려지는 칸(환자 구성·시간대별 접수·원장님별·처방별 신환·재진·신환 1명당·몇 번까지 받나·보고 문장)이 빈 상자다.
-- 그 병원 비트 PC의 저절로 올리기(원장 길·데스크 길)가 빠른 단추 넷(q7d·q30d·q90d·q12m)·달 번호 고리(m01~m12)·기간 없는 칸(all)마다
-- 화면이 그리는 값 그대로를 저장하고, 보는 의원은 그 줄을 읽어 그 병원 화면과 똑같이 그린다.
-- 한 줄 = 병원 + 기간 열쇠 period_key + 칸 part(bit·split·rx는 q·m 열쇠만, wide·report는 all만): 자료 끝 날 as_of, 센 기간 span,
-- 서명 sig(처방 묶음·Block 묶음·만든 줄의 해시 s + 16진 16자), 몸 body(판 번호 v 1 + 합계), 저장 시각 updated_at.
-- 환자 자료는 들어가지 않는다(몸은 묶음 이름·원장님 이름·처방 코드·수·금액뿐이고 차트번호·환자 번호·환자별 날짜·주소·생년월일 칸이 없다).
-- DB는 열쇠·칸 짝·as_of 2020-01-01부터·span 객체 256바이트까지·sig 모양·몸이 객체·v 1·칸마다 글자 크기(bit 131,072 · split 262,144 ·
-- rx 1,048,576 · wide 65,536 · report 32,768바이트)까지만 막는다. 안 모양 검사는 앱 lib/payload/validate.ts validateSnapshotRow 한 곳이다.
-- 새것 유지: 같은 서명에서 새 줄의 as_of가 옛 줄보다 이르면 옛 줄을 그대로 둔다(저장 시각도 그대로 — 늦게 끝난 옛 자료 저장이
-- 새 자료를 덮지 않게). 그 밖(as_of가 같거나 늦거나 서명이 다름)에는 새 줄로 바꾸고 저장 시각 = 지금(서버 시각)이다.
-- 트리거는 데스크 정의자 함수의 쓰기에도 걸린다. 줄은 지우지 않는다(열쇠 고리라 병원마다 많아야 50줄).
--
-- 권한: RLS를 켜고 기본 권한을 public·anon·authenticated 모두에서 거둔 뒤, 로그인한 사용자(authenticated)에게 읽기와
-- 여섯 칸(period_key·part·as_of·span·sig·body) 넣기·고치기만 준다(PostgREST upsert onConflict 'hospital_id,period_key,part').
-- 지우기 권한·정책은 없다. hospital_id·updated_at은 칸 권한이 없어 DB가 정한다(내 병원 · 지금). 정책은 승인된 의원 원장의 내 병원 줄만
-- (데스크·승인 대기·거절·병원 없음은 my_hospital_id()가 null이라 0줄, 넣기 42501), 그리고 admin_view.sql ⑤와 같은 보는 중 정책 둘
-- (보기 ○: 보는 중이면 그 의원 줄만 읽고 넣기·upsert는 42501, 고치기는 0줄). 로그인 안 한 사용자(anon)는 아무것도 못 한다.
-- 데스크(ADR-049 꼴, 20261203100000_stats_inj_weeks.sql과 같은 검사 차례): 표를 바로 읽지 못하고 정의자 함수 둘로만 —
-- desk_snapshot_marks(데스크 병원 줄마다 period_key·part·as_of·sig·span·updated_at만, 몸 없음, period_key·part 차례)·
-- desk_upsert_snapshots(줄마다 여섯 칸을 데스크 병원 줄로 넣기·고치기). 병원은 함수 안에서 my_desk_hospital_id()로만 정한다
-- (병원 id 인자 없음). 원장·데스크 아님·승인 전 병원 데스크·보는 중이면 42501(인자 검사보다 먼저), 줄 목록이 null·배열 아님이면 22023.
-- 두 함수는 authenticated만 실행하고 PUBLIC·anon은 못 한다. 트리거 함수는 누구에게도 실행 권한이 없다(트리거로만 돈다).
-- 데스크 길 저절로 올리기가 서명을 셀 수 있게 stats_doctor_lines에 읽기 정책 '데스크 만든 줄 읽기'(my_desk_hospital_id() 병원 줄만)를
-- 하나 더한다. 그 표의 권한·RLS·다른 정책은 그대로다(넣기·지우기는 지금처럼 원장만 — 데스크 넣기 42501·지우기 0줄)

-- 여러 브랜치가 같이 쓰는 함수(cross-branch C1, 글자 그대로)
create or replace function public.my_hospital_id() returns uuid language sql stable security definer set search_path = ''
  as $$ select h.id from public.hospitals h where h.owner_id = (select auth.uid()) and h.status = 'approved' $$;
revoke execute on function public.my_hospital_id() from public, anon;
grant execute on function public.my_hospital_id() to authenticated;

-- ① 표: 병원·기간 열쇠·칸마다 저장본 한 줄. 환자 칸 없음. 여러 칸을 보는 검사는 is true로 감싼다(check는 NULL을 통과시키므로)
create table if not exists public.stats_snapshots (
  hospital_id uuid not null default public.my_hospital_id() references public.hospitals (id) on delete cascade,
  period_key text not null check (period_key ~ '^(q7d|q30d|q90d|q12m|m(0[1-9]|1[0-2])|all)$'),
  part text not null check (part in ('bit', 'split', 'rx', 'wide', 'report')),
  as_of date not null check (as_of >= date '2020-01-01'),
  span jsonb not null,
  sig text not null check (sig ~ '^s[0-9a-f]{16}$'),
  body jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (hospital_id, period_key, part),
  constraint stats_snapshots_pair_check check (((period_key = 'all') = (part in ('wide', 'report'))) is true),
  constraint stats_snapshots_span_check check ((jsonb_typeof(span) = 'object' and octet_length(span::text) <= 256) is true),
  constraint stats_snapshots_body_check check ((
    jsonb_typeof(body) = 'object'
    and body -> 'v' = '1'::jsonb
    and octet_length(body::text) <= case part when 'bit' then 131072 when 'split' then 262144 when 'rx' then 1048576
                                              when 'wide' then 65536 else 32768 end
  ) is true)
);

-- ② 권한: Supabase는 새 표에 anon·authenticated 모든 권한을 기본으로 준다. 먼저 다 거두고 필요한 것만 준다
alter table public.stats_snapshots enable row level security;
revoke all on table public.stats_snapshots from public, anon, authenticated;
grant select on table public.stats_snapshots to authenticated;
grant insert (period_key, part, as_of, span, sig, body), update (period_key, part, as_of, span, sig, body) on table public.stats_snapshots to authenticated;

-- ③ 정책. (select …): 문장마다 한 번 계산한다. 승인되지 않은 병원은 null이라 아무 줄도 맞지 않는다. 지우기 정책 없음
drop policy if exists "내 병원 통째 저장본 읽기" on public.stats_snapshots;
create policy "내 병원 통째 저장본 읽기" on public.stats_snapshots for select to authenticated
  using (hospital_id = (select public.my_hospital_id()));
drop policy if exists "내 병원 통째 저장본 넣기" on public.stats_snapshots;
create policy "내 병원 통째 저장본 넣기" on public.stats_snapshots for insert to authenticated
  with check (hospital_id = (select public.my_hospital_id()));
drop policy if exists "내 병원 통째 저장본 고치기" on public.stats_snapshots;
create policy "내 병원 통째 저장본 고치기" on public.stats_snapshots for update to authenticated
  using (hospital_id = (select public.my_hospital_id()))
  with check (hospital_id = (select public.my_hospital_id()));
-- 보는 중 정책 둘(admin_view.sql ⑤의 '보기 ○' 표와 같은 글자 · 이 표만)
drop policy if exists "관리자 보는 의원 읽기" on public.stats_snapshots;
create policy "관리자 보는 의원 읽기" on public.stats_snapshots for select to authenticated
  using (hospital_id = (select public.admin_view_hospital_id()));
drop policy if exists "보는 중에는 그 의원만 · 쓰기 없음" on public.stats_snapshots;
create policy "보는 중에는 그 의원만 · 쓰기 없음" on public.stats_snapshots as restrictive for all to authenticated
  using ((select public.admin_view_hospital_id()) is null or hospital_id = (select public.admin_view_hospital_id()))
  with check ((select public.admin_view_hospital_id()) is null);

-- ④ 새것 유지 트리거(AC-4201.4): 같은 서명에서 새 줄의 as_of가 옛 줄보다 이르면 옛 줄을 그대로 둔다(저장 시각도 그대로).
-- 그 밖에는 새 줄이고 저장 시각 = 지금
create or replace function public.stats_snapshots_keep_newer() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.sig = old.sig and new.as_of < old.as_of then
    return old;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
-- Postgres는 새 함수를 PUBLIC에, Supabase는 anon·authenticated에도 연다. 트리거는 이 권한 없이 돈다 — 다 거둔다
revoke all on function public.stats_snapshots_keep_newer() from public, anon, authenticated;
drop trigger if exists stats_snapshots_keep_newer on public.stats_snapshots;
create trigger stats_snapshots_keep_newer before update on public.stats_snapshots
  for each row execute function public.stats_snapshots_keep_newer();

-- ⑤ 데스크 함수 둘(ADR-049 꼴, stats_inj_weeks.sql의 desk_inj_week_marks·desk_upsert_inj_weeks와 같은 검사 차례)

-- 저장 표시: 데스크 병원 줄마다 열쇠·칸·자료 끝 날·서명·센 기간·저장 시각만(몸 없음). period_key·part 차례
create or replace function public.desk_snapshot_marks()
returns table (period_key text, part text, as_of date, sig text, span jsonb, updated_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.my_desk_hospital_id();
begin
  if v_hospital is null or public.admin_view_hospital_id() is not null then
    raise exception 'desk upload not allowed' using errcode = '42501';
  end if;
  return query
    select s.period_key, s.part, s.as_of, s.sig, s.span, s.updated_at
      from public.stats_snapshots s
     where s.hospital_id = v_hospital
     order by s.period_key, s.part;
end;
$$;

-- 저장본 넣기·고치기: 줄마다 여섯 칸을 데스크 병원 줄로(바꾸는 칸 = 원장 PostgREST upsert가 보내는 칸).
-- 줄의 hospital_id·updated_at 열쇠는 쓰지 않는다. 표 제약과 새것 유지 트리거는 그대로 걸린다. 한 줄이라도 틀리면 아무것도 안 바뀐다
create or replace function public.desk_upsert_snapshots(p_rows jsonb)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.my_desk_hospital_id();
begin
  if v_hospital is null or public.admin_view_hospital_id() is not null then
    raise exception 'desk upload not allowed' using errcode = '42501';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'bad rows' using errcode = '22023';
  end if;
  insert into public.stats_snapshots (hospital_id, period_key, part, as_of, span, sig, body)
    select v_hospital, r.period_key, r.part, r.as_of, r.span, r.sig, r.body
      from jsonb_to_recordset(p_rows) as r(period_key text, part text, as_of date, span jsonb, sig text, body jsonb)
  on conflict (hospital_id, period_key, part) do update set
    period_key = excluded.period_key, part = excluded.part, as_of = excluded.as_of,
    span = excluded.span, sig = excluded.sig, body = excluded.body;
end;
$$;

-- 권한: Postgres는 새 함수를 PUBLIC에, Supabase는 anon·authenticated에도 연다. 다 거두고 authenticated에만 실행을 준다
revoke all on function public.desk_snapshot_marks() from public, anon, authenticated;
revoke all on function public.desk_upsert_snapshots(jsonb) from public, anon, authenticated;
grant execute on function public.desk_snapshot_marks() to authenticated;
grant execute on function public.desk_upsert_snapshots(jsonb) to authenticated;

-- ⑥ 만든 줄 데스크 읽기(AC-4201.6): 데스크 길 저절로 올리기가 서명을 셀 수 있게 데스크 병원 줄을 읽는다.
-- 데스크 정책(desk_accounts.sql 꼴)은 더하기만 한다 — 표 권한·RLS·지금 정책 다섯은 그대로(넣기·지우기는 원장만)
drop policy if exists "데스크 만든 줄 읽기" on public.stats_doctor_lines;
create policy "데스크 만든 줄 읽기" on public.stats_doctor_lines for select to authenticated
  using (hospital_id = (select public.my_desk_hospital_id()));
