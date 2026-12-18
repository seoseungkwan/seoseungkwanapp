import type { KakaoDo, KakaoKept, KakaoLinkState, KakaoPerson, KakaoReply, KakaoReplyOf, KakaoSmsType, SolapiChannel, SolapiTemplate } from '@/types/kakao'

// 도우미 카톡 답 읽기(spec kakao-alimtalk AC-11315.4 · AC-11325.1, design.md 3-5 · 3-8). Worker가 조각을 모아 푼 JSON을 넘긴다.
// 아홉 답의 정한 칸만 받고, 모르는 칸이 있거나 꼴이 틀리면 null이다 — 부르는 쪽이 E-BRIDGE-BAD-REPLY로 친다.
// 환자 이름 · 가린 번호가 지나므로 네트워크 · 저장소 · console을 쓰지 않는다. 전체 전화번호 꼴이 한 줄에라도 있으면 답을 통째로 버린다.
// talks(솔라피 채널 · 문구)만 전화번호 꼴을 보지 않는다 — 환자 값이 없는 답이고 문구 글에 의원 전화가 있을 수 있다. 대신 칸 꼴 · 길이 · 개수를 본다

type Rec = Record<string, unknown>

const VERSION = 1
const KIND = 'kakao'
const LIST_MAX = 100
const NAME_MAX = 40
const SENT_MAX = 1_000
const CHANNELS_MAX = 100
const TEMPLATES_MAX = 200
const SOLAPI_NAME_MAX = 200
/** 우리 문구 글 한도와 같다(도우미가 여기까지만 준다) */
const CONTENT_MAX = 1_000
const CHART = /^\d{1,10}$/
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const PC_TAG = /^[0-9a-f]{16}$/
const CODE = /^E-[A-Z0-9-]{1,40}$/
const SOLAPI_ID = /^[A-Za-z0-9_-]{1,64}$/
const TEMPLATE_STATES: readonly SolapiTemplate['state'][] = ['ok', 'wait', 'reject', 'off']
/** 가린 번호 꼴 '010-****-1234' · '051-***-1105' — 별이 셋 이상 이어진다. 대표 번호 · 국번 없는 번호('1588-****' · '***-1105')도 받는다(한 줄 때문에 답을 통째로 버리지 않게) */
const MASK = /^(?:\d{2,4}-)?\*{3,8}(?:-\d{1,4})?$/
/** 전체 휴대폰 꼴(나눔 글자를 뺀 뒤). 나라 번호 82를 앞에 둔 것도 */
const FULL_PHONE = /(?:01|821)\d{8,9}/

const isRecord = (x: unknown): x is Rec => typeof x === 'object' && x !== null && !Array.isArray(x)
const isBool = (x: unknown): x is boolean => typeof x === 'boolean'
const isText = (x: unknown, shape: RegExp): x is string => typeof x === 'string' && shape.test(x)
const isTextOrNull = (x: unknown, shape: RegExp): x is string | null => x === null || isText(x, shape)

/** 전체 전화번호 꼴이 든 글인가(전각 숫자, 줄표 · 빈칸 · 점 · 괄호로 나눈 것도). 가린 번호 · 꼬리표 · 예약 id는 꼴이 정확해 여기서 보지 않는다 */
const hasFullPhone = (text: string) => FULL_PHONE.test(text.normalize('NFKC').replace(/[^\p{L}\p{N}*]/gu, ''))
/** 답의 오류 번호 칸 */
const isCode = (x: unknown): x is string | null => x === null || (isText(x, CODE) && !hasFullPhone(x))

/** 그 칸을 모두 갖고 그 밖의 칸이 없는 묶음 */
function hasOnly(x: unknown, keys: readonly string[]): x is Rec {
  return isRecord(x) && Object.keys(x).length === keys.length && keys.every((key) => Object.hasOwn(x, key))
}

/** v · kind · do가 맞고 정한 칸을 모두 갖고 그 밖의 칸이 없다 */
function exact(x: unknown, what: KakaoDo, keys: readonly string[]): x is Rec {
  return hasOnly(x, ['v', 'kind', 'do', ...keys]) && x.v === VERSION && x.kind === KIND && x.do === what
}

const LINK_KEYS = ['linked', 'pcTag', 'sender', 'test', 'sentToday'] as const

function linkState({ linked, pcTag, sender, test, sentToday }: Rec): KakaoLinkState | null {
  if (!isBool(linked) || !isTextOrNull(pcTag, PC_TAG) || !isTextOrNull(sender, MASK) || !isTextOrNull(test, MASK)) return null
  if (!Number.isInteger(sentToday) || (sentToday as number) < 0 || (sentToday as number) > SENT_MAX) return null
  return { linked, pcTag, sender, test, sentToday: sentToday as number }
}

function listOf<T>(x: unknown, read: (line: unknown) => T | null, max = LIST_MAX): T[] | null {
  if (!Array.isArray(x) || x.length > max) return null
  const out: T[] = []
  for (const line of x) {
    const item = read(line)
    if (item === null) return null
    out.push(item)
  }
  return out
}

