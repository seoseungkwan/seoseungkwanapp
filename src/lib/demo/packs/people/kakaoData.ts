import { addDays } from '@/lib/analytics/dates'
import { autoMap, blanksOf, toBody } from '@/lib/kakao/talk'
import { DEFAULT_TEMPLATES } from '@/lib/kakao/template'
import type { SolapiTemplate } from '@/types/kakao'
import type { BitAnswer, DemoDb, DemoWorld, Row } from '../../types'
import { seedOf } from '../../world/rng'
import { apptRows } from './calendar'
import { groupAppts, planLine, STAGES, takenToday, TEST_MAX } from './kakaoEngine'
import { CLINIC, dayOf, idOf, maskOf, nowStamp, PC_TAG, stampAt } from './share'

// 카톡알림의 처음 줄과 도우미 답. 솔라피와 이어진 병원이 '내 번호로 시험' 중인 상태로 시작한다(AC-14005.3).
// 보낼 줄은 예약에서 나오고(지난 14일은 끝난 기록, 앞날은 대기), 도우미 답은 늘 '보냈다'는 예시다

// ── 솔라피 채널 · 문구(지어낸 것) ───────────────────────────────

const CHANNEL = { id: 'DEMOCHANNEL01', name: CLINIC.name, searchId: '@샘플정형외과' }

/** 우리 글의 {칸}을 솔라피 빈칸 #{칸}으로 */
const toSolapi = (body: string) => body.replace(/\{([^{}]+)\}/g, '#{$1}')
const solapi = (no: number, name: string, content: string, state: SolapiTemplate['state'], title: string | null = null, sub: string | null = null) => ({
  id: `DEMOTALK${String(no).padStart(2, '0')}`,
  channel: CHANNEL.id,
  name,
  state,
  content,
  title,
  sub,
})
const bodyOf = (id: string) => toSolapi(DEFAULT_TEMPLATES.find((one) => one.id === id)!.body)

const PARKING = `${CLINIC.name} 주차 안내입니다.\n\n건물 뒤 주차장을 1시간 무료로 쓰실 수 있어요. 접수할 때 차 번호를 말씀해 주세요.`
const SOLAPI = {
  ok: solapi(1, '예약 확정 안내', bodyOf('ok'), 'ok'),
  pre: solapi(2, '예약 전날 안내', bodyOf('pre'), 'ok', '내일 오시는 날이에요', '예약 안내'),
  day: solapi(3, '예약 당일 안내', bodyOf('day'), 'ok'),
  inj: solapi(4, '주사 예정일 안내', bodyOf('inj'), 'ok'),
  late: solapi(5, '지난 예정일 안내', bodyOf('late'), 'ok'),
  fu: solapi(6, '진료 예정일 안내', bodyOf('fu'), 'wait'),
  parking: solapi(7, '주차 안내', PARKING, 'ok'),
  flu: solapi(8, '독감 접종 안내', '안녕하세요 #{환자명}님, 독감 접종을 시작했습니다.', 'reject'),
}
/** 솔라피 문구와 이은 우리 문구. late는 아직 안 이었다(화면에서 이어 볼 수 있다) */
const LINKED = ['ok', 'pre', 'day', 'inj', 'parking'] as const

function linked(id: string): Row {
  const key = LINKED.find((one) => one === id)
  if (!key) return { solapi_id: null, talk: null }
  const { id: solapiId, channel, content, title, sub } = SOLAPI[key]
  return { solapi_id: solapiId, talk: { channelId: channel, vars: autoMap(blanksOf(content, title, sub)), title, sub } }
}

/** 우리 문구: 기본 여섯 + 더한 것 하나 */
export const TEMPLATE_ROWS: readonly Row[] = [
  ...DEFAULT_TEMPLATES.map(({ id, name, body, builtin, sort }) => ({ id, name, body, builtin, sort, ...linked(id) })),
  { id: 'parking', name: '주차 안내', body: toBody(PARKING, {}), builtin: false, sort: 5, ...linked('parking') },
]

