// @vitest-environment jsdom
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DeleteClinicDialog } from '@/components/admin/DeleteClinicDialog'
import { AiReportScreen } from '@/components/ai-report/AiReportScreen'
import { RedoDialog } from '@/components/ai-report/RedoDialog'
import { CareView } from '@/components/cashbook/care/CareView'
import { CashbookScreen } from '@/components/cashbook/CashbookScreen'
import { AskDelete } from '@/components/cashbook/parts/AskDelete'
import { NotFoundScreen } from '@/components/common/NotFoundScreen'
import { NotReadyScreen } from '@/components/common/NotReadyScreen'
import { ConsultingFrame } from '@/components/consulting/ConsultingFrame'
import { Dialog as ConsultingDialog } from '@/components/consulting/parts/Dialog'
import { ReportPaper } from '@/components/consulting/report/ReportPaper'
import { FRAMES } from '@/components/demo/screens'
import { ErpScreen } from '@/components/erp/ErpScreen'
import { FillDialog } from '@/components/erp/fill/FillDialog'
import { Toast } from '@/components/erp/list/Toast'
import { AddCandidatePanel } from '@/components/location/add/AddCandidatePanel'
import { DeleteCandidateDialog } from '@/components/location/compare/DeleteCandidateDialog'
import { makeCandidate } from '@/components/location/detail/frame/frame.test.data'
import { DeptPicker } from '@/components/location/kinds/DeptPicker'
import { LocationScreen } from '@/components/location/LocationScreen'
import { MethodPanel } from '@/components/location/method/MethodPanel'
import { ComputerWindow } from '@/components/mediai/computer/ComputerWindow'
import { MediaiScreen } from '@/components/mediai/MediaiScreen'
import { Dialog as MediaiDialog } from '@/components/mediai/SmallDialogs'
import { LeaveDialog } from '@/components/staff/leave/LeaveDialog'
import { LeaveNotice } from '@/components/staff/leave/LeaveNotice'
import { ConfirmDialog } from '@/components/staff/roster/ConfirmDialog'
import { ExcelPreview } from '@/components/staff/roster/ExcelPreview'
import { DayDialog } from '@/components/staff/schedule/DayDialog'
import { makeBase, MEMBERS } from '@/components/staff/schedule/scheduleTestKit'
import { ds } from '@/components/ui/classes'
import { classTextsOf, darkBreaks } from '@/components/ui/darkRules'
import { PAPER_PARTS } from '@/components/ui/paperRoots'
import { sampleCodes, sampleData, SAMPLE_TODAY } from '@/lib/cashbook/fixture'
import { buildBitList } from '@/lib/erp/bitList'
import { bitAll, sampleDay } from '@/lib/erp/erp.test.data'
import { fillDeptRule } from '@/lib/location/depts'
import { fillScoreRule } from '@/lib/location/score'
import { FirstRunScreen } from './firstRun/FirstRunScreen'
import { SettingsPage } from './SettingsPage'

// 정적 그리기로 자료를 읽는 effect를 실행하지 않는다. 입지 분석은 지어낸 읽기 결과를 준다.
const today = '2026-11-18'
const pathname = vi.fn(() => '/staff')
vi.mock('next/navigation', () => ({ usePathname: () => pathname(), useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: vi.fn() }))

const locationData = vi.fn(() => ({
  load: { status: 'ready' },
  keys: { data: 'ok', kakao: 'ok' },
  rule: fillScoreRule(null),
  deptRule: fillDeptRule(null),
  candidates: [makeCandidate()],
  listings: [],
  notes: [],
  scan: {},
  index: null,
}))
vi.mock('@/components/location/useLocation', () => ({
  useLocation: () => locationData(),
  usePhotoUrls: () => ({}),
}))

afterEach(() => {
  pathname.mockReset()
  locationData.mockReset()
})

function draw(page: ReactElement) {
  const root = document.createElement('div')
  root.innerHTML = renderToStaticMarkup(page)
  return root
}

function headline(root: HTMLElement, title: string, eyebrow?: string) {
  expect([...root.querySelectorAll('h1')].map((node) => node.textContent)).toEqual([title])
  const h1 = root.querySelector('h1')!
  expect(h1.closest('[hidden], [aria-hidden="true"], .sr-only, .hidden')).toBeNull()
  expect([...h1.classList]).toEqual(expect.arrayContaining(['text-headline-page', 'font-semibold', 'text-ink']))
  const head = h1.closest('[data-rise="0"]')
  expect(head).not.toBeNull()
  const labels = [...h1.parentElement!.querySelectorAll(':scope > p')]
  expect(labels.map((p) => p.textContent)).toEqual(eyebrow ? [eyebrow] : [])
  if (eyebrow) {
    expect(h1.previousElementSibling).toBe(labels[0])
    expect([...labels[0]!.classList]).toEqual(expect.arrayContaining(['text-body', 'font-semibold', 'text-accent']))
  }
}

