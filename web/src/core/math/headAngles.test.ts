import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  DEG,
  IDENTITY,
  X,
  Y,
  Z,
  angleBetween,
  angleBetween3,
  average,
  conj,
  fromAxisAngle,
  fromMatrix3,
  mul,
  normalize,
  rotateVec,
  toMatrix3,
  type Quat,
  type Vec3,
} from './quat';
import {
  PRESET_BACK_OF_HEAD,
  applyMount,
  cameraMatrixToHeadQuat,
  clinicalAngles,
  matrixDataToMat3,
  quatFromAngles,
  solveMounting,
  stillAverage,
  tare,
  turnAxisDeviationDeg,
} from './headAngles';

const close = (a: number, b: number, tol = 1e-6) => expect(Math.abs(a - b)).toBeLessThanOrEqual(tol);
const unitQuat = fc
  .tuple(fc.double({ min: -1, max: 1, noNaN: true }), fc.double({ min: -1, max: 1, noNaN: true }), fc.double({ min: -1, max: 1, noNaN: true }), fc.double({ min: -1, max: 1, noNaN: true }))
  .filter(([a, b, c, d]) => Math.hypot(a, b, c, d) > 0.1)
  .map((q) => normalize(q as Quat));

describe('quat 基本運算', () => {
  it('rotateVec 與旋轉矩陣一致', () => {
    fc.assert(
      fc.property(unitQuat, (q) => {
        const m = toMatrix3(q);
        const v: Vec3 = [0.3, -1.2, 2];
        const r = rotateVec(q, v);
        for (let i = 0; i < 3; i++) close(r[i], m[i][0] * v[0] + m[i][1] * v[1] + m[i][2] * v[2], 1e-9);
      }),
    );
  });

  it('fromMatrix3(toMatrix3(q)) 還原同一個姿態', () => {
    fc.assert(fc.property(unitQuat, (q) => angleBetween(q, fromMatrix3(toMatrix3(q))) < 1e-6));
  });

  it('q ⊗ q⁻¹ = 單位', () => {
    fc.assert(fc.property(unitQuat, (q) => angleBetween(mul(q, conj(q)), IDENTITY) < 1e-6));
  });

  it('angleBetween 不受 Q14 量化造成的長度誤差影響（頭帶封包）', () => {
    // 舊寫法 2·acos(|a·b|) 對同一個姿態會算出約 1° 的假轉動
    const q14 = (q: Quat) => q.map((c) => Math.round(c * 16384) / 16384) as unknown as Quat;
    fc.assert(
      fc.property(unitQuat, fc.double({ min: -0.05, max: 0.05, noNaN: true }), (q, deg) => {
        const b = mul(q, fromAxisAngle([0, 0, 1], deg * (Math.PI / 180)));
        return Math.abs(angleBetween(q14(q), q14(b)) * DEG - Math.abs(deg)) < 0.02;
      }),
    );
  });

  it('雜訊姿態的平均落在真值 0.5° 內，且不受正負號影響', () => {
    const truth = fromAxisAngle([1, 2, 3], 0.7);
    let seed = 1;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
    const samples: Quat[] = [];
    for (let i = 0; i < 200; i++) {
      const noise = fromAxisAngle([rnd(), rnd(), rnd()], 2 * (Math.PI / 180) * rnd());
      const q = mul(truth, noise);
      samples.push(i % 2 ? q : ([-q[0], -q[1], -q[2], -q[3]] as Quat));
    }
    expect(angleBetween(average(samples), truth) * DEG).toBeLessThan(0.5);
  });
});

