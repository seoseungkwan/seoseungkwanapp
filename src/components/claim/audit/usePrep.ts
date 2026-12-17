'use client'

import { readAuditPrep, saveAuditPrep } from '@/lib/storage/auditPrep'
import type { AuditTab } from '@/types/audit'
import type { AuditPrep } from '@/types/auditPrep'
import { useSaved, type Saved, type SavedRow } from './useSaved'

// 서류 · 통보 칸이 함께 쓰는 값(specs/audit-ready REQ-15306 · REQ-15307)

export type PrepState = Pick<Saved<AuditPrep>, 'code' | 'change' | 'retry'> & { prep: AuditPrep | null }
export type DocsTabProps = { prep: PrepState }
export type NoticeTabProps = { prep: PrepState; today: string; go(tab: AuditTab, period?: { from: string; to: string }): void }

const ROW: SavedRow<AuditPrep> = { read: readAuditPrep, save: saveAuditPrep, failed: 'E-AUDIT-PREP' }

export function usePrep(): PrepState {
  const { value, ...rest } = useSaved(ROW)
  return { prep: value, ...rest }
}
