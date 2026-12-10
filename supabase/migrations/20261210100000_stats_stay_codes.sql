-- 통계 '환자가 머문 시간' 고른 처방 코드: 표 stats_stay_codes(병원이 고른 볼 처방 코드 view · 뺄 처방 코드 skip)와
-- 트리거 함수 stats_stay_codes_cap(한 병원 한 종류 30개) (spec new-stay REQ-10904, design.md '설정 표', ADR-073)
--
-- 실행: 운영자가 Supabase 관리 화면 → SQL Editor에 이 파일 전체를 붙여 한 번 실행한다(사용자가 OK한 뒤에만. 앱·CLI는 실행하지 않는다).
-- 먼저 20261028000000_auth.sql(hospitals)·20261118100000_desk_accounts.sql(my_desk_hospital_id())·
-- 20261124000000_admin_view.sql(admin_view_hospital_id())이 들어가 있어야 한다(그 앞 모든 migration도).
-- my_hospital_id()는 C1 글자 그대로 다시 만든다(다른 공용 함수는 만들지도 바꾸지도 않는다).
-- 두 번 붙여 넣어도 그대로다(표는 없을 때만 만들고, 함수·트리거는 같은 글로 바꿔 쓰고, 권한은 거두고 다시 주고, 정책은 지우고 다시 만든다.
-- 이미 있던 줄과 넣은 시각은 그대로다).
-- 관문: 이 파일을 먼저 붙여 넣고 그다음 사이트에 올린다(없으면 통계 '환자가 머문 시간' 카드의 코드 띠가 읽기 오류 한 줄을 보이고
-- 숫자는 코드 없이 세며, 저절로 올리기는 고른 코드를 못 읽어 통째 저장 일만 쉰다. 다른 기능은 그대로다).
--
-- 무엇을 왜: 원장이 카드에서 고른 볼 처방 코드·뺄 처방 코드를 병원 설정으로 두어, 비트 PC에서 다음에 불러올 때부터 모든 PC가
-- 같은 코드로 센 숫자를 본다. 한 줄 = 병원 hospital_id + 종류 kind('view' = 볼 코드 | 'skip' = 뺄 코드) + 처방 코드 code + 넣은 시각
-- created_at(= 고른 차례)뿐이고 환자 칸은 없다(차트번호·진료일·머문 분은 Web Worker 메모리에만 있고, 셈도 Worker가 한다).
-- 기본 열쇠가 (hospital_id, code)라 한 코드는 한쪽에만 있다. 다른 쪽으로 옮기기는 지우고 다시 넣는다(다시 넣은 코드는 맨 뒤로 간다).
-- 고치기는 없다.
--
-- 권한: RLS를 켜고 기본 권한을 public·anon·authenticated 모두에서 거둔 뒤, 로그인한 사용자(authenticated)에게 읽기·지우기와
-- 두 칸(kind·code) 넣기만 준다. hospital_id·created_at은 칸 권한이 없어 DB가 정한다(내 병원 · 지금). 정책은 승인된 의원 원장의 내 병원 줄
-- 읽기·넣기·지우기(데스크·승인 대기·거절·병원 없음은 my_hospital_id()가 null이라 0줄, 넣기 42501), 데스크는 데스크 병원 줄 읽기만
-- ('데스크 고른 코드 읽기', stats_snapshots.sql의 '데스크 만든 줄 읽기'와 같은 꼴 — 데스크 길 저절로 올리기가 이 코드로 센다.
-- 데스크 넣기 42501·지우기 0줄), 그리고 admin_view.sql ⑤와 같은 보는 중 정책 둘(보기 ○: 보는 중이면 그 의원 줄만 읽고
-- 넣기·지우기는 모두 막힘). 로그인 안 한 사용자(anon)는 아무것도 못 한다.
-- 제약: 종류 view·skip, 코드 1~40자·제어 문자 없음, 한 병원 한 종류 30개(넘게 넣으면 트리거가 54000).
-- 앞뒤 빈칸 없앰·대문자·전화·주민번호·메일 모양 거부는 앱 검사(lib/payload/validate.ts validateStayCode) 한 곳이다.
-- 트리거 함수 stats_stay_codes_cap은 부른 사람 권한이라 RLS 안의 자기 병원 줄만 센다(보는 중·데스크는 0이라 지나가고 RLS가 42501).
-- 누구에게도 실행 권한이 없다(트리거로만 돈다)

