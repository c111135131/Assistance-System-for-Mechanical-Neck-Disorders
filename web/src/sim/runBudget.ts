// 採購前的誤差預算：用虛擬頭帶跑「真正的」量測程式（PoseProcessor、兩步裝戴校正、RomTest、JpeTest），
// 再和同一時間的真實角度比較。每次模擬抽一位受試者和一顆規格範圍內的感測器；種子固定，結果可重現。
//
//   頭部動作 → 感測器（含誤差）→ 16-byte 封包 → 藍牙（成批、掉包）→ parsePosePacket → PoseProcessor → RomTest／JpeTest
//   頭部動作 ───────────────────────────────────────────────────────→ 理想 PoseProcessor → 真實角度
import { mean, windowMean } from '../core/math/filters';
import { PRESET_BACK_OF_HEAD, solveMounting, stillAverage } from '../core/math/headAngles';
import { DEG, Z, angleBetween, conj, fromAxisAngle, mul, normalize3, rotateVec, type Quat, type Vec3 } from '../core/math/quat';
import { PoseProcessor } from '../core/pose/PoseProcessor';
import type { HeadAngles } from '../core/pose/types';
import type { Effect } from '../screening/effects';
import { DEFAULT_JPE_CONFIG, JpeTest, pointingErrorDeg, type JpeSide, type JpeTrial } from '../screening/jpe/jpeMachine';
import { DEFAULT_CLINICAL_CONFIG, ROM_DIRECTIONS, type RomDirection } from '../screening/normative';
import { DEFAULT_ROM_CONFIG, RomTest, primaryAngle, type RomTrial } from '../screening/rom/romMachine';
import { BleLink, type Delivered } from './bleLink';
import {
  HeadTrajectory,
  drawSubject,
  headQuat,
  motionAxis,
  peakFor,
  romTarget,
  sensorPosition,
  slipQuat,
  type Angles,
  type Group,
  type Slip,
  type Subject,
} from './headMotion';
import { Rng } from './rng';
import { MPU6050_SPEC, VirtualImu, type BootPose, type ImuSpec } from './sensorModel';

export interface SimConfig {
  label: string;
  /** null = 理想感測器 */
  spec: ImuSpec | null;
  boot: BootPose;
  /** 校正後的零點變化（每軸 ±°/s）。假設值 */
  driftDps: number;
  /** null = 刻度誤差在規格範圍內隨機；數字 = 每軸固定這麼大（比例） */
  gyroScale: number | null;
  /** 傾斜修正時間常數（秒）。DMP 未公開，假設值 */
  fusionTauS: number;
  /** 開機拿在手上時，手的平均角速度上限（°/s）。假設值 */
  handMotionDps: number;
  outputHz: 25 | 50 | 100;
  connIntervalMs: number;
  lossPct: number;
  /** 每次動作頭帶滑動的標準差（度）。文獻未查到，假設值 */
  slipSdDeg: number;
  /** 頭帶戴歪的程度（度，隨機方向）；兩步校正會算出來 */
  mountDevDeg: number;
  /** 校正時低頭不夠「純」，同時帶的旋轉與側彎（± 度） */
  nodOffAxisDeg: number;
}

/** MPU6050 的名目情境：規格書範圍＋保守的假設值（見 00-design-budget.md） */
export const MPU6050_NOMINAL: SimConfig = {
  label: 'MPU6050 名目',
  spec: MPU6050_SPEC,
  boot: 'flat',
  driftDps: 0.05,
  gyroScale: null,
  fusionTauS: 1,
  handMotionDps: 1,
  outputHz: 50,
  connIntervalMs: 30,
  lossPct: 0.5,
  slipSdDeg: 0.5,
  mountDevDeg: 15,
  nodOffAxisDeg: 5,
};

