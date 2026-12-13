import * as XLSX from 'xlsx'
import type { SamResult } from '@/types/sam'

// 걸린 명세서 엑셀(AC-13005.6) [환자 자료 구역]. Worker 안에서 만들어 바이트만 화면에 넘기고 이 PC에 내려받는다. 글자는 수식이 되지 않는다(aoa_to_sheet)

const HEAD = ['등급', '까닭', '보험', '명세서', '이름', '진료일', '상병', '걸린처방', '금액', '내용', '있어야할상병(실제로 있을 때만)', '고치는법']
const WIDTH = [10, 40, 12, 9, 12, 12, 24, 24, 11, 50, 50, 70]

export function samWorkbook(result: SamResult): ArrayBuffer {
  const rows = result.groups.flatMap((group) =>
    group.hits.map((hit) => {
      const claim = result.claims[hit.claim]
      return [
        hit.grade === '확인필요' ? '확인 필요' : hit.grade,
        group.title,
        claim.kind,
        claim.no,
        claim.name,
        claim.date,
        claim.dx.map((dx) => dx.code).join(' · '),
        hit.codes.join(' · '),
        hit.amt,
        hit.detail,
        group.need ? group.need.dx.map((dx) => `${dx.code} ${dx.name}`.trim()).join(' · ') + (group.need.also ? ' 등' : '') : '',
        group.message,
      ]
    }),
  )
  const sheet = XLSX.utils.aoa_to_sheet([HEAD, ...rows])
  sheet['!cols'] = WIDTH.map((wch) => ({ wch }))
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, sheet, '걸린 명세서')
  return XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer
}
