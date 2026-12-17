import { useMemo } from 'react';
import { CHALLENGES } from '../model/stories';
import { challengeCheck, createChallengeStarterDraft, simulateHoldChallenge } from '../model/challenge';
import { currentCpuReport } from '../model/cpuBenchmark';
import { compareEnergy, formatEnergy } from '../model/energy';
import type { ChallengeId } from '../model/types';
import { useStore } from '../state/StoreContext';
import { Dialog } from '../ui/Dialog';
import { Icon } from '../ui/Icon';
import { Badge, InfoNote } from './LabLayout';

function statusTone(status: 'idle' | 'running' | 'passed' | 'failed'): 'neutral' | 'amber' | 'mint' | 'coral' {
  if (status === 'passed') return 'mint';
  if (status === 'failed') return 'amber';
  if (status === 'running') return 'amber';
  return 'neutral';
}

function statusText(status: 'idle' | 'running' | 'passed' | 'failed'): string {
  if (status === 'passed') return 'Passed';
  if (status === 'failed') return 'Needs work';
  if (status === 'running') return 'Running';
  return 'Not started';
}

export function ChallengeCenter() {
  const { project, ui, setUi, updateProject, navigate, setInspectorTab, setMode, reloadLab, toast } = useStore();
  const open = ui.challengesOpen;
  const checks = useMemo(
    () =>
      Object.fromEntries(
        (['nand-xor', 'hold-three', 'energy-budget'] as ChallengeId[]).map((id) => [id, challengeCheck(project, id)])
      ) as Record<ChallengeId, ReturnType<typeof challengeCheck>>,
    [project]
  );
  const holdSimulation = useMemo(() => simulateHoldChallenge(), []);
  const currentReport = useMemo(() => currentCpuReport(project), [project]);
  const energyComparison =
    project.energy.baseline && currentReport ? compareEnergy(project.energy.baseline, currentReport) : undefined;

  const openNandBench = () => {
    const activeSame = project.workbench.challenge === 'nand-xor';
    const current = project.workbench.digital.design;
    const hasWork =
      activeSame &&
      current.targetGate === 'XOR' &&
      current.parts.some((part) => part.type === 'logic-gate');
    const starter = createChallengeStarterDraft();
    const nextDigital = hasWork
      ? project.workbench.digital
      : { design: starter, origin: 'draft' as const, dirty: true };
    setMode('challenge');
    updateProject((currentProject) => ({
      ...currentProject,
      openLab: 'digital',
      mode: 'challenge',
      progress: {
        ...currentProject.progress,
        visited: currentProject.progress.visited.includes('digital')
          ? currentProject.progress.visited
          : [...currentProject.progress.visited, 'digital']
      },
      workbench: {
        ...currentProject.workbench,
        challenge: 'nand-xor',
        digital: nextDigital
      }
    }));
    setUi({ challengesOpen: false });
    reloadLab();
    toast('Four-NAND XOR challenge opened in the Digital Lab. Use exactly four NAND blocks.', 'info');
  };

  const openEnergyBench = () => {
    setMode('challenge');
    updateProject((current) => ({
      ...current,
      openLab: 'cpu',
      mode: 'challenge',
      progress: {
        ...current.progress,
        visited: current.progress.visited.includes('cpu') ? current.progress.visited : [...current.progress.visited, 'cpu']
      },
      workbench: {
        ...current.workbench,
        challenge: 'energy-budget',
        inspect: { fromCpu: false }
      }
    }));
    setInspectorTab('energy');
    setUi({ challengesOpen: false });
    toast(
      project.energy.baseline
        ? 'Energy comparison ready. Change the ALU or its parameters and compare against the saved baseline.'
        : 'Save a CPU baseline in the Energy tab, then change the ALU and compare.',
      'info'
    );
  };

  const setActive = (id: ChallengeId) => {
    updateProject((current) => ({
      ...current,
      mode: 'challenge',
      workbench: { ...current.workbench, challenge: id }
    }));
  };

  return (
    <Dialog
      open={open}
      title="Challenge Center"
      subtitle="Measurable goals with automated checks. Challenges are optional and never gate the other Labs."
      onClose={() => setUi({ challengesOpen: false })}
      size="lg"
      footer={<button className="btn btn-secondary" onClick={() => setUi({ challengesOpen: false })}>Close</button>}
    >
      <div className="challenge-center">
        <InfoNote>
          Switch the top-bar mode to <strong>Challenge</strong> to see the active challenge in the Lab header. Each check below is
          recomputed from the current project state.
        </InfoNote>
        {CHALLENGES.map((meta) => {
          const check = checks[meta.id];
          const active = project.workbench.challenge === meta.id;
          return (
            <article key={meta.id} className={`challenge-card ${check.status} ${active ? 'is-active' : ''}`}>
              <header className="challenge-card-head">
                <div className="challenge-number">{meta.number}</div>
                <div className="challenge-card-copy">
                  <span className="eyebrow">Challenge {meta.number} · {meta.lab === 'cpu' ? 'CPU Lab' : 'Digital Lab'}</span>
                  <h3>{meta.title}</h3>
                  <p>{meta.goal}</p>
                </div>
                <div className="challenge-card-status">
                  <Badge tone={statusTone(check.status)}>{statusText(check.status)}</Badge>
                  {active && <Badge tone="amber">Active</Badge>}
                </div>
              </header>
              <p className="challenge-detail">{meta.detail}</p>
              <div className={`challenge-check ${check.status}`}>
                <span className="check-label"><Icon name={check.passed ? 'check' : 'activity'} size={14} /> Automated check</span>
                <p>{check.detail}</p>
              </div>

              {meta.id === 'hold-three' && (
                <details className="challenge-evidence">
                  <summary>See the simulated proof · {holdSimulation.sequence.map((value) => (value ? '1' : '0')).join(' / ')}</summary>
                  <div className="hold-sequence" aria-label="Stored value after each clock pulse">
                    {holdSimulation.sequence.map((value, index) => (
                      <span key={index} className={value ? 'on' : ''}>
                        pulse {index + 1}
                        <strong>{value ? '1' : '0'}</strong>
                      </span>
                    ))}
                  </div>
                  <ol className="hold-event-list">
                    {holdSimulation.eventLog.map((event) => <li key={event}>{event}</li>)}
                  </ol>
                </details>
              )}

              {meta.id === 'energy-budget' && project.energy.baseline && currentReport && (
                <div className="challenge-energy-summary">
                  <div>
                    <span>Baseline</span>
                    <strong>{formatEnergy(project.energy.baseline.report.totalEnergyJ)}</strong>
                  </div>
                  <div>
                    <span>Current</span>
                    <strong>{formatEnergy(currentReport.totalEnergyJ)}</strong>
                  </div>
                  <div>
                    <span>Comparison</span>
                    <strong>{energyComparison ? energyComparison.verdict.replace('-', ' ') : '—'}</strong>
                  </div>
                  {energyComparison && <p>{energyComparison.message}</p>}
                </div>
              )}

              <div className="challenge-card-actions">
                {meta.id === 'nand-xor' && (
                  <button className="btn btn-primary btn-small" onClick={openNandBench}>
                    <Icon name="gate" size={14} /> {check.passed ? 'Open completed challenge' : 'Open Digital Lab bench'}
                  </button>
                )}
                {meta.id === 'hold-three' && (
                  <>
                    <button className="btn btn-primary btn-small" onClick={() => { void setActive('hold-three'); toast('Hold challenge is demonstrated by the automated clock sequence in this card.', 'info'); }}>
                      <Icon name="clock" size={14} /> Activate hold check
                    </button>
                  </>
                )}
                {meta.id === 'energy-budget' && (
                  <button className="btn btn-primary btn-small" onClick={openEnergyBench}>
                    <Icon name="bolt" size={14} /> Open CPU Energy tab
                  </button>
                )}
                <button className="btn btn-secondary btn-small" onClick={() => setActive(meta.id)} disabled={active}>
                  {active ? 'Active challenge' : 'Set active without opening'}
                </button>
                <button
                  className="btn btn-ghost btn-small"
                  onClick={() => {
                    if (meta.id === 'nand-xor') navigate('digital');
                    if (meta.id === 'energy-budget') navigate('cpu');
                    if (meta.id === 'hold-three') navigate('digital');
                    setUi({ challengesOpen: false });
                  }}
                >
                  View Lab
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </Dialog>
  );
}
