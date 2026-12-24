import { cleanDx } from '@/lib/precheck/ownDx'
import type { MemoEngine, MemoVisit } from '@/lib/precheck/memo'
import { cleanDxCode, cleanNote, codeId, dxKey, dxListText, isExtraKey, isNoteCode, KEPT_BLANK, MAX_EXTRA_DX, noteKey, pendingExtra, readDxList, readNoteCodes, usesMade, visitExtra, type PendingExtra } from '@/lib/precheck/extras'
import type { ClaimMonth, ClaimView, DxPickRow, ExtraResult, NoteCode, NoteSuggest, Visit, VisitExtra } from '@/types/precheck'

// 청구메모와 함께 넣을 특정내역 · 상병을 Worker가 들고 있는 자리(specs/dx-input) [환자 자료 구역]. 무엇을 넣을지 고르는 계산은 lib/precheck/extras.ts다.
// 적은 글 · 고른 상병 · 넣은 표시는 달 작업 파일의 drafts · done에 빈칸으로 시작하는 열쇠로 둔다. 메모 완료 표시(work.done) · 고친 글(work.saved) · 입력 기록은 건드리지 않는다(AC-18509.2)

/** 작업 파일에서 가려 낸 특정내역 · 상병 칸 */
type ExtraStore = { drafts: Map<string, string>; done: Map<string, string> }
/** 달('2026-10')마다 따로 둔다: 다른 달의 같은 내원번호는 이 사람이 아니다(도우미 InputBatch.Same과 같다) */
export type ExtraStores = Map<string, ExtraStore>
export function extraStoreOf(stores: ExtraStores, month: string): ExtraStore {
  const known = stores.get(month)
  if (known) return known
  const made: ExtraStore = { drafts: new Map(), done: new Map() }
  stores.set(month, made)
  return made
}

type MonthFile = { drafts: Map<string, string>; done: Map<string, string | boolean> }
const MAX_SUGGEST = 20

export type ExtraDeps = {
  month(): ClaimMonth | null
  /** 마지막 점검 결과. 추천 상병의 재료다 */
  view(): ClaimView | null
  store(month: string): ExtraStore
  file(month: string): MonthFile | undefined
  isStuck(visitKey: string): boolean
  /** 마지막 메모 보기의 엔진과 분석해 둔 진료(특정내역 문구를 채우는 재료, REQ-18511). 메모를 만들지 못하면 null */
  memo(visitKey: string): { engine: MemoEngine; visit: MemoVisit } | null
}

