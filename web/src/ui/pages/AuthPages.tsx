import {notice} from '../notice';
import {VoiceControls} from '../../voice/Controls';
import {consentDemo,consentLocal} from '../../voice/catalog';
// 開始使用：連不到本機伺服器時的說明、選擇（或新增）使用者、第一次使用的同意頁。開發階段沒有登入。
import { useEffect, useState } from 'react';
import { clearUser, demoMode, getRepo, initData, selectUser } from '../../data';
import type { CurrentUser, UserSummary } from '../../data/types';

export function ServerOfflinePage({ error }: { error: string }) {
  return (
    <div className="card stack" style={{ maxWidth: 640, margin: '48px auto' }}>
      <h1>連不到本機伺服器</h1>
      <div className="alert warn">{notice(error)}</div>
      <p>資料庫在本機伺服器上，要先啟動它：</p>
      <pre className="card" style={{ margin: 0, overflowX: 'auto' }}>
        cd server{'\n'}npm install{'\n'}npm start
      </pre>
      <p className="muted small">開發時另外在 web 資料夾執行 npm run dev；正式使用時先在 web 執行 npm run build，再只開 server，網址是 http://127.0.0.1:3001。</p>
      <button className="btn primary" onClick={() => void initData()}>
        重新連線
      </button>
    </div>
  );
}

export function UserPickerPage() {
  const [users, setUsers] = useState<UserSummary[] | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void getRepo()
      .listUsers()
      .then(setUsers)
      .catch((e) => setError(notice(e)));
  }, []);

  const create = async () => {
    setBusy(true);
    setError('');
    try {
      const { uid, profile } = await getRepo().createUser(name.trim());
      selectUser({ uid, displayName: profile.displayName });
    } catch (e) {
      setError(notice(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card stack identity" style={{ maxWidth: 520, margin: '48px auto' }}>
      <h1>頸動復健</h1>
      <p className="muted">智慧型機械性頸部功能障礙篩檢與遊戲化復健輔助系統</p>
      <h2>你是誰？</h2>
      {users === null && !error && <p className="muted">載入中…</p>}
      {users && users.length > 0 && (
        <div className="stack">
          {users.map((u) => (
            <button key={u.id} disabled={busy} className="btn big" style={{ justifyContent: 'flex-start' }} onClick={() => selectUser({ uid: u.id, displayName: u.displayName })}>
              <span aria-hidden className="avatar">{u.displayName.slice(0,1)}</span>{u.displayName}
            </button>
          ))}
        </div>
      )}
      <details open={!users?.length} className="new-person">
        <summary>建立使用者</summary>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          if(!busy&&name.trim())void create();
        }}
      >
        <label htmlFor="newname">名字（必填）</label><input required id="newname" autoComplete="off" enterKeyHint="done"
          className="btn"
          style={{ flex: 1, textAlign: 'left' }}
          placeholder="新使用者的名字（例如組員代號）"
          value={name}
          maxLength={40}
          onChange={(e) => setName(e.target.value)}
          aria-label="新使用者的名字"
        />
        <button className="btn primary" type="submit" disabled={busy || !name.trim()}>
          新增使用者
        </button>
      </form></details>
      <p className="muted small">{demoMode?'模擬資料只保留到重新整理，請使用展示名稱。':'開發階段沒有密碼：資料存在這台電腦的本機資料庫，每位組員選自己的名字就好。'}</p>
      {error && <div className="alert danger">{notice(error)}</div>}
    </div>
  );
}

export function ConsentPage({ user, onDone }: { user: CurrentUser; onDone: () => void }) {
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <div className="card stack consent" style={{ maxWidth: 720, margin: '32px auto' }}>
      <h1>使用前請閱讀</h1><VoiceControls text={demoMode?consentDemo:consentLocal}/>
      <h2>這個系統是什麼</h2>
      <ul>
        <li>這是大學專題製作的頸部功能篩檢與復健輔助工具，<b>不是醫療器材，也沒有經過臨床驗證</b>。</li>
        <li>篩檢結果只代表可能需要注意的地方，<b>不能取代醫師或物理治療師的診斷</b>。</li>
      </ul>
      <h2>什麼時候不要使用</h2>
      <ul>
        <li>頭頸部剛受過外傷、手臂麻木無力、轉頭會頭暈或視線異常、不明原因體重減輕、發燒或夜間劇痛：請先就醫。</li>
        <li>運動中疼痛明顯增加、頭暈、噁心、手麻：立即按「停止」或 Esc，休息並諮詢專業人員。</li>
      </ul>
      <h2>資料怎麼使用</h2>
      <ul>
        <li>{demoMode?'模擬資料暫存於本分頁，重新整理後重設。':<>篩檢與訓練的<b>摘要數字</b>存在這台電腦的本機資料庫（SQLite），不會上傳到雲端；你可以隨時刪除。</>}</li>
        <li>鏡頭影像只在你的電腦上即時運算，<b>不會上傳也不會儲存</b>。</li>
        <li>AI 教練（可在設定關閉）只把去識別化的統計數字經本機伺服器送給 Google Gemini，不含姓名或影像；Gemini 免費方案送出的內容可能被 Google 用來改善產品。</li>
      </ul>
      <label className="row">
        <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
        我已閱讀並了解以上內容
      </label>
      {error && <div className="alert danger">{notice(error)}</div>}
      <button
        className="btn primary big"
        disabled={!agree || busy}
        onClick={async () => {
          setBusy(true);
          try {
            await getRepo().updateProfile(user.uid, { consentAt: new Date().toISOString() });
            onDone();
          } catch (e) {
            setError(notice(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        同意並開始
      </button><button className="btn" disabled={busy} onClick={clearUser}>不同意，返回使用者選擇</button>
    </div>
  );
}