/** 理想感測器：沒有任何感測誤差、不滑動、不掉包、低頭很純。誤差應該只剩量化與取樣 */
export const IDEAL: SimConfig = {
  ...MPU6050_NOMINAL,
  label: '理想感測器',
  spec: null,
  driftDps: 0,
  lossPct: 0,
  slipSdDeg: 0,
  nodOffAxisDeg: 0,
};

/** 採購決策門檻（模擬前就定好） */
export const GATES = {
  /** ROM 每個方向 95% 的誤差 ≤ 3° */
  romP95Deg: 3,
  /** 單次閉眼歸位誤差 95% ≤ 1.5°（切點 4.5° 的三分之一） */
  jpeP95Deg: 1.5,
  /** 照規定做卻被判無效的比例 ≤ 5% */
  invalidPct: 5,
};

export interface RomRecord {
  direction: RomDirection;
  practice: boolean;
  measured: number;
  truth: number;
  error: number;
  flags: string[];
  valid: boolean;
}

export interface JpeRecord {
  side: JpeSide;
  measured: { h: number; v: number; ae: number } | null;
  truth: { h: number; v: number; ae: number } | null;
  /** 歸位點的向量誤差（度） */
  vecError: number;
  /** 絕對誤差 AE 的差（量到 − 真實） */
  aeError: number;
  flags: string[];
  valid: boolean;
}

export interface SessionResult {
  group: Group;
  mountOk: boolean;
  mountErrorDeg: number;
  rom: RomRecord[];
  romSkipped: RomDirection[];
  jpe: JpeRecord[];
  timedOut: boolean;
  packetsSent: number;
  packetsDropped: number;
}

const FUSION_HZ = 200;
const LOG_MS = 3000;

interface LogItem {
  t: number;
  meas: HeadAngles;
  truth: HeadAngles;
}

function randomRotation(rng: Rng, maxDeg: number): Quat {
  if (maxDeg <= 0) return [1, 0, 0, 0];
  const axis = normalize3([rng.normal(), rng.normal(), rng.normal()]);
  return fromAxisAngle(axis, (rng.uniform(0, maxDeg) * Math.PI) / 180);
}

/** 一次戴上頭帶的完整過程：開機校正 → 戴上 → 兩步裝戴校正 → 測驗 */
export class Session {
  t = 0;
  readonly traj: HeadTrajectory;
  readonly proc = new PoseProcessor(true);
  readonly truth = new PoseProcessor(false);
  readonly qSHTrue: Quat;
  log: LogItem[] = [];
  onAngles: ((m: HeadAngles, tr: HeadAngles) => void) | null = null;

  private readonly dt = 1000 / FUSION_HZ;
  private readonly outEvery: number;
  private readonly imu: VirtualImu;
  private readonly link: BleLink;
  private readonly qCS: Quat;
  private step = 0;
  private actions: { at: number; fn: () => void }[] = [];
  private pos: Vec3[] = [];
  private lastSlipInc: Slip = [0, 0, 0];

  constructor(
    readonly cfg: SimConfig,
    readonly rng: Rng,
    readonly subject: Subject,
  ) {
    this.outEvery = Math.max(1, Math.round(FUSION_HZ / cfg.outputHz));
    this.traj = new HeadTrajectory(rng, subject.swayDeg);
    // 頭帶的真實戴法：預設方向（盒子平貼後腦）再隨機歪一點
    this.qSHTrue = mul(PRESET_BACK_OF_HEAD, randomRotation(rng, cfg.mountDevDeg));
    this.qCS = conj(this.qSHTrue);
    this.imu = new VirtualImu(
      rng,
      {
        spec: cfg.spec,
        boot: cfg.boot,
        driftDps: cfg.driftDps,
        gyroScale: cfg.gyroScale,
        fusionTauS: cfg.fusionTauS,
        handMotionDps: cfg.handMotionDps,
      },
      rotateVec(this.qSHTrue, Z),
    );
    this.link = new BleLink(rng, { connIntervalMs: cfg.connIntervalMs, lossPct: cfg.lossPct, maxPerEvent: 6 });
    // 和 PoseHub 一樣：還沒校正前先用預設戴法
    this.proc.mount = PRESET_BACK_OF_HEAD;
  }

