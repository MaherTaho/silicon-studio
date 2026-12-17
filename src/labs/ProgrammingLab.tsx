import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Badge, InfoNote, InspectorSection, LabLayout, Metric } from '../components/LabLayout';
import {
  CPU_ALL_ROUTES,
  createCpuState,
  stepCpu
} from '../model/cpu';
import {
  DEFAULT_PROGRAM_BYTES,
  DEFAULT_PROGRAM_SOURCE,
  assemble,
  bytesToHex,
  instructionText,
  lineForAddress,
  programErrors
} from '../model/assembler';
import type {
  AluProfile,
  CpuExecutionRecord,
  CpuState
} from '../model/types';
import { hashString } from '../model/util';
import { useStore } from '../state/StoreContext';
import { Icon } from '../ui/Icon';

const REFERENCE_ALU: AluProfile = { add: 'normal', subtract: 'normal' };
const REFERENCE_CONFIG = { routing: { ...CPU_ALL_ROUTES }, alu: REFERENCE_ALU };
const LINE_HEIGHT = 22;
const EDITOR_PADDING = 10;

const EXAMPLES: Array<{ name: string; source: string; note: string }> = [
  {
    name: 'First program',
    source: DEFAULT_PROGRAM_SOURCE,
    note: '4 words · stores 8 at RAM[10]'
  },
  {
    name: 'Countdown loop',
    source: `; countdown from 3 to 0
LDI 3
loop: SUBI 1
      JZ done
      JMP loop
done: HALT`,
    note: 'labels, loop, branch · 5 words'
  },
  {
    name: 'Accumulator math',
    source: `; wrap arithmetic and a store
LDI 15
ADDI 2
SUB 1
STA 4
LDA 4
HALT`,
    note: 'SUB is not an instruction — this example shows a diagnostic'
  }
];

