import type { CircuitDesign, CircuitPart, SignalValue } from './types';
import { getPartPins } from './circuitGeometry';

export interface CmosDiagnostic {
  code: 'short' | 'conflict' | 'floating' | 'oscillation' | 'unknown-gate' | 'duplicate-label' | 'unsupported';
  severity: 'error' | 'warning';
  message: string;
  partIds: string[];
}

export interface CmosResult {
  pinStates: Record<string, SignalValue>;
  outputValues: Record<string, SignalValue>;
  diagnostics: CmosDiagnostic[];
  stable: boolean;
  onTransistors: string[];
  iterations: number;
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

function pinId(part: string, pin: string): string {
  return `${part}:${pin}`;
}

function allPins(design: CircuitDesign): Array<{ key: string; part: CircuitPart; pin: string }> {
  const pins: Array<{ key: string; part: CircuitPart; pin: string }> = [];
  for (const part of design.parts) {
    for (const pin of getPartPins(part)) {
      pins.push({ key: pinId(part.id, pin.key), part, pin: pin.key });
    }
  }
  return pins;
}

function valueOfDirectDriver(part: CircuitPart, pin: string, inputs: Record<string, boolean>): SignalValue | null {
  if (part.type === 'vdd' && pin === 'p') return '1';
  if (part.type === 'gnd' && pin === 'p') return '0';
  if (part.type === 'input' && pin === 'out') {
    const value = inputs[part.id];
    if (value === true) return '1';
    if (value === false) return '0';
    return null;
  }
  return null;
}

export function solveCmos(design: CircuitDesign, inputs: Record<string, boolean>): CmosResult {
  const diagnostics: CmosDiagnostic[] = [];
  const pins = allPins(design);
  const pinKeys = new Set(pins.map((p) => p.key));
  const previousStates: Record<string, SignalValue> = {};
  let pinStates: Record<string, SignalValue> = {};
  let outputValues: Record<string, SignalValue> = {};
  let onTransistors: string[] = [];
  let stable = false;
  let iterations = 0;
  let electricalDiagnostics: CmosDiagnostic[] = [];

  const duplicateInputs = new Set<string>();
  const duplicateOutputs = new Set<string>();
  const seenInputs = new Set<string>();
  const seenOutputs = new Set<string>();
  for (const part of design.parts) {
    if (part.type === 'input') {
      if (seenInputs.has(part.label)) duplicateInputs.add(part.label);
      seenInputs.add(part.label);
    }
    if (part.type === 'output') {
      if (seenOutputs.has(part.label)) duplicateOutputs.add(part.label);
      seenOutputs.add(part.label);
    }
  }
  if (duplicateInputs.size > 0) {
    diagnostics.push({
      code: 'duplicate-label',
      severity: 'error',
      message: `Duplicate input labels: ${[...duplicateInputs].join(', ')}. Every input needs a unique name.`,
      partIds: design.parts.filter((p) => p.type === 'input' && duplicateInputs.has(p.label)).map((p) => p.id)
    });
  }
  if (duplicateOutputs.size > 0) {
    diagnostics.push({
      code: 'duplicate-label',
      severity: 'error',
      message: `Duplicate output labels: ${[...duplicateOutputs].join(', ')}. Every output needs a unique name.`,
      partIds: design.parts.filter((p) => p.type === 'output' && duplicateOutputs.has(p.label)).map((p) => p.id)
    });
  }
  const digitalParts = design.parts.filter(
    (p) => p.type === 'logic-gate' || p.type === 'dff' || p.type === 'dlatch' || p.type === 'register' || p.type === 'chip'
  );
  if (digitalParts.length > 0) {
    diagnostics.push({
      code: 'unsupported',
      severity: 'error',
      message: 'This CMOS solver only evaluates transistor, rail, resistor, switch, probe and I/O parts.',
      partIds: digitalParts.map((p) => p.id)
    });
  }
  const invalidWireIds: string[] = [];
  for (const wire of design.wires) {
    const a = pinId(wire.from.part, wire.from.pin);
    const b = pinId(wire.to.part, wire.to.pin);
    if (!pinKeys.has(a) || !pinKeys.has(b)) invalidWireIds.push(wire.id);
  }
  if (invalidWireIds.length > 0) {
    diagnostics.push({
      code: 'floating',
      severity: 'error',
      message: `${invalidWireIds.length} wire endpoints point at missing pins.`,
      partIds: []
    });
  }

  for (let iter = 0; iter < 32; iter += 1) {
    iterations = iter + 1;
    const uf = new UnionFind();
    for (const pin of pins) uf.add(pin.key);
    for (const part of design.parts) {
      if (part.type === 'switch' && part.closed) {
        uf.union(pinId(part.id, 'a'), pinId(part.id, 'b'));
      }
      if (part.type === 'resistor') {
        uf.add(pinId(part.id, 'a'));
        uf.add(pinId(part.id, 'b'));
      }
      if (part.type === 'nmos' || part.type === 'pmos') {
        const gate = previousStates[pinId(part.id, 'g')];
        const on = part.type === 'nmos' ? gate === '1' : gate === '0';
        if (on) {
          uf.union(pinId(part.id, 'top'), pinId(part.id, 'bottom'));
        }
      }
    }
    for (const wire of design.wires) {
      const a = pinId(wire.from.part, wire.from.pin);
      const b = pinId(wire.to.part, wire.to.pin);
      if (pinKeys.has(a) && pinKeys.has(b)) uf.union(a, b);
    }

    // Collect direct drivers and weak (resistive) links.
    const driverValues = new Map<string, SignalValue[]>();
    const driverLabels = new Map<string, string[]>();
    const addDriver = (key: string, value: SignalValue, label: string) => {
      const root = uf.find(key);
      const list = driverValues.get(root) ?? [];
      list.push(value);
      driverValues.set(root, list);
      const labels = driverLabels.get(root) ?? [];
      labels.push(label);
      driverLabels.set(root, labels);
    };
    for (const part of design.parts) {
      if (part.type === 'vdd') addDriver(pinId(part.id, 'p'), '1', `VDD (${part.label})`);
      if (part.type === 'gnd') addDriver(pinId(part.id, 'p'), '0', `GND (${part.label})`);
      if (part.type === 'input') {
        const v = valueOfDirectDriver(part, 'out', inputs);
        if (v !== null) addDriver(pinId(part.id, 'out'), v, `input ${part.label}`);
      }
    }
    const weakEdges: Array<{ a: string; b: string; partId: string }> = [];
    for (const part of design.parts) {
      if (part.type === 'resistor') {
        weakEdges.push({
          a: uf.find(pinId(part.id, 'a')),
          b: uf.find(pinId(part.id, 'b')),
          partId: part.id
        });
      }
    }
    const roots = new Set<string>();
    for (const pin of pins) roots.add(uf.find(pin.key));
    const weakAdj = new Map<string, string[]>();
    for (const edge of weakEdges) {
      const aList = weakAdj.get(edge.a) ?? [];
      aList.push(edge.b);
      weakAdj.set(edge.a, aList);
      const bList = weakAdj.get(edge.b) ?? [];
      bList.push(edge.a);
      weakAdj.set(edge.b, bList);
    }
    const directValue = new Map<string, SignalValue | null>();
    const directDrivers = new Map<string, SignalValue[]>();
    for (const root of roots) {
      const vals = driverValues.get(root) ?? [];
      directDrivers.set(root, vals);
      if (vals.length === 0) {
        directValue.set(root, null);
      } else if (vals.every((v) => v === vals[0])) {
        directValue.set(root, vals[0] ?? 'X');
      } else {
        directValue.set(root, 'X');
      }
    }
    const resolved = new Map<string, SignalValue>();
    for (const root of roots) {
      const direct = directValue.get(root);
      if (direct !== null && direct !== undefined) {
        resolved.set(root, direct);
        continue;
      }
      // Weak graph search: nearest strongly driven group wins. A tie with
      // different values resolves to X; no reachable driver resolves to Z.
      const queue: Array<{ root: string; dist: number }> = [{ root, dist: 0 }];
      const visited = new Set<string>([root]);
      let bestDist = Infinity;
      let bestValues: SignalValue[] = [];
      while (queue.length > 0) {
        const current = queue.shift();
        if (!current) break;
        if (current.dist > bestDist) continue;
        const vals = directDrivers.get(current.root) ?? [];
        if (vals.length > 0) {
          if (current.dist < bestDist) {
            bestDist = current.dist;
            bestValues = [...vals];
          } else if (current.dist === bestDist) {
            bestValues.push(...vals);
          }
          continue;
        }
        for (const next of weakAdj.get(current.root) ?? []) {
          if (!visited.has(next)) {
            visited.add(next);
            queue.push({ root: next, dist: current.dist + 1 });
          }
        }
      }
      if (bestValues.length === 0) {
        resolved.set(root, 'Z');
      } else if (bestValues.every((v) => v === bestValues[0])) {
        resolved.set(root, bestValues[0] ?? 'X');
      } else {
        resolved.set(root, 'X');
      }
    }

    // Report group-level electrical problems.
    const newDiagnostics = new Map<string, CmosDiagnostic>();
    const vddRootSet = new Set<string>();
    const gndRootSet = new Set<string>();
    for (const part of design.parts) {
      if (part.type === 'vdd') vddRootSet.add(uf.find(pinId(part.id, 'p')));
      if (part.type === 'gnd') gndRootSet.add(uf.find(pinId(part.id, 'p')));
    }
    for (const root of roots) {
      const vals = directDrivers.get(root) ?? [];
      const hasHigh = vals.includes('1');
      const hasLow = vals.includes('0');
      const labels = driverLabels.get(root) ?? [];
      if (hasHigh && hasLow) {
        const isShort = vddRootSet.has(root) && gndRootSet.has(root);
        if (isShort) {
          const key = 'short';
          if (!newDiagnostics.has(key)) {
            newDiagnostics.set(key, {
              code: 'short',
              severity: 'error',
              message: `Direct supply-to-ground path between ${labels.join(' and ')}.`,
              partIds: design.parts.filter((p) => p.type === 'vdd' || p.type === 'gnd').map((p) => p.id)
            });
          }
        } else {
          const key = `conflict:${root}`;
          newDiagnostics.set(key, {
            code: 'conflict',
            severity: 'error',
            message: `Conflicting drivers on one net: ${labels.join(' and ')}.`,
            partIds: []
          });
        }
      }
    }
    electricalDiagnostics = [...newDiagnostics.values()];

    const nextStates: Record<string, SignalValue> = {};
    for (const pin of pins) {
      const root = uf.find(pin.key);
      nextStates[pin.key] = resolved.get(root) ?? 'Z';
    }

    const same = pins.every((pin) => nextStates[pin.key] === (pinStates[pin.key] ?? undefined));
    const ended = same && iter > 0;
    pinStates = nextStates;
    previousStatesFor(previousStates, nextStates);
    if (ended) {
      stable = true;
      break;
    }
  }

  diagnostics.push(...electricalDiagnostics);
  if (!stable) {
    diagnostics.push({
      code: 'oscillation',
      severity: 'error',
      message: 'Simulation did not settle within 32 passes. The circuit may oscillate or contain unresolved feedback.',
      partIds: []
    });
  }
  for (const part of design.parts) {
    if (part.type === 'nmos' || part.type === 'pmos') {
      const gate = pinStates[pinId(part.id, 'g')];
      if (gate !== '0' && gate !== '1') {
        diagnostics.push({
          code: 'unknown-gate',
          severity: 'warning',
          message: `Gate of ${part.label} is ${gate === 'Z' ? 'floating' : 'unknown'} (${gate}). The channel is treated as off.`,
          partIds: [part.id]
        });
      }
    }
  }

  // Transistor states for the settled network.
  onTransistors = design.parts
    .filter((part) => part.type === 'nmos' || part.type === 'pmos')
    .filter((part) => {
      const gate = pinStates[pinId(part.id, 'g')];
      return part.type === 'nmos' ? gate === '1' : gate === '0';
    })
    .map((part) => part.id);

  // Outputs and floating diagnostics.
  for (const part of design.parts) {
    if (part.type === 'output' || part.type === 'probe') {
      const key = pinId(part.id, part.type === 'output' ? 'in' : 'in');
      let value = pinStates[key] ?? 'Z';
      if (!stable) value = 'X';
      if (value === 'Z') {
        diagnostics.push({
          code: 'floating',
          severity: 'error',
          message: `Output ${part.label} is floating: no conducting path to a supply or driven input.`,
          partIds: [part.id]
        });
      }
      if (part.type === 'output') outputValues[part.label] = value;
    }
  }
  for (const key of Object.keys(pinStates)) {
    if (!stable) pinStates[key] = 'X';
  }

  return { pinStates, outputValues, diagnostics, stable, onTransistors, iterations };
}

function previousStatesFor(target: Record<string, SignalValue>, source: Record<string, SignalValue>): void {
  for (const key of Object.keys(target)) delete target[key];
  for (const key of Object.keys(source)) target[key] = source[key] ?? 'Z';
}

export function cmosPinStates(result: CmosResult): Record<string, SignalValue> {
  return result.pinStates;
}