  get packets(): { sent: number; dropped: number } {
    return { sent: this.link.sent, dropped: this.link.dropped };
  }

  at(tMs: number, fn: () => void): void {
    this.actions.push({ at: tMs, fn });
  }

  advanceTo(tEnd: number): void {
    while (this.t < tEnd) this.tick();
  }

  /** 跑到 done() 為真；超過 maxMs 回傳 false */
  runUntil(done: () => boolean, maxMs: number): boolean {
    const limit = this.t + maxMs;
    while (!done()) {
      if (this.t >= limit) return false;
      this.tick();
    }
    return true;
  }

  tare(): void {
    this.proc.tareNow(300);
    this.truth.tareNow(300);
  }

  /** 最後 ms 內的紀錄（含最新一筆） */
  recent(ms: number): LogItem[] {
    if (this.log.length === 0) return [];
    const from = this.log[this.log.length - 1].t - ms;
    let i = this.log.length - 1;
    while (i > 0 && this.log[i - 1].t >= from) i--;
    return this.log.slice(i);
  }

  /** 往外動作時頭帶的滑動：主要沿動作軸 */
  slipOut(axis: Vec3, tStart: number): Slip {
    const sd = this.cfg.slipSdDeg;
    const cur = this.traj.slipAt(Math.max(tStart, this.traj.busyUntil));
    const main = this.rng.normal(0, sd);
    const inc: Slip = [0, 1, 2].map((i) => axis[i] * main + (1 - axis[i]) * this.rng.normal(0, 0.3 * sd)) as unknown as Slip;
    this.lastSlipInc = inc;
    return [cur[0] + inc[0], cur[1] + inc[1], cur[2] + inc[2]];
  }

  /** 回程時頭帶彈回一部分（50–100%） */
  slipBack(tStart: number): Slip {
    const sd = this.cfg.slipSdDeg;
    const cur = this.traj.slipAt(Math.max(tStart, this.traj.busyUntil));
    const k = this.rng.uniform(0.5, 1);
    return [0, 1, 2].map((i) => cur[i] - k * this.lastSlipInc[i] + this.rng.normal(0, 0.15 * sd)) as unknown as Slip;
  }

  /** 兩步裝戴校正，照 MountWizard 的做法：正中靜止 1.5 秒 → 低頭停住 1 秒（每 200 ms 檢查一次） */
  calibrateMount(): { ok: boolean; errorDeg: number } {
    const rng = this.rng;
    let qN: Quat | null = null;
    this.advanceTo(this.t + 1600);
    for (let i = 0; !qN && i < 50; i++) {
      this.advanceTo(this.t + 200);
      qN = stillAverage(this.proc.rawSince(1600), 1500, 2);
    }
    const off = this.cfg.nodOffAxisDeg;
    const nod: Angles = { rotation: rng.symmetric(off), flexion: rng.uniform(25, 35), lateral: rng.symmetric(off) };
    const end = this.traj.moveTo(nod, this.t + rng.uniform(300, 600), 60);
    let qNod: Quat | null = null;
    while (!qNod && this.t < end + 8000) {
      this.advanceTo(this.t + 200);
      const q = stillAverage(this.proc.rawSince(1100), 1000, 2);
      if (q && qN && angleBetween(qN, q) * DEG >= 15) qNod = q;
    }
    let ok = false;
    if (qN && qNod) {
      const r = solveMounting(qN, qNod);
      if (r.ok) {
        this.proc.setMount(r.qSH);
        ok = true;
      }
    }
    const back: Angles = { rotation: rng.normal(0, 0.5), flexion: rng.normal(0, 0.5), lateral: rng.normal(0, 0.5) };
    const endBack = this.traj.moveTo(back, this.t + rng.uniform(300, 600), 60);
    this.advanceTo(endBack + 1000);
    this.tare();
    return { ok, errorDeg: angleBetween(this.proc.mount, this.qSHTrue) * DEG };
  }

