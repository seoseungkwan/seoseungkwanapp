-- 의사랑 도우미 [자료 불러오기](spec uis-helper REQ-18110 · REQ-18111, design.md 6절, ADR-097 · ADR-098):
-- 고른 기간 저장본 표 uis_spans · 저장 함수 save_uis_spans(원장) · 안쪽 함수 uis_put_spans · 합계 엑셀 바구니 uis-books
--
-- 실행: Claude가 run-sql.mjs로 한 번 넣는다(ssk-supabase-sql). 두 번 넣어도 그대로다(표는 없을 때만 만들고, 함수는 같은 글로 바꿔 쓰고,
-- 정책 · 트리거는 지우고 다시 만든다. 저장한 줄 · 파일은 그대로다).
-- 먼저 들어가 있어야 하는 것: 20261028000000_auth.sql(hospitals · my_hospital_id()) · 20261119000000_clinic_profile.sql(clinic_profiles) ·
-- 20261124000000_admin_view.sql(admin_view_hospital_id() · read_hospital_id() · admin_view_open()) · 20261214200000_clinic_remove.sql(deleted_hospital_file())
-- 관문: 이 파일을 먼저 넣고 그다음 사이트에 올린다(없으면 의사랑 병원의 올리기만 실패하고 다른 화면은 그대로다).
--
-- 무엇을 왜: 의사랑 통계 엑셀을 그대로 올리면 개인정보가 올라간다(사용자 2026-12-22). 그래서 그 PC가 센 합계만 올려
-- 관리자와 다른 PC가 본다. 한 줄 = 병원 + 고른 기간(span_from ~ span_to) + 칸 part(bit · split · rx · board, 몸 모양은 stats_snapshots와 같음).
-- 환자 자료는 들어가지 않는다(몸은 묶음 이름 · 원장님 이름 · 처방 코드 · 수 · 금액뿐). 안 모양 검사는 앱 lib/payload/validate.ts 한 곳이고
-- DB는 날짜 차례 · 서명 모양 · 판 번호 · 칸마다 바이트만 막는다. 병원마다 마지막으로 저장한 기간 60개만 남기고 옛것은 저장할 때 지운다.
--
-- 권한: 표는 RLS를 켜고 기본 권한을 모두 거둔 뒤 로그인한 사용자에게 읽기만 준다(원장은 내 병원, 관리자는 보는 중인 의원만).
-- 쓰기는 정의자 함수 save_uis_spans 하나뿐이고 원장 아님 · 데스크 · 보는 중이면 42501이다. uis_put_spans는 아무도 바로 못 부른다
-- (이 파일의 save_uis_spans와, 올리기 전용 열쇠 함수(ADR-100)만 부른다).

-- ① 표
create table if not exists public.uis_spans (
  hospital_id uuid not null references public.hospitals (id) on delete cascade,
  span_from date not null check (span_from >= date '2020-01-01'),
  span_to date not null,
  part text not null check (part in ('bit', 'split', 'rx', 'board')),
  as_of date not null check (as_of >= date '2020-01-01'),
  sig text not null check (sig ~ '^s[0-9a-f]{16}$'),
  body jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (hospital_id, span_from, span_to, part),
  constraint uis_spans_order_check check (span_from <= span_to),
  constraint uis_spans_body_check check ((
    jsonb_typeof(body) = 'object'
    and body -> 'v' = '1'::jsonb
    and octet_length(body::text) <= case part when 'bit' then 131072 when 'split' then 262144 when 'rx' then 1048576
                                              when 'board' then 1048576 end
  ) is true)
);

-- ② 권한 · 정책
alter table public.uis_spans enable row level security;
revoke all on table public.uis_spans from public, anon, authenticated;
grant select on table public.uis_spans to authenticated;
-- read_hospital_id() = 관리자가 보는 의원, 없으면 내 병원(승인 안 된 병원 · 데스크는 null이라 0줄)
drop policy if exists "고른 기간 저장본 읽기" on public.uis_spans;
create policy "고른 기간 저장본 읽기" on public.uis_spans for select to authenticated
  using (hospital_id = (select public.read_hospital_id()));

