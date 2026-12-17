export type LabId =
  | 'atomic'
  | 'semiconductor'
  | 'transistor'
  | 'logic'
  | 'digital'
  | 'components'
  | 'cpu'
  | 'programming';

export type Mode = 'story' | 'sandbox' | 'challenge';

export type ChallengeId = 'nand-xor' | 'hold-three' | 'energy-budget';

export type SignalValue = '0' | '1' | 'X' | 'Z';

export type GateKind = 'NOT' | 'NAND' | 'NOR' | 'AND' | 'OR' | 'XOR' | 'XNOR';

export type CircuitModel = 'cmos' | 'logic';

export type CircuitPartType =
  | 'nmos'
  | 'pmos'
  | 'vdd'
  | 'gnd'
  | 'resistor'
  | 'switch'
  | 'input'
  | 'output'
  | 'probe'
  | 'logic-gate'
  | 'dff'
  | 'dlatch'
  | 'register'
  | 'chip';

export type MaterialKind = 'pure' | 'n' | 'p' | 'n-plus' | 'p-plus';

export type ComponentKind = 'alu' | 'adder' | 'register' | 'pc' | 'decoder' | 'control' | 'rom' | 'ram';

export type AluMode = 'normal' | 'zero' | 'invert' | 'plusOne';

export type CpuSlotId = 'alu' | 'accumulator' | 'pc' | 'decoder' | 'control' | 'rom' | 'ram';

export type CpuPhase = 'fetch' | 'decode' | 'execute' | 'writeback';

export interface ArtifactRef {
  id: string;
  revision: number;
  name: string;
  origin: 'built-in' | 'personal';
}

export interface RevisionSnapshot {
  revision: number;
  savedAt: number;
  note: string;
  data: unknown;
}

export interface BaseDef {
  id: string;
  name: string;
  revision: number;
  createdAt: number;
  updatedAt: number;
  description: string;
  verified: boolean;
  history: RevisionSnapshot[];
}

export interface AtomDef extends BaseDef {
  type: 'atom';
  protons: number;
  neutrons: number;
  electrons: number;
}

export interface MaterialDef extends BaseDef {
  type: 'material';
  materialKind: MaterialKind;
  sourceAtom: ArtifactRef;
  dopant: 'none' | 'phosphorus' | 'boron';
  concentration: number;
}

export interface TransistorTestResult {
  name: string;
  gateV: number;
  sourceV: number;
  drainV: number;
  pass: boolean;
  summary: string;
}

export interface TransistorDef extends BaseDef {
  type: 'transistor';
  channel: 'nmos' | 'pmos';
  bodyMaterial: ArtifactRef;
  sourceMaterial: ArtifactRef;
  drainMaterial: ArtifactRef;
  insulated: boolean;
  bodyTied: boolean;
  bodyTerminal: 'source' | 'none';
  gateConnected: boolean;
  sourceConnected: boolean;
  drainConnected: boolean;
  widthMicrons: number;
  lengthMicrons: number;
  thresholdVolts: number;
  tests: TransistorTestResult[];
  assumptions: string[];
}

export interface PinRef {
  part: string;
  pin: string;
}

export interface CircuitWire {
  id: string;
  from: PinRef;
  to: PinRef;
}

export interface CircuitPart {
  id: string;
  type: CircuitPartType;
  x: number;
  y: number;
  label: string;
  gateKind?: GateKind;
  refId?: string;
  refRevision?: number;
  transistorRef?: ArtifactRef;
  closed?: boolean;
  resistance?: number;
}

export interface TruthRow {
  inputs: Record<string, string>;
  outputs: Record<string, string>;
  expected?: string;
  pass?: boolean;
}

export interface CircuitDesign extends BaseDef {
  type: 'circuit';
  model: CircuitModel;
  parts: CircuitPart[];
  wires: CircuitWire[];
  targetGate?: GateKind;
  pins: {
    inputs: string[];
    outputs: string[];
  };
  tests: TruthRow[];
  assumptions: string[];
}

export interface AluProfile {
  add: AluMode;
  subtract: AluMode;
}

export interface ComponentTestCase {
  name: string;
  inputs: string;
  expected: string;
  observed: string;
  pass: boolean;
}