describe('다른 탭 묶음 2의 PageHeadline', () => {
  it.each([
    ['설정', <SettingsPage key="r98c12" />],
    ['AI 리포트', <AiReportScreen key="r99c16" today={today} />],
    ['MediAi', <MediaiScreen key="r100c16" isAdmin={false} hospitalName="예시 의원" />],
    ['수입지출', <CashbookScreen key="r101c14" />],
    ['ERP 마감', <ErpScreen key="r102c16" />],
    ['직원', FRAMES['/staff']({ children: <p>체험 본문</p> })],
  ] as const)('AC-17117.1: %s 탭은 제목과 같은 윗줄을 반복하지 않는다', (title, page) => {
    headline(draw(page), title)
  })

  it('AC-17117.1: 처음 질문은 병원 문구를 읽기 전에도 설정 아래 기존 제목을 쓴다', () => {
    const root = draw(<FirstRunScreen />)
    expect(root.textContent).toContain('병원 문구를 읽는 중이에요…')
    headline(root, '우리 병원 메모 모양 맞추기', '설정')
  })

  it.each([
    ['/consulting', '종합상황실'],
    ['/consulting/analysis', '병원 정밀분석'],
    ['/consulting/meeting', '원장님 미팅'],
    ['/consulting/journey', '환자 진료 과정'],
    ['/consulting/simulator', '경영 시뮬레이터'],
    ['/consulting/benchmark', '의원 벤치마킹'],
    ['/consulting/work', '업무관리'],
    ['/consulting/outcome', '성과관리'],
    ['/consulting/report', 'AI 보고서'],
  ])('AC-17117.1: %s는 컨설팅 아래 기존 제목 %s를 쓴다', (path, title) => {
    pathname.mockReturnValue(path)
    headline(draw(<ConsultingFrame today={today}>본문</ConsultingFrame>), title, '컨설팅')
  })

  it('AC-17117.1: 입지 분석은 내려놓은 후보를 빼고 세며 제목과 관리 안내를 유지한다', () => {
    const data = locationData()
    data.candidates.push(makeCandidate({ id: 'b', status: 'dropped' }), makeCandidate({ id: 'c' }))
    locationData.mockReturnValue(data)
    const root = draw(<LocationScreen tab="report" />)
    expect(root.querySelector('header')?.textContent).toContain('후보 2곳')
    expect(root.textContent).toContain('관리자만 보여요')
    headline(root, '입지 분석')
  })

  it.each([
    ['후보 없음', 'ready', 'ok', '아직 후보가 없어요'],
    ['열쇠 없음', 'ready', 'missing', '자료 열쇠를 넣으면 시작할 수 있어요'],
    ['읽기 실패', 'failed', 'ok', '다시 읽기'],
  ])('AC-17117.1: 입지 분석 %s 화면의 StartHead도 같은 제목과 관리 안내를 쓴다', (_, status, key, text) => {
    locationData.mockReturnValue({ ...locationData(), load: { status }, keys: { data: key, kakao: key }, candidates: [] })
    const root = draw(<LocationScreen />)
    expect(root.textContent).toContain(text)
    expect(root.textContent).toContain('관리자만 보여요')
    headline(root, '입지 분석')
  })
})

