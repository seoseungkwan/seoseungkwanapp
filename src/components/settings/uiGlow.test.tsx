// @vitest-environment jsdom
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { act, cleanup, render } from '@testing-library/react'
import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AdminApplications } from '@/components/admin/AdminApplications'
import { AdminNav } from '@/components/admin/AdminNav'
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
import { StaffNav } from '@/components/staff/StaffNav'
import { LeaveDialog } from '@/components/staff/leave/LeaveDialog'
import { LeaveNotice } from '@/components/staff/leave/LeaveNotice'
import { ConfirmDialog } from '@/components/staff/roster/ConfirmDialog'
import { ExcelPreview } from '@/components/staff/roster/ExcelPreview'
import { DayDialog } from '@/components/staff/schedule/DayDialog'
import { makeBase, MEMBERS } from '@/components/staff/schedule/scheduleTestKit'
import { ds } from '@/components/ui/classes'
import { classTextsOf, darkBreaks } from '@/components/ui/darkRules'
import { PAPER_PARTS } from '@/components/ui/paperRoots'
import { TOAST_MS } from '@/components/ui/Toast'
import * as admin from '@/lib/auth/admin'
import * as adminRemove from '@/lib/auth/adminRemove'
import * as adminSync from '@/lib/auth/adminSync'
import * as adminView from '@/lib/auth/adminView'
import { sampleCodes, sampleData, SAMPLE_TODAY } from '@/lib/cashbook/fixture'
import { buildBitList } from '@/lib/erp/bitList'
import { bitAll, sampleDay } from '@/lib/erp/erp.test.data'
import { fillDeptRule } from '@/lib/location/depts'
import { fillScoreRule } from '@/lib/location/score'
import { neutralPhrases } from '@/lib/precheck/memo'
import * as claimSettings from '@/lib/storage/claimSettings'
import * as memoAuto from '@/lib/storage/memoAuto'
import * as memoBook from '@/lib/storage/memoBook'
import * as stats from '@/lib/storage/stats'
import { FirstRunScreen } from './firstRun/FirstRunScreen'
import { HospitalPhrases } from './HospitalPhrases'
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

