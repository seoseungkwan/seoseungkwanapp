'use client'

import { Fragment, useEffect, useId, useRef, useState } from 'react'
import { ds } from '@/components/ui/classes'
import { LEARN_MAX, overLearnLimit, slotWords, type LearnRule, type LearnWait } from '@/lib/precheck/memo'
import { resting } from '@/lib/precheck/memo/learn'
import { CheckField, ErrorList, errorOf, errorsUnder, withRule, type TabProps } from './fields'
import { LearnEditor } from './LearnEditor'
import { LEARN_KIND_LABELS, learnAwake, learnWhenText, REMOVED_LINE } from './saveDiffRows'

// 설정 › 병원 문구 › 학습 탭(claim-learn AC-9304.1~.3·AC-9306.2, design.md 12절, 시안 ?s=list, notes '설정 › 병원 문구 › 학습 탭').
// 표: 이름 · 할 일 · 조건 · 문장 · 남은 확인 · 만든 날 · 마지막 쓴 날 · [켜짐/꺼짐]·[고치기]·[지우기]. draft만 고치고 저장은 아래 [저장] → 바뀐 부분 표 흐름이다.
// [고치기]는 그 줄 아래에 학습 창과 같은 칸(LearnEditor — 이 탭에는 진료가 없어 칩은 그 학습의 조건 값뿐)을 연다. [지우기]는 묻고 지운다.
// 주소로 학습을 열면(flashId) 그 줄로 내려가 2초 강조한다. 학습이 한도를 넘거나 저장이 한도로 막히면(limit) notes '한도' 글
// claim-memo-tune(AC-9403.8·AC-9406.4·AC-9406.5, design.md 7-2절, 시안 ?s=learn): 마지막 쓴 날(M/d, 없으면 —), 꺼진 까닭(켜짐/꺼짐 단추 아래 노란 작은 글).
// 90일 쉰 학습은 저장된 켜짐과 상관없이 [꺼짐]이다(시안 notes 7). 꺼진 학습을 켜면 꺼진 까닭·잇달아 고침을 지우고 마지막 쓴 날을 오늘로 둔다.
// 후보가 있으면 표 아래 '한 번 더 보면 학습할 고침 ({n})' 묶음이고, 후보 [지우기]는 묻지 않고 draft에서 뺀다(시안 notes 8)
// claim-memo-tune(AC-9415.2·AC-9416.5, design.md 11-6절, 시안 ?s=learntab2): 맨 위 칸 '고친 메모를 저절로 학습하기'(memoRules.autoLearn, 칸 없음 = 켬)와 도움말,
// 꺼진 까닭 'reverted'(원래 글로 되돌려 꺼짐)

const th = 'h-10 whitespace-nowrap border-b border-line px-2 text-left font-medium text-muted first:pl-0 last:pr-0'
const td = 'border-b border-line px-2 py-2 align-top first:pl-0 last:pr-0 text-ink'
const HEADS = ['이름', '할 일', '조건', '문장', '남은 확인', '만든 날', '마지막 쓴 날']
const WAIT_HEADS = ['이름', '할 일', '문장', '처음 본 날']
/** 강조 시간(design.md 8절 '2초 강조') */
const FLASH_MS = 2000

/** 날 'YYYY-MM-DD' → 'M/d'(시안 '11/28') */
const madeShown = (made: string) => {
  const [, month, day] = made.split('-')
  return month && day ? `${Number(month)}/${Number(day)}` : made
}

/** 꺼진 까닭(requirements.md '화면 글'): 잇달아 고침으로 꺼짐, 원래 글로 되돌려 꺼짐, 또는 켜져 있지만 90일 쉼. 사람이 끈 학습은 까닭이 없다 */
function offReason(rule: LearnRule, today: string): string | null {
  if (!rule.on && rule.off === 'edited') return '두 번 잇달아 고쳐져 꺼졌어요'
  if (!rule.on && rule.off === 'reverted') return '원래 글로 되돌려 꺼졌어요'
  if (rule.on && resting(rule, today)) return '90일 동안 쓰이지 않아 꺼졌어요'
  return null
}

/** [켜짐/꺼짐]을 누른 학습: 켜져 보이면 끄기만, 꺼져 보이면 켜고 꺼진 까닭·잇달아 고침을 지우고 마지막 쓴 날을 오늘로(AC-9406.5) */
function toggled(rule: LearnRule, today: string): LearnRule {
  if (learnAwake(rule, today)) return { ...rule, on: false }
  const next: LearnRule = { ...rule, on: true, used: today }
  delete next.off
  delete next.miss
  return next
}

