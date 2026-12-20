'use client'

import Link from 'next/link'
import { useEffect, useId, useMemo, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { Icon } from '@/components/common/Icon'
import { useDemo } from '@/components/demo/useDemo'
import { keepTabInside, useEscape, useReturnFocus } from '@/components/library/dialogBits'
import { look } from '@/components/library/look'
import { ds } from '@/components/ui/classes'
import { isErrorCode } from '@/lib/errors'
import { dayHead } from '@/lib/erp/text'
import type { ErpList, HelperGate } from '@/types/erp'
import type { ErrorCode } from '@/types/errors'
import { planOf, type FillPlan } from './plan'
import { FILL_TITLE, LOOKING, NO_HELPER, OPENED, OPENED_DEMO, STILL_COPY, STOPPED } from './texts'
import { useErpFill, type ErpFillCall } from './useErpFill'

// [ERP에 채우기] 창(specs/erp-tab REQ-11414, 승인 시안 docs/mockups/erp-tab/index.html fill-web). 확인 → [ERP 열기] → 연 뒤, 또는 도우미 안내.
// 통로는 열지 않는다: 묶는 화면이 call · 관문(gate.ts) · 다시 찾기를 넘긴다. 의사랑 의원은 이 창이 뜬 뒤에야 도우미를 찾으므로 관문은 떠 있는 동안 바뀐다.
// 넣기 시작은 여기가 아니라 ERP 창에서 사람이 누른다. 바깥을 눌러도 닫히지 않고 [닫기] · Esc로 닫는다. PC 화면만(폰 전용 모양 없음 → look의 단추)

export type FillDialogProps = {
  list: ErpList
  /** 앱 머리가 쓰는 병원 이름 */
  hospital: string
  gate: HelperGate
  /** useBridge의 helloError(관문 error일 때 글) */
  helloError: string | null
  call: ErpFillCall
  /** [다시 확인]: useBridge의 retry */
  onRetry: () => void
  onClose: () => void
}

/** 도우미가 명령을 모른다 = 옛 판(design.md 7절) */
const UNKNOWN_COMMAND = 'E-HELPER-UNKNOWN-COMMAND'

const BIG = 'text-body text-ink'
const SMALL = 'text-small text-ink-2'
const STRONG = 'font-semibold text-ink'

export function FillDialog({ list, hospital, gate, helloError, call, onRetry, onClose }: FillDialogProps) {
  const demo = useDemo()
  const titleId = useId()
  const box = useRef<HTMLDivElement>(null)
  const main = useRef<HTMLButtonElement>(null)
  const plan = useMemo(() => planOf(list, hospital), [list, hospital])
  const { stage, failure, open, clear } = useErpFill({ call, ready: gate === 'ready', list, hospital })
  const view = stage === 'opened' ? 'opened' : typeof plan === 'string' ? plan : gate === 'ready' && failure === UNKNOWN_COMMAND ? 'old' : gate

  useReturnFocus()
  useEscape(onClose, false)
  // 열릴 때, 그리고 창이 바뀌어 누르던 단추가 사라졌을 때 그 창의 주된 단추로
  useEffect(() => {
    if (!box.current?.contains(document.activeElement)) main.current?.focus()
  }, [view])

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // 이 창을 연 Enter를 누르고 있으면 자동 반복이 초점 받은 단추를 누른다
    if (event.key === 'Enter' && event.repeat) event.preventDefault()
    keepTabInside(event)
  }

  const retry = () => {
    clear()
    onRetry()
  }
  const opening = stage === 'opening'

  /** primary = 이 창의 단추가 [닫기]뿐 */
  const close = (primary: boolean) => (
    <button key="close" ref={primary ? main : undefined} type="button" onClick={onClose} className={primary ? look.primary : look.button}>
      닫기
    </button>
  )
  const again = (
    <button key="retry" ref={main} type="button" onClick={retry} className={look.primary}>
      다시 확인
    </button>
  )

  let title = FILL_TITLE
  let body: ReactNode = null
  /** 알림 카드(오류)는 글이 바뀌는 자리 밖에 둔다: 스스로 읽힌다 */
  let alert: ReactNode = null
  let actions: ReactNode[]

  switch (view) {
    case 'opened': {
      const told = demo ? OPENED_DEMO : OPENED
      title = told.title
      body = (
        <>
          <p className={BIG}>{told.text}</p>
          <p className={SMALL}>{told.tail}</p>
        </>
      )
      actions = [close(true)]
      break
    }
    case 'long':
    case 'none':
      body = <p className={BIG}>{STOPPED[view]}</p>
      actions = [close(true)]
      break
    case 'broken':
      alert = <ErrorCard code="E-ERP-JOB" />
      actions = [close(true)]
      break
    case 'wait':
    case 'ask':
      body = <p className={BIG}>{LOOKING[view]}</p>
      actions = [close(true)]
      break
    case 'error':
      alert = (
        <>
          <CodeCard code={helloError} other="E-BRIDGE-DISCONNECTED" />
          <p className={SMALL}>{STILL_COPY}</p>
        </>
      )
      actions = [close(false), again]
      break
    case 'ready':
      body = typeof plan === 'string' ? null : <Plan plan={plan} />
      alert = failure !== null && <CodeCard code={failure} other="E-ERP-OPEN" />
      actions = [
        close(false),
        <button key="open" ref={main} type="button" aria-busy={opening || undefined} onClick={() => void open()} className={look.primary}>
          {opening ? '여는 중…' : 'ERP 열기'}
        </button>,
      ]
      break
    default: {
      const why = NO_HELPER[view]
      title = why.title
      body = (
        <>
          <p className={BIG}>{why.text}</p>
          <p className={SMALL}>{STILL_COPY}</p>
        </>
      )
      actions = [
        close(false),
        why.setup && (
          <Link key="setup" href="/claim/setup" className={`${look.button} no-underline`}>
            <Icon name="monitor" />
            도우미 받기
          </Link>
        ),
        again,
      ]
    }
  }

  return (
    <div className={`fixed inset-0 z-40 grid place-items-center overflow-y-auto ${ds.tone.scrim} p-6`}>
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} onKeyDown={onKeyDown} className={`${look.layer} grid w-full max-w-130 gap-3 px-6 py-5 outline-hidden`}>
        <div aria-live="polite" className="grid gap-3">
          <h2 id={titleId} className="text-subtitle font-semibold text-ink">
            {title}
          </h2>
          {body}
        </div>
        {alert}
        <div className="mt-1 flex justify-end gap-2">{actions}</div>
      </div>
    </div>
  )
}

