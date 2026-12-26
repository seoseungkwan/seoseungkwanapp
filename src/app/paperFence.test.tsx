// @vitest-environment jsdom
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { posix } from 'node:path'
import { cleanup, render, screen } from '@testing-library/react'
import ts from 'typescript'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { Slide } from '@/components/consulting/meeting/Slide'
import { ErpTable } from '@/components/erp/list/ErpTable'
import { TalkBubble } from '@/components/kakao/TalkBubble'
import { MonthlyReport } from '@/components/stats/report/MonthlyReport'
import { RemoteView } from '@/components/sunap/RemoteView'
import { SunapScreen } from '@/components/sunap/SunapScreen'
import { WorklogScreen } from '@/components/worklog/WorklogScreen'
import { SUNAP_HELPER } from '@/lib/bridge/versions'
import { listSpends, type SunapSpend } from '@/lib/storage/sunap'
import { dayTotals, ledgerDoctors } from '@/lib/sunap/ledger'
import { DEFAULT_RSV_KINDS, type Ledger, type LedgerRow } from '@/types/sunap'
import { emptyWorklogDay } from '@/types/worklog'

// design §2의 대상을 구현 목록과 독립적으로 정한다. 같은 파일의 다른 칸에 표시해도 통과하지 않는다.
type Opening = ts.JsxOpeningElement
type Match = (node: Opening) => boolean
const component = (path: string) => `src/components/${path}.tsx`

function attribute(node: Opening, name: string) {
  return node.attributes.properties.find((p): p is ts.JsxAttribute => ts.isJsxAttribute(p) && p.name.getText() === name)
}

function attr(name: string, value?: string): Match {
  return (node) => {
    const a = attribute(node, name)
    if (value === undefined) return a !== undefined
    const init = a?.initializer
    const expr = init && ts.isJsxExpression(init) ? init.expression : init
    return expr && ts.isStringLiteralLike(expr) ? expr.text === value : expr?.getText() === value
  }
}

function wraps(name: string, match?: Match): Match {
  return (node) => node.parent.children.some((child) => {
    if (ts.isJsxSelfClosingElement(child)) return !match && child.tagName.getText() === name
    return ts.isJsxElement(child) && child.openingElement.tagName.getText() === name && (!match || match(child.openingElement))
  })
}

const roots: [path: string, tag: string, match?: Match][] = [
  ['claim/audit/ReportDialog', 'div', attr('data-print-audit-report')],
  ['forms/Poster', 'svg', attr('role', 'img')],
  ['forms/PreviewPanel', 'div', wraps('div', attr('ref', 'posterRef'))],
  ['forms/FormsScreen', 'div', attr('data-print-copy')],
  ['forms/GuideWorkspace', 'div', attr('data-print-copy')],
  ['inventory/CountSheet', 'article', attr('data-print-count-sheet')],
  ['location/report/OnePageReport', 'article'],
  ['location/map/KakaoMap', 'div', attr('aria-label', 'label')],
  ['notices/week/WeekScreen', 'article'],
  ['staff/pay/PaySlip', 'svg', attr('role', 'img')],
  ['staff/pay/SlipPart', 'div', (node) => node.parent.children.some((child) =>
    ts.isJsxExpression(child) && child.expression && ts.isCallExpression(child.expression) && child.expression.expression.getText() === 'slipOf',
  )],
  ['stats/report/InjWeekPaper', 'article', attr('data-print-inj')],
  ['stats/report/InjWeekSection', 'div', attr('ref', 'papersBox')],
  ['stats/report/MonthlyReport', 'article', attr('data-print-report')],
  ['stats/sections/ReportSection', 'div', attr('className', 'TEXT_BOX')],
  ['consulting/report/ReportPaper', 'div', attr('data-board-preview')],
  ['consulting/report/AllReports', 'div', attr('ref', 'swatches')],
  ['consulting/work/BriefView', 'div', wraps('Panel')],
  ['consulting/meeting/Slide', 'section', attr('data-board-card')],
  ['consulting/meeting/slides', 'section', attr('aria-label', '표지')],
  ['worklog/WorklogScreen', 'div', (node) => attribute(node, 'ref')?.getText().includes('sheetArea') === true],
  ['erp/list/ErpTable', 'table'],
  ['kakao/TalkBubble', 'div', (node) => attribute(node, 'className')?.getText().includes('bg-talk-bg') === true],
  ['gcalSettings/colors/ColorPalette', 'span', attr('data-chip')],
]

