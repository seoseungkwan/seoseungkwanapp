// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RoleProvider } from '@/components/shell/role'
import { ds } from '@/components/ui/classes'
import { classTextsOf, darkBreaks } from '@/components/ui/darkRules'
import { PAPER_PARTS } from '@/components/ui/paperRoots'
import { neutralPhrases, slotWords } from '@/lib/precheck/memo'
import { AuditScreen } from './audit/AuditScreen'
import { MemoFileBar } from './memoFile/MemoFileBar'
import { LearnDialog, type LearnDraft } from './rows/LearnDialog'
import { SamScreen } from './sam/SamScreen'
import { SetupScreen } from './setup/SetupScreen'

vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: vi.fn() }))
vi.mock('@/components/clinic/useClinicProfile', () => ({ useClinicProfile: () => ({ state: 'loading' }) }))
vi.mock('./useBridge', () => ({
  useBridge: () => ({ state: 'connecting', link: 'extension', hello: null, helloError: null }),
}))

afterEach(cleanup)

describe('청구 안 다른 화면', () => {
  it.each([
    { name: '실사 대비', page: <AuditScreen />, title: '청구', size: 'text-heading-m' },
    { name: 'SAM점검', page: <SamScreen />, title: '청구', size: 'text-heading-m' },
    { name: '원장 설정', page: <SetupScreen clinicName="가상의원" />, title: '설정', size: 'text-headline' },
    { name: '데스크 설정', page: <RoleProvider desk><SetupScreen clinicName="가상의원" /></RoleProvider>, title: '비트 PC 연결', size: 'text-headline' },
  ])('AC-17115.5 $name 화면은 기존 글 "$title"을 머리말로 그린다(설정은 큰 머리말, AC-18510.3 실사 대비 · SAM점검은 24px 한 줄)', ({ page, title, size }) => {
    // 연결과 자료 읽기 효과를 실행하지 않고 실제 화면의 첫 마크업만 본다.
    const root = document.createElement('div')
    root.innerHTML = renderToStaticMarkup(page)
    const headings = root.querySelectorAll('h1')
    expect(headings).toHaveLength(1)
    expect(headings[0].textContent).toBe(title)
    expect(headings[0].closest('[data-rise="0"]')).not.toBeNull()
    expect([...headings[0].classList]).toEqual(expect.arrayContaining([size, 'font-semibold', 'text-ink']))
  })
})

it('AC-17118.2 청구 소스 전체에서 밝은 종이 밖의 뒤집힌 색은 0건이다', () => {
  const dir = 'src/components/claim'
  const sources = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name))
  expect(sources).toContain('ClaimScreen.tsx')
  const failures = sources.flatMap((name) => {
    const file = join(dir, name).replaceAll('\\', '/')
    const texts = classTextsOf(readFileSync(file, 'utf8'), file, PAPER_PARTS)
    return texts.flatMap((text) => darkBreaks(text).map((reason) => ({ file, text, reason })))
  })
  expect(failures).toEqual([])
})

function expectScrim(dialog: HTMLElement) {
  expect([...(dialog.parentElement?.classList ?? [])]).toEqual(expect.arrayContaining(['fixed', 'inset-0', 'z-30', ds.tone.scrim]))
}

it('AC-17118.4 메모 설정 파일 확인 창의 가림막은 ds.tone.scrim이다', async () => {
  render(<MemoFileBar onSaved={vi.fn()} />)
  const file = { name: '가상설정.json', size: 1, text: async () => '{' }
  fireEvent.change(screen.getByLabelText('메모 설정 파일 고르기'), { target: { files: [file] } })
  expectScrim(await screen.findByRole('dialog', { name: '이 파일은 쓸 수 없어요' }))
})

it('AC-17118.4 학습 고치기 창의 가림막은 ds.tone.scrim이다', () => {
  const draft: LearnDraft = {
    type: 'learnDraft', visitKey: '가상진료', ok: true, diffs: [], codes: ['TEST1'],
    withCodes: [], regions: [], doctors: [], forbidden: [], words: slotWords(neutralPhrases()),
  }
  render(<LearnDialog draft={draft} saving={false} error={null} onCancel={vi.fn()} onSave={vi.fn()} />)
  expectScrim(screen.getByRole('dialog', { name: '학습 고치기 — 다음에도 이렇게 쓸까요?' }))
})
