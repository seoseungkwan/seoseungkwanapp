import { isRecord } from '@/lib/bridge/protocol'
import type { SamFolderView, SamFound } from '@/types/sam'
import { KINDS } from './parse'

// 도우미 sam.latest 답 검사(specs/sam-check REQ-13007) [환자 자료 구역]. 모양이 하나라도 틀리면 null이고 호출한 쪽이 E-BRIDGE-BAD-REPLY로 끝낸다

const ID = /^[0-9a-f]{16}$/
const MONTH = /^20\d{2}(0[1-9]|1[0-2])$/
const AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/
const PLACES: readonly unknown[] = ['new', 'sent', 'kept'] satisfies SamFound['place'][]
const matches = (value: unknown, shape: RegExp): value is string => typeof value === 'string' && shape.test(value)

function readFile(file: unknown): SamFound | null {
  if (!isRecord(file)) return null
  const { id, place, form, month, claims, at } = file
  if (!matches(id, ID) || !PLACES.includes(place) || typeof form !== 'string' || !Object.hasOwn(KINDS, form) || !matches(at, AT)) return null
  if (month !== null && !matches(month, MONTH)) return null
  if (claims !== null && !(Number.isSafeInteger(claims) && Number(claims) >= 0)) return null
  return { id, place: place as SamFound['place'], kind: KINDS[form], month, claims: claims as number | null, at }
}

/** 찾은 목록 */
export function readFolder(json: unknown): SamFolderView | null {
  if (!isRecord(json) || json.v !== 1 || typeof json.found !== 'boolean' || !Array.isArray(json.files) || !Array.isArray(json.locked)) return null
  const files = json.files.map(readFile)
  const locked: unknown[] = json.locked
  if (!files.every((file) => file !== null) || !locked.every((at) => matches(at, AT))) return null
  return { found: json.found, files, locked }
}

/** 고른 파일 하나의 바이트 */
export function readPicked(json: unknown): Uint8Array | null {
  if (!isRecord(json) || json.v !== 1 || typeof json.data !== 'string') return null
  try {
    return Uint8Array.from(atob(json.data), (letter) => letter.charCodeAt(0))
  } catch {
    return null
  }
}
