import type { SupabaseClient } from '@supabase/supabase-js'
import type { ConsultFile } from '@/types/consulting'
import type { ErrorCode } from '@/types/errors'
import { askConsult, ConsultStoreError } from './consulting'
import { CONSULT_FILE_COLUMNS, CONSULT_FILES_TABLE, consultFileOf } from './consultingNotes'

// 컨설팅 방문 · 과제에 붙인 파일(spec consulting REQ-13204 AC-13204.5). 비공개 바구니 consulting-files에 폴더 없이 uuid 이름으로 두고,
// 원래 이름 · 크기는 표 consulting_files에 같은 id로 둔다. 권한은 바구니 정책과 RLS(관리자만)다. 파일 목록은 readNotes가 읽는다.
// 올리기는 바구니 먼저 → 줄(줄이 실패하면 올린 파일을 지운다), 지우기도 바구니 먼저 → 줄이다. 남더라도 '줄 없는 바구니 파일'(안 보임) 쪽이 된다.
// 파일 이름은 개인정보 모양을 보지 않는다: 카톡 사진 이름(…_091812345.jpg) 같은 시각 숫자가 전화 모양과 겹쳐 멀쩡한 파일이 막힌다.
// 실패는 번호 하나이고 원래 오류는 cause에만 있다

type Client = Pick<SupabaseClient, 'from' | 'storage'>

/** 한 파일 한도 20MB(바구니 · 표와 같다) */
export const CONSULT_FILE_MAX_BYTES = 20 * 1024 * 1024
const BUCKET = 'consulting-files'
const SIGNED_SECONDS = 60
const NAME_MAX = 200
const EXTENSION_MAX = 20
const MIME_MAX = 120
const OCTET = 'application/octet-stream'
// 점 그림만. svg는 글자로 된 문서라 주소를 새 창에서 열면 그 안의 글이 우리 사이트에서 돌 수 있다
const IMAGE = /^image\/(png|jpeg|gif|webp|bmp|avif)$/

const UPLOAD: ErrorCode = 'E-CONSULT-FILE'
const DOWNLOAD: ErrorCode = 'E-CONSULT-DOWNLOAD'
const DELETE: ErrorCode = 'E-CONSULT-DELETE'
const tooBig = (cause?: unknown) => new ConsultStoreError('E-CONSULT-FILE-SIZE', { cause })

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** Storage가 너무 큰 파일에 주는 답: HTTP 413, 또는 HTTP 400 + statusCode '413' */
const saysTooBig = (error: unknown) => isRecord(error) && (error.status === 413 || String(error.statusCode) === '413')

/** 앞뒤 빈칸을 뺀 이름. 200자를 넘으면 확장자를 남기고 앞을 줄인다 */
function fileName(name: string): string {
  const chars = [...(name.trim() || '파일')]
  if (chars.length <= NAME_MAX) return chars.join('')
  const dot = chars.lastIndexOf('.')
  const tail = dot >= 0 && chars.length - dot <= EXTENSION_MAX ? chars.slice(dot) : []
  return [...chars.slice(0, NAME_MAX - tail.length), ...tail].join('')
}

/**
 * 파일 하나를 바구니에 올리고 줄을 넣어 돌려준다. 20MB를 넘으면 E-CONSULT-FILE-SIZE(보내지 않음), 빈 파일 · 실패는 E-CONSULT-FILE.
 * 줄 넣기가 실패하면 올린 파일을 지운다(지우기 실패는 알리지 않는다 — 줄 없는 파일은 보이지 않는다)
 */
