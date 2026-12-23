import { useState } from 'react'
import { ds } from '@/components/ui/classes'
import { cleanNote, noteSize, pendingExtra } from '@/lib/precheck/extras'
import type { PhoneAsk, PhoneDoneLine, PhoneItem } from '@/types/phoneMemo'
import { monthDay, phoneUi, shortDay } from '../phone/mobile/phoneUi'
import { ExtraBoxes } from './ExtraBoxes'

// props로 받은 가린 이름과 글만 그린다. 같은 날 여러 진료 · 오늘 · 보호환자는 PC에서 실제로 넣는 것만 센다.
export function extraSummary(item: PhoneItem) {
  const pending = item.extra && !item.manual && pendingExtra(item.extra)
  if (!pending) return ''
  const notes = pending.notes.length
  const dx = item.today || item.extra?.medicaid ? 0 : pending.dx.length
  return [notes && `특정내역 ${notes}`, dx && `상병 ${dx}`].filter(Boolean).join(' · ')
}

export function PhoneCard({ item, on, onToggle, onEdit }: {
  item: PhoneItem
  on: boolean
  onToggle(): void
  onEdit(): void
}) {
  const summary = extraSummary(item)
  return (
    <div className={`relative ${ds.panel} ${on ? '' : 'opacity-65'}`}>
      <button type="button" onClick={onEdit} className={`flex w-full cursor-pointer flex-col gap-2 rounded-card px-3.5 pt-3 pb-3.5 text-left break-words ${ds.focusRing}`}>
        <span className="pr-16 text-lead font-semibold text-ink">
          {item.name}<small className="ml-1.5 text-small font-normal text-muted">{shortDay(item.date)}</small>
        </span>
        <span className="-mt-1.5 pr-16 text-small text-muted">{item.rx}</span>
        {!on && item.warns.length > 0 && (
          <span className="text-small text-warning">⚠ 규칙 경고가 있어 꺼 두었어요. 눌러서 경고를 보고 고쳐 주세요.</span>
        )}
        <span className="w-full rounded-tile border border-line bg-canvas px-3 py-2.5 text-body leading-relaxed whitespace-pre-wrap text-ink">
          {item.only ? '청구메모는 비트에 넣었어요 · 특정내역 · 상병만 넣어요' : item.memo}
        </span>
        {summary && <span className="text-small text-accent-strong">{summary}</span>}
      </button>
      <button type="button" role="switch" aria-label={item.name} aria-checked={on} onClick={onToggle}
        className={`absolute top-1.5 right-2 flex h-11 cursor-pointer items-center rounded-float px-1.5 ${ds.focusRing}`}>
        <span className={`flex h-7.5 w-13 rounded-float p-0.75 ${on ? 'justify-end bg-accent' : 'bg-line-strong'}`}>
          <span className={`size-6 rounded-float ${on ? 'bg-on-action' : 'bg-muted'}`} />
        </span>
      </button>
    </div>
  )
}

export type PhoneChanges = Pick<Extract<PhoneAsk, { k: 'edit' }>, 'memo' | 'notes' | 'picks'>

export function PhoneEdit({ item, onSave, onCancel, saving = false }: {
  item: PhoneItem
  onSave(changes: PhoneChanges): void
  onCancel(): void
  saving?: boolean
}) {
  const [memo, setMemo] = useState(item.memo)
  const [extra, setExtra] = useState(item.extra)
  const [expanded, setExpanded] = useState(false)

  function changeNote(code: string, text: string) {
    setExtra((prev) => prev && { ...prev, notes: prev.notes.map((note) => note.code === code ? { ...note, text } : note) })
  }

  function pick(code: string, on: boolean) {
    setExtra((prev) => {
      if (!prev) return prev
      const picks = prev.picks.some((row) => row.code === code)
        ? prev.picks.map((row) => row.code === code ? { ...row, on } : row)
        : [...prev.picks, { code, name: '', n: 0, on }]
      return { ...prev, picks }
    })
  }

  // 누른 순서 대신 처음 받은 값과 비교한다. 되돌린 칸과 새로 더했다가 뺀 코드는 보내지 않는다.
  function save() {
    const changes: PhoneChanges = {}
    if (memo !== item.memo) changes.memo = memo
    const notes = extra?.notes.flatMap(({ code, text }) => {
      const before = item.extra?.notes.find((row) => row.code === code)?.text ?? ''
      return cleanNote(text) === cleanNote(before) ? [] : [{ code, text: cleanNote(text) }]
    })
    const picks = extra?.picks.flatMap(({ code, on }) =>
      on === (item.extra?.picks.find((row) => row.code === code)?.on ?? false) ? [] : [{ code, on }])
    if (notes?.length) changes.notes = notes
    // PC는 고친 순서로 하나씩 적용한다. 고를 수 있는 수를 채웠다면 먼저 빼야 한다.
    if (picks?.length) changes.picks = picks.sort((a, b) => Number(a.on) - Number(b.on))
    if (Object.keys(changes).length) onSave(changes)
    else onCancel()
  }

  return (
    <>
      <h1 className={phoneUi.heading}>{item.name} · {monthDay(item.date)}</h1>
      <p className="-mt-2 text-small text-muted">{item.rx}</p>
      {item.warns.length > 0 && (
        <div className="flex flex-col gap-1 rounded-card border border-warning-edge bg-warning-soft px-3 py-2.5 text-body text-warning">
          <b className="font-semibold">⚠ 규칙 경고</b>
          {item.warns.map((warning, i) => <span key={i}>{warning}</span>)}
        </div>
      )}
      <label className="flex flex-col gap-2 rounded-card border border-line bg-canvas px-3 py-2.5 text-body">
        <b className="font-semibold">청구메모</b>
        <textarea aria-label="청구메모" autoComplete="off" spellCheck={false} maxLength={4000}
          className={`${ds.input.replace('max-md:h-11 ', '')} resize-y`} rows={Math.max(2, memo.split('\n').length)}
          value={memo} readOnly={saving} onChange={(event) => setMemo(event.target.value)} />
      </label>
      {extra && (
        <ExtraBoxes phone name={item.name} extra={extra} manual={item.manual} today={item.today}
          locked={saving} onNote={changeNote} onPick={pick} />
      )}
      <button type="button" className={`${phoneUi.chip} self-start border-line-strong bg-surface`}
        aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>차트 보기 ▾</button>
      {expanded && item.chart.length > 0 && (
        <div className={phoneUi.panel}>
          {item.chart.map((line, i) => <p className="break-words whitespace-pre-wrap" key={i}>{line.text}</p>)}
        </div>
      )}
      <p className={phoneUi.note}>고친 글은 그 PC에 저장돼요. PC 청구 탭에도 그대로 보여요.</p>
      <div className={phoneUi.dock}>
        <button type="button" className={phoneUi.primary} disabled={saving || extra?.notes.some((note) => noteSize(cleanNote(note.text)).over)} onClick={save}>저장</button>
        <button type="button" className={phoneUi.ghost} disabled={saving} onClick={onCancel}>취소</button>
      </div>
    </>
  )
}

export function PhoneDoneRow({ line }: { line: PhoneDoneLine }) {
  return (
    <div className={`${ds.panel} flex justify-between gap-2.5 px-3 py-2.5 text-body`}>
      <span className="shrink-0">{line.name} · {shortDay(line.date)}</span>
      <span className="text-right break-words text-warning">{line.reason}</span>
    </div>
  )
}

export function PhoneRunName({ name }: { name: string }) {
  return <p className="text-center text-body text-muted">{name} 넣는 중 · 한 명에 15초쯤</p>
}
