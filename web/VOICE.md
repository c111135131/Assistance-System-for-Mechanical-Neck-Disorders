# Motion｜問卷、量測及語音維護

[固定語音清單](public/audio/zh-TW/manifest.json)

## 日常使用

在 web 目錄開 PowerShell。第一次使用執行 npm.cmd install。已裝好的環境直接執行以下指令。

```powershell
npm.cmd run dev -- --mode demo --host 127.0.0.1 --port 5183
```

開啟 http://127.0.0.1:5183/settings ，找到「語音與引導」。先試聽，再選音量、聲音和語速。一般預設 0.90×、音量 85%，可選 0.75、0.85、0.90、1.00、1.10、1.25。設定保存在目前瀏覽器的 neckrehab.settings。裝置與動作提示限 0.90～1.00×，倒數固定原速。更換音量、語速或聲音會停止當下朗讀，按試聽或重播使用新設定。行動裝置若阻擋自動播放，請點重播。閉眼測驗開始前先確認可以聽見指令。

正式開發使用 npm.cmd run dev，需另啟動相容的 127.0.0.1:3001 伺服器。模擬與正式資料層的切換方式見 README.md。

## 本輪範圍

| 流程 | 主要程式（src 下） |
|---|---|
| 外觀、離頁與使用者切換 | main.tsx、routes.tsx、state/settings.ts、ui/health.css |
| 選擇、新增、改名、同意、不同意、刪除確認 | ui/pages/AuthPages.tsx、ui/components/AccountCard.tsx、既有 Confirm 對話框套用新樣式 |
| 裝置教學、校正、訊號 | ui/pages/DevicePage.tsx、ui/components/MountWizard.tsx、ui/headband-reference.png |
| 八題安全檢查、兩題訓練安全確認、篩檢與訓練前後 NPRS、十題 NDI | ui/screening/RedFlagsStep.tsx、PainNdiStep.tsx、ui/components/common.tsx |
| 完整、快速篩檢、準備、動作、報告 | ui/pages/ScreeningPage.tsx、ui/screening 的 RomStep、JpeStep、CvaStep、ReportView、ui/hooks.ts |
| 四款遊戲教學、準備、暫停、結束確認、結算 | ui/pages/TrainPage.tsx、ui/train 的 GameIntro、GamePlay、TrainingInput |
| 語音、倒數、設定與錯誤訊息 | voice/、ui/feedback.ts、ui/components/CountCue.tsx、ui/pages/SettingsPage.tsx、ui/notice.ts、ui/useUserData.ts、ui/components/CoachCard.tsx |

沒有新套件。沿用 React、Zustand、HTMLAudioElement、Web Speech、Web Audio 及原有測量狀態機。保留首頁、3D 模型、四款遊戲封面、問卷原始資料、計分與阻擋判定、遊戲判定和 API。未新增多選醫療題、難度規則或量測暫停狀態。停止鍵立即生效，另可在遊戲暫停畫面確認結束。報告可列印，歷史比較從「看進度」進入。共用版直接顯示互動模型。若另有自用實物照片，可在 src/ui/headband-reference.png 放置圖片後重新建置。照片不隨 Git 同步。

## 語音路徑

1. voice/catalog.ts 整理固定文案，引用原本安全題、NDI、ROM、JPE 與遊戲說明。scripts/voice-list.ts 產生帶文字雜湊的 ID、原文和 WAV 檔名。src/voice/manifest.json 供前端讀取，public/audio/zh-TW/manifest.json 供維護查閱。
2. voice/manager.ts 集中管理單一播放、取消、優先權、過期事件、暫停、重播與少量預載。順序為安全、裝置、動作、倒數、問卷、說明、完成。ui/feedback.ts 保留提示音、背景音樂降音量、震動及歸零。倒數顯示跟隨原有資料，不靠音檔結束事件啟動。
3. voice/Controls.tsx 提供操作列及設定。聲波為播放狀態動畫，不是音訊振幅。預設本機 Microsoft Hanhan Desktop，未使用 Azure。這台 Chrome 實測列出 Microsoft Hanhan、Yating、Zhiwei。手動選擇可改用瀏覽器聲音。音檔失敗時按裝置可用性備援，若仍無聲則顯示文字。只有使用者主動選線上聲音且文字在固定清單內時允許使用線上語音。不可把個人資料放入清單。
4. 本輪已生成 183／183 段，清單內缺檔 0。包含兩種同意書。任意動態文字與未收錄組合由本機語音處理，未批次產生任何個人紀錄。聲音品質依平台與系統合成引擎而異。此批檔案供本機專案使用，未確認對外散布授權。

## 重新產生與換聲

Windows 需有 Windows PowerShell、Microsoft Hanhan Desktop、Python 3 及已安裝的前端開發依賴。以下指令會重新寫入清單及相應 WAV，先備份自行錄製的替換檔。

```powershell
powershell.exe -NoProfile -File scripts/voice.ps1
```

scripts/check-voice.py 檢查單聲道 16 位元 PCM、非靜音和檔案完整性，並裁短倒數結尾靜音。若更動來源需同步修改 voice/manager.ts 的 localSpeaker。

改用已授權的高品質 TTS 時，先執行下列指令產生文字清單，再於前端以外的離線工具依序讀取每項 text、以實際獲授權的 zh-TW 女聲合成，依 file 寫入 public/audio/zh-TW/。統一原速單聲道 PCM WAV，不要再預先放慢語速。可將 scripts/voice.ps1 的合成迴圈換成供應商離線工具，保留清單與驗證。金鑰只在受控的生成環境使用，禁止放入 VITE_ 變數、前端或版本庫。更換檔案後清除瀏覽器的資源快取再試聽。

```powershell
.\node_modules\.bin\vite-node.cmd scripts/voice-list.ts
# 以授權工具完成檔案替換後
python scripts/check-voice.py
npm.cmd run typecheck
npm.cmd test
npm.cmd run build -- --emptyOutDir=false
```

## 回歸與限制

保持 5183 展示程序運作，另開 PowerShell 在 web 執行 node scripts/health-smoke.cjs。測試以獨立 Chrome 阻擋 API、語音及音檔，檢查橫向畫面、八題手動前進、改答、未選取、選零分與略過分支。故意中斷請求時出現的 ERR_FAILED 為預期現象。

本輪建置、型別、26 檔 229 項單元測試通過。無 lint 指令。Chrome 另操作深色平板、手機、減少動畫、試聽、播放控制、備援、阻擋、NDI、裝置模擬、倒數、回正、停止、略過量測後的報告、遊戲提前結束、展示紀錄與離線重試。縮下巴只到相機授權失敗畫面。

整合版後端已還原，另有 scripts/band-api.mjs 實測。全套舊 E2E 未執行，其舊有一次列出所有安全題、語音定位及瀏覽器合成假設需更新。尚未驗證實機 iOS／Android、藍牙斷線、真實鏡頭、逐句發音、臨床聽感、完整螢幕閱讀器與對比度稽核、長時間幀率。
