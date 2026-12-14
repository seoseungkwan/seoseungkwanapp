import { todayInKorea } from '@/lib/analytics/dates'
import { errorInfo, isErrorCode } from '@/lib/errors'
import type { KakaoKept, KakaoMode, KakaoMsg, KakaoPerson, KakaoSettings, KakaoSmsType, KakaoStage, KakaoState } from '@/types/kakao'
import { dayWord, dueAtOf, dueLabel, isPast, koreaParts } from './when'

// 카톡알림 화면 셈(spec kakao-alimtalk REQ-11302 · REQ-11304, design.md 3-1 · 4절). 순수 함수만 — 글은 시안 · 명세 글 그대로다.

/** 굵게 섞인 글: 짝수 자리 보통, 홀수 자리 굵게 */
export type RichText = readonly string[]
/** 칩 색(components/ui/classes.ts ds.chip의 이름) */
export type KakaoTone = 'neutral' | 'positive' | 'negative' | 'warning'

/** 문구 칸 글(design.md 4절 끝) */
export const STAGE_LABEL: Readonly<Record<KakaoStage, string>> = { ok: '확정 안내', pre: '전날 안내', day: '당일 안내', one: '예정일 안내', late: '지난 예정일 안내', test: '시험', send: '명단에서 보냄' }

/** 방식 칩(예약 창 '카톡 안내' · 환자 탭 시험 칸). 'live'에서도 예약에서 저절로 만든 줄은 기록만 남는다 */
export const MODE_CHIP: Readonly<Record<KakaoMode, string>> = { rec: '시험 중 · 기록만', me: '시험 중 · 내 번호로만', live: '기록만' }
/** '환자에게 보내기'를 켠 의원인가(spec kakao-fu-send) */
export const isLive = (settings: Pick<KakaoSettings, 'enabled' | 'mode'> | null): boolean => settings !== null && settings.enabled && settings.mode === 'live'

const STAGE_ORDER: readonly KakaoStage[] = ['ok', 'pre', 'day', 'one', 'late', 'test', 'send']
const comma = (n: number) => n.toLocaleString('en-US')

// ── 도우미가 준 이름 · 가린 번호 ───────────────────────────

/** 비트 PC 도우미의 people 답을 찾기 쉽게 한 것. 비트 PC가 아니면 null을 넘긴다 */
export type KakaoPhones = { people: ReadonlyMap<string, KakaoPerson>; kept: ReadonlyMap<string, string> }

export function phonesOf(people: readonly KakaoPerson[], kept: readonly KakaoKept[]): KakaoPhones {
  return { people: new Map(people.map((p) => [p.chart, p])), kept: new Map(kept.map((k) => [k.apptId, k.mask])) }
}

/** 휴대폰 칸. missing = 빨간 '번호 없음', need = 번호를 넣어야 하는 신환(차트번호 없고 이 PC에 넣은 번호도 없음, AC-11302.6) */
export function phoneView(msg: Pick<KakaoMsg, 'chart' | 'apptId'>, phones: KakaoPhones | null): { text: string; missing: boolean; need: boolean } {
  if (msg.chart === null) {
    const mask = msg.apptId === null ? undefined : phones?.kept.get(msg.apptId)
    return mask === undefined ? { text: '번호 없음', missing: true, need: true } : { text: mask, missing: false, need: false }
  }
  if (phones === null) return { text: '비트 PC에서 보여요', missing: false, need: false }
  const found = phones.people.get(msg.chart)
  if (found === undefined) return { text: '—', missing: false, need: false }
  return found.kind === 'n' ? { text: '번호 없음', missing: true, need: false } : { text: found.mask, missing: false, need: false }
}

/** 받는 분 칸: 이름 + '차트 1042' | '신환'. 이름 없는 줄(환자 탭에서 만든 줄)은 비트 이름, 없으면 '차트 2204' */
export function whoView(msg: Pick<KakaoMsg, 'chart' | 'name'>, phones: KakaoPhones | null): { name: string; sub: string } {
  if (msg.chart === null) return { name: msg.name ?? '', sub: '신환' }
  const chart = `차트 ${msg.chart}`
  const name = msg.name || phones?.people.get(msg.chart)?.name
  return name ? { name, sub: chart } : { name: chart, sub: '' }
}

