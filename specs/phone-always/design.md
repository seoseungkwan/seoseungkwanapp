# 설계: 폰 · 태블릿 늘 연결

## 1. 확인한 것 (2026-12-24)
- 창으로 켠 전용 자리에 적은 쿠키 · localStorage · 꺼낼 수 없는(ECDH) 열쇠가 같은 자리의 `--headless=new`에서 그대로 읽히고 열쇠도 쓰인다. 단 쿠키는 적은 지 3초 만에 강제로 끄면 사라지고 40초 뒤에는 남는다 → AC-19703.7
- 빈 페이지의 화면 없는 크롬: 프로세스 8개 · 160~215MB, 90초 동안 CPU는 켤 때 말고 거의 0, 1초 시계도 늦지 않는다
- 로그인은 Google 하나다. 원격 조종 인자(`--remote-debugging-*` · `--enable-automation`)를 붙이면 Google이 막을 수 있어 쓰지 않는다
- 지금 창구 자리는 하나이고 `HasActiveSession`을 조용한 올리기 · 새 판 바꾸기가 본다. 명령은 연결마다 한 줄로 돈다: 자리가 둘이면 처음으로 나란히 돈다

## 2. 흐름
청구 탭 카드 ⇄ (사람 자리) `phone.host` ⇄ 도우미 `PhoneHost` ⇄ (폰 자리) `phone.hostSay` ⇄ 이어 주는 쪽 ⇄ 서버(잠긴 글) ⇄ 폰

## 3. 명령 두 개 (src/lib/bridge/commands.json, 둘 다 patient: false)
- `phone.host` (사람 자리만) args `{ do: 'state' | 'on' | 'login' | 'cancelLogin' | 'close' | 'pair' | 'cancelPair' | 'unpair' | 'stop', link?: 짝 번호 }`
  - 답 `{ on: boolean, phase: 'off' | 'login' | 'starting' | 'up' | 'lost', say: HostSay | null, age: number | null, code: string | null }`. age = say를 받은 지 지난 초. 'lost' = 로그인이 필요하거나 이어 주는 쪽이 멈춤
- `phone.hostSay` (폰 자리만) args `{ login: 'ok' | 'needed', always: true, say: 글(JSON, 4,000자까지) }` → 답 `{ window: boolean, do: { k: 'pair' | 'cancelPair' | 'unpair' | 'stop' | 'close' | 'signOut', link?: 짝 번호 }[] }`
  - window = 보이는 창으로 열었는가(로그인 글을 보일지). 이어 주는 쪽은 2초마다, 바뀌면 바로 알린다. 시킨 일은 한 번만 준다
- `HostSay` = `{ v: 1, devices: { link, label, pairedAt, seen }[], wait: boolean, adding: boolean, run: { day, total, stopping } | null, erp: { from, to } | null, working: boolean, code: string | null }` — 지금 카드의 `RelayView`를 글로 옮긴 것이다. 환자 글자 없음. 도우미는 모양을 검사해 알려진 칸만 돌려준다
- `store.save` payload에 선택 칸 `visits`(문자열 배열): 있으면 drafts · done에서 그 진료만 바꾸고, 목록에 있는데 값이 없으면 지운다. 없으면 지금처럼 칸 전체를 바꾼다. 웹은 새 도우미일 때만 보낸다