  private tick(): void {
    this.t += this.dt;
    const t = this.t;
    if (this.actions.length) {
      const due = this.actions.filter((a) => a.at <= t);
      if (due.length) {
        this.actions = this.actions.filter((a) => a.at > t);
        for (const a of due) a.fn();
      }
    }
    const qWC = headQuat(this.traj.angles(t));
    const qWS = mul(mul(qWC, slipQuat(this.traj.slipAt(t))), this.qCS);
    // 線加速度：感測器位置的二階差分
    this.pos.push(sensorPosition(qWC));
    if (this.pos.length > 3) this.pos.shift();
    const dtS = this.dt / 1000;
    const p = this.pos;
    const acc: Vec3 = p.length === 3 ? [0, 1, 2].map((i) => (p[2][i] - 2 * p[1][i] + p[0][i]) / (dtS * dtS)) as unknown as Vec3 : [0, 0, 0];
    const qEst = this.imu.update(qWS, acc, dtS);
    if (++this.step % this.outEvery === 0) {
      // 韌體讀 FIFO 的時間比取樣晚一點點，millis() 有 0–2 ms 的誤差
      this.link.send(t + this.rng.uniform(0, 2), qEst, this.imu.accuracy, qWC);
    }
    for (const d of this.link.deliver(t)) this.process(d);
  }

  private process(d: Delivered): void {
    const m = this.proc.push(d.sample);
    const tr = this.truth.push({ ...d.sample, q: d.truth, quality: 1 });
    if (!m || !tr) return;
    this.log.push({ t: m.t, meas: m, truth: tr });
    if (this.log.length > 600 && this.log[0].t < m.t - LOG_MS) this.log = this.recent(LOG_MS);
    this.onAngles?.(m, tr);
  }
}

function applyEffects(sess: Session, fx: Effect[]): void {
  for (const e of fx) if (e.type === 'tare') sess.tare();
}

/** 活動度測驗：受試者照語音提示動作，記下每一次的量測值與同一段時間的真實值 */
export function runRom(sess: Session, directions: RomDirection[] = ROM_DIRECTIONS): { records: RomRecord[]; skipped: RomDirection[]; finished: boolean } {
  const { rng, subject } = sess;
  const cfg = DEFAULT_ROM_CONFIG;
  const m = new RomTest({ directions });
  const records: RomRecord[] = [];
  let neutral: Angles = sess.traj.planned(sess.t);
  let truthEnd = NaN;
  let lastTrial: RomTrial | null = null;

  const onPhase = (phase: string, dir: RomDirection | null) => {
    const now = sess.t;
    if (phase === 'instruct') {
      sess.at(now + 800, () => applyEffects(sess, m.handle({ type: 'START' })));
    } else if (phase === 'moving' && dir) {
      const start = now + rng.uniform(300, 600);
      const target = romTarget(rng, dir, subject.rom[dir] * rng.uniform(0.95, 1.02), neutral);
      sess.traj.moveTo(target, start, peakFor(subject, dir), sess.slipOut(motionAxis(dir), start));
    } else if (phase === 'return' && dir) {
      const start = now + rng.uniform(300, 600);
      const sd = subject.neutralSd;
      neutral = { rotation: rng.normal(0, sd), flexion: rng.normal(0, sd), lateral: rng.normal(0, sd) };
      sess.traj.moveTo(neutral, start, peakFor(subject, dir) * 0.8, sess.slipBack(start));
    }
  };

  sess.onAngles = (meas) => {
    const before = m.view.phase;
    const dir = m.view.direction;
    applyEffects(sess, m.handle({ type: 'sample', a: meas }));
    const v = m.view;
    if (before === 'moving' && v.phase === 'return' && dir) {
      const hold = sess.recent(cfg.endHoldMs).map((x) => ({ t: x.t, v: primaryAngle(dir, x.truth) }));
      truthEnd = windowMean(hold, cfg.peakWindowMs) ?? NaN;
    }
    if (v.lastTrial && v.lastTrial !== lastTrial) {
      lastTrial = v.lastTrial;
      const tr = v.lastTrial;
      records.push({
        direction: tr.direction,
        practice: tr.practice,
        measured: tr.value,
        truth: truthEnd,
        error: tr.value - truthEnd,
        flags: [...tr.flags],
        valid: tr.valid,
      });
    }
    if (v.phase !== before) onPhase(v.phase, v.direction ?? dir);
  };
  onPhase('instruct', m.view.direction);
  const finished = sess.runUntil(() => m.view.phase === 'done', 20 * 60_000);
  sess.onAngles = null;
  return { records, skipped: [...m.view.skipped], finished };
}

