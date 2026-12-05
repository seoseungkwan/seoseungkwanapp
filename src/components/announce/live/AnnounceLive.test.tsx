// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Announcement } from '@/lib/announce/announce'
import { LATER_KEY, announceLive, clearLater, requestAnnounceCheck } from '@/lib/announce/live'
import { AnnounceLive } from './AnnounceLive'

// 켜 둔 동안 확인 + 뜨는 창 (spec announce REQ-2758 AC-2758.1~AC-2758.7, design.md 6절 '켜 둔 동안', 승인 시안 ?s=popup·popup-2·live).
// 저장 함수(lib/storage/announce)를 흉내 낸 가짜 서버(안 읽은 id·글)로 본다. 시계는 가짜(vi.useFakeTimers), 창 숨김은 document.visibilityState,
// 인쇄는 beforeprint/afterprint, 다른 창은 aria-modal 요소, 다음에 보기는 sessionStorage. 글·날짜는 모두 지어낸 값이다

const { server, unreadAnnouncementIds, listAnnouncements, markAnnouncementRead, downloadAnnounceFile } = vi.hoisted(() => {
  // unread = 서버가 이 계정에 주는 안 읽은 id(null이면 확인 실패), items = 모든 글
  const server = { unread: [] as string[] | null, items: [] as Announcement[], listFails: false }
  const unreadAnnouncementIds = vi.fn(async () => (server.unread === null ? null : [...server.unread]))
  const listAnnouncements = vi.fn(async (ids?: readonly string[]) => {
    if (server.listFails) throw new Error('가짜 목록 실패')
    const want = new Set(ids)
    return server.items.filter((n) => want.has(n.id)).map((n) => ({ ...n, unread: n.unread && (server.unread ?? []).includes(n.id) }))
  })
  const markAnnouncementRead = vi.fn(async (id: string) => {
    if (server.unread) server.unread = server.unread.filter((x) => x !== id)
    return true
  })
  const downloadAnnounceFile = vi.fn(async () => {})
  return { server, unreadAnnouncementIds, listAnnouncements, markAnnouncementRead, downloadAnnounceFile }
})
vi.mock('@/lib/storage/announce', () => ({ unreadAnnouncementIds, listAnnouncements, markAnnouncementRead, downloadAnnounceFile }))

const make = (id: string, title: string, createdAt: string, pinned = false, files: Announcement['files'] = []): Announcement => ({
  id,
  title,
  body: `${title} 내용이에요.`,
  pinned,
  createdAt,
  editedAt: null,
  files,
  unread: true,
})
// 시안 n1(고정·파일 둘, 12-04 17:50) · n2(12-05 09:30) · n3(12-03 14:10) · n6(켜 둔 동안 올라온 글, 12-05 10:39). 시각은 UTC(한국 −9시간)
const N1 = make('0b5c6d7e-1111-4a2b-8c3d-000000000001', '도우미 새 판 설치 부탁드려요', '2026-12-04T08:50:00Z', true, [
  { id: 'f-1', name: 'precheck-helper-0.17.1.zip', path: '0f8fad5b-d9cb-469f-a165-70867728950e', size: 1_258_291 },
])
const N2 = make('0b5c6d7e-1111-4a2b-8c3d-000000000002', '12월 8일 밤 웹앱 점검', '2026-12-05T00:30:00Z')
const N3 = make('0b5c6d7e-1111-4a2b-8c3d-000000000003', '연말 청구 마감 일정 안내', '2026-12-03T05:10:00Z')
const N6 = make('0b5c6d7e-1111-4a2b-8c3d-000000000006', '오늘 낮 12시 30분 청구 도우미 잠깐 멈춰요', '2026-12-05T01:39:00Z')

let visibility: DocumentVisibilityState = 'visible'

