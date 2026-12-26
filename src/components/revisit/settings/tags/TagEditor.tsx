'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { comma } from '@/lib/revisit/text'
import {
  FU_SPLITS,
  LAPSED_MONTHS,
  NAME_FIX_HINT,
  RECALL_RULES,
  TAG_KINDS,
  TAG_NAME_MAX,
  defaultParams,
  nameCountText,
  nameErrors,
  nextSort,
  paramsErrors,
} from '@/lib/revisit/tags'
import { RevisitStorageError, addRevisitTag, updateRevisitTag } from '@/lib/storage/revisitSync'
import type { FuParams, LapsedParams, RecallParams, RevisitRxGroup, RevisitTagDraft, RevisitTagKind, RevisitTagRule, RxParams } from '@/types/revisit'

// 꼬리표 편집기 (spec revisit-sync REQ-9708 AC-9708.4·9708.5·9708.6, design.md 3-8 · 9절, 시안 ?s=tags · ?s=tags-err의 .ed).
// 이름 칸 · 세는 글 · 막는 글 넷 · 조건 넷과 세부 · [저장] [취소] · '지금 이 조건에 맞는 분 n명'.
// 편집 중 값(draft)은 부른 쪽(꼬리표 표)이 쥔다 — 새 줄 이름 · 스위치가 같은 값을 그린다. 저장은 저장 층 함수를 바로 부른다.
// 맞는 분 수는 countFor(부른 쪽이 이 PC 도우미 · revisit Worker로 센다)에 조건이 바뀔 때만 묻는다(이름만 바뀌면 묻지 않는다).
// 환자 정보 없음 — 꼬리표 이름 · 조건 숫자 · 센 수뿐이다

export type TagEditorProps = {
  /** 고치는 꼬리표(새 꼬리표면 null) — 제목 · 같은 이름 견주기에서 자기 줄 빼기 · 고치기 대상 */
  original: RevisitTagRule | null
  /** 편집 중 값 */
  draft: RevisitTagDraft
  onChange(draft: RevisitTagDraft): void
  /** 지금 꼬리표 목록 — 같은 이름 견주기 · 새 꼬리표 sort */
  rules: readonly RevisitTagRule[]
  /** 처방 묶음(통계 탭 처방 추세 묶음) */
  groups: readonly RevisitRxGroup[]
  /** 이 조건에 맞는 분 수. 못 세면 null */
  countFor(rule: RevisitTagDraft): Promise<number | null>
  /** 저장이 됐다(편집기 닫기 · 표 다시 읽기는 부른 쪽) */
  onSaved(): void
  onCancel(): void
}

/** 10개 한도 글(AC-9708.3 · 9절 저장 실패) */
export const TAG_LIMIT_TEXT = '꼬리표는 10개까지예요(리비짓이 한 분께 10개까지 받아요). 쓰지 않는 꼬리표를 지우고 더해 주세요.'
const SAME_TEXT = '같은 이름의 꼬리표가 이미 있어요.'
const FAILED_TEXT = '저장하지 못했어요. 잠시 뒤 다시 눌러 주세요. 오류 번호 E-REVISIT-SAVE'

/** 꼬리표 저장 · 켜기 · 지우기 실패 줄(design.md 9절) */
export function saveFailText(error: unknown): string {
  if (error instanceof RevisitStorageError && error.reason === 'limit') return TAG_LIMIT_TEXT
  if (error instanceof RevisitStorageError && error.reason === 'same') return SAME_TEXT
  return FAILED_TEXT
}

const SAVE_TAIL = '저장하면 다음 넣기 때 리비짓에 붙여요'
const COUNTING = '지금 이 조건에 맞는 분을 세는 중…'
const GONE_GROUP = '(지운 묶음)'

/** 며칠 칸 글 → 숫자. 숫자가 아니면 0(범위 밖 막는 글이 나온다) */
const readDays = (text: string) => (/^\d{1,4}$/.test(text.trim()) ? Number(text.trim()) : 0)

