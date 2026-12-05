'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { useDesk } from '@/components/shell/role'
import { useReadOnly, WriteOnly } from '@/components/shell/viewing'
import { groupKey } from '@/components/stats/treatmentView'
import { ds } from '@/components/ui/classes'
import { addMonths, monthOf, todayInKorea } from '@/lib/analytics/dates'
import { NO_DOCTOR } from '@/lib/analytics/doctorStats'
import { AD_COST_MAX, GROUP_WEEKLY_MAX, loadAdCosts, loadDoctorGoals, loadGroupGoals, saveAdCost, saveDoctorGoal, saveGroupGoal } from '@/lib/storage/boardTables'
import { readSnapshots } from '@/lib/storage/snapshots'
import { listStatsRxGroups } from '@/lib/storage/statsRxGroups'
import { supabaseBrowser } from '@/lib/supabase/browser'
import { GOAL_COUNT_MAX, GOAL_KEYS, GOAL_REVENUE_MAX, type GoalKey } from '@/types/goals'
import type { DoctorGoal } from '@/types/statsBoard'

// 설정 '통계 목표·광고비' 칸 (spec stats-board REQ-10020 AC-10020.1~10020.3, design.md §6, TASK-18).
// 세 칸: [달마다 광고비](stats_ad_costs) · [원장님별 달 목표](stats_doctor_goals) · [묶음별 주 목표](stats_group_goals). 읽기·저장은 boardTables.ts(RLS).
// 달 고르기 하나가 광고비 · 원장님 목표의 달을 정한다(다음 달 ~ 12달 전). 묶음 목표는 달과 상관없다.
// 원장님 줄 = 저장본 최근 90일(q90d) bit 칸 원장님 표의 이름(진료의 미지정 빼고, 접수 원장님 기준 — 비트 PC가 아닌 곳도 같은 이름) 다음 그 달 목표만 있는 원장님.
// 목표 줄의 doctor 칸은 이 이름이다. 묶음 줄 = 통계 처방 묶음(stats_rx_groups) 가운데 처방 든 것, sortOrder 차례, 열쇠는 통계 탭 groupKey(BoardRxGroup.key와 같음).
// 빈 칸 = 없음: 비우고 저장하면 그 줄을 지운다. [저장]은 바뀐 줄만 차례로 보내고(광고비 → 원장님 → 묶음), 된 줄은 칸 값이 저장된 값이 된다.
// 틀린 값이면 아무것도 보내지 않고 칸 아래 안내(다른 달 칸이면 그 달로 옮김). 저장 실패는 E-STATS-SAVE-FAILED 카드 + [다시 저장](못 한 줄만 다시), 적은 값은 그대로다.
// 읽기는 효과에서만, 실패는 E-STATS-READ-FAILED + [다시 읽기]. 원장 칸이다 — 데스크에게는 그리지 않고 읽지도 않는다.
// 보는 중(admin-view, 관리자가 다른 의원을 읽기만)에는 값만 보이고 칸은 읽기 전용, [저장]이 없다(달은 바꿔 볼 수 있다). 값은 React 상태에만 둔다

const TITLE = '통계 목표·광고비'
const DESCRIPTION = "통계 탭 '광고비 대비 신환' · '원장님별 목표' · '묶음·주 단위 목표' 카드가 이 값을 써요. 칸을 비우고 저장하면 그 값은 지워져요."
const MONTH_HELP = '광고비와 원장님별 목표는 달마다 따로 적어요.'
const GROUP_HELP = '한 주(월–토)에 채울 치료 건수예요.'
const NO_DOCTORS = '비트 PC 저장본(최근 90일)에 원장님이 두 분 이상 있으면 원장님마다 적을 수 있어요.'
const NO_GROUPS = '통계 탭에서 처방 묶음을 저장하면 묶음마다 적을 수 있어요.'
const SAVED = '저장했어요'
const SAME = '바뀐 값이 없어요'
/** 원장님 이름을 읽는 저장본 열쇠 */
const DOCTOR_KEY = 'q90d'
const DOCTOR_NAME_MAX = 20
const WON_PER_MAN = 10_000

const COMMAS = new Intl.NumberFormat('ko-KR')
const GOAL_LABEL: Record<GoalKey, string> = { visits: '내원 (건)', newPatients: '신환 (명)', revenue: '매출 (만 원)' }

