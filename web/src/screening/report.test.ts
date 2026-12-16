import { describe, expect, it } from 'vitest';
import { ALGO_VERSION, buildSummary, type ScreeningInput } from './report';
import { scoreNdi } from './ndi';
import { evaluateRedFlags } from './redFlags';
import { scoreRom } from './rom/romScoring';
import type { RomTrial } from './rom/romMachine';
import type { RomDirection } from './normative';
import { scoreJpe } from './jpe/jpeScoring';
import type { JpeTrial } from './jpe/jpeMachine';
import { measureCva, summarizeCva } from './cva/cvaGeometry';

const base: ScreeningInput = { source: 'ble', imu: 'BNO085', mount: 'calibrated' };

const rom = (values: Partial<Record<RomDirection, number>>) =>
  scoreRom(
    Object.entries(values).flatMap(([direction, v]) =>
      [0, 1, 2].map((): RomTrial => ({ direction: direction as RomDirection, practice: false, value: v!, max: v!, flags: [], valid: true, trace: [] })),
    ),
  );

const jpe = (ae: number) =>
  scoreJpe(
    (['left', 'right'] as const).flatMap((side) =>
      [0, 1, 2].map((): JpeTrial => ({ side, ae, h: ae, v: 0, excursion: 50, flags: [], valid: true })),
    ),
  );

/** 以 1000×1000 畫面做出指定 CVA 的量測 */
const cva = (deg: number, n = 3) => {
  const rad = (deg * Math.PI) / 180;
  const m = measureCva({ tragus: { x: 0.5 + 0.1 * Math.cos(rad), y: 0.5 - 0.1 * Math.sin(rad) }, c7: { x: 0.5, y: 0.5 }, s: 1, width: 1000, height: 1000 });
  return summarizeCva(Array.from({ length: n }, () => m));
};

const ndiOf = (raw: number) => scoreNdi(Array.from({ length: 10 }, (_, i) => Math.min(5, Math.max(0, raw - i * 5))));

describe('篩檢報告', () => {
  it('帶版本與來源資訊', () => {
    const s = buildSummary({ ...base, source: 'camera', imu: null, mount: 'not-needed' });
    expect(s.schemaVersion).toBe(1);
    expect(s.algoVersion).toBe(ALGO_VERSION);
    expect(s.source).toBe('camera');
    expect(s.imu).toBeNull();
    expect(s.mount).toBe('not-needed');
  });

  it('NDI 分級對應燈號', () => {
    expect(ndiOf(14).raw).toBe(14);
    expect(buildSummary({ ...base, ndi: ndiOf(14) }).levels.ndi).toBe('green');
    expect(buildSummary({ ...base, ndi: ndiOf(15) }).levels.ndi).toBe('yellow');
    expect(buildSummary({ ...base, ndi: ndiOf(25) }).levels.ndi).toBe('red');
    expect(buildSummary({ ...base, ndiSkipped: true }).levels.ndi).toBe('na');
  });

  it('ROM：≥ 90% 綠、70–90% 黃、< 70% 或不對稱紅', () => {
    const full = { flexion: 50, extension: 60, lateralLeft: 45, lateralRight: 45, rotationLeft: 80, rotationRight: 80 };
    expect(buildSummary({ ...base, rom: rom(full) }).levels.rom).toBe('green');
    expect(buildSummary({ ...base, rom: rom({ ...full, extension: 48 }) }).levels.rom).toBe('yellow'); // 80%
    expect(buildSummary({ ...base, rom: rom({ ...full, flexion: 30 }) }).levels.rom).toBe('red'); // 60%
    const asym = buildSummary({ ...base, rom: rom({ ...full, rotationLeft: 80, rotationRight: 66 }) });
    expect(asym.levels.rom).toBe('red'); // 14° 差距
    expect(asym.domains.rom.explanation).toContain('旋轉');
    expect(buildSummary({ ...base }).levels.rom).toBe('na');
  });

  it('鏡頭來源的 ROM 會註明可能偏小', () => {
    const s = buildSummary({ ...base, source: 'camera', imu: null, rom: rom({ flexion: 50 }) });
    expect(s.domains.rom.notes.some((n) => n.includes('鏡頭'))).toBe(true);
  });

  it('JPE：< 3° 綠、3–4.5° 黃、> 4.5° 紅；MPU6050 通過靜置飄移測試前不判定', () => {
    expect(buildSummary({ ...base, jpe: jpe(2) }).levels.jpe).toBe('green');
    expect(buildSummary({ ...base, jpe: jpe(4) }).levels.jpe).toBe('yellow');
    expect(buildSummary({ ...base, jpe: jpe(4.5) }).levels.jpe).toBe('yellow');
    expect(buildSummary({ ...base, jpe: jpe(5) }).levels.jpe).toBe('red');
    const mpu = buildSummary({ ...base, imu: 'MPU6050', jpe: jpe(5) });
    expect(mpu.levels.jpe).toBe('na');
    expect(mpu.domains.jpe.notes[0]).toContain('MPU6050');
    const verified = buildSummary({ ...base, imu: 'MPU6050', headbandVerified: true, jpe: jpe(5) });
    expect(verified.levels.jpe).toBe('red');
    expect(verified.domains.jpe.notes.some((n) => n.includes('靜置飄移測試'))).toBe(true);
  });

  it('CVA：≥ 切點綠、切點下 5° 內黃、更低紅', () => {
    expect(buildSummary({ ...base, cva: cva(52) }).levels.cva).toBe('green');
    expect(buildSummary({ ...base, cva: cva(47) }).levels.cva).toBe('yellow');
    expect(buildSummary({ ...base, cva: cva(42) }).levels.cva).toBe('red');
    expect(buildSummary({ ...base, cva: cva(52, 1) }).domains.cva.notes.some((n) => n.includes('3 次'))).toBe(true);
  });

  it('快速姿勢檢查：只有 CVA，其他都是未測', () => {
    const s = buildSummary({ source: 'camera', imu: null, mount: 'not-needed', cva: cva(44) });
    expect(s.levels).toEqual({ ndi: 'na', rom: 'na', jpe: 'na', cva: 'red' });
    expect(s.emphasis.chinTuck).toBe(1);
  });

  it('紅旗陽性時整體建議為就醫', () => {
    const s = buildSummary({ ...base, redFlags: evaluateRedFlags({ armNeuro: true }) });
    expect(s.redFlagPositive).toBe(true);
    expect(s.overall).toContain('就醫');
  });

  it('疼痛 7 分以上建議休息', () => {
    expect(buildSummary({ ...base, nprs: 8 }).overall).toContain('休息');
  });

  it('訓練重點權重跟著弱項走', () => {
    const weak = buildSummary({ ...base, rom: rom({ flexion: 25, extension: 30 }), jpe: jpe(6), cva: cva(52) });
    expect(weak.emphasis.rom).toBe(1);
    expect(weak.emphasis.relocation).toBe(1);
    expect(weak.emphasis.butterfly).toBeCloseTo(0.6, 9);
    expect(weak.emphasis.chinTuck).toBe(0.2);
    const good = buildSummary({ ...base, rom: rom({ flexion: 50, extension: 60 }), jpe: jpe(1), cva: cva(55) });
    expect(good.emphasis.rom).toBe(0);
    expect(good.emphasis.butterfly).toBeCloseTo(0.3, 9);
  });
});
