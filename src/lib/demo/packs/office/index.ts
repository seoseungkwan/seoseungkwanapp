import type { DemoPack } from '../../types'
import { deskAi } from './aiDesk'
import { formsAi } from './aiForms'
import { join } from './common'
import { contactsRpc, contactsRules, contactsTables } from './contacts'
import { formsPack } from './forms'
import { inventoryFiles, inventoryTables } from './inventory'
import { inventoryRpc, inventoryRules } from './inventoryRpc'
import { libraryPack } from './library'
import { mediaiPack } from './mediai'
import { noticesPack } from './notices'
import { payPack } from './pay'
import { settingsPack } from './settings'
import { staffPack } from './staff'

// 체험 자료 묶음: 직원 · 재고 · 주소록 · 자료실 · 공지 · 고시 · 서식 · MediAi · 설정(specs/demo design.md 5절).
// 화면마다 파일을 나눠 두고 여기서 하나로 모은다

const parts: readonly DemoPack[] = [
  staffPack,
  payPack,
  { tables: inventoryTables, rules: inventoryRules, rpc: inventoryRpc, files: inventoryFiles },
  { tables: contactsTables, rules: contactsRules, rpc: contactsRpc },
  libraryPack,
  noticesPack,
  formsPack,
  mediaiPack,
  settingsPack,
  { ai: formsAi },
  { ai: deskAi },
]

export const pack: DemoPack = {
  tables: (w) => join(...parts.map((part) => part.tables?.(w) ?? {})),
  files: (w) => join(...parts.map((part) => part.files?.(w) ?? {})),
  rules: join(...parts.map((part) => part.rules ?? {})),
  rpc: join(...parts.map((part) => part.rpc ?? {})),
  ai: join(...parts.map((part) => part.ai ?? {})),
}
