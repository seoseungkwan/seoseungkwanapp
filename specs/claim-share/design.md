# 설계: 컴퓨터끼리 고친 청구메모 · 완료 표시 맞추기

## 1. 확인한 것 (2026-12-25)
- 두 PC 재현(가짜 달): A가 고쳐 넣은 사람 · 학습 글로 넣은 사람이 B에서 '메모 바꿈'으로 묶음에 들고 `replaces`에 A의 글이 실린다. 복사 완료 · 직접 쓴 글도 B는 모른다
- 다른 쪽이 고친 작업 파일을 다시 읽어 합치는 길이 이미 있다(phone-always AC-19705.4: `loadPart store` → `keepDone` · `applyUnsaved` · `releaseEdited`). 그 위에 얹는다
- 작업 파일의 딸린 열쇠는 빈칸으로 시작해 `:` 뒤가 내원번호다(` hand:` · ` appendedFrom:` · ` note:번호|코드` · ` dx:`). 도우미의 진료마다 저장(`WorkStoreVisits.BelongsTo`)이 새 딸린 열쇠도 그 진료 것으로 본다. 옛 웹은 모르는 딸린 열쇠를 없는 진료의 글로 읽고 지나간다
- `claim.memos`(이미 있는 명령)는 내원번호 `v` · 차트번호 `p` · 날짜 `d` · 메모 `m`을 준다. 같은 비트를 읽는 PC는 같은 줄을 받는다 → 도우미 새 판이 필요 없다

## 2. 열쇠
- 자리 달 = 이번 달의 두 달 전. 그 달 1~28일 `claim.memos` → 7일씩 네 주
- 주 씨앗 = SHA-256("ssk-claim-share-v1\n" + 달 + "/" + 주 + "\n" + 줄마다 `v|p|d`를 서수 차례로 이은 글). 메모 글은 넣지 않는다. 30줄보다 적으면 쓰지 않는다
- 병원 열쇠 K = 무작위 32바이트, 열쇠 번호 kid = 무작위 16바이트(b64). 주 씨앗을 AES-GCM 열쇠로 써서 K를 잠근다(AAD `wrap|kid|달/주`) → `wraps: { "2026-10/1": { iv, body }, … }`(최대 24자리, 넘으면 옛 달부터 뺌)
- K에서 HKDF로 둘을 만든다: 글 열쇠(AES-GCM) · 번호 열쇠(HMAC). K · 씨앗은 Worker 메모리에만 둔다(탭을 닫으면 사라지고 다음에 다시 푼다). 화면으로 보내지 않는다
- 자리 달이 서버 wraps에 없으면 서버에 있는 가장 새 달을 물어 그 달로 푼다(최대 세 달까지 시도)

## 3. 한 진료의 것 (`ShareState`)
- `{ v: 1, k: 내원번호, d: { 열쇠: 글 }, x: { 열쇠: 글 | 참거짓 } }` — d = drafts, x = done에서 그 진료에 딸린 칸. 맞춘 표시 ` sync:` · 진 글 ` was:`는 뺀다. journal이 done이고 풀림이 아니며 x에 완료가 없으면 `x[k] = true`
- 비어 있어도 담는다(지운 것도 퍼지게). 단 서버에 없던 빈 것은 올리지 않는다
- 지문 = 열쇠 차례로 줄 세운 글의 SHA-256 앞 32자. 마지막으로 맞춘 지문을 drafts의 ` sync:내원번호`에 둔다
- 서버 줄: `item` = HMAC(번호 열쇠, 내원번호) hex 64자 · `visit_date` · `iv` · `body`. AAD = `item|visit_date`

