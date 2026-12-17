'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { saveFile } from '@/components/patients/saveFile'
import { useReadOnly } from '@/components/shell/viewing'
import { monthOf, todayInKorea } from '@/lib/analytics/dates'
import { OWN_PREFIX } from '@/lib/audit/own'
import { readRuleSettings } from '@/lib/storage/claimSettings'
import { readRuleUpdates } from '@/lib/storage/ruleChanges'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { AuditClient, AuditMark, AuditMonthState, AuditOptions, AuditPeriod, AuditView, DrugInput, PurchasePick, PurchaseResult } from '@/types/audit'
import type { OwnItem } from '@/types/auditOwn'
import { createAuditClient } from '@/workers/auditClient'
import { readRange } from '../dateList'
import { withLane } from './auditLane'
import { compareOf, dateAsks, monthsOf, visibleOf } from './months'
import type { OwnState } from './useOwn'

// 실사 대비의 살펴보기 · 표시 · 산 약(specs/audit-ready design.md 2 · 5절). 달 자료는 Worker 메모리에만, 걸린 줄과 표시는 이 화면 상태에만 있고
// 화면을 떠나면 사라진다. 서버에서는 점검 규칙 설정을 읽기만 한다

type Rules = Omit<AuditOptions, 'own'>
const BASIC: Rules = { settings: { off: [], on: [], grade: [] }, updates: [] }
const NO_ITEMS: OwnItem[] = []
const FAILED = 'E-AUDIT-FAILED'

/** 올린 파일 하나의 결과 */
export type UploadNote = { name: string } & (Exclude<PurchaseResult, { state: 'pick' }> | { state: 'bad'; code: string })
/** 사람이 칸을 골라야 하는 파일 */
export type UploadAsk = { name: string; result: Extract<PurchaseResult, { state: 'pick' }> }
export type AuditScan = {
  /** 읽는 달. 잇는 중이면 null */
  month: string | null
  done: number
  total: number
  /** 남은 시간(밀리초). 한 달을 읽기 전에는 null */
  leftMs: number | null
}

export type AuditState = {
  today: string
  period: AuditPeriod
  /** 기간을 정한다(통보 칸의 조사 기간도). 읽던 것은 멈추고, 저절로 읽지는 않는다 */
  setPeriod(next: AuditPeriod): void
  /** 고른 기간의 달들: 오늘이 든 달부터 옛 달 차례 */
  months: string[]
  /** 그 가운데 아직 안 읽었거나 못 읽은 달 */
  left: string[]
  scan: AuditScan | null
  /** 남은 달을 읽는다. 다 읽었으면 처음부터 다시 읽는다 */
  start(): void
  stop(): void
  /** 고른 기간에서 읽은 달의 결과. 읽은 달이 없으면 null */
  view: AuditView | null
  /** 올린 산 약 엑셀. 살펴보지 않았어도 있다 */
  purchase: AuditView['purchase'] | null
  /** 마지막으로 읽은 때(밀리초) */
  seenAt: number | null
  /** 병원의 규칙 설정을 못 읽어 기본 규칙으로 봤다 */
  basic: boolean
  /** 다른 의원을 보는 중이라 이 PC의 비트를 읽지 않는다 */
  readOnly: boolean
  /** 살펴보기가 멈춘 까닭(오류 번호) */
  code: string | null
  /** 점검 Worker가 죽어 읽은 달 · 올린 엑셀 · 표시가 비워졌다 */
  lost: boolean
  marks: ReadonlyMap<string, AuditMark>
  /** 같은 표시를 다시 누르면 꺼진다 */
  mark(key: string, mark: AuditMark): void
  /** 마지막으로 살펴볼 때, 이제 안 걸려서 뺀 '잘못 청구' 표시 수 */
  dropped: number
  excel(what: 'risk' | 'wrong' | 'drug'): void
  saving: boolean
  excelCode: string | null
  inputs: ReadonlyMap<string, DrugInput>
  setInput(key: string, input: DrugInput): void
  upload: { busy: boolean; notes: UploadNote[]; ask: UploadAsk | null }
  addFiles(files: File[]): void
  /** 고른 칸으로 upload.ask 파일을 읽는다 */
  choose(pick: PurchasePick): void
  /** upload.ask 파일을 올리지 않는다 */
  skip(): void
  clearFiles(): void
  /** 마지막으로 살펴본 달의 처방 코드 → 이름. 살펴본 적이 없거나 못 받으면 빈 표 */
  rxNames(): Promise<Record<string, string>>
}
export type RiskTabProps = { audit: AuditState; own: OwnState; rule: string | null; onRule(ruleId: string | null): void }
export type DrugTabProps = { audit: AuditState }

