'use client'

import { useState } from 'react'
import { Icon } from '@/components/common/Icon'
import { Dialog } from '@/components/consulting/parts/Dialog'
import { ds } from '@/components/ui/classes'
import type { AuditMark, AuditView } from '@/types/audit'
import { REPORT_ITEMS, reportDraft, type ReportItem } from './report'
import { ExcelProblem } from './ScanBar'

// 자진신고서(specs/audit-ready REQ-15304, 시안 docs/mockups/audit-ready report): 현지조사 지침 서식 제15호의 칸을 채워 고치고 인쇄한다.
// 웹앱은 어디에도 보내지 않는다. 환자 이름 · 차트번호는 신고서에 넣지 않고 세부내역 엑셀에만 있다

/** 서식 글 속의 체크 표시 */
const CHECK = <Icon name="check" size={12} className="inline" />

// 인쇄하면 신고서만 나온다(재고 탭 CountSheet와 같은 방식). 이 글에는 <, >, &가 없어야 한다
const PRINT_CSS = [
  '@media print {',
  '@page { size: A4 portrait; margin: 16mm; }',
  'body:has([data-print-audit-report]) *:not([data-print-audit-report], [data-print-audit-report] *, :has([data-print-audit-report])) { display: none !important; }',
  'body:has([data-print-audit-report]) :has([data-print-audit-report]) { margin: 0; padding: 0; border: 0; box-shadow: none; background: none; gap: 0; max-width: none; min-height: 0; overflow: visible; }',
  '[data-print-audit-report] tr { break-inside: avoid; }',
  '}',
].join(' ')

const ATTACHED = '자진신고 세부내역 1부'
/** text: 화면 글, paper: 서식의 글 그대로 */
const REASONS = [
  {
    text: '공단 · 심평원 · 보건소 같은 바깥 기관이 알아내기 전에 하는 신고예요.',
    paper: '동 신고내용은 국민건강보험공단, 건강보험심사평가원 등 외부기관에서 부당청구 사실 확인 전 신고한 내용임',
  },
  { text: '민원이나 수사 때문에 하는 신고가 아니에요.', paper: '민원제보, 언론보도, 검찰 또는 경찰의 수사 등 외부 요인에 의한 신고 내용이 아님' },
] as const
const AREA =
  'min-h-24 w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-body text-ink focus-visible:border-accent focus-visible:ring-1 focus-visible:ring-accent focus-visible:outline-hidden'

type Props = { view: AuditView; marks: ReadonlyMap<string, AuditMark>; saving: boolean; excelCode: string | null; onExcel(): void; onClose(): void }
type Form = { items: readonly ReportItem[]; reasons: readonly boolean[]; period: string; content: string; attached: string }

export function ReportDialog({ view, marks, saving, excelCode, onExcel, onClose }: Props) {
  const [form, setForm] = useState<Form>(() => ({ ...reportDraft(view, marks), reasons: REASONS.map(() => false), attached: ATTACHED }))
  const input = (label: string, key: 'period' | 'attached') => (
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
            <button type="button" className={ds.button.primary} disabled={!form.reasons.every(Boolean)} onClick={() => window.print()}>
              인쇄
            </button>
          </>
        }
      >
        <p className="text-body text-muted">복지부 지침의 자진신고서(서식 제15호)에 맞춰 채웠어요. 내용을 보고 고쳐 주세요.</p>
        <fieldset className="flex flex-col gap-2">
          <legend className={ds.label}>신고 항목</legend>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {REPORT_ITEMS.map((item) => (
              <Tick key={item} checked={form.items.includes(item)} onChange={(on) => setForm({ ...form, items: REPORT_ITEMS.filter((each) => (each === item ? on : form.items.includes(each))) })}>
                {item}
              </Tick>
            ))}
          </div>
        </fieldset>
        {input('신고 대상기간', 'period')}
        <label className={ds.field}>
          <span className={ds.label}>부당청구 내용</span>
          <textarea rows={5} className={AREA} value={form.content} onChange={(event) => setForm({ ...form, content: event.target.value })} />
        </label>
        {input('붙임', 'attached')}
        <p className={ds.help}>금액은 웹앱이 모르는 값이라 세부내역 엑셀에 빈칸으로 두었어요. 요양기관기호 · 소재지 · 대표자 성명 · 전화번호는 인쇄한 종이에 직접 적어 주세요.</p>
        <fieldset className="flex flex-col gap-2 border-t border-line pt-4">
          <legend className="sr-only">신고 사유 확인</legend>
          {REASONS.map(({ text }, index) => (
            <Tick key={text} checked={form.reasons[index]} onChange={(on) => setForm({ ...form, reasons: form.reasons.map((value, at) => (at === index ? on : value)) })}>
              {text}
            </Tick>
          ))}
          <p className="text-small text-ink-2">둘 다 맞을 때 업무정지나 과징금을 면제받을 수 있어요. 잘못 받은 돈은 돌려줘야 하고, 일부러 거짓으로 청구한 것은 면제되지 않아요.</p>
        </fieldset>
        {excelCode && <ExcelProblem code={excelCode} />}
      </Dialog>
      <style>{PRINT_CSS}</style>
      <Paper form={form} />
    </>
  )
}

