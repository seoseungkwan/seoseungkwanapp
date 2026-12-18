'use client'

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ds } from '@/components/ui/classes'
import type { ClaimVisitView } from '@/types/precheck'
import { HiddenRules } from './HiddenRules'
import { useSplitKeys } from './memo/useSplitKeys'
import { pickGroups, searchVisits, visitsByFilter, type RuleGroup, type VisitFilter } from './resultFilter'
import { RulePicker } from './RulePicker'
import { GRADE_LABEL, GRADES } from './rows/grade'
import { VisitDetail, type VisitOwnDx } from './rows/VisitDetail'
import { VisitRows } from './rows/VisitRows'
import type { RuleHide } from './useRuleHide'

// 2단계 점검 결과(AC-013.3, 목업 화면 3): 거르기 → 왼쪽 환자 목록 · 오른쪽 환자 자세히.
// 등급·찾기는 이 화면 메모리에만 있고, 안 보는 규칙은 의원 설정에 남는다(useRuleHide, specs/claim-easy). [다음: 메모 확인]은 ClaimScreen, 메모 초안은 오른쪽 칸(rows/VisitDetail)이고 목업의 '나중에 확인'은 그리지 않는다

const PAGE = 8
const pill = `${ds.button.secondarySmall} aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent-strong`

const FILTERS: { key: VisitFilter; label: string }[] = [
  { key: 'warned', label: '경고 있는 환자' },
  ...GRADES.map((grade) => ({ key: grade, label: GRADE_LABEL[grade] })),
  { key: 'dx', label: '추천 상병 확인' },
  { key: 'clean', label: '경고 없음' },
]