type Seen = ReadonlyMap<string, AuditMonthState>
type Asking = UploadAsk & { file: File }

const codeOf = (error: unknown): string => {
  const code = error instanceof Error && 'code' in error ? error.code : null
  return typeof code === 'string' ? code : FAILED
}
const leftOf = (months: readonly string[], seen: Seen) => months.filter((month) => !seen.has(month) || seen.get(month) === 'failed')
const EXCEL_NAME = { risk: '실사대비-위험한곳', wrong: '자진신고-세부내역', drug: '실사대비-주사약' } as const

async function readOptions(): Promise<Rules | null> {
  try {
    const sb = supabaseBrowser()
    const [settings, updates] = await Promise.all([readRuleSettings(sb), readRuleUpdates(sb)])
    return { settings, updates }
  } catch {
    return null
  }
}

/** own: 원장이 더한 볼 것. 못 읽었으면(null) 빼고 살펴본다 */
export function useAudit(own: Pick<OwnState, 'value' | 'latest'>): AuditState {
  const readOnly = useReadOnly()
  const [today, setToday] = useState(() => todayInKorea())
  const [period, setPeriodNow] = useState<AuditPeriod>({ back: 6 })
  const [seen, setSeen] = useState<Seen>(new Map())
  const [result, setResult] = useState<AuditView | null>(null)
  const [scan, setScan] = useState<AuditScan | null>(null)
  const [seenAt, setSeenAt] = useState<number | null>(null)
  const [basic, setBasic] = useState(false)
  const [code, setCode] = useState<string | null>(null)
  const [lost, setLost] = useState(false)
  const [marks, setMarks] = useState<ReadonlyMap<string, AuditMark>>(new Map())
  const [dropped, setDropped] = useState(0)
  const [saving, setSaving] = useState(false)
  const [excelCode, setExcelCode] = useState<string | null>(null)
  const [inputs, setInputs] = useState<ReadonlyMap<string, DrugInput>>(new Map())
  const [busy, setBusy] = useState(false)
  const [notes, setNotes] = useState<UploadNote[]>([])
  const [asks, setAsks] = useState<Asking[]>([])

  const months = useMemo(() => monthsOf(period, today), [period, today])
  const items = own.value?.items ?? NO_ITEMS
  /** 기다리는 일이 끝났을 때 보는 지금 값 */
  const now = useRef({ months, seen, marks, items })
  now.current.months = months
  now.current.marks = marks
  now.current.items = items
  /** 달 → 그 달을 읽을 때 함께 찾은 더한 항목 번호 */
  const ranWith = useRef<Map<string, readonly string[]>>(new Map())
  const tell = (next: string | null, gone = false) => {
    setCode(next)
    setLost(gone)
  }
  const keepSeen = (next: Seen) => {
    now.current.seen = next
    setSeen(next)
  }

  // ── Worker ──
  const client = useRef<AuditClient | null>(null)
  const lane = useRef<AbortController | null>(null)
  const viewTurn = useRef(0)
  const open = (): AuditClient => {
    const mine: AuditClient = createAuditClient(() => {
      if (client.current === mine) lose()
    })
    return mine
  }
  /** Worker가 죽어 읽은 것이 사라졌다: 화면도 비우고 새 Worker로 바꾼다 */
  function lose() {
    lane.current?.abort()
    client.current?.close()
    client.current = open()
    viewTurn.current++
    ranWith.current.clear()
    keepSeen(new Map())
    setResult(null)
    setSeenAt(null)
    setMarks(new Map())
    setDropped(0)
    setNotes([])
    setAsks([])
    tell(FAILED, true)
  }
  useEffect(() => {
    client.current = open()
    return () => {
      lane.current?.abort()
      client.current?.close()
      client.current = null
    }
    // 화면이 열릴 때 한 번 만들고 떠날 때 닫는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** 지금 기간에서 읽은 달의 결과를 다시 받는다. 늦게 온 앞의 답은 버린다 */
  async function refresh() {
    const mine = client.current
    if (!mine) return
    const turn = ++viewTurn.current
    const next = await mine.view(now.current.months.filter((month) => now.current.seen.has(month)), now.current.items)
    if (turn === viewTurn.current) setResult(next)
  }
  /** 살펴보기 밖에서 다시 받기. Worker가 죽어 실패한 것은 lose()가 이미 알렸다 */
  async function refreshNow() {
    const mine = client.current
    try {
      await refresh()
    } catch (error) {
      if (client.current === mine) tell(codeOf(error))
    }
  }

  // 항목을 더하거나 고치거나 빼면 다시 읽지 않고 보기만 다시 받는다. 없어진 항목의 표시도 뺀다
  useEffect(() => {
    if (!own.value) return
    const ids = own.value.items.map(({ id }) => id)
    const gone = (key: string) => key.startsWith(OWN_PREFIX) && !ids.includes(key.slice(0, key.indexOf('|')))
    setMarks((before) => ([...before.keys()].some(gone) ? new Map([...before].filter(([key]) => !gone(key))) : before))
    if (now.current.seen.size > 0) void refreshNow()
    // refreshNow는 지금 값(now)만 본다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [own.value?.items])

  // ── 살펴보기 ──
  const stop = () => {
    lane.current?.abort()
    lane.current = null
    setScan(null)
  }
  const setPeriod = (next: AuditPeriod) => {
    stop()
    tell(null)
    setPeriodNow(next)
    now.current.months = monthsOf(next, today)
    void refreshNow()
  }

  /** 다시 읽은 달에 이제 안 걸리는 줄의 표시를 뺀다: 신고서의 건수와 세부내역 엑셀의 줄이 늘 같다 */
  async function dropMarks(mine: AuditClient, month: string, still: <T>(value: T) => T) {
    const keys = [...now.current.marks.keys()].filter((key) => key.slice(key.lastIndexOf('|') + 1).startsWith(month))
    if (keys.length === 0) return
    const gone = still(await mine.gone(month, keys))
    const wrong = gone.filter((key) => now.current.marks.get(key) === 'wrong').length
    setMarks((before) => new Map([...before].filter(([key]) => !gone.includes(key))))
    setDropped((before) => before + wrong)
  }

  async function start() {
    const mine = client.current
    if (!mine || lane.current || readOnly) return
    const stopper = (lane.current = new AbortController())
    const { signal } = stopper
    const day = todayInKorea()
    const all = monthsOf(period, day)
    const rest = leftOf(all, now.current.seen)
    setToday(day)
    tell(null)
    setExcelCode(null)
    setDropped(0)
    setScan({ month: null, done: all.length - (rest.length || all.length), total: all.length, leftMs: null })
    /** 기다린 뒤마다 본다: 멈춘 뒤 늦게 온 답은 버린다 */
    const still = <T,>(value: T): T => {
      signal.throwIfAborted()
      return value
    }
    try {
      const [rules, saved] = await Promise.all([readOptions(), own.latest()])
      still(null)
      setBasic(rules === null)
      const options: AuditOptions = { ...(rules ?? BASIC), own: saved?.items ?? [] }
      const ids = options.own.map(({ id }) => id)
      // 남은 달이 있으면, 지금 항목 가운데 빠뜨리고 읽은 달도 함께 다시 읽는다(AC-15603.3)
      const short = (month: string) => now.current.seen.get(month) === 'done' && ids.some((id) => !ranWith.current.get(month)?.includes(id))
      const todo = rest.length > 0 ? all.filter((month) => rest.includes(month) || short(month)) : all
      await withLane(mine.worker(), signal, async (ask) => {
        const visits = new Map<string, number>()
        for (const range of dateAsks(todo, day))
          for (const { date, visits: count } of still(await ask.days(range))) visits.set(monthOf(date), (visits.get(monthOf(date)) ?? 0) + count)
        // 처음부터 다시 읽을 때, 비트에 닿은 뒤에야 앞 결과를 비운다
        if (rest.length === 0) keepSeen(new Map([...now.current.seen].filter(([month]) => !todo.includes(month))))
        const hasVisits = (month: string) => (visits.get(month) ?? 0) > 0
        let spent = 0
        let reads = 0
        for (const [index, month] of todo.entries()) {
          const ahead = todo.slice(index).filter(hasVisits).length
          setScan({ month, done: all.length - todo.length + index, total: all.length, leftMs: reads > 0 ? (spent / reads) * ahead : null })
          let state: AuditMonthState = 'done'
          if (!hasVisits(month)) state = 'empty'
          else {
            const from = Date.now()
            const visible = visibleOf(month, day)
            try {
              const stream = still(await ask.month(readRange(visible)))
              await mine.month(month, visible, stream, options)
              ranWith.current.set(month, ids)
            } catch (error) {
              // 그 달 자료만 틀렸으면 다음 달로 간다
              if (codeOf(error) !== 'E-CLAIM-PARTIAL') throw error
              state = 'failed'
            }
            spent += Date.now() - from
            reads++
          }
          still(null)
          if (state !== 'done') still(await mine.mark(month, state))
          // 못 읽은 달은 걸렸는지 모르니 표시를 그대로 둔다
          if (state !== 'failed') await dropMarks(mine, month, still)
          keepSeen(new Map(now.current.seen).set(month, state))
          setSeenAt(Date.now())
          await refresh()
          still(null)
        }
      })
    } catch (error) {
      // 멈췄거나 Worker가 죽은 것(lose()가 알렸다)은 여기서 알리지 않는다
      if (!signal.aborted) tell(codeOf(error))
    } finally {
      if (lane.current === stopper) stop()
    }
  }

  // ── 표시 · 엑셀 ──
  const mark = (key: string, next: AuditMark) =>
    setMarks((before) => {
      const after = new Map(before)
      if (before.get(key) === next) after.delete(key)
      else after.set(key, next)
      return after
    })
  const read = months.filter((month) => seen.has(month))
  const view = read.length > 0 ? result : null
  async function excel(what: 'risk' | 'wrong' | 'drug') {
    const mine = client.current
    if (!mine || !view || saving) return
    setSaving(true)
    setExcelCode(null)
    try {
      const bytes = await mine.excel(what === 'drug' ? { what, months: compareOf(view, today).months, inputs: [...inputs] } : { what, months: read, marks: [...marks], own: items })
      saveFile(bytes, `${EXCEL_NAME[what]}-${todayInKorea()}.xlsx`)
    } catch (error) {
      // Worker가 죽었으면 lose()가 이미 알렸다
      if (client.current === mine) setExcelCode(codeOf(error))
    } finally {
      setSaving(false)
    }
  }

  // ── 산 약 ──
  async function send(files: readonly { file: File; pick: PurchasePick | null }[]) {
    const mine = client.current
    if (!mine || busy) return
    setBusy(true)
    for (const { file, pick } of files) {
      const { name } = file
      try {
        const answer = await mine.purchase(file, pick)
        if (client.current !== mine) break
        if (answer.state === 'pick') setAsks((before) => [...before, { name, file, result: answer }])
        else setNotes((before) => [...before, { name, ...answer }])
      } catch (error) {
        if (client.current !== mine) break
        setNotes((before) => [...before, { name, state: 'bad', code: codeOf(error) }])
      }
    }
    setBusy(false)
    await refreshNow()
  }
  const addFiles = (files: File[]) => {
    setNotes([])
    void send(files.map((file) => ({ file, pick: null })))
  }
  const asking = asks[0]
  const skip = () => setAsks((before) => before.slice(1))
  const choose = (pick: PurchasePick) => {
    if (!asking || busy) return
    skip()
    void send([{ file: asking.file, pick }])
  }
  async function clearFiles() {
    const mine = client.current
    setNotes([])
    setAsks([])
    try {
      await mine?.clearPurchase()
    } catch (error) {
      if (client.current === mine) tell(codeOf(error))
    }
    await refreshNow()
  }

  const rxNames = async () => {
    if (now.current.seen.size === 0) return {}
    return (await client.current?.names().catch(() => null)) ?? {}
  }

  return {
    today,
    period,
    setPeriod,
    months,
    left: leftOf(months, seen),
    scan,
    start: () => void start(),
    stop,
    view,
    purchase: result?.purchase ?? null,
    seenAt,
    basic,
    readOnly,
    code,
    lost,
    marks,
    mark,
    dropped,
    excel: (what) => void excel(what),
    saving,
    excelCode,
    inputs,
    setInput: (key, input) => setInputs((before) => new Map(before).set(key, input)),
    upload: { busy, notes, ask: asking ? { name: asking.name, result: asking.result } : null },
    addFiles,
    choose,
    skip,
    clearFiles: () => void clearFiles(),
    rxNames,
  }
}
