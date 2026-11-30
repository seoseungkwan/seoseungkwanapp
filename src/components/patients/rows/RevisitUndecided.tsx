import { useState } from 'react'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { isYmd } from '@/lib/analytics/dates'
import type { RevisitUndecided } from '@/types/patients'
import { dayLabel } from '../periods'

// 리비짓 칸의 '날짜 미정' 목록(spec patients-excel AC-9605.7, 시안 revisitPanel .undr). 환자 줄 울타리 안이다:
// 줄(이름·전화·원장님이 쓴 말)은 props로만 받아 그리고 [넣기]는 줄 열쇠·고른 날로만 올린다. 고르던 날은 이 칸의 상태에만 있다.
// 차트번호는 그리지 않는다(큰 표에 넣으면 그 칸에 나온다)

const HEADS = ['이름', '전화', '마지막 진료', '원장님이 쓴 말', '날짜']
const NOTE_CELL = `${ds.table.tdSub} max-w-65 overflow-clip text-ellipsis`
const DATE_INPUT = `h-8 w-35 rounded-control border border-line-strong bg-surface px-2 text-small text-ink ${ds.focusRing}`

const Phone = ({ phone }: { phone: string }) => (phone ? <>{phone}</> : <span className="text-muted">번호 없음</span>)

export function RevisitUndecidedRows({ rows, onInsert }: { rows: readonly RevisitUndecided[]; onInsert(key: string, day: string): void }) {
  // 줄 열쇠 → 고른 날(날짜 칸 값)
  const [days, setDays] = useState<Readonly<Record<string, string>>>({})
  const pick = (key: string, day: string) => setDays((prev) => ({ ...prev, [key]: day }))

  return (
    <section aria-labelledby="revisit-undecided-title" className="mt-5 border-t border-line pt-4">
      <h4 id="revisit-undecided-title" className="text-body font-semibold text-ink">
        날짜 미정 {rows.length}명
      </h4>
      <p className="mt-0.5 max-w-195 text-small text-muted">다시 오라고 적었지만 날짜가 없는 분이에요. 전화로 날짜를 잡았으면 날짜를 고르고 [넣기]를 누르세요.</p>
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
            {rows.map((row) => {
              const day = days[row.key] ?? ''
              const ready = isYmd(day)
              return (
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
                    <input type="date" aria-label={`${row.name} 날짜`} value={day} onChange={(event) => pick(row.key, event.target.value)} className={DATE_INPUT} />
                  </td>
                  <td className={ds.table.td}>
                    <button
                      type="button"
                      aria-disabled={ready ? undefined : true}
                      className={ds.button.secondarySmall}
                      onClick={() => {
                        if (!ready) return
                        onInsert(row.key, day)
                        pick(row.key, '')
                      }}
                    >
                      <Icon name="plus" />
                      넣기
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}
