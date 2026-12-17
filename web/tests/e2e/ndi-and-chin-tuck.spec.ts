import { expect, test, type Page } from '@playwright/test';
import { seededRandom } from '../../src/training/random';
import { taipeiDate } from '../../src/training/gamification';
import { sampleSession } from '../../src/data/testFixtures';

async function createUser(page: Page, name: string) {
  await page.goto('/');
  await page.getByLabel('新使用者的名字').fill(name);
  await page.getByRole('button', { name: '新增使用者' }).click();
  await page.getByLabel('我已閱讀並了解以上內容').check();
  await page.getByRole('button', { name: '同意並開始' }).click();
}

async function observeMusic(page: Page, musicVolume?: number) {
  await page.addInitScript((initialVolume) => {
    if (initialVolume !== undefined) {
      localStorage.setItem('neckrehab.settings', JSON.stringify({ musicVolume: initialVolume }));
    }
    const playing = new Set<AudioBufferSourceNode>();
    const gains = new WeakMap<AudioBufferSourceNode, GainNode>();
    Reflect.set(window, 'testPlayingMusic', () => Array.from(playing, (source) => ({
      duration: source.buffer?.duration,
      state: source.context.state,
      volume: gains.get(source)?.gain.value,
    })));
    AudioBufferSourceNode.prototype.connect = new Proxy(AudioBufferSourceNode.prototype.connect, {
      apply(connect, source: AudioBufferSourceNode, args) {
        if (args[0] instanceof GainNode) gains.set(source, args[0]);
        return Reflect.apply(connect, source, args);
      },
    });
    const start = AudioBufferSourceNode.prototype.start;
    const stop = AudioBufferSourceNode.prototype.stop;
    AudioBufferSourceNode.prototype.start = function (...args) {
      start.apply(this, args);
      if (this.loop) playing.add(this);
    };
    AudioBufferSourceNode.prototype.stop = function (...args) {
      stop.apply(this, args);
      playing.delete(this);
    };
  }, musicVolume);
  return () => page.evaluate(() => (
    Reflect.get(window, 'testPlayingMusic') as () => { duration: number; state: string; volume: number }[]
  )());
}

