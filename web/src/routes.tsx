// 路由與外框：導覽列、伺服器與使用者的關卡（連線 → 選擇使用者 → 同意）、大字模式。
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createBrowserRouter, NavLink, Outlet, useLocation } from 'react-router-dom';
import { getRepo, initData, useAppState } from './data';
import { useDevice } from './state/device';
import { useSettings } from './state/settings';
import { ConnectionBadge } from './ui/components/common';
import { ConsentPage, ServerOfflinePage, UserPickerPage } from './ui/pages/AuthPages';
import { DevicePage } from './ui/pages/DevicePage';
import { HomePage } from './ui/pages/HomePage';
import { SettingsPage } from './ui/pages/SettingsPage';

// 3D 遊戲、圖表與 MediaPipe 都在用到的頁面才載入
const ScreeningPage = lazy(() => import('./ui/pages/ScreeningPage').then((m) => ({ default: m.ScreeningPage })));
const TrainPage = lazy(() => import('./ui/pages/TrainPage').then((m) => ({ default: m.TrainPage })));
const ProgressPage = lazy(() => import('./ui/pages/ProgressPage').then((m) => ({ default: m.ProgressPage })));

void initData();

const NAV = [
  { to: '/', label: '今天', end: true },
  { to: '/train', label: '訓練' },
  { to: '/progress', label: '紀錄' },
];

function SettingsMenu() {
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const light = useSettings((s) => s.theme === 'light');
  const music = useSettings((s) => s.music);
  const musicVolume = useSettings((s) => s.musicVolume);
  const setSettings = useSettings((s) => s.set);
  const { pathname } = useLocation();
  useEffect(() => setOpen(false), [pathname]);

  return (
    <div className="app-settings" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }} onKeyDown={(event) => {
      if (event.key === 'Escape' && open) {
        setOpen(false);
        button.current?.focus();
      }
    }}>
      <button ref={button} type="button" className="btn" aria-label="裝置與設定"
        aria-expanded={open} aria-controls="app-settings-links" onClick={() => setOpen(!open)}>⚙</button>
      <div id="app-settings-links" className="app-settings-links" hidden={!open}>
        <NavLink to="/device" onClick={() => setOpen(false)}>裝置</NavLink>
        <NavLink to="/settings" onClick={() => setOpen(false)}>設定</NavLink>
        <button type="button" aria-pressed={light} onClick={() => setSettings({ theme: light ? 'dark' : 'light' })}>
          <span>明亮模式</span>
          <span className="app-settings-switch" aria-hidden="true" />
        </button>
        <button type="button" aria-pressed={music} onClick={() => setSettings({ music: !music })}>
          <span>背景音樂（BGM）</span>
          <span className="app-settings-switch" aria-hidden="true" />
        </button>
        <label className="app-settings-volume">
          <span>BGM 音量</span>
          <span aria-hidden="true">{musicVolume}%</span>
          <input type="range" min={0} max={100} step={5} value={musicVolume}
            aria-valuetext={`${musicVolume}%`}
            onChange={(event) => setSettings({ musicVolume: event.currentTarget.valueAsNumber })} />
        </label>
      </div>
    </div>
  );
}

function Shell() {
  const { user, server, error } = useAppState();
  const largeText = useSettings((s) => s.largeText);
  const light = useSettings((s) => s.theme === 'light');
  const status = useDevice((s) => s.status);
  const [consented, setConsented] = useState<boolean | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('large-text', largeText);
  }, [largeText]);

  useLayoutEffect(() => {
    document.documentElement.classList.toggle('light-theme', light);
  }, [light]);

  useEffect(() => {
    if (!user) {
      setConsented(null);
      return;
    }
    void getRepo()
      .getProfile(user.uid)
      .then((p) => setConsented(!!p?.consentAt))
      .catch(() => setConsented(true));
  }, [user]);

  let content;
  if (server === 'checking' || (user && consented === null)) content = <p className="muted">載入中…</p>;
  else if (server === 'offline') content = <ServerOfflinePage error={error} />;
  else if (!user) content = <UserPickerPage />;
  else if (!consented) content = <ConsentPage user={user} onDone={() => setConsented(true)} />;
  else
    content = (
      <Suspense fallback={<p className="muted">載入中…</p>}>
        <Outlet />
      </Suspense>
    );

  return (
    <div className="app">
      <header className="topbar no-print">
        <NavLink to="/" className="brand">
          <img src="/favicon.svg" alt="" width={24} height={24} />
          頸動復健
        </NavLink>
        {user && consented && (
          <nav className="nav" aria-label="主要功能">
            {NAV.map((n) => (
              <NavLink key={n.to} to={n.to} end={n.end}>
                {n.label}
              </NavLink>
            ))}
          </nav>
        )}
        <ConnectionBadge status={status} />
        {user && consented && <SettingsMenu />}
      </header>
      <main className="main">
        {content}
      </main>
      <footer className="footer-note no-print">篩檢與復健輔助工具，不能取代醫療診斷。智連網專題。</footer>
    </div>
  );
}

export const router = createBrowserRouter([
  {
    element: <Shell />,
    children: [
      { path: '/', element: <HomePage /> },
      { path: '/device', element: <DevicePage /> },
      { path: '/screening', element: <ScreeningPage /> },
      { path: '/train', element: <TrainPage /> },
      { path: '/progress', element: <ProgressPage /> },
      { path: '/settings', element: <SettingsPage /> },
      { path: '*', element: <HomePage /> },
    ],
  },
]);