describe('臨床角度', () => {
  it('單一平面動作還原原本的角度', () => {
    for (const a of [-70, -30, 0, 15, 45, 80]) {
      close(clinicalAngles(quatFromAngles(a, 0, 0)).rotation, a);
      close(clinicalAngles(quatFromAngles(0, a, 0)).flexion, a);
      close(clinicalAngles(quatFromAngles(0, 0, a)).lateral, a);
    }
  });

  it('正負號：左轉、低頭、右側彎為正', () => {
    // 左轉：鼻尖往 +y（左）
    expect(clinicalAngles(fromAxisAngle(Z, 0.5)).rotation).toBeGreaterThan(0);
    // 低頭：鼻尖往下
    const down = fromAxisAngle(Y, 0.5);
    expect(rotateVec(down, X)[2]).toBeLessThan(0);
    expect(clinicalAngles(down).flexion).toBeGreaterThan(0);
    // 右側彎：左耳往上
    const right = fromAxisAngle(X, 0.5);
    expect(rotateVec(right, Y)[2]).toBeGreaterThan(0);
    expect(clinicalAngles(right).lateral).toBeGreaterThan(0);
  });

  it('單一平面動作時其他兩個角度保持 0', () => {
    const r = clinicalAngles(quatFromAngles(60, 0, 0));
    close(r.flexion, 0);
    close(r.lateral, 0);
    const f = clinicalAngles(quatFromAngles(0, 50, 0));
    close(f.rotation, 0);
    close(f.lateral, 0);
  });

  it('水平飄移只改變旋轉角', () => {
    const neutral = IDENTITY;
    fc.assert(
      fc.property(
        fc.double({ min: -60, max: 60, noNaN: true }),
        fc.double({ min: -50, max: 50, noNaN: true }),
        fc.double({ min: -30, max: 30, noNaN: true }),
        fc.double({ min: -10, max: 10, noNaN: true }),
        (rot, flex, lat, driftDeg) => {
          const truth = quatFromAngles(rot, flex, lat);
          const drift = fromAxisAngle(Z, (driftDeg * Math.PI) / 180);
          const a = clinicalAngles(tare(neutral, truth));
          const b = clinicalAngles(tare(neutral, mul(drift, truth)));
          return Math.abs(a.flexion - b.flexion) < 1e-6 && Math.abs(a.lateral - b.lateral) < 1e-6;
        },
      ),
    );
  });

  it('歸零：以正中姿態為基準', () => {
    const neutral = quatFromAngles(25, -8, 3);
    const after = mul(neutral, quatFromAngles(0, 40, 0));
    close(clinicalAngles(tare(neutral, after)).flexion, 40, 1e-6);
  });
});

describe('兩步裝戴校正', () => {
  // 模擬：任意裝戴方向 q_SH、任意朝向的正中姿態，加上少量雜訊
  const simulate = (qSH: Quat, heading: number, nodDeg: number, noiseDeg = 0, seed = 7) => {
    let s = seed;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
    const noise = () => fromAxisAngle([rnd(), rnd(), rnd()], (noiseDeg * Math.PI) / 180);
    const qWH0 = quatFromAngles(heading, 0, 0);
    const qWH1 = mul(qWH0, quatFromAngles(0, nodDeg, 0));
    const toWS = (qWH: Quat) => mul(mul(qWH, conj(qSH)), noise());
    return { qWS0: toWS(qWH0), qWS1: toWS(qWH1) };
  };

  it('從隨機裝戴方向還原頭部軸，誤差 < 1°（含 1° 雜訊）', () => {
    fc.assert(
      fc.property(unitQuat, fc.double({ min: -180, max: 180, noNaN: true }), (qSH, heading) => {
        const { qWS0, qWS1 } = simulate(qSH, heading, 30, 0.5);
        const r = solveMounting(qWS0, qWS1);
        if (!r.ok) return false;
        // 還原的頭部軸與真實頭部軸比較
        for (const axis of [X, Y, Z]) {
          const truth = rotateVec(qSH, axis);
          const got = rotateVec(r.qSH, axis);
          if (angleBetween3(truth, got) * DEG > 1) return false;
        }
        return true;
      }),
      { numRuns: 200 },
    );
  });

  it('校正後低頭量到正確的屈曲角', () => {
    const qSH = normalize([0.3, -0.5, 0.7, 0.4]);
    const { qWS0, qWS1 } = simulate(qSH, 40, 30);
    const r = solveMounting(qWS0, qWS1);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const neutralWH = applyMount(qWS0, r.qSH);
    const qWH = applyMount(mul(mul(neutralWH, quatFromAngles(-35, 0, 0)), conj(r.qSH)), r.qSH);
    close(clinicalAngles(tare(neutralWH, qWH)).rotation, -35, 1e-6);
  });

  it('點頭太小時拒絕', () => {
    const { qWS0, qWS1 } = simulate(IDENTITY, 0, 10);
    const r = solveMounting(qWS0, qWS1);
    expect(r).toMatchObject({ ok: false, reason: 'nod-too-small' });
  });

  it('旋轉軸不水平（其實是在轉頭）時拒絕', () => {
    const qWS0 = IDENTITY;
    const qWS1 = quatFromAngles(30, 0, 0);
    const r = solveMounting(qWS0, qWS1);
    expect(r).toMatchObject({ ok: false, reason: 'axis-not-horizontal' });
  });

  it('預設裝戴方向：元件面朝後、+Y 朝上', () => {
    // 感測器 z 軸（元件面法向量）在頭部座標應指向後方 −x
    const zInHead = rotateVec(conj(PRESET_BACK_OF_HEAD), Z);
    expect(angleBetween3(zInHead, [-1, 0, 0]) * DEG).toBeLessThan(1e-6);
    const yInHead = rotateVec(conj(PRESET_BACK_OF_HEAD), Y);
    expect(angleBetween3(yInHead, Z) * DEG).toBeLessThan(1e-6);
  });

  it('轉頭軸偏離：繞 z 轉為 0°，繞歪掉的軸則偏大', () => {
    close(turnAxisDeviationDeg(IDENTITY, quatFromAngles(40, 0, 0)), 0, 1e-6);
    expect(turnAxisDeviationDeg(IDENTITY, fromAxisAngle([0, 1, 1], 0.6))).toBeGreaterThan(40);
  });
});

