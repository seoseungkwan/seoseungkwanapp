-- 승인된 원장만 자기 의원 AI 리포트 · AI 사용량을 읽는다 (spec open-doors AC-22001.4, ADR-116)
-- 앞(20261101000000_ai_report.sql)에는 '내 병원'인지만 봐서, 승인을 기다리거나 거절된 계정도 자기 의원 줄은 읽을 수 있었다.
-- 관리자가 다른 의원을 보는 정책(admin_view)과 저장 함수는 그대로다. 자료는 바꾸지 않는다. 두 번 실행해도 같다

drop policy if exists "내 병원 AI 리포트 읽기" on public.ai_reports;
create policy "내 병원 AI 리포트 읽기" on public.ai_reports
  for select to authenticated
  using (exists (select 1 from public.hospitals h where h.id = hospital_id and h.owner_id = (select auth.uid()) and h.status = 'approved'));

drop policy if exists "내 병원 AI 사용량 읽기" on public.ai_usage;
create policy "내 병원 AI 사용량 읽기" on public.ai_usage
  for select to authenticated
  using (exists (select 1 from public.hospitals h where h.id = hospital_id and h.owner_id = (select auth.uid()) and h.status = 'approved'));
