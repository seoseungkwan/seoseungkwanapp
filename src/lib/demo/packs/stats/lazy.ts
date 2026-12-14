/**
 * 읽힐 때 만드는 JSON 칸(jsonb). 표를 열 때는 줄 목록만 만들고, 화면이 그 줄의 몸을 받을 때 센다 → 24달 표를 열어도 화면이 멈추지 않는다.
 * make가 null이면(아직 세는 중) 몸이 null로 나간다 — 화면의 읽기 검사가 그 줄만 뺀다. 다음에 읽을 때 다시 묻는다
 */
export function lazyJson(make: () => object | null): object {
  let made: object | null = null
  const now = (): Record<string | symbol, unknown> => (made ??= make()) as Record<string, unknown> ?? {}
  return new Proxy(
    {},
    {
      get: (_, key) => (key === 'toJSON' ? () => (made ??= make()) : now()[key]),
      has: (_, key) => key in now(),
      ownKeys: () => Reflect.ownKeys(now()),
      getOwnPropertyDescriptor: (_, key) => (key in now() ? { configurable: true, enumerable: true, value: now()[key] } : undefined),
    },
  )
}
