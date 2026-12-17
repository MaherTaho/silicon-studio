import type { ArtifactRef } from '../model/types';

let pendingComponent: ArtifactRef | null = null;

export function setPendingComponent(ref: ArtifactRef | null): void {
  pendingComponent = ref;
}

export function takePendingComponent(): ArtifactRef | null {
  const current = pendingComponent;
  pendingComponent = null;
  return current;
}
