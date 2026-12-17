import { derivePins, pairKey } from './circuitGeometry';
import type {
  ArtifactRef,
  CircuitDesign,
  CircuitPart,
  CircuitPartType,
  CircuitWire,
  GateKind,
  PinRef
} from './types';
import { uid } from './util';

export interface Selection {
  parts: string[];
  wires: string[];
}

export function emptySelection(): Selection {
  return { parts: [], wires: [] };
}

function usedLabels(design: CircuitDesign): Set<string> {
  return new Set(design.parts.map((p) => p.label));
}

function numericLabel(design: CircuitDesign, prefix: string): string {
  const used = usedLabels(design);
  let index = 1;
  while (used.has(`${prefix}${index}`)) index += 1;
  return `${prefix}${index}`;
}

function letterLabel(design: CircuitDesign, output: boolean): string {
  const used = usedLabels(design);
  const preferred = output ? ['Y', 'Z'] : ['A', 'B'];
  for (const letter of preferred) {
    if (!used.has(letter)) return letter;
  }
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  for (const letter of alphabet) {
    if (!used.has(letter)) return letter;
  }
  return numericLabel(design, output ? 'OUT' : 'IN');
}

export function autoPartLabel(design: CircuitDesign, type: CircuitPartType, gateKind?: GateKind): string {
  switch (type) {
    case 'nmos':
      return numericLabel(design, 'N');
    case 'pmos':
      return numericLabel(design, 'P');
    case 'vdd':
      return numericLabel(design, 'VDD');
    case 'gnd':
      return numericLabel(design, 'GND');
    case 'resistor':
      return numericLabel(design, 'R');
    case 'switch':
      return numericLabel(design, 'SW');
    case 'input':
      return letterLabel(design, false);
    case 'output':
      return letterLabel(design, true);
    case 'probe':
      return numericLabel(design, 'PR');
    case 'logic-gate':
      return numericLabel(design, gateKind === 'NOT' ? 'NOT' : 'G');
    case 'dff':
      return numericLabel(design, 'FF');
    case 'dlatch':
      return numericLabel(design, 'L');
    case 'register':
      return numericLabel(design, 'REG');
    case 'chip':
      return numericLabel(design, 'U');
  }
}

export function withDerivedPins(design: CircuitDesign): CircuitDesign {
  return { ...design, pins: derivePins(design) };
}

export function addPart(
  design: CircuitDesign,
  template: Omit<CircuitPart, 'id' | 'label' | 'x' | 'y'> & { label?: string },
  x: number,
  y: number
): { design: CircuitDesign; part: CircuitPart } {
  const part: CircuitPart = {
    ...template,
    id: uid('p'),
    x: Math.round(x),
    y: Math.round(y),
    label: template.label ?? autoPartLabel(design, template.type, template.gateKind)
  };
  return { design: withDerivedPins({ ...design, parts: [...design.parts, part] }), part };
}

export function addWire(design: CircuitDesign, from: PinRef, to: PinRef): { design: CircuitDesign; wire: CircuitWire } | null {
  if (from.part === to.part && from.pin === to.pin) return null;
  const key = pairKey(from, to);
  if (design.wires.some((wire) => pairKey(wire.from, wire.to) === key)) return null;
  const wire: CircuitWire = { id: uid('w'), from: { ...from }, to: { ...to } };
  return { design: { ...design, wires: [...design.wires, wire] }, wire };
}

export function updatePart(design: CircuitDesign, partId: string, patch: Partial<CircuitPart>): CircuitDesign {
  return withDerivedPins({
    ...design,
    parts: design.parts.map((part) => (part.id === partId ? { ...part, ...patch } : part))
  });
}

