'use client'

import { Fragment, useState } from 'react'
import { Icon } from '@/components/common/Icon'
import { ReadSpin } from '@/components/dashboard/live/ReadStatus'
import { useFileDrop } from '@/components/erp/uis/useFileDrop'
import { ds } from '@/components/ui/classes'
import { drugSheet } from '@/lib/audit/drugSheet'
import { errorInfo, isErrorCode } from '@/lib/errors'
import type { AuditDrug, AuditDrugClass, AuditView, DrugInput } from '@/types/audit'
import { compareOf, monthText, periodText } from './months'
import { PurchasePickForm } from './PurchasePickForm'
import { summaryOf } from './report'
import { ExcelProblem, ScanBar } from './ScanBar'
import type { AuditState, DrugTabProps, UploadNote } from './useAudit'

// '주사약 맞추기' 칸(specs/audit-ready REQ-15305, 시안 docs/mockups/audit-ready drug). 셈은 lib/audit/drugSheet 한 곳(엑셀과 같은 셈)

const STEPS = ['비트에서 국소마취제 · 스테로이드 · 조영제 주사를 몇 개 청구했는지 달마다 세요.', '심평원 업무포털에서 받은 산 약 엑셀을 올려요.', '산 것보다 청구한 것이 많은 약을 찾아요.']
const CLASSES: readonly { cls: AuditDrugClass; label: string }[] = [
  { cls: 'local_anesthetic', label: '국소마취제' },
  { cls: 'steroid_injection', label: '스테로이드' },
  { cls: 'contrast', label: '조영제' },
]
const DEFAULT: DrugInput = { start: 0, pack: 1 }
const num = (value: number) => value.toLocaleString('ko-KR', { maximumFractionDigits: 3 })
const listText = (months: readonly string[]) => months.map(monthText).join(' · ')

export function DrugTab({ audit }: DrugTabProps) {
  const { view, today } = audit
  const inputOf = (drug: AuditDrug) => audit.inputs.get(drug.key) ?? DEFAULT
  const compare = view ? compareOf(view, today) : null
  const over = view && compare && compare.months.length > 0 ? view.drugs.map((drug) => ({ drug, sheet: drugSheet(drug, inputOf(drug), compare.months) })).filter(({ sheet }) => sheet.over) : []
  return (
    <div className="flex flex-col gap-4">
      {over.length > 0 && (
        <div role="alert" className="flex items-start gap-2 rounded-control bg-warning-soft px-4 py-3 text-body text-ink-2">
          <Icon name="alert" className="mt-0.5 shrink-0 text-warning" />
          <div className="flex min-w-0 flex-col gap-0.5">
            <p className="font-semibold text-ink">주사약 {over.length}가지는 산 것보다 청구한 것이 더 많아요</p>
            <ul className="list-none text-ink">
              {over.map(({ drug, sheet }) => (
                <li key={drug.key}>
                  {drug.name}: 산 것보다 {num(-sheet.left)} 더 청구
                </li>
              ))}
            </ul>
            <p>약을 실제보다 많이 청구한 것으로 의심되면 미리 알리지 않고 실사가 나올 수 있어요. 먼저 시작할 때 남은 것과 한 포장에 든 수가 맞는지 봐 주세요.</p>
          </div>
        </div>
      )}
      <ScanBar audit={audit} steps={STEPS} />
      <Purchase audit={audit} />
      {audit.excelCode && <ExcelProblem code={audit.excelCode} />}
      {view && compare && <Compare audit={audit} view={view} compare={compare} inputOf={inputOf} />}
    </div>
  )
}

