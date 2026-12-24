import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ds } from '@/components/ui/classes'
import type { PhoneItem } from '@/types/phoneMemo'
import { phoneUi, shortDay } from '../phone/mobile/phoneUi'
import { ExtraBoxes } from './ExtraBoxes'
import { ChartLines, DxLines, MemoArea, ONLY_EXTRA, PhoneWarns, RxLines, swapsMemo, SwitchKnob, useDraft, useTellDraft, type PhoneChanges } from './PhoneRows'

// 태블릿 두 칸(REQ-19117, 시안 tablet.html): 왼쪽 사람 줄 · 오른쪽 자세히. 폰 카드와 같이 props로 받은 이름과 글만 그린다

/** 왼쪽 한 줄: 누르면 오른쪽에 자세히, 켜기 단추는 따로 */
export function PhoneRow({ item, on, selected, follow, onSelect, onToggle }: {
  item: PhoneItem
  on: boolean
  selected: boolean
  /** [앞 분] · [다음 분]으로 넘겨 온 줄 */
  follow: boolean
  onSelect(): void
  onToggle(): void
}) {
  const row = useRef<HTMLLIElement>(null)
  // [다음 분]으로 넘기면 고른 줄이 목록 밖으로 나가지 않게 따라간다. 거르거나 목록이 올 때는 밀지 않는다: 위의 처방코드 칸이 가려진다
  useEffect(() => {
    if (follow) row.current?.scrollIntoView?.({ block: 'nearest' })
  }, [follow])
  return (
    <li ref={row} data-person="" className={`flex items-center border-b border-l-3 border-b-line ${selected ? 'border-l-accent bg-accent-soft' : 'border-l-transparent'}`}>
      <button type="button" aria-current={selected || undefined} onClick={onSelect}
        className={`flex min-h-17 min-w-0 flex-1 cursor-pointer flex-col justify-center gap-0.5 py-2.5 pl-3 text-left ${on ? '' : 'opacity-65'} ${ds.focusRing}`}>
        <span className="max-w-full break-words">
          <b className="text-lead font-semibold text-ink">{item.name}</b>
          {swapsMemo(item) && <small className="ml-1.5 text-caption text-warning">비트 메모 바꿈</small>}
          {item.warns.length > 0 && <small className="ml-1.5 text-caption text-warning">⚠ 규칙 경고</small>}
        </span>
        <span className="max-w-full truncate text-small text-muted">{item.only ? ONLY_EXTRA : item.memo.split('\n')[0]}</span>
      </button>
      <button type="button" role="switch" aria-label={item.name} aria-checked={on} onClick={onToggle}
        className={`flex h-11 shrink-0 cursor-pointer items-center px-3 ${ds.focusRing}`}>
        <SwitchKnob on={on} />
      </button>
    </li>
  )
}

/** 자리가 되면 나란히, 좁으면 위아래. 한 칸뿐이면 그 칸이 다 쓴다 */
const pair = 'grid shrink-0 grid-cols-[repeat(auto-fit,minmax(16rem,1fr))] gap-3'
const card = `${ds.panel} flex flex-col gap-3 px-3.5 py-3`
const small = 'w-auto! min-h-11! shrink-0'

/** 자세히의 고친 글 · 적던 상병 코드 · 되돌리기. 태블릿 두 모양(PhoneDetail · DeskDetail)이 함께 쓴다 */
export function useDetail(item: PhoneItem, onDraft: (text: string | null) => void) {
  const draft = useDraft(item)
  /** 적고 [코드 넣기]를 누르지 않은 상병 코드가 있다. 되돌리면 그 칸도 새로 그린다 */
  const [typing, setTyping] = useState(false)
  const [round, setRound] = useState(0)
  const pane = useRef<HTMLElement>(null)
  const dirty = draft.dirty || typing
  useTellDraft(draft.changes, typing, onDraft)
  useEffect(() => {
    // [저장] 줄이 생기며 쓰던 칸을 가리면 그 칸이 보이게 민다(낮은 태블릿)
    const now = document.activeElement
    if (dirty && now && pane.current?.contains(now)) now.scrollIntoView?.({ block: 'nearest' })
  }, [dirty])
  const reset = () => {
    draft.reset()
    setRound(round + 1)
  }
  return { ...draft, reset, typing, setTyping, round, pane, dirty }
}

