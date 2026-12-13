import { describe, expect, it } from 'vitest'
import { readFolder, readPicked } from './folder'

const file = { id: '0123456789abcdef', place: 'new', form: 'H010', month: '202612', claims: 1552, at: '2026-12-12T09:41' }
const reply = (change: object = {}, files: unknown[] = [file]) => ({ v: 1, found: true, files, locked: ['2026-12-02T09:52'], ...change })

describe('도우미가 찾은 청구 파일 답', () => {
  it('AC-13007.5: 목록을 화면이 쓰는 모양으로 바꾼다. 달과 명세서 수는 모를 수 있다', () => {
    expect(readFolder(reply({}, [file, { ...file, place: 'kept', form: 'C010', month: null, claims: null }]))).toEqual({
      found: true,
      files: [
        { id: file.id, place: 'new', kind: '건강보험', month: '202612', claims: 1552, at: file.at },
        { id: file.id, place: 'kept', kind: '자동차보험', month: null, claims: null, at: file.at },
      ],
      locked: ['2026-12-02T09:52'],
    })
    expect(readFolder({ v: 1, found: false, files: [], locked: [] })).toEqual({ found: false, files: [], locked: [] })
  })

  it('AC-13007.5: 모양이 하나라도 틀리면 목록 전체를 받지 않는다', () => {
    const wrong: unknown[] = [null, [], 'x', reply({ v: 2 }), reply({ found: 'yes' }), reply({ files: {} }), reply({ locked: ['어제'] }), reply({ locked: undefined })]
    const badFiles: object[] = [{ id: 'C:\\HIRA' }, { place: 'old' }, { form: 'H099' }, { form: 'constructor' }, { month: '202613' }, { month: 202612 }, { claims: -1 }, { claims: '3' }, { at: '2026-12-12' }]
    for (const json of [...wrong, reply({}, [null]), ...badFiles.map((change) => reply({}, [{ ...file, ...change }]))]) expect(readFolder(json), JSON.stringify(json)).toBeNull()
  })

  it('AC-13007.5: 고른 파일의 바이트를 그대로 되살리고, 모양이 틀리면 받지 않는다', () => {
    const bytes = Uint8Array.from({ length: 70_000 }, (_, i) => (i * 7) % 256)
    expect(readPicked({ v: 1, data: Buffer.from(bytes).toString('base64') })).toEqual(bytes)
    expect(readPicked({ v: 1, data: '' })).toEqual(new Uint8Array(0))
    for (const json of [null, { v: 1 }, { v: 2, data: '' }, { v: 1, data: 3 }, { v: 1, data: '가나다' }]) expect(readPicked(json)).toBeNull()
  })
})
