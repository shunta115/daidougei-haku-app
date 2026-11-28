import { listUpcomingPublishedAppearances } from './api'
import { HOME_RECENT_MS, HOME_UPCOMING_MS, isPublicHomePerformer, type HomeDiscoveryData, type HomeLiveActivity } from './homeDiscovery'
import { PERFORMER_CLIENT_SELECT } from './performerColumns'
import { requireSupabase } from './supabase'
import type { LiveSchedule, Performer } from './types'

/** Retrieve all candidates before ranking; an arbitrary first 100 hides active users. */
export async function listHomePerformers(): Promise<Performer[]> {
  const rows: Performer[] = []
  const pageSize = 500
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await requireSupabase().from('performers')
      .select(PERFORMER_CLIENT_SELECT).eq('is_approved', true)
      .order('id').range(from, from + pageSize - 1)
    if (error) throw error
    const page = (data as unknown as Performer[]) ?? []
    rows.push(...page.filter(isPublicHomePerformer))
    if (page.length < pageSize) return rows
  }
}

export async function listHomeRecentLive(now = new Date()): Promise<HomeLiveActivity[]> {
  const rows: HomeLiveActivity[] = []
  const pageSize = 500
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await requireSupabase().from('live_sessions')
      .select('performer_id,started_at')
      .gte('started_at', new Date(now.getTime() - HOME_RECENT_MS).toISOString())
      .lte('started_at', now.toISOString())
      .order('started_at', { ascending: false }).order('id')
      .range(from, from + pageSize - 1)
    if (error) throw error
    const page = (data as HomeLiveActivity[]) ?? []
    rows.push(...page)
    if (page.length < pageSize) return rows
  }
}

export async function listHomeLiveSchedules(now = new Date()): Promise<LiveSchedule[]> {
  const rows: LiveSchedule[] = []
  const pageSize = 500
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await requireSupabase().from('live_schedules').select('*')
      .eq('status', 'scheduled')
      .gte('scheduled_start_at', now.toISOString())
      .lte('scheduled_start_at', new Date(now.getTime() + HOME_UPCOMING_MS).toISOString())
      .order('scheduled_start_at').order('id').range(from, from + pageSize - 1)
    if (error) throw error
    const page = (data as LiveSchedule[]) ?? []
    rows.push(...page)
    if (page.length < pageSize) return rows
  }
}

export async function getHomeDiscovery(now = new Date()): Promise<HomeDiscoveryData> {
  const [performers, appearances, schedules, recentLive] = await Promise.allSettled([
    listHomePerformers(), listUpcomingPublishedAppearances(now), listHomeLiveSchedules(now), listHomeRecentLive(now),
  ])
  if (performers.status === 'rejected') throw performers.reason
  return {
    performers: performers.value,
    appearances: appearances.status === 'fulfilled' ? appearances.value : [],
    schedules: schedules.status === 'fulfilled' ? schedules.value : [],
    recentLive: recentLive.status === 'fulfilled' ? recentLive.value : [],
    activityUnavailable: [appearances, schedules, recentLive].some((result) => result.status === 'rejected'),
  }
}
