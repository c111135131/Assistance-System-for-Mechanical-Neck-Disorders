// 使用者：目前是誰、改名、換使用者、刪除自己的所有資料。
import { useState } from 'react';
import { clearUser, getRepo, selectUser, useAppState } from '../../data';

export function AccountCard() {
  const { user, ai } = useAppState();
  const [name, setName] = useState(user?.displayName ?? '');
  const [msg, setMsg] = useState('');

  if (!user) return null;
  return (
    <div className="card stack">
      <h2>使用者與資料</h2>
      <p className="small">
        目前使用者：<b>{user.displayName}</b>。資料存在這台電腦的本機資料庫（SQLite），不會上傳雲端。AI 教練：
        {ai.enabled ? `已設定 Gemini（${ai.model}）` : '伺服器沒有設定金鑰，使用離線摘要'}。
      </p>
      <form
        className="row"
        onSubmit={async (e) => {
          e.preventDefault();
          const displayName = name.trim();
          if (!displayName) return;
          await getRepo().updateProfile(user.uid, { displayName });
          selectUser({ uid: user.uid, displayName });
          setMsg('已更新名字');
        }}
      >
        <input className="btn" style={{ width: 220, textAlign: 'left' }} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} aria-label="名字" />
        <button className="btn" type="submit" disabled={!name.trim() || name.trim() === user.displayName}>
          改名
        </button>
      </form>
      <div className="row">
        <button className="btn" onClick={() => clearUser()}>
          換使用者
        </button>
        <button
          className="btn danger"
          onClick={async () => {
            if (!window.confirm(`確定要刪除「${user.displayName}」和他所有的篩檢與訓練紀錄？刪除後無法復原。`)) return;
            await getRepo().deleteUser(user.uid);
            clearUser();
          }}
        >
          刪除這位使用者的所有資料
        </button>
      </div>
      {msg && <div className="alert info small">{msg}</div>}
    </div>
  );
}
