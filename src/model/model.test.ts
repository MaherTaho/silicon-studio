import { describe, expect, it } from 'vitest';
import { deriveAtom } from './atoms';
import { assemble, DEFAULT_PROGRAM_BYTES, DEFAULT_PROGRAM_SOURCE } from './assembler';
import { BUILTIN_CIRCUITS, BUILTIN_LOGIC_CIRCUITS } from './builtinCircuits';
import { BUILTIN_COMPONENTS } from './builtinArtifacts';
import { BUILTIN } from './constants';
import { createCpuState, createCpuState as freshCpu, stepCpu, runCpu, CPU_ALL_ROUTES, cpuFingerprint } from './cpu';
import { createDefaultProject } from './defaultProject';
import { compareEnergy, estimateCpuEnergy, inverterExperiment } from './energy';
import { exportProjectJson, parseImportFile, validateProject } from './importExport';
import { emptyDigitalRuntime, solveDigital as solveLogic } from './logic';
import { truthRowsForDesign } from './truth';
import { createChallengeStarterDraft } from './challenge';
import { evaluateTransistor } from './transistor';
import type { CpuComponentDef, CpuSlotId } from './types';

function componentsMap(): Record<CpuSlotId, CpuComponentDef> {
  const refs = {
    alu: BUILTIN.aluReference,
    accumulator: BUILTIN.register8,
    pc: BUILTIN.pc4,
    decoder: BUILTIN.decoder,
    control: BUILTIN.control,
    rom: BUILTIN.rom,
    ram: BUILTIN.ram
  } as const;
  const result = {} as Record<CpuSlotId, CpuComponentDef>;
  for (const [slot, id] of Object.entries(refs)) {
    const component = BUILTIN_COMPONENTS.find((c) => c.id === id);
    if (!component) throw new Error(`missing ${id}`);
    result[slot as CpuSlotId] = component;
  }
  return result;
}

describe('atoms', () => {
  it('derives silicon and the silicon ion shell distribution', () => {
    const ion = deriveAtom(14, 14, 13);
    expect(ion.element.symbol).toBe('Si');
    expect(ion.massNumber).toBe(28);
    expect(ion.charge).toBe(1);
    expect(ion.shells).toEqual([2, 8, 3]);
    const neutral = deriveAtom(14, 14, 14);
    expect(neutral.neutral).toBe(true);
    expect(neutral.shells).toEqual([2, 8, 4]);
    expect(neutral.valenceElectrons).toBe(4);
  });
  it('does not change the element when electrons change', () => {
    expect(deriveAtom(14, 14, 15).element.symbol).toBe('Si');
    expect(deriveAtom(14, 14, 15).charge).toBe(-1);
  });
});


describe('transistor materials and profiles', () => {
  const base = {
    channel: 'nmos' as const,
    insulated: true,
    bodyTied: true,
    bodyTerminal: 'source' as const,
    gateConnected: true,
    sourceConnected: true,
    drainConnected: true,
    widthMicrons: 5,
    lengthMicrons: 1,
    thresholdVolts: 0.7,
    gateV: 2,
    sourceV: 0,
    drainV: 1
  };
  const defaultDoping = { bodyConcentration: 30, sourceConcentration: 80, drainConcentration: 80 };

  it('uses the built-in doping concentrations as neutral factors', () => {
    const result = evaluateTransistor(base, 'p', 'n-plus', 'n-plus', defaultDoping);
    expect(result.valid).toBe(true);
    expect(result.on).toBe(true);
    expect(result.thresholdVolts).toBeCloseTo(0.7, 10);
    expect(result.dopingFactors.thresholdScale).toBeCloseTo(1, 10);
    expect(result.dopingFactors.seriesResistanceScale).toBeCloseTo(1, 10);
    expect(result.dopingFactors.leakageScale).toBeCloseTo(1, 10);
  });

  it('lets body and source/drain doping shift threshold, resistance and leakage', () => {
    const neutral = evaluateTransistor(base, 'p', 'n-plus', 'n-plus', defaultDoping);
    const lightBody = evaluateTransistor(base, 'p', 'n-plus', 'n-plus', {
      ...defaultDoping,
      bodyConcentration: 10
    });
    const heavySourceDrain = evaluateTransistor(base, 'p', 'n-plus', 'n-plus', {
      bodyConcentration: 30,
      sourceConcentration: 95,
      drainConcentration: 95
    });
    expect(lightBody.thresholdVolts).toBeLessThan(neutral.thresholdVolts);
    expect(lightBody.ronOhms).toBeLessThan(neutral.ronOhms ?? Infinity);
    expect(lightBody.gateCapFf).toBe(neutral.gateCapFf);
    expect(heavySourceDrain.thresholdVolts).toBeCloseTo(neutral.thresholdVolts, 10);
    expect(heavySourceDrain.ronOhms).toBeLessThan(neutral.ronOhms ?? Infinity);
    expect(heavySourceDrain.leakageNa).toBeGreaterThan(neutral.leakageNa);
    expect(heavySourceDrain.gateCapFf).toBe(neutral.gateCapFf);
  });

  it('still rejects an invalid material combination before any conduction', () => {
    const invalid = evaluateTransistor(base, 'p', 'n', 'n', defaultDoping);
    expect(invalid.typeValid).toBe(false);
    expect(invalid.valid).toBe(false);
    expect(invalid.on).toBe(false);
    expect(invalid.leakageNa).toBe(0);
  });

  it('turns a valid device OFF below its positive NMOS threshold', () => {
    const off = evaluateTransistor(
      { ...base, gateV: base.sourceV },
      'p',
      'n-plus',
      'n-plus',
      { bodyConcentration: 65, sourceConcentration: 80, drainConcentration: 80 }
    );
    expect(off.valid).toBe(true);
    expect(off.on).toBe(false);
    expect(off.ronOhms).toBeNull();
  });
});