/** 閉眼歸位測驗：受試者閉眼轉頭再回到「自覺的正中」，真實誤差依受試者族群抽 */
export function runJpe(sess: Session): { records: JpeRecord[]; finished: boolean } {
  const { rng, subject } = sess;
  const m = new JpeTest();
  const records: JpeRecord[] = [];
  let look: Angles = sess.traj.planned(sess.t);
  let nTrials = 0;

  const onPhase = (phase: string, side: JpeSide | null) => {
    const now = sess.t;
    const s = side === 'right' ? -1 : 1;
    if (phase === 'instruct') {
      sess.at(now + 800, () => applyEffects(sess, m.handle({ type: 'START' })));
    } else if (phase === 'look_target') {
      // 睜眼看中心：很接近真正的正中
      look = { rotation: rng.normal(0, 0.5), flexion: rng.normal(0, 0.5), lateral: rng.normal(0, 0.5) };
      sess.traj.moveTo(look, now + rng.uniform(300, 500), 60);
    } else if (phase === 'cue_turn') {
      const start = now + rng.uniform(400, 700);
      const target = {
        rotation: look.rotation + s * rng.uniform(40, 60),
        flexion: look.flexion + rng.symmetric(3),
        lateral: look.lateral + rng.symmetric(3),
      };
      sess.traj.moveTo(target, start, rng.uniform(60, 110), sess.slipOut([0, 0, 1], start));
    } else if (phase === 'cue_return') {
      const start = now + rng.uniform(400, 700);
      const h = rng.normal(subject.jpe.ce, subject.jpe.ve);
      const v = rng.normal(0, subject.jpe.vSd);
      const target = { rotation: look.rotation + s * h, flexion: look.flexion - v, lateral: look.lateral + rng.normal(0, 1) };
      sess.traj.moveTo(target, start, rng.uniform(50, 90), sess.slipBack(start));
    }
  };

  sess.onAngles = (meas) => {
    const before = m.view.phase;
    const side = m.view.side;
    applyEffects(sess, m.handle({ type: 'sample', a: meas }));
    const v = m.view;
    if (v.trials.length > nTrials) {
      const tr: JpeTrial = v.trials[v.trials.length - 1];
      nTrials = v.trials.length;
      let truth: JpeRecord['truth'] = null;
      if (Number.isFinite(tr.ae)) {
        const win = sess.recent(DEFAULT_JPE_CONFIG.relocateHoldMs);
        const rot = mean(win.map((x) => x.truth.rotation));
        const flex = mean(win.map((x) => x.truth.flexion));
        truth = { h: tr.side === 'left' ? rot : -rot, v: -flex, ae: pointingErrorDeg(rot, flex) };
      }
      const measured = Number.isFinite(tr.ae) ? { h: tr.h, v: tr.v, ae: tr.ae } : null;
      records.push({
        side: tr.side,
        measured,
        truth,
        vecError: measured && truth ? Math.hypot(measured.h - truth.h, measured.v - truth.v) : NaN,
        aeError: measured && truth ? measured.ae - truth.ae : NaN,
        flags: [...tr.flags],
        valid: tr.valid,
      });
    }
    if (v.phase !== before) onPhase(v.phase, v.side ?? side);
  };
  onPhase('instruct', 'left');
  const finished = sess.runUntil(() => m.view.phase === 'done', 20 * 60_000);
  sess.onAngles = null;
  return { records, finished };
}

