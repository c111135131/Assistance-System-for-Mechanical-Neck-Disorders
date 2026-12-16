import { describe, expect, it } from 'vitest';
import type { RomDirection } from '../normative';
import type { RomTrial } from './romMachine';
import { asymmetry, scoreRom } from './romScoring';

const trial = (direction: RomDirection, value: number, opts: Partial<RomTrial> = {}): RomTrial => ({
  direction,
  practice: false,
  value,
  max: value + 1,
  flags: [],
  valid: true,
  trace: [],
  ...opts,
});

describe('活動度計分', () => {
  it('只平均正式且有效的嘗試', () => {
    const r = scoreRom([
      trial('flexion', 30, { practice: true }),
      trial('flexion', 44),
      trial('flexion', 46),
      trial('flexion', 70, { valid: false, flags: ['implausible'] }),
      trial('flexion', 45),
    ]);
    const f = r.directions.flexion;
    expect(f.values).toEqual([44, 46, 45]);
    expect(f.mean).toBe(45);
    expect(f.max).toBe(47);
    expect(f.pctNorm).toBe(90);
    expect(f.validCount).toBe(3);
    expect(f.invalidCount).toBe(1);
    expect(f.inconsistent).toBe(false);
  });

  it('有效數值相差超過 10° 標示不一致', () => {
    const r = scoreRom([trial('extension', 40), trial('extension', 52), trial('extension', 45)]);
    expect(r.directions.extension.inconsistent).toBe(true);
  });

  it('略過與全部無效都算缺值', () => {
    const r = scoreRom([trial('rotationLeft', 70, { valid: false, flags: ['offPlane'] })], ['lateralLeft']);
    expect(r.directions.rotationLeft.missing).toBe(true);
    expect(r.directions.lateralLeft.skipped).toBe(true);
    expect(r.directions.lateralLeft.mean).toBeNull();
    expect(r.asymmetry.rotation).toBeNull();
  });

  it('左右不對稱：百分比或度數任一超過就標示', () => {
    expect(asymmetry(70, 62)?.flagged).toBe(false); // 8°、11.4%
    expect(asymmetry(70, 58)?.flagged).toBe(true); // 12°
    expect(asymmetry(40, 33)?.flagged).toBe(true); // 7°、17.5%
    expect(asymmetry(null, 33)).toBeNull();
  });
});
