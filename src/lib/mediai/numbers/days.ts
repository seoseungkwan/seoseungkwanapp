import { addDays, addMonths, addMonthsToDay, diffDays, isMonth, isYmd, monthOf, monthRange, weekdayOf, weekRange, weekStartOf } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'

// 질문에서 날짜 말을 찾아 기간 하나로 읽는다(spec mediai-numbers AC-13401.2 · AC-13401.3, design.md 3절). 날짜 셈은 lib/analytics/dates.ts만 쓴다.
// 찾은 말은 같은 길이의 '|'로 가려 돌려준다 → 남은 글을 read.ts가 읽는다. 애매한 때(한 달 전 · 이번 금요일 · 요즘)는 날짜로 읽지 않는다

/** 없는 날짜 · 아직 오지 않은 날 · 1년을 넘음 · 기간이 둘 이상 */
export type DayProblem = 'bad' | 'future' | 'long' | 'many'
/** '최근 7일' · '최근 세 달'로 적은 길이. 날짜만으로는 '최근 한 달'과 같은 날들을 직접 적은 것을 가를 수 없어 함께 돌려준다 */
export type Recent = { n: number; unit: 'day' | 'week' | 'month' | 'year' }

const MAX_DAYS = 366
const hide = (text: string, at: number, end: number) => text.slice(0, at) + '|'.repeat(end - at) + text.slice(end)
/** 찾은 말을 가린다 */
export const hideAll = (text: string, words: RegExp) => text.replace(words, (word) => '|'.repeat(word.length))

/** 글에서 찾은 날짜 말 하나. from은 '~부터' 뒤에 온 말을 읽을 때 앞 말의 첫날이다. null = 없는 날짜. weekday = 요일로 적음, recent = '최근 N…'으로 적음 */
type Unit = { at: number; end: number; weekday?: boolean; recent?: Recent; read(from?: string): DateRange | null }

const one = (day: string): DateRange => ({ from: day, to: day })
const two = (n: number) => String(n).padStart(2, '0')
const fullYear = (text: string) => (text.length === 2 ? 2000 + Number(text) : Number(text))

/** 월요일 1 ~ 일요일 7(weekdayOf와 같다) */
const numberOf = (weekday: string) => '월화수목금토일'.indexOf(weekday) + 1

/** 해 · 달 · 날 가운데 적은 것만으로 읽는다. 해가 없으면 오늘이거나 지난 가장 가까운 해(from이 있으면 그 뒤 가장 가까운 때) */
function calendar(today: string, year: number | null, month: number | null, day: number | null, from?: string): DateRange | null {
  if (month === null) {
    if (day === null) return { from: `${year}-01-01`, to: `${year}-12-31` }
    return year === null ? nearDay(today, day, from) : null
  }
  const near = from ?? today
  let y = year ?? Number(near.slice(0, 4))
  const text = () => `${y}-${two(month)}${day === null ? '' : `-${two(day)}`}`
  if (year === null && from !== undefined && two(month) < from.slice(5, 7)) y += 1
  if (year === null && from === undefined && text() > today.slice(0, text().length)) y -= 1
  if (day === null) return isMonth(text()) ? monthRange(text()) : null
  return isYmd(text()) ? one(text()) : null
}

/** 달 없이 적은 '3일': 오늘이거나 지난 가장 가까운 3일(from이 있으면 그 뒤 가장 가까운 3일). 그 날이 없는 달은 건너뛴다 */
function nearDay(today: string, day: number, from?: string): DateRange | null {
  for (let i = 0; i < 12; i++) {
    const ymd = `${addMonths(monthOf(from ?? today), from === undefined ? -i : i)}-${two(day)}`
    if (isYmd(ymd) && (from === undefined ? ymd <= today : ymd >= from)) return one(ymd)
  }
  return null
}

