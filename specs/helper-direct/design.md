# 설계: 확장 없이 도우미와 바로 잇기 · 도우미 스스로 새 판 (helper-direct)

## 1. 한눈에
```
[지금] 페이지 ─chrome.runtime 포트─ 확장 ─네이티브 메시징─ 도우미(크롬이 켬)
[새 길] 페이지 ─WebSocket ws://127.0.0.1:47613─ 도우미 창구 모드(윈도 켤 때 켬)
[새 판] 도우미 창구 모드 ─https─ n-medi.vercel.app/helper-update/latest.json → github.com 릴리스 zip
```
- 확장이 보이면(지금 의원) 지금 길 그대로. 없으면 새 길. 두 길의 봉투·명령 표·답 모양은 같다. 바뀌는 것은 '나르는 관'뿐이다.
- 도우미 하나(`PrecheckHelper.exe`)가 두 모드를 갖는다: 인자에 `chrome-extension://…`가 오면 지금 네이티브 모드, `--serve`면 창구 모드.

## 2. 왜 웹소켓인가 (ADR-072)
- 지금 통로는 오래 붙어 있는 포트 하나에 요청 여럿(id), 조각(chunk)·진행(progress)을 흘려 보낸다. 웹소켓이 크롬 포트와 1:1로 맞는다. HTTP 요청·응답으로 바꾸면 조각·진행·끊김 처리를 새로 짜야 한다.
- `ws://127.0.0.1`은 https 페이지에서도 섞인 내용(mixed content)으로 막히지 않는다(루프백은 믿을 만한 주소). 크롬 142부터 공개 사이트 → 루프백은 '로컬 네트워크 접근' 허용 창을 한 번 띄운다(웹소켓 포함).
- ADR-016이 버린 '열린 포트'의 세 까닭에 대한 답: (1) 열쇠값 → `Origin`·`Host` 검사 + 같은 윈도 사용자 검사(4절). 네이티브 모드도 같은 PC의 다른 프로그램이 도우미 exe를 직접 켤 수 있어 지키는 힘이 같다. (2) 허용 창 → 처음 한 번, 연결 화면에서만 뜨게 한다(5절). (3) CSP → `connect-src`에 `ws://127.0.0.1:47613` 정확히 하나만.
- 창구 번호 47613: 잘 쓰이지 않는 번호(IANA 비할당 구간). 다른 프로그램이 이미 쓰면 도우미는 1분마다 다시 잡아 보고 기록에 `E-DIRECT-PORT`를 남긴다. 웹은 `no-helper`로 보인다(위험 9절).

## 3. 명령 표 (`src/lib/bridge/commands.json`)
- 맨 위 열쇠에 `"directUrl": "ws://127.0.0.1:47613"`, `"oldOrigin": "https://seoseungkwanapp.vercel.app"`를 더한다. 도우미 `CommandTable`은 모르는 열쇠를 거절하므로 두 열쇠를 읽게 고친다(모양 검사: `ws://127.0.0.1:<1024~65535>`, `https://<host>`). 확장은 다시 만들지 않는다(옛 확장 zip에 묶인 표는 그대로 쓰고, 확장 `relay.ts`의 `OLD_ORIGIN` 상수도 그대로).
- 웹 `helperUrl.ts`: `export const HELPER_URL: string = commands.directUrl` (EXTENSION_ID와 같은 꼴).

