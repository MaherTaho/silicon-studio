import { HEAVY_DOPING_THRESHOLD } from './constants';
import type { ArtifactRef, MaterialDraft, MaterialKind } from './types';

export const MATERIAL_KINDS: MaterialKind[] = ['pure', 'n', 'n-plus', 'p', 'p-plus'];

export function classifyMaterial(
  dopant: 'none' | 'phosphorus' | 'boron',
  concentration: number
): MaterialKind {
  if (dopant === 'none' || concentration <= 0) return 'pure';
  if (dopant === 'phosphorus') return concentration >= HEAVY_DOPING_THRESHOLD ? 'n-plus' : 'n';
  return concentration >= HEAVY_DOPING_THRESHOLD ? 'p-plus' : 'p';
}

export function materialKindLabel(kind: MaterialKind): string {
  switch (kind) {
    case 'pure':
      return 'Pure silicon';
    case 'n':
      return 'N-type';
    case 'n-plus':
      return 'N+ (heavy donor)';
    case 'p':
      return 'P-type';
    case 'p-plus':
      return 'P+ (heavy acceptor)';
  }
}

export function materialShortLabel(kind: MaterialKind): string {
  switch (kind) {
    case 'pure':
      return 'Pure Si';
    case 'n':
      return 'N-type';
    case 'n-plus':
      return 'N+';
    case 'p':
      return 'P-type';
    case 'p-plus':
      return 'P+';
  }
}

export function carrierForKind(kind: MaterialKind): {
  majority: 'electrons' | 'holes' | 'none';
  fixedIon: 'donor P+' | 'acceptor B−' | 'none';
  label: string;
} {
  if (kind === 'n' || kind === 'n-plus') {
    return { majority: 'electrons', fixedIon: 'donor P+', label: 'Electrons are the majority carriers' };
  }
  if (kind === 'p' || kind === 'p-plus') {
    return { majority: 'holes', fixedIon: 'acceptor B−', label: 'Holes are the majority carriers' };
  }
  return { majority: 'none', fixedIon: 'none', label: 'No intentional dopant carriers' };
}

export function dopantName(dopant: 'none' | 'phosphorus' | 'boron'): string {
  if (dopant === 'phosphorus') return 'Phosphorus (P)';
  if (dopant === 'boron') return 'Boron (B)';
  return 'None';
}

export function materialDescription(draft: MaterialDraft): string {
  const kind = classifyMaterial(draft.dopant, draft.concentration);
  if (kind === 'pure') {
    return 'Pure silicon held together by four covalent bonds per atom.';
  }
  if (kind === 'n' || kind === 'n-plus') {
    return `${materialShortLabel(kind)} silicon: phosphorus donates movable electrons.`;
  }
  return `${materialShortLabel(kind)} silicon: boron leaves mobile holes.`;
}

export function defaultMaterialDraft(silicon: ArtifactRef): MaterialDraft {
  return {
    name: 'Pure silicon crystal',
    sourceAtom: silicon,
    dopant: 'none',
    concentration: 0,
    field: 0,
    fieldDirection: 'right',
    crystalSize: 4
  };
}

export function heavyDopingText(concentration: number): string {
  if (concentration <= 0) return 'no dopant';
  if (concentration >= HEAVY_DOPING_THRESHOLD) return 'heavy doping → N+/P+';
  return 'light doping → N/P';
}

export function carrierCountLabel(concentration: number): string {
  if (concentration <= 0) return '0% substitution';
  return `${Math.round(concentration)}% lattice sites substituted`;
}
