import type { CircuitDesign, CircuitPart, GateKind, PinRef } from './types';

export interface PinDef {
  key: string;
  role: string;
  dx: number;
  dy: number;
  side: 'left' | 'right' | 'top' | 'bottom' | 'center';
}

export interface PartBox {
  width: number;
  height: number;
}

export function gateInputCount(kind: GateKind): number {
  return kind === 'NOT' ? 1 : 2;
}

export function derivePins(design: Pick<CircuitDesign, 'parts'>): CircuitDesign['pins'] {
  const inputs = design.parts.filter((p) => p.type === 'input').map((p) => p.label);
  const outputs = design.parts.filter((p) => p.type === 'output').map((p) => p.label);
  return { inputs, outputs };
}

export function partBox(part: CircuitPart, child?: CircuitDesign): PartBox {
  switch (part.type) {
    case 'nmos':
    case 'pmos':
      return { width: 64, height: 72 };
    case 'vdd':
    case 'gnd':
      return { width: 50, height: 34 };
    case 'resistor':
      return { width: 26, height: 58 };
    case 'switch':
      return { width: 42, height: 68 };
    case 'input':
    case 'output':
      return { width: 72, height: 40 };
    case 'probe':
      return { width: 50, height: 34 };
    case 'logic-gate':
      return { width: 72, height: 56 };
    case 'dff':
    case 'dlatch':
      return { width: 84, height: 64 };
    case 'register':
      return { width: 92, height: 62 };
    case 'chip': {
      const inputCount = child ? child.pins.inputs.length : 0;
      const outputCount = child ? child.pins.outputs.length : 0;
      const count = Math.max(inputCount, outputCount, 2);
      return { width: 136, height: Math.max(64, count * 24 + 20) };
    }
  }
}

export function chipPinDefs(child: CircuitDesign | undefined): PinDef[] {
  if (!child) return [];
  const inputs = child.pins.inputs;
  const outputs = child.pins.outputs;
  const count = Math.max(inputs.length, outputs.length, 2);
  const height = Math.max(64, count * 24 + 20);
  const pins: PinDef[] = [];
  inputs.forEach((label, index) => {
    const y = -height / 2 + 16 + index * 24;
    pins.push({ key: `in:${label}`, role: label, dx: -68, dy: y, side: 'left' });
  });
  outputs.forEach((label, index) => {
    const y = -height / 2 + 16 + index * 24;
    pins.push({ key: `out:${label}`, role: label, dx: 68, dy: y, side: 'right' });
  });
  return pins;
}

export function getPartPins(part: CircuitPart, child?: CircuitDesign): PinDef[] {
  switch (part.type) {
    case 'nmos':
      return [
        { key: 'g', role: 'G', dx: -30, dy: 0, side: 'left' },
        { key: 'top', role: 'D', dx: 0, dy: -26, side: 'top' },
        { key: 'bottom', role: 'S', dx: 0, dy: 26, side: 'bottom' }
      ];
    case 'pmos':
      return [
        { key: 'g', role: 'G', dx: -30, dy: 0, side: 'left' },
        { key: 'top', role: 'S', dx: 0, dy: -26, side: 'top' },
        { key: 'bottom', role: 'D', dx: 0, dy: 26, side: 'bottom' }
      ];
    case 'vdd':
      return [{ key: 'p', role: 'VDD', dx: 0, dy: 12, side: 'bottom' }];
    case 'gnd':
      return [{ key: 'p', role: 'GND', dx: 0, dy: -12, side: 'top' }];
    case 'resistor':
      return [
        { key: 'a', role: 'A', dx: 0, dy: -24, side: 'top' },
        { key: 'b', role: 'B', dx: 0, dy: 24, side: 'bottom' }
      ];
    case 'switch':
      return [
        { key: 'a', role: 'A', dx: 0, dy: -24, side: 'top' },
        { key: 'b', role: 'B', dx: 0, dy: 24, side: 'bottom' }
      ];
    case 'input':
      return [{ key: 'out', role: 'OUT', dx: 26, dy: 0, side: 'right' }];
    case 'output':
      return [{ key: 'in', role: 'IN', dx: -26, dy: 0, side: 'left' }];
    case 'probe':
      return [{ key: 'in', role: 'IN', dx: -22, dy: 0, side: 'left' }];
    case 'logic-gate': {
      const kind = part.gateKind ?? 'NAND';
      if (kind === 'NOT') {
        return [
          { key: 'a', role: 'A', dx: -30, dy: 0, side: 'left' },
          { key: 'y', role: 'Y', dx: 30, dy: 0, side: 'right' }
        ];
      }
      return [
        { key: 'a', role: 'A', dx: -30, dy: -11, side: 'left' },
        { key: 'b', role: 'B', dx: -30, dy: 11, side: 'left' },
        { key: 'y', role: 'Y', dx: 30, dy: 0, side: 'right' }
      ];
    }
    case 'dff':
      return [
        { key: 'd', role: 'D', dx: -38, dy: -12, side: 'left' },
        { key: 'clk', role: 'CLK', dx: -38, dy: 12, side: 'left' },
        { key: 'q', role: 'Q', dx: 38, dy: -12, side: 'right' },
        { key: 'qb', role: 'Q̄', dx: 38, dy: 12, side: 'right' }
      ];
    case 'dlatch':
      return [
        { key: 'd', role: 'D', dx: -38, dy: -12, side: 'left' },
        { key: 'en', role: 'EN', dx: -38, dy: 12, side: 'left' },
        { key: 'q', role: 'Q', dx: 38, dy: -12, side: 'right' },
        { key: 'qb', role: 'Q̄', dx: 38, dy: 12, side: 'right' }
      ];
    case 'register':
      return [
        { key: 'd', role: 'D', dx: -42, dy: -16, side: 'left' },
        { key: 'clk', role: 'CLK', dx: -42, dy: 0, side: 'left' },
        { key: 'we', role: 'WE', dx: -42, dy: 16, side: 'left' },
        { key: 'q', role: 'Q', dx: 42, dy: 0, side: 'right' }
      ];
    case 'chip':
      return chipPinDefs(child);
  }
}