## 4. 도우미 창구 모드
### 4.1 틀 (Core, netstandard2.0 — 이 PC에서 dotnet test)
- `Direct/WsHandshake.cs`: 요청 머리(8KB까지, CRLF)를 읽어 `GET /`·`Upgrade: websocket`·`Connection`에 Upgrade·`Sec-WebSocket-Version: 13`·`Sec-WebSocket-Key`(base64 16바이트)·`Host == 127.0.0.1:47613`·`Origin ∈ {origin, oldOrigin}`을 본다. 맞으면 101 + `Sec-WebSocket-Accept`(SHA1(key+GUID) base64). 틀리면 400(모양)·403(Origin·Host)을 쓰고 닫는다. 결과는 `HandshakeResult { Ok, Status, Accept }`.
- `Direct/WsFrames.cs`: 읽기 — FIN·opcode(0 이어짐·1 글·8 닫기·9 핑·A 퐁, 2 바이너리는 1003으로 닫기), 클라이언트 프레임은 MASK 필수(없으면 1002 닫기), 길이 7/16/64비트, 한 메시지 64MiB까지(네이티브와 같음, 넘으면 1009 닫기), 조각 이어 붙이기. 쓰기 — 서버는 MASK 없이 FIN=1 글 프레임 하나. 핑에는 퐁, 닫기에는 닫기로 답한다.
- `Direct/DirectSession.cs`: `Run(Stream, CommandTable, Dispatcher, log, isBusy)` — 손잡기 → (바쁘면 `E-BRIDGE-BUSY` 오류 메시지 하나 보내고 1013으로 닫기) → 글 메시지마다 `dispatcher.Handle(bytes, WsSink)`. `WsSink : IReplySink`는 받은 JSON 바이트를 글 프레임 하나로 쓴다(조각은 지금 Chunker가 1MB 아래로 자르므로 그대로).
- `Hello.cs`: 모드를 받아 네이티브면 지금 `{helperVersion, protocol}`(확장이 두 칸을 더함), 창구면 `{helperVersion, protocol, link:"direct"}`.

### 4.2 창구 모드 (Helper·Windows, net48 x86)
- `Program.cs`: `--serve`면 `Serve/ServeHost.Run`. 하나만: 이름 있는 잠금 `Local\SeoseungkwanPrecheckHelper.Serve`를 못 잡으면 바로 끝(코드 0).
- `Serve/DirectServer.cs`: `TcpListener(IPAddress.Loopback, 47613)`, `ExclusiveAddressUse = true`. 받은 연결마다 스레드 하나. 같은 사용자 검사(`LoopbackPeer.SameUser(client)`) → 실패면 바로 닫기. 붙은 세션이 이미 있으면 그 연결은 바쁨으로 닫는다(손잡기는 하고 오류를 보낸 뒤 닫아야 웹이 까닭을 안다).
- `Precheck.Windows/LoopbackPeer.cs`: `GetExtendedTcpTable(AF_INET, TCP_TABLE_OWNER_PID_CONNECTIONS)`에서 상대 끝(127.0.0.1:상대 포트 → 127.0.0.1:47613) 줄의 PID → `OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION)` → `OpenProcessToken` → 사용자 SID가 도우미 SID와 같은지. 못 찾거나 못 열면 거절(닫힌 쪽이 안전).
- 명령이 예상 밖 예외로 죽으면(`CommandCrashedException`) 네이티브 모드는 끝나지만 창구 모드는 그 연결만 닫고 기록한 뒤 **새 창구 모드 도우미를 켜고 자기는 끝난다**(한 시간에 3번까지, 넘으면 다음 로그인까지 쉼). 시작 프로그램만 믿으면 다음 로그인까지 도우미가 없기 때문이다.
- `Precheck.Windows/AutoStart.cs`: 창구 모드가 켜질 때 HKCU `Software\Microsoft\Windows\CurrentVersion\Run` 값 `SeoseungkwanPrecheckHelper` = `"<exe 경로>" --serve`, 네이티브 호스트 키(`HKCU\Software\Google\Chrome\NativeMessagingHosts\com.seoseungkwan.precheck`)와 그 json 파일이 지금 폴더를 가리키는지 보고 다르면 다시 적는다(AC-10802.3). json 내용은 설치 스크립트와 같은 틀(`host-manifest.json`)로 만든다.
- `bit.input`(AC-10803): 창구 모드에서는 연결이 끊겨도 `HostSignal`을 '닫힘'으로 바꾸지 않고 30분 시계로만 끝낸다(확장의 `INPUT_KEEP_MS`와 같은 뜻). 답은 끊긴 싱크에 쓰면 조용히 버린다.
- `Precheck.Windows/BrowserWindow.cs`: 명령을 받을 때 `GetForegroundWindow` → 그 창 프로세스 이름이 `chrome`이면 기억. 첫 진행 직전에 `ShowWindow(SW_MINIMIZE)`, 끝나면(성공·실패·끊김) `ShowWindow(SW_RESTORE)`. 크롬이 아니면 아무것도 안 함. 네이티브 모드는 지금처럼 확장이 한다(도우미는 건드리지 않음).

