import type { ReactNode } from 'react';
import { useStore } from '../state/StoreContext';
import { Icon } from '../ui/Icon';

export function TraceDrawer({
  title,
  subtitle,
  children
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  const { ui, setUi } = useStore();
  return (
    <section className={`trace-drawer ${ui.traceOpen ? 'is-open' : ''}`} aria-label="Execution trace">
      <button
        className="trace-head"
        onClick={() => setUi({ traceOpen: !ui.traceOpen })}
        aria-expanded={ui.traceOpen}
      >
        <span className="trace-title">
          <Icon name="activity" size={15} /> {title}
        </span>
        {subtitle && <span className="trace-subtitle">{subtitle}</span>}
        <span className="trace-toggle">
          {ui.traceOpen ? 'Collapse' : 'Expand'} <Icon name={ui.traceOpen ? 'chevron-down' : 'chevron-right'} size={14} />
        </span>
      </button>
      {ui.traceOpen && <div className="trace-body">{children}</div>}
    </section>
  );
}
