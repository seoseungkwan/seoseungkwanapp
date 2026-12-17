import { addDays, compareYmd, isYmd, weekdayOf } from '@/lib/analytics/dates'
import type { ChartVisit, FuNext, VisitKind } from '@/types/patients'
import { aragan, COND_RE, dayAfter, fmtY, FU_RE, INJ_RE, INJECT_RE, NOT_INJ_RE, parseFU, ROUND_RE, SITE_RULES, visitKind } from './followup'
import { CHART_WORDS_DEFAULT, type ChartWords } from './injections'

// 차트 전체에서 아직 남은 예정 고르기(specs/patients-keep-next) [환자 자료 구역].
// 원본(followup.ts)은 마지막 내원의 첫 지시 줄 하나만 봐서, 물리치료만 받고 간 날이 앞의 주사 · 진료 예정을 지웠다.
// 여기서는 온 날 모두 · 적힌 줄 모두를 본다. 적힌 예정은 없앨 까닭이 분명할 때만 없앤다:
//  ① 그 날짜이거나 지난 뒤에 오셨다  ② 같은 종류의 더 뒤 날짜를 새로 적었다
// 확실한 예정은 날짜로, 애매한 것은 '미정'으로 낸다.
// 병원이 차트에 적는 주사 이름(specs/plan-count)은 원본의 '아라간'과 똑같이 읽는다.

// due · written: 예정일 전에 먼저 다녀가 '미정'이 된 지시의 원래 예정일 · 그것을 적은 날
export type OpenOrder = { visit: ChartVisit; next: FuNext; due?: string; written?: string }

// 낱말에 달린 판정을 한 번에 묶은 것. 안쪽 함수는 늘 첫 인자로 받아 빠뜨리면 형 검사가 막는다. 기본값은 밖으로 내는 함수에만 있다.
// parseFU · aragan · visitKind · INJECT_RE는 여기서만 부른다(바로 부르면 병원 이름을 모른다)
type Lexicon = {
  named(line: string): boolean // 주사 이름이 있다
  looseDay(line: string): boolean
  parse(visitDate: string, lines: readonly string[]): FuNext
  round(visitDate: string, lines: readonly string[]): FuNext | null
  kind(next: FuNext): VisitKind
  known: readonly RegExp[]
  given(line: string): number[] // 그날 놓은 기록으로 읽은 병원 이름 주사(names의 차례)
  isFor(shot: number, evidence: string): boolean // 그 주사의 예정이다
  differs(a: string, b: string): boolean // 두 글에 서로 다른 주사의 이름이 있다
  isOther(next: FuNext, evidence: string): boolean // next는 evidence와 이름이 다른 주사다
}
function lexicon(words: ChartWords): Lexicon {
  const { inject, names, rounds } = words
  const nameWords = names.map((re) => new RegExp(re.source, 'gi'))
  const dayThenName = inject && new RegExp(`^\\d{1,2}[./]\\d{1,2}\\s*(?:${inject.source})`, 'i')
  const differs = (a: string, b: string) => {
    const own = names.filter((re) => re.test(a))
    return own.length > 0 && names.some((re) => re.test(b)) && !own.some((re) => re.test(b))
  }
  return {
    named: (line) => INJECT_RE.test(line) || (inject !== null && inject.test(line)),
    looseDay: (line) => LOOSE_DAY_RE.test(line) || (dayThenName !== null && dayThenName.test(line)),
    parse: (visitDate, lines) => parseFU(visitDate, lines, rounds),
    round: (visitDate, lines) => aragan(visitDate, lines, rounds),
    kind: (next) => visitKind({ next }, words),
    known: inject ? [new RegExp(inject.source, 'gi'), ...KNOWN_WORDS] : KNOWN_WORDS,
    // 이름만 보고는 검사 · 약 이야기인지 모른다 → 이름과 놓았다는 말뿐인 짧은 줄만 그날 놓은 기록이다
    given: (line) => {
      if (line.length > GIVEN_MAX || !names.some((re) => re.test(line)) || NOT_GIVEN_RE.test(line)) return []
      const other = [...nameWords, GIVEN_WORDS_RE, ...SITE_WORDS].reduce((text, re) => text.replace(re, ' '), line)
      return other.trim() ? [] : names.flatMap((re, i) => (re.test(line) ? [i] : []))
    },
    isFor: (shot, evidence) => names[shot]!.test(evidence),
    isOther: (next, evidence) => {
      if (visitKind({ next }, words) !== '주사') return false
      // evidence에 이름이 없으면('1주뒤 2차주사') 같은 주사일 수 있다 → 병원 이름으로만 주사인 글일 때만 다른 것으로 본다
      return differs(next.evidence, evidence) || (visitKind({ next }) !== '주사' && !names.some((re) => re.test(evidence)))
    },
    differs,
  }
}

// ── 한 내원의 지시 ────────────────────────────────────────