export interface CpuComponentDef extends BaseDef {
  type: 'component';
  componentKind: ComponentKind;
  bitWidth: 1 | 4 | 8;
  gateCount: number;
  transistorCount: number;
  areaUnits: number;
  capacitanceFfPerBit: number;
  leakageNa: number;
  criticalPathNs?: number;
  operations?: AluProfile;
  memory?: number[];
  tests: ComponentTestCase[];
  assumptions: string[];
}

export interface AssemblerDiagnostic {
  line: number;
  column: number;
  severity: 'error' | 'warning';
  message: string;
}

export interface AssembledProgram {
  source: string;
  bytes: number[];
  labels: Record<string, number>;
  lineToAddr: Record<number, number>;
  addrToLine: Record<number, number>;
  diagnostics: AssemblerDiagnostic[];
  assembledAt: number;
}

export interface ProgramProject {
  source: string;
  assembled?: AssembledProgram;
  loaded?: AssembledProgram;
  breakpoints: number[];
  speedMs: number;
}

export interface AtomDraft {
  name: string;
  protons: number;
  neutrons: number;
  electrons: number;
  savedId?: string;
  savedRevision?: number;
}

export interface MaterialDraft {
  name: string;
  sourceAtom: ArtifactRef;
  dopant: 'none' | 'phosphorus' | 'boron';
  concentration: number;
  field: number;
  fieldDirection: 'left' | 'right';
  crystalSize: number;
  savedId?: string;
  savedRevision?: number;
}

export interface TransistorDraft {
  name: string;
  channel: 'nmos' | 'pmos';
  bodyMaterial: ArtifactRef;
  sourceMaterial: ArtifactRef;
  drainMaterial: ArtifactRef;
  insulated: boolean;
  bodyTied: boolean;
  bodyTerminal: 'source' | 'none';
  gateConnected: boolean;
  sourceConnected: boolean;
  drainConnected: boolean;
  widthMicrons: number;
  lengthMicrons: number;
  thresholdVolts: number;
  gateV: number;
  sourceV: number;
  drainV: number;
  savedId?: string;
  savedRevision?: number;
}

export interface CircuitWorkbench {
  design: CircuitDesign;
  origin: 'built-in' | 'personal' | 'draft';
  dirty: boolean;
}

export interface CpuRouting {
  pcToRom: boolean;
  romToIr: boolean;
  irToDecoder: boolean;
  controlToAcc: boolean;
  immToAcc: boolean;
  accToAlu: boolean;
  immToAlu: boolean;
  aluToAcc: boolean;
  irToRamAddr: boolean;
  accToRam: boolean;
  ramToAcc: boolean;
  controlToRamWrite: boolean;
  controlToPc: boolean;
  flagsToControl: boolean;
}

export interface CpuConfig {
  mode: 'reference' | 'blank' | 'custom';
  routing: CpuRouting;
  slots: Record<CpuSlotId, ArtifactRef>;
}

export interface CpuConditions {
  voltageV: number;
  clockPeriodUs: number;
}

export interface EnergyComponent {
  id: string;
  name: string;
  kind: string;
  switchingEnergyJ: number;
  leakageEnergyJ: number;
  conductingEnergyJ: number;
  transitions: number;
  capacitanceFf: number;
  leakageNa: number;
  gateCount: number;
  transistorCount: number;
  areaUnits: number;
  note: string;
}

export interface EnergyReport {
  source: 'cpu' | 'transistor' | 'circuit';
  durationS: number;
  voltageV: number;
  clockPeriodUs?: number;
  totalEnergyJ: number;
  switchingEnergyJ: number;
  leakageEnergyJ: number;
  conductingEnergyJ: number;
  averagePowerW: number;
  transitions: number;
  components: EnergyComponent[];
  conditions: string[];
  assumptions: string[];
  transistorCount: number;
  areaUnits: number;
  criticalPathNs?: number;
  maxFrequencyHz?: number;
  fingerprint?: string;
  programHash?: string;
  instructionCount?: number;
}

export interface EnergyBaseline {
  report: EnergyReport;
  fingerprint: string;
  programHash: string;
  savedAt: number;
  designSummary: string;
  conditions: CpuConditions;
}

export interface PredictionState {
  answerIndex: number;
  correct: boolean;
  answeredAt: number;
}

