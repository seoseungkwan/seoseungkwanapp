import type { SupabaseClient } from '@supabase/supabase-js'
import { addDays, isYmd, todayInKorea } from '@/lib/analytics/dates'
import { blanksOf } from '@/lib/kakao/talk'
import { checkTemplate, isSlot } from '@/lib/kakao/template'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { KakaoKindMap, KakaoMode, KakaoMsg, KakaoReplyOf, KakaoSendLine, KakaoSendWhy, KakaoSettings, KakaoSmsType, KakaoSrc, KakaoStage, KakaoState, KakaoTalkLink, KakaoTemplate, SolapiChannel } from '@/types/kakao'

// 카톡알림 저장 층(spec kakao-alimtalk design.md 3-2 · 3-3 · 3-8, ADR-075 · ADR-080). 브라우저 → Supabase, 권한은 RLS와 정의자 함수가 막는다(ADR-004).
// 표 kakao_settings · kakao_templates · kakao_msgs는 읽기, 쓰기는 원장의 설정 여덟 칸 · 문구 칸과 정해 둔 함수 열둘뿐이다
// (migration 20261212100000_kakao_alimtalk.sql · 20261212120000_kakao_late.sql · 20261213110000_kakao_talk.sql · 20261215150000_kakao_send.sql). 어느 병원인지는 DB가 고른다 — 병원 id를 거르지도 보내지도 않는다.
// 서버로 가는 몸통은 정해 둔 칸만 골라 새로 만든다({ ...받은 값 } 금지): 전화번호 · 생일 · 원장님이 쓴 말 · 열쇠가 실릴 자리가 없고,
// 환자 탭에서 만드는 줄(addOne · addLate)은 이름도 없이 차트번호 · 예정일 · 문구 id뿐이다(AC-11317.3 · AC-11319.3 · AC-11321.5). 값이 틀리면 보내지 않고 failed다.
// 환자에게 보내기(claimSend, spec kakao-fu-send)도 차트번호 · 날 · 문구 id · 명단 종류뿐이다 — 직접 입력한 휴대폰은 도우미가 만든 식별값만 쓴다.
// 읽은 줄은 모양을 믿지 않는다: 틀린 줄은 빼고, 틀린 설정 줄은 '안 켠 의원'(null)으로 보이지 않게 failed다.
// 실패는 KakaoStorageError(종류만: offline · failed)다. DB가 준 글은 싣지 않는다

export type KakaoErrorKind = 'offline' | 'failed'

/** 오류에는 종류만 담는다(화면은 읽기 E-KAKAO-READ · 쓰기 E-KAKAO-SAVE로 보인다) */
export class KakaoStorageError extends Error {
  readonly kind: KakaoErrorKind

  constructor(kind: KakaoErrorKind) {
    super(`kakao storage ${kind}`)
    this.name = 'KakaoStorageError'
    this.kind = kind
  }
}

/** 설정 한 줄과 문구(차례대로) */
export type KakaoData = { settings: KakaoSettings; templates: KakaoTemplate[] }
/** 원장이 바로 고치는 설정 여섯 칸(카톡 채널은 saveKakaoChannel). 종류 칸은 pre · day를 늘 함께(null = 보내지 않음) */
export type KakaoSettingsPatch = Partial<Pick<KakaoSettings, 'mode' | 'preAt' | 'dayAt' | 'confirmDefault' | 'dayLimit' | 'kindMap'>>
/** 저장할 문구. id가 null이면 새 문구. 이은 문구면 solapiId · talk를 함께, body는 lib/kakao/talk의 toBody 글. 아니면 둘 다 null */
export type KakaoTemplateDraft = { id: string | null } & Pick<KakaoTemplate, 'name' | 'body' | 'solapiId' | 'talk' | 'sort'>
/** 그날 산 예약이 있는 차트번호(appts)와 환자 탭에서 이미 만든 줄(made, 취소 · 보내지 않기는 빼고) */
export type KakaoDayPeople = { appts: string[]; made: { chart: string; dueAt: string }[] }
/** 환자 탭에서 보낼 때: 전날 시각 · 당일 시각 · 지금 */
export type KakaoWhen = 'pre' | 'day' | 'now'
/** 정기 주사에서 보낼 때: 지금, 또는 그날(오늘 · 내일)의 전날 시각 · 당일 시각 */
export type KakaoSend = { when: 'now' } | { when: 'pre' | 'day'; day: string }
/** 만든 수 · 예약이 있어 뺀 수 · 이미 있어 뺀 수 */
export type KakaoAdded = { made: number; appt: number; again: number }
/** 차지한 줄과 그 문구(글 · 솔라피 문구 번호 · 이음). 이은 문구가 아니면 solapiId · talk는 둘 다 null */
export type KakaoClaim = { msg: KakaoMsg } & Pick<KakaoTemplate, 'body' | 'solapiId' | 'talk'>

