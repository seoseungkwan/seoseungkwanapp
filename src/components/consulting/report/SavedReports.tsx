'use client'

import { useState } from 'react'
import { ds } from '@/components/ui/classes'
import { dayText, koreaDay, koreaTime } from '@/lib/consulting/timeline'
import type { SavedReport } from '@/types/consulting'
import { Empty, Panel } from '../parts/cards'
import { Dialog } from '../parts/Dialog'
import { useSave } from '../parts/fields'
import { useConsulting } from '../provider'

// 저장한 보고서(AC-13219.3): 그때 숫자 그대로. 몸은 열 때 읽는다

type Head = Omit<SavedReport, 'body'>
/** 이름 · 저장한 날이 같은 것이 또 있으면 시각까지(전에 부장용 · 원장님용 둘로 저장한 것을 가린다, phone-text AC-21703.4) */
function savedAt(one: Head, list: readonly Head[]): string {
  const day = koreaDay(one.createdAt)
  const twin = list.some((r) => r.id !== one.id && r.title === one.title && koreaDay(r.createdAt) === day)
  return twin ? `${dayText(day)} ${koreaTime(one.createdAt)}` : dayText(day)
}

export function SavedReports({ clinicId, opened, onOpen }: { clinicId: string; opened: string | null; onOpen: (id: string | null) => void }) {
  const { notes, notesFailed } = useConsulting()
  const [removing, setRemoving] = useState<Head | null>(null)
  const list = notes.reports.filter((r) => r.clinicId === clinicId)
  return (
    <Panel title="저장한 보고서">
      {list.length === 0 ? (
        <Empty title={notesFailed ? '저장한 보고서를 읽지 못했어요' : '저장한 보고서가 없어요'} text={notesFailed ? '위의 [다시 불러오기]를 눌러 주세요.' : '[저장]을 누르면 그날 숫자 그대로 여기에 모여요.'} />
      ) : (
        <ul className="list-none">
          {list.map((r) => (
            <li key={r.id} className="border-b border-st-line py-3 last:border-b-0">
              <p className="text-body font-medium text-st-ink">{r.title}</p>
              <p className="text-caption text-st-muted">
                {r.ai ? 'AI로 다듬음 · ' : ''}
                {savedAt(r, list)} 저장
              </p>
              <div className="mt-1 -ml-2 flex">
                <button type="button" aria-label={`${r.title} 열기`} aria-pressed={opened === r.id} onClick={() => onOpen(r.id)} className={ds.button.ghostSmall}>
                  열기
                </button>
                <button type="button" aria-label={`${r.title} 지우기`} onClick={() => setRemoving(r)} className={ds.button.ghostSmall}>
                  지우기
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {removing ? (
        <RemoveDialog
          one={removing}
          onClose={() => setRemoving(null)}
          onDone={() => {
            if (opened === removing.id) onOpen(null)
          }}
        />
      ) : null}
    </Panel>
  )
}

function RemoveDialog({ one, onClose, onDone }: { one: Head; onClose: () => void; onDone: () => void }) {
  const { save } = useConsulting()
  const { busy, error, save: run } = useSave('E-CONSULT-DELETE')
  const remove = async () => {
    if (!(await run(() => save.deleteReport(one.id)))) return
    onDone()
    onClose()
  }
  return (
    <Dialog
      title="이 보고서를 지울까요?"
      width="md"
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <button type="button" disabled={busy} onClick={onClose} className={ds.button.secondary}>
            그대로 두기
          </button>
          <button type="button" aria-busy={busy || undefined} onClick={() => void remove()} className={ds.button.danger}>
            지우기
          </button>
        </>
      }
    >
      <p className="text-body text-ink">{one.title}</p>
      <p className="text-small text-ink-2">지우면 되돌릴 수 없어요.</p>
      {error}
    </Dialog>
  )
}
