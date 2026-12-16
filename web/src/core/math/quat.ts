// 四元數與三維向量工具。
// 慣例：Hamilton 四元數 [w, x, y, z]；q 把「物體座標」的向量轉到「參考座標」：v_ref = q · v · q*。

export type Quat = readonly [number, number, number, number];
export type Vec3 = readonly [number, number, number];
/** 3×3 矩陣，row-major：m[r][c] */
export type Mat3 = readonly [Vec3, Vec3, Vec3];

export const DEG = 180 / Math.PI;
export const RAD = Math.PI / 180;

export const IDENTITY: Quat = [1, 0, 0, 0];

export const X: Vec3 = [1, 0, 0];
export const Y: Vec3 = [0, 1, 0];
export const Z: Vec3 = [0, 0, 1];

// ---------- 向量 ----------

export function dot3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function cross3(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

export function scale3(a: Vec3, s: number): Vec3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}

export function add3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

export function sub3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function norm3(a: Vec3): number {
  return Math.hypot(a[0], a[1], a[2]);
}

export function normalize3(a: Vec3): Vec3 {
  const n = norm3(a);
  return n > 0 ? [a[0] / n, a[1] / n, a[2] / n] : [0, 0, 0];
}

/** 兩向量夾角（弧度），數值穩定版 */
export function angleBetween3(a: Vec3, b: Vec3): number {
  return Math.atan2(norm3(cross3(a, b)), dot3(a, b));
}

// ---------- 四元數 ----------

export function mul(a: Quat, b: Quat): Quat {
  const [aw, ax, ay, az] = a;
  const [bw, bx, by, bz] = b;
  return [
    aw * bw - ax * bx - ay * by - az * bz,
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
  ];
}

export function conj(q: Quat): Quat {
  return [q[0], -q[1], -q[2], -q[3]];
}

export function neg(q: Quat): Quat {
  return [-q[0], -q[1], -q[2], -q[3]];
}

export function dot(a: Quat, b: Quat): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
}

export function normalize(q: Quat): Quat {
  const n = Math.hypot(q[0], q[1], q[2], q[3]);
  if (n === 0) return IDENTITY;
  return [q[0] / n, q[1] / n, q[2] / n, q[3] / n];
}

/** 單位四元數的反元素就是共軛 */
export const inv = conj;

/** a⁻¹ ⊗ b：從 a 到 b 的相對旋轉（以 a 的物體座標表示） */
export function relative(a: Quat, b: Quat): Quat {
  return mul(conj(a), b);
}

export function rotateVec(q: Quat, v: Vec3): Vec3 {
  // v' = v + 2w(u×v) + 2u×(u×v)，u = (x,y,z)
  const u: Vec3 = [q[1], q[2], q[3]];
  const t = scale3(cross3(u, v), 2);
  return add3(add3(v, scale3(t, q[0])), cross3(u, t));
}

export function fromAxisAngle(axis: Vec3, rad: number): Quat {
  const a = normalize3(axis);
  const s = Math.sin(rad / 2);
  return [Math.cos(rad / 2), a[0] * s, a[1] * s, a[2] * s];
}

/** 回傳旋轉軸與角度（弧度，0–π）；角度接近 0 時軸任意 */
export function toAxisAngle(q: Quat): { axis: Vec3; angle: number } {
  const p = q[0] < 0 ? neg(q) : q;
  const s = Math.hypot(p[1], p[2], p[3]);
  const angle = 2 * Math.atan2(s, p[0]);
  if (s < 1e-12) return { axis: [1, 0, 0], angle: 0 };
  return { axis: [p[1] / s, p[2] / s, p[3] / s], angle };
}

/**
 * 兩個姿態之間的旋轉角（弧度，0–π），與四元數正負號無關。
 * 用 atan2 而不是 acos(|a·b|)：頭帶封包是 Q14 定點數，解碼後長度差約 1e-4，
 * acos 在 1 附近會把這點誤差放大成約 1° 的假轉動（靜止判定因此失敗）。
 */
export function angleBetween(a: Quat, b: Quat): number {
  const r = mul(conj(a), b);
  return 2 * Math.atan2(Math.hypot(r[1], r[2], r[3]), Math.abs(r[0]));
}

/** 讓 q 與 ref 落在同一個半球（q 與 −q 代表同一個姿態） */
export function alignHemisphere(q: Quat, ref: Quat): Quat {
  return dot(q, ref) < 0 ? neg(q) : q;
}

/** 多個相近姿態的平均：先對齊到第一筆的半球，相加後正規化 */
export function average(qs: readonly Quat[]): Quat {
  if (qs.length === 0) return IDENTITY;
  const ref = qs[0];
  let w = 0,
    x = 0,
    y = 0,
    z = 0;
  for (const q0 of qs) {
    const q = alignHemisphere(q0, ref);
    w += q[0];
    x += q[1];
    y += q[2];
    z += q[3];
  }
  return normalize([w, x, y, z]);
}

/** 旋轉矩陣 → 四元數（Shepperd 法）。容許些微縮放或不正交，結果會正規化。 */
export function fromMatrix3(m: Mat3): Quat {
  const [[m00, m01, m02], [m10, m11, m12], [m20, m21, m22]] = orthonormalize(m);
  const tr = m00 + m11 + m22;
  let q: Quat;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    q = [0.25 * s, (m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s];
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    q = [(m21 - m12) / s, 0.25 * s, (m01 + m10) / s, (m02 + m20) / s];
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    q = [(m02 - m20) / s, (m01 + m10) / s, 0.25 * s, (m12 + m21) / s];
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    q = [(m10 - m01) / s, (m02 + m20) / s, (m12 + m21) / s, 0.25 * s];
  }
  q = normalize(q);
  return q[0] < 0 ? neg(q) : q;
}

export function toMatrix3(q: Quat): Mat3 {
  const [w, x, y, z] = q;
  return [
    [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)],
    [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
    [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)],
  ];
}

/** 以三個欄向量建立矩陣：欄 0 = a，欄 1 = b，欄 2 = c */
export function fromColumns(a: Vec3, b: Vec3, c: Vec3): Mat3 {
  return [
    [a[0], b[0], c[0]],
    [a[1], b[1], c[1]],
    [a[2], b[2], c[2]],
  ];
}

export function transpose3(m: Mat3): Mat3 {
  return fromColumns(m[0], m[1], m[2]);
}

/** 欄向量 Gram–Schmidt 正交化（去掉縮放與些微歪斜） */
function orthonormalize(m: Mat3): Mat3 {
  const c0: Vec3 = [m[0][0], m[1][0], m[2][0]];
  const c1: Vec3 = [m[0][1], m[1][1], m[2][1]];
  const x = normalize3(c0);
  const y = normalize3(sub3(c1, scale3(x, dot3(c1, x))));
  const z = cross3(x, y);
  return fromColumns(x, y, z);
}