export function createExtras(deps: ExtraDeps) {
  let allowed = false
  let codes: NoteCode[] = []
  let hide: ReadonlySet<string> = new Set()
  /** 아직 PC에 저장되었다는 답을 못 받은 것: 달 + 작업 파일 열쇠 → 값(빈 글이면 지운 것) */
  const unsaved = new Map<string, { key: string; visitKey: string; month: string; value: string }>()
  /** 넣은 표시(done) 가운데 저장 답을 아직 못 받은 것: 저장된 작업만 다시 읽어도 남긴다(specs/phone-always AC-19705.4) */
  const marked = new Map<string, { key: string; visitKey: string; month: string; value: string }>()
  /** 이 불러오기에서 넣은 글: 받은 자료는 넣기 전 값이라 비트에 있는 글로 함께 본다 */
  const entered = new Map<string, string>()
  let picksCache: { view: ClaimView | null; hide: ReadonlySet<string>; map: Map<string, DxPickRow[]> } | null = null
  let monthCache: { month: ClaimMonth; visits: Map<string, Visit>; dx: Map<string, string>; rx: Map<string, string> } | null = null

  /** 문구로 만든 글: 엔진이 그대로인 동안 진료 · 코드 · 문구마다 한 번만 만든다. 어디에도 저장하지 않는다 */
  let madeCache: { engine: MemoEngine; map: Map<string, string> } | null = null

  function madeOf(visitKey: string, row: NoteCode & { tpl: string }): string | undefined {
    const memo = deps.memo(visitKey)
    if (!memo) return undefined
    if (madeCache?.engine !== memo.engine) madeCache = { engine: memo.engine, map: new Map() }
    const key = JSON.stringify([visitKey, row.code, row.name, row.tpl])
    const known = madeCache.map.get(key)
    if (known !== undefined) return known
    const text = memo.engine.noteText(memo.visit, row)
    madeCache.map.set(key, text)
    return text
  }

  /** 쓸 수 있나(AC-18504.2): 도우미가 알고, 자료에 보험과 특정내역이 있다 */
  const on = () => allowed && deps.month()?.medicaid !== undefined && deps.month()?.lineNotes !== undefined

  function monthInfo(month: ClaimMonth) {
    if (monthCache?.month !== month) {
      const dx = new Map<string, string>()
      const rx = new Map<string, string>()
      for (const visit of month.visits) {
        for (const line of visit.dx) if (line.n && !dx.get(cleanDx(line.c))) dx.set(cleanDx(line.c), line.n)
        for (const line of visit.rx) if (line.name && !rx.get(codeId(line.code))) rx.set(codeId(line.code), line.name)
      }
      for (const { d } of month.dxTrend.codes.values()) for (const item of d) if (item.nm && !dx.get(cleanDx(item.c))) dx.set(cleanDx(item.c), item.nm)
      monthCache = { month, visits: new Map(month.visits.map((visit) => [visit.key, visit])), dx, rx }
    }
    return monthCache
  }

  /** 진료마다 점검이 추천한 상병(AC-18503.1). 안 보는 규칙의 추천은 뺀다 */
  function picksOf(visitKey: string): readonly DxPickRow[] {
    const view = deps.view()
    if (!picksCache || picksCache.view !== view || picksCache.hide !== hide) {
      const map = new Map((view?.visits ?? []).map((visit) => [visit.key, visit.findings.flatMap((finding) => (hide.has(finding.ruleId) ? [] : (finding.dxPicks ?? [])))]))
      picksCache = { view, hide, map }
    }
    return picksCache.map.get(visitKey) ?? []
  }

  function of(visit: Visit): VisitExtra | undefined {
    const month = deps.month()
    if (!on() || !month) return undefined
    const { drafts, done } = deps.store(visit.month)
    const inBit = new Map(month.lineNotes!.get(visit.key))
    for (const { code } of codes) {
      const mine = entered.get(noteKey(visit.key, code))
      if (mine !== undefined) inBit.set(codeId(code), mine)
    }
    return visitExtra({ visit, medicaid: month.medicaid!.has(visit.key), codes, picks: picksOf(visit.key), drafts, done, inBit, dxName: (code) => monthInfo(month).dx.get(code) ?? '', made: (row) => madeOf(visit.key, row) })
  }

  /** 지금 그 사람에게 보낼 것. 쓰다 멈춘 사람에게는 싣지 않는다(AC-18505.2) */
  function pending(visitKey: string): PendingExtra | null {
    const month = deps.month()
    const visit = month && on() ? monthInfo(month).visits.get(visitKey) : undefined
    if (!visit || deps.isStuck(visitKey)) return null
    const extra = of(visit)
    return extra ? pendingExtra(extra) : null
  }

  function put(visit: Visit, key: string, value: string) {
    const files = [deps.store(visit.month).drafts, deps.file(visit.month)?.drafts]
    for (const drafts of files) {
      if (value === '') drafts?.delete(key)
      else drafts?.set(key, value)
    }
  }
  /** 적은 것을 두고 저장 답을 기다리는 것으로 적는다 */
  function change(visit: Visit, key: string, value: string) {
    put(visit, key, value)
    unsaved.set(visit.month + key, { key, visitKey: visit.key, month: visit.month, value })
  }
  const visitOf = (visitKey: string) => {
    const month = deps.month()
    return month && on() ? monthInfo(month).visits.get(visitKey) : undefined
  }

  /** 그 진료의 그 처방 칸(화면에 보이는 그대로) */
  const noteOf = (visit: Visit, code: string) => of(visit)?.notes.find((row) => codeId(row.code) === codeId(code))

  return {
    on,
    of,
    pending,
    set(next: { on: boolean; codes: unknown; hide: unknown }) {
      allowed = next.on
      codes = readNoteCodes(next.codes)
      hide = new Set(Array.isArray(next.hide) ? next.hide.filter((id): id is string => typeof id === 'string') : [])
    },
    /** 새 통로: 도우미가 바뀌었을 수 있어 화면이 다시 알릴 때까지 쓰지 않는다 */
    off() {
      allowed = false
    },
    /** 새 불러오기: 넣은 글은 새 자료가 말한다. 저장 못 한 것은 keep일 때만 남긴다(고친 메모와 같다, AC-018.17) */
    reset(keep: boolean) {
      entered.clear()
      marked.clear()
      if (!keep) unsaved.clear()
    },
    /** 저장 못 한 것을 받아 둔 칸에 다시 얹고, 저장할 진료와 달을 돌려준다 */
    apply(): { month: string; visitKey: string }[] {
      for (const { key, month, value } of unsaved.values()) {
        for (const file of [deps.store(month).drafts, deps.file(month)?.drafts]) {
          if (value === '') file?.delete(key)
          else file?.set(key, value)
        }
      }
      for (const { key, month, value } of marked.values()) for (const file of [deps.store(month).done, deps.file(month)?.done]) file?.set(key, value)
      return [...unsaved.values(), ...marked.values()].map(({ month, visitKey }) => ({ month, visitKey }))
    },
    /** 그 진료가 저장되었다 */
    saved(visitKey: string) {
      for (const waits of [unsaved, marked]) for (const [key, edit] of waits) if (edit.visitKey === visitKey) waits.delete(key)
    },
    isUnsaved: (visitKey: string) => [...unsaved.values()].some((edit) => edit.visitKey === visitKey),

    /** 특정내역 메모(AC-18502.2). 바뀐 달을 돌려준다. 그대로이거나 칸이 없는 진료면 null */
    editNote(visitKey: string, code: string, text: string): string | null {
      const visit = visitOf(visitKey)
      if (!visit) return null
      const note = noteOf(visit, code)
      const next = cleanNote(text)
      if (!note || note.text === next) return null
      // 고치지 않으면 문구로 만든 글이 저절로 나오는 칸: 만든 글과 같으면 고친 것이 없고, 모두 지웠으면 비워 두라는 뜻이다(AC-18511.4)
      const auto = usesMade(note.made, note.inBit)
      change(visit, noteKey(visitKey, code), auto && next === note.made ? '' : auto && next === '' ? KEPT_BLANK : next)
      return visit.month
    },
    /** 고친 글을 버리고 문구로 만든 글을 쓴다(AC-18511.4). 비트에 다른 글이 있으면 사람이 바꾸겠다고 한 것이라 만든 글을 적어 둔다. 바뀐 달을 돌려준다 */
    remake(visitKey: string, code: string): string | null {
      const visit = visitOf(visitKey)
      const note = visit && noteOf(visit, code)
      if (!visit || !note?.made || note.text === note.made) return null
      change(visit, noteKey(visitKey, code), usesMade(note.made, note.inBit) ? '' : note.made)
      return visit.month
    },
    /** 고치는 중인 문구를 채워 본다(AC-18511.6): 고른 진료 → 그 처방을 한 가장 늦은 진료. 환자를 알 수 있는 값은 글 말고 주지 않는다 */
    preview(visitKey: string | null, row: NoteCode & { tpl: string }): { who: 'this' | 'other' | 'none'; text: string } {
      const month = deps.month()
      const has = (visit: Visit | undefined): visit is Visit => visit !== undefined && visit.rx.some((line) => codeId(line.code) === codeId(row.code))
      const mine = visitKey === null ? undefined : visitOf(visitKey)
      const visit = has(mine) ? mine : on() && month ? month.visits.filter(has).reduce<Visit | undefined>((late, one) => (late && late.date >= one.date ? late : one), undefined) : undefined
      const memo = visit && deps.memo(visit.key)
      if (!visit || !memo) return { who: 'none', text: '' }
      return { who: visit === mine ? 'this' : 'other', text: cleanNote(memo.engine.noteText(memo.visit, row)) }
    },
    /** 넣을 상병 고르기 · 빼기(AC-18503.1~.3). 바뀐 달을 돌려준다. 받지 않으면 null */
    pickDx(visitKey: string, text: string, add: boolean): string | null {
      const visit = visitOf(visitKey)
      const code = cleanDxCode(text)
      // 의료급여에는 상병을 넣지 않는다(AC-18504.1)
      if (!visit || !code || deps.month()!.medicaid!.has(visitKey)) return null
      const key = dxKey(visitKey)
      const now = readDxList(deps.store(visit.month).drafts.get(key))
      if (now.includes(code) === add) return null
      if (add) {
        const rows = of(visit)?.picks ?? []
        const full = rows.filter((row) => row.on && !row.sent).length >= MAX_EXTRA_DX
        const there = visit.dx.some((line) => line.m !== 'x' && cleanDx(line.c) === code)
        if (full || there || rows.some((row) => row.code === code && row.more)) return null
      }
      change(visit, key, dxListText(add ? [...now, code] : now.filter((one) => one !== code)))
      return visit.month
    },

    /** 끝 답을 적는다(AC-18509.3): 넣음 · 이미 있음만 끝난 것이다. 바뀐 달을 돌려준다 */
    record(visit: Visit, sent: { notes?: readonly { code: string; text: string }[]; dx?: readonly string[] }, results: readonly ExtraResult[]): string | null {
      const { done } = deps.store(visit.month)
      const file = deps.file(visit.month)?.done
      const finished = results.filter((row) => row.state === 'done' || row.state === 'already')
      let changed = false
      const mark = (key: string, value: string) => {
        if (done.get(key) === value) return
        done.set(key, value)
        file?.set(key, value)
        marked.set(visit.month + key, { key, visitKey: visit.key, month: visit.month, value })
        changed = true
      }
      for (const row of finished) {
        if (row.kind !== 'note') continue
        const text = sent.notes?.find((note) => codeId(note.code) === codeId(row.code))?.text
        if (text === undefined) continue
        mark(noteKey(visit.key, row.code), text)
        entered.set(noteKey(visit.key, row.code), text)
      }
      const dx = finished.flatMap((row) => (row.kind === 'dx' ? (cleanDxCode(row.code) ?? []) : [])).filter((code) => sent.dx?.includes(code))
      if (dx.length) mark(dxKey(visit.key), dxListText([...new Set([...readDxList(done.get(dxKey(visit.key))), ...dx])]))
      return changed ? visit.month : null
    },

    /** 비트에 특정내역이 있는데 목록에 없는 처방(AC-18501.4): 진료마다 한 번 세고 많은 차례 */
    suggest(): NoteSuggest[] {
      const month = deps.month()
      if (!on() || !month) return []
      const counts = new Map<string, number>()
      for (const notes of month.lineNotes!.values()) for (const code of notes.keys()) counts.set(code, (counts.get(code) ?? 0) + 1)
      const listed = new Set(codes.map((row) => codeId(row.code)))
      const names = monthInfo(month).rx
      return [...counts]
        .filter(([code]) => isNoteCode(code) && !listed.has(code))
        .sort((a, b) => b[1] - a[1])
        .slice(0, MAX_SUGGEST)
        .map(([code, count]) => ({ code, name: names.get(code) ?? '', count }))
    },
  }
}

