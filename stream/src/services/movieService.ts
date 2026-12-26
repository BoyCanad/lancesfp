import { supabase } from '../supabaseClient';
import type { Movie } from '../data/movies';
import {
  featuredMovies as staticFeatured,
  trendingMovies as staticTrending,
  makingOfLegacy as staticMakingOf,
  afterHours as staticAfterHours,
  allMovies as staticAllMovies,
} from '../data/movies';

// ─── Cache ─────────────────────────────────────────────────────────────────
let _cache: Movie[] | null = null;
let _cacheTime = 0;
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

// ─── Row helpers (preserve original static ordering) ────────────────────────
const FEATURED_IDS = staticFeatured.map((m) => m.id);
const TRENDING_IDS = staticTrending.map((m) => m.id);

function buildRows(movies: Movie[]) {
  const byId = Object.fromEntries(movies.map((m) => [m.id, m]));

  const featured = FEATURED_IDS.map((id) => byId[id]).filter(Boolean) as Movie[];
  const trending = TRENDING_IDS.map((id) => byId[id]).filter(Boolean) as Movie[];

  const all = [...movies].filter(
    (m, i, self) => i === self.findIndex((x) => x.id === m.id),
  );

  const makingOf = byId['beyond-the-last-dance'] ?? staticMakingOf;
  const ahours = byId['after-hours'] ?? staticAfterHours;

  const elBimboIds = [
    'ang-huling-el-bimbo-play',
    'ang-huling-el-bimbo-play-xray',
    'beyond-the-last-dance',
    'minsan',
    'tindahan-ni-aling-nena',
    'alapaap-overdrive',
    'spoliarium-graduation',
    'pare-ko',
    'tama-ka-ligaya',
    'ang-huling-el-bimbo',
  ];
  const elBimboCollections = elBimboIds.map((id) => byId[id]).filter(Boolean) as Movie[];

  const archiveLeadIds = [
    't1',
    'ang-huling-el-bimbo-play',
    'ang-huling-el-bimbo-play-xray',
    'beyond-the-last-dance',
    'bukang-liwayway-takipsilim',
    'a-day-in-my-life-stem',
  ];
  const archiveMovies = [
    ...archiveLeadIds.map((id) => byId[id]).filter(Boolean),
  ] as Movie[];

  return { featured, trending, makingOf, ahours, elBimboCollections, archiveMovies, all };
}

// ─── Normalize seasons (handles array or JSON string from Supabase) ────────
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function normalizeSeasons(raw: any): Movie['seasons'] {
  if (!raw) return undefined;
  let parsed = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return undefined;
    }
  }
  if (!Array.isArray(parsed)) return undefined;
  return parsed.map((s: any, sIdx: number) => ({
    id: s?.id || `season-${sIdx + 1}`,
    seasonNumber: Number(s?.seasonNumber) || sIdx + 1,
    title: s?.title || `Season ${sIdx + 1}`,
    episodes: Array.isArray(s?.episodes)
      ? s.episodes.map((ep: any, eIdx: number) => ({
          id: ep?.id || `ep-${sIdx + 1}-${eIdx + 1}`,
          episodeNumber: Number(ep?.episodeNumber) || eIdx + 1,
          title: ep?.title || `Episode ${eIdx + 1}`,
          description: ep?.description || '',
          thumbnail: ep?.thumbnail || '',
          videoUrl: ep?.videoUrl || '',
          duration: ep?.duration || '',
          airDate: ep?.airDate || undefined,
          skipIntroStart: ep?.skipIntroStart !== undefined && ep?.skipIntroStart !== null && ep?.skipIntroStart !== '' ? Number(ep.skipIntroStart) : undefined,
          skipIntroEnd: ep?.skipIntroEnd !== undefined && ep?.skipIntroEnd !== null && ep?.skipIntroEnd !== '' ? Number(ep.skipIntroEnd) : undefined,
          endCreditsTime: ep?.endCreditsTime !== undefined && ep?.endCreditsTime !== null && ep?.endCreditsTime !== '' ? Number(ep.endCreditsTime) : undefined,
        }))
      : [],
  }));
}