/** 한 병원 문구 수(DB도 막는다) */
export const KAKAO_TEMPLATES_MAX = 20

type Client = Pick<SupabaseClient, 'rpc' | 'from'>
type Rec = Record<string, unknown>

const SETTINGS = 'kakao_settings'
const TEMPLATES = 'kakao_templates'
const MSGS = 'kakao_msgs'
const APPTS = 'calendar_appts'
const SETTINGS_COLUMNS = 'enabled,mode,pre_at,day_at,confirm_default,day_limit,kind_map,pc_tag,seen_at,paused_day,resumed_day,live_day,channel_id,channel_name'
const TEMPLATE_COLUMNS = 'id,name,body,solapi_id,talk,builtin,sort'
const MSG_COLUMNS = 'id,person,chart,name,day,stage,start_min,kinds,template,appt_id,due_at,state,why,msg_type,code,done_at'
const PAGE_ROWS = 1_000
const ADD_CHUNK = 200 // kakao_add_one이 한 번에 받는 수
const ASC = { ascending: true }

// DB 검사와 같은 꼴 · 한도
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const TEMPLATE_ID = /^[a-z0-9]{1,20}$/
const CHART = /^[0-9]{1,10}$/
const DIRECT = /^n:@[0-9a-f]{24}$/
const PC_TAG = /^[0-9a-f]{16}$/
const CODE = /^E-[A-Z0-9-]{1,40}$/
const TIME = /^\d{2}:\d{2}$/
const SOLAPI_ID = /^[A-Za-z0-9_-]{1,60}$/
const CHANNEL_ID = /^[A-Za-z0-9_-]{1,64}$/
const CHANNEL_NAME_MAX = 40
const MODES: readonly KakaoMode[] = ['rec', 'me', 'live']
const STAGES: readonly KakaoStage[] = ['ok', 'pre', 'day', 'one', 'late', 'test', 'send']
const STATES: readonly KakaoState[] = ['wait', 'going', 'rec', 'sent', 'arrived', 'fail', 'unsure', 'late', 'held', 'cancel', 'skip']
const TYPES: readonly KakaoSmsType[] = ['SMS', 'LMS', 'ATA']
const WHENS: readonly KakaoWhen[] = ['pre', 'day', 'now']
const SRCS: readonly KakaoSrc[] = ['fu', 'res', 'gcal', 'recall']
const WHYS: readonly KakaoSendWhy[] = ['off', 'night', 'appt', 'again', 'limit']

const failed = () => new KakaoStorageError('failed')

/** 클라이언트 만들기 · 보내기 · 오류 답을 한 곳에서 종류로 바꾼다. postgrest-js는 연결 실패를 status 0으로 돌려준다 */
async function send(request: (client: Client) => PromiseLike<{ data: unknown; error: unknown; status: number }>): Promise<unknown> {
  if (globalThis.navigator?.onLine === false) throw new KakaoStorageError('offline')
  let reply: { data: unknown; error: unknown; status: number }
  try {
    reply = await request(supabaseBrowser())
  } catch {
    throw failed()
  }
  if (reply.error) throw new KakaoStorageError(reply.status === 0 ? 'offline' : 'failed')
  return reply.data
}

async function sendList(request: Parameters<typeof send>[0]): Promise<unknown[]> {
  const data = await send(request)
  if (!Array.isArray(data)) throw failed()
  return data
}

/** 1,000줄씩 끝까지. 쪽 하나라도 실패하면 반쪽 목록 대신 실패다 */
async function readPages(page: (client: Client, first: number, last: number) => ReturnType<Parameters<typeof send>[0]>): Promise<unknown[]> {
  const all: unknown[] = []
  for (;;) {
    const rows = await sendList((client) => page(client, all.length, all.length + PAGE_ROWS - 1))
    all.push(...rows)
    if (rows.length < PAGE_ROWS) return all
  }
}

