// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { HomeDiscoveryData } from '../src/platform/lib/homeDiscovery'
import type { Performer, PerformerAppearance } from '../src/platform/lib/types'

const fake = vi.hoisted(() => ({ discovery: vi.fn(), event: vi.fn(), follows: vi.fn(), user: null as { id: string } | null }))
vi.mock('../src/platform/lib/homeDiscoveryApi', () => ({ getHomeDiscovery: fake.discovery }))
vi.mock('../src/platform/lib/api', () => ({
  getFeaturedEvent: fake.event, getTodayOfficialNavigator: async () => null,
  listOshiPerformers: fake.follows, listFollowedPerformers: fake.follows,
}))
vi.mock('../src/platform/lib/auth', () => ({ useAuth: () => ({ user: fake.user }) }))
vi.mock('../src/platform/lib/track', () => ({ useTrackView: vi.fn() }))
import { FanHomeScreen } from '../src/platform/screens/FanHomeScreen'

const now = new Date('2026-11-28T11:00:00Z')
const performer = (id: string, patch: Partial<Performer> = {}) => ({
  id, stage_name: id, is_approved: true, is_live: false, genre: 'ジャグリング', city: '東京',
  updated_at: '2026-09-01T00:00:00Z', ...patch,
} as Performer)
const data = (patch: Partial<HomeDiscoveryData> = {}): HomeDiscoveryData => ({
  performers: [], appearances: [], schedules: [], recentLive: [], activityUnavailable: false, ...patch,
})
const props = () => ({ onOpenPerformer: vi.fn(), onWatchLive: vi.fn(), onOpenSearch: vi.fn(),
  onOpenLiveList: vi.fn(), onOpenMap: vi.fn(), onOpenNotifications: vi.fn(), onTip: vi.fn() })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
  vi.clearAllMocks()
  localStorage.setItem('daidougei-lang', 'ja')
  fake.user = null
  fake.event.mockResolvedValue(null)
  fake.follows.mockResolvedValue([])
})
afterEach(() => { cleanup(); vi.useRealTimers() })

describe('HOME activity presentation', () => {
  it('promotes active performers above an old followed member, without restricting to an event lineup', async () => {
    const old = performer('old-followed')
    fake.user = { id: 'fan' }
    fake.follows.mockResolvedValue([old])
    fake.event.mockResolvedValue({ id: 'old-event', slug: 'old-event', date_label: '10/10', place_label: '東京' })
    fake.discovery.mockResolvedValue(data({ performers: [old, performer('recent', { updated_at: '2026-11-28T10:00:00Z' })] }))
    const handlers = props()
    render(<FanHomeScreen {...handlers} />)
    expect(await screen.findByRole('heading', { level: 1, name: 'recent' })).toBeTruthy()
    fireEvent.click(screen.getAllByRole('button', { name: /recent ·/ })[0])
    expect(handlers.onOpenPerformer).toHaveBeenCalledWith('recent')
    expect(handlers.onWatchLive).not.toHaveBeenCalled()
    expect(screen.queryByRole('region', { name: 'まもなく出演' })).toBeNull()
    expect(screen.queryByText('次のLIVEをチェック')).toBeNull()
  })

  it('shows real upcoming dates and keeps the upcoming and recent-activity rails distinct', async () => {
    fake.discovery.mockResolvedValue(data({
      performers: [performer('planned'), performer('recent', { updated_at: '2026-11-28T10:00:00Z' })],
      appearances: [{ performer_id: 'planned', status: 'published', starts_at: '2026-11-29T10:00:00Z',
        ends_at: null, timezone: 'UTC', performance_date: '2026-11-29' } as PerformerAppearance],
    }))
    render(<FanHomeScreen {...props()} />)
    const upcoming = await screen.findByRole('region', { name: 'まもなく出演' })
    expect(within(upcoming).getByText(/出演予定 · 11\/29/)).toBeTruthy()
    expect(within(upcoming).getByText('planned')).toBeTruthy()
    expect(within(upcoming).queryByText('recent')).toBeNull()
    const active = screen.getByRole('region', { name: '最近活動したパフォーマー' })
    expect(within(active).queryByText('planned')).toBeNull()
  })

  it('opens LIVE only for a public performer who is actually marked live', async () => {
    fake.discovery.mockResolvedValue(data({ performers: [performer('live', { is_live: true }), performer('private', { is_live: true, is_private_test: true })] }))
    const handlers = props()
    render(<FanHomeScreen {...handlers} />)
    await screen.findByRole('heading', { level: 1, name: 'live' })
    fireEvent.click(screen.getAllByRole('button', { name: 'liveのLIVEを見る' })[0])
    expect(handlers.onWatchLive).toHaveBeenCalledWith('live')
    expect(screen.queryByText('private')).toBeNull()
  })

  it('retains the last successful screen and reports a background refresh failure', async () => {
    fake.discovery.mockResolvedValueOnce(data({ performers: [performer('recent', { updated_at: '2026-11-28T10:00:00Z' })] }))
    render(<FanHomeScreen {...props()} />)
    await screen.findByRole('heading', { level: 1, name: 'recent' })
    fake.discovery.mockRejectedValueOnce(new Error('offline'))
    fireEvent.focus(window)
    expect((await screen.findByRole('status')).textContent).toContain('読み込めませんでした')
    expect(screen.getByRole('heading', { level: 1, name: 'recent' })).toBeTruthy()
  })

  it('reports partial activity failures while keeping available performers visible', async () => {
    fake.discovery.mockResolvedValue(data({ performers: [performer('public')], activityUnavailable: true }))
    render(<FanHomeScreen {...props()} />)
    await screen.findByRole('heading', { level: 1, name: 'public' })
    expect(screen.getByRole('status').textContent).toContain('活動情報の一部')
  })
})
