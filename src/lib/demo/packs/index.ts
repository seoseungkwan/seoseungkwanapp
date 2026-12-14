import { DEMO_EMAIL, DEMO_HOSPITAL, DEMO_USER_ID } from '../mode'
import type { DemoFile, DemoPack, DemoWorld, Row } from '../types'
import { pack as cashbook } from './cashbook'
import { pack as claim } from './claim'
import { pack as money } from './money'
import { pack as office } from './office'
import { pack as people } from './people'
import { pack as stats } from './stats'

// 자료 묶음 여섯을 모은다(specs/demo design.md 5절). 같은 이름을 두 묶음이 등록하면 한쪽이 조용히 사라지므로 던진다.
// 표와 파일은 이름만 먼저 보고 값은 처음 읽을 때 만든다 → 큰 표는 묶음에서 getter로 준다: tables: (w) => ({ get stats_days() { … } })

export const PACKS: readonly DemoPack[] = [stats, claim, money, people, office, cashbook]

/** 어느 묶음의 것도 아닌 바탕: 내 병원 줄과 '내 병원 · 데스크인가 · 쓰는 EMR' 함수, 도우미가 그 PC에 두던 것(helper/runtime.ts)의 열쇠 */
const CORE: DemoPack = {
  tables: (w) => ({
    hospitals: [
      {
        id: DEMO_HOSPITAL.id,
        owner_id: DEMO_USER_ID,
        name: DEMO_HOSPITAL.name,
        applicant_name: '김○원',
        phone: '0200000000',
        email: DEMO_EMAIL,
        status: 'approved',
        emr: 'bit',
        created_at: `${w.from}T00:00:00.000000+00:00`,
      },
    ],
  }),
  rules: { pc_work: { key: ['month'] }, pc_sunap: { key: ['month'] } },
  rpc: {
    my_hospital_id: () => DEMO_HOSPITAL.id,
    my_clinic_hospital_id: () => DEMO_HOSPITAL.id,
    my_desk: () => [],
    my_signup_emr: () => 'bit',
  },
}

/** 도우미 흉내가 스스로 답하는 명령: 묶음이 덮지 못한다(비트에 넣기는 늘 거절, AC-14005.2) */
const OWN_COMMANDS: readonly string[] = ['hello', 'bit.input', 'store.load', 'store.save']

export type DemoParts = Required<Pick<DemoPack, 'rules' | 'rpc' | 'bit' | 'ai'>> & {
  tables: ReadonlyMap<string, () => Row[]>
  files: () => Record<string, DemoFile>
}

/** 묶음의 한 칸(표 · 함수 …)을 이름 → 값을 가져오는 함수로 모은다. 값은 여기서 읽지 않는다 */
function gather<T>(what: string, groups: readonly (Record<string, T> | undefined)[]): Map<string, () => T> {
  const all = new Map<string, () => T>()
  for (const group of groups) {
    for (const name of Object.keys(group ?? {})) {
      if (all.has(name)) throw new Error(`체험 묶음 둘이 같은 ${what}을 등록했어요: ${name}`)
      all.set(name, () => (group as Record<string, T>)[name])
    }
  }
  return all
}
const plain = <T>(all: Map<string, () => T>): Record<string, T> => Object.fromEntries([...all].map(([name, get]) => [name, get()]))

export function collectPacks(given: readonly DemoPack[], world: DemoWorld): DemoParts {
  const packs = [CORE, ...given]
  const bit = gather('비트 명령', packs.map((pack) => pack.bit))
  for (const cmd of OWN_COMMANDS) if (bit.has(cmd)) throw new Error(`체험 묶음이 등록할 수 없는 비트 명령이에요: ${cmd}`)
  const files = gather('파일', packs.map((pack) => pack.files?.(world)))
  return {
    tables: gather('표', packs.map((pack) => pack.tables?.(world))),
    files: () => plain(files),
    rules: plain(gather('표 규칙', packs.map((pack) => pack.rules))),
    rpc: plain(gather('함수', packs.map((pack) => pack.rpc))),
    bit: plain(bit),
    ai: plain(gather('AI 주소', packs.map((pack) => pack.ai))),
  }
}
