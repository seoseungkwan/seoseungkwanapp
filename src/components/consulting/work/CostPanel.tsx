'use client'

import { useState } from 'react'
import { yearMonth } from '@/components/stats/sections/parts'
import { ds } from '@/components/ui/classes'
import { addMonths, monthOf } from '@/lib/analytics/dates'
import { COST_NAMES, monthlyCost } from '@/lib/consulting/forecast'
import { costAt, laborOfMonth, lastWholeMonth, wonShort } from '@/lib/consulting/metrics'
import { COST_KEYS, type Clinic, type CostKey, type CostRow } from '@/types/consulting'
import { Panel } from '../parts/cards'
import { ScreenTable, type Head } from '../parts/DataTable'
import { Dialog } from '../parts/Dialog'
import { Field, NumberField, TextField, textProblem, useSave } from '../parts/fields'
import { useConsulting } from '../provider'
import { useConfirm } from './confirm'
import { blank, CHECK_FIELDS, FormFooter } from './form'

// 달마다 비용(spec consulting AC-13217.8): 한 줄은 그 달부터 다음 줄이 나올 때까지 이어진다. 빈 칸은 모름(null), 0은 '없음'이라 서로 다르다

const COST_MAX = 10_000_000_000
const [FIRST_MONTH, LAST_MONTH] = ['2020-01', '2100-12']
const monthName = (month: string) => yearMonth(`${month}-01`)
const emptyCost = (id: string, month: string): CostRow => ({ id, month, note: null, ...(Object.fromEntries(COST_KEYS.map((key) => [key, null])) as Record<CostKey, null>) })

type Open = { row: CostRow; /** 있는 줄 고치기 */ old: boolean; carried: boolean }

export function CostPanel({ clinic }: { clinic: Clinic }) {
  const { notes, inputs, today, save } = useConsulting()
  const [open, setOpen] = useState<Open | null>(null)
  const { ask, confirm } = useConfirm()
  const costs = notes.costs.filter((c) => c.id === clinic.id).sort((a, b) => b.month.localeCompare(a.month))
  const add = () => {
    // 처음 적는 비용은 다 찬 지난달부터(지난달 손익에 바로 들어가게), 바뀐 비용은 이번 달부터
    let month = costs.length === 0 ? lastWholeMonth(today) : monthOf(today)
    while (costs.some((c) => c.month === month)) month = addMonths(month, 1)
    const before = costAt(costs, month)
    setOpen({ row: before ? { ...before, month, note: null } : emptyCost(clinic.id, month), old: false, carried: before !== null })
  }
  const remove = (row: CostRow) =>
    ask({
      title: `${monthName(row.month)} 비용을 지울까요?`,
      text: '이 줄이 사라지고, 그 달부터는 앞 줄의 금액이 이어져요. 앞 줄이 없으면 모름이 돼요.',
      run: () => save.deleteCost(clinic.id, row.month),
    })
  const head: Head[] = ['시작하는 달', ...COST_KEYS.map((key) => ({ name: COST_NAMES[key], num: true })), '메모', { name: '고치기 · 지우기', hidden: true }]
  const rows = costs.map((row) => ({
    key: row.month,
    cells: [
      `${monthName(row.month)}부터`,
      ...COST_KEYS.map((key) => (row[key] === null ? <span key={key} className="text-st-muted">모름</span> : row[key].toLocaleString('ko-KR'))),
      <span key="note" title={row.note ?? undefined} className="block max-w-40 truncate">
        {row.note ?? ''}
      </span>,
      <span key="act" className="flex justify-end">
        <button type="button" aria-label={`${monthName(row.month)} 비용 고치기`} onClick={() => setOpen({ row, old: true, carried: false })} className={ds.button.ghostSmall}>
          고치기
        </button>
        <button type="button" aria-label={`${monthName(row.month)} 비용 지우기`} onClick={() => remove(row)} className={ds.button.ghostSmall}>
          지우기
        </button>
      </span>,
    ],
  }))
  const input = inputs[clinic.id]
  const last = lastWholeMonth(today)
  const cost = input ? monthlyCost(input, last) : null
  const paid = input ? laborOfMonth(input, last)?.from === 'paid' : false
  return (
    <Panel
      title="달마다 비용"
      desc="원 단위로 적어요"
      action={
        <button type="button" onClick={add} className={ds.button.secondarySmall}>
          비용 적기
        </button>
      }
    >
      <ul className="grid list-disc gap-1 pl-4 text-small text-st-ink-2">
        <li>한 줄은 그 달부터 다음 줄이 나올 때까지 이어져요. 달라진 달에만 새로 적으면 돼요.</li>
        <li>{`직원 탭에 급여가 있으면 그 달 직원 급여는 거기서 저절로 잡혀요. 급여가 없는 달에만 여기 적은 금액을 써요.${paid ? ` 이 의원은 ${monthName(last)} 급여를 직원 탭에서 가져왔어요.` : ''}`}</li>
        <li>비운 칸은 ‘모름’이라 손익 셈에서 빠지고 빠졌다고 알려요. 정말 없는 비용은 0으로 적어 주세요.</li>
      </ul>
      <div className="mt-3">
        <ScreenTable caption="달마다 비용" head={head} rows={rows} empty="아직 적은 비용이 없어요. 월세와 인건비만 적어도 손익과 손익분기를 볼 수 있어요" />
      </div>
      {cost !== null && cost.parts.length > 0 ? (
        <p className="mt-3 text-small text-st-ink">{`${monthName(last)}에 아는 비용을 더하면 ${wonShort(cost.known)}이에요.${cost.missing.length > 0 ? ` 아직 모르는 것: ${cost.missing.join(' · ')}` : ''}`}</p>
      ) : null}
      {open !== null ? <CostDialog {...open} taken={costs.map((c) => c.month)} onClose={() => setOpen(null)} /> : null}
      {confirm}
    </Panel>
  )
}