describe('탭 머리말로 바꾸지 않는 곳', () => {
  it('AC-17117.2: 입지 자료가 오기 전에는 읽는 중 안내만 있고 h1을 새로 만들지 않는다', () => {
    locationData.mockReturnValue({ ...locationData(), load: { status: 'loading' }, candidates: [] })
    const root = draw(<LocationScreen />)
    expect(root.querySelector('[role="status"]')?.textContent).toBe('입지 분석 자료를 불러오고 있어요')
    expect(root.querySelector('h1')).toBeNull()
  })

  it.each([
    ['컴퓨터 창', <ComputerWindow key="r161c15" />, 'MediAi', 'text-body'],
    ['앱 안 없는 주소', <NotFoundScreen key="r162c19" where="app" />, '찾는 화면이 없어요', 'text-title'],
    ['앱 밖 없는 주소', <NotFoundScreen key="r163c19" where="outside" />, '찾는 화면이 없어요', 'text-heading-m'],
    ['준비 중', <NotReadyScreen key="r164c14" feature={{ title: '예시 기능은 준비 중이에요', intro: '안내', items: [] }} />, '예시 기능은 준비 중이에요', 'text-heading-m'],
  ] as const)('AC-17117.2: %s 제목은 글과 크기를 유지한다', (_, page, text, size) => {
    const root = draw(page)
    expect([...root.querySelectorAll('h1')].map((h) => h.textContent)).toEqual([text])
    expect(root.querySelector('h1')?.classList).toContain(size)
    expect(root.querySelector('[data-rise="0"]')).toBeNull()
  })

  it('AC-17117.2: 컨설팅 종이 제목은 밝은 울타리 안에서 보고서의 글과 모양을 유지한다', () => {
    const root = draw(<ReportPaper report={{
      v: 1, title: '예시 의원 11월 보고서', clinicName: '예시 의원', month: '2026-11',
      audience: 'owner', madeOn: today, sections: [], evidence: [], ai: false,
    }} />)
    expect(root.querySelectorAll('h1')).toHaveLength(1)
    const title = root.querySelector('[data-paper] article h1')
    expect(title?.textContent).toBe('예시 의원 11월 보고서')
    expect(title?.classList).toContain('text-st-22')
    expect(title?.closest('[data-rise="0"]')).toBeNull()
  })
})

function hasTone(node: Element | null, tone: keyof typeof ds.tone) {
  expect(node).not.toBeNull()
  expect([...node!.classList]).toEqual(expect.arrayContaining(ds.tone[tone].split(' ')))
}

describe('밝은 울타리 밖의 ds.tone', () => {
  const clinic = {
    id: 'a', name: '예시 의원', applicantName: '가나', email: 'a@example.test', phone: null,
    status: 'approved', emr: 'other', createdAt: '2026-11-01T00:00:00Z',
  } as const
  const base = makeBase()
  const list = buildBitList([sampleDay(today)], bitAll())

  it.each([
    ['의원 삭제', <DeleteClinicDialog key="r199c15" row={clinic} onCancel={vi.fn()} onConfirm={vi.fn()} />],
    ['AI 다시 분석', <RedoDialog key="r200c18" month="2026-11" onCancel={vi.fn()} onConfirm={vi.fn()} />],
    ['수입지출 삭제', <AskDelete key="r201c17" title="지울까요?" text="예시" onClose={vi.fn()} onDelete={vi.fn()} />],
    ['컨설팅', <ConsultingDialog key="r202c13" title="예시" onClose={vi.fn()}>본문</ConsultingDialog>],
    ['ERP 채우기', <FillDialog key="r203c17" list={list} hospital="예시 의원" gate="missing" helloError={null} call={vi.fn()} onRetry={vi.fn()} onClose={vi.fn()} />],
    ['후보 더하기', <AddCandidatePanel key="r204c16" today={today} center={{ lat: 37, lng: 127 }} listings={[]} onFind={vi.fn()} onSpot={vi.fn()} onSave={vi.fn()} onClose={vi.fn()} />],
    ['후보 삭제', <DeleteCandidateDialog key="r205c15" name="예시 후보" onConfirm={vi.fn()} onCancel={vi.fn()} onDone={vi.fn()} />],
    ['과목 고르기', <DeptPicker key="r206c16" open rule={fillDeptRule(null)} onChange={vi.fn()} onSave={vi.fn()} onClose={vi.fn()} />],
    ['분석 방법', <MethodPanel key="r207c15" open weights={fillScoreRule(null).weights} rivalShort="예시" onOpenSources={vi.fn()} onClose={vi.fn()} />],
    ['MediAi', <MediaiDialog key="r208c16" title="예시" width="w-128" busy={false} onClose={vi.fn()}>본문</MediaiDialog>],
    ['휴가', <LeaveDialog key="r209c12" title="예시" onClose={vi.fn()}>본문</LeaveDialog>],
    ['직원 확인', <ConfirmDialog key="r210c15" title="예시" body="본문" confirmLabel="확인" busy={false} onConfirm={vi.fn()} onCancel={vi.fn()} />],
    ['명단 미리보기', <ExcelPreview key="r211c17" fileName="예시" read={{ problem: null, rows: [] }} members={[]} leftover="pay" onImport={vi.fn()} onCancel={vi.fn()} />],
    ['근무표', <DayDialog key="r212c13" member={MEMBERS[0]!} day={today} plans={base.plans} changes={[]} overtime={[]} ctx={base.clinic.profile} store={base.store} onClose={vi.fn()} onSaved={vi.fn()} onFailed={vi.fn()} />],
  ] as const)('AC-17118.4: %s 창 뒤 가림막은 scrim이다', (_, dialog) => {
    hasTone(draw(dialog).querySelector('.fixed.inset-0'), 'scrim')
  })

  it.each([
    ['ERP', <Toast key="r218c13" note={{ ok: true, head: '예시', tail: '완료' }} />],
    ['휴가', <LeaveNotice key="r219c12" notice={{ text: '예시', n: 1 }} />],
  ] as const)('AC-17118.4: %s 알림은 toast다', (_, notice) => {
    hasTone(draw(notice).querySelector('.fixed.bottom-6'), 'toast')
  })

  it.each(['report', 'compare'] as const)('AC-17118.4: 입지 분석 %s의 후보 글자 표지는 badge다', (tab) => {
    const root = draw(<LocationScreen tab={tab} />)
    const letter = [...root.querySelectorAll('span')].find((el) => el.textContent === 'A')
    hasTone(letter ?? null, 'badge')
  })

  it('AC-17118.4: 치료마다 재료비 비율 막대의 목표 선은 mark다', () => {
    const data = sampleData()
    const book = {
      state: 'ready', data, reload: vi.fn(), saveLine: vi.fn(), deleteLine: vi.fn(), saveFixed: vi.fn(),
      deleteFixed: vi.fn(), toggleSkip: vi.fn(), saveRecipe: vi.fn(), saveGoal: vi.fn(), saveCares: vi.fn(),
    } as const
    const root = draw(
      <CareView data={data} month="2026-11" today={SAMPLE_TODAY} book={book}
        codes={{ state: 'ready', codes: sampleCodes(), reload: vi.fn() }} say={vi.fn()} />,
    )
    const lines = root.querySelectorAll('[data-bar] [data-goal]')
    expect(lines.length).toBeGreaterThan(0)
    for (const line of lines) hasTone(line, 'mark')
  })
})

