import { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Lock, Pencil, X, Plus } from 'lucide-react';
import { getProfiles, getCachedProfiles } from '../services/profileService';
import type { Profile } from '../services/profileService';
import { elBimboFeatured, allMovies as staticAllMovies, type Movie } from '../data/movies';
import { fetchAllMovies } from '../services/movieService';
import { useLanguage } from '../i18n/LanguageContext';
import './ProfilePicker.css';

const shuffleMovies = (list: Movie[]): Movie[] => {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
};

const getShowcasePool = (movies: Movie[]): Movie[] => {
  const unique = Array.from(new Map(movies.map(m => [m.id, m])).values());
  const withArt = unique.filter(m => m.banner || m.detailBanner);
  return shuffleMovies(withArt.length > 0 ? withArt : [elBimboFeatured]);
};

export default function ProfilePicker() {
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useLanguage();
  const [isManaging, setIsManaging] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('manage') === 'true') {
      setIsManaging(true);
    }
  }, []);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);
  const [isMobile, setIsMobile] = useState(window.innerWidth <= 768);
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [showcasePool, setShowcasePool] = useState<Movie[]>(() => getShowcasePool(staticAllMovies));
  const [showcaseIdx, setShowcaseIdx] = useState(0);
  const [isBlackFading, setIsBlackFading] = useState(false);

  const [showPinModal, setShowPinModal] = useState(false);
  const [selectedProfile, setSelectedProfile] = useState<Profile | null>(null);
  const [pinEntry, setPinEntry] = useState(['', '', '', '']);
  const [pinError, setPinError] = useState(false);

  const pinRefs = [
    useRef<HTMLInputElement>(null),
    useRef<HTMLInputElement>(null),
    useRef<HTMLInputElement>(null),
    useRef<HTMLInputElement>(null),
  ];

  useEffect(() => {
    getProfiles()
      .then((data) => {
        if (data.length === 0) {
          navigate('/CreateProfile');
        } else {
          setProfiles(data);
        }
      })
      .catch(() => {
        // Network failed — check if we have cached profiles before giving up
        const cached = getCachedProfiles();
        if (cached.length > 0) {
          setProfiles(cached);
        } else {
          navigate('/CreateProfile');
        }
      })
      .finally(() => setLoading(false));

    const handleResize = () => setIsMobile(window.innerWidth <= 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [navigate]);

  // Fetch all movies for the randomized desktop backdrop carousel
  useEffect(() => {
    let active = true;
    fetchAllMovies()
      .then((movies) => {
        if (!active || !movies.length) return;
        const pool = getShowcasePool(movies);
        setShowcasePool(pool);
        setShowcaseIdx(0);
      })
      .catch(() => {
        // Keep shuffled static fallback pool
      });
    return () => { active = false; };
  }, []);

  // Auto-cycle desktop backdrop with a fade-to-black transition
  useEffect(() => {
    if (isMobile || showcasePool.length <= 1) return;

    let swapTimer: number | null = null;
    let fadeInTimer: number | null = null;

    const interval = window.setInterval(() => {
      setIsBlackFading(true);
      swapTimer = window.setTimeout(() => {
        setShowcaseIdx((prev) => {
          const next = prev + 1;
          if (next >= showcasePool.length) {
            setShowcasePool((current) => shuffleMovies(current));
            return 0;
          }
          return next;
        });
        fadeInTimer = window.setTimeout(() => {
          setIsBlackFading(false);
        }, 140);
      }, 720);
    }, 7500);

    return () => {
      window.clearInterval(interval);
      if (swapTimer) window.clearTimeout(swapTimer);
      if (fadeInTimer) window.clearTimeout(fadeInTimer);
    };
  }, [isMobile, showcasePool.length]);

  useEffect(() => {
    if (profiles.length > 0 && location.state?.autoSelect) {
      const target = profiles.find(p => p.id === location.state.autoSelect);
      if (target) {
        handleProfileClick(target);
      }
    }
  }, [profiles, location.state]);

  const handleProfileClick = (profile: Profile) => {
    if (isManaging) {
      if (isMobile) {
        navigate(`/EditProfile/${profile.id}`);
      } else {
        navigate(`/ManageProfile/${profile.id}`);
      }
    } else {
      setSelectedProfile(profile);
      if (profile.locked) {
        setPinEntry(['', '', '', '']);
        setPinError(false);
        setShowPinModal(true);
      } else {
        localStorage.setItem('activeProfile', JSON.stringify(profile));
        window.dispatchEvent(new Event('profileChanged'));
        // Small delay for visual feedback before navigation starts
        setTimeout(() => navigate('/browse', { state: { fromProfileSwap: true, profileImage: profile.image } }), 400);
      }
    }
  };

  const handlePinChange = (index: number, value: string) => {
    if (!/^\d*$/.test(value)) return;

    setPinError(false);
    const newPin = [...pinEntry];
    newPin[index] = value.substring(value.length - 1);
    setPinEntry(newPin);

    // Auto-advance
    if (value && index < 3) {
      pinRefs[index + 1].current?.focus();
    } else if (index === 3 && value) {
      // Validate
      const fullTyped = newPin.join('');
      if (fullTyped.length === 4) {
        if (fullTyped === selectedProfile?.pin || selectedProfile?.pin === undefined) {
          localStorage.setItem('activeProfile', JSON.stringify(selectedProfile));
          window.dispatchEvent(new Event('profileChanged'));
          setShowPinModal(false);
          setTimeout(() => {
            navigate('/browse', { state: { fromProfileSwap: true, profileImage: selectedProfile?.image } });
          }, 400);
        } else {
          setPinError(true);
          setPinEntry(['', '', '', '']);
          pinRefs[0].current?.focus();
        }
      }
    }
  };

  const handlePinKeyDown = (index: number, e: React.KeyboardEvent) => {
    if (e.key === 'Backspace' && !pinEntry[index] && index > 0) {
      pinRefs[index - 1].current?.focus();
    }
  };

  // Desktop keyboard navigation (ArrowUp / ArrowDown / Enter)
  useEffect(() => {
    if (isMobile || showPinModal || profiles.length === 0) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const totalItems = profiles.length < 5 ? profiles.length + 1 : profiles.length;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setFocusedIndex((prev) => (prev + 1) % totalItems);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setFocusedIndex((prev) => (prev - 1 + totalItems) % totalItems);
      } else if (e.key === 'Enter' && document.activeElement?.tagName !== 'BUTTON') {
        if (focusedIndex < profiles.length) {
          handleProfileClick(profiles[focusedIndex]);
        } else {
          navigate('/CreateProfile');
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isMobile, showPinModal, profiles, focusedIndex, isManaging]);

  if (loading) {
    return null;
  }

  if (!isMobile) {
    const canAddProfile = profiles.length < 5;
    const activeShowcase = showcasePool[showcaseIdx] || elBimboFeatured;
    const backdropUrl = activeShowcase?.detailBanner || activeShowcase?.banner;
    return (
      <div className="pp-desktop">
        {/* Full-bleed randomized featured backdrop artwork with fade-to-black transitions */}
        {backdropUrl && (
          <div
            key={activeShowcase.id}
            className={`pp-desktop__bg ${isBlackFading ? 'is-fading-out' : ''}`}
            style={{ backgroundImage: `url(${backdropUrl})` }}
          />
        )}
        {/* Black transition veil */}
        <div className={`pp-desktop__black-fade ${isBlackFading ? 'is-active' : ''}`} />
        {/* Seamless dark obsidian + subtle purple theme vignette */}
        <div className="pp-desktop__scrim" />
        <div className="pp-desktop__glow" />

        {/* Left Vertical Profile Rail */}
        <aside className="pp-desktop__rail">
          <div className="pp-desktop__brand">
            <img
              src="https://figlafktafkwzmgeyslw.supabase.co/storage/v1/object/public/Offline/logo.gif"
              alt="LSFPlus"
              className="pp-desktop__brand-logo"
            />
            <span className="pp-desktop__subtitle" key={isManaging ? 'manage' : 'choose'}>
              {isManaging ? t('profile.manage') : 'Choose a Profile'}
            </span>
          </div>

          <ul className="pp-desktop__list">
            {profiles.map((profile, idx) => {
              const isFocused = focusedIndex === idx;
              return (
                <li
                  key={profile.id}
                  className={`pp-desktop__item ${isFocused ? 'is-focused' : ''}`}
                  onMouseEnter={() => setFocusedIndex(idx)}
                >
                  <button
                    type="button"
                    className={`pp-desktop__edit-btn ${isFocused || isManaging ? 'visible' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      navigate(`/ManageProfile/${profile.id}`);
                    }}
                    title={`Manage ${profile.name}`}
                    aria-label={`Manage ${profile.name}`}
                  >
                    <Pencil size={18} strokeWidth={1.8} />
                  </button>

                  <button
                    type="button"
                    className="pp-desktop__profile-btn"
                    onFocus={() => setFocusedIndex(idx)}
                    onClick={() => handleProfileClick(profile)}
                  >
                    <div className="pp-desktop__avatar-frame">
                      <img
                        src={profile.image}
                        alt={profile.name}
                        className="pp-desktop__avatar"
                      />
                      {profile.locked && (
                        <div className="pp-desktop__lock-badge" aria-label="Locked profile">
                          <Lock size={13} />
                        </div>
                      )}
                      {isManaging && (
                        <div className="pp-desktop__manage-overlay">
                          <Pencil size={24} color="white" />
                        </div>
                      )}
                    </div>

                    <span className="pp-desktop__name">{profile.name}</span>
                  </button>
                </li>
              );
            })}

            {canAddProfile && (
              <li
                className={`pp-desktop__item pp-desktop__item--add ${focusedIndex === profiles.length ? 'is-focused' : ''}`}
                onMouseEnter={() => setFocusedIndex(profiles.length)}
              >
                <span className="pp-desktop__edit-spacer" aria-hidden="true" />
                <button
                  type="button"
                  className="pp-desktop__profile-btn"
                  onFocus={() => setFocusedIndex(profiles.length)}
                  onClick={() => navigate('/CreateProfile')}
                >
                  <div className="pp-desktop__avatar-frame pp-desktop__add-tile">
                    <Plus size={focusedIndex === profiles.length ? 36 : 26} strokeWidth={2.2} />
                  </div>
                  <span className="pp-desktop__name">{t('profile.add')}</span>
                </button>
              </li>
            )}
          </ul>

          {isManaging && (
            <button
              type="button"
              className="pp-desktop__done-btn"
              onClick={() => setIsManaging(false)}
            >
              {t('profile.done')}
            </button>
          )}
        </aside>

        {/* Bottom-Right Featured Artwork Metadata */}
        {activeShowcase && (
          <div
            key={`sc-${activeShowcase.id}`}
            className={`pp-desktop__showcase ${isBlackFading ? 'is-fading-out' : ''}`}
          >
            {activeShowcase.logo ? (
              <img
                src={activeShowcase.logo}
                alt={activeShowcase.title}
                className="pp-desktop__showcase-logo"
              />
            ) : (
              <h2 className="pp-desktop__showcase-title">{activeShowcase.title}</h2>
            )}
            {activeShowcase.genre?.length > 0 && (
              <div className="pp-desktop__showcase-genres">
                {activeShowcase.genre.slice(0, 3).map((g, i) => (
                  <span key={g}>
                    {i > 0 && <span className="pp-desktop__genre-dot">•</span>}
                    {g}
                  </span>
                ))}
              </div>
            )}
            <p className="pp-desktop__showcase-tagline">
              {activeShowcase.id === 'ang-huling-el-bimbo-play'
                ? 'Best in Musical \u00A0•\u00A0 Best in Poster'
                : [activeShowcase.year, activeShowcase.duration].filter(Boolean).join(' \u00A0•\u00A0 ')}
            </p>
          </div>
        )}

        {showPinModal && selectedProfile && (
          <div className="profile-picker__pin-overlay">
            <div className="profile-picker__pin-modal pp-desktop__pin-modal">
              <button className="profile-picker__close-btn" onClick={() => setShowPinModal(false)}>
                <X size={24} color="white" />
              </button>
              <h2 className="profile-picker__pin-title">Profile Lock is on</h2>
              <p className="profile-picker__pin-subtitle">Enter your PIN to access this profile.</p>

              <div className="profile-picker__pin-boxes">
                {pinEntry.map((digit, i) => (
                  <input
                    key={i}
                    ref={pinRefs[i]}
                    type="password"
                    className={`profile-picker__pin-input ${pinError ? 'error' : ''}`}
                    value={digit}
                    onChange={(e) => handlePinChange(i, e.target.value)}
                    onKeyDown={(e) => handlePinKeyDown(i, e)}
                    autoFocus={i === 0}
                    inputMode="numeric"
                    pattern="[0-9]*"
                  />
                ))}
              </div>
              {pinError && <p style={{ color: '#e50914', marginTop: '1rem' }}>Incorrect PIN. Please try again.</p>}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={`profile-picker-container ${isMobile ? 'profile-picker--mobile' : ''}`}>
      {isMobile && elBimboFeatured && (
        <div
          className="profile-picker__hero-bg"
          style={{ backgroundImage: `url(${elBimboFeatured.mobileBanner})` }}
        />
      )}
      {isMobile && <div className="profile-picker__mobile-bg-gradient" />}

      <div className="profile-picker__inner">
        {isMobile && (
          <div className="profile-picker__mobile-hero-info">
            {elBimboFeatured.logo ? (
              <img src={elBimboFeatured.logo} alt={elBimboFeatured.title} className="profile-picker__mobile-logo" />
            ) : (
              <h1 className="profile-picker__mobile-title">{elBimboFeatured.title}</h1>
            )}
            <p className="profile-picker__mobile-subtitle">Best in Musical • Best In Poster</p>
          </div>
        )}

        <h1 className="profile-picker__title" key={isManaging ? 'manage' : 'choose'}>
          {isManaging ? t('profile.manage') : (isMobile ? "Choose Your Profile" : t('profile.whos_watching'))}
        </h1>

        <ul className="profile-picker__list">
          {profiles.map((profile) => (
            <li key={profile.id} className="profile-picker__item">
              <button
                className="profile-picker__btn"
                onClick={() => handleProfileClick(profile)}
              >
                <div className="profile-picker__avatar-wrapper">
                  <img
                    src={profile.image}
                    alt={profile.name}
                    className="profile-picker__avatar"
                  />
                  <div className={`profile-picker__lock-overlay ${profile.locked && !isManaging ? 'active' : ''}`}>
                    <Lock size={16} color="white" />
                  </div>
                  <div className={`profile-picker__edit-overlay ${isManaging ? 'active' : ''}`}>
                    <Pencil size={32} color="white" />
                  </div>
                </div>
                <div className="profile-picker__info">
                  <span className="profile-picker__name">{profile.name}</span>
                  {profile.locked && isManaging && (
                    <Lock size={16} className="profile-picker__lock" />
                  )}
                </div>
              </button>
            </li>
          ))}
          {profiles.length < 5 && (
            <li className="profile-picker__item">
              <button className="profile-picker__btn" onClick={() => navigate('/CreateProfile')}>
                <div className="profile-picker__avatar-wrapper profile-picker__grid-action-wrapper profile-picker__add-wrapper">
                  <Plus size={isMobile ? 32 : 48} color="#141414" strokeWidth={3} />
                </div>
                <div className="profile-picker__info">
                  <span className="profile-picker__name">{t('profile.add')}</span>
                </div>
              </button>
            </li>
          )}
          {isMobile && !isManaging && (
            <li className="profile-picker__item">
              <button className="profile-picker__btn" onClick={() => setIsManaging(true)}>
                <div className="profile-picker__avatar-wrapper profile-picker__grid-action-wrapper">
                  <Pencil size={32} color="white" />
                </div>
                <div className="profile-picker__info">
                  <span className="profile-picker__name">Edit</span>
                </div>
              </button>
            </li>
          )}
        </ul>

        <div className="profile-picker__actions" style={{ display: 'flex', gap: '15px', justifyContent: 'center', flexWrap: 'wrap' }}>
          {isManaging ? (
            <button
              className="profile-picker__done-btn"
              onClick={() => setIsManaging(false)}
            >
              {t('profile.done')}
            </button>
          ) : (
            <>
              {!isMobile && (
                <button
                  className="profile-picker__manage-btn"
                  onClick={() => setIsManaging(true)}
                >
                  {t('profile.manage')}
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {showPinModal && selectedProfile && (
        <div className="profile-picker__pin-overlay">
          <div className="profile-picker__pin-modal">
            <button className="profile-picker__close-btn" onClick={() => setShowPinModal(false)}>
              <X size={24} color="white" />
            </button>
            <h2 className="profile-picker__pin-title">Profile Lock is on</h2>
            <p className="profile-picker__pin-subtitle">Enter your PIN to access this profile.</p>

            <div className="profile-picker__pin-boxes">
              {pinEntry.map((digit, i) => (
                <input
                  key={i}
                  ref={pinRefs[i]}
                  type="password"
                  className={`profile-picker__pin-input ${pinError ? 'error' : ''}`}
                  value={digit}
                  onChange={(e) => handlePinChange(i, e.target.value)}
                  onKeyDown={(e) => handlePinKeyDown(i, e)}
                  autoFocus={i === 0}
                  inputMode="numeric"
                  pattern="[0-9]*"
                />
              ))}
            </div>
            {pinError && <p style={{ color: '#e50914', marginTop: '1rem' }}>Incorrect PIN. Please try again.</p>}
          </div>
        </div>
      )}
    </div>
  );
}