// ── 설정 ────────────────────────────────────────────────────────

const settingsRow = (w: DemoWorld): Row => ({
  enabled: true,
  mode: 'me',
  pre_at: '20:00:00',
  day_at: '08:00:00',
  confirm_default: true,
  day_limit: 300,
  kind_map: {},
  pc_tag: PC_TAG,
  seen_at: nowStamp(),
  paused_day: null,
  resumed_day: null,
  live_day: null,
  plan_failed_at: null,
  replanned_at: nowStamp(),
  channel_id: CHANNEL.id,
  channel_name: CHANNEL.name,
  created_at: stampAt(addDays(w.today, -30), 660),
})

// ── 보낼 줄 · 보낸 기록 ─────────────────────────────────────────

const LOG_DAYS = 14
const isPast = (stamp: string) => Date.parse(stamp) <= Date.now()
const WAIT: Row = { state: 'wait', why: null, msg_type: null, code: null, done_at: null, mode: null, claimed_at: null }
const ARRIVED: Row = { ...WAIT, state: 'arrived', msg_type: 'ATA', mode: 'me' }
const REC: Row = { ...WAIT, state: 'rec', mode: 'me' }

/** 시각이 지난 하루치 줄의 끝난 모양. 지난 날은 앞 10건이 시험 번호로 갔고(가끔 하나는 실패) 나머지는 기록만, 오늘은 기록만이다 */
function finish(lines: Row[], day: string, today: string): Row[] {
  const seed = seedOf(`kakao|${day}`)
  return lines.map((line, i) => {
    const done = { done_at: stampAt(day, line.stage === 'pre' ? 1200 + Math.floor(i / 12) : 480 + Math.floor(i / 12)) }
    if (i === 12 + (seed % 9)) return { ...line, ...WAIT, state: 'skip', done_at: stampAt(day, 470) }
    if (day === today) return { ...line, ...REC, done_at: line.due_at }
    if (i >= TEST_MAX) return { ...line, ...REC, why: 'me-cap', done_at: line.due_at }
    return seed % 3 === 0 && i === seed % TEST_MAX ? { ...line, ...ARRIVED, state: 'fail', code: 'E-KAKAO-FAILED', ...done } : { ...line, ...ARRIVED, ...done }
  })
}

/** [시험 카톡 보내기] · [시험 문자 보내기]를 눌러 본 기록 */
const testRows = (w: DemoWorld): Row[] =>
  (
    [
      [0, 552, 'pre', 'ATA'],
      [-3, 860, 'pre', 'LMS'],
      [-3, 871, 'ok', 'ATA'],
    ] as const
  ).flatMap(([ahead, minutes, template, type], i) => {
    const day = addDays(w.today, ahead)
    const at = stampAt(day, minutes)
    const line = { id: idOf('b', i + 1), person: `t:${String(i + 1).padStart(12, '0')}`, chart: null, name: null, day, stage: 'test', start_min: null, kinds: null, template, appt_id: null, due_at: at }
    return isPast(at) ? [{ ...line, ...ARRIVED, msg_type: type, done_at: at }] : []
  })

function msgRows(w: DemoWorld): Row[] {
  const settings = settingsRow(w)
  const ended = new Map<string, Row[]>()
  const rows = testRows(w)
  for (const group of groupAppts(apptRows(w).filter(({ day }) => String(day) >= addDays(w.today, -LOG_DAYS))).values()) {
    const kept = group.filter(({ status }) => status === 'auto')
    const first = (kept[0] ?? group[0])!
    const [day, seed] = [String(first.day), seedOf(String(first.id))]
    for (const [i, stage] of STAGES.entries()) {
      if (stage === 'ok') continue
      const line: Row = { id: idOf('b', Number(String(first.id).slice(-12)) * STAGES.length + i + 10), ...planLine(kept.length > 0 ? kept : group, stage, settings) }
      const due = String(line.due_at)
      if (kept.length === 0) {
        // 환자가 하루 이틀 앞에 취소한 예약: 보내기 전에 함께 취소됐다
        const at = stampAt(addDays(day < w.today ? day : w.today, -2 - (seed % 3)), 560 + (seed % 480))
        rows.push({ ...line, ...WAIT, state: 'cancel', why: 'cancel', done_at: at })
      } else if (!isPast(due)) rows.push({ ...line, ...WAIT })
      else ended.set(dayOf(due), [...(ended.get(dayOf(due)) ?? []), line])
    }
  }
  for (const [day, lines] of ended) rows.push(...finish(lines.sort((a, b) => String(a.due_at).localeCompare(String(b.due_at))), day, w.today))
  return rows.map((row) => ({ ...row, due_day: dayOf(String(row.due_at)), created_at: stampAt(addDays(w.today, -LOG_DAYS - 1), 600) }))
}

