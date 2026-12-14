'use client'

import { useState } from 'react'
import { TableScroll } from '@/components/staff/TableScroll'
import { ds } from '@/components/ui/classes'
import { careStart, checkCare, newCareId } from '@/lib/staff/care'
import { incentiveAmount } from '@/lib/staff/pay'
import type { CareItem, CareKind, StaffMember } from '@/types/staff'
import { monthNumber, parseWon, won } from './format'
import { AskRow, InfoLine, smallInput } from './parts'

// 인센티브 치료 항목 고치기 (incentive-items REQ-13805, 시안 2). 병원에 하나인 표: 치료 종류 → 하는 사람 · 항목(이름 · 가격) · 사람마다 %.
// 칸에서 나가거나 단추를 누르면 표를 통째로 검사(checkCare)하고, 지난 표만 onSave로 넘긴다 — 화면은 바로 바뀌고 저장은 usePayData가 하나씩 한다(AC-13805.6).
// 걸리면 저장하지 않고 까닭을 그 카드에 보이며 쓴 글은 칸에 남는다. 지우기·사람 빼기는 먼저 묻는다(그달부터 적은 건수가 함께 없어진다).
// 뺀 사람의 %는 표에 남겨 두어 다시 켜면 그대로 나온다

const NAME_MAX = 20
const NEW_KIND = 'new-kind' // 까닭을 보일 자리(카드 id가 아닌 [+ 치료 종류 추가] 칸)

type Ask = { what: 'kind' | 'item' | 'staff'; kindId: string; id: string }
type Adding = { kindId: string; name: string; price: string; all: string }

const th = 'whitespace-nowrap border-b border-line bg-canvas px-3 py-2 text-left text-caption font-semibold text-muted'
const td = 'whitespace-nowrap border-b border-line px-3 py-2 text-left text-small text-ink'
const numberInput = `${smallInput} text-right tabular-nums`

// 틀린 글은 숫자가 아닌 값(NaN)으로 넘겨 checkCare가 까닭을 고르게 한다
function priceOf(text: string): number {
  const price = parseWon(text)
  return price === null || price === 'bad' ? Number.NaN : price
}
/** 빈 글 = 안 적음(undefined) */
function rateOf(text: string): number | undefined {
  const clean = text.trim()
  if (clean === '') return undefined
  return /^\d{1,3}(\.\d{1,2})?$/.test(clean) ? Number(clean) : Number.NaN
}

const withRate = (item: CareItem, staffId: string, rate: number | undefined): CareItem => {
  const rest = Object.entries(item.rates).filter(([id]) => id !== staffId)
  return { ...item, rates: Object.fromEntries(rate === undefined ? rest : [...rest, [staffId, rate]]) }
}

/** 눌러 바로 고치는 칸: 나갈 때 onCommit(글). 못 넣은 글은 그대로 두고 틀림으로 보인다 */
function EditCell({ label, value, className, numeric = false, onCommit }: { label: string; value: string; className: string; numeric?: boolean; onCommit: (text: string) => boolean }) {
  const [draft, setDraft] = useState<string | null>(null)
  const [bad, setBad] = useState(false)
  return (
    <input
      type="text"
      inputMode={numeric ? 'decimal' : undefined}
      aria-label={label}
      aria-invalid={bad || undefined}
      maxLength={numeric ? undefined : NAME_MAX}
      className={className}
      value={draft ?? value}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        if (draft === null) return
        const ok = onCommit(draft)
        setBad(!ok)
        if (ok) setDraft(null)
      }}
    />
  )
}

