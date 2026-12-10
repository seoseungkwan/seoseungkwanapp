import { diffDays, isYmd } from '@/lib/analytics/dates'
import { REGION, reEsc, regionOf } from '@/lib/precheck/memo/chart'
import type { DxLine, History } from '@/types/precheck'

// 빈칸 단추 재료(specs/claim-memo-tune design.md 6-3, REQ-9411·REQ-9412) [환자 자료 구역]. 순수 함수만 있다: 메모 글·차트 줄·불러온 12개월 이력(claim.month history)을 받아
// 단추 글과 꼬리표 글을 준다. 메모 글은 바꾸지 않고(단추를 눌러야 바뀐다, AC-9411.4), 지난 메모 글은 꼬리표(날짜)로만 화면에 간다(AC-9410.6). 부르는 곳은 jobs.ts holeChoicesOf다

/** 지난 메모를 찾는 날 수([부위 확인]·[회차 확인], AC-9411.1·AC-9412.1) */
export const PREV_MEMO_DAYS = 60
const ROUND_MAX = 5
const LEVEL_MAX = 5
/** 연골주사 줄 낱말(엔진 CARTILAGE_SITE_WORD의 바탕과 같음). 병원 연골주사 약 이름은 terms로 더한다 */
/** 연골주사 말. 효소 히알루로니다제는 빼고(memo-auto AC-10720.4) */
const CARTILAGE_WORD = /아라간|히알(?!루?로니다제|우로니다제)|하이알(?!루?로니다제)|hyal(?!uronidase)|연골\s*주사|\bIA\b|관절강|관절내/i
const ROUND = /(\d+)\s*회차/
/** 차트의 레벨: 척추 글자(C·T·L·S, 앞에 영문·숫자 없음) + 숫자들. 이음표·물결 뒤에는 척추 글자가 다시 올 수 있다(L5-S1), 쉼표·빗금 뒤는 숫자만(그 뒤 척추 글자는 새 레벨) */
const LEVEL = /(?<![A-Za-z0-9])([CTLS])[ \t-]*(\d+(?:[ \t]*(?:[,/][ \t]*|[~-][ \t]*(?:[CTLS][ \t]*)?)\d+)*)(?!\d)/gi

const mmdd = (date: string) => date.slice(5, 10)
const unique = <T>(list: readonly T[]) => [...new Set(list)]

/**
 * 같은 환자의 지난 비트 메모(AC-9411.1): 이번 날보다 앞이고 days일 안이며 메모가 있는 가장 가까운 날 하나. code를 주면 그날 처방에 그 코드가 있는 날만(대소문자 무시).
 * 없으면 null. 불러온 이력만 본다
 */
export function prevMemoOf(history: History, chart: string, date: string, days: number, code?: string): { date: string; memo: string } | null {
  const rows = history.get(chart)
  if (!rows || !isYmd(date)) return null
  const want = code?.trim().toUpperCase()
  let best: string | null = null
  for (const [day, row] of rows) {
    if (!isYmd(day) || day >= date || !row.memo.trim() || diffDays(day, date) > days) continue
    if (want && !row.codes.some((item) => item.trim().toUpperCase() === want)) continue
    if (best === null || day > best) best = day
  }
  return best === null ? null : { date: best, memo: rows.get(best)!.memo }
}

/** 주상병(m 참) 이름의 부위 키, 나온 차례·겹침 없이(AC-9411.1). 부·배제 상병은 보지 않는다 */
export function mainRegions(dx: readonly DxLine[]): string[] {
  return unique(dx.filter((line) => line.m === true).flatMap((line) => regionOf(line.n) ?? []))
}

/** 이름이 든 줄인가: 영문·숫자로 시작·끝나는 이름은 낱말로만 찾는다(MIA의 IA를 잡지 않게) */
function named(line: string, name: string): boolean {
  const head = /^[A-Za-z0-9]/.test(name) ? '(?<![A-Za-z0-9])' : ''
  const tail = /[A-Za-z0-9]$/.test(name) ? '(?![A-Za-z0-9])' : ''
  return new RegExp(`${head}${reEsc(name)}${tail}`, 'i').test(line)
}

/** 지난 메모에서 그 처방 이름(names)이 든 줄의 부위 키(AC-9411.1 '그 시술 줄 부위'). 부위 표의 차례, 겹침 없이 */
export function memoLineRegions(memo: string, names: readonly string[]): string[] {
  const wanted = names.map((name) => name.trim()).filter(Boolean)
  const lines = memo.split(/\r?\n/).filter((line) => wanted.some((name) => named(line, name)))
  return unique(lines.flatMap((line) => REGION.filter(([, , re]) => re.test(line)).map(([key]) => key)))
}

export type SiteHoleInput = {
  /** 엔진 siteChoices의 그 줄 후보 글(지금 차례) */
  choices: readonly string[]
  /** 그 줄 처방 코드(부르는 곳이 지난 메모·받는 부위를 찾는 데 쓴다) */
  code?: string
  /** 주상병 부위 키(mainRegions) */
  main: readonly string[]
  /** 같은 처방 코드의 60일 안 지난 메모: 날짜와 그 시술 줄 부위 키 */
  prev: { date: string; regions: readonly string[] } | null
  /** 부위 키 → 단추 글(병원 부위 표기) */
  siteName(key: string): string
  /** 그 처방이 받는 부위 키(KK090·KK062 = 관절·손·발). null이면 가리지 않는다 */
  only: readonly string[] | null
}

