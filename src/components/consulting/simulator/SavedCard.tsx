'use client'

import { useState } from 'react'
import { ds } from '@/components/ui/classes'
import { leverOf } from '@/lib/consulting/levers'
import { wonShort } from '@/lib/consulting/metrics'
import { parseScenario, savedResult, scenarioOf, type Baseline, type ScenarioState } from '@/lib/consulting/simulate'
import { dayText, koreaDay } from '@/lib/consulting/timeline'
import type { SavedScenario } from '@/types/consulting'
import { Empty, Panel } from '../parts/cards'
import { DataTable } from '../parts/DataTable'
import { Dialog } from '../parts/Dialog'
import { TextField, textProblem, useSave } from '../parts/fields'
import { useConsulting } from '../provider'
import { Gap, paybackText } from './ResultCard'

// 저장한 시나리오(AC-13215.6). 저장한 날의 결과를 그대로 두고 네 개까지 나란히 견준다(지금 숫자로 다시 보려면 [열기])

const MOST = 4
const NAME_MAX = 60
const won = (v: number | null) => (v === null ? '–' : wonShort(v))
const dayOf = (at: string) => dayText(koreaDay(at))

function leversText(one: SavedScenario): string {
  const levers = parseScenario(one.body)?.levers ?? {}
  return Object.keys(levers).map((id) => leverOf(id)?.name).filter(Boolean).join(' · ') || '켠 가정 없음'
}

export function SavedCard({ clinicId, state, baseline, onOpen }: { clinicId: string; state: ScenarioState; baseline: Baseline; onOpen: (body: unknown) => boolean }) {
  const { notes, notesFailed, save } = useConsulting()
  const { busy, error, save: run } = useSave()
  const [name, setName] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const [removing, setRemoving] = useState<SavedScenario | null>(null)
  const [broken, setBroken] = useState(false)
  const list = notes.scenarios.filter((s) => s.clinicId === clinicId)
  const shown = picked.flatMap((id) => {
    const one = list.find((s) => s.id === id)
    const result = one ? savedResult(one.result) : null
    return one && result ? [{ one, result }] : []
  })
  const trimmed = name.trim()
  const keep = async () => {
    const ok = await run(() => save.scenario({ clinicId, name: trimmed, ...scenarioOf({ ...state, baseline }) }))
    if (ok) setName('')
  }
  return (
    <Panel title="저장한 시나리오" desc="네 개까지 나란히 견줄 수 있어요">
      <form
        className="flex items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          void keep()
        }}
      >
        <div className="min-w-0 flex-1">
          <TextField label="시나리오 이름" value={name} onChange={setName} max={NAME_MAX} placeholder="예: 방사선사 한 명 채용" />
        </div>
        <button type="submit" aria-busy={busy || undefined} disabled={trimmed === '' || textProblem(name) !== null} className={`${ds.button.primary} h-11`}>
          저장
        </button>
      </form>
      {error ? <div className="mt-3">{error}</div> : null}
      {list.length === 0 ? (
        <div className="mt-4">
          <Empty title={notesFailed ? '저장한 시나리오를 읽지 못했어요' : '저장한 시나리오가 없어요'} text={notesFailed ? '위의 [다시 불러오기]를 눌러 주세요.' : '가정을 켜고 이름을 붙여 저장하면 여기에 모여요.'} />
        </div>
      ) : (
        <ul className="list-none mt-4">
          {list.map((one) => {
            const on = picked.includes(one.id)
            return (
              <li key={one.id} className="flex items-center gap-3 border-b border-st-line py-2 last:border-b-0">
                <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                  <input type="checkbox" checked={on} disabled={!on && picked.length >= MOST} onChange={() => setPicked((now) => (on ? now.filter((id) => id !== one.id) : [...now, one.id]))} className={`size-4 shrink-0 cursor-pointer accent-accent ${ds.focusRing}`} />
                  <span className="min-w-0">
                    <span className="block text-body font-medium text-st-ink">{one.name}</span>
                    <span className="block text-caption text-st-muted">
                      {dayOf(one.createdAt)} · {leversText(one)}
                    </span>
                  </span>
                </label>
                <button type="button" onClick={() => setBroken(!onOpen(one.body))} className={ds.button.ghostSmall}>
                  열기
                </button>
                <button type="button" onClick={() => setRemoving(one)} className={ds.button.ghostSmall}>
                  지우기
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {broken ? (
        <p role="alert" className="mt-2 text-small text-negative">
          저장한 모양을 읽지 못해 열 수 없어요
        </p>
      ) : null}
      {shown.length > 0 ? (
        <div className="mt-4">
          <DataTable
            caption="저장한 시나리오 견주기(기본 경우)"
            head={[{ name: '항목', hidden: true }, ...shown.map(({ one }) => ({ name: one.name, num: true }))]}
            rows={[
              { key: 'revenue', cells: ['한 달 매출', ...shown.map(({ result }) => won(result.cases.base.revenue))] },
              { key: 'cost', cells: ['한 달 비용', ...shown.map(({ result }) => won(result.cases.base.cost))] },
              { key: 'profit', cells: ['한 달 이익', ...shown.map(({ result }) => won(result.cases.base.profit))] },
              { key: 'delta', cells: ['그때 지금과의 이익 차이', ...shown.map(({ one, result }) => <Gap key={one.id} value={result.cases.base.delta.profit} good="up" />)] },
              { key: 'even', cells: ['손익분기 매출', ...shown.map(({ result }) => won(result.cases.base.breakevenRevenue))] },
              { key: 'invest', cells: ['처음 드는 돈', ...shown.map(({ result }) => (result.invest > 0 ? won(result.invest) : '없음'))] },
              { key: 'back', cells: ['투자금 회수', ...shown.map(({ result }) => paybackText(result.cases.base, result.invest))] },
            ]}
          />
          <p className="mt-2 text-caption text-st-muted">저장한 날의 숫자 그대로예요. 지금 숫자로 다시 보려면 [열기]를 눌러 주세요.</p>
        </div>
      ) : null}
      {removing ? <RemoveDialog one={removing} onClose={() => setRemoving(null)} onDone={() => setPicked((now) => now.filter((id) => id !== removing.id))} /> : null}
    </Panel>
  )
}

function RemoveDialog({ one, onClose, onDone }: { one: SavedScenario; onClose: () => void; onDone: () => void }) {
  const { save } = useConsulting()
  const { busy, error, save: run } = useSave('E-CONSULT-DELETE')
  const remove = async () => {
    if (!(await run(() => save.deleteScenario(one.id)))) return
    onDone()
    onClose()
  }
  return (
    <Dialog
      title="이 시나리오를 지울까요?"
      width="md"
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <button type="button" disabled={busy} onClick={onClose} className={ds.button.secondary}>
            그대로 두기
          </button>
          <button type="button" aria-busy={busy || undefined} onClick={() => void remove()} className={ds.button.danger}>
            지우기
          </button>
        </>
      }
    >
      <p className="text-body text-ink">{one.name}</p>
      <p className="text-small text-ink-2">지우면 되돌릴 수 없어요.</p>
      {error}
    </Dialog>
  )
}
