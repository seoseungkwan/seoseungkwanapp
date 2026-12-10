import { describe, expect, it } from 'vitest'
import type { BridgeState } from '@/types/bridge'
import type { DateRange } from '@/types/dates'
import type { BitSectionsView, DoctorsView, DoctorTable, PatientMix } from '@/types/stats'
import type { FileKey, UisCoverage } from '@/types/uisMerge'
import { uisCapsOf } from '@/lib/analytics/uisCaps'
import { eachDay, weekdayOf } from '@/lib/analytics/dates'
import { bitState, type BitSectionsShown } from '../sections/PatientMixSection'
import { rangeOf } from '../view'
import {
  CARD_IDS,
  STATS_TABS,
  SUMMARY_JUMPS,
  alertJump,
  bitItem,
  coverOf,
  doctorsTab,
  goText,
  needsLoad,
  savedItem,
  showDots,
  stampOf,
  tabsFor,
  uisMergeItem,
  type Cover,
  type StatsTabId,
} from './statsTabs'

// 옛 통계 바로가기 띠(StatsToc, stats-board AC-10027.8로 지움)의 카드 열 그대로(이름 · 바로가기 자리 id)
const TOC_LINKS: readonly { id: string; name: string }[] = [
  { id: 'stats-summary', name: '요약' },
  { id: 'stats-patients', name: '환자' },
  { id: 'stats-revenue', name: '매출' },
  { id: 'stats-sunap', name: '예약·전환' },
  { id: 'stats-calendar', name: '예약' },
  { id: 'stats-rx', name: '처방' },
  { id: 'stats-ops', name: '진료 운영' },
  { id: 'stats-report', name: '보고' },
]

// 통계 탭 나눠 보기의 순수 규칙 (stats-tabs TASK-1, design.md §1): 탭 목록 · 점 · 요약에서 갈 탭 · 원장님별 탭 상태 · 상태 한 줄 글.
// 시험의 오늘은 2026-12-02(수)이고 '오늘 진료 끝'은 꺼져 있다(마지막 끝난 날 = 12월 1일). 숫자·이름은 모두 지어낸 값이다(원장 A · 원장 B)

const TODAY = '2026-12-02'
const LAST_DAY = '2026-12-01'
const LAST_30 = rangeOf(TODAY, '30d', false) // 11월 2일 – 12월 1일
const LAST_12M = rangeOf(TODAY, '12m', false) // 2026년 1월 – 2026년 12월
const NOVEMBER = rangeOf(TODAY, { kind: 'month', unit: 'day', month: '2026-11' }, false)

const MIX: PatientMix = { total: { people: 320, visits: 540 }, compared: false, age: [], insurance: [], city: [], town: [] }
const NO_MIX: PatientMix = { ...MIX, total: { people: 0, visits: 0 } }
const row = (label: string, amount: number) => ({ label, patients: 10, newPatients: 2, visits: 20, amount, perVisit: amount / 20, share: null })
const TWO: DoctorTable = { kind: 'table', rows: [row('원장 A', 4_000_000), row('원장 B', 3_000_000)], total: row('합계', 7_000_000) }
const ready = (doctors: DoctorsView = TWO, mix: PatientMix = MIX): BitSectionsView => ({
  kind: 'ready',
  mix: { all: mix, new: mix },
  hours: { hours: [9, 10], rows: [], unknown: 0, peak: null },
  doctors,
})
const NONE: BitSectionsView = { kind: 'none' }
const OLD: BitSectionsView = { kind: 'old-helper' }

// bitState가 정한 안내 글(TASK-6이 글을 바꾸면 따라온다)
function noteText(view: BitSectionsShown): string {
  const state = bitState(view)
  if (state.kind !== 'note') throw new Error('안내 갈래가 아니에요')
  return state.note.text
}

