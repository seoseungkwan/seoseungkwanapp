'use client'

import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { MAX_CODES, MAX_PREFIXES, MAX_RULES, MAX_WITH, ruleCodes } from '@/lib/erp/settings'
import { AMOUNT_KEYS, EXCLUDE_KEYS, GROUP_NAMES, type AmountKey, type AmountRule, type ExcludeRule, type GroupKey } from '@/types/closing'
import type { BitErpSettings } from '@/types/erp'
import { CodeLine, type FindSource } from './CodeLine'
import { ABOUT, Captioned, NONE, Row, Rows, SMALL_BUTTON, SMALL_FIELD, TEXT_BUTTON } from './parts'

// 비트 자세한 규칙(AC-11413.5): 씨암 · SONO 매출로 셀 코드(앞글자 · 코드)와 건수 줄마다 읽지 않을 처방.
// 시안은 여는 단추까지만 그렸다. 안 모양은 화면의 다른 줄과 같고, 글은 ERP 확장(feat-erp-pick options.ts AMOUNT · EXCLUDE)에서 옮겼다

const AMOUNT = {
  title: '매출로 셀 코드',
  about: '이 줄 코드가 있는 진료에서 여기 고른 코드의 금액만 치료별 매출에 넣어요. 비어 있으면 위 코드 줄 금액만 넣어요.',
  prefixNote: '앞글자는 바로 뒤가 숫자인 코드만 세요(예: LA → LA358 · LA272는 세고 LAYLA는 안 세요).',
}
const EXCLUDE = {
  title: '읽지 않을 처방',
  about:
    '고른 처방은 같이 있을 처방이 한 진료에 있으면 그 줄에 세지 않아요. 그 처방만 없는 것으로 보고, 같은 진료의 다른 처방은 그대로 세요. 그 처방 때문에만 그 줄에 들던 진료는 건수에서도 빠져요. 규칙이 없으면 모두 세요.',
  needCode: '코드를 고르면 규칙을 넣을 수 있어요',
  none: '규칙이 없어요',
  code: '이 처방',
  with: '같이 있을 처방',
  all: '모두 있을 때만',
  full: `규칙은 ${MAX_RULES}개까지예요.`,
}
const PREFIX_SOURCE: FindSource = { kind: 'type', note: AMOUNT.prefixNote }

type Shared = {
  source: FindSource
  nameOf: (code: string) => string | null
  /** 화면에서 찾기 칸이 열린 줄(한 번에 하나) */
  line: string | null
  onLine: (line: string | null) => void
}
export type AdvancedProps = Shared & { settings: BitErpSettings; onChange: (next: BitErpSettings) => void }

export function Advanced({ settings, onChange, ...shared }: AdvancedProps) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <>
      <p className="mt-1.5 text-small text-ink-2">
        씨암 · SONO &apos;매출로 셀 코드&apos;와 &apos;읽지 않을 처방&apos; 규칙은 여기서 넣고 뺄 수 있어요.{' '}
        <button type="button" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)} className={TEXT_BUTTON}>
          자세한 규칙 {open ? '닫기' : '열기'}
          <span className={open ? 'rotate-180' : undefined}>
            <Icon name="chev" size={14} />
          </span>
        </button>
      </p>
      {open && (
        <div id={id} className="mt-2 grid gap-4">
          <Part title={AMOUNT.title} about={AMOUNT.about}>
            {AMOUNT_KEYS.map((key) => (
              <AmountRow key={key} group={key} rule={settings.amounts[key]} onChange={(rule) => onChange({ ...settings, amounts: { ...settings.amounts, [key]: rule } })} {...shared} />
            ))}
          </Part>
          <Part title={EXCLUDE.title} about={EXCLUDE.about}>
            {EXCLUDE_KEYS.map((key) => (
              <ExcludeRow
                key={key}
                group={key}
                codes={ruleCodes(settings, key)}
                rules={settings.excludes[key] ?? []}
                onChange={(rules) => onChange({ ...settings, excludes: withRules(settings.excludes, key, rules) })}
                {...shared}
              />
            ))}
          </Part>
        </div>
      )}
    </>
  )
}

/** 규칙이 없는 줄은 칸을 두지 않는다 */
function withRules(excludes: BitErpSettings['excludes'], key: GroupKey, rules: ExcludeRule[]): BitErpSettings['excludes'] {
  const next = { ...excludes, [key]: rules }
  if (rules.length === 0) delete next[key]
  return next
}

function Part({ title, about, children }: { title: string; about: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 border-t border-line pt-3">
      <h3 className="text-body font-semibold text-ink">{title}</h3>
      <p className={ABOUT}>{about}</p>
      <Rows>{children}</Rows>
    </div>
  )
}

// ── 매출로 셀 코드 ────────────────────────────────────

function AmountRow({ group, rule, onChange, source, nameOf, line, onLine }: Shared & { group: AmountKey; rule: AmountRule; onChange: (rule: AmountRule) => void }) {
  const name = GROUP_NAMES[group]
  const at = (part: 'prefix' | 'code') => {
    const key = `amount:${group}:${part}`
    return { open: line === key, onOpen: () => onLine(key), onClose: () => onLine(null) }
  }
  return (
    <Row label={`${name} ${AMOUNT.title}`} name={name}>
      <Captioned name="앞글자">
        <CodeLine what="prefix" label={name} values={rule.prefixes} nameOf={() => null} source={PREFIX_SOURCE} max={MAX_PREFIXES} onChange={(prefixes) => onChange({ ...rule, prefixes })} {...at('prefix')} />
      </Captioned>
      <Captioned name="코드">
        <CodeLine what="code" label={`${name} 매출로 셀`} values={rule.codes} nameOf={nameOf} source={source} max={MAX_CODES} onChange={(codes) => onChange({ ...rule, codes })} {...at('code')} />
      </Captioned>
    </Row>
  )
}