## 4. 도우미
- `DirectServer`: `Seat`를 사람 자리와 폰 자리 둘로. `PhonePeer`(전용 브라우저의 `JobProcess.Owns`)인 연결은 폰 자리만 청한다. 앞 폰 연결이 남아 있으면 지금 조용한 쪽처럼 5초까지 풀리기를 기다린다. `HasActiveSession`은 사람 자리(와 조용한 쪽)만, 새로 `PhoneIsWorking`. `VisitorCame`은 폰 자리에서 부르지 않는다
- 새 `Precheck.Windows/PhoneHost/`: `PhoneHostAgent`(켬 · 창 · 다시 켜기 · 새벽 새로 켜기 · 끄기의 차례. 시계와 브라우저는 부품으로 받아 가짜로 시험), `PhoneHostState`(켬 표시 파일), `PhoneHostBrowser`(인자). 켜기 인자는 `QuietBrowser`와 같고 자리만 다르다. 보이는 창은 `--app=<origin>/phone-host --window-size=520,640`이고 로컬 네트워크 검사 끄기는 같다. 화면 없는 쪽과 창은 같은 자리라 한 번에 하나만 켠다
- `ServeHost`가 창구를 연 뒤 켜고, 새 판 바꾸기 앞에서 닫는다
- 비트 DLL 읽기(VendorGridExport)는 프로세스 안 잠금 하나로 줄 세운다
- 폴더 지우기는 data 아래 `phone-browser` 하나만, 브라우저가 끝난 뒤에. 다시 가리키는 폴더(junction)면 지우지 않는다

## 5. 웹
- `src/app/(phone-host)/phone-host/page.tsx`: 앱 틀 없음, `robots: noindex`. `gate.ts`의 열린 길에 더하고(로그인은 페이지가 스스로 본다) 자료는 모두 RLS를 지난 읽기라 로그인 없이는 아무것도 안 나온다
- 이어 주는 쪽은 `ClaimScreen`을 그대로 그린다(로직이 거기 묶여 있다). 통로는 `quietLane`처럼 `route: 'direct'` · `allowPrompt: true` · 끊기면 스스로 다시. 청구 탭이 거치는 계정 막이(ClaimEntry · AppShell의 승인 · 결제 · 보는 중)를 같은 함수로 지난다
- 새 `src/components/claim/phone/host/`: `PhoneHost.tsx`(로그인 · 막힘 · 도는 중), `hostSay.ts`(RelayView ↔ HostSay, 시킨 일), `newBuild.ts`(5분마다 제 주소를 다시 읽어 `/_next/static` 글 이름이 달라졌나 본다)
- `usePhoneRelay`에 `always` 선택 칸: 부르기 · 넣기 앞에서 `store.load`로 그날이 든 달을 다시 읽게 하고(Worker 요청 하나 더함), 상태에 `always: true`를 싣는다
- 청구 탭: `phone.host state`가 on이면 `phone` 부품을 주지 않고 `HostCard`를 그린다. 카드 그림은 `PcPhoneCard`를 함께 쓴다
- 로그인 뒤 돌아올 길: 로그인 서버에는 지금 로그인과 같은 `/auth/callback`만 맡긴다(2026-12-24 운영에서 확인: 주소 뒤에 `?next=`를 붙이면 허용 목록에 없어 다른 사이트로 보낸다). 돌아올 곳은 [Google로 로그인]을 누를 때 적는 쿠키 하나로 안다: 값은 정해 둔 낱말 `phone-host` 하나, 길 `/auth/callback`, 10분, SameSite=Lax. 콜백이 읽고 바로 지운다. 모르는 값이면 지금처럼 `/dashboard`다. 주소의 next는 읽지 않는다
- 늘 연결을 처음 켜면 청구 탭이 제 짝을 모두 끊은 뒤(`phone.off` · 서버 줄) `phone.host on`을 부른다. 끊긴 폰에는 까닭 `always`를 남긴다: 서버 줄에 칸을 더하지 않고 마지막 잠긴 글 `bye`(always: true)로 보낸다. 옛 폰 화면은 이 글을 모르고 지금의 '끊김'이 된다

## 6. 결정 기록
- docs/ADR.md ADR-109: 도우미가 로그인된 전용 브라우저를 늘 켜 둔다(ADR-100의 '로그인 세션을 도우미에 보관' 버린 길을 이 기능에만 푼다. 도우미는 세션을 읽지 않고 브라우저 자리에만 있다. 병원이 스스로 켜고, 끄면 지운다). 버린 길: 평소 크롬에 창 띄우기(치던 글자를 빼앗음), 부를 때만 켜기(새 서버 함수 · 느림), 이어 주기를 C#으로 다시 쓰기, 지금 로그인 옮기기(새로고침 열쇠가 겹쳐 둘 다 풀림)