function CostDialog({ row, old, carried, taken, onClose }: Open & { taken: string[]; onClose: () => void }) {
  const { save: book } = useConsulting()
  const [draft, setDraft] = useState(row)
  const [tried, setTried] = useState(false)
  const { busy, save, error } = useSave()
  const set = (patch: Partial<CostRow>) => setDraft((now) => ({ ...now, ...patch }))
  const { month } = draft
  const monthProblem = !/^\d{4}-\d{2}$/.test(month) || month < FIRST_MONTH || month > LAST_MONTH ? '2020년 뒤의 달을 골라 주세요' : !old && taken.includes(month) ? '이미 적은 달이에요. 표에서 그 줄의 [고치기]를 눌러 주세요' : null
  const nothing = COST_KEYS.every((key) => draft[key] === null)
  const wrong = monthProblem !== null || nothing || textProblem(draft.note ?? '') !== null
  const submit = async () => {
    setTried(true)
    if (wrong) return
    if (await save(() => book.cost({ ...draft, note: blank(draft.note) }))) onClose()
  }
  return (
    <Dialog
      title={old ? '비용 고치기' : '비용 적기'}
      busy={busy}
      onClose={onClose}
      footer={<FormFooter busy={busy} error={error} hint={tried && wrong ? (nothing ? '아는 금액을 한 칸은 적어 주세요' : CHECK_FIELDS) : null} onClose={onClose} onSave={() => void submit()} />}
    >
      <Field label="시작하는 달" help={old ? '달을 바꾸려면 새 줄로 적고 이 줄을 지워 주세요' : carried ? '앞 줄의 금액을 그대로 옮겨 뒀어요. 달라진 것만 고쳐 주세요' : undefined} error={tried ? monthProblem : null}>
        {({ id, describedBy, invalid }) => (
          <input id={id} type="month" value={month} min={FIRST_MONTH} max={LAST_MONTH} disabled={old} aria-describedby={describedBy} aria-invalid={invalid || undefined} onChange={(e) => set({ month: e.target.value })} className={ds.input} />
        )}
      </Field>
      <div className="grid grid-cols-3 not-print:max-md:grid-cols-2 gap-4">
        {COST_KEYS.map((key) => (
          <NumberField key={key} label={COST_NAMES[key]} value={draft[key]} max={COST_MAX} unit="원" onChange={(won) => set({ [key]: won })} />
        ))}
      </div>
      <TextField label="메모" value={draft.note ?? ''} max={200} onChange={(note) => set({ note })} />
      <p className={ds.help}>모르는 칸은 비워 두세요. 빈 칸은 ‘모름’, 0은 ‘없음’이에요.</p>
    </Dialog>
  )
}