export const kakaoTables = (w: DemoWorld): Record<string, Row[]> => ({
  get kakao_settings() {
    return [settingsRow(w)]
  },
  get kakao_templates() {
    return TEMPLATE_ROWS.map((row) => ({ ...row }))
  },
  get kakao_msgs() {
    return msgRows(w)
  },
})

// ── 도우미 답 ───────────────────────────────────────────────────

/** 신환이 적은 번호. 체험은 가린 글만 남긴다 */
const KEPT = 'kakao.kept'
const keptOf = (db: DemoDb) => (db.get(KEPT) ?? {}) as Record<string, string>
const SMS_BYTES = 90
/** 문자 요금이 갈리는 바이트 수(한글 2바이트) */
const bytesOf = (text: string) => [...text].reduce((sum, letter) => sum + (letter.charCodeAt(0) < 128 ? 1 : 2), 0)

const linkState = (db: DemoDb) => ({ linked: true, pcTag: PC_TAG, sender: '02-****-0000', test: '010-****-0000', sentToday: takenToday(db) })

const people = (ask: Row, db: DemoDb, w: DemoWorld) => {
  const kept = keptOf(db)
  return {
    people: (ask.charts as string[]).map((chart) => {
      const found = w.patient(chart)
      return found ? [chart, found.name, maskOf(found.phone), 'm'] : [chart, '', '', 'n']
    }),
    kept: (ask.appts as string[]).flatMap((id) => (Object.hasOwn(kept, id) ? [[id, kept[id]]] : [])),
  }
}

function keep({ appt, phone }: Row, db: DemoDb) {
  const rest = Object.entries(keptOf(db)).filter(([id]) => id !== appt)
  db.set(KEPT, Object.fromEntries(phone === null ? rest : [...rest, [String(appt), maskOf(String(phone))]]))
  return { ok: true }
}

const ANSWERS: Readonly<Record<string, (ask: Row, db: DemoDb, w: DemoWorld) => Row>> = {
  status: (_, db) => linkState(db),
  link: (_, db) => ({ saved: true, ...linkState(db) }),
  ping: () => ({ ok: true, code: null }),
  people,
  keep,
  send: ({ text }) => ({ sent: true, arrived: true, type: bytesOf(String(text)) > SMS_BYTES ? 'LMS' : 'SMS', code: null }),
  talks: () => ({ code: null, channels: [[CHANNEL.id, CHANNEL.name, CHANNEL.searchId]], templates: Object.values(SOLAPI) }),
  talk: () => ({ sent: true, arrived: true, type: 'ATA', code: null }),
  patient: () => ({ sent: true, arrived: true, type: 'ATA', code: null }),
}

/** contact.targets kind 'kakao'. 아무 데도 보내지 않고 보낸 결과 예시를 준다 */
export function kakaoAnswer(args: Row, db: DemoDb, w: DemoWorld): BitAnswer {
  const ask = (args.ask ?? {}) as Row
  const what = String(ask.do)
  if (!Object.hasOwn(ANSWERS, what)) return { error: 'E-DEMO-NO-ANSWER' }
  return { text: JSON.stringify({ v: 1, kind: 'kakao', do: what, ...ANSWERS[what]!(ask, db, w) }) }
}