describe('탭 목록 (AC-9101.1 · AC-9101.9 · AC-9108.1)', () => {
  it('AC-9101.1: 탭 아홉이 요약 · 환자 · 매출 · 예약·전환 · 예약 · 처방 · 진료 운영 · 원장님별 · 보고 차례다', () => {
    expect(STATS_TABS.map((tab) => tab.name)).toEqual(['요약', '환자', '매출', '예약·전환', '예약', '처방', '진료 운영', '원장님별', '보고'])
    expect(STATS_TABS.map((tab) => tab.id)).toEqual(['summary', 'patients', 'revenue', 'sunap', 'calendar', 'rx', 'ops', 'doctors', 'report'])
  })

  it('AC-9108.1: 점 후보(bitDot)는 환자 · 처방 · 진료 운영 · 원장님별 넷뿐이다(매출 · 예약·전환 · 보고 없음)', () => {
    expect(STATS_TABS.filter((tab) => tab.bitDot).map((tab) => tab.name)).toEqual(['환자', '처방', '진료 운영', '원장님별'])
  })

  it('AC-9101.9: 매출 · 예약·전환 · 예약 카드를 주지 않으면 그 탭이 빠지고 나머지 차례는 그대로다', () => {
    expect(tabsFor({ revenue: true, sunap: true, calendar: true })).toEqual(STATS_TABS)
    expect(tabsFor({ revenue: false, sunap: true, calendar: true }).map((tab) => tab.name)).toEqual(['요약', '환자', '예약·전환', '예약', '처방', '진료 운영', '원장님별', '보고'])
    expect(tabsFor({ revenue: true, sunap: false, calendar: false }).map((tab) => tab.name)).toEqual(['요약', '환자', '매출', '처방', '진료 운영', '원장님별', '보고'])
    expect(tabsFor({ revenue: false, sunap: false, calendar: false }).map((tab) => tab.id)).toEqual(['summary', 'patients', 'rx', 'ops', 'doctors', 'report'])
  })

  it('AC-9107.2: 탭 첫 카드 id(CARD_IDS)는 지금 바로가기 띠 id 그대로이고 원장님별만 새 id `stats-doctors`다', () => {
    const tocId = new Map(TOC_LINKS.map((link) => [link.name, link.id]))
    for (const tab of STATS_TABS) expect(CARD_IDS[tab.id]).toBe(tab.id === 'doctors' ? 'stats-doctors' : tocId.get(tab.name))
    expect(Object.keys(CARD_IDS).sort()).toEqual(STATS_TABS.map((tab) => tab.id).sort())
  })

  it('AC-9107.3: goText는 `{탭} 탭에서 보기`다', () => {
    const texts: [StatsTabId, string][] = [
      ['patients', '환자 탭에서 보기'],
      ['revenue', '매출 탭에서 보기'],
      ['sunap', '예약·전환 탭에서 보기'],
      ['calendar', '예약 탭에서 보기'],
      ['rx', '처방 탭에서 보기'],
      ['doctors', '원장님별 탭에서 보기'],
    ]
    for (const [id, text] of texts) expect(goText(id)).toBe(text)
  })
})

describe('점 (AC-9108.1 · AC-9108.4)', () => {
  const cases: [string, BitSectionsShown, boolean][] = [
    ['이 기기에서 안 불러옴(null)', null, true],
    ['불러왔지만 이 기간 없음(none)', NONE, true],
    ['답을 기다림(waiting)', 'waiting', false],
    ['이 기간 답 있음(ready)', ready(), false],
    ['옛 도우미(old-helper)', OLD, false],
  ]

  it.each(cases)('AC-9108.1: needsLoad — %s → %s', (_name, bit, needs) => {
    expect(needsLoad(bit)).toBe(needs)
  })

  it.each(cases)('AC-9108.1·AC-9108.4: showDots — %s, 불러올 수 있는 기기면 needsLoad와 같고 불러올 수 없으면 늘 없다', (_name, bit, needs) => {
    expect(showDots(bit, true)).toBe(needs)
    expect(showDots(bit, false)).toBe(false)
  })
})

