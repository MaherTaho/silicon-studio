import { BUILTIN } from './constants';
import { assemble, DEFAULT_PROGRAM_SOURCE, programIsValid } from './assembler';
import { BUILTIN_ATOMS, BUILTIN_COMPONENTS, BUILTIN_MATERIALS, BUILTIN_TRANSISTORS } from './builtinArtifacts';
import { BUILTIN_CIRCUITS } from './builtinCircuits';
import { createSiliconDraft } from './atoms';
import { defaultMaterialDraft } from './materials';
import { createNmosDraft } from './transistor';
import { refFromComponent } from './catalog';
import type {
  ArtifactRef,
  CircuitDesign,
  CircuitWorkbench,
  CpuConfig,
  CpuSlotId,
  ProjectData,
  Workbench
} from './types';
import { cloneJson, uid } from './util';

function cloneDesign(design: CircuitDesign): CircuitDesign {
  return {
    ...design,
    parts: design.parts.map((p) => ({ ...p })),
    wires: design.wires.map((w) => ({ ...w, from: { ...w.from }, to: { ...w.to } })),
    pins: { inputs: [...design.pins.inputs], outputs: [...design.pins.outputs] },
    tests: design.tests.map((row) => ({ ...row, inputs: { ...row.inputs }, outputs: { ...row.outputs } })),
    assumptions: [...design.assumptions],
    history: design.history.map((h) => ({ ...h }))
  };
}

function workbenchFromBuiltin(design: CircuitDesign): CircuitWorkbench {
  return { design: cloneDesign(design), origin: 'built-in', dirty: false };
}

export function builtInRefs(): Record<CpuSlotId, ArtifactRef> {
  const ref = (id: string): ArtifactRef => {
    const found = BUILTIN_COMPONENTS.find((c) => c.id === id);
    if (!found) throw new Error(`Missing built-in component ${id}`);
    return refFromComponent(found);
  };
  return {
    alu: ref(BUILTIN.aluReference),
    accumulator: ref(BUILTIN.register8),
    pc: ref(BUILTIN.pc4),
    decoder: ref(BUILTIN.decoder),
    control: ref(BUILTIN.control),
    rom: ref(BUILTIN.rom),
    ram: ref(BUILTIN.ram)
  };
}

export function defaultCpuConfig(): CpuConfig {
  return {
    mode: 'reference',
    routing: {
      pcToRom: true,
      romToIr: true,
      irToDecoder: true,
      controlToAcc: true,
      immToAcc: true,
      accToAlu: true,
      immToAlu: true,
      aluToAcc: true,
      irToRamAddr: true,
      accToRam: true,
      ramToAcc: true,
      controlToRamWrite: true,
      controlToPc: true,
      flagsToControl: true
    },
    slots: builtInRefs()
  };
}

export function defaultWorkbench(): Workbench {
  const silicon = BUILTIN_ATOMS[0];
  const siliconRef: ArtifactRef = {
    id: BUILTIN.siliconAtom,
    revision: 1,
    name: silicon?.name ?? 'Silicon-28',
    origin: 'built-in'
  };
  const pRef: ArtifactRef = {
    id: BUILTIN.pSilicon,
    revision: 1,
    name: BUILTIN_MATERIALS.find((m) => m.id === BUILTIN.pSilicon)?.name ?? 'P-type silicon',
    origin: 'built-in'
  };
  const nPlusRef: ArtifactRef = {
    id: BUILTIN.nPlusSilicon,
    revision: 1,
    name: BUILTIN_MATERIALS.find((m) => m.id === BUILTIN.nPlusSilicon)?.name ?? 'N+ silicon',
    origin: 'built-in'
  };
  const inverter = BUILTIN_CIRCUITS.find((c) => c.id === BUILTIN.inverter) ?? BUILTIN_CIRCUITS[0];
  const halfAdder = BUILTIN_CIRCUITS.find((c) => c.id === BUILTIN.halfAdder) ?? BUILTIN_CIRCUITS[0];
  if (!inverter || !halfAdder) throw new Error('Built-in circuits failed to build');
  return {
    atom: createSiliconDraft(),
    material: defaultMaterialDraft(siliconRef),
    transistor: createNmosDraft(pRef, nPlusRef),
    logic: workbenchFromBuiltin(inverter),
    digital: workbenchFromBuiltin(halfAdder),
    componentFocus: 'alu',
    challenge: null,
    inspect: { fromCpu: false }
  };
}

export function createDefaultProject(): ProjectData {
  const now = Date.now();
  const source = DEFAULT_PROGRAM_SOURCE;
  const assembled = assemble(source);
  const loaded = { ...assembled, bytes: [...assembled.bytes] };
  const project: ProjectData = {
    schemaVersion: 1,
    id: uid('project'),
    name: 'My First CPU',
    createdAt: now,
    updatedAt: now,
    openLab: 'atomic',
    mode: 'story',
    atoms: [],
    materials: [],
    transistors: [],
    circuits: [],
    components: [],
    program: {
      source,
      assembled,
      loaded: programIsValid(assembled) ? loaded : undefined,
      breakpoints: [],
      speedMs: 320
    },
    cpu: defaultCpuConfig(),
    energy: {
      conditions: { voltageV: 3.3, clockPeriodUs: 1 },
      baseline: undefined
    },
    progress: {
      visited: ['atomic'],
      completed: [],
      predictions: {}
    },
    workbench: defaultWorkbench(),
    settings: { reducedMotion: false }
  };
  return project;
}

export function resetProjectKeepName(name: string): ProjectData {
  const project = createDefaultProject();
  project.name = name || project.name;
  return project;
}

export function cloneProject(project: ProjectData): ProjectData {
  return cloneJson(project);
}

export function defaultBuiltInAtom(): ArtifactRef {
  return {
    id: BUILTIN.siliconAtom,
    revision: 1,
    name: BUILTIN_ATOMS[0]?.name ?? 'Silicon-28',
    origin: 'built-in'
  };
}

export function defaultBuiltInTransistorRefs(): { body: ArtifactRef; sourceDrain: ArtifactRef; nBody: ArtifactRef; pSourceDrain: ArtifactRef } {
  const n = BUILTIN_TRANSISTORS.find((t) => t.id === BUILTIN.nmos);
  const p = BUILTIN_TRANSISTORS.find((t) => t.id === BUILTIN.pmos);
  if (!n || !p) throw new Error('Missing built-in transistors');
  return {
    body: n.bodyMaterial,
    sourceDrain: n.sourceMaterial,
    nBody: p.bodyMaterial,
    pSourceDrain: p.sourceMaterial
  };
}