const YEAR = String.raw`(?:(?<y>(?:19|20)?\d{2})\s?년도?|(?<ry>재작년|작년|지난\s?해|올\s?해|금년|내년))`
const MONTH = String.raw`(?:(?<last>지난\s?)?(?<m>\d{1,2})\s?월달?|(?<rm>(?:지지난|저저번|지난|저번|이번|다음)\s?달|이달|금월|전월))`
// 90일(초진)은 날짜가 아니다. 3일치 · 3일 안에 · 3일째도 아니다
const DAY = String.raw`(?<d>(?!90)\d{1,2})\s?일`
const SPAN_WORD = /^\s?(?:간|동안|치|분(?![가-힣])|째|차|이내|내(?!원)|안|마다|정도|평균|씩|뒤|후|전(?!체|부)|연속|이상|만에)/
const YEARS: Record<string, number> = { 재작년: -2, 작년: -1, 지난해: -1, 올해: 0, 금년: 0, 내년: 1 }
const BEFORE: [RegExp, number][] = [
  [/^(?:지지난|저저번)/, -2],
  [/^(?:지난|저번|전)/, -1],
  [/^다음/, 1],
]
const beforeOf = (word: string) => BEFORE.find(([head]) => head.test(word))?.[1] ?? 0
const COUNT: Record<string, number> = { 일: 1, 한: 1, 두: 2, 이: 2, 세: 3, 석: 3, 삼: 3, 네: 4, 넉: 4 }
const AGO: [RegExp, number][] = [
  [/그끄저께|그끄제|그그저께|사흘\s?전(?!체|부(?!터))/g, 3],
  [/엊그저께|엊그제|그저께|그제|이틀\s?전(?!체|부(?!터))/g, 2],
  [/어제|어저께|하루\s?전(?!체|부(?!터))/g, 1],
  [/오늘|금일/g, 0],
  [/내일/g, -1],
  [/모레/g, -2],
]

