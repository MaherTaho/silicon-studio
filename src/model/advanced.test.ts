import { describe, expect, it } from 'vitest';
import { BUILTIN } from './constants';
import { BUILTIN_CIRCUITS, CircuitBuilder } from './builtinCircuits';
import { BUILTIN_COMPONENTS } from './builtinArtifacts';
import { findCircuit, findComponent } from './catalog';
import { checkEnergyBudget, checkFourNandXor, simulateHoldChallenge } from './challenge';
import { currentCpuReport } from './cpuBenchmark';
import { createDefaultProject } from './defaultProject';
import { emptyDigitalRuntime, solveDigital } from './logic';
import type { CircuitDesign, CpuComponentDef, SignalValue } from './types';
import { cloneAsNewArtifact, renameRevision, saveRevision } from './versioning';

function builtinLookup(extra?: CircuitDesign) {
  return (id: string | undefined, revision: number | undefined): CircuitDesign | undefined => {
    if (extra && id === extra.id && revision === extra.revision) return extra;
    return BUILTIN_CIRCUITS.find((c) => c.id === id && c.revision === revision);
  };
}

function buildFourNandXor(): CircuitDesign {
  const b = new CircuitBuilder('challenge-test-xor', 'logic');
  const inputA = b.input('A', 60, 120);
  const inputB = b.input('B', 60, 240);
  const g1 = b.add('logic-gate', 300, 80, 'G1', { gateKind: 'NAND' });
  const g2 = b.add('logic-gate', 520, 80, 'G2', { gateKind: 'NAND' });
  const g3 = b.add('logic-gate', 300, 300, 'G3', { gateKind: 'NAND' });
  const g4 = b.add('logic-gate', 520, 300, 'G4', { gateKind: 'NAND' });
  const out = b.output('Y', 760, 190);
  b.wire({ part: inputA, pin: 'out' }, { part: g1, pin: 'a' });
  b.wire({ part: inputB, pin: 'out' }, { part: g1, pin: 'b' });
  b.wire({ part: inputA, pin: 'out' }, { part: g2, pin: 'a' });
  b.wire({ part: g1, pin: 'y' }, { part: g2, pin: 'b' });
  b.wire({ part: inputB, pin: 'out' }, { part: g3, pin: 'a' });
  b.wire({ part: g1, pin: 'y' }, { part: g3, pin: 'b' });
  b.wire({ part: g2, pin: 'y' }, { part: g4, pin: 'a' });
  b.wire({ part: g3, pin: 'y' }, { part: g4, pin: 'b' });
  b.wire({ part: g4, pin: 'y' }, { part: out, pin: 'in' });
  return b.finish({
    name: 'Four-NAND XOR test',
    description: 'test',
    targetGate: 'XOR',
    assumptions: []
  });
}

function buildChipTop(childId: string, inputs: string[], outputs: string[]): CircuitDesign {
  const b = new CircuitBuilder(`top-${childId}`, 'logic');
  const inputIds = inputs.map((label, index) => b.input(label, 60, 100 + index * 100));
  const chip = b.add('chip', 380, 200, 'U1', { refId: childId, refRevision: 1 });
  const outputIds = outputs.map((label, index) => b.output(label, 700, 130 + index * 100));
  inputs.forEach((label, index) => {
    const inputId = inputIds[index];
    if (inputId) b.wire({ part: inputId, pin: 'out' }, { part: chip, pin: `in:${label}` });
  });
  outputs.forEach((label, index) => {
    const outputId = outputIds[index];
    if (outputId) b.wire({ part: chip, pin: `out:${label}` }, { part: outputId, pin: 'in' });
  });
  return b.finish({ name: `Top ${childId}`, description: 'test', assumptions: [] });
}

describe('hierarchical reusable components', () => {
  it('evaluates a built-in half adder used as a chip', () => {
    const top = buildChipTop(BUILTIN.halfAdder, ['A', 'B'], ['S', 'C']);
    const lookup = builtinLookup(top);
    for (const a of [false, true]) {
      for (const b of [false, true]) {
        const result = solveDigital(top, { A: a, B: b }, emptyDigitalRuntime(), lookup);
        const sum = (Number(a) + Number(b)) % 2;
        const carry = Number(a) + Number(b) >= 2;
        expect(result.outputValues.S).toBe(sum ? '1' : '0');
        expect(result.outputValues.C).toBe(carry ? '1' : '0');
      }
    }
  });

  it('runs a clocked child chip with independent state', () => {
    const top = buildChipTop(BUILTIN.dff, ['D', 'CLK'], ['Q', 'QB']);
    const lookup = builtinLookup(top);
    let runtime = emptyDigitalRuntime();
    const read = (d: boolean, clk: boolean) => {
      const result = solveDigital(top, { D: d, CLK: clk }, runtime, lookup);
      runtime = result.runtime;
      return result.outputValues.Q as SignalValue;
    };
    expect(read(true, false)).toBe('0');
    expect(read(true, true)).toBe('1');
    expect(read(false, true)).toBe('1');
    expect(read(false, false)).toBe('1');
    expect(read(false, true)).toBe('0');
  });
});

