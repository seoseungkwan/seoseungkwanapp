// ERP 채우기 흐름(spec erp-tab REQ-11417, design.md 6-3). DOM을 모른다: 부품(deps)을 받아 차례만 정한다
// - splitDays: 쪽지의 날을 열 날 · 진료 0건 · 넣을 숫자가 하나도 없는 날로 나눈다(뒤 둘은 ERP에서 열지 않는다)
// - scanRange(살펴보기): 날마다 날짜 바꾸기 → 다 불러옴 → 멈출 일 → 마감일지 있음·상태. 칸을 바꾸지 않고 저장도 누르지 않는다
// - runRange(채우기): 날마다 날짜 바꾸기 → 다 불러옴 → 멈출 일 → 되살린 입력 띠 → 마감 일자 → 못 찾은 칸 → 채움 →
//   업무일지 1 '전체 저장' → 업무일지 2 '일일 상세 저장' → 다시 불러오기 기다림. 한 번에 하나씩
// - [멈추기]·화면 떠남(gone)은 날짜를 바꾸기 전에 본다. 화면을 떠났으면 아무 안내 없이 곧바로 끝낸다
// - 두 저장 앞에서 마감 일자를 다시 본다. 부품이 던지면(뜻밖의 오류) 그때까지의 결과로 멈춘다. 멈춤은 모두 그날을 남은 날 맨 앞에 둔다
// - 결과는 돌려주기만 하고 어디에도 저장하지 않는다
import type { FillDay } from '../../src/lib/erp/fillJob'
import type { Block, FailWhy, JournalGuard, JournalState, KeptCell, LoadResult, RunSummary, SaveResult, ScanSummary } from './rangeTypes'

/** 쪽지의 날을 나눈 것: from·to = 쪽지 첫 날·끝 날 · open = ERP에서 열 날 */
export type JobDays = { from: string; to: string; open: string[]; zero: string[]; empty: string[] }

export function splitDays(days: readonly FillDay[]): JobDays {
  const out: JobDays = { from: days[0]?.date ?? '', to: days[days.length - 1]?.date ?? '', open: [], zero: [], empty: [] }
  for (const day of days) {
    if (day.zero) out.zero.push(day.date)
    else if (day.values.every((value) => value === null)) out.empty.push(day.date)
    else out.open.push(day.date)
  }
  return out
}

export type RangeDeps = {
  setDate(date: string): Promise<void>
  waitLoaded(date: string): Promise<LoadResult>
  blocker(): Block | null
  draftNotice(): boolean
  readJournal(): JournalState
  /** 마감 일자 칸이 그날인가(readDate === date) */
  dateIs(date: string): boolean
  /** 그날 넣을 칸 중 화면에서 찾지 못한 칸마다 짧은 이름. 칸은 바꾸지 않는다 */
  missingCells(date: string): string[]
  /** 그날 값이 있는 칸만 넣는다. 돌려주는 것은 ERP가 넣을 수 없게 둔 칸(나머지는 넣었다) */
  fill(date: string): Promise<KeptCell[]>
  save(which: 'w1' | 'w2'): Promise<SaveResult>
  /** 화면을 떠났으면 true: 곧바로 조용히 끝낸다(아무 안내 없음) */
  gone(): boolean
}

/**
 * 살펴보기(AC-11417.1): 열 날마다 불러온 뒤 그날 마감일지·상태를 읽어 나눈다. 다 불러오지 못한 날은 unloaded에 넣는다(채울 때 다시 불러옴).
 * 멈출 일이면 { block }, 부품이 던지면 { block: unexpected }(화면을 떠났으면 { gone })
 */
export async function scanRange(
  days: JobDays,
  deps: Pick<RangeDeps, 'setDate' | 'waitLoaded' | 'blocker' | 'readJournal' | 'gone'>,
  onProgress: (done: number) => void,
): Promise<{ scan: ScanSummary } | { block: Block } | { gone: true }> {
  const scan: ScanSummary = {
    from: days.from,
    to: days.to,
    fill: [],
    fresh: [],
    written: [],
    zero: [...days.zero],
    empty: [...days.empty],
    unloaded: [],
  }
  try {
    for (const [i, date] of days.open.entries()) {
      if (deps.gone()) return { gone: true }
      await deps.setDate(date)
      if (deps.gone()) return { gone: true }
      const loaded = await deps.waitLoaded(date)
      if (deps.gone()) return { gone: true }
      if (loaded !== 'ok') scan.unloaded.push(date)
      else {
        const block = deps.blocker()
        if (block) return { block }
        const journal = deps.readJournal()
        if (journal.exists) scan.written.push({ date, status: journal.status })
        else scan.fresh.push(date)
      }
      scan.fill.push(date)
      onProgress(i + 1)
    }
  } catch {
    // 뜻밖의 오류: 살펴보기는 아무 칸도 바꾸지 않았다
    return deps.gone() ? { gone: true } : { block: { kind: 'unexpected' } }
  }
  return deps.gone() ? { gone: true } : { scan }
}

