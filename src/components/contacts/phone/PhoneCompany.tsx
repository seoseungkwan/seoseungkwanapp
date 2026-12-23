import type { ReactNode } from 'react'
import { WriteOnly } from '@/components/shell/viewing'
import { ds } from '@/components/ui/classes'
import { telHref } from '@/lib/contacts/fields'
import type { Person } from '@/types/contacts'
import { look } from '../parts/look'
import { PhoneNumber, useTouchDevice } from '../parts/PhoneNumber'

// 폰 업체 화면에만 있는 조각 (specs/phone-app AC-19311.3, 승인 시안 docs/mockups/phone-app/4-contacts.png).
// 폰에서만 그리므로 폭 앞말 클래스가 없다. 칸 · 확인 창 · 저장은 CompanyDetail이 한다

function Line({ size, d }: { size: number; d: string }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
      <path d={d} />
    </svg>
  )
}
const CALL = 'M6 3h4l2 5-3 2a12 12 0 0 0 5 5l2-3 5 2v4a2 2 0 0 1-2 2A17 17 0 0 1 4 5a2 2 0 0 1 2-2z'
const BACK = 'M15 5l-7 7 7 7'

/** 맨 위 줄: [‹] 업체 이름 [고치기] */
export function PhoneTop({ name, onBack, onEdit }: { name: string; onBack(): void; onEdit(): void }) {
  return (
    <div className="mb-3 flex items-center gap-1">
      <button type="button" aria-label="목록" onClick={onBack} className={`-ml-3 grid size-11 shrink-0 cursor-pointer place-items-center rounded-control text-ink active:bg-line ${ds.focusRing}`}>
        <Line size={22} d={BACK} />
      </button>
      <h1 className="min-w-0 flex-1 truncate text-lead font-semibold text-ink">{name}</h1>
      <WriteOnly>
        <button
          type="button"
          aria-label={`${name} 고치기`}
          onClick={onEdit}
          className={`h-11 shrink-0 cursor-pointer rounded-full border border-line-strong px-4 text-body font-semibold text-ink active:bg-line ${ds.focusRing}`}
        >
          고치기
        </button>
      </WriteOnly>
    </div>
  )
}

/** [대표 전화 걸기]. 손가락으로 누르는 기기이고 걸 수 있는 번호일 때만 */
export function CallCompany({ phone }: { phone: string }) {
  const href = telHref(phone)
  if (!useTouchDevice() || href === null) return null
  return (
    <a
      href={href}
      className={`mt-4 flex h-12.5 items-center justify-center gap-2 rounded-control bg-action text-lead font-semibold text-on-action no-underline active:bg-action-hover ${ds.focusRing}`}
    >
      <Line size={20} d={CALL} />
      대표 전화 걸기
    </a>
  )
}

/** 담당자 한 줄: 이름 · 맡은 일 / 번호, [고치기], 전화 걸기 */
export function PhonePerson({ person, onEdit }: { person: Person; onEdit(): void }) {
  const href = telHref(person.mobile)
  const callable = useTouchDevice() && href !== null
  return (
    <div className="flex min-h-15 items-center gap-2 border-b border-line py-2">
      <div className="min-w-0 flex-1">
        <b className="font-semibold wrap-anywhere text-ink">{person.name}</b>
        {person.role !== '' && <span className="ml-2 text-small text-muted">{person.role}</span>}
        {person.mobile !== '' && (
          <div>
            <PhoneNumber value={person.mobile} />
          </div>
        )}
      </div>
      <WriteOnly>
        <button type="button" aria-label={`${person.name} 고치기`} onClick={onEdit} className={`${look.textButtonMuted} h-11! px-2!`}>
          고치기
        </button>
      </WriteOnly>
      {callable && (
        <a
          href={href}
          aria-label={`${person.name}에게 전화 걸기`}
          className={`grid size-11 shrink-0 place-items-center rounded-control border border-line-strong text-ink no-underline active:bg-line ${ds.focusRing}`}
        >
          <Line size={20} d={CALL} />
        </a>
      )}
    </div>
  )
}

/** 줄 묶음을 담는 카드. 마지막 줄의 밑줄은 카드 테두리와 겹쳐 지운다 */
export function PhoneCard({ children }: { children: ReactNode }) {
  return (
    <div
      className={`mt-2.5 px-4 ${ds.panel} [&>article:last-child]:border-b-0 [&>dl>div:last-child]:border-b-0 [&>p]:border-b-0 [&>ul:last-child>li:last-child>div]:border-b-0`}
    >
      {children}
    </div>
  )
}