const isRecord = (x: unknown): x is Rec => typeof x === 'object' && x !== null && !Array.isArray(x)
const isBool = (x: unknown): x is boolean => typeof x === 'boolean'
const isLike = (x: unknown, shape: RegExp): x is string => typeof x === 'string' && shape.test(x)
const isOneOf = <T>(list: readonly T[], x: unknown): x is T => (list as readonly unknown[]).includes(x)
const isInt = (x: unknown, min: number, max: number): x is number => Number.isInteger(x) && (x as number) >= min && (x as number) <= max
const isText = (x: unknown): x is string => typeof x === 'string'
const isDay = (x: unknown): x is string => typeof x === 'string' && isYmd(x)
const isStamp = (x: unknown): x is string => typeof x === 'string' && Number.isFinite(Date.parse(x))
const isPcTag = (x: unknown): x is string => isLike(x, PC_TAG)
const isTemplateId = (x: unknown): x is string => isLike(x, TEMPLATE_ID)
const isSendTime = (x: unknown): x is string => isLike(x, TIME) && x >= '06:00' && x <= '22:00'
const orNull =
  <T>(test: (x: unknown) => x is T) =>
  (x: unknown): x is T | null =>
    x === null || test(x)

function requirePeriod(from: unknown, to: unknown): void {
  if (!isDay(from) || !isDay(to) || from > to) throw failed()
}

// ── 읽은 줄 ───────────────────────────────────────────────

/** 종류 칸의 문구: null = 보내지 않음, 없거나 꼴이 틀리면 처음 문구(DB kakao_plan과 같다) */
const pickOf = (x: unknown, stage: 'pre' | 'day') => (x === null || isTemplateId(x) ? x : stage)

function toSettings(row: unknown): KakaoSettings {
  if (!isRecord(row)) throw failed()
  const { enabled, mode, confirm_default: confirmDefault, day_limit: dayLimit, kind_map: kindMap, pc_tag: pcTag } = row
  const { seen_at: seenAt, paused_day: pausedDay, resumed_day: resumedDay, live_day: liveDay, channel_id: channelId, channel_name: channelName } = row
  // time 칸은 '20:00:00'으로 온다
  const [preAt, dayAt] = [row.pre_at, row.day_at].map((at) => (isText(at) ? at.slice(0, 5) : at))
  if (
    !isBool(enabled) ||
    !isOneOf(MODES, mode) ||
    !isSendTime(preAt) ||
    !isSendTime(dayAt) ||
    !isBool(confirmDefault) ||
    !isInt(dayLimit, 1, 1_000) ||
    !isRecord(kindMap) ||
    !orNull(isPcTag)(pcTag) ||
    !orNull(isStamp)(seenAt) ||
    !orNull(isDay)(pausedDay) ||
    !orNull(isDay)(resumedDay) ||
    !orNull(isDay)(liveDay) ||
    !(channelId === null || isLike(channelId, CHANNEL_ID)) ||
    !orNull(isText)(channelName)
  ) {
    throw failed()
  }
  const kinds: KakaoKindMap = Object.fromEntries(
    Object.entries(kindMap).map(([kind, pick]) => {
      const { pre, day } = isRecord(pick) ? pick : { pre: undefined, day: undefined }
      return [kind, { pre: pickOf(pre, 'pre'), day: pickOf(day, 'day') }]
    }),
  )
  return { enabled, mode, preAt, dayAt, confirmDefault, dayLimit, kindMap: kinds, pcTag, seenAt, pausedDay, resumedDay, liveDay, channelId, channelName }
}

/** 솔라피 문구 번호 · 이음 한 쌍을 정해 둔 칸만 새로 만든다(읽은 줄 · 보낼 몸통 둘 다). 함께 있거나 함께 null이 아니거나 꼴이 틀리면(DB 검사와 같음) undefined */
function linkOf(solapiId: unknown, talk: unknown): Pick<KakaoTemplate, 'solapiId' | 'talk'> | undefined {
  if (solapiId === null && talk === null) return { solapiId, talk }
  if (!isLike(solapiId, SOLAPI_ID) || !isRecord(talk)) return undefined
  const { channelId, vars, title, sub } = talk
  if (!isLike(channelId, CHANNEL_ID) || !isRecord(vars) || !orNull(isText)(title) || !orNull(isText)(sub)) return undefined
  const pairs: KakaoTalkLink['vars'] = {}
  for (const [blank, slot] of Object.entries(vars)) {
    if (!isSlot(slot)) return undefined
    pairs[blank] = slot
  }
  return { solapiId, talk: { channelId, vars: pairs, title, sub } }
}

