import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Badge, EmptyState, InfoNote, InspectorSection, LabLayout, Metric } from '../components/LabLayout';
import { CircuitEditor, type PaletteItem } from '../components/CircuitEditor';
import { SaveCircuitDialog, type SaveCircuitPayload } from '../components/SaveCircuitDialog';
import { TruthTable } from '../components/TruthTable';
import { InverterEnergyExperiment } from '../components/InverterEnergyExperiment';
import { allCircuits, allTransistors, findCircuit, findTransistor, refFromTransistor, usedBy } from '../model/catalog';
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
import { countTransistors } from '../model/circuitGeometry';
import { truthRowsForDesign, simulateCircuit } from '../model/truth';
import type { ArtifactRef, CircuitDesign, GateKind, SignalValue } from '../model/types';
import { allVersions, saveRevision } from '../model/versioning';
import { cloneJson } from '../model/util';
import { useStore } from '../state/StoreContext';
import { Dialog } from '../ui/Dialog';
import { Icon } from '../ui/Icon';

type PendingReplace = { kind: 'design'; key: string } | { kind: 'blank' } | null;

interface TraceEntry {
  n: number;
  inputs: string;
  outputs: string;
  faults: number;
}

function bitText(values: Record<string, boolean | SignalValue>): string {
  const entries = Object.entries(values);
  if (entries.length === 0) return '—';
  return entries.map(([label, value]) => `${label}=${typeof value === 'boolean' ? (value ? '1' : '0') : value}`).join('  ');
}

function outputText(values: Record<string, SignalValue>): string {
  const entries = Object.entries(values);
  if (entries.length === 0) return '—';
  return entries.map(([label, value]) => `${label}=${value}`).join('  ');
}

function stateClass(value: SignalValue): string {
  if (value === '1') return 'sig-high';
  if (value === '0') return 'sig-low';
  if (value === 'X') return 'sig-x';
  return 'sig-z';
}

function choiceKey(design: CircuitDesign): string {
  const origin = design.id.startsWith('builtin-') ? 'builtin' : 'personal';
  return `${origin}:${design.id}`;
}

