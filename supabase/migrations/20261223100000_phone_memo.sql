-- 폰으로 청구메모 넣기: 짝 표 phone_links · 잠긴 글 표 phone_msgs · 함수 일곱 (specs/phone-memo REQ-19101, design.md 2-2 · 7절, ADR-104)
--
-- 먼저 20261028000000_auth.sql(hospitals) · my_hospital_id()(마지막 정의 20261210100000_stats_stay_codes.sql) ·
-- 20261124000000_admin_view.sql(admin_view_hospital_id())이 들어가 있어야 한다. 그 함수들은 여기서 다시 만들지 않는다.
-- 두 번 실행해도 그대로다(표 · 색인은 없을 때만 만들고, 제약 · 정책은 지우고 다시 만들고, 함수는 바꿔 쓰고, 권한은 거두고 다시 준다. 이미 있던 줄은 그대로).
-- 관문: 이 파일을 먼저 넣고 그다음 사이트에 올린다(없으면 폰 카드가 오류를 보인다). 옛 사이트는 이 표를 쓰지 않는다.
--
-- 무엇을 왜: 비트 PC에서 청구 탭이 열려 있으면 폰에서 그날 청구메모를 보고 고치고 [넣기]를 누르면 그 PC가 비트에 넣는다(2026-12-23 방식 '가').
--   폰과 PC는 이 두 표를 지나 잠긴 글(AES-GCM)만 주고받는다. 잠금 열쇠는 폰과 그 PC 브라우저가 ECDH로 각자 만들고, 서버 · 도우미는 못 만든다.
--   ① phone_links: 짝 하나에 한 줄. 상태 wait(PC가 열고 기다림) → meet(폰이 공개 열쇠를 넣음, 연 지 10분 안) → on(PC 도우미 창에서 사람이 [연결]) → off(끝).
--      두는 것은 공개 열쇠 셋(PC · 폰 · 폰 서명, P-256 raw 65바이트의 base64 88자)과 PC 잠금 값 · PC 한 번 값과 폰 이름(20자까지)과 때뿐이다. 한 병원에 on은 5개까지.
--      먼저 잠그기(design.md 2-2): PC는 열 때 잠금 값 pc_commit = base64(SHA-256(UTF-8("ssk-phone-commit/1\n" ‖ PC 열쇠 ‖ "\n" ‖ 한 번 값)))(44자)만 넣고,
--      폰이 열쇠를 넣은(meet) 뒤에야 PC 열쇠 pc_key · 한 번 값 pc_nonce(무작위 16바이트 base64 24자)를 드러낸다(phone_link_reveal, 잠금 값과 맞을 때만).
--      그래서 가운데 서버가 폰 열쇠를 본 뒤 PC 열쇠를 골라 두 화면의 짝 숫자를 맞출 수 없다. on은 PC 열쇠를 드러낸 짝만 된다.
--   ② phone_msgs: 잠긴 글 한 개에 한 줄. 보낸 쪽(pc · phone) · IV(12바이트 base64 16자) · 잠긴 글(base64, 2,000,000자까지)과 넣은 때뿐이다.
--      평문 칸이 없고, DB가 base64 모양만 받는다(글자 · JSON 평문은 들어오지 못한다).
-- 개인정보: 환자 이름 · 메모 · 차트번호 · 날짜 글자는 이 표에 오지 않는다(잠긴 글 안에만 있고 서버는 풀지 못한다).
-- 권한: 두 표 모두 바로 넣기 · 고치기 · 지우기가 없다. phone_links는 승인된 그 병원 원장만 자기 병원 줄을 읽고(관리자 보는 중에는 한 줄도 없음),
--   phone_msgs는 바로 읽지도 못한다. 모든 일은 정의자 함수 일곱으로만 하고, 함수는 승인된 원장이고 보는 중이 아닐 때만 된다(아니면 42501).
--   데스크 · 승인 대기 · 거절 · 병원 없음은 my_hospital_id()가 null이라 거절이다.
-- 지우기(ADR-062 '넣을 때 DB가 지운다'와 같은 꼴): phone_msg_send가 넣기 전에 그 짝의 1시간 지난 글을 지운다. 끈 짝의 글은 phone_link_off가 곧바로,
--   다른 길로 끝난 짝(on이 5개를 넘어 끈 것 등)의 글은 다음 phone_link_open이 지운다. 짝 줄(공개 열쇠 · 때)은 남는다. 병원을 지우면 모두 함께 지워진다.

