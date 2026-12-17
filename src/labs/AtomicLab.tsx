import { useMemo } from 'react';
import { AtomDiagram } from '../components/AtomDiagram';
import { Badge, EmptyState, InfoNote, InspectorSection, LabLayout, Metric } from '../components/LabLayout';
import {
  MAX_ELECTRONS,
  MAX_NEUTRONS,
  MAX_PROTONS,
  atomFromDefinition,
  clampAtom,
  createPresetDraft,
  deriveAtom
} from '../model/atoms';
import type { AtomDef, AtomDraft } from '../model/types';
import { allVersions, saveRevision } from '../model/versioning';
import { useStore } from '../state/StoreContext';
import { Icon } from '../ui/Icon';

function AtomField({
  label,
  symbol,
  value,
  min,
  max,
  onChange,
  tone
}: {
  label: string;
  symbol: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  tone: 'proton' | 'neutron' | 'electron';
}) {
  return (
    <div className={`particle-field particle-${tone}`}>
      <div className="particle-symbol" aria-hidden="true">
        {symbol}
      </div>
      <div className="particle-main">
        <span className="particle-label">{label}</span>
        <div className="stepper">
          <button
            className="stepper-btn"
            onClick={() => onChange(Math.max(min, value - 1))}
            disabled={value <= min}
            aria-label={`Remove one ${label.toLowerCase()}`}
          >
            <Icon name="minus" size={14} />
          </button>
          <span className="stepper-value" aria-live="polite">
            {value}
          </span>
          <button
            className="stepper-btn"
            onClick={() => onChange(Math.min(max, value + 1))}
            disabled={value >= max}
            aria-label={`Add one ${label.toLowerCase()}`}
          >
            <Icon name="plus" size={14} />
          </button>
        </div>
        <span className="particle-range">
          {min}–{max}
        </span>
      </div>
    </div>
  );
}

function matchesSiliconNeutral(draft: AtomDraft): boolean {
  return draft.protons === 14 && draft.electrons === 14;
}

