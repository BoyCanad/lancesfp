import { useEffect, useRef, useState, useCallback } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Play, Pause, RotateCcw, Volume2, VolumeX, Maximize, MessageSquareText, Check, FastForward, RotateCw, ArrowLeft, Flag, Minimize, Gauge } from 'lucide-react';
import { supabase } from '../supabaseClient';
import { allMovies as staticAllMovies, type Movie } from '../data/movies';
import { fetchMovieById } from '../services/movieService';
import Hls from 'hls.js';
import './ClipPlayer.css';

interface ClipRow {
  id: string;
  movie_id: string;
  start_time: number;
  end_time: number;
}

interface ParsedCue { start: number; end: number; text: string; }

const parseVTT = (raw: string): ParsedCue[] => {
  const cues: ParsedCue[] = [];
  const blocks = raw.replace(/\r\n/g, '\n').split(/\n\n+/);
  for (const block of blocks) {
    const lines = block.trim().split('\n');
    const timeLine = lines.find(l => l.includes('-->'));
    if (!timeLine) continue;
    const [startStr, endStr] = timeLine.split('-->').map(s => s.trim());
    const toSec = (t: string) => {
      const p = t.replace(/,/g, '.').split(':').map(Number);
      return p.length === 3 ? p[0]*3600 + p[1]*60 + p[2] : p[0]*60 + p[1];
    };
    const textLines = lines.filter(l => !l.includes('-->') && !/^\d+$/.test(l.trim()) && l !== 'WEBVTT');
    if (textLines.length) cues.push({ start: toSec(startStr), end: toSec(endStr), text: textLines.join('\n').replace(/<[^>]+>/g, '') });
  }
  return cues;
};

const fmt = (s: number) => {
  const c = Math.max(0, s);
  const m = Math.floor(c / 60);
  const sec = Math.floor(c % 60);
  return `${m}:${sec < 10 ? '0' : ''}${sec}`;
};

const findStaticMovie = (mid: string | null | undefined): Movie | null => {
  if (!mid) return null;
  const exact = staticAllMovies.find(m => m.id === mid);
  if (exact) return exact;
  const normalizedMid = mid.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return (
    staticAllMovies.find(m => {
      const normalizedTitle = m.title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      return normalizedTitle === normalizedMid || normalizedTitle.includes(normalizedMid.slice(0, 8));
    }) ?? null
  );
};

