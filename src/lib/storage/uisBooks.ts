import type { SupabaseClient } from '@supabase/supabase-js'
import { uisAttempt } from './uisSpans'

// 합계만 든 새 엑셀(달마다 하나, spec uis-helper AC-18111.3, ADR-098). 비공개 바구니 uis-books의 '{병원 번호}/YYYY-MM.xlsx' 하나로 덮어쓴다.
// 파일 안은 lib/uispull/book.ts가 짓는다(환자 줄 없음). 실패는 번호 하나로 던지고 서버 답은 옮기지 않는다

export type UisBookItem = { month: string; savedAt: string; size: number }

type Client = Pick<SupabaseClient, 'storage'>

const BUCKET = 'uis-books'
const MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/
const FILE = /^(\d{4}-(?:0[1-9]|1[0-2]))\.xlsx$/
const LIST_MAX = 1000

function folderOf(hospitalId: string): string {
  if (!UUID.test(hospitalId)) throw new Error('병원 번호 모양이 아님')
  return hospitalId
}

function pathOf(hospitalId: string, month: string): string {
  if (!MONTH.test(month)) throw new Error('달 모양이 아님')
  return `${folderOf(hospitalId)}/${month}.xlsx`
}

export function saveUisBook(client: Client, hospitalId: string, month: string, bytes: ArrayBuffer): Promise<void> {
  return uisAttempt('E-UIS-BOOK', async () => {
    const path = pathOf(hospitalId, month)
    const { error } = await client.storage.from(BUCKET).upload(path, bytes, { contentType: MIME, upsert: true })
    if (error) throw error
  })
}

/** 올린 달 목록(최근 달부터). 이름이 달 모양이 아닌 파일은 뺀다 */
export function listUisBooks(client: Client, hospitalId: string): Promise<UisBookItem[]> {
  return uisAttempt('E-UIS-BOOK', async () => {
    const folder = folderOf(hospitalId)
    const { data, error } = await client.storage.from(BUCKET).list(folder, { limit: LIST_MAX })
    if (error || !data) throw new Error('목록을 읽지 못함')
    return data
      .flatMap((file) => {
        const month = FILE.exec(file.name)?.[1]
        const size: unknown = file.metadata?.size
        return month === undefined || !file.updated_at ? [] : [{ month, savedAt: file.updated_at, size: typeof size === 'number' ? size : 0 }]
      })
      .sort((a, b) => (a.month < b.month ? 1 : -1))
  })
}

export function downloadUisBook(client: Client, hospitalId: string, month: string): Promise<Blob> {
  return uisAttempt('E-UIS-BOOK', async () => {
    const path = pathOf(hospitalId, month)
    const { data, error } = await client.storage.from(BUCKET).download(path)
    if (error || !data) throw new Error('파일을 받지 못함')
    return data
  })
}
