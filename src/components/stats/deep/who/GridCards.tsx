'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { formatCount, truncatedOne } from '@/components/charts/format'
import { formatWon } from '@/components/revenue/money'
import { ds } from '@/components/ui/classes'
import { lackName, shownOf, type WhoBook } from '@/lib/revenue/deep/who/book'
import { ageGrid, doctorGrid, gridTsv, peakAt, timeGrid, unknownOf, type AgeMeasure, type DoctorMeasure, type GridRow, type GridUnit, type TimeAxis, type TimeMeasure, type WhoGrid } from '@/lib/revenue/deep/who/grid'
import { DeepCard, NONE, NOTE, Seg, TABLE_WRAP, TH_NUM } from '../parts'
import { CopyTable } from '../CopyTable'

// 나이대 · 요일 시간 · 원장님 성적표(spec stats-deep-who REQ-21205 ~ REQ-21207): 줄마다 새 달부터 13달. 최고 달은 굵은 파란 글자와 읽어 주는 글로 함께 알린다

type Props = { book: WhoBook; onToast: (text: string) => void }

const DESC = '최근 13달 · 파란 숫자는 가장 많은 달'
const MAN = 10_000
const BIG_WON = 1_000_000

/** 13달을 한 화면에 보이려고 짧게 쓴다: 큰 금액은 만 원 아래를 버리고 원 단위는 마우스 글에 둔다 */
function textOf(value: number | null, unit: GridUnit): string {
  if (value === null) return NONE
  if (unit === 'avg') return truncatedOne(value)
  if (unit === '%') return `${truncatedOne(value)}%`
  return unit === '원' && Math.abs(value) >= BIG_WON ? `${formatCount(value / MAN)}만` : formatCount(value)
}

function Line({ grid, row, strong = false }: { grid: WhoGrid; row: GridRow; strong?: boolean }) {
  const best = peakAt(grid, row)
  return (
    <tr className={ds.table.row}>
      <th scope="row" className={`${ds.table.td} sticky left-0 z-1 bg-surface text-left font-semibold`}>
        <span title={row.name} className="block max-w-60 truncate">
          {row.name}
        </span>
      </th>
      {grid.months.map(({ month }, i) => {
        const value = row.values[i]!
        return (
          <td key={month} title={value !== null && grid.unit === '원' ? formatWon(value) : undefined} className={`${ds.table.tdNum} ${strong ? 'font-semibold' : ''}`}>
            {month === best ? (
              <span className="relative font-semibold text-accent-strong">
                {textOf(value, grid.unit)}
                <span className="sr-only">최고</span>
              </span>
            ) : (
              textOf(value, grid.unit)
            )}
          </td>
        )
      })}
    </tr>
  )
}