export interface Progress {
  visited: LabId[];
  completed: LabId[];
  predictions: Partial<Record<LabId, PredictionState>>;
}

export interface Workbench {
  atom: AtomDraft;
  material: MaterialDraft;
  transistor: TransistorDraft;
  logic: CircuitWorkbench;
  digital: CircuitWorkbench;
  componentFocus: ComponentKind;
  challenge: ChallengeId | null;
  inspect: {
    fromCpu: boolean;
    focus?: CpuSlotId;
  };
}

export interface EnergyState {
  baseline?: EnergyBaseline;
  conditions: CpuConditions;
}

export interface ProjectData {
  schemaVersion: 1;
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  openLab: LabId;
  mode: Mode;
  atoms: AtomDef[];
  materials: MaterialDef[];
  transistors: TransistorDef[];
  circuits: CircuitDesign[];
  components: CpuComponentDef[];
  program: ProgramProject;
  cpu: CpuConfig;
  energy: EnergyState;
  progress: Progress;
  workbench: Workbench;
  settings: {
    reducedMotion: boolean;
  };
}

export interface CpuState {
  acc: number;
  pc: number;
  ram: number[];
  halted: boolean;
  trapped: boolean;
  carryFlag: boolean;
  zeroFlag: boolean;
  overflowFlag: boolean;
  cycles: number;
}

export interface CpuControlSignals {
  fetch: boolean;
  decode: boolean;
  writeAcc: boolean;
  writeRam: boolean;
  readRam: boolean;
  writePc: boolean;
  jump: boolean;
  halt: boolean;
  aluActive: boolean;
}

export interface CpuPhaseDetail {
  phase: CpuPhase;
  title: string;
  detail: string;
  regs: string;
}

export interface CpuExecutionRecord {
  cycle: number;
  pcBefore: number;
  pcAfter: number;
  ir: number;
  opcode: number;
  mnemonic: string;
  operand: number;
  supported: boolean;
  aluOperation: 'ADD' | 'SUB' | 'PASS' | 'NONE';
  aluA: number;
  aluB: number;
  aluResult: number;
  aluResultRaw: number;
  writeEnable: boolean;
  destination: string;
  carry: boolean;
  zero: boolean;
  overflow: boolean;
  halted: boolean;
  phases: CpuPhaseDetail[];
  control: CpuControlSignals;
  routesUsed: Array<keyof CpuRouting>;
  phaseRoutes: Record<CpuPhase, Array<keyof CpuRouting>>;
  diagnostics: string[];
  stateBefore: CpuState;
  stateAfter: CpuState;
}

export interface CpuStepResult {
  state: CpuState;
  record: CpuExecutionRecord;
  diagnostics: string[];
}

export interface CpuRunResult {
  state: CpuState;
  records: CpuExecutionRecord[];
  cycles: number;
}

export interface HoldBenchState {
  value: boolean;
  writtenValue: boolean;
  writeEnabled: boolean;
  pulseCount: number;
  wroteOnce: boolean;
  heldAfterDisable: boolean;
  sequenceComplete: boolean;
  checkPassed: boolean;
}

export interface ChallengeCheck {
  id: ChallengeId;
  title: string;
  goal: string;
  passed: boolean;
  detail: string;
  status: 'idle' | 'running' | 'passed' | 'failed';
}

export const LABS: Array<{ id: LabId; number: string; title: string; short: string }> = [
  { id: 'atomic', number: '01', title: 'Atomic Lab', short: 'Atom' },
  { id: 'semiconductor', number: '02', title: 'Semiconductor Lab', short: 'Crystal' },
  { id: 'transistor', number: '03', title: 'Transistor Lab', short: 'MOSFET' },
  { id: 'logic', number: '04', title: 'Logic Gates Lab', short: 'Gates' },
  { id: 'digital', number: '05', title: 'Digital Circuits Lab', short: 'Digital' },
  { id: 'components', number: '06', title: 'CPU Components Lab', short: 'Parts' },
  { id: 'cpu', number: '07', title: 'CPU Lab', short: 'CPU' },
  { id: 'programming', number: '08', title: 'Programming Lab', short: 'Code' }
];

export const LAB_ORDER: LabId[] = LABS.map((l) => l.id);
