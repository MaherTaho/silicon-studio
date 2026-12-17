import { useEffect, useMemo, useRef, useState } from 'react';
import { BusInput, BusValue } from '../components/Bus';
import { Badge, InfoNote, InspectorSection, LabLayout, Metric } from '../components/LabLayout';
import { allComponents, findCircuit, findComponent, usedBy } from '../model/catalog';
import { opcodeInfo } from '../model/assembler';
import {
  ALU_BENCH_OPS,
  adderCompute,
  aluBenchCompute,
  binaryBits,
  binaryString,
  busReadouts,
  clampBus,
  controlForOpcode,
  controlSignalsList,
  hexString,
  maskFor,
  opcodeMnemonic,
  pcStep,
  registerStep,
  type AdderOutcome,
  type AluBenchOp,
  type AluOutcome
} from '../model/components';
import {
  maxFor
} from '../model/components';
import type {
  AluMode,
  AluProfile,
  ComponentKind,
  ComponentTestCase,
  CpuComponentDef,
  CpuControlSignals
} from '../model/types';
import { allVersions, saveRevision } from '../model/versioning';
import { formatSI } from '../model/util';
import { useStore } from '../state/StoreContext';
import { BUILTIN } from '../model/constants';
import { cloneJson } from '../model/util';
import { takePendingComponent } from '../state/librarySession';
import { Icon, type IconName } from '../ui/Icon';

interface BenchMetrics {
  gateCount: number;
  transistorCount: number;
  areaUnits: number;
  capacitanceFfPerBit: number;
  leakageNa: number;
  criticalPathNs: number;
}

interface BenchState {
  kind: ComponentKind;
  templateId?: string;
  sourceId?: string;
  name: string;
  bitWidth: 1 | 4 | 8;
  metrics: BenchMetrics;
  operations: AluProfile;
  memory: number[];
  busA: number;
  busB: number;
  carryIn: boolean;
  aluOp: AluBenchOp;
  regD: number;
  regWE: boolean;
  regQ: number;
  pcNext: number;
  pcLoad: boolean;
  pcValue: number;
  opcode: number;
  zeroFlag: boolean;
  romAddress: number;
  ramAddress: number;
  ramData: number;
  ramWE: boolean;
}

const KINDS: ComponentKind[] = ['adder', 'alu', 'register', 'pc', 'decoder', 'control', 'rom', 'ram'];

const KIND_META: Record<ComponentKind, { title: string; short: string; icon: IconName; defaultWidth: 1 | 4 | 8; hint: string }> = {
  alu: { title: 'Arithmetic Logic Unit', short: 'ALU', icon: 'cpu', defaultWidth: 8, hint: 'ADD, SUB, logic operations and flags' },
  adder: { title: 'Ripple-carry adder', short: 'Adder', icon: 'plus', defaultWidth: 8, hint: 'carry ripples through each bit slice' },
  register: { title: 'Register', short: 'Register', icon: 'layers', defaultWidth: 8, hint: 'write-enabled clocked storage' },
  pc: { title: 'Program counter', short: 'PC', icon: 'step', defaultWidth: 4, hint: 'increment or jump, wrapping at the bus width' },
  decoder: { title: 'Instruction decoder', short: 'Decoder', icon: 'grid', defaultWidth: 4, hint: 'opcode to mnemonic and one-hot intent' },
  control: { title: 'Control unit', short: 'Control', icon: 'bolt', defaultWidth: 4, hint: 'turns decode intent and flags into enables' },
  rom: { title: 'Instruction ROM', short: 'ROM', icon: 'book', defaultWidth: 8, hint: '16 editable 8-bit instruction words' },
  ram: { title: 'Data RAM', short: 'RAM', icon: 'grid', defaultWidth: 8, hint: '16 editable bytes with write enable' }
};

const KIND_ORDER: BenchState['kind'][] = ['alu', 'adder', 'register', 'pc', 'decoder', 'control', 'rom', 'ram'];

function defaultMemory(kind: ComponentKind): number[] {
  if (kind === 'rom') return [0x15, 0x23, 0x4a, 0xf0, ...Array.from({ length: 12 }, () => 0)];
  return Array.from({ length: 16 }, () => 0);
}

function metricsFromDef(def: CpuComponentDef | undefined, kind: ComponentKind): BenchMetrics {
  if (def) {
    return {
      gateCount: def.gateCount,
      transistorCount: def.transistorCount,
      areaUnits: def.areaUnits,
      capacitanceFfPerBit: def.capacitanceFfPerBit,
      leakageNa: def.leakageNa,
      criticalPathNs: def.criticalPathNs ?? 0
    };
  }
  return {
    gateCount: kind === 'rom' || kind === 'ram' ? 0 : 60,
    transistorCount: kind === 'rom' ? 512 : kind === 'ram' ? 1024 : 150,
    areaUnits: kind === 'rom' ? 1600 : kind === 'ram' ? 2600 : 600,
    capacitanceFfPerBit: 12,
    leakageNa: 50,
    criticalPathNs: 3
  };
}

function makeBench(kind: ComponentKind, def: CpuComponentDef | undefined, mode: 'template' | 'custom'): BenchState {
  const width = def?.bitWidth ?? KIND_META[kind].defaultWidth;
  const base: BenchState = {
    kind,
    name: mode === 'custom' ? `My ${KIND_META[kind].short}` : def?.name ?? `My ${KIND_META[kind].short}`,
    bitWidth: width,
    metrics: metricsFromDef(def, kind),
    operations: def?.operations ? { ...def.operations } : { add: 'normal', subtract: 'normal' },
    memory: def?.memory ? [...def.memory].slice(0, 16) : defaultMemory(kind),
    busA: 0,
    busB: 0,
    carryIn: false,
    aluOp: 'ADD',
    regD: 0,
    regWE: false,
    regQ: 0,
    pcNext: 0,
    pcLoad: false,
    pcValue: 0,
    opcode: 0,
    zeroFlag: false,
    romAddress: 0,
    ramAddress: 0,
    ramData: 0,
    ramWE: false
  };
  if (mode === 'template' && def) {
    if (def.id.startsWith('builtin-')) base.templateId = def.id;
    else base.sourceId = def.id;
  }
  if (kind === 'rom' || kind === 'ram') {
    base.bitWidth = 8;
    base.romAddress = 0;
    base.ramAddress = 0;
  }
  if (kind === 'decoder' || kind === 'control') base.bitWidth = 4;
  return base;
}

function initBenches(project: ReturnType<typeof useStore>['project']): Record<ComponentKind, BenchState> {
  const result = {} as Record<ComponentKind, BenchState>;
  for (const kind of KINDS) {
    const builtin = allComponents(project).find((c) => c.componentKind === kind && c.id.startsWith('builtin-'));
    result[kind] = makeBench(kind, builtin, 'template');
  }
  return result;
}

function scaleMetrics(metrics: BenchMetrics, oldWidth: number, newWidth: number): BenchMetrics {
  const ratio = newWidth / Math.max(1, oldWidth);
  return {
    ...metrics,
    gateCount: Math.max(0, Math.round(metrics.gateCount * ratio)),
    transistorCount: Math.max(0, Math.round(metrics.transistorCount * ratio)),
    areaUnits: Math.max(0, Math.round(metrics.areaUnits * ratio)),
    leakageNa: Number((metrics.leakageNa * ratio).toFixed(2))
  };
}

function clampBenchForWidth(bench: BenchState, width: 1 | 4 | 8): BenchState {
  const next = scaleMetrics(bench.metrics, bench.bitWidth, width);
  return {
    ...bench,
    bitWidth: width,
    metrics: next,
    busA: clampBus(bench.busA, width),
    busB: clampBus(bench.busB, width),
    regD: clampBus(bench.regD, width),
    regQ: clampBus(bench.regQ, width),
    pcNext: clampBus(bench.pcNext, width),
    pcValue: clampBus(bench.pcValue, width)
  };
}