/** 고친 글 안내 · [되돌리기] · [저장](AC-19117.3) */
export function SaveLine({ detail, locked, saving, onReset, onSave }: {
  detail: ReturnType<typeof useDetail>
  locked: boolean
  saving: boolean
  onReset(): void
  onSave(changes: PhoneChanges): void
}) {
  return (
    <>
      <p className={`${phoneUi.note} mr-auto`}>{detail.typing ? '적던 상병 코드는 [코드 넣기]를 누르거나 지워 주세요.' : '고친 글은 그 PC에 저장돼요. 저장하거나 되돌리면 다른 분을 볼 수 있어요.'}</p>
      <button type="button" className={`${phoneUi.secondary} ${small}`} disabled={saving} onClick={() => { detail.reset(); onReset() }}>되돌리기</button>
      <button type="button" className={`${phoneUi.primary} ${small}`} disabled={locked || detail.typing || detail.over} onClick={() => onSave(detail.changes)}>저장</button>
    </>
  )
}

/** 오른쪽 자세히: 그 자리에서 고친다. 고친 것이 남아 있으면 onDraft로 알려 다른 곳을 잠그게 한다(AC-19117.3) */
export function PhoneDetail({ item, locked, saving, onPrev, onNext, onDraft, onReset, onSave }: {
  item: PhoneItem
  /** PC의 답을 기다리는 중: 읽기만 */
  locked: boolean
  saving: boolean
  /** 없으면 끝이다 */
  onPrev?(): void
  onNext?(): void
  onDraft(text: string | null): void
  onReset(): void
  onSave(changes: PhoneChanges): void
}) {
  const draft = useDetail(item, onDraft)
  const { extra, setTyping, round, pane, dirty } = draft
  const step = (label: ReactNode, go?: () => void) => (
    <button type="button" className={`${phoneUi.secondary} ${small}`} disabled={!go || dirty || locked} onClick={go}>{label}</button>
  )

  return (
    <section ref={pane} aria-label="고른 사람" className="flex min-h-0 min-w-0 scroll-pb-24 flex-col gap-3 overflow-y-auto px-5 pt-4">
      <div className="flex shrink-0 items-center justify-between gap-3">
        <h2 className="min-w-0 text-title font-semibold break-words text-ink">{item.name} <small className="text-body font-normal text-muted">{shortDay(item.date)}</small></h2>
        <div className="flex shrink-0 gap-2">{step('‹ 앞 분', onPrev)}{step('다음 분 ›', onNext)}</div>
      </div>
      <PhoneWarns warns={item.warns} />
      {item.chart.length + item.dx.length + item.rx.length > 0 && (
        <div className={pair}>
          {item.chart.length + item.dx.length > 0 && <div className={card}><ChartLines item={item} /><DxLines item={item} /></div>}
          {item.rx.length > 0 && <div className={card}><RxLines item={item} /></div>}
        </div>
      )}
      <div className={pair}>
        {item.old && (
          <div className="flex flex-col gap-1 rounded-card border border-dashed border-warning-edge bg-warning-soft px-3.5 py-3">
            <span className="text-caption font-semibold text-warning">
              {swapsMemo(item) ? '비트에 있는 메모 — 넣으면 지우고 새 메모로 바꿔요' : '비트에 있는 메모 — 이 글 뒤에 새 메모를 붙여요'}
            </span>
            <span className={`text-body leading-normal break-words whitespace-pre-wrap text-muted ${swapsMemo(item) ? 'line-through' : ''}`}>{item.old.text}</span>
          </div>
        )}
        <div className="flex flex-col gap-1.5">
          <span className="text-caption font-semibold text-accent-strong">넣을 메모{!dirty && !locked && ' (바로 고칠 수 있어요)'}</span>
          {item.only && <span className="text-small text-muted">{ONLY_EXTRA}</span>}
          <MemoArea memo={draft.memo} readOnly={locked} rows={4} onChange={draft.setMemo} />
        </div>
      </div>
      {extra && (
        <ExtraBoxes key={round} phone wide name={item.name} extra={extra} manual={item.manual} today={item.today}
          locked={locked} onNote={draft.changeNote} onPick={draft.pick} onTyping={setTyping} />
      )}
      {dirty ? (
        <div className="sticky bottom-0 mt-auto flex shrink-0 items-center justify-end gap-2 border-t border-line bg-canvas py-3">
          <SaveLine detail={draft} locked={locked} saving={saving} onReset={onReset} onSave={onSave} />
        </div>
      ) : <div className="h-1 shrink-0" />}
    </section>
  )
}