function toTemplate(row: unknown): KakaoTemplate | null {
  if (!isRecord(row)) return null
  const { id, name, body, builtin, sort } = row
  const link = linkOf(row.solapi_id, row.talk)
  if (!isTemplateId(id) || !isText(name) || !isText(body) || link === undefined || !isBool(builtin) || !Number.isInteger(sort)) return null
  return { id, name, body, ...link, builtin, sort: sort as number }
}

function toMsg(row: unknown): KakaoMsg | null {
  if (!isRecord(row)) return null
  const { id, person, chart, name, day, stage, start_min: start, kinds, template, appt_id: apptId } = row
  const { due_at: dueAt, state, why, msg_type: type, code, done_at: doneAt } = row
  if (
    !isLike(id, UUID) ||
    !isText(person) ||
    !orNull(isText)(chart) ||
    !orNull(isText)(name) ||
    !isDay(day) ||
    !isOneOf(STAGES, stage) ||
    !(start === null || isInt(start, 0, 1_439)) ||
    !orNull(isText)(kinds) ||
    !isText(template) ||
    !orNull(isText)(apptId) ||
    !isStamp(dueAt) ||
    !isOneOf(STATES, state) ||
    !orNull(isText)(why) ||
    !(type === null || isOneOf(TYPES, type)) ||
    !orNull(isText)(code) ||
    !orNull(isStamp)(doneAt)
  ) {
    return null
  }
  return { id, person, chart, name, day, stage, start, kinds, template, dueAt, state, why, type, code, doneAt, apptId }
}

// ── 읽기 ─────────────────────────────────────────────────

/** 내 병원 설정과 문구. 카톡알림을 안 켠(한 번도 안 연) 의원이면 null */
export async function loadKakao(): Promise<KakaoData | null> {
  const [row] = await sendList((client) => client.from(SETTINGS).select(SETTINGS_COLUMNS))
  if (row === undefined) return null
  const settings = toSettings(row)
  const rows = await sendList((client) => client.from(TEMPLATES).select(TEMPLATE_COLUMNS).order('sort', ASC).order('id', ASC))
  return { settings, templates: rows.flatMap((found) => toTemplate(found) ?? []) }
}

/** 오늘부터 그날(보낼 날)까지의 대기 · 보내는 중 줄과 '보내지 않기'를 누른 줄(되돌리려고), 보낼 때 차례로. visit = 그 오실 날의 줄만 */
export async function listKakaoDue(to: string, visit?: string): Promise<KakaoMsg[]> {
  const today = todayInKorea()
  requirePeriod(today, to)
  if (visit !== undefined && !isDay(visit)) throw failed()
  const rows = await readPages((client, first, last) => {
    const due = client.from(MSGS).select(MSG_COLUMNS).in('state', ['wait', 'going', 'skip']).gte('due_day', today).lte('due_day', to)
    return (visit === undefined ? due : due.eq('day', visit)).order('due_at', ASC).order('id', ASC).range(first, last)
  })
  return rows.flatMap((row) => toMsg(row) ?? [])
}

/** 보낸 기록: 그 기간(한국 날짜, 둘 다 포함)에 끝난 줄, 새것부터. 끝난 때로 고른다 — 다음 주 안내를 오늘 취소했으면 오늘 기록이다 */
export async function listKakaoLog(from: string, to: string): Promise<KakaoMsg[]> {
  requirePeriod(from, to)
  const rows = await readPages((client, first, last) =>
    client
      .from(MSGS)
      .select(MSG_COLUMNS)
      .gte('done_at', `${from}T00:00:00+09:00`)
      .lt('done_at', `${addDays(to, 1)}T00:00:00+09:00`)
      .order('done_at', { ascending: false })
      .order('id', ASC)
      .range(first, last),
  )
  return rows.flatMap((row) => toMsg(row) ?? [])
}

/** 환자 탭이 견줄 그날 사람들(차트번호만) */
export async function listDayPeople(day: string): Promise<KakaoDayPeople> {
  if (!isDay(day)) throw failed()
  const appts = await sendList((client) =>
    client.from(APPTS).select('chart').eq('day', day).eq('status', 'auto').is('auto', null).is('g_gone', false).not('chart', 'is', null),
  )
  const made = await sendList((client) => client.from(MSGS).select('chart,due_at').eq('day', day).eq('stage', 'one').not('state', 'in', '(cancel,skip)'))
  // 예약 줄 차트번호는 앞뒤 빈칸이 있을 수 있다(DB kakao_person도 빼고 견준다)
  const charts = appts.flatMap((row) => (isRecord(row) && isText(row.chart) && CHART.test(row.chart.trim()) ? row.chart.trim() : []))
  return {
    appts: [...new Set(charts)],
    made: made.flatMap((row) => (isRecord(row) && isLike(row.chart, CHART) && isStamp(row.due_at) ? { chart: row.chart, dueAt: row.due_at } : [])),
  }
}

