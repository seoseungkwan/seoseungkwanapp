import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { REVISIT_COLUMNS, type RevisitColumn } from '@/lib/patients/revisit'

// 리비짓 캘린더용 표(spec patients-excel AC-9604.6·AC-9605.1~9605.4·AC-9605.6, 시안 revisitPanel .et). 환자 줄 울타리 안이다:
// 줄(이름·전화·차트번호·근거 문구)은 props로만 받아 그리고, 고침·[다음 진료일로]·×·[줄 더하기]는 콜백으로만 올린다.
// 색 판단(파랑 = 고친 칸 · 노랑 = 쉬는 날 · 빨강 = 휴대폰 아님·받기를 막는 칸)은 RevisitPanel이 lib/patients/revisit로 계산해 넘긴다.
// PC 폭 고정 표다(table-fixed · 칸 폭 시안 그대로). 좁으면 감싸개만 옆으로 밀린다. 휴대폰 전용 모양은 없다

export type RevisitTableRow = {
  id: string
  cells: Record<RevisitColumn, string>
  /** 원장님이 쓴 말·근거 문구(파일에 안 들어감) */
  note: string
  /** 처음 채운 값과 다른 칸(파란 칸) */
  changed: readonly RevisitColumn[]
  /** 받기를 막는 칸(빨간 칸): 이름·예약일자·예약시간 */
  problems: readonly RevisitColumn[]
  /** 예약일자가 일요일·쉬는 날(노란 칸 + [다음 진료일로]) */
  offDay: boolean
  /** 전화번호가 휴대폰이 아님(빨간 칸 + '휴대폰 아님') */
  notMobile: boolean
}

// 칸 폭: 80·76·122·144·96·116·84·88·72·88, 근거 문구는 남는 폭, × 36
// (시안 폭에서 차트번호 7자리 이상·주민등록번호 자리 글·'시간 미정'이 잘려 넓힘 — 2026-12-01 화면 사진)
const WIDTH: Record<RevisitColumn, string> = {
  진료상태: 'w-20',
  이름: 'w-19',
  전화번호: 'w-30.5',
  주민등록번호: 'w-36',
  차트번호: 'w-24',
  예약일자: 'w-29',
  예약시간: 'w-21',
  진료항목: 'w-22',
  담당자: 'w-18',
  메모: 'w-22',
}
const PLACEHOLDER: Partial<Record<RevisitColumn, string>> = { 주민등록번호: '예: 900101-1******', 예약시간: '시간 미정' }
const CELL_MAX = 100

const TABLE_WRAP = `${ds.table.wrap} relative mt-3`
const TABLE = 'w-full min-w-270 table-fixed border-collapse text-small'
const TH = 'h-9 whitespace-nowrap border-b border-line px-1.5 text-left font-medium text-muted first:pl-0'
const TD = 'whitespace-nowrap border-b border-line p-1.5 align-middle first:pl-0'
const NOTE_CELL = `${TD} truncate text-caption text-muted`
const INPUT = `h-8 w-full min-w-0 rounded-control border px-2 text-small text-ink placeholder:text-muted ${ds.focusRing}`
const SMALL_TEXT_BUTTON = `inline-flex cursor-pointer items-center self-start rounded-control text-caption font-medium text-accent underline-offset-3 hover:underline ${ds.focusRing}`
const REMOVE = `inline-flex size-8 cursor-pointer items-center justify-center rounded-control text-muted transition hover:bg-canvas hover:text-negative ${ds.focusRing}`

type Tone = 'bad' | 'warn' | 'normal'

function toneOf(row: RevisitTableRow, column: RevisitColumn): Tone {
  if (row.problems.includes(column) || (column === '전화번호' && row.notMobile)) return 'bad'
  if (column === '예약일자' && row.offDay) return 'warn'
  return 'normal'
}

// 테두리는 빨강 > 노랑 > 파랑 > 보통 하나만 준다(같은 속성 클래스를 겹치지 않는다). 바탕은 고친 칸이면 파랑
function inputClass(tone: Tone, changed: boolean): string {
  const border = tone === 'bad' ? 'border-negative' : tone === 'warn' ? 'border-warning' : changed ? 'border-accent' : 'border-line-strong'
  return `${INPUT} ${border} ${changed ? 'bg-accent-soft' : 'bg-surface'}`
}

const cellClass = (tone: Tone) => (tone === 'bad' ? `${TD} bg-negative-soft` : tone === 'warn' ? `${TD} bg-warning-soft` : TD)

export function RevisitTable({
  rows,
  noteHead,
  onEdit,
  onNextOpen,
  onRemove,
  onAdd,
}: {
  rows: readonly RevisitTableRow[]
  /** 마지막 글 칸 머리: F/U '원장님이 쓴 말' · 정기 주사 '근거 문구' */
  noteHead: string
  onEdit(id: string, column: RevisitColumn, value: string): void
  onNextOpen(id: string): void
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
            // 이름이 빈 줄([줄 더하기])은 '새 줄'로 부른다
            const who = row.cells.이름.trim() || '새 줄'
            return (
              <tr key={row.id}>
                {REVISIT_COLUMNS.map((column) => {
                  const tone = toneOf(row, column)
                  const input = (
                    <input
                      type="text"
                      aria-label={`${who} ${column}`}
                      aria-invalid={tone === 'bad' ? true : undefined}
                      maxLength={CELL_MAX}
                      placeholder={PLACEHOLDER[column]}
                      value={row.cells[column]}
                      onChange={(event) => onEdit(row.id, column, event.target.value)}
                      className={inputClass(tone, row.changed.includes(column))}
                    />
                  )
                  const nextOpen = column === '예약일자' && row.offDay
                  const notMobile = column === '전화번호' && row.notMobile
                  return (
                    <td key={column} className={cellClass(tone)}>
                      {nextOpen || notMobile ? (
                        <div className="grid gap-1">
                          {input}
                          {nextOpen && (
                            <button type="button" className={SMALL_TEXT_BUTTON} onClick={() => onNextOpen(row.id)}>
                              다음 진료일로
                            </button>
                          )}
                          {notMobile && <span className="text-caption text-negative">휴대폰 아님</span>}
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
