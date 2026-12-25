import { dirname } from 'path'
import { fileURLToPath } from 'url'
import { FlatCompat } from '@eslint/eslintrc'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

const compat = new FlatCompat({
  baseDirectory: __dirname,
})

const PATIENT_ZONE_MESSAGE =
  '환자 자료 구역(lib/parsers·lib/analytics·lib/payload·lib/precheck·lib/patients·lib/sunap·lib/calendar·lib/bridge·workers)은 네트워크를 쓸 수 없다'
const CONSOLE_MESSAGE = '환자 자료 구역은 console을 쓸 수 없다(환자 자료가 로그에 남는다)'
const IMPORT_MESSAGE = '환자 자료 구역은 React·Next·services·supabase·lib/auth를 import할 수 없다'
// 저장은 lib/storage가 검사한 달 숫자(MonthPayload)만 한다. 환자 줄이 저장소로 새지 않게
const STORAGE_MESSAGE = '환자 자료 구역은 브라우저 저장소를 쓸 수 없다'
const NETWORK = ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'importScripts']
const STORAGE = ['indexedDB', 'localStorage', 'sessionStorage']
// 동적 import()용. 아래 no-restricted-imports group과 같은 목록이다
const BLOCKED_IMPORT = /^(react|react-dom|next)(\/|$)|^@supabase\/|(^|\/)(services|supabase|auth)(\/|$)/
const STORAGE_IMPORT = /(^|\/)storage(\/|$)/
// 통로 코드(lib/bridge, ADR-020·AC-004.1): 창 사이 통신 금지, 확장에는 extensionId.ts의 EXTENSION_ID로만 말한다
const WINDOW_MESSAGE = '통로 코드는 창 사이 통신(postMessage·BroadcastChannel·parent·top·opener)을 쓸 수 없다'
const WINDOW_OBJECT_MESSAGE =
  '통로 코드는 창·문서 객체(window·self·globalThis·frames·document)와 eval·Function·Reflect를 쓸 수 없다(창 사이 통신·규칙 우회를 막는다)'
const EXTENSION_ID_MESSAGE = '통로 코드는 확장에 extensionId.ts의 EXTENSION_ID로만 말한다(chrome.runtime.connect(EXTENSION_ID))'
// 바로 잇기(spec helper-direct AC-10805.1, ADR-072): 도우미 창구에는 client.ts의 new WebSocket(HELPER_URL) 한 곳으로만 말한다
const HELPER_URL_MESSAGE =
  '통로 코드는 도우미 창구에 client.ts의 new WebSocket(HELPER_URL) 한 곳으로만 말한다(HELPER_URL은 helperUrl.ts에서만 만들고 같은 이름으로만 가져온다)'
// 도우미는 둘이다: 비트 도우미(client.ts · HELPER_URL)와 의사랑 도우미(uisClient.ts · UIS_HELPER_URL, spec uis-helper AC-18107.1). 이름 → 만드는 파일
const HELPER_URLS = { HELPER_URL: 'helperUrl', UIS_HELPER_URL: 'uisUrl' }
// 허용하는 한 자리: 부르는 이름이 WebSocket이고 인자가 정확히 하나, 그 인자가 그 파일의 주소 이름
const openHelper = (name) =>
  `NewExpression[callee.type='Identifier'][callee.name='WebSocket'][arguments.length=1][arguments.0.type='Identifier'][arguments.0.name='${name}']`
const WINDOW_OBJECTS = ['window', 'self', 'globalThis', 'frames', 'document']
// 전역 객체를 꺼내거나(Function('return this')) 이름을 글자로 받아 꺼내는(Reflect.get) 길
const ESCAPE_GLOBALS = ['eval', 'Function', 'Reflect']
const CROSS_WINDOW = ['postMessage', 'BroadcastChannel', 'parent', 'top', 'opener']
const CONNECT = '/^(connect|sendMessage)$/'
// client.ts는 lib/bridge 밖에서 import할 수 없다. 화면은 workerSink.ts만 쓴다(AC-004.11)
const CLIENT_MESSAGE =
  'lib/bridge/client.ts · uisClient.ts는 lib/bridge 밖에서 import할 수 없다. 화면은 lib/bridge/workerSink.ts의 connectScreenBridge(비트) · uisDoor.ts(의사랑)를 쓴다'
const CLIENT_IMPORT = {
  group: ['client', 'uisClient'].flatMap((name) => [`@/lib/bridge/${name}`, `@/lib/bridge/${name}.*`, `**/bridge/${name}`, `**/bridge/${name}.*`]),
  message: CLIENT_MESSAGE,
}
const CLIENT_IMPORT_SYNTAX = { selector: 'ImportExpression[source.value=/(^|\\/)bridge\\/(client|uisClient)(\\.[a-z]+)?$/]', message: CLIENT_MESSAGE }
// 크롬 확장(AC-003.4): 도우미 답(환자 자료)이 확장 안에 남거나 로그·네트워크로 새지 않게
const EXTENSION_STORAGE_MESSAGE = '크롬 확장은 chrome.storage·브라우저 저장소를 쓸 수 없다(도우미 답이 확장 안에 남는다)'
const EXTENSION_NETWORK_MESSAGE = '크롬 확장은 네트워크를 쓸 수 없다(도우미 답은 그 웹 연결로만 간다)'
const EXTENSION_CONSOLE_MESSAGE = '크롬 확장은 console을 쓸 수 없다(도우미 답이 로그에 남는다)'
// 통계 저장(AC-507.3): 검사한 저장 모양만 다룬다. 환자 줄을 읽거나 만드는 코드를 부르지 못한다
const STATS_STORAGE_IMPORT_MESSAGE =
  '통계 저장(lib/storage/stats.ts)은 lib/parsers·lib/bridge·workers를 import할 수 없고, lib/analytics는 dates·coverage만 쓴다'