## 5. 웹 통로 (`lib/bridge`, 환자 자료 구역)
- `client.ts` `connectBridge(opts)`: 관(transport)을 둘 중 하나로 고른다.
  - `chromeRuntime()`가 있으면 확장 관(지금 코드).
  - 없으면 `opts.direct`(`'granted' | 'prompt' | 'denied' | 'unknown'`, 바깥에서 알아 와 넘김)와 `opts.allowPrompt`로 정한다: `denied` → 상태 `not-allowed`, 관 없음. `prompt`이고 `allowPrompt` 아님 → `no-helper`, 관 없음(크롬 창을 띄우지 않음). 그 밖(`granted`·`unknown`·`prompt`+`allowPrompt`) → `new WebSocket(HELPER_URL)`. `prompt`로 열 때는 열리거나 실패할 때까지 상태 `asking`.
  - 웹소켓 관: `onmessage`의 글을 `JSON.parse` → 지금 포트 `onMessage`와 같은 처리(조각 순서 검사·Worker로 넘기기). 보내기는 `JSON.stringify(envelope)`. 열기 전 실패(`onerror`·`onclose` 열기 전) → `no-helper`. 열린 뒤 닫힘 → 기다리던 요청 `E-HELPER-MISSING`, 상태 `disconnected`. `E-BRIDGE-BUSY`는 지금과 같이 `busy`.
- `types/bridge.ts` `BridgeState`에 `'asking' | 'not-allowed'`를 더한다. 화면의 상태별 갈래(빠진 칸)는 TypeScript가 알려 준다.
- `protocol.ts` `checkHello`: 확장 모양 네 칸 또는 바로 모양 세 칸(`link === 'direct'`). `HelloResult`에 `link: 'extension' | 'direct'`를 붙여 넘긴다(확장 모양이면 `'extension'`).
- `handshake.ts` `checkVersions`: `link === 'direct'`면 확장 판 확인을 건너뛴다. 확장 판 기능 문(`SHEET_EXTENSION`·`REVISIT_EXTENSION`)을 보는 곳은 `extensionOk(hello, min)` 하나로 모아 바로 모양이면 참.
- `versions.ts`: `AUTO_HELPER = '0.19.0'`.
- `workerSink.ts` `connectScreenBridge(opts)`: 옵션을 `connectBridge`에 그대로 넘긴다(park/wake 때도).

### 5.1 허용 상태 알아 오기 (구역 밖)
- `src/lib/helperLink/loopback.ts` `queryLoopback(): Promise<'granted'|'prompt'|'denied'|'unknown'>`: `navigator.permissions.query({name:'loopback-network'})` → 안 되면 `'local-network-access'` → 둘 다 모르는 이름이면 `'unknown'`. 묻기만 하고 창을 띄우지 않는다.
- `src/lib/helperLink/connect.ts` `connectHelper({allowPrompt})`: `queryLoopback()` 뒤 `connectScreenBridge({direct, allowPrompt})`. 지금 `connectScreenBridge`를 부르는 화면 여섯 곳(useBridge·AutoUpload·readBitDays·GoogleSheetAuto·RevisitAuto·revisit push lane)은 `connectHelper({allowPrompt:false})`로, 비트 PC 연결 화면(`SetupScreen`)만 `allowPrompt:true`로 부른다. 연결 화면은 [다시 확인] 때 허용 상태를 다시 묻는다.

### 5.2 울타리 (`eslint.config.mjs`·`src/guardrails.test.ts`)
- `lib/bridge`의 `NETWORK` 금지에서 `WebSocket`만 이렇게 바꾼다: `NewExpression[callee.name='WebSocket']`는 `client.ts`에서 첫 인자가 식별자 `HELPER_URL`일 때만 허용. 그 밖의 `WebSocket` 식별자 쓰기(값으로 꺼내기·`globalThis.WebSocket`·`Reflect.construct`·다른 파일)는 그대로 막는다. `HELPER_URL` 선언은 `helperUrl.ts`만, 다른 이름으로 바꿔 가져오기 금지(EXTENSION_ID 규칙과 같은 꼴).
- 시험은 우회 시도들(글자 주소·`'ws://' + x`·다른 변수·`new (WebSocket)(…)`·`const W = WebSocket`·`HELPER_URL` 그림자 변수·다른 파일)을 lint가 잡는지 증명한다.
- 다른 환자 구역(`lib/parsers`… `workers`)은 바뀌지 않는다.

