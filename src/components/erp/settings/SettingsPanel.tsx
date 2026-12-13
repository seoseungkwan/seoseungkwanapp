'use client'

import Link from 'next/link'
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { MAX_CODES, MAX_ETC_NAME, bitProblems, readBitSettings, readUisSettings, uisProblems } from '@/lib/erp/settings'
import type { UisCodeRow } from '@/lib/erp/uisDay'
import { EXCLUDE_KEYS, GROUP_NAMES, RSV_NAMES, RSV_ROWS, type EtcKey, type GroupKey, type RsvRow } from '@/types/closing'
import type { BitErpSettings, SettingProblem, UisErpSettings } from '@/types/erp'
import { CodeLine, type FindRow, type FindSource } from './CodeLine'
import { ABOUT, Band, Captioned, Row, Rows, SectionBox, SMALL_FIELD } from './parts'
import { AmountLines, EXCLUDE_LEAD, ExcludeLines } from './Rules'
import { lineOf, OVERLAP, RESERVATION, SECTIONS_BIT, SECTIONS_UIS, TREATMENT_TITLE, UIS_LINE_NAMES, uisLines } from './sections'
import { amountTail, bitSourceLine, FIRST_TIME, leadText, OLD_HELPER, qtyTail, SAVE, UIS_TYPE_NOTE, uisSourceLine, visitsTail, withoutList } from './texts'
import type { BitCatalog, BitCatalogList } from './useBitCatalog'
import { useDraft } from './useDraft'

// ERP 마감 탭 [코드 설정](specs/erp-tab REQ-11413, 승인 시안 docs/mockups/erp-tab/index.html settings).
// 비트 = 묶음 넷(코드 줄 밑에 매출로 셀 코드 · 읽지 않을 처방) · 예약 · 씨암 · SONO 같이 받은 진료, 의사랑 = 묶음 넷에 건수 · 매출 코드 따로.
// 저장한 값 읽기 · 저장 · 도우미 · 나갈 때 묻기는 묶는 화면이 한다: 저장은 onSave(되면 saved와 firstTime을 새 값으로 바꿔 준다), 바뀜은 onDirty.
// PC 화면만(폰 전용 모양 없음)

type Common<S> = {
  saved: S
  /** 저장한 적 없음 → '처음 한 번' 띠 */
  firstTime: boolean
  /** 다듬고 검사를 지난 설정. 실패하면 ErpStorageError로 거절한다 */
  onSave: (next: S) => Promise<void>
  /** 저장하지 않은 바뀜이 있나(처음 한 번 false, 그 뒤 바뀔 때마다) */
  onDirty: (dirty: boolean) => void
}
type BitProps = Common<BitErpSettings> & { emr: 'bit'; catalog: BitCatalog }
type UisProps = Common<UisErpSettings> & {
  emr: 'uisarang'
  /** 넣은 기간별처방통계의 코드(uisCodes) */
  catalog: readonly UisCodeRow[]
}
export type SettingsPanelProps = BitProps | UisProps

export function SettingsPanel(props: SettingsPanelProps) {
  return props.emr === 'bit' ? <BitSettings {...props} /> : <UisSettings {...props} />
}

const isEtc = (key: GroupKey): key is EtcKey => key === 'etc1' || key === 'etc2' || key === 'etc3' || key === 'etc4'
const textsOf = (problems: readonly SettingProblem[], row: SettingProblem['row']) => problems.filter((problem) => problem.row === row).map(({ text }) => text)

/** 찾기 칸은 화면에서 하나만 열린다 */
function useLine() {
  const [line, setLine] = useState<string | null>(null)
  const at = (key: string) => ({ open: line === key, onOpen: () => setLine(key), onClose: () => setLine(null) })
  return { line, setLine, at }
}

// ── 비트 ──────────────────────────────────────────────