-- ③ 트리거 둘: 늦게 끝난 옛 자료가 새 자료를 덮지 않게(stats_snapshots와 같은 규칙) · 기간 60개만
create or replace function public.uis_spans_keep_newer() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.sig = old.sig and new.as_of < old.as_of then
    return old;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.uis_spans_keep_newer() from public, anon, authenticated;
drop trigger if exists uis_spans_keep_newer on public.uis_spans;
create trigger uis_spans_keep_newer before update on public.uis_spans
  for each row execute function public.uis_spans_keep_newer();

create or replace function public.uis_spans_keep_sixty() returns trigger language plpgsql set search_path = '' as $$
begin
  delete from public.uis_spans
   where hospital_id = new.hospital_id
     and (span_from, span_to) not in (
       select span_from, span_to from public.uis_spans
        where hospital_id = new.hospital_id
        group by span_from, span_to
        order by max(updated_at) desc, span_to desc, span_from desc
        limit 60
     );
  return null;
end;
$$;
revoke all on function public.uis_spans_keep_sixty() from public, anon, authenticated;
drop trigger if exists uis_spans_keep_sixty on public.uis_spans;
create trigger uis_spans_keep_sixty after insert or update on public.uis_spans
  for each row execute function public.uis_spans_keep_sixty();

-- ④-0 의사랑 병원인가: 병원 정보의 EMR, 저장한 적이 없으면 가입 때 고른 EMR(앱 useClinicProfile과 같은 규칙)
create or replace function public.uis_clinic(p_hospital uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.hospitals h left join public.clinic_profiles p on p.hospital_id = h.id
     where h.id = p_hospital and coalesce(p.emr, h.emr) = 'uisarang')
$$;
revoke all on function public.uis_clinic(uuid) from public, anon, authenticated;

-- ④ 안쪽 함수: 의사랑 병원의 줄만, 한 번에 1~4줄(한 기간의 칸 넷). 한 줄이라도 틀리면 아무것도 안 바뀐다
create or replace function public.uis_put_spans(p_hospital uuid, p_rows jsonb)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.uis_clinic(p_hospital) then
    raise exception 'not a uisarang clinic' using errcode = '42501';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'bad rows' using errcode = '22023';
  end if;
  if jsonb_array_length(p_rows) not between 1 and 4 then
    raise exception 'bad rows' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_rows) as r(one)
     where jsonb_typeof(r.one) <> 'object'
        or r.one - array['span_from', 'span_to', 'part', 'as_of', 'sig', 'body'] <> '{}'::jsonb
  ) then
    raise exception 'bad rows' using errcode = '22023';
  end if;
  insert into public.uis_spans (hospital_id, span_from, span_to, part, as_of, sig, body)
    select p_hospital, r.span_from, r.span_to, r.part, r.as_of, r.sig, r.body
      from jsonb_to_recordset(p_rows) as r(span_from date, span_to date, part text, as_of date, sig text, body jsonb)
  on conflict (hospital_id, span_from, span_to, part) do update set
    as_of = excluded.as_of, sig = excluded.sig, body = excluded.body;
end;
$$;
revoke all on function public.uis_put_spans(uuid, jsonb) from public, anon, authenticated;

-- ⑤ 원장 저장 입구: 병원은 함수 안에서만 정한다(병원 번호 인자 없음)
create or replace function public.save_uis_spans(p_rows jsonb)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.my_hospital_id();
begin
  if v_hospital is null or public.admin_view_hospital_id() is not null then
    raise exception 'uis upload not allowed' using errcode = '42501';
  end if;
  perform public.uis_put_spans(v_hospital, p_rows);
end;
$$;
revoke all on function public.save_uis_spans(jsonb) from public, anon, authenticated;
grant execute on function public.save_uis_spans(jsonb) to authenticated;

