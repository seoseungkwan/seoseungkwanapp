# 설계: 통계 보험 종류·동네 이름 바로잡기

## 개요
- 고칠 곳은 환자 자료 구역의 셈 두 파일뿐이다: `src/lib/analytics/board/patients.ts`(80 · 81 · 82 셈)와 `src/lib/analytics/patientMix.ts`(21 동네 규칙을 80에도 쓰게 내보내기). 화면 · 카드 모델 · 도우미 · DB는 그대로다.
- 보험: `insuranceKind`에 의료급여 이름 `보호` · `행려` · `행여`를 더한다.
- 동네: 80이 쓰던 자체 `townOf`(첫 '동' 낱말 앞을 모두 시로 봄)를 지우고, 21의 `placeOf` · `cityKeyOf` · `townKeyOf`와 이름 규칙(`topCityOf` · `cityLabeler` · `townLabeler`)을 그대로 쓴다.

## 구성 요소 / 인터페이스
- `src/lib/analytics/patientMix.ts` (새로 내보내기, 셈은 그대로)
  ```ts
  /** 80(board/patients)이 21과 같은 동네 열쇠를 쓰게. 시·군·구를 못 찾으면 null(21의 '주소 없음'), 동이 없으면 townKey null(21의 '동 없는 주소') */
  export function townPlaceOf(area: string | null): { cityKey: string; townKey: string | null } | null
  /** 21과 같은 [동] 화면 이름. cityPeople = [구·시] 열쇠 → 명(1위 시를 정함), townKeys = 이름을 붙일 [동] 열쇠 모두 */
  export function townNamer(cityPeople: ReadonlyMap<string, number>, townKeys: Iterable<string>): (townKey: string) => string
  ```
  - `townPlaceOf` = `placeOf` → `{ cityKey: cityKeyOf(place), townKey: place.town === null ? null : townKeyOf(place) }`.
  - `townNamer` = `townLabeler(동 열쇠 표, cityLabeler(topCityOf(시 표), 시 표 열쇠))` — 21 `patientMix`와 같은 두 함수를 같은 차례로 부른다(시 표의 visits는 0, 1위 시는 명으로만 정해진다).
- `src/lib/analytics/board/patients.ts`
  - `insuranceKind(name)`: 빈칸을 지운 글에 차례로 — 자동차(`자동차` · `자보`) → 산재(`산재`) → **의료급여(`의료급여` · `의료보호` · `보호` · `행려` · `행여`)** → 건강보험(`건강` · `건보` · `차상위` · `공단`) → 그 밖. 산재를 의료급여보다 먼저 보므로 `산재-공단분`은 산재 그대로다.
  - `townOf`와 `TOWN` · `toRegion` import를 지운다(다른 곳에서 쓰지 않음).
  - 80 `revisitOf`(지금 이름 그대로): 사람마다 `townPlaceOf(area)`를 한 번 구해(캐시) `townKey`가 있으면 그 열쇠로 동네 묶음에 센다. 줄 이름은 `townNamer(시 열쇠 → 80이 센 사람 수, 동네 묶음 열쇠 전부)`로 만든다. 80이 센 사람 = 보는 기간 사람 ∪ 30일 무리 사람(지금 연령 · 동네 묶음이 세는 그 사람들), 한 사람은 한 번. 시 열쇠 표에는 [구 · 시]가 있는 사람 모두(동 없는 도로명 주소 포함, 21의 시 표와 같이)를 넣고, 동네 묶음 열쇠는 5명 거르기 **앞**의 모든 열쇠를 넘긴다(21 `townLabeler`가 표의 열쇠 모두를 보는 것과 같이 — 1명뿐인 다른 시 같은 동도 괄호를 붙이게 한다).
  - 5명 이상 묶음 거르기 · 정렬 · 행 모양(`BandRow`)은 그대로.

## 데이터 흐름
- 그대로: 도우미 `stats.rows` → Worker `loadJob` → `boardJob` → `computePatients`(이 파일) → 카드 모델. 바뀌는 것은 `computePatients` 안 81 · 82 보험 종류와 80 동네 열쇠 · 이름뿐.

## 결정과 트레이드오프
- `보호` 낱말 하나로 잡는다: 비트 이름은 `보호1종` · `보호2종`이고 예전 이름 `의료보호`도 의료급여다. 보험 이름에 `보호`가 들어가는 다른 종류는 없다(비트 보험 목록: 공상 · 국민건강보험 · 보호1종 · 보호2종 · 산재-… · 일반 · 자보-… · 행여).
- `행여`는 비트 보험 목록에 있는 이름 그대로(행려 환자 = 의료급여 1종). 바른 글자 `행려`도 함께 잡는다.
- 80의 동네를 21에 맞춘다(새 규칙을 만들지 않는다): 두 카드가 같은 환자를 다른 이름으로 보이면 헷갈린다. 시 · 구 없이 적은 주소(11월 은행동 30명 · 양지동 20명)는 80 동네 줄에서 빠진다 — 21에서도 '주소 없음'이라 같은 결과다. 시 · 구 없는 주소를 1위 시로 짐작해 넣는 것은 다른 시에도 같은 동이 있을 수 있어(시흥시 은행동) 하지 않는다.
- 80 이름의 1위 시는 80이 센 사람(보는 기간 ∪ 무리)으로 정한다. 21은 보는 기간 사람으로 정해서 드물게 1위 시가 다를 수 있지만, 한 의원의 1위 시는 거의 늘 같다.

## 위험 / 미해결 질문
- 80 동네 줄 수가 줄 수 있다(빈 괄호 줄 · 시 · 도 꼴로 나뉜 작은 줄이 없어지고 합쳐짐). 의도한 바뀜이다.
- 세종처럼 시 · 도 뒤에 시 · 군 · 구가 없는 주소(`세종특별자치시 조치원읍 …`)도 21처럼 80 동네 줄에서 빠진다(지금 80은 `조치원읍`으로 보임). 21을 따르기로 한 결정의 결과다.
- 다른 EMR(의사랑 · 이지스) 보험 이름에 `보호`가 다른 뜻으로 쓰일 수 있는지 모른다 — 지금 그 EMR 통계는 준비 중이라 보이지 않는다.
