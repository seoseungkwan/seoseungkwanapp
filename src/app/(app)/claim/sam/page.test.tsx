// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

vi.mock('@/components/claim/sam/SamScreen', () => ({ SamScreen: () => <p>SAM점검 화면</p> }))
import SamPage, { metadata } from './page'

afterEach(cleanup)

it('AC-13005.1: /claim/sam은 도우미를 보지 않고 SAM점검 화면을 바로 연다', () => {
  render(<SamPage />)
  expect(screen.getByText('SAM점검 화면')).toBeTruthy()
  expect(metadata.title).toBe('SAM점검')
})
