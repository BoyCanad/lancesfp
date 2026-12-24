import { useState, useEffect, useRef } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { allMovies as staticAllMovies } from '../data/movies';
import { fetchAllMovies } from '../services/movieService';
import { MovieCard } from '../components/ContentRow';
import { PlayCircle, ArrowLeft, Mic, Download, Search as SearchIcon, X, Bell } from 'lucide-react';
import './Search.css';

export default function Search() {
  const [searchParams] = useSearchParams();
  const query = searchParams.get('q') || '';
  const navigate = useNavigate();
  const desktopInputRef = useRef<HTMLInputElement>(null);
  const [results, setResults] = useState<any[]>([]);
  const [windowWidth, setWindowWidth] = useState(window.innerWidth);
  const [allMovies, setAllMovies] = useState(staticAllMovies);

  // Load from Supabase once
  useEffect(() => {
    fetchAllMovies().then(setAllMovies);
  }, []);

  useEffect(() => {
    const handleResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const isMobile = windowWidth <= 768;
  const isSearchEmpty = query.trim().length === 0;

  // Auto-focus desktop search input on mount
  useEffect(() => {
    if (!isMobile && desktopInputRef.current) {
      desktopInputRef.current.focus();
    }
  }, [isMobile]);

  useEffect(() => {
    if (!isSearchEmpty) {
      const lowerQuery = query.toLowerCase();
      const filtered = allMovies.filter(m =>
        m.title.toLowerCase().includes(lowerQuery) ||
        m.description.toLowerCase().includes(lowerQuery) ||
        m.genre.some(g => g.toLowerCase().includes(lowerQuery)) ||
        (m.ageRating && m.ageRating.toLowerCase().includes(lowerQuery))
      );
      // Remove duplicates
      const uniqueResults = Array.from(new Map(filtered.map(item => [item.id, item])).values());
      setResults(uniqueResults);
    } else {
      // Unique trending / recommended titles for empty state (both desktop & mobile)
      const uniqueAll = Array.from(new Map(allMovies.map(item => [item.id, item])).values());
      setResults(uniqueAll.slice(0, isMobile ? 8 : 16));
    }
  }, [query, isMobile, isSearchEmpty, allMovies]);

  const handleMovieClick = (movie: any) => {
    const pathMap: Record<string, string> = {
      'ang-huling-el-bimbo-play': '/ang-huling-el-bimbo-play',
      'minsan': '/minsan',
      'tindahan-ni-aling-nena': '/tindahan-ni-aling-nena',
      'alapaap-overdrive': '/alapaap-overdrive',
      'spoliarium-graduation': '/spoliarium-graduation',
      'pare-ko': '/pare-ko',
      'tama-ka-ligaya': '/tama-ka-ligaya',
      'ang-huling-el-bimbo': '/ang-huling-el-bimbo',
      'beyond-the-last-dance': '/beyond-the-last-dance',
      'after-hours': '/after-hours',
      'bukang-liwayway-takipsilim': '/bukang-liwayway-takipsilim',
      'a-day-in-my-life-stem': '/a-day-in-my-life-stem',
      't1': '/11-stem-a'
    };
    
    navigate(pathMap[movie.id] || `/${movie.id}`);
  };

  const onSearchQueryChange = (val: string) => {
    if (val.trim()) {
      navigate(`/search?q=${encodeURIComponent(val)}`, { replace: true });
    } else {
      navigate('/search', { replace: true });
    }
  };

  return (
    <div className={`search-page ${!isMobile ? 'search-page--desktop' : ''}`}>
      {isMobile ? (
        <>
          <div className="search-page__mobile-container">
            <header className="search-page__mobile-header">
              <button className="search-page__back-btn" onClick={() => navigate('/browse')}>
                <ArrowLeft size={24} color="white" />
              </button>
              <div className="search-page__header-right">
                <Download size={24} color="white" />
              </div>
            </header>
            
            <div className="search-page__mobile-search-bar">
              <SearchIcon size={20} color="#b3b3b3" className="search-page__bar-icon" />
              <input 
                type="text" 
                placeholder="Search shows, movies, names..."
                value={query}
                onChange={(e) => onSearchQueryChange(e.target.value)}
                className="search-page__bar-input"
              />
              {query ? (
                <X size={20} color="#b3b3b3" onClick={() => onSearchQueryChange('')} />
              ) : (
                <Mic size={20} color="#b3b3b3" />
              )}
            </div>
          </div>

          {isSearchEmpty ? (
            <div className="search-page__mobile-rec">
              <h2 className="search-page__title">Recommended TV Shows & Movies</h2>
              <div className="search-page__list">
                {results.map(movie => (
                  <div 
                    key={movie.id} 
                    className="search-page__list-item"
                    onClick={() => handleMovieClick(movie)}
                  >
                    <div className="search-page__item-thumb">
                      <img src={movie.thumbnail} alt={movie.title} />
                    </div>
                    <div className="search-page__item-info">
                      <span className="search-page__item-title">{movie.title}</span>
                      {movie.comingSoon && (
                        <span className="search-page__item-coming-soon">
                          {movie.releaseDate ? `Releasing ${movie.releaseDate}` : 'Remind Me'}
                        </span>
                      )}
                    </div>
                    <div className="search-page__item-action">
                      {movie.comingSoon ? <Bell size={24} color="white" /> : <PlayCircle size={28} color="white" strokeWidth={1.5} />}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : results.length === 0 ? (
            <div className="search-page__no-results">
              <p>Your search for "{query}" did not have any matches.</p>
              <ul>
                <li>Try different keywords</li>
                <li>Looking for a movie or TV show?</li>
                <li>Try using a movie, TV show title, or a genre</li>
              </ul>
            </div>
          ) : (
            <>
              <h2 className="search-page__title">Movies & TV</h2>
              <div className="search-page__grid">
                {results.map(movie => (
                  <div key={movie.id} className="search-page__item">
                    <MovieCard 
                      movie={movie} 
                      onClick={() => handleMovieClick(movie)} 
                    />
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      ) : (
        <div className="search-desktop">
          {/* Large Liquid Glass Search Bar */}
          <div className="search-desktop__bar">
            <SearchIcon size={22} className="search-desktop__bar-icon" />
            <input
              ref={desktopInputRef}
              type="text"
              className="search-desktop__input"
              placeholder="Movies, shows, people"
              value={query}
              onChange={(e) => onSearchQueryChange(e.target.value)}
            />
            {query && (
              <button
                type="button"
                className="search-desktop__clear"
                onClick={() => {
                  onSearchQueryChange('');
                  desktopInputRef.current?.focus();
                }}
                aria-label="Clear search"
              >
                <X size={18} />
              </button>
            )}
          </div>

          <h2 className="search-desktop__heading">
            {isSearchEmpty ? 'Trending now' : `Results for "${query}"`}
          </h2>

          {results.length === 0 && !isSearchEmpty ? (
            <div className="search-page__no-results">
              <p>Your search for "{query}" did not have any matches.</p>
              <ul>
                <li>Try different keywords</li>
                <li>Looking for a movie or TV show?</li>
                <li>Try using a movie, TV show title, or a genre</li>
              </ul>
            </div>
          ) : (
            <div className="search-desktop__grid">
              {results.map(movie => (
                <div
                  key={movie.id}
                  className="search-desktop__card"
                  onClick={() => handleMovieClick(movie)}
                >
                  <div className="search-desktop__thumb">
                    <img
                      src={movie.cardBanner || movie.banner || movie.thumbnail}
                      alt={movie.title}
                      loading="lazy"
                    />
                  </div>
                  <div className="search-desktop__info">
                    <div className="search-desktop__title">{movie.title}</div>
                    <div className="search-desktop__meta">
                      {movie.year && <span>{movie.year}</span>}
                      <span>{movie.mediaType === 'show' ? 'Show' : 'Movie'}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
