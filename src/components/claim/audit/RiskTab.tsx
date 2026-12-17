'use client'

import { useState, type ReactNode } from 'react'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { addMonths, monthOf } from '@/lib/analytics/dates'
import type { AuditGroup, AuditView } from '@/types/audit'
import { AuditRows } from '../rows/AuditRows'
import { monthText } from './months'
import { summaryOf, titleOf, wrongOf } from './report'
import { ReportDialog } from './ReportDialog'
import { ExcelProblem, ScanBar } from './ScanBar'
import type { RiskTabProps } from './useAudit'

// '위험한 곳' 칸(specs/audit-ready REQ-15303, 시안 docs/mockups/audit-ready start · check). 건수는 위반 판정이 아니라 확인할 것이다

const STEPS = ['정부 자율점검에서 실제로 걸렸던 항목부터 찾아요.', "걸린 환자를 보고 '문제 없음'인지 '잘못 청구'인지 골라요.", '잘못 청구한 것은 자진신고서로 만들 수 있어요.']
const FILM = '필름값과 영상 저장비를 같이 청구'
const count = (value: number) => `${value.toLocaleString('ko-KR')}건`
const isWebLink = (url: string | undefined): url is string => url !== undefined && /^https?:\/\//.test(url)

export function RiskTab({ audit, rule, onRule }: RiskTabProps) {
  const { view } = audit
  return (
    <div className="flex flex-col gap-4">
      <ScanBar audit={audit} steps={STEPS} />
      {view && <Result audit={audit} view={view} rule={rule} onRule={onRule} />}
    </div>
  )
}