describe('요약에서 갈 곳 (AC-9107.2 · AC-9107.3)', () => {
  it('AC-9107.2: 환자 요약 칸 → 환자 탭, 총매출 → 매출 탭 `매출 추이`, 건당 진료비 → 매출 탭 `건당 진료비`', () => {
    expect(SUMMARY_JUMPS.patients).toEqual({ tab: 'patients' })
    expect(SUMMARY_JUMPS.total).toEqual({ tab: 'revenue', inner: '매출 추이' })
    expect(SUMMARY_JUMPS.perVisit).toEqual({ tab: 'revenue', inner: '건당 진료비' })
  })

  it('AC-9107.3: 알림 이름 내원 · 신환 → 환자 탭', () => {
    expect(alertJump({ kind: 'up', name: '내원' })).toEqual({ tab: 'patients' })
    expect(alertJump({ kind: 'down', name: '신환' })).toEqual({ tab: 'patients' })
  })

  it('AC-9107.3: 예약 안 옴 알림(warn) → 예약 탭', () => {
    expect(alertJump({ kind: 'warn', name: '도수치료 예약 안 옴' })).toEqual({ tab: 'calendar' })
  })

  it('AC-9107.3: 그 밖(묶음 이름) → 처방 탭 + 카드 안 탭 `묶음별 추세`', () => {
    expect(alertJump({ kind: 'up', name: '도수치료' })).toEqual({ tab: 'rx', inner: '묶음별 추세' })
    expect(alertJump({ kind: 'down', name: '체외충격파' })).toEqual({ tab: 'rx', inner: '묶음별 추세' })
  })

  it('AC-9107.3: 줄 단추 이름 = `{alert.text}, {탭} 탭에서 보기`(기간 글 없음)', () => {
    const alert = { kind: 'up', name: '신환', text: '신환 · 이번 주 38명, 지난 4주 평균 30명보다 27% 많아요', range: '11/30~12/1' } as const
    expect(`${alert.text}, ${goText(alertJump(alert).tab)}`).toBe('신환 · 이번 주 38명, 지난 4주 평균 30명보다 27% 많아요, 환자 탭에서 보기')
  })
})

describe('원장님별 탭 상태 (AC-9103.5 · AC-9103.6)', () => {
  it('AC-9103.6: 답을 기다리는 중이면 waiting(제목·옆 글만)', () => {
    expect(doctorsTab('waiting')).toEqual({ kind: 'waiting' })
  })

  it('AC-9103.6: 이 기기에서 안 불러옴(null) → 안내 하나, 단추 있음(load)', () => {
    expect(doctorsTab(null)).toEqual({
      kind: 'note',
      note: { title: '비트 PC에서 불러오면 보여요', text: '진료 줄은 서버에 저장하지 않아서, 비트 PC에서 불러온 화면에서만 볼 수 있어요.', load: true },
    })
  })

  it('AC-9103.6: 이 기간 안 불러옴(none) → 안내 하나(글은 bitState 그대로), 단추 있음(load)', () => {
    expect(doctorsTab(NONE)).toEqual({ kind: 'note', note: { title: '이 기간은 아직 불러오지 않았어요', text: noteText(NONE), load: true } })
  })

  it('AC-9103.6: 옛 도우미 → 지금 글 그대로 안내 하나, 단추 없음', () => {
    expect(doctorsTab(OLD)).toEqual({
      kind: 'note',
      note: {
        title: '도우미를 업데이트하면 보여요',
        text: '새 도우미가 나이·보험·동네·접수 시각·원장님을 함께 읽어 와요. 비트 PC 연결 화면에서 업데이트할 수 있어요.',
        load: false,
      },
    })
  })

  it('AC-9103.6: 접수 없음(ready지만 접수 0) → `자료 없음` 안내 하나, 단추 없음', () => {
    expect(doctorsTab(ready(TWO, NO_MIX))).toEqual({ kind: 'note', note: { title: '자료 없음', text: '이 기간에 불러온 접수가 없어요.', load: false } })
  })

  it('AC-9103.5: 원장님이 한 분 이하(doctors.kind single) → single', () => {
    expect(doctorsTab(ready({ kind: 'single' }))).toEqual({ kind: 'single' })
  })

  it('AC-9103.5: 원장님 두 분 이상 → ready(칸 셋)', () => {
    expect(doctorsTab(ready())).toEqual({ kind: 'ready' })
  })
})

