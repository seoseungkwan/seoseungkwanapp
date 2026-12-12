import { isYmd } from '@/lib/analytics/dates'
import { readErpFile } from '@/lib/parsers/uisarang/erp/read'
import { settleErpFiles } from '@/lib/parsers/uisarang/erp/settle'
import type { ErpUisFile } from '@/types/erp'
import type { ErrorCode } from '@/types/errors'
import type { UisReadFailure } from './readUisFiles'

// 의사랑 엑셀 묶음 → 파일마다 ERP 하루 합계(specs/erp-tab design.md 4절). Web Worker 안에서 돈다(시험은 이 함수를 바로 부른다).
// 파일 이름은 받지 않는다 — 넣은 차례로만 가른다. 답에는 합계 숫자 · 날짜 · 처방 코드 · 처방명 · 머리 칸 이름만 있다

/** Worker → 화면. 실패에는 번호만(예외 내용은 싣지 않는다). 화면 → Worker는 readUisFiles.ts의 UisWorkerRequest 그대로 */
export type ErpUisWorkerMessage = { type: 'done'; results: ErpUisFile[] } | { type: 'failed'; code: ErrorCode }

const refused = (code: UisReadFailure): ErpUisFile => ({ status: 'refused', code, kind: null, span: null })

/** today가 날짜가 아니면 던진다(Worker가 E-ANALYZE-FAILED로 바꾼다). 파일 하나가 예외를 내면 그 파일만 E-UIS-UNREADABLE */
export function readErpUis(files: ReadonlyArray<Uint8Array | UisReadFailure>, today: string): ErpUisFile[] {
  if (!isYmd(today)) throw new RangeError('오늘 날짜를 YYYY-MM-DD로 주세요')
  const results = files.map((slot) => {
    if (typeof slot === 'string') return refused(slot === 'E-UIS-TOO-BIG' ? slot : 'E-UIS-UNREADABLE')
    try {
      return readErpFile(slot, today)
    } catch {
      return refused('E-UIS-UNREADABLE') // 예외 글에 파일 내용 조각이 섞일 수 있어 번호만
    }
  })
  return settleErpFiles(results)
}