### 5.3 CSP · middleware
- `src/lib/csp.ts` `connect-src`에 `ws://127.0.0.1:47613`를 모든 경로에 더한다(`directUrl`에서 읽음). 개발 `ws:`는 지금 그대로.
- `src/middleware.ts` matcher 제외 목록에 `helper-update/`를 더한다(`public/helper-update/latest.json`이 로그인 없이 보이게).

## 6. 비트 PC 연결 화면 (시안 `docs/mockups/helper-direct`)
- `steps.ts`: 길이 `direct`면 단계 키 `allow`·`helper`·`link`·`bit`·`hospital`, `extension`이면 지금 그대로. 글은 시안 그대로.
- 상태 → 단계: `asking` → allow 확인 중 + 안내 한 줄. `not-allowed` → allow 할 차례 + 다시 허용 안내 + [다시 확인]. `no-helper`(바로 잇기) → allow 완료, helper 할 차례 + [도우미 내려받기]·설치 안내·[다시 확인]. 나머지는 지금 규칙.
- 위 안내 줄: 바로 잇기 + 도우미 < `LATEST_HELPER` → '곧 저절로' 줄(빨강 아님, 단추 없음). 확장 + 도우미 < `AUTO_HELPER` → 지금 '새 도우미가 있어요' + 한 문장. 확장 + 도우미 ≥ `AUTO_HELPER` → '확장 없어도 돼요' 줄.