function BitSettings({ saved, firstTime, catalog, onSave, onDirty }: BitProps) {
  const { line, setLine, at } = useLine()
  const form = useDraft({ saved, clean: readBitSettings, problemsOf: bitProblems, onSave, onDirty, onDone: () => setLine(null) })
  const { draft, change, problems } = form
  const { list, find, nameOf } = catalog
  const overlapName = useId()

  const codeRows = useMemo((): FindRow[] | null => (list.phase === 'ready' ? list.codes.map(({ code, name, visits }) => ({ value: code, name, tail: visitsTail(visits) })) : null), [list])
  const codes: FindSource = list.phase === 'ready' ? { kind: 'list', rows: codeRows ?? [] } : withoutList(list, 'code')
  const memos: FindSource = list.phase === 'ready' ? { kind: 'list', rows: list.kinds.map(({ kind, name }) => ({ value: kind, name, tail: '' })) } : withoutList(list, 'memo')
  const memoName = (memo: string) => (list.phase === 'ready' ? (list.kinds.find(({ kind }) => kind === memo)?.name ?? null) : null)
  // 코드 줄 밑 규칙은 비트에 등록된 코드 전부에서 찾는다. 목록을 받는 동안은 도우미가 바빠 기다린다
  const registered: FindSource = find === null || list.phase === 'finding' || list.phase === 'loading' ? codes : { kind: 'ask', ask: find, backup: codeRows }
  const listed = useMemo(() => codeRows?.map(({ value }) => value) ?? [], [codeRows])
  const rules = { settings: draft, onChange: change, source: registered, nameOf, line, onLine: setLine }

  const pick = (key: GroupKey, next: string[]) => change({ ...draft, picks: { ...draft.picks, [key]: next } })
  const reserve = (row: RsvRow, next: string[]) => change({ ...draft, reservations: { ...draft.reservations, [row]: next } })

  return (
    <Frame emr="bit" firstTime={firstTime} source={<BitSource list={list} onRetry={catalog.retry} />} form={form}>
      {SECTIONS_BIT.map(({ title, about, rows }) => (
        <SectionBox key={title} title={title} about={about}>
          {title === TREATMENT_TITLE && <p className={ABOUT}>{EXCLUDE_LEAD}</p>}
          <Rows>
            {rows.map(({ key, where }) => (
              <Row key={key} label={GROUP_NAMES[key]} name={GROUP_NAMES[key]} where={where}>
                {isEtc(key) && <EtcName value={draft.etcNames[key]} problems={textsOf(problems, key)} onChange={(name) => change({ ...draft, etcNames: { ...draft.etcNames, [key]: name } })} />}
                <CodeLine what="code" label={GROUP_NAMES[key]} values={draft.picks[key] ?? []} nameOf={nameOf} source={codes} max={MAX_CODES} onChange={(next) => pick(key, next)} {...at(lineOf.bit(key))} />
                {(key === 'carm' || key === 'sono') && <AmountLines group={key} {...rules} />}
                {EXCLUDE_KEYS.includes(key) && <ExcludeLines group={key} listed={listed} {...rules} />}
              </Row>
            ))}
          </Rows>
        </SectionBox>
      ))}
      <SectionBox title={RESERVATION.title} about={RESERVATION.about}>
        <Rows>
          {RSV_ROWS.map((row) => (
            <Row key={row} label={`예약 ${RSV_NAMES[row]}`} name={RSV_NAMES[row]} where={RESERVATION.where(RSV_NAMES[row])}>
              <CodeLine what="memo" label={`예약 ${RSV_NAMES[row]}`} values={draft.reservations[row] ?? []} nameOf={memoName} source={memos} onChange={(next) => reserve(row, next)} {...at(lineOf.memo(row))} />
              {textsOf(problems, row).map((text) => (
                <p key={text} data-problem tabIndex={-1} className={PROBLEM}>
                  {text}
                </p>
              ))}
            </Row>
          ))}
        </Rows>
      </SectionBox>
      <SectionBox title={OVERLAP.title} about={OVERLAP.about}>
        <div role="radiogroup" aria-label={OVERLAP.title} className="mt-1.5 flex flex-wrap gap-x-5 gap-y-2 text-body text-ink">
          {OVERLAP.choices.map(({ value, name }) => (
            <label key={value} className="inline-flex cursor-pointer items-center gap-1.5">
              <input type="radio" name={overlapName} value={value} checked={draft.overlap === value} onChange={() => change({ ...draft, overlap: value })} className={`m-0 size-4 cursor-pointer accent-accent ${ds.focusRing}`} />
              {name}
            </label>
          ))}
        </div>
      </SectionBox>
    </Frame>
  )
}