const parts = [
  'forms/guidePictures', 'forms/GuidePoster',
].map(component)

// 목록이 아직 없어도 독립적인 JSX 검사와 그리기 시험은 모두 실행한다.
const paperList = () => vi.importActual<{
  PAPER_ROOTS: readonly { file: string; root: string }[]
  PAPER_PARTS: readonly string[]
}>('@/components/ui/paperRoots')

function modulePath(node: ts.Node) {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return node.moduleSpecifier
  if (ts.isExternalModuleReference(node)) return node.expression
  if (!ts.isCallExpression(node)) return
  const call = node.expression
  if (call.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(call) && call.text === 'require')) return node.arguments[0]
}

// 구분 기호는 고정하지 않고 부품 이름, 기존 표시나 aria-label로 뿌리 이름을 대조한다.
function addRootNames(node: Opening, labels: Set<string>) {
  const owner = ts.findAncestor(node, ts.isFunctionDeclaration)
  if (owner?.name) labels.add(owner.name.text)
  for (const prop of node.attributes.properties) {
    if (!ts.isJsxAttribute(prop)) continue
    const key = prop.name.getText()
    if (key.startsWith('data-') && key !== 'data-paper') labels.add(key)
    if (key === 'aria-label' || key === 'ref') {
      const value = prop.initializer?.getText().replace(/^["'{]|["'}]$/g, '')
      if (value) labels.add(value)
    }
  }
  for (const child of node.parent.children) {
    const tag = ts.isJsxElement(child) ? child.openingElement : ts.isJsxSelfClosingElement(child) ? child : null
    if (tag && /^[A-Z]/.test(tag.tagName.getText())) labels.add(tag.tagName.getText())
  }
}

function scanApp() {
  const files = execFileSync('git', ['ls-files', '-z', '--', 'src'], { encoding: 'utf8' })
    .split('\0')
    .filter((file) => /\.[cm]?[jt]sx?$/.test(file) && !file.includes('.test.') && !file.includes('/.env'))
  const jsx = new Set<string>()
  const markup = new Set<string>()
  const callers = new Map(parts.map((file) => [file, new Set<string>()]))
  const missing: string[] = []
  const names = new Map<string, Set<string>>()
  for (const file of files) {
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true)
    const rule = roots.find(([path]) => component(path) === file)
    let found = false
    function visit(node: ts.Node) {
      if (ts.isJsxAttribute(node) && node.name.getText() === 'data-paper') jsx.add(file)
      if (rule && ts.isJsxOpeningElement(node) && node.tagName.getText() === rule[1] && (!rule[2] || rule[2](node))) {
        found = true
        const labels = names.get(file) ?? new Set<string>([posix.basename(file, '.tsx')])
        addRootNames(node, labels)
        names.set(file, labels)
        if (!attr('data-paper', '')(node)) {
          const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1
          missing.push(`${file}:${line} <${rule[1]}> data-paper="" 없음`)
        }
      }

      // 보간 앞뒤의 고정 글을 한 템플릿으로 본다. 속성 이름만 있는 글과 주석은 대상 밖이다.
      const text = ts.isStringLiteralLike(node) ? node.text : ts.isTemplateExpression(node)
        ? node.head.text + node.templateSpans.map((span) => span.literal.text).join(' ')
        : ''
      if (text.includes('<') && text.includes('data-paper')) markup.add(file)

      const spec = modulePath(node)
      if (spec && ts.isStringLiteralLike(spec)) {
        const path = spec.text.startsWith('@/') ? posix.join('src', spec.text.slice(2)) : posix.join(posix.dirname(file), spec.text)
        callers.get(path.replace(/\.[jt]sx?$/, '') + '.tsx')?.add(file)
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
    if (rule && !found) missing.push(`${file} <${rule[1]}> 뿌리 없음`)
  }
  return { jsx, markup, callers, missing, names }
}

describe('밝은 울타리 목록과 소스', () => {
  let app: ReturnType<typeof scanApp>
  beforeAll(() => {
    app = scanApp()
  }, 60_000)

  it('AC-17102.4 설계의 종이·인쇄 면과 새 감싸개 각각에 data-paper=""가 있다', () => {
    expect(app.missing).toEqual([])
    for (const [path] of roots) expect(app.jsx.has(component(path)), path).toBe(true)
  })

  it('AC-17102.4 PAPER_ROOTS가 설계의 파일과 실제 뿌리 태그를 빠짐없이 가리킨다', async () => {
    const { PAPER_ROOTS } = await paperList()
    const tags = new Map(roots.map(([path, tag]) => [component(path), tag]))
    expect(new Set(PAPER_ROOTS.map(({ file }) => file))).toEqual(new Set(tags.keys()))
    for (const { file, root } of PAPER_ROOTS) {
      expect(root, file).toMatch(new RegExp(`\\b${tags.get(file)}\\b`))
      const labels = app.names.get(file)
      if (labels) expect([...labels].some((name) => root.includes(name)), `${file} ${root}`).toBe(true)
      expect(app.jsx.has(file), file).toBe(true)
    }
  })

  it('AC-17202.3 위쪽 띠 로고 · 설정 로고 미리 보기는 밝은 울타리가 아니다(어두운 작은 판 규칙, 목록 · JSX 표시 모두 없음)', async () => {
    const { PAPER_ROOTS } = await paperList()
    for (const file of [component('shell/HospitalBrand'), component('settings/ClinicProfileCard')]) {
      expect(app.jsx.has(file), file).toBe(false)
      expect(PAPER_ROOTS.map((root) => root.file), file).not.toContain(file)
    }
  })

  it('AC-17102.7 JSX 표시는 목록 안에만, 마크업 글에는 표시가 없다(받은 파일도 어두운 모양, AC-17102.6)', async () => {
    expect([...app.markup]).toEqual([])
    const { PAPER_ROOTS } = await paperList()
    const allowed = new Set(PAPER_ROOTS.map(({ file }) => file))
    expect([...app.jsx].filter((file) => !allowed.has(file))).toEqual([])
  })

  it('AC-17102.4 AC-17102.7 PAPER_PARTS 열은 뿌리나 다른 내부 부품에서만 불러 쓴다', async () => {
    const { PAPER_ROOTS, PAPER_PARTS } = await paperList()
    expect([...PAPER_PARTS].sort()).toEqual([...parts].sort())
    const allowed = new Set([...PAPER_ROOTS.map(({ file }) => file), ...PAPER_PARTS])
    for (const [part, callers] of app.callers) {
      expect(app.jsx.has(part), part).toBe(false)
      expect(callers.size, part).toBeGreaterThan(0)
      expect([...callers].filter((file) => !allowed.has(file)), part).toEqual([])
    }
  })
})

// 실제 화면을 그리고, 비트 통로·Worker·저장소의 응답만 지어낸 값으로 바꾼다.
const today = '2026-06-11'
const spends: SunapSpend[] = [{ id: 'paper', kind: 'cash', memo: '시험용 문구', amount: 3200 }]
const ledger: Ledger = {
  day: today, closedAt: null, late: false, unsure: false,
  doctors: [['A', '가상원장가'], ['B', '가상원장나']],
  rows: ['A', 'B'].map<LedgerRow>((doctor) => ({
    chart: `가상-${doctor}`, name: `시험환자${doctor}`, time: '10:00', doctor, kind: 're',
    cash: 1200, card: 0, transfer: 0, unpaid: 0, health: 0, free: false, block: false, pt: false,
    rsv: { kind: 'none', source: 'bit', at: null }, note: '', edited: [],
  })),
  paid: [{ chart: '가상-C', name: '시험입금자', time: '11:00', cash: 500, card: 0 }],
}
const totals = dayTotals(ledger)
const view = { ...ledger, totals, doctors: ledgerDoctors(ledger) }

vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({}) }))
vi.mock('@/components/worklog/worklogSession', async (original) => ({
  ...(await original<typeof import('@/components/worklog/worklogSession')>()),
  startWorklogSession: vi.fn(),
}))
vi.mock('@/lib/storage/worklogDays', () => ({
  loadWorklogDay: async () => ({ day: { ...emptyWorklogDay(), cashIn: '6200' }, bitFields: ['cashIn'] }),
}))
vi.mock('@/lib/storage/worklogSettings', () => ({ loadCashFloatSetting: async () => 100000 }))
vi.mock('@/components/worklog/useBitFill', () => ({ useBitFill: () => ({ status: 'not-connected', lastReadAt: null }) }))

