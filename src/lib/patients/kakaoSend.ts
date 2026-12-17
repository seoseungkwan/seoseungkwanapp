import { addDays, todayInKorea } from '@/lib/analytics/dates'
import { templateMark } from '@/lib/kakao/talk'
import { templateValues, type KakaoValues } from '@/lib/kakao/template'
import { maskName } from '@/lib/kakao/view'
import { apptLabel, sentDay, stampLabel } from '@/lib/kakao/when'
import type { KakaoSendLine, KakaoSettings, KakaoSrc, KakaoTemplate, SolapiTemplate } from '@/types/kakao'
import type { FollowupView, RecallRow, ReservationRow, RevisitGcalRow } from '@/types/patients'
import { CHART, maskPhone, personKey } from './kakaoPick'
import { isMobile, revisitSource } from './revisit'

// 환자 탭 명단 넷에서 환자에게 카톡 보내기(spec kakao-fu-send REQ-15004 · 15005, design.md 4 · 7절) [환자 자료 구역]. 순수 함수다.
// 명단마다 다른 줄을 같은 모양(SendSource)으로 바꾸고, 이미 보낸 것 · 예약 · 고른 문구와 견줘 보낼 수 없는 까닭을 붙인다(sendRows).
// 서버로 가는 값은 차트번호 · 날 · 문구 id · 명단 종류뿐이다(components/patients/useKakaoSend). 비트 번호는 가리고, 직접 입력 번호는 도우미가 만든 식별값만 서버로 보낸다.
// 명단에 없는 분을 더한 줄(addedRows, spec kakao-add-easy)은 어느 명단에서든 종류 fu다 — DB가 직접 입력 식별값을 fu에서만 받는다.
// 여기서 거르는 것은 보기 좋으라고 하는 것이고, 진짜 막는 것은 DB 함수 kakao_send_claim과 도우미다

export type SendTone = 'neutral' | 'positive' | 'negative' | 'warning'
export type SendWhy = { tone: SendTone; text: string }

/** 명단의 한 줄(같은 분 · 같은 날은 이미 하나). keys = 간 뒤에 표시할 명단 줄 열쇠 */
export type SendSource = {
  /** 이 칸에서 더한 분 */
  manual?: boolean
  /** 사용자가 직접 입력한 번호. 확인 후 PC 도우미로만 전달한다. chart에는 중복 확인용 식별값만 둔다. */
  directPhone?: string
  keys: string[]
  name: string
  /** 없으면 빈 글 */
  chart: string
  /** 가린 번호. 번호가 없으면 빈 글 */
  phone: string
  mobile: boolean
  day: string
  /** 예약 시각 HH:MM. 예정일 명단은 빈 글 */
  time: string
  /** 구분 · 예약 종류 · 주사 종류 */
  kind: string
  /** 원장님이 쓴 말 · 다음 예정일 글 */
  note: string
}
/** src = 차지할 종류. 한 표에 명단 줄(그 명단의 종류)과 더한 줄(fu)이 함께 있어 줄마다 싣는다 */
export type SendRow = SendSource & { src: KakaoSrc; key: string; why: SendWhy | null }

/** 견줄 것: 그 날들에 이미 보낸 줄 · 그날 산 예약이 있는 차트번호 · 오늘 · 고른 문구가 지난 예정일 안내(late)인가 */
export type SendSeen = {
  sends: readonly KakaoSendLine[]
  appts: readonly string[]
  today: string
  late: boolean
  /** 차지할 때 DB가 예약이 있다고 한 줄(열쇠) */
  booked?: ReadonlySet<string>
  /** 도우미에 물은 비트 이름(차트번호 → 이름). 구글 예약 명단만 견준다 — 없으면 아무도 못 고른다 */
  names?: ReadonlyMap<string, string>
}

// 서버가 받는 날(kakao_send_claim): 오늘에서 730일 전부터 366일 뒤까지
const OLDEST_DAYS = 730
export const FARTHEST_DAYS = 366
export const KAKAO_PRICE = 13

