# 요구사항: 확장 없이 도우미와 바로 잇기 · 도우미 스스로 새 판 (helper-direct)

> 기능 ID: `helper-direct` · 형식: `### REQ-108nn: 제목` 아래 `- AC-108nn.n: Given/When/Then`. 시험 이름에 AC ID를 넣는다.
> 번호: REQ-10801~10812(모든 갈래에서 REQ-107xx·108xx는 비어 있다. 107은 다른 창 몫으로 비워 둔다).
> 시험 자료는 모두 지어낸 값이다. 실제 비트·실제 Supabase에 붙지 않는다. 화면은 PC 모양만 만든다.

## 배경 / 목표
- 사용자(2026-12-10): "지금은 확장이랑 도우미 다운받아야하잖아 그거 없이도 가능한가" → 설명(확장은 없앨 수 있음, 도우미는 비트를 읽으려면 남아야 함) 뒤 "도우미도 새로 새판으로 바뀌는건가" → 지금은 아님, 스스로 바뀌게 만들 수 있음 → "ㅇㅇ"(둘 다 만들기).
- 지금: 크롬 확장(`extension/`, 네이티브 메시징)이 사이트와 도우미 사이 말을 나른다(ADR-016). 도우미는 새 판이 나오면 사람이 다시 내려받아 설치한다.
- 목표: (1) 새로 설치하는 의원은 **도우미 하나만** 설치한다. 사이트가 PC 안의 도우미 창구(`ws://127.0.0.1:47613`)에 바로 말을 건다. 크롬은 처음 한 번 '이 기기의 다른 앱과 서비스 접근'을 묻는다. (2) 도우미는 **스스로 새 판을 받아 바뀐다**. 처음 한 번 설치한 뒤에는 사람이 손대지 않는다.
- 환자 자료 원칙은 그대로다: 비트 자료는 PC 안(도우미 → 127.0.0.1 → `lib/bridge` → Worker)에서만 오간다. 서버로 가는 것은 지금과 같다.
- 승인된 시안: `docs/mockups/helper-direct/index.html` + `notes.md`(승인 줄은 notes.md). 화면 글은 시안 글 그대로다.

## 이미 정한 것 (사용자 결정 또는 Claude 판단, 다시 묻지 않는다)
1. 확장을 깐 의원은 지금처럼 확장으로 이어진다(크롬에 확장이 보이면 확장 길). 확장이 없으면 바로 잇기 길이다. 확장 코드는 지우지 않는다 **(Claude 판단: 바꾸는 동안 멈추는 의원이 없게)**.
2. 지금 의원은 새 도우미(0.19.0)를 **마지막으로 한 번** 손으로 설치해야 한다. 옛 도우미에는 스스로 바뀌는 기능이 없다 **(사실)**.
3. 새 판 바꾸기는 조용히 한다(창·알림 없음). 웹 연결이 없고 도우미가 일하지 않을 때만 바꾼다 **(Claude 판단)**.
4. 새 판은 우리 열쇠로 서명한 것만 받는다. 도우미 안에 공개 열쇠를 넣고, 서명 열쇠는 GitHub 비밀값에만 둔다 **(Claude 판단: 의원 PC에 저절로 깔리는 프로그램이라)**.
5. 기술 선택(창구 번호·말 나르는 방식·새 판 알림 파일 위치)은 design.md를 따른다 **(사용자 "기술 선택은 알아서")**.

## 요구사항

