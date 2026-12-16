// 虛擬頭帶：用鍵盤／滑鼠控制「真實」的頭部，資料經過採購前模擬的 MPU6050 誤差模型、
// 16-byte 封包與藍牙成批送達，再走和真的頭帶完全一樣的流程（裝戴校正、歸零、篩檢、遊戲）。
// 還沒買硬體前，組員可以先看到 MPU6050 等級的誤差在畫面上是什麼樣子。紀錄的來源標為「模擬」。
import { PRESET_BACK_OF_HEAD } from '../../core/math/headAngles';
import { Z, conj, fromAxisAngle, mul, normalize3, rotateVec, type Quat, type Vec3 } from '../../core/math/quat';
import { BleLink } from '../../sim/bleLink';
import { headQuat, sensorPosition, type Angles } from '../../sim/headMotion';
import { Rng } from '../../sim/rng';
import { MPU6050_SPEC, VirtualImu, type BootPose } from '../../sim/sensorModel';
import { LossCounter } from '../ble/protocol';
import { MockSource } from '../mock/MockSource';

const FUSION_HZ = 200;
const OUTPUT_HZ = 50;

export const BOOT_LABEL: Record<BootPose, string> = {
  stored: '存好的加速度計校正＋直立開機（建議）',
  flat: '平放開機（目前韌體）',
  upright: '直立開機、加速度計沒校正',
  handheld: '拿在手上開機（錯誤示範）',
};

export class VirtualHeadbandSource extends MockSource {
  readonly label = '虛擬頭帶（MPU6050 誤差模擬）';
  readonly caps = { gravityReferenced: true, needsMountCalibration: true, vibration: false, nominalHz: OUTPUT_HZ };

  boot: BootPose = 'stored';
  private rng = new Rng(Date.now());
  /** 頭帶的真實戴法：預設方向再隨機歪最多 12°，所以要做裝戴校正 */
  private readonly qSH: Quat;
  private readonly qCS: Quat;
  private imu!: VirtualImu;
  private link!: BleLink;
  private simT = 0;
  private prev: { t: number; a: Angles } | null = null;
  private pos: Vec3[] = [];
  private step = 0;
  private loss = new LossCounter();
  private arrivals: number[] = [];
  private lastStatus = 0;

  constructor() {
    super();
    const axis = normalize3([this.rng.normal(), this.rng.normal(), this.rng.normal()]);
    this.qSH = mul(PRESET_BACK_OF_HEAD, fromAxisAngle(axis, (this.rng.uniform(0, 12) * Math.PI) / 180));
    this.qCS = conj(this.qSH);
    this.reboot(this.boot);
  }

  /** 模擬「重新開機」：重新抽一顆感測器的誤差並照開機方式做零點校正 */
  reboot(boot: BootPose): void {
    this.boot = boot;
    this.imu = new VirtualImu(
      this.rng,
      { spec: MPU6050_SPEC, boot, driftDps: 0.05, gyroScale: null, fusionTauS: 1, handMotionDps: 1 },
      rotateVec(this.qSH, Z),
    );
    const now = performance.now();
    this.link = new BleLink(this.rng, { connIntervalMs: 30, lossPct: 0.5, maxPerEvent: 6, clockOffsetMs: 0, startMs: now });
    this.simT = now;
    this.prev = null;
    this.pos = [];
    this.step = 0;
    this.loss.reset();
  }

  protected emitPose(now: number): void {
    const cur: Angles = { rotation: this.rotation, flexion: this.flexion, lateral: this.lateral };
    const prev = this.prev ?? { t: now, a: cur };
    // 分頁在背景時計時器會變慢，最多補 1 秒
    if (now - this.simT > 1000) this.simT = now - 1000;
    const dt = 1000 / FUSION_HZ;
    while (this.simT + dt <= now) {
      this.simT += dt;
      const s = now > prev.t ? Math.min(1, Math.max(0, (this.simT - prev.t) / (now - prev.t))) : 1;
      const a: Angles = {
        rotation: prev.a.rotation + (cur.rotation - prev.a.rotation) * s,
        flexion: prev.a.flexion + (cur.flexion - prev.a.flexion) * s,
        lateral: prev.a.lateral + (cur.lateral - prev.a.lateral) * s,
      };
      const qWC = headQuat(a);
      this.pos.push(sensorPosition(qWC));
      if (this.pos.length > 3) this.pos.shift();
      const p = this.pos;
      const h = dt / 1000;
      const acc: Vec3 = p.length === 3 ? [0, 1, 2].map((i) => (p[2][i] - 2 * p[1][i] + p[0][i]) / (h * h)) as unknown as Vec3 : [0, 0, 0];
      const q = this.imu.update(mul(qWC, this.qCS), acc, h);
      if (++this.step % (FUSION_HZ / OUTPUT_HZ) === 0) this.link.send(this.simT, q, this.imu.accuracy, qWC);
    }
    this.prev = { t: now, a: cur };
    for (const d of this.link.deliver(now)) {
      this.loss.push(d.sample.seq ?? 0);
      this.arrivals.push(now);
      this.samples.emit(d.sample);
    }
    if (now - this.lastStatus > 1000) {
      this.lastStatus = now;
      this.arrivals = this.arrivals.filter((t) => t > now - 1000);
      this.status.emit({ state: 'streaming', hz: this.arrivals.length, lossPct: this.loss.lossPct() });
    }
  }
}
