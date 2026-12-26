'use client'

import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react'
import { Dialog } from '@/components/consulting/parts/Dialog'
import { ds } from '@/components/ui/classes'
import { itemProblem, keepId, MAX, MAX_CODES, NEW_ITEM, OWN_KINDS, ownSentence, splitWords } from '@/lib/audit/own'
import { findRx, rxNameFor } from '@/lib/precheck/ownDx'
import { dxNameOf, findDx, typedDx } from '@/lib/precheck/sam/dxNames'
import type { OwnCode, OwnItem } from '@/types/auditOwn'
import { Finder, type RxNames } from '../rows/OwnDxForm'
import { useDxNames } from '../useDxNames'
import { INPUT } from './DocsTab'

// 볼 것 더하기 · 고치기 창(specs/audit-own REQ-15601, 시안 ?s=add · add-many): 조건 하나 + 처방 + 이름 · 메모. 무엇을 찾는지 한 문장으로 바로 보인다

const AREA = `${INPUT} w-full px-3 py-2 text-body`
/** 이름을 모르는 처방은 코드로 넣는다. 한글만 적은 것은 이름으로 찾는 글로 본다 */
const TYPED_CODE = /^[0-9A-Z_.!-]{1,20}$/

/** 칸 하나: 왼쪽 이름, 오른쪽 칸. id가 없으면 칸이 여럿이라 이름표로 묶지 않는다 */
export function Field({ label, id, children }: { label: string; id?: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-6 not-print:max-md:grid-cols-1 gap-3">
      {id ? (
        <label htmlFor={id} className="pt-2 text-small font-semibold text-ink">
          {label}
        </label>
      ) : (
        <span className="pt-2 text-small font-semibold text-ink">{label}</span>
      )}
      <div className="col-span-5 not-print:max-md:col-span-1 flex min-w-0 flex-col gap-1.5">{children}</div>
    </div>
  )
}

