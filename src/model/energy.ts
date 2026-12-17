import { runCpu, cpuFingerprint, programFingerprint } from './cpu';
import type {
  CpuComponentDef,
  CpuConditions,
  CpuControlSignals,
  CpuRouting,
  CpuSlotId,
  EnergyBaseline,
  EnergyComponent,
  EnergyReport,
  SignalValue
} from './types';
import type { TransistorEvaluation } from './transistor';
import { formatSI, risingTransitions } from './util';

export const CPU_CLOCK_WIRE_LEAKAGE_NA = 8;
export const CPU_CLOCK_CAP_FF = 6;

const CONTROL_KEYS: Array<keyof CpuControlSignals> = [
  'fetch',
  'decode',
  'writeAcc',
  'writeRam',
  'readRam',
  'writePc',
  'jump',
  'halt',
  'aluActive'
];

function controlMask(control: CpuControlSignals): number {
  let mask = 0;
  CONTROL_KEYS.forEach((key, index) => {
    if (control[key]) mask |= 1 << index;
  });
  return mask;
}

export interface CpuEnergyOptions {
  program: number[];
  routing: CpuRouting;
  components: Record<CpuSlotId, CpuComponentDef>;
  conditions: CpuConditions;
  maxSteps?: number;
}

export function estimateCpuEnergy(options: CpuEnergyOptions): EnergyReport {
  const { program, routing, components, conditions } = options;
  const maxSteps = options.maxSteps ?? 512;
  const alu = components.alu;
  const run = runCpu(program, { routing, alu: alu.operations }, maxSteps);
  const periodS = Math.max(1e-12, conditions.clockPeriodUs * 1e-6);
  const voltage = Math.max(0.1, conditions.voltageV);
  const durationS = run.cycles * periodS;

  let prevPc = 0;
  let prevIr = 0;
  let prevDecodeOneHot = 0;
  let prevControlMask = 0;
  let prevAluResult = 0;
  let prevCarry = false;
  let prevRamAddr = 0;
  let prevRamData = 0;

  const transitions = {
    alu: 0,
    accumulator: 0,
    pc: 0,
    decoder: 0,
    control: 0,
    rom: 0,
    ram: 0,
    clock: run.cycles
  };

  for (const record of run.records) {
    const after = record.stateAfter;
    const fetched = routing.romToIr ? record.ir : 0;
    // Address bus plus instruction data bus are distinct from decode/control lines.
    transitions.rom += risingTransitions(prevPc & 0x0f, record.pcBefore & 0x0f, 4);
    transitions.rom += risingTransitions(prevIr, fetched, 8);
    prevPc = record.pcBefore;
    prevIr = fetched;

    transitions.decoder += record.supported
      ? risingTransitions(prevDecodeOneHot, 1 << record.opcode, 16)
      : 0;
    prevDecodeOneHot = record.supported ? 1 << record.opcode : 0;

    const mask = controlMask(record.control);
    transitions.control += risingTransitions(prevControlMask, mask, CONTROL_KEYS.length);
    prevControlMask = mask;

    transitions.pc += risingTransitions(record.stateBefore.pc, after.pc, 4);

    transitions.accumulator += risingTransitions(record.stateBefore.acc, after.acc, 8);

    if (record.aluOperation === 'ADD' || record.aluOperation === 'SUB') {
      transitions.alu += risingTransitions(prevAluResult, record.aluResult, 8);
      transitions.alu += !prevCarry && record.carry ? 1 : 0;
      prevAluResult = record.aluResult;
      prevCarry = record.carry;
    }

    if (record.opcode === 0x4 || record.opcode === 0x5) {
      const address = routing.irToRamAddr ? record.operand : 0;
      const data =
        record.opcode === 0x4
          ? routing.accToRam
            ? record.stateBefore.acc
            : 0
          : routing.ramToAcc
            ? after.ram[address] ?? 0
            : 0;
      transitions.ram += risingTransitions(prevRamAddr, address, 4);
      transitions.ram += risingTransitions(prevRamData, data, 8);
      prevRamAddr = address;
      prevRamData = data;
    }
  }

  const slotOrder: CpuSlotId[] = ['alu', 'accumulator', 'pc', 'decoder', 'control', 'rom', 'ram'];
  const notes: Record<CpuSlotId, string> = {
    alu: 'ALU result bus and carry flag net.',
    accumulator: 'Accumulator flip-flop outputs.',
    pc: 'Program-counter outputs.',
    decoder: 'One-hot decoded instruction lines.',
    control: 'Decoded control-signal lines.',
    rom: 'ROM address input plus IR instruction bus.',
    ram: 'RAM address and data nets, counted only on STA/LDA.'
  };
  const rows: EnergyComponent[] = [];
  let totalSwitching = 0;
  let totalLeakage = 0;
  let totalTransitions = 0;
  let totalTransistors = 0;
  let totalArea = 0;
  let criticalPathNs: number | undefined;

  for (const slot of slotOrder) {
    const def = components[slot];
    const switching = def.capacitanceFfPerBit * 1e-15 * voltage * voltage * transitions[slot];
    const leakage = def.leakageNa * 1e-9 * voltage * durationS;
    const component: EnergyComponent = {
      id: def.id,
      name: def.name,
      kind: slot,
      switchingEnergyJ: switching,
      leakageEnergyJ: leakage,
      conductingEnergyJ: 0,
      transitions: transitions[slot],
      capacitanceFf: def.capacitanceFfPerBit * def.bitWidth,
      leakageNa: def.leakageNa,
      gateCount: def.gateCount,
      transistorCount: def.transistorCount,
      areaUnits: def.areaUnits,
      note: notes[slot]
    };
    rows.push(component);
    totalSwitching += switching;
    totalLeakage += leakage;
    totalTransitions += transitions[slot];
    totalTransistors += def.transistorCount;
    totalArea += def.areaUnits;
    if (def.criticalPathNs !== undefined) {
      criticalPathNs = criticalPathNs === undefined ? def.criticalPathNs : Math.max(criticalPathNs, def.criticalPathNs);
    }
  }

  const clockSwitching = CPU_CLOCK_CAP_FF * 1e-15 * voltage * voltage * transitions.clock;
  const clockLeakage = CPU_CLOCK_WIRE_LEAKAGE_NA * 1e-9 * voltage * durationS;
  rows.push({
    id: 'cpu-clock-wires',
    name: 'Clock & local wires',
    kind: 'wires',
    switchingEnergyJ: clockSwitching,
    leakageEnergyJ: clockLeakage,
    conductingEnergyJ: 0,
    transitions: transitions.clock,
    capacitanceFf: CPU_CLOCK_CAP_FF,
    leakageNa: CPU_CLOCK_WIRE_LEAKAGE_NA,
    gateCount: 0,
    transistorCount: 0,
    areaUnits: 0,
    note: 'One clock net rising edge per committed instruction.'
  });
  totalSwitching += clockSwitching;
  totalLeakage += clockLeakage;
  totalTransitions += transitions.clock;

  const totalEnergy = totalSwitching + totalLeakage;
  const criticalPathValue = criticalPathNs;
  const conditionsText = [
    `Program: ${program.map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ')}`,
    `Supply: ${voltage.toFixed(2)} V`,
    `Clock period: ${conditions.clockPeriodUs.toFixed(2)} µs (${formatSI(1 / periodS, 'Hz')})`,
    `Clock edges: ${run.cycles}`,
    `Latched ALU: ${components.alu.name} rev ${components.alu.revision}`,
    ...(run.state.halted ? ['Result: HALT reached'] : run.state.trapped ? ['Result: TRAP'] : ['Result: benchmark limit reached'])
  ];
  const assumptions = [
    'Switching energy is Σ(C × V² × rising transitions) over the listed physical net groups.',
    'Leakage energy is V × I_leak × simulated time; simulated time = committed instructions × clock period.',
    'Each leaf component owns a disjoint net group; parent and child totals are not both counted.',
    'No steady supply-to-ground path is assumed for these CMOS components.',
    'Capacitance, leakage, gate count and area are teaching parameters, not measurements of fabricated silicon.',
    'Clock and wiring is a fixed pseudo-component; it is not a user-selectable saved component.'
  ];
  if (!run.state.halted && !run.state.trapped) {
    assumptions.push(`Execution stopped at the ${maxSteps}-instruction benchmark limit; the program did not HALT.`);
  }

  const report: EnergyReport = {
    source: 'cpu',
    durationS,
    voltageV: voltage,
    clockPeriodUs: conditions.clockPeriodUs,
    totalEnergyJ: totalEnergy,
    switchingEnergyJ: totalSwitching,
    leakageEnergyJ: totalLeakage,
    conductingEnergyJ: 0,
    averagePowerW: durationS > 0 ? totalEnergy / durationS : 0,
    transitions: totalTransitions,
    components: rows,
    conditions: conditionsText,
    assumptions,
    transistorCount: totalTransistors,
    areaUnits: totalArea,
    maxFrequencyHz: criticalPathValue && criticalPathValue > 0 ? 1e9 / criticalPathValue : undefined,
    fingerprint: cpuFingerprint(run.state),
    programHash: programFingerprint(program),
    instructionCount: run.cycles
  };
  if (criticalPathValue !== undefined) report.criticalPathNs = criticalPathValue;
  return report;
}

