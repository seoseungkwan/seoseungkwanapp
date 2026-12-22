import { addDays, monthOf, monthRange } from '@/lib/analytics/dates'
import { ourClinicPhrases } from '@/lib/precheck/memo'
import { setAt, valueHash } from '@/lib/precheck/memo/autoFields'
import { applyPending, emptyState } from '@/lib/precheck/memo/autoState'
import type { Phrases } from '@/lib/precheck/memo/types'
import { buildMemoBook } from '@/lib/precheck/memoBook'
import type { Change } from '@/types/memoAuto'
import type { CatalogKind, DxLink, History } from '@/types/precheck'
import type { DemoWorld, Row } from '../../types'
import { DEMO_CODES, visitsIn, worldMonths } from '../../world'
import { CATALOG, needsMemo } from './month'

// 청구 설정 표의 처음 줄(specs/demo AC-14005.1): 병원 문구 · 상병 연결표 · 점검 규칙 · 저절로 맞춘 기록 · 지난 메모 · SAM점검 짝.
// 몇 달 쓴 의원처럼 손본 곳이 조금 있다

/** 글자 시각: 그날 한국 시각 hour시 */
export const at = (date: string, hour: number, minute = 0) => `${date}T${String(hour - 9).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00.000000+00:00`

/** 병원 문구. 메모와 상관없는 처방(물리치료 · 먹는 약 · 사진)은 '안 씀'으로 둔다 */
export function demoPhrases(): Phrases {
  const phrases = ourClinicPhrases()
  for (const { code, name } of DEMO_CODES) phrases.CODEMAP[code] ??= { n: name, k: 'skip', rg: null }
  // 연골주사는 한 주에 한 번이 보통이라, 이레 간격에는 사유 문장을 붙이지 않는다
  phrases.TPL.intervalDays = 6
  return phrases
}

/** 청구 탭을 쓰기 시작해 '처음 만들기'를 한 날: 두 달 전 */
const startedOn = (w: DemoWorld) => addDays(w.today, -61)

type AutoLine = { at: string; path: string; what: string; label: string; kind: Change['kind']; before: string; after: string; ex: string; n: number; of: number; p: number; seen?: true; group?: 'first' }

/** 저절로 바뀐 두 곳. 되돌리기를 누르면 앞 글로 돌아간다 */
const autoLines = (w: DemoWorld): AutoLine[] => [
  {
    at: startedOn(w),
    path: '/TPL/ts',
    kind: 'shape',
    label: '글 모양',
    what: '건초내주사',
    before: '{부위} 건초내주사{약제}',
    after: '{부위} 건초내주사 시행{약제}',
    ex: '예: wrist 건초내주사 시행(triam)',
    n: 34,
    of: 36,
    p: 27,
    seen: true,
    group: 'first',
  },
  {
    at: addDays(w.today, -11),
    path: '/CODEMAP/MM410/memo',
    kind: 'line',
    label: '처방 문구',
    what: 'MM410 수압팽창술',
    before: '수압팽창술 시행.',
    after: '어깨 통증 및 관절운동 제한 지속되어 수압팽창술 시행.',
    ex: '예: 어깨 통증 및 관절운동 제한 지속되어 수압팽창술 시행.',
    n: 12,
    of: 12,
    p: 11,
    seen: true,
  },
]

/** 병원 문구와 '저절로 바뀐 것' 기록. 앱이 쓰는 길(applyPending)로 만들어 되돌리기가 그대로 된다 */
function autoTuned(w: DemoWorld) {
  const lines = autoLines(w)
  let phrases = lines.reduce((now, line) => setAt(now, line.path, line.before), demoPhrases())
  let state = emptyState()
  for (const { at: day, path, seen, group, ...shown } of lines) {
    const change = { ...shown, id: `c${valueHash(path + day)}`, at: day, who: 'auto' as const, edits: [{ path, before: shown.before, after: shown.after }], ...(group ? { group } : {}), ...(seen ? { seen } : {}) }
    // 앞 글도 프로그램이 정한 칸이어야 넣는다(사람이 정한 칸은 건드리지 않는 규칙)
    const origin = { ...state.origin, [path]: { who: 'auto' as const, v: valueHash(shown.before, path) } }
    const next = applyPending(phrases, { ...state, origin, pending: [change] }, day)
    phrases = next.phrases
    state = next.state
  }
  return { phrases, state }
}

const DX_LINKS: readonly DxLink[] = [
  ['LA358', 'M4806', '척추협착, 요추부', 0, 's'],
  ['LA358', 'M5116', '신경뿌리병증을 동반한 요추 및 기타 추간판장애, 요추부', 0, 's'],
  ['LA247', 'M750', '어깨의 유착성 관절낭염', 0, 's'],
  ['KK061', 'M7712', '외측상과염, 위팔', 0, 's'],
  ['KK061', 'M7227', '발바닥근막염, 발목 및 발', 0, 's'],
]

/** 지난 1년 비트 메모를 같은 글끼리 묶은 한 장(Worker가 [자료 불러오기] 뒤에 올리는 것과 같은 셈) */
function memoBookRows(w: DemoWorld): Row[] {
  const focus = { from: addDays(w.today, -31), to: w.today }
  const range = { from: addDays(focus.from, -365), to: w.today }
  const here = new Set(visitsIn(w, focus.from, focus.to).map((visit) => visit.chart))
  const history: History = new Map()
  for (const visit of visitsIn(w, range.from, range.to)) {
    if (!here.has(visit.chart)) continue
    const days = history.get(visit.chart) ?? new Map<string, { codes: string[]; memo: string }>()
    history.set(visit.chart, days)
    days.set(visit.date, { codes: [...new Set(visit.orders.map((order) => order.code.toUpperCase()))], memo: visit.memo ?? '' })
  }
  const catalog = { codes: CATALOG.codes.map((code) => ({ ...code, kind: code.kind as CatalogKind })), la: CATALOG.la }
  const book = buildMemoBook({ history, catalog, range, focus, forbidden: [] })
  return book ? [{ book, memo_visits: book.memoVisits, period_from: book.from, period_to: book.to, updated_at: at(addDays(w.today, -1), 19) }] : []
}