/** 날짜 말을 모두 찾는다. 먼저 찾은 말은 가려 두 번 읽지 않는다 */
function unitsOf(question: string, today: string): Unit[] {
  const units: Unit[] = []
  let text = question
  const find = (words: RegExp, toRead: (m: RegExpExecArray) => Unit['read'] | null, toRecent?: (m: RegExpExecArray) => Recent | undefined) => {
    for (const m of text.matchAll(words)) {
      const read = m[0] === '' ? null : toRead(m)
      if (read === null) continue
      units.push({ at: m.index, end: m.index + m[0].length, recent: toRecent?.(m), read })
      text = hide(text, m.index, m.index + m[0].length)
    }
  }

  find(/(?<![\d./-])((?:20)?\d{2})\s?([-./])\s?(\d{1,2})\s?\2\s?(\d{1,2})(?!\d)\.?/g, (m) => () => calendar(today, fullYear(m[1]!), Number(m[3]), Number(m[4])))
  find(/(?<![\d./-])(?:(\d{1,2})\/(\d{1,2})|(1[0-2]|0?[1-9])\.(3[01]|[12]\d|0?[1-9]))(?![\d./])/g, (m) => (from) => calendar(today, null, Number(m[1] ?? m[3]), Number(m[2] ?? m[4]), from))
  // 최근 7일: 어제까지. '지난 7일'은 지난 7일날일 수도 있어 '7일간'일 때만 읽는다
  const lengthOf = (m: RegExpExecArray): Recent => ({ n: COUNT[m[2]!] ?? Number(m[2]), unit: m[3] === '일' ? 'day' : m[3]!.startsWith('주') ? 'week' : m[3] === '년' ? 'year' : 'month' })
  find(
    /(최근|지난)\s?(\d{1,3}|일|한|두|세)\s?(일|주일?|달|개월|년)(\s?(?:간|동안))?/g,
    (m) => {
      if (m[1] === '지난' && m[3] === '일' && m[4] === undefined) return null
      const { n, unit } = lengthOf(m)
      const from = unit === 'day' ? addDays(today, -n) : unit === 'week' ? addDays(today, -7 * n) : addMonthsToDay(today, unit === 'year' ? -12 * n : -n)
      return () => ({ from, to: addDays(today, -1) })
    },
    (m) => (m[1] === '최근' ? lengthOf(m) : undefined),
  )
  // '12월 3일 전'은 3일 전이 아니다
  find(/(?<!\d|월\s?)(\d{1,3})\s?일\s?전(?!체|부(?!터))/g, (m) => () => one(addDays(today, -Number(m[1]))))
  // 2주 전 · 두 달 전 · 2년 전은 그 주 · 그달 · 그해다. 하나(한 달 전)이거나 '2주 전부터'면 하루인지 기간인지 모른다
  find(/(?:(?<!\d)(\d{1,2})|(?<![가-힣])([한두세석네넉이삼]))\s?(주일?|달|개월|년)\s?전(?!체|부|\s?까지|\s?에서)/g, (m) => {
    const n = Number(m[1] ?? COUNT[m[2]!])
    if (n < 2) return null
    if (m[3]!.startsWith('주')) return () => weekRange(addDays(weekStartOf(today), -7 * n))
    return () => (m[3] === '년' ? calendar(today, Number(today.slice(0, 4)) - n, null, null) : monthRange(addMonths(monthOf(today), -n)))
  })
  find(/(?<!지|저)(?:지난|저번)\s?([월화수목금토일])(?:요일|욜)/g, (m) => () => one(addDays(today, -((weekdayOf(today) - numberOf(m[1]!) + 7) % 7 || 7))))
  find(new RegExp(`(?<![\\d.])(?:${YEAR}(?:의)?)?(?:\\s?${MONTH})?(?:\\s?${DAY})?`, 'g'), (m) => {
    const { y, ry, last, m: month, rm, d } = m.groups!
    const bare = y === undefined && ry === undefined && month === undefined && rm === undefined
    if (bare && (SPAN_WORD.test(text.slice(m.index + m[0].length)) || /지난\s?$/.test(text.slice(0, m.index)))) return null
    const year = y !== undefined ? fullYear(y) : ry !== undefined ? Number(today.slice(0, 4)) + YEARS[ry.replace(/\s/g, '')]! : null
    const day = d === undefined ? null : Number(d)
    if (rm !== undefined) {
      const [ryear, rmonth] = addMonths(monthOf(today), beforeOf(rm)).split('-').map(Number)
      // '작년 이번 달'은 지난해 이달이다
      return () => (year === null || beforeOf(rm) === 0 ? calendar(today, year ?? ryear!, rmonth!, day) : null)
    }
    // 12월에 '지난 12월'은 지난해 12월이다
    const lastYear = last !== undefined && year === null && day === null && Number(month) === Number(today.slice(5, 7))
    return (from) => calendar(today, lastYear ? Number(today.slice(0, 4)) - 1 : year, month === undefined ? null : Number(month), day, from)
  })
  find(/(?:지지난|저저번|지난|저번|이번|다음)\s?주(?!\s?말|사|차|기|소|치)|(?<![가-힣])금주/g, (m) => () => weekRange(addDays(weekStartOf(today), 7 * beforeOf(m[0]))))
  for (const [words, ago] of AGO) find(words, () => () => one(addDays(today, -ago)))
  return units.sort((a, b) => a.at - b.at)
}

const WEEKDAY = /^\s?(?:([월화수목금토일])(?:요일|욜|(?=\s?(?:부터|에서|[~-])\s?[월화수목금토일](?:요일|욜|\s?까지|[^가-힣]|$)))|\(\s?([월화수목금토일])(?:요일)?\s?\))/
/** 요일로 적은 하루 뒤의 '부터 수요일까지' · '~금' */
const TO_WEEKDAY = /^\s?(?:부터\s?[~-]?|에서|[~-])\s?([월화수목금토일])(?:요일|욜|(?=\s?까지|[^가-힣]|$))(?:\s?까지)?/
/** 날짜 말 뒤에 붙은 요일: 주면 그 요일을 고르고, 하루면 맞는지 본다. 달 · 해의 요일(12월 토요일)은 읽지 않는다 */
function withWeekday(unit: Unit, text: string): Unit {
  const m = WEEKDAY.exec(text.slice(unit.end))
  const span = unit.read()
  if (m === null || span === null) return unit
  const n = numberOf((m[1] ?? m[2])!)
  const end = unit.end + m[0].length
  if (span.from === span.to) return { ...unit, end, weekday: true, read: (from) => (weekdayOf(unit.read(from)?.from ?? span.from) === n ? unit.read(from) : null) }
  return /주일?(?:\s?전)?$/.test(text.slice(unit.at, unit.end)) && weekdayOf(span.from) === 1 ? { ...unit, end, weekday: true, read: () => one(addDays(span.from, n - 1)) } : unit
}

