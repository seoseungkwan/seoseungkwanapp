'use client'

import { Fragment, useEffect, useId, useRef, useState } from 'react'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { comma } from '@/lib/revisit/text'
import { NEW_TAG_DRAFT, TAG_MAX, condText } from '@/lib/revisit/tags'
import { deleteRevisitTag, updateRevisitTag } from '@/lib/storage/revisitSync'
import type { RevisitRxGroup, RevisitTagDraft, RevisitTagRule } from '@/types/revisit'
import { TAG_LIMIT_TEXT, TagEditor, saveFailText } from './TagEditor'

// 꼬리표 화면 — 목록 · 더하기 · 고치기 · 지우기 확인 줄 (spec revisit-sync REQ-9708 AC-9708.1·9708.3·9708.6·9708.7·9708.8 · AC-9702.3,
// design.md 3-8 · 9절, 시안 docs/mockups/revisit-sync ?s=tags · ?s=tags-err). '리비짓 넣기'의 `꼬리표 N`을 누르면 넣기 화면 대신 이것을 그린다
// (안 메뉴는 RevisitSync, 이 부품을 tags prop으로 받는다). 저장은 저장 층(revisitSync.ts) 함수를 바로 부르고, 되면 onSaved로 부른 쪽이 표를 다시 읽는다.
// 스위치는 누르면 바로 enabled만 저장하고 실패면 되돌린다. 보는 중(readOnly)이면 모든 단추 · 스위치가 aria-disabled이고 저장 · 세기를 하지 않는다.
// 환자 정보 없음 — 꼬리표 규칙과 꼬리표 id별 붙은 분 수(숫자)뿐이다. PC 모양만(넓으면 표만 옆으로 밀린다)

export type RevisitTagsProps = {
  /** 꼬리표 규칙(revisit_plan의 tags) */
  rules: readonly RevisitTagRule[]
  /** 처방 묶음(통계 탭 처방 추세 묶음) — 조건 글 · 마지막 진료 고르기 */
  groups: readonly RevisitRxGroup[]
  /** 마지막 끝난 넣기의 꼬리표 id별 붙은 분 수(revisit_runs tag_counts). 없는 꼬리표는 '—' */
  counts: Readonly<Record<string, number>>
  /** 관리자가 다른 의원을 보는 중 — 읽기만 */
  readOnly: boolean
  /** 저장 · 켜기 · 지우기가 됐다 — 부른 쪽이 계획(꼬리표 표)을 다시 읽는다 */
  onSaved(): void
  /** 편집기 '지금 이 조건에 맞는 분 n명'. 못 세면 null(비트 PC 아님 · 도우미 없음 · 실패) */
  countFor(rule: RevisitTagDraft): Promise<number | null>
  /** 편집기가 닫혔다(취소 · 저장 · 다른 줄로 옮김 · 화면 닫힘) — 부른 쪽이 세기 통로(openRevisitPreview)를 닫는다 */
  onEditorClose?(): void
}

type Editing = { id: string | null; draft: RevisitTagDraft }

const LEAD_HEAD = '리비짓에 넣을 때 조건에 맞는 분께 꼬리표를 붙여요. 리비짓에서 꼬리표로 카톡 보낼 분을 고를 수 있어요. '
const LEAD_BOLD = '조건에서 벗어난 분은 다음 넣기 때 그 꼬리표를 떼요.'
const LEAD_TAIL = ' 꺼 둔 꼬리표는 붙이지 않아요.'
const HEADS = ['켜기', '꼬리표', '조건', '마지막 넣기 때 붙은 분'] as const
const ADD_HINT = '10개까지 · 이름은 띄어쓰기 없이 20자까지'
const FOOT =
  '꼬리표를 더하거나 바꾸면 다음 넣기 때 붙을 분이 달라진 분을 모두 다시 넣어요. 처음 꼬리표 3개(F/U · 정기주사 · 장기미방문)도 고치고 지울 수 있어요.'
