// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClinicProfileState, ClinicProfileView } from '@/components/clinic/useClinicProfile'
import { RoleProvider } from '@/components/shell/role'
import { ds } from '@/components/ui/classes'
import { BUSY_RETRY_MS } from '@/lib/bridge/busyRetry'
import { AUTO_HELPER } from '@/lib/bridge/versions'
import { errorInfo } from '@/lib/errors'
import { answerBy, DIRECT_HELLO, fakeLoopback, installFakeHelper, type HelperScript, type LoopbackState } from '@/lib/helperLink/fakeHelper.test.data'
import { defaultProfile } from '@/lib/storage/clinicProfile'
import type { ChromeRuntimeLike, PortLike } from '@/types/bridge'
import type { EmrKind } from '@/types/clinicProfile'
import type { ErrorCode } from '@/types/errors'
import { checkedAtText } from './checkedAt'
import { SetupScreen } from './SetupScreen'

// 비트 PC 연결 화면 (precheck REQ-006 · ui-90 REQ-412, 시안 docs/mockups/ui-90/app/gen.py setup_body · 다른 창 카드는 precheck 목업 화면 6).
// 진짜 useBridge·connectScreenBridge·connectBridge에 가짜 확장(chrome.runtime)만 넣는다. 가짜 확장은 받은 명령마다 정해 둔 답을 돌려준다.
// "새 도우미가 있어요"를 시험하려고 웹이 아는 최신 도우미만 0.4.0으로 올린다(막는 기준 MIN_HELPER는 그대로 0.3.0)
vi.mock('@/lib/bridge/versions', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/bridge/versions')>()
  return { ...real, LATEST_HELPER: '0.4.0', WEB_VERSIONS: { ...real.WEB_VERSIONS, latestHelper: '0.4.0' } }
})
const { router } = vi.hoisted(() => ({ router: { replace: vi.fn(), push: vi.fn() } }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))
// 설치 파일 목록(helper-download REQ-5103 → library AC-8109.4: 자료실의 그 종류 최신 판)은 가짜다: 목록·받기만 바꾸고 옆 글(installMeta)은 진짜 함수를 쓴다
const installStore = vi.hoisted(() => ({ latest: vi.fn(), download: vi.fn() }))
vi.mock('@/lib/storage/installFiles', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/storage/installFiles')>()
  return { ...real, latestInstallFiles: installStore.latest, downloadInstallFile: installStore.download }
})
// 병원 정보(쓰는 EMR, emr-choice REQ-7104)는 시험마다 가짜로 바꿀 수 있다. clinic.view가 null이면 진짜 훅을 그대로 쓴다 —
// 시험 환경에는 Supabase 설정이 없어 진짜 훅은 읽기 실패(failed)로 끝나고 'bit'처럼 돈다(옛 시험은 지금 화면 그대로)
const clinic = vi.hoisted(() => ({ view: null as ClinicProfileView | null }))
vi.mock('@/components/clinic/useClinicProfile', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/components/clinic/useClinicProfile')>()
  return { ...real, useClinicProfile: (options?: { logo?: boolean }) => clinic.view ?? real.useClinicProfile(options) }
})

type Reply = Record<string, unknown>
/** 'hold' = 답을 잡아 둔다(release()로 보낸다) */
type Answer = Reply | 'hold'
type Script = { hello: Reply | 'busy'; check?: Answer[]; register?: Answer[] }

const HELLO: Reply = {
  type: 'result',
  data: { helperVersion: '0.4.0', protocol: 1, extensionVersion: '0.1.0', extensionProtocol: 1 },
}
const helloWith = (data: Record<string, unknown>): Reply => ({
  type: 'result',
  data: { ...(HELLO.data as Record<string, unknown>), ...data },
})
const step = (name: string, r: true | string) => (r === true ? { name, ok: true } : { name, ok: false, code: r })
function check(find: true | string, db: true | string, registration: true | string, more: Record<string, unknown> = {}): Reply {
  return {
    type: 'result',
    data: {
      steps: [step('find', find), step('db', db), step('registration', registration)],
      registered: true,
      institutionCode: '12345678',
      ...more,
    },
  }
}
const ALL_OK = check(true, true, true)
const NOT_REGISTERED = check(true, true, 'E-BIT-NOT-REGISTERED', { registered: false, institutionCode: undefined })
const STORE_BROKEN = check(true, true, 'E-STORE-BROKEN', { registered: false, institutionCode: undefined })
const MISMATCH = check(true, true, 'E-BIT-HOSPITAL-MISMATCH')
const DB_FAILED = check(true, 'E-BIT-DB-FAILED', 'E-BIT-DB-FAILED')

const RAW = '원래 오류 글 SqlException at Precheck.Core'
const STORE = 'https://chromewebstore.google.com/detail/example'

// 가짜 확장: 웹이 보낸 요청마다 script의 답(명령마다 줄 세움, 마지막 답은 되풀이)을 다음 차례에 보낸다
function fakeExtension(script: Script) {
  const sent: string[] = []
  const held: (() => void)[] = []
  const queues: Record<string, Answer[]> = {
    'bit.check': [...(script.check ?? [ALL_OK])],
    'bit.register': [...(script.register ?? [{ type: 'result', data: { registered: true } }])],
  }
  const next = (cmd: string): Answer => {
    const q = queues[cmd]
    return q.length > 1 ? (q.shift() as Answer) : q[0]
  }
  const ports: PortLike[] = []
  const drops: (() => void)[] = []

  const runtime: ChromeRuntimeLike = {
    connect() {
      const messageFns: ((m: unknown) => void)[] = []
      const disconnectFns: (() => void)[] = []
      let closed = false
      // 크롬이 Port를 끊었다(도우미가 꺼지는 등)
      drops.push(() => {
        closed = true
        disconnectFns.forEach((fn) => fn())
      })
      const deliver = (m: unknown) => setTimeout(() => !closed && messageFns.forEach((fn) => fn(m)), 0)
      const port: PortLike = {
        onMessage: { addListener: (fn) => void messageFns.push(fn) },
        onDisconnect: { addListener: (fn) => void disconnectFns.push(fn) },
        disconnect() {
          closed = true
        },
        postMessage(raw) {
          if (closed) throw new Error(`Attempting to use a disconnected port object ${RAW}`)
          const m = raw as { id: string; cmd: string }
          sent.push(m.cmd)
          if (m.cmd === 'hello') {
            if (script.hello === 'busy') {
              setTimeout(() => {
                messageFns.forEach((fn) => fn({ v: 1, id: '', type: 'error', code: 'E-BRIDGE-BUSY' }))
                closed = true
                disconnectFns.forEach((fn) => fn())
              }, 0)
              return
            }
            deliver({ v: 1, id: m.id, ...script.hello })
            return
          }
          const answer = next(m.cmd)
          if (answer === 'hold') {
            held.push(() => {
              const after = next(m.cmd)
              deliver({ v: 1, id: m.id, ...(after === 'hold' ? {} : after) })
            })
            return
          }
          deliver({ v: 1, id: m.id, ...answer })
        },
      }
      ports.push(port)
      return port
    },
  }
  vi.stubGlobal('chrome', { runtime })
  return {
    sent,
    ports,
    count: (cmd: string) => sent.filter((c) => c === cmd).length,
    release: () => held.shift()?.(),
    drop: () => drops[drops.length - 1](),
  }
}
type Fake = ReturnType<typeof fakeExtension>
const noExtension = () => void vi.stubGlobal('chrome', undefined)

const CLINIC = '가나 정형외과의원'
const renderSetup = (props: Partial<Parameters<typeof SetupScreen>[0]> = {}) =>
  render(<SetupScreen clinicName={CLINIC} {...props} />)

/** 붙자마자 받은 '다른 창'은 다시 붙기 차례(모두 12초)를 다 쓴 뒤에야 busy다(specs/bridge-busy AC-16101.3). 그 시간을 가짜 시계로 넘긴다 */
async function drawPastBusyRetries(draw: () => unknown) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    draw()
    await act(() => vi.advanceTimersByTimeAsync(BUSY_RETRY_MS.reduce((a, b) => a + b, 0) + 1000))
  } finally {
    vi.useRealTimers()
  }
}

const stepList = () => screen.getByRole('list', { name: '준비 순서' })
const rows = () => Array.from(stepList().children) as HTMLElement[]
const row = (title: string) => within(stepList()).getByRole('heading', { level: 3, name: title }).closest('li') as HTMLElement
const alertCard = () => screen.getByRole('alert')
const pcPanel = () => screen.getByRole('region', { name: '이 PC' })
const pcValue = (term: string) => {
  const dt = within(pcPanel()).getByText(term, { selector: 'dt' })
  return dt.nextElementSibling as HTMLElement
}
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement
/** 그 오류 번호의 errors.ts 문구와 번호가 그 자리에 그대로 있다 */
function expectInfo(el: HTMLElement, code: ErrorCode) {
  const info = errorInfo(code)
  expect(el.textContent).toContain(info.what)
  expect(el.textContent).toContain(info.fix)
  expect(el.textContent).toContain(`오류 번호 ${code}`)
}
const STEP_TITLES = ['크롬 확장 프로그램 설치', '도우미 설치', '연결', '비트 자료 읽기', '요양기관기호 확인']
// 시안 SDESC
const STEP_DESCS = [
  '크롬에 붙이는 작은 프로그램이에요. 우리 사이트와 도우미를 이어 줘요.',
  '비트를 읽고 메모를 넣는 윈도우 프로그램이에요. 설치할 때 윈도우가 경고를 띄워도 정상이에요.',
  '우리 사이트, 확장 프로그램, 도우미가 서로 이어졌는지 봐요.',
  '비트를 읽기만 해요. 비트 자료를 고치지 않아요.',
  '요양기관기호(심평원이 우리 의원에 준 번호)로 이 PC의 비트가 우리 의원 것인지 봐요.',
]
// 시안 .howto 4줄(웹스토어 등록 전)
const HOWTO = [
  '[확장 내려받기]를 눌러 파일을 받고, 파일을 오른쪽 클릭해 [모두 압축 풀기]를 눌러요.',
  '크롬 주소창에 chrome://extensions 를 넣고, 오른쪽 위 [개발자 모드]를 켜요.',
  '[압축해제된 확장 프로그램을 로드합니다]를 눌러 방금 푼 폴더를 골라요.',
  '이 화면으로 돌아와 [다시 확인]을 눌러요.',
]
const NOTE = ['이 화면은 비트 PC의 크롬에서 열어요.', '비트 PC는 비트가 깔린 의원 PC예요. 집 PC나 휴대폰에서는 연결하지 않아도 돼요.']
const KEEP = [
  '환자 자료는 이 PC 밖으로 나가지 않아요. 우리 사이트에는 건수와 설정만 가요.',
  '비트는 읽기만 해요. 메모를 넣을 때만 이 PC에 확인 창이 뜨고, 거기서 [확인]을 눌러야 들어가요.',
  '확장 프로그램과 도우미는 이 비트 PC 한 대에만 설치해요.',
]
const PC_TERMS = ['크롬 확장 프로그램', '도우미', '요양기관기호', '마지막 확인']

// 모양은 정해 둔 클래스가 있는지로 본다(jsdom은 CSS를 계산하지 않는다)
const tokens = (classes: string) => classes.split(/\s+/).filter(Boolean)
const classesOf = (el: Element) => tokens(el.getAttribute('class') ?? '')
const hasAll = (el: Element, classes: string) => expect(classesOf(el)).toEqual(expect.arrayContaining(tokens(classes)))
const hasNone = (el: Element, classes: string) => {
  for (const t of tokens(classes)) expect(classesOf(el), t).not.toContain(t)
}
/** 주 단추(action 바탕·on-action 글자의 a·button, ui-glow AC-17106.1) */
const primaries = () =>
  Array.from(document.body.querySelectorAll('a, button')).filter((el) => {
    const c = classesOf(el)
    return c.includes('bg-action') && c.includes('text-on-action')
  })
const isSecondary = (el: Element) => classesOf(el).includes('border-line-strong') && classesOf(el).includes('bg-field')

// 공용 Icon 그림(common/Icon.tsx SHAPES). 청구 화면은 직접 그린 svg·✓·✗ 글자 대신 이 아이콘을 쓴다 (ui-90 AC-408.2)
const CHECK_D = 'm3.5 8.25 2.9 2.9 6.1-6.65'
const X_D = 'm4.75 4.75 6.5 6.5m0-6.5-6.5 6.5'
const STOP_D = 'm3.9 3.9 8.2 8.2'
const MONITOR_D = 'M5.5 13.75h5M8 11.25v2.5'
const CHIP_CLASSES: string[] = Object.values(ds.chip)
/** 단계 줄의 칩(ds.chip 묶음 하나를 그대로 쓴 span) */
const chipOf = (li: HTMLElement) =>
  Array.from(li.querySelectorAll('span')).find((s) => CHIP_CLASSES.includes(s.getAttribute('class') ?? '')) as HTMLElement
/** 할 차례 단계의 안내 상자(canvas) */
const guideOf = (li: HTMLElement) => li.querySelector('.bg-canvas') as HTMLElement | null
// 단계 칩의 표시: 됨은 positive 칩 안 Icon check 12, 진짜 문제는 negative 칩 안 Icon x 12(꾸밈). ✓·✗ 글자는 없다
const MARK = { check: { d: CHECK_D, chip: ds.chip.positive }, x: { d: X_D, chip: ds.chip.negative } } as const
function expectMark(li: HTMLElement, mark: keyof typeof MARK, label = '') {
  const { d, chip } = MARK[mark]
  const svg = li.querySelector(`path[d="${d}"]`)?.closest('svg')
  expect(svg, `${label} Icon ${mark}`).toBeTruthy()
  expect(svg?.getAttribute('aria-hidden'), label).toBe('true')
  expect(svg?.getAttribute('viewBox'), label).toBe('0 0 16 16')
  expect([svg?.getAttribute('width'), svg?.getAttribute('height')], label).toEqual(['12', '12'])
  expect(svg?.parentElement?.getAttribute('class'), label).toBe(chip)
  expect(li.textContent, label).not.toMatch(/[✓✗]/)
}
/** 할 차례 칩(accent, 아이콘 없음) */
function expectTurn(li: HTMLElement, label = '') {
  const chip = chipOf(li)
  expect(chip?.textContent, label).toBe('할 차례')
  expect(chip?.getAttribute('class'), label).toBe(ds.chip.accent)
  expect(chip?.querySelector('svg'), label).toBeNull()
}
const isBefore = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0

// 자료실의 가장 높은 판(지어낸 값). 옆 글은 installMeta 그대로 '판 · 크기 · M월 D일 올림'(크기는 자료실 sizeText, 1KB = 1,024바이트)
const UPLOADED = '2026-11-17T01:00:00.000Z' // 한국 11월 17일 10시
const HELPER_FILE = { kind: 'helper', version: [0, 9, 0], name: 'precheck-helper-0.9.0.zip', path: 'helper/precheck-helper-0.9.0.zip', size: 889_612, uploadedAt: UPLOADED } as const
const EXTENSION_FILE = { kind: 'extension', version: [0, 3, 0], name: 'precheck-extension-0.3.0.zip', path: 'extension/precheck-extension-0.3.0.zip', size: 6_480, uploadedAt: UPLOADED } as const
const HELPER_META = '0.9.0 · 869KB · 11월 17일 올림' // 889,612바이트
const EXTENSION_META = '0.3.0 · 6KB · 11월 17일 올림'
const NO_FILE = '아직 받을 파일이 없어요. 관리자에게 알려 주세요.'
/** 받기 단추(링크가 아닌 button, 주소 없음)와 바로 옆 글 */
function expectDownload(scope: HTMLElement, name: string, meta: string) {
  const get = within(scope).getByRole('button', { name }) as HTMLButtonElement
  expect(get.getAttribute('href')).toBeNull()
  expect(within(scope).queryByRole('link', { name })).toBeNull()
  hasAll(get, ds.button.primary)
  expect(get.nextElementSibling?.textContent).toBe(meta)
  return get
}

