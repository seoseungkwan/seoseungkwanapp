import * as XLSX from 'xlsx'
import { drugSheet } from '@/lib/audit/drugSheet'
import type { AuditDrugClass, AuditGroup, AuditMark, AuditView, DrugInput } from '@/types/audit'
import type { OwnItem } from '@/types/auditOwn'
import { hitGroups, type Scans } from './view'

// 실사 대비 엑셀(AC-15303.5 · AC-15304.3 · AC-15305.6) [환자 자료 구역]. Worker 안에서 만들어 바이트만 넘긴다. 글자는 수식이 되지 않는다(aoa_to_sheet)

const KIND: Record<AuditGroup['kind'], string> = { own: '내가 더한 항목', self: '자율점검 항목', blank: '차트 확인', rule: '그 밖의 규칙', case: '실사 사례' }
const MARK: Record<AuditMark, string> = { ok: '문제 없음', wrong: '잘못 청구' }
const CLASS: Record<AuditDrugClass, string> = { local_anesthetic: '국소마취제', steroid_injection: '스테로이드', contrast: '조영제' }

function workbook(name: string, rows: (string | number)[][], width: number[]): ArrayBuffer {
  const sheet = XLSX.utils.aoa_to_sheet(rows)
  sheet['!cols'] = width.map((wch) => ({ wch }))
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, sheet, name)
  return XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer
}

/** 고른 달의 걸린 줄 모두와 표시. only가 'wrong'이면 잘못 청구로 표시한 줄만(세부내역 초안, 금액은 사람이 채운다) */
export function riskWorkbook(scans: Scans, months: readonly string[], marks: readonly [string, AuditMark][], only?: 'wrong', own: readonly OwnItem[] = []): ArrayBuffer {
  const marked = new Map(marks)
  const lines = hitGroups(scans, months, own).flatMap((group) => group.rows.map((row) => ({ group, row, mark: marked.get(row.key) })))
  if (only) {
    const rows = lines.filter(({ mark }) => mark === only).map(({ group, row }) => [row.date, row.chart, row.name, group.title, row.detail, ''])
    return workbook('세부내역', [['진료일', '차트번호', '이름', '항목', '걸린 내용', '금액'], ...rows], [12, 12, 12, 40, 50, 12])
  }
  const rows = lines.map(({ group, row, mark }) => [KIND[group.kind], group.title, row.date, row.chart, row.name, row.detail, mark ? MARK[mark] : '', group.message])
  return workbook('걸린 것', [['구분', '항목', '진료일', '차트번호', '이름', '걸린 내용', '표시', '고치는 법'], ...rows], [14, 40, 12, 12, 12, 50, 12, 70])
}

/** months = 견줄 달. 산 것은 포장 수를 곱한 값이다 */
export function drugWorkbook({ drugs }: Pick<AuditView, 'drugs'>, months: readonly string[], inputs: readonly [string, DrugInput][]): ArrayBuffer {
  const typed = new Map(inputs)
  const order = [...months].sort()
  const head = ['주사약', '갈래', '시작할 때 남은 것', '한 포장에 든 수', ...order.flatMap((month) => [`${month} 산 것`, `${month} 청구한 것`]), '산 것', '청구한 것', '남아야 할 것', '결과', '수량을 못 읽은 청구 줄']
  const rows = drugs.map((drug) => {
    const input = typed.get(drug.key) ?? { start: 0, pack: 1 }
    const all = drugSheet(drug, input, months)
    const each = order.flatMap((month) => {
      const { bought, claimed } = drugSheet(drug, input, [month])
      return [bought, claimed]
    })
    const result = !all.bought ? '산 기록 없음' : all.over ? '청구가 더 많음' : '모자라지 않음'
    return [drug.name, CLASS[drug.cls], input.start, input.pack, ...each, all.bought, all.claimed, all.left, result, drug.unread]
  })
  return workbook('주사약', [head, ...rows], [34, 12, ...head.slice(2).map(() => 14)])
}
