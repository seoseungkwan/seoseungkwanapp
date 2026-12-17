'use client'

import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { ds } from '@/components/ui/classes'
import { findRx, MAX_OWN_DX, OWN_CODE, OWN_GRADE_LABEL, OWN_GRADES, type OwnRule } from '@/lib/precheck/ownDx'
import { dxNameOf, findDx, typedDx } from '@/lib/precheck/sam/dxNames'
import type { OwnGrade } from '@/types/sam'
import { useDxNames } from '../useDxNames'

// 처방별 필요 상병 고르는 칸(specs/claim-own-dx REQ-15201 · REQ-15204, specs/claim-easy REQ-15304, 시안 3): 처방 · 상병을 이름이나 코드로 찾아 넣고 없을 때 보일 자리를 고른다.
// 받은 값과 콜백만 쓴다(저장은 부르는 쪽이 한다). 저장하는 것은 코드와 등급뿐이고 이름은 화면에만 있다

/**
 * 처음 값. codes가 비었으면 처방부터 고른다. 여럿이면(한 경고에 걸린 처방들) 같은 규칙을 처방마다 저장한다.
 * plus = 기본 기준에 더하는 규칙(dx는 더한 상병만). base = 화면에 보일 기본 기준의 상병(통과 기준의 예시, 경고 줄에서 열 때만 안다)
 */
export type OwnDxStart = { codes: readonly string[]; name?: string; base?: readonly string[]; dx: readonly string[]; grade: OwnGrade; plus?: true }
/** 저장: 잘 되면 null, 아니면 보일 글 */
export type OwnDxSave = (rules: readonly OwnRule[]) => Promise<string | null>
/** 처방 코드 → 이름(이번 점검 자료) */
export type RxNames = Readonly<Record<string, string>>

const FIRST = 3
const link = `cursor-pointer rounded-control text-small font-medium text-accent underline-offset-3 hover:underline ${ds.focusRing}`

