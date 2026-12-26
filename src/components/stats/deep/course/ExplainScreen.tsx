'use client'

import Link from 'next/link'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useDxNames } from '@/components/claim/useDxNames'
import { ErrorCard } from '@/components/common/ErrorCard'
import { formatCount } from '@/components/charts/format'
import { keepTabInside } from '@/components/library/dialogBits'
import { useViewing } from '@/components/shell/viewing'
import { ds } from '@/components/ui/classes'
import { dxNameOf } from '@/lib/precheck/sam/dxNames'
import { readCourse } from '@/lib/storage/courses'
import type { CourseBody, CourseSaved } from '@/types/course'
import { CourseFacts } from './CourseFacts'
import { DxPicker } from './DxPicker'
import { chosenDx, spanMonths } from './text'

// 환자분께 보여 드리는 화면(spec dx-course REQ-21804, 주소 /stats/explain): 앱 틀을 다 덮는 큰 글씨 한 장. 매출 · 탭 · 끊기는 곳은 없다.
// 숫자는 저장된 합계(몇 분인지)뿐이다

type Held = { state: 'reading' } | { state: 'failed' } | { state: 'ready'; saved: CourseSaved | null }
const SAY = 'py-16 text-st-22 text-st-ink-2'

function Shown({ body, code, hospitalName, onPick }: { body: CourseBody; code: string; hospitalName: string; onPick: (code: string) => void }) {
  const names = useDxNames()
  const one = chosenDx(body, code)
  if (one === null) return <p className={SAY}>열두 달 동안 새로 20분 이상 오신 상병이 아직 없어요</p>
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-6 print:hidden">
        <p className="text-st-18 font-semibold text-st-ink-2">{hospitalName}</p>
        <DxPicker body={body} one={one} names={names} onPick={onPick} />
      </div>
      <main className="mt-8 flex flex-col gap-8">
        <div className="flex flex-col gap-3">
          <h1 className="text-st-40 font-semibold text-st-ink">{dxNameOf(names, one.code) || one.code}</h1>
          <p className="text-st-22 text-st-ink-2">{`저희 의원에 이 병으로 새로 오신 ${formatCount(one.n)}분이 12주 동안 어떻게 다니셨는지 센 숫자예요`}</p>
          <p className="text-st-17 text-st-muted">{`${spanMonths(body.span)}에 새로 오신 분`}</p>
        </div>
        <CourseFacts one={one} names={body.names} big />
        <p className="rounded-st bg-accent-soft px-6 py-5 text-st-22 font-semibold text-st-ink">이만큼 오면 낫는다는 뜻이 아니에요. 사람마다 증상과 치료가 달라서, 몇 번 오실지는 원장님과 정해요.</p>
      </main>
    </>
  )
}

export function ExplainScreen({ hospitalId, hospitalName, code: asked = '' }: { hospitalId: string; hospitalName: string; code?: string }) {
  // 이 화면이 이름을 보이는 의원. 연 뒤에 다른 창에서 의원 보기를 끝내거나 시작하면 DB가 주는 줄은 다른 의원 것이 된다(AC-21804.8)
  const shown = useViewing() ?? { hospitalId, name: hospitalName }
  const [held, setHeld] = useState<Held>({ state: 'reading' })
  const [code, setCode] = useState(asked)
  const box = useRef<HTMLDivElement>(null)
  const read = useCallback(() => {
    setHeld({ state: 'reading' })
    readCourse().then(
      (saved) => setHeld({ state: 'ready', saved }),
      () => setHeld({ state: 'failed' }),
    )
  }, [])
  useEffect(() => {
    box.current?.focus()
    read()
  }, [read])
  return (
    <div ref={box} role="dialog" aria-modal="true" aria-label="우리 의원 경험" tabIndex={-1} onKeyDown={keepTabInside} className="fixed inset-0 z-50 overflow-y-auto bg-st-canvas outline-none">
      <div className="mx-auto flex min-h-full max-w-300 flex-col px-8 py-8 max-md:px-4">
        {held.state === 'reading' && (
          <p role="status" className={SAY}>
            읽는 중이에요
          </p>
        )}
        {held.state === 'failed' && (
          <div className="flex flex-col items-start gap-3">
            <ErrorCard code="E-STATS-READ-FAILED" />
            <button type="button" onClick={read} className={ds.button.secondary}>
              다시 읽기
            </button>
          </div>
        )}
        {held.state === 'ready' &&
          (held.saved === null ? (
            <p className={SAY}>아직 센 적이 없어요. 통계 › 깊이 보기 › 병마다 경과에서 먼저 세어 주세요</p>
          ) : held.saved.hospitalId !== shown.hospitalId ? (
            <p className={SAY}>보는 의원이 바뀌었어요. 화면을 새로 고쳐 주세요</p>
          ) : (
            <Shown body={held.saved.body} code={code} hospitalName={shown.name} onPick={setCode} />
          ))}
        <div className="mt-auto pt-8 text-right print:hidden">
          <Link href="/stats" data-back-close className={ds.link}>
            통계로 돌아가기
          </Link>
        </div>
      </div>
    </div>
  )
}
