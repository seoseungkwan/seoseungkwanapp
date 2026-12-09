import type { HelperLinkKind } from '@/lib/helperLink/connect'
import type { BridgeState, HelloResult, ResultOf } from '@/types/bridge'

// 비트 PC 연결 '준비 순서' 5단계: 확장 → 도우미 → 연결(hello) → 비트 자료 읽기(bit.check find·db) → 요양기관기호 확인(registration).
// 앞 단계가 안 되면 뒤 단계는 '대기', 앞 단계를 확인하는 중이면 뒤 단계도 '확인 중'이다. 번호(code)는 통로·도우미가 준 오류 번호 그대로다.
// 칩은 ui-90 design.md '단계 칩' 표대로 상태와 안내 종류로만 정한다: 빨강(negative)은 진짜 문제(버전 안 맞음·의원 다름)에만,
// 처음 상태와 다시 확인으로 풀리는 실패·등록 없음은 accent "할 차례"다 (ui-90 REQ-412)
// 확장 없이 바로 잇기(spec helper-direct REQ-10807, 시안 docs/mockups/helper-direct): 길이 direct면 1단계가 '크롬에서 허용'(allow)이고
// 단계 글은 시안 그대로다. 크롬이 묻는 중(asking)은 1단계 확인 중 + 안내 한 줄(뒤 단계는 대기), 크롬에서 막힘(not-allowed)은 1단계 할 차례,
// 도우미 없음은 1단계 완료 + 2단계 할 차례(바로 잇기 설치 안내). 2단계 옆 글은 '{판} · 새 판은 저절로 바뀌어요'(곧 새 판으로 바뀌면 판만).
// 확장 길(extension)은 지금 그대로다

export type StepKey = 'allow' | 'extension' | 'helper' | 'link' | 'bit' | 'hospital'
export type StepStatus = 'ok' | 'bad' | 'wait' | 'checking'
/** 안 된 단계의 안내 */
export type StepGuideKind =
  | 'install-extension'
  | 'update-extension'
  | 'install-helper'
  | 'update-helper'
  | 'retry'
  | 'register'
  | 'reregister'
  /** 바로 잇기: 크롬이 묻는 중(상자 없는 한 줄, 칩은 확인 중) */
  | 'asking'
  /** 바로 잇기: 크롬에서 막힘 → 사이트 설정에서 허용 */
  | 'allow'
  /** 바로 잇기: 도우미 설치(새 판은 저절로) */
  | 'install-helper-direct'
/** 진짜 문제의 안내: 위 오류 상자가 그 단추를 갖는다 */
export type ProblemGuideKind = 'update-extension' | 'update-helper' | 'reregister'

/** 단계 칩: 글·색(ds.chip 키)·아이콘(공용 Icon 12) */
export type StepChip = { text: string; tone: 'neutral' | 'accent' | 'positive' | 'negative'; icon?: 'check' | 'x' }

export type StepView = {
  key: StepKey
  title: string
  desc: string
  status: StepStatus
  /** 됨일 때 옆 글(버전·"이어졌어요" 등) */
  note?: string
  chip: StepChip
  code?: string
  guide?: StepGuideKind
}

export type SetupInput = {
  /** 붙는 길: 확장(지금 길) 또는 바로 잇기. 없으면 확장 길 */
  link?: HelperLinkKind
  state: BridgeState
  hello: HelloResult | null
  /** hello가 상태를 바꾸지 않고 오류 번호로 끝났다(state는 'connecting'에 머문다) */
  helloError: string | null
  check: ResultOf<'bit.check'> | null
  /** bit.check를 부르다 난 오류 번호(통로가 거절·끊김 등) */
  checkError: string | null
  /** bit.check를 다시 부르는 중 */
  checking: boolean
}

