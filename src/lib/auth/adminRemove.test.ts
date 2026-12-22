import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AdminError } from './admin'
import { deleteHospital, HOSPITAL_FILE_BUCKETS, listHidden, removeHospitalFiles, setHidden } from './adminRemove'

// 숨기기 · 삭제 · 남은 파일 지우기를 부르는 층(spec clinic-remove design.md 2). 실제 Supabase에 붙지 않는다.
// 파일 창고는 손으로 만든 작은 창고로 흉내 낸다: 폴더를 물으면 바로 아래 것만 주고(폴더는 id가 null), 한 번에 limit개까지
const { rpc, store } = vi.hoisted(() => ({
  rpc: vi.fn(),
  store: { files: new Map<string, Set<string>>(), listError: new Set<string>(), removeError: new Set<string>(), stuck: new Set<string>(), removes: [] as [string, number][] },
}))
vi.mock('@/lib/supabase/browser', () => ({
  supabaseBrowser: () => ({
    rpc,
    storage: {
      from: (bucket: string) => ({
        list: async (prefix: string, options: { limit: number; offset?: number }) => {
          if (store.listError.has(bucket)) return { data: null, error: { message: 'secret' } }
          const names = new Map<string, string | null>()
          for (const path of store.files.get(bucket) ?? []) {
            if (!path.startsWith(`${prefix}/`)) continue
            const rest = path.slice(prefix.length + 1)
            const cut = rest.indexOf('/')
            if (cut < 0) names.set(rest, `id-${path}`)
            else names.set(rest.slice(0, cut), null)
          }
          const at = options.offset ?? 0
          return { data: [...names].slice(at, at + options.limit).map(([name, id]) => ({ name, id })), error: null }
        },
        remove: async (paths: string[]) => {
          store.removes.push([bucket, paths.length])
          if (store.removeError.has(bucket)) return { data: null, error: { message: 'secret' } }
          if (store.stuck.has(bucket)) return { data: [], error: null } // 권한이 없으면 오류 없이 아무것도 안 지운다
          for (const path of paths) store.files.get(bucket)?.delete(path)
          return { data: paths.map((name) => ({ name })), error: null }
        },
      }),
    },
  }),
}))

const ID = '10000000-0000-4000-8000-0000000000b1'
const OTHER = '10000000-0000-4000-8000-0000000000b3'
const put = (bucket: string, ...paths: string[]) => store.files.set(bucket, new Set([...(store.files.get(bucket) ?? []), ...paths]))
const left = (bucket: string) => [...(store.files.get(bucket) ?? [])]

beforeEach(() => {
  rpc.mockReset()
  rpc.mockResolvedValue({ data: null, error: null })
  store.files.clear()
  store.listError.clear()
  store.removeError.clear()
  store.stuck.clear()
  store.removes = []
})

describe('숨기기', () => {
  it('AC-13601.1: 숨긴 목록을 한 번 읽어 의원 번호 묶음으로 준다', async () => {
    rpc.mockResolvedValue({ data: [{ hospital_id: ID }, { hospital_id: OTHER }], error: null })
    expect(await listHidden()).toEqual(new Set([ID, OTHER]))
    expect(rpc.mock.calls).toEqual([['admin_hidden_hospitals']])
  })

  it.each([
    ['오류 답', { data: null, error: { message: 'secret' } }],
    ['목록이 아님', { data: 'x', error: null }],
    ['모양 틀린 줄', { data: [{ hospital_id: 1 }], error: null }],
  ])('AC-13601.5: 숨긴 목록 %s이면 AdminError', async (_label, reply) => {
    rpc.mockResolvedValue(reply)
    await expect(listHidden()).rejects.toBeInstanceOf(AdminError)
  })

  it('AC-13601.3: 숨기기 · 풀기는 set_hospital_hidden 한 번, 실패는 AdminError이고 다시 부르지 않는다', async () => {
    await setHidden(ID, true)
    await setHidden(ID, false)
    expect(rpc.mock.calls).toEqual([
      ['set_hospital_hidden', { p_hospital_id: ID, p_hidden: true }],
      ['set_hospital_hidden', { p_hospital_id: ID, p_hidden: false }],
    ])
    rpc.mockClear()
    rpc.mockRejectedValue(new Error('network'))
    await expect(setHidden(ID, true)).rejects.toBeInstanceOf(AdminError)
    expect(rpc).toHaveBeenCalledTimes(1)
  })
})