/** 학습 문장: 바뀌는 칸({좌우}·{레벨}·{부위})은 파란 조각으로(시안 .tok) */
function Sentence({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\{(?:좌우|레벨|부위)\})/).map((part, index) =>
        index % 2 ? (
          <span key={index} className="rounded-control bg-accent-soft px-0.5 font-semibold text-accent-strong">
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </>
  )
}

/** 켜짐/꺼짐 단추(시안 .toggle): 알약 + 글자. 이름은 '학습 {n} 켜기', 상태는 aria-checked */
function Toggle({ n, on, onToggle }: { n: number; on: boolean; onToggle(): void }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={`학습 ${n} 켜기`} onClick={onToggle} className={`inline-flex cursor-pointer items-center gap-1.5 rounded-control text-caption text-ink-2 ${ds.focusRing} disabled:cursor-not-allowed disabled:opacity-40`}>
      <span aria-hidden="true" className={`relative inline-flex h-4 w-7 shrink-0 rounded-full transition-colors ${on ? 'bg-accent' : 'bg-line-strong'}`}>
        <span className={`absolute top-0.5 size-3 rounded-full bg-surface ${on ? 'left-3.5' : 'left-0.5'}`} />
      </span>
      {on ? '켜짐' : '꺼짐'}
    </button>
  )
}