export interface EnergyComparison {
  sameResults: boolean;
  verdict: 'better' | 'worse' | 'equal' | 'rejected-different-results';
  energyDeltaJ: number;
  energyPercent: number;
  conditionDiffs: string[];
  message: string;
}

export function compareEnergy(baseline: EnergyBaseline, current: EnergyReport): EnergyComparison {
  const sameResults =
    baseline.fingerprint === current.fingerprint && baseline.programHash === current.programHash;
  const conditionDiffs: string[] = [];
  if (baseline.conditions.voltageV !== current.voltageV) {
    conditionDiffs.push(
      `Supply voltage differs: baseline ${baseline.conditions.voltageV} V vs current ${current.voltageV} V.`
    );
  }
  if (current.clockPeriodUs !== undefined && baseline.conditions.clockPeriodUs !== current.clockPeriodUs) {
    conditionDiffs.push(
      `Clock period differs: baseline ${baseline.conditions.clockPeriodUs} µs vs current ${current.clockPeriodUs} µs.`
    );
  }
  if (baseline.programHash !== current.programHash) {
    conditionDiffs.push('The loaded benchmark program differs from the baseline program.');
  }
  const delta = current.totalEnergyJ - baseline.report.totalEnergyJ;
  const percent = baseline.report.totalEnergyJ > 0 ? (delta / baseline.report.totalEnergyJ) * 100 : 0;
  if (!sameResults) {
    return {
      sameResults: false,
      verdict: 'rejected-different-results',
      energyDeltaJ: delta,
      energyPercent: percent,
      conditionDiffs,
      message: 'Comparison rejected: the two designs did not produce identical computational results on the same inputs.'
    };
  }
  if (Math.abs(delta) < 1e-30) {
    return {
      sameResults: true,
      verdict: 'equal',
      energyDeltaJ: delta,
      energyPercent: percent,
      conditionDiffs,
      message: 'The designs produce identical results and have equal estimated energy.'
    };
  }
  const better = delta < 0;
  return {
    sameResults: true,
    verdict: better ? 'better' : 'worse',
    energyDeltaJ: delta,
    energyPercent: percent,
    conditionDiffs,
    message: `${better ? 'Lower' : 'Higher'} estimated energy by ${formatSI(Math.abs(delta), 'J')} (${Math.abs(percent).toFixed(1)}%) with identical results.${conditionDiffs.length > 0 ? ' Operating conditions differ; see notes.' : ''}`
  };
}

