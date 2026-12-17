import {persistBand,prepareBand} from './bandSync';
// 目前使用的姿態來源（頭帶、鏡頭、模擬）。實際資料流在 poseHub，這裡只管「選哪一個」與連線狀態給 UI。
import { create } from 'zustand';
import { poseHub, type MountState } from '../core/pose/PoseHub';
import type { HeadPoseSource, SourceKind, SourceStatus } from '../core/pose/types';
import { BleHeadbandSource } from '../devices/ble/BleHeadbandSource';
import { CameraHeadPoseSource } from '../devices/camera/CameraHeadPoseSource';
import { MockSource } from '../devices/mock/MockSource';
import { ReplaySource } from '../devices/replay/ReplaySource';
import { VirtualHeadbandSource } from '../devices/virtual/VirtualHeadbandSource';
import { useSettings } from './settings';

interface DeviceStore {
  kind: SourceKind | null;
  source: HeadPoseSource | null;
  status: SourceStatus;
  mountState: MountState;
  /** 選擇來源並連線（必須在使用者點擊後呼叫）。virtual：模擬來源改用虛擬頭帶 */
  choose(kind: SourceKind, opts?: { replayUrl?: string; virtual?: boolean }): Promise<void>;
  disconnect(): Promise<void>;
  refreshMount(): void;
}

export const useDevice = create<DeviceStore>((set, get) => {
  poseHub.onStatus((status) => {
    const previous=get().status.state;
    set({ status: { ...status },mountState:poseHub.mountState });
    if(status.state==='streaming'&&previous==='connecting')persistBand();
  });
  poseHub.setRotationScale(useSettings.getState().headbandRotationScale);
  useSettings.subscribe((s) => poseHub.setRotationScale(s.headbandRotationScale));
  return {
    kind: null,
    source: null,
    status: { state: 'idle' },
    mountState: poseHub.mountState,
    async choose(kind, opts) {
      const cur = get();
      // 手動搜尋允許改選另一個頭帶，自動重連由 BLE 來源負責。
      let src: HeadPoseSource;
      const sameVariant = kind !== 'mock' || cur.source instanceof VirtualHeadbandSource === !!opts?.virtual;
      if (cur.kind === kind && cur.source && kind !== 'camera' && kind !== 'ble' && sameVariant) src = cur.source;
      else if (kind === 'ble') src = new BleHeadbandSource(prepareBand);
      else if (kind === 'camera') src = new CameraHeadPoseSource(useSettings.getState().cameraDeviceId);
      else if (kind === 'replay') src = await ReplaySource.fromUrl(opts?.replayUrl ?? '/traces/demo.json', true);
      else if (opts?.virtual) src = new VirtualHeadbandSource();
      else src = new MockSource();
      await poseHub.setSource(src);
      set({ kind, source: src, mountState: poseHub.mountState });
      await poseHub.connect();
    },
    async disconnect() {
      await poseHub.setSource(null);
      set({kind:null,source:null,mountState:poseHub.mountState});
    },
    refreshMount() {
      persistBand();
      set({ mountState: poseHub.mountState });
    },
  };
});

/** 開發與自動化測試用：網址帶 ?source=replay&trace=/traces/x.json 時直接接重播 */
export async function applySourceFromUrl(): Promise<void> {
  const params = new URLSearchParams(window.location.search);
  if (params.get('source') === 'replay') {
    await useDevice.getState().choose('replay', { replayUrl: params.get('trace') ?? undefined });
  }
}
