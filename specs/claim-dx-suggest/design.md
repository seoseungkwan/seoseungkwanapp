# 설계: 넣을 상병 추천

> 기능 ID: `claim-dx-suggest`

## 계산 (Worker 쪽, 순수 함수)
- `types/precheck.ts`: `DxPickRow = { code: string; name: string; n: number }`, `Finding.dxPicks?: DxPickRow[]`
- `types/sam.ts`: `SamDx.name?: string`(비트 상병 이름. SAM 파일에는 없다)
- `lib/precheck/dx/suggest.ts`: `suggestDx(rx, need, trend, nameOf)`
  - rx = 걸린 줄의 비트 처방 코드, need = 있어야 할 상병 앞자리, trend = `ClaimMonth.dxTrend`, nameOf = 이름 찾기
  - 기록: 처방마다 `trend.codes.get(대문자 코드).d` 가운데 `need` 앞자리로 시작하는 상병의 `m + s`를 합친다(배제 `x`는 안 셈, 0이면 뺌) → 많은 차례 · 같으면 코드 차례, 5개
  - 기준: `need` 가운데 기록 목록의 어느 코드도 그 앞자리로 시작하지 않는 것(수 0)
  - 모두 8개까지. `hasMore(code)`(약 상병표 이름표에 더 긴 코드가 있나, `needs.ts` `hasSubCodes`)가 참이면 `more: true`
- `lib/precheck/ownDx.ts` `ownVisit(..., opts?)`: `opts.nameOf`가 있으면 세부 줄에 이름을 붙이고, `opts.suggest`가 있으면 경고에 `dxPicks`를 싣는다. opts가 없으면 지금과 같다(SAM점검 · 실사 대비가 그대로 쓴다)
- `lib/precheck/needFindings.ts`: 진료마다 이름 찾기 = 그 진료의 비트 상병 이름 → `needs.ts`의 `dxName`(약 상병표 이름표). 처방별 필요 상병 · 필수 상병 규칙 결과(changed) · 약 상병표 경고에 `dxPicks`를 싣는다. 처방 코드는 걸린 줄의 비트 코드다

## 배제상병(REQ-16103)
- `lib/precheck/dx/recommend.ts`: `dxIssues`의 판단을 '셀 상병 목록'을 받는 안쪽 함수로 나눈다. `dxIssues` · `missingDx` · `needsCheck`는 지금과 같다(원본 골든). `visitDxView`만 주 · 부상병으로 다시 본 결과에서 새로 걸린 처방을 `ruledOut`(그 처방에 맞는 배제상병 코드)과 함께 더하고, 상병이 모두 배제면 `onlyRuledOut: true`
- `types/precheck.ts`: `DxIssue.ruledOut?: string[]`, `VisitDxView.onlyRuledOut?: true`

## 화면
- `components/claim/rows/FindingRows.tsx`: 글씨 크기(AC-16102.2), `DxPicks` 칸(AC-16101.3 · .4). 복사는 청구 화면 한 곳 `components/claim/memo/copyMemo.ts`의 `copyText`(AC-3107.3)
- `components/claim/rows/VisitDetail.tsx`: 환자 이름 크기. '추천 상병 · 상병 확인'을 '점검 경고' 위로(AC-16102.3). 오른쪽 칸이 좁아(화면의 2/5) 표 대신 처방 묶음 `<ul aria-label="추천 상병">`: 걸린 처방은 왼쪽 선(상병 없음 · 배제상병만 빨강, 추천에서 배제상병만 노랑) + 이름 · 칩 · 지금 상병 · 필요한 상병 칩 8개, 맞음 · 판단 안 함은 한 줄(판단 안 함은 `<details>` [추천 N개 보기])(AC-16101.5)

## 검증
- 계산: `dx/suggest.test.ts`, `needFindings.test.ts`, `ownDx.test.ts`
- 화면: `rows/FindingRows.test.tsx`