// ─── Map Supabase row → Movie interface ────────────────────────────────────
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapRow(row: any): Movie {
  const staticEquivalent = staticAllMovies.find((m) => m.id === row.id) || ({} as Partial<Movie>);

  const releaseDate = row.release_date || row.releaseDate || staticEquivalent.releaseDate;
  const releaseTime = row.release_time || row.releaseTime || staticEquivalent.releaseTime;

  // Determine comingSoon: auto-flip if release date/time has already passed
  let isComingSoon = row.comingSoon ?? staticEquivalent.comingSoon ?? false;
  if (isComingSoon && releaseDate) {
    try {
      const timeStr = releaseTime || '00:00';
      const releaseDateTime = new Date(`${releaseDate}T${timeStr}`);
      if (!isNaN(releaseDateTime.getTime()) && Date.now() >= releaseDateTime.getTime()) {
        isComingSoon = false;
      }
    } catch (_) {
      // Keep comingSoon as-is if date parse fails
    }
  }

  return {
    id: row.id || staticEquivalent.id || '',
    title: row.title || staticEquivalent.title || '',
    thumbnail: row.thumbnail || staticEquivalent.thumbnail || '',
    banner: row.banner || staticEquivalent.banner || '',
    description: row.description || staticEquivalent.description || '',
    rating: row.rating || staticEquivalent.rating || '',
    year: row.year || staticEquivalent.year || '',
    duration: row.duration || staticEquivalent.duration || '',
    genre: (row.genre && row.genre.length > 0) ? row.genre : (staticEquivalent.genre ?? []),
    ageRating: row.ageRating || staticEquivalent.ageRating || '',
    contentWarnings: row.contentWarnings ?? staticEquivalent.contentWarnings,
    isOriginal: row.isOriginal ?? staticEquivalent.isOriginal ?? false,
    progress: row.progress ?? staticEquivalent.progress,
    desktopOnly: row.desktopOnly ?? staticEquivalent.desktopOnly ?? false,
    streamStatus: row.streamStatus ?? staticEquivalent.streamStatus,
    quality: row.quality || staticEquivalent.quality,
    mobileThumbnail: row.mobileThumbnail || staticEquivalent.mobileThumbnail,
    mobileBanner: row.mobileBanner || staticEquivalent.mobileBanner,
    cardBanner: row.cardBanner || staticEquivalent.cardBanner,
    mobileCardBanner: row.mobileCardBanner || staticEquivalent.mobileCardBanner,
    logo: row.logo || staticEquivalent.logo,
    videoUrl: row.videoUrl || staticEquivalent.videoUrl,
    detailMobileBanner: row.detailMobileBanner || staticEquivalent.detailMobileBanner,
    detailBanner: row.detailBanner || staticEquivalent.detailBanner,
    mobileCarouselBanner: row.mobileCarouselBanner || staticEquivalent.mobileCarouselBanner,
    subtitles: row.subtitles ?? staticEquivalent.subtitles,
    trailerUrl: row.trailerUrl || staticEquivalent.trailerUrl,
    trailerVttUrl: row.trailerVttUrl || staticEquivalent.trailerVttUrl,
    spriteUrl: row.spriteUrl || staticEquivalent.spriteUrl,
    spriteConfig: row.spriteConfig ?? staticEquivalent.spriteConfig,
    downloadUrl: row.downloadUrl || staticEquivalent.downloadUrl,
    seasons: normalizeSeasons(row.seasons) ?? staticEquivalent.seasons,
    squareThumbnail: row.squareThumbnail || staticEquivalent.squareThumbnail,
    tallTrailerUrl: row.tallTrailerUrl || staticEquivalent.tallTrailerUrl,
    mediaType: row.mediaType || staticEquivalent.mediaType || 'movie',
    xRay: row.xRay ?? staticEquivalent.xRay,
    comingSoon: isComingSoon,
    releaseDate,
    releaseTime,
    recentlyAdded: row.recentlyAdded ?? staticEquivalent.recentlyAdded,
    badgeLabel: row.badge_label ?? row.badgeLabel ?? _badgesMap[row.id] ?? staticEquivalent.badgeLabel,
    skipIntroStart: row.skip_intro_start ?? staticEquivalent.skipIntroStart,
    skipIntroEnd: row.skip_intro_end ?? staticEquivalent.skipIntroEnd,
    endCreditsTime: row.end_credits_time ?? staticEquivalent.endCreditsTime,
  };
}

