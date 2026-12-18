# 요구사항: 말초 시술 코드 · 같은 틀 한 문장

- 기능 ID: memo-periph
- 만든 날: 2026-12-18
- 근거: 사용자 "페리페랄 두개 하면 sono 가이드하에 {시술} 시행함 이게 두번나와", "센트랄 처럼 페리페랄도 내가 코드 설정할수있게해", "두개로 쓰는병원 하나로 쓰는병원있으니까 선택할수있게"
- 바탕: 메모 엔진(`src/lib/precheck/memo/engine.ts`)의 시술 문구 고르기(Central · Peripheral · 기본)와 병원 문구 검사(`phrases.ts`). 설정은 청구메모 설정 HTML 도구(웹앱 밖)와 그 JSON 파일(claim-memo-file), 웹앱 설정 › 병원 문구 '시술별 문구와 약' 탭에서 고친다
- 시안: `docs/mockups/memo-periph/index.html` (승인 2026-12-18, `notes.md`). 시안의 '예시로 만들기' 탭은 따로 명세(memo-examples)로 만든다

## 용어
- 틀: 시술 문구(`TPL.main` · `mainCentral` · `mainPeripheral` 등). `{시술}` 자리에 시술 글이 들어간다
- 말초 코드 목록: `TPL.mainPeripheralCodes`(쉼표로 이은 처방코드)

## 요구사항

### REQ-16301: 말초 시술 코드 목록
- AC-16301.1: Given 말초 코드 목록이 비었거나 없음, When 메모를 만들면, Then 지금처럼 Central이 아닌 시술은 모두 Peripheral 시술 문구를 쓴다
- AC-16301.2: Given 말초 코드 목록에 코드가 있음, When 메모를 만들면, Then 그 코드의 시술만 Peripheral 시술 문구를 쓰고, Central도 말초도 아닌 시술은 기본 시술 문구를 쓴다. Central 목록이 이긴다

### REQ-16302: 같은 틀 시술은 한 문장으로
- AC-16302.1: Given '같은 틀 시술 한 문장으로'가 꺼짐(없음), When 같은 틀 시술이 여럿이면, Then 지금처럼 시술마다 문장이 나온다
- AC-16302.2: Given 켜짐, When 바로 이어진 시술 줄이 같은 틀이고 그 틀에 `{시술}` 말고 다른 글이 있으면, Then 시술 글을 쉼표로 이어 그 틀 문장 하나로 쓴다(예 `sono 가이드하에 Lt shoulder SSNB, SNB 시행함`). 틀이 다르면 묶지 않는다
- AC-16302.3: Given 켜짐을 적은 병원 문구, When 검사하면, Then 참 · 거짓만 받고, 바뀜 목록에는 '같은 틀 시술 한 문장으로'로 보인다

### REQ-16303: 설정 화면 두 칸
- AC-16303.1: Given 설정 › 병원 문구 '시술별 문구와 약', When 보면, Then 'Peripheral 시술 문구' 칸 바로 아래에 'Peripheral 시술 처방코드' 칸(비우면 칸을 지움)과 '같은 틀 시술 한 문장으로' 체크와 안내 '켜면 같은 문구 틀을 쓰는 시술 여럿을 한 문장으로 묶어요. 끄면 시술마다 한 줄씩 나와요.'가 있다
- AC-16303.2: Given 체크, When 켜면 `TPL.joinSameFrame`이 참이고 끄면 그 칸이 없어진다

## 범위 밖
- 연골주사 · IA · 건초내주사 · CPB · SNB 따로 틀 묶기, 폰 전용 모양