/** 어디에서 찾나 한 줄. 옛 도우미면 업데이트 띠, 못 받았으면 까닭과 [다시 불러오기] */
function BitSource({ list, onRetry }: { list: BitCatalogList; onRetry: () => void }) {
  if (list.phase === 'off' && list.old) {
    return (
      <Band
        title={OLD_HELPER.title}
        text={OLD_HELPER.text}
        action={
          <Link href="/claim/setup" className={`${ds.button.secondarySmall} no-underline`}>
            <Icon name="monitor" size={14} />
            비트 PC 연결
          </Link>
        }
      />
    )
  }
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <p className={list.phase === 'failed' ? 'text-small text-negative' : SOURCE_LINE}>{bitSourceLine(list)}</p>
      {list.phase === 'failed' && (
        <button type="button" onClick={onRetry} className={ds.button.secondarySmall}>
          다시 불러오기
        </button>
      )}
    </div>
  )
}

// ── 의사랑 ────────────────────────────────────────────

function UisSettings({ saved, firstTime, catalog, onSave, onDirty }: UisProps) {
  const { setLine, at } = useLine()
  const form = useDraft({ saved, clean: readUisSettings, problemsOf: uisProblems, onSave, onDirty, onDone: () => setLine(null) })
  const { draft, change, problems } = form

  const names = useMemo(() => new Map(catalog.map(({ code, name }) => [code.toUpperCase(), name])), [catalog])
  const nameOf = (code: string) => names.get(code.toUpperCase()) ?? null
  const sources = useMemo((): Record<'count' | 'sales', FindSource> => {
    const none: FindSource = { kind: 'type', note: UIS_TYPE_NOTE }
    if (catalog.length === 0) return { count: none, sales: none }
    return {
      count: { kind: 'list', rows: catalog.map(({ code, name, qty }) => ({ value: code, name, tail: qtyTail(qty) })) },
      sales: { kind: 'list', rows: catalog.map(({ code, name, amount }) => ({ value: code, name, tail: amountTail(amount) })) },
    }
  }, [catalog])

  return (
    <Frame emr="uisarang" firstTime={firstTime} source={<p className={SOURCE_LINE}>{uisSourceLine(catalog.length)}</p>} form={form}>
      {SECTIONS_UIS.map(({ title, about, rows }) => (
        <SectionBox key={title} title={title} about={about}>
          <Rows>
            {rows.map(({ key, where }) => (
              <Row key={key} label={GROUP_NAMES[key]} name={GROUP_NAMES[key]} where={where}>
                {isEtc(key) && <EtcName value={draft.etcNames[key]} problems={textsOf(problems, key)} onChange={(name) => change({ ...draft, etcNames: { ...draft.etcNames, [key]: name } })} />}
                {uisLines(key).map((kind) => {
                  const part = kind === 'count' ? 'counts' : 'sales'
                  const picked: Partial<Record<GroupKey, string[]>> = draft[part]
                  return (
                    <Captioned key={kind} name={UIS_LINE_NAMES[kind]} line={lineOf.uis(key, kind)}>
                      <CodeLine
                        what="code"
                        label={`${GROUP_NAMES[key]} ${kind === 'count' ? '건수' : '매출'}로 셀`}
                        values={picked[key] ?? []}
                        nameOf={nameOf}
                        source={sources[kind]}
                        max={MAX_CODES}
                        onChange={(next) => change({ ...draft, [part]: { ...picked, [key]: next } })}
                        {...at(lineOf.uis(key, kind))}
                      />
                    </Captioned>
                  )
                })}
              </Row>
            ))}
          </Rows>
        </SectionBox>
      ))}
    </Frame>
  )
}