describe('저장된 숫자가 덮은 날 (AC-9106.2)', () => {
  const cover = (range = LAST_30, covered: DateRange[] = [], saved = true, lastDay = LAST_DAY) => coverOf(range, covered, lastDay, saved)

  it('AC-9106.2: 보는 기간을 모두 덮으면 all', () => {
    expect(cover(LAST_30, [{ from: '2026-10-01', to: '2026-12-01' }])).toEqual({ kind: 'all' })
    expect(cover(NOVEMBER, [{ from: '2026-11-01', to: '2026-11-30' }])).toEqual({ kind: 'all' })
  })

  it('AC-9106.2: 일부만 덮으면 part(30일 가운데 23일)', () => {
    expect(cover(LAST_30, [{ from: '2026-10-01', to: '2026-11-24' }])).toEqual({ kind: 'part', days: 30, covered: 23 })
  })

  it('AC-9106.2: 덮은 기간이 여럿이거나 겹쳐도 날마다 한 번만 센다', () => {
    expect(cover(LAST_30, [{ from: '2026-11-02', to: '2026-11-05' }, { from: '2026-11-10', to: '2026-11-12' }])).toEqual({ kind: 'part', days: 30, covered: 7 })
    expect(cover(LAST_30, [{ from: '2026-11-01', to: '2026-11-10' }, { from: '2026-11-05', to: '2026-11-12' }])).toEqual({ kind: 'part', days: 30, covered: 11 })
  })

  it('AC-9106.2: 휴진일도 덮인 날이다(덮은 기간 안이면 줄이 없어도 센다)', () => {
    // 11월 8일(일)·15일(일) 휴진이어도 덮은 기간 하나가 모두 덮는다
    expect(cover(NOVEMBER, [{ from: '2026-11-01', to: '2026-11-30' }])).toEqual({ kind: 'all' })
  })

  it('AC-9106.2: 저장된 숫자가 있는데 이 기간에 덮인 날이 없으면 none', () => {
    expect(cover(LAST_30, [{ from: '2026-09-01', to: '2026-09-30' }], true)).toEqual({ kind: 'none' })
    expect(cover(LAST_30, [], true)).toEqual({ kind: 'none' })
  })

  it('AC-9106.2: 저장된 숫자가 하나도 없으면 empty', () => {
    expect(cover(LAST_30, [], false)).toEqual({ kind: 'empty' })
  })

  it('AC-9106.2: 끝은 기간 끝과 마지막 끝난 날 중 이른 날이다(최근 12개월은 날 수로)', () => {
    // 최근 12개월 = 1월 1일 ~ 12월 31일이지만 센 끝은 마지막 끝난 날 12월 1일(335일)
    expect(cover(LAST_12M, [{ from: '2026-01-01', to: '2026-12-01' }])).toEqual({ kind: 'all' })
    expect(cover(LAST_12M, [{ from: '2026-01-01', to: '2026-11-24' }])).toEqual({ kind: 'part', days: 335, covered: 328 })
    // 오늘 진료 끝이면 마지막 끝난 날은 오늘(336일)
    expect(cover(LAST_12M, [{ from: '2026-01-01', to: '2026-12-01' }], true, TODAY)).toEqual({ kind: 'part', days: 336, covered: 335 })
    expect(cover(LAST_12M, [{ from: '2026-01-01', to: '2026-12-02' }], true, TODAY)).toEqual({ kind: 'all' })
  })
})