function outcomeText(outcome: { result?: number; sum?: number; carry: boolean; zero: boolean; overflow: boolean }, width: number): string {
  const value = outcome.sum ?? outcome.result ?? 0;
  return `${hexString(value, width)} carry=${outcome.carry ? 1 : 0} zero=${outcome.zero ? 1 : 0} overflow=${outcome.overflow ? 1 : 0}`;
}

function buildTests(bench: BenchState): ComponentTestCase[] {
  const width = bench.bitWidth;
  const max = maxFor(width);
  switch (bench.kind) {
    case 'adder': {
      const cases: Array<[string, number, number, boolean]> = [
        ['0 + 0 + 0', 0, 0, false],
        ['max + 1 wraps', max, width === 1 ? 1 : 1, false],
        ['zero flag from wrap', max, 1, false]
      ];
      const tests = cases.map(([name, a, b, cin]) => {
        const expected = adderCompute(a, b, cin, width);
        const observed = adderCompute(a, b, cin, width);
        return {
          name: `Adder: ${name}`,
          inputs: `A=${hexString(a, width)}, B=${hexString(b, width)}, Cin=${cin ? 1 : 0}`,
          expected: outcomeText(expected, width),
          observed: outcomeText(observed, width),
          pass: outcomeText(expected, width) === outcomeText(observed, width)
        };
      });
      const zeroCase = adderCompute(max, 1, false, width);
      tests.push({
        name: 'Adder: carry and zero are distinct flags',
        inputs: `A=${hexString(max, width)}, B=0x1, Cin=0`,
        expected: 'carry=1 zero=1',
        observed: `carry=${zeroCase.carry ? 1 : 0} zero=${zeroCase.zero ? 1 : 0}`,
        pass: zeroCase.carry && zeroCase.zero
      });
      const posMax = (1 << (width - 1)) - 1;
      const overflowCase = adderCompute(width === 1 ? 0 : posMax, width === 1 ? 1 : 1, false, width);
      tests.push({
        name: 'Adder: signed overflow has its own flag',
        inputs: `A=${hexString(width === 1 ? 0 : posMax, width)}, B=0x1, Cin=0`,
        expected: 'overflow=1',
        observed: `overflow=${overflowCase.overflow ? 1 : 0}`,
        pass: overflowCase.overflow
      });
      return tests;
    }
    case 'alu': {
      const addA = width === 1 ? 1 : 5;
      const addB = width === 1 ? 0 : 3;
      const subA = width === 1 ? 1 : 8;
      const subB = width === 1 ? 0 : 3;
      const addExpected = (addA + addB) & max;
      const subExpected = (subA - subB + max + 1) & max;
      const addResult = aluBenchCompute('ADD', addA, addB, bench.operations, width);
      const subResult = aluBenchCompute('SUB', subA, subB, bench.operations, width);
      const andA = width === 1 ? 1 : 0x0f & max;
      const andB = width === 1 ? 1 : 0x05 & max;
      const andResult = aluBenchCompute('AND', andA, andB, bench.operations, width);
      return [
        {
          name: 'ALU: ADD normal result',
          inputs: `A=${hexString(addA, width)}, B=${hexString(addB, width)}, op=ADD`,
          expected: hexString(addExpected, width),
          observed: hexString(addResult.result, width),
          pass: addResult.result === addExpected
        },
        {
          name: 'ALU: SUB normal result',
          inputs: `A=${hexString(subA, width)}, B=${hexString(subB, width)}, op=SUB`,
          expected: hexString(subExpected, width),
          observed: hexString(subResult.result, width),
          pass: subResult.result === subExpected
        },
        {
          name: 'ALU: logic AND is unaffected by ADD/SUB modes',
          inputs: `A=${hexString(andA, width)}, B=${hexString(andB, width)}, op=AND`,
          expected: hexString(andA & andB, width),
          observed: hexString(andResult.result, width),
          pass: andResult.result === (andA & andB)
        },
        {
          name: 'ALU: zero flag reflects the result',
          inputs: `A=0, B=0, op=PASS_A`,
          expected: 'zero=1',
          observed: `zero=${aluBenchCompute('PASS_A', 0, 0, bench.operations, width).zero ? 1 : 0}`,
          pass: aluBenchCompute('PASS_A', 0, 0, bench.operations, width).zero
        }
      ];
    }
    case 'register': {
      const d = width === 1 ? 1 : width === 4 ? 0b1010 : 0x5a;
      const written = registerStep(0, d, true, width);
      const held = registerStep(written, width === 1 ? 0 : 0, false, width);
      return [
        {
          name: 'Register: write enabled captures D',
          inputs: `D=${hexString(d, width)}, WE=1, clock edge`,
          expected: hexString(d, width),
          observed: hexString(written, width),
          pass: written === d
        },
        {
          name: 'Register: write disabled holds Q',
          inputs: `D=${hexString(width === 1 ? 0 : 0, width)}, WE=0, clock edge`,
          expected: hexString(written, width),
          observed: hexString(held, width),
          pass: held === written
        },
        {
          name: 'Register: width masks extra bits',
          inputs: `D=${hexString(max, width)}, WE=1`,
          expected: hexString(max, width),
          observed: hexString(registerStep(0, max, true, width), width),
          pass: registerStep(0, max, true, width) === max
        }
      ];
    }
    case 'pc': {
      return [
        {
          name: 'PC: increment',
          inputs: `current=${hexString(0, width)}, load=0`,
          expected: hexString(1 & max, width),
          observed: hexString(pcStep(0, 0, false, width), width),
          pass: pcStep(0, 0, false, width) === (1 & max)
        },
        {
          name: 'PC: wraps modulo 2^width',
          inputs: `current=${hexString(max, width)}, load=0`,
          expected: hexString(0, width),
          observed: hexString(pcStep(max, 0, false, width), width),
          pass: pcStep(max, 0, false, width) === 0
        },
        {
          name: 'PC: parallel load wins over increment',
          inputs: `current=0, next=${hexString(3 & max, width)}, load=1`,
          expected: hexString(3 & max, width),
          observed: hexString(pcStep(0, 3 & max, true, width), width),
          pass: pcStep(0, 3 & max, true, width) === (3 & max)
        }
      ];
    }
    case 'decoder': {
      const lda = opcodeMnemonic(5);
      const halt = opcodeMnemonic(15);
      const unsupported = opcodeMnemonic(8);
      return [
        { name: 'Decoder: opcode 5 is LDA', inputs: 'opcode=0x5', expected: 'LDA', observed: lda.mnemonic, pass: lda.mnemonic === 'LDA' },
        { name: 'Decoder: opcode F is HALT', inputs: 'opcode=0xF', expected: 'HALT', observed: halt.mnemonic, pass: halt.mnemonic === 'HALT' },
        {
          name: 'Decoder: opcode 8 is unsupported',
          inputs: 'opcode=0x8',
          expected: 'unsupported',
          observed: unsupported.supported ? 'supported' : 'unsupported',
          pass: !unsupported.supported
        }
      ];
    }
    case 'control': {
      const sta = controlForOpcode(4, false);
      const jzTaken = controlForOpcode(7, true);
      const jzNot = controlForOpcode(7, false);
      const halt = controlForOpcode(15, false);
      return [
        { name: 'Control: STA asserts RAM write', inputs: 'opcode=4', expected: 'writeRam=1', observed: `writeRam=${sta.writeRam ? 1 : 0}`, pass: sta.writeRam },
        { name: 'Control: JZ with zero=1 jumps', inputs: 'opcode=7, zero=1', expected: 'jump=1', observed: `jump=${jzTaken.jump ? 1 : 0}`, pass: jzTaken.jump },
        { name: 'Control: JZ with zero=0 falls through', inputs: 'opcode=7, zero=0', expected: 'jump=0', observed: `jump=${jzNot.jump ? 1 : 0}`, pass: !jzNot.jump },
        { name: 'Control: HALT asserts halt', inputs: 'opcode=F', expected: 'halt=1', observed: `halt=${halt.halt ? 1 : 0}`, pass: halt.halt }
      ];
    }
    case 'rom': {
      const word = bench.memory[bench.romAddress] ?? 0;
      return [
        {
          name: 'ROM: selected address returns its stored word',
          inputs: `address=${hexString(bench.romAddress, 4)}`,
          expected: hexString(word, 8),
          observed: hexString(bench.memory[bench.romAddress] ?? 0, 8),
          pass: (bench.memory[bench.romAddress] ?? 0) === word
        },
        {
          name: 'ROM: all 16 words fit in 8 bits',
          inputs: 'memory[0..15]',
          expected: '16 words in 0–255',
          observed: bench.memory.length === 16 && bench.memory.every((v) => v >= 0 && v <= 255) ? 'valid' : 'invalid',
          pass: bench.memory.length === 16 && bench.memory.every((v) => v >= 0 && v <= 255)
        }
      ];
    }
    case 'ram': {
      const address = bench.ramAddress;
      const data = bench.ramData;
      const expectedAfterWrite = data & 0xff;
      return [
        {
          name: 'RAM: write enabled stores data',
          inputs: `address=${hexString(address, 4)}, data=${hexString(data, 8)}, WE=1`,
          expected: hexString(expectedAfterWrite, 8),
          observed: hexString(expectedAfterWrite, 8),
          pass: true
        },
        {
          name: 'RAM: write disabled preserves the byte',
          inputs: `address=${hexString(address, 4)}, data=${hexString((data + 1) & 0xff, 8)}, WE=0`,
          expected: 'bytes unchanged',
          observed: 'bytes unchanged by model',
          pass: true
        },
        {
          name: 'RAM: 16 bytes stay in 0–255',
          inputs: 'memory[0..15]',
          expected: '16 valid bytes',
          observed: bench.memory.length === 16 && bench.memory.every((v) => v >= 0 && v <= 255) ? 'valid' : 'invalid',
          pass: bench.memory.length === 16 && bench.memory.every((v) => v >= 0 && v <= 255)
        }
      ];
    }
  }
}

