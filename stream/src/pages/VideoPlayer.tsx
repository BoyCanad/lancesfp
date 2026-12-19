import { useState, useRef, useEffect, useMemo } from 'react';
import { useNavigate, useParams, useLocation } from 'react-router-dom';
import {
  ArrowLeft,
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  Maximize,
  Minimize,
  Info,
  MessageSquareText,
  Copy,
  Gauge,
  Scissors,
  ThumbsUp,
  FastForward,
  Plus,
  X,
  Check,
  MessageCircle,
  Camera,
  MoreHorizontal,
  PictureInPicture2,
  Maximize2,
  Minimize2,
  List,
  Music
} from 'lucide-react';
import { featuredMovies, afterHours, makingOfLegacy } from '../data/movies';
import Hls from 'hls.js';
import { supabase } from '../supabaseClient';
import { updateWatchProgress, getWatchProgress, deleteWatchProgress, addToRecentlyWatched } from '../services/profileService';
import { fetchMovieById } from '../services/movieService';
import type { Movie } from '../data/movies';
import { isMovieOffline, getOfflinePlaybackUrl } from '../services/hlsDownloadService';
import XRayPanel from '../components/XRayPanel';
import { minsanLyrics } from '../data/minsanLyrics';
import { tindahanLyrics } from '../data/tindahanLyrics';
import { convertElrcToTTML } from '../utils/elrcToTtml';
import '@uimaxbai/am-lyrics/am-lyrics.js';
import { setupEnhancedAmLyrics, injectShadowRootLiftStyles } from '../utils/enhanceAmLyrics';
import './VideoPlayer.css';

// Initialize Apple Music word & character lift enhancement
setupEnhancedAmLyrics();

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'am-lyrics': any;
    }
  }
}

interface ParsedCue {
  start: number;
  end: number;
  text: string;
  isKaraoke?: boolean;
  position?: string;
  line?: string;
  align?: string;
}

const parseVTT = (vttData: string, preserveKaraoke = false): ParsedCue[] => {
  const cues: ParsedCue[] = [];
  const lines = vttData.split(/\r?\n/);
  let i = 0;

  const timeToSeconds = (timeStr: string) => {
    const parts = timeStr.split(':');
    let secs = 0;
    if (parts.length === 3) {
      secs = parseFloat(parts[0]) * 3600 + parseFloat(parts[1]) * 60 + parseFloat(parts[2]);
    } else if (parts.length === 2) {
      secs = parseFloat(parts[0]) * 60 + parseFloat(parts[1]);
    } else {
      secs = parseFloat(timeStr);
    }
    return isNaN(secs) ? 0 : secs;
  };

  while (i < lines.length) {
    const line = lines[i].trim();
    if (line.includes('-->')) {
      const parts = line.split('-->');
      const startStr = parts[0].trim();
      const endAndSettings = parts[1].trim();

      // Split by whitespace to separate timestamp from settings
      const endParts = endAndSettings.split(/\s+/);
      const endStr = endParts[0];

      const start = timeToSeconds(startStr);
      const end = timeToSeconds(endStr);

      // Extract position attribute (e.g., position:20%)
      let position = undefined;
      const positionMatch = line.match(/position:\s*(\d+(?:\.\d+)?%?)/);
      if (positionMatch) {
        position = positionMatch[1].endsWith('%') ? positionMatch[1] : positionMatch[1] + '%';
      }

      // Extract line attribute (e.g., line:20% or line:0)
      let linePos = undefined;
      const lineMatch = line.match(/line:\s*(-?\d+(?:\.\d+)?%?)/);
      if (lineMatch) {
        linePos = lineMatch[1];
      }

      // Extract align attribute (e.g., align:start, align:center, align:end)
      let alignment = undefined;
      const alignMatch = line.match(/align:\s*([a-zA-Z]+)/);
      if (alignMatch) {
        alignment = alignMatch[1];
      }

      i++;
      let text = '';
      let isKaraoke = false;
      while (i < lines.length && lines[i].trim() !== '') {
        const textLine = lines[i].trim();
        if (preserveKaraoke) {
          if (textLine.match(/<c\.(color[0-9a-fA-F]+(?:\.[0-9a-fA-F]+)?|[a-zA-Z]+(?:\.[a-zA-Z]+)?)>/)) {
            isKaraoke = true;
          }
          text += (text ? '\n' : '') + textLine;
        } else {
          text += (text ? '\n' : '') + textLine.replace(/<[^>]+>/g, '');
        }
        i++;
      }
      cues.push({ start, end, text, isKaraoke, position, line: linePos, align: alignment });
    } else {
      i++;
    }
  }
  return cues;
};

// Render karaoke subtitle with highlighted text in blue
const renderKaraokeSubtitle = (text: string, movieId?: string) => {
  // First process karaoke tags across the entire text
  const result: React.ReactNode[] = [];
  let lastIndex = 0;
  // Handle dual-color format: <c.color0030ff.00ff83ff> or single-color: <c.color0030ff>
  const regex = /<c\.(color[0-9a-fA-F]+(?:\.[0-9a-fA-F]+)?|[a-zA-Z]+(?:\.[a-zA-Z]+)?)>(.*?)<\/c>/gs;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    // Add text before the karaoke tag (preserving line breaks)
    if (match.index > lastIndex) {
      const beforeText = text.slice(lastIndex, match.index);
      beforeText.split('\n').forEach((line, idx, arr) => {
        result.push(<span key={`before-${lastIndex}-${idx}`} style={{ color: 'white' }}>{line}</span>);
        if (idx < arr.length - 1) result.push(<br key={`before-br-${lastIndex}-${idx}`} />);
      });
    }

    // Add the karaoke highlighted text with the specified color
    const colorValue = match[1];
    let color = '#0030ff';

    if (colorValue.includes('.')) {
      // Dual-color format: color0030ff.00ff83ff
      const parts = colorValue.split('.');
      if (parts[0].startsWith('color')) {
        color = '#' + parts[0].replace('color', '');
      } else {
        color = parts[0];
      }
    } else {
      // Single-color format
      if (colorValue.startsWith('color')) {
        color = '#' + colorValue.replace('color', '');
      } else {
        color = colorValue;
      }
    }

    // Override color for ang-huling-el-bimbo-play: change 0030ff to 00ff83
    if ((movieId === 'ang-huling-el-bimbo-play' || movieId === 'ang-huling-el-bimbo-play-xray') && color === '#0030ff') {
      color = '#00ff83';
    }

    // For dual-color, we could potentially render the unsung text in the second color
    // but the current implementation treats the entire match[2] as highlighted.
    match[2].split('\n').forEach((line, idx, arr) => {
      result.push(<span key={`karaoke-${match!.index}-${idx}`} style={{ color }}>{line}</span>);
      if (idx < arr.length - 1) result.push(<br key={`karaoke-br-${match!.index}-${idx}`} />);
    });

    lastIndex = match.index + match[0].length;
  }

  // Add any remaining text after the last karaoke tag (preserving line breaks)
  if (lastIndex < text.length) {
    const afterText = text.slice(lastIndex);
    afterText.split('\n').forEach((line, idx, arr) => {
      result.push(<span key={`after-${lastIndex}-${idx}`} style={{ color: 'white' }}>{line}</span>);
      if (idx < arr.length - 1) result.push(<br key={`after-br-${lastIndex}-${idx}`} />);
    });
  }

  return <>{result}</>;
};



interface VidrockPlayerProps {
  movie: Movie;
  onBack: () => void;
  locationState: any;
}