/** 산 약 엑셀 올리기(AC-15305.2) */
function Purchase({ audit }: { audit: AuditState }) {
  const { upload, purchase } = audit
  const { dragging, zone, openPicker } = useFileDrop(upload.busy, audit.addFiles)
  const files = purchase?.files ?? []
  return (
    <section aria-label="산 약 엑셀" className={`${ds.panel} ${dragging ? 'bg-accent-soft' : ''}`} {...zone}>
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 py-4">
        <div>
          <h2 className={ds.panelTitle}>산 약 엑셀</h2>
          <p className="mt-1 text-body text-muted">심평원 업무포털의 의약품 입고 조회에서 받은 엑셀이에요. 여러 달을 한 번에 올리거나 여기에 끌어다 놓아도 돼요.</p>
        </div>
        <div className="flex gap-2">
          {files.length > 0 && (
            <button type="button" className={ds.button.ghost} disabled={upload.busy} onClick={audit.clearFiles}>
              올린 것 비우기
            </button>
          )}
          <button type="button" className={ds.button.secondary} disabled={upload.busy} onClick={openPicker}>
            {upload.busy ? <ReadSpin /> : <Icon name="upload" className="shrink-0" />}
            {upload.busy ? '읽는 중' : '엑셀 올리기'}
          </button>
        </div>
      </div>
      {(files.length > 0 || upload.notes.length > 0) && (
        <div className="flex flex-col gap-2 px-5 pb-4 text-small">
          {files.length > 0 && (
            <ul aria-label="올린 엑셀" className="flex list-none flex-wrap gap-x-6 gap-y-1 text-ink-2 tabular-nums">
              {files.map((file, index) => (
                <li key={index}>
                  {file.name} ({file.from} ~ {file.to})
                </li>
              ))}
            </ul>
          )}
          <div role="status" className="flex flex-col gap-1">
            {upload.notes.map((note, index) => (
              <p key={index} className={note.state === 'ok' && !note.overlap && note.unread === 0 ? 'text-muted' : note.state === 'bad' ? 'text-negative' : 'text-warning'}>
                {noteText(note)}
              </p>
            ))}
          </div>
          {purchase && purchase.loose > 0 && <p className="text-warning">청구한 약과 잇지 못한 줄 {num(purchase.loose)}개는 더하지 않았어요.</p>}
        </div>
      )}
      {upload.ask && !upload.busy && <PurchasePickForm key={`${upload.ask.name}|${upload.ask.result.heads.join('|')}`} ask={upload.ask} today={audit.today} busy={upload.busy} onRead={audit.choose} onSkip={audit.skip} />}
    </section>
  )
}

function noteText(note: UploadNote): string {
  if (note.state === 'ok')
    return `${note.name}: ${num(note.lines)}줄을 읽었어요.${note.unread > 0 ? ` 날짜나 수량을 못 읽은 ${num(note.unread)}줄은 더하지 않았어요. 산 것이 실제보다 적게 나올 수 있어요.` : ''}${note.overlap ? ' 앞서 올린 파일과 겹친 날은 나중에 올린 이 파일만 써요. 빠진 약이 있으면 그 기간에 산 약을 한 번에 받아 올려 주세요.' : ''}`
  if (note.state === 'clash') return `${note.name}: 받지 않았어요. 앞서 올린 파일과 날짜가 일부만 겹쳐(${note.from} ~ ${note.to}) 가를 수 없어요. 기간이 겹치지 않게 다시 받아 주세요. 앞서 올린 것은 그대로예요.`
  if (!isErrorCode(note.code)) return `${note.name}: 읽지 못했어요. 앞서 올린 것은 그대로예요. 오류 번호 ${note.code}`
  const { what, fix } = errorInfo(note.code)
  return `${note.name}: ${what}. ${fix} 오류 번호 ${note.code}`
}