const STATS_STORAGE_BROWSER_MESSAGE = '통계 저장(lib/storage/stats.ts)은 브라우저 저장소를 쓸 수 없다'
const STATS_STORAGE_CONSOLE_MESSAGE = '통계 저장(lib/storage/stats.ts)은 console을 쓸 수 없다'
// 빼는 경로를 glob으로 쓰면 lib/analytics 자체를 막을 때 dates·coverage까지 막혀 정규식으로 쓴다
const STATS_STORAGE_BLOCKED = /(^|\/)(parsers|bridge|workers)(\/|$)|(^|\/)analytics(\/(?!(dates|coverage)$)|$)/
// 환자 화면(REQ-601): 오류 보고 패키지는 화면 글·오류 내용을 밖으로 보낸다. 환자 줄이 실려 나가지 않게
const ERROR_REPORT_MESSAGE = '환자 화면(components/patients·app/(app)/patients)은 오류 보고 패키지(@sentry·@vercel/analytics·@vercel/speed-insights)를 쓸 수 없다'
const ERROR_REPORT_IMPORT = {
  group: ['@sentry/*', '@vercel/analytics', '@vercel/analytics/*', '@vercel/speed-insights', '@vercel/speed-insights/*'],
  message: ERROR_REPORT_MESSAGE,
}
const ERROR_REPORT_SYNTAX = {
  selector: 'ImportExpression[source.value=/^@sentry\\/|^@vercel\\/(analytics|speed-insights)(\\/|$)/]',
  message: ERROR_REPORT_MESSAGE,
}
// 환자 줄을 그리는 화면(components/patients/rows): JSX·React는 되고, 받은 줄을 밖·저장소·로그로 보내지 못한다
const PATIENT_ROWS_MESSAGE = '환자 줄 화면(components/patients/rows)은 네트워크를 쓸 수 없다(줄은 props로만 받는다)'
const PATIENT_ROWS_CONSOLE_MESSAGE = '환자 줄 화면은 console을 쓸 수 없다(환자 자료가 로그에 남는다)'
const PATIENT_ROWS_STORAGE_MESSAGE = '환자 줄 화면은 브라우저 저장소·lib/storage를 쓸 수 없다'
const PATIENT_ROWS_IMPORT_MESSAGE = '환자 줄 화면은 supabase·lib/auth를 import할 수 없다(줄은 props로만 받는다)'
// 동적 import()용. 아래 patientRowsRules의 no-restricted-imports group과 같은 목록이다(React·Next는 된다)
const PATIENT_ROWS_BLOCKED_IMPORT = /^@supabase\/|(^|\/)(supabase|auth)(\/|$)/

// 환자 자료 구역 규칙(시험 파일도 같은 규칙 아래). node:*(시험이 가짜 파일 읽기)는 막지 않는다.
// 같은 규칙 이름은 뒤 설정이 앞 설정을 통째로 덮으므로, 구역마다 이 함수로 목록 전체를 만든다.
// opensHelper(lib/bridge/client.ts만): 전역 WebSocket 금지 대신 bridgeSyntax가 new WebSocket(HELPER_URL) 한 자리만 열어 둔다
function patientZoneRules({ bridge = false, declaresExtensionId = false, declaresHelperUrl = null, opensHelper = null } = {}) {
  const network = opensHelper ? NETWORK.filter((name) => name !== 'WebSocket') : NETWORK
  return {
    'no-restricted-imports': [
      'error',
      {
        patterns: [
          {
            group: [
              'react',
              'react-dom',
              'react/*',
              'react-dom/*',
              'next',
              'next/*',
              '@/services/*',
              '@/lib/supabase/*',
              '@supabase/*',
              '@/lib/auth',
              '@/lib/auth/*',
              '**/services',
              '**/services/**',
              '**/supabase',
              '**/supabase/**',
              '**/auth',
              '**/auth/**',
            ],
            message: IMPORT_MESSAGE,
          },
          {
            group: ['@/lib/storage', '@/lib/storage/*', '**/storage', '**/storage/**'],
            message: STORAGE_MESSAGE,
          },
          // 통로 안에서만 client.ts를 쓴다
          ...(bridge ? [] : [CLIENT_IMPORT]),
        ],
      },
    ],
    // no-restricted-imports는 동적 import()를 검사하지 않는다. .tsx의 JSX는 import 줄 없이 react/jsx-runtime을 불러온다
    'no-restricted-syntax': [
      'error',
      { selector: `ImportExpression[source.value=${BLOCKED_IMPORT}]`, message: IMPORT_MESSAGE },
      { selector: `ImportExpression[source.value=${STORAGE_IMPORT}]`, message: STORAGE_MESSAGE },
      {
        selector: "ImportExpression[source.type!='Literal']",
        message: '환자 자료 구역의 동적 import()는 글자로 고정한 경로만 쓴다',
      },
      { selector: 'JSXElement, JSXFragment', message: '환자 자료 구역은 JSX(React)를 쓸 수 없다' },
      ...(bridge ? bridgeSyntax({ declaresExtensionId, declaresHelperUrl, opensHelper }) : [CLIENT_IMPORT_SYNTAX]),
    ],
    'no-restricted-globals': [
      'error',
      ...network.map((name) => ({ name, message: PATIENT_ZONE_MESSAGE })),
      ...STORAGE.map((name) => ({ name, message: STORAGE_MESSAGE })),
      // no-console은 console.x만 잡는다. const c = console 같은 우회를 막는다
      { name: 'console', message: CONSOLE_MESSAGE },
      ...(bridge
        ? [
            ...CROSS_WINDOW.map((name) => ({ name, message: WINDOW_MESSAGE })),
            ...[...WINDOW_OBJECTS, ...ESCAPE_GLOBALS].map((name) => ({ name, message: WINDOW_OBJECT_MESSAGE })),
          ]
        : []),
    ],
    // window·self·globalThis·navigator 등 어느 객체를 거쳐도 막는다
    'no-restricted-properties': [
      'error',
      ...[...NETWORK, 'sendBeacon'].map((property) => ({ property, message: PATIENT_ZONE_MESSAGE })),
      ...STORAGE.map((property) => ({ property, message: STORAGE_MESSAGE })),
      { property: 'console', message: CONSOLE_MESSAGE },
      // worker.postMessage·MessagePort.postMessage는 된다. 막는 것은 창 객체의 것뿐이다
      ...(bridge
        ? [
            { property: 'BroadcastChannel', message: WINDOW_MESSAGE },
            // 문서에서 창으로 가는 길(document.defaultView·el.ownerDocument.defaultView)
            { property: 'defaultView', message: WINDOW_OBJECT_MESSAGE },
            ...WINDOW_OBJECTS.flatMap((object) =>
              ['postMessage', 'parent', 'top', 'opener'].map((property) => ({ object, property, message: WINDOW_MESSAGE })),
            ),
          ]
        : []),
    ],
    'no-console': 'error',
  }
}