/** 가짜 시계를 ms만큼 돌리고 그 사이 약속(Promise)을 모두 끝낸다 */
const flush = async (ms = 0) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}
const popup = () => screen.queryByRole('dialog')
const title = () => within(screen.getByRole('dialog')).getByRole('heading', { level: 2 }).textContent
const count = () => within(screen.getByRole('dialog')).getByText(/^\d+ \/ \d+$/).textContent
const press = async (name: '확인' | '다음에 보기') => {
  await act(async () => {
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }))
  })
  await flush()
}
const toast = () => screen.queryByRole('status')?.textContent ?? null
const laterStored = () => JSON.parse(window.sessionStorage.getItem(LATER_KEY) ?? '[]') as string[]
const setVisible = async (state: DocumentVisibilityState) => {
  visibility = state
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await flush()
}
const start = async (viewing = false) => {
  const view = render(<AnnounceLive viewing={viewing} />)
  await flush()
  return view
}

beforeEach(() => {
  vi.useFakeTimers()
  server.unread = []
  server.items = [N1, N2, N3, N6]
  server.listFails = false
  for (const fn of [unreadAnnouncementIds, listAnnouncements, markAnnouncementRead, downloadAnnounceFile]) fn.mockClear()
  announceLive.set(null)
  window.sessionStorage.clear()
  visibility = 'visible'
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  announceLive.set(null)
  window.sessionStorage.clear()
  delete (document as unknown as Record<string, unknown>).visibilityState
  document.body.innerHTML = ''
})

describe('AC-2758.1 켤 때 뜨는 창', () => {
  it('AC-2758.1: 처음 그리면 바로 한 번 확인하고, 안 읽은 글을 popupOrder(고정 먼저·이른 글 먼저)로 한 글씩 띄운다 — "1 / 3"', async () => {
    server.unread = [N2.id, N3.id, N1.id]
    await start()
    expect(unreadAnnouncementIds).toHaveBeenCalledTimes(1)
    expect(listAnnouncements).toHaveBeenCalledTimes(1)
    expect([...(listAnnouncements.mock.calls[0]?.[0] ?? [])].sort()).toEqual([N1.id, N2.id, N3.id].sort())
    expect(title()).toBe(N1.title) // 고정 먼저
    expect(count()).toBe('1 / 3')
    expect(document.activeElement).toBe(within(popup()!).getByRole('button', { name: '확인' }))
  })

  it('AC-2758.1: 한 글이면 "1 / 1"', async () => {
    server.unread = [N2.id]
    await start()
    expect(title()).toBe(N2.title)
    expect(count()).toBe('1 / 1')
  })

  it('AC-2758.1: 안 읽은 글이 없으면 창도 없고 글을 가져오지 않는다(숫자는 0)', async () => {
    await start()
    expect(popup()).toBeNull()
    expect(listAnnouncements).not.toHaveBeenCalled()
    expect(announceLive.get()).toEqual([])
  })

  it('AC-2758.1: 확인한 안 읽은 id를 announceLive에 넣는다(탭 숫자)', async () => {
    server.unread = [N2.id, N1.id]
    await start()
    expect([...(announceLive.get() ?? [])].sort()).toEqual([N1.id, N2.id].sort())
  })

  it('AC-2758.1: 바깥(가림막)을 눌러도 닫히지 않는다', async () => {
    server.unread = [N2.id]
    const { container } = await start()
    fireEvent.click(container.querySelector('[data-scrim]') as HTMLElement)
    await flush()
    expect(popup()).not.toBeNull()
    expect(markAnnouncementRead).not.toHaveBeenCalled()
  })

  it('AC-2758.1: 창은 아무것도 그리지 않던 자리에 생긴다 — 띄울 글이 없으면 아무것도 그리지 않는다', async () => {
    const { container } = await start()
    expect(container.innerHTML).toBe('')
  })
})

