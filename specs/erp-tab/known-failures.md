# 원래 나는 실패 (TASK-14 마무리 검사, 2026-12-12)

| 시험 | 기준(e5973de0) | 까닭 |
|---|---|---|
| `src/lib/kakao/template.test.ts` AC-11305.1 셋 | 같은 셋 실패 | 시안 `docs/mockups/kakao-alimtalk/index.html`에 승인 전 3차 시안(dbd64037)의 문구 하나가 더 들어가 다섯이 여섯이 됨. 이 변경과 상관없고 화면 동작도 그대로다. 카톡알림 쪽에서 고친다 |
| `src/app/titles.test.tsx` AC-402.4 몇 | 견주지 않음 | PC가 바쁠 때 5초 시간 초과. `--testTimeout=60000`이면 모두 통과 |