// ─── Main fetch ─────────────────────────────────────────────────────────────
export async function fetchAllMovies(): Promise<Movie[]> {
  const now = Date.now();
  if (_cache && now - _cacheTime < CACHE_TTL_MS) return _cache;

  try {
    await ensureBadgesLoaded();
    const { data, error } = await supabase
      .from('movies')
      .select('*')
      .order('created_at', { ascending: true });

    if (error) throw error;
    if (!data || data.length === 0) throw new Error('No movies returned');

    _cache = data.map(row => {
      const mapped = mapRow(row);
      // Mutate the static array so that legacy imports get the synced data
      const staticEquivalent = staticAllMovies.find(m => m.id === row.id);
      if (staticEquivalent) {
        Object.assign(staticEquivalent, mapped);
      }
      return mapped;
    });
    _cacheTime = now;
    return _cache;
  } catch (err) {
    console.warn('[movieService] Supabase fetch failed, using local data:', err);
    return staticAllMovies;
  }
}

// ─── Convenience: build all rows in one call ────────────────────────────────
export type MovieRows = ReturnType<typeof buildRows>;

export async function fetchMovieRows(): Promise<MovieRows> {
  const movies = await fetchAllMovies();
  return buildRows(movies);
}

// ─── Single movie lookup ─────────────────────────────────────────────────────
export async function fetchMovieById(id: string, forceFresh = false): Promise<Movie | null> {
  // Check memory cache first (unless caller requested fresh data from Supabase)
  if (!forceFresh && _cache) {
    const hit = _cache.find((m) => m.id === id);
    if (hit) return hit;
  }

  // Fetch latest row from Supabase
  try {
    await ensureBadgesLoaded(forceFresh);
    const { data, error } = await supabase
      .from('movies')
      .select('*')
      .eq('id', id)
      .single();

    if (error) throw error;
    const mapped = mapRow(data);
    const staticEquivalent = staticAllMovies.find(m => m.id === data.id);
    if (staticEquivalent) {
      Object.assign(staticEquivalent, mapped);
    }
    if (_cache) {
      const idx = _cache.findIndex((m) => m.id === data.id);
      if (idx !== -1) _cache[idx] = mapped;
      else _cache.push(mapped);
    }
    return mapped;
  } catch (err) {
    console.warn(`[movieService] Supabase fetch failed for id ${id}, using local data:`, err);
    return staticAllMovies.find((m) => m.id === id) ?? null;
  }
}

// ─── Invalidate cache (call after seeding) ──────────────────────────────────
export function invalidateMovieCache() {
  _cache = null;
  _cacheTime = 0;
}

// ─── Dynamic Home Rows ───────────────────────────────────────────────────────
export type HomeRowType = 'standard' | 'top10' | 'top_10' | 'top-10' | 'collection' | 'live' | 'hero' | 'detail' | 'badges';

export interface HomeRowConfig {
  id: string;
  sort_order: number;
  row_type: HomeRowType;
  title: string;
  movie_ids: string[];
  enabled: boolean;
  subtitle?: string;
  background_url?: string;
  mobile_bg_url?: string;
  logo_url?: string;
  see_all_path?: string;
}