describe('AC-2758.2 [확인]', () => {
  it('AC-2758.2: [확인]은 그 글을 읽음으로 하고 다음 글("2 / 2"), 마지막이면 닫고 "새 공지를 모두 읽었어요."', async () => {
    server.unread = [N2.id, N1.id]
    await start()
    await press('확인')
    expect(markAnnouncementRead).toHaveBeenCalledTimes(1)
    expect(markAnnouncementRead).toHaveBeenLastCalledWith(N1.id)
    expect(title()).toBe(N2.title)
    expect(count()).toBe('2 / 2')
    expect(document.activeElement).toBe(within(popup()!).getByRole('button', { name: '확인' }))
    await press('확인')
    expect(markAnnouncementRead).toHaveBeenLastCalledWith(N2.id)
    expect(popup()).toBeNull()
    expect(toast()).toBe('새 공지를 모두 읽었어요.')
  })

  it('AC-2758.2: [확인] 뒤 탭 숫자가 맞춰진다(읽은 글을 빼고 다시 확인)', async () => {
    server.unread = [N2.id, N1.id]
    await start()
    expect(announceLive.get()).toHaveLength(2)
    await press('확인')
    expect(announceLive.get()).toEqual([N2.id])
    expect(unreadAnnouncementIds).toHaveBeenCalledTimes(2) // 읽음 뒤 바로 다시 확인
    await press('확인')
    expect(announceLive.get()).toEqual([])
  })

  it('AC-2758.2: 짧은 알림은 2.6초 뒤 사라진다', async () => {
    server.unread = [N2.id]
    await start()
    await press('확인')
    expect(toast()).toBe('새 공지를 모두 읽었어요.')
    await flush(2600)
    expect(toast()).toBeNull()
  })

  it('AC-2758.2: 읽음 표시가 실패해도 알리지 않고 다음 글로 간다(숫자는 다음 확인 때 서버 값)', async () => {
    server.unread = [N2.id, N1.id]
    markAnnouncementRead.mockResolvedValueOnce(false)
    await start()
    await press('확인')
    expect(title()).toBe(N2.title)
    expect(screen.queryByRole('alert')).toBeNull()
    expect([...(announceLive.get() ?? [])].sort()).toEqual([N1.id, N2.id].sort())
  })
})

describe('AC-2758.3 [다음에 보기] · Esc', () => {
  it('AC-2758.3: [다음에 보기]는 남은 글 모두를 다음에 보기(sessionStorage)에 넣고 닫으며 "다음에 웹앱을 켜면 다시 떠요."', async () => {
    server.unread = [N2.id, N1.id]
    await start()
    await press('다음에 보기')
    expect(popup()).toBeNull()
    expect(laterStored().sort()).toEqual([N1.id, N2.id].sort())
    expect(toast()).toBe('다음에 웹앱을 켜면 다시 떠요.')
    expect(markAnnouncementRead).not.toHaveBeenCalled()
  })

  it('AC-2758.3: [확인]한 앞 글은 빼고 지금 글부터만 다음에 보기에 넣는다', async () => {
    server.unread = [N2.id, N3.id, N1.id]
    await start()
    await press('확인') // N1(고정)
    await press('다음에 보기') // N3 · N2 남음
    expect(laterStored().sort()).toEqual([N2.id, N3.id].sort())
  })

  it('AC-2758.3: Esc는 [다음에 보기]와 같다', async () => {
    server.unread = [N2.id]
    await start()
    await act(async () => {
      fireEvent.keyDown(document, { key: 'Escape' })
    })
    await flush()
    expect(popup()).toBeNull()
    expect(laterStored()).toEqual([N2.id])
    expect(toast()).toBe('다음에 웹앱을 켜면 다시 떠요.')
  })

  it('AC-2758.3: 그 탭에서는 다음 확인에도 다시 뜨지 않는다(숫자는 그대로 센다)', async () => {
    server.unread = [N2.id, N1.id]
    await start()
    await press('다음에 보기')
    listAnnouncements.mockClear()
    await flush(60_000)
    expect(unreadAnnouncementIds).toHaveBeenCalledTimes(2)
    expect(listAnnouncements).not.toHaveBeenCalled()
    expect(popup()).toBeNull()
    expect(announceLive.get()).toHaveLength(2)
  })

  it('AC-2758.3: 같은 탭에서 다시 그려도(다음에 보기가 남음) 뜨지 않고, 새로 켜거나 [로그아웃](clearLater) 뒤에는 다시 뜬다', async () => {
    server.unread = [N2.id]
    const first = await start()
    await press('다음에 보기')
    first.unmount()
    const again = await start()
    expect(popup()).toBeNull()
    again.unmount()
    clearLater() // [로그아웃]
    await start()
    expect(title()).toBe(N2.title)
  })

  it('AC-2758.3: 다음에 보기 뒤 새로 올라온 글은 뜬다(다음에 보기 글은 빼고 "1 / 1")', async () => {
    server.unread = [N2.id]
    await start()
    await press('다음에 보기')
    server.unread = [N2.id, N6.id]
    await flush(60_000)
    expect(title()).toBe(N6.title)
    expect(count()).toBe('1 / 1')
  })
})