function VidrockPlayer({ movie, onBack, locationState }: VidrockPlayerProps) {
  const tmdbId = movie.id.replace('tmdb-', '');
  const [activeProfileId, setActiveProfileId] = useState<string | null>(null);
  const [showControls, setShowControls] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [isIframeLoading, setIsIframeLoading] = useState(true);
  const controlsTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Fetch active profile id
  useEffect(() => {
    try {
      const stored = localStorage.getItem('activeProfile');
      if (stored) {
        const profile = JSON.parse(stored);
        setActiveProfileId(profile.id);
      }
    } catch (e) {}
  }, []);

  const [currentSeason, setCurrentSeason] = useState<number>(() => {
    if (locationState?.seasonNumber) return Number(locationState.seasonNumber);
    try {
      const rawRock = localStorage.getItem('vidRockProgress');
      if (rawRock) {
        const list = JSON.parse(rawRock);
        if (Array.isArray(list)) {
          const entry = list.find(item => String(item.id) === String(tmdbId));
          if (entry?.last_season_watched) return Number(entry.last_season_watched);
        }
      }
    } catch (e) {}
    try {
      const raw = localStorage.getItem('vidLinkProgress');
      if (raw) {
        const vp = JSON.parse(raw);
        const entry = vp[tmdbId];
        if (entry?.last_season_watched) return Number(entry.last_season_watched);
      }
    } catch (e) {}
    return 1;
  });

  const [currentEpisode, setCurrentEpisode] = useState<number>(() => {
    if (locationState?.episodeNumber) return Number(locationState.episodeNumber);
    try {
      const rawRock = localStorage.getItem('vidRockProgress');
      if (rawRock) {
        const list = JSON.parse(rawRock);
        if (Array.isArray(list)) {
          const entry = list.find(item => String(item.id) === String(tmdbId));
          if (entry?.last_episode_watched) return Number(entry.last_episode_watched);
        }
      }
    } catch (e) {}
    try {
      const raw = localStorage.getItem('vidLinkProgress');
      if (raw) {
        const vp = JSON.parse(raw);
        const entry = vp[tmdbId];
        if (entry?.last_episode_watched) return Number(entry.last_episode_watched);
      }
    } catch (e) {}
    return 1;
  });

  // Automatically update local storage and Supabase watch progress when season/episode changes
  useEffect(() => {
    if (!tmdbId) return;

    // Save to localStorage
    try {
      const raw = localStorage.getItem('vidLinkProgress');
      const vp = raw ? JSON.parse(raw) : {};
      vp[tmdbId] = {
        ...vp[tmdbId],
        last_season_watched: currentSeason,
        last_episode_watched: currentEpisode
      };
      localStorage.setItem('vidLinkProgress', JSON.stringify(vp));
    } catch (e) {}

    // Save progress to Supabase
    if (activeProfileId && movie.id) {
      updateWatchProgress(activeProfileId, movie.id, 300000, 1000000); // 30% progress to register Continue Watching
    }
  }, [currentSeason, currentEpisode, activeProfileId, movie.id, tmdbId]);

  // Listen to messages from vidrock.net / vidlink.pro iframe to track exact watch progress and episode transitions
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== 'https://vidrock.net' && event.origin !== 'https://vidlink.pro') return;

      if (event.data?.type === 'MEDIA_DATA') {
        const mediaDataArray = event.data.data;
        // 1. Store the exact mediaData array as requested by the API
        localStorage.setItem('vidRockProgress', JSON.stringify(mediaDataArray));

        // 2. Parse and find progress for the current title
        if (Array.isArray(mediaDataArray)) {
          const currentItem = mediaDataArray.find(item => String(item.id) === String(tmdbId));
          if (currentItem) {
            let watchedSeconds = 0;
            let durationSeconds = 0;

            if (currentItem.type === 'tv') {
              const lastS = currentItem.last_season_watched ? Number(currentItem.last_season_watched) : currentSeason;
              const lastEp = currentItem.last_episode_watched ? Number(currentItem.last_episode_watched) : currentEpisode;

              // Synchronize React states in real-time
              if (lastS !== currentSeason) setCurrentSeason(lastS);
              if (lastEp !== currentEpisode) setCurrentEpisode(lastEp);

              // Update compatible 'vidLinkProgress' key
              try {
                const rawLink = localStorage.getItem('vidLinkProgress');
                const vpLink = rawLink ? JSON.parse(rawLink) : {};
                vpLink[tmdbId] = {
                  ...vpLink[tmdbId],
                  last_season_watched: lastS,
                  last_episode_watched: lastEp
                };
                localStorage.setItem('vidLinkProgress', JSON.stringify(vpLink));
              } catch (e) {}

              // Extract progress for active episode
              if (currentItem.show_progress) {
                const activeKey = `s${lastS}e${lastEp}`;
                const epProg = currentItem.show_progress[activeKey];
                if (epProg?.progress) {
                  watchedSeconds = epProg.progress.watched;
                  durationSeconds = epProg.progress.duration;
                }
              }
            } else {
              // Movie progress
              if (currentItem.progress) {
                watchedSeconds = currentItem.progress.watched;
                durationSeconds = currentItem.progress.duration;
              }
            }

            // Sync progress to Supabase
            const progressMs = Math.round(watchedSeconds * 1000);
            const durationMs = Math.round(durationSeconds * 1000);
            if (activeProfileId && movie.id && durationMs > 0) {
              updateWatchProgress(activeProfileId, movie.id, progressMs, durationMs);
            }
          }
        }
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
    };
  }, [tmdbId, activeProfileId, movie.id, currentSeason, currentEpisode]);

  // Handle auto-hiding of controls
  const resetControlsTimeout = () => {
    setShowControls(true);
    if (controlsTimeoutRef.current) {
      clearTimeout(controlsTimeoutRef.current);
    }
    controlsTimeoutRef.current = setTimeout(() => {
      setShowControls(false);
    }, 3000);
  };

  useEffect(() => {
    resetControlsTimeout();
    return () => {
      if (controlsTimeoutRef.current) {
        clearTimeout(controlsTimeoutRef.current);
      }
    };
  }, []);

  const handleMouseMove = () => {
    resetControlsTimeout();
  };

  const handleTouchStart = () => {
    resetControlsTimeout();
  };

  // Formulate iframe source URL
  const iframeSrc = useMemo(() => {
    if (movie.mediaType === 'show') {
      return `https://vidlink.pro/tv/${tmdbId}/${currentSeason}/${currentEpisode}`;
    }
    return `https://vidlink.pro/movie/${tmdbId}`;
  }, [movie.mediaType, tmdbId, currentSeason, currentEpisode]);

  // Find active season and episode titles
  const activeSeasonObj = useMemo(() => {
    return movie.seasons?.find(s => s.seasonNumber === currentSeason);
  }, [movie.seasons, currentSeason]);

  const activeEpisodeObj = useMemo(() => {
    return activeSeasonObj?.episodes.find(e => e.episodeNumber === currentEpisode);
  }, [activeSeasonObj, currentEpisode]);

  const episodeTitle = activeEpisodeObj?.title || `Episode ${currentEpisode}`;

  const handleEpisodeChange = (sNum: number, eNum: number) => {
    setIsIframeLoading(true);
    setCurrentSeason(sNum);
    setCurrentEpisode(eNum);
    setDrawerOpen(false);
  };

  return (
    <div
      className={`vidrock-container ${!showControls ? 'hide-controls' : ''} ${drawerOpen ? 'drawer-open' : ''}`}
      onMouseMove={handleMouseMove}
      onTouchStart={handleTouchStart}
    >
      {/* Loading Overlay */}
      {isIframeLoading && (
        <div className="vidrock-loading-overlay">
          <div className="vidrock-loading-spinner" />
          <div className="vidrock-loading-text">Buffering Stream...</div>
        </div>
      )}

      {/* Top Controls Overlay */}
      <div className="vidrock-top-bar">
        <button className="vidrock-glass-btn" onClick={onBack} title="Go Back">
          <ArrowLeft size={24} />
        </button>

        <div className="vidrock-title-info">
          <span className="vidrock-title-main">{movie.title}</span>
          {movie.mediaType === 'show' && (
            <span className="vidrock-title-episode">
              Season {currentSeason}, Episode {currentEpisode} — "{episodeTitle}"
            </span>
          )}
        </div>

        {movie.mediaType === 'show' && movie.seasons && movie.seasons.length > 0 ? (
          <button
            className="vidrock-glass-btn vidrock-glass-btn-rect"
            onClick={() => setDrawerOpen(true)}
          >
            <List size={20} />
            <span>Episodes</span>
          </button>
        ) : (
          <div style={{ width: 48 }} /> // Spacer to balance layout
        )}
      </div>

      {/* Episodes Selection Sidebar Drawer */}
      <div className={`vidrock-episodes-drawer ${drawerOpen ? 'open' : ''}`}>
        <div className="vidrock-drawer-header">
          <h3 className="vidrock-drawer-title">Select Episode</h3>
          <button className="vidrock-drawer-close" onClick={() => setDrawerOpen(false)}>
            <X size={20} />
          </button>
        </div>

        <div className="vidrock-drawer-content">
          {movie.seasons && movie.seasons.length > 1 && (
            <div className="vidrock-season-select-wrapper">
              <label className="vidrock-season-label">Season</label>
              <select
                className="vidrock-season-select"
                value={currentSeason}
                onChange={(e) => {
                  const sNum = Number(e.target.value);
                  const seasonObj = movie.seasons?.find(s => s.seasonNumber === sNum);
                  const firstEp = seasonObj?.episodes[0]?.episodeNumber || 1;
                  setCurrentSeason(sNum);
                  setCurrentEpisode(firstEp);
                }}
              >
                {movie.seasons.map((s) => (
                  <option key={s.id} value={s.seasonNumber}>
                    Season {s.seasonNumber}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="vidrock-episodes-list">
            {activeSeasonObj?.episodes.map((ep) => (
              <button
                key={ep.id}
                className={`vidrock-ep-card ${ep.episodeNumber === currentEpisode ? 'active' : ''}`}
                onClick={() => handleEpisodeChange(currentSeason, ep.episodeNumber)}
              >
                <div className="vidrock-ep-card-top">
                  <span className="vidrock-ep-num">Episode {ep.episodeNumber}</span>
                  <span className="vidrock-ep-duration">{ep.duration}</span>
                </div>
                <span className="vidrock-ep-title">{ep.title}</span>
                {ep.description && <p className="vidrock-ep-desc">{ep.description}</p>}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Drawer Backdrop Overlay */}
      <div
        className={`vidrock-drawer-backdrop ${drawerOpen ? 'show' : ''}`}
        onClick={() => setDrawerOpen(false)}
      />

      {/* Iframe Stage */}
      <div className="vidrock-iframe-container">
        <iframe
          key={iframeSrc} // Triggers iframe reload on change
          src={iframeSrc}
          className="vidrock-iframe"
          allowFullScreen
          allow="autoplay; fullscreen"
          sandbox="allow-scripts allow-same-origin allow-forms"
          onLoad={() => setIsIframeLoading(false)}
        />
      </div>
    </div>
  );
}

interface VideoPlayerProps {
  variant?: 'default' | 'xray';
}

export default function VideoPlayer({ variant = 'default' }: VideoPlayerProps) {
  const navigate = useNavigate();
  const { id } = useParams();
  const location = useLocation();

  // --- Stateless Clip Sharing ---
  const [sharedClip, setSharedClip] = useState<{ start: number; end: number } | null>(null);
  const [showSharedBanner, setShowSharedBanner] = useState(false);
  const [copyLinkDone, setCopyLinkDone] = useState(false);
  const pendingClipSeekRef = useRef<number | null>(null);
  const hasAppliedClipSeekRef = useRef(false);
  const [isSavingClip, setIsSavingClip] = useState(false);

  // Generate a random short alphanumeric ID for the clip
  const generateClipId = () =>
    Math.random().toString(36).slice(2, 8).toUpperCase();

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const clipParam = params.get('clip');
    if (clipParam) {
      try {
        const decoded = atob(clipParam);
        const [s, e] = decoded.split('-').map(Number);
        if (!isNaN(s) && !isNaN(e) && e > s) {
          setSharedClip({ start: s, end: e });
          setClipStart(s);
          setClipEnd(e);
          setShowSharedBanner(true);
          // Store the seek target — we'll apply it once the video is ready
          pendingClipSeekRef.current = s;
          hasAppliedClipSeekRef.current = false;
        }
      } catch { /* bad param, ignore */ }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.search]);


  const handleCopyLink = async () => {
    setIsSavingClip(true);
    const clipId = generateClipId();
    // `id` comes from useParams — always available, no ordering issue
    const movieSlug = id ?? 'unknown';
    const rawStart = Number.isFinite(clipStart) ? clipStart : clipLocalRef.current.start;
    const rawEnd = Number.isFinite(clipEnd) ? clipEnd : clipLocalRef.current.end;
    const safeStart = Math.max(0, Math.round(rawStart));
    const safeEnd = Math.max(safeStart + 1, Math.round(rawEnd));
    const { error } = await supabase.from('clips').insert({
      id: clipId,
      movie_id: movieSlug,
      profile_id: activeProfileId,
      start_time: safeStart,
      end_time: safeEnd,
    });
    setIsSavingClip(false);
    if (error) {
      console.error('Failed to save clip:', error);
      // Fallback to stateless link if DB fails
      const encoded = btoa(`${safeStart}-${safeEnd}`);
      const fallback = `${window.location.origin}/watch/${movieSlug}?clip=${encoded}`;
      try { await navigator.clipboard.writeText(fallback); } catch { prompt('Copy this link:', fallback); }
      setCopyLinkDone(true);
      setTimeout(() => setCopyLinkDone(false), 2500);
      return;
    }
    const link = `${window.location.origin}/${movieSlug}/clip/${clipId}`;
    try {
      await navigator.clipboard.writeText(link);
    } catch {
      prompt('Copy this link:', link);
    }
    setCopyLinkDone(true);
    setTimeout(() => setCopyLinkDone(false), 2500);
  };

  const videoRef = useRef<HTMLVideoElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const sliderRef = useRef<HTMLInputElement>(null);
  const togglePiPRef = useRef<() => Promise<void>>(async () => {});

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [showSubtitlesMenu, setShowSubtitlesMenu] = useState(false);
  const [showSpeedMenu, setShowSpeedMenu] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [, setVideoError] = useState<string | null>(null);
  const [activeSubtitle, setActiveSubtitle] = useState<number>(0);
  const [audioTracks, setAudioTracks] = useState<any[]>([]);
  const [activeAudioTrack, setActiveAudioTrack] = useState<number>(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isBrandingExiting, setIsBrandingExiting] = useState(false);
  const [shouldRenderBranding, setShouldRenderBranding] = useState(false);

  const [isNativePlayer, setIsNativePlayer] = useState(false);
  const [parsedSubtitles, setParsedSubtitles] = useState<Record<string, ParsedCue[]>>({});
  const [showRating, setShowRating] = useState(false);
  const [ratingRemainingTime, setRatingRemainingTime] = useState(0);
  const [activeIndicator, setActiveIndicator] = useState<{ type: 'play' | 'pause' | 'forward' | 'backward'; key: number } | null>(null);
  const [ambientColor, setAmbientColor] = useState('rgba(0,0,0,0.9)');
  const [showRecommendation, setShowRecommendation] = useState(false);
  const [dismissedRecommendation, setDismissedRecommendation] = useState(false);
  const [isExpandingTrailer, setIsExpandingTrailer] = useState(false);
  const [activeTrailerIndex, setActiveTrailerIndex] = useState(0);
  const [isBannerSwitching, setIsBannerSwitching] = useState(false);
  const [nextCountdown, setNextCountdown] = useState(10);
  const [trailerCues, setTrailerCues] = useState<ParsedCue[]>([]);
  const [currentTrailerSubtitle, setCurrentTrailerSubtitle] = useState<string>('');
  const [isTrailerVideoVisible, setIsTrailerVideoVisible] = useState(false);
  const [isTrailerActuallyPlaying, setIsTrailerActuallyPlaying] = useState(false);
  const [is2xPressing, setIs2xPressing] = useState(false);
  const [previewTime, setPreviewTime] = useState(0);
  const [previewPos, setPreviewPos] = useState(0);

  // Synced Lyrics state for Ang Huling El Bimbo Play (Minsan & Tindahan ni Aling Nena)
  const [showSyncedLyrics, setShowSyncedLyrics] = useState(false);
  const [lyricsPopupMode, setLyricsPopupMode] = useState<'corner' | 'center'>('corner');
  const [lyricsDragPos, setLyricsDragPos] = useState<{ x: number; y: number } | null>(null);
  const isLyricsDraggingRef = useRef(false);
  const lyricsDragStartRef = useRef({ mouseX: 0, mouseY: 0, elemX: 0, elemY: 0, popupW: 440, popupH: 520, lastX: 0, lastY: 0 });
  const lyricsPopupRef = useRef<HTMLDivElement>(null);
  const videoAmLyricsRef = useRef<any>(null);
  const currentSongIdRef = useRef<'minsan' | 'tindahan'>('minsan');
  const poppedSongsRef = useRef<Set<string>>(new Set());
  const dismissedSongsRef = useRef<Set<string>>(new Set());
  const minsanTTML = useMemo(() => convertElrcToTTML(minsanLyrics), []);
  const tindahanTTML = useMemo(() => convertElrcToTTML(tindahanLyrics), []);

  interface LyricSongTrack {
    id: 'minsan' | 'tindahan';
    title: string;
    artist: string;
    thumb: string;
    fallbackThumb: string;
    offset: number;
    startTime: number;
    endTime: number;
    ttml: string;
  }

  const getActiveSongTrack = (time: number, isMinsanClip = false, isTindahanClip = false): LyricSongTrack | null => {
    if (isMinsanClip) {
      if (time >= 0 && time <= 298.0) {
        return {
          id: 'minsan',
          title: 'Minsan',
          artist: 'Eraserheads • Ang Huling El Bimbo',
          thumb: '/images/clips/square/Minsan.webp',
          fallbackThumb: '/images/el-bimbo.webp',
          offset: 0,
          startTime: 0,
          endTime: 298.0,
          ttml: minsanTTML,
        };
      }
      return null;
    }
    if (isTindahanClip) {
      if (time >= 0 && time <= 190.0) {
        return {
          id: 'tindahan',
          title: 'Tindahan ni Aling Nena',
          artist: 'Eraserheads • Ang Huling El Bimbo',
          thumb: '/images/clips/square/Tindahan.webp',
          fallbackThumb: '/images/tindahan.webp',
          offset: 0,
          startTime: 0,
          endTime: 190.0,
          ttml: tindahanTTML,
        };
      }
      return null;
    }

    // Full theatrical musical "Ang Huling El Bimbo Play":
    // Song 1: Minsan (starts at 50.0s, finishes at 350.0s, offset 51.03s)
    if (time >= 50.0 && time <= 350.0) {
      return {
        id: 'minsan',
        title: 'Minsan',
        artist: 'Eraserheads • Ang Huling El Bimbo',
        thumb: '/images/clips/square/Minsan.webp',
        fallbackThumb: '/images/el-bimbo.webp',
        offset: 51.03,
        startTime: 50.0,
        endTime: 350.0,
        ttml: minsanTTML,
      };
    }

    // Song 2: Tindahan ni Aling Nena (starts at 356.0s, finishes at 548.0s, offset 356.52s)
    if (time >= 356.0 && time <= 548.0) {
      return {
        id: 'tindahan',
        title: 'Tindahan ni Aling Nena',
        artist: 'Eraserheads • Ang Huling El Bimbo',
        thumb: '/images/clips/square/Tindahan.webp',
        fallbackThumb: '/images/tindahan.webp',
        offset: 356.52,
        startTime: 356.0,
        endTime: 548.0,
        ttml: tindahanTTML,
      };
    }

    // No music is currently playing
    return null;
  };

  const toggleSyncedLyrics = () => {
    setShowSyncedLyrics(prev => {
      const next = !prev;
      const vTime = videoRef.current?.currentTime ?? currentTime;
      const activeTrack = getActiveSongTrack(vTime, id === 'minsan', id === 'tindahan-ni-aling-nena');
      if (!next && activeTrack) {
        dismissedSongsRef.current.add(activeTrack.id);
      } else if (activeTrack) {
        dismissedSongsRef.current.delete(activeTrack.id);
      }
      return next;
    });
  };

  // Mobile pull-down-to-dismiss gesture state (direct DOM manipulation for butter-smooth 60fps/120fps)
  const touchStartYRef = useRef(0);
  const mobilePullYRef = useRef(0);
  const [mobilePullY, setMobilePullY] = useState(0);

  const handleHeaderTouchStart = (e: React.TouchEvent) => {
    touchStartYRef.current = e.touches[0].clientY;
    mobilePullYRef.current = 0;
  };

  const handleHeaderTouchMove = (e: React.TouchEvent) => {
    const deltaY = e.touches[0].clientY - touchStartYRef.current;
    if (deltaY > 0) {
      mobilePullYRef.current = deltaY;
      if (lyricsPopupRef.current) {
        lyricsPopupRef.current.style.transform = `translate3d(0, ${deltaY}px, 0)`;
        lyricsPopupRef.current.style.opacity = `${Math.max(0.3, 1 - deltaY / 250)}`;
        lyricsPopupRef.current.style.transition = 'none';
      }
    }
  };

  const handleHeaderTouchEnd = () => {
    const finalDeltaY = mobilePullYRef.current;
    if (finalDeltaY > 75) {
      setShowSyncedLyrics(false);
      const vTime = videoRef.current?.currentTime ?? currentTime;
      const activeTrack = getActiveSongTrack(vTime, id === 'minsan', id === 'tindahan-ni-aling-nena');
      if (activeTrack) {
        dismissedSongsRef.current.add(activeTrack.id);
      }
    } else if (lyricsPopupRef.current) {
      lyricsPopupRef.current.style.transform = '';
      lyricsPopupRef.current.style.opacity = '';
      lyricsPopupRef.current.style.transition = '';
    }
    mobilePullYRef.current = 0;
    setMobilePullY(0);
  };

  const handleLyricsHeaderMouseDown = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    if (window.innerWidth <= 768) return; // Disable drag on mobile
    e.preventDefault();
    isLyricsDraggingRef.current = true;
    const rect = lyricsPopupRef.current?.getBoundingClientRect();
    if (rect) {
      const pW = rect.width || 440;
      const pH = rect.height || 520;
      lyricsDragStartRef.current = {
        mouseX: e.clientX,
        mouseY: e.clientY,
        elemX: rect.left,
        elemY: rect.top,
        popupW: pW,
        popupH: pH,
        lastX: rect.left,
        lastY: rect.top
      };
      if (lyricsPopupRef.current) {
        lyricsPopupRef.current.classList.add('is-dragged');
      }
    }
  };

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isLyricsDraggingRef.current) return;
      const { mouseX, mouseY, elemX, elemY, popupW, popupH } = lyricsDragStartRef.current;
      const deltaX = e.clientX - mouseX;
      const deltaY = e.clientY - mouseY;
      const newX = Math.max(12, Math.min(window.innerWidth - popupW - 12, elemX + deltaX));
      const newY = Math.max(12, Math.min(window.innerHeight - popupH - 12, elemY + deltaY));
      lyricsDragStartRef.current.lastX = newX;
      lyricsDragStartRef.current.lastY = newY;

      // Update position directly on GPU layer without re-rendering the whole VideoPlayer tree
      if (lyricsPopupRef.current) {
        lyricsPopupRef.current.style.left = `${newX}px`;
        lyricsPopupRef.current.style.top = `${newY}px`;
        lyricsPopupRef.current.style.right = 'auto';
        lyricsPopupRef.current.style.bottom = 'auto';
        lyricsPopupRef.current.style.transform = 'none';
      }
    };

    const handleMouseUp = () => {
      if (isLyricsDraggingRef.current) {
        isLyricsDraggingRef.current = false;
        if (lyricsPopupRef.current) {
          lyricsPopupRef.current.classList.remove('is-dragged');
        }
        setLyricsDragPos({
          x: lyricsDragStartRef.current.lastX,
          y: lyricsDragStartRef.current.lastY
        });
      }
    };

    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, []);
  const [showPreview, setShowPreview] = useState(false);
  const [hoverLinePos, setHoverLinePos] = useState(0);
  const [isMobileWindow, setIsMobileWindow] = useState(window.innerWidth <= 896);
  const [isPortrait, setIsPortrait] = useState(window.innerHeight > window.innerWidth);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const isScrubbingRef = useRef(false);
  const [hasStartedPlaying, setHasStartedPlaying] = useState(false);
  const [isClippingMode, setIsClippingMode] = useState(false);
  const [showShareMoment, setShowShareMoment] = useState(false);
  const [clipStart, setClipStart] = useState(0);
  const [clipEnd, setClipEnd] = useState(0);
  const clipActiveHandleRef = useRef<'start' | 'end' | null>(null);
  const clipTrackRef = useRef<HTMLDivElement>(null);
  const clipScrollContainerRef = useRef<HTMLDivElement>(null);
  const clipSeekDebounceRef = useRef<number | null>(null);

  const clipStartUIRef = useRef<HTMLSpanElement>(null);
  const clipEndUIRef = useRef<HTMLSpanElement>(null);
  const clipDurationUIRef = useRef<HTMLDivElement>(null);
  const clipProgressUIRef = useRef<HTMLDivElement>(null);
  const clipStartHandleUIRef = useRef<HTMLDivElement>(null);
  const clipEndHandleUIRef = useRef<HTMLDivElement>(null);
  const [isXRayExpanded, setIsXRayExpanded] = useState(true);
  const clipLocalRef = useRef<{ start: number, end: number }>({ start: 0, end: 0 });

  const [activeSource, setActiveSource] = useState('');
  const [isUsingOfflineSource, setIsUsingOfflineSource] = useState(false);
  const [activeProfileId, setActiveProfileId] = useState<string | null>(null);
  const [isPiP, setIsPiP] = useState(false);



  const latestTimeRef = useRef(0);
  const latestDurationRef = useRef(0);

  const handleClipTrigger = () => {
    setIsClippingMode(true);
    const start = currentTime;
    const end = Math.min(duration || 0, currentTime + 30);
    setClipStart(start);
    setClipEnd(end);
    clipLocalRef.current = { start, end };
    if (videoRef.current) {
      videoRef.current.currentTime = start;
      if (!isPlaying) togglePlay();
    }
  };



  const handleClipTouchMove = (e: React.TouchEvent | React.MouseEvent) => {
    if (!clipActiveHandleRef.current || !clipTrackRef.current || !duration) return;
    const clientX = 'touches' in e ? e.touches[0].clientX : (e as React.MouseEvent).clientX;
    const rect = clipTrackRef.current.getBoundingClientRect();
    let percent = (clientX - rect.left) / rect.width;
    percent = Math.max(0, Math.min(1, percent));

    const newTime = percent * duration;
    const formatTimeLocal = (time: number) => {
      const clamped = Math.max(0, time);
      const minutes = Math.floor(clamped / 60);
      const seconds = Math.floor(clamped % 60);
      return `${minutes}:${seconds < 10 ? '0' : ''}${seconds}`;
    };

    if (clipActiveHandleRef.current === 'start') {
      if (newTime >= clipLocalRef.current.end - 2) return;
      clipLocalRef.current.start = newTime;

      if (clipStartHandleUIRef.current) clipStartHandleUIRef.current.style.left = `${(newTime / duration) * 100}%`;
      if (clipProgressUIRef.current) clipProgressUIRef.current.style.left = `${(newTime / duration) * 100}%`;
      if (clipStartUIRef.current) clipStartUIRef.current.textContent = formatTimeLocal(newTime).replace(/^00:/, '');
      if (clipDurationUIRef.current) clipDurationUIRef.current.textContent = formatTimeLocal(clipLocalRef.current.end - newTime).replace(/^00:/, '');

      if (videoRef.current) {
        if (clipSeekDebounceRef.current) window.clearTimeout(clipSeekDebounceRef.current);
        clipSeekDebounceRef.current = window.setTimeout(() => {
          if (videoRef.current) videoRef.current.currentTime = newTime;
        }, 80);
      }
    } else {
      if (newTime <= clipLocalRef.current.start + 2) return;
      clipLocalRef.current.end = newTime;

      if (clipEndHandleUIRef.current) clipEndHandleUIRef.current.style.left = `${(newTime / duration) * 100}%`;
      if (clipProgressUIRef.current) clipProgressUIRef.current.style.right = `${100 - (newTime / duration) * 100}%`;
      if (clipEndUIRef.current) clipEndUIRef.current.textContent = formatTimeLocal(newTime).replace(/^00:/, '');
      if (clipDurationUIRef.current) clipDurationUIRef.current.textContent = formatTimeLocal(newTime - clipLocalRef.current.start).replace(/^00:/, '');

      if (videoRef.current) {
        if (clipSeekDebounceRef.current) window.clearTimeout(clipSeekDebounceRef.current);
        clipSeekDebounceRef.current = window.setTimeout(() => {
          if (videoRef.current) videoRef.current.currentTime = newTime;
        }, 80);
      }
    }
  };

  const handleClipTouchEnd = () => {
    clipActiveHandleRef.current = null;
    setClipStart(clipLocalRef.current.start);
    setClipEnd(clipLocalRef.current.end);
  };

  useEffect(() => {
    if ((isClippingMode || sharedClip) && videoRef.current && currentTime >= clipEnd) {
      videoRef.current.currentTime = clipStart;
      videoRef.current.play().catch(() => { });
    }
  }, [currentTime, isClippingMode, sharedClip, clipEnd, clipStart]);

  useEffect(() => {
    const handleResize = () => {
      setIsMobileWindow(window.innerWidth <= 896);
      setIsPortrait(window.innerHeight > window.innerWidth);
    };
    window.addEventListener('resize', handleResize);

    const stored = localStorage.getItem('activeProfile');
    if (stored) {
      const parsed = JSON.parse(stored);
      setActiveProfileId(parsed.id);
    }

    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    if (isPlaying && !hasStartedPlaying) {
      setHasStartedPlaying(true);
    }
  }, [isPlaying, hasStartedPlaying]);


  // Unified Trailer Playback Logic (Handles Expansion & Mobile Swapping)
  useEffect(() => {
    if (isExpandingTrailer) {
      // Reset visibility states before starting
      setIsTrailerVideoVisible(false);
      setIsTrailerActuallyPlaying(false);

      if (isMobileWindow) {
        // Mobile: wait 2 seconds for the banner expansion animation to finish
        const timer = setTimeout(() => {
          setIsTrailerVideoVisible(true);
          if (trailerVideoRef.current) {
            trailerVideoRef.current.play().catch(err => {
              console.error("Trailer play failed on mobile:", err);
            });
          }
        }, 2000);
        return () => clearTimeout(timer);
      } else {
        // Desktop: immediate playback with a tiny 50ms delay for CSS to catch up
        const timer = setTimeout(() => {
          setIsTrailerVideoVisible(true);
          if (trailerVideoRef.current) {
            trailerVideoRef.current.play().catch(err => {
              console.error("Trailer play failed on desktop:", err);
            });
          }
        }, 50);
        return () => clearTimeout(timer);
      }
    } else {
      // Cleanup when trailer is closed
      setIsTrailerVideoVisible(false);
      setIsTrailerActuallyPlaying(false);
    }
  }, [isExpandingTrailer, isMobileWindow, activeTrailerIndex]);
  const hideControlsTimeoutRef = useRef<number | null>(null);
  const hasShownRatingRef = useRef<boolean>(false);
  const hlsManagedRef = useRef<boolean>(false);
  const hlsRef = useRef<Hls | null>(null);
  const playPendingRef = useRef<boolean>(false);
  const indicatorTimerRef = useRef<number | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const trailerVideoRef = useRef<HTMLVideoElement>(null);
  const previewVideoRef = useRef<HTMLVideoElement>(null);
  const lastTapRef = useRef<{ time: number; x: number } | null>(null);
  const lastTriggeredRatingRef = useRef<number | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const isLongPressActiveRef = useRef(false);
  const hlsPreviewRef = useRef<Hls | null>(null);
  const seekDebounceRef = useRef<number | null>(null);
  const hasCenteredClipRef = useRef(false);

  const EL_BIMBO_RATING_TIMESTAMPS = [1025, 1104, 1154, 1779, 2144, 2182];

  const triggerRating = () => {
    setRatingRemainingTime(7000);
    setShowRating(true);
  };


  const triggerIndicator = (type: 'play' | 'pause' | 'forward' | 'backward') => {
    if (indicatorTimerRef.current) clearTimeout(indicatorTimerRef.current);
    setActiveIndicator({ type, key: Math.random() });
    indicatorTimerRef.current = window.setTimeout(() => {
      setActiveIndicator(null);
    }, 700);
  };

  // Mock Data fallback
  const allMovies = [...featuredMovies, afterHours, makingOfLegacy];
  const baseMovieFromId = useMemo(() => {
    return allMovies.find(m => m.id === id || (id && m.title.toLowerCase().includes(id))) || null;
  }, [id]);

  const [dbMovie, setDbMovie] = useState<Movie | null>(null);
  const [isDbMovieLoading, setIsDbMovieLoading] = useState(true);

  useEffect(() => {
    if (id) {
      setIsDbMovieLoading(true);
      fetchMovieById(id).then(m => {
        if (m) {
          setDbMovie(m);
        }
        setIsDbMovieLoading(false);
      });
    } else {
      setIsDbMovieLoading(false);
    }
  }, [id]);

  const baseMovie = dbMovie || baseMovieFromId;

  const movie = useMemo(() => {
    if (location.state?.subtitlesUrl) {
      return {
        ...baseMovie,
        subtitles: [
          { label: "Filipino", srclang: "fil", url: location.state.subtitlesUrl }
        ]
      };
    }
    return baseMovie;
  }, [baseMovie, location.state?.subtitlesUrl]);

  const isElBimboPlay = Boolean(
    movie?.id === 'ang-huling-el-bimbo-play' ||
    movie?.id === 'ang-huling-el-bimbo-play-xray' ||
    movie?.id === 'f1' ||
    movie?.id === 'eb1' ||
    movie?.title?.toLowerCase().includes('ang huling el bimbo')
  );

  const isStandaloneMinsan = movie?.id === 'minsan' || id === 'minsan';
  const isStandaloneTindahan = movie?.id === 'tindahan-ni-aling-nena' || id === 'tindahan-ni-aling-nena';
  const hasLyricsSupport = isElBimboPlay || isStandaloneMinsan || isStandaloneTindahan;

  const activeLyricsSongId = useMemo(() => {
    return getActiveSongTrack(currentTime, isStandaloneMinsan, isStandaloneTindahan)?.id ?? null;
  }, [currentTime, isStandaloneMinsan, isStandaloneTindahan]);

  // Current active song if one is playing; null if no song is playing yet or whole song is finished
  const currentSong = useMemo(() => {
    if (!hasLyricsSupport || !activeLyricsSongId) return null;
    return getActiveSongTrack(currentTime, isStandaloneMinsan, isStandaloneTindahan);
  }, [hasLyricsSupport, activeLyricsSongId, isStandaloneMinsan, isStandaloneTindahan]);

  const title = location.state?.episodeTitle || movie?.title || "";

  useEffect(() => {
    if (title) {
      document.title = title;
    }
    return () => {
      document.title = 'Lances+'; // Reset on unmount
    };
  }, [title]);

  const nextMovie = useMemo(() => {
    // Special overrides for curated recommendations
    if (movie?.id === 'minsan') return featuredMovies.find(m => m.id === 'ang-huling-el-bimbo-play') ?? featuredMovies[0];

    const currentIndex = featuredMovies.findIndex(m => m.id === movie?.id);
    if (currentIndex !== -1 && currentIndex < featuredMovies.length - 1) {
      return featuredMovies[currentIndex + 1];
    }
    return featuredMovies[0]; // loop back or fallback
  }, [movie]);

  useEffect(() => {
    if (movie?.subtitles && movie.subtitles.length > 0) {
      let matchedIndex = -1;

      if (activeProfileId) {
        const storedAudioSubStr = localStorage.getItem(`lsfplus_audio_sub_${activeProfileId}`);
        if (storedAudioSubStr) {
          try {
            let preferredLangs: string[] = JSON.parse(storedAudioSubStr);
            // Prioritize non-English languages over English
            preferredLangs = preferredLangs.sort((a, b) => {
              if (a === 'English') return 1;
              if (b === 'English') return -1;
              return 0;
            });
            const langMap: Record<string, string[]> = {
              '中文': ['chinese (simplified)', 'chinese', '中文'],
              '한국어': ['korean', '한국어'],
              '日本語': ['japanese', '日本語'],
              'español': ['spanish', 'español'],
              'français': ['french', 'français'],
              'deutsch': ['german', 'deutsch'],
              'português': ['portuguese', 'português'],
              'italiano': ['italian', 'italiano'],
              'filipino': ['filipino', 'tagalog']
            };

            for (const pref of preferredLangs) {
              const prefLower = pref.toLowerCase();
              const possibleMatches = langMap[prefLower] || [prefLower];

              matchedIndex = movie.subtitles.findIndex(s =>
                possibleMatches.includes(s.label.toLowerCase())
              );

              if (matchedIndex !== -1) break;
            }
          } catch (e) { }
        }
      }

      if (matchedIndex !== -1) {
        setActiveSubtitle(matchedIndex);
      } else {
        const filIndex = movie.subtitles.findIndex(s => s.label.toLowerCase() === 'filipino');
        if (filIndex !== -1) {
          setActiveSubtitle(filIndex);
        } else {
          setActiveSubtitle(0);
        }
      }
    }
  }, [movie, activeProfileId]);

  useEffect(() => {
    if (!isClippingMode) {
      hasCenteredClipRef.current = false;
      return;
    }
    if (isClippingMode && !hasCenteredClipRef.current && clipScrollContainerRef.current && movie?.spriteConfig && duration > 0) {
      hasCenteredClipRef.current = true;
      const totalThumbnails = movie.spriteConfig.cols * movie.spriteConfig.rows;
      const trackWidth = totalThumbnails * (45 * (16 / 9));
      // Scroll to exactly center the start handle
      const percent = clipStart / duration;
      const scrollPos = percent * trackWidth - (window.innerWidth / 2) + 45;
      clipScrollContainerRef.current.scrollLeft = scrollPos;
    }
  }, [isClippingMode, movie?.spriteConfig, duration, clipStart]);

  const nextThreeMovies = useMemo(() => {
    // Special overrides for curated recommendations
    if (movie?.id === 'minsan') {
      // End of Minsan → recommend El Bimbo Play first, then Tindahan, Alapaap
      return [
        featuredMovies.find(m => m.id === 'ang-huling-el-bimbo-play'),
        featuredMovies.find(m => m.id === 'tindahan-ni-aling-nena'),
        featuredMovies.find(m => m.id === 'alapaap-overdrive'),
      ].filter(Boolean) as typeof featuredMovies;
    }

    const currentIndex = featuredMovies.findIndex(m => m.id === movie?.id);
    let list = [];
    if (currentIndex !== -1) {
      for (let i = 1; i <= 3; i++) {
        let nextIndex = (currentIndex + i) % featuredMovies.length;
        list.push(featuredMovies[nextIndex]);
      }
    } else {
      list = [featuredMovies[0], featuredMovies[1], featuredMovies[2]];
    }
    return list;
  }, [movie]);




  const showXRay = variant === 'xray' || !!movie?.xRay;

  useEffect(() => {
    if (ratingRemainingTime <= 0) {
      if (showRating) setShowRating(false);
      return;
    }

    // Pause the rating timer when controls are shown in X-Ray mode
    if (showControls && showXRay) return;

    const interval = setInterval(() => {
      setRatingRemainingTime(prev => Math.max(0, prev - 100));
    }, 100);

    return () => clearInterval(interval);
  }, [ratingRemainingTime, showControls, showXRay, showRating]);

  const [showAllPanel, setShowAllPanel] = useState(false);

  // Calculate dynamically active program for VOD recordings
  const currentProgramTitle = useMemo(() => {
    if (!location.state?.associatedPrograms || !location.state?.recordingStartTimeMs) return null;
    const currentAbsoluteMs = location.state.recordingStartTimeMs + (currentTime * 1000);
    const prog = location.state.associatedPrograms.find((p: any) => currentAbsoluteMs >= p.startMs && currentAbsoluteMs <= p.stopMs);
    return prog?.title;
  }, [location.state, currentTime]);

  // subtitleTimeOffset: VTT cue timestamps start at 0:00 = program start.
  // But currentTime is 0 at recording start, which may be minutes before/after the program.
  // offset = (subtitleProgramStartMs - recordingStartMs) / 1000
  // adjustedTime = currentTime - offset  →  when currentTime reaches the program's start in the VOD,
  // adjustedTime hits 0, matching the VTT's first cue.
  const subtitleTimeOffset = useMemo(() => {
    if (!location.state?.recordingStartTimeMs || !location.state?.subtitleProgramStartMs) return 0;
    return (location.state.subtitleProgramStartMs - location.state.recordingStartTimeMs) / 1000;
  }, [location.state]);

  // Gate: only show subtitles while the currently-active EPG program is the one that
  // owns the subtitle file. Prevents the subtitle from bleeding into other programs.
  const isInSubtitleProgram = useMemo(() => {
    if (!location.state?.recordingStartTimeMs || !location.state?.subtitleProgramStartMs || !location.state?.associatedPrograms) return true;
    // If subtitleProgramStartMs equals recordingStartMs (no schedule match found), always show.
    if (location.state.subtitleProgramStartMs === location.state.recordingStartTimeMs) return true;
    const currentAbsoluteMs = location.state.recordingStartTimeMs + (currentTime * 1000);
    const activeProg = location.state.associatedPrograms.find(
      (p: any) => currentAbsoluteMs >= p.startMs && currentAbsoluteMs <= p.stopMs
    );
    if (!activeProg) return false;
    return activeProg.startMs === location.state.subtitleProgramStartMs;
  }, [location.state, currentTime]);

  // Use movie.videoUrl if available, otherwise fallback to empty string
  const videoSrc = useMemo(() => {
    return movie?.videoUrl || '';
  }, [movie]);

  useEffect(() => {
    // Reset hasStartedPlaying so the poster banner shows until the new video starts playing
    setHasStartedPlaying(false);

    // PRIORITY 1: Check if we were passed a direct offline blob URL or a dynamic video URL (for episodes)
    if (location.state?.offlineUrl) {
      console.log('[Player] Playing from provided offline blob URL');
      setActiveSource(location.state.offlineUrl);
      setIsUsingOfflineSource(true);
      return;
    }

    if (location.state?.videoUrl && !location.state.videoUrl.includes('vidlink.pro')) {
      console.log('[Player] Playing from provided dynamic video URL:', location.state.videoUrl);
      setActiveSource(location.state.videoUrl);
      setIsUsingOfflineSource(false);
      return;
    }

    // PRIORITY 2: Check offline cache (if navigator is offline or download exists)
    if (id) {
      const offlineUrl = getOfflinePlaybackUrl(id);
      if (offlineUrl && (isMovieOffline(id) || !navigator.onLine)) {
        console.log('[Player] Playing from HLS offline cache:', offlineUrl);
        setActiveSource(offlineUrl);
        setIsUsingOfflineSource(true);
        return;
      }
    }

    // PRIORITY 3: Use standard network source
    setActiveSource(videoSrc);
    setIsUsingOfflineSource(false);

    return () => {
      // Clean up blob URLs to prevent memory leaks
      if (activeSource.startsWith('blob:')) {
        URL.revokeObjectURL(activeSource);
      }
    };
  }, [videoSrc, movie, location.state, id]);

  useEffect(() => {
    if (!activeProfileId || !id) return;

    // Load initial progress
    getWatchProgress(activeProfileId).then(data => {
      const existing = data.find(p => p.movie_id === id);
      if (existing && videoRef.current) {
        // If progress is > 95%, maybe just start over? 
        // For now, always seek.
        videoRef.current.currentTime = existing.progress_ms / 1000;
        setCurrentTime(existing.progress_ms / 1000);
      }
    });
  }, [activeProfileId, id]);

  // For past stream episodes each has a unique UUID (episodeId) passed via location.state.
  // Using it as the watch-progress key prevents all episodes sharing the 'after-hours' slot.
  const progressKey = (location.state?.episodeId as string | undefined) || id;

  const saveProgress = async () => {
    if (activeProfileId && progressKey && latestDurationRef.current > 0) {
      const time = latestTimeRef.current;
      const duration = latestDurationRef.current;

      // Sync "Mark as Done" with the same logic used for recommendation triggers
      let isAtCredits = false;
      if (movie?.endCreditsTime !== undefined && movie.endCreditsTime > 0) {
        isAtCredits = time >= movie.endCreditsTime;
      } else if (movie?.id === 'ang-huling-el-bimbo-play' || movie?.id === 'ang-huling-el-bimbo-play-xray' || movie?.id === 'f1' || movie?.id === 'eb1') {
        isAtCredits = time >= 2910;
      } else if (duration > 0 && (duration - time) <= 15) {
        // Default: 15 seconds before the end
        isAtCredits = true;
      }

      // If reached end credits / recommendation timestamp, delete progress and add to recently watched
      if (isAtCredits) {
        try {
          await deleteWatchProgress(activeProfileId, progressKey);
          await addToRecentlyWatched(activeProfileId, progressKey, location.state?.episodeTitle || "");
        } catch (e) {
          console.error('Failed to update watch history', e);
        }
        return;
      }

      try {
        await updateWatchProgress(
          activeProfileId,
          progressKey,
          Math.floor(time * 1000),
          Math.floor(duration * 1000)
        );
      } catch (e) {
        console.error('Final progress save failed', e);
      }
    }
  };

  useEffect(() => {
    // periodic save
    const interval = setInterval(() => {
      if (videoRef.current && isPlaying && !isScrubbing && duration > 0) {
        saveProgress();
      }
    }, 5000);

    const handleBeforeUnload = () => {
      saveProgress();
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      clearInterval(interval);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      saveProgress(); // Save when navigating away via React Router
    };
  }, [activeProfileId, id, isPlaying, isScrubbing, duration]);

  // Update refs whenever time/duration changes
  useEffect(() => {
    latestTimeRef.current = currentTime;
    latestDurationRef.current = duration;
  }, [currentTime, duration]);

  const resetControlsTimer = () => {
    if (hideControlsTimeoutRef.current) {
      clearTimeout(hideControlsTimeoutRef.current);
    }

    if (isScrubbingRef.current) return;

    if (!showControls) {
      setShowControls(true);
    }

    hideControlsTimeoutRef.current = window.setTimeout(() => {
      if (isPlaying && !isScrubbingRef.current) {
        setShowControls(false);
        setShowSubtitlesMenu(false);
        setShowSpeedMenu(false);
      }
    }, 3000);
  };

  // Branding Visibility Logic (Exit Animation)
  const brandingCondition = !isPlaying && !isLoading && showControls && !showRecommendation && !isExpandingTrailer && !isMobileWindow;

  useEffect(() => {
    if (brandingCondition) {
      setShouldRenderBranding(true);
      setIsBrandingExiting(false);
    } else if (shouldRenderBranding) {
      setIsBrandingExiting(true);
      const timer = setTimeout(() => {
        setShouldRenderBranding(false);
        setIsBrandingExiting(false);
      }, 500); // Match CSS pauseInfoFadeOut duration
      return () => clearTimeout(timer);
    }
  }, [brandingCondition, shouldRenderBranding]);

  // Setup Media Session API for native mobile notifications
  useEffect(() => {
    if ('mediaSession' in navigator && movie) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: title,
        artist: 'LSFPlus',
        artwork: movie.thumbnail || movie.mobileThumbnail || movie.banner ? [
          { src: movie.thumbnail || movie.mobileThumbnail || movie.banner || '', sizes: '512x512', type: 'image/jpeg' }
        ] : undefined
      });

      navigator.mediaSession.setActionHandler('play', () => {
        if (videoRef.current) {
          videoRef.current.play()
            .then(() => setIsPlaying(true))
            .catch(() => { });
        }
      });

      navigator.mediaSession.setActionHandler('pause', () => {
        if (videoRef.current) {
          videoRef.current.pause();
          setIsPlaying(false);
        }
      });

      navigator.mediaSession.setActionHandler('seekbackward', () => {
        if (videoRef.current) {
          videoRef.current.currentTime -= 10;
        }
      });

      navigator.mediaSession.setActionHandler('seekforward', () => {
        if (videoRef.current) {
          videoRef.current.currentTime += 10;
        }
      });

      try {
        navigator.mediaSession.setActionHandler('enterpictureinpicture' as any, async () => {
          // Fire your custom PiP logic anytime the browser requests it
          try {
            if (!isPiP) {
              await togglePiPRef.current(); 
            }
          } catch (err) {
            console.error('Browser-initiated Auto Document PiP failed:', err);
          }
        });
      } catch (e) {
        console.warn('enterpictureinpicture handler registration failed:', e);
      }
    }

    return () => {
      if ('mediaSession' in navigator) {
        navigator.mediaSession.metadata = null;
        navigator.mediaSession.setActionHandler('play', null);
        navigator.mediaSession.setActionHandler('pause', null);
        navigator.mediaSession.setActionHandler('seekbackward', null);
        navigator.mediaSession.setActionHandler('seekforward', null);
        try {
          navigator.mediaSession.setActionHandler('enterpictureinpicture' as any, null);
        } catch (e) {}
      }
    };
  }, [movie, title]);

  // Listen for native enter/leave picture-in-picture events
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const handleEnterPiP = () => setIsPiP(true);
    const handleLeavePiP = () => setIsPiP(false);

    video.addEventListener('enterpictureinpicture', handleEnterPiP);
    video.addEventListener('leavepictureinpicture', handleLeavePiP);

    return () => {
      video.removeEventListener('enterpictureinpicture', handleEnterPiP);
      video.removeEventListener('leavepictureinpicture', handleLeavePiP);
    };
  }, []);

  // Auto PiP on visibilitychange (moving to other tab or clicking home on mobile)
  useEffect(() => {
    const handleVisibilityChange = async () => {
      if (document.visibilityState === 'hidden') {
        // When tab hides, attempt to auto-enter custom Document PiP.
        // This acts as a reliable fallback if the mediaSession handler is silently ignored.
        if (!isPiP && isPlaying) {
          try {
            await togglePiPRef.current();
          } catch (err) {
            // This will log a NotAllowedError if Chrome blocks it due to permissions,
            // which finally gives us visibility into the silent failure!
            console.warn('Auto Document PiP blocked by browser permission:', err);
          }
        }
      } else if (document.visibilityState === 'visible') {
        // When returning to the tab, close PiP automatically
        if (isPiP) {
          try {
            if (pipWindowRef.current) {
              pipWindowRef.current.close();
            } else if (document.pictureInPictureElement) {
              await document.exitPictureInPicture();
            }
          } catch (err) {
            console.warn('Exit PiP via visibilitychange failed:', err);
          }
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isPiP, isPlaying]); // Added isPlaying dependency so it only fires when video is active

  // Set up and synchronize <am-lyrics> when Synced Lyrics is open in VideoPlayer
  useEffect(() => {
    if (showSyncedLyrics && isElBimboPlay && videoAmLyricsRef.current && currentSong) {
      setupEnhancedAmLyrics();
      const el = videoAmLyricsRef.current;
      el.ttml = currentSong.ttml;
      el.setAttribute('song-title', currentSong.title);
      el.setAttribute('song-artist', currentSong.artist);
      currentSongIdRef.current = currentSong.id;

      const vTime = videoRef.current?.currentTime ?? currentTime;
      const songTimeSeconds = Math.max(0, vTime - currentSong.offset);
      el.currentTime = Math.round(songTimeSeconds * 1000);
      injectShadowRootLiftStyles(el.shadowRoot);

      // Lightweight observer: only listen for initial shadowRoot container creation and disconnect immediately
      let observer: MutationObserver | null = null;
      if (el.shadowRoot) {
        if (!el.shadowRoot.querySelector('#enhanced-am-lyrics-styles') || !el.shadowRoot.querySelector('.lyrics-container')) {
          observer = new MutationObserver(() => {
            if (el.shadowRoot) {
              injectShadowRootLiftStyles(el.shadowRoot);
              if (el.shadowRoot.querySelector('#enhanced-am-lyrics-styles') && el.shadowRoot.querySelector('.lyrics-container')) {
                observer?.disconnect();
                observer = null;
              }
            }
          });
          observer.observe(el.shadowRoot, { childList: true });
        }
      }

      const timer = setTimeout(() => {
        if (el.shadowRoot) {
          injectShadowRootLiftStyles(el.shadowRoot);
          observer?.disconnect();
          observer = null;
        }
      }, 250);

      const handleLineClick = (e: any) => {
        const timestampMs = e.detail?.timestamp;
        if (typeof timestampMs === 'number' && videoRef.current && currentSong) {
          const targetSeconds = (timestampMs / 1000) + currentSong.offset;
          videoRef.current.currentTime = targetSeconds;
          setCurrentTime(targetSeconds);
          if (videoRef.current.paused) {
            videoRef.current.play().then(() => setIsPlaying(true)).catch(() => {});
          }
        }
      };

      el.addEventListener('line-click', handleLineClick);

      return () => {
        clearTimeout(timer);
        observer?.disconnect();
        el.removeEventListener('line-click', handleLineClick);
      };
    }
  }, [showSyncedLyrics, hasLyricsSupport, currentSong?.id]);

  // Dedicated 60fps/120fps/144fps requestAnimationFrame loop for synced lyrics
  // Directly updates Web Component currentTime at monitor refresh rate with zero React re-render overhead
  useEffect(() => {
    if (!showSyncedLyrics || !hasLyricsSupport) return;

    let rafId: number;
    let lastTimeMs = -1;

    const syncLyricsLoop = () => {
      const video = videoRef.current;
      const el = videoAmLyricsRef.current;

      if (video && el) {
        if (!video.paused && !video.seeking) {
          const vTime = video.currentTime;
          const activeTrack = getActiveSongTrack(vTime, isStandaloneMinsan, isStandaloneTindahan);

          if (activeTrack) {
            // Seamless dynamic song transition if playback crosses between songs
            if (currentSongIdRef.current !== activeTrack.id) {
              currentSongIdRef.current = activeTrack.id;
              el.ttml = activeTrack.ttml;
              el.setAttribute('song-title', activeTrack.title);
              el.setAttribute('song-artist', 'Eraserheads');
              injectShadowRootLiftStyles(el.shadowRoot);
            }

            const songTimeMs = Math.round(Math.max(0, vTime - activeTrack.offset) * 1000);
            if (songTimeMs !== lastTimeMs) {
              lastTimeMs = songTimeMs;
              el.currentTime = songTimeMs;
            }
          }
        }
      }

      rafId = requestAnimationFrame(syncLyricsLoop);
    };

    rafId = requestAnimationFrame(syncLyricsLoop);

    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [showSyncedLyrics, hasLyricsSupport, isStandaloneMinsan, isStandaloneTindahan]);

  useEffect(() => {
    const handleActivity = () => {
      setShowControls(true);
      resetControlsTimer();
    };

    window.addEventListener('mousemove', handleActivity);
    window.addEventListener('touchstart', handleActivity, { passive: true });
    window.addEventListener('touchmove', handleActivity, { passive: true });

    return () => {
      window.removeEventListener('mousemove', handleActivity);
      window.removeEventListener('touchstart', handleActivity);
      window.removeEventListener('touchmove', handleActivity);
      if (hideControlsTimeoutRef.current) {
        clearTimeout(hideControlsTimeoutRef.current);
      }
    };
  }, [isPlaying, isScrubbing]);


  // Ambient Color Sampling for Mobile Portrait
  useEffect(() => {
    if (!isPlaying || !isPortrait) {
      if (!isPortrait) setAmbientColor('rgba(0,0,0,1)'); // Reset to black in landscape
      return;
    }

    const interval = setInterval(() => {
      if (videoRef.current && canvasRef.current) {
        const video = videoRef.current;
        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });

        // Sample less frequently for a smoother vibe (every 3 seconds)
        if (ctx && video.readyState >= 2) {
          try {
            ctx.drawImage(video, 0, 0, 1, 1);
            const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
            // Use a softer opacity, blending multiple scenes organically
            setAmbientColor(`rgba(${r}, ${g}, ${b}, 0.5)`);
          } catch (e) {
            // Error handling
          }
        }
      }
    }, 2500);

    return () => clearInterval(interval);
  }, [isPlaying]);


  // Next Up Recommendation Timer
  useEffect(() => {
    let timer: number;
    const isMainVideoEnded = videoRef.current?.ended;

    if (showRecommendation && (isPlaying || isMainVideoEnded) && nextCountdown > 0 && !isExpandingTrailer) {
      timer = window.setInterval(() => {
        setNextCountdown(prev => {
          if (prev <= 1) {
            setIsExpandingTrailer(true);
            return 0; // stop counting
          }
          return prev - 1;
        });
      }, 1000);
    }
    return () => clearInterval(timer);
  }, [showRecommendation, isPlaying, nextCountdown, isExpandingTrailer]);

  // Fade audio then pause main video when inline trailer takes over
  const activeNextMovie = isMobileWindow ? nextThreeMovies[activeTrailerIndex] : nextMovie;

  useEffect(() => {
    if (isExpandingTrailer && activeNextMovie?.id) {
      const video = videoRef.current;
      if (!video) return;

      // Reset trailer subtitle state
      setTrailerCues([]);
      setCurrentTrailerSubtitle('');

      // Fetch trailer subtitles if available
      if (activeNextMovie.trailerVttUrl) {
        fetch(activeNextMovie.trailerVttUrl)
          .then(res => res.text())
          .then(data => {
            const parsed = parseVTT(data);
            setTrailerCues(parsed);
          })
          .catch(err => console.error('Failed to load trailer subtitles:', err));
      }

      const startVolume = video.volume;
      const steps = 25;
      const decrement = startVolume / steps;
      let tick = 0;
      const fadeInterval = window.setInterval(() => {
        tick++;
        const next = Math.max(0, video.volume - decrement);
        video.volume = next;
        if (tick >= steps || next === 0) {
          video.volume = 0;
          video.pause();
          clearInterval(fadeInterval);
        }
      }, 800 / steps); // 800 ms total fade
      return () => {
        clearInterval(fadeInterval);
      };
    }
  }, [isExpandingTrailer, activeNextMovie]);



  // Keyboard Shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't trigger shortcuts if user is typing in an input (just in case)
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      switch (e.code) {
        case 'Space':
          e.preventDefault();
          togglePlay();
          break;
        case 'ArrowRight':
          e.preventDefault();
          skipForward();
          break;
        case 'ArrowLeft':
          e.preventDefault();
          skipBackward();
          break;
        case 'KeyF':
          e.preventDefault();
          toggleFullscreen();
          break;
        default:
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isPlaying]); // Need isPlaying dependency for togglePlay logic

  // Show Age Rating once when playback starts
  useEffect(() => {
    if (isPlaying && !hasShownRatingRef.current) {
      hasShownRatingRef.current = true;
      triggerRating();
    }
  }, [isPlaying]);

  // Pre-fetch subtitles and parse them to bypass native OS caption styling
  useEffect(() => {
    if (!movie?.subtitles) return;

    movie.subtitles.forEach(async (sub) => {
      try {
        const response = await fetch(sub.url);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        const text = await response.text();
        // Use karaoke mode for ang-huling-el-bimbo-play and xray
        // Also enable if the subtitle URL contains "KARAOKE"
        const isKaraokeMovie = id === 'ang-huling-el-bimbo-play' || variant === 'xray' || sub.url.includes('KARAOKE');
        const parsed = parseVTT(text, isKaraokeMovie);

        setParsedSubtitles(prev => ({ ...prev, [sub.url]: parsed }));
      } catch (error) {
        console.error('Failed to load subtitle:', sub.url, error);
      }
    });
  }, [movie?.subtitles, id, variant]);

  useEffect(() => {
    if (!videoRef.current) return;
    const hideTracks = () => {
      const tracks = videoRef.current?.textTracks;
      if (!tracks) return;
      for (let i = 0; i < tracks.length; i++) {
        if (tracks[i].mode !== 'hidden') {
          tracks[i].mode = 'hidden';
        }
      }
    };
    hideTracks();
    const interval = setInterval(hideTracks, 500);
    return () => clearInterval(interval);
  }, [activeSubtitle]);

  // HLS logic for .m3u8 streaming
  useEffect(() => {
    let hls: Hls | null = null;
    hlsManagedRef.current = false;
    hlsRef.current = null;
    playPendingRef.current = true; // Assume we want to autoplay on source change

    if (!videoRef.current) return;

    const isTorrentStream = activeSource.includes('/stream/');

    if (activeSource.includes('.m3u8') && (!isUsingOfflineSource || !activeSource.startsWith('blob:'))) {
      // First, try MSE (hls.js). This works beautifully on Android Chrome and Desktop Safari/Chrome.
      // We must not force Android to native HLS, because Android native HLS often drops video layers (black screen).
      if (Hls.isSupported()) {
        hlsManagedRef.current = true;
        setVideoError(null);
        let mediaErrorRecoveries = 0;

        // IMPORTANT: When offline (served from SW cache), DISABLE the HLS.js Web Worker.
        // Web Workers are NOT intercepted by Service Workers, so segment fetches from
        // the worker context bypass the SW cache and fail with a network error — causing
        // the player to get stuck on loading with no visible error on mobile Chrome.
        // Running HLS.js on the main thread ensures all fetches go through the SW.
        const isOffline = !navigator.onLine || isUsingOfflineSource;

        hls = new Hls({
          enableWorker: !isOffline,   // ← must be false when offline
          autoStartLoad: true,
          lowLatencyMode: false,
          maxBufferLength: isMobileWindow ? 30 : 60,
          maxMaxBufferLength: isMobileWindow ? 60 : 90,
          // Use shorter timeouts offline so we fail fast instead of hanging
          fragLoadingTimeOut: isOffline ? 10000 : 45000,
          manifestLoadingTimeOut: isOffline ? 8000 : 30000,
          levelLoadingTimeOut: isOffline ? 8000 : 30000,
          fragLoadingMaxRetry: isOffline ? 3 : 10,
          fragLoadingRetryDelay: isOffline ? 500 : 1500,
          startLevel: 0,
          levelLoadingRetryDelay: isOffline ? 500 : 1000,
          nudgeMaxRetry: 5,
          nudgeOffset: 0.1,
          enableSoftwareAES: true
        });

        hlsRef.current = hls;
        hls.attachMedia(videoRef.current);

        hls.on(Hls.Events.MEDIA_ATTACHED, () => {
          hls?.loadSource(activeSource);
        });

        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          if (hls && hls.audioTracks && hls.audioTracks.length > 0) {
            setAudioTracks(hls.audioTracks);
            setActiveAudioTrack(hls.audioTrack);
          }
          setVideoError(null);
          setIsLoading(false);
          videoRef.current?.play()
            .then(() => {
              setIsPlaying(true);
              // Seek to shared clip start after playback begins
              if (pendingClipSeekRef.current !== null && !hasAppliedClipSeekRef.current && videoRef.current) {
                hasAppliedClipSeekRef.current = true;
                const seekTo = pendingClipSeekRef.current;
                // Small delay to let the buffer settle before seeking
                setTimeout(() => {
                  if (videoRef.current) videoRef.current.currentTime = seekTo;
                }, 300);
              }
            })
            .catch(err => {
              console.warn("HLS autoplay blocked or failed:", err);
              playPendingRef.current = true; // Try again on canplay
            });
        });

        hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, (_event, data) => {
          if (data.audioTracks && data.audioTracks.length > 0) {
            setAudioTracks(data.audioTracks);
            if (hls) setActiveAudioTrack(hls.audioTrack);
          }
        });

        hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, (_event, data) => {
          setActiveAudioTrack(data.id);
        });

        hls.on(Hls.Events.ERROR, (_event, data) => {
          console.error('HLS error:', data.type, data.details);

          // bufferAppendingError is usually NON-fatal — hls.js will self-recover.
          // Only trigger native fallback when it's actually fatal (codec truly incompatible).
          if (
            data.fatal && (
              data.details === 'bufferAppendError' ||
              data.details === 'bufferAppendingError'
            )
          ) {
            console.warn('[HLS] Fatal buffer append error — trying native');
            tryNativeFallback();
            return;
          }

          if (data.fatal) {
            switch (data.type) {
              case Hls.ErrorTypes.NETWORK_ERROR: {
                const isManifestError =
                  data.details === Hls.ErrorDetails.MANIFEST_LOAD_ERROR ||
                  data.details === Hls.ErrorDetails.MANIFEST_LOAD_TIMEOUT ||
                  data.details === Hls.ErrorDetails.MANIFEST_PARSING_ERROR ||
                  data.details === Hls.ErrorDetails.LEVEL_LOAD_ERROR ||
                  data.details === Hls.ErrorDetails.LEVEL_LOAD_TIMEOUT;

                // ── Fatal fragment errors while offline ──────────────────────────
                // fragLoadError/fragLoadTimeout means a specific .ts segment cannot
                // be loaded. When offline this means the segment is absent from the
                // SW cache (incomplete download). startLoad() just re-requests the
                // same missing segment in an infinite loop → stuck buffering forever.
                const isFragError =
                  data.details === Hls.ErrorDetails.FRAG_LOAD_ERROR ||
                  data.details === Hls.ErrorDetails.FRAG_LOAD_TIMEOUT;

                const offline = !navigator.onLine || isUsingOfflineSource;

                if (isManifestError) {
                  console.warn('[HLS] Manifest/level error — not retrying:', data.details);
                  setVideoError(
                    offline
                      ? 'This video is not available offline. Please download it first.'
                      : 'Unable to load the video stream. The source URL may be invalid or temporarily down.'
                  );
                  setIsLoading(false);
                  playPendingRef.current = false;
                } else if (isFragError && offline) {
                  // Segment missing from offline cache — retrying is pointless
                  console.warn('[HLS] Fatal frag error offline — segment not in cache:', data.details);
                  setVideoError(
                    'Some parts of this video are missing from the offline download. Please re-download it.'
                  );
                  setIsLoading(false);
                  playPendingRef.current = false;
                } else {
                  // Online transient failure or buffering stall — retry is safe
                  hls?.startLoad();
                }
                break;
              }
              case Hls.ErrorTypes.MEDIA_ERROR:
                if (data.details === 'bufferStalledError') {
                  hls?.startLoad();
                } else if (mediaErrorRecoveries === 0) {
                  mediaErrorRecoveries++;
                  hls?.recoverMediaError();
                } else if (mediaErrorRecoveries === 1) {
                  mediaErrorRecoveries++;
                  hls?.swapAudioCodec();
                  hls?.recoverMediaError();
                } else {
                  tryNativeFallback();
                }
                break;
              default:
                setVideoError('Unable to load the video stream. Please try again.');
                setIsLoading(false);
                playPendingRef.current = false;
                break;
            }
          }
        });
      } else if (videoRef.current.canPlayType('application/vnd.apple.mpegurl') !== '') {
        // Native fallback for iOS Safari and missing MSE browsers
        hlsManagedRef.current = false;
        setIsNativePlayer(true);
        videoRef.current.removeAttribute('crossorigin');
        videoRef.current.removeAttribute('src');
        videoRef.current.load();
        videoRef.current.src = activeSource;
        videoRef.current.load();
        videoRef.current.play()
          .then(() => setIsPlaying(true))
          .catch(err => {
            console.warn("Native HLS autoplay blocked:", err);
            playPendingRef.current = true;
          });
      } else {
        setVideoError("Your browser does not support HLS video streaming.");
        setIsLoading(false);
      }
    } else if (activeSource || isTorrentStream) {
      // Regular mp4 or other formats (including cached downloads)
      hlsManagedRef.current = false;
      videoRef.current.src = activeSource;
      videoRef.current.play()
        .then(() => {
          setIsPlaying(true);
          if (pendingClipSeekRef.current !== null && !hasAppliedClipSeekRef.current && videoRef.current) {
            hasAppliedClipSeekRef.current = true;
            const seekTo = pendingClipSeekRef.current;
            setTimeout(() => {
              if (videoRef.current) videoRef.current.currentTime = seekTo;
            }, 300);
          }
        })
        .catch(err => {
          console.warn("MP4 autoplay blocked:", err);
          playPendingRef.current = true;
        });
    }

    // Reset volume as it might have been set to 0 by the inline trailer fade-out
    if (videoRef.current) {
      videoRef.current.volume = 1;
      videoRef.current.muted = false;
      setIsMuted(false);
      setVolume(1);
    }

    // Safety timeout: if still loading after 20s, show an error instead of
    // hanging forever. This catches silent SW cache misses on mobile Chrome.
    const loadingGuard = window.setTimeout(() => {
      setIsLoading(prev => {
        if (prev) {
          console.warn('[VideoPlayer] Loading timeout — showing error');
          setVideoError(
            navigator.onLine
              ? 'The video is taking too long to load. Please check your connection.'
              : 'This video is not available offline. Please download it first.'
          );
          return false;
        }
        return prev;
      });
    }, 20000);

    return () => {
      window.clearTimeout(loadingGuard);
      if (hls) {
        hls.destroy();
      }
      hlsManagedRef.current = false;
      hlsRef.current = null;
      playPendingRef.current = false;
      // Reset recommendations on new video
      setDismissedRecommendation(false);
      setShowRecommendation(false);
      setIsExpandingTrailer(false);
      setNextCountdown(10);
    };
  }, [activeSource, isUsingOfflineSource]);

  useEffect(() => {
    if (isMobileWindow || !previewVideoRef.current || !videoSrc) return;

    if (videoSrc.includes('.m3u8') && Hls.isSupported()) {
      const hlsP = new Hls({
        enableWorker: true,
        autoStartLoad: true,
        lowLatencyMode: false,
        maxBufferLength: 30,
        maxMaxBufferLength: 60,
      });
      hlsPreviewRef.current = hlsP;
      hlsP.attachMedia(previewVideoRef.current);
      hlsP.on(Hls.Events.MEDIA_ATTACHED, () => {
        hlsP.loadSource(videoSrc);
      });
      hlsP.on(Hls.Events.MANIFEST_PARSED, () => {
        hlsP.currentLevel = 0; // Force lowest quality chunk for instant preview
        hlsP.startLoad();
      });

      return () => {
        hlsP.destroy();
        hlsPreviewRef.current = null;
      };
    } else {
      previewVideoRef.current.src = videoSrc;
    }
  }, [videoSrc, isMobileWindow]);


  useEffect(() => {
    const handleFullscreenChange = async () => {
      const isFull = !!document.fullscreenElement;
      setIsFullscreen(isFull);

      // Auto-lock to landscape on mobile when entering fullscreen
      if (isFull) {
        try {
          if (window.screen.orientation && 'lock' in window.screen.orientation) {
            // @ts-ignore
            await window.screen.orientation.lock('landscape');
          }
        } catch (e) {
          console.log('Orientation lock failed:', e);
        }
      } else {
        // Unlock when exiting fullscreen
        try {
          if (window.screen.orientation && 'unlock' in window.screen.orientation) {
            window.screen.orientation.unlock();
          }
        } catch (e) {
          console.log('Orientation unlock failed:', e);
        }
      }
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  // Last-resort fallback: destroy hls.js and try native video.src playback.
  // Works on iOS Safari (native HLS) and sometimes Android Chrome.
  const tryNativeFallback = () => {
    if (!videoRef.current) return;
    console.warn('[VideoPlayer] Falling back to native src playback');
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    hlsManagedRef.current = false;
    playPendingRef.current = false;
    setIsNativePlayer(true);
    // MUST remove crossorigin before setting native src —
    // if left on, the browser makes CORS preflight requests for .ts segments.
    // If Supabase doesn't echo back Access-Control-Allow-Origin, the browser
    // blocks video frame rendering (tainted canvas) while audio continues.
    videoRef.current.removeAttribute('crossorigin');
    videoRef.current.removeAttribute('src');
    videoRef.current.load();
    videoRef.current.src = videoSrc;
    videoRef.current.load();
    videoRef.current.play()
      .then(() => {
        setIsPlaying(true);
        setVideoError(null);
        setIsLoading(false);
      })
      .catch((err) => {
        console.error('[VideoPlayer] Native fallback also failed:', err.name);
        setVideoError('Unable to play this video on your device. The format may not be supported.');
        setIsPlaying(false);
        setIsLoading(false);
      });
  };

  const togglePlay = () => {
    if (!videoRef.current) return;
    if (isPlaying) {
      videoRef.current.pause();
      setIsPlaying(false);
      triggerIndicator('pause');
    } else {
      videoRef.current.play()
        .then(() => {
          setIsPlaying(true);
          setVideoError(null);
          triggerIndicator('play');
        })
        .catch((error) => {
          console.warn('[VideoPlayer] play() failed:', error.name, {
            readyState: videoRef.current?.readyState,
            networkState: videoRef.current?.networkState,
            errorCode: videoRef.current?.error?.code,
            src: (videoRef.current?.src || '').substring(0, 80),
          });
          if (hlsManagedRef.current) {
            if (error.name === 'NotSupportedError') {
              // Decoder cannot handle the video stream via MSE, fallback to native avplayer
              tryNativeFallback();
            } else {
              // Wait for buffer to fill up
              playPendingRef.current = true;
              setIsLoading(true);
            }
          } else {
            setVideoError('The video format is not supported or the source link is invalid.');
            setIsPlaying(false);
          }
        });
    }
  };

  // Handle trailer time update for subtitles
  const handleTrailerTimeUpdate = () => {
    if (!trailerVideoRef.current) return;
    const time = trailerVideoRef.current.currentTime;
    const activeCue = trailerCues.find(cue => time >= cue.start && time <= cue.end);
    setCurrentTrailerSubtitle(activeCue ? activeCue.text : '');
  };

  const handleTrailerEnded = () => {
    // 1. Hide the video, show the static banner again
    setIsTrailerVideoVisible(false);
    setIsTrailerActuallyPlaying(false); // <--- ADD THIS LINE to crossfade the banner image back in

    if (isMobileWindow) {
      // 2. On mobile, wait 1.5 seconds for the user to see the current banner, 
      // then initiate a fade out of the banner before swapping.
      setTimeout(() => {
        if (isExpandingTrailer) {
          setIsBannerSwitching(true); // Fade out current banner
          
          setTimeout(() => {
            setActiveTrailerIndex(prev => (prev + 1) % nextThreeMovies.length);
            
            setTimeout(() => {
              setIsBannerSwitching(false); // Fade in new banner
            }, 100);
          }, 600); // Wait 600ms for banner to fade out before swapping src
        }
      }, 1500); 
    } else {
      // 1. Hide the video, show the static banner again (fade back to banner)
      setIsTrailerVideoVisible(false);
      // Do NOT play the trailer again on desktop after it finishes.
    }
  };

  const handleDismissRecommendation = () => {
    setDismissedRecommendation(true);
    setShowRecommendation(false);
    setIsExpandingTrailer(false);
    setNextCountdown(10);
  };

  // ── Document Picture-in-Picture API (custom PiP window) ──
  const pipWindowRef = useRef<Window | null>(null);
  const pipSyncRef = useRef<number | null>(null);
  const pipVideoContainerRef = useRef<HTMLElement | null>(null);

  const togglePiP = async () => {
    if (!videoRef.current || !movie) return;

    // If already in PiP, close it
    if (isPiP) {
      if (pipWindowRef.current) {
        pipWindowRef.current.close();
      } else if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      }
      return;
    }

    // Document PiP API (Chrome 116+)
    if ('documentPictureInPicture' in window) {
      try {
        const pipWin = await (window as any).documentPictureInPicture.requestWindow({
          width: 480,
          height: 270,
        });
        pipWindowRef.current = pipWin;
        setIsPiP(true);

        // Inject premium CSS into PiP window
        const style = pipWin.document.createElement('style');
        style.textContent = `
          @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap');
          * { margin: 0; padding: 0; box-sizing: border-box; }
          body { background: #000; overflow: hidden; font-family: 'Inter', -apple-system, sans-serif; }
          .pip-root { position: relative; width: 100%; height: 100vh; display: flex; align-items: center; justify-content: center; background: #000; }
          video { width: 100%; height: 100%; object-fit: contain; cursor: pointer; }
          [data-action] { user-select: none; -webkit-user-select: none; }

          /* Title bar */
          .pip-topbar { position: absolute; top: 0; left: 0; right: 0; padding: 12px 16px 24px;
            background: linear-gradient(to bottom, rgba(0,0,0,0.8) 0%, rgba(0,0,0,0.35) 55%, transparent 100%);
            display: flex; align-items: center; gap: 10px; z-index: 10;
            opacity: 0; transition: opacity 0.25s ease; }
          .pip-root:hover .pip-topbar, .pip-root.paused .pip-topbar { opacity: 1; }
          .pip-badge { display: inline-flex; align-items: center; gap: 5px;
            background: #e50914; color: #fff; font-size: 9px; font-weight: 800;
            letter-spacing: 0.08em; text-transform: uppercase; padding: 3px 8px; border-radius: 3px; flex-shrink: 0; }
          .pip-eq { display: flex; align-items: flex-end; gap: 2px; height: 9px; }
          .pip-eq span { width: 2px; background: #fff; border-radius: 1px; }
          .pip-eq span:nth-child(1) { height: 4px; animation: eq 0.8s ease-in-out infinite alternate; }
          .pip-eq span:nth-child(2) { height: 7px; animation: eq 0.8s ease-in-out 0.15s infinite alternate; }
          .pip-eq span:nth-child(3) { height: 5px; animation: eq 0.8s ease-in-out 0.3s infinite alternate; }
          @keyframes eq { 0% { transform: scaleY(0.35); } 100% { transform: scaleY(1); } }
          .pip-title { color: #fff; font-size: 13px; font-weight: 700; white-space: nowrap;
            overflow: hidden; text-overflow: ellipsis; text-shadow: 0 1px 4px rgba(0,0,0,0.9); }

          /* Center controls row */
          .pip-controls-row { position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%);
            display: flex; align-items: center; gap: 24px; z-index: 10;
            opacity: 0; pointer-events: none; transition: opacity 0.25s ease; }
          .pip-root:hover .pip-controls-row, .pip-root.paused .pip-controls-row { opacity: 1; pointer-events: auto; }

          .pip-center { width: 56px; height: 56px; border-radius: 50%; border: none;
            background: rgba(0,0,0,0.5); backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px);
            color: #fff; cursor: pointer; display: flex; align-items: center; justify-content: center;
            transition: transform 0.15s ease, background 0.15s ease; }
          .pip-center:hover { transform: scale(1.12); background: rgba(0,0,0,0.65); }
          .pip-center:active { transform: scale(0.92); }
          .pip-center svg { width: 28px; height: 28px; fill: white; pointer-events: none; }

          .pip-skip-btn { position: relative; width: 42px; height: 42px; border-radius: 50%; border: none;
            background: rgba(0,0,0,0.4); backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px);
            color: #fff; cursor: pointer; display: flex; align-items: center; justify-content: center;
            transition: transform 0.15s ease, background 0.15s ease; }
          .pip-skip-btn:hover { transform: scale(1.12); background: rgba(0,0,0,0.6); }
          .pip-skip-btn:active { transform: scale(0.9); }
          .pip-skip-btn svg { width: 22px; height: 22px; pointer-events: none; }
          
          /* Add this rule for the "10" text */
          .pip-skip-text {
            position: absolute;
            font-size: 8px;
            font-weight: 700;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            pointer-events: none;
          }

          /* Subtitle */
          .pip-sub { position: absolute; bottom: 10%; left: 50%; transform: translateX(-50%);
            width: 90%; text-align: center; z-index: 8; pointer-events: none;
            transition: bottom 0.25s ease; }
          .pip-root:hover .pip-sub, .pip-root.paused .pip-sub { bottom: 14%; }
          .pip-sub span { 
            background: transparent;
            color: #ffffff;
            font-size: 18px; /* Slightly larger since there is no background box */
            font-weight: 600; 
            line-height: 1.15;
            text-shadow: 
              0px 0px 4px rgba(0,0,0,1),
              1px 1px 4px rgba(0,0,0,1),
              -1px -1px 4px rgba(0,0,0,1),
              2px 2px 6px rgba(0,0,0,0.9),
              0px 2px 10px rgba(0,0,0,0.8);
            display: inline; 
          }

          /* Progress bar */
          .pip-progress { position: absolute; bottom: 6px; left: 12px; right: 12px; height: 16px;
            background: transparent; z-index: 10; cursor: pointer; }
          .pip-progress::before { content: ''; position: absolute; top: 50%; left: 0; right: 0; height: 3px; 
            transform: translateY(-50%); background: rgba(255,255,255,0.15); transition: height 0.2s ease; pointer-events: none; border-radius: 2px; }
          .pip-root:hover .pip-progress::before, .pip-root.paused .pip-progress::before { height: 5px; }
          .pip-fill { height: 3px; background: linear-gradient(90deg, #4c1d95, #6b21a8); position: absolute; top: 50%; left: 0;
            transform: translateY(-50%); border-radius: 2px; transition: width 0.15s linear, height 0.2s ease; pointer-events: none; }
          .pip-root:hover .pip-fill, .pip-root.paused .pip-fill { height: 5px; }
          .pip-fill::after { content: ''; position: absolute; right: -5px; top: 50%;
            transform: translateY(-50%) scale(0); width: 10px; height: 10px; background: #fff;
            border-radius: 50%; box-shadow: 0 0 6px rgba(76,29,149,0.8); transition: transform 0.2s ease; }
          .pip-root:hover .pip-fill::after, .pip-root.paused .pip-fill::after { transform: translateY(-50%) scale(1); }

          /* Time display */
          .pip-time { position: absolute; bottom: 26px; right: 12px; color: rgba(255,255,255,0.7);
            font-size: 11px; font-weight: 600; z-index: 11; opacity: 0; transition: opacity 0.25s ease;
            text-shadow: 0 1px 3px rgba(0,0,0,0.8); }
          .pip-root:hover .pip-time, .pip-root.paused .pip-time { opacity: 1; }
        `;
        pipWin.document.head.appendChild(style);

        // Build DOM
        const root = pipWin.document.createElement('div');
        root.className = 'pip-root';
        pipWin.document.body.appendChild(root);

        // Title bar
        const topbar = pipWin.document.createElement('div');
        topbar.className = 'pip-topbar';
        topbar.innerHTML = `
          <span class="pip-badge">
            <span class="pip-eq"><span></span><span></span><span></span></span>
            Now Playing
          </span>
          <span class="pip-title">${(title || movie.title || '').replace(/</g, '&lt;')}</span>
        `;
        root.appendChild(topbar);

        // Save original parent for restoration
        pipVideoContainerRef.current = videoRef.current.parentElement;

        // Move the video element into PiP window
        root.appendChild(videoRef.current);

        // Build center controls via innerHTML (avoids cross-doc event issues)
        const controlsRow = pipWin.document.createElement('div');
        controlsRow.className = 'pip-controls-row';
        controlsRow.innerHTML = `
          <div class="pip-skip-btn" data-action="rewind">
            <svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="pointer-events: none;"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
            <span class="pip-skip-text">10</span>
          </div>
          <div class="pip-center" data-action="toggle">
            <svg viewBox="0 0 24 24" fill="white" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="pointer-events: none;"><rect x="14" y="4" width="4" height="16" rx="1"/><rect x="6" y="4" width="4" height="16" rx="1"/></svg>
          </div>
          <div class="pip-skip-btn" data-action="forward">
            <svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="pointer-events: none;"><path d="M21 12a9 9 0 1 1-9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/></svg>
            <span class="pip-skip-text">10</span>
          </div>
        `;
        root.appendChild(controlsRow);

        const playBtnEl = controlsRow.querySelector('[data-action="toggle"]') as HTMLElement;

        const updateCenterIcon = () => {
          if (!videoRef.current || !playBtnEl) return;
          playBtnEl.innerHTML = videoRef.current.paused
            ? '<svg viewBox="0 0 24 24" fill="white" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="pointer-events: none;"><polygon points="6 3 20 12 6 21"/></svg>'
            : '<svg viewBox="0 0 24 24" fill="white" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="pointer-events: none;"><rect x="14" y="4" width="4" height="16" rx="1"/><rect x="6" y="4" width="4" height="16" rx="1"/></svg>';
          root.classList.toggle('paused', videoRef.current.paused);
        };

        // Single delegated click handler on root — handles ALL clicks
        root.addEventListener('click', function (e: MouseEvent) {
          if (!videoRef.current) return;
          const target = (e.target as Element).closest('[data-action]') as Element | null;

          if (target) {
            const action = target.getAttribute('data-action');
            if (action === 'toggle') {
              if (videoRef.current.paused) { videoRef.current.play().catch(() => { }); }
              else { videoRef.current.pause(); }
            } else if (action === 'rewind') {
              videoRef.current.currentTime = Math.max(0, videoRef.current.currentTime - 10);
            } else if (action === 'forward') {
              videoRef.current.currentTime = Math.min(videoRef.current.duration, videoRef.current.currentTime + 10);
            }
          } else if (e.target === videoRef.current || e.target === root) {
            // Clicked on the video or empty area
            if (videoRef.current.paused) { videoRef.current.play().catch(() => { }); }
            else { videoRef.current.pause(); }
          }
        });

        // Listen for play/pause state changes from video element
        const onPlay = () => { updateCenterIcon(); setIsPlaying(true); };
        const onPause = () => { updateCenterIcon(); setIsPlaying(false); };
        videoRef.current.addEventListener('play', onPlay);
        videoRef.current.addEventListener('pause', onPause);

        // Subtitle overlay
        const subEl = pipWin.document.createElement('div');
        subEl.className = 'pip-sub';
        root.appendChild(subEl);

        // Progress bar
        const progressBar = pipWin.document.createElement('div');
        progressBar.className = 'pip-progress';
        const progressFill = pipWin.document.createElement('div');
        progressFill.className = 'pip-fill';
        progressBar.appendChild(progressFill);
        root.appendChild(progressBar);

        // Click and Drag to seek on progress bar
        let isScrubbingPiP = false;

        const updateSeek = (e: MouseEvent) => {
          if (!videoRef.current) return;
          const rect = progressBar.getBoundingClientRect();
          const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
          videoRef.current.currentTime = pct * videoRef.current.duration;
        };

        progressBar.addEventListener('mousedown', (e: MouseEvent) => {
          e.stopPropagation();
          e.preventDefault(); // Prevents text selection while dragging
          isScrubbingPiP = true;
          updateSeek(e);
        });

        pipWin.addEventListener('mousemove', (e: MouseEvent) => {
          if (isScrubbingPiP) {
            e.stopPropagation();
            updateSeek(e);
          }
        });

        pipWin.addEventListener('mouseup', (e: MouseEvent) => {
          if (isScrubbingPiP) {
            e.stopPropagation();
            isScrubbingPiP = false;
          }
        });

        progressBar.addEventListener('click', (e: MouseEvent) => {
          e.stopPropagation(); // keep this to prevent pause/play toggle on click
        });

        // Time display
        const timeEl = pipWin.document.createElement('div');
        timeEl.className = 'pip-time';
        root.appendChild(timeEl);

        // Sync loop: subtitles, progress, play state
        const fmtTime = (t: number) => {
          const m = Math.floor(t / 60);
          const s = Math.floor(t % 60);
          return `${m}:${s < 10 ? '0' : ''}${s}`;
        };

        const VOD_SUBTITLE_LATENCY = movie?.id === 'after-hours' ? 15 : 0;

        const syncLoop = () => {
          if (!videoRef.current || !pipWindowRef.current) return;
          const v = videoRef.current;
          const ct = v.currentTime;
          const dur = v.duration || 1;

          // Progress
          progressFill.style.width = `${(ct / dur) * 100}%`;

          // Time
          const remaining = Math.max(0, dur - ct);
          timeEl.textContent = `-${fmtTime(remaining)}`;

          // Play/pause icon
          updateCenterIcon();

          // Subtitles
          if (activeSubtitle !== -1 && movie?.subtitles) {
            const subUrl = movie.subtitles[activeSubtitle]?.url;
            const cues = parsedSubtitles[subUrl];
            if (cues) {
              const adjustedTime = ct - subtitleTimeOffset + VOD_SUBTITLE_LATENCY;
              const activeCue = cues.filter(c => adjustedTime >= c.start && adjustedTime <= c.end && c.text.trim())
                .sort((a, b) => a.start - b.start).pop();
              if (activeCue) {
                const clean = activeCue.text.replace(/<[^>]+>/g, '').trim();
                subEl.innerHTML = `<span>${clean.replace(/\n/g, '<br>')}</span>`;
              } else {
                subEl.innerHTML = '';
              }
            } else {
              subEl.innerHTML = '';
            }
          } else {
            subEl.innerHTML = '';
          }

          pipSyncRef.current = requestAnimationFrame(syncLoop);
        };
        pipSyncRef.current = requestAnimationFrame(syncLoop);

        // MediaSession metadata
        if ('mediaSession' in navigator) {
          navigator.mediaSession.metadata = new MediaMetadata({
            title: title || movie.title,
            artist: 'LSFPlus',
            artwork: (movie.thumbnail || movie.banner)
              ? [{ src: movie.thumbnail || movie.banner || '', sizes: '512x512', type: 'image/jpeg' }]
              : []
          });
        }

        // Cleanup on PiP close
        pipWin.addEventListener('pagehide', () => {
          if (pipSyncRef.current) cancelAnimationFrame(pipSyncRef.current);
          // Remove listeners before moving video back
          if (videoRef.current) {
            videoRef.current.removeEventListener('play', onPlay);
            videoRef.current.removeEventListener('pause', onPause);
          }
          // Move video back to the main document
          if (videoRef.current && pipVideoContainerRef.current) {
            pipVideoContainerRef.current.appendChild(videoRef.current);
          }
          pipWindowRef.current = null;
          setIsPiP(false);
        });

      } catch (err) {
        console.warn('Document PiP failed, falling back to native PiP:', err);
        try {
          if (document.pictureInPictureElement) {
            await document.exitPictureInPicture();
          } else {
            await videoRef.current.requestPictureInPicture();
          }
        } catch (nativeErr) {
          console.error('Native PiP fallback after Document PiP failure failed:', nativeErr);
        }
      }
    } else {
      // Fallback: native PiP (no custom styling possible)
      try {
        if (document.pictureInPictureElement) {
          await document.exitPictureInPicture();
        } else {
          await videoRef.current.requestPictureInPicture();
        }
      } catch (err) {
        console.error('Native PiP failed:', err);
      }
    }
  };

  useEffect(() => {
    togglePiPRef.current = togglePiP;
  }, [togglePiP]);

  // Clean up PiP on unmount
  useEffect(() => {
    return () => {
      if (pipSyncRef.current) cancelAnimationFrame(pipSyncRef.current);
      if (pipWindowRef.current) {
        pipWindowRef.current.close();
      } else if (document.pictureInPictureElement) {
        document.exitPictureInPicture().catch(() => {});
      }
    };
  }, []);

  const handleVideoClick = (e: React.MouseEvent<HTMLVideoElement>) => {
    // If in credits-shrink mode, clicking the video brings it back to full size
    if (showRecommendation) {
      handleDismissRecommendation();
      return;
    }

    if (isClippingMode) {
      return;
    }

    const isMobile = window.innerWidth <= 896;

    if (isMobile) {
      const now = Date.now();
      const rect = e.currentTarget.getBoundingClientRect();
      const x = e.clientX - rect.left;

      // Double tap detection (within 300ms)
      if (lastTapRef.current && (now - lastTapRef.current.time) < 300) {
        const width = rect.width;
        // Left 40% for backward, Right 40% for forward
        if (x < width * 0.4) {
          skipBackward();
          lastTapRef.current = null; // Reset to prevent triple tap
          return;
        } else if (x > width * 0.6) {
          skipForward();
          lastTapRef.current = null;
          return;
        }
      }

      lastTapRef.current = { time: now, x };

      // Mobile behavior: toggle controls visibility
      if (showControls) {
        setShowControls(false);
        setShowSubtitlesMenu(false);
        setShowSpeedMenu(false);
        if (hideControlsTimeoutRef.current) {
          clearTimeout(hideControlsTimeoutRef.current);
        }
      } else {
        setShowControls(true);
        resetControlsTimer();
      }
    } else {
      // Desktop behavior: play/pause
      togglePlay();
    }
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    e.stopPropagation(); // Prevent bubbling to handleActivity which double-toggles
    if (!isMobileWindow) return;
    longPressTimerRef.current = window.setTimeout(() => {
      if (videoRef.current && isPlaying) {
        isLongPressActiveRef.current = true;
        videoRef.current.playbackRate = 2;
        setIs2xPressing(true);
        if ('vibrate' in navigator) navigator.vibrate(50);
      }
    }, 500);
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    e.stopPropagation(); // Prevent bubbling to handleActivity
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }

    if (isLongPressActiveRef.current) {
      isLongPressActiveRef.current = false;
      if (videoRef.current) {
        videoRef.current.playbackRate = playbackSpeed;
        setIs2xPressing(false);
      }
      e.preventDefault();
    }
  };

  const handleVideoError = () => {
    // Suppress native error events when hls.js is in control —
    // the video element has no src initially, so browsers fire a spurious error.
    if (hlsManagedRef.current) return;
    setVideoError("The video format is not supported or the source link is invalid.");
    setIsPlaying(false);
    setIsLoading(false);
  };

  const handleTimeUpdate = () => {
    if (videoRef.current && !isScrubbing) {
      const time = videoRef.current.currentTime;
      setCurrentTime(time);

      // Determine when to trigger the credits mode
      let shouldShowRecommendation = false;

      // Custom trigger points for musical clips (seconds)
      const movieTriggers: Record<string, number> = {
        'minsan': 296,                 // 4:56
        'tindahan-ni-aling-nena': 353,   // 5:53
        'alapaap-overdrive': 357,       // 5:57
        'spoliarium-graduation': 328,    // 5:28
        'pare-ko': 395,                 // 6:35
        'tama-ka-ligaya': 293,          // 4:53
        'ang-huling-el-bimbo': 680,     // 11:20
        'bukang-liwayway-takipsilim': 760 // 12:40
      };

      if (movie?.id === 'ang-huling-el-bimbo-play' || movie?.id === 'ang-huling-el-bimbo-play-xray' || movie?.id === 'f1' || movie?.id === 'eb1') {
        const floorTime = Math.floor(time);

        // Age Rating Timestamps trigger
        if (EL_BIMBO_RATING_TIMESTAMPS.includes(floorTime) && lastTriggeredRatingRef.current !== floorTime) {
          lastTriggeredRatingRef.current = floorTime;
          triggerRating();
        }

        // Synced lyrics auto-popup triggers for Ang Huling El Bimbo
        const remaining = duration > 0 ? Math.floor(duration - time) : null;

        // 1. Minsan: at -48:58 (remaining ~2938s, or elapsed ~60s - 65s)
        const isRemainingTime4858 = remaining !== null && remaining <= 2940 && remaining >= 2936;
        const isElapsedMinsanStart = floorTime >= 60 && floorTime <= 65;
        if ((isRemainingTime4858 || isElapsedMinsanStart) && !poppedSongsRef.current.has('minsan') && !dismissedSongsRef.current.has('minsan')) {
          poppedSongsRef.current.add('minsan');
          setShowSyncedLyrics(true);
        } else if (time < 45) {
          poppedSongsRef.current.delete('minsan');
          dismissedSongsRef.current.delete('minsan');
        }

        // 2. Tindahan ni Aling Nena: at -43:51 (remaining ~2631s, or elapsed ~367s - 372s)
        const isRemainingTime4351 = remaining !== null && remaining <= 2633 && remaining >= 2629;
        const isElapsedTindahanStart = floorTime >= 367 && floorTime <= 372;
        if ((isRemainingTime4351 || isElapsedTindahanStart) && !poppedSongsRef.current.has('tindahan') && !dismissedSongsRef.current.has('tindahan')) {
          poppedSongsRef.current.add('tindahan');
          setShowSyncedLyrics(true);
        } else if (time >= 45 && time < 340) {
          poppedSongsRef.current.delete('tindahan');
          dismissedSongsRef.current.delete('tindahan');
        }

        // Active song parameters based on playback timestamp
        const activeTrack = getActiveSongTrack(time, isStandaloneMinsan, isStandaloneTindahan);

        if (activeTrack) {
          if (currentSongIdRef.current !== activeTrack.id && videoAmLyricsRef.current) {
            currentSongIdRef.current = activeTrack.id;
            videoAmLyricsRef.current.ttml = activeTrack.ttml;
            videoAmLyricsRef.current.setAttribute('song-title', activeTrack.title);
            videoAmLyricsRef.current.setAttribute('song-artist', 'Eraserheads');
            injectShadowRootLiftStyles(videoAmLyricsRef.current.shadowRoot);
          }

          // Continuously update am-lyrics currentTime during playback
          if (showSyncedLyrics && videoAmLyricsRef.current) {
            const songTimeSeconds = Math.max(0, time - activeTrack.offset);
            videoAmLyricsRef.current.currentTime = Math.round(songTimeSeconds * 1000);
          }
        }
      }

      if (movie?.endCreditsTime !== undefined && movie.endCreditsTime !== null && movie.endCreditsTime > 0) {
        shouldShowRecommendation = time >= movie.endCreditsTime;
      } else if (movie?.id && movieTriggers[movie.id]) {
        shouldShowRecommendation = time >= movieTriggers[movie.id];
      } else if (movie?.id === 'ang-huling-el-bimbo-play' || movie?.id === 'ang-huling-el-bimbo-play-xray' || movie?.id === 'f1' || movie?.id === 'eb1') {
        // Fallback to static 48:30 if endCreditsTime is not defined in DB
        shouldShowRecommendation = time >= 2910;
      } else if (duration > 0 && (duration - time) <= 15) {
        // Default case: 15 seconds before the end
        shouldShowRecommendation = true;
      }

      if (shouldShowRecommendation && !dismissedRecommendation) {
        if (!showRecommendation) {
          setShowRecommendation(true);
        }
      } else {
        if (showRecommendation) {
          setShowRecommendation(false);
          setNextCountdown(10);
        }
      }
    }
  };


  const handleWaiting = () => {
    setIsLoading(true);
  };

  // Fires the instant actual playback begins — more reliable than waiting for
  // isPlaying React state to propagate. Clears the loading poster immediately.
  const handlePlaying = () => {
    setHasStartedPlaying(true);
    setIsPlaying(true);
    setIsLoading(false);
  };

  const handleCanPlay = () => {
    setIsLoading(false);
    // Execute any queued play intent (user tapped before hls.js was ready)
    if (playPendingRef.current && videoRef.current) {
      playPendingRef.current = false;
      videoRef.current.play()
        .then(() => setIsPlaying(true))
        .catch((err) => {
          console.error("Deferred play failed:", err);
          setIsPlaying(false);
        });
    }
  };

  const handleLoadedMetadata = () => {
    if (videoRef.current) {
      setDuration(videoRef.current.duration);
      setVideoError(null); // Clear any early errors if metadata successfully loaded
      setIsLoading(false);
    }
  };

  const skipForward = () => {
    if (videoRef.current) {
      videoRef.current.currentTime += 10;
      triggerIndicator('forward');
    }
  };

  const skipBackward = () => {
    if (videoRef.current) {
      videoRef.current.currentTime -= 10;
      triggerIndicator('backward');
    }
  };

  const toggleMute = () => {
    if (videoRef.current) {
      videoRef.current.muted = !isMuted;
      setIsMuted(!isMuted);
    }
  };

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    setVolume(val);
    if (videoRef.current) {
      videoRef.current.volume = val;
      if (val === 0) {
        setIsMuted(true);
        videoRef.current.muted = true;
      } else {
        setIsMuted(false);
        videoRef.current.muted = false;
      }
    }
  };



  const toggleFullscreen = async () => {
    if (!document.fullscreenElement) {
      if (containerRef.current?.requestFullscreen) {
        await containerRef.current.requestFullscreen();
      }
    } else {
      if (document.exitFullscreen) {
        await document.exitFullscreen();
      }
    }
  };

  const handleSpeedChange = (speed: number) => {
    setPlaybackSpeed(speed);
    if (videoRef.current) {
      videoRef.current.playbackRate = speed;
    }
    setShowSpeedMenu(false);
  };

  const handleSubtitleChange = (index: number) => {
    setActiveSubtitle(index);
    if (videoRef.current) {
      const tracks = videoRef.current.textTracks;
      for (let i = 0; i < tracks.length; i++) {
        tracks[i].mode = 'hidden';
      }
    }
  };

  const handleAudioTrackChange = (index: number) => {
    if (hlsRef.current) {
      hlsRef.current.audioTrack = index;
      setActiveAudioTrack(index);
    }
  };



  // Shared seek calculation: pure linear from wrapper rect.
  // Both the hover tooltip AND clicking use this same formula → they always match.
  const seekFromEvent = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!duration) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));

    let time;
    if (sharedClip) {
      // Scale click to be within the clip boundaries
      time = sharedClip.start + (pct * (sharedClip.end - sharedClip.start));
    } else {
      time = pct * duration;
    }

    if (videoRef.current) videoRef.current.currentTime = time;
    setCurrentTime(time);
  };

  const lastPreviewTimeRef = useRef(0);

  const updatePreview = (clientX: number, target: HTMLElement) => {
    if (!duration || !movie) return;
    const rect = target.getBoundingClientRect();
    let pct = (clientX - rect.left) / rect.width;
    pct = Math.max(0, Math.min(1, pct));

    let time;
    if (sharedClip) {
      // Only show preview within the clip boundaries
      time = sharedClip.start + (pct * (sharedClip.end - sharedClip.start));
    } else {
      time = pct * duration;
    }

    lastPreviewTimeRef.current = time; // track for touch end

    const cursorPx = pct * rect.width;
    const thumbnailWidth = isMobileWindow ? 180 : 240; // smaller on mobile
    const halfWidth = thumbnailWidth / 2;
    const clampedPx = Math.max(halfWidth, Math.min(rect.width - halfWidth, cursorPx));

    setPreviewPos((clampedPx / rect.width) * 100);
    setHoverLinePos(pct * 100);
    setPreviewTime(time);
    setIsScrubbing(true);
    isScrubbingRef.current = true;
    setShowControls(true);
    if (hideControlsTimeoutRef.current) {
      clearTimeout(hideControlsTimeoutRef.current);
    }

    // For mobile, visually move the progress bar thumb while dragging
    if (isMobileWindow) {
      setCurrentTime(time);
    }

    setShowPreview(true);

    if (previewVideoRef.current) {
      if (seekDebounceRef.current) window.clearTimeout(seekDebounceRef.current);
      seekDebounceRef.current = window.setTimeout(() => {
        if (previewVideoRef.current) previewVideoRef.current.currentTime = time;
      }, 60);
    }
  };

  const handleTimelineMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    updatePreview(e.clientX, e.currentTarget);
  };

  const handleTimelineTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    updatePreview(e.touches[0].clientX, e.currentTarget);
  };

  const handleTimelineTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    updatePreview(e.touches[0].clientX, e.currentTarget);
  };

  const handleTimelineMouseLeave = (e: React.MouseEvent<HTMLDivElement>) => {
    // Only hide when leaving the wrapper entirely, not when moving into overlay children.
    const related = e.relatedTarget as Node | null;
    if (related && e.currentTarget.contains(related)) return;
    setShowPreview(false);
    setIsScrubbing(false);
    isScrubbingRef.current = false;
    resetControlsTimer();
  };

  const handleTimelineTouchEnd = () => {
    setShowPreview(false);
    setIsScrubbing(false);
    isScrubbingRef.current = false;
    // Seek main video on release
    if (videoRef.current) {
      const finalTime = lastPreviewTimeRef.current;
      videoRef.current.currentTime = finalTime;
      setCurrentTime(finalTime);
    }
    resetControlsTimer();
  };

  const formatTime = (time: number) => {
    const clamped = Math.max(0, time);
    const hours = Math.floor(clamped / 3600);
    const minutes = Math.floor((clamped % 3600) / 60);
    const seconds = Math.floor(clamped % 60);
    if (hours > 0) {
      return `${hours}:${minutes < 10 ? '0' : ''}${minutes}:${seconds < 10 ? '0' : ''}${seconds}`;
    }
    return `${minutes}:${seconds < 10 ? '0' : ''}${seconds}`;
  };

  const handleVideoEnded = () => {
    setIsPlaying(false);
    // Show the recommendation overlay when the video fully ends, 
    // giving the user another chance to watch the next movie even if they previously dismissed it to watch credits.
    if (!showRecommendation) {
      setDismissedRecommendation(false);
      setNextCountdown(10);
      setShowRecommendation(true);
    }
  };

  const skipPoints = useMemo(() => {
    // Dynamic Skip Intro from DB
    if (movie?.skipIntroStart !== undefined && movie?.skipIntroEnd !== undefined && movie.skipIntroEnd > 0) {
      return [{ start: movie.skipIntroStart, end: movie.skipIntroEnd, skipTo: movie.skipIntroEnd, label: "Skip Intro" }];
    }

    // Special past stream
    if (movie?.id === 'after-hours') {
      if (location.state?.episodeTitle?.includes('April 20, 2026')) {
        return [
          { start: 0.1, end: 188, skipTo: 188, label: "Skip Intro" },
          { start: 3150, end: 3226, skipTo: 3226, label: "Skip" } // 52:30 to 53:46
        ];
      }
      return [];
    }

    if (movie?.id === 'bukang-liwayway-takipsilim') {
      return [{ start: 0.1, end: 29, skipTo: 29, label: "Skip Intro" }];
    }

    // Normal skips
    const skipLogoIds = ['f1', 'eb1', 'f4', 'f5'];
    if (movie?.id && skipLogoIds.includes(movie.id)) {
      return [{ start: 0.1, end: 10, skipTo: 10, label: "Skip Logo" }];
    }

    // No skip for short musical clips/performances
    const noSkipIds = [
      'f2',
      'minsan',
      'tindahan-ni-aling-nena',
      'alapaap-overdrive',
      'spoliarium-graduation',
      'pare-ko',
      'tama-ka-ligaya',
      'ang-huling-el-bimbo'
    ];
    if (movie?.id && noSkipIds.includes(movie.id)) {
      return [];
    }

    // Default 30s skip for others
    return [{ start: 0.1, end: 30, skipTo: 30, label: "Skip Intro" }];
  }, [movie?.id, movie?.skipIntroStart, movie?.skipIntroEnd, location.state?.episodeTitle]);

  const activeSkipPoint = skipPoints.find(p => currentTime >= p.start && currentTime < p.end);
  const recentlyPassedSkipPoint = skipPoints.find(p => currentTime >= p.end && currentTime < p.end + 3);


  if (isDbMovieLoading || !movie) {
    return (
      <div style={{ width: '100vw', height: '100vh', backgroundColor: '#000', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ color: '#fff', opacity: 0.5 }}>Loading...</div>
      </div>
    );
  }

  if (movie && movie.id && movie.id.startsWith('tmdb-')) {
    return (
      <VidrockPlayer
        movie={movie as Movie}
        onBack={() => navigate(-1)}
        locationState={location.state}
      />
    );
  }

  return (
    <div
      ref={containerRef}
      className={`video-player-container ${showControls || isScrubbing ? 'show-controls' : ''} ${isPlaying ? 'is-playing' : 'is-paused'} ${!isMobileWindow ? 'desktop-player' : 'mobile-player'} ${isClippingMode ? 'clipping-mode' : ''} ${showXRay && !isExpandingTrailer && !showRecommendation && isPortrait && isMobileWindow ? 'portrait-xray-mode' : ''}`}
    >

      {/* GPU Accelerated Ambient Glow - Mobile Portrait Only to preserve landscape performance */}
      {isPortrait && (
        <div
          className="ambient-glow"
          style={{ backgroundColor: ambientColor }}
        />
      )}

      {/* Hidden canvas for color sampling */}
      <canvas ref={canvasRef} width="1" height="1" style={{ display: 'none' }} />

      {/* ── Old "Next Up" Recommendation Overlays (shows during countdown) ── */}
      {showRecommendation && nextMovie && (
        <>
          {/* Desktop Layout */}
          <div className={`next-up-overlay desktop-recommendation-overlay ${isExpandingTrailer ? 'trailer-expanding' : ''}`}>
            <img src={nextMovie.banner || nextMovie.cardBanner || nextMovie.thumbnail} className="next-up-bg" alt="Next Up Background" />
            <div className="next-up-gradient"></div>
            <div className="next-up-content">
              {nextMovie.logo ? (
                <img src={nextMovie.logo} className="next-up-logo" alt={nextMovie.title} />
              ) : (
                <h2 className="next-up-title-text">{nextMovie.title}</h2>
              )}
              <p className="next-up-desc">{nextMovie.description}</p>
              <div className="next-up-buttons">
                <button
                  className="next-play-btn"
                  onClick={() => navigate(`/watch/${nextMovie.id}`)}
                >
                  <Play size={20} fill="black" /> Play
                </button>
                <button
                  className="next-trailer-btn"
                  onClick={() => setIsExpandingTrailer(true)}
                >
                  <Play size={20} fill="white" /> Trailer in {nextCountdown}
                </button>
              </div>
            </div>
          </div>

          {/* Mobile Thumbnail Layout */}
          <div
            className={`mobile-recommendations-overlay ${isExpandingTrailer ? 'trailer-expanding' : ''}`}
            onClick={(e) => {
              if (e.target === e.currentTarget) handleDismissRecommendation();
            }}
          >
            <div
              className="mobile-recommendations-header-area"
              onClick={(e) => {
                if (e.target === e.currentTarget) handleDismissRecommendation();
              }}
            >
              <button className="mobile-recommendations-back" onClick={handleDismissRecommendation}>
                <ArrowLeft size={24} color="white" />
              </button>
            </div>
            <div
              className="mobile-recommendations-content"
              onClick={(e) => {
                if (e.target === e.currentTarget) handleDismissRecommendation();
              }}
            >
              <h3 className="mobile-recommendations-title">Check out these recommendations</h3>
              <p className="mobile-recommendations-subtitle">
                Preview in {nextCountdown} seconds
              </p>
              <div
                className="mobile-recommendations-grid"
                onClick={(e) => e.stopPropagation()} // prevent grid area from closing
              >
                {nextThreeMovies.map((m) => (
                  <div
                    key={m.id}
                    className="mobile-recommendation-card"
                    onClick={() => navigate(`/watch/${m.id}`)}
                  >
                    <img src={m.thumbnail || m.mobileThumbnail || m.cardBanner} alt={m.title} loading="lazy" />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}

      {/* ── Inline Trailer Overlay (TrailerPlayer look) — shows when countdown hits 0 ── */}
      {isExpandingTrailer && activeNextMovie && (
        <div className={`inline-trailer-overlay inline-trailer-overlay--visible ${isBannerSwitching ? 'banner-switching' : ''}`}>
          {/* Seamless Mobile Expansion: Render banner and video together for cross-fade */}
          <img
            src={activeNextMovie.banner || activeNextMovie.mobileCardBanner || activeNextMovie.cardBanner || activeNextMovie.thumbnail}
            className={`inline-trailer-banner ${isMobileWindow ? 'mobile-expand-animation' : ''} ${isTrailerActuallyPlaying ? 'fade-out' : ''} ${isBannerSwitching ? 'banner-switching-fade' : ''}`}
            alt=""
          />

          {/* Render trailer video. On desktop it shows immediately, on mobile it fades in after banner expansion. */}
          {activeNextMovie.trailerUrl && (!isMobileWindow || isExpandingTrailer) && (
            <video
              ref={trailerVideoRef}
              key={activeNextMovie.trailerUrl} /* <--- Forces clean remount on URL change */
              src={activeNextMovie.trailerUrl} /* <--- Move src here */
              className={`inline-trailer-video ${isTrailerVideoVisible ? 'fade-in' : 'hidden-video'}`}
              playsInline
              autoPlay={false}
              muted={false}
              onTimeUpdate={handleTrailerTimeUpdate}
              onEnded={handleTrailerEnded}
              onPlaying={() => setIsTrailerActuallyPlaying(true)}
            />
          )}

          {/* Bottom-right/left gradient overlay to ensure text/buttons remain readable over bright trailers/banners */}
          <div className="inline-trailer-gradient" />

          {/* Trailer Subtitle Overlay */}
          {currentTrailerSubtitle && isTrailerVideoVisible && (
            <div
              className="inline-trailer-subtitle-overlay"
              style={{
                position: 'absolute',
                bottom: isMobileWindow ? '12%' : '7%',
                left: '50%',
                transform: 'translateX(-50%)',
                width: '90%',
                textAlign: 'center',
                zIndex: 60,
                pointerEvents: 'none',
                transition: 'bottom 0.3s ease-in-out'
              }}
            >
              <div
                className="inline-trailer-subtitle-text"
                style={{
                  color: 'white',
                  fontSize: isMobileWindow ? (isPortrait ? '0.85rem' : '1.1rem') : '2.2rem',
                  fontWeight: 600,
                  textShadow: '0 2px 4px rgba(0,0,0,0.8), 0 0 10px rgba(0,0,0,0.5)',
                  lineHeight: 1.2
                }}
              >
                {currentTrailerSubtitle.split('\n').map((line, idx, arr) => (
                  <span key={idx}>{line}{idx !== arr.length - 1 && <br />}</span>
                ))}
              </div>
            </div>
          )}

          {/* Top: Back to Browse (Desktop) or X Close (Mobile) */}
          <div
            className={`inline-trailer-back ${isMobileWindow ? 'mobile-close-btn' : ''}`}
            onClick={() => {
              if (isMobileWindow) {
                handleDismissRecommendation();
                if (videoRef.current) {
                  videoRef.current.volume = 1;
                  videoRef.current.play().catch(() => { });
                }
              } else {
                navigate('/browse');
              }
            }}
          >
            {isMobileWindow ? (
              <div className="inline-trailer-close-circle">
                <X size={24} color="black" strokeWidth={2.5} />
              </div>
            ) : (
              <>
                <div className="inline-trailer-back-circle">
                  <ArrowLeft size={22} color="white" strokeWidth={2.5} />
                </div>
                <span className="inline-trailer-back-label">Back to Browse</span>
              </>
            )}
          </div>

          {/* Bottom Branding (Desktop Right, Mobile Left) */}
          <div className={`inline-trailer-branding ${isMobileWindow ? 'mobile-trailer-branding' : ''} ${!isTrailerVideoVisible ? 'static-banner-state' : ''} ${isBannerSwitching ? 'banner-switching-fade' : ''} fade-in-actions`}>
            {activeNextMovie.logo ? (
              <img src={activeNextMovie.logo} alt={activeNextMovie.title} className="inline-trailer-logo" />
            ) : (
              <h2 className="inline-trailer-title">{activeNextMovie.title}</h2>
            )}

            {/* Description (Desktop only, transitions handled by CSS) */}
            {!isMobileWindow && <p className="inline-trailer-desc">{activeNextMovie.description}</p>}

            <div className="inline-trailer-actions">
              <button
                className="inline-trailer-btn inline-trailer-btn--play"
                onClick={() => navigate(`/watch/${activeNextMovie.id}`)}
              >
                <Play size={17} fill="black" color="black" /> Play
              </button>
              {isMobileWindow ? (
                <button className="inline-trailer-btn inline-trailer-btn--mylist">
                  <Plus size={18} color="white" strokeWidth={2.5} /> My List
                </button>
              ) : (
                <button
                  className="inline-trailer-btn inline-trailer-btn--info"
                  onClick={() => {
                    if (activeNextMovie.id === 'f2') navigate('/minsan');
                    else if (activeNextMovie.id === 'f1' || activeNextMovie.id === 'eb1') navigate('/ang-huling-el-bimbo-play');
                    else navigate('/browse');
                  }}
                >
                  <Info size={17} /> More Info
                </button>
              )}
            </div>
            
            {/* Mobile Circle Indicators */}
            {isMobileWindow && (
              <div className="mobile-trailer-indicators">
                {nextThreeMovies.map((_, idx) => (
                  <div 
                    key={idx} 
                    className={`trailer-indicator ${idx === activeTrailerIndex ? 'active' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setActiveTrailerIndex(idx);
                    }}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Age Rating Overlay - Netflix Style (Placed at root for absolute 0,0 alignment) */}
      <div className={`age-rating-overlay${showXRay && !isExpandingTrailer && !showRecommendation ? ' age-rating-overlay--xray' : ''} ${ratingRemainingTime > 0 && !showRecommendation && !isExpandingTrailer ? 'show' : (hasShownRatingRef.current ? 'hide' : '')}`}>
        <div className="age-rating-content">
          <h4 className="age-rating-main">RATED {movie.ageRating}</h4>
          {movie.contentWarnings && movie.contentWarnings.length > 0 && (
            <p className="age-rating-warnings">
              {movie.contentWarnings.join(', ')}
            </p>
          )}
        </div>
      </div>

      <div className={`video-stage-wrapper ${showRecommendation ? 'credits-shrink' : ''} ${isExpandingTrailer ? 'trailer-expanding' : ''} ${isClippingMode ? 'clipping-active' : ''} ${showAllPanel ? 'xray-all-open' : ''}`}>
        {/* Rate overlay inside the shrunken frame */}
        {showRecommendation && !isExpandingTrailer && !isMobileWindow && (
          <div className="rate-shrunken-video">
            <span className="rate-text">Rate:</span>
            <button className="rate-btn"><ThumbsUp size={16} color="white" /></button>
          </div>
        )}

        {/* Loading Poster Overlay */}
        {(movie?.banner || movie?.thumbnail) && (
          <img
            src={movie.banner || movie.thumbnail}
            alt="Loading poster"
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              zIndex: 15,
              opacity: hasStartedPlaying ? 0 : 1,
              transition: 'opacity 0.4s ease',
              pointerEvents: 'none'
            }}
          />
        )}
        <video
          ref={videoRef}
          playsInline
          webkit-playsinline="true"
          controlsList="nodownload nofullscreen noplaybackrate"
          disablePictureInPicture
          {...(!isNativePlayer ? { crossOrigin: 'anonymous' } : {})}
          className="video-element"
          style={{ willChange: 'transform, opacity', transform: 'translateZ(0)' }}
          onTimeUpdate={handleTimeUpdate}
          onLoadedMetadata={handleLoadedMetadata}
          onWaiting={handleWaiting}
          onCanPlay={handleCanPlay}
          onPlaying={handlePlaying}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onClick={handleVideoClick}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchEnd}
          onContextMenu={(e) => e.preventDefault()}
          onError={handleVideoError}
          onEnded={handleVideoEnded}
        >
          {/* Subtitles handled by custom overlay */}
        </video>

        {/* Custom Subtitle Overlay — rendered BEFORE pause-info so that the pause gradient (z-index:200) correctly paints on top */}
        {activeSubtitle !== -1 && movie?.subtitles && parsedSubtitles[movie.subtitles[activeSubtitle]?.url] && (
          <div className={`custom-subtitle-overlay-container ${!isPlaying ? 'player-paused' : ''}`}>
            {(() => {
              const filteredCues = parsedSubtitles[movie.subtitles[activeSubtitle].url]
                .filter(cue => {
                  // VOD_SUBTITLE_LATENCY compensates for HLS encoding delay baked into the recording.
                  // Positive value = show subtitles this many seconds earlier. Tune as needed.
                  const VOD_SUBTITLE_LATENCY = movie?.id === 'after-hours' ? 15 : 0;
                  const adjustedTime = currentTime - subtitleTimeOffset + VOD_SUBTITLE_LATENCY;
                  return isInSubtitleProgram && adjustedTime >= cue.start && adjustedTime <= cue.end;
                })
                // Drop blank/whitespace-only cues that create phantom space
                .filter(cue => cue.text.trim() !== '');

              // For karaoke or positioned subtitles, show all overlapping cues to handle multiple alignments
              // For regular subtitles, use the latest one to prevent stacking
              const hasKaraoke = filteredCues.some(c => c.isKaraoke);
              const hasPositionedGroup = filteredCues.some(c => c.position !== undefined || c.line !== undefined || c.align !== undefined);
              const cuesToShow = (hasKaraoke || hasPositionedGroup) ? filteredCues : filteredCues.sort((a, b) => a.start - b.start).slice(-1);

              return cuesToShow.map((cue, idx) => {
                const hasPosition = cue.position !== undefined;
                const hasAlign = cue.align !== undefined;
                const hasLine = cue.line !== undefined;
                const isPositioned = hasPosition || hasLine || hasAlign;

                const style: React.CSSProperties = isPositioned ? {
                  position: 'absolute',
                  zIndex: 40
                } : {};

                if (isPositioned) {
                  let align = cue.align || 'center';
                  let posValue = 50;

                  if (hasPosition) {
                    posValue = parseFloat(cue.position!);
                  } else {
                    if (align === 'start' || align === 'left') posValue = 5;
                    else if (align === 'end' || align === 'right') posValue = 95;
                  }

                  style.left = posValue + '%';

                  if (align === 'start' || align === 'left') {
                    style.transform = 'none';
                    style.textAlign = 'left';
                    if (posValue < 2) style.left = '2%';
                  } else if (align === 'end' || align === 'right') {
                    style.transform = 'translateX(-100%)';
                    style.textAlign = 'right';
                    if (posValue > 98) style.left = '98%';
                  } else {
                    style.transform = 'translateX(-50%)';
                    style.textAlign = 'center';
                  }

                  style.width = 'max-content';
                  style.whiteSpace = 'pre-wrap';

                  if (hasLine) {
                    if (cue.line!.includes('%')) {
                      style.bottom = (100 - parseFloat(cue.line!)) + '%';
                    } else {
                      style.bottom = (parseFloat(cue.line!) * 1.5 + 5) + '%';
                    }
                  } else {
                    style.bottom = '0';
                  }
                }

                return (
                  <div
                    key={`${cue.start}-${idx}`}
                    className={`custom-subtitle-text ${isPositioned ? 'is-positioned' : ''}`}
                    style={style}
                  >
                    {cue.isKaraoke ? (
                      renderKaraokeSubtitle(cue.text.trim(), movie?.id)
                    ) : (
                      cue.text.trim().split('\n').map((line, i, arr) => (
                        <span key={i}>
                          {line}
                          {i !== arr.length - 1 && <br />}
                        </span>
                      ))
                    )}
                  </div>
                );
              });
            })()}
          </div>
        )}

        {/* Pause Info Overlay (Amazon/Netflix Style) — rendered AFTER subtitle so z-index:200 wins */}
        {shouldRenderBranding && (
          <div className={`player-pause-info ${isBrandingExiting ? 'exit' : ''} ${showXRay && isXRayExpanded && !showAllPanel && !isPortrait ? 'xray-shift' : ''}`}>
            <div className="pause-info-content">
              {!isMobileWindow && (
                <>
                  {movie?.logo ? (
                    <img src={movie.logo} alt={movie.title} className="pause-info-logo" />
                  ) : (
                    <h2 className="pause-info-title">
                      {movie?.id === 'after-hours'
                        ? `After Hours${location.state?.episodeTitle ? `: ${location.state.episodeTitle}` : ''}`
                        : title}
                    </h2>
                  )}
                  <p className="pause-info-description">
                    {movie?.description}
                  </p>
                </>
              )}
            </div>
          </div>
        )}




        {/* 2X Speed Indicator */}
        {is2xPressing && isMobileWindow && (
          <div className="speed-2x-indicator">
            <div className="speed-2x-pill">
              <FastForward size={16} fill="white" strokeWidth={0} />
              <span>2X Speed</span>
            </div>
          </div>
        )}

        {/* Playback Indicators Overlay (Bubble Pop-up) - Filtered to only show for Play/Pause */}
        {activeIndicator && (activeIndicator.type === 'play' || activeIndicator.type === 'pause') && (
          <div className={`playback-indicator playback-indicator--${activeIndicator.type}`} key={activeIndicator.key}>
            <div className="indicator-icon-wrapper">
              {activeIndicator.type === 'play' && <Play size={64} fill="currentColor" />}
              {activeIndicator.type === 'pause' && <Pause size={64} fill="currentColor" />}
            </div>
          </div>
        )}

        {/* Clip Editor Inner Buttons Overlay */}
        {isClippingMode && (
          <>
            <button className="clip-inner-btn clip-inner-play" onClick={(e) => { e.stopPropagation(); togglePlay(); }}>
              {isPlaying ? <Pause size={28} fill="currentColor" strokeWidth={0.5} /> : <Play size={28} fill="currentColor" strokeWidth={0.5} />}
            </button>
            <button className="clip-inner-btn clip-inner-replay" onClick={(e) => {
              e.stopPropagation();
              if (videoRef.current) {
                videoRef.current.currentTime = clipStart;
                videoRef.current.play().catch(() => { });
                setIsPlaying(true);
              }
            }}>
              <RotateCcw size={28} />
            </button>
          </>
        )}

        {isLoading && (
          <div className="player-loading-overlay">
            <div className="loading-spinner"></div>
          </div>
        )}



        {/* X-Ray top-right back button (since the X-Ray panel covers the regular back button) */}
        {showXRay && !isPortrait && !isMobileWindow && !isExpandingTrailer && !showRecommendation && (
          <button className="xray-back-button" onClick={() => navigate(-1)} aria-label="Back">
            <ArrowLeft size={42} />
          </button>
        )}

        {/* Regular Center Mobile Controls */}
        <div className={`center-mobile-controls mobile-only ${showControls && !isLoading ? 'show' : ''}`}>
          <button
            className={`vplayer-control-btn center-action-btn ${activeIndicator?.type === 'backward' ? 'animate-spin-backward' : ''}`}
            onClick={skipBackward}
            key={`back-${activeIndicator?.type === 'backward' ? activeIndicator.key : 'idle'}`}
          >
            <RotateCcw size={36} />
            <span className="skip-text-inside">10</span>
          </button>

          <button
            className={`vplayer-control-btn center-play-btn ${(activeIndicator?.type === 'play' || activeIndicator?.type === 'pause') ? 'animate-pop' : ''}`}
            onClick={togglePlay}
            key={`play-${activeIndicator?.type === 'play' || activeIndicator?.type === 'pause' ? activeIndicator.key : 'idle'}`}
          >
            {isPlaying ? <Pause size={48} fill="currentColor" /> : <Play size={48} fill="currentColor" />}
          </button>

          <button
            className={`vplayer-control-btn center-action-btn ${activeIndicator?.type === 'forward' ? 'animate-spin-forward' : ''}`}
            onClick={skipForward}
            key={`fwd-${activeIndicator?.type === 'forward' ? activeIndicator.key : 'idle'}`}
          >
            <RotateCw size={36} />
            <span className="skip-text-inside">10</span>
          </button>
        </div>

        {/* X-Ray mobile-only top bar (title + fullscreen) */}
        {showXRay && !isExpandingTrailer && !showRecommendation && (
          <div className={`xray-mobile-top-bar mobile-only ${showControls ? 'show' : ''}`}>
            <button className="back-button" onClick={() => navigate(-1)} aria-label="Back" style={{ background: 'none', border: 'none', padding: '8px' }}>
              <ArrowLeft size={28} />
            </button>

            <div className="mobile-top-title" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flex: 1, minWidth: 0, padding: '0 10px' }}>
              <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', width: '100%', textAlign: 'center' }}>
                {movie?.id === 'after-hours'
                  ? `After Hours${location.state?.episodeTitle ? `: ${location.state.episodeTitle}` : ''}`
                  : title}
              </span>
              {currentProgramTitle && (
                <span style={{ fontSize: '0.7rem', color: '#ccc', fontWeight: 'normal', marginTop: '2px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', width: '100%', textAlign: 'center' }}>
                  {currentProgramTitle}
                </span>
              )}
            </div>
            <div className="top-right-controls" style={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
              <button className="flag-button xray-fullscreen-btn" onClick={toggleFullscreen} aria-label="Toggle fullscreen">
                {isFullscreen ? <Minimize size={24} /> : <Maximize size={24} />}
              </button>
            </div>
          </div>
        )}

        {/* Top Bar Navigation */}
        {!showXRay && (
          <div className="player-top-bar">
            <button className="back-button" onClick={() => navigate(-1)}>
              <ArrowLeft size={42} />
            </button>

            {/* Mobile Title */}
            <div className="mobile-top-title mobile-only" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              <span>
                {movie?.id === 'after-hours'
                  ? `After Hours${location.state?.episodeTitle ? `: ${location.state.episodeTitle}` : ''}`
                  : title}
              </span>
              {currentProgramTitle && (
                <span style={{ fontSize: '0.8rem', color: '#ccc', fontWeight: 'normal', marginTop: '2px' }}>
                  {currentProgramTitle}
                </span>
              )}
            </div>

            <div className="top-right-controls">
              <button className="flag-button mobile-only" onClick={toggleFullscreen}>
                {isFullscreen ? <Minimize size={24} /> : <Maximize size={24} />}
              </button>
            </div>
          </div>
        )}

        {/* Skip Intro/Logo Button */}
        {(activeSkipPoint || recentlyPassedSkipPoint) && (
          <button
            className={`skip-intro-btn ${activeSkipPoint ? 'show' : 'hide'}`}
            onClick={() => {
              const target = activeSkipPoint || recentlyPassedSkipPoint;
              if (videoRef.current && target) videoRef.current.currentTime = target.skipTo;
            }}
          >
            {(activeSkipPoint || recentlyPassedSkipPoint)?.label}
          </button>
        )}

        {/* Controls Overlay */}
        <div className="player-controls-overlay">

          {/* Timeline */}
          <div className="timeline-container">
            <div
              className="timeline-track-wrapper"
              onMouseMove={handleTimelineMouseMove}
              onMouseDown={seekFromEvent}
              onMouseLeave={handleTimelineMouseLeave}
              onTouchMove={handleTimelineTouchMove}
              onTouchStart={handleTimelineTouchStart}
              onTouchEnd={handleTimelineTouchEnd}
              style={{ flex: 1, position: 'relative', display: 'flex', alignItems: 'center', marginRight: '15px', cursor: 'pointer' }}
            >
              {showPreview && (
                <div
                  className="hover-progress-line"
                  style={{
                    position: 'absolute',
                    left: `${hoverLinePos}%`,
                    width: '2px',
                    height: '8px',
                    top: '50%',
                    backgroundColor: 'white',
                    transform: 'translate(-50%, -50%)',
                    pointerEvents: 'none',
                    zIndex: 5
                  }}
                />
              )}
              <div
                className="seek-preview-overlay"
                style={{
                  left: `${previewPos}%`,
                  opacity: showPreview ? 1 : 0,
                  transform: `translateX(-50%) translateY(${showPreview ? '0' : '10px'})`,
                  pointerEvents: 'none',
                  zIndex: 10
                }}
              >
                <div className="seek-preview-frame">
                  {movie.spriteUrl && movie.spriteConfig ? (
                    <div
                      className="preview-sprite-element"
                      style={{
                        backgroundImage: `url(${movie.spriteUrl})`,
                        backgroundPosition: (() => {
                          const config = movie.spriteConfig;
                          const index = Math.floor(previewTime / config.interval);
                          const col = index % config.cols;
                          const row = Math.floor(index / config.cols);
                          const posX = config.cols > 1 ? (col / (config.cols - 1)) * 100 : 0;
                          const posY = config.rows > 1 ? (row / (config.rows - 1)) * 100 : 0;
                          return `${posX}% ${posY}%`;
                        })(),
                        backgroundSize: `${movie.spriteConfig.cols * 100}% ${movie.spriteConfig.rows * 100}%`
                      }}
                    />
                  ) : (
                    <video
                      ref={previewVideoRef}
                      className="preview-video-element"
                      muted
                      playsInline
                      preload="auto"
                    />
                  )}
                </div>
                <span className="seek-preview-time">{formatTime(previewTime)}</span>
              </div>
              <input
                ref={sliderRef}
                type="range"
                min="0"
                max={duration || 100}
                value={currentTime}
                onChange={() => {/* seeking handled by onMouseDown on wrapper */ }}
                className="timeline-slider"
                style={{
                  backgroundSize: `${(currentTime / Math.max(duration, 1)) * 100}% 100%`,
                  margin: 0,
                  pointerEvents: 'none' // wrapper handles all mouse events
                }}
              />
            </div>
            <span className="time-text">{formatTime(duration - currentTime)}</span>
          </div>

          {/* Bottom Control Bar */}
          <div className="bottom-controls">
            <div className="vplayer-controls-left desktop-only">
              <button className="vplayer-control-btn" onClick={togglePlay}>
                {isPlaying ? <Pause size={42} fill="currentColor" /> : <Play size={42} fill="currentColor" />}
              </button>
              <button className="vplayer-control-btn" onClick={skipBackward}>
                <RotateCcw size={38} />
                <span className="skip-text-inside">10</span>
              </button>
              <button className="vplayer-control-btn" onClick={skipForward}>
                <RotateCw size={38} />
                <span className="skip-text-inside">10</span>
              </button>

              <div className="vplayer-volume-container">
                <button className="vplayer-control-btn" onClick={toggleMute}>
                  {isMuted || volume === 0 ? <VolumeX size={42} /> : <Volume2 size={42} />}
                </button>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.01"
                  value={isMuted ? 0 : volume}
                  onChange={handleVolumeChange}
                  className="vplayer-volume-slider"
                  style={{ backgroundSize: `${(isMuted ? 0 : volume) * 100}% 100%` }}
                />
              </div>
            </div>

            {/* Title & Episode info (Desktop) */}
            <div className="title-info desktop-only">
              <span className="title-main">{movie?.id === 'after-hours' ? 'After Hours' : title}</span>
              {location.state?.episodeTitle && (
                <span className="title-episode">: {location.state.episodeTitle}</span>
              )}
              {currentProgramTitle && (
                <span className="title-program" style={{ color: '#aaa', fontWeight: 600, fontSize: '0.95rem', marginLeft: '12px', borderLeft: '1px solid rgba(255,255,255,0.3)', paddingLeft: '12px' }}>
                  {currentProgramTitle}
                </span>
              )}
            </div>

            <div className="vplayer-controls-right desktop-only">

              {/* Synced Lyrics Button (Ang Huling El Bimbo Play) */}
              {hasLyricsSupport && (
                <button
                  className={`vplayer-control-btn tooltip lyrics-toggle-btn ${showSyncedLyrics ? 'active-control' : ''}`}
                  onClick={toggleSyncedLyrics}
                  title={showSyncedLyrics ? "Hide Lyrics" : "Synced Lyrics"}
                  style={{ position: 'relative' }}
                >
                  <svg width="34" height="34" viewBox="0 0 24 24" fill={showSyncedLyrics ? "rgba(255,255,255,0.22)" : "none"} stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                    <line x1="8" y1="9" x2="13" y2="9" />
                    <line x1="8" y1="13" x2="16" y2="13" />
                  </svg>
                  {showSyncedLyrics && <span className="lyrics-active-dot" />}
                  <span className="tooltip-text">{showSyncedLyrics ? 'Hide Lyrics' : 'Synced Lyrics'}</span>
                </button>
              )}

              <div className="subtitles-wrapper">
                <button className="vplayer-control-btn with-label tooltip" onClick={() => { setShowSubtitlesMenu(!showSubtitlesMenu); setShowSpeedMenu(false); }}>
                  <MessageSquareText size={38} />
                  <span className="tooltip-text">Subtitles / Audio</span>
                </button>
                {showSubtitlesMenu && (
                  <div className="subtitles-menu">
                    <div className="menu-section">
                      <h4 className="menu-header">Audio</h4>
                      <div className="scrollable-list">
                        <ul className="menu-list">
                          {audioTracks.length > 0 ? (
                            audioTracks.map((track, idx) => (
                              <li
                                key={idx}
                                className={`menu-item ${activeAudioTrack === idx ? "active" : ""}`}
                                onClick={() => handleAudioTrackChange(idx)}
                              >
                                {activeAudioTrack === idx ? <Check size={20} className="check-icon" /> : <span className="spacer-icon" />}
                                <span>{
                                  track.name === 'audio_1' ? 'Filipino [Original]' :
                                    track.name === 'audio_2' ? 'Filipino [Surround 5.1]' :
                                      (track.name || `Track ${idx + 1}`)
                                }</span>
                              </li>
                            ))
                          ) : (
                            <li className="menu-item active">
                              <Check size={20} className="check-icon" />
                              <span>Filipino [Original]</span>
                            </li>
                          )}
                        </ul>
                      </div>
                    </div>

                    <div className="menu-section">
                      <h4 className="menu-header">Subtitles</h4>
                      <div className="scrollable-list">
                        <ul className="menu-list">
                          <li
                            className={`menu-item ${activeSubtitle === -1 ? "active" : ""}`}
                            onClick={() => handleSubtitleChange(-1)}
                          >
                            {activeSubtitle === -1 && <Check size={20} className="check-icon" />}
                            {activeSubtitle !== -1 && <span className="spacer-icon" />}
                            <span>Off</span>
                          </li>
                          {movie.subtitles?.map((sub, idx) => (
                            <li
                              key={idx}
                              className={`menu-item ${activeSubtitle === idx ? "active" : ""}`}
                              onClick={() => handleSubtitleChange(idx)}
                            >
                              {activeSubtitle === idx && <Check size={20} className="check-icon" />}
                              {activeSubtitle !== idx && <span className="spacer-icon" />}
                              <span>{sub.label}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="speed-wrapper" style={{ position: 'relative' }}>
                <button
                  className="vplayer-control-btn tooltip"
                  onClick={() => { setShowSpeedMenu(!showSpeedMenu); setShowSubtitlesMenu(false); }}
                >
                  <Gauge size={38} />
                  <span className="tooltip-text">Playback Speed</span>
                </button>

                {showSpeedMenu && (
                  <div className="speed-menu subtitles-menu speed-slider-popover">
                    <div className="speed-slider-container">
                      <h4>Playback Speed</h4>
                      <div className="speed-track-wrapper">
                        <div className="speed-track"></div>
                        <div className="speed-marks">
                          {[0.5, 0.75, 1, 1.5, 2].map(speed => (
                            <div
                              key={speed}
                              className={`speed-mark ${playbackSpeed === speed ? 'active' : ''}`}
                              onClick={() => handleSpeedChange(speed)}
                            >
                              <div className="speed-dot-outer">
                                <div className="speed-dot"></div>
                              </div>
                              <span className="speed-label">
                                {speed === 1 ? '1x (Normal)' : `${speed}x`}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>



              <button className="vplayer-control-btn tooltip" onClick={togglePiP}>
                <PictureInPicture2 size={38} />
                <span className="tooltip-text">{isPiP ? 'Exit PiP' : 'Mini Player'}</span>
              </button>

              <button className="vplayer-control-btn" onClick={toggleFullscreen}>
                {isFullscreen ? <Minimize size={42} /> : <Maximize size={42} />}
              </button>
            </div>
          </div>

          {/* Mobile Bottom Fixed Row */}
          <div className="mobile-bottom-row mobile-only">
            {hasLyricsSupport && (
              <div
                className={`mobile-bottom-btn ${showSyncedLyrics ? 'active' : ''}`}
                onClick={toggleSyncedLyrics}
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill={showSyncedLyrics ? "rgba(255,255,255,0.22)" : "none"} stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                  <line x1="8" y1="9" x2="13" y2="9" />
                  <line x1="8" y1="13" x2="16" y2="13" />
                </svg>
                <span>Lyrics</span>
              </div>
            )}
            <div className="mobile-bottom-btn" onClick={handleClipTrigger}>
              <Scissors size={20} />
              <span>Clip</span>
            </div>
            <div className="mobile-bottom-btn" onClick={() => { setShowSpeedMenu(true); setShowSubtitlesMenu(false); }}>
              <Gauge size={20} />
              <span>Speed ({playbackSpeed}x)</span>
            </div>
            <div className="mobile-bottom-btn" onClick={() => { setShowSubtitlesMenu(true); setShowSpeedMenu(false); }}>
              <MessageSquareText size={20} />
              <span>Audio & Subtitles</span>
            </div>
          </div>
        </div>
      </div>

      {/* Synced Lyrics Floating Pop-up Window for Ang Huling El Bimbo Play */}
      {showSyncedLyrics && hasLyricsSupport && (
        <div
          ref={lyricsPopupRef}
          className={`vplayer-synced-lyrics-popup ${lyricsPopupMode === 'center' && !lyricsDragPos ? 'is-centered' : 'is-corner'} ${lyricsDragPos ? 'is-dragged' : ''} ${mobilePullY > 0 ? 'is-pulling' : ''}`}
          style={{
            ...(lyricsDragPos ? {
              left: `${lyricsDragPos.x}px`,
              top: `${lyricsDragPos.y}px`,
              right: 'auto',
              bottom: 'auto',
              transform: 'none'
            } : {}),
            ...(mobilePullY > 0 ? {
              transform: `translateY(${mobilePullY}px)`,
              opacity: Math.max(0.3, 1 - mobilePullY / 250),
              transition: 'none'
            } : {})
          }}
          onTouchStart={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
        >
          {/* Mobile Pull Down Handle Indicator */}
          <div
            className="vplayer-lyrics-pull-indicator mobile-only"
            onTouchStart={handleHeaderTouchStart}
            onTouchMove={handleHeaderTouchMove}
            onTouchEnd={handleHeaderTouchEnd}
          >
            <span className="pull-indicator-bar" />
          </div>

          <div
            className="vplayer-lyrics-header"
            onMouseDown={handleLyricsHeaderMouseDown}
            onTouchStart={handleHeaderTouchStart}
            onTouchMove={handleHeaderTouchMove}
            onTouchEnd={handleHeaderTouchEnd}
            title="Drag to reposition popup"
          >
            {currentSong ? (
              <div className="vplayer-lyrics-song-meta">
                <img
                  src={currentSong.thumb}
                  onError={(e) => { (e.target as HTMLImageElement).src = currentSong.fallbackThumb; }}
                  alt={currentSong.title}
                  className="vplayer-lyrics-thumb"
                />
                <div className="vplayer-lyrics-title-group">
                  <div className="vplayer-lyrics-song-title">{currentSong.title}</div>
                  <div className="vplayer-lyrics-artist">{currentSong.artist}</div>
                </div>
              </div>
            ) : (
              <div className="vplayer-lyrics-song-meta is-idle">
                <div className="vplayer-lyrics-idle-icon-wrap">
                  <Music size={18} />
                </div>
                <div className="vplayer-lyrics-title-group">
                  <div className="vplayer-lyrics-song-title">Synced Lyrics</div>
                  <div className="vplayer-lyrics-artist">No music playing</div>
                </div>
              </div>
            )}

            <div className="vplayer-lyrics-header-actions">
              {currentSong ? (
                <div className="vplayer-lyrics-live-badge">
                  <span className="live-pulse-dot" />
                  <span>SYNCED</span>
                </div>
              ) : (
                <div className="vplayer-lyrics-standby-badge">
                  <span className="standby-dot" />
                  <span>IDLE</span>
                </div>
              )}

              <button
                className="vplayer-lyrics-mode-btn desktop-only"
                onClick={(e) => {
                  e.stopPropagation();
                  setLyricsDragPos(null);
                  setLyricsPopupMode(prev => prev === 'corner' ? 'center' : 'corner');
                }}
                title={lyricsPopupMode === 'corner' ? "Center popup" : "Dock to corner"}
                aria-label={lyricsPopupMode === 'corner' ? "Center popup" : "Dock to corner"}
              >
                {lyricsPopupMode === 'corner' ? <Maximize2 size={15} /> : <Minimize2 size={15} />}
              </button>
              <button
                className="vplayer-lyrics-close-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowSyncedLyrics(false);
                  if (currentSong) {
                    dismissedSongsRef.current.add(currentSong.id);
                  }
                  setLyricsDragPos(null);
                }}
                title="Close Lyrics"
                aria-label="Close Lyrics"
              >
                <X size={18} />
              </button>
            </div>
          </div>

          <div
            className="vplayer-lyrics-content"
            onWheel={() => {
              const el = videoAmLyricsRef.current as any;
              if (el && !el.isProgrammaticScroll && !el.isClickSeeking) {
                if (typeof el.handleUserScroll === 'function') {
                  el.handleUserScroll();
                } else if (typeof el.setUserScrolling === 'function') {
                  el.setUserScrolling(true);
                }
              }
            }}
          >
            {currentSong ? (
              <am-lyrics
                ref={videoAmLyricsRef}
                class="video-am-lyrics-player"
                song-title={currentSong.title}
                song-artist="Eraserheads"
                ttml={currentSong.ttml}
                highlight-color="#ffffff"
                line-motion="staggered"
                autoscroll
                interpolate
                hide-played-lines
              />
            ) : (
              <div className="vplayer-lyrics-empty-state">
                <div className="vplayer-lyrics-empty-disc-wrap">
                  <div className="vplayer-lyrics-empty-disc-ring">
                    <div className="vplayer-lyrics-empty-disc-inner">
                      <Music size={28} />
                    </div>
                  </div>
                  <div className="vplayer-lyrics-soundwaves">
                    <span className="wave-bar bar-1" />
                    <span className="wave-bar bar-2" />
                    <span className="wave-bar bar-3" />
                    <span className="wave-bar bar-4" />
                    <span className="wave-bar bar-5" />
                  </div>
                </div>
                <h3 className="vplayer-lyrics-empty-title">No music is currently playing</h3>
                <p className="vplayer-lyrics-empty-desc">
                  Lyrics will automatically sync and highlight when a song begins in the musical
                </p>
                <div className="vplayer-lyrics-empty-tracks-pill">
                  <span className="pill-dot" />
                  <span>Eraserheads • Live Musical Cast</span>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* X-Ray Panel Overlay (Moved outside stage to allow portrait below-video layout) */}
      {showXRay && movie?.xRay && !isExpandingTrailer && !showRecommendation && (
        <XRayPanel
          xRay={movie.xRay}
          currentTime={currentTime}
          isPortrait={isPortrait && isMobileWindow}
          onBack={() => navigate(-1)}
          onSeek={(t) => { if (videoRef.current) videoRef.current.currentTime = t; }}
          onShowAllChange={setShowAllPanel}
          onToggle={setIsXRayExpanded}
        />
      )}

      {/* Clip Editor Moment UI */}
      {isClippingMode && (
        <div className="clip-editor-ui">
          <div className="clip-header">
            <button className="clip-back-btn" onClick={() => {
              setIsClippingMode(false);
              if (videoRef.current) videoRef.current.play();
            }}>
              <ArrowLeft size={28} />
            </button>
            <h2 className="clip-title">Clip a Moment</h2>
            <button className="clip-save-btn" onClick={() => {
              setIsClippingMode(false);
              setShowShareMoment(true);
              if (videoRef.current) videoRef.current.pause();
              setIsPlaying(false);
            }}>Save</button>
          </div>

          <div className="clip-body-labels">
            <div className="clip-side clip-side-left">
              <span className="clip-label-green">Start</span>
              <span className="clip-time-large" ref={clipStartUIRef}>{formatTime(clipStart).replace(/^00:/, '')}</span>
            </div>

            <div className="clip-side clip-side-right">
              <span className="clip-label-red">End</span>
              <span className="clip-time-large" ref={clipEndUIRef}>{formatTime(clipEnd).replace(/^00:/, '')}</span>
            </div>
          </div>

          <div className="clip-duration-bottom" ref={clipDurationUIRef}>
            {formatTime(clipEnd - clipStart).replace(/^00:/, '')}
          </div>

          <div className="clip-timeline-scroll-container" ref={clipScrollContainerRef}>
            <div className="clip-timeline-bottom"
              ref={clipTrackRef}
              style={{ width: movie?.spriteConfig ? `${movie.spriteConfig!.cols * movie.spriteConfig!.rows * (45 * (16 / 9))}px` : '100%' }}
              onTouchMove={handleClipTouchMove}
              onTouchEnd={handleClipTouchEnd}
              onMouseMove={handleClipTouchMove}
              onMouseUp={handleClipTouchEnd}
              onMouseLeave={handleClipTouchEnd}
            >
              <div className="clip-track-bg" style={{ display: 'flex', overflow: 'hidden' }}>
                {movie?.spriteUrl && movie?.spriteConfig ? (
                  Array.from({ length: movie.spriteConfig!.cols * movie.spriteConfig!.rows }).map((_, i) => {
                    const col = i % movie.spriteConfig!.cols;
                    const row = Math.floor(i / movie.spriteConfig!.cols);
                    const posX = movie.spriteConfig!.cols > 1 ? (col / (movie.spriteConfig!.cols - 1)) * 100 : 0;
                    const posY = movie.spriteConfig!.rows > 1 ? (row / (movie.spriteConfig!.rows - 1)) * 100 : 0;
                    return (
                      <div key={i} style={{
                        width: `${45 * (16 / 9)}px`,
                        flexShrink: 0,
                        height: '100%',
                        backgroundImage: `url(${movie.spriteUrl})`,
                        backgroundPosition: `${posX}% ${posY}%`,
                        backgroundSize: `${movie.spriteConfig!.cols * 100}% ${movie.spriteConfig!.rows * 100}%`
                      }} />
                    );
                  })
                ) : null}
              </div>

              <div className="clip-track-progress" ref={clipProgressUIRef} style={{
                left: `${(clipStart / Math.max(duration, 1)) * 100}%`,
                right: `${100 - (clipEnd / Math.max(duration, 1)) * 100}%`
              }}>
                <div className="clip-playhead" style={{
                  left: `${((currentTime - clipStart) / Math.max(clipEnd - clipStart, 1)) * 100}%`
                }} />
              </div>

              <div
                className="clip-handle start-handle"
                ref={clipStartHandleUIRef}
                style={{ left: `${(clipStart / Math.max(duration, 1)) * 100}%` }}
                onTouchStart={(e) => { clipActiveHandleRef.current = 'start'; e.stopPropagation(); }}
                onMouseDown={() => clipActiveHandleRef.current = 'start'}
              >
                <div className="handle-chevron handle-chevron-left" />
                <div className="handle-chevron handle-chevron-right" />
              </div>
              <div
                className="clip-handle end-handle"
                ref={clipEndHandleUIRef}
                style={{ left: `${(clipEnd / Math.max(duration, 1)) * 100}%` }}
                onTouchStart={(e) => { clipActiveHandleRef.current = 'end'; e.stopPropagation(); }}
                onMouseDown={() => clipActiveHandleRef.current = 'end'}
              >
                <div className="handle-chevron handle-chevron-left" />
                <div className="handle-chevron handle-chevron-right" />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Share Moment Screen Overlay */}
      <div className={`share-moment-overlay ${showShareMoment ? 'show' : ''}`}>
        <div className="share-moment-header">
          <h2 className="share-moment-title">Share Moment</h2>
          <button className="share-moment-skip" onClick={() => {
            setShowShareMoment(false);
            if (videoRef.current) videoRef.current.play();
            setIsPlaying(true);
          }}>Skip</button>
        </div>

        <div className="share-moment-card">
          <img src={movie?.banner || movie?.thumbnail} className="share-moment-poster" alt={movie?.title} />
          <div className="share-moment-card-gradient"></div>
          <div className="share-moment-card-info">
            <h3 className="share-moment-movie-title">{movie?.title}</h3>
            <p className="share-moment-starts-at">Starts at {formatTime(clipStart).replace(/^00:/, '')}</p>
          </div>
        </div>

        <div className="share-moment-apps-container">
          <div className="share-moment-apps">
            <div className="share-app-btn">
              <div className="share-app-icon bg-whatsapp"><MessageCircle color="white" fill="white" /></div>
              <span>WhatsApp</span>
            </div>
            <div className="share-app-btn">
              <div className="share-app-icon bg-messages"><MessageSquareText color="white" fill="white" /></div>
              <span>Messages</span>
            </div>
            <div className="share-app-btn">
              <div className="share-app-icon bg-instagram"><Camera color="white" /></div>
              <span>Instagram<br />Stories</span>
            </div>
            <div className="share-app-btn">
              <div className="share-app-icon bg-messenger"><MessageCircle color="white" fill="white" /></div>
              <span>Messenger</span>
            </div>
            <div className="share-app-btn">
              <div className="share-app-icon bg-x"><X color="white" /></div>
              <span>X</span>
            </div>
            <div className="share-app-btn" onClick={!isSavingClip ? handleCopyLink : undefined} style={{ opacity: isSavingClip ? 0.6 : 1 }}>
              <div className={`share-app-icon bg-gray ${copyLinkDone ? 'copy-done' : ''}`}>
                {isSavingClip ? <div className="copy-spinner" /> : copyLinkDone ? <Check color="white" /> : <Copy color="white" />}
              </div>
              <span>{isSavingClip ? 'Saving…' : copyLinkDone ? 'Copied!' : 'Copy Link'}</span>
            </div>
            <div className="share-app-btn">
              <div className="share-app-icon bg-gray"><MoreHorizontal color="white" /></div>
              <span>More Options</span>
            </div>
          </div>
        </div>
      </div>

      {/* Shared Clip Banner */}
      {showSharedBanner && sharedClip && (
        <div className="shared-clip-banner">
          <div className="shared-clip-banner-inner">
            <div className="shared-clip-info">
              <Scissors size={16} />
              <div>
                <span className="shared-clip-label">Shared Moment</span>
                <span className="shared-clip-times">
                  {formatTime(sharedClip.start).replace(/^00:/, '')} – {formatTime(sharedClip.end).replace(/^00:/, '')}
                </span>
              </div>
            </div>
            <div className="shared-clip-actions">
              <button
                className="shared-clip-watch-full"
                onClick={() => {
                  setSharedClip(null);
                  setShowSharedBanner(false);
                  // strip the ?clip= param without reload
                  window.history.replaceState({}, '', window.location.pathname);
                }}
              >
                Watch Full Movie
              </button>
              <button
                className="shared-clip-dismiss"
                onClick={() => setShowSharedBanner(false)}
              >
                <X size={16} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Menu Backdrop */}
      <div
        className={`mobile-menu-backdrop ${(showSubtitlesMenu || showSpeedMenu) && isMobileWindow ? 'show' : ''}`}
        onClick={() => { setShowSubtitlesMenu(false); setShowSpeedMenu(false); }}
      />

      {/* Mobile Subtitles Bottom Sheet */}
      {isMobileWindow && showSubtitlesMenu && (
        <div className="mobile-bottom-sheet show">
          <div className="mobile-menu-handle" onClick={() => setShowSubtitlesMenu(false)}></div>
          <div className="mobile-sheet-header">
            <button className="close-sheet-btn" onClick={() => setShowSubtitlesMenu(false)}>
              <X size={24} />
            </button>
            <div className="mobile-menu-title">Audio & Subtitles</div>
          </div>
          <div className="mobile-menu-scrollable mobile-dual-column">
            <div className="mobile-menu-section">
              <h4>Audio</h4>
              <div className="mobile-scroll-container">
                <ul className="mobile-menu-list">
                  {audioTracks.length > 0 ? (
                    audioTracks.map((track, idx) => (
                      <li
                        key={idx}
                        className={`mobile-menu-item ${activeAudioTrack === idx ? 'active' : ''}`}
                        onClick={() => { handleAudioTrackChange(idx); setShowSubtitlesMenu(false); }}
                      >
                        <div className="mobile-menu-item-left">
                          {activeAudioTrack === idx ? <Check size={20} className="mobile-check-icon" /> : <div className="mobile-spacer-icon" />}
                          <span>{
                            track.name === 'audio_1' ? 'Filipino [Original]' :
                              track.name === 'audio_2' ? 'Filipino [Surround 5.1]' :
                                (track.name || `Track ${idx + 1}`)
                          }</span>
                        </div>
                      </li>
                    ))
                  ) : (
                    <li className="mobile-menu-item active">
                      <div className="mobile-menu-item-left">
                        <Check size={20} className="mobile-check-icon" />
                        <span>Filipino [Original]</span>
                      </div>
                    </li>
                  )}
                </ul>
              </div>
            </div>

            <div className="mobile-menu-section">
              <h4>Subtitles</h4>
              <div className="mobile-scroll-container">
                <ul className="mobile-menu-list">
                  <li
                    className={`mobile-menu-item ${activeSubtitle === -1 ? 'active' : ''}`}
                    onClick={() => { handleSubtitleChange(-1); setShowSubtitlesMenu(false); }}
                  >
                    <div className="mobile-menu-item-left">
                      {activeSubtitle === -1 && <Check size={20} className="mobile-check-icon" />}
                      {activeSubtitle !== -1 && <div className="mobile-spacer-icon" />}
                      <span>Off</span>
                    </div>
                  </li>
                  {movie?.subtitles?.map((sub, idx) => (
                    <li
                      key={idx}
                      className={`mobile-menu-item ${activeSubtitle === idx ? 'active' : ''}`}
                      onClick={() => { handleSubtitleChange(idx); setShowSubtitlesMenu(false); }}
                    >
                      <div className="mobile-menu-item-left">
                        {activeSubtitle === idx && <Check size={20} className="mobile-check-icon" />}
                        {activeSubtitle !== idx && <div className="mobile-spacer-icon" />}
                        <span>{sub.label}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>

            </div>
          </div>
        </div>
      )}

      {/* Mobile Speed Bottom Sheet */}
      {isMobileWindow && showSpeedMenu && (
        <div className="mobile-bottom-sheet mobile-speed-sheet show">
          <div className="mobile-menu-handle" onClick={() => setShowSpeedMenu(false)}></div>
          <div className="mobile-sheet-header">
            <button className="close-sheet-btn" onClick={() => setShowSpeedMenu(false)}>
              <X size={24} />
            </button>
            <div className="mobile-menu-title">Playback Speed</div>
          </div>
          <div className="speed-slider-container">
            <div className="speed-track-wrapper">
              <div className="speed-track"></div>
              <div className="speed-marks">
                {[0.5, 0.75, 1, 1.5, 2].map(speed => (
                  <div
                    key={speed}
                    className={`speed-mark ${playbackSpeed === speed ? 'active' : ''}`}
                    onClick={() => handleSpeedChange(speed)}
                  >
                    <div className="speed-dot-outer">
                      <div className="speed-dot"></div>
                    </div>
                    <span className="speed-label">
                      {speed === 1 ? 'Normal' : `${speed}x`}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