// ui-mockb §1: 다른 탭 머리말은 큰 크기(hero = text-headline). MediAi만 대화 창 높이 때문에 page 크기다
function headline(root: HTMLElement, title: string, eyebrow?: string) {
  expect([...root.querySelectorAll('h1')].map((node) => node.textContent)).toEqual([title])
  const h1 = root.querySelector('h1')!
  expect(h1.closest('[hidden], [aria-hidden="true"], .sr-only, .hidden')).toBeNull()
  expect([...h1.classList]).toEqual(expect.arrayContaining([title === 'MediAi' ? 'text-headline-page' : 'text-headline', 'font-semibold', 'text-ink']))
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
  ] as const)('AC-17118.4: %s 알림은 공용 알림 띠(data-toast)다', (_, notice) => {
    // ui-mockb AC-17208.2: ERP 쪽지는 공용 Toast가 그린다(옛 .fixed.bottom-6 상자 대신)
    const toast = draw(notice).querySelector('[role="status"][data-toast]')
    expect(toast).not.toBeNull()
    expect(toast!.textContent).toContain('예시 · 완료')
  })

  // ui-mockb: 휴가 알림은 공용 Toast의 표시 방식과 종료 시간을 따른다.
  it('AC-17118.4: 휴가 알림은 공용 Toast로 뜨고 정해진 시간 뒤 사라진다', () => {
    vi.useFakeTimers()
    try {
      const view = render(<LeaveNotice notice={{ text: '예시', n: 1 }} />)
      const toast = view.getByRole('status')
      expect(toast.textContent).toBe('예시')
      expect(toast.hasAttribute('data-toast')).toBe(true)
      act(() => { vi.advanceTimersByTime(TOAST_MS - 1) })
      expect(view.getByRole('status').textContent).toBe('예시')
      act(() => { vi.advanceTimersByTime(1) })
      expect(view.queryByRole('status')).toBeNull()
      expect(view.queryByText('예시')).toBeNull()
    } finally {
      cleanup()
      vi.useRealTimers()
    }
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

  // ui-mockb: 여섯 화면 모두 밑줄 대신 현재 칸에만 공용 작은 탭의 강조 바탕과 글자색이 보인다.
  it.each([
    ['settings/SettingsPage', () => draw(<SettingsPage />).querySelector('nav[aria-label="설정 안 메뉴"]')!],
    ['settings/HospitalPhrases', async () => {
      vi.spyOn(claimSettings, 'readHospitalSettings').mockResolvedValue({ phrases: neutralPhrases(), dxLinks: [] })
      vi.spyOn(memoBook, 'readMemoBook').mockResolvedValue(null)
      vi.spyOn(memoAuto, 'readMemoAuto').mockResolvedValue(null)
      vi.spyOn(stats, 'readDays').mockResolvedValue({ rows: [], dropped: 0, latest: null, fromFile: false })
      return render(<HospitalPhrases />).findByRole('tablist', { name: '병원 문구 묶음' })
    }],
    ['admin/AdminApplications', async () => {
      vi.spyOn(admin, 'listApplications').mockResolvedValue([])
      vi.spyOn(admin, 'listAdminHospitals').mockResolvedValue([])
      vi.spyOn(adminView, 'listViewHospitals').mockResolvedValue([])
      vi.spyOn(adminSync, 'listUploadStatus').mockResolvedValue(new Map())
      vi.spyOn(memoAuto, 'readMemoAutoList').mockResolvedValue(new Map())
      vi.spyOn(adminRemove, 'listHidden').mockResolvedValue(new Set<string>())
      return render(<AdminApplications />).findByRole('tablist', { name: '신청 상태' })
    }],
    ['admin/AdminNav', () => draw(<AdminNav current="/admin/compare" />).querySelector('nav')!],
    ['location/LocationScreen', () => draw(<LocationScreen tab="compare" />).querySelector('nav[aria-label="입지 분석 안 메뉴"]')!],
    ['staff/StaffNav', () => draw(<StaffNav />).querySelector('nav')!],
  ] as const)('AC-17118.2: %s의 지금 칸만 공용 탭의 바탕과 글자색으로 강조한다', async (_, show) => {
    try {
      const row = await show()
      const pill = ds.tabs.pill
      expect([...row.classList]).toEqual(expect.arrayContaining(pill.row.split(' ')))
      const items = [...row.querySelectorAll('a, button')]
      const selected = items.filter((item) => item.matches('[aria-current="page"], [aria-selected="true"]'))
      expect(items.length).toBeGreaterThan(1)
      expect(selected).toHaveLength(1)
      expect(selected[0]!.closest('[hidden], [aria-hidden="true"], .hidden, .sr-only')).toBeNull()
      for (const item of items) {
        const on = item === selected[0]
        for (const c of pill.on.split(' ')) expect(item.classList.contains(c), c).toBe(on)
        expect(item.classList.contains('text-ink-2')).toBe(!on)
        expect(item.classList.contains('text-ink')).toBe(false)
      }
    } finally {
      cleanup()
      vi.restoreAllMocks()
    }
  })

  // 복사·저장 뒤에만 나오는 알림은 실제 쓰기를 실행하지 않고 공통 모양 연결을 본다.
  // ui-mockb: 복사 실패는 공용 Toast에 연결하고 실제 문구와 표시 시간은 AC-709.6에서 확인한다.
  it('AC-17118.4: ai-report/AiReportScreen의 복사 실패 알림은 공용 Toast를 쓴다', () => {
    const code = source(prefix + 'ai-report/AiReportScreen.tsx')
    expect(code).toMatch(/import\s*\{\s*Toast\s*\}\s*from\s*['"]@\/components\/ui\/Toast['"]/)
    expect(code).toMatch(/<Toast\b[^>]*\btext=\{COPY_FAILED_TEXT\}/)
  })

  // ui-mockb AC-17208.2: 묶음 1의 잠깐 뜨는 알림은 공용 Toast가 그린다
  it.each(['cashbook/CashbookScreen', 'erp/settings/SettingsPanel'])(
    'AC-17118.4: %s의 잠깐 뜨는 알림도 공용 Toast를 쓴다',
    (name) => {
      const code = source(prefix + name + '.tsx')
      expect(code, name).toMatch(/import\s*\{\s*Toast\s*\}\s*from\s*['"]@\/components\/ui\/Toast['"]/)
      expect(code, name).toMatch(/<Toast\b/)
    },
  )
})