export interface ResolvedHomeRow extends HomeRowConfig {
  movies: Movie[];
}

let _homeRowsCache: HomeRowConfig[] | null = null;
let _homeRowsCacheTime = 0;
let _top10IdsCache: string[] | null = null;
let _top10IdsCacheTime = 0;
let _badgesMap: Record<string, string> = {};
let _badgesLoaded = false;

async function ensureBadgesLoaded(force = false): Promise<Record<string, string>> {
  if (_badgesLoaded && !force) return _badgesMap;
  try {
    const { data } = await supabase
      .from('home_rows')
      .select('subtitle')
      .eq('row_type', 'badges')
      .limit(1)
      .maybeSingle();
    if (data?.subtitle) {
      const parsed = JSON.parse(data.subtitle);
      if (parsed && typeof parsed === 'object') {
        _badgesMap = parsed;
      }
    }
    _badgesLoaded = true;
  } catch {
    // Non-fatal fallback
  }
  return _badgesMap;
}

export async function fetchTitleBadges(): Promise<Record<string, string>> {
  return ensureBadgesLoaded(true);
}

export async function saveTitleBadge(movieId: string, label: string | null): Promise<void> {
  const { data: existing } = await supabase
    .from('home_rows')
    .select('*')
    .eq('row_type', 'badges')
    .limit(1)
    .maybeSingle();

  let currentMap: Record<string, string> = {};
  if (existing?.subtitle) {
    try {
      const parsed = JSON.parse(existing.subtitle);
      if (parsed && typeof parsed === 'object') currentMap = parsed;
    } catch {
      currentMap = {};
    }
  }

  if (label && label.trim().length > 0) {
    currentMap[movieId] = label.trim();
  } else {
    // Store empty string so legacy hardcoded IDs can also be explicitly turned off
    currentMap[movieId] = '';
  }

  _badgesMap = currentMap;
  _badgesLoaded = true;

  await upsertHomeRow({
    id: existing?.id,
    sort_order: 9999,
    row_type: 'badges',
    title: 'Title Badges',
    movie_ids: [],
    enabled: false,
    subtitle: JSON.stringify(currentMap),
  });

  invalidateMovieCache();
}

export async function fetchTop10MovieIds(): Promise<string[]> {
  const now = Date.now();
  if (_top10IdsCache && now - _top10IdsCacheTime < CACHE_TTL_MS) {
    return _top10IdsCache as string[];
  }

  // Check in-memory home rows cache first if available
  if (_homeRowsCache) {
    const top10Row = _homeRowsCache.find(
      (r) => r.enabled && (r.row_type === 'top_10' || r.row_type === 'top10' || (r.row_type as string) === 'top-10')
    );
    if (top10Row?.movie_ids && top10Row.movie_ids.length > 0) {
      _top10IdsCache = top10Row.movie_ids.slice(0, 10);
      _top10IdsCacheTime = now;
      return _top10IdsCache as string[];
    }
  }

  try {
    const { data, error } = await supabase
      .from('home_rows')
      .select('movie_ids')
      .in('row_type', ['top_10', 'top10', 'top-10'])
      .eq('enabled', true)
      .order('sort_order', { ascending: true })
      .limit(1);

    if (error) throw error;
    const row = data?.[0];
    if (row?.movie_ids && row.movie_ids.length > 0) {
      _top10IdsCache = row.movie_ids.slice(0, 10);
      _top10IdsCacheTime = now;
      return _top10IdsCache as string[];
    }
  } catch (err) {
    console.warn('[movieService] fetchTop10MovieIds failed, using static fallback:', err);
  }

  // Fallback
  const allMovies = await fetchAllMovies();
  _top10IdsCache = [...allMovies]
    .sort((a, b) => parseFloat(b.rating) - parseFloat(a.rating))
    .slice(0, 10)
    .map((m) => m.id);
  _top10IdsCacheTime = now;
  return _top10IdsCache as string[];
}

