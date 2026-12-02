import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import type { RevisitUndecided } from '@/types/patients'
import { dayLabel } from '../periods'

// 리비짓 칸의 '날짜 미정' 목록(spec revisit-day AC-8603.6, 바탕 patients-excel AC-9605.7, 시안 revisit-day revisitPanel .undr). 환자 줄 울타리 안이다:
// 줄(이름·전화·원장님이 쓴 말)은 props로만 받아 그리고 [넣기]는 줄 열쇠로만 올린다. 넣을 날짜는 칸 전체에 하나라 날짜 칸이 없고 [넣기]는 늘 누를 수 있다.
// 차트번호는 그리지 않는다(큰 표에 넣으면 그 칸에 나온다)

const HEADS = ['이름', '전화', '마지막 진료', '원장님이 쓴 말']
const NOTE_CELL = `${ds.table.tdSub} max-w-65 overflow-clip text-ellipsis`

const Phone = ({ phone }: { phone: string }) => (phone ? <>{phone}</> : <span className="text-muted">번호 없음</span>)

export function RevisitUndecidedRows({ rows, day, onInsert }: { rows: readonly RevisitUndecided[]; /** 넣을 날짜(YYYY-MM-DD) */ day: string; onInsert(key: string): void }) {
  return (
    <section aria-labelledby="revisit-undecided-title" className="mt-5 border-t border-line pt-4">
      <h4 id="revisit-undecided-title" className="text-body font-semibold text-ink">
        날짜 미정 {rows.length}명
      </h4>
      <p className="mt-0.5 max-w-195 text-small text-muted">다시 오라고 적었지만 날짜가 없는 분이에요. 전화로 {dayLabel(day)}에 오시기로 했으면 [넣기]를 누르세요.</p>
      <div className={`${ds.table.wrap} mt-3`}>
        <table className={ds.table.table}>
          <thead>
            <tr>
              {HEADS.map((head) => (
                <th key={head} scope="col" className={ds.table.th}>
                  {head}
                </th>
              ))}
              <th scope="col" className={ds.table.th}>
                <span className="sr-only">넣기</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key} className={ds.table.row}>
                <td className={ds.table.td}>{row.name}</td>
                <td className={ds.table.tdSub}>
                  <Phone phone={row.phone} />
                </td>
                <td className={ds.table.tdSub}>{dayLabel(row.lastVisit)}</td>
                <td className={NOTE_CELL} title={row.note}>
                  {row.note}
                </td>
                <td className={ds.table.td}>
                  <button type="button" className={ds.button.secondarySmall} onClick={() => onInsert(row.key)}>
                    <Icon name="plus" />
                    넣기
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
