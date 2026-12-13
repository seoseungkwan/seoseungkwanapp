'use client'

import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { canRule, MAX_CODES, MAX_PREFIXES, MAX_RULES, MAX_WITH, ruleCodes } from '@/lib/erp/settings'
import { GROUP_NAMES, type AmountKey, type AmountRule, type ExcludeRule, type GroupKey } from '@/types/closing'
import type { BitErpSettings } from '@/types/erp'
import { CodeLine, type FindSource } from './CodeLine'
import { ABOUT, Captioned, NONE, SMALL_BUTTON, SMALL_FIELD, TEXT_BUTTON } from './parts'

// 코드 줄 바로 밑에 늘 보이는 규칙(AC-11413.5 ~ 11413.7): 씨암 · SONO 매출로 셀 코드(앞글자) · 건수 줄마다 읽지 않을 처방.
// 자리와 글은 ERP 확장의 승인 시안(feat-erp-pick docs/mockups/erp-closing-range/exclude.html · options.ts AMOUNT · EXCLUDE)에서 왔다

const AMOUNT = {
  code: '매출로 셀 코드',
  prefix: '매출 앞글자',
  about: '이 줄 코드가 있는 진료에서 여기 고른 코드의 금액만 치료별 매출에 넣어요. 둘 다 비어 있으면 위 코드 금액만 넣어요.',
  prefixNote: '앞글자는 바로 뒤가 숫자인 코드만 세요(예: LA → LA358 · LA272는 세고 LAYLA는 안 세요).',
}
const EXCLUDE = {
  title: '읽지 않을 처방',
  about: (name: string) =>
    `고른 처방은 같이 있을 처방이 한 진료에 있으면 ${name}에 세지 않아요. 그 처방만 없는 것으로 보고, 같은 진료의 다른 ${name} 처방은 그대로 세요. 그 처방 때문에만 ${name}에 들던 진료는 건수에서도 빠져요.`,
  needCode: '코드를 고르면 규칙을 넣을 수 있어요',
  none: '규칙이 없으면 모두 세요',
  code: '이 처방',
  pick: '고르세요',
  pickFirst: "'이 처방'을 먼저 골라 주세요.",
  with: '같이 있을 처방',
  all: '모두 있을 때만',
  full: `규칙은 ${MAX_RULES}개까지예요.`,
}
/** 첫 묶음 설명 밑 한 줄: 줄마다 있는 '읽지 않을 처방'이 무엇인가 */
export const EXCLUDE_LEAD = "줄마다 '읽지 않을 처방'을 넣을 수 있어요. 같은 진료에 정한 처방이 같이 있으면 그 처방은 없는 것으로 보고 세요(예: LA272는 LA274와 같이 있으면 안 셈)."
const PREFIX_SOURCE: FindSource = { kind: 'type', note: AMOUNT.prefixNote }

/** 규칙 한 줄 글의 코드 뒤: '— LA274 같이 있으면 안 셈' */
const tailOf = ({ with: withs, all }: ExcludeRule) => `— ${withs.join(' · ')} ${withs.length < 2 ? '같이 있으면' : all ? '모두 있으면' : '하나라도 있으면'} 안 셈`

type Shared = {
  settings: BitErpSettings
  onChange: (next: BitErpSettings) => void
  source: FindSource
  nameOf: (code: string) => string | null
  /** 화면에서 찾기 칸이 열린 줄(한 번에 하나) */
  line: string | null
  onLine: (line: string | null) => void
}

// ── 매출로 셀 코드 ────────────────────────────────────

export function AmountLines({ group, settings, onChange, source, nameOf, line, onLine }: Shared & { group: AmountKey }) {
  const name = GROUP_NAMES[group]
  const rule = settings.amounts[group]
  const put = (next: AmountRule) => onChange({ ...settings, amounts: { ...settings.amounts, [group]: next } })
  const at = (part: 'prefix' | 'code') => {
    const key = `amount:${group}:${part}`
    return { open: line === key, onOpen: () => onLine(key), onClose: () => onLine(null) }
  }
  return (
    <>
      <Captioned name={AMOUNT.code} label={`${name} ${AMOUNT.code}`}>
        <CodeLine what="code" label={`${name} 매출로 셀`} values={rule.codes} nameOf={nameOf} source={source} max={MAX_CODES} onChange={(codes) => put({ ...rule, codes })} {...at('code')} />
      </Captioned>
      <Captioned name={AMOUNT.prefix} label={`${name} ${AMOUNT.prefix}`}>
        <CodeLine what="prefix" label={`${name} 매출`} values={rule.prefixes} nameOf={() => null} source={PREFIX_SOURCE} max={MAX_PREFIXES} onChange={(prefixes) => put({ ...rule, prefixes })} {...at('prefix')} />
        <p className={NONE}>{AMOUNT.about}</p>
      </Captioned>
    </>
  )
}