describe('clocked storage', () => {
  it('samples two flip-flops together on one rising clock edge', () => {
    const b = new CircuitBuilder('two-ff-test', 'logic');
    const d1 = b.input('D1', 60, 100);
    const d2 = b.input('D2', 60, 200);
    const clk = b.input('CLK', 60, 300);
    const ff1 = b.add('dff', 360, 100, 'FF1');
    const ff2 = b.add('dff', 360, 220, 'FF2');
    const q1 = b.output('Q1', 650, 100);
    const q2 = b.output('Q2', 650, 220);
    b.wire({ part: d1, pin: 'out' }, { part: ff1, pin: 'd' });
    b.wire({ part: d2, pin: 'out' }, { part: ff2, pin: 'd' });
    b.wire({ part: clk, pin: 'out' }, { part: ff1, pin: 'clk' });
    b.wire({ part: clk, pin: 'out' }, { part: ff2, pin: 'clk' });
    b.wire({ part: ff1, pin: 'q' }, { part: q1, pin: 'in' });
    b.wire({ part: ff2, pin: 'q' }, { part: q2, pin: 'in' });
    const design = b.finish({ name: 'Two FF', description: 'test', assumptions: [] });
    let runtime = emptyDigitalRuntime();
    const solve = (values: Record<string, boolean>) => {
      const result = solveDigital(design, values, runtime, () => undefined);
      runtime = result.runtime;
      return result.outputValues;
    };
    expect(solve({ D1: true, D2: false, CLK: false })).toMatchObject({ Q1: '0', Q2: '0' });
    expect(solve({ D1: true, D2: true, CLK: true })).toMatchObject({ Q1: '1', Q2: '1' });
    expect(solve({ D1: false, D2: false, CLK: true })).toMatchObject({ Q1: '1', Q2: '1' });
  });

  it('holds a register when write enable is low', () => {
    const b = new CircuitBuilder('hold-reg-test', 'logic');
    const d = b.input('D', 80, 100);
    const we = b.input('WE', 80, 200);
    const clk = b.input('CLK', 80, 300);
    const reg = b.add('register', 380, 200);
    const q = b.output('Q', 680, 200);
    b.wire({ part: d, pin: 'out' }, { part: reg, pin: 'd' });
    b.wire({ part: we, pin: 'out' }, { part: reg, pin: 'we' });
    b.wire({ part: clk, pin: 'out' }, { part: reg, pin: 'clk' });
    b.wire({ part: reg, pin: 'q' }, { part: q, pin: 'in' });
    const design = b.finish({ name: 'Register', description: 'test', assumptions: [] });
    let runtime = emptyDigitalRuntime();
    const solve = (values: Record<string, boolean>) => {
      const result = solveDigital(design, values, runtime, () => undefined);
      runtime = result.runtime;
      return result.outputValues;
    };
    expect(solve({ D: true, WE: true, CLK: false }).Q).toBe('0');
    expect(solve({ D: true, WE: true, CLK: true }).Q).toBe('1');
    expect(solve({ D: false, WE: true, CLK: false }).Q).toBe('1');
    expect(solve({ D: false, WE: false, CLK: true }).Q).toBe('1');
  });
});

describe('challenges', () => {
  it('accepts exactly four NAND blocks that compute XOR', () => {
    const design = buildFourNandXor();
    const check = checkFourNandXor(design);
    expect(check.passed).toBe(true);
    expect(check.detail).toContain('four NAND');
  });

  it('rejects a non-NAND or incomplete implementation', () => {
    const design = buildFourNandXor();
    const withAnd = {
      ...design,
      parts: design.parts.map((part, index) => (index === 2 ? { ...part, gateKind: 'AND' as const } : part))
    };
    expect(checkFourNandXor(withAnd).passed).toBe(false);
    const three = { ...design, parts: design.parts.filter((part) => !(part.type === 'logic-gate' && part.label === 'G4')) };
    expect(checkFourNandXor(three).passed).toBe(false);
  });

  it('demonstrates hold through three pulses with write disabled', () => {
    const result = simulateHoldChallenge();
    expect(result.checkPassed).toBe(true);
    expect(result.sequence).toEqual([true, true, true]);
  });

  it('passes the energy challenge only when the result is preserved and energy falls', () => {
    const project = createDefaultProject();
    const baseline = currentCpuReport(project);
    expect(baseline).toBeDefined();
    if (!baseline) return;
    project.energy.baseline = {
      report: baseline,
      fingerprint: baseline.fingerprint ?? '',
      programHash: baseline.programHash ?? '',
      savedAt: 1,
      designSummary: 'reference',
      conditions: { ...project.energy.conditions }
    };
    const compact = BUILTIN_COMPONENTS.find((c) => c.id === BUILTIN.aluCompact);
    if (!compact) throw new Error('compact ALU missing');
    project.cpu.slots.alu = { id: compact.id, revision: compact.revision, name: compact.name, origin: 'built-in' };
    expect(checkEnergyBudget(project).passed).toBe(true);
    const faulty = BUILTIN_COMPONENTS.find((c) => c.id === BUILTIN.aluFaulty);
    if (!faulty) throw new Error('faulty ALU missing');
    project.cpu.slots.alu = { id: faulty.id, revision: faulty.revision, name: faulty.name, origin: 'built-in' };
    expect(checkEnergyBudget(project).passed).toBe(false);
  });
});