### REQ-10801: 도우미 바로 잇기 창구
- AC-10801.1: Given 도우미가 창구 모드(`--serve`)로 켜졌을 때, When 창구를 연다, Then `127.0.0.1:47613`에서만 듣고 다른 주소(0.0.0.0·PC의 다른 IP)에서는 듣지 않는다
- AC-10801.2: Given 웹소켓 여는 요청이 왔을 때, When `Origin`이 `https://n-medi.vercel.app`·`https://seoseungkwanapp.vercel.app` 말고 다른 값이거나 없으면, Then 403으로 닫고 명령을 하나도 받지 않는다
- AC-10801.3: Given 웹소켓 여는 요청, When `Host`가 `127.0.0.1:47613`이 아니면, Then 403으로 닫는다(남의 이름으로 우회해 들어오기 막기)
- AC-10801.4: Given 연결해 온 프로그램, When 그 프로그램의 윈도 사용자가 도우미의 윈도 사용자와 다르면, Then 닫는다(한 PC 여러 계정)
- AC-10801.5: Given 이미 한 연결이 붙어 있을 때, When 두 번째 연결이 오면, Then 두 번째에 `{v,id:'',type:'error',code:'E-BRIDGE-BUSY'}`를 보내고 닫는다(확장과 같은 뜻)
- AC-10801.6: Given 붙은 연결, When 명령 봉투(`{v,id,cmd,args}`)가 오면, Then 네이티브 모드와 같은 명령 표·같은 검사·같은 답(result·chunk·end·progress·error)을 웹소켓 글 메시지 하나씩으로 보낸다
- AC-10801.7: Given 창구 모드, When `hello`를 받으면, Then 답 `data`는 정확히 `{helperVersion, protocol, link:'direct'}`다
- AC-10801.8: Given 창구 모드에서 `bit.input`이 아닌 명령(통계·비트 읽기 등)이 도는 중, When 웹 연결이 끊기면, Then 그 명령은 다음 답을 보내려 할 때 멈추고 연결 자리를 놓아 새 연결이 곧바로 붙는다(바쁨 아님). 도우미를 다시 켜지 않는다(확장 길에서 크롬이 도우미를 끄는 것과 같은 뜻, 검토에서 찾음 2026-12-10)

### REQ-10802: 도우미가 늘 켜져 있기
- AC-10802.1: Given 설치(`install.cmd`), When 끝나면, Then 윈도 시작 프로그램(HKCU Run `SeoseungkwanPrecheckHelper`)에 `"<설치 폴더>\PrecheckHelper.exe" --serve`가 있고 창구 모드 도우미가 켜져 있다
- AC-10802.2: Given 창구 모드 도우미가 이미 켜져 있을 때, When 하나 더 켜면, Then 뒤에 켠 것은 바로 끝난다(하나만)
- AC-10802.3: Given 창구 모드가 켜질 때, When 시작 프로그램 값이나 네이티브 호스트 등록이 없거나 다른 경로를 가리키면, Then 지금 설치 폴더로 다시 적는다
- AC-10802.4: Given 지우기(`uninstall.ps1`), When 끝나면, Then 시작 프로그램 값도 지워지고 창구 모드 도우미도 꺼진다

### REQ-10803: 비트 입력 중 끊겨도 끝까지 · 크롬 창 내리기
- AC-10803.1: Given 창구 모드에서 `bit.input`이 도는 중, When 웹 연결이 끊기면, Then 입력은 끝까지(최대 30분) 이어지고 답은 버린다
- AC-10803.2: Given 창구 모드 `bit.input`, When 첫 진행(progress)을 보내기 직전, Then 명령을 받던 때 맨 앞에 있던 창이 크롬(`chrome.exe`)이면 그 창을 내리고, 입력이 끝나면(성공·실패 모두) 다시 올린다. 맨 앞 창이 크롬이 아니면 아무 창도 건드리지 않는다

