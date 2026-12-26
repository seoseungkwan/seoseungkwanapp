'use client'

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { ds } from '@/components/ui/classes'
import type { BoardCtx, BoardItem, BoardPeriod, CardModel, ItemId, OnGroupPick, RxPick, Viz as VizModel } from '@/types/statsBoard'
import type { BoardRxGroup } from './collect'
import { CUSTOM } from './custom'
import { useDaysContext } from './days/context'
import { Delta } from './Delta'
import { longNumber, numParts, periodTag, rxName, tableTsv, vizPartial } from './format'
import { Table } from './viz/Table'
import { Viz, type VizMode, type VizProps } from './viz/Viz'

// 카드 틀 하나(stats-board REQ-10004 · REQ-10005, design.md §8, 시안 index.html cardHTML). 통계 탭 · 보고 미리 보기 · 받는 HTML이 같이 쓴다.
// 차례: 제목 줄(제목 · 기간 꼬리표 · 상태 꼬리표 · [?] · […]) → 큰 숫자(또는 한 줄 글) + 변화 → 그림 → 비교 한 줄(AC-10004.1).
// 처방 거르기는 놓는 자리가 카드마다 들고(ctx · onCtx) 모델을 다시 셈한다 — 이 틀은 고르기 칸만 그린다(AC-10005.1).
// 흐린 카드(dim)는 숨기지 않고 거르기 없는 모델(base)을 흐리게 + 꼬리표(AC-10005.3). 자료 없는 카드는 까닭 한 줄(AC-10004.6)

export type BoardCardProps = {
  item: BoardItem
  model: CardModel
  /** stats 통계 탭 · preview 보고 미리 보기([×]만) · report 받는 HTML(표 ↔ 그래프 · 선 ↔ 막대 · [?]) */
  mode: VizMode
  ctx: BoardCtx
  period: BoardPeriod
  groups?: readonly BoardRxGroup[]
  codeNames?: Readonly<Record<string, string>>
  /** dim 카드 뒤에 흐리게 그릴 거르기 없는 모델 */
  base?: CardModel
  /** [?] 글 바꿔 쓰기(92 '{n}곳' 채움 등) */
  how?: string
  inReport?: boolean
  /** 관리자 보는 중 등 — 보고에 넣기 · 빼기를 그리지 않는다 */
  readOnly?: boolean
  onCtx?: (ctx: BoardCtx) => void
  onReport?: (id: string, put: boolean) => void
  onRemove?: (id: string) => void
  onRow?: (key: string) => void
  onToast?: (text: string) => void
  /** 통계 탭 카드만: 특수 부품 안 줄(72 알림 줄)이 가리키는 카드로 간다(CustomProps.onJump, AC-10027.5) */
  onJump?: (item: ItemId) => void
  /** 통계 탭 카드만: 탭 그림 `묶음 고르기` 손잡이(c55 · c54, AC-10053.10). 흐린 카드 · [표로 보기]에는 단추가 없다 */
  onPick?: OnGroupPick
}

type Ok = Extract<CardModel, { kind: 'ok' }>
type TagKind = 'period' | 'fixed' | 'rx' | 'partial' | 'state' | 'dim'

