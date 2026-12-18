import { validatePhrases } from '@/lib/precheck/memo'
import type { PhraseError, Phrases } from '@/lib/precheck/memo/types'

// 메모 설정 파일(specs/claim-memo-file design.md 1): 청구 탭에서 올리고 받는 JSON. 설정 글만 있고 환자 정보는 없다.
// 감싼 모양 { kind, version, hospital, savedAt, phrases } 과 병원 문구만 든 JSON을 함께 받는다

export const MEMO_FILE_KIND = 'ssk-claim-memo-settings'
export const MEMO_FILE_MAX = 1_000_000

export type MemoFileRead =
  | { ok: true; phrases: Phrases; hospital: string | null; savedAt: string | null }
  | { ok: false; why: string; errors: PhraseError[] }

const NOT_JSON = '파일을 읽지 못했어요. JSON 파일인지 확인해 주세요.'
const NOT_SETTINGS = '청구메모 설정 파일이 아니에요.'
const TOO_BIG = '파일이 너무 커요. 1MB 아래 파일만 올릴 수 있어요.'
const HAS_ERRORS = '설정 칸에 고칠 곳이 있어요.'
const LEARN_KEYS = ['learned', 'learnKinds', 'learnWait'] as const

type Rec = Record<string, unknown>
const plain = (value: unknown): value is Rec => typeof value === 'object' && value !== null && !Array.isArray(value)
const textOrNull = (value: unknown): string | null => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null)

/** 올린 파일 글을 읽는다: 병원 문구 · 파일에 적힌 병원 이름 · 만든 때, 또는 쓸 수 없는 까닭(AC-16201.1~3) */
export function readMemoFile(text: string): MemoFileRead {
  if (text.length > MEMO_FILE_MAX) return { ok: false, why: TOO_BIG, errors: [] }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false, why: NOT_JSON, errors: [] }
  }
  if (!plain(parsed)) return { ok: false, why: NOT_SETTINGS, errors: [] }
  const wrapped = parsed.kind === MEMO_FILE_KIND
  const body = wrapped ? parsed.phrases : parsed
  if (!plain(body) || !plain(body.TPL) || !plain(body.CODEMAP)) return { ok: false, why: NOT_SETTINGS, errors: [] }
  const checked = validatePhrases(body)
  if (!checked.ok) return { ok: false, why: HAS_ERRORS, errors: checked.errors }
  return { ok: true, phrases: checked.value, hospital: wrapped ? textOrNull(parsed.hospital) : null, savedAt: wrapped ? textOrNull(parsed.savedAt) : null }
}

/** 학습 쪽(learned · learnKinds · learnWait)은 지금 것을 그대로 두고 나머지는 올린 것(AC-16201.4) */
export function keepLearning(file: Phrases, now: Phrases): Phrases {
  const merged: Rec = { ...(file as unknown as Rec) }
  const current = now as unknown as Rec
  for (const key of LEARN_KEYS) {
    if (current[key] === undefined) delete merged[key]
    else merged[key] = current[key]
  }
  return merged as unknown as Phrases
}

/** 받을 파일 글: 감싼 모양, 들여쓰기 2(AC-16202.1) */
export function memoFileText(phrases: Phrases, hospital: string | null, at: Date): string {
  return JSON.stringify({ kind: MEMO_FILE_KIND, version: 1, hospital: hospital ?? '', savedAt: at.toISOString(), phrases }, null, 2)
}

/** 받을 파일 이름: <병원>-청구메모설정-YYYYMMDD-HHMM.json(한국 시각). 병원 이름을 모르면 앞 조각 없이 */
export function memoFileName(hospital: string | null, at: Date): string {
  const korea = new Date(at.getTime() + 9 * 60 * 60 * 1000).toISOString()
  const stamp = `${korea.slice(0, 4)}${korea.slice(5, 7)}${korea.slice(8, 10)}-${korea.slice(11, 13)}${korea.slice(14, 16)}`
  const name = (hospital ?? '').replace(/[\\/:*?"<>|]/g, '').trim()
  return `${name ? `${name}-` : ''}청구메모설정-${stamp}.json`
}