beforeEach(() => {
  installStore.latest.mockReset().mockResolvedValue({ helper: HELPER_FILE, extension: EXTENSION_FILE })
  installStore.download.mockReset().mockResolvedValue(undefined)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('SetupScreen 틀', () => {
  it('AC-006.4·AC-412.5·AC-012.6·AC-5201.2·AC-6602.1: 제목 "설정"과 안쪽 메뉴 — [설정]은 설정 화면(/settings) 링크이고(옛 [청구], 설정 화면 메뉴와 같은 이름), [비트 PC 연결]은 지금 화면(/claim/setup), 옛 이름 청구·연락 글자 없음', async () => {
    fakeExtension({ hello: HELLO })
    renderSetup()
    expect(screen.getByRole('heading', { level: 1, name: '설정' })).toBeTruthy()
    const sub = screen.getByRole('navigation', { name: '설정 안 메뉴' })
    const settings = within(sub).getByRole('link', { name: '설정' })
    expect(settings.getAttribute('href')).toBe('/settings')
    expect(settings.getAttribute('aria-current')).toBeNull()
    const here = within(sub).getByRole('link', { name: '비트 PC 연결' })
    expect(here.getAttribute('href')).toBe('/claim/setup')
    expect(here.getAttribute('aria-current')).toBe('page')
    expect(sub.textContent).toBe('설정비트 PC 연결구글 캘린더새')
    await screen.findByText('준비됨')
    expect(document.body.textContent).not.toContain('청구·연락')
  })

  it('AC-006.2·AC-412.4·AC-412.5: 준비 순서 5단계(이름 그대로·설명은 시안 SDESC)와 이렇게 지켜요 세 줄, 아래 [연결 다시 확인] 줄이 없다', async () => {
    fakeExtension({ hello: HELLO })
    renderSetup()
    expect(rows().map((li) => within(li).getByRole('heading', { level: 3 }).textContent)).toEqual(STEP_TITLES)
    expect(rows().map((li) => li.querySelector('p')?.textContent)).toEqual(STEP_DESCS)
    expect(screen.getByRole('heading', { name: '이렇게 지켜요' })).toBeTruthy()
    const keep = screen.getByRole('region', { name: '이렇게 지켜요' })
    expect(within(keep).getAllByRole('listitem').map((li) => li.textContent)).toEqual(KEEP)
    await screen.findByText('준비됨')
    expect(screen.queryByRole('button', { name: '연결 다시 확인' })).toBeNull()
    expect(screen.queryByText('누르면 1번부터 5번까지 다시 확인해요.')).toBeNull()
  })

  it("AC-412.5: '이 PC' 줄 이름은 크롬 확장 프로그램·도우미·요양기관기호·마지막 확인이다", async () => {
    fakeExtension({ hello: HELLO })
    renderSetup()
    await screen.findByText('준비됨')
    expect(Array.from(pcPanel().querySelectorAll('dt')).map((dt) => dt.textContent)).toEqual(PC_TERMS)
  })
})

// b2b 관리자 화면 안 탭(AdminApplications, b2b AC-220.1)과 같은 모양 (REQ-034, design.md 18-3)
// google-link AC-8528.1: 설정 안 메뉴 셋째 칸 '구글 캘린더' + '새'(설정 › 구글 캘린더 화면 링크). 데스크 머리(안쪽 메뉴 없음)는 그대로(AC-7002.1)
describe('AC-8528.1 설정 안 메뉴의 구글 캘린더', () => {
  it("AC-8528.1: 원장의 설정 안 메뉴 셋째 칸은 '구글 캘린더'(/settings/google-calendar) + 작은 꼬리표 '새'이고, 모양은 [설정] 칸과 같다(지금 화면 아님)", async () => {
    fakeExtension({ hello: HELLO })
    renderSetup()
    const sub = screen.getByRole('navigation', { name: '설정 안 메뉴' })
    const links = within(sub).getAllByRole('link')
    expect(links.map((a) => a.textContent)).toEqual(['설정', '비트 PC 연결', '구글 캘린더새'])
    const gcal = links[2]!
    expect(gcal.getAttribute('href')).toBe('/settings/google-calendar')
    expect(gcal.hasAttribute('aria-current')).toBe(false)
    expect(gcal.firstChild?.textContent).toBe('구글 캘린더')
    const badge = within(gcal).getByText('새')
    expect(badge.tagName).toBe('SPAN')
    hasAll(badge, 'bg-accent-soft text-caption font-semibold text-accent-strong')
    expect(classesOf(gcal)).toEqual(classesOf(links[0]!))
    await screen.findByText('준비됨')
  })
})

describe('AC-034.2 설정 안 메뉴 모양', () => {
  const subnav = () => screen.getByRole('navigation', { name: '설정 안 메뉴' })

  it('AC-034.2: 줄 아래 1px line, 항목은 40px(768px 미만 44px)·좌우 12px·body·rounded-control이고 첫 항목은 왼쪽으로 12px 당긴다', async () => {
    fakeExtension({ hello: HELLO })
    renderSetup()
    hasAll(subnav(), 'flex border-b border-line')
    const items = Array.from(subnav().children)
    expect(items.map((el) => el.getAttribute('aria-current') ?? el.getAttribute('aria-disabled'))).toEqual([null, 'page', null])
    for (const item of items) {
      hasAll(item, 'relative inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-control px-3 text-body first:-ml-3 max-md:h-11')
      hasNone(item, 'rounded-chip rounded-card gap-2')
    }
    await screen.findByText('준비됨')
  })

  it('AC-034.2·AC-412.5: 지금 [비트 PC 연결]은 ink 600 + 아래 2px accent 밑줄(좌우 12px 안쪽, 줄 선 위에 겹침), 키보드 초점은 안쪽 2px accent 고리 — 옛 700·accent 글자·3px 밑줄이 없다', async () => {
    fakeExtension({ hello: HELLO })
    renderSetup()
    const here = within(subnav()).getByRole('link', { name: '비트 PC 연결' })
    expect(here.getAttribute('aria-current')).toBe('page')
    hasAll(here, 'font-semibold text-ink after:absolute after:inset-x-3 after:-bottom-px after:border-b-2 after:border-accent')
    hasAll(here, 'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent')
    hasNone(here, 'font-bold font-medium text-accent text-ink-2 after:h-0.75 after:inset-x-2.5 after:rounded-t-xs')
    await screen.findByText('준비됨')
  })

  it('AC-034.2·AC-012.6·AC-5201.2·AC-6602.1: [설정]은 설정 화면(/settings) 링크이고 기본 모양 ink-2 500(올림 ink)이며 칩이 없다', async () => {
    fakeExtension({ hello: HELLO })
    renderSetup()
    const link = within(subnav()).getByRole('link', { name: '설정' })
    expect(link.tagName).toBe('A')
    expect(link.getAttribute('href')).toBe('/settings')
    expect(link.hasAttribute('aria-disabled')).toBe(false)
    expect(link.hasAttribute('aria-current')).toBe(false)
    hasAll(link, 'font-medium text-ink-2 hover:text-ink')
    hasNone(link, 'font-semibold font-bold text-ink text-accent cursor-pointer')
    expect(classesOf(link).filter((t) => t.startsWith('after:'))).toEqual([])
    expect(link.children).toHaveLength(0)
    expect(within(subnav()).queryByText('준비 중')).toBeNull()
    await screen.findByText('준비됨')
  })
})

describe('AC-412.1 처음 들어옴(확장 없음, 아무것도 안 함)', () => {
  it('AC-412.1: 맨 위 accent-soft 안내(Icon monitor) 두 줄, 위 오류 상자·negative 칩·text-negative가 화면 어디에도 없다', async () => {
    noExtension()
    renderSetup()
    const first = await screen.findByText(NOTE[0])
    expect(first.tagName).toBe('P')
    hasAll(first, 'font-semibold')
    const note = first.parentElement?.parentElement as HTMLElement
    hasAll(note, 'flex rounded-control bg-accent-soft')
    expect(note.textContent).toBe(NOTE.join(''))
    const monitor = note.querySelector(`path[d="${MONITOR_D}"]`)?.closest('svg')
    expect(monitor?.getAttribute('aria-hidden')).toBe('true')
    hasAll(monitor as Element, 'text-accent-strong')
    hasAll(screen.getByText(NOTE[1]), 'text-small text-ink-2')
    // 맨 위: 제목 "설정"보다 앞
    expect(isBefore(note, screen.getByRole('heading', { level: 1, name: '설정' }))).toBe(true)

    await waitFor(() => expectTurn(row(STEP_TITLES[0])))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(document.body.querySelectorAll(`[class="${ds.chip.negative}"]`)).toHaveLength(0)
    expect(document.body.querySelectorAll('.text-negative, .bg-negative-soft')).toHaveLength(0)
    expect(document.body.textContent).not.toContain('오류 번호')
  })

  it('AC-412.1·AC-5103.1: 1단계는 accent 칩 "할 차례" + 시안 순서 4줄 + [확장 내려받기](주, 웹앱 받기 단추) · [다시 확인](보조), 2~5단계는 neutral 칩 "대기"와 설명만("앞 단계를" 없음)', async () => {
    noExtension()
    renderSetup()
    await waitFor(() => expectTurn(row(STEP_TITLES[0])))
    const first = row(STEP_TITLES[0])
    const guide = guideOf(first) as HTMLElement
    expect(guide).toBeTruthy()
    expect(within(guide).getAllByRole('listitem').map((li) => li.textContent)).toEqual(HOWTO)
    expect(within(guide).getByText('chrome://extensions').tagName).toBe('CODE')
    await within(guide).findByText(EXTENSION_META)
    const get = expectDownload(guide, '확장 내려받기', EXTENSION_META)
    const again = within(guide).getByRole('button', { name: '다시 확인' })
    hasAll(again, ds.button.secondary)
    expect(isBefore(get, again)).toBe(true)

    STEP_TITLES.slice(1).forEach((title, i) => {
      const li = row(title)
      expect(chipOf(li)?.getAttribute('class'), title).toBe(ds.chip.neutral)
      expect(li.textContent, title).toBe(`${i + 2}${title}대기${STEP_DESCS[i + 1]}`)
      expect(within(li).queryAllByRole('button'), title).toHaveLength(0)
      hasAll(within(li).getByRole('heading', { level: 3 }), 'text-ink-2')
    })
    expect(document.body.textContent).not.toContain('앞 단계를')
    for (const term of PC_TERMS) expect(pcValue(term).textContent, term).toBe('아직 없어요')
  })

  it('AC-412.1: 웹스토어 주소가 있으면 [확장 내려받기] 대신 지금처럼 [확장 설치하러 가기](주, 새 탭)와 설치 순서', async () => {
    noExtension()
    renderSetup({ extensionStoreUrl: STORE })
    await waitFor(() => expectTurn(row(STEP_TITLES[0])))
    const first = row(STEP_TITLES[0])
    const go = within(first).getByRole('link', { name: '확장 설치하러 가기' })
    expect(go.getAttribute('href')).toBe(STORE)
    expect(go.getAttribute('target')).toBe('_blank')
    expect(go.getAttribute('rel')).toContain('noopener')
    hasAll(go, ds.button.primary)
    expect(within(first).queryByRole('link', { name: '확장 내려받기' })).toBeNull()
    expect(within(first).queryByRole('button', { name: '확장 내려받기' })).toBeNull()
    expect(first.textContent).toContain('이 확장은 웹스토어 검색에 나오지 않아서 꼭 이 단추로 열어야 해요.')
    expect(first.textContent).toContain('[Chrome에 추가]를 누르세요.')
    expect(within(first).getByRole('button', { name: '다시 확인' })).toBeTruthy()
  })

  it('AC-412.1·AC-412.7: 확장이 있으면 맨 위 안내가 없다', async () => {
    fakeExtension({ hello: HELLO })
    renderSetup()
    await screen.findByText('준비됨')
    expect(screen.queryByText(NOTE[0])).toBeNull()
  })
})

describe('AC-412.2 단계 칩 모양', () => {
  it('AC-412.2: 의원 다름 — 1~4단계 positive Icon check "완료", 5단계 negative Icon x "의원 다름"', async () => {
    fakeExtension({ hello: HELLO, check: [MISMATCH] })
    renderSetup()
    await screen.findByRole('alert')
    for (const title of STEP_TITLES.slice(0, 4)) {
      expectMark(row(title), 'check', title)
      expect(chipOf(row(title)).textContent, title).toBe('완료')
    }
    const hospital = row(STEP_TITLES[4])
    expectMark(hospital, 'x')
    expect(chipOf(hospital).textContent).toBe('의원 다름')
  })

  it('AC-412.2: 도우미 버전 안 맞음 — 2단계 negative Icon x "버전 안 맞음", 뒤 단계 neutral "대기"', async () => {
    fakeExtension({ hello: helloWith({ helperVersion: '0.0.9' }) })
    renderSetup()
    await screen.findByRole('alert')
    const second = row(STEP_TITLES[1])
    expectMark(second, 'x')
    expect(chipOf(second).textContent).toBe('버전 안 맞음')
    for (const title of STEP_TITLES.slice(2)) expect(chipOf(row(title)).getAttribute('class'), title).toBe(ds.chip.neutral)
  })

  it('AC-412.2: 확인하는 동안 4·5단계는 accent "확인 중"(아이콘 없음)', async () => {
    const fake = fakeExtension({ hello: HELLO, check: ['hold', ALL_OK] })
    renderSetup()
    await waitFor(() => expect(fake.count('bit.check')).toBe(1))
    for (const title of STEP_TITLES.slice(3)) {
      await waitFor(() => expect(chipOf(row(title)).textContent, title).toBe('확인 중'))
      expect(chipOf(row(title)).getAttribute('class'), title).toBe(ds.chip.accent)
    }
    fake.release()
    await screen.findByText('준비됨')
  })
})

describe('AC-412.3 진짜 문제(버전 안 맞음·의원 다름)는 위 오류 상자 하나', () => {
  /** 상자 하나 · negative-soft · Icon stop · what · fix · 오류 번호(ink-2) · 단추 줄(주 하나 + [다시 확인] 보조) */
  function expectProblemBox(code: ErrorCode, primary: string) {
    const alerts = screen.getAllByRole('alert')
    expect(alerts).toHaveLength(1)
    const box = alerts[0]
    hasAll(box, 'rounded-control bg-negative-soft')
    const svgs = box.querySelectorAll('svg')
    expect(svgs).toHaveLength(1)
    expect(svgs[0].querySelector(`path[d="${STOP_D}"]`)).not.toBeNull()
    expectInfo(box, code)
    const num = within(box).getByText(`오류 번호 ${code}`)
    hasAll(num, 'text-caption text-ink-2')
    hasNone(num, 'text-muted')
    const actions = Array.from(box.querySelectorAll('a, button'))
    expect(actions.map((el) => el.textContent)).toEqual([primary, '다시 확인'])
    hasAll(actions[0], ds.button.primary)
    expect(isSecondary(actions[1])).toBe(true)
    // 안쪽 메뉴 아래, 준비 순서 앞
    expect(isBefore(screen.getByRole('navigation', { name: '설정 안 메뉴' }), box)).toBe(true)
    expect(isBefore(box, stepList())).toBe(true)
    return box
  }
  /** 그 단계 줄에는 칩과 설명만 */
  function expectChipAndDescOnly(index: number, chipText: string) {
    const li = row(STEP_TITLES[index])
    expect(li.textContent).toBe(`${index + 1}${STEP_TITLES[index]}${chipText}${STEP_DESCS[index]}`)
    expect(within(li).queryAllByRole('button')).toHaveLength(0)
    expect(within(li).queryAllByRole('link')).toHaveLength(0)
    expect(guideOf(li)).toBeNull()
  }

  it('AC-412.3: 의원 다름 — 상자 안 [다시 등록](주) · [다시 확인](보조), 5단계 줄은 칩과 설명만', async () => {
    fakeExtension({ hello: HELLO, check: [MISMATCH] })
    renderSetup()
    await screen.findByRole('alert')
    expectProblemBox('E-BIT-HOSPITAL-MISMATCH', '다시 등록')
    expectChipAndDescOnly(4, '의원 다름')
    expect(within(pcValue('요양기관기호')).getByText('등록한 번호와 달라요')).toBeTruthy()
    hasAll(pcValue('요양기관기호'), 'text-negative')
    expect(pcValue('요양기관기호').querySelector(`path[d="${X_D}"]`)).not.toBeNull()
  })

  it('AC-412.3·AC-5103.1: 도우미 버전 안 맞음 — 상자 안 [새 도우미 내려받기](주, 웹앱 받기 단추 + 도우미 옆 글) · [다시 확인](보조), 2단계 줄은 칩과 설명만, 이 PC 도우미 "버전이 안 맞아요"', async () => {
    fakeExtension({ hello: helloWith({ helperVersion: '0.0.9' }) })
    renderSetup()
    await screen.findByText(HELPER_META)
    const box = expectProblemBox('E-HELPER-OLD', '새 도우미 내려받기')
    expectDownload(box, '새 도우미 내려받기', HELPER_META)
    expectChipAndDescOnly(1, '버전 안 맞음')
    expect(pcValue('도우미').textContent).toBe('버전이 안 맞아요')
    hasAll(pcValue('도우미'), 'text-negative')
    expect(pcValue('도우미').querySelector(`path[d="${X_D}"]`)).not.toBeNull()
  })

  it('AC-412.3·AC-5103.1: 확장 버전 안 맞음 — 상자 안 [확장 내려받기](주, 웹앱 받기 단추 + 확장 옆 글) · [다시 확인], 1단계 줄은 칩과 설명만, 이 PC 크롬 확장 프로그램 "버전이 안 맞아요"', async () => {
    fakeExtension({ hello: helloWith({ extensionVersion: '0.0.9' }) })
    renderSetup()
    await screen.findByText(EXTENSION_META)
    const box = expectProblemBox('E-EXT-OLD', '확장 내려받기')
    expectDownload(box, '확장 내려받기', EXTENSION_META)
    expectChipAndDescOnly(0, '버전 안 맞음')
    expect(pcValue('크롬 확장 프로그램').textContent).toBe('버전이 안 맞아요')
  })

  it('AC-412.3: 확장 버전 안 맞음 + 웹스토어 주소 — 상자 안 [확장 설치하러 가기](주)', async () => {
    fakeExtension({ hello: helloWith({ extensionVersion: '0.0.9' }) })
    renderSetup({ extensionStoreUrl: STORE })
    await screen.findByRole('alert')
    const box = expectProblemBox('E-EXT-OLD', '확장 설치하러 가기')
    expect(within(box).getByRole('link', { name: '확장 설치하러 가기' }).getAttribute('href')).toBe(STORE)
  })

  it('AC-412.3·AC-412.1: 다시 확인으로 풀리는 실패(끊김·연결 안 됨·비트 읽기 실패)와 등록 없음에는 위 오류 상자가 없다', async () => {
    fakeExtension({ hello: HELLO, check: [DB_FAILED] })
    renderSetup()
    await waitFor(() => expectInfo(row('비트 자료 읽기'), 'E-BIT-DB-FAILED'))
    expect(screen.queryByRole('alert')).toBeNull()
    cleanup()
    fakeExtension({ hello: HELLO, check: [NOT_REGISTERED] })
    renderSetup()
    await screen.findByRole('button', { name: '처음 등록' })
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

// 상태마다: 다른 창 카드 밖 (AC-412.4), 화면 글자 (AC-412.5)
type Scene = { arrange(): Fake | void; props?: Partial<Parameters<typeof SetupScreen>[0]>; settled(fake: Fake | void): Promise<unknown> }
const SCENES: [string, Scene][] = [
  ['처음(확장 없음)', { arrange: noExtension, settled: () => screen.findByText(NOTE[0]) }],
  ['처음 + 웹스토어 주소', { arrange: noExtension, props: { extensionStoreUrl: STORE }, settled: () => screen.findByRole('link', { name: '확장 설치하러 가기' }) }],
  ['도우미 없음', { arrange: () => fakeExtension({ hello: { type: 'error', code: 'E-HELPER-MISSING' } }), settled: () => screen.findByText(HELPER_META) }],
  ['도우미 버전 안 맞음', { arrange: () => fakeExtension({ hello: helloWith({ helperVersion: '0.0.9' }) }), settled: () => screen.findByRole('alert') }],
  ['확장 버전 안 맞음', { arrange: () => fakeExtension({ hello: helloWith({ extensionVersion: '0.0.9' }) }), settled: () => screen.findByRole('alert') }],
  [
    '연결 안 됨(hello 실패)',
    { arrange: () => fakeExtension({ hello: helloWith({ extra: 'x' }) }), settled: () => waitFor(() => expect(row('연결').textContent).toContain('오류 번호')) },
  ],
  [
    '연결 끊김',
    {
      arrange: () => fakeExtension({ hello: HELLO, check: ['hold', ALL_OK] }),
      settled: async (fake) => {
        await waitFor(() => expect((fake as Fake).count('bit.check')).toBe(1))
        ;(fake as Fake).drop()
        await waitFor(() => expect(row('연결').textContent).toContain('오류 번호'))
      },
    },
  ],
  [
    '확인 중',
    {
      arrange: () => fakeExtension({ hello: HELLO, check: ['hold'] }),
      settled: () => waitFor(() => expect(chipOf(row('비트 자료 읽기')).textContent).toBe('확인 중')),
    },
  ],
  [
    '비트 읽기 실패',
    { arrange: () => fakeExtension({ hello: HELLO, check: [DB_FAILED] }), settled: () => waitFor(() => expect(row('비트 자료 읽기').textContent).toContain('오류 번호')) },
  ],
  ['등록 없음', { arrange: () => fakeExtension({ hello: HELLO, check: [NOT_REGISTERED] }), settled: () => screen.findByRole('button', { name: '처음 등록' }) }],
  ['등록 파일 깨짐', { arrange: () => fakeExtension({ hello: HELLO, check: [STORE_BROKEN] }), settled: () => screen.findByRole('button', { name: '처음 등록' }) }],
  ['의원 다름', { arrange: () => fakeExtension({ hello: HELLO, check: [MISMATCH] }), settled: () => screen.findByRole('alert') }],
  [
    '방금 누른 등록이 실패',
    {
      arrange: () => fakeExtension({ hello: HELLO, check: [NOT_REGISTERED], register: [{ type: 'error', code: 'E-BIT-DB-FAILED' }] }),
      settled: async () => {
        await userEvent.setup().click(await screen.findByRole('button', { name: '처음 등록' }))
        await screen.findByRole('alert')
      },
    },
  ],
  [
    '다시 등록이 실패(의원 다름)',
    {
      arrange: () => fakeExtension({ hello: HELLO, check: [MISMATCH], register: [{ type: 'error', code: 'E-BIT-DB-FAILED' }] }),
      settled: async () => {
        await userEvent.setup().click(await screen.findByRole('button', { name: '다시 등록' }))
        await waitFor(() => expect(alertCard().textContent).toContain('오류 번호 E-BIT-DB-FAILED'))
      },
    },
  ],
  [
    '등록을 기다리는 동안 연결 끊김',
    {
      arrange: () => fakeExtension({ hello: HELLO, check: [NOT_REGISTERED], register: ['hold'] }),
      settled: async (fake) => {
        await userEvent.setup().click(await screen.findByRole('button', { name: '처음 등록' }))
        await waitFor(() => expect((fake as Fake).count('bit.register')).toBe(1))
        ;(fake as Fake).drop()
        await waitFor(() => expect(row('연결').textContent).toContain('오류 번호 E-BRIDGE-DISCONNECTED'))
      },
    },
  ],
  ['모두 됨', { arrange: () => fakeExtension({ hello: HELLO }), settled: () => screen.findByText('준비됨') }],
  ['모두 됨 + 새 도우미', { arrange: () => fakeExtension({ hello: helloWith({ helperVersion: '0.3.0' }) }), settled: () => screen.findByText('준비됨') }],
]
async function renderScene(scene: Scene) {
  const fake = scene.arrange()
  renderSetup(scene.props)
  await scene.settled(fake)
}

describe('AC-412.4 어느 상태든 주 단추 하나·[다시 확인] 하나·오류 번호 한 번', () => {
  it.each(SCENES)('AC-412.4: %s', async (_name, scene) => {
    await renderScene(scene)
    expect(primaries().length).toBeLessThanOrEqual(1)
    expect(screen.queryAllByRole('button', { name: '다시 확인' }).length).toBeLessThanOrEqual(1)
    const codes = [...(document.body.textContent ?? '').matchAll(/오류 번호 (E-[A-Z0-9-]+)/g)].map((m) => m[1])
    expect(codes.length, codes.join(',')).toBe(new Set(codes).size)
    expect(screen.queryByRole('button', { name: '연결 다시 확인' })).toBeNull()
    expect(document.body.textContent).not.toContain('누르면 1번부터 5번까지 다시 확인해요.')
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  })

  it('AC-412.4·AC-412.3: 등록을 기다리는 동안 연결이 끊기면 위 오류 상자 없이 3번 연결의 할 차례 안내에만 번호가 한 번 보인다', async () => {
    const fake = fakeExtension({ hello: HELLO, check: [NOT_REGISTERED], register: ['hold'] })
    renderSetup()
    await userEvent.setup().click(await screen.findByRole('button', { name: '처음 등록' }))
    await waitFor(() => expect(fake.count('bit.register')).toBe(1))
    fake.drop()
    await waitFor(() => expectInfo(row('연결'), 'E-BRIDGE-DISCONNECTED'))
    expectTurn(row('연결'))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getAllByText('오류 번호 E-BRIDGE-DISCONNECTED')).toHaveLength(1)
  })

  it('AC-412.4: 진짜 문제에서 오류 번호는 위 상자에서만 보인다', async () => {
    fakeExtension({ hello: HELLO, check: [MISMATCH] })
    renderSetup()
    const box = await screen.findByRole('alert')
    expect(screen.getAllByText(/오류 번호/)).toEqual([within(box).getByText(/오류 번호/)])
  })
})

describe('AC-412.5 화면 글자', () => {
  it.each(SCENES)('AC-412.5: %s — "병원"·"설치·연결 확인"·"[비트 연결]"·"니다."가 없다', async (_name, scene) => {
    await renderScene(scene)
    const text = document.body.textContent ?? ''
    expect(text).not.toMatch(/병원|설치·연결 확인|\[비트 연결\]|니다\./)
  })
})

describe('AC-412.6 768px 미만', () => {
  it('AC-412.6: 단계 줄은 폰 2칸(칩이 이름 바로 아래) · 768px 이상 3칸(칩은 오른쪽)이고, 설명은 body(14px)다', async () => {
    noExtension()
    renderSetup()
    await waitFor(() => expectTurn(row(STEP_TITLES[0])))
    for (const li of rows()) {
      hasAll(li, 'grid grid-cols-[28px_minmax(0,1fr)] md:grid-cols-[28px_minmax(0,1fr)_auto] gap-x-3 border-b border-line py-4 last:border-b-0')
      const title = within(li).getByRole('heading', { level: 3 })
      const chipBox = chipOf(li).parentElement as HTMLElement
      const desc = li.querySelector('p') as HTMLElement
      // 읽는 차례도 이름 → 칩 → 설명
      expect(isBefore(title, chipBox)).toBe(true)
      expect(isBefore(chipBox, desc)).toBe(true)
      hasAll(title, 'col-start-2 row-start-1')
      hasAll(chipBox, 'col-start-2 row-start-2 md:col-start-3 md:row-start-1')
      hasAll(desc, 'col-start-2 row-start-3 md:row-start-2 text-body text-ink-2')
      hasNone(desc, 'text-small text-muted')
    }
  })

  it('AC-412.6: 단계 안 단추와 위 오류 상자 단추는 768px 미만에서 전체 폭이다', async () => {
    noExtension()
    renderSetup()
    await waitFor(() => expectTurn(row(STEP_TITLES[0])))
    const guide = guideOf(row(STEP_TITLES[0])) as HTMLElement
    hasAll(guide, 'col-start-1 col-end-3 md:col-start-2 md:col-end-4')
    const inGuide = Array.from(guide.querySelectorAll('a, button'))
    expect(inGuide).toHaveLength(2)
    for (const el of inGuide) hasAll(el, 'max-md:w-full')
    cleanup()
    fakeExtension({ hello: HELLO, check: [MISMATCH] })
    renderSetup()
    const box = await screen.findByRole('alert')
    const inBox = Array.from(box.querySelectorAll('a, button'))
    expect(inBox).toHaveLength(2)
    for (const el of inBox) hasAll(el, 'max-md:w-full')
  })

  it('AC-412.6: 준비 순서·이 PC 격자는 1024px 미만 한 칸(minmax(0,1fr)), 이상에서 오른쪽 380px', async () => {
    fakeExtension({ hello: HELLO })
    renderSetup()
    await screen.findByText('준비됨')
    const grid = pcPanel().parentElement?.parentElement as HTMLElement
    expect(grid.contains(stepList())).toBe(true)
    hasAll(grid, 'grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_380px] min-w-0')
  })
})

describe('AC-006.1·AC-412.7 상태별 안내 (동작 그대로)', () => {
  it('AC-006.1·AC-412.1·AC-5103.1: 도우미 없음 — 1번 Icon check, 2번 할 차례와 웹앱 [도우미 내려받기](옆에 판·크기·올린 날)·설치 순서(경고 창 넘기는 법 포함)', async () => {
    fakeExtension({ hello: { type: 'error', code: 'E-HELPER-MISSING' } })
    renderSetup()
    await screen.findByText(HELPER_META)
    expect(screen.queryByRole('alert')).toBeNull()
    expectMark(row('크롬 확장 프로그램 설치'), 'check')
    const second = row('도우미 설치')
    expectTurn(second)
    const get = expectDownload(second, '도우미 내려받기', HELPER_META)
    expect(get.disabled).toBe(false)
    expect(second.textContent).toContain('[모두 압축 풀기]')
    expect(second.textContent).toContain('install.cmd')
    expect(second.textContent).toContain('"Windows의 PC 보호" 창이 뜨면 [추가 정보]를 누른 뒤 [실행]을 누르세요.')
    expect(second.textContent).toContain('크롬은 다시 켤 필요가 없어요.')
    expect(within(second).getByRole('button', { name: '다시 확인' })).toBeTruthy()
    expect(chipOf(row('연결')).textContent).toBe('대기')
  })

  it('AC-006.1·AC-412.7·AC-009.6: 다른 창에서 작업 중 — 목업 화면 6의 카드(문구는 errors.ts)·[다시 확인]·[건수만 보기] /claim, 준비 순서는 그리지 않는다', async () => {
    const fake = fakeExtension({ hello: 'busy' })
    await drawPastBusyRetries(() => renderSetup())
    expect(fake.ports).toHaveLength(BUSY_RETRY_MS.length + 1)
    const card = await screen.findByRole('alert')
    await waitFor(() => expectInfo(card, 'E-BRIDGE-BUSY'))
    expect(within(card).getByRole('heading', { name: errorInfo('E-BRIDGE-BUSY').what })).toBeTruthy()
    expect(card.textContent).not.toContain('다른 창을 닫았다면 [다시 확인]을 누르세요.')
    expect(within(card).getByRole('link', { name: '건수만 보기' }).getAttribute('href')).toBe('/claim')
    expect(screen.queryByRole('list', { name: '준비 순서' })).toBeNull()
    expect(screen.getByRole('link', { name: '비트 PC 연결' }).getAttribute('aria-current')).toBe('page')
    // [다시 확인]은 새로 붙어 본다(다른 창을 닫았으면 이번엔 된다)
    await userEvent.setup().click(within(card).getByRole('button', { name: '다시 확인' }))
    await waitFor(() => expect(fake.ports).toHaveLength(BUSY_RETRY_MS.length + 2))
  })

  it('AC-006.1·AC-006.2·AC-412.3: 연결이 끊기면 3번 연결이 할 차례 + E-BRIDGE-DISCONNECTED 문구·번호, 그 [다시 확인]은 새로 붙어 처음부터 확인한다', async () => {
    const fake = fakeExtension({ hello: HELLO, check: ['hold', ALL_OK] })
    renderSetup()
    await waitFor(() => expect(fake.count('bit.check')).toBe(1))
    fake.drop()
    await waitFor(() => expectInfo(row('연결'), 'E-BRIDGE-DISCONNECTED'))
    const link = row('연결')
    expectTurn(link)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(chipOf(row('비트 자료 읽기')).textContent).toBe('대기')
    await userEvent.setup().click(within(link).getByRole('button', { name: '다시 확인' }))
    await screen.findByText('준비됨')
    expect(fake.ports).toHaveLength(2)
    expect(fake.sent).toEqual(['hello', 'bit.check', 'hello', 'bit.check'])
  })
})

describe('AC-006.1·AC-006.6 hello가 상태를 바꾸지 않고 실패할 때', () => {
  it.each([
    ['모르는 칸이 붙은 hello 답(옛 확장·새 도우미)', helloWith({ extra: 'x' }), 'E-BRIDGE-BAD-REPLY'],
    ['E-HELPER-MISSING 말고 다른 오류 답', { type: 'error', code: 'E-HELPER-BAD-MESSAGE' }, 'E-HELPER-BAD-MESSAGE'],
  ] as const)('AC-006.1·AC-006.6·AC-412.3: %s → 3번 연결이 할 차례 + %s 문구·번호, 그 [다시 확인]을 누를 수 있고 다시 붙는다', async (_n, reply, code) => {
    const script: Script = { hello: reply }
    const fake = fakeExtension(script)
    renderSetup()
    await waitFor(() => expectInfo(row('연결'), code))
    for (const title of STEP_TITLES.slice(0, 2)) expectMark(row(title), 'check', title)
    const link = row('연결')
    expectTurn(link)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(chipOf(row('비트 자료 읽기')).textContent).toBe('대기')
    expect(chipOf(row('요양기관기호 확인')).textContent).toBe('대기')
    const again = within(link).getByRole('button', { name: '다시 확인' }) as HTMLButtonElement
    expect(again.disabled).toBe(false)

    // 고친 확장·도우미로 다시 확인하면 이번엔 된다
    script.hello = HELLO
    await userEvent.setup().click(again)
    await screen.findByText('준비됨')
    expect(fake.ports).toHaveLength(2)
    expect(fake.sent).toEqual(['hello', 'hello', 'bit.check'])
  })
})

describe('AC-006.2 연결 확인 (bit.check)', () => {
  it('AC-006.2·AC-412.5: ready가 되면 bit.check를 불러 5단계 모두 Icon check, "준비됨"·마지막 확인 시각·[청구로 가기] /claim', async () => {
    const fake = fakeExtension({ hello: HELLO })
    renderSetup()
    await screen.findByText('준비됨')
    expect(fake.sent).toEqual(['hello', 'bit.check'])
    for (const li of rows()) {
      expectMark(li, 'check')
      expect(li.textContent).toContain('완료')
      expect(li.textContent).not.toContain('오류 번호')
    }
    expect(row('크롬 확장 프로그램 설치').textContent).toContain('버전 0.1.0')
    expect(row('도우미 설치').textContent).toContain('버전 0.4.0')
    expect(row('연결').textContent).toContain('이어졌어요')
    expect(row('비트 자료 읽기').textContent).toContain('읽을 수 있어요')
    expect(row('요양기관기호 확인').textContent).toContain('등록한 의원과 같아요')
    expect(screen.getByText('이 PC에서 청구 화면을 쓸 수 있어요.')).toBeTruthy()
    expect(screen.getByRole('link', { name: '청구로 가기' }).getAttribute('href')).toBe('/claim')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(pcValue('마지막 확인').textContent).toMatch(/^\d{1,2}월 \d{1,2}일 \([월화수목금토일]\) \d{2}:\d{2}$/)
  })

  it('AC-006.2·AC-412.4: 할 차례 단계의 [다시 확인]을 누르면 같은 연결로 hello부터 bit.check까지 다시 하고, 확인하는 동안 누를 수 있는 [다시 확인]이 없다', async () => {
    const fake = fakeExtension({ hello: HELLO, check: [DB_FAILED, 'hold', ALL_OK] })
    renderSetup()
    await waitFor(() => expectInfo(row('비트 자료 읽기'), 'E-BIT-DB-FAILED'))
    await userEvent.setup().click(within(row('비트 자료 읽기')).getByRole('button', { name: '다시 확인' }))
    await waitFor(() => expect(fake.count('bit.check')).toBe(2))
    expect(fake.sent).toEqual(['hello', 'bit.check', 'hello', 'bit.check'])
    expect(fake.ports).toHaveLength(1) // 붙어 있는 동안은 같은 연결로(확장이 다른 창으로 보지 않게)
    await waitFor(() => expect(chipOf(row('비트 자료 읽기')).textContent).toBe('확인 중'))
    for (const b of screen.queryAllByRole('button', { name: '다시 확인' })) expect((b as HTMLButtonElement).disabled).toBe(true)
    fake.release()
    await screen.findByText('준비됨')
    expectMark(row('요양기관기호 확인'), 'check')
  })

  it.each([
    ['비트를 찾지 못함', check('E-BIT-NOT-FOUND', 'E-BIT-NOT-FOUND', 'E-BIT-NOT-FOUND'), 'E-BIT-NOT-FOUND'],
    ['DB에 붙지 못함', DB_FAILED, 'E-BIT-DB-FAILED'],
    ['DB 읽기 실패', check(true, 'E-BIT-READ-FAILED', 'E-BIT-READ-FAILED'), 'E-BIT-READ-FAILED'],
  ] as const)('AC-006.2·AC-412.2: %s → 4번 비트 자료 읽기가 할 차례 + errors.ts 문구·오류 번호 한 번·[다시 확인], 5번은 대기', async (_n, reply, code) => {
    fakeExtension({ hello: HELLO, check: [reply] })
    renderSetup()
    await waitFor(() => expectInfo(row('비트 자료 읽기'), code))
    const bit = row('비트 자료 읽기')
    expectTurn(bit)
    expect(within(bit).getAllByText(`오류 번호 ${code}`)).toHaveLength(1)
    expect(within(bit).getByRole('button', { name: '다시 확인' })).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    for (const title of STEP_TITLES.slice(0, 3)) expectMark(row(title), 'check', title)
    expect(chipOf(row('요양기관기호 확인')).textContent).toBe('대기')
    expect(screen.queryByRole('button', { name: '처음 등록' })).toBeNull()
    expect(screen.queryByText('준비됨')).toBeNull()
  })

  it.each([
    ['등록 없음(E-BIT-NOT-REGISTERED)', NOT_REGISTERED],
    ['등록 파일이 깨짐(E-STORE-BROKEN)', STORE_BROKEN],
  ] as const)('AC-006.2·AC-005.5·AC-412.2: %s → 5번이 할 차례 + [처음 등록], 누르면 bit.register(PC 확인 창) 뒤 다시 확인, 누른 동안 막힘', async (_n, reply) => {
    const fake = fakeExtension({ hello: HELLO, check: [reply, ALL_OK], register: ['hold', { type: 'result', data: { registered: true } }] })
    renderSetup()
    await screen.findByRole('button', { name: '처음 등록' })
    const hospital = row('요양기관기호 확인')
    expectTurn(hospital)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('button', { name: '다시 등록' })).toBeNull()
    hasAll(button('처음 등록'), ds.button.primary)

    await userEvent.setup().click(within(hospital).getByRole('button', { name: '처음 등록' }))
    await waitFor(() => expect(fake.count('bit.register')).toBe(1))
    expect(button('처음 등록').disabled).toBe(true)
    for (const b of screen.getAllByRole('button', { name: '다시 확인' })) expect((b as HTMLButtonElement).disabled).toBe(true)
    expect(fake.count('bit.check')).toBe(1)

    fake.release()
    await screen.findByText('준비됨')
    expect(fake.sent).toEqual(['hello', 'bit.check', 'bit.register', 'bit.check'])
    expect(screen.queryByRole('button', { name: '처음 등록' })).toBeNull()
    expectMark(row('요양기관기호 확인'), 'check')
  })

  it('AC-006.2·AC-005.5·AC-412.3: 의원이 다름(E-BIT-HOSPITAL-MISMATCH) → 위 상자의 [다시 등록]([처음 등록] 아님), 누르면 bit.register(PC 확인 창) 뒤 다시 확인', async () => {
    const fake = fakeExtension({ hello: HELLO, check: [MISMATCH, ALL_OK] })
    renderSetup()
    await waitFor(() => expectInfo(alertCard(), 'E-BIT-HOSPITAL-MISMATCH'))
    expect(screen.queryByRole('button', { name: '처음 등록' })).toBeNull()
    await userEvent.setup().click(within(alertCard()).getByRole('button', { name: '다시 등록' }))
    await screen.findByText('준비됨')
    expect(fake.sent).toEqual(['hello', 'bit.check', 'bit.register', 'bit.check'])
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('AC-006.2·AC-005.5: PC 확인 창에서 취소하면({registered: false}) 다시 확인해 [처음 등록]이 그대로 있다', async () => {
    const fake = fakeExtension({
      hello: HELLO,
      check: [NOT_REGISTERED],
      register: [{ type: 'result', data: { registered: false } }],
    })
    renderSetup()
    await screen.findByRole('button', { name: '처음 등록' })
    await userEvent.setup().click(button('처음 등록'))
    await waitFor(() => expect(fake.count('bit.check')).toBe(2))
    await waitFor(() => expect(button('처음 등록').disabled).toBe(false))
  })

  it('AC-006.2·AC-006.6·AC-412.3: bit.register가 오류 번호로 끝나면 위 상자에 그 번호의 errors.ts 문구(단추는 5단계 안내에 그대로)', async () => {
    fakeExtension({
      hello: HELLO,
      check: [NOT_REGISTERED],
      register: [{ type: 'error', code: 'E-BIT-DB-FAILED' }],
    })
    renderSetup()
    await screen.findByRole('button', { name: '처음 등록' })
    await userEvent.setup().click(button('처음 등록'))
    await waitFor(() => expectInfo(alertCard(), 'E-BIT-DB-FAILED'))
    expect(within(alertCard()).queryAllByRole('button')).toHaveLength(0)
    expect(button('처음 등록').disabled).toBe(false)
    expect(within(row('요양기관기호 확인')).getByRole('button', { name: '다시 확인' })).toBeTruthy()
  })
})

describe('AC-006.3·AC-412.7 새 도우미', () => {
  it('AC-006.3: 도우미가 최신보다 낮으면 "새 도우미가 있어요" 한 줄과 받는 곳 링크, 나머지는 그대로 쓸 수 있다', async () => {
    fakeExtension({ hello: helloWith({ helperVersion: '0.3.0' }) })
    renderSetup()
    await screen.findByText('준비됨')
    expect(screen.getByText('새 도우미가 있어요.')).toBeTruthy()
    expect(await screen.findByRole('button', { name: '새 도우미 내려받기' })).toBeTruthy()
    expect(screen.getByRole('link', { name: '청구로 가기' })).toBeTruthy()
    for (const li of rows()) expectMark(li, 'check')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('AC-5103.4: "새 도우미가 있어요" 줄의 [새 도우미 내려받기]는 웹앱 받기 단추(보조)이고 GitHub 링크가 아니다. 주 단추는 [청구로 가기] 하나', async () => {
    fakeExtension({ hello: helloWith({ helperVersion: '0.3.0' }) })
    renderSetup()
    await screen.findByText('준비됨')
    const get = await screen.findByRole('button', { name: '새 도우미 내려받기' })
    expect(screen.queryByRole('link', { name: '새 도우미 내려받기' })).toBeNull()
    expect(get.hasAttribute('disabled')).toBe(false)
    fireEvent.click(get)
    await waitFor(() => expect(installStore.download).toHaveBeenCalledWith(HELPER_FILE))
    expect(document.body.innerHTML).not.toContain('github.com')
  })

  it('AC-006.3: 최신 도우미면 그 줄이 없다', async () => {
    fakeExtension({ hello: HELLO })
    renderSetup()
    await screen.findByText('준비됨')
    expect(screen.queryByText('새 도우미가 있어요.')).toBeNull()
  })
})

// 연결이 끝나면 대시보드로 (bit-dashboard REQ-603, 시안 docs/mockups/bit-dashboard/gen.py setup_v 'ok').
// 페이지가 받는 값 검사는 page.test.tsx에 있고, 여기는 받은 returnTo로 화면이 어떻게 움직이는지 본다
describe('REQ-603 연결이 끝나면 대시보드로', () => {
  const BACK = '5단계를 모두 마쳤어요. 대시보드로 돌아가요.'
  const RETURN = '/dashboard' as const
  /** 시계를 손으로 돌린다. 가짜 확장의 답도 setTimeout이라 함께 돈다(findBy·waitFor는 진짜 시계를 기다려 여기서 쓰지 않는다) */
  const tick = (ms = 1) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms)
    })
  /** 조건이 될 때까지 1ms씩. 효과는 act 끝에 돌므로 이것이 끝난 순간이 안내가 처음 그려진 순간이다 */
  const tickUntil = async (done: () => unknown) => {
    for (let i = 0; i < 100 && !done(); i++) await tick()
    expect(done()).toBeTruthy()
  }
  const backNote = () => screen.queryByRole('status')
  const notGoing = async () => {
    await tick(3000)
    expect(backNote()).toBeNull()
    expect(router.replace).not.toHaveBeenCalled()
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    router.replace.mockClear()
    router.push.mockClear()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('AC-603.2: 5단계가 모두 됨이면 안내를 1.5초 보인 뒤 누르지 않아도 /dashboard로 돌아간다(뒤로 가기에 남지 않게 replace)', async () => {
    fakeExtension({ hello: HELLO })
    renderSetup({ returnTo: RETURN })
    await tickUntil(backNote)
    expect(backNote()?.textContent).toBe(BACK)
    for (const li of rows()) expectMark(li, 'check')

    await tick(1499)
    expect(router.replace).not.toHaveBeenCalled()
    expect(backNote()?.textContent).toBe(BACK)

    await tick(1)
    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/dashboard')
    expect(router.push).not.toHaveBeenCalled()
  })

  it('AC-603.2: 안내는 시안 자리와 모양이다 — 안쪽 메뉴 아래·준비 순서 앞, positive-soft 상자 + Icon check. 그동안 "준비됨"·[청구로 가기] 줄은 없다', async () => {
    fakeExtension({ hello: HELLO })
    renderSetup({ returnTo: RETURN })
    await tickUntil(backNote)
    const note = backNote() as HTMLElement
    hasAll(note, 'flex items-center gap-2 rounded-control bg-positive-soft px-4 py-3')
    const icon = note.querySelector(`path[d="${CHECK_D}"]`)?.closest('svg') as SVGElement
    expect(icon.getAttribute('aria-hidden')).toBe('true')
    hasAll(icon, 'text-positive')
    hasAll(within(note).getByText('5단계를 모두 마쳤어요.'), 'font-semibold text-ink')
    expect(isBefore(screen.getByRole('navigation', { name: '설정 안 메뉴' }), note)).toBe(true)
    expect(isBefore(note, stepList())).toBe(true)
    expect(screen.queryByText('준비됨')).toBeNull()
    expect(screen.queryByRole('link', { name: '청구로 가기' })).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('AC-603.2: 처음 등록을 마쳐 5단계가 모두 됨이 된 때부터 1.5초 뒤에 돌아간다', async () => {
    fakeExtension({ hello: HELLO, check: [NOT_REGISTERED, ALL_OK] })
    renderSetup({ returnTo: RETURN })
    await tickUntil(() => screen.queryByRole('button', { name: '처음 등록' }))
    await tick(3000)
    expect(backNote()).toBeNull()
    expect(router.replace).not.toHaveBeenCalled()

    fireEvent.click(button('처음 등록'))
    await tickUntil(backNote)
    await tick(1499)
    expect(router.replace).not.toHaveBeenCalled()
    await tick(1)
    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/dashboard')
  })

  it.each<[string, Answer]>([
    ['등록 없음', NOT_REGISTERED],
    ['의원 다름', MISMATCH],
    ['비트 읽기 실패', DB_FAILED],
    ['아직 확인하는 중', 'hold'],
  ])('AC-603.2: %s이면 안내도 이동도 없다', async (_name, answer) => {
    fakeExtension({ hello: HELLO, check: [answer] })
    renderSetup({ returnTo: RETURN })
    await notGoing()
    expect(screen.queryByText('준비됨')).toBeNull()
  })

  it('AC-603.2: 도우미 버전이 안 맞으면 안내도 이동도 없다', async () => {
    const fake = fakeExtension({ hello: helloWith({ helperVersion: '0.1.1' }) })
    renderSetup({ returnTo: RETURN })
    await notGoing()
    expect(fake.count('bit.check')).toBe(0)
    expectInfo(alertCard(), 'E-HELPER-OLD')
  })

  it('AC-603.2: 1.5초 안에 연결이 끊기면(5단계가 더는 모두 됨이 아니면) 돌아가지 않고 안내를 거둔다', async () => {
    const fake = fakeExtension({ hello: HELLO })
    renderSetup({ returnTo: RETURN })
    await tickUntil(backNote)
    await tick(500)
    act(() => fake.drop())
    await notGoing()
  })

  it('AC-603.2: 1.5초 안에 화면을 떠나면 나중에 끌려가지 않는다', async () => {
    fakeExtension({ hello: HELLO })
    const view = renderSetup({ returnTo: RETURN })
    await tickUntil(backNote)
    await tick(500)
    view.unmount()
    await tick(3000)
    expect(router.replace).not.toHaveBeenCalled()
  })

  it('AC-603.3: 돌아갈 곳 없이 연 화면은 5단계가 모두 됨이어도 그 자리에 머문다 — 지금의 "준비됨" 줄·[청구로 가기] 그대로', async () => {
    fakeExtension({ hello: HELLO })
    renderSetup()
    await tickUntil(() => screen.queryByText('준비됨'))
    await tick(3000)
    expect(router.replace).not.toHaveBeenCalled()
    expect(router.push).not.toHaveBeenCalled()
    expect(backNote()).toBeNull()
    expect(document.body.textContent).not.toContain('대시보드로 돌아가요')
    expect(screen.getByText('이 PC에서 청구 화면을 쓸 수 있어요.')).toBeTruthy()
    expect(screen.getByRole('link', { name: '청구로 가기' }).getAttribute('href')).toBe('/claim')
  })
})

// 도우미 업데이트 안내 (bit-dashboard REQ-604). 시안은 2단계 줄 안에 그렸지만 진짜 문제는 위 오류 상자가 맡는다(design.md '화면', ui-90 AC-412.3)
describe('AC-604.3 도우미 업데이트 순서', () => {
  const UPDATE_STEPS = [
    '[새 도우미 내려받기]를 눌러 precheck-helper-버전.zip을 받으세요.',
    '받은 zip을 오른쪽 클릭 → [모두 압축 풀기]로 푼 뒤, 푼 폴더의 install.cmd를 두 번 누르세요. "Windows의 PC 보호" 창이 뜨면 [추가 정보]를 누른 뒤 [실행]을 누르세요.',
    '설치가 끝나면 [다시 확인]을 누르세요. 크롬은 다시 켤 필요가 없어요.',
  ]

  it('AC-604.3: 도우미 버전 안 맞음 — 오류 상자가 "대시보드 숫자와 청구 화면을 쓸 수 없어요"를 말하고, 상자 안에 [새 도우미 내려받기] → zip 풀어 install.cmd → [다시 확인] 순서 3줄과 그 두 단추가 있다', async () => {
    fakeExtension({ hello: helloWith({ helperVersion: '0.1.1' }) })
    renderSetup()
    const box = await screen.findByRole('alert')
    expect(box.textContent).toContain('대시보드 숫자와 청구 화면을 쓸 수 없어요')
    expectInfo(box, 'E-HELPER-OLD')

    const list = within(box).getByRole('list')
    expect(list.tagName).toBe('OL')
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(UPDATE_STEPS)
    hasAll(list, 'grid list-decimal gap-1.5 pl-5 text-body text-ink-2')

    // 읽는 차례: 문구 → 오류 번호 → 순서 → 단추. 단추 이름은 순서 글이 부르는 이름 그대로다
    const actions = Array.from(box.querySelectorAll('a, button'))
    expect(actions.map((el) => el.textContent)).toEqual(['새 도우미 내려받기', '다시 확인'])
    expect(isBefore(within(box).getByText('오류 번호 E-HELPER-OLD'), list)).toBe(true)
    expect(isBefore(list, actions[0])).toBe(true)
    // 안내는 오류 상자 하나에만
    expect(guideOf(row(STEP_TITLES[1]))).toBeNull()
    expect(document.body.textContent?.split('install.cmd')).toHaveLength(2)
  })

  it.each<[string, () => void]>([
    ['의원 다름', () => void fakeExtension({ hello: HELLO, check: [MISMATCH] })],
    ['확장 버전 안 맞음', () => void fakeExtension({ hello: helloWith({ extensionVersion: '0.0.1' }) })],
  ])('AC-604.3: %s 오류 상자에는 도우미 순서가 없다', async (_name, setup) => {
    setup()
    renderSetup()
    const box = await screen.findByRole('alert')
    expect(within(box).queryByRole('list')).toBeNull()
    expect(box.textContent).not.toContain('install.cmd')
  })

  it('AC-604.3: 도우미가 아예 없을 때는 지금처럼 2단계 줄의 설치 안내이고 오류 상자가 없다', async () => {
    fakeExtension({ hello: { type: 'error', code: 'E-HELPER-MISSING' } })
    renderSetup()
    await waitFor(() => expect(guideOf(row(STEP_TITLES[1]))).not.toBeNull())
    expect(screen.queryByRole('alert')).toBeNull()
    expect(guideOf(row(STEP_TITLES[1]))?.textContent).toContain('[도우미 내려받기]를 눌러')
  })
})

describe('AC-006.4·AC-412.5 이 PC 값', () => {
  it('AC-005.15: 5단계가 됐는데 도우미에 기관기호가 없으면(번호 못 찾은 등록) "번호 없음 · 의원 이름"이다', async () => {
    fakeExtension({ hello: HELLO, check: [check(true, true, true, { institutionCode: undefined })] })
    renderSetup()
    await screen.findByText('준비됨')
    expect(pcValue('요양기관기호').textContent).toBe(`번호 없음 · ${CLINIC}`)
    expect(screen.queryByText('등록한 번호와 달라요')).toBeNull()
  })

  it('AC-006.4·AC-412.5: 기관기호는 뒤 4자리를 가리고 그 옆 의원 이름은 사이트의 이름이다, 확장·도우미는 Icon check "맞아요"(positive)', async () => {
    fakeExtension({ hello: HELLO })
    renderSetup()
    await screen.findByText('준비됨')
    expect(pcValue('요양기관기호').textContent).toBe(`1234**** · ${CLINIC}`)
    expect(document.body.textContent).not.toContain('12345678')
    for (const term of ['크롬 확장 프로그램', '도우미']) {
      const dd = pcValue(term)
      expect(dd.textContent, term).toBe('맞아요')
      hasAll(dd, 'text-positive font-medium')
      expect(dd.querySelector(`path[d="${CHECK_D}"]`), term).not.toBeNull()
    }
  })

  it('AC-006.4·AC-412.5: 등록이 없으면(기관기호 없음) 요양기관기호 칸은 "아직 없어요"', async () => {
    fakeExtension({ hello: HELLO, check: [NOT_REGISTERED] })
    renderSetup()
    await screen.findByRole('button', { name: '처음 등록' })
    expect(pcValue('요양기관기호').textContent).toBe('아직 없어요')
  })

  it('AC-006.4: 마지막 확인 시각은 한국 시각 "11월 4일 (수) 09:12" 모양', () => {
    expect(checkedAtText(new Date('2026-11-04T00:12:00Z'))).toBe('11월 4일 (수) 09:12')
    expect(checkedAtText(new Date('2026-10-31T15:05:00Z'))).toBe('11월 1일 (일) 00:05')
  })
})

describe('AC-006.6 오류 문구는 errors.ts에서, 원래 오류 내용은 안 보임', () => {
  it('AC-006.6·AC-412.1: 확장 연결이 예외(원래 글)로 실패해도 원래 글은 보이지 않고 처음 상태(할 차례)다', async () => {
    vi.stubGlobal('chrome', {
      runtime: {
        connect() {
          throw new Error(`Invalid extension id ${RAW}`)
        },
      },
    })
    renderSetup()
    await waitFor(() => expectTurn(row(STEP_TITLES[0])))
    expect(screen.getByText(NOTE[0])).toBeTruthy()
    expect(document.body.textContent).not.toContain(RAW)
  })

  it('AC-006.6: 도우미 답에 다른 칸(원래 오류 글)이 붙어 오면 쓰지 않고 E-BRIDGE-BAD-REPLY만 보인다', async () => {
    fakeExtension({ hello: HELLO, check: [{ type: 'error', code: 'E-BIT-DB-FAILED', message: RAW }] })
    renderSetup()
    await waitFor(() => expectInfo(row('비트 자료 읽기'), 'E-BRIDGE-BAD-REPLY'))
    expect(document.body.textContent).not.toContain(RAW)
  })

  it('AC-006.6: errors.ts에 없는 번호는 번호만 보이고 지어낸 문구가 없다', async () => {
    fakeExtension({ hello: HELLO, check: [check(true, 'E-BIT-SOMETHING-NEW', 'E-BIT-SOMETHING-NEW')] })
    renderSetup()
    await waitFor(() => expect(row('비트 자료 읽기').textContent).toContain('오류 번호 E-BIT-SOMETHING-NEW'))
    const guide = guideOf(row('비트 자료 읽기')) as HTMLElement
    const lines = Array.from(guide.querySelectorAll('p')).map((p) => p.textContent)
    expect(lines).toEqual(['오류 번호 E-BIT-SOMETHING-NEW'])
  })
})

// ui-90 TASK-5가 청구 폴더를 규칙 시험에 넣으며 가까운 단계로 고친 간격·공용 Icon. TASK-9가 짜임을 시안대로 바꿨다
describe('AC-408.2 그림은 공용 Icon, 간격은 단계 안', () => {
  it('AC-408.2·AC-412.3: 위 오류 상자의 아이콘은 Icon stop 16(negative·꾸밈, 첫 줄에 맞춰 위 2px) 하나이고 직접 그린 그림이 아니다, 상자 안 사이는 8px·안쪽 16px 12px', async () => {
    fakeExtension({ hello: HELLO, check: [MISMATCH] })
    renderSetup()
    await waitFor(() => expectInfo(alertCard(), 'E-BIT-HOSPITAL-MISMATCH'))
    const svgs = alertCard().querySelectorAll('svg')
    expect(svgs).toHaveLength(1)
    const stop = svgs[0]
    expect(stop.querySelector(`path[d="${STOP_D}"]`)).not.toBeNull()
    expect(stop.getAttribute('viewBox')).toBe('0 0 16 16')
    expect([stop.getAttribute('width'), stop.getAttribute('height')]).toEqual(['16', '16'])
    expect(stop.getAttribute('aria-hidden')).toBe('true')
    hasAll(stop, 'mt-0.5 shrink-0 text-negative')
    hasNone(stop, 'mt-0.75')
    hasAll(alertCard(), 'flex items-start gap-2 rounded-control bg-negative-soft px-4 py-3')
    hasNone(alertCard(), 'gap-2.5')
  })

  it('AC-408.2·AC-412.1: 할 차례 안내 상자는 canvas·안쪽 16px(폰 12px), 순서 목록은 왼쪽 20px·사이 6px·body ink-2', async () => {
    noExtension()
    renderSetup({ extensionStoreUrl: null })
    await waitFor(() => expectTurn(row(STEP_TITLES[0])))
    const guide = guideOf(row(STEP_TITLES[0])) as HTMLElement
    hasAll(guide, 'mt-3 rounded-control bg-canvas p-4 max-md:p-3')
    hasNone(guide, 'bg-negative-soft px-3.5')
    const steps = within(guide).getByRole('list')
    hasAll(steps, 'grid list-decimal gap-1.5 pl-5 text-body text-ink-2')
    hasNone(steps, 'pl-4.5')
  })

  it('AC-408.2·AC-412.5: "준비됨" 줄·새 도우미 줄은 사이 8px, \'이렇게 지켜요\' 목록은 왼쪽 20px·사이 8px·body ink-2', async () => {
    fakeExtension({ hello: helloWith({ helperVersion: '0.3.0' }) })
    renderSetup()
    const ready = (await screen.findByText('준비됨')).parentElement as HTMLElement
    const update = screen.getByText('새 도우미가 있어요.').parentElement as HTMLElement
    for (const line of [ready, update]) {
      hasAll(line, 'flex flex-wrap items-center gap-2 rounded-control border border-line bg-surface px-4 py-3')
      hasNone(line, 'gap-2.5')
    }
    const keep = screen.getByText(KEEP[0]).closest('ul') as HTMLElement
    hasAll(keep, 'grid list-disc gap-2 pl-5 text-body text-ink-2')
    hasNone(keep, 'pl-4.5 text-small')
  })
})

// 받기 단추를 웹앱 보관함으로 (helper-download REQ-5103, 시안 docs/mockups/helper-download ?s=setup·none·update·ext).
// 순서 글은 그대로이고 단추만 바뀐다. 보관함은 위 installStore 가짜다
describe('AC-5103.1·AC-5103.3 비트 PC 연결의 웹앱 받기 단추', () => {
  it.each<[string, () => void, string, string, typeof HELPER_FILE | typeof EXTENSION_FILE]>([
    ['처음(확장 없음) — 1단계 [확장 내려받기]', noExtension, '확장 내려받기', EXTENSION_META, EXTENSION_FILE],
    ['도우미 없음 — 2단계 [도우미 내려받기]', () => void fakeExtension({ hello: { type: 'error', code: 'E-HELPER-MISSING' } }), '도우미 내려받기', HELPER_META, HELPER_FILE],
    ['도우미 버전 안 맞음 — 위 상자 [새 도우미 내려받기]', () => void fakeExtension({ hello: helloWith({ helperVersion: '0.0.9' }) }), '새 도우미 내려받기', HELPER_META, HELPER_FILE],
    ['확장 버전 안 맞음 — 위 상자 [확장 내려받기]', () => void fakeExtension({ hello: helloWith({ extensionVersion: '0.0.9' }) }), '확장 내려받기', EXTENSION_META, EXTENSION_FILE],
  ])('AC-5103.1·AC-8109.4: %s를 누르면 그 종류 파일로 downloadInstallFile을 한 번 부르고, 옆 글 뒤에 [다시 확인]이 온다', async (_name, arrange, name, meta, file) => {
    arrange()
    renderSetup()
    await screen.findByText(meta)
    const get = expectDownload(document.body, name, meta)
    expect(isBefore(get.nextElementSibling as Element, button('다시 확인'))).toBe(true)
    await userEvent.setup().click(get)
    expect(installStore.download).toHaveBeenCalledTimes(1)
    expect(installStore.download).toHaveBeenCalledWith(file)
    // 목록은 화면에서 한 번 읽는다
    expect(installStore.latest).toHaveBeenCalledTimes(1)
  })

  it("AC-5103.1·AC-8109.4: 올린 파일이 없으면 [도우미 내려받기]는 눌리지 않고 옆에 '아직 받을 파일이 없어요. 관리자에게 알려 주세요.' — 순서 글은 그대로", async () => {
    installStore.latest.mockResolvedValue({ helper: null, extension: EXTENSION_FILE })
    fakeExtension({ hello: { type: 'error', code: 'E-HELPER-MISSING' } })
    renderSetup()
    const second = await waitFor(() => {
      const li = row('도우미 설치')
      within(li).getByText(NO_FILE)
      return li
    })
    const get = within(second).getByRole('button', { name: '도우미 내려받기' }) as HTMLButtonElement
    expect(get.disabled).toBe(true)
    expect(get.nextElementSibling?.textContent).toBe(NO_FILE)
    expect(second.textContent).toContain('[도우미 내려받기]를 눌러 precheck-helper-버전.zip을 받으세요.')
    expect((within(second).getByRole('button', { name: '다시 확인' }) as HTMLButtonElement).disabled).toBe(false)
    await userEvent.setup().click(get)
    expect(installStore.download).not.toHaveBeenCalled()
  })

  it('AC-5103.1: 웹스토어 주소가 있으면 [확장 설치하러 가기] 링크 그대로이고 받기 단추·목록 읽기가 없다', async () => {
    noExtension()
    renderSetup({ extensionStoreUrl: STORE })
    await screen.findByRole('link', { name: '확장 설치하러 가기' })
    expect(screen.queryByRole('button', { name: '확장 내려받기' })).toBeNull()
    expect(installStore.latest).not.toHaveBeenCalled()
  })

  it('AC-5103.3: 받기가 실패하면 그 단계 안내 상자 안 단추 가까이에 E-INSTALL-DOWNLOAD-FAILED 안내(무엇이·어떻게·번호)가 보이고 원래 글은 없다', async () => {
    installStore.download.mockRejectedValue(new Error(RAW))
    fakeExtension({ hello: { type: 'error', code: 'E-HELPER-MISSING' } })
    renderSetup()
    await screen.findByText(HELPER_META)
    const guide = guideOf(row('도우미 설치')) as HTMLElement
    await userEvent.setup().click(within(guide).getByRole('button', { name: '도우미 내려받기' }))
    const alert = await within(guide).findByRole('alert')
    expectInfo(alert, 'E-INSTALL-DOWNLOAD-FAILED')
    expect(document.body.textContent).not.toContain(RAW)
    expect(screen.getAllByText(/오류 번호/)).toHaveLength(1)
  })

  it('AC-5103.3: 목록 읽기가 실패하면 받기 단추는 눌리지 않고 그 자리에 E-INSTALL-READ-FAILED 안내가 보인다', async () => {
    installStore.latest.mockRejectedValue(new Error(RAW))
    noExtension()
    renderSetup()
    await waitFor(() => expectTurn(row(STEP_TITLES[0])))
    const guide = guideOf(row(STEP_TITLES[0])) as HTMLElement
    const alert = await within(guide).findByRole('alert')
    expectInfo(alert, 'E-INSTALL-READ-FAILED')
    expect((within(guide).getByRole('button', { name: '확장 내려받기' }) as HTMLButtonElement).disabled).toBe(true)
    expect(within(guide).getByRole('button', { name: '다시 확인' })).toBeTruthy()
    expect(document.body.textContent).not.toContain(RAW)
  })
})

// 데스크로 연 비트 PC 연결 화면 (desk-setup REQ-7002, design.md 3절, 시안 docs/mockups/desk-setup ③).
// 데스크인지는 앱 틀의 RoleProvider(useDesk)로 안다 — 앱 틀처럼 RoleProvider desk로 감싸 그린다.
// 다른 점은 머리(제목 '비트 PC 연결', 안쪽 메뉴 없음)와 데스크가 못 여는 청구로 가는 두 곳('준비됨' 줄, busy 카드)뿐이다
describe('AC-7002.1·AC-7002.2 데스크로 연 연결 화면', () => {
  const DESK_CLINIC = '다라 정형외과의원'
  const renderAs = (desk: boolean, props: Partial<Parameters<typeof SetupScreen>[0]> = {}) =>
    render(
      <RoleProvider desk={desk}>
        <SetupScreen clinicName={desk ? DESK_CLINIC : CLINIC} {...props} />
      </RoleProvider>,
    )
  const hrefs = () => screen.queryAllByRole('link').map((a) => a.getAttribute('href'))

  it("AC-7002.1: 데스크면 제목(h1)은 '비트 PC 연결' 하나이고 안쪽 메뉴(설정 안 메뉴)와 설정 화면(/settings) 링크가 없다", async () => {
    fakeExtension({ hello: HELLO })
    renderAs(true)
    await screen.findByText('준비됨')
    const h1s = screen.getAllByRole('heading', { level: 1 })
    expect(h1s.map((h) => h.textContent)).toEqual(['비트 PC 연결'])
    hasAll(h1s[0], 'text-headline-page font-semibold text-ink')
    expect(screen.queryByRole('heading', { level: 1, name: '설정' })).toBeNull()
    expect(screen.queryByRole('navigation', { name: '설정 안 메뉴' })).toBeNull()
    expect(screen.queryAllByRole('navigation')).toEqual([])
    expect(hrefs()).not.toContain('/settings')
    expect(hrefs()).not.toContain('/claim/setup')
  })

  it("AC-7002.1: 데스크면 다 준비됐을 때 '준비됨' 줄 글이 '이 PC에서 수납일지 장부를 볼 수 있어요.'이고 단추는 [수납일지로 가기](/sunap, 같은 작은 주 단추) — 청구로 가는 글·링크가 없다", async () => {
    fakeExtension({ hello: HELLO })
    renderAs(true)
    const ready = (await screen.findByText('준비됨')).parentElement as HTMLElement
    expect(within(ready).getByText('이 PC에서 수납일지 장부를 볼 수 있어요.')).toBeTruthy()
    const go = within(ready).getByRole('link', { name: '수납일지로 가기' })
    expect(go.getAttribute('href')).toBe('/sunap')
    hasAll(go, `${ds.button.primarySmall} no-underline`)
    expect(within(ready).getByText(/^마지막 확인 \d{1,2}월 \d{1,2}일/)).toBeTruthy()
    expect(screen.queryByText('이 PC에서 청구 화면을 쓸 수 있어요.')).toBeNull()
    expect(screen.queryByRole('link', { name: '청구로 가기' })).toBeNull()
    expect(hrefs()).toEqual(['/sunap'])
    expect(primaries()).toEqual([go])
    // '이 PC' 옆 의원 이름은 받은 데스크 병원 이름
    expect(pcValue('요양기관기호').textContent).toBe(`1234**** · ${DESK_CLINIC}`)
  })

  it('AC-7002.1: 데스크면 다른 창이 연결을 쓰는 중(busy) 카드에 [다시 확인]만 있고 [건수만 보기](/claim)가 없다', async () => {
    const fake = fakeExtension({ hello: 'busy' })
    await drawPastBusyRetries(() => renderAs(true))
    const card = await screen.findByRole('alert')
    await waitFor(() => expectInfo(card, 'E-BRIDGE-BUSY'))
    expect(within(card).queryByRole('link', { name: '건수만 보기' })).toBeNull()
    expect(screen.queryAllByRole('link')).toEqual([])
    expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual(['비트 PC 연결'])
    expect(screen.queryByRole('navigation', { name: '설정 안 메뉴' })).toBeNull()
    expect(screen.queryByRole('list', { name: '준비 순서' })).toBeNull()
    await userEvent.setup().click(within(card).getByRole('button', { name: '다시 확인' }))
    await waitFor(() => expect(fake.ports).toHaveLength(BUSY_RETRY_MS.length + 2))
  })

  it('AC-7002.1: 데스크면 안내·단계·[확장 내려받기]·[도우미 내려받기]·연결 확인은 원장 화면과 같다', async () => {
    const seen = async (desk: boolean, arrange: () => void, meta: string) => {
      arrange()
      renderAs(desk)
      await screen.findByText(meta)
      const out = {
        steps: stepList().textContent,
        buttons: screen.getAllByRole('button').map((b) => b.textContent),
        note: NOTE.map((t) => screen.queryByText(t) !== null),
        pc: pcPanel().textContent,
        keep: screen.getByRole('region', { name: '이렇게 지켜요' }).textContent,
      }
      cleanup()
      vi.unstubAllGlobals()
      return out
    }
    const helperMissing = () => void fakeExtension({ hello: { type: 'error', code: 'E-HELPER-MISSING' } })
    for (const [arrange, meta] of [
      [noExtension, EXTENSION_META],
      [helperMissing, HELPER_META],
    ] as const) {
      const owner = await seen(false, arrange, meta)
      const desk = await seen(true, arrange, meta)
      expect(desk).toEqual(owner)
    }
    // 처음(확장 없음): 맨 위 안내 두 줄과 1단계 [확장 내려받기]가 데스크에게도 있다
    noExtension()
    renderAs(true)
    await screen.findByText(EXTENSION_META)
    for (const t of NOTE) expect(screen.getByText(t)).toBeTruthy()
    const get = expectDownload(row(STEP_TITLES[0]), '확장 내려받기', EXTENSION_META)
    await userEvent.setup().click(get)
    expect(installStore.download).toHaveBeenCalledWith(EXTENSION_FILE)
  })

  it("AC-7002.2: 원장(RoleProvider desk={false})이면 지금과 같다 — 제목 '설정'과 안쪽 메뉴([설정]·[비트 PC 연결]), '준비됨' 줄 [청구로 가기]", async () => {
    fakeExtension({ hello: HELLO })
    renderAs(false)
    await screen.findByText('준비됨')
    expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual(['설정'])
    const sub = screen.getByRole('navigation', { name: '설정 안 메뉴' })
    expect(within(sub).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['설정', '/settings'],
      ['비트 PC 연결', '/claim/setup'],
      ['구글 캘린더새', '/settings/google-calendar'],
    ])
    expect(screen.getByText('이 PC에서 청구 화면을 쓸 수 있어요.')).toBeTruthy()
    expect(screen.getByRole('link', { name: '청구로 가기' }).getAttribute('href')).toBe('/claim')
    expect(screen.queryByText('이 PC에서 수납일지 장부를 볼 수 있어요.')).toBeNull()
    expect(screen.queryByRole('link', { name: '수납일지로 가기' })).toBeNull()
  })

  it('AC-7002.2: 원장이면 busy 카드에 지금처럼 [건수만 보기](/claim)가 있다', async () => {
    fakeExtension({ hello: 'busy' })
    await drawPastBusyRetries(() => renderAs(false))
    const card = await screen.findByRole('alert')
    await waitFor(() => expectInfo(card, 'E-BRIDGE-BUSY'))
    expect(within(card).getByRole('link', { name: '건수만 보기' }).getAttribute('href')).toBe('/claim')
    expect(screen.getByRole('heading', { level: 1, name: '설정' })).toBeTruthy()
  })
})

// 비트가 아닌 병원의 비트 PC 연결 화면 (emr-choice REQ-7104, design.md 5절, 시안 docs/mockups/emr-choice ③).
// 병원 정보를 읽었고(ready) 쓰는 EMR이 'bit'가 아니면 머리 아래에 안내 상자 하나만 있다. 도우미 연결은 그대로 돌지만 화면에 쓰지 않는다.
// 글자는 요구사항 글을 그대로 적어 맞춘다(lib/clinic/emrText.ts의 값을 다시 쓰지 않는다)
describe('AC-7104.1·AC-7104.2 비트가 아닌 병원의 연결 화면', () => {
  const viewOf = (state: ClinicProfileState, emr: EmrKind, saved = true): ClinicProfileView => ({
    state,
    profile: { ...defaultProfile(), emr },
    saved,
    signupName: CLINIC,
    signupPhone: null,
    name: CLINIC,
    logoDataUrl: null,
    reload: () => {},
  })
  const NON_BIT = [
    { emr: 'uisarang', title: '의사랑 연결은 준비하고 있어요', ro: '의사랑으로' },
    { emr: 'egis', title: '이지스 연결은 준비하고 있어요', ro: '이지스로' },
    { emr: 'other', title: '우리 병원 EMR은 아직 연결할 수 없어요', ro: '그 밖의 EMR로' },
  ] as const
  const sayOf = (ro: string) => [
    `우리 병원은 쓰는 EMR이 ${ro} 되어 있어요. 이 화면은 비트를 쓰는 PC를 연결하는 곳이라, 지금은 쓸 일이 없어요.`,
    '비트를 쓰고 있다면 설정 → 병원 정보에서 쓰는 EMR을 비트로 바꿔 주세요.',
  ]
  const DESK_SAY = '원장님 계정에서 바꿀 수 있어요.'
  const CHANGE = '쓰는 EMR 바꾸기'
  const renderAs = (desk: boolean) =>
    render(
      <RoleProvider desk={desk}>
        <SetupScreen clinicName={CLINIC} />
      </RoleProvider>,
    )
  // 도우미 답(setTimeout 0)이 다 올 때까지 기다린다
  const settle = () => act(() => new Promise((r) => setTimeout(r, 30)))
  // 세 가지 연결 상태: 확장 없음(맨 위 안내·[확장 내려받기] 자리), 다 붙고 새 도우미 있음('준비됨'·'새 도우미' 줄 자리), 다른 창이 쓰는 중(busy 카드 자리)
  const ARRANGE = [
    ['확장 없음', () => noExtension()],
    ['준비됨 + 새 도우미', () => void fakeExtension({ hello: helloWith({ helperVersion: '0.3.0' }) })],
    ['다른 창이 쓰는 중', () => void fakeExtension({ hello: 'busy' })],
  ] as const

  /** 안내 상자 말고 연결 화면의 것이 하나도 없다 */
  function expectOnlyBox(label: string) {
    expect(screen.queryByRole('list', { name: '준비 순서' }), label).toBeNull()
    expect(screen.queryByRole('region', { name: '이 PC' }), label).toBeNull()
    expect(screen.queryByRole('region', { name: '이렇게 지켜요' }), label).toBeNull()
    expect(screen.queryByRole('alert'), label).toBeNull()
    expect(screen.queryAllByRole('button'), label).toEqual([])
    const gone = [...NOTE, '준비됨', '새 도우미가 있어요.', '확장 내려받기', '도우미 내려받기', '새 도우미 내려받기', '건수만 보기', '청구로 가기', '수납일지로 가기']
    for (const t of gone) expect(screen.queryByText(t), `${label} ${t}`).toBeNull()
    expect(document.body.textContent, label).not.toContain(HELPER_META)
    expect(document.body.textContent, label).not.toContain(EXTENSION_META)
  }

  afterEach(() => {
    cleanup()
    clinic.view = null
  })

  it("AC-7104.1: 원장 × 의사랑·이지스·그 밖의 EMR — 머리는 제목 '설정'과 안쪽 메뉴 그대로, 그 아래 안내 상자 하나(제목·글 둘·[쓰는 EMR 바꾸기] /settings)만 있다", async () => {
    for (const { emr, title, ro } of NON_BIT) {
      for (const [state, arrange] of ARRANGE) {
        const label = `${emr} ${state}`
        arrange()
        clinic.view = viewOf('ready', emr)
        const { container } = renderAs(false)
        await settle()

        expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent), label).toEqual(['설정'])
        const sub = screen.getByRole('navigation', { name: '설정 안 메뉴' })
        expect(within(sub).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')]), label).toEqual([
          ['설정', '/settings'],
          ['비트 PC 연결', '/claim/setup'],
          ['구글 캘린더새', '/settings/google-calendar'],
        ])
        // 머리 아래에는 상자 하나만
        const root = container.firstElementChild as HTMLElement
        expect(root.children, label).toHaveLength(2)
        const box = screen.getByRole('region', { name: title })
        expect(root.children[1], label).toBe(box)
        expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent), label).toEqual([title])
        for (const t of sayOf(ro)) expect(within(box).getByText(t), `${label} ${t}`).toBeTruthy()
        const change = within(box).getByRole('link', { name: CHANGE })
        expect(change.getAttribute('href'), label).toBe('/settings')
        expect(isSecondary(change), label).toBe(true)
        expect(primaries(), label).toEqual([])
        expect(screen.queryByText(DESK_SAY), label).toBeNull()
        expect(screen.getAllByRole('link'), label).toHaveLength(4)
        expectOnlyBox(label)

        cleanup()
        vi.unstubAllGlobals()
      }
    }
  })

  it("AC-7104.1: 데스크 × 의사랑·이지스·그 밖의 EMR — 머리는 제목 '비트 PC 연결' 하나 그대로, 상자에는 단추 대신 '원장님 계정에서 바꿀 수 있어요.'", async () => {
    for (const { emr, title, ro } of NON_BIT) {
      for (const [state, arrange] of ARRANGE) {
        const label = `${emr} ${state}`
        arrange()
        clinic.view = viewOf('ready', emr)
        const { container } = renderAs(true)
        await settle()

        expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent), label).toEqual(['비트 PC 연결'])
        expect(screen.queryAllByRole('navigation'), label).toEqual([])
        const root = container.firstElementChild as HTMLElement
        expect(root.children, label).toHaveLength(2)
        const box = screen.getByRole('region', { name: title })
        expect(root.children[1], label).toBe(box)
        for (const t of [...sayOf(ro), DESK_SAY]) expect(within(box).getByText(t), `${label} ${t}`).toBeTruthy()
        expect(screen.queryAllByRole('link'), label).toEqual([])
        expect(screen.queryByText(CHANGE), label).toBeNull()
        expectOnlyBox(label)

        cleanup()
        vi.unstubAllGlobals()
      }
    }
  })

  it('AC-7104.1: 비트가 아니어도 도우미 연결은 그대로 돈다(hello 뒤 bit.check) — 화면에만 쓰지 않는다', async () => {
    const fake = fakeExtension({ hello: HELLO })
    clinic.view = viewOf('ready', 'egis')
    renderAs(false)
    await waitFor(() => expect(fake.count('bit.check')).toBe(1))
    await settle()
    expect(screen.getByRole('region', { name: '이지스 연결은 준비하고 있어요' })).toBeTruthy()
    expectOnlyBox('egis')
  })

  it("AC-7104.2: 쓰는 EMR이 'bit'이거나 병원 정보를 읽는 중·읽기 실패·줄 없음이면 연결 화면은 지금과 같다(원장·데스크)", async () => {
    const cases: [string, ClinicProfileView][] = [
      ['bit 저장됨', viewOf('ready', 'bit')],
      ['줄 없음', viewOf('ready', 'bit', false)],
      // 읽는 중·실패는 받은 값이 무엇이든 'bit'처럼 돈다
      ['읽는 중', viewOf('loading', 'uisarang', false)],
      ['읽기 실패', viewOf('failed', 'other', false)],
    ]
    for (const [name, view] of cases) {
      for (const desk of [false, true]) {
        const label = `${name} ${desk ? '데스크' : '원장'}`
        fakeExtension({ hello: HELLO })
        clinic.view = view
        renderAs(desk)
        await screen.findByText('준비됨')
        expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent), label).toEqual([desk ? '비트 PC 연결' : '설정'])
        expect(rows().map((li) => li.querySelector('h3')?.textContent), label).toEqual(STEP_TITLES)
        expect(screen.getByRole('region', { name: '이 PC' }), label).toBeTruthy()
        expect(screen.getByRole('link', { name: desk ? '수납일지로 가기' : '청구로 가기' }), label).toBeTruthy()
        for (const { title } of NON_BIT) expect(screen.queryByText(title), label).toBeNull()
        expect(screen.queryByRole('link', { name: CHANGE }), label).toBeNull()
        expect(screen.queryByText(DESK_SAY), label).toBeNull()
        expect(document.body.textContent, label).not.toContain('지금은 쓸 일이 없어요')

        cleanup()
        vi.unstubAllGlobals()
      }
    }
    // 확장 없음도 지금처럼 맨 위 안내와 [확장 내려받기]
    noExtension()
    clinic.view = viewOf('ready', 'bit')
    renderAs(false)
    await screen.findByText(EXTENSION_META)
    for (const t of NOTE) expect(screen.getByText(t)).toBeTruthy()
  })
})

