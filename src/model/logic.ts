import type { CircuitDesign, CircuitPart, GateKind, SignalValue } from './types';
import { getPartPins } from './circuitGeometry';
import { solveCmos } from './cmos';

export type DigitalInputs = Record<string, boolean | SignalValue>;

export interface SeqState {
  q: boolean;
  lastClock: boolean;
  initialized: boolean;
}

export interface DigitalRuntime {
  seq: Record<string, SeqState>;
  chips: Record<string, DigitalRuntime>;
}

export interface DigitalDiagnostic {
  code:
    | 'conflict'
    | 'short'
    | 'unknown-gate'
    | 'unsupported'
    | 'oscillation'
    | 'floating'
    | 'missing-chip'
    | 'cycle'
    | 'duplicate-label'
    | 'unknown-seq-input'
    | 'invalid-wire';
  severity: 'error' | 'warning';
  message: string;
  partIds: string[];
}

export interface DigitalResult {
  pinStates: Record<string, SignalValue>;
  outputValues: Record<string, SignalValue>;
  diagnostics: DigitalDiagnostic[];
  stable: boolean;
  runtime: DigitalRuntime;
}

export interface CircuitLookup {
  (refId: string | undefined, revision: number | undefined): CircuitDesign | undefined;
}

export function emptyDigitalRuntime(): DigitalRuntime {
  return { seq: {}, chips: {} };
}

function cloneRuntime(runtime: DigitalRuntime): DigitalRuntime {
  const seq: Record<string, SeqState> = {};
  for (const [id, state] of Object.entries(runtime.seq)) seq[id] = { ...state };
  const chips: Record<string, DigitalRuntime> = {};
  for (const [id, child] of Object.entries(runtime.chips)) chips[id] = cloneRuntime(child);
  return { seq, chips };
}

export function logicalHigh(value: SignalValue | boolean | undefined): boolean | undefined {
  if (value === true || value === '1') return true;
  if (value === false || value === '0') return false;
  return undefined;
}

export function normalizeSignal(value: boolean | SignalValue | undefined): SignalValue {
  if (value === true || value === '1') return '1';
  if (value === false || value === '0') return '0';
  if (value === 'X') return 'X';
  return 'Z';
}

function invertSignal(v: SignalValue): SignalValue {
  if (v === '1') return '0';
  if (v === '0') return '1';
  return 'X';
}

export function evalGate(kind: GateKind, a: SignalValue | undefined, b: SignalValue | undefined): SignalValue {
  const av = a ?? 'Z';
  const bv = b ?? 'Z';
  switch (kind) {
    case 'NOT':
      return av === '0' ? '1' : av === '1' ? '0' : 'X';
    case 'AND':
      if (av === '0' || bv === '0') return '0';
      if (av === '1' && bv === '1') return '1';
      return 'X';
    case 'NAND': {
      if (av === '0' || bv === '0') return '1';
      if (av === '1' && bv === '1') return '0';
      return 'X';
    }
    case 'OR':
      if (av === '1' || bv === '1') return '1';
      if (av === '0' && bv === '0') return '0';
      return 'X';
    case 'NOR':
      if (av === '1' || bv === '1') return '0';
      if (av === '0' && bv === '0') return '1';
      return 'X';
    case 'XOR':
      if ((av === '0' || av === '1') && (bv === '0' || bv === '1')) {
        return av === bv ? '0' : '1';
      }
      return 'X';
    case 'XNOR':
      if ((av === '0' || av === '1') && (bv === '0' || bv === '1')) {
        return av === bv ? '1' : '0';
      }
      return 'X';
  }
}

function pinKey(partId: string, pin: string): string {
  return `${partId}:${pin}`;
}

class UnionFind {
  private parent = new Map<string, string>();

  add(id: string): void {
    if (!this.parent.has(id)) this.parent.set(id, id);
  }

  find(id: string): string {
    const parent = this.parent.get(id);
    if (parent === undefined) {
      this.add(id);
      return id;
    }
    if (parent === id) return id;
    const root = this.find(parent);
    this.parent.set(id, root);
    return root;
  }