// 청구 화면 폴더(AC-013.7, design.md 5절 '오류 수집 없음'): 오류 보고 패키지가 환자 글자를 밖으로 내보내지 못하게 한다. 오류 카드는 번호만 보인다
const REPORTER_MESSAGE = '청구 화면은 오류 보고 패키지(@sentry·@vercel/analytics·@vercel/speed-insights)를 import할 수 없다(환자 자료가 밖으로 나간다)'
const REPORTER_IMPORT = {
  group: ['@sentry/*', '@vercel/analytics', '@vercel/analytics/*', '@vercel/speed-insights', '@vercel/speed-insights/*'],
  message: REPORTER_MESSAGE,
}
const REPORTER_SYNTAX = { selector: 'ImportExpression[source.value=/^(@sentry\\/|@vercel\\/(analytics|speed-insights)(\\/|$))/]', message: REPORTER_MESSAGE }
const CLAIM_STORAGE_MESSAGE = '청구 화면은 브라우저 저장소를 쓸 수 없다(환자 글자가 남는다). 작업 저장은 도우미 store.save뿐이다'
const claimStorageGlobals = (message) => STORAGE.map((name) => ({ name, message }))
const claimStorageProperties = (message) => STORAGE.map((property) => ({ property, message }))

// 청구 화면 폴더 전체. 같은 규칙 이름은 뒤 설정이 덮으므로 아래 줄 화면 설정에도 같은 것을 넣었다
// memo = 저절로 점검의 기록 파일 하나(specs/claim-morning AC-20707.1): 날짜 · 수 · 표시만 적는 localStorage 한 칸을 연다
function claimScreenRules({ memo = false } = {}) {
  const shut = (rules) => rules.filter(({ name, property }) => !memo || (name ?? property) !== 'localStorage')
  return {
    'no-restricted-imports': ['error', { patterns: [CLIENT_IMPORT, REPORTER_IMPORT] }],
    'no-restricted-syntax': ['error', CLIENT_IMPORT_SYNTAX, REPORTER_SYNTAX],
    'no-restricted-globals': ['error', ...shut(claimStorageGlobals(CLAIM_STORAGE_MESSAGE))],
    'no-restricted-properties': ['error', ...shut(claimStorageProperties(CLAIM_STORAGE_MESSAGE))],
  }
}

// 환자 줄 화면 components/claim/rows(AC-013.7, ADR-020): JSX는 되지만 네트워크·console·브라우저 저장소·supabase·storage·auth는 안 된다. 줄은 props로만 받는다
const ROWS_NETWORK_MESSAGE = '환자 줄 화면은 네트워크를 쓸 수 없다'
const ROWS_CONSOLE_MESSAGE = '환자 줄 화면은 console을 쓸 수 없다(환자 자료가 로그에 남는다)'
const ROWS_STORAGE_MESSAGE = '환자 줄 화면은 브라우저 저장소를 쓸 수 없다'
const ROWS_IMPORT_MESSAGE = '환자 줄 화면은 supabase·services·lib/storage·lib/auth를 import할 수 없다. 줄은 props로만 받는다'
const ROWS_BLOCKED_IMPORT = /^@supabase\/|(^|\/)(services|supabase|auth|storage)(\/|$)/
function claimRowsRules() {
  return {
    'no-restricted-imports': [
      'error',
      {
        patterns: [
          CLIENT_IMPORT,
          REPORTER_IMPORT,
          {
            group: [
              '@/services/*',
              '@/lib/supabase/*',
              '@supabase/*',
              '@/lib/auth',
              '@/lib/auth/*',
              '@/lib/storage',
              '@/lib/storage/*',
              '**/services',
              '**/services/**',
              '**/supabase',
              '**/supabase/**',
              '**/auth',
              '**/auth/**',
              '**/storage',
              '**/storage/**',
            ],
            message: ROWS_IMPORT_MESSAGE,
          },
        ],
      },
    ],
    'no-restricted-syntax': [
      'error',
      CLIENT_IMPORT_SYNTAX,
      REPORTER_SYNTAX,
      { selector: `ImportExpression[source.value=${ROWS_BLOCKED_IMPORT}]`, message: ROWS_IMPORT_MESSAGE },
      { selector: "ImportExpression[source.type!='Literal']", message: '환자 줄 화면의 동적 import()는 글자로 고정한 경로만 쓴다' },
    ],
    'no-restricted-globals': [
      'error',
      ...NETWORK.map((name) => ({ name, message: ROWS_NETWORK_MESSAGE })),
      ...claimStorageGlobals(ROWS_STORAGE_MESSAGE),
      { name: 'console', message: ROWS_CONSOLE_MESSAGE },
    ],
    'no-restricted-properties': [
      'error',
      ...[...NETWORK, 'sendBeacon'].map((property) => ({ property, message: ROWS_NETWORK_MESSAGE })),
      ...claimStorageProperties(ROWS_STORAGE_MESSAGE),
      { property: 'console', message: ROWS_CONSOLE_MESSAGE },
    ],
    'no-console': 'error',
  }
}