-- ① 짝
create table if not exists public.phone_links (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null default public.my_hospital_id() references public.hospitals (id) on delete cascade,
  made_by uuid not null default auth.uid(),
  state text not null default 'wait',
  pc_commit text not null,
  pc_key text,
  pc_nonce text,
  phone_key text,
  sign_key text,
  phone_label text,
  created_at timestamptz not null default now(),
  met_at timestamptz,
  paired_at timestamptz,
  ended_at timestamptz,
  pc_seen timestamptz,
  phone_seen timestamptz
);
-- 먼저 잠그기 칸(design.md 2-2). 이 표를 앞 모양으로 만든 DB에서도 같은 모양이 되게 한다(운영에는 아직 없다)
alter table public.phone_links add column if not exists pc_commit text;
alter table public.phone_links add column if not exists pc_nonce text;
alter table public.phone_links alter column pc_key drop not null;
alter table public.phone_links alter column pc_commit set not null;
alter table public.phone_links drop constraint if exists phone_links_state;
alter table public.phone_links add constraint phone_links_state check (state in ('wait', 'meet', 'on', 'off'));
-- 공개 열쇠: raw 65바이트(04 ‖ X ‖ Y)의 표준 base64(패딩 있음) — 첫 글자는 늘 B. PC 열쇠는 드러내기 전까지 비어 있다
alter table public.phone_links drop constraint if exists phone_links_keys;
alter table public.phone_links add constraint phone_links_keys check (
  (pc_key is null or pc_key ~ '^B[A-Za-z0-9+/]{86}=$')
  and (phone_key is null or phone_key ~ '^B[A-Za-z0-9+/]{86}=$')
  and (sign_key is null or sign_key ~ '^B[A-Za-z0-9+/]{86}=$'));
-- 잠금 값: SHA-256 32바이트의 표준 base64(44자). 한 번 값: 16바이트의 표준 base64(24자). PC 열쇠와 한 번 값은 함께 비어 있거나 함께 있다
alter table public.phone_links drop constraint if exists phone_links_commit;
alter table public.phone_links add constraint phone_links_commit check (
  pc_commit ~ '^[A-Za-z0-9+/]{43}=$'
  and (pc_nonce is null or pc_nonce ~ '^[A-Za-z0-9+/]{22}==$')
  and ((pc_key is null) = (pc_nonce is null)));
alter table public.phone_links drop constraint if exists phone_links_label;
alter table public.phone_links add constraint phone_links_label check (
  phone_label is null or (char_length(phone_label) between 1 and 20 and phone_label !~ '[[:cntrl:]]'));
-- wait에는 PC 열쇠 · 한 번 값 · 폰 열쇠 · 이름이 없고, meet에는 폰 쪽 셋이 있고(PC 열쇠는 드러낸 뒤부터), on에는 모두 있다(off는 끝나기 전 모양 그대로)
alter table public.phone_links drop constraint if exists phone_links_stage;
alter table public.phone_links add constraint phone_links_stage check (
  case state
    when 'wait' then pc_key is null and pc_nonce is null and phone_key is null and sign_key is null and phone_label is null
    when 'meet' then phone_key is not null and sign_key is not null and phone_label is not null
    when 'on' then pc_key is not null and pc_nonce is not null and phone_key is not null and sign_key is not null and phone_label is not null
    else true
  end);
create index if not exists phone_links_hospital_state on public.phone_links (hospital_id, state);

