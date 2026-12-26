import { useState, useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useVideoFade } from '../hooks/useVideoFade';
import { Play, Plus, Share2, Library, VolumeX, Volume2, ArrowLeft, Check, Bell } from 'lucide-react';
import { supabase } from '../supabaseClient';
import { allMovies as staticAllMovies, elBimboCollections as staticElBimboCollections } from '../data/movies';
import type { Movie } from '../data/movies';
import { fetchMovieById, fetchMovieRows, fetchHomeRows, fetchTop10MovieIds, type ResolvedHomeRow } from '../services/movieService';
import { addToMyList, removeFromMyList, isInMyList } from '../services/listService';
import LoadingSpinner from '../components/LoadingSpinner';
import { getWatchProgress, subscribeWatchProgress, type WatchProgress } from '../services/profileService';
import ContentRow from '../components/ContentRow';
import RateButton from '../components/RateButton';
import BarkadaSection from '../components/BarkadaSection';
import BehindTheScenesSection from '../components/BehindTheScenesSection';
import { HDBadge, SpatialAudioBadge } from '../components/AudioBadges';
import DownloadButton from '../components/DownloadButton';
import './MovieDetail.css';
import './MinsanDetail.css'; // Reuse Minsan's cinematic detail styles

interface ParsedCue {
  start: number;
  end: number;
  text: string;
}

const parseVTT = (vttData: string): ParsedCue[] => {
  const cues: ParsedCue[] = [];
  const lines = vttData.split(/\r?\n/);
  let i = 0;

  const timeToSeconds = (timeStr: string) => {
    const parts = timeStr.trim().split(':');
    let secs = 0;
    if (parts.length === 3) {
      secs = parseFloat(parts[0]) * 3600 + parseFloat(parts[1]) * 60 + parseFloat(parts[2].replace(',', '.'));
    } else if (parts.length === 2) {
      secs = parseFloat(parts[0]) * 60 + parseFloat(parts[1].replace(',', '.'));
    }
    return isNaN(secs) ? 0 : secs;
  };

  while (i < lines.length) {
    const line = lines[i].trim();
    if (line.includes('-->')) {
      const parts = line.split('-->');
      const start = timeToSeconds(parts[0]);
      const end = timeToSeconds(parts[1]);

      i++;
      let text = '';
      while (i < lines.length && lines[i].trim() !== '') {
        const textLine = lines[i].trim().replace(/<[^>]+>/g, '');
        text += (text ? '\n' : '') + textLine;
        i++;
      }
      cues.push({ start, end, text });
    } else {
      i++;
    }
  }
  return cues;
};

