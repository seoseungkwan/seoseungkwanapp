import { errorInfo } from '@/lib/errors'
import type { BoardPeriod, BoardPeriodKey, BoardTemplate, GroupPicks, ItemId } from '@/types/statsBoard'
import { collectAll, type BoardData, type BoardSources } from '../collect'
import { boardCss, exportCss, type FontLoader } from './css'
import { buildHtml, byteLength, KEEP_CODES, MAX_BYTES, trimCodes, type ExportPayload } from './html'

// [HTML로 받기](spec stats-board AC-10022.1 · AC-10022.2 · AC-10024.1, design.md §9 받기 (1)~(5) · 위험 7).
// (1) 화면(TASK-21)이 setExportSource로 준 저장본 기간마다 BoardSources → collectAll → 합계(BoardData)만 담는다(같은 범위는 하나, 15개까지, 보고 기간은 늘 남김)
// (2) 같은 출처 '/board-viewer.js'(빌드 때 scripts/build-board-viewer.mjs가 만듦) 글 (3) css.ts 스타일 글(글꼴은 data:) (4) html.ts 한 장 (5) Blob으로 받기.
// 5MB를 넘으면 코드 나눔을 상위 30코드로 줄이고 알림에 덧붙인다. 그래도 넘으면 글꼴을 뺀다. 돌려주는 글이 알림이다(받지 못하면 오류 번호 글)
// 받는 때의 원장님 체크 칸 뺀 목록(args.skip)은 파일 자료 skip에 싣는다(AC-10044.7).
// 받는 때의 원장님 탭 묶음 고르기(args.picks)는 파일에 담는 기간들의 처방 묶음 이름에 있는 이름만 파일 자료 picks에 싣는다(AC-10053.15 — filePicks)

/**
 * skip = 받는 때 원장님 체크 칸에서 뺀 원장님 이름(REQ-10044 AC-10044.7, 없으면 빈 목록),
 * picks = 받는 때 원장님 탭 묶음 고르기에서 고른 묶음(REQ-10053 AC-10053.15, 없으면 빈 객체)
 */
export type DownloadArgs = { fileName: string; template: BoardTemplate; period: BoardPeriod; skip?: readonly string[]; picks?: GroupPicks }
/** 담을 기간들: 저장본 열쇠마다(이 기기에서 불러온 기간 · 직접 고른 보고 기간이 있으면 그것도) BoardSources. codeNames = 대문자 코드 → 이름 */
export type ExportSet = { periods: readonly BoardSources[]; codeNames?: Readonly<Record<string, string>> }
export type ExportSource = () => Promise<ExportSet>
export type DownloadEnv = {
  doc: Document
  fetchText: (url: string) => Promise<string>
  loadFont: FontLoader
  save: (html: string, fileName: string) => void
  maxBytes: number
}

export const VIEWER_URL = '/board-viewer.js'
export const MAX_PERIODS = 15
export const TRIM_NOTE = '코드가 많아 상위 30개만 담았어요'

let source: ExportSource | null = null

/** 화면이 담을 기간을 주는 함수를 건다(null이면 뗀다) */
export function setExportSource(next: ExportSource | null): void {
  source = next
}

function readFailed(): string {
  const info = errorInfo('E-STATS-READ-FAILED')
  return `${info.what} · ${info.fix} · 오류 번호 E-STATS-READ-FAILED`
}

const sameRange = (a: BoardPeriod, b: BoardPeriod) => a.range.from === b.range.from && a.range.to === b.range.to
const isMonth = (period: BoardPeriod) => period.key === 'this' || period.key === 'last' || period.key.startsWith('m')

/** 같은 범위는 하나(보고 기간 열쇠가 이김), 15개까지(보고 기간 · 최근 · 누적 · 직접 먼저, 그다음 새 달부터), 처음 열 기간 */
function pickPeriods(datas: readonly BoardData[], report: BoardPeriod): { list: BoardData[]; start: BoardPeriodKey } {
  const list: BoardData[] = []
  for (const one of datas) {
    const at = list.findIndex((kept) => sameRange(kept.period, one.period))
    if (at < 0) list.push(one)
    else if (one.period.key === report.key && list[at]!.period.key !== report.key) list[at] = one
  }
  let startAt = list.findIndex((one) => one.period.key === report.key)
  if (startAt < 0) startAt = list.findIndex((one) => sameRange(one.period, report))
  if (startAt < 0) startAt = 0
  const start = list[startAt]!
  if (list.length <= MAX_PERIODS) return { list, start: start.period.key }
  const months = list.filter((one) => one !== start && isMonth(one.period)).sort((a, b) => (a.period.range.from < b.period.range.from ? 1 : -1))
  const firsts = list.filter((one) => one !== start && !isMonth(one.period))
  const keep = new Set([start, ...firsts, ...months].slice(0, MAX_PERIODS))
  return { list: list.filter((one) => keep.has(one)), start: start.period.key }
}