/** 그 날(오실 날)들에 명단에서 이미 보낸 줄. 다른 명단 · 다른 PC에서 보낸 것도 있다 */
export async function listSends(days: readonly string[]): Promise<KakaoSendLine[]> {
  if (!days.every(isDay)) throw failed()
  if (days.length === 0) return []
  const wanted = new Set(days)
  const sorted = [...wanted].sort()
  const rows = await readPages((client, first, last) =>
    client.from(MSGS).select('person,chart,day,state,code,src,done_at').eq('stage', 'send').gte('day', sorted[0]!).lte('day', sorted.at(-1)!).order('id', ASC).range(first, last),
  )
  return rows.flatMap((row) => {
    if (!isRecord(row)) return []
    const { day, state, code, src, done_at: doneAt } = row
    const chart = row.chart === null && isLike(row.person, DIRECT) ? row.person : row.chart
    if (!(isLike(chart, CHART) || isLike(chart, DIRECT)) || !isDay(day) || !isOneOf(STATES, state) || !orNull(isText)(code) || !(src === null || isOneOf(SRCS, src)) || !orNull(isStamp)(doneAt)) return []
    return wanted.has(day) ? { chart, day, state, code, src, doneAt } : []
  })
}

/** 오늘(한국 날짜) 환자에게 보낸 수. 실패는 세지 않는다(DB 한도와 같은 셈) */
export async function sentToday(): Promise<number> {
  const rows = await readPages((client, first, last) =>
    client.from(MSGS).select('id').eq('stage', 'send').eq('due_day', todayInKorea()).neq('state', 'fail').order('id', ASC).range(first, last),
  )
  return rows.length
}

/** 내 번호로 도착한 마지막 시험 카톡(알림톡)의 때. 없으면 null — '환자에게 보내기'를 켜는 조건 하나다(AC-15001.2) */
export async function lastTestArrived(): Promise<string | null> {
  const [row] = await sendList((client) =>
    client.from(MSGS).select('done_at').eq('mode', 'me').eq('msg_type', 'ATA').eq('state', 'arrived').order('done_at', { ascending: false }).limit(1),
  )
  if (row === undefined) return null
  if (!isRecord(row) || !isStamp(row.done_at)) throw failed()
  return row.done_at
}

// ── 시작 · 맞추기 · 멈춤 · 보내는 PC ───────────────────────

/** 처음 열기(원장만): 설정 줄 · 문구 다섯 · 오늘부터의 예약으로 보낼 줄. 이미 있으면 그대로 */
export async function startKakao(): Promise<KakaoSettings> {
  return toSettings(await send((client) => client.rpc('kakao_start', {})))
}

/** 예약에서 다시 맞추고 시각이 된 줄을 처리한다. pc = 이 PC 표시(보내는 PC의 소식), 도우미가 없으면 null. 안 켠 의원이면 null */
export async function tickKakao(pc: string | null): Promise<KakaoSettings | null> {
  if (!orNull(isPcTag)(pc)) throw failed()
  const data = await send((client) => client.rpc('kakao_tick', { p_pc: pc }))
  return data === null ? null : toSettings(data)
}

/** 하루 한도로 멈춘 것을 확인하고 오늘만 이어서 */
export async function resume(): Promise<KakaoSettings> {
  return toSettings(await send((client) => client.rpc('kakao_resume', {})))
}

/** 이 PC를 보내는 PC로(원장만, 도우미에 열쇠를 넣은 뒤) */
export async function linkPc(pc: string): Promise<KakaoSettings> {
  if (!isPcTag(pc)) throw failed()
  return toSettings(await send((client) => client.rpc('kakao_link', { p_pc: pc })))
}

// ── 설정 · 문구 저장(원장) ─────────────────────────────────

/** 종류마다 pre · day 두 칸만 골라 새로 만든다. 틀리면 null */
function kindMapBody(map: unknown): KakaoKindMap | null {
  if (!isRecord(map)) return null
  const out: KakaoKindMap = {}
  for (const [kind, pick] of Object.entries(map)) {
    if (!isRecord(pick) || !orNull(isTemplateId)(pick.pre) || !orNull(isTemplateId)(pick.day)) return null
    out[kind] = { pre: pick.pre, day: pick.day }
  }
  return out
}

