import { useEffect, useState, type ReactNode } from 'react'
import { ds } from '@/components/ui/classes'
import { cleanNote, noteSize, pendingExtra } from '@/lib/precheck/extras'
import type { PhoneAsk, PhoneDoneLine, PhoneItem } from '@/types/phoneMemo'
import { monthDay, phoneUi, shortDay, weekDay } from '../phone/mobile/phoneUi'
import { dxRole } from './dxRole'
import { ExtraBoxes } from './ExtraBoxes'

// props로 받은 이름과 글만 그린다. 같은 날 여러 진료 · 오늘 · 보호환자는 PC에서 실제로 넣는 것만 센다.
export function extraSummary(item: PhoneItem) {
  const pending = item.extra && !item.manual && pendingExtra(item.extra)
  if (!pending) return ''
  const notes = pending.notes.length
  const dx = item.today || item.extra?.medicaid ? 0 : pending.dx.length
  return [notes && `특정내역 ${notes}`, dx && `상병 ${dx}`].filter(Boolean).join(' · ')
}

/** 켜기 단추의 그림. 누르는 단추는 부르는 쪽이 만든다 */
export function SwitchKnob({ on }: { on: boolean }) {
  return (
    <span className={`flex h-7.5 w-13 shrink-0 rounded-float p-0.75 ${on ? 'justify-end bg-accent' : 'bg-line-strong'}`}>
      <span className={`size-6 rounded-float ${on ? 'bg-on-action' : 'bg-muted'}`} />
    </span>
  )
}

/** 비트 메모를 지우고 바꾸는 사람인가(뒤에 붙이는 사람은 아니다, AC-19107.7) */
export const swapsMemo = (item: PhoneItem) => item.old?.how === 'replace'