export function CareEditor({
  month,
  members,
  kinds,
  saving,
  onSave,
  onBack,
}: {
  month: string
  members: readonly StaffMember[]
  kinds: readonly CareKind[]
  saving: boolean
  onSave: (kinds: CareKind[]) => void
  onBack: () => void
}) {
  const [ask, setAsk] = useState<Ask | null>(null)
  const [adding, setAdding] = useState<Adding | null>(null)
  const [newKind, setNewKind] = useState<string | null>(null)
  const [problem, setProblem] = useState<{ at: string; text: string } | null>(null)
  const m = monthNumber(month)
  const lost = `${m}월부터 적은 건수가 함께 없어져요. 앞 달 것은 그대로 남아요.`

  /** 표를 검사해 지나면 저장으로 넘긴다(바뀐 것이 없으면 넘기지 않음). 걸리면 까닭을 at 카드에 보이고 false */
  const commit = (at: string, next: CareKind[]): boolean => {
    const text = checkCare(next)
    setProblem(text === null ? null : { at, text })
    if (text !== null) return false
    if (JSON.stringify(next) !== JSON.stringify(kinds)) onSave(next)
    return true
  }
  const commitKind = (kindId: string, change: (kind: CareKind) => CareKind) => commit(kindId, kinds.map((kind) => (kind.id === kindId ? change(kind) : kind)))
  const commitItem = (kindId: string, itemId: string, change: (item: CareItem) => CareItem) =>
    commitKind(kindId, (kind) => ({ ...kind, items: kind.items.map((item) => (item.id === itemId ? change(item) : item)) }))

  const addItem = (kind: CareKind, staff: readonly StaffMember[]) => {
    if (adding === null) return
    const rate = rateOf(adding.all)
    const rates = rate === undefined ? {} : Object.fromEntries(staff.map((member) => [member.id, rate]))
    const item = { id: newCareId(kinds), name: adding.name.trim(), price: priceOf(adding.price), rates }
    if (commitKind(kind.id, (old) => ({ ...old, items: [...old.items, item] }))) setAdding(null)
  }
  const addKind = () => {
    if (newKind !== null && commit(NEW_KIND, [...kinds, { id: newCareId(kinds), name: newKind.trim(), staff: [], items: [] }])) setNewKind(null)
  }
  const toggle = (kind: CareKind, member: StaffMember) => {
    if (kind.staff.includes(member.id)) setAsk({ what: 'staff', kindId: kind.id, id: member.id })
    else commitKind(kind.id, (old) => ({ ...old, staff: [...old.staff, member.id] }))
  }
  const answer = (run: () => void) => () => {
    setAsk(null)
    run()
  }
  const keep = () => setAsk(null)
  const alertAt = (at: string) =>
    problem?.at === at && (
      <p role="alert" className={ds.fieldError}>
        {problem.text}
      </p>
    )

  const card = (kind: CareKind) => {
    const staff = members.filter((member) => kind.staff.includes(member.id))
    const asked = (what: Ask['what'], id: string) => ask !== null && ask.what === what && ask.kindId === kind.id && ask.id === id
    const askedStaff = staff.find((member) => asked('staff', member.id))
    return (
      <section key={kind.id} role="group" aria-label={`${kind.name} 치료 항목`} className={`${ds.panel} rounded-float`}>
        <div className="flex items-center gap-2 border-b border-line px-4 py-2">
          <EditCell
            label={`${kind.name} 종류 이름`}
            value={kind.name}
            className={`${smallInput} max-w-48 font-semibold`}
            onCommit={(text) => commitKind(kind.id, (old) => ({ ...old, name: text.trim() }))}
          />
          <button
            type="button"
            aria-pressed={asked('kind', kind.id)}
            className={`${ds.button.secondarySmall} ml-auto`}
            onClick={() => setAsk({ what: 'kind', kindId: kind.id, id: kind.id })}
          >
            종류 삭제
          </button>
        </div>
        {asked('kind', kind.id) && (
          <div className="border-b border-line bg-warning-soft px-4 py-2">
            <AskRow yes="삭제" onYes={answer(() => commit(kind.id, kinds.filter((old) => old.id !== kind.id)))} onNo={keep}>
              {`${kind.name}의 항목 ${kind.items.length}개를 모두 삭제할까요? ${lost}`}
            </AskRow>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-1.5 border-b border-line px-4 py-2 text-small text-muted">
          <span>하는 사람</span>
          <div role="group" aria-label="하는 사람" className="flex flex-wrap gap-1.5">
            {members.map((member) => {
              const on = kind.staff.includes(member.id)
              return (
                <button
                  key={member.id}
                  type="button"
                  aria-pressed={on}
                  className={`h-7.5 cursor-pointer rounded-full border px-3 text-small ${ds.focusRing} ${on ? 'border-accent bg-accent-soft font-semibold text-accent-strong' : 'border-line-strong bg-surface text-ink-2 hover:bg-canvas'}`}
                  onClick={() => toggle(kind, member)}
                >
                  {member.name}
                </button>
              )
            })}
          </div>
          {staff.length === 0 && <span>하는 사람을 고르면 %를 적는 칸이 나와요.</span>}
        </div>
        {askedStaff !== undefined && (
          <div className="border-b border-line bg-warning-soft px-4 py-2">
            <AskRow yes="빼기" onYes={answer(() => commitKind(kind.id, (old) => ({ ...old, staff: old.staff.filter((id) => id !== askedStaff.id) })))} onNo={keep}>
              {`${kind.name}에서 ${askedStaff.name} 님을 뺄까요? ${lost}`}
            </AskRow>
          </div>
        )}
        <TableScroll label={`${kind.name} 항목 표 (옆으로 밀어 보기)`}>
          <table aria-label={`${kind.name} 항목 표`} className="w-full border-collapse text-small tabular-nums">
            <thead>
              <tr>
                <th scope="col" className={`${th} w-56`}>
                  항목 이름
                </th>
                <th scope="col" className={`${th} w-44`}>
                  가격
                </th>
                {staff.map((member) => (
                  <th key={member.id} scope="col" className={th}>
                    {member.name} %
                  </th>
                ))}
                <th scope="col" className={`${th} w-20`}>
                  <span className="sr-only">삭제</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {kind.items.flatMap((item) => [
                <tr key={item.id}>
                  <td className={td}>
                    <EditCell
                      label={`${item.name} 항목 이름`}
                      value={item.name}
                      className={`${smallInput} min-w-36`}
                      onCommit={(text) => commitItem(kind.id, item.id, (old) => ({ ...old, name: text.trim() }))}
                    />
                  </td>
                  <td className={td}>
                    <span className="flex items-center gap-1.5 text-muted">
                      <EditCell
                        label={`${item.name} 가격`}
                        value={won(item.price)}
                        numeric
                        className={`${numberInput} min-w-24`}
                        onCommit={(text) => commitItem(kind.id, item.id, (old) => ({ ...old, price: priceOf(text) }))}
                      />
                      원
                    </span>
                  </td>
                  {staff.map((member) => {
                    const rate = item.rates[member.id]
                    return (
                      <td key={member.id} className={td}>
                        <span className="inline-flex items-center gap-1.5 text-muted">
                          <EditCell
                            label={`${item.name} ${member.name} %`}
                            value={rate === undefined ? '' : String(rate)}
                            numeric
                            className={`h-8 w-16 rounded-control border px-2 text-right text-small text-ink tabular-nums focus-visible:border-accent focus-visible:ring-1 focus-visible:ring-accent focus-visible:outline-hidden aria-invalid:border-negative ${rate === undefined ? 'border-warning bg-warning-soft' : 'border-line-strong bg-surface'}`}
                            onCommit={(text) => commitItem(kind.id, item.id, (old) => withRate(old, member.id, rateOf(text)))}
                          />
                          %
                          <small className={`min-w-20 text-caption ${rate === undefined ? 'text-warning' : 'text-muted'}`}>
                            {rate === undefined
                              ? '적어 주세요'
                              : `1건 ${won(incentiveAmount({ method: 'priced', unitAmount: item.price, percent: rate, count: 1, sales: null }))}원`}
                          </small>
                        </span>
                      </td>
                    )
                  })}
                  <td className={td}>
                    <button
                      type="button"
                      aria-pressed={asked('item', item.id)}
                      className={ds.button.secondarySmall}
                      onClick={() => setAsk({ what: 'item', kindId: kind.id, id: item.id })}
                    >
                      삭제
                    </button>
                  </td>
                </tr>,
                asked('item', item.id) && (
                  <tr key={`${item.id}-ask`}>
                    <td colSpan={staff.length + 3} className={`${td} bg-warning-soft`}>
                      <AskRow
                        yes="삭제"
                        onYes={answer(() => commitKind(kind.id, (old) => ({ ...old, items: old.items.filter((one) => one.id !== item.id) })))}
                        onNo={keep}
                      >
                        {`${item.name} 항목을 삭제할까요? ${lost}`}
                      </AskRow>
                    </td>
                  </tr>
                ),
              ])}
            </tbody>
          </table>
        </TableScroll>
        {adding?.kindId === kind.id && (
          <div className="flex flex-wrap items-center gap-2 border-b border-line bg-accent-soft px-3 py-2 text-small text-muted">
            <input
              type="text"
              aria-label="새 항목 이름"
              maxLength={NAME_MAX}
              placeholder="예: 5000타"
              className={`${smallInput} max-w-50`}
              value={adding.name}
              onChange={(event) => setAdding({ ...adding, name: event.target.value })}
            />
            <input
              type="text"
              inputMode="numeric"
              aria-label="새 항목 가격"
              placeholder="가격"
              className={`${numberInput} max-w-32`}
              value={adding.price}
              onChange={(event) => setAdding({ ...adding, price: event.target.value })}
            />
            <span>원</span>
            {staff.length > 0 && (
              <>
                <span className="ml-2">모두</span>
                <input
                  type="text"
                  inputMode="decimal"
                  aria-label="새 항목 모두 %"
                  placeholder="%"
                  className={`${numberInput} max-w-16`}
                  value={adding.all}
                  onChange={(event) => setAdding({ ...adding, all: event.target.value })}
                />
                <span>%</span>
                <span className="text-caption">넣은 뒤 사람마다 고칠 수 있어요</span>
              </>
            )}
            <button type="button" className={`${ds.button.primarySmall} ml-auto`} onClick={() => addItem(kind, staff)}>
              넣기
            </button>
            <button
              type="button"
              className={ds.button.secondarySmall}
              onClick={() => {
                setAdding(null)
                setProblem(null)
              }}
            >
              그만두기
            </button>
          </div>
        )}
        {(adding?.kindId !== kind.id || problem?.at === kind.id) && (
          <div className="flex flex-col items-start gap-2 px-4 py-3">
            {alertAt(kind.id)}
            {adding?.kindId !== kind.id && (
              <button type="button" className={ds.button.secondarySmall} onClick={() => setAdding({ kindId: kind.id, name: '', price: '', all: '' })}>
                + 항목 추가
              </button>
            )}
          </div>
        )}
      </section>
    )
  }

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={saving} className={ds.button.secondarySmall} onClick={onBack}>
          ‹ 이달 실적으로
        </button>
        <h2 className="text-subtitle font-semibold text-ink">치료 항목 · 가격 · %</h2>
      </div>
      <InfoLine>
        이름 · 가격 · %는 칸을 눌러 바로 고쳐요. 고치면 <b className="font-semibold text-ink">{`지금 보는 달(${m}월)부터`}</b> 새 값으로 계산하고, 지난 달 금액은 그대로 둬요.
      </InfoLine>
      {kinds.map(card)}
      <div className="flex flex-col gap-2 rounded-float border border-dashed border-line-strong px-4 py-3">
        {newKind === null ? (
          <div className="flex flex-wrap items-center gap-2">
            {kinds.length === 0 && (
              <button type="button" className={ds.button.primary} onClick={() => commit(NEW_KIND, careStart())}>
                충격파 · 도수치료로 시작하기
              </button>
            )}
            <button type="button" className={ds.button.secondary} onClick={() => setNewKind('')}>
              + 치료 종류 추가
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              aria-label="새 치료 종류 이름"
              maxLength={NAME_MAX}
              placeholder="예: 주사 · 운동치료"
              className={`${smallInput} max-w-60`}
              value={newKind}
              onChange={(event) => setNewKind(event.target.value)}
            />
            <button type="button" className={ds.button.primarySmall} onClick={addKind}>
              넣기
            </button>
            <button
              type="button"
              className={ds.button.secondarySmall}
              onClick={() => {
                setNewKind(null)
                setProblem(null)
              }}
            >
              그만두기
            </button>
          </div>
        )}
        {alertAt(NEW_KIND)}
      </div>
    </div>
  )
}
