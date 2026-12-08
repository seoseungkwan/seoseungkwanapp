-- 그 의원 지난 메모 DB: 표 claim_memo_books(병원마다 한 줄 — 청구 [자료 불러오기] 때 Worker가 12개월 이력의 비트 청구메모를
-- 같은 글끼리 묶은 '지난 메모' 한 장)와 보는 중 관리자 병원 문구 저장 정의자 함수 admin_save_hospital_phrases(p_phrases jsonb)
-- (spec memo-book REQ-10503, design.md '4. DB', ADR-070)
--
-- 실행: 운영자가 Supabase 관리 화면 → SQL Editor에 이 파일 전체를 붙여 한 번 실행한다(앱·CLI는 실행하지 않는다). 사용자 OK 뒤에.
-- 먼저: 20261028000000_auth.sql(hospitals·admins 표) · 20261030000000_precheck_settings.sql(my_hospital_id()·touch_updated_at()·
-- claim_hospital_settings 표) · 20261119000000_clinic_profile.sql(claim_hospital_settings.input_mode 칸) ·
-- 20261124000000_admin_view.sql(admin_view_hospital_id())이 들어가 있어야 한다 — 이 파일은 그 함수·표를 부르기만 한다(다시 만들지 않는다).
-- 두 번 붙여 넣어도 그대로다(표는 없을 때만 만들고, 트리거·정책은 지우고 다시 만들고, 함수는 바꿔 쓰고, 권한은 거두고 다시 준다.
-- 이미 있던 지난 메모 줄·병원 문구 줄은 그대로).
-- 관문: 이 파일을 먼저 붙여 넣고 그다음 사이트에 올린다. 안 붙인 동안 새 사이트는 지난 메모 올리기가 실패하고(삼킴, 다음 불러오기에
-- 다시), 설정 → 병원 문구 [지난 메모]는 읽기 실패 카드, 보는 중 병원 문구 저장은 E-SETTINGS-FAILED다. 다른 일은 그대로.
-- 이 파일만 먼저 붙인 동안에도 옛 사이트는 그대로 돈다(아무도 이 표·함수를 부르지 않는다).
--
-- 무엇을 왜: 관리자가 다른 의원이 지금껏 어떤 처방에 어떤 청구 메모를 써 왔는지 보고 그 의원 병원 문구(메모 자동화 설정)를 고쳐 준다
-- (사용자 2026-12-08 "환자 차트번호 이름은 필요없어 … 거기가 지금껏 어떤 처방에 어떻게 써왔고 … 청구메모 자동화 설정을 하고싶은거야").
-- 지난 메모 한 장은 서로 다른 환자 2명 이상에게 쓴 같은 메모 글(500자까지, 글 안 연도 든 날짜는 {날짜})과 늘 함께 나온 처방 코드·이름·
-- 진료 수·환자 수만 담는다. 환자 이름·차트번호·진료 날짜·내원번호는 들어가지 않는다(한 명에게만 쓴 글은 개수만, 개인정보 모양이나
-- 불러온 환자 이름·차트번호가 든 글은 Worker가 뺀다 — 모양 검사는 앱 한 곳, DB는 객체·크기·숫자 범위만 본다).
-- 병원마다 한 줄이고 승인된 원장이 자기 병원 줄만 읽고 넣고 고친다(지우기 없음, 데스크 없음). 관리자가 그 의원을 보는 중이면
-- 지금 병원별 표처럼 정책 둘('관리자 보는 의원 읽기'·restrictive '보는 중에는 그 의원만 · 쓰기 없음')로 그 의원 줄만 읽고 쓰지 못한다.
-- 보는 중 관리자가 그 의원 병원 문구를 저장할 때는 정의자 함수 admin_save_hospital_phrases 하나만 쓴다: 관리자(admins에 자기 줄)이고
-- 보기 열쇠가 유효할 때(admin_view_hospital_id()가 그 의원 id — 끝나지 않은 12시간 안 보기 줄 · 승인된 의원)만 그 의원
-- claim_hospital_settings의 phrases만 넣거나 고친다(dx_links·input_mode는 그대로, 줄이 없으면 새 줄, updated_at = 지금).
-- 크기는 병원 문구 표 검사가 그대로 막는다. 지금 표·칸·정책·표 권한·함수는 하나도 바꾸지 않는다(표 하나와 함수 하나를 더하기만).
--
-- 권한: claim_memo_books는 RLS를 켜고 PUBLIC·anon·authenticated 권한을 다 거둔 뒤 authenticated에 읽기와 네 칸(book·memo_visits·
-- period_from·period_to) 넣기·고치기만 준다(hospital_id는 DB 기본값 my_hospital_id()로만, updated_at은 트리거로만). anon은 아무것도 못 한다.
-- admin_save_hospital_phrases는 로그인한 사용자(authenticated)만 실행하고 PUBLIC·anon은 못 한다. 관리자가 아니거나 보는 중이 아니면
-- 42501(인자 검사보다 먼저), p_phrases가 null이거나 객체가 아니면 22023 — 둘 다 아무것도 쓰지 않는다.

