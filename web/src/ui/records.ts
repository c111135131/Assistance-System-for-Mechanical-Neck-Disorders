// 把畫面上的量測結果組成要存進資料庫的紀錄（含來源資訊），以及幾個型別轉換。
import { poseHub } from '../core/pose/PoseHub';
import type { SourceKind } from '../core/pose/types';
import { BleHeadbandSource } from '../devices/ble/BleHeadbandSource';
import type { AsymmetrySummary, GameId, ImuKind, JpeSideSummary, NewScreening, RomDirectionSummary } from '../data/types';
import { gameForEmphasis } from '../games/gameInfo';
import type { RomProfile } from '../games/types';
import type { EmphasisWeights } from '../training/missions';
import type { CvaResult } from '../screening/cva/cvaGeometry';
import type { JpeResult, JpeSideResult } from '../screening/jpe/jpeScoring';
import type { JpeTrial } from '../screening/jpe/jpeMachine';
import type { NdiResult } from '../screening/ndi';
import { DEFAULT_ROM_NORMS, ROM_DIRECTIONS, type RomDirection } from '../screening/normative';
import type { RedFlagResult } from '../screening/redFlags';
import { ALGO_VERSION, SCHEMA_VERSION, type ScreeningSummary } from '../screening/report';
import type { RomTrial } from '../screening/rom/romMachine';
import type { RomResult } from '../screening/rom/romScoring';

/** 目前來源的感測器種類 */
export function currentImu(): { kind: SourceKind; imu: ImuKind; imuName: string | null } {
  const src = poseHub.source;
  const kind = src?.kind ?? 'mock';
  if (src instanceof BleHeadbandSource) {
    // 韌體還沒回報型號時，以預設的 MPU6050 版計
    const name = src.info?.imu ?? 'MPU6050';
    return { kind, imu: name.toUpperCase().includes('MPU') ? 'MPU6050' : 'BNO085', imuName: name };
  }
  if (kind === 'camera') return { kind, imu: 'camera', imuName: null };
  return { kind, imu: 'none', imuName: null };
}

export function emphasisToGames(e: EmphasisWeights): Partial<Record<GameId, number>> {
  const out: Partial<Record<GameId, number>> = {};
  for (const key of Object.keys(e) as (keyof EmphasisWeights)[]) out[gameForEmphasis(key)] = Math.round(e[key] * 100) / 100;
  return out;
}

export function gamesToEmphasis(g: Partial<Record<GameId, number>> | undefined): EmphasisWeights | undefined {
  if (!g || Object.keys(g).length === 0) return undefined;
  return { rom: g.romCatch ?? 0, relocation: g.relocation ?? 0, butterfly: g.butterfly ?? 0, chinTuck: g.chinTuck ?? 0 };
}

/** 遊戲用的本人 ROM；沒量過的方向用常模 */
export function romProfileFrom(p: Partial<Record<RomDirection, number>> | undefined): RomProfile {
  const n = DEFAULT_ROM_NORMS;
  return {
    flexion: p?.flexion ?? n.flexion,
    extension: p?.extension ?? n.extension,
    lateralLeft: p?.lateralLeft ?? n.lateral,
    lateralRight: p?.lateralRight ?? n.lateral,
    rotationLeft: p?.rotationLeft ?? n.rotation,
    rotationRight: p?.rotationRight ?? n.rotation,
  };
}

export interface ScreeningParts {
  kind: 'full' | 'postureOnly';
  redFlags?: RedFlagResult | null;
  nprs?: number | null;
  ndi?: NdiResult | null;
  rom?: { result: RomResult; trials: RomTrial[] } | null;
  jpe?: { result: JpeResult; trials: JpeTrial[] } | null;
  cva?: CvaResult | null;
}

export function buildScreeningRecord(parts: ScreeningParts, summary: ScreeningSummary, createdAt = new Date()): NewScreening {
  const { imu } = currentImu();
  return {
    schemaVersion: SCHEMA_VERSION,
    algoVersion: ALGO_VERSION,
    source: summary.source,
    imu,
    mount: summary.mount,
    createdAt: createdAt.toISOString(),
    kind: parts.kind,
    redFlags: parts.redFlags ? { answers: parts.redFlags.answers, positive: parts.redFlags.positive } : null,
    nprs: parts.nprs ?? null,
    ndi: parts.ndi ? { answers: parts.ndi.answers, valid: parts.ndi.valid, raw: parts.ndi.raw, pct: parts.ndi.pct, band: parts.ndi.band } : null,
    rom: parts.rom ? romSummary(parts.rom.result, parts.rom.trials) : null,
    romAsymmetry: parts.rom
      ? {
          ...(parts.rom.result.asymmetry.lateral ? { lateral: asym(parts.rom.result.asymmetry.lateral) } : {}),
          ...(parts.rom.result.asymmetry.rotation ? { rotation: asym(parts.rom.result.asymmetry.rotation) } : {}),
        }
      : null,
    jpe: parts.jpe ? { left: jpeSide(parts.jpe.result.left, parts.jpe.trials), right: jpeSide(parts.jpe.result.right, parts.jpe.trials) } : null,
    cva: parts.cva
      ? {
          earShoulderDeg: parts.cva.meanEarShoulderDeg ?? null,
          adjustedDeg: parts.cva.meanDeg,
          captures: parts.cva.n,
          // 臉朝影像右邊（s = +1）時鏡頭看到的是右側
          side: parts.cva.measurements[0] ? (parts.cva.measurements[0].s === 1 ? 'right' : 'left') : null,
        }
      : null,
    summary: {
      levels: summary.levels,
      emphasis: emphasisToGames(summary.emphasis),
      notes: (['ndi', 'rom', 'jpe', 'cva'] as const).flatMap((d) => summary.domains[d].notes),
    },
  };
}

function romSummary(result: RomResult, trials: RomTrial[]): Partial<Record<RomDirection, RomDirectionSummary>> {
  const out: Partial<Record<RomDirection, RomDirectionSummary>> = {};
  for (const d of ROM_DIRECTIONS) {
    const r = result.directions[d];
    if (!r) continue;
    out[d] = {
      values: r.values,
      mean: r.mean,
      max: r.max,
      pctNorm: r.pctNorm,
      inconsistent: r.inconsistent,
      skipped: r.skipped,
      trials: trials.filter((t) => t.direction === d && !t.practice).map((t) => ({ value: t.value, valid: t.valid, flags: t.flags })),
    };
  }
  return out;
}

function asym(a: NonNullable<RomResult['asymmetry']['lateral']>): AsymmetrySummary {
  return { diffDeg: a.diffDeg, pct: a.diffPct, flagged: a.flagged };
}

function jpeSide(r: JpeSideResult, trials: JpeTrial[]): JpeSideSummary {
  return {
    meanAE: r.meanAE,
    ce: r.ce,
    ve: r.ve,
    flagged: r.flagged,
    trials: trials.filter((t) => t.side === r.side).map((t) => ({ ae: t.ae, h: t.h, v: t.v, valid: t.valid })),
  };
}
