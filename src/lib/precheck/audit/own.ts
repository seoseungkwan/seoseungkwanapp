import { compareYmd } from '@/lib/analytics/dates'
import type { AuditGroup } from '@/types/audit'
import type { OwnCode, OwnItem } from '@/types/auditOwn'
import type { HospitalCatalog, RxLine } from '@/types/precheck'
import { OWN_CODE, preferredCode } from '../ownDx'
import { codeFits } from '../sam/pairs'
import type { ClaimDay } from './days'

// 원장이 더한 볼 것과 차트 글 없는 날 찾기(specs/audit-own REQ-15602 · REQ-15604) [환자 자료 구역, 순수 계산]. 글자를 찾을 뿐 뜻은 읽지 않는다

export type DayHit = { ruleId: string; day: ClaimDay; detail: string }

export const BLANK_RULE = 'chart-blank'
export const BLANK: Pick<AuditGroup, 'ruleId' | 'title' | 'message' | 'basis' | 'grade' | 'kind'> = {
  ruleId: BLANK_RULE,
  title: '청구는 했는데 차트 글이 없는 날',
  message: "비트의 증상 칸에 글이 하나도 없는 날이에요. 종이 차트나 다른 칸에 적었으면 '문제 없음'으로 두세요. 앞으로는 진료한 날 바로 적고, 통보를 받은 뒤에 새로 적어 넣으면 안 돼요.",
  basis: [{ doc: '의료법', number: '제22조(진료기록부 등)' }],
  grade: '확인필요',
  kind: 'blank',
}
const NO_TEXT = '차트 글 없음'
const BLANK_CODES = 6

const squash = (text: string) => text.normalize('NFC').toLowerCase().replace(/\s/g, '')
const unique = (list: readonly string[]) => [...new Set(list)]
const codeText = (lines: readonly RxLine[]) => unique(lines.map(({ code, benefit }) => `${code}${benefit ? '' : '(비급여)'}`)).join(' · ')
const join = (...parts: (string | null)[]) => parts.filter(Boolean).join(' · ')

/** 처방 줄이 고른 코드에 맞는가: 비트 코드나 보험코드, 다섯 자리면 앞 다섯 자리 */
function matcher({ codes: rows }: HospitalCatalog) {
  const edi = new Map(rows.map(({ code, standardCode }) => [code.toUpperCase(), standardCode.toUpperCase()]))
  return (rx: readonly RxLine[], codes: readonly OwnCode[]) =>
    rx.filter((line) => {
      const bit = line.code.toUpperCase()
      return codes.some(({ code }) => codeFits(bit, code) || codeFits(edi.get(bit) ?? '', code))
    })
}

/** 그날이 조건에 맞으면 걸린 까닭, 아니면 null. codes = 그날 든 처방 글 */
function reasonOf(item: OwnItem, day: ClaimDay, codes: string, find: ReturnType<typeof matcher>): string | null {
  const { kind, more, dx, words } = item
  const blank = day.text === null ? NO_TEXT : null
  if (kind === 'code') return join(codes, blank)
  if (kind === 'pair' || kind === 'without') {
    const others = find(day.rx, more)
    if (kind === 'pair') return others.length > 0 ? join(`${codes} + ${codeText(others)}`, blank) : null
    return others.length > 0 ? null : join(codes, `${more.map(({ code, name }) => name || code).join(' · ')} 없음`, blank)
  }
  if (kind === 'dx') {
    if (day.dx?.some((code) => dx.some((prefix) => code.startsWith(prefix.code)))) return null
    return join(codes, day.dx === null ? '상병을 못 찾음' : day.dx.length > 0 ? `지금 상병 ${day.dx.join(' · ')}` : '상병 없음', blank)
  }
  if (day.text === null) return join(codes, blank)
  const text = squash(day.text)
  return words.some((word) => text.includes(squash(word))) ? null : join(codes, `차트에 ${words.map((word) => `'${word}'`).join(' · ')} 없음`)
}

/** 한 사람의 그 달에 N번을 처음 넘은 날. 하루에 여러 줄이어도 한 번이다 */
function overs(item: OwnItem, claimed: readonly { day: ClaimDay; codes: string }[]): DayHit[] {
  const charts = new Map<string, { day: ClaimDay; codes: string }[]>()
  for (const one of claimed) charts.set(one.day.chart, [...(charts.get(one.day.chart) ?? []), one])
  return [...charts.values()].flatMap((list) => {
    if (list.length <= item.max) return []
    const sorted = [...list].sort((a, b) => compareYmd(a.day.date, b.day.date))
    const { day } = sorted[item.max]
    const dates = sorted.map((one) => Number(one.day.date.slice(8))).join(' · ')
    return [{ ruleId: item.id, day, detail: `${unique(sorted.map(({ codes }) => codes)).join(' · ')} · ${Number(day.date.slice(5, 7))}월에 ${list.length}번(${dates}일)` }]
  })
}

/** days는 한 달 안의 날이다('한 달에 N번'을 여기서 센다) */
export function ownHits(days: readonly ClaimDay[], items: readonly OwnItem[], catalog: HospitalCatalog): DayHit[] {
  const find = matcher(catalog)
  return items.flatMap((item) => {
    const claimed = days.flatMap((day) => {
      const lines = find(day.rx, item.codes)
      return lines.length > 0 ? [{ day, codes: codeText(lines) }] : []
    })
    if (item.kind === 'many') return overs(item, claimed)
    return claimed.flatMap(({ day, codes }) => {
      const detail = reasonOf(item, day, codes, find)
      return detail === null ? [] : [{ ruleId: item.id, day, detail }]
    })
  })
}

/** 급여 처방이 있는데 차트 글이 하나도 없는 날 */
export function blankHits(days: readonly ClaimDay[]): DayHit[] {
  return days.flatMap((day) => {
    const codes = day.text === null ? unique(day.rx.filter(({ benefit }) => benefit).map(({ code }) => code)) : []
    if (codes.length === 0) return []
    const rest = codes.length - BLANK_CODES
    return [{ ruleId: BLANK_RULE, day, detail: `처방 ${codes.slice(0, BLANK_CODES).join(' · ')}${rest > 0 ? ` 외 ${rest}개` : ''}` }]
  })
}

/** 처방 찾는 칸에 쓸 이름: 보험코드(없으면 비트 코드) → 이름. 지금 쓰는 처방의 이름이 먼저다 */
export function rxNames({ codes }: HospitalCatalog): Record<string, string> {
  const names = new Map<string, string>()
  for (const { code, name, standardCode } of [...codes].sort((a, b) => Number(b.active) - Number(a.active))) {
    const key = preferredCode({ code: code.toUpperCase(), edi: standardCode.toUpperCase() })
    if (name.trim() && OWN_CODE.test(key) && !names.has(key)) names.set(key, name.trim())
  }
  return Object.fromEntries(names)
}