// 숫자 없이 적는 날 수. 한 달은 4주(같은 요일): 30일만 읽는 명단에서 달력 한 달이면 예정 전날에 안 보이는 달이 생긴다
const SPOKEN_DAYS: readonly (readonly [RegExp, number])[] = [
  [/(?<!열)이틀\s*뒤/, 2],
  [/(?<!열)사흘\s*뒤/, 3],
  [/(?<!열)나흘\s*뒤/, 4],
  [/열흘\s*뒤/, 10],
  [/보름\s*뒤/, 15],
  [/(?<![가-힣])일주\s*뒤/, 7],
  [/(?<![가-힣])이주\s*뒤/, 14],
  [/(?<![가-힣])삼주\s*뒤/, 21],
  [/(?:한\s*달|(?<!\d)1\s*(?:달|개월))\s*뒤/, 28],
]
const WEEK_AFTER_NEXT_RE = /다다음(?=\s*주)/
const NEXT_WEEK_RE = /내주(?=\s*[월화수목금토일](?:요일|\s|$))/ // '보내주세요'는 아니다
// '수술 2주뒤' · '다친 이틀뒤': 오늘이 아니라 지난 일에서 센 날짜. 지난 일 바로 뒤에 붙은 'N주 뒤'만이다
// ('내일 수술부위 드레싱' · '수술 후 4주, 2주뒤 f/u' · 's/p ACLR, 2주뒤 f/u'는 보통 지시). s/p 뒤에는 수술 이름(영어 · 숫자)만 온다
const PAST_DAY_RE =
  /(?:수술|\bOP|다친|다쳐서?|다치고|수상|사고|s\/p\s[A-Za-z\d\s/()+-]{0,40}?)\s{0,3}(?:후|받고|받은\s?지|하고|한\s?지|난\s?지)?\s{0,3}(?:(?:\d+|한|두|세|네)\s*(?:주일?|일|달|개월)|이틀|사흘|나흘|열흘|보름|일주일?)\s*뒤/i
const LIFE_RE = /부터|여행|출장|출국|귀국|이사|시험|휴가|입대|결혼|명절/ // 다시 오라는 말 없이 날짜만 있을 때
const PLAN_RE = /예약|예정/
const LAST_YEAR_RE = /작년|지난/ // '재작년'도
const COMES_RE = /내원|P\.?T\b|물리\s*치료|물치|견인|도수|충격파|ESWT|재활/ // '1월 초부터 PT' · '12월 말 통증 지속시 내원'
const ONSET_RE = /통증|아프|아파|넘어|다[쳐치친침]|삐|발생|사고|수상/
const NOT_OURS_RE = /(?:타\s*병원|타원|대학병원)\s*(?:진료\s*)?(?:예약|예정)/ // 다른 병원 약속
// 날짜는 못 읽어도 다시 온다는 말(원본 FU_RE 밖)
const NEXT_WORD_RE =
  /간격|예약|예정|매주|격주|매달|매월|월\s*\d\s*회|한\s*달\s*마다|매일\s*(?:주사|내원)|주\s*\d\s*(?:[~-]\s*\d\s*)?회(?=.{0,20}(?:주사|내원|치료|P\.?T|도수|충격파|ESWT))|(?<![A-Za-z\d])\d\s*(?:w|wks?|weeks?)(?![a-z])|\bRTC\b|(?:다음|담)\s*(?:주|달|번|내원|진료)|다음에\s*(?:주사|내원|또|오)|(?:이번\s*주|내주)\s*[월화수목금토일]|(?:\d|한|두|세|네)\s*(?:주|달|개월)\s*(?:뒤|후)|(?:이틀|사흘|나흘|열흘|보름)\s*(?:뒤|후)|(?:\d|한|두|세)\s*주\s*(?:마다|텀|있다|보자)|[달주]\s*에\s*한\s*번/i
// '3주전부터 통증' · 'LBP for 2 weeks' · 'PT x 2 wks' · '통증 3wks': 얼마나 되었는지 적은 글
const ONGOING_RE = /(?:전|후|뒤)\s*부터|\bago\b|\bonset\b|\b(?:for|x)\s*\d+\s*w|(?:pain|통증)[\s,:]*\d+\s*w/i
const BARE_RE = /\bfu\b/i
const ARAGAN_OWN_DAYS = 5 // 이 안의 다른 예정(내일 드레싱)은 1주 뒤 2차주사와 따로다
const ROUND_NEAR_DAYS = 2 // 간격이 긴 주사(3주 뒤 2차)는 그날에서 이만큼 앞까지의 다른 예정도 따로다. 1주 간격이면 위와 같은 날이다

const trimmed = (lines: readonly string[]) => lines.map((line) => String(line).trim()).filter(Boolean)
const isSure = (next: FuNext) => next.sortDate !== null && next.kind === '예정'
const isCond = (next: FuNext) => next.kind === '조건부'
const undecided = (evidence: string): FuNext => ({ dateStr: '미정', sortDate: null, kind: '예정', evidence })
const isInject = (w: Lexicon, line: string) => w.named(line) || (ROUND_RE.test(line) && !NOT_INJ_RE.test(line))
const tellsOrder = (w: Lexicon, line: string) => FU_RE.test(line) || w.named(line)
const isAsked = (w: Lexicon, line: string) => tellsOrder(w, line) || PLAN_RE.test(line)

