'use client'

import { ds } from '@/components/ui/classes'
import { addMonths } from '@/lib/analytics/dates'
import { exactText } from '@/lib/consulting/benchmark'
import { doctorTable } from '@/lib/consulting/meeting'
import { changeOf, lastWholeMonth, oneText, wonShort } from '@/lib/consulting/metrics'
import { ChangeText } from '../parts/cards'
import { DataTable } from '../parts/DataTable'
import { Detail } from './NumbersSlide'
import { MonthBars, Slide } from './Slide'
import type { Deck, MonthSide } from './useDeck'

// 원장님별 · 치료별 장(AC-13213.1 · AC-13213.2): 달 저장본으로 견준다. 이름을 누르면 그분 · 그 치료의 열두 달이 열린다.
// 원장님끼리 순위를 매기지 않는다(차례는 내원 수일 뿐이라고 적는다)

const MONTHS = 12
const MAN = 10_000
const num = (name: string) => ({ name, num: true })
const won = (value: number | null | undefined) => (value === null || value === undefined ? '–' : wonShort(value))
const man = (value: number | null | undefined) => (value === null || value === undefined ? null : Math.trunc(value / MAN))
const monthsOf = (today: string) => Array.from({ length: MONTHS }, (_, i) => addMonths(lastWholeMonth(today), i - MONTHS + 1))

const Name = ({ name, open, onToggle }: { name: string; open: boolean; onToggle: () => void }) => (
  <button type="button" aria-label={`${name} 자세히`} aria-expanded={open} onClick={onToggle} className={`cursor-pointer font-medium text-accent underline-offset-3 hover:underline ${ds.focusRing}`}>
    {name}
  </button>
)
const near = (side: MonthSide) => (side.pair.exact ? null : ' · 고른 기간 대신 저장된 달로 견줬어요')

export function DoctorsSlide({ deck, side, onLook }: { deck: Deck; side: MonthSide; onLook: (doctor: string | null) => void }) {
  const { input, draft } = deck
  const { rows, left } = side.doctors
  const open = rows.find((r) => r.key === draft.look.doctor)
  const months = monthsOf(input.today)
  const at = (key: string) => months.map((m) => {
    const board = input.months.find((b) => b.month === m && b.full)
    return board ? (doctorTable(board, board, { mode: 'only', keys: [key] }).rows[0]?.now ?? null) : null
  })
  const flow = open ? at(open.key) : []
  return (
    <Slide title="원장님별" desc={`${side.nowText} · 견준 때 ${side.prevText}${near(side) ?? ''}`}>
      <DataTable
        caption="원장님별 숫자"
        head={['원장님', num('내원'), num('견준 때'), num('차이'), num('신환'), num('진료한 날'), num('매출'), num('1회 진료비'), num('신환 30일 재방문율')]}
        rows={rows.map((r) => ({
          key: r.key,
          picked: open?.key === r.key,
          cells: [
            <Name key="n" name={r.name} open={open?.key === r.key} onToggle={() => onLook(open?.key === r.key ? null : r.key)} />,
            r.now ? `${oneText(r.now.visits)}명` : '–',
            r.prev ? `${oneText(r.prev.visits)}명` : '–',
            <ChangeText key="c" change={changeOf('visits', r.now?.visits ?? null, r.prev?.visits ?? null)} />,
            r.now ? `${oneText(r.now.fresh)}명` : '–',
            r.now ? `${r.now.days}일` : '–',
            won(r.now?.amount),
            r.now?.perVisit ? exactText('perVisit', r.now.perVisit) : '–',
            r.now?.revisit?.rate !== undefined && r.now?.revisit?.rate !== null ? `${oneText(r.now.revisit.rate)}%` : '–',
          ],
        }))}
      />
      {open ? (
        <Detail name={open.name}>
          <MonthBars title={`${open.name} 내원(달마다)`} months={months} values={flow.map((c) => c?.visits ?? null)} unit="명" />
          <MonthBars title={`${open.name} 매출(달마다)`} months={months} values={flow.map((c) => man(c?.amount))} unit="만원" />
        </Detail>
      ) : null}
      <p className="mt-3 text-caption text-st-muted">
        내원이 많은 차례로 적었을 뿐 순위가 아니에요. 맡은 환자와 진료 시간이 서로 달라요.{left.length > 0 ? ` ${left.join(' · ')} 원장님은 빼고 봤어요.` : ''}
      </p>
    </Slide>
  )
}

export function TreatmentsSlide({ deck, side, onLook }: { deck: Deck; side: MonthSide; onLook: (treat: string | null) => void }) {
  const { input, draft } = deck
  const open = side.treats.find((r) => r.key === draft.look.treat)
  const months = monthsOf(input.today)
  const flow = open ? months.map((m) => input.months.find((b) => b.month === m && b.full)?.mix[open.key] ?? null) : []
  return (
    <Slide title="치료별" desc={`${side.nowText} · 견준 때 ${side.prevText}${near(side) ?? ''}`}>
      <DataTable
        caption="치료별 건수와 금액"
        head={['치료', num('받은 건수'), num('견준 때 건수'), num('건수 차이'), num('금액'), num('견준 때 금액'), num('금액 차이')]}
        rows={side.treats.map((r) => ({
          key: r.key,
          picked: open?.key === r.key,
          cells: [
            <Name key="n" name={r.name} open={open?.key === r.key} onToggle={() => onLook(open?.key === r.key ? null : r.key)} />,
            r.now ? `${oneText(r.now.visits)}건` : '–',
            r.prev ? `${oneText(r.prev.visits)}건` : '–',
            <ChangeText key="v" change={changeOf('visits', r.now?.visits ?? null, r.prev?.visits ?? null)} />,
            won(r.now?.won),
            won(r.prev?.won),
            <ChangeText key="w" change={changeOf('revenue', r.now?.won ?? null, r.prev?.won ?? null)} />,
          ],
        }))}
      />
      {open ? (
        <Detail name={open.name}>
          <MonthBars title={`${open.name} 건수(달마다)`} months={months} values={flow.map((c) => c?.[0] ?? null)} unit="건" />
          <MonthBars title={`${open.name} 금액(달마다)`} months={months} values={flow.map((c) => man(c?.[1]))} unit="만원" />
        </Detail>
      ) : null}
      <p className="mt-3 text-caption text-st-muted">
        한 분이 여러 치료를 받으면 겹쳐 세요. 그래서 다 더해도 매출과 같지 않아요.{draft.scope.mode !== 'all' && draft.scope.keys.length > 0 ? ' 치료별 숫자는 모든 원장님을 합친 값이에요.' : ''}
      </p>
    </Slide>
  )
}
