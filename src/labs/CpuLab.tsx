import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CpuDiagram } from '../components/CpuDiagram';
import { Badge, InfoNote, InspectorSection, LabLayout, Metric } from '../components/LabLayout';
import { Dialog } from '../ui/Dialog';
import { Icon } from '../ui/Icon';
import {
  CPU_ALL_ROUTES,
  CPU_NO_ROUTES,
  ROUTE_KEYS,
  ROUTE_META,
  createCpuState,
  programFingerprint,
  stepCpu
} from '../model/cpu';
import {
  cpuDesignSummary,
  cpuStepConfig,
  currentCpuReport,
  currentProgramBytes,
  resolveCpuComponents
} from '../model/cpuBenchmark';
import { allComponents, findComponent, refFromComponent } from '../model/catalog';
import { compareEnergy, formatEnergy, formatPower } from '../model/energy';
import { DEFAULT_PROGRAM_BYTES, instructionText } from '../model/assembler';
import { challengeCheck } from '../model/challenge';
import type {
  ArtifactRef,
  ComponentKind,
  CpuExecutionRecord,
  CpuPhase,
  CpuRouting,
  CpuSlotId,
  CpuState
} from '../model/types';
import { binary, formatSI, hex } from '../model/util';
import { useStore } from '../state/StoreContext';
import { getCpuSession, setCpuSession } from '../state/cpuSession';

type BlockId = 'ACC' | 'PC' | 'IR' | 'ALU' | 'RAM';
type RouteKey = keyof CpuRouting;

const SLOT_INFO: Array<{ slot: CpuSlotId; kind: ComponentKind | 'register'; width: 1 | 4 | 8; label: string }> = [
  { slot: 'alu', kind: 'alu', width: 8, label: 'ALU' },
  { slot: 'accumulator', kind: 'register', width: 8, label: 'Accumulator register' },
  { slot: 'pc', kind: 'pc', width: 4, label: 'Program counter' },
  { slot: 'decoder', kind: 'decoder', width: 4, label: 'Instruction decoder' },
  { slot: 'control', kind: 'control', width: 4, label: 'Control unit' },
  { slot: 'rom', kind: 'rom', width: 8, label: 'Instruction ROM' },
  { slot: 'ram', kind: 'ram', width: 8, label: 'Data RAM' }
];

const BLOCK_SLOT: Record<BlockId, CpuSlotId> = {
  ACC: 'accumulator',
  PC: 'pc',
  IR: 'decoder',
  ALU: 'alu',
  RAM: 'ram'
};

const PHASES: Array<{ phase: CpuPhase; title: string }> = [
  { phase: 'fetch', title: 'Fetch' },
  { phase: 'decode', title: 'Decode' },
  { phase: 'execute', title: 'Execute' },
  { phase: 'writeback', title: 'Write-back' }
];

function cpuDesignKey(project: ReturnType<typeof useStore>['project']): string {
  const routing = ROUTE_KEYS.map((key) => `${key}:${project.cpu.routing[key] ? 1 : 0}`).join('');
  const slots = SLOT_INFO.map(({ slot }) => {
    const ref = project.cpu.slots[slot];
    return `${slot}:${ref.id}@${ref.revision}`;
  }).join('|');
  return `${project.cpu.mode}|${routing}|${slots}|${programFingerprint(currentProgramBytes(project))}`;
}

function routesForWhy(block: BlockId, record: CpuExecutionRecord | undefined): RouteKey[] {
  if (!record) return [];
  switch (block) {
    case 'ACC':
      if (record.opcode === 0x1) return record.control.writeAcc ? ['immToAcc', 'controlToAcc'] : ['immToAcc', 'controlToAcc'];
      if (record.opcode === 0x2 || record.opcode === 0x3) return ['accToAlu', 'immToAlu', 'aluToAcc', 'controlToAcc'];
      if (record.opcode === 0x5) return ['irToRamAddr', 'ramToAcc', 'controlToAcc'];
      return [];
    case 'PC':
      return ['controlToPc'];
    case 'IR':
      return ['pcToRom', 'romToIr', 'irToDecoder'];
    case 'ALU':
      return ['accToAlu', 'immToAlu', 'aluToAcc', 'flagsToControl'];
    case 'RAM':
      if (record.opcode === 0x4) return ['irToRamAddr', 'accToRam', 'controlToRamWrite'];
      if (record.opcode === 0x5) return ['irToRamAddr', 'ramToAcc'];
      return [];
  }
}

function whyTitle(block: BlockId, bit: number, value: boolean): string {
  const name =
    block === 'ACC' ? 'accumulator' : block === 'PC' ? 'program counter' : block === 'IR' ? 'instruction register' : block === 'ALU' ? 'ALU result' : 'RAM byte';
  return `Why is ${name} bit ${bit} equal to ${value ? '1' : '0'}?`;
}

function blockValueFromState(block: BlockId, state: CpuState, record: CpuExecutionRecord | undefined, ramAddress: number): number {
  switch (block) {
    case 'ACC':
      return state.acc;
    case 'PC':
      return state.pc;
    case 'IR':
      return record?.ir ?? 0;
    case 'ALU':
      return record?.aluResult ?? 0;
    case 'RAM':
      return state.ram[ramAddress] ?? 0;
  }
}

