-- 재고 물품 지우기 (spec inv-item-delete REQ-18401, design.md 1절)
-- 무엇: 함수 둘만 더한다. 표 · 칸 · 정책 · 표 권한은 그대로다(물품 표에는 여전히 지우기 권한이 없다).
--   inventory_item_records(p_ids) = {items, total}: 고른 물품마다 기록 수(센 날 · 들어온 기록 · 금액 · 치료 재료로 쓰는 곳)와 합계
--   delete_inventory_items(p_ids, p_mode, p_seen) = 물품 지우기. 'keep' = 기록이 있는 물품은 '안 씀'으로 남기고 없는 것만 지움,
--     'all' = 기록까지 모두 지움. p_seen(확인 창에서 말한 기록 합계)과 지금 기록이 다르면 아무것도 지우지 않고 {changed: true}
-- 실행: 운영자가 Supabase SQL로 이 파일 전체를 한 번 실행한다. 두 번 실행해도 그대로다.
-- 차례: 20261121100000_inventory.sql · 20261124000000_admin_view.sql · 20261214100000_cashbook.sql 뒤. 이 파일을 먼저 넣고 그다음 사이트에 올린다.
-- 권한: 읽기 함수는 부른 사람 권한(RLS가 내 병원 줄만 보여 준다). 지우기 함수는 정의자이고 승인된 병원 원장만, 다른 의원을 보는 중이면 막는다(42501).

-- 물품마다 기록 수. 기록이 없는 물품은 줄이 없다. 합계는 같은 세기 날 · 같은 입고 · 같은 치료를 한 번만 센다.
-- 표가 아니라 값 하나로 준다: 표로 주면 Supabase가 1,000줄에서 잘라 뒤 물품이 '기록 없음'으로 보인다
create or replace function public.inventory_item_records(p_ids uuid[])
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with lines as (
    select l.item_id, l.count_id, null::uuid as receipt_id, 0 as amount, null::uuid as group_id
      from public.inventory_count_lines l
     where l.item_id = any (p_ids)
    union all
    select l.item_id, null, l.receipt_id, l.amount, null
      from public.inventory_receipt_lines l
     where l.item_id = any (p_ids)
    union all
    select u.id, null, null, 0, r.group_id
      from public.cashbook_recipes r
     cross join lateral jsonb_array_elements(r.uses) as e (use)
      join unnest(p_ids) as u (id) on e.use ->> 'src' = 'inv' and e.use ->> 'itemId' = u.id::text
  ), sums as (
    select grouping(l.item_id) = 1 as is_total, l.item_id, count(distinct l.count_id) as counts, count(distinct l.receipt_id) as receipts,
           coalesce(sum(l.amount), 0)::bigint as amount, count(distinct l.group_id) as cares
      from lines l
     group by grouping sets ((l.item_id), ())
  )
  select jsonb_build_object(
    'items', coalesce(
      jsonb_agg(jsonb_build_object('item_id', s.item_id, 'counts', s.counts, 'receipts', s.receipts, 'amount', s.amount, 'cares', s.cares) order by s.item_id)
        filter (where not s.is_total), '[]'::jsonb),
    'total', (jsonb_agg(jsonb_build_object('counts', s.counts, 'receipts', s.receipts, 'amount', s.amount, 'cares', s.cares)) filter (where s.is_total)) -> 0
  )
    from sums s
$$;

