import { addMonths, monthOf } from '@/lib/analytics/dates'
import { uisUse } from '@/lib/inventory/uisUse'
import { isPeopleBlob } from '@/lib/uispull/blob'
import { createBook, isMarksBlob, keepMarks, type LocalMarks } from '@/lib/uispull/local'
import { localLapsed, localReservations } from '@/lib/uispull/localLists'
import { localQty, type LocalQty } from '@/lib/uispull/localQty'
import { localRecall } from '@/lib/uispull/localRecall'
import type { InjectionsPlan, LapsedData, LapsedListFilters, RecallView, ReservationData, ReservationFilters } from '@/types/patients'
import type { UisIndexBlob, UisRsvBlob } from '@/types/uisPull'
import { createDoor, DoorError, type Door, type DoorPort } from '../uispull/door'
import { loadBlob, loadIndex, loadMonth, saveBlob } from '../uispull/store'
import {
  filterRecall,
  lapsedExcel,
  lapsedListView,
  listExcelSheet,
  recallExcel,
  reservationsExcel,
  reservationsHead,
  reservationsListView,
  withRecallMarks,
  type ListExcelPick,
} from './jobs'
import type { UisLocalReply, UisLocalRequest } from './uisMessages'

// 이 PC에 둔 의사랑 자료로 환자 명단 셋과 재고 나간 양을 만드는 Worker 몸(specs/uis-helper REQ-18115) [환자 자료 구역].
// 덩이를 도우미에서 읽어 이 안에서만 풀고, 화면에는 보기 모양(비트 명단과 같은 줄)과 번호만 준다.
// 이 PC에 쓰는 것은 표시 덩이(marks) 하나뿐이다(AC-18115.4)

const STORE_FAILED = 'E-UIS-STORE'
const DISCONNECTED = 'E-BRIDGE-DISCONNECTED'
const REJECTED = 'E-BRIDGE-REJECTED'
const EXCEL_FAILED = 'E-PATIENTS-EXCEL'
/** 정기 주사 기록처럼 최근 36달까지 읽는다 */
const MONTHS = 36
/** 재고에 이을 코드를 찾는 달 수 */
const CODE_MONTHS = 12

// 번호가 있는 오류는 그 번호, 나머지는 글(환자 값이 섞일 수 있다)을 버린다
const codeOf = (error: unknown) => (error instanceof DoorError ? error.code : STORE_FAILED)
const broken = () => new DoorError(STORE_FAILED)

const isRsvBlob = (value: unknown): value is UisRsvBlob => {
  const blob = value as Partial<UisRsvBlob> | null
  return typeof blob === 'object' && blob !== null && blob.v === 1 && typeof blob.at === 'string' && Array.isArray(blob.rows) && typeof blob.span?.from === 'string' && typeof blob.span.to === 'string'
}

async function loadChecked<T>(door: Door, name: 'people' | 'rsv', check: (value: unknown) => value is T): Promise<T | null> {
  const value = await loadBlob(door, name)
  if (value !== null && !check(value)) throw broken()
  return value
}

/** 표시 덩이. 아직 없으면 빈 표, 못 풀면 던진다(새것으로 덮지 않는다) */
async function loadMarks(door: Door): Promise<LocalMarks> {
  const value = await loadBlob(door, 'marks')
  if (value === null) return {}
  if (!isMarksBlob(value)) throw broken()
  return value.marks
}

/** 가진 달 가운데 최근 36달(앞 달부터) */
const monthsOf = (index: UisIndexBlob | null, today: string): string[] => {
  const first = addMonths(monthOf(today), 1 - MONTHS)
  return Object.keys(index?.months ?? {})
    .filter((month) => month >= first)
    .sort()
}

type Lists = { today: string; lapsed: LapsedData; reservations: ReservationData; recall: RecallView | null; keys: Set<string> }
type Picked = { lapsed?: LapsedListFilters; reservations?: ReservationFilters }