/** 시안 fill-web&v=ok: 며칠을 채우나 · 차례 셋 · 병원 이름 */
function Plan({ plan }: { plan: FillPlan }) {
  const { first, last, open, zero, empty, hospital } = plan
  return (
    <>
      <p className={BIG}>
        {first === last ? (
          <>
            <b className="font-semibold">{dayHead(first)}</b> 하루를
          </>
        ) : (
          <>
            <b className="font-semibold">{`${dayHead(first)} ~ ${dayHead(last)}`}</b> 가운데 <b className="font-semibold">{`${open}일`}</b>을
          </>
        )}{' '}
        ERP 마감일지에 채워요.
        {zero > 0 && ` 진료 0건인 ${zero}일은 건너뛰어요.`}
        {empty > 0 && ` 넣을 숫자가 없는 ${empty}일은 건너뛰어요.`}
      </p>
      <ol className="grid list-decimal gap-1.5 rounded-control bg-canvas py-3 pr-4 pl-8.5 text-body text-ink-2">
        <li>
          도우미가 ERP 창을 따로 열어요. <b className={STRONG}>처음 한 번은 그 창에서 ERP에 로그인</b>해 주세요. &apos;자동 로그인&apos;을 켜면 30일 동안 다시 묻지 않아요.
        </li>
        <li>이미 적어 둔 날이 있는지 먼저 살펴봐요. 아직 아무 칸도 바꾸지 않아요.</li>
        <li>
          확인하고 [덮어쓰고 저장 시작]을 누르면 날마다 채우고 <b className={STRONG}>저장까지</b> 해요.
        </li>
      </ol>
      <p className={`wrap-anywhere ${SMALL}`}>
        <b className="font-semibold">{hospital}</b> 숫자예요. ERP도 같은 병원으로 로그인해 주세요.
      </p>
    </>
  )
}

/** 그 번호의 지금 오류 글. 글이 없는 번호(도우미가 준 새 번호)면 other의 글에 그 번호를 붙인다 */
function CodeCard({ code, other }: { code: string | null; other: ErrorCode }) {
  if (code !== null && isErrorCode(code)) return <ErrorCard code={code} />
  return <ErrorCard code={other} detail={code ?? undefined} />
}