describe('AC-2758.4 켜 둔 동안 60초마다', () => {
  it('AC-2758.4: 60초마다 확인하고 새 공지가 있으면 보던 화면 위에 같은 창이 뜨며 탭 숫자가 오른다', async () => {
    await start()
    expect(popup()).toBeNull()
    expect(announceLive.get()).toEqual([])
    server.unread = [N6.id]
    await flush(59_999)
    expect(unreadAnnouncementIds).toHaveBeenCalledTimes(1)
    await flush(1)
    expect(unreadAnnouncementIds).toHaveBeenCalledTimes(2)
    expect(title()).toBe(N6.title)
    expect(count()).toBe('1 / 1')
    expect(announceLive.get()).toEqual([N6.id])
  })

  it('AC-2758.4: 창이 열려 있으면 새 글을 끝에 더한다("1 / 2" → "1 / 3", 보던 글 그대로)', async () => {
    server.unread = [N2.id, N1.id]
    await start()
    expect(count()).toBe('1 / 2')
    server.unread = [N2.id, N1.id, N6.id]
    await flush(60_000)
    expect(title()).toBe(N1.title)
    expect(count()).toBe('1 / 3')
    expect(listAnnouncements).toHaveBeenLastCalledWith([N6.id]) // 이미 창에 있는 글은 다시 가져오지 않는다
    await press('확인')
    await press('확인')
    expect(title()).toBe(N6.title)
    expect(count()).toBe('3 / 3')
  })

  it('AC-2758.4: 창이 숨겨진 동안은 묻지 않고, 다시 보이면 바로 한 번 묻는다(그 뒤 60초마다)', async () => {
    await start()
    await setVisible('hidden')
    await flush(180_000)
    expect(unreadAnnouncementIds).toHaveBeenCalledTimes(1)
    server.unread = [N6.id]
    await setVisible('visible')
    expect(unreadAnnouncementIds).toHaveBeenCalledTimes(2)
    expect(title()).toBe(N6.title)
    await flush(59_999)
    expect(unreadAnnouncementIds).toHaveBeenCalledTimes(2)
    await flush(1)
    expect(unreadAnnouncementIds).toHaveBeenCalledTimes(3)
  })

  it('AC-2758.4: "지금 다시 확인" 사건(requestAnnounceCheck — 글을 열어 읽은 뒤)이면 바로 묻는다', async () => {
    await start()
    server.unread = [N6.id]
    await act(async () => requestAnnounceCheck())
    await flush()
    expect(unreadAnnouncementIds).toHaveBeenCalledTimes(2)
    expect(title()).toBe(N6.title)
  })

  it('AC-2758.4: 늦게 온 앞 답은 버린다(뒤에 물은 답이 이긴다)', async () => {
    let answer: (ids: string[]) => void = () => {}
    unreadAnnouncementIds.mockImplementationOnce(() => new Promise<string[] | null>((resolve) => (answer = resolve)))
    await start()
    await act(async () => requestAnnounceCheck())
    await flush()
    expect(announceLive.get()).toEqual([])
    answer([N6.id])
    await flush()
    expect(announceLive.get()).toEqual([])
    expect(popup()).toBeNull()
    expect(listAnnouncements).not.toHaveBeenCalled()
  })

  it('AC-2758.4: 떠난 뒤(앱 틀에서 빠짐)에는 묻지 않는다', async () => {
    const view = await start()
    view.unmount()
    await flush(180_000)
    await act(async () => requestAnnounceCheck())
    expect(unreadAnnouncementIds).toHaveBeenCalledTimes(1)
  })
})

