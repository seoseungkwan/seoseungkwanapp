import { isYmd } from '@/lib/analytics/dates'
import type { RevisitDryReply, RevisitLink, RevisitPing, RevisitPushReply, RevisitStatus } from '@/types/revisit'

// 도우미 리비짓 명령 답 읽기(spec revisit-sync AC-9715.3, design.md 3-2 reply.ts). 웹 통로 checkResult와 revisit Worker가 쓴다.
// 정한 칸만 있는 숫자 · 참거짓 · 짧은 글자(64자 이하)만 받는다 — 모르는 칸(이름 · 차트번호 · 열쇠 · 토큰)이 섞이거나 꼴이 틀리면 null이고
// 부르는 쪽이 E-BRIDGE-BAD-REPLY로 친다. 돌려주는 값은 정한 칸을 골라 새로 만든다(받은 묶음을 그대로 넘기지 않음).
// 이 파일은 환자 자료 구역(Worker)에서도 불러 쓰므로 네트워크 · 저장소 · console · React를 쓰지 않는다.

type Rec = Record<string, unknown>

const PROTOCOL_V = 1
/** 숫자 칸 상한(서버 기록 검사와 같다) */
const COUNT_MAX = 1_000_000
/** 리비짓 병원 번호(int) 상한 */
const HOSPITAL_MAX = 2_147_483_647
/** 답에 오는 글자 칸의 상한 */
const TEXT_MAX = 64
const TESTED_AT_MAX = 30
const PC_TAG = /^[0-9a-f]{16}$/
// ISO 시각: 날짜 T 시:분[:초[.소수]] 시간대(Z · ±hh:mm)
const ISO_AT = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,7})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/

const isRecord = (x: unknown): x is Rec => typeof x === 'object' && x !== null && !Array.isArray(x)
const isBool = (x: unknown): x is boolean => typeof x === 'boolean'
const isCount = (x: unknown): x is number => Number.isInteger(x) && (x as number) >= 0 && (x as number) <= COUNT_MAX
const isHospital = (x: unknown): x is number => Number.isInteger(x) && (x as number) >= 1 && (x as number) <= HOSPITAL_MAX
const isPcTag = (x: unknown): x is string => typeof x === 'string' && PC_TAG.test(x)

function isTestedAt(x: unknown): x is string {
  if (typeof x !== 'string' || x.length > Math.min(TESTED_AT_MAX, TEXT_MAX)) return false
  const m = ISO_AT.exec(x)
  return m !== null && isYmd(m[1]) && Number.isFinite(Date.parse(x))
}

/** 판(v)이 1이고 required 칸을 모두 갖고 그 밖의 칸이 없다 */
function exact(x: unknown, keys: readonly string[]): x is Rec {
  if (!isRecord(x) || x.v !== PROTOCOL_V) return false
  const own = Object.keys(x)
  return own.length === keys.length && keys.every((k) => Object.hasOwn(x, k))
}

const STATUS_KEYS = ['v', 'hasKey', 'hospital', 'pcTag', 'testedAt'] as const

/** revisit.status 답 {v, hasKey, hospital, pcTag, testedAt}(열쇠가 없으면 false · null) */
export function readStatus(data: unknown): RevisitStatus | null {
  if (!exact(data, STATUS_KEYS)) return null
  const { hasKey, hospital, pcTag, testedAt } = data
  if (!isBool(hasKey)) return null
  if (hospital !== null && !isHospital(hospital)) return null
  if (pcTag !== null && !isPcTag(pcTag)) return null
  if (testedAt !== null && !isTestedAt(testedAt)) return null
  return { v: PROTOCOL_V, hasKey, hospital, pcTag, testedAt }
}

const PING_KEYS = ['v', 'ok', 'hospital', 'testedAt'] as const

/** revisit.ping 답 {v, ok:true, hospital, testedAt}(연결 시험이 안 되면 답 대신 오류 번호가 온다) */
export function readPing(data: unknown): RevisitPing | null {
  if (!exact(data, PING_KEYS)) return null
  const { ok, hospital, testedAt } = data
  if (ok !== true || !isHospital(hospital) || !isTestedAt(testedAt)) return null
  return { v: PROTOCOL_V, ok: true, hospital, testedAt }
}

const LINK_SAVED_KEYS = ['v', 'saved', 'hospital', 'pcTag', 'testedAt'] as const
const LINK_CANCELED_KEYS = ['v', 'saved'] as const

/** revisit.link 답: 저장 {v, saved:true, hospital, pcTag, testedAt} · 취소 · 창 닫힘 {v, saved:false} */
export function readLink(data: unknown): RevisitLink | null {
  if (exact(data, LINK_CANCELED_KEYS)) return data.saved === false ? { v: PROTOCOL_V, saved: false } : null
  if (!exact(data, LINK_SAVED_KEYS)) return null
  const { saved, hospital, pcTag, testedAt } = data
  if (saved !== true || !isHospital(hospital) || !isPcTag(pcTag) || !isTestedAt(testedAt)) return null
  return { v: PROTOCOL_V, saved: true, hospital, pcTag, testedAt }
}

const DRY_COUNTS = ['picked', 'visit', 'tagOnly', 'batches'] as const
const PUSH_COUNTS = ['picked', 'visit', 'tagOnly', 'sent', 'created', 'updated', 'same', 'noPhone', 'rejected', 'duplicate', 'left'] as const

function countsOf<K extends string>(data: Rec, keys: readonly K[]): Record<K, number> | null {
  const out = {} as Record<K, number>
  for (const k of keys) {
    const n = data[k]
    if (!isCount(n)) return null
    out[k] = n
  }
  return out
}

/** revisit.push 답(조각을 모은 JSON): 미리 세기 {v, dry:true, …숫자 넷} · 묶음 {v, dry:false, …숫자 열하나, more} */
export function readPushReply(data: unknown): RevisitDryReply | RevisitPushReply | null {
  if (!isRecord(data)) return null
  if (data.dry === true) {
    if (!exact(data, ['v', 'dry', ...DRY_COUNTS])) return null
    const c = countsOf(data, DRY_COUNTS)
    return c === null ? null : { v: PROTOCOL_V, dry: true, ...c }
  }
  if (data.dry !== false || !exact(data, ['v', 'dry', ...PUSH_COUNTS, 'more'])) return null
  const c = countsOf(data, PUSH_COUNTS)
  if (c === null || !isBool(data.more)) return null
  return { v: PROTOCOL_V, dry: false, ...c, more: data.more }
}