// 모델이 붙이는 집계 중 꼬리표 열쇠(옛 글 · 쉬운 말 둘 다 받음) → 화면 글은 쉬운 말(AC-10034.1, design.md §19-A '집계 중 → 아직 세는 중')
const PARTIAL_KEYS = new Set(['집계 중', '아직 세는 중'])
const PARTIAL = '아직 세는 중'
const TAG_BASE = 'inline-flex h-5 items-center rounded-full px-1.5 text-caption whitespace-nowrap'
const TAG_TONE: Readonly<Record<TagKind, string>> = {
  period: 'bg-st-h0 font-medium text-st-muted',
  fixed: 'bg-warning-soft font-medium text-st-warn-ink',
  rx: 'bg-accent-soft font-semibold text-accent-strong',
  partial: 'border border-dashed border-warning bg-warning-soft font-semibold text-st-warn-ink',
  state: 'bg-st-h0 font-medium text-st-muted',
  dim: 'bg-st-h0 font-medium text-st-muted',
}
// 카드 머리 ? · ··· · 처방 · 빼기: 시안 B 그림 단추(ds.iconButton 33px, ui-mockb design.md §5 · gap 3-3). 열린 것은 강조 바탕
const ICON_BUTTON = `${ds.iconButton} aria-expanded:bg-accent-soft aria-expanded:text-accent-strong`
const MENU_ITEM = `block h-8.5 w-full cursor-pointer rounded-control px-2 text-left text-small text-ink-2 hover:bg-canvas hover:text-ink ${ds.focusRing}`
const DIM_WHY = { rx: '처방별로 나눌 수 없는 항목', doc: '원장님별로 나눌 수 없는 항목' } as const
// 큰 숫자 옆에 한 줄 글도 작게 보이는 카드(stats-restore AC-17706.1, 시안 .hl .sub). 다른 카드는 큰 숫자가 없을 때만 글을 그린다(AC-10004.1)
const NUM_WITH_PHRASE: ReadonlySet<ItemId> = new Set(['c23'])

const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ')

// ── 아이콘(꾸밈, 16px, currentColor) ───────────────────────

