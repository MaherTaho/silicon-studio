import { BUILTIN_CIRCUITS, CircuitBuilder, newCircuitDraft } from './builtinCircuits';
import { compareEnergy } from './energy';
import { currentCpuReport } from './cpuBenchmark';
import { emptyDigitalRuntime, solveDigital } from './logic';
import { truthRowsForDesign } from './truth';
import type {
  ChallengeCheck,
  ChallengeId,
  CircuitDesign,
  HoldBenchState,
  ProjectData
} from './types';

export function createChallengeStarterDraft(): CircuitDesign {
  return newCircuitDraft('logic', 'Four-NAND XOR challenge', 'nand-xor');
}

export function createHoldChallengeDesign(): CircuitDesign {
  const b = new CircuitBuilder('hold-challenge-demo', 'logic');
  const d = b.input('D', 110, 150);
  const we = b.input('WE', 110, 250);
  const clk = b.input('CLK', 110, 350);
  const reg = b.add('register', 470, 220);
  const q = b.output('Q', 740, 220);
  b.wire({ part: d, pin: 'out' }, { part: reg, pin: 'd' });
  b.wire({ part: we, pin: 'out' }, { part: reg, pin: 'we' });
  b.wire({ part: clk, pin: 'out' }, { part: reg, pin: 'clk' });
  b.wire({ part: reg, pin: 'q' }, { part: q, pin: 'in' });
  return b.finish({
    name: 'Write-enabled register hold bench',
    description: 'A 1-bit register with D, write enable and clock. Load a value, disable write and keep the clock running.',
    assumptions: [
      'The register samples D only on a rising clock edge while WE is HIGH.',
      'When WE is LOW, D and the clock may toggle without changing Q.'
    ],
    verified: true
  });
}

export type HoldSimulation = HoldBenchState & {
  sequence: boolean[];
  eventLog: string[];
  message: string;
};

export function simulateHoldChallenge(): HoldSimulation {
  const design = createHoldChallengeDesign();
  const lookup = (id: string | undefined, revision: number | undefined) => {
    if (id === design.id) return revision === design.revision ? design : undefined;
    return BUILTIN_CIRCUITS.find((c) => c.id === id && c.revision === revision);
  };
  let runtime = emptyDigitalRuntime();
  const events: string[] = [];
  const step = (d: boolean, we: boolean, clk: boolean) => {
    const result = solveDigital(design, { D: d, WE: we, CLK: clk }, runtime, lookup);
    runtime = result.runtime;
    return result;
  };
  step(false, false, false);
  events.push('Power-up: CLK = 0, WE = 0, Q = 0.');
  step(true, true, false);
  events.push('Set D = 1 and WE = 1; CLK stays low, Q still holds 0.');
  let result = step(true, true, true);
  events.push(`Rising edge 1 with WE = 1 writes D = 1 → Q = ${result.outputValues.Q ?? 'X'}.`);
  step(true, true, false);
  events.push('CLK returns low; Q holds the stored 1.');
  step(false, false, false);
  events.push('Now D = 0 and WE = 0: write is disabled.');
  let held = true;
  const sequence: boolean[] = [];
  for (let pulse = 1; pulse <= 3; pulse += 1) {
    result = step(false, false, true);
    const high = result.outputValues.Q === '1';
    events.push(`Clock pulse ${pulse} rising with WE = 0 → Q = ${result.outputValues.Q ?? 'X'}.`);
    sequence.push(high);
    if (!high) held = false;
    step(false, false, false);
  }
  const passed = held && sequence.length === 3 && sequence.every(Boolean);
  return {
    value: sequence[sequence.length - 1] ?? false,
    writtenValue: true,
    writeEnabled: false,
    pulseCount: 3,
    wroteOnce: true,
    heldAfterDisable: held,
    sequenceComplete: true,
    checkPassed: passed,
    sequence,
    eventLog: events,
    message: passed
      ? 'Stored 1 was held through three rising edges with WE = 0 and D = 0.'
      : 'The stored value changed while write was disabled. Check the register wiring.'
  };
}