-- ② 잠긴 글
create table if not exists public.phone_msgs (
  id bigint generated always as identity primary key,
  link_id uuid not null references public.phone_links (id) on delete cascade,
  hospital_id uuid not null references public.hospitals (id) on delete cascade,
  side text not null,
  iv text not null,
  body text not null,
  created_at timestamptz not null default now()
);
alter table public.phone_msgs drop constraint if exists phone_msgs_side;
alter table public.phone_msgs add constraint phone_msgs_side check (side in ('pc', 'phone'));
alter table public.phone_msgs drop constraint if exists phone_msgs_iv;
alter table public.phone_msgs add constraint phone_msgs_iv check (iv ~ '^[A-Za-z0-9+/]{16}$');
alter table public.phone_msgs drop constraint if exists phone_msgs_body;
alter table public.phone_msgs add constraint phone_msgs_body check (
  char_length(body) between 1 and 2000000 and char_length(body) % 4 = 0 and body ~ '^[A-Za-z0-9+/]+={0,2}$');
create index if not exists phone_msgs_link_id on public.phone_msgs (link_id, id);

-- ③ 권한: 바로 쓰기 없음, phone_links 읽기만
alter table public.phone_links enable row level security;
alter table public.phone_msgs enable row level security;
revoke all on table public.phone_links from public, anon, authenticated;
revoke all on table public.phone_msgs from public, anon, authenticated;
revoke all on sequence public.phone_msgs_id_seq from public, anon, authenticated;
grant select on table public.phone_links to authenticated;

drop policy if exists "내 병원 폰 짝 읽기" on public.phone_links;
create policy "내 병원 폰 짝 읽기" on public.phone_links for select to authenticated
  using (hospital_id = (select public.my_hospital_id()));
drop policy if exists "보는 중에는 폰 짝 없음" on public.phone_links;
create policy "보는 중에는 폰 짝 없음" on public.phone_links as restrictive for all to authenticated
  using ((select public.admin_view_hospital_id()) is null)
  with check ((select public.admin_view_hospital_id()) is null);

-- ④ 함수. 모두 승인된 원장 · 보는 중 아님일 때만(아니면 42501). 다른 병원 짝은 없는 짝과 같다

-- PC [폰 연결하기]: 그 병원의 wait · meet 짝을 끝내고, 끝난 짝의 글을 지우고, PC 잠금 값만 든 새 wait 짝의 id를 준다. on 짝은 그대로.
-- 잠금 값 모양이 틀리면 표 제약이 막는다(23514). 받는 칸 이름이 앞 판(p_pc_key)과 달라 함수를 지우고 다시 만든다(권한은 아래에서 다시 준다)
drop function if exists public.phone_link_open(text);
create or replace function public.phone_link_open(p_commit text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.my_hospital_id();
  v_id uuid;
begin
  if v_hospital is null or public.admin_view_hospital_id() is not null then
    raise exception 'phone link not allowed' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('phone_links ' || v_hospital::text, 0));
  update public.phone_links l set state = 'off', ended_at = now()
   where l.hospital_id = v_hospital and l.state in ('wait', 'meet');
  delete from public.phone_msgs m using public.phone_links l
   where m.link_id = l.id and l.hospital_id = v_hospital and l.state = 'off';
  insert into public.phone_links (hospital_id, made_by, pc_commit)
  values (v_hospital, (select auth.uid()), p_commit)
  returning id into v_id;
  return v_id;
end;
$$;

