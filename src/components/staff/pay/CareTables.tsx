'use client'

import { TableScroll } from '@/components/staff/TableScroll'
import { jobLabel } from '@/components/staff/labels'
import { ds } from '@/components/ui/classes'
import { careTables, type CareTable } from '@/lib/staff/care'
import { incentiveAmount } from '@/lib/staff/pay'
import type { CareKind, IncentiveEntry, PayLine, StaffMember } from '@/types/staff'
import { won } from './format'
import { WonInput } from './parts'

// 인센티브 치료 항목 — 이달 건수 표 (incentive-items AC-13804.1~13804.3, 시안 1). 종류마다 표 하나(사람 × 항목), 그 아래 사람별 합계.
// 표는 그달 급여 줄에 복사해 둔 값(이름·가격·%)으로 만든다 — 지난 달은 그때 값 그대로다. 건수는 칸에서 나가면 그 사람 줄 하나만 저장한다

const th = 'whitespace-nowrap border-b border-line bg-canvas px-3 py-2 text-caption font-semibold text-muted'
const td = 'whitespace-nowrap border-b border-line px-3 py-2 text-small text-ink'
const foot = 'whitespace-nowrap bg-canvas px-3 py-2 text-small font-semibold text-ink'

type Person = { member: StaffMember; line: PayLine }
type OnCommit = (line: PayLine, index: number, value: number | null) => void

const sumOf = (entries: readonly (IncentiveEntry | undefined)[]) => entries.reduce((sum, entry) => sum + (entry === undefined ? 0 : incentiveAmount(entry)), 0)

/** 카드 머리(시안 .ch): 이름 왼쪽 · 보조 글 오른쪽 */
function Card({ title, side, children }: { title: string; side: React.ReactNode; children: React.ReactNode }) {
  return (
    <section aria-label={title} className={`${ds.panel} rounded-float`}>
      <div className="flex items-baseline gap-2 border-b border-line px-4 py-2">
        <b className="text-subtitle font-semibold text-ink">{title}</b>
        <span className="ml-auto text-small text-ink-2">{side}</span>
      </div>
      {children}
    </section>
  )
}

function KindTable({ table, people, onCommit }: { table: CareTable; people: readonly Person[]; onCommit: OnCommit }) {
  const rows = table.rows.flatMap((row) => {
    const person = people.find(({ member }) => member.id === row.staffId)
    if (person === undefined) return []
    return [{ ...person, cells: row.cells.map((index) => ({ index, entry: index === null ? undefined : person.line.incentives[index] })) }]
  })
  const total = rows.reduce((sum, row) => sum + sumOf(row.cells.map((cell) => cell.entry)), 0)
  return (
    <Card
      title={table.group}
      side={
        <>
          인센티브 합계 <b className="font-semibold text-ink">{won(total)}원</b>
        </>
      }
    >
      <TableScroll label={`${table.group} 건수 표 (옆으로 밀어 보기)`}>
        <table aria-label={`${table.group} 건수 표`} className="w-full border-collapse text-small tabular-nums">
          <thead>
            <tr>
              <th scope="col" className={`${th} text-left`}>
                이름
              </th>
              {table.items.map((item) => (
                <th key={item.id} scope="col" className={`${th} text-center`}>
                  <span className="block text-small text-ink-2">{item.name}</span>
                  <small className="block font-normal">{won(item.price)}원</small>
                </th>
              ))}
              <th scope="col" className={`${th} text-right`}>
                인센티브 (원)
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ member, line, cells }) => (
              <tr key={member.id}>
                <td className={`${td} text-left`}>
                  <b className="font-semibold">{member.name}</b>
                  <small className="ml-1.5 text-caption text-muted">{jobLabel(member)}</small>
                </td>
                {cells.map(({ index, entry }, i) => (
                  <td key={table.items[i].id} className={`${td} text-center`}>
                    {index === null || entry === undefined ? (
                      <span className="text-muted">–</span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5">
                        <WonInput
                          label={`${member.name} ${table.group} ${entry.name} 건수`}
                          value={entry.count}
                          filled={entry.count !== null}
                          short
                          onCommit={(value) => onCommit(line, index, value)}
                        />
                        건
                        <small className={`min-w-12 text-left text-caption ${entry.percent === null ? 'text-warning' : 'text-muted'}`}>
                          {entry.percent === null ? '% 없음' : `${entry.percent}%`}
                        </small>
                      </span>
                    )}
                  </td>
                ))}
                <td className={`${td} text-right font-semibold`}>{won(sumOf(cells.map((cell) => cell.entry)))}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td className={`${foot} text-left`}>합계</td>
              {table.items.map((item, i) => (
                <td key={item.id} className={`${foot} text-center`}>
                  {won(rows.reduce((sum, row) => sum + (row.cells[i].entry?.count ?? 0), 0))}건
                </td>
              ))}
              <td className={`${foot} text-right`}>{won(total)}</td>
            </tr>
          </tfoot>
        </table>
      </TableScroll>
    </Card>
  )
}

function SumTable({ groups, people }: { groups: readonly string[]; people: readonly Person[] }) {
  return (
    <Card title="사람별 합계" side="이달 급여 표의 인센티브 칸으로 들어가요">
      <TableScroll label="사람별 합계 표 (옆으로 밀어 보기)">
        <table aria-label="사람별 합계 표" className="w-full border-collapse text-small tabular-nums">
          <thead>
            <tr>
              <th scope="col" className={`${th} text-left`}>
                이름
              </th>
              {[...groups, '그 밖 (건당 · 매출의 % · 고정)', '합계 (원)'].map((name) => (
                <th key={name} scope="col" className={`${th} text-right`}>
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {people.map(({ member, line }) => (
              <tr key={member.id}>
                <td className={`${td} text-left font-semibold`}>{member.name}</td>
                {groups.map((group) => (
                  <td key={group} className={`${td} text-right`}>
                    {won(sumOf(line.incentives.filter((entry) => entry.method === 'priced' && entry.group === group)))}
                  </td>
                ))}
                <td className={`${td} text-right`}>{won(sumOf(line.incentives.filter((entry) => entry.method !== 'priced')))}</td>
                <td className={`${td} text-right font-semibold`}>{won(sumOf(line.incentives))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
    </Card>
  )
}

export function CareTables({ people, care, onCommit }: { people: readonly Person[]; care: readonly CareKind[]; onCommit: OnCommit }) {
  const tables = careTables(
    people.map(({ member, line }) => ({ staffId: member.id, incentives: line.incentives })),
    care,
  )
  return (
    <>
      {tables.map((table) => (
        <KindTable key={table.group} table={table} people={people} onCommit={onCommit} />
      ))}
      <SumTable groups={tables.map((table) => table.group)} people={people.filter(({ line }) => line.incentives.length > 0)} />
    </>
  )
}
