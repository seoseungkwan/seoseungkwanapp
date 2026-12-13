import type { SamNeed } from '@/types/sam'

/** 있어야 할 상병들: 코드와 이름. 이 가운데 하나가 있으면 된다 */
export function DxNames({ dx }: { dx: SamNeed['dx'] }) {
  return (
    <ul className="list-none flex flex-wrap gap-x-4 gap-y-1">
      {dx.map((item) => (
        <li key={item.code}>
          <span className="font-semibold text-ink tabular-nums">{item.code}</span> <span>{item.name}</span>
        </li>
      ))}
    </ul>
  )
}