// ── 읽지 않을 처방 ────────────────────────────────────

/** 규칙이 없는 줄은 칸을 두지 않는다 */
function withRules(excludes: BitErpSettings['excludes'], key: GroupKey, rules: ExcludeRule[]): BitErpSettings['excludes'] {
  const next = { ...excludes, [key]: rules }
  if (rules.length === 0) delete next[key]
  return next
}

/**
 * 같이 있을 처방이 없는 규칙은 저장 때 조용히 버려진다 → 새 규칙은 같이 있을 처방을 하나 고르는 순간부터 설정에 넣고,
 * 하나 남은 같이 있을 처방은 빼지 못하게 한다(규칙째 뺀다). 이 줄에서 뺀 코드의 규칙은 보이지 않고 저장 때 버려진다.
 * listed = 지난 1년 코드(매출 앞글자에 드는 코드를 '이 처방'으로 고르게)
 */
export function ExcludeLines({ group, listed, settings, onChange, source, nameOf, line, onLine }: Shared & { group: GroupKey; listed: readonly string[] }) {
  const name = GROUP_NAMES[group]
  const rules = settings.excludes[group] ?? []
  const codes = ruleCodes(settings, group, listed)
  // 적는 중인 새 규칙의 '이 처방'('' = 아직 안 고름). null이면 새 규칙 칸이 없다
  const [fresh, setFresh] = useState<string | null>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const backToAdd = useRef(false)
  useEffect(() => {
    if (!backToAdd.current) return
    backToAdd.current = false
    addButton.current?.focus()
  })

  const visible = rules.flatMap((rule, index) => (canRule(settings, group, rule.code) ? [{ rule, index }] : []))
  const lineAt = (index: number) => `rule:${group}:${index}`
  const at = (index: number) => ({ source, nameOf, open: line === lineAt(index), onOpen: () => onLine(lineAt(index)), onClose: () => onLine(null) })
  const change = (next: ExcludeRule[]) => onChange({ ...settings, excludes: withRules(settings.excludes, group, next) })
  const put = (index: number, rule: ExcludeRule) => change(rules.map((old, i) => (i === index ? rule : old)))
  const drop = (run: () => void) => {
    backToAdd.current = true
    onLine(null)
    run()
  }
  const start = () => {
    setFresh(codes.length === 1 ? codes[0] : '')
    onLine(lineAt(rules.length))
  }

  return (
    <Captioned name={EXCLUDE.title} label={`${name} ${EXCLUDE.title}`}>
      {visible.map(({ rule, index }) => (
        <div key={index} className={CARD}>
          <div className="flex flex-wrap items-center gap-2 text-small text-ink-2">
            <p className="min-w-0 flex-1 font-medium text-ink">
              <code className="font-mono text-caption font-semibold">{rule.code}</code> {tailOf(rule)}
            </p>
            {rule.with.length > 1 && <AllCheck checked={rule.all} onChange={(all) => put(index, { ...rule, all })} />}
            <button type="button" aria-label={`${rule.code} 규칙 빼기`} onClick={() => drop(() => change(rules.filter((_, i) => i !== index)))} className={SMALL_BUTTON}>
              빼기
            </button>
          </div>
          <Captioned name={EXCLUDE.with}>
            <CodeLine what="code" label={`${rule.code} ${EXCLUDE.with}`} values={rule.with} max={MAX_WITH} not={rule.code} keepLast onChange={(next) => put(index, { ...rule, with: next })} {...at(index)} />
          </Captioned>
        </div>
      ))}
      {fresh !== null && codes.length > 0 && (
        <FreshRule
          name={name}
          codes={codes}
          // 새 규칙을 적는 동안 그 코드를 위 줄에서 뺐으면 다시 고르게
          code={codes.includes(fresh) ? fresh : ''}
          nameOf={nameOf}
          onCode={setFresh}
          onCancel={() => drop(() => setFresh(null))}
          onWith={(code, withs) => {
            change([...rules, { code, with: withs, all: false }])
            setFresh(null)
          }}
          finder={at(rules.length)}
        />
      )}
      {codes.length === 0
        ? visible.length === 0 && <span className={`${NONE} pt-1`}>{EXCLUDE.needCode}</span>
        : fresh === null &&
          (visible.length >= MAX_RULES ? (
            <span className={NONE}>{EXCLUDE.full}</span>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5">
              {visible.length === 0 && <span className={NONE}>{EXCLUDE.none}</span>}
              <button ref={addButton} type="button" aria-label={`${name} 규칙 넣기`} onClick={start} className={TEXT_BUTTON}>
                <Icon name="plus" size={14} />
                규칙 넣기
              </button>
            </div>
          ))}
    </Captioned>
  )
}

