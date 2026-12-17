import { BUILTIN } from './constants';
import { TRANSISTOR_ASSUMPTIONS } from './transistor';
import type {
  AluMode,
  AtomDef,
  ComponentTestCase,
  CpuComponentDef,
  MaterialDef,
  RevisionSnapshot,
  TransistorDef
} from './types';

const BUILTIN_TIME = Date.UTC(2025, 0, 1);

function base(
  id: string,
  name: string,
  description: string,
  verified = true
): {
  id: string;
  name: string;
  revision: number;
  createdAt: number;
  updatedAt: number;
  description: string;
  verified: boolean;
  history: RevisionSnapshot[];
} {
  return {
    id,
    name,
    revision: 1,
    createdAt: BUILTIN_TIME,
    updatedAt: BUILTIN_TIME,
    description,
    verified,
    history: []
  };
}

export const BUILTIN_ATOMS: AtomDef[] = [
  {
    ...base(BUILTIN.siliconAtom, 'Silicon-28', 'Built-in neutral silicon: 14 protons, 14 neutrons and 14 electrons.'),
    type: 'atom',
    protons: 14,
    neutrons: 14,
    electrons: 14
  },
  {
    ...base(BUILTIN.phosphorusAtom, 'Phosphorus-31', 'Built-in neutral phosphorus: five valence electrons.'),
    type: 'atom',
    protons: 15,
    neutrons: 16,
    electrons: 15
  },
  {
    ...base(BUILTIN.boronAtom, 'Boron-11', 'Built-in neutral boron: three valence electrons.'),
    type: 'atom',
    protons: 5,
    neutrons: 6,
    electrons: 5
  }
];

function atomRef(atom: AtomDef) {
  return { id: atom.id, revision: atom.revision, name: atom.name, origin: 'built-in' as const };
}

const silicon = BUILTIN_ATOMS[0] as AtomDef;
const siliconRef = atomRef(silicon);

export const BUILTIN_MATERIALS: MaterialDef[] = [
  {
    ...base(BUILTIN.pureSilicon, 'Pure silicon', 'Pure silicon crystal: four covalent bonds per atom, no intentional dopant.'),
    type: 'material',
    materialKind: 'pure',
    sourceAtom: siliconRef,
    dopant: 'none',
    concentration: 0
  },
  {
    ...base(BUILTIN.nSilicon, 'N-type silicon', 'Lightly phosphorus-doped silicon; electrons are the majority carriers.'),
    type: 'material',
    materialKind: 'n',
    sourceAtom: siliconRef,
    dopant: 'phosphorus',
    concentration: 30
  },
  {
    ...base(BUILTIN.nPlusSilicon, 'N+ silicon', 'Heavily phosphorus-doped silicon used for NMOS source and drain regions.'),
    type: 'material',
    materialKind: 'n-plus',
    sourceAtom: siliconRef,
    dopant: 'phosphorus',
    concentration: 80
  },
  {
    ...base(BUILTIN.pSilicon, 'P-type silicon', 'Lightly boron-doped silicon; holes are the majority carriers.'),
    type: 'material',
    materialKind: 'p',
    sourceAtom: siliconRef,
    dopant: 'boron',
    concentration: 30
  },
  {
    ...base(BUILTIN.pPlusSilicon, 'P+ silicon', 'Heavily boron-doped silicon used for PMOS source and drain regions.'),
    type: 'material',
    materialKind: 'p-plus',
    sourceAtom: siliconRef,
    dopant: 'boron',
    concentration: 80
  }
];

function materialRef(id: string) {
  const material = BUILTIN_MATERIALS.find((m) => m.id === id);
  if (!material) throw new Error(`Missing built-in material ${id}`);
  return { id: material.id, revision: material.revision, name: material.name, origin: 'built-in' as const };
}

const pBody = materialRef(BUILTIN.pSilicon);
const nBody = materialRef(BUILTIN.nSilicon);
const nPlus = materialRef(BUILTIN.nPlusSilicon);
const pPlus = materialRef(BUILTIN.pPlusSilicon);