/** 찾는 칸과 후보 목록. Enter는 저장이 아니라 첫 후보(코드를 적었으면 그 코드들)를 넣는다 */
function Finder({ label, placeholder, action, query, found, empty, onQuery, onEnter, onPick }: {
  label: string
  placeholder: string
  action: string
  query: string
  found: readonly { code: string; name: string }[]
  empty: ReactNode
  onQuery(text: string): void
  onEnter(): void
  onPick(code: string): void
}) {
  return (
    <div className="flex flex-col gap-1">
      <input
        type="search"
        aria-label={label}
        placeholder={placeholder}
        autoComplete="off"
        className={ds.input}
        value={query}
        onChange={(event) => onQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
          event.preventDefault()
          onEnter()
        }}
      />
      {query.trim() !== '' &&
        (found.length ? (
          <ul className="max-h-64 overflow-y-auto rounded-control border border-line bg-surface">
            {found.map(({ code, name }) => (
              <li key={code} className="border-b border-line last:border-b-0">
                <button type="button" className={`flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-small text-ink hover:bg-accent-soft ${ds.focusRing}`} onClick={() => onPick(code)}>
                  <b className="font-semibold">{code}</b> <span className="min-w-0 flex-1 break-words">{name}</span> <span className="shrink-0 font-medium text-accent">{action}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className={ds.help}>{empty}</p>
        ))}
    </div>
  )
}

export function OwnDxForm({ start, rxNames = {}, saveLabel = '저장', onSave, onCancel }: { start: OwnDxStart; rxNames?: RxNames; saveLabel?: string; onSave: OwnDxSave; onCancel: () => void }) {
  const names = useDxNames()
  const [rx, setRx] = useState({ codes: start.codes, name: start.name ?? '' })
  const [rxQuery, setRxQuery] = useState('')
  const base = start.base ?? []
  const [plus, setPlus] = useState(start.plus === true)
  const [dx, setDx] = useState<readonly string[]>([...new Set(start.dx)].filter((code) => !base.includes(code)))
  const [query, setQuery] = useState('')
  const [all, setAll] = useState(false)
  const [grade, setGrade] = useState<OwnGrade>(start.grade)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const id = useId()

  // 자료에 없는 처방도 코드로 쓸 수 있다. 한글만 적은 것은 이름으로 찾는 글로 본다(찾은 것이 없을 때만 코드로 낸다)
  const typedRx = rxQuery.replace(/\s/g, '').toUpperCase()
  const knownRx = findRx(rxNames, rxQuery)
  const rxFound =
    OWN_CODE.test(typedRx) && !knownRx.some(({ code }) => code === typedRx) && (!knownRx.length || /^[\x21-\x7e]+$/.test(typedRx)) ? [...knownRx, { code: typedRx, name: '' }] : knownRx
  const pickRx = (code: string) => {
    setRx({ codes: [code], name: rxFound.find((item) => item.code === code)?.name ?? '' })
    setRxQuery('')
    setError(null)
  }

  const found = findDx(names, query)
  const add = (codes: readonly string[]) => {
    if (!codes.length) return
    setDx((now) => [...new Set([...now, ...codes])])
    setAll((now) => now || dx.length + codes.length > FIRST) // 방금 넣은 것이 접힌 쪽에 숨지 않게
    setQuery('')
    setError(null)
  }
  const shown = all ? dx : dx.slice(0, FIRST)
  const label = (code: string) => `${code} ${dxNameOf(names, code)}`.trim()
  /** 기본 기준을 끄면 그 상병들을 꼬리표로 내려 고를 수 있게 하고, 다시 켜면 거둔다 */
  const switchPlus = (on: boolean) => {
    setPlus(on)
    setDx(on ? dx.filter((code) => !base.includes(code)) : [...new Set([...base, ...dx])])
    setError(null)
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (saving) return
    const typed = typedDx(query)
    const wanted = [...new Set([...dx, ...typed])]
    // 더한 상병 없이 등급만 바꾼 것: 짝은 상병이 있어야 저장되므로 이미 통과하는 기본 기준의 상병을 적는다
    const list = plus && !wanted.length && grade !== start.grade ? [...base] : wanted
    const wrong = !rx.codes.length
      ? '처방을 먼저 골라 주세요.'
      : query.trim() && !typed.length
        ? '찾던 상병을 [넣기]로 넣거나 지워 주세요.'
        : !list.length
          ? '상병을 하나 이상 넣어 주세요.'
          : list.length > MAX_OWN_DX
            ? `상병은 ${MAX_OWN_DX}개까지 넣을 수 있어요.`
            : null
    setError(wrong)
    if (wrong) return
    add(typed)
    setSaving(true)
    const failed = await onSave(rx.codes.map((code) => ({ code, dx: list, grade, ...(plus ? { plus } : {}) })))
    setSaving(false)
    setError(failed)
  }

  return (
    <form aria-label="처방별 필요 상병" onSubmit={(event) => void submit(event)} className="flex flex-col gap-3 rounded-control border border-line bg-canvas px-3 py-3">
      {rx.codes.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-body text-ink">
            <b className="font-semibold">{rx.name || rx.codes.join(' · ')}</b>
            {rx.name && <span className="text-small text-muted"> {rx.codes.join(' · ')}</span>}
          </p>
          {!start.codes.length && (
            <button type="button" className={link} onClick={() => setRx({ codes: [], name: '' })}>
              바꾸기
            </button>
          )}
        </div>
      ) : (
        <Finder
          label="처방 찾기"
          placeholder="처방 이름이나 코드"
          action="고르기"
          query={rxQuery}
          found={rxFound}
          empty="맞는 처방이 없어요. 자료를 불러오면 그 기간의 처방을 이름으로 찾을 수 있어요."
          onQuery={setRxQuery}
          onEnter={() => rxFound.length && pickRx(rxFound.find(({ code }) => code === typedRx)?.code ?? rxFound[0].code)}
          onPick={pickRx}
        />
      )}

      <div className="flex flex-col gap-2">
        <span className="text-small text-ink-2">이 가운데 하나만 있으면 통과</span>
        {start.plus && (
          <label className="flex cursor-pointer items-start gap-2 text-small text-ink">
            <input type="checkbox" className="mt-0.5 accent-accent" checked={plus} onChange={(event) => switchPlus(event.target.checked)} />
            <span>
              기본 기준에 맞아도 통과
              {base.length > 0 && (
                <span className="text-muted">
                  {' '}
                  ({base.slice(0, FIRST).map(label).join(' · ')}
                  {base.length > FIRST && ` 외 ${base.length - FIRST}개`})
                </span>
              )}
            </span>
          </label>
        )}
        {start.plus && !plus && <p className={ds.help}>아래 넣은 상병만 통과해요. 지금 통과하던 환자도 새로 걸릴 수 있어요.</p>}
        {dx.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <ul aria-label="넣은 상병" className="contents">
              {shown.map((code) => (
                <li key={code} className="flex items-center gap-1 rounded-control border border-line bg-surface px-2 py-1 text-small text-ink">
                  <span>{label(code)}</span>
                  <button type="button" aria-label={`${code} 빼기`} className={`cursor-pointer rounded-control px-1 text-muted hover:text-ink ${ds.focusRing}`} onClick={() => setDx(dx.filter((item) => item !== code))}>
                    ×
                  </button>
                </li>
              ))}
            </ul>
            {shown.length < dx.length && (
              <button type="button" className={link} onClick={() => setAll(true)}>
                외 {dx.length - shown.length}개 보기
              </button>
            )}
          </div>
        )}
        <Finder
          label="상병 찾기"
          placeholder="상병 이름이나 코드"
          action="넣기"
          query={query}
          found={found.filter(({ code }) => !dx.includes(code))}
          empty={found.length ? '이미 넣은 상병이에요.' : names ? '맞는 상병이 없어요.' : '상병 이름을 아직 못 불러왔어요. 코드로 넣을 수 있어요.'}
          onQuery={setQuery}
          onEnter={() => add(typedDx(query).length ? typedDx(query) : found.slice(0, 1).map(({ code }) => code))}
          onPick={(code) => add([code])}
        />
        <p className={ds.help}>앞자리만 넣어도 돼요(M17이면 M170도 맞아요). 환자에게 실제로 있는 상병일 때만 넣으세요.</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span id={`${id}-grade`} className="text-small text-ink-2">
          없으면
        </span>
        <div role="radiogroup" aria-labelledby={`${id}-grade`} className="flex flex-wrap items-center gap-3">
          {OWN_GRADES.map((item) => (
            <label key={item} className="flex cursor-pointer items-center gap-1 text-small text-ink">
              <input type="radio" name={`${id}-grade`} className="accent-accent" checked={grade === item} onChange={() => setGrade(item)} />
              {OWN_GRADE_LABEL[item]}
            </label>
          ))}
        </div>
      </div>
      {error && (
        <p role="alert" className={ds.fieldError}>
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className={ds.button.primarySmall} disabled={saving} aria-busy={saving || undefined}>
          {saving ? '저장하는 중…' : saveLabel}
        </button>
        <button type="button" className={ds.button.secondarySmall} disabled={saving} onClick={onCancel}>
          취소
        </button>
      </div>
    </form>
  )
}