/** [차트번호, 이름, 가린 번호, 종류]. 번호 없음('n')만 가린 번호가 빈 글이다 */
function person(line: unknown): KakaoPerson | null {
  if (!Array.isArray(line) || line.length !== 4) return null
  const [chart, name, mask, kind] = line as unknown[]
  if (!isText(chart, CHART) || typeof name !== 'string' || name.length > NAME_MAX) return null
  if (hasFullPhone(chart) || hasFullPhone(name)) return null
  if (kind === 'n') return mask === '' ? { chart, name, mask, kind } : null
  return (kind === 'm' || kind === 't') && isText(mask, MASK) ? { chart, name, mask, kind } : null
}

/** [예약 id, 가린 번호] */
function kept(line: unknown): KakaoKept | null {
  if (!Array.isArray(line) || line.length !== 2) return null
  const [apptId, mask] = line as unknown[]
  return isText(apptId, UUID) && isText(mask, MASK) ? { apptId, mask } : null
}

/** DB char_length처럼 코드포인트로 센 글자 수가 한도 안인 글 */
const isWithin = (x: unknown, max: number): x is string => typeof x === 'string' && [...x].length <= max

/** [번호, 이름, 검색용 아이디] */
function channel(line: unknown): SolapiChannel | null {
  if (!Array.isArray(line) || line.length !== 3) return null
  const [id, name, searchId] = line as unknown[]
  return isText(id, SOLAPI_ID) && isWithin(name, SOLAPI_NAME_MAX) && name.trim() !== '' && isWithin(searchId, SOLAPI_NAME_MAX) ? { id, name, searchId } : null
}

/** 고를 수 없는(통과가 아닌) 문구는 이름 · 글이 비어 있을 수 있다 — 그 하나 때문에 목록을 버리지 않는다 */
function template(line: unknown): SolapiTemplate | null {
  if (!hasOnly(line, ['id', 'channel', 'name', 'state', 'content', 'title', 'sub'])) return null
  const { id, channel: channelId, name, content, title, sub } = line
  const state = TEMPLATE_STATES.find((one) => one === line.state)
  if (!isText(id, SOLAPI_ID) || !isText(channelId, SOLAPI_ID) || state === undefined) return null
  if (!isWithin(name, SOLAPI_NAME_MAX) || !isWithin(content, CONTENT_MAX)) return null
  if (state === 'ok' && (name.trim() === '' || content.trim() === '')) return null
  if (!(title === null || isWithin(title, SOLAPI_NAME_MAX)) || !(sub === null || isWithin(sub, SOLAPI_NAME_MAX))) return null
  return { id, channelId, name, state, content, title, sub }
}

/** 보낸 결과 네 칸(send · talk · patient). types = 그 물음이 낼 수 있는 종류 */
function outcome(what: KakaoDo, x: unknown, types: readonly KakaoSmsType[]) {
  if (!exact(x, what, ['sent', 'arrived', 'type', 'code'])) return null
  const { sent, arrived, code } = x
  const type = x.type === null ? null : types.find((one) => one === x.type)
  return isBool(sent) && isBool(arrived) && type !== undefined && isCode(code) ? { sent, arrived, type, code } : null
}

function read(what: KakaoDo, x: unknown): KakaoReply | null {
  switch (what) {
    case 'status': {
      const state = exact(x, what, LINK_KEYS) ? linkState(x) : null
      return state === null ? null : { do: what, ...state }
    }
    case 'link': {
      if (!exact(x, what, ['saved', ...LINK_KEYS]) || !isBool(x.saved)) return null
      const state = linkState(x)
      return state === null ? null : { do: what, saved: x.saved, ...state }
    }
    case 'ping':
      return exact(x, what, ['ok', 'code']) && isBool(x.ok) && isCode(x.code) ? { do: what, ok: x.ok, code: x.code } : null
    case 'token':
      return exact(x, what, ['token']) && isText(x.token, /^[0-9a-f]{24}$/) ? { do: what, token: x.token } : null
    case 'lookup':
    case 'people': {
      if (!exact(x, what, ['people', 'kept'])) return null
      const people = listOf(x.people, person)
      const keptList = listOf(x.kept, kept)
      return people === null || keptList === null ? null : { do: what, people, kept: keptList }
    }
    case 'keep':
      return exact(x, what, ['ok']) && isBool(x.ok) ? { do: what, ok: x.ok } : null
    case 'send': {
      const result = outcome(what, x, ['SMS', 'LMS'])
      return result === null ? null : { do: what, ...result }
    }
    case 'talks': {
      if (!exact(x, what, ['code', 'channels', 'templates']) || !isCode(x.code)) return null
      const channels = listOf(x.channels, channel, CHANNELS_MAX)
      const templates = listOf(x.templates, template, TEMPLATES_MAX)
      return channels === null || templates === null ? null : { do: what, code: x.code, channels, templates }
    }
    case 'talk':
    case 'direct':
    case 'patient': {
      const result = outcome(what, x, ['ATA'])
      return result === null ? null : { do: what, ...result }
    }
  }
}

/** 물은 일(what)의 답이면 정한 칸만 골라 새로 만들어 주고, 아니면 null */
export function readKakaoReply<D extends KakaoDo>(what: D, json: unknown): KakaoReplyOf<D> | null {
  return read(what, json) as KakaoReplyOf<D> | null
}
