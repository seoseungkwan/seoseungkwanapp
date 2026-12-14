import type { ReactNode } from 'react'

// 위 숫자 칸 넷 또는 셋(specs/cashbook AC-13508.2 · AC-13511.1, design.md §6, 시안 .kpis): 위아래 선 사이를 세로 선으로 나눈다(상자 없음).
// 값을 모르면 부르는 쪽이 value에 '–'를 주고 unit은 뺀다. 좁은 창에서는 칸을 쌓지 않고 이 줄만 옆으로 밀린다(폰 전용 모양 없음)

type KpisProps = {
  /** 구역 이름(화면 읽기). 예: '11월 숫자' */
  label: string
  items: readonly { name: string; value: ReactNode; unit?: string; note: ReactNode }[]
}

export function Kpis({ label, items }: KpisProps) {
  return (
    <section aria-label={label} className="min-w-0 overflow-x-auto border-y border-line">
      <div className={`grid min-w-220 ${items.length === 3 ? 'grid-cols-3' : 'grid-cols-4'}`}>
        {items.map((item) => (
          <div key={item.name} data-kpi className="min-w-0 border-l border-line px-6 py-4 first:border-l-0 first:pl-0">
            <p className="text-small font-semibold text-ink-2">{item.name}</p>
            <p className="mt-1 text-metric font-semibold whitespace-nowrap tabular-nums text-ink">
              {item.value}
              {item.unit ? <small className="ml-0.5 text-body font-medium tracking-normal text-muted">{item.unit}</small> : null}
            </p>
            <p className="mt-0.5 text-small break-keep text-muted">{item.note}</p>
          </div>
        ))}
      </div>
    </section>
  )
}
