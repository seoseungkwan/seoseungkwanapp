// @vitest-environment jsdom
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { testClinic, TEST_GROUPS, TEST_TODAY } from '@/components/admin/compare/stats/testParts'
import { AnalysisScreen } from '@/components/consulting/analysis/AnalysisScreen'
import { ConsultingFrame } from '@/components/consulting/ConsultingFrame'
import { MeetingScreen } from '@/components/consulting/meeting/MeetingScreen'
import { ReportScreen } from '@/components/consulting/report/ReportScreen'
import { SituationScreen } from '@/components/consulting/situation/SituationScreen'
import type { ConsultingStore } from '@/components/consulting/store'
import { cardStore } from '@/components/consulting/testCards'
import { fakeStore, makeTask, makeVisit, NO_NOTES } from '@/components/consulting/testStore'
import { workBook } from '@/components/consulting/work/testBook'
import { WorkScreen } from '@/components/consulting/work/WorkScreen'
import { AppShell } from '@/components/shell/AppShell'
import { groupKey } from '@/components/stats/treatmentView'
import { addDays, addMonths, monthOf } from '@/lib/analytics/dates'
import { makeFacts, makeMonth, makeSeries } from '@/lib/consulting/fixtures'
import type { DayShift } from '@/lib/staff/schedule'
import type { Clinic, ClinicFacts, ClinicMember, ConsultNotes, MonthBoard } from '@/types/consulting'
import type { StatsRxGroup } from '@/types/rxGroups'

// 사진 훑기 틀 — 컨설팅 (spec ui-glow TASK-15 · AC-17119.1, design.md '결정과 트레이드오프' 사진 훑기 틀).
// 체험판이 막는 /consulting을 지어낸 자료로 앱 틀(AppShell) + 컨설팅 틀(ConsultingFrame, 왼쪽 메뉴)째 그려,
// 자료를 다 읽은 뒤의 DOM을 test-results/ui-glow-shots/<이름>.html로 쓴다(커밋 안 함). 사진은 e2e/uiGlowShots.spec.ts가 빌드한 CSS를 붙여 1440 폭으로 찍는다.
// 흉내는 그 화면의 시험(situation · analysis · work · report · meeting 의 *.test.tsx)과 같은 가짜 저장소(testStore · testBook · testCards)다.
// 앱 길 · 로그인 · CSP는 건드리지 않는다. 의원 · 원장님 · 숫자는 모두 지어낸 값이다

vi.setConfig({ testTimeout: 60_000 })
configure({ asyncUtilTimeout: 20_000 }) // PC가 바쁘면 첫 그림이 1초를 넘는다

const SHOT_DIR = join(process.cwd(), 'test-results', 'ui-glow-shots')
/** 앱 뿌리(src/app/layout.tsx)의 <html lang="ko" class={글꼴 변수}>. 글꼴 변수 class 이름은 빌드가 정하므로 e2e가 빌드한 CSS에서 찾아 바꾼다 */
const FONT_CLASS = '__ui_glow_font__'
/** e2e가 빌드한 CSS(<style>)로 바꾸는 자리 */
const CSS_SLOT = '<!--ui-glow-css-->'
/** React가 속성이 아니라 DOM 값으로만 쥔 입력 상태(고른 칸 · 체크 · 적은 글)를 속성으로 옮긴다 — innerHTML에 남게 */
function freezeForms() {
  for (const option of document.querySelectorAll('option')) option.toggleAttribute('selected', option.selected)
  for (const input of document.querySelectorAll('input')) {
    if (input.type === 'checkbox' || input.type === 'radio') input.toggleAttribute('checked', input.checked)
    else if (input.type !== 'file') input.setAttribute('value', input.value)
  }
  for (const area of document.querySelectorAll('textarea')) area.textContent = area.value
}
function writeShot(name: string) {
  freezeForms()
  mkdirSync(SHOT_DIR, { recursive: true })
  const html = `<!doctype html><html lang="ko" class="${FONT_CLASS}"><head><meta charset="utf-8"><title>${name}</title>${CSS_SLOT}</head><body>${document.body.innerHTML}</body></html>`
  writeFileSync(join(SHOT_DIR, `${name}.html`), html)
}

// ── 흉내 ─────────────────────────────────────────────────────