/** 고른 코드들과 찾는 칸. 찾던 글은 부르는 쪽이 들고 있다(남은 글이 있으면 저장하지 않는다) */
function Codes({ label, placeholder, codes, query, found, empty, onQuery, onChange }: {
  label: string
  placeholder: string
  codes: readonly OwnCode[]
  query: string
  found: readonly OwnCode[]
  empty: string
  onQuery(text: string): void
  onChange(next: OwnCode[]): void
}) {
  const add = (item: OwnCode | undefined) => {
    if (!item) return
    onChange([...codes, { code: item.code, name: item.name }])
    onQuery('')
  }
  const left = found.filter(({ code }) => !codes.some((item) => item.code === code))
  const typed = query.replace(/\s/g, '').toUpperCase()
  return (
    <>
      {codes.length > 0 && (
        <ul aria-label={`넣은 ${label}`} className="flex flex-wrap gap-2">
          {codes.map(({ code, name }) => (
            <li key={code} className="flex items-center gap-1 rounded-control border border-line bg-canvas px-2 py-1 text-small text-ink">
              <span>
                <b className="font-semibold">{code}</b> {name}
              </span>
              <button type="button" aria-label={`${code} 빼기`} className={`cursor-pointer rounded-control px-1 text-muted hover:text-ink ${ds.focusRing}`} onClick={() => onChange(codes.filter((item) => item.code !== code))}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      {codes.length < MAX_CODES ? (
        <Finder
          label={`${label} 찾기`}
          placeholder={placeholder}
          action="넣기"
          query={query}
          found={left}
          empty={found.length > 0 ? '이미 넣었어요.' : empty}
          onQuery={onQuery}
          onEnter={() => add(left.find(({ code }) => code === typed) ?? left[0])}
          onPick={(code) => add(left.find((item) => item.code === code))}
        />
      ) : (
        <p className={ds.help}>{MAX_CODES}개까지 넣을 수 있어요.</p>
      )}
    </>
  )
}

function findCodes(names: RxNames, query: string): OwnCode[] {
  const known = findRx(names, query)
  const typed = query.replace(/\s/g, '').toUpperCase()
  return TYPED_CODE.test(typed) && !known.some(({ code }) => code === typed) ? [...known, { code: typed, name: rxNameFor(names, typed) }] : known
}

export function OwnItemDialog({ item, rxNames, onSave, onClose }: { item: OwnItem | null; rxNames(): Promise<RxNames>; onSave(next: OwnItem): void; onClose(): void }) {
  const [draft, setDraft] = useState<OwnItem>(item ?? NEW_ITEM)
  const [words, setWords] = useState(item?.words.join(', ') ?? '')
  const [times, setTimes] = useState(item?.max ? String(item.max) : '')
  const [query, setQuery] = useState({ codes: '', more: '', dx: '' })
  const [error, setError] = useState<string | null>(null)
  const [names, setNames] = useState<RxNames>({})
  const dxNames = useDxNames()
  const id = useId()
  useEffect(() => {
    let alive = true
    void rxNames().then((next) => {
      if (alive) setNames(next)
    })
    return () => {
      alive = false
    }
    // 창을 열 때 한 번
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const { kind } = draft
  const second = OWN_KINDS.find((one) => one.id === kind)?.more ?? ''
  const pair = kind === 'pair' || kind === 'without'
  /** 지금 조건이 쓰는 칸만 담은 값 */
  const next: OwnItem = {
    ...draft,
    more: pair ? draft.more : [],
    dx: kind === 'dx' ? draft.dx : [],
    words: kind === 'word' ? splitWords(words) : [],
    max: kind === 'many' && /^\d{1,3}$/.test(times.trim()) ? Number(times) : 0,
    name: draft.name.trim(),
    memo: draft.memo.trim(),
  }
  const set = (more: Partial<OwnItem>) => {
    setDraft({ ...draft, ...more })
    setError(null)
  }
  const typing = query.codes + (pair ? query.more : '') + (kind === 'dx' ? query.dx : '')
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const wrong = typing.trim() ? '찾던 것을 [넣기]로 넣거나 지워 주세요.' : itemProblem(next)
    setError(wrong)
    if (wrong) return
    onSave(keepId(item, { ...next, name: next.name || ownSentence(next).slice(0, MAX.name) }))
  }
  const rxEmpty = Object.keys(names).length > 0 ? '맞는 처방이 없어요. 처방 코드로 적어도 돼요.' : '한 번 살펴본 뒤에는 처방 이름으로 찾을 수 있어요. 지금은 처방 코드로 적어 주세요.'
  const rxField = (key: 'codes' | 'more', label: string) => (
    <Codes
      label={label}
      placeholder="처방 이름이나 코드로 찾기"
      codes={draft[key]}
      query={query[key]}
      found={findCodes(names, query[key])}
      empty={rxEmpty}
      onQuery={(text) => setQuery({ ...query, [key]: text })}
      onChange={(codes) => set({ [key]: codes })}
    />
  )
  const ready = itemProblem({ ...next, name: '', memo: '' }) === null
  return (
    <Dialog
      title={item ? '볼 것 고치기' : '볼 것 더하기'}
      width="form"
      onClose={onClose}
      footer={
        <>
          <p className="mr-auto text-small text-muted">우리 의원에만 저장해요.</p>
          <button type="button" className={ds.button.secondary} onClick={onClose}>
            취소
          </button>
          <button type="submit" form={id} className={ds.button.primary}>
            {item ? '저장' : '더하기'}
          </button>
        </>
      }
    >
      <form id={id} onSubmit={submit} className="flex flex-col gap-4">
        <Field label="무엇을 찾을까요">
          <div role="radiogroup" aria-label="무엇을 찾을까요" className="grid grid-cols-2 gap-2 pt-2">
            {OWN_KINDS.map((one) => (
              <label key={one.id} className="flex cursor-pointer items-center gap-2 text-body text-ink">
                <input type="radio" name={`${id}-kind`} className="accent-accent" checked={kind === one.id} onChange={() => set({ kind: one.id })} />
                {one.name}
              </label>
            ))}
          </div>
        </Field>
        <Field label="처방">
          {rxField('codes', '처방')}
          <p className={ds.help}>여러 개 넣으면 그 가운데 하나만 있어도 찾아요. 비급여로 넣은 처방도 찾아요.</p>
        </Field>
        {pair && <Field label={second}>{rxField('more', second)}</Field>}
        {kind === 'dx' && (
          <Field label={second}>
            <Codes
              label="상병"
              placeholder="상병 이름이나 코드로 찾기"
              codes={draft.dx}
              query={query.dx}
              found={typedDx(query.dx).length > 1 ? [] : findDx(dxNames, query.dx)}
              empty={typedDx(query.dx).length > 1 ? '상병은 하나씩 넣어 주세요.' : dxNames ? '맞는 상병이 없어요.' : '상병 이름을 아직 못 불러왔어요. 상병 코드로 적어 주세요.'}
              onQuery={(text) => setQuery({ ...query, dx: text })}
              onChange={(dx) => set({ dx: dx.map(({ code, name }) => ({ code, name: name || dxNameOf(dxNames, code) })) })}
            />
            <p className={ds.help}>앞자리만 넣어도 돼요(M17이면 M170도 맞아요). 하나라도 있으면 괜찮은 것으로 봐요.</p>
          </Field>
        )}
        {kind === 'word' && (
          <Field label={second} id={`${id}-words`}>
            <input
              id={`${id}-words`}
              type="text"
              className={ds.input}
              value={words}
              onChange={(event) => {
                setWords(event.target.value)
                setError(null)
              }}
            />
            <p className={ds.help}>여러 개면 쉼표로 나눠 적어요. 하나라도 차트에 있으면 괜찮은 것으로 봐요.</p>
          </Field>
        )}
        {kind === 'many' && (
          <Field label={second}>
            <div className="flex items-center gap-2 text-body text-ink">
              <input
                type="text"
                inputMode="numeric"
                aria-label="한 달에 몇 번"
                className={`${INPUT} h-11 w-20 px-3 text-body`}
                value={times}
                onChange={(event) => {
                  setTimes(event.target.value)
                  setError(null)
                }}
              />
              번 넘게
            </div>
          </Field>
        )}
        <Field label="이름" id={`${id}-name`}>
          <input id={`${id}-name`} type="text" maxLength={MAX.name} placeholder="안 적으면 찾는 내용을 이름으로 써요" className={ds.input} value={draft.name} onChange={(event) => set({ name: event.target.value })} />
        </Field>
        <Field label="내 메모" id={`${id}-memo`}>
          <textarea id={`${id}-memo`} rows={2} maxLength={MAX.memo} placeholder="어떻게 고칠지 적어 두세요. 안 적어도 돼요." className={AREA} value={draft.memo} onChange={(event) => set({ memo: event.target.value })} />
        </Field>
        <p className={`rounded-control px-4 py-3 text-body ${ready ? 'bg-accent-soft text-ink' : 'bg-canvas text-muted'}`}>{ready ? `${ownSentence(next)}을 찾아요.` : '위 칸을 채우면 무엇을 찾는지 여기에 보여요.'}</p>
        {error && (
          <p role="alert" className={ds.fieldError}>
            {error}
          </p>
        )}
      </form>
    </Dialog>
  )
}