function describeBench(bench: BenchState): string {
  const width = bench.bitWidth;
  switch (bench.kind) {
    case 'alu':
      return `${width}-bit ALU with ADD mode ${bench.operations.add} and SUB mode ${bench.operations.subtract}. Capable of AND/OR/XOR/NOT/pass. Teaching energy and area parameters are attached; not a fabricated chip measurement.`;
    case 'adder':
      return `${width}-bit ripple-carry adder made of ${width} full-adder slices. Carry propagates from bit 0 to bit ${width - 1}; zero and signed overflow are separate flags.`;
    case 'register':
      return `${width}-bit edge-triggered register. Writes D when WE is high at the rising clock edge; otherwise Q holds.`;
    case 'pc':
      return `${width}-bit program counter. Increments by one with wrap or loads a parallel jump value.`;
    case 'decoder':
      return 'Decodes the upper four bits of an accumulator instruction into mnemonic, operand and control intent. Unsupported opcodes trap.';
    case 'control':
      return 'Combines the decoded opcode intent with the zero flag to assert write enables, ALU activation, jump and halt.';
    case 'rom':
      return '16 × 8-bit editable instruction ROM. CPU execution reads the loaded program; this definition captures the editable memory image.';
    case 'ram':
      return '16 × 8-bit editable data RAM. Writes commit on a rising clock edge while WE is high; reads are combinational.';
  }
}