// 'N월 초 · 중 · 말'이 시작하는 날. 다른 글이거나 그때가 지났거나 넉 달 넘게 먼 글('12월에 적은 11월 초')이면 null
const PARTS: Record<string, [first: string, last: string]> = { 초: ['01', '10'], 중: ['11', '20'], 말: ['21', '31'] }
const PART_LABEL_RE = /월 [초중말]$/
const PART_MAX_DAYS = 125
function monthPartStart(visitDate: string, dateStr: string): string | null {
  const part = dateStr.match(/^(\d{1,2})월 ([초중말])$/)
  if (!part) return null
  const month = part[1].padStart(2, '0')
  const [first, last] = PARTS[part[2]]
  const year = Number(visitDate.slice(0, 4)) + (`${month}-${last}` < visitDate.slice(5) ? 1 : 0)
  const start = `${year}-${month}-${first}`
  return isYmd(start) && start <= addDays(visitDate, PART_MAX_DAYS) ? start : null
}

// '18일 금요일 f/u' · '18일(금) 주사': 이번 달 그 날(지났으면 다음 달). 원본은 요일만 보고 이번 주 금요일로 읽는다.
// '약 5일 화요일 f/u'의 5일은 날 수다 → 줄 맨 앞일 때만 날짜로 본다. 요일이 안 맞으면 원본대로 읽는다
const DAY_WEEKDAY_RE = /^(\d{1,2})\s{0,2}일\s{0,2}(?:\(\s{0,2}([월화수목금토일])(?:요일)?\s{0,2}\)|([월화수목금토일])요일|([월화수금토일])(?=\s|$))/
const NEAR_RE = /\d\s*(?:주|일)\s*(?:일\s*)?뒤|일주\s*뒤|내일|모레/
function readDayWeekday(w: Lexicon, visitDate: string, line: string): FuNext | null {
  const told = line.match(DAY_WEEKDAY_RE)
  if (!told || NEAR_RE.test(line) || !tellsOrder(w, line) || (!FU_RE.test(line) && HISTORY_RE.test(line))) return null
  const weekday = told[2] ?? told[3] ?? told[4]
  const [year, month] = visitDate.split('-').map(Number)
  const inMonth = (y: number, m: number) => `${y}-${String(m).padStart(2, '0')}-${told[1].padStart(2, '0')}`
  const day = [inMonth(year, month), month === 12 ? inMonth(year + 1, 1) : inMonth(year, month + 1)].find((ymd) => isYmd(ymd) && ymd > visitDate)
  if (!day || '월화수목금토일'[weekdayOf(day) - 1] !== weekday) return null
  return { dateStr: fmtY(day), sortDate: day, kind: COND_RE.test(line) ? '조건부' : '예정', evidence: line }
}

function readLine(w: Lexicon, visitDate: string, line: string): FuNext | null {
  const exact = readDayWeekday(w, visitDate, line)
  if (exact) return exact
  if (WEEK_AFTER_NEXT_RE.test(line)) {
    const week = dayAfter(visitDate, 7)
    const read = week && w.parse(week, [line.replace(WEEK_AFTER_NEXT_RE, '다음')])
    return read && read.sortDate ? { ...read, evidence: line } : null
  }
  const text = line.replace(NEXT_WEEK_RE, '다음주')
  const read = w.parse(visitDate, [text])
  if (!read.dateStr || read.evidence !== text) return null // 주사 회차(근거 글이 다르다)는 내원 전체로 따로 본다
  if (PART_LABEL_RE.test(read.dateStr)) {
    // '11월 초부터 무릎 통증' · '10월 말 넘어짐'은 아픈 때를 적은 글이다
    const aside = !isAsked(w, line) && !COMES_RE.test(line) && (ONSET_RE.test(line) || LIFE_RE.test(line))
    if (aside || LAST_YEAR_RE.test(line) || !monthPartStart(visitDate, read.dateStr)) return null
  }
  return { ...read, evidence: line }
}

function readSpoken(w: Lexicon, visitDate: string, line: string): FuNext | null {
  if (!tellsOrder(w, line)) return null
  const text = line.replace(PAST_DAY_RE, ' ')
  const spoken = SPOKEN_DAYS.find(([re]) => re.test(text))
  const day = spoken && dayAfter(visitDate, spoken[1])
  return day ? { dateStr: fmtY(day), sortDate: day, kind: COND_RE.test(line) ? '조건부' : '예정', evidence: line } : null
}

// 지난 일에서 센 날짜뿐인 줄: 그 말을 빼면 날짜가 없거나 달라진다
function countsFromPast(w: Lexicon, visitDate: string, line: string): boolean {
  if (!PAST_DAY_RE.test(line)) return false
  const rest = line.replace(PAST_DAY_RE, ' ')
  const left = (readLine(w, visitDate, rest) ?? readSpoken(w, visitDate, rest))?.sortDate
  return !left || (readLine(w, visitDate, line)?.sortDate ?? left) !== left
}

// 명단 날짜로 쓰기 어려운 날짜 줄(다른 확실한 줄이 있을 때만 뒤로 뺀다)
const isDoubtful = (w: Lexicon, visitDate: string, line: string) => countsFromPast(w, visitDate, line) || (LIFE_RE.test(line) && !tellsOrder(w, line))