export function ProgrammingLab() {
  const { project, updateProject, toast, navigate, setInspectorTab } = useStore();
  const source = project.program.source;
  const assembled = project.program.assembled;
  const loaded = project.program.loaded;
  const breakpoints = project.program.breakpoints;
  const live = useMemo(() => assemble(source), [source]);
  const liveErrors = live.diagnostics.filter((d) => d.severity === 'error');
  const liveValid = liveErrors.length === 0;
  const assembledCurrent =
    !!assembled &&
    assembled.source === source &&
    assembled.bytes.length === live.bytes.length &&
    assembled.bytes.every((byte, index) => byte === live.bytes[index]) &&
    programErrors(assembled).length === 0;
  const loadedBytes = loaded?.bytes ?? [];
  const loadedSourceCurrent = !!loaded && loaded.source === source;
  const loadedSignature = loaded ? `${loaded.bytes.join(',')}|${loaded.source}` : '';

  const [cpuState, setCpuState] = useState<CpuState>(() => createCpuState());
  const [lastRecord, setLastRecord] = useState<CpuExecutionRecord | undefined>(undefined);
  const [history, setHistory] = useState<CpuExecutionRecord[]>([]);
  const [running, setRunning] = useState(false);
  const [hitBreakpointLine, setHitBreakpointLine] = useState<number | null>(null);
  const [scrollTop, setScrollTop] = useState(0);

  const stateRef = useRef(cpuState);
  const loadedRef = useRef(loaded);
  const breakpointsRef = useRef(breakpoints);
  const speedRef = useRef(project.program.speedMs);
  const justStoppedAtRef = useRef<number | null>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const signatureRef = useRef(loadedSignature);
  stateRef.current = cpuState;
  loadedRef.current = loaded;
  breakpointsRef.current = breakpoints;
  speedRef.current = project.program.speedMs;

  const resetRuntime = useCallback(() => {
    setRunning(false);
    setHitBreakpointLine(null);
    justStoppedAtRef.current = null;
    const fresh = createCpuState();
    stateRef.current = fresh;
    setCpuState(fresh);
    setLastRecord(undefined);
    setHistory([]);
    setScrollTop(0);
  }, []);

  useEffect(() => {
    if (signatureRef.current === loadedSignature) return;
    signatureRef.current = loadedSignature;
    resetRuntime();
  }, [loadedSignature, resetRuntime]);

  const executeOne = useCallback((fromRun = false) => {
    const current = stateRef.current;
    const program = loadedRef.current;
    if (!program || program.bytes.length === 0) return false;
    if (current.halted || current.trapped) return false;
    const result = stepCpu(current, program.bytes, REFERENCE_CONFIG);
    stateRef.current = result.state;
    setCpuState(result.state);
    setLastRecord(result.record);
    setHistory((previous) => [...previous.slice(-255), result.record]);
    if (!fromRun) {
      setHitBreakpointLine(null);
      justStoppedAtRef.current = null;
    }
    if (result.state.halted || result.state.trapped) {
      setRunning(false);
      setHitBreakpointLine(null);
    }
    return true;
  }, []);

  useEffect(() => {
    if (!running) return;
    let cancelled = false;
    let timer: number | undefined;
    const loop = () => {
      if (cancelled) return;
      const current = stateRef.current;
      const program = loadedRef.current;
      if (!program || program.bytes.length === 0 || current.halted || current.trapped) {
        setRunning(false);
        return;
      }
      const currentLine = program.addrToLine[current.pc];
      if (
        currentLine &&
        breakpointsRef.current.includes(currentLine) &&
        justStoppedAtRef.current !== current.pc
      ) {
        justStoppedAtRef.current = current.pc;
        setHitBreakpointLine(currentLine);
        setRunning(false);
        return;
      }
      justStoppedAtRef.current = null;
      executeOne(true);
      if (cancelled) return;
      const after = stateRef.current;
      if (after.halted || after.trapped) {
        setRunning(false);
        return;
      }
      timer = window.setTimeout(loop, speedRef.current);
    };
    timer = window.setTimeout(loop, speedRef.current);
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [running, executeOne]);

  const setSource = (next: string) => {
    setRunning(false);
    updateProject((current) => ({
      ...current,
      program: { ...current.program, source: next }
    }));
  };

  const assembleNow = () => {
    setRunning(false);
    if (liveErrors.length > 0) {
      toast('Fix the assembly errors before assembling.', 'error');
      return;
    }
    const next = { ...live, source, assembledAt: Date.now() };
    updateProject((current) => ({
      ...current,
      program: { ...current.program, assembled: next }
    }));
    toast(`Assembled ${next.bytes.length} word${next.bytes.length === 1 ? '' : 's'} · ${bytesToHex(next.bytes)}`, 'success');
  };

  const loadNow = () => {
    if (!assembled || !assembledCurrent || programErrors(assembled).length > 0) return;
    setRunning(false);
    resetRuntime();
    const next = { ...assembled, bytes: [...assembled.bytes], assembledAt: Date.now() };
    updateProject((current) => ({
      ...current,
      program: {
        ...current.program,
        assembled: next,
        loaded: next
      }
    }));
    toast(`Loaded ${next.bytes.length} words into the reference CPU.`, 'success');
  };

  const stepNow = () => {
    if (running) return;
    setRunning(false);
    executeOne(false);
  };

  const toggleBreakpoint = (line: number) => {
    const next = breakpoints.includes(line)
      ? breakpoints.filter((item) => item !== line)
      : [...breakpoints, line].sort((a, b) => a - b);
    updateProject((current) => ({
      ...current,
      program: { ...current.program, breakpoints: next }
    }));
  };

  const updateSpeed = (speedMs: number) => {
    updateProject((current) => ({
      ...current,
      program: { ...current.program, speedMs }
    }));
  };

  const loadExample = (sourceText: string) => {
    setRunning(false);
    setSource(sourceText);
  };

  const openComponents = (kind: 'adder' | 'alu') => {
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
        componentFocus: kind,
        inspect: { fromCpu: false }
      }
    }));
  };

  const lines = source.split('\n');
  const currentLine =
    loaded && loadedSourceCurrent ? lineForAddress(loaded, cpuState.pc) : undefined;
  const currentLineHighlight =
    currentLine && currentLine >= 1 && currentLine <= lines.length
      ? EDITOR_PADDING + (currentLine - 1) * LINE_HEIGHT - scrollTop
      : undefined;
  const errorLines = useMemo(
    () => new Set(liveErrors.map((diagnostic) => diagnostic.line)),
    [liveErrors]
  );
  const hasAdder = loadedBytes.some((byte) => ((byte >> 4) & 0x0f) === 0x2);
  const defaultProgramLoaded =
    loadedBytes.length === DEFAULT_PROGRAM_BYTES.length &&
    loadedBytes.every((byte, index) => byte === DEFAULT_PROGRAM_BYTES[index]);
  const expectedResult =
    defaultProgramLoaded &&
    cpuState.halted &&
    cpuState.acc === 8 &&
    cpuState.ram[10] === 8 &&
    history.length === 4;
  const statusLabel = running
    ? 'Running'
    : hitBreakpointLine !== null
      ? `Breakpoint · line ${hitBreakpointLine}`
      : cpuState.trapped
        ? 'Trapped'
        : cpuState.halted
          ? 'Halted'
          : history.length > 0
            ? 'Paused'
            : 'Ready';
  const statusTone = running
    ? 'amber'
    : cpuState.trapped
      ? 'coral'
      : cpuState.halted
        ? 'mint'
        : hitBreakpointLine !== null
          ? 'amber'
          : 'neutral';

  const sourceMatchesDefault = source.trim() === DEFAULT_PROGRAM_SOURCE.trim();

  return (
    <>
      <LabLayout
        lab="programming"
        center={
          <div className="lab-pane programming-pane">
            <div className="program-toolbar">
              <div className="program-toolbar-status">
                <Badge tone={liveValid ? 'mint' : 'coral'}>{liveValid ? `${live.bytes.length} words` : `${liveErrors.length} error${liveErrors.length === 1 ? '' : 's'}`}</Badge>
                <span className="program-toolbar-meta">
                  {loaded ? `Loaded: ${bytesToHex(loaded.bytes) || 'empty'}` : 'No program loaded'}
                </span>
                <span className={`cpu-status-pill ${statusTone}`}><i /> {statusLabel}</span>
              </div>
              <div className="program-toolbar-actions">
                <button className="btn btn-secondary btn-small" onClick={assembleNow} disabled={!liveValid || assembledCurrent || running}>
                  <Icon name="code" size={14} /> Assemble
                </button>
                <button className="btn btn-secondary btn-small" onClick={loadNow} disabled={!assembledCurrent || running}>
                  <Icon name="upload" size={14} /> Load
                </button>
                <button className="btn btn-secondary btn-small" onClick={stepNow} disabled={running || !loaded || cpuState.halted || cpuState.trapped}>
                  <Icon name="step" size={14} /> Step
                </button>
                {running ? (
                  <button className="btn btn-danger btn-small" onClick={() => setRunning(false)}>
                    <Icon name="pause" size={13} /> Pause
                  </button>
                ) : (
                  <button className="btn btn-primary btn-small" onClick={() => setRunning(true)} disabled={!loaded || cpuState.halted || cpuState.trapped}>
                    <Icon name="play" size={13} /> Run
                  </button>
                )}
                <button className="btn btn-ghost btn-small" onClick={resetRuntime} disabled={running}>
                  <Icon name="reset" size={14} /> Reset
                </button>
                <label className="program-speed" htmlFor="program-speed-select">
                  <span className="toolbar-label">Speed</span>
                  <select
                    id="program-speed-select"
                    className="select-input program-speed-select"
                    value={project.program.speedMs}
                    onChange={(event) => updateSpeed(Number(event.target.value))}
                  >
                    <option value={120}>Fast</option>
                    <option value={280}>Normal</option>
                    <option value={600}>Slow</option>
                  </select>
                </label>
              </div>
            </div>

            <div className="program-grid">
              <div className="program-editor-panel">
                <div className="program-editor-head">
                  <div>
                    <span className="eyebrow">Assembly source</span>
                    <strong>labels · comments · breakpoints</strong>
                  </div>
                  <span className="editor-hint">
                    Click a line number to toggle a breakpoint. Source is saved locally.
                  </span>
                </div>
                <div className="code-editor" style={{ height: `${Math.min(430, Math.max(240, lines.length * LINE_HEIGHT + EDITOR_PADDING * 2 + 10))}px` }}>
                  <div className="code-gutter" ref={gutterRef} style={{ transform: `translateY(-${scrollTop}px)` }}>
                    {lines.map((_, index) => {
                      const lineNumber = index + 1;
                      const hasBreakpoint = breakpoints.includes(lineNumber);
                      const isCurrent = currentLine === lineNumber;
                      const hasError = errorLines.has(lineNumber);
                      return (
                        <button
                          key={lineNumber}
                          className={`gutter-line ${hasBreakpoint ? 'has-breakpoint' : ''} ${isCurrent ? 'is-current' : ''} ${hasError ? 'has-error' : ''}`}
                          onClick={() => toggleBreakpoint(lineNumber)}
                          aria-label={`Toggle breakpoint on line ${lineNumber}${hasBreakpoint ? ' (currently set)' : ''}`}
                          aria-pressed={hasBreakpoint}
                          title={hasBreakpoint ? 'Breakpoint set' : 'Set breakpoint'}
                        >
                          <span className="breakpoint-dot" />
                          {lineNumber}
                        </button>
                      );
                    })}
                  </div>
                  <div className="code-edit-wrap">
                    {currentLineHighlight !== undefined && (
                      <div
                        className="code-current-line"
                        style={{ top: `${currentLineHighlight}px`, height: `${LINE_HEIGHT}px` }}
                        aria-hidden="true"
                      />
                    )}
                    <textarea
                      className="code-textarea"
                      value={source}
                      onChange={(event) => setSource(event.target.value)}
                      onScroll={(event) => {
                        const next = event.currentTarget.scrollTop;
                        setScrollTop(next);
                        if (gutterRef.current) gutterRef.current.style.transform = `translateY(-${next}px)`;
                      }}
                      wrap="off"
                      spellCheck={false}
                      autoCapitalize="off"
                      autoCorrect="off"
                      aria-label="Assembly source editor"
                      placeholder="LDI 5"
                    />
                  </div>
                </div>

                <div className="program-diagnostics">
                  <div className="inspector-section-head">
                    <span className="eyebrow">Diagnostics</span>
                    <span className={`mono-value ${liveErrors.length > 0 ? 'error-text' : 'good-text'}`}>
                      {liveErrors.length > 0 ? `${liveErrors.length} error${liveErrors.length === 1 ? '' : 's'}` : 'no errors'}
                    </span>
                  </div>
                  {live.diagnostics.length === 0 ? (
                    <InfoNote tone="good">
                      Syntax, operands, labels and the 16-word limit all pass. {assembledCurrent ? 'Assembled and ready to load.' : 'Click Assemble to prepare the binary.'}
                    </InfoNote>
                  ) : (
                    <div className="diagnostic-list">
                      {live.diagnostics.map((diagnostic, index) => (
                        <div key={`${diagnostic.line}-${diagnostic.column}-${index}`} className={`test-row ${diagnostic.severity === 'error' ? 'fail' : 'warn'}`}>
                          <span className="test-mark"><Icon name="warning" size={14} /></span>
                          <div>
                            <strong>Line {diagnostic.line}, column {diagnostic.column}</strong>
                            <p>{diagnostic.message}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <aside className="program-side">
                <div className="machine-card">
                  <div className="cpu-card-head">
                    <div>
                      <span className="eyebrow">Machine-code preview</span>
                      <strong>{live.bytes.length} word{live.bytes.length === 1 ? '' : 's'} · live from source</strong>
                    </div>
                    <Badge tone={assembledCurrent ? 'mint' : 'amber'}>{assembledCurrent ? 'assembled' : 'not assembled'}</Badge>
                  </div>
                  {live.bytes.length === 0 ? (
                    <p className="help-text">No valid instructions yet. Start with LDI 5.</p>
                  ) : (
                    <div className="machine-preview-table">
                      {live.bytes.map((byte, address) => {
                        const line = live.addrToLine[address];
                        const disassembly = instructionText(byte);
                        return (
                          <div key={address} className={`machine-row ${line === currentLine ? 'is-current' : ''}`}>
                            <span className="machine-addr">{address.toString(16).toUpperCase().padStart(2, '0')}</span>
                            <span className="machine-byte">{byte.toString(16).toUpperCase().padStart(2, '0')}</span>
                            <span className="machine-bits">{byte.toString(2).padStart(8, '0')}</span>
                            <span className="machine-asm">{disassembly}</span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  <div className="machine-loaded-line">
                    <span>Loaded</span>
                    <code>{loaded ? bytesToHex(loaded.bytes) || '—' : '—'}</code>
                  </div>
                  {!assembledCurrent && liveValid && (
                    <p className="control-help">Source differs from the assembled binary. Click Assemble, then Load.</p>
                  )}
                  {loaded && !loadedSourceCurrent && (
                    <p className="control-help">The highlight and runtime use the last loaded program; the editor shows newer source.</p>
                  )}
                </div>

                <div className={`program-success-card ${expectedResult ? 'success' : ''}`}>
                  <span className="eyebrow">Run result</span>
                  {cpuState.halted ? (
                    <>
                      <strong>{expectedResult ? 'First program complete — 8 stored at RAM[10].' : 'CPU halted.'}</strong>
                      <p>
                        ACC <code>0x{cpuState.acc.toString(16).toUpperCase().padStart(2, '0')}</code> · RAM[10]{' '}
                        <code>0x{(cpuState.ram[10] ?? 0).toString(16).toUpperCase().padStart(2, '0')}</code> ·{' '}
                        {history.length} committed instruction{history.length === 1 ? '' : 's'}.
                      </p>
                    </>
                  ) : cpuState.trapped ? (
                    <>
                      <strong>Unsupported opcode trapped.</strong>
                      <p>The CPU holds its state so you can inspect the trap with Reset or a corrected load.</p>
                    </>
                  ) : (
                    <>
                      <strong>{history.length > 0 ? `Paused at PC 0x${cpuState.pc.toString(16).toUpperCase()}.` : 'Ready to run.'}</strong>
                      <p>
                        {loaded ? 'Step one edge at a time or Run until HALT, a breakpoint or Pause.' : 'Assemble and Load a valid program first.'}
                      </p>
                    </>
                  )}
                  <div className="program-success-actions">
                    {hasAdder && (
                      <button className="btn btn-secondary btn-small" onClick={() => openComponents('adder')}>
                        <Icon name="plus" size={14} /> Open adder that produced the result
                      </button>
                    )}
                    <button className="btn btn-ghost btn-small" onClick={() => navigate('cpu')}>
                      <Icon name="cpu" size={14} /> Open CPU Lab
                    </button>
                  </div>
                </div>

                <div className="program-example-card">
                  <span className="eyebrow">Editable examples</span>
                  <div className="example-list">
                    {EXAMPLES.map((example) => (
                      <button key={example.name} className="example-row" onClick={() => loadExample(example.source)}>
                        <span>
                          <strong>{example.name}</strong>
                          <small>{example.note}</small>
                        </span>
                        <Icon name="arrow-right" size={14} />
                      </button>
                    ))}
                  </div>
                </div>

                <div className="program-reference-card">
                  <span className="eyebrow">Reference encoding</span>
                  <div className="formula-box">
                    <code>0x0 NOP · 0x1 LDI n · 0x2 ADDI n · 0x3 SUBI n</code>
                    <code>0x4 STA a · 0x5 LDA a · 0x6 JMP a · 0x7 JZ a · 0xF HALT</code>
                    <code>n and a are unsigned 0–15; immediates are zero-extended</code>
                    <code>one instruction per rising clock edge</code>
                  </div>
                </div>
              </aside>
            </div>
          </div>
        }
        properties={
          <>
            <InspectorSection title="Program">
              <div className="prop-grid">
                <Metric label="Source lines" value={lines.length} />
                <Metric label="Words" value={live.bytes.length} />
                <Metric label="Loaded words" value={loadedBytes.length} />
                <Metric label="Breakpoints" value={breakpoints.length} />
                <Metric label="Speed" value={`${project.program.speedMs} ms/tick`} />
                <Metric label="Status" value={statusLabel} />
                <Metric label="Last commit" value={lastRecord ? `${lastRecord.mnemonic}${[0x1, 0x2, 0x3, 0x4, 0x5, 0x6, 0x7].includes(lastRecord.opcode) ? ` ${lastRecord.operand}` : ''}` : '—'} />
                <Metric label="PC" value={`0x${cpuState.pc.toString(16).toUpperCase()}`} />
                <Metric label="ACC" value={`0x${cpuState.acc.toString(16).toUpperCase().padStart(2, '0')}`} />
              </div>
              <div className="kv-list">
                <div><span>Source hash</span><strong>{hashString(source)}</strong></div>
                <div><span>Loaded bytes</span><strong>{bytesToHex(loadedBytes) || '—'}</strong></div>
                <div><span>Loaded labels</span><strong>{loaded ? Object.entries(loaded.labels).map(([label, address]) => `${label}@${address}`).join(', ') || 'none' : '—'}</strong></div>
              </div>
              <p className="help-text">
                The Programming Lab runs the reference 8-bit accumulator CPU so instruction semantics stay deterministic. The CPU
                Lab runs your wired design, including any custom ALU you selected.
              </p>
            </InspectorSection>

            <InspectorSection title="Breakpoints">
              {breakpoints.length === 0 ? (
                <p className="help-text">No breakpoints. Click a source line number to set one.</p>
              ) : (
                <div className="breakpoint-list">
                  {breakpoints.map((line) => (
                    <button key={line} className="breakpoint-pill" onClick={() => toggleBreakpoint(line)}>
                      line {line} <Icon name="close" size={12} />
                    </button>
                  ))}
                </div>
              )}
            </InspectorSection>

            <InspectorSection title="Runtime controls">
              <div className="formula-box">
                <code>Assemble validates and stores a binary</code>
                <code>Load copies that binary into ROM and resets runtime</code>
                <code>Step commits one instruction</code>
                <code>Run is interruptible by Pause or a breakpoint</code>
              </div>
            </InspectorSection>

            <InspectorSection title="Program memory">
              <p className="help-text">
                ROM is 16 words of 8 bits; data RAM is 16 separate bytes. Labels resolve to instruction addresses 0–15. Programs
                longer than 16 words are rejected before they can be loaded.
              </p>
            </InspectorSection>
          </>
        }
        tests={
          <>
            <InspectorSection title="Automated checks">
              <div className="test-list">
                <div className={`test-row ${liveValid ? 'pass' : 'fail'}`}>
                  <span className="test-mark"><Icon name={liveValid ? 'check' : 'close'} size={14} /></span>
                  <div>
                    <strong>Source assembles</strong>
                    <p>{liveValid ? `${live.bytes.length} words, all labels resolved.` : `${liveErrors.length} syntax or range error${liveErrors.length === 1 ? '' : 's'} in the current source.`}</p>
                  </div>
                </div>
                <div className={`test-row ${assembledCurrent ? 'pass' : 'warn'}`}>
                  <span className="test-mark"><Icon name={assembledCurrent ? 'check' : 'clock'} size={14} /></span>
                  <div>
                    <strong>Assembled binary is current</strong>
                    <p>{assembledCurrent ? 'The stored binary matches the editor source.' : 'Click Assemble before Load.'}</p>
                  </div>
                </div>
                <div className={`test-row ${loaded && loadedBytes.length > 0 && loadedBytes.length <= 16 ? 'pass' : 'fail'}`}>
                  <span className="test-mark"><Icon name={loaded && loadedBytes.length > 0 ? 'check' : 'close'} size={14} /></span>
                  <div>
                    <strong>Loaded program fits ROM</strong>
                    <p>{loaded ? `${loadedBytes.length} of 16 words loaded.` : 'No program is loaded.'}</p>
                  </div>
                </div>
                <div className={`test-row ${expectedResult ? 'pass' : 'warn'}`}>
                  <span className="test-mark"><Icon name={expectedResult ? 'check' : 'clock'} size={14} /></span>
                  <div>
                    <strong>First-program observation</strong>
                    <p>
                      {expectedResult
                        ? 'ACC = 5 after LDI, ACC = 8 after ADDI, RAM[10] = 8 after STA, HALT after four pulses.'
                        : sourceMatchesDefault && loaded ? 'Run the four instructions to check ACC 8, RAM[10] 8 and HALT.'
                        : 'Load the first program to run this observation.'}
                    </p>
                  </div>
                </div>
              </div>
            </InspectorSection>
            <InspectorSection title="Encoding reminder">
              <div className="formula-box">
                <code>byte = (opcode &lt;&lt; 4) | operand</code>
                <code>LDI 5 → 0x15 · ADDI 3 → 0x23</code>
                <code>STA 10 → 0x4A · HALT → 0xF0</code>
              </div>
            </InspectorSection>
            <InspectorSection title="Interruptible run">
              <InfoNote>
                A Run loop advances one instruction at a time with a short UI delay. Pause cancels the next timer, so a program that
                jumps to itself forever remains controllable and never freezes the page.
              </InfoNote>
            </InspectorSection>
          </>
        }
        energy={
          <>
            <InspectorSection title="Program energy">
              <InfoNote>
                This editor is the reference execution harness. Program, component and leakage energy are calculated in the CPU Lab
                from the same loaded program and current component selections.
              </InfoNote>
              <div className="property-actions">
                <button className="btn btn-secondary btn-small" onClick={() => navigate('cpu')}>
                  <Icon name="cpu" size={14} /> Open CPU Energy tab
                </button>
                <button className="btn btn-ghost btn-small" onClick={() => setInspectorTab('tests')}>
                  View tests
                </button>
              </div>
            </InspectorSection>
            <InspectorSection title="What the editor knows">
              <div className="prop-grid">
                <Metric label="Loaded words" value={loadedBytes.length} />
                <Metric label="Source lines" value={lines.length} />
                <Metric label="Comments/labels" value={source.split('\n').filter((line) => /^\s*(;|.*:)/.test(line)).length} />
                <Metric label="Runtime state" value={statusLabel} />
              </div>
              <p className="help-text">
                Instruction timing here uses a fixed UI step delay. It is a viewing speed, not a claim about the CPU’s physical
                clock-frequency limit.
              </p>
            </InspectorSection>
          </>
        }
        trace={{
          title: 'Program trace',
          subtitle: 'committed instructions and PC / IR / ACC after each rising edge',
          content: (
            <div className="cpu-trace">
              {history.length === 0 ? (
                <p className="trace-empty">Step or Run to record the first committed instruction.</p>
              ) : (
                <table>
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>PC</th>
                      <th>IR</th>
                      <th>Instruction</th>
                      <th>ACC</th>
                      <th>RAM[10]</th>
                      <th>Faults</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.slice().reverse().map((record) => (
                      <tr key={`${record.cycle}-${record.pcBefore}`}>
                        <td>{record.cycle + 1}</td>
                        <td>0x{record.pcBefore.toString(16).toUpperCase()}</td>
                        <td>0x{record.ir.toString(16).toUpperCase().padStart(2, '0')}</td>
                        <td>
                          {record.mnemonic}
                          {[0x1, 0x2, 0x3, 0x4, 0x5, 0x6, 0x7].includes(record.opcode) ? ` ${record.operand}` : ''}
                        </td>
                        <td>0x{record.stateAfter.acc.toString(16).toUpperCase().padStart(2, '0')}</td>
                        <td>0x{(record.stateAfter.ram[10] ?? 0).toString(16).toUpperCase().padStart(2, '0')}</td>
                        <td>{record.diagnostics.length}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )
        }}
      />
    </>
  );
}
