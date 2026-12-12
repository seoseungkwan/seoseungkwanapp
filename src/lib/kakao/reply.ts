import type { KakaoDo, KakaoKept, KakaoLinkState, KakaoPerson, KakaoReply, KakaoReplyOf } from '@/types/kakao'

// 도우미 카톡 답 읽기(spec kakao-alimtalk AC-11315.4, design.md 3-5). Worker가 조각을 모아 푼 JSON을 넘긴다.
// 여섯 답의 정한 칸만 받고, 모르는 칸이 있거나 꼴이 틀리면 null이다 — 부르는 쪽이 E-BRIDGE-BAD-REPLY로 친다.
// 환자 이름 · 가린 번호가 지나므로 네트워크 · 저장소 · console을 쓰지 않는다. 전체 전화번호 꼴이 한 줄에라도 있으면 답을 통째로 버린다.

type Rec = Record<string, unknown>

const VERSION = 1
const KIND = 'kakao'
const LIST_MAX = 100
const NAME_MAX = 40
const SENT_MAX = 1_000
const CHART = /^\d{1,10}$/
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const PC_TAG = /^[0-9a-f]{16}$/
const CODE = /^E-[A-Z0-9-]{1,40}$/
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

/** v · kind · do가 맞고 정한 칸을 모두 갖고 그 밖의 칸이 없다 */
function exact(x: unknown, what: KakaoDo, keys: readonly string[]): x is Rec {
  if (!isRecord(x) || x.v !== VERSION || x.kind !== KIND || x.do !== what) return false
  return Object.keys(x).length === keys.length + 3 && keys.every((key) => Object.hasOwn(x, key))
}

const LINK_KEYS = ['linked', 'pcTag', 'sender', 'test', 'sentToday'] as const

function linkState({ linked, pcTag, sender, test, sentToday }: Rec): KakaoLinkState | null {
  if (!isBool(linked) || !isTextOrNull(pcTag, PC_TAG) || !isTextOrNull(sender, MASK) || !isTextOrNull(test, MASK)) return null
  if (!Number.isInteger(sentToday) || (sentToday as number) < 0 || (sentToday as number) > SENT_MAX) return null
  return { linked, pcTag, sender, test, sentToday: sentToday as number }
}

function listOf<T>(x: unknown, read: (line: unknown) => T | null): T[] | null {
  if (!Array.isArray(x) || x.length > LIST_MAX) return null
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
    case 'people': {
      if (!exact(x, what, ['people', 'kept'])) return null
      const people = listOf(x.people, person)
      const keptList = listOf(x.kept, kept)
      return people === null || keptList === null ? null : { do: what, people, kept: keptList }
    }
    case 'keep':
      return exact(x, what, ['ok']) && isBool(x.ok) ? { do: what, ok: x.ok } : null
    case 'send': {
      if (!exact(x, what, ['sent', 'arrived', 'type', 'code'])) return null
      const { sent, arrived, type, code } = x
      if (!isBool(sent) || !isBool(arrived) || !(type === null || type === 'SMS' || type === 'LMS') || !isCode(code)) return null
      return { do: what, sent, arrived, type, code }
    }
  }
}

/** 물은 일(what)의 답이면 정한 칸만 골라 새로 만들어 주고, 아니면 null */
export function readKakaoReply<D extends KakaoDo>(what: D, json: unknown): KakaoReplyOf<D> | null {
  return read(what, json) as KakaoReplyOf<D> | null
}