const LIST_NAME: Record<KakaoSrc, string> = { fu: 'F/U 명단', res: '예약 문자 명단', gcal: '구글 예약 명단', recall: '정기 주사 명단' }
const FIRST: Record<KakaoSrc, string> = { fu: 'fu', res: 'pre', gcal: 'pre', recall: 'inj' }
/** 표의 가운데 · 오른쪽 칸 이름(시안) */
export const COLUMNS: Readonly<Record<KakaoSrc, readonly string[]>> = {
  fu: ['구분', '원장님이 쓴 말'],
  res: ['예약 시각'],
  gcal: ['예약 시각', '종류'],
  recall: ['종류', '다음 예정일'],
}
/** 날 앞의 이름. 정기 주사는 저마다 자기 예정일이라 없다 */
export const DAY_WORD: Readonly<Record<KakaoSrc, string | null>> = { fu: '오실 날', res: '예약 날짜', gcal: '예약 날짜', recall: null }
/** 간 분께 저절로 찍는 명단의 표시. 구글 예약 명단에는 표시 칸이 없다 */
export const MARK_WORD: Readonly<Record<KakaoSrc, '연락함' | '보냄' | null>> = { fu: '연락함', res: '보냄', gcal: null, recall: '보냄' }

const NO_NAME = '이름 없음'
const joined = (a: string, b: string, by: string) => (b === '' || a.split(by).includes(b) ? a : a === '' ? b : `${a}${by}${b}`)
const contact = (phone: string) => ({ phone: maskPhone(phone), mobile: isMobile(phone) })

/** 같은 분 · 같은 날을 한 줄로. 예약은 이른 시각이 남는다. 차트번호가 없으면 같은 분인지 모르므로 합치지 않는다 */
function merged(rows: readonly SendSource[]): SendSource[] {
  const found = new Map<string, SendSource>()
  for (const row of rows) {
    const key = keyOf(row)
    const first = found.get(key)
    if (first === undefined) {
      found.set(key, row)
      continue
    }
    const early = row.time !== '' && (first.time === '' || row.time < first.time) ? row : first
    found.set(key, { ...early, keys: [...first.keys, ...row.keys], kind: joined(first.kind, row.kind, ', '), note: joined(first.note, row.note, ' / ') })
  }
  return [...found.values()]
}

const personOf = ({ chart, keys }: Pick<SendSource, 'chart' | 'keys'>) => (chart === '' ? `n:${keys[0]}` : `c:${personKey(chart)}`)
/** 줄 열쇠: 같은 분 · 같은 날이면 같다 */
export const keyOf = (row: Pick<SendSource, 'chart' | 'keys' | 'day'>): string => `${personOf(row)}|${row.day}`

// ── 명단 넷 → 같은 모양 ────────────────────────────────────

/** F/U 명단: 그날 오실 예정(조건부 아님)인 줄. 리비짓 칸 · 시험 칸과 같은 고르기다 */
export function followupSend(view: Pick<FollowupView, 'rows'>, day: string): SendSource[] {
  const { rows } = revisitSource('followup', { rows: view.rows, undecided: [] }, day, false)
  return merged(rows.map(({ key, chart, name, phone, visitKind, note }) => ({ keys: [key], name: name || NO_NAME, chart: chart.trim(), ...contact(phone), day, time: '', kind: visitKind ?? '', note })))
}

/** 예약 문자 명단: 차트번호와 예약 시각은 줄 열쇠 s|차트번호|yyyyMMddHHmm에 있다(줄의 시각 글은 '오전 9:30' 꼴이다) */
export function reservationSend(rows: readonly ReservationRow[], day: string): SendSource[] {
  return merged(
    rows.map(({ key, name, phone }) => {
      const [, chart = '', at = ''] = key.split('|')
      const time = /^\d{12}$/.test(at) ? `${at.slice(8, 10)}:${at.slice(10, 12)}` : ''
      return { keys: [key], name: name || NO_NAME, chart: chart.trim(), ...contact(phone), day, time, kind: '', note: '' }
    }),
  )
}

/** 구글 예약 명단 */
export function gcalSend(rows: readonly RevisitGcalRow[], day: string): SendSource[] {
  return merged(rows.map(({ key, name, chart, phone, time, items }) => ({ keys: [key], name: name || NO_NAME, chart: chart.trim(), ...contact(phone), day, time, kind: items, note: '' })))
}

