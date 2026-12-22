'use client'

import { useCallback, useState, type ReactNode } from 'react'
import { useClinicProfile } from '@/components/clinic/useClinicProfile'
import { Icon } from '@/components/common/Icon'
import { saveFile } from '@/components/patients/saveFile'
import { useDesk } from '@/components/shell/role'
import { useReadOnly, useViewing } from '@/components/shell/viewing'
import { ds } from '@/components/ui/classes'
import { monthRange } from '@/lib/analytics/dates'
import { readCoverage } from '@/lib/storage/stats'
import { downloadUisBook, listUisBooks } from '@/lib/storage/uisBooks'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { DateRange } from '@/types/dates'
import { BooksDialog, type UisBookLine } from './BooksDialog'
import { HelperDialog } from './HelperDialog'
import { PullButton } from './PullButton'
import { bookSpan } from './pick'
import { useUisPull, type PullHook } from './PullContext'
import { PullPanel } from './PullPanel'
import { ReachDialog } from './ReachDialog'
import { SpanDialog } from './SpanDialog'

// 대시보드 · 통계에 [자료 불러오기] 단추 · 알림 상자 · 창 넷을 놓는다(spec uis-helper REQ-18112 · REQ-18113). 의사랑 병원이 아니면 모두 null이라 화면이 그대로다.
// 단추를 눌렀을 때만 크롬이 허용을 묻는다(AC-18107.4): 아직 묻지 않은 PC면 먼저 잇고, 이어지면 기간 창을 연다

export type PullUi = {
  pull: PullHook
  /** 의사랑 병원이고 이 화면에 불러오기(또는 올린 숫자 보기 띠)가 있음 */
  shown: boolean
  /** 새로 불러올 수 없는 곳 */
  away: 'owner' | 'admin' | null
  button: ReactNode
  /** 거르기 칸 안의 둘째 단추(통계) */
  small: ReactNode
  panel: ReactNode
  /** 자료가 하나도 없을 때의 큰 안내. manual = 엑셀을 직접 올리는 칸 */
  first(manual: ReactNode): ReactNode
}

type Open = 'span' | 'reach' | 'books' | 'helper' | null

export function usePullUi({ view, savedAt }: { view: DateRange | null; savedAt: string | null }): PullUi {
  const pull = useUisPull()
  const clinic = useClinicProfile()
  const readOnly = useReadOnly()
  const viewing = useViewing()
  const desk = useDesk()
  const [open, setOpen] = useState<Open>(null)
  const [asked, setAsked] = useState(false)
  const close = useCallback(() => setOpen(null), [])
  const uis = clinic.state === 'ready' && clinic.profile.emr === 'uisarang'
  const { link } = pull
  const ready = link.state === 'ready'
  // 단추를 눌러 잇기를 기다리다 이어지면 기간 창을 연다
  if (asked && ready) {
    setAsked(false)
    setOpen('span')
  }

  const admin = uis && readOnly && viewing !== null
  const mine = uis && pull.on && !readOnly && !desk
  const connecting = link.state === 'connecting' || link.state === 'asking'
  const updating = mine && link.status?.update.applying === true ? { from: link.version, to: link.status.update.version } : null
  const away = admin ? 'admin' : mine && !ready && !connecting && link.state !== 'disconnected' ? 'owner' : null
  const running = pull.view.kind === 'run'
  // 크롬에 아직 묻지 않은 PC에서는 눌러야 물을 수 있으므로 잠그지 않는다
  const locked = updating !== null || (!ready && !(link.canAsk && !asked))
  const press = () => {
    if (ready) return setOpen('span')
    setAsked(true)
    link.connect()
  }
  const button = (tone: 'primary' | 'secondary') => (mine ? <PullButton running={running} locked={locked} onPress={press} tone={tone} /> : null)

  // 보는 중이면 보는 의원, 아니면 내 의원 폴더(정책이 한 번 더 막는다)
  const folder = viewing?.hospitalId ?? pull.hospitalId ?? ''
  // 엑셀마다 든 날은 서버의 덮은 기간으로 안다. 못 읽으면 날짜 없이 달만 보인다
  const books = async (): Promise<UisBookLine[]> => {
    const files = await listUisBooks(supabaseBrowser(), folder)
    const [last, first] = [files[0], files.at(-1)]
    if (last === undefined || first === undefined) return []
    const covered = await readCoverage({ from: monthRange(first.month).from, to: monthRange(last.month).to }).catch(() => [])
    return files.map((file) => ({ month: file.month, span: bookSpan(file, covered) }))
  }
  const getBook = async (month: string) => {
    const file = await downloadUisBook(supabaseBrowser(), folder, month)
    saveFile(await file.arrayBuffer(), `의사랑통계_${month}.xlsx`)
  }

  const panel =
    mine || admin ? (
      <>
        <PullPanel
          view={mine ? pull.view : { kind: 'idle' }}
          away={away}
          updating={updating}
          today={pull.today}
          savedAt={savedAt}
          onStop={pull.stop}
          onResume={pull.resume}
          onClose={pull.close}
          onRetryPublish={pull.retryPublish}
          onReach={() => setOpen('reach')}
          onBooks={() => setOpen('books')}
          onHelper={() => setOpen('helper')}
        />
        {open === 'span' && (
          <SpanDialog
            today={pull.today}
            view={view}
            index={pull.index}
            count={pull.count}
            onClose={close}
            onStart={(span, again) => {
              close()
              // 대시보드에서 누른 것만 돌아왔을 때 그 기간을 보인다
              pull.dashDue.current = view === null ? pull.pickedAt + 1 : 0
              pull.start(span, again)
            }}
          />
        )}
        {open === 'reach' && <ReachDialog cards={pull.view.kind === 'done' ? pull.view.cards : null} onClose={close} />}
        {open === 'books' && <BooksDialog load={books} onGet={getBook} onClose={close} />}
        {open === 'helper' && <HelperDialog linked={ready} onConnect={link.connect} onClose={close} />}
      </>
    ) : null

  return {
    pull,
    shown: mine || admin,
    away,
    button: button('primary'),
    small: button('secondary'),
    panel,
    first: (manual) => (mine && away === null ? <FirstBox button={button('primary')} manual={manual} /> : null),
  }
}

/** 자료가 하나도 없을 때(승인 시안 firstBox) */
function FirstBox({ button, manual }: { button: ReactNode; manual: ReactNode }) {
  return (
    <>
      <section aria-label="처음 불러오기" className={`${ds.panel} mt-4 grid justify-items-center gap-3 px-8 py-12 text-center`}>
        <Icon name="reload" size={34} className="text-accent" />
        <h2 className="text-heading-m font-semibold text-balance text-ink">의사랑 자료를 한 번 불러오면 숫자가 채워져요</h2>
        <p className="max-w-160 text-body text-ink-2">
          원하는 기간을 고르면 의사랑 통계에서 엑셀을 대신 받아요. 환자 정보를 뺀 새 엑셀로 다시 만들어 대시보드와 통계를 채우고, 환자 명단은 이 PC에서만 보여 줘요.
        </p>
        {button}
      </section>
      <ManualUpload>{manual}</ManualUpload>
    </>
  )
}

/** 지금까지 쓰던 '엑셀을 직접 올리기' 칸. 단추가 안 될 때만 펼친다 */
export function ManualUpload({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="mt-4 grid gap-3">
      <div>
        <button type="button" aria-expanded={open} className={ds.link} onClick={() => setOpen((now) => !now)}>
          엑셀을 직접 올릴게요
        </button>
      </div>
      {open && children}
    </div>
  )
}
