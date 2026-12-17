import { todayInKorea } from '@/lib/analytics/dates'
import { dueAtOf, isPast, koreaParts, stampLabel } from '@/lib/kakao/when'
import type { FollowupView } from '@/types/patients'
import { isMobile, revisitSource } from './revisit'

// F/U 명단 [카톡 보내기] 줄 계산(spec kakao-alimtalk REQ-11317, design.md 3-4) [환자 자료 구역]. 순수 함수다. 정기 주사는 recallSend다.
// 도구가 이미 가진 보기 모양에서 오실 날 하루의 줄을 골라, 그날 예약 · 이미 만든 줄과 견줘 보낼 수 없는 까닭을 붙인다.
// 서버로 가는 값은 kakaoItems의 두 칸(차트번호 · 문구 id)뿐이다: 이름 · 전화 · 원장님이 쓴 말은 화면에만 있고, 번호는 여기서 가려 전체 번호가 줄에 없다

/** 보낼 때(lib/storage/kakao의 KakaoWhen과 같은 글) */
export type KakaoPickWhen = 'pre' | 'day' | 'now'
export type KakaoPickTimes = { preAt: string; dayAt: string }
/** 그날 산 예약이 있는 차트번호와 이미 만든 줄(lib/storage/kakao listDayPeople의 답) */
export type KakaoPickPeople = { appts: readonly string[]; made: readonly { chart: string; dueAt: string }[] }
export type KakaoPickView = Pick<FollowupView, 'rows'>
/** 보낼 수 없는 까닭: 그날 예약 있음 · 이미 만듦 · 휴대폰 아님(번호 없음 포함) · 차트번호가 숫자가 아님 */
export type KakaoPickWhy = { kind: 'appt' | 'made' | 'phone' | 'chart'; text: string }
export type KakaoPickRow = {
  chart: string
  name: string
  /** 가린 번호. 번호가 없으면 빈 글 */
  phone: string
  /** 구분(주사 · F/U) */
  kind: string
  template: 'inj' | 'fu'
  /** 원장님이 쓴 말 */
  note: string
  why: KakaoPickWhy | null
}

// DB가 받는 차트번호 꼴. 한 줄이라도 틀리면 요청이 통째로 거절된다
export const CHART = /^[0-9]{1,10}$/
const WHENS: readonly KakaoPickWhen[] = ['pre', 'day', 'now']

const monthDay = (ymd: string) => `${Number(ymd.slice(5, 7))}월 ${Number(ymd.slice(8, 10))}일`
/** 같은 분인지 견주는 열쇠: 앞뒤 빈칸과 앞자리 0을 뺀다(F/U 전화 찾기 chartKeys와 같은 규칙) */
export const personKey = (chart: string) => chart.trim().replace(/^0+(?=.)/, '')
const joined = (a: string, b: string, by: string) => (a.split(by).includes(b) ? a : `${a}${by}${b}`)

/** 가린 번호 `010-****-1234` · `051-***-1105`(도우미 KakaoPhones.Mask와 같은 꼴). 숫자가 7자리도 안 되면 빈 글 */
export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '')
  if (digits.length < 7) return ''
  const head = digits.startsWith('02') || !digits.startsWith('0') || digits.length < 9 ? 2 : 3
  const stars = digits.length === 8 || digits.length - head - 4 >= 4 ? 4 : 3
  return `${digits.slice(0, head)}-${'*'.repeat(stars)}-${digits.slice(-4)}`
}

/** '받는 분 더하기' 칸에 친 글(spec kakao-add-easy AC-15401.2). none = 아직 찾을 수 없는 글과 그 까닭 */
export type KakaoWant = { kind: 'chart'; chart: string } | { kind: 'phone'; digits: string } | { kind: 'name'; name: string } | { kind: 'none'; why: string }

/** 숫자만 10자리까지 = 차트번호, 01로 시작하는 10 · 11자리 = 휴대폰, 그 밖 = 이름(두 글자부터). 01로 시작하면 덜 친 휴대폰일 수 있어 차트번호로 보지 않는다 */
export function wantOf(text: string): KakaoWant {
  const own = text.normalize('NFC').trim()
  const digits = own.replace(/[-. ]/g, '')
  if (/^01\d*$/.test(digits)) {
    if (/^01[016789]\d{7,8}$/.test(digits)) return { kind: 'phone', digits }
    return { kind: 'none', why: '휴대폰 번호를 끝까지 확인해 주세요. 01로 시작하는 차트번호는 이름으로 찾아 주세요.' }
  }
  if (CHART.test(own)) return { kind: 'chart', chart: own }
  if (/^[가-힣a-zA-Z· ]{2,20}$/.test(own)) return { kind: 'name', name: own }
  return { kind: 'none', why: '이름 두 글자 이상, 차트번호, 휴대폰 번호 가운데 하나를 적어 주세요.' }
}

