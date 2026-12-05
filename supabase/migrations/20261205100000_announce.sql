-- 공지사항: 관리자가 쓰는 공지 글 표 announcements · 붙은 파일 표 announcement_files · 계정마다 읽음 표 announcement_reads,
-- 비공개 바구니 announce와 그 읽기·넣기·지우기 규칙, 정의자 함수 여섯(announce_list·announce_unread·announce_mark_read·
-- announce_save·announce_delete·announce_read_clinics) (spec announce REQ-2751, design.md 2절, ADR-065·066)
--
-- 실행: 운영자가 Supabase 관리 화면 → SQL Editor에 이 파일 전체를 붙여 한 번 실행한다(앱·CLI는 실행하지 않는다).
-- 먼저 지금 모든 migration이 들어가 있어야 한다 — 특히 20261028000000_auth.sql(병원·관리자 표),
-- 20261030000000_precheck_settings.sql(my_hospital_id()), 20261119000000_clinic_profile.sql(병원 정보 이름 display_name),
-- 20261124000000_admin_view.sql(admin_view_hospital_id() — 다른 의원 보는 중).
-- 두 번 붙여 넣어도 그대로다(표·색인은 없을 때만 만들고, 함수는 바꿔 쓰고, 권한은 거두고 다시 주고, 규칙(정책)은 지우고 다시 만들고,
-- 바구니 설정은 이 파일 값으로 되돌린다. 이미 올린 글·파일·읽음 줄은 그대로).
-- 관문: 이 파일을 먼저 붙여 넣고 그다음 사이트에 올린다(없으면 공지사항 탭은 읽기 실패 카드이고, 탭 숫자·뜨는 창은 조용히 없다).
-- 이 파일만 먼저 붙인 동안에도 옛 사이트는 그대로 돈다(옛 사이트는 새 표·함수를 읽지 않는다).
-- 실행 뒤 Storage 화면에 announce 바구니가 보이고 'Private'(공개 아님)인지 본다.
--
-- 무엇을 왜(ADR-065): 관리자가 글(과 파일)을 올리면 모든 의원의 원장이 같은 목록 하나를 읽고, 안 읽은 공지는 화면에 창으로 뜬다.
-- 공지는 병원마다 따로가 아니라 모든 의원이 같은 한 벌이라 hospital_id가 없다(ADR-037·042·051 같은 공용 표 예외).
-- 세 표는 표 권한·정책이 없고 정의자 함수로만 읽고 쓴다(hospital_members·admin_views와 같은 모양).
-- 읽음은 계정마다 한 줄(처음 읽은 때). 가입 때 = 그 원장의 승인된 병원 줄 coalesce(reviewed_at, created_at)이고,
-- 그보다 앞에 올린 글과 자기가 쓴 글은 읽은 글로 본다(줄을 넣지 않고 판정만). 읽은 의원 분모는 글을 올린 때 가입 승인돼 있던 의원이다.
-- 켜 둔 동안 확인은 화면이 60초마다 announce_unread()를 묻는다(ADR-066, Realtime 안 씀 — 이 파일은 발행 설정을 건드리지 않는다).
-- 파일은 바구니 announce에 uuid 이름(폴더 없음)으로 두고, 원래 파일 이름·크기는 announcement_files 한 줄에 둔다.
-- 어떤 형식이든 한 파일 50MB(52,428,800바이트)까지, 한 글에 5개까지(announce_save가 센다).
-- 데스크는 공지를 보지 않는다(함수는 빈 답, 바구니 읽기 없음). 환자 자료는 들어가지 않는다(관리자가 쓴 글·파일만).
-- 기존 함수(my_hospital_id()·admin_view_hospital_id() 등)·표·정책·권한은 만들거나 고치지 않는다.
-- storage.objects 표 자체(RLS·권한)는 Supabase가 이미 갖춘 것이라 건드리지 않고 규칙(정책)만 더한다.
--
-- 권한: 함수 여섯은 로그인한 사용자(authenticated)만 실행하고 PUBLIC·anon은 못 한다.
-- 목록·안 읽음(announce_list·announce_unread)은 승인된 원장·관리자(아니면 빈 답), 읽음 표시(announce_mark_read)는 승인된 원장만,
-- 쓰기·지우기(announce_save·announce_delete)는 관리자만, 읽은 의원(announce_read_clinics)은 관리자만(아니면 42501).
-- 다른 의원을 보는 중(요청 머리 x-ssk-view, ADR-046)에는 읽음 표시·쓰기·지우기가 42501이다(목록·안 읽음은 관리자 자기 것).
-- 바구니 announce: 읽기(받기 서명·지우기)는 승인된 원장·관리자, 넣기는 관리자가 uuid 모양 이름으로만, 지우기는 관리자만, 고치기 규칙 없음.
-- 보는 중 바구니 쓰기는 Storage가 요청 머리를 못 보므로 브라우저 거르기와 단추 숨김이 막는다(자료실과 같음)

