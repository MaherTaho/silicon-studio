import {
  findAtomRevision,
  findCircuit,
  findComponent,
  findMaterial,
  findTransistor
} from './catalog';
import type {
  ArtifactRef,
  CircuitDesign,
  CpuRouting,
  LabId,
  Mode,
  ProjectData,
  SignalValue
} from './types';

export const EXPORT_VERSION = 1;
export const APP_ID = 'silicon-studio';
export const MAX_IMPORT_BYTES = 2_000_000;

export interface ExportEnvelope {
  app: typeof APP_ID;
  exportVersion: number;
  exportedAt: string;
  project: ProjectData;
}

export interface ValidationResult {
  ok: boolean;
  errors: string[];
  project?: ProjectData;
}

const LAB_IDS: LabId[] = ['atomic', 'semiconductor', 'transistor', 'logic', 'digital', 'components', 'cpu', 'programming'];
const MODES: Mode[] = ['story', 'sandbox', 'challenge'];
const GATE_KINDS = ['NOT', 'NAND', 'NOR', 'AND', 'OR', 'XOR', 'XNOR'];
const PART_TYPES = [
  'nmos',
  'pmos',
  'vdd',
  'gnd',
  'resistor',
  'switch',
  'input',
  'output',
  'probe',
  'logic-gate',
  'dff',
  'dlatch',
  'register',
  'chip'
];
const MATERIAL_KINDS = ['pure', 'n', 'p', 'n-plus', 'p-plus'];
const COMPONENT_KINDS = ['alu', 'adder', 'register', 'pc', 'decoder', 'control', 'rom', 'ram'];
const ALU_MODES = ['normal', 'zero', 'invert', 'plusOne'];
const ROUTE_KEYS: Array<keyof CpuRouting> = [
  'pcToRom',
  'romToIr',
  'irToDecoder',
  'controlToAcc',
  'immToAcc',
  'accToAlu',
  'immToAlu',
  'aluToAcc',
  'irToRamAddr',
  'accToRam',
  'ramToAcc',
  'controlToRamWrite',
  'controlToPc',
  'flagsToControl'
];
const SLOT_KEYS = ['alu', 'accumulator', 'pc', 'decoder', 'control', 'rom', 'ram'] as const;
const SIGNAL_VALUES: SignalValue[] = ['0', '1', 'X', 'Z'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isString(value: unknown, max = 4000): value is string {
  return typeof value === 'string' && value.length <= max;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isRef(value: unknown): value is ArtifactRef {
  return (
    isRecord(value) &&
    isString(value.id) &&
    isPositiveInt(value.revision) &&
    isString(value.name, 200) &&
    (value.origin === 'built-in' || value.origin === 'personal')
  );
}

function check(condition: unknown, message: string, errors: string[]): boolean {
  if (!condition) {
    errors.push(message);
    return false;
  }
  return true;
}

function validateHistory(value: unknown, label: string, errors: string[]): void {
  if (!Array.isArray(value)) {
    errors.push(`${label}: history must be an array.`);
    return;
  }
  if (value.length > 100) {
    errors.push(`${label}: history has more than 100 entries.`);
    return;
  }
  value.forEach((item, index) => {
    if (!isRecord(item)) {
      errors.push(`${label}: history[${index}] must be an object.`);
      return;
    }
    check(isPositiveInt(item.revision), `${label}: history[${index}].revision is invalid.`, errors);
    check(isFiniteNumber(item.savedAt), `${label}: history[${index}].savedAt is invalid.`, errors);
    check(isString(item.note, 500), `${label}: history[${index}].note is invalid.`, errors);
    check('data' in item, `${label}: history[${index}] has no snapshot data.`, errors);
  });
}

function validateBase(value: unknown, label: string, expectedType: string, errors: string[]): boolean {
  if (!isRecord(value)) {
    errors.push(`${label}: definition must be an object.`);
    return false;
  }
  check(value.type === expectedType, `${label}: type must be ${expectedType}.`, errors);
  check(isString(value.id, 160), `${label}: id is invalid.`, errors);
  check(isString(value.name, 200), `${label}: name is invalid.`, errors);
  check(isPositiveInt(value.revision), `${label}: revision must be a positive integer.`, errors);
  check(isFiniteNumber(value.createdAt), `${label}: createdAt is invalid.`, errors);
  check(isFiniteNumber(value.updatedAt), `${label}: updatedAt is invalid.`, errors);
  check(isString(value.description, 4000), `${label}: description is invalid.`, errors);
  check(typeof value.verified === 'boolean', `${label}: verified must be boolean.`, errors);
  validateHistory(value.history, label, errors);
  return true;
}

function validateRef(value: unknown, label: string, errors: string[]): void {
  if (!check(isRef(value), `${label}: artifact reference is invalid.`, errors)) return;
}

function validateCircuit(value: unknown, label: string, errors: string[]): boolean {
  if (!validateBase(value, label, 'circuit', errors)) return false;
  if (!isRecord(value)) return false;
  const circuit = value as Partial<CircuitDesign>;
  check(circuit.model === 'cmos' || circuit.model === 'logic', `${label}: circuit model must be cmos or logic.`, errors);
  check(Array.isArray(circuit.parts), `${label}: parts must be an array.`, errors);
  check(Array.isArray(circuit.wires), `${label}: wires must be an array.`, errors);
  check(isRecord(circuit.pins), `${label}: pins are missing.`, errors);
  check(Array.isArray(circuit.tests), `${label}: tests must be an array.`, errors);
  check(Array.isArray(circuit.assumptions), `${label}: assumptions must be an array.`, errors);
  if (circuit.targetGate !== undefined) {
    check(isString(circuit.targetGate) && GATE_KINDS.includes(String(circuit.targetGate)), `${label}: targetGate is invalid.`, errors);
  }
  if (Array.isArray(circuit.parts)) {
    if (circuit.parts.length > 400) errors.push(`${label}: more than 400 parts.`);
    const ids = new Set<string>();
    circuit.parts.forEach((part, index) => {
      if (!isRecord(part)) {
        errors.push(`${label}: part ${index} is not an object.`);
        return;
      }
      if (!isString(part.id)) errors.push(`${label}: part ${index} has no valid id.`);
      else if (ids.has(part.id)) errors.push(`${label}: duplicate part id ${part.id}.`);
      else ids.add(part.id);
      if (!isString(part.type) || !PART_TYPES.includes(part.type)) {
        errors.push(`${label}: part ${index} has an invalid type.`);
      }
      if (!isFiniteNumber(part.x) || !isFiniteNumber(part.y) || Math.abs(part.x as number) > 100000 || Math.abs(part.y as number) > 100000) {
        errors.push(`${label}: part ${index} coordinates are invalid.`);
      }
      if (!isString(part.label, 160)) errors.push(`${label}: part ${index} label is invalid.`);
      if (part.gateKind !== undefined && (typeof part.gateKind !== 'string' || !GATE_KINDS.includes(part.gateKind))) {
        errors.push(`${label}: part ${index} gateKind is invalid.`);
      }
      if (part.refId !== undefined) check(isString(part.refId, 160), `${label}: part ${index} refId is invalid.`, errors);
      if (part.refRevision !== undefined) check(isPositiveInt(part.refRevision), `${label}: part ${index} refRevision is invalid.`, errors);
      if (part.transistorRef !== undefined) validateRef(part.transistorRef, `${label}: part ${index} transistorRef`, errors);
      if (part.closed !== undefined) check(typeof part.closed === 'boolean', `${label}: part ${index} closed is invalid.`, errors);
      if (part.resistance !== undefined) check(isFiniteNumber(part.resistance), `${label}: part ${index} resistance is invalid.`, errors);
    });
  }
  if (Array.isArray(circuit.wires)) {
    if (circuit.wires.length > 2000) errors.push(`${label}: more than 2000 wires.`);
    const wireIds = new Set<string>();
    circuit.wires.forEach((wire, index) => {
      if (!isRecord(wire) || !isString(wire.id) || !isRecord(wire.from) || !isRecord(wire.to)) {
        errors.push(`${label}: wire ${index} is malformed.`);
        return;
      }
      if (wireIds.has(wire.id)) errors.push(`${label}: duplicate wire id ${wire.id}.`);
      wireIds.add(wire.id);
      check(isString(wire.from.part) && isString(wire.from.pin), `${label}: wire ${index} from pin is invalid.`, errors);
      check(isString(wire.to.part) && isString(wire.to.pin), `${label}: wire ${index} to pin is invalid.`, errors);
    });
  }
  if (isRecord(circuit.pins)) {
    check(Array.isArray(circuit.pins.inputs) && circuit.pins.inputs.every((v) => isString(v)), `${label}: pins.inputs is invalid.`, errors);
    check(Array.isArray(circuit.pins.outputs) && circuit.pins.outputs.every((v) => isString(v)), `${label}: pins.outputs is invalid.`, errors);
  }
  if (Array.isArray(circuit.tests)) {
    circuit.tests.forEach((row, index) => {
      if (!isRecord(row) || !isRecord(row.inputs) || !isRecord(row.outputs)) {
        errors.push(`${label}: test row ${index} is malformed.`);
        return;
      }
      for (const v of [...Object.values(row.inputs), ...Object.values(row.outputs)]) {
        if (typeof v !== 'string' || !SIGNAL_VALUES.includes(v as SignalValue)) {
          errors.push(`${label}: test row ${index} has an invalid signal value.`);
        }
      }
    });
  }
  return true;
}

function validateArtifacts(project: Record<string, unknown>, errors: string[]): void {
  const requireArray = (key: string): unknown[] => {
    if (!Array.isArray(project[key])) {
      errors.push(`Project: ${key} must be an array.`);
      return [];
    }
    if ((project[key] as unknown[]).length > 300) errors.push(`Project: ${key} has too many entries.`);
    return project[key] as unknown[];
  };

  const checkUnique = (items: unknown[], label: string): void => {
    const ids = new Set<string>();
    for (const [index, item] of items.entries()) {
      if (isRecord(item) && isString(item.id)) {
        if (ids.has(item.id)) errors.push(`${label}: duplicate id ${item.id}.`);
        ids.add(item.id);
      } else {
        errors.push(`${label}: entry ${index} is invalid.`);
      }
    }
  };

  const atoms = requireArray('atoms');
  checkUnique(atoms, 'atoms');
  for (const [index, item] of atoms.entries()) {
    const label = `atoms[${index}]`;
    if (!isRecord(item) || !validateBase(item, label, 'atom', errors)) continue;
    check(isFiniteNumber(item.protons) && item.protons >= 1 && item.protons <= 20, `${label}: protons must be 1–20.`, errors);
    check(isFiniteNumber(item.neutrons) && item.neutrons >= 0 && item.neutrons <= 30, `${label}: neutrons must be 0–30.`, errors);
    check(isFiniteNumber(item.electrons) && item.electrons >= 0 && item.electrons <= 20, `${label}: electrons must be 0–20.`, errors);
  }

  const materials = requireArray('materials');
  checkUnique(materials, 'materials');
  for (const [index, item] of materials.entries()) {
    const label = `materials[${index}]`;
    if (!isRecord(item) || !validateBase(item, label, 'material', errors)) continue;
    check(typeof item.materialKind === 'string' && MATERIAL_KINDS.includes(item.materialKind), `${label}: materialKind is invalid.`, errors);
    validateRef(item.sourceAtom, `${label}.sourceAtom`, errors);
    check(item.dopant === 'none' || item.dopant === 'phosphorus' || item.dopant === 'boron', `${label}: dopant is invalid.`, errors);
    check(isFiniteNumber(item.concentration) && item.concentration >= 0 && item.concentration <= 100, `${label}: concentration is invalid.`, errors);
  }

  const transistors = requireArray('transistors');
  checkUnique(transistors, 'transistors');
  for (const [index, item] of transistors.entries()) {
    const label = `transistors[${index}]`;
    if (!isRecord(item) || !validateBase(item, label, 'transistor', errors)) continue;
    check(item.channel === 'nmos' || item.channel === 'pmos', `${label}: channel is invalid.`, errors);
    validateRef(item.bodyMaterial, `${label}.bodyMaterial`, errors);
    validateRef(item.sourceMaterial, `${label}.sourceMaterial`, errors);
    validateRef(item.drainMaterial, `${label}.drainMaterial`, errors);
    check(typeof item.insulated === 'boolean', `${label}: insulated must be boolean.`, errors);
    check(typeof item.bodyTied === 'boolean', `${label}: bodyTied must be boolean.`, errors);
    for (const key of ['gateConnected', 'sourceConnected', 'drainConnected']) {
      check(typeof item[key] === 'boolean', `${label}: ${key} must be boolean.`, errors);
    }
    check(item.bodyTerminal === 'source' || item.bodyTerminal === 'none', `${label}: bodyTerminal is invalid.`, errors);
    check(isFiniteNumber(item.widthMicrons) && item.widthMicrons > 0 && item.widthMicrons <= 1000, `${label}: width is invalid.`, errors);
    check(isFiniteNumber(item.lengthMicrons) && item.lengthMicrons > 0 && item.lengthMicrons <= 1000, `${label}: length is invalid.`, errors);
    check(isFiniteNumber(item.thresholdVolts) && item.thresholdVolts >= 0 && item.thresholdVolts <= 10, `${label}: threshold is invalid.`, errors);
    check(Array.isArray(item.tests), `${label}: tests must be an array.`, errors);
    check(Array.isArray(item.assumptions), `${label}: assumptions must be an array.`, errors);
  }

  const circuits = requireArray('circuits');
  checkUnique(circuits, 'circuits');
  for (const [index, item] of circuits.entries()) {
    validateCircuit(item, `circuits[${index}]`, errors);
  }

  const components = requireArray('components');
  checkUnique(components, 'components');
  for (const [index, item] of components.entries()) {
    const label = `components[${index}]`;
    if (!isRecord(item) || !validateBase(item, label, 'component', errors)) continue;
    check(typeof item.componentKind === 'string' && COMPONENT_KINDS.includes(item.componentKind), `${label}: componentKind is invalid.`, errors);
    check(item.bitWidth === 1 || item.bitWidth === 4 || item.bitWidth === 8, `${label}: bitWidth must be 1, 4 or 8.`, errors);
    for (const key of ['gateCount', 'transistorCount', 'areaUnits', 'capacitanceFfPerBit', 'leakageNa']) {
      check(isFiniteNumber(item[key]) && (item[key] as number) >= 0, `${label}: ${key} is invalid.`, errors);
    }
    if (item.criticalPathNs !== undefined) {
      check(isFiniteNumber(item.criticalPathNs) && item.criticalPathNs > 0, `${label}: criticalPathNs is invalid.`, errors);
    }
    if (item.operations !== undefined) {
      check(
        isRecord(item.operations) &&
          typeof item.operations.add === 'string' &&
          ALU_MODES.includes(item.operations.add) &&
          typeof item.operations.subtract === 'string' &&
          ALU_MODES.includes(item.operations.subtract),
        `${label}: operations are invalid.`,
        errors
      );
    }
    if (item.memory !== undefined) {
      check(
        Array.isArray(item.memory) &&
          item.memory.length <= 256 &&
          item.memory.every((v) => isFiniteNumber(v) && v >= 0 && v <= 255),
        `${label}: memory is invalid.`,
        errors
      );
    }
    check(Array.isArray(item.tests), `${label}: tests must be an array.`, errors);
    check(Array.isArray(item.assumptions), `${label}: assumptions must be an array.`, errors);
  }
}

function validateProgram(value: unknown, errors: string[]): void {
  if (!isRecord(value)) {
    errors.push('program: must be an object.');
    return;
  }
  check(isString(value.source, 20_000), 'program.source is invalid.', errors);
  check(Array.isArray(value.breakpoints) && value.breakpoints.length <= 16, 'program.breakpoints is invalid.', errors);
  if (Array.isArray(value.breakpoints)) {
    for (const bp of value.breakpoints) {
      check(isNonNegativeInt(bp) && bp >= 1, 'program.breakpoints entries must be positive line numbers.', errors);
    }
  }
  check(isFiniteNumber(value.speedMs) && value.speedMs >= 20 && value.speedMs <= 5000, 'program.speedMs is invalid.', errors);
  for (const key of ['assembled', 'loaded'] as const) {
    const program = value[key];
    if (program === undefined) continue;
    if (!isRecord(program)) {
      errors.push(`program.${key} must be an object.`);
      continue;
    }
    check(isString(program.source, 20_000), `program.${key}.source is invalid.`, errors);
    check(
      Array.isArray(program.bytes) &&
        program.bytes.length <= 16 &&
        program.bytes.every((b) => isFiniteNumber(b) && b >= 0 && b <= 255),
      `program.${key}.bytes must be at most 16 bytes in 0–255.`,
      errors
    );
    check(isRecord(program.labels), `program.${key}.labels is invalid.`, errors);
    check(isRecord(program.lineToAddr), `program.${key}.lineToAddr is invalid.`, errors);
    check(isRecord(program.addrToLine), `program.${key}.addrToLine is invalid.`, errors);
    check(Array.isArray(program.diagnostics), `program.${key}.diagnostics is invalid.`, errors);
    check(isFiniteNumber(program.assembledAt), `program.${key}.assembledAt is invalid.`, errors);
  }
}

function validateCpu(value: unknown, errors: string[]): void {
  if (!isRecord(value)) {
    errors.push('cpu: must be an object.');
    return;
  }
  check(value.mode === 'reference' || value.mode === 'blank' || value.mode === 'custom', 'cpu.mode is invalid.', errors);
  const routing = value.routing;
  if (!isRecord(routing)) {
    errors.push('cpu.routing must be an object.');
  } else {
    for (const key of ROUTE_KEYS) {
      check(typeof routing[key] === 'boolean', `cpu.routing.${key} must be boolean.`, errors);
    }
  }
  const slots = value.slots;
  if (!isRecord(slots)) {
    errors.push('cpu.slots must be an object.');
  } else {
    for (const slot of SLOT_KEYS) validateRef(slots[slot], `cpu.slots.${slot}`, errors);
  }
}

function validateEnergy(value: unknown, errors: string[]): void {
  if (!isRecord(value)) {
    errors.push('energy: must be an object.');
    return;
  }
  const conditions = value.conditions;
  if (!isRecord(conditions)) {
    errors.push('energy.conditions must be an object.');
  } else {
    check(
      isFiniteNumber(conditions.voltageV) && (conditions.voltageV as number) > 0 && (conditions.voltageV as number) <= 20,
      'energy.conditions.voltageV is invalid.',
      errors
    );
    check(
      isFiniteNumber(conditions.clockPeriodUs) && (conditions.clockPeriodUs as number) > 0,
      'energy.conditions.clockPeriodUs is invalid.',
      errors
    );
  }
  if (value.baseline === undefined) return;
  const baseline = value.baseline;
  if (!isRecord(baseline)) {
    errors.push('energy.baseline must be an object.');
    return;
  }
  check(isString(baseline.fingerprint, 128), 'energy.baseline.fingerprint is invalid.', errors);
  check(isString(baseline.programHash, 128), 'energy.baseline.programHash is invalid.', errors);
  check(isFiniteNumber(baseline.savedAt), 'energy.baseline.savedAt is invalid.', errors);
  check(isString(baseline.designSummary, 1000), 'energy.baseline.designSummary is invalid.', errors);
  check(isRecord(baseline.conditions), 'energy.baseline.conditions is invalid.', errors);
  if (!isRecord(baseline.report)) {
    errors.push('energy.baseline.report must be an object.');
    return;
  }
  const report = baseline.report;
  for (const key of [
    'durationS',
    'voltageV',
    'totalEnergyJ',
    'switchingEnergyJ',
    'leakageEnergyJ',
    'conductingEnergyJ',
    'averagePowerW',
    'transitions',
    'transistorCount',
    'areaUnits'
  ]) {
    check(isFiniteNumber(report[key]), `energy.baseline.report.${key} is invalid.`, errors);
  }
  check(Array.isArray(report.components), 'energy.baseline.report.components is invalid.', errors);
  check(Array.isArray(report.assumptions), 'energy.baseline.report.assumptions is invalid.', errors);
  check(Array.isArray(report.conditions), 'energy.baseline.report.conditions is invalid.', errors);
}

function validateWorkbench(value: unknown, errors: string[]): void {
  if (!isRecord(value)) {
    errors.push('workbench: must be an object.');
    return;
  }
  if (!isRecord(value.atom)) {
    errors.push('workbench.atom must be an object.');
  } else {
    const atom = value.atom;
    check(isString(atom.name, 200), 'workbench.atom.name is invalid.', errors);
    check(isFiniteNumber(atom.protons) && atom.protons >= 1 && atom.protons <= 20, 'workbench.atom.protons is invalid.', errors);
    check(isFiniteNumber(atom.neutrons) && atom.neutrons >= 0 && atom.neutrons <= 30, 'workbench.atom.neutrons is invalid.', errors);
    check(isFiniteNumber(atom.electrons) && atom.electrons >= 0 && atom.electrons <= 20, 'workbench.atom.electrons is invalid.', errors);
  }
  if (!isRecord(value.material)) {
    errors.push('workbench.material must be an object.');
  } else {
    const material = value.material;
    check(isString(material.name, 200), 'workbench.material.name is invalid.', errors);
    validateRef(material.sourceAtom, 'workbench.material.sourceAtom', errors);
    check(material.dopant === 'none' || material.dopant === 'phosphorus' || material.dopant === 'boron', 'workbench.material.dopant is invalid.', errors);
    check(isFiniteNumber(material.concentration) && material.concentration >= 0 && material.concentration <= 100, 'workbench.material.concentration is invalid.', errors);
    check(isFiniteNumber(material.field) && material.field >= 0 && material.field <= 100, 'workbench.material.field is invalid.', errors);
    check(material.fieldDirection === 'left' || material.fieldDirection === 'right', 'workbench.material.fieldDirection is invalid.', errors);
    check(isFiniteNumber(material.crystalSize) && material.crystalSize >= 2 && material.crystalSize <= 6, 'workbench.material.crystalSize is invalid.', errors);
  }
  if (!isRecord(value.transistor)) {
    errors.push('workbench.transistor must be an object.');
  } else {
    const t = value.transistor;
    check(isString(t.name, 200), 'workbench.transistor.name is invalid.', errors);
    check(t.channel === 'nmos' || t.channel === 'pmos', 'workbench.transistor.channel is invalid.', errors);
    validateRef(t.bodyMaterial, 'workbench.transistor.bodyMaterial', errors);
    validateRef(t.sourceMaterial, 'workbench.transistor.sourceMaterial', errors);
    validateRef(t.drainMaterial, 'workbench.transistor.drainMaterial', errors);
    for (const key of ['insulated', 'bodyTied', 'gateConnected', 'sourceConnected', 'drainConnected']) {
      check(typeof t[key] === 'boolean', `workbench.transistor.${key} must be boolean.`, errors);
    }
    check(t.bodyTerminal === 'source' || t.bodyTerminal === 'none', 'workbench.transistor.bodyTerminal is invalid.', errors);
    for (const key of ['widthMicrons', 'lengthMicrons', 'thresholdVolts', 'gateV', 'sourceV', 'drainV']) {
      check(isFiniteNumber(t[key]), `workbench.transistor.${key} is invalid.`, errors);
    }
  }
  for (const [key, model] of [
    ['logic', 'cmos'],
    ['digital', 'logic']
  ] as const) {
    if (!isRecord(value[key])) {
      errors.push(`workbench.${key} must be an object.`);
      continue;
    }
    const wb = value[key];
    check(wb.origin === 'built-in' || wb.origin === 'personal' || wb.origin === 'draft', `workbench.${key}.origin is invalid.`, errors);
    check(typeof wb.dirty === 'boolean', `workbench.${key}.dirty must be boolean.`, errors);
    if (validateCircuit(wb.design, `workbench.${key}.design`, errors) && isRecord(wb.design)) {
      check(wb.design.model === model, `workbench.${key}.design must use the ${model} model.`, errors);
    }
  }
  check(
    typeof value.componentFocus === 'string' && COMPONENT_KINDS.includes(value.componentFocus),
    'workbench.componentFocus is invalid.',
    errors
  );
  check(value.challenge === null || value.challenge === 'nand-xor' || value.challenge === 'hold-three' || value.challenge === 'energy-budget', 'workbench.challenge is invalid.', errors);
  if (!isRecord(value.inspect)) {
    errors.push('workbench.inspect must be an object.');
  } else {
    const inspect = value.inspect;
    check(typeof inspect.fromCpu === 'boolean', 'workbench.inspect.fromCpu must be boolean.', errors);
    if (inspect.focus !== undefined) {
      check(SLOT_KEYS.includes(inspect.focus as (typeof SLOT_KEYS)[number]), 'workbench.inspect.focus is invalid.', errors);
    }
  }
}

function validateProjectData(value: unknown): string[] {
  const errors: string[] = [];
  if (!isRecord(value)) return ['Project must be an object.'];
  check(value.schemaVersion === 1, 'Unsupported project schemaVersion. This build supports version 1.', errors);
  check(isString(value.id, 160), 'Project id is invalid.', errors);
  check(isString(value.name, 200), 'Project name is invalid.', errors);
  check(isFiniteNumber(value.createdAt), 'Project createdAt is invalid.', errors);
  check(isFiniteNumber(value.updatedAt), 'Project updatedAt is invalid.', errors);
  check(typeof value.openLab === 'string' && LAB_IDS.includes(value.openLab as LabId), 'Project openLab is invalid.', errors);
  check(typeof value.mode === 'string' && MODES.includes(value.mode as Mode), 'Project mode is invalid.', errors);
  validateArtifacts(value, errors);
  validateProgram(value.program, errors);
  validateCpu(value.cpu, errors);
  validateEnergy(value.energy, errors);
  if (!isRecord(value.progress)) {
    errors.push('progress must be an object.');
  } else {
    const progress = value.progress;
    check(Array.isArray(progress.visited), 'progress.visited must be an array.', errors);
    check(Array.isArray(progress.completed), 'progress.completed must be an array.', errors);
    check(isRecord(progress.predictions), 'progress.predictions must be an object.', errors);
    if (Array.isArray(progress.visited)) {
      check(progress.visited.every((v) => typeof v === 'string' && LAB_IDS.includes(v as LabId)), 'progress.visited contains an invalid Lab id.', errors);
    }
    if (Array.isArray(progress.completed)) {
      check(progress.completed.every((v) => typeof v === 'string' && LAB_IDS.includes(v as LabId)), 'progress.completed contains an invalid Lab id.', errors);
    }
  }
  if (!isRecord(value.settings)) {
    errors.push('settings must be an object.');
  } else {
    check(typeof value.settings.reducedMotion === 'boolean', 'settings.reducedMotion must be boolean.', errors);
  }
  validateWorkbench(value.workbench, errors);
  if (errors.length > 0) return errors;

  const project = value as unknown as ProjectData;

  // Validate exact-version references after the base structure is trusted.
  // Resolvers include immutable history snapshots (not only current revisions).
  for (const material of project.materials) {
    if (!findAtomRevision(project, material.sourceAtom)) {
      errors.push(`Material “${material.name}” references a missing atom revision.`);
    }
  }
  for (const transistor of project.transistors) {
    for (const [slot, ref] of [
      ['body', transistor.bodyMaterial],
      ['source', transistor.sourceMaterial],
      ['drain', transistor.drainMaterial]
    ] as const) {
      if (!findMaterial(project, ref)) {
        errors.push(`Transistor “${transistor.name}” references a missing ${slot} material revision.`);
      }
    }
  }
  for (const circuit of project.circuits) {
    for (const part of circuit.parts) {
      if (part.type === 'chip') {
        if (!part.refId || !findCircuit(project, part.refId, part.refRevision)) {
          errors.push(`Circuit “${circuit.name}” has a component instance with a missing definition revision.`);
        }
      }
      if (part.transistorRef) {
        if (!findTransistor(project, part.transistorRef)) {
          errors.push(`Circuit “${circuit.name}” references a missing saved transistor revision.`);
        }
      }
    }
  }
  for (const slot of SLOT_KEYS) {
    const ref = project.cpu.slots[slot];
    const component = findComponent(project, ref);
    if (!component) {
      errors.push(`CPU slot “${slot}” references a missing component revision.`);
    } else if (component.componentKind !== (slot === 'accumulator' ? 'register' : slot)) {
      errors.push(`CPU slot “${slot}” is filled with an incompatible component.`);
    }
  }
  if (project.workbench.material.sourceAtom) {
    if (!findAtomRevision(project, project.workbench.material.sourceAtom)) {
      errors.push('Material workbench references a missing atom revision.');
    }
  }
  for (const ref of [project.workbench.transistor.bodyMaterial, project.workbench.transistor.sourceMaterial, project.workbench.transistor.drainMaterial]) {
    if (!findMaterial(project, ref)) {
      errors.push('Transistor workbench references a missing material revision.');
    }
  }
  // Workbench circuit references and recursive containment.
  for (const wbKey of ['logic', 'digital'] as const) {
    const wbDesign = project.workbench[wbKey].design;
    for (const part of wbDesign.parts) {
      if (part.type === 'chip') {
        const child = findCircuit(project, part.refId, part.refRevision);
        if (!child) errors.push(`Workbench ${wbKey} design references a missing component revision.`);
        if (part.refId === wbDesign.id) errors.push(`Workbench ${wbKey} design contains itself recursively.`);
      }
    }
  }
  const completed = new Set<string>();
  const visiting = new Set<string>();
  const visitCircuit = (circuit: CircuitDesign, path: string[]): void => {
    const key = `${circuit.id}@${circuit.revision}`;
    if (visiting.has(key)) {
      errors.push(`Recursive component containment detected: ${[...path, key].join(' → ')}.`);
      return;
    }
    if (completed.has(key)) return;
    visiting.add(key);
    for (const part of circuit.parts) {
      if (part.type === 'chip' && part.refId) {
        const child = findCircuit(project, part.refId, part.refRevision);
        if (child) visitCircuit(child, [...path, key]);
      }
    }
    visiting.delete(key);
    completed.add(key);
  };
  for (const c of project.circuits) visitCircuit(c, []);
  return errors;
}

export function validateProject(value: unknown): ValidationResult {
  const errors = validateProjectData(value);
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, errors: [], project: value as ProjectData };
}

export function createExportEnvelope(project: ProjectData): ExportEnvelope {
  return {
    app: APP_ID,
    exportVersion: EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    project
  };
}

export function exportProjectJson(project: ProjectData): string {
  return JSON.stringify(createExportEnvelope(project), null, 2);
}

export function parseImportFile(text: string): ValidationResult {
  if (text.length > MAX_IMPORT_BYTES) {
    return { ok: false, errors: ['Import file is larger than the 2 MB safety limit.'] };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, errors: ['Import is not valid JSON.'] };
  }
  if (!isRecord(parsed)) return { ok: false, errors: ['Import root must be an object.'] };
  if (parsed.app !== APP_ID) return { ok: false, errors: ['This file was not exported by Silicon Studio.'] };
  if (parsed.exportVersion !== EXPORT_VERSION) {
    return { ok: false, errors: [`Unsupported exportVersion ${String(parsed.exportVersion)}. Supported version: ${EXPORT_VERSION}.`] };
  }
  if (!isString(parsed.exportedAt, 100)) {
    return { ok: false, errors: ['exportedAt is invalid.'] };
  }
  return validateProject(parsed.project);
}

export function decodeProjectForStorage(value: unknown): ValidationResult {
  return validateProject(value);
}