const { pathname } = vi.hoisted(() => ({ pathname: vi.fn(() => '/consulting') }))
vi.mock('next/navigation', () => ({ usePathname: pathname, useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }) }))
// 앱 틀의 보이지 않는 일꾼(저절로 올리기 · 구글 · 리비짓 · 카톡 · 공지 창)은 아무것도 그리지 않는다 → 비트 · 서버를 부르지 않게 비운다
vi.mock('@/components/autoUpload/AutoUpload', () => ({ AutoUpload: () => null }))
vi.mock('@/components/gsheet/auto/GoogleSheetAuto', () => ({ GoogleSheetAuto: () => null }))
vi.mock('@/components/gcal/GcalSync', () => ({ GcalSync: () => null }))
vi.mock('@/components/revisit/auto/RevisitAuto', () => ({ RevisitAuto: () => null }))
vi.mock('@/components/kakao/auto/KakaoAuto', () => ({ KakaoAuto: () => null }))
vi.mock('@/components/announce/live/AnnounceLive', () => ({ AnnounceLive: () => null }))
vi.mock('@/lib/storage/notices', () => ({ NOTICES_CHANGED: 'notices:changed', unreadCount: vi.fn(async () => 'failed') }))
// 머리 '보는 의원' 단추 · 병원 로고 · 계정 메뉴가 쓰는 클라이언트(눌러 열지 않으므로 읽기 답만 빈 것). 컨설팅 자료는 틀에 넘긴 가짜 저장소로만 읽는다
vi.mock('@/lib/supabase/browser', () => ({
  supabaseBrowser: () => ({ rpc: async () => ({ data: [], error: null }), auth: { signOut: vi.fn() } }),
}))

// ── 그리기 ───────────────────────────────────────────────────

const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setTimeout(resolve, 0))
  })
