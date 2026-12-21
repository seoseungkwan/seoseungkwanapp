import { useMemo, useState } from 'react'
import { useRxPicks } from '@/components/stats/useRxPicks'
import { codeKey } from '@/components/stats/view'
import { ds } from '@/components/ui/classes'
import type { TableModel } from '@/types/statsBoard'
import type { C43Data, C48Data } from '../models/rx'
import type { CustomMap, CustomProps } from './index'

// 진료·처방 탭 특수 부품(spec stats-board TASK-15, 시안 index.html?s=rx).
// - c43 처방 골라 보기: 지금 통계 탭 처방 고르기 저장(useRxPicks → lib/storage/rxPicks)을 그대로 쓴다. 칩 · [+ 처방 고르기] 찾기 · 고른 처방 표.
//   보기만(관리자 보는 중 · 미리 보기)이면 고르기 · 빼기 단추가 없고, 보고(종이)면 저장을 읽지 않고 모델의 fallback 표(많은 차례 10줄)를 그린다
// - c48 상병·부위: 부위 줄(이름 · 막대 · 환자 · 매출) + 기타 줄 [펼치기]로 기타 주상병 코드(고정폭) · N명과 '그 밖 N개 코드' 한 줄
// 받는 HTML은 이 부품 없이 fallback 표만 그린다

const EMPTY = '–'
const SEARCH_LIMIT = 20

// 숫자 칸 머리 글은 아래 숫자(tdNum)와 같은 오른쪽에 붙는다(rx-table-align AC-17501.1 — revenue.tsx와 같은 방법)
const TH_NUM = ds.table.th.replace('text-left', 'text-right')

