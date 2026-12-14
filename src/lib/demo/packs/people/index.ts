import type { DemoPack } from '../../types'
import { calendar } from './calendar'
import { contact } from './contact'
import { kakao } from './kakao'
import { revisit } from './revisit'
import { schedule } from './schedule'
import { contactTargets } from './targets'

// 예약 · 일정 · 환자 · 카톡알림 · 리비짓 묶음(specs/demo TASK-8). 화면마다 파일 하나, 여기서 한 묶음으로 잇는다

const parts: readonly DemoPack[] = [calendar, schedule, contact, kakao, revisit]

/** 묶음의 표를 합친다. getter를 그대로 옮겨 표마다 처음 읽을 때 만든다(Object.assign은 다 불러 버린다) */
function tables(w: Parameters<NonNullable<DemoPack['tables']>>[0]) {
  const all = {}
  for (const part of parts) Object.defineProperties(all, Object.getOwnPropertyDescriptors(part.tables?.(w) ?? {}))
  return all
}

export const pack: DemoPack = {
  tables,
  rules: Object.assign({}, ...parts.map(({ rules }) => rules)),
  rpc: Object.assign({}, ...parts.map(({ rpc }) => rpc)),
  bit: { ...revisit.bit, 'contact.targets': contactTargets },
}
