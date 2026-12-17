import {useConfirm} from '../components/Confirm';
// 使用者：目前是誰、改名、換使用者、刪除自己的所有資料。
import { useState,useEffect } from 'react';
import { demoMode, clearUser, getRepo, selectUser, useAppState } from '../../data';

export function AccountCard() {
  const {confirm,modal}=useConfirm();
  const { user, ai } = useAppState();
  const [name, setName] = useState(user?.displayName ?? '');
  const [msg, setMsg] = useState('');

  useEffect(()=>{
    if(msg!=='已更新名字')return;
    const id=setTimeout(()=>setMsg(''),3500);
    return ()=>clearTimeout(id)
  },[msg]);
  if (!user) return null;
  return (
    <div className="card stack">
      {modal}<h2>使用者與資料</h2>
      <p className="small">
        <span className="avatar" aria-hidden>{user.displayName.slice(0,1)}</span>目前使用者：<b>{user.displayName}</b>。{demoMode?'模擬資料只保留到重新整理。':'紀錄保存在本機資料庫（SQLite）。'}AI 教練：
        {ai.enabled ? `已設定 Gemini（${ai.model}）` : '伺服器沒有設定金鑰，使用離線摘要'}。
      </p>
      <form
        className="row"
        onSubmit={async (e) => {
          e.preventDefault();
          const displayName = name.trim();
          if (!displayName) return;
          try { await getRepo().updateProfile(user.uid, { displayName }); }
          catch {setMsg('更新失敗，請確認連線再試。');return}
          selectUser({ uid: user.uid, displayName });
          setMsg('已更新名字');
        }}
      >
        <label htmlFor="rename">名字（必填）</label><input id="rename" required className="btn" style={{ width: 220, textAlign: 'left' }} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} aria-label="名字" />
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
            if (!await confirm(`確定要刪除「${user.displayName}」和他所有的篩檢與訓練紀錄？刪除後無法復原。`)) return;
            try {await getRepo().deleteUser(user.uid)} catch {setMsg('刪除失敗，請確認連線再試。');return}
            clearUser();
          }}
        >
          刪除這位使用者的所有資料
        </button>
      </div>
      {msg && <div role="status" className={msg==='已更新名字'?'alert info success-title':'alert warn'}>{msg}</div>}
    </div>
  );
}