const WHOLE = String.raw`(?:\s?(?:동안|내내)|간|치(?!료))?`
const DAY_LONG = /^\s?하루(?!\s?평균)(?:\s?(?:동안|종일|내내)|치(?!료))?/
const WEEK_LONG = new RegExp(String.raw`^\s?(?:한\s?주(?!사)|[1일]\s?주일?(?!사))${WHOLE}`)
const MONTH_LONG = new RegExp(String.raw`^\s?(?:한\s?달|[1일한]\s?개월)${WHOLE}`)
const YEAR_LONG = new RegExp(String.raw`^\s?(?:한\s?해|[1일]\s?년)${WHOLE}`)
const LONG = /^\s?(?:동안|내내|(?:간|치|분)(?![가-힣]))/
const PART = /^\s?(?:치|분)(?![가-힣])/
/** 날짜 말의 길이를 되풀이한 말까지 그 말이다(작년 한 해 동안 · 지난달 한 달간 · 어제 하루). 길이가 다르면 아니다 */
function withLength(unit: Unit, text: string): Unit {
  const span = unit.read()
  if (span === null) return unit
  const days = diffDays(span.from, span.to) + 1
  const same = days === 1 ? DAY_LONG : days === 7 ? WEEK_LONG : days >= 28 && days <= 31 ? MONTH_LONG : days === 365 || days === 366 ? YEAR_LONG : null
  const after = text.slice(unit.end)
  const m = same?.exec(after) ?? (days > 1 ? LONG : PART).exec(after)
  return m === null ? unit : { ...unit, end: unit.end + m[0].length }
}

const JOIN = /^\s?(?:(?:부터|에서)\s?[~-]?|[~-])\s?$/
const UNTIL = /^\s?까지/
const TILL_NOW = /^\s?(?:(?:들어서?\s?)?(?:지금|현재|여태)까지|들어서?(?![오온와왔가간갔야요도]))/
// 날짜로 읽지 않는 때 말. 날짜가 따로 없을 때만 가린다(12월 토요일이면 못 알아들은 말로 남는다)
const VAGUE = /(?:일주일|[1한]\s?(?:주일?|달|개월)|[1일]\s?년)\s?전(?!체|부)|(?:(?:지지난|지난|저번|이번|다음)\s?(?:주\s?)?)?(?:[월화수목금토일](?:요일|욜)|주말|평일)|최근|요즘|요새|그동안|지난\s?\d+\s?일|(?:일주일|\d+\s?일|한\s?달|한\s?주)\s?(?:동안|간)/g

/**
 * days: 기간 하나, 답할 수 없는 까닭, 또는 null(날짜가 없음). rest: text에서 날짜 말을 같은 길이의 '|'로 가린 글.
 * recent: 날짜 말이 '최근 N…' 하나뿐일 때 그 길이('부터' · '까지'가 붙거나 다른 날짜 말이 있으면 null)
 */