export function ResultStep({
  visits,
  groups,
  hasDx,
  hide,
  onOpenMemo,
  own,
  notice,
}: {
  visits: readonly ClaimVisitView[]
  groups: readonly RuleGroup[]
  hasDx: boolean
  hide: RuleHide
  onOpenMemo?: (visitKey: string) => void
  own?: VisitOwnDx
  /** 환자 자세히 위에 둘 상자 */
  notice?: ReactNode
}) {
  const [filter, setFilter] = useState<VisitFilter>('warned')
  // [이것만]으로 잠깐 보는 규칙(저장하지 않음). 'all' = 새로 나온 규칙까지 모두
  const [briefPick, setBrief] = useState<ReadonlySet<string> | 'all' | null>(null)
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const [selected, setSelected] = useState<string | null>(null)

  const titles = useMemo(() => new Map(groups.map((group) => [group.ruleId, group.title])), [groups])
  const options = useMemo(() => pickGroups(groups, visits), [groups, visits])
  // 잠깐 보던 규칙이 다시 점검으로 모두 사라지면 잠깐 보기를 아주 푼다(경고가 없는 것처럼 보이지 않게, 다음에 저절로 되살아나지 않게)
  const gone = briefPick instanceof Set && briefPick.size > 0 && !options.some(({ ruleId }) => briefPick.has(ruleId))
  if (gone) setBrief(null)
  const brief = gone ? null : briefPick
  const active = useMemo(() => {
    const kept = options.filter(({ ruleId }) => (brief === null ? !hide.hidden.includes(ruleId) : brief === 'all' || brief.has(ruleId)))
    return kept.length === options.length ? null : new Set(kept.map(({ ruleId }) => ruleId))
  }, [options, brief, hide.hidden])
  const rows = useMemo(() => visitsByFilter(visits, active), [visits, active])
  const everyone = useMemo(() => visitsByFilter(visits, null), [visits])
  const filtered = useMemo(() => searchVisits(rows[filter], query), [rows, filter, query])
  function chooseRules(next: ReadonlySet<string> | null) {
    setLimit(PAGE)
    // 잠깐 보는 동안 고친 것은 저장한 목록을 건드리지 않는다([전체 선택]도 잠깐 모두 보기다)
    if (brief !== null) return setBrief(next && next.size < options.length ? next : 'all')
    // 이번에 켜고 끈 것만 보낸다: 다른 컴퓨터가 그사이 켜고 끈 것 · 이번 결과에 없는 번호는 그대로 남는다
    const ids = options.map(({ ruleId }) => ruleId)
    const was = (id: string) => !active || active.has(id)
    const will = (id: string) => !next || next.has(id)
    const on = ids.filter((id) => will(id) && !was(id))
    const off = ids.filter((id) => !will(id) && was(id))
    hide.change((now) => [...now.filter((id) => !on.includes(id) && !off.includes(id)), ...off])
  }
  function hideRule(ruleId: string) {
    setLimit(PAGE)
    setBrief(null)
    hide.change((now) => [...now.filter((id) => id !== ruleId), ruleId])
  }
  function showRules(ids: readonly string[]) {
    setLimit(PAGE)
    hide.change((now) => now.filter((id) => !ids.includes(id)))
  }
  function showBriefly(next: ReadonlySet<string> | null) {
    setLimit(PAGE)
    setBrief(next)
  }
  const shown = filtered.slice(0, limit)
  const covered = brief === null && !query.trim() ? everyone[filter].length - rows[filter].length : 0
  const emptyText =
    brief instanceof Set && brief.size === 0 && filter !== 'clean' && filter !== 'dx'
      ? '표시할 규칙을 선택해 주세요.'
      : covered > 0
        ? `안 보는 규칙에 가려진 환자가 ${covered}명 있어요.`
        : '조건에 맞는 환자가 없어요.'
  const current = shown.find((visit) => visit.key === selected) ?? shown[0] ?? null

  // ↑↓로 거른 목록의 앞뒤 환자를 고른다(AC-15305). 보이는 끝을 넘으면 다음 8명을 더 보이고, 키로 옮겼을 때만 그 줄이 보이게 움직인다(처음 열 때 화면이 튀지 않게)
  const table = useRef<HTMLTableElement>(null)
  const follow = useRef(false)
  function move(step: 1 | -1) {
    if (!current) return
    const at = filtered.findIndex((visit) => visit.key === current.key) + step
    const next = filtered[at]
    if (!next) return
    if (at >= limit) setLimit(limit + PAGE)
    follow.current = true
    setSelected(next.key)
  }
  // 자세히에서 필요 상병 칸을 쓰는 중 · 규칙 목록 · 계정 메뉴 · 알림 창이 열려 있으면 키를 그쪽에 둔다(옮기면 쓰던 칸이 사라진다, AC-15305.3)
  const side = useRef<HTMLDivElement>(null)
  const filters = useRef<HTMLDivElement>(null)
  useSplitKeys({
    enabled: filtered.length > 0,
    onMove: move,
    own: 'form, input[type="radio"], [role="menu"], [role="dialog"]',
    held: () => Boolean(side.current?.querySelector('form') || filters.current?.querySelector('[aria-expanded="true"]') || document.querySelector('[aria-modal="true"], [role="menu"]')),
  })
  const currentKey = current?.key
  useEffect(() => {
    if (!follow.current) return
    follow.current = false
    table.current?.querySelector('button[aria-pressed="true"]')?.closest('tr')?.scrollIntoView?.({ block: 'nearest' })
  }, [currentKey])

  if (visits.length === 0) return <p className="text-small text-muted">이 기간에 진료가 없어요.</p>

  return (
    <>
      <div ref={filters} className="flex flex-col gap-2">
        <div role="group" aria-label="환자 거르기" className="flex flex-wrap items-center gap-2">
          {FILTERS.map(({ key, label }) => (
            <button
              key={key}
              type="button"
              className={pill}
              aria-pressed={filter === key}
              onClick={() => {
                setFilter(key)
                setLimit(PAGE)
              }}
            >
              {label} <b className="font-semibold">{rows[key].length}</b>
            </button>
          ))}
        </div>
        {brief === null && <HiddenRules groups={options.filter(({ ruleId }) => hide.hidden.includes(ruleId))} onShow={showRules} />}
        {hide.failed && (
          <p role="alert" className={ds.fieldError}>
            저장하지 못했어요. 이 화면에서만 바뀌었어요.
          </p>
        )}
        <div className="grid gap-2 md:grid-cols-2">
          <RulePicker groups={options} selected={active} brief={brief !== null} onChange={chooseRules} onBrief={showBriefly} />
          <input
            aria-label="환자 찾기"
            className={ds.input}
            placeholder="이름이나 차트번호로 찾기"
            autoComplete="off"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setLimit(PAGE)
            }}
          />
        </div>
      </div>
      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section className={`${ds.panel} flex flex-col gap-2`}>
          <div className={ds.panelHead}>
            <h2 className={ds.panelTitle}>환자</h2>
            <span className={ds.count} aria-live="polite">{filtered.length === 0 ? '0명' : `1–${shown.length} / ${filtered.length}명`}</span>
          </div>
          <div className={ds.table.wrap}>
            <table ref={table} aria-label="환자" className={ds.table.table}>
              <thead>
                <tr>
                  <th className={ds.table.th}>진료일</th>
                  <th className={ds.table.th}>차트번호</th>
                  <th className={ds.table.th}>환자</th>
                  <th className={ds.table.th}>경고</th>
                  <th className={ds.table.th}>추천 상병</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={5} className={ds.table.emptyRow}>
                      {emptyText}
                    </td>
                  </tr>
                ) : (
                  <VisitRows visits={shown} selected={current?.key ?? null} onSelect={setSelected} />
                )}
              </tbody>
            </table>
          </div>
          {shown.length < filtered.length && (
            <div className="border-t border-line px-5 py-3 max-md:px-4">
              <button type="button" className={ds.textButton} onClick={() => setLimit(limit + PAGE)}>
                다음 {PAGE}명
              </button>
            </div>
          )}
        </section>
        {(notice || current) && (
          <div ref={side} className="flex min-w-0 flex-col gap-3">
            {notice}
            {current && (
              <section className={ds.panel}>
                <div className={ds.panelBody}>
                  <VisitDetail key={current.key} visit={current} hiddenCount={current.hiddenCount} titles={titles} hasDx={hasDx} onOpenMemo={onOpenMemo} onHide={hideRule} own={own} />
                </div>
              </section>
            )}
          </div>
        )}
      </div>
    </>
  )
}