export function createUisLocal({ post }: { post(message: UisLocalReply): void }) {
  let door: Door | null = null
  let turn = 0
  /** 마지막으로 다 읽은 명단. 다시 읽는 동안에도 앞 명단으로 답한다 */
  let lists: Lists | null = null
  /** null이면 표시를 못 읽었다(marksCode) */
  let marks: LocalMarks | null = null
  let marksCode: string = STORE_FAILED
  let picked: Picked = {}
  let saving: Promise<void> = Promise.resolve()

  const doorNow = (): Door => {
    if (door === null) throw new DoorError(DISCONNECTED)
    return door
  }

  // ── 읽기 ──────────────────────────────────────────────

  async function read(ask: { turn: number; today: string; injections: InjectionsPlan }) {
    turn = ask.turn
    const { today, injections } = ask
    const stale = () => turn !== ask.turn
    try {
      const from = doorNow()
      const book = createBook()
      for (const month of monthsOf(await loadIndex(from), today)) {
        const saved = await loadMonth(from, month)
        if (stale()) return
        // 목록에 있는 달이 없거나 못 풀면 빠진 명단을 보이지 않고 멈춘다
        if (saved === null) throw broken()
        book.add(saved)
      }
      const people = await loadChecked(from, 'people', isPeopleBlob)
      const rsv = await loadChecked(from, 'rsv', isRsvBlob)
      let storeCode: string | null = null
      let loaded: LocalMarks | null = null
      try {
        loaded = await loadMarks(from)
      } catch (error) {
        storeCode = codeOf(error)
      }
      if (stale()) return

      const ctx = { book: book.done(), people, rsv, today }
      const lapsed = localLapsed(ctx)
      const reservations = localReservations(ctx)
      const recall = injections.ok ? localRecall(ctx, injections.items) : null
      marks = loaded
      if (storeCode !== null) marksCode = storeCode
      lists = {
        today,
        lapsed: lapsed.data,
        reservations: reservations.data,
        recall,
        keys: new Set([...lapsed.data.rows, ...reservations.data.rows, ...(recall?.rows ?? [])].map((row) => row.key)),
      }
      post({
        type: 'uis-lists',
        turn: ask.turn,
        ok: true,
        storeCode,
        lapsed: { total: lapsed.data.rows.length, notes: lapsed.notes },
        reservations: { total: reservations.data.rows.length, notes: reservations.notes, ...reservationsHead(reservations.data, today) },
        recall: recall === null ? { view: null, code: injections.ok ? STORE_FAILED : injections.code } : { view: withRecallMarks(recall, marks ?? {}), code: null },
      })
    } catch (error) {
      if (!stale()) post({ type: 'uis-lists', turn: ask.turn, ok: false, code: codeOf(error) })
    }
  }

  // ── 고르기 · 엑셀 ─────────────────────────────────────

  /** 표시를 저장한 뒤 마지막 고르기로 다시 보낸다(새로 읽었을 때는 도구가 다시 묻는다) */
  function showPicked() {
    if (lists === null) return
    const { today, lapsed, reservations } = lists
    if (picked.lapsed !== undefined) post({ type: 'filtered', tool: 'lapsed', ...lapsedListView(lapsed, today, picked.lapsed, marks) })
    if (picked.reservations !== undefined) post({ type: 'filtered', tool: 'reservations', ...reservationsListView(reservations, today, picked.reservations, marks) })
  }

  function filter(ask: Extract<UisLocalRequest, { type: 'filter' }>) {
    if (ask.tool === 'lapsed') picked = { ...picked, lapsed: ask.filters }
    if (ask.tool === 'reservations') picked = { ...picked, reservations: ask.filters }
    if (lists === null) return
    const { today, recall } = lists
    if (ask.tool === 'lapsed') post({ type: 'filtered', tool: 'lapsed', ...lapsedListView(lists.lapsed, today, ask.filters, marks) })
    else if (ask.tool === 'reservations') post({ type: 'filtered', tool: 'reservations', ...reservationsListView(lists.reservations, today, ask.filters, marks) })
    else if (recall !== null) post({ type: 'filtered', tool: 'recall', ...filterRecall(withRecallMarks(recall, marks ?? {}), ask.filters, today) })
  }

  function excelPick(ask: Extract<UisLocalRequest, { type: 'excel' }>): ListExcelPick | null {
    if (lists === null) return null
    const { today, lapsed, reservations, recall } = lists
    if (ask.tool === 'lapsed') return lapsedExcel(lapsed, today, ask.filters, marks)
    if (ask.tool === 'reservations') return reservationsExcel(reservations, today, ask.filters, marks)
    return recall === null ? null : recallExcel(withRecallMarks(recall, marks ?? {}), ask.filters, today)
  }

  /** 줄은 받은 때 바로 고르고, xlsx는 그다음 불러 바이트를 만든다(비트 명단과 같다) */
  async function excel(ask: Extract<UisLocalRequest, { type: 'excel' }>) {
    const { ask: ticket, tool } = ask
    try {
      const pick = excelPick(ask)
      if (pick === null) throw broken()
      const lib = await import('@/lib/patients/excel')
      const bytes = lib.buildListExcel(pick.tool, listExcelSheet(pick, lib))
      post({ type: 'excel', ask: ticket, tool, ok: true, bytes, fileName: lib.listExcelName(pick.tool, pick.span), count: pick.rows.length })
    } catch {
      post({ type: 'excel', ask: ticket, tool, ok: false, code: EXCEL_FAILED })
    }
  }

  // ── 표시(이 PC의 marks 덩이에만) ──────────────────────

  async function saveMarks(keys: readonly string[], on: boolean, today: string) {
    const told = (code: string | null) => {
      for (const key of keys) post(code === null ? { type: 'marked', key, ok: true, counts: null } : { type: 'marked', key, ok: false, code, counts: null })
    }
    if (marks === null) return told(marksCode)
    if (keys.length === 0 || !keys.every((key) => lists?.keys.has(key))) return told(REJECTED)
    try {
      const at = doorNow()
      // 다른 창이 그 사이 적은 표시를 덮지 않게 저장 바로 앞에 다시 읽어 그 위에 고친다
      const next = new Map(Object.entries(await loadMarks(at)))
      for (const key of keys) {
        if (on) next.set(key, today)
        else next.delete(key)
      }
      const kept = keepMarks(Object.fromEntries(next), today)
      await saveBlob(at, 'marks', { v: 1, marks: kept })
      marks = kept
    } catch (error) {
      return told(codeOf(error))
    }
    told(null)
    showPicked()
  }

  /** 저장은 한 번에 하나 */
  function queueMarks(keys: readonly string[], on: boolean, today: string) {
    saving = saving.then(() => saveMarks([...new Set(keys)], on, today))
  }

  // ── 재고에서 나간 양(AC-18115.5) ──────────────────────

  let qty: { turn: number; index: Promise<UisIndexBlob | null>; months: Map<string, Promise<LocalQty>> } | null = null

  /** 고른 달들의 나간 양(앞 달부터). 같은 turn이면 읽은 달을 다시 읽지 않는다 */
  async function qtyOf({ turn: at, today }: { turn: number; today: string }, inside: (month: string) => boolean): Promise<Array<[month: string, qty: LocalQty]>> {
    try {
      const from = doorNow()
      if (qty?.turn !== at) qty = { turn: at, index: loadIndex(from), months: new Map() }
      const { index, months } = qty
      const read: Array<[string, LocalQty]> = []
      for (const month of monthsOf(await index, today).filter(inside)) {
        const one =
          months.get(month) ??
          loadMonth(from, month).then((saved) => {
            if (saved === null) throw broken()
            return localQty(saved)
          })
        months.set(month, one)
        read.push([month, await one])
      }
      return read
    } catch (error) {
      // 끊겨서 못 읽은 것을 외워 두지 않는다. 다음에 다시 읽는다
      qty = null
      throw error
    }
  }

  async function stockUse(ask: Extract<UisLocalRequest, { type: 'uis-use' }>) {
    const { ask: ticket, span, codes, today } = ask
    try {
      const read = await qtyOf(ask, (month) => month >= monthOf(span.from) && month <= monthOf(span.to))
      post({ type: 'uis-use', ask: ticket, ok: true, use: uisUse(read.map(([, one]) => one), span, codes, today) })
    } catch (error) {
      post({ type: 'uis-use', ask: ticket, ok: false, code: codeOf(error) })
    }
  }

  /** 물품에 이을 코드 목록: 최근 1년 */
  async function codeList(ask: Extract<UisLocalRequest, { type: 'uis-codes' }>) {
    const first = addMonths(monthOf(ask.today), 1 - CODE_MONTHS)
    try {
      const read = await qtyOf(ask, (month) => month >= first)
      post({ type: 'uis-codes', ask: ask.ask, ok: true, months: read.map(([month, { codes }]) => ({ month, rx: codes })) })
    } catch (error) {
      post({ type: 'uis-codes', ask: ask.ask, ok: false, code: codeOf(error) })
    }
  }

  return {
    port(next: DoorPort) {
      door = createDoor(next)
      qty = null
    },
    receive(message: UisLocalRequest) {
      switch (message.type) {
        case 'uis-read':
          return void read(message)
        case 'uis-use':
          return void stockUse(message)
        case 'uis-codes':
          return void codeList(message)
        case 'filter':
          return filter(message)
        case 'mark':
          return queueMarks([message.key], message.on, message.today)
        case 'mark-many':
        case 'recall-mark':
          return queueMarks(message.keys, message.on, message.today)
        case 'excel':
          return void excel(message)
      }
    },
  }
}