export const BUILTIN_TRANSISTORS: TransistorDef[] = [
  {
    ...base(
      BUILTIN.nmos,
      'Reference NMOS',
      'Built-in educational NMOS: P-type body, N+ source and drain, insulated gate, body tied to source.'
    ),
    type: 'transistor',
    channel: 'nmos',
    bodyMaterial: pBody,
    sourceMaterial: nPlus,
    drainMaterial: nPlus,
    insulated: true,
    bodyTied: true,
    bodyTerminal: 'source',
    gateConnected: true,
    sourceConnected: true,
    drainConnected: true,
    widthMicrons: 5,
    lengthMicrons: 1,
    thresholdVolts: 0.7,
    tests: [
      { name: 'Below threshold', gateV: 0, sourceV: 0, drainV: 3.3, pass: true, summary: 'VGS = 0 V is below the +0.7 V threshold.' },
      { name: 'Above threshold', gateV: 1.2, sourceV: 0, drainV: 3.3, pass: true, summary: 'VGS = 1.2 V forms the NMOS channel.' },
      { name: 'Equal source and drain', gateV: 2.4, sourceV: 1.2, drainV: 1.2, pass: true, summary: 'Channel ON, VDS = 0, net current zero.' }
    ],
    assumptions: [...TRANSISTOR_ASSUMPTIONS]
  },
  {
    ...base(
      BUILTIN.pmos,
      'Reference PMOS',
      'Built-in educational PMOS: N-type body, P+ source and drain, insulated gate, body tied to source.'
    ),
    type: 'transistor',
    channel: 'pmos',
    bodyMaterial: nBody,
    sourceMaterial: pPlus,
    drainMaterial: pPlus,
    insulated: true,
    bodyTied: true,
    bodyTerminal: 'source',
    gateConnected: true,
    sourceConnected: true,
    drainConnected: true,
    widthMicrons: 8,
    lengthMicrons: 1,
    thresholdVolts: 0.7,
    tests: [
      { name: 'Below threshold', gateV: 3.3, sourceV: 3.3, drainV: 0, pass: true, summary: 'VSG = 0 V is below the 0.7 V threshold magnitude.' },
      { name: 'Above threshold', gateV: 2.1, sourceV: 3.3, drainV: 0, pass: true, summary: 'VSG = 1.2 V forms the PMOS channel.' },
      { name: 'Equal source and drain', gateV: 0, sourceV: 1.2, drainV: 1.2, pass: true, summary: 'Channel ON, VSD = 0, net current zero.' }
    ],
    assumptions: [...TRANSISTOR_ASSUMPTIONS]
  }
];

function aluTests(profile: { add: AluMode; subtract: AluMode }, name: string): ComponentTestCase[] {
  const addMode = profile.add;
  const subMode = profile.subtract;
  const addResult = addMode === 'normal' ? 8 : addMode === 'zero' ? 0 : addMode === 'invert' ? 247 : 9;
  const subResult = subMode === 'normal' ? 5 : subMode === 'zero' ? 0 : subMode === 'invert' ? 250 : 6;
  return [
    {
      name: `${name}: 5 + 3`,
      inputs: 'A=0x05, B=0x03, ADD',
      expected: '0x08',
      observed: `0x${addResult.toString(16).toUpperCase().padStart(2, '0')}`,
      pass: addMode === 'normal'
    },
    {
      name: `${name}: 8 - 3`,
      inputs: 'A=0x08, B=0x03, SUB',
      expected: '0x05',
      observed: `0x${subResult.toString(16).toUpperCase().padStart(2, '0')}`,
      pass: subMode === 'normal'
    }
  ];
}

function component(
  id: string,
  name: string,
  kind: CpuComponentDef['componentKind'],
  description: string,
  metrics: {
    bitWidth: 1 | 4 | 8;
    gateCount: number;
    transistorCount: number;
    areaUnits: number;
    capacitanceFfPerBit: number;
    leakageNa: number;
    criticalPathNs?: number;
  },
  extra?: Partial<CpuComponentDef>
): CpuComponentDef {
  return {
    ...base(id, name, description),
    type: 'component',
    componentKind: kind,
    bitWidth: metrics.bitWidth,
    gateCount: metrics.gateCount,
    transistorCount: metrics.transistorCount,
    areaUnits: metrics.areaUnits,
    capacitanceFfPerBit: metrics.capacitanceFfPerBit,
    leakageNa: metrics.leakageNa,
    ...(metrics.criticalPathNs !== undefined ? { criticalPathNs: metrics.criticalPathNs } : {}),
    tests: [],
    assumptions: [
      'Capacitance, leakage, gate count and area are teaching parameters.',
      'Energy uses capacitive switching plus leakage; this is not a fabricated-chip measurement.'
    ],
    ...extra
  };
}