export function deleteSelection(design: CircuitDesign, selection: Selection): CircuitDesign {
  const removeParts = new Set(selection.parts);
  const removeWires = new Set(selection.wires);
  const wires = design.wires.filter(
    (wire) => !removeWires.has(wire.id) && !removeParts.has(wire.from.part) && !removeParts.has(wire.to.part)
  );
  const parts = design.parts.filter((part) => !removeParts.has(part.id));
  return withDerivedPins({ ...design, parts, wires });
}

export interface DuplicateResult {
  design: CircuitDesign;
  newPartIds: string[];
  newWireIds: string[];
}

export function duplicateSelection(design: CircuitDesign, selection: Selection, offset = 32): DuplicateResult {
  const selected = new Set(selection.parts);
  const mapping = new Map<string, string>();
  const clones: CircuitPart[] = [];
  for (const part of design.parts) {
    if (!selected.has(part.id)) continue;
    const newId = uid('p');
    mapping.set(part.id, newId);
    let label = part.label;
    if (part.type === 'input' || part.type === 'output') {
      const tempDesign = { ...design, parts: [...design.parts, ...clones] };
      label = autoPartLabel(tempDesign, part.type);
    }
    clones.push({
      ...part,
      id: newId,
      label,
      x: part.x + offset,
      y: part.y + offset,
      transistorRef: part.transistorRef ? { ...part.transistorRef } : undefined
    });
  }
  const newWireIds: string[] = [];
  const newWires: CircuitWire[] = [];
  for (const wire of design.wires) {
    if (!selected.has(wire.from.part) || !selected.has(wire.to.part)) continue;
    const fromPart = mapping.get(wire.from.part);
    const toPart = mapping.get(wire.to.part);
    if (!fromPart || !toPart) continue;
    const id = uid('w');
    newWireIds.push(id);
    newWires.push({
      id,
      from: { part: fromPart, pin: wire.from.pin },
      to: { part: toPart, pin: wire.to.pin }
    });
  }
  return {
    design: withDerivedPins({
      ...design,
      parts: [...design.parts, ...clones],
      wires: [...design.wires, ...newWires]
    }),
    newPartIds: clones.map((c) => c.id),
    newWireIds
  };
}

export function moveParts(design: CircuitDesign, offsets: Record<string, { dx: number; dy: number }>): CircuitDesign {
  return {
    ...design,
    parts: design.parts.map((part) => {
      const offset = offsets[part.id];
      if (!offset) return part;
      return { ...part, x: part.x + offset.dx, y: part.y + offset.dy };
    })
  };
}

export function selectionAfterDelete(selection: Selection, design: CircuitDesign): Selection {
  const partIds = new Set(design.parts.map((p) => p.id));
  const wireIds = new Set(design.wires.map((w) => w.id));
  return {
    parts: selection.parts.filter((id) => partIds.has(id)),
    wires: selection.wires.filter((id) => wireIds.has(id))
  };
}

export function selectedTransistorReference(
  design: CircuitDesign,
  selection: Selection
): { part: CircuitPart; ref: ArtifactRef } | undefined {
  if (selection.parts.length !== 1) return undefined;
  const part = design.parts.find((p) => p.id === selection.parts[0]);
  if (!part || (part.type !== 'nmos' && part.type !== 'pmos') || !part.transistorRef) return undefined;
  return { part, ref: part.transistorRef };
}

export function makeCircuitCopy(design: CircuitDesign, name: string, id?: string): CircuitDesign {
  const now = Date.now();
  return {
    ...design,
    id: id ?? uid('draft'),
    name,
    revision: 1,
    createdAt: now,
    updatedAt: now,
    verified: false,
    history: [],
    parts: design.parts.map((p) => ({ ...p, transistorRef: p.transistorRef ? { ...p.transistorRef } : undefined })),
    wires: design.wires.map((w) => ({ ...w, from: { ...w.from }, to: { ...w.to } })),
    pins: { inputs: [...design.pins.inputs], outputs: [...design.pins.outputs] },
    tests: [],
    assumptions: [...design.assumptions]
  };
}
