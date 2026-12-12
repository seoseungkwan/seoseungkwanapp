import type { SectionDraft } from '@/types/mediai'
import { splitSections } from '../split'
import { docxMain, readDocx } from './docx'
import { cfbEntry, readHwp, type Cfb } from './hwp'
import { isHwpx, readHwpx } from './hwpx'
import { loadPdf, readPdf } from './pdf'
import { readTxt } from './txt'
import { FILE_MAX, ReadError, type Block } from './types'
import { readXlsx, repack } from './xlsx'
import { openZip } from './xml'

// 메뉴얼 파일 하나 → 글 조각(specs/mediai REQ-13002, design 4절, ADR-079). 관리자 브라우저 안에서만 읽고 어디로도 보내지 않는다.
// 읽지 못하면 까닭 하나(ReadError.problem)로 멈추고 일부만 읽은 것을 주지 않는다

export { ReadError, type Block, type ReadProblem } from './types'

const CFB_HEAD = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]
const startsWith = (bytes: Uint8Array, head: readonly number[]) => head.every((b, i) => bytes[i] === b)
const isPdf = (bytes: Uint8Array) => {
  // 머리 글은 첫 1,024바이트 안 어디에나 올 수 있다
  for (let i = 0; i < Math.min(bytes.length - 4, 1024); i++) if (startsWith(bytes.subarray(i, i + 5), [0x25, 0x50, 0x44, 0x46, 0x2d])) return true
  return false
}

/** 파일 하나 → 꼭지. 첫 제목 앞 글의 제목은 파일 이름에서 끝 꼬리를 뺀 것이다 */
export async function readSections(file: File): Promise<SectionDraft[]> {
  const name = file.name.normalize('NFC')
  const sections = splitSections(await readBlocks(name, new Uint8Array(await file.arrayBuffer())), name.replace(/\.[^.]+$/, '') || name)
  if (sections.length === 0) throw new ReadError('empty')
  return sections
}

/** 종류는 파일의 머리 바이트로 본다. 이름은 글 파일인지 가릴 때만 쓴다 */
export async function readBlocks(name: string, bytes: Uint8Array): Promise<Block[]> {
  if (bytes.length > FILE_MAX) throw new ReadError('big')
  if (bytes.length === 0) throw new ReadError('empty')
  const blocks = await readAny(name, bytes)
  if (blocks.length === 0) throw new ReadError('empty')
  return blocks
}

/** 읽다가 난 알 수 없는 오류는 깨진 파일로 본다 */
function reading<T>(read: () => T): T {
  try {
    return read()
  } catch (e) {
    throw e instanceof ReadError ? e : new ReadError('kind')
  }
}

async function readAny(name: string, bytes: Uint8Array): Promise<Block[]> {
  if (startsWith(bytes, CFB_HEAD)) {
    const XLSX = await import('xlsx')
    return reading(() => {
      const cfb: Cfb = XLSX.CFB.read(bytes, { type: 'array' })
      if (cfbEntry(cfb, 'EncryptedPackage')) throw new ReadError('locked')
      if (cfbEntry(cfb, 'FileHeader')) return readHwp(cfb)
      if (cfbEntry(cfb, 'Workbook') ?? cfbEntry(cfb, 'Book')) return readXlsx(XLSX, bytes)
      throw new ReadError('kind')
    })
  }
  if (startsWith(bytes, [0x50, 0x4b, 3, 4])) {
    const zip = reading(() => openZip(bytes))
    const main = reading(() => docxMain(zip))
    if (main !== null) return reading(() => readDocx(zip, main))
    if (isHwpx(zip.names)) return reading(() => readHwpx(zip))
    if (!zip.names.some((n) => /^xl\/workbook\.(xml|bin)$/.test(n))) throw new ReadError('kind')
    const XLSX = await import('xlsx')
    return reading(() => readXlsx(XLSX, repack(zip)))
  }
  if (isPdf(bytes)) return readPdf(await loadPdf(), bytes)
  if (/\.(txt|md)$/i.test(name)) return reading(() => readTxt(bytes))
  throw new ReadError('kind')
}
