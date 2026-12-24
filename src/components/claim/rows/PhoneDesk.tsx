import { useEffect, useRef } from 'react'
import { ds } from '@/components/ui/classes'
import type { PhoneItem, PhoneRx } from '@/types/phoneMemo'
import { dayLabel } from '../dateList'
import { ExtraBoxes } from './ExtraBoxes'
import { ChartLines, DxLines, note, secCount, secTitle, table, tableBox, td, th } from './MemoDetail'
import { MemoArea, ONLY_EXTRA, PhoneWarns, swapsMemo, SwitchKnob, type PhoneChanges } from './PhoneRows'
import { SaveLine, useDetail } from './PhoneSplit'

// 넓은 태블릿은 컴퓨터의 메모 확인처럼(REQ-19123, 시안 tablet-pc.html): 왼쪽 촘촘한 명단 · 오른쪽 세 칸(메모 | 증상 · 상병 | 처방).
// 증상 · 상병 표는 컴퓨터의 것을 그대로 쓴다. 폰 카드와 같이 props로 받은 이름과 글만 그린다. 차트번호는 오지 않는다(ADR-106)

/** 메모가 어떻게 들어가나 한 낱말 + 규칙 경고 */
function DeskTags({ item }: { item: PhoneItem }) {
  return (
    <>
      {item.only ? <span className={ds.chip.neutral}>특정내역 · 상병만</span>
        : swapsMemo(item) ? <span className={ds.chip.warning}>메모 바꿈</span>
          : item.old ? <span className={ds.chip.accent}>뒤에 붙임</span>
            : <span className={ds.chip.neutral}>새 메모</span>}
      {item.warns.length > 0 && <span className={ds.chip.warning}>⚠ 경고</span>}
    </>
  )
}

/** 명단 한 줄: 누르면 오른쪽에 자세히, 켜기 단추는 따로 */
export function DeskRow({ item, no, on, selected, follow, onSelect, onToggle }: {
  item: PhoneItem
  /** 보이는 차례(1부터) */
  no: number
  on: boolean
  selected: boolean
  /** 앞 · 다음 사람이나 키보드로 넘겨 온 줄 */
  follow: boolean
  onSelect(): void
  onToggle(): void
}) {
  const row = useRef<HTMLLIElement>(null)
  useEffect(() => {
    if (follow) row.current?.scrollIntoView?.({ block: 'nearest' })
  }, [follow])
  return (
    <li ref={row} data-person="" className={`flex items-center border-b border-l-3 border-b-line ${selected ? 'border-l-accent bg-accent-soft' : 'border-l-transparent'}`}>
      <button type="button" aria-current={selected || undefined} onClick={onSelect}
        className={`flex min-h-12 min-w-0 flex-1 cursor-pointer items-center gap-2 py-1.5 pl-2 text-left ${on ? '' : 'opacity-65'} ${ds.focusRing}`}>
        <span aria-hidden="true" className="w-5 shrink-0 text-right text-caption text-muted tabular-nums">{no}</span>
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
          <span className={`text-body break-words text-ink ${selected ? 'font-semibold' : 'font-medium'}`}>{item.name}</span>
          <span className="text-caption whitespace-nowrap text-muted">{dayLabel(item.date)}</span>
          <DeskTags item={item} />
        </span>
      </button>
      <button type="button" role="switch" aria-label={item.name} aria-checked={on} onClick={onToggle}
        className={`flex h-11 shrink-0 cursor-pointer items-center px-2.5 ${ds.focusRing}`}>
        <SwitchKnob on={on} />
      </button>
    </li>
  )
}

