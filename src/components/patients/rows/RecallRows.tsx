import { Fragment } from 'react'
import { ds } from '@/components/ui/classes'
import { sentDay } from '@/lib/kakao/when'
import type { RecallRow } from '@/types/patients'
import { dayLabel } from '../periods'
import { CheckMark, ErrorLine, TableName } from './FollowupRows'

// 정기 주사 환자 줄(AC-612.1, spec kakao-alimtalk AC-11321.1 · 11321.3, 시안 docs/mockups/kakao-alimtalk ?s=pick|pickon|pickdone).
// 이름·전화·근거 문구는 여기서만 그린다. 줄은 props로만 받고 밖으로 내보내지 않는다. 체크는 고르기일 뿐이고(저장하지 않음),
// 보냄 칸은 Worker가 준 표시한 날(contactedOn) 그대로다. 모양은 PC 표 하나다(좁으면 표 칸만 옆으로 밀린다)

const HEADS = ['종류', '이름', '전화', '마지막 주사', '다음 예정일', '상태', '근거 문구', '보냄']
const COLUMNS = HEADS.length + 1
const MARK_FAILED = '보냄을 저장하지 못했어요. 다시 눌러 주세요.'

const EVIDENCE_CELL = `${ds.table.tdSub} max-w-80 overflow-clip text-ellipsis`
const ERROR_CELL = 'border-b border-line px-3 py-2 first:pl-5 last:pr-5'
const UNDO = `ml-2 cursor-pointer rounded-control text-small font-medium text-accent underline-offset-3 transition hover:underline ${ds.focusRing}`

// 글자는 Worker가 만든 그대로다(recallStatus). 모양만 고르고 글자가 늘 있어 색만으로 나타내지 않는다
function Status({ status }: { status: string }) {
  if (status.startsWith('지남')) return <span className={ds.chip.warning}>{status}</span>
  if (status === '오늘') return <span className={ds.chip.accent}>{status}</span>
  return <span className="text-ink-2">{status}</span>
}

function Check({ label, checked, disabled = false, onChange }: { label: string; checked: boolean; disabled?: boolean; onChange(next: boolean): void }) {
  return (
    <span className={ds.checkboxWrap}>
      <input type="checkbox" className={ds.checkbox} aria-label={label} checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
      <CheckMark />
    </span>
  )
}

/** 보냄 칸: `12월 14일 보냄` + [되돌리기]. 전에 [연락함]을 누른 줄도 그날로 이어진다 */
function SentMark({ row, busy, onUndo }: { row: RecallRow; busy: boolean; onUndo(key: string): void }) {
  if (!row.contacted) return null
  return (
    <>
      <span className={ds.chip.positive}>{row.contactedOn ? `${sentDay(row.contactedOn)} 보냄` : '보냄'}</span>
      {busy ? (
        <span className="ml-2 text-small text-ink-2">저장 중</span>
      ) : (
        <button type="button" aria-label={`${row.name} 보냄 되돌리기`} className={UNDO} onClick={() => onUndo(row.key)}>
          되돌리기
        </button>
      )}
    </>
  )
}

export function RecallRows({
  rows,
  picked,
  onPick,
  onPickAll,
  onUndo,
  busyKeys,
  markErrors,
  emptyText,
}: {
  rows: readonly RecallRow[]
  /** 고른 줄 열쇠 */
  picked: ReadonlySet<string>
  onPick(key: string, on: boolean): void
  /** 아직 안 보낸 줄을 모두 고르거나 푼다 */
  onPickAll(on: boolean): void
  onUndo(key: string): void
  /** [되돌리기] 저장 답을 기다리는 줄 */
  busyKeys: ReadonlySet<string>
  /** 줄 열쇠 → 받은 오류 번호 */
  markErrors: ReadonlyMap<string, string>
  emptyText: string
}) {
  const left = rows.filter((row) => !row.contacted)
  return (
    <div className={`${ds.table.wrap} mt-3`}>
      <table className={ds.table.table}>
        <thead>
          <tr>
            <th scope="col" className={ds.table.th}>
              <Check label="아직 안 보낸 분 모두 고르기" checked={left.length > 0 && left.every((row) => picked.has(row.key))} disabled={left.length === 0} onChange={onPickAll} />
            </th>
            {HEADS.map((head) => (
              <th key={head} scope="col" className={ds.table.th}>
                {head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={COLUMNS} className={ds.table.emptyRow}>
                {emptyText}
              </td>
            </tr>
          )}
          {rows.map((row) => {
            const code = markErrors.get(row.key)
            const on = picked.has(row.key)
            return (
              <Fragment key={row.key}>
                <tr className={`${ds.table.row} ${on ? 'bg-accent-soft' : ''}`}>
                  <td className={ds.table.check}>
                    <Check label={`${row.name} 고르기`} checked={on} onChange={(next) => onPick(row.key, next)} />
                  </td>
                  <td className={ds.table.td}>
                    {row.label} <span className="text-muted">{row.months}개월마다</span>
                  </td>
                  <td className={ds.table.td}>
                    <TableName name={row.name} revisit={row.revisit} />
                  </td>
                  <td className={ds.table.tdSub}>{row.phone || <span className="text-muted">번호 없음</span>}</td>
                  <td className={ds.table.tdSub}>{dayLabel(row.last)}</td>
                  <td className={ds.table.td}>{dayLabel(row.due)}</td>
                  <td className={ds.table.td}>
                    <Status status={row.status} />
                  </td>
                  <td className={EVIDENCE_CELL} title={row.evidence}>
                    {row.evidence}
                  </td>
                  <td className={ds.table.td}>
                    <SentMark row={row} busy={busyKeys.has(row.key)} onUndo={onUndo} />
                  </td>
                </tr>
                {code && (
                  <tr>
                    <td className={ERROR_CELL} />
                    <td className={ERROR_CELL} colSpan={COLUMNS - 1}>
                      <ErrorLine text={MARK_FAILED} code={code} />
                    </td>
                  </tr>
                )}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