/** 정기 주사 명단: 저마다 자기 다음 예정일이 보낼 날이다 */
export function recallSendRows(rows: readonly RecallRow[]): SendSource[] {
  return merged(
    rows.map(({ key, name, chart, phone, due, label, status }) => ({
      keys: [key],
      name: name || NO_NAME,
      chart: chart.trim(),
      ...contact(phone),
      day: due,
      time: '',
      kind: label,
      note: `${apptLabel(due, null)} · ${status}`,
    })),
  )
}

// ── 보낼 수 없는 까닭 ──────────────────────────────────────

/** 이미 보낸 줄 → 까닭. 안 간 것이 분명한 줄(fail)만 다시 고를 수 있다 — 카톡을 안 쓰는 번호는 다시 보내도 같다(DB와 같은 규칙) */
function sentWhy(line: KakaoSendLine, src: KakaoSrc, today: string): SendWhy | null {
  if (line.state === 'fail') return line.code === 'E-KAKAO-NOTALK' ? { tone: 'negative', text: '못 보냄 · 카톡을 안 쓰는 번호예요' } : null
  if ((line.state !== 'sent' && line.state !== 'arrived') || line.doneAt === null) return { tone: 'warning', text: '보냈는지 확인이 안 돼요' }
  if (line.src === null || line.src === src) return { tone: 'positive', text: `${stampLabel(line.doneAt)} 보냄` }
  const on = todayInKorea(new Date(line.doneAt))
  return { tone: 'positive', text: `${on === today ? '오늘' : sentDay(on)} ${LIST_NAME[line.src]}에서 보냄` }
}

/** 고른 문구로 보낼 수 있는 날인가: 지난 예정일은 late만, 오늘부터는 late가 아닌 것만(DB와 같은 규칙) */
const fits = (day: string, { today, late }: SendSeen) => day < today === late

function dayWhy(day: string, seen: SendSeen): SendWhy | null {
  if (day < addDays(seen.today, -OLDEST_DAYS)) return { tone: 'negative', text: '예정일이 2년 넘게 지났어요' }
  if (day > addDays(seen.today, FARTHEST_DAYS)) return { tone: 'negative', text: '예정일이 1년 넘게 남았어요' }
  if (fits(day, seen)) return null
  return seen.late ? { tone: 'neutral', text: '예정일이 아직 안 지났어요' } : { tone: 'warning', text: '예정일이 지났어요 · 지난 예정일 안내로 보내요' }
}

function noChartWhy(src: KakaoSrc): SendWhy {
  if (src === 'res') return { tone: 'neutral', text: '비트에 번호가 없어요' }
  if (src === 'gcal') return { tone: 'neutral', text: '신환 · 비트에 번호가 없어요' }
  return { tone: 'negative', text: '차트번호가 숫자가 아니에요' }
}

const compact = (name: string) => name.normalize('NFC').replace(/\s/gu, '')
/**
 * 구글 예약에 손으로 적은 이름과 그 차트의 비트 이름(모르면 undefined)이 같은가(AC-15004.6). 같으면 null.
 * 차트번호를 잘못 적은 예약이면 남의 휴대폰으로 나가므로, 확인이 안 되면 막는다
 */
export function nameWhy(name: string, bit: string | undefined): SendWhy | null {
  const own = compact(name)
  const real = compact(bit ?? '')
  // 보이는 글자가 없으면('○○' = 이름 모름) 견줄 수 없다
  if (own === '' || name === NO_NAME || real.replace(/○/g, '') === '') return { tone: 'warning', text: '비트 이름을 확인하지 못했어요' }
  return own === real || (real.includes('○') && maskName(own) === real) ? null : { tone: 'negative', text: '비트 이름과 달라요' }
}

