'use client'

import { useMemo, useState } from 'react'
import { ds } from '@/components/ui/classes'
import type { ClaimVisitView } from '@/types/precheck'
import { pickGroups, searchVisits, visitsByFilter, type RuleGroup, type VisitFilter } from './resultFilter'
import { readHiddenRules, writeHiddenRules } from './ruleHide'
import { RulePicker } from './RulePicker'
import { GRADE_LABEL, GRADES } from './rows/grade'
import { VisitDetail, type VisitOwnDx } from './rows/VisitDetail'
import { VisitRows } from './rows/VisitRows'

// 2단계 점검 결과(AC-013.3, 목업 화면 3): 거르기 → 왼쪽 환자 목록 · 오른쪽 환자 자세히.
// 등급·찾기는 이 화면 메모리에만 있고, 끈 규칙은 이 컴퓨터가 기억한다(ruleHide.ts). [다음: 메모 확인]은 ClaimScreen, 메모 초안은 오른쪽 칸(rows/VisitDetail)이고 목업의 '나중에 확인'은 그리지 않는다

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
  onOpenMemo,
  own,
}: {
  visits: readonly ClaimVisitView[]
  groups: readonly RuleGroup[]
  hasDx: boolean
  onOpenMemo?: (visitKey: string) => void
  own?: VisitOwnDx
}) {
  const [filter, setFilter] = useState<VisitFilter>('warned')
  // 끈 규칙(기억함). 이번 결과에 없는 번호도 지우지 않는다
  const [hidden, setHidden] = useState<readonly string[]>(readHiddenRules)
  // [이것만]으로 잠깐 보는 규칙(기억하지 않음)
  const [brief, setBrief] = useState<ReadonlySet<string> | null>(null)
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const [selected, setSelected] = useState<string | null>(null)

  const titles = useMemo(() => new Map(groups.map((group) => [group.ruleId, group.title])), [groups])
  const options = useMemo(() => pickGroups(groups, visits), [groups, visits])
  // 잠깐 보던 규칙이 다시 점검으로 모두 사라지면 잠깐 보기를 푼다(경고가 없는 것처럼 보이지 않게)
  const briefOn = brief !== null && (brief.size === 0 || options.some(({ ruleId }) => brief.has(ruleId)))
  const active = useMemo(() => {
    const kept = options.filter(({ ruleId }) => (briefOn && brief ? brief.has(ruleId) : !hidden.includes(ruleId)))
    return kept.length === options.length ? null : new Set(kept.map(({ ruleId }) => ruleId))
  }, [options, brief, briefOn, hidden])
  const rows = useMemo(() => visitsByFilter(visits, active), [visits, active])
  const filtered = useMemo(() => searchVisits(rows[filter], query), [rows, filter, query])
  function chooseRules(next: ReadonlySet<string> | null) {
    setLimit(PAGE)
    // 잠깐 보는 동안 고친 것은 기억한 목록을 건드리지 않는다([전체 선택]도 잠깐 모두 보기다)
    if (briefOn) return setBrief(next ?? new Set(options.map(({ ruleId }) => ruleId)))
    setBrief(null)
    const ids = next
      ? [...hidden.filter((id) => !options.some(({ ruleId }) => ruleId === id)), ...options.flatMap(({ ruleId }) => (next.has(ruleId) ? [] : ruleId))]
      : []
    setHidden(ids)
    writeHiddenRules(ids)
  }
  function showBriefly(next: ReadonlySet<string> | null) {
    setLimit(PAGE)
    setBrief(next)
  }
  const shown = filtered.slice(0, limit)
  const current = shown.find((visit) => visit.key === selected) ?? shown[0] ?? null

  if (visits.length === 0) return <p className="text-small text-muted">이 기간에 진료가 없어요.</p>

  return (
    <>
      <div className="flex flex-col gap-2">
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
        <div className="grid gap-2 md:grid-cols-2">
          <RulePicker groups={options} selected={active} brief={briefOn} onChange={chooseRules} onBrief={showBriefly} />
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
            <table aria-label="환자" className={ds.table.table}>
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
                      {active?.size === 0 && filter !== 'clean' && filter !== 'dx' ? '표시할 규칙을 선택해 주세요.' : '조건에 맞는 환자가 없어요.'}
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
        {current && (
          <section className={ds.panel}>
            <div className={ds.panelBody}>
              <VisitDetail key={current.key} visit={current} hiddenCount={current.hiddenCount} titles={titles} hasDx={hasDx} onOpenMemo={onOpenMemo} own={own} />
            </div>
          </section>
        )}
      </div>
    </>
  )
}