const CARD = 'grid gap-1.5 rounded-control border border-line px-3 py-2'

/** 새 규칙: 설명 · 이 처방 고르기 · 같이 있을 처방 찾기(바로 열려 있다) */
type FreshRuleProps = {
  name: string
  codes: readonly string[]
  /** 아직 안 골랐으면 '' */
  code: string
  nameOf: (code: string) => string | null
  onCode: (code: string) => void
  onCancel: () => void
  onWith: (code: string, withs: string[]) => void
  finder: { source: FindSource; nameOf: (code: string) => string | null; open: boolean; onOpen: () => void; onClose: () => void }
}
function FreshRule({ name, codes, code, nameOf, onCode, onCancel, onWith, finder }: FreshRuleProps) {
  const [missed, setMissed] = useState(false)
  const pick = useRef<HTMLSelectElement>(null)
  const id = useId()
  // 이 처방을 고르지 않고 같이 있을 처방을 넣으면 [넣기]가 자리를 찾기 칸으로 옮긴 뒤라, 다 그린 다음 고르는 칸으로 돌린다
  const toPick = useRef(true)
  useEffect(() => {
    if (!toPick.current) return
    toPick.current = false
    pick.current?.focus()
  })
  const problem = missed && code === ''

  return (
    <div className={CARD}>
      <p className={ABOUT}>{EXCLUDE.about(name)}</p>
      <Captioned name={EXCLUDE.code}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <select
            ref={pick}
            aria-label={EXCLUDE.code}
            value={code}
            aria-invalid={problem}
            aria-describedby={problem ? id : undefined}
            onChange={(event) => onCode(event.target.value)}
            className={`${SMALL_FIELD} max-w-80`}
          >
            {(codes.length > 1 || code === '') && <option value="">{EXCLUDE.pick}</option>}
            {codes.map((one) => (
              <option key={one} value={one}>
                {[one, nameOf(one)].filter((text) => text !== null).join(' ')}
              </option>
            ))}
          </select>
          <button type="button" aria-label="새 규칙 빼기" onClick={onCancel} className={SMALL_BUTTON}>
            빼기
          </button>
        </div>
        {problem && (
          <p id={id} role="alert" className="text-caption font-medium text-negative">
            {EXCLUDE.pickFirst}
          </p>
        )}
      </Captioned>
      <Captioned name={EXCLUDE.with}>
        <CodeLine
          what="code"
          label={code === '' ? EXCLUDE.with : `${code} ${EXCLUDE.with}`}
          values={[]}
          not={code === '' ? undefined : code}
          onChange={(next) => {
            if (code !== '') return onWith(code, next)
            toPick.current = true
            setMissed(true)
          }}
          {...finder}
        />
      </Captioned>
    </div>
  )
}

function AllCheck({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-1.5">
      <span className={ds.checkboxWrap}>
        <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className={ds.checkbox} />
        <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={2} className={ds.checkboxMark}>
          <path d="m4 8.5 2.5 2.5 5.5-6" />
        </svg>
      </span>
      {EXCLUDE.all}
    </label>
  )
}
