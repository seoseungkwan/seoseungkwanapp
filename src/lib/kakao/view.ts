import { addDays, todayInKorea } from '@/lib/analytics/dates'
import { errorInfo, isErrorCode } from '@/lib/errors'
import type { KakaoKept, KakaoMsg, KakaoPerson, KakaoSettings, KakaoSmsType, KakaoStage, KakaoState } from '@/types/kakao'
import { dayWord, dueAtOf, dueLabel, isPast, koreaParts } from './when'

// 카톡알림 화면 셈(spec kakao-alimtalk REQ-11302 · REQ-11304, design.md 3-1 · 4절). 순수 함수만 — 글은 시안 · 명세 글 그대로다.

/** 굵게 섞인 글: 짝수 자리 보통, 홀수 자리 굵게 */
export type RichText = readonly string[]
/** 칩 색(components/ui/classes.ts ds.chip의 이름) */
export type KakaoTone = 'neutral' | 'positive' | 'negative' | 'warning'

/** 문구 칸 글(design.md 4절 끝) */
export const STAGE_LABEL: Readonly<Record<KakaoStage, string>> = { ok: '확정 안내', pre: '전날 안내', day: '당일 안내', one: '예정일 안내', test: '시험' }

const STAGE_ORDER: readonly KakaoStage[] = ['ok', 'pre', 'day', 'one', 'test']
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

type DueMsg = { msg: KakaoMsg; day: string; minute: number }

/** 아직 보낼 줄 + 시각 전인 '보내지 않기' 줄(되돌릴 수 있음). 보낼 때를 못 읽는 줄은 뺀다 */
function dueMsgs(msgs: readonly KakaoMsg[], now: Date): DueMsg[] {
  return msgs.flatMap((msg) => {
    if (!isWaiting(msg) && !(msg.state === 'skip' && !isPast(msg.dueAt, now))) return []
    const due = koreaParts(msg.dueAt)
    return due === null ? [] : [{ msg, day: due.day, minute: Math.floor(new Date(msg.dueAt).getTime() / 60_000) }]
  })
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

/** 오늘 · 내일에 보낼 묶음을 이른 차례로. 오늘 · 내일이 비면 가장 가까운 날의 묶음(AC-11302.2) */
export function waitGroups(msgs: readonly KakaoMsg[], phones: KakaoPhones | null, now: Date): KakaoWaitGroup[] {
  const due = dueMsgs(msgs, now)
  const today = todayInKorea(now)
  const tomorrow = addDays(today, 1)
  const near = due.filter(({ day }) => day === today || day === tomorrow)
  if (near.length > 0) return grouped(near, phones, now)
  const next = due
    .map(({ day }) => day)
    .filter((day) => day > tomorrow)
    .sort()[0]
  return grouped(
    due.filter(({ day }) => day === next),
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
}

/** 전날 · 당일 칸: 그 단계의 가장 가까운 묶음. 없으면 다음 차례 시각에 0건 */
function stageTile(stage: 'pre' | 'day', { msgs, settings, now }: TileInput): KakaoTile {
  const today = todayInKorea(now)
  const waiting = dueMsgs(msgs, now).filter(({ msg, day }) => msg.stage === stage && isWaiting(msg) && day >= today)
  const first = waiting.sort((a, b) => a.minute - b.minute)[0]
  // 오늘 나갈 줄이 오시는 날(전날 안내는 내일, 당일 안내는 오늘). 그 시각이 지났으면 하루 뒤
  const usual = stage === 'pre' ? addDays(today, 1) : today
  const next = isPast(dueAtOf(usual, stage, settings), now) ? addDays(usual, 1) : usual
  const visit = first?.msg.day ?? next
  return {
    label: dueLabel(first?.msg.dueAt ?? dueAtOf(next, stage, settings), now),
    value: comma(waiting.filter(({ minute }) => minute === first?.minute).length),
    unit: '건',
    sub: `${dayWord(visit, today)} 오실 분 · ${STAGE_LABEL[stage]}`,
    warn: false,
  }
}

/** 보낼 카톡 맨 위 네 칸(AC-11302.1) */
export function waitTiles(input: TileInput): KakaoTile[] {
  const { msgs, phones, done, settings, now } = input
  const shown = waitGroups(msgs, phones, now).flatMap((group) => group.rows)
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

/** 그날(한국 날짜) 끝난 줄 수 — '오늘 기록한 수' */
export function countDone(msgs: readonly KakaoMsg[], day: string): number {
  return msgs.filter((msg) => COUNTED.has(msg.state) && koreaParts(msg.doneAt ?? msg.dueAt)?.day === day).length
}

/** 솔라피 문자 한 통 값(원, 부가세 별도, 2026-12-12 값표) */
const PRICE: Readonly<Record<KakaoSmsType, number>> = { SMS: 18, LMS: 45 }
const isOut = (msg: KakaoMsg) => msg.state === 'sent' || msg.state === 'arrived'

/** '이번 주 기록만 138건 · 시험 문자 1건 · 실패 1건 · 취소 4건 · 쓴 돈 45원 (부가세 별도)'(AC-11304.2). period = 고른 기간 글 */
export function logSummary(period: string, msgs: readonly KakaoMsg[]): RichText {
  const count = (state: KakaoState) => comma(msgs.filter((msg) => msg.state === state).length)
  const out = msgs.filter(isOut)
  const spent = out.reduce((sum, { type }) => sum + (type === null ? 0 : PRICE[type]), 0)
  return [
    `${period} `,
    `기록만 ${count('rec')}건`,
    ` · 시험 문자 ${comma(out.length)}건 · 실패 ${count('fail')}건 · 취소 ${count('cancel')}건 · 쓴 돈 `,
    `${comma(spent)}원`,
    ' (부가세 별도)',
  ]
}

/** 환자가 아니라 시험 번호로 간 줄인가(받는 분 칸이 '시험 번호 · 내 휴대폰', AC-11304.4) */
export function isTestText(msg: Pick<KakaoMsg, 'stage' | 'state'>): boolean {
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

/** 상태 → 칩 · 설명(design.md 4절 표). 대기 줄은 '시험 대기' | '번호 필요'(need = phoneView의 need) */
export function stateView(msg: Pick<KakaoMsg, 'state' | 'why' | 'type' | 'code'>, need = false): KakaoStateView {
  switch (msg.state) {
    case 'wait':
    case 'going':
      return need ? { tone: 'negative', label: '번호 필요', note: '' } : { tone: 'warning', label: '시험 대기', note: '' }
    case 'rec':
      return { tone: 'warning', label: '기록만', note: msg.why === 'me-cap' ? '시험 문자는 하루 10건까지라 기록만 남겼어요' : '시험 중이라 보내지 않았어요' }
    case 'sent':
    case 'arrived':
      return {
        tone: 'positive',
        label: msg.state === 'sent' ? '문자 보냄' : '문자 도착',
        note: msg.type === null ? '시험 문자' : `시험 문자 · ${PRICE[msg.type]}원`,
      }
    case 'fail': {
      const { what, fix } = errorInfo(msg.code !== null && isErrorCode(msg.code) ? msg.code : 'E-KAKAO-FAILED')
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
