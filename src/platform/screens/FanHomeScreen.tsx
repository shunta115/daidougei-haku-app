import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { ArrowRight, Bell, ChevronRight, Heart, MapPin, Play, Radio, Search } from 'lucide-react'
import { BrandLogo } from '../../brand/BrandLogo'
import { InstallPrompt } from '../components/InstallPrompt'
import { GlobalMessageBar } from '../components/GlobalMessageBar'
import { AWP_EVENT_SLUG } from '../../app/routes'
import { PUBLIC_EVENT_META } from '../../festival/data/public/eventMeta'
import {
  getFeaturedEvent,
  getTodayOfficialNavigator,
  listFollowedPerformers,
  listOshiPerformers,
  type OfficialNavigator,
} from '../lib/api'
import { buildHomeDiscovery, isPublicHomePerformer, type HomeDiscoveryData, type HomeDiscoveryEntry } from '../lib/homeDiscovery'
import { getHomeDiscovery } from '../lib/homeDiscoveryApi'
import { useAuth } from '../lib/auth'
import { useTrackView } from '../lib/track'
import { useLang } from '../../i18n/LangProvider'
import type { Performer } from '../lib/types'
import './fanHome.css'

type FanHomeProps = {
  onOpenPerformer: (id: string) => void
  onWatchLive: (id: string) => void
  onOpenSearch: () => void
  onOpenLiveList: () => void
  onOpenMap: () => void
  onOpenEvent?: (slug: string) => void
  onOpenNotifications: () => void
  onTip: (id: string) => void
  onPerformerLive?: () => void
  onPerformerSchedule?: () => void
  onPerformerDesk?: () => void
  onOpenTitle?: () => void
}

function activityLabel(entry: HomeDiscoveryEntry, { lang, t }: ReturnType<typeof useLang>) {
  if (entry.reason === 'live') return t('homeLiveNow')
  if (entry.reason === 'discover') return entry.performer.city || t('eventSeeProfile')
  const key = entry.reason === 'appearance' ? 'homeAppearancePlan'
    : entry.reason === 'schedule' ? 'homeLivePlan'
    : entry.reason === 'recent-live' ? 'homeRecentLive' : 'homeRecentlyUpdated'
  const time = entry.at ? Date.parse(entry.at) : Number.NaN
  const date = Number.isFinite(time) ? new Intl.DateTimeFormat(lang === 'ja' ? 'ja-JP' : lang === 'en' ? 'en-US' : 'zh-TW', {
    month: 'numeric', day: 'numeric',
    ...(entry.reason === 'appearance' || entry.reason === 'schedule' ? { hour: '2-digit', minute: '2-digit' } as const : {}),
  }).format(time) : ''
  return date ? `${t(key)} · ${date}` : t(key)
}

function PerformerRail({ title, eyebrow, entries, onOpen, onWatch, onSeeAll }: {
  title: string
  eyebrow: string
  entries: HomeDiscoveryEntry[]
  onOpen: (id: string) => void
  onWatch: (id: string) => void
  onSeeAll: () => void
}) {
  const language = useLang()
  const { t } = language
  if (entries.length === 0) return null
  return (
    <section className="pl-cinema-section" aria-label={title}>
      <header className="pl-cinema-section__head">
        <div><p>{eyebrow}</p><h2>{title}</h2></div>
        <button type="button" onClick={onSeeAll}>{t('seeAll')} <ChevronRight size={15} /></button>
      </header>
      <div className="pl-cinema-rail" role="list">
        {entries.slice(0, 10).map((entry) => {
          const performer = entry.performer
          return (
            <article key={performer.id} className="pl-cinema-card" role="listitem">
              <button type="button" className="pl-cinema-card__media" onClick={() => (entry.reason === 'live' ? onWatch(performer.id) : onOpen(performer.id))} aria-label={entry.reason === 'live' ? t('homeWatchNamed', { name: performer.stage_name }) : `${performer.stage_name} · ${t('eventSeeProfile')}`}>
                {performer.photo_url ? <img src={performer.photo_url} alt="" loading="lazy" /> : <span>{performer.stage_name.slice(0, 2)}</span>}
                <span className="pl-cinema-card__shade" aria-hidden="true" />
                {entry.reason === 'live' ? <em><Radio size={12} /> LIVE</em> : null}
                <span className="pl-cinema-card__copy"><strong>{performer.stage_name}</strong><small>{performer.genre || 'Performance'}</small><small className="pl-cinema-card__activity">{activityLabel(entry, language)}</small></span>
              </button>
            </article>
          )
        })}
      </div>
    </section>
  )
}