// 환자 줄 화면(components/patients/rows, AC-601.2). 같은 규칙 이름은 뒤 설정이 앞 설정을 통째로 덮으므로
// 전역 블록의 client.ts 금지(CLIENT_IMPORT)와 환자 화면의 오류 보고 패키지 금지도 여기 다시 넣는다
function patientRowsRules() {
  return {
    'no-restricted-imports': [
      'error',
      {
        patterns: [
          {
            group: [
              '@supabase/*',
              '@/lib/supabase',
              '@/lib/supabase/*',
              '@/lib/auth',
              '@/lib/auth/*',
              '**/supabase',
              '**/supabase/**',
              '**/auth',
              '**/auth/**',
            ],
            message: PATIENT_ROWS_IMPORT_MESSAGE,
          },
          { group: ['@/lib/storage', '@/lib/storage/*', '**/storage', '**/storage/**'], message: PATIENT_ROWS_STORAGE_MESSAGE },
          ERROR_REPORT_IMPORT,
          CLIENT_IMPORT,
        ],
      },
    ],
    // no-restricted-imports는 동적 import()를 검사하지 않는다
    'no-restricted-syntax': [
      'error',
      { selector: `ImportExpression[source.value=${PATIENT_ROWS_BLOCKED_IMPORT}]`, message: PATIENT_ROWS_IMPORT_MESSAGE },
      { selector: `ImportExpression[source.value=${STORAGE_IMPORT}]`, message: PATIENT_ROWS_STORAGE_MESSAGE },
      {
        selector: "ImportExpression[source.type!='Literal']",
        message: '환자 줄 화면의 동적 import()는 글자로 고정한 경로만 쓴다',
      },
      ERROR_REPORT_SYNTAX,
      CLIENT_IMPORT_SYNTAX,
    ],
    'no-restricted-globals': [
      'error',
      ...NETWORK.map((name) => ({ name, message: PATIENT_ROWS_MESSAGE })),
      ...STORAGE.map((name) => ({ name, message: PATIENT_ROWS_STORAGE_MESSAGE })),
      { name: 'console', message: PATIENT_ROWS_CONSOLE_MESSAGE },
    ],
    // window·self·globalThis·navigator 등 어느 객체를 거쳐도 막는다
    'no-restricted-properties': [
      'error',
      ...[...NETWORK, 'sendBeacon'].map((property) => ({ property, message: PATIENT_ROWS_MESSAGE })),
      ...STORAGE.map((property) => ({ property, message: PATIENT_ROWS_STORAGE_MESSAGE })),
      { property: 'console', message: PATIENT_ROWS_CONSOLE_MESSAGE },
    ],
    'no-console': 'error',
  }
}

// 수납일지 장부 줄 화면(components/sunap/rows, spec sunap-ilji AC-4905.8): 환자 줄 화면 규칙 전부 + 비트 통로(lib/bridge 전체)·workers import 금지.
// 줄(이름·차트번호·고친 칸)은 props로만 받고 고친 값은 콜백으로만 넘긴다. 안내 글이 이 폴더를 말하게 네트워크·console·저장소 글은 바꿔 넣는다
const SUNAP_ROWS_WHERE = '수납일지 장부 줄 화면(components/sunap/rows)'
// 예약표 그리기 부품(components/calendar/rows, spec clinic-calendar AC-5905.11): 시간 표·비트 예약 칸·고르기 목록·폰 목록. 수납일지 장부 줄과 같은 울타리.
// 예약 줄(이름·차트번호)·비트 찾기 결과·비트 예약 칸은 props로만 받고 누름은 콜백으로만 넘긴다
const CALENDAR_ROWS_WHERE = '예약표 그리기 부품(components/calendar/rows)'
// 처음 질문 붙여 넣기 칸(components/settings/firstRun/paste, spec clinic-profile AC-6614.2·design.md 16절): 붙인 예전 메모(환자 이름이 섞일 수 있다)가 닿는 유일한 곳.
// 글은 그 칸의 상태에만 두고 readMemo 결과만 콜백으로 올린다. 수납일지 장부 줄과 같은 울타리
const FIRST_RUN_PASTE_WHERE = '처음 질문 붙여 넣기 칸(components/settings/firstRun/paste)'
// 환자 줄 화면 규칙 전부 + 비트 통로(lib/bridge 전체)·workers import 금지. where = 안내 글이 말하는 폴더
function fencedRowsRules(where) {
  const bridgeMessage = `${where}은 비트 통로(lib/bridge)·workers를 import할 수 없다(줄은 props로만 받는다)`
  const bridgeImport = {
    group: ['@/lib/bridge', '@/lib/bridge/*', '@/workers', '@/workers/*', '**/bridge', '**/bridge/**', '**/workers', '**/workers/**'],
    message: bridgeMessage,
  }
  const bridgeSyntax = { selector: 'ImportExpression[source.value=/(^|\\/)(bridge|workers)(\\/|$)/]', message: bridgeMessage }
  const name = (message) => message.replace('환자 줄 화면(components/patients/rows)', where).replace('환자 줄 화면', where)
  const renamed = (entries) => entries.map((entry) => (typeof entry === 'object' && entry.message ? { ...entry, message: name(entry.message) } : entry))
  const rules = patientRowsRules()
  const [, imports] = rules['no-restricted-imports']
  return {
    ...rules,
    'no-restricted-imports': ['error', { patterns: [...renamed(imports.patterns), bridgeImport] }],
    'no-restricted-syntax': ['error', ...renamed(rules['no-restricted-syntax'].slice(1)), bridgeSyntax],
    'no-restricted-globals': ['error', ...renamed(rules['no-restricted-globals'].slice(1))],
    'no-restricted-properties': ['error', ...renamed(rules['no-restricted-properties'].slice(1))],
  }
}
const sunapRowsRules = () => fencedRowsRules(SUNAP_ROWS_WHERE)
const calendarRowsRules = () => fencedRowsRules(CALENDAR_ROWS_WHERE)
const firstRunPasteRules = () => fencedRowsRules(FIRST_RUN_PASTE_WHERE)
// 구글 캘린더 설정 줄 화면(components/gcalSettings/**/rows, spec google-link AC-8524.3): 가져오기 미리 보기 줄(구글 제목 원문 = 환자 이름) 등.
// 예약표 그리기 부품과 같은 울타리 — 줄은 props로만 받고 고른 값은 콜백으로만 넘긴다
const GCAL_SETTINGS_ROWS_WHERE = '구글 캘린더 설정 줄 화면(components/gcalSettings/**/rows)'
const gcalSettingsRowsRules = () => fencedRowsRules(GCAL_SETTINGS_ROWS_WHERE)
// 카톡알림 환자 줄 화면(components/kakao/rows, spec kakao-alimtalk AC-11320.1): 보낼 카톡 · 보낸 기록 줄(이름·차트번호·가린 번호).
// 예약표 그리기 부품과 같은 울타리 — 줄은 props로만 받고 누름은 콜백으로만 넘긴다
const KAKAO_ROWS_WHERE = '카톡알림 환자 줄 화면(components/kakao/rows)'
const kakaoRowsRules = () => fencedRowsRules(KAKAO_ROWS_WHERE)