/** 받은 설정 칸만 고친다. 저장된 설정을 준다. 이미 만든 줄의 시각은 그대로다(AC-11307.3) */
export async function saveKakaoSettings(patch: KakaoSettingsPatch): Promise<KakaoSettings> {
  const body: Rec = {}
  const put = (key: string, value: unknown, ok: boolean) => {
    if (value === undefined) return
    if (!ok) throw failed()
    body[key] = value
  }
  put('mode', patch.mode, isOneOf(MODES, patch.mode))
  put('pre_at', patch.preAt, isSendTime(patch.preAt))
  put('day_at', patch.dayAt, isSendTime(patch.dayAt))
  put('confirm_default', patch.confirmDefault, isBool(patch.confirmDefault))
  put('day_limit', patch.dayLimit, isInt(patch.dayLimit, 1, 1_000))
  const kindMap = patch.kindMap === undefined ? undefined : kindMapBody(patch.kindMap)
  put('kind_map', kindMap, kindMap !== null)
  if (Object.keys(body).length === 0) throw failed()
  return updateSettings(body)
}

/** 고른 카톡 채널의 번호 · 이름만 적는다(AC-11323.3). null이면 비운다. 이름은 DB 한도(40자)까지 자른다 */
export async function saveKakaoChannel(channel: Pick<SolapiChannel, 'id' | 'name'> | null): Promise<KakaoSettings> {
  if (channel === null) return updateSettings({ channel_id: null, channel_name: null })
  const name = [...channel.name.trim()].slice(0, CHANNEL_NAME_MAX).join('')
  if (!isLike(channel.id, CHANNEL_ID) || name === '') throw failed()
  return updateSettings({ channel_id: channel.id, channel_name: name })
}

async function updateSettings(body: Rec): Promise<KakaoSettings> {
  // 조건 없는 고치기는 Supabase가 받지 않는다. 줄은 RLS가 내 병원 하나로 고르고, 0줄(권한 없음 · 꺼짐)은 실패다
  const rows = await sendList((client) => client.from(SETTINGS).update(body).is('enabled', true).select(SETTINGS_COLUMNS))
  if (rows.length !== 1) throw failed()
  return toSettings(rows[0])
}

/** 문구 하나 저장. id 고치기 권한이 없어 upsert를 못 쓴다 — 새 문구는 넣기(id를 만들어), 있는 문구는 고치기를 부른다 */
export async function saveKakaoTemplate(draft: KakaoTemplateDraft): Promise<KakaoTemplate> {
  const { id, body, sort } = draft
  const name = draft.name.trim()
  const link = linkOf(draft.solapiId?.trim() || null, draft.talk)
  if (!orNull(isTemplateId)(id) || checkTemplate({ name, body }) !== null || link === undefined || !isInt(sort, 0, 999)) throw failed()
  // 짝이 덜 맞은 빈칸('#{예약일시}')은 우리 칸과 이름이 같으면 문구 검사에 안 걸린다
  if (link.talk !== null && blanksOf(body).length > 0) throw failed()
  const row = { name, body, solapi_id: link.solapiId, talk: link.talk, sort }
  const rows = await sendList((client) =>
    id === null
      ? client.from(TEMPLATES).insert({ id: newTemplateId(), ...row }).select(TEMPLATE_COLUMNS)
      : client.from(TEMPLATES).update(row).eq('id', id).select(TEMPLATE_COLUMNS),
  )
  return savedTemplate(rows)
}

/**
 * 미리 보기의 [문구 고치기]: 있는 문구의 글 칸만 보낸다. 이름 · 차례는 그 사이 다른 PC가 바꾼 값 그대로다(AC-11322.2).
 * 솔라피 문구와 이은 문구는 고치지 않는다(심사를 통과한 글과 어긋남, AC-11324.5) — 그 사이 이었으면 0줄이라 실패다
 */
export async function saveKakaoBody(id: string, body: string): Promise<KakaoTemplate> {
  // 이름은 보내지 않는다(검사에만 쓰는 자리 글)
  if (!isTemplateId(id) || checkTemplate({ name: '이름', body }) !== null) throw failed()
  return savedTemplate(await sendList((client) => client.from(TEMPLATES).update({ body }).eq('id', id).is('talk', null).select(TEMPLATE_COLUMNS)))
}