export function findDays(question: string, today: string): { days: DateRange | DayProblem | null; recent: Recent | null; text: string; rest: string } {
  // '12월 1~5일' → '12월 1일~5일', '10~11월' → '10월~11월', '12/1~5' → '12/1~12/5'. 긴 줄표도 붙임표로 본다
  const text = question
    .replace(/[〜∼–—]/g, '~')
    .replace(/(?<![\d/])(\d{1,2})\s?[~-]\s?(\d{1,2})\s?(일|월)/g, '$1$3~$2$3')
    .replace(/(?<![\d/])(\d{1,2})\/(\d{1,2})\s?[~-]\s?(\d{1,2})(?![\d/.]|\s?[월일])/g, '$1/$2~$1/$3')
  const units = unitsOf(text, today).map((unit) => withLength(withWeekday(unit, text), text))
  const found: (DateRange | 'bad' | 'future')[] = []
  /** 따로 떨어져 적은 끝(이번 달 매출 어제까지) */
  const ends: (string | undefined)[] = []
  let rest = text
  for (let i = 0; i < units.length; i++) {
    const { at, end, weekday, read } = units[i]!
    const next = units[i + 1]
    const between = next === undefined ? '' : text.slice(end, next.at)
    const first = read()
    const close = (last: DateRange | null) => {
      const late = last !== null && last.to > today && monthOf(last.to) !== monthOf(today)
      found.push(first === null || last === null ? 'bad' : late ? 'future' : { from: first.from, to: last.to })
    }
    // '지난주 월요일부터 수요일까지': 첫 요일 뒤에 처음 오는 그 요일까지
    const toWeekday = weekday ? TO_WEEKDAY.exec(text.slice(end)) : null
    if (toWeekday !== null) {
      close(first && one(addDays(first.from, (numberOf(toWeekday[1]!) - weekdayOf(first.from) + 7) % 7 || 7)))
      rest = hide(rest, at, end + toWeekday[0].length)
      continue
    }
    const until = next === undefined ? null : UNTIL.exec(text.slice(next.end))
    // '1일부터 5일까지' · '이번 달 어제까지'
    if (next !== undefined && (JOIN.test(between) || (between.trim() === '' && until !== null))) {
      close(first && next.read(first.from))
      rest = hide(rest, at, next.end + (until?.[0].length ?? 0))
      i += 1
      continue
    }
    const after = text.slice(end)
    if (UNTIL.test(after)) {
      ends.push(first?.to)
      rest = hide(rest, at, end + UNTIL.exec(after)![0].length)
      continue
    }
    const since = /^\s?부터/.exec(after)?.[0].length ?? 0
    const now = TILL_NOW.exec(after.slice(since))?.[0].length ?? 0
    found.push(first === null ? 'bad' : since > 0 ? { from: first.from, to: first.from > today ? first.to : today } : first)
    rest = hide(rest, at, end + since + (since > 0 || (first !== null && first.from <= today && today <= first.to) ? now : 0))
  }

  if (found.length === 0) return { days: null, recent: null, text, rest: hideAll(rest, VAGUE) }
  const days = pick(found, today)
  const alone = units.length === 1 && typeof days !== 'string' && !/^\s?부터/.test(text.slice(units[0]!.end))
  if (ends.length === 0 || typeof days === 'string') return { days, recent: (alone && units[0]!.recent) || null, text, rest }
  // 끝만 적은 글은 언제부터인지 몰라 날짜가 아니지만(위), 기간을 함께 적었고 그 안의 날이면 거기까지다
  const [to] = ends
  return { days: ends.length === 1 && to !== undefined && days.from <= to && to <= days.to ? { from: days.from, to } : 'many', recent: null, text, rest }
}

/** 찾은 기간들 → 기간 하나나 답할 수 없는 까닭. 오늘이 든 기간은 오늘까지만 */
function pick(found: (DateRange | 'bad' | 'future')[], today: string): DateRange | DayProblem {
  const spans = found.filter((one) => typeof one !== 'string')
  if (found.includes('bad') || spans.some(({ from, to }) => from > to)) return 'bad'
  if (new Set(found.map((one) => JSON.stringify(one))).size > 1) return 'many'
  const [span] = spans
  if (span === undefined || span.from > today) return 'future'
  const to = span.to > today ? today : span.to
  return diffDays(span.from, to) >= MAX_DAYS ? 'long' : { from: span.from, to }
}
