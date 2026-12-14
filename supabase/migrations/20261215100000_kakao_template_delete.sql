-- 카톡알림 5차: 원장이 더한 문구 지우기 (spec kakao-alimtalk REQ-11328)
--
-- 먼저 20261212100000_kakao_alimtalk.sql(표 셋)이 들어가 있어야 한다. 두 번 붙여 넣어도 그대로다(권한은 같은 것을 다시 주고, 정책은 빼고 다시 만든다).
-- 관문: 이 파일을 먼저 넣고 그다음 사이트에 올린다(없으면 [문구 지우기]가 늘 실패한다). 저장된 줄은 건드리지 않는다.
--
-- 무엇을 왜: 잘못 만든 문구를 지울 길이 없었다. 지울 수 있는 것은 원장이 자기 병원에 더한 문구뿐이다.
-- - 기본 문구 여섯(builtin)은 kakao_start가 다시 넣으므로 지우지 않는다
-- - 진료 종류에 고른 문구(kind_map)나 대기 중 · 보내는 중인 줄이 쓰는 문구를 지우면 그 카톡이 나가지 못한다 → 0줄
-- - 보낸 기록(kakao_msgs)은 문구 번호를 글로만 들고 있어(외래 열쇠 없음) 그대로 남는다
-- 데스크 · 승인 안 된 병원은 my_hospital_id()가 null이라 0줄, 관리자가 다른 의원을 보는 중에는 있던 restrictive 정책
-- '보는 중에는 그 의원만 · 쓰기 없음'과 겹치는 줄이 없어 0줄, anon은 권한이 없다.
--
-- 되돌리기: revoke delete on table public.kakao_templates from authenticated; 와 아래 정책 빼기

grant delete on table public.kakao_templates to authenticated;

drop policy if exists "내 병원 더한 카톡 문구 지우기" on public.kakao_templates;
create policy "내 병원 더한 카톡 문구 지우기" on public.kakao_templates
  for delete to authenticated
  using (
    hospital_id = (select public.my_hospital_id())
    and not builtin
    -- kind_map = {종류 id: {pre: 문구 id | null, day: 문구 id | null}}
    and not exists (
      select 1 from public.kakao_settings s
       where s.hospital_id = kakao_templates.hospital_id
         and jsonb_path_exists(s.kind_map, '$.*.* ? (@ == $id)', jsonb_build_object('id', kakao_templates.id))
    )
    and not exists (
      select 1 from public.kakao_msgs m
       where m.hospital_id = kakao_templates.hospital_id and m.template = kakao_templates.id and m.state in ('wait', 'going')
    )
  );