/**
 * 파일에 실을 고른 묶음: 카드마다 받은 이름 가운데 담는 기간들의 처방 묶음 이름(clinic.groups[].name)에 있는 이름만 받은 차례로(새 배열),
 * 남은 이름이 없는 카드 칸은 뺀다(새 객체 — 그 의원에 없는 묶음 이름은 파일에서 빠짐, 원장님 체크 skip처럼 필요한 것만)
 */
export function filePicks(picks: GroupPicks | undefined, list: readonly BoardData[]): Record<ItemId, string[]> {
  const names = new Set(list.flatMap((one) => one.clinic.groups.map((group) => group.name)))
  const out: Record<ItemId, string[]> = {}
  for (const [card, chosen] of Object.entries(picks ?? {})) {
    const kept = (chosen ?? []).filter((name) => names.has(name))
    if (kept.length > 0) out[card] = kept
  }
  return out
}

async function safeCss(doc: Document, load: FontLoader, fonts: boolean): Promise<string> {
  try {
    return await exportCss(doc, load, { fonts })
  } catch {
    return boardCss('')
  }
}

export async function downloadHtml(args: DownloadArgs, env: DownloadEnv = browserEnv()): Promise<string | null> {
  const failed = readFailed()
  if (source === null) return failed
  let set: ExportSet
  try {
    set = await source()
  } catch {
    return failed
  }
  const datas = set.periods.flatMap((src) => {
    try {
      return [collectAll(src)]
    } catch {
      return []
    }
  })
  if (datas.length === 0) return failed
  const { list, start } = pickPeriods(datas, args.period)

  let script: string
  try {
    script = await env.fetchText(VIEWER_URL)
  } catch {
    return failed
  }
  if (script.trim() === '') return failed

  const opened = list.find((one) => one.period.key === start) ?? list[0]!
  const title = [opened.clinic.name, args.template.name].filter((part) => part.trim() !== '').join(' ')
  const rootClass = env.doc.documentElement.className
  const payload: ExportPayload = {
    v: 1,
    template: { id: args.template.id, name: args.template.name, items: [...args.template.items] },
    start,
    periods: list,
    codeNames: Object.fromEntries(Object.entries(set.codeNames ?? {}).map(([code, name]) => [code.toUpperCase(), name])),
    keep: null,
    skip: [...(args.skip ?? [])],
    picks: filePicks(args.picks, list),
  }

  let css = await safeCss(env.doc, env.loadFont, true)
  let html = buildHtml({ title, css, script, payload, rootClass })
  let trimmed = false
  if (byteLength(html) > env.maxBytes) {
    const cut = trimCodes(list, KEEP_CODES)
    let next = payload
    if (cut.trimmed && cut.keep !== null) {
      trimmed = true
      const keep = new Set(cut.keep)
      next = { ...payload, periods: cut.periods, keep: cut.keep, codeNames: Object.fromEntries(Object.entries(payload.codeNames).filter(([code]) => keep.has(code))) }
      html = buildHtml({ title, css, script, payload: next, rootClass })
    }
    if (byteLength(html) > env.maxBytes) {
      css = await safeCss(env.doc, env.loadFont, false)
      html = buildHtml({ title, css, script, payload: next, rootClass })
    }
  }
  env.save(html, args.fileName)
  return trimmed ? `${args.fileName} 파일을 받았어요 · ${TRIM_NOTE}` : `${args.fileName} 파일을 받았어요`
}

/** Blob 주소를 a[download]로 눌러 받고, 다음 차례에 주소를 돌려놓는다 */
export function saveFile(html: string, fileName: string, doc: Document): void {
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }))
  const link = doc.createElement('a')
  link.href = url
  link.download = fileName
  link.rel = 'noopener'
  link.style.display = 'none'
  doc.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

function readDataUrl(blob: Blob): Promise<string | null> {
  return new Promise((done) => {
    const reader = new FileReader()
    reader.onload = () => done(typeof reader.result === 'string' ? reader.result : null)
    reader.onerror = () => done(null)
    reader.readAsDataURL(blob)
  })
}

function browserEnv(): DownloadEnv {
  return {
    doc: document,
    // 같은 출처 파일만 읽는다(보기 꾸러미 · 글꼴). 자료는 보내지 않는다
    fetchText: async (url) => {
      const res = await fetch(url, { cache: 'no-store', credentials: 'same-origin' })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return res.text()
    },
    loadFont: async (url) => {
      try {
        const res = await fetch(url, { credentials: 'same-origin' })
        return res.ok ? await readDataUrl(await res.blob()) : null
      } catch {
        return null
      }
    },
    save: (html, fileName) => saveFile(html, fileName, document),
    maxBytes: MAX_BYTES,
  }
}
