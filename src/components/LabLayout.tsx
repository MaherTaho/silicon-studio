import { useEffect, type ReactNode } from 'react';
import { LABS, type LabId } from '../model/types';
import { STORIES } from '../model/stories';
import { useStore, type InspectorTab } from '../state/StoreContext';
import { Icon } from '../ui/Icon';
import { StoryBrief } from './StoryBrief';
import { ChallengeBar } from './ChallengeBar';
import { TraceDrawer } from './TraceDrawer';

const TAGLINES: Record<LabId, string> = {
  atomic: 'Start with one silicon ion. Add an electron to make the atom neutral.',
  semiconductor: 'Share valence electrons in a crystal, then introduce donor or acceptor dopants.',
  transistor: 'Assemble a planar MOSFET and test how the gate controls a channel.',
  logic: 'Wire saved transistors into CMOS gates and derive truth tables from connectivity.',
  digital: 'Combine gates into adders, multiplexers and clocked storage.',
  components: 'Build and test the ALU, registers and memory that become a CPU.',
  cpu: 'Run an 8-bit program and inspect every active path inside the datapath.',
  programming: 'Write, assemble, load and step small accumulator programs.'
};

const TAB_LABELS: Record<InspectorTab, string> = {
  properties: 'Properties',
  tests: 'Tests',
  energy: 'Energy'
};

export function LabLayout({
  lab,
  center,
  properties,
  tests,
  energy,
  trace
}: {
  lab: LabId;
  center: ReactNode;
  properties: ReactNode;
  tests: ReactNode;
  energy: ReactNode;
  trace?: { title: string; subtitle?: string; content: ReactNode };
}) {
  const { project, ui, setUi, setInspectorTab, toggleInspector, markVisited } = useStore();
  const labInfo = LABS.find((l) => l.id === lab);
  const mode = project.mode;
  const tabContent = ui.inspectorTab === 'properties' ? properties : ui.inspectorTab === 'tests' ? tests : energy;

  useEffect(() => {
    markVisited(lab);
    // markVisited is stable; only a Lab change should record a visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lab]);

  if (!labInfo) return null;

  return (
    <div className="lab-view">
      <header className="lab-head">
        <div className="lab-heading">
          <span className="lab-number">{labInfo.number}</span>
          <div>
            <h1>{labInfo.title}</h1>
            <p>{mode === 'story' ? TAGLINES[lab] : mode === 'sandbox' ? 'Sandbox: every example and saved definition is available. Build freely.' : STORIES[lab].mission}</p>
          </div>
        </div>
        <div className="lab-head-tools">
          {mode === 'story' ? (
            <StoryBrief lab={lab} />
          ) : mode === 'challenge' ? (
            <ChallengeBar />
          ) : (
            <div className="brief sandbox-brief">
              <span className="brief-kicker"><Icon name="layers" size={14} /> Sandbox</span>
              <span className="brief-mission">Built-in examples and your Library are unlocked. Nothing here forces the earlier Labs to be complete.</span>
            </div>
          )}
        </div>
      </header>

      <div className={`lab-grid ${ui.inspectorOpen ? 'has-inspector' : 'no-inspector'}`}>
        <div className="experiment-area">{center}</div>
        {ui.inspectorOpen && (
          <>
            <div
              className="inspector-scrim"
              onClick={() => setUi({ inspectorOpen: false })}
              aria-hidden="true"
            />
            <aside className="inspector" aria-label="Lab inspector">
              <div className="inspector-top">
                <div className="inspector-tabs" role="tablist" aria-label="Inspector sections">
                  {(Object.keys(TAB_LABELS) as InspectorTab[]).map((tab) => (
                    <button
                      key={tab}
                      role="tab"
                      aria-selected={ui.inspectorTab === tab}
                      className={`inspector-tab ${ui.inspectorTab === tab ? 'active' : ''}`}
                      onClick={() => setInspectorTab(tab)}
                    >
                      {TAB_LABELS[tab]}
                    </button>
                  ))}
                </div>
                <button
                  className="icon-btn inspector-close"
                  onClick={toggleInspector}
                  aria-label="Close inspector panel"
                >
                  <Icon name="panels" />
                </button>
              </div>
              <div className="inspector-body" role="tabpanel">
                {tabContent}
              </div>
            </aside>
          </>
        )}
      </div>

      {trace && (
        <TraceDrawer title={trace.title} subtitle={trace.subtitle}>
          {trace.content}
        </TraceDrawer>
      )}
    </div>
  );
}

export function InspectorSection({
  title,
  children,
  actions,
  className
}: {
  title?: string;
  children: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <section className={`inspector-section ${className ?? ''}`}>
      {(title || actions) && (
        <div className="inspector-section-head">
          {title && <h3>{title}</h3>}
          {actions && <div className="inspector-section-actions">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function EmptyState({
  icon,
  title,
  children,
  action
}: {
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      {icon && <div className="empty-icon">{icon}</div>}
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function Badge({
  children,
  tone = 'neutral'
}: {
  children: ReactNode;
  tone?: 'neutral' | 'mint' | 'amber' | 'coral' | 'blue';
}) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

export function Metric({
  label,
  value,
  hint
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
}) {
  return (
    <div className="metric">
      <span className="metric-label">{label}</span>
      <span className="metric-value">{value}</span>
      {hint && <span className="metric-hint">{hint}</span>}
    </div>
  );
}

export function InfoNote({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'good' | 'warn' | 'bad' }) {
  return (
    <div className={`info-note info-${tone}`}>
      <Icon name={tone === 'bad' || tone === 'warn' ? 'warning' : tone === 'good' ? 'check' : 'info'} size={14} />
      <div>{children}</div>
    </div>
  );
}