// '금요일 2차' · '12월 20일 MBB': 다시 오라는 말 없이 날짜와 주사만 적은 줄
const DAY_HEAD_RE = /^(?:(?:이번|다음)\s*주\s*)?[월화수목금토일]요일|^\d{1,2}\s*월\s*\d{1,2}\s*일/
const LOOSE_DAY_RE = /[월화수목금토일]요일|^\d{1,2}일에?\s|^\d{1,2}[./]\d{1,2}\s*(?:\d\s*차|주사|아라간|아르간)/ // '4/5 MBB'는 허리 마디일 수 있다
// '주사 하기로 했음'은 앞일이고, '후관절 · 후내측지'의 후는 때가 아니다
const AGREED_RE = /(?:시행\s*)?(?:하|받|맞)기로(?:\s*(?:했음|했다|했습니다|했어요|함|하심))?|후(?:관절|지?\s*내측지?|지?\s*외측지?)/g
// 지난 일 · 취소 · 주사가 아닌 글
const HISTORY_RE = /지난|맞|했|시행|(?<!오)[전후]|부터|타병원|받|호전|재발|통증|아프|아파|취소|효과|놓|부[음었]|붓|접종|손상|파열/
const SHOT_RE = /콘쥬란|콘주란|프롤로|블럭|TFESI/gi // 원본 주사 낱말에 없는 주사
const CARTILAGE_RE = /연골(?!\s*(?:주사|\d\s*차))/g // '연골 손상' · '연골판 MRI'의 연골
// 주사 날짜 줄에 있어도 되는 말. 이것만 있으면 확실한 예정이고, 다른 말('원함' · '문의')이 남으면 날짜 미정이다
const PLAIN_WORDS_RE =
  /(?:이번|다음)\s*주|[월화수목금토일]요일(?:에|날)?|\([월화수목금토일]\)|합니다|양\s*(?=무릎|어깨|손|발|팔)|\d{1,2}\s*월\s*\d{1,2}\s*일|\d{1,2}\s*[./]\s*\d{1,2}|\b[CTLS]\s?\d(?:\s*[-/~]\s*[CTLS]?\d)*|\d\s*차|오전|오후|\d{1,2}\s*(?:시|:\s*\d{2})(?:\s*\d{1,2}\s*분|\s*반)?|예약|예정|양측|양쪽|좌측|우측|왼쪽|오른쪽|\b(?:Rt|Lt|Both|Bilat|C-MBB|L-MBB|root|caudal)\b|[\s().,:+&/-]+/gi
const FAR_DAYS = 60
// 마디('L4/5')를 먼저 빼야 부위 낱말('L4')에 잘리지 않는다
const SITE_WORDS = SITE_RULES.map(([re]) => new RegExp(re.source, 'gi'))
const KNOWN_WORDS = [AGREED_RE, PLAIN_WORDS_RE, ...SITE_WORDS, new RegExp(INJECT_RE.source, 'gi'), SHOT_RE, PLAIN_WORDS_RE]
const isPlainInject = (w: Lexicon, line: string) => !w.known.reduce((text, re) => text.replace(re, ' '), line).trim()
function readInjectDay(w: Lexicon, visitDate: string, line: string): FuNext | null {
  const shot = isInject(w, line.replace(CARTILAGE_RE, ' ')) || (line.search(SHOT_RE) >= 0 && !THERAPY_RE.test(line))
  if (!shot || HISTORY_RE.test(line.replace(AGREED_RE, ' '))) return null
  const head = DAY_HEAD_RE.test(line)
  if (!head && !w.looseDay(line)) return null
  const read = w.parse(visitDate, [`${line} f/u`])
  if (read.sortDate === null ? /^\d{1,2}\s*[/월]/.test(line) : read.sortDate <= visitDate) return null // 지난 날짜
  if (!head || read.sortDate === null || !isPlainInject(w, line)) return undecided(line)
  const day = read.sortDate
  const sameWeekday = /^[월화수목금토일]요일/.test(line) && weekdayOf(day) === weekdayOf(visitDate)
  // '금요일(12/11)'처럼 요일과 적은 날짜가 다르다
  const rest = `${line.replace(/(?:(?:이번|다음)\s*주\s*)?[월화수목금토일]요일/, ' ')} f/u`.trim()
  const other = w.parse(visitDate, [rest])
  const written = other.evidence === rest ? other.sortDate : null // 주사 회차로 센 날은 아니다
  // 12월에 적은 '3월 5일 MBB'는 지난 3월 기록일 수 있다
  const lastYear = day.slice(0, 4) !== visitDate.slice(0, 4) && day > addDays(visitDate, FAR_DAYS) && !PLAN_RE.test(line)
  return sameWeekday || lastYear || (written !== null && written !== day) ? undecided(line) : { ...read, evidence: line }
}