/** 산 것과 청구한 것(AC-15305.1 · AC-15305.4 · AC-15305.5) */
function Compare({ audit, view, compare, inputOf }: { audit: AuditState; view: AuditView; compare: ReturnType<typeof compareOf>; inputOf(drug: AuditDrug): DrugInput }) {
  const [chosen, setChosen] = useState<string | null>(null)
  const read = view.months.filter(({ state }) => state !== 'failed').map(({ month }) => month).sort()
  const { unknown } = summaryOf(view, audit.today)
  const matched = compare.months.length > 0 && !unknown
  /** 견줄 달이 없으면 청구한 수만 살펴본 달 모두 더해 보인다 */
  const base = matched ? compare.months : read
  const picked = view.drugs.find((drug) => drug.key === chosen) ?? view.drugs[0]
  const unread = view.drugs.reduce((sum, drug) => sum + drug.unread, 0)
  return (
    <>
      <section aria-label="산 것과 청구한 것" className={ds.panel}>
        <div className="flex flex-wrap items-start justify-between gap-3 px-5 py-4">
          <div className="flex flex-col gap-1 text-small text-muted">
            <h2 className={ds.panelTitle}>산 것과 청구한 것</h2>
            {matched ? <p className="text-ink-2">견준 달: {periodText(compare.months)}</p> : !unknown && <p className="text-ink-2">산 약 엑셀을 올리면 살펴본 달과 견줘요. 지금은 청구한 수만 보여요.</p>}
            {view.purchase.months.length > 0 && compare.noFile.length > 0 && <p className="text-warning">산 약 엑셀에 없는 달: {listText(compare.noFile)}</p>}
            {compare.notSeen.length > 0 && <p className="text-warning">아직 안 살펴본 달: {listText(compare.notSeen)}</p>}
            <p>이달은 끝나지 않아 견주지 않아요. 자동차보험 처방도 섞여 있어요.</p>
            {unread > 0 && <p className="text-warning">수량을 못 읽은 청구 {num(unread)}줄은 더하지 않았어요.</p>}
          </div>
          <button type="button" className={ds.button.secondary} disabled={!matched || audit.saving} onClick={() => audit.excel('drug')}>
            엑셀 받기
          </button>
        </div>
        {unknown ? (
          <p className="px-5 pb-4 text-body text-ink-2">읽은 달이 없어 아직 알 수 없어요.</p>
        ) : view.drugs.length === 0 ? (
          <p className="px-5 pb-4 text-body text-ink-2">살펴본 달에 세 갈래 주사약 처방이 없어요.</p>
        ) : (
          <div className={`${ds.table.wrap} border-t border-line`}>
            <table className={ds.table.table}>
              <thead>
                <tr>
                  <th className={`${ds.table.th} w-full`}>주사약</th>
                  {['시작할 때 남은 것', '한 포장에 든 수', '산 것', '청구한 것', '남아야 할 것'].map((name) => (
                    <th key={name} className={`${ds.table.th} text-right`}>
                      {name}
                    </th>
                  ))}
                  <th className={ds.table.th}>결과</th>
                </tr>
              </thead>
              <tbody>
                {CLASSES.map(({ cls, label }) => {
                  const drugs = view.drugs.filter((drug) => drug.cls === cls)
                  if (drugs.length === 0) return null
                  return (
                    <Fragment key={cls}>
                      <tr>
                        <th scope="row" colSpan={7} className="border-b border-line bg-canvas px-5 py-1.5 text-left font-medium text-ink-2">
                          {label}
                        </th>
                      </tr>
                      {drugs.map((drug) => (
                        <DrugRow key={drug.key} drug={drug} input={inputOf(drug)} months={base} matched={matched} on={drug === picked} onPick={() => setChosen(drug.key)} onInput={(input) => audit.setInput(drug.key, input)} />
                      ))}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {picked && !unknown && <Monthly drug={picked} input={inputOf(picked)} read={read} base={base} files={view.purchase.months} />}
    </>
  )
}

type RowProps = { drug: AuditDrug; input: DrugInput; months: readonly string[]; matched: boolean; on: boolean; onPick(): void; onInput(input: DrugInput): void }
function DrugRow({ drug, input, months, matched, on, onPick, onInput }: RowProps) {
  const sheet = drugSheet(drug, input, months)
  const unbought = !matched || sheet.bought === 0
  return (
    <tr className={on ? 'bg-accent-soft' : 'hover:bg-canvas'}>
      <td className={ds.table.td}>
        <button type="button" aria-pressed={on} onClick={onPick} className={ds.textButton}>
          {drug.name}
        </button>
      </td>
      <td className={ds.table.tdNum}>
        <NumberInput label={`${drug.name} 시작할 때 남은 것`} value={input.start} empty={DEFAULT.start} ok={(value) => value >= 0} onValue={(start) => onInput({ ...input, start })} />
      </td>
      <td className={ds.table.tdNum}>
        <NumberInput label={`${drug.name} 한 포장에 든 수`} value={input.pack} empty={DEFAULT.pack} ok={(value) => value > 0} onValue={(pack) => onInput({ ...input, pack })} />
      </td>
      <td className={ds.table.tdNum}>{matched ? `${num(sheet.bought)}개` : '-'}</td>
      <td className={ds.table.tdNum}>{num(sheet.claimed)}개</td>
      <td className={`${ds.table.tdNum} ${matched && sheet.over ? 'font-semibold' : ''}`}>{!matched ? '-' : sheet.over ? `${num(-sheet.left)}개 모자람` : `${num(sheet.left)}개`}</td>
      <td className={ds.table.td}>
        {unbought ? <span className={ds.chip.neutral}>산 기록 없음</span> : sheet.over ? <span className={ds.chip.warning}>청구가 더 많음</span> : <span className={ds.chip.positive}>모자라지 않음</span>}
      </td>
    </tr>
  )
}

/** 적는 동안의 글자(빈칸 · '1.')는 여기에만 두고, 셈에는 알맞은 수만 넘긴다 */
function NumberInput({ label, value, empty, ok, onValue }: { label: string; value: number; empty: number; ok(value: number): boolean; onValue(value: number): void }) {
  const [text, setText] = useState(String(value))
  return (
    <input
      type="number"
      min={0}
      step="any"
      aria-label={label}
      className="h-8 w-20 rounded-control border border-line-strong bg-surface px-2 text-right text-small text-ink tabular-nums focus-visible:border-accent focus-visible:ring-1 focus-visible:ring-accent focus-visible:outline-hidden"
      value={text}
      onChange={(event) => {
        setText(event.target.value)
        const next = Number(event.target.value)
        onValue(event.target.value !== '' && Number.isFinite(next) && ok(next) ? next : empty)
      }}
      // 못 쓰는 값을 두고 떠나면 실제로 셈한 수로 되돌려 보인다
      onBlur={() => setText(String(value))}
    />
  )
}

/** 고른 약의 달마다 수. 합은 위 표와 같은 달만 더한다 */
function Monthly({ drug, input, read, base, files }: { drug: AuditDrug; input: DrugInput; read: readonly string[]; base: readonly string[]; files: readonly string[] }) {
  const title = `${drug.name}, 달마다`
  const total = drugSheet(drug, input, base)
  const years = new Set(read.map((month) => month.slice(0, 4))).size > 1
  return (
    <section aria-label={title} className={ds.panel}>
      <div className="flex flex-col gap-1 px-5 py-4 text-body text-muted">
        <h2 className={ds.panelTitle}>{title}</h2>
        <p>한 병을 여러 분에게 나눠 쓰고 사람마다 한 병씩 청구하면 청구한 것이 더 많게 나와요. 실제로 쓴 양으로 청구했는지 확인하세요.</p>
        {base.length < read.length && <p className="text-small">합은 견준 달만 더했어요.</p>}
      </div>
      <div className={`${ds.table.wrap} border-t border-line`}>
        <table aria-label={title} className={ds.table.table}>
          <thead>
            <tr>
              <th className={ds.table.th}>
                <span className="sr-only">갈래</span>
              </th>
              {read.map((month) => (
                <th key={month} className={`${ds.table.th} text-right`}>
                  {years ? `${month.slice(2, 4)}년 ` : ''}
                  {Number(month.slice(5))}월
                </th>
              ))}
              <th className={`${ds.table.th} text-right`}>합</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row" className={`${ds.table.td} text-left font-medium`}>
                산 것
              </th>
              {read.map((month) => (
                <td key={month} className={ds.table.tdNum}>
                  {files.includes(month) ? num(drugSheet(drug, input, [month]).bought) : <span className="text-muted">없음</span>}
                </td>
              ))}
              <td className={`${ds.table.tdNum} font-semibold`}>{files.length > 0 ? num(total.bought) : '-'}</td>
            </tr>
            <tr>
              <th scope="row" className={`${ds.table.td} border-b-0 text-left font-medium`}>
                청구한 것
              </th>
              {read.map((month) => (
                <td key={month} className={ds.table.tdNum}>
                  {num(drugSheet(drug, input, [month]).claimed)}
                </td>
              ))}
              <td className={`${ds.table.tdNum} font-semibold`}>{num(total.claimed)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  )
}
