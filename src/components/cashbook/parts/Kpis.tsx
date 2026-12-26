import type { CSSProperties, ReactNode } from 'react'
import { ds } from '@/components/ui/classes'

// 위 숫자 칸 넷 또는 셋(specs/cashbook AC-13508.2 · AC-13511.1, design.md §6, 시안 .kpis).
// 시안 B(ui-mockb AC-17208.1): 칸마다 떨어진 숫자 카드(ds.metric) — 첫 칸이 대표(featured), 마우스 빛(data-track), 차례로 떠오른다(data-rise).
// 값을 모르면 부르는 쪽이 value에 '–'를 주고 unit은 뺀다. 폰 · 태블릿에서는 두 칸씩 접고 숫자를 한 단계 작게 쓴다(phone-text)

type KpisProps = {
  /** 구역 이름(화면 읽기). 예: '11월 숫자' */
  label: string
  items: readonly { name: string; value: ReactNode; unit?: string; note: ReactNode }[]
}

export function Kpis({ label, items }: KpisProps) {
  return (
    <section aria-label={label} className="relative min-w-0 overflow-x-auto">
      <div className={`grid min-w-220 not-print:max-lg:min-w-0 gap-3.25 ${items.length === 3 ? 'grid-cols-3 not-print:max-md:grid-cols-2 not-print:max-md:*:first:col-span-2' : 'grid-cols-4 not-print:max-lg:grid-cols-2'}`}>
        {items.map((item, i) => (
          <div
            key={item.name}
            data-kpi
            data-track=""
            data-rise=""
            data-featured={i === 0 ? '' : undefined}
            style={{ '--rise-delay': `${160 + i * 83}ms` } as CSSProperties}
            className={`${ds.metric.card} ${i === 0 ? ds.metric.featured : ds.metric.plain}`}
          >
            <p className={ds.metric.label}>{item.name}</p>
            <p className={`${ds.metric.number} ${i === 0 ? ds.metric.numberFeatured : ds.metric.numberPlain} tabular-nums not-print:max-lg:text-heading-m`}>
              {item.value}
              {item.unit ? <small className={`${ds.metric.unit} tracking-normal text-muted`}>{item.unit}</small> : null}
            </p>
            <p className={`${ds.metric.sub} break-keep`}>{item.note}</p>
          </div>
        ))}
      </div>
    </section>
  )
}