describe('靜止視窗平均', () => {
  it('穩定時回傳平均，晃動時回傳 null', () => {
    const still = Array.from({ length: 80 }, (_, i) => ({ t: i * 20, q: quatFromAngles(0.2 * Math.sin(i), 0, 0) }));
    expect(stillAverage(still, 1500, 2)).not.toBeNull();
    const moving = Array.from({ length: 80 }, (_, i) => ({ t: i * 20, q: quatFromAngles(i * 0.5, 0, 0) }));
    expect(stillAverage(moving, 1500, 2)).toBeNull();
  });

  it('時間不夠長時回傳 null', () => {
    const short = Array.from({ length: 20 }, (_, i) => ({ t: i * 20, q: IDENTITY }));
    expect(stillAverage(short, 1500, 2)).toBeNull();
  });
});

describe('鏡頭轉換矩陣', () => {
  /** 產生 MediaPipe 風格的 column-major 4×4 矩陣（平移單位公分） */
  const faceMatrix = (qCF: Quat, layout: 'column' | 'row' = 'column'): number[] => {
    const m = toMatrix3(qCF);
    const t = [1.5, -2, -45];
    const out = new Array(16).fill(0);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) out[layout === 'column' ? c * 4 + r : r * 4 + c] = m[r][c];
    for (let r = 0; r < 3; r++) out[layout === 'column' ? 12 + r : r * 4 + 3] = t[r];
    out[15] = 1;
    return out;
  };

  it('自動判斷 column-major 與 row-major', () => {
    const q = fromAxisAngle([0.2, 1, 0.1], 0.4);
    expect(matrixDataToMat3(faceMatrix(q, 'column')).layout).toBe('column');
    expect(matrixDataToMat3(faceMatrix(q, 'row')).layout).toBe('row');
    expect(angleBetween(fromMatrix3(matrixDataToMat3(faceMatrix(q, 'row')).rot), q)).toBeLessThan(1e-9);
  });

  it('正對鏡頭時頭部姿態為單位', () => {
    expect(angleBetween(cameraMatrixToHeadQuat(faceMatrix(IDENTITY)), IDENTITY)).toBeLessThan(1e-9);
  });

  it('臉繞鏡頭 +Y 轉（鼻尖往影像右邊＝受測者左邊）→ 左轉為正', () => {
    const a = clinicalAngles(cameraMatrixToHeadQuat(faceMatrix(fromAxisAngle(Y, 0.5))));
    close(a.rotation, 0.5 * DEG, 1e-6);
  });

  it('臉繞鏡頭 +X 轉（鼻尖往下）→ 屈曲為正', () => {
    const a = clinicalAngles(cameraMatrixToHeadQuat(faceMatrix(fromAxisAngle(X, 0.4))));
    close(a.flexion, 0.4 * DEG, 1e-6);
  });

  it('臉繞鏡頭 +Z 轉（頭頂往影像左邊＝受測者右邊）→ 右側彎為正', () => {
    const a = clinicalAngles(cameraMatrixToHeadQuat(faceMatrix(fromAxisAngle(Z, 0.3))));
    close(a.lateral, 0.3 * DEG, 1e-6);
  });
});