-- ① 표: 병원마다 지난 메모 한 장. 장(book)은 jsonb 객체이고 글자가 1,000,000바이트까지(앱 jsonbBytes와 같은 셈)
create table if not exists public.claim_memo_books (
  hospital_id uuid primary key default public.my_hospital_id() references public.hospitals (id) on delete cascade,
  book jsonb not null check (jsonb_typeof(book) = 'object' and octet_length(book::text) <= 1000000),
  memo_visits int not null check (memo_visits between 0 and 200000),
  period_from date not null,
  period_to date not null,
  updated_at timestamptz not null default now(),
  constraint claim_memo_books_period_check check (period_from <= period_to)
);

-- 고칠 때마다 updated_at = 지금(지금 함수 touch_updated_at)
drop trigger if exists claim_memo_books_touch on public.claim_memo_books;
create trigger claim_memo_books_touch before update on public.claim_memo_books
  for each row execute function public.touch_updated_at();

alter table public.claim_memo_books enable row level security;

-- Supabase는 새 표에 anon·authenticated 모든 권한을 기본으로 준다. 먼저 다 거두고 필요한 것만 준다(지우기 없음)
revoke all on table public.claim_memo_books from public, anon, authenticated;
grant select on table public.claim_memo_books to authenticated;
grant insert (book, memo_visits, period_from, period_to), update (book, memo_visits, period_from, period_to) on table public.claim_memo_books to authenticated;

-- ② 정책: 승인된 내 병원 줄만 + 관리자 보는 의원 읽기 + 보는 중에는 그 의원만 · 쓰기 없음(admin_view.sql '병원별 표' 글 그대로)
-- (select …): 줄마다가 아니라 문장마다 한 번 계산한다(Supabase 권장). 승인 안 된 병원·데스크는 null이라 아무 줄과도 같지 않다
drop policy if exists "승인된 내 병원 줄만" on public.claim_memo_books;
create policy "승인된 내 병원 줄만" on public.claim_memo_books
  for all to authenticated
  using (hospital_id = (select public.my_hospital_id()))
  with check (hospital_id = (select public.my_hospital_id()));

drop policy if exists "관리자 보는 의원 읽기" on public.claim_memo_books;
create policy "관리자 보는 의원 읽기" on public.claim_memo_books
  for select to authenticated
  using (hospital_id = (select public.admin_view_hospital_id()));

drop policy if exists "보는 중에는 그 의원만 · 쓰기 없음" on public.claim_memo_books;
create policy "보는 중에는 그 의원만 · 쓰기 없음" on public.claim_memo_books
  as restrictive for all to authenticated
  using ((select public.admin_view_hospital_id()) is null
         or hospital_id = (select public.admin_view_hospital_id()))
  with check ((select public.admin_view_hospital_id()) is null);

-- ③ 보는 중 관리자 병원 문구 저장: 관리자 → 보는 중 → 인자 차례로 보고, 보는 의원 줄의 phrases만 넣거나 고친다
create or replace function public.admin_save_hospital_phrases(p_phrases jsonb)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid;
begin
  if not exists (select 1 from public.admins a where a.user_id = (select auth.uid())) then
    raise exception 'not an admin' using errcode = '42501';
  end if;
  v_hospital := public.admin_view_hospital_id();
  if v_hospital is null then
    raise exception 'not viewing a clinic' using errcode = '42501';
  end if;
  if p_phrases is null or jsonb_typeof(p_phrases) <> 'object' then
    raise exception 'phrases not allowed' using errcode = '22023';
  end if;
  insert into public.claim_hospital_settings (hospital_id, phrases) values (v_hospital, p_phrases)
  on conflict (hospital_id) do update set phrases = excluded.phrases, updated_at = now();
end;
$$;

-- 권한: Postgres는 새 함수를 PUBLIC에, Supabase는 anon·authenticated에도 연다. 다 거두고 authenticated에만 실행을 준다
revoke all on function public.admin_save_hospital_phrases(jsonb) from public, anon, authenticated;
grant execute on function public.admin_save_hospital_phrases(jsonb) to authenticated;