describe('AC-2758.5 다른 창·인쇄 때 미룸', () => {
  it('AC-2758.5: 다른 aria-modal 창이 열려 있으면 미뤘다가, 닫히면 2초 안에 띄운다', async () => {
    const other = document.createElement('div')
    other.setAttribute('role', 'dialog')
    other.setAttribute('aria-modal', 'true')
    other.setAttribute('aria-label', '새 공지 쓰기')
    document.body.appendChild(other)
    server.unread = [N2.id]
    await start()
    expect(screen.queryByRole('dialog', { name: N2.title })).toBeNull()
    await flush(10_000)
    expect(screen.queryByRole('dialog', { name: N2.title })).toBeNull()
    other.remove()
    await flush(2_000)
    expect(screen.getByRole('dialog', { name: N2.title })).toBeTruthy()
  })

  it('AC-2758.5: 미룬 동안 숫자는 맞춰진다', async () => {
    const other = document.createElement('div')
    other.setAttribute('aria-modal', 'true')
    document.body.appendChild(other)
    server.unread = [N2.id]
    await start()
    expect(announceLive.get()).toEqual([N2.id])
  })

  it('AC-2758.5: 인쇄 중(beforeprint ~ afterprint)에 새 공지가 오면 미뤘다가(숫자는 맞춤) 인쇄가 끝나면 바로 띄운다', async () => {
    await start()
    await act(async () => {
      window.dispatchEvent(new Event('beforeprint'))
    })
    server.unread = [N2.id]
    await flush(60_000)
    expect(announceLive.get()).toEqual([N2.id])
    expect(popup()).toBeNull()
    await flush(10_000)
    expect(popup()).toBeNull()
    await act(async () => {
      window.dispatchEvent(new Event('afterprint'))
    })
    await flush()
    expect(title()).toBe(N2.title)
  })

  it('AC-2758.5: 이미 뜬 창은 인쇄해도 빠지지 않고(초점 그대로) 종이에는 나오지 않는다(print:hidden)', async () => {
    server.unread = [N2.id]
    await start()
    const box = popup()!
    await act(async () => {
      window.dispatchEvent(new Event('beforeprint'))
    })
    await flush(2_000)
    expect(popup()).toBe(box)
    expect(box.className).toContain('print:hidden')
    await act(async () => {
      window.dispatchEvent(new Event('afterprint'))
    })
  })

  it('AC-2758.5: 뜬 창 자신(data-announce-popup)은 다른 창으로 보지 않는다', async () => {
    server.unread = [N2.id, N1.id]
    await start()
    await flush(10_000)
    expect(popup()).not.toBeNull()
    await press('확인')
    expect(title()).toBe(N2.title)
  })
})

describe('AC-2758.6 다른 탭에서 [확인]', () => {
  it('AC-2758.6: 지금 글이 다른 탭에서 읽히면 다음 확인 때 빼고 다음 글을 보인다("1 / 1")', async () => {
    server.unread = [N2.id, N1.id]
    await start()
    expect(title()).toBe(N1.title)
    server.unread = [N2.id] // 다른 탭이 N1을 [확인]
    await flush(60_000)
    expect(title()).toBe(N2.title)
    expect(count()).toBe('1 / 1')
    expect(markAnnouncementRead).not.toHaveBeenCalled()
    expect(announceLive.get()).toEqual([N2.id])
  })

  it('AC-2758.6: 이미 [확인]한 앞 글은 그대로 두고 남은 글만 맞춘다("2 / 3" → "2 / 2")', async () => {
    server.unread = [N2.id, N3.id, N1.id]
    await start()
    await press('확인') // N1
    expect(count()).toBe('2 / 3')
    expect(title()).toBe(N3.title)
    server.unread = [N2.id] // 다른 탭이 N3을 [확인]
    await flush(60_000)
    expect(title()).toBe(N2.title)
    expect(count()).toBe('2 / 2')
  })

  it('AC-2758.6: 남은 글이 모두 읽히면 알림 없이 닫히고 숫자가 0이 된다', async () => {
    server.unread = [N2.id]
    await start()
    server.unread = []
    await flush(60_000)
    expect(popup()).toBeNull()
    expect(toast()).toBeNull()
    expect(announceLive.get()).toEqual([])
  })
})