describe('historical revision resolution', () => {
  it('resolves an older component revision from immutable history', () => {
    const project = createDefaultProject();
    const base = BUILTIN_COMPONENTS.find((c) => c.id === BUILTIN.aluReference) as CpuComponentDef;
    const rev1Fields = {
      type: 'component' as const,
      componentKind: base.componentKind,
      bitWidth: base.bitWidth,
      gateCount: base.gateCount,
      transistorCount: base.transistorCount,
      areaUnits: base.areaUnits,
      capacitanceFfPerBit: base.capacitanceFfPerBit,
      leakageNa: base.leakageNa,
      criticalPathNs: base.criticalPathNs,
      operations: base.operations,
      tests: [],
      assumptions: []
    };
    const rev1 = saveRevision<CpuComponentDef>(undefined, rev1Fields, { name: 'History ALU', description: 'v1', verified: true });
    const rev2 = saveRevision<CpuComponentDef>(rev1, { ...rev1Fields, capacitanceFfPerBit: 7 }, { name: 'History ALU', description: 'v2', verified: true });
    project.components.push(rev2);
    const resolvedOld = findComponent(project, { id: rev2.id, revision: 1, name: rev2.name, origin: 'personal' });
    expect(resolvedOld?.revision).toBe(1);
    expect(resolvedOld?.capacitanceFfPerBit).toBe(base.capacitanceFfPerBit);
    expect(rev2.capacitanceFfPerBit).toBe(7);
  });

  it('duplicates with a fresh id and renames as a new immutable revision', () => {
    const base = BUILTIN_COMPONENTS.find((c) => c.id === BUILTIN.aluReference) as CpuComponentDef;
    const copy = cloneAsNewArtifact(base, 'My ALU');
    expect(copy.id).not.toBe(base.id);
    expect(copy.name).toBe('My ALU');
    expect(copy.revision).toBe(1);
    expect(copy.history).toHaveLength(0);
    const renamed = renameRevision(copy, 'Renamed ALU');
    expect(renamed.id).toBe(copy.id);
    expect(renamed.name).toBe('Renamed ALU');
    expect(renamed.revision).toBe(2);
    expect(renamed.history).toHaveLength(1);
    expect(renamed.capacitanceFfPerBit).toBe(base.capacitanceFfPerBit);
  });

  it('resolves an older circuit revision from immutable history', () => {
    const project = createDefaultProject();
    const half = BUILTIN_CIRCUITS.find((c) => c.id === BUILTIN.halfAdder);
    if (!half) throw new Error('half adder missing');
    const rev1 = saveRevision<CircuitDesign>(undefined, {
      type: 'circuit' as const,
      model: 'logic' as const,
      parts: half.parts.map((p) => ({ ...p })),
      wires: half.wires.map((w) => ({ ...w, from: { ...w.from }, to: { ...w.to } })),
      pins: { inputs: [...half.pins.inputs], outputs: [...half.pins.outputs] },
      tests: [],
      assumptions: [...half.assumptions]
    }, { name: 'History Adder', description: 'v1', verified: true });
    const rev2 = saveRevision<CircuitDesign>(rev1, {
      type: 'circuit' as const,
      model: 'logic' as const,
      parts: rev1.parts.map((p) => ({ ...p })),
      wires: rev1.wires.map((w) => ({ ...w, from: { ...w.from }, to: { ...w.to } })),
      pins: { inputs: [...rev1.pins.inputs], outputs: [...rev1.pins.outputs] },
      tests: [],
      assumptions: [...rev1.assumptions],
      targetGate: 'XOR'
    }, { name: 'History Adder', description: 'v2', verified: true });
    project.circuits.push(rev2);
    expect(findCircuit(project, rev2.id, 1)?.targetGate).toBeUndefined();
    expect(findCircuit(project, rev2.id, 2)?.targetGate).toBe('XOR');
  });
});
