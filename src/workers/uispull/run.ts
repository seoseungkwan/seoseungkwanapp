import { addDays, compareYmd, monthOf } from '@/lib/analytics/dates'
import {
  doneOf,
  draftOf,
  emptyDraft,
  isPeopleBlob,
  putRsv,
  savedOf,
  workedOf,
  type MonthDraft,
  type MonthRsv,
} from '@/lib/uispull/blob'
import { boundsOf, planPull, pullEstimate, rsvPieces, wantDays, type PullChunk } from '@/lib/uispull/plan'
import type { UisStoreName } from '@/types/uisDoor'
import type { Ymd } from '@/types/uisMerge'
import type { UisIndexBlob, UisPullAsk, UisPullEnd, UisPullMessage, UisRsvBlob } from '@/types/uisPull'
import { DoorError, type Door } from './door'
import { createMeter } from './meter'
import { gotKey, isReady, pullMonth, type MonthWork } from './month'
import { createPeople } from './people'
import { pullRsv } from './rsv'
import { CANCELLED, createSession, Halt, type PullControl } from './session'
import { dayOf, earlier, loadAhead, loadBlob, loadIndex, loadMonth, saveBlob } from './store'

// 불러오기 한 번(specs/uis-helper REQ-18108 · 18109) [환자 자료 구역]: 이 PC에 있는 것 보기 → 달마다 받아 저장하고 놓기 → 예약 → 끝 말.
// 달 자료는 한 번에 하나만 들고 있다. 멈춤 · 실패면 받던 달을 그대로 저장하고(다 받은 날은 자료에서 세므로 덜 받은 날이 끼지 않는다) 남은 날을 알린다

const STORE = 'E-UIS-STORE'
/** 통로가 스스로 다시 붙는 동안(2 · 5 · 15 · 30초) 마지막 저장을 기다려 본다 */
const AWAY: ReadonlySet<string> = new Set(['E-BRIDGE-DISCONNECTED', 'E-BRIDGE-REJECTED', 'E-BRIDGE-BUSY'])
const RETRY_MS = 3_000
const MAX_RETRY = 20

export type PullDeps = { door: Door; post: (message: UisPullMessage) => void; wait: (ms: number) => Promise<void>; control: PullControl }

const codeOf = (error: unknown): string => (error instanceof Halt || error instanceof DoorError ? error.code : 'E-UIS-PULL')
const indexEntry = (draft: MonthDraft) => ({ done: doneOf(draft), worked: workedOf(draft) })

/**
 * 이 PC의 덩이. 덩이 하나가 깨진 것은 '없음'이고(다시 받으면 된다), 통로 · 도우미가 안 되는 것은 던진다.
 * 잠깐 못 읽은 것을 '없음'으로 보면 받아 둔 것을 덮어쓰게 되므로 한 번 더 읽어 본다
 */
export async function orNull<T>(load: () => Promise<T | null>): Promise<T | null> {
  try {
    return await load().catch(load)
  } catch (error) {
    if (error instanceof DoorError && error.code !== STORE) throw error
    return null
  }
}
const loadDraft = (door: Door, month: string): Promise<MonthDraft | null> =>
  orNull(() => loadMonth(door, month).then((saved) => (saved === null ? null : draftOf(saved))))

/**
 * 가진 날 목록. 깨졌거나 없으면 저장된 달 파일들에서 다시 센다(다 받은 자료를 다시 받지 않게).
 * 처음 불러온 날(since)이 안 적힌 옛 목록이면 덮어쓰기 앞에 가진 덩이를 만든 날 가운데 가장 이른 날로 적는다(AC-18119.3)
 */
