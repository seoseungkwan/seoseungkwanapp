-- 가입 승인 목록: 의원 숨기기 · 삭제(강제 탈퇴) (spec clinic-remove REQ-13601~13603, ADR-085)
-- 두 번 실행해도 된다. 이 파일은 의원을 지우지 않는다. 지우는 것은 주 관리자가 화면에서 이름을 적고 누를 때 함수가 한다.

-- ── ① 표 둘 ────────────────────────────────────────────────────────────────
-- 숨긴 의원: 가입 승인 목록에서만 안 보인다. hospitals에 칸을 더하면 그 의원 원장에게 보여 따로 둔다
create table if not exists public.hidden_hospitals (
  hospital_id uuid primary key references public.hospitals (id) on delete cascade,
  hidden_at timestamptz not null default now()
);
-- 삭제한 의원: 번호 · 지운 사람 · 때만. 이름 · 메일 · 연락처는 남기지 않는다. 남은 파일을 지울 때 '지운 의원 폴더'인지 본다
create table if not exists public.deleted_hospitals (
  hospital_id uuid primary key,
  deleted_by uuid references auth.users (id) on delete set null,
  deleted_at timestamptz not null default now()
);
alter table public.hidden_hospitals enable row level security;
alter table public.deleted_hospitals enable row level security;
-- 아무도 바로 읽고 쓰지 못한다(아래 함수로만)
revoke all on table public.hidden_hospitals from public, anon, authenticated;
revoke all on table public.deleted_hospitals from public, anon, authenticated;

-- ── ② 숨긴 목록 읽기 · 숨기기(관리자) ────────────────────────────────────────
create or replace function public.admin_hidden_hospitals()
returns table (hospital_id uuid)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.admins a where a.user_id = (select auth.uid())) then
    raise exception 'not an admin' using errcode = '42501';
  end if;
  return query select x.hospital_id from public.hidden_hospitals x;
end;
$$;

create or replace function public.set_hospital_hidden(p_hospital_id uuid, p_hidden boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid;
begin
  if not exists (select 1 from public.admins a where a.user_id = (select auth.uid())) then
    raise exception 'not an admin' using errcode = '42501';
  end if;
  select h.owner_id into v_owner from public.hospitals h where h.id = p_hospital_id;
  if v_owner is null or p_hidden is null or v_owner = (select auth.uid())
     or exists (select 1 from public.admins o where o.user_id = v_owner and o.is_owner) then
    raise exception 'hide not allowed' using errcode = '22023';
  end if;
  if p_hidden then
    insert into public.hidden_hospitals (hospital_id) values (p_hospital_id) on conflict (hospital_id) do nothing;
  else
    delete from public.hidden_hospitals x where x.hospital_id = p_hospital_id;
  end if;
end;
$$;

-- ── ③ 삭제(주 관리자) ───────────────────────────────────────────────────────
-- 원장의 로그인 계정을 지우면 의원 줄과 그 의원 번호가 든 모든 줄이 외래 키(on delete cascade)로 함께 지워진다.
-- 자료가 많은 의원도 지우게 이 함수만 문장 시간 제한을 60초로 둔다(로그인 사용자 기본 8초)
create or replace function public.admin_delete_hospital(p_hospital_id uuid, p_name text)
returns void
language plpgsql security definer set search_path = '' set statement_timeout = '60s'
as $$
declare
  v_owner uuid;
  v_name text;
begin
  perform 1 from public.admins a where a.user_id = (select auth.uid()) and a.is_owner for update;
  if not found then
    raise exception 'not the owner' using errcode = '42501';
  end if;

  select h.owner_id, h.name into v_owner, v_name from public.hospitals h where h.id = p_hospital_id for update;
  -- 이미 지운 의원: 지워졌는데 답만 못 받아 다시 누른 때 → 오류 없이 끝내 화면이 남은 파일 지우기로 이어지게
  if v_owner is null and exists (select 1 from public.deleted_hospitals d where d.hospital_id = p_hospital_id) then
    return;
  end if;
  if v_owner is null or v_owner = (select auth.uid())
     or exists (select 1 from public.admins o where o.user_id = v_owner and o.is_owner)
     or coalesce(btrim(p_name), '') = '' or btrim(p_name) <> btrim(v_name) then
    raise exception 'delete not allowed' using errcode = '22023';
  end if;

  insert into public.deleted_hospitals (hospital_id, deleted_by) values (p_hospital_id, (select auth.uid()))
    on conflict (hospital_id) do nothing;
  delete from auth.users u where u.id = v_owner;
  if exists (select 1 from public.hospitals h where h.id = p_hospital_id) then
    raise exception 'delete failed' using errcode = 'P0001';
  end if;
end;
$$;

-- ── ④ 삭제한 의원의 남은 파일(주 관리자) ──────────────────────────────────────
-- DB에서는 파일을 못 지워 화면이 Storage로 지운다. 위 함수로 지운 의원의 폴더만 열린다(살아 있는 의원 폴더는 안 열림)
create or replace function public.deleted_hospital_file(p_name text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.admins a where a.user_id = (select auth.uid()) and a.is_owner)
     and exists (select 1 from public.deleted_hospitals d where d.hospital_id::text = split_part(p_name, '/', 1))
     and not exists (select 1 from public.hospitals h where h.id::text = split_part(p_name, '/', 1));
$$;

drop policy if exists "삭제한 의원 파일 읽기(주 관리자)" on storage.objects;
create policy "삭제한 의원 파일 읽기(주 관리자)" on storage.objects for select to authenticated
  using (
    bucket_id in ('form-backgrounds', 'clinic-logos', 'staff-files', 'inventory-photos', 'location-photos')
    and public.deleted_hospital_file(name)
  );
drop policy if exists "삭제한 의원 파일 지우기(주 관리자)" on storage.objects;
create policy "삭제한 의원 파일 지우기(주 관리자)" on storage.objects for delete to authenticated
  using (
    bucket_id in ('form-backgrounds', 'clinic-logos', 'staff-files', 'inventory-photos', 'location-photos')
    and public.deleted_hospital_file(name)
  );

-- ── ⑤ 함수 실행 권한 ────────────────────────────────────────────────────────
revoke all on function public.admin_hidden_hospitals() from public, anon, authenticated;
revoke all on function public.set_hospital_hidden(uuid, boolean) from public, anon, authenticated;
revoke all on function public.admin_delete_hospital(uuid, text) from public, anon, authenticated;
revoke all on function public.deleted_hospital_file(text) from public, anon, authenticated;
grant execute on function public.admin_hidden_hospitals() to authenticated;
grant execute on function public.set_hospital_hidden(uuid, boolean) to authenticated;
grant execute on function public.admin_delete_hospital(uuid, text) to authenticated;
grant execute on function public.deleted_hospital_file(text) to authenticated;
