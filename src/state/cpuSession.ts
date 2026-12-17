import type { CpuExecutionRecord, CpuPhase, CpuState } from '../model/types';

export interface CpuSessionData {
  designKey: string;
  state: CpuState;
  history: CpuExecutionRecord[];
  lastRecord?: CpuExecutionRecord;
  selectedPhase: CpuPhase;
}

let session: CpuSessionData | undefined;

export function getCpuSession(designKey: string): CpuSessionData | undefined {
  if (!session || session.designKey !== designKey) return undefined;
  return session;
}

export function setCpuSession(data: CpuSessionData): void {
  session = data;
}

export function clearCpuSession(): void {
  session = undefined;
}
