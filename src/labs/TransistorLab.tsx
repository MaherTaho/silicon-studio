import { useMemo, useState } from 'react';
import { Badge, EmptyState, InfoNote, InspectorSection, LabLayout, Metric } from '../components/LabLayout';
import { MosfetDiagram } from '../components/MosfetDiagram';
import { allMaterials, findMaterial, refFromMaterial } from '../model/catalog';
import {
  TRANSISTOR_ASSUMPTIONS,
  evaluateTransistor,
  expectedMaterials,
  runTransistorTestSuite,
  transistorAssumptionsFor
} from '../model/transistor';
import { estimateTransistorEnergy } from '../model/energy';
import type {
  ArtifactRef,
  MaterialDef,
  MaterialKind,
  TransistorDef,
  TransistorDraft
} from '../model/types';
import { formatSI } from '../model/util';
import { allVersions, saveRevision } from '../model/versioning';
import { useStore } from '../state/StoreContext';
import { Icon } from '../ui/Icon';

function materialKey(ref: ArtifactRef): string {
  return `${ref.id}@${ref.revision}`;
}

function voltageClamp(value: number): number {
  return Math.max(0, Math.min(5, value));
}

function ToggleRow({
  label,
  hint,
  checked,
  onChange,
  disabled
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className="toggle-row">
      <div>
        <span className="toggle-label">{label}</span>
        {hint && <span className="toggle-hint">{hint}</span>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        className={`switch ${checked ? 'on' : ''}`}
        onClick={() => onChange(!checked)}
        disabled={disabled}
      >
        <span className="switch-thumb" />
      </button>
    </div>
  );
}

function testPresetDraft(
  draft: TransistorDraft,
  preset: 'below' | 'above' | 'equal',
  effectiveThreshold: number
): Pick<TransistorDraft, 'gateV' | 'sourceV' | 'drainV'> {
  const vth = Math.max(0.05, effectiveThreshold);
  if (draft.channel === 'nmos') {
    if (preset === 'below') return { gateV: 0, sourceV: 0, drainV: 3.3 };
    if (preset === 'above') return { gateV: voltageClamp(vth + 0.5), sourceV: 0, drainV: 3.3 };
    return { gateV: voltageClamp(vth + 0.5), sourceV: 0, drainV: 0 };
  }
  if (preset === 'below') return { gateV: 3.3, sourceV: 3.3, drainV: 0 };
  if (preset === 'above') return { gateV: voltageClamp(3.3 - (vth + 0.5)), sourceV: 3.3, drainV: 0 };
  return { gateV: voltageClamp(3.3 - (vth + 0.5)), sourceV: 3.3, drainV: 3.3 };
}

function defaultVoltages(channel: 'nmos' | 'pmos'): Pick<TransistorDraft, 'gateV' | 'sourceV' | 'drainV'> {
  return channel === 'nmos' ? { gateV: 0, sourceV: 0, drainV: 3.3 } : { gateV: 3.3, sourceV: 3.3, drainV: 0 };
}

function defaultName(channel: 'nmos' | 'pmos'): string {
  return channel === 'nmos' ? 'My NMOS' : 'My PMOS';
}

export function TransistorLab() {
  const { project, updateProject, toast, navigate } = useStore();
  const draft = project.workbench.transistor;
  const [energyDuration, setEnergyDuration] = useState(10);
  const materials = useMemo(() => allMaterials(project), [project]);
  const bodyMaterial = findMaterial(project, draft.bodyMaterial);
  const sourceMaterial = findMaterial(project, draft.sourceMaterial);
  const drainMaterial = findMaterial(project, draft.drainMaterial);
  const bodyKind = bodyMaterial?.materialKind;
  const sourceKind = sourceMaterial?.materialKind;
  const drainKind = drainMaterial?.materialKind;
  const doping = {
    bodyConcentration: bodyMaterial?.concentration,
    sourceConcentration: sourceMaterial?.concentration,
    drainConcentration: drainMaterial?.concentration
  };
  const evaluation = evaluateTransistor(draft, bodyKind, sourceKind, drainKind, doping);
  const bodyDoping = bodyMaterial?.concentration;
  const sourceDoping = sourceMaterial?.concentration;
  const drainDoping = drainMaterial?.concentration;
  const suite = useMemo(
    () =>
      runTransistorTestSuite(draft, bodyKind, sourceKind, drainKind, {
        bodyConcentration: bodyDoping,
        sourceConcentration: sourceDoping,
        drainConcentration: drainDoping
      }),
    [draft, bodyKind, sourceKind, drainKind, bodyDoping, sourceDoping, drainDoping]
  );
  const savedDef = draft.savedId ? project.transistors.find((t) => t.id === draft.savedId) : undefined;
  const expected = expectedMaterials(draft.channel);
  const cleanWithSaved =
    !!savedDef &&
    draft.savedRevision === savedDef.revision &&
    savedDef.name === draft.name &&
    savedDef.channel === draft.channel &&
    savedDef.bodyMaterial.id === draft.bodyMaterial.id &&
    savedDef.bodyMaterial.revision === draft.bodyMaterial.revision &&
    savedDef.sourceMaterial.id === draft.sourceMaterial.id &&
    savedDef.sourceMaterial.revision === draft.sourceMaterial.revision &&
    savedDef.drainMaterial.id === draft.drainMaterial.id &&
    savedDef.drainMaterial.revision === draft.drainMaterial.revision &&
    savedDef.insulated === draft.insulated &&
    savedDef.bodyTied === draft.bodyTied &&
    savedDef.bodyTerminal === draft.bodyTerminal &&
    savedDef.gateConnected === draft.gateConnected &&
    savedDef.sourceConnected === draft.sourceConnected &&
    savedDef.drainConnected === draft.drainConnected &&
    savedDef.widthMicrons === draft.widthMicrons &&
    savedDef.lengthMicrons === draft.lengthMicrons &&
    savedDef.thresholdVolts === draft.thresholdVolts;
  const dirty = !cleanWithSaved;
  const allTestsPass = suite.every((t) => t.pass);
  const verified = evaluation.valid && allTestsPass;
  const canSave = draft.name.trim().length > 0 && dirty;

  const energy = estimateTransistorEnergy(
    evaluation,
    3.3,
    energyDuration,
    Math.abs(draft.drainV - draft.sourceV),
    evaluation.currentMa
  );

  const setDraft = (patch: Partial<TransistorDraft>) => {
    updateProject((current) => ({
      ...current,
      workbench: {
        ...current.workbench,
        transistor: { ...current.workbench.transistor, ...patch }
      }
    }));
  };

  const setVoltage = (key: 'gateV' | 'sourceV' | 'drainV', value: number) => {
    setDraft({ [key]: voltageClamp(value) } as Partial<TransistorDraft>);
  };

  const setMaterial = (slot: 'bodyMaterial' | 'sourceMaterial' | 'drainMaterial', key: string) => {
    const material = materials.find((m) => materialKey(refFromMaterial(m)) === key);
    if (!material) return;
    setDraft({ [slot]: refFromMaterial(material) } as Partial<TransistorDraft>);
  };

  const changeChannel = (channel: 'nmos' | 'pmos') => {
    const isDefaultName = draft.name === 'My NMOS' || draft.name === 'My PMOS' || draft.name.trim() === '';
    const savedChannel = savedDef?.channel;
    const keepSavedLink = savedChannel === channel;
    setDraft({
      channel,
      name: isDefaultName ? defaultName(channel) : draft.name,
      ...(keepSavedLink ? {} : { savedId: undefined, savedRevision: undefined })
    });
  };

  const useCompatibleMaterials = () => {
    const pick = (kind: MaterialKind): MaterialDef | undefined => {
      const candidates = materials.filter((m) => m.materialKind === kind && m.verified);
      return (
        candidates.find((m) => !m.id.startsWith('builtin-')) ??
        candidates.find((m) => m.id.startsWith('builtin-'))
      );
    };
    const body = pick(expected.body);
    const source = pick(expected.source);
    const drain = pick(expected.drain);
    if (!body || !source || !drain) return;
    setDraft({
      bodyMaterial: refFromMaterial(body),
      sourceMaterial: refFromMaterial(source),
      drainMaterial: refFromMaterial(drain)
    });
  };

  const applyPreset = (preset: 'below' | 'above' | 'equal') => {
    setDraft(testPresetDraft(draft, preset, evaluation.thresholdVolts));
  };

  const saveTransistor = () => {
    if (!canSave) return;
    const existing = savedDef && savedDef.channel === draft.channel ? savedDef : undefined;
    const def: TransistorDef = saveRevision(
      existing,
      {
        type: 'transistor',
        channel: draft.channel,
        bodyMaterial: { ...draft.bodyMaterial },
        sourceMaterial: { ...draft.sourceMaterial },
        drainMaterial: { ...draft.drainMaterial },
        insulated: draft.insulated,
        bodyTied: draft.bodyTied,
        bodyTerminal: draft.bodyTerminal,
        gateConnected: draft.gateConnected,
        sourceConnected: draft.sourceConnected,
        drainConnected: draft.drainConnected,
        widthMicrons: draft.widthMicrons,
        lengthMicrons: draft.lengthMicrons,
        thresholdVolts: draft.thresholdVolts,
        tests: suite,
        assumptions: transistorAssumptionsFor(draft)
      },
      {
        name: draft.name.trim(),
        description: `${draft.channel === 'nmos' ? 'NMOS' : 'PMOS'} with W ${draft.widthMicrons} µm, L ${draft.lengthMicrons} µm, |Vth| ${draft.thresholdVolts.toFixed(2)} V. ${
          verified ? 'Model checks pass.' : 'Saved as a draft with unresolved diagnostics.'
        }`,
        verified,
        id: existing?.id ?? (savedDef?.channel === draft.channel ? draft.savedId : undefined),
        note: 'Transistor assembly'
      }
    );
    updateProject((current) => {
      const exists = current.transistors.some((t) => t.id === def.id);
      const transistors = exists
        ? current.transistors.map((t) => (t.id === def.id ? def : t))
        : [...current.transistors, def];
      const hasBoth = new Set(transistors.filter((t) => t.verified).map((t) => t.channel)).size === 2;
      return {
        ...current,
        transistors,
        progress: hasBoth
          ? { ...current.progress, completed: current.progress.completed.includes('transistor') ? current.progress.completed : [...current.progress.completed, 'transistor'] }
          : current.progress,
        workbench: {
          ...current.workbench,
          transistor: { ...draft, name: def.name, savedId: def.id, savedRevision: def.revision }
        }
      };
    });
    toast(
      verified
        ? `Saved ${def.channel.toUpperCase()} “${def.name}” · revision ${def.revision}`
        : `Saved draft “${def.name}” · revision ${def.revision}. Fix the highlighted issues before using it in a gate.`,
      verified ? 'success' : 'warning'
    );
  };

  const continueToLogic = () => {
    navigate('logic');
    toast('Your saved transistors are now available in the Logic Gates Lab palette.', 'info');
  };

  const openMaterialBench = (material: MaterialDef) => {
    updateProject((current) => ({
      ...current,
      openLab: 'semiconductor',
      progress: {
        ...current.progress,
        visited: current.progress.visited.includes('semiconductor')
          ? current.progress.visited
          : [...current.progress.visited, 'semiconductor']
      },
      workbench: {
        ...current.workbench,
        material: {
          name: material.name,
          sourceAtom: { ...material.sourceAtom },
          dopant: material.dopant,
          concentration: material.concentration,
          field: 0,
          fieldDirection: 'right',
          crystalSize: 4,
          savedId: material.id.startsWith('builtin-') ? undefined : material.id,
          savedRevision: material.id.startsWith('builtin-') ? undefined : material.revision
        }
      }
    }));
    toast(`Opened ${material.name} · rev ${material.revision} in the Semiconductor Lab.`, 'info');
  };

  const loadSavedTransistor = (def: TransistorDef) => {
    const voltages = defaultVoltages(def.channel);
    setDraft({
      name: def.name,
      channel: def.channel,
      bodyMaterial: { ...def.bodyMaterial },
      sourceMaterial: { ...def.sourceMaterial },
      drainMaterial: { ...def.drainMaterial },
      insulated: def.insulated,
      bodyTied: def.bodyTied,
      bodyTerminal: def.bodyTerminal,
      gateConnected: def.gateConnected,
      sourceConnected: def.sourceConnected,
      drainConnected: def.drainConnected,
      widthMicrons: def.widthMicrons,
      lengthMicrons: def.lengthMicrons,
      thresholdVolts: def.thresholdVolts,
      ...voltages,
      savedId: def.id,
      savedRevision: def.revision
    });
  };

  const loadVersion = (revision: number) => {
    if (!savedDef) return;
    if (revision === savedDef.revision) {
      loadSavedTransistor(savedDef);
      return;
    }
    const version = allVersions(savedDef).find((v) => v.revision === revision);
    if (!version) return;
    const data = version.data as Partial<TransistorDef>;
    if (!data.channel || !data.bodyMaterial || !data.sourceMaterial || !data.drainMaterial) return;
    const voltages = defaultVoltages(data.channel);
    setDraft({
      name: data.name ?? savedDef.name,
      channel: data.channel,
      bodyMaterial: data.bodyMaterial,
      sourceMaterial: data.sourceMaterial,
      drainMaterial: data.drainMaterial,
      insulated: data.insulated ?? true,
      bodyTied: data.bodyTied ?? true,
      bodyTerminal: data.bodyTerminal ?? 'source',
      gateConnected: data.gateConnected ?? true,
      sourceConnected: data.sourceConnected ?? true,
      drainConnected: data.drainConnected ?? true,
      widthMicrons: data.widthMicrons ?? 5,
      lengthMicrons: data.lengthMicrons ?? 1,
      thresholdVolts: data.thresholdVolts ?? 0.7,
      ...voltages,
      savedId: savedDef.id,
      savedRevision: revision
    });
    toast(`Loaded transistor revision ${revision}. Saving again creates a new revision.`, 'info');
  };

  const channelState = evaluation.valid ? (evaluation.channel ? 'ON' : 'OFF') : 'INVALID';
  const channelClass = evaluation.valid ? (evaluation.channel ? 'on' : 'off') : 'invalid';
  const vth = evaluation.thresholdVolts;
  const thresholdComparison = draft.channel === 'nmos' ? evaluation.vgs : evaluation.vsg;
  const sourceLabel = draft.channel === 'nmos' ? 'VGS' : 'VSG';
  const requiredLabel = draft.channel === 'nmos' ? 'VGS > Vth' : 'VSG > |Vth|';
  const hasBothPersonal =
    project.transistors.some((t) => t.verified && t.channel === 'nmos') &&
    project.transistors.some((t) => t.verified && t.channel === 'pmos');

  const testBench = (
    <div className="testbench-card">
      <div className="testbench-head">
        <div>
          <span className="eyebrow">Test bench</span>
          <strong>Gate, source and drain voltages</strong>
        </div>
        <span className={`channel-state ${channelClass}`}>
          <span className="channel-dot" /> {channelState}
        </span>
      </div>
      <div className="voltage-grid">
        {(
          [
            ['gateV', 'Gate', 'G'],
            ['sourceV', 'Source', 'S'],
            ['drainV', 'Drain', 'D']
          ] as const
        ).map(([key, label, short]) => (
          <label key={key} className="voltage-field">
            <span className="voltage-head">
              <span><strong>{label}</strong> <small>{short}</small></span>
              <span className="mono-value">{draft[key].toFixed(2)} V</span>
            </span>
            <input
              type="range"
              min={0}
              max={5}
              step={0.05}
              value={draft[key]}
              onChange={(event) => setVoltage(key, Number(event.target.value))}
              className="range-input voltage-range"
              aria-label={`${label} voltage in volts`}
            />
          </label>
        ))}
      </div>
      <div className="bench-output">
        <div className="bench-cell">
          <span>{sourceLabel}</span>
          <strong>{thresholdComparison.toFixed(2)} V</strong>
        </div>
        <div className="bench-cell">
          <span>Effective |Vth|</span>
          <strong>{vth.toFixed(2)} V</strong>
        </div>
        <div className="bench-cell">
          <span>Vov</span>
          <strong>{evaluation.valid ? `${evaluation.vov.toFixed(2)} V` : '—'}</strong>
        </div>
        <div className="bench-cell">
          <span>Channel</span>
          <strong className={evaluation.channel ? 'good' : ''}>{evaluation.channel ? 'formed' : 'none'}</strong>
        </div>
        <div className="bench-cell">
          <span>Current</span>
          <strong>
            {evaluation.channel
              ? evaluation.currentDirection === 'none (VDS = 0)'
                ? '0 mA · VDS = 0'
                : `${evaluation.currentMa.toFixed(2)} mA · ${evaluation.currentDirection}`
              : '≈ 0 mA'}
          </strong>
        </div>
        <div className="bench-cell">
          <span>Ron</span>
          <strong>{evaluation.ronOhms ? `${evaluation.ronOhms.toFixed(0)} Ω` : '—'}</strong>
        </div>
      </div>
      <div className="preset-row">
        <span className="toolbar-label">Quick tests</span>
        <button className="chip-btn" onClick={() => applyPreset('below')}>Below threshold</button>
        <button className="chip-btn" onClick={() => applyPreset('above')}>Above threshold</button>
        <button className="chip-btn" onClick={() => applyPreset('equal')}>Equal S/D</button>
      </div>
      <div className="bench-status-row">
        <InfoNote tone={evaluation.valid ? (evaluation.channel ? 'good' : 'neutral') : 'bad'}>
          <strong>{evaluation.valid ? (evaluation.channel ? 'Channel ON.' : 'Channel OFF.') : 'Assembly invalid.'}</strong>{' '}
          {evaluation.summary}
        </InfoNote>
        <div className="bench-formula">
          <code>{requiredLabel}</code>
          <code>Ron = 4 kΩ · (L/W) / Vov</code>
        </div>
      </div>
    </div>
  );

  const center = (
    <div className="lab-pane transistor-pane">
      <div className="pane-toolbar">
        <div className="toolbar-group">
          <span className="toolbar-label">Device</span>
          <div className="segmented">
            <button
              className={`segmented-btn ${draft.channel === 'nmos' ? 'active' : ''}`}
              onClick={() => changeChannel('nmos')}
            >
              NMOS
            </button>
            <button
              className={`segmented-btn ${draft.channel === 'pmos' ? 'active' : ''}`}
              onClick={() => changeChannel('pmos')}
            >
              PMOS
            </button>
          </div>
          <button className="chip-btn" onClick={useCompatibleMaterials}>
            <Icon name="transistor" size={13} /> Use compatible materials
          </button>
        </div>
        <div className="toolbar-group toolbar-right">
          <span className="toolbar-status">
            <Icon name={evaluation.valid ? (evaluation.channel ? 'bolt' : 'activity') : 'warning'} size={14} />
            {evaluation.valid ? `${draft.channel.toUpperCase()} · channel ${channelState}` : `${draft.channel.toUpperCase()} · assembly needs attention`}
          </span>
        </div>
      </div>

      <div className="transistor-workbench">
        <div className="transistor-left">
          <div className="mosfet-canvas">
            <MosfetDiagram
              draft={draft}
              evaluation={evaluation}
              bodyKind={bodyKind}
              sourceKind={sourceKind}
              drainKind={drainKind}
            />
            <div className="mosfet-legend">
              <span className="legend-item"><i className="legend-dot body-p" /> P-type body</span>
              <span className="legend-item"><i className="legend-dot body-n" /> N-type body</span>
              <span className="legend-item"><i className="legend-dot region-n" /> N+ region</span>
              <span className="legend-item"><i className="legend-dot region-p" /> P+ region</span>
              <span className="legend-item"><i className="legend-dot oxide" /> Insulating oxide</span>
              <span className="legend-item"><i className="legend-dot channel" /> Inversion channel</span>
            </div>
          </div>
          {evaluation.diagnostics.length > 0 && (
            <div className="diagnostic-list">
              {evaluation.diagnostics.map((diag) => (
                <InfoNote key={`${diag.code}-${diag.message}`} tone={diag.severity === 'error' ? 'bad' : 'warn'}>
                  <strong>{diag.severity === 'error' ? 'Error' : 'Warning'}:</strong> {diag.message}
                </InfoNote>
              ))}
            </div>
          )}
          {testBench}
        </div>

        <aside className="transistor-side">
          <div className={`goal-card transistor-goal ${verified ? 'goal-done' : ''}`}>
            <span className="eyebrow">{verified ? 'Valid device' : 'Transistor assembly'}</span>
            <h2>Build a voltage-controlled switch.</h2>
            <p>
              {draft.channel === 'nmos'
                ? 'An NMOS needs a P-type body and N+ source and drain. A positive gate-to-source voltage above threshold attracts electrons into a channel.'
                : 'A PMOS needs an N-type body and P+ source and drain. A source-to-gate voltage above the threshold magnitude attracts holes into a channel.'}
            </p>
            <div className="goal-actions">
              {!cleanWithSaved ? (
                <button className="btn btn-primary btn-large" onClick={saveTransistor} disabled={!canSave}>
                  <Icon name="save" size={16} />
                  {verified ? (savedDef?.channel === draft.channel ? 'Save new revision' : 'Save to Library') : 'Save draft'}
                </button>
              ) : (
                <button className="btn btn-primary btn-large" onClick={continueToLogic}>
                  <Icon name="arrow-right" size={16} /> Continue to Logic Gates Lab
                </button>
              )}
            </div>
          </div>

          <div className="control-card assembly-card">
            <span className="eyebrow">Assembly</span>
            <div className="material-slot-list">
              <label className="material-slot">
                <span>Body</span>
                <select
                  className="select-input"
                  value={materialKey(draft.bodyMaterial)}
                  onChange={(event) => setMaterial('bodyMaterial', event.target.value)}
                  aria-label="Body material"
                >
                  {materials.map((m) => (
                    <option key={materialKey(refFromMaterial(m))} value={materialKey(refFromMaterial(m))}>
                      {m.name} · {m.materialKind} · rev {m.revision}
                    </option>
                  ))}
                </select>
              </label>
              <label className="material-slot">
                <span>Source</span>
                <select
                  className="select-input"
                  value={materialKey(draft.sourceMaterial)}
                  onChange={(event) => setMaterial('sourceMaterial', event.target.value)}
                  aria-label="Source material"
                >
                  {materials.map((m) => (
                    <option key={materialKey(refFromMaterial(m))} value={materialKey(refFromMaterial(m))}>
                      {m.name} · {m.materialKind} · rev {m.revision}
                    </option>
                  ))}
                </select>
              </label>
              <label className="material-slot">
                <span>Drain</span>
                <select
                  className="select-input"
                  value={materialKey(draft.drainMaterial)}
                  onChange={(event) => setMaterial('drainMaterial', event.target.value)}
                  aria-label="Drain material"
                >
                  {materials.map((m) => (
                    <option key={materialKey(refFromMaterial(m))} value={materialKey(refFromMaterial(m))}>
                      {m.name} · {m.materialKind} · rev {m.revision}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="assembly-checks">
              <div className="compat-line">
                Required: {expected.body} body · {expected.source} source/drain
                <Badge tone={evaluation.typeValid ? 'mint' : 'coral'}>{evaluation.typeValid ? 'compatible' : 'mismatch'}</Badge>
              </div>
              <ToggleRow
                label="Gate insulator"
                hint="Thin oxide separates gate from body"
                checked={draft.insulated}
                onChange={(value) => setDraft({ insulated: value })}
              />
              <ToggleRow
                label="Body tied to source"
                hint="Required by the simplified threshold model"
                checked={draft.bodyTied && draft.bodyTerminal === 'source'}
                onChange={(value) => setDraft({ bodyTied: value, bodyTerminal: value ? 'source' : 'none' })}
              />
            </div>
            <div className="contacts-block">
              <span className="eyebrow">Connected terminals</span>
              <div className="contact-toggles" role="group" aria-label="Connected terminals">
                {(
                  [
                    ['gateConnected', 'G', 'Gate'],
                    ['sourceConnected', 'S', 'Source'],
                    ['drainConnected', 'D', 'Drain']
                  ] as const
                ).map(([key, short, label]) => (
                  <button
                    key={key}
                    className={`contact-toggle ${draft[key] ? 'on' : ''}`}
                    onClick={() => setDraft({ [key]: !draft[key] } as Partial<TransistorDraft>)}
                    aria-pressed={draft[key]}
                    aria-label={`${label} terminal connected`}
                  >
                    <span className="contact-dot" /> {short} {draft[key] ? 'connected' : 'open'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="control-card geometry-card">
            <span className="eyebrow">Geometry and model</span>
            <label className="geometry-field">
              <span className="voltage-head"><span>Width W</span><span className="mono-value">{draft.widthMicrons.toFixed(1)} µm</span></span>
              <input
                type="range"
                min={1}
                max={20}
                step={0.5}
                value={draft.widthMicrons}
                onChange={(event) => setDraft({ widthMicrons: Number(event.target.value) })}
                className="range-input"
                aria-label="Transistor width in micrometres"
              />
            </label>
            <label className="geometry-field">
              <span className="voltage-head"><span>Length L</span><span className="mono-value">{draft.lengthMicrons.toFixed(2)} µm</span></span>
              <input
                type="range"
                min={0.2}
                max={5}
                step={0.1}
                value={draft.lengthMicrons}
                onChange={(event) => setDraft({ lengthMicrons: Number(event.target.value) })}
                className="range-input"
                aria-label="Transistor length in micrometres"
              />
            </label>
            <label className="geometry-field">
              <span className="voltage-head"><span>|Threshold| Vth</span><span className="mono-value">{draft.thresholdVolts.toFixed(2)} V</span></span>
              <input
                type="range"
                min={0.3}
                max={2}
                step={0.05}
                value={draft.thresholdVolts}
                onChange={(event) => setDraft({ thresholdVolts: Number(event.target.value) })}
                className="range-input"
                aria-label="Threshold voltage magnitude"
              />
            </label>
            <div className="geometry-readout">
              <span>W/L <strong>{(draft.widthMicrons / draft.lengthMicrons).toFixed(2)}</strong></span>
              <span>Gate area <strong>{(draft.widthMicrons * draft.lengthMicrons).toFixed(2)} µm²</strong></span>
              <span>Gate C <strong>{evaluation.gateCapFf.toFixed(1)} fF</strong></span>
            </div>
            <p className="control-help">
              Larger W/L raises current and lowers Ron. A longer channel raises Ron and gate capacitance. Raising Vth requires a larger
              gate drive.
            </p>
          </div>

          <div className="name-save-row">
            <label className="field-label" htmlFor="transistor-name">Transistor name</label>
            <div className="input-row">
              <input
                id="transistor-name"
                className="text-input"
                value={draft.name}
                maxLength={80}
                onChange={(event) => setDraft({ name: event.target.value })}
                placeholder="Name this transistor"
              />
              {savedDef && cleanWithSaved && <Badge tone={savedDef.verified ? 'mint' : 'amber'}>rev {savedDef.revision}</Badge>}
            </div>
            {draft.name.trim().length === 0 && <p className="field-error">A transistor name is required.</p>}
          </div>

          <InfoNote tone={verified ? 'good' : 'warn'}>
            {verified
              ? 'This device passes threshold polarity, insulation, body-tie and equal-source/drain checks.'
              : 'Fix the diagnostics above before saving a verified transistor. Drafts are still stored and clearly marked.'}
          </InfoNote>
        </aside>
      </div>
    </div>
  );

  const properties = (
    <>
      <InspectorSection title="Device">
        <div className="prop-grid">
          <Metric label="Channel" value={draft.channel.toUpperCase()} />
          <Metric label="Status" value={evaluation.valid ? (evaluation.channel ? 'ON' : 'OFF') : 'Invalid'} />
          <Metric label="W / L" value={`${draft.widthMicrons.toFixed(1)} / ${draft.lengthMicrons.toFixed(2)} µm`} />
          <Metric label="Profile |Vth|" value={`${draft.thresholdVolts.toFixed(2)} V`} />
          <Metric label="Effective |Vth|" value={`${evaluation.thresholdVolts.toFixed(2)} V`} />
        </div>
      </InspectorSection>
      <InspectorSection title="Material references">
        <div className="kv-list">
          <div><span>Body</span><strong>{draft.bodyMaterial.name} · rev {draft.bodyMaterial.revision}</strong></div>
          <div><span>Source</span><strong>{draft.sourceMaterial.name} · rev {draft.sourceMaterial.revision}</strong></div>
          <div><span>Drain</span><strong>{draft.drainMaterial.name} · rev {draft.drainMaterial.revision}</strong></div>
          <div><span>Body tie</span><strong>{evaluation.bodyTieValid ? 'body → source' : 'floating'}</strong></div>
          <div><span>Insulator</span><strong>{draft.insulated ? 'present' : 'missing'}</strong></div>
        </div>
        <div className="property-actions">
          {bodyMaterial && (
            <button className="btn btn-ghost btn-small" onClick={() => openMaterialBench(bodyMaterial)}>
              <Icon name="crystal" size={13} /> Open body material
            </button>
          )}
          {sourceMaterial && (
            <button className="btn btn-ghost btn-small" onClick={() => openMaterialBench(sourceMaterial)}>
              <Icon name="crystal" size={13} /> Open source material
            </button>
          )}
          {drainMaterial && (
            <button className="btn btn-ghost btn-small" onClick={() => openMaterialBench(drainMaterial)}>
              <Icon name="crystal" size={13} /> Open drain material
            </button>
          )}
        </div>
        <p className="help-text">
          NMOS expects a P-type body with N+ source/drain. PMOS expects an N-type body with P+ source/drain. Material concentration also
          scales threshold, series resistance and leakage in the teaching model. References are pinned to exact material revisions.
        </p>
      </InspectorSection>
      <InspectorSection title="Saved device history">
        {savedDef ? (
          <>
            <div className="version-list">
              {allVersions(savedDef)
                .slice()
                .reverse()
                .map((version) => {
                  const active = draft.savedRevision === version.revision;
                  return (
                    <button key={version.revision} className={`version-row ${active ? 'active' : ''}`} onClick={() => loadVersion(version.revision)}>
                      <span>
                        <strong>rev {version.revision}</strong>
                        <small>{new Date(version.savedAt).toLocaleString()}</small>
                      </span>
                      <span className="version-meta">{savedDef.channel} · {savedDef.verified ? 'verified' : 'draft'}</span>
                    </button>
                  );
                })}
            </div>
            <p className="help-text">Loading an older revision and saving creates a new immutable revision.</p>
          </>
        ) : (
          <EmptyState title="Not saved yet" icon={<Icon name="transistor" />}>
            Save the assembly to reuse it as a gate part. Verified devices are offered in the Logic Gates Lab palette.
          </EmptyState>
        )}
        {project.transistors.length > 0 && (
          <div className="library-mini-list" style={{ marginTop: 8 }}>
            {project.transistors.map((t) => (
              <button key={t.id} className="library-mini-row" onClick={() => loadSavedTransistor(t)}>
                <span className={`mini-orb channel-orb ${t.channel}`}>{t.channel === 'nmos' ? 'N' : 'P'}</span>
                <span>
                  <strong>{t.name}</strong>
                  <small>rev {t.revision} · W {t.widthMicrons} / L {t.lengthMicrons} · {t.verified ? 'verified' : 'draft'}</small>
                </span>
              </button>
            ))}
          </div>
        )}
      </InspectorSection>
      <InspectorSection title="Model assumptions">
        <ul className="assumption-list">
          {TRANSISTOR_ASSUMPTIONS.map((assumption) => (
            <li key={assumption}>{assumption}</li>
          ))}
        </ul>
      </InspectorSection>
      <InspectorSection title="Progress">
        <InfoNote tone={hasBothPersonal ? 'good' : 'neutral'}>
          Verified personal devices: {project.transistors.filter((t) => t.verified && t.channel === 'nmos').length} NMOS and{' '}
          {project.transistors.filter((t) => t.verified && t.channel === 'pmos').length} PMOS. Save one of each type to complete this
          Lab's construction goal.
        </InfoNote>
      </InspectorSection>
    </>
  );

  const testsPanel = (
    <>
      <InspectorSection title="Automated checks">
        <div className="test-list">
          {suite.map((test) => (
            <div key={test.name} className={`test-row ${test.pass ? 'pass' : 'fail'}`}>
              <span className="test-mark"><Icon name={test.pass ? 'check' : 'close'} size={14} /></span>
              <div>
                <strong>{test.name}</strong>
                <p>{test.summary}</p>
              </div>
            </div>
          ))}
        </div>
      </InspectorSection>
      {evaluation.diagnostics.length > 0 && (
        <InspectorSection title="Diagnostics">
          <div className="test-list">
            {evaluation.diagnostics.map((diag) => (
              <div key={diag.message} className={`test-row ${diag.severity === 'error' ? 'fail' : 'warn'}`}>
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
      <InspectorSection title="Threshold polarity">
        <div className="formula-box">
          <code>NMOS: turns ON when VGS &gt; +Vth</code>
          <code>PMOS: turns ON when VSG &gt; |Vth|</code>
          <code>Vov = drive − |Vth|</code>
          <code>channel ON with VDS = 0 ⇒ net current = 0</code>
        </div>
      </InspectorSection>
      <InspectorSection title="Current bench">
        <InfoNote tone={evaluation.valid ? 'good' : 'bad'}>
          {draft.channel.toUpperCase()} at G {draft.gateV.toFixed(2)} V, S {draft.sourceV.toFixed(2)} V, D {draft.drainV.toFixed(2)} V.
          {' '}
          {evaluation.summary}
        </InfoNote>
      </InspectorSection>
    </>
  );

  const energyPanel = (
    <>
      <InspectorSection title="Device energy model">
        <div className="energy-duration-row">
          <label htmlFor="transistor-energy-duration">Estimate over</label>
          <select
            id="transistor-energy-duration"
            className="select-input duration-select"
            value={energyDuration}
            onChange={(event) => setEnergyDuration(Number(event.target.value))}
          >
            <option value={1}>1 second</option>
            <option value={10}>10 seconds</option>
            <option value={60}>60 seconds</option>
          </select>
        </div>
        <div className="prop-grid">
          <Metric label="Gate capacitance" value={`${energy.gateCapFf.toFixed(2)} fF`} />
          <Metric label="One switch" value={formatSI(energy.switchingEnergyJ, 'J')} hint="C × V²" />
          <Metric label="Leakage power" value={formatSI(evaluation.leakageNa * 1e-9 * 3.3, 'W')} hint="V × I_leak" />
          <Metric label="Conduction power" value={formatSI(evaluation.currentMa * 1e-3 * Math.abs(draft.drainV - draft.sourceV), 'W')} hint="|VDS| × ID" />
          <Metric label="Total energy" value={formatSI(energy.totalEnergyJ, 'J')} />
          <Metric label="Average power" value={formatSI(energy.averagePowerW, 'W')} />
        </div>
        <p className="help-text">
          One low-to-high gate transition is included, plus leakage and steady channel conduction for{' '}
          {energyDuration} s at a 3.3 V teaching supply. For an equal S/D bench the conduction term is zero even while the channel is ON.
        </p>
      </InspectorSection>
      <InspectorSection title="Device parameters">
        <div className="kv-list">
          <div><span>Profile |Vth|</span><strong>{draft.thresholdVolts.toFixed(2)} V</strong></div>
          <div><span>Effective |Vth|</span><strong>{evaluation.thresholdVolts.toFixed(2)} V</strong></div>
          <div><span>Body doping factor</span><strong>× {evaluation.dopingFactors.thresholdScale.toFixed(3)}</strong></div>
          <div><span>Source/drain series factor</span><strong>× {evaluation.dopingFactors.seriesResistanceScale.toFixed(3)}</strong></div>
          <div><span>Leakage doping factor</span><strong>× {evaluation.dopingFactors.leakageScale.toFixed(3)}</strong></div>
          <div><span>On-resistance</span><strong>{evaluation.ronOhms ? `${evaluation.ronOhms.toFixed(0)} Ω` : 'not conducting'}</strong></div>
          <div><span>Leakage current</span><strong>{evaluation.leakageNa.toFixed(2)} nA</strong></div>
          <div><span>W / L</span><strong>{(draft.widthMicrons / draft.lengthMicrons).toFixed(2)}</strong></div>
          <div><span>Gate area</span><strong>{(draft.widthMicrons * draft.lengthMicrons).toFixed(2)} µm²</strong></div>
        </div>
        <p className="help-text">
          Width and length change gate capacitance and Ron. Profile threshold sets the required gate drive; body doping shifts the
          effective threshold. Source/drain doping changes the series-resistance and leakage factors. Gate capacitance stays geometric.
        </p>
      </InspectorSection>
      <InspectorSection title="Formula">
        <div className="formula-box">
          <code>Cgate = 2.3 fF/µm² × W × L</code>
          <code>Vth_eff = profile |Vth| × body_doping_factor</code>
          <code>Ron = 4 kΩ × (L / W) / Vov × sd_series_factor</code>
          <code>I_leak = 2 nA × (W / L) × sd_leakage_factor</code>
          <code>E_switch = Cgate × V²</code>
          <code>E_leak = V × I_leak × duration</code>
          <code>P_cond = |VDS| × ID</code>
        </div>
      </InspectorSection>
      <InspectorSection title="Assumptions">
        <ul className="assumption-list">
          {energy.assumptions.map((assumption) => (
            <li key={assumption}>{assumption}</li>
          ))}
        </ul>
        <p className="help-text">
          These are illustrative teaching parameters, not a process-node characterisation or a measured silicon device.
        </p>
      </InspectorSection>
    </>
  );

  return (
    <LabLayout
      lab="transistor"
      center={center}
      properties={properties}
      tests={testsPanel}
      energy={energyPanel}
    />
  );
}