/** 표의 줄. 같은 분이 여러 날에 있으면(정기 주사) 고른 문구로 보낼 수 있는 이른 날 한 줄만이다 — 한 분께 한 통 */
export function sendRows(src: KakaoSrc, list: readonly SendSource[], seen: SendSeen): SendRow[] {
  const people = new Map<string, SendSource>()
  for (const row of list) {
    const person = personOf(row)
    const known = people.get(person)
    const better = known !== undefined && (fits(row.day, seen) === fits(known.day, seen) ? row.day < known.day : fits(row.day, seen))
    if (known === undefined || better) people.set(person, row)
  }
  const lines = new Map(seen.sends.map((line) => [`c:${personKey(line.chart)}|${line.day}`, line]))
  const booked = new Set(seen.appts.map(personKey))
  const whyOf = (row: SendSource): SendWhy | null => {
    if (row.chart === '') return noChartWhy(src)
    if (!(row.directPhone && /^n:@[0-9a-f]{24}$/.test(row.chart)) && !CHART.test(row.chart)) return { tone: 'negative', text: '차트번호가 숫자가 아니에요' }
    const line = lines.get(keyOf(row))
    const sent = line === undefined ? null : sentWhy(line, src, seen.today)
    if (sent !== null) return sent
    const name = src === 'gcal' ? nameWhy(row.name, seen.names?.get(row.chart)) : null
    if (name !== null) return name
    if (booked.has(personKey(row.chart)) || seen.booked?.has(keyOf(row))) return { tone: 'neutral', text: '구글 예약 명단에 있어요' }
    if (row.phone === '') return { tone: 'negative', text: '번호를 못 찾았어요' }
    if (!row.mobile) return { tone: 'negative', text: '휴대폰이 아니에요' }
    return dayWhy(row.day, seen)
  }
  return [...people.values()].map((row) => ({ ...row, src, key: keyOf(row), why: whyOf(row) }))
}

// ── 명단에 더한 분(spec kakao-add-easy) ────────────────────

/** 비트에서 찾은 분, 또는 직접 적은 번호(digits, 이때 chart는 도우미가 만든 식별값)의 줄. 명단 줄 열쇠가 없어 명단에 아무것도 표시하지 않는다 */
export function addedSource({ name, chart, mask }: { name: string; chart: string; mask: string }, day: string, digits?: string): SendSource {
  return { manual: true, ...(digits !== undefined && { directPhone: digits }), keys: [], name, chart, phone: mask, mobile: true, day, time: '', kind: '', note: '' }
}

type Contact = Pick<SendSource, 'phone' | 'directPhone'>
/** 한쪽만 직접 적은 번호이고 가린 번호가 같다: 같은 분일 수 있는데 차트번호가 없어 서버는 모른다 */
const sameEnd = (a: Contact, b: Contact) => a.phone !== '' && a.phone === b.phone && (a.directPhone === undefined) !== (b.directPhone === undefined)

/** 이미 표에 있는 분인가. same = 차트번호가 같거나 가린 번호와 이름이 모두 같다, 거짓이면 끝 번호만 같아 같은 분인지 모른다 */
export function twinOf<Row extends SendSource>(rows: readonly Row[], one: SendSource): { row: Row; same: boolean } | null {
  const known = rows.find((row) => personOf(row) === personOf(one)) ?? rows.find((row) => sameEnd(row, one) && compact(row.name) === compact(one.name))
  if (known !== undefined) return { row: known, same: true }
  const row = rows.find((other) => sameEnd(other, one))
  return row === undefined ? null : { row, same: false }
}

export type AddedSeen = Pick<SendSeen, 'sends' | 'today' | 'booked'> & {
  /** 날 → 그날 산 예약이 있는 차트번호. 없는 날은 보낸 기록도 아직 못 읽은 것이다 */
  appts: ReadonlyMap<string, readonly string[]>
  /** 고른 문구 */
  template: Pick<KakaoTemplate, 'id' | 'talk'> | null
  /** 보내기 바로 전에 다시 보니 비트의 이름 · 번호가 달라진 줄(열쇠) */
  changed?: ReadonlySet<string>
}