-- 물품 지우기. 없는 번호 · 남의 번호는 무시한다(다시 눌러도 오류가 아니다). 답 = {deleted, hidden, photos} 또는 {changed: true}
create or replace function public.delete_inventory_items(p_ids uuid[], p_mode text, p_seen jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_h uuid := public.my_hospital_id();
  v_ids uuid[];
  v_kept uuid[] := '{}';
  v_touched uuid[];
  v_photos text[] := '{}';
  v_deleted integer;
  v_counts bigint;
  v_receipts bigint;
  v_amount bigint;
begin
  if v_h is null or public.admin_view_hospital_id() is not null then
    raise exception 'not a hospital owner' using errcode = '42501';
  end if;
  if p_mode is null or p_mode not in ('keep', 'all')
     or p_ids is null or cardinality(p_ids) not between 1 and 5000 or array_position(p_ids, null) is not null then
    raise exception 'bad inventory delete' using errcode = '22023';
  end if;

  if p_mode = 'all' and (
       jsonb_typeof(p_seen -> 'counts') is distinct from 'number'
       or jsonb_typeof(p_seen -> 'receipts') is distinct from 'number'
       or jsonb_typeof(p_seen -> 'amount') is distinct from 'number'
     ) then
    raise exception 'bad inventory delete' using errcode = '22023';
  end if;

  -- 잠그는 차례: 입고 → 세기 날 → 물품(입고 고치기 · 지우기 함수와 같은 차례라 서로 막지 않는다).
  -- 세기 날을 먼저 잠그지 않으면, 같은 날에 다른 물품을 저장하던 PC의 줄이 빈 세기 날과 함께 지워질 수 있다
  if p_mode = 'all' then
    perform 1 from public.inventory_receipts r
      where r.hospital_id = v_h
        and r.id in (select l.receipt_id from public.inventory_receipt_lines l where l.hospital_id = v_h and l.item_id = any (p_ids))
      order by r.id
        for update;
    perform 1 from public.inventory_counts c
      where c.hospital_id = v_h
        and c.id in (select l.count_id from public.inventory_count_lines l where l.hospital_id = v_h and l.item_id = any (p_ids))
      order by c.id
        for update;
  end if;

  -- 내 병원 물품만 잠근다: 그사이 세기 · 입고 저장은 여기서 기다리고, 물품이 지워졌으면 외래 키로 실패한다
  select coalesce(array_agg(s.id), '{}') into v_ids
    from (
      select i.id from public.inventory_items i
       where i.hospital_id = v_h and i.id = any (p_ids)
       order by i.id
         for update
    ) s;

  if p_mode = 'keep' then
    select coalesce(array_agg(u.id), '{}') into v_kept
      from unnest(v_ids) as u (id)
     where exists (select 1 from public.inventory_count_lines l where l.hospital_id = v_h and l.item_id = u.id)
        or exists (select 1 from public.inventory_receipt_lines l where l.hospital_id = v_h and l.item_id = u.id)
        or exists (
          select 1 from public.cashbook_recipes r
           cross join lateral jsonb_array_elements(r.uses) as e (use)
           where r.hospital_id = v_h and e.use ->> 'src' = 'inv' and e.use ->> 'itemId' = u.id::text
        );
    update public.inventory_items i set hidden = true
     where i.hospital_id = v_h and i.id = any (v_kept) and not i.hidden;
    v_ids := array(select u.id from unnest(v_ids) as u (id) where u.id <> all (v_kept));
  elsif cardinality(v_ids) > 0 then
    -- 확인 창에서 말한 기록과 지금 기록이 다르면(그사이 다른 PC가 세거나 넣거나 지움) 아무것도 지우지 않는다
    select count(distinct l.count_id) into v_counts
      from public.inventory_count_lines l where l.hospital_id = v_h and l.item_id = any (v_ids);
    select count(distinct l.receipt_id), coalesce(sum(l.amount), 0) into v_receipts, v_amount
      from public.inventory_receipt_lines l where l.hospital_id = v_h and l.item_id = any (v_ids);
    if (p_seen ->> 'counts')::numeric <> v_counts or (p_seen ->> 'receipts')::numeric <> v_receipts or (p_seen ->> 'amount')::numeric <> v_amount then
      return jsonb_build_object('changed', true);
    end if;

    -- 세기 줄 → 줄이 하나도 안 남은 세기 날
    with gone as (
      delete from public.inventory_count_lines l where l.hospital_id = v_h and l.item_id = any (v_ids) returning l.count_id
    )
    select array_agg(distinct g.count_id) into v_touched from gone g;
    delete from public.inventory_counts c
     where c.hospital_id = v_h and c.id = any (v_touched)
       and not exists (select 1 from public.inventory_count_lines l where l.hospital_id = v_h and l.count_id = c.id);

    -- 입고 줄 → 줄이 하나도 안 남은 입고(사진 자리는 돌려준다)
    with gone as (
      delete from public.inventory_receipt_lines l where l.hospital_id = v_h and l.item_id = any (v_ids) returning l.receipt_id
    )
    select array_agg(distinct g.receipt_id) into v_touched from gone g;
    with gone as (
      delete from public.inventory_receipts r
       where r.hospital_id = v_h and r.id = any (v_touched)
         and not exists (select 1 from public.inventory_receipt_lines l where l.hospital_id = v_h and l.receipt_id = r.id)
      returning r.photo_path
    )
    select coalesce(array_agg(g.photo_path) filter (where g.photo_path is not null), '{}') into v_photos from gone g;
  end if;

  delete from public.inventory_aliases a where a.hospital_id = v_h and a.item_id = any (v_ids);
  delete from public.inventory_items i where i.hospital_id = v_h and i.id = any (v_ids);
  get diagnostics v_deleted = row_count;

  return jsonb_build_object('deleted', v_deleted, 'hidden', cardinality(v_kept), 'photos', to_jsonb(v_photos));
end
$$;

-- 함수는 기본으로 public이 부를 수 있고, Supabase는 anon에도 준다. 다 거두고 authenticated에만 준다
revoke all on function public.inventory_item_records(uuid[]) from public, anon, authenticated;
revoke all on function public.delete_inventory_items(uuid[], text, jsonb) from public, anon, authenticated;
grant execute on function public.inventory_item_records(uuid[]) to authenticated;
grant execute on function public.delete_inventory_items(uuid[], text, jsonb) to authenticated;