// 이름은 시안 STEPS5, 설명은 시안 SDESC (docs/mockups/ui-90/app/gen.py). 바로 잇기 글은 시안 docs/mockups/helper-direct/notes.md
const TEXT: Record<Exclude<StepKey, 'allow'>, readonly [string, string]> = {
  extension: ['크롬 확장 프로그램 설치', '크롬에 붙이는 작은 프로그램이에요. 우리 사이트와 도우미를 이어 줘요.'],
  helper: ['도우미 설치', '비트를 읽고 메모를 넣는 윈도우 프로그램이에요. 설치할 때 윈도우가 경고를 띄워도 정상이에요.'],
  link: ['연결', '우리 사이트, 확장 프로그램, 도우미가 서로 이어졌는지 봐요.'],
  bit: ['비트 자료 읽기', '비트를 읽기만 해요. 비트 자료를 고치지 않아요.'],
  hospital: ['요양기관기호 확인', '요양기관기호(심평원이 우리 의원에 준 번호)로 이 PC의 비트가 우리 의원 것인지 봐요.'],
}

const DIRECT_TEXT: Record<'allow' | 'helper' | 'link', readonly [string, string]> = {
  allow: [
    '크롬에서 허용',
    '처음 한 번, 크롬이 "이 기기의 다른 앱과 서비스에 접근"을 물어요. [허용]을 누르면 우리 사이트가 이 PC의 도우미와 이야기해요.',
  ],
  helper: [
    '도우미 설치',
    '비트를 읽고 메모를 넣는 윈도우 프로그램이에요. 한 번만 설치하면 새 판은 저절로 바뀌어요. 설치할 때 윈도우가 경고를 띄워도 정상이에요.',
  ],
  link: ['연결', '우리 사이트와 도우미가 이어졌는지 봐요.'],
}

const textOf = (key: StepKey, link: HelperLinkKind | undefined): readonly [string, string] => {
  if (key === 'allow') return DIRECT_TEXT.allow
  if (link === 'direct' && (key === 'helper' || key === 'link')) return DIRECT_TEXT[key]
  return TEXT[key]
}

const PROBLEM_GUIDES: ReadonlySet<StepGuideKind> = new Set<ProblemGuideKind>(['update-extension', 'update-helper', 'reregister'])

/** 진짜 문제(버전 안 맞음·의원 다름): 위 오류 상자(빨강)에 보이고, 그 단계 줄에는 칩과 설명만 둔다 */
export function isRealProblem<T extends Pick<StepView, 'status' | 'guide'>>(step: T): step is T & { guide: ProblemGuideKind } {
  return step.status === 'bad' && step.guide !== undefined && PROBLEM_GUIDES.has(step.guide)
}

/** 단계 칩 표 (ui-90 design.md '단계 칩') */
export function stepChip(status: StepStatus, guide?: StepGuideKind): StepChip {
  switch (status) {
    case 'wait':
      return { text: '대기', tone: 'neutral' }
    case 'checking':
      return { text: '확인 중', tone: 'accent' }
    case 'ok':
      return { text: '완료', tone: 'positive', icon: 'check' }
    case 'bad':
      if (guide === 'update-extension' || guide === 'update-helper') return { text: '버전 안 맞음', tone: 'negative', icon: 'x' }
      if (guide === 'reregister') return { text: '의원 다름', tone: 'negative', icon: 'x' }
      return { text: '할 차례', tone: 'accent' }
  }
}

type Decided = Pick<StepView, 'status' | 'note' | 'code' | 'guide'>
const ok = (note?: string): Decided => ({ status: 'ok', note })
const bad = (code: string | undefined, guide: StepGuideKind): Decided => ({ status: 'bad', code, guide })
const CHECKING: Decided = { status: 'checking' }
const version = (v: string | undefined) => (v ? `버전 ${v}` : undefined)
/** 바로 잇기 2단계 옆 글: 판 · 새 판은 저절로(곧 새 판으로 바뀌면 판만) */
const directHelperNote = (hello: HelloResult | null) => {
  const v = hello?.helperVersion
  if (!v) return undefined
  return hello.helperUpdateAvailable ? v : `${v} · 새 판은 저절로 바뀌어요`
}

