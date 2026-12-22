import { isYmd } from '@/lib/analytics/dates'
import { rsvViewOf, type UisRsv, type UisRsvView } from '@/lib/analytics/uisRsv'
import { isHapbon, readHapbon } from '@/lib/parsers/uisarang/hapbon/read'
import { writeHapbon, type HapbonBytes } from '@/lib/parsers/uisarang/hapbon/write'
import { settleMergeBatch, type UisMergeFileIn } from '@/lib/parsers/uisarang/merge/batch'
import type { UisStore } from '@/lib/parsers/uisarang/merge/store'
import { toStatsRows } from '@/lib/parsers/uisarang/merge/toStatsRows'
import { readUisFile } from '@/lib/parsers/uisarang/readFile'
import { planMergeSave } from '@/lib/payload/uisMerge'
import type { RxPeriod, StatsUisHapbonRequest, StatsUisMergeRequest, UisCoverage, UisFileFailure, UisMergedSnapshot, UisMergeReply } from '@/types/uisMerge'
import type { loadJob, BitMemory, StatsMemory } from './jobs'

// 통계 Worker의 의사랑 합치기 일(specs/uis-merge design.md §1 · §9) [환자 자료 구역]. 시험은 이 함수들을 바로 부르고, 입구(createStatsHost)는 jobs.ts에 있다.
// 차례: 파일마다 합본? → readHapbon / 아니면 readUisFile(merge) → settleMergeBatch → store.add → toStatsRows → 지금 loadJob → planMergeSave → 답.
// 창 메모리(store)는 고치지 않고 새 store를 돌려준다 — 70만 줄 넘음 · 실패면 입구가 앞 store · 메모리를 그대로 둔다(AC-11108.10 · AC-11109.5).
// 답에는 숫자 · 날짜 · 종류 · 처방 코드만 있고, 환자 줄(차트번호 · 이름 · 생년월일 · 동네)은 store · 통계 메모리로 Worker 안에만 남는다(AC-11109.2).
// 합본 바이트는 환자 줄이 든 파일이라 화면이 받자마자 saveFile에만 넘긴다(AC-11113.2)

/** 지금 비트 불러오기와 같은 loadJob(jobs.ts가 넘긴다 — 이 파일이 jobs.ts를 불러오지 않게) */
export type UisLoad = typeof loadJob

export type UisMergeAsk = Omit<StatsUisMergeRequest, 'type' | 'streamId'>

type UisDrop = Parameters<UisStore['add']>[0]

/** 합친 결과. drop = 이번에 넣은 것(입구가 손으로 넣은 것만 따로 모은다). loaded = 합친 자료로 만든 통계 메모리(덮은 날이 하나도 없으면 null — 앞 메모리를 그대로 둔다) */
export type UisMerged = { ok: true; store: UisStore; drop: UisDrop; reply: UisMergeReply; loaded: { memory: StatsMemory; bit: BitMemory } | null }
/** 실패는 번호뿐(예외 글에는 파일 내용이 섞일 수 있다) */
export type UisMergeOutcome = UisMerged | { ok: false; code: 'E-UIS-MERGE-BIG' | 'E-ANALYZE-FAILED' }

const HM = /^([01]\d|2[0-3]):[0-5]\d$/

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const refused = (code: UisFileFailure): UisMergeFileIn => ({ status: 'refused', code, kind: null, span: null })

/** 파일 하나: 꺼내지 못한 자리의 번호는 그대로, 합본이면 합본 읽기, 아니면 합치기 모드 읽기. 예외는 그 파일만 E-UIS-UNREADABLE */
function readOne(slot: ArrayBuffer | UisFileFailure, today: string): UisMergeFileIn {
  if (typeof slot === 'string') return refused(slot === 'E-UIS-TOO-BIG' ? slot : 'E-UIS-UNREADABLE')
  try {
    const bytes = new Uint8Array(slot)
    return isHapbon(bytes) ? readHapbon(bytes, today) : readUisFile(bytes, today, 'merge')
  } catch {
    return refused('E-UIS-UNREADABLE')
  }
}

/** 처방 목록 사용자코드(넣은 차례, 겹친 코드는 한 번) */
const codesOf = (snapshot: UisMergedSnapshot): string[] => [...new Set(snapshot.codes.map((row) => row.code))]

/** 처방량 기간마다 코드별 합(주인 칸은 뺀다) */
const rxPeriodsOf = (snapshot: UisMergedSnapshot): RxPeriod[] => snapshot.rxqty.map(({ from, to, payload }) => ({ from, to, payload }))