### REQ-10804: 웹 통로가 두 길 중 하나를 고르기
- AC-10804.1: Given 크롬에 우리 확장이 있을 때(`chrome.runtime` 있음), When 통로를 열면, Then 지금처럼 확장 길로 잇고 바로 잇기는 시도하지 않는다
- AC-10804.2: Given 확장이 없고 바로 잇기를 허락받은 화면, When 통로를 열면, Then `HELPER_URL`(`ws://127.0.0.1:47613`)로 웹소켓을 열고 확장 길과 같은 봉투·같은 답 처리(조각 순서·Worker로 넘기기·hello 검사)를 한다
- AC-10804.3: Given 바로 잇기, When 연결이 열리지 않으면(도우미 없음·꺼짐), Then 상태는 `no-helper`다
- AC-10804.4: Given 바로 잇기, When 열려 있던 연결이 끊기면, Then 기다리던 요청마다 `E-HELPER-MISSING`으로 끝내고 상태는 `disconnected`다(확장 길과 같음)
- AC-10804.5: Given 뒤에서 도는 화면(저절로 올리기·대시보드 비트 읽기·리비짓·구글 시트·청구 메모 등 연결 화면이 아닌 곳), When 크롬 허용 상태가 `granted`가 아니면(`prompt`·`denied`), Then 웹소켓을 열지 않고(크롬 묻는 창이 뜨지 않게) 상태는 `prompt`면 `no-helper`, `denied`면 `not-allowed`다. 크롬이 허용 이름을 모르면(옛 크롬) 연다
- AC-10804.6: Given 비트 PC 연결 화면, When 허용 상태가 `prompt`면, Then 웹소켓을 열어 크롬이 묻게 하고, 묻는 동안 상태는 `asking`이다. `denied`면 열지 않고 `not-allowed`다

### REQ-10805: 울타리 · 보안 머리
- AC-10805.1: Given `lib/bridge`, When `new WebSocket(…)`을 쓰면, Then 첫 인자가 `helperUrl.ts`의 상수 `HELPER_URL`일 때 `client.ts` 안에서만 lint가 통과하고, 다른 파일·다른 인자(글자·`'ws://'+…`·다른 이름·`globalThis.WebSocket`·`Reflect.construct` 등)는 막힌다
- AC-10805.2: Given 환자 자료 구역, When `fetch`·`XMLHttpRequest`·`EventSource`·`sendBeacon`·`importScripts`를 쓰면, Then 지금처럼 막힌다(바로 잇기는 이 울타리를 풀지 않는다)
- AC-10805.3: Given `HELPER_URL`, When 정의를 찾으면, Then `helperUrl.ts` 한 곳에만 있고 값은 `commands.json`의 `directUrl`(`ws://127.0.0.1:47613`)이다
- AC-10805.4: Given 모든 경로의 CSP, When `connect-src`를 보면, Then 지금 목록에 `ws://127.0.0.1:47613` 하나만 더해져 있다(별표·다른 번호 없음)

### REQ-10806: 판 확인
- AC-10806.1: Given 바로 잇기 hello(`link:'direct'`), When 판을 확인하면, Then 확장 판 확인(`MIN_EXTENSION`·`SHEET_EXTENSION`·`REVISIT_EXTENSION`)은 하지 않고 확장 판이 필요한 기능은 된다고 본다. 도우미 판 확인(`MIN_HELPER`·`LATEST_HELPER`·기능별 판)은 그대로다
- AC-10806.2: Given hello 답, When 확장 길이면 지금 네 칸, 바로 잇기면 세 칸(`helperVersion`·`protocol`·`link`) 말고 다른 모양이면, Then 거절한다
- AC-10806.3: Given `versions.ts`, When 보면, Then `AUTO_HELPER = '0.19.0'`(스스로 바뀌는 첫 판)이 있다

### REQ-10807: 비트 PC 연결 화면 (시안 그대로)
- AC-10807.1: Given 확장 없음(바로 잇기), When 연결 화면을 열면, Then 단계는 `크롬에서 허용` → `도우미 설치` → `연결` → `비트 자료 읽기` → `요양기관기호 확인` 다섯이고 글은 시안 그대로다
- AC-10807.2: Given 상태 `asking`, Then 1단계 칩 `확인 중`과 `주소창 아래에 뜬 크롬 창에서 [허용]을 눌러 주세요.`
- AC-10807.3: Given 상태 `not-allowed`, Then 1단계 `할 차례`, 시안의 다시 허용 안내 글과 [다시 확인]
- AC-10807.4: Given 허용됨 + `no-helper`, Then 1단계 `완료`, 2단계 `할 차례`, [도우미 내려받기]·설치 안내 글·[다시 확인]
- AC-10807.5: Given 바로 잇기 다 됨, Then 2단계 옆 글 `{판} · 새 판은 저절로 바뀌어요`, 도우미 판이 `LATEST_HELPER`보다 낮으면 옆 글은 `{판}`이고 위에 `도우미가 곧 저절로 새 판({LATEST_HELPER})으로 바뀌어요. 따로 할 일은 없어요.`(빨강 아님, 내려받기 단추 없음)
- AC-10807.6: Given 확장 길 + 도우미 판 < `AUTO_HELPER`, When '새 도우미가 있어요'가 보이면, Then 지금 글 끝에 `이번 판을 설치하면 다음부터는 저절로 바뀌어요.`가 붙는다
- AC-10807.7: Given 확장 길 + 도우미 판 ≥ `AUTO_HELPER`, Then 위에 `이제 크롬 확장 프로그램은 없어도 돼요. 지우면 크롬이 처음 한 번 [허용]을 물어요.`(빨강 아님)
- AC-10807.8: Given 확장 길, Then 단계·글은 지금 그대로다(확장 설치 단계 포함)