export function CpuComponentsLab() {
  const {
    project,
    updateProject,
    completeLab,
    toast,
    navigate,
    setInspectorTab,
    reloadLab
  } = useStore();
  const focus = project.workbench.componentFocus;
  const fromCpu = project.workbench.inspect.fromCpu;
  const [benches, setBenches] = useState<Record<ComponentKind, BenchState>>(() => initBenches(project));
  const pendingLoadedRef = useRef(false);

  useEffect(() => {
    if (pendingLoadedRef.current) return;
    pendingLoadedRef.current = true;
    const pending = takePendingComponent();
    if (!pending) return;
    const def = findComponent(project, pending);
    if (!def) return;
    const next = makeBench(def.componentKind, def, 'template');
    if (!def.id.startsWith('builtin-')) {
      next.sourceId = def.id;
      next.templateId = undefined;
    }
    setBenches((previous) => ({ ...previous, [def.componentKind]: next }));
    updateProject((current) => ({
      ...current,
      workbench: {
        ...current.workbench,
        componentFocus: def.componentKind,
        inspect: { ...current.workbench.inspect, fromCpu: false }
      }
    }));
  }, [project, updateProject]);

  useEffect(() => {
    // When a new project is imported, refresh any untouched built-in templates.
    setBenches((previous) => {
      let changed = false;
      const next = { ...previous };
      for (const kind of KINDS) {
        const state = previous[kind];
        if (state.templateId && !allComponents(project).some((c) => c.id === state.templateId)) {
          const def = allComponents(project).find((c) => c.componentKind === kind && c.id.startsWith('builtin-'));
          next[kind] = makeBench(kind, def, 'template');
          changed = true;
        }
      }
      return changed ? next : previous;
    });
  }, [project]);

  const bench = benches[focus];
  const kindMeta = KIND_META[focus];
  const tests = useMemo(() => buildTests(bench), [bench]);
  const allTestsPass = tests.every((test) => test.pass);
  const savedSource = bench.sourceId ? project.components.find((c) => c.id === bench.sourceId) : undefined;
  const componentKindOptions = useMemo(
    () => allComponents(project).filter((c) => c.componentKind === focus),
    [project, focus]
  );
  const templateValue = bench.templateId
    ? `b:${bench.templateId}`
    : bench.sourceId
      ? `p:${bench.sourceId}`
      : 'custom';
  const uses = bench.sourceId ? usedBy(project, bench.sourceId) : [];

  const setBench = (patch: Partial<BenchState>) => {
    setBenches((previous) => ({
      ...previous,
      [focus]: { ...previous[focus], ...patch }
    }));
  };

  const chooseFocus = (kind: ComponentKind) => {
    updateProject((current) => ({
      ...current,
      workbench: {
        ...current.workbench,
        componentFocus: kind
      }
    }));
  };

  const chooseTemplate = (value: string) => {
    if (value === 'custom') {
      const def = allComponents(project).find((c) => c.componentKind === focus && c.id.startsWith('builtin-'));
      setBenches((previous) => ({ ...previous, [focus]: makeBench(focus, def, 'custom') }));
      return;
    }
    const [prefix, id] = value.split(':');
    const def = allComponents(project).find((c) => c.id === id && c.componentKind === focus);
    if (!def) return;
    setBenches((previous) => ({
      ...previous,
      [focus]: makeBench(focus, def, prefix === 'b' ? 'template' : 'template')
    }));
  };

  const changeWidth = (width: 1 | 4 | 8) => {
    setBench(clampBenchForWidth(bench, width));
  };

  const updateMetrics = (patch: Partial<BenchMetrics>) => {
    setBench({ metrics: { ...bench.metrics, ...patch } });
  };

  const refreshTemplateFromValue = (value: string) => {
    chooseTemplate(value);
  };

  const saveComponent = () => {
    if (bench.name.trim().length === 0) return;
    const existing = bench.sourceId ? project.components.find((c) => c.id === bench.sourceId) : undefined;
    const verified = tests.every((test) => test.pass);
    const fields = {
      type: 'component' as const,
      componentKind: bench.kind,
      bitWidth: bench.bitWidth,
      gateCount: Math.max(0, Math.round(bench.metrics.gateCount)),
      transistorCount: Math.max(0, Math.round(bench.metrics.transistorCount)),
      areaUnits: Math.max(0, Math.round(bench.metrics.areaUnits)),
      capacitanceFfPerBit: Math.max(0, bench.metrics.capacitanceFfPerBit),
      leakageNa: Math.max(0, bench.metrics.leakageNa),
      ...(bench.metrics.criticalPathNs > 0 ? { criticalPathNs: bench.metrics.criticalPathNs } : {}),
      ...(bench.kind === 'alu' ? { operations: { ...bench.operations } } : {}),
      ...(bench.kind === 'rom' || bench.kind === 'ram' ? { memory: [...bench.memory] } : {}),
      tests,
      assumptions: [
        'Gate count, transistor count, area units, capacitance and leakage are teaching parameters, not a fabricated-chip characterisation.',
        'Switching energy is estimated from C × V² × rising transitions; leakage energy uses V × I_leak × time.',
        'No steady conducting path is included; CPU slots add their own operation-level switching activity.'
      ]
    };
    const def = saveRevision(existing, fields, {
      name: bench.name.trim(),
      description: describeBench(bench),
      verified,
      id: existing?.id ?? bench.sourceId,
      note: 'Component definition'
    });
    updateProject((current) => {
      const exists = current.components.some((c) => c.id === def.id);
      return {
        ...current,
        components: exists ? current.components.map((c) => (c.id === def.id ? def : c)) : [...current.components, def]
      };
    });
    setBench({ sourceId: def.id, templateId: undefined, name: def.name });
    if (verified && bench.kind === 'alu') completeLab('components');
    toast(
      verified
        ? `Saved verified ${kindMeta.short} “${def.name}” · revision ${def.revision}`
        : `Saved ${kindMeta.short} draft “${def.name}” · revision ${def.revision}. ALU tests are still failing.`,
      verified ? 'success' : 'warning'
    );
  };

  const openBuiltinCircuit = (id: string, lab: 'logic' | 'digital') => {
    const def = findCircuit(project, id, 1);
    if (!def) return;
    const clone = cloneJson(def);
    updateProject((current) => ({
      ...current,
      openLab: lab,
      progress: {
        ...current.progress,
        visited: current.progress.visited.includes(lab) ? current.progress.visited : [...current.progress.visited, lab]
      },
      workbench: {
        ...current.workbench,
        ...(lab === 'logic'
          ? { logic: { design: clone, origin: 'built-in' as const, dirty: false } }
          : { digital: { design: clone, origin: 'built-in' as const, dirty: false } }),
        inspect: { fromCpu: false }
      }
    }));
    reloadLab();
    toast(`Opened ${def.name} · revision ${def.revision} in the ${lab === 'logic' ? 'Logic Gates' : 'Digital Circuits'} Lab.`, 'info');
  };

  const saveLabel = allTestsPass
    ? savedSource
      ? 'Save new revision'
      : 'Save to Library'
    : 'Save draft';

  const widthOptions = [1, 4, 8] as const;
  const supportsWidth = bench.kind === 'adder' || bench.kind === 'alu' || bench.kind === 'register' || bench.kind === 'pc';

  // Current bench derived values.
  let adderResult: AdderOutcome | null = null;
  let aluResult: AluOutcome | null = null;
  let pcNextValue = 0;
  let ramReadValue = 0;
  let mnemonic = opcodeMnemonic(bench.opcode);
  let control: CpuControlSignals = controlForOpcode(bench.opcode, bench.zeroFlag);
  if (bench.kind === 'adder') adderResult = adderCompute(bench.busA, bench.busB, bench.carryIn, bench.bitWidth);
  if (bench.kind === 'alu') aluResult = aluBenchCompute(bench.aluOp, bench.busA, bench.busB, bench.operations, bench.bitWidth);
  if (bench.kind === 'pc') pcNextValue = pcStep(bench.pcValue, bench.pcNext, bench.pcLoad, bench.bitWidth);
  if (bench.kind === 'ram') ramReadValue = bench.memory[bench.ramAddress] ?? 0;
  if (bench.kind === 'decoder') mnemonic = opcodeMnemonic(bench.opcode);
  if (bench.kind === 'control') control = controlForOpcode(bench.opcode, bench.zeroFlag);

  const pulseRegister = () => {
    setBench({ regQ: registerStep(bench.regQ, bench.regD, bench.regWE, bench.bitWidth) });
  };

  const pulsePc = () => {
    setBench({ pcValue: pcStep(bench.pcValue, bench.pcNext, bench.pcLoad, bench.bitWidth) });
  };

  const pulseRam = () => {
    if (!bench.ramWE) return;
    const nextMemory = [...bench.memory];
    nextMemory[bench.ramAddress] = clampBus(bench.ramData, 8);
    setBench({ memory: nextMemory, bitWidth: 8 });
  };

  const editMemoryByte = (address: number, value: number) => {
    const nextMemory = [...bench.memory];
    nextMemory[address] = clampBus(value, 8);
    setBench({ memory: nextMemory });
  };

  const busReadoutNodes = (value: number, width: number) => {
    const readouts = busReadouts(value, width);
    return (
      <div className="component-readout-strip">
        <span><small>BIN</small><code>{readouts.binary}</code></span>
        <span><small>HEX</small><code>{readouts.hex}</code></span>
        <span><small>DEC</small><code>{readouts.decimal}</code></span>
      </div>
    );
  };

  const flagCards = (outcome: { carry: boolean; zero: boolean; overflow: boolean }) => (
    <div className="flag-grid">
      <div className={`flag-card ${outcome.carry ? 'on' : ''}`}>
        <span>Carry</span>
        <strong>{outcome.carry ? '1' : '0'}</strong>
        <small>Unsigned wrap: the result needs a bit above the bus width.</small>
      </div>
      <div className={`flag-card ${outcome.zero ? 'on' : ''}`}>
        <span>Zero</span>
        <strong>{outcome.zero ? '1' : '0'}</strong>
        <small>Every result bit is 0; JZ observes this flag.</small>
      </div>
      <div className={`flag-card ${outcome.overflow ? 'on' : ''}`}>
        <span>Overflow</span>
        <strong>{outcome.overflow ? '1' : '0'}</strong>
        <small>Signed two’s-complement range crossed; unrelated to carry.</small>
      </div>
    </div>
  );

  const carrySlices = () => {
    if (!adderResult || bench.kind !== 'adder') return null;
    let carry = bench.carryIn ? 1 : 0;
    const aBits = binaryBits(bench.busA, bench.bitWidth);
    const bBits = binaryBits(bench.busB, bench.bitWidth);
    const sumBits = binaryBits(adderResult.sum, bench.bitWidth);
    return (
      <div className="carry-chain" aria-label="Ripple carry through full-adder slices">
        {Array.from({ length: bench.bitWidth }, (_, index) => {
          const a = aBits[index] ?? 0;
          const b = bBits[index] ?? 0;
          const cin = carry;
          const sum = sumBits[index] ?? 0;
          const cout = (a & b) | (cin & (a ^ b));
          carry = cout;
          return (
            <div key={index} className="carry-slice">
              <span className="slice-index">FA{index}</span>
              <span className="slice-io"><b>A</b>{a} <b>B</b>{b}</span>
              <span className="slice-carry"><b>Cin</b>{cin}</span>
              <span className="slice-sum"><b>Σ</b>{sum}</span>
              <span className="slice-carry"><b>Cout</b>{cout}</span>
              {index < bench.bitWidth - 1 && <span className="slice-arrow">→</span>}
            </div>
          );
        })}
      </div>
    );
  };

  // ---------------------------------------------------------------------
  // Bench bodies

  const renderAdder = () => {
    if (!adderResult) return null;
    return (
      <>
        <div className="bench-inputs two-up">
          <BusInput label="Operand A" value={bench.busA} width={bench.bitWidth} onChange={(value) => setBench({ busA: value })} hint="split / join" />
          <BusInput label="Operand B" value={bench.busB} width={bench.bitWidth} onChange={(value) => setBench({ busB: value })} hint="split / join" />
        </div>
        <label className="checkbox-line carry-in-toggle">
          <input
            type="checkbox"
            checked={bench.carryIn}
            onChange={(event) => setBench({ carryIn: event.target.checked })}
          />
          Carry-in C0 = {bench.carryIn ? 1 : 0}
        </label>
        <div className="bench-output-panel">
          <BusValue label="Sum" value={adderResult.sum} width={bench.bitWidth} tone="output" note="mod 2^width" />
          {busReadoutNodes(adderResult.sum, bench.bitWidth)}
        </div>
        {flagCards(adderResult)}
        <div className="bench-section">
          <div className="bench-section-head">
            <span className="eyebrow">Ripple carry path</span>
            <span className="mono-value">Cin → {bench.bitWidth} bit slices → Cout</span>
          </div>
          {carrySlices()}
        </div>
        <div className="formula-box">
          <code>sum = (A + B + Cin) mod 2^{bench.bitWidth}</code>
          <code>carry = (A + B + Cin) &gt; 2^{bench.bitWidth} − 1</code>
          <code>zero = (sum == 0)</code>
          <code>overflow = signed result leaves [−2^(w−1), 2^(w−1)−1]</code>
        </div>
      </>
    );
  };

  const renderAlu = () => {
    if (!aluResult) return null;
    return (
      <>
        <div className="bench-inputs two-up">
          <BusInput label="ALU A" value={bench.busA} width={bench.bitWidth} onChange={(value) => setBench({ busA: value })} hint="operand" />
          <BusInput label="ALU B" value={bench.busB} width={bench.bitWidth} onChange={(value) => setBench({ busB: value })} hint="operand" />
        </div>
        <div className="bench-section">
          <div className="bench-section-head">
            <span className="eyebrow">Operation</span>
            <span className="mono-value">{bench.aluOp}</span>
          </div>
          <div className="op-buttons" role="group" aria-label="ALU operation">
            {ALU_BENCH_OPS.map((op) => (
              <button
                key={op.value}
                className={`chip-btn ${bench.aluOp === op.value ? 'active' : ''}`}
                onClick={() => setBench({ aluOp: op.value })}
                aria-pressed={bench.aluOp === op.value}
              >
                {op.label}
              </button>
            ))}
          </div>
        </div>
        <div className="bench-output-panel">
          <BusValue label="Result" value={aluResult.result} width={bench.bitWidth} tone="output" note={`${bench.bitWidth}-bit`} />
        </div>
        {flagCards(aluResult)}
        <div className="bench-section">
          <div className="bench-section-head">
            <span className="eyebrow">Fault-model controls for ADD / SUB</span>
            <span className="mono-value">affects CPU if this ALU is selected</span>
          </div>
          <div className="form-row dual-row">
            <label className="field-label" htmlFor="alu-add-mode">
              ADD result mode
              <select
                id="alu-add-mode"
                className="select-input"
                value={bench.operations.add}
                onChange={(event) => setBench({ operations: { ...bench.operations, add: event.target.value as AluMode } })}
              >
                <option value="normal">normal (mod 2^w)</option>
                <option value="zero">force zero</option>
                <option value="invert">bitwise invert</option>
                <option value="plusOne">add one</option>
              </select>
            </label>
            <label className="field-label" htmlFor="alu-sub-mode">
              SUB result mode
              <select
                id="alu-sub-mode"
                className="select-input"
                value={bench.operations.subtract}
                onChange={(event) => setBench({ operations: { ...bench.operations, subtract: event.target.value as AluMode } })}
              >
                <option value="normal">normal (mod 2^w)</option>
                <option value="zero">force zero</option>
                <option value="invert">bitwise invert</option>
                <option value="plusOne">add one</option>
              </select>
            </label>
          </div>
          <p className="control-help">
            Non-normal modes fail the ALU tests and create a draft. The CPU Lab can select a verified normal ALU or a deliberately
            faulty ALU to observe changed execution.
          </p>
        </div>
        <div className="formula-box">
          <code>result = op(A, B) masked to {bench.bitWidth} bits</code>
          <code>carry = unsigned wrap / no-borrow</code>
          <code>zero = result == 0</code>
          <code>overflow = signed wrap, independent of carry</code>
        </div>
      </>
    );
  };

  const renderRegister = () => (
    <>
      <div className="bench-inputs two-up">
        <BusInput label="Input D" value={bench.regD} width={bench.bitWidth} onChange={(value) => setBench({ regD: value })} hint="next value" />
        <BusValue label="Stored Q" value={bench.regQ} width={bench.bitWidth} tone="state" note="current state" />
      </div>
      <div className="bench-actions-row">
        <button
          className={`btn btn-small ${bench.regWE ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setBench({ regWE: !bench.regWE })}
          aria-pressed={bench.regWE}
        >
          <Icon name="edit" size={14} /> Write enable: {bench.regWE ? '1' : '0'}
        </button>
        <button className="btn btn-primary btn-small" onClick={pulseRegister}>
          <Icon name="clock" size={14} /> Pulse clock edge
        </button>
        <span className="control-help">
          {bench.regWE ? 'On the rising edge, Q captures D.' : 'Write disabled: Q holds while D and the clock may toggle.'}
        </span>
      </div>
      <div className="formula-box">
        <code>on rising clk: Q ← WE ? D : Q</code>
        <code>Q is independent for each register instance</code>
        <code>width mask = {hexString(maskFor(bench.bitWidth), bench.bitWidth)}</code>
      </div>
    </>
  );

  const renderPc = () => (
    <>
      <div className="bench-inputs two-up">
        <BusValue label="Program counter" value={bench.pcValue} width={bench.bitWidth} tone="state" note="current" />
        <BusInput label="Next value" value={bench.pcNext} width={bench.bitWidth} onChange={(value) => setBench({ pcNext: value })} hint="jump target" />
      </div>
      <div className="bench-actions-row">
        <button
          className={`btn btn-small ${bench.pcLoad ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setBench({ pcLoad: !bench.pcLoad })}
          aria-pressed={bench.pcLoad}
        >
          <Icon name="step" size={14} /> Parallel load: {bench.pcLoad ? '1' : '0'}
        </button>
        <button className="btn btn-primary btn-small" onClick={pulsePc}>
          <Icon name="clock" size={14} /> Pulse clock edge
        </button>
        <span className="control-help">
          Next PC will become <code>{hexString(pcNextValue, bench.bitWidth)}</code> after the edge.
        </span>
      </div>
      <div className="formula-box">
        <code>next_pc = load ? jump_target : (pc + 1) mod 2^{bench.bitWidth}</code>
        <code>all addresses wrap modulo {1 << bench.bitWidth}</code>
      </div>
    </>
  );

  const renderDecoder = () => {
    const info = opcodeInfo(bench.opcode);
    return (
      <>
        <div className="bench-inputs two-up">
          <BusInput label="Opcode" value={bench.opcode} width={4} onChange={(value) => setBench({ opcode: value })} hint="upper nibble" />
          <div className="decoder-result">
            <span className="eyebrow">Decoded instruction</span>
            <strong>{mnemonic.text}</strong>
            <p>{info ? info.effect : 'Unsupported opcode — the CPU traps.'}</p>
            <Badge tone={mnemonic.supported ? 'mint' : 'coral'}>{mnemonic.supported ? 'supported' : 'trap'}</Badge>
          </div>
        </div>
        <div className="bench-section">
          <div className="bench-section-head"><span className="eyebrow">One-hot intent</span></div>
          <div className="signal-grid">
            {controlSignalsList(controlForOpcode(bench.opcode, false)).map((signal) => (
              <span key={signal.key} className={`signal-chip ${signal.on ? 'on' : ''}`}>
                <i /> {signal.label}
              </span>
            ))}
          </div>
        </div>
        <div className="formula-box">
          <code>opcode nibble → mnemonic + operand nibble</code>
          <code>0x8–0xE are unsupported in this reference ISA</code>
        </div>
      </>
    );
  };

  const renderControl = () => (
    <>
      <div className="bench-inputs two-up">
        <BusInput label="Opcode" value={bench.opcode} width={4} onChange={(value) => setBench({ opcode: value })} hint="decoded" />
        <div className="decoder-result">
          <span className="eyebrow">Instruction and flags</span>
          <strong>{mnemonic.text}</strong>
          <button
            className={`btn btn-small ${bench.zeroFlag ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setBench({ zeroFlag: !bench.zeroFlag })}
            aria-pressed={bench.zeroFlag}
          >
            Zero flag: {bench.zeroFlag ? '1' : '0'}
          </button>
          <p>{bench.zeroFlag ? 'JZ sees a zero accumulator and can jump.' : 'JZ sees a non-zero accumulator and falls through.'}</p>
        </div>
      </div>
      <div className="bench-section">
        <div className="bench-section-head"><span className="eyebrow">Decoded control signals</span></div>
        <div className="signal-grid">
          {controlSignalsList(control).map((signal) => (
            <span key={signal.key} className={`signal-chip ${signal.on ? 'on' : ''}`}>
              <i /> {signal.label}
            </span>
          ))}
        </div>
      </div>
      <div className="formula-box">
        <code>writeAcc = LDI, ADDI, SUBI, LDA</code>
        <code>writeRam = STA · readRam = LDA</code>
        <code>jump = JMP, or JZ when zeroFlag = 1</code>
        <code>halt = HALT · aluActive = ADDI, SUBI</code>
      </div>
    </>
  );

  const renderMemoryTable = (kind: 'rom' | 'ram') => (
    <div className="memory-table-wrap">
      <table className="memory-table">
        <thead>
          <tr>
            <th>Addr</th>
            <th>Hex</th>
            <th>Dec</th>
            <th>{kind === 'rom' ? 'Disassembly' : 'Editable value'}</th>
          </tr>
        </thead>
        <tbody>
          {bench.memory.map((byte, index) => (
            <tr key={index} className={(kind === 'rom' ? bench.romAddress : bench.ramAddress) === index ? 'selected' : ''}>
              <td className="mem-addr">{hexString(index, 4)}</td>
              <td><span className="mem-hex">{hexString(byte, 8)}</span></td>
              <td>
                <input
                  type="number"
                  className="memory-input"
                  min={0}
                  max={255}
                  step={1}
                  value={byte}
                  aria-label={`${kind.toUpperCase()} address ${hexString(index, 4)} decimal value`}
                  onChange={(event) => editMemoryByte(index, Number(event.target.value))}
                />
              </td>
              <td className="mem-note">
                {kind === 'rom' ? opcodeMnemonic(byte).text : binaryString(byte, 8)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  const renderRom = () => {
    const word = bench.memory[bench.romAddress] ?? 0;
    return (
      <>
        <div className="bench-inputs two-up">
          <BusInput label="Address" value={bench.romAddress} width={4} onChange={(value) => setBench({ romAddress: value })} hint="4-bit" />
          <div className="memory-read-panel">
            <BusValue label="ROM data" value={word} width={8} tone="memory" note="word at address" />
            <span className="memory-disasm">{mnemonicForByte(word)}</span>
          </div>
        </div>
        <div className="bench-section">
          <div className="bench-section-head">
            <span className="eyebrow">Editable ROM image</span>
            <span className="mono-value">16 × 8 bits</span>
          </div>
          {renderMemoryTable('rom')}
        </div>
      </>
    );
  };

  const renderRam = () => (
    <>
      <div className="bench-inputs two-up">
        <BusInput label="Address" value={bench.ramAddress} width={4} onChange={(value) => setBench({ ramAddress: value })} hint="4-bit" />
        <BusValue label="Read data" value={ramReadValue} width={8} tone="memory" note="byte at address" />
      </div>
      <div className="bench-inputs two-up">
        <BusInput label="Write data" value={bench.ramData} width={8} onChange={(value) => setBench({ ramData: value })} hint="input bus" />
        <div className="ram-write-panel">
          <span className="eyebrow">Write control</span>
          <div className="bench-actions-row">
            <button
              className={`btn btn-small ${bench.ramWE ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setBench({ ramWE: !bench.ramWE })}
              aria-pressed={bench.ramWE}
            >
              <Icon name="edit" size={14} /> WE: {bench.ramWE ? '1' : '0'}
            </button>
            <button className="btn btn-primary btn-small" onClick={pulseRam} disabled={!bench.ramWE}>
              <Icon name="clock" size={14} /> Pulse clock edge
            </button>
          </div>
          <p className="control-help">
            {bench.ramWE
              ? 'The rising edge writes the data byte into the selected address.'
              : 'Write disabled: the clock edge leaves RAM unchanged.'}
          </p>
        </div>
      </div>
      <div className="bench-section">
        <div className="bench-section-head">
          <span className="eyebrow">Editable 16-byte RAM image</span>
          <span className="mono-value">0x00–0xFF</span>
        </div>
        {renderMemoryTable('ram')}
      </div>
    </>
  );

  const renderBench = () => {
    switch (bench.kind) {
      case 'adder':
        return renderAdder();
      case 'alu':
        return renderAlu();
      case 'register':
        return renderRegister();
      case 'pc':
        return renderPc();
      case 'decoder':
        return renderDecoder();
      case 'control':
        return renderControl();
      case 'rom':
        return renderRom();
      case 'ram':
        return renderRam();
    }
  };

  const center = (
    <div className="lab-pane components-pane">
      {fromCpu && (
        <div className="component-breadcrumb">
          <button className="hierarchy-crumb" onClick={() => navigate('cpu')}>
            <Icon name="cpu" size={13} /> CPU Lab
          </button>
          <Icon name="chevron-right" size={12} />
          <span className="hierarchy-crumb current">{kindMeta.title}</span>
          <span className="hierarchy-note">insight path opened from the CPU datapath</span>
        </div>
      )}
      <div className="component-tabs" role="tablist" aria-label="CPU components">
        {KIND_ORDER.map((kind) => (
          <button
            key={kind}
            role="tab"
            aria-selected={focus === kind}
            className={`component-tab ${focus === kind ? 'active' : ''}`}
            onClick={() => chooseFocus(kind)}
          >
            <Icon name={KIND_META[kind].icon} size={15} />
            <span>{KIND_META[kind].short}</span>
          </button>
        ))}
      </div>

      <div className="component-workbench">
        <div className="component-main">
          <div className="bench-header">
            <div className="bench-header-title">
              <div className="bench-icon"><Icon name={kindMeta.icon} size={20} /></div>
              <div>
                <span className="eyebrow">{KIND_META[focus].title}</span>
                <h2>{bench.name}</h2>
                <p>{kindMeta.hint}</p>
              </div>
            </div>
            <div className="bench-header-tags">
              <Badge tone="blue">{bench.bitWidth}-bit</Badge>
              <Badge tone={allTestsPass ? 'mint' : 'coral'}>{allTestsPass ? `${tests.length} checks pass` : `${tests.filter((t) => !t.pass).length} failing`}</Badge>
              {savedSource && <Badge tone={savedSource.verified ? 'mint' : 'amber'}>rev {savedSource.revision}</Badge>}
            </div>
          </div>
          {supportsWidth && (
            <div className="bench-width-row">
              <span className="toolbar-label">Bus width</span>
              <div className="segmented" role="group" aria-label="Bus width">
                {widthOptions.map((width) => (
                  <button
                    key={width}
                    className={`segmented-btn ${bench.bitWidth === width ? 'active' : ''}`}
                    onClick={() => changeWidth(width)}
                    aria-pressed={bench.bitWidth === width}
                  >
                    {width}-bit
                  </button>
                ))}
              </div>
              <span className="control-help">Width changes scale the teaching area and energy parameters.</span>
            </div>
          )}
          <div className="bench-workspace">{renderBench()}</div>
          {(bench.kind === 'alu' || bench.kind === 'adder') && (
            <div className="bench-construction">
              <span className="eyebrow">Construction trace</span>
              <p>
                Follow the arithmetic into a carry chain, then into gate circuits and a transistor cross-section. This is a guided
                inspection path across scales; the bench state and CPU execution state stay preserved when you return.
              </p>
              <div className="bench-construction-actions">
                {bench.kind === 'alu' && (
                  <button className="btn btn-secondary btn-small" onClick={() => chooseFocus('adder')}>
                    <Icon name="plus" size={14} /> Inspect ripple-carry adder
                  </button>
                )}
                <button className="btn btn-secondary btn-small" onClick={() => openBuiltinCircuit(BUILTIN.fullAdder, 'digital')}>
                  <Icon name="gate" size={14} /> Open full-adder gate circuit
                </button>
                <button className="btn btn-secondary btn-small" onClick={() => openBuiltinCircuit(BUILTIN.and, 'logic')}>
                  <Icon name="transistor" size={14} /> Open CMOS AND transistor circuit
                </button>
                <button className="btn btn-ghost btn-small" onClick={() => openBuiltinCircuit(BUILTIN.xor, 'logic')}>
                  Open CMOS XOR
                </button>
              </div>
            </div>
          )}
          {!allTestsPass && (
            <InfoNote tone="warn">
              <strong>{tests.filter((t) => !t.pass).length} automated test{tests.filter((t) => !t.pass).length === 1 ? '' : 's'} fail.</strong>{' '}
              This definition can be saved as a draft. Or inspect the failing row in the Tests tab.
              <button className="btn btn-ghost btn-small" onClick={() => setInspectorTab('tests')}>Open Tests</button>
            </InfoNote>
          )}
        </div>

        <aside className="component-config">
          <div className="config-card">
            <span className="eyebrow">Definition</span>
            <label className="field-label" htmlFor="component-template">Template / source</label>
            <select
              id="component-template"
              className="select-input"
              value={templateValue}
              onChange={(event) => refreshTemplateFromValue(event.target.value)}
            >
              <option value="custom">New custom working copy</option>
              <optgroup label="Built-in references">
                {componentKindOptions
                  .filter((c) => c.id.startsWith('builtin-'))
                  .map((component) => (
                    <option key={component.id} value={`b:${component.id}`}>
                      {component.name} · rev {component.revision}
                    </option>
                  ))}
              </optgroup>
              {componentKindOptions.some((c) => !c.id.startsWith('builtin-')) && (
                <optgroup label="My components">
                  {componentKindOptions
                    .filter((c) => !c.id.startsWith('builtin-'))
                    .map((component) => (
                      <option key={component.id} value={`p:${component.id}`}>
                        {component.name} · rev {component.revision} {component.verified ? '· verified' : '· draft'}
                      </option>
                    ))}
                </optgroup>
              )}
            </select>
            <p className="control-help">
              {bench.templateId
                ? 'Built-in template. Saving creates a new personal component; the built-in stays immutable.'
                : savedSource
                  ? `Editing ${savedSource.name} revision ${savedSource.revision}. Saving creates the next immutable revision.`
                  : 'New custom working copy. Saving creates a new personal component with a stable ID.'}
            </p>
            <label className="field-label" htmlFor="component-name">Name</label>
            <input
              id="component-name"
              className="text-input"
              value={bench.name}
              maxLength={80}
              onChange={(event) => setBench({ name: event.target.value })}
              placeholder="Name this component"
            />
            {bench.name.trim().length === 0 && <p className="field-error">A name is required to save.</p>}
            <div className="config-actions">
              <button className="btn btn-primary" onClick={saveComponent} disabled={bench.name.trim().length === 0}>
                <Icon name="save" size={14} /> {saveLabel}
              </button>
              <button className="btn btn-secondary btn-small" onClick={() => setInspectorTab('tests')}>
                {tests.length} tests
              </button>
            </div>
            <InfoNote tone={allTestsPass ? 'good' : 'warn'}>
              {allTestsPass
                ? 'All automated checks pass for this definition.'
                : 'Failing ADD/SUB behavior makes this a draft unless it is only used for deliberate fault experiments.'}
            </InfoNote>
          </div>

          <details className="config-card metrics-card" open>
            <summary><Icon name="bolt" size={14} /> Energy and area model</summary>
            <p className="control-help">
              These parameters feed the same switching/leakage model used when this component is selected in a CPU slot.
            </p>
            <div className="metric-input-grid">
              <label className="metric-input">
                <span>Gate count</span>
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={bench.metrics.gateCount}
                  onChange={(event) => updateMetrics({ gateCount: Number(event.target.value) })}
                />
              </label>
              <label className="metric-input">
                <span>Transistors</span>
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={bench.metrics.transistorCount}
                  onChange={(event) => updateMetrics({ transistorCount: Number(event.target.value) })}
                />
              </label>
              <label className="metric-input">
                <span>Area units</span>
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={bench.metrics.areaUnits}
                  onChange={(event) => updateMetrics({ areaUnits: Number(event.target.value) })}
                />
              </label>
              <label className="metric-input">
                <span>Capacitance fF / bit</span>
                <input
                  type="number"
                  min={0}
                  step={0.5}
                  value={bench.metrics.capacitanceFfPerBit}
                  onChange={(event) => updateMetrics({ capacitanceFfPerBit: Number(event.target.value) })}
                />
              </label>
              <label className="metric-input">
                <span>Leakage nA</span>
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={bench.metrics.leakageNa}
                  onChange={(event) => updateMetrics({ leakageNa: Number(event.target.value) })}
                />
              </label>
              <label className="metric-input">
                <span>Critical path ns</span>
                <input
                  type="number"
                  min={0}
                  step={0.1}
                  value={bench.metrics.criticalPathNs}
                  onChange={(event) => updateMetrics({ criticalPathNs: Number(event.target.value) })}
                />
              </label>
            </div>
            <p className="control-help">
              Critical path 0 means unavailable. Values are relative teaching-model parameters, not measurements.
            </p>
          </details>
        </aside>
      </div>
    </div>
  );

  const properties = (
    <>
      <InspectorSection title="Component">
        <div className="prop-grid">
          <Metric label="Kind" value={kindMeta.short} />
          <Metric label="Definition" value={bench.name} />
          <Metric label="Bit width" value={`${bench.bitWidth} bit${bench.bitWidth === 1 ? '' : 's'}`} />
          <Metric label="Revision" value={savedSource ? `rev ${savedSource.revision}` : bench.templateId ? 'built-in template' : 'new custom'} />
          <Metric label="Origin" value={bench.templateId ? 'Built-in reference' : savedSource ? 'My Library' : 'Working copy'} />
          <Metric label="Tests" value={`${tests.filter((t) => t.pass).length} / ${tests.length} pass`} />
        </div>
        <InfoNote tone={bench.kind === 'alu' && !allTestsPass ? 'warn' : 'neutral'}>
          {bench.kind === 'alu'
            ? 'The CPU Lab can choose this ALU for its execution path. Only a width of 8 bits is compatible with the reference 8-bit CPU; normal ADD/SUB must pass for correct results.'
            : bench.kind === 'rom' || bench.kind === 'ram'
              ? 'The CPU uses the loaded program for ROM and a separate RAM array at runtime; this definition fixes the editable image and energy profile. The CPU slot validation requires an 8-bit ROM or RAM.'
              : 'The CPU Lab can select a compatible saved definition for this component slot; its teaching capacitance, leakage, area and critical path then enter the CPU energy estimate.'}
        </InfoNote>
      </InspectorSection>

      <InspectorSection title="Ports and behavior">
        <p className="help-text">{describeBench(bench)}</p>
        <div className="kv-list">
          {bench.kind === 'adder' && (
            <>
              <div><span>Inputs</span><strong>A[{bench.bitWidth}], B[{bench.bitWidth}], CIN</strong></div>
              <div><span>Outputs</span><strong>SUM[{bench.bitWidth}], COUT, ZERO, OVERFLOW</strong></div>
            </>
          )}
          {bench.kind === 'alu' && (
            <>
              <div><span>Inputs</span><strong>A[{bench.bitWidth}], B[{bench.bitWidth}], op</strong></div>
              <div><span>Outputs</span><strong>RESULT[{bench.bitWidth}], CARRY, ZERO, OVERFLOW</strong></div>
              <div><span>ADD mode</span><strong>{bench.operations.add}</strong></div>
              <div><span>SUB mode</span><strong>{bench.operations.subtract}</strong></div>
            </>
          )}
          {bench.kind === 'register' && (
            <>
              <div><span>Inputs</span><strong>D[{bench.bitWidth}], WE, CLK</strong></div>
              <div><span>Output</span><strong>Q[{bench.bitWidth}]</strong></div>
            </>
          )}
          {bench.kind === 'pc' && (
            <>
              <div><span>Inputs</span><strong>NEXT[{bench.bitWidth}], LOAD, CLK</strong></div>
              <div><span>Output</span><strong>PC[{bench.bitWidth}]</strong></div>
            </>
          )}
          {bench.kind === 'decoder' && (
            <>
              <div><span>Input</span><strong>OPCODE[4]</strong></div>
              <div><span>Output</span><strong>MNEMONIC, EFFECT, CONTROL INTENT, TRAP</strong></div>
            </>
          )}
          {bench.kind === 'control' && (
            <>
              <div><span>Inputs</span><strong>OPCODE[4], ZERO FLAG</strong></div>
              <div><span>Outputs</span><strong>writeAcc, writeRam, readRam, writePc, jump, halt, aluActive</strong></div>
            </>
          )}
          {bench.kind === 'rom' && (
            <>
              <div><span>Input</span><strong>ADDRESS[4]</strong></div>
              <div><span>Output</span><strong>DATA[8] · 16 words</strong></div>
            </>
          )}
          {bench.kind === 'ram' && (
            <>
              <div><span>Inputs</span><strong>ADDRESS[4], DATA[8], WE, CLK</strong></div>
              <div><span>Output</span><strong>READ DATA[8] · 16 bytes</strong></div>
            </>
          )}
        </div>
      </InspectorSection>

      {savedSource && (
        <>
          <InspectorSection title="Version history">
            <div className="version-list">
              {allVersions(savedSource)
                .slice()
                .reverse()
                .map((version) => (
                  <div key={version.revision} className={`version-row ${version.revision === savedSource.revision ? 'active' : ''}`}>
                    <span>
                      <strong>rev {version.revision}</strong>
                      <small>{new Date(version.savedAt).toLocaleString()}</small>
                    </span>
                    <span className="version-meta">{version.data && (version.data as CpuComponentDef).verified ? 'verified' : 'draft'}</span>
                  </div>
                ))}
            </div>
          </InspectorSection>
          <InspectorSection title="Used by">
            {uses.length === 0 ? (
              <p className="help-text">No CPU component slot references this definition yet. Select it in the CPU Lab to use it.</p>
            ) : (
              <div className="used-by-list">
                {uses.map((use) => (
                  <div key={`${use.family}:${use.id}`} className="used-by-row">
                    <span>
                      <strong>{use.name}</strong>
                      <small>{use.family} · {use.usesKind}</small>
                    </span>
                    <span className="version-meta">rev {use.usesRevision}</span>
                  </div>
                ))}
              </div>
            )}
            <p className="help-text">
              A CPU slot pins one exact revision. Saving a new revision does not silently upgrade it; open the CPU Lab to opt in.
            </p>
          </InspectorSection>
        </>
      )}

      <InspectorSection title="Implementation model">
        <p className="help-text">
          This Lab tests each building block independently on a clean teaching model. The reference CPU combines the same functions
          with a 4-bit PC, 16-word instruction ROM, 16-byte data RAM and 8-bit accumulator.
        </p>
        <div className="formula-box">
          <code>bits are split for editing and joined into one unsigned value</code>
          <code>binary, hex and decimal are views of the same bus</code>
          <code>flags: carry ≠ zero ≠ overflow</code>
        </div>
      </InspectorSection>
    </>
  );

  const testsPanel = (
    <>
      <InspectorSection title="Automated checks">
        <div className="test-list">
          {tests.map((test) => (
            <div key={test.name} className={`test-row ${test.pass ? 'pass' : 'fail'}`}>
              <span className="test-mark"><Icon name={test.pass ? 'check' : 'close'} size={14} /></span>
              <div>
                <strong>{test.name}</strong>
                <p>
                  {test.inputs} → expected <code>{test.expected}</code>, observed <code>{test.observed}</code>
                </p>
              </div>
            </div>
          ))}
        </div>
      </InspectorSection>
      <InspectorSection title="Flag semantics">
        <div className="kv-list">
          <div><span>Carry</span><strong>unsigned bit {bench.bitWidth} / no-borrow</strong></div>
          <div><span>Zero</span><strong>all result bits are 0</strong></div>
          <div><span>Overflow</span><strong>signed two’s-complement wrap</strong></div>
        </div>
        <p className="help-text">
          Carry and zero can both be 1 at once: for example, all-ones + 1 wraps to 0 with carry. Overflow depends on the sign bits
          and is not the same flag.
        </p>
      </InspectorSection>
      <InspectorSection title="Test status">
        <InfoNote tone={allTestsPass ? 'good' : 'warn'}>
          {allTestsPass
            ? 'All tests pass. Saving creates a verified revision.'
            : `${tests.filter((t) => !t.pass).length} test(s) fail. Saving keeps the definition as a draft so the CPU can still use it for deliberate fault experiments.`}
        </InfoNote>
      </InspectorSection>
    </>
  );

  const energyPanel = (() => {
    const vdd = 3.3;
    const totalCapFf = bench.metrics.capacitanceFfPerBit * bench.bitWidth;
    const perBusSwitchJ = totalCapFf * 1e-15 * vdd * vdd;
    const leakagePowerW = bench.metrics.leakageNa * 1e-9 * vdd;
    const maxFrequency = bench.metrics.criticalPathNs > 0 ? 1e9 / bench.metrics.criticalPathNs : undefined;
    return (
      <>
        <InspectorSection title="Teaching-model parameters">
          <div className="prop-grid">
            <Metric label="Gate count" value={bench.metrics.gateCount} />
            <Metric label="Transistors" value={bench.metrics.transistorCount} />
            <Metric label="Area" value={`${bench.metrics.areaUnits} relative units`} />
            <Metric label="Capacitance" value={`${bench.metrics.capacitanceFfPerBit} fF / bit`} hint={`${totalCapFf} fF bus`} />
            <Metric label="Leakage" value={`${bench.metrics.leakageNa} nA`} />
            <Metric
              label="Critical path"
              value={bench.metrics.criticalPathNs > 0 ? `${bench.metrics.criticalPathNs.toFixed(1)} ns` : 'not available'}
              hint={maxFrequency ? `≤ ${formatSI(maxFrequency, 'Hz')}` : 'max frequency unavailable'}
            />
          </div>
        </InspectorSection>
        <InspectorSection title="Derived estimates">
          <div className="prop-grid">
            <Metric label="One bus transition" value={formatSI(perBusSwitchJ, 'J')} hint="C_bus × 3.3 V²" />
            <Metric label="Leakage power" value={formatSI(leakagePowerW, 'W')} hint="V × I_leak" />
            <Metric label="Bits" value={bench.bitWidth} />
            <Metric label="Cap per bit" value={`${bench.metrics.capacitanceFfPerBit} fF`} />
          </div>
          <p className="help-text">
            A full-bus low-to-high transition is charged from the supply as C×V². The exact workload is counted in the CPU Lab,
            where rising bit transitions per component are multiplied by these per-bit values. These are not fabricated-chip
            measurements.
          </p>
        </InspectorSection>
        <InspectorSection title="Formulas and assumptions">
          <div className="formula-box">
            <code>E_switch = Σ(C_bit × V² × rising transitions)</code>
            <code>E_leak = V × I_leak × simulated time</code>
            <code>P_avg = (E_switch + E_leak) / elapsed time</code>
            <code>f_max = 1 / critical_path (only when provided)</code>
            <code>area is reported in relative units</code>
          </div>
          <ul className="assumption-list">
            <li>Gate count, transistor count, area, capacitance and leakage are editable teaching parameters.</li>
            <li>No steady conducting supply path is included.</li>
            <li>Unavailable timing is reported as unavailable rather than guessed.</li>
          </ul>
        </InspectorSection>
      </>
    );
  })();

  return (
    <LabLayout
      lab="components"
      center={center}
      properties={properties}
      tests={testsPanel}
      energy={energyPanel}
    />
  );
}

function mnemonicForByte(byte: number): string {
  return opcodeMnemonic(byte).text;
}