/** 막는 글 한 줄(그림 + 글) */
function FieldError({ text }: { text: string }) {
  return (
    <p className="flex items-start gap-1.5 text-caption font-medium text-negative">
      <Icon name="alert" size={14} className="mt-0.5 shrink-0" />
      {text}
    </p>
  )
}

/** 세부 고르기 단추 묶음(시안 .seg) */
function Segment<T extends string | number>({ label, options, value, onPick }: { label: string; options: readonly (readonly [T, string])[]; value: T; onPick(value: T): void }) {
  return (
    <span role="group" aria-label={label} className={ds.segment.group}>
      {options.map(([option, text]) => (
        <button key={String(option)} type="button" aria-pressed={option === value} onClick={() => onPick(option)} className={`${ds.segment.button} ${option === value ? ds.segment.on : ds.segment.off}`}>
          {text}
        </button>
      ))}
    </span>
  )
}

/** 체크 상자 한 줄(설정 칸 체크 상자와 같은 모양) */
function Check({ label, checked, onToggle }: { label: string; checked: boolean; onToggle(next: boolean): void }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-small text-ink">
      <span className={ds.checkboxWrap}>
        <input type="checkbox" className={ds.checkbox} checked={checked} onChange={(event) => onToggle(event.target.checked)} />
        <Icon name="check" className={ds.checkboxMark} />
      </span>
      {label}
    </label>
  )
}

const DETAIL = 'flex flex-wrap items-center gap-x-4 gap-y-3 rounded-control bg-canvas px-4 py-3 text-small text-ink-2'
const DETAIL_GROUP = 'inline-flex flex-wrap items-center gap-2'
const DETAIL_KEY = 'font-semibold text-ink'