const NEW_NAME = '새 꼬리표'

// 머리 칸은 시안 B 칠한 머리(field 바탕 · ink-2, ui-mockb AC-17208.1)라 첫 칸도 좌우 12px을 둔다
const TH = 'h-9 whitespace-nowrap border-b border-line bg-field px-3 text-left font-medium text-ink-2'
const TD = 'h-12 border-b border-line px-3 align-middle'
const FADE = 'opacity-50'
const TAG_NAME =
  "inline-flex h-6 items-center whitespace-nowrap rounded-full border border-line-strong bg-canvas px-2 text-small font-semibold text-ink before:mr-0.5 before:font-medium before:text-muted before:content-['#']"
// 글자 단추(시안 .tbtn: 13px) — 고치기는 accent, 지우기는 negative
const TEXT_BUTTON = `inline-flex cursor-pointer items-center rounded-control text-small font-medium underline-offset-3 transition not-aria-disabled:hover:underline aria-disabled:cursor-not-allowed aria-disabled:opacity-40 ${ds.focusRing}`

const newDraft = (): RevisitTagDraft => ({ ...NEW_TAG_DRAFT, params: { ...NEW_TAG_DRAFT.params } }) as RevisitTagDraft
const draftOf = ({ id, name, enabled, kind, params }: RevisitTagRule): RevisitTagDraft => ({ id, name, enabled, kind, params: { ...params } }) as RevisitTagDraft