test('預設為明亮模式，切換夜間後三個分頁和重新整理都保留選擇', async ({ page }) => {
  await createUser(page, '主題切換測試');
  const gear = page.getByRole('button', { name: '裝置與設定' });
  const toggle = page.getByRole('button', { name: '明亮模式' });
  const root = page.locator('html');
  const main = page.getByRole('main');
  await expect(root).toHaveCSS('background-color', 'rgb(246, 247, 244)');
  await gear.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  const nav = page.getByRole('navigation', { name: '主要功能' });
  for (const [tab, heading] of [['今天', '先做一次篩檢'], ['訓練', '復健訓練'], ['紀錄', '我的進度']]) {
    await nav.getByRole('link', { name: tab, exact: true }).click();
    await expect(main.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    await expect(root).toHaveCSS('background-color', 'rgb(11, 18, 32)');
  }
  await page.reload();
  await expect(main.getByRole('heading', { name: '我的進度', exact: true })).toBeVisible();
  await expect(root).toHaveCSS('background-color', 'rgb(11, 18, 32)');
  await gear.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await toggle.click();
  await expect(root).toHaveCSS('background-color', 'rgb(246, 247, 244)');
});

test('星空圖鑑解鎖、結算套用及低畫質開場切換', async ({ page }) => {
  const name = '星空圖鑑測試員';
  await createUser(page, name);
  const users = await (await page.request.get('/api/users')).json() as { displayName: string; id: string }[];
  const userUrl = `/api/users/${users.find((user) => user.displayName === name)!.id}`;
  const profile = await (await page.request.get(userUrl)).json();
  for (const offset of [2, 1]) {
    const createdAt = new Date(Date.now() - offset * 86_400_000).toISOString();
    expect((await page.request.post(`${userUrl}/sessions`, {
      data: { session: sampleSession({ game: 'butterfly', createdAt }), update: { progress: profile.progress, difficulty: {} } },
    })).status()).toBe(201);
  }
  await page.getByRole('link', { name: '紀錄', exact: true }).click();
  const collection = page.getByRole('region', { name: '星空圖鑑' });
  await expect(collection.getByRole('listitem')).toHaveCount(12);
  await expect(collection.getByRole('listitem').filter({ hasText: '鼠尾草翼' })).toContainText('2／3 天');

  const openButterfly = async () => {
    await page.locator('.card').filter({ has: page.getByRole('heading', { name: '追蝴蝶', exact: true }) })
      .getByRole('button', { name: '開始', exact: true }).click();
  };
  const startGame = async () => {
    await page.getByRole('button', { name: '開始前檢查' }).click();
    for (const no of await page.getByRole('radio', { name: '否', exact: true }).all()) await no.check();
    await page.getByRole('button', { name: '下一步', exact: true }).click();
    await page.getByRole('radio', { name: '2', exact: true }).check();
    await page.getByRole('button', { name: '開始遊戲', exact: true }).click();
  };
  await page.getByRole('link', { name: '訓練', exact: true }).click();
  await openButterfly();
  await expect(page.getByRole('option', { name: '鼠尾草翼（2／3 天）' })).toHaveJSProperty('disabled', true);
  await page.getByRole('button', { name: '鍵盤／滑鼠模擬' }).click();
  await startGame();
  await expect(page.locator('[data-renderer="three"] canvas')).toBeVisible();
  // 模擬一局正常完成的紀錄，省去等待完整的 150 秒遊戲時限。
  await page.route(`**${userUrl}/sessions`, (route) => {
    const data = route.request().postDataJSON();
    return route.continue({ postData: { ...data, session: { ...data.session, durationSec: 150, stoppedEarly: false } } });
  }, { times: 1 });
  await page.getByRole('button', { name: '停止並結束' }).click();
  await page.getByRole('radio', { name: '2', exact: true }).check();
  await page.getByRole('button', { name: '完成', exact: true }).click();
  const rewards = page.getByRole('region', { name: '已解鎖造型' });
  await expect(rewards).toContainText('鼠尾草翼');
  await rewards.getByRole('button', { name: '立即套用' }).click();
  await expect(rewards.getByRole('button', { name: '已套用' })).toBeVisible();
  await page.getByRole('button', { name: '再玩一局' }).click();
  await openButterfly();
  await expect(page.getByRole('combobox', { name: '造型' })).toHaveValue('3');
  await page.getByRole('combobox', { name: '畫質' }).selectOption('low');
  await page.getByRole('combobox', { name: '造型' }).selectOption('1');
  await startGame();
  await expect(page.locator('[data-game="butterfly"][data-skin-tier="1"] canvas')).toBeVisible();
  await page.getByText('效能資訊', { exact: true }).click();
  await expect(page.locator('[data-quality="low"]')).toBeVisible();
  await page.getByRole('button', { name: '停止並結束' }).click();
});

test('四款遊戲使用各自的關卡封面、配色與開場語音', async ({ page }) => {
  await page.addInitScript(() => {
    const introductions: string[] = [];
    Object.assign(window, { testIntroductions: introductions });
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: class { constructor(readonly text: string) {} } });
    Object.defineProperty(window.speechSynthesis, 'getVoices', { value: () => [] });
    Object.defineProperty(window.speechSynthesis, 'speak', {
      value: ({ text }: SpeechSynthesisUtterance) => introductions.push(text),
    });
  });
  await createUser(page, '四款遊戲介紹測試');
  await page.getByRole('link', { name: '訓練', exact: true }).click();
  const accents = new Set<string>();
  for (const [title, file] of [
    ['接星星', 'star-catching'],
    ['暗中尋寶', 'treasure'],
    ['追蝴蝶', 'butterfly'],
    ['縮下巴', 'chin-tuck'],
  ]) {
    const level = page.getByRole('article', { name: title, exact: true });
    const cover = level.locator('img');
    await expect(cover).toHaveAttribute('src', `/training/${file}.jpg`);
    await expect.poll(() => cover.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    accents.add(await level.evaluate((element) => getComputedStyle(element).getPropertyValue('--game-accent').trim()));
    await level.getByRole('button', { name: '開始', exact: true }).click();
    const artwork = page.locator('.game-intro-art');
    await expect(artwork).toHaveAttribute('src', `/training/${file}.jpg`);
    await expect.poll(() => artwork.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    await expect.poll(() => page.evaluate((name) => (
      (Reflect.get(window, 'testIntroductions') as string[]).some((cue) => cue.startsWith(`${name}。`))
    ), title)).toBe(true);
    await page.getByRole('button', { name: '重播語音', exact: true }).click();
    await page.getByRole('button', { name: /回到遊戲列表/ }).click();
  }
  expect(accents.has('')).toBe(false);
  expect(accents.size).toBe(4);
});

test('NDI 短標籤、選項朗讀、語音清理與不適用計分', async ({ page }) => {
  await page.addInitScript(() => {
    const events: { text?: string; rate?: number; lang?: string }[] = [];
    Object.assign(window, { ndiSpeechEvents: events });
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: class { constructor(readonly text: string) {} } });
    Object.defineProperty(window.speechSynthesis, 'getVoices', { value: () => [] });
    Object.defineProperty(window.speechSynthesis, 'cancel', { value: () => events.push({}) });
    Object.defineProperty(window.speechSynthesis, 'speak', {
      value: ({ text, rate, lang }: SpeechSynthesisUtterance) => events.push({ text, rate, lang }),
    });
  });
  const speech = () => page.evaluate(() => Reflect.get(window, 'ndiSpeechEvents'));
  const move = () => page.getByRole('button', { name: '下一題', exact: true }).click();
  await createUser(page, 'NDI 語音測試');
  await page.getByRole('link', { name: '今天', exact: true }).click();
  await page.getByRole('link', { name: '開始篩檢', exact: true }).click();
  await page.getByRole('button', { name: '開始', exact: true }).click();
  for (const no of await page.getByRole('radio', { name: '否', exact: true }).all()) await no.check();
  await page.getByRole('button', { name: '下一步', exact: true }).click();
  await page.getByRole('radio', { name: '2', exact: true }).check();
  await page.getByRole('button', { name: '下一步：頸部失能問卷' }).click();

  const voice = page.getByRole('button', { name: '語音朗讀', exact: true });
  const slider = page.getByRole('slider');
  await expect(slider).toHaveCSS('background-image', /^linear-gradient\(90deg,/);
  await expect(voice).toHaveAttribute('aria-pressed', 'true');
  await slider.click({ position: { x: 18, y: 22 } });
  await expect(slider).toHaveValue('0');
  const sliderBox = (await slider.boundingBox())!;
  await page.mouse.move(sliderBox.x + 13, sliderBox.y + 22);
  await page.mouse.down();
  await page.mouse.move(sliderBox.x + sliderBox.width - 3, sliderBox.y + 22, { steps: 12 });
  await page.mouse.up();
  await expect(slider).toHaveValue('5');
  await expect(page.getByRole('button', { name: '5 分', exact: true })).toHaveAttribute('data-tone', 'red');
  await expect(page.locator('.ndi-selection')).toHaveCSS('border-left-color', 'rgb(192, 57, 43)');
  const dragSpeech = await speech();
  expect(dragSpeech.filter((event: { text?: string }) => event.text?.startsWith('極度劇痛'))).toHaveLength(1);
  expect(dragSpeech.slice(-2)).toEqual([
    {},
    { text: '極度劇痛：這輩子能想像到最劇烈的疼痛，完全無法忍受', rate: 1.05, lang: 'zh-TW' },
  ]);
  await move();
  expect((await speech()).at(-1)).toEqual({});

  await page.setViewportSize({ width: 320, height: 800 });
  const options = page.getByRole('radiogroup');
  await expect(options.getByRole('radio')).toHaveCount(6);
  await expect(options).not.toContainText(/\d+ 分|可照常速度/);
  expect(await options.evaluate((grid) => grid.scrollWidth)).toBe(await options.evaluate((grid) => grid.clientWidth));
  const personalCare = options.getByRole('radio', { name: '獨立但微痛' });
  expect((await personalCare.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await options.getByRole('radio', { name: '完全正常' }).focus();
  await expect(page.locator('.ndi-selection')).toHaveText('點選一個選項查看說明');
  await expect(personalCare).not.toBeChecked();
  await expect(page.getByRole('button', { name: '下一題', exact: true })).toBeDisabled();
  await personalCare.check();
  await expect(page.locator('.ndi-selection')).toContainText('可照常速度獨立完成');
  expect((await speech()).slice(-2)).toEqual([
    {},
    { text: '獨立但微痛：可照常速度獨立完成，但過程中會引起輕微疼痛', rate: 1.05, lang: 'zh-TW' },
  ]);
  await expect(personalCare).toBeChecked();
  await voice.click();
  await expect(voice).toHaveAttribute('aria-pressed', 'false');
  const silenced = await speech();
  await personalCare.click();
  expect(await speech()).toEqual(silenced);
  await move();

  for (let i = 2; i < 10; i++) {
    if ([4, 5, 8].includes(i)) {
      await page.getByRole('button', { name: '0 分', exact: true }).click();
    } else {
      const option = options.getByRole('radio').first();
      if (i === 7) await expect(option).toHaveAccessibleName('不適用（平常無駕駛習慣）');
      await option.check();
    }
    if (i < 9) await move();
  }
  await voice.click();
  await options.getByRole('radio', { name: '完全正常', exact: true }).click();
  await expect(page.getByText('NDI 13%（輕度）', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '完成問卷', exact: true }).click();
  expect((await speech()).at(-1)).toEqual({});
});

test('暗中尋寶：3D 寶藏、閉眼、歸位揭曉及 HTML 計分', async ({ page }) => {
  const playingMusic = await observeMusic(page, 50);
  const name = '3D 暗中尋寶測試';
  await createUser(page, name);
  const users = await (await page.request.get('/api/users')).json() as { id: string; displayName: string }[];
  const user = users.find((entry) => entry.displayName === name)!;
  const rnd = seededRandom(`${user.id}|${taipeiDate(new Date())}|0`);
  const sign = rnd() < 0.5 ? -1 : 1;
  const angle = sign * (15 + rnd() * 25);
  const rotates = rnd() < 0.67;
  const { width, height } = page.viewportSize()!;
  const center = { x: width / 2, y: height / 2 };
  const target = rotates
    ? { x: center.x * (1 - angle / 85), y: center.y }
    : { x: center.x, y: center.y * (1 + angle / 65) };

  await page.getByRole('button', { name: '裝置與設定' }).click();
  await page.getByRole('link', { name: '裝置', exact: true }).click();
  await page.locator('.card', { hasText: '模擬（鍵盤／滑鼠）' }).getByRole('button', { name: '使用這個' }).click();
  await page.getByRole('combobox', { name: '模擬控制方式' }).selectOption('mouse');
  await expect(page.locator('main').getByText('訊號正常').first()).toBeVisible();
  await page.getByRole('link', { name: '訓練', exact: true }).click();
  await page.locator('.card').filter({ has: page.getByRole('heading', { name: '暗中尋寶', exact: true }) })
    .getByRole('button', { name: '開始', exact: true }).click();
  await expect(page.locator('.game-intro-art')).toHaveAttribute('src', '/training/treasure.jpg');
  await page.getByRole('button', { name: '開始前檢查', exact: true }).click();
  for (const no of await page.getByRole('radio', { name: '否', exact: true }).all()) await no.check();
  await page.getByRole('button', { name: '下一步', exact: true }).click();
  await page.getByRole('radio', { name: '2', exact: true }).check();
  await page.getByRole('button', { name: '開始遊戲', exact: true }).click();
  await page.mouse.move(center.x, center.y);

  await expect(page.locator('[data-renderer="three"] canvas')).toBeVisible();
  await expect(page.locator('.game-hud')).toContainText('暗中尋寶');
  const prompt = page.locator('.game-live-cue');
  await expect(prompt).toContainText('把光球移到寶藏');
  await expect.poll(async () => (await playingMusic())[0]?.volume).toBeCloseTo(0.0425, 3);
  await page.mouse.move(target.x, target.y);
  await expect(prompt).toContainText('慢慢回到正中');
  await page.mouse.move(center.x, center.y);
  await expect(prompt).toContainText('請閉眼');
  await expect.poll(async () => (await playingMusic())[0]?.volume).toBeLessThan(0.002);
  await page.mouse.move(target.x, target.y);
  await expect(prompt).toContainText(/誤差 [\d.]+°/);
  await expect.poll(async () => (await playingMusic())[0]?.volume).toBeCloseTo(0.0425, 2);
  await expect(page.locator('.game-hud-stats')).toContainText(/分數 [1-9]\d*/);
  await page.getByRole('button', { name: '停止並結束' }).click();
  await expect(page.getByText('結束後，頸部的疼痛是幾分？')).toBeVisible();
});
test('接星星與追蝴蝶以 3D 場景運行並保留共用 HUD', async ({ page }) => {
  const playingMusic = await observeMusic(page);
  const currentVolume = async () => (await playingMusic())[0]?.volume;
  const gear = page.getByRole('button', { name: '裝置與設定' });
  const slider = page.getByRole('slider', { name: 'BGM 音量' });
  await page.addInitScript(() => {
    const raf = window.requestAnimationFrame.bind(window);
    const cancel = window.cancelAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) => {
      if (!document.querySelector('[data-game="butterfly"] .game-canvas')) return raf(callback);
      return -window.setTimeout(() => callback(performance.now()), 34);
    };
    window.cancelAnimationFrame = (id) => { if (id < 0) window.clearTimeout(-id); else cancel(id); };
  });
  await createUser(page, '3D 動作訓練測試');
  await expect(page.getByRole('navigation', { name: '主要功能' }).getByRole('link')).toHaveText(['今天', '訓練', '紀錄']);
  await page.getByRole('link', { name: '訓練', exact: true }).click();

  for (const { game, title, cue, manual, changeSource } of [
    { game: 'romCatch', title: '接星星', cue: '看向畫面中央', manual: false, changeSource: true },
    { game: 'butterfly', title: '追蝴蝶', cue: '路徑：8 字形', manual: false, changeSource: true },
    { game: 'butterfly', title: '追蝴蝶', cue: '路徑：8 字形', manual: true, changeSource: false },
  ]) {
    await page.locator('.card').filter({ has: page.getByRole('heading', { name: title, exact: true }) })
      .getByRole('button', { name: '開始', exact: true }).click();
    const continueButton = page.getByRole('button', { name: '開始前檢查', exact: true });
    const sourcePicker = page.locator('.training-input');
    const qualityPicker = page.getByRole('combobox', { name: '畫質' });
    await expect(qualityPicker).toHaveValue('auto');
    expect(await playingMusic()).toEqual([]);
    if (manual) await qualityPicker.selectOption('low');
    if (game === 'romCatch') {
      await expect(continueButton).toBeDisabled();
      await sourcePicker.getByRole('button', { name: '鍵盤／滑鼠模擬' }).click();
    } else if (changeSource) {
      await sourcePicker.locator('summary').click();
      await sourcePicker.getByRole('button', { name: '虛擬頭帶', exact: true }).click();
      await expect(sourcePicker.locator('summary')).toContainText('虛擬頭帶');
    }
    await continueButton.click();
    for (const no of await page.getByRole('radio', { name: '否', exact: true }).all()) await no.check();
    await page.getByRole('button', { name: '下一步', exact: true }).click();
    await page.getByRole('radio', { name: '2', exact: true }).check();
    await page.getByRole('button', { name: '開始遊戲', exact: true }).click();
    const stage = page.locator(`[data-game="${game}"] .game-wrap`);
    const canvas = stage.locator('[data-renderer="three"] canvas');
    await expect(canvas).toBeVisible();
    await expect.poll(() => canvas.evaluate((element: HTMLCanvasElement) => Boolean(element.getContext('webgl2')))).toBe(true);
    expect(await canvas.evaluate((element: HTMLCanvasElement) => element.width * element.height)).toBeLessThanOrEqual(1_300_000);
    await expect(stage.locator('.game-hud')).toContainText(title);
    await expect(page.getByLabel('即時攝影機畫面', { exact: true })).toHaveCount(0);
    if (game === 'romCatch') {
      await stage.getByRole('button', { name: '全螢幕', exact: true }).click();
      await expect(stage.getByRole('button', { name: '退出全螢幕' })).toBeVisible();
      await expect(stage.getByRole('button', { name: '停止並結束' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(stage.getByRole('button', { name: '全螢幕', exact: true })).toBeVisible();
      await expect(canvas).toBeVisible();
      await expect.poll(playingMusic).toMatchObject([{ duration: 19.2, state: 'running' }]);
      await gear.click();
      await expect(slider).toHaveValue('100');
      await slider.press('Home');
      await expect.poll(currentVolume).toBeLessThan(0.002);
      for (let step = 0; step < 10; step++) await slider.press('ArrowRight');
      await expect(slider).toHaveValue('50');
      await expect.poll(currentVolume).toBeCloseTo(0.05, 3);
      await gear.click();
    }
    const stats = page.locator('.game-performance [data-quality]');
    if (manual) {
      await expect(stats).toHaveAttribute('data-quality', 'low');
      await expect(stage.locator('.game-live-cue')).toContainText('看向正前方');
    }
    await expect(stage.locator('.game-live-cue')).toContainText(cue);
    if (game === 'butterfly') {
      await page.getByText('效能資訊', { exact: true }).click();
      await expect(stats).toHaveAttribute('data-quality', 'low');
      await expect(stats).toContainText(manual ? '手動・' : '自動・');
      await expect(stats).toContainText(/畫面 [1-9]\d* FPS・姿態 [1-9]\d* Hz/);
      await expect.poll(playingMusic).toMatchObject([{ duration: 20, state: 'running' }]);
      await expect.poll(currentVolume).toBeCloseTo(0.06, 3);
      if (manual) {
        await gear.click();
        const toggle = page.getByRole('button', { name: '背景音樂（BGM）' });
        await expect(toggle).toHaveAttribute('aria-pressed', 'true');
        await toggle.click();
        await expect.poll(playingMusic).toEqual([]);
        const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('neckrehab.settings') ?? '{}'));
        expect(saved).toMatchObject({ music: false, musicVolume: 50, voice: true, sound: true });
        await toggle.click();
        await expect.poll(playingMusic).toMatchObject([{ duration: 20, state: 'running' }]);
        await expect.poll(currentVolume).toBeCloseTo(0.06, 3);
      }
    }
    await page.getByRole('button', { name: '停止並結束' }).click();
    await expect(canvas).toHaveCount(0);
    await expect.poll(playingMusic).toEqual([]);
    await page.getByRole('button', { name: /回到遊戲列表/ }).click();
  }
  await page.reload();
  await gear.click();
  await expect(slider).toHaveValue('50');
});

test('縮下巴在遊戲提示框內顯示即時鏡頭', async ({ page }) => {
  const playingMusic = await observeMusic(page, 50);
  await page.addInitScript(() => {
    Object.defineProperty(window, 'SpeechSynthesisUtterance', {
      value: class extends EventTarget { constructor(readonly text: string) { super(); } },
    });
    Object.defineProperty(window.speechSynthesis, 'getVoices', { value: () => [{ lang: 'zh-TW' }] });
    Object.defineProperty(window.speechSynthesis, 'speak', {
      value: (utterance: SpeechSynthesisUtterance) => Reflect.set(window, 'testLatestSpeech', utterance),
    });
    const media = navigator.mediaDevices;
    const open = media.getUserMedia.bind(media);
    let requests = 0;
    media.getUserMedia = (options) => {
      requests += 1;
      if (requests === 1) return Promise.reject(new DOMException('Blocked in test', 'NotAllowedError'));
      if (requests === 2) return Promise.reject(new DOMException('Busy in test', 'NotReadableError'));
      return open(options);
    };
  });
  await page.route('**/assets/vision_bundle-*.js', (route) => route.fulfill({
    contentType: 'text/javascript',
    body: `
      let filesetAttempts = 0;
      export class FilesetResolver {
        static async forVisionTasks() {
          if (++filesetAttempts === 1) throw new Error('Temporary model loading error');
          return {};
        }
      }
      export class PoseLandmarker {
        static async createFromOptions() { return new PoseLandmarker(); }
        detectForVideo() { return { landmarks: [window.chinTuckLandmarks].filter(Boolean) }; }
      }
    `,
  }));
  await createUser(page, '縮下巴預覽測試');
  await page.getByRole('link', { name: '訓練', exact: true }).click();
  await page.locator('.card').filter({ has: page.getByRole('heading', { name: '縮下巴', exact: true }) })
    .getByRole('button', { name: '開始', exact: true }).click();
  await expect(page.locator('.game-intro-art')).toBeVisible();
  await page.getByRole('button', { name: '開始前檢查', exact: true }).click();
  for (const no of await page.getByRole('radio', { name: '否', exact: true }).all()) await no.check();
  await page.getByRole('button', { name: '下一步', exact: true }).click();
  await page.getByRole('radio', { name: '2', exact: true }).check();
  await page.getByRole('button', { name: '開始遊戲', exact: true }).click();
  const frame = page.locator('.game-wrap');
  const preview = frame.locator('video');
  await expect(frame.getByRole('alert')).toContainText('攝影機權限被拒絕');
  await expect(frame.getByRole('button', { name: '返回訓練列表' })).toBeVisible();
  await frame.getByRole('button', { name: '重試' }).click();
  await expect(frame.getByRole('alert')).toContainText('攝影機被其他程式佔用');
  await frame.getByRole('button', { name: '重試' }).click();
  await expect(frame.getByRole('alert')).toContainText('姿勢辨識模型載入失敗');
  await frame.getByRole('button', { name: '重試' }).click();
  await expect.poll(() => preview.evaluate((video: HTMLVideoElement) => video.videoWidth)).toBeGreaterThan(0);
  await expect(frame.locator('[data-renderer="three"] canvas')).toBeVisible();
  await expect(frame.getByRole('status')).toContainText('側拍鏡頭看不到你');
  expect((await preview.boundingBox())!.width).toBeGreaterThan(360);
  await expect(page.locator('video[aria-label="即時攝影機畫面"]')).toHaveCount(1);
  await frame.evaluate((element: HTMLElement) => {
    element.requestFullscreen = () => Promise.reject(new Error('Fullscreen unavailable'));
  });
  await frame.getByRole('button', { name: '全螢幕', exact: true }).click();
  await expect(frame).toHaveClass(/is-expanded/);
  await expect(preview).toBeVisible();
  await expect(frame.getByRole('button', { name: '停止並結束' })).toBeVisible();
  await frame.getByRole('button', { name: '退出全螢幕' }).click();
  await expect(frame).not.toHaveClass(/is-expanded/);

  await page.setViewportSize({ width: 360, height: 740 });
  const frameBox = (await frame.boundingBox())!;
  const videoBox = (await preview.boundingBox())!;
  expect(videoBox.y + videoBox.height).toBeLessThanOrEqual(frameBox.y + frameBox.height);
  const landmarks = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0 }));
  landmarks[0] = { x: 0.58, y: 0.3, visibility: 1 };
  landmarks[7] = { x: 0.50, y: 0.36, visibility: 1 };
  await page.evaluate((points) => Object.assign(window, { chinTuckLandmarks: points }), landmarks);
  await expect(frame.getByRole('status')).toContainText('讓肩膀也能清楚入鏡');
  await expect(frame.getByRole('img', { name: '已偵測點位：鼻尖、耳朵' })).toBeVisible();
  landmarks[11] = { x: 0.46, y: 0.64, visibility: 1 };
  await page.evaluate((points) => Object.assign(window, { chinTuckLandmarks: points }), landmarks);
  await expect(frame.locator('.chin-tuck-preview').getByRole('status')).toHaveCount(0);
  await expect(preview).toBeVisible();
  await expect(frame.getByRole('img', { name: '已偵測點位：鼻尖、耳朵、肩膀' })).toBeVisible();
  expect((await preview.boundingBox())!.y).toBeLessThan((await frame.locator('canvas').boundingBox())!.y);
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'testLatestSpeech')?.text)).toContain('自然坐好');
  await expect.poll(playingMusic).toMatchObject([{ duration: 32, state: 'running' }]);
  await expect.poll(async () => (await playingMusic())[0]?.volume).toBeCloseTo(0.00825, 3);
  await page.evaluate(() => Reflect.get(window, 'testLatestSpeech').dispatchEvent(new Event('end')));
  await expect.poll(async () => (await playingMusic())[0]?.volume).toBeCloseTo(0.0375, 2);
  await page.getByRole('button', { name: '停止並結束' }).click();
  await expect(page.locator('video[aria-label="即時攝影機畫面"]')).toHaveCount(0);
  await expect.poll(playingMusic).toEqual([]);
});