describe('상태 한 줄 `저장된 숫자` 칸 (AC-9106.2 · AC-9106.3)', () => {
  const AT = '2026-12-01T23:55:00Z' // 한국 12월 2일 08:55
  const ALL: Cover = { kind: 'all' }
  const PART: Cover = { kind: 'part', days: 30, covered: 23 }
  const base = { cover: ALL, latest: { at: AT, source: 'bit' as const }, justSaved: false, unsaved: false, notSaved: false, canLoad: true }

  it('AC-9106.2·AC-9106.3: 모두 → ok `이 기간 모두 있어요` · 마지막 저장 · 출처', () => {
    expect(savedItem(base)).toEqual({ tone: 'ok', name: '저장된 숫자', main: '이 기간 모두 있어요', rest: ' · 마지막 저장 12월 2일 08:55 · 비트 PC' })
  })

  it('AC-9106.2·AC-9106.3: 일부 → part `이 기간 일부만 있어요(30일 가운데 23일)`', () => {
    expect(savedItem({ ...base, cover: PART, latest: { at: '2026-11-25T00:05:00Z', source: 'bit' } })).toEqual({
      tone: 'part',
      name: '저장된 숫자',
      main: '이 기간 일부만 있어요(30일 가운데 23일)',
      rest: ' · 마지막 저장 11월 25일 09:05 · 비트 PC',
    })
  })

  it('AC-9106.3: 출처 셋 — 비트 PC · 파일 · 의사랑 엑셀', () => {
    expect(savedItem({ ...base, latest: { at: AT, source: 'bit' } }).rest).toBe(' · 마지막 저장 12월 2일 08:55 · 비트 PC')
    expect(savedItem({ ...base, latest: { at: AT, source: 'file' } }).rest).toBe(' · 마지막 저장 12월 2일 08:55 · 파일')
    expect(savedItem({ ...base, cover: PART, latest: { at: AT, source: 'uisarang' } }).rest).toBe(' · 마지막 저장 12월 2일 08:55 · 의사랑 엑셀')
  })

  it('AC-9106.3: 마지막 저장 시각을 못 읽으면(latest null) 그 부분이 없다', () => {
    expect(savedItem({ ...base, latest: null })).toEqual({ tone: 'ok', name: '저장된 숫자', main: '이 기간 모두 있어요', rest: '' })
    expect(savedItem({ ...base, cover: PART, latest: null, justSaved: true }).rest).toBe(' · 방금')
  })

  it('AC-9106.2·AC-9106.3: 이 기간 없음 · 아직 없음은 불러올 수 있으면 `[이 기간 불러오기]를 누르면 채워져요`', () => {
    expect(savedItem({ ...base, cover: { kind: 'none' } })).toEqual({ tone: 'none', name: '저장된 숫자', main: '이 기간은 없어요', rest: ' · [이 기간 불러오기]를 누르면 채워져요' })
    expect(savedItem({ ...base, cover: { kind: 'empty' }, latest: null })).toEqual({
      tone: 'none',
      name: '저장된 숫자',
      main: '아직 없어요',
      rest: ' · [이 기간 불러오기]를 누르면 채워져요',
    })
  })

  it('AC-9106.3: 불러올 수 없으면(canLoad 거짓) 이 기간 없음은 마지막 저장 부분, 아직 없음은 뒷글 없음', () => {
    expect(savedItem({ ...base, cover: { kind: 'none' }, canLoad: false })).toEqual({
      tone: 'none',
      name: '저장된 숫자',
      main: '이 기간은 없어요',
      rest: ' · 마지막 저장 12월 2일 08:55 · 비트 PC',
    })
    expect(savedItem({ ...base, cover: { kind: 'empty' }, latest: null, canLoad: false })).toEqual({ tone: 'none', name: '저장된 숫자', main: '아직 없어요', rest: '' })
  })

  it('AC-9106.3: canLoad는 모두 · 일부 글을 바꾸지 않는다', () => {
    expect(savedItem({ ...base, canLoad: false })).toEqual(savedItem(base))
    expect(savedItem({ ...base, cover: PART, canLoad: false })).toEqual(savedItem({ ...base, cover: PART }))
  })

  it('AC-9106.3: 방금 저장했으면 뒤에 ` · 방금`(E2E 저장 확인 글 모양)', () => {
    const { rest } = savedItem({ ...base, justSaved: true })
    expect(rest).toBe(' · 마지막 저장 12월 2일 08:55 · 비트 PC · 방금')
    expect(rest).toMatch(/마지막 저장 .+ · 방금$/)
  })

  it('AC-9106.3: 저장하지 못한 방금 숫자를 얹어 그리면 ` · 방금 불러온 숫자는 아직 저장하지 못했어요`', () => {
    expect(savedItem({ ...base, cover: PART, unsaved: true }).rest).toBe(' · 마지막 저장 12월 2일 08:55 · 비트 PC · 방금 불러온 숫자는 아직 저장하지 못했어요')
    expect(savedItem({ ...base, latest: null, unsaved: true }).rest).toBe(' · 방금 불러온 숫자는 아직 저장하지 못했어요')
  })

  it('AC-9106.3: 확인 필요로 저장하지 않았으면 ` · 방금 불러온 숫자는 저장하지 않았어요`', () => {
    expect(savedItem({ ...base, notSaved: true }).rest).toBe(' · 마지막 저장 12월 2일 08:55 · 비트 PC · 방금 불러온 숫자는 저장하지 않았어요')
  })

  it('AC-9106.3: 뒤에 붙는 글은 하나다(저장 못 함 > 저장하지 않음 > 방금, 지금 출처 줄과 같은 차례)', () => {
    expect(savedItem({ ...base, unsaved: true, justSaved: true, notSaved: true }).rest).toBe(' · 마지막 저장 12월 2일 08:55 · 비트 PC · 방금 불러온 숫자는 아직 저장하지 못했어요')
    expect(savedItem({ ...base, justSaved: true, notSaved: true }).rest).toBe(' · 마지막 저장 12월 2일 08:55 · 비트 PC · 방금 불러온 숫자는 저장하지 않았어요')
  })
})

