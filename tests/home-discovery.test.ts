import { describe, expect, it } from 'vitest'
import { buildHomeDiscovery, type HomeDiscoveryData } from '../src/platform/lib/homeDiscovery'
import type { LiveSchedule, Performer, PerformerAppearance } from '../src/platform/lib/types'

const now = new Date('2026-11-28T11:00:00Z')
function performer(id: string, patch: Partial<Performer> = {}): Performer {
  return { id, stage_name: id, is_approved: true, is_live: false, updated_at: '2026-09-01T00:00:00Z', ...patch } as Performer
}
function appearance(id: string, at: string, patch: Partial<PerformerAppearance> = {}): PerformerAppearance {
  return { performer_id: id, status: 'published', starts_at: at, ends_at: null,
    performance_date: at.slice(0, 10), timezone: 'UTC', ...patch } as PerformerAppearance
}
function data(patch: Partial<HomeDiscoveryData> = {}): HomeDiscoveryData {
  return { performers: [], appearances: [], schedules: [], recentLive: [], activityUnavailable: false, ...patch }
}
const ids = (entries: ReturnType<typeof buildHomeDiscovery>['ranked']) => entries.map((entry) => entry.performer.id)

describe('activity based HOME discovery', () => {
  it('promotes live, upcoming, recent broadcasts and recent updates above dormant members', () => {
    const result = buildHomeDiscovery(data({
      performers: [performer('old'), performer('updated', { updated_at: '2026-11-28T10:59:00Z' }),
        performer('streamed'), performer('planned'), performer('live', { is_live: true, live_started_at: '2026-11-28T10:00:00Z' })],
      appearances: [appearance('planned', '2026-11-29T10:00:00Z')],
      recentLive: [{ performer_id: 'streamed', started_at: '2026-11-27T10:00:00Z' }],
    }), now)
    expect(ids(result.ranked)).toEqual(['live', 'planned', 'streamed', 'updated', 'old'])
    expect(result.hero?.performer.id).toBe('live')
    expect(ids(result.active)).toEqual(['streamed', 'updated'])
    expect(ids(result.upcoming)).toEqual(['planned'])
  })

  it('merges appearance and LIVE plans in start order, with only the nearest plan per person', () => {
    const result = buildHomeDiscovery(data({
      performers: [performer('later'), performer('sooner')],
      appearances: [appearance('later', '2026-12-01T00:00:00Z'), appearance('sooner', '2026-11-30T00:00:00Z')],
      schedules: [{ performer_id: 'sooner', status: 'scheduled', scheduled_start_at: '2026-11-29T00:00:00Z' } as LiveSchedule],
    }), now)
    expect(ids(result.upcoming)).toEqual(['sooner', 'later'])
    expect(result.hero?.reason).toBe('schedule')
    expect(result.hero?.at).toBe('2026-11-29T00:00:00Z')
  })

  it('never invents upcoming appearances for performers who are offline', () => {
    const result = buildHomeDiscovery(data({ performers: [performer('old'), performer('youtube-configured', { youtube_live_enabled: true })] }), now)
    expect(result.upcoming).toEqual([])
    expect(result.live).toEqual([])
    expect(result.active).toEqual([])
    expect(result.hero?.reason).toBe('discover')
  })

  it('excludes cancelled, postponed, draft, expired, invalid and distant plans', () => {
    const performers = ['cancelled', 'postponed', 'draft', 'expired', 'invalid', 'distant', 'overdue-live'].map((id) => performer(id))
    const result = buildHomeDiscovery(data({ performers, appearances: [
      ...(['cancelled', 'postponed', 'draft'] as const).map((status) => appearance(status, '2026-11-29T10:00:00Z', { status })),
      appearance('expired', '2026-11-28T09:00:00Z', { ends_at: '2026-11-28T10:00:00Z' }),
      appearance('invalid', 'invalid'), appearance('distant', '2026-12-20T00:00:00Z'),
    ], schedules: [{ performer_id: 'overdue-live', status: 'scheduled', scheduled_start_at: '2026-11-28T10:00:00Z' } as LiveSchedule] }), now)
    expect(result.upcoming).toEqual([])
    expect(result.live).toEqual([])
  })

  it('keeps ongoing and unknown-ending plans in their own timezone without labelling them LIVE', () => {
    const result = buildHomeDiscovery(data({ performers: [performer('ongoing'), performer('no-end')], appearances: [
      appearance('ongoing', '2026-11-28T10:00:00Z', { ends_at: '2026-11-28T12:00:00Z' }),
      appearance('no-end', '2026-11-28T09:00:00+09:00', { timezone: 'Asia/Tokyo' }),
    ] }), now)
    expect(ids(result.upcoming)).toEqual(['no-end', 'ongoing'])
    expect(result.live).toEqual([])
  })

  it('excludes private test, unapproved and test-name candidates even with strong activity', () => {
    const result = buildHomeDiscovery(data({ performers: [
      performer('private', { is_live: true, is_private_test: true }),
      performer('pending', { is_live: true, is_approved: false }),
      performer('test', { is_live: true, stage_name: ' Test Performer ' }), performer('public'), performer('public'),
    ] }), now)
    expect(ids(result.ranked)).toEqual(['public'])
  })

  it('expires activity after 30 days and ignores invalid or future timestamps', () => {
    const result = buildHomeDiscovery(data({ performers: [
      performer('expired', { updated_at: '2026-10-01T00:00:00Z' }),
      performer('invalid', { updated_at: 'oops' }), performer('future', { updated_at: '2027-01-01T00:00:00Z' }),
    ], recentLive: [
      { performer_id: 'expired', started_at: '2026-10-01T00:00:00Z' },
      { performer_id: 'invalid', started_at: 'oops' }, { performer_id: 'future', started_at: '2027-01-01T00:00:00Z' },
    ] }), now)
    expect(result.active).toEqual([])
    expect(result.discover).toHaveLength(3)
  })

  it('is deterministic for equal timestamps and does not mutate source arrays', () => {
    const input = data({ performers: [performer('b'), performer('a')] })
    expect(ids(buildHomeDiscovery(input, now).ranked)).toEqual(['a', 'b'])
    expect(input.performers.map((p) => p.id)).toEqual(['b', 'a'])
  })
})
