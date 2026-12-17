// IMU 頭帶（Web Bluetooth）。只支援 Chrome、Edge 與 Android Chrome；iOS 與 Firefox 不支援。
import { normalize } from '../../core/math/quat';
import { Emitter, type HeadPoseSource, type PoseSample, type SourceStatus } from '../../core/pose/types';
import {
  CONTROL_CHAR_UUID,
  DEVICE_NAME_PREFIX,
  INFO_CHAR_UUID,
  LossCounter,
  POSE_CHAR_UUID,
  SERVICE_UUID,
  commands,
  parseInfo,
  parsePosePacket,
  type DeviceInfo,
} from './protocol';

const RECONNECT_DELAYS_MS = [500, 1000, 2000, 4000, 8000];

export async function bluetoothAvailability(): Promise<{ ok: boolean; reason?: string }> {
  if (!('bluetooth' in navigator)) {
    return { ok: false, reason: '這個瀏覽器不支援 Web Bluetooth，請改用電腦版 Chrome／Edge 或 Android Chrome' };
  }
  if (!window.isSecureContext) return { ok: false, reason: '網頁必須在 https 或 localhost 下開啟' };
  try {
    const available = await navigator.bluetooth.getAvailability();
    return available ? { ok: true } : { ok: false, reason: '找不到藍牙介面卡，或藍牙沒有開啟' };
  } catch {
    return { ok: true };
  }
}

export class BleHeadbandSource implements HeadPoseSource {
  readonly kind = 'ble' as const;
  readonly caps = { gravityReferenced: true, needsMountCalibration: true, vibration: true, nominalHz: 50 };

  device: BluetoothDevice | null = null;
  info: DeviceInfo | null = null;
  battery: number | undefined;

  private samples = new Emitter<PoseSample>();
  private status = new Emitter<SourceStatus>();
  private pose: BluetoothRemoteGATTCharacteristic | null = null;
  private control: BluetoothRemoteGATTCharacteristic | null = null;
  private userDisconnect = false;
  private loss = new LossCounter();
  private hzWindow: number[] = [];
  private statsTimer: ReturnType<typeof setInterval> | null = null;
  private writeQueue: Promise<void> = Promise.resolve();
  private imuFault = false;
  private lastPacket = -Infinity;
  private waiting = true;
  private waitingSince = 0;
  constructor(private prepare?: (src: BleHeadbandSource) => Promise<void>) {}


  get label(): string {
    return this.device?.name ? `IMU 頭帶（${this.device.name}）` : 'IMU 頭帶（藍牙）';
  }

  async connect(): Promise<void> {
    this.userDisconnect = false;
    if (!this.device) {
      this.status.emit({ state: 'connecting', detail: '請在跳出的視窗選擇 NeckBand 頭帶' });
      try {
        this.device = await navigator.bluetooth.requestDevice({
          filters: [{ namePrefix: DEVICE_NAME_PREFIX }],
          optionalServices: [SERVICE_UUID, 'battery_service'],
        });
      } catch (e) {
        const msg = (e as Error).name === 'NotFoundError' ? '沒有選擇頭帶' : `藍牙錯誤：${(e as Error).message}`;
        this.status.emit({ state: 'error', detail: msg });
        throw new Error(msg);
      }
      this.device.addEventListener('gattserverdisconnected', this.onDisconnected);
    }
    try {
      await this.connectGatt();
    } catch (error) {
      await this.disconnect();
      this.status.emit({state:'error',detail:'頭帶連線失敗，請確認電源、韌體及藍牙後重試。'});
      throw error;
    }
  }

  async disconnect(): Promise<void> {
    this.userDisconnect = true;
    this.pose?.removeEventListener('characteristicvaluechanged',this.onPose);
    this.device?.removeEventListener('gattserverdisconnected',this.onDisconnected);
    if (this.statsTimer) clearInterval(this.statsTimer);
    this.statsTimer = null;
    if (this.device?.gatt?.connected) {
      try {
        await this.write(commands.stream(false));
      } catch {
        // 斷線中
      }
      this.device.gatt.disconnect();
    }
    this.pose=null;this.control=null;this.device=null;
    this.status.emit({ state: 'idle' });
  }

  onSample(cb: (s: PoseSample) => void): () => void {
    return this.samples.on(cb);
  }

  onStatus(cb: (s: SourceStatus) => void): () => void {
    return this.status.on(cb);
  }

  vibrate(pattern: 1 | 2 | 3, ms = 0): Promise<void> {
    return this.write(commands.vibrate(pattern, ms));
  }

  setRate(hz: 25 | 50 | 100): Promise<void> {
    this.loss.reset();
    return this.write(commands.setRate(hz));
  }

  identify(): Promise<void> {
    return this.write(commands.identify());
  }

  saveCalibration(): Promise<void> {
    return this.write(commands.saveCalibration());
  }