/** '후보' 묶음(AC-9403.8, 시안 ?s=learn .waits): 제목·설명·표(이름·할 일·문장·처음 본 날·[지우기]). 후보가 없으면 그리지 않는다 */
function WaitList({ waits, errors, onRemove }: { waits: readonly LearnWait[]; errors: TabProps['errors']; onRemove(id: string): void }) {
  const titleId = useId()
  if (waits.length === 0) return null
  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-2 pt-1">
      <h3 id={titleId} className="text-body font-semibold text-ink">{`한 번 더 보면 학습할 고침 (${waits.length})`}</h3>
      <p className="text-small text-muted">다른 진료에서 똑같이 한 번 더 고치면 학습이 돼요. 쓰지 않을 것은 지워 주세요.</p>
      <div className={ds.table.wrap}>
        <table aria-label="한 번 더 보면 학습할 고침" className={ds.table.table}>
          <thead>
            <tr>
              {WAIT_HEADS.map((head) => (
                <th key={head} className={th}>
                  {head}
                </th>
              ))}
              <th className={th} />
            </tr>
          </thead>
          <tbody>
            {waits.map((wait, index) => {
              const rowErrors = errorsUnder(errors, `learnWait.${index}`)
              return (
                <tr key={wait.id}>
                  <td className={`${td} font-medium`}>
                    {wait.name}
                    {rowErrors.length > 0 && <ErrorList errors={rowErrors} />}
                  </td>
                  <td className={`${td} whitespace-nowrap`}>{LEARN_KIND_LABELS[wait.kind] ?? wait.kind}</td>
                  <td className={td}>{wait.kind === 'remove' ? <span className={ds.help}>{REMOVED_LINE}</span> : <Sentence text={wait.to} />}</td>
                  <td className={`${td} whitespace-nowrap tabular-nums`}>{madeShown(wait.made)}</td>
                  <td className={td}>
                    <button type="button" className={ds.button.secondarySmall} aria-label={`후보 ${index + 1} 지우기`} onClick={() => onRemove(wait.id)}>
                      지우기
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <ErrorList errors={errors.filter((error) => error.path === 'learnWait')} />
    </section>
  )
}

export function LearnTab({ draft, errors, onChange, today, flashId = null, limit = false }: TabProps & { today: string; flashId?: string | null; limit?: boolean }) {
  const list = draft.learned ?? []
  const waits = draft.learnWait ?? []
  const [editing, setEditing] = useState<string | null>(null)
  const [asking, setAsking] = useState<string | null>(null)
  const [lit, setLit] = useState<string | null>(null)
  const rows = useRef<Record<string, HTMLTableRowElement | null>>({})
  const askId = useId()
  const words = slotWords(draft)
  const over = limit || overLearnLimit(draft)
  const target = list.find((rule) => rule.id === asking) ?? null

  // 주소로 연 학습(AC-9306.2)·저장이 막힌 학습(AC-9301.5): 그 줄로 내려가 2초 강조. 2초 안에 강조할 학습이 바뀌거나 비면 강조도 바로 끝낸다
  useEffect(() => {
    const row = flashId ? rows.current[flashId] : null
    if (!flashId || !row) return
    row.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
    setLit(flashId)
    const timer = setTimeout(() => setLit(null), FLASH_MS)
    return () => {
      clearTimeout(timer)
      setLit(null)
    }
  }, [flashId])

  const withList = (next: LearnRule[]) => onChange({ ...draft, learned: next })
  const edit = (next: LearnRule) => withList(list.map((rule) => (rule.id === next.id ? next : rule)))
  function remove(id: string) {
    setAsking(null)
    if (editing === id) setEditing(null)
    withList(list.filter((rule) => rule.id !== id))
  }

  return (
    <div className="flex flex-col gap-3">
      <CheckField
        label="고친 메모를 저절로 학습하기"
        help="끄면 고친 메모로 후보·학습을 새로 만들지 않아요. 이미 있는 학습은 그대로 쓰고, 학습 창·처음 학습으로 일부러 가르칠 수는 있어요."
        checked={draft.memoRules?.autoLearn !== false}
        error={errorOf(errors, 'memoRules.autoLearn')}
        onChange={(on) => onChange(withRule(draft, 'autoLearn', on))}
      />
      {over && <p className="rounded-control bg-warning-soft px-3 py-2 text-small text-warning">{`학습은 ${LEARN_MAX}개까지 둘 수 있어요. 쓰지 않는 학습을 지운 뒤 더해 주세요.`}</p>}
      {list.length === 0 ? (
        <p className="text-small text-ink-2">아직 학습이 없어요. 청구 메모를 고쳐 저장하면 저절로 학습해요. 청구 화면에서 [처음 학습]을 해 보세요.</p>
      ) : (
        <div className={ds.table.wrap}>
          <table aria-label="학습 목록" className={ds.table.table}>
            <thead>
              <tr>
                {HEADS.map((head) => (
                  <th key={head} className={th}>
                    {head}
                  </th>
                ))}
                <th className={th} />
              </tr>
            </thead>
            <tbody>
              {list.map((rule, index) => {
                const n = index + 1
                const open = editing === rule.id
                const rowErrors = errorsUnder(errors, `learned.${index}`)
                const reason = offReason(rule, today)
                return (
                  <Fragment key={rule.id}>
                    <tr
                      ref={(element) => {
                        rows.current[rule.id] = element
                      }}
                      className={lit === rule.id ? 'bg-accent-soft transition-colors' : 'transition-colors'}
                    >
                      <td className={`${td} font-medium`}>
                        {rule.name}
                        {rowErrors.length > 0 && <ErrorList errors={rowErrors} />}
                      </td>
                      <td className={`${td} whitespace-nowrap`}>{LEARN_KIND_LABELS[rule.kind] ?? rule.kind}</td>
                      <td className={td}>{learnWhenText(rule.when)}</td>
                      <td className={td}>{rule.kind === 'remove' ? <span className={ds.help}>{REMOVED_LINE}</span> : <Sentence text={rule.to} />}</td>
                      <td className={`${td} tabular-nums`}>{String(rule.left)}</td>
                      <td className={`${td} whitespace-nowrap tabular-nums`}>{madeShown(rule.made)}</td>
                      <td className={`${td} whitespace-nowrap tabular-nums`}>{rule.used ? madeShown(rule.used) : '—'}</td>
                      <td className={td}>
                        <div className="flex flex-col gap-1">
                          <div className="flex items-center gap-2 whitespace-nowrap">
                            <Toggle n={n} on={learnAwake(rule, today)} onToggle={() => edit(toggled(rule, today))} />
                            <button type="button" className={ds.button.secondarySmall} aria-label={`학습 ${n} 고치기`} aria-expanded={open} onClick={() => setEditing(open ? null : rule.id)}>
                              고치기
                            </button>
                            <button type="button" className={ds.button.secondarySmall} aria-label={`학습 ${n} 지우기`} onClick={() => setAsking(rule.id)}>
                              지우기
                            </button>
                          </div>
                          {reason && <p className="text-caption text-warning">{reason}</p>}
                        </div>
                      </td>
                    </tr>
                    {open && (
                      <tr>
                        <td colSpan={HEADS.length + 1} className="border-b border-line py-3">
                          <section aria-label={`${rule.name} 고치기`} className="rounded-control border border-line bg-canvas px-4 py-3">
                            <LearnEditor rule={rule} words={words} onChange={edit} />
                          </section>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      <ErrorList errors={errors.filter((error) => error.path === 'learned')} />
      <WaitList waits={waits} errors={errors} onRemove={(id) => onChange({ ...draft, learnWait: waits.filter((wait) => wait.id !== id) })} />
      {target && (
        <div role="group" aria-labelledby={askId} className="flex max-w-105 flex-col gap-2 rounded-control border border-line bg-surface px-4 py-3">
          <p id={askId} className="text-body font-semibold text-ink">{`‘${target.name}’ 학습을 지울까요?`}</p>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={ds.button.danger} onClick={() => remove(target.id)}>
              지우기
            </button>
            <button type="button" className={ds.button.secondary} onClick={() => setAsking(null)}>
              취소
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