## 7. 도우미 스스로 새 판
### 7.1 판 내기 (`.github/workflows/helper.yml`, 태그 `helper-v*`)
- zip을 만든 뒤 비밀값 `HELPER_SIGN_KEY`(RSA 3072 PEM)로 `openssl dgst -sha256 -sign`(PKCS#1 v1.5) → `precheck-helper-X.Y.Z.zip.sig`(base64). SHA-256과 함께 `precheck-helper-latest.json` = `{version, url, sha256, signature}`를 만들어 릴리스에 붙인다. 비밀값이 비면 실패한다(서명 없는 판이 나가지 않게).
- 열쇠 쌍은 한 번 만든다: 비밀 열쇠는 `gh secret set HELPER_SIGN_KEY`로만 넣고 PC에 남기지 않는다. 공개 열쇠(n·e base64)는 `Precheck.Core/Update/UpdateKey.cs`에 넣는다. 비밀 열쇠를 잃으면 새 열쇠로 한 번 더 손 설치가 필요하다(위험 9절).
- 사이트 반영: 릴리스의 `precheck-helper-latest.json`을 `public/helper-update/latest.json`으로 옮기고 `LATEST_HELPER`를 올려 배포한다(배포 = 의원들 새 판 시작). 시험이 둘이 같은지 본다.

### 7.2 확인·받기·검사 (Core `Update/`, Windows `Update/`)
- `UpdateManifest.Parse(bytes)`: 정확히 네 열쇠, 모양은 AC-10808.2. `SemVer.Compare`.
- `UpdateState`(`data\update-state.json`, 암호화 안 함 — 판 번호·시각·실패 수만): 마지막 확인 시각, 판별 실패 수·건너뛰기 끝 시각.
- `UpdateDownloader`(Windows): `HttpWebRequest`, TLS 1.2, 자동 넘겨주기 끔·손으로 5번까지, 매 hop host 허용 목록(AC-10808.4), 크기 한도, 60초. User-Agent `PrecheckHelper/<판>`.
- `PackageCheck.Verify(zipBytes, manifest, rsaParams)`: SHA-256 → RSA 서명(`RSA.Create()`·`ImportParameters`·`VerifyData(…, SHA256, Pkcs1)`) → zip 항목 검사(AC-10809.3). 통과하면 바꿀 파일 목록을 돌려준다.
- 언제: 창구 모드 시작 2분 뒤, 그 뒤 6시간마다, hello 때 마지막 확인이 1시간 넘었으면(hello 처리는 막지 않고 뒤에서).

### 7.3 바꾸기 (Windows `Update/UpdateApplier.cs`)
1. 조건: 붙은 세션 없음 + 일 잠금(`Local\SeoseungkwanPrecheckHelper.Work`)을 바로 잡을 수 있음. 아니면 10분 뒤.
2. 새 파일을 `<설치 폴더>\update\<판>\`에 푼다(검사한 항목만).
3. 창구를 닫는다(새 연결을 받지 않음).
4. 바뀔 파일마다 `X` → `X.old`(돌아가는 exe·dll도 이름 바꾸기는 된다). 새 파일을 `X`로 복사.
5. 새 도우미를 `--serve --after-update <옛 판> --ready <이벤트 이름>`으로 켠다. 새 도우미는 창구를 잡고 나서 이벤트를 켠다.
6. 30초 안에 이벤트 → 옛 도우미 끝(일 잠금·Serve 잠금 풀림 순서: 옛 도우미는 4 전에 Serve 잠금을 풀고, 새 도우미가 잡는다). 새 도우미는 1분 뒤 `*.old`·`update\` 폴더를 지운다.
7. 실패(복사 실패·이벤트 없음) → 새 도우미를 끄고 `X.old` → `X`로 되돌리고 Serve 잠금·창구를 다시 잡고, 그 판을 24시간 건너뛴다.
- 네이티브 모드 도우미(크롬이 켠 것)가 돌고 있어도 이름 바꾸기는 되고, 그 프로세스는 옛 파일로 계속 돈 뒤 끝난다. 다음 연결은 새 파일로 켜진다.
- 바꾸기 중·뒤의 일은 기록에 오류 번호·판 번호만 남긴다.

## 8. 설치 (`helper/install`)
- `install.ps1`: 지금 일(같은 세션 도우미 끄기·복사·Unblock·네이티브 호스트 등록) 뒤에 Run 값을 적고 `Start-Process <exe> --serve -WindowStyle Hidden`으로 켠다. 관리자 권한 필요 없음(지금과 같음).
- `uninstall.ps1`: Run 값 지우기 더함(프로세스 끄기는 지금도 함).
- README: "설치하면 도우미가 저절로 켜지고 새 판도 저절로 받아요. 크롬이 처음 한 번 묻는 창에서 [허용]".

## 9. 위험 · 확인할 것
- **크롬이 ws://127.0.0.1을 https에서 막는지**: 루프백은 섞인 내용 예외라 열려야 한다 → 이 PC 실제 크롬에서 첫 단계로 확인(Phase 5). 막히면 설계를 다시 묻는다.
- **허용 창 글·설정 이름**: 크롬 판마다 다를 수 있다. 안내 글은 시안대로 두고 실제 이름이 다르면 사용자에게 보여 고친다.
- **백신**: 서명 없는 exe가 창구를 열고 스스로 파일을 바꾸면 백신이 의심할 수 있다(V3·알약). 실제 PC에서 본다. 막히면 백신 예외 안내를 README에 더한다.
- **창구 번호를 다른 프로그램이 씀**: 드묾. 기록 `E-DIRECT-PORT`로 알아본다.
- **한 PC 여러 윈도 계정**: 사용자마다 창구 모드가 하나씩 뜨려 하지만 번호는 하나라 먼저 켠 계정만 잡는다. 다른 계정 페이지는 같은 사용자 검사에서 닫힌다 → `no-helper`. 의원 PC는 보통 한 계정이다.
- **서명 열쇠 분실**: 새 공개 열쇠를 넣은 판을 손으로 한 번 더 설치해야 한다.
- **지금 의원**: 0.19.0을 한 번 손으로 설치해야 스스로 바뀐다(옛 도우미에는 기능이 없음).
- 이 PC(비트 있음)에서 실제 확인: 설치 → 크롬 허용 창 → 연결·비트 읽기 → 시험용 알림 파일로 새 판 바꾸기·되돌리기.

## 10. 시험
- Core: 손잡기·프레임·세션(가짜 Stream), 명령 표 새 열쇠, hello 세 칸, 알림 파일·판 비교·서명(시험 안에서 만든 열쇠)·zip 항목·실패 건너뛰기.
- Windows: 같은 사용자 검사(자기 연결은 통과), Run 값·호스트 등록 고치기(시험용 레지스트리 경로), 파일 바꾸기·되돌리기(임시 폴더, 가짜 exe), 창구 모드 끝까지(127.0.0.1 실제 연결로 hello·바쁨·Origin 거절).
- 웹: 관 고르기 표(확장·허용 네 상태·allowPrompt), 웹소켓 관(가짜 WebSocket)으로 조각·끊김·바쁨, hello 두 모양, 판 확인, 울타리 우회 시도, CSP 목록, middleware 통과, 알림 파일 모양·판, 연결 화면 상태별 글(시안 글).