// claim-learn 연결 길(REQ-9313, design.md 11절): 주소의 from·why는 화면이 브라우저 주소에서 읽는다(정해진 값만)
describe('AC-9313.1 청구에서 옴 띠', () => {
  const at = (search: string) => window.history.replaceState(null, '', `/claim/setup${search}`)
  afterEach(() => at(''))
  const BAND = (why: string) => `청구 점검을 하려면 이 PC 연결을 먼저 마쳐야 해요. (${why})`

  it.each([
    ['no-helper', '도우미가 없어요'],
    ['update-helper', '도우미를 업데이트해야 해요'],
    ['update-extension', '확장을 업데이트해야 해요'],
    ['disconnected', '도우미 연결이 끊겼어요'],
  ])('AC-9313.1: 청구에서 %s로 옮겨 왔으면 맨 위에 "청구에서 옴" 띠(까닭 한 줄)가 있다', async (why, text) => {
    at(`?from=claim&why=${why}`)
    fakeExtension({ hello: { type: 'error', code: 'E-HELPER-MISSING' } })
    const { container } = renderSetup()
    const band = await screen.findByText(BAND(text))
    // 맨 위: 화면의 첫 요소이고 제목보다 앞이다
    expect(container.firstElementChild?.firstElementChild).toBe(band)
    expect(isBefore(band, screen.getByRole('heading', { level: 1 }))).toBe(true)
    hasAll(band, 'bg-warning-soft')
  })

  it('AC-9313.1: 연결 화면을 직접 열었거나 까닭이 정해진 값이 아니면 띠가 없고, 주소 글을 그대로 그리지 않는다', async () => {
    for (const search of ['', '?from=claim', '?from=claim&why=%EB%A7%88%EC%9D%8C%EB%8C%80%EB%A1%9C', '?from=other&why=no-helper', '?next=dashboard']) {
      at(search)
      fakeExtension({ hello: HELLO })
      renderSetup()
      await screen.findByText('준비됨')
      expect(document.body.textContent, search).not.toContain('청구 점검을 하려면')
      expect(document.body.textContent, search).not.toContain('마음대로')
      cleanup()
      vi.unstubAllGlobals()
    }
  })

  it('AC-9313.1: 다른 창 카드(busy)에도 띠가 맨 위에 있다', async () => {
    at('?from=claim&why=disconnected')
    fakeExtension({ hello: 'busy' })
    await drawPastBusyRetries(() => renderSetup())
    await screen.findByRole('alert')
    expect(screen.getByText(BAND('도우미 연결이 끊겼어요'))).toBeTruthy()
  })
})