function FallbackTable({ table }: { table: TableModel }) {
  return (
    <table className={ds.table.table}>
      <thead>
        <tr>
          {table.head.map((name, i) => (
            <th key={name} scope="col" className={table.lefts.includes(i) ? ds.table.th : TH_NUM}>
              {name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {table.rows.map((row, i) => (
          <tr key={table.rowKeys?.[i] ?? i}>
            {row.map((cell, j) => (
              <td key={j} className={table.lefts.includes(j) ? ds.table.td : ds.table.tdNum}>
                {cell ?? EMPTY}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

const isC43 = (x: unknown): x is C43Data => typeof x === 'object' && x !== null && Array.isArray((x as C43Data).head) && Array.isArray((x as C43Data).rows)
const isC48 = (x: unknown): x is C48Data => typeof x === 'object' && x !== null && Array.isArray((x as C48Data).rows) && Array.isArray((x as C48Data).other)

// ── 43 처방 골라 보기 ─────────────────────────────────────

function RxPickCard({ data, readOnly }: { data: C43Data; readOnly: boolean }) {
  const { picks, state, saveFailed, toggle, remove, reread, retrySave } = useRxPicks()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const byCode = useMemo(() => new Map(data.rows.map((row) => [codeKey(row.code), row])), [data.rows])

  if (state === 'reading') return <p className="text-small text-muted">고른 처방을 읽는 중이에요</p>
  if (state === 'read-failed') {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-small text-ink-2">고른 처방을 읽지 못했어요.</p>
        <button type="button" onClick={reread} className={ds.button.secondarySmall}>
          다시 읽기
        </button>
      </div>
    )
  }

  const picked = new Set(picks.map((pick) => codeKey(pick.code)))
  // 이 기간 숫자가 없는 처방은 0건 줄이고 비교 칸(하나 또는 작년 같은 달까지 둘)은 비어 있다(rx-pick-yoy AC-17601.4)
  const blank = (pick: { code: string; name: string }) => [pick.code, pick.name, '0건', '0명', '0건', ...data.head.slice(5).map(() => null)]
  const rows = picks.map((pick) => byCode.get(codeKey(pick.code))?.cells ?? blank(pick))
  const sum = picks.reduce((total, pick) => total + (byCode.get(codeKey(pick.code))?.count ?? 0), 0)
  const needle = query.trim().toLowerCase()
  const options =
    needle === ''
      ? []
      : data.rows.filter((row) => !picked.has(codeKey(row.code)) && (row.code.toLowerCase().includes(needle) || row.name.toLowerCase().includes(needle))).slice(0, SEARCH_LIMIT)

  return (
    <div className="flex flex-col gap-3">
      <p className="text-small text-ink-2">{picks.length > 0 ? `고른 처방 ${picks.length}개 · ${sum.toLocaleString('en-US')}건` : '처방을 고르면 건수 · 신환 · 재진을 견줘요'}</p>
      <div className="flex flex-wrap items-center gap-2">
        {picks.map((pick) => (
          <span key={codeKey(pick.code)} className="inline-flex items-center gap-1 rounded-control border border-line bg-canvas px-2 py-0.5 text-small text-ink">
            <span className="font-mono">{pick.code}</span>
            <span>{pick.name}</span>
            {!readOnly && (
              <button type="button" aria-label={`${pick.code} 빼기`} onClick={() => remove(pick.code)} className="cursor-pointer px-1 text-muted hover:text-ink">
                ×
              </button>
            )}
          </span>
        ))}
        {!readOnly && (
          <button type="button" aria-expanded={open} onClick={() => setOpen((was) => !was)} className={ds.button.secondarySmall}>
            + 처방 고르기
          </button>
        )}
      </div>
      {!readOnly && open && (
        <div className="flex flex-col gap-2">
          <input type="search" aria-label="처방 찾기" placeholder="코드나 이름으로 찾기" value={query} onChange={(event) => setQuery(event.target.value)} className={ds.input} />
          {options.length > 0 && (
            <ul className="flex list-none flex-col gap-1">
              {options.map((row) => (
                <li key={codeKey(row.code)}>
                  <button
                    type="button"
                    aria-label={`${row.code} ${row.name} ${row.count.toLocaleString('en-US')}건`}
                    onClick={() => toggle({ code: row.code, name: row.name })}
                    className="flex w-full cursor-pointer items-center gap-2 rounded-control px-2 py-1 text-left text-small text-ink hover:bg-canvas"
                  >
                    <span className="font-mono">{row.code}</span>
                    <span>{row.name}</span>
                    <span className="ml-auto text-muted tabular-nums">{row.count.toLocaleString('en-US')}건</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {saveFailed && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-small text-ink-2">고른 처방을 저장하지 못했어요. 고른 처방은 이 화면에 그대로 있어요.</p>
          <button type="button" onClick={retrySave} className={ds.button.secondarySmall}>
            다시 저장
          </button>
        </div>
      )}
      {picks.length > 0 && <FallbackTable table={{ head: data.head, rows, lefts: [0, 1] }} />}
    </div>
  )
}

function C43Part({ data, fallback, mode, readOnly }: CustomProps) {
  if (mode === 'report' || !isC43(data)) return <FallbackTable table={fallback} />
  return <RxPickCard data={data} readOnly={readOnly} />
}

// ── 48 상병·부위 ──────────────────────────────────────────

function C48Part({ data, fallback, mode }: CustomProps) {
  const [open, setOpen] = useState(false)
  if (!isC48(data)) return <FallbackTable table={fallback} />
  const max = Math.max(1, ...data.rows.map((row) => row.value))
  const canOpen = mode !== 'report' && data.other.length > 0
  return (
    <ol className="flex list-none flex-col gap-2">
      {data.rows.map((row) => (
        <li key={row.key} className="flex flex-col gap-1">
          <div className="grid grid-cols-[4rem_1fr_auto] items-center gap-3 text-small">
            <span className="text-ink">{row.label}</span>
            <span aria-hidden="true" className="block h-2 rounded-control bg-canvas">
              <i className="block h-2 rounded-control bg-accent" style={{ width: `${(row.value / max) * 100}%` }} />
            </span>
            <span className="whitespace-nowrap text-ink-2 tabular-nums">{row.text}</span>
          </div>
          {row.key === 'part:other' && canOpen && (
            <div className="pl-16">
              <button type="button" aria-expanded={open} onClick={() => setOpen((was) => !was)} className={ds.textButton}>
                {open ? '접기' : '펼치기'}
              </button>
              {open && (
                <ul className="mt-1 flex list-none flex-col gap-0.5 text-small text-ink-2">
                  {data.other.map((item) => (
                    <li key={item.label} className="flex gap-2">
                      <span className={item.mono ? 'font-mono' : ''}>{item.label}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{item.text}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </li>
      ))}
    </ol>
  )
}

export const CUSTOM: CustomMap = {
  c43: (props) => <C43Part {...props} />,
  c48: (props) => <C48Part {...props} />,
}
