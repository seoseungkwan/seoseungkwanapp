'use client'

import { ds } from '@/components/ui/classes'
import type { Scope, TalkNotes } from '@/lib/consulting/meeting'
import { Panel, Segment, SubTitle } from '../parts/cards'
import { AreaField } from '../parts/fields'
import { withTalk, type Deck, type Draft } from './useDeck'

// 발표 준비 칸(AC-13213.1 · AC-13213.3): 원장님 고르기와 빼기 · 치료 고르기 · 저절로 적은 말 고치기와 빼기

const MODES = [{ id: 'all', name: '모두' }, { id: 'only', name: '고른 분만' }, { id: 'skip', name: '고른 분 빼고' }] as const
const ISSUE_MAX = 5
const ASK_MAX = 8
const TIP_MAX = 5
const TEXT = 300

type Props = { deck: Deck; change: (patch: Partial<Draft>) => void }

export function ScopePanel({ deck: { draft, doctors, treatments }, change }: Props) {
  const { scope, rx } = draft
  const toggle = (list: readonly string[], key: string) => (list.includes(key) ? list.filter((k) => k !== key) : [...list, key])
  const setScope = (next: Scope) => change({ scope: next })
  if (doctors.size < 2 && treatments.size === 0) return null
  return (
    <Panel title="무엇을 볼까요">
      {doctors.size > 1 ? (
        <fieldset className="grid gap-2">
          <legend className="mb-2 text-small font-semibold text-st-ink">원장님</legend>
          <div>
            <Segment label="원장님 고르는 법" options={MODES} value={scope.mode} onPick={(mode) => setScope({ mode, keys: mode === 'all' ? [] : scope.keys })} />
          </div>
          {scope.mode === 'all' ? null : <Checks items={doctors} picked={scope.keys} onToggle={(key) => setScope({ ...scope, keys: toggle(scope.keys, key) })} />}
          {scope.mode !== 'all' && scope.keys.length === 0 ? <p className={ds.help}>한 분 이상 골라 주세요. 그때까지는 모두 보여요.</p> : null}
        </fieldset>
      ) : null}
      {treatments.size > 0 ? (
        <div className={doctors.size > 1 ? 'mt-5 border-t border-st-line pt-5' : ''}>
          <fieldset>
            <legend className="mb-2 text-small font-semibold text-st-ink">치료 묶음 {rx.length === 0 ? '(모두)' : `(${rx.length}개)`}</legend>
            <Checks items={treatments} picked={rx} onToggle={(key) => change({ rx: toggle(rx, key) })} />
          </fieldset>
        </div>
      ) : null}
    </Panel>
  )
}

function Checks({ items, picked, onToggle }: { items: ReadonlyMap<string, string>; picked: readonly string[]; onToggle: (key: string) => void }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1">
      {[...items].map(([key, name]) => (
        <label key={key} className="inline-flex min-h-8 cursor-pointer items-center gap-2 text-small text-st-ink">
          <input type="checkbox" checked={picked.includes(key)} onChange={() => onToggle(key)} className={`size-4 cursor-pointer accent-accent ${ds.focusRing}`} />
          {name}
        </label>
      ))}
    </div>
  )
}

/** 고친 글과 답은 기간마다 따로다: 안 보이는 것이 사라진 것이 아님을 알린다 */
export const TalkElsewhere = ({ deck: { talkElsewhere } }: { deck: Pick<Deck, 'talkElsewhere'> }) =>
  talkElsewhere.length === 0 ? null : <p className="mb-4 text-small text-st-ink-2">다른 기간에서 고친 글과 답이 따로 있어요: {talkElsewhere.join(' · ')}. 그 기간으로 바꾸면 다시 나와요.</p>

export function TalkPanel({ deck, change }: Props) {
  const { talk, draft, talkAt } = deck
  const set = (patch: Partial<TalkNotes>) => change(withTalk(deck, { ...talk, ...patch }))
  const edit = (list: readonly string[], at: number, text: string) => list.map((one, i) => (i === at ? text : one))
  const drop = (list: readonly string[], at: number) => list.filter((_, i) => i !== at)
  // 질문을 빼면 그 답도 같은 자리에서 뺀다
  const padded = talk.asks.map((_, i) => talk.answers[i] ?? '')
  const group = (title: string, name: string, list: readonly string[], max: number, put: (next: string[]) => void, out: (at: number) => void) => (
    <section aria-label={title} className="mt-5 border-t border-st-line pt-5 first:mt-0 first:border-t-0 first:pt-0">
      <SubTitle>{title}</SubTitle>
      <div className="mt-2 grid gap-3">
        {list.map((text, i) => (
          <div key={i} className="grid gap-1">
            <AreaField label={`${name} ${i + 1}`} value={text} max={TEXT} rows={2} onChange={(next) => put(edit(list, i, next))} />
            <button type="button" aria-label={`${name} ${i + 1} 빼기`} onClick={() => out(i)} className={`${ds.button.ghostSmall} justify-self-end`}>
              빼기
            </button>
          </div>
        ))}
        {list.length < max ? (
          <button type="button" onClick={() => put([...list, ''])} className={`${ds.button.secondarySmall} justify-self-start`}>
            {name} 더하기
          </button>
        ) : null}
      </div>
    </section>
  )
  return (
    <Panel
      title="발표에 넣을 말"
      desc="숫자를 보고 저절로 적었어요. 고치거나 빼 주세요"
      action={
        draft.talks[talkAt] ? (
          <button type="button" onClick={() => change(withTalk(deck, null))} className={ds.button.ghostSmall}>
            처음 글로
          </button>
        ) : undefined
      }
    >
      <TalkElsewhere deck={deck} />
      {group('핵심 문제', '문제', talk.issues, ISSUE_MAX, (issues) => set({ issues }), (i) => set({ issues: drop(talk.issues, i) }))}
      {group('여쭤볼 질문', '질문', talk.asks, ASK_MAX, (asks) => set({ asks }), (i) => set({ asks: drop(talk.asks, i), answers: drop(padded, i) }))}
      {group('개선 제안', '제안', talk.tips, TIP_MAX, (tips) => set({ tips }), (i) => set({ tips: drop(talk.tips, i) }))}
    </Panel>
  )
}
