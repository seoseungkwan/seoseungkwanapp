'use client'

import { useState, type ReactNode } from 'react'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { addMonths, monthOf } from '@/lib/analytics/dates'
import { ownSentence } from '@/lib/audit/own'
import type { AuditGroup, AuditView } from '@/types/audit'
import type { OwnItem } from '@/types/auditOwn'
import { AuditRows } from '../rows/AuditRows'
import { SaveAlert } from './DocsTab'
import { monthText } from './months'
import { OwnItemDialog } from './OwnItemDialog'
import { OwnPart } from './OwnPart'
import { summaryOf, titleOf, wrongOf } from './report'
import { ReportDialog } from './ReportDialog'
import { ExcelProblem, ScanBar } from './ScanBar'
import type { RiskTabProps } from './useAudit'
import { useOwnList, type OwnList } from './useOwn'

// '위험한 곳' 칸(specs/audit-ready REQ-15303, 시안 docs/mockups/audit-ready start · check). 맨 위는 원장이 더한 항목이다(specs/audit-own, 시안 docs/mockups/audit-own). 건수는 위반 판정이 아니라 확인할 것이다

const STEPS = ['정부 자율점검에서 실제로 걸렸던 항목부터 찾아요.', "걸린 환자를 보고 '문제 없음'인지 '잘못 청구'인지 골라요.", '잘못 청구한 것은 자진신고서로 만들 수 있어요.']
const FILM = '필름값과 영상 저장비를 같이 청구'
const count = (value: number) => `${value.toLocaleString('ko-KR')}건`
const isWebLink = (url: string | undefined): url is string => url !== undefined && /^https?:\/\//.test(url)

type Mine = OwnList<OwnItem> & {
  /** 아직 못 읽었거나 다른 의원을 보는 중 */
  off: boolean
  open(item: OwnItem | null): void
  drop(item: OwnItem): void
}

export function RiskTab({ audit, own, rule, onRule }: RiskTabProps) {
  const { view } = audit
  const items = useOwnList(own, 'items')
  /** 열린 창. item이 null이면 새로 더한다 */
  const [editing, setEditing] = useState<{ item: OwnItem | null } | null>(null)
  const mine: Mine = {
    ...items,
    off: audit.readOnly || own.value === null,
    open: (item) => setEditing({ item }),
    drop: (item) => {
      items.remove(item)
      onRule(null)
    },
  }
  const part = (note: string, children?: ReactNode) => (
    <OwnPart count={mine.list.length} off={mine.off} removed={mine.removed} note={own.value ? note : ''} onAdd={() => mine.open(null)} onRestore={mine.restore}>
      {children}
    </OwnPart>
  )
  return (
    <div className="flex flex-col gap-4">
      <SaveAlert code={own.code} loaded={own.value !== null} retry={own.retry} />
      <ScanBar audit={audit} steps={STEPS} />
      {view ? (
        <Result audit={audit} view={view} rule={rule} onRule={onRule} mine={mine} part={part} />
      ) : (
        <div className={`${ds.panel} pb-3`}>
          {part(
            mine.list.length > 0 ? '살펴볼 때 함께 찾아요.' : '꼭 보고 싶은 것이 있으면 더해 두세요. 살펴볼 때 함께 찾아요.',
            mine.list.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-5 py-2">
                <span className="text-body font-medium text-ink">{item.name}</span>
                <OwnButtons item={item} mine={mine} named />
              </li>
            )),
          )}
        </div>
      )}
      {editing && (
        <OwnItemDialog
          item={editing.item}
          rxNames={audit.rxNames}
          onClose={() => setEditing(null)}
          onSave={(next) => {
            mine.put(editing.item, next)
            setEditing(null)
            onRule(next.id)
          }}
        />
      )}
    </div>
  )
}

