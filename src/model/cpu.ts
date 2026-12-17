import { disassembleByte, opcodeInfo } from './assembler';
import type {
  AluProfile,
  CpuControlSignals,
  CpuExecutionRecord,
  CpuPhase,
  CpuPhaseDetail,
  CpuRouting,
  CpuRunResult,
  CpuState,
  CpuStepResult
} from './types';
import { binary, hashString, hex } from './util';

export const CPU_ALL_ROUTES: CpuRouting = {
  pcToRom: true,
  romToIr: true,
  irToDecoder: true,
  controlToAcc: true,
  immToAcc: true,
  accToAlu: true,
  immToAlu: true,
  aluToAcc: true,
  irToRamAddr: true,
  accToRam: true,
  ramToAcc: true,
  controlToRamWrite: true,
  controlToPc: true,
  flagsToControl: true
};

export const CPU_NO_ROUTES: CpuRouting = Object.fromEntries(
  Object.keys(CPU_ALL_ROUTES).map((key) => [key, false])
) as unknown as CpuRouting;

export const ROUTE_META: Record<
  keyof CpuRouting,
  { label: string; from: string; to: string; description: string }
> = {
  pcToRom: { label: 'PC → ROM', from: 'PC', to: 'ROM', description: 'Program counter selects the instruction address.' },
  romToIr: { label: 'ROM → IR', from: 'ROM', to: 'IR', description: 'Instruction word is latched into the instruction register.' },
  irToDecoder: { label: 'IR → decoder', from: 'IR', to: 'Decoder', description: 'Opcode nibble reaches the decoder and control unit.' },
  controlToAcc: { label: 'Control → ACC write', from: 'Control', to: 'ACC', description: 'Write enable for the accumulator register.' },
  immToAcc: { label: 'Immediate → ACC', from: 'IR', to: 'ACC', description: 'LDI routes the zero-extended immediate to the accumulator.' },
  accToAlu: { label: 'ACC → ALU A', from: 'ACC', to: 'ALU', description: 'Accumulator drives ALU operand A.' },
  immToAlu: { label: 'Immediate → ALU B', from: 'IR', to: 'ALU', description: 'Immediate drives ALU operand B.' },
  aluToAcc: { label: 'ALU → ACC', from: 'ALU', to: 'ACC', description: 'ALU result returns to the accumulator write port.' },
  irToRamAddr: { label: 'IR → RAM address', from: 'IR', to: 'RAM', description: 'Low nibble selects one of the 16 RAM bytes.' },
  accToRam: { label: 'ACC → RAM data', from: 'ACC', to: 'RAM', description: 'Accumulator drives the RAM write data bus.' },
  ramToAcc: { label: 'RAM → ACC', from: 'RAM', to: 'ACC', description: 'RAM read data reaches the accumulator.' },
  controlToRamWrite: { label: 'Control → RAM write', from: 'Control', to: 'RAM', description: 'Write enable for STA.' },
  controlToPc: { label: 'Control → PC update', from: 'Control', to: 'PC', description: 'Allows PC increment, jump, and branch updates.' },
  flagsToControl: { label: 'Zero flag → Control', from: 'ALU', to: 'Control', description: 'Lets JZ test the accumulator zero flag.' }
};

export const ROUTE_KEYS = Object.keys(ROUTE_META) as Array<keyof CpuRouting>;

export function createCpuState(): CpuState {
  return {
    acc: 0,
    pc: 0,
    ram: Array.from({ length: 16 }, () => 0),
    halted: false,
    trapped: false,
    carryFlag: false,
    zeroFlag: false,
    overflowFlag: false,
    cycles: 0
  };
}

export function cloneCpuState(state: CpuState): CpuState {
  return { ...state, ram: [...state.ram] };
}

export interface AluOutcome {
  raw: number;
  result: number;
  carry: boolean;
  zero: boolean;
  overflow: boolean;
}

function applyAluMode(mode: 'normal' | 'zero' | 'invert' | 'plusOne', raw: number): number {
  switch (mode) {
    case 'normal':
      return raw & 0xff;
    case 'zero':
      return 0;
    case 'invert':
      return (~raw) & 0xff;
    case 'plusOne':
      return (raw + 1) & 0xff;
  }
}