// 예약 맞춤 엔진(src/lib/gcal, spec google-link AC-8524.3·ADR-053): 구글 부르기(fetch)는 client.ts 한 곳뿐이고, 어디서든 console·브라우저 저장소를 쓸 수 없다
// (예약 줄의 환자 이름·비밀 글자가 로그·저장소에 남는다). 저장 함수(lib/storage)·예약 판단(lib/calendar)은 부른다.
// 같은 규칙 이름은 맨 위 블록을 덮으므로 client.ts import 금지(CLIENT_IMPORT)를 다시 넣는다
const GCAL_NETWORK_MESSAGE = '예약 맞춤(lib/gcal)은 client.ts 밖에서 네트워크를 쓸 수 없다(구글 부르기는 lib/gcal/client.ts의 gcalCall 하나)'
const GCAL_CLIENT_NETWORK_MESSAGE = 'lib/gcal/client.ts는 fetch만 쓴다(XMLHttpRequest·WebSocket·EventSource·sendBeacon은 쓸 수 없다)'
const GCAL_CONSOLE_MESSAGE = '예약 맞춤(lib/gcal)은 console을 쓸 수 없다(환자 이름·비밀 글자가 로그에 남는다)'
const GCAL_STORAGE_MESSAGE = '예약 맞춤(lib/gcal)은 브라우저 저장소를 쓸 수 없다(환자 이름·비밀 글자가 남는다)'
function gcalRules({ client = false } = {}) {
  const network = client ? NETWORK.filter((name) => name !== 'fetch') : NETWORK
  const message = client ? GCAL_CLIENT_NETWORK_MESSAGE : GCAL_NETWORK_MESSAGE
  return {
    'no-restricted-imports': ['error', { patterns: [CLIENT_IMPORT] }],
    'no-restricted-syntax': ['error', CLIENT_IMPORT_SYNTAX],
    'no-restricted-globals': [
      'error',
      ...network.map((name) => ({ name, message })),
      ...STORAGE.map((name) => ({ name, message: GCAL_STORAGE_MESSAGE })),
      { name: 'console', message: GCAL_CONSOLE_MESSAGE },
    ],
    'no-restricted-properties': [
      'error',
      ...[...network, 'sendBeacon'].map((property) => ({ property, message })),
      ...STORAGE.map((property) => ({ property, message: GCAL_STORAGE_MESSAGE })),
      { property: 'console', message: GCAL_CONSOLE_MESSAGE },
    ],
    'no-console': 'error',
  }
}


// 통로 코드만: 확장에 말을 거는 곳(connect·sendMessage)은 첫 인자가 EXTENSION_ID일 때만. 주입받은 runtime도 같다.
// 도우미 창구 웹소켓은 client.ts의 new WebSocket(HELPER_URL) 한 자리만(AC-10805.1). 그 밖의 WebSocket 이름 쓰기(값으로 꺼내기·가리기·
// 다른 인자·Reflect.construct)와 HELPER_URL 이름에 다른 값 담기는 막는다. globalThis.WebSocket 등은 no-restricted-properties·globals가 막는다
function bridgeSyntax({ declaresExtensionId, declaresHelperUrl, opensHelper }) {
  return [
    ...(opensHelper
      ? [
          { selector: `Identifier[name='WebSocket']:not(${openHelper(opensHelper)} > Identifier.callee)`, message: HELPER_URL_MESSAGE },
          // client.ts 안의 HELPER_URL(uisClient.ts는 UIS_HELPER_URL)은 가져오기와 그 한 자리에만(그림자 변수·구조 분해·catch·다시 담기를 막는다)
          {
            selector: `Identifier[name='${opensHelper}']:not(ImportSpecifier > Identifier):not(${openHelper(opensHelper)} > Identifier.arguments)`,
            message: HELPER_URL_MESSAGE,
          },
        ]
      : [{ selector: "Identifier[name='WebSocket']", message: HELPER_URL_MESSAGE }]),
    ...Object.entries(HELPER_URLS).flatMap(([name, file]) => [
      ...(declaresHelperUrl === name ? [] : [{ selector: `VariableDeclarator[id.name='${name}']`, message: HELPER_URL_MESSAGE }]),
      {
        selector: `ImportDeclaration[source.value!=/^(\\.\\/|@\\/lib\\/bridge\\/)${file}$/] > ImportSpecifier[local.name='${name}']`,
        message: HELPER_URL_MESSAGE,
      },
      { selector: `ImportSpecifier[local.name='${name}'][imported.name!='${name}']`, message: HELPER_URL_MESSAGE },
      { selector: `ImportSpecifier[imported.name='${name}'][local.name!='${name}']`, message: HELPER_URL_MESSAGE },
      { selector: `:function > Identifier.params[name='${name}']`, message: HELPER_URL_MESSAGE },
      { selector: `:function > AssignmentPattern.params > Identifier.left[name='${name}']`, message: HELPER_URL_MESSAGE },
    ]),
    { selector: `CallExpression[callee.property.name=${CONNECT}]:not([arguments.0.name='EXTENSION_ID'])`, message: EXTENSION_ID_MESSAGE },
    { selector: `CallExpression[callee.name=${CONNECT}]:not([arguments.0.name='EXTENSION_ID'])`, message: EXTENSION_ID_MESSAGE },
    // connect·sendMessage는 그 자리에서 부르기만 한다. 값으로 꺼내(const c = runtime.connect·Reflect.apply(runtime.connect, …)·
    // runtime.connect.call(…)) 다른 이름으로 부르지 못한다. 확장이 있는지 보는 typeof만 된다
    {
      selector: `MemberExpression[property.name=${CONNECT}]:not(CallExpression > MemberExpression.callee):not(UnaryExpression[operator='typeof'] > MemberExpression)`,
      message: EXTENSION_ID_MESSAGE,
    },
    // 꺼내 쓰기: const { connect: c } = runtime · const { 'connect': c } · const { [k]: c }
    { selector: `ObjectPattern > Property[key.name=${CONNECT}]`, message: EXTENSION_ID_MESSAGE },
    { selector: 'ObjectPattern > Property[computed=true]', message: EXTENSION_ID_MESSAGE },
    // 이름을 글자로 쓰는 길(runtime['connect']·Reflect.get(runtime, 'connect')·`sendMessage`)
    { selector: `Literal[value=${CONNECT}]`, message: EXTENSION_ID_MESSAGE },
    { selector: `TemplateElement[value.cooked=${CONNECT}]`, message: EXTENSION_ID_MESSAGE },
    // runtime[k](…)처럼 글자로 고정하지 않은 이름으로 부르지 못한다
    { selector: "CallExpression[callee.computed=true][callee.property.type!='Literal']", message: EXTENSION_ID_MESSAGE },
    // EXTENSION_ID라는 이름에 다른 값을 담지 못한다: extensionId.ts에서 만들고, 그 파일에서 같은 이름으로만 가져온다
    ...(declaresExtensionId
      ? []
      : [{ selector: "VariableDeclarator[id.name='EXTENSION_ID']", message: EXTENSION_ID_MESSAGE }]),
    {
      selector: "ImportDeclaration[source.value!=/(^|\\/)extensionId$/] > ImportSpecifier[local.name='EXTENSION_ID']",
      message: EXTENSION_ID_MESSAGE,
    },
    { selector: "ImportSpecifier[local.name='EXTENSION_ID'][imported.name!='EXTENSION_ID']", message: EXTENSION_ID_MESSAGE },
    { selector: ":function > Identifier.params[name='EXTENSION_ID']", message: EXTENSION_ID_MESSAGE },
    { selector: ":function > AssignmentPattern.params > Identifier.left[name='EXTENSION_ID']", message: EXTENSION_ID_MESSAGE },
  ]
}

