'use client'

import { useState } from 'react'
import { Icon } from '@/components/common/Icon'
import { Dialog } from '@/components/consulting/parts/Dialog'
import { ds } from '@/components/ui/classes'
import type { AuditMark, AuditView } from '@/types/audit'
import { reportDraft } from './report'
import { ExcelProblem } from './ScanBar'

// 자진신고서(specs/audit-ready REQ-15304, 시안 docs/mockups/audit-ready report): 현지조사 지침 서식 제15호의 칸을 채워 고치고 인쇄한다.
// 웹앱은 어디에도 보내지 않는다. 환자 이름 · 차트번호는 신고서에 넣지 않고 세부내역 엑셀에만 있다

// 인쇄하면 신고서만 나온다(재고 탭 CountSheet와 같은 방식). 이 글에는 <, >, &가 없어야 한다
const PRINT_CSS = [
  '@media print {',
  '@page { size: A4 portrait; margin: 16mm; }',
  'body:has([data-print-audit-report]) *:not([data-print-audit-report], [data-print-audit-report] *, :has([data-print-audit-report])) { display: none !important; }',
  'body:has([data-print-audit-report]) :has([data-print-audit-report]) { margin: 0; padding: 0; border: 0; box-shadow: none; background: none; gap: 0; max-width: none; min-height: 0; overflow: visible; }',
  '[data-print-audit-report] tr { break-inside: avoid; }',
  '}',
].join(' ')

const ATTACHED = '세부내역 엑셀 1부 (진료일 · 차트번호 · 이름 · 항목 · 걸린 내용 · 금액)'
const CHECKS = ['공단 · 심평원 · 보건소 같은 바깥 기관이 알아내기 전에 하는 신고예요.', '민원이나 수사 때문에 하는 신고가 아니에요.']
const AREA =
  'min-h-24 w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-body text-ink focus-visible:border-accent focus-visible:ring-1 focus-visible:ring-accent focus-visible:outline-hidden'

type Props = { view: AuditView; marks: ReadonlyMap<string, AuditMark>; saving: boolean; excelCode: string | null; onExcel(): void; onClose(): void }

export function ReportDialog({ view, marks, saving, excelCode, onExcel, onClose }: Props) {
  const [form, setForm] = useState(() => ({ ...reportDraft(view, marks), attached: ATTACHED }))
  const [checked, setChecked] = useState([false, false])
  const input = (label: string, key: 'items' | 'period' | 'attached') => (
    <label className={ds.field}>
      <span className={ds.label}>{label}</span>
      <input className={ds.input} value={form[key]} onChange={(event) => setForm({ ...form, [key]: event.target.value })} />
    </label>
  )
  return (
    <>
      <Dialog
        title="자진신고서 만들기"
        onClose={onClose}
        footer={
          <>
            <p className="mr-auto text-small text-muted">웹앱은 어디에도 보내지 않아요. 원장님이 확인하고 직접 내세요.</p>
            <button type="button" className={ds.button.secondary} disabled={saving} onClick={onExcel}>
              세부내역 엑셀
            </button>
            <button type="button" className={ds.button.primary} disabled={!checked.every(Boolean)} onClick={() => window.print()}>
              인쇄
            </button>
          </>
        }
      >
        <p className="text-body text-muted">복지부 지침의 자진신고서 양식에 맞춰 채웠어요. 내용을 보고 고쳐 주세요.</p>
        {input('신고 항목', 'items')}
        {input('신고 대상기간', 'period')}
        <label className={ds.field}>
          <span className={ds.label}>부당청구 내용</span>
          <textarea rows={5} className={AREA} value={form.content} onChange={(event) => setForm({ ...form, content: event.target.value })} />
        </label>
        {input('붙임', 'attached')}
        <p className={ds.help}>금액은 웹앱이 모르는 값이라 세부내역 엑셀에 빈칸으로 두었어요. 요양기관기호 · 신고인 · 연락처는 인쇄한 종이에 직접 적어 주세요.</p>
        <div className="flex flex-col gap-2 border-t border-line pt-4">
          {CHECKS.map((text, index) => (
            <label key={text} className="flex items-start gap-2 text-body text-ink">
              <span className={`${ds.checkboxWrap} mt-0.5`}>
                <input type="checkbox" className={ds.checkbox} checked={checked[index]} onChange={(event) => setChecked(checked.map((value, at) => (at === index ? event.target.checked : value)))} />
                <Icon name="check" size={12} className={ds.checkboxMark} />
              </span>
              {text}
            </label>
          ))}
          <p className="text-small text-ink-2">둘 다 맞을 때 업무정지나 과징금을 면제받을 수 있어요. 잘못 받은 돈은 돌려줘야 하고, 일부러 거짓으로 청구한 것은 면제되지 않아요.</p>
        </div>
        {excelCode && <ExcelProblem code={excelCode} />}
      </Dialog>
      <style>{PRINT_CSS}</style>
      <Paper rows={[['요양기관 이름', ''], ['요양기관기호', ''], ['신고인', ''], ['연락처', ''], ['신고 항목', form.items], ['신고 대상기간', form.period], ['부당청구 내용', form.content], ['붙임', form.attached]]} />
    </>
  )
}

/** 종이에만 나오는 신고서. 값이 빈 칸은 손으로 적는다 */
function Paper({ rows }: { rows: readonly (readonly [string, string])[] }) {
  return (
    <div data-print-audit-report="" aria-hidden="true" className="hidden text-body text-ink print:block">
      <p className="text-center text-heading font-semibold">자진신고서</p>
      <table className="mt-8 w-full border-collapse">
        <tbody>
          {rows.map(([name, value]) => (
            <tr key={name}>
              <th scope="row" className="w-40 border border-line-strong px-3 py-3 text-left align-top font-medium">
                {name}
              </th>
              <td className="border border-line-strong px-3 py-3 wrap-anywhere whitespace-pre-line">{value}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-8">위와 같이 잘못 청구한 것을 스스로 신고합니다.</p>
      <p className="mt-8 text-right">년 &emsp;&emsp; 월 &emsp;&emsp; 일</p>
      <p className="mt-6 text-right">신고인 &emsp;&emsp;&emsp;&emsp;&emsp;&emsp; (서명 또는 인)</p>
    </div>
  )
}