export function aluAdd(a: number, b: number, profile?: AluProfile): AluOutcome {
  const raw = (a + b) & 0xff;
  const mode = profile?.add ?? 'normal';
  const result = applyAluMode(mode, raw);
  const carry = a + b > 0xff;
  const overflow = ((~(a ^ b) & (a ^ raw) & 0x80) !== 0);
  return { raw, result, carry, zero: result === 0, overflow };
}

export function aluSubtract(a: number, b: number, profile?: AluProfile): AluOutcome {
  const raw = (a - b) & 0xff;
  const mode = profile?.subtract ?? 'normal';
  const result = applyAluMode(mode, raw);
  const carry = a >= b;
  const overflow = ((((a ^ b) & (a ^ raw)) & 0x80) !== 0);
  return { raw, result, carry, zero: result === 0, overflow };
}

export type AluOperation = 'ADD' | 'SUB' | 'PASS' | 'NONE';

export interface CpuStepConfig {
  routing: CpuRouting;
  alu?: AluProfile;
}

function emptyControl(): CpuControlSignals {
  return {
    fetch: false,
    decode: false,
    writeAcc: false,
    writeRam: false,
    readRam: false,
    writePc: false,
    jump: false,
    halt: false,
    aluActive: false
  };
}

export function stepCpu(state: CpuState, program: number[], config: CpuStepConfig): CpuStepResult {
  const routing = config.routing;
  const before = cloneCpuState(state);
  const next = cloneCpuState(state);
  const diagnostics: string[] = [];
  const control = emptyControl();
  const phases: CpuPhaseDetail[] = [];
  const phaseRoutes: Record<CpuPhase, Array<keyof CpuRouting>> = {
    fetch: [],
    decode: [],
    execute: [],
    writeback: []
  };
  const routesUsed = new Set<keyof CpuRouting>();
  const use = (phase: CpuPhase, keys: Array<keyof CpuRouting>) => {
    for (const key of keys) {
      phaseRoutes[phase].push(key);
      routesUsed.add(key);
    }
  };

  if (state.halted || state.trapped) {
    const dummy = emptyControl();
    const phasesHalted: CpuPhaseDetail[] = [
      { phase: 'fetch', title: 'Fetch', detail: 'CPU is stopped.', regs: `PC = ${hex(state.pc, 1)}` },
      { phase: 'decode', title: 'Decode', detail: 'No instruction is decoded while stopped.', regs: '' },
      { phase: 'execute', title: 'Execute', detail: 'No execution occurs.', regs: '' },
      { phase: 'writeback', title: 'Write-back', detail: 'State is held.', regs: `ACC ${hex(state.acc)}` }
    ];
    const record: CpuExecutionRecord = {
      cycle: state.cycles,
      pcBefore: state.pc,
      pcAfter: state.pc,
      ir: 0,
      opcode: 0,
      mnemonic: state.trapped ? 'TRAP' : 'HALT',
      operand: 0,
      supported: !state.trapped,
      aluOperation: 'NONE',
      aluA: 0,
      aluB: 0,
      aluResult: 0,
      aluResultRaw: 0,
      writeEnable: false,
      destination: 'none',
      carry: state.carryFlag,
      zero: state.zeroFlag,
      overflow: state.overflowFlag,
      halted: state.halted,
      phases: phasesHalted,
      control: dummy,
      routesUsed: [],
      phaseRoutes: { fetch: [], decode: [], execute: [], writeback: [] },
      diagnostics: [state.trapped ? 'CPU is trapped on an unsupported instruction. Reset to continue.' : 'CPU is halted. Reset to continue.'],
      stateBefore: before,
      stateAfter: cloneCpuState(state)
    };
    return { state: cloneCpuState(state), record, diagnostics: record.diagnostics };
  }

  const pcBefore = state.pc;
  const fetchAddress = routing.pcToRom ? state.pc : 0;
  if (!routing.pcToRom) diagnostics.push('Route PC → ROM is open: ROM uses address 0 instead of the program counter.');
  const romValue = program[fetchAddress] ?? 0;
  if (program.length === 0) diagnostics.push('ROM is empty. Load a program before clocking.');
  const ir = routing.romToIr ? romValue : 0;
  if (!routing.romToIr) diagnostics.push('Route ROM → IR is open: instruction register receives 0 (NOP).');
  control.fetch = true;
  use('fetch', ['pcToRom', 'romToIr']);

  const actual = disassembleByte(ir);
  const info = opcodeInfo((ir >> 4) & 0x0f);
  const opcode = (ir >> 4) & 0x0f;
  const operand = ir & 0x0f;
  let mnemonic = actual.mnemonic;
  let supported = actual.supported;
  if (!routing.irToDecoder) {
    diagnostics.push('Route IR → decoder is open: the control unit sees NOP.');
    mnemonic = 'NOP';
    supported = true;
  } else if (!supported) {
    diagnostics.push(`Unsupported opcode 0x${opcode.toString(16).toUpperCase()} at address ${hex(pcBefore, 1)}. Execution traps.`);
  }
  control.decode = true;
  use('decode', ['irToDecoder']);

  if (routing.irToDecoder && supported) {
    control.writeAcc = opcode === 0x1 || opcode === 0x2 || opcode === 0x3 || opcode === 0x5;
    control.writeRam = opcode === 0x4;
    control.readRam = opcode === 0x5;
    control.aluActive = opcode === 0x2 || opcode === 0x3;
    control.halt = opcode === 0xf;
    control.writePc = opcode !== 0xf;
    if (opcode === 0x6) control.jump = true;
    if (opcode === 0x7) control.jump = routing.flagsToControl && state.zeroFlag;
  } else if (routing.irToDecoder && !supported) {
    control.writePc = false;
  } else {
    // Decoder path open: the control unit sees NOP.
    control.writePc = true;
  }

  let aluOperation: AluOperation = 'NONE';
  let aluA = 0;
  let aluB = 0;
  let aluResult = 0;
  let aluRaw = 0;
  let writeEnable = false;
  let destination = 'none';
  let pcAfter = pcBefore;
  let executionDetail = '';
  let writebackDetail = '';

  if (!routing.irToDecoder) {
    // The control unit only sees NOP.
    use('execute', ['controlToPc']);
    if (routing.controlToPc) {
      pcAfter = (pcBefore + 1) & 0x0f;
      control.writePc = true;
      writeEnable = true;
      destination = 'PC';
      writebackDetail = `PC ← ${hex(pcAfter, 1)} (NOP).`;
    } else {
      diagnostics.push('Route Control → PC update is open: PC cannot advance.');
      pcAfter = pcBefore;
      writebackDetail = 'PC held: write path is open.';
    }
    executionDetail = 'Decoded control word is NOP because the IR → decoder path is open.';
  } else if (!supported) {
    next.trapped = true;
    executionDetail = `Unsupported opcode nibble ${opcode.toString(16).toUpperCase()}. No operation is performed and execution traps.`;
    writebackDetail = 'Trap latched. PC holds on the unsupported word.';
    phases.push(
      { phase: 'fetch', title: 'Fetch', detail: `ROM[${hex(fetchAddress, 1)}] → IR = ${hex(ir)}.`, regs: `PC ${binary(pcBefore, 4)}` },
      { phase: 'decode', title: 'Decode', detail: `Unsupported opcode ${hex(opcode, 1)}.`, regs: `IR ${binary(ir, 8)}` },
      { phase: 'execute', title: 'Execute', detail: executionDetail, regs: 'No architectural state changed.' },
      { phase: 'writeback', title: 'Write-back', detail: writebackDetail, regs: `TRAP = 1` }
    );
    next.cycles = state.cycles + 1;
    const record: CpuExecutionRecord = {
      cycle: state.cycles,
      pcBefore,
      pcAfter,
      ir,
      opcode,
      mnemonic,
      operand,
      supported: false,
      aluOperation,
      aluA,
      aluB,
      aluResult,
      aluResultRaw: 0,
      writeEnable,
      destination: 'none',
      carry: next.carryFlag,
      zero: next.zeroFlag,
      overflow: next.overflowFlag,
      halted: false,
      phases,
      control,
      routesUsed: [...routesUsed],
      phaseRoutes,
      diagnostics,
      stateBefore: before,
      stateAfter: cloneCpuState(next)
    };
    return { state: next, record, diagnostics };
  } else {
    control.decode = true;
    switch (opcode) {
      case 0x0: {
        // NOP
        executionDetail = 'No register or memory data is changed.';
        if (routing.controlToPc) {
          pcAfter = (pcBefore + 1) & 0x0f;
          control.writePc = true;
          writeEnable = true;
          destination = 'PC';
          writebackDetail = `PC ← ${hex(pcAfter, 1)}.`;
        } else {
          diagnostics.push('Route Control → PC update is open: PC cannot advance.');
          writebackDetail = 'PC held: write path is open.';
        }
        use('execute', ['controlToPc']);
        use('writeback', ['controlToPc']);
        break;
      }
      case 0x1: {
        // LDI n
        const immediate = routing.immToAcc ? operand : 0;
        if (!routing.immToAcc) diagnostics.push('Route Immediate → ACC is open: accumulator would receive 0 instead of the immediate.');
        const canWrite = routing.controlToAcc;
        if (!canWrite) diagnostics.push('Route Control → ACC write is open: LDI cannot commit.');
        aluOperation = 'NONE';
        if (canWrite) {
          next.acc = immediate;
          next.zeroFlag = next.acc === 0;
          next.carryFlag = false;
          next.overflowFlag = false;
          writeEnable = true;
          destination = 'ACC';
          writebackDetail = `ACC ← ${hex(immediate)} (${immediate}).`;
        } else {
          writebackDetail = 'ACC held: write enable path is open.';
        }
        executionDetail = `Zero-extended immediate ${operand} is offered to the accumulator.`;
        if (routing.controlToPc) {
          pcAfter = (pcBefore + 1) & 0x0f;
          control.writePc = true;
          writebackDetail += ` PC ← ${hex(pcAfter, 1)}.`;
        } else {
          diagnostics.push('Route Control → PC update is open: PC cannot advance.');
          writebackDetail += ' PC held: write path is open.';
        }
        use('execute', ['immToAcc', 'controlToAcc']);
        use('writeback', ['immToAcc', 'controlToAcc', 'controlToPc']);
        break;
      }
      case 0x2:
      case 0x3: {
        // ADDI / SUBI
        const isAdd = opcode === 0x2;
        aluOperation = isAdd ? 'ADD' : 'SUB';
        aluA = routing.accToAlu ? state.acc : 0;
        aluB = routing.immToAlu ? operand : 0;
        if (!routing.accToAlu) diagnostics.push('Route ACC → ALU A is open: ALU operand A is 0.');
        if (!routing.immToAlu) diagnostics.push('Route Immediate → ALU B is open: ALU operand B is 0.');
        const outcome = isAdd ? aluAdd(aluA, aluB, config.alu) : aluSubtract(aluA, aluB, config.alu);
        aluResult = outcome.result;
        aluRaw = outcome.raw;
        control.aluActive = true;
        next.zeroFlag = outcome.zero;
        next.carryFlag = outcome.carry;
        next.overflowFlag = outcome.overflow;
        const canWrite = routing.controlToAcc && routing.aluToAcc;
        if (!routing.aluToAcc) diagnostics.push('Route ALU → ACC is open: the ALU result cannot be written back.');
        if (!routing.controlToAcc) diagnostics.push('Route Control → ACC write is open: the ALU result cannot be committed.');
        if (canWrite) {
          next.acc = outcome.result;
          writeEnable = true;
          destination = 'ACC';
          writebackDetail = `ACC ← ${hex(next.acc)} (${next.acc}); flags Z=${next.zeroFlag ? 1 : 0} C=${next.carryFlag ? 1 : 0} V=${next.overflowFlag ? 1 : 0}.`;
        } else {
          writebackDetail = 'ACC held: write-back path is open.';
        }
        const mode = isAdd ? config.alu?.add : config.alu?.subtract;
        executionDetail = `${isAdd ? 'Add' : 'Subtract'} ${aluA} ${isAdd ? '+' : '−'} ${aluB}: raw ${hex(aluRaw)} → ALU result ${hex(aluResult)}${mode && mode !== 'normal' ? ` (faulty profile: ${mode})` : ''}.`;
        if (routing.controlToPc) {
          pcAfter = (pcBefore + 1) & 0x0f;
          control.writePc = true;
          writebackDetail += ` PC ← ${hex(pcAfter, 1)}.`;
        } else {
          diagnostics.push('Route Control → PC update is open: PC cannot advance.');
          writebackDetail += ' PC held: write path is open.';
        }
        if (!routing.flagsToControl) {
          diagnostics.push('Route Zero flag → Control is open: JZ will not see ALU flags.');
        }
        use('execute', ['accToAlu', 'immToAlu', 'controlToAcc', 'aluToAcc']);
        use('writeback', ['aluToAcc', 'controlToAcc', 'controlToPc']);
        break;
      }
      case 0x4: {
        // STA a
        const address = routing.irToRamAddr ? operand : 0;
        const data = routing.accToRam ? state.acc : 0;
        if (!routing.irToRamAddr) diagnostics.push('Route IR → RAM address is open: RAM address is 0.');
        if (!routing.accToRam) diagnostics.push('Route ACC → RAM data is open: RAM receives 0.');
        const canWrite = routing.controlToRamWrite;
        if (!canWrite) diagnostics.push('Route Control → RAM write is open: STA cannot commit.');
        if (canWrite) {
          next.ram[address] = data;
          writeEnable = true;
          destination = `RAM[${hex(address, 1)}]`;
          writebackDetail = `RAM[${hex(address, 1)}] ← ${hex(data)} (${data}).`;
        } else {
          writebackDetail = 'RAM held: write enable path is open.';
        }
        executionDetail = `Address ${hex(address, 1)} and data ${hex(data)} are presented to RAM.`;
        if (routing.controlToPc) {
          pcAfter = (pcBefore + 1) & 0x0f;
          control.writePc = true;
          writebackDetail += ` PC ← ${hex(pcAfter, 1)}.`;
        } else {
          diagnostics.push('Route Control → PC update is open: PC cannot advance.');
          writebackDetail += ' PC held: write path is open.';
        }
        use('execute', ['irToRamAddr', 'accToRam', 'controlToRamWrite']);
        use('writeback', ['controlToRamWrite', 'controlToPc']);
        break;
      }
      case 0x5: {
        // LDA a
        const address = routing.irToRamAddr ? operand : 0;
        const data = routing.ramToAcc ? state.ram[address] ?? 0 : 0;
        if (!routing.irToRamAddr) diagnostics.push('Route IR → RAM address is open: RAM address is 0.');
        if (!routing.ramToAcc) diagnostics.push('Route RAM → ACC is open: accumulator receives 0.');
        const canWrite = routing.controlToAcc;
        if (!canWrite) diagnostics.push('Route Control → ACC write is open: LDA cannot commit.');
        if (canWrite) {
          next.acc = data;
          next.zeroFlag = data === 0;
          next.carryFlag = false;
          next.overflowFlag = false;
          writeEnable = true;
          destination = 'ACC';
          writebackDetail = `RAM[${hex(address, 1)}] (${hex(data)}) → ACC.`;
        } else {
          writebackDetail = 'ACC held: ACC write path is open.';
        }
        executionDetail = `RAM address ${hex(address, 1)} is read.`;
        if (routing.controlToPc) {
          pcAfter = (pcBefore + 1) & 0x0f;
          control.writePc = true;
          writebackDetail += ` PC ← ${hex(pcAfter, 1)}.`;
        } else {
          diagnostics.push('Route Control → PC update is open: PC cannot advance.');
          writebackDetail += ' PC held: write path is open.';
        }
        use('execute', ['irToRamAddr', 'ramToAcc', 'controlToAcc']);
        use('writeback', ['ramToAcc', 'controlToAcc', 'controlToPc']);
        break;
      }
      case 0x6: {
        // JMP a
        if (routing.controlToPc) {
          pcAfter = operand;
          control.writePc = true;
          writeEnable = true;
          destination = 'PC';
          writebackDetail = `PC ← ${hex(pcAfter, 1)}.`;
          executionDetail = `Unconditional jump target ${operand}.`;
          use('execute', ['controlToPc']);
          use('writeback', ['controlToPc']);
        } else {
          diagnostics.push('Route Control → PC update is open: JMP cannot change the program counter.');
          writebackDetail = 'PC held: jump path is open.';
          executionDetail = 'Jump target computed but the PC write path is open.';
          use('execute', ['controlToPc']);
          use('writeback', ['controlToPc']);
        }
        break;
      }
      case 0x7: {
        // JZ a
        const zero = routing.flagsToControl ? state.zeroFlag : false;
        if (!routing.flagsToControl) {
          diagnostics.push('Route Zero flag → Control is open: JZ always behaves as not-taken.');
        }
        if (!routing.controlToPc) {
          diagnostics.push('Route Control → PC update is open: JZ cannot change the program counter.');
          writebackDetail = 'PC held: branch path is open.';
          executionDetail = `Zero flag is ${state.zeroFlag ? 1 : 0}; branch decision cannot reach the PC.`;
        } else if (zero) {
          pcAfter = operand;
          writeEnable = true;
          destination = 'PC';
          writebackDetail = `Zero flag = 1 → PC ← ${hex(pcAfter, 1)}.`;
          executionDetail = `Zero flag is 1; branch target ${operand} is selected.`;
        } else {
          pcAfter = (pcBefore + 1) & 0x0f;
          writeEnable = true;
          destination = 'PC';
          writebackDetail = `Zero flag = 0 → PC ← ${hex(pcAfter, 1)}.`;
          executionDetail = 'Zero flag is 0; the branch is not taken.';
        }
        use('execute', ['flagsToControl', 'controlToPc']);
        use('writeback', ['controlToPc']);
        break;
      }
      case 0xf: {
        // HALT
        next.halted = true;
        pcAfter = pcBefore;
        executionDetail = 'HALT decoded. No register or memory data is changed.';
        writebackDetail = `HALT latched. PC holds at ${hex(pcAfter, 1)}.`;
        use('execute', []);
        break;
      }
      default:
        executionDetail = 'No matching instruction.';
    }
  }

  // For JZ we updated pcAfter using final flags. Store.
  next.pc = pcAfter;
  next.cycles = state.cycles + 1;
  if (control.halt) next.halted = true;

  phases.push(
    {
      phase: 'fetch',
      title: 'Fetch',
      detail: `ROM[${hex(fetchAddress, 1)}] → IR = ${hex(ir)} (${binary(ir, 8)}).`,
      regs: `PC ${hex(pcBefore, 1)} · IR ${hex(ir)}`
    },
    {
      phase: 'decode',
      title: 'Decode',
      detail:
        !routing.irToDecoder
          ? 'IR → decoder is open, so the control unit sees NOP.'
          : supported
            ? `${mnemonic} ${[0x1, 0x2, 0x3, 0x4, 0x5, 0x6, 0x7].includes(opcode) ? operand : ''} decoded. ${info?.effect ?? ''}`.trim()
            : `Unsupported opcode 0x${opcode.toString(16).toUpperCase()}.`,
      regs: `Opcode ${hex(opcode, 1)} · operand ${hex(operand, 1)}`
    },
    {
      phase: 'execute',
      title: 'Execute',
      detail: executionDetail,
      regs:
        aluOperation === 'NONE'
          ? `ACC ${hex(state.acc)} → ${hex(next.acc)}`
          : `A ${hex(aluA)} · B ${hex(aluB)} → ${hex(aluResult)}`
    },
    {
      phase: 'writeback',
      title: 'Write-back',
      detail: writebackDetail,
      regs: `PC ${hex(pcBefore, 1)} → ${hex(pcAfter, 1)} · ACC ${hex(next.acc)}`
    }
  );

  const record: CpuExecutionRecord = {
    cycle: state.cycles,
    pcBefore,
    pcAfter,
    ir,
    opcode,
    mnemonic,
    operand,
    supported,
    aluOperation,
    aluA,
    aluB,
    aluResult,
    aluResultRaw: aluRaw,
    writeEnable,
    destination,
    carry: next.carryFlag,
    zero: next.zeroFlag,
    overflow: next.overflowFlag,
    halted: next.halted,
    phases,
    control,
    routesUsed: [...routesUsed],
    phaseRoutes,
    diagnostics,
    stateBefore: before,
    stateAfter: cloneCpuState(next)
  };

  return { state: next, record, diagnostics };
}

