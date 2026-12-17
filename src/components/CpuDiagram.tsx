import {
  ROUTE_KEYS,
  ROUTE_META
} from '../model/cpu';
import { instructionText } from '../model/assembler';
import type {
  CpuComponentDef,
  CpuExecutionRecord,
  CpuPhase,
  CpuRouting,
  CpuSlotId,
  CpuState
} from '../model/types';
import { binary, hex } from '../model/util';

type RouteKey = keyof CpuRouting;

const ROUTE_PATHS: Record<RouteKey, string> = {
  pcToRom: 'M 160 101 H 212',
  romToIr: 'M 364 95 H 418',
  irToDecoder: 'M 546 91 H 600',
  controlToAcc: 'M 746 185 H 806 V 370 H 776',
  immToAcc: 'M 500 146 V 250 H 794 V 346 H 776',
  accToAlu: 'M 628 350 H 566',
  immToAlu: 'M 470 146 V 288 H 492 V 320',
  aluToAcc: 'M 566 390 H 628',
  irToRamAddr: 'M 418 125 H 392 V 366 H 364',
  accToRam: 'M 700 412 V 544 H 330 V 422',
  ramToAcc: 'M 300 422 V 572 H 740 V 412',
  controlToRamWrite: 'M 600 220 H 400 V 300 H 292 V 320',
  controlToPc: 'M 600 170 H 100 V 138',
  flagsToControl: 'M 540 320 V 278 H 696 V 242'
};

const ROUTE_BLOCKS: Record<RouteKey, CpuSlotId[]> = {
  pcToRom: ['pc', 'rom'],
  romToIr: ['rom', 'decoder'],
  irToDecoder: ['decoder'],
  controlToAcc: ['control', 'accumulator'],
  immToAcc: ['decoder', 'accumulator'],
  accToAlu: ['accumulator', 'alu'],
  immToAlu: ['decoder', 'alu'],
  aluToAcc: ['alu', 'accumulator'],
  irToRamAddr: ['decoder', 'ram'],
  accToRam: ['accumulator', 'ram'],
  ramToAcc: ['ram', 'accumulator'],
  controlToRamWrite: ['control', 'ram'],
  controlToPc: ['control', 'pc'],
  flagsToControl: ['alu', 'control']
};

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function openKey(event: React.KeyboardEvent<SVGGElement>, action: () => void): void {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    action();
  }
}