describe('AC-9313.3 확장 단계의 새로 고침', () => {
  const REFRESH = '확장을 설치했으면 이 화면을 새로 고쳐야 알아봐요.'

  it.each([
    ['웹앱 보관함', {}],
    ['웹스토어 주소', { extensionStoreUrl: STORE }],
  ] as const)('AC-9313.3: 확장 단계 안내(%s)에 "새로 고침" 글과 [이 화면 새로 고침]이 있고, 누르면 이 화면을 새로 연다', async (_name, props) => {
    const reload = vi.fn()
    noExtension()
    vi.stubGlobal('location', { origin: 'http://localhost:3000', href: 'http://localhost:3000/claim/setup', pathname: '/claim/setup', search: '', reload })
    renderSetup(props)
    const first = row(STEP_TITLES[0])
    await waitFor(() => expectTurn(first))
    expect(within(first).getByText(REFRESH)).toBeTruthy()
    const again = within(first).getByRole('button', { name: '이 화면 새로 고침' })
    expect(isSecondary(again)).toBe(true)
    // 안내 상자 안 단추 둘(받기·[다시 확인])은 그대로다(AC-412.6)
    expect(Array.from(guideOf(first)!.querySelectorAll('a, button'))).toHaveLength(2)
    await userEvent.setup().click(again)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('AC-9313.3: 확장 단계가 끝났으면(도우미 단계 차례) 새로 고침 글이 없다', async () => {
    fakeExtension({ hello: { type: 'error', code: 'E-HELPER-MISSING' } })
    renderSetup()
    await screen.findByText(HELPER_META)
    expect(screen.queryByText(REFRESH)).toBeNull()
    expect(screen.queryByRole('button', { name: '이 화면 새로 고침' })).toBeNull()
  })
})

describe('AC-9313.4 다시 등록 모양(?from=store)', () => {
  const at = (search: string) => window.history.replaceState(null, '', `/claim/setup${search}`)
  afterEach(() => at(''))

  it('AC-9313.4: 등록이 되어 있어도 ?from=store면 요양기관기호 단계에 [처음 등록]이 있고, 누르면 bit.register 뒤 다시 확인해 준비됨이 된다', async () => {
    at('?from=store')
    const fake = fakeExtension({ hello: HELLO })
    renderSetup()
    const hospital = row(STEP_TITLES[4])
    const first = await within(hospital).findByRole('button', { name: '처음 등록' })
    // 이 장면도 주 단추는 하나다([청구로 가기] 줄은 등록한 뒤에 보인다)
    expect(primaries()).toEqual([first])
    expect(screen.queryByText('준비됨')).toBeNull()
    await userEvent.setup().click(first)
    await waitFor(() => expect(fake.count('bit.register')).toBe(1))
    await screen.findByText('준비됨')
    expect(fake.sent).toEqual(['hello', 'bit.check', 'bit.register', 'bit.check'])
    expect(screen.queryByRole('button', { name: '처음 등록' })).toBeNull()
  })

  it('AC-9313.4: 주소에 from=store가 없으면 등록된 PC에 [처음 등록]이 없다(지금 그대로)', async () => {
    fakeExtension({ hello: HELLO })
    renderSetup()
    await screen.findByText('준비됨')
    expect(screen.queryByRole('button', { name: '처음 등록' })).toBeNull()
  })
})

// ── 확장 없이 바로 잇기(spec helper-direct REQ-10807 · AC-10804.6, 시안 docs/mockups/helper-direct ?s=prompt·denied·nohelper·ready·updating·oldhelper·ext) ──
// 진짜 useBridge({allowPrompt: true}) · connectHelper · connectBridge에 가짜 크롬 허용 상태(navigator.permissions)와 가짜 도우미 창구(전역 WebSocket)만 넣는다
const DIRECT_TITLES = ['크롬에서 허용', '도우미 설치', '연결', '비트 자료 읽기', '요양기관기호 확인']
const DIRECT_DESCS = [
  '처음 한 번, 크롬이 "이 기기의 다른 앱과 서비스에 접근"을 물어요. [허용]을 누르면 우리 사이트가 이 PC의 도우미와 이야기해요.',
  '비트를 읽고 메모를 넣는 윈도우 프로그램이에요. 한 번만 설치하면 새 판은 저절로 바뀌어요. 설치할 때 윈도우가 경고를 띄워도 정상이에요.',
  '우리 사이트와 도우미가 이어졌는지 봐요.',
  STEP_DESCS[3],
  STEP_DESCS[4],
]
const DIRECT_KEEP = [KEEP[0], KEEP[1], '도우미는 이 비트 PC 한 대에만 설치해요.']
const DIRECT_PC_TERMS = ['도우미', '요양기관기호', '마지막 확인']
const ASKING_LINE = '주소창 아래에 뜬 크롬 창에서 [허용]을 눌러 주세요.'
const ALLOW_GUIDE = "크롬이 막아 두었어요. 주소창 왼쪽 아이콘 → [사이트 설정]에서 '로컬 네트워크 액세스'를 [허용]으로 바꾼 뒤 [다시 확인]을 눌러 주세요."
const INSTALL_DIRECT = '내려받은 파일을 풀고 install.cmd를 두 번 누르세요. 설치가 끝나면 도우미가 저절로 켜지고, 컴퓨터를 켤 때마다 저절로 켜져요.'
// 시험은 웹이 아는 최신 도우미를 0.4.0으로 둔다(위 versions 가짜)
const UPDATING_LINE = '도우미가 곧 저절로 새 판(0.4.0)으로 바뀌어요. 따로 할 일은 없어요.'
const EXT_NOT_NEEDED = '이제 크롬 확장 프로그램은 없어도 돼요. 지우면 크롬이 처음 한 번 [허용]을 물어요.'
const AUTO_NEXT = '이번 판을 설치하면 다음부터는 저절로 바뀌어요.'

let restoreLoopback = () => {}
/** 확장 없음 + 크롬 허용 상태 + 가짜 도우미 창구(hello는 바로 잇기 세 칸, bit.check는 다 됨) */
function fakeDirect(permission: LoopbackState, more: Pick<HelperScript, 'connect'> & { helperVersion?: string } = {}) {
  noExtension()
  const loopback = fakeLoopback(permission)
  restoreLoopback = loopback.restore
  const hello = { type: 'result', data: { ...DIRECT_HELLO, helperVersion: more.helperVersion ?? DIRECT_HELLO.helperVersion } }
  const helper = installFakeHelper({ connect: more.connect, answer: answerBy({ hello: [hello], 'bit.check': [ALL_OK] }) })
  return { loopback, helper }
}
const chipText = (title: string) => chipOf(row(title))?.textContent
/** 정보 한 줄(준비됨 줄 아래, 시안 '.line'): 지금 '새 도우미가 있어요' 줄과 같은 모양 */
const INFO_LINE = 'flex flex-wrap items-center gap-2 rounded-control border border-line bg-surface px-4 py-3'

describe('AC-10807 확장 없이 바로 잇는 비트 PC 연결 화면', () => {
  afterEach(() => {
    restoreLoopback()
    restoreLoopback = () => {}
  })

  it('AC-10807.1: 확장 없이 열면 단계는 크롬에서 허용 → 도우미 설치 → 연결 → 비트 자료 읽기 → 요양기관기호 확인이고 설명은 시안 글 그대로다', async () => {
    fakeDirect('granted')
    renderSetup()
    await screen.findByText('준비됨')
    expect(rows().map((li) => within(li).getByRole('heading', { level: 3 }).textContent)).toEqual(DIRECT_TITLES)
    expect(rows().map((li) => li.querySelector('p')?.textContent)).toEqual(DIRECT_DESCS)
    expect(screen.getByText('5단계')).toBeTruthy()
  })

  it('AC-10807.2·AC-10804.6: 크롬이 묻는 중(asking)이면 창구를 열어 두고 1단계 "확인 중" 아래 상자 없는 한 줄, 2~5단계는 "대기"다', async () => {
    const { helper } = fakeDirect('prompt', { connect: 'hold' })
    renderSetup()
    await waitFor(() => expect(chipText(DIRECT_TITLES[0])).toBe('확인 중'))
    expect(helper.sockets).toHaveLength(1)
    const first = row(DIRECT_TITLES[0])
    expect(chipOf(first)?.getAttribute('class')).toBe(ds.chip.accent)
    const line = within(first).getByText(ASKING_LINE)
    expect(line.tagName).toBe('P')
    hasAll(line, 'mt-3 text-body font-medium text-ink')
    expect(guideOf(first)).toBeNull()
    expect(within(first).queryAllByRole('button')).toHaveLength(0)
    DIRECT_TITLES.slice(1).forEach((title, i) => {
      expect(chipText(title), title).toBe('대기')
      expect(row(title).textContent, title).toBe(`${i + 2}${title}대기${DIRECT_DESCS[i + 1]}`)
    })
    // 맨 위 안내(비트 PC의 크롬에서 열어요)는 확장 없이 처음일 때 보인다
    expect(screen.getByText(NOTE[0])).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('AC-10807.3: 크롬이 막았으면(not-allowed) 1단계 "할 차례" 안내 상자에 시안 글과 [다시 확인](보조), 창구는 열지 않고 빨강이 없다', async () => {
    const { helper } = fakeDirect('denied')
    renderSetup()
    await waitFor(() => expectTurn(row(DIRECT_TITLES[0])))
    const first = row(DIRECT_TITLES[0])
    const guide = guideOf(first) as HTMLElement
    expect(guide).toBeTruthy()
    expect(guide.querySelector('p')?.textContent).toBe(ALLOW_GUIDE)
    const again = within(guide).getByRole('button', { name: '다시 확인' })
    hasAll(again, ds.button.secondary)
    expect(within(guide).getAllByRole('button')).toEqual([again])
    for (const title of DIRECT_TITLES.slice(1)) expect(chipText(title), title).toBe('대기')
    expect(helper.sockets).toHaveLength(0)
    expect(screen.getByText(NOTE[0])).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(document.body.querySelectorAll(`[class="${ds.chip.negative}"]`)).toHaveLength(0)
    expect(document.body.textContent).not.toContain('오류 번호')
  })

  it('AC-10807.3·AC-10804.6: 막혀 있다가 크롬에서 허용으로 바꾸고 [다시 확인]을 누르면 허용을 새로 알아 와 창구를 열고 준비됨이 된다', async () => {
    const { loopback, helper } = fakeDirect('denied')
    renderSetup()
    await waitFor(() => expectTurn(row(DIRECT_TITLES[0])))
    loopback.set('granted')
    await userEvent.setup().click(within(row(DIRECT_TITLES[0])).getByRole('button', { name: '다시 확인' }))
    await screen.findByText('준비됨')
    expect(helper.sockets).toHaveLength(1)
    expect(helper.cmds()).toEqual(['hello', 'bit.check'])
  })

  it('AC-10807.3·AC-10804.6: 크롬이 묻다가 막혀(차단) 창구가 열리지 못하면 도우미 설치가 아니라 1단계 다시 허용 안내다', async () => {
    const { loopback, helper } = fakeDirect('prompt', { connect: 'hold' })
    renderSetup()
    await waitFor(() => expect(chipText(DIRECT_TITLES[0])).toBe('확인 중'))
    loopback.set('denied')
    act(() => helper.last().fail())
    await waitFor(() => expectTurn(row(DIRECT_TITLES[0])))
    expect(guideOf(row(DIRECT_TITLES[0]))?.querySelector('p')?.textContent).toBe(ALLOW_GUIDE)
    expect(chipText(DIRECT_TITLES[1])).toBe('대기')
  })

  it('AC-10807.4: 허용됨 + 도우미 없음이면 1단계 "완료"(옆 글 없음), 2단계 "할 차례" 상자에 설치 글 → [도우미 내려받기](주)·옆 글 → [다시 확인](보조)', async () => {
    const { helper } = fakeDirect('granted', { connect: 'fail' })
    renderSetup()
    await waitFor(() => expectTurn(row(DIRECT_TITLES[1])))
    const first = row(DIRECT_TITLES[0])
    expectMark(first, 'check', '1단계')
    expect(first.textContent).toBe(`1${DIRECT_TITLES[0]}완료${DIRECT_DESCS[0]}`)
    const guide = guideOf(row(DIRECT_TITLES[1])) as HTMLElement
    expect(guide.querySelector('p')?.textContent).toBe(INSTALL_DIRECT)
    await within(guide).findByText(HELPER_META)
    const get = expectDownload(guide, '도우미 내려받기', HELPER_META)
    const again = within(guide).getByRole('button', { name: '다시 확인' })
    hasAll(again, ds.button.secondary)
    expect(isBefore(get, again)).toBe(true)
    // 확장 길의 순서 글(precheck-helper-버전.zip)은 없다
    expect(guide.textContent).not.toContain('precheck-helper-버전.zip')
    expect(primaries()).toEqual([get])
    for (const title of DIRECT_TITLES.slice(2)) expect(chipText(title), title).toBe('대기')
    expect(helper.sockets).toHaveLength(1)
    expect(screen.getByText(NOTE[0])).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.click(get)
    await waitFor(() => expect(installStore.download).toHaveBeenCalledWith(HELPER_FILE))
  })

  it("AC-10807.5: 바로 잇기 다 됨이면 다섯 단계 '완료'와 옆 글(없음 · 판 · 새 판은 저절로 바뀌어요 · 이어졌어요 · 읽을 수 있어요 · 등록한 의원과 같아요)", async () => {
    fakeDirect('granted')
    renderSetup()
    await screen.findByText('준비됨')
    for (const li of rows()) expectMark(li, 'check')
    expect(rows().map((li) => li.textContent)).toEqual([
      `1${DIRECT_TITLES[0]}완료${DIRECT_DESCS[0]}`,
      `2${DIRECT_TITLES[1]}완료0.19.0 · 새 판은 저절로 바뀌어요${DIRECT_DESCS[1]}`,
      `3${DIRECT_TITLES[2]}완료이어졌어요${DIRECT_DESCS[2]}`,
      `4${DIRECT_TITLES[3]}완료읽을 수 있어요${DIRECT_DESCS[3]}`,
      `5${DIRECT_TITLES[4]}완료등록한 의원과 같아요${DIRECT_DESCS[4]}`,
    ])
    expect(screen.queryByText(NOTE[0])).toBeNull()
    expect(screen.queryByText('새 도우미가 있어요.')).toBeNull()
    expect(screen.queryByText(UPDATING_LINE)).toBeNull()
    expect(screen.queryByText(EXT_NOT_NEEDED)).toBeNull()
  })

  it("AC-10807.5: 바로 잇기면 '이 PC'에 크롬 확장 프로그램 줄이 없고, '이렇게 지켜요' 셋째 줄은 도우미만 말한다", async () => {
    fakeDirect('granted')
    renderSetup()
    await screen.findByText('준비됨')
    expect(Array.from(pcPanel().querySelectorAll('dt')).map((dt) => dt.textContent)).toEqual(DIRECT_PC_TERMS)
    expect(pcValue('도우미').textContent).toBe('맞아요')
    expect(pcValue('요양기관기호').textContent).toBe(`1234**** · ${CLINIC}`)
    const keep = screen.getByRole('region', { name: '이렇게 지켜요' })
    expect(within(keep).getAllByRole('listitem').map((li) => li.textContent)).toEqual(DIRECT_KEEP)
  })

  it('AC-10807.5: 도우미가 최신보다 낮으면 2단계 옆 글은 판만이고, 준비됨 줄 아래 "곧 저절로" 한 줄(단추 없음, 빨강 아님)이 지금 새 도우미 줄 자리에 있다', async () => {
    fakeDirect('granted', { helperVersion: '0.3.0' })
    renderSetup()
    const ready = (await screen.findByText('준비됨')).parentElement as HTMLElement
    expect(row(DIRECT_TITLES[1]).textContent).toBe(`2${DIRECT_TITLES[1]}완료0.3.0${DIRECT_DESCS[1]}`)
    const info = screen.getByText(UPDATING_LINE)
    hasAll(info, 'text-body text-ink')
    const line = info.parentElement as HTMLElement
    hasAll(line, INFO_LINE)
    expect(line.textContent).toBe(UPDATING_LINE)
    expect(within(line).queryAllByRole('button')).toHaveLength(0)
    expect(isBefore(ready, line)).toBe(true)
    expect(screen.queryByText('새 도우미가 있어요.')).toBeNull()
    expect(screen.queryByRole('button', { name: '새 도우미 내려받기' })).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('AC-10807.6: 확장 길 + 도우미 판 < AUTO_HELPER면 "새 도우미가 있어요" 줄 끝(내려받기 단추 앞)에 한 문장이 붙는다', async () => {
    fakeExtension({ hello: helloWith({ helperVersion: '0.3.0' }) })
    renderSetup()
    await screen.findByText('준비됨')
    const line = screen.getByText('새 도우미가 있어요.').parentElement as HTMLElement
    const spans = Array.from(line.children).slice(0, 3)
    expect(spans.map((el) => el.textContent)).toEqual(['새 도우미가 있어요.', '지금 도우미로도 그대로 쓸 수 있어요.', AUTO_NEXT])
    expect(spans[2].getAttribute('class')).toBe(ds.help)
    expect(await within(line).findByRole('button', { name: '새 도우미 내려받기' })).toBeTruthy()
    expect(screen.queryByText(EXT_NOT_NEEDED)).toBeNull()
  })

  it('AC-10807.7: 확장 길 + 도우미 판 ≥ AUTO_HELPER면 준비됨 줄 아래 "확장 없어도 돼요" 한 줄(단추 없음, 빨강 아님)이고 단계 글은 그대로다', async () => {
    fakeExtension({ hello: helloWith({ helperVersion: AUTO_HELPER }) })
    renderSetup()
    const ready = (await screen.findByText('준비됨')).parentElement as HTMLElement
    const info = screen.getByText(EXT_NOT_NEEDED)
    const line = info.parentElement as HTMLElement
    hasAll(line, INFO_LINE)
    expect(line.textContent).toBe(EXT_NOT_NEEDED)
    expect(within(line).queryAllByRole('button')).toHaveLength(0)
    expect(isBefore(ready, line)).toBe(true)
    expect(screen.queryByText('새 도우미가 있어요.')).toBeNull()
    expect(rows().map((li) => within(li).getByRole('heading', { level: 3 }).textContent)).toEqual(STEP_TITLES)
    expect(row(STEP_TITLES[1]).textContent).toContain(`버전 ${AUTO_HELPER}`)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('AC-10807.7: 확장 길 + 도우미 판 < AUTO_HELPER(최신)면 "확장 없어도 돼요" 줄이 없다', async () => {
    fakeExtension({ hello: HELLO })
    renderSetup()
    await screen.findByText('준비됨')
    expect(screen.queryByText(EXT_NOT_NEEDED)).toBeNull()
    expect(screen.queryByText(AUTO_NEXT)).toBeNull()
  })

  it("AC-10807.8: 확장이 있으면 크롬 허용 상태를 알 수 있어도 묻지 않고 단계·'이 PC'·'이렇게 지켜요'는 지금 그대로다", async () => {
    const loopback = fakeLoopback('granted')
    restoreLoopback = loopback.restore
    const helper = installFakeHelper()
    fakeExtension({ hello: HELLO })
    renderSetup()
    await screen.findByText('준비됨')
    expect(rows().map((li) => within(li).getByRole('heading', { level: 3 }).textContent)).toEqual(STEP_TITLES)
    expect(rows().map((li) => li.querySelector('p')?.textContent)).toEqual(STEP_DESCS)
    expect(Array.from(pcPanel().querySelectorAll('dt')).map((dt) => dt.textContent)).toEqual(PC_TERMS)
    const keep = screen.getByRole('region', { name: '이렇게 지켜요' })
    expect(within(keep).getAllByRole('listitem').map((li) => li.textContent)).toEqual(KEEP)
    expect(loopback.query).not.toHaveBeenCalled()
    expect(helper.sockets).toHaveLength(0)
  })
})
