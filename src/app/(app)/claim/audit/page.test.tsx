// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

vi.mock('@/components/claim/audit/AuditScreen', () => ({ AuditScreen: () => <p>실사 대비 화면</p> }))
import AuditPage, { metadata } from './page'

afterEach(cleanup)

it('AC-15301.1: /claim/audit은 비트 PC 연결을 보지 않고 실사 대비 화면을 바로 연다', () => {
  render(<AuditPage />)
  expect(screen.getByText('실사 대비 화면')).toBeTruthy()
  expect(metadata.title).toBe('실사 대비')
})