function decide(key: StepKey, { link, state, hello, helloError, check, checkError, checking }: SetupInput): Decided {
  // 확장·도우미는 답했는데(오류 번호 답) 버전을 맞추지 못했다 → 3번 연결에서 멈춘다
  const helloFailed = state === 'connecting' && helloError !== null
  switch (key) {
    case 'allow':
      // 창구가 열려 hello가 답했으면(오류 번호여도) 허용된 것이다
      if (state === 'connecting' && !helloFailed) return CHECKING
      if (state === 'asking') return { status: 'checking', guide: 'asking' }
      if (state === 'not-allowed') return bad(undefined, 'allow')
      return ok()
    case 'extension':
      // 크롬이 허용을 묻는 중(asking, 바로 잇기)은 연결 중과 같다
      if ((state === 'connecting' || state === 'asking') && !helloFailed) return CHECKING
      if (state === 'no-extension') return bad('E-EXT-MISSING', 'install-extension')
      if (state === 'update-extension') return bad('E-EXT-OLD', 'update-extension')
      return ok(version(hello?.extensionVersion))
    case 'helper':
      if (link === 'direct') {
        if (state === 'no-helper') return bad('E-HELPER-MISSING', 'install-helper-direct')
        if (state === 'update-helper') return bad('E-HELPER-OLD', 'update-helper')
        return ok(directHelperNote(hello))
      }
      // 확장 길에 크롬에서 막힘(not-allowed)은 오지 않지만 오면 도우미 없음과 같다
      if (state === 'no-helper' || state === 'not-allowed') return bad('E-HELPER-MISSING', 'install-helper')
      if (state === 'update-helper') return bad('E-HELPER-OLD', 'update-helper')
      return ok(version(hello?.helperVersion))
    case 'link':
      if (helloFailed) return bad(helloError, 'retry')
      if (state === 'disconnected') return bad('E-BRIDGE-DISCONNECTED', 'retry')
      if (state === 'busy') return bad('E-BRIDGE-BUSY', 'retry')
      return ok('이어졌어요')
    case 'bit': {
      if (checking || (check === null && checkError === null)) return CHECKING
      if (checkError !== null || check === null) return bad(checkError ?? undefined, 'retry')
      const failed = check.steps.find((s) => s.name !== 'registration' && !s.ok)
      return failed ? bad(failed.code, 'retry') : ok('읽을 수 있어요')
    }
    case 'hospital': {
      // 앞 단계(bit)가 됐다 = check가 있다
      const registration = check?.steps.find((s) => s.name === 'registration')
      if (!check || !registration) return CHECKING
      if (registration.ok) return ok('등록한 의원과 같아요')
      // 등록이 없으면(등록 파일이 깨져 E-STORE-BROKEN일 때도) 처음 등록으로 새로 시작한다(AC-006.2, design.md 9-3)
      if (!check.registered) return bad(registration.code, 'register')
      if (registration.code === 'E-BIT-HOSPITAL-MISMATCH') return bad(registration.code, 'reregister')
      return bad(registration.code, 'retry')
    }
  }
}

const ORDER: readonly StepKey[] = ['extension', 'helper', 'link', 'bit', 'hospital']
const DIRECT_ORDER: readonly StepKey[] = ['allow', 'helper', 'link', 'bit', 'hospital']

export function setupSteps(input: SetupInput): StepView[] {
  let before: StepStatus = 'ok'
  return (input.link === 'direct' ? DIRECT_ORDER : ORDER).map((key) => {
    const [title, desc] = textOf(key, input.link)
    const decided: Decided =
      before === 'bad' || before === 'wait' ? { status: 'wait' } : before === 'checking' ? CHECKING : decide(key, input)
    // 크롬이 묻는 중이면 뒤 단계는 확인 중이 아니라 대기다(시안 ?s=prompt)
    before = decided.guide === 'asking' ? 'wait' : decided.status
    return { key, title, desc, ...decided, chip: stepChip(decided.status, decided.guide) }
  })
}
