'use client'

import { useId, useMemo, useState, type ReactNode } from 'react'
import type { ClinicInput } from '@/types/consulting'
import type { RxPick } from '@/types/statsBoard'
import { BoardCards, spanFor } from '../BoardCards'
import { Segment } from '../parts/cards'
import { SelectField } from '../parts/fields'
import { useConsulting } from '../provider'
import { useClinicBoard } from '../useClinicBoard'
import { BUNDLES } from './bundles'
import { LaterButton, useSeen } from './common'

// 원장님 · 치료별로 보기(AC-13211.4): 통계 탭과 같은 카드를 묶음 하나씩. 카드가 이미 흰 카드라 이 칸은 카드로 감싸지 않고
// 고르는 줄만 흰 띠에 둔다. 저장본은 이 자리를 처음 볼 때, 묶음의 탭 자료는 그 묶음을 고를 때 처음 읽는다

const ALL = ''

export function CardsPanel({ input }: { input: ClinicInput }) {
  const headingId = useId()
  const { seen, show, ref } = useSeen()
  const heading = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <h2 id={headingId} className="text-st-18 leading-7 font-semibold text-st-ink">
        원장님 · 치료별로 보기
      </h2>
      <p className="text-small text-st-muted">통계 탭과 같은 카드예요. 원장님이나 치료를 고르면 카드가 함께 바뀌어요</p>
    </div>
  )
  return (
    <section aria-labelledby={headingId} className="flex min-w-0 flex-col gap-4">
      {seen ? (
        <Opened input={input} heading={heading} />
      ) : (
        <div ref={ref} className="grid gap-3 rounded-st bg-surface px-6 py-5 shadow-st-card">
          {heading}
          <LaterButton label="카드 불러오기" text="통계 저장본이 커서 이 자리를 볼 때만 읽어요" onShow={show} />
        </div>
      )}
    </section>
  )
}

function Opened({ input, heading }: { input: ClinicInput; heading: ReactNode }) {
  const { today, period } = useConsulting()
  const { clinic } = input
  const [bundleId, setBundleId] = useState(BUNDLES[0].id)
  const [doctor, setDoctor] = useState(ALL)
  const [group, setGroup] = useState(ALL)
  // 원장님 · 치료 이름은 첫 묶음과 같은 탭에서 얻는다(같은 읽기라 새로 부르지 않는다)
  const clinics = useMemo(() => [clinic], [clinic])
  const { span } = useMemo(() => spanFor(period.range, today), [period.range, today])
  const state = useClinicBoard(clinics, BUNDLES[0].parts[0].tab, span).byId[clinic.id]
  const names = state?.kind === 'ready' ? state.data.clinic : null
  // 기간을 바꿔 그 이름이 없어지면 모두로 본다
  const doc = names?.doctors.some((d) => d.code === doctor) ? doctor : null
  const picked = names?.groups.some((g) => g.key === group) ? group : null
  const rx = useMemo((): RxPick => (picked === null ? { kind: 'all' } : { kind: 'group', key: picked }), [picked])
  const bundle = BUNDLES.find((b) => b.id === bundleId) ?? BUNDLES[0]
  const one = names !== null && names.doctors.length <= 1
  return (
    <>
      <div className="grid gap-4 rounded-st bg-surface px-6 py-5 shadow-st-card">
        {heading}
        <div>
          <Segment tabs label="카드 묶음" options={BUNDLES} value={bundle.id} onPick={setBundleId} />
        </div>
        <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
          <SelectField
            label="원장님"
            value={doc ?? ALL}
            onChange={setDoctor}
            disabled={names === null || one}
            options={[{ id: ALL, name: one ? '원장님이 한 분이에요' : '모든 원장님' }, ...(one ? [] : (names?.doctors ?? [])).map((d) => ({ id: d.code, name: d.name }))]}
          />
          <SelectField
            label="치료"
            value={picked ?? ALL}
            onChange={setGroup}
            disabled={names === null || names.groups.length === 0}
            options={[{ id: ALL, name: names?.groups.length === 0 ? '만든 치료 묶음이 없어요' : '모든 치료' }, ...(names?.groups ?? []).map((g) => ({ id: g.key, name: g.name }))]}
          />
        </div>
      </div>
      {bundle.parts.map((part) => (
        <BoardCards key={`${bundle.id}|${part.tab}`} clinic={clinic} tab={part.tab} ids={part.ids} doc={doc} rx={rx} />
      ))}
    </>
  )
}
