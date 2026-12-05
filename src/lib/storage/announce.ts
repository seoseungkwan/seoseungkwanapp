import type { SupabaseClient } from '@supabase/supabase-js'
import { pickProblem, readInfo, sizeText, type AnnounceFile, type Announcement, type ReadClinic, type ReadInfo } from '@/lib/announce/announce'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { ErrorCode } from '@/types/errors'

// 공지사항 목록·읽은 의원·안 읽음·읽음 표시·쓰기·지우기·받기 (specs/announce design.md 4절, REQ-2753 · ADR-065).
// 브라우저 Supabase 클라이언트로만 한다(ADR-004). 공용 표 셋(announcements·announcement_files·announcement_reads)은
// 표 권한이 없고 정의자 함수 여섯으로만 읽고 쓴다(supabase/migrations/20261205100000_announce.sql). 파일은 비공개 바구니
// announce에 폴더 없이 uuid 이름으로 둔다(원래 이름은 표에). 읽기·받기는 승인된 원장과 관리자만 되고 데스크는 못 읽는다.
// 쓰기·지우기는 관리자만, 다른 의원 보는 중이면 함수가 42501로 막고 readOnlyFetch가 올리기 서명·지우기를 막는다.
// 쓰기는 새 파일 먼저(하나씩 서명 올리기, XMLHttpRequest PUT — 진행률·멈춤) → announce_save(글·파일 줄 한 번에) → 뺀 파일 지우기.
// 남는 것이 생겨도 '글에 없는 바구니 파일'(안 보임) 쪽이 되게 한다. 지우기는 바구니 파일 먼저 → announce_delete.
// 실패는 AnnounceError(번호, 너무 큰 파일만 그 파일 이름·크기 글자) 하나로 바꾼다. Supabase 오류 글·파일 내용은 버리고 밖으로 내지 않는다.
// 안 읽은 id·읽음 표시는 앱 틀이 60초마다 부르므로 던지지 않고 null·false다(클라이언트를 못 만들어도). 콘솔·브라우저 저장소를 쓰지 않는다

export type AnnounceErrorCode = Extract<ErrorCode, `E-ANNOUNCE-${string}`>
/** 오류 카드 무엇이 글의 {file}·{size}를 채울 글자(E-ANNOUNCE-FILE-SIZE만) */
export type AnnounceFill = { file: string; size: string }

const BUCKET = 'announce'
const LIST = 'announce_list'
const READ_CLINICS = 'announce_read_clinics'
const UNREAD = 'announce_unread'
const MARK_READ = 'announce_mark_read'
const SAVE = 'announce_save'
const DELETE = 'announce_delete'
const SIGNED_SECONDS = 60
const OCTET = 'application/octet-stream'
/** announce_save가 글 파일이 다섯을 넘을 때 주는 번호(check_violation) */
const TOO_MANY_FILES = '23514'

/** 공지사항 실패. 번호(와 너무 큰 파일의 이름·크기 글자)만 갖고, 받은 값과 원래 오류 글은 옮기지 않는다 */
export class AnnounceError extends Error {
  readonly code: AnnounceErrorCode
  declare readonly fill?: AnnounceFill
  constructor(code: AnnounceErrorCode, fill?: AnnounceFill) {
    super(code)
    this.code = code
    this.name = 'AnnounceError'
    if (fill) this.fill = { file: fill.file, size: fill.size }
  }
}

/** 쓰기를 멈춤(signal). 오류가 아니다 — 글은 고치기 전 그대로이고 이번에 올린 파일은 지운다 */
export class AnnounceStopped extends Error {
  constructor() {
    super('stopped')
    this.name = 'AnnounceStopped'
  }
}

type Reply = { data: unknown; error: unknown }
type Rec = Record<string, unknown>

const isRecord = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v)
const isFilled = (v: unknown): v is string => typeof v === 'string' && v !== ''
const isTime = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v))
const isSize = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0

const tooBig = (file: File) => new AnnounceError('E-ANNOUNCE-FILE-SIZE', { file: file.name, size: sizeText(file.size) })

// ── 줄 모양 ──────────────────────────────────────────────

/** 파일 한 칸. 모양이 틀리면 null(그 파일만 버림) */
function toFile(v: unknown): AnnounceFile | null {
  if (!isRecord(v) || !isFilled(v.id) || !isFilled(v.name) || !isFilled(v.path) || !isSize(v.size)) return null
  return { id: v.id, name: v.name, path: v.path, size: v.size }
}