export interface RunOptions {
  rom?: RomDirection[] | false;
  jpe?: boolean;
  group?: Group;
}

export function runSession(cfg: SimConfig, seed: string, opts: RunOptions = {}): SessionResult {
  const rng = new Rng(seed);
  const group = opts.group ?? 'healthy';
  const sess = new Session(cfg, rng, drawSubject(rng, group));
  // 戴上後先坐好 3 秒，讓融合收斂
  sess.advanceTo(3000);
  const mount = sess.calibrateMount();
  let timedOut = false;
  let rom: RomRecord[] = [];
  let romSkipped: RomDirection[] = [];
  if (opts.rom !== false) {
    const r = runRom(sess, opts.rom ?? ROM_DIRECTIONS);
    rom = r.records;
    romSkipped = r.skipped;
    timedOut ||= !r.finished;
  }
  let jpe: JpeRecord[] = [];
  if (opts.jpe !== false) {
    const r = runJpe(sess);
    jpe = r.records;
    timedOut ||= !r.finished;
  }
  return {
    group,
    mountOk: mount.ok,
    mountErrorDeg: mount.errorDeg,
    rom,
    romSkipped,
    jpe,
    timedOut,
    packetsSent: sess.packets.sent,
    packetsDropped: sess.packets.dropped,
  };
}

// ---------- 統計 ----------

/** 線性內插的百分位數 */
export function percentile(values: readonly number[], p: number): number {
  const xs = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (xs.length === 0) return NaN;
  const pos = (xs.length - 1) * p;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return xs[lo] + (xs[hi] - xs[lo]) * (pos - lo);
}

export interface DirStats {
  n: number;
  /** 平均誤差（正 = 量太大） */
  bias: number;
  /** 95% 的絕對誤差在這以內 */
  p95: number;
  max: number;
}

export interface BudgetSummary {
  label: string;
  runs: number;
  rom: {
    byDir: Partial<Record<RomDirection, DirStats>>;
    worstP95: number;
    invalidPct: number;
    flags: Record<string, number>;
    skipped: number;
  } | null;
  jpe: {
    n: number;
    p95Vec: number;
    p95Ae: number;
    biasAe: number;
    invalidPct: number;
    flags: Record<string, number>;
    /** 單側平均 AE 與切點比較，量到的和真實的判定不同的比例（%） */
    sideMismatchPct: number;
    truthMeanAe: Record<Group, number>;
  } | null;
  mount: { failPct: number; meanErr: number; p95Err: number };
  timedOut: number;
  lossPct: number;
  pass: { rom: boolean | null; jpe: boolean | null; invalid: boolean };
}

function stats(errors: number[]): DirStats {
  const abs = errors.filter(Number.isFinite).map(Math.abs);
  return {
    n: abs.length,
    bias: mean(errors.filter(Number.isFinite)),
    p95: percentile(abs, 0.95),
    max: abs.length ? Math.max(...abs) : NaN,
  };
}

function countFlags(lists: string[][]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const l of lists) for (const f of l) out[f] = (out[f] ?? 0) + 1;
  return out;
}

