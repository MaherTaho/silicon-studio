import { useEffect, useMemo, useRef, useState } from 'react';
import { Dialog } from '../ui/Dialog';
import { Icon, type IconName } from '../ui/Icon';
import { Badge, InfoNote } from './LabLayout';
import { AtomDiagram } from './AtomDiagram';
import { LatticeDiagram } from './LatticeDiagram';
import { MosfetDiagram } from './MosfetDiagram';
import {
  catalogEntries,
  findCircuit,
  findMaterial,
  findTransistor,
  refFromComponent,
  usedBy,
  type ArtifactFamily,
  type CatalogEntry
} from '../model/catalog';
import {
  designBounds,
  getPinCoordinate,
  orthogonalPath,
  partBox
} from '../model/circuitGeometry';
import { evaluateTransistor } from '../model/transistor';
import { cloneAsNewArtifact, allVersions, renameRevision } from '../model/versioning';
import { exportProjectJson, parseImportFile } from '../model/importExport';
import type {
  ArtifactRef,
  AtomDef,
  BaseDef,
  CircuitDesign,
  CpuComponentDef,
  MaterialDef,
  ProjectData,
  TransistorDef,
  TransistorDraft
} from '../model/types';
import { cloneJson, hex } from '../model/util';
import { useStore } from '../state/StoreContext';
import { setPendingComponent } from '../state/librarySession';

const FAMILY_LABEL: Record<ArtifactFamily, string> = {
  atom: 'Atom',
  material: 'Material',
  transistor: 'Transistor',
  circuit: 'Circuit',
  component: 'CPU component'
};

const FAMILY_ICON: Record<ArtifactFamily, IconName> = {
  atom: 'atom',
  material: 'crystal',
  transistor: 'transistor',
  circuit: 'gate',
  component: 'cpu'
};

const FAMILY_ORDER: ArtifactFamily[] = ['atom', 'material', 'transistor', 'circuit', 'component'];

function entryKey(entry: Pick<CatalogEntry, 'family' | 'artifact'>): string {
  return `${entry.family}:${entry.artifact.id}`;
}