export function TagEditor({ original, draft, onChange, rules, groups, countFor, onSaved, onCancel }: TagEditorProps) {
  const titleId = useId()
  const nameId = useId()
  const nameErrorId = useId()
  const daysErrorId = useId()
  const kindIds = useId()
  const [daysText, setDaysText] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [counted, setCounted] = useState<{ key: string; n: number | null } | null>(null)
  // 같은 틀 안에서 두 번 눌러도 저장은 한 번(상태는 다음 그리기에야 바뀐다)
  const busy = useRef(false)
  // 세기는 조건이 바뀔 때만 — 이름 · 부른 쪽 함수가 바뀌어도 다시 묻지 않게 마지막 값을 둔다
  const latest = useRef({ draft, countFor })
  useEffect(() => {
    latest.current = { draft, countFor }
  })

  const names = nameErrors(draft.name, rules, original?.id ?? null)
  const params = paramsErrors(draft.kind, draft.params)
  const blocked = names.length > 0 || params.length > 0
  const ruleKey = params.length === 0 ? JSON.stringify([draft.kind, draft.params]) : null

  useEffect(() => {
    if (ruleKey === null) return
    let live = true
    const [kind, ruleParams] = JSON.parse(ruleKey) as [RevisitTagKind, RevisitTagDraft['params']]
    const rule = { ...latest.current.draft, kind, params: ruleParams } as RevisitTagDraft
    const done = (n: number | null) => {
      if (live) setCounted({ key: ruleKey, n })
    }
    latest.current
      .countFor(rule)
      .then((n) => done(typeof n === 'number' && Number.isInteger(n) && n >= 0 ? n : null))
      .catch(() => done(null))
    return () => {
      live = false
    }
  }, [ruleKey])

  const change = (next: Partial<RevisitTagDraft>) => onChange({ ...draft, ...next } as RevisitTagDraft)
  const changeParams = (next: Partial<FuParams> | Partial<RecallParams> | Partial<LapsedParams> | Partial<RxParams>) =>
    change({ params: { ...draft.params, ...next } } as Partial<RevisitTagDraft>)
  const pickKind = (kind: RevisitTagKind) => {
    if (kind === draft.kind) return
    setDaysText(null)
    change({ kind, params: defaultParams(kind, groups) } as Partial<RevisitTagDraft>)
  }

  async function save() {
    if (blocked || busy.current) return
    busy.current = true
    setSaving(true)
    setFailure(null)
    try {
      if (original === null) await addRevisitTag({ ...draft, id: null, sort: nextSort(rules) })
      else await updateRevisitTag(original.id, { name: draft.name, kind: draft.kind, params: draft.params } as Partial<RevisitTagDraft>)
      onSaved()
    } catch (error) {
      setFailure(saveFailText(error))
    } finally {
      busy.current = false
      setSaving(false)
    }
  }

  const length = Array.from(draft.name).length
  const title = original === null ? '새 꼬리표' : `‘${original.name}’ 고치기`

  let hint = ''
  if (names.length > 0) hint = NAME_FIX_HINT
  else if (ruleKey !== null) {
    const head = counted?.key !== ruleKey ? COUNTING : counted.n === null ? null : `지금 이 조건에 맞는 분 ${comma(counted.n)}명`
    hint = head === null ? SAVE_TAIL : `${head} · ${SAVE_TAIL}`
  }

  function daysField(prefix: string) {
    const days = (draft.params as FuParams | RecallParams).days
    const invalid = params.length > 0
    return (
      <span className={DETAIL_GROUP}>
        <span className={DETAIL_KEY}>{prefix}</span>
        <span className="w-18">
          <input
            type="text"
            inputMode="numeric"
            aria-label="며칠 안"
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? daysErrorId : undefined}
            className={`${ds.input} text-right`}
            value={daysText ?? String(days)}
            onChange={(event) => {
              setDaysText(event.target.value)
              changeParams({ days: readDays(event.target.value) })
            }}
          />
        </span>
        <span>일 안</span>
      </span>
    )
  }

  function detail() {
    switch (draft.kind) {
      case 'fu': {
        const p = draft.params as FuParams
        return (
          <div className={DETAIL}>
            <span className={DETAIL_GROUP}>
              <span className={DETAIL_KEY}>구분</span>
              <Segment label="구분" options={FU_SPLITS} value={p.split} onPick={(split) => changeParams({ split })} />
            </span>
            {daysField('다음 날짜가 오늘부터')}
            <Check label="조건부(“아프면 오세요”) 날짜도" checked={p.cond} onToggle={(cond) => changeParams({ cond })} />
          </div>
        )
      }
      case 'recall': {
        const p = draft.params as RecallParams
        return (
          <div className={DETAIL}>
            <span className={DETAIL_GROUP}>
              <span className={DETAIL_KEY}>주사</span>
              <Segment label="주사" options={RECALL_RULES} value={p.rule} onPick={(rule) => changeParams({ rule })} />
            </span>
            {daysField('다음 예정일이 오늘부터')}
            <Check label="지난 예정도" checked={p.past} onToggle={(past) => changeParams({ past })} />
          </div>
        )
      }
      case 'lapsed':
        return (
          <div className={DETAIL}>
            <span className={DETAIL_GROUP}>
              <span className={DETAIL_KEY}>마지막 내원 뒤</span>
              <Segment label="마지막 내원 뒤" options={LAPSED_MONTHS} value={(draft.params as LapsedParams).months} onPick={(months) => changeParams({ months })} />
              <span>넘게 안 오신 분</span>
            </span>
            <span className="text-caption text-muted">2년이 넘은 분은 붙이지 않아요(장기 미방문 명단과 같아요)</span>
          </div>
        )
      case 'rx': {
        const group = (draft.params as RxParams).group
        const empty = groups.length === 0
        const known = groups.some((g) => g.id === group)
        return (
          <div className={DETAIL}>
            <span className={DETAIL_GROUP}>
              <span className={DETAIL_KEY}>처방 묶음</span>
              <span className="w-50">
                <select
                  aria-label="처방 묶음"
                  aria-disabled={empty || undefined}
                  className={ds.input}
                  value={group}
                  onChange={(event) => {
                    if (!empty) changeParams({ group: event.target.value })
                  }}
                >
                  {!known && <option value={group}>{empty ? '' : GONE_GROUP}</option>}
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </span>
            </span>
            {!empty && <span className="text-caption text-muted">마지막 내원 때 이 묶음 처방이 있었던 분 · 묶음은 통계 탭 처방 추세에서 정해요</span>}
          </div>
        )
      }
    }
  }

  return (
    <div role="group" aria-labelledby={titleId} className="mx-3 flex flex-col gap-4 rounded-float border border-line bg-surface px-5 py-4">
      <p id={titleId} className="text-body font-semibold text-ink">
        {title}
      </p>

      <div className={ds.field}>
        <label htmlFor={nameId} className={ds.label}>
          꼬리표 이름
        </label>
        <div className="w-90 max-w-full">
          <input
            id={nameId}
            type="text"
            autoComplete="off"
            autoFocus
            className={ds.input}
            value={draft.name}
            aria-invalid={names.length > 0 || undefined}
            aria-describedby={names.length > 0 ? nameErrorId : undefined}
            onChange={(event) => change({ name: event.target.value })}
          />
        </div>
        <p className={length > TAG_NAME_MAX ? 'text-caption font-semibold text-negative' : 'text-caption text-muted'}>{nameCountText(draft.name)}</p>
        <div id={nameErrorId} className="flex flex-col gap-1">
          {names.map((text) => (
            <FieldError key={text} text={text} />
          ))}
        </div>
      </div>

      <div className={ds.field}>
        <span className={ds.label}>조건</span>
        <div role="radiogroup" aria-label="조건" className="grid grid-cols-4 not-print:max-md:grid-cols-2 gap-2">
          {TAG_KINDS.map(({ kind, title: kindTitle, desc }) => {
            const on = draft.kind === kind
            return (
              <button
                key={kind}
                type="button"
                role="radio"
                aria-checked={on}
                aria-labelledby={`${kindIds}-${kind}-t`}
                aria-describedby={`${kindIds}-${kind}-d`}
                onClick={() => pickKind(kind)}
                className={`relative flex cursor-pointer flex-col items-start gap-0.5 rounded-control border py-2 pr-3 pl-9 text-left transition ${ds.focusRing} ${
                  on ? 'border-accent bg-accent-soft' : 'border-line-strong bg-surface hover:bg-canvas'
                }`}
              >
                <span aria-hidden="true" className={`absolute top-3 left-3 size-4 rounded-full bg-surface ${on ? 'border-5 border-accent' : 'border border-line-strong'}`} />
                <b id={`${kindIds}-${kind}-t`} className="text-small font-semibold text-ink">
                  {kindTitle}
                </b>
                <span id={`${kindIds}-${kind}-d`} className="text-caption text-muted">
                  {desc}
                </span>
              </button>
            )
          })}
        </div>
        {detail()}
        <div id={daysErrorId} className="flex flex-col gap-1">
          {params.map((text) => (
            <FieldError key={text} text={text} />
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <button type="button" className={ds.button.primarySmall} aria-disabled={blocked || undefined} aria-busy={saving || undefined} onClick={() => void save()}>
          저장
        </button>
        <button type="button" className={ds.button.secondarySmall} onClick={onCancel}>
          취소
        </button>
        {hint !== '' && <span className="text-caption text-muted">{hint}</span>}
      </div>
      {failure !== null && (
        <p role="alert" className="flex items-start gap-1.5 text-small font-medium text-negative">
          <Icon name="alert" className="mt-0.5 shrink-0" />
          {failure}
        </p>
      )}
    </div>
  )
}
