import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Badge, EmptyState, InfoNote, InspectorSection, LabLayout, Metric } from '../components/LabLayout';
import { CircuitEditor, type PaletteItem } from '../components/CircuitEditor';
import { SaveCircuitDialog, type SaveCircuitPayload } from '../components/SaveCircuitDialog';
import { TruthTable } from '../components/TruthTable';
import { TimingTrace, type TimingSample } from '../components/TimingTrace';
import {
  allCircuits,
  findCircuit,
  usedBy,
  wouldCreateCircuitCycle
} from '../model/catalog';
import {
  deleteSelection,
  duplicateSelection,
  emptySelection,
  makeCircuitCopy,
  updatePart,
  withDerivedPins,
  type Selection
} from '../model/circuitOps';
import { newCircuitDraft } from '../model/builtinCircuits';
import { solveCmos } from '../model/cmos';
import {
  containsSequential,
  emptyDigitalRuntime,
  solveDigital,
  type CircuitLookup,
  type DigitalInputs,
  type DigitalRuntime
} from '../model/logic';
import { truthRowsForDesign, simulateCircuit, type CircuitSimulation } from '../model/truth';
import { challengeCheck } from '../model/challenge';
import { BUILTIN } from '../model/constants';
import type { CircuitDesign, GateKind, SignalValue } from '../model/types';
import { allVersions, saveRevision } from '../model/versioning';
import { cloneJson } from '../model/util';
import { useStore } from '../state/StoreContext';
import { Dialog } from '../ui/Dialog';
import { Icon } from '../ui/Icon';

type PendingReplace = { kind: 'design'; key: string } | { kind: 'blank' } | null;

interface InsideEntry {
  partId: string;
  design: CircuitDesign;
  label: string;
  selectionBefore: Selection;
}

interface PendingUpgrade {
  partId: string;
  label: string;
  child: CircuitDesign;
  missingLabels: string[];
  wireIds: string[];
}

function choiceKey(design: CircuitDesign): string {
  const origin = design.id.startsWith('builtin-') ? 'builtin' : 'personal';
  return `${origin}:${design.id}`;
}

function defaultInputs(design: CircuitDesign): Record<string, boolean> {
  const values: Record<string, boolean> = {};
  for (const label of design.pins.inputs) values[label] = false;
  return values;
}

function signalClass(value: SignalValue): string {
  if (value === '1') return 'sig-high';
  if (value === '0') return 'sig-low';
  if (value === 'X') return 'sig-x';
  return 'sig-z';
}

