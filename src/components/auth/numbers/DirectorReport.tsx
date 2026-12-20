import { ds } from '@/components/ui/classes'
import { EXAMPLE_LABEL, directorReport } from './data'

// 원장님 보고 예시 한 장 (login-report REQ-13104). 글은 모두 data.ts의 directorReport가 예시 자료에서 만들고 여기서는 그리기만 한다.
// 차례: 제목 + '예시 데이터' 칩 → 보고 기간 → 핵심 요약 두 문장 → 전월 비교표 → 보고 포인트 한 줄. 실제 의원 자료를 읽지 않는다

const CELL = 'h-11 border-b border-line text-body tabular-nums'
const NUMBER = 'pl-3 text-right'

export function DirectorReport({ showLabel = true }: { showLabel?: boolean } = {}) {
  const { title, period, months, summary, rows, point } = directorReport()
  return (
    <article className="flex flex-col px-4 py-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-title font-semibold text-ink">{title}</h2>
        {showLabel && <span className={ds.chip.accent}>{EXAMPLE_LABEL}</span>}
      </div>
      <p className="mt-1 flex gap-2 text-small text-muted">
        <span>보고 기간</span>
        <span>{period}</span>
      </p>
      <div className="mt-5 flex flex-col gap-1 text-lead font-medium text-ink">
        {summary.map((sentence) => (
          <p key={sentence}>{sentence}</p>
        ))}
      </div>
      <table className="mt-4 w-full border-collapse">
        <thead>
          <tr className="text-small text-muted">
            <th scope="col" className="h-9 border-b border-line-strong text-left font-medium">
              주요 지표
            </th>
            {[...months, '전월 대비'].map((head) => (
              <th key={head} scope="col" className={`h-9 border-b border-line-strong font-medium ${NUMBER}`}>
                {head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.name}>
              <th scope="row" className={`${CELL} text-left font-medium text-ink`}>
                {row.name}
              </th>
              <td className={`${CELL} ${NUMBER} text-ink-2`}>{row.prev}</td>
              <td className={`${CELL} ${NUMBER} font-semibold text-ink`}>{row.now}</td>
              <td className={`${CELL} ${NUMBER} font-semibold ${row.up ? 'text-positive' : 'text-negative'}`}>{row.change}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-4 flex gap-3 rounded-control bg-accent-soft px-3 py-2 text-body text-ink">
        <span className="shrink-0 font-semibold text-accent-strong">보고 포인트</span>
        <span>{point}</span>
      </p>
    </article>
  )
}
