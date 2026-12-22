'use client'

import { Dialog } from '@/components/consulting/parts/Dialog'
import { ds } from '@/components/ui/classes'
import type { CardCount } from './PullContext'

// 어디까지 보이나요?(spec uis-helper AC-18112.5, 승인 시안 reachDialog). 카드 수는 실제로 센 수다

type Rows = readonly (readonly [string, string])[]
const LOCAL: Rows = [
  ['장기 미방문 명단', '이름 · 전화번호 · 마지막 온 날'],
  ['정기 주사 문자 명단', '환자별 주사 맞은 날'],
  ['예약 문자 명단', '예약일 · 이름 · 전화번호'],
  ['재고에서 나간 양', '처방된 양'],
  ['ERP 마감일지', 'ERP 마감 탭에서 채우고 저장'],
]

export function ReachDialog({ cards, onClose }: { cards: CardCount | null; onClose(): void }) {
  const part = (tone: string, name: string, rows: Rows) => (
    <section aria-label={name}>
      <span className={tone}>{name}</span>
      <dl className="mt-1 grid">
        {rows.map(([title, text]) => (
          <div key={title} className="flex items-center justify-between gap-4 border-b border-line py-2 last:border-b-0">
            <dt className="text-body font-semibold text-ink">{title}</dt>
            <dd className="text-small text-ink-2">{text}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
  return (
    <Dialog
      title="어디까지 보이나요?"
      onClose={onClose}
      width="form"
      footer={
        <button type="button" className={ds.button.primary} onClick={onClose}>
          확인
        </button>
      }
    >
      {part(ds.chip.accent, '새 엑셀을 서버에 올려요 · 어느 PC에서나', [
        ['대시보드', '환자 수 · 신환 · 재진 · 추이'],
        [cards === null ? '통계 카드' : `통계 카드 ${cards.filled}개`, '매출 · 환자 · 재방문 · 처방 · 원장님'],
        ['보고 · AI 리포트 · 의원 비교', '통계 숫자로 만들어요'],
      ])}
      {part(ds.chip.positive, '서버에 안 올려요 · 이 PC에서만 바로', LOCAL)}
      {part(ds.chip.warning, '의사랑 표를 더 확인해야 해요', [
        ['통계 카드 9개', '시간대 6 · 머문 시간 1 · 아픈 부위 2'],
        ['F/U 명단 · 예정 인원', '다시 올 날이 적힌 표'],
        ['수납일지', '접수 시각 · 다음 예약'],
      ])}
      {part(ds.chip.negative, '이 버튼으로는 안 돼요', [
        ['통계 카드 3개', '미수금 받은 돈 · 종류별 예약 · 며칠 전 예약'],
        ['청구메모 자동 입력 · 청구 점검', '차트 글을 읽고 써야 해요'],
      ])}
      <p className={ds.help}>예약 달력 · 수입지출 · 주소록 · 직원처럼 의사랑 자료를 안 쓰는 기능은 지금 그대로예요.</p>
    </Dialog>
  )
}