export default function ClipPlayer() {
  const { movieSlug, clipId } = useParams<{ movieSlug: string; clipId: string }>();
  const navigate = useNavigate();
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const hlsManagedRef = useRef(false);
  const hasSeekedRef = useRef(false);
  const hasInitSubRef = useRef(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const [clipData, setClipData] = useState<ClipRow | null>(null);
  const [movie, setMovie] = useState<Movie | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [isBuffering, setIsBuffering] = useState(true);
  const [isNativePlayer, setIsNativePlayer] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [autoplayMuted, setAutoplayMuted] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [clipDuration, setClipDuration] = useState(0);
  const [showControls, setShowControls] = useState(true);
  const [hasEnded, setHasEnded] = useState(false);
  const controlsTimerRef = useRef<number | null>(null);
  const [showLogo, setShowLogo] = useState(true);
  const [logoFading, setLogoFading] = useState(false);
  const [subtitleCues, setSubtitleCues] = useState<ParsedCue[]>([]);
  const [activeSubtitle, setActiveSubtitle] = useState('');
  const [activeSubIdx, setActiveSubIdx] = useState<number>(-1);
  const [showSubMenu, setShowSubMenu] = useState(false);
  const [showSpeedMenu, setShowSpeedMenu] = useState(false);
  const [session, setSession] = useState<any>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [activeIndicator, setActiveIndicator] = useState<{ type: 'play' | 'pause' | 'forward' | 'backward'; key: number } | null>(null);
  const [ambientColor, setAmbientColor] = useState('rgba(0,0,0,0)');
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [is2xPressing, setIs2xPressing] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const indicatorTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<{ time: number; x: number } | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const isLongPressActiveRef = useRef(false);

  const triggerIndicator = (type: 'play' | 'pause' | 'forward' | 'backward') => {
    if (indicatorTimerRef.current) clearTimeout(indicatorTimerRef.current);
    setActiveIndicator({ type, key: Math.random() });
    indicatorTimerRef.current = window.setTimeout(() => {
      setActiveIndicator(null);
    }, 700);
  };

  // ── 1. Fetch clip row from Supabase + resolve movie metadata ─────────────
  useEffect(() => {
    let cancelled = false;
    let fadeTimer: number | null = null;
    let hideTimer: number | null = null;

    setLoading(true);
    setError(null);
    setClipData(null);
    setMovie(null);
    setIsBuffering(true);
    setShowLogo(true);
    setLogoFading(false);
    hasSeekedRef.current = false;
    hasInitSubRef.current = false;

    if (!clipId) {
      setError('No clip ID provided.');
      setShowLogo(false);
      setLoading(false);
      return;
    }

    const fetchTimeout = window.setTimeout(() => {
      if (!cancelled) {
        setError('Timed out loading clip. Please check your connection and try again.');
        setShowLogo(false);
        setLoading(false);
      }
    }, 15000);

    const loadClip = async () => {
      try {
        const { data, error: err } = await supabase
          .from('clips')
          .select('*')
          .eq('id', clipId)
          .single();

        if (cancelled) return;
        window.clearTimeout(fetchTimeout);

        if (err || !data) {
          setError('Clip not found or has expired.');
          setShowLogo(false);
          setLoading(false);
          return;
        }

        const start = Number(data.start_time);
        const end = Number(data.end_time);
        const normalizedClip: ClipRow = {
          id: data.id,
          movie_id: data.movie_id || movieSlug || '',
          start_time: Number.isFinite(start) ? Math.max(0, start) : 0,
          end_time: Number.isFinite(end) ? Math.max(0, end) : 0,
        };

        if (normalizedClip.end_time <= normalizedClip.start_time) {
          normalizedClip.end_time = normalizedClip.start_time + 30;
        }

        // Resolve live movie data from Supabase first, falling back to full static catalog
        const resolvedMovie =
          (normalizedClip.movie_id ? await fetchMovieById(normalizedClip.movie_id) : null) ??
          findStaticMovie(normalizedClip.movie_id) ??
          findStaticMovie(movieSlug);

        if (cancelled) return;

        if (!resolvedMovie?.videoUrl) {
          setError(`Video source not available. (movie_id: ${normalizedClip.movie_id || movieSlug || 'unknown'})`);
          setShowLogo(false);
          setLoading(false);
          return;
        }

        setMovie(resolvedMovie);
        setClipData(normalizedClip);
        setClipDuration(normalizedClip.end_time - normalizedClip.start_time);
        setLoading(false);

        fadeTimer = window.setTimeout(() => setLogoFading(true), 1400);
        hideTimer = window.setTimeout(() => setShowLogo(false), 2000);
      } catch (e) {
        if (cancelled) return;
        window.clearTimeout(fetchTimeout);
        console.error('[ClipPlayer] Failed to load clip:', e);
        setError('Unable to load clip. Please check your connection and try again.');
        setShowLogo(false);
        setLoading(false);
      }
    };

    loadClip();
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!cancelled) setSession(session);
    }).catch(() => {});

    return () => {
      cancelled = true;
      window.clearTimeout(fetchTimeout);
      if (fadeTimer) window.clearTimeout(fadeTimer);
      if (hideTimer) window.clearTimeout(hideTimer);
    };
  }, [clipId, movieSlug, reloadKey]);

  // ── 2. Once we have the clip & movie, load the video ─────────────────────
  useEffect(() => {
    const video = videoRef.current;
    const src = movie?.videoUrl;
    if (!clipData || !src || !video) return;

    let cancelled = false;
    let autoplayBlocked = false;
    let hls: Hls | null = null;
    let networkRetries = 0;
    let mediaErrorRecoveries = 0;
    const startTime = clipData.start_time;
    const isOffline = !navigator.onLine;

    hasSeekedRef.current = false;
    hlsManagedRef.current = false;
    setIsNativePlayer(false);
    setIsBuffering(true);
    setHasEnded(false);
    setElapsed(0);

    const attemptPlay = () => {
      if (cancelled) return;
      video.play()
        .then(() => {
          if (cancelled) return;
          setIsPlaying(true);
          setShowControls(false);
        })
        .catch((err) => {
          if (cancelled) return;
          // Autoplay blocked on direct shared link — retry muted so playback starts instead of hanging
          if (err?.name === 'NotAllowedError' && !video.muted) {
            video.muted = true;
            setIsMuted(true);
            setAutoplayMuted(true);
            video.play()
              .then(() => {
                if (!cancelled) setIsPlaying(true);
              })
              .catch(() => {
                if (!cancelled) {
                  autoplayBlocked = true;
                  setIsPlaying(false);
                  setIsBuffering(false);
                  setShowControls(true);
                }
              });
          } else {
            autoplayBlocked = true;
            setIsPlaying(false);
            setIsBuffering(false);
            setShowControls(true);
          }
        });
    };

    const seekToStartOnce = () => {
      if (hasSeekedRef.current) return;
      hasSeekedRef.current = true;
      if (startTime > 0 && Math.abs(video.currentTime - startTime) > 1.5) {
        try {
          video.currentTime = startTime;
        } catch {
          // Ignore seek errors before metadata is ready
        }
      }
    };

    const onLoadedMetadataSeek = () => {
      seekToStartOnce();
    };

    const tryNativeFallback = () => {
      if (cancelled) return;
      console.warn('[ClipPlayer] Falling back to native playback');
      if (hls) {
        hls.destroy();
        hls = null;
      }
      hlsRef.current = null;
      hlsManagedRef.current = false;
      setIsNativePlayer(true);
      video.removeAttribute('crossorigin');
      video.removeAttribute('src');
      video.load();
      video.src = src;
      video.addEventListener('loadedmetadata', onLoadedMetadataSeek, { once: true });
      video.load();
      attemptPlay();
    };

    if (src.includes('.m3u8') && Hls.isSupported()) {
      hlsManagedRef.current = true;
      hls = new Hls({
        enableWorker: !isOffline,
        autoStartLoad: true,
        lowLatencyMode: false,
        startPosition: startTime > 0 ? startTime : -1,
        startLevel: 0,
        maxBufferLength: 30,
        maxMaxBufferLength: 60,
        manifestLoadingTimeOut: isOffline ? 8000 : 30000,
        levelLoadingTimeOut: isOffline ? 8000 : 30000,
        fragLoadingTimeOut: isOffline ? 10000 : 40000,
        fragLoadingMaxRetry: isOffline ? 3 : 6,
        fragLoadingRetryDelay: isOffline ? 500 : 1000,
        levelLoadingRetryDelay: isOffline ? 500 : 1000,
        nudgeMaxRetry: 5,
        nudgeOffset: 0.1,
        enableSoftwareAES: true,
      });
      hlsRef.current = hls;
      video.addEventListener('loadedmetadata', onLoadedMetadataSeek, { once: true });
      hls.attachMedia(video);
      hls.on(Hls.Events.MEDIA_ATTACHED, () => {
        if (!cancelled) hls?.loadSource(src);
      });
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (cancelled) return;
        if (video.readyState >= 1) seekToStartOnce();
        attemptPlay();
      });
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (cancelled || !data.fatal) return;
        console.error('[ClipPlayer] Fatal HLS error:', data.type, data.details);

        if (
          data.details === 'bufferAppendError' ||
          data.details === 'bufferAppendingError'
        ) {
          tryNativeFallback();
          return;
        }

        switch (data.type) {
          case Hls.ErrorTypes.NETWORK_ERROR: {
            const isManifestError =
              data.details === Hls.ErrorDetails.MANIFEST_LOAD_ERROR ||
              data.details === Hls.ErrorDetails.MANIFEST_LOAD_TIMEOUT ||
              data.details === Hls.ErrorDetails.MANIFEST_PARSING_ERROR ||
              data.details === Hls.ErrorDetails.LEVEL_LOAD_ERROR ||
              data.details === Hls.ErrorDetails.LEVEL_LOAD_TIMEOUT;

            if (isManifestError || !navigator.onLine || networkRetries >= 3) {
              setError(
                !navigator.onLine
                  ? 'You appear to be offline. Please connect to the internet to play this clip.'
                  : 'Unable to load the clip stream. Please try again.'
              );
              setIsBuffering(false);
              setShowLogo(false);
            } else {
              networkRetries++;
              hls?.startLoad(startTime > 0 ? startTime : -1);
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
            setError('Unable to play this clip. Please try again.');
            setIsBuffering(false);
            setShowLogo(false);
            break;
        }
      });
    } else if (!src.includes('.m3u8') || video.canPlayType('application/vnd.apple.mpegurl')) {
      setIsNativePlayer(true);
      video.removeAttribute('crossorigin');
      video.src = src;
      video.addEventListener('loadedmetadata', onLoadedMetadataSeek, { once: true });
      video.load();
      attemptPlay();
    } else {
      setError('Your browser does not support HLS video streaming.');
      setIsBuffering(false);
      setShowLogo(false);
    }

    // Safety guard so a dead stream never spins forever
    const loadingGuard = window.setTimeout(() => {
      if (cancelled) return;
      if (!autoplayBlocked && video.readyState < 2) {
        setError('This clip is taking too long to load. Please check your connection and try again.');
        setIsBuffering(false);
        setShowLogo(false);
      }
    }, 25000);

    return () => {
      cancelled = true;
      window.clearTimeout(loadingGuard);
      video.removeEventListener('loadedmetadata', onLoadedMetadataSeek);
      if (hls) {
        hls.destroy();
      }
      hlsRef.current = null;
      hlsManagedRef.current = false;
    };
  }, [clipData, movie]);

  // ── 2b. Load subtitles ───────────────────────────────────────────────────
  useEffect(() => {
    if (!movie?.subtitles?.length) {
      setSubtitleCues([]);
      setActiveSubtitle('');
      return;
    }

    // Default to Filipino once on initial load (allow user to turn subtitles Off afterwards)
    if (!hasInitSubRef.current) {
      hasInitSubRef.current = true;
      const filIdx = movie.subtitles.findIndex(s => s.label.toLowerCase() === 'filipino');
      setActiveSubIdx(filIdx !== -1 ? filIdx : 0);
      return;
    }

    const vttUrl = activeSubIdx >= 0 ? movie.subtitles[activeSubIdx]?.url : undefined;
    if (!vttUrl) {
      setSubtitleCues([]);
      setActiveSubtitle('');
      return;
    }

    let cancelled = false;
    fetch(vttUrl)
      .then(r => r.text())
      .then(raw => {
        if (!cancelled) setSubtitleCues(parseVTT(raw));
      })
      .catch(() => {});

    return () => { cancelled = true; };
  }, [movie, activeSubIdx]);

  // ── 3. Progress tracking + clip boundary enforcement ─────────────────────
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !clipData) return;

    const onTimeUpdate = () => {
      const e = Math.max(0, video.currentTime - clipData.start_time);
      setElapsed(e);
      // Update subtitle
      const t = video.currentTime;
      const cue = subtitleCues.find(c => t >= c.start && t <= c.end);
      setActiveSubtitle(cue?.text ?? '');
      // Enforce clip end only after we have reached the clip range
      if (
        clipData.end_time > clipData.start_time &&
        (hasSeekedRef.current || video.currentTime >= clipData.start_time - 0.5) &&
        video.currentTime >= clipData.end_time
      ) {
        video.pause();
        video.currentTime = clipData.end_time;
        setIsPlaying(false);
        setHasEnded(true);
      }
    };

    video.addEventListener('timeupdate', onTimeUpdate);
    return () => video.removeEventListener('timeupdate', onTimeUpdate);
  }, [clipData, subtitleCues]);

  // ── 3b. Ambient Color Sync ──────────────────────────────────────────────
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !canvasRef.current) return;

    const sample = () => {
      if (video.paused || video.ended || video.readyState < 2) return;
      try {
        const ctx = canvasRef.current?.getContext('2d');
        if (ctx) {
          ctx.drawImage(video, 0, 0, 1, 1);
          const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
          setAmbientColor(`rgba(${r}, ${g}, ${b}, 0.5)`);
        }
      } catch {
        // Ignore cross-origin canvas taint errors
      }
    };

    let interval = setInterval(sample, 1500);
    return () => clearInterval(interval);
  }, [isPlaying]);

  // ── 3c. Fullscreen Change Handler ──────────────────────────────────────
  useEffect(() => {
    const handleFsChange = async () => {
      const isFull = !!document.fullscreenElement;
      setIsFullscreen(isFull);

      if (isFull) {
        try {
          if (window.screen.orientation && 'lock' in window.screen.orientation) {
            // @ts-ignore
            await window.screen.orientation.lock('landscape');
          }
        } catch {
          // Ignore orientation lock errors (e.g. desktop or unsupported browsers)
        }
      } else {
        try {
          if (window.screen.orientation && 'unlock' in window.screen.orientation) {
            window.screen.orientation.unlock();
          }
        } catch {
          // Ignore orientation unlock errors
        }
      }
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  // ── 4. Controls auto-hide ─────────────────────────────────────────────────
  const resetControlsTimer = useCallback(() => {
    if (controlsTimerRef.current) clearTimeout(controlsTimerRef.current);
    setShowControls(true);
    controlsTimerRef.current = window.setTimeout(() => {
      if (!hasEnded && isPlaying) setShowControls(false);
    }, 3500);
  }, [hasEnded, isPlaying]);

  // ── 5. Playback helpers ───────────────────────────────────────────────────
  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (hasEnded) { replay(); return; }
    if (isPlaying) { 
      v.pause(); 
      setIsPlaying(false); 
      triggerIndicator('pause');
    }
    else { 
      v.play().then(() => {
        setIsPlaying(true);
        triggerIndicator('play');
      }).catch(() => {}); 
    }
    resetControlsTimer();
  };

  const skipForward = () => {
    if (videoRef.current && clipData) {
      const newTime = Math.min(clipData.end_time, videoRef.current.currentTime + 10);
      videoRef.current.currentTime = newTime;
      triggerIndicator('forward');
    }
  };

  const skipBackward = () => {
    if (videoRef.current && clipData) {
      const newTime = Math.max(clipData.start_time, videoRef.current.currentTime - 10);
      videoRef.current.currentTime = newTime;
      triggerIndicator('backward');
    }
  };

  const replay = () => {
    const v = videoRef.current;
    if (!v || !clipData) return;
    v.currentTime = clipData.start_time;
    v.play().then(() => { 
      setIsPlaying(true); 
      setHasEnded(false); 
      setElapsed(0); 
      triggerIndicator('play');
    }).catch(() => {});
    resetControlsTimer();
  };

  // Auto-unmute on the user's first interaction when browser forced muted autoplay
  useEffect(() => {
    if (!autoplayMuted) return;
    const handleFirstInteraction = () => {
      if (videoRef.current) {
        videoRef.current.muted = false;
        videoRef.current.volume = 1;
      }
      setIsMuted(false);
      setAutoplayMuted(false);
    };
    window.addEventListener('pointerdown', handleFirstInteraction, { once: true });
    window.addEventListener('keydown', handleFirstInteraction, { once: true });
    return () => {
      window.removeEventListener('pointerdown', handleFirstInteraction);
      window.removeEventListener('keydown', handleFirstInteraction);
    };
  }, [autoplayMuted]);

  const toggleMute = () => {
    if (videoRef.current) videoRef.current.muted = !isMuted;
    setIsMuted(p => !p);
    setAutoplayMuted(false);
  };

  const handleSpeedChange = (speed: number) => {
    if (videoRef.current) {
      videoRef.current.playbackRate = speed;
      setPlaybackSpeed(speed);
      setShowSpeedMenu(false);
    }
  };

  const toggleFullscreen = async () => {
    if (!document.fullscreenElement) {
      try {
        await containerRef.current?.requestFullscreen();
        if (window.screen.orientation && 'lock' in window.screen.orientation) {
          // @ts-ignore
          await window.screen.orientation.lock('landscape');
        }
      } catch {
        // Ignore fullscreen / orientation lock errors
      }
    } else {
      try {
        await document.exitFullscreen();
        if (window.screen.orientation && 'unlock' in window.screen.orientation) {
          window.screen.orientation.unlock();
        }
      } catch {
        // Ignore exit fullscreen / orientation unlock errors
      }
    }
  };


  // ── Loading / Error screens ───────────────────────────────────────────────
  if (loading) return (
    <div className="cp-screen">
      <div className="cp-spinner" />
      <p className="cp-hint">Loading shared moment…</p>
    </div>
  );

  if (error) return (
    <div className="cp-screen">
      <div className="cp-error-icon">✂</div>
      <h2 className="cp-error-title">Unable to Play Clip</h2>
      <p className="cp-hint">{error}</p>
      <div className="cp-error-actions">
        <button className="cp-home-btn" onClick={() => setReloadKey(k => k + 1)}>Retry</button>
        <button className="cp-home-btn cp-home-btn--secondary" onClick={() => navigate('/browse')}>Go Home</button>
      </div>
    </div>
  );

  return (
    <div
      ref={containerRef}
      className={`cp-container ${showControls ? "show-controls" : ""}`}
      onMouseMove={resetControlsTimer}
      onClick={(e) => {
        const isMobile = window.innerWidth <= 896;
        if (isMobile) {
          const now = Date.now();
          const rect = e.currentTarget.getBoundingClientRect();
          const x = e.clientX - rect.left;
          
          if (lastTapRef.current && (now - lastTapRef.current.time) < 300) {
            const width = rect.width;
            if (x < width * 0.4) {
              skipBackward();
              lastTapRef.current = null;
              return;
            } else if (x > width * 0.6) {
              skipForward();
              lastTapRef.current = null;
              return;
            }
          }
          lastTapRef.current = { time: now, x };

          if (showControls) {
            setShowControls(false);
            if (controlsTimerRef.current) clearTimeout(controlsTimerRef.current);
          } else {
            resetControlsTimer();
          }
        } else {
          togglePlay();
        }
      }}
      onTouchStart={() => {
        if (window.innerWidth > 896) return;
        longPressTimerRef.current = window.setTimeout(() => {
          if (videoRef.current && isPlaying) {
            isLongPressActiveRef.current = true;
            videoRef.current.playbackRate = 2;
            setIs2xPressing(true);
            if ('vibrate' in navigator) navigator.vibrate(50);
          }
        }, 500);
      }}
      onTouchEnd={(e) => {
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
      }}
    >
      {/* GPU Accelerated Ambient Glow */}
      <div 
        className="cp-ambient-glow"
        style={{ backgroundColor: ambientColor }}
      />
      
      <canvas ref={canvasRef} width="1" height="1" style={{ display: 'none' }} />

      {/* Stage wrapper — enforced 16:9 in portrait, just like VideoPlayer */}
      <div className="cp-stage-wrapper">

      {/* Visual Indicators (Centered bubble) */}
      {activeIndicator && (activeIndicator.type === 'play' || activeIndicator.type === 'pause') && (
        <div key={activeIndicator.key} className={`cp-indicator cp-indicator--${activeIndicator.type}`}>
          {activeIndicator.type === 'play' && <Play fill="white" size={64} />}
          {activeIndicator.type === 'pause' && <Pause fill="white" size={64} />}
        </div>
      )}

      {is2xPressing && (
        <div className="cp-2x-indicator">
          <div className="cp-2x-pill">
            <FastForward size={16} fill="white" strokeWidth={0} />
            <span>2X Speed</span>
          </div>
        </div>
      )}
      {/* Video element — no native controls */}
      <video
        ref={videoRef}
        className="cp-video"
        playsInline
        webkit-playsinline="true"
        preload="auto"
        {...(!isNativePlayer ? { crossOrigin: 'anonymous' } : {})}
        onWaiting={() => setIsBuffering(true)}
        onCanPlay={() => setIsBuffering(false)}
        onPlaying={() => {
          setIsBuffering(false);
          setIsPlaying(true);
        }}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onLoadedMetadata={() => {
          if (clipData && videoRef.current && !hasSeekedRef.current) {
            hasSeekedRef.current = true;
            if (clipData.start_time > 0 && Math.abs(videoRef.current.currentTime - clipData.start_time) > 1.5) {
              videoRef.current.currentTime = clipData.start_time;
            }
          }
        }}
        onError={() => {
          // Ignore spurious native errors while hls.js owns the video element
          if (hlsManagedRef.current) return;
          setError('Unable to play this clip. The video source may be invalid or unavailable.');
          setIsBuffering(false);
          setIsPlaying(false);
        }}
      />

      {/* Buffering spinner when stream is loading after splash */}
      {isBuffering && !showLogo && !hasEnded && (
        <div className="cp-buffering-overlay">
          <div className="cp-spinner" />
        </div>
      )}

      {/* Unmute pill when browser blocked unmuted autoplay on first visit */}
      {autoplayMuted && !showLogo && !hasEnded && (
        <button
          className="cp-unmute-pill"
          onClick={(e) => {
            e.stopPropagation();
            if (videoRef.current) {
              videoRef.current.muted = false;
              videoRef.current.volume = 1;
            }
            setIsMuted(false);
            setAutoplayMuted(false);
          }}
        >
          <VolumeX size={16} />
          <span>Tap to unmute</span>
        </button>
      )}

      {/* Gradient overlays */}
      <div className="cp-gradient-top" />
      <div className="cp-gradient-bottom" />

      {/* Logo Splash */}
      {showLogo && (
        <div className={`cp-logo-splash ${logoFading ? 'fading' : ''}`}>
          {movie?.logo
            ? <img src={movie.logo} className="cp-splash-logo" alt={movie.title} />
            : <span className="cp-splash-title">{movie?.title ?? 'LSFPlus'}</span>
          }
          <div className="cp-logo-tagline">Shared Moment</div>
        </div>
      )}

      {/* Paused Gradient Overlay */}
      <div className={`cp-paused-gradient ${!isPlaying && !hasEnded && !showLogo ? 'visible' : ''}`} />

      {/* Top bar — redesigned like VideoPlayer */}
      <div 
        className={`cp-top-bar ${showControls ? 'visible' : ''}`}
        onClick={e => e.stopPropagation()}
      >
        <button className="cp-back-btn" onClick={() => navigate(-1)}>
          <ArrowLeft size={32} />
        </button>

        <div className="cp-movie-info desktop-only">
          {movie?.logo
            ? <img src={movie.logo} className="cp-movie-logo" alt={movie.title} />
            : <span className="cp-movie-title">{movie?.title}</span>
          }
          <span className="cp-clip-badge">Shared Moment</span>
        </div>

        <div className="cp-mobile-top-title mobile-only">
          {movie?.title}
        </div>

        <div className="cp-top-actions">
          <button className="cp-top-btn desktop-only">
            <Flag size={24} />
          </button>
          <button
            className="cp-watch-full-btn"
            onClick={e => { e.stopPropagation(); navigate(session ? `/watch/${clipData?.movie_id}` : '/login'); }}
          >
            {session ? 'Watch Full Movie' : 'Sign In to Watch'}
          </button>
        </div>
      </div>

      {/* Center Mobile Controls (Replicated from VideoPlayer) */}
      <div className={`cp-center-controls mobile-only ${showControls && !loading && !hasEnded ? 'show' : ''}`}>
        <button 
          className={`cp-center-btn ${activeIndicator?.type === 'backward' ? 'animate-spin-backward' : ''}`}
          onClick={(e) => { e.stopPropagation(); skipBackward(); }}
          key={`back-${activeIndicator?.type === 'backward' ? activeIndicator.key : 'idle'}`}
        >
          <RotateCcw size={36} />
          <span className="cp-skip-label">10</span>
        </button>
        
        <button 
          className={`cp-center-btn cp-center-play ${(activeIndicator?.type === 'play' || activeIndicator?.type === 'pause') ? 'animate-pop' : ''}`}
          onClick={(e) => { e.stopPropagation(); togglePlay(); }}
          key={`play-${activeIndicator?.type === 'play' || activeIndicator?.type === 'pause' ? activeIndicator.key : 'idle'}`}
        >
          {isPlaying ? <Pause size={48} fill="currentColor" /> : <Play size={48} fill="currentColor" />}
        </button>
        
        <button 
          className={`cp-center-btn ${activeIndicator?.type === 'forward' ? 'animate-spin-forward' : ''}`}
          onClick={(e) => { e.stopPropagation(); skipForward(); }}
          key={`fwd-${activeIndicator?.type === 'forward' ? activeIndicator.key : 'idle'}`}
        >
          <RotateCw size={36} />
          <span className="cp-skip-label">10</span>
        </button>
      </div>

      {/* Paused Info Panel — fades in on left when paused */}
      <div 
        className={`cp-paused-info ${!isPlaying && !hasEnded && !showLogo ? 'visible' : ''}`}
        onClick={e => e.stopPropagation()}
      >
        {movie?.logo
          ? <img src={movie.logo} className="cp-paused-logo" alt={movie.title} />
          : <span className="cp-paused-title-text">{movie?.title}</span>
        }
        {movie?.description && (
          <p className="cp-paused-desc">{movie.description}</p>
        )}
        <button
          className="cp-paused-watch-btn"
          onClick={e => { e.stopPropagation(); navigate(session ? `/watch/${clipData?.movie_id}` : '/login'); }}
        >
          {session ? 'Watch Full Movie' : 'Sign in to watch full movie'}
        </button>
      </div>

      {/* Centre play/replay overlay when ended */}
      {hasEnded && (
        <div className="cp-ended-overlay" onClick={e => { e.stopPropagation(); replay(); }}>
          <div className="cp-replay-btn">
            <RotateCcw size={40} color="white" />
            <span>Replay</span>
          </div>
        </div>
      )}

      {/* Subtitle overlay */}
      {activeSubtitle && (
        <div className="cp-custom-subtitle-container" onClick={e => e.stopPropagation()}>
          <div className="cp-custom-subtitle-text">
            {activeSubtitle.split('\n').map((line, i) => (
              <span key={i}>
                {line}
                <br />
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Bottom controls */}
      <div 
        className={`cp-controls ${showControls || hasEnded ? 'visible' : ''}`}
        onClick={e => e.stopPropagation()}
      >
        {/* Seekable progress bar — Netflix style */}
        <div className="cp-timeline-container">
          <input
            type="range"
            min="0"
            max={clipDuration || 100}
            step="0.01"
            value={elapsed}
            onChange={(e) => {
              const val = parseFloat(e.target.value);
              if (videoRef.current && clipData) {
                videoRef.current.currentTime = clipData.start_time + val;
                setElapsed(val);
                setHasEnded(false);
              }
            }}
            className="cp-timeline-slider"
            style={{ 
              backgroundSize: `${(elapsed / Math.max(clipDuration, 1)) * 100}% 100%` 
            }}
          />
          <span className="cp-time-remaining">−{fmt(clipDuration - elapsed)}</span>
        </div>

        {/* Button row */}
        <div className="cp-btn-row">
          <div className="cp-controls-left desktop-only">
            <button className="cp-btn" onClick={e => { e.stopPropagation(); togglePlay(); }}>
              {hasEnded
                ? <RotateCcw size={42} />
                : isPlaying
                  ? <Pause size={42} fill="white" strokeWidth={0} />
                  : <Play size={42} fill="white" strokeWidth={0} />
              }
            </button>
            <button className="cp-btn" onClick={e => { e.stopPropagation(); skipBackward(); }}>
              <RotateCcw size={38} />
              <span className="cp-skip-inner-text">10</span>
            </button>
            <button className="cp-btn" onClick={e => { e.stopPropagation(); skipForward(); }}>
              <RotateCw size={38} />
              <span className="cp-skip-inner-text">10</span>
            </button>
            <button className="cp-btn" onClick={e => { e.stopPropagation(); toggleMute(); }}>
              {isMuted ? <VolumeX size={38} /> : <Volume2 size={38} />}
            </button>
          </div>

          <div className="cp-controls-center desktop-only">
            <span className="cp-active-title">{movie?.title}</span>
            <span className="cp-active-badge">Shared Moment</span>
          </div>

          <div className="cp-controls-right desktop-only">
            {/* Subtitles Menu Button */}
            <div className="cp-sub-wrapper">
              <button 
                className={`cp-btn ${showSubMenu ? 'active' : ''}`} 
                onClick={e => { e.stopPropagation(); setShowSubMenu(!showSubMenu); }}
              >
                <MessageSquareText size={28} />
              </button>
              
              {showSubMenu && movie?.subtitles && (
                <div className="cp-sub-menu" onClick={e => e.stopPropagation()}>
                  <div className="cp-menu-column">
                    <div className="cp-menu-header">Audio</div>
                    <div className="cp-menu-list">
                      <div className="cp-menu-item active">
                        <Check size={16} />
                        <span>Filipino [Original]</span>
                      </div>
                    </div>
                  </div>

                  <div className="cp-menu-divider-v" />

                  <div className="cp-menu-column">
                    <div className="cp-menu-header">Subtitles</div>
                    <div className="cp-menu-list">
                      <div 
                        className={`cp-menu-item ${activeSubIdx === -1 ? 'active' : ''}`}
                        onClick={() => { setActiveSubIdx(-1); setShowSubMenu(false); }}
                      >
                        {activeSubIdx === -1 && <Check size={16} />}
                        {activeSubIdx !== -1 && <div style={{ width: 16 }} />}
                        <span>Off</span>
                      </div>
                      {movie.subtitles.map((sub, idx) => (
                        <div 
                          key={idx}
                          className={`cp-menu-item ${activeSubIdx === idx ? 'active' : ''}`}
                          onClick={() => { setActiveSubIdx(idx); setShowSubMenu(false); }}
                        >
                          {activeSubIdx === idx && <Check size={16} />}
                          {activeSubIdx !== idx && <div style={{ width: 16 }} />}
                          <span>{sub.label}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>

            <button className="cp-btn desktop-only" onClick={e => { e.stopPropagation(); toggleFullscreen(); }}>
              {isFullscreen ? <Minimize size={28} /> : <Maximize size={28} />}
            </button>
          </div>
        </div>

        {/* Mobile Bottom Row — Replicated from VideoPlayer */}
        <div className="cp-mobile-bottom-row mobile-only">
          <div className="cp-mobile-bottom-btn" onClick={(e) => { e.stopPropagation(); setShowSpeedMenu(true); setShowSubMenu(false); }}>
            <Gauge size={20} />
            <span>Speed ({playbackSpeed}x)</span>
          </div>
          <div className="cp-mobile-bottom-btn" onClick={(e) => { e.stopPropagation(); setShowSubMenu(true); setShowSpeedMenu(false); }}>
            <MessageSquareText size={20} />
            <span>Audio & Subtitles</span>
          </div>
          <div className="cp-mobile-bottom-btn" onClick={(e) => { e.stopPropagation(); toggleFullscreen(); }}>
            {isFullscreen ? <Minimize size={20} /> : <Maximize size={20} />}
            <span>{isFullscreen ? 'Exit' : 'Fullscreen'}</span>
          </div>
        </div>
      </div>

      </div>

      {/* Speed Menu Bottom Sheet for Mobile */}
      {showSpeedMenu && (
        <div className="cp-mobile-sheet-overlay" onClick={() => setShowSpeedMenu(false)}>
          <div className="cp-mobile-sheet" onClick={e => e.stopPropagation()}>
            <div className="cp-mobile-sheet-header">
              <div className="cp-mobile-sheet-title">Playback Speed</div>
            </div>
            <div className="cp-speed-options">
              {[0.5, 0.75, 1, 1.25, 1.5, 2].map((speed) => (
                <div 
                  key={speed} 
                  className={`cp-speed-option ${playbackSpeed === speed ? 'active' : ''}`}
                  onClick={() => handleSpeedChange(speed)}
                >
                  <span>{speed === 1 ? 'Normal' : `${speed}x`}</span>
                  {playbackSpeed === speed && <Check size={20} />}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