  /** 寫入要排隊，同時兩個 GATT 操作會丟出 "operation already in progress" */
  private write(bytes: Uint8Array): Promise<void> {
    const run = async () => {
      if (!this.control) throw new Error('頭帶尚未連線');
      await this.control.writeValueWithResponse(bytes as BufferSource);
    };
    const p = this.writeQueue.then(run, run);
    this.writeQueue = p.catch(() => undefined);
    return p;
  }

  private async connectGatt(): Promise<void> {
    const device = this.device!;
    this.status.emit({ state: 'connecting', detail: `正在連線 ${device.name ?? ''}…` });
    const server = await device.gatt!.connect();
    const service = await server.getPrimaryService(SERVICE_UUID);
    this.pose = await service.getCharacteristic(POSE_CHAR_UUID);
    this.control = await service.getCharacteristic(CONTROL_CHAR_UUID);
    try {
      this.info = parseInfo(await (await service.getCharacteristic(INFO_CHAR_UUID)).readValue());
    } catch {
      this.info = null;
    }
    if (this.info && this.info.proto !== 1) throw new Error('頭帶韌體協定不相容，請確認韌體版本。');
    await this.setupBattery(server);
    if(this.prepare){
      await this.prepare(this);
      this.prepare=undefined;
    }
    if(this.userDisconnect||!server.connected)throw new Error('頭帶已中斷連線');
    this.waiting=true;
    this.waitingSince=performance.now();
    this.imuFault=false;
    this.lastPacket=-Infinity;
    this.loss.reset();
    this.hzWindow=[];
    this.status.emit({state:'connecting',detail:'等待頭帶傳送有效姿態…'});
    this.pose.addEventListener('characteristicvaluechanged', this.onPose);
    await this.pose.startNotifications();
    await this.write(commands.stream(true));
    this.statsTimer ??= setInterval(() => this.emitStats(), 1000);

  }

  private async setupBattery(server: BluetoothRemoteGATTServer): Promise<void> {
    try {
      const svc = await server.getPrimaryService('battery_service');
      const ch = await svc.getCharacteristic('battery_level');
      this.battery = (await ch.readValue()).getUint8(0);
      ch.addEventListener('characteristicvaluechanged', (e) => {
        const v = (e.target as BluetoothRemoteGATTCharacteristic).value;
        if (v) this.battery = v.getUint8(0);
      });
      await ch.startNotifications();
    } catch {
      this.battery = undefined;
    }
  }

  private onPose = (e: Event) => {
    const value = (e.target as BluetoothRemoteGATTCharacteristic).value;
    if (!value) return;
    const tLocal = performance.now();
    let p;
    try {
      // 立刻解析：瀏覽器可能重用同一個緩衝區
      p = parsePosePacket(value);
    } catch {
      return;
    }
    this.loss.push(p.seq);
    this.hzWindow.push(tLocal);
    // IMU 故障時韌體仍每 200 ms 送一筆（帶上次的姿態），只用來區分「感測器故障」與「斷線」，不拿來算角度
    if (p.imuError) {
      if (!this.imuFault) {
        this.imuFault = true;
        this.status.emit({ state: 'error', detail: '頭帶的感測器異常，請關掉頭帶開關再重新開機' });
      }
      return;
    }
    if (Math.abs(Math.hypot(...p.q)-1)>.02) return;
    const first=this.waiting||this.imuFault;
    this.lastPacket=tLocal;
    this.waiting=false;
    this.imuFault=false;
    // Q14 解碼後長度不是剛好 1，先正規化再交給後面的計算
    this.samples.emit({ tDevice: p.tMs, tLocal, q: normalize(p.q), quality: p.accuracy / 3, seq: p.seq });
    if(first)this.status.emit({state:"streaming",battery:this.battery});
  };

  private emitStats(): void {
    if (this.imuFault) return;
    const now = performance.now();
    if(this.waiting && now-this.waitingSince>5000){
      this.status.emit({state:'error',detail:'未收到有效姿態，請確認感測器、韌體與電源後重新連線。'});
    }
    if(now-this.lastPacket>500)return;
    this.hzWindow = this.hzWindow.filter((t) => t > now - 1000);
    this.status.emit({ state: 'streaming', hz: this.hzWindow.length, lossPct: this.loss.lossPct(), battery: this.battery });
  }

  private onDisconnected = async () => {
    this.pose = null;
    this.control = null;
    if (this.statsTimer) clearInterval(this.statsTimer);
    this.statsTimer = null;
    if (this.userDisconnect) return;
    for (const delay of RECONNECT_DELAYS_MS) {
      this.status.emit({ state: 'connecting', detail: `頭帶斷線，${delay / 1000} 秒後重新連線…` });
      await new Promise((r) => setTimeout(r, delay));
      if (this.userDisconnect) return;
      try {
        await this.connectGatt();
        return;
      } catch {
        // 繼續重試
      }
    }
    this.status.emit({ state: 'error', detail: '頭帶斷線且重連失敗：請確認電源與距離，再按「連線」' });
  };
}