-- (1) 글 한 줄. 모든 의원이 같은 한 벌(hospital_id 없음)
create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 80 and title = btrim(title)),
  body text not null check (char_length(body) between 1 and 5000 and body ~ '[^[:space:]]'),
  pinned boolean not null default false,
  -- 글쓴 관리자. 계정이 지워지면 비운다(글은 남는다)
  author_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  -- 고친 때(고친 적 없으면 비움)
  edited_at timestamptz
);

-- (2) 붙은 파일 한 줄. 글을 지우면 함께 지워진다
create table if not exists public.announcement_files (
  id uuid primary key default gen_random_uuid(),
  announcement_id uuid not null references public.announcements (id) on delete cascade,
  -- 올릴 때의 파일 이름(받을 때 저장 이름)
  name text not null check (char_length(name) between 1 and 255),
  -- 바구니 안 이름: 소문자 uuid 하나(폴더 없음)
  path text not null unique check (path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  size bigint not null check (size between 0 and 52428800),
  created_at timestamptz not null default now()
);
create index if not exists announcement_files_announcement on public.announcement_files (announcement_id);

-- (3) 계정마다 읽음 한 줄(처음 읽은 때). 글이나 계정을 지우면 함께 지워진다
create table if not exists public.announcement_reads (
  announcement_id uuid not null references public.announcements (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (announcement_id, user_id)
);

-- 세 표 모두 RLS를 켜고, Supabase가 새 표에 주는 기본 권한을 모두 거둔다. 정책·표 권한은 두지 않는다(정의자 함수로만)
alter table public.announcements enable row level security;
alter table public.announcement_files enable row level security;
alter table public.announcement_reads enable row level security;
revoke all on table public.announcements from public, anon, authenticated;
revoke all on table public.announcement_files from public, anon, authenticated;
revoke all on table public.announcement_reads from public, anon, authenticated;

-- (4) 목록: 승인된 원장·관리자에게 모든 글(고정 먼저·새 글부터, 500개까지) 또는 p_ids의 글만. 아니면 빈 답.
-- unread = 승인된 원장이고 · 올린 때 ≥ 가입 때이고 · 글쓴이가 아니고 · 내 읽음 줄이 없음
create or replace function public.announce_list(p_ids uuid[] default null)
returns table (id uuid, title text, body text, pinned boolean, created_at timestamptz, edited_at timestamptz, files jsonb, unread boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with who as (
    select (select auth.uid()) as uid,
           exists (select 1 from public.admins a where a.user_id = (select auth.uid())) as is_admin
  ), me as (
    select h.id as hospital_id, coalesce(h.reviewed_at, h.created_at) as joined_at
      from public.hospitals h
     where h.id = public.my_hospital_id()
  )
  select n.id, n.title, n.body, n.pinned, n.created_at, n.edited_at,
         coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'path', f.path, 'size', f.size)
                                    order by f.created_at, f.name, f.id)
                     from public.announcement_files f
                    where f.announcement_id = n.id), '[]'::jsonb),
         (me.hospital_id is not null
          and n.created_at >= me.joined_at
          and n.author_id is distinct from who.uid
          and not exists (select 1 from public.announcement_reads r where r.announcement_id = n.id and r.user_id = who.uid))
    from public.announcements n
   cross join who
    left join me on true
   where (me.hospital_id is not null or who.is_admin)
     and (p_ids is null or n.id = any (p_ids))
   order by n.pinned desc, n.created_at desc, n.id
   limit case when p_ids is null then 500 end