describe('상태 한 줄 `비트 자료` 칸 (AC-9106.4)', () => {
  const item = (bit: BitSectionsShown, a: { loading?: boolean; bridge?: BridgeState; loadedAt?: string | null } = {}) =>
    bitItem({ bit, loading: a.loading ?? false, bridge: a.bridge ?? 'ready', loadedAt: a.loadedAt ?? null })

  it('AC-9106.4 (가): 이 기간 답 있음 → ok `이 창에 불러왔어요` · 오늘 {HH:MM}', () => {
    expect(item(ready(), { loadedAt: '15:20' })).toEqual({ tone: 'ok', name: '비트 자료', main: '이 창에 불러왔어요', rest: ' · 오늘 15:20' })
    // 접수가 없는 답도 답이다
    expect(item(ready(TWO, NO_MIX), { loadedAt: '09:05' })).toEqual({ tone: 'ok', name: '비트 자료', main: '이 창에 불러왔어요', rest: ' · 오늘 09:05' })
  })

  it('AC-9106.4 (나): 불러오는 중이거나 답을 기다리면 none `불러오는 중`', () => {
    const loading = { tone: 'none', name: '비트 자료', main: '불러오는 중', rest: '' }
    expect(item('waiting')).toEqual(loading)
    expect(item(null, { loading: true })).toEqual(loading)
    expect(item(NONE, { loading: true })).toEqual(loading)
    expect(item(ready(), { loading: true, loadedAt: '15:20' })).toEqual(loading)
  })

  it('AC-9106.4 (다): 불러왔지만 이 기간 없음 → `이 기간은 아직 불러오지 않았어요` · 이 기간을 불러오면 보여요', () => {
    expect(item(NONE)).toEqual({
      tone: 'none',
      name: '비트 자료',
      main: '이 기간은 아직 불러오지 않았어요',
      rest: ' · 원장님별·시간대별 접수·환자 구성·몇 번까지 받나 등은 이 기간을 불러오면 보여요',
    })
  })

  it('AC-9106.4 (라): 옛 도우미 → `도우미를 업데이트하면 보여요`', () => {
    expect(item(OLD)).toEqual({ tone: 'none', name: '비트 자료', main: '도우미를 업데이트하면 보여요', rest: '' })
  })

  it('AC-9106.4 (마): 안 불러옴 + 확장 없음 → `이 기기에서는 불러올 수 없어요` · 비트 PC에서 볼 수 있어요', () => {
    expect(item(null, { bridge: 'no-extension' })).toEqual({
      tone: 'none',
      name: '비트 자료',
      main: '이 기기에서는 불러올 수 없어요',
      rest: ' · 원장님별·시간대별 접수·환자 구성·몇 번까지 받나 등은 비트 PC에서 볼 수 있어요',
    })
  })

  it.each<BridgeState>(['ready', 'connecting', 'no-helper', 'busy', 'update-helper', 'update-extension', 'disconnected'])(
    'AC-9106.4 (바): 그 밖의 안 불러옴(연결 %s) → `이 창에서 아직 불러오지 않았어요` · 불러오면 보여요',
    (bridge) => {
      expect(item(null, { bridge })).toEqual({
        tone: 'none',
        name: '비트 자료',
        main: '이 창에서 아직 불러오지 않았어요',
        rest: ' · 원장님별·시간대별 접수·환자 구성·몇 번까지 받나 등은 불러오면 보여요',
      })
    },
  )
})