export function LogicLab() {
  const { project, updateProject, completeLab, toast } = useStore();
  const workbench = project.workbench.logic;
  const design = workbench.design;
  const readOnly = workbench.origin === 'built-in';
  const savedDef = project.circuits.find((c) => c.id === design.id);
  const cleanPersonal =
    workbench.origin === 'personal' && !!savedDef && savedDef.revision === design.revision && !workbench.dirty;
  const canSave = !readOnly && !cleanPersonal;
  const lookup = useCallback(
    (refId: string | undefined, revision: number | undefined) => findCircuit(project, refId, revision),
    [project]
  );
  const designChoices = useMemo(() => allCircuits(project).filter((c) => c.model === 'cmos'), [project]);
  const builtInChoices = designChoices.filter((c) => c.id.startsWith('builtin-'));
  const personalChoices = designChoices.filter((c) => !c.id.startsWith('builtin-'));
  const palette = useMemo<PaletteItem[]>(() => {
    const verifiedTransistors = allTransistors(project).filter((t) => t.verified);
    return [
      ...verifiedTransistors.map((t) => {
        const builtIn = t.id.startsWith('builtin-');
        return {
          key: `transistor:${t.id}@${t.revision}`,
          label: builtIn ? (t.channel === 'nmos' ? 'NMOS' : 'PMOS') : t.name,
          hint: builtIn ? 'saved ref' : t.channel.toUpperCase(),
          icon: 'transistor' as const,
          type: t.channel,
          transistorRef: refFromTransistor(t)
        };
      }),
      { key: 'prim:vdd', label: 'VDD', hint: 'logic 1', icon: 'bolt', type: 'vdd' },
      { key: 'prim:gnd', label: 'GND', hint: 'logic 0', icon: 'minus-box', type: 'gnd' },
      { key: 'prim:resistor', label: 'Resistor', hint: 'pull', icon: 'activity', type: 'resistor' },
      { key: 'prim:switch', label: 'Switch', hint: 'ideal', icon: 'wire', type: 'switch' },
      { key: 'prim:probe', label: 'Probe', hint: 'observe', icon: 'eye', type: 'probe' },
      { key: 'prim:input', label: 'Input', hint: 'pin', icon: 'arrow-right', type: 'input' },
      { key: 'prim:output', label: 'Output', hint: 'pin', icon: 'arrow-right', type: 'output' }
    ];
  }, [project]);

  const [selection, setSelection] = useState<Selection>(emptySelection);
  const [past, setPast] = useState<CircuitDesign[]>([]);
  const [future, setFuture] = useState<CircuitDesign[]>([]);
  const [inputValues, setInputValues] = useState<Record<string, boolean>>({});
  const [editorEpoch, setEditorEpoch] = useState(0);
  const [saveOpen, setSaveOpen] = useState(false);
  const [pendingReplace, setPendingReplace] = useState<PendingReplace>(null);
  const [trace, setTrace] = useState<TraceEntry[]>([]);
  const traceCounter = useRef(0);
  const lastTraceSignature = useRef('');
  const inputKey = design.pins.inputs.join('|');
  const fitKey = `${design.id}:${editorEpoch}`;

  useEffect(() => {
    setInputValues((previous) => {
      const next: Record<string, boolean> = {};
      let changed = false;
      for (const label of design.pins.inputs) {
        next[label] = previous[label] ?? false;
        if (!(label in previous)) changed = true;
      }
      if (Object.keys(previous).some((label) => !(label in next))) changed = true;
      return changed ? next : previous;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inputKey]);

  const currentInputs = useMemo(() => {
    const next: Record<string, boolean> = {};
    for (const label of design.pins.inputs) next[label] = inputValues[label] ?? false;
    return next;
  }, [design.pins.inputs, inputValues]);

  const simulation = useMemo(
    () => simulateCircuit(design, currentInputs, lookup, undefined),
    [design, currentInputs, lookup]
  );

  const truthRows = useMemo(() => truthRowsForDesign(design, lookup), [design, lookup]);
  const diagnostics = simulation.diagnostics;
  const errors = diagnostics.filter((d) => d.severity === 'error');

  const signalSignature = useMemo(
    () =>
      JSON.stringify({
        id: design.id,
        inputKey,
        inputs: currentInputs,
        outputs: simulation.outputValues,
        stable: simulation.stable
      }),
    [design.id, inputKey, currentInputs, simulation.outputValues, simulation.stable]
  );

  useEffect(() => {
    if (lastTraceSignature.current === signalSignature) return;
    lastTraceSignature.current = signalSignature;
    traceCounter.current += 1;
    const entry: TraceEntry = {
      n: traceCounter.current,
      inputs: bitText(currentInputs),
      outputs: outputText(simulation.outputValues),
      faults: errors.length
    };
    setTrace((previous) => [...previous.slice(-59), entry]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signalSignature]);

  const setWorkbenchDesign = useCallback(
    (next: CircuitDesign, dirty = true) => {
      updateProject((current) => {
        if (current.workbench.logic.origin === 'built-in') return current;
        return {
          ...current,
          workbench: {
            ...current.workbench,
            logic: { ...current.workbench.logic, design: next, dirty }
          }
        };
      });
    },
    [updateProject]
  );

  const commit = useCallback(
    (next: CircuitDesign, _action: string) => {
      if (readOnly) return;
      setPast((previous) => [...previous.slice(-49), design]);
      setFuture([]);
      setWorkbenchDesign(withDerivedPins(next), true);
    },
    [design, readOnly, setWorkbenchDesign]
  );

  const clearSignalHistory = () => {
    lastTraceSignature.current = '';
    traceCounter.current = 0;
    setTrace([]);
    setInputValues({});
  };

  const loadIntoWorkbench = useCallback(
    (next: CircuitDesign, origin: 'built-in' | 'personal' | 'draft', dirty: boolean) => {
      updateProject((current) => ({
        ...current,
        workbench: {
          ...current.workbench,
          logic: { design: next, origin, dirty }
        }
      }));
      setSelection(emptySelection());
      setPast([]);
      setFuture([]);
      setSaveOpen(false);
      setPendingReplace(null);
      clearSignalHistory();
      setEditorEpoch((value) => value + 1);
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
        const blank = newCircuitDraft('cmos', 'Untitled CMOS circuit', 'blank');
        loadIntoWorkbench(blank, 'draft', true);
        toast('Started a blank transistor-level design. Add saved transistors from the palette.', 'info');
      }
    },
    [loadByKey, loadIntoWorkbench, toast]
  );

  const requestReplace = (pending: PendingReplace) => {
    if (!pending) return;
    if (workbench.origin !== 'built-in' && workbench.dirty) {
      setPendingReplace(pending);
    } else {
      executeReplace(pending);
    }
  };

  const modifyCopy = () => {
    const copy = makeCircuitCopy(design, `${design.name} copy`);
    loadIntoWorkbench(copy, 'draft', true);
    toast('Created an editable copy. The built-in reference stays unchanged.', 'info');
  };

  const undo = useCallback(() => {
    if (readOnly || past.length === 0) return;
    const previous = past[past.length - 1];
    if (!previous) return;
    setPast((items) => items.slice(0, -1));
    setFuture((items) => [design, ...items]);
    setSelection(emptySelection());
    setWorkbenchDesign(previous, true);
  }, [design, past, readOnly, setWorkbenchDesign]);

  const redo = useCallback(() => {
    if (readOnly || future.length === 0) return;
    const next = future[0];
    if (!next) return;
    setFuture((items) => items.slice(1));
    setPast((items) => [...items, design]);
    setSelection(emptySelection());
    setWorkbenchDesign(next, true);
  }, [design, future, readOnly, setWorkbenchDesign]);

  const duplicate = useCallback(() => {
    if (readOnly || (selection.parts.length === 0 && selection.wires.length === 0)) return;
    const result = duplicateSelection(design, selection);
    if (result.newPartIds.length === 0) return;
    setPast((previous) => [...previous.slice(-49), design]);
    setFuture([]);
    setSelection({ parts: result.newPartIds, wires: result.newWireIds });
    setWorkbenchDesign(withDerivedPins(result.design), true);
  }, [design, readOnly, selection, setWorkbenchDesign]);

  const removeSelection = useCallback(() => {
    if (readOnly || (selection.parts.length === 0 && selection.wires.length === 0)) return;
    const next = deleteSelection(design, selection);
    setPast((previous) => [...previous.slice(-49), design]);
    setFuture([]);
    setSelection(emptySelection());
    setWorkbenchDesign(withDerivedPins(next), true);
  }, [design, readOnly, selection, setWorkbenchDesign]);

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

  const selectedPart =
    selection.parts.length === 1 ? design.parts.find((part) => part.id === selection.parts[0]) : undefined;
  const selectedWire =
    selection.wires.length === 1 ? design.wires.find((wire) => wire.id === selection.wires[0]) : undefined;

  const selectedRef: ArtifactRef | undefined = selectedPart?.transistorRef;

  const updateSelectedPart = (patch: Parameters<typeof updatePart>[2]) => {
    if (!selectedPart || readOnly) return;
    commit(updatePart(design, selectedPart.id, patch), 'Edit part');
  };

  const openTransistorBench = () => {
    if (!selectedPart?.transistorRef) return;
    const ref = selectedPart.transistorRef;
    const transistor = findTransistor(project, ref);
    if (!transistor) {
      toast('This saved transistor revision is missing from the project.', 'error');
      return;
    }
    updateProject((current) => ({
      ...current,
      openLab: 'transistor',
      progress: {
        ...current.progress,
        visited: current.progress.visited.includes('transistor')
          ? current.progress.visited
          : [...current.progress.visited, 'transistor']
      },
      workbench: {
        ...current.workbench,
        transistor: {
          name: transistor.name,
          channel: transistor.channel,
          bodyMaterial: { ...transistor.bodyMaterial },
          sourceMaterial: { ...transistor.sourceMaterial },
          drainMaterial: { ...transistor.drainMaterial },
          insulated: transistor.insulated,
          bodyTied: transistor.bodyTied,
          bodyTerminal: transistor.bodyTerminal,
          gateConnected: transistor.gateConnected,
          sourceConnected: transistor.sourceConnected,
          drainConnected: transistor.drainConnected,
          widthMicrons: transistor.widthMicrons,
          lengthMicrons: transistor.lengthMicrons,
          thresholdVolts: transistor.thresholdVolts,
          gateV: transistor.channel === 'nmos' ? 0 : 3.3,
          sourceV: transistor.channel === 'nmos' ? 0 : 3.3,
          drainV: transistor.channel === 'nmos' ? 3.3 : 0,
          savedId: transistor.id.startsWith('builtin-') ? undefined : transistor.id,
          savedRevision: transistor.id.startsWith('builtin-') ? undefined : transistor.revision
        }
      }
    }));
    toast(`Opened ${transistor.name} · rev ${transistor.revision} in the Transistor Lab.`, 'info');
  };

  const replaceSelectedTransistor = (key: string) => {
    if (!selectedPart || readOnly) return;
    if (key === '__primitive__') {
      commit(updatePart(design, selectedPart.id, { transistorRef: undefined }), 'Edit transistor');
      return;
    }
    const transistor = allTransistors(project).find((t) => `${t.id}@${t.revision}` === key);
    if (!transistor) return;
    commit(
      updatePart(design, selectedPart.id, {
        type: transistor.channel,
        transistorRef: refFromTransistor(transistor)
      }),
      'Use saved transistor'
    );
  };

  const handleSave = (payload: SaveCircuitPayload) => {
    if (readOnly) return;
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
      note: 'Circuit revision'
    });
    updateProject((current) => {
      const exists = current.circuits.some((c) => c.id === def.id);
      return {
        ...current,
        circuits: exists ? current.circuits.map((c) => (c.id === def.id ? def : c)) : [...current.circuits, def],
        workbench: {
          ...current.workbench,
          logic: { design: def, origin: 'personal', dirty: false }
        }
      };
    });
    setSaveOpen(false);
    setSelection(emptySelection());
    if (payload.verified) completeLab('logic');
    toast(
      payload.verified
        ? `Saved verified gate “${def.name}” · revision ${def.revision}`
        : `Saved draft “${def.name}” · revision ${def.revision}. Target tests are not all passing yet.`,
      payload.verified ? 'success' : 'warning'
    );
  };

  const toggleInput = (label: string) => {
    setInputValues((previous) => ({ ...previous, [label]: !(previous[label] ?? false) }));
  };

  const currentChoice = workbench.origin === 'draft' ? `draft:${design.id}` : choiceKey(design);
  const targetGate = design.targetGate;
  const truthVerified = !!targetGate && truthRows.length > 0 && truthRows.every((row) => row.pass === true);
  const dependencyUses = savedDef ? usedBy(project, savedDef.id) : [];
  const transistorCount = countTransistors(design);
  const selectedHasData = !!selectedPart || !!selectedWire;

  const center = (
    <div className="lab-pane logic-pane">
      <div className="logic-toolbar">
        <div className="design-select-group">
          <label className="toolbar-label" htmlFor="logic-design-select">Design</label>
          <select
            id="logic-design-select"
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
          <Badge tone={readOnly ? 'neutral' : workbench.origin === 'draft' ? 'amber' : repairTone(workbench.dirty)}>
            {readOnly ? 'Built-in reference' : workbench.origin === 'draft' ? 'Draft' : workbench.dirty ? 'Modified' : 'Saved'}
          </Badge>
          {savedDef && !readOnly && <span className="revision-chip">rev {savedDef.revision}</span>}
        </div>
        <div className="logic-actions">
          {readOnly ? (
            <button className="btn btn-primary" onClick={modifyCopy}>
              <Icon name="copy" size={15} /> Modify a copy
            </button>
          ) : (
            <button className="btn btn-primary" onClick={() => setSaveOpen(true)} disabled={!canSave}>
              <Icon name="save" size={15} /> Save circuit
            </button>
          )}
          <button className="btn btn-secondary" onClick={() => requestReplace({ kind: 'blank' })}>
            <Icon name="plus" size={15} /> New blank
          </button>
        </div>
      </div>

      <div className="logic-editbar">
        <div className="toolbar-group edit-actions">
          <button className="canvas-control-btn" onClick={undo} disabled={readOnly || past.length === 0} aria-label="Undo" title="Undo (Ctrl/Cmd+Z)">
            <Icon name="undo" size={15} />
          </button>
          <button className="canvas-control-btn" onClick={redo} disabled={readOnly || future.length === 0} aria-label="Redo" title="Redo (Shift+Ctrl/Cmd+Z)">
            <Icon name="redo" size={15} />
          </button>
          <span className="canvas-control-sep" />
          <button className="canvas-control-btn" onClick={duplicate} disabled={readOnly || !selectedHasData} aria-label="Duplicate selection" title="Duplicate selection (Ctrl/Cmd+D)">
            <Icon name="copy" size={15} />
          </button>
          <button className="canvas-control-btn danger-hover" onClick={removeSelection} disabled={readOnly || !selectedHasData} aria-label="Delete selection" title="Delete selection (Delete)">
            <Icon name="trash" size={15} />
          </button>
          {!readOnly && (workbench.dirty || workbench.origin === 'draft') && (
            <span className="unsaved-indicator"><span className="unsaved-dot" /> Unsaved edits</span>
          )}
        </div>
        <div className="io-bar" aria-label="Live inputs and observed outputs">
          <span className="io-group-label">Inputs</span>
          {design.pins.inputs.length === 0 ? (
            <span className="io-empty">none</span>
          ) : (
            design.pins.inputs.map((label) => {
              const value = currentInputs[label] ?? false;
              return (
                <button
                  key={label}
                  className={`io-toggle ${value ? 'is-high' : 'is-low'}`}
                  onClick={() => toggleInput(label)}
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
          {design.pins.outputs.length === 0 ? (
            <span className="io-empty">none</span>
          ) : (
            design.pins.outputs.map((label) => {
              const value = simulation.outputValues[label] ?? 'Z';
              return (
                <span key={label} className={`io-output ${stateClass(value)}`} aria-label={`Output ${label} is ${value}`}>
                  {label} <strong>{value}</strong>
                </span>
              );
            })
          )}
        </div>
      </div>

      <CircuitEditor
        design={design}
        pinStates={simulation.pinStates}
        readOnly={readOnly}
        palette={palette}
        selection={selection}
        onSelectionChange={setSelection}
        onChange={commit}
        chipLookup={(part) => findCircuit(project, part.refId, part.refRevision)}
        fitKey={fitKey}
      />

      <div className="logic-feedback">
        <div className="logic-feedback-left">
          {errors.length > 0 || diagnostics.length > 0 ? (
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
                Stable on this input · {transistorCount} transistor{transistorCount === 1 ? '' : 's'} · {design.wires.length} wire
                {design.wires.length === 1 ? '' : 's'}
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
      <InspectorSection title="Design">
        <div className="prop-grid">
          <Metric label="Name" value={design.name} />
          <Metric label="Revision" value={savedDef ? `rev ${savedDef.revision}` : workbench.origin === 'built-in' ? 'rev 1' : 'draft'} />
          <Metric label="Origin" value={readOnly ? 'Built-in' : workbench.origin === 'draft' ? 'New draft' : 'My Library'} />
          <Metric label="Status" value={savedDef?.verified ? 'Verified' : readOnly ? 'Reference' : 'Draft'} />
          <Metric label="Parts" value={design.parts.length} />
          <Metric label="Transistors" value={transistorCount} />
          <Metric label="Wires" value={design.wires.length} />
          <Metric label="Target gate" value={targetGate ?? 'none'} />
        </div>
        {targetGate && (
          <InfoNote tone={truthVerified ? 'good' : 'warn'}>
            <strong>Target {targetGate}:</strong> {truthVerified
              ? 'all observed rows match the expected truth table.'
              : 'some rows do not match. The target only sets expectations; the simulator still evaluates the actual wires.'}
          </InfoNote>
        )}
        <p className="help-text">
          {readOnly
            ? 'This is a read-only reference. Choose “Modify a copy” to edit its transistors, wires or pin names.'
            : 'The circuit function is always derived from connectivity. Naming a design XOR never forces its output.'}
        </p>
      </InspectorSection>

      <InspectorSection title="Selection">
        {!selectedHasData ? (
          <EmptyState icon={<Icon name="pointer" />} title="Nothing selected">
            Click a part or a wire. Drag a part to move it; its connected wires follow. Shift-drag empty canvas to box-select several
            parts.
          </EmptyState>
        ) : selectedPart ? (
          <div className="part-properties">
            <div className="prop-head">
              <span className="part-kind-badge">{selectedPart.type.replace('-', ' ')}</span>
              <span className="mono-value">{selectedPart.id.slice(0, 14)}</span>
            </div>
            <label className="field-label" htmlFor="part-label-input">Label</label>
            <input
              id="part-label-input"
              className="text-input"
              value={selectedPart.label}
              maxLength={40}
              disabled={readOnly}
              onChange={(event) => updateSelectedPart({ label: event.target.value })}
            />
            {(selectedPart.type === 'input' || selectedPart.type === 'output') && (
              <p className="help-text">
                Input and output labels become the design's named pins and truth-table columns. Keep them unique.
              </p>
            )}
            {selectedPart.type === 'switch' && (
              <label className="checkbox-line">
                <input
                  type="checkbox"
                  checked={!!selectedPart.closed}
                  disabled={readOnly}
                  onChange={(event) => updateSelectedPart({ closed: event.target.checked })}
                />
                Closed ideal switch
              </label>
            )}
            {selectedPart.type === 'resistor' && (
              <div className="form-row compact-row">
                <label className="field-label" htmlFor="resistor-value">Resistance (Ω)</label>
                <input
                  id="resistor-value"
                  className="text-input"
                  type="number"
                  min={1}
                  max={1000000}
                  value={selectedPart.resistance ?? 10000}
                  disabled={readOnly}
                  onChange={(event) => updateSelectedPart({ resistance: Math.max(1, Number(event.target.value) || 1) })}
                />
              </div>
            )}
            {(selectedPart.type === 'nmos' || selectedPart.type === 'pmos') && (
              <>
                <label className="field-label" htmlFor="selected-transistor-ref">Saved transistor reference</label>
                <select
                  id="selected-transistor-ref"
                  className="select-input"
                  value={selectedRef ? `${selectedRef.id}@${selectedRef.revision}` : '__primitive__'}
                  disabled={readOnly}
                  onChange={(event) => replaceSelectedTransistor(event.target.value)}
                >
                  <option value="__primitive__">Primitive switch (no saved reference)</option>
                  {allTransistors(project).map((transistor) => (
                    <option key={`${transistor.id}@${transistor.revision}`} value={`${transistor.id}@${transistor.revision}`}>
                      {transistor.name} · {transistor.channel.toUpperCase()} · rev {transistor.revision}
                    </option>
                  ))}
                </select>
                {selectedRef ? (
                  <p className="help-text">
                    Pinned to <strong>{selectedRef.name}</strong> revision {selectedRef.revision} ({selectedRef.origin}). Changing the
                    reference changes both the saved identity and the device type.
                  </p>
                ) : (
                  <p className="help-text">
                    This is a primitive switch. Choose a saved NMOS or PMOS to carry its geometry and material references into the
                    gate.
                  </p>
                )}
              </>
            )}
            {selectedPart.transistorRef && (
              <>
                <div className="ingredient-row">
                  <div>
                    <span className="eyebrow">Reference revision</span>
                    <strong>{selectedPart.transistorRef.name}</strong>
                    <small>
                      {selectedPart.transistorRef.id} · rev {selectedPart.transistorRef.revision} · {selectedPart.transistorRef.origin}
                    </small>
                  </div>
                  <Badge tone="blue">{selectedRef ? 'pinned' : 'primitive'}</Badge>
                </div>
                <div className="property-actions">
                  <button className="btn btn-secondary btn-small" onClick={openTransistorBench}>
                    <Icon name="inspect" size={14} /> Inspect transistor cross-section
                  </button>
                </div>
              </>
            )}
            {!readOnly && (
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
              {design.parts.find((part) => part.id === selectedWire.from.part)?.label ?? selectedWire.from.part}:{selectedWire.from.pin}
              {'  →  '}
              {design.parts.find((part) => part.id === selectedWire.to.part)?.label ?? selectedWire.to.part}:{selectedWire.to.pin}
            </p>
            <p className="help-text">
              Deleting this wire disconnects the two pins. Clicking Undo restores it exactly. A wire crossing without a junction dot
              never connects by itself.
            </p>
            {!readOnly && (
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
            Revisions are immutable. Public upgrades are opt-in for consumers of this circuit; a new revision never edits an old one.
          </p>
        </InspectorSection>
      )}

      {savedDef && (
        <InspectorSection title="Used by">
          {dependencyUses.length === 0 ? (
            <p className="help-text">No saved material, transistor, circuit or CPU slot references this revision yet.</p>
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

      <InspectorSection title="How to test a fault">
        <ol className="assumption-list ordered">
          <li>Select a wire and delete it, or delete the output.</li>
          <li>Toggle inputs. The output should float (Z) or change behaviour.</li>
          <li>Read the fault in Diagnostics and the expected versus observed truth table.</li>
          <li>Undo to restore the original net and its signal state.</li>
        </ol>
      </InspectorSection>
    </>
  );

  const testsPanel = (
    <>
      <InspectorSection
        title="Truth table"
        actions={targetGate ? <Badge tone={truthVerified ? 'mint' : 'coral'}>{targetGate}</Badge> : <Badge>observed</Badge>}
      >
        <TruthTable
          rows={truthRows}
          inputs={[...design.pins.inputs].sort()}
          outputs={[...design.pins.outputs].sort()}
          emptyText="Add at least one input and one output. Observed rows are generated from actual wire connectivity."
        />
        {!targetGate && (
          <p className="help-text">
            No target gate is selected, so only observed outputs are shown. Choose a target when saving to run expected-versus-observed
            checks.
          </p>
        )}
        {targetGate && (
          <p className="help-text">
            {truthRows.filter((row) => row.pass).length} of {truthRows.length} rows pass. Expected rows are computed from the target
            function; observed rows come from the transistor network.
          </p>
        )}
      </InspectorSection>

      <InspectorSection title="Electrical diagnostics">
        {diagnostics.length === 0 ? (
          <InfoNote tone="good">
            No floating nodes, conflicting drivers or supply-to-ground paths on the current input. The network settled in{' '}
            {simulation.stable ? 'a stable state' : 'an unstable state'}.
          </InfoNote>
        ) : (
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
        )}
      </InspectorSection>

      <InspectorSection title="Current input">
        <div className="io-table">
          {design.pins.inputs.map((label) => (
            <button
              key={label}
              className={`io-toggle ${currentInputs[label] ? 'is-high' : 'is-low'}`}
              onClick={() => toggleInput(label)}
              aria-pressed={currentInputs[label]}
            >
              {label} <strong>{currentInputs[label] ? '1' : '0'}</strong>
            </button>
          ))}
          {design.pins.inputs.length === 0 && <span className="io-empty">No inputs</span>}
        </div>
        <div className="io-table outputs">
          {design.pins.outputs.map((label) => {
            const value = simulation.outputValues[label] ?? 'Z';
            return (
              <span key={label} className={`io-output ${stateClass(value)}`}>
                {label} <strong>{value}</strong>
              </span>
            );
          })}
          {design.pins.outputs.length === 0 && <span className="io-empty">No outputs</span>}
        </div>
      </InspectorSection>

      <InspectorSection title="Test rule">
        <p className="help-text">
          Every row is evaluated twice: once by the selected target gate for expectation and once by the saved transistor graph for
          observation. Floating outputs, unknown conflicts and shorts are visible as Z or X.
        </p>
      </InspectorSection>
    </>
  );

  const energyPanel = (
    <>
      <InspectorSection title="Inverter energy experiment">
        <InverterEnergyExperiment />
      </InspectorSection>
      <InspectorSection title="This circuit">
        <div className="prop-grid">
          <Metric label="Transistor instances" value={transistorCount} hint="leaf ideal switches" />
          <Metric label="Relative area" value={`${transistorCount} units`} hint="1 unit per transistor" />
          <Metric label="Wires" value={design.wires.length} />
          <Metric label="Parts" value={design.parts.length} />
        </div>
        <p className="help-text">
          Area is reported in relative teaching units. Physical area and maximum frequency are not available from this abstract
          switch model, so they are not invented. Each physical transistor and wire is counted once from the flat netlist; nested
          definitions are not double-counted.
        </p>
      </InspectorSection>
      <InspectorSection title="Power versus energy">
        <div className="formula-box">
          <code>power = energy / time</code>
          <code>E_steady = P × duration</code>
          <code>E_CMOS(dynamic) = Σ C × V² × rising transitions</code>
          <code>P_avg = total energy / elapsed simulated time</code>
        </div>
        <p className="help-text">
          The side-by-side experiment keeps switching and leakage explicitly excluded so the ideal steady-state difference is clear.
          The CPU Labs add switching, leakage and component-level energy totals.
        </p>
      </InspectorSection>
      <InspectorSection title="Assumptions">
        <ul className="assumption-list">
          {design.assumptions.map((assumption) => (
            <li key={assumption}>{assumption}</li>
          ))}
        </ul>
      </InspectorSection>
    </>
  );

  const traceContent = (
    <div className="trace-table">
      {trace.length === 0 ? (
        <p className="trace-empty">Toggle an input to record the first signal state.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Inputs</th>
              <th>Observed outputs</th>
              <th>Faults</th>
            </tr>
          </thead>
          <tbody>
            {trace.slice().reverse().map((entry) => (
              <tr key={entry.n}>
                <td className="trace-index">{entry.n}</td>
                <td>{entry.inputs}</td>
                <td>{entry.outputs}</td>
                <td className={entry.faults > 0 ? 'trace-fault' : ''}>{entry.faults}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );

  return (
    <>
      <LabLayout
        lab="logic"
        center={center}
        properties={properties}
        tests={testsPanel}
        energy={energyPanel}
        trace={{ title: 'Signal trace', subtitle: `${trace.length} observed states · inputs to outputs`, content: traceContent }}
      />

      <SaveCircuitDialog
        open={saveOpen}
        design={design}
        lookup={lookup}
        onClose={() => setSaveOpen(false)}
        onSave={handleSave}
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
          Save the circuit first if you want to keep these edits. Switching now keeps the previous saved revision in the Library, but
          the unsaved changes in this workspace will be lost.
        </InfoNote>
      </Dialog>
    </>
  );
}

function repairTone(dirty: boolean): 'amber' | 'mint' {
  return dirty ? 'amber' : 'mint';
}