function frame(path: string, today: string, store: ConsultingStore, page: ReactNode) {
  pathname.mockReturnValue(path)
  return render(
    <AppShell hospitalName="가나정형외과" email="admin@example.com" isAdmin>
      <ConsultingFrame today={today} store={store}>
        {page}
      </ConsultingFrame>
    </AppShell>,
  )
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-13T01:30:00Z'))
  // 움직임 줄이기 켬으로 그린다(세는 숫자가 끝값으로 서 있게). 다른 미디어 물음은 거짓
  window.matchMedia = ((query: string) =>
    ({ matches: query.includes('prefers-reduced-motion: reduce'), media: query, onchange: null, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false }) as MediaQueryList) as typeof window.matchMedia
  Element.prototype.scrollIntoView = () => {}
  vi.stubGlobal('print', vi.fn())
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

// ── 종합상황실(SituationScreen.test.tsx와 같은 자료) ──────────────

const SIT_TODAY = '2026-12-13'
const SIT_CLINICS: Clinic[] = [
  { id: 'a', name: '가나정형외과', own: true, region: '부산' },
  { id: 'b', name: '다라통증의학과', own: false, region: '경남' },
  { id: 'c', name: '마바의원', own: false, region: '대구' },
]
/** a · b는 최근 4주에 내원이 크게 줄고 c는 그대로 */
const sitSeries = (id: string, from: string) =>
  makeSeries({
    id, from, to: addDays(SIT_TODAY, -1),
    day: (day) => {
      const visits = id !== 'c' && day >= addDays(SIT_TODAY, -28) ? 60 : 100
      return { visits, fresh: Math.trunc(visits / 10), revenue: visits * 50_000 }
    },
  })
const SIT_NOTES: ConsultNotes = {
  ...NO_NOTES,
  visits: [makeVisit({ id: 'v1', clinicId: 'a', day: '2026-12-01' }), makeVisit({ id: 'v2', clinicId: 'b', status: 'planned', day: SIT_TODAY, title: '월간 미팅' })],
  tasks: [makeTask({ id: 't1', clinicId: 'b', title: '예약 전화 다시 짜기', due: '2026-12-10', priority: 'high' }), makeTask({ id: 't2', clinicId: 'a', title: '끝난 것', status: 'done' })],
}

// ── 병원 정밀분석(AnalysisScreen.test.tsx와 같은 자료) ─────────────

const AN_A: Clinic = { id: 'a', name: '가나정형외과', own: true, region: '부산' }
const lineOf = (d: string) =>
  d < '2026-01-01'
    ? { visits: 80, fresh: 8, revenue: 4_000_000, insured: 2_600_000, nonPay: 1_400_000, other: 0 }
    : d >= '2026-11-01'
      ? { visits: 100, fresh: 10, revenue: 5_000_000, insured: 3_200_000, nonPay: 1_800_000, other: 0 }
      : { visits: 105, fresh: 12, revenue: 5_600_000, insured: 3_300_000, nonPay: 2_300_000, other: 0 }
const anSeries = (id: string, from: string) =>
  makeSeries({ id, from, to: addDays(TEST_TODAY, -1), day: (d) => ({ ...lineOf(d), cohort: lineOf(d).fresh, back7: 3, back14: 4, back30: 5 }) })
const MANUAL: StatsRxGroup = { id: 'g1', name: '도수치료', codes: ['MT1'], out: [], cond: [], sortOrder: 1 }
const manual = groupKey(MANUAL.codes, MANUAL)
const doctors = (a: number, b: number) => [{ name: '김가나', key: 'D1', amount: a, visits: 1_300 }, { name: '이다라', key: 'D2', amount: b, visits: 1_200 }]
const AN_MONTHS: MonthBoard[] = [
  makeMonth('2026-09', doctors(50_000_000, 50_000_000), { mix: { [manual]: [380, 34_000_000] } }),
  makeMonth('2026-10', doctors(60_000_000, 74_400_000), { mix: { [manual]: [400, 36_000_000] } }),
  makeMonth('2026-11', doctors(70_000_000, 55_000_000), { mix: { [manual]: [300, 30_000_000] } }),
]
const SHIFT: DayShift = { start: 540, end: 1080, lunchFrom: 780, lunchTo: 840 }
const member = (id: string): ClinicMember => ({ id, job: '간호조무사', employment: 'regular', weeklyHours: 40, hiredOn: '2024-01-01', leftOn: null })
const TEAM = ['m1', 'm2', 'm3', 'm4', 'm5']
const PAID: Partial<ClinicFacts> = {
  groups: [MANUAL],
  members: TEAM.map(member),
  plans: TEAM.map((staffId) => ({ staffId, from: '2024-01-01', week: [SHIFT, SHIFT, SHIFT, SHIFT, SHIFT, null, null], sat: 'every' as const })),
  pay: ['2026-10', '2026-11'].map((month) => ({ month, staff: 25_000_000, employer: 2_500_000, byJob: {} })),
}

// ── 보고서(ReportScreen.test.tsx와 같은 자료) ─────────────────────

const REP_TODAY = '2026-12-13'
const REP_CLINICS: Clinic[] = ['가나정형외과', '다라의원', '마바의원', '사아의원', '자차의원'].map((name, i) => ({ id: 'abcde'[i]!, name, own: i === 0, region: '부산' }))
const repSeries = (id: string, from: string) => {
  const size = { a: 1, b: 1.1, c: 0.9, d: 1.05, e: 0.95 }[id] ?? 1
  const drop = (d: string) => (id === 'a' && d >= '2026-11-01' ? 0.7 : 1)
  return makeSeries({ id, from, to: addDays(REP_TODAY, -1), day: (d) => ({ visits: Math.round(100 * size * drop(d)), fresh: 10, revenue: 5_000_000 * size * drop(d), cohort: 10, back7: 3, back14: 4, back30: 6 }) })
}

describe('사진 훑기 틀 · 컨설팅 (AC-17119.1)', () => {
  it('AC-17119.1: 종합상황실 — 컨설팅 틀(왼쪽 메뉴)과 한눈에 · 먼저 볼 의원 · 의원 전체', async () => {
    frame('/consulting', SIT_TODAY, fakeStore({ clinics: SIT_CLINICS, today: SIT_TODAY, series: sitSeries, facts: (id) => makeFacts({ id }), notes: SIT_NOTES }), <SituationScreen today={SIT_TODAY} />)
    const top = await screen.findByRole('region', { name: '한눈에' })
    await waitFor(() => expect(top.textContent).toMatch(/열린 과제1/))
    await screen.findByRole('region', { name: '먼저 볼 의원' })
    await settle()
    writeShot('consulting-situation')
  })

  it('AC-17119.1: 병원 정밀분석 — 지난달', async () => {
    frame('/consulting/analysis', TEST_TODAY, fakeStore({ clinics: [AN_A], today: TEST_TODAY, series: anSeries, facts: (id) => makeFacts({ id, ...PAID }), months: () => AN_MONTHS }), <AnalysisScreen today={TEST_TODAY} />)
    fireEvent.click(await screen.findByRole('button', { name: '지난달' }))
    await screen.findByRole('region', { name: '한눈에' })
    await settle()
    writeShot('consulting-analysis')
  })

  it('AC-17119.1: 업무관리 — 달력 · 과제', async () => {
    const book = workBook({
      visits: [
        makeVisit({ day: '2026-12-03', nextDay: '2026-12-17', title: '첫 방문' }),
        makeVisit({ id: 'v2', clinicId: 'b', status: 'planned', day: '2026-12-17', title: '12월 미팅', kind: 'meeting' }),
      ],
      tasks: [
        makeTask({ title: '안내판 바꾸기', due: '2026-12-10', owner: '김 부장', status: 'doing' }),
        makeTask({ id: 't2', clinicId: 'b', title: '예약 전화 다시 짜기', due: '2026-12-20', priority: 'high' }),
      ],
    })
    frame('/consulting/work', '2026-12-13', book.store, <WorkScreen today="2026-12-13" />)
    await screen.findByRole('group', { name: '보기' })
    await settle()
    writeShot('consulting-work')
  })

  it('AC-17119.1: 보고서 — 밝은 보고서 종이', async () => {
    const store = fakeStore({ clinics: REP_CLINICS, today: REP_TODAY, series: repSeries, facts: (id) => makeFacts({ id }), notes: { ...NO_NOTES, tasks: [makeTask({ title: '안내 문자 보내기', due: '2026-12-20' })] } })
    frame('/consulting/report', REP_TODAY, store, <ReportScreen today={REP_TODAY} />)
    await screen.findByRole('article', { name: /경영 보고서/ })
    await settle()
    writeShot('consulting-report')
  })

  it('AC-17119.1: 미팅 — 발표 준비(밝은 발표 장)', async () => {
    const made = testClinic('many')
    const me: Clinic = { id: made.hospital.id, name: '가나정형외과', own: true, region: '부산' }
    const other: Clinic = { id: 'other', name: '다라통증의학과', own: false, region: '부산' }
    const last = addMonths(monthOf(TEST_TODAY), -1)
    const keys = TEST_GROUPS.map((g) => groupKey(g.codes, g))
    const series = (id: string, from: string) =>
      makeSeries({ id, from, to: addDays(TEST_TODAY, -1), day: (d) => ({ visits: id === me.id && d.startsWith(last) ? 60 : 100, fresh: id === me.id && d.startsWith(last) ? 5 : 10, revenue: id === me.id && d.startsWith(last) ? 3_000_000 : 5_000_000, cohort: 10, back7: 3, back14: 4, back30: 6 }) })
    const months = () =>
      Array.from({ length: 12 }, (_, i) => addMonths(last, -i)).map((month, i) =>
        makeMonth(
          month,
          [
            { key: 'd:DA', name: '김가나', visits: 600 - i, fresh: 60, amount: 30_000_000 },
            { key: 'd:DB', name: '이다라', visits: 400 - i, fresh: 30, amount: 20_000_000 },
          ],
          { mix: Object.fromEntries(keys.map((k, n) => [k, [100 * (n + 1), 1_000_000 * (n + 1)]])) },
        ),
      )
    const { store: cards } = cardStore(made)
    const store = fakeStore({ clinics: [me, other], today: TEST_TODAY, series, months, facts: (id) => makeFacts({ id, groups: [...TEST_GROUPS], blockKey: keys[0]! }), over: { cards: cards.cards, board: cards.board } })
    frame('/consulting/meeting', TEST_TODAY, store, <MeetingScreen today={TEST_TODAY} />)
    fireEvent.click(await screen.findByRole('button', { name: '지난달' }))
    await screen.findByRole('region', { name: '핵심 숫자' }, { timeout: 8000 })
    await settle()
    writeShot('consulting-meeting')
  })
})
