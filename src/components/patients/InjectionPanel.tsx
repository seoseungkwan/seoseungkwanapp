'use client'

import { useEffect, useId, useImperativeHandle, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from 'react'
import { Icon } from '@/components/common/Icon'
import { useBitCatalog, type BitCatalog, type BitCatalogCall } from '@/components/erp/settings/useBitCatalog'
import { ConfirmDialog } from '@/components/staff/roster/ConfirmDialog'
import { ds } from '@/components/ui/classes'
import { josa } from '@/lib/calendar/josa'
import { errorInfo } from '@/lib/errors'
import { checkInjections, INJECTION_TEXT_MAX, INJECTIONS_MAX, newInjection } from '@/lib/patients/injections'
import type { ErrorCode } from '@/types/errors'
import type { HelperGate } from '@/types/erp'
import type { InjectionCode, InjectionItem } from '@/types/patients'
import { InjectionCodeFinder, type UsedCode } from './InjectionCodeFinder'
import { CheckMark, ErrorLine } from './rows/FollowupRows'
import { INJECTION_READ_FAILED, INJECTION_SAVE_FAILED, type InjectionSettingsHook } from './useInjectionSettings'

// 정기 주사 정하기(specs/plan-count REQ-14908, 승인 시안 docs/mockups/plan-count ?s=inj). 병원이 쓰는 약과 코드, 차트에 적는 이름, 맞는 때를 정한다.
// 고친 것은 [저장] 전에는 이 칸의 React 상태에만 있다. 값 검사와 고칠 글은 lib/patients/injections.ts 한 곳이다. 환자 값은 오지 않는다

/** 여는 단추가 닫을 때도 [닫기]와 같이 묻게 한다 */
export type InjectionPanelHandle = { close(): void }

const TEXT_BUTTON = `inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-control text-small font-medium underline-offset-3 transition hover:underline ${ds.focusRing}`
const FIELD = `rounded-control border border-line-strong bg-surface text-ink ${ds.focusRing}`
const CHIP_LINE = 'flex min-h-7.5 flex-wrap items-center gap-x-2 gap-y-1.5'
const NUMBER_LINE = 'inline-flex flex-wrap items-center gap-1.5'

export function InjectionPanel({
  settings,
  call,
  gate,
  onSaved,
  onClose,
  ref,
}: {
  settings: InjectionSettingsHook
  call: BitCatalogCall
  gate: HelperGate
  /** 저장된 값. 잇는 쪽이 명단을 새로 읽는다 */
  onSaved(items: InjectionItem[]): void
  onClose(): void
  ref?: Ref<InjectionPanelHandle>
}) {
  const titleId = useId()
  const { plan, save, reload } = settings
  const editor = useRef<InjectionPanelHandle>(null)
  useImperativeHandle(ref, () => ({ close: () => (editor.current ? editor.current.close() : onClose()) }), [onClose])

  return (
    <section aria-labelledby={titleId} className="mt-4 rounded-float border border-line-strong bg-surface p-5">
      <h3 id={titleId} className="text-subtitle font-semibold text-ink">
        정기 주사 정하기
      </h3>
      <p className="mt-0.5 text-small text-muted">약과 코드는 병원마다 달라요. 우리 병원에서 쓰는 것으로 바꾸면 그 코드로 환자를 찾아요.</p>
      {plan?.ok ? (
        <Editor ref={editor} saved={plan.items} save={save} call={call} gate={gate} onSaved={onSaved} onClose={onClose} />
      ) : (
        <div className="mt-4 grid justify-items-start gap-4">
          {plan === null ? <p className="text-small text-muted">불러오는 중이에요</p> : <ErrorLine text={INJECTION_READ_FAILED} code={plan.code} onReload={reload} />}
          <button type="button" onClick={onClose} className={ds.button.secondarySmall}>
            닫기
          </button>
        </div>
      )}
    </section>
  )
}

type Wrong = { at: string; text: string }

function Editor({
  saved,
  save,
  call,
  gate,
  onSaved,
  onClose,
  ref,
}: {
  saved: InjectionItem[]
  save: InjectionSettingsHook['save']
  call: BitCatalogCall
  gate: HelperGate
  onSaved(items: InjectionItem[]): void
  onClose(): void
  ref: Ref<InjectionPanelHandle>
}) {
  const root = useRef<HTMLDivElement>(null)
  const [draft, setDraft] = useState(saved)
  const [wrong, setWrong] = useState<Wrong | null>(null)
  const [saving, setSaving] = useState(false)
  const [result, setResult] = useState<'ok' | ErrorCode | null>(null)
  const [asking, setAsking] = useState(false)
  /** 코드 찾기를 연 주사 */
  const [finding, setFinding] = useState<string | null>(null)
  /** 방금 더한 주사(이름 칸에 초점) */
  const [added, setAdded] = useState<string | null>(null)

  // 1년 횟수(closing.codes)는 30초쯤 걸리고 도우미는 한 번에 하나만 한다. 먼저 부르면 찾기가 그만큼 막혀, 첫 찾기 답이 온 뒤에 받는다
  const [asked, setAsked] = useState(false)
  const catalog = useBitCatalog({ call, gate, open: asked })
  const used = catalog.list.phase === 'ready' ? catalog.list.codes : null
  const find = useMemo(() => {
    const ask = catalog.find
    if (ask === null) return null
    return async (text: string) => {
      const answer = await ask(text)
      if ('codes' in answer) setAsked(true)
      return answer
    }
  }, [catalog.find])

  const dirty = JSON.stringify(draft) !== JSON.stringify(saved)
  const close = () => {
    // 저장하는 중이면 묻지 않는다. 닫아도 저장은 끝까지 간다
    if (dirty && !saving) setAsking(true)
    else onClose()
  }
  useImperativeHandle(ref, () => ({ close }))

  function change(next: InjectionItem[]) {
    setDraft(next)
    setWrong(null)
    setResult(null)
  }
  const patch = (id: string, part: Partial<InjectionItem>) => change(draft.map((item) => (item.id === id ? { ...item, ...part } : item)))

  function add() {
    const item = newInjection(draft)
    change([...draft, item])
    setAdded(item.id)
  }
  function remove(id: string) {
    change(draft.filter((item) => item.id !== id))
    // 더하기가 지운 번호를 다시 쓸 수 있다. 열어 둔 찾기가 새 주사에 열리지 않게 닫는다
    if (finding === id) setFinding(null)
    root.current?.querySelector<HTMLElement>('[data-spot="add"]')?.focus()
  }

  async function submit() {
    if (saving) return
    const checked = checkInjections(draft)
    setResult(null)
    if (!checked.ok) {
      setWrong(checked)
      root.current?.querySelector<HTMLElement>(`[data-item="${checked.at}"] [data-spot="label"]`)?.focus()
      return
    }
    setSaving(true)
    const answer = await save(checked.items)
    setSaving(false)
    setResult(answer)
    if (answer !== 'ok') return
    setDraft(checked.items)
    onSaved(checked.items)
  }

  return (
    <div ref={root}>
      <fieldset disabled={saving} className="m-0 min-w-0 border-0 p-0">
        <ul className="mt-4 list-none border-t border-line">
          {draft.map((item) => (
            <Item
              key={item.id}
              item={item}
              fresh={item.id === added}
              wrong={wrong?.at === item.id ? wrong.text : null}
              finding={finding === item.id}
              onFinding={(open) => setFinding(open ? item.id : null)}
              onChange={(part) => patch(item.id, part)}
              onRemove={() => remove(item.id)}
              catalog={{ find, waiting: gate === 'wait', used }}
            />
          ))}
        </ul>
        <div className="mt-4">
          <button type="button" data-spot="add" disabled={draft.length >= INJECTIONS_MAX} onClick={add} className={ds.button.secondarySmall}>
            <Icon name="plus" size={16} />
            다른 주사 더하기
          </button>
        </div>
      </fieldset>
      <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">
        <button type="button" aria-busy={saving || undefined} onClick={() => void submit()} className={ds.button.primarySmall}>
          저장
        </button>
        <button type="button" onClick={close} className={ds.button.secondarySmall}>
          닫기
        </button>
        <p className="text-small text-muted">저장하면 이 병원 컴퓨터 모두에 적용돼요. 코드를 바꾸면 지난 기록을 한 번 다시 읽어요.</p>
        <p role="status" className="text-small font-medium text-positive">
          {result === 'ok' ? '저장했어요' : ''}
        </p>
      </div>
      {result !== null && result !== 'ok' && (
        <div role="alert" className="mt-2">
          <ErrorLine text={`${INJECTION_SAVE_FAILED}. ${errorInfo(result).fix}`} code={result} />
        </div>
      )}
      {asking && (
        <ConfirmDialog
          title="저장하지 않은 바뀜을 버릴까요?"
          body="정기 주사 정하기에서 바꾼 것을 아직 저장하지 않았어요. [버리기]를 누르면 마지막에 저장한 설정으로 돌아가요."
          confirmLabel="버리기"
          busy={false}
          onConfirm={onClose}
          onCancel={() => setAsking(false)}
        />
      )}
    </div>
  )
}

// ── 주사 하나 ────────────────────────────────────────────

type Catalog = { find: BitCatalog['find']; waiting: boolean; used: readonly UsedCode[] | null }

function Item({
  item,
  fresh,
  wrong,
  finding,
  onFinding,
  onChange,
  onRemove,
  catalog,
}: {
  item: InjectionItem
  fresh: boolean
  wrong: string | null
  finding: boolean
  onFinding(open: boolean): void
  onChange(part: Partial<InjectionItem>): void
  onRemove(): void
  catalog: Catalog
}) {
  const root = useRef<HTMLLIElement>(null)
  const [naming, setNaming] = useState(false)
  // 누른 것이 사라지는 일(칩 빼기 · 찾기 닫기 · 이름 넣기) 뒤에는 그 줄의 넣기 단추나 칸으로 초점을 옮긴다
  const next = useRef<'code' | 'word' | null>(null)
  useEffect(() => {
    if (next.current === null) return
    root.current?.querySelector<HTMLElement>(`[data-spot="${next.current}"]`)?.focus()
    next.current = null
  })

  const { label, enabled, codes, words, times, gapDays, months } = item
  const called = label.trim() || '주사'
  const several = times > 1

  function setCodes(list: InjectionCode[]) {
    next.current = 'code'
    onChange({ codes: list })
  }
  function closeFinder() {
    next.current = 'code'
    onFinding(false)
  }
  function setWords(list: string[]) {
    next.current = 'word'
    onChange({ words: list })
  }
  function addWord(text: string, stay: boolean) {
    setNaming(false)
    if (stay) next.current = 'word'
    const word = text.trim()
    if (word && !words.some((one) => one.toLowerCase() === word.toLowerCase())) onChange({ words: [...words, word] })
  }

  return (
    <li ref={root} data-item={item.id} className="border-b border-line py-5">
      <div className="flex items-center gap-3">
        <label className="inline-flex cursor-pointer">
          <span className={ds.checkboxWrap}>
            <input type="checkbox" aria-label={`${called} 쓰기`} checked={enabled} onChange={(event) => onChange({ enabled: event.target.checked })} className={ds.checkbox} />
            <CheckMark />
          </span>
        </label>
        <input
          type="text"
          data-spot="label"
          aria-label="주사 이름"
          aria-invalid={wrong !== null || undefined}
          autoComplete="off"
          autoFocus={fresh}
          maxLength={INJECTION_TEXT_MAX}
          value={label}
          onChange={(event) => onChange({ label: event.target.value })}
          className={`${FIELD} h-9 w-50 px-3 text-body font-semibold`}
        />
        <button type="button" aria-label={`${called} 지우기`} onClick={onRemove} className={`${TEXT_BUTTON} ml-auto text-muted`}>
          지우기
        </button>
      </div>
      <div className="mt-3.5 grid grid-cols-[116px_minmax(0,1fr)] items-start gap-x-4 gap-y-3 pl-7 text-small text-ink">
        <Line name="비트 처방코드">
          <div className={CHIP_LINE}>
            {codes.map(({ code, name }) => (
              <Chip key={code} code={code} name={name} onRemove={() => setCodes(codes.filter((one) => one.code !== code))} />
            ))}
            {!finding && <AddButton spot="code" text="코드 넣기" onClick={() => onFinding(true)} />}
          </div>
          {finding && (
            <InjectionCodeFinder
              {...catalog}
              have={codes}
              onPick={(code) => {
                setCodes([...codes, code])
                closeFinder()
              }}
              onClose={closeFinder}
            />
          )}
        </Line>
        <Line name="차트에 적는 이름">
          <div className={CHIP_LINE}>
            {words.map((word) => (
              <Chip key={word} name={word} onRemove={() => setWords(words.filter((one) => one !== word))} />
            ))}
            {naming ? <WordField onDone={addWord} /> : <AddButton spot="word" text="이름 넣기" onClick={() => setNaming(true)} />}
          </div>
        </Line>
        <Line name="맞는 횟수">
          <div className={NUMBER_LINE}>
            <NumberField label="횟수" value={times} onChange={(value) => onChange({ times: value })} />번
            {several && (
              <>
                {' · '}
                <NumberField label="간격" value={gapDays} onChange={(value) => onChange({ gapDays: value })} />
                일마다
              </>
            )}
          </div>
        </Line>
        <Line name="다시 맞는 때">
          <div className={NUMBER_LINE}>
            {several ? `${times}번 다 맞고 ` : '맞고 '}
            <NumberField label="달 수" value={months} onChange={(value) => onChange({ months: value })} />달 뒤
          </div>
        </Line>
      </div>
      {enabled && <Meaning item={item} />}
      {wrong !== null && (
        <p role="alert" className="mt-2 ml-7 text-small font-medium text-negative">
          {wrong}
        </p>
      )}
    </li>
  )
}

const Line = ({ name, children }: { name: string; children: ReactNode }) => (
  <>
    <span className="pt-1.25 font-semibold">{name}</span>
    <div className="min-w-0">{children}</div>
  </>
)

const AddButton = ({ spot, text, onClick }: { spot: 'code' | 'word'; text: string; onClick(): void }) => (
  <button type="button" data-spot={spot} onClick={onClick} className={`${TEXT_BUTTON} text-accent`}>
    <Icon name="plus" size={14} />
    {text}
  </button>
)

function Chip({ code, name, onRemove }: { code?: string; name: string; onRemove(): void }) {
  return (
    <span className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-control border border-line bg-canvas pr-1 pl-2.5 whitespace-nowrap">
      {code !== undefined && <code className="font-sans font-semibold">{code}</code>}
      {name !== '' && <span className="truncate">{name}</span>}
      <button type="button" aria-label={`${name || code} 빼기`} onClick={onRemove} className={`inline-grid size-5 flex-none cursor-pointer place-items-center rounded-control text-muted hover:bg-line hover:text-ink ${ds.focusRing}`}>
        <Icon name="x" size={12} />
      </button>
    </span>
  )
}

/** 숫자만 받는다. 빈 칸은 NaN으로 두어 [저장] 때 검사가 고칠 글을 낸다 */
function NumberField({ label, value, onChange }: { label: string; value: number; onChange(value: number): void }) {
  return (
    <input
      type="text"
      inputMode="numeric"
      aria-label={label}
      autoComplete="off"
      maxLength={2}
      value={Number.isNaN(value) ? '' : value}
      onChange={(event) => {
        const digits = event.target.value.replace(/\D/g, '')
        onChange(digits === '' ? NaN : Number(digits))
      }}
      className={`${FIELD} h-8 w-13 px-2 text-center text-small`}
    />
  )
}

/** 차트 이름 하나 적는 칸. Enter나 칸을 떠나면 넣고 Esc면 버린다 */
function WordField({ onDone }: { onDone(text: string, stay: boolean): void }) {
  // Enter · Esc로 끝낸 뒤 칸이 사라지며 오는 blur가 또 넣지 않게
  const done = useRef(false)
  function finish(text: string, stay: boolean) {
    if (done.current) return
    done.current = true
    onDone(text, stay)
  }
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || (event.key !== 'Enter' && event.key !== 'Escape')) return
    event.preventDefault()
    event.stopPropagation()
    finish(event.key === 'Enter' ? event.currentTarget.value : '', true)
  }
  return (
    <input
      type="text"
      aria-label="차트에 적는 이름"
      autoComplete="off"
      autoFocus
      maxLength={INJECTION_TEXT_MAX}
      onKeyDown={onKeyDown}
      onBlur={(event) => finish(event.currentTarget.value, false)}
      className={`${FIELD} h-7 w-35 px-2.5 text-small`}
    />
  )
}