export async function fetchHomeRows(): Promise<ResolvedHomeRow[]> {
  const now = Date.now();

  // Re-use cached row configs within TTL
  if (!_homeRowsCache || now - _homeRowsCacheTime > CACHE_TTL_MS) {
    try {
      const { data, error } = await supabase
        .from('home_rows')
        .select('*')
        .eq('enabled', true)
        .order('sort_order', { ascending: true });

      if (error) throw error;
      _homeRowsCache = data as HomeRowConfig[];
      _homeRowsCacheTime = now;

      const top10Row = _homeRowsCache.find(
        (r) => r.row_type === 'top_10' || r.row_type === 'top10' || (r.row_type as string) === 'top-10'
      );
      if (top10Row?.movie_ids && top10Row.movie_ids.length > 0) {
        _top10IdsCache = top10Row.movie_ids.slice(0, 10);
        _top10IdsCacheTime = now;
      }
    } catch (err) {
      console.warn('[movieService] home_rows fetch failed, using static fallback:', err);
      _homeRowsCache = null;
    }
  }

  // Fetch the movie pool
  const allMovies = await fetchAllMovies();
  const byId = Object.fromEntries(allMovies.map((m) => [m.id, m]));

  // If Supabase home_rows are available, resolve them
  if (_homeRowsCache && _homeRowsCache.length > 0) {
    return _homeRowsCache.map((row) => ({
      ...row,
      movies: row.movie_ids.map((id) => byId[id]).filter(Boolean) as Movie[],
    }));
  }

  // ── Static fallback (mirrors the old hardcoded Home.tsx layout) ──────────
  const staticRows = buildRows(allMovies);
  const fallback: ResolvedHomeRow[] = [
    {
      id: 'live',
      sort_order: 10,
      row_type: 'live',
      title: 'Live Stream',
      movie_ids: [],
      enabled: true,
      movies: [],
    },
    {
      id: 'g11-archives',
      sort_order: 20,
      row_type: 'standard',
      title: 'G11 Archives',
      movie_ids: staticRows.archiveMovies.map((m) => m.id),
      enabled: true,
      movies: staticRows.archiveMovies,
    },
    {
      id: 'top10',
      sort_order: 30,
      row_type: 'top10',
      title: 'Top 10 Titles in LSFPlus Today',
      movie_ids: [...allMovies]
        .sort((a, b) => parseFloat(b.rating) - parseFloat(a.rating))
        .slice(0, 10)
        .map((m) => m.id),
      enabled: true,
      movies: [...allMovies]
        .sort((a, b) => parseFloat(b.rating) - parseFloat(a.rating))
        .slice(0, 10),
    },
    {
      id: 'el-bimbo-collection',
      sort_order: 40,
      row_type: 'collection',
      title: 'Ang Huling El Bimbo Collections',
      movie_ids: staticRows.elBimboCollections.map((m) => m.id),
      enabled: true,
      movies: staticRows.elBimboCollections,
      subtitle: 'Browse the complete collection from the world of Ang Huling El Bimbo',
      background_url: 'https://figlafktafkwzmgeyslw.supabase.co/storage/v1/object/public/Offline/images/collection.png',
      mobile_bg_url: 'https://figlafktafkwzmgeyslw.supabase.co/storage/v1/object/public/Offline/images/collection-m.webp',
      logo_url: '/images/el-bimbo-logo.webp',
      see_all_path: '/collections/el-bimbo',
    },
  ];
  return fallback;
}

export function invalidateHomeRowsCache() {
  _homeRowsCache = null;
  _homeRowsCacheTime = 0;
  _top10IdsCache = null;
  _top10IdsCacheTime = 0;
}

