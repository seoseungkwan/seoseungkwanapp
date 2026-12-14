import { describe, expect, it } from 'vitest'
import { createFiles, type DemoFiles } from './files'
import { openKeeper } from './store'
import type { DemoFile } from './types'

// 체험 파일 저장소(specs/demo design.md 3절 5번 · 4절). 주소 · 파일은 모두 지어낸 것이다
const ORIGIN = 'https://demo-test.supabase.co'
const TODAY = '2026-12-14'

function memory(): Storage & { size(): number } {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
    clear: () => map.clear(),
    size: () => [...map.values()].reduce((sum, text) => sum + text.length, 0),
  }
}

const first = (): Record<string, DemoFile> => ({
  'library/guide': { name: '안내.txt', type: 'text/plain', body: '지어낸 안내' },
  'library/제목 하나.bin': { name: '그림.png', type: 'image/png', body: new Uint8Array([1, 2, 255]) },
})
const open = (storage: Storage | null = null, files = first) => createFiles({ files, keeper: openKeeper(storage, TODAY), origin: ORIGIN })
const ask = (box: DemoFiles, method: string, path: string, body: unknown = null) =>
  box.answer({ method, url: new URL(`${ORIGIN}/storage/v1${path}`), headers: new Headers(), body })
const bytes = async (blob: Blob | undefined) => [...new Uint8Array((await blob?.arrayBuffer()) ?? [])]

describe('AC-14003.9 서명 주소를 파일로', () => {
  it('AC-14003.9: 서명 주소 · 이름 붙은 주소를 파일로 바꾼다', async () => {
    const box = open()
    const signed = (await (await ask(box, 'POST', '/object/sign/library/guide', '{"expiresIn":60}')).json()) as { signedURL: string }
    expect(signed.signedURL).toBe('/object/sign/library/guide?token=demo')
    const plain = box.open(`${ORIGIN}/storage/v1${signed.signedURL}`)
    expect(plain?.name).toBe('안내.txt')
    expect(await plain?.blob.text()).toBe('지어낸 안내')
    const named = new URL(`${ORIGIN}/storage/v1${signed.signedURL}`)
    named.searchParams.set('download', '의원 #1 + 안내.txt')
    expect(box.open(named)?.name).toBe('의원 #1 + 안내.txt')
    const image = box.open(`${ORIGIN}/storage/v1/object/sign/library/${encodeURIComponent('제목 하나.bin')}?token=demo`)
    expect(image?.blob.type).toBe('image/png')
    expect(await bytes(image?.blob)).toEqual([1, 2, 255])
  })

  it('AC-14003.9: 저장소 주소가 아니거나 없는 파일이면 null이다', () => {
    const box = open()
    for (const url of ['https://example.com/a', `${ORIGIN}/rest/v1/tasks`, `${ORIGIN}/storage/v1/object/sign/library/nope?token=demo`, '말이 안 됨']) {
      expect(box.open(url)).toBeNull()
    }
    expect(box.owns(`${ORIGIN}/storage/v1/object/sign/library/nope`)).toBe(true)
    expect(box.owns('https://example.com/storage/v1/object/a/b')).toBe(false)
    expect(box.owns(`${ORIGIN}/rest/v1/tasks`)).toBe(false)
  })

  it('AC-14003.9: 처음 파일은 처음 볼 때 한 번만 만든다', () => {
    let made = 0
    const box = open(null, () => {
      made += 1
      return first()
    })
    expect(made).toBe(0)
    box.open(`${ORIGIN}/storage/v1/object/sign/library/guide`)
    box.open(`${ORIGIN}/storage/v1/object/sign/library/guide`)
    expect(made).toBe(1)
  })
})

describe('AC-14004.2 올린 파일', () => {
  it('AC-14004.2: 새로 고쳐도 올린 파일은 있고 지운 파일은 없다', async () => {
    const storage = memory()
    const box = open(storage)
    expect((await ask(box, 'POST', '/object/photos/a.bin', new Blob([new Uint8Array([0, 200, 7])], { type: 'image/jpeg' }))).status).toBe(200)
    expect((await ask(box, 'DELETE', '/object/library', '{"prefixes":["guide"]}')).status).toBe(200)
    const again = open(storage)
    const photo = again.open(`${ORIGIN}/storage/v1/object/sign/photos/a.bin`)
    expect(photo?.blob.type).toBe('image/jpeg')
    expect(await bytes(photo?.blob)).toEqual([0, 200, 7])
    expect(again.open(`${ORIGIN}/storage/v1/object/sign/library/guide`)).toBeNull()
    expect(again.open(`${ORIGIN}/storage/v1/object/sign/library/${encodeURIComponent('제목 하나.bin')}`)).not.toBeNull()
  })

  it('AC-14004.3: 큰 파일은 그 창에만 두고, 저장 자리를 다 쓰지 않는다', async () => {
    const storage = memory()
    const box = open(storage)
    for (let i = 0; i < 6; i += 1) await ask(box, 'POST', `/object/photos/${i}`, new Blob([new Uint8Array(900_000)]))
    await ask(box, 'POST', '/object/photos/big', new Blob([new Uint8Array(3_000_000)]))
    expect(storage.size()).toBeLessThan(2_500_000)
    expect(box.open(`${ORIGIN}/storage/v1/object/sign/photos/0`)?.blob.size).toBe(900_000)
    expect(box.open(`${ORIGIN}/storage/v1/object/sign/photos/big`)?.blob.size).toBe(3_000_000)
    // 다시 켜면 나중에 올린 작은 것은 남아 있다
    expect(open(storage).open(`${ORIGIN}/storage/v1/object/sign/photos/5`)).not.toBeNull()
  })

  it('AC-14003.9: 서명한 올리기 주소는 토큰을 주고, 그 주소에 넣으면 파일이 된다', async () => {
    const box = open()
    const { url } = (await (await ask(box, 'POST', '/object/upload/sign/library/new', '{}')).json()) as { url: string }
    expect(new URL(ORIGIN + url).searchParams.get('token')).toBeTruthy()
    expect((await ask(box, 'PUT', url, new Blob(['새 파일'], { type: 'text/plain' }))).status).toBe(200)
    expect(await box.open(`${ORIGIN}/storage/v1/object/sign/library/new`)?.blob.text()).toBe('새 파일')
  })
})