  union(a: string, b: string): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent.set(ra, rb);
  }
}

interface Driver {
  value: SignalValue;
  label: string;
  partId: string;
}

function isSequential(part: CircuitPart): boolean {
  return part.type === 'dff' || part.type === 'dlatch' || part.type === 'register';
}

export function containsSequential(
  design: CircuitDesign,
  lookup: CircuitLookup,
  visiting: Set<string> = new Set()
): boolean {
  if (visiting.has(design.id)) return false;
  visiting.add(design.id);
  for (const part of design.parts) {
    if (isSequential(part)) return true;
    if (part.type === 'chip') {
      const child = lookup(part.refId, part.refRevision);
      if (child && containsSequential(child, lookup, visiting)) return true;
    }
  }
  visiting.delete(design.id);
  return false;
}

interface ChildResolution {
  child?: CircuitDesign;
  error?: string;
}

function resolveChip(part: CircuitPart, lookup: CircuitLookup, stack: string[]): ChildResolution {
  if (!part.refId) return { error: 'Component instance has no referenced definition.' };
  const child = lookup(part.refId, part.refRevision);
  if (!child) {
    return { error: `Referenced component ${part.refId} rev ${part.refRevision ?? '?'} was not found.` };
  }
  if (stack.includes(child.id)) {
    return { error: `Recursive component containment: ${child.name} already appears in this hierarchy.` };
  }
  return { child };
}