// ── 설명 ────────────────────────────────────────────────

const shown = (value: number) => (Number.isNaN(value) ? '–' : value)

/** 이렇게 정하면 무엇이 되는지. 차트 이름이 없으면 F/U에 넣을 수 없어 그 문장을 빼고, 코드가 없으면 찾을 분이 없어 아무 말도 하지 않는다 */
function Meaning({ item: { codes, words, times, gapDays, months } }: { item: InjectionItem }) {
  const all = codes.map(({ code }) => code).join(' · ')
  if (all === '') return null
  const several = times > 1
  return (
    <p data-mean className="mt-3.5 ml-7 rounded-control bg-canvas px-3 py-2.5 text-small text-ink-2">
      {several && words.length > 0 && (
        <>
          차트에 <Strong>&quot;{words[0]} 1차&quot;</Strong>라고 적으면 {shown(gapDays)}일 뒤 2차를 F/U 명단에 넣어요.{' '}
        </>
      )}
      <Strong>{several ? `${times}차까지 맞은 분` : `${all}${josa(all, '을/를')} 맞은 분`}</Strong>은 {shown(months)}달 뒤 이 명단에 나와요.
    </p>
  )
}
const Strong = ({ children }: { children: ReactNode }) => <b className="font-semibold text-ink">{children}</b>