function clockLike(label: string): boolean {
  return /clk|clock/i.test(label);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export function DigitalLab() {
  const { project, updateProject, completeLab, toast, setUi, reloadLab } = useStore();
  const workbench = project.workbench.digital;
  const design = workbench.design;
  const readOnly = workbench.origin === 'built-in';
  const savedDef = project.circuits.find((c) => c.id === design.id);
  const cleanPersonal =
    workbench.origin === 'personal' && !!savedDef && savedDef.revision === design.revision && !workbench.dirty;
  const lookup: CircuitLookup = useCallback(
    (refId: string | undefined, revision: number | undefined) => findCircuit(project, refId, revision),
    [project]
  );
  const designChoices = useMemo(() => allCircuits(project).filter((c) => c.model === 'logic'), [project]);
  const builtInChoices = designChoices.filter((c) => c.id.startsWith('builtin-'));
  const personalChoices = designChoices.filter((c) => !c.id.startsWith('builtin-'));
  const clockLabels = useMemo(() => design.pins.inputs.filter(clockLike), [design.pins.inputs]);
  const nonClockInputs = design.pins.inputs.filter((label) => !clockLike(label));
  const probeParts = design.parts.filter((part) => part.type === 'probe');

  const [selection, setSelection] = useState<Selection>(emptySelection);
  const [past, setPast] = useState<CircuitDesign[]>([]);
  const [future, setFuture] = useState<CircuitDesign[]>([]);
  const [inputValues, setInputValues] = useState<Record<string, boolean>>(() => defaultInputs(design));
  const [simulation, setSimulation] = useState<CircuitSimulation>(() =>
    simulateCircuit(design, defaultInputs(design), lookup, emptyDigitalRuntime())
  );
  const [trace, setTrace] = useState<TimingSample[]>([]);
  const [editorEpoch, setEditorEpoch] = useState(0);
  const [insideStack, setInsideStack] = useState<InsideEntry[]>([]);
  const [insideEpoch, setInsideEpoch] = useState(0);
  const [autoClock, setAutoClock] = useState(false);
  const [clockFrequency, setClockFrequency] = useState(2);
  const [pulsing, setPulsing] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [pendingReplace, setPendingReplace] = useState<PendingReplace>(null);
  const [pendingUpgrade, setPendingUpgrade] = useState<PendingUpgrade | null>(null);

  const designRef = useRef(design);
  const lookupRef = useRef(lookup);
  const runtimeRef = useRef<DigitalRuntime>(emptyDigitalRuntime());
  const runtimeDesignIdRef = useRef(design.id);
  const inputValuesRef = useRef<Record<string, boolean>>(inputValues);
  const traceCounter = useRef(0);
  const lastTraceSignature = useRef('');
  const pulseLockRef = useRef(false);
  const pulseTokenRef = useRef(0);
  const mountedRef = useRef(true);
  designRef.current = design;
  lookupRef.current = lookup;

  const viewDesign = insideStack.length > 0 ? insideStack[insideStack.length - 1]!.design : design;
  const viewReadOnly = readOnly || insideStack.length > 0;
  const viewKey = `${viewDesign.id}:${insideStack.length}:${insideEpoch}`;
  const fitKey = `${design.id}:${editorEpoch}:${viewKey}`;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      pulseTokenRef.current += 1;
    };
  }, []);

  const pushTrace = useCallback((inputs: Record<string, boolean>, result: CircuitSimulation) => {
    const root = designRef.current;
    const probes: Record<string, SignalValue> = {};
    for (const part of root.parts) {
      if (part.type === 'probe') probes[part.label] = result.pinStates[`${part.id}:in`] ?? 'Z';
    }
    const outputs = { ...result.outputValues };
    const signature = JSON.stringify({ id: root.id, inputs, outputs, probes });
    if (lastTraceSignature.current === signature) return;
    lastTraceSignature.current = signature;
    traceCounter.current += 1;
    const sample: TimingSample = {
      index: traceCounter.current,
      inputs: { ...inputs },
      outputs: outputs as Record<string, SignalValue>,
      probes
    };
    setTrace((previous) => [...previous.slice(-79), sample]);
  }, []);

  const applyInputs = useCallback(
    (next: Record<string, boolean>): CircuitSimulation => {
      const root = designRef.current;
      const normalized: Record<string, boolean> = {};
      for (const label of root.pins.inputs) normalized[label] = next[label] ?? false;
      inputValuesRef.current = normalized;
      setInputValues(normalized);
      const result = simulateCircuit(root, normalized, lookupRef.current, runtimeRef.current);
      runtimeRef.current = result.runtime;
      setSimulation(result);
      pushTrace(normalized, result);
      return result;
    },
    [pushTrace]
  );

  useEffect(() => {
    if (runtimeDesignIdRef.current !== design.id) {
      runtimeRef.current = emptyDigitalRuntime();
      runtimeDesignIdRef.current = design.id;
    }
    const normalized = defaultInputs(design);
    for (const label of design.pins.inputs) normalized[label] = inputValuesRef.current[label] ?? false;
    inputValuesRef.current = normalized;
    setInputValues(normalized);
    const result = simulateCircuit(design, normalized, lookup, runtimeRef.current);
    runtimeRef.current = result.runtime;
    setSimulation(result);
    pushTrace(normalized, result);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [design, lookup]);

  const chipChoices = useMemo(() => allCircuits(project), [project]);
  const palette = useMemo<PaletteItem[]>(() => {
    const gates: PaletteItem[] = (
      [
        ['NOT', 'NOT', 'invert'],
        ['NAND', 'NAND', 'invert'],
        ['NOR', 'NOR', 'invert'],
        ['AND', 'AND', 'both'],
        ['OR', 'OR', 'either'],
        ['XOR', 'XOR', 'different'],
        ['XNOR', 'XNOR', 'equal']
      ] as Array<[GateKind, string, string]>
    ).map(([kind, label, hint]) => ({
      key: `gate:${kind}`,
      label,
      hint,
      icon: 'gate',
      type: 'logic-gate',
      gateKind: kind
    }));
    const primitives: PaletteItem[] = [
      { key: 'part:input', label: 'Input', hint: 'pin', icon: 'arrow-right', type: 'input' },
      { key: 'part:output', label: 'Output', hint: 'pin', icon: 'arrow-right', type: 'output' },
      { key: 'part:probe', label: 'Probe', hint: 'observe', icon: 'eye', type: 'probe' },
      { key: 'part:dff', label: 'D flip-flop', hint: 'edge', icon: 'clock', type: 'dff' },
      { key: 'part:dlatch', label: 'D latch', hint: 'level', icon: 'clock', type: 'dlatch' },
      { key: 'part:register', label: 'Register', hint: 'write enable', icon: 'clock', type: 'register' }
    ];
    const chips: PaletteItem[] = chipChoices
      .filter(
        (candidate) =>
          candidate.id !== design.id && !wouldCreateCircuitCycle(project, design.id, candidate.id)
      )
      .map((candidate) => ({
        key: `chip:${candidate.id}@${candidate.revision}`,
        label: candidate.name,
        hint: candidate.model === 'cmos' ? `CMOS · rev ${candidate.revision}` : `rev ${candidate.revision}`,
        icon: 'chip',
        type: 'chip',
        refId: candidate.id,
        refRevision: candidate.revision
      }));
    return [...gates, ...primitives, ...chips];
  }, [chipChoices, design.id, project]);

  const clearSignalHistory = () => {
    traceCounter.current = 0;
    lastTraceSignature.current = '';
    setTrace([]);
  };

  const loadIntoWorkbench = useCallback(
    (next: CircuitDesign, origin: 'built-in' | 'personal' | 'draft', dirty: boolean) => {
      runtimeRef.current = emptyDigitalRuntime();
      runtimeDesignIdRef.current = next.id;
      const initial = defaultInputs(next);
      inputValuesRef.current = initial;
      setInputValues(initial);
      const result = simulateCircuit(next, initial, lookupRef.current, emptyDigitalRuntime());
      runtimeRef.current = result.runtime;
      setSimulation(result);
      updateProject((current) => ({
        ...current,
        workbench: { ...current.workbench, digital: { design: next, origin, dirty } }
      }));
      setSelection(emptySelection());
      setPast([]);
      setFuture([]);
      setInsideStack([]);
      setAutoClock(false);
      setPulsing(false);
      pulseTokenRef.current += 1;
      pulseLockRef.current = false;
      setSaveOpen(false);
      setPendingReplace(null);
      clearSignalHistory();
      setEditorEpoch((value) => value + 1);
      setInsideEpoch((value) => value + 1);
    },
    [updateProject]
  );

  const loadByKey = useCallback(
    (key: string) => {
      const found = designChoices.find((d) => choiceKey(d) === key);
      if (!found) return;
      const origin = found.id.startsWith('builtin-') ? 'built-in' : 'personal';
      loadIntoWorkbench(cloneJson(found), origin, false);
    },
    [designChoices, loadIntoWorkbench]
  );

  const executeReplace = useCallback(
    (pending: PendingReplace) => {
      if (!pending) return;
      if (pending.kind === 'design') {
        loadByKey(pending.key);
      } else {
        const blank = newCircuitDraft('logic', 'Untitled logic circuit', 'blank');
        loadIntoWorkbench(blank, 'draft', true);
        toast('Started a blank logic design. Add gates, D flip-flops or saved components.', 'info');
      }
    },
    [loadByKey, loadIntoWorkbench, toast]
  );

  const requestReplace = (pending: PendingReplace) => {
    if (!pending) return;
    if (workbench.origin !== 'built-in' && workbench.dirty) setPendingReplace(pending);
    else executeReplace(pending);
  };

  const modifyCopy = () => {
    const copy = makeCircuitCopy(design, `${design.name} copy`);
    loadIntoWorkbench(copy, 'draft', true);
    toast('Created an editable copy. The built-in reference stays unchanged.', 'info');
  };

  const setWorkbenchDesign = useCallback(
    (next: CircuitDesign, dirty = true) => {
      updateProject((current) => {
        if (current.workbench.digital.origin === 'built-in') return current;
        return {
          ...current,
          workbench: {
            ...current.workbench,
            digital: { ...current.workbench.digital, design: next, dirty }
          }
        };
      });
    },
    [updateProject]
  );

  const commit = useCallback(
    (next: CircuitDesign, _action: string) => {
      if (viewReadOnly) return;
      setPast((previous) => [...previous.slice(-49), design]);
      setFuture([]);
      setWorkbenchDesign(withDerivedPins(next), true);
    },
    [design, setWorkbenchDesign, viewReadOnly]
  );

  const undo = useCallback(() => {
    if (viewReadOnly || past.length === 0) return;
    const previous = past[past.length - 1];
    if (!previous) return;
    setPast((items) => items.slice(0, -1));
    setFuture((items) => [design, ...items]);
    setSelection(emptySelection());
    setWorkbenchDesign(previous, true);
  }, [design, past, setWorkbenchDesign, viewReadOnly]);

  const redo = useCallback(() => {
    if (viewReadOnly || future.length === 0) return;
    const next = future[0];
    if (!next) return;
    setFuture((items) => items.slice(1));
    setPast((items) => [...items, design]);
    setSelection(emptySelection());
    setWorkbenchDesign(next, true);
  }, [design, future, setWorkbenchDesign, viewReadOnly]);

  const duplicate = useCallback(() => {
    if (viewReadOnly || (selection.parts.length === 0 && selection.wires.length === 0)) return;
    const result = duplicateSelection(design, selection);
    if (result.newPartIds.length === 0) return;
    setPast((previous) => [...previous.slice(-49), design]);
    setFuture([]);
    setSelection({ parts: result.newPartIds, wires: result.newWireIds });
    setWorkbenchDesign(withDerivedPins(result.design), true);
  }, [design, selection, setWorkbenchDesign, viewReadOnly]);

  const removeSelection = useCallback(() => {
    if (viewReadOnly || (selection.parts.length === 0 && selection.wires.length === 0)) return;
    const next = deleteSelection(design, selection);
    setPast((previous) => [...previous.slice(-49), design]);
    setFuture([]);
    setSelection(emptySelection());
    setWorkbenchDesign(withDerivedPins(next), true);
  }, [design, selection, setWorkbenchDesign, viewReadOnly]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)) return;
      if (document.querySelector('[role="dialog"]')) return;
      const mod = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();
      if (mod && key === 'z') {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && key === 'y') {
        event.preventDefault();
        redo();
        return;
      }
      if (mod && key === 'd') {
        event.preventDefault();
        duplicate();
        return;
      }
      if (!mod && (key === 'delete' || key === 'backspace')) {
        if (selection.parts.length > 0 || selection.wires.length > 0) {
          event.preventDefault();
          removeSelection();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [duplicate, redo, removeSelection, selection, undo]);

  useEffect(() => {
    if (!autoClock || clockLabels.length === 0) return;
    const halfPeriod = 500 / clockFrequency;
    const timer = window.setInterval(() => {
      const current = inputValuesRef.current;
      const allHigh = clockLabels.every((label) => current[label]);
      const next = { ...current };
      for (const label of clockLabels) next[label] = !allHigh;
      applyInputs(next);
    }, halfPeriod);
    return () => window.clearInterval(timer);
  }, [applyInputs, autoClock, clockFrequency, clockLabels]);

  const pulseClock = async () => {
    if (clockLabels.length === 0 || autoClock || pulseLockRef.current) return;
    const token = pulseTokenRef.current + 1;
    pulseTokenRef.current = token;
    pulseLockRef.current = true;
    setPulsing(true);
    const base = { ...inputValuesRef.current };
    for (const label of clockLabels) base[label] = false;
    applyInputs(base);
    await delay(40);
    if (!mountedRef.current || token !== pulseTokenRef.current) return;
    const high = { ...base };
    for (const label of clockLabels) high[label] = true;
    applyInputs(high);
    await delay(150);
    if (!mountedRef.current || token !== pulseTokenRef.current) return;
    const low = { ...base };
    for (const label of clockLabels) low[label] = false;
    applyInputs(low);
    pulseLockRef.current = false;
    pulseTokenRef.current += 1;
    if (mountedRef.current) setPulsing(false);
  };

  const resetSimulation = () => {
    if (autoClock) setAutoClock(false);
    pulseTokenRef.current += 1;
    pulseLockRef.current = false;
    setPulsing(false);
    runtimeRef.current = emptyDigitalRuntime();
    runtimeDesignIdRef.current = design.id;
    const initial = defaultInputs(design);
    inputValuesRef.current = initial;
    setInputValues(initial);
    const result = simulateCircuit(design, initial, lookupRef.current, emptyDigitalRuntime());
    runtimeRef.current = result.runtime;
    setSimulation(result);
    clearSignalHistory();
    pushTrace(initial, result);
  };

  const openTransistorGate = (kind: GateKind) => {
    const idMap: Record<GateKind, string> = {
      NOT: BUILTIN.inverter,
      NAND: BUILTIN.nand,
      NOR: BUILTIN.nor,
      AND: BUILTIN.and,
      OR: BUILTIN.or,
      XOR: BUILTIN.xor,
      XNOR: BUILTIN.xnor
    };
    const def = findCircuit(project, idMap[kind], 1);
    if (!def) return;
    const clone = cloneJson(def);
    updateProject((current) => ({
      ...current,
      openLab: 'logic',
      progress: {
        ...current.progress,
        visited: current.progress.visited.includes('logic')
          ? current.progress.visited
          : [...current.progress.visited, 'logic']
      },
      workbench: {
        ...current.workbench,
        logic: { design: clone, origin: 'built-in', dirty: false },
        inspect: { fromCpu: false }
      }
    }));
    reloadLab();
    toast(`Opened the transistor-level ${kind} circuit. Select a transistor to inspect its cross-section and materials.`, 'info');
  };

  const openInside = (partId: string) => {
    const part = viewDesign.parts.find((candidate) => candidate.id === partId);
    if (!part || part.type !== 'chip') return;
    const child = findCircuit(project, part.refId, part.refRevision);
    if (!child) {
      toast('This component reference has no matching definition revision.', 'error');
      return;
    }
    const entry: InsideEntry = {
      partId,
      design: cloneJson(child),
      label: part.label,
      selectionBefore: selection
    };
    setInsideStack((previous) => [...previous, entry]);
    setSelection(emptySelection());
    setInsideEpoch((value) => value + 1);
    toast(`Opened ${child.name} · rev ${child.revision} inside ${part.label}. Parent signal state is preserved.`, 'info');
  };

  const goToDepth = (depth: number) => {
    if (depth >= insideStack.length) return;
    const removed = insideStack.slice(depth);
    setInsideStack(insideStack.slice(0, depth));
    if (depth === 0) setSelection(removed[0]?.selectionBefore ?? emptySelection());
    else setSelection(emptySelection());
    setInsideEpoch((value) => value + 1);
  };

  const viewPinStates = useMemo(() => {
    if (insideStack.length === 0) return simulation.pinStates;
    let currentDesign: CircuitDesign = design;
    let pinStates = simulation.pinStates;
    let runtime: DigitalRuntime = simulation.runtime;
    for (const entry of insideStack) {
      const part = currentDesign.parts.find((candidate) => candidate.id === entry.partId);
      if (!part || part.type !== 'chip') break;
      const child = findCircuit(project, part.refId, part.refRevision);
      if (!child) break;
      const childInputs: DigitalInputs = {};
      for (const label of child.pins.inputs) {
        childInputs[label] = pinStates[`${part.id}:in:${label}`] ?? 'Z';
      }
      if (child.model === 'cmos') {
        const cmosInputs: Record<string, boolean> = {};
        for (const childPart of child.parts) {
          if (childPart.type !== 'input') continue;
          const value = childInputs[childPart.label];
          if (value === '1') cmosInputs[childPart.id] = true;
          else if (value === '0') cmosInputs[childPart.id] = false;
        }
        pinStates = solveCmos(child, cmosInputs).pinStates;
        currentDesign = child;
        continue;
      }
      const previousRuntime = runtime.chips?.[part.id] ?? emptyDigitalRuntime();
      const childResult = solveDigital(child, childInputs, previousRuntime, lookup);
      pinStates = childResult.pinStates;
      runtime = childResult.runtime;
      currentDesign = child;
    }
    return pinStates;
  }, [design, insideStack, lookup, project, simulation]);

  const selectedPart =
    selection.parts.length === 1 ? viewDesign.parts.find((part) => part.id === selection.parts[0]) : undefined;
  const selectedWire =
    selection.wires.length === 1 ? viewDesign.wires.find((wire) => wire.id === selection.wires[0]) : undefined;
  const selectedHasData = !!selectedPart || !!selectedWire;
  const selectedChipChild = selectedPart?.type === 'chip' ? findCircuit(project, selectedPart.refId, selectedPart.refRevision) : undefined;
  const latestSelectedChip = selectedPart?.type === 'chip' ? designChoices.find((c) => c.id === selectedPart.refId) : undefined;
  const newerRevision =
    selectedPart?.type === 'chip' && latestSelectedChip && latestSelectedChip.revision > (selectedPart.refRevision ?? 0)
      ? latestSelectedChip
      : undefined;

  const updateSelectedPart = (patch: Parameters<typeof updatePart>[2]) => {
    if (!selectedPart || viewReadOnly) return;
    commit(updatePart(design, selectedPart.id, patch), 'Edit part');
  };

  const performUpgrade = (partId: string, child: CircuitDesign, wireIds: string[]) => {
    if (viewReadOnly) return;
    const base = updatePart(design, partId, { refRevision: child.revision });
    const next = wireIds.length > 0 ? { ...base, wires: base.wires.filter((wire) => !wireIds.includes(wire.id)) } : base;
    commit(next, 'Upgrade component reference');
    setPendingUpgrade(null);
    toast(`Upgraded instance to ${child.name} · revision ${child.revision}.`, 'success');
  };

  const requestUpgradeSelectedChip = () => {
    if (!selectedPart || selectedPart.type !== 'chip' || viewReadOnly || !newerRevision) return;
    const currentChild = selectedChipChild;
    const currentLabels = currentChild
      ? [...currentChild.pins.inputs, ...currentChild.pins.outputs]
      : selectedPart.refId
        ? []
        : [];
    const newLabels = new Set([...newerRevision.pins.inputs, ...newerRevision.pins.outputs]);
    const missingLabels = currentLabels.filter((label) => !newLabels.has(label));
    const missingKeys = new Set(missingLabels.flatMap((label) => [`in:${label}`, `out:${label}`]));
    const wireIds = design.wires
      .filter(
        (wire) =>
          (wire.from.part === selectedPart.id && missingKeys.has(wire.from.pin)) ||
          (wire.to.part === selectedPart.id && missingKeys.has(wire.to.pin))
      )
      .map((wire) => wire.id);
    if (missingLabels.length === 0) {
      performUpgrade(selectedPart.id, newerRevision, []);
    } else {
      setPendingUpgrade({
        partId: selectedPart.id,
        label: selectedPart.label,
        child: newerRevision,
        missingLabels,
        wireIds
      });
    }
  };

  const handleSave = (payload: SaveCircuitPayload) => {
    if (readOnly) return;
    if (design.pins.inputs.length === 0 || design.pins.outputs.length === 0) {
      toast('A reusable component needs at least one named input and one named output.', 'warning');
      return;
    }
    if (
      new Set(design.pins.inputs).size !== design.pins.inputs.length ||
      new Set(design.pins.outputs).size !== design.pins.outputs.length ||
      design.pins.inputs.some((label) => label.trim().length === 0) ||
      design.pins.outputs.some((label) => label.trim().length === 0)
    ) {
      toast('Input and output labels must be unique and non-empty before saving.', 'warning');
      return;
    }
    for (const part of design.parts) {
      if (part.type !== 'chip') continue;
      if (!part.refId || !findCircuit(project, part.refId, part.refRevision)) {
        toast('A component instance references a missing definition revision. Fix it before saving.', 'warning');
        return;
      }
      if (part.refId === design.id || wouldCreateCircuitCycle(project, design.id, part.refId)) {
        toast('Recursive component containment is not allowed. Remove the self-referencing instance.', 'error');
        return;
      }
    }
    const existing = project.circuits.find((c) => c.id === design.id);
    const targetGate: GateKind | undefined = payload.targetGate;
    const fields = {
      type: 'circuit' as const,
      model: design.model,
      parts: design.parts.map((part) => ({
        ...part,
        transistorRef: part.transistorRef ? { ...part.transistorRef } : undefined
      })),
      wires: design.wires.map((wire) => ({ ...wire, from: { ...wire.from }, to: { ...wire.to } })),
      ...(targetGate ? { targetGate } : {}),
      pins: { inputs: [...design.pins.inputs], outputs: [...design.pins.outputs] },
      tests: payload.tests.map((row) => ({
        ...row,
        inputs: { ...row.inputs },
        outputs: { ...row.outputs }
      })),
      assumptions: [...design.assumptions]
    };
    const def = saveRevision(existing, fields, {
      name: payload.name,
      description: payload.description,
      verified: payload.verified,
      id: existing?.id ?? design.id,
      note: 'Reusable component revision'
    });
    updateProject((current) => {
      const exists = current.circuits.some((c) => c.id === def.id);
      return {
        ...current,
        circuits: exists ? current.circuits.map((c) => (c.id === def.id ? def : c)) : [...current.circuits, def],
        workbench: {
          ...current.workbench,
          digital: { design: def, origin: 'personal', dirty: false }
        }
      };
    });
    setSaveOpen(false);
    setSelection(emptySelection());
    if (payload.verified) completeLab('digital');
    toast(
      payload.verified
        ? `Saved verified component “${def.name}” · revision ${def.revision}`
        : `Saved component draft “${def.name}” · revision ${def.revision}`,
      payload.verified ? 'success' : 'warning'
    );
  };

  const sequential = containsSequential(design, lookup);
  const truthRows = useMemo(() => truthRowsForDesign(design, lookup), [design, lookup]);
  const diagnostics = simulation.diagnostics;
  const errorCount = diagnostics.filter((d) => d.severity === 'error').length;
  const challenge =
    project.workbench.challenge === 'nand-xor' ? challengeCheck(project, 'nand-xor') : undefined;
  const currentChoice = workbench.origin === 'draft' ? `draft:${design.id}` : choiceKey(design);
  const dependencyUses = savedDef ? usedBy(project, savedDef.id) : [];
  const currentOutputs = design.pins.outputs.map((label) => ({ label, value: simulation.outputValues[label] ?? 'Z' }));
  const canEditRoot = !viewReadOnly;
  const canSave = !readOnly && insideStack.length === 0 && !cleanPersonal;

  const center = (
    <div className="lab-pane digital-pane">
      <div className="logic-toolbar">
        <div className="design-select-group">
          <label className="toolbar-label" htmlFor="digital-design-select">Design</label>
          <select
            id="digital-design-select"
            className="select-input design-select"
            value={currentChoice}
            onChange={(event) => {
              const value = event.target.value;
              if (value === currentChoice) return;
              requestReplace({ kind: 'design', key: value });
            }}
          >
            <optgroup label="Built-in examples">
              {builtInChoices.map((choice) => (
                <option key={choice.id} value={choiceKey(choice)}>
                  {choice.name} · rev {choice.revision}
                </option>
              ))}
            </optgroup>
            {(personalChoices.length > 0 || workbench.origin === 'draft') && (
              <optgroup label="My Library / working draft">
                {workbench.origin === 'draft' && !personalChoices.some((c) => c.id === design.id) && (
                  <option value={currentChoice}>{design.name} · draft</option>
                )}
                {personalChoices.map((choice) => (
                  <option key={choice.id} value={choiceKey(choice)}>
                    {choice.name} · rev {choice.revision} {choice.verified ? '· verified' : '· draft'}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          <Badge tone={readOnly ? 'neutral' : workbench.origin === 'draft' ? 'amber' : workbench.dirty ? 'amber' : 'mint'}>
            {readOnly ? 'Built-in reference' : workbench.origin === 'draft' ? 'Draft' : workbench.dirty ? 'Modified' : 'Saved'}
          </Badge>
          {savedDef && <span className="revision-chip">rev {savedDef.revision}</span>}
        </div>
        <div className="logic-actions">
          {readOnly ? (
            <button className="btn btn-primary" onClick={modifyCopy}>
              <Icon name="copy" size={15} /> Modify a copy
            </button>
          ) : (
            <button className="btn btn-primary" onClick={() => setSaveOpen(true)} disabled={!canSave}>
              <Icon name="save" size={15} /> Save component
            </button>
          )}
          <button className="btn btn-secondary" onClick={() => requestReplace({ kind: 'blank' })} disabled={insideStack.length > 0}>
            <Icon name="plus" size={15} /> New blank
          </button>
        </div>
      </div>

      {insideStack.length > 0 && (
        <div className="hierarchy-bar" aria-label="Component hierarchy">
          <button className="hierarchy-crumb" onClick={() => goToDepth(0)}>
            <Icon name="layers" size={13} /> {design.name}
          </button>
          {insideStack.map((entry, index) => (
            <span key={`${entry.partId}-${index}`} className="hierarchy-segment">
              <Icon name="chevron-right" size={12} />
              <button
                className={`hierarchy-crumb ${index === insideStack.length - 1 ? 'current' : ''}`}
                onClick={() => goToDepth(index + 1)}
              >
                {entry.label} · {entry.design.name}
              </button>
              <span className="hierarchy-rev">rev {entry.design.revision}</span>
            </span>
          ))}
          <span className="hierarchy-note">
            <Icon name="lock" size={12} /> read-only inside · parent execution state preserved
          </span>
        </div>
      )}

      {challenge && (
        <div className={`inline-challenge ${challenge.status}`}>
          <div>
            <span className="eyebrow">Challenge · Four-NAND XOR</span>
            <strong>{challenge.goal}</strong>
            <p>{challenge.detail}</p>
          </div>
          <div className="inline-challenge-actions">
            <Badge tone={challenge.passed ? 'mint' : challenge.status === 'failed' ? 'amber' : 'neutral'}>
              {challenge.status === 'passed' ? 'Passed' : challenge.status === 'idle' ? 'Not started' : 'Needs work'}
            </Badge>
            <button className="btn btn-secondary btn-small" onClick={() => setUi({ challengesOpen: true })}>
              Challenge center
            </button>
          </div>
        </div>
      )}

      <div className="logic-editbar">
        <div className="toolbar-group edit-actions">
          <button className="canvas-control-btn" onClick={undo} disabled={viewReadOnly || past.length === 0} aria-label="Undo" title="Undo (Ctrl/Cmd+Z)">
            <Icon name="undo" size={15} />
          </button>
          <button className="canvas-control-btn" onClick={redo} disabled={viewReadOnly || future.length === 0} aria-label="Redo" title="Redo (Shift+Ctrl/Cmd+Z)">
            <Icon name="redo" size={15} />
          </button>
          <span className="canvas-control-sep" />
          <button className="canvas-control-btn" onClick={duplicate} disabled={viewReadOnly || !selectedHasData} aria-label="Duplicate selection" title="Duplicate selection (Ctrl/Cmd+D)">
            <Icon name="copy" size={15} />
          </button>
          <button className="canvas-control-btn danger-hover" onClick={removeSelection} disabled={viewReadOnly || !selectedHasData} aria-label="Delete selection" title="Delete selection (Delete)">
            <Icon name="trash" size={15} />
          </button>
          {!viewReadOnly && (workbench.dirty || workbench.origin === 'draft') && (
            <span className="unsaved-indicator"><span className="unsaved-dot" /> Unsaved edits</span>
          )}
        </div>
        <div className="io-bar" aria-label="Live inputs and observed outputs">
          <span className="io-group-label">Inputs</span>
          {nonClockInputs.length === 0 ? (
            <span className="io-empty">{clockLabels.length > 0 ? 'clock below' : 'none'}</span>
          ) : (
            nonClockInputs.map((label) => {
              const value = inputValues[label] ?? false;
              return (
                <button
                  key={label}
                  className={`io-toggle ${value ? 'is-high' : 'is-low'}`}
                  onClick={() => applyInputs({ ...inputValuesRef.current, [label]: !value })}
                  aria-label={`Toggle input ${label}, currently ${value ? '1' : '0'}`}
                  aria-pressed={value}
                >
                  {label} <strong>{value ? '1' : '0'}</strong>
                </button>
              );
            })
          )}
          <span className="io-divider" />
          <span className="io-group-label">Outputs</span>
          {currentOutputs.length === 0 ? (
            <span className="io-empty">none</span>
          ) : (
            currentOutputs.map(({ label, value }) => (
              <span key={label} className={`io-output ${signalClass(value)}`} aria-label={`Output ${label} is ${value}`}>
                {label} <strong>{value}</strong>
              </span>
            ))
          )}
          {probeParts.length > 0 && (
            <>
              <span className="io-divider" />
              <span className="io-group-label">Probes</span>
              {probeParts.map((part) => {
                const value = simulation.pinStates[`${part.id}:in`] ?? 'Z';
                return (
                  <span key={part.id} className={`io-output probe-output ${signalClass(value)}`} aria-label={`Probe ${part.label} is ${value}`}>
                    {part.label} <strong>{value}</strong>
                  </span>
                );
              })}
            </>
          )}
        </div>
      </div>

      {clockLabels.length > 0 && (
        <div className="clock-bar">
          <div className="clock-status">
            <span className="clock-icon"><Icon name="clock" size={15} /></span>
            <div>
              <span className="eyebrow">Clock</span>
              <strong>{clockLabels.map((label) => `${label} = ${inputValues[label] ? '1' : '0'}`).join(' · ')}</strong>
            </div>
          </div>
          <div className="clock-actions">
            <button
              className="btn btn-secondary btn-small"
              onClick={() => { void pulseClock(); }}
              disabled={autoClock || pulsing}
            >
              <Icon name="bolt" size={14} /> {pulsing ? 'Pulsing…' : 'Pulse'}
            </button>
            <button
              className={`btn btn-small ${autoClock ? 'btn-danger' : 'btn-primary'}`}
              onClick={() => setAutoClock((value) => !value)}
              aria-pressed={autoClock}
            >
              <Icon name={autoClock ? 'pause' : 'play'} size={13} /> {autoClock ? 'Pause' : 'Run'}
            </button>
            <button className="btn btn-ghost btn-small" onClick={resetSimulation}>
              <Icon name="reset" size={14} /> Reset state
            </button>
            <div className="clock-frequency">
              <span className="toolbar-label">Speed</span>
              <div className="segmented" role="group" aria-label="Clock frequency">
                {[1, 2, 4, 8].map((hz) => (
                  <button
                    key={hz}
                    className={`segmented-btn ${clockFrequency === hz ? 'active' : ''}`}
                    onClick={() => setClockFrequency(hz)}
                    aria-pressed={clockFrequency === hz}
                  >
                    {hz} Hz
                  </button>
                ))}
              </div>
            </div>
            <span className="clock-note">Each pulse is a low→high→low clock event. State commits on the rising edge.</span>
          </div>
        </div>
      )}

      <CircuitEditor
        design={viewDesign}
        pinStates={viewPinStates}
        readOnly={viewReadOnly}
        palette={palette}
        selection={selection}
        onSelectionChange={setSelection}
        onChange={commit}
        chipLookup={(part) => findCircuit(project, part.refId, part.refRevision)}
        fitKey={fitKey}
        onPartDoubleClick={(partId) => openInside(partId)}
      />

      <div className="logic-feedback">
        <div className="logic-feedback-left">
          {diagnostics.length > 0 ? (
            <div className="compact-diagnostic-list">
              {diagnostics.slice(0, 3).map((diag) => (
                <InfoNote key={`${diag.code}-${diag.message}`} tone={diag.severity === 'error' ? 'bad' : 'warn'}>
                  <strong>{diag.severity === 'error' ? 'Fault' : 'Warning'}:</strong> {diag.message}
                </InfoNote>
              ))}
              {diagnostics.length > 3 && <span className="more-diagnostics">+{diagnostics.length - 3} more in the Tests tab</span>}
            </div>
          ) : (
            <div className="logic-health">
              <span className="health-dot" />
              <span>
                {sequential ? 'Sequential state is held between clock edges' : 'Combinational outputs follow inputs'} ·{' '}
                {design.parts.length} parts · {design.wires.length} wires
              </span>
            </div>
          )}
        </div>
        <div className="signal-legend" aria-label="Signal line legend">
          <span><i className="signal-line high" /> HIGH</span>
          <span><i className="signal-line low" /> LOW</span>
          <span><i className="signal-line x" /> unknown / conflict</span>
          <span><i className="signal-line z" /> floating</span>
        </div>
      </div>
    </div>
  );

  const properties = (
    <>
      {insideStack.length > 0 && (
        <InspectorSection title="Hierarchy">
          <InfoNote tone="warn">
            Viewing inside <strong>{insideStack[insideStack.length - 1]?.design.name}</strong> at revision{' '}
            {insideStack[insideStack.length - 1]?.design.revision}. This instance is pinned to that exact revision. The root design's
            signal state and clock history are preserved; use the breadcrumb to return.
          </InfoNote>
          <div className="property-actions">
            <button className="btn btn-secondary btn-small" onClick={() => goToDepth(0)}>
              <Icon name="layers" size={14} /> Back to root
            </button>
          </div>
        </InspectorSection>
      )}

      <InspectorSection title="Design">
        <div className="prop-grid">
          <Metric label="Name" value={design.name} />
          <Metric label="Revision" value={savedDef ? `rev ${savedDef.revision}` : readOnly ? 'rev 1' : 'draft'} />
          <Metric label="Origin" value={readOnly ? 'Built-in' : workbench.origin === 'draft' ? 'New draft' : 'My Library'} />
          <Metric label="Kind" value={sequential ? 'Sequential' : 'Combinational'} />
          <Metric label="Parts" value={design.parts.length} />
          <Metric label="Wires" value={design.wires.length} />
          <Metric label="Inputs" value={design.pins.inputs.join(', ') || 'none'} />
          <Metric label="Outputs" value={design.pins.outputs.join(', ') || 'none'} />
        </div>
        <p className="help-text">
          {readOnly
            ? 'Read-only reference. Modify a copy to edit it. Double-click a saved component instance or use Open inside to inspect its exact revision.'
            : 'Connection and function always come from the saved internals. A chip instance runs the referenced revision, not the current mouse hover or its name.'}
        </p>
      </InspectorSection>

      <InspectorSection title="Selection">
        {!selectedHasData ? (
          <EmptyState icon={<Icon name="pointer" />} title="Nothing selected">
            Select a gate, flip-flop, chip instance or wire. Double-click a chip to open it inside. Use the palette to place new parts
            and click pin → pin to wire.
          </EmptyState>
        ) : selectedPart ? (
          <div className="part-properties">
            <div className="prop-head">
              <span className="part-kind-badge">
                {selectedPart.type === 'logic-gate' ? `${selectedPart.gateKind ?? 'NAND'} gate` : selectedPart.type.replace('-', ' ')}
              </span>
              <span className="mono-value">{selectedPart.id.slice(0, 14)}</span>
            </div>
            <label className="field-label" htmlFor="digital-part-label">Label</label>
            <input
              id="digital-part-label"
              className="text-input"
              value={selectedPart.label}
              maxLength={40}
              disabled={viewReadOnly}
              onChange={(event) => updateSelectedPart({ label: event.target.value })}
            />
            {(selectedPart.type === 'input' || selectedPart.type === 'output') && (
              <p className="help-text">
                This label is a named external pin. A reusable component exposes its input and output labels at its boundary.
              </p>
            )}
            {selectedPart.type === 'logic-gate' && (
              <>
                <label className="field-label" htmlFor="digital-gate-kind">Gate function</label>
                <select
                  id="digital-gate-kind"
                  className="select-input"
                  value={selectedPart.gateKind ?? 'NAND'}
                  disabled={viewReadOnly}
                  onChange={(event) => updateSelectedPart({ gateKind: event.target.value as GateKind })}
                >
                  {(['NOT', 'NAND', 'NOR', 'AND', 'OR', 'XOR', 'XNOR'] as GateKind[]).map((kind) => (
                    <option key={kind} value={kind}>{kind}</option>
                  ))}
                </select>
                <p className="help-text">
                  The symbol and behaviour update together. For built-in primitives such as NAND, the Logic Gates Lab contains a
                  transistor-level implementation.
                </p>
                <div className="property-actions">
                  <button className="btn btn-secondary btn-small" onClick={() => openTransistorGate(selectedPart.gateKind ?? 'NAND')}>
                    <Icon name="transistor" size={14} /> Open {selectedPart.gateKind ?? 'NAND'} transistor circuit
                  </button>
                </div>
              </>
            )}
            {selectedPart.type === 'chip' && (
              <>
                {selectedChipChild ? (
                  <>
                    <div className="ingredient-row">
                      <div>
                        <span className="eyebrow">Referenced component</span>
                        <strong>{selectedChipChild.name}</strong>
                        <small>
                          {selectedChipChild.id} · rev {selectedChipChild.revision} · {savedChipOrigin(selectedChipChild)} ·{' '}
                          {selectedChipChild.pins.inputs.length} in / {selectedChipChild.pins.outputs.length} out
                        </small>
                      </div>
                      <Badge tone="blue">pinned</Badge>
                    </div>
                    <div className="property-actions">
                      <button className="btn btn-secondary btn-small" onClick={() => openInside(selectedPart.id)}>
                        <Icon name="inspect" size={14} /> Open inside
                      </button>
                      {newerRevision && canEditRoot && (
                        <button className="btn btn-ghost btn-small" onClick={requestUpgradeSelectedChip}>
                          <Icon name="refresh" size={14} /> Upgrade to rev {newerRevision.revision}
                        </button>
                      )}
                    </div>
                    <p className="help-text">
                      The instance runs the saved internals of revision {selectedChipChild.revision}. Double-click also opens it
                      inside. Upgrades are opt-in and pause to warn before removing pins used by wires.
                    </p>
                  </>
                ) : (
                  <InfoNote tone="bad">The referenced component revision is missing from this project.</InfoNote>
                )}
              </>
            )}
            {(selectedPart.type === 'dff' || selectedPart.type === 'dlatch' || selectedPart.type === 'register') && (
              <p className="help-text">
                {selectedPart.type === 'dff'
                  ? 'Q samples D on the rising clock edge and holds between edges. Q̄ is the complement.'
                  : selectedPart.type === 'dlatch'
                    ? 'While EN is HIGH, Q follows D. When EN goes LOW, Q holds its last value.'
                    : 'While WE is HIGH at the rising clock edge, Q captures D. When WE is LOW, Q holds.'}
              </p>
            )}
            {!viewReadOnly && (
              <div className="property-actions">
                <button className="btn btn-ghost btn-small" onClick={duplicate}>
                  <Icon name="copy" size={14} /> Duplicate
                </button>
                <button className="btn btn-ghost btn-small danger-text" onClick={removeSelection}>
                  <Icon name="trash" size={14} /> Delete
                </button>
              </div>
            )}
          </div>
        ) : selectedWire ? (
          <div className="part-properties">
            <div className="prop-head">
              <span className="part-kind-badge">wire</span>
              <span className="mono-value">{selectedWire.id.slice(0, 14)}</span>
            </div>
            <p className="help-text">
              {viewDesign.parts.find((part) => part.id === selectedWire.from.part)?.label ?? selectedWire.from.part}:
              {selectedWire.from.pin}
              {'  →  '}
              {viewDesign.parts.find((part) => part.id === selectedWire.to.part)?.label ?? selectedWire.to.part}:
              {selectedWire.to.pin}
            </p>
            <p className="help-text">
              A crossing without a junction dot is electrically separate. Deleting a wire changes the actual simulation, not just the
              drawing.
            </p>
            {!viewReadOnly && (
              <div className="property-actions">
                <button className="btn btn-ghost btn-small danger-text" onClick={removeSelection}>
                  <Icon name="trash" size={14} /> Delete wire
                </button>
              </div>
            )}
          </div>
        ) : (
          <p className="help-text">{selection.parts.length} parts selected.</p>
        )}
      </InspectorSection>

      {savedDef && (
        <InspectorSection title="Version history">
          <div className="version-list">
            {allVersions(savedDef)
              .slice()
              .reverse()
              .map((version) => {
                const data = version.data as Partial<CircuitDesign>;
                return (
                  <div key={version.revision} className={`version-row ${version.revision === savedDef.revision ? 'active' : ''}`}>
                    <span>
                      <strong>rev {version.revision}</strong>
                      <small>{new Date(version.savedAt).toLocaleString()}</small>
                    </span>
                    <span className="version-meta">
                      {data.parts?.length ?? '?'} parts · {data.verified ? 'verified' : 'draft'}
                    </span>
                  </div>
                );
              })}
          </div>
          <p className="help-text">
            Each revision is immutable. Chips pin an exact revision; an upgrade in the Inspector is an explicit opt-in.
          </p>
        </InspectorSection>
      )}

      {savedDef && (
        <InspectorSection title="Used by">
          {dependencyUses.length === 0 ? (
            <p className="help-text">No material, transistor, circuit or CPU slot references this circuit yet.</p>
          ) : (
            <div className="used-by-list">
              {dependencyUses.map((use) => (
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
        </InspectorSection>
      )}

      <InspectorSection title="Hierarchy and persistence">
        <ul className="assumption-list">
          <li>Double-click any chip instance, or select it and press Open inside.</li>
          <li>Breadcrumbs show the root and each nested exact revision.</li>
          <li>Opening inside is read-only and preserves the root circuit, its runtime state and its clock history.</li>
          <li>Clock state is runtime-only; it resets on design switch or Reset, while definitions and programs persist in IndexedDB.</li>
        </ul>
      </InspectorSection>
    </>
  );

  const testsPanel = (
    <>
      <InspectorSection title="Design tests">
        <div className="test-list">
          <div className={`test-row ${!sequential && truthRows.length > 0 ? 'pass' : 'warn'}`}>
            <span className="test-mark"><Icon name={!sequential ? 'check' : 'clock'} size={14} /></span>
            <div>
              <strong>{sequential ? 'Sequential design' : 'Combinational truth table'}</strong>
              <p>
                {sequential
                  ? 'Stored state persists between clock edges. Use the clock controls and timing trace to verify behaviour; exhaustive truth tables are not sufficient.'
                  : `All ${truthRows.length} input combinations are evaluated from the actual gate internals.`}
              </p>
            </div>
          </div>
          <div className={`test-row ${errorCount === 0 ? 'pass' : 'fail'}`}>
            <span className="test-mark"><Icon name={errorCount === 0 ? 'check' : 'close'} size={14} /></span>
            <div>
              <strong>Electrical diagnostics</strong>
              <p>
                {errorCount === 0
                  ? 'No floating, conflicting or shorted nets on the current input. The network is stable.'
                  : `${errorCount} error${errorCount === 1 ? '' : 's'} on the current input. See Electrical diagnostics below.`}
              </p>
            </div>
          </div>
        </div>
      </InspectorSection>

      <InspectorSection title="Observed truth table">
        {sequential ? (
          <EmptyState icon={<Icon name="clock" />} title="Clock history matters">
            A sequential design cannot be described by a single combinational table. Pulse the clock with different inputs and watch
            the timing trace below; state must persist between edges and update together on an edge.
          </EmptyState>
        ) : (
          <TruthTable
            rows={truthRows}
            inputs={[...design.pins.inputs].sort()}
            outputs={[...design.pins.outputs].sort()}
            emptyText="Add at least one input and one output to generate a truth table."
          />
        )}
      </InspectorSection>

      <InspectorSection title="Generator checks">
        <div className="formula-box">
          <code>clock edge: rising only, samples D and WE together</code>
          <code>write disabled: Q holds its previous value</code>
          <code>combinational: inputs settle to a fixed point</code>
          <code>feedback: bounded passes; unresolved loops are an error</code>
        </div>
        <p className="help-text">
          All flip-flops and registers sample their inputs from the same settled pre-edge network and then commit together.
        </p>
      </InspectorSection>

      {diagnostics.length > 0 && (
        <InspectorSection title="Electrical diagnostics">
          <div className="test-list">
            {diagnostics.map((diag) => (
              <div key={`${diag.code}-${diag.message}`} className={`test-row ${diag.severity === 'error' ? 'fail' : 'warn'}`}>
                <span className="test-mark"><Icon name="warning" size={14} /></span>
                <div>
                  <strong>{diag.severity === 'error' ? 'Error' : 'Warning'}</strong>
                  <p>{diag.message}</p>
                </div>
              </div>
            ))}
          </div>
        </InspectorSection>
      )}

      {challenge && (
        <InspectorSection title="Challenge check">
          <InfoNote tone={challenge.passed ? 'good' : challenge.status === 'failed' ? 'warn' : 'neutral'}>
            <strong>{challenge.title}</strong> — {challenge.detail}
          </InfoNote>
        </InspectorSection>
      )}
    </>
  );

  const energyPanel = (
    <>
      <InspectorSection title="This digital circuit">
        <div className="prop-grid">
          <Metric label="Parts" value={design.parts.length} />
          <Metric label="Wires" value={design.wires.length} />
          <Metric label="Combinational" value={sequential ? 'no' : 'yes'} />
          <Metric label="Clock inputs" value={clockLabels.join(', ') || 'none'} />
        </div>
        <p className="help-text">
          The block-level digital model reports no transistor count or power estimate because gates are behavioural here. Open a
          saved gate in the Logic Gates Lab, or place saved transistors there, to count physical devices and use the device/inverter
          energy models. No fabricated performance number is shown.
        </p>
      </InspectorSection>
      <InspectorSection title="Timing and energy independence">
        <p className="help-text">
          The on-screen clock speed controls observation only. It is a viewing and stimulus speed, not a claim about fabricated
          silicon frequency. Logical state is sampled deterministically at each clock edge.
        </p>
        <div className="formula-box">
          <code>state_next = f(state, inputs, clock_edge)</code>
          <code>combinational outputs = fixed point of connected gates</code>
          <code>simulated time advances only on explicit events</code>
        </div>
      </InspectorSection>
      <InspectorSection title="Where to go for energy">
        <InfoNote>
          Use the <strong>Logic Gates Lab → Energy</strong> for the resistor-loaded NMOS versus CMOS inverter experiment, and the
          <strong> CPU Lab → Energy</strong> for switching, leakage, component totals and result-preserving comparisons.
        </InfoNote>
      </InspectorSection>
    </>
  );

  const traceContent = <TimingTrace samples={trace} />;

  return (
    <>
      <LabLayout
        lab="digital"
        center={center}
        properties={properties}
        tests={testsPanel}
        energy={energyPanel}
        trace={{
          title: 'Timing trace',
          subtitle: sequential ? `${trace.length} samples · clock edges and held state` : `${trace.length} samples · input to output`,
          content: traceContent
        }}
      />

      <SaveCircuitDialog
        open={saveOpen}
        design={design}
        lookup={lookup}
        onClose={() => setSaveOpen(false)}
        onSave={handleSave}
        verifyCombinational
      />

      <Dialog
        open={pendingReplace !== null}
        title="Discard unsaved changes?"
        subtitle="This working copy has edits that are not in the Library."
        onClose={() => setPendingReplace(null)}
        size="sm"
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => setPendingReplace(null)}>Cancel</button>
            <button
              className="btn btn-danger"
              onClick={() => {
                const pending = pendingReplace;
                setPendingReplace(null);
                executeReplace(pending);
              }}
            >
              Discard and switch
            </button>
          </>
        }
      >
        <InfoNote tone="warn">
          Save the component first if you want to keep these edits. Switching now keeps the previous saved revision in the Library,
          but the unsaved changes in this workspace will be lost.
        </InfoNote>
      </Dialog>

      <Dialog
        open={pendingUpgrade !== null}
        title="Upgrade this component instance?"
        subtitle="The newer revision removes pins used by wires in this circuit."
        onClose={() => setPendingUpgrade(null)}
        size="sm"
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => setPendingUpgrade(null)}>Cancel</button>
            <button
              className="btn btn-danger"
              onClick={() => {
                if (!pendingUpgrade) return;
                performUpgrade(pendingUpgrade.partId, pendingUpgrade.child, pendingUpgrade.wireIds);
              }}
            >
              Upgrade and remove {pendingUpgrade?.wireIds.length ?? 0} wire{pendingUpgrade?.wireIds.length === 1 ? '' : 's'}
            </button>
          </>
        }
      >
        {pendingUpgrade && (
          <>
            <InfoNote tone="warn">
              <strong>{pendingUpgrade.label}</strong> will point to <strong>{pendingUpgrade.child.name}</strong> revision{' '}
              {pendingUpgrade.child.revision}. The following pins no longer exist and their wires will be removed so no dangling
              connection remains:
            </InfoNote>
            <ul className="assumption-list" style={{ marginTop: 8 }}>
              {pendingUpgrade.missingLabels.map((label) => <li key={label}>{label}</li>)}
            </ul>
            <p className="help-text">
              Other instances keep their old revision. This warning applies only to this instance; you can Undo after the upgrade.
            </p>
          </>
        )}
      </Dialog>
    </>
  );
}

function savedChipOrigin(design: CircuitDesign): string {
  return design.id.startsWith('builtin-') ? 'built-in' : 'my Library';
}