/**
 * 더한 문구 하나를 지운다(AC-11328.2). 지웠거나 다른 PC가 먼저 지웠으면 참, 아직 있으면 거짓이다 —
 * 진료 종류나 대기 중인 카톡이 쓰는 문구 · 기본 문구는 DB가 지우지 않고 0줄을 준다
 */
export async function deleteKakaoTemplate(id: string): Promise<boolean> {
  if (!isTemplateId(id)) throw failed()
  const gone = await sendList((client) => client.from(TEMPLATES).delete().eq('id', id).select('id'))
  if (gone.length > 0) return true
  return (await sendList((client) => client.from(TEMPLATES).select('id').eq('id', id))).length === 0
}

function savedTemplate(rows: readonly unknown[]): KakaoTemplate {
  const saved = rows.length === 1 ? toTemplate(rows[0]) : null
  if (saved === null) throw failed()
  return saved
}

const newTemplateId = () => globalThis.crypto.randomUUID().replaceAll('-', '').slice(0, 20)

// ── 보낼 줄(원장 · 데스크) ─────────────────────────────────

/** 보내지 않기(참) · 되돌리기(거짓, 시각 전만). 그 줄의 지금 상태를 준다(없는 줄이면 null) */
export async function skip(id: string, on: boolean): Promise<KakaoState | null> {
  if (!isLike(id, UUID) || !isBool(on)) throw failed()
  const data = await send((client) => client.rpc('kakao_skip', { p_id: id, p_skip: on }))
  if (data !== null && !isOneOf(STATES, data)) throw failed()
  return data
}

/** 예약을 저장한 뒤: 확정 안내와 전날 · 당일 '보내지 않기'(skipped에 든 단계)를 한 번에 */
export async function afterSave(apptId: string, confirm: boolean, skipped: readonly ('pre' | 'day')[]): Promise<void> {
  if (!isLike(apptId, UUID) || !isBool(confirm) || !skipped.every((stage) => stage === 'pre' || stage === 'day')) throw failed()
  await send((client) => client.rpc('kakao_after_save', { p_appt: apptId, p_confirm: confirm, p_skip: [...skipped] }))
}

/** 환자 탭에서 보낼 줄 만들기. 차트번호 · 문구 id만 보내고, 예약이 있는 분 · 이미 만든 분은 DB가 다시 뺀다. 200명씩 나눈다(다시 불러도 두 번 만들지 않는다) */
export async function addOne(day: string, when: KakaoWhen, items: readonly { chart: string; template: string }[]): Promise<KakaoAdded> {
  const rows = items.map(({ chart, template }) => ({ chart: chart.trim(), template }))
  if (!isDay(day) || !isOneOf(WHENS, when) || rows.length === 0 || !rows.every((row) => CHART.test(row.chart) && TEMPLATE_ID.test(row.template))) throw failed()
  return addChunks(rows, (client, chunk) => client.rpc('kakao_add_one', { p_day: day, p_when: when, p_items: chunk }))
}

/** 정기 주사 명단에서 고른 분의 보낼 줄 만들기(AC-11321.5). 차트번호 · 예정일 · 문구 id만 보낸다. 예정일이 지난 분은 DB가 단계 late로 만든다 */
export async function addLate(to: KakaoSend, items: readonly { chart: string; day: string; template: string }[]): Promise<KakaoAdded> {
  const rows = items.map(({ chart, day, template }) => ({ chart: chart.trim(), day, template }))
  const at = to.when === 'now' ? null : to.day
  if (!isOneOf(WHENS, to.when) || !(at === null || isDay(at)) || rows.length === 0 || !rows.every((row) => CHART.test(row.chart) && isDay(row.day) && TEMPLATE_ID.test(row.template))) throw failed()
  return addChunks(rows, (client, chunk) => client.rpc('kakao_add_late', { p_send: at, p_when: to.when, p_items: chunk }))
}

/** 200명씩 나눠 부르고 답을 더한다 */
async function addChunks<T>(rows: readonly T[], call: (client: Client, chunk: T[]) => ReturnType<Client['rpc']>): Promise<KakaoAdded> {
  const sum: KakaoAdded = { made: 0, appt: 0, again: 0 }
  for (let at = 0; at < rows.length; at += ADD_CHUNK) {
    const chunk = rows.slice(at, at + ADD_CHUNK)
    const data = await send((client) => call(client, chunk))
    if (!isRecord(data) || !isInt(data.made, 0, ADD_CHUNK) || !isInt(data.appt, 0, ADD_CHUNK) || !isInt(data.again, 0, ADD_CHUNK)) throw failed()
    sum.made += data.made
    sum.appt += data.appt
    sum.again += data.again
  }
  return sum
}

