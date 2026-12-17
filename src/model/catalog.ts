import {
  BUILTIN_ATOMS,
  BUILTIN_COMPONENTS,
  BUILTIN_MATERIALS,
  BUILTIN_TRANSISTORS
} from './builtinArtifacts';
import { BUILTIN_CIRCUITS } from './builtinCircuits';
import type {
  ArtifactRef,
  AtomDef,
  BaseDef,
  CircuitDesign,
  CircuitPart,
  CpuComponentDef,
  CpuSlotId,
  MaterialDef,
  ProjectData,
  TransistorDef
} from './types';

export function allAtoms(project: ProjectData): AtomDef[] {
  return [...BUILTIN_ATOMS, ...project.atoms];
}

export function allMaterials(project: ProjectData): MaterialDef[] {
  return [...BUILTIN_MATERIALS, ...project.materials];
}

export function allTransistors(project: ProjectData): TransistorDef[] {
  return [...BUILTIN_TRANSISTORS, ...project.transistors];
}

export function allCircuits(project: ProjectData): CircuitDesign[] {
  return [...BUILTIN_CIRCUITS, ...project.circuits];
}

export function allComponents(project: ProjectData): CpuComponentDef[] {
  return [...BUILTIN_COMPONENTS, ...project.components];
}

export function findAtom(project: ProjectData, id: string, revision?: number): AtomDef | undefined {
  const found = allAtoms(project).find((a) => a.id === id && (revision === undefined || a.revision === revision));
  if (found) return found;
  return undefined;
}

/** Resolve an exact atom revision, including superseded immutable snapshots. */
export function findAtomRevision(project: ProjectData, ref: ArtifactRef): AtomDef | undefined {
  const current = allAtoms(project).find((a) => a.id === ref.id);
  if (!current) return undefined;
  if (current.revision === ref.revision) return current;
  const snapshot = current.history.find((entry) => entry.revision === ref.revision);
  if (!snapshot || typeof snapshot.data !== 'object' || snapshot.data === null) return undefined;
  const data = snapshot.data as Omit<AtomDef, 'history'>;
  return { ...data, history: [] };
}

function revisionFromHistory<T extends BaseDef>(
  items: T[],
  id: string,
  revision: number
): T | undefined {
  const current = items.find((item) => item.id === id);
  if (!current) return undefined;
  if (current.revision === revision) return current;
  const snapshot = current.history.find((entry) => entry.revision === revision);
  if (!snapshot || typeof snapshot.data !== 'object' || snapshot.data === null) return undefined;
  return { ...(snapshot.data as T), history: [] };
}

export function findMaterial(project: ProjectData, ref: ArtifactRef): MaterialDef | undefined {
  return revisionFromHistory(allMaterials(project), ref.id, ref.revision);
}

export function findTransistor(project: ProjectData, ref: ArtifactRef): TransistorDef | undefined {
  return revisionFromHistory(allTransistors(project), ref.id, ref.revision);
}

export function findComponent(project: ProjectData, ref: ArtifactRef): CpuComponentDef | undefined {
  return revisionFromHistory(allComponents(project), ref.id, ref.revision);
}

export function findCircuit(project: ProjectData, refId: string | undefined, revision: number | undefined): CircuitDesign | undefined {
  if (!refId) return undefined;
  const circuits = allCircuits(project);
  if (revision === undefined) return circuits.find((c) => c.id === refId);
  return revisionFromHistory(circuits, refId, revision);
}

export function circuitLookupFor(project: ProjectData) {
  return (refId: string | undefined, revision: number | undefined): CircuitDesign | undefined =>
    findCircuit(project, refId, revision);
}

export function refFromAtom(atom: AtomDef): ArtifactRef {
  return {
    id: atom.id,
    revision: atom.revision,
    name: atom.name,
    origin: atom.id.startsWith('builtin-') ? 'built-in' : 'personal'
  };
}

export function refFromMaterial(material: MaterialDef): ArtifactRef {
  return {
    id: material.id,
    revision: material.revision,
    name: material.name,
    origin: material.id.startsWith('builtin-') ? 'built-in' : 'personal'
  };
}

export function refFromTransistor(transistor: TransistorDef): ArtifactRef {
  return {
    id: transistor.id,
    revision: transistor.revision,
    name: transistor.name,
    origin: transistor.id.startsWith('builtin-') ? 'built-in' : 'personal'
  };
}

export function refFromComponent(component: CpuComponentDef): ArtifactRef {
  return {
    id: component.id,
    revision: component.revision,
    name: component.name,
    origin: component.id.startsWith('builtin-') ? 'built-in' : 'personal'
  };
}

export function refFromCircuit(design: CircuitDesign): ArtifactRef {
  return {
    id: design.id,
    revision: design.revision,
    name: design.name,
    origin: design.id.startsWith('builtin-') || design.id.startsWith('builtin') ? 'built-in' : 'personal'
  };
}

