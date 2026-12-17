import type { BaseDef, RevisionSnapshot } from './types';
import { baseSnapshot, uid } from './util';

export interface RevisionMeta {
  name: string;
  description: string;
  verified: boolean;
  id?: string;
  note?: string;
}

/**
 * Create the next immutable revision of an artifact. The previous current
 * revision is copied into history before the new revision is written.
 */
export function saveRevision<T extends BaseDef>(
  existing: T | undefined,
  fields: Omit<T, keyof BaseDef>,
  meta: RevisionMeta
): T {
  const now = Date.now();
  const history: RevisionSnapshot[] = existing ? [...existing.history.map((h) => ({ ...h }))] : [];
  if (existing) {
    history.push({
      revision: existing.revision,
      savedAt: existing.updatedAt,
      note: 'Superseded version',
      data: baseSnapshot(existing)
    });
  }
  const base: BaseDef = {
    id: existing?.id ?? meta.id ?? uid('def'),
    name: meta.name,
    revision: existing ? existing.revision + 1 : 1,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    description: meta.description,
    verified: meta.verified,
    history
  };
  return { ...base, ...fields } as T;
}

export function snapshotCurrent<T extends BaseDef>(def: T, note = 'Current version'): RevisionSnapshot {
  return {
    revision: def.revision,
    savedAt: def.updatedAt,
    note,
    data: baseSnapshot(def)
  };
}

export function allVersions<T extends BaseDef>(def: T): Array<{ revision: number; savedAt: number; note: string; data: unknown }> {
  return [...def.history, snapshotCurrent(def)];
}

export function cloneAsNewArtifact<T extends BaseDef>(def: T, name?: string): T {
  const now = Date.now();
  const base: BaseDef = {
    id: uid('def'),
    name: name ?? `${def.name} copy`,
    revision: 1,
    createdAt: now,
    updatedAt: now,
    description: def.description,
    verified: def.verified,
    history: []
  };
  const {
    history: _history,
    id: _id,
    name: _name,
    revision: _revision,
    createdAt: _createdAt,
    updatedAt: _updatedAt,
    description: _description,
    verified: _verified,
    ...content
  } = def;
  void _history;
  return { ...base, ...content } as unknown as T;
}

export function renameRevision<T extends BaseDef>(def: T, name: string): T {
  const {
    history: _history,
    id: _id,
    name: _name,
    revision: _revision,
    createdAt: _createdAt,
    updatedAt: _updatedAt,
    description: _description,
    verified: _verified,
    ...content
  } = def;
  void _history;
  return saveRevision(def, content as Omit<T, keyof BaseDef>, {
    name,
    description: def.description,
    verified: def.verified,
    id: def.id,
    note: 'Rename'
  });
}
