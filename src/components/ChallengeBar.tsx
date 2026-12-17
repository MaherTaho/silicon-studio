import { CHALLENGES } from '../model/stories';
import { challengeCheck } from '../model/challenge';
import { useStore } from '../state/StoreContext';
import { Icon } from '../ui/Icon';

export function ChallengeBar() {
  const { project, setUi, updateProject } = useStore();
  const activeId = project.workbench.challenge;
  const active = CHALLENGES.find((c) => c.id === activeId);
  const check = activeId ? challengeCheck(project, activeId) : undefined;

  return (
    <section className="brief challenge-brief" aria-label="Challenge">
      <span className="brief-kicker">
        <Icon name="bolt" size={14} /> Challenge
      </span>
      {active && check ? (
        <>
          <span className="brief-mission">
            {active.number} · {active.title}
          </span>
          <span className={`challenge-pill ${check.status}`}>
            <Icon name={check.passed ? 'check' : 'activity'} size={13} />
            {check.status === 'passed' ? 'Passed' : check.status === 'idle' ? 'Not started' : 'Needs work'}
          </span>
          <span className="challenge-goal">{active.goal}</span>
        </>
      ) : (
        <span className="brief-mission">Choose a measurable goal and run its automated check.</span>
      )}
      <div className="challenge-actions">
        {activeId && (
          <button
            className="btn btn-ghost btn-small"
            onClick={() => updateProject((p) => ({ ...p, workbench: { ...p.workbench, challenge: null } }))}
          >
            Clear
          </button>
        )}
        <button className="btn btn-secondary btn-small" onClick={() => setUi({ challengesOpen: true })}>
          Challenge center <Icon name="arrow-right" size={14} />
        </button>
      </div>
    </section>
  );
}
