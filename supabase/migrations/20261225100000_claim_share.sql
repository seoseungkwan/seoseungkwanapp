-- 컴퓨터끼리 고친 청구메모 · 완료 표시 맞추기: 병원 열쇠 자리 claim_share_heads · 잠긴 줄 claim_share_items · 함수 셋 (specs/claim-share REQ-20606, design.md 2 · 7절, ADR-111)
--
-- 먼저 20261028000000_auth.sql(hospitals) · 20261124010000_admin_sync.sql(auto_upload_status) · my_hospital_id()(마지막 정의 20261210100000_stats_stay_codes.sql) ·
-- 20261124000000_admin_view.sql(admin_view_hospital_id())이 들어가 있어야 한다. 그 함수들은 여기서 다시 만들지 않는다.
-- 두 번 실행해도 그대로다(표 · 색인은 없을 때만 만들고, 제약 · 정책은 지우고 다시 만들고, 함수 · 트리거는 바꿔 쓰고, 권한은 거두고 다시 준다. 이미 있던 줄은 그대로).
-- 관문: 이 파일을 먼저 넣고 그다음 사이트에 올린다. 표가 없으면 새 사이트는 맞추지 않고 지금처럼 그 PC 것만 쓴다. 옛 사이트는 이 표를 쓰지 않는다.
--
-- 무엇을 왜(사용자 2026-12-25 "청구메모입력해야될게 컴퓨터마다 다르게 보여" → 고친 메모까지 잠가서 나누기): 한 PC에서 고친 청구메모 · 완료 표시 ·
--   특정내역 · 고른 상병을 같은 병원의 다른 비트 PC도 보게 한다. 글은 그 PC 브라우저 Worker가 AES-GCM으로 잠가 보내고 서버는 풀지 못한다.
--   ① claim_share_heads: 병원마다 한 줄. 병원 열쇠의 번호(kid, 무작위 16바이트)와, 그 열쇠를 자리마다 잠근 것(wraps). 자리 열쇠는 비트의 지난 청구메모 줄로
--      PC가 저마다 만든다(그 줄은 서버에 없다). 열쇠 자체는 서버에 오지 않는다.
--   ② claim_share_items: 진료 하나에 한 줄. 내원번호를 병원 열쇠로 바꾼 번호(HMAC, hex 64자) · 진료일 · 잠긴 글뿐이다.
--      두 PC가 함께 고칠 때 한쪽 것이 말없이 사라지지 않게, 올리는 PC가 본 줄(prev = 그 줄의 iv)이 지금 줄일 때만 바꾼다. 아니면 그 줄만 그대로 두고(답에 없음) PC가 합쳐서 다시 올린다.
-- 개인정보: 환자 이름 · 차트번호 · 내원번호 · 메모 글 칸이 없고, DB가 번호 · base64 모양만 받는다. 서버가 아는 것은 진료일마다 몇 줄인지뿐이다(건수 표가 이미 아는 것).
-- 권한: 승인된 그 병원 원장만 자기 병원 줄을 읽고 넣고 고친다(지우기 없음). 데스크 · 승인 대기 · 거절 · 병원 없음은 my_hospital_id()가 null이라 0줄이고,
--   관리자가 다른 의원을 보는 중에는 읽기 · 쓰기가 모두 막힌다. 병원 번호 · 고친 때는 칸 권한이 없어 DB가 정한다. 열쇠 줄은 함수로만 만든다:
--   비트 표시(요양기관번호의 SHA-256)가 이 병원에 묶인 것(auto_upload_status.bit_mark)과 같은 PC만 시작한다. 다른 병원 비트의 PC가 이 병원 열쇠를 먼저 만들지 않게.
-- 같은 열쇠끼리만: 줄의 kid가 그 병원의 지금 열쇠여야 들어간다(외래 키). 열쇠를 바꾸면 옛 열쇠로 잠근 줄이 함께 지워진다.

create table if not exists public.claim_share_heads (
  hospital_id uuid not null default public.my_hospital_id() references public.hospitals (id) on delete cascade,
  kid text not null,
  wraps jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (hospital_id),
  unique (hospital_id, kid)
);
alter table public.claim_share_heads drop constraint if exists claim_share_heads_shape;
alter table public.claim_share_heads add constraint claim_share_heads_shape check (
  kid ~ '^[A-Za-z0-9+/]{22}==$' and jsonb_typeof(wraps) = 'object' and octet_length(wraps::text) <= 12000);

create table if not exists public.claim_share_items (
  hospital_id uuid not null default public.my_hospital_id() references public.hospitals (id) on delete cascade,
  kid text not null,
  item text not null,
  visit_date date not null,
  iv text not null,
  body text not null,
  prev text,
  updated_at timestamptz not null default now(),
  primary key (hospital_id, item),
  foreign key (hospital_id, kid) references public.claim_share_heads (hospital_id, kid) on delete cascade
);
-- 잠긴 글: IV 12바이트 · 글 뒤 도장 16바이트까지의 표준 base64
alter table public.claim_share_items drop constraint if exists claim_share_items_shape;
alter table public.claim_share_items add constraint claim_share_items_shape check (
  item ~ '^[0-9a-f]{64}$' and iv ~ '^[A-Za-z0-9+/]{16}$' and (prev is null or prev ~ '^[A-Za-z0-9+/]{16}$')
  and char_length(body) between 24 and 100000 and char_length(body) % 4 = 0 and body ~ '^[A-Za-z0-9+/]+={0,2}$');
create index if not exists claim_share_items_day on public.claim_share_items (hospital_id, visit_date);