// ─── Mutate: Upsert a movie ──────────────────────────────────────────────────
export async function upsertMovie(movie: Movie) {
  try {
    const { data, error } = await supabase
      .from('movies')
      .upsert({
        id: movie.id,
        title: movie.title,
        thumbnail: movie.thumbnail,
        banner: movie.banner,
        description: movie.description,
        rating: movie.rating,
        year: parseInt(movie.year) || 0,
        duration: movie.duration,
        genre: movie.genre,
        ageRating: movie.ageRating,
        mediaType: movie.mediaType,
        mobileThumbnail: movie.mobileThumbnail ?? null,
        mobileBanner: movie.mobileBanner ?? null,
        detailBanner: movie.detailBanner ?? null,
        detailMobileBanner: movie.detailMobileBanner ?? null,
        isOriginal: movie.isOriginal ?? false,
        trailerUrl: movie.trailerUrl ?? null,
        tallTrailerUrl: movie.tallTrailerUrl ?? null,
        trailerVttUrl: movie.trailerVttUrl ?? null,
        videoUrl: movie.videoUrl ?? null,
        downloadUrl: movie.downloadUrl ?? null,
        logo: movie.logo ?? null,
        quality: movie.quality ?? null,
        contentWarnings: movie.contentWarnings ?? null,
        xRay: movie.xRay ?? null,
        comingSoon: movie.comingSoon ?? false,
        release_date: movie.releaseDate ?? null,
        release_time: movie.releaseTime ?? null,
        seasons: movie.seasons ?? null,
        skip_intro_start: movie.skipIntroStart ?? null,
        skip_intro_end: movie.skipIntroEnd ?? null,
        end_credits_time: movie.endCreditsTime ?? null,
      })
      .select()
      .single();

    if (error) throw error;
    
    // Update local cache
    invalidateMovieCache();
    invalidateHomeRowsCache();
    
    return data;
  } catch (err) {
    console.error('[movieService] Failed to upsert movie:', err);
    throw err;
  }
}

// ─── Mutate: Delete a movie ──────────────────────────────────────────────────
export async function deleteMovie(id: string) {
  const { error } = await supabase.from('movies').delete().eq('id', id);
  if (error) throw error;
  invalidateMovieCache();
  invalidateHomeRowsCache();
}

// ─── Admin: Home Rows CRUD ───────────────────────────────────────────────────
export async function fetchAllHomeRowsAdmin(): Promise<HomeRowConfig[]> {
  const { data, error } = await supabase
    .from('home_rows')
    .select('*')
    .order('sort_order', { ascending: true });

  if (error) throw error;
  return (data ?? []) as HomeRowConfig[];
}

export async function upsertHomeRow(
  row: Partial<HomeRowConfig> & { title: string; row_type: HomeRowType }
): Promise<HomeRowConfig> {
  const payload: Record<string, unknown> = {
    sort_order: Number.isFinite(row.sort_order) ? row.sort_order : 0,
    row_type: row.row_type,
    title: row.title,
    movie_ids: row.movie_ids ?? [],
    enabled: row.enabled ?? true,
    subtitle: row.subtitle ?? null,
    background_url: row.background_url ?? null,
    mobile_bg_url: row.mobile_bg_url ?? null,
    logo_url: row.logo_url ?? null,
    see_all_path: row.see_all_path ?? null,
  };

  if (row.id) {
    const { data, error } = await supabase
      .from('home_rows')
      .update(payload)
      .eq('id', row.id)
      .select()
      .single();
    if (error) throw error;
    invalidateHomeRowsCache();
    return data as HomeRowConfig;
  }

  const { data, error } = await supabase
    .from('home_rows')
    .insert(payload)
    .select()
    .single();
  if (error) throw error;
  invalidateHomeRowsCache();
  return data as HomeRowConfig;
}

export async function deleteHomeRow(id: string) {
  const { error } = await supabase.from('home_rows').delete().eq('id', id);
  if (error) throw error;
  invalidateHomeRowsCache();
}