export function pinCoordinate(part: CircuitPart, pin: PinDef): { x: number; y: number } {
  return { x: part.x + pin.dx, y: part.y + pin.dy };
}

export function getPinCoordinate(
  design: Pick<CircuitDesign, 'parts'>,
  ref: PinRef,
  childLookup?: (part: CircuitPart) => CircuitDesign | undefined
): { x: number; y: number } | null {
  const part = design.parts.find((p) => p.id === ref.part);
  if (!part) return null;
  const pins = getPartPins(part, childLookup ? childLookup(part) : undefined);
  const pin = pins.find((p) => p.key === ref.pin);
  if (!pin) return null;
  return pinCoordinate(part, pin);
}

export function orthogonalPath(from: { x: number; y: number }, to: { x: number; y: number }): string {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dx) < 1.5) return `M ${from.x} ${from.y} L ${to.x} ${to.y}`;
  if (Math.abs(dy) < 1.5) return `M ${from.x} ${from.y} L ${to.x} ${to.y}`;
  if (Math.abs(dx) < 20 || Math.abs(dy) < 20) {
    const midY = from.y + dy / 2;
    return `M ${from.x} ${from.y} L ${from.x} ${midY} L ${to.x} ${midY} L ${to.x} ${to.y}`;
  }
  const midX = from.x + dx / 2;
  return `M ${from.x} ${from.y} L ${midX} ${from.y} L ${midX} ${to.y} L ${to.x} ${to.y}`;
}

export function designBounds(design: CircuitDesign, getChild?: (part: CircuitPart) => CircuitDesign | undefined): {
  x: number;
  y: number;
  width: number;
  height: number;
} {
  if (design.parts.length === 0) return { x: -240, y: -160, width: 480, height: 320 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const part of design.parts) {
    const box = partBox(part, getChild ? getChild(part) : undefined);
    minX = Math.min(minX, part.x - box.width / 2);
    maxX = Math.max(maxX, part.x + box.width / 2);
    minY = Math.min(minY, part.y - box.height / 2);
    maxY = Math.max(maxY, part.y + box.height / 2);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export function snap(value: number, grid = 8): number {
  return Math.round(value / grid) * grid;
}

export function countTransistors(design: CircuitDesign): number {
  return design.parts.filter((p) => p.type === 'nmos' || p.type === 'pmos').length;
}

export function pairKey(a: PinRef, b: PinRef): string {
  const left = `${a.part}:${a.pin}`;
  const right = `${b.part}:${b.pin}`;
  return left < right ? `${left}|${right}` : `${right}|${left}`;
}

export function pinsForPart(part: CircuitPart, child?: CircuitDesign): PinDef[] {
  return getPartPins(part, child);
}

export function cloneDesign(design: CircuitDesign): CircuitDesign {
  return {
    ...design,
    parts: design.parts.map((p) => ({ ...p, transistorRef: p.transistorRef ? { ...p.transistorRef } : undefined })),
    wires: design.wires.map((w) => ({ ...w, from: { ...w.from }, to: { ...w.to } })),
    pins: { inputs: [...design.pins.inputs], outputs: [...design.pins.outputs] },
    tests: design.tests.map((t) => ({ ...t, inputs: { ...t.inputs }, outputs: { ...t.outputs } })),
    assumptions: [...design.assumptions],
    history: design.history.map((h) => ({ ...h }))
  };
}

export function designReferenceLabel(design: CircuitDesign): string {
  return `${design.name} · rev ${design.revision}`;
}