function BitButtons({
  block,
  label,
  value,
  width,
  onAsk
}: {
  block: BlockId;
  label: string;
  value: number;
  width: number;
  onAsk: (block: BlockId, bit: number, value: boolean) => void;
}) {
  const bits = Array.from({ length: width }, (_, index) => index).reverse();
  return (
    <div className={`bit-probe-row bit-probe-${block.toLowerCase()}`}>
      <div className="bit-probe-label">
        <span>{label}</span>
        <strong>{hex(value, Math.ceil(width / 4))}</strong>
      </div>
      <div className="bit-probe-buttons" role="group" aria-label={`${label} bits. Click a bit to ask why.`}>
        {bits.map((bit) => {
          const isHigh = ((value >> bit) & 1) === 1;
          return (
            <button
              key={bit}
              className={`probe-bit ${isHigh ? 'on' : ''}`}
              onClick={() => onAsk(block, bit, isHigh)}
              aria-label={`Ask why ${label} bit ${bit} is ${isHigh ? '1' : '0'}`}
            >
              <small>{bit}</small>
              <strong>{isHigh ? '1' : '0'}</strong>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function CpuLab() {
  const {
    project,
    updateProject,
    toast,
    navigate,
    setInspectorTab,
    setUi
  } = useStore();
  const programBytes = useMemo(() => currentProgramBytes(project), [project]);
  const hasProgram = programBytes.length > 0;
  const designKey = useMemo(() => cpuDesignKey(project), [project]);
  const components = useMemo(() => resolveCpuComponents(project), [project]);
  const componentsReady = !!components;
  const energyReport = useMemo(
    () => (hasProgram ? currentCpuReport(project) : undefined),
    [hasProgram, project]
  );
  const baseline = project.energy.baseline;
  const comparison = baseline && energyReport ? compareEnergy(baseline, energyReport) : undefined;
  const challenge =
    project.workbench.challenge === 'energy-budget' ? challengeCheck(project, 'energy-budget') : undefined;

  const [restoredSession] = useState(() => getCpuSession(designKey));
  const [cpuState, setCpuState] = useState<CpuState>(() => restoredSession?.state ?? createCpuState());
  const [lastRecord, setLastRecord] = useState<CpuExecutionRecord | undefined>(restoredSession?.lastRecord);
  const [history, setHistory] = useState<CpuExecutionRecord[]>(restoredSession?.history ?? []);
  const [selectedPhase, setSelectedPhase] = useState<CpuPhase>(restoredSession?.selectedPhase ?? 'execute');
  const [running, setRunning] = useState(false);
  const [whyBit, setWhyBit] = useState<{ block: BlockId; bit: number; value: boolean } | null>(null);
  const cpuStateRef = useRef(cpuState);
  cpuStateRef.current = cpuState;
  const initialKeyRef = useRef(designKey);

  const resetCpu = useCallback(() => {
    const fresh = createCpuState();
    cpuStateRef.current = fresh;
    setCpuState(fresh);
    setLastRecord(undefined);
    setHistory([]);
    setSelectedPhase('execute');
    setWhyBit(null);
    setRunning(false);
  }, []);

  useEffect(() => {
    setCpuSession({
      designKey,
      state: cpuState,
      history,
      lastRecord,
      selectedPhase
    });
  }, [designKey, cpuState, history, lastRecord, selectedPhase]);

  useEffect(() => {
    if (initialKeyRef.current === designKey) return;
    initialKeyRef.current = designKey;
    resetCpu();
  }, [designKey, resetCpu]);

  useEffect(() => {
    if (project.workbench.inspect.fromCpu) {
      updateProject((current) => ({
        ...current,
        workbench: {
          ...current.workbench,
          inspect: { ...current.workbench.inspect, fromCpu: false }
        }
      }));
    }
  }, [project.workbench.inspect.fromCpu, updateProject]);

  const stepOnce = useCallback(() => {
    if (!hasProgram || !componentsReady) {
      setRunning(false);
      return;
    }
    const current = cpuStateRef.current;
    if (current.halted || current.trapped) {
      setRunning(false);
      return;
    }
    const result = stepCpu(current, programBytes, cpuStepConfig(project));
    cpuStateRef.current = result.state;
    setCpuState(result.state);
    setLastRecord(result.record);
    setHistory((previous) => [...previous.slice(-255), result.record]);
    setSelectedPhase('execute');
    setWhyBit(null);
    if (result.state.halted || result.state.trapped) setRunning(false);
  }, [componentsReady, hasProgram, programBytes, project]);

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(stepOnce, 380);
    return () => window.clearInterval(timer);
  }, [running, stepOnce]);

  const canExecute = hasProgram && componentsReady && !cpuState.halted && !cpuState.trapped;
  const statusLabel = cpuState.trapped ? 'Trapped' : cpuState.halted ? 'Halted' : running ? 'Running' : 'Paused';
  const statusTone = cpuState.trapped ? 'coral' : cpuState.halted ? 'mint' : running ? 'amber' : 'neutral';

  const activeAddress = lastRecord ? lastRecord.pcBefore : cpuState.pc;
  const lastMemoryRecord = [...history].reverse().find((record) => record.opcode === 0x4 || record.opcode === 0x5);
  const ramAddress = lastMemoryRecord?.operand ?? 0;
  const ramValue = cpuState.ram[ramAddress] ?? 0;
  const irValue = lastRecord?.ir ?? 0;
  const aluValue = lastRecord?.aluResult ?? 0;
  const romWords = Array.from({ length: 16 }, (_, index) => programBytes[index] ?? 0);

  const whyRamAddress = whyBit?.block === 'RAM' ? ramAddress : 0;
  const whyDriverRecord = useMemo(() => {
    if (!whyBit) return undefined;
    switch (whyBit.block) {
      case 'ACC':
        return [...history].reverse().find((record) => record.writeEnable && record.destination === 'ACC') ?? lastRecord;
      case 'PC':
        return [...history].reverse().find((record) => record.writeEnable && record.destination === 'PC') ?? lastRecord;
      case 'IR':
        return lastRecord;
      case 'ALU':
        return [...history].reverse().find((record) => record.aluOperation !== 'NONE') ?? lastRecord;
      case 'RAM':
        return lastMemoryRecord ?? lastRecord;
    }
  }, [whyBit, history, lastMemoryRecord, lastRecord]);
  const whyRoutes = whyBit ? routesForWhy(whyBit.block, whyDriverRecord) : undefined;
  const whyBlock = whyBit ? BLOCK_SLOT[whyBit.block] : undefined;
  const whyValue = whyBit
    ? blockValueFromState(whyBit.block, cpuState, whyDriverRecord, whyRamAddress)
    : 0;
  const whyBefore = whyBit && whyDriverRecord
    ? blockValueFromState(whyBit.block, whyDriverRecord.stateBefore, whyDriverRecord, whyRamAddress)
    : undefined;
  const whyAfter = whyBit && whyDriverRecord
    ? blockValueFromState(whyBit.block, whyDriverRecord.stateAfter, whyDriverRecord, whyRamAddress)
    : undefined;

  const pauseForBit = (block: BlockId, bit: number, value: boolean) => {
    setRunning(false);
    setWhyBit({ block, bit, value });
  };

  const openSlotBench = (slot: CpuSlotId) => {
    setRunning(false);
    setWhyBit(null);
    const focusKind: ComponentKind = slot === 'accumulator' ? 'register' : slot;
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
        componentFocus: focusKind,
        inspect: { fromCpu: true, focus: slot }
      }
    }));
  };

  const openWhyComponent = (block: BlockId) => {
    openSlotBench(BLOCK_SLOT[block]);
  };

  const setCpuMode = (mode: 'reference' | 'blank') => {
    setRunning(false);
    updateProject((current) => ({
      ...current,
      cpu: {
        ...current.cpu,
        mode,
        routing: mode === 'reference' ? { ...CPU_ALL_ROUTES } : { ...CPU_NO_ROUTES }
      }
    }));
  };

  const toggleRoute = (key: RouteKey) => {
    setRunning(false);
    updateProject((current) => ({
      ...current,
      cpu: {
        ...current.cpu,
        mode: 'custom',
        routing: { ...current.cpu.routing, [key]: !current.cpu.routing[key] }
      }
    }));
  };

  const selectSlot = (slot: CpuSlotId, ref: ArtifactRef) => {
    setRunning(false);
    updateProject((current) => ({
      ...current,
      cpu: {
        ...current.cpu,
        slots: { ...current.cpu.slots, [slot]: ref }
      }
    }));
  };

  const updateCondition = (patch: Partial<{ voltageV: number; clockPeriodUs: number }>) => {
    updateProject((current) => ({
      ...current,
      energy: {
        ...current.energy,
        conditions: { ...current.energy.conditions, ...patch }
      }
    }));
  };

  const saveBaseline = () => {
    if (!energyReport) return;
    updateProject((current) => ({
      ...current,
      energy: {
        ...current.energy,
        baseline: {
          report: energyReport,
          fingerprint: energyReport.fingerprint ?? '',
          programHash: energyReport.programHash ?? '',
          savedAt: Date.now(),
          designSummary: cpuDesignSummary(current),
          conditions: { ...current.energy.conditions }
        }
      }
    }));
    toast('Saved the CPU benchmark baseline. Swap a component or wiring, then compare.', 'success');
  };

  const clearBaseline = () => {
    updateProject((current) => ({
      ...current,
      energy: { ...current.energy, baseline: undefined }
    }));
    toast('Cleared the CPU energy baseline.', 'info');
  };

  const slotOptions = (slot: CpuSlotId, kind: ComponentKind | 'register', width: number) => {
    const currentRef = project.cpu.slots[slot];
    const compatible = allComponents(project)
      .filter((component) => component.componentKind === kind && component.bitWidth === width)
      .map((component) => ({ ref: refFromComponent(component), def: component }));
    if (!compatible.some((option) => option.ref.id === currentRef.id && option.ref.revision === currentRef.revision)) {
      const pinned = findComponent(project, currentRef);
      if (pinned) compatible.unshift({ ref: { ...currentRef }, def: pinned });
    }
    return compatible;
  };

  const routesOpenCount = ROUTE_KEYS.filter((key) => !project.cpu.routing[key]).length;

  const programPanel = (
    <div className="cpu-program-card">
      <div className="cpu-card-head">
        <div>
          <span className="eyebrow">Program in ROM</span>
          <strong>{hasProgram ? `${programBytes.length} loaded word${programBytes.length === 1 ? '' : 's'}` : 'No program loaded'}</strong>
        </div>
        <button className="btn btn-secondary btn-small" onClick={() => navigate('programming')}>
          <Icon name="code" size={14} /> Open Programming Lab
        </button>
      </div>
      {hasProgram ? (
        <div className="cpu-program-list" role="table" aria-label="Loaded program words in ROM">
          {romWords.map((word, index) => (
            <div
              key={index}
              role="row"
              className={`cpu-program-row ${index === activeAddress ? 'active' : ''} ${index < programBytes.length ? '' : 'empty'}`}
            >
              <span className="prog-addr" role="cell">{hex(index, 1)}</span>
              <span className="prog-hex" role="cell">{hex(word)}</span>
              <span className="prog-binary" role="cell">{binary(word, 8)}</span>
              <span className="prog-asm" role="cell">{index < programBytes.length ? instructionText(word) : '—'}</span>
            </div>
          ))}
        </div>
      ) : (
        <p className="help-text">Program ROM is empty. Open the Programming Lab, assemble and Load a program, then return here.</p>
      )}
    </div>
  );

  const bitPanel = (
    <div className="cpu-bits-card">
      <div className="cpu-card-head">
        <div>
          <span className="eyebrow">Bit probe</span>
          <strong>Click a bit to ask “Why is this 1?”</strong>
        </div>
        <span className="cpu-card-note">
          {running ? 'Running — clicking pauses' : 'Paused · state preserved'}
        </span>
      </div>
      <div className="bit-probe-grid">
        <BitButtons block="ACC" label="Accumulator" value={cpuState.acc} width={8} onAsk={pauseForBit} />
        <BitButtons block="PC" label="Program counter" value={cpuState.pc} width={4} onAsk={pauseForBit} />
        <BitButtons block="IR" label="Instruction register" value={irValue} width={8} onAsk={pauseForBit} />
        <BitButtons block="ALU" label="ALU result" value={aluValue} width={8} onAsk={pauseForBit} />
        <BitButtons block="RAM" label={`RAM[${hex(ramAddress, 1)}]`} value={ramValue} width={8} onAsk={pauseForBit} />
      </div>
    </div>
  );

  const center = (
    <div className="lab-pane cpu-pane">
      <div className="cpu-toolbar">
        <div className="toolbar-group">
          <span className="toolbar-label">Workbench</span>
          <div className="segmented" role="group" aria-label="Workbench wiring preset">
            <button
              className={`segmented-btn ${project.cpu.mode === 'reference' ? 'active' : ''}`}
              onClick={() => setCpuMode('reference')}
              aria-pressed={project.cpu.mode === 'reference'}
            >
              Reference
            </button>
            <button
              className={`segmented-btn ${project.cpu.mode === 'blank' ? 'active' : ''}`}
              onClick={() => setCpuMode('blank')}
              aria-pressed={project.cpu.mode === 'blank'}
            >
              Blank
            </button>
          </div>
          {project.cpu.mode === 'custom' && <Badge tone="amber">Custom wiring</Badge>}
          {routesOpenCount > 0 && <Badge tone="coral">{routesOpenCount} open route{routesOpenCount === 1 ? '' : 's'}</Badge>}
        </div>
        <div className="toolbar-group cpu-run-controls">
          <button className="btn btn-secondary btn-small" onClick={() => { setRunning(false); stepOnce(); }} disabled={!canExecute || running}>
            <Icon name="step" size={14} /> Clock edge
          </button>
          {running ? (
            <button className="btn btn-danger btn-small" onClick={() => setRunning(false)}>
              <Icon name="pause" size={13} /> Pause
            </button>
          ) : (
            <button className="btn btn-primary btn-small" onClick={() => setRunning(true)} disabled={!canExecute}>
              <Icon name="play" size={13} /> Run
            </button>
          )}
          <button className="btn btn-ghost btn-small" onClick={resetCpu}>
            <Icon name="reset" size={14} /> Reset
          </button>
          <span className={`cpu-status-pill ${statusTone}`}><i /> {statusLabel}</span>
        </div>
      </div>

      {programBytes.length === 4 && programBytes.every((byte, index) => byte === DEFAULT_PROGRAM_BYTES[index]) && !cpuState.halted && !cpuState.trapped && history.length === 0 && (
        <InfoNote tone="neutral">
          The four-instruction first program is loaded. Clock it four times to reach ACC = 8, RAM[10] = 8 and HALT.
        </InfoNote>
      )}
      {!componentsReady && (
        <InfoNote tone="bad">
          One or more CPU component slots reference a missing definition revision. Fix the slots in Properties → Component slots
          before running.
        </InfoNote>
      )}
      {!hasProgram && (
        <InfoNote tone="warn">
          No program is loaded. Open the Programming Lab, assemble and Load a valid program, then return.
        </InfoNote>
      )}
      {project.cpu.mode === 'blank' && (
        <InfoNote tone="warn">
          Blank workbench: all 14 routes are open. Open Properties → Wiring and reconnect data and control paths, or choose Reference
          to restore the fully wired CPU.
        </InfoNote>
      )}

      {challenge && (
        <div className={`inline-challenge ${challenge.status}`}>
          <div>
            <span className="eyebrow">Challenge · Lower energy, same result</span>
            <strong>{challenge.goal}</strong>
            <p>{challenge.detail}</p>
          </div>
          <div className="inline-challenge-actions">
            <Badge tone={challenge.passed ? 'mint' : challenge.status === 'failed' ? 'amber' : 'neutral'}>
              {challenge.status === 'passed' ? 'Passed' : challenge.status === 'idle' ? 'Not started' : 'Needs work'}
            </Badge>
            <div className="challenge-inline-buttons">
              <button className="btn btn-secondary btn-small" onClick={() => setInspectorTab('energy')}>Energy tab</button>
              <button className="btn btn-ghost btn-small" onClick={() => setUi({ challengesOpen: true })}>Center</button>
            </div>
          </div>
        </div>
      )}

      <CpuDiagram
        state={cpuState}
        lastRecord={lastRecord}
        routing={project.cpu.routing}
        selectedPhase={selectedPhase}
        whyRoutes={whyRoutes}
        whyBlock={whyBlock}
        components={components}
        programBytes={programBytes}
        onOpenSlot={openSlotBench}
        activeRamAddress={ramAddress}
      />

      <div className="phase-commit-row">
        <div className="phase-strip" role="group" aria-label="Instruction phases">
          {PHASES.map(({ phase, title }) => {
            const detail = lastRecord?.phases.find((item) => item.phase === phase);
            return (
              <button
                key={phase}
                className={`phase-card ${selectedPhase === phase ? 'active' : ''}`}
                onClick={() => {
                  setWhyBit(null);
                  setSelectedPhase(phase);
                }}
                aria-pressed={selectedPhase === phase}
              >
                <span className="phase-index">{title}</span>
                <strong>{detail ? detail.title : title}</strong>
                <small>{detail ? detail.detail : 'Run a clock edge to inspect this phase.'}</small>
                <code>{detail ? detail.regs : '—'}</code>
              </button>
            );
          })}
        </div>
        <div className="commit-card">
          <span className="eyebrow">Committed instruction</span>
          {lastRecord ? (
            <>
              <div className="commit-title">
                <strong>{lastRecord.mnemonic}{[0x1, 0x2, 0x3, 0x4, 0x5, 0x6, 0x7].includes(lastRecord.opcode) ? ` ${lastRecord.operand}` : ''}</strong>
                <Badge tone={lastRecord.supported ? 'blue' : 'coral'}>{lastRecord.supported ? hex(lastRecord.ir) : 'TRAP'}</Badge>
              </div>
              <div className="commit-meta">
                <span>PC {hex(lastRecord.pcBefore, 1)} → {hex(lastRecord.pcAfter, 1)}</span>
                <span>ALU {lastRecord.aluOperation} · A {hex(lastRecord.aluA)} B {hex(lastRecord.aluB)} → {hex(lastRecord.aluResult)}</span>
                <span>Write enable {lastRecord.writeEnable ? '1' : '0'} · destination {lastRecord.destination}</span>
              </div>
            </>
          ) : (
            <>
              <div className="commit-title"><strong>No instruction committed</strong><Badge>idle</Badge></div>
              <div className="commit-meta"><span>ACC {hex(cpuState.acc)} · PC {hex(cpuState.pc, 1)}</span><span>Press Clock edge or Run.</span></div>
            </>
          )}
          {lastRecord && lastRecord.diagnostics.length > 0 && (
            <div className="commit-warning">
              <Icon name="warning" size={13} /> {lastRecord.diagnostics[0]}
            </div>
          )}
        </div>
      </div>

      <div className="cpu-lower-grid">
        {bitPanel}
        {programPanel}
      </div>

      <div className="cpu-program-status">
        <span>Program counter {hex(cpuState.pc, 1)}</span>
        <span>Accumulator {hex(cpuState.acc)}</span>
        <span>RAM[0xA] {hex(cpuState.ram[10] ?? 0)}</span>
        <span>Committed {history.length} instruction{history.length === 1 ? '' : 's'}</span>
      </div>
    </div>
  );

  const properties = (
    <>
      <InspectorSection title="CPU status">
        <div className="prop-grid">
          <Metric label="State" value={statusLabel} />
          <Metric label="PC" value={hex(cpuState.pc, 1)} />
          <Metric label="ACC" value={hex(cpuState.acc)} />
          <Metric label="HALT" value={cpuState.halted ? '1' : '0'} />
          <Metric label="TRAP" value={cpuState.trapped ? '1' : '0'} />
          <Metric label="Cycles" value={history.length} />
          <Metric label="RAM[10]" value={hex(cpuState.ram[10] ?? 0)} />
          <Metric label="Wiring" value={project.cpu.mode === 'reference' ? 'reference' : project.cpu.mode === 'blank' ? 'blank' : 'custom'} />
        </div>
        <p className="help-text">
          Reset clears ACC, PC, RAM and halt/trap while preserving the loaded program. One rising clock edge commits one instruction.
        </p>
      </InspectorSection>

      <InspectorSection title="Component slots">
        <div className="slot-list">
          {SLOT_INFO.map(({ slot, kind, width, label }) => {
            const currentRef = project.cpu.slots[slot];
            const options = slotOptions(slot, kind, width);
            const resolved = findComponent(project, currentRef);
            return (
              <div key={slot} className="slot-row">
                <div className="slot-row-head">
                  <label className="field-label" htmlFor={`cpu-slot-${slot}`}>{label}</label>
                  <button
                    className="btn btn-ghost btn-small slot-open"
                    onClick={() => openSlotBench(slot)}
                    title={`Open ${label} bench`}
                  >
                    Open <Icon name="inspect" size={13} />
                  </button>
                </div>
                <select
                  id={`cpu-slot-${slot}`}
                  className="select-input slot-select"
                  value={`${currentRef.id}@${currentRef.revision}`}
                  onChange={(event) => {
                    const option = options.find((candidate) => `${candidate.ref.id}@${candidate.ref.revision}` === event.target.value);
                    if (option) selectSlot(slot, option.ref);
                  }}
                >
                  {options.map((option) => (
                    <option key={`${option.ref.id}@${option.ref.revision}`} value={`${option.ref.id}@${option.ref.revision}`}>
                      {option.def.name} · rev {option.ref.revision}
                      {option.def.verified ? '' : ' · draft'}
                      {option.def.componentKind === 'alu' && option.def.operations && option.def.operations.add !== 'normal' ? ' · faulty' : ''}
                    </option>
                  ))}
                </select>
                {resolved && !resolved.verified && (
                  <span className="slot-warning"><Icon name="warning" size={12} /> Draft or deliberately faulty definition</span>
                )}
              </div>
            );
          })}
        </div>
        <p className="help-text">
          Compatible definitions keep this CPU’s bus widths (8 / 4 / 8). A CPU slot pins an exact revision; saving a newer revision
          does not silently replace it. The reference CPU keeps the ROM program and RAM data separate.
        </p>
      </InspectorSection>

      <InspectorSection title="Wiring">
        <div className="route-actions">
          <button className="btn btn-secondary btn-small" onClick={() => setCpuMode('reference')}>Use reference wiring</button>
          <button className="btn btn-ghost btn-small" onClick={() => setCpuMode('blank')}>Open all routes</button>
        </div>
        <div className="route-list">
          {ROUTE_KEYS.map((key) => {
            const connected = project.cpu.routing[key];
            return (
              <label key={key} className={`route-row ${connected ? '' : 'is-open'}`} title={ROUTE_META[key].description}>
                <input
                  type="checkbox"
                  checked={connected}
                  onChange={() => toggleRoute(key)}
                />
                <span>
                  <strong>{ROUTE_META[key].label}</strong>
                  <small>{connected ? 'connected' : 'open — diagnostic on use'}</small>
                </span>
              </label>
            );
          })}
        </div>
        <p className="help-text">
          Wiring routes are real connectivity in the educational CPU model. Toggling one off resets the runtime and produces wrong
          execution or explicit diagnostics. The datapath diagram highlights the routes used by the selected phase.
        </p>
      </InspectorSection>

      <InspectorSection title="Program">
        <div className="kv-list">
          <div><span>Loaded words</span><strong>{programBytes.length}</strong></div>
          <div><span>Bytes</span><strong>{programBytes.map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ') || '—'}</strong></div>
          <div><span>Loaded from</span><strong>{project.program.loaded?.source ? 'Assembler' : 'none'}</strong></div>
        </div>
        <p className="help-text">
          The reference encoding uses the upper nibble as opcode and the lower nibble as an unsigned immediate or address. Immediates
          are zero-extended. Reset keeps this loaded program.
        </p>
      </InspectorSection>
    </>
  );

  const defaultProgramTest =
    programBytes.length === DEFAULT_PROGRAM_BYTES.length &&
    programBytes.every((byte, index) => byte === DEFAULT_PROGRAM_BYTES[index]);
  const programTestPass =
    defaultProgramTest &&
    cpuState.halted &&
    cpuState.acc === 8 &&
    cpuState.ram[10] === 8 &&
    history.length === 4;
  const testsPanel = (
    <>
      <InspectorSection title="Automated checks">
        <div className="test-list">
          <div className={`test-row ${hasProgram ? 'pass' : 'fail'}`}>
            <span className="test-mark"><Icon name={hasProgram ? 'check' : 'close'} size={14} /></span>
            <div>
              <strong>Program loaded</strong>
              <p>{hasProgram ? `${programBytes.length} words in ROM.` : 'Open the Programming Lab and load a valid program.'}</p>
            </div>
          </div>
          <div className={`test-row ${componentsReady ? 'pass' : 'fail'}`}>
            <span className="test-mark"><Icon name={componentsReady ? 'check' : 'close'} size={14} /></span>
            <div>
              <strong>Component slots resolved</strong>
              <p>{componentsReady ? 'All seven slots resolve at their pinned revisions.' : 'One or more slot references are missing or incompatible.'}</p>
            </div>
          </div>
          <div className={`test-row ${routesOpenCount === 0 ? 'pass' : 'fail'}`}>
            <span className="test-mark"><Icon name={routesOpenCount === 0 ? 'check' : 'close'} size={14} /></span>
            <div>
              <strong>Wiring complete</strong>
              <p>{routesOpenCount === 0 ? 'All 14 routes are connected.' : `${routesOpenCount} route${routesOpenCount === 1 ? '' : 's'} open. Expect diagnostics or held state.`}</p>
            </div>
          </div>
          <div className={`test-row ${defaultProgramTest ? 'pass' : 'warn'}`}>
            <span className="test-mark"><Icon name={defaultProgramTest ? 'check' : 'info'} size={14} /></span>
            <div>
              <strong>First-program benchmark present</strong>
              <p>{defaultProgramTest ? 'LDI 5 · ADDI 3 · STA 10 · HALT is loaded.' : 'The loaded program is not the default benchmark. Energy comparison still uses the loaded program.'}</p>
            </div>
          </div>
          <div className={`test-row ${programTestPass ? 'pass' : 'warn'}`}>
            <span className="test-mark"><Icon name={programTestPass ? 'check' : 'clock'} size={14} /></span>
            <div>
              <strong>Four-pulse reference result</strong>
              <p>
                {programTestPass
                  ? 'HALT reached after 4 rising edges with ACC = 8 and RAM[10] = 8.'
                  : defaultProgramTest
                    ? 'Run four clock edges to verify ACC = 8, RAM[10] = 8 and HALT.'
                    : 'Load the default program to run this four-pulse observation.'}
              </p>
            </div>
          </div>
        </div>
      </InspectorSection>

      {lastRecord && lastRecord.diagnostics.length > 0 && (
        <InspectorSection title="Last instruction diagnostics">
          <div className="test-list">
            {lastRecord.diagnostics.map((diagnostic) => (
              <div key={diagnostic} className="test-row fail">
                <span className="test-mark"><Icon name="warning" size={14} /></span>
                <div><strong>Fault</strong><p>{diagnostic}</p></div>
              </div>
            ))}
          </div>
        </InspectorSection>
      )}

      <InspectorSection title="Instruction set">
        <div className="formula-box">
          <code>0x0 NOP · 0x1 LDI n · 0x2 ADDI n · 0x3 SUBI n</code>
          <code>0x4 STA a · 0x5 LDA a · 0x6 JMP a · 0x7 JZ a · 0xF HALT</code>
          <code>8-bit arithmetic wraps mod 256; addresses wrap mod 16</code>
          <code>one instruction commits per rising clock edge</code>
        </div>
      </InspectorSection>

      <InspectorSection title="Phase inspection">
        <p className="help-text">
          Fetch, decode, execute and write-back are inspectable phase cards. Clicking one highlights only the routes used in that
          phase. The last record also reports its ALU operation, write enable and destination.
        </p>
      </InspectorSection>
    </>
  );

  const energyPanel = (
    <>
      <InspectorSection title="Benchmark energy">
        {energyReport ? (
          <>
            <div className="prop-grid">
              <Metric label="Total energy" value={formatEnergy(energyReport.totalEnergyJ)} />
              <Metric label="Average power" value={formatPower(energyReport.averagePowerW)} />
              <Metric label="Switching" value={formatEnergy(energyReport.switchingEnergyJ)} />
              <Metric label="Leakage" value={formatEnergy(energyReport.leakageEnergyJ)} />
              <Metric label="Instructions" value={energyReport.instructionCount ?? 0} />
              <Metric label="Simulated time" value={formatSI(energyReport.durationS, 's')} />
              <Metric label="Transitions" value={energyReport.transitions} />
              <Metric label="Transistors" value={energyReport.transistorCount} />
              <Metric label="Area" value={`${energyReport.areaUnits} relative units`} />
              <Metric label="Critical path" value={energyReport.criticalPathNs ? `${energyReport.criticalPathNs.toFixed(1)} ns` : 'not available'} />
              <Metric label="Max frequency" value={energyReport.maxFrequencyHz ? formatSI(energyReport.maxFrequencyHz, 'Hz') : 'not available'} />
              <Metric label="Clock period" value={`${project.energy.conditions.clockPeriodUs} µs`} />
            </div>
            <p className="help-text">
              Deterministic benchmark from reset until HALT/TRAP or 512 instructions. Energy includes capacitive switching,
              leakage and any modeled steady conducting path; power is energy divided by simulated time.
            </p>
            <div className="energy-conditions">
              <label className="cond-field">
                <span>Supply voltage (V)</span>
                <input
                  type="number"
                  min={1}
                  max={5.5}
                  step={0.1}
                  value={project.energy.conditions.voltageV}
                  onChange={(event) => updateCondition({ voltageV: Math.max(0.5, Math.min(10, Number(event.target.value))) })}
                />
              </label>
              <label className="cond-field">
                <span>Clock period (µs)</span>
                <input
                  type="number"
                  min={0.1}
                  max={1000}
                  step={0.1}
                  value={project.energy.conditions.clockPeriodUs}
                  onChange={(event) => updateCondition({ clockPeriodUs: Math.max(0.01, Number(event.target.value)) })}
                />
              </label>
            </div>
            <div className="baseline-actions">
              <button className="btn btn-primary btn-small" onClick={saveBaseline} disabled={!energyReport}>
                <Icon name="save" size={14} /> Save baseline
              </button>
              {baseline && (
                <button className="btn btn-ghost btn-small" onClick={clearBaseline}>Clear</button>
              )}
            </div>
            {baseline && comparison && (
              <div className={`comparison-card ${comparison.verdict}`}>
                <span className="eyebrow">Comparison with baseline</span>
                <strong>
                  {comparison.verdict === 'better'
                    ? 'Lower energy with identical results'
                    : comparison.verdict === 'worse'
                      ? 'Higher energy with identical results'
                      : comparison.verdict === 'equal'
                        ? 'Identical results and equal energy'
                        : 'Comparison rejected — different results'}
                </strong>
                <p>{comparison.message}</p>
                {comparison.conditionDiffs.length > 0 && (
                  <ul className="assumption-list">
                    {comparison.conditionDiffs.map((line) => <li key={line}>{line}</li>)}
                  </ul>
                )}
                <div className="kv-list">
                  <div><span>Baseline</span><strong>{formatEnergy(baseline.report.totalEnergyJ)}</strong></div>
                  <div><span>Current</span><strong>{formatEnergy(energyReport.totalEnergyJ)}</strong></div>
                  <div><span>Delta</span><strong>{formatEnergy(comparison.energyDeltaJ)} ({comparison.energyPercent >= 0 ? '+' : ''}{comparison.energyPercent.toFixed(1)}%)</strong></div>
                </div>
              </div>
            )}
            {!baseline && (
              <InfoNote>
                Save a baseline, swap the ALU (or lower its teaching capacitance/leakage), and compare on the same loaded program and
                initial state. A different computational result is rejected as a performance claim.
              </InfoNote>
            )}
          </>
        ) : (
          <InfoNote tone="warn">Load a program in the Programming Lab to enable the deterministic energy benchmark.</InfoNote>
        )}
      </InspectorSection>

      {energyReport && (
        <InspectorSection title="Breakdown by component">
          <div className="energy-breakdown">
            {energyReport.components.map((row) => {
              const percent = energyReport.totalEnergyJ > 0 ? (row.switchingEnergyJ + row.leakageEnergyJ + row.conductingEnergyJ) / energyReport.totalEnergyJ * 100 : 0;
              const clickable = row.kind !== 'wires';
              return (
                <button
                  key={row.id}
                  className={`energy-row ${clickable ? 'clickable' : ''}`}
                  onClick={clickable ? () => openSlotBench(row.kind as CpuSlotId) : undefined}
                  disabled={!clickable}
                  title={clickable ? 'Open this component bench' : 'Clock and wiring pseudo-component'}
                >
                  <span className="energy-row-head">
                    <strong>{row.name}</strong>
                    <code>{formatEnergy(row.switchingEnergyJ + row.leakageEnergyJ + row.conductingEnergyJ)}</code>
                  </span>
                  <span className="energy-bar"><i style={{ width: `${Math.min(100, percent)}%` }} /></span>
                  <small>{row.transitions} rising bit events · {percent.toFixed(1)}% · {row.note}</small>
                </button>
              );
            })}
          </div>
          <p className="help-text">
            Each leaf row owns a disjoint physical net group; the hierarchy is counted once. Click a component to trace its cost back
            to its bench and network internals.
          </p>
        </InspectorSection>
      )}

      <InspectorSection title="Assumptions and formulas">
        <div className="formula-box">
          <code>E_switching = Σ C × V² × rising transitions</code>
          <code>E_leakage = V × I_leak × simulated time</code>
          <code>P_avg = (E_switch + E_leak) / elapsed time</code>
          <code>simulated time = committed instructions × clock period</code>
        </div>
        <ul className="assumption-list">
          {(energyReport?.assumptions ?? [
            'Capacitance, leakage, gate count and area are teaching parameters, not fabricated-chip measurements.',
            'CPU totals sum each physical component row once; parent and child totals are never added together.',
            'No steady supply-to-ground path is included for a correct CMOS design.'
          ]).map((assumption) => <li key={assumption}>{assumption}</li>)}
        </ul>
        {energyReport && energyReport.conditions.length > 0 && (
          <p className="help-text">{energyReport.conditions.join(' · ')}</p>
        )}
      </InspectorSection>
    </>
  );

  const traceContent = (
    <div className="cpu-trace">
      {history.length === 0 ? (
        <p className="trace-empty">No instruction has committed yet. Press Clock edge or Run.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>PC</th>
              <th>IR</th>
              <th>Instruction</th>
              <th>ALU</th>
              <th>Write</th>
              <th>ACC</th>
              <th>Faults</th>
            </tr>
          </thead>
          <tbody>
            {history.slice().reverse().map((record) => (
              <tr key={`${record.cycle}-${record.pcBefore}`} className={record.diagnostics.length > 0 ? 'trace-fault-row' : ''}>
                <td>{record.cycle + 1}</td>
                <td>{hex(record.pcBefore, 1)}</td>
                <td>{hex(record.ir)}</td>
                <td>{record.mnemonic}{[0x1, 0x2, 0x3, 0x4, 0x5, 0x6, 0x7].includes(record.opcode) ? ` ${record.operand}` : ''}</td>
                <td>{record.aluOperation === 'NONE' ? '—' : `${record.aluOperation} ${hex(record.aluResult)}`}</td>
                <td>{record.writeEnable ? record.destination : '—'}</td>
                <td>{hex(record.stateAfter.acc)}</td>
                <td>{record.diagnostics.length}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );

  // Why-bit dialog content
  const whyRoutesMeta = whyRoutes ?? [];
  const whyBlockName =
    whyBit?.block === 'ACC'
      ? 'accumulator'
      : whyBit?.block === 'PC'
        ? 'program counter'
        : whyBit?.block === 'IR'
          ? 'instruction register'
          : whyBit?.block === 'ALU'
            ? 'ALU result'
            : 'RAM';
  const whySummary = whyBit
    ? `The ${whyBlockName} holds ${hex(whyValue, whyBit.block === 'PC' ? 1 : 2)} (${binary(whyValue, whyBit.block === 'PC' ? 4 : 8)} binary). Bit ${whyBit.bit} is ${whyBit.value ? '1' : '0'}.`
    : '';
  const whyBitChanged =
    whyBefore !== undefined && whyAfter !== undefined && ((whyBefore >> (whyBit?.bit ?? 0)) & 1) !== ((whyAfter >> (whyBit?.bit ?? 0)) & 1);

  return (
    <>
      <LabLayout
        lab="cpu"
        center={center}
        properties={properties}
        tests={testsPanel}
        energy={energyPanel}
        trace={{ title: 'Execution trace', subtitle: 'one committed instruction per rising clock edge', content: traceContent }}
      />

      <Dialog
        open={whyBit !== null}
        title={whyBit ? whyTitle(whyBit.block, whyBit.bit, whyBit.value) : 'Bit probe'}
        subtitle="The datapath highlights the routes that drive or write this value."
        onClose={() => setWhyBit(null)}
        size="md"
        variant="side"
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => setWhyBit(null)}>Close</button>
            {whyBit && (
              <button className="btn btn-primary" onClick={() => openWhyComponent(whyBit.block)}>
                <Icon name="inspect" size={14} /> Open {whyBit.block === 'ACC' ? 'register' : whyBlockName} bench
              </button>
            )}
          </>
        }
      >
        {whyBit && (
          <div className="why-dialog">
            <div className={`why-bit-hero ${whyBit.value ? 'on' : ''}`}>
              <span className="eyebrow">{whyBlockName} · bit {whyBit.bit}</span>
              <strong>{whyBit.value ? '1' : '0'}</strong>
              <code>{hex(whyValue, whyBit.block === 'PC' ? 1 : 2)} · {binary(whyValue, whyBit.block === 'PC' ? 4 : 8)}</code>
            </div>
            <div className="why-copy">
              <p>{whySummary}</p>
              {whyDriverRecord ? (
                <p>
                  The instruction that last drove this value was <strong>{whyDriverRecord.mnemonic}</strong> at PC{' '}
                  <code>{hex(whyDriverRecord.pcBefore, 1)}</code> (cycle {whyDriverRecord.cycle + 1}), with IR{' '}
                  <code>{hex(whyDriverRecord.ir)}</code>.
                  {lastRecord && lastRecord.cycle !== whyDriverRecord.cycle
                    ? ` The latest committed instruction was ${lastRecord.mnemonic} (cycle ${lastRecord.cycle + 1}), which did not overwrite this bit.`
                    : ''}
                </p>
              ) : (
                <p>The CPU is at reset. Registers begin at zero; no instruction has committed yet.</p>
              )}
              {whyBitChanged ? (
                <p>
                  This bit <strong>changed from {((whyBefore ?? 0) >> whyBit.bit) & 1} to{' '}
                  {((whyAfter ?? 0) >> whyBit.bit) & 1}</strong> on that driving instruction.
                </p>
              ) : (
                whyBefore !== undefined && (
                  <p>The bit was {((whyBefore >> whyBit.bit) & 1)} before that instruction and {((whyAfter ?? 0) >> whyBit.bit) & 1} after it; it was held or written to the same level.</p>
                )
              )}
              {whyBit.block === 'ACC' && whyDriverRecord && (
                <p>
                  ACC destination: <strong>{whyDriverRecord.destination}</strong>, write enable{' '}
                  <strong>{whyDriverRecord.writeEnable ? '1' : '0'}</strong>.
                  {whyDriverRecord.aluOperation !== 'NONE'
                    ? ` The ALU performed ${whyDriverRecord.aluOperation} on A=${hex(whyDriverRecord.aluA)} and B=${hex(whyDriverRecord.aluB)}, producing ${hex(whyDriverRecord.aluResult)} (raw ${hex(whyDriverRecord.aluResultRaw)}).`
                    : whyDriverRecord.opcode === 0x1
                      ? ` LDI supplied the zero-extended immediate ${whyDriverRecord.operand}.`
                      : whyDriverRecord.opcode === 0x5
                        ? ` LDA read RAM[${hex(whyDriverRecord.operand, 1)}].`
                        : ' The instruction did not write the accumulator.'}
                </p>
              )}
              {whyBit.block === 'ALU' && whyDriverRecord && (
                <p>
                  Selected ALU operation <strong>{whyDriverRecord.aluOperation}</strong>; carry={whyDriverRecord.carry ? 1 : 0},
                  zero={whyDriverRecord.zero ? 1 : 0}, overflow={whyDriverRecord.overflow ? 1 : 0}. The raw result was{' '}
                  <code>{hex(whyDriverRecord.aluResultRaw)}</code>; write-back produced <code>{hex(whyDriverRecord.aluResult)}</code>.
                </p>
              )}
              {whyBit.block === 'PC' && whyDriverRecord && (
                <p>
                  Program counter moved from <code>{hex(whyDriverRecord.pcBefore, 1)}</code> to{' '}
                  <code>{hex(whyDriverRecord.pcAfter, 1)}</code>. Control → PC is{' '}
                  {project.cpu.routing.controlToPc ? 'connected' : 'OPEN'}; a jump/branch needs both the control path and (for JZ) the
                  zero flag path.
                </p>
              )}
              {whyBit.block === 'IR' && whyDriverRecord && (
                <p>
                  The instruction register holds the fetched ROM word from address <code>{hex(whyDriverRecord.pcBefore, 1)}</code>. PC → ROM
                  is {project.cpu.routing.pcToRom ? 'connected' : 'OPEN'} and ROM → IR is {project.cpu.routing.romToIr ? 'connected' : 'OPEN'}.
                </p>
              )}
              {whyBit.block === 'RAM' && whyDriverRecord && (
                <p>
                  RAM byte at address <code>{hex(whyRamAddress, 1)}</code>. The driving instruction{' '}
                  {whyDriverRecord.opcode === 0x4
                    ? `STA ${whyDriverRecord.operand} wrote accumulator ${hex(whyDriverRecord.stateBefore.acc)} with RAM write enable ${whyDriverRecord.control.writeRam ? 1 : 0}.`
                    : whyDriverRecord.opcode === 0x5
                      ? `LDA ${whyDriverRecord.operand} read this byte.`
                      : 'did not access data RAM; the byte is held from before.'}
                </p>
              )}
            </div>

            <div className="why-routes">
              <span className="eyebrow">Driving connection highlighted in the datapath</span>
              {whyRoutesMeta.length === 0 ? (
                <p className="help-text">
                  No new connection drives this register on the last instruction. Its stored state is held from an earlier write.
                </p>
              ) : (
                <div className="why-route-list">
                  {whyRoutesMeta.map((key) => (
                    <span key={key} className={`why-route-pill ${project.cpu.routing[key] ? '' : 'is-open'}`}>
                      {ROUTE_META[key].label} · {project.cpu.routing[key] ? 'connected' : 'OPEN'}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="why-next">
              <span className="eyebrow">Continue the trace</span>
              <div className="why-next-buttons">
                <button className="btn btn-secondary btn-small" onClick={() => openSlotBench('alu')}>
                  <Icon name="inspect" size={14} /> Open ALU inside
                </button>
                {whyBit.block === 'ACC' && (
                  <button className="btn btn-ghost btn-small" onClick={() => openSlotBench('accumulator')}>
                    Inspect accumulator register
                  </button>
                )}
                {whyBit.block === 'IR' && (
                  <button className="btn btn-ghost btn-small" onClick={() => openSlotBench('decoder')}>
                    Inspect decoder
                  </button>
                )}
                {whyBit.block === 'RAM' && (
                  <button className="btn btn-ghost btn-small" onClick={() => openSlotBench('ram')}>
                    Inspect RAM
                  </button>
                )}
              </div>
              <p className="help-text">
                The datapath state is preserved while you inspect ALU, registers or memory. Use the breadcrumb to return from the
                component bench.
              </p>
            </div>
          </div>
        )}
      </Dialog>
    </>
  );
}
