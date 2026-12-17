'use client'

import { useState } from 'react'
import { ds } from '@/components/ui/classes'
import type { AuditGroup, AuditMark } from '@/types/audit'

// 실사 대비: 고른 항목에 걸린 환자 줄(specs/audit-ready AC-15303.3 · AC-15303.4). 환자 줄이라 props로만 받는다

const STEP = 20
const MARKS: readonly { mark: AuditMark; label: string; on: string }[] = [
  { mark: 'ok', label: '문제 없음', on: 'bg-accent-soft font-semibold text-accent-strong' },
  { mark: 'wrong', label: '잘못 청구', on: 'bg-negative-soft font-semibold text-negative' },
]

/** 다른 항목을 고르면 처음 줄부터 다시 보이게 부르는 쪽이 key를 준다 */
export function AuditRows({ group, marks, onMark }: { group: AuditGroup; marks: ReadonlyMap<string, AuditMark>; onMark(key: string, mark: AuditMark): void }) {
  const [limit, setLimit] = useState(STEP)
  const rest = group.rows.length - limit
  const hidden = group.total - group.rows.length
  return (
    <>
      <div className={ds.table.wrap}>
        <table className={ds.table.table}>
          <thead>
            <tr>
              <th className={ds.table.th}>진료일</th>
              <th className={ds.table.th}>차트번호</th>
              <th className={ds.table.th}>이름</th>
              <th className={`${ds.table.th} w-full`}>걸린 내용</th>
              <th className={ds.table.th}>확인 결과</th>
            </tr>
          </thead>
          <tbody>
            {group.rows.slice(0, limit).map((row) => ({ ...row, name: row.name || '이름 모름' })).map((row) => (
              <tr key={row.key} className={ds.table.row}>
                <td className={`${ds.table.tdSub} tabular-nums`}>{row.date}</td>
                <td className={`${ds.table.tdSub} tabular-nums`}>{row.chart}</td>
                <td className={ds.table.td}>{row.name}</td>
                <td className="min-w-48 border-b border-line px-3 py-2 text-ink-2">{row.detail}</td>
                <td className={ds.table.td}>
                  <span className={ds.segment.group}>
                    {MARKS.map(({ mark, label, on }) => {
                      const pressed = marks.get(row.key) === mark
                      return (
                        <button
                          key={mark}
                          type="button"
                          aria-label={`${row.name} ${row.date} ${label}`}
                          aria-pressed={pressed}
                          onClick={() => onMark(row.key, mark)}
                          className={`${ds.segment.button} ${pressed ? on : ds.segment.off}`}
                        >
                          {label}
                        </button>
                      )
                    })}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-col items-start gap-2 px-5 py-3 text-small text-muted">
        {rest > 0 && (
          <button type="button" className={ds.button.secondarySmall} onClick={() => setLimit(limit + STEP * 5)}>
            {Math.min(rest, STEP * 5)}건 더 보기
          </button>
        )}
        {hidden > 0 && (
          <p>
            최근 {group.rows.length}건까지만 보여요. 나머지 {hidden.toLocaleString('ko-KR')}건은 [엑셀 받기]로 받은 엑셀에 있어요.
          </p>
        )}
        <p>표시는 화면을 떠나면 지워져요. 남기려면 [엑셀 받기]를 눌러 주세요.</p>
      </div>
    </>
  )
}