/**
 * [부위 확인] 단추(AC-9411.1~AC-9411.3): (1) 주상병 부위와 같은 후보 (2) 지난 메모 그 시술 줄 부위와 같은 후보 (3) 나머지, 묶음 안은 지금 차례.
 * 꼬리표는 '주상병'·'지난 메모(MM-DD)', 둘 다면 ' · '로 잇는다. 후보가 없던 빈칸은 받는 부위 안의 첫 주상병 부위 하나(꼬리표 '주상병'), 그것도 없으면 빈 목록([직접 쓰기]뿐)
 */
export function siteHoleChoices(input: SiteHoleInput): { choices: string[]; hints: (string | null)[] } {
  const { main, prev } = input
  if (!input.choices.length) {
    const key = main.find((rg) => !input.only || input.only.includes(rg))
    return key ? { choices: [input.siteName(key)], hints: ['주상병'] } : { choices: [], hints: [] }
  }
  const prevHint = prev ? `지난 메모(${mmdd(prev.date)})` : null
  const rows = input.choices.map((choice) => {
    const key = regionOf(choice)
    const isMain = key !== null && main.includes(key)
    const isPrev = key !== null && !!prev && prev.regions.includes(key)
    const hint = [isMain ? '주상병' : null, isPrev ? prevHint : null].filter((part): part is string => !!part).join(' · ') || null
    return { choice, rank: isMain ? 0 : isPrev ? 1 : 2, hint }
  })
  const sorted = [0, 1, 2].flatMap((rank) => rows.filter((row) => row.rank === rank))
  return { choices: sorted.map((row) => row.choice), hints: sorted.map((row) => row.hint) }
}

/** 지난 메모의 연골주사 회차(AC-9412.1): 'n회차'와 연골주사 말(또는 병원 연골주사 약 이름 terms)이 함께 든 첫 줄의 n. 없으면 null */
export function cartilageRound(memo: string, terms: readonly string[] = []): number | null {
  const own = terms.map((term) => term.trim()).filter((term) => term.length > 1)
  const word = own.length ? new RegExp([CARTILAGE_WORD.source, ...own.map(reEsc)].join('|'), 'i') : CARTILAGE_WORD
  for (const line of memo.split(/\r?\n/)) {
    const found = ROUND.exec(line)
    if (found && word.test(line)) return Number(found[1])
  }
  return null
}

/** 같은 환자 days일 안 앞 비트 메모 가운데 연골주사 회차를 읽을 수 있는 가장 가까운 날(AC-9412.1) */
export function prevRoundOf(history: History, chart: string, date: string, days: number, terms: readonly string[] = []): { date: string; round: number } | null {
  const rows = history.get(chart)
  if (!rows || !isYmd(date)) return null
  const days_ = [...rows.keys()].filter((day) => isYmd(day) && day < date && diffDays(day, date) <= days).sort().reverse()
  for (const day of days_) {
    const round = cartilageRound(rows.get(day)!.memo, terms)
    if (round !== null) return { date: day, round }
  }
  return null
}

/**
 * [회차 확인] 단추(AC-9412.1): 지난 메모 회차가 있으면 맨 앞에 다음 회차(꼬리표 '지난 메모(MM-DD) 다음'), 그 뒤 1~5회차(겹치면 한 번).
 * 단추 글은 그 빈칸에 들어갈 글이다: folded(틀이 {회차}회차라 엔진이 '[회차 확인] 회차'를 접음)면 'n회차', 아니면 'n'
 */
export function roundHoleChoices(prev: { date: string; round: number } | null, folded: boolean): { choices: string[]; hints: (string | null)[] } {
  const label = (n: number) => (folded ? `${n}회차` : String(n))
  const choices: string[] = []
  const hints: (string | null)[] = []
  if (prev && Number.isInteger(prev.round) && prev.round >= 0) {
    choices.push(label(prev.round + 1))
    hints.push(`지난 메모(${mmdd(prev.date)}) 다음`)
  }
  for (let n = 1; n <= ROUND_MAX; n++) {
    if (choices.includes(label(n))) continue
    choices.push(label(n))
    hints.push(null)
  }
  return { choices, hints }
}

/**
 * [레벨 확인] 빈칸 앞 글(그 줄 처음부터 빈칸까지)에서 틀이 이미 쓴 척추 글자(AC-9412.2). 빈칸 바로 앞이거나 그 사이가 빈칸뿐이면(`L[레벨 확인]`·`L [레벨 확인]`) 그 글자,
 * 없거나 낱말의 끝 글자(`Lt`·`MBB`)면 null(빈칸이 척추 글자까지 맡는다)
 */
export function levelHoleHead(before: string): string | null {
  return /(?<![A-Za-z0-9])([CTLS])[ \t]*$/i.exec(before)?.[1] ?? null
}

/**
 * [레벨 확인] 단추(AC-9412.2): 그날 차트 줄의 레벨(척추 글자 붙은 것)을 나온 차례로 겹침 없이 5개까지. 빈칸 자리 모양 그대로다:
 * head(빈칸 바로 앞의 척추 글자, 틀에 이미 있음)가 있으면 그 글자의 레벨만 숫자 쪽('4,5'), 없으면 척추 글자까지('L4,5'). 빈칸·쉼표 둘레 빈칸은 뺀다
 */
export function levelHoleChoices(chartLines: readonly string[], head: string | null): string[] {
  const want = head ? head.toUpperCase() : null
  const out: string[] = []
  for (const line of chartLines) {
    for (const found of line.matchAll(LEVEL)) {
      const letter = found[1].toUpperCase()
      if (want && letter !== want) continue
      const digits = found[2].replace(/[ \t]*([,/~-])[ \t]*/g, '$1').replace(/[CTLS]/gi, (spine) => spine.toUpperCase())
      const text = want ? digits : `${letter}${digits}`
      if (!out.includes(text)) out.push(text)
      if (out.length >= LEVEL_MAX) return out
    }
  }
  return out
}