/** announce_list 한 줄 → Announcement. 모양이 틀리면 null(버림) */
function toAnnouncement(row: unknown): Announcement | null {
  if (!isRecord(row)) return null
  const { id, title, body, pinned, files, unread } = row
  const createdAt = row.created_at
  const editedAt = row.edited_at === null ? null : isTime(row.edited_at) ? row.edited_at : undefined
  if (!isFilled(id) || !isFilled(title) || !isFilled(body) || typeof pinned !== 'boolean' || typeof unread !== 'boolean') return null
  if (!isTime(createdAt) || editedAt === undefined || !Array.isArray(files)) return null
  return { id, title, body, pinned, createdAt, editedAt, files: files.flatMap((f: unknown) => toFile(f) ?? []), unread }
}

/** 읽은 의원 한 칸. 모양이 틀리면 null(그 의원만 버림) */
function toClinic(v: unknown): ReadClinic | null {
  if (!isRecord(v) || !isFilled(v.hospitalId) || typeof v.name !== 'string' || typeof v.author !== 'boolean') return null
  const readAt = v.readAt === null ? null : isTime(v.readAt) ? v.readAt : undefined
  if (readAt === undefined) return null
  return { hospitalId: v.hospitalId, name: v.name, readAt, author: v.author }
}

// ── 읽기 ────────────────────────────────────────────────

/**
 * 공지 목록(고정 먼저·새 글부터 500개, 받은 차례 그대로). ids를 주면 그 글만(빈 목록이면 부르지 않고 빈 배열).
 * 실패는 E-ANNOUNCE-READ-FAILED — 빈 목록으로 보이지 않는다
 */
export async function listAnnouncements(ids?: readonly string[]): Promise<Announcement[]> {
  if (ids !== undefined && ids.length === 0) return []
  let reply: Reply
  try {
    reply = await supabaseBrowser().rpc(LIST, ids === undefined ? {} : { p_ids: [...ids] })
  } catch {
    throw new AnnounceError('E-ANNOUNCE-READ-FAILED')
  }
  if (reply.error || !Array.isArray(reply.data)) throw new AnnounceError('E-ANNOUNCE-READ-FAILED')
  return reply.data.flatMap((row: unknown) => toAnnouncement(row) ?? [])
}

/** 관리자 자기 로그인의 읽은 의원: 글 id → readInfo. 실패(관리자 아님 42501 포함)는 E-ANNOUNCE-READ-FAILED */
export async function readClinics(): Promise<Map<string, ReadInfo>> {
  let reply: Reply
  try {
    reply = await supabaseBrowser().rpc(READ_CLINICS)
  } catch {
    throw new AnnounceError('E-ANNOUNCE-READ-FAILED')
  }
  if (reply.error || !Array.isArray(reply.data)) throw new AnnounceError('E-ANNOUNCE-READ-FAILED')
  const reads = new Map<string, ReadInfo>()
  for (const row of reply.data as unknown[]) {
    if (!isRecord(row) || !isFilled(row.announcement_id) || !Array.isArray(row.clinics)) continue
    reads.set(row.announcement_id, readInfo(row.clinics.flatMap((c: unknown) => toClinic(c) ?? [])))
  }
  return reads
}

/** 이 계정의 안 읽은 공지 id(켜 둔 동안 확인). 실패는 던지지 않고 null */
export async function unreadAnnouncementIds(): Promise<string[] | null> {
  try {
    const { data, error }: Reply = await supabaseBrowser().rpc(UNREAD)
    if (error || !Array.isArray(data)) return null
    return [...new Set((data as unknown[]).filter(isFilled))]
  } catch {
    return null
  }
}

/** 읽음 표시(처음 읽은 때 그대로). 실패(보는 중·데스크 42501 포함)는 던지지 않고 거짓 — 다음에 다시 뜬다 */
export async function markAnnouncementRead(id: string): Promise<boolean> {
  try {
    const { error }: Reply = await supabaseBrowser().rpc(MARK_READ, { p_id: id })
    return !error
  } catch {
    return false
  }
}

// ── 받기 ────────────────────────────────────────────────

