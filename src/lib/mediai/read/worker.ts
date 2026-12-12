import type { ReadReply } from './client'
import { ReadError, readSections } from './index'

// 메뉴얼 파일을 화면과 따로 읽는 일꾼(specs/mediai AC-13002.4, design.md 4절). 파일 하나를 받아 꼭지나 까닭 하나를 주고, 끝내는 것은 client.ts가 한다.
// problem이 null이면 읽는 부품을 못 받은 것이다. 오류 글은 넘기지 않는다

type Port = { onmessage: ((event: { data: File }) => Promise<void>) | null; postMessage(reply: ReadReply): void }
const port = self as unknown as Port

port.onmessage = async ({ data: file }) => {
  try {
    port.postMessage({ step: 'done', sections: await readSections(file) })
  } catch (error) {
    port.postMessage({ step: 'failed', problem: error instanceof ReadError ? error.problem : null })
  }
}
port.postMessage({ step: 'ready' })
