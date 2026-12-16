// 完整流程：新增使用者 → 同意 → 裝置（模擬來源、軸向檢查）→ 完整篩檢（活動度、閉眼歸位，CVA 因假鏡頭略過）
// → 一局接星星 → 進度與 AI 教練（離線摘要）→ 確認資料真的寫進本機伺服器的 SQLite。
// 模擬來源以鍵盤控制頭部：← → 旋轉、↑ ↓ 抬頭低頭、Q / E 側彎，速度 60°/s。
import { expect, test, type Page } from '@playwright/test';

const SHOTS = process.env.E2E_SHOTS ?? 'test-results/shots';

async function hold(page: Page, key: string, ms: number) {
  await page.keyboard.down(key);
  await page.waitForTimeout(ms);
  await page.keyboard.up(key);
}

async function shot(page: Page, name: string) {
  // 整頁截圖時，固定在上方的導覽列會被畫在頁面中間；截圖前先改成一般排版
  await page.addStyleTag({ content: '.topbar { position: static !important; }' });
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

/** 輪詢頁面文字，回傳第一個出現的關鍵字 */
async function waitForAny(page: Page, texts: string[], timeout = 60_000): Promise<string> {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const body = await page.locator('main').innerText();
    for (const t of texts) if (body.includes(t)) return t;
    await page.waitForTimeout(100);
  }
  throw new Error(`等不到：${texts.join(' / ')}`);
}

// 每個方向：按鍵、反方向鍵、按住毫秒（60°/s）
const ROM_MOVES: { text: string; key: string; back: string; ms: number }[] = [
  { text: '慢慢低頭，下巴往胸口靠近', key: 'ArrowDown', back: 'ArrowUp', ms: 750 },
  { text: '慢慢抬頭往上看', key: 'ArrowUp', back: 'ArrowDown', ms: 800 },
  { text: '耳朵慢慢往左肩靠近', key: 'q', back: 'e', ms: 600 },
  { text: '耳朵慢慢往右肩靠近', key: 'e', back: 'q', ms: 600 },
  { text: '頭慢慢向左轉', key: 'ArrowLeft', back: 'ArrowRight', ms: 1100 },
  { text: '頭慢慢向右轉', key: 'ArrowRight', back: 'ArrowLeft', ms: 1100 },
];