function Tick({ checked, onChange, children }: { checked: boolean; onChange(next: boolean): void; children: string }) {
  return (
    <label className="flex items-start gap-2 text-body text-ink">
      <span className={`${ds.checkboxWrap} mt-0.5`}>
        <input type="checkbox" className={ds.checkbox} checked={checked} onChange={(event) => onChange(event.target.checked)} />
        <Icon name="check" size={12} className={ds.checkboxMark} />
      </span>
      {children}
    </label>
  )
}

const CELL = 'border border-line-strong px-3 py-2 align-top'
const HEAD = `${CELL} w-40 text-left font-medium`
const box = (on: boolean, text: string) => `${on ? '☑' : '□'} ${text}`

/** 종이에만 나오는 신고서. 글 · 칸 · 차례는 현지조사 지침(2026. 10.) 서식 제15호와 같다. 빈 칸은 손으로 적는다 */
function Paper({ form }: { form: Form }) {
  return (
    <div data-paper="" data-print-audit-report="" aria-hidden="true" className="hidden text-small text-ink print:block">
      <p>[서식 제15호]</p>
      <p className="mt-2 text-center text-heading font-semibold">자진신고서</p>
      <p className="mt-4">접수번호: &emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp; 접수일자:</p>
      <p className="mt-1 text-caption text-ink-2">※ 접수번호와 접수일자는 신고인이 적지 않습니다.</p>
      <table className="mt-3 w-full border-collapse">
        <tbody>
          <tr>
            <th rowSpan={5} scope="rowgroup" className={`${CELL} w-20 text-center align-middle font-medium`}>
              신고인
            </th>
            <th scope="row" className={HEAD}>
              요양기관기호(명칭)
            </th>
            <td colSpan={3} className={CELL} />
          </tr>
          <tr>
            <th scope="row" className={HEAD}>
              요양기관 소재지
            </th>
            <td colSpan={3} className={CELL} />
          </tr>
          <tr>
            <th scope="row" className={HEAD}>
              대표자 성명
            </th>
            <td className={`${CELL} w-44`} />
            <th scope="row" className={`${CELL} w-28 text-left font-medium`}>
              전화번호
            </th>
            <td className={CELL} />
          </tr>
          <tr>
            <th scope="row" className={HEAD}>
              E-MAIL
            </th>
            <td colSpan={3} className={CELL} />
          </tr>
          <tr>
            <th scope="row" className={HEAD}>
              휴대폰 번호
            </th>
            <td className={CELL} />
            <td colSpan={2} className={CELL}>
              정보알림 받기에 동의하십니까?
              <br />□ 동의함 &emsp; □ 동의하지 않음
            </td>
          </tr>
        </tbody>
      </table>
      <p className="mt-4">아래 부당청구 자진신고 사유를 확인하고 해당되는 경우 {CHECK} 표를 합니다.</p>
      {REASONS.map(({ paper }, index) => (
        <p key={paper} className="mt-1">
          {box(form.reasons[index], paper)}
        </p>
      ))}
      <p className="mt-4">신고대상 요양급여비용 항목(해당되는 곳에 {CHECK} 표를 합니다.)</p>
      <ul className="mt-1 grid list-none grid-cols-4 gap-x-3 gap-y-1 border border-line-strong px-3 py-2">
        {REPORT_ITEMS.map((item) => (
          <li key={item}>{box(form.items.includes(item), item)}</li>
        ))}
      </ul>
      <p className="mt-4">
        「국민건강보험법 시행령」 제70조제1항 〔별표5〕 업무정지 처분 및 과징금 부과의 기준 ‘4. 감면처분’에 따라 위의 요양급여비용 항목에 대한 부당청구한 사실을 아래와 같이 제출합니다.
      </p>
      <p className="mt-3 wrap-anywhere whitespace-pre-line">○ 부당청구 내용: {form.content}</p>
      <p className="mt-2 wrap-anywhere">○ 신고 대상기간: {form.period}</p>
      <p className="mt-4 wrap-anywhere">붙임: {form.attached}. 끝.</p>
      <p className="mt-8 text-right">년 &emsp;&emsp; 월 &emsp;&emsp; 일</p>
      <p className="mt-4 text-right">신고인 &emsp;&emsp;&emsp;&emsp;&emsp;&emsp; (인)</p>
      <p className="mt-6 text-subtitle font-semibold">건강보험심사평가원장 귀하</p>
      <p className="mt-4 text-caption text-ink-2">※ 신고인은 신고일 현재의 상황을 기준으로 작성합니다.</p>
    </div>
  )
}