vi.mock('@/components/claim/useBridge', () => ({
  useBridge: () => ({ state: 'ready', hello: { helperVersion: SUNAP_HELPER }, helloError: null }),
}))
vi.mock('@/components/sunap/useSunapWorker', () => ({
  useSunapWorkerObject: () => ({}),
  useSunapWorker: () => ({ view, loading: false, loadedAt: null, error: null, load: vi.fn() }),
}))
vi.mock('@/components/sunap/useSunapShare', () => ({
  useSunapShare: () => ({ status: 'idle', others: 0, savedAt: null }),
}))
vi.mock('@/lib/storage/statsRxGroups', () => ({ listStatsRxGroups: async () => [] }))
vi.mock('@/lib/storage/sunap', async (original) => ({
  ...(await original<typeof import('@/lib/storage/sunap')>()),
  loadSunapDay: async () => null,
  listSpends: vi.fn(async () => spends),
  loadSunapSettings: async () => ({ blockGroup: null, ptGroup: null, kinds: DEFAULT_RSV_KINDS }),
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

// 하나의 뿌리가 지정한 내용과 화면의 모든 표·입력 칸을 함께 감싸야 한다.
function paper(container: HTMLElement, ...inside: Element[]) {
  const marked = container.querySelectorAll('[data-paper]')
  expect(marked, 'data-paper 뿌리').toHaveLength(1)
  const root = marked[0]
  expect(root.getAttribute('data-paper')).toBe('')
  for (const element of [...inside, ...container.querySelectorAll('table, th, td, input:not([type=date]), textarea, select, dt, dd, mark')]) {
    expect(root.contains(element), element.outerHTML.slice(0, 120)).toBe(true)
  }
  return root
}

function outside(...elements: Element[]) {
  for (const element of elements) expect(element.closest('[data-paper]')).toBeNull()
}

function cards() {
  return [/^수납 /, /^지출 \d/, /^내원 /, /^예약 · Block 전환/].map((name) => screen.getByRole('region', { name }))
}

// 양식 칸만 흰 종이: 사용자가 미리 보기를 보고 "업무일지 양식밑에 시재도"(2026-12-20) — 설명 줄 · 시재는 어두운 앱 모양
it('AC-17102.5 AC-17102.9 업무일지 양식 칸만 울타리이고 날짜 · 비트 안내 · 비트 칸 설명 · 시재는 밖이다', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  const { container } = render(<WorklogScreen initialToday={today} />)
  const legend = await screen.findByText('표시한 칸은 비트에서 불러온 숫자예요')
  const marked = container.querySelectorAll('[data-paper]')
  expect(marked, 'data-paper 뿌리').toHaveLength(1)
  const root = marked[0]
  const sheet = screen.getByRole('table', { name: '업무일지' })
  expect(root.contains(sheet)).toBe(true)
  expect([...root.classList]).toContain('rounded-card')
  expect([...root.classList].filter((name) => /^(?:p|px|py|pl|pr|pt|pb)-/.test(name))).toEqual([])
  outside(
    screen.getByLabelText('날짜 고르기'),
    screen.getByText('비트 PC가 연결되지 않아 직접 적어요'),
    legend,
    screen.getByRole('region', { name: '현금 시재' }),
    screen.getByLabelText('5만원권 장수'),
  )
})

// 수납일지는 사용자가 배포 전 미리 보기를 보고 어두운 앱 모양을 골랐다(2026-12-20 "이것도 테마 맞춰줄수있나") — 칸은 다 그대로 보이고 울타리만 없다
it('AC-17102.8 접수 PC 합계·장부·원장님별 표·미수 입금·지출이 다 보이고 모두 울타리 밖이다', async () => {
  const { container } = render(<SunapScreen initialToday={today} />)
  const spend = await screen.findByDisplayValue('시험용 문구')
  expect(container.querySelector('[data-paper]')).toBeNull()
  outside(screen.getByLabelText('전날'), screen.getByText(/환자 이름은 이 PC에서/), ...cards(), screen.getByText('시험환자A'), screen.getByText('가상원장가'), screen.getByText('시험입금자'), spend)
})

it('AC-17102.8 접수 PC의 지출·마감 조회 실패 칸도 장부와 함께 보이고 울타리 밖이다', async () => {
  vi.mocked(listSpends).mockRejectedValueOnce(new Error('시험용 읽기 실패'))
  const { container } = render(<SunapScreen initialToday={today} />)
  const alert = await screen.findByRole('alert')
  expect(alert.textContent).toContain('지출·마감을 읽지 못했어요')
  expect(container.querySelector('[data-paper]')).toBeNull()
  outside(screen.getByText('시험환자A'), alert, screen.getByText('다시 불러오기'))
})

it('AC-17102.8 다른 PC의 합계·지출 · 잠금 줄 · 실패 알림이 다 보이고 모두 울타리 밖이다', () => {
  const closed = { day: today, closedAt: '2026-06-11T09:00:00Z', late: false, totals }
  const { container, rerender } = render(<RemoteView server={{ status: 'failed', closed: null, spends: [] }} reason="device" onRetry={vi.fn()} />)
  outside(screen.getByRole('alert'), screen.getByText('다시 불러오기'))
  rerender(<RemoteView server={{ status: 'ready', closed, spends }} reason="device" onRetry={vi.fn()} />)
  expect(container.querySelector('[data-paper]')).toBeNull()
  outside(screen.getByText(/이 기기에서는 마감한 날/), screen.getByText('환자 장부는 접수 PC에서만 보여요'), ...cards(), screen.getByRole('region', { name: '지출 목록' }), screen.getByText('시험용 문구'))
})

it('AC-17102.5 ERP 마감일지 표 자체가 항목과 숫자 칸의 뿌리다', () => {
  const { container } = render(
    <ErpTable
      list={{
        source: 'bit',
        days: [{ date: today, zero: false, warn: false, files: null }],
        lines: [{ kind: 'row', key: 'test', where: null, section: '시험', name: '연습 건수', col: null, cells: [{ value: '37' }], rowWhy: null }],
        rowCount: 0, directCount: 1, whys: [], warnings: [], notes: [],
      }}
      copied={{}} now={null} onCopy={vi.fn()}
    />,
  )
  const table = screen.getByRole('table')
  expect(paper(container, screen.getByText('연습 건수'), screen.getByRole('button', { name: '37' }))).toBe(table)
})

it('AC-17102.5 월간 보고서 인쇄 종이 안에 제목과 요약 칸이 있다', () => {
  const { container } = render(
    <MonthlyReport data={{
      title: '가상 월간 보고', sub: '시험 6월',
      blocks: [{ key: 'summary', title: '요약', cells: [{ name: '내원', value: '23건' }] }],
    }} />,
  )
  const root = paper(container, screen.getByText('가상 월간 보고'), screen.getByText('내원'), screen.getByText('23건'))
  expect(root.matches('article[data-print-report]')).toBe(true)
})

it('AC-17102.5 컨설팅 발표 장 안에 제목과 본문 표가 있다', () => {
  const { container } = render(
    <Slide title="가상 발표">
      <table><tbody><tr><th>시범 항목</th><td>51건</td></tr></tbody></table>
    </Slide>,
  )
  const root = paper(container, screen.getByText('가상 발표'), screen.getByText('51건'))
  expect(root.matches('section[data-board-card]')).toBe(true)
})

it('AC-17102.5 카톡 말풍선 안에 의원 이름과 채운 칸이 있고 도구와 도움말은 밖이다', () => {
  const { container } = render(
    <TalkBubble title="시험 미리보기" clinic="가상의원" parts={[{ text: '안내 글', filled: false }, { text: '시험 시각', filled: true }]} />,
  )
  outside(screen.getByText('시험 미리보기'), screen.getByText(/노란 칠은/))
  const root = paper(container, screen.getByText('가상의원'), screen.getByText('알림톡 도착'), screen.getByText('안내 글'), screen.getByText('시험 시각'))
  expect(root.classList.contains('bg-talk-bg')).toBe(true)
})

// ── 밝은 울타리 · 인쇄의 움직임(ui-mockb '지키는 것': 종이 · 보고서는 그대로, 인쇄는 흰 종이 · AC-17210.2 울타리 시험).
// 시안 B 움직임 표시(data-grow · data-draw · data-fill · data-trace …)는 종이 안 그래프(컨설팅 보고서의 BarsChart 등)에도 달린다.
// 종이 안에서 막대가 1초 가까이 0 높이로 있으면 [인쇄]가 곧바로 window.print()를 불러 덜 그린 그림이 찍힌다 — 그래서 움직임을 켠 기기 블록 안에서
// 종이 안과 인쇄는 움직임을 끈다. 쉬는 모양이 곧 다 그린 모양이어야(backwards · 끝 값 없는 키프레임) animation: none이 끝 모양을 보인다. 글은 globals.css를 그대로 읽는다
const GLOBALS_CSS = 'src/app/globals.css'
const NO_PREFERENCE = '@media (prefers-reduced-motion: no-preference)'
const cssText = () =>
  readFileSync(GLOBALS_CSS, 'utf8')
    .replace(/\r\n/g, '\n')
    .replace(/("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|\/\*[\s\S]*?\*\//g, (match, quoted: string | undefined) => quoted ?? '')
const squash = (text: string) => text.replace(/\s+/g, ' ').trim()

/** 바로 아래 규칙들: [머리, 몸통] */
function cssRules(body: string): Array<[string, string]> {
  const out: Array<[string, string]> = []
  let depth = 0
  let start = 0
  let head = ''
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]
    if (ch === '{') {
      if (depth === 0) {
        head = squash(body.slice(start, i))
        start = i + 1
      }
      depth++
    } else if (ch === '}') {
      depth--
      if (depth === 0) {
        out.push([head, body.slice(start, i)])
        start = i + 1
      }
    } else if (ch === ';' && depth === 0) start = i + 1
  }
  return out
}
const cssDecls = (body: string) =>
  body
    .split(';')
    .map((decl) => decl.trim())
    .filter(Boolean)
    .map((decl): [string, string] => [decl.slice(0, decl.indexOf(':')).trim(), squash(decl.slice(decl.indexOf(':') + 1))])
const selectorList = (head: string) => head.split(',').map((one) => one.trim())
const motionOn = () => cssRules(cssText()).filter(([head]) => head === NO_PREFERENCE)[0]?.[1] ?? ''
/** 움직임을 켠 기기 블록 안에서 선택자 목록이 꼭 그것인 규칙의 몸통 */
const ruleIn = (body: string, selectors: string[]) => cssRules(body).find(([head]) => squash(selectorList(head).join(', ')) === selectors.join(', '))?.[1]

describe('AC-17210.2 밝은 울타리 · 인쇄에는 시안 B 움직임이 없다(종이 · 보고서는 그대로)', () => {
  it('AC-17210.2: 움직임을 켠 기기 블록 안에서 종이(data-paper)와 그 안 모든 요소 · 앞뒤 조각은 animation: none !important다(표시 규칙의 선택자 무게와 상관없이 이긴다)', () => {
    const body = ruleIn(motionOn(), ['[data-paper]', '[data-paper] *', '[data-paper] *::before', '[data-paper] *::after'])
    expect(body, '[data-paper] 움직임 끄기 규칙').toBeDefined()
    expect(cssDecls(body!)).toEqual([['animation', 'none !important']])
  })

  it('AC-17210.2: 인쇄(@media print, 움직임을 켠 기기 블록 안)에서는 모든 요소 · 앞뒤 조각이 animation: none !important다', () => {
    const print = cssRules(motionOn()).filter(([head]) => head === '@media print')
    expect(print, '움직임 블록 안 @media print').toHaveLength(1)
    const body = ruleIn(print[0]![1], ['*', '*::before', '*::after'])
    expect(body, '인쇄 움직임 끄기 규칙').toBeDefined()
    expect(cssDecls(body!)).toEqual([['animation', 'none !important']])
  })

  it('AC-17210.2: 움직임으로만 있는 고리(끝 점 data-pulse · 출처 점 data-breath)는 종이 안과 인쇄에서 그리지 않는다(content: none)', () => {
    // 고리는 움직임 블록 안에서만 content를 가진다(움직임 줄이기면 고리 자체가 없다). 움직임만 끄면 퍼지지 않은 고리가 제자리 아닌 곳에 남는다
    for (const selector of ['[data-pulse]::after', '[data-breath]::after']) expect(ruleIn(motionOn(), [selector]), selector).toMatch(/content:\s*""/)
    const paperRing = ruleIn(motionOn(), ['[data-paper] [data-pulse]::after', '[data-paper] [data-breath]::after'])
    expect(cssDecls(paperRing ?? ''), '종이 안 고리').toEqual([['content', 'none']])
    const print = cssRules(motionOn()).find(([head]) => head === '@media print')?.[1] ?? ''
    expect(cssDecls(ruleIn(print, ['[data-pulse]::after', '[data-breath]::after']) ?? ''), '인쇄 고리').toEqual([['content', 'none']])
  })

  it('AC-17210.2: 끝 모양을 남기는(forwards · both) 움직임은 끝 값이 없는 키프레임(끝 = 쉬는 값)이거나 나가는 장면 · 빛 퍼짐 표시뿐이다 — 종이 · 인쇄에서 animation: none은 곧 다 그린 모양이다', () => {
    const body = motionOn()
    const steps = new Map(cssRules(body).filter(([head]) => head.startsWith('@keyframes ')).map(([head, inner]) => [head.slice('@keyframes '.length), cssRules(inner).flatMap(([step]) => selectorList(step))]))
    const keeps: string[] = []
    for (const [head, inner] of cssRules(body)) {
      for (const [prop, value] of cssDecls(inner)) {
        if (prop !== 'animation') continue
        for (const one of value.split(/,(?![^(]*\))/).map((part) => part.trim())) {
          const name = one.split(' ')[0]!
          if (!name.startsWith('ui-') || !/\b(?:forwards|both)\b/.test(one)) continue
          const ends = steps.get(name)
          expect(ends, `@keyframes ${name}`).toBeDefined()
          if (ends!.some((step) => step === 'to' || step === '100%')) keeps.push(head)
        }
      }
    }
    // 나가는 장면(로그인 나가기 · 들어가기 가림막 · 탭 나감 · 청구 줄 접힘)과 다 확인함 빛 퍼짐(끝도 쉬는 값도 투명) — 종이 · 인쇄 안에 놓이지 않는다
    expect(keeps.sort()).toEqual(
      ['[data-login-root][data-leaving]', '[data-leaving] [data-lift]', '[data-leaving] [data-dissolve]', '[data-veil][data-on]', '[data-veil][data-on] [data-mark]', '[data-veil][data-on] [data-ray]', '[data-veil][data-on] [data-expand]', '[data-depart]', '[data-done]::before', '[data-fold]'].sort(),
    )
  })
})