/** 이름 가운데 가리기 '김○늘' · '김○'(화면 미리 보기용 — 시험 문자의 이름은 도우미가 같은 꼴로 가린다). 이름이 없으면 '○○' */
export function maskName(name: string): string {
  const chars = [...name.trim()]
  if (chars.length === 0) return '○○'
  if (chars.length === 1) return '○'
  return chars.length === 2 ? `${chars[0]}○` : `${chars[0]}${'○'.repeat(chars.length - 2)}${chars.at(-1)}`
}

// ── 보낼 카톡 ─────────────────────────────────────────────

/** 같은 보낼 때(분) + 같은 단계 한 묶음. count = 보낼 줄 수(보내지 않기를 누른 줄은 rows에만), need = 그 가운데 번호 필요 */
export type KakaoWaitGroup = { key: string; stage: KakaoStage; dueAt: string; title: string; note: string; count: number; need: number; rows: KakaoMsg[] }

const isWaiting = (msg: KakaoMsg) => msg.state === 'wait' || msg.state === 'going'

type DueMsg = { msg: KakaoMsg; minute: number }

/** 아직 보낼 줄 + 시각 전인 '보내지 않기' 줄(되돌릴 수 있음). 보낼 때를 못 읽는 줄과 명단에서 지금 보내는 줄(send)은 뺀다 */
function dueMsgs(msgs: readonly KakaoMsg[], now: Date): DueMsg[] {
  return msgs.flatMap((msg) => {
    if (msg.stage === 'send') return []
    if (!isWaiting(msg) && !(msg.state === 'skip' && !isPast(msg.dueAt, now))) return []
    const minute = Math.floor(new Date(msg.dueAt).getTime() / 60_000)
    return Number.isNaN(minute) ? [] : [{ msg, minute }]
  })
}

/** 보낼 카톡에서 그 줄을 보이는 날: 오실 날. 예정일이 지난 분처럼 오실 날이 보낼 날(한국)보다 앞이면 보낼 날이다(AC-11302.9) */
function listDay(msg: KakaoMsg): string {
  const due = koreaParts(msg.dueAt)?.day ?? msg.day
  return msg.day < due ? due : msg.day
}

const byVisit = (a: KakaoMsg, b: KakaoMsg) =>
  (a.start ?? Infinity) - (b.start ?? Infinity) || (a.name ?? a.chart ?? '').localeCompare(b.name ?? b.chart ?? '', 'ko') || (a.id < b.id ? -1 : 1)

function grouped(due: readonly DueMsg[], phones: KakaoPhones | null, now: Date): KakaoWaitGroup[] {
  const groups = new Map<string, { minute: number; stage: KakaoStage; rows: KakaoMsg[] }>()
  for (const { msg, minute } of due) {
    const key = `${minute}:${msg.stage}`
    const group = groups.get(key)
    if (group) group.rows.push(msg)
    else groups.set(key, { minute, stage: msg.stage, rows: [msg] })
  }
  return [...groups]
    .sort(([, a], [, b]) => a.minute - b.minute || STAGE_ORDER.indexOf(a.stage) - STAGE_ORDER.indexOf(b.stage))
    .map(([key, { stage, rows }]) => {
      const sending = rows.filter(isWaiting)
      const need = sending.filter((msg) => phoneView(msg, phones).need).length
      const dueAt = rows[0]!.dueAt
      return {
        key,
        stage,
        dueAt,
        title: `${dueLabel(dueAt, now)}에 보낼 ${STAGE_LABEL[stage]}`,
        note: need === 0 ? `${comma(sending.length)}건` : `${comma(sending.length)}건 · 번호 필요 ${comma(need)}명`,
        count: sending.length,
        need,
        rows: rows.sort(byVisit),
      }
    })
}

/** 처음 보일 오실 날: 남은 줄 가운데 가장 이른 날(AC-11302.7). 확정 안내 · 시험 줄은 만들자마자 처리되어 세지 않는다. 없으면 null */
export function waitDay(msgs: readonly KakaoMsg[], now: Date): string | null {
  const today = todayInKorea(now)
  const days = dueMsgs(msgs, now).flatMap(({ msg }) => (msg.stage === 'ok' || msg.stage === 'test' || listDay(msg) < today ? [] : [listDay(msg)]))
  return days.sort()[0] ?? null
}

/** 그날(day = 오실 날) 오실 분께 보낼 묶음을 이른 차례로(AC-11302.2). 예정일이 지난 분의 줄은 보낼 날에 있다 */
export function waitGroups(msgs: readonly KakaoMsg[], phones: KakaoPhones | null, now: Date, day: string): KakaoWaitGroup[] {
  return grouped(
    dueMsgs(msgs, now).filter(({ msg }) => listDay(msg) === day),
    phones,
    now,
  )
}

