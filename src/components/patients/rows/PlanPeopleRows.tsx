import { Fragment } from 'react'
import { ds } from '@/components/ui/classes'
import type { PlanPerson } from '@/types/patients'
import { doctorName, type DoctorOption } from '../doctors'
import { dayLabel } from '../periods'
import { CheckMark, ErrorLine } from './FollowupRows'

// 예정 인원의 이름 줄(spec fu-missed AC-15502.2 · 15503.3). 이름 · 전화 · 근거 문구는 여기서만 그린다. 줄은 props로만 받고 밖으로 내보내지 않는다.
// 오신 분은 연락할 일이 없고 석 달 넘게 지난 줄은 표시가 남지 않아 연락함 칸이 비어 있다. 좁은 창에서는 표만 옆으로 밀린다

const HEADS = ['연락함', '이름', '전화', '오실 날', '구분', '왔는지', '앞 진료', '원장님', '근거 문구']
const MARK_FAILED = '연락함을 저장하지 못했어요. 다시 눌러 주세요.'
const CHECK_CELL = 'h-11 w-24 whitespace-nowrap border-b border-line pr-1 pl-5'
const EVIDENCE_CELL = `${ds.table.tdSub} max-w-80 overflow-clip text-ellipsis`
const ERROR_CELL = 'border-b border-line px-3 py-2 first:pl-5 last:pr-5'

function State({ row }: { row: PlanPerson }) {
  switch (row.state) {
    case 'missed':
      return <span className={ds.chip.warning}>안 오심</span>
    case 'late':
      return (
        <span className="inline-flex items-center gap-1.5">
          <span className={ds.chip.neutral}>늦게 오심</span>
          {row.cameOn && dayLabel(row.cameOn)}
        </span>
      )
    case 'came':
      return <span className={ds.chip.positive}>오심</span>
    case 'today':
      return <span className={ds.chip.neutral}>오늘 아직</span>
    case 'ahead':
      return <span className="text-muted">–</span>
  }
}

export function PlanPeopleRows({
  rows,
  withState,
  onMark,
  busyKeys,
  markErrors,
  marksBlocked,
  markFrom,
  emptyText,
  doctors = [],
}: {
  rows: readonly PlanPerson[]
  /** 왔는지 칸을 보일까(앞날만이면 없다) */
  withState: boolean
  onMark(key: string, on: boolean): void
  busyKeys: ReadonlySet<string>
  markErrors: ReadonlyMap<string, string>
  marksBlocked: boolean
  /** 오실 날이 이보다 앞이면 연락함을 남기지 못해 칸이 비어 있다 */
  markFrom: string
  emptyText: string
  /** 원장님 단추 목록. 비었으면 원장님 칸이 없다(spec fu-doctor AC-15703.5) */
  doctors?: readonly DoctorOption[]
}) {
  const heads = HEADS.filter((head) => (withState || head !== '왔는지') && (doctors.length > 0 || head !== '원장님'))
  return (
    <div className={`${ds.table.wrap} mt-3`}>
      <table aria-label="오실 분 이름" className={ds.table.table}>
        <thead>
          <tr>
            {heads.map((head) => (
              <th key={head} scope="col" className={ds.table.th}>
                {head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={heads.length} className={ds.table.emptyRow}>
                {emptyText}
              </td>
            </tr>
          )}
          {rows.map((row) => {
            const code = markErrors.get(row.key)
            const busy = busyKeys.has(row.key)
            const word = busy ? '저장 중' : row.contacted ? '연락함' : ''
            return (
              <Fragment key={row.key}>
                <tr className={ds.table.row}>
                  <td className={CHECK_CELL}>
                    {row.state !== 'came' && row.day >= markFrom && (
                      <span className="inline-flex items-center gap-2">
                        <span className={ds.checkboxWrap}>
                          <input
                            type="checkbox"
                            className={ds.checkbox}
                            aria-label={`${row.name} 연락함`}
                            aria-busy={busy ? true : undefined}
                            checked={row.contacted}
                            disabled={marksBlocked}
                            onChange={() => onMark(row.key, !row.contacted)}
                          />
                          <CheckMark />
                        </span>
                        {word && <span className="whitespace-nowrap text-small text-ink-2">{word}</span>}
                      </span>
                    )}
                  </td>
                  <td className={ds.table.td}>{row.name}</td>
                  <td className={ds.table.tdSub}>{row.phone || <span className="text-muted">번호 없음</span>}</td>
                  <td className={ds.table.td}>{dayLabel(row.day)}</td>
                  <td className={ds.table.tdSub}>{row.kind === 'inject' ? '주사' : '진료'}</td>
                  {withState && (
                    <td className={ds.table.tdSub}>
                      <State row={row} />
                    </td>
                  )}
                  <td className={ds.table.tdSub}>{dayLabel(row.lastVisit)}</td>
                  {doctors.length > 0 && <td className={ds.table.tdSub}>{doctorName(doctors, row)}</td>}
                  <td className={EVIDENCE_CELL} title={row.evidence}>
                    {row.evidence}
                  </td>
                </tr>
                {code && (
                  <tr>
                    <td className={ERROR_CELL} />
                    <td className={ERROR_CELL} colSpan={heads.length - 1}>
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