function OfficialNavigatorCard({ navigator, onOpen, onWatch, onTip }: {
  navigator: OfficialNavigator
  onOpen: (id: string) => void
  onWatch: (id: string) => void
  onTip: (id: string) => void
}) {
  const performer = navigator.performer
  const status = navigator.live_status === 'live' ? '🔴 LIVE配信中' : navigator.live_status === 'ended' ? '配信終了' : '配信準備中'
  return (
    <section className="pl-navigator" aria-labelledby="official-navigator-title">
      <header>
        <p>OFFICIAL NAVIGATOR</p>
        <h2 id="official-navigator-title">🎙️ オフィシャルナビゲーター</h2>
        <span>会場案内MC｜はじめての方はこちら！</span>
      </header>
      <div className="pl-navigator__person">
        <button type="button" className="pl-navigator__avatar" onClick={() => onOpen(performer.id)} aria-label={`${performer.stage_name}のプロフィール`}>
          {performer.photo_url ? <img src={performer.photo_url} alt="" /> : <span>{performer.stage_name.slice(0, 2)}</span>}
        </button>
        <div><strong>{performer.stage_name}</strong><span data-live={performer.is_live}>{status}</span></div>
      </div>
      <div className="pl-navigator__actions">
        <button type="button" className="pl-action pl-action--primary" disabled={!performer.is_live} onClick={() => onWatch(performer.id)}>
          <Play size={17} fill="currentColor" /> {performer.is_live ? '無料でLIVEを見る' : status}
        </button>
        <button type="button" className="pl-action pl-navigator__profile" onClick={() => onOpen(performer.id)}>プロフィール</button>
        <button type="button" className="pl-action pl-navigator__cheer" onClick={() => onTip(performer.id)}>
          <Heart size={17} fill="currentColor" aria-hidden="true" /> 応援する
        </button>
      </div>
    </section>
  )
}

