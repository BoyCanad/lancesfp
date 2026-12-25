import { useEffect, useState } from 'react';
import { Routes, Route, useLocation, Navigate, useNavigate } from 'react-router-dom';
import { supabase } from './supabaseClient';
import type { Session } from '@supabase/supabase-js';
import Navbar from './components/Navbar';
import MobileNav from './components/MobileNav';
import LoadingSpinner from './components/LoadingSpinner';
import SplashScreen from './components/SplashScreen';
import { getProfiles } from './services/profileService';
import { useLanguage } from './i18n/LanguageContext';
import Home from './pages/Home';
import MovieDetail from './pages/MovieDetail';
import ElBimboCollection from './pages/ElBimboCollection';
import MusicPlayer from './pages/MusicPlayer';
import LivePlayer from './pages/LivePlayer';
import AfterHoursDetail from './pages/AfterHoursDetail';
import StemADetail from './pages/StemADetail';
import Search from './pages/Search';
import MyList from './pages/MyList';
import CategoryPage from './pages/CategoryPage';
import Downloads from './pages/Downloads';

import VideoPlayer from './pages/VideoPlayer';
import XRayVideoPlayer from './pages/XRayVideoPlayer';
import TrailerPlayer from './pages/TrailerPlayer';
import Clips from './pages/Clips';
import Games from './pages/Games';
import ClipPlayer from './pages/ClipPlayer';
import ProfilePicker from './pages/ProfilePicker';
import ManageProfile from './pages/ManageProfile';
import EditProfile from './pages/EditProfile';
import IconPicker from './pages/IconPicker';
import Auth from './pages/Auth';
import CreateProfile from './pages/CreateProfile';
import ProfileLock from './pages/ProfileLock';
import Account from './pages/Account';
import MyNetflix from './pages/MyNetflix';
import ForgotPassword from './pages/ForgotPassword';
import Introduction from './pages/Introduction';
import LanguageSettings from './pages/LanguageSettings';
import ChangePlan from './pages/ChangePlan';
import SignUp from './pages/SignUp';
import Admin from './pages/Admin';
import AdminImport from './pages/AdminImport';
import WindowsXP from './pages/WindowsXP';
import Activate from './pages/Activate';
import './App.css';