// ── 함께 쓰는 것 ──────────────────────────────────────

const SOURCE_LINE = 'text-small text-muted'
const PROBLEM = 'scroll-mb-20 rounded-control text-caption font-medium text-negative focus:outline-hidden'

/** 기타 줄이 들어갈 ERP 줄 이름. 이름 검사에 걸린 글은 바로 아래에 */
function EtcName({ value, problems, onChange }: { value: string; problems: readonly string[]; onChange: (name: string) => void }) {
  const id = useId()
  const bad = problems.length > 0
  return (
    <div className="grid gap-1">
      <label className="flex items-center gap-2 text-small text-ink-2">
        ERP 줄 이름
        <input
          type="text"
          value={value}
          maxLength={MAX_ETC_NAME}
          placeholder="예: 크라이오"
          autoComplete="off"
          data-problem={bad ? true : undefined}
          aria-invalid={bad}
          aria-describedby={bad ? id : undefined}
          onChange={(event) => onChange(event.target.value)}
          className={`${SMALL_FIELD} w-45 scroll-mb-20`}
        />
      </label>
      {bad && (
        <p id={id} className={PROBLEM}>
          {problems.join(' ')}
        </p>
      )}
    </div>
  )
}

type FrameProps = {
  emr: 'bit' | 'uisarang'
  firstTime: boolean
  source: ReactNode
  form: { dirty: boolean; problems: readonly SettingProblem[]; attempt: number; busy: boolean; error: string | null; done: boolean; save: () => Promise<void> }
  children: ReactNode
}

/** 띠 · 안내 두 줄 · 묶음들 · 저장 줄(화면 아래에 붙음) · 쪽지 */
function Frame({ emr, firstTime, source, form, children }: FrameProps) {
  const { dirty, problems, attempt, busy, error, done, save } = form
  const root = useRef<HTMLDivElement>(null)
  // 고칠 것이 있어 저장하지 않았으면 첫 고칠 줄로 간다
  useEffect(() => {
    if (attempt > 0) root.current?.querySelector<HTMLElement>('[data-problem]')?.focus()
  }, [attempt])
  const trouble = problems.length > 0 ? SAVE.stopped : error

  return (
    <div ref={root} className="grid gap-4">
      {firstTime && <Band title={FIRST_TIME.title} text={FIRST_TIME.text} />}
      <div className="grid gap-1">
        <p className="max-w-215 text-body text-ink-2">{leadText(emr)}</p>
        <div aria-live="polite">{source}</div>
      </div>
      {children}
      <div className="sticky bottom-0 z-5 flex flex-wrap items-center justify-end gap-x-4 gap-y-2 border-t border-line bg-surface py-3">
        <div className="min-w-0 flex-1 text-small text-ink-2">
          {trouble !== null && (
            <p role="alert" className="font-medium text-negative">
              {trouble}
            </p>
          )}
          <p>
            {dirty && <b className="font-semibold text-warning">{SAVE.dirty}</b>} {SAVE.line}
          </p>
        </div>
        <button type="button" disabled={!dirty} aria-busy={busy} onClick={() => void save()} className={ds.button.primary}>
          저장
        </button>
      </div>
      <div role="status" className="pointer-events-none fixed bottom-6 left-1/2 z-60 w-max max-w-[calc(100%-32px)] -translate-x-1/2">
        {done && (
          <p className="flex items-center gap-3 rounded-control bg-ink px-4 py-2.5 text-small text-surface shadow-float">
            <b className="inline-flex items-center gap-2 font-semibold">
              <span className="inline-grid size-4.5 place-items-center rounded-full bg-positive">
                <Icon name="check" size={12} />
              </span>
              {SAVE.done}
            </b>
            <span className="text-surface/80">{SAVE.doneNote}</span>
          </p>
        )}
      </div>
    </div>
  )
}