// 물리치료 말만 있는 예약 0 · F/U 1 · 주사 2
const THERAPY_RE = /(?<![A-Za-z])P\.?T(?![A-Za-z]|\/INR)|물리\s*치료|물치|견인|(?<!각)도수|충격파|ESWT|재활/i
const isTherapyOrder = (w: Lexicon, next: FuNext) => THERAPY_RE.test(next.evidence) && !w.named(next.evidence)
function rank(w: Lexicon, next: FuNext): 0 | 1 | 2 {
  if (isTherapyOrder(w, next) && !FU_RE.test(next.evidence)) return 0
  return w.kind(next) === '주사' ? 2 : 1
}

// 확실한 예정들(날짜 차례) → 날짜 있는 조건부 → 날짜 미정 하나
type WrittenVisit = Pick<ChartVisit, 'date' | 'lines'>
export const ordersOf = (visit: WrittenVisit, words: ChartWords = CHART_WORDS_DEFAULT): FuNext[] => readOrders(lexicon(words), visit)

function readOrders(w: Lexicon, visit: WrittenVisit): FuNext[] {
  const lines = trimmed(visit.lines)
  const written = lines.map((line) => readLine(w, visit.date, line)) // 원본이 읽는 줄
  const added = lines.map((line, i) => (written[i] ? null : (readSpoken(w, visit.date, line) ?? readInjectDay(w, visit.date, line))))
  const read = lines.map((_line, i) => written[i] ?? added[i]).filter((next) => next !== null)

  const dated = read.filter(isSure)
  const plain = dated.filter((next) => !isDoubtful(w, visit.date, next.evidence))
  const sure = plain.length ? plain : dated
  const round = w.round(visit.date, lines)
  // 다음 회차를 직접 적었거나('금요일 2차'), 원본이 읽는 다른 날짜가 있으면 1주 뒤 2차주사를 보태지 않는다
  const replacesRound = (next: FuNext, day: string) =>
    !w.isOther(next, round!.evidence) &&
    ((isInject(w, next.evidence) && ROUND_RE.test(next.evidence)) ||
      (written.includes(next) && next.sortDate! >= addDays(visit.date, ARAGAN_OWN_DAYS) && next.sortDate! >= addDays(day, -ROUND_NEAR_DAYS)))
  if (round && !sure.some((next) => replacesRound(next, round.sortDate!))) sure.push(round)
  const byDay = new Map<string, FuNext>()
  for (const next of sure) {
    const same = byDay.get(next.sortDate!)
    if (!same || rank(w, next) > rank(w, same)) byDay.set(next.sortDate!, next)
  }
  const orders = [...byDay.values()].sort((a, b) => compareYmd(a.sortDate!, b.sortDate!))
  const hasSure = orders.length > 0
  const cond = read.find((next) => isCond(next) && next.sortDate !== null)
  if (cond) orders.push(cond)

  // '2주뒤 f/u' 옆의 '12/15 주사'처럼 같은 날을 또 적은 줄은 뺀다
  const told = read.find((next) => next.sortDate === null && !isCond(next) && !byDay.has(w.parse(visit.date, [`${next.evidence} f/u`]).sortDate ?? ''))
  if (told) return [...orders, told]
  const aside = plain.length ? lines.find((line) => countsFromPast(w, visit.date, line)) : undefined // 날짜로 쓰지 않은 '수술 2주뒤 f/u'
  // 날짜 없이 앞날만 적은 줄. 확실한 날짜가 있으면 보태지 않고, 'dressing'처럼 오늘 한 일일 수 있는 말은 다른 지시가 없을 때만 쓴다
  const hint = hasSure ? undefined : lines.find((line) => NEXT_WORD_RE.test(line) && !COND_RE.test(line) && !ONGOING_RE.test(line) && !NOT_OURS_RE.test(line))
  const unread = aside ?? hint
  if (unread) return [...orders, undecided(unread)]
  if (orders.length) return orders
  const open = read.find(isCond)
  if (open) return [open]
  const bare = lines.find((line) => FU_RE.test(line) || BARE_RE.test(line))
  return bare ? [undecided(bare)] : []
}

// ── 날마다 잇기 ───────────────────────────────────────────

const THERAPY_MAX = 20 // 빈칸 뺀 글자 수. 길면 진료를 다시 본 기록일 수 있다
const CARE_RE = /콘쥬란|프롤로|블럭|TFESI|수술|시술|제거|전원|의뢰|종결|종료/i
const EARLY_DAYS = 3 // 치료 예약보다 이만큼 안에 먼저 치료를 받았으면 그 치료였을 수 있다