export default function MovieDetail() {
  const navigate = useNavigate();
  const location = useLocation();
  const pathname = location.pathname.substring(1); // remove leading slash

  const [movie, setMovie] = useState<Movie | null>(
    staticAllMovies.find((m) => m.id === pathname) ?? null
  );
  const [loading, setLoading] = useState(!movie);
  const [elBimboCollections, setElBimboCollections] = useState<Movie[]>(staticElBimboCollections);
  const [allHomeRows, setAllHomeRows] = useState<ResolvedHomeRow[]>([]);

  // Fetch movie + row data from Supabase (always fresh for detail page)
  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchMovieById(pathname, true).then((m) => {
      if (active && m) setMovie(m);
      if (active) setLoading(false);
    });
    fetchMovieRows().then((rows) => {
      if (active) setElBimboCollections(rows.elBimboCollections);
    });
    fetchHomeRows().then((r) => {
      if (active) setAllHomeRows(r);
    }).catch(() => {});
    return () => { active = false; };
  }, [pathname]);

  const stateStartTime = location.state?.startTime as number | undefined;

  const [windowWidth, setWindowWidth] = useState(window.innerWidth);

  // Trailer preview states
  const [trailerActive, setTrailerActive] = useState(false);
  const [hasPlayedOnce, setHasPlayedOnce] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [cues, setCues] = useState<ParsedCue[]>([]);
  const [currentSubtitle, setCurrentSubtitle] = useState<string>('');
  const videoRef = useRef<HTMLVideoElement>(null);
  const ytIframeRef = useRef<HTMLIFrameElement>(null);
  const [inMyList, setInMyList] = useState(false);
  const [progress, setProgress] = useState<WatchProgress | null>(null);
  const [pageReady, setPageReady] = useState(false);
  const [top10Rank, setTop10Rank] = useState<number | null>(null);
  const [reminded, setReminded] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (movie) {
      const stored = localStorage.getItem('activeProfile');
      if (stored) {
        const profile = JSON.parse(stored);
        import('../services/reminderService').then(({ isReminded }) => {
          if (active) {
            isReminded(profile.id, movie.id).then(setReminded);
          }
        });
      }
    }
    return () => {
      active = false;
    };
  }, [movie?.id]);

  useEffect(() => {
    let active = true;
    if (movie) {
      fetchTop10MovieIds().then((ids) => {
        if (active) {
          const index = ids.findIndex(
            (id) => id?.trim().toLowerCase() === movie.id?.trim().toLowerCase()
          );
          if (index !== -1) {
            setTop10Rank(index + 1);
          } else {
            setTop10Rank(null);
          }
        }
      });
    }
    return () => {
      active = false;
    };
  }, [movie?.id]);

  // Seasons state
  const [selectedSeason, setSelectedSeason] = useState(movie?.seasons?.[0]);

  // Update selected season if movie changes
  useEffect(() => {
    if (movie?.seasons && movie.seasons.length > 0) {
      setSelectedSeason((prev) =>
        prev
          ? movie.seasons!.find((s) => s.id === prev.id || s.seasonNumber === prev.seasonNumber) || movie.seasons![0]
          : movie.seasons![0]
      );
    } else {
      setSelectedSeason(undefined);
    }
  }, [movie]);

  useEffect(() => {
    if (movie) {
      setInMyList(isInMyList(movie.id));
      const handleUpdate = () => setInMyList(isInMyList(movie.id));
      window.addEventListener('mylist_updated', handleUpdate);
      return () => window.removeEventListener('mylist_updated', handleUpdate);
    }
  }, [movie]);

  // Fetch watch progress separately — also re-fetches when the tab regains focus
  // so coming back from the player always shows the latest position.
  useEffect(() => {
    if (!movie) return;

    const stored = localStorage.getItem('activeProfile');
    if (!stored) return;
    const profile = JSON.parse(stored);

    const fetchProgress = () => {
      getWatchProgress(profile.id).then(allProgress => {
        const episodeIds = new Set(
          (movie.seasons || []).flatMap(s => (s.episodes || []).map(ep => ep.id))
        );
        const movieProgress = allProgress.find(
          p => p.movie_id === movie.id || episodeIds.has(p.movie_id)
        );
        setProgress(movieProgress ?? null);
      }).catch(() => {});
    };

    fetchProgress(); // run immediately on mount / movie change

    return subscribeWatchProgress(profile.id, fetchProgress);
  }, [movie?.id]);

  useVideoFade(videoRef, isMuted, trailerActive);

  useEffect(() => {
    const handleResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Mark page as ready only after the app-level loading spinner is dismissed
  useEffect(() => {
    if ((window as any).__pageLoadingDone) { setPageReady(true); return; }
    const handleDone = () => setPageReady(true);
    window.addEventListener('page_loading_done', handleDone);
    return () => window.removeEventListener('page_loading_done', handleDone);
  }, []);

  // Trailer start logic — only after page is fully ready
  useEffect(() => {
    if (!pageReady || hasPlayedOnce || trailerActive || !movie?.trailerUrl) return;
    if (stateStartTime !== undefined) {
      setTrailerActive(true);
      setHasPlayedOnce(true);
      return;
    }
    const timer = window.setTimeout(() => {
      setTrailerActive(true);
      setHasPlayedOnce(true);
    }, 3000);
    return () => clearTimeout(timer);
  }, [pageReady, stateStartTime, hasPlayedOnce, trailerActive, movie?.trailerUrl]);

  useEffect(() => {
    if (trailerActive && stateStartTime !== undefined && videoRef.current) {
      videoRef.current.currentTime = stateStartTime;
    }
  }, [trailerActive, stateStartTime]);

  useEffect(() => {
    if (videoRef.current) videoRef.current.muted = isMuted;
    
    if (ytIframeRef.current && ytIframeRef.current.contentWindow) {
      if (isMuted) {
        ytIframeRef.current.contentWindow.postMessage('{"event":"command","func":"mute","args":""}', '*');
      } else {
        ytIframeRef.current.contentWindow.postMessage('{"event":"command","func":"unMute","args":""}', '*');
      }
    }
  }, [isMuted]);

  useEffect(() => {
    if (movie?.trailerVttUrl) {
      fetch(movie.trailerVttUrl)
        .then(res => res.text())
        .then(data => setCues(parseVTT(data)))
        .catch(err => console.error('Failed to load subtitles:', err));
    }
  }, [movie]);

  const handleListToggle = () => {
    if (!movie) return;
    if (inMyList) removeFromMyList(movie.id);
    else addToMyList(movie.id);
  };

  const handleTimeUpdate = () => {
    if (!videoRef.current || !trailerActive) return;
    const time = videoRef.current.currentTime;
    const activeCue = cues.find(cue => time >= cue.start && time <= cue.end);
    setCurrentSubtitle(activeCue ? activeCue.text : '');
  };

  const handleTrailerEnd = () => setTrailerActive(false);
  const toggleMute = () => setIsMuted(m => !m);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage(null);
    }, 3500);
  };

  const handlePlayClick = async () => {
    if (!movie) return;
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
      navigate('/login');
      return;
    }

    if (movie.comingSoon) {
      const stored = localStorage.getItem('activeProfile');
      if (!stored) return;
      const profile = JSON.parse(stored);
      const { toggleReminder } = await import('../services/reminderService');
      const nextReminded = await toggleReminder(profile.id, movie.id);
      setReminded(nextReminded);
      showToast(nextReminded 
        ? `🔔 Reminder set! We will notify you when "${movie.title}" is available.`
        : `🔕 Reminder removed for "${movie.title}".`
      );
      return;
    }

    // If this title is a show (or has episodes and no top-level videoUrl), launch the first episode
    const firstSeason = selectedSeason || movie.seasons?.[0];
    const firstPlayableSeason =
      (firstSeason?.episodes?.length || 0) > 0
        ? firstSeason
        : movie.seasons?.find((s) => (s.episodes?.length || 0) > 0);
    const firstEpisode = firstPlayableSeason?.episodes?.[0];
    if (firstEpisode && (movie.mediaType === 'show' || !movie.videoUrl)) {
      handleEpisodeClick(firstEpisode, firstPlayableSeason!.seasonNumber);
      return;
    }

    navigate(movie.xRay ? `/xray/${movie.id}` : `/watch/${movie.id}`);
  };

  const handleEpisodeClick = async (episode: any, seasonNumber: number) => {
    if (!movie) return;
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
      navigate('/login');
      return;
    }
    navigate(`/watch/${movie.id}`, { 
      state: { 
        videoUrl: episode.videoUrl, 
        episodeTitle: episode.title, 
        episodeId: episode.id,
        seasonNumber: seasonNumber,
        episodeNumber: episode.episodeNumber,
        skipIntroStart: episode.skipIntroStart,
        skipIntroEnd: episode.skipIntroEnd,
        endCreditsTime: episode.endCreditsTime,
      } 
    });
  };


  const isMobile = windowWidth < 768;

  if (loading) {
    return <div className="movie-detail-loading" style={{ height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#141414' }}>
      <LoadingSpinner visible={true} />
    </div>;
  }

  if (!movie) {
    return <div className="movie-detail-not-found">Movie not found</div>;
  }

  const backgroundImage = isMobile
    ? movie.detailMobileBanner || movie.mobileBanner || movie.banner || movie.mobileThumbnail || movie.thumbnail
    : movie.detailBanner || movie.banner || movie.thumbnail;

  const isElBimbo = movie.genre.includes('Ang Huling El Bimbo') || movie.id.includes('el-bimbo');
  const isElBimboNostalgia = movie.id === 'ang-huling-el-bimbo-play' || movie.id === 'ang-huling-el-bimbo-play-xray';

  // Progress Calculation
  const progressPercent = progress ? (progress.progress_ms / progress.duration_ms) * 100 : 0;
  const isTMDB = movie.id.startsWith('tmdb-');
  const activeSeason = selectedSeason || movie.seasons?.[0];
  const hasAnyEpisode = Boolean(movie.seasons?.some((s) => (s.episodes?.length || 0) > 0));
  const isPlayDisabled = !movie.comingSoon && (!isTMDB && !movie.videoUrl && !hasAnyEpisode);
  const remainingMs = progress ? progress.duration_ms - progress.progress_ms : 0;
  
  const formatRemaining = (ms: number) => {
    const totalMin = Math.floor(ms / 60000);
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    if (h > 0) return `${h}h ${m}m remaining`;
    return `${m}m remaining`;
  };

  return (
    <div className={`mdetail-page-wrapper ${isElBimboNostalgia ? 'mdetail-nostalgia' : ''}`}>
      {isElBimboNostalgia && (
        <div className="mdetail-nostalgia-fx" aria-hidden="true">
          <div className="mdetail-nostalgia-warmth" />
          <div className="mdetail-nostalgia-lightleak" />
          <div className="mdetail-nostalgia-grain" />
          <div className="mdetail-nostalgia-vignette" />
          <div className="mdetail-nostalgia-dust">
            {Array.from({ length: 32 }).map((_, i) => {
              const isAsh = i % 3 === 0;
              const size = isAsh ? 2.5 + (i % 4) * 1.4 : 1.5 + (i % 3) * 1.1;
              const left = (i * 37 + (i % 5) * 7) % 100;
              const duration = 12 + (i % 7) * 2.8;
              const delay = -((i * 1.9) % 16);
              const drift = ((i % 2 === 0 ? 1 : -1) * (24 + (i % 5) * 14));
              return (
                <span
                  key={i}
                  className={`mdetail-dust-particle ${isAsh ? 'is-ash' : 'is-mote'}`}
                  style={{
                    left: `${left}%`,
                    width: `${size}px`,
                    height: `${isAsh ? size * 0.65 : size}px`,
                    animationDuration: `${duration}s`,
                    animationDelay: `${delay}s`,
                    ['--dust-drift' as string]: `${drift}px`,
                  }}
                />
              );
            })}
          </div>
        </div>
      )}
      <button className="mdetail-back-btn" onClick={() => navigate(-1)}>
        <ArrowLeft size={28} />
      </button>
      <div className="mdetail-container">
        <div
          className={`mdetail-bg mdetail-bg--static ${trailerActive ? 'mdetail-bg--hidden' : ''}`}
          style={{ backgroundImage: `url(${backgroundImage})` }}
        />

        {movie.trailerUrl && (
          movie.trailerUrl.includes('youtube.com') || movie.trailerUrl.includes('youtu.be') ? (
            <iframe
              ref={ytIframeRef}
              className={`mdetail-trailer-video ${trailerActive ? 'mdetail-trailer-video--visible' : ''}`}
              src={`${movie.trailerUrl}${movie.trailerUrl.includes('?') ? '&' : '?'}autoplay=1&mute=1&controls=0&modestbranding=1&rel=0&showinfo=0&iv_load_policy=3&enablejsapi=1`}
              allow="autoplay; encrypted-media"
              frameBorder="0"
              style={{ pointerEvents: 'none', border: 'none', transform: 'scale(1.35)' }}
            />
          ) : (
            <video
              ref={videoRef}
              className={`mdetail-trailer-video ${trailerActive ? 'mdetail-trailer-video--visible' : ''}`}
              src={movie.trailerUrl}
              autoPlay={trailerActive}
              muted={isMuted}
              loop={false}
              playsInline
              onTimeUpdate={handleTimeUpdate}
              onEnded={handleTrailerEnd}
            />
          )
        )}

        {trailerActive && currentSubtitle && (
          <div className="mdetail-subtitle-overlay">
            <div className="mdetail-subtitle-text">
              {currentSubtitle.split('\n').map((line, idx) => (
                <span key={idx}>{line}<br /></span>
              ))}
            </div>
          </div>
        )}

        <div className="mdetail-gradient mdetail-gradient-left" />
        <div className="mdetail-gradient mdetail-gradient-bottom" />

        {trailerActive && movie.trailerUrl && (
          <button className="mdetail-vol-btn" onClick={toggleMute}>
            {isMuted ? <VolumeX size={20} strokeWidth={2} /> : <Volume2 size={20} strokeWidth={2} />}
          </button>
        )}

        <div className="mdetail-content">
          {movie.logo ? (
            <img src={movie.logo} alt={movie.title} className="mdetail-logo" />
          ) : (
            <h1 className="mdetail-title">{movie.title}</h1>
          )}

          <div className="mdetail-meta-row">
            {movie.comingSoon ? (
              <span className="mdetail-badge mdetail-badge-cam" style={{ borderColor: '#e50914', color: '#e50914', background: 'rgba(229, 9, 20, 0.1)' }}>COMING SOON</span>
            ) : (
              <span className="mdetail-meta-text">{movie.year}</span>
            )}
            <span className="mdetail-badge">{movie.ageRating}</span>
            {!movie.comingSoon && <span className="mdetail-meta-text">{movie.duration}</span>}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <HDBadge />
              {(movie.id === 'ang-huling-el-bimbo-play' || movie.id === 'ang-huling-el-bimbo-play-xray') && (
                <SpatialAudioBadge />
              )}
            </div>
          </div>

          <div className="mdetail-genres">
            {movie.genre.filter(g => g !== 'Ang Huling El Bimbo').map((g) => (
              <span key={g} className="mdetail-genre-pill">{g}</span>
            ))}
          </div>

          {top10Rank !== null && (
            <div className="mdetail-top10-row">
              <div className="mdetail-top10-badge" aria-label="Top 10 Title">
                <span className="mdetail-top10-badge-top">TOP</span>
                <span className="mdetail-top10-badge-num">10</span>
              </div>
              <span className="mdetail-top10-text">
                #{top10Rank} in Titles Today
              </span>
            </div>
          )}

          <p className="mdetail-description">{movie.description}</p>

          {movie.comingSoon && (movie.releaseDate || movie.releaseTime) && (
            <div className="mdetail-release-date" style={{ color: '#e50914', fontSize: '16px', fontWeight: 600, marginBottom: '20px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Bell size={18} fill="#e50914" />
              <span>Releasing on {movie.releaseDate}{movie.releaseTime ? ` at ${movie.releaseTime}` : ''}</span>
            </div>
          )}

          <div className="mdetail-actions">
            <button
               onClick={handlePlayClick}
               className={`mdetail-btn ${movie.comingSoon ? 'mdetail-btn-remind' : (progress ? 'mdetail-btn-resume' : 'mdetail-btn-play')} ${isPlayDisabled ? 'mdetail-btn-disabled' : ''}`}
               disabled={isPlayDisabled}
               style={movie.comingSoon ? {
                 backgroundColor: reminded ? 'rgba(255,255,255,0.1)' : 'white',
                 color: reminded ? 'white' : 'black',
                 border: reminded ? '1px solid rgba(255,255,255,0.4)' : 'none'
               } : {}}
            >
              {movie.comingSoon ? (
                <Bell size={18} fill={reminded ? "white" : "none"} color={reminded ? "white" : "black"} />
              ) : (
                progress ? <Play size={18} fill="white" strokeWidth={0} /> : <Play size={18} fill={progress ? "white" : "black"} strokeWidth={0} />
              )}
              <span style={{ marginLeft: '8px' }}>
                {movie.comingSoon ? (reminded ? 'Reminded' : 'Remind Me') : (progress ? 'Resume' : 'Play')}
              </span>
            </button>

            {movie.videoUrl && (
              <DownloadButton movie={movie} variant="full" className="mdetail-mobile-dl-btn" />
            )}

            {progress && (
              <div className="mdetail-progress-section">
                {(() => {
                  if (movie.mediaType === 'show' && movie.id.startsWith('tmdb-')) {
                    try {
                      const vidRaw = localStorage.getItem('vidLinkProgress');
                      if (vidRaw) {
                        const vp = JSON.parse(vidRaw);
                        const entry = vp[movie.id.replace('tmdb-', '')];
                        if (entry?.last_season_watched && entry?.last_episode_watched) {
                          const s = parseInt(entry.last_season_watched);
                          const e = parseInt(entry.last_episode_watched);
                          const season = movie.seasons?.find(ss => ss.seasonNumber === s);
                          const ep = season?.episodes.find(ee => ee.episodeNumber === e);
                          const title = ep?.title || `Episode ${e}`;
                          return (
                            <div style={{ color: '#fff', fontSize: '0.9rem', marginBottom: '8px', fontWeight: '500' }}>
                              S{s}:E{e} "{title}"
                            </div>
                          );
                        }
                      }
                    } catch (err) {}
                  }
                  return null;
                })()}
                <div className="mdetail-progress-bar">
                  <div className="mdetail-progress-fill" style={{ width: `${progressPercent}%` }} />
                </div>
                <div className="mdetail-remaining-text">{formatRemaining(remainingMs)}</div>
              </div>
            )}

            <div className="mdetail-quick-actions">
              {!movie.comingSoon && (
                <button className={`mdetail-quick-btn ${inMyList ? 'active' : ''}`} onClick={handleListToggle}>
                  {inMyList ? <Check size={28} color="white" strokeWidth={1.5} /> : <Plus size={28} color="white" strokeWidth={1.5} />}
                  <span>My List</span>
                </button>
              )}
              {!movie.comingSoon && <RateButton movieId={movie.id} />}
              <button className="mdetail-quick-btn">
                <Share2 size={24} color="white" strokeWidth={1.5} />
                <span>Share</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {movie.seasons && movie.seasons.length > 0 && (
        <section className="episodes-panel">
          <div className="episodes-panel__header">
            <div className="episodes-panel__title-group">
              <h2 className="episodes-panel__heading">Episodes</h2>
              <span className="episodes-panel__count">
                {(activeSeason?.episodes?.length || 0)} episode{(activeSeason?.episodes?.length || 0) === 1 ? '' : 's'}
              </span>
            </div>

            {movie.seasons.length > 1 && movie.seasons.length <= 5 ? (
              <div className="episodes-panel__season-pills" role="tablist" aria-label="Seasons">
                {movie.seasons.map((s) => {
                  const isActive = activeSeason?.id === s.id || activeSeason?.seasonNumber === s.seasonNumber;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      className={`episodes-panel__season-pill ${isActive ? 'is-active' : ''}`}
                      onClick={() => setSelectedSeason(s)}
                    >
                      {s.title || `Season ${s.seasonNumber}`}
                    </button>
                  );
                })}
              </div>
            ) : movie.seasons.length > 5 ? (
              <select
                className="episodes-panel__season-select"
                value={activeSeason?.seasonNumber}
                onChange={(e) => {
                  const s = movie.seasons!.find((s) => s.seasonNumber === parseInt(e.target.value, 10));
                  if (s) setSelectedSeason(s);
                }}
              >
                {movie.seasons.map((s) => (
                  <option key={s.id} value={s.seasonNumber}>
                    {s.title || `Season ${s.seasonNumber}`}
                  </option>
                ))}
              </select>
            ) : (
              <span className="episodes-panel__single-season">
                {activeSeason?.title || 'Season 1'}
              </span>
            )}
          </div>

          <div className="episodes-panel__list">
            {(activeSeason?.episodes?.length || 0) === 0 ? (
              <div className="episodes-panel__empty">
                No episodes have been added to {activeSeason?.title || 'this season'} yet.
              </div>
            ) : (
              activeSeason!.episodes.map((episode) => {
                const isEpComingSoon = !episode.videoUrl;
                const formattedAirDate = episode.airDate
                  ? (() => {
                      const d = new Date(episode.airDate + 'T00:00:00');
                      return isNaN(d.getTime())
                        ? episode.airDate
                        : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
                    })()
                  : null;
                return (
                  <article
                    key={episode.id}
                    className={`mdetail-ep-card ${isEpComingSoon ? 'is-coming-soon' : ''}`}
                    onClick={() => !isEpComingSoon && activeSeason && handleEpisodeClick(episode, activeSeason.seasonNumber)}
                  >
                    <div className="mdetail-ep-card__inner">
                      <div className="mdetail-ep-card__thumb">
                        {episode.thumbnail || movie.banner || movie.thumbnail ? (
                          <img
                            src={episode.thumbnail || movie.banner || movie.thumbnail}
                            alt={episode.title}
                            loading="lazy"
                          />
                        ) : (
                          <div className="mdetail-ep-card__thumb-fallback">E{episode.episodeNumber}</div>
                        )}
                        <div className="mdetail-ep-card__scrim" />
                        {isEpComingSoon ? (
                          <span className="mdetail-ep-card__soon-badge">COMING SOON</span>
                        ) : (
                          <div className="mdetail-ep-card__play">
                            <Play size={20} fill="white" color="white" />
                          </div>
                        )}
                      </div>

                      <div className="mdetail-ep-card__body">
                        <h3 className="mdetail-ep-card__title">
                          {episode.episodeNumber}. {episode.title}
                        </h3>
                        {episode.description && (
                          <p className="mdetail-ep-card__desc">{episode.description}</p>
                        )}
                        <div className="mdetail-ep-card__meta">
                          {movie.ageRating && (
                            <span className="mdetail-ep-card__age">{movie.ageRating}</span>
                          )}
                          {episode.duration && (
                            <span className="mdetail-ep-card__meta-text">{episode.duration}</span>
                          )}
                          {formattedAirDate && (
                            <span className="mdetail-ep-card__meta-text">{formattedAirDate}</span>
                          )}
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </section>
      )}

      {isElBimbo && (movie.id === 'ang-huling-el-bimbo-play' || movie.id === 'ang-huling-el-bimbo-play-xray') && (
        <><BarkadaSection /><BehindTheScenesSection /></>
      )}

      {(() => {
        const detailConfig = allHomeRows.find(
          (r) => r.row_type === 'detail' && r.see_all_path === movie.id
        );

        // Explicitly configured in Admin: hidden / none
        if (detailConfig && !detailConfig.enabled) {
          return null;
        }

        // Explicitly configured in Admin: linked to an existing Home Row (stored in subtitle)
        if (detailConfig && detailConfig.subtitle) {
          const linkedRow = allHomeRows.find((r) => r.id === detailConfig.subtitle);
          const linkedMovies = (linkedRow?.movies || []).filter((m) => m.id !== movie.id);
          if (linkedRow && linkedMovies.length > 0) {
            return (
              <div className="mdetail-collections-wrapper">
                <ContentRow
                  title={
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <Library size={24} color="#a78bfa" /> {detailConfig.title || linkedRow.title}
                    </div>
                  }
                  movies={linkedMovies}
                />
              </div>
            );
          }
          return null;
        }

        // Explicitly configured in Admin: custom list of titles
        if (detailConfig && detailConfig.movies.length > 0) {
          const customMovies = detailConfig.movies.filter((m) => m.id !== movie.id);
          if (customMovies.length > 0) {
            return (
              <div className="mdetail-collections-wrapper">
                <ContentRow
                  title={
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <Library size={24} color="#a78bfa" /> {detailConfig.title || 'More Like This'}
                    </div>
                  }
                  movies={customMovies}
                />
              </div>
            );
          }
          return null;
        }

        // Default fallback only for El Bimbo titles (fixed G11 Archives removed for other titles)
        if (isElBimbo) {
          return (
            <div className="mdetail-collections-wrapper">
              <ContentRow
                title={
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Library size={24} color="#e50914" /> Ang Huling El Bimbo Collections
                  </div>
                }
                movies={elBimboCollections.filter((m) => m.id !== movie.id)}
              />
            </div>
          );
        }

        return null;
      })()}

      {toastMessage && (
        <div className="netflix-toast" style={{
          position: 'fixed',
          bottom: '50px',
          left: '50%',
          transform: 'translateX(-50%)',
          backgroundColor: 'rgba(0, 0, 0, 0.9)',
          color: 'white',
          padding: '12px 24px',
          borderRadius: '4px',
          zIndex: 10000,
          boxShadow: '0 5px 20px rgba(0,0,0,0.5)',
          fontSize: '14px',
          fontWeight: 600,
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          borderLeft: '4px solid #e50914',
          animation: 'fadeIn 0.3s ease-out'
        }}>
          {toastMessage}
        </div>
      )}
    </div>
  );
}