export interface TransistorEnergyReport {
  durationS: number;
  voltageV: number;
  gateCapFf: number;
  switchingEnergyJ: number;
  leakageEnergyJ: number;
  conductingEnergyJ: number;
  totalEnergyJ: number;
  averagePowerW: number;
  assumptions: string[];
}

export function estimateTransistorEnergy(
  evaluation: TransistorEvaluation,
  voltageV: number,
  durationS: number,
  vds: number,
  currentMa: number
): TransistorEnergyReport {
  const gateCapFf = evaluation.gateCapFf;
  const switchingEnergyJ = gateCapFf * 1e-15 * voltageV * voltageV;
  const leakageEnergyJ = evaluation.leakageNa * 1e-9 * voltageV * Math.max(0, durationS);
  const conductingPowerW = Math.max(0, currentMa) * 1e-3 * Math.abs(vds);
  const conductingEnergyJ = conductingPowerW * Math.max(0, durationS);
  const totalEnergyJ = switchingEnergyJ + leakageEnergyJ + conductingEnergyJ;
  return {
    durationS,
    voltageV,
    gateCapFf,
    switchingEnergyJ,
    leakageEnergyJ,
    conductingEnergyJ,
    totalEnergyJ,
    averagePowerW: durationS > 0 ? totalEnergyJ / durationS : 0,
    assumptions: [
      'One low-to-high gate transition is counted per displayed switching energy: Cgate × V².',
      'Leakage uses the transistor teaching model (2 nA × W/L).',
      'Steady channel conduction, when present, uses |VDS| × ID for the displayed duration.',
      'This is a device-level estimate, not a measured technology-node characterisation.'
    ]
  };
}

