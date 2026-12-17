import { useEffect, useMemo, useState } from 'react';
import type { CircuitDesign, GateKind, TruthRow } from '../model/types';
import { containsSequential, type CircuitLookup } from '../model/logic';
import { truthRowsForDesign } from '../model/truth';
import { Dialog } from '../ui/Dialog';
import { InfoNote } from './LabLayout';
import { TruthTable } from './TruthTable';

export interface SaveCircuitPayload {
  name: string;
  description: string;
  targetGate?: GateKind;
  tests: TruthRow[];
  verified: boolean;
}

const GATE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'No target gate (save as a draft)' },
  { value: 'NOT', label: 'NOT · one input' },
  { value: 'NAND', label: 'NAND · two inputs' },
  { value: 'NOR', label: 'NOR · two inputs' },
  { value: 'AND', label: 'AND · two inputs' },
  { value: 'OR', label: 'OR · two inputs' },
  { value: 'XOR', label: 'XOR · two inputs' },
  { value: 'XNOR', label: 'XNOR · two inputs' }
];

export function SaveCircuitDialog({
  open,
  design,
  lookup,
  onClose,
  onSave,
  verifyCombinational = false
}: {
  open: boolean;
  design: CircuitDesign;
  lookup: CircuitLookup;
  onClose: () => void;
  onSave: (payload: SaveCircuitPayload) => void;
  verifyCombinational?: boolean;
}) {
  const [name, setName] = useState(design.name);
  const [description, setDescription] = useState(design.description);
  const [target, setTarget] = useState<string>(design.targetGate ?? '');

  useEffect(() => {
    if (!open) return;
    setName(design.name);
    setDescription(design.description);
    setTarget(design.targetGate ?? '');
  }, [open, design.id, design.revision, design.name, design.description, design.targetGate]);

  const testDesign = useMemo<CircuitDesign>(
    () => ({ ...design, targetGate: target ? (target as GateKind) : undefined }),
    [design, target]
  );
  const rows = useMemo(() => truthRowsForDesign(testDesign, lookup), [testDesign, lookup]);
  const requiredInputs = target === 'NOT' ? 1 : target ? 2 : undefined;
  const inputCountOk = requiredInputs === undefined || design.pins.inputs.length === requiredInputs;
  const passCount = rows.filter((row) => row.pass === true).length;
  const allPass = rows.length > 0 && rows.every((row) => row.pass === true);
  const combinational = !containsSequential(design, lookup);
  const uniqueLabels =
    new Set(design.pins.inputs).size === design.pins.inputs.length &&
    new Set(design.pins.outputs).size === design.pins.outputs.length &&
    design.pins.inputs.every((label) => label.trim().length > 0) &&
    design.pins.outputs.every((label) => label.trim().length > 0);
  const allOutputsKnown =
    rows.length > 0 &&
    rows.every((row) => design.pins.outputs.every((label) => row.outputs[label] === '0' || row.outputs[label] === '1'));
  const structuralVerified =
    verifyCombinational &&
    target === '' &&
    combinational &&
    uniqueLabels &&
    design.pins.inputs.length > 0 &&
    design.pins.outputs.length > 0 &&
    allOutputsKnown;
  const verified =
    target !== ''
      ? inputCountOk && uniqueLabels && allPass
      : verifyCombinational
        ? structuralVerified
        : false;
  const nameOk = name.trim().length > 0;

  return (
    <Dialog
      open={open}
      title="Save circuit to Library"
      subtitle="Name the design and choose what it should be tested against. The target never determines the circuit function."
      onClose={onClose}
      size="lg"
      footer={
        <>
          <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button
            className={`btn ${verified ? 'btn-primary' : 'btn-secondary'}`}
            disabled={!nameOk}
            onClick={() =>
              onSave({
                name: name.trim(),
                description:
                  description.trim() ||
                  `${target ? `${target} target` : 'Custom CMOS circuit'} · ${design.parts.length} parts, ${design.wires.length} wires.`,
                targetGate: target ? (target as GateKind) : undefined,
                tests: rows,
                verified
              })
            }
          >
            {verified ? 'Save verified version' : 'Save draft'}
          </button>
        </>
      }
    >
      <div className="save-circuit-form">
        <div className="form-row">
          <label className="field-label" htmlFor="save-circuit-name">Name</label>
          <input
            id="save-circuit-name"
            className="text-input"
            value={name}
            maxLength={80}
            onChange={(event) => setName(event.target.value)}
            placeholder="Name this circuit"
          />
        </div>
        <div className="form-row">
          <label className="field-label" htmlFor="save-circuit-target">Target gate for expected tests</label>
          <select
            id="save-circuit-target"
            className="select-input"
            value={target}
            onChange={(event) => setTarget(event.target.value)}
          >
            {GATE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </div>
        <div className="form-row">
          <label className="field-label" htmlFor="save-circuit-description">Description</label>
          <textarea
            id="save-circuit-description"
            className="text-area"
            value={description}
            rows={2}
            maxLength={500}
            onChange={(event) => setDescription(event.target.value)}
          />
        </div>

        <InfoNote tone={verified ? 'good' : target ? 'warn' : 'neutral'}>
          {target === '' ? (
            verifyCombinational ? (
              combinational ? (
                !uniqueLabels || design.pins.inputs.length === 0 || design.pins.outputs.length === 0 ? (
                  'A reusable combinational component needs uniquely named inputs and outputs.'
                ) : !allOutputsKnown ? (
                  'At least one input combination produces X or Z. Fix floating or conflicting outputs before saving a verified component.'
                ) : (
                  `All ${rows.length} input combinations produce known outputs. With no target gate selected, this revision can be saved as verified.`
                )
              ) : (
                'This design contains clocked storage, so its function depends on a clock history. Select a target gate to run expectation tests, or save it as a draft.'
              )
            ) : (
              'No target is selected. The circuit can be saved as a draft with its observed truth table.'
            )
          ) : !inputCountOk ? (
            `A ${target} expectation needs exactly ${requiredInputs} input${requiredInputs === 1 ? '' : 's'}, but this design exposes ${design.pins.inputs.length}. Add or remove input pins first.`
          ) : allPass ? (
            `All ${passCount} of ${rows.length} input combinations match ${target}. Saving creates a verified revision.`
          ) : (
            `${rows.length - passCount} of ${rows.length} combinations do not match ${target}. It can still be saved as a draft.`
          )}
        </InfoNote>

        <div className="save-circuit-preview">
          <div className="inspector-section-head">
            <h3>Observed versus expected</h3>
            <span className="mono-value">{rows.length} rows</span>
          </div>
          <TruthTable
            rows={rows}
            inputs={[...design.pins.inputs].sort()}
            outputs={[...design.pins.outputs].sort()}
            limit={8}
            emptyText="Add at least one input and one output, then the truth table appears here."
          />
        </div>
        <p className="help-text">
          Saving is versioned: the current revision stays in history and a new immutable revision is created. Designs that reference
          this circuit keep their exact revision until you opt in to an upgrade.
        </p>
      </div>
    </Dialog>
  );
}