/** named: 한 화면에 여러 줄이면 단추마다 어느 항목인지 읽어 준다 */
const OwnButtons = ({ item, mine, named = false }: { item: OwnItem; mine: Mine; named?: boolean }) => (
  <div className="flex shrink-0 gap-2">
    <button type="button" aria-label={named ? `${item.name} 고치기` : undefined} className={ds.button.secondarySmall} disabled={mine.off} onClick={() => mine.open(item)}>
      고치기
    </button>
    <button type="button" aria-label={named ? `${item.name} 빼기` : undefined} className={ds.button.secondarySmall} disabled={mine.off} onClick={() => mine.drop(item)}>
      빼기
    </button>
  </div>
)

const doneMonths = (view: AuditView) => view.months.filter(({ state }) => state === 'done').map(({ month }) => month)
/** 더한 항목의 건수. 막 더해서 아직 답에 없으면 읽은 달 모두를 못 본 것이다 */
const groupOf = (view: AuditView, item: OwnItem): AuditGroup => {
  const found = view.groups.find(({ ruleId }) => ruleId === item.id) ?? { ruleId: item.id, basis: [], grade: '확인필요' as const, kind: 'own' as const, total: 0, months: {}, last: '', rows: [], unseen: doneMonths(view) }
  return { ...found, title: item.name, message: item.memo }
}
/** 이 항목으로는 한 달도 안 살펴봤다 */
const isWaiting = ({ unseen }: AuditGroup, view: AuditView) => unseen !== undefined && unseen.length > 0 && unseen.length === doneMonths(view).length

