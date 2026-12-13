'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { saveFile } from '@/components/patients/saveFile'
import { todayInKorea } from '@/lib/analytics/dates'
import { BridgeError } from '@/lib/bridge/protocol'
import { isErrorCode } from '@/lib/errors'
import { toCuts } from '@/lib/precheck/sam/pairs'
import { readRuleSettings } from '@/lib/storage/claimSettings'
import { readRuleUpdates } from '@/lib/storage/ruleChanges'
import { mergeCuts, readSamSettings, saveSamSettings } from '@/lib/storage/samSettings'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { ErrorCode } from '@/types/errors'
import type { NoticePick, NoticeResult, SamChecked, SamFound, SamNeed, SamOptions, SamResult, SamSettings } from '@/types/sam'
import { createSamClient, MAX_FILES, SamError, type SamClient } from '@/workers/samClient'
import { useSamFolder } from './useSamFolder'

// SAM점검 화면의 상태(specs/sam-check design.md 2절). 파일에서 읽은 것은 Worker 메모리와 이 화면 상태에만 있고 화면을 떠나면 사라진다.
// 서버와 오가는 것은 점검 규칙 설정 읽기와 병원 설정(짝 · 깎인 처방) 읽기 · 저장뿐이다(이름 · 번호 · 진료일 없음, ADR-081)

type Rules = Pick<SamOptions, 'settings' | 'updates'>
type Loaded = { rules: Rules | null; own: SamSettings | null }
const BASIC: Rules = { settings: { off: [], on: [], grade: [] }, updates: [] }
const EMPTY: SamSettings = { pairs: [], cuts: [] }
const codeOf = (error: unknown): ErrorCode => ((error instanceof SamError || error instanceof BridgeError) && isErrorCode(error.code) ? error.code : 'E-SAM-FAILED')

async function readRules(): Promise<Rules | null> {
  try {
    const sb = supabaseBrowser()
    const [settings, updates] = await Promise.all([readRuleSettings(sb), readRuleUpdates(sb)])
    return { settings, updates }
  } catch {
    return null
  }
}
async function readOwn(): Promise<SamSettings | null> {
  try {
    return await readSamSettings(supabaseBrowser())
  } catch {
    return null
  }
}

export type Sam = ReturnType<typeof useSam>

