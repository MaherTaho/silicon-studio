import { useMemo, useState } from 'react';
import { Badge, EmptyState, InfoNote, InspectorSection, LabLayout, Metric } from '../components/LabLayout';
import { AtomDiagram } from '../components/AtomDiagram';
import { LatticeDiagram, LatticeLegend } from '../components/LatticeDiagram';
import { deriveAtom } from '../model/atoms';
import {
  allAtoms,
  findAtomRevision,
  refFromAtom
} from '../model/catalog';
import {
  carrierCountLabel,
  carrierForKind,
  classifyMaterial,
  dopantName,
  heavyDopingText,
  materialDescription,
  materialKindLabel,
  materialShortLabel
} from '../model/materials';
import { HEAVY_DOPING_THRESHOLD } from '../model/constants';
import type { ArtifactRef, AtomDef, MaterialDef, MaterialDraft, MaterialKind } from '../model/types';
import { allVersions, saveRevision } from '../model/versioning';
import { useStore } from '../state/StoreContext';
import { Dialog } from '../ui/Dialog';
import { Icon } from '../ui/Icon';

const PROFILE_NAMES: Record<MaterialKind, string> = {
  pure: 'Pure silicon crystal',
  n: 'N-type silicon',
  'n-plus': 'N+ silicon',
  p: 'P-type silicon',
  'p-plus': 'P+ silicon'
};

const PROFILE_SUMMARY: Record<MaterialKind, string> = {
  pure: 'Four covalent bonds per silicon atom; no intentional carriers.',
  n: 'Phosphorus adds a mobile donor electron. Electrons are the majority carriers.',
  'n-plus': 'Heavy phosphorus doping supplies many donor electrons and lowers resistivity.',
  p: 'Boron leaves an incomplete bond, a mobile hole. Holes are the majority carriers.',
  'p-plus': 'Heavy boron doping supplies many holes and lowers resistivity.'
};

function sourceRefKey(ref: ArtifactRef): string {
  return `${ref.id}@${ref.revision}`;
}

function isNeutralSilicon(atom: Pick<AtomDef, 'protons' | 'neutrons' | 'electrons'>): boolean {
  const d = deriveAtom(atom.protons, atom.neutrons, atom.electrons);
  return d.element.symbol === 'Si' && d.neutral;
}

function defaultProfileName(current: string): boolean {
  return Object.values(PROFILE_NAMES).includes(current) || current.trim().length === 0;
}

