# 資料模型

資料存在本機伺服器的 SQLite 檔案（預設 `server/data/neckrehab.db`）。資料表定義：`server/src/db.ts`；紀錄的欄位（JSON）：`web/src/data/types.ts`；寫入檢查：`server/src/validate.ts`。

## 資料表

| 資料表 | 主要欄位（可查詢） | `data` / `profile`（JSON） |
|---|---|---|
| `users` | `id`、`display_name`、`created_at` | `UserProfile`：設定、progress（經驗值、等級、連續天數、徽章）、difficulty（每個遊戲 0–1）、latestScreening（最新篩檢摘要，遊戲與 AI 教練不必另外查） |
| `screenings` | `id`、`user_id`、`created_at`、`kind`、`source`、`algo_version` | `ScreeningRecord`：紅旗、NPRS、NDI、各方向 ROM 與每次數值、JPE、CVA、燈號 |
| `sessions` | `id`、`user_id`、`created_at`、`game`、`source`、`performance`、`pain_before`、`pain_after` | `SessionRecord` |
| `devices` | `user_id`、`id` | `DeviceRecord`：韌體版本、IMU、電量、上次的裝戴校正 |
| `coach_notes` | `id`、`user_id`、`created_at` | `CoachNote`：AI 教練的摘要、建議、套用的規則 |
| `meta` | `key`、`value` | 資料表版本（`schema_version`） |

- 刪除使用者時，外鍵 `ON DELETE CASCADE` 會一起刪掉他的所有紀錄。
- 時間一律存 UTC ISO 字串，畫面顯示時轉台北時間。
- 資料表改版時在 `MIGRATIONS` 後面加一段，伺服器啟動時自動升級。

## 來源資訊（每筆篩檢與訓練都有）

| 欄位 | 內容 |
|---|---|
| `schemaVersion` | 1 |
| `algoVersion` | 角度、流程與計分規則的版本（`web/src/screening/report.ts` 的 `ALGO_VERSION`，目前 1.0.0） |
| `source` | `ble`、`camera`、`mock`、`replay` |
| `imu` | `BNO085`、`MPU6050`、`camera`、`none` |
| `mount` | `calibrated`、`stored`、`preset`、`not-needed` |

趨勢圖與 AI 教練只比較同一個 `source` 的紀錄。

## 訓練紀錄範例（`sessions.data`）

```json
{
  "schemaVersion": 1,
  "algoVersion": "1.0.0",
  "source": "ble",
  "imu": "BNO085",
  "mount": "calibrated",
  "createdAt": "2026-10-16T12:15:03.000Z",
  "game": "romCatch",
  "durationSec": 180,
  "difficultyBefore": 0.4,
  "difficultyAfter": 0.45,
  "performance": 0.82,
  "score": 1240,
  "xp": 96,
  "painBefore": 3,
  "painAfter": 3,
  "stoppedEarly": false,
  "metrics": { "hits": 41, "targets": 50 }
}
```

## API（`server/src/app.ts`）

| 方法與路徑 | 用途 |
|---|---|
| `GET /api/health` | 伺服器、資料庫與 AI 狀態 |
| `GET /api/users`、`POST /api/users` | 列出／新增使用者 |
| `GET`、`PATCH`、`DELETE /api/users/:uid` | 讀取、修改、刪除使用者（刪除會連同所有紀錄） |
| `POST`、`GET /api/users/:uid/screenings`，`GET …/screenings/latest`，`DELETE …/screenings/:id` | 篩檢；新增時同一個交易更新 latestScreening |
| `POST`、`GET /api/users/:uid/sessions`，`DELETE …/sessions/:id` | 訓練；新增時同一個交易更新進度與難度 |
| `PUT`、`GET /api/users/:uid/devices/:id` | 頭帶資訊與裝戴校正 |
| `POST`、`GET /api/users/:uid/coach-notes` | AI 教練紀錄 |
| `POST /api/ai/generate` | Gemini 代理（伺服器有金鑰時才可用，每分鐘有上限） |

## 寫入次數

一次訓練或一次篩檢各是 1 個交易（紀錄＋使用者資料）；AI 教練一次 1 筆。原始 50 Hz 姿態資料不進資料庫。