const FAIL_WHY = {
  w1: { error: 'w1Error', timeout: 'w1Timeout', missing: 'w1Missing' },
  w2: { error: 'w2Error', timeout: 'w2Timeout', missing: 'w2Missing' },
} satisfies Record<'w1' | 'w2', Record<Exclude<SaveResult, 'ok'>, FailWhy>>

/**
 * 채우기(AC-11417.3): 날마다 채우고 두 저장을 확인한다. 불러오지 못함·저장 실패는 그날만 failed에 넣고 다음 날로,
 * 되살린 입력 띠는 skipped, 저장한 날에 넣지 못한 칸은 kept. 멈출 일·마감 일자 바뀜(채우기 전·두 저장 전)·못 찾은 칸·뜻밖의 오류면 그날을 남은 날 맨 앞에 두고 'blocked'.
 * stop()은 날짜를 바꾸기 전에 본다(지금 날은 저장 확인까지 끝냄). prior(이어서 하기)가 있으면 그 결과에 더하고 total·기간은 그대로.
 * onProgress(저장한 날 수, 지금 날)는 날마다 시작할 때 부른다
 */
export async function runRange(
  days: string[],
  deps: RangeDeps,
  onProgress: (saved: number, current: string) => void,
  stop: () => boolean,
  prior?: RunSummary,
  /** skipConfirmed = 채우기 바로 전에 다시 읽어 ERP에서 확정된 날이면 건너뜀(ERP 자동 마감, spec erp-auto AC-17013.4) · guard = 폰으로 채우기는 이것으로 본다(모르면 멈춤) */
  options: { skipConfirmed?: boolean; guard?: () => JournalGuard } = {},
): Promise<{ run: RunSummary; outcome: 'end' | 'stopped' | 'blocked'; block?: Block } | { gone: true }> {
  const run: RunSummary = {
    from: prior?.from ?? days[0] ?? '',
    to: prior?.to ?? days[days.length - 1] ?? '',
    total: prior?.total ?? days.length,
    saved: [...(prior?.saved ?? [])],
    skipped: [...(prior?.skipped ?? [])],
    failed: [...(prior?.failed ?? [])],
    kept: [...(prior?.kept ?? [])],
    remaining: [...days],
  }
  /** 그날 차례가 끝났다(남은 날에서 뺀다) */
  const done = () => {
    run.remaining.shift()
  }
  /** 그날에서 멈춘다(그날은 남은 날 맨 앞에 그대로) */
  const halt = (block: Block) => ({ run, outcome: 'blocked' as const, block })
  try {
    for (const date of days) {
      if (deps.gone()) return { gone: true }
      if (stop()) return { run, outcome: 'stopped' }
      onProgress(run.saved.length, date)
      await deps.setDate(date)
      if (deps.gone()) return { gone: true }
      const loaded = await deps.waitLoaded(date)
      if (deps.gone()) return { gone: true }
      if (loaded !== 'ok') {
        run.failed.push({ date, why: 'load' })
        done()
        continue
      }
      const block = deps.blocker()
      if (block) return halt(block)
      const guard = options.guard?.() ?? (options.skipConfirmed && deps.readJournal().status === 'confirmed' ? 'confirmed' : 'ok')
      if (guard === 'unsure') return halt({ kind: 'cellsMissing', places: ['상태'] })
      if (guard === 'confirmed') {
        run.skipped.push({ date, why: 'confirmed' })
        done()
        continue
      }
      if (deps.draftNotice()) {
        run.skipped.push({ date, why: 'draft' })
        done()
        continue
      }
      // 채우기 전에 볼 것(이 둘은 칸을 바꾸지 않고 멈춤): 마감 일자 · 화면에서 못 찾은 칸
      if (!deps.dateIs(date)) return halt({ kind: 'dateChanged' })
      const places = deps.missingCells(date)
      if (places.length > 0) return halt({ kind: 'cellsMissing', places })
      const kept = await deps.fill(date)
      if (deps.gone()) return { gone: true }
      // 저장 단추는 그날 화면일 때만 누른다(다른 날에 저장하지 않게)
      if (!deps.dateIs(date)) return halt({ kind: 'dateChanged' })
      const w1 = await deps.save('w1')
      if (deps.gone()) return { gone: true }
      if (w1 !== 'ok') {
        run.failed.push({ date, why: FAIL_WHY.w1[w1] })
        done()
        continue
      }
      if (!deps.dateIs(date)) return halt({ kind: 'dateChanged', w1Saved: true })
      const w2 = await deps.save('w2')
      if (deps.gone()) return { gone: true }
      if (w2 !== 'ok') {
        run.failed.push({ date, why: FAIL_WHY.w2[w2] })
        done()
        continue
      }
      run.saved.push(date)
      run.kept.push(...kept.map((cell) => ({ date, ...cell })))
      done()
      // 2 저장 뒤 ERP가 그날을 다시 불러온다: 다음 날 날짜를 바꾸기 전에 끝나게 기다린다(결과는 보지 않음)
      await deps.waitLoaded(date)
    }
  } catch {
    // 뜻밖의 오류: 그때까지의 결과로 멈춘다(지금 날은 남은 날 맨 앞)
    return deps.gone() ? { gone: true } : halt({ kind: 'unexpected' })
  }
  if (deps.gone()) return { gone: true }
  return { run, outcome: 'end' }
}