test('完整篩檢與一局遊戲', async ({ page }) => {
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));

  await page.goto('/');
  await expect(page.getByText('你是誰？')).toBeVisible();
  await shot(page, '00-user-picker');
  await page.getByLabel('新使用者的名字').fill('測試員');
  await page.getByRole('button', { name: '新增使用者' }).click();
  await expect(page.getByText('使用前請閱讀')).toBeVisible();
  await page.getByLabel('我已閱讀並了解以上內容').check();
  await page.getByRole('button', { name: '同意並開始' }).click();
  await expect(page.getByText('先做一次篩檢')).toBeVisible();
  await shot(page, '01-home');

  // ---- 裝置：模擬來源與軸向檢查 ----
  await page.getByRole('button', { name: '裝置與設定' }).click();
  await page.getByRole('link', { name: '裝置', exact: true }).click();
  await page.locator('.card', { hasText: '模擬（鍵盤／滑鼠）' }).getByRole('button', { name: '使用這個' }).click();
  await expect(page.locator('main').getByText('訊號正常').first()).toBeVisible();
  await page.getByRole('button', { name: '目前姿勢設為正中' }).click();
  await hold(page, 'ArrowLeft', 500);
  await hold(page, 'ArrowRight', 500);
  await hold(page, 'ArrowDown', 500);
  await hold(page, 'ArrowUp', 500);
  await hold(page, 'e', 400);
  await page.waitForTimeout(300);
  await shot(page, '02-device');
  await hold(page, 'q', 400);
  await expect(page.locator('.card', { hasText: '軸向檢查' }).getByText('已通過')).toHaveCount(3);

  // ---- 完整篩檢 ----
  await page.getByRole('link', { name: '今天', exact: true }).click();
  await page.getByRole('link', { name: '開始篩檢', exact: true }).click();
  await page.getByRole('button', { name: '開始', exact: true }).click();
  for (const no of await page.getByRole('radio', { name: '否' }).all()) await no.click();
  await page.getByRole('button', { name: '下一步' }).click();
  await page.getByRole('radio', { name: '2', exact: true }).click();
  await page.getByRole('button', { name: '下一步：頸部失能問卷' }).click();
  for (let i = 0; i < 10; i++) {
    const slider = page.getByRole('slider');
    if ([0, 4, 5, 8].includes(i)) {
      await expect(slider).toHaveAttribute('aria-valuetext', '尚未作答');
      await slider.press('Home');
      await expect(slider).toHaveAttribute('aria-valuetext', /^0 分/);
    } else {
      const firstOption = page.getByRole('radiogroup').getByRole('radio').first();
      if (i === 7) await expect(firstOption).toHaveAccessibleName(/^不適用/);
      await firstOption.check();
    }
    if (i < 9) await page.getByRole('button', { name: '下一題', exact: true }).click();
  }
  await page.getByRole('button', { name: '完成問卷' }).click();
  await page.getByRole('button', { name: '開始量活動度' }).click();

  // 活動度：每個方向按「開始」，然後依提示動到底、停住、回正中
  for (;;) {
    const seen = await waitForAny(page, ['下一個方向', '活動度量測完成', ...ROM_MOVES.map((m) => m.text)], 90_000);
    if (seen === '活動度量測完成') break;
    if (seen === '下一個方向') {
      await page.getByRole('button', { name: '開始', exact: true }).click();
      await page.waitForTimeout(300);
      continue;
    }
    const move = ROM_MOVES.find((m) => m.text === seen)!;
    await hold(page, move.key, move.ms);
    await waitForAny(page, ['很好，慢慢回到正中'], 15_000);
    await hold(page, move.back, move.ms);
    await page.waitForTimeout(400);
  }
  await shot(page, '03-rom-result');
  await page.getByRole('button', { name: '下一步' }).click();

  // 閉眼歸位：轉到底後回來，故意留 2–3° 誤差
  await page.getByRole('button', { name: '開始', exact: true }).click();
  let jpeShot = false;
  for (;;) {
    const seen = await waitForAny(page, ['向左轉到底', '向右轉到底', '閉眼歸位測驗完成'], 60_000);
    if (seen === '閉眼歸位測驗完成') break;
    const left = seen === '向左轉到底';
    await hold(page, left ? 'ArrowLeft' : 'ArrowRight', 750);
    await waitForAny(page, ['回到你覺得的正中'], 15_000);
    if (!jpeShot) {
      await shot(page, '04-jpe-eyes-closed');
      jpeShot = true;
    }
    await hold(page, left ? 'ArrowRight' : 'ArrowLeft', 710);
    await waitForAny(page, ['可以張開眼睛了', '閉眼歸位測驗完成', '看著圓點'], 20_000);
  }
  await shot(page, '05-jpe-result');
  await page.getByRole('button', { name: '下一步' }).click();

  // CVA：假鏡頭沒有人，略過
  await expect(page.getByText('空白鍵', { exact: true })).toBeVisible();
  await expect(page.locator('video[aria-label="即時攝影機畫面"]')).toHaveCount(0);
  await page.getByRole('button', { name: '略過這項' }).click();
  await expect(page.locator('video[aria-label="即時攝影機畫面"]')).toHaveCount(0);
  await expect(page.getByText('篩檢報告')).toBeVisible();
  await shot(page, '06-report');

  // ---- 一局接星星 ----
  await page.getByRole('link', { name: '開始訓練' }).click();
  await page.locator('.card', { hasText: '接星星' }).getByRole('button', { name: '開始' }).click();
  await page.getByRole('button', { name: '開始前檢查', exact: true }).click();
  for (const no of await page.getByRole('radio', { name: '否' }).all()) await no.click();
  await page.getByRole('button', { name: '下一步' }).click();
  await page.getByRole('radio', { name: '2', exact: true }).click();
  await page.getByRole('button', { name: '開始遊戲' }).click();
  await expect(page.locator('.game-wrap canvas')).toBeVisible();
  await page.waitForTimeout(4500);
  for (const k of ['ArrowLeft', 'ArrowRight', 'ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown']) await hold(page, k, 500);
  await shot(page, '07-game');
  await page.getByRole('button', { name: '停止並結束' }).click();
  await page.getByRole('radio', { name: '2', exact: true }).click();
  await page.getByRole('button', { name: '完成', exact: true }).click();
  await expect(page.getByText('完成！')).toBeVisible();
  await shot(page, '08-session-done');

  // ---- 進度與 AI 教練（本機模式 → 離線摘要）----
  await page.getByRole('link', { name: '紀錄', exact: true }).click();
  await expect(page.getByText('我的進度')).toBeVisible();
  await page.getByRole('button', { name: '今天練得怎麼樣？' }).click();
  await expect(page.locator('#coach .alert', { hasText: '下次建議' })).toBeVisible();
  await shot(page, '09-progress');

  // ---- 資料真的在本機伺服器的資料庫裡 ----
  const users = (await (await page.request.get('/api/users')).json()) as { id: string; displayName: string }[];
  const me = users.find((u) => u.displayName === '測試員');
  expect(me).toBeTruthy();
  const sessions = (await (await page.request.get(`/api/users/${me!.id}/sessions`)).json()) as unknown[];
  const screenings = (await (await page.request.get(`/api/users/${me!.id}/screenings`)).json()) as { kind: string; source: string }[];
  const notes = (await (await page.request.get(`/api/users/${me!.id}/coach-notes`)).json()) as unknown[];
  expect(sessions).toHaveLength(1);
  expect(screenings).toHaveLength(1);
  expect(screenings[0]).toMatchObject({ kind: 'full', source: 'mock' });
  expect(notes).toHaveLength(1);
});

