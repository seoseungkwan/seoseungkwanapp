import type { ReactNode } from 'react'
import { ds } from '@/components/ui/classes'
import { careRows, caresOf, noPay } from '@/lib/cashbook/care'
import { monthShort, noCareText, ratioText, won } from '@/lib/cashbook/format'
import type { CareCodes, CashData } from '@/types/cashbook'
import { GoLink, NUM, Section, TABLE, TD, TH, TR } from './bits'

// 재료비 비율이 높은 치료 넷(specs/cashbook AC-13508.2, design.md §7 빈 자리 글). 처방 자료는 따로 읽어, 못 읽어도 이 칸만 실패다

const SHOWN = 4

export function TopCare({ data, month, codes, onCare }: { data: CashData; month: string; codes: CareCodes; onCare(): void }) {
  return (
    <Section
      title="재료비 비율이 높은 치료"
      side={
        <button type="button" onClick={onCare} className={`${ds.textButton} text-small!`}>
          모두 보기
        </button>
      }
    >
      <Body data={data} month={month} codes={codes} onCare={onCare} />
    </Section>
  )
}

function Body({ data, month, codes, onCare }: { data: CashData; month: string; codes: CareCodes; onCare(): void }) {
  const { list, gone } = caresOf(data)
  if (list.length === 0 && gone.length > 0) return <Empty text="치료별 재료비에서 치료를 모두 지웠어요." />
  if (list.length === 0)
    return (
      <Empty text="통계 탭 › 처방별 추세에서 치료 묶음을 만들면 여기에 보여요.">
        <GoLink to="stats" />
      </Empty>
    )
  if (codes.state === 'loading')
    return (
      <p aria-busy="true" className="py-2 text-body text-muted">
        치료 자료를 불러오는 중이에요
      </p>
    )
  if (codes.state === 'failed')
    return (
      <Empty text="치료 자료를 불러오지 못했어요.">
        <button type="button" onClick={codes.reload} className={ds.button.secondarySmall}>
          다시 불러오기
        </button>
      </Empty>
    )
  const rows = careRows(codes.codes, data)
  if (rows.length === 0) return <Empty text={noCareText(monthShort(month), codes.codes.length > 0)} />
  const top = rows.filter((row) => row.ratio !== null && row.cost !== 0).slice(0, SHOWN) // careRows가 비율 높은 차례로 준다
  if (top.length === 0 && rows.some(noPay))
    return (
      <Empty text="처방 금액이 0원이라 비율을 몰라요. 1건 받는 돈을 적으면 보여요.">
        <button type="button" onClick={onCare} className={ds.button.secondarySmall}>
          1건 받는 돈 적기
        </button>
      </Empty>
    )
  if (top.length === 0)
    return (
      <Empty text="치료마다 들어가는 재료를 적으면 보여요.">
        <button type="button" onClick={onCare} className={ds.button.secondarySmall}>
          재료 적기
        </button>
      </Empty>
    )
  return (
    <table className={TABLE}>
      <thead>
        <tr>
          <th scope="col" className={TH}>
            치료
          </th>
          <th scope="col" className={`${TH} ${NUM}`}>
            1건 재료값(원)
          </th>
          <th scope="col" className={`${TH} ${NUM}`}>
            비율
          </th>
          <th className={TH}>
            <span className="sr-only">목표와 견줌</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {top.map(({ groupId, name, one, ratio, over }) => (
          <tr key={groupId} className={TR}>
            <th scope="row" className={`${TD} wrap-anywhere`}>
              {name}
            </th>
            <td className={`${TD} ${NUM}`}>{one === null ? '–' : won(one)}</td>
            <td className={`${TD} ${NUM} font-semibold!`}>{ratioText(ratio)}</td>
            <td className={`${TD} ${NUM} w-24`}>{over ? <span className={ds.chip.warning}>목표 넘음</span> : <span className="text-muted">괜찮아요</span>}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Empty({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-3 py-2">
      <p className="text-body text-muted">{text}</p>
      {children}
    </div>
  )
}
