import type { ReactNode } from 'react'
import { ds } from '@/components/ui/classes'
import { addMonths, monthOf } from '@/lib/analytics/dates'
import { monthShort } from '@/lib/cashbook/format'
import { monthSum } from '@/lib/cashbook/month'
import type { CashData, CashView } from '@/types/cashbook'
import { GoLink, Section } from './bits'

// 처음 열기(specs/cashbook AC-13508.4, 시안 ?s=empty): 달마다 나가는 돈과 직접 적은 줄이 하나도 없을 때.
// 매출 · 직원 급여가 들어와 있는지는 처음 보이는 달(지난달)로 본다

const AFTER = ['달마다 들어온 돈, 나간 돈, 남은 돈', '어디에 많이 썼는지, 지난달보다 늘었는지', '재료비가 매출의 몇 %인지', '치료마다 재료값을 빼면 얼마 남는지']

export function StartView({ data, today, onView }: { data: CashData; today: string; onView(view: CashView): void }) {
  const month = addMonths(monthOf(today), -1)
  const { sales, staffKnown } = monthSum(data, month, today)
  return (
    <div className="relative -m-1 min-w-0 overflow-x-auto p-1">
      <div className="grid min-w-220 not-print:max-lg:min-w-0 grid-cols-[minmax(0,7fr)_minmax(0,5fr)] not-print:max-lg:grid-cols-1 gap-x-12 not-print:max-lg:gap-y-8">
        <Section title="세 가지만 하면 다 보여요">
          <p className="-mt-2 mb-2 text-small text-muted">매출과 급여는 이미 웹앱에 있어서 다시 적지 않아도 돼요.</p>
          <ul className="list-none">
            <Step name="매출" text="통계에 저장된 날마다 매출을 써요">
              {sales === null ? <Missing go="stats" /> : <Done />}
            </Step>
            <Step name="직원 급여" text={`직원 탭에 적은 ${monthShort(month)} 급여를 써요`}>
              {staffKnown ? <Done /> : <Missing go="pay" />}
            </Step>
            <Step name="1. 달마다 나가는 돈 적기" text="월세 · 관리비 · 리스 · 이자처럼 매달 나가는 돈이에요. 한 번만 적어요">
              <button type="button" aria-label="달마다 나가는 돈 적기" onClick={() => onView('fixed')} className={ds.button.primarySmall}>
                적기
              </button>
            </Step>
            <Step name="2. 재료비 넣기" text="재고 탭에서 거래명세서 사진을 올리면 재료비로 들어와요">
              <GoLink to="inventory" name="재고 탭으로" />
            </Step>
            <Step name="3. 치료마다 들어가는 재료 적기" text="치료별 재료비 비율을 볼 때만 필요해요. 나중에 해도 돼요">
              <button type="button" aria-label="치료마다 들어가는 재료 적기" onClick={() => onView('care')} className={ds.button.secondarySmall}>
                적기
              </button>
            </Step>
          </ul>
        </Section>
        <Section title="적고 나면 이렇게 보여요">
          <ul className="grid list-none gap-2 text-body text-ink">
            {AFTER.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </Section>
      </div>
    </div>
  )
}

function Step({ name, text, children }: { name: string; text: string; children: ReactNode }) {
  return (
    <li className="flex items-center gap-3 border-b border-line py-3 last:border-b-0">
      <div className="min-w-0 flex-1">
        <b className="text-body font-semibold text-ink">{name}</b>
        <p className="text-small text-muted">{text}</p>
      </div>
      {children}
    </li>
  )
}

const Done = () => <span className={ds.chip.positive}>들어와 있어요</span>
const Missing = ({ go }: { go: 'stats' | 'pay' }) => (
  <>
    <span className={ds.chip.neutral}>아직 없어요</span>
    <GoLink to={go} />
  </>
)
