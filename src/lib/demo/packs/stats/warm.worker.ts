import { makeWorld } from '../../world'
import { savedWorks } from './saved'
import { runWarm, type WarmAsk, type WarmReply } from './warm'

// 체험 저장본을 뒤에서 세는 Worker. 같은 날짜로 같은 세계를 다시 만들어(늘 같은 자료) 세고 글만 돌려준다. 다 하면 스스로 닫는다

type WarmScope = { onmessage: ((event: MessageEvent<WarmAsk>) => void) | null; postMessage(reply: WarmReply): void; close(): void }
const scope = self as unknown as WarmScope
const wanted = new Set<string>()

scope.onmessage = ({ data }) => {
  if ('want' in data) {
    wanted.add(data.want)
    return
  }
  const works = savedWorks(makeWorld(data.today)).filter(({ lane }) => data.lanes.includes(lane))
  void runWarm(works, wanted, (reply) => scope.postMessage(reply)).then(() => scope.close())
}