describe('stampOf (AC-9106.3)', () => {
  it('AC-9106.3: 저장 시각을 한국 시간 `M월 D일 HH:MM`으로 쓴다', () => {
    expect(stampOf('2026-12-01T23:55:00Z')).toBe('12월 2일 08:55')
    expect(stampOf('2026-11-13T09:42:00.123+00:00')).toBe('11월 13일 18:42')
    expect(stampOf('2026-12-01T15:00:00Z')).toBe('12월 2일 00:00')
    expect(stampOf('2026-11-25T09:05:00+09:00')).toBe('11월 25일 09:05')
  })
})

// 기간 줄 '의사랑 합친 자료' 칸(spec uis-merge REQ-11111, design.md §6-3, 시안 index.html T.sItem). 모자란 종류는 열쇠(uisCapsOf missing)로 받아
// 시안 쉬운 이름으로 바꾼다. 차례는 시안 차례(처방 기록 · 환자별 수납 · 환자 목록 · 처방 목록 · 날 합계 · 처방량), 매출 합계는 넣지 않는다
describe('기간 줄 `의사랑 합친 자료` 칸 (AC-11111)', () => {
  const NAME = '의사랑 합친 자료'

  it('AC-11111.1: 칸 이름은 `의사랑 합친 자료` 하나다', () => {
    for (const state of ['none', 'part', 'ok'] as const) expect(uisMergeItem({ state, missing: ['paid'], mergedAt: '14:20' }).name).toBe(NAME)
  })

  it('AC-11111.2: none → 빈 점 `아직 넣지 않았어요` · 엑셀을 넣으면 원장님별·나이대·재방문 등이 보여요', () => {
    expect(uisMergeItem({ state: 'none', missing: ['rxlog', 'paid', 'dayppl', 'codes', 'daysum', 'rxqty'], mergedAt: null })).toEqual({
      tone: 'none',
      name: NAME,
      main: '아직 넣지 않았어요',
      rest: ' · 엑셀을 넣으면 원장님별·나이대·재방문 등이 보여요',
    })
  })

  it('AC-11111.3: ok → 초록 `이 창에 합쳤어요` · 오늘 {HH:MM}(마지막으로 합친 시각, 없으면 뒷글 없음)', () => {
    expect(uisMergeItem({ state: 'ok', missing: [], mergedAt: '14:20' })).toEqual({ tone: 'ok', name: NAME, main: '이 창에 합쳤어요', rest: ' · 오늘 14:20' })
    expect(uisMergeItem({ state: 'ok', missing: [], mergedAt: '09:05' }).rest).toBe(' · 오늘 09:05')
    expect(uisMergeItem({ state: 'ok', missing: [], mergedAt: null })).toEqual({ tone: 'ok', name: NAME, main: '이 창에 합쳤어요', rest: '' })
  })

  it('AC-11111.4: part → 노란 `일부만 있어요` · {모자란 이름들}(·로 이음) 엑셀이 없어요 — 시안 예', () => {
    expect(uisMergeItem({ state: 'part', missing: ['paid', 'rxqty'], mergedAt: '14:20' })).toEqual({
      tone: 'part',
      name: NAME,
      main: '일부만 있어요',
      rest: ' · 환자별 수납·처방량 엑셀이 없어요',
    })
  })

  it('AC-11111.4: 열쇠를 쉬운 이름으로 바꾸고 시안 차례로 잇는다(받은 차례와 상관없음 · 겹친 열쇠는 한 번 · 매출 합계는 넣지 않음)', () => {
    const all: FileKey[] = ['paysum', 'rxqty', 'daysum', 'codes', 'dayppl', 'paid', 'rxlog', 'paid']
    expect(uisMergeItem({ state: 'part', missing: all, mergedAt: null }).rest).toBe(' · 처방 기록·환자별 수납·환자 목록·처방 목록·날 합계·처방량 엑셀이 없어요')
    expect(uisMergeItem({ state: 'part', missing: ['codes'], mergedAt: null }).rest).toBe(' · 처방 목록 엑셀이 없어요')
    expect(uisMergeItem({ state: 'part', missing: ['daysum', 'rxlog'], mergedAt: null }).rest).toBe(' · 처방 기록·날 합계 엑셀이 없어요')
    // 모자란 이름이 하나도 없으면(매출 합계뿐) 뒷글을 비운다
    expect(uisMergeItem({ state: 'part', missing: ['paysum'], mergedAt: null })).toEqual({ tone: 'part', name: NAME, main: '일부만 있어요', rest: '' })
  })

  describe('uisCapsOf 답을 그대로 넣으면(화면이 쓰는 길)', () => {
    const NOV = { from: '2026-11-01', to: '2026-11-30' }
    const WORKED = eachDay(NOV).filter((day) => weekdayOf(day) !== 7)
    const coverage = (over: Partial<UisCoverage> = {}): UisCoverage => ({
      kinds: { rxlog: [NOV], paid: [NOV], dayppl: [NOV], daysum: [NOV], paysum: [] },
      rxPeriods: [NOV],
      codes: 40,
      worked: WORKED,
      range: NOV,
      ...over,
    })
    const itemOf = (cov: UisCoverage, range: DateRange) => {
      const view = uisCapsOf({ coverage: cov, range, lastDay: '2026-12-10', periodName: '지난달' })
      return uisMergeItem({ state: view.state, missing: view.missing, mergedAt: '14:20' })
    }

    it('AC-11111.3: 지난달(11월)을 11월 합친 자료가 다 덮으면 `이 창에 합쳤어요 · 오늘 14:20`', () => {
      expect(itemOf(coverage(), NOV)).toEqual({ tone: 'ok', name: NAME, main: '이 창에 합쳤어요', rest: ' · 오늘 14:20' })
    })

    it('AC-11111.4: 환자별 수납 · 처방량이 없으면 시안 글 `일부만 있어요 · 환자별 수납·처방량 엑셀이 없어요`', () => {
      const got = itemOf(coverage({ kinds: { rxlog: [NOV], paid: [], dayppl: [NOV], daysum: [NOV], paysum: [] }, rxPeriods: [] }), NOV)
      expect(got).toEqual({ tone: 'part', name: NAME, main: '일부만 있어요', rest: ' · 환자별 수납·처방량 엑셀이 없어요' })
    })

    it('AC-11111.3 · AC-11111.4: 기본 `최근 30일`이 11월 합친 자료와 걸치면 합친 범위 밖 날 때문에 `일부만 있어요`(처방 목록 말고 모두 모자람)', () => {
      const got = itemOf(coverage(), { from: '2026-11-11', to: '2026-12-10' })
      expect(got).toEqual({ tone: 'part', name: NAME, main: '일부만 있어요', rest: ' · 처방 기록·환자별 수납·환자 목록·날 합계·처방량 엑셀이 없어요' })
    })

    it('AC-11111.2: 보는 범위와 겹치는 합친 범위가 없으면 `아직 넣지 않았어요`', () => {
      expect(itemOf(coverage(), { from: '2026-12-01', to: '2026-12-10' }).main).toBe('아직 넣지 않았어요')
      const empty: UisCoverage = { kinds: { rxlog: [], paid: [], dayppl: [], daysum: [], paysum: [] }, rxPeriods: [], codes: 0, worked: [], range: null }
      expect(itemOf(empty, NOV).main).toBe('아직 넣지 않았어요')
    })
  })
})