// 원본 낱말로 주사인 줄. 병원 이름의 주사는 w.given으로 따로 본다(그 이름의 예정만 바꾼다)
const isCommonShot = (line: string) => INJECT_RE.test(line) || (ROUND_RE.test(line) && !NOT_INJ_RE.test(line))
const isCare = (line: string) => isCommonShot(line) || INJ_RE.test(line.replace(/ESWT/gi, '')) || CARE_RE.test(line)
// 그날 주사를 놓은 기록. '지난 주사 효과 좋음' · '11/20 MBB' · 'TPI 후 멍' · '주사 보류' · '연골 손상'은 아니다.
// 헷갈리면 아닌 것으로 본다: 앞의 주사 예정이 지워지는 대신 날짜 미정에 남는다
const NOT_GIVEN_RE =
  /지난|저번|이전|이후|어제|그제|그저께|며칠|작년|최근|[일주달년월]\s*전|(?:하루|이틀|사흘|나흘|열흘|보름)\s*전|\bago\b|^\d{1,2}\s*[./]\s*\d{1,2}|\d\s*월\s*\d{1,2}\s*일|타\s*병원|타원|효과|호전|좋아|나아|양호|부작용|멍|부[음었]|취소|보류|연기|미[룸뤄룬루]|미시행|미실시|거부|원함|원하|문의|고려|상담|설명|예정|예약|계획|필요|권[유함]|않|안\s*(?:함|했|하|맞|받)|맞[은고]|받[은고]|후(?!관절|지?\s*[내외]측|방|두)|뒤|부터/
const isGiven = (line: string) => (isCommonShot(line.replace(CARTILAGE_RE, ' ')) || line.search(SHOT_RE) >= 0) && !NOT_GIVEN_RE.test(line)
// 이름 옆에 있어도 놓은 기록인 말
const GIVEN_WORDS_RE = /\d\s*차|시행|투여|주입|완료|실시|놓음|맞음|했음|했습니다|했어요|하심|함|\b(?:IM|IV|Rt|Lt|Both|Bilat)\b|양측|양쪽|좌측|우측|왼쪽|오른쪽|[\s().,:+&/-]+/gi
const GIVEN_MAX = 60
const monthDay = (ymd: string) => ymd.slice(5)
const dueOf = (order: OpenOrder) => order.due ?? order.next.sortDate
// 날짜가 있던 확실한 예정(먼저 다녀가 미정이 된 것도)
const isPlanned = (order: OpenOrder) => order.due !== undefined || isSure(order.next)
const byDue = (a: OpenOrder, b: OpenOrder) => compareYmd(dueOf(a) ?? '9', dueOf(b) ?? '9') // 날짜 없는 것은 뒤

// 예정일 전에 다녀갔고 새 날짜가 없다: 이미 받았는지 알 수 없어 사람이 보게 한다. 또 먼저 다녀가도 처음 적은 것 그대로다
function cameEarly(order: OpenOrder, visit: ChartVisit): OpenOrder {
  if (order.due !== undefined) return order
  const due = order.next.sortDate!
  // 줄은 먼저 오신 날의 것이지만 원장님은 예정을 적은 분이다(specs/fu-doctor '용어')
  const { doctor } = order.visit
  return { visit: visit.doctor === doctor ? visit : { ...visit, doctor }, due, written: order.visit.date, next: undecided(`${order.next.evidence} → ${monthDay(due)} 예정 · ${monthDay(visit.date)}에 먼저 오심`) }
}

// '12월 말 재방문'처럼 때만 있고 다시 오라는 말이 없는 글. 보이기는 하되 앞 예정을 바꾸지 않는다
const isNote = (w: Lexicon, next: FuNext) => PART_LABEL_RE.test(next.dateStr) && !isAsked(w, next.evidence)

// 원본이 날짜는 못 읽어도 지시로 읽는 글: '추후 재내원' · '12월 말 f/u'
function isPutOff(w: Lexicon, { visit, next }: OpenOrder): boolean {
  const read = next.sortDate === null && !isCond(next) && !isNote(w, next) ? readLine(w, visit.date, next.evidence) : null
  return read !== null && read.sortDate === null
}
// 'f/u' · 'dressing'뿐인 글. 오늘 한 일일 수 있어 앞 예정이 남아 있으면 보태지 않는다
const isBare = (w: Lexicon, order: OpenOrder) =>
  isNote(w, order.next) ||
  (order.next.sortDate === null && !isCond(order.next) && !isPutOff(w, order) && !NEXT_WORD_RE.test(order.next.evidence) && !isInject(w, order.next.evidence))

// 그날 글: 새 지시(fresh)와 나머지 글에서 본 것
function readDay(w: Lexicon, day: readonly ChartVisit[]) {
  const fresh = day.flatMap((visit) => readOrders(w, visit).map((next): OpenOrder => ({ visit, next })))
  const used = new Set(fresh.map((order) => order.next.evidence))
  const rest = day.flatMap((visit) => trimmed(visit.lines)).filter((line) => !used.has(line))
  const treated = rest.some((line) => THERAPY_RE.test(line))
  const care = rest.some(isCare)
  const given = rest.filter(isGiven)
  const shots = rest.flatMap((line) => w.given(line))
  // 물리치료만 받고 간 날(order의 예정에 대하여). 때만 적은 다른 주사('12월 말 비타민D')는 없는 것으로 본다
  const isAside = (next: FuNext, order: OpenOrder) => isNote(w, next) || (PART_LABEL_RE.test(next.dateStr) && w.isOther(next, order.next.evidence))
  const therapyOnly = (order: OpenOrder) =>
    fresh.every(({ next }) => rank(w, next) === 0 || isAside(next, order)) && (treated || (fresh.some(({ next }) => rank(w, next) === 0) && !rest.length)) && !care && rest.join('').replace(/\s/g, '').length <= THERAPY_MAX
  return { fresh, treated, given, shots, therapyOnly }
}