test('虛擬頭帶：資料經過 MPU6050 誤差模型與藍牙封包，完成兩步裝戴校正', async ({ page }) => {
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await page.goto('/');
  await page.getByLabel('新使用者的名字').fill('虛擬頭帶測試');
  await page.getByRole('button', { name: '新增使用者' }).click();
  await page.getByLabel('我已閱讀並了解以上內容').check();
  await page.getByRole('button', { name: '同意並開始' }).click();
  await page.getByRole('button', { name: '裝置與設定' }).click();
  await page.getByRole('link', { name: '裝置', exact: true }).click();
  await page.locator('.card', { hasText: '虛擬頭帶（MPU6050 誤差）' }).getByRole('button', { name: '使用這個' }).click();
  await expect(page.locator('main').getByText('訊號正常').first()).toBeVisible();

  // 兩步裝戴校正：正中靜止 1.5 秒 → 低頭約 30° 停住 1 秒（鍵盤 60°/s × 0.5 秒）
  const wizard = page.locator('.card', { hasText: '頭帶裝戴校正' });
  await wizard.getByRole('button', { name: '開始校正' }).click();
  // 說明文字裡也有「慢慢低頭」，要等第 ② 步的提示出現才低頭
  await expect(wizard.getByText('② 慢慢低頭')).toBeVisible({ timeout: 10_000 });
  await hold(page, 'ArrowDown', 500);
  await expect(wizard.getByText('校正完成')).toBeVisible({ timeout: 10_000 });
  await hold(page, 'ArrowUp', 500);
  await page.waitForTimeout(500);

  // 歸零後向左轉約 45°：量到的值要在 40–50°（感測器誤差＋裝戴校正誤差）
  await page.getByRole('button', { name: '目前姿勢設為正中' }).click();
  await hold(page, 'ArrowLeft', 750);
  await page.waitForTimeout(600);
  const live = await page.locator('.card', { hasText: '即時狀態' }).innerText();
  const m = live.match(/左\s*(\d+)°/);
  expect(m).toBeTruthy();
  expect(Number(m![1])).toBeGreaterThanOrEqual(40);
  expect(Number(m![1])).toBeLessThanOrEqual(50);
  await shot(page, '10-virtual-headband');
});

