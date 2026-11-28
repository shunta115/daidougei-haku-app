import { appearanceTimeState } from './appearanceMap'
import type { LiveSchedule, LiveSession, Performer, PerformerAppearance } from './types'

export const HOME_RECENT_MS = 30 * 24 * 60 * 60_000
export const HOME_UPCOMING_MS = 7 * 24 * 60 * 60_000
export type HomeLiveActivity = Pick<LiveSession, 'performer_id' | 'started_at'>
export type HomeDiscoveryData = {
  performers: Performer[]
  appearances: PerformerAppearance[]
  schedules: LiveSchedule[]
  recentLive: HomeLiveActivity[]
  activityUnavailable: boolean
}
export type HomeDiscoveryEntry = {
  performer: Performer
  reason: 'live' | 'appearance' | 'schedule' | 'recent-live' | 'updated' | 'discover'
  at: string | null
}

export function isPublicHomePerformer(performer: Performer) {
  return performer.is_approved && !performer.is_private_test && !/^test performer$/i.test(performer.stage_name.trim())
}

function pastTime(value: string | null | undefined, now: number) {
  const time = value ? Date.parse(value) : Number.NaN
  return Number.isFinite(time) && time <= now ? time : 0
}

/** Public activity takes precedence over registration order, event lineup and follows. */
export function buildHomeDiscovery(data: HomeDiscoveryData, now = new Date()) {
  const nowMs = now.getTime()
  const next = new Map<string, { reason: 'appearance' | 'schedule'; at: string }>()
  const addNext = (id: string, reason: 'appearance' | 'schedule', at: string) => {
    const start = Date.parse(at)
    if (!Number.isFinite(start) || start > nowMs + HOME_UPCOMING_MS) return
    const previous = next.get(id)
    if (!previous || start < Date.parse(previous.at)) next.set(id, { reason, at })
  }
  for (const appearance of data.appearances) {
    // A published plan is evidence of activity, never proof that a show is LIVE.
    if (appearanceTimeState(appearance, now)) addNext(appearance.performer_id, 'appearance', appearance.starts_at)
  }
  for (const schedule of data.schedules) {
    if (schedule.status === 'scheduled' && Date.parse(schedule.scheduled_start_at) >= nowMs) {
      addNext(schedule.performer_id, 'schedule', schedule.scheduled_start_at)
    }
  }
  const lastLive = new Map<string, string>()
  for (const session of data.recentLive) {
    const time = pastTime(session.started_at, nowMs)
    if (time > 0 && time >= nowMs - HOME_RECENT_MS && time > pastTime(lastLive.get(session.performer_id), nowMs)) {
      lastLive.set(session.performer_id, session.started_at)
    }
  }

  const seen = new Set<string>()
  const ranked: HomeDiscoveryEntry[] = data.performers.filter((performer) => {
    if (!isPublicHomePerformer(performer) || seen.has(performer.id)) return false
    seen.add(performer.id)
    return true
  }).map((performer): HomeDiscoveryEntry => {
    if (performer.is_live) return { performer, reason: 'live', at: performer.live_started_at }
    const plan = next.get(performer.id)
    if (plan) return { performer, ...plan }
    const recent = lastLive.get(performer.id)
    if (recent) return { performer, reason: 'recent-live', at: recent }
    const updated = pastTime(performer.updated_at, nowMs)
    if (updated > 0 && updated >= nowMs - HOME_RECENT_MS) return { performer, reason: 'updated', at: performer.updated_at }
    return { performer, reason: 'discover', at: performer.updated_at }
  })
  const priority = { live: 0, appearance: 1, schedule: 1, 'recent-live': 2, updated: 3, discover: 4 }
  ranked.sort((a, b) => {
    const tier = priority[a.reason] - priority[b.reason]
    if (tier) return tier
    const aTime = pastTime(a.at, nowMs)
    const bTime = pastTime(b.at, nowMs)
    const timing = priority[a.reason] === 1
      ? Date.parse(a.at!) - Date.parse(b.at!)
      : bTime - aTime
    return timing || a.performer.id.localeCompare(b.performer.id)
  })
  return {
    hero: ranked[0] ?? null,
    live: ranked.filter((entry) => entry.reason === 'live'),
    upcoming: ranked.filter((entry) => entry.reason === 'appearance' || entry.reason === 'schedule'),
    active: ranked.filter((entry) => entry.reason === 'recent-live' || entry.reason === 'updated'),
    discover: ranked.filter((entry) => entry.reason === 'discover'),
    ranked,
  }
}
