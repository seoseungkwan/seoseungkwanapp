'use client'

import { Viz } from '@/components/stats/board/viz/Viz'
import { ds } from '@/components/ui/classes'
import { strayNumbers } from '@/lib/consulting/report'
import type { ReportBody, ReportItem, ReportSection } from '@/types/consulting'
import type { BoardCtx } from '@/types/statsBoard'
import { BasisTag } from '../parts/cards'
import { AreaField } from '../parts/fields'

// 보고서 종이 한 벌(spec consulting REQ-13219 AC-13219.4). 화면과 인쇄가 같은 글이다.
// [PDF로 저장] 때는 globals.css의 body.board-print 규칙이 이 안([data-board-preview])만 A4로 낸다: 줄(data-board-card)은 쪽 사이에서 잘리지 않고 표지 뒤에서 쪽이 넘어간다

const CTX: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const TEXT_MAX = 600
const MAN = 10_000
const day = (ymd: string) => `${ymd.slice(0, 4)}년 ${Number(ymd.slice(5, 7))}월 ${Number(ymd.slice(8, 10))}일`
const refText = (refs: readonly string[]) => `근거 ${refs.map((r) => r.slice(1)).join(' · ')}`

export type EditItem = (sectionId: string, itemId: string, next: Partial<Pick<ReportItem, 'text' | 'sub'>> | null) => void

export function ReportPaper({ report, editing = false, onEdit }: { report: ReportBody; editing?: boolean; onEdit?: EditItem }) {
  return (
    <div data-paper="" data-board-preview className="rounded-st bg-surface shadow-st-card">
      <article aria-label={report.title} className="mx-auto max-w-198 p-8 not-print:max-md:p-4">
        <header className="break-after-page border-b border-st-line pb-8">
          <p className="text-small font-medium text-st-muted">의원 경영 보고서</p>
          <h1 className="mt-2 text-st-22 leading-9 font-semibold text-st-ink">{report.title}</h1>
          <dl className="mt-6 grid grid-cols-3 not-print:max-md:grid-cols-1 gap-x-6 not-print:max-md:gap-y-3 text-small">
            {[['의원', report.clinicName], ['보는 달', `${report.month.slice(0, 4)}년 ${Number(report.month.slice(5))}월`], ['만든 날', day(report.madeOn)]].map(([name, value]) => (
              <div key={name}>
                <dt className="text-st-muted">{name}</dt>
                <dd className="mt-1 font-medium text-st-ink">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-6 text-small text-st-ink-2">숫자는 의원에서 저장된 합계예요. 환자 한 분 한 분의 정보는 들어 있지 않아요. ‘추정’이 붙은 것은 어림한 값이라 실제와 다를 수 있어요.</p>
        </header>
        {report.sections.map((section) => (
          <SectionView key={section.id} section={section} report={report} editing={editing} onEdit={onEdit} />
        ))}
        {report.evidence.length > 0 ? <EvidenceTable report={report} /> : null}
      </article>
    </div>
  )
}

function SectionView({ section, report, editing, onEdit }: { section: ReportSection; report: ReportBody; editing: boolean; onEdit?: EditItem }) {
  const kpi = section.kind === 'kpi'
  return (
    <section className="mt-8">
      <h2 className="text-st-18 leading-7 font-semibold text-st-ink">{section.title}</h2>
      {editing && onEdit ? (
        <div className="mt-3 grid gap-4">
          {section.items.map((item, i) => (
            <ItemEditor key={item.id} name={`${section.title} ${i + 1}번째`} item={item} report={report} onEdit={(next) => onEdit(section.id, item.id, next)} />
          ))}
        </div>
      ) : (
        <ul className={`list-none ${kpi ? 'mt-3 grid grid-cols-3 not-print:max-md:grid-cols-2 gap-x-6 gap-y-4' : 'mt-1'}`}>
          {section.items.map((item) => (
            <li key={item.id} data-board-card className={kpi ? 'min-w-0' : 'border-b border-st-line py-3 last:border-b-0'}>
              <p className="text-body font-medium text-st-ink">{item.text}</p>
              {item.sub ? <p className="mt-1 text-small text-st-ink-2">{item.sub}</p> : null}
              {!kpi && item.refs.length > 0 ? <p className="mt-1 text-caption text-st-muted">{refText(item.refs)}</p> : null}
            </li>
          ))}
        </ul>
      )}
      {kpi && report.trend ? <Trend trend={report.trend} /> : null}
    </section>
  )
}

function Trend({ trend }: { trend: NonNullable<ReportBody['trend']> }) {
  if (trend.filter((t) => t.revenue !== null).length < 2) return null
  return (
    <div data-board-card className="mt-5">
      <h3 className="text-small font-medium text-st-ink-2">열두 달 매출(만 원)</h3>
      <Viz
        viz={{ kind: 'bars', labels: trend.map((t) => `${Number(t.month.slice(5))}월`), values: trend.map((t) => (t.revenue === null ? null : Math.trunc(t.revenue / MAN))), unit: '만원', partialLast: false }}
        size="M"
        ctx={CTX}
        mode="report"
        readOnly
      />
    </div>
  )
}

function ItemEditor({ name, item, report, onEdit }: { name: string; item: ReportItem; report: ReportBody; onEdit: (next: Partial<Pick<ReportItem, 'text' | 'sub'>> | null) => void }) {
  const stray = strayNumbers(item, report.evidence)
  return (
    <div className="grid gap-2 border-b border-st-line pb-4">
      <AreaField label={`${name} 글`} value={item.text} onChange={(text) => onEdit({ text })} max={TEXT_MAX} rows={2} />
      {item.sub !== undefined ? <AreaField label={`${name} 덧붙임`} value={item.sub} onChange={(sub) => onEdit({ sub })} max={TEXT_MAX} rows={2} /> : null}
      <div className="flex items-center gap-3">
        {stray.length > 0 ? (
          <p role="status" className="text-small text-st-ink">
            <span className={ds.chip.warning}>확인</span> 근거 표에 없는 숫자가 있어요: {stray.join(' · ')}
          </p>
        ) : null}
        <button type="button" aria-label={`${name} 줄 빼기`} onClick={() => onEdit(null)} className={`${ds.button.ghostSmall} ml-auto`}>
          빼기
        </button>
      </div>
    </div>
  )
}

function EvidenceTable({ report }: { report: ReportBody }) {
  return (
    <section className="mt-8">
      <h2 className="text-st-18 leading-7 font-semibold text-st-ink">근거 숫자</h2>
      <p className="mt-1 text-small text-st-muted">글 아래 ‘근거’ 번호가 이 표의 번호예요</p>
      <div className={`mt-3 ${ds.table.wrap}`}>
        <table className={ds.table.table}>
          <caption className="sr-only">보고서 글이 가리키는 숫자</caption>
          <thead>
            <tr>
              {['번호', '무엇', '숫자', '꼬리표'].map((name) => (
                <th key={name} scope="col" className="h-9 border-b border-st-line pr-3 text-left font-medium text-st-muted">
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {report.evidence.map((e) => (
              <tr key={e.id} data-board-card>
                <td className="border-b border-st-line py-2 pr-3 text-st-muted">{e.id.slice(1)}</td>
                <td className="border-b border-st-line py-2 pr-3 text-st-ink">
                  {e.label}
                  {e.note ? <span className="block text-caption text-st-muted">{e.note}</span> : null}
                </td>
                <td className="border-b border-st-line py-2 pr-3 text-st-ink tabular-nums">{e.value}</td>
                <td className="border-b border-st-line py-2">
                  <BasisTag basis={e.basis} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