export function solveDigital(
  design: CircuitDesign,
  inputs: DigitalInputs,
  runtimeInput: DigitalRuntime | undefined,
  lookup: CircuitLookup,
  stack: string[] = []
): DigitalResult {
  const diagnostics: DigitalDiagnostic[] = [];
  const runtime = cloneRuntime(runtimeInput ?? emptyDigitalRuntime());
  const nextStack = [...stack, design.id];
  let finalPinStates: Record<string, SignalValue> = {};
  let finalOutputValues: Record<string, SignalValue> = {};
  let finalStable = false;

  // Label and reference validation.
  const inputLabels = new Set<string>();
  const outputLabels = new Set<string>();
  const dupInputs = new Set<string>();
  const dupOutputs = new Set<string>();
  for (const part of design.parts) {
    if (part.type === 'input') {
      if (inputLabels.has(part.label)) dupInputs.add(part.label);
      inputLabels.add(part.label);
    }
    if (part.type === 'output') {
      if (outputLabels.has(part.label)) dupOutputs.add(part.label);
      outputLabels.add(part.label);
    }
  }
  if (dupInputs.size > 0) {
    diagnostics.push({
      code: 'duplicate-label',
      severity: 'error',
      message: `Duplicate input labels: ${[...dupInputs].join(', ')}.`,
      partIds: design.parts.filter((p) => p.type === 'input' && dupInputs.has(p.label)).map((p) => p.id)
    });
  }
  if (dupOutputs.size > 0) {
    diagnostics.push({
      code: 'duplicate-label',
      severity: 'error',
      message: `Duplicate output labels: ${[...dupOutputs].join(', ')}.`,
      partIds: design.parts.filter((p) => p.type === 'output' && dupOutputs.has(p.label)).map((p) => p.id)
    });
  }

  // Resolve children and pins.
  const childByPart = new Map<string, CircuitDesign>();
  const chipPins = new Map<string, ReturnType<typeof getPartPins>>();
  for (const part of design.parts) {
    if (part.type !== 'chip') continue;
    const resolution = resolveChip(part, lookup, nextStack.slice(0, -1));
    if (resolution.error || !resolution.child) {
      diagnostics.push({
        code: resolution.error?.startsWith('Recursive') ? 'cycle' : 'missing-chip',
        severity: 'error',
        message: `${part.label}: ${resolution.error ?? 'Missing child component.'}`,
        partIds: [part.id]
      });
      chipPins.set(part.id, []);
      continue;
    }
    childByPart.set(part.id, resolution.child);
    chipPins.set(part.id, getPartPins(part, resolution.child));
  }

  const allPins = new Map<string, string>();
  for (const part of design.parts) {
    const pins = part.type === 'chip' ? chipPins.get(part.id) ?? [] : getPartPins(part);
    for (const pin of pins) {
      allPins.set(pinKey(part.id, pin.key), pin.key);
    }
  }

  const uf = new UnionFind();
  for (const key of allPins.keys()) uf.add(key);
  for (const wire of design.wires) {
    const a = pinKey(wire.from.part, wire.from.pin);
    const b = pinKey(wire.to.part, wire.to.pin);
    if (!allPins.has(a) || !allPins.has(b)) {
      diagnostics.push({
        code: 'invalid-wire',
        severity: 'error',
        message: `A wire endpoint references a missing pin (${wire.from.part}:${wire.from.pin} → ${wire.to.part}:${wire.to.pin}).`,
        partIds: [wire.from.part, wire.to.part]
      });
      continue;
    }
    uf.union(a, b);
  }
  const roots = new Set<string>();
  for (const key of allPins.keys()) roots.add(uf.find(key));

  const rootOf = (partId: string, pin: string): string => uf.find(pinKey(partId, pin));

  // Ensure default sequential state for every sequential part.
  for (const part of design.parts) {
    if (isSequential(part) && !runtime.seq[part.id]) {
      runtime.seq[part.id] = { q: false, lastClock: false, initialized: false };
    }
  }
  const seq = runtime.seq;
  const chipRuntimes = runtime.chips;

  const unknownWarnings = new Set<string>();
  let latestConflicts: DigitalDiagnostic[] = [];
  let latestNetValues = new Map<string, SignalValue>();
  let networkConverged = true;
  let eventRounds = 0;
  const maxEventRounds = 32;
  let eventLoopExceeded = false;

  const getNet = (values: Map<string, SignalValue>, partId: string, pin: string): SignalValue =>
    values.get(rootOf(partId, pin)) ?? 'Z';

  while (eventRounds < maxEventRounds) {
    eventRounds += 1;
    let netValues = new Map<string, SignalValue>();
    let networkStable = false;
    let previousSignature = '';
    for (let iterations = 0; iterations < 48; iterations += 1) {
      const drivers = new Map<string, Driver[]>();
      const addDriver = (partId: string, pin: string, value: SignalValue, label: string) => {
        const root = rootOf(partId, pin);
        const list = drivers.get(root) ?? [];
        list.push({ value, label, partId });
        drivers.set(root, list);
      };

      // Primary inputs.
      for (const part of design.parts) {
        if (part.type !== 'input') continue;
        const raw = inputs[part.label];
        const value = raw === undefined ? 'Z' : normalizeSignal(raw);
        if (raw !== undefined) addDriver(part.id, 'out', value, `IN ${part.label}`);
      }

      // Sequential outputs.
      for (const part of design.parts) {
        if (!isSequential(part)) continue;
        const state = seq[part.id] ?? { q: false, lastClock: false, initialized: false };
        const qSig: SignalValue = state.q ? '1' : '0';
        if (part.type === 'dff' || part.type === 'dlatch') {
          addDriver(part.id, 'q', qSig, `${part.label}.Q`);
          addDriver(part.id, 'qb', invertSignal(qSig), `${part.label}.Q̄`);
        } else {
          addDriver(part.id, 'q', qSig, `${part.label}.Q`);
        }
      }

      // Combinational gates.
      for (const part of design.parts) {
        if (part.type !== 'logic-gate') continue;
        const kind = part.gateKind ?? 'NAND';
        const a = getNet(netValues, part.id, 'a');
        const b = kind === 'NOT' ? undefined : getNet(netValues, part.id, 'b');
        const out = evalGate(kind, a, b);
        addDriver(part.id, 'y', out, `${part.label}.Y`);
      }

      // Nested components. A saved CMOS gate from the Logic Gates Lab
      // is evaluated by the transistor solver and exposed as a chip.
      for (const part of design.parts) {
        if (part.type !== 'chip') continue;
        const child = childByPart.get(part.id);
        if (!child) continue;
        const childInputs: DigitalInputs = {};
        for (const label of child.pins.inputs) {
          childInputs[label] = getNet(netValues, part.id, `in:${label}`);
        }
        if (child.model === 'cmos') {
          const cmosInputs: Record<string, boolean> = {};
          for (const childPart of child.parts) {
            if (childPart.type !== 'input') continue;
            const value = childInputs[childPart.label];
            if (value === '1') cmosInputs[childPart.id] = true;
            else if (value === '0') cmosInputs[childPart.id] = false;
          }
          const cmosResult = solveCmos(child, cmosInputs);
          for (const label of child.pins.outputs) {
            addDriver(part.id, `out:${label}`, cmosResult.outputValues[label] ?? 'X', `${part.label}.${label}`);
          }
          continue;
        }
        const previousRuntime = chipRuntimes[part.id];
        const childResult = solveDigital(child, childInputs, previousRuntime, lookup, nextStack);
        chipRuntimes[part.id] = childResult.runtime;
        for (const label of child.pins.outputs) {
          const value = childResult.outputValues[label] ?? 'X';
          addDriver(part.id, `out:${label}`, value, `${part.label}.${label}`);
        }
        for (const diag of childResult.diagnostics) {
          const message = `${part.label} › ${diag.message}`;
          if (!diagnostics.some((d) => d.message === message)) {
            diagnostics.push({ ...diag, message, partIds: [...diag.partIds, part.id] });
          }
        }
      }

      const nextValues = new Map<string, SignalValue>();
      const conflictDiags: DigitalDiagnostic[] = [];
      for (const root of roots) {
        const list = drivers.get(root) ?? [];
        if (list.length === 0) {
          nextValues.set(root, 'Z');
          continue;
        }
        const values = list.map((d) => d.value);
        const known = values.filter((v) => v === '0' || v === '1');
        if (values.every((v) => v === values[0])) {
          nextValues.set(root, values[0] ?? 'Z');
        } else {
          nextValues.set(root, 'X');
        }
        if (known.includes('0') && known.includes('1')) {
          conflictDiags.push({
            code: 'conflict',
            severity: 'error',
            message: `Conflicting drivers on one net: ${list.map((d) => d.label).join(' and ')}.`,
            partIds: [...new Set(list.map((d) => d.partId))]
          });
        }
      }
      latestConflicts = conflictDiags;
      latestNetValues = nextValues;
      netValues = nextValues;
      const signature = [...roots]
        .sort()
        .map((root) => `${root}=${nextValues.get(root) ?? 'Z'}`)
        .join('|');
      if (signature === previousSignature) {
        networkStable = true;
        break;
      }
      previousSignature = signature;
    }

    if (!networkStable) {
      networkConverged = false;
      finalStable = false;
      break;
    }

    // Decide all edge/level updates from this settled pre-edge network.
    const nextSeq: Record<string, SeqState> = {};
    let qChanged = false;
    let clockChanged = false;
    for (const part of design.parts) {
      if (!isSequential(part)) continue;
      const old = seq[part.id] ?? { q: false, lastClock: false, initialized: false };
      const next = { ...old };
      const wasInitialized = old.initialized;
      if (!next.initialized) next.initialized = true;
      if (part.type === 'dlatch') {
        const en = getNet(latestNetValues, part.id, 'en');
        if (en === '1') {
          const d = getNet(latestNetValues, part.id, 'd');
          if (d === '1') next.q = true;
          else if (d === '0') next.q = false;
          else if (!unknownWarnings.has(`${part.id}:d`)) {
            unknownWarnings.add(`${part.id}:d`);
            diagnostics.push({
              code: 'unknown-seq-input',
              severity: 'warning',
              message: `${part.label}: D is unknown while transparent; the latch holds its old state.`,
              partIds: [part.id]
            });
          }
        }
      } else {
        const clock = getNet(latestNetValues, part.id, 'clk');
        if (!wasInitialized) {
          // Power-up observation establishes the current clock level without
          // inventing a rising edge. This matters for derived ripple clocks.
          next.lastClock = clock === '1';
        } else if (clock === '0') {
          next.lastClock = false;
        } else if (clock === '1') {
          const rising = !old.lastClock;
          next.lastClock = true;
          if (rising) {
            if (part.type === 'dff') {
              const d = getNet(latestNetValues, part.id, 'd');
              if (d === '1') next.q = true;
              else if (d === '0') next.q = false;
              else if (!unknownWarnings.has(`${part.id}:d`)) {
                unknownWarnings.add(`${part.id}:d`);
                diagnostics.push({
                  code: 'unknown-seq-input',
                  severity: 'warning',
                  message: `${part.label}: D is unknown at the rising clock edge; Q holds.`,
                  partIds: [part.id]
                });
              }
            } else {
              const we = getNet(latestNetValues, part.id, 'we');
              const d = getNet(latestNetValues, part.id, 'd');
              if (we === '1' && (d === '0' || d === '1')) {
                next.q = d === '1';
              } else if (we !== '0' && we !== '1' && !unknownWarnings.has(`${part.id}:we`)) {
                unknownWarnings.add(`${part.id}:we`);
                diagnostics.push({
                  code: 'unknown-seq-input',
                  severity: 'warning',
                  message: `${part.label}: write enable is unknown at the clock edge; Q holds.`,
                  partIds: [part.id]
                });
              }
            }
          }
        }
      }
      if (next.q !== old.q) qChanged = true;
      if (next.lastClock !== old.lastClock) clockChanged = true;
      nextSeq[part.id] = next;
    }

    for (const [id, state] of Object.entries(nextSeq)) seq[id] = state;

    if (!qChanged && !clockChanged) {
      finalStable = true;
      break;
    }
    if (!qChanged) {
      finalStable = true;
      break;
    }
  }

  if (!finalStable && eventRounds >= maxEventRounds) {
    eventLoopExceeded = true;
  }
  if (eventLoopExceeded) {
    diagnostics.push({
      code: 'oscillation',
      severity: 'error',
      message: 'Sequential evaluation did not settle within 32 event rounds.',
      partIds: []
    });
  }
  if (!networkConverged) {
    diagnostics.push({
      code: 'oscillation',
      severity: 'error',
      message: 'Combinational evaluation did not converge within 48 passes; the circuit may oscillate.',
      partIds: []
    });
  }
  diagnostics.push(...latestConflicts);

  // Final network evaluation is the last settled network + final seq outputs.
  for (const part of design.parts) {
    const pins = part.type === 'chip' ? chipPins.get(part.id) ?? [] : getPartPins(part);
    for (const pin of pins) {
      const key = pinKey(part.id, pin.key);
      const root = uf.find(key);
      let value = latestNetValues.get(root) ?? 'Z';
      if (!finalStable) value = 'X';
      finalPinStates[key] = value;
    }
  }

  for (const part of design.parts) {
    if (part.type !== 'output') continue;
    const value = finalPinStates[pinKey(part.id, 'in')] ?? 'Z';
    finalOutputValues[part.label] = value;
    if (value === 'Z') {
      diagnostics.push({
        code: 'floating',
        severity: 'error',
        message: `Output ${part.label} is floating: nothing drives its net.`,
        partIds: [part.id]
      });
    }
  }

  if (!finalStable) {
    for (const key of Object.keys(finalPinStates)) finalPinStates[key] = 'X';
    for (const key of Object.keys(finalOutputValues)) finalOutputValues[key] = 'X';
  }

  return {
    pinStates: finalPinStates,
    outputValues: finalOutputValues,
    diagnostics,
    stable: finalStable,
    runtime: { seq, chips: chipRuntimes }
  };
}

export function highValue(value: SignalValue | boolean | undefined): boolean {
  return value === '1' || value === true;
}
