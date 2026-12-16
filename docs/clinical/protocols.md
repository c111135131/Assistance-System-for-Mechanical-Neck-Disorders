# 篩檢流程與切點依據

本系統是**篩檢與復健輔助工具，不做診斷**。所有切點都在 `web/src/screening/normative.ts`（`DEFAULT_CLINICAL_CONFIG`）可調，設定頁也能改 CVA 與 JPE 切點。改了數值請同步更新這份文件。

## 量測前的共同規定

- 坐有靠背的椅子，背貼椅背、雙腳踩地、雙手放大腿；整個量測過程軀幹不動。
- MPU6050 頭帶：直立放在桌上開機，開機後約 3 秒不要動（陀螺儀零點校正）；不要拿在手上開機。
- 頭帶先做兩步裝戴校正（正中靜止 1.5 秒 → 低頭停住 1 秒）。低頭時「只」往下點頭，不要同時轉頭或歪頭（模擬中低頭帶到 10° 的轉頭或歪頭，伸展的誤差就超過 3°，被誤判無效的嘗試也從 0.2% 增加到 4%）。
- 每一次正式量測前都重新歸零（取正中靜止時的平均姿態），讓陀螺儀飄移不累積。
- 任何時候覺得疼痛明顯增加、頭暈、手麻，按「停止」或 Esc；這一次不計入結果。

## 1. 紅旗問卷

任一題回答「是」→ 建議先就醫，並鎖住所有訓練（`web/src/screening/redFlags.ts`）。解鎖方式：醫師確認可以運動後，重新篩檢且紅旗全部為「否」。

題目涵蓋：近期頭頸外傷、手臂麻木無力或惡化、走路不穩／手部笨拙／大小便控制改變、轉頭時頭暈或視覺異常、不明原因體重減輕或癌症病史、發燒、夜間持續劇痛、突然出現的劇烈頭頸痛。每次訓練前另有 2 題快速檢查（新的手臂症狀、頭暈）。

## 2. 疼痛與失能

- **NPRS**：0–10 分。
- **NDI（Vernon & Mior, 1991）**：10 題、每題 0–5 分。缺 1 題時以作答題數換算百分比；缺 2 題以上判為無效。分級用 50 分制：0–4 無、5–14 輕、15–24 中、25–34 重、≥ 35 完全。NPRS 為 0 時可略過 NDI（無痛者的快速流程）。
- NDI 有版權，見 [ndi-license-note.md](ndi-license-note.md)。

## 3. 頸椎活動度（ROM）

| 項目 | 內容 |
|---|---|
| 方向 | 屈曲、伸展、左側彎、右側彎、左旋轉、右旋轉 |
| 次數 | 每方向練習 1 次＋正式 3 次；無效的自動重做，最多多 2 次 |
| 到底判定 | 角速度 < 10°/s 持續 0.6 秒且上下差 ≤ 2°，取這段最後 0.2 秒的平均角度 |
| 回正中判定 | 主要角度 < 15° 且角速度 < 5°/s 持續 0.5 秒；殘留 > 5° 標「沒有回到正中」 |
| 無效條件 | 偏離平面 > 15°（側彎只檢查屈伸，因為同側旋轉是正常耦合）、角速度 > 200°/s、沒回正中、數值 > 常模 + 25°（疑似軀幹代償）、訊號缺口 > 10% |
| 常模預設 | 屈 50°、伸 60°、側彎 45°、旋轉 80°（教科書常用值；Youdas 1992 的 CROM 資料顯示各方向隨年齡下降） |
| 燈號 | ≥ 常模 90% 綠、70–90% 黃、< 70% 或左右不對稱紅 |
| 不對稱 | 左右差 > 15% 或 > 10° |

**限制**：單顆 IMU 量的是「頭在空間中的角度」，不是 CROM 那樣相對軀幹。同平面的軀幹代償（例如彎腰帶動低頭）抓不到，所以規定背靠椅背，鏡頭開著時另外檢查肩膀位移。報告標示「頭部角度」。

