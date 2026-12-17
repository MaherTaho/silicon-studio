import { findComponent } from './catalog';
import { CPU_ALL_ROUTES, createCpuState, runCpu, type CpuStepConfig } from './cpu';
import { estimateCpuEnergy } from './energy';
import type {
  CpuComponentDef,
  CpuRunResult,
  CpuSlotId,
  EnergyReport,
  ProjectData
} from './types';

export function resolveCpuComponents(project: ProjectData): Record<CpuSlotId, CpuComponentDef> | undefined {
  const slots: CpuSlotId[] = ['alu', 'accumulator', 'pc', 'decoder', 'control', 'rom', 'ram'];
  const result = {} as Record<CpuSlotId, CpuComponentDef>;
  for (const slot of slots) {
    const component = findComponent(project, project.cpu.slots[slot]);
    if (!component) return undefined;
    result[slot] = component;
  }
  return result;
}

export function cpuStepConfig(project: ProjectData): CpuStepConfig {
  const components = resolveCpuComponents(project);
  return {
    routing: project.cpu.routing,
    alu: components?.alu.operations
  };
}

export function currentProgramBytes(project: ProjectData): number[] {
  return project.program.loaded?.bytes ?? [];
}

export function currentCpuRun(project: ProjectData, maxSteps = 512): CpuRunResult {
  const bytes = currentProgramBytes(project);
  return runCpu(bytes, cpuStepConfig(project), maxSteps);
}

export function currentCpuReport(project: ProjectData): EnergyReport | undefined {
  const components = resolveCpuComponents(project);
  if (!components) return undefined;
  return estimateCpuEnergy({
    program: currentProgramBytes(project),
    routing: project.cpu.routing,
    components,
    conditions: project.energy.conditions
  });
}

export function cpuDesignSummary(project: ProjectData): string {
  const components = resolveCpuComponents(project);
  if (!components) return 'CPU components unresolved';
  return `ALU: ${components.alu.name} rev ${components.alu.revision}; ACC: ${components.accumulator.name} rev ${components.accumulator.revision}; PC: ${components.pc.name} rev ${components.pc.revision}; wiring: ${project.cpu.mode}`;
}

export function cpuDesignFingerprint(project: ProjectData): string {
  const refs = Object.entries(project.cpu.slots)
    .map(([slot, ref]) => `${slot}:${ref.id}@${ref.revision}`)
    .join('|');
  return `${project.cpu.mode}|${refs}|${currentProgramBytes(project).join(',')}`;
}

export function freshCpuState() {
  return createCpuState();
}

export function fullReferenceRouting() {
  return { ...CPU_ALL_ROUTES };
}