// 앞 예정 order를 새 날짜 next가 대신한다: 같거나 더 뒤이고 같은 종류. F/U는 주사 날짜로도, 주사는 그날 주사를 했으면 F/U 날짜로도 끝난다.
// 다른 주사('아라간' 뒤의 '4주뒤 비타민D')의 날짜는 F/U 날짜처럼 본다
function replaces(w: Lexicon, next: FuNext, order: OpenOrder, given: boolean): boolean {
  if (next.sortDate! < dueOf(order)!) return false
  const was = rank(w, order.next)
  const now = was === 2 && w.isOther(next, order.next.evidence) ? 1 : rank(w, next)
  return was === 0 ? now === 0 : was === 1 ? now >= 1 : now === 2 || (now === 1 && given)
}

function nextOpen(w: Lexicon, open: readonly OpenOrder[], day: readonly ChartVisit[]): OpenOrder[] {
  const visit = day[0]
  const { fresh, treated, given, shots, therapyOnly } = readDay(w, day)
  const left = open.filter((order) => (dueOf(order) ?? '9') > visit.date)
  if (!left.length) return fresh
  const met = open.some((order) => isPlanned(order) && dueOf(order)! <= visit.date) // 앞 예정 하나로 오셨다
  const sure = fresh.filter((order) => isSure(order.next))
  const doctor = fresh.filter((order) => rank(w, order.next) > 0)
  const newDate = doctor.some((order) => isSure(order.next))
  // 날짜 없이 새로 적은 글과, 날짜 대신 '추후 재내원'으로 바꿔 적은 글. 다른 주사 이야기('12월 말 비타민D')는 앞의 아라간 예정을 바꾸지 않는다
  const texts = doctor.filter((order) => order.next.sortDate === null && !isCond(order.next) && !isBare(w, order))
  const delays = newDate ? [] : doctor.filter((order) => isPutOff(w, order))
  const nearest = left.filter((order) => isPlanned(order) && rank(w, order.next) > 0).sort(byDue)[0]

  const kept = left.flatMap((order): OpenOrder[] => {
    const due = dueOf(order)
    const about = (later: OpenOrder) => !w.isOther(later.next, order.next.evidence)
    const newText = texts.some(about)
    const onlyTherapy = therapyOnly(order)
    const gotIt = rank(w, order.next) === 2 && shots.some((shot) => w.isFor(shot, order.next.evidence)) // 그날 바로 이 주사를 놓았다
    if (isPlanned(order) && due !== null) {
      const gave = gotIt || given.some((line) => !w.differs(line, order.next.evidence)) // 다른 이름의 주사를 놓은 것은 아니다
      if (sure.some(({ next }) => replaces(w, next, order, gave))) return []
      if (rank(w, order.next) === 0 || (onlyTherapy && !gotIt)) {
        return [treated && isTherapyOrder(w, order.next) && due <= addDays(visit.date, EARLY_DAYS) ? cameEarly(order, visit) : order]
      }
      if (met || sure.some(({ next }) => next.sortDate === due)) return [order]
      if (delays.some(about)) return []
      return [newDate || order === nearest ? cameEarly(order, visit) : order]
    }
    if (onlyTherapy && !gotIt) return rank(w, order.next) === 0 && fresh.length ? [] : [order]
    if (isCond(order.next)) return fresh.length || due === null ? [] : [order]
    // 'f/u' 뒤에 또 'f/u'. '12월 말 재방문'은 새로 적은 때로만 바뀐다
    if (isBare(w, order) && doctor.some((later) => (isNote(w, order.next) ? isNote(w, later.next) : isBare(w, later)))) return []
    const start = monthPartStart(order.visit.date, order.next.dateStr)
    if (start) return start <= visit.date || newText || sure.some(({ next }) => rank(w, next) > 0 && next.sortDate! >= start) ? [] : [order]
    return newDate || newText ? [] : [order]
  })
  const known = kept.some((order) => rank(w, order.next) > 0 && (isPlanned(order) || (!isCond(order.next) && (!isBare(w, order) || isNote(w, order.next)))))
  return known ? [...kept, ...fresh.filter((order) => !isBare(w, order) || isNote(w, order.next))] : [...kept, ...fresh]
}

// 차트번호 → 온 날마다의 내원(날짜 차례). visits는 prepareSchedule이 준 날짜 → 내원번호 차례. 같은 날 접수가 둘이면 합쳐서 본다
function chartDays(visits: readonly ChartVisit[]): Map<string, ChartVisit[][]> {
  const charts = new Map<string, ChartVisit[][]>()
  for (const visit of visits) {
    const days = charts.get(visit.chart) ?? []
    if (!days.length) charts.set(visit.chart, days)
    const last = days[days.length - 1]
    if (last && last[0].date === visit.date) last.push(visit)
    else days.push([visit])
  }
  return charts
}

