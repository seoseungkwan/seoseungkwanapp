import type { SamNeed } from '@/types/sam'

/** 있어야 할 상병들: 코드와 이름. 이 가운데 하나가 있으면 된다. also = 이 밖에 맞는 상병(접어 둔다) */
export function DxNames({ dx, also = [] }: { dx: SamNeed['dx']; also?: SamNeed['dx'] }) {
  return (
    <>
      <ul className="list-none flex flex-wrap gap-x-4 gap-y-1">
        {dx.map((item) => (
          <li key={item.code}>
            <span className="font-semibold text-ink tabular-nums">{item.code}</span> <span>{item.name}</span>
          </li>
        ))}
      </ul>
      {also.length > 0 && (
        <details className="mt-1">
          <summary className="w-fit cursor-pointer text-small text-muted hover:text-ink">이 밖에 맞는 상병 {also.length}가지</summary>
          <div className="mt-1">
            <DxNames dx={also} />
          </div>
        </details>
      )}
    </>
  )
}