// ERP 화면에서 도는 채우기 프로그램(erp-fill/src, spec erp-tab AC-11419.1): 남의 사이트 화면 안에서 돈다. 화면 칸과 저장 단추만 다루고,
// 밖 · 저장소 · 기록으로 아무것도 내보내지 않는다. 도우미에 알리는 것은 signal의 세 낱말뿐이다
const ERP_FILL_NETWORK_MESSAGE = 'ERP 채우기(erp-fill)는 네트워크를 쓸 수 없다'
const ERP_FILL_CONSOLE_MESSAGE = 'ERP 채우기(erp-fill)는 console을 쓸 수 없다'
const ERP_FILL_STORAGE_MESSAGE = 'ERP 채우기(erp-fill)는 브라우저 저장소·쿠키를 쓸 수 없다'
const ERP_FILL_CODE_MESSAGE = 'ERP 채우기(erp-fill)는 글자를 프로그램이나 화면 꼬리표로 바꿀 수 없다(글은 textContent로만)'
const ERP_FILL_CHROME_MESSAGE = 'ERP 채우기(erp-fill)는 크롬 확장이 아니다(chrome.* 금지)'
const ERP_FILL_IMPORT_MESSAGE = 'ERP 채우기(erp-fill)는 erp-fill/src와 src/lib/erp/fillJob만 불러온다(한 파일로 묶는다)'
const ERP_FILL_SIGNAL_MESSAGE = "ERP 채우기(erp-fill)가 도우미에 알리는 것은 signal('running') · signal('idle') · signal('drop') 셋뿐이다"
const ERP_FILL_MEMBER_MESSAGE = 'ERP 채우기(erp-fill)는 창·문서에서 글자로 고정하지 않은 이름을 꺼낼 수 없다'
// 시험 파일은 시험 도구(vitest·node:*)와 한 층 아래(__tests__)에서의 쪽지 검사를 더 불러온다. 나머지 규칙은 같다
const ERP_FILL_IMPORT = /^(?!\.\/(?!.*\.\.)|\.\.\/\.\.\/src\/lib\/erp\/fillJob$)/
const ERP_FILL_TEST_IMPORT = /^(?!\.\/(?!.*\.\.)|(\.\.\/){2,3}src\/lib\/erp\/fillJob$|vitest$|node:)/
function erpFillRules({ test = false } = {}) {
  const word = '/^(running|idle|drop)$/'
  return {
    'no-restricted-imports': ['error', { patterns: [{ regex: (test ? ERP_FILL_TEST_IMPORT : ERP_FILL_IMPORT).source, message: ERP_FILL_IMPORT_MESSAGE }] }],
    'no-restricted-syntax': [
      'error',
      { selector: 'ImportExpression', message: ERP_FILL_IMPORT_MESSAGE },
      { selector: "CallExpression[callee.name='require']", message: ERP_FILL_IMPORT_MESSAGE },
      // signal('낱말') 꼴만: 인자가 정확히 하나이고 세 낱말 글자 그대로
      {
        selector: `CallExpression[callee.name='signal']:not([arguments.length=1][arguments.0.type='Literal'][arguments.0.value=${word}])`,
        message: ERP_FILL_SIGNAL_MESSAGE,
      },
      // o.signal(…) · signal.call(…)처럼 돌아서 부르지 못한다
      { selector: "CallExpression > MemberExpression.callee[property.name='signal']", message: ERP_FILL_SIGNAL_MESSAGE },
      { selector: "CallExpression > MemberExpression.callee[object.name='signal']", message: ERP_FILL_SIGNAL_MESSAGE },
      {
        selector: "MemberExpression[computed=true][property.type!='Literal']:matches([object.name=/^(window|win|self|globalThis|document|doc)$/], [object.type='TSAsExpression'])",
        message: ERP_FILL_MEMBER_MESSAGE,
      },
    ],
    'no-restricted-globals': [
      'error',
      ...NETWORK.map((name) => ({ name, message: ERP_FILL_NETWORK_MESSAGE })),
      ...STORAGE.map((name) => ({ name, message: ERP_FILL_STORAGE_MESSAGE })),
      ...['eval', 'Function'].map((name) => ({ name, message: ERP_FILL_CODE_MESSAGE })),
      { name: 'console', message: ERP_FILL_CONSOLE_MESSAGE },
      { name: 'chrome', message: ERP_FILL_CHROME_MESSAGE },
      { name: 'sskErpFill', message: ERP_FILL_SIGNAL_MESSAGE },
    ],
    'no-restricted-properties': [
      'error',
      ...[...NETWORK, 'sendBeacon'].map((property) => ({ property, message: ERP_FILL_NETWORK_MESSAGE })),
      ...[...STORAGE, 'cookie', 'cookieStore'].map((property) => ({ property, message: ERP_FILL_STORAGE_MESSAGE })),
      ...['eval', 'Function', 'innerHTML', 'outerHTML', 'insertAdjacentHTML'].map((property) => ({ property, message: ERP_FILL_CODE_MESSAGE })),
      { property: 'console', message: ERP_FILL_CONSOLE_MESSAGE },
      { property: 'chrome', message: ERP_FILL_CHROME_MESSAGE },
      { property: 'sskErpFill', message: ERP_FILL_SIGNAL_MESSAGE },
    ],
    'no-console': 'error',
  }
}