-- 폰 [이 폰 연결]: 연 지 10분 안의 wait 짝에만 폰 열쇠 · 서명 열쇠 · 이름을 넣고 meet로. 아니면 거짓이고 아무것도 바꾸지 않는다
create or replace function public.phone_link_join(p_id uuid, p_phone_key text, p_sign_key text, p_label text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.my_hospital_id();
begin
  if v_hospital is null or public.admin_view_hospital_id() is not null then
    raise exception 'phone link not allowed' using errcode = '42501';
  end if;
  update public.phone_links l
     set state = 'meet', phone_key = p_phone_key, sign_key = p_sign_key, phone_label = p_label, met_at = now()
   where l.id = p_id and l.hospital_id = v_hospital and l.state = 'wait' and l.created_at > now() - interval '10 minutes';
  return found;
end;
$$;

-- PC(폰이 열쇠를 넣은 뒤, 도우미 창을 띄우기 전): 그 병원 meet 짝이고 아직 드러내지 않았고, 받은 PC 열쇠 · 한 번 값의 잠금 값이
-- 연 때 넣은 pc_commit과 같을 때만 둘을 넣고 참. 아니면 거짓이고 아무것도 바꾸지 않는다. 열쇠 · 한 번 값 모양이 틀리면 표 제약이 막는다(23514)
create or replace function public.phone_link_reveal(p_id uuid, p_pc_key text, p_pc_nonce text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.my_hospital_id();
begin
  if v_hospital is null or public.admin_view_hospital_id() is not null then
    raise exception 'phone link not allowed' using errcode = '42501';
  end if;
  update public.phone_links l
     set pc_key = p_pc_key, pc_nonce = p_pc_nonce
   where l.id = p_id and l.hospital_id = v_hospital and l.state = 'meet'
     and l.pc_key is null and l.pc_nonce is null
     and l.pc_commit = pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
           'ssk-phone-commit/1' || E'\n' || p_pc_key || E'\n' || p_pc_nonce, 'UTF8')), 'base64');
  return found;
end;
$$;

-- PC(도우미 창 [연결] 뒤): PC 열쇠를 드러낸 meet 짝을 on으로. 그 병원 on이 5개를 넘으면 가장 오래 전에 짝지은 것부터 끈다(방금 켠 짝은 남긴다)
create or replace function public.phone_link_on(p_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.my_hospital_id();
begin
  if v_hospital is null or public.admin_view_hospital_id() is not null then
    raise exception 'phone link not allowed' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('phone_links ' || v_hospital::text, 0));
  update public.phone_links l set state = 'on', paired_at = now()
   where l.id = p_id and l.hospital_id = v_hospital and l.state = 'meet' and l.pc_key is not null;
  if not found then
    return false;
  end if;
  update public.phone_links l set state = 'off', ended_at = now()
   where l.id in (
     select o.id from public.phone_links o
      where o.hospital_id = v_hospital and o.state = 'on'
      order by (o.id = p_id) desc, o.paired_at desc nulls last, o.created_at desc
      offset 5);
  return true;
end;
$$;