/** 더한 분의 줄. 명단(list)에도 있는 분은 빼서 명단 줄 하나만 남긴다 */
export function addedRows(added: readonly SendSource[], list: readonly SendSource[], { template, appts, changed, ...seen }: AddedSeen): SendRow[] {
  const listed = new Set(list.map(personOf))
  const own = added.filter((row) => !listed.has(personOf(row)))
  const whyOf = (row: SendRow): SendWhy | null => {
    // 종류 fu로는 지난 날 · 지난 예정일 안내를 보낼 수 없다(DB와 같은 규칙)
    if (row.day < seen.today) return { tone: 'warning', text: '날짜가 지났어요 · 빼고 다시 더해 주세요' }
    if (template?.id === 'late') return { tone: 'neutral', text: '지난 예정일 안내는 직접 더한 분께 보낼 수 없어요' }
    if (template?.talk && Object.values(template.talk.vars).includes('진료항목')) return { tone: 'neutral', text: '이 문구에 넣을 진료항목이 없어요' }
    if (changed?.has(row.key)) return { tone: 'negative', text: '비트의 이름이나 번호가 달라졌어요 · 빼고 다시 더해 주세요' }
    if (row.directPhone !== undefined && [...list, ...own].some((other) => sameEnd(other, row))) return { tone: 'warning', text: '끝 번호가 같은 분이 명단에 있어요' }
    return appts.has(row.day) ? null : { tone: 'neutral', text: '보낸 기록을 확인하는 중이에요' }
  }
  return own.flatMap((one) =>
    // 지난 날 까닭은 위에서 따로 붙인다: late를 날에 맞춰 sendRows의 정기 주사 글이 나오지 않게 한다
    sendRows('fu', [one], { ...seen, appts: appts.get(one.day) ?? [], late: one.day < seen.today }).map((row) => ({ ...row, why: row.why ?? whyOf(row) })),
  )
}

// ── 표의 칸 ────────────────────────────────────────────────

/** COLUMNS와 짝인 칸 글 */
export function cellsOf(src: KakaoSrc, { time, kind, note }: Pick<SendRow, 'time' | 'kind' | 'note'>): string[] {
  if (src === 'res') return [time]
  return src === 'gcal' ? [time, kind] : [kind, note]
}
export const phoneText = (src: KakaoSrc, phone: string): string => phone || (src === 'res' ? '번호 없음' : '—')
/** 문구 칸 글: 이름 뒤 ' 안내'를 뺀다 */
export const shortName = (name: string): string => name.replace(/ 안내$/, '')

// ── 문구 고르기 ────────────────────────────────────────────

export type SendChoice = { id: string; name: string; /** 고를 수 없는 까닭 */ why: string | null }

/** solapi = 솔라피에 있는 문구(못 읽었으면 빈 목록 — 심사 중인지 모른다) */
export function choices(templates: readonly KakaoTemplate[], src: KakaoSrc, solapi: readonly Pick<SolapiTemplate, 'name' | 'state'>[] = []): SendChoice[] {
  const whyOf = (template: KakaoTemplate): string | null => {
    if (template.talk === null || template.solapiId === null) return templateMark(template, solapi) === 'wait' ? '심사 중' : '솔라피 문구를 잇지 않았어요'
    if (template.id === 'late' && src !== 'recall') return '정기 주사 명단에서만 써요'
    return src !== 'gcal' && Object.values(template.talk.vars).includes('진료항목') ? '이 명단에 없는 값이 들어가요' : null
  }
  return templates.map((template) => ({ id: template.id, name: template.name, why: whyOf(template) }))
}

/** 처음 문구. 그 문구를 지웠으면 고를 수 있는 첫 문구, 그것도 없으면 null */
export function firstTemplate(templates: readonly KakaoTemplate[], src: KakaoSrc): string | null {
  if (templates.some(({ id }) => id === FIRST[src])) return FIRST[src]
  return choices(templates, src).find(({ why }) => why === null)?.id ?? null
}

/** 그분 카톡에 들어갈 값. 종류(진료항목)는 구글 예약에만 있다 */
export function valuesOf(src: KakaoSrc, row: Pick<SendRow, 'name' | 'day' | 'time' | 'kind'>, clinic: { name: string; tel: string | null }): KakaoValues {
  const clock = /^(\d{2}):(\d{2})$/.exec(row.time)
  return templateValues({
    name: row.name,
    hospital: clinic.name,
    tel: clinic.tel,
    day: row.day,
    start: clock === null ? null : Number(clock[1]) * 60 + Number(clock[2]),
    kinds: src === 'gcal' ? row.kind : null,
  })
}

