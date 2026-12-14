import { formatCount } from '@/components/charts/format'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import type { PlanCounts } from '@/types/patients'
import { Legend } from './PlanCalendar'
import { deltaText, listRange, pairRows, shortName, spanOf, type PairValue, type PlanPick, type PlanSide } from './planCount'
import { SIDE_WORD, UNIT_WORD } from './PlanPicker'

// 두 쪽 견주기(spec plan-count AC-14907.4 · 14907.6, 시안 .pairs). 줄마다 보는 쪽(진료 + 주사) 막대와 비교할 쪽(회색) 막대를 위아래로 둔다.
// 막대 길이는 가장 긴 막대가 100%다. 수는 막대 오른쪽에 늘 글자로 있고, 진료 · 주사를 나눈 수는 화면 읽기에 말로 준다.
// 모르는 쪽은 '–', 쉬는 날 · 그 달에 없는 날은 말로 적는다. 둘 다 수일 때만 차이가 있다

const TITLE: Record<PlanPick['unit'], string> = { day: '두 날 견주기', week: '요일마다 견주기', month: '일주일씩 견주기' }
const ROW_HEAD: Record<PlanPick['unit'], string> = { day: '구분', week: '요일', month: '날짜' }
const THIS: Record<PlanPick['unit'], string> = { day: '이날', week: '이 주', month: '이 달' }

const totalOf = (value: PairValue) => (value === null || typeof value === 'string' ? null : value.visit + value.inject)
const wordOf = (value: string | null) => (value === 'rest' ? '쉬는 날' : value === 'none' ? '없는 날' : '–')

type Props = {
  pick: PlanPick
  today: string
  months: PlanCounts['months']
  /** [명단 보기]: F/U 명단을 그 기간으로 연다 */
  onList(from: string, to: string): void
}

export function PlanPairs({ pick, today, months, onList }: Props) {
  const { unit } = pick
  const rows = pairRows(pick, months)
  const max = Math.max(1, ...rows.flatMap((row) => [totalOf(row.a) ?? 0, totalOf(row.b) ?? 0]))
  const list = listRange(spanOf(unit, pick.a), today)
  return (
    <section className="min-w-0">
      <h3 className="mb-2 flex min-h-8 items-center text-subtitle font-semibold text-ink">{TITLE[unit]}</h3>
      <Legend base={shortName(unit, pick.b, today)} />
      <table aria-label={TITLE[unit]} className="mt-2 w-full table-fixed border-collapse text-small">
        <colgroup>
          <col className="w-24" />
          <col />
          <col className="w-14" />
        </colgroup>
        <thead className="sr-only">
          <tr>
            <th scope="col">{ROW_HEAD[unit]}</th>
            <th scope="col">오실 분</th>
            <th scope="col">차이</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const [a, b] = [totalOf(row.a), totalOf(row.b)]
            return (
              <tr key={row.name}>
                <th scope="row" className="py-1.5 pr-2 text-left align-middle font-medium whitespace-nowrap text-ink">
                  {row.name}
                  {row.sub !== '' && <small className="block text-caption font-normal text-muted">{row.sub}</small>}
                </th>
                {/* 오른쪽 64px는 가장 긴 막대 옆 수 자리 */}
                <td className="py-1.5 pr-16 align-middle">
                  <Bar side="a" name={`${SIDE_WORD.a} ${UNIT_WORD[unit]}`} value={row.a} max={max} />
                  <Bar side="b" name={`${SIDE_WORD.b} ${UNIT_WORD[unit]}`} value={row.b} max={max} />
                </td>
                <td className="py-1.5 text-right align-middle font-semibold whitespace-nowrap text-ink-2">{a !== null && b !== null && deltaText(a, b)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {list !== null && (
        <button type="button" className={`${ds.button.secondarySmall} mt-5`} onClick={() => onList(list.from, list.to)}>
          <Icon name="user" className="text-ink-2" />
          {THIS[unit]} 오실 분 명단 보기
        </button>
      )}
    </section>
  )
}

function Bar({ side, name, value, max }: { side: PlanSide; name: string; value: PairValue; max: number }) {
  const tone = side === 'a' ? 'font-semibold text-ink' : 'text-muted'
  const said = <span className="sr-only">{name} </span>
  if (value === null || typeof value === 'string') {
    return (
      <div className={`flex h-4.5 items-center text-caption ${tone}`}>
        {said}
        {wordOf(value)}
      </div>
    )
  }
  const { visit, inject } = value
  const total = visit + inject
  return (
    <div data-bar={side} className="relative flex h-4.5 items-center" style={{ width: `${Math.round((total / max) * 1000) / 10}%` }}>
      {side === 'a' ? (
        <span aria-hidden="true" className="flex h-3 w-full gap-0.5">
          {visit > 0 && <span className={`basis-0 bg-cat-1 ${inject > 0 ? '' : 'rounded-r-control'}`} style={{ flexGrow: visit }} />}
          {inject > 0 && <span className="basis-0 rounded-r-control bg-cat-2" style={{ flexGrow: inject }} />}
        </span>
      ) : (
        <span aria-hidden="true" className="h-3 w-full rounded-r-control bg-chart-prev" />
      )}
      <span className={`absolute left-full whitespace-nowrap text-caption ${total > 0 ? 'pl-2' : ''} ${tone}`}>
        {said}
        {side === 'a' && <span className="sr-only">{`진료 ${visit}명, 주사 ${inject}명, 모두 `}</span>}
        {formatCount(total)}명
      </span>
    </div>
  )
}
