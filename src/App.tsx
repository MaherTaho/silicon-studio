import { useEffect, useRef } from 'react';
import { AtomicLab } from './labs/AtomicLab';
import { SemiconductorLab } from './labs/SemiconductorLab';
import { TransistorLab } from './labs/TransistorLab';
import { LogicLab } from './labs/LogicLab';
import { DigitalLab } from './labs/DigitalLab';
import { CpuComponentsLab } from './labs/CpuComponentsLab';
import { CpuLab } from './labs/CpuLab';
import { ProgrammingLab } from './labs/ProgrammingLab';
import { LABS } from './model/types';
import { STORIES } from './model/stories';
import { useStore } from './state/StoreContext';
import { Icon } from './ui/Icon';
import { LibraryModal } from './components/LibraryModal';
import { ChallengeCenter } from './components/ChallengeCenter';
import { SiliconMark } from './ui/Mark';
import { EmptyState, InfoNote, InspectorSection, LabLayout } from './components/LabLayout';

function formatSavedAt(time: number | undefined): string {
  if (!time) return 'Saved locally';
  return `Saved · ${new Date(time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}

function PlaceholderLab({ labId }: { labId: (typeof LABS)[number]['id'] }) {
  const info = LABS.find((l) => l.id === labId);
  const story = STORIES[labId];
  return (
    <LabLayout
      lab={labId}
      center={
        <div className="lab-pane">
          <div className="empty-state">
            <div className="empty-icon"><Icon name="spark" /></div>
            <h3>{info?.title} bench is being connected.</h3>
            <p>{story.mission}</p>
          </div>
        </div>
      }
      properties={
        <InspectorSection title="Mission">
          <p className="help-text">{story.mission}</p>
        </InspectorSection>
      }
      tests={<InspectorSection title="Tests"><EmptyState title="No tests yet">This Lab is still being assembled.</EmptyState></InspectorSection>}
      energy={<InspectorSection title="Energy"><InfoNote>No estimate is available for this Lab yet.</InfoNote></InspectorSection>}
    />
  );
}

export function App() {
  const {
    project,
    loaded,
    saveStatus,
    lastSavedAt,
    storageError,
    toasts,
    ui,
    updateProject,
    setMode,
    navigate,
    setUi,
    toggleInspector,
    saveNow,
    dismissToast
  } = useStore();
  const previousNarrow = useRef(typeof window !== 'undefined' ? window.innerWidth < 1120 : false);

  useEffect(() => {
    const onResize = () => {
      const narrow = window.innerWidth < 1120;
      if (narrow && !previousNarrow.current) {
        setUi({ inspectorOpen: false });
      }
      previousNarrow.current = narrow;
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [setUi]);

  useEffect(() => {
    const lab = LABS.find((l) => l.id === project.openLab);
    document.title = `${lab?.title ?? 'Silicon Studio'} · Silicon Studio`;
  }, [project.openLab]);

  if (!loaded) {
    return (
      <div className="splash">
        <SiliconMark size={44} />
        <div className="splash-title">Silicon Studio</div>
        <div className="spinner" />
        <div className="splash-sub">Opening your local workbench</div>
      </div>
    );
  }

  const saveLabel =
    saveStatus === 'saving' ? 'Saving…' : saveStatus === 'error' ? 'Save failed' : formatSavedAt(lastSavedAt);

  const renderLab = () => {
    switch (project.openLab) {
      case 'atomic':
        return <AtomicLab />;
      case 'semiconductor':
        return <SemiconductorLab />;
      case 'transistor':
        return <TransistorLab />;
      case 'logic':
        return <LogicLab />;
      case 'digital':
        return <DigitalLab />;
      case 'components':
        return <CpuComponentsLab />;
      case 'cpu':
        return <CpuLab />;
      case 'programming':
        return <ProgrammingLab />;
      default:
        return <PlaceholderLab labId={project.openLab} />;
    }
  };

  return (
    <div className={`app-shell ${project.settings.reducedMotion ? 'reduce-motion' : ''}`}>
      <header className="topbar">
        <div className="brand">
          <SiliconMark size={28} />
          <div className="brand-text">
            <span className="brand-name">Silicon Studio</span>
            <span className="brand-sub">Atoms → CPU</span>
          </div>
        </div>

        <div className="topbar-project">
          <label className="topbar-project-label" htmlFor="project-name">Project</label>
          <input
            id="project-name"
            className="project-input"
            aria-label="Project name"
            value={project.name}
            maxLength={100}
            onChange={(event) =>
              updateProject((current) => ({
                ...current,
                name: event.target.value
              }))
            }
          />
        </div>

        <div className="mode-switch" role="group" aria-label="Learning mode">
          {(['story', 'sandbox', 'challenge'] as const).map((mode) => (
            <button
              key={mode}
              className={`mode-btn ${project.mode === mode ? 'active' : ''}`}
              onClick={() => setMode(mode)}
              aria-pressed={project.mode === mode}
            >
              <span className="mode-dot" />
              <span className="mode-label-full">{mode === 'story' ? 'Story' : mode === 'sandbox' ? 'Sandbox' : 'Challenge'}</span>
              <span className="mode-label-short">{mode === 'story' ? 'Story' : mode === 'sandbox' ? 'Sand' : 'Chal'}</span>
            </button>
          ))}
        </div>

        <div className="topbar-spacer" />

        <button
          className={`save-status ${saveStatus}`}
          onClick={() => { void saveNow(); }}
          title={storageError ?? 'Project autosaves to local IndexedDB. Click to save now.'}
          aria-label={saveLabel}
        >
          <span className="save-dot" />
          <span className="save-status-label">{saveLabel}</span>
        </button>

        <div className="topbar-actions">
          <button
            className={`icon-btn ${ui.inspectorOpen ? 'active' : ''}`}
            onClick={toggleInspector}
            aria-label={ui.inspectorOpen ? 'Collapse inspector' : 'Open inspector'}
            aria-pressed={ui.inspectorOpen}
            title="Toggle inspector"
          >
            <Icon name="panels" />
          </button>
          <button className="btn btn-secondary" onClick={() => setUi({ libraryOpen: true })} aria-label="Open Library">
            <Icon name="library" size={15} />
            <span className="btn-label">Library</span>
          </button>
        </div>
      </header>

      {storageError && (
        <div className="storage-banner" role="status">
          <Icon name="warning" size={14} /> Local storage issue: {storageError}
        </div>
      )}

      <div className="app-body">
        <nav className="rail" aria-label="Labs">
          <span className="rail-label">Labs</span>
          <div className="rail-list">
            {LABS.map((lab) => {
              const active = project.openLab === lab.id;
              const complete = project.progress.completed.includes(lab.id);
              return (
                <button
                  key={lab.id}
                  className={`rail-item ${active ? 'active' : ''}`}
                  onClick={() => navigate(lab.id)}
                  aria-current={active ? 'page' : undefined}
                  title={lab.title}
                >
                  <span className="rail-number">{lab.number}</span>
                  <span className="rail-text">
                    <span className="rail-title">{lab.title}</span>
                    <span className="rail-short">{lab.short}</span>
                  </span>
                  {complete && <span className="rail-check"><Icon name="check" size={13} /></span>}
                </button>
              );
            })}
          </div>
          <div className="rail-foot">
            <span className="rail-progress-copy">
              {project.progress.completed.length} of 8 Labs saved as complete
            </span>
            <div className="rail-progress-track" aria-hidden="true">
              <div
                className="rail-progress-fill"
                style={{ width: `${(project.progress.completed.length / 8) * 100}%` }}
              />
            </div>
          </div>
        </nav>

        <main className="main-column" key={`lab-${project.openLab}-${ui.labReloadToken}`}>{renderLab()}</main>
      </div>

      <LibraryModal />
      <ChallengeCenter />

      <div className="toast-stack" aria-live="polite">
        {toasts.map((toast) => (
          <div key={toast.id} className={`toast toast-${toast.tone}`}>
            <Icon
              name={toast.tone === 'success' ? 'check' : toast.tone === 'error' || toast.tone === 'warning' ? 'warning' : 'info'}
              size={15}
            />
            <span>{toast.message}</span>
            <button className="icon-btn" onClick={() => dismissToast(toast.id)} aria-label="Dismiss message">
              <Icon name="close" size={13} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