/** 켜기 스위치(시안 .sw) */
function Switch({ label, on, disabled, onToggle }: { label: string; on: boolean; disabled: boolean; onToggle(): void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      aria-disabled={disabled || undefined}
      onClick={() => {
        if (!disabled) onToggle()
      }}
      className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full transition aria-disabled:cursor-not-allowed aria-disabled:opacity-40 ${ds.focusRing} ${on ? 'bg-accent' : 'bg-line-strong'}`}
    >
      <span aria-hidden="true" className={`absolute top-0.5 size-4 rounded-full bg-surface transition ${on ? 'left-4.5' : 'left-0.5'}`} />
    </button>
  )
}

export function RevisitTags({ rules, groups, counts, readOnly, onSaved, countFor, onEditorClose }: RevisitTagsProps) {
  const titleId = useId()
  const [editing, setEditing] = useState<Editing | null>(null)
  const [asking, setAsking] = useState<string | null>(null)
  const [removing, setRemoving] = useState(false)
  // 저장을 기다리는 스위치 값(id → 켜짐). 다시 읽은 표가 오면 버린다
  const [pending, setPending] = useState<Readonly<Record<string, boolean>>>({})
  // 지운 줄(다시 읽은 표가 오기 전까지 숨긴다)
  const [gone, setGone] = useState<readonly string[]>([])
  const [failure, setFailure] = useState<string | null>(null)
  // 같은 틀 안에서 두 번 눌러도 저장은 한 번(상태는 다음 그리기에야 바뀐다)
  const busy = useRef(new Set<string>())

  // 다시 읽은 표가 오면(내용이 바뀌면) 기다리던 스위치 값 · 숨긴 줄을 버린다(그리는 중에 앞 값과 견주는 React 방식)
  const rulesKey = rules.map((r) => `${r.id}:${r.enabled}`).join('|')
  const [seenKey, setSeenKey] = useState(rulesKey)
  if (seenKey !== rulesKey) {
    setSeenKey(rulesKey)
    setPending({})
    setGone([])
  }

  // 편집기가 닫히면(취소 · 저장 · 다른 줄 · 화면 닫힘) 알린다 — 세기 통로는 편집기를 열 때마다 새로 연다
  const closeRef = useRef(onEditorClose)
  useEffect(() => {
    closeRef.current = onEditorClose
  })
  const open = readOnly ? null : editing
  const editKey = open === null ? null : (open.id ?? '')
  useEffect(() => {
    if (editKey === null) return
    return () => closeRef.current?.()
  }, [editKey])

  const shown = rules.filter((r) => !gone.includes(r.id)).sort((a, b) => a.sort - b.sort)
  const full = shown.length >= TAG_MAX
  const enabledOf = (rule: RevisitTagRule) => pending[rule.id] ?? rule.enabled

  function startAdd() {
    if (readOnly || full || open !== null) return
    setAsking(null)
    setFailure(null)
    setEditing({ id: null, draft: newDraft() })
  }

  function startEdit(rule: RevisitTagRule) {
    if (readOnly) return
    setAsking(null)
    setFailure(null)
    setEditing({ id: rule.id, draft: draftOf(rule) })
  }

  function askRemove(rule: RevisitTagRule) {
    if (readOnly) return
    setEditing(null)
    setFailure(null)
    setAsking(rule.id)
  }

  function changeDraft(draft: RevisitTagDraft) {
    setEditing((now) => (now === null ? now : { ...now, draft }))
  }

  function saved() {
    setEditing(null)
    onSaved()
  }

  async function toggle(rule: RevisitTagRule) {
    if (readOnly || busy.current.has(rule.id)) return
    const next = !enabledOf(rule)
    busy.current.add(rule.id)
    setPending((now) => ({ ...now, [rule.id]: next }))
    setFailure(null)
    try {
      await updateRevisitTag(rule.id, { enabled: next })
      onSaved()
    } catch (error) {
      setPending((now) => Object.fromEntries(Object.entries(now).filter(([id]) => id !== rule.id)))
      setFailure(saveFailText(error))
    } finally {
      busy.current.delete(rule.id)
    }
  }

  async function remove(rule: RevisitTagRule) {
    if (readOnly || busy.current.has(rule.id)) return
    busy.current.add(rule.id)
    setRemoving(true)
    setFailure(null)
    try {
      await deleteRevisitTag(rule.id)
      setGone((now) => [...now, rule.id])
      setAsking(null)
      onSaved()
    } catch (error) {
      setAsking(null)
      setFailure(saveFailText(error))
    } finally {
      busy.current.delete(rule.id)
      setRemoving(false)
    }
  }

  const editorRow = (now: Editing, original: RevisitTagRule | null) => (
    <tr>
      <td colSpan={5} className="bg-accent-soft pb-4">
        <TagEditor
          original={original}
          draft={now.draft}
          onChange={changeDraft}
          rules={shown}
          groups={groups}
          countFor={countFor}
          onSaved={saved}
          onCancel={() => setEditing(null)}
        />
      </td>
    </tr>
  )

  function row(rule: RevisitTagRule) {
    if (asking === rule.id && !readOnly) {
      return (
        <tr key={rule.id}>
          <td colSpan={5} className="border-b border-line bg-negative-soft px-3 py-2">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <b className="font-semibold text-ink">{`‘${rule.name}’ 꼬리표를 지울까요?`}</b>
              <span className="text-caption text-muted">{`다음 넣기 때 리비짓에서 이 꼬리표가 붙은 ${comma(counts[rule.id] ?? 0)}명의 꼬리표를 떼요. 리비짓의 환자는 그대로예요.`}</span>
              <span className="flex-1" />
              <button type="button" className={ds.button.danger} aria-busy={removing || undefined} onClick={() => void remove(rule)}>
                지우기
              </button>
              <button type="button" className={ds.button.secondary} onClick={() => setAsking(null)}>
                취소
              </button>
            </div>
          </td>
        </tr>
      )
    }
    const on = enabledOf(rule)
    const isEditing = open !== null && open.id === rule.id
    const count = counts[rule.id]
    const cell = `${TD} ${isEditing ? 'bg-accent-soft' : ''}`
    return (
      <Fragment key={rule.id}>
        <tr>
          <td className={`${cell} w-16`}>
            <Switch label={`${rule.name} 켜기`} on={on} disabled={readOnly} onToggle={() => void toggle(rule)} />
          </td>
          <td className={cell}>
            <span className={`${TAG_NAME} ${on ? '' : FADE}`}>{rule.name}</span>
          </td>
          <td className={`${cell} text-ink-2 ${on ? '' : FADE}`}>{condText(rule, groups)}</td>
          <td className={`${cell} whitespace-nowrap text-right ${on ? 'text-ink' : FADE}`}>
            {!on ? <span className="text-caption text-muted">꺼짐</span> : count === undefined ? '—' : `${comma(count)}명`}
          </td>
          <td className={`${cell} w-35 whitespace-nowrap text-right`}>
            {isEditing ? (
              <span className="text-caption text-muted">고치는 중</span>
            ) : (
              <span className="inline-flex items-center gap-3">
                <button type="button" className={`${TEXT_BUTTON} text-accent`} aria-disabled={readOnly || undefined} onClick={() => startEdit(rule)}>
                  고치기
                </button>
                <button type="button" className={`${TEXT_BUTTON} text-negative`} aria-disabled={readOnly || undefined} onClick={() => askRemove(rule)}>
                  지우기
                </button>
              </span>
            )}
          </td>
        </tr>
        {isEditing && editorRow(open, rule)}
      </Fragment>
    )
  }

  const adding = open !== null && open.id === null ? open : null
  const addBlocked = readOnly || full || open !== null

  return (
    <section aria-labelledby={titleId} className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h4 id={titleId} className="text-body font-semibold text-ink">
          꼬리표
        </h4>
        <span className="text-small text-ink-2">
          <b className="font-semibold text-ink">{shown.length}</b>
          {` / ${TAG_MAX}개`}
          {full && (
            <>
              {' '}
              <span className={`${ds.chip.warning} ml-1`}>다 찼어요</span>
            </>
          )}
        </span>
      </div>
      <p className="text-small text-muted">
        {LEAD_HEAD}
        <b className="font-semibold text-ink-2">{LEAD_BOLD}</b>
        {LEAD_TAIL}
      </p>

      <div className={ds.table.wrap}>
        <table aria-labelledby={titleId} className="w-full border-collapse text-small">
          <thead>
            <tr>
              {HEADS.map((head) => (
                <th key={head} scope="col" className={`${TH} ${head === '마지막 넣기 때 붙은 분' ? 'text-right' : ''}`}>
                  {head}
                </th>
              ))}
              <th scope="col" className={TH}>
                <span className="sr-only">고치기 · 지우기</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map(row)}
            {adding !== null && (
              <>
                <tr>
                  <td className={`${TD} w-16 bg-accent-soft`}>
                    <Switch label="새 꼬리표 켜기" on={adding.draft.enabled} disabled={false} onToggle={() => changeDraft({ ...adding.draft, enabled: !adding.draft.enabled })} />
                  </td>
                  <td className={`${TD} bg-accent-soft`}>
                    <span className={TAG_NAME}>{adding.draft.name === '' ? NEW_NAME : adding.draft.name}</span>
                  </td>
                  <td colSpan={2} className={`${TD} bg-accent-soft`}>
                    <span className={ds.chip.accent}>새로 더하는 중</span>
                  </td>
                  <td className={`${TD} bg-accent-soft`} />
                </tr>
                {editorRow(adding, null)}
              </>
            )}
          </tbody>
        </table>
      </div>

      {failure !== null && (
        <p role="alert" className="flex items-start gap-1.5 text-small font-medium text-negative">
          <Icon name="alert" className="mt-0.5 shrink-0" />
          {failure}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <button type="button" className={ds.button.secondarySmall} aria-disabled={addBlocked || undefined} onClick={startAdd}>
          <Icon name="plus" />
          꼬리표 더하기
        </button>
        {full ? <span className="text-small font-medium text-warning">{TAG_LIMIT_TEXT}</span> : <span className="text-caption text-muted">{ADD_HINT}</span>}
      </div>
      <p className="text-caption text-muted">{FOOT}</p>
    </section>
  )
}
