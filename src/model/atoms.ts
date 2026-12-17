import type { AtomDraft, AtomDef } from './types';

export const SHELL_CAPACITIES = [2, 8, 8, 2] as const;
export const MAX_PROTONS = 20;
export const MAX_NEUTRONS = 30;
export const MAX_ELECTRONS = 20;

export interface ElementInfo {
  number: number;
  symbol: string;
  name: string;
}

export const ELEMENTS: ElementInfo[] = [
  { number: 1, symbol: 'H', name: 'Hydrogen' },
  { number: 2, symbol: 'He', name: 'Helium' },
  { number: 3, symbol: 'Li', name: 'Lithium' },
  { number: 4, symbol: 'Be', name: 'Beryllium' },
  { number: 5, symbol: 'B', name: 'Boron' },
  { number: 6, symbol: 'C', name: 'Carbon' },
  { number: 7, symbol: 'N', name: 'Nitrogen' },
  { number: 8, symbol: 'O', name: 'Oxygen' },
  { number: 9, symbol: 'F', name: 'Fluorine' },
  { number: 10, symbol: 'Ne', name: 'Neon' },
  { number: 11, symbol: 'Na', name: 'Sodium' },
  { number: 12, symbol: 'Mg', name: 'Magnesium' },
  { number: 13, symbol: 'Al', name: 'Aluminium' },
  { number: 14, symbol: 'Si', name: 'Silicon' },
  { number: 15, symbol: 'P', name: 'Phosphorus' },
  { number: 16, symbol: 'S', name: 'Sulfur' },
  { number: 17, symbol: 'Cl', name: 'Chlorine' },
  { number: 18, symbol: 'Ar', name: 'Argon' },
  { number: 19, symbol: 'K', name: 'Potassium' },
  { number: 20, symbol: 'Ca', name: 'Calcium' }
];

export interface AtomDerived {
  element: ElementInfo;
  massNumber: number;
  charge: number;
  shells: number[];
  valenceElectrons: number;
  isIon: boolean;
  ionLabel: string;
  isotopeLabel: string;
  neutral: boolean;
}

export function fillShells(electrons: number): number[] {
  let remaining = Math.max(0, Math.min(MAX_ELECTRONS, Math.round(electrons)));
  const shells: number[] = [];
  for (const capacity of SHELL_CAPACITIES) {
    const count = Math.min(capacity, remaining);
    shells.push(count);
    remaining -= count;
  }
  while (shells.length > 1 && (shells[shells.length - 1] ?? 0) === 0) shells.pop();
  return shells;
}

export function valenceFromShells(shells: number[]): number {
  for (let i = shells.length - 1; i >= 0; i -= 1) {
    if ((shells[i] ?? 0) > 0) return shells[i] ?? 0;
  }
  return 0;
}

export function elementForProtons(protons: number): ElementInfo {
  const clamped = Math.max(1, Math.min(MAX_PROTONS, Math.round(protons)));
  return ELEMENTS[clamped - 1] ?? { number: 1, symbol: 'H', name: 'Hydrogen' };
}

export function deriveAtom(protons: number, neutrons: number, electrons: number): AtomDerived {
  const element = elementForProtons(protons);
  const massNumber = Math.max(0, Math.round(protons)) + Math.max(0, Math.round(neutrons));
  const charge = Math.round(protons) - Math.round(electrons);
  const shells = fillShells(electrons);
  const valenceElectrons = valenceFromShells(shells);
  const isIon = charge !== 0;
  const ionLabel = charge === 0 ? 'neutral' : charge > 0 ? `+${charge} cation` : `${Math.abs(charge)}− anion`;
  const isotopeLabel = `${element.symbol}-${massNumber}`;
  return {
    element,
    massNumber,
    charge,
    shells,
    valenceElectrons,
    isIon,
    ionLabel,
    isotopeLabel,
    neutral: charge === 0
  };
}

export function createSiliconDraft(): AtomDraft {
  return {
    name: 'My silicon',
    protons: 14,
    neutrons: 14,
    electrons: 13
  };
}

export function createPresetDraft(preset: 'silicon' | 'phosphorus' | 'boron'): AtomDraft {
  switch (preset) {
    case 'silicon':
      return { name: 'Silicon atom', protons: 14, neutrons: 14, electrons: 14 };
    case 'phosphorus':
      return { name: 'Phosphorus atom', protons: 15, neutrons: 16, electrons: 15 };
    case 'boron':
      return { name: 'Boron atom', protons: 5, neutrons: 6, electrons: 5 };
  }
}

export function clampAtom(draft: AtomDraft): AtomDraft {
  return {
    ...draft,
    protons: Math.max(1, Math.min(MAX_PROTONS, Math.round(draft.protons))),
    neutrons: Math.max(0, Math.min(MAX_NEUTRONS, Math.round(draft.neutrons))),
    electrons: Math.max(0, Math.min(MAX_ELECTRONS, Math.round(draft.electrons)))
  };
}

export function neutralAtomFor(elementNumber: number, name?: string): AtomDraft {
  const protons = Math.max(1, Math.min(MAX_PROTONS, Math.round(elementNumber)));
  const element = elementForProtons(protons);
  const neutrons = Math.max(0, Math.round(protons * 1.0));
  return {
    name: name ?? `${element.name} atom`,
    protons,
    neutrons,
    electrons: protons
  };
}

export function describeAtom(draft: AtomDraft): string {
  const d = deriveAtom(draft.protons, draft.neutrons, draft.electrons);
  return `${d.element.name}-${d.massNumber} · ${d.shells.join('/')} electrons · charge ${d.charge > 0 ? '+' : ''}${d.charge}`;
}

export function atomFromDefinition(def: AtomDef): AtomDraft {
  return {
    name: def.name,
    protons: def.protons,
    neutrons: def.neutrons,
    electrons: def.electrons,
    savedId: def.id,
    savedRevision: def.revision
  };
}