// ── 시험 문자 차지 · 적기(보내는 PC) ────────────────────────

/** 시각이 된 줄 하나를 차지한다(방식 'me'). test = 시험 줄을 만들어 바로 차지(원장만). 줄 것이 없거나 보내는 PC가 아니면 null */
export async function claim(pc: string, test = false): Promise<KakaoClaim | null> {
  if (!isPcTag(pc)) throw failed()
  return toClaim(await send((client) => client.rpc('kakao_claim', { p_pc: pc, p_test: test })))
}

/** 고른 문구로 시험 줄을 만들어 바로 차지한다(원장만). 솔라피 문구와 이어지지 않은 문구면 DB가 거절해 failed다. 줄 것이 없으면(10건 · 멈춤 · 보내는 PC 아님) null */
export async function claimTalk(pc: string, template: string): Promise<KakaoClaim | null> {
  if (!isPcTag(pc) || !isTemplateId(template)) throw failed()
  return toClaim(await send((client) => client.rpc('kakao_claim_talk', { p_pc: pc, p_template: template })))
}

/**
 * 환자 한 분을 차지한다(원장 · 데스크, 보내는 PC, 방식 '환자에게 보내기'). 되면 그 줄과 이은 문구, 안 되면 까닭.
 * 부르는 쪽은 사람이 확인 창에서 누른 뒤 한 분씩만 부르고, 도우미에는 늘 방금 받은 줄 번호(msg.id)를 준다 — 못 간 분을 다시 차지하면 번호가 바뀐다.
 * 된 줄에도 why 칸(null)이 있어 값이 글자인지로 가른다
 */
export async function claimSend(pc: string, src: KakaoSrc, chart: string, day: string, template: string): Promise<{ why: KakaoSendWhy } | KakaoClaim> {
  if (!isPcTag(pc) || !isOneOf(SRCS, src) || !(isLike(chart, CHART) || (src === 'fu' && isLike(chart, DIRECT))) || !isDay(day) || !isTemplateId(template)) throw failed()
  const data = await send((client) => client.rpc('kakao_send_claim', { p_pc: pc, p_src: src, p_chart: chart, p_day: day, p_template: template }))
  if (isRecord(data) && isText(data.why)) {
    if (!isOneOf(WHYS, data.why)) throw failed()
    return { why: data.why }
  }
  const taken = toClaim(data)
  if (taken === null || taken.talk === null || taken.msg.stage !== 'send' || (DIRECT.test(chart) ? taken.msg.chart !== null || taken.msg.person !== chart : taken.msg.chart !== chart) || taken.msg.day !== day) throw failed()
  return taken
}

function toClaim(data: unknown): KakaoClaim | null {
  if (data === null) return null
  const msg = toMsg(data)
  const link = isRecord(data) ? linkOf(data.solapi_id, data.talk) : undefined
  if (msg === null || link === undefined || !isRecord(data) || !isText(data.body) || data.body === '') throw failed()
  return { msg, body: data.body, ...link }
}

/**
 * 도우미 send · talk · patient 답을 그 줄에 적는다. 적었으면 참(보내는 중 · 확인 못 함이 아닌 줄이면 거짓).
 * 안 보냈으면(sent 거짓) 종류를 null로 준다 — 그래야 보내는 중 끊김(E-KAKAO-NET)이 '실패'가 아니라 '확인 못 함'이 된다.
 * 안 보냈는데 번호가 없으면 DB가 '보냄'으로 적으므로 E-KAKAO-FAILED를 준다
 */
export async function report(id: string, pc: string, result: Omit<KakaoReplyOf<'send'>, 'do'>): Promise<boolean> {
  const { sent, arrived, type } = result
  const code = result.code ?? (sent ? null : 'E-KAKAO-FAILED')
  if (!isLike(id, UUID) || !isPcTag(pc) || !isBool(sent) || !isBool(arrived) || !(type === null || isOneOf(TYPES, type)) || !(code === null || CODE.test(code))) throw failed()
  const data = await send((client) =>
    client.rpc('kakao_report', { p_id: id, p_pc: pc, p_arrived: sent && arrived, p_type: sent ? type : null, p_code: code }),
  )
  if (!isBool(data)) throw failed()
  return data
}