// ── 읽지 않을 처방 ────────────────────────────────────

type ExcludeRowProps = Shared & { group: GroupKey; codes: readonly string[]; rules: readonly ExcludeRule[]; onChange: (rules: ExcludeRule[]) => void }

/**
 * 같이 있을 처방이 없는 규칙은 저장 때 조용히 버려진다 → 새 규칙은 같이 있을 처방을 하나 고르는 순간부터 설정에 넣고,
 * 하나 남은 같이 있을 처방은 빼지 못하게 한다(규칙째 뺀다). 이 줄에서 뺀 코드의 규칙은 보이지 않고 저장 때 버려진다
 */
function ExcludeRow({ group, codes, rules, onChange, source, nameOf, line, onLine }: ExcludeRowProps) {
  const name = GROUP_NAMES[group]
  const [fresh, setFresh] = useState<string | null>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const backToAdd = useRef(false)
  useEffect(() => {
    if (!backToAdd.current) return
    backToAdd.current = false
    addButton.current?.focus()
  })

  if (codes.length === 0) {
    return (
      <Row label={`${name} ${EXCLUDE.title}`} name={name}>
        <span className={NONE}>{EXCLUDE.needCode}</span>
      </Row>
    )
  }
  const known = new Set(codes.map((code) => code.toUpperCase()))
  const visible = rules.flatMap((rule, index) => (known.has(rule.code.toUpperCase()) ? [{ rule, index }] : []))
  // 새 규칙을 적는 동안 그 코드를 위 줄에서 뺐으면 첫 코드로
  const code = fresh !== null && known.has(fresh.toUpperCase()) ? fresh : codes[0]
  const lineAt = (index: number) => `rule:${group}:${index}`
  const at = (index: number) => ({ source, nameOf, open: line === lineAt(index), onOpen: () => onLine(lineAt(index)), onClose: () => onLine(null) })
  const put = (index: number, rule: ExcludeRule) => onChange(rules.map((old, i) => (i === index ? rule : old)))
  const drop = (run: () => void) => {
    backToAdd.current = true
    onLine(null)
    run()
  }

  return (
    <Row label={`${name} ${EXCLUDE.title}`} name={name}>
      {visible.length === 0 && fresh === null && <span className={NONE}>{EXCLUDE.none}</span>}
      {visible.map(({ rule, index }) => (
        <div key={index} className="grid gap-1.5 rounded-control border border-line px-3 py-2">
          <div className="flex flex-wrap items-center gap-2 text-small text-ink-2">
            <code className="font-mono text-caption font-semibold text-ink">{rule.code}</code>
            <span className="min-w-0 flex-1 truncate">{nameOf(rule.code)}</span>
            <AllCheck checked={rule.all} onChange={(all) => put(index, { ...rule, all })} />
            <button type="button" aria-label={`${rule.code} 규칙 빼기`} onClick={() => drop(() => onChange(rules.filter((_, i) => i !== index)))} className={SMALL_BUTTON}>
              빼기
            </button>
          </div>
          <Captioned name={EXCLUDE.with}>
            <CodeLine what="code" label={`${rule.code} ${EXCLUDE.with}`} values={rule.with} max={MAX_WITH} not={rule.code} keepLast onChange={(next) => put(index, { ...rule, with: next })} {...at(index)} />
          </Captioned>
        </div>
      ))}
      {fresh !== null && (
        <FreshRule
          codes={codes}
          code={code}
          nameOf={nameOf}
          onCode={setFresh}
          onCancel={() => drop(() => setFresh(null))}
          line={
            <CodeLine
              what="code"
              label={`${code} ${EXCLUDE.with}`}
              values={[]}
              not={code}
              onChange={(next) => {
                onChange([...rules, { code, with: next, all: false }])
                setFresh(null)
              }}
              {...at(rules.length)}
            />
          }
        />
      )}
      {fresh === null &&
        (visible.length >= MAX_RULES ? (
          <span className={NONE}>{EXCLUDE.full}</span>
        ) : (
          <div>
            <button ref={addButton} type="button" aria-label={`${name} 규칙 넣기`} onClick={() => setFresh(codes[0])} className={TEXT_BUTTON}>
              <Icon name="plus" size={14} />
              규칙 넣기
            </button>
          </div>
        ))}
    </Row>
  )
}

/** 새 규칙: 이 처방 고르기 · 같이 있을 처방 찾기 */
type FreshRuleProps = {
  codes: readonly string[]
  code: string
  nameOf: (code: string) => string | null
  onCode: (code: string) => void
  onCancel: () => void
  line: ReactNode
}
function FreshRule({ codes, code, nameOf, onCode, onCancel, line }: FreshRuleProps) {
  const pick = useRef<HTMLSelectElement>(null)
  useEffect(() => pick.current?.focus(), [])
  return (
    <div className="grid gap-1.5 rounded-control border border-line px-3 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-small text-ink-2">
        <label className="flex min-w-0 items-center gap-2 font-medium">
          {EXCLUDE.code}
          <select ref={pick} value={code} onChange={(event) => onCode(event.target.value)} className={`${SMALL_FIELD} max-w-80`}>
            {codes.map((one) => (
              <option key={one} value={one}>
                {[one, nameOf(one)].filter((text) => text !== null).join(' ')}
              </option>
            ))}
          </select>
        </label>
        <button type="button" aria-label="새 규칙 빼기" onClick={onCancel} className={SMALL_BUTTON}>
          빼기
        </button>
      </div>
      <Captioned name={EXCLUDE.with}>{line}</Captioned>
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