function GridCard({ title, what, grid, picks, note, onToast }: { title: string; what: string; grid: WhoGrid; picks: ReactNode; note: ReactNode; onToast: (text: string) => void }) {
  return (
    <DeepCard
      title={title}
      desc={DESC}
      action={
        <span className="flex flex-wrap items-center justify-end gap-2">
          {picks}
          <CopyTable text={() => gridTsv(grid, what)} onToast={onToast} />
        </span>
      }
    >
      <div className={TABLE_WRAP}>
        <table className={ds.table.table}>
          <thead>
            <tr>
              <th scope="col" className={`${ds.table.th} sticky left-0 z-1`}>
                {what}
              </th>
              {grid.months.map((one) => (
                <th key={one.month} scope="col" className={`${TH_NUM} py-1.5`}>
                  {`${one.month.slice(2, 4)}년 ${Number(one.month.slice(5))}월`}
                  {one.state !== 'ok' && <span className="mt-0.5 block text-caption font-normal whitespace-nowrap text-st-muted">{lackName(one)}</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {grid.rows.map((row) => (
              <Line key={row.key} grid={grid} row={row} />
            ))}
            {grid.all !== null && <Line grid={grid} row={grid.all} strong />}
          </tbody>
        </table>
      </div>
      <p className={`mt-3 ${NOTE}`}>{note}</p>
    </DeepCard>
  )
}

const AGE_MEASURES: readonly { id: AgeMeasure; name: string }[] = [
  { id: 'people', name: '명' },
  { id: 'share', name: '비율' },
]

export function AgeGridCard({ book, onToast }: Props) {
  const [measure, setMeasure] = useState<AgeMeasure>('people')
  const grid = useMemo(() => ageGrid(book, measure), [book, measure])
  return (
    <GridCard
      title="나이대 성적표"
      what="나이대"
      grid={grid}
      picks={<Seg label="나이대 숫자" items={AGE_MEASURES} value={measure} onPick={setMeasure} />}
      note="한 분은 그 달에 몇 번을 와도 한 명으로 세요."
      onToast={onToast}
    />
  )
}

const AXES: readonly { id: TimeAxis; name: string }[] = [
  { id: 'weekday', name: '요일' },
  { id: 'hour', name: '시간' },
]
const TIME_MEASURES: readonly { id: TimeMeasure; name: string }[] = [
  { id: 'day', name: '하루 평균' },
  { id: 'count', name: '접수' },
  { id: 'share', name: '비율' },
]

export function TimeGridCard({ book, onToast }: Props) {
  const [axis, setAxis] = useState<TimeAxis>('weekday')
  const [measure, setMeasure] = useState<TimeMeasure>('day')
  const grid = useMemo(() => timeGrid(book, axis, measure), [book, axis, measure])
  const unknown = unknownOf(book)
  return (
    <GridCard
      title="요일 · 시간 성적표"
      what={axis === 'weekday' ? '요일' : '시간'}
      grid={grid}
      picks={
        <>
          <Seg label="줄" items={AXES} value={axis} onPick={setAxis} />
          <Seg label="요일 · 시간 숫자" items={TIME_MEASURES} value={measure} onPick={setMeasure} />
        </>
      }
      note={
        <>
          {axis === 'weekday' ? '하루 평균은 그 요일에 문 연 날 수로 나눴어요.' : '하루 평균은 문 연 날 수로 나눴어요. 8시 전 접수는 8시대, 21시 뒤 접수는 20시대에 들어 있어요.'}
          {unknown > 0 && ` 접수 시각을 모르는 ${formatCount(unknown)}건은 뺐어요.`}
        </>
      }
      onToast={onToast}
    />
  )
}

const DOCTOR_MEASURES: readonly { id: DoctorMeasure; name: string }[] = [
  { id: 'patients', name: '환자' },
  { id: 'fresh', name: '신환' },
  { id: 'won', name: '매출' },
  { id: 'per', name: '환자 한 분당 매출' },
]

export function DoctorGridCard({ book, onToast }: Props) {
  const [measure, setMeasure] = useState<DoctorMeasure>('patients')
  const grid = useMemo(() => doctorGrid(book, measure), [book, measure])
  if (grid === null)
    return (
      <DeepCard title="원장님 성적표">
        <p className="text-body text-st-ink-2">{shownOf(book).some(({ oldDoctors }) => oldDoctors) ? '2026년 12월 10일 전에 저장한 달은 통계에서 그 달을 다시 불러오면 보여요' : '원장님 두 분 이상이 진료한 달이 있으면 보여요'}</p>
      </DeepCard>
    )
  return (
    <GridCard
      title="원장님 성적표"
      what="원장님"
      grid={grid}
      picks={<Seg label="원장님 숫자" items={DOCTOR_MEASURES} value={measure} onPick={setMeasure} />}
      note="접수한 원장님 기준이에요. 두 분께 진료받은 환자는 양쪽에 한 명씩 들어가요. 한 분만 진료한 달이나 2026년 12월 10일 전에 저장한 달은 –예요."
      onToast={onToast}
    />
  )
}
