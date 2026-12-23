import type { ReactNode } from 'react'
import { ds } from '@/components/ui/classes'

// 저장 숫자를 읽는 동안의 폰 뼈대 (specs/phone-app AC-19309.4): 머리 · 네 칸 묶음 · 매출 · 목록 · 접힌 줄 — 숫자가 오면 자리가 밀리지 않게 PhoneHead · PhoneBoard와 같은 높이다.
// 어느 뼈대를 보일지는 CSS로 고른다(서버가 그린 첫 화면은 폭을 모른다). 토막 모양은 DashboardSkeleton이 준다

const CELLS = [0, 1, 2, 3] as const
const ROWS = [0, 1, 2] as const

export function PhoneSkeleton({ sales, bone }: { sales: boolean; bone(className: string): ReactNode }) {
  return (
    <div data-phone-part="all" className="md:hidden">
      <div data-phone-part="head" className="flex items-center gap-3 pt-1">
        <div className="flex min-w-0 flex-1 flex-col gap-2.5">
          {bone('h-4 w-35')}
          {bone('h-7 w-55 max-w-full')}
          {bone('h-3.5 w-60 max-w-full')}
        </div>
        {bone('size-11 shrink-0')}
      </div>
      <div data-phone-part="numbers" className={`mt-4 grid grid-cols-4 divide-x divide-line py-3.5 ${ds.panel}`}>
        {CELLS.map((cell) => (
          <div key={cell} className="flex h-13.5 flex-col items-center justify-between py-0.5">
            {bone('h-3.5 w-12')}
            {bone('h-6 w-8')}
          </div>
        ))}
      </div>
      {sales && (
        <div data-phone-part="sales" className={`mt-2.5 flex h-20 flex-col justify-center gap-2.5 px-4 ${ds.panel}`}>
          {bone('h-3.5 w-15')}
          {bone('h-6 w-30')}
        </div>
      )}
      <div data-phone-part="list" className="mt-6">
        {bone('h-5 w-25')}
        <div className={`mt-2.5 divide-y divide-line ${ds.panel}`}>
          {ROWS.map((row) => (
            <div key={row} className="flex min-h-15 items-center gap-3 px-3.5">
              {bone('size-9 shrink-0')}
              {bone('h-4 w-45 max-w-full')}
            </div>
          ))}
        </div>
      </div>
      <div data-phone-part="folds" className={`mt-6 divide-y divide-line ${ds.panel}`}>
        {ROWS.map((row) => (
          <div key={row} className="flex min-h-12.5 items-center px-4">
            {bone('h-4 w-30')}
          </div>
        ))}
      </div>
    </div>
  )
}
