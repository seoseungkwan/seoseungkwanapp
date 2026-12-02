import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { REVISIT_COLUMNS, type RevisitColumn } from '@/lib/patients/revisit'

// 리비짓 캘린더용 표(spec revisit-day AC-8603.1·AC-8603.4, 바탕 patients-excel AC-9604.6·AC-9605.1~9605.4, 시안 revisit-day revisitPanel .et7).
// 칸은 리비짓 '엑셀 업로드(날짜 지정)' 양식 7칸이다. 환자 줄 울타리 안이다:
// 줄(이름·전화·차트번호·근거 문구)은 props로만 받아 그리고, 고침·×·[줄 더하기]는 콜백으로만 올린다.
// 색 판단(파랑 = 고친 칸 · 빨강 = 휴대폰 아님·받기를 막는 칸)은 RevisitPanel이 lib/patients/revisit로 계산해 넘긴다.
// 쉬는 날은 넣을 날짜 하루를 칸 위 한 줄로만 알린다(줄마다의 노란 칸·[다음 진료일로]는 없다, AC-8602.4).
// PC 폭 고정 표다(table-fixed · 칸 폭 design.md 2-5). 좁으면 감싸개만 옆으로 밀린다. 휴대폰 전용 모양은 없다

export type RevisitTableRow = {
  id: string
  cells: Record<RevisitColumn, string>
  /** 원장님이 쓴 말·근거 문구(파일에 안 들어감) */
  note: string
  /** 처음 채운 값과 다른 칸(파란 칸) */
  changed: readonly RevisitColumn[]
  /** 받기를 막는 칸(빨간 칸): 환자명·예약시간 */
  problems: readonly RevisitColumn[]
  /** 전화번호가 휴대폰이 아님(빨간 칸 + '휴대폰 아님') */
  notMobile: boolean
}

// 칸 폭: 92·128·112·96·84·112·84, 근거 문구는 남는 폭, × 36 (design.md 2-5)
const WIDTH: Record<RevisitColumn, string> = {
  환자명: 'w-23',
  전화번호: 'w-32',
  주민등록번호: 'w-28',
  차트번호: 'w-24',
  예약시간: 'w-21',
  진료항목: 'w-28',
  담당자: 'w-21',
}
const PLACEHOLDER: Partial<Record<RevisitColumn, string>> = { 주민등록번호: '비움', 예약시간: '시간 미정', 담당자: '비움' }
const CELL_MAX = 100

const TABLE_WRAP = `${ds.table.wrap} relative mt-3`
const TABLE = 'w-full min-w-215 table-fixed border-collapse text-small'
const TH = 'h-9 whitespace-nowrap border-b border-line px-1.5 text-left font-medium text-muted first:pl-0'
const TD = 'whitespace-nowrap border-b border-line p-1.5 align-middle first:pl-0'
const NOTE_CELL = `${TD} truncate text-caption text-muted`
const INPUT = `h-8 w-full min-w-0 rounded-control border px-2 text-small text-ink placeholder:text-muted ${ds.focusRing}`
const REMOVE = `inline-flex size-8 cursor-pointer items-center justify-center rounded-control text-muted transition hover:bg-canvas hover:text-negative ${ds.focusRing}`

const isBad = (row: RevisitTableRow, column: RevisitColumn) => row.problems.includes(column) || (column === '전화번호' && row.notMobile)

// 테두리는 빨강 > 파랑 > 보통 하나만 준다(같은 속성 클래스를 겹치지 않는다). 바탕은 고친 칸이면 파랑
function inputClass(bad: boolean, changed: boolean): string {
  const border = bad ? 'border-negative' : changed ? 'border-accent' : 'border-line-strong'
  return `${INPUT} ${border} ${changed ? 'bg-accent-soft' : 'bg-surface'}`
}

export function RevisitTable({
  rows,
  noteHead,
  onEdit,
  onRemove,
  onAdd,
}: {
  rows: readonly RevisitTableRow[]
  /** 마지막 글 칸 머리: F/U '원장님이 쓴 말' · 정기 주사 '근거 문구' */
  noteHead: string
  onEdit(id: string, column: RevisitColumn, value: string): void
  onRemove(id: string): void
  onAdd(): void
}) {
  return (
    <div className={TABLE_WRAP}>
      <table className={TABLE}>
        <thead>
          <tr>
            {REVISIT_COLUMNS.map((column) => (
              <th key={column} scope="col" className={`${TH} ${WIDTH[column]}`}>
                {column}
              </th>
            ))}
            <th scope="col" className={TH}>
              {noteHead} <span className="text-muted">(파일에 안 들어감)</span>
            </th>
            <th scope="col" className={`${TH} w-9`}>
              <span className="sr-only">빼기</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            // 환자명이 빈 줄([줄 더하기])은 '새 줄'로 부른다
            const who = row.cells.환자명.trim() || '새 줄'
            return (
              <tr key={row.id}>
                {REVISIT_COLUMNS.map((column) => {
                  const bad = isBad(row, column)
                  const input = (
                    <input
                      type="text"
                      aria-label={`${who} ${column}`}
                      aria-invalid={bad ? true : undefined}
                      maxLength={CELL_MAX}
                      placeholder={PLACEHOLDER[column]}
                      value={row.cells[column]}
                      onChange={(event) => onEdit(row.id, column, event.target.value)}
                      className={inputClass(bad, row.changed.includes(column))}
                    />
                  )
                  const notMobile = column === '전화번호' && row.notMobile
                  return (
                    <td key={column} className={bad ? `${TD} bg-negative-soft` : TD}>
                      {notMobile ? (
                        <div className="grid gap-1">
                          {input}
                          <span className="text-caption text-negative">휴대폰 아님</span>
                        </div>
                      ) : (
                        input
                      )}
                    </td>
                  )
                })}
                <td className={NOTE_CELL} title={row.note}>
                  {row.note}
                </td>
                <td className={TD}>
                  <button type="button" aria-label={`${who} 줄 빼기`} className={REMOVE} onClick={() => onRemove(row.id)}>
                    <Icon name="x" />
                  </button>
                </td>
              </tr>
            )
          })}
          <tr>
            <td colSpan={REVISIT_COLUMNS.length + 2} className="pt-2.5">
              <button type="button" className={ds.button.secondarySmall} onClick={() => onAdd()}>
                <Icon name="plus" />
                줄 더하기
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  )
}