export interface DependencyUse {
  family: 'material' | 'transistor' | 'circuit' | 'component' | 'cpu-slot';
  id: string;
  name: string;
  usesRevision: number;
  usesKind: string;
}

/**
 * Find every project definition or CPU slot that references an artifact ID.
 * Dependencies store exact revisions; callers can therefore show both current
 * and stale references before offering an opt-in upgrade.
 */
export function usedBy(project: ProjectData, targetId: string): DependencyUse[] {
  const uses: DependencyUse[] = [];
  for (const material of project.materials) {
    if (material.sourceAtom.id === targetId) {
      uses.push({
        family: 'material',
        id: material.id,
        name: material.name,
        usesRevision: material.sourceAtom.revision,
        usesKind: 'source atom'
      });
    }
  }
  for (const transistor of project.transistors) {
    for (const [label, ref] of [
      ['body', transistor.bodyMaterial],
      ['source', transistor.sourceMaterial],
      ['drain', transistor.drainMaterial]
    ] as const) {
      if (ref.id === targetId) {
        uses.push({
          family: 'transistor',
          id: transistor.id,
          name: transistor.name,
          usesRevision: ref.revision,
          usesKind: label
        });
      }
    }
  }
  for (const circuit of project.circuits) {
    for (const part of circuit.parts) {
      if (part.type === 'chip' && part.refId === targetId) {
        uses.push({
          family: 'circuit',
          id: circuit.id,
          name: circuit.name,
          usesRevision: part.refRevision ?? 1,
          usesKind: `instance ${part.label}`
        });
      }
    }
  }
  const slots = Object.entries(project.cpu.slots) as Array<[CpuSlotId, ArtifactRef]>;
  for (const [slot, ref] of slots) {
    if (ref.id === targetId) {
      uses.push({
        family: 'cpu-slot',
        id: slot,
        name: `CPU ${slot} slot`,
        usesRevision: ref.revision,
        usesKind: 'CPU component slot'
      });
    }
  }
  return uses;
}

export function dependencyReferencedIds(design: CircuitDesign): string[] {
  return [
    ...new Set(
      design.parts
        .filter((part): part is CircuitPart & { refId: string } => part.type === 'chip' && typeof part.refId === 'string')
        .map((part) => part.refId)
    )
  ];
}

export function circuitDependsOn(
  project: ProjectData,
  candidateId: string,
  ancestorId: string,
  seen: Set<string> = new Set()
): boolean {
  if (candidateId === ancestorId) return true;
  if (seen.has(candidateId)) return false;
  seen.add(candidateId);
  const candidate = findCircuit(project, candidateId, undefined);
  if (!candidate) return false;
  for (const part of candidate.parts) {
    if (part.type === 'chip' && part.refId) {
      if (circuitDependsOn(project, part.refId, ancestorId, seen)) return true;
    }
  }
  return false;
}

export function wouldCreateCircuitCycle(project: ProjectData, parentId: string, childId: string): boolean {
  if (parentId === childId) return true;
  return circuitDependsOn(project, childId, parentId);
}

export function builtInFamilyIds(project: ProjectData): Set<string> {
  const ids = new Set<string>();
  for (const artifact of [
    ...BUILTIN_ATOMS,
    ...BUILTIN_MATERIALS,
    ...BUILTIN_TRANSISTORS,
    ...BUILTIN_CIRCUITS,
    ...BUILTIN_COMPONENTS
  ]) {
    ids.add(artifact.id);
  }
  for (const artifact of [...project.atoms, ...project.materials, ...project.transistors, ...project.circuits, ...project.components]) {
    if (artifact.id.startsWith('builtin-')) ids.add(artifact.id);
  }
  return ids;
}

export type ArtifactFamily = 'atom' | 'material' | 'transistor' | 'circuit' | 'component';

export interface CatalogEntry {
  family: ArtifactFamily;
  artifact: BaseDef & { type: string };
  builtIn: boolean;
}

export function catalogEntries(project: ProjectData): CatalogEntry[] {
  const entries: CatalogEntry[] = [];
  const add = (family: ArtifactFamily, items: BaseDef[], builtIn: boolean) => {
    for (const artifact of items) entries.push({ family, artifact: artifact as BaseDef & { type: string }, builtIn });
  };
  add('atom', BUILTIN_ATOMS, true);
  add('atom', project.atoms, false);
  add('material', BUILTIN_MATERIALS, true);
  add('material', project.materials, false);
  add('transistor', BUILTIN_TRANSISTORS, true);
  add('transistor', project.transistors, false);
  add('circuit', BUILTIN_CIRCUITS, true);
  add('circuit', project.circuits, false);
  add('component', BUILTIN_COMPONENTS, true);
  add('component', project.components, false);
  return entries;
}