describe('삭제', () => {
  it('AC-13604.2: admin_delete_hospital을 의원 번호와 이름으로 한 번 부른다', async () => {
    await deleteHospital(ID, '가짜 의원')
    expect(rpc.mock.calls).toEqual([['admin_delete_hospital', { p_hospital_id: ID, p_name: '가짜 의원' }]])
  })

  it('AC-13604.3: 실패는 AdminError이고 다시 부르지 않는다', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'secret' } })
    await expect(deleteHospital(ID, '가짜 의원')).rejects.toBeInstanceOf(AdminError)
    expect(rpc).toHaveBeenCalledTimes(1)
  })
})

describe('AC-13603.2: 남은 파일 지우기', () => {
  it('AC-13603.2: 병원 폴더가 있는 바구니는 여섯이다', () => {
    expect([...HOSPITAL_FILE_BUCKETS].sort()).toEqual(['clinic-logos', 'form-backgrounds', 'inventory-photos', 'location-photos', 'staff-files', 'uis-books'])
  })

  it('AC-13603.2: 다섯 바구니의 그 의원 파일을 안쪽 폴더까지 지우고 다른 의원 파일은 남긴다', async () => {
    for (const bucket of HOSPITAL_FILE_BUCKETS) put(bucket, `${ID}/a.jpg`, `${OTHER}/a.jpg`)
    put('staff-files', `${ID}/contract/b.pdf`, `${ID}/contract/deep/c.pdf`, `${ID}/license/d.pdf`)
    expect(await removeHospitalFiles(ID)).toBe(true)
    for (const bucket of HOSPITAL_FILE_BUCKETS) expect(left(bucket), bucket).toEqual([`${OTHER}/a.jpg`])
  })

  it('AC-13603.2: 1,000개가 넘어도 100개씩 다 지운다', async () => {
    put('inventory-photos', ...Array.from({ length: 1250 }, (_, i) => `${ID}/${i}.jpg`))
    expect(await removeHospitalFiles(ID)).toBe(true)
    expect(left('inventory-photos')).toEqual([])
    expect(Math.max(...store.removes.map(([, n]) => n))).toBeLessThanOrEqual(100)
  })

  it('AC-13603.2: 파일이 없으면 지우기를 부르지 않고 참이다', async () => {
    expect(await removeHospitalFiles(ID)).toBe(true)
    expect(store.removes).toEqual([])
  })

  it.each(['listError', 'removeError', 'stuck'] as const)('AC-13603.2: 한 바구니가 안 되면(%s) 거짓이고 나머지 바구니는 지운다', async (how) => {
    for (const bucket of HOSPITAL_FILE_BUCKETS) put(bucket, `${ID}/a.jpg`)
    store[how].add('clinic-logos')
    expect(await removeHospitalFiles(ID)).toBe(false)
    for (const bucket of HOSPITAL_FILE_BUCKETS) expect(left(bucket), bucket).toEqual(bucket === 'clinic-logos' ? [`${ID}/a.jpg`] : [])
    expect(store.removes.filter(([bucket]) => bucket === 'clinic-logos').length).toBeLessThanOrEqual(1)
  })

  it.each(['', 'x', '../', `${ID}/..`, `${ID} `])('AC-13603.2: 의원 번호 모양이 아니면(%j) 아무것도 부르지 않고 거짓이다', async (bad) => {
    put('clinic-logos', `${ID}/a.jpg`)
    expect(await removeHospitalFiles(bad)).toBe(false)
    expect(left('clinic-logos')).toEqual([`${ID}/a.jpg`])
  })
})