export function CpuDiagram({
  state,
  lastRecord,
  routing,
  selectedPhase,
  whyRoutes,
  whyBlock,
  components,
  programBytes,
  onOpenSlot,
  activeRamAddress
}: {
  state: CpuState;
  lastRecord?: CpuExecutionRecord;
  routing: CpuRouting;
  selectedPhase: CpuPhase;
  whyRoutes?: RouteKey[];
  whyBlock?: CpuSlotId;
  components?: Record<CpuSlotId, CpuComponentDef>;
  programBytes: number[];
  onOpenSlot: (slot: CpuSlotId) => void;
  activeRamAddress?: number;
}) {
  const phaseRoutes = lastRecord?.phaseRoutes[selectedPhase] ?? [];
  const activeRoutes = new Set<RouteKey>(whyRoutes ?? phaseRoutes);
  const whyMode = !!whyRoutes;
  const activeBlocks = new Set<CpuSlotId>(whyBlock ? [whyBlock] : []);
  for (const key of activeRoutes) {
    for (const slot of ROUTE_BLOCKS[key]) activeBlocks.add(slot);
  }
  const compMeta = (slot: CpuSlotId): string => {
    const def = components?.[slot];
    return def ? `${truncate(def.name, 21)} · rev ${def.revision}` : 'component missing';
  };
  const fetchAddress = lastRecord ? lastRecord.pcBefore : state.pc;
  const fetchedWord = programBytes[fetchAddress] ?? 0;
  const ir = lastRecord?.ir ?? 0;
  const irDisasm = instructionText(ir);
  const ramAddress = activeRamAddress ?? (lastRecord && (lastRecord.opcode === 0x4 || lastRecord.opcode === 0x5) ? lastRecord.operand : 0);
  const ramValue = state.ram[ramAddress] ?? 0;
  const control = lastRecord?.control;
  const aluRecord = lastRecord;
  const opened = (slot: CpuSlotId) => () => onOpenSlot(slot);
  const blockClass = (slot: CpuSlotId, extra = '') =>
    `cpu-block ${activeBlocks.has(slot) ? 'is-active' : ''} ${whyBlock === slot ? 'is-why' : ''} ${extra}`;

  return (
    <div className="cpu-diagram-wrap">
      <div className="cpu-diagram-head">
        <div>
          <span className="eyebrow">Reference datapath · 8-bit accumulator CPU</span>
          <strong>
            {state.halted ? 'HALT held' : state.trapped ? 'Unsupported opcode trapped' : lastRecord ? `Last instruction: ${lastRecord.mnemonic}` : 'Ready at reset'}
          </strong>
        </div>
        <div className="cpu-diagram-keys">
          <span><i className="cpu-route-sample idle" /> connected</span>
          <span><i className="cpu-route-sample active" /> active path</span>
          <span><i className="cpu-route-sample why" /> driving path</span>
          <span><i className="cpu-route-sample open" /> open / disconnected</span>
        </div>
      </div>
      <div className="cpu-diagram-scroll">
        <svg
          viewBox="0 0 840 620"
          role="img"
          aria-label={`CPU datapath. PC ${hex(state.pc, 1)}, instruction ${irDisasm}, accumulator ${hex(state.acc)}, halted ${state.halted}. Click a block to open its component bench.`}
        >
          <g className="cpu-routes">
            {ROUTE_KEYS.map((key) => {
              const connected = routing[key];
              const active = activeRoutes.has(key);
              const cls = `cpu-route ${connected ? 'is-connected' : 'is-open'} ${active ? (whyMode ? 'is-why' : 'is-active') : ''}`;
              return (
                <g key={key} className="route-group">
                  <title>{`${ROUTE_META[key].label} — ${connected ? 'connected' : 'OPEN'}${active ? ' · highlighted' : ''}. ${ROUTE_META[key].description}`}</title>
                  <path d={ROUTE_PATHS[key]} className={`route-hit`} />
                  <path d={ROUTE_PATHS[key]} className={cls} />
                </g>
              );
            })}
          </g>

          {/* PC */}
          <g
            className={blockClass('pc')}
            role="button"
            tabIndex={0}
            aria-label="Open program counter"
            onClick={opened('pc')}
            onKeyDown={(event) => openKey(event, opened('pc'))}
          >
            <rect x={28} y={64} width={132} height={74} rx={8} />
            <text x={40} y={81} className="block-kicker">PROGRAM COUNTER</text>
            <text x={40} y={106} className="block-value">{hex(state.pc, 1)}</text>
            <text x={40} y={124} className="block-bits">{binary(state.pc, 4)}</text>
            <text x={40} y={134} className="block-component">{compMeta('pc')}</text>
          </g>

          {/* ROM */}
          <g
            className={blockClass('rom')}
            role="button"
            tabIndex={0}
            aria-label="Open instruction ROM"
            onClick={opened('rom')}
            onKeyDown={(event) => openKey(event, opened('rom'))}
          >
            <rect x={212} y={48} width={152} height={94} rx={8} />
            <text x={224} y={65} className="block-kicker">PROGRAM ROM · 16 words</text>
            <text x={224} y={87} className="block-value">{hex(fetchedWord)}</text>
            <text x={224} y={104} className="block-detail">{`ROM[${hex(fetchAddress, 1)}] · ${instructionText(fetchedWord)}`}</text>
            <text x={224} y={123} className="block-bits">{binary(fetchedWord, 8)}</text>
            <text x={224} y={135} className="block-component">{compMeta('rom')}</text>
          </g>

          {/* IR */}
          <g
            className={blockClass('decoder', 'cpu-block-ir')}
            role="button"
            tabIndex={0}
            aria-label="Open instruction decoder and inspect IR"
            onClick={opened('decoder')}
            onKeyDown={(event) => openKey(event, opened('decoder'))}
          >
            <rect x={418} y={60} width={128} height={86} rx={8} />
            <text x={430} y={77} className="block-kicker">IR</text>
            <text x={430} y={99} className="block-value">{hex(ir)}</text>
            <text x={430} y={116} className="block-detail">{truncate(irDisasm, 17)}</text>
            <text x={430} y={134} className="block-component">instruction register</text>
          </g>

          {/* DECODER */}
          <g
            className={blockClass('decoder')}
            role="button"
            tabIndex={0}
            aria-label="Open instruction decoder"
            onClick={opened('decoder')}
            onKeyDown={(event) => openKey(event, opened('decoder'))}
          >
            <rect x={600} y={48} width={146} height={76} rx={8} />
            <text x={612} y={65} className="block-kicker">DECODER</text>
            <text x={612} y={89} className="block-value-sm">{lastRecord?.mnemonic ?? '—'}</text>
            <text x={612} y={105} className="block-detail">
              {lastRecord ? `operand ${lastRecord.operand}` : 'waiting for fetch'}
            </text>
            <text x={612} y={118} className="block-component">{compMeta('decoder')}</text>
          </g>

          {/* CONTROL */}
          <g
            className={blockClass('control')}
            role="button"
            tabIndex={0}
            aria-label="Open control unit"
            onClick={opened('control')}
            onKeyDown={(event) => openKey(event, opened('control'))}
          >
            <rect x={600} y={154} width={146} height={88} rx={8} />
            <text x={612} y={171} className="block-kicker">CONTROL</text>
            <text x={612} y={190} className="block-signals">
              ACC {control?.writeAcc ? '1' : '0'} · RAM {control?.writeRam ? '1' : '0'} · PC {control?.writePc ? '1' : '0'}
            </text>
            <text x={612} y={206} className="block-signals">
              JUMP {control?.jump ? '1' : '0'} · HALT {control?.halt ? '1' : '0'} · ALU {control?.aluActive ? '1' : '0'}
            </text>
            <text x={612} y={226} className="block-component">{compMeta('control')}</text>
          </g>

          {/* RAM */}
          <g
            className={blockClass('ram')}
            role="button"
            tabIndex={0}
            aria-label="Open data RAM"
            onClick={opened('ram')}
            onKeyDown={(event) => openKey(event, opened('ram'))}
          >
            <rect x={212} y={320} width={152} height={102} rx={8} />
            <text x={224} y={337} className="block-kicker">DATA RAM · 16 bytes</text>
            <text x={224} y={361} className="block-value">{hex(ramValue)}</text>
            <text x={224} y={378} className="block-detail">{`RAM[${hex(ramAddress, 1)}] = ${ramValue}`}</text>
            <text x={224} y={397} className="block-bits">{binary(ramValue, 8)}</text>
            <text x={224} y={412} className="block-component">{compMeta('ram')}</text>
          </g>

          {/* ALU */}
          <g
            className={blockClass('alu')}
            role="button"
            tabIndex={0}
            aria-label="Open ALU inside"
            onClick={opened('alu')}
            onKeyDown={(event) => openKey(event, opened('alu'))}
          >
            <rect x={418} y={320} width={148} height={112} rx={8} />
            <text x={430} y={337} className="block-kicker">ALU · {aluRecord?.aluOperation ?? 'NONE'}</text>
            <text x={430} y={359} className="block-value">{hex(aluRecord?.aluResult ?? 0)}</text>
            <text x={430} y={376} className="block-detail">
              A {hex(aluRecord?.aluA ?? 0)} · B {hex(aluRecord?.aluB ?? 0)}
            </text>
            <text x={430} y={393} className="block-bits">
              C {aluRecord?.carry ? 1 : 0} · Z {aluRecord?.zero ? 1 : 0} · V {aluRecord?.overflow ? 1 : 0}
            </text>
            <text x={430} y={410} className="block-component">{compMeta('alu')}</text>
          </g>

          {/* ACC */}
          <g
            className={blockClass('accumulator')}
            role="button"
            tabIndex={0}
            aria-label="Open accumulator register"
            onClick={opened('accumulator')}
            onKeyDown={(event) => openKey(event, opened('accumulator'))}
          >
            <rect x={628} y={322} width={148} height={90} rx={8} />
            <text x={640} y={339} className="block-kicker">ACCUMULATOR</text>
            <text x={640} y={363} className="block-value">{hex(state.acc)}</text>
            <text x={640} y={380} className="block-bits">{binary(state.acc, 8)}</text>
            <text x={640} y={399} className="block-component">{compMeta('accumulator')}</text>
          </g>

          <text x={24} y={604} className="cpu-diagram-foot">
            Click any block to open its component bench · routes toggle in Properties → Wiring · program counter wraps modulo 16
          </text>
        </svg>
      </div>
      <div className="cpu-flags-strip">
        <span className={`cpu-flag ${state.carryFlag ? 'on' : ''}`}>Carry {state.carryFlag ? 1 : 0}</span>
        <span className={`cpu-flag ${state.zeroFlag ? 'on' : ''}`}>Zero {state.zeroFlag ? 1 : 0}</span>
        <span className={`cpu-flag ${state.overflowFlag ? 'on' : ''}`}>Overflow {state.overflowFlag ? 1 : 0}</span>
        <span className={`cpu-flag ${state.halted ? 'on' : ''}`}>Halted {state.halted ? 1 : 0}</span>
        <span className={`cpu-flag ${state.trapped ? 'bad' : ''}`}>Trapped {state.trapped ? 1 : 0}</span>
      </div>
    </div>
  );
}