export function checkFourNandXor(design: CircuitDesign): ChallengeCheck {
  const base: ChallengeCheck = {
    id: 'nand-xor',
    title: 'Four-NAND XOR',
    goal: 'Build XOR from exactly four NAND blocks and pass all four input combinations.',
    passed: false,
    detail: '',
    status: 'failed'
  };
  const logicParts = design.parts.filter((p) => p.type === 'logic-gate');
  const nonNand = logicParts.filter((p) => p.gateKind !== 'NAND');
  const inputLabels = [...design.pins.inputs].sort();
  const outputLabels = [...design.pins.outputs];
  if (logicParts.length === 0) {
    return { ...base, status: 'idle', detail: 'No NAND gates placed yet. Start from the challenge design in the Digital Lab.' };
  }
  const checks: string[] = [];
  if (logicParts.length !== 4) checks.push(`Found ${logicParts.length} NAND blocks; exactly 4 are required.`);
  if (nonNand.length > 0) checks.push(`Found ${nonNand.length} non-NAND logic block${nonNand.length === 1 ? '' : 's'}; only NANDs may be used.`);
  if (inputLabels.length !== 2) checks.push(`Expected two named inputs A and B; found ${inputLabels.length}.`);
  if (outputLabels.length !== 1) checks.push(`Expected one named output Y; found ${outputLabels.length}.`);
  let rowsText = '';
  if (checks.length === 0) {
    const checkDesign: CircuitDesign = {
      ...design,
      targetGate: 'XOR',
      pins: { inputs: inputLabels, outputs: outputLabels }
    };
    const rows = truthRowsForDesign(checkDesign, () => undefined);
    const allPass = rows.length === 4 && rows.every((row) => row.pass === true);
    if (!allPass) {
      const failing = rows.filter((row) => row.pass !== true).length;
      checks.push(`${failing || rows.length} of 4 truth-table rows do not match XOR.`);
    } else {
      rowsText = 'All four input combinations match XOR.';
    }
  }
  if (checks.length === 0) {
    return {
      ...base,
      passed: true,
      status: 'passed',
      detail: `${rowsText} Exactly four NAND blocks, only NAND logic, two inputs and one output.`
    };
  }
  return { ...base, status: 'failed', detail: checks.join(' ') };
}

export function checkHoldThree(): ChallengeCheck {
  const sim = simulateHoldChallenge();
  return {
    id: 'hold-three',
    title: 'Hold through three clock pulses',
    goal: 'Store a value, disable write, then pulse the clock three times without changing the stored bit.',
    passed: sim.checkPassed,
    status: sim.checkPassed ? 'passed' : 'failed',
    detail: sim.message
  };
}

export function checkEnergyBudget(project: ProjectData): ChallengeCheck {
  const base: ChallengeCheck = {
    id: 'energy-budget',
    title: 'Lower energy, same result',
    goal: 'Save a CPU baseline, change the ALU, and reduce estimated energy while keeping the exact benchmark result.',
    passed: false,
    detail: '',
    status: 'idle'
  };
  if (!project.energy.baseline) {
    return { ...base, status: 'idle', detail: 'No baseline saved yet. Run the CPU benchmark and choose Save baseline in the CPU Lab Energy tab.' };
  }
  const current = currentCpuReport(project);
  if (!current) return { ...base, status: 'failed', detail: 'The CPU component slots could not be resolved.' };
  const comparison = compareEnergy(project.energy.baseline, current);
  if (comparison.verdict === 'rejected-different-results') {
    return { ...base, status: 'failed', detail: comparison.message + (comparison.conditionDiffs.length ? ` ${comparison.conditionDiffs.join(' ')}` : '') };
  }
  if (comparison.verdict === 'better') {
    return { ...base, passed: true, status: 'passed', detail: comparison.message + (comparison.conditionDiffs.length ? ` ${comparison.conditionDiffs.join(' ')}` : '') };
  }
  return {
    ...base,
    status: 'failed',
    detail:
      comparison.verdict === 'equal'
        ? 'Results are identical, but energy is unchanged. Swap in the Compact ALU or create a lower-capacitance ALU.'
        : `Energy increased by ${(Math.abs(comparison.energyPercent)).toFixed(1)}%. Choose a lower-energy design that preserves the same result.`
  };
}

export function challengeCheck(project: ProjectData, id: ChallengeId): ChallengeCheck {
  switch (id) {
    case 'nand-xor': {
      const design = project.workbench.digital.design;
      return checkFourNandXor(design);
    }
    case 'hold-three':
      return checkHoldThree();
    case 'energy-budget':
      return checkEnergyBudget(project);
  }
}

export function challengeMeta(id: ChallengeId) {
  switch (id) {
    case 'nand-xor':
      return { title: 'Four-NAND XOR', lab: 'digital' as const };
    case 'hold-three':
      return { title: 'Hold through three clock pulses', lab: 'digital' as const };
    case 'energy-budget':
      return { title: 'Lower energy, same result', lab: 'cpu' as const };
  }
}

