import { ds } from '@/components/ui/classes'
import { hourName } from '@/lib/analytics/visitHours'
import { oneText } from '@/lib/consulting/metrics'
import type { HourBlock, HourCell, HourLevel, Staffing } from '@/lib/consulting/staffing'
import { WEEKDAY_NAMES } from '@/types/clinicProfile'
import { BasisTag, SubTitle } from '../parts/cards'
import { LIST, Notes } from './common'

// 요일 × 시간마다 직원 한 사람마다 환자(AC-13221.1). 모자람 · 남음 · 빈 시간은 색과 글자로 함께 적는다

const LEVEL: Record<Exclude<HourLevel, 'even'>, { name: string; cell: string }> = {
  short: { name: '모자람', cell: 'bg-negative-soft text-negative' },
  spare: { name: '남음', cell: 'bg-accent-soft text-accent-strong' },
  empty: { name: '빈 시간', cell: 'bg-warning-soft text-warning' },
}
const CELL = 'h-11 border border-st-line px-1 text-center whitespace-nowrap tabular-nums'
const HEAD = 'h-8 px-1 text-center font-medium whitespace-nowrap'
const SHOWN = 4 // 시간 묶음은 이만큼만 글로 적는다(나머지는 표에 있다)

function Cell({ cell }: { cell: HourCell | undefined }) {
  if (cell === undefined || (cell.arrivals === 0 && cell.staff === 0)) return <td className={`${CELL} text-st-muted`}>–</td>
  const level = cell.level === 'even' ? null : LEVEL[cell.level]
  return (
    <td className={`${CELL} ${level?.cell ?? 'text-st-ink'}`} title={`한 시간 접수 ${oneText(cell.arrivals)}명 · 근무 ${oneText(cell.staff)}명`}>
      {cell.perStaff === null ? null : <span className="block leading-5 font-semibold">{oneText(cell.perStaff)}</span>}
      {level ? <span className="block text-caption">{level.name}</span> : cell.perStaff === null ? '–' : null}
    </td>
  )
}

function Blocks({ level, blocks }: { level: keyof typeof LEVEL; blocks: readonly HourBlock[] }) {
  if (blocks.length === 0) return null
  return (
    <div className="min-w-0">
      <p className={`inline-block rounded-control px-2 py-0.5 text-small font-semibold ${LEVEL[level].cell}`}>{LEVEL[level].name}</p>
      <ul className={`mt-1 ${LIST} text-small text-st-ink-2`}>
        {blocks.slice(0, SHOWN).map((block) => (
          <li key={block.text}>{block.text}</li>
        ))}
        {blocks.length > SHOWN ? <li className="text-st-muted">이 밖에 {blocks.length - SHOWN}곳은 표에서 봐요</li> : null}
      </ul>
    </div>
  )
}

export function StaffingView({ staffing }: { staffing: Staffing }) {
  const { hours, weekdays, cells, short, spare, empty, moves } = staffing
  const at = new Map(cells.map((cell) => [`${cell.weekday}|${cell.hour}`, cell]))
  return (
    <div className="grid min-w-0 gap-4">
      {staffing.text ? <p className="text-body text-st-ink">{staffing.text}</p> : null}
      <div className={ds.table.wrap}>
        <table className="w-full border-collapse text-small">
          <caption className="sr-only">요일과 시간대마다 직원 한 사람마다 환자 수</caption>
          <thead>
            <tr>
              <th scope="col" className={ds.table.th.replace('text-left', 'text-center')}>
                요일
              </th>
              {hours.map((hour) => (
                <th key={hour} scope="col" className={ds.table.th.replace('text-left', 'text-center')}>
                  {hourName(hour)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {weekdays.map((weekday) => (
              <tr key={weekday}>
                <th scope="row" className={`${HEAD} text-st-ink`}>
                  {WEEKDAY_NAMES[weekday - 1]}요일
                </th>
                {hours.map((hour) => (
                  <Cell key={hour} cell={at.get(`${weekday}|${hour}`)} />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {short.length + spare.length + empty.length === 0 ? (
        <p className="text-body text-st-ink-2">모자라거나 남는 시간이 뚜렷하지 않아요.</p>
      ) : (
        <div className="grid grid-cols-3 not-print:max-md:grid-cols-1 gap-x-6 gap-y-4">
          <Blocks level="short" blocks={short} />
          <Blocks level="spare" blocks={spare} />
          <Blocks level="empty" blocks={empty} />
        </div>
      )}
      {moves.length > 0 ? (
        <div className="border-t border-st-line pt-4">
          <div className="flex items-center gap-2">
            <SubTitle>같은 인원으로 옮겨 볼 시간</SubTitle>
            <BasisTag basis="estimate" />
          </div>
          <ul className={`mt-1 ${LIST} text-body text-st-ink-2`}>
            {moves.map((move) => (
              <li key={move.text}>{move.text}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <Notes lines={[staffing.rule, ...staffing.caveats]} />
    </div>
  )
}
