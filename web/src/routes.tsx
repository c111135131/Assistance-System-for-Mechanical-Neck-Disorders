import {useDevice} from './state/device';
import {stopVoice} from './voice/manager';
import { MotionConfig,useReducedMotion } from 'motion/react';
// 路由與外框：導覽列、伺服器與使用者的關卡（連線 → 選擇使用者 → 同意）、大字模式。
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createBrowserRouter, Link, Outlet, useLocation } from 'react-router-dom';
import { getRepo, initData, useAppState } from './data';
import {Navigation,Opening} from './ui/Navigation';
import {Appearance} from './ui/FlowHead';
import {Extra,Help} from './ui/pages/Extra';
import { useSettings } from './state/settings';

import { ConsentPage, ServerOfflinePage, UserPickerPage } from './ui/pages/AuthPages';
import { DevicePage } from './ui/pages/DevicePage';
import { HomePage } from './ui/pages/HomePage';
import { SettingsPage } from './ui/pages/SettingsPage';

// 3D 遊戲、圖表與 MediaPipe 都在用到的頁面才載入
const ScreeningPage = lazy(() => import('./ui/pages/ScreeningPage').then((m) => ({ default: m.ScreeningPage })));
const TrainPage = lazy(() => import('./ui/pages/TrainPage').then((m) => ({ default: m.TrainPage })));
const ProgressPage = lazy(() => import('./ui/pages/ProgressPage').then((m) => ({ default: m.ProgressPage })));

void initData();

function Shell() {
  const { pathname } = useLocation();
  const main = useRef<HTMLElement>(null);
  const previousPath = useRef(pathname);
  useLayoutEffect(() => {
    if (previousPath.current === pathname) return;
    previousPath.current = pathname;
    main.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [pathname]);
  const { user, server, error } = useAppState();
  useLayoutEffect(()=>()=>stopVoice(),[pathname,user?.uid]);
  const previousUser=useRef(user?.uid);
  useLayoutEffect(()=>{
    if(previousUser.current&&previousUser.current!==user?.uid){
      void useDevice.getState().disconnect();
      setConsented(null);
    }
    previousUser.current=user?.uid;
  },[user?.uid]);
  const largeText = useSettings((s) => s.largeText);
  const {theme,reduce:manual}=useSettings();
  const reduce=!!useReducedMotion()||manual;
  const light=theme==='auto'?pathname!=='/':theme==='light';
  useLayoutEffect(()=>{document.documentElement.classList.toggle('quiet',reduce)},[reduce]);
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
    let current=true;
    void getRepo()
      .getProfile(user.uid)
      .then((p) => {if(current)setConsented(!!p?.consentAt)})
      .catch(() => {if(current)setConsented(false)});
    return ()=>{current=false};
  }, [user]);

  const [slow,setSlow]=useState(false);
  useEffect(()=>{
    setSlow(false);
    const id=setTimeout(()=>setSlow(true),9500);
    return ()=>clearTimeout(id);
  },[server,user]);
  const pending=<div className="pending" role="status">載入中… {slow&&<button className="btn" onClick={()=>location.reload()}>重新載入</button>}</div>;
  let content;
  if (server === 'checking' || (user && consented === null)) content = pending;
  else if (server === 'offline') content = <ServerOfflinePage error={error} />;
  else if (!user) content = <UserPickerPage />;
  else if (!consented) content = <ConsentPage user={user} onDone={() => setConsented(true)} />;
  else
    content = (
      <Suspense fallback={pending}>
        <Outlet />
      </Suspense>
    );

  return (
    <Appearance.Provider value={{light,reduce}}><MotionConfig reducedMotion={reduce?'always':'user'}>
    <div className="app studio" data-page={pathname}>
      <Opening reduce={reduce}/>
      <Navigation active={!!(user&&consented&&server==='ready')}/>
      <main className="main" data-health={pathname!=="/"||!user||!consented} ref={main} tabIndex={-1}>
        {content}
      </main>
      {pathname!=='/'&&<footer className="footer-note no-print">篩檢與復健輔助工具，不能取代醫療診斷。智連網專題。</footer>}
    </div></MotionConfig></Appearance.Provider>
  );
}

export const router = createBrowserRouter([
  {
    element: <Shell />,
    errorElement:<main className="main"><h1>頁面暫時無法顯示</h1><a href="/">重新開啟首頁</a></main>,
    children: [
      { path: '/', element: <HomePage /> },
      { path: '/device', element: <DevicePage /> },
      { path: '/screening', element: <ScreeningPage /> },
      { path: '/train', element: <TrainPage /> },
      { path: '/progress', element: <ProgressPage /> },
      { path: '/settings', element: <SettingsPage /> },
      { path: '/help', element: <Help/> },
      ...['plan','coach','awards'].map(path=>({path:'/'+path,element:<Extra/>})),
      { path: '*', element: <section><h1>404　找不到此頁面</h1><Link to="/">返回首頁</Link></section> },
    ],
  },
]);