/** 서명 주소로 가는 숨은 링크를 한 번 눌러 원래 파일 이름으로 저장하게 한다(자료실 downloadLibraryFile과 같은 방법). 실패는 E-ANNOUNCE-DOWNLOAD-FAILED */
export async function downloadAnnounceFile(file: AnnounceFile): Promise<void> {
  try {
    const { data, error }: Reply = await supabaseBrowser().storage.from(BUCKET).createSignedUrl(file.path, SIGNED_SECONDS)
    const url = isRecord(data) ? data.signedUrl : undefined
    if (error || !isFilled(url) || !/^https?:\/\//.test(url)) throw new AnnounceError('E-ANNOUNCE-DOWNLOAD-FAILED')
    // storage-js의 download 옵션은 이름을 두 번 바꿔 적어 한글·+ # & % 이름이 깨진다 → 주소에 한 번만 붙인다(자료실 TASK-6과 같음)
    const named = new URL(url)
    named.searchParams.set('download', file.name)
    const link = document.createElement('a')
    try {
      link.href = named.toString()
      link.rel = 'noopener'
      link.hidden = true
      document.body.append(link)
      link.click()
    } finally {
      link.remove()
    }
  } catch {
    throw new AnnounceError('E-ANNOUNCE-DOWNLOAD-FAILED')
  }
}

// ── 쓰기 ────────────────────────────────────────────────

/** 쓰기 창이 넘기는 글. keep·drop은 고치기 전 글의 파일을 나눈 것, add는 새로 고른 파일 */
export type AnnounceDraft = {
  id: string | null
  title: string
  body: string
  pinned: boolean
  keep: AnnounceFile[]
  drop: AnnounceFile[]
  add: File[]
}
export type SaveOptions = { onProgress?: (sent: number, total: number) => void; signal?: AbortSignal }

/** Storage가 너무 큰 파일에 주는 답: HTTP 413, 또는 HTTP 400 + 몸통 JSON statusCode '413' */
function isTooBig(status: number, body: string): boolean {
  if (status === 413) return true
  if (status !== 400) return false
  try {
    const parsed: unknown = JSON.parse(body)
    return isRecord(parsed) && parsed.statusCode === '413'
  } catch {
    return false
  }
}

/** 새 uuid 이름의 올리기 서명 주소. 실패는 E-ANNOUNCE-SAVE-FAILED */
async function signUpload(client: SupabaseClient, path: string): Promise<string> {
  try {
    const { data, error }: Reply = await client.storage.from(BUCKET).createSignedUploadUrl(path)
    const signed = isRecord(data) ? data.signedUrl : undefined
    if (error || !isFilled(signed)) throw new AnnounceError('E-ANNOUNCE-SAVE-FAILED')
    return signed
  } catch {
    throw new AnnounceError('E-ANNOUNCE-SAVE-FAILED')
  }
}

/** 서명한 올리기 주소에 파일을 PUT. 2xx만 성공, 너무 크면 그 파일의 FILE-SIZE, 멈추면 AnnounceStopped. onLoaded는 이 파일에서 보낸 바이트 */
function put(url: string, file: File, onLoaded: (loaded: number) => void, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    let settled = false
    let xhr: XMLHttpRequest | undefined
    const onAbort = () => {
      xhr?.abort()
      finish(new AnnounceStopped())
    }
    const finish = (failure?: Error) => {
      if (settled) return
      settled = true
      signal?.removeEventListener('abort', onAbort)
      if (failure) reject(failure)
      else resolve()
    }
    const failed = () => finish(new AnnounceError('E-ANNOUNCE-SAVE-FAILED'))
    try {
      xhr = new XMLHttpRequest()
      const request = xhr
      request.open('PUT', url)
      request.setRequestHeader('content-type', file.type || OCTET)
      request.upload.onprogress = (event) => {
        if (!settled) onLoaded(Math.min(event.loaded, file.size))
      }
      request.onload = () => {
        if (request.status >= 200 && request.status < 300) finish()
        else if (isTooBig(request.status, request.responseText)) finish(tooBig(file))
        else failed()
      }
      request.onerror = failed
      request.ontimeout = failed
      request.onabort = () => finish(new AnnounceStopped())
      signal?.addEventListener('abort', onAbort, { once: true })
      request.send(file)
    } catch {
      failed()
    }
  })
}

/** 정리(이번에 올린 파일·뺀 파일 지우기). 실패는 삼킨다 — 글에 없는 바구니 파일은 보이지 않는다 */
async function quietly(run: () => PromiseLike<unknown>): Promise<void> {
  try {
    await run()
  } catch {
    // 삼킨다
  }
}

const errorCode = (error: unknown) => (isRecord(error) ? error.code : undefined)