const INPUT = `${ds.input} h-9! text-right tabular-nums max-md:h-11!`
const TH = 'h-10 whitespace-nowrap border-b border-line px-2 text-left text-small font-medium text-muted first:pl-0'
const TD = 'border-b border-line px-2 py-1.5 align-top first:pl-0'

/** 칸 하나: 광고비(달) · 원장님 목표(달 · 이름 · 지표) · 묶음 목표(열쇠) */
type Field = { kind: 'ad'; month: string } | { kind: 'doc'; month: string; doctor: string; goal: GoalKey } | { kind: 'grp'; grp: string }
type Base = {
  ads: ReadonlyMap<string, number> // 달 → 원
  docs: ReadonlyMap<string, DoctorGoal> // docKey → 목표
  grps: ReadonlyMap<string, number> // 묶음 열쇠 → 주 목표
  doctors: readonly string[] // 저장본 원장님 이름
  groups: readonly { key: string; name: string }[]
}
type Load = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; base: Base }
type Draft = { field: Field; text: string }
type Status = 'none' | 'saved' | 'same'

const fieldKey = (f: Field) => JSON.stringify(f.kind === 'ad' ? ['ad', f.month] : f.kind === 'doc' ? ['doc', f.month, f.doctor, f.goal] : ['grp', f.grp])
const docKey = (month: string, doctor: string) => JSON.stringify([month, doctor])
const monthName = (month: string) => `${month.slice(0, 4)}년 ${Number(month.slice(5, 7))}월`

/** 칸에 적는 단위(매출은 만 원)의 상한 */
function maxOf(field: Field): number {
  if (field.kind === 'ad') return AD_COST_MAX
  if (field.kind === 'grp') return GROUP_WEEKLY_MAX
  return field.goal === 'revenue' ? GOAL_REVENUE_MAX / WON_PER_MAN : GOAL_COUNT_MAX
}
const badText = (field: Field) => `0~${COMMAS.format(maxOf(field))} 사이의 정수로 적어 주세요`

/** 적은 글 → 저장 값(원 · 건 · 명). 빈 칸 = null, 빈칸·쉼표는 무시, 0 ~ 상한 정수만(아니면 'bad'). 매출은 만 원 × 10,000 */
function parse(field: Field, text: string): number | null | 'bad' {
  const plain = text.replace(/[\s,]/g, '')
  if (plain === '') return null
  const n = /^\d+$/.test(plain) ? Number(plain) : Number.NaN
  if (!(n <= maxOf(field))) return 'bad'
  return field.kind === 'doc' && field.goal === 'revenue' ? n * WON_PER_MAN : n
}

/** 저장된 값 → 칸 글 */
function baseText(base: Base, field: Field): string {
  if (field.kind === 'ad') {
    const won = base.ads.get(field.month)
    return won === undefined ? '' : COMMAS.format(won)
  }
  if (field.kind === 'grp') {
    const weekly = base.grps.get(field.grp)
    return weekly === undefined ? '' : String(weekly)
  }
  const value = base.docs.get(docKey(field.month, field.doctor))?.[field.goal] ?? null
  if (value === null) return ''
  return String(field.goal === 'revenue' ? value / WON_PER_MAN : value)
}

/** 저장본 최근 90일 bit 칸의 원장님 이름(표 차례). 원장님이 한 분이면(single) · 저장본이 없으면 빈 목록 */
async function readDoctorNames(): Promise<string[]> {
  const rows = await readSnapshots([DOCTOR_KEY])
  const bit = rows.find((row) => row.part === 'bit')
  if (bit?.part !== 'bit' || bit.body.doctors.kind !== 'table') return []
  const names = bit.body.doctors.rows.map((row) => row.label).filter((label) => label !== NO_DOCTOR && label.length > 0 && [...label].length <= DOCTOR_NAME_MAX)
  return [...new Set(names)]
}

