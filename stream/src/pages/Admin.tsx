import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Plus,
  Pencil,
  Trash2,
  Search,
  Film,
  Tv,
  LayoutList,
  ArrowUp,
  ArrowDown,
  X,
  Save,
  Loader2,
  Download,
  Eye,
  EyeOff,
  Check,
  ExternalLink,
  Sparkles,
  ChevronDown,
  ChevronUp,
  Copy,
} from 'lucide-react';
import type { Movie, Season, Episode } from '../data/movies';
import {
  fetchAllMovies,
  upsertMovie,
  deleteMovie,
  fetchAllHomeRowsAdmin,
  upsertHomeRow,
  deleteHomeRow,
  saveTitleBadge,
  invalidateMovieCache,
  invalidateHomeRowsCache,
  type HomeRowConfig,
  type HomeRowType,
} from '../services/movieService';
import './Admin.css';

type AdminTab = 'titles' | 'rows' | 'hero';
type TitleFilter = 'all' | 'movie' | 'show' | 'coming_soon';
type DetailColMode = 'none' | 'linked' | 'custom';

const emptyMovie = (): Movie => ({
  id: '',
  title: '',
  thumbnail: '',
  banner: '',
  description: '',
  rating: '9.0',
  year: String(new Date().getFullYear()),
  duration: '',
  genre: [],
  ageRating: 'PG-13',
  isOriginal: true,
  mediaType: 'movie',
  videoUrl: '',
  trailerUrl: '',
  tallTrailerUrl: '',
  trailerVttUrl: '',
  logo: '',
  mobileThumbnail: '',
  mobileBanner: '',
  detailBanner: '',
  detailMobileBanner: '',
  downloadUrl: '',
  comingSoon: false,
  releaseDate: '',
  releaseTime: '',
  skipIntroStart: undefined,
  skipIntroEnd: undefined,
  endCreditsTime: undefined,
});

const emptyRow = (nextOrder: number): HomeRowConfig => ({
  id: '',
  sort_order: nextOrder,
  row_type: 'standard',
  title: '',
  movie_ids: [],
  enabled: true,
  subtitle: '',
  background_url: '',
  mobile_bg_url: '',
  logo_url: '',
  see_all_path: '',
});

const slugify = (val: string) =>
  val
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