// 카드는 통째로 누르는 단추라 안에는 span만 쓴다
function Lines({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return (
    <span data-lines="" className="flex w-full flex-col gap-1">
      <span className="text-caption font-semibold text-muted">{title}{count !== undefined && <small className="ml-1 font-normal">{count}개</small>}</span>
      {children}
    </span>
  )
}

// 증상 · 상병 · 처방내역(시안 p-list-full · p-edit-full): 접지 않는다. 없는 칸은 제목째 그리지 않는다
export function ChartLines({ item }: { item: PhoneItem }) {
  return item.chart.length > 0 && (
    <Lines title="증상">
      {item.chart.map((line, i) => <span key={i} className="text-body leading-normal break-words whitespace-pre-wrap text-ink">{line.text}</span>)}
    </Lines>
  )
}

export function DxLines({ item }: { item: PhoneItem }) {
  return item.dx.length > 0 && (
    <Lines title="상병" count={item.dx.length}>
      {item.dx.map((dx, i) => {
        const role = dxRole(dx).replace('상병', '')
        return (
          <span key={i} className="flex items-start gap-2 text-body text-ink">
            {role && <span className={`mt-0.5 shrink-0 rounded-tile border px-1.5 text-caption ${dx.m === true ? 'border-accent-rim text-accent-strong' : 'border-line-strong text-muted'}`}>{role}</span>}
            <span className="min-w-0 break-words"><b className="font-semibold">{dx.c}</b> {dx.n}</span>
          </span>
        )
      })}
    </Lines>
  )
}

export function RxLines({ item }: { item: PhoneItem }) {
  return item.rx.length > 0 && (
    <Lines title="처방내역" count={item.rx.length}>
      {item.rx.map((rx, i) => (
        <span key={i} className="flex justify-between gap-2.5 text-body text-ink">
          <span className="min-w-0 break-words">{rx.code && `${rx.code} `}{rx.name}</span>
          <span className={`shrink-0 text-small tabular-nums ${rx.benefit ? 'text-muted' : 'text-warning'}`}>×{rx.qty ?? '?'}{!rx.benefit && ' · 비급여'}</span>
        </span>
      ))}
    </Lines>
  )
}

const VisitLines = ({ item }: { item: PhoneItem }) => <><ChartLines item={item} /><DxLines item={item} /><RxLines item={item} /></>

/** 기간 목록의 날 줄(AC-19120.4) */
export function DayLine({ day, count }: { day: string; count: number }) {
  return <p data-day="" className="flex items-baseline gap-2 text-body text-ink"><b className="font-semibold">{weekDay(day)}</b><span className="text-small text-muted">{count}명</span></p>
}

export const ONLY_EXTRA = '청구메모는 비트에 넣었어요 · 특정내역 · 상병만 넣어요'

export function PhoneCard({ item, on, onToggle, onEdit }: {
  item: PhoneItem
  on: boolean
  onToggle(): void
  onEdit(): void
}) {
  const summary = extraSummary(item)
  return (
    // 키보드 ↑ · ↓(AC-19122.2)로 오면 위에 붙은 머리(768부터 117px) 아래에 선다
    <div data-person="" className={`relative scroll-mt-31.25 max-md:scroll-mt-2 ${ds.panel} ${on ? '' : 'opacity-65'}`}>
      <button type="button" onClick={onEdit} className={`flex w-full cursor-pointer flex-col gap-2 rounded-card px-3.5 pt-3 pb-3.5 text-left break-words ${ds.focusRing}`}>
        <span className="pr-16 text-lead font-semibold text-ink">
          {item.name}<small className="ml-1.5 text-small font-normal text-muted">{shortDay(item.date)}</small>
        </span>
        {!on && item.warns.length > 0 && (
          <span className="text-small text-warning">⚠ 규칙 경고가 있어 꺼 두었어요. 눌러서 경고를 보고 고쳐 주세요.</span>
        )}
        <VisitLines item={item} />
        {item.old && (
          <>
            <span className="flex w-full flex-col gap-1 rounded-tile border border-dashed border-warning-edge bg-warning-soft px-3 py-2">
              <span className="text-caption font-semibold text-warning">
                {swapsMemo(item) ? '비트에 있는 메모 — 넣으면 지우고 아래 메모로 바꿔요' : '비트에 있는 메모 — 이 글 뒤에 아래 메모를 붙여요'}
              </span>
              <span className={`text-body leading-normal whitespace-pre-wrap text-muted ${swapsMemo(item) ? 'line-through' : ''}`}>{item.old.text}</span>
            </span>
            <span className="-mb-1 text-caption font-semibold text-accent-strong">넣을 메모</span>
          </>
        )}
        <span className="w-full rounded-tile border border-line bg-canvas px-3 py-2.5 text-body leading-relaxed whitespace-pre-wrap text-ink">
          {item.only ? ONLY_EXTRA : item.memo}
        </span>
        {summary && <span className="text-small text-accent-strong">{summary}</span>}
      </button>
      <button type="button" role="switch" aria-label={item.name} aria-checked={on} onClick={onToggle}
        className={`absolute top-1.5 right-2 flex h-11 cursor-pointer items-center rounded-float px-1.5 ${ds.focusRing}`}>
        <SwitchKnob on={on} />
      </button>
    </div>
  )
}

export type PhoneChanges = Pick<Extract<PhoneAsk, { k: 'edit' }>, 'memo' | 'notes' | 'picks'>

/** 저장 전까지 화면에만 있는 고친 글. 폰 고치기(④-2)와 태블릿 자세히가 함께 쓴다 */
export function useDraft(item: PhoneItem) {
  const [memo, setMemo] = useState(item.memo)
  const [extra, setExtra] = useState(item.extra)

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

  function reset() {
    setMemo(item.memo)
    setExtra(item.extra)
  }

  // 누른 순서 대신 처음 받은 값과 비교한다. 되돌린 칸과 새로 더했다가 뺀 코드는 보내지 않는다.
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

  return {
    memo, setMemo, extra, changeNote, pick, reset, changes,
    dirty: Object.keys(changes).length > 0,
    /** 특정내역이 비트 칸보다 길면 저장하지 못한다 */
    over: !!extra?.notes.some((note) => noteSize(cleanNote(note.text)).over),
  }
}

/** 고친 글을 위에 알린다(없으면 null). 받는 쪽은 같은 글인지만 보고 풀어 쓰지 않는다(AC-19117.3 · .6) */
export function useTellDraft(changes: PhoneChanges, typing: boolean, onDraft?: (text: string | null) => void) {
  const text = typing || Object.keys(changes).length > 0 ? JSON.stringify([changes, typing]) : null
  useEffect(() => {
    onDraft?.(text)
    return () => onDraft?.(null)
  }, [text, onDraft])
}

export function PhoneWarns({ warns }: { warns: readonly string[] }) {
  return warns.length > 0 && (
    <div className="flex flex-col gap-1 rounded-card border border-warning-edge bg-warning-soft px-3 py-2.5 text-body text-warning">
      <b className="font-semibold">⚠ 규칙 경고</b>
      {warns.map((warning, i) => <span key={i}>{warning}</span>)}
    </div>
  )
}

export function MemoArea({ memo, onChange, readOnly, rows = 2 }: { memo: string; onChange(memo: string): void; readOnly: boolean; rows?: number }) {
  return (
    <textarea aria-label="청구메모" autoComplete="off" spellCheck={false} maxLength={4000}
      className={`${ds.input.replace('max-md:h-11 ', '')} resize-y`} rows={Math.max(rows, memo.split('\n').length)}
      value={memo} readOnly={readOnly} onChange={(event) => onChange(event.target.value)} />
  )
}

export function PhoneEdit({ item, onSave, onCancel, onDraft, saving = false }: {
  item: PhoneItem
  onSave(changes: PhoneChanges): void
  onCancel(): void
  onDraft?(text: string | null): void
  saving?: boolean
}) {
  const draft = useDraft(item)
  const { extra } = draft
  useTellDraft(draft.changes, false, onDraft)

  return (
    <>
      <h1 className={phoneUi.heading}>{item.name} · {monthDay(item.date)}</h1>
      <PhoneWarns warns={item.warns} />
      <label className="flex flex-col gap-2 rounded-card border border-line bg-canvas px-3 py-2.5 text-body">
        <b className="font-semibold">청구메모</b>
        <MemoArea memo={draft.memo} readOnly={saving} onChange={draft.setMemo} />
      </label>
      {extra && (
        <ExtraBoxes phone name={item.name} extra={extra} manual={item.manual} today={item.today}
          locked={saving} onNote={draft.changeNote} onPick={draft.pick} />
      )}
      {item.chart.length + item.dx.length + item.rx.length > 0 && (
        <div className={`${phoneUi.panel} gap-3`}><VisitLines item={item} /></div>
      )}
      <p className={phoneUi.note}>고친 글은 그 PC에 저장돼요. PC 청구 탭에도 그대로 보여요.</p>
      <div className={phoneUi.dock}>
        <button type="button" className={phoneUi.primary} disabled={saving || draft.over}
          onClick={() => draft.dirty ? onSave(draft.changes) : onCancel()}>저장</button>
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
