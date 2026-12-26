'use client'

import { ds } from '@/components/ui/classes'
import type { Bookings } from '@/lib/consulting/journey'
import type { Asked } from '../provider'
import { Kpi, MetricRow, Panel, SubTitle } from '../parts/cards'
import { ScreenTable } from '../parts/DataTable'
import { missing, people, percent, WhyLine } from './parts'

// 예약(AC-13212.5): 안 온 예약 · 안 온 뒤 다시 옴 · 취소 뒤 다시 예약 · 다음 예약 없이 간 신환. 자료마다 따로 모르면 그 칸만 비운다

const cases = (n: number) => `${n.toLocaleString('ko-KR')}건`

export function BookingCard({ bookings, slots }: { bookings: Bookings; slots: Asked<unknown> }) {
  const { noshow, comeBack, rebook, noNext } = bookings
  const off = missing(noshow)
  return (
    <Panel title="예약">
      <MetricRow cols={4}>
        <Kpi label="예약하고 안 온 분" value={off ? null : percent(noshow.noshowRate)} why={off ? noshow.why : undefined} sub={off ? undefined : `예약 ${cases(noshow.n)} 가운데 ${cases(noshow.noshow)}`} basis="actual" />
        <Kpi label="취소한 예약" value={off ? null : percent(noshow.cancelRate)} why={off ? noshow.why : undefined} sub={off ? undefined : `예약 ${cases(noshow.n)} 가운데 ${cases(noshow.cancel)}`} basis="actual" />
        <Kpi
          label="취소 뒤 14일 안 다시 예약"
          value={missing(rebook) ? null : percent(rebook.rate)}
          why={missing(rebook) ? (slots.state === 'loading' ? '예약을 읽는 중이에요' : rebook.why) : undefined}
          sub={missing(rebook) ? undefined : `14일이 지난 취소 ${cases(rebook.n)} 가운데 ${cases(rebook.back)}`}
          basis="actual"
          help="같은 담당자로 다시 잡은 예약만 알아봐요. 실제보다 적을 수 있어요"
        />
        <Kpi label="다음 예약 없이 간 신환" value={missing(noNext) ? null : percent(noNext.rate)} why={missing(noNext) ? noNext.why : undefined} sub={missing(noNext) ? undefined : `마감한 ${noNext.days}일의 신환 ${people(noNext.base)} 가운데 ${people(noNext.n)}`} basis="actual" help="예약 없이 오셔도 되는 분이나 치료가 끝난 분도 들어 있어요" />
      </MetricRow>
      {slots.state === 'failed' ? (
        <button type="button" onClick={slots.retry} className={`${ds.button.secondarySmall} mt-3`}>
          예약 다시 읽기
        </button>
      ) : null}
      <div className="mt-5 grid grid-cols-2 not-print:max-md:grid-cols-1 gap-x-8 not-print:max-md:gap-y-5 border-t border-st-line pt-4">
        <div className="min-w-0">
          <SubTitle>안 온 뒤 다시 온 분</SubTitle>
          {missing(comeBack) ? (
            <WhyLine>{comeBack.why}</WhyLine>
          ) : (
            <ScreenTable
              caption="예약한 날 안 온 뒤 다시 온 분"
              head={['며칠 안', { name: '안 온 예약', num: true }, { name: '다시 옴', num: true }, { name: '비율', num: true }]}
              rows={comeBack.map((b) => ({ key: String(b.days), cells: [`${b.days}일 안`, cases(b.n), cases(b.back), percent(b.rate)] }))}
            />
          )}
        </div>
        <div className="min-w-0">
          <SubTitle>예약 종류별</SubTitle>
          {off ? (
            <WhyLine>{noshow.why}</WhyLine>
          ) : (
            <ScreenTable
              caption="예약 종류별 안 온 예약과 취소"
              head={['종류', { name: '예약', num: true }, { name: '안 옴', num: true }, { name: '취소', num: true }]}
              rows={noshow.kinds.map((k) => ({ key: k.name, cells: [k.name, cases(k.n), cases(k.noshow), cases(k.cancel)] }))}
            />
          )}
        </div>
      </div>
    </Panel>
  )
}