export function SemiconductorLab() {
  const { project, updateProject, completeLab, toast, navigate } = useStore();
  const draft = project.workbench.material;
  const [sourceOpen, setSourceOpen] = useState(false);
  const sourceAtom = findAtomRevision(project, draft.sourceAtom);
  const kind = classifyMaterial(draft.dopant, draft.concentration);
  const derivedSource = sourceAtom ? deriveAtom(sourceAtom.protons, sourceAtom.neutrons, sourceAtom.electrons) : undefined;
  const sourceValid = !!sourceAtom && isNeutralSilicon(sourceAtom);
  const sourceMaterialChoices = useMemo(() => {
    const atoms = allAtoms(project).filter(isNeutralSilicon);
    const choices = [...atoms];
    if (sourceAtom && !choices.some((a) => a.id === sourceAtom.id && a.revision === sourceAtom.revision)) {
      choices.unshift(sourceAtom);
    }
    choices.sort((a, b) => {
      const aBuilt = a.id.startsWith('builtin-') ? 1 : 0;
      const bBuilt = b.id.startsWith('builtin-') ? 1 : 0;
      if (aBuilt !== bBuilt) return aBuilt - bBuilt;
      return b.revision - a.revision;
    });
    return choices;
  }, [project, sourceAtom]);
  const savedDef = draft.savedId ? project.materials.find((m) => m.id === draft.savedId) : undefined;
  const cleanWithSaved =
    !!savedDef &&
    draft.savedRevision === savedDef.revision &&
    savedDef.name === draft.name &&
    savedDef.materialKind === kind &&
    savedDef.sourceAtom.id === draft.sourceAtom.id &&
    savedDef.sourceAtom.revision === draft.sourceAtom.revision &&
    savedDef.dopant === draft.dopant &&
    savedDef.concentration === draft.concentration;
  const dirty = !cleanWithSaved;
  const canSave = sourceValid && draft.name.trim().length > 0 && dirty;
  const carrier = carrierForKind(kind);
  const description = materialDescription(draft);
  const fieldActive = draft.field > 0 && kind !== 'pure';

  const setDraft = (patch: Partial<MaterialDraft>) => {
    updateProject((current) => ({
      ...current,
      workbench: { ...current.workbench, material: { ...current.workbench.material, ...patch } }
    }));
  };

  const setProfile = (profile: MaterialKind) => {
    const concentration =
      profile === 'pure' ? 0 : profile === 'n' || profile === 'p' ? 30 : 80;
    const dopant: MaterialDraft['dopant'] =
      profile === 'pure' ? 'none' : profile === 'n' || profile === 'n-plus' ? 'phosphorus' : 'boron';
    setDraft({
      dopant,
      concentration,
      name: defaultProfileName(draft.name) ? PROFILE_NAMES[profile] : draft.name
    });
  };

  const setDopant = (dopant: MaterialDraft['dopant']) => {
    if (dopant === 'none') {
      setProfile('pure');
      return;
    }
    const nextKind = classifyMaterial(dopant, draft.concentration > 0 ? draft.concentration : 30);
    setDraft({
      dopant,
      concentration: draft.concentration > 0 ? draft.concentration : 30,
      name: defaultProfileName(draft.name) ? PROFILE_NAMES[nextKind] : draft.name
    });
    if (draft.field === 0) setDraft({ field: 35 });
  };

  const setConcentration = (value: number) => {
    const nextKind = classifyMaterial(draft.dopant, value);
    setDraft({
      concentration: value,
      name: defaultProfileName(draft.name) ? PROFILE_NAMES[nextKind] : draft.name
    });
  };

  const selectSource = (key: string) => {
    const atom = sourceMaterialChoices.find((a) => sourceRefKey(refFromAtom(a)) === key);
    if (!atom) return;
    setDraft({ sourceAtom: refFromAtom(atom) });
  };

  const saveMaterial = () => {
    if (!canSave) return;
    const existing = savedDef;
    const def: MaterialDef = saveRevision(
      existing,
      {
        type: 'material',
        materialKind: kind,
        sourceAtom: { ...draft.sourceAtom },
        dopant: draft.dopant,
        concentration: draft.concentration
      },
      {
        name: draft.name.trim(),
        description: `${PROFILE_SUMMARY[kind]} References ${draft.sourceAtom.name} rev ${draft.sourceAtom.revision}. ${carrierCountLabel(draft.concentration)}.`,
        verified: sourceValid,
        id: existing?.id ?? draft.savedId,
        note: 'Material profile'
      }
    );
    updateProject((current) => {
      const exists = current.materials.some((m) => m.id === def.id);
      return {
        ...current,
        materials: exists ? current.materials.map((m) => (m.id === def.id ? def : m)) : [...current.materials, def],
        workbench: {
          ...current.workbench,
          material: { ...draft, name: def.name, savedId: def.id, savedRevision: def.revision }
        }
      };
    });
    completeLab('semiconductor');
    toast(`Saved ${materialShortLabel(kind)} profile “${def.name}” · revision ${def.revision}`, 'success');
  };

  const continueToTransistor = () => {
    navigate('transistor');
    toast('Material profile is ready. Choose it in the Transistor Lab material slots.', 'info');
  };

  const loadVersion = (revision: number) => {
    if (!savedDef) return;
    if (revision === savedDef.revision) {
      setDraft({
        name: savedDef.name,
        sourceAtom: { ...savedDef.sourceAtom },
        dopant: savedDef.dopant,
        concentration: savedDef.concentration,
        savedId: savedDef.id,
        savedRevision: savedDef.revision
      });
      return;
    }
    const version = allVersions(savedDef).find((v) => v.revision === revision);
    if (!version) return;
    const data = version.data as Partial<MaterialDef>;
    if (!data.sourceAtom || !data.dopant || typeof data.concentration !== 'number') return;
    setDraft({
      name: data.name ?? savedDef.name,
      sourceAtom: data.sourceAtom,
      dopant: data.dopant,
      concentration: data.concentration,
      savedId: savedDef.id,
      savedRevision: revision
    });
    toast(`Loaded material revision ${revision}. Saving again creates a new revision.`, 'info');
  };

  const viewSource = () => {
    if (!sourceAtom) return;
    setSourceOpen(true);
  };

  const sourceIsPersonal = !draft.sourceAtom.id.startsWith('builtin-');
  const fieldControlDisabled = kind === 'pure';

  const tests = [
    {
      name: 'Ingredient is neutral silicon',
      pass: sourceValid,
      detail: sourceAtom
        ? `${sourceAtom.name} rev ${sourceAtom.revision}: ${sourceAtom.protons} protons, ${sourceAtom.electrons} electrons. ${
            sourceValid ? 'The element is silicon and the net charge is zero.' : 'A material needs neutral silicon as its source.'
          }`
        : 'The referenced source atom revision was not found.'
    },
    {
      name: 'Dopant classification follows concentration',
      pass:
        kind ===
        (draft.dopant === 'none'
          ? 'pure'
          : draft.dopant === 'phosphorus'
            ? draft.concentration >= HEAVY_DOPING_THRESHOLD
              ? 'n-plus'
              : 'n'
            : draft.concentration >= HEAVY_DOPING_THRESHOLD
              ? 'p-plus'
              : 'p'),
      detail: `Current profile: ${materialKindLabel(kind)} (${draft.concentration}% substituted sites). N+/P+ begins at ${HEAVY_DOPING_THRESHOLD}%.`
    },
    {
      name: 'Majority carrier matches dopant',
      pass:
        (draft.dopant === 'none' && carrier.majority === 'none') ||
        (draft.dopant === 'phosphorus' && carrier.majority === 'electrons') ||
        (draft.dopant === 'boron' && carrier.majority === 'holes'),
      detail: carrier.label
    },
    {
      name: 'Dopant sites create a donor electron or a hole',
      pass: draft.dopant !== 'none' ? draft.concentration > 0 : true,
      detail:
        draft.dopant === 'phosphorus'
          ? 'Each phosphorus site contributes an extra valence electron beyond the four bonds.'
          : draft.dopant === 'boron'
            ? 'Each boron site leaves one bond short of a second electron; that missing state is a hole.'
            : 'Pure silicon has no intentional donor or acceptor sites.'
    },
    {
      name: 'Conventional current is opposite electron motion',
      pass: true,
      detail:
        'By convention current points in the direction positive charge would move. Electrons are negative, so electron motion points opposite the conventional current.'
    }
  ];

  const topBar = (
    <div className="pane-toolbar material-toolbar">
      <div className="source-select-wrap">
        <label className="toolbar-label" htmlFor="source-atom-select">Silicon source</label>
        <select
          id="source-atom-select"
          className="select-input source-select"
          value={sourceAtom ? sourceRefKey(refFromAtom(sourceAtom)) : ''}
          onChange={(event) => selectSource(event.target.value)}
        >
          {sourceMaterialChoices.map((atom) => (
            <option key={`${atom.id}-${atom.revision}`} value={sourceRefKey(refFromAtom(atom))}>
              {atom.name} · rev {atom.revision} · {atom.id.startsWith('builtin-') ? 'built-in' : 'my Library'}
            </option>
          ))}
        </select>
      </div>
      <div className="profile-switch" role="group" aria-label="Material profile">
        {(Object.keys(PROFILE_NAMES) as MaterialKind[]).map((profile) => (
          <button
            key={profile}
            className={`chip-btn ${kind === profile ? 'active' : ''}`}
            onClick={() => setProfile(profile)}
            aria-pressed={kind === profile}
          >
            {profile === 'pure' ? 'Pure' : profile === 'n' ? 'N-type' : profile === 'n-plus' ? 'N+' : profile === 'p' ? 'P-type' : 'P+'}
          </button>
        ))}
      </div>
      <div className="toolbar-group toolbar-right">
        <span className="toolbar-status">
          <Icon name="crystal" size={14} /> {materialShortLabel(kind)}
        </span>
      </div>
    </div>
  );

  const center = (
    <div className="lab-pane material-pane">
      {topBar}
      {!sourceIsPersonal && project.atoms.length === 0 && (
        <InfoNote>
          You are using built-in silicon. Save a neutral silicon atom in the Atomic Lab to bring your own atom and revision into
          this crystal.
        </InfoNote>
      )}
      {!sourceValid && (
        <InfoNote tone="bad">
          The material ingredient is not neutral silicon. Return to Atomic Lab and save a neutral silicon atom, then select it as the
          source.
        </InfoNote>
      )}
      <div className="material-workbench">
        <div className="lattice-pane">
          <div className="material-canvas">
            <LatticeDiagram
              dopant={draft.dopant}
              concentration={draft.concentration}
              materialKind={kind}
              crystalSize={draft.crystalSize}
              field={draft.field}
              fieldDirection={draft.fieldDirection}
            />
          </div>
          <LatticeLegend />
          <div className="lattice-summary">
            <div className={`kind-emblem kind-${kind.replace('-plus', 'plus')}`}>{materialShortLabel(kind)}</div>
            <div>
              <strong>{materialKindLabel(kind)}</strong>
              <p>{description}</p>
            </div>
            <div className="lattice-summary-meta">
              <span>{carrierCountLabel(draft.concentration)}</span>
              <span>
                Source: {draft.sourceAtom.name} · rev {draft.sourceAtom.revision}
              </span>
            </div>
          </div>
        </div>

        <aside className="material-side">
          <div className="goal-card material-goal">
            <span className="eyebrow">Material recipe</span>
            <h2>Make silicon do what you need.</h2>
            <p>
              Four silicon valence electrons complete four covalent bonds. Replace a silicon atom with phosphorus for an extra mobile
              electron, or with boron for a mobile hole.
            </p>
            <div className="goal-actions">
              {!cleanWithSaved ? (
                <button className="btn btn-primary btn-large" onClick={saveMaterial} disabled={!canSave}>
                  <Icon name="save" size={16} />
                  {savedDef ? 'Save new revision' : 'Save to Library'}
                </button>
              ) : (
                <button className="btn btn-primary btn-large" onClick={continueToTransistor}>
                  <Icon name="arrow-right" size={16} /> Continue to Transistor Lab
                </button>
              )}
            </div>
          </div>

          <div className="control-card">
            <div className="control-block">
              <span className="eyebrow">Dopant</span>
              <div className="dopant-options" role="group" aria-label="Dopant">
                <button
                  className={`dopant-btn ${draft.dopant === 'none' ? 'active' : ''}`}
                  onClick={() => setDopant('none')}
                >
                  <span className="dopant-dot none" /> None
                </button>
                <button
                  className={`dopant-btn ${draft.dopant === 'phosphorus' ? 'active' : ''}`}
                  onClick={() => setDopant('phosphorus')}
                >
                  <span className="dopant-dot phosphorus" /> Phosphorus (P)
                </button>
                <button
                  className={`dopant-btn ${draft.dopant === 'boron' ? 'active' : ''}`}
                  onClick={() => setDopant('boron')}
                >
                  <span className="dopant-dot boron" /> Boron (B)
                </button>
              </div>
              <p className="control-help">
                {draft.dopant === 'phosphorus'
                  ? 'P has five valence electrons: four share in bonds, the fifth is a donor electron.'
                  : draft.dopant === 'boron'
                    ? 'B has three valence electrons: one bond is missing an electron, leaving a hole.'
                    : 'Intrinsic silicon: every valence electron participates in a covalent bond.'}
              </p>
            </div>

            <div className="control-block">
              <div className="control-label-row">
                <span className="eyebrow">Dopant concentration</span>
                <span className="mono-value">{draft.concentration}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={draft.concentration}
                onChange={(event) => setConcentration(Number(event.target.value))}
                disabled={draft.dopant === 'none'}
                aria-label="Dopant concentration percent of lattice sites"
                className="range-input"
              />
              <div className="range-ticks">
                <span>0</span>
                <span className="heavy-threshold" style={{ left: `${HEAVY_DOPING_THRESHOLD}%` }}>
                  {HEAVY_DOPING_THRESHOLD}% heavy
                </span>
                <span>100</span>
              </div>
              <p className="control-help">{heavyDopingText(draft.concentration)}</p>
            </div>

            <div className="control-block">
              <div className="control-label-row">
                <span className="eyebrow">Crystal size</span>
                <span className="control-value">{draft.crystalSize} × {draft.crystalSize} sites</span>
              </div>
              <div className="segmented" role="group" aria-label="Crystal size">
                {[3, 4, 5, 6].map((size) => (
                  <button
                    key={size}
                    className={`segmented-btn ${draft.crystalSize === size ? 'active' : ''}`}
                    onClick={() => setDraft({ crystalSize: size })}
                  >
                    {size}
                  </button>
                ))}
              </div>
            </div>

            <div className="control-block">
              <div className="control-label-row">
                <span className="eyebrow">Electric field</span>
                <span className="mono-value">{draft.field}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={draft.field}
                onChange={(event) => setDraft({ field: Number(event.target.value) })}
                disabled={fieldControlDisabled}
                aria-label="Applied electric field strength percent"
                className="range-input"
              />
              <div className="direction-row">
                <span className="control-help">Field points</span>
                <div className="segmented">
                  <button
                    className={`segmented-btn ${draft.fieldDirection === 'left' ? 'active' : ''}`}
                    onClick={() => setDraft({ fieldDirection: 'left' })}
                    disabled={fieldControlDisabled}
                  >
                    ← Left
                  </button>
                  <button
                    className={`segmented-btn ${draft.fieldDirection === 'right' ? 'active' : ''}`}
                    onClick={() => setDraft({ fieldDirection: 'right' })}
                    disabled={fieldControlDisabled}
                  >
                    Right →
                  </button>
                </div>
              </div>
              <p className="control-help">
                {fieldControlDisabled
                  ? 'Pure silicon has no intentional mobile carriers. Add a dopant to see drift.'
                  : fieldActive
                    ? `${materialShortLabel(kind)}: electrons drift ${draft.fieldDirection === 'right' ? 'left' : 'right'}; holes drift ${draft.fieldDirection === 'right' ? 'right' : 'left'}. Conventional current points ${draft.fieldDirection}.`
                    : 'No field applied. Carriers move randomly with no net drift.'}
              </p>
            </div>
          </div>

          <div className="name-save-row">
            <label className="field-label" htmlFor="material-name">Material name</label>
            <div className="input-row">
              <input
                id="material-name"
                className="text-input"
                value={draft.name}
                maxLength={80}
                onChange={(event) => setDraft({ name: event.target.value })}
                placeholder="Name this material profile"
              />
              {savedDef && cleanWithSaved && <Badge tone="mint">Verified · rev {savedDef.revision}</Badge>}
            </div>
            {draft.name.trim().length === 0 && <p className="field-error">A material name is required.</p>}
          </div>

          <InfoNote tone={draft.field > 0 && kind !== 'pure' ? 'good' : 'neutral'}>
            <strong>{fieldActive ? 'Carrier motion is active.' : 'Carrier view.'}</strong> {PROFILE_SUMMARY[kind]}
          </InfoNote>
        </aside>
      </div>
    </div>
  );

  const properties = (
    <>
      <InspectorSection title="Material">
        <div className="prop-grid">
          <Metric label="Profile" value={materialShortLabel(kind)} />
          <Metric label="Classification" value={materialKindLabel(kind)} />
          <Metric label="Dopant" value={dopantName(draft.dopant)} />
          <Metric label="Concentration" value={`${draft.concentration}%`} />
        </div>
        <div className="ingredient-row">
          <div>
            <span className="eyebrow">Source silicon</span>
            <strong>{sourceAtom ? sourceAtom.name : draft.sourceAtom.name}</strong>
            <small>
              rev {draft.sourceAtom.revision} · {draft.sourceAtom.origin} · {sourceAtom ? `${sourceAtom.protons}p / ${sourceAtom.neutrons}n / ${sourceAtom.electrons}e` : 'revision not found'}
            </small>
          </div>
          <button className="btn btn-secondary btn-small" onClick={viewSource} disabled={!sourceAtom}>
            <Icon name="inspect" size={14} /> Inspect
          </button>
        </div>
        {derivedSource && (
          <p className="help-text">
            Exact ingredient: {derivedSource.element.name}-{derivedSource.massNumber}, shells {derivedSource.shells.join(' / ')}, net charge{' '}
            {derivedSource.charge}. It was neutral silicon when referenced. This reference is pinned to revision{' '}
            {draft.sourceAtom.revision}.
          </p>
        )}
      </InspectorSection>

      <InspectorSection title="Carriers">
        <div className="kv-list">
          <div><span>Majority carrier</span><strong>{carrier.majority}</strong></div>
          <div><span>Fixed dopant ion</span><strong>{carrier.fixedIon}</strong></div>
          <div><span>Carrier model</span><strong>{fieldActive ? `drift ${draft.fieldDirection}` : 'random'}</strong></div>
          <div><span>Crystal view</span><strong>{draft.crystalSize} × {draft.crystalSize}</strong></div>
          <div><span>Projection</span><strong>2D of 3D lattice</strong></div>
        </div>
        <p className="help-text">
          Donor sites contribute mobile electrons. Acceptor sites contribute mobile holes. Fixed dopant ions do not move.
        </p>
      </InspectorSection>

      {savedDef && (
        <InspectorSection title="Version history">
          <div className="version-list">
            {allVersions(savedDef)
              .slice()
              .reverse()
              .map((version) => {
                const data = version.data as Partial<MaterialDef>;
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
                      {data.materialKind ?? '?'} · {data.concentration ?? '?'}%
                    </span>
                  </button>
                );
              })}
          </div>
          <p className="help-text">
            A material revision pins its source atom ID and revision. Loading an older material revision then saving creates a new
            revision without overwriting history.
          </p>
        </InspectorSection>
      )}

      <InspectorSection title="Library materials">
        {project.materials.length === 0 ? (
          <EmptyState title="No saved materials yet" icon={<Icon name="crystal" />}>
            Choose a profile, name it above, and save it to make it available in the Transistor Lab.
          </EmptyState>
        ) : (
          <div className="library-mini-list">
            {project.materials.map((material) => (
              <button
                key={material.id}
                className="library-mini-row"
                onClick={() =>
                  setDraft({
                    name: material.name,
                    sourceAtom: { ...material.sourceAtom },
                    dopant: material.dopant,
                    concentration: material.concentration,
                    savedId: material.id,
                    savedRevision: material.revision
                  })
                }
              >
                <span className={`mini-orb kind-orb-${material.materialKind.replace('-plus', 'plus')}`}>
                  {materialShortLabel(material.materialKind)}
                </span>
                <span>
                  <strong>{material.name}</strong>
                  <small>
                    rev {material.revision} · {material.concentration}% · source rev {material.sourceAtom.revision}
                  </small>
                </span>
              </button>
            ))}
          </div>
        )}
      </InspectorSection>

      <InspectorSection title="Model assumptions">
        <ul className="assumption-list">
          <li>Concentration is the percentage of lattice sites intentionally substituted; it is qualitative, not a calibrated cm⁻³ value.</li>
          <li>Heavy doping starts at {HEAVY_DOPING_THRESHOLD}% substitution, classifying N+ and P+ profiles.</li>
          <li>The view is a 2D projection of a 3D diamond-cubic lattice. Bonds are shown along the projection.</li>
          <li>Field strength is a relative 0–100 scale. No numeric mobility or conductivity is fabricated.</li>
          <li>Carrier drift arrows show direction and qualitative speed trend only.</li>
        </ul>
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
      <InspectorSection title="Carrier balance">
        <div className="formula-box">
          <code>N-type: Si + P → bound P⁺ + mobile e⁻</code>
          <code>P-type: Si + B → bound B⁻ + mobile hole h⁺</code>
          <code>current direction = field direction</code>
          <code>electron drift = opposite current</code>
        </div>
      </InspectorSection>
      <InspectorSection title="Current profile">
        <InfoNote tone={kind === 'pure' ? 'neutral' : 'good'}>
          {materialKindLabel(kind)} at {draft.concentration}% substitution. <strong>{carrier.label}.</strong>{' '}
          {fieldActive
            ? `Field ${draft.field}% points ${draft.fieldDirection}; conventional current points ${draft.fieldDirection}.`
            : 'No net drift without a field.'}
        </InfoNote>
      </InspectorSection>
    </>
  );

  const energyPanel = (
    <>
      <InspectorSection title="Qualitative material trends">
        <EmptyState icon={<Icon name="bolt" />} title="No fabricated watts at material scale">
          The material model reports relative carrier and drift trends, not an absolute power number. Numeric energy accounting begins
          with device and circuit models where voltage, capacitance and current are defined.
        </EmptyState>
      </InspectorSection>
      <InspectorSection title="What changes with doping">
        <div className="prop-grid">
          <Metric label="Dopant level" value={`${draft.concentration}%`} hint="more dopant → more majority carriers" />
          <Metric label="Resistivity trend" value={kind === 'pure' ? 'high' : draft.concentration >= HEAVY_DOPING_THRESHOLD ? 'low' : 'lower'} hint="qualitative only" />
          <Metric label="Field" value={`${draft.field}%`} hint="higher field → faster drift" />
          <Metric label="Mobile species" value={carrier.majority} />
        </div>
        <p className="help-text">
          Heavy doping increases conductivity but can also increase junction leakage. This qualitative trend is not a numerical
          prediction; the device-level threshold and leakage model in the Transistor Lab uses illustrative constants.
        </p>
      </InspectorSection>
      <InspectorSection title="Formula honesty">
        <div className="formula-box">
          <code>carriers ∝ dopant concentration (direction only)</code>
          <code>drift speed ∝ field strength (qualitative)</code>
          <code>power / energy: not reported at material scale</code>
        </div>
      </InspectorSection>
    </>
  );

  return (
    <>
      <LabLayout
        lab="semiconductor"
        center={center}
        properties={properties}
        tests={testsPanel}
        energy={energyPanel}
      />
      <Dialog
        open={sourceOpen}
        title={sourceAtom ? `${sourceAtom.name} · revision ${draft.sourceAtom.revision}` : 'Source silicon'}
        subtitle="The exact atom revision referenced by this material."
        onClose={() => setSourceOpen(false)}
        size="md"
        footer={
          <button className="btn btn-secondary" onClick={() => setSourceOpen(false)}>Close</button>
        }
      >
        {sourceAtom ? (
          <div className="source-dialog">
            <div className="source-dialog-atom">
              <AtomDiagram
                draft={{ protons: sourceAtom.protons, neutrons: sourceAtom.neutrons, electrons: sourceAtom.electrons }}
                compact
                showElectronLabels={false}
              />
            </div>
            <div className="source-dialog-info">
              <div className="prop-grid">
                <Metric label="Element" value={`${derivedSource?.element.name} (${derivedSource?.element.symbol})`} />
                <Metric label="Mass number" value={sourceAtom.protons + sourceAtom.neutrons} />
                <Metric label="Net charge" value={derivedSource ? `${derivedSource.charge > 0 ? '+' : ''}${derivedSource.charge}` : '—'} />
                <Metric label="Shells" value={derivedSource?.shells.join(' / ') ?? '—'} />
              </div>
              <InfoNote tone="good">
                This material profile is pinned to <strong>revision {draft.sourceAtom.revision}</strong> of “{sourceAtom.name}”. Later
                atom revisions do not silently change the material. Versions are immutable and stored in the atom's history.
              </InfoNote>
              <div className="dialog-actions-row">
                <button
                  className="btn btn-secondary btn-small"
                  onClick={() => {
                    setSourceOpen(false);
                    updateProject((current) => ({
                      ...current,
                      openLab: 'atomic',
                      workbench: {
                        ...current.workbench,
                        atom: {
                          name: sourceAtom.name,
                          protons: sourceAtom.protons,
                          neutrons: sourceAtom.neutrons,
                          electrons: sourceAtom.electrons,
                          savedId: sourceAtom.id.startsWith('builtin-') ? undefined : sourceAtom.id,
                          savedRevision: sourceAtom.id.startsWith('builtin-') ? undefined : sourceAtom.revision
                        }
                      }
                    }));
                  }}
                >
                  <Icon name="inspect" size={14} /> Inspect in Atomic Lab
                </button>
              </div>
            </div>
          </div>
        ) : (
          <EmptyState title="Source revision unavailable" icon={<Icon name="warning" />}>
            The referenced atom revision is not present in this project. Import the complete project so nested dependencies travel
            together.
          </EmptyState>
        )}
      </Dialog>
    </>
  );
}