### REQ-10808: 새 판 알아보기
- AC-10808.1: Given 창구 모드, When 켜진 지 2분, 그 뒤 5분마다, 그리고 새 웹 연결의 hello 때 마지막 확인이 1분 넘었으면(2026-12-22 사용자 "올리자마자 바로 바뀌게해", 앞에는 6시간 · 1시간), Then `https://n-medi.vercel.app/helper-update/latest.json`을 읽는다
- AC-10808.2: Given 알림 파일, When 모양이 정확히 `{version, url, sha256, signature}`(판 `X.Y.Z`, url은 `https://github.com/seoseungkwan/seoseungkwanapp/releases/download/helper-vX.Y.Z/precheck-helper-X.Y.Z.zip`, sha256 소문자 64자, signature base64)가 아니면, Then 아무것도 하지 않는다
- AC-10808.3: Given 알림 파일 판, When 지금 판보다 높지 않으면, Then 아무것도 하지 않는다(옛 판으로 내려가지 않음)
- AC-10808.4: Given 읽기·받기, When 주소가 `https`가 아니거나 host가 `n-medi.vercel.app`·`github.com`·`objects.githubusercontent.com`·`release-assets.githubusercontent.com` 말고 다른 곳이면(넘겨주기 포함), Then 멈춘다. 넘겨주기는 5번까지, 알림 파일은 64KB·zip은 20MB까지다