$$;

-- (5) 안 읽은 글 id(60초마다 불리니 글 내용은 주지 않는다). 승인된 원장이 아니면 빈 배열
create or replace function public.announce_unread()
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(n.id order by n.created_at, n.id), '{}'::uuid[])
    from public.announcements n
    join public.hospitals h on h.id = public.my_hospital_id()
   where n.created_at >= coalesce(h.reviewed_at, h.created_at)
     and n.author_id is distinct from (select auth.uid())
     and not exists (select 1 from public.announcement_reads r where r.announcement_id = n.id and r.user_id = (select auth.uid()))
$$;

-- (6) 읽음 표시: 승인된 원장만, 다른 의원 보는 중이면 막는다. 이미 있으면 처음 읽은 때 그대로, 없는 글은 아무 일 없음
create or replace function public.announce_mark_read(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.my_hospital_id() is null or public.admin_view_hospital_id() is not null then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  insert into public.announcement_reads (announcement_id, user_id)
    select n.id, (select auth.uid()) from public.announcements n where n.id = p_id
    on conflict (announcement_id, user_id) do nothing;
end;
$$;

-- (7) 새 글·고치기(관리자만, 보는 중 막음). p_id null = 새 글(글쓴이 = 부른 사람), 아니면 제목·내용·고정·고친 때만 바꾼다
-- (올린 때·글쓴이·읽음 줄 그대로, 없는 글 22023). p_drop(그 글의 파일 id)을 지우고 p_add([{path, name, size}])를 넣은 뒤
-- 그 글 파일이 5개를 넘으면 23514 — 한 문장 안이라 모두 되돌려진다. 표 제약 위반도 그대로 거절. 글 id를 돌려준다
create or replace function public.announce_save(p_id uuid, p_title text, p_body text, p_pinned boolean, p_add jsonb, p_drop uuid[])
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not exists (select 1 from public.admins a where a.user_id = (select auth.uid()))
     or public.admin_view_hospital_id() is not null then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_id is null then
    insert into public.announcements (title, body, pinned, author_id)
      values (p_title, p_body, p_pinned, (select auth.uid()))
      returning announcements.id into v_id;
  else
    update public.announcements n
       set title = p_title, body = p_body, pinned = p_pinned, edited_at = now()
     where n.id = p_id
     returning n.id into v_id;
    if v_id is null then
      raise exception 'no such announcement' using errcode = '22023';
    end if;
    delete from public.announcement_files f
     where f.announcement_id = v_id
       and f.id = any (coalesce(p_drop, '{}'::uuid[]));
  end if;
  insert into public.announcement_files (announcement_id, name, path, size)
    select v_id, x.name, x.path, x.size
      from jsonb_to_recordset(coalesce(p_add, '[]'::jsonb)) as x (path text, name text, size bigint);
  if (select count(*) from public.announcement_files f where f.announcement_id = v_id) > 5 then
    raise exception 'too many files' using errcode = '23514';
  end if;
  return v_id;
end;
$$;

-- (8) 지우기(관리자만, 보는 중 막음). 파일·읽음 줄은 함께 지워진다(cascade), 없는 글은 아무 일 없음
create or replace function public.announce_delete(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.admins a where a.user_id = (select auth.uid()))
     or public.admin_view_hospital_id() is not null then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  delete from public.announcements n where n.id = p_id;
end;
$$;

-- (9) 읽은 의원(관리자만): announce_list와 같은 500개 글마다 한 줄. 의원 = 글을 올린 때 가입 승인돼 있던 병원.
-- clinics = [{hospitalId, name, readAt, author}] — name은 병원 정보 이름(비었으면 가입 이름), author = 글쓴이의 병원(readAt = 올린 때),
-- 아니면 readAt = 그 병원 원장 계정의 처음 읽은 때(없으면 null). total = 의원 수
create or replace function public.announce_read_clinics()
returns table (announcement_id uuid, total integer, clinics jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.admins a where a.user_id = (select auth.uid())) then
    raise exception 'not an admin' using errcode = '42501';
  end if;
  return query
    with posts as (
      select n.id as post_id, n.author_id, n.created_at as posted_at, n.pinned as is_pinned
        from public.announcements n
       order by n.pinned desc, n.created_at desc, n.id
       limit 500
    ), clinic as (
      select p.post_id,
             h.id as hospital_id,
             coalesce(nullif(btrim(cp.display_name), ''), h.name) as clinic_name,
             coalesce(h.owner_id = p.author_id, false) as is_author,
             case when coalesce(h.owner_id = p.author_id, false) then p.posted_at
                  else (select min(r.read_at) from public.announcement_reads r
                         where r.announcement_id = p.post_id and r.user_id = h.owner_id)
             end as first_read
        from posts p
        join public.hospitals h on h.status = 'approved' and coalesce(h.reviewed_at, h.created_at) <= p.posted_at
        left join public.clinic_profiles cp on cp.hospital_id = h.id
    )
    select p.post_id,
           (select count(*)::integer from clinic c where c.post_id = p.post_id),
           coalesce((select jsonb_agg(jsonb_build_object('hospitalId', c.hospital_id, 'name', c.clinic_name,
                                                         'readAt', c.first_read, 'author', c.is_author)
                                      order by c.clinic_name, c.hospital_id)
                       from clinic c
                      where c.post_id = p.post_id), '[]'::jsonb)
      from posts p
     order by p.is_pinned desc, p.posted_at desc, p.post_id;
end;
$$;

-- 함수는 기본으로 PUBLIC이 부를 수 있고, Supabase는 anon에도 준다. 다 거두고 authenticated에만 준다
revoke all on function public.announce_list(uuid[]) from public, anon, authenticated;
revoke all on function public.announce_unread() from public, anon, authenticated;
revoke all on function public.announce_mark_read(uuid) from public, anon, authenticated;
revoke all on function public.announce_save(uuid, text, text, boolean, jsonb, uuid[]) from public, anon, authenticated;
revoke all on function public.announce_delete(uuid) from public, anon, authenticated;
revoke all on function public.announce_read_clinics() from public, anon, authenticated;
grant execute on function public.announce_list(uuid[]) to authenticated;
grant execute on function public.announce_unread() to authenticated;
grant execute on function public.announce_mark_read(uuid) to authenticated;
grant execute on function public.announce_save(uuid, text, text, boolean, jsonb, uuid[]) to authenticated;
grant execute on function public.announce_delete(uuid) to authenticated;
grant execute on function public.announce_read_clinics() to authenticated;

-- (10) 바구니: 공개 아님, 한 파일 52,428,800바이트(50MB), 파일 형식 제한 없음. 이미 있으면 설정을 이 값으로 되돌린다
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('announce', 'announce', false, 52428800, null)
  on conflict (id) do update set public = false, file_size_limit = 52428800, allowed_mime_types = null;

-- 파일 읽기: 승인된 원장(my_hospital_id()가 null이 아님)이나 관리자. 받기 서명과 지우기(Storage의 remove는 읽기도 필요)에 쓰인다.
-- 데스크는 승인된 원장이 아니라 못 읽는다. (select …)는 줄마다가 아니라 문장마다 한 번 계산한다
drop policy if exists "공지 파일 읽기(승인된 원장·관리자)" on storage.objects;
create policy "공지 파일 읽기(승인된 원장·관리자)" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'announce'
    and (
      (select public.my_hospital_id()) is not null
      or exists (select 1 from public.admins a where a.user_id = (select auth.uid()))
    )
  );

-- 파일 올리기: 관리자만, 이름은 소문자 uuid 하나(폴더 없음). 고치기 규칙은 두지 않는다(덮어쓰기 없음)
drop policy if exists "공지 파일 올리기(관리자)" on storage.objects;
create policy "공지 파일 올리기(관리자)" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'announce'
    and exists (select 1 from public.admins a where a.user_id = (select auth.uid()))
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  );

-- 파일 지우기: 관리자만
drop policy if exists "공지 파일 지우기(관리자)" on storage.objects;
create policy "공지 파일 지우기(관리자)" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'announce'
    and exists (select 1 from public.admins a where a.user_id = (select auth.uid()))
  );