/** 요약 칸. unit = 값 뒤에 작게 붙는 글, warn = 노란 칸 */
export type KakaoTile = { label: string; value: string; unit: string; sub: string; warn: boolean }

type TileInput = {
  msgs: readonly KakaoMsg[]
  phones: KakaoPhones | null
  /** 오늘 끝난 줄 수(countDone) */
  done: number
  settings: Pick<KakaoSettings, 'preAt' | 'dayAt' | 'dayLimit'>
  now: Date
  /** 고른 오실 날 */
  day: string
}

/** 전날 · 당일 칸: 그날 오실 분의 남은 줄 수. 줄이 없으면 설정 시각에 0건이고, 그 시각이 지났으면 그렇다고 적는다 */
function stageTile(stage: 'pre' | 'day', { msgs, settings, now, day }: TileInput): KakaoTile {
  const waiting = dueMsgs(msgs, now).filter(({ msg }) => msg.stage === stage && msg.day === day && isWaiting(msg))
  const dueAt = waiting.sort((a, b) => a.minute - b.minute)[0]?.msg.dueAt ?? dueAtOf(day, stage, settings)
  const over = waiting.length === 0 && isPast(dueAt, now)
  return {
    label: dueLabel(dueAt, now),
    value: comma(waiting.length),
    unit: '건',
    sub: `${dayWord(day, todayInKorea(now))} 오실 분 · ${STAGE_LABEL[stage]}${over ? ' · 시각 지남' : ''}`,
    warn: false,
  }
}

/** 보낼 카톡 맨 위 네 칸(AC-11302.1) */
export function waitTiles(input: TileInput): KakaoTile[] {
  const { msgs, phones, done, settings, now, day } = input
  const shown = waitGroups(msgs, phones, now, day).flatMap((group) => group.rows)
  const need = new Set(shown.filter((msg) => isWaiting(msg) && phoneView(msg, phones).need).map((msg) => msg.person)).size
  const limit = comma(settings.dayLimit)
  return [
    stageTile('pre', input),
    stageTile('day', input),
    { label: '번호가 필요한 분', value: comma(need), unit: '명', sub: '신환이라 비트에 번호가 없어요', warn: need > 0 },
    { label: '오늘 기록한 수', value: comma(done), unit: `/ ${limit}건`, sub: `${limit}건을 넘으면 저절로 멈춰요`, warn: false },
  ]
}

// ── 보낸 기록 ─────────────────────────────────────────────

/** 하루 한도에 드는 끝난 상태(취소 · 보내지 않기 · 늦음 · 멈춤은 나가지도 기록되지도 않았다) */
const COUNTED: ReadonlySet<KakaoState> = new Set(['rec', 'sent', 'arrived', 'fail', 'unsure'])

/** 그날(한국 날짜) 끝난 줄 수 — '오늘 기록한 수'. 명단에서 보낸 줄은 한도가 따로라 세지 않는다(DB kakao_settle과 같다) */
export function countDone(msgs: readonly KakaoMsg[], day: string): number {
  return msgs.filter((msg) => msg.stage !== 'send' && COUNTED.has(msg.state) && koreaParts(msg.doneAt ?? msg.dueAt)?.day === day).length
}

/** 솔라피 한 통 값(원, 부가세 별도, 문자는 2026-12-12 · 알림톡 ATA는 2026-12-13 값표) */
const PRICE: Readonly<Record<KakaoSmsType, number>> = { SMS: 18, LMS: 45, ATA: 13 }
const isOut = (msg: KakaoMsg) => msg.state === 'sent' || msg.state === 'arrived'

/** '이번 주 기록만 138건 · 시험 문자 1건 · 실패 1건 · 취소 4건 · 쓴 돈 45원 (부가세 별도)'(AC-11304.2). 나간 카톡이 있으면 '시험 카톡 n건'을 따로 센다(AC-11326.3). 환자에게 보낸 것은 '카톡 n건'이다. period = 고른 기간 글 */
export function logSummary(period: string, msgs: readonly KakaoMsg[]): RichText {
  const count = (state: KakaoState) => comma(msgs.filter((msg) => msg.state === state).length)
  const out = msgs.filter(isOut)
  const sends = out.filter(({ stage }) => stage === 'send').length
  const talks = out.filter(({ stage, type }) => stage !== 'send' && type === 'ATA').length
  const spent = out.reduce((sum, { type }) => sum + (type === null ? 0 : PRICE[type]), 0)
  return [
    `${period} `,
    `기록만 ${count('rec')}건`,
    `${sends === 0 ? '' : ` · 카톡 ${comma(sends)}건`}${talks === 0 ? '' : ` · 시험 카톡 ${comma(talks)}건`} · 시험 문자 ${comma(out.length - talks - sends)}건 · 실패 ${count('fail')}건 · 취소 ${count('cancel')}건 · 쓴 돈 `,
    `${comma(spent)}원`,
    ' (부가세 별도)',
  ]
}

