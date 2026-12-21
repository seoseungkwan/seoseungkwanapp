# 요구사항: 메모 모양 고침도 개인정보 글이면 저장하지 않기

> 기능 ID: `memo-style-private` · 형식: 요구사항은 `### REQ-001: 제목`, 수용 기준은 `- AC-001.1: Given/When/Then`.
> 각 AC 는 테스트 하나 이상으로 검증되어야 하며, 테스트 이름에 AC ID 를 넣는다.

- 만든 날: 2026-12-22
- 근거: 스스로 하는 일(feedback-self-driven) — privacy-wide 코덱스 검토가 짚고 코드로 확인함. CLAUDE.md CRITICAL "환자 개인정보는 의원 PC 밖으로 나가지 않는다", claim-learn AC-9301.5(학습에 저장하면 안 되는 글: 전화 · 주민번호 · 메일 모양, 그 진료의 환자 이름 · 차트번호), AC-9303.2([모든 메모에]는 병원 문구의 그 설정 칸을 저장)

## 배경 / 목표
- 청구 메모 줄을 고치면 `learn.ts` drafts가 줄마다 학습할지 본다. 고친 것이 모양 고침(좌우 표기 · 부위 표기 · 고정 문구 · 레벨 사이 글자)이면 개인정보 검사(`personalHit`, 41줄 뒤)보다 먼저 `skip('style')`로 돌아간다
- 그래서 고정 문구 `C-arm guide 하에`를 `C-arm guide 하에 연락 010-1234-5678`이나 그 진료 환자 이름이 든 글로 고치면 모양 고침으로 잡히고, 메모 칸의 [모든 메모에] · 학습 창 '모든 메모에'를 누르면 `applyStyleChange`가 그 글을 서버 병원 문구(`claim_hospital_settings.phrases`)에 그대로 쓴다. 저장 쪽(`applyStyleChange`)에도 개인정보 검사가 없다
- 화면 · DB · 도우미는 그대로다. 걸린 줄은 지금 개인정보 줄과 같게 '개인정보' 수로만 센다

## 요구사항

### REQ-18001: 모양 고침도 개인정보 검사를 먼저 거친다
- AC-18001.1: Given 메모 줄 고침이 모양 고침(`styleChange`가 값을 돌려줌)이고, When 바뀐 뒤 글(`style.to`)이 `personalHit(글, 그 진료 금지어)`에 걸리면(전화 · 주민번호 · 메일 모양, 그 진료 환자 이름 · 차트번호), Then 그 줄은 `skip: 'personal'`이고 `style`이 없다. `autoLearn`은 그 고침을 `style`에 넣지 않고 `personal` 수에 센다. 걸리지 않는 모양 고침은 지금 그대로다(`skip: 'style'`, `style` 있음)
- AC-18001.2: Given `applyStyleChange(sb, change)`, When `change.to`가 `personalHit(글, [])`에 걸리면, Then 서버를 읽지도 쓰지도 않고 `'failed'`를 돌려준다(던지지 않음). 걸리지 않으면 지금 그대로다
