import { opcodeInfo } from './assembler';
import { aluAdd, aluSubtract } from './cpu';
import type { AluMode, AluProfile, CpuControlSignals } from './types';

export type AluBenchOp = 'ADD' | 'SUB' | 'AND' | 'OR' | 'XOR' | 'NOT' | 'PASS_A' | 'PASS_B';

export const ALU_BENCH_OPS: Array<{ value: AluBenchOp; label: string }> = [
  { value: 'ADD', label: 'ADD' },
  { value: 'SUB', label: 'SUB' },
  { value: 'AND', label: 'AND' },
  { value: 'OR', label: 'OR' },
  { value: 'XOR', label: 'XOR' },
  { value: 'NOT', label: 'NOT A' },
  { value: 'PASS_A', label: 'PASS A' },
  { value: 'PASS_B', label: 'PASS B' }
];

export function maskFor(width: number): number {
  if (width >= 32) return 0xffffffff;
  return (1 << width) - 1;
}

export function clampBus(value: number, width: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(maskFor(width), Math.round(value)));
}

export function maxFor(width: number): number {
  return maskFor(width);
}

export function binaryBits(value: number, width: number): number[] {
  const bits: number[] = [];
  for (let i = 0; i < width; i += 1) bits.push((value >> i) & 1);
  return bits;
}

export function binaryString(value: number, width: number): string {
  return (value >>> 0).toString(2).padStart(width, '0').slice(-width);
}

export function hexString(value: number, width: number): string {
  return `0x${(value >>> 0).toString(16).toUpperCase().padStart(Math.ceil(width / 4), '0')}`;
}

export function busReadouts(value: number, width: number): { binary: string; hex: string; decimal: string } {
  return {
    binary: binaryString(value, width),
    hex: hexString(value, width),
    decimal: String(value >>> 0)
  };
}

export function toggleBit(value: number, bit: number, width: number): number {
  return clampBus(value ^ (1 << bit), width);
}

function signedOverflowAdd(a: number, b: number, result: number, width: number): boolean {
  const signBit = 1 << (width - 1);
  return ((~(a ^ b) & (a ^ result)) & signBit) !== 0;
}

function signedOverflowSub(a: number, b: number, result: number, width: number): boolean {
  const signBit = 1 << (width - 1);
  return (((a ^ b) & (a ^ result)) & signBit) !== 0;
}

function applyMode(mode: AluMode, raw: number, width: number): number {
  const mask = maskFor(width);
  switch (mode) {
    case 'normal':
      return raw & mask;
    case 'zero':
      return 0;
    case 'invert':
      return (~raw) & mask;
    case 'plusOne':
      return (raw + 1) & mask;
  }
}

export interface AdderOutcome {
  sum: number;
  carry: boolean;
  zero: boolean;
  overflow: boolean;
  raw: number;
}

export function adderCompute(a: number, b: number, carryIn: boolean, width: number): AdderOutcome {
  const mask = maskFor(width);
  const aa = a & mask;
  const bb = b & mask;
  const raw = aa + bb + (carryIn ? 1 : 0);
  const sum = raw & mask;
  return {
    sum,
    carry: raw > mask,
    zero: sum === 0,
    overflow: signedOverflowAdd(aa, bb, sum, width),
    raw
  };
}

export interface AluOutcome {
  result: number;
  carry: boolean;
  zero: boolean;
  overflow: boolean;
  raw: number;
}

export function aluBenchCompute(
  op: AluBenchOp,
  a: number,
  b: number,
  profile: AluProfile,
  width: number
): AluOutcome {
  const mask = maskFor(width);
  const aa = a & mask;
  const bb = b & mask;
  if (op === 'ADD') {
    if (width === 8) {
      const outcome = aluAdd(aa, bb, profile);
      return { result: outcome.result, carry: outcome.carry, zero: outcome.zero, overflow: outcome.overflow, raw: outcome.raw };
    }
    const raw = aa + bb;
    const result = applyMode(profile.add, raw, width);
    return {
      result,
      carry: raw > mask,
      zero: result === 0,
      overflow: signedOverflowAdd(aa, bb, result, width),
      raw
    };
  }
  if (op === 'SUB') {
    if (width === 8) {
      const outcome = aluSubtract(aa, bb, profile);
      return { result: outcome.result, carry: outcome.carry, zero: outcome.zero, overflow: outcome.overflow, raw: outcome.raw };
    }
    const raw = (aa - bb + mask + 1) & mask;
    const result = applyMode(profile.subtract, raw, width);
    return {
      result,
      carry: aa >= bb,
      zero: result === 0,
      overflow: signedOverflowSub(aa, bb, result, width),
      raw
    };
  }
  let raw = 0;
  switch (op) {
    case 'AND':
      raw = aa & bb;
      break;
    case 'OR':
      raw = aa | bb;
      break;
    case 'XOR':
      raw = aa ^ bb;
      break;
    case 'NOT':
      raw = ~aa;
      break;
    case 'PASS_A':
      raw = aa;
      break;
    case 'PASS_B':
      raw = bb;
      break;
  }
  const result = raw & mask;
  return { result, carry: false, zero: result === 0, overflow: false, raw };
}

export function registerStep(current: number, d: number, writeEnable: boolean, width: number): number {
  return writeEnable ? clampBus(d, width) : clampBus(current, width);
}

export function pcStep(current: number, nextValue: number, load: boolean, width: number): number {
  return load ? clampBus(nextValue, width) : (clampBus(current, width) + 1) & maskFor(width);
}

export function controlForOpcode(opcode: number, zeroFlag: boolean): CpuControlSignals {
  const info = opcodeInfo(opcode & 0x0f);
  const supported = !!info;
  const op = opcode & 0x0f;
  return {
    fetch: true,
    decode: true,
    writeAcc: supported && [0x1, 0x2, 0x3, 0x5].includes(op),
    writeRam: supported && op === 0x4,
    readRam: supported && op === 0x5,
    writePc: supported && op !== 0xf,
    jump: supported && (op === 0x6 || (op === 0x7 && zeroFlag)),
    halt: supported && op === 0xf,
    aluActive: supported && [0x2, 0x3].includes(op)
  };
}

export function controlSignalsList(control: CpuControlSignals): Array<{ key: keyof CpuControlSignals; label: string; on: boolean }> {
  return [
    { key: 'fetch', label: 'Fetch', on: control.fetch },
    { key: 'decode', label: 'Decode', on: control.decode },
    { key: 'writeAcc', label: 'Write ACC', on: control.writeAcc },
    { key: 'writeRam', label: 'Write RAM', on: control.writeRam },
    { key: 'readRam', label: 'Read RAM', on: control.readRam },
    { key: 'writePc', label: 'Write PC', on: control.writePc },
    { key: 'jump', label: 'Jump', on: control.jump },
    { key: 'halt', label: 'Halt', on: control.halt },
    { key: 'aluActive', label: 'ALU active', on: control.aluActive }
  ];
}

export function opcodeMnemonic(opcode: number): { mnemonic: string; supported: boolean; text: string } {
  const info = opcodeInfo(opcode & 0x0f);
  if (!info) return { mnemonic: `OP_${opcode.toString(16).toUpperCase()}`, supported: false, text: 'Unsupported opcode — trap' };
  return {
    mnemonic: info.mnemonic,
    supported: true,
    text: info.hasOperand ? `${info.mnemonic} ${opcode & 0x0f}` : info.mnemonic
  };
}
