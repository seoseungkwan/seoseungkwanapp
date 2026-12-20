import { Fragment, useId, type CSSProperties, type ReactNode } from 'react'
import { ds } from '@/components/ui/classes'
import { SPEND_KINDS, type SpendKind, type SunapSpend } from '@/lib/storage/sunap'
import type { SunapTotals } from '@/types/sunap'
import { pct, won } from './labels'

// 수납일지 요약 네 칸(spec sunap-ilji AC-4905.1·4905.7, 시안 summaryCards): 수납·지출·내원·예약 · Block 전환.
// 숫자만 받는다(마감 숫자 24칸 + 그날 지출) → 접수 PC 장부와 다른 기기 화면이 같이 쓴다

export const SPEND_LABEL: Record<SpendKind, string> = { cash: '현금', card: '카드', etc: '기타', parking: '현금(주차지원)' }

type Line = { name: ReactNode; mid: string; value: string; sub?: boolean; tone?: 'negative' | 'zero' } | 'hr'

/** 이름 · 가운데(옅게) · 값(진하게) 세 칸 줄. 'hr'은 가는 선 */
function Kv({ lines }: { lines: Line[] }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-x-3 gap-y-1 text-small">
      {lines.map((line, index) =>
        line === 'hr' ? (
          <i key={index} aria-hidden="true" className="col-span-3 my-0.5 h-px bg-line" />
        ) : (
          <Fragment key={index}>
            <span className={line.sub ? 'text-muted' : 'text-ink-2'}>{line.name}</span>
            <span className="text-right whitespace-nowrap text-muted tabular-nums">{line.mid}</span>
            <span
              className={`text-right font-semibold whitespace-nowrap tabular-nums ${
                line.tone === 'negative' ? 'text-negative' : line.tone === 'zero' ? 'text-muted' : 'text-ink'
              }`}
            >
              {line.value}
            </span>
          </Fragment>
        ),
      )}
    </div>
  )
}

/** 요약 카드 하나. 시안 B 숫자 카드 틀(ui-mockb AC-17208.1, ds.metric): 여백 · 모서리 · 마우스 빛 · 차례 등장, 첫 칸(수납)이 대표 */
function Card({ title, small, at, children }: { title: string; small?: string; at: number; children: ReactNode }) {
  const id = useId()
  const featured = at === 0
  return (
    <section
      aria-labelledby={id}
      data-track=""
      data-rise=""
      data-featured={featured ? '' : undefined}
      style={{ '--rise-delay': `${160 + at * 83}ms` } as CSSProperties}
      className={`grid min-w-0 content-start gap-3 ${ds.metric.card} ${featured ? ds.metric.featured : ds.metric.plain}`}
    >
      <h3 id={id} className="flex items-baseline justify-between gap-2 text-body font-semibold text-ink">
        {title} {small !== undefined && <small className="text-caption font-medium text-muted">{small}</small>}
      </h3>
      {children}
    </section>
  )
}

function Big({ value, unit }: { value: string; unit?: string }) {
  return (
    <div className="text-title font-semibold text-ink tabular-nums">
      {value}
      {unit !== undefined && <small className="ml-1 text-small font-medium text-muted">{unit}</small>}
    </div>
  )
}

function Rate({ name, a, b, note, teal }: { name: string; a: number; b: number; note: string; teal?: boolean }) {
  const width = b ? Math.min(100, (a / b) * 100) : 0
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 text-small">
      <span className="font-medium text-ink-2">{name}</span>
      <b className="text-right text-lead font-semibold text-ink tabular-nums">{pct(a, b)}</b>
      <em className="col-span-2 text-caption text-muted not-italic tabular-nums">{note}</em>
      <span aria-hidden="true" className="col-span-2 mt-0.5 h-1.5 overflow-clip rounded-control bg-line">
        <i className={`block h-full rounded-control ${teal ? 'bg-cat-2' : 'bg-accent'}`} style={{ width: `${width}%` }} />
      </span>
    </div>
  )
}

// 서버 숫자 화면(다른 기기·옛 도우미·62일 넘은 날)은 설정을 읽지 않는다: 그 숫자는 마감할 때 설정으로 센 것이라 이름을 늘어놓지 않는다(AC-5503.7)
const UNNAMED = '예약률 ○ 종류 예약만'

