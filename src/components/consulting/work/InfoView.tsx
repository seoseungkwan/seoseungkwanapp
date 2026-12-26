'use client'

import { useState } from 'react'
import { ds } from '@/components/ui/classes'
import type { Clinic, ClinicInfo } from '@/types/consulting'
import { Panel } from '../parts/cards'
import { AreaField, DateField, NumberField, TextField, textProblem, useSave } from '../parts/fields'
import { useConsulting } from '../provider'
import { CostPanel } from './CostPanel'
import { blank, LAST_DAY } from './form'

// 의원 정보와 비용(spec consulting AC-13217.8). 빈 칸은 '모름'(null)이고 0과 다르다. 기록을 다 읽은 뒤에만 그려져 있던 값을 빈 칸으로 덮지 않는다

const OPEN_FROM = '1960-01-01'
const emptyInfo = (id: string): ClinicInfo => ({ id, manager: null, openedOn: null, district: null, doctors: null, beds: null, rooms: null, memo: null })

export const InfoView = ({ clinic }: { clinic: Clinic }) => (
  <>
    <InfoPanel key={`info-${clinic.id}`} clinic={clinic} />
    <CostPanel key={`cost-${clinic.id}`} clinic={clinic} />
  </>
)

function InfoPanel({ clinic }: { clinic: Clinic }) {
  const { notes, save: book } = useConsulting()
  const [draft, setDraft] = useState(() => notes.infos.find((i) => i.id === clinic.id) ?? emptyInfo(clinic.id))
  const [said, setSaid] = useState(false)
  const { busy, save, error } = useSave()
  const set = (patch: Partial<ClinicInfo>) => {
    setSaid(false)
    setDraft((now) => ({ ...now, ...patch }))
  }
  const openedProblem = draft.openedOn !== null && (draft.openedOn < OPEN_FROM || draft.openedOn > LAST_DAY) ? '1960년 뒤의 날로 적어 주세요' : null
  const wrong = openedProblem !== null || [draft.manager, draft.district, draft.memo].some((text) => textProblem(text ?? '') !== null)
  const submit = async () => {
    if (wrong) return
    const ok = await save(() => book.info({ ...draft, manager: blank(draft.manager), district: blank(draft.district), memo: blank(draft.memo) }))
    if (ok) setSaid(true)
  }
  return (
    <Panel title={`${clinic.name} 정보`} desc="모르는 칸은 비워 두세요. 빈 칸은 0이 아니라 ‘모름’이에요">
      <div className="grid gap-4">
        <div className="grid grid-cols-3 not-print:max-lg:grid-cols-2 not-print:max-md:grid-cols-1 gap-4">
          <TextField label="담당자" value={draft.manager ?? ''} max={30} onChange={(manager) => set({ manager })} help="이름이나 직책만. 전화번호는 적지 않아요" />
          <DateField label="개원일" value={draft.openedOn} min={OPEN_FROM} max={LAST_DAY} onChange={(openedOn) => set({ openedOn })} error={openedProblem} />
          <TextField label="상권" value={draft.district ?? ''} max={40} placeholder="역 앞, 아파트 단지" onChange={(district) => set({ district })} />
          <NumberField label="원장님 수" value={draft.doctors} max={50} unit="명" onChange={(doctors) => set({ doctors })} help="적으면 원장님 1인당 매출을 이 수로 나눠요" />
          <NumberField label="베드" value={draft.beds} max={300} unit="개" onChange={(beds) => set({ beds })} />
          <NumberField label="치료실" value={draft.rooms} max={100} unit="개" onChange={(rooms) => set({ rooms })} />
        </div>
        <AreaField label="메모" value={draft.memo ?? ''} max={1000} rows={3} onChange={(memo) => set({ memo })} help="방문 전 한 장에도 나와요. 환자 이야기는 적지 않아요" />
        {error}
        <div className="flex items-center gap-3">
          <button type="button" aria-busy={busy || undefined} onClick={() => void submit()} className={ds.button.secondary}>
            의원 정보 저장
          </button>
          <span role="status" className="text-small text-st-muted">
            {said ? '저장했어요' : ''}
          </span>
        </div>
      </div>
    </Panel>
  )
}
