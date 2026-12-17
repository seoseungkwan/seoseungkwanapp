'use client'

import { useMemo, useState } from 'react'
import { ds } from '@/components/ui/classes'
import type { ClaimVisitView } from '@/types/precheck'
import { searchVisits, visitsByFilter, type RuleGroup, type VisitFilter } from './resultFilter'
import { RulePicker } from './RulePicker'
import { GRADE_LABEL, GRADES } from './rows/grade'
import { VisitDetail, type VisitOwnDx } from './rows/VisitDetail'
import { VisitRows } from './rows/VisitRows'

// 2단계 점검 결과(AC-013.3, 목업 화면 3): 거르기 → 왼쪽 환자 목록 · 오른쪽 환자 자세히.
// 등급·규칙·찾기는 이 화면 메모리에만 있다. [다음: 메모 확인]은 ClaimScreen, 메모 초안은 오른쪽 칸(rows/VisitDetail)이고 목업의 '나중에 확인'은 그리지 않는다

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
  const [rules, setRules] = useState<ReadonlySet<string> | null>(null)
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const [selected, setSelected] = useState<string | null>(null)

  const titles = useMemo(() => new Map(groups.map((group) => [group.ruleId, group.title])), [groups])
  // 다시 점검해서 고른 규칙이 전부 사라진 경우와 직접 전체 해제한 경우를 구분한다.
  const active = useMemo(() => {
    if (!rules || !titles.size) return null
    const kept = new Set([...rules].filter((id) => titles.has(id)))
    return kept.size === titles.size || (rules.size > 0 && kept.size === 0) ? null : kept
  }, [rules, titles])
  const rows = useMemo(() => visitsByFilter(visits, active), [visits, active])
  const filtered = useMemo(() => searchVisits(rows[filter], query), [rows, filter, query])
  function chooseRules(next: ReadonlySet<string> | null) {
    setRules(next?.size === groups.length ? null : next)
    setLimit(PAGE)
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
          <RulePicker groups={groups} selected={active} onChange={chooseRules} />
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