function Svg16({ children, fill }: { children: ReactNode; fill?: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill={fill ? 'currentColor' : 'none'}
      stroke={fill ? undefined : 'currentColor'}
      strokeWidth={fill ? undefined : 1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  )
}
const ICON = {
  how: (
    <Svg16>
      <circle cx="8" cy="8" r="6.25" />
      <path d="M6.4 6.2a1.7 1.7 0 0 1 3.3.5c0 1.2-1.7 1.4-1.7 2.5" />
      <circle cx="8" cy="11.4" r=".5" fill="currentColor" />
    </Svg16>
  ),
  more: (
    <Svg16 fill>
      <circle cx="3.5" cy="8" r="1.3" />
      <circle cx="8" cy="8" r="1.3" />
      <circle cx="12.5" cy="8" r="1.3" />
    </Svg16>
  ),
  table: (
    <Svg16>
      <rect x="2.25" y="2.75" width="11.5" height="10.5" rx="1" />
      <path d="M2.25 6.25h11.5M2.25 9.75h11.5M6.25 2.75v10.5" />
    </Svg16>
  ),
  chart: (
    <Svg16>
      <path d="M3 13V8M6.5 13V4M10 13V7M13.5 13V2.5" />
    </Svg16>
  ),
  line: (
    <Svg16>
      <path d="m2.5 11 3.5-4 3 2.5 4.5-6" />
    </Svg16>
  ),
  bars: (
    <Svg16>
      <path d="M4 13V9M8 13V5M12 13V7" />
    </Svg16>
  ),
  remove: (
    <Svg16>
      <path d="m4 4 8 8M12 4l-8 8" />
    </Svg16>
  ),
  funnel: (
    <Svg16>
      <path d="M2.5 3h11l-4.25 5.25v4.5l-2.5-1.25V8.25z" />
    </Svg16>
  ),
}

// ── 처방 고르기 값 ──────────────────────────────────────

const rxValue = (rx: RxPick) => (rx.kind === 'all' ? 'all' : rx.kind === 'group' ? `g:${rx.key}` : `c:${rx.code}`)
function rxFrom(value: string): RxPick {
  if (value.startsWith('g:')) return { kind: 'group', key: value.slice(2) }
  if (value.startsWith('c:')) return { kind: 'code', code: value.slice(2) }
  return { kind: 'all' }
}

function RxOptions({ groups, codeNames }: { groups: readonly BoardRxGroup[]; codeNames?: Readonly<Record<string, string>> }) {
  const codes = [...new Set(groups.flatMap((one) => one.codes))]
  return (
    <>
      <option value="all">처방 전체</option>
      <optgroup label="묶음">
        {groups.map((one) => (
          <option key={one.key} value={`g:${one.key}`}>
            {one.name}
          </option>
        ))}
      </optgroup>
      {codes.length > 0 ? (
        <optgroup label="코드">
          {codes.map((code) => (
            <option key={code} value={`c:${code}`}>
              {codeNames?.[code] ? `${code} ${codeNames[code]}` : code}
            </option>
          ))}
        </optgroup>
      ) : null}
    </>
  )
}

/** 바꿔 볼 그림 단추 이름: 선 그림이면 '선으로 보기', 그 밖에는 '막대로 보기' */
const altLabel = (target: VizModel) => (target.kind === 'lines' || target.kind === 'spark' ? '선으로 보기' : '막대로 보기')

// ── 카드 ────────────────────────────────────────────────

// 그림: 특수 부품에 갈 곳(onJump)을 줄 때만 그 부품을 바로 그린다(받는 HTML · 부품 없음은 Viz가 fallback 표). 그 밖은 Viz 그대로
function CardViz({ onJump, onToast, ...props }: VizProps & { onJump?: (item: ItemId) => void; onToast?: (text: string) => void }) {
  const { viz, ctx, mode, readOnly } = props
  const Part = onJump !== undefined && viz.kind === 'custom' && mode !== 'report' && Object.hasOwn(CUSTOM, viz.key) ? CUSTOM[viz.key] : undefined
  if (Part === undefined || viz.kind !== 'custom') return <Viz {...props} />
  return <Part data={viz.data} fallback={viz.fallback} ctx={ctx} mode={mode} readOnly={readOnly} onJump={onJump} onToast={onToast} />
}

export function BoardCard(props: BoardCardProps) {
  const { item, model, mode, ctx, period, groups = [], codeNames, base, inReport = false, readOnly = false, onCtx, onReport, onRemove, onRow, onToast, onJump, onPick } = props
  const [asTable, setAsTable] = useState(false)
  const [useAlt, setUseAlt] = useState(false)
  const [howOpen, setHowOpen] = useState(false)
  const [menu, setMenu] = useState(false)
  const titleId = useId()
  const howId = useId()
  const menuId = useId()
  const actsRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const moreRef = useRef<HTMLButtonElement>(null)
  const days = useDaysContext()

  useEffect(() => {
    if (!menu) return
    menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus()
    const away = (event: Event) => {
      if (!(event.target instanceof Node) || !actsRef.current?.contains(event.target)) setMenu(false)
    }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [menu])

  const dim = model.kind === 'dim' ? model : null
  const body: CardModel | null = dim === null ? model : base !== undefined && base.kind !== 'dim' ? base : null
  const ok: Ok | null = body?.kind === 'ok' ? body : null
  const live: Ok | null = model.kind === 'ok' ? model : null
  const howText = props.how ?? item.how

  // 꼬리표: 기간(회색 · 노랑) → 처방(파랑) → 집계 중 → 상태 → 흐림
  const ptag = periodTag(item.period, period)
  const clickTable = live?.viz?.kind === 'table' && live.viz.clickRows
  const canPick = mode === 'stats' && item.rx && live !== null && !clickTable && groups.length > 0 && onCtx !== undefined
  const pickSmall = canPick && item.size === 'S'
  const pickWide = canPick && item.size !== 'S'
  const tags: { kind: TagKind; text: string }[] = [{ kind: ptag.fixed ? 'fixed' : 'period', text: ptag.text }]
  if (item.rx && ctx.rx.kind !== 'all' && dim === null && !pickWide) tags.push({ kind: 'rx', text: rxName(ctx.rx, groups, codeNames) })
  if (live !== null && (vizPartial(live.viz) || live.tags.some((tag) => PARTIAL_KEYS.has(tag)))) tags.push({ kind: 'partial', text: PARTIAL })
  for (const text of new Set(live?.tags ?? [])) if (!PARTIAL_KEYS.has(text) && text !== '') tags.push({ kind: 'state', text })
  if (dim !== null) tags.push({ kind: 'dim', text: DIM_WHY[dim.why] })

  // 그림: 표로 보기 · 바꿔 볼 그림(alt)
  const shown: VizModel | null = ok === null ? null : useAlt && ok.alt !== null ? ok.alt : ok.viz
  const altTarget: VizModel | null = ok === null || ok.alt === null ? null : useAlt ? ok.viz : ok.alt

  // […] 메뉴 항목. 날 줄 문맥 안 처방 골라 보기 부품은 표 아래 제 [표 복사]가 있어 메뉴에는 넣지 않는다(stats-restore AC-17702.7)
  const reportItem = !readOnly && onReport !== undefined
  const menuItems: { label: string; run: () => void }[] = []
  const partCopies = days !== null && live?.viz?.kind === 'custom' && live.viz.key === 'c43'
  if (live !== null) {
    menuItems.push({ label: asTable ? '그래프로 보기' : '표로 보기', run: () => setAsTable((now) => !now) })
    if (!partCopies) menuItems.push({ label: '표 복사', run: () => void copy(live) })
  }
  if (reportItem) menuItems.push({ label: inReport ? '보고에서 빼기' : '보고에 넣기', run: () => toggleReport() })

  async function copy(from: Ok) {
    try {
      await navigator.clipboard.writeText(tableTsv(from.table))
      onToast?.('표를 복사했어요 · 엑셀에 붙여 넣을 수 있어요')
    } catch {
      onToast?.('복사하지 못했어요. 표를 길게 눌러 직접 복사해 주세요.')
    }
  }
  function toggleReport() {
    onReport?.(item.id, !inReport)
    onToast?.(`'${item.title}' 카드를 보고에${inReport ? '서 뺐어요' : ' 넣었어요'}`)
  }
  function closeMenu() {
    setMenu(false)
    moreRef.current?.focus()
  }
  function menuKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      closeMenu()
      return
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const items = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])]
    const at = items.findIndex((el) => el === document.activeElement)
    const next = items[(at + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]
    next?.focus()
  }

  // 단추: 제목 줄 오른쪽 위 한 덩이(.acts). 제목 칸(적어도 6rem)과 한 줄에 안 들어가면 단추 줄이 위 · 제목 줄이 아래로 내려간다(flex-wrap-reverse)
  const howButton =
    howText !== '' ? (
      <button key="how" type="button" aria-label="어떻게 세나요?" title="어떻게 세나요?" aria-expanded={howOpen} aria-controls={howId} onClick={() => setHowOpen((now) => !now)} className={ICON_BUTTON}>
        {ICON.how}
      </button>
    ) : null
  const buttons: ReactNode[] = []
  if (mode === 'stats') {
    if (pickSmall) {
      buttons.push(
        <span
          key="rx"
          className={cx(
            'relative inline-grid size-7 place-items-center rounded-control has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent',
            ctx.rx.kind === 'all' ? 'text-st-muted hover:bg-st-canvas hover:text-st-ink' : 'bg-accent-soft text-accent-strong',
          )}
        >
          {ICON.funnel}
          <select
            aria-label="처방으로 나눠 보기"
            title="처방으로 나눠 보기"
            value={rxValue(ctx.rx)}
            onChange={(event) => onCtx?.({ ...ctx, rx: rxFrom(event.target.value) })}
            className="absolute inset-0 size-full cursor-pointer opacity-0 [&_option]:text-ink"
          >
            <RxOptions groups={groups} codeNames={codeNames} />
          </select>
        </span>,
      )
    }
    if (howButton !== null) buttons.push(howButton)
    if (menuItems.length > 0) {
      buttons.push(
        <button
          key="more"
          ref={moreRef}
          type="button"
          aria-label="더 보기"
          title="더 보기"
          aria-haspopup="menu"
          aria-expanded={menu}
          aria-controls={menu ? menuId : undefined}
          onClick={() => setMenu((now) => !now)}
          className={ICON_BUTTON}
        >
          {ICON.more}
        </button>,
      )
    }
  } else if (mode === 'preview') {
    // 보고 미리 보기: [×] 자리 28px는 늘 비워 둔다(보고 탭이 카드 틀 밖에서 [×]를 그려도 제목을 덮지 않게). onRemove를 주면 틀이 [×]를 그린다
    if (onRemove !== undefined) {
      buttons.push(
        <button key="remove" type="button" aria-label="보고에서 빼기" title="보고에서 빼기" onClick={() => onRemove(item.id)} className={ICON_BUTTON}>
          {ICON.remove}
        </button>,
      )
    }
  } else {
    if (ok !== null && altTarget !== null && !asTable) {
      const label = altLabel(altTarget)
      buttons.push(
        <button key="alt" type="button" aria-label={label} title={label} onClick={() => setUseAlt((now) => !now)} className={ICON_BUTTON}>
          {label === '선으로 보기' ? ICON.line : ICON.bars}
        </button>,
      )
    }
    if (ok !== null) {
      const label = asTable ? '그래프로 보기' : '표로 보기'
      buttons.push(
        <button key="table" type="button" aria-label={label} title={label} onClick={() => setAsTable((now) => !now)} className={ICON_BUTTON}>
          {asTable ? ICON.chart : ICON.table}
        </button>,
      )
    }
    if (howButton !== null) buttons.push(howButton)
  }
  // 단추 자리: 통계 탭 작은 카드는 단추 수와 상관없이 90px(옆 카드와 제목 줄 모양이 같게), 보고 미리 보기는 [×] 28px를 늘 비운다
  const small = item.size === 'S'
  const actsMin = mode === 'stats' && small ? 'min-w-[90px]' : mode === 'preview' ? 'min-w-7' : ''
  const showActs = buttons.length > 0 || mode === 'preview'
  // 작은 카드는 꼬리표가 늘 제목 아래 한 줄, 중간 · 큰 카드는 제목 바로 옆
  const tagEls = tags.map((tag) => (
    <span key={`${tag.kind}:${tag.text}`} data-tag={tag.kind} className={`${TAG_BASE} ${TAG_TONE[tag.kind]}`}>
      {tag.text}
    </span>
  ))

  const faded = dim !== null ? 'opacity-40' : ''
  const vizBox = (viz: VizModel) => (item.size === 'S' && (viz.kind === 'spark' || viz.kind === 'bars') ? 'flex h-12 flex-col justify-end' : '')

  return (
    <article
      id={`${mode}-${item.id}`}
      data-id={item.id}
      data-dim={dim?.why}
      aria-labelledby={titleId}
      className={cx(
        'relative flex min-w-0 flex-col rounded-st border px-5 py-4',
        dim !== null ? 'border-dashed border-st-line-2 bg-st-canvas' : 'border-transparent bg-surface shadow-st-card',
      )}
    >
      <div data-part="head">
        <div className="flex flex-wrap-reverse items-start gap-x-1.5 gap-y-1">
          <div className="flex min-h-7 min-w-0 flex-[1_1_6rem] flex-wrap items-center gap-x-1.5 gap-y-1">
            <h3 id={titleId} className="mr-0.5 text-st-15 leading-5.5 font-semibold break-keep text-st-ink">
              {item.title}
            </h3>
            {small ? null : tagEls}
            {pickWide ? (
              <>
                <span className="min-w-0 flex-1" />
                <select
                  aria-label="처방"
                  value={rxValue(ctx.rx)}
                  onChange={(event) => onCtx?.({ ...ctx, rx: rxFrom(event.target.value) })}
                  className={cx(
                    'h-6.5 max-w-37.5 cursor-pointer rounded-control border px-1 text-caption',
                    ctx.rx.kind === 'all' ? 'border-line-strong bg-surface text-st-ink-2' : 'border-accent bg-accent-soft font-semibold text-accent-strong',
                    ds.focusRing,
                  )}
                >
                  <RxOptions groups={groups} codeNames={codeNames} />
                </select>
              </>
            ) : null}
          </div>
          {showActs ? (
            <div ref={actsRef} className={cx('acts relative -mr-2 ml-auto flex flex-none items-center justify-end', actsMin)}>
              {buttons}
              {menu && mode === 'stats' ? (
                <div ref={menuRef} id={menuId} role="menu" aria-label={`${item.title} 메뉴`} onKeyDown={menuKey} className={`${ds.layer} absolute top-full right-0 z-40 mt-1 w-50 p-1.5`}>
                  {menuItems.map((one) => (
                    <button
                      key={one.label}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenu(false)
                        one.run()
                      }}
                      className={MENU_ITEM}
                    >
                      {one.label}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
        {small && tagEls.length > 0 ? (
          <div data-row="tags" className="mt-1 flex flex-wrap items-center gap-1.5">
            {tagEls}
          </div>
        ) : null}
      </div>

      {howOpen && howText !== '' ? (
        <div id={howId} data-part="how" className="mt-2 rounded-st-sm bg-st-canvas px-3 py-2 text-small text-st-ink-2">
          <b className="block font-semibold text-st-ink">어떻게 세나요?</b>
          {howText}
        </div>
      ) : null}

      {body?.kind === 'empty' && body.note.tone === 'need' ? (
        // 넣을 엑셀이 모자라 아직 못 보는 카드 — 노란 글 상자(specs/uis-merge design.md §5-2, 시안 .cnote.need)
        <p data-part="headline" data-tone="need" className={cx('mt-2 rounded-st-sm bg-warning-soft px-3 py-2 text-small text-st-ink-2', faded)}>
          <b className="block font-semibold text-warning">{body.note.title}</b>
          {body.note.text}
        </p>
      ) : body?.kind === 'empty' ? (
        <p data-part="headline" className={cx('mt-1.5 text-body text-st-ink-2', faded)}>
          {body.note.title !== '' ? <b className="mr-1 font-semibold text-st-ink">{body.note.title}</b> : null}
          {body.note.text}
        </p>
      ) : null}

      {ok !== null && (ok.num !== null || ok.phrase !== null || ok.delta !== null) ? (
        <div data-part="headline" className={cx('mt-1.5 flex flex-wrap items-baseline gap-x-3 gap-y-0.5', faded)}>
          {ok.num !== null ? <BigNumber num={ok.num} /> : null}
          {ok.num === null && ok.phrase !== null ? <p className="text-st-15 leading-6 font-semibold text-st-ink">{ok.phrase}</p> : null}
          <Delta delta={ok.delta} now={ok.num?.value ?? null} className="text-small font-semibold" />
          {ok.num !== null && ok.phrase !== null && NUM_WITH_PHRASE.has(item.id) ? <span className="text-small text-st-muted">{ok.phrase}</span> : null}
        </div>
      ) : null}

      {ok !== null && asTable ? (
        <div data-part="viz" className={cx('mt-3 min-w-0', faded)}>
          <Table table={ok.table} sortable expandable={ok.table.children !== undefined} clickRows={false} ctx={ctx} />
        </div>
      ) : ok !== null && shown !== null ? (
        <div data-part="viz" className={cx('mt-3 min-w-0', vizBox(shown), faded)}>
          <CardViz
            viz={shown}
            size={item.size}
            ctx={ctx}
            mode={mode}
            readOnly={readOnly || dim !== null}
            onRow={dim === null ? onRow : undefined}
            onJump={dim === null ? onJump : undefined}
            onToast={dim === null ? onToast : undefined}
            onPick={dim === null ? onPick : undefined}
          />
        </div>
      ) : null}

      {ok !== null && ok.compare !== null && ok.compare !== ''
        ? ok.compare.split('\n').map((line, i) => (
            // 꼬리 줄이 여럿이면(102 머문 시간 두 줄) 첫 줄만 카드 아래로 붙이고 다음 줄은 바로 아래에(시안 .cmp + .cmp)
            <p key={i} data-part="compare" className={cx(i === 0 ? 'mt-auto pt-3' : 'pt-1', 'text-caption text-st-muted', faded)}>
              {line}
            </p>
          ))
        : null}
    </article>
  )
}

function BigNumber({ num }: { num: NonNullable<Ok['num']> }) {
  const parts = numParts(num)
  return (
    <span className={`${longNumber(parts.text) ? 'text-metric not-print:max-lg:text-heading' : 'text-metric'} font-semibold whitespace-nowrap text-st-ink`}>
      <span className="cnt" data-to={Number.isFinite(num.value) ? String(num.value) : undefined} data-digits={num.digits} data-unit={num.unit}>
        {parts.text}
      </span>
      {parts.unit !== '' ? <small className="ml-0.5 text-body font-semibold text-st-ink-2">{parts.unit}</small> : null}
    </span>
  )
}