async function ownIndex(door: Door, today: Ymd): Promise<UisIndexBlob> {
  const index = await orNull(() => loadIndex(door))
  if (index?.since !== undefined) return index
  const reply = (await door.ask('uis.store.list', {})) as { items?: Array<{ name: string }> } | null
  const months: UisIndexBlob['months'] = {}
  let since = today
  for (const { name } of reply?.items ?? []) {
    if (!name.startsWith('m-')) continue
    const saved = await orNull(() => loadMonth(door, name.slice(2)))
    if (saved === null) continue
    months[saved.month] = indexEntry(draftOf(saved))
    since = earlier(since, dayOf(saved.made))
  }
  const ahead = await loadAhead(door)
  if (ahead !== null) since = earlier(since, dayOf(ahead.at))
  return index === null ? { v: 1, at: '', since, months } : { ...index, since }
}

export async function runPull(ask: UisPullAsk, { door, post, wait, control }: PullDeps): Promise<void> {
  const { today, span, again, quiet, codes } = ask
  const at = `${today} ${ask.nowHm}`
  const meter = createMeter(post)
  const session = createSession({ door, control, onFile: meter.file })
  const missed: MonthWork['missed'] = { rx: new Map(), sheets: [] }
  const days: Ymd[] = []
  let left: Ymd[] = wantDays(planPull({ span, index: null, again: true, today }))
  let index: UisIndexBlob = { v: 1, at: '', months: {} }
  let people = createPeople(null)
  let rsv = false
  /** 받는 중인 달(저장하고 나면 null) */
  let open: { work: MonthWork; chunk: PullChunk } | null = null

  const save = (name: UisStoreName, value: unknown) => saveBlob(door, name, value)
  /** 달 → 이름 · 전화 → 목록 차례. 목록이 자료보다 앞서지 않게 한다 */
  async function saveMonth(draft: MonthDraft) {
    await save(`m-${draft.month}`, savedOf(draft, at))
    if (people.dirty()) {
      await save('people', people.blob())
      people.saved()
    }
    index = { ...index, at, months: { ...index.months, [draft.month]: indexEntry(draft) } }
    await save('index', index)
    post({ type: 'index', index })
  }
  /** 고칠 달. 앞에서 읽혔던 달이 지금 안 읽히면 멈춘다 — 빈 달로 덮어쓰면 받아 둔 날이 사라진다 */
  async function openMonth(month: string): Promise<MonthDraft> {
    const draft = await loadDraft(door, month)
    if (draft === null && index.months[month] !== undefined) throw new DoorError(STORE)
    return draft ?? emptyDraft(month)
  }
  /** 저장까지 끝난 달에서 새로 다 받은 날을 세고 남은 날에서 뺀다. finished = 이 달을 끝까지 돌았다(못 받은 표는 gaps로 알리고, 인원도 모르는 날만 남은 날이다) */
  function settle({ work, chunk }: NonNullable<typeof open>, finished: boolean) {
    const ready = new Set(chunk.want.filter((day) => isReady(work, day)))
    const worked = new Set(workedOf(work.draft))
    days.push(...chunk.want.filter((day) => ready.has(day) && worked.has(day)))
    const own = new Set(chunk.want)
    left = left.filter((day) => !own.has(day) || (finished ? !work.got.has(gotKey(day, 'daysum')) : !ready.has(day)))
  }

  /** 고른 기간의 달을 하나씩 읽어 진짜로 가진 날을 센다(목록과 파일이 다르면 파일이 맞다). 예약까지 받아 둔 날도 */
  async function look(): Promise<Set<Ymd>> {
    index = await ownIndex(door, today)
    const booked = new Set<Ymd>()
    for (const { month } of planPull({ span, index: null, again: true, today })) {
      const draft = await loadDraft(door, month)
      const months = { ...index.months }
      if (draft === null) delete months[month]
      else months[month] = indexEntry(draft)
      index = { ...index, months }
      for (const day of draft?.fresh.rsv ?? []) booked.add(day)
    }
    const blob = await orNull(() => loadBlob(door, 'people'))
    people = createPeople(isPeopleBlob(blob) ? blob : null)
    return booked
  }

  async function months(chunks: readonly PullChunk[], pieces: number) {
    const estimate = (list: readonly PullChunk[]) => pullEstimate({ chunks: list, codes: codes.length, rsv: 0, today })
    for (const [i, chunk] of chunks.entries()) {
      meter.chunk(estimate([chunk]), { ...estimate(chunks.slice(i + 1)), rsv: pieces * 2 })
      const draft = await openMonth(chunk.month)
      const work: MonthWork = {
        session, meter, ask, draft, chunk, missed, got: new Set(), contacts: people.add, checkpoint: () => saveMonth(draft),
      }
      open = { work, chunk }
      await pullMonth(work)
      await saveMonth(draft)
      settle(open, true)
      open = null
    }
  }

  /** 예약: 고른 기간(오늘까지)은 달 덩이에, 오늘부터는 rsv 덩이에(AC-18108.7) */
  async function bookings(pieces: ReturnType<typeof rsvPieces>) {
    meter.chunk({ visits: 0, income: 0, rx: 0, rsv: pieces.length * 2 }, { visits: 0, income: 0, rx: 0, rsv: 0 })
    meter.enter('rsv')
    const ahead = new Map<Ymd, MonthRsv>()
    for (const piece of pieces) {
      const got = await pullRsv({ session, meter, today, contacts: people.add }, piece)
      const own = [...got].filter(([day]) => compareYmd(span.from, day) <= 0 && compareYmd(day, span.to) <= 0 && compareYmd(day, today) <= 0)
      if (own.length > 0) {
        const draft = await openMonth(monthOf(piece.from))
        for (const [day, line] of own) putRsv(draft, day, line, today)
        await saveMonth(draft)
      }
      for (const [day, line] of got) if (compareYmd(day, today) >= 0) ahead.set(day, line)
    }
    if (people.dirty()) {
      await save('people', people.blob())
      people.saved()
    }
    // 오늘부터 줄까지 이어서 받은 데까지만 덮은 것으로 둔다
    const rows: UisRsvBlob['rows'] = []
    let to: Ymd | null = null
    for (let day = today; ; day = addDays(day, 1)) {
      const lines = ahead.get(day)?.rows ?? null
      if (lines === null) break
      rows.push(...lines.map(([chart, visited]): [Ymd, string, boolean] => [day, chart, visited]))
      to = day
    }
    if (to === null) return
    await save('rsv', { v: 1, at, span: { from: today, to }, rows } satisfies UisRsvBlob)
    rsv = true
  }

  /** 받던 달을 저장한다. 통로가 끊긴 것이면 다시 붙을 때까지 몇 번 더 해 본다. 끝내 안 되면 false */
  async function salvage(half: NonNullable<typeof open>): Promise<boolean> {
    if (half.work.got.size === 0) return true
    for (let i = 0; ; i++) {
      try {
        await saveMonth(half.work.draft)
        return true
      } catch (error) {
        if (!AWAY.has(codeOf(error)) || i >= MAX_RETRY) return false
        await wait(RETRY_MS)
      }
    }
  }

  let end: UisPullEnd['end'] = 'done'
  let code: string | null = null
  try {
    const booked = await look()
    const chunks = planPull({ span, index, again, today })
    const pieces = rsvPieces({ span, today, again, has: (day) => booked.has(day) })
    left = wantDays(chunks)
    await session.open(quiet)
    await months(chunks, pieces.length)
    await bookings(pieces)
  } catch (error) {
    code = codeOf(error)
    end = code === CANCELLED ? 'stopped' : 'failed'
    if (open !== null) {
      if (await salvage(open)) settle(open, false)
      else {
        end = 'failed'
        if (code === CANCELLED) code = STORE
      }
    }
    if (end === 'stopped') code = null
  }
  await session.close()

  const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
  post({
    type: 'end',
    result: {
      end,
      code,
      days: days.sort(compareYmd),
      files: meter.files(),
      left: boundsOf(left),
      gaps: {
        rx: [...missed.rx.values()].sort((a, b) => byText(a.code, b.code)),
        sheets: [...missed.sheets].sort((a, b) => compareYmd(a.day, b.day) || byText(a.kind, b.kind)),
      },
      rsv,
    },
  })
}
