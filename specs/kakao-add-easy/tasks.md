# 작업 분할: 카톡 받는 분을 보던 명단에 바로 더하기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.

## TASK-1: 한 칸으로 더하고 함께 보내기
- REQ: REQ-15401, REQ-15402, REQ-15403
- AC: AC-15401.1, AC-15401.2, AC-15401.3, AC-15401.4, AC-15402.1, AC-15402.2, AC-15402.3, AC-15402.4, AC-15403.1, AC-15403.2, AC-15403.3, AC-15403.4, AC-15403.5
- Files: src/components/patients/**, src/lib/patients/kakaoSend.ts, src/lib/patients/kakaoSend.test.ts, src/lib/patients/kakaoPick.ts, src/lib/patients/kakaoPick.test.ts
- Tests: src/components/patients/KakaoSendPanel.test.tsx, src/lib/patients/kakaoSend.test.ts
- TDD: required
