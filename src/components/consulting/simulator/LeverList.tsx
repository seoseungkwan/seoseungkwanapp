'use client'

import { useId, useState } from 'react'
import { ds } from '@/components/ui/classes'
import { baseOf, LEVER_GROUPS, LEVERS, type Lever, type LeverField, type LeverId, type LeverValues } from '@/lib/consulting/levers'
import { Panel, SubTitle } from '../parts/cards'
import { NumberField } from '../parts/fields'

// 가정 열여덟 가지(AC-13215.2). 켜면 칸이 열리고, 숫자 칸과 슬라이더가 같은 값을 움직인다. 껐다 켜면 적던 값이 돌아온다.
// 늘어날 환자 · 치료 건은 늘 0에서 시작한다: 사람을 뽑는다고 환자가 저절로 는다고 하지 않는다

export function LeverList({ levers, onSet, onClear }: { levers: LeverValues; onSet: (id: LeverId, values: Record<string, number> | null) => void; onClear: () => void }) {
  const [kept, setKept] = useState<LeverValues>({})
  const on = Object.keys(levers).length
  const toggle = (lever: Lever) => {
    const now = levers[lever.id]
    if (now) {
      setKept((old) => ({ ...old, [lever.id]: now }))
      onSet(lever.id, null)
    } else onSet(lever.id, kept[lever.id] ?? baseOf(lever))
  }
  return (
    <Panel
      title="이렇게 바꾸면"
      desc={on === 0 ? '볼 것을 켜 주세요' : `${on}가지를 켰어요`}
      action={
        on > 0 ? (
          <button type="button" onClick={onClear} className={ds.button.ghostSmall}>
            모두 끄기
          </button>
        ) : null
      }
    >
      <div className="grid gap-5">
        {LEVER_GROUPS.map((group) => (
          <div key={group.id}>
            <SubTitle>{group.name}</SubTitle>
            <ul className="list-none mt-1">
              {LEVERS.filter((l) => l.group === group.id).map((lever) => (
                <LeverItem key={lever.id} lever={lever} values={levers[lever.id] ?? null} onToggle={() => toggle(lever)} onChange={(values) => onSet(lever.id, values)} />
              ))}
            </ul>
          </div>
        ))}
      </div>
    </Panel>
  )
}

function LeverItem({ lever, values, onToggle, onChange }: { lever: Lever; values: Record<string, number> | null; onToggle: () => void; onChange: (values: Record<string, number>) => void }) {
  const helpId = useId()
  return (
    <li className={`${ds.listLine.row.replace('items-center', 'items-stretch')} flex-col`}>
      <label className="flex cursor-pointer items-center gap-2 text-body font-medium text-st-ink">
        <input type="checkbox" checked={values !== null} onChange={onToggle} aria-describedby={helpId} className={`size-4 cursor-pointer accent-accent ${ds.focusRing}`} />
        {lever.name}
      </label>
      <p id={helpId} className="mt-1 text-small text-st-muted">
        {lever.help}
      </p>
      {values === null ? null : (
        <div className="mt-3 grid grid-cols-2 not-print:max-lg:grid-cols-1 gap-x-4 gap-y-3">
          {lever.fields.map((field) => (
            <FieldInput key={field.id} field={field} value={values[field.id] ?? field.base} onChange={(value) => onChange({ ...values, [field.id]: value })} />
          ))}
        </div>
      )}
    </li>
  )
}

function FieldInput({ field, value, onChange }: { field: LeverField; value: number; onChange: (value: number) => void }) {
  // 지우는 동안 빈 칸이 0으로 바뀌어 보이지 않게, 비운 것은 여기서만 기억하고 셈은 0으로 한다
  const [empty, setEmpty] = useState(false)
  return (
    <div className="min-w-0">
      <NumberField
        label={field.name}
        help={field.help}
        unit={field.unit}
        min={field.min}
        max={field.max}
        decimal={field.step < 1}
        value={empty ? null : value}
        onChange={(next) => {
          setEmpty(next === null)
          onChange(next ?? Math.max(0, field.min))
        }}
      />
      <input
        type="range"
        aria-label={`${field.name} 조절`}
        min={field.min}
        max={field.max}
        step={field.step}
        value={value}
        onChange={(e) => {
          setEmpty(false)
          onChange(Number(e.target.value))
        }}
        className={`mt-2 w-full cursor-pointer accent-accent ${ds.focusRing}`}
      />
    </div>
  )
}