export function useSam() {
  const client = useRef<SamClient | null>(null)
  const worker = () => (client.current ??= createSamClient())
  useEffect(() => {
    const mine = (client.current = createSamClient())
    // 떠난 뒤에 늦게 온 일은 닫힌 이 client로 가서 Worker도 도우미도 열지 못한다
    return () => mine.close()
  }, [])
  const { folder, find, ask } = useSamFolder(worker)

  // ── 설정 ──
  /** null = 아직 읽는 중이거나 못 읽음(ownCode로 가른다) */
  const [own, setOwn] = useState<SamSettings | null>(null)
  const [ownCode, setOwnCode] = useState<ErrorCode | null>(null)
  const [saving, setSaving] = useState(false)
  const latest = useRef(EMPTY)
  const reading = useRef<Promise<Loaded> | null>(null)
  const load = useCallback((again = false): Promise<Loaded> => {
    if (reading.current && !again) return reading.current
    const run = Promise.all([readRules(), readOwn()]).then(([rules, saved]) => {
      latest.current = saved ?? EMPTY
      setOwn(saved)
      setOwnCode(saved ? null : 'E-SAM-SETTINGS')
      return { rules, own: saved }
    })
    reading.current = run
    return run
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  // ── 점검 ──
  const [busy, setBusy] = useState<'check' | 'excel' | null>(null)
  const [code, setCode] = useState<ErrorCode | null>(null)
  const [result, setResult] = useState<SamResult | null>(null)
  const [bad, setBad] = useState<string[]>([])
  /** 규칙 설정이나 병원 설정을 못 읽어 기본값으로 봤다 */
  const [basic, setBasic] = useState(false)
  const [done, setDone] = useState<ReadonlySet<string>>(new Set())

  async function optionsNow(): Promise<SamOptions> {
    let { rules, own: saved } = await load()
    // 못 읽었으면 점검할 때 한 번 더 읽어 본다
    if (!rules || !saved) ({ rules, own: saved } = await load(true))
    setBasic(!rules || !saved)
    return { ...(rules ?? BASIC), sam: latest.current }
  }
  async function run(what: 'check' | 'excel', job: () => Promise<void>) {
    setBusy(what)
    setCode(null)
    try {
      await job()
    } catch (error) {
      setCode(codeOf(error))
    } finally {
      setBusy(null)
    }
  }
  /** 도우미가 찾은 목록에서 골라 점검했다: [다른 파일 고르기]가 목록으로 돌아간다 */
  const [fromFolder, setFromFolder] = useState(false)
  const show = ({ result: next, bad: skipped }: SamChecked, names: string[], found: boolean) => {
    setResult(next)
    setBad(skipped.map((index) => names[index]))
    setDone(new Set())
    setFromFolder(found)
  }
  const check = (files: File[]) =>
    run('check', async () => show(await worker().check(files, await optionsNow()), files.map((file) => file.name), false))
  const checkFound = (files: SamFound[]) =>
    run('check', async () => {
      if (files.length > MAX_FILES) throw new SamError('E-SAM-TOO-BIG')
      const options = await optionsNow()
      const checked = await ask(async (stream) => {
        const streams: string[] = []
        for (const file of files) streams.push(await stream(file.id))
        return worker().checkFound(streams, options)
      })
      if (checked) show(checked, files.map((file) => `${file.kind} 파일`), true)
    })
  const findAgain = () => {
    setCode(null)
    return find()
  }
  const backToFolder = () => {
    setResult(null)
    return findAgain()
  }
  /** 짝 · 깎인 처방이 바뀌면 올려 둔 파일로 다시 점검한다 */
  const recheck = () =>
    run('check', async () => {
      setResult((await worker().recheck(await optionsNow())).result)
    })
  const reload = async () => {
    await load(true)
    if (result) await recheck()
  }
  const excel = () => run('excel', async () => saveFile(await worker().excel(), `SAM점검-${todayInKorea()}.xlsx`))
  const toggleDone = (key: string) =>
    setDone((now) => {
      const next = new Set(now)
      if (!next.delete(key)) next.add(key)
      return next
    })

  async function save(change: (now: SamSettings) => SamSettings): Promise<boolean> {
    setSaving(true)
    try {
      const next = await saveSamSettings(supabaseBrowser(), change)
      latest.current = next
      setOwn(next)
      setOwnCode(null)
      if (result) void recheck()
      return true
    } catch {
      setOwnCode('E-SAM-SETTINGS')
      return false
    } finally {
      setSaving(false)
    }
  }

  // ── 처방별 상병 찾기 ──
  const [needs, setNeeds] = useState<{ query: string; list: SamNeed[] } | null>(null)
  const [needsCode, setNeedsCode] = useState<ErrorCode | null>(null)
  const asked = useRef(0)
  async function findNeeds(query: string) {
    const turn = ++asked.current
    setNeedsCode(null)
    try {
      const list = await worker().needs(query)
      if (turn === asked.current) setNeeds({ query, list })
    } catch (error) {
      if (turn === asked.current) setNeedsCode(codeOf(error))
    }
  }

  // ── 통보서 ──
  const [notice, setNotice] = useState<NoticeResult | null>(null)
  const [noticeCode, setNoticeCode] = useState<ErrorCode | null>(null)
  const [noticeBusy, setNoticeBusy] = useState(false)
  /** 이 통보서를 다음 점검에 넣었다 */
  const [kept, setKept] = useState(false)
  async function readNotice(file: File | null, pick: NoticePick | null) {
    setNoticeBusy(true)
    setNoticeCode(null)
    setKept(false)
    try {
      setNotice(await worker().notice(file, pick))
    } catch (error) {
      if (file) setNotice(null)
      setNoticeCode(codeOf(error))
    } finally {
      setNoticeBusy(false)
    }
  }
  async function keepNotice() {
    if (notice?.state !== 'ok') return
    const cuts = toCuts(notice.rows, todayInKorea())
    if (await save((now) => ({ ...now, cuts: mergeCuts(now.cuts, cuts) }))) setKept(true)
  }

  /** 청구 파일과 통보서를 모두 비운다. Worker를 끝내 읽은 명세서가 메모리에서 바로 사라진다 */
  const clear = () => {
    worker().reset()
    setResult(null)
    setBad([])
    setDone(new Set())
    setCode(null)
    setNotice(null)
    setNoticeCode(null)
    void find()
  }

  return { folder, find: findAgain, checkFound, fromFolder, backToFolder, own, ownCode, saving, save, reload, busy, code, result, bad, basic, done, toggleDone, check, excel, clear, needs, needsCode, findNeeds, notice, noticeCode, noticeBusy, kept, readNotice, keepNotice }
}
