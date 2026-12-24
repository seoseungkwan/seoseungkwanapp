import Link from 'next/link'
import { ErrorCard } from '@/components/common/ErrorCard'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { EXCEL_FAILED, isErrorCode } from '@/lib/errors'
import type { ErrorInfo } from '@/types/errors'

// 청구 화면 오류 카드(AC-013.5). 받는 값은 번호 하나라 원래 오류 내용을 그릴 길이 없다. errors.ts에 없는 번호(도우미가 새로 준 번호)는 번호만 보인다
export function ClaimError({ code }: { code: string }) {
  if (isErrorCode(code)) return <ErrorCard code={code} />
  return (
    <p role="alert" className="rounded-control bg-negative-soft px-4 py-3 text-caption text-ink-2 tabular-nums">
      오류 번호 {code}
    </p>
  )
}

/** 글에 비트 PC 연결 화면(/claim/setup)에만 있는 단추([다시 확인]·[처음 등록]·[다시 등록])가 나오는 번호. 청구 화면에는 그 단추가 없다 */
export const SETUP_CODES: ReadonlySet<string> = new Set([
  'E-EXT-MISSING',
  'E-HELPER-MISSING',
  'E-EXT-OLD',
  'E-BRIDGE-DISCONNECTED',
  'E-BRIDGE-REJECTED',
  'E-BRIDGE-BUSY',
  'E-BIT-IN-USE',
  'E-BIT-NOT-REGISTERED',
  'E-BIT-HOSPITAL-MISMATCH',
  'E-STORE-BROKEN',
])

/**
 * 그 단추가 있는 곳으로 가는 링크(AC-013.5). 그런 번호가 아니면 그리지 않는다. 달 칸 store.load의 E-BIT-HOSPITAL-MISMATCH는 이 카드로 오지 않는다(AC-018.17의 StoreBlockedCard).
 * 일하는 중에 도우미가 멈춤(E-HELPER-STOPPED, claim-learn AC-9315.1)에도 [다시 불러오기] 옆에 붙는다: 글은 [다시 불러오기]를 말하지만 또 멈추면 연결을 확인하러 간다
 */
export function SetupLink({ code }: { code: string }) {
  if (!SETUP_CODES.has(code) && code !== 'E-HELPER-STOPPED') return null
  return (
    <Link href="/claim/setup" className={`${ds.button.secondarySmall} no-underline`}>
      비트 PC 연결 확인
    </Link>
  )
}

/** 번호는 그대로이고 글만 lib/errors.ts의 다른 글인 오류 카드. 오류 카드와 같은 바탕에 아이콘·글 세 줄이다. ErrorCard는 번호로만 글을 찾아 쓸 수 없다 */
export function InfoError({ code, info }: { code: string; info: ErrorInfo }) {
  return (
    <div role="alert" className="flex items-start gap-2 rounded-control bg-negative-soft px-4 py-3">
      <Icon name="stop" className="mt-0.5 shrink-0 text-negative" />
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="text-small font-semibold text-negative">{info.what}</p>
        <p className="text-small text-ink-2">{info.fix}</p>
        <p className="text-caption text-ink-2 tabular-nums">오류 번호 {code}</p>
      </div>
    </div>
  )
}

/** [엑셀 내려받기] 실패(AC-013.4) */
export const ExcelError = ({ code }: { code: string }) => <InfoError code={code} info={EXCEL_FAILED} />