/** 통계 처방 묶음 가운데 처방 든 것, sortOrder 차례, 같은 열쇠는 처음 것 하나(collect/index.ts boardGroups와 같은 규칙) */
async function readGroupList(): Promise<{ key: string; name: string }[]> {
  const groups = await listStatsRxGroups()
  const seen = new Set<string>()
  return [...groups]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .flatMap((group) => {
      if (group.codes.length === 0) return []
      const key = groupKey(group.codes, group)
      if (seen.has(key)) return []
      seen.add(key)
      return [{ key, name: group.name }]
    })
}

async function readAll(): Promise<Base> {
  // 서버 클라이언트를 만들다 던져도(설정 없는 환경) 읽기 실패로 받는다
  const client = await Promise.resolve().then(() => supabaseBrowser())
  const [ads, docs, grps, doctors, groups] = await Promise.all([loadAdCosts(client), loadDoctorGoals(client), loadGroupGoals(client), readDoctorNames(), readGroupList()])
  return {
    ads: new Map(ads.map(({ month, amount }) => [month, amount])),
    docs: new Map(docs.map((goal) => [docKey(goal.month, goal.doctor), goal])),
    grps: new Map(grps.map(({ grp, weekly }) => [grp, weekly])),
    doctors,
    groups,
  }
}

/** 원장 계정에서만 그린다(데스크는 RLS도 0줄) */
export function StatsBoardSettings() {
  if (useDesk()) return null
  return <StatsBoardCard />
}

function StatsBoardCard() {
  const [load, setLoad] = useState<Load>({ kind: 'loading' })

  const read = useCallback(async () => {
    setLoad({ kind: 'loading' })
    try {
      setLoad({ kind: 'ready', base: await readAll() })
    } catch {
      setLoad({ kind: 'failed' })
    }
  }, [])

  useEffect(() => {
    void read()
  }, [read])

  return (
    <section aria-labelledby="stats-board-settings-title" className={`${ds.panel} flex flex-col gap-3 p-5 max-md:p-4`}>
      <h2 id="stats-board-settings-title" className={ds.panelTitle}>
        {TITLE}
      </h2>
      <p className="text-small text-ink-2">{DESCRIPTION}</p>
      {load.kind === 'loading' && <p className="text-small text-muted">목표·광고비를 읽는 중이에요…</p>}
      {/* 보는 중(관리자)이면 [다시 읽기]도 없이 오류 카드만(읽기만 화면에 눌리는 단추 없음, spec stats-board AC-10027.4) */}
      {load.kind === 'failed' && (
        <div className="flex flex-col items-start gap-2">
          <ErrorCard code="E-STATS-READ-FAILED" />
          <WriteOnly>
            <button type="button" className={ds.button.secondarySmall} onClick={() => void read()}>
              다시 읽기
            </button>
          </WriteOnly>
        </div>
      )}
      {load.kind === 'ready' && <Editor initial={load.base} />}
    </section>
  )
}