## 4. 閉眼歸位誤差（JPE，頭部重新定位測驗）

依 RehabMeasures 整理的做法（[Shirley Ryan AbilityLab](https://www.sralab.org/rehabilitation-measures/cervical-joint-position-error-test)）：

1. 睜眼看畫面中央的點，靜止後歸零。
2. 閉眼，聽提示向左（或右）轉到底。
3. 聽提示回到「自覺的正中」，停住 1 秒後記錄。
4. 左右交替，各 6 次。**閉眼期間畫面不顯示任何角度**，結果全部做完才顯示，避免學習效應。

- 主要指標：絕對誤差（鼻尖方向與正中的夾角）。另算水平與垂直分量、恆定誤差（正值 = 沒轉回來、負值 = 轉過頭）與變異誤差。
- 切點：平均誤差 > 4.5° 為異常（Revel et al. 1991，敏感度 86%、特異度 93%，引自上述頁面）。< 3° 綠、3–4.5° 黃、> 4.5° 紅。
- 無效條件：轉頭不到 30°、10 秒內沒停穩、轉頭時低頭或歪頭 > 20°、訊號缺口。
- MPU6050 版頭帶沒有磁力計，水平方向會飄。頭帶通過到貨驗收的「靜置飄移測試」（裝置頁，5 分鐘飄移 ≤ 6°／分）之前，JPE 只顯示數值、不給燈號；通過後才判定燈號。依據是採購前模擬：飄移在這個範圍內，單次歸位的量測誤差 95% 在 1.5° 以內（`docs/hardware/00-design-budget.md`）。
- 注意：這個測驗可能誘發頭暈；有頭暈病史者先略過。

## 5. 頭部前傾角（CVA）

依拍照量角法（Titcomb et al. 2024 的做法：耳屏與 C7 棘突貼標記、側面拍照、相機與 C7 同高、水平）：

1. 側面拍攝，相機約與肩同高、與身體垂直；建議在 C7（低頭時頸後最突出的骨頭）貼一個小貼紙。
2. 系統先用 MediaPipe 的耳朵與肩膀位置自動估計耳屏與 C7。
3. 凍結畫面，使用者拖曳兩個點對準耳屏與 C7（有放大鏡、方向鍵微調）。
4. 拍 3 次取平均。

- CVA = 過 C7 的水平線與 C7→耳屏連線的夾角。
- 切點預設 50°（Titcomb 2024 整理的文獻切點從 ≤ 44° 到 ≤ 54° 都有，並指出 < 50° 通常歸為頭部前傾；> 53° 常視為正常）。切點以下 5° 內為黃燈。
- 只存點的座標與角度，**不存照片**。

## 6. 報告

各項紅黃綠燈、白話說明與「下一步」、建議加強的遊戲、量測來源（頭帶／鏡頭估計）。報告可列印成 PDF。

## 參考資料

- Shirley Ryan AbilityLab, RehabMeasures: Cervical Joint Position Error Test. https://www.sralab.org/rehabilitation-measures/cervical-joint-position-error-test
- Titcomb DA, et al. Evaluation of the Craniovertebral Angle in Standing versus Sitting Positions in Young Adults with and without Severe Forward Head Posture. Int J Exerc Sci. 2024;17(1):73–85. https://pmc.ncbi.nlm.nih.gov/articles/PMC11042887
- Vernon H, Mior S. The Neck Disability Index: a study of reliability and validity. J Manipulative Physiol Ther. 1991.（待查全文）
- Revel M, et al. Cervicocephalic kinesthetic sensibility in patients with cervical pain. Arch Phys Med Rehabil. 1991.（待查全文）
- Youdas JW, et al. Normal range of motion of the cervical spine: an initial goniometric study. Phys Ther. 1992.（待查全文）