/** 신환 예약률 아래 글 뒤쪽(spec sunap-kinds AC-5503.7): 예약률 ○인 종류 이름을 ·로 이어 '예약만', 없으면 안내 */
const reservedText = (names: readonly string[] | null) =>
  names === null ? UNNAMED : names.length > 0 ? `${names.join('·')} 예약만` : '예약률에 넣는 종류가 없어요'

export function SunapCards({
  totals: t,
  spends,
  reserved,
}: {
  totals: SunapTotals
  spends: readonly SunapSpend[]
  /** 설정 목록 차례로 예약률 ○인 종류 이름. null = 설정을 읽지 않는 서버 숫자 화면 */
  reserved: readonly string[] | null
}) {
  const pay: [string, number, number][] = [
    ['현금', t.cash_n, t.cash_won],
    ['카드', t.card_n, t.card_won],
    ['계좌이체', t.transfer_n, t.transfer_won],
    ['미수 입금(현금)', t.paid_cash_n, t.paid_cash_won],
    ['미수 입금(카드)', t.paid_card_n, t.paid_card_won],
    ['FREE', t.free_n, 0],
  ]
  const payCount = pay.reduce((sum, [, n]) => sum + n, 0)
  const payTotal = pay.reduce((sum, [, , w]) => sum + w, 0)
  const spend = SPEND_KINDS.map((kind) => {
    const mine = spends.filter((s) => s.kind === kind)
    return [SPEND_LABEL[kind], mine.length, mine.reduce((sum, s) => sum + s.amount, 0)] as const
  })
  const spendTotal = spends.reduce((sum, s) => sum + s.amount, 0)

  return (
    <div className="grid grid-cols-4 gap-3 max-lg:grid-cols-2 max-md:grid-cols-1">
      <Card title="수납" small={`${won(payCount)}건`} at={0}>
        <Big value={won(payTotal)} unit="원" />
        <Kv
          lines={[
            ...pay.map(([name, n, w]): Line => ({ name, mid: `${won(n)}건`, value: won(w) })),
            'hr',
            { name: '오늘 생긴 미수', mid: `${won(t.unpaid_n)}건`, value: won(t.unpaid_won), sub: true, tone: 'negative' },
          ]}
        />
      </Card>
      <Card title="지출" small={`${won(spends.length)}건`} at={1}>
        <Big value={won(spendTotal)} unit="원" />
        <Kv lines={spend.map(([name, n, w]): Line => ({ name, mid: `${won(n)}건`, value: won(w), tone: w ? undefined : 'zero' }))} />
      </Card>
      <Card title="내원" small="총 내원 대비" at={2}>
        <Big value={won(t.visits)} unit="명" />
        <Kv
          lines={[
            { name: '신환', mid: pct(t.first_n, t.visits), value: `${won(t.first_n)}명` },
            { name: '90일초진', mid: pct(t.d90_n, t.visits), value: `${won(t.d90_n)}명` },
            { name: '재진', mid: pct(t.ret_n, t.visits), value: `${won(t.ret_n)}명` },
            'hr',
            { name: 'Block', mid: pct(t.block_n, t.visits), value: `${won(t.block_n)}명` },
            { name: '물리치료', mid: pct(t.pt_n, t.visits), value: `${won(t.pt_n)}명` },
          ]}
        />
      </Card>
      <Card title="예약 · Block 전환" at={3}>
        <Rate name="신환 예약률" a={t.rsv_first} b={t.first_n} note={`신환 ${won(t.first_n)}명 중 ${won(t.rsv_first)}명 · ${reservedText(reserved)}`} />
        <Rate name="90일 예약률" a={t.rsv_d90} b={t.d90_n} note={`90일초진 ${won(t.d90_n)}명 중 ${won(t.rsv_d90)}명`} teal />
        <Kv
          lines={[
            'hr',
            { name: '신환+Block', mid: `${t.first_block}/${t.first_n}`, value: pct(t.first_block, t.first_n) },
            { name: '90일+Block', mid: `${t.d90_block}/${t.d90_n}`, value: pct(t.d90_block, t.d90_n) },
            {
              name: (
                <>
                  재진+Block <span className="text-muted">(Block 중)</span>
                </>
              ),
              mid: `${t.ret_block}/${t.block_n}`,
              value: pct(t.ret_block, t.block_n),
            },
          ]}
        />
      </Card>
    </div>
  )
}