const eslintConfig = [
  {
    ignores: ['.next/', 'node_modules/', '.claude/', 'scripts/', 'phases/', 'next-env.d.ts', 'extension/dist/', 'helper/src/Precheck.Core/Erp/erp-fill.js'],
  },
  ...compat.extends('next/core-web-vitals', 'next/typescript'),
  {
    rules: {
      // 파일에서 온 글을 HTML로 넣지 않는다
      'react/no-danger': 'error',
    },
  },
  {
    // client.ts는 lib/bridge 밖에서 import할 수 없다(AC-004.11). 아래 구역 설정은 이 규칙 이름을 덮으므로 거기에도 넣었다
    files: ['**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}'],
    ignores: ['src/lib/bridge/**'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [CLIENT_IMPORT] }],
      'no-restricted-syntax': ['error', CLIENT_IMPORT_SYNTAX],
    },
  },
  {
    // 환자 자료 구역
    files: [
      'src/lib/parsers/**',
      'src/lib/analytics/**',
      'src/lib/payload/**',
      'src/lib/precheck/**',
      'src/lib/patients/**',
      // 의사랑 자료 줄(spec uis-helper): 달 덩이 · 이름과 전화 · 맞추기
      'src/lib/uispull/**',
      'src/lib/sunap/**',
      // 예약 셈(spec clinic-calendar AC-5902.8): 환자 이름·차트번호 예약 줄을 센다
      'src/lib/calendar/**',
      // 폰 청구메모 잠금 · 목록(spec phone-memo AC-19114.1): 푼 메모 · 이름을 다룬다
      'src/lib/phoneMemo/**',
      'src/workers/**',
    ],
    rules: patientZoneRules(),
  },
  {
    // 청구 화면 폴더(AC-013.7): 오류 보고 패키지·브라우저 저장소 금지
    files: ['src/components/claim/**', 'src/app/\\(app\\)/claim/**'],
    rules: claimScreenRules(),
  },
  {
    // 저절로 점검의 기록(날짜 · 수 · 표시뿐, specs/claim-morning AC-20707.1)과 그것을 확인하는 시험만
    files: ['src/components/claim/morning/memo.ts', 'src/components/claim/morning/*.test.{ts,tsx}'],
    rules: claimScreenRules({ memo: true }),
  },
  {
    // 환자 줄 화면(AC-013.7): 위 설정 + 네트워크·console·supabase·storage·auth 금지. JSX는 된다
    files: ['src/components/claim/rows/**'],
    rules: claimRowsRules(),
  },
  {
    // 통로 코드(lib/bridge): 환자 자료 구역 규칙 전부 + 창 사이 통신 금지 + 확장에는 EXTENSION_ID로만(AC-004.1) + 웹소켓 금지(AC-10805.1)
    files: ['src/lib/bridge/**'],
    ignores: ['extensionId', 'helperUrl', 'client', 'uisUrl', 'uisClient'].map((name) => `src/lib/bridge/${name}.ts`),
    rules: patientZoneRules({ bridge: true }),
  },
  {
    // EXTENSION_ID를 만드는 한 곳
    files: ['src/lib/bridge/extensionId.ts'],
    rules: patientZoneRules({ bridge: true, declaresExtensionId: true }),
  },
  {
    // HELPER_URL을 만드는 한 곳(웹소켓은 여기서도 못 연다)
    files: ['src/lib/bridge/helperUrl.ts'],
    rules: patientZoneRules({ bridge: true, declaresHelperUrl: 'HELPER_URL' }),
  },
  {
    // UIS_HELPER_URL을 만드는 한 곳(의사랑 도우미, spec uis-helper AC-18107.1)
    files: ['src/lib/bridge/uisUrl.ts'],
    rules: patientZoneRules({ bridge: true, declaresHelperUrl: 'UIS_HELPER_URL' }),
  },
  {
    // 도우미 창구에 웹소켓을 여는 한 곳: new WebSocket(HELPER_URL)만(AC-10805.1). 다른 네트워크는 그대로 막힌다(AC-10805.2)
    files: ['src/lib/bridge/client.ts'],
    rules: patientZoneRules({ bridge: true, opensHelper: 'HELPER_URL' }),
  },
  {
    // 의사랑 도우미 창구에 웹소켓을 여는 한 곳: new WebSocket(UIS_HELPER_URL)만(AC-18107.1). 다른 네트워크는 그대로 막힌다
    files: ['src/lib/bridge/uisClient.ts'],
    rules: patientZoneRules({ bridge: true, opensHelper: 'UIS_HELPER_URL' }),
  },
  {
    // 통계 저장(AC-507.3). 이 파일만 — 다른 브랜치가 src/lib/storage/에 둘 파일에는 규칙을 씌우지 않는다.
    // 맨 위 client.ts 금지를 덮으므로 여기에도 넣었다
    files: ['src/lib/storage/stats.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [CLIENT_IMPORT, { regex: STATS_STORAGE_BLOCKED.source, message: STATS_STORAGE_IMPORT_MESSAGE }] },
      ],
      'no-restricted-syntax': [
        'error',
        CLIENT_IMPORT_SYNTAX,
        { selector: `ImportExpression[source.value=${STATS_STORAGE_BLOCKED}]`, message: STATS_STORAGE_IMPORT_MESSAGE },
        { selector: "ImportExpression[source.type!='Literal']", message: '통계 저장의 동적 import()는 글자로 고정한 경로만 쓴다' },
      ],
      'no-restricted-globals': [
        'error',
        ...STORAGE.map((name) => ({ name, message: STATS_STORAGE_BROWSER_MESSAGE })),
        { name: 'console', message: STATS_STORAGE_CONSOLE_MESSAGE },
      ],
      'no-restricted-properties': [
        'error',
        ...STORAGE.map((property) => ({ property, message: STATS_STORAGE_BROWSER_MESSAGE })),
        { property: 'console', message: STATS_STORAGE_CONSOLE_MESSAGE },
      ],
      'no-console': 'error',
    },
  },
  {
    // 크롬 확장: 시험 파일도 같은 규칙 아래(src/guardrails.test.ts가 규칙마다 증명)
    files: ['extension/src/**'],
    rules: {
      'no-restricted-globals': [
        'error',
        ...NETWORK.map((name) => ({ name, message: EXTENSION_NETWORK_MESSAGE })),
        ...STORAGE.map((name) => ({ name, message: EXTENSION_STORAGE_MESSAGE })),
        { name: 'console', message: EXTENSION_CONSOLE_MESSAGE },
      ],
      // 어느 객체를 거쳐도 막는다. storage는 chrome.storage·const { storage } = chrome·c = chrome; c.storage 모두
      'no-restricted-properties': [
        'error',
        ...[...NETWORK, 'sendBeacon'].map((property) => ({ property, message: EXTENSION_NETWORK_MESSAGE })),
        ...[...STORAGE, 'storage'].map((property) => ({ property, message: EXTENSION_STORAGE_MESSAGE })),
        { property: 'console', message: EXTENSION_CONSOLE_MESSAGE },
      ],
      // chrome[이름]처럼 글자로 고정하지 않은 멤버 접근은 무엇을 꺼내는지 알 수 없다
      'no-restricted-syntax': [
        'error',
        {
          selector: "MemberExpression[computed=true][object.name='chrome'][property.type!='Literal']",
          message: EXTENSION_STORAGE_MESSAGE,
        },
        CLIENT_IMPORT_SYNTAX,
      ],
      'no-console': 'error',
    },
  },
  {
    // 환자 화면: 오류 보고 패키지 금지(AC-601.3). 전역 블록의 client.ts 금지를 덮으므로 다시 넣는다
    files: ['src/components/patients/**', 'src/app/(app)/patients/**'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [ERROR_REPORT_IMPORT, CLIENT_IMPORT] }],
      'no-restricted-syntax': ['error', ERROR_REPORT_SYNTAX, CLIENT_IMPORT_SYNTAX],
    },
  },
  {
    // 환자 줄 화면(AC-601.2): 위 블록 다음에 두어 rows 파일은 이 블록이 이긴다
    files: ['src/components/patients/rows/**'],
    rules: patientRowsRules(),
  },
  {
    // 수납일지 화면(spec sunap-ilji): 오류 보고 패키지 금지(환자 화면과 같다). 전역 블록의 client.ts 금지를 덮으므로 다시 넣는다
    files: ['src/components/sunap/**', 'src/app/(app)/sunap/**'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [ERROR_REPORT_IMPORT, CLIENT_IMPORT] }],
      'no-restricted-syntax': ['error', ERROR_REPORT_SYNTAX, CLIENT_IMPORT_SYNTAX],
    },
  },
  {
    // 수납일지 장부 줄 화면(AC-4905.8): 위 블록 다음에 두어 rows 파일은 이 블록이 이긴다
    files: ['src/components/sunap/rows/**'],
    rules: sunapRowsRules(),
  },
  {
    // 예약표 그리기 부품(spec clinic-calendar AC-5905.11): 네트워크·console·저장소·supabase·lib/storage·lib/auth·통로·workers 금지. JSX는 된다
    files: ['src/components/calendar/rows/**'],
    rules: calendarRowsRules(),
  },
  {
    // 처음 질문 붙여 넣기 칸(spec clinic-profile AC-6614.2): 네트워크·console·저장소·supabase·lib/storage·lib/auth·통로·workers 금지. JSX는 된다
    files: ['src/components/settings/firstRun/paste/**'],
    rules: firstRunPasteRules(),
  },
  {
    // 예약 맞춤 엔진(spec google-link AC-8524.3): client.ts 밖 네트워크 금지, console·브라우저 저장소 금지. 시험 파일도 같다
    files: ['src/lib/gcal/**'],
    ignores: ['src/lib/gcal/client.ts'],
    rules: gcalRules(),
  },
  {
    // 구글 부르기 한 곳: fetch만 되고 나머지 네트워크·console·브라우저 저장소는 막힌다
    files: ['src/lib/gcal/client.ts'],
    rules: gcalRules({ client: true }),
  },
  {
    // 구글 캘린더 설정 줄 화면(spec google-link AC-8524.3): components/calendar/rows와 같은 울타리
    files: ['src/components/gcalSettings/**/rows/**'],
    rules: gcalSettingsRowsRules(),
  },
  {
    // ERP 화면에서 도는 채우기 프로그램(spec erp-tab AC-11419.1): 네트워크·console·저장소·쿠키·eval·innerHTML·chrome 금지, 신호는 세 낱말뿐
    files: ['erp-fill/src/**'],
    ignores: ['erp-fill/src/**/*.test.ts', 'erp-fill/src/**/__tests__/**'],
    rules: erpFillRules(),
  },
  {
    // 그 시험 파일: 시험 도구를 더 불러올 뿐 나머지 규칙은 같다
    files: ['erp-fill/src/**/*.test.ts', 'erp-fill/src/**/__tests__/**'],
    rules: erpFillRules({ test: true }),
  },
  {
    // 카톡알림 화면(spec kakao-alimtalk AC-11320.1): 오류 보고 패키지 금지(환자 화면과 같다). 전역 블록의 client.ts 금지를 덮으므로 다시 넣는다
    files: ['src/components/kakao/**', 'src/app/(app)/kakao/**'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [ERROR_REPORT_IMPORT, CLIENT_IMPORT] }],
      'no-restricted-syntax': ['error', ERROR_REPORT_SYNTAX, CLIENT_IMPORT_SYNTAX],
    },
  },
  {
    // 카톡알림 환자 줄 화면(AC-11320.1): 위 블록 다음에 두어 rows 파일은 이 블록이 이긴다
    files: ['src/components/kakao/rows/**'],
    rules: kakaoRowsRules(),
  },
]

export default eslintConfig
