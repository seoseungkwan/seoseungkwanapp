import type { PhoneRx } from '@/types/phoneMemo'

// 폰 목록을 처방코드로 거르기(REQ-19121). 받은 목록 안에서만 셈하고 PC에 다시 묻지 않는다

export type RxCode = { code: string; name: string; count: number }

const clean = (text: string) => text.replace(/\s/g, '').toUpperCase()

/** code = 누른 칩, typed = 적은 글. 둘 다 있으면 칩은 적은 글로, 사람은 누른 칩으로 거른다 */
export function pickByCode<T extends { rx: readonly PhoneRx[] }>(items: readonly T[], { code, typed }: { code: string | null; typed: string }) {
  const find = clean(typed)
  const hit = (rx: PhoneRx) => clean(rx.code ?? '').includes(find) || clean(rx.name).includes(find)
  const found = new Map<string, RxCode>()
  for (const { rx } of items) {
    // 한 사람에게 같은 코드가 여러 줄이어도 한 번만 센다
    for (const [key, { name }] of new Map(rx.flatMap((line) => (line.code && hit(line) ? [[line.code, line] as const] : [])))) {
      found.set(key, { code: key, name, count: (found.get(key)?.count ?? 0) + 1 })
    }
  }
  const codes = [...found.values()].sort((a, b) => b.count - a.count || (a.code < b.code ? -1 : 1))
  const on = code !== null || find !== ''
  const shown = on ? items.filter(({ rx }) => rx.some(code === null ? hit : (line) => line.code === code)) : [...items]
  // 적은 글이 처방코드 하나로 모이면 그 칩을 누른 것과 같다
  const one = on && codes.length === 1 && codes[0].count === shown.length ? codes[0] : null
  return { codes, shown, on, picked: code === null ? one : (codes.find((row) => row.code === code) ?? null) }
}

export type CodePick = ReturnType<typeof pickByCode>