function App() {
  const location = useLocation();
  const { pathname } = location;
  const navigate = useNavigate();
  const { t } = useLanguage();

  // ── State ────────────────────────────────────────────────────────────────
  const [session, setSession] = useState<Session | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [pageLoading, setPageLoading] = useState(true);
  const [showSplash, setShowSplash] = useState(() => {
    // Only show splash the first time the tab is opened (sessionStorage clears on tab close)
    return !sessionStorage.getItem('splashShown');
  });
  const [prevPath, setPrevPath] = useState(pathname);
  const [transitionProfile, setTransitionProfile] = useState<string | null>(null);

  // Always remove the pre-React black cover on mount.
  // When splash is skipped (on refresh), SplashScreen never mounts so we must do it here.
  useEffect(() => {
    const preSplash = document.getElementById('pre-splash');
    if (preSplash) preSplash.remove();
  }, []);

  // ── Route flags ──────────────────────────────────────────────────────────
  const isVideoPlayer = pathname.startsWith('/watch') || pathname.startsWith('/xray') || pathname.startsWith('/trailer') || /\/clip\//.test(pathname) || pathname.startsWith('/music') || pathname === '/live' || pathname === '/clips';
  const isProfilePicker = pathname === '/';
  const isXP = pathname === '/xp';
  const isManageProfile = pathname.startsWith('/ManageProfile') || pathname.startsWith('/EditProfile') || pathname.startsWith('/IconPicker') || pathname === '/CreateProfile' || pathname.startsWith('/ProfileLock') || pathname.startsWith('/LanguageSettings');
  const isAuth = pathname === '/login' || pathname === '/introduction' || pathname === '/signup';
  const isForgotPassword = pathname === '/forgot-password';
  const isAccount = pathname === '/account' || pathname === '/change-plan';
  const isMyNetflix = pathname === '/my-lsfplus';
  const isDownloads = pathname === '/downloads';
  const isActivate = pathname === '/activate';
  const isAdmin = pathname.startsWith('/admin');
  const reservedRoots = [
    '/login', '/introduction', '/browse', '/my-list', '/search', '/clips', '/music', '/live',
    '/account', '/my-lsfplus', '/downloads', '/forgot-password', '/change-plan', '/signup', '/games',
    '/CreateProfile', '/activate', '/admin'
  ];
  
  const isDynamicDetailPage = pathname.split('/').length === 2 && !reservedRoots.includes(pathname);

  const isDetailPage = [
    '/ang-huling-el-bimbo-play',
    '/ang-huling-el-bimbo-play-xray',
    '/minsan',
    '/tindahan-ni-aling-nena',
    '/alapaap-overdrive',
    '/spoliarium-graduation',
    '/pare-ko',
    '/tama-ka-ligaya',
    '/ang-huling-el-bimbo',
    '/collections/el-bimbo',
    '/beyond-the-last-dance',
    '/after-hours',
    '/bukang-liwayway-takipsilim',
    '/a-day-in-my-life-stem',
    '/11-stem-a'
  ].includes(pathname) || isDynamicDetailPage;

  const isGenrePage = pathname.startsWith('/genre');
  const showNavAndFooter = (!isVideoPlayer && !isProfilePicker && !isXP && !isManageProfile && !isAuth && !isForgotPassword && !isAccount && !isDetailPage && !isActivate && !isAdmin) || isMyNetflix || isGenrePage || isDownloads;

  // ── Auth effect ──────────────────────────────────────────────────────────
  useEffect(() => {
    const getPersistedSession = (): Session | null => {
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (key && key.startsWith('sb-') && key.endsWith('-auth-token')) {
            const raw = localStorage.getItem(key);
            if (raw) {
              const parsed = JSON.parse(raw);
              if (parsed?.access_token && parsed?.expires_at) {
                const expiresAt = parsed.expires_at * 1000;
                if (Date.now() < expiresAt) {
                  return parsed as Session;
                }
              }
            }
          }
        }
      } catch {
        // ignore parse errors
      }
      return null;
    };

    if (!navigator.onLine) {
      const persisted = getPersistedSession();
      setSession(persisted);
      setCheckingAuth(false);
      return;
    }

    supabase.auth.getSession().then(async ({ data: { session } }: { data: { session: Session | null } }) => {
      setSession(session);
      
      if (session && !session.user.user_metadata?.signup_completed && !['/signup', '/login', '/introduction'].includes(window.location.pathname)) {
        try {
          const profiles = await getProfiles();
          if (profiles && profiles.length > 0) {
            await supabase.auth.updateUser({ data: { signup_completed: true } });
          } else {
            navigate('/signup', { replace: true });
          }
        } catch (e) {
          navigate('/signup', { replace: true });
        }
      }
      
      setCheckingAuth(false);
    }).catch((error) => {
      console.error("Error getting session:", error);
      const persisted = getPersistedSession();
      setSession(persisted);
      setCheckingAuth(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (event, session) => {
      setSession(session);
      
      if (session && !session.user.user_metadata?.signup_completed && !['/signup', '/login', '/introduction', '/browse'].includes(window.location.pathname)) {
        try {
          const profiles = await getProfiles();
          if (profiles && profiles.length > 0) {
            await supabase.auth.updateUser({ data: { signup_completed: true } });
          } else if (event === 'SIGNED_IN') {
             navigate('/signup', { replace: true });
          }
        } catch (e) {
          // ignore
        }
      }
      
      if (event === 'PASSWORD_RECOVERY') {
        navigate('/account', { state: { recover: true } });
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  // ── Clear transition profile on mount ────────────────────────────────────
  useEffect(() => {
    setTransitionProfile(null);
  }, []);

  // ── Route transition: track path changes ─────────────────────────────────
  if (pathname !== prevPath) {
    setPrevPath(pathname);
    
    const locState = (location as any).state;
    const isProfileSwap = (prevPath === '/' || locState?.fromProfileSwap) && pathname === '/browse';
    
    if (isProfileSwap) {
      const stored = localStorage.getItem('activeProfile');
      const img = locState?.profileImage || (stored ? JSON.parse(stored!)?.image : null);
      setTransitionProfile(img);
    } else {
      setTransitionProfile(null);
    }
    
    const isSearchTransition = pathname === '/search' || (prevPath === '/search' && pathname === '/browse');
    
    if (!isSearchTransition) {
      setPageLoading(true);
      (window as any).__pageLoadingDone = false;
    } else {
      setPageLoading(false);
    }
  }

  // ── Auto-dismiss loading spinner ─────────────────────────────────────────
  useEffect(() => {
    window.scrollTo(0, 0);
    
    const locState = (location as any).state;
    const isProfileTransition = transitionProfile !== null || locState?.fromProfileSwap;
    const isInit = prevPath === pathname;
    const delay = isProfileTransition ? 1400 : (isInit ? 1500 : 800);

    const timer = setTimeout(() => {
      setPageLoading(false);
      (window as any).__pageLoadingDone = true;
      window.dispatchEvent(new Event('page_loading_done'));
    }, delay); 
    
    return () => clearTimeout(timer);
  }, [pathname, transitionProfile, location]);

  // ── Page title ───────────────────────────────────────────────────────────
  useEffect(() => {
    const pageTitles: { [key: string]: string } = {
      '/': session ? 'Who\'s Watching?' : 'Welcome',
      '/login': 'Login',
      '/introduction': 'Welcome',
      '/browse': 'Home',
      '/my-list': 'My List',
      '/search': 'Search',
      '/clips': 'Clips',
      '/music': 'Music',
      '/live': 'Live',
      '/account': 'Account',
      '/my-lsfplus': 'My LSFPlus',
      '/downloads': 'Downloads',
      '/forgot-password': 'Reset Password',
      '/change-plan': 'Change Plan',
      '/CreateProfile': 'Create Profile',
      '/admin': 'Content Studio',
      '/admin/import': 'TMDB Import',
      '/activate': 'Activate Device',
      '/xp': 'Windows XP Professional',
      '/collections/el-bimbo': 'El Bimbo Collection',
      '/ang-huling-el-bimbo-play': 'Ang Huling El Bimbo',
      '/ang-huling-el-bimbo': 'Ang Huling El Bimbo',
      '/minsan': 'Minsan',
      '/tindahan-ni-aling-nena': 'Tindahan ni Aling Nena',
      '/alapaap-overdrive': 'Alapaap/Overdrive',
      '/spoliarium-graduation': 'Spoliarium/Graduation',
      '/pare-ko': 'Pare Ko',
      '/tama-ka-ligaya': 'Tama Ka/Ligaya',
      '/beyond-the-last-dance': 'Beyond The Last Dance',
      '/after-hours': 'After Hours',
      '/bukang-liwayway-takipsilim': 'Bukang Liwayway Takipsilim',
      '/a-day-in-my-life-stem': 'A Day In My Life',
      '/11-stem-a': '11 Stem A',
      '/games': 'Games'
    };

    let title = pageTitles[pathname] || 'LSFPlus';

    if (pathname.startsWith('/watch/') || pathname.startsWith('/xray/') || pathname.startsWith('/trailer/')) {
      return; // Let the video player components manage their own movie titles
    }

    if (pathname === '/search') {
      const query = new URLSearchParams(location.search).get('q');
      title = query ? `Search: ${query}` : 'Search';
    } else if (pathname.startsWith('/genre/')) {
      title = 'Browse';
    } else if (pathname.startsWith('/ManageProfile/') || pathname.startsWith('/EditProfile/') || pathname.startsWith('/ProfileLock/') || pathname.startsWith('/IconPicker/')) {
      title = 'Manage Profiles';
    }

    document.title = pathname === '/browse' ? 'Home | LSFPlus' : `${title} | LSFPlus`;
  }, [pathname, session, location.search]);

  // ── Render ───────────────────────────────────────────────────────────────
  return (
    <div className="app">
      {/* Splash Screen — only shown once per tab (sessionStorage clears on tab close) */}
      {showSplash && (
        <SplashScreen
          onComplete={() => {
            setShowSplash(false);
            sessionStorage.setItem('splashShown', 'true');
          }}
        />
      )}

      {checkingAuth ? (
        <LoadingSpinner visible={true} />
      ) : (
        <>
          <LoadingSpinner visible={pageLoading} profileImage={transitionProfile} />
          {showNavAndFooter && !isMyNetflix && <Navbar />}

          <Routes>
            <Route path="/login" element={!session ? <Auth /> : <Navigate to="/" replace />} />
            
            <Route path="/" element={
              session 
                ? (session.user.user_metadata?.signup_completed ? <ProfilePicker /> : <Navigate to="/signup" replace />) 
                : <Introduction />
            } />
            <Route path="/introduction" element={<Introduction />} />
            <Route path="/CreateProfile" element={session ? <CreateProfile /> : <Navigate to="/login" replace />} />
            <Route path="/ProfileLock/:id" element={session ? <ProfileLock /> : <Navigate to="/login" replace />} />
            <Route path="/ManageProfile/:id" element={session ? <ManageProfile /> : <Navigate to="/login" replace />} />
            <Route path="/EditProfile/:id" element={session ? <EditProfile /> : <Navigate to="/login" replace />} />
            <Route path="/IconPicker/:id" element={session ? <IconPicker /> : <Navigate to="/login" replace />} />
            
            <Route path="/browse" element={
              session 
                ? (session.user.user_metadata?.signup_completed ? <Home /> : <Navigate to="/signup" replace />) 
                : <Navigate to="/login" replace />
            } />
            <Route path="/my-list" element={<MyList />} />
            <Route path="/search" element={<Search />} />
            <Route path="/genre/:genreId" element={<CategoryPage />} />
            <Route path="/ang-huling-el-bimbo-play" element={<MovieDetail />} />
            <Route path="/ang-huling-el-bimbo-play-xray" element={<MovieDetail />} />
            <Route path="/minsan" element={<MovieDetail />} />
            <Route path="/tindahan-ni-aling-nena" element={<MovieDetail />} />
            <Route path="/alapaap-overdrive" element={<MovieDetail />} />
            <Route path="/spoliarium-graduation" element={<MovieDetail />} />
            <Route path="/pare-ko" element={<MovieDetail />} />
            <Route path="/tama-ka-ligaya" element={<MovieDetail />} />
            <Route path="/ang-huling-el-bimbo" element={<MovieDetail />} />
            <Route path="/beyond-the-last-dance" element={<MovieDetail />} />
            <Route path="/after-hours" element={<AfterHoursDetail />} />
            <Route path="/bukang-liwayway-takipsilim" element={<MovieDetail />} />
            <Route path="/a-day-in-my-life-stem" element={<MovieDetail />} />
            <Route path="/11-stem-a" element={<StemADetail />} />
            <Route path="/collections/el-bimbo" element={<ElBimboCollection />} />
            <Route path="/watch/:id" element={session ? <VideoPlayer /> : <Navigate to="/login" replace />} />
            <Route path="/xray/:id" element={session ? <XRayVideoPlayer /> : <Navigate to="/login" replace />} />
            <Route path="/trailer/:id" element={session ? <TrailerPlayer /> : <Navigate to="/login" replace />} />
            <Route path="/clips" element={session ? <Clips /> : <Navigate to="/login" replace />} />
            <Route path="/games" element={session ? <Games /> : <Navigate to="/login" replace />} />
            <Route path="/:movieSlug/clip/:clipId" element={<ClipPlayer />} />
            <Route path="/music/:id" element={<MusicPlayer />} />
            <Route path="/music" element={<MusicPlayer />} />
            <Route path="/live" element={session ? <LivePlayer /> : <Navigate to="/login" replace />} />

            <Route path="/account" element={session ? <Account /> : <Navigate to="/login" replace />} />
            <Route path="/my-lsfplus" element={session ? <MyNetflix /> : <Navigate to="/login" replace />} />
            <Route path="/activate" element={
              session 
                ? (session.user.user_metadata?.signup_completed ? <Activate /> : <Navigate to="/signup" replace />) 
                : <Navigate to={`/login?redirect=${encodeURIComponent('/activate')}`} replace />
            } />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/downloads" element={session ? <Downloads /> : <Navigate to="/login" replace />} />
            <Route path="/change-plan" element={session ? <ChangePlan /> : <Navigate to="/login" replace />} />
            <Route path="/signup" element={
              session 
                ? (session.user.user_metadata?.signup_completed ? <Navigate to="/" replace /> : <SignUp />) 
                : <Navigate to="/login" replace />
            } />
            <Route path="/LanguageSettings/:id" element={session ? <LanguageSettings /> : <Navigate to="/login" replace />} />
            <Route path="/admin" element={session ? <Admin /> : <Navigate to="/login" replace />} />
            <Route path="/admin/import" element={session ? <AdminImport /> : <Navigate to="/login" replace />} />
            <Route path="/xp" element={session ? <WindowsXP /> : <Navigate to="/login" replace />} />
            <Route path="/:id" element={<MovieDetail />} />
          </Routes>

          {showNavAndFooter && (
            <>
              {!isMyNetflix && (
                <footer className="app__footer">
                  <div className="app__footer-logo">
                    <img src="https://figlafktafkwzmgeyslw.supabase.co/storage/v1/object/public/Offline/logo.gif" alt="LSFPlus" style={{ height: '32px' }} />
                  </div>
                  <p className="app__footer-text">
                    © 2025 LSFPlus, Inc. {t('footer.rights')}
                  </p>
                </footer>
              )}
              <MobileNav />
            </>
          )}
        </>
      )}
    </div>
  );
}

export default App;
