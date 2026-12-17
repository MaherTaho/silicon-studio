import type { CircuitDesign, GateKind, SignalValue, TruthRow } from './types';
import { solveCmos, type CmosDiagnostic } from './cmos';
import {
  containsSequential,
  emptyDigitalRuntime,
  solveDigital,
  type CircuitLookup,
  type DigitalDiagnostic,
  type DigitalRuntime
} from './logic';
import { binary } from './util';

export interface GateExpectation {
  inputs: string[];
  output: string;
}

export function expectedGateOutput(kind: GateKind, values: boolean[]): boolean {
  const a = values[0] ?? false;
  const b = values[1] ?? false;
  switch (kind) {
    case 'NOT':
      return !a;
    case 'AND':
      return a && b;
    case 'NAND':
      return !(a && b);
    case 'OR':
      return a || b;
    case 'NOR':
      return !(a || b);
    case 'XOR':
      return a !== b;
    case 'XNOR':
      return a === b;
  }
}

export function truthRowsForDesign(design: CircuitDesign, lookup: CircuitLookup): TruthRow[] {
  const inputs = [...design.pins.inputs].sort();
  const outputs = [...design.pins.outputs].sort();
  if (inputLabelsTooMany(inputs.length)) return [];
  if (design.model === 'logic' && containsSequential(design, lookup)) return [];
  if (design.model === 'cmos') {
    const inputParts = design.parts.filter((p) => p.type === 'input');
    const rows: TruthRow[] = [];
    for (let combo = 0; combo < 2 ** inputs.length; combo += 1) {
      const inputRecord: Record<string, string> = {};
      const cmosInputs: Record<string, boolean> = {};
      const boolValues: boolean[] = [];
      inputs.forEach((label, index) => {
        const value = ((combo >> (inputs.length - 1 - index)) & 1) === 1;
        inputRecord[label] = value ? '1' : '0';
        boolValues.push(value);
        const part = inputParts.find((p) => p.label === label);
        for (const candidate of inputParts) {
          if (candidate.id === part?.id) cmosInputs[candidate.id] = value;
        }
      });
      const result = solveCmos(design, cmosInputs);
      const outputRecord: Record<string, string> = {};
      for (const label of outputs) outputRecord[label] = result.outputValues[label] ?? 'Z';
      const row: TruthRow = { inputs: inputRecord, outputs: outputRecord };
      if (design.targetGate && outputs.length === 1 && inputs.length >= 1) {
        const expected = expectedGateOutput(design.targetGate, boolValues) ? '1' : '0';
        row.expected = expected;
        row.pass = outputRecord[outputs[0] ?? ''] === expected;
      }
      rows.push(row);
    }
    return rows;
  }
  const rows: TruthRow[] = [];
  for (let combo = 0; combo < 2 ** inputs.length; combo += 1) {
    const inputRecord: Record<string, string> = {};
    const boolInputs: Record<string, boolean> = {};
    const boolValues: boolean[] = [];
    inputs.forEach((label, index) => {
      const value = ((combo >> (inputs.length - 1 - index)) & 1) === 1;
      inputRecord[label] = value ? '1' : '0';
      boolInputs[label] = value;
      boolValues.push(value);
    });
    const result = solveDigital(design, boolInputs, emptyDigitalRuntime(), lookup);
    const outputRecord: Record<string, string> = {};
    for (const label of outputs) outputRecord[label] = result.outputValues[label] ?? 'Z';
    const row: TruthRow = { inputs: inputRecord, outputs: outputRecord };
    if (design.targetGate && outputs.length === 1 && inputs.length >= 1) {
      const expected = expectedGateOutput(design.targetGate, boolValues) ? '1' : '0';
      row.expected = expected;
      row.pass = outputRecord[outputs[0] ?? ''] === expected;
    }
    rows.push(row);
  }
  return rows;
}

function inputLabelsTooMany(count: number): boolean {
  return count > 8;
}

export interface CircuitSimulation {
  pinStates: Record<string, SignalValue>;
  outputValues: Record<string, SignalValue>;
  diagnostics: Array<CmosDiagnostic | DigitalDiagnostic>;
  stable: boolean;
  runtime: DigitalRuntime;
}

export function simulateCircuit(
  design: CircuitDesign,
  inputValues: Record<string, boolean>,
  lookup: CircuitLookup,
  runtime?: DigitalRuntime
): CircuitSimulation {
  if (design.model === 'cmos') {
    const cmosInputs: Record<string, boolean> = {};
    for (const part of design.parts) {
      if (part.type === 'input') cmosInputs[part.id] = inputValues[part.label] ?? false;
    }
    const result = solveCmos(design, cmosInputs);
    return {
      pinStates: result.pinStates,
      outputValues: result.outputValues,
      diagnostics: result.diagnostics,
      stable: result.stable,
      runtime: emptyDigitalRuntime()
    };
  }
  const result = solveDigital(design, inputValues, runtime ?? emptyDigitalRuntime(), lookup);
  return {
    pinStates: result.pinStates,
    outputValues: result.outputValues,
    diagnostics: result.diagnostics,
    stable: result.stable,
    runtime: result.runtime
  };
}

export function defaultInputValues(design: CircuitDesign, value = false): Record<string, boolean> {
  const values: Record<string, boolean> = {};
  for (const label of design.pins.inputs) values[label] = value;
  return values;
}

export function rowInputLabel(row: TruthRow): string {
  return Object.entries(row.inputs)
    .map(([key, value]) => `${key}=${value}`)
    .join(' ');
}

export function valueText(value: string): string {
  switch (value) {
    case '1':
      return '1';
    case '0':
      return '0';
    case 'X':
      return 'X';
    case 'Z':
      return 'Z';
    default:
      return value;
  }
}

export function binaryBus(values: Record<string, string>, labels: string[]): string {
  let word = 0;
  labels.forEach((label, index) => {
    if (values[label] === '1') word |= 1 << (labels.length - 1 - index);
  });
  return binary(word, labels.length);
}