/** store.load의 달 칸에서 특정내역 · 상병 열쇠를 가려 담는다. 담았으면 참: 부르는 쪽은 그 열쇠를 고친 메모 · 완료로 읽지 않는다 */
export function takeExtra(into: Map<string, string>, key: string, value: unknown): boolean {
  if (!isExtraKey(key)) return false
  if (typeof value === 'string') into.set(key, value)
  return true
}

/** 끝 답 한 줄의 extras(design.md 1절). 없으면 undefined, 모양이 틀리면 null: 결과를 지어내지 않는다(AC-018.21과 같다) */
export function readExtraResults(value: unknown): ExtraResult[] | null | undefined {
  if (value === undefined || value === null) return undefined
  if (!Array.isArray(value)) return null
  const out: ExtraResult[] = []
  for (const row of value as unknown[]) {
    if (typeof row !== 'object' || row === null) return null
    const { kind, code, state, reason } = row as Record<string, unknown>
    if ((kind !== 'note' && kind !== 'dx') || typeof code !== 'string') return null
    if (state !== 'done' && state !== 'already' && state !== 'skip' && state !== 'check') return null
    if (reason !== undefined && reason !== null && typeof reason !== 'string') return null
    out.push({ kind, code, state, ...(typeof reason === 'string' ? { reason } : {}) })
  }
  return out
}