export function AtomicLab() {
  const { project, updateProject, completeLab, toast } = useStore();
  const draft = project.workbench.atom;
  const derived = useMemo(() => deriveAtom(draft.protons, draft.neutrons, draft.electrons), [draft]);
  const neutralSilicon = matchesSiliconNeutral(draft);
  const savedDef = draft.savedId ? project.atoms.find((a) => a.id === draft.savedId) : undefined;

  const cleanWithSaved =
    savedDef !== undefined &&
    draft.savedRevision === savedDef.revision &&
    savedDef.protons === draft.protons &&
    savedDef.neutrons === draft.neutrons &&
    savedDef.electrons === draft.electrons &&
    savedDef.name === draft.name;
  const dirty = !cleanWithSaved;
  const canSave = draft.name.trim().length > 0 && dirty;
  const nameIsMissing = draft.name.trim().length === 0;
  const canAddElectron = draft.electrons < MAX_ELECTRONS;

  const setDraft = (next: AtomDraft) => {
    updateProject((current) => ({
      ...current,
      workbench: { ...current.workbench, atom: clampAtom(next) }
    }));
  };

  const updateField = (patch: Partial<AtomDraft>) => {
    setDraft({ ...draft, ...patch });
  };

  const addElectron = () => {
    if (!canAddElectron) return;
    const nextElectrons = draft.electrons + 1;
    setDraft({ ...draft, electrons: nextElectrons });
    if (draft.protons === 14 && nextElectrons === 14) {
      toast('Charge is 0. Four valence electrons now complete the neutral silicon atom.', 'success');
    }
  };

  const removeElectron = () => {
    setDraft({ ...draft, electrons: Math.max(0, draft.electrons - 1) });
  };

  const applyPreset = (preset: 'silicon' | 'phosphorus' | 'boron') => {
    setDraft(createPresetDraft(preset));
  };

  const resetToIon = () => {
    setDraft({
      name: 'My silicon ion',
      protons: 14,
      neutrons: 14,
      electrons: 13
    });
  };

  const saveAtom = () => {
    if (!canSave) return;
    const existing = savedDef;
    const def: AtomDef = saveRevision(
      existing,
      {
        type: 'atom',
        protons: draft.protons,
        neutrons: draft.neutrons,
        electrons: draft.electrons
      },
      {
        name: draft.name.trim(),
        description: `${derived.element.name}-${derived.massNumber} with ${derived.shells.join('/')} electrons and net charge ${
          derived.charge > 0 ? '+' : ''
        }${derived.charge}. ${derived.neutral ? 'Neutral atom.' : 'Ion saved as a draft.'}`,
        verified: derived.neutral,
        id: existing?.id ?? draft.savedId,
        note: 'Atomic configuration'
      }
    );
    updateProject((current) => {
      const exists = current.atoms.some((a) => a.id === def.id);
      return {
        ...current,
        atoms: exists ? current.atoms.map((a) => (a.id === def.id ? def : a)) : [...current.atoms, def],
        workbench: {
          ...current.workbench,
          atom: { ...draft, name: def.name, savedId: def.id, savedRevision: def.revision }
        }
      };
    });
    if (derived.neutral) completeLab('atomic');
    toast(
      derived.neutral
        ? `Saved “${def.name}” · revision ${def.revision}`
        : `Saved ion draft “${def.name}” · revision ${def.revision}`,
      'success'
    );
  };

  const continueToMaterial = () => {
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
          ...current.workbench.material,
          sourceAtom: {
            id: savedDef?.id ?? 'builtin-atom-silicon',
            revision: savedDef?.revision ?? 1,
            name: savedDef?.name ?? 'Silicon-28',
            origin: savedDef ? 'personal' : 'built-in'
          }
        }
      }
    }));
  };

  const loadVersion = (revision: number) => {
    if (!savedDef) return;
    if (revision === savedDef.revision) {
      setDraft(atomFromDefinition(savedDef));
      return;
    }
    const version = allVersions(savedDef).find((v) => v.revision === revision);
    if (!version) return;
    const data = version.data as Partial<AtomDef>;
    if (typeof data.protons !== 'number' || typeof data.neutrons !== 'number' || typeof data.electrons !== 'number') return;
    setDraft({
      name: data.name ?? savedDef.name,
      protons: data.protons,
      neutrons: data.neutrons,
      electrons: data.electrons,
      savedId: savedDef.id,
      savedRevision: revision
    });
    toast(`Loaded ${savedDef.name} revision ${revision}. Saving again creates a new revision.`, 'info');
  };

  const saveSecondaryLabel = neutralSilicon ? 'Save new revision' : 'Save ion as draft';
  const showSave = neutralSilicon ? canSave : true;
  const activePreset =
    draft.protons === 14 && draft.electrons === 14 && draft.neutrons === 14
      ? 'silicon'
      : draft.protons === 15 && draft.electrons === 15 && draft.neutrons === 16
        ? 'phosphorus'
        : draft.protons === 5 && draft.electrons === 5 && draft.neutrons === 6
          ? 'boron'
          : null;

  const tests = [
    {
      name: 'Element identity comes from protons',
      pass: derived.element.symbol === 'Si' ? derived.element.name === 'Silicon' : true,
      detail: `${draft.protons} protons identify ${derived.element.name} (${derived.element.symbol}).`
    },
    {
      name: 'Net charge is zero',
      pass: derived.neutral,
      detail: `Net charge = protons − electrons = ${draft.protons} − ${draft.electrons} = ${derived.charge > 0 ? '+' : ''}${derived.charge}.`
    },
    {
      name: 'Neutral silicon has four valence electrons',
      pass: derived.shells.join('/') === '2/8/4',
      detail: `Electron shells: ${derived.shells.length > 0 ? derived.shells.join(' / ') : 'empty'}. Valence electrons: ${derived.valenceElectrons}.`
    },
    {
      name: 'Electrons follow the supported 2/8/8/2 capacity model',
      pass: draft.electrons >= 0 && draft.electrons <= MAX_ELECTRONS,
      detail: `Supported electron count 0–${MAX_ELECTRONS}. Each shell fills to 2, 8, 8, then 2.`
    }
  ];

  const center = (
    <div className="lab-pane atom-pane">
      <div className="pane-toolbar">
        <div className="toolbar-group">
          <span className="toolbar-label">Presets</span>
          <button
            className={`chip-btn ${activePreset === 'silicon' ? 'active' : ''}`}
            onClick={() => applyPreset('silicon')}
          >
            Silicon
          </button>
          <button
            className={`chip-btn ${activePreset === 'phosphorus' ? 'active' : ''}`}
            onClick={() => applyPreset('phosphorus')}
          >
            Phosphorus
          </button>
          <button
            className={`chip-btn ${activePreset === 'boron' ? 'active' : ''}`}
            onClick={() => applyPreset('boron')}
          >
            Boron
          </button>
          <button className="chip-btn subtle" onClick={resetToIon}>
            Reset to Si⁺
          </button>
        </div>
        <div className="toolbar-group toolbar-right">
          <span className="toolbar-status">
            <Icon name={neutralSilicon ? 'check' : 'activity'} size={14} />
            {neutralSilicon ? 'Goal complete' : derived.isIon ? `Ion · charge ${derived.charge > 0 ? '+' : ''}${derived.charge}` : 'Neutral atom'}
          </span>
        </div>
      </div>

      <div className="atom-workbench">
        <div className="atom-canvas-pane">
          <AtomDiagram draft={draft} />
          <div className="atom-legend">
            <span className="legend-item"><i className="legend-dot proton" /> Proton · positive</span>
            <span className="legend-item"><i className="legend-dot neutron" /> Neutron · neutral</span>
            <span className="legend-item"><i className="legend-dot electron" /> Core electron</span>
            <span className="legend-item"><i className="legend-dot valence" /> Valence electron</span>
            <span className="legend-item"><i className="legend-dot ghost" /> Empty valence slot</span>
          </div>
        </div>

        <div className="atom-side">
          <div className={`goal-card ${neutralSilicon ? 'goal-done' : ''}`}>
            <span className="eyebrow">{neutralSilicon ? 'Goal complete' : 'Current mission'}</span>
            <h2>Make a neutral silicon atom.</h2>
            <p>
              {neutralSilicon
                ? 'Your atom has 14 protons and 14 electrons. The shells read 2 / 8 / 4 and all four valence electrons are highlighted.'
                : draft.protons === 14 && draft.electrons === 13
                  ? 'Silicon has 14 protons. With 13 electrons it carries a +1 charge. One more electron in the outer shell makes it neutral.'
                  : 'Adjust protons, neutrons and electrons, or choose a preset. The element is fixed by the protons; electrons only change the charge.'}
            </p>
            {!neutralSilicon && draft.protons === 14 && draft.electrons === 13 ? (
              <button className="btn btn-primary btn-large add-electron" onClick={addElectron}>
                <Icon name="plus" size={18} /> Add electron
              </button>
            ) : neutralSilicon ? (
              <div className="goal-actions">
                {showSave ? (
                  <button className="btn btn-primary btn-large" onClick={saveAtom} disabled={!canSave}>
                    <Icon name="save" size={16} /> {savedDef ? (dirty ? 'Save new revision' : 'Saved in Library') : 'Save to Library'}
                  </button>
                ) : (
                  <button className="btn btn-primary btn-large" onClick={continueToMaterial}>
                    <Icon name="arrow-right" size={16} /> Continue to Semiconductor Lab
                  </button>
                )}
              </div>
            ) : (
              <div className="goal-actions">
                {derived.isIon && draft.protons === 14 && draft.electrons < 14 && (
                  <button className="btn btn-primary btn-large" onClick={addElectron}>
                    <Icon name="plus" size={18} /> Add electron
                  </button>
                )}
                <button className="btn btn-secondary" onClick={saveAtom} disabled={!canSave}>
                  <Icon name="save" size={15} /> {saveSecondaryLabel}
                </button>
              </div>
            )}
          </div>

          <div className="charge-card" aria-live="polite">
            <div className="charge-head">
              <span className="eyebrow">Charge</span>
              <span className={`charge-value ${derived.neutral ? 'neutral' : 'ion'}`}>
                {derived.charge > 0 ? '+' : ''}
                {derived.charge}
              </span>
            </div>
            <div className="charge-track" aria-hidden="true">
              <div className="charge-center" />
              <div
                className={`charge-fill ${derived.charge >= 0 ? 'positive' : 'negative'}`}
                style={{
                  width: `${Math.min(100, Math.abs(derived.charge) * 20)}%`,
                  left: derived.charge >= 0 ? '50%' : `${50 - Math.min(100, Math.abs(derived.charge) * 20)}%`
                }}
              />
            </div>
            <div className="charge-scale"><span>−</span><span>0</span><span>+</span></div>
            <p className="charge-note">
              <strong>{derived.ionLabel}</strong> · p⁺ {draft.protons} − e⁻ {draft.electrons} = {derived.charge}
            </p>
          </div>

          <div className="identity-card">
            <div className="identity-symbol">{derived.element.symbol}</div>
            <div>
              <div className="identity-name">{derived.element.name}</div>
              <div className="identity-meta">
                {derived.isotopeLabel} · mass {derived.massNumber} · {derived.shells.join(' / ') || '0'} electrons
              </div>
            </div>
          </div>

          <div className="name-save-row">
            <label className="field-label" htmlFor="atom-name">Name in Library</label>
            <div className="input-row">
              <input
                id="atom-name"
                className="text-input"
                value={draft.name}
                maxLength={80}
                onChange={(event) => updateField({ name: event.target.value })}
                placeholder="Name your atom or isotope"
                aria-invalid={nameIsMissing}
              />
              {savedDef && cleanWithSaved && <Badge tone="mint">Verified · rev {savedDef.revision}</Badge>}
            </div>
            {nameIsMissing && <p className="field-error">A name is required to save to the Library.</p>}
          </div>

          {derived.isIon && draft.protons === 14 && draft.electrons === 13 && (
            <InfoNote tone="warn">
              Adding an electron changes the charge from +1 to 0. It does not change the element: the 14 protons still make it silicon.
            </InfoNote>
          )}
        </div>
      </div>

      <div className="particle-strip" aria-label="Adjust particles individually">
        <AtomField
          label="Protons"
          symbol="p⁺"
          value={draft.protons}
          min={1}
          max={MAX_PROTONS}
          onChange={(value) => updateField({ protons: value })}
          tone="proton"
        />
        <AtomField
          label="Neutrons"
          symbol="n⁰"
          value={draft.neutrons}
          min={0}
          max={MAX_NEUTRONS}
          onChange={(value) => updateField({ neutrons: value })}
          tone="neutron"
        />
        <AtomField
          label="Electrons"
          symbol="e⁻"
          value={draft.electrons}
          min={0}
          max={MAX_ELECTRONS}
          onChange={(value) => updateField({ electrons: value })}
          tone="electron"
        />
        <div className="particle-strip-actions">
          <button className="btn btn-secondary btn-small" onClick={removeElectron} disabled={draft.electrons <= 0}>
            <Icon name="minus" size={14} /> Remove electron
          </button>
          <button className="btn btn-secondary btn-small" onClick={() => updateField({ electrons: draft.protons })} disabled={draft.electrons === draft.protons}>
            Neutralize
          </button>
        </div>
      </div>
      <p className="model-footnote">
        Simplified shell model supports 1–20 protons, 0–30 neutrons and 0–20 electrons using shell capacities 2 / 8 / 8 / 2.
        It is a teaching diagram, not a full quantum shell model.
      </p>
    </div>
  );

  const properties = (
    <>
      <InspectorSection title="Atom">
        <div className="prop-grid">
          <Metric label="Element" value={`${derived.element.name} (${derived.element.symbol})`} />
          <Metric label="Mass number" value={derived.massNumber} />
          <Metric label="Net charge" value={`${derived.charge > 0 ? '+' : ''}${derived.charge}`} />
          <Metric label="Valence electrons" value={derived.valenceElectrons} />
        </div>
        <div className="shell-pills" aria-label="Electron shell distribution">
          {derived.shells.length === 0 ? (
            <Badge>No electrons</Badge>
          ) : (
            derived.shells.map((count, index) => (
              <span key={index} className={`shell-pill ${index === derived.shells.length - 1 ? 'valence' : ''}`}>
                <small>shell {index + 1}</small>
                <strong>{count}</strong>
              </span>
            ))
          )}
        </div>
      </InspectorSection>

      <InspectorSection title="Current draft">
        <div className="kv-list">
          <div><span>Protons</span><strong>{draft.protons}</strong></div>
          <div><span>Neutrons</span><strong>{draft.neutrons}</strong></div>
          <div><span>Electrons</span><strong>{draft.electrons}</strong></div>
          <div><span>Saved revision</span><strong>{savedDef ? `rev ${savedDef.revision}` : 'not saved'}</strong></div>
        </div>
      </InspectorSection>

      {savedDef && (
        <InspectorSection title="Version history">
          <div className="version-list">
            {allVersions(savedDef)
              .slice()
              .reverse()
              .map((version) => {
                const data = version.data as Partial<AtomDef>;
                const active = draft.savedRevision === version.revision;
                return (
                  <button
                    key={version.revision}
                    className={`version-row ${active ? 'active' : ''}`}
                    onClick={() => loadVersion(version.revision)}
                  >
                    <span>
                      <strong>rev {version.revision}</strong>
                      <small>{new Date(version.savedAt).toLocaleString()}</small>
                    </span>
                    <span className="version-meta">
                      {data.protons ?? '?'}p · {data.neutrons ?? '?'}n · {data.electrons ?? '?'}e
                    </span>
                  </button>
                );
              })}
          </div>
          <p className="help-text">
            Each revision is immutable. Loading a previous revision does not overwrite it; saving creates a new revision.
          </p>
        </InspectorSection>
      )}

      <InspectorSection title="Why the element does not change">
        <p className="help-text">
          The number of protons is the atomic number. Silicon always has 14 protons. Changing electrons changes only the net
          charge, so Si⁺ and Si⁻ are still silicon.
        </p>
      </InspectorSection>

      <InspectorSection title="Supported teaching model">
        <ul className="assumption-list">
          <li>Protons 1–20; element names use the periodic table up to calcium.</li>
          <li>Neutrons 0–30; mass number = protons + neutrons.</li>
          <li>Electrons 0–20, filled in order with capacities 2, 8, 8, 2.</li>
          <li>Valence electrons are the electrons in the highest occupied shell.</li>
          <li>Empty valence slots are drawn faintly to show how many electrons are missing from a positive ion.</li>
        </ul>
      </InspectorSection>

      <InspectorSection title="Library">
        {project.atoms.length === 0 ? (
          <EmptyState title="No saved atoms yet" icon={<Icon name="atom" />}>
            Add an electron to neutralise silicon, name it above, then save it. Saved atoms become the ingredient of materials and
            transistors.
          </EmptyState>
        ) : (
          <div className="library-mini-list">
            {project.atoms.map((atom) => (
              <button
                key={atom.id}
                className="library-mini-row"
                onClick={() => setDraft(atomFromDefinition(atom))}
              >
                <span className="mini-orb">{atom.protons}</span>
                <span>
                  <strong>{atom.name}</strong>
                  <small>
                    rev {atom.revision} · {atom.protons}p / {atom.neutrons}n / {atom.electrons}e {atom.verified ? '· verified' : '· draft'}
                  </small>
                </span>
              </button>
            ))}
          </div>
        )}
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
                <p>{test.detail}</p>
              </div>
            </div>
          ))}
        </div>
      </InspectorSection>
      <InspectorSection title="Goal">
        <InfoNote tone={neutralSilicon ? 'good' : 'warn'}>
          {neutralSilicon
            ? 'Neutral silicon is complete: 14 protons, 14 electrons, shells 2 / 8 / 4 and four highlighted valence electrons.'
            : derived.charge > 0
              ? `The atom is a ${derived.ionLabel}. You need ${draft.protons - draft.electrons} more electron${draft.protons - draft.electrons === 1 ? '' : 's'} for neutrality.`
              : `The atom is neutral, but this is ${derived.element.name}, not silicon. Use the Silicon preset to continue the mission.`}
        </InfoNote>
      </InspectorSection>
      <InspectorSection title="Shell arithmetic">
        <div className="formula-box">
          <code>charge = protons − electrons</code>
          <code>mass number = protons + neutrons</code>
          <code>electron shells = fill(2, 8, 8, 2)</code>
          <code>valence = electrons in last non-empty shell</code>
        </div>
      </InspectorSection>
    </>
  );

  const energyPanel = (
    <>
      <InspectorSection title="Energy not assigned">
        <EmptyState icon={<Icon name="bolt" />} title="No watts for an isolated atom">
          Energy accounting starts when charge moves through a device or a circuit. An isolated atom has no operating voltage,
          current or switching activity, so this Lab reports no power or energy estimate.
        </EmptyState>
      </InspectorSection>
      <InspectorSection title="What the atom does carry">
        <div className="kv-list">
          <div><span>Charge</span><strong>{derived.charge > 0 ? '+' : ''}{derived.charge} e</strong></div>
          <div><span>Electrons</span><strong>{draft.electrons}</strong></div>
          <div><span>Valence shell</span><strong>{derived.valenceElectrons} electrons</strong></div>
        </div>
        <p className="help-text">
          In the Semiconductor Lab these valence electrons become shared bonds. In a crystal, only the weakly bound carriers
          respond to an electric field.
        </p>
      </InspectorSection>
    </>
  );

  return (
    <LabLayout
      lab="atomic"
      center={center}
      properties={properties}
      tests={testsPanel}
      energy={energyPanel}
    />
  );
}