export function summarize(label: string, results: SessionResult[]): BudgetSummary {
  const romAll = results.flatMap((r) => r.rom.filter((x) => !x.practice));
  const jpeAll = results.flatMap((r) => r.jpe);
  let rom: BudgetSummary['rom'] = null;
  if (romAll.length) {
    const byDir: Partial<Record<RomDirection, DirStats>> = {};
    for (const d of ROM_DIRECTIONS) {
      const xs = romAll.filter((x) => x.direction === d && x.valid).map((x) => x.error);
      if (xs.length) byDir[d] = stats(xs);
    }
    const invalid = romAll.filter((x) => !x.valid);
    rom = {
      byDir,
      worstP95: Math.max(...Object.values(byDir).map((s) => s!.p95)),
      invalidPct: (invalid.length / romAll.length) * 100,
      flags: countFlags(invalid.map((x) => x.flags)),
      skipped: results.reduce((a, r) => a + r.romSkipped.length, 0),
    };
  }
  let jpe: BudgetSummary['jpe'] = null;
  if (jpeAll.length) {
    const valid = jpeAll.filter((x) => x.valid && x.measured && x.truth);
    const invalid = jpeAll.filter((x) => !x.valid);
    let sides = 0;
    let mismatch = 0;
    const truthAe: Record<Group, number[]> = { healthy: [], neckPain: [] };
    for (const r of results) {
      for (const side of ['left', 'right'] as const) {
        const v = r.jpe.filter((x) => x.side === side && x.valid && x.measured && x.truth);
        if (v.length < 3) continue;
        const mAe = mean(v.map((x) => x.measured!.ae));
        const tAe = mean(v.map((x) => x.truth!.ae));
        truthAe[r.group].push(tAe);
        sides++;
        const cut = DEFAULT_CLINICAL_CONFIG.jpeCutoffDeg;
        if (mAe > cut !== tAe > cut) mismatch++;
      }
    }
    jpe = {
      n: valid.length,
      p95Vec: percentile(valid.map((x) => x.vecError), 0.95),
      p95Ae: percentile(valid.map((x) => Math.abs(x.aeError)), 0.95),
      biasAe: mean(valid.map((x) => x.aeError)),
      invalidPct: (invalid.length / jpeAll.length) * 100,
      flags: countFlags(invalid.map((x) => x.flags)),
      sideMismatchPct: sides ? (mismatch / sides) * 100 : NaN,
      truthMeanAe: { healthy: mean(truthAe.healthy), neckPain: mean(truthAe.neckPain) },
    };
  }
  const mountErr = results.map((r) => r.mountErrorDeg);
  const sent = results.reduce((a, r) => a + r.packetsSent, 0);
  const dropped = results.reduce((a, r) => a + r.packetsDropped, 0);
  return {
    label,
    runs: results.length,
    rom,
    jpe,
    mount: {
      failPct: (results.filter((r) => !r.mountOk).length / results.length) * 100,
      meanErr: mean(mountErr),
      p95Err: percentile(mountErr, 0.95),
    },
    timedOut: results.filter((r) => r.timedOut).length,
    lossPct: sent ? (dropped / sent) * 100 : 0,
    pass: {
      rom: rom ? rom.worstP95 <= GATES.romP95Deg : null,
      jpe: jpe ? jpe.p95Vec <= GATES.jpeP95Deg : null,
      invalid: (rom?.invalidPct ?? 0) <= GATES.invalidPct && (jpe?.invalidPct ?? 0) <= GATES.invalidPct,
    },
  };
}

/** 跑 runs 次（一半健康者、一半頸痛者），每次換一位受試者、一顆感測器 */
export function runBudget(cfg: SimConfig, runs: number, seed = 'budget', opts: Omit<RunOptions, 'group'> = {}): BudgetSummary {
  const results: SessionResult[] = [];
  for (let i = 0; i < runs; i++) {
    results.push(runSession(cfg, `${seed}-${i}`, { ...opts, group: i % 2 === 0 ? 'healthy' : 'neckPain' }));
  }
  return summarize(cfg.label, results);
}