-- 여러 브랜치가 같이 쓰는 함수(cross-branch C1, 글자 그대로)
create or replace function public.my_hospital_id() returns uuid language sql stable security definer set search_path = ''
  as $$ select h.id from public.hospitals h where h.owner_id = (select auth.uid()) and h.status = 'approved' $$;
revoke execute on function public.my_hospital_id() from public, anon;
grant execute on function public.my_hospital_id() to authenticated;

-- ① 표: 고른 처방 코드. 환자 칸 없음
create table if not exists public.stats_stay_codes (
  hospital_id uuid not null default public.my_hospital_id() references public.hospitals (id) on delete cascade,
  kind text not null check (kind in ('view', 'skip')),
  code text not null check (char_length(code) between 1 and 40 and code !~ '[[:cntrl:]]'),
  created_at timestamptz not null default now(),
  primary key (hospital_id, code)
);

-- ② 한 병원 한 종류 30개: 부른 사람 권한이라 RLS 안의 자기 병원 줄만 센다(보는 중이면 내 병원 줄이 숨어 0이라 지나가고 RLS가 42501).
-- 병원이 없으면(데스크·대기·거절·병원 없음) 세지 않는다(RLS·not null이 막는다). 오류 글에 넣은 값을 담지 않는다
create or replace function public.stats_stay_codes_cap() returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if new.hospital_id is not null
     and (select count(*) from public.stats_stay_codes s where s.hospital_id = new.hospital_id and s.kind = new.kind) >= 30 then
    raise exception 'stats_stay_codes: too many codes' using errcode = '54000';
  end if;
  return new;
end
$$;
-- Postgres는 새 함수를 PUBLIC에, Supabase는 anon·authenticated에도 연다. 트리거는 이 권한 없이 돈다 — 다 거둔다
revoke all on function public.stats_stay_codes_cap() from public, anon, authenticated;
create or replace trigger stats_stay_codes_cap before insert on public.stats_stay_codes
  for each row execute function public.stats_stay_codes_cap();

-- ③ 권한: Supabase는 새 표에 anon·authenticated 모든 권한을 기본으로 준다. 먼저 다 거두고 필요한 것만 준다
alter table public.stats_stay_codes enable row level security;
revoke all on table public.stats_stay_codes from public, anon, authenticated;
grant select, delete on table public.stats_stay_codes to authenticated;
grant insert (kind, code) on table public.stats_stay_codes to authenticated;
-- 고치기 권한 없음

-- ④ 정책. (select …): 문장마다 한 번 계산한다. 승인되지 않은 병원은 null이라 아무 줄도 맞지 않는다
drop policy if exists "내 병원 고른 코드 읽기" on public.stats_stay_codes;
create policy "내 병원 고른 코드 읽기" on public.stats_stay_codes for select to authenticated
  using (hospital_id = (select public.my_hospital_id()));
drop policy if exists "내 병원 고른 코드 넣기" on public.stats_stay_codes;
create policy "내 병원 고른 코드 넣기" on public.stats_stay_codes for insert to authenticated
  with check (hospital_id = (select public.my_hospital_id()));
drop policy if exists "내 병원 고른 코드 지우기" on public.stats_stay_codes;
create policy "내 병원 고른 코드 지우기" on public.stats_stay_codes for delete to authenticated
  using (hospital_id = (select public.my_hospital_id()));
-- 데스크 읽기(stats_snapshots.sql '데스크 만든 줄 읽기'와 같은 꼴): 데스크 병원 줄만. 넣기·지우기는 원장만
drop policy if exists "데스크 고른 코드 읽기" on public.stats_stay_codes;
create policy "데스크 고른 코드 읽기" on public.stats_stay_codes for select to authenticated
  using (hospital_id = (select public.my_desk_hospital_id()));
-- 보는 중 정책 둘(admin_view.sql ⑤의 '보기 ○' 표와 같은 글자 · 이 표만)
drop policy if exists "관리자 보는 의원 읽기" on public.stats_stay_codes;
create policy "관리자 보는 의원 읽기" on public.stats_stay_codes for select to authenticated
  using (hospital_id = (select public.admin_view_hospital_id()));
drop policy if exists "보는 중에는 그 의원만 · 쓰기 없음" on public.stats_stay_codes;
create policy "보는 중에는 그 의원만 · 쓰기 없음" on public.stats_stay_codes as restrictive for all to authenticated
  using ((select public.admin_view_hospital_id()) is null or hospital_id = (select public.admin_view_hospital_id()))
  with check ((select public.admin_view_hospital_id()) is null);