/**
 * 관리자가 쓴 글을 저장하고 글 id를 돌려준다(새 글이면 새 id). 새 파일마다 크기, 남길 + 새 파일 수(다섯까지)를 네트워크 전에 본다.
 * 새 파일을 하나씩 새 uuid 이름으로 서명 올리기(onProgress = 앞 파일 합 + 지금 보낸 바이트, 전체 = 새 파일 크기 합) → announce_save →
 * 성공한 뒤에 뺀 파일을 바구니에서 지운다. 실패·멈춤이면 이번에 올린 파일을 지운다: 413은 그 파일의 FILE-SIZE,
 * announce_save 23514는 FILE-COUNT, 그 밖은 SAVE-FAILED, signal이면 AnnounceStopped. announce_save가 저장을 마친 뒤의 멈춤은
 * 결과를 바꾸지 않는다(이미 저장된 글)
 */
export async function saveAnnouncement(d: AnnounceDraft, options: SaveOptions = {}): Promise<string> {
  const { onProgress, signal } = options
  for (const [i, file] of d.add.entries()) {
    const problem = pickProblem(file, d.keep.length + i)
    if (problem === 'E-ANNOUNCE-FILE-SIZE') throw tooBig(file)
    if (problem) throw new AnnounceError(problem)
  }
  if (signal?.aborted) throw new AnnounceStopped()

  let client: SupabaseClient
  try {
    client = supabaseBrowser()
  } catch {
    throw new AnnounceError('E-ANNOUNCE-SAVE-FAILED')
  }

  const uploaded: { path: string; name: string; size: number }[] = []
  let saved: unknown
  try {
    const total = d.add.reduce((sum, file) => sum + file.size, 0)
    let before = 0
    for (const file of d.add) {
      const path = crypto.randomUUID()
      const url = await signUpload(client, path)
      if (signal?.aborted) throw new AnnounceStopped()
      const sentBefore = before
      await put(url, file, (loaded) => onProgress?.(sentBefore + loaded, total), signal)
      uploaded.push({ path, name: file.name, size: file.size })
      before += file.size
    }
    if (signal?.aborted) throw new AnnounceStopped()

    let reply: Reply
    try {
      reply = await client.rpc(SAVE, {
        p_id: d.id,
        p_title: d.title.trim(),
        p_body: d.body,
        p_pinned: d.pinned,
        p_add: uploaded,
        p_drop: d.drop.map((file) => file.id),
      })
    } catch {
      reply = { data: null, error: true }
    }
    if (reply.error) {
      if (signal?.aborted) throw new AnnounceStopped()
      throw new AnnounceError(errorCode(reply.error) === TOO_MANY_FILES ? 'E-ANNOUNCE-FILE-COUNT' : 'E-ANNOUNCE-SAVE-FAILED')
    }
    saved = reply.data
  } catch (failure) {
    if (uploaded.length > 0) await quietly(() => client.storage.from(BUCKET).remove(uploaded.map((file) => file.path)))
    if (failure instanceof AnnounceError || failure instanceof AnnounceStopped) throw failure
    throw new AnnounceError('E-ANNOUNCE-SAVE-FAILED')
  }

  // 저장은 됐는데 돌아온 id 모양이 틀림: 올린 파일은 글에 붙었으니 두고 실패만 알린다(다시 읽으면 보인다)
  if (!isFilled(saved)) throw new AnnounceError('E-ANNOUNCE-SAVE-FAILED')
  if (d.drop.length > 0) await quietly(() => client.storage.from(BUCKET).remove(d.drop.map((file) => file.path)))
  return saved
}

/** 바구니 파일을 먼저(있으면), 그다음 announce_delete로 글(파일·읽음 줄 cascade)을 지운다. 바구니 지우기 실패면 글을 건드리지 않는다. 실패는 E-ANNOUNCE-DELETE-FAILED */
export async function deleteAnnouncement(item: Pick<Announcement, 'id' | 'files'>): Promise<void> {
  try {
    const client = supabaseBrowser()
    if (item.files.length > 0) {
      const removed: Reply = await client.storage.from(BUCKET).remove(item.files.map((file) => file.path))
      if (removed.error) throw new AnnounceError('E-ANNOUNCE-DELETE-FAILED')
    }
    const { error }: Reply = await client.rpc(DELETE, { p_id: item.id })
    if (error) throw new AnnounceError('E-ANNOUNCE-DELETE-FAILED')
  } catch {
    throw new AnnounceError('E-ANNOUNCE-DELETE-FAILED')
  }
}