export function runCpu(program: number[], config: CpuStepConfig, maxSteps = 512): CpuRunResult {
  let state = createCpuState();
  const records: CpuExecutionRecord[] = [];
  while (!state.halted && !state.trapped && records.length < maxSteps) {
    const result = stepCpu(state, program, config);
    state = result.state;
    records.push(result.record);
  }
  return { state, records, cycles: records.length };
}

export function cpuFingerprint(state: CpuState): string {
  return hashString(
    JSON.stringify({
      acc: state.acc,
      pc: state.pc,
      ram: state.ram,
      halted: state.halted,
      trapped: state.trapped,
      carry: state.carryFlag,
      zero: state.zeroFlag,
      overflow: state.overflowFlag
    })
  );
}

export function programFingerprint(bytes: number[]): string {
  return hashString(bytes.map((b) => b.toString(16).padStart(2, '0')).join('-'));
}

export function cpuSummary(state: CpuState): string {
  return `ACC ${hex(state.acc)} · PC ${hex(state.pc, 1)} · ${state.halted ? 'HALT' : state.trapped ? 'TRAP' : 'running'}`;
}

export function supportedOpcodeText(byte: number): string {
  const dis = disassembleByte(byte);
  return dis.supported ? dis.mnemonic : 'unsupported';
}