### REQ-10809: 새 판 받기·검사
- AC-10809.1: Given 받은 zip, When SHA-256이 알림 파일 값과 다르면, Then 버린다
- AC-10809.2: Given 받은 zip, When 도우미 안의 공개 열쇠로 RSA-SHA256(PKCS#1 v1.5) 서명이 맞지 않으면, Then 버린다
- AC-10809.3: Given 받은 zip, When `app/` 아래 `.exe`·`.exe.config`·`.dll` 말고 다른 파일이 바뀔 파일로 들어 있거나, 경로에 `..`·절대 경로가 있거나, `app/PrecheckHelper.exe`가 없으면, Then 버린다
- AC-10809.4: Given 한 판이 검사에서 세 번 떨어지면, Then 그 판은 1시간 건너뛴다(5분마다 보므로 잠깐 끊긴 인터넷에 하루를 놓치지 않게). 실패는 기록(logs)에 오류 번호만 남기고, 알림 파일을 잇달아 같은 까닭으로 못 읽으면 처음 한 번만 남긴다

### REQ-10810: 새 판으로 바꾸기
- AC-10810.1: Given 검사를 지난 새 판, When 웹 연결이 있거나 도우미가 일하는 중(일 잠금 `Local\SeoseungkwanPrecheckHelper.Work`를 못 잡음)이면, Then 바꾸지 않고 1분 뒤 다시 본다
- AC-10810.2: Given 바꿀 때, Then 창구를 닫고 → 설치 폴더의 바뀔 파일을 `*.old`로 이름 바꾸고 → 새 파일을 넣고 → 새 도우미를 `--serve --after-update <옛 판>`으로 켜고 → 새 도우미가 30초 안에 '준비됨' 신호를 주면 옛 도우미가 끝난다. 새 도우미는 `*.old`를 지운다
- AC-10810.3: Given 바꾸는 중 하나라도 실패하거나 30초 안에 신호가 없으면, Then 새 도우미를 끄고 `*.old`를 되돌리고 창구를 다시 열고 그 판은 24시간 건너뛴다
- AC-10810.4: Given 바꾸기, Then `data\`·`logs\`·설치 폴더 밖은 건드리지 않는다

### REQ-10811: 판 내기 · 알림 파일
- AC-10811.1: Given `helper-v*` 태그 빌드, When zip을 만들면, Then 비밀값 `HELPER_SIGN_KEY`로 서명한 `precheck-helper-X.Y.Z.zip.sig`와 알림 파일 내용 `precheck-helper-latest.json`도 릴리스에 붙인다. 비밀값이 없으면 빌드가 실패한다
- AC-10811.2: Given 사이트의 `public/helper-update/latest.json`, When 시험하면, Then 판이 `LATEST_HELPER`와 같고 모양이 AC-10808.2와 같다
- AC-10811.3: Given `/helper-update/latest.json`, When 로그인하지 않은 요청이면, Then middleware가 로그인으로 돌리지 않고 파일을 준다
- AC-10811.4: Given 도우미 zip, When 풀면, Then `install.cmd`·`install.ps1`·`uninstall.ps1`·`host-manifest.json`·`README.md`·`app\`(exe·config·dll)이 지금처럼 있다

### REQ-10812: 기록
- AC-10812.1: Given `docs/ADR.md`, Then ADR-072(바로 잇기·스스로 새 판, ADR-016 '버린 대안: 열린 포트'와 ADR-020 'CSP는 바꾸지 않는다'를 바꿈)이 있고 CLAUDE.md 기술 스택·울타리 줄이 바로 잇기를 말한다

### REQ-10813: 확장만 보던 남은 자리 (만들다 찾음, 2026-12-10)
- AC-10813.1: Given 확장 없음 + 크롬 허용 `granted`, When 대시보드 비트 숫자 읽기(`BitDashboard`)가 돌면, Then 바로 잇기로 읽는다. 허용이 `granted`가 아니면 지금 확장 없을 때처럼 연결 안내를 보이고 크롬 묻는 창을 띄우지 않는다
- AC-10813.2: Given 확장 없음 + 허용 `granted`·`unknown`, When 청구 화면이 열리면, Then 청구 Worker 통로(`openClaimChannel`)를 만들어 바로 잇기로 불러온다. 허용이 `prompt`·`denied`이거나 Worker가 없으면(휴대폰 등) 지금처럼 통로 없음이다
- AC-10813.3: Given 확장 없음, When 대시보드 연결 안내(`ConnectSteps`)가 보이면, Then 단계 이름은 비트 PC 연결 화면 바로 잇기 다섯 단계(`크롬에서 허용`·`도우미 설치`·`연결`·`비트 자료 읽기`·`요양기관기호 확인`)다. 확장이 있으면 지금 그대로다
- AC-10813.4: Given 수납일지 원격 보기 안내(`RemoteView`), Then `more` 글은 `이 PC에 비트가 깔려 있으면 도우미를 깔고 연결해서 장부를 볼 수 있어요.`다(확장 말 뺌, 시안 밖 글 — 기본값)
- AC-10813.5: Given 확장 없음 + 청구 화면, When 통로 상태가 `not-allowed`(크롬이 막음)면, Then 다른 까닭처럼 비트 PC 연결 화면(`/claim/setup?from=claim&why=not-allowed`)으로 옮기고 띠 까닭 글은 `크롬이 도우미 연결을 막아 두었어요`다(시안 밖 글 — 기본값)

## 범위 밖
- 확장 코드 지우기, 웹스토어 내리기(나중에 사용자가 말하면)
- 엣지 시험(크롬만 확인)
- 알림 영역 아이콘·도우미 화면
- ERP 마감일지 도우미(웹앱과 별개)
- 사이트 주소가 바뀔 때 알림 파일 주소 옮기기(그때 새 판으로)