export function clinicTables(w: DemoWorld): Record<string, Row[]> {
  let tuned: ReturnType<typeof autoTuned> | null = null
  const auto = () => (tuned ??= autoTuned(w))
  const month = monthOf(w.today)
  return {
    claim_rule_settings: [
      { rule_id: 'LA-35', enabled: false, grade: null, updated_at: at(addDays(w.today, -40), 13, 5) },
      { rule_id: 'VF-04', enabled: true, grade: '알림', updated_at: at(addDays(w.today, -40), 13, 6) },
    ],
    get claim_hospital_settings() {
      return [{ phrases: auto().phrases, dx_links: DX_LINKS, input_mode: 'date', updated_at: at(addDays(w.today, -11), 9, 30) }]
    },
    get claim_memo_auto() {
      const { state } = auto()
      const months = worldMonths(w).filter((name) => name >= monthOf(startedOn(w)) && name < month)
      const stats = months.map((name) => {
        const { from, to } = monthRange(name)
        const memos = visitsIn(w, from, to).filter((visit) => needsMemo(visit) && visit.memo !== null).length
        return [name, { v: memos, e: Math.round(memos * 0.045) }] as const
      })
      const last = stats.at(-1)?.[1] ?? { v: 1, e: 0 }
      const first = stats[0]?.[1] ?? last
      const day = addDays(w.today, -11)
      return [
        {
          auto_on: true,
          origin: state.origin,
          changes: state.changes,
          blocked: [],
          pending: [],
          asks: [],
          last_eval: {
            at: day,
            from: addDays(day, -31),
            to: day,
            visits: last.v,
            same: last.v - last.e,
            first: { at: startedOn(w), memos: first.v, made: 1, visits: first.v, before: Math.round(first.v * 0.86), after: first.v - first.e },
            warns: [],
          },
          months: Object.fromEntries(stats),
          updated_at: at(day, 9, 31),
        },
      ]
    },
    get claim_memo_books() {
      return memoBookRows(w)
    },
    // 우리 의원이 더한 처방-상병 짝과 지난 통보서에서 깎인 처방, 특정내역을 넣을 처방코드(specs/dx-input)
    sam_check_settings: [
      {
        pairs: [
          { code: 'KK061', dx: ['M771', 'M722'], mode: 'need' },
          { code: '625200100', dx: ['M17', 'M65', 'M70', 'M72', 'M75', 'M77'], mode: 'ok' },
          { code: '621802610', dx: ['M50', 'M51', 'M48', 'M75', 'M77'], mode: 'ok' },
          { code: '621802550', dx: ['M50', 'M51'], mode: 'ok' },
        ],
        cuts: [
          { code: 'MM052', reason: '인정 횟수 초과', dx3: 'M54', n: 3, amt: 28_380, day: addDays(w.today, -24) },
          { code: 'LA247', reason: '인정 기준 초과', dx3: 'M75', n: 1, amt: 35_650, day: addDays(w.today, -24) },
        ],
        note_codes: [{ code: '도수', name: '도수치료', tpl: '{한글방향} {한글부위} 통증과 관절 운동 범위 제한으로 {처방명} {회차} 시행함.' }],
        updated_at: at(addDays(w.today, -24), 14, 20),
      },
    ],
    // 실사 대비: 챙겨 둔 서류 셋. 통보는 받은 적이 없다
    audit_prep: [
      {
        docs: {
          chart: { ok: true, place: '비트 · 엑스레이 프로그램', day: addDays(w.today, -9) },
          receipt: { ok: true, place: '원무과 캐비닛 2번', day: addDays(w.today, -9) },
          purchase: { ok: false, place: '거래명세서 파일철', day: addDays(w.today, -9) },
          device: { ok: true, place: '원무과 컴퓨터 장비 폴더', day: addDays(w.today, -8) },
        },
        notice: {},
        updated_at: at(addDays(w.today, -8), 11, 5),
      },
    ],
    // 실사 대비에 원장이 더한 볼 것 둘과 들은 사례 하나
    audit_own: [
      {
        items: [
          { id: 'own-demo1', kind: 'word', codes: [{ code: 'KK061', name: '신경간내주사' }], more: [], dx: [], words: ['초음파', 'sono'], max: 0, name: '신경간내주사 날 초음파 글 없음', memo: '초음파를 보고 놓았으면 차트에 한 줄 적기.' },
          { id: 'own-demo2', kind: 'many', codes: [{ code: 'MM101', name: '단순운동치료' }], more: [], dx: [], words: [], max: 3, name: '단순운동치료 한 달 3번 넘음', memo: '' },
        ],
        cases: [
          { id: 'case-demo1', group: 'pt', title: '치료사가 쉬는 날에도 물리치료를 청구', text: '휴가 날에 다른 직원이 치료하고 청구했다가 걸렸어요.', check: '휴가 날 청구된 물리치료가 있는지 근무표와 맞춰 보세요.', where: '원장 모임에서 들음' },
        ],
        updated_at: at(addDays(w.today, -7), 18, 20),
      },
    ],
  }
}
