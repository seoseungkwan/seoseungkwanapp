import type { SupabaseClient } from '@supabase/supabase-js'
import { isOwnGrade, MAX_OWN_DX, OWN_CODE, OWN_DX } from '@/lib/precheck/ownDx'
import { safeReason } from '@/lib/precheck/sam/pairs'
import type { ErrorCode } from '@/types/errors'
import type { SamCut, SamPair, SamSettings } from '@/types/sam'

// SAM점검 병원 설정 읽기 · 저장(브라우저 → Supabase RLS, specs/sam-check REQ-13004). 표 sam_check_settings는 병원마다 한 줄이다.
// 보내는 것은 처방 코드 · 상병 코드 · 짝의 등급 · 기본 기준에 더한 짝 표시(청구메모 처방별 필요 상병, specs/claim-own-dx · claim-easy) · 깎인 까닭 · 수 · 금액 · 넣은 날뿐이다. 이름 · 번호 · 진료일은 정해진 칸(clean*)에서 걸러진다.
// 병원 번호는 거르지도 보내지도 않는다(DB 기본값 · 정책)

export class SamSettingsError extends Error {
  readonly code: ErrorCode = 'E-SAM-SETTINGS'
  constructor(options?: ErrorOptions) {
    super('E-SAM-SETTINGS', options)
    this.name = 'SamSettingsError'
  }
}

const TABLE = 'sam_check_settings'
const COLUMNS = 'pairs, cuts, updated_at'
const MAX_PAIRS = 300
const MAX_CUTS = 800
const TRIES = 3
/** 처방 코드 · 상병 코드 모양. 화면의 짝 더하기도 같은 것을 쓴다 */
export const SAM_CODE = /^(?:[A-Z]{1,2}\d{3,8}[A-Z0-9]{0,3}|\d{9})$/
export const SAM_DX = /^[A-Z]\d{1,5}$/

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const count = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

/** 짝: 청구메모의 처방별 필요 상병이 비트 처방 코드 · 상병 앞 글자 하나(M)도 넣는다(claim-own-dx AC-15201.2). 등급은 맞는 것만 남긴다(AC-15201.1). plus는 ok 짝에만 있다(claim-easy AC-15303.2) */
function cleanPair(value: unknown): SamPair[] {
  if (!isRecord(value) || typeof value.code !== 'string' || !OWN_CODE.test(value.code) || (value.mode !== 'need' && value.mode !== 'ok') || !Array.isArray(value.dx)) return []
  const dx = value.dx.filter((item): item is string => typeof item === 'string' && OWN_DX.test(item)).slice(0, MAX_OWN_DX)
  return dx.length ? [{ code: value.code, dx, mode: value.mode, ...(isOwnGrade(value.grade) ? { grade: value.grade } : {}), ...(value.mode === 'ok' && value.plus === true ? { plus: true } : {}) }] : []
}
function cleanCut(value: unknown): SamCut[] {
  if (!isRecord(value) || typeof value.code !== 'string' || !SAM_CODE.test(value.code) || typeof value.reason !== 'string' || typeof value.dx3 !== 'string') return []
  if ((value.dx3 && !SAM_DX.test(value.dx3)) || !count(value.n) || !count(value.amt) || typeof value.day !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value.day)) return []
  return [{ code: value.code, reason: safeReason(value.reason.slice(0, 80)), dx3: value.dx3, n: value.n, amt: value.amt, day: value.day }]
}
const listOf = <T,>(value: unknown, clean: (item: unknown) => T[], max: number): T[] => (Array.isArray(value) ? value.flatMap(clean).slice(0, max) : [])
const clean = (value: { pairs?: unknown; cuts?: unknown }): SamSettings => ({ pairs: listOf(value.pairs, cleanPair, MAX_PAIRS), cuts: listOf(value.cuts, cleanCut, MAX_CUTS) })

type Row = { pairs: unknown; cuts: unknown; updated_at: string }
type Reply = { data: Row | null; error: { code?: string } | null }

async function ask(run: () => PromiseLike<unknown>): Promise<Reply> {
  try {
    return (await run()) as Reply
  } catch (cause) {
    throw new SamSettingsError({ cause })
  }
}

async function readRow(sb: SupabaseClient): Promise<Row | null> {
  const { data, error } = await ask(() => sb.from(TABLE).select(COLUMNS).maybeSingle())
  if (error) throw new SamSettingsError({ cause: error })
  return data
}

export async function readSamSettings(sb: SupabaseClient): Promise<SamSettings> {
  return clean((await readRow(sb)) ?? {})
}

/** 지금 저장된 것에 change를 적용해 저장하고 저장된 것을 돌려준다. 그 사이 다른 창이 바꿨으면 다시 읽어 한 번 더 한다 */
export async function saveSamSettings(sb: SupabaseClient, change: (now: SamSettings) => SamSettings): Promise<SamSettings> {
  for (let i = 0; i < TRIES; i++) {
    const row = await readRow(sb)
    const next = clean(change(clean(row ?? {})))
    const { data, error } = await ask(() =>
      row ? sb.from(TABLE).update(next).eq('updated_at', row.updated_at).select(COLUMNS).maybeSingle() : sb.from(TABLE).insert(next).select(COLUMNS).maybeSingle(),
    )
    if (error && !(row === null && error.code === '23505')) throw new SamSettingsError({ cause: error })
    if (!error && data) return next
  }
  throw new SamSettingsError()
}

const cutKey = (cut: SamCut) => `${cut.code}|${cut.reason}|${cut.dx3}`
/** 새로 넣는 것이 같은 것을 대신한다(같은 통보서를 두 번 올려도 두 배가 되지 않는다). 금액이 큰 800개까지 */
export function mergeCuts(now: readonly SamCut[], added: readonly SamCut[]): SamCut[] {
  const fresh = new Set(added.map(cutKey))
  return [...added, ...now.filter((cut) => !fresh.has(cutKey(cut)))].sort((a, b) => b.amt - a.amt).slice(0, MAX_CUTS)
}