/** 환자가 아니라 시험 번호로 간 줄인가(받는 분 칸이 '시험 번호 · 내 휴대폰', AC-11304.4). 명단에서 환자에게 보낸 줄은 아니다 */
export function isTestText(msg: Pick<KakaoMsg, 'stage' | 'state'>): boolean {
  if (msg.stage === 'send') return false
  return msg.stage === 'test' || msg.state === 'sent' || msg.state === 'arrived' || msg.state === 'fail' || msg.state === 'unsure'
}

const CANCEL_NOTE: Readonly<Record<string, string>> = {
  cancel: '예약을 취소해서 같이 취소했어요',
  moved: '예약을 옮겨서 새 날짜로 다시 맞췄어요',
  came: '이미 오셔서 보내지 않았어요',
  noshow: '안 오신 예약이라 보내지 않았어요',
  gone: '구글 캘린더에서 지워져서 취소했어요',
  appt: '예약이 생겨서 예약 안내로 보내요',
  kind: '이 종류는 보내지 않기로 했어요',
}

export type KakaoStateView = { tone: KakaoTone; label: string; note: string }

/** 하루 10건은 시험 이야기다 — 환자에게 보내다 도우미 한도에 닿은 것은 '오늘 보낼 수 있는 수' 글로 */
export const sendCode = (code: string | null): string | null => (code === 'E-KAKAO-LIMIT' ? 'E-KAKAO-DAYMAX' : code)

/** 상태 → 칩 · 설명(design.md 4절 표). stage가 send면 시험이라고 하지 않는다. 대기 줄은 '시험 대기' | '번호 필요'(need = phoneView의 need) */
export function stateView(msg: Pick<KakaoMsg, 'state' | 'why' | 'type' | 'code'> & Partial<Pick<KakaoMsg, 'stage'>>, need = false): KakaoStateView {
  const live = msg.stage === 'send'
  switch (msg.state) {
    case 'wait':
    case 'going':
      if (live) return { tone: 'warning', label: '보내는 중', note: '' }
      return need ? { tone: 'negative', label: '번호 필요', note: '' } : { tone: 'warning', label: '시험 대기', note: '' }
    case 'rec':
      return { tone: 'warning', label: '기록만', note: msg.why === 'me-cap' ? '시험은 하루 10건까지라 기록만 남겼어요' : '시험 중이라 보내지 않았어요' }
    case 'sent':
    case 'arrived': {
      const what = msg.type === 'ATA' ? '카톡' : '문자'
      return {
        tone: 'positive',
        label: `${what} ${msg.state === 'sent' ? '보냄' : '도착'}`,
        note: `${live ? '' : '시험 '}${what}${msg.type === null ? '' : ` · ${PRICE[msg.type]}원`}`,
      }
    }
    case 'fail': {
      const code = live ? sendCode(msg.code) : msg.code
      const { what, fix } = errorInfo(code !== null && isErrorCode(code) ? code : 'E-KAKAO-FAILED')
      return { tone: 'negative', label: '실패', note: `${what}. ${fix}` }
    }
    case 'unsure':
      return { tone: 'warning', label: '확인 못 함', note: '보냈는지 확인하지 못했어요. 다시 보내지 않았어요' }
    case 'late':
      return { tone: 'neutral', label: '늦음', note: '보낼 시각에서 2시간이 지나 보내지 않았어요' }
    case 'held':
      return { tone: 'neutral', label: '멈춤', note: '하루 한도로 멈춰서 보내지 않았어요' }
    case 'skip':
      return { tone: 'neutral', label: '보내지 않음', note: '보내지 않기를 눌렀어요' }
    case 'cancel':
      return { tone: 'neutral', label: '취소함', note: msg.why !== null && Object.hasOwn(CANCEL_NOTE, msg.why) ? CANCEL_NOTE[msg.why]! : '' }
  }
}
