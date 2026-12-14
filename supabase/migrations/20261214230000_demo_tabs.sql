-- 체험판에 보이는 탭: 공용 표 demo_tabs와 고치는 함수 set_demo_tabs (spec demo REQ-14009, design.md 10절, ADR-086)
--
-- 먼저 20261122000000_multi_admin.sql(admins.is_owner)이 들어가 있어야 한다.
-- 두 번 실행해도 그대로다(표는 없을 때만 만들고, 정책 · 권한은 지우고 다시 주고, 이미 있는 줄은 그대로 둔다).
-- 관문: 이 파일을 먼저 넣고 그다음 사이트에 올린다(없으면 체험판이 오류 화면이다). 옛 사이트는 이 표를 쓰지 않는다.
--
-- 무엇을 왜: 로그인 없이 써 보는 체험판에 어느 탭을 보일지 주 관리자가 설정에서 고른다. 로그인한 사람의 탭(tab_access)과는 따로다.
--   path = 탭 주소(대시보드는 늘 보여 없다), shown = 체험판에 보임. 줄이 없는 탭은 안 보인다(새로 생긴 탭은 처음에 꺼짐).
-- 권한: 병원과 상관없는 공용 표라 hospital_id가 없다. 체험판은 로그인 안 한 사람이 쓰므로 읽기를 anon에도 연다 —
--   탭 주소와 참거짓뿐이고 체험판을 열면 누구나 보는 것과 같은 내용이다. 쓰기는 정의자 함수 set_demo_tabs(주 관리자만)로만 한다

create table if not exists public.demo_tabs (
  path text primary key
    check (path ~ '^/[a-z][a-z0-9-]*$' and path not in ('/dashboard', '/admin')),
  shown boolean not null
);
alter table public.demo_tabs enable row level security;
revoke all on table public.demo_tabs from public, anon, authenticated;
grant select on table public.demo_tabs to anon, authenticated;
drop policy if exists "누구나 체험판 탭 목록 읽기" on public.demo_tabs;
create policy "누구나 체험판 탭 목록 읽기" on public.demo_tabs
  for select to anon, authenticated
  using (true);

-- 지금 탭 열아홉은 모두 보임(지금 체험판 그대로). 이미 있는 줄(주 관리자가 바꾼 값)은 그대로
insert into public.demo_tabs (path, shown) values
  ('/stats', true), ('/claim', true), ('/notices', true), ('/patients', true), ('/worklog', true),
  ('/sunap', true), ('/calendar', true), ('/schedule', true), ('/mediai', true), ('/erp', true),
  ('/cashbook', true), ('/announce', true), ('/ai-report', true), ('/forms', true), ('/staff', true),
  ('/inventory', true), ('/contacts', true), ('/library', true), ('/settings', true)
on conflict (path) do nothing;

-- 저장(주 관리자만). 보낸 탭만 넣거나 고친다(p_shown 참, p_hidden 거짓). 지우지 않는다
create or replace function public.set_demo_tabs(p_shown text[], p_hidden text[])
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_all text[];
begin
  if not exists (select 1 from public.admins a where a.user_id = (select auth.uid()) and a.is_owner) then
    raise exception 'not the owner' using errcode = '42501';
  end if;
  if p_shown is null or p_hidden is null then
    raise exception 'demo tabs not allowed' using errcode = '22023';
  end if;
  v_all := p_shown || p_hidden;
  if exists (select 1 from unnest(v_all) p
              where p is null or p !~ '^/[a-z][a-z0-9-]*$' or p in ('/dashboard', '/admin'))
     or (select count(*) from unnest(v_all)) <> (select count(distinct p) from unnest(v_all) p) then
    raise exception 'demo tabs not allowed' using errcode = '22023';
  end if;
  insert into public.demo_tabs (path, shown)
    select p, true from unnest(p_shown) p
    union all
    select p, false from unnest(p_hidden) p
  on conflict (path) do update set shown = excluded.shown;
end;
$$;

-- Postgres는 새 함수를 PUBLIC에, Supabase는 anon에도 연다. 거두고 authenticated에만 준다
revoke all on function public.set_demo_tabs(text[], text[]) from public, anon, authenticated;
grant execute on function public.set_demo_tabs(text[], text[]) to authenticated;