function formatDate(value: number): string {
  if (!value) return '—';
  return new Date(value).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function addArtifact(project: ProjectData, family: ArtifactFamily, artifact: BaseDef & { type: string }): ProjectData {
  switch (family) {
    case 'atom':
      return { ...project, atoms: [...project.atoms, artifact as AtomDef] };
    case 'material':
      return { ...project, materials: [...project.materials, artifact as MaterialDef] };
    case 'transistor':
      return { ...project, transistors: [...project.transistors, artifact as TransistorDef] };
    case 'circuit':
      return { ...project, circuits: [...project.circuits, artifact as CircuitDesign] };
    case 'component':
      return { ...project, components: [...project.components, artifact as CpuComponentDef] };
  }
}

function replaceArtifact(project: ProjectData, family: ArtifactFamily, artifact: BaseDef & { type: string }): ProjectData {
  switch (family) {
    case 'atom':
      return { ...project, atoms: project.atoms.map((item) => (item.id === artifact.id ? (artifact as AtomDef) : item)) };
    case 'material':
      return {
        ...project,
        materials: project.materials.map((item) => (item.id === artifact.id ? (artifact as MaterialDef) : item))
      };
    case 'transistor':
      return {
        ...project,
        transistors: project.transistors.map((item) => (item.id === artifact.id ? (artifact as TransistorDef) : item))
      };
    case 'circuit':
      return {
        ...project,
        circuits: project.circuits.map((item) => (item.id === artifact.id ? (artifact as CircuitDesign) : item))
      };
    case 'component':
      return {
        ...project,
        components: project.components.map((item) => (item.id === artifact.id ? (artifact as CpuComponentDef) : item))
      };
  }
}

function dependencyList(project: ProjectData, family: ArtifactFamily, artifact: BaseDef & { type: string }): Array<{ label: string; ref: ArtifactRef; family: ArtifactFamily }> {
  if (family === 'material') {
    const material = artifact as MaterialDef;
    return [{ label: 'source atom', ref: material.sourceAtom, family: 'atom' }];
  }
  if (family === 'transistor') {
    const transistor = artifact as TransistorDef;
    return [
      { label: 'body material', ref: transistor.bodyMaterial, family: 'material' },
      { label: 'source material', ref: transistor.sourceMaterial, family: 'material' },
      { label: 'drain material', ref: transistor.drainMaterial, family: 'material' }
    ];
  }
  if (family === 'circuit') {
    const design = artifact as CircuitDesign;
    const result: Array<{ label: string; ref: ArtifactRef; family: ArtifactFamily }> = [];
    for (const part of design.parts) {
      if (part.type === 'chip' && part.refId) {
        const child = findCircuit(project, part.refId, part.refRevision);
        result.push({
          label: `instance ${part.label}`,
          ref: {
            id: part.refId,
            revision: part.refRevision ?? 1,
            name: child?.name ?? part.refId,
            origin: child && !child.id.startsWith('builtin-') ? 'personal' : 'built-in'
          },
          family: 'circuit'
        });
      }
      if (part.transistorRef) {
        const transistor = findTransistor(project, part.transistorRef);
        result.push({
          label: `transistor ${part.label}`,
          ref: {
            ...part.transistorRef,
            name: transistor?.name ?? part.transistorRef.name,
            origin: transistor && !transistor.id.startsWith('builtin-') ? 'personal' : 'built-in'
          },
          family: 'transistor'
        });
      }
    }
    return result;
  }
  return [];
}

function transferCircuitToWorkbench(project: ProjectData, design: CircuitDesign, origin: 'built-in' | 'personal'): ProjectData {
  const cloned = cloneJson(design);
  const lab = cloned.model === 'cmos' ? 'logic' : 'digital';
  return {
    ...project,
    openLab: lab,
    progress: {
      ...project.progress,
      visited: project.progress.visited.includes(lab) ? project.progress.visited : [...project.progress.visited, lab]
    },
    workbench: {
      ...project.workbench,
      ...(lab === 'logic'
        ? { logic: { design: cloned, origin, dirty: false } }
        : { digital: { design: cloned, origin, dirty: false } })
    }
  };
}

function CircuitPreview({ design, project }: { design: CircuitDesign; project: ProjectData }) {
  const childLookup = (part: CircuitDesign['parts'][number]) => findCircuit(project, part.refId, part.refRevision);
  const bounds = designBounds(design, childLookup);
  const padding = 24;
  const viewBox = `${bounds.x - padding} ${bounds.y - padding} ${Math.max(80, bounds.width + padding * 2)} ${Math.max(80, bounds.height + padding * 2)}`;
  const font = Math.max(11, Math.min(34, Math.max(bounds.width, bounds.height) / 28));
  return (
    <svg className="circuit-preview-svg" viewBox={viewBox} role="img" aria-label={`Preview of ${design.name}`} preserveAspectRatio="xMidYMid meet">
      <g>
        {design.wires.map((wire) => {
          const from = getPinCoordinate(design, wire.from, childLookup);
          const to = getPinCoordinate(design, wire.to, childLookup);
          if (!from || !to) return null;
          return (
            <path
              key={wire.id}
              d={orthogonalPath(from, to)}
              fill="none"
              stroke="#536a82"
              strokeWidth={1.3}
              vectorEffect="non-scaling-stroke"
            />
          );
        })}
        {design.parts.map((part) => {
          const box = partBox(part, childLookup(part));
          return (
            <g key={part.id} transform={`translate(${part.x} ${part.y})`}>
              <rect
                x={-box.width / 2}
                y={-box.height / 2}
                width={box.width}
                height={box.height}
                rx={6}
                fill={part.type === 'input' ? '#14231c' : part.type === 'output' ? '#142130' : part.type === 'chip' ? '#1c1d1b' : '#17232f'}
                stroke={part.type === 'input' ? '#3f7c67' : part.type === 'output' ? '#3e6287' : part.type === 'chip' ? '#7c6b48' : '#445a70'}
                strokeWidth={1.2}
              />
              <text
                x={0}
                y={font * 0.35}
                textAnchor="middle"
                fill="#c5d4e4"
                fontSize={font}
                fontFamily="var(--mono)"
              >
                {part.type === 'chip' ? part.label : part.type === 'logic-gate' ? part.gateKind ?? 'NAND' : part.label}
              </text>
            </g>
          );
        })}
      </g>
    </svg>
  );
}

function Preview({
  family,
  artifact,
  project
}: {
  family: ArtifactFamily;
  artifact: BaseDef & { type: string };
  project: ProjectData;
}) {
  if (family === 'atom') {
    const atom = artifact as AtomDef;
    return (
      <div className="library-preview library-preview-atom">
        <AtomDiagram draft={{ protons: atom.protons, neutrons: atom.neutrons, electrons: atom.electrons }} compact showElectronLabels={false} />
      </div>
    );
  }
  if (family === 'material') {
    const material = artifact as MaterialDef;
    return (
      <div className="library-preview library-preview-lattice">
        <LatticeDiagram
          dopant={material.dopant}
          concentration={material.concentration}
          materialKind={material.materialKind}
          crystalSize={4}
          field={0}
          fieldDirection="right"
        />
      </div>
    );
  }
  if (family === 'transistor') {
    const def = artifact as TransistorDef;
    const draft: TransistorDraft = {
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
      gateV: def.channel === 'nmos' ? 0 : 3.3,
      sourceV: def.channel === 'nmos' ? 0 : 3.3,
      drainV: def.channel === 'nmos' ? 3.3 : 0
    };
    const bodyMaterial = findMaterial(project, def.bodyMaterial);
    const sourceMaterial = findMaterial(project, def.sourceMaterial);
    const drainMaterial = findMaterial(project, def.drainMaterial);
    const evaluation = evaluateTransistor(
      draft,
      bodyMaterial?.materialKind,
      sourceMaterial?.materialKind,
      drainMaterial?.materialKind,
      {
        bodyConcentration: bodyMaterial?.concentration,
        sourceConcentration: sourceMaterial?.concentration,
        drainConcentration: drainMaterial?.concentration
      }
    );
    return (
      <div className="library-preview library-preview-mosfet">
        <MosfetDiagram
          draft={draft}
          evaluation={evaluation}
          bodyKind={bodyMaterial?.materialKind}
          sourceKind={sourceMaterial?.materialKind}
          drainKind={drainMaterial?.materialKind}
        />
      </div>
    );
  }
  if (family === 'circuit') {
    return (
      <div className="library-preview library-preview-circuit">
        <CircuitPreview design={artifact as CircuitDesign} project={project} />
      </div>
    );
  }
  const component = artifact as CpuComponentDef;
  return (
    <div className="library-preview library-preview-component">
      <div className="preview-component-mark"><Icon name="cpu" size={30} /></div>
      <div className="preview-component-title">{component.componentKind.toUpperCase()} · {component.bitWidth}-bit</div>
      <div className="preview-component-metrics">
        <span><small>GATES</small><strong>{component.gateCount}</strong></span>
        <span><small>TRANSISTORS</small><strong>{component.transistorCount}</strong></span>
        <span><small>AREA</small><strong>{component.areaUnits}</strong></span>
        <span><small>CAP/BIT</small><strong>{component.capacitanceFfPerBit} fF</strong></span>
        <span><small>LEAKAGE</small><strong>{component.leakageNa} nA</strong></span>
        <span><small>CRITICAL</small><strong>{component.criticalPathNs ? `${component.criticalPathNs} ns` : '—'}</strong></span>
      </div>
    </div>
  );
}

function downloadText(filename: string, text: string): void {
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function LibraryModal() {
  const { project, ui, setUi, updateProject, replaceProject, reloadLab, toast } = useStore();
  const open = ui.libraryOpen;
  const entries = useMemo(() => catalogEntries(project), [project]);
  const [search, setSearch] = useState('');
  const [familyFilter, setFamilyFilter] = useState<'all' | ArtifactFamily>('all');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [selectedVersion, setSelectedVersion] = useState<number | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renameError, setRenameError] = useState('');
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [pendingImport, setPendingImport] = useState<ProjectData | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const sortedEntries = useMemo(
    () =>
      [...entries].sort((a, b) => {
        const family = FAMILY_ORDER.indexOf(a.family) - FAMILY_ORDER.indexOf(b.family);
        if (family !== 0) return family;
        if (a.builtIn !== b.builtIn) return a.builtIn ? 1 : -1;
        return a.artifact.name.localeCompare(b.artifact.name);
      }),
    [entries]
  );

  const filteredEntries = useMemo(() => {
    const query = search.trim().toLowerCase();
    return sortedEntries.filter((entry) => {
      if (familyFilter !== 'all' && entry.family !== familyFilter) return false;
      if (!query) return true;
      return (
        entry.artifact.name.toLowerCase().includes(query) ||
        entry.artifact.description.toLowerCase().includes(query) ||
        FAMILY_LABEL[entry.family].toLowerCase().includes(query)
      );
    });
  }, [familyFilter, search, sortedEntries]);

  const selectedEntry = sortedEntries.find((entry) => entryKey(entry) === selectedKey);
  const selectedFamily = selectedEntry?.family;
  const selectedArtifact = selectedEntry?.artifact;
  const versions = useMemo(
    () => (selectedArtifact ? allVersions(selectedArtifact as BaseDef) : []),
    [selectedArtifact]
  );
  const versionEntry = selectedVersion !== null ? versions.find((version) => version.revision === selectedVersion) : undefined;
  const displayArtifact = useMemo(() => {
    if (!selectedArtifact) return undefined;
    if (!versionEntry || typeof versionEntry.data !== 'object' || versionEntry.data === null) return selectedArtifact;
    return {
      ...(selectedArtifact as BaseDef),
      ...(versionEntry.data as object),
      revision: versionEntry.revision,
      history: []
    } as unknown as BaseDef & { type: string };
  }, [selectedArtifact, versionEntry]);

  useEffect(() => {
    if (!open) return;
    if (selectedKey && sortedEntries.some((entry) => entryKey(entry) === selectedKey)) return;
    setSelectedKey(sortedEntries[0] ? entryKey(sortedEntries[0]) : null);
  }, [open, selectedKey, sortedEntries]);

  useEffect(() => {
    setSelectedVersion(null);
    setRenameValue(selectedEntry?.artifact.name ?? '');
    setRenameError('');
  }, [selectedKey, selectedEntry]);

  const countForFamily = (family: ArtifactFamily) => entries.filter((entry) => entry.family === family).length;
  const dependencies = selectedEntry && selectedArtifact ? dependencyList(project, selectedEntry.family, selectedArtifact) : [];
  const uses = selectedArtifact ? usedBy(project, selectedArtifact.id) : [];
  const isPersonal = selectedEntry ? !selectedEntry.builtIn : false;

  const openArtifact = (
    family: ArtifactFamily,
    artifact: BaseDef & { type: string }
  ) => {
    const isBuiltIn = artifact.id.startsWith('builtin-');
    const origin: 'built-in' | 'personal' = isBuiltIn ? 'built-in' : 'personal';
    if (family === 'atom') {
      const atom = artifact as AtomDef;
      updateProject((current) => ({
        ...current,
        openLab: 'atomic',
        progress: {
          ...current.progress,
          visited: current.progress.visited.includes('atomic') ? current.progress.visited : [...current.progress.visited, 'atomic']
        },
        workbench: {
          ...current.workbench,
          atom: {
            name: atom.name,
            protons: atom.protons,
            neutrons: atom.neutrons,
            electrons: atom.electrons,
            savedId: isBuiltIn ? undefined : atom.id,
            savedRevision: isBuiltIn ? undefined : atom.revision
          }
        }
      }));
    } else if (family === 'material') {
      const material = artifact as MaterialDef;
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
            savedId: isBuiltIn ? undefined : material.id,
            savedRevision: isBuiltIn ? undefined : material.revision
          }
        }
      }));
    } else if (family === 'transistor') {
      const transistor = artifact as TransistorDef;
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
            savedId: isBuiltIn ? undefined : transistor.id,
            savedRevision: isBuiltIn ? undefined : transistor.revision
          }
        }
      }));
    } else if (family === 'circuit') {
      updateProject((current) => transferCircuitToWorkbench(current, artifact as CircuitDesign, origin));
    } else if (family === 'component') {
      const component = artifact as CpuComponentDef;
      setPendingComponent(refFromComponent(component));
      updateProject((current) => ({
        ...current,
        openLab: 'components',
        progress: {
          ...current.progress,
          visited: current.progress.visited.includes('components')
            ? current.progress.visited
            : [...current.progress.visited, 'components']
        },
        workbench: {
          ...current.workbench,
          componentFocus: component.componentKind,
          inspect: { fromCpu: false }
        }
      }));
    }
    setUi({ libraryOpen: false });
    reloadLab();
    toast(`Opened ${artifact.name} from the Library.`, 'info');
  };

  const duplicateEntry = (entry: CatalogEntry, thenOpen = false) => {
    const copy = cloneAsNewArtifact(cloneJson(entry.artifact as BaseDef), `${entry.artifact.name} copy`) as BaseDef & { type: string };
    updateProject((current) => addArtifact(current, entry.family, copy));
    const key = `${entry.family}:${copy.id}`;
    if (thenOpen) {
      openArtifact(entry.family, copy);
    } else {
      setSelectedKey(key);
      setSelectedVersion(null);
      toast(`Created “${copy.name}” in My Library.`, 'success');
    }
  };

  const renameSelected = () => {
    if (!selectedEntry || !isPersonal || !selectedArtifact) return;
    const nextName = renameValue.trim();
    if (nextName.length === 0) {
      setRenameError('A name is required.');
      return;
    }
    if (nextName === selectedArtifact.name) return;
    const renamed = renameRevision(selectedArtifact as BaseDef, nextName) as BaseDef & { type: string };
    updateProject((current) => replaceArtifact(current, selectedEntry.family, renamed));
    setRenameValue(nextName);
    setRenameError('');
    toast(
      `Renamed to “${nextName}” · revision ${renamed.revision}. Dependents stay pinned to earlier revisions.`,
      'success'
    );
  };

  const exportProject = () => {
    const json = exportProjectJson(project);
    const safeName = (project.name || 'silicon-studio-project').replace(/[^a-zA-Z0-9._-]+/g, '-').toLowerCase();
    downloadText(`${safeName}.silicon.json`, json);
    toast('Exported the full project as versioned JSON.', 'success');
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    setImportErrors([]);
    setPendingImport(null);
    if (file.size > 2_000_000) {
      setImportErrors(['This file is larger than the 2 MB import safety limit.']);
      return;
    }
    const text = await file.text();
    const result = parseImportFile(text);
    if (!result.ok || !result.project) {
      setImportErrors(result.errors.slice(0, 8));
      return;
    }
    setPendingImport(result.project);
  };

  const commitImport = async () => {
    if (!pendingImport) return;
    await replaceProject(pendingImport);
    setPendingImport(null);
    setImportErrors([]);
    setUi({ libraryOpen: false });
    reloadLab();
    toast(`Imported project “${pendingImport.name}”. Versions, diagrams, tests and program are preserved.`, 'success');
  };

  const selectFamily = (family: 'all' | ArtifactFamily) => {
    setFamilyFilter(family);
  };

  return (
    <Dialog
      open={open}
      title="Component Library"
      subtitle="Built-in references and your saved definitions. Every version is immutable; dependencies pin exact revisions."
      onClose={() => setUi({ libraryOpen: false })}
      size="xl"
      footer={
        <>
          <label className="library-motion-toggle">
            <input
              type="checkbox"
              checked={project.settings.reducedMotion}
              onChange={(event) =>
                updateProject((current) => ({
                  ...current,
                  settings: { ...current.settings, reducedMotion: event.target.checked }
                }))
              }
            />
            Reduce motion
          </label>
          <button className="btn btn-secondary" onClick={() => setUi({ libraryOpen: false })}>Close Library</button>
        </>
      }
    >
      <div className="library-modal">
        <div className="library-toolbar">
          <div className="library-search">
            <Icon name="search" size={15} />
            <input
              className="library-search-input"
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search names and descriptions"
              aria-label="Search Library"
            />
          </div>
          <div className="library-project-actions">
            <button className="btn btn-secondary btn-small" onClick={exportProject}>
              <Icon name="download" size={14} /> Export project
            </button>
            <button className="btn btn-secondary btn-small" onClick={() => fileInputRef.current?.click()}>
              <Icon name="upload" size={14} /> Import project
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              className="visually-hidden-input"
              onChange={(event) => {
                void handleImportFile(event.target.files?.[0]);
                event.target.value = '';
              }}
            />
          </div>
        </div>

        {(importErrors.length > 0 || pendingImport) && (
          <div className={`import-panel ${importErrors.length > 0 ? 'is-error' : ''}`}>
            {importErrors.length > 0 ? (
              <>
                <strong><Icon name="warning" size={14} /> Import validation failed</strong>
                <ul className="assumption-list">
                  {importErrors.map((error, index) => <li key={`${error}-${index}`}>{error}</li>)}
                </ul>
              </>
            ) : (
              pendingImport && (
                <>
                  <div>
                    <strong>Import validated · {pendingImport.name}</strong>
                    <p>
                      schema v{pendingImport.schemaVersion} · {pendingImport.atoms.length} atoms · {pendingImport.materials.length} materials ·{' '}
                      {pendingImport.transistors.length} transistors · {pendingImport.circuits.length} circuits · {pendingImport.components.length} components.
                      Loading replaces the current project; the JSON is never executed as code.
                    </p>
                  </div>
                  <div className="import-actions">
                    <button className="btn btn-secondary btn-small" onClick={() => setPendingImport(null)}>Cancel</button>
                    <button className="btn btn-primary btn-small" onClick={() => { void commitImport(); }}>
                      Replace current project
                    </button>
                  </div>
                </>
              )
            )}
          </div>
        )}

        <div className="library-layout">
          <div className="library-list-pane">
            <div className="library-filters" role="group" aria-label="Library categories">
              <button
                className={`chip-btn ${familyFilter === 'all' ? 'active' : ''}`}
                onClick={() => selectFamily('all')}
                aria-pressed={familyFilter === 'all'}
              >
                All <span className="filter-count">{entries.length}</span>
              </button>
              {FAMILY_ORDER.map((family) => (
                <button
                  key={family}
                  className={`chip-btn ${familyFilter === family ? 'active' : ''}`}
                  onClick={() => selectFamily(family)}
                  aria-pressed={familyFilter === family}
                >
                  {FAMILY_LABEL[family]} <span className="filter-count">{countForFamily(family)}</span>
                </button>
              ))}
            </div>
            <div className="library-list" role="listbox" aria-label="Library artifacts">
              {filteredEntries.length === 0 ? (
                <div className="library-empty-list">
                  <Icon name="library" size={22} />
                  <strong>No artifacts match.</strong>
                  <span>Adjust the search or category filter. Built-in examples remain available at every scale.</span>
                </div>
              ) : (
                filteredEntries.map((entry) => {
                  const key = entryKey(entry);
                  const active = key === selectedKey;
                  return (
                    <button
                      key={key}
                      role="option"
                      aria-selected={active}
                      className={`library-item ${active ? 'active' : ''}`}
                      onClick={() => setSelectedKey(key)}
                    >
                      <span className={`library-item-icon family-${entry.family}`}><Icon name={FAMILY_ICON[entry.family]} size={17} /></span>
                      <span className="library-item-copy">
                        <span className="library-item-title">
                          {entry.artifact.name}
                          {entry.builtIn ? <Badge tone="blue">Built-in</Badge> : entry.artifact.verified ? <Badge tone="mint">Verified</Badge> : <Badge tone="amber">Draft</Badge>}
                        </span>
                        <span className="library-item-meta">{FAMILY_LABEL[entry.family]} · rev {entry.artifact.revision}</span>
                        <span className="library-item-desc">{entry.artifact.description}</span>
                      </span>
                    </button>
                  );
                })
              )}
            </div>
            <p className="library-hint">
              {project.atoms.length} personal atoms · {project.materials.length} materials · {project.transistors.length} transistors ·{' '}
              {project.circuits.length} circuits · {project.components.length} components. Drafts and verified revisions are shown separately.
            </p>
          </div>

          <div className="library-detail-pane">
            {!selectedEntry || !selectedArtifact || !selectedFamily || !displayArtifact ? (
              <div className="library-empty-detail">
                <Icon name="inspect" size={26} />
                <strong>Select an artifact</strong>
                <span>Choose an item on the left to inspect its preview, versions, dependencies and Used by list.</span>
              </div>
            ) : (
              <>
                <div className="library-detail-head">
                  <div className="library-detail-title">
                    <span className="eyebrow">{FAMILY_LABEL[selectedFamily]} · revision {displayArtifact.revision}</span>
                    <h3>{displayArtifact.name}</h3>
                    <div className="library-detail-badges">
                      {selectedEntry.builtIn ? <Badge tone="blue">Built-in reference</Badge> : <Badge tone={displayArtifact.verified ? 'mint' : 'amber'}>{displayArtifact.verified ? 'Verified' : 'Draft'}</Badge>}
                      {selectedVersion !== null && selectedVersion !== selectedArtifact.revision && <Badge tone="amber">viewing old revision</Badge>}
                    </div>
                  </div>
                  <div className="library-detail-actions">
                    <button className="btn btn-primary btn-small" onClick={() => openArtifact(selectedFamily, displayArtifact)}>
                      <Icon name="arrow-right" size={14} /> {selectedEntry.builtIn && selectedFamily !== 'component' ? 'Open reference' : 'Open'}
                    </button>
                    {selectedEntry.builtIn ? (
                      <button className="btn btn-secondary btn-small" onClick={() => duplicateEntry(selectedEntry, true)}>
                        <Icon name="copy" size={14} /> Open a copy
                      </button>
                    ) : (
                      <button className="btn btn-secondary btn-small" onClick={() => duplicateEntry(selectedEntry, false)}>
                        <Icon name="copy" size={14} /> Duplicate
                      </button>
                    )}
                  </div>
                </div>

                <div className="library-preview-frame">
                  <Preview family={selectedFamily} artifact={displayArtifact} project={project} />
                </div>

                <p className="library-detail-description">{displayArtifact.description}</p>

                {isPersonal && (
                  <div className="library-rename-row">
                    <label className="field-label" htmlFor="library-rename">Rename current definition</label>
                    <div className="library-rename-inputs">
                      <input
                        id="library-rename"
                        className="text-input"
                        value={renameValue}
                        maxLength={80}
                        onChange={(event) => setRenameValue(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') renameSelected();
                        }}
                      />
                      <button className="btn btn-secondary btn-small" onClick={renameSelected} disabled={renameValue.trim().length === 0 || renameValue.trim() === selectedArtifact.name}>
                        Rename
                      </button>
                    </div>
                    {renameError && <p className="field-error">{renameError}</p>}
                    <p className="help-text">
                      Renaming creates a new immutable revision. {uses.length > 0 ? 'Dependents stay pinned to their earlier revisions until they opt in.' : 'No dependents currently pin this definition.'}
                    </p>
                  </div>
                )}

                <div className="library-meta-grid">
                  <div>
                    <span className="eyebrow">Owner / state</span>
                    <strong>{selectedEntry.builtIn ? 'Silicon Studio built-in' : 'My Library'}</strong>
                    <small>{displayArtifact.verified ? 'Verified definition' : 'Working draft'}</small>
                  </div>
                  <div>
                    <span className="eyebrow">Created</span>
                    <strong>{formatDate(selectedArtifact.createdAt)}</strong>
                    <small>Updated {formatDate(selectedArtifact.updatedAt)}</small>
                  </div>
                  <div>
                    <span className="eyebrow">Pinned references</span>
                    <strong>{uses.length} used-by</strong>
                    <small>{dependencies.length} ingredients / dependencies</small>
                  </div>
                </div>

                <div className="library-detail-section">
                  <div className="inspector-section-head">
                    <h3>Version history</h3>
                    <span className="mono-value">{versions.length} revision{versions.length === 1 ? '' : 's'}</span>
                  </div>
                  <div className="library-version-list">
                    {versions.slice().reverse().map((version) => {
                      const active = selectedVersion === null ? version.revision === selectedArtifact.revision : selectedVersion === version.revision;
                      return (
                        <button
                          key={version.revision}
                          className={`version-row ${active ? 'active' : ''}`}
                          onClick={() => setSelectedVersion(version.revision === selectedArtifact.revision ? null : version.revision)}
                        >
                          <span>
                            <strong>rev {version.revision}{version.revision === selectedArtifact.revision ? ' · current' : ''}</strong>
                            <small>{formatDate(version.savedAt)} · {version.note}</small>
                          </span>
                          <span className="version-meta">
                            {version.data && typeof version.data === 'object' && 'verified' in version.data
                              ? (version.data as { verified?: boolean }).verified ? 'verified' : 'draft'
                              : 'snapshot'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  {versionEntry && versionEntry.revision !== selectedArtifact.revision && (
                    <details className="version-snapshot" open>
                      <summary>Snapshot data · revision {versionEntry.revision}</summary>
                      <pre>{JSON.stringify(versionEntry.data, null, 2).slice(0, 2800)}{JSON.stringify(versionEntry.data, null, 2).length > 2800 ? '\n… truncated' : ''}</pre>
                    </details>
                  )}
                </div>

                {dependencies.length > 0 && (
                  <div className="library-detail-section">
                    <div className="inspector-section-head"><h3>Dependencies</h3></div>
                    <div className="library-ref-list">
                      {dependencies.map((dependency, index) => (
                        <div key={`${dependency.family}-${dependency.ref.id}-${index}`} className="library-ref-row">
                          <span>
                            <strong>{dependency.ref.name}</strong>
                            <small>{dependency.label} · {dependency.family} · rev {dependency.ref.revision} · {dependency.ref.origin}</small>
                          </span>
                          <Badge tone={dependency.ref.origin === 'built-in' ? 'blue' : 'neutral'}>{dependency.ref.origin}</Badge>
                        </div>
                      ))}
                    </div>
                    <p className="help-text">Exact dependency revisions travel with export/import and are never silently upgraded.</p>
                  </div>
                )}

                <div className="library-detail-section">
                  <div className="inspector-section-head">
                    <h3>Used by</h3>
                    <span className="mono-value">{uses.length} reference{uses.length === 1 ? '' : 's'}</span>
                  </div>
                  {uses.length === 0 ? (
                    <p className="help-text">
                      No saved material, transistor, circuit or CPU slot references this definition yet. Built-in examples that embed it are not listed as project dependencies.
                    </p>
                  ) : (
                    <div className="used-by-list">
                      {uses.map((use) => (
                        <div key={`${use.family}:${use.id}:${use.usesKind}`} className="used-by-row">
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
                    References are exact revisions. A newer revision of this artifact does not change existing dependents until they opt in.
                  </p>
                </div>

                <div className="library-detail-section">
                  <div className="inspector-section-head"><h3>Definition details</h3></div>
                  <DefinitionDetails family={selectedFamily} artifact={displayArtifact} />
                </div>

                <div className="library-detail-foot">
                  <InfoNote>
                    Project storage: IndexedDB with autosave and refresh recovery. Export is a versioned JSON envelope; import validates
                    structure, references and recursion before replacing the project.
                  </InfoNote>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </Dialog>
  );
}

function DefinitionDetails({
  family,
  artifact
}: {
  family: ArtifactFamily;
  artifact: BaseDef & { type: string };
}) {
  if (family === 'atom') {
    const atom = artifact as AtomDef;
    return (
      <div className="kv-list">
        <div><span>Protons</span><strong>{atom.protons}</strong></div>
        <div><span>Neutrons</span><strong>{atom.neutrons}</strong></div>
        <div><span>Electrons</span><strong>{atom.electrons}</strong></div>
      </div>
    );
  }
  if (family === 'material') {
    const material = artifact as MaterialDef;
    return (
      <div className="kv-list">
        <div><span>Material kind</span><strong>{material.materialKind}</strong></div>
        <div><span>Dopant</span><strong>{material.dopant}</strong></div>
        <div><span>Concentration</span><strong>{material.concentration}%</strong></div>
        <div><span>Source atom</span><strong>{material.sourceAtom.name} · rev {material.sourceAtom.revision}</strong></div>
      </div>
    );
  }
  if (family === 'transistor') {
    const transistor = artifact as TransistorDef;
    return (
      <div className="kv-list">
        <div><span>Channel</span><strong>{transistor.channel.toUpperCase()}</strong></div>
        <div><span>Body</span><strong>{transistor.bodyMaterial.name} · rev {transistor.bodyMaterial.revision}</strong></div>
        <div><span>Source / drain</span><strong>{transistor.sourceMaterial.name} / {transistor.drainMaterial.name}</strong></div>
        <div><span>W / L</span><strong>{transistor.widthMicrons} / {transistor.lengthMicrons} µm</strong></div>
        <div><span>Threshold</span><strong>{transistor.thresholdVolts} V</strong></div>
        <div><span>Insulated / body tie</span><strong>{transistor.insulated ? 'yes' : 'no'} / {transistor.bodyTied ? 'body→source' : 'floating'}</strong></div>
      </div>
    );
  }
  if (family === 'circuit') {
    const design = artifact as CircuitDesign;
    return (
      <>
        <div className="kv-list">
          <div><span>Model</span><strong>{design.model === 'cmos' ? 'CMOS transistor netlist' : 'Digital gate netlist'}</strong></div>
          <div><span>Pins</span><strong>{design.pins.inputs.join(', ') || 'none'} → {design.pins.outputs.join(', ') || 'none'}</strong></div>
          <div><span>Parts / wires</span><strong>{design.parts.length} / {design.wires.length}</strong></div>
          <div><span>Target gate</span><strong>{design.targetGate ?? 'none'}</strong></div>
          <div><span>Tests</span><strong>{design.tests.length} rows</strong></div>
        </div>
        {design.assumptions.length > 0 && (
          <ul className="assumption-list" style={{ marginTop: 8 }}>
            {design.assumptions.map((assumption) => <li key={assumption}>{assumption}</li>)}
          </ul>
        )}
      </>
    );
  }
  const component = artifact as CpuComponentDef;
  return (
    <div className="kv-list">
      <div><span>Kind</span><strong>{component.componentKind}</strong></div>
      <div><span>Bit width</span><strong>{component.bitWidth} bits</strong></div>
      <div><span>Gate count</span><strong>{component.gateCount}</strong></div>
      <div><span>Transistors</span><strong>{component.transistorCount}</strong></div>
      <div><span>Area</span><strong>{component.areaUnits} relative units</strong></div>
      <div><span>Capacitance</span><strong>{component.capacitanceFfPerBit} fF / bit</strong></div>
      <div><span>Leakage</span><strong>{component.leakageNa} nA</strong></div>
      <div><span>Critical path</span><strong>{component.criticalPathNs ? `${component.criticalPathNs} ns` : 'unavailable'}</strong></div>
      {component.operations && (
        <div><span>ADD / SUB mode</span><strong>{component.operations.add} / {component.operations.subtract}</strong></div>
      )}
      {component.memory && (
        <div><span>Memory image</span><strong>{component.memory.slice(0, 8).map((byte) => hex(byte)).join(' ')}{component.memory.length > 8 ? ' …' : ''}</strong></div>
      )}
    </div>
  );
}