## 4. 합치기 (`mergeShare(local, base, remote)`)
| 이 PC | 서버 | 답 |
|---|---|---|
| 지문 같음 | — | 맞춘 표시만 |
| 지문 = base | 다름 | 서버 것 받기 |
| 다름 | 지문 = base 또는 없음 | 올리기 |
| 둘 다 base와 다름(base 있음) | | 올리기(이 PC 것) |
| base 없음, 이 PC 빈 것 | 있음 | 받기 |
| base 없음, 둘 다 있음 | | 완료 있는 쪽, 같으면 서버 것. 진 것이 이 PC 것이면 ` was:내원번호`에 글을 남김 |

## 5. 메시지 (화면 ↔ Worker)
- `shareKey { ask, load, head: { kid, wraps } | null, id, month }` → `{ ok: true, kid, wraps?: 올릴 것 }` 또는 `{ ok: false, why: 'few' | 'key' | 'bad' }`. `id`는 `claim.memos` 묶음 번호
- `sharePull { ask, load, rows, all }` → `{ ok, changed: 바뀐 사람 수, push: 올릴 줄 }`. `all`이면 서버에 없는 이 PC 것도 올린다(첫 맞추기)
- Worker가 스스로: `sharePush { rows }` — 고친 글 · 완료가 도우미에 저장된 뒤. `sharePushed { items }`(화면 → Worker) — 올라간 것의 맞춘 표시
- 받은 것은 달 칸에 적용해 `loadPart store`와 같은 길로 `work`를 다시 만들고(`keepDone` · `applyUnsaved` · `releaseEdited`), 바뀐 진료를 저장한 뒤 `postDayCounts`

## 6. 화면
- `src/lib/storage/claimShare.ts`: 두 표 읽기 · 올리기 · `claim_share_start`. 몸통은 정해 둔 칸만 새로 만든다. 실패는 번호 없이 거짓으로 돌리고 원래 글을 싣지 않는다
- `src/components/claim/share/lane.ts`: 순서(머리 읽기 → 자리 달 `claim.memos` → `shareKey` → 줄 읽기 → `sharePull` → 올리기). 통로마다 하나, 한 번에 하나만 돈다. 열쇠는 탭마다 한 번
- `runClaimLoad`: 저장한 작업을 받은 뒤 점검 앞에서 한 번(3초 한도, 넘으면 점검을 먼저 하고 뒤에서 마저). `rereadStore`: 뒤에 한 번. [비트에 입력]은 늘 연결이 꺼져 있어도 맞추기가 켜져 있으면 `inputPlan` → 다시 읽기 → 맞추기 → `planned`
- 청구 탭이 보이는 동안 20초마다 `updated_at`이 마지막보다 새 줄만(5초 겹쳐) 읽는다. 입력 · 불러오기 중에는 쉰다. 이어 주는 쪽(phone-host)은 20초 읽기를 하지 않는다
- 안내 글은 MemoPanel의 지금 안내 줄 자리

## 7. 서버
- 함수 `claim_share_start`는 정의자 함수(병원은 `my_hospital_id()`에서만, 보는 중이면 42501). 나머지는 RLS. 한도: `wraps` 12,000바이트, `body` 100,000자, 병원마다 한 번에 500줄씩 올림
- 지우기는 트리거(넣은 문장마다, 그 병원 것만)

## 8. 결정 기록 (ADR-111)
- 사용자 결정(2026-12-25 "나")으로 '고치던 메모 · 완료 표시는 그 PC에만'(CLAUDE.md 첫 CRITICAL)을 이 기능에만 푼다: 잠긴 글로만 서버를 지난다
- 버린 길: (가) 완료 표시만 — 고치기만 한 글이 다른 PC에 안 보임. (나) PC마다 여섯 자리 짝짓기 — PC가 늘 때마다 사람이 해야 함. (다) 도우미가 열쇠를 만듦 — 새 판이 다 깔릴 때까지 못 씀. (라) 풀린 글로 두고 RLS만 — 서버가 털리면 보임
- 받아들인 것: 비트 자료를 통째로 가진 사람은 열쇠를 만들 수 있다(그 사람은 이미 원본을 가졌다). 비트를 다시 깔아 번호가 다 바뀌면 45일 뒤 새로 시작한다