const folders = [
  'settings', 'admin', 'ai-report', 'mediai', 'location', 'consulting', 'cashbook', 'erp',
  'staff', 'demo', 'common', 'revenue', 'install', 'clinic', 'preview',
]
const prefix = 'src/components/'
const files = execFileSync('git', ['ls-files', '-z', '--', ...folders.map((dir) => prefix + dir + '/')], { encoding: 'utf8' })
  .split('\0')
  .filter((file) => /\.tsx?$/.test(file) && !file.includes('.test.'))

function source(file: string) {
  if (!files.includes(file)) throw new Error('Git에 등록된 묶음 2 소스가 아님 — ' + file)
  return readFileSync(file, 'utf8')
}

describe('묶음 2 소스 검사', () => {
  it.each(folders)('AC-17118.2: %s 안에서 밝은 울타리 밖의 뒤집힌 색과 overflow-hidden은 0건이다', (dir) => {
    const scoped = files.filter((file) => file.startsWith(prefix + dir + '/'))
    expect(scoped.length).toBeGreaterThan(0)
    const issues = scoped.flatMap((file) => classTextsOf(source(file), file, PAPER_PARTS).flatMap((text) => {
      const errors = darkBreaks(text)
      if (/(?:^|[\s:])!?overflow-hidden!?(?=\s|$)/.test(text)) errors.push('overflow-hidden 대신 overflow-clip')
      return errors.map((why) => file + ' — ' + why)
    }))
    expect(issues).toEqual([])
  })

  it.each([
    'settings/SettingsPage', 'settings/HospitalPhrases', 'admin/AdminApplications',
    'admin/AdminNav', 'location/LocationScreen', 'staff/StaffNav',
  ])('AC-17118.2: %s의 지금 칸은 밑줄을 유지하고 글자도 text-accent다', (name) => {
    const file = prefix + name + '.tsx'
    const underlined = classTextsOf(source(file), file, PAPER_PARTS)
      .map((text) => text.split(' '))
      .filter((words) => words.some((word) => word.endsWith('after:bg-accent')))
    expect(underlined.length).toBeGreaterThan(0)
    for (const words of underlined) {
      const variant = words.find((word) => word.endsWith('after:bg-accent'))!.slice(0, -'after:bg-accent'.length)
      expect(words).toContain(variant + 'text-accent')
      expect(words).not.toContain(variant + 'text-ink')
    }
  })

  // 복사·저장 뒤에만 나오는 알림은 실제 쓰기를 실행하지 않고 공통 모양 연결을 본다.
  it.each(['ai-report/AiReportScreen', 'cashbook/CashbookScreen', 'erp/settings/SettingsPanel'])(
    'AC-17118.4: %s의 잠깐 뜨는 알림도 ds.tone.toast를 쓴다',
    (name) => {
      expect(/\bds\.tone\.toast\b/.test(source(prefix + name + '.tsx')), name).toBe(true)
    },
  )
})