// ── 단추 · 확인 · 결과 글 ──────────────────────────────────

export const sendButtonText = (count: number): string => (count === 0 ? '보낼 분을 체크해 주세요' : `${count}명에게 카톡 보내기`)

/** 켠 첫날은 5명까지(하루 한도가 더 작으면 그 수). DB가 막는 수와 같은 셈이다 */
export function limitText(sent: number, { liveDay, dayLimit }: Pick<KakaoSettings, 'liveDay' | 'dayLimit'>, today: string): string {
  const firstDay = liveDay === null || liveDay >= today
  return `오늘 ${sent}명 보냄 · ${firstDay ? `첫날이라 ${Math.min(dayLimit, 5)}명까지` : `하루 ${dayLimit}명까지`}`
}

export type SendConfirm = { title: string; names: string; template: string; price: string; button: string }
/** 더한 분은 명단에 없던 분이라 누구에게 어느 번호로 가는지 함께 보인다(AC-15403.2). 정기 주사 명단에서는 고른 날도 */
export function confirmOf(src: KakaoSrc, rows: readonly (Pick<SendRow, 'name' | 'day'> & Partial<SendRow>)[], templateName: string): SendConfirm {
  const count = rows.length
  const word = DAY_WORD[src]
  const days = rows.some(({ manual }) => manual) ? '저마다 자기 날' : '저마다 자기 다음 예정일'
  const whoOf = ({ name, manual, directPhone, chart, phone, day }: (typeof rows)[number]) =>
    manual ? [name, directPhone === undefined ? `차트 ${chart}` : '직접 입력', phone, ...(word === null ? [apptLabel(day, null)] : [])].join(' · ') : name
  return {
    title: `${count}명에게 진짜 카톡을 보낼까요?`,
    names: rows.map(whoOf).join(', '),
    template: `${templateName} · ${word === null ? days : `${word} ${apptLabel(rows[0]!.day, null)}`}`,
    price: `약 ${(count * KAKAO_PRICE).toLocaleString('en-US')}원 (한 통 ${KAKAO_PRICE}원, 부가세 별도)`,
    button: `${count}명에게 보내기`,
  }
}
export const warningOf = (src: KakaoSrc): string =>
  src === 'res' || src === 'gcal' ? '리비짓에도 있는 예약이면 리비짓 예약 안내까지 두 번 받아요.' : '이분들을 리비짓 캘린더에도 올렸다면 리비짓 카톡까지 두 번 받아요.'
/** 더한 분이 있을 때 확인 창에 함께 보인다 */
export const ADDED_WARNING = '직접 더한 분은 이름과 번호, 날짜를 한 번 더 확인해 주세요.'

/** 보낸 수 · 카톡을 안 쓰는 번호 · 비트에 휴대폰이 없음 · 이미 보냈거나 예약이 있음 · 멈춰서 보내지 않은 수 */
export type SendTally = { sent: number; noTalk: number; noPhone: number; booked: number; left: number }
/** copy: 못 간 분이 그 명단의 [명단 복사]에 있는가(구글 예약 명단에는 단추가 없고, 더한 분은 명단에 없다) */
export function resultText({ sent, noTalk, noPhone, booked, left }: SendTally, mark: string | null, copy = true): { head: string; rest: string } {
  const rest = [
    sent > 0 && mark !== null && `명단의 ‘${mark}’도 저절로 표시했어요.`,
    noTalk > 0 && `${noTalk}명은 카톡을 안 쓰는 번호라 못 보냈어요. ${noTalk > 1 ? '그분들은' : '그분은'} ${copy ? '[명단 복사]로 문자를 보내' : '문자로 알려'} 주세요.`,
    noPhone > 0 && `${noPhone}명은 비트에서 휴대폰 번호를 찾지 못해 못 보냈어요.`,
    booked > 0 && `${booked}명은 이미 보냈거나 예약이 있어 보내지 않았어요.`,
    left > 0 && `남은 ${left}명은 보내지 않았어요.`,
  ]
  return { head: sent > 0 ? `${sent}명에게 보냈어요.` : '보낸 분이 없어요.', rest: rest.filter(Boolean).join(' ') }
}
