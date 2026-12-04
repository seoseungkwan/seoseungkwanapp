# 설계: 통계 탭 기간 불러오기 — 처방 든 묶음 모두 저장

## 개요
- `StatsScreen.tsx`의 `saveTabInjWeeks(turn)` 하나만 바꾼다. 지금은 저장 묶음 하나로 `collectInjPages` → `saveInjWeeks`를 한 번 한다. 바뀐 뒤에는 `[저장 묶음, ...otherInjGroups(묶음 목록, 고른 묶음)]`을 차례로 돌며 묶음마다 같은 일을 한다.
- 쓰는 함수는 모두 이미 있다: `readInjGroupChoice`, `saveInjGroup`, `otherInjGroups`(저절로 올리기가 쓰는 것), `collectInjPages`, `saveRowsOf`, `saveInjWeeks`. 저장 줄 모양·표·트리거·검사는 그대로라 **SQL 없음**.
- 화면은 바뀌지 않는다(모으기는 화면에 아무것도 그리지 않는다). 관리자 · 그 병원 카드는 이미 '치료 묶음' 고르기로 그 묶음 저장본을 읽는다(treat-week REQ-1907, cohort-revisit AC-2584.5).

## 흐름
```
[비트 불러오기] keepAt 조각 저장 성공 ─▶ saveTabInjWeeks(turn) (기다리지 않음, 실패 조용히)
   chosen = readInjGroupChoice()            (실패 → 던짐 → 부르는 곳이 버림, 지금 그대로)
   first = saveInjGroup(groups, chosen)      (null → 끝, 지금 그대로)
   for g of [first, ...otherInjGroups(groups, chosen)]:
      if (!alive()) return
      try { pages = collectInjPages(injWeek, g.key, { newest: 13 }, alive)
            if (!alive()) return
            if (pages.length > 0) await saveInjWeeks(saveRowsOf(pages, g)) }
      catch { 다음 묶음 }                      (AC-2701.2)
```

## 1. 모으기 (TASK-1, `components/stats/StatsScreen.tsx`)
- 위 흐름대로 `saveTabInjWeeks`를 고친다. `otherInjGroups`는 `./report/injWeekSaved`에서 함께 가져온다.
- 고른 묶음 읽기는 맨 앞 한 번뿐(묶음마다 다시 읽지 않는다).
- 한 묶음의 실패(묻기 거절 · 저장 거절)는 그 묶음 안에서 삼키고 다음 묶음으로 간다. 오류 카드 · 번호 · `setSavedUnread` 같은 화면 상태는 건드리지 않는다.
- `alive()`는 지금처럼 `injTurn.current === turn`. 묶음 사이마다 · 저장 앞마다 본다.
- 머리 주석(inj-save REQ-8203 설명)에 tab-save-all을 더한다.
- 시험: `StatsScreen.test.tsx`의 '불러올 때 저절로 저장' · '고른 묶음으로 저장' 묶음.
  - 지금 그 시험의 묶음 목록은 `[SAVED_GROUP, INJ_GROUP]`(둘 다 처방 있음)이라 바뀐 뒤에는 모으기 · 저장이 묶음마다 일어난다. 한 번만 부른다고 보던 기대값은 '저장 묶음 차례의 첫 부름'을 보게 고치고, 묶음이 하나일 때와 같은 기대(AC-8203.x · AC-8303.1)는 묶음 하나인 목록으로 본다.
  - 새 시험(AC-2701.x): 두 묶음 차례(저장 묶음 → 다른 묶음, 각자 열쇠 · `{ newest: 13 }` · 그 이름으로 저장), 고른 묶음 읽기 한 번, 앞 묶음 저장이 끝나기 전에는 다음 묶음을 모으지 않음, 처방 빈 묶음 · 같은 열쇠 묶음은 뺌, 앞 묶음 묻기 실패 · 저장 실패여도 다음 묶음 저장 · 오류 카드 없음, 새 불러오기면 남은 묶음 안 함.

## 2. 설명 글 (TASK-1에 함께)
- `components/stats/report/injWeekSaved.ts` 머리 주석 "통계 탭은 저장 묶음 하나" → "통계 탭 · 저절로 올리기 모두 저장 묶음 + otherInjGroups(통계 탭은 가장 새 13달, 저절로 올리기는 최근 3달)". 코드는 바꾸지 않는다.
- `docs/ADR.md` ADR-064에 한 줄: 2026-12-04 tab-save-all — 통계 탭 기간 불러오기도 처방 든 묶음 모두 저장(관리자가 어느 묶음이든 그 기간을 보게).

## 결정과 트레이드오프
- 묶음은 하나씩(동시에 묻지 않음): Worker 하나가 장을 세므로 한꺼번에 물어도 빨라지지 않고, 하나씩이면 새 불러오기 때 바로 멈출 수 있다.
- 저장 묶음을 맨 앞에: 가장 많이 보는 묶음이 먼저 저장된다(창을 일찍 닫아도 그 묶음은 남을 가능성이 큼).
- 13달 × 묶음 수만큼 Worker가 더 센다. 불러오기 일이 끝난 뒤 뒤에서 하므로 화면은 기다리지 않는다(inj-save AC-8203.1 그대로).

## 위험 / 미해결 질문
- 묶음이 많은 의원은 모으기가 몇 분 걸릴 수 있다. 그 사이 창을 닫으면 남은 묶음은 그날 저장되지 않는다(다음 날 저절로 올리기가 최근 3달은 채움).
- 그 병원 처방 묶음에 없는 묶음은 여전히 볼 수 없다(범위 밖).