describe('AC-2758.7 뜨지 않는 경우 · 실패 · 받기', () => {
  it('AC-2758.7: 다른 의원 보는 중(viewing)이면 숫자만 맞추고 창은 띄우지 않으며 글도 가져오지 않는다', async () => {
    server.unread = [N2.id, N1.id]
    await start(true)
    expect([...(announceLive.get() ?? [])].sort()).toEqual([N1.id, N2.id].sort())
    expect(popup()).toBeNull()
    expect(listAnnouncements).not.toHaveBeenCalled()
    await flush(60_000)
    expect(unreadAnnouncementIds).toHaveBeenCalledTimes(2)
    expect(popup()).toBeNull()
    expect(markAnnouncementRead).not.toHaveBeenCalled()
  })

  it('AC-2758.7: 가져온 글이 이 계정에 읽은 글(가입 전 글·자기 글 — unread 거짓)이면 띄우지 않는다', async () => {
    server.items = [{ ...N2, unread: false }]
    server.unread = [N2.id]
    await start()
    expect(popup()).toBeNull()
  })

  it('AC-2758.7: 확인이 실패하면(null) 숫자도 창도 그대로다', async () => {
    server.unread = [N2.id, N1.id]
    await start()
    server.unread = null
    await flush(60_000)
    expect(title()).toBe(N1.title)
    expect(count()).toBe('1 / 2')
    expect(announceLive.get()).toHaveLength(2)
  })

  it('AC-2758.7: 처음 확인이 실패하면 숫자는 모름(null) 그대로이고 창이 없다', async () => {
    server.unread = null
    await start()
    expect(announceLive.get()).toBeNull()
    expect(popup()).toBeNull()
  })

  it('AC-2758.7: 글 가져오기가 실패하면 창 없이 다음 확인에 다시 가져온다', async () => {
    server.unread = [N2.id]
    server.listFails = true
    await start()
    expect(popup()).toBeNull()
    expect(announceLive.get()).toEqual([N2.id])
    server.listFails = false
    await flush(60_000)
    expect(title()).toBe(N2.title)
  })

  it('AC-2758.7: 창의 [받기]는 글 읽기와 같은 downloadAnnounceFile, 실패는 창 안 E-ANNOUNCE-DOWNLOAD-FAILED 카드', async () => {
    downloadAnnounceFile.mockRejectedValueOnce(new Error('가짜 받기 실패'))
    server.unread = [N1.id]
    await start()
    await act(async () => {
      fireEvent.click(within(popup()!).getByRole('button', { name: 'precheck-helper-0.17.1.zip 받기' }))
    })
    await flush()
    expect(downloadAnnounceFile).toHaveBeenCalledWith(N1.files[0])
    expect(within(popup()!).getByRole('alert').textContent).toContain('E-ANNOUNCE-DOWNLOAD-FAILED')
    expect(popup()).not.toBeNull()
  })

  it('AC-2758.7: 화면 쪽 부품이다 — 저장 함수와 announceLive만 쓰고 supabase·console을 직접 쓰지 않는다', () => {
    for (const file of ['AnnounceLive.tsx', 'AnnouncePopup.tsx']) {
      const source = readFileSync(join(process.cwd(), 'src/components/announce/live', file), 'utf8')
      expect(source).toMatch(/^'use client'/)
      expect(source).not.toMatch(/@supabase|supabase\/browser|console\.|localStorage/)
    }
  })
})