-- 폰 · PC [연결 끊기] · 취소: 어느 상태든 off로 하고 끝난 때를 적고 그 짝의 글을 지운다. 이미 끝난 짝도 참(끝난 때는 그대로)
create or replace function public.phone_link_off(p_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.my_hospital_id();
  v_state text;
begin
  if v_hospital is null or public.admin_view_hospital_id() is not null then
    raise exception 'phone link not allowed' using errcode = '42501';
  end if;
  select l.state into v_state from public.phone_links l where l.id = p_id and l.hospital_id = v_hospital for update;
  if not found then
    return false;
  end if;
  if v_state <> 'off' then
    update public.phone_links l set state = 'off', ended_at = now() where l.id = p_id;
  end if;
  delete from public.phone_msgs m where m.link_id = p_id;
  return true;
end;
$$;

-- 잠긴 글 넣기: on 짝에만(아니면 42501). 넣기 전에 그 짝의 1시간 지난 글을 지우고, 1시간 안 글이 300개면 거절(54000).
-- 보낸 쪽 마지막 연락을 적는다. 쪽 · IV · 글 모양이 틀리면 표 제약이 막는다(23514)
create or replace function public.phone_msg_send(p_link uuid, p_side text, p_iv text, p_body text)
returns bigint language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.my_hospital_id();
  v_id bigint;
begin
  if v_hospital is null or public.admin_view_hospital_id() is not null then
    raise exception 'phone link not allowed' using errcode = '42501';
  end if;
  perform 1 from public.phone_links l where l.id = p_link and l.hospital_id = v_hospital and l.state = 'on' for update;
  if not found then
    raise exception 'phone link not on' using errcode = '42501';
  end if;
  delete from public.phone_msgs m where m.link_id = p_link and m.created_at < now() - interval '1 hour';
  if (select count(*) from public.phone_msgs m where m.link_id = p_link) >= 300 then
    raise exception 'too many phone messages' using errcode = '54000';
  end if;
  insert into public.phone_msgs (link_id, hospital_id, side, iv, body)
  values (p_link, v_hospital, p_side, p_iv, p_body)
  returning id into v_id;
  update public.phone_links l
     set pc_seen = case when p_side = 'pc' then now() else l.pc_seen end,
         phone_seen = case when p_side = 'phone' then now() else l.phone_seen end
   where l.id = p_link;
  return v_id;
end;
$$;

-- 묻기: {state, other_seen, msgs: [{id, iv, body}]}. on이면 내 쪽 마지막 연락을 적고, 상대가 넣은 p_after 뒤 글(1시간 안)을 차례대로 50개까지.
-- on이 아니면 상태와 빈 목록만(연락 때도 적지 않고 주지 않는다). 쪽이 pc · phone이 아니면 22023
create or replace function public.phone_poll(p_link uuid, p_side text, p_after bigint)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.my_hospital_id();
  v_link public.phone_links;
  v_msgs jsonb;
begin
  if v_hospital is null or public.admin_view_hospital_id() is not null then
    raise exception 'phone link not allowed' using errcode = '42501';
  end if;
  -- 짝 줄을 잠근 채 상태를 본다: 같은 때 phone_link_off가 끝내도 끝난 짝의 글을 주지 않는다(phone_link_off · phone_msg_send도 같은 줄을 for update로 잠근다)
  select * into v_link from public.phone_links l where l.id = p_link and l.hospital_id = v_hospital for update;
  if not found then
    raise exception 'phone link not allowed' using errcode = '42501';
  end if;
  if p_side is null or p_side not in ('pc', 'phone') then
    raise exception 'bad phone side' using errcode = '22023';
  end if;
  if v_link.state <> 'on' then
    return jsonb_build_object('state', v_link.state, 'other_seen', null, 'msgs', '[]'::jsonb);
  end if;
  update public.phone_links l
     set pc_seen = case when p_side = 'pc' then now() else l.pc_seen end,
         phone_seen = case when p_side = 'phone' then now() else l.phone_seen end
   where l.id = p_link and l.state = 'on'
  returning * into v_link;
  if not found then
    return jsonb_build_object('state', 'off', 'other_seen', null, 'msgs', '[]'::jsonb);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'iv', m.iv, 'body', m.body) order by m.id), '[]'::jsonb) into v_msgs
    from (select g.id, g.iv, g.body from public.phone_msgs g
           where g.link_id = p_link and g.side <> p_side and g.id > coalesce(p_after, 0)
             and g.created_at >= now() - interval '1 hour'
           order by g.id
           limit 50) m;
  return jsonb_build_object(
    'state', v_link.state,
    'other_seen', case when p_side = 'pc' then v_link.phone_seen else v_link.pc_seen end,
    'msgs', v_msgs);
end;
$$;

revoke all on function public.phone_link_open(text) from public, anon, authenticated;
revoke all on function public.phone_link_join(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.phone_link_reveal(uuid, text, text) from public, anon, authenticated;
revoke all on function public.phone_link_on(uuid) from public, anon, authenticated;
revoke all on function public.phone_link_off(uuid) from public, anon, authenticated;
revoke all on function public.phone_msg_send(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.phone_poll(uuid, text, bigint) from public, anon, authenticated;
grant execute on function public.phone_link_open(text) to authenticated;
grant execute on function public.phone_link_join(uuid, text, text, text) to authenticated;
grant execute on function public.phone_link_reveal(uuid, text, text) to authenticated;
grant execute on function public.phone_link_on(uuid) to authenticated;
grant execute on function public.phone_link_off(uuid) to authenticated;
grant execute on function public.phone_msg_send(uuid, text, text, text) to authenticated;
grant execute on function public.phone_poll(uuid, text, bigint) to authenticated;