-- 고친 때: 자리를 고칠 때마다 DB 지금 시각. 넣을 때는 기본값 now()
create or replace function public.claim_share_touch() returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end
$$;

-- 줄 바꾸기(upsert가 겹친 줄을 고칠 때): 올리는 PC가 본 줄이 지금 줄일 때만. 아니면 그 줄은 그대로 둔다. 비트에서 진료일이 바뀐 진료는 옛 날짜 줄을 보지 못하므로 새 날짜로 바꾼다
create or replace function public.claim_share_swap() returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if new.prev is distinct from old.iv and new.visit_date = old.visit_date then
    return null;
  end if;
  new.updated_at := clock_timestamp();
  return new;
end
$$;

-- 120일 지우기: sunap_share_prune과 같은 꼴. 사용자에게 지우기 권한이 없어 함수 주인 권한으로, 넣은 사람 병원의 지난 줄만 지운다. PC에는 그대로 남는다
create or replace function public.claim_share_prune() returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.my_hospital_id();
  v_cutoff date := ((now() at time zone 'Asia/Seoul')::date - 120);
begin
  if v_hospital is null then
    return null;
  end if;
  if exists (select 1 from public.claim_share_items i where i.hospital_id = v_hospital and i.visit_date < v_cutoff) then
    delete from public.claim_share_items i where i.hospital_id = v_hospital and i.visit_date < v_cutoff;
  end if;
  return null;
end
$$;

-- 맞추기 시작: 열쇠 줄이 없으면 만들고, 있으면 그대로 두고 지금 줄을 돌려준다(두 PC가 함께 시작해도 하나만 남는다).
-- 45일 넘게 고치지 않은 줄(아무 PC도 풀지 못한다: 비트를 새로 깔아 내원번호가 바뀐 때)은 지우고 새 열쇠로 바꾼다. 잠긴 줄은 외래 키로 함께 지워진다
create or replace function public.claim_share_start(p_kid text, p_wraps jsonb, p_bit_mark text)
returns table (kid text, wraps jsonb, updated_at timestamptz)
language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.my_hospital_id();
begin
  if v_hospital is null or public.admin_view_hospital_id() is not null then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not exists (select 1 from public.auto_upload_status s where s.hospital_id = v_hospital and s.bit_mark = p_bit_mark) then
    raise exception 'other bit' using errcode = '42501';
  end if;
  delete from public.claim_share_heads h where h.hospital_id = v_hospital and h.updated_at < now() - interval '45 days';
  insert into public.claim_share_heads (hospital_id, kid, wraps) values (v_hospital, p_kid, p_wraps) on conflict do nothing;
  return query select h.kid, h.wraps, h.updated_at from public.claim_share_heads h where h.hospital_id = v_hospital;
end
$$;

revoke all on function public.claim_share_touch() from public, anon, authenticated;
revoke all on function public.claim_share_swap() from public, anon, authenticated;
revoke all on function public.claim_share_prune() from public, anon, authenticated;
revoke all on function public.claim_share_start(text, jsonb, text) from public, anon, authenticated;
grant execute on function public.claim_share_start(text, jsonb, text) to authenticated;

create or replace trigger claim_share_heads_touch before update on public.claim_share_heads
  for each row execute function public.claim_share_touch();
create or replace trigger claim_share_items_swap before update on public.claim_share_items
  for each row execute function public.claim_share_swap();
create or replace trigger claim_share_items_prune after insert on public.claim_share_items
  for each statement execute function public.claim_share_prune();

alter table public.claim_share_heads enable row level security;
alter table public.claim_share_items enable row level security;

-- Supabase는 새 표에 anon · authenticated 모든 권한을 기본으로 준다. 먼저 다 거두고 필요한 것만 준다
revoke all on table public.claim_share_heads from public, anon, authenticated;
revoke all on table public.claim_share_items from public, anon, authenticated;
grant select on table public.claim_share_heads to authenticated;
grant update (wraps) on table public.claim_share_heads to authenticated;
grant select on table public.claim_share_items to authenticated;
grant insert (kid, item, visit_date, iv, body, prev), update (kid, item, visit_date, iv, body, prev) on table public.claim_share_items to authenticated;

-- (select …): 줄마다가 아니라 문장마다 한 번 계산한다. 승인 안 된 병원은 null이라 아무 줄과도 같지 않다
drop policy if exists "승인된 내 병원 줄만" on public.claim_share_heads;
create policy "승인된 내 병원 줄만" on public.claim_share_heads
  for all to authenticated
  using (hospital_id = (select public.my_hospital_id()))
  with check (hospital_id = (select public.my_hospital_id()));
drop policy if exists "승인된 내 병원 줄만" on public.claim_share_items;
create policy "승인된 내 병원 줄만" on public.claim_share_items
  for all to authenticated
  using (hospital_id = (select public.my_hospital_id()))
  with check (hospital_id = (select public.my_hospital_id()));

-- 관리자가 다른 의원을 보는 중에는 읽기 · 쓰기를 모두 막는다(보는 의원 읽기 정책은 더하지 않는다)
drop policy if exists "보는 중에는 막음" on public.claim_share_heads;
create policy "보는 중에는 막음" on public.claim_share_heads
  as restrictive for all to authenticated
  using ((select public.admin_view_hospital_id()) is null)
  with check ((select public.admin_view_hospital_id()) is null);
drop policy if exists "보는 중에는 막음" on public.claim_share_items;
create policy "보는 중에는 막음" on public.claim_share_items
  as restrictive for all to authenticated
  using ((select public.admin_view_hospital_id()) is null)
  with check ((select public.admin_view_hospital_id()) is null);