export const BUILTIN_COMPONENTS: CpuComponentDef[] = [
  component(
    BUILTIN.aluReference,
    'Reference ALU',
    'alu',
    '8-bit teaching ALU: ADD and SUB with carry, zero and overflow flags. This is the CPU reference choice.',
    { bitWidth: 8, gateCount: 148, transistorCount: 362, areaUnits: 1480, capacitanceFfPerBit: 18, leakageNa: 120, criticalPathNs: 8.4 },
    {
      operations: { add: 'normal', subtract: 'normal' },
      tests: aluTests({ add: 'normal', subtract: 'normal' }, 'Reference ALU')
    }
  ),
  component(
    BUILTIN.aluCompact,
    'Compact ALU',
    'alu',
    'A lower-capacitance 8-bit ALU with identical ADD/SUB results. Built-in example of an energy optimisation.',
    { bitWidth: 8, gateCount: 104, transistorCount: 248, areaUnits: 990, capacitanceFfPerBit: 11, leakageNa: 70, criticalPathNs: 6.9 },
    {
      operations: { add: 'normal', subtract: 'normal' },
      tests: aluTests({ add: 'normal', subtract: 'normal' }, 'Compact ALU')
    }
  ),
  component(
    BUILTIN.aluFaulty,
    'Faulty ALU (inverted result)',
    'alu',
    'Built-in faulty design for experimentation. ADD and SUB results are bitwise inverted, so the CPU output changes.',
    { bitWidth: 8, gateCount: 148, transistorCount: 362, areaUnits: 1480, capacitanceFfPerBit: 18, leakageNa: 120, criticalPathNs: 8.4 },
    {
      verified: false,
      operations: { add: 'invert', subtract: 'invert' },
      tests: aluTests({ add: 'invert', subtract: 'invert' }, 'Faulty ALU')
    }
  ),
  component(
    BUILTIN.adder8,
    '8-bit ripple-carry adder',
    'adder',
    '8-bit ripple-carry adder with carry-in, carry-out, zero and overflow flags. Carry ripples through eight bit slices.',
    { bitWidth: 8, gateCount: 112, transistorCount: 280, areaUnits: 1120, capacitanceFfPerBit: 20, leakageNa: 90, criticalPathNs: 12.5 },
    { assumptions: ['Critical path grows linearly with the 8-bit ripple chain.', 'Capacitance, leakage and area are teaching parameters.'] }
  ),
  component(
    BUILTIN.register8,
    '8-bit accumulator register',
    'register',
    'An 8-bit edge-triggered register with write enable. Holds its value while write enable is low.',
    { bitWidth: 8, gateCount: 76, transistorCount: 192, areaUnits: 760, capacitanceFfPerBit: 14, leakageNa: 55, criticalPathNs: 1.8 }
  ),
  component(
    BUILTIN.pc4,
    '4-bit program counter',
    'pc',
    'A 4-bit program counter with increment and parallel jump load. Addresses wrap modulo 16.',
    { bitWidth: 4, gateCount: 42, transistorCount: 104, areaUnits: 420, capacitanceFfPerBit: 12, leakageNa: 30, criticalPathNs: 1.4 }
  ),
  component(
    BUILTIN.decoder,
    'Instruction decoder',
    'decoder',
    'Decodes the upper four bits of the instruction into mnemonic one-hot lines and control intent.',
    { bitWidth: 4, gateCount: 36, transistorCount: 88, areaUnits: 320, capacitanceFfPerBit: 9, leakageNa: 24, criticalPathNs: 2.1 }
  ),
  component(
    BUILTIN.control,
    'Control unit',
    'control',
    'Turns decoded instruction lines and flags into write enables, ALU operation selection and PC control.',
    { bitWidth: 4, gateCount: 64, transistorCount: 150, areaUnits: 560, capacitanceFfPerBit: 11, leakageNa: 40, criticalPathNs: 2.5 }
  ),
  component(
    BUILTIN.rom,
    '16 × 8 instruction ROM',
    'rom',
    '16 words of 8-bit read-only program memory.',
    { bitWidth: 8, gateCount: 0, transistorCount: 512, areaUnits: 1600, capacitanceFfPerBit: 6, leakageNa: 80, criticalPathNs: 4.8 },
    {
      memory: [0x15, 0x23, 0x4a, 0xf0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      assumptions: ['ROM contents in the CPU are the loaded program; blank words read as 0x00 (NOP).']
    }
  ),
  component(
    BUILTIN.ram,
    '16 × 8 data RAM',
    'ram',
    '16 bytes of async-read, edge-written data RAM, simulated as a separate array from the program ROM.',
    { bitWidth: 8, gateCount: 0, transistorCount: 1024, areaUnits: 2600, capacitanceFfPerBit: 8, leakageNa: 140, criticalPathNs: 3.2 },
    {
      memory: Array.from({ length: 16 }, () => 0),
      assumptions: ['RAM starts at zero. STA commits one byte per instruction, LDA reads combinationally.']
    }
  )
];