// 한 환자의 남은 예정(날짜 차례, 미정은 뒤)
function remaining(w: Lexicon, days: readonly ChartVisit[][]): OpenOrder[] {
  const orders = days.reduce((open, day) => nextOpen(w, open, day), [] as OpenOrder[])
  return [...orders].sort((a, b) => Number(a.next.sortDate === null) - Number(b.next.sortDate === null) || byDue(a, b))
}

// 차트번호 → 남은 예정
export function openOrders(visits: readonly ChartVisit[], words: ChartWords = CHART_WORDS_DEFAULT): Map<string, OpenOrder[]> {
  const w = lexicon(words)
  return new Map([...chartDays(visits)].map(([chart, days]) => [chart, remaining(w, days)]))
}

// 온 날(date)의 글까지 보고 남은 확실한 예정. until은 그다음 오신 날(없으면 null): 그사이의 예정은 이때 남은 것이 전부다.
// 예정 인원(expect.ts)이 '그날 아침까지 남아 있던 예정'을 이것으로 센다. written은 예정을 적은 날,
// order는 그것을 적은 내원과 글(이름 명단, specs/fu-missed)
export type OpenPlan = { day: string; written: string; kind: 'therapy' | 'visit' | 'inject'; order: OpenOrder }
export type PlanStep = { date: string; until: string | null; plans: OpenPlan[] }
const PLAN_KINDS = ['therapy', 'visit', 'inject'] as const

// 환자 · 온 날마다 하나(남은 것이 없는 날은 뺀다)
export function planSteps(visits: readonly ChartVisit[], words: ChartWords = CHART_WORDS_DEFAULT): PlanStep[] {
  const w = lexicon(words)
  const steps: PlanStep[] = []
  for (const days of chartDays(visits).values()) {
    let open: OpenOrder[] = []
    days.forEach((day, i) => {
      open = nextOpen(w, open, day)
      const plans = open.filter(({ next }) => isSure(next)).map((order): OpenPlan => ({ day: order.next.sortDate!, written: order.visit.date, kind: PLAN_KINDS[rank(w, order.next)], order }))
      if (plans.length) steps.push({ date: day[0].date, until: days[i + 1]?.[0].date ?? null, plans })
    })
  }
  return steps
}

// since 앞의 내원에서 온 것은 오늘 이후의 확실한 예정만 남긴다(AC-14905.2). 앞에 적은 예정을 since 뒤에 먼저 다녀가셨으면 그 예정일이 오늘 이후일 때만이다.
// 그래서 처음 화면에 보일 줄(오늘 이후의 확실한 예정 · 날짜 미정)이 안 남으면 since부터의 내원만으로 본 날짜 미정을 더한다: 최근 내원만 읽은 명단에 보이던 분이 사라지지 않게
function remainingSince(w: Lexicon, days: readonly ChartVisit[][], today: string, since: string): OpenOrder[] {
  const orders = remaining(w, days)
  const isAhead = (order: OpenOrder) => isPlanned(order) && dueOf(order)! >= today
  const kept = orders.filter((order) => (order.visit.date >= since ? (order.written ?? since) >= since || isAhead(order) : isSure(order.next) && isAhead(order)))
  if (!since || kept.some((order) => order.next.sortDate === null || (isSure(order.next) && isAhead(order)))) return kept
  const recent = days.filter((day) => day[0].date >= since)
  return [...kept, ...remaining(w, recent).filter((order) => order.next.sortDate === null)]
}

// 명단 줄은 예정 날짜마다 하나(같은 날은 확실한 것 → 주사 → F/U → 치료 예약, 같으면 나중에 적은 것), 날짜 미정은 환자마다 하나.
// 날짜 미정은 앞으로 남은 확실한 예정이 없을 때만 보이고, 먼저 다녀간 예정은 늘 보인다(그 예정 전에 확인해야 한다).
// 둘 다 원본 prepareSchedule의 latest와 같은 모양이라 scheduleRows · undecidedRows가 그대로 읽는다
type Picked = Record<string, ChartVisit>
export function pickOrders(visits: readonly ChartVisit[], today: string, words: ChartWords = CHART_WORDS_DEFAULT, since = ''): { dated: Picked; undecided: Picked } {
  const w = lexicon(words)
  const picked: { dated: Picked; undecided: Picked } = { dated: Object.create(null), undecided: Object.create(null) }
  const weight = (next: FuNext) => (isCond(next) ? 0 : 3) + rank(w, next)
  for (const [chart, days] of chartDays(visits)) {
    const orders = remainingSince(w, days, today, since)
    for (const { visit, next } of orders) {
      if (next.sortDate === null) continue
      const key = `${chart}|${next.sortDate}`
      if (!picked.dated[key] || weight(next) >= weight(picked.dated[key].next)) picked.dated[key] = { ...visit, next }
    }
    const ahead = orders.some(({ next }) => isSure(next) && next.sortDate! >= today)
    const unsure = orders.filter((order) => order.next.sortDate === null)
    const early = unsure.find((order) => order.due !== undefined)
    const shown = early ?? (ahead ? undefined : (unsure.findLast((order) => rank(w, order.next) > 0) ?? unsure[unsure.length - 1]))
    if (shown) picked.undecided[chart] = { ...shown.visit, next: shown.next }
  }
  return picked
}