/** [날, 코드, 처방 기록 (차트, 날, 코드) 줄 수] — 날 · 코드 차례 */
function codeDaysOf(snapshot: UisMergedSnapshot): UisMergeReply['codeDays'] {
  const counts = new Map<string, number>()
  for (const rows of Object.values(snapshot.days.rxlog)) {
    for (const { day, code } of rows) counts.set(`${day}|${code}`, (counts.get(`${day}|${code}`) ?? 0) + 1)
  }
  return [...counts]
    .map(([key, count]): [string, string, number] => [key.slice(0, 10), key.slice(11), count])
    .sort((a, b) => byText(a[0], b[0]) || byText(a[1], b[1]))
}

/** 덮은 날에 의사랑 예약을 아는 날을 더한다(예약이 없으면 그대로 — specs/uis-helper REQ-18119) */
function withRsv(coverage: UisCoverage, view: UisRsvView | null): UisCoverage {
  if (view === null) return coverage
  return { ...coverage, rsv: view.known, ...(view.next === null ? {} : { next: view.next.from }) }
}

/** 한 번에 넣은 파일들을 앞 창 메모리에 더해 다시 만든다. 넘긴 store는 고치지 않는다. rsv = 이 PC에 둔 의사랑 예약(없으면 null) */
export const uisMergeJob = (store: UisStore, ask: UisMergeAsk, load: UisLoad, rsv: UisRsv | null = null): UisMergeOutcome =>
  uisReadsJob(store, () => ask.files.map((slot) => readOne(slot, ask.today)), ask, load, rsv)

/** 읽은 파일들(손으로 넣은 엑셀 · 이 PC에 둔 달 자료)을 앞 창 메모리에 더한다. 저장 계획은 이번에 바뀐 것만이다 */
export function uisReadsJob(store: UisStore, reads: () => UisMergeFileIn[], ask: Omit<UisMergeAsk, 'files'>, load: UisLoad, rsv: UisRsv | null = null): UisMergeOutcome {
  try {
    const { today, closeToday, groups = [], sunap, monthOnce } = ask
    if (!isYmd(today)) return { ok: false, code: 'E-ANALYZE-FAILED' }
    const settled = settleMergeBatch(reads())
    const next = store.add(settled.drop)
    const snapshot = next.snapshot()
    const held = next.coverage()
    const rows = toStatsRows(snapshot, held.came)
    if (rows !== null && !rows.ok) return { ok: false, code: rows.code }
    const loaded =
      rows === null
        ? null
        : load(JSON.stringify(rows.data), {
            from: rows.data.from,
            to: rows.data.to,
            today,
            closeToday,
            groups,
            ...(sunap ? { sunap } : {}),
            ...(monthOnce ? { monthOnce } : {}),
          })
    const booked = rsvViewOf(rsv, held)
    const coverage = withRsv(held, booked)
    const reply: UisMergeReply = {
      files: settled.results,
      notices: next.notices,
      coverage,
      codes: codesOf(snapshot),
      range: coverage.range,
      save: planMergeSave({ snapshot, changed: next.changed }),
      rxPeriods: rxPeriodsOf(snapshot),
      codeDays: codeDaysOf(snapshot),
      view: loaded?.view ?? null,
    }
    // 자료 불러오기로 받은 것이 있으면 받은 날만 답하게 아는 날을 함께 둔다(held.ts)
    const days = held.known === undefined ? {} : { held: held.known }
    return { ok: true, store: next, drop: settled.drop, reply, loaded: loaded === null ? null : { memory: { ...loaded.memory, ...days }, bit: { ...loaded.bit, ...days, rsv: booked } } }
  } catch {
    return { ok: false, code: 'E-ANALYZE-FAILED' }
  }
}

/** 창 메모리 전체(모든 종류 · 모든 날) → 합본 바이트와 이름. 오늘 · 시각이 모양에 맞지 않으면 던진다(입구가 번호로 바꾼다) */
export function uisHapbonJob(store: UisStore, { today, nowHm }: Pick<StatsUisHapbonRequest, 'today' | 'nowHm'>): HapbonBytes {
  if (!isYmd(today) || !HM.test(nowHm)) throw new RangeError('오늘 날짜 · 시각 모양이 아니다')
  return writeHapbon(store.snapshot(), { made: `${today} ${nowHm}`, today })
}