function Result({ audit, view, rule, onRule }: RiskTabProps & { view: AuditView }) {
  const { marks, today } = audit
  const [writing, setWriting] = useState(false)
  const [opened, setOpened] = useState(false)
  const many = (kind: AuditGroup['kind']) => view.groups.filter((group) => group.kind === kind && group.total > 0).sort((a, b) => b.total - a.total)
  const self = many('self')
  const rules = many('rule')
  const cases = many('case')
  const picked = view.groups.find((group) => group.ruleId === rule) ?? self[0] ?? cases[0] ?? rules[0]
  // 사례 칸에서 접힌 묶음 안의 규칙을 열었으면 펼친다
  const [shown, setShown] = useState<string | null>(null)
  if (rule !== shown) {
    setShown(rule)
    if (picked?.kind === 'rule') setOpened(true)
  }
  const wrong = wrongOf(view, marks).length
  const summary = summaryOf(view, today)
  const zero = summary.unknown ? [] : view.groups.filter((group) => group.kind === 'self' && group.total === 0)
  const item = (group: AuditGroup) => <Item key={group.ruleId} group={group} on={group === picked} today={today} onPick={onRule} />
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-12 gap-y-3 border-t border-line pt-4">
        <div className="flex flex-col gap-1 text-body text-ink-2">
          <p className="text-subtitle font-semibold text-ink">{summary.head}</p>
          {summary.recent && <p>{summary.recent}</p>}
          {summary.missed && <p className="font-medium text-warning">{summary.missed}</p>}
          <p className="text-small text-muted">건수는 위반 판정이 아니라 확인할 것이에요. 여기 안 나왔어도 차트와 명세서를 직접 확인해 주세요.</p>
        </div>
        <dl className="flex gap-8">
          <Total label="자율점검 항목에 걸린 수" value={summary.unknown ? null : summary.total} />
          <Total label="한 달 평균" value={summary.unknown ? null : summary.average} />
        </dl>
      </div>
      {audit.excelCode && <ExcelProblem code={audit.excelCode} />}
      <div className={`${ds.panel} grid grid-cols-12`}>
        <div className="col-span-4 min-w-0 border-r border-line pb-3">
          <Part title="자율점검에서 걸렸던 항목">
            {self.map(item)}
            {zero.map((group) => (
              <Fixed key={group.ruleId} title={titleOf(group)} value="없음" />
            ))}
            <Fixed title={FILM} value="직접 확인" note="이 항목은 저절로 못 찾아요. 필름값을 청구한 명세서를 직접 봐 주세요." />
          </Part>
          {rules.length > 0 && (
            <section aria-label="그 밖의 점검 규칙">
              <button type="button" aria-expanded={opened} onClick={() => setOpened(!opened)} className={`${ROW} mt-3 cursor-pointer border-t border-line transition hover:bg-canvas`}>
                <span className="flex items-center gap-1 text-small font-semibold text-ink-2">
                  <Icon name="chev" size={12} className={`shrink-0 ${opened ? 'rotate-180' : ''}`} />
                  그 밖의 점검 규칙 {rules.length}가지
                </span>
                <span className={COUNT}>{count(rules.reduce((sum, group) => sum + group.total, 0))}</span>
                <span className={NOTE}>{opened ? '눌러서 접기' : '눌러서 펼치기'}</span>
              </button>
              {opened && <ul className="list-none">{rules.map(item)}</ul>}
            </section>
          )}
          {cases.length > 0 && (
            <Part title="실사 사례와 이어진 규칙" note="우리 의원 설정에서 꺼 두었거나 등급이 낮은 줄이에요.">
              {cases.map(item)}
            </Part>
          )}
        </div>
        <div className="col-span-8 flex min-w-0 flex-col">
          {picked ? <Detail key={picked.ruleId} group={picked} view={view} audit={audit} /> : <p className="flex-1 px-5 py-4 text-body text-ink-2">{summary.unknown ? '위의 못 읽은 달을 다시 살펴봐 주세요.' : '살펴본 달에서는 걸린 진료를 찾지 못했어요.'}</p>}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-3">
            <div className="flex min-w-0 flex-col gap-0.5 text-small">
              <p className="text-muted">&apos;잘못 청구&apos;로 고른 {count(wrong)}</p>
              {audit.dropped > 0 && <p className="text-warning">다시 살펴보니 걸리지 않아서 &apos;잘못 청구&apos; 표시 {count(audit.dropped)}을 뺐어요. 이미 청구한 것이면 명세서를 직접 확인해 주세요.</p>}
            </div>
            <div className="flex gap-2">
              <button type="button" className={ds.button.secondary} disabled={audit.saving || summary.unknown} onClick={() => audit.excel('risk')}>
                엑셀 받기
              </button>
              <button type="button" className={ds.button.primary} disabled={wrong === 0 || audit.scan !== null} onClick={() => setWriting(true)}>
                자진신고서 만들기
              </button>
            </div>
          </div>
        </div>
      </div>
      {writing && <ReportDialog view={view} marks={marks} saving={audit.saving} excelCode={audit.excelCode} onExcel={() => audit.excel('wrong')} onClose={() => setWriting(false)} />}
    </>
  )
}

const Total = ({ label, value }: { label: string; value: number | null }) => (
  <div>
    <dt className="text-small text-muted">{label}</dt>
    <dd className="text-title font-semibold text-ink tabular-nums">{value === null ? '-' : count(value)}</dd>
  </div>
)

/** 왼쪽 목록 한 줄: 이름과 건수, 그 밑에 덧글 */
const ROW = 'grid w-full grid-cols-[1fr_auto] items-baseline gap-x-3 gap-y-0.5 px-5 py-3 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'
const COUNT = 'text-body font-semibold text-ink tabular-nums'
const NOTE = 'col-span-2 text-small text-muted'

function Part({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <h2 className="px-5 pt-4 text-small font-semibold text-ink-2">{title}</h2>
      {note && <p className="px-5 pt-0.5 text-small text-muted">{note}</p>}
      <ul className="list-none mt-1">{children}</ul>
    </section>
  )
}