export function FanHomeScreen({ onOpenPerformer, onWatchLive, onOpenSearch, onOpenLiveList, onOpenMap, onOpenEvent, onOpenNotifications, onTip, onPerformerLive, onPerformerSchedule, onPerformerDesk, onOpenTitle }: FanHomeProps) {
  const { user } = useAuth()
  const language = useLang()
  const { t } = language
  useTrackView('home_view')
  const [discovery, setDiscovery] = useState<HomeDiscoveryData>({ performers: [], appearances: [], schedules: [], recentLive: [], activityUnavailable: false })
  const [followed, setFollowed] = useState<Performer[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [navigator, setNavigator] = useState<OfficialNavigator | null>(null)
  const [eventLabel, setEventLabel] = useState({ date: PUBLIC_EVENT_META.dateLabel, place: PUBLIC_EVENT_META.placeLabel, slug: 'award-winning-performers-2026' })

  useEffect(() => {
    let cancelled = false
    let inFlight = false
    setFollowed([])
    const load = async () => {
      if (inFlight) return
      inFlight = true
      try {
        const [data, event, follows] = await Promise.all([
          getHomeDiscovery(),
          getFeaturedEvent().catch(() => null),
          user ? listOshiPerformers(user.id).catch(() => []).then((favorites) => favorites.length ? favorites : listFollowedPerformers(user.id).catch(() => [])) : Promise.resolve([]),
        ])
        if (cancelled) return
        setDiscovery(data)
        setFollowed(follows.filter(isPublicHomePerformer))
        setError(false)
        if (event) setEventLabel({ date: event.date_label, place: event.place_label, slug: event.slug })
        const officialNavigator = event ? await getTodayOfficialNavigator(event.id).catch(() => null) : null
        if (!cancelled) setNavigator(officialNavigator && isPublicHomePerformer(officialNavigator.performer) ? officialNavigator : null)
      } catch {
        if (!cancelled) setError(true)
      } finally {
        inFlight = false
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    const refresh = () => { if (!document.hidden) void load() }
    const timer = window.setInterval(refresh, 30_000)
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      cancelled = true
      window.clearInterval(timer)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [user?.id])

  const home = useMemo(() => buildHomeDiscovery(discovery), [discovery])
  const heroEntry = home.hero
  const hero = heroEntry?.performer ?? null
  const followedEntries = useMemo(() => {
    const ids = new Set(followed.map((performer) => performer.id))
    return home.ranked.filter((entry) => ids.has(entry.performer.id))
  }, [home, followed])

  return (
    <main className="pl-experience pl-home-v7">
      <header className="pl-home-v7__masthead">
        <button type="button" className="pl-home-v7__identity" onClick={onOpenTitle} aria-label={t('openTitleScreen')} title="タイトル画面へ戻る"><BrandLogo size={42} variant="official" /></button>
        <div className="pl-home-v7__tools">
          <button type="button" className="pl-icon-button" onClick={onOpenSearch} aria-label={t('searchAria')}><Search size={19} /></button>
          <button type="button" className="pl-icon-button" onClick={onOpenNotifications} aria-label={t('notifications')}><Bell size={19} /></button>
        </div>
      </header>

      <GlobalMessageBar />

      <nav className="pl-home-v7__channels" aria-label={t('homeChannels')}>
        <button type="button" onClick={onOpenLiveList}>{t('navLive')}</button>
        <button type="button" data-active="true" onClick={onOpenSearch}>{t('homeRecommend')}</button>
        <button type="button" onClick={onOpenMap}>{t('homeNear')}</button>
        <button type="button" onClick={onOpenSearch}>{t('homeNew')}</button>
      </nav>

      {loading ? (
        <section className="pl-cinema-hero pl-cinema-hero--loading" aria-label={t('homeLoading')} aria-busy="true">
          <div className="pl-cinema-hero__skeleton" aria-hidden="true"><span /><span /><span /></div>
        </section>
      ) : hero && heroEntry ? (
        <section className={`pl-cinema-hero${hero.is_live ? ' pl-cinema-hero--live' : ''}`} style={{ '--hero-image': hero.photo_url ? `url(${hero.photo_url})` : 'none' } as CSSProperties} aria-labelledby="pl-home-hero-title">
          <div className="pl-cinema-hero__ambient" aria-hidden="true" />
          <div className="pl-cinema-hero__media" aria-hidden="true">{!hero.photo_url ? <span>{hero.stage_name.slice(0, 2)}</span> : null}</div>
          <div className="pl-cinema-hero__scrim" aria-hidden="true" />
          <div className="pl-cinema-hero__content">
            <h1 className="pl-sr-only">{hero.stage_name}</h1>
            <div className="pl-cinema-hero__status">{hero.is_live ? <span /> : null} {activityLabel(heroEntry, language)}</div>
            <h2 id="pl-home-hero-title">{hero.stage_name}</h2>
            <button type="button" className="pl-cinema-hero__play" onClick={() => (hero.is_live ? onWatchLive(hero.id) : onOpenPerformer(hero.id))} aria-label={hero.is_live ? t('homeWatchNamed', { name: hero.stage_name }) : `${hero.stage_name} · ${t('eventSeeProfile')}`}>{hero.is_live ? <Play size={24} fill="currentColor" /> : <ChevronRight size={24} />}</button>
            <div className="pl-cinema-hero__live-meta">
              <div className="pl-cinema-hero__avatars" aria-hidden="true">{home.ranked.slice(0, 3).map(({ performer }) => <span key={performer.id}>{performer.photo_url ? <img src={performer.photo_url} alt="" /> : performer.stage_name.slice(0, 1)}</span>)}</div>
              <p><strong>{home.live.length > 0 ? t('homeLiveCount', { n: home.live.length }) : t('eventSeeProfile')}</strong><small>{hero.genre || 'Performance'} · {hero.city}</small></p>
              <ChevronRight size={18} />
            </div>
          </div>
        </section>
      ) : (
        <section className="pl-home-v7__empty">
          <div><p>DISCOVER</p><h1>{t('homeEmptyTitle')}</h1><span>{t('homeEmptyBody')}</span></div>
          <button type="button" className="pl-action pl-action--primary" onClick={onOpenSearch}><Search size={18} /> {t('homeSearch')}</button>
        </section>
      )}

      <PerformerRail title={t('homeLiveNow')} eyebrow="LIVE NOW" entries={home.live} onOpen={onOpenPerformer} onWatch={onWatchLive} onSeeAll={onOpenLiveList} />
      <PerformerRail title={t('homeUpcoming')} eyebrow="UP NEXT" entries={home.upcoming} onOpen={onOpenPerformer} onWatch={onWatchLive} onSeeAll={onOpenMap} />
      <PerformerRail title={t('homeActive')} eyebrow="ACTIVE" entries={home.active} onOpen={onOpenPerformer} onWatch={onWatchLive} onSeeAll={onOpenSearch} />
      {navigator ? <OfficialNavigatorCard navigator={navigator} onOpen={onOpenPerformer} onWatch={onWatchLive} onTip={onTip} /> : null}
      <PerformerRail title={t('homeFollowingRail')} eyebrow="YOUR PEOPLE" entries={followedEntries} onOpen={onOpenPerformer} onWatch={onWatchLive} onSeeAll={onOpenSearch} />
      <PerformerRail title={t('homeDiscoverPerformers')} eyebrow="DISCOVER" entries={home.discover} onOpen={onOpenPerformer} onWatch={onWatchLive} onSeeAll={onOpenSearch} />

      {onPerformerLive && onPerformerSchedule && onPerformerDesk ? (
        <section className="pl-performer-desk" aria-label={t('performerDeskTitle')}>
          <p>PERFORMER</p>
          <h2>{t('performerDeskTitle')}</h2>
          <span>{t('performerDeskLead')}</span>
          <div className="pl-performer-desk__row">
            <button type="button" className="pl-action pl-action--glass" onClick={onPerformerLive}>{t('performerDeskLive')}</button>
            <button type="button" className="pl-action pl-action--glass" onClick={onPerformerSchedule}>{t('performerDeskSchedule')}</button>
          </div>
          <button type="button" className="pl-btn pl-btn--ghost pl-btn--block" onClick={onPerformerDesk}>{t('performerManageTitle')}</button>
        </section>
      ) : null}

      <InstallPrompt />

      <section className="pl-event-glass" aria-label={t('eventHome')}>
        <div>
          <p>AWP 2026</p>
          <h2>{t('eventName')}</h2>
          <span>{t('presenter')}</span>
          <strong className="pl-event-glass__date">{eventLabel.date || PUBLIC_EVENT_META.dateLabel}</strong>
          <span><MapPin size={14} /> {eventLabel.slug === AWP_EVENT_SLUG ? t('awpPlace') : (eventLabel.place || t('homeVenue'))}</span>
        </div>
        <button
          type="button"
          className="pl-action pl-action--glass"
          onClick={() => (onOpenEvent ? onOpenEvent(eventLabel.slug || AWP_EVENT_SLUG) : onOpenMap())}
        >
          {t('homeMapCta')} <ArrowRight size={17} />
        </button>
      </section>
      {error || discovery.activityUnavailable ? <p className="pl-error" role="status">{t(error ? 'homeLoadError' : 'homeActivityLoadError')}</p> : null}
    </main>
  )
}