export async function uploadConsultFile(client: Client, { clinicId, taskId, visitId, file }: { clinicId: string; taskId: string | null; visitId: string | null; file: File }): Promise<ConsultFile> {
  if (file.size > CONSULT_FILE_MAX_BYTES) throw tooBig()
  if (file.size < 1) throw new ConsultStoreError(UPLOAD)
  const id = crypto.randomUUID()
  const mime = file.type !== '' && file.type.length <= MIME_MAX ? file.type : OCTET
  try {
    await askConsult(UPLOAD, () => client.storage.from(BUCKET).upload(id, file, { contentType: mime, upsert: false }))
  } catch (error) {
    throw error instanceof ConsultStoreError && saysTooBig(error.cause) ? tooBig(error.cause) : error
  }

  const body = { id, hospital_id: clinicId, task_id: taskId, visit_id: visitId, name: fileName(file.name), mime, size: file.size }
  let row: unknown
  try {
    row = await askConsult(UPLOAD, () => client.from(CONSULT_FILES_TABLE).insert(body).select(CONSULT_FILE_COLUMNS).single())
  } catch (error) {
    try {
      await client.storage.from(BUCKET).remove([id])
    } catch {
      // 알리지 않는다
    }
    throw error
  }
  const saved = consultFileOf(row)
  // 줄은 들어갔는데 답 모양이 틀림: 파일은 두고 실패만 알린다(다시 읽으면 보인다)
  if (saved === null) throw new ConsultStoreError(UPLOAD)
  return saved
}

/** 60초 서명 주소로 가는 숨은 링크를 한 번 눌러 원래 이름으로 저장하게 한다(공지사항 downloadAnnounceFile과 같은 방법). 실패 E-CONSULT-DOWNLOAD */
export async function downloadConsultFile(client: Client, file: Pick<ConsultFile, 'id' | 'name'>): Promise<void> {
  const data = await askConsult(DOWNLOAD, () => client.storage.from(BUCKET).createSignedUrl(file.id, SIGNED_SECONDS))
  const signed = isRecord(data) ? data.signedUrl : undefined
  if (typeof signed !== 'string' || !/^https?:\/\//.test(signed)) throw new ConsultStoreError(DOWNLOAD)
  // storage-js의 download 옵션은 이름을 두 번 바꿔 적어 한글 · + # & % 이름이 깨진다 → 주소에 한 번만 붙인다
  const url = new URL(signed)
  url.searchParams.set('download', file.name)
  const link = document.createElement('a')
  link.href = url.toString()
  link.rel = 'noopener'
  link.hidden = true
  document.body.append(link)
  link.click()
  link.remove()
}

/** 앱 안에서 바로 볼 수 있는 그림인가(아니면 받기만) */
export const isConsultImage = (file: Pick<ConsultFile, 'mime'>): boolean => IMAGE.test(file.mime)

/**
 * 그림을 내려받아 <img>에 넣을 Blob 주소를 준다(서명 주소는 CSP img-src가 막는다). 다 본 뒤 URL.revokeObjectURL은 부른 쪽이 한다.
 * 그림이 아니거나 실패면 E-CONSULT-DOWNLOAD
 */
export async function openConsultImage(client: Client, file: Pick<ConsultFile, 'id' | 'mime'>): Promise<string> {
  if (!isConsultImage(file)) throw new ConsultStoreError(DOWNLOAD)
  const data = await askConsult(DOWNLOAD, () => client.storage.from(BUCKET).download(file.id))
  if (!(data instanceof Blob)) throw new ConsultStoreError(DOWNLOAD)
  return URL.createObjectURL(data.slice(0, data.size, file.mime))
}

/** 바구니 파일 → 줄 차례로 지운다. 바구니 지우기가 실패하면 줄을 남긴다(다시 누를 수 있게). 실패 · 지운 줄 없음은 E-CONSULT-DELETE */
export async function deleteConsultFile(client: Client, file: Pick<ConsultFile, 'id'>): Promise<void> {
  await askConsult(DELETE, () => client.storage.from(BUCKET).remove([file.id]))
  const data = await askConsult(DELETE, () => client.from(CONSULT_FILES_TABLE).delete().eq('id', file.id).select('id'))
  if (!Array.isArray(data) || data.length === 0) throw new ConsultStoreError(DELETE)
}