/** 처방내역 표. 폰이 받는 칸(코드 · 짧은 이름 · 총투여량 · 급여)만이라 컴퓨터 표에서 종류 칸이 없다. 옛 PC 목록에는 코드가 없다 */
function RxTable({ rows }: { rows: readonly PhoneRx[] }) {
  return (
    <section aria-label="처방내역" className="flex min-h-0 min-w-0 flex-col gap-1.5">
      <h4 className={secTitle}>처방내역 <span className={secCount}>{rows.length}줄</span></h4>
      {rows.length === 0 ? <p className={note}>처방내역이 없어요.</p> : (
        <div className={tableBox}>
          <table className={table}>
            <colgroup><col className="w-18" /><col /><col className="w-16" /><col className="w-14" /></colgroup>
            <thead>
              <tr>
                <th className={th}>코드</th>
                <th className={th}>처방명</th>
                <th className={`${th} text-right`}>총투여량</th>
                <th className={`${th} text-center`}>급여</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((rx, i) => (
                <tr key={i}>
                  <td className={`${td} font-semibold break-all text-ink`}>{rx.code}</td>
                  <td className={`${td} break-words text-ink`}>{rx.name}</td>
                  <td className={`${td} text-right whitespace-nowrap tabular-nums ${rx.qty === null ? 'text-warning' : 'text-ink-2'}`}>×{rx.qty ?? '?'}</td>
                  <td className={`${td} text-center whitespace-nowrap ${rx.benefit ? 'text-ink-2' : 'text-warning'}`}>{rx.benefit ? '급여' : '비급여'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

const kbd = 'inline-grid size-5 place-items-center rounded-float border border-line-strong text-caption text-ink-2'
const box = 'flex shrink-0 flex-col gap-1.5 rounded-control border px-3 py-2'

/** 고른 사람: 머리 한 줄 + 세 칸. 칸마다 따로 밀린다 */
export function DeskDetail({ item, index, total, locked, saving, onPrev, onNext, onDraft, onReset, onSave }: {
  item: PhoneItem
  /** 보이는 차례(1부터) · 보이는 사람 수 */
  index: number
  total: number
  /** PC 답을 기다리거나 확인 창이 떠 있다 */
  locked: boolean
  saving: boolean
  onPrev?(): void
  onNext?(): void
  onDraft(text: string | null): void
  onReset(): void
  onSave(changes: PhoneChanges): void
}) {
  const draft = useDetail(item, onDraft)
  const { extra, dirty } = draft
  const step = (label: string, go?: () => void) => (
    <button type="button" className={`${ds.button.secondarySmall} pointer-coarse:h-10`} disabled={!go || dirty || locked} onClick={go}>{label}</button>
  )
  return (
    <section ref={draft.pane} aria-label="고른 사람" className="flex min-h-0 min-w-0 flex-col gap-2.5 px-4 pt-3 pb-3.5">
      <div className="flex shrink-0 flex-wrap items-center gap-x-2.5 gap-y-1">
        <h2 className="text-title font-semibold break-words text-ink">{item.name}</h2>
        <DeskTags item={item} />
        <p className="text-body text-ink-2"><span className="text-muted">진료일</span> {dayLabel(item.date)}</p>
        <span className="ml-auto text-caption font-semibold text-accent-strong">입력할 사람 {index} / {total}</span>
        {step('↑ 앞 사람', onPrev)}
        {step('↓ 다음 사람', onNext)}
        <span className="flex items-center gap-1 text-caption text-muted">키보드 <kbd className={kbd}>↑</kbd><kbd className={kbd}>↓</kbd></span>
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-[clamp(16rem,31%,26rem)_minmax(0,1fr)_minmax(0,1fr)] grid-rows-[minmax(0,1fr)] gap-3.5">
        <div className="flex min-h-0 min-w-0 flex-col gap-2">
          <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overscroll-contain">
            <PhoneWarns warns={item.warns} />
            <div className={`${box} border-line-strong bg-canvas`}>
              <span className={secTitle}>우리 메모{!dirty && !locked && <span className={`${secCount} ml-1.5`}>눌러서 바로 고칠 수 있어요</span>}</span>
              {item.only && <span className="text-small text-muted">{ONLY_EXTRA}</span>}
              <MemoArea memo={draft.memo} readOnly={locked} rows={4} onChange={draft.setMemo} />
            </div>
            {item.old && (
              <div className={`${box} border-dashed border-warning-edge bg-warning-soft`}>
                <span className="text-small font-semibold text-warning">비트에 저장된 청구메모 — {swapsMemo(item) ? '넣으면 지우고 바꿔요' : '이 글 뒤에 붙여요'}</span>
                <span className={`text-body leading-normal break-words whitespace-pre-wrap text-muted ${swapsMemo(item) ? 'line-through' : ''}`}>{item.old.text}</span>
              </div>
            )}
            {extra && (
              <ExtraBoxes key={draft.round} phone name={item.name} extra={extra} manual={item.manual} today={item.today}
                locked={locked} onNote={draft.changeNote} onPick={draft.pick} onTyping={draft.setTyping} />
            )}
          </div>
          {dirty && (
            <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-line pt-2.5">
              <SaveLine detail={draft} locked={locked} saving={saving} onReset={onReset} onSave={onSave} />
            </div>
          )}
        </div>
        <div className="flex min-h-0 min-w-0 flex-col gap-3">
          <ChartLines lines={item.chart} />
          {/* 상병 자료가 없는 기간도 빈 목록으로 온다: '상병이 없어요'라고 말하지 않는다 */}
          <DxLines lines={item.dx.length > 0 ? item.dx : undefined} />
        </div>
        <RxTable rows={item.rx} />
      </div>
    </section>
  )
}