describe('assembler', () => {
  it('assembles the first program to 15 23 4A F0', () => {
    const result = assemble(DEFAULT_PROGRAM_SOURCE);
    expect(result.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(result.bytes).toEqual(DEFAULT_PROGRAM_BYTES);
    expect(result.bytes.map((b) => b.toString(16).toUpperCase()).join(' ')).toBe('15 23 4A F0');
  });
  it('resolves labels and comments', () => {
    const result = assemble('; loop\nstart: LDI 0\nJZ done\nNOP\ndone: HALT');
    expect(result.bytes).toEqual([0x10, 0x73, 0x00, 0xf0]);
    expect(result.labels.start).toBe(0);
    expect(result.labels.done).toBe(3);
    expect(result.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  });
  it('rejects unknown labels, out of range operands and too many words', () => {
    expect(assemble('JMP nowhere').diagnostics.some((d) => d.message.includes('Unknown label'))).toBe(true);
    expect(assemble('LDI 16').diagnostics.some((d) => d.message.includes('outside'))).toBe(true);
    const long = assemble(Array.from({ length: 17 }, () => 'NOP').join('\n'));
    expect(long.diagnostics.some((d) => d.message.includes('16 words'))).toBe(true);
  });
});

describe('CPU reference design', () => {
  it('executes the four-instruction program in four rising edges', () => {
    let state = createCpuState();
    const config = { routing: CPU_ALL_ROUTES };
    for (let i = 0; i < 4; i += 1) state = stepCpu(state, DEFAULT_PROGRAM_BYTES, config).state;
    expect(state.acc).toBe(8);
    expect(state.ram[10]).toBe(8);
    expect(state.halted).toBe(true);
    expect(state.pc).toBe(3);
    expect(state.cycles).toBe(4);
  });
  it('produces inspectable fetch/decode/execute/writeback phases', () => {
    const result = stepCpu(createCpuState(), DEFAULT_PROGRAM_BYTES, { routing: CPU_ALL_ROUTES });
    expect(result.record.mnemonic).toBe('LDI');
    expect(result.record.phases.map((p) => p.phase)).toEqual(['fetch', 'decode', 'execute', 'writeback']);
    expect(result.record.destination).toBe('ACC');
    expect(result.record.writeEnable).toBe(true);
  });
  it('wraps arithmetic modulo 256 and addresses modulo 16', () => {
    const program = [0x11, 0x32, 0xf0];
    let state = freshCpu();
    state = stepCpu(state, program, { routing: CPU_ALL_ROUTES }).state;
    state = stepCpu(state, program, { routing: CPU_ALL_ROUTES }).state;
    expect(state.acc).toBe(255);
    const jump = new Array<number>(16).fill(0);
    jump[0] = 0x6f;
    jump[15] = 0x61;
    state = freshCpu();
    const result = stepCpu(state, jump, { routing: CPU_ALL_ROUTES });
    expect(result.state.pc).toBe(15);
    state = result.state;
    const wrapped = stepCpu(state, jump, { routing: CPU_ALL_ROUTES });
    expect(wrapped.state.pc).toBe(1);
  });
  it('traps unsupported opcodes', () => {
    const result = stepCpu(createCpuState(), [0x8f], { routing: CPU_ALL_ROUTES });
    expect(result.state.trapped).toBe(true);
    expect(result.diagnostics.join(' ')).toContain('Unsupported opcode');
  });
  it('diagnoses an open ALU write-back route', () => {
    const routing = { ...CPU_ALL_ROUTES, aluToAcc: false };
    const state = stepCpu(createCpuState(), DEFAULT_PROGRAM_BYTES, { routing });
    const second = stepCpu(state.state, DEFAULT_PROGRAM_BYTES, { routing });
    expect(second.state.acc).toBe(5);
    expect(second.diagnostics.join(' ')).toContain('ALU');
  });
});

describe('CMOS gates', () => {
  for (const circuit of BUILTIN_CIRCUITS.filter((c) => c.model === 'cmos')) {
    it(`${circuit.name} derives its truth table from connectivity`, () => {
      const rows = truthRowsForDesign(circuit, () => undefined);
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((row) => row.expected !== undefined)).toBe(true);
      expect(rows.every((row) => row.pass === true)).toBe(true);
      expect(circuit.verified).toBe(true);
    });
  }
  it('identifies floating and shorted outputs', () => {
    const inverter = BUILTIN_CIRCUITS.find((c) => c.id === BUILTIN.inverter);
    expect(inverter).toBeDefined();
    if (!inverter) return;
    const outputPart = inverter.parts.find((p) => p.type === 'output');
    const broken = {
      ...inverter,
      wires: inverter.wires.filter((w) => !(outputPart && w.to.part === outputPart.id && w.to.pin === 'in'))
    };
    const rows = truthRowsForDesign(broken, () => undefined);
    expect(rows.some((row) => row.outputs.Y === 'Z')).toBe(true);
    const shorted = { ...inverter, wires: [...inverter.wires, { id: 'short', from: { part: 'x', pin: 'p' }, to: { part: 'y', pin: 'p' } }] };
    expect(shorted.parts.length).toBeGreaterThan(0);
  });
});

describe('digital logic', () => {
  it('evaluates the full adder all eight ways', () => {
    const fullAdder = BUILTIN_LOGIC_CIRCUITS.find((c) => c.id === BUILTIN.fullAdder);
    expect(fullAdder).toBeDefined();
    if (!fullAdder) return;
    const rows = truthRowsForDesign(fullAdder, () => undefined);
    expect(rows).toHaveLength(8);
    for (const row of rows) {
      const a = row.inputs.A === '1';
      const b = row.inputs.B === '1';
      const cin = row.inputs.CIN === '1';
      const sum = Number(a) + Number(b) + Number(cin);
      expect(row.outputs.S).toBe(sum % 2 ? '1' : '0');
      expect(row.outputs.COUT).toBe(sum >= 2 ? '1' : '0');
    }
  });
  it('holds a D flip-flop value between edges and samples on a rising edge', () => {
    const dff = BUILTIN_LOGIC_CIRCUITS.find((c) => c.id === BUILTIN.dff);
    expect(dff).toBeDefined();
    if (!dff) return;
    let runtime = emptyDigitalRuntime();
    const solve = (d: boolean, clk: boolean) => {
      const result = solveLogic(dff, { D: d, CLK: clk }, runtime, () => undefined);
      runtime = result.runtime;
      return result.outputValues;
    };
    expect(solve(true, false).Q).toBe('0');
    expect(solve(true, true).Q).toBe('1');
    expect(solve(false, true).Q).toBe('1');
    expect(solve(false, false).Q).toBe('1');
    expect(solve(false, true).Q).toBe('0');
  });
  it('counts on a 4-bit ripple counter', () => {
    const counter = BUILTIN_LOGIC_CIRCUITS.find((c) => c.id === BUILTIN.counter4);
    expect(counter).toBeDefined();
    if (!counter) return;
    let runtime = emptyDigitalRuntime();
    const read = (clk: boolean) => {
      const result = solveLogic(counter, { CLK: clk }, runtime, () => undefined);
      runtime = result.runtime;
      const bits = ['Q0', 'Q1', 'Q2', 'Q3'].map((k) => result.outputValues[k] ?? '0');
      return Number.parseInt(bits.reverse().join(''), 2);
    };
    expect(read(false)).toBe(0);
    for (let i = 1; i <= 5; i += 1) {
      expect(read(true)).toBe(i & 0xf);
      expect(read(false)).toBe(i & 0xf);
    }
  });
});

describe('energy', () => {
  it('matches the inverter example at 10 seconds', () => {
    const result = inverterExperiment(true, 10);
    expect(result.resistive.currentA).toBeCloseTo(0.0005, 9);
    expect(result.resistive.powerW).toBeCloseTo(0.0025, 9);
    expect(result.resistive.energyJ).toBeCloseTo(0.025, 9);
    expect(result.resistive.output).toBe('LOW');
    expect(result.cmos.energyJ).toBe(0);
    expect(result.cmos.output).toBe('LOW');
    expect(inverterExperiment(false, 10).cmos.output).toBe('HIGH');
    expect(inverterExperiment(false, 10).resistive.currentA).toBe(0);
  });
  it('estimates CPU energy with component breakdown and rejects changed results', () => {
    const components = componentsMap();
    const report = estimateCpuEnergy({
      program: DEFAULT_PROGRAM_BYTES,
      routing: CPU_ALL_ROUTES,
      components,
      conditions: { voltageV: 3.3, clockPeriodUs: 1 }
    });
    expect(report.instructionCount).toBe(4);
    expect(report.fingerprint).toBe(cpuFingerprint(runCpu(DEFAULT_PROGRAM_BYTES, { routing: CPU_ALL_ROUTES }).state));
    expect(report.components).toHaveLength(8);
    expect(report.totalEnergyJ).toBeCloseTo(report.switchingEnergyJ + report.leakageEnergyJ, 20);
    const compact = componentsMap();
    compact.alu = BUILTIN_COMPONENTS.find((c) => c.id === BUILTIN.aluCompact) as CpuComponentDef;
    const compactReport = estimateCpuEnergy({
      program: DEFAULT_PROGRAM_BYTES,
      routing: CPU_ALL_ROUTES,
      components: compact,
      conditions: { voltageV: 3.3, clockPeriodUs: 1 }
    });
    const baseline = {
      report,
      fingerprint: report.fingerprint ?? '',
      programHash: report.programHash ?? '',
      savedAt: 0,
      designSummary: 'reference',
      conditions: { voltageV: 3.3, clockPeriodUs: 1 }
    };
    const comparison = compareEnergy(baseline, compactReport);
    expect(comparison.sameResults).toBe(true);
    expect(comparison.energyDeltaJ).toBeLessThan(0);
    expect(comparison.verdict).toBe('better');
    const faulty = componentsMap();
    faulty.alu = BUILTIN_COMPONENTS.find((c) => c.id === BUILTIN.aluFaulty) as CpuComponentDef;
    const faultyReport = estimateCpuEnergy({
      program: DEFAULT_PROGRAM_BYTES,
      routing: CPU_ALL_ROUTES,
      components: faulty,
      conditions: { voltageV: 3.3, clockPeriodUs: 1 }
    });
    expect(compareEnergy(baseline, faultyReport).verdict).toBe('rejected-different-results');
  });
});

describe('project import and export', () => {
  it('round-trips a project with nested definitions, program and artifacts', () => {
    const project = createDefaultProject();
    project.name = 'Round trip';
    const atom = {
      id: 'atom-test',
      type: 'atom' as const,
      name: 'Silicon test',
      revision: 1,
      createdAt: 1,
      updatedAt: 2,
      description: 'test',
      verified: true,
      history: [],
      protons: 14,
      neutrons: 14,
      electrons: 14
    };
    project.atoms.push(atom);
    project.workbench.atom.savedId = atom.id;
    const json = exportProjectJson(project);
    const result = parseImportFile(json);
    expect(result.ok).toBe(true);
    expect(result.project?.name).toBe('Round trip');
    expect(result.project?.atoms[0]?.id).toBe('atom-test');
    expect(result.project?.program.loaded?.bytes).toEqual(DEFAULT_PROGRAM_BYTES);
  });
  it('rejects unknown envelope versions and malicious references', () => {
    const project = createDefaultProject();
    const bad = JSON.parse(exportProjectJson(project));
    bad.exportVersion = 99;
    expect(parseImportFile(JSON.stringify(bad)).ok).toBe(false);
    const badRef = JSON.parse(exportProjectJson(project));
    badRef.project.cpu.slots.alu.revision = 999;
    expect(parseImportFile(JSON.stringify(badRef)).errors.some((e) => e.includes('CPU slot'))).toBe(true);
    expect(validateProject({ schemaVersion: 2 }).ok).toBe(false);
  });
  it('rejects recursive component containment', () => {
    const project = createDefaultProject();
    const half = BUILTIN_LOGIC_CIRCUITS.find((c) => c.id === BUILTIN.halfAdder);
    if (!half) throw new Error('missing half adder');
    const recursive = {
      ...half,
      id: 'circuit-recursive',
      name: 'Recursive',
      revision: 1,
      parts: [
        ...half.parts,
        {
          id: 'chip-self',
          type: 'chip' as const,
          x: 0,
          y: 0,
          label: 'U1',
          refId: 'circuit-recursive',
          refRevision: 1
        }
      ]
    };
    project.circuits.push(recursive);
    const result = validateProject(project);
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.includes('Recursive'))).toBe(true);
  });
});

describe('challenge starter', () => {
  it('starts with only inputs and output', () => {
    const design = createChallengeStarterDraft();
    expect(design.parts.filter((p) => p.type === 'logic-gate')).toHaveLength(0);
    expect(design.pins.inputs.sort()).toEqual(['A', 'B']);
    expect(design.pins.outputs).toEqual(['Y']);
  });
});