function Item({ group, on, today, onPick }: { group: AuditGroup; on: boolean; today: string; onPick(ruleId: string): void }) {
  const { last } = group
  const still = last >= addMonths(monthOf(today), -1)
  return (
    <li>
      <button type="button" aria-pressed={on} onClick={() => onPick(group.ruleId)} className={`${ROW} cursor-pointer transition ${on ? 'bg-accent-soft' : 'hover:bg-canvas'}`}>
        <span className={`text-body text-ink ${on ? 'font-semibold' : 'font-medium'}`}>{titleOf(group)}</span>
        <span className={COUNT}>{count(group.total)}</span>
        {last && <span className={still ? 'col-span-2 text-small font-medium text-warning' : NOTE}>{still ? `${monthText(last)}에도 있어요` : `${monthText(last)}이 마지막`}</span>}
      </button>
    </li>
  )
}

const Fixed = ({ title, value, note }: { title: string; value: string; note?: string }) => (
  <li className={ROW}>
    <span className="text-body text-ink-2">{title}</span>
    <span className="text-small text-muted">{value}</span>
    {note && <span className={NOTE}>{note}</span>}
  </li>
)

function Detail({ group, view, audit }: { group: AuditGroup; view: AuditView; audit: RiskTabProps['audit'] }) {
  return (
    <section aria-label="고른 항목" className="flex-1">
      <div className="flex flex-col gap-3 px-5 py-4">
        <h2 className={ds.panelTitle}>{titleOf(group)}</h2>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-body">
          <dt className="text-muted">고치는 법</dt>
          <dd className="text-ink-2">{group.message}</dd>
          {group.basis.length > 0 && <dt className="text-muted">근거</dt>}
          {group.basis.map((basis) => (
            <dd key={`${basis.doc}|${basis.number}`} className="col-start-2 flex flex-wrap gap-x-2 text-ink-2">
              <span>
                {[basis.doc, basis.number].filter(Boolean).join(' · ')}
                {basis.effective ? ` (${basis.effective})` : ''}
              </span>
              {isWebLink(basis.url) && (
                <a href={basis.url} target="_blank" rel="noreferrer noopener" className={`rounded-control font-medium text-accent underline-offset-3 hover:underline ${ds.focusRing}`}>
                  원문 열기
                </a>
              )}
            </dd>
          ))}
        </dl>
        {group.ruleId === 'VF-01' && <p className="text-small text-muted">차트 글이 없는 날은 세지 못해 실제보다 적게 나와요.</p>}
        <MonthBars group={group} view={view} />
      </div>
      {group.rows.length > 0 && (
        <div className="border-t border-line">
          <AuditRows group={group} marks={audit.marks} onMark={audit.mark} />
        </div>
      )}
    </section>
  )
}

/** 달마다 걸린 수: 옛 달부터. 1년이 넘으면 한 줄에 12달씩 */
function MonthBars({ group, view }: { group: AuditGroup; view: AuditView }) {
  const months = view.months.filter(({ state }) => state !== 'failed').map(({ month }) => month).sort()
  const top = Math.max(1, ...Object.values(group.months))
  const long = months.length > 12
  return (
    <ul aria-label="달마다 걸린 수" className="grid list-none grid-cols-12 items-end gap-2 text-center text-caption text-muted tabular-nums">
      {months.map((month) => {
        const value = group.months[month] ?? 0
        return (
          <li key={month} className="flex flex-col-reverse items-center gap-0.5">
            <span className="whitespace-nowrap">{long ? `${month.slice(2, 4)}.${Number(month.slice(5))}월` : `${Number(month.slice(5))}월`}</span>
            <span aria-hidden="true" className={`w-full ${value > 0 ? 'bg-accent' : 'bg-line-strong'}`} style={{ height: value > 0 ? Math.max(4, Math.round((value / top) * 48)) : 1 }} />
            <span className={value > 0 ? 'text-ink-2' : 'sr-only'}>{count(value)}</span>
          </li>
        )
      })}
    </ul>
  )
}
