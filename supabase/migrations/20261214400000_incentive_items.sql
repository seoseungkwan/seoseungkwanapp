-- 인센티브 치료 항목(spec incentive-items REQ-13801, design.md 1절): 충격파 · 도수치료처럼 가격의 몇 %를 주는 치료의 항목 표.
-- 병원 설정 한 줄(staff_settings)에 칸 하나를 더한다: [{id, 종류 이름, 하는 직원 id들, 항목 [{id, 이름, 가격, {직원 id: %}}]}].
-- 안 모양은 앱이 checkCare(lib/staff/care.ts)로 본다. DB는 배열 · 종류 10개 · 60,000바이트만 막는다(pay_items와 같은 본).
-- 읽기 권한과 RLS 정책은 표에 이미 있어 새로 만들지 않는다. 두 번 실행해도 된다.

alter table public.staff_settings add column if not exists care_items jsonb not null default '[]'::jsonb;

alter table public.staff_settings drop constraint if exists staff_settings_care_items_check;
alter table public.staff_settings add constraint staff_settings_care_items_check
  check (case when jsonb_typeof(care_items) = 'array' then jsonb_array_length(care_items) <= 10 and octet_length(care_items::text) <= 60000 else false end);

grant insert (care_items), update (care_items) on table public.staff_settings to authenticated;

-- 급여 줄에는 그달 항목(이름 · 가격 · % · 건수)이 복사돼 들어간다. 항목이 많은 사람도 들어가게 4,000 → 80,000바이트
alter table public.staff_pay_lines drop constraint if exists staff_pay_lines_incentives_check;
alter table public.staff_pay_lines add constraint staff_pay_lines_incentives_check
  check (jsonb_typeof(incentives) = 'array' and octet_length(incentives::text) <= 80000);
