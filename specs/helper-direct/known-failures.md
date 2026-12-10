# 이 PC에서 원래 나는 실패 (helper-direct 마무리 검사, 2026-12-10)

전체 시험(나란히 1,156파일 · 차례로 40파일 · C# net48 Core 3,295 · Windows 273) 가운데 아래만 실패했다. 모두 이 기능과 상관없는 이 PC(윈도우) 탓이다.

| 시험 | 까닭 |
|---|---|
| e2e/lib/envFile.test.ts AC-005.2 ×2 | 윈도우는 파일 권한 600을 못 만든다(438) |
| e2e/lib/session.test.ts (모음 전체) | 한글 폴더 이름이 URL 글자로 바뀐 경로(`C:\C:\...%EC%84...`)를 못 읽는다 |
| src/components/landing/rules.test.ts AC-212.4 · AC-420.3 | `\` 경로 |
| src/app/titles.test.tsx AC-402.4 | 나란히 돌릴 때만 5초 한도 넘김, 혼자 돌리면 통과 |

새로 생긴 실패 `src/components/install/noGithub.test.ts` AC-5103.4(latestFile.test.ts에 릴리스 주소 글자)는 고쳤다(41c92e9b).