function Editor({ initial }: { initial: Base }) {
  const readOnly = useReadOnly()
  const months = useMemo(() => {
    const now = monthOf(todayInKorea())
    return Array.from({ length: 14 }, (_, i) => addMonths(now, 1 - i))
  }, [])
  const [month, setMonth] = useState(months[1]!)
  const [base, setBase] = useState(initial)
  const [drafts, setDrafts] = useState<ReadonlyMap<string, Draft>>(new Map())
  const [bad, setBad] = useState<ReadonlySet<string>>(new Set())
  const [status, setStatus] = useState<Status>('none')
  const [saving, setSaving] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  // 같은 틀 안에서 두 번 눌러도 저장은 한 번(상태는 다음 그리기에야 바뀐다)
  const busy = useRef(false)

  const textOf = (field: Field) => drafts.get(fieldKey(field))?.text ?? baseText(base, field)

  function change(field: Field, text: string) {
    if (readOnly) return
    const key = fieldKey(field)
    setDrafts((now) => new Map(now).set(key, { field, text }))
    setBad((now) => {
      if (!now.has(key)) return now
      const next = new Set(now)
      next.delete(key)
      return next
    })
    setStatus('none')
  }

  // 그 달 원장님 줄: 저장본 이름 다음 그 달 목표만 있는 원장님(이름 차례)
  const doctors = useMemo(() => {
    const extra = [...base.docs.values()]
      .filter((goal) => goal.month === month && !base.doctors.includes(goal.doctor))
      .map((goal) => goal.doctor)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    return [...base.doctors, ...extra]
  }, [base, month])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (readOnly || busy.current) return
    // 바뀐 줄 모으기(칸 하나라도 틀리면 아무것도 보내지 않는다)
    const wrong = new Set<string>()
    let wrongMonth: string | null = null
    const valueOf = (field: Field) => {
      const value = parse(field, textOf(field))
      if (value !== 'bad') return value
      wrong.add(fieldKey(field))
      if (field.kind !== 'grp') wrongMonth ??= field.month
      return null
    }
    const ads = new Map<string, Field>()
    const docs = new Map<string, { month: string; doctor: string }>()
    const grps = new Map<string, Field>()
    for (const { field } of drafts.values()) {
      if (field.kind === 'ad') ads.set(field.month, field)
      else if (field.kind === 'grp') grps.set(field.grp, field)
      else docs.set(docKey(field.month, field.doctor), { month: field.month, doctor: field.doctor })
    }
    type Op = { keys: string[]; run(): Promise<void>; apply(now: Base): Base }
    const ops: Op[] = []
    for (const [m, field] of ads) {
      const amount = valueOf(field)
      if (wrong.size > 0 || amount === (base.ads.get(m) ?? null)) continue
      ops.push({
        keys: [fieldKey(field)],
        run: () => saveAdCost(supabaseBrowser(), m, amount),
        apply: (now) => {
          const next = new Map(now.ads)
          if (amount === null) next.delete(m)
          else next.set(m, amount)
          return { ...now, ads: next }
        },
      })
    }
    for (const [key, { month: m, doctor }] of docs) {
      const fields = GOAL_KEYS.map((goal): Field => ({ kind: 'doc', month: m, doctor, goal }))
      const [visits, newPatients, revenue] = fields.map(valueOf) as [number | null, number | null, number | null]
      const goal: DoctorGoal = { month: m, doctor, visits, newPatients, revenue }
      const before = base.docs.get(key)
      if (wrong.size > 0 || GOAL_KEYS.every((k) => goal[k] === (before?.[k] ?? null))) continue
      ops.push({
        keys: fields.map(fieldKey),
        run: () => saveDoctorGoal(supabaseBrowser(), goal),
        apply: (now) => {
          const next = new Map(now.docs)
          if (visits === null && newPatients === null && revenue === null) next.delete(key)
          else next.set(key, goal)
          return { ...now, docs: next }
        },
      })
    }
    for (const [grp, field] of grps) {
      const weekly = valueOf(field)
      if (wrong.size > 0 || weekly === (base.grps.get(grp) ?? null)) continue
      ops.push({
        keys: [fieldKey(field)],
        run: () => saveGroupGoal(supabaseBrowser(), grp, weekly),
        apply: (now) => {
          const next = new Map(now.grps)
          if (weekly === null) next.delete(grp)
          else next.set(grp, weekly)
          return { ...now, grps: next }
        },
      })
    }
    setBad(wrong)
    setSaveFailed(false)
    if (wrong.size > 0) {
      setStatus('none')
      if (wrongMonth !== null) setMonth(wrongMonth)
      return
    }
    if (ops.length === 0) {
      setStatus('same')
      return
    }
    busy.current = true
    setSaving(true)
    setStatus('none')
    let failed = false
    for (const op of ops) {
      try {
        await op.run()
      } catch {
        failed = true
        break
      }
      // 된 줄은 저장된 값이 되고 그 칸의 적던 글은 지운다
      setBase(op.apply)
      setDrafts((now) => {
        const next = new Map(now)
        for (const key of op.keys) next.delete(key)
        return next
      })
    }
    busy.current = false
    setSaving(false)
    setSaveFailed(failed)
    setStatus(failed ? 'none' : 'saved')
  }

  /** 숫자 칸 하나(이름은 화면 읽기용, 틀리면 칸 아래 안내). 함수로 부른다 — 안에서 만든 부품이면 그릴 때마다 칸이 새로 생겨 초점을 잃는다 */
  function numberInput({ field, label, width }: { field: Field; label: string; width: string }) {
    const key = fieldKey(field)
    const wrong = bad.has(key)
    const errorId = `stats-board-bad-${encodeURIComponent(key)}`
    return (
      <>
        <input
          type="text"
          inputMode="numeric"
          autoComplete="off"
          aria-label={label}
          aria-invalid={wrong || undefined}
          aria-describedby={wrong ? errorId : undefined}
          readOnly={readOnly}
          className={`${INPUT} ${width}`}
          value={textOf(field)}
          onChange={(event) => change(field, event.target.value)}
        />
        {wrong && (
          <p id={errorId} className={`${ds.fieldError} mt-1`}>
            {badText(field)}
          </p>
        )}
      </>
    )
  }

  return (
    <form onSubmit={(event) => void submit(event)} noValidate className="flex flex-col gap-5">
      <div className={ds.field}>
        <label htmlFor="stats-board-month" className={ds.label}>
          달
        </label>
        <select id="stats-board-month" className={`${ds.input} h-9! w-44! max-md:h-11!`} value={month} onChange={(event) => setMonth(event.target.value)}>
          {months.map((m) => (
            <option key={m} value={m}>
              {monthName(m)}
            </option>
          ))}
        </select>
        <p className={ds.help}>{MONTH_HELP}</p>
      </div>

      <section aria-labelledby="stats-board-ad" className="flex flex-col gap-2">
        <h3 id="stats-board-ad" className="text-body font-semibold text-ink">
          달마다 광고비
        </h3>
        <div className="flex flex-col items-start gap-1">
          {numberInput({ field: { kind: 'ad', month }, label: '광고비 (원)', width: 'w-48!' })}
        </div>
        <p className={ds.help}>{`${monthName(month)}에 쓴 광고비예요.`}</p>
      </section>

      <section aria-labelledby="stats-board-doc" className="flex flex-col gap-2">
        <h3 id="stats-board-doc" className="text-body font-semibold text-ink">
          원장님별 달 목표
        </h3>
        {doctors.length === 0 ? (
          <p className="text-small text-muted">{NO_DOCTORS}</p>
        ) : (
          <div className={ds.table.wrap}>
            <table aria-labelledby="stats-board-doc" className="border-collapse text-small">
              <thead>
                <tr>
                  <th scope="col" className={TH}>
                    원장님
                  </th>
                  {GOAL_KEYS.map((goal) => (
                    <th key={goal} scope="col" className={TH}>
                      {GOAL_LABEL[goal]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {doctors.map((doctor) => (
                  <tr key={doctor}>
                    <th scope="row" className={`${TD} pt-3.5 text-left font-medium whitespace-nowrap text-ink`}>
                      {doctor}
                    </th>
                    {GOAL_KEYS.map((goal) => (
                      <td key={goal} className={TD}>
                        {numberInput({ field: { kind: 'doc', month, doctor, goal }, label: `${doctor} ${GOAL_LABEL[goal]}`, width: 'w-32!' })}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="stats-board-grp" className="flex flex-col gap-2">
        <h3 id="stats-board-grp" className="text-body font-semibold text-ink">
          묶음별 주 목표
        </h3>
        {base.groups.length === 0 ? (
          <p className="text-small text-muted">{NO_GROUPS}</p>
        ) : (
          <>
            <div className={ds.table.wrap}>
              <table aria-labelledby="stats-board-grp" className="border-collapse text-small">
                <thead>
                  <tr>
                    <th scope="col" className={TH}>
                      묶음
                    </th>
                    <th scope="col" className={TH}>
                      주 목표 (건)
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {base.groups.map(({ key, name }) => (
                    <tr key={key}>
                      <th scope="row" className={`${TD} pt-3.5 text-left font-medium whitespace-nowrap text-ink`}>
                        {name}
                      </th>
                      <td className={TD}>{numberInput({ field: { kind: 'grp', grp: key }, label: `${name} 주 목표 (건)`, width: 'w-32!' })}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className={ds.help}>{GROUP_HELP}</p>
          </>
        )}
      </section>

      <WriteOnly>
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className={ds.button.primary} aria-busy={saving || undefined}>
            {saveFailed ? '다시 저장' : '저장'}
          </button>
          <span role="status" className="text-small font-medium text-positive">
            {status === 'saved' ? SAVED : status === 'same' ? SAME : ''}
          </span>
        </div>
      </WriteOnly>
      {saveFailed && <ErrorCard code="E-STATS-SAVE-FAILED" />}
    </form>
  )
}
