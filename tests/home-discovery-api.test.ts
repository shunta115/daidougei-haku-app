import { beforeEach, describe, expect, it, vi } from 'vitest'

const fixture = vi.hoisted(() => ({
  pages: {} as Record<string, { data: unknown[] | null; error: unknown }[]>,
  queries: [] as { table: string; columns?: string; ranges: number[][] }[],
  appearances: vi.fn(),
}))
vi.mock('../src/platform/lib/api', () => ({ listUpcomingPublishedAppearances: fixture.appearances }))
vi.mock('../src/platform/lib/supabase', () => ({ requireSupabase: () => ({ from: (table: string) => {
  const request = { table, columns: '', ranges: [] as number[][] }
  fixture.queries.push(request)
  const query = {
    select: (columns: string) => { request.columns = columns; return query },
    eq: () => query, gte: () => query, lte: () => query, order: () => query,
    range: async (from: number, to: number) => {
      request.ranges.push([from, to])
      return fixture.pages[table]?.shift() ?? { data: [], error: null }
    },
  }
  return query
} }) }))
import { getHomeDiscovery, listHomePerformers, listHomeRecentLive } from '../src/platform/lib/homeDiscoveryApi'

beforeEach(() => {
  fixture.pages = {}
  fixture.queries = []
  fixture.appearances.mockReset().mockResolvedValue([])
})

describe('HOME activity retrieval', () => {
  it('retrieves candidates beyond the first 100 and across pages before ranking', async () => {
    fixture.pages.performers = [
      { data: Array.from({ length: 500 }, (_, id) => ({ id: String(id), stage_name: String(id), is_approved: true })), error: null },
      { data: [{ id: '501', stage_name: 'Active after page one', is_approved: true, is_live: true }], error: null },
    ]
    const rows = await listHomePerformers()
    expect(rows).toHaveLength(501)
    expect(rows.at(-1)?.id).toBe('501')
    expect(fixture.queries.map((q) => q.ranges)).toEqual([[[0, 499]], [[500, 999]]])
    expect(fixture.queries[0].columns).not.toContain('stripe_account_id')
  })

  it('filters private and test candidates before they reach the page', async () => {
    fixture.pages.performers = [{ data: [
      { id: '1', stage_name: 'Real', is_approved: true },
      { id: '2', stage_name: 'Private', is_approved: true, is_private_test: true },
      { id: '3', stage_name: 'Test Performer', is_approved: true },
    ], error: null }]
    expect((await listHomePerformers()).map((row) => row.id)).toEqual(['1'])
  })

  it('loads recent activity using only performer IDs and timestamps', async () => {
    fixture.pages.live_sessions = [{ data: [{ performer_id: '1', started_at: '2026-11-28T00:00:00Z' }], error: null }]
    expect(await listHomeRecentLive(new Date('2026-11-28T11:00:00Z'))).toHaveLength(1)
    expect(fixture.queries[0].columns).toBe('performer_id,started_at')
  })

  it('keeps public candidates when an optional activity source fails and reports the limit', async () => {
    fixture.pages.performers = [{ data: [{ id: '1', stage_name: 'Real', is_approved: true }], error: null }]
    fixture.pages.live_sessions = [{ data: null, error: new Error('unavailable') }]
    fixture.appearances.mockRejectedValueOnce(new Error('unavailable'))
    const result = await getHomeDiscovery()
    expect(result.performers).toHaveLength(1)
    expect(result.recentLive).toEqual([])
    expect(result.activityUnavailable).toBe(true)
  })

  it('surfaces a candidate fetch failure instead of pretending there are no performers', async () => {
    fixture.pages.performers = [{ data: null, error: new Error('offline') }]
    await expect(getHomeDiscovery()).rejects.toThrow('offline')
  })
})