-- ⑥ 합계 엑셀 바구니: 공개 아님, 한 파일 5MiB, xlsx만. 파일 길은 '{병원 번호}/YYYY-MM.xlsx' 하나뿐이고 같은 달은 덮어쓴다
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('uis-books', 'uis-books', false, 5242880, array['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
  on conflict (id) do update set public = false, file_size_limit = 5242880,
    allowed_mime_types = array['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'];

-- 넣고 덮어쓸 수 있는 병원: 내 병원이 의사랑이고 다른 의원을 보는 중이 아닐 때만(save_uis_spans와 같은 규칙). 아니면 null이라 어느 폴더도 아니다.
-- 보는 중은 요청 머리로 안다(admin_view.sql). 파일 요청에 그 머리가 안 실려도 보는 중인 브라우저는 쓰기를 스스로 거르고, 넣을 수 있는 폴더는 늘 내 병원 하나다.
-- 정책이 부르는 사람 권한으로 돌아 authenticated에 실행을 준다(답은 내 병원 번호뿐)
create or replace function public.uis_book_hospital()
returns uuid language sql stable security definer set search_path = ''
as $$
  select h.id from public.hospitals h
   where h.id = public.my_hospital_id() and public.uis_clinic(h.id) and public.admin_view_hospital_id() is null
$$;
revoke all on function public.uis_book_hospital() from public, anon, authenticated;
grant execute on function public.uis_book_hospital() to authenticated;

drop policy if exists "내 병원 의사랑 합계 엑셀 읽기" on storage.objects;
create policy "내 병원 의사랑 합계 엑셀 읽기" on storage.objects for select to authenticated
  using (bucket_id = 'uis-books' and (storage.foldername(name))[1] = (select public.my_hospital_id())::text
         and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9]{4}-(0[1-9]|1[0-2])[.]xlsx$');
drop policy if exists "내 병원 의사랑 합계 엑셀 넣기" on storage.objects;
create policy "내 병원 의사랑 합계 엑셀 넣기" on storage.objects for insert to authenticated
  with check (bucket_id = 'uis-books' and (storage.foldername(name))[1] = (select public.uis_book_hospital())::text
              and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9]{4}-(0[1-9]|1[0-2])[.]xlsx$');
drop policy if exists "내 병원 의사랑 합계 엑셀 덮어쓰기" on storage.objects;
create policy "내 병원 의사랑 합계 엑셀 덮어쓰기" on storage.objects for update to authenticated
  using (bucket_id = 'uis-books' and (storage.foldername(name))[1] = (select public.uis_book_hospital())::text
         and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9]{4}-(0[1-9]|1[0-2])[.]xlsx$')
  with check (bucket_id = 'uis-books' and (storage.foldername(name))[1] = (select public.uis_book_hospital())::text
              and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9]{4}-(0[1-9]|1[0-2])[.]xlsx$');
-- 그 의원을 열어 둔 관리자는 읽기만
drop policy if exists "관리자 보는 의원 의사랑 합계 엑셀 읽기" on storage.objects;
create policy "관리자 보는 의원 의사랑 합계 엑셀 읽기" on storage.objects for select to authenticated
  using (bucket_id = 'uis-books' and public.admin_view_open((storage.foldername(name))[1])
         and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9]{4}-(0[1-9]|1[0-2])[.]xlsx$');

-- ⑦ 삭제한 의원의 남은 파일(ADR-085): 바구니 하나 더. 나머지 글은 clinic_remove.sql 그대로
drop policy if exists "삭제한 의원 파일 읽기(주 관리자)" on storage.objects;
create policy "삭제한 의원 파일 읽기(주 관리자)" on storage.objects for select to authenticated
  using (
    bucket_id in ('form-backgrounds', 'clinic-logos', 'staff-files', 'inventory-photos', 'location-photos', 'uis-books')
    and public.deleted_hospital_file(name)
  );
drop policy if exists "삭제한 의원 파일 지우기(주 관리자)" on storage.objects;
create policy "삭제한 의원 파일 지우기(주 관리자)" on storage.objects for delete to authenticated
  using (
    bucket_id in ('form-backgrounds', 'clinic-logos', 'staff-files', 'inventory-photos', 'location-photos', 'uis-books')
    and public.deleted_hospital_file(name)
  );
