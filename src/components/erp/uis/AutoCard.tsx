'use client'

import { useId, useState } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { Icon } from '@/components/common/Icon'
import { Dialog } from '@/components/consulting/parts/Dialog'
import { ds } from '@/components/ui/classes'
import { autoDaysText, autoTimeText, WEEKDAY_NAMES } from '@/lib/erp/uisRuns'
import type { ErrorCode } from '@/types/errors'
import type { UisErpAuto } from '@/types/uisDoor'

// 저절로 채우기 시간표(spec uis-helper AC-18114.3). 주인은 도우미이고 도우미 창의 설정과 같은 것이다: 바꾸면 도우미에 보내고 다시 읽는다

export function Line({ name, children }: { name: string; children: string }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-line py-2 last:border-b-0">
      <dt className="text-small text-ink-2">{name}</dt>
      <dd className="text-body font-semibold text-ink">{children}</dd>
    </div>
  )
}

export function AutoCard({ auto, off, onSave }: { auto: UisErpAuto | null; off: boolean; onSave(next: UisErpAuto): Promise<ErrorCode | null> }) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ErrorCode | null>(null)
  const save = async (next: UisErpAuto): Promise<boolean> => {
    setBusy(true)
    const code = await onSave(next)
    setBusy(false)
    setError(code)
    return code === null
  }

  return (
    <section aria-labelledby={id} className={`${ds.panel} px-6 py-5`}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Icon name="clock" size={18} className="shrink-0 text-accent" />
          <h2 id={id} className={ds.panelTitle}>
            저절로 채우기
          </h2>
          {auto !== null && <span className={auto.on ? ds.chip.positive : ds.chip.neutral}>{auto.on ? '켜짐' : '꺼짐'}</span>}
        </div>
        {auto !== null && (
          <button type="button" className={ds.button.compact} disabled={off || busy} onClick={() => void save({ ...auto, on: !auto.on })}>
            {auto.on ? '끄기' : '켜기'}
          </button>
        )}
      </div>
      {error !== null && !open && (
        <div className="mt-3">
          <ErrorCard code={error} />
        </div>
      )}
      {auto === null ? (
        <p className="mt-3 text-small text-ink-2">의사랑 도우미와 이어지면 보여요.</p>
      ) : (
        <>
          <dl className="mt-3 mb-2 grid">
            <Line name="시각">{autoTimeText(auto.hour, auto.minute)}</Line>
            <Line name="요일">{autoDaysText(auto.days)}</Line>
            {auto.which === 'yesterday' && <Line name="채울 날">전날 것</Line>}
            <Line name="못 채운 날">{auto.missed ? '다음에 저절로 다시' : '그대로 둠'}</Line>
          </dl>
          <button type="button" className={ds.link} disabled={off} onClick={() => setOpen(true)}>
            시각 · 요일 바꾸기
          </button>
        </>
      )}
      {open && auto !== null && (
        <AutoDialog
          auto={auto}
          busy={busy}
          error={error}
          onClose={() => {
            setOpen(false)
            setError(null)
          }}
          onSave={async (next) => {
            if (await save(next)) setOpen(false)
          }}
        />
      )}
    </section>
  )
}

const two = (n: number) => String(n).padStart(2, '0')

function AutoDialog({ auto, busy, error, onClose, onSave }: { auto: UisErpAuto; busy: boolean; error: ErrorCode | null; onClose(): void; onSave(next: UisErpAuto): Promise<void> }) {
  const [draft, setDraft] = useState(auto)
  const [time, setTime] = useState(`${two(auto.hour)}:${two(auto.minute)}`)
  const group = useId()
  const at = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time)
  const problem = at === null ? '시각을 골라 주세요.' : draft.days.length === 0 ? '요일을 하나 이상 골라 주세요.' : null
  const toggle = (day: number) =>
    setDraft((now) => ({ ...now, days: now.days.includes(day) ? now.days.filter((d) => d !== day) : [...now.days, day].sort((a, b) => a - b) }))
  const box = `m-0 size-4 cursor-pointer accent-accent ${ds.focusRing}`
  const label = 'inline-flex cursor-pointer items-center gap-1.5 text-body text-ink'

  return (
    <Dialog
      title="저절로 채우기"
      busy={busy}
      onClose={onClose}
      width="md"
      footer={
        <>
          <button type="button" className={ds.button.secondary} disabled={busy} onClick={onClose}>
            취소
          </button>
          <button type="button" className={ds.button.primary} disabled={busy || problem !== null} onClick={() => at !== null && void onSave({ ...draft, hour: Number(at[1]), minute: Number(at[2]) })}>
            저장
          </button>
        </>
      }
    >
      <label className={ds.field}>
        <span className={ds.label}>시각</span>
        <input type="time" value={time} onChange={(event) => setTime(event.target.value)} className={`${ds.input} max-w-40`} />
      </label>
      <fieldset className="grid gap-1.5">
        <legend className={ds.label}>요일</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {WEEKDAY_NAMES.map((name, i) => (
            <label key={name} className={label}>
              <input type="checkbox" className={box} checked={draft.days.includes(i + 1)} onChange={() => toggle(i + 1)} />
              {name}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="grid gap-1.5">
        <legend className={ds.label}>채울 날</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {(['today', 'yesterday'] as const).map((which) => (
            <label key={which} className={label}>
              <input type="radio" name={group} className={box} checked={draft.which === which} onChange={() => setDraft((now) => ({ ...now, which }))} />
              {which === 'today' ? '그날 것' : '전날 것'}
            </label>
          ))}
        </div>
      </fieldset>
      <label className={label}>
        <input type="checkbox" className={box} checked={draft.missed} onChange={() => setDraft((now) => ({ ...now, missed: !now.missed }))} />
        못 채운 날도 다음에 저절로 채우기
      </label>
      <p className={ds.help}>정한 시각이 되면, PC를 2분 동안 아무도 안 쓸 때 시작해요. 의사랑 통계에 로그인해 두고 퇴근하면 돼요.</p>
      {problem !== null && <p className={ds.fieldError}>{problem}</p>}
      {error !== null && <ErrorCard code={error} />}
    </Dialog>
  )
}