function Result({ audit, view, rule, onRule, mine, part }: Omit<RiskTabProps, 'own'> & { view: AuditView; mine: Mine; part(note: string, children?: ReactNode): ReactNode }) {
  const { marks, today } = audit
  const [writing, setWriting] = useState(false)
  const [opened, setOpened] = useState(false)
  const many = (kind: AuditGroup['kind']) => view.groups.filter((group) => group.kind === kind && group.total > 0).sort((a, b) => b.total - a.total)
  const self = many('self')
  const rules = many('rule')
  const cases = many('case')
  const blank = view.groups.find((group) => group.kind === 'blank')
  const own = mine.list.map((item) => groupOf(view, item))
  const picked =
    [...own, ...view.groups.filter((group) => group.kind !== 'own')].find((group) => group.ruleId === rule) ??
    own.find((group) => group.total > 0) ??
    own.find((group) => isWaiting(group, view)) ??
    self[0] ??
    many('blank')[0] ??
    cases[0] ??
    rules[0] ??
    own[0]
  const pickedItem = mine.list.find(({ id }) => id === picked?.ruleId)
  // 사례 칸에서 접힌 묶음 안의 규칙을 열었으면 펼친다
  const [shown, setShown] = useState<string | null>(null)
  if (rule !== shown) {
    setShown(rule)
    if (picked?.kind === 'rule') setOpened(true)
  }
  const wrong = wrongOf(view, marks).length
  const summary = summaryOf(view, today)
  const zero = summary.unknown ? [] : view.groups.filter((group) => group.kind === 'self' && group.total === 0)
  const item = (group: AuditGroup) => <Item key={group.ruleId} group={group} on={group === picked} today={today} unknown={summary.unknown} waiting={isWaiting(group, view)} onPick={onRule} />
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
      <div className={`${ds.panel} grid grid-cols-12 not-print:max-md:grid-cols-1`}>
        <div className="col-span-4 min-w-0 border-r not-print:max-md:col-span-1 not-print:max-md:border-r-0 border-line pb-3">
          {part(own.length > 0 ? '' : '더 보고 싶은 것을 직접 더할 수 있어요.', own.length > 0 ? own.map(item) : undefined)}
          <Part title="자율점검에서 걸렸던 항목">
            {self.map(item)}
            {zero.map((group) => (
              <Fixed key={group.ruleId} title={titleOf(group)} value="없음" />
            ))}
            <Fixed title={FILM} value="직접 확인" note="이 항목은 저절로 못 찾아요. 필름값을 청구한 명세서를 직접 봐 주세요." />
          </Part>
          {blank && !(summary.unknown && blank.total === 0) && <Part title="차트 확인">{blank.total > 0 ? item(blank) : <Fixed title={blank.title} value="없음" />}</Part>}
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
        <div className="col-span-8 not-print:max-md:col-span-1 flex min-w-0 flex-col">
          {picked ? <Detail key={picked.ruleId} group={picked} view={view} audit={audit} item={pickedItem} unknown={summary.unknown} actions={pickedItem && <OwnButtons item={pickedItem} mine={mine} />} /> : <p className="flex-1 px-5 py-4 text-body text-ink-2">{summary.unknown ? '위의 못 읽은 달을 다시 살펴봐 주세요.' : '살펴본 달에서는 걸린 진료를 찾지 못했어요.'}</p>}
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

function Item({ group, on, today, unknown, waiting, onPick }: { group: AuditGroup; on: boolean; today: string; unknown: boolean; waiting: boolean; onPick(ruleId: string): void }) {
  const { last, total, unseen = [] } = group
  const still = last >= addMonths(monthOf(today), -1)
  const note = waiting ? '다시 살펴보면 건수가 나와요' : unseen.length > 0 ? `${unseen.length}달은 아직 이 항목으로 못 봤어요` : null
  return (
    <li>
      <button type="button" aria-pressed={on} onClick={() => onPick(group.ruleId)} className={`${ROW} cursor-pointer transition ${on ? 'bg-accent-soft' : 'hover:bg-canvas'}`}>
        <span className={`text-body text-ink ${on ? 'font-semibold' : 'font-medium'}`}>{titleOf(group)}</span>
        {total > 0 ? <span className={COUNT}>{count(total)}</span> : <span className="text-small text-muted">{waiting || unknown ? '-' : '없음'}</span>}
        {note ? <span className={NOTE}>{note}</span> : last && <span className={still ? 'col-span-2 text-small font-medium text-warning' : NOTE}>{still ? `${monthText(last)}에도 있어요` : `${monthText(last)}이 마지막`}</span>}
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

/** item: 원장이 더한 항목이면 그 조건 */
function Detail({ group, view, audit, item, unknown, actions }: { group: AuditGroup; view: AuditView; audit: RiskTabProps['audit']; item: OwnItem | undefined; unknown: boolean; actions: ReactNode }) {
  const waiting = isWaiting(group, view)
  const unseen = group.unseen?.length ?? 0
  const more = audit.left.length > 0 // 안 읽은 달이 있으면 위의 단추는 [이어서 살펴보기]다
  return (
    <section aria-label="고른 항목" className="flex-1">
      <div className="flex flex-col gap-3 px-5 py-4">
        <div className="flex items-start justify-between gap-4">
          <h2 className={ds.panelTitle}>{titleOf(group)}</h2>
          {actions}
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-body">
          {item && <dt className="text-muted">찾는 것</dt>}
          {item && <dd className="text-ink-2">{ownSentence(item)}</dd>}
          {group.message && <dt className="text-muted">{item ? '내 메모' : '고치는 법'}</dt>}
          {group.message && <dd className="whitespace-pre-line text-ink-2">{group.message}</dd>}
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
        {group.ruleId === 'VF-01' && <p className="text-small text-muted">차트 글이 없는 날은 세지 못해 실제보다 적게 나와요. 그런 날은 &apos;차트 확인&apos;에서 봐 주세요.</p>}
        {waiting && <p className="text-body text-ink-2">아직 이 항목으로 살펴보지 않았어요. 위의 [{more ? '이어서' : '다시'} 살펴보기]를 누르면 건수와 환자가 나와요.</p>}
        {!waiting && unseen > 0 && <p className="text-small text-warning">{unseen}달은 이 항목 없이 살펴봤어요. {more ? '위의 [이어서 살펴보기]를 누르면 남은 달과 함께 채워져요.' : '위의 [다시 살펴보기]를 누르면 채워져요.'}</p>}
        {item?.kind === 'dx' && unseen > 0 && <p className="text-small text-muted">비트에서 상병이 하나도 오지 않은 달은 다시 살펴봐도 채워지지 않아요.</p>}
        {item && !waiting && group.total === 0 && <p className="text-body text-ink-2">{unknown ? '위의 못 읽은 달을 다시 살펴봐 주세요.' : '살펴본 달에서는 찾지 못했어요.'}</p>}
        {!waiting && !unknown && <MonthBars group={group} view={view} />}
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