export interface InverterEnergyCase {
  label: string;
  output: 'HIGH' | 'LOW';
  currentA: number;
  powerW: number;
  energyJ: number;
  assumptions: string[];
}

export interface InverterExperimentResult {
  inputHigh: boolean;
  voltageV: number;
  resistanceOhms: number;
  durationS: number;
  resistive: InverterEnergyCase;
  cmos: InverterEnergyCase;
}

export function inverterExperiment(inputHigh: boolean, durationS: number): InverterExperimentResult {
  const voltageV = 5;
  const resistanceOhms = 10_000;
  const currentA = inputHigh ? voltageV / resistanceOhms : 0;
  const powerW = inputHigh ? voltageV * currentA : 0;
  const energyJ = powerW * durationS;
  const resistive: InverterEnergyCase = {
    label: 'Resistor-loaded NMOS',
    output: inputHigh ? 'LOW' : 'HIGH',
    currentA,
    powerW,
    energyJ,
    assumptions: [
      'Ideal NMOS switch and 10 kΩ pull-up resistor; the output LOW or HIGH is ideal.',
      'Steady current flows only while the NMOS is ON and the input is HIGH.',
      'Switching transients are outside this steady-state test.'
    ]
  };
  const cmos: InverterEnergyCase = {
    label: 'Ideal CMOS (PMOS + NMOS)',
    output: inputHigh ? 'LOW' : 'HIGH',
    currentA: 0,
    powerW: 0,
    energyJ: 0,
    assumptions: [
      'Ideal complementary switches: one device is OFF in either steady input state.',
      'Leakage and switching losses are explicitly excluded for this teaching comparison.',
      'Therefore steady-state current, power and energy are zero.'
    ]
  };
  return { inputHigh, voltageV, resistanceOhms, durationS, resistive, cmos };
}

export function energyRowPercent(rowEnergy: number, total: number): number {
  if (total <= 0) return 0;
  return Math.max(0, Math.min(100, (rowEnergy / total) * 100));
}

export function formatEnergy(value: number): string {
  return formatSI(value, 'J');
}

export function formatPower(value: number): string {
  return formatSI(value, 'W');
}

export function formatDuration(seconds: number): string {
  return formatSI(seconds, 's');
}

export function signalText(value: SignalValue): string {
  return value;
}
