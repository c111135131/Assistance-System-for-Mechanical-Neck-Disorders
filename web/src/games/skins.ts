import type { GameId, SkinTier } from '../data/types';

interface Skin {
  name: string;
  color: number;
  accent: number;
}

export const SKIN_TIERS = [1, 3, 7] as const;

export const SKINS: Record<GameId, Record<SkinTier, Skin>> = {
  romCatch: {
    0: { name: '原始星星', color: 0xffd278, accent: 0xffa52c },
    1: { name: '琥珀星', color: 0xffb44a, accent: 0xe77520 },
    3: { name: '薄荷星', color: 0x9bf8c9, accent: 0x39b886 },
    7: { name: '極光星', color: 0xc4aaff, accent: 0x7653e0 },
  },
  butterfly: {
    0: { name: '原始蝴蝶', color: 0xffa4cd, accent: 0xfd73ba },
    1: { name: '杏桃翼', color: 0xffc29c, accent: 0xea8462 },
    3: { name: '鼠尾草翼', color: 0xb9dcb1, accent: 0x559753 },
    7: { name: '月光翼', color: 0xc7ddff, accent: 0x738df2 },
  },
  relocation: {
    0: { name: '原始寶箱', color: 0x78462d, accent: 0xc89951 },
    1: { name: '黃銅寶箱', color: 0xc28c5b, accent: 0xffdb90 },
    3: { name: '翡翠寶箱', color: 0x378c73, accent: 0x98f2bd },
    7: { name: '星晶寶箱', color: 0x697cd6, accent: 0xdfbaff },
  },
  chinTuck: {
    0: { name: '原始能量球', color: 0x72e9b8, accent: 0x7dffd1 },
    1: { name: '海玻璃能量球', color: 0x84edee, accent: 0x91fff4 },
    3: { name: '琥珀能量球', color: 0xffca78, accent: 0xffe2a2 },
    7: { name: '極光能量球', color: 0xa6a1ff, accent: 0xedb6ff },
  },
};

export function availableSkin(tier: SkinTier | undefined, days: number): SkinTier {
  return tier !== undefined && (tier === 0 || (SKIN_TIERS.includes(tier) && tier <= days)) ? tier : 0;
}

export const skinCssColor = (color: number) => `#${color.toString(16).padStart(6, '0')}`;