type Found = Omit<KakaoPickRow, 'phone' | 'why'> & { phone: string }

/** 오실 날의 줄(이름 차례, 전화는 아직 그대로). 리비짓 칸과 같은 고르기다: 예정(조건부 아님)만 */
function dayRows(view: KakaoPickView, day: string): Found[] {
  const { rows } = revisitSource('followup', { rows: view.rows, undecided: [] }, day, false)
  return rows.map(({ chart, name, phone, visitKind, note }) => ({ chart, name, phone, kind: visitKind ?? '', template: visitKind === '주사' ? 'inj' : 'fu', note }))
}

/** 이미 만든 줄의 글. 시험판은 환자에게 나가지 않으므로(내 번호로만이면 시험 번호로 감) '보냄'이라고 적지 않는다(design.md 9절 15) */
function madeText(dueAt: string, day: string, now: Date): string {
  return isPast(dueAt, now) ? `${monthDay(koreaParts(dueAt)?.day ?? day)} 시험 · 환자에게 안 나감` : `${stampLabel(dueAt)} 시험 대기`
}

/** 그날 오실 분. 같은 분이 두 줄이면 한 줄로 합친다 — 한 분께 두 번 가지 않는다 */
export function kakaoPick(view: KakaoPickView, day: string, people: KakaoPickPeople, now: Date): KakaoPickRow[] {
  const merged = new Map<string, Found>()
  for (const row of dayRows(view, day)) {
    const found = { ...row, chart: row.chart.trim() }
    const key = personKey(found.chart)
    const first = merged.get(key)
    merged.set(
      key,
      first
        ? {
            ...first,
            kind: joined(first.kind, found.kind, ', '),
            note: joined(first.note, found.note, ' / '),
            template: first.template === 'inj' ? 'inj' : found.template,
          }
        : found,
    )
  }
  const appts = new Set(people.appts.map(personKey))
  const made = new Map(people.made.map(({ chart, dueAt }) => [personKey(chart), dueAt]))
  const whyOf = (key: string, { chart, phone }: Found): KakaoPickWhy | null => {
    if (!CHART.test(chart)) return { kind: 'chart', text: '차트번호가 숫자가 아니에요' }
    if (appts.has(key)) return { kind: 'appt', text: '예약 있음 · 예약 안내에 있어요' }
    const due = made.get(key)
    if (due !== undefined) return { kind: 'made', text: madeText(due, day, now) }
    return isMobile(phone) ? null : { kind: 'phone', text: '휴대폰이 아니에요' }
  }
  return [...merged].map(([key, row]) => ({ ...row, phone: maskPhone(row.phone), why: whyOf(key, row) }))
}

/** 서버로 보낼 값: 고른 분(까닭이 없고 빼지 않은 줄)의 차트번호 · 문구 id. off = 뺀 차트번호 */
export function kakaoItems(rows: readonly KakaoPickRow[], off: ReadonlySet<string>): { chart: string; template: string }[] {
  return rows.filter((row) => row.why === null && !off.has(row.chart)).map(({ chart, template }) => ({ chart, template }))
}

/** 이미 지난 때인가(고를 수 없다, design.md 9절 9). '지금'은 늘 된다 */
export function isLate(when: KakaoPickWhen, day: string, times: KakaoPickTimes, now: Date): boolean {
  return when !== 'now' && isPast(dueAtOf(day, when, times), now)
}

/** 쓸 보낼 때: 고른 것 그대로, 지났으면 전날 → 당일 → 지금 차례로 남은 첫 때 */
export function kakaoWhen(wanted: KakaoPickWhen, day: string, times: KakaoPickTimes, now: Date): KakaoPickWhen {
  return [wanted, ...WHENS].find((when) => !isLate(when, day, times, now))!
}

/** 보내는 단추 글: `2명 오늘 20:00에 보내기` · `2명 12월 15일 08:00에 보내기` · `2명 지금 보내기`(design.md 9절 9) */
export function sendText(count: number, when: KakaoPickWhen, day: string, times: KakaoPickTimes, now: Date): string {
  if (when === 'now') return `${count}명 지금 보내기`
  const due = koreaParts(dueAtOf(day, when, times))
  const at = due !== null && due.day === todayInKorea(now) ? `오늘 ${due.time}` : stampLabel(dueAtOf(day, when, times))
  return `${count}명 ${at}에 보내기`
}