export default function Admin() {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<AdminTab>('titles');

  const [movies, setMovies] = useState<Movie[]>([]);
  const [rows, setRows] = useState<HomeRowConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [titleFilter, setTitleFilter] = useState<TitleFilter>('all');

  // Movie editor modal
  const [editingMovie, setEditingMovie] = useState<Movie | null>(null);
  const [isNewMovie, setIsNewMovie] = useState(false);
  const [genreInput, setGenreInput] = useState('');
  const [warningsInput, setWarningsInput] = useState('');
  const [savingMovie, setSavingMovie] = useState(false);

  // Per-title details page featured column state
  const [detailColMode, setDetailColMode] = useState<DetailColMode>('none');
  const [detailColTitle, setDetailColTitle] = useState('');
  const [detailLinkedRowId, setDetailLinkedRowId] = useState('');
  const [detailCustomMovieIds, setDetailCustomMovieIds] = useState<string[]>([]);
  const [detailMovieSearch, setDetailMovieSearch] = useState('');

  // Show Seasons & Episodes editor state
  const [activeSeasonIdx, setActiveSeasonIdx] = useState(0);
  const [expandedEpisodeId, setExpandedEpisodeId] = useState<string | null>(null);

  // Hero carousel editor state
  const [heroMovieIds, setHeroMovieIds] = useState<string[]>([]);
  const [heroSearch, setHeroSearch] = useState('');
  const [savingHero, setSavingHero] = useState(false);

  // Row editor modal
  const [editingRow, setEditingRow] = useState<HomeRowConfig | null>(null);
  const [rowMovieSearch, setRowMovieSearch] = useState('');
  const [savingRow, setSavingRow] = useState(false);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2800);
  };

  const loadData = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      invalidateMovieCache();
      invalidateHomeRowsCache();
      const [m, r] = await Promise.all([
        fetchAllMovies(),
        fetchAllHomeRowsAdmin().catch((err) => {
          console.warn('[Admin] Could not load home_rows:', err);
          return [] as HomeRowConfig[];
        }),
      ]);
      setMovies(m);
      setRows(r);
      const heroRow = r.find((row) => row.row_type === 'hero');
      setHeroMovieIds(heroRow?.movie_ids ? [...heroRow.movie_ids] : [
        'ang-huling-el-bimbo-play',
        'tindahan-ni-aling-nena',
        'minsan',
      ]);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to load data from Supabase.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const filteredMovies = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return movies.filter((m) => {
      if (titleFilter === 'movie' && m.mediaType === 'show') return false;
      if (titleFilter === 'show' && m.mediaType !== 'show') return false;
      if (titleFilter === 'coming_soon' && !m.comingSoon) return false;
      if (!q) return true;
      return (
        m.title.toLowerCase().includes(q) ||
        m.id.toLowerCase().includes(q) ||
        (m.genre || []).some((g) => g.toLowerCase().includes(q))
      );
    });
  }, [movies, searchQuery, titleFilter]);

  const movieById = useMemo(
    () => Object.fromEntries(movies.map((m) => [m.id, m])),
    [movies]
  );

  const homeContentRows = useMemo(
    () => rows.filter((r) => r.row_type !== 'hero' && r.row_type !== 'detail' && r.row_type !== 'badges'),
    [rows]
  );

  const heroRowRecord = useMemo(
    () => rows.find((r) => r.row_type === 'hero') || null,
    [rows]
  );

  // ── Movie handlers ────────────────────────────────────────────────────────
  const openNewMovie = () => {
    const draft = emptyMovie();
    setIsNewMovie(true);
    setEditingMovie(draft);
    setGenreInput('');
    setWarningsInput('');
    setDetailColMode('none');
    setDetailColTitle('');
    setDetailLinkedRowId('');
    setDetailCustomMovieIds([]);
    setDetailMovieSearch('');
    setActiveSeasonIdx(0);
    setExpandedEpisodeId(null);
  };

  const openEditMovie = (movie: Movie) => {
    setIsNewMovie(false);
    setEditingMovie({
      ...movie,
      seasons: (movie.seasons || []).map((s) => ({
        ...s,
        episodes: (s.episodes || []).map((ep) => ({ ...ep })),
      })),
    });
    setGenreInput((movie.genre || []).join(', '));
    setWarningsInput((movie.contentWarnings || []).join(', '));
    setDetailMovieSearch('');
    setActiveSeasonIdx(0);
    setExpandedEpisodeId(null);

    const existingDetailRow = rows.find(
      (r) => r.row_type === 'detail' && r.see_all_path === movie.id
    );
    if (!existingDetailRow || !existingDetailRow.enabled) {
      setDetailColMode('none');
      setDetailColTitle('');
      setDetailLinkedRowId('');
      setDetailCustomMovieIds([]);
    } else if (existingDetailRow.subtitle) {
      setDetailColMode('linked');
      setDetailColTitle(existingDetailRow.title || '');
      setDetailLinkedRowId(existingDetailRow.subtitle);
      setDetailCustomMovieIds([]);
    } else {
      setDetailColMode('custom');
      setDetailColTitle(existingDetailRow.title || 'More Like This');
      setDetailLinkedRowId('');
      setDetailCustomMovieIds([...(existingDetailRow.movie_ids || [])]);
    }
  };

  const handleSaveMovie = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMovie) return;
    const finalId = editingMovie.id.trim() || slugify(editingMovie.title);
    if (!finalId || !editingMovie.title.trim()) {
      alert('Please enter at least a Title and ID (slug).');
      return;
    }

    setSavingMovie(true);
    try {
      const genres = genreInput
        .split(',')
        .map((g) => g.trim())
        .filter(Boolean);
      const contentWarnings = warningsInput
        .split(',')
        .map((w) => w.trim())
        .filter(Boolean);

      const isShow = editingMovie.mediaType === 'show';
      const cleanedSeasons = isShow
        ? (editingMovie.seasons || []).map((s, sIdx) => ({
            ...s,
            id: s.id || `s-${sIdx + 1}-${Date.now()}`,
            seasonNumber: Number(s.seasonNumber) || sIdx + 1,
            title: s.title?.trim() || `Season ${sIdx + 1}`,
            episodes: (s.episodes || []).map((ep, eIdx) => ({
              ...ep,
              id: ep.id || `ep-${sIdx + 1}-${eIdx + 1}-${Date.now()}`,
              episodeNumber: Number(ep.episodeNumber) || eIdx + 1,
              title: ep.title?.trim() || `Episode ${eIdx + 1}`,
              description: ep.description || '',
              thumbnail: ep.thumbnail || '',
              videoUrl: ep.videoUrl || '',
              duration: ep.duration || '',
            })),
          }))
        : undefined;

      const totalEpisodes = isShow
        ? (cleanedSeasons || []).reduce((acc, s) => acc + s.episodes.length, 0)
        : 0;
      const showDuration =
        isShow && (cleanedSeasons?.length || 0) > 0
          ? cleanedSeasons!.length === 1
            ? `${totalEpisodes} Ep${totalEpisodes === 1 ? '' : 's'}`
            : `${cleanedSeasons!.length} Seasons`
          : editingMovie.duration;

      const payload: Movie = {
        ...editingMovie,
        id: finalId,
        title: editingMovie.title.trim(),
        duration: showDuration,
        genre: genres,
        contentWarnings: contentWarnings.length > 0 ? contentWarnings : undefined,
        seasons: cleanedSeasons,
        videoUrl: isShow ? undefined : editingMovie.videoUrl,
        downloadUrl: isShow ? undefined : editingMovie.downloadUrl,
        skipIntroStart: isShow ? undefined : editingMovie.skipIntroStart,
        skipIntroEnd: isShow ? undefined : editingMovie.skipIntroEnd,
        endCreditsTime: isShow ? undefined : editingMovie.endCreditsTime,
      };

      await upsertMovie(payload);
      await saveTitleBadge(finalId, editingMovie.badgeLabel ?? null);

      // Save per-title details page featured column config
      const existingDetailRow = rows.find(
        (r) => r.row_type === 'detail' && r.see_all_path === finalId
      );
      if (detailColMode === 'none') {
        if (existingDetailRow) {
          await upsertHomeRow({
            ...existingDetailRow,
            enabled: false,
            subtitle: '',
            movie_ids: [],
          });
        }
      } else if (detailColMode === 'linked' && detailLinkedRowId) {
        const targetRow = homeContentRows.find((r) => r.id === detailLinkedRowId);
        await upsertHomeRow({
          id: existingDetailRow?.id,
          sort_order: 999,
          row_type: 'detail',
          title: detailColTitle.trim() || targetRow?.title || 'Featured',
          movie_ids: [],
          enabled: true,
          subtitle: detailLinkedRowId,
          see_all_path: finalId,
        });
      } else if (detailColMode === 'custom') {
        await upsertHomeRow({
          id: existingDetailRow?.id,
          sort_order: 999,
          row_type: 'detail',
          title: detailColTitle.trim() || 'More Like This',
          movie_ids: detailCustomMovieIds,
          enabled: true,
          subtitle: '',
          see_all_path: finalId,
        });
      }

      setEditingMovie(null);
      await loadData();
      showToast(
        isNewMovie
          ? `Added "${payload.title}" — details page live at /${payload.id}`
          : `Saved "${payload.title}"`
      );
    } catch (err: any) {
      alert(`Save failed: ${err?.message || JSON.stringify(err)}`);
    } finally {
      setSavingMovie(false);
    }
  };

  const handleDeleteMovie = async (movie: Movie) => {
    if (!window.confirm(`Delete "${movie.title}" (${movie.id})?\nThis cannot be undone.`)) return;
    try {
      await deleteMovie(movie.id);
      await loadData();
      showToast(`Deleted "${movie.title}"`);
    } catch (err: any) {
      alert(`Delete failed: ${err?.message || JSON.stringify(err)}`);
    }
  };

  // ── Row handlers ──────────────────────────────────────────────────────────
  const openNewRow = () => {
    const maxOrder = rows.reduce((acc, r) => Math.max(acc, r.sort_order), 0);
    setEditingRow(emptyRow(maxOrder + 10));
    setRowMovieSearch('');
  };

  const openEditRow = (row: HomeRowConfig) => {
    setEditingRow({
      ...row,
      movie_ids: [...(row.movie_ids || [])],
    });
    setRowMovieSearch('');
  };

  const handleSaveRow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRow || !editingRow.title.trim()) {
      alert('Please enter a row title.');
      return;
    }
    setSavingRow(true);
    try {
      await upsertHomeRow(editingRow);
      setEditingRow(null);
      await loadData();
      showToast(editingRow.id ? `Updated row "${editingRow.title}"` : `Created row "${editingRow.title}"`);
    } catch (err: any) {
      alert(`Save row failed: ${err?.message || JSON.stringify(err)}`);
    } finally {
      setSavingRow(false);
    }
  };

  const handleToggleRowEnabled = async (row: HomeRowConfig) => {
    try {
      await upsertHomeRow({ ...row, enabled: !row.enabled });
      await loadData();
      showToast(`${row.title} ${!row.enabled ? 'enabled' : 'hidden'}`);
    } catch (err: any) {
      alert(`Update failed: ${err?.message || JSON.stringify(err)}`);
    }
  };

  const handleMoveRow = async (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= homeContentRows.length) return;
    const current = homeContentRows[index];
    const target = homeContentRows[targetIndex];
    try {
      const orderA = current.sort_order;
      const orderB = target.sort_order === orderA ? orderA + direction * 10 : target.sort_order;
      await Promise.all([
        upsertHomeRow({ ...current, sort_order: orderB }),
        upsertHomeRow({ ...target, sort_order: orderA }),
      ]);
      await loadData();
    } catch (err: any) {
      alert(`Reorder failed: ${err?.message || JSON.stringify(err)}`);
    }
  };

  // ── Hero Carousel handlers ────────────────────────────────────────────────
  const handleSaveHero = async () => {
    setSavingHero(true);
    try {
      await upsertHomeRow({
        id: heroRowRecord?.id,
        sort_order: 0,
        row_type: 'hero',
        title: 'Hero Carousel',
        movie_ids: heroMovieIds,
        enabled: true,
      });
      await loadData();
      showToast('Hero carousel updated');
    } catch (err: any) {
      alert(`Save hero carousel failed: ${err?.message || JSON.stringify(err)}`);
    } finally {
      setSavingHero(false);
    }
  };

  const addHeroMovie = (movieId: string) => {
    if (heroMovieIds.includes(movieId)) return;
    setHeroMovieIds([...heroMovieIds, movieId]);
  };

  const removeHeroMovie = (movieId: string) => {
    setHeroMovieIds(heroMovieIds.filter((id) => id !== movieId));
  };

  const moveHeroMovie = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= heroMovieIds.length) return;
    const copy = [...heroMovieIds];
    [copy[idx], copy[nextIdx]] = [copy[nextIdx], copy[idx]];
    setHeroMovieIds(copy);
  };

  const availableHeroMovies = useMemo(() => {
    const q = heroSearch.trim().toLowerCase();
    return movies.filter((m) => {
      if (heroMovieIds.includes(m.id)) return false;
      if (!q) return true;
      return m.title.toLowerCase().includes(q) || m.id.toLowerCase().includes(q);
    });
  }, [movies, heroMovieIds, heroSearch]);

  const availableDetailMovies = useMemo(() => {
    const q = detailMovieSearch.trim().toLowerCase();
    return movies.filter((m) => {
      if (detailCustomMovieIds.includes(m.id)) return false;
      if (editingMovie && m.id === editingMovie.id) return false;
      if (!q) return true;
      return m.title.toLowerCase().includes(q) || m.id.toLowerCase().includes(q);
    });
  }, [movies, detailCustomMovieIds, detailMovieSearch, editingMovie]);

  const handleDeleteRow = async (row: HomeRowConfig) => {
    if (!window.confirm(`Delete row "${row.title}"?`)) return;
    try {
      await deleteHomeRow(row.id);
      await loadData();
      showToast(`Deleted row "${row.title}"`);
    } catch (err: any) {
      alert(`Delete failed: ${err?.message || JSON.stringify(err)}`);
    }
  };

  const addMovieToRow = (movieId: string) => {
    if (!editingRow) return;
    if (editingRow.movie_ids.includes(movieId)) return;
    setEditingRow({
      ...editingRow,
      movie_ids: [...editingRow.movie_ids, movieId],
    });
  };

  const removeMovieFromRow = (movieId: string) => {
    if (!editingRow) return;
    setEditingRow({
      ...editingRow,
      movie_ids: editingRow.movie_ids.filter((id) => id !== movieId),
    });
  };

  const moveRowMovie = (idx: number, dir: -1 | 1) => {
    if (!editingRow) return;
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= editingRow.movie_ids.length) return;
    const copy = [...editingRow.movie_ids];
    [copy[idx], copy[nextIdx]] = [copy[nextIdx], copy[idx]];
    setEditingRow({ ...editingRow, movie_ids: copy });
  };

  const availableRowMovies = useMemo(() => {
    if (!editingRow) return [];
    const q = rowMovieSearch.trim().toLowerCase();
    return movies.filter((m) => {
      if (editingRow.movie_ids.includes(m.id)) return false;
      if (!q) return true;
      return m.title.toLowerCase().includes(q) || m.id.toLowerCase().includes(q);
    });
  }, [movies, editingRow, rowMovieSearch]);

  const parseOptionalNum = (val: string): number | undefined => {
    if (val.trim() === '') return undefined;
    const n = Number(val);
    return Number.isFinite(n) ? n : undefined;
  };

  // ── Seasons & Episodes helpers (for Shows) ────────────────────────────────
  const makeId = (prefix: string) =>
    `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  const updateSeasons = (updater: (seasons: Season[]) => Season[]) => {
    setEditingMovie((prev) => {
      if (!prev) return prev;
      return { ...prev, seasons: updater(prev.seasons || []) };
    });
  };

  const addSeason = () => {
    const current = editingMovie?.seasons || [];
    const nextNum = current.length + 1;
    const newSeason: Season = {
      id: makeId('season'),
      seasonNumber: nextNum,
      title: `Season ${nextNum}`,
      episodes: [],
    };
    updateSeasons((seasons) => [...seasons, newSeason]);
    setActiveSeasonIdx(current.length);
  };

  const updateSeasonField = (sIdx: number, patch: Partial<Season>) => {
    updateSeasons((seasons) =>
      seasons.map((s, idx) => (idx === sIdx ? { ...s, ...patch } : s))
    );
  };

  const deleteSeason = (sIdx: number) => {
    const target = editingMovie?.seasons?.[sIdx];
    if (!target) return;
    if (!window.confirm(`Delete "${target.title}" and all its episodes?`)) return;
    updateSeasons((seasons) => seasons.filter((_, idx) => idx !== sIdx));
    setActiveSeasonIdx((prev) => Math.max(0, prev >= sIdx ? prev - 1 : prev));
  };

  const addEpisode = (sIdx: number) => {
    const season = editingMovie?.seasons?.[sIdx];
    if (!season) return;
    const nextNum = season.episodes.length + 1;
    const newEp: Episode = {
      id: makeId('ep'),
      episodeNumber: nextNum,
      title: `Episode ${nextNum}`,
      description: '',
      thumbnail: '',
      videoUrl: '',
      duration: '45m',
      airDate: '',
      skipIntroStart: undefined,
      skipIntroEnd: undefined,
      endCreditsTime: undefined,
    };
    updateSeasons((seasons) =>
      seasons.map((s, idx) =>
        idx === sIdx ? { ...s, episodes: [...s.episodes, newEp] } : s
      )
    );
    setExpandedEpisodeId(newEp.id);
  };

  const updateEpisodeField = (sIdx: number, eIdx: number, patch: Partial<Episode>) => {
    updateSeasons((seasons) =>
      seasons.map((s, idx) =>
        idx === sIdx
          ? {
              ...s,
              episodes: s.episodes.map((ep, i) => (i === eIdx ? { ...ep, ...patch } : ep)),
            }
          : s
      )
    );
  };

  const duplicateEpisode = (sIdx: number, eIdx: number) => {
    const season = editingMovie?.seasons?.[sIdx];
    const source = season?.episodes?.[eIdx];
    if (!season || !source) return;
    const copy: Episode = {
      ...source,
      id: makeId('ep'),
      episodeNumber: season.episodes.length + 1,
      title: `${source.title} (Copy)`,
    };
    updateSeasons((seasons) =>
      seasons.map((s, idx) =>
        idx === sIdx ? { ...s, episodes: [...s.episodes, copy] } : s
      )
    );
    setExpandedEpisodeId(copy.id);
  };

  const moveEpisode = (sIdx: number, eIdx: number, dir: -1 | 1) => {
    updateSeasons((seasons) =>
      seasons.map((s, idx) => {
        if (idx !== sIdx) return s;
        const targetIdx = eIdx + dir;
        if (targetIdx < 0 || targetIdx >= s.episodes.length) return s;
        const next = [...s.episodes];
        [next[eIdx], next[targetIdx]] = [next[targetIdx], next[eIdx]];
        return {
          ...s,
          episodes: next.map((ep, i) => ({ ...ep, episodeNumber: i + 1 })),
        };
      })
    );
  };

  const deleteEpisode = (sIdx: number, eIdx: number) => {
    const target = editingMovie?.seasons?.[sIdx]?.episodes?.[eIdx];
    if (!target) return;
    if (!window.confirm(`Delete Episode ${target.episodeNumber}: "${target.title}"?`)) return;
    updateSeasons((seasons) =>
      seasons.map((s, idx) =>
        idx === sIdx
          ? { ...s, episodes: s.episodes.filter((_, i) => i !== eIdx) }
          : s
      )
    );
    if (expandedEpisodeId === target.id) setExpandedEpisodeId(null);
  };

  return (
    <div className="admin-page">
      {/* Top Bar */}
      <header className="admin-header">
        <div className="admin-header__left">
          <button className="admin-icon-btn" onClick={() => navigate('/browse')} title="Back to Home">
            <ArrowLeft size={20} />
          </button>
          <div>
            <h1 className="admin-header__title">Content Studio</h1>
            <p className="admin-header__subtitle">
              Manage titles, movies, shows, and Home page rows
            </p>
          </div>
        </div>

        <div className="admin-header__actions">
          <button className="admin-btn admin-btn--ghost" onClick={() => navigate('/admin/import')}>
            <Download size={16} />
            <span>TMDB Import</span>
          </button>
          {activeTab === 'titles' ? (
            <button className="admin-btn admin-btn--primary" onClick={openNewMovie}>
              <Plus size={16} />
              <span>Add Title</span>
            </button>
          ) : activeTab === 'rows' ? (
            <button className="admin-btn admin-btn--primary" onClick={openNewRow}>
              <Plus size={16} />
              <span>Add Row</span>
            </button>
          ) : (
            <button className="admin-btn admin-btn--primary" onClick={handleSaveHero} disabled={savingHero}>
              {savingHero ? <Loader2 className="admin-spin" size={16} /> : <Save size={16} />}
              <span>{savingHero ? 'Saving…' : 'Save Carousel'}</span>
            </button>
          )}
        </div>
      </header>

      {/* Tabs */}
      <div className="admin-tabs">
        <button
          className={`admin-tab ${activeTab === 'titles' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('titles')}
        >
          <Film size={16} />
          <span>Titles ({movies.length})</span>
        </button>
        <button
          className={`admin-tab ${activeTab === 'hero' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('hero')}
        >
          <Sparkles size={16} />
          <span>Hero Carousel ({heroMovieIds.length})</span>
        </button>
        <button
          className={`admin-tab ${activeTab === 'rows' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('rows')}
        >
          <LayoutList size={16} />
          <span>Home Rows ({homeContentRows.length})</span>
        </button>
      </div>

      {errorMsg && <div className="admin-banner admin-banner--error">{errorMsg}</div>}

      {loading ? (
        <div className="admin-loading">
          <Loader2 className="admin-spin" size={28} />
          <span>Loading content…</span>
        </div>
      ) : activeTab === 'titles' ? (
        <>
          {/* Toolbar */}
          <div className="admin-toolbar">
            <div className="admin-search">
              <Search size={18} />
              <input
                type="text"
                placeholder="Search by title, slug ID, or genre…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              {searchQuery && (
                <button className="admin-search__clear" onClick={() => setSearchQuery('')}>
                  <X size={16} />
                </button>
              )}
            </div>

            <div className="admin-filters">
              {([
                ['all', 'All'],
                ['movie', 'Movies'],
                ['show', 'Shows'],
                ['coming_soon', 'Coming Soon'],
              ] as [TitleFilter, string][]).map(([key, label]) => (
                <button
                  key={key}
                  className={`admin-pill ${titleFilter === key ? 'is-active' : ''}`}
                  onClick={() => setTitleFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Titles Grid */}
          <div className="admin-grid">
            {filteredMovies.map((m) => (
              <div key={m.id} className="admin-card">
                    <div className="admin-card__thumb">
                  {(m.cardBanner || m.banner || m.thumbnail) ? (
                    <img src={m.cardBanner || m.banner || m.thumbnail} alt={m.title} loading="lazy" />
                  ) : (
                    <div className="admin-card__placeholder">No Image</div>
                  )}
                  <span className="admin-card__type">
                    {m.mediaType === 'show' ? <Tv size={12} /> : <Film size={12} />}
                    {m.mediaType === 'show' ? 'Show' : 'Movie'}
                  </span>
                  {m.comingSoon && <span className="admin-card__soon">Coming Soon</span>}
                  {m.badgeLabel && (
                    <span
                      style={{
                        position: 'absolute',
                        left: '50%',
                        bottom: 0,
                        transform: 'translateX(-50%)',
                        background: '#e50914',
                        color: '#fff',
                        fontSize: '0.68rem',
                        fontWeight: 700,
                        padding: '2px 8px',
                        borderRadius: '3px 3px 0 0',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {m.badgeLabel}
                    </span>
                  )}
                </div>

                <div className="admin-card__body">
                  <div className="admin-card__title">{m.title}</div>
                  <div className="admin-card__slug">{m.id}</div>
                  <div className="admin-card__meta">
                    {[m.year, m.duration, m.ageRating].filter(Boolean).join(' • ')}
                  </div>
                  <div className="admin-card__actions">
                    <button className="admin-btn admin-btn--sm admin-btn--ghost" onClick={() => openEditMovie(m)}>
                      <Pencil size={14} />
                      <span>Edit</span>
                    </button>
                    <button
                      className="admin-btn admin-btn--sm admin-btn--ghost"
                      onClick={() => navigate(`/${m.id}`)}
                      title={`Open details page /${m.id}`}
                    >
                      <ExternalLink size={14} />
                    </button>
                    <button
                      className="admin-btn admin-btn--sm admin-btn--danger"
                      onClick={() => handleDeleteMovie(m)}
                      title="Delete title"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              </div>
            ))}
            {filteredMovies.length === 0 && (
              <div className="admin-empty">No titles match your search.</div>
            )}
          </div>
        </>
      ) : activeTab === 'hero' ? (
        <div className="admin-rows-list">
          <div className="admin-row-picker">
            <div className="admin-row-picker__col">
              <div className="admin-row-picker__label">
                Carousel Slides Order ({heroMovieIds.length})
              </div>
              <div className="admin-row-picker__list" style={{ maxHeight: '420px' }}>
                {heroMovieIds.length === 0 && (
                  <div className="admin-row-picker__empty">No slides selected. Default featured titles will show.</div>
                )}
                {heroMovieIds.map((mid, idx) => {
                  const m = movieById[mid];
                  return (
                    <div key={mid} className="admin-picker-item">
                      <span className="admin-picker-item__num">{idx + 1}</span>
                      <span className="admin-picker-item__title">{m?.title || mid}</span>
                      <div className="admin-picker-item__btns">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveHeroMovie(idx, -1)}
                          title="Move up"
                        >
                          <ArrowUp size={13} />
                        </button>
                        <button
                          type="button"
                          disabled={idx === heroMovieIds.length - 1}
                          onClick={() => moveHeroMovie(idx, 1)}
                          title="Move down"
                        >
                          <ArrowDown size={13} />
                        </button>
                        <button
                          type="button"
                          className="danger"
                          onClick={() => removeHeroMovie(mid)}
                          title="Remove"
                        >
                          <X size={13} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="admin-row-picker__col">
              <div className="admin-row-picker__label">Add Titles to Hero Carousel</div>
              <input
                className="admin-picker-search"
                placeholder="Search titles…"
                value={heroSearch}
                onChange={(e) => setHeroSearch(e.target.value)}
              />
              <div className="admin-row-picker__list" style={{ maxHeight: '380px' }}>
                {availableHeroMovies.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className="admin-picker-item is-addable"
                    onClick={() => addHeroMovie(m.id)}
                  >
                    <Plus size={14} />
                    <span className="admin-picker-item__title">{m.title}</span>
                  </button>
                ))}
                {availableHeroMovies.length === 0 && (
                  <div className="admin-row-picker__empty">No more matching titles.</div>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="admin-rows-list">
          {homeContentRows.length === 0 && (
            <div className="admin-empty">
              No rows found in <code>home_rows</code>. Click <strong>Add Row</strong> to create one.
            </div>
          )}
          {homeContentRows.map((row, idx) => (
            <div key={row.id} className={`admin-row-card ${!row.enabled ? 'is-disabled' : ''}`}>
              <div className="admin-row-card__order">
                <button
                  className="admin-icon-btn admin-icon-btn--sm"
                  disabled={idx === 0}
                  onClick={() => handleMoveRow(idx, -1)}
                  title="Move up"
                >
                  <ArrowUp size={15} />
                </button>
                <span>{row.sort_order}</span>
                <button
                  className="admin-icon-btn admin-icon-btn--sm"
                  disabled={idx === homeContentRows.length - 1}
                  onClick={() => handleMoveRow(idx, 1)}
                  title="Move down"
                >
                  <ArrowDown size={15} />
                </button>
              </div>

              <div className="admin-row-card__info">
                <div className="admin-row-card__title-line">
                  <h3>{row.title}</h3>
                  <span className="admin-row-badge">{row.row_type}</span>
                  {!row.enabled && <span className="admin-row-badge is-muted">Hidden</span>}
                </div>
                <p className="admin-row-card__count">
                  {row.movie_ids?.length || 0} title{(row.movie_ids?.length || 0) === 1 ? '' : 's'}
                  {row.movie_ids?.length > 0 && (
                    <span className="admin-row-card__preview">
                      {' '}— {row.movie_ids.slice(0, 4).map((id) => movieById[id]?.title || id).join(', ')}
                      {row.movie_ids.length > 4 ? '…' : ''}
                    </span>
                  )}
                </p>
              </div>

              <div className="admin-row-card__actions">
                <button
                  className="admin-icon-btn"
                  onClick={() => handleToggleRowEnabled(row)}
                  title={row.enabled ? 'Hide row' : 'Show row'}
                >
                  {row.enabled ? <Eye size={16} /> : <EyeOff size={16} />}
                </button>
                <button className="admin-btn admin-btn--sm admin-btn--ghost" onClick={() => openEditRow(row)}>
                  <Pencil size={14} />
                  <span>Edit</span>
                </button>
                <button className="admin-btn admin-btn--sm admin-btn--danger" onClick={() => handleDeleteRow(row)}>
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ── Title Editor Modal ── */}
      {editingMovie && (
        <div className="admin-modal-overlay" onClick={() => setEditingMovie(null)}>
          <form
            className="admin-modal"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveMovie}
          >
            <div className="admin-modal__header">
              <h2>{isNewMovie ? 'Add New Title' : `Edit: ${editingMovie.title}`}</h2>
              <button type="button" className="admin-icon-btn" onClick={() => setEditingMovie(null)}>
                <X size={20} />
              </button>
            </div>

            <div className="admin-modal__body">
              <div className="admin-form-grid">
                <label className="admin-field">
                  <span>Title *</span>
                  <input
                    required
                    value={editingMovie.title}
                    onChange={(e) => {
                      const title = e.target.value;
                      setEditingMovie({
                        ...editingMovie,
                        title,
                        ...(isNewMovie && !editingMovie.id ? { id: slugify(title) } : {}),
                      });
                    }}
                    placeholder="e.g. Ang Huling El Bimbo"
                  />
                </label>

                <label className="admin-field">
                  <span>ID / Slug *</span>
                  <input
                    required
                    value={editingMovie.id}
                    disabled={!isNewMovie}
                    onChange={(e) => setEditingMovie({ ...editingMovie, id: slugify(e.target.value) })}
                    placeholder="ang-huling-el-bimbo"
                  />
                </label>

                <label className="admin-field">
                  <span>Type</span>
                  <select
                    value={editingMovie.mediaType || 'movie'}
                    onChange={(e) =>
                      setEditingMovie({ ...editingMovie, mediaType: e.target.value as 'movie' | 'show' })
                    }
                  >
                    <option value="movie">Movie</option>
                    <option value="show">Show</option>
                  </select>
                </label>

                <label className="admin-field">
                  <span>Year</span>
                  <input
                    value={editingMovie.year}
                    onChange={(e) => setEditingMovie({ ...editingMovie, year: e.target.value })}
                    placeholder="2026"
                  />
                </label>

                {editingMovie.mediaType !== 'show' && (
                  <label className="admin-field">
                    <span>Duration</span>
                    <input
                      value={editingMovie.duration}
                      onChange={(e) => setEditingMovie({ ...editingMovie, duration: e.target.value })}
                      placeholder="1h 45m"
                    />
                  </label>
                )}

                <label className="admin-field">
                  <span>Age Rating</span>
                  <input
                    value={editingMovie.ageRating}
                    onChange={(e) => setEditingMovie({ ...editingMovie, ageRating: e.target.value })}
                    placeholder="PG-13"
                  />
                </label>

                <label className="admin-field">
                  <span>Rating</span>
                  <input
                    value={editingMovie.rating}
                    onChange={(e) => setEditingMovie({ ...editingMovie, rating: e.target.value })}
                    placeholder="9.5"
                  />
                </label>

                <label className="admin-field">
                  <span>Genres (comma-separated)</span>
                  <input
                    value={genreInput}
                    onChange={(e) => setGenreInput(e.target.value)}
                    placeholder="Musical, Drama, Nostalgia"
                  />
                </label>
              </div>

              <label className="admin-field">
                <span>Description</span>
                <textarea
                  rows={3}
                  value={editingMovie.description}
                  onChange={(e) => setEditingMovie({ ...editingMovie, description: e.target.value })}
                  placeholder="Write a compelling synopsis…"
                />
              </label>

              <h3 className="admin-section-label">
                Details Page ({editingMovie.id ? `/${editingMovie.id}` : '/your-slug'})
              </h3>
              <div
                className="admin-detail-preview"
                style={{
                  backgroundImage: (editingMovie.detailBanner || editingMovie.banner || editingMovie.thumbnail)
                    ? `url(${editingMovie.detailBanner || editingMovie.banner || editingMovie.thumbnail})`
                    : undefined,
                }}
              >
                <div className="admin-detail-preview__scrim" />
                <div className="admin-detail-preview__content">
                  {editingMovie.logo ? (
                    <img src={editingMovie.logo} alt={editingMovie.title} className="admin-detail-preview__logo" />
                  ) : (
                    <div className="admin-detail-preview__title">{editingMovie.title || 'Title Preview'}</div>
                  )}
                  <div className="admin-detail-preview__meta">
                    <span>{editingMovie.year || 'Year'}</span>
                    <span>{editingMovie.ageRating || 'PG'}</span>
                    {editingMovie.duration && <span>{editingMovie.duration}</span>}
                    {editingMovie.quality && <span>{editingMovie.quality}</span>}
                  </div>
                  <p className="admin-detail-preview__desc">
                    {editingMovie.description || 'Your description will appear here on the details page.'}
                  </p>
                </div>
              </div>

              <div className="admin-form-grid">
                <label className="admin-field">
                  <span>Quality Badge</span>
                  <input
                    value={editingMovie.quality || ''}
                    onChange={(e) => setEditingMovie({ ...editingMovie, quality: e.target.value })}
                    placeholder="HD or 4K"
                  />
                </label>
                <label className="admin-field">
                  <span>Content Warnings (comma-separated)</span>
                  <input
                    value={warningsInput}
                    onChange={(e) => setWarningsInput(e.target.value)}
                    placeholder="mature themes, language"
                  />
                </label>
                <label className="admin-field">
                  <span>Bottom Red Label</span>
                  <select
                    value={
                      !editingMovie.badgeLabel
                        ? ''
                        : ['Recently Added', 'New Episode', 'New Episodes', 'New Season', 'Leaving Soon', 'Watch Now'].includes(editingMovie.badgeLabel)
                          ? editingMovie.badgeLabel
                          : '__custom__'
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === '__custom__') {
                        setEditingMovie({ ...editingMovie, badgeLabel: editingMovie.badgeLabel || 'New' });
                      } else {
                        setEditingMovie({ ...editingMovie, badgeLabel: val });
                      }
                    }}
                  >
                    <option value="">None</option>
                    <option value="Recently Added">Recently Added</option>
                    <option value="New Episode">New Episode</option>
                    <option value="New Episodes">New Episodes</option>
                    <option value="New Season">New Season</option>
                    <option value="Leaving Soon">Leaving Soon</option>
                    <option value="Watch Now">Watch Now</option>
                    <option value="__custom__">Custom label…</option>
                  </select>
                </label>
                {editingMovie.badgeLabel && (
                  <label className="admin-field">
                    <span>Custom Label Text</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <input
                        style={{ flex: 1 }}
                        value={editingMovie.badgeLabel}
                        onChange={(e) => setEditingMovie({ ...editingMovie, badgeLabel: e.target.value })}
                        placeholder="e.g. Season Finale"
                      />
                      <span
                        style={{
                          background: '#e50914',
                          color: '#fff',
                          fontSize: '0.7rem',
                          fontWeight: 700,
                          padding: '4px 8px',
                          borderRadius: '3px',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {editingMovie.badgeLabel}
                      </span>
                    </div>
                  </label>
                )}
              </div>

              <h3 className="admin-section-label">Featured Column on Details Page</h3>
              <div className="admin-form-grid">
                <label className="admin-field">
                  <span>Featured Column Source</span>
                  <select
                    value={detailColMode}
                    onChange={(e) => setDetailColMode(e.target.value as DetailColMode)}
                  >
                    <option value="none">None (no featured column)</option>
                    <option value="linked">Use an existing Home Row</option>
                    <option value="custom">Custom list of titles</option>
                  </select>
                </label>

                {detailColMode !== 'none' && (
                  <label className="admin-field">
                    <span>Column Heading (optional)</span>
                    <input
                      value={detailColTitle}
                      onChange={(e) => setDetailColTitle(e.target.value)}
                      placeholder={detailColMode === 'linked' ? 'Defaults to row title' : 'More Like This'}
                    />
                  </label>
                )}

                {detailColMode === 'linked' && (
                  <label className="admin-field">
                    <span>Select Home Row</span>
                    <select
                      value={detailLinkedRowId}
                      onChange={(e) => setDetailLinkedRowId(e.target.value)}
                    >
                      <option value="">Choose a row…</option>
                      {homeContentRows
                        .filter((r) => r.row_type !== 'live')
                        .map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.title} ({r.movie_ids?.length || 0} titles)
                          </option>
                        ))}
                    </select>
                  </label>
                )}
              </div>

              {detailColMode === 'custom' && (
                <div className="admin-row-picker">
                  <div className="admin-row-picker__col">
                    <div className="admin-row-picker__label">
                      Selected ({detailCustomMovieIds.length})
                    </div>
                    <div className="admin-row-picker__list">
                      {detailCustomMovieIds.length === 0 && (
                        <div className="admin-row-picker__empty">No titles added yet.</div>
                      )}
                      {detailCustomMovieIds.map((mid, idx) => (
                        <div key={mid} className="admin-picker-item">
                          <span className="admin-picker-item__num">{idx + 1}</span>
                          <span className="admin-picker-item__title">
                            {movieById[mid]?.title || mid}
                          </span>
                          <div className="admin-picker-item__btns">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => {
                                const copy = [...detailCustomMovieIds];
                                [copy[idx], copy[idx - 1]] = [copy[idx - 1], copy[idx]];
                                setDetailCustomMovieIds(copy);
                              }}
                            >
                              <ArrowUp size={13} />
                            </button>
                            <button
                              type="button"
                              disabled={idx === detailCustomMovieIds.length - 1}
                              onClick={() => {
                                const copy = [...detailCustomMovieIds];
                                [copy[idx], copy[idx + 1]] = [copy[idx + 1], copy[idx]];
                                setDetailCustomMovieIds(copy);
                              }}
                            >
                              <ArrowDown size={13} />
                            </button>
                            <button
                              type="button"
                              className="danger"
                              onClick={() =>
                                setDetailCustomMovieIds(detailCustomMovieIds.filter((x) => x !== mid))
                              }
                            >
                              <X size={13} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="admin-row-picker__col">
                    <div className="admin-row-picker__label">Add Titles</div>
                    <input
                      className="admin-picker-search"
                      placeholder="Filter titles…"
                      value={detailMovieSearch}
                      onChange={(e) => setDetailMovieSearch(e.target.value)}
                    />
                    <div className="admin-row-picker__list">
                      {availableDetailMovies.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          className="admin-picker-item is-addable"
                          onClick={() => setDetailCustomMovieIds([...detailCustomMovieIds, m.id])}
                        >
                          <Plus size={14} />
                          <span className="admin-picker-item__title">{m.title}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              <h3 className="admin-section-label">
                {editingMovie.mediaType === 'show' ? 'Artwork & Trailers' : 'Media & Streams'}
              </h3>
              <div className="admin-form-grid">
                {editingMovie.mediaType !== 'show' && (
                  <label className="admin-field">
                    <span>Video URL (.m3u8 / .mp4)</span>
                    <input
                      value={editingMovie.videoUrl || ''}
                      onChange={(e) => setEditingMovie({ ...editingMovie, videoUrl: e.target.value })}
                      placeholder="https://.../index.m3u8"
                    />
                  </label>
                )}
                <label className="admin-field">
                  <span>Trailer URL</span>
                  <input
                    value={editingMovie.trailerUrl || ''}
                    onChange={(e) => setEditingMovie({ ...editingMovie, trailerUrl: e.target.value })}
                  />
                </label>
                <label className="admin-field">
                  <span>Vertical Clip / Tall Trailer URL</span>
                  <input
                    value={editingMovie.tallTrailerUrl || ''}
                    onChange={(e) => setEditingMovie({ ...editingMovie, tallTrailerUrl: e.target.value })}
                  />
                </label>
                <label className="admin-field">
                  <span>Trailer VTT URL</span>
                  <input
                    value={editingMovie.trailerVttUrl || ''}
                    onChange={(e) => setEditingMovie({ ...editingMovie, trailerVttUrl: e.target.value })}
                  />
                </label>
                <label className="admin-field">
                  <span>Thumbnail URL</span>
                  <input
                    value={editingMovie.thumbnail || ''}
                    onChange={(e) => setEditingMovie({ ...editingMovie, thumbnail: e.target.value })}
                  />
                </label>
                <label className="admin-field">
                  <span>Banner URL</span>
                  <input
                    value={editingMovie.banner || ''}
                    onChange={(e) => setEditingMovie({ ...editingMovie, banner: e.target.value })}
                  />
                </label>
                <label className="admin-field">
                  <span>Detail Banner URL</span>
                  <input
                    value={editingMovie.detailBanner || ''}
                    onChange={(e) => setEditingMovie({ ...editingMovie, detailBanner: e.target.value })}
                  />
                </label>
                <label className="admin-field">
                  <span>Detail Mobile Banner URL</span>
                  <input
                    value={editingMovie.detailMobileBanner || ''}
                    onChange={(e) => setEditingMovie({ ...editingMovie, detailMobileBanner: e.target.value })}
                  />
                </label>
                <label className="admin-field">
                  <span>Mobile Thumbnail URL</span>
                  <input
                    value={editingMovie.mobileThumbnail || ''}
                    onChange={(e) => setEditingMovie({ ...editingMovie, mobileThumbnail: e.target.value })}
                  />
                </label>
                <label className="admin-field">
                  <span>Mobile Banner URL</span>
                  <input
                    value={editingMovie.mobileBanner || ''}
                    onChange={(e) => setEditingMovie({ ...editingMovie, mobileBanner: e.target.value })}
                  />
                </label>
                <label className="admin-field">
                  <span>Logo URL</span>
                  <input
                    value={editingMovie.logo || ''}
                    onChange={(e) => setEditingMovie({ ...editingMovie, logo: e.target.value })}
                  />
                </label>
                {editingMovie.mediaType !== 'show' && (
                  <label className="admin-field">
                    <span>Download URL</span>
                    <input
                      value={editingMovie.downloadUrl || ''}
                      onChange={(e) => setEditingMovie({ ...editingMovie, downloadUrl: e.target.value })}
                    />
                  </label>
                )}
              </div>

              {editingMovie.mediaType === 'show' && (
                <div className="admin-seasons-manager">
                  <div className="admin-seasons-header">
                    <h3 className="admin-section-label" style={{ marginTop: 0 }}>
                      Seasons & Episodes ({(editingMovie.seasons || []).reduce((a, s) => a + s.episodes.length, 0)} episodes)
                    </h3>
                    <button
                      type="button"
                      className="admin-btn admin-btn--sm admin-btn--primary"
                      onClick={addSeason}
                    >
                      <Plus size={14} />
                      <span>Add Season</span>
                    </button>
                  </div>

                  {(!editingMovie.seasons || editingMovie.seasons.length === 0) ? (
                    <div className="admin-seasons-empty">
                      No seasons yet. Click <strong>Add Season</strong> to start adding episodes with their own stream URL, thumbnail, description, duration, and skip timestamps.
                    </div>
                  ) : (
                    <>
                      <div className="admin-season-tabs">
                        {editingMovie.seasons.map((season, sIdx) => (
                          <button
                            key={season.id || sIdx}
                            type="button"
                            className={`admin-pill ${activeSeasonIdx === sIdx ? 'is-active' : ''}`}
                            onClick={() => setActiveSeasonIdx(sIdx)}
                          >
                            {season.title || `Season ${season.seasonNumber}`} ({season.episodes.length})
                          </button>
                        ))}
                      </div>

                      {editingMovie.seasons[activeSeasonIdx] && (() => {
                        const sIdx = activeSeasonIdx;
                        const season = editingMovie.seasons![sIdx];
                        return (
                          <div className="admin-season-panel">
                            <div className="admin-form-grid">
                              <label className="admin-field">
                                <span>Season Title</span>
                                <input
                                  value={season.title}
                                  onChange={(e) => updateSeasonField(sIdx, { title: e.target.value })}
                                  placeholder="Season 1"
                                />
                              </label>
                              <div className="admin-season-meta-row">
                                <label className="admin-field" style={{ flex: 1 }}>
                                  <span>Season #</span>
                                  <input
                                    type="number"
                                    min={1}
                                    value={season.seasonNumber}
                                    onChange={(e) =>
                                      updateSeasonField(sIdx, {
                                        seasonNumber: parseInt(e.target.value, 10) || 1,
                                      })
                                    }
                                  />
                                </label>
                                <button
                                  type="button"
                                  className="admin-btn admin-btn--sm admin-btn--danger"
                                  onClick={() => deleteSeason(sIdx)}
                                  title="Delete season"
                                  style={{ alignSelf: 'flex-end', height: 39 }}
                                >
                                  <Trash2 size={14} />
                                  <span>Delete Season</span>
                                </button>
                              </div>
                            </div>

                            <div className="admin-episodes-list">
                              {season.episodes.map((ep, eIdx) => {
                                const isExpanded = expandedEpisodeId === ep.id;
                                return (
                                  <div key={ep.id} className={`admin-episode-card ${isExpanded ? 'is-expanded' : ''}`}>
                                    <div
                                      className="admin-episode-head"
                                      onClick={() => setExpandedEpisodeId(isExpanded ? null : ep.id)}
                                    >
                                      <div className="admin-episode-thumb-mini">
                                        {ep.thumbnail ? (
                                          <img src={ep.thumbnail} alt={ep.title} />
                                        ) : (
                                          <span>E{ep.episodeNumber}</span>
                                        )}
                                      </div>
                                      <div className="admin-episode-head-info">
                                        <span className="admin-episode-head-title">
                                          Ep {ep.episodeNumber} · {ep.title || 'Untitled'}
                                        </span>
                                        <span className="admin-episode-head-sub">
                                          {[
                                            ep.duration || 'No duration',
                                            ep.skipIntroEnd ? `Intro ${ep.skipIntroStart ?? 0}s–${ep.skipIntroEnd}s` : null,
                                            ep.endCreditsTime ? `Credits @${ep.endCreditsTime}s` : null,
                                          ]
                                            .filter(Boolean)
                                            .join(' • ')}
                                        </span>
                                      </div>
                                      <div className="admin-episode-head-actions" onClick={(e) => e.stopPropagation()}>
                                        <button
                                          type="button"
                                          disabled={eIdx === 0}
                                          onClick={() => moveEpisode(sIdx, eIdx, -1)}
                                          title="Move up"
                                        >
                                          <ArrowUp size={13} />
                                        </button>
                                        <button
                                          type="button"
                                          disabled={eIdx === season.episodes.length - 1}
                                          onClick={() => moveEpisode(sIdx, eIdx, 1)}
                                          title="Move down"
                                        >
                                          <ArrowDown size={13} />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => duplicateEpisode(sIdx, eIdx)}
                                          title="Duplicate episode"
                                        >
                                          <Copy size={13} />
                                        </button>
                                        <button
                                          type="button"
                                          className="danger"
                                          onClick={() => deleteEpisode(sIdx, eIdx)}
                                          title="Delete episode"
                                        >
                                          <Trash2 size={13} />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setExpandedEpisodeId(isExpanded ? null : ep.id)}
                                          title={isExpanded ? 'Collapse' : 'Expand'}
                                        >
                                          {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                                        </button>
                                      </div>
                                    </div>

                                    {isExpanded && (
                                      <div className="admin-episode-body">
                                        <div className="admin-form-grid">
                                          <label className="admin-field">
                                            <span>Episode #</span>
                                            <input
                                              type="number"
                                              min={1}
                                              value={ep.episodeNumber}
                                              onChange={(e) =>
                                                updateEpisodeField(sIdx, eIdx, {
                                                  episodeNumber: parseInt(e.target.value, 10) || 1,
                                                })
                                              }
                                            />
                                          </label>
                                          <label className="admin-field">
                                            <span>Episode Title *</span>
                                            <input
                                              value={ep.title}
                                              onChange={(e) => updateEpisodeField(sIdx, eIdx, { title: e.target.value })}
                                              placeholder="Pilot"
                                            />
                                          </label>
                                          <label className="admin-field">
                                            <span>Duration</span>
                                            <input
                                              value={ep.duration}
                                              onChange={(e) => updateEpisodeField(sIdx, eIdx, { duration: e.target.value })}
                                              placeholder="45m"
                                            />
                                          </label>
                                          <label className="admin-field">
                                            <span>Air Date (optional)</span>
                                            <input
                                              type="date"
                                              value={ep.airDate || ''}
                                              onChange={(e) => updateEpisodeField(sIdx, eIdx, { airDate: e.target.value })}
                                            />
                                          </label>
                                          <label className="admin-field">
                                            <span>Video URL (.m3u8 / .mp4)</span>
                                            <input
                                              value={ep.videoUrl}
                                              onChange={(e) => updateEpisodeField(sIdx, eIdx, { videoUrl: e.target.value })}
                                              placeholder="https://.../ep1.m3u8"
                                            />
                                          </label>
                                          <label className="admin-field">
                                            <span>Thumbnail URL</span>
                                            <input
                                              value={ep.thumbnail}
                                              onChange={(e) => updateEpisodeField(sIdx, eIdx, { thumbnail: e.target.value })}
                                              placeholder="https://.../thumb.jpg"
                                            />
                                          </label>
                                        </div>

                                        <label className="admin-field">
                                          <span>Description</span>
                                          <textarea
                                            rows={2}
                                            value={ep.description}
                                            onChange={(e) => updateEpisodeField(sIdx, eIdx, { description: e.target.value })}
                                            placeholder="Brief episode summary…"
                                          />
                                        </label>

                                        <div className="admin-ep-timestamps">
                                          <label className="admin-field">
                                            <span>Skip Intro Start (s)</span>
                                            <input
                                              type="number"
                                              placeholder="0"
                                              value={ep.skipIntroStart ?? ''}
                                              onChange={(e) =>
                                                updateEpisodeField(sIdx, eIdx, {
                                                  skipIntroStart: parseOptionalNum(e.target.value),
                                                })
                                              }
                                            />
                                          </label>
                                          <label className="admin-field">
                                            <span>Skip Intro End (s)</span>
                                            <input
                                              type="number"
                                              placeholder="45"
                                              value={ep.skipIntroEnd ?? ''}
                                              onChange={(e) =>
                                                updateEpisodeField(sIdx, eIdx, {
                                                  skipIntroEnd: parseOptionalNum(e.target.value),
                                                })
                                              }
                                            />
                                          </label>
                                          <label className="admin-field">
                                            <span>End Credits Time (s)</span>
                                            <input
                                              type="number"
                                              placeholder="2640"
                                              value={ep.endCreditsTime ?? ''}
                                              onChange={(e) =>
                                                updateEpisodeField(sIdx, eIdx, {
                                                  endCreditsTime: parseOptionalNum(e.target.value),
                                                })
                                              }
                                            />
                                          </label>
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                );
                              })}

                              <button
                                type="button"
                                className="admin-btn admin-btn--sm admin-btn--ghost"
                                onClick={() => addEpisode(sIdx)}
                                style={{ alignSelf: 'flex-start' }}
                              >
                                <Plus size={14} />
                                <span>Add Episode to {season.title || `Season ${season.seasonNumber}`}</span>
                              </button>
                            </div>
                          </div>
                        );
                      })()}
                    </>
                  )}
                </div>
              )}

              <h3 className="admin-section-label">
                {editingMovie.mediaType === 'show' ? 'Flags' : 'Flags & Skip Timestamps (seconds)'}
              </h3>
              <div className="admin-checkbox-row">
                <label className="admin-check">
                  <input
                    type="checkbox"
                    checked={!!editingMovie.isOriginal}
                    onChange={(e) => setEditingMovie({ ...editingMovie, isOriginal: e.target.checked })}
                  />
                  <span>LSFPlus Original</span>
                </label>
                <label className="admin-check">
                  <input
                    type="checkbox"
                    checked={!!editingMovie.comingSoon}
                    onChange={(e) => setEditingMovie({ ...editingMovie, comingSoon: e.target.checked })}
                  />
                  <span>Coming Soon</span>
                </label>
              </div>

              <div className="admin-form-grid">
                {editingMovie.comingSoon && (
                  <>
                    <label className="admin-field">
                      <span>Release Date</span>
                      <input
                        type="date"
                        value={editingMovie.releaseDate || ''}
                        onChange={(e) => setEditingMovie({ ...editingMovie, releaseDate: e.target.value })}
                      />
                    </label>
                    <label className="admin-field">
                      <span>Release Time</span>
                      <input
                        type="time"
                        value={editingMovie.releaseTime || ''}
                        onChange={(e) => setEditingMovie({ ...editingMovie, releaseTime: e.target.value })}
                      />
                    </label>
                  </>
                )}
                {editingMovie.mediaType !== 'show' && (
                  <>
                    <label className="admin-field">
                      <span>Skip Intro Start (s)</span>
                      <input
                        type="number"
                        value={editingMovie.skipIntroStart ?? ''}
                        onChange={(e) =>
                          setEditingMovie({ ...editingMovie, skipIntroStart: parseOptionalNum(e.target.value) })
                        }
                      />
                    </label>
                    <label className="admin-field">
                      <span>Skip Intro End (s)</span>
                      <input
                        type="number"
                        value={editingMovie.skipIntroEnd ?? ''}
                        onChange={(e) =>
                          setEditingMovie({ ...editingMovie, skipIntroEnd: parseOptionalNum(e.target.value) })
                        }
                      />
                    </label>
                    <label className="admin-field">
                      <span>End Credits Time (s)</span>
                      <input
                        type="number"
                        value={editingMovie.endCreditsTime ?? ''}
                        onChange={(e) =>
                          setEditingMovie({ ...editingMovie, endCreditsTime: parseOptionalNum(e.target.value) })
                        }
                      />
                    </label>
                  </>
                )}
              </div>
            </div>

            <div className="admin-modal__footer">
              {!isNewMovie && editingMovie.id && (
                <button
                  type="button"
                  className="admin-btn admin-btn--ghost"
                  style={{ marginRight: 'auto' }}
                  onClick={() => window.open(`/${editingMovie.id}`, '_blank')}
                >
                  <ExternalLink size={15} />
                  <span>Open /{editingMovie.id}</span>
                </button>
              )}
              <button type="button" className="admin-btn admin-btn--ghost" onClick={() => setEditingMovie(null)}>
                Cancel
              </button>
              <button type="submit" className="admin-btn admin-btn--primary" disabled={savingMovie}>
                {savingMovie ? <Loader2 className="admin-spin" size={16} /> : <Save size={16} />}
                <span>{savingMovie ? 'Saving…' : 'Save Title'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ── Home Row Editor Modal ── */}
      {editingRow && (
        <div className="admin-modal-overlay" onClick={() => setEditingRow(null)}>
          <form
            className="admin-modal"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveRow}
          >
            <div className="admin-modal__header">
              <h2>{editingRow.id ? `Edit Row: ${editingRow.title}` : 'Add Home Row'}</h2>
              <button type="button" className="admin-icon-btn" onClick={() => setEditingRow(null)}>
                <X size={20} />
              </button>
            </div>

            <div className="admin-modal__body">
              <div className="admin-form-grid">
                <label className="admin-field">
                  <span>Row Title *</span>
                  <input
                    required
                    value={editingRow.title}
                    onChange={(e) => setEditingRow({ ...editingRow, title: e.target.value })}
                    placeholder="e.g. Trending Now"
                  />
                </label>

                <label className="admin-field">
                  <span>Row Type</span>
                  <select
                    value={editingRow.row_type}
                    onChange={(e) => setEditingRow({ ...editingRow, row_type: e.target.value as HomeRowType })}
                  >
                    <option value="standard">Standard Row</option>
                    <option value="top10">Top 10</option>
                    <option value="collection">Collection Showcase</option>
                    <option value="live">Live Stream</option>
                  </select>
                </label>

                <label className="admin-field">
                  <span>Sort Order</span>
                  <input
                    type="number"
                    value={editingRow.sort_order}
                    onChange={(e) =>
                      setEditingRow({ ...editingRow, sort_order: parseInt(e.target.value, 10) || 0 })
                    }
                  />
                </label>

                <label className="admin-check admin-check--inline">
                  <input
                    type="checkbox"
                    checked={editingRow.enabled}
                    onChange={(e) => setEditingRow({ ...editingRow, enabled: e.target.checked })}
                  />
                  <span>Visible on Home page</span>
                </label>
              </div>

              {editingRow.row_type === 'collection' && (
                <>
                  <h3 className="admin-section-label">Collection Showcase Options</h3>
                  <div className="admin-form-grid">
                    <label className="admin-field">
                      <span>Subtitle</span>
                      <input
                        value={editingRow.subtitle || ''}
                        onChange={(e) => setEditingRow({ ...editingRow, subtitle: e.target.value })}
                      />
                    </label>
                    <label className="admin-field">
                      <span>See All Path</span>
                      <input
                        value={editingRow.see_all_path || ''}
                        onChange={(e) => setEditingRow({ ...editingRow, see_all_path: e.target.value })}
                        placeholder="/collections/el-bimbo"
                      />
                    </label>
                    <label className="admin-field">
                      <span>Desktop Background URL</span>
                      <input
                        value={editingRow.background_url || ''}
                        onChange={(e) => setEditingRow({ ...editingRow, background_url: e.target.value })}
                      />
                    </label>
                    <label className="admin-field">
                      <span>Mobile Background URL</span>
                      <input
                        value={editingRow.mobile_bg_url || ''}
                        onChange={(e) => setEditingRow({ ...editingRow, mobile_bg_url: e.target.value })}
                      />
                    </label>
                    <label className="admin-field">
                      <span>Logo URL</span>
                      <input
                        value={editingRow.logo_url || ''}
                        onChange={(e) => setEditingRow({ ...editingRow, logo_url: e.target.value })}
                      />
                    </label>
                  </div>
                </>
              )}

              <h3 className="admin-section-label">
                Titles in this Row ({editingRow.movie_ids.length})
              </h3>
              <div className="admin-row-picker">
                <div className="admin-row-picker__col">
                  <div className="admin-row-picker__label">Selected Order</div>
                  <div className="admin-row-picker__list">
                    {editingRow.movie_ids.length === 0 && (
                      <div className="admin-row-picker__empty">No titles added yet.</div>
                    )}
                    {editingRow.movie_ids.map((mid, idx) => {
                      const m = movieById[mid];
                      return (
                        <div key={mid} className="admin-picker-item">
                          <span className="admin-picker-item__num">{idx + 1}</span>
                          <span className="admin-picker-item__title">{m?.title || mid}</span>
                          <div className="admin-picker-item__btns">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveRowMovie(idx, -1)}
                              title="Move up"
                            >
                              <ArrowUp size={13} />
                            </button>
                            <button
                              type="button"
                              disabled={idx === editingRow.movie_ids.length - 1}
                              onClick={() => moveRowMovie(idx, 1)}
                              title="Move down"
                            >
                              <ArrowDown size={13} />
                            </button>
                            <button
                              type="button"
                              className="danger"
                              onClick={() => removeMovieFromRow(mid)}
                              title="Remove"
                            >
                              <X size={13} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="admin-row-picker__col">
                  <div className="admin-row-picker__label">Add Titles</div>
                  <input
                    className="admin-picker-search"
                    placeholder="Filter titles…"
                    value={rowMovieSearch}
                    onChange={(e) => setRowMovieSearch(e.target.value)}
                  />
                  <div className="admin-row-picker__list">
                    {availableRowMovies.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        className="admin-picker-item is-addable"
                        onClick={() => addMovieToRow(m.id)}
                      >
                        <Plus size={14} />
                        <span className="admin-picker-item__title">{m.title}</span>
                      </button>
                    ))}
                    {availableRowMovies.length === 0 && (
                      <div className="admin-row-picker__empty">No more matching titles.</div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div className="admin-modal__footer">
              <button type="button" className="admin-btn admin-btn--ghost" onClick={() => setEditingRow(null)}>
                Cancel
              </button>
              <button type="submit" className="admin-btn admin-btn--primary" disabled={savingRow}>
                {savingRow ? <Loader2 className="admin-spin" size={16} /> : <Save size={16} />}
                <span>{savingRow ? 'Saving…' : 'Save Row'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {toast && (
        <div className="admin-toast">
          <Check size={16} />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