test('CVA 即時側拍、移動語音及空白鍵凍結', async ({ page }) => {
  await page.addInitScript(() => {
    const phrases: string[] = [];
    Object.assign(window, { cvaTestPhrases: phrases });
    Object.defineProperty(window, 'SpeechSynthesisUtterance', {
      value: class { constructor(readonly text: string) {} },
    });
    Object.defineProperty(window.speechSynthesis, 'getVoices', { value: () => [{ lang: 'zh-TW' }] });
    Object.defineProperty(window.speechSynthesis, 'speak', {
      value: (utterance: SpeechSynthesisUtterance) => phrases.push(utterance.text),
    });
  });
  // 以固定關鍵點驗證互動，避免依賴攝影機前的人與外部模型下載。
  await page.route('**/assets/vision_bundle-*.js', (route) => route.fulfill({
    contentType: 'text/javascript',
    body: `
      export class FilesetResolver { static async forVisionTasks() { return {}; } }
      export class PoseLandmarker {
        static async createFromOptions() { return new PoseLandmarker(); }
        detectForVideo() { return { landmarks: [window.cvaTestLandmarks].filter(Boolean) }; }
      }
    `,
  }));
  await page.goto('/');
  await page.getByLabel('新使用者的名字').fill('側拍測試');
  await page.getByRole('button', { name: '新增使用者' }).click();
  await page.getByLabel('我已閱讀並了解以上內容').check();
  await page.getByRole('button', { name: '同意並開始' }).click();
  await page.goto('/screening?mode=posture');
  await page.getByRole('button', { name: '開始', exact: true }).click();

  const preview = page.locator('video[aria-label="即時攝影機畫面"]');
  await expect(preview).toHaveCount(0);
  const generic = '請側身坐，讓耳朵和肩膀都入鏡';
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'cvaTestPhrases'))).toContain(generic);

  const landmarks = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0 }));
  landmarks[0] = { x: 0.12, y: 0.3, visibility: 1 };
  await page.evaluate((points) => Object.assign(window, { cvaTestLandmarks: points }), landmarks);
  const right = '請往畫面右側移一點，讓耳朵和肩膀入鏡';
  await expect(page.getByText(right, { exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'cvaTestPhrases'))).toContain(right);

  landmarks[0].x = 0.88;
  await page.evaluate((points) => Object.assign(window, { cvaTestLandmarks: points }), landmarks);
  const left = '請往畫面左側移一點，讓耳朵和肩膀入鏡';
  await expect(page.getByText(left, { exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'cvaTestPhrases'))).toContain(left);

  landmarks[0].x = 0.58;
  landmarks[7] = { x: 0.50, y: 0.36, visibility: 1 };
  landmarks[11] = { x: 0.46, y: 0.64, visibility: 1 };
  await page.evaluate((points) => Object.assign(window, { cvaTestLandmarks: points }), landmarks);
  await expect(page.getByText('已偵測到位置。', { exact: false })).toBeVisible();
  await page.keyboard.press('Space');
  await expect(page.getByRole('img', { name: '凍結的側拍畫面' })).toBeVisible();
  await expect(preview).toHaveCount(0);
  await page.getByRole('button', { name: '確認這次' }).click();
  await expect(page.getByText('已量 1 / 3 次')).toBeVisible();
  await page.getByRole('button', { name: '略過這項' }).click();
  await expect(preview).toHaveCount(0);
});
