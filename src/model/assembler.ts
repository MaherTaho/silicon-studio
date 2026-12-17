import type { AssembledProgram, AssemblerDiagnostic } from './types';

export interface OpcodeInfo {
  code: number;
  mnemonic: string;
  hasOperand: boolean;
  description: string;
  effect: string;
}

export const OPCODES: OpcodeInfo[] = [
  { code: 0x0, mnemonic: 'NOP', hasOperand: false, description: 'No operation', effect: 'Advance without a data change' },
  { code: 0x1, mnemonic: 'LDI', hasOperand: true, description: 'Load immediate', effect: 'Load n into the accumulator' },
  { code: 0x2, mnemonic: 'ADDI', hasOperand: true, description: 'Add immediate', effect: 'Add n to the accumulator' },
  { code: 0x3, mnemonic: 'SUBI', hasOperand: true, description: 'Subtract immediate', effect: 'Subtract n from the accumulator' },
  { code: 0x4, mnemonic: 'STA', hasOperand: true, description: 'Store accumulator', effect: 'Write the accumulator to RAM address a' },
  { code: 0x5, mnemonic: 'LDA', hasOperand: true, description: 'Load accumulator', effect: 'Load RAM address a into the accumulator' },
  { code: 0x6, mnemonic: 'JMP', hasOperand: true, description: 'Jump', effect: 'Set the next program counter to a' },
  { code: 0x7, mnemonic: 'JZ', hasOperand: true, description: 'Jump if zero', effect: 'Jump to a if the accumulator is zero' },
  { code: 0xf, mnemonic: 'HALT', hasOperand: false, description: 'Halt', effect: 'Stop and hold the current program counter' }
];

export const DEFAULT_PROGRAM_SOURCE = `LDI 5
ADDI 3
STA 10
HALT`;

export const DEFAULT_PROGRAM_BYTES = [0x15, 0x23, 0x4a, 0xf0];

export function opcodeInfo(code: number): OpcodeInfo | undefined {
  return OPCODES.find((op) => op.code === (code & 0x0f));
}

export const MNEMONIC_TO_OPCODE: Record<string, OpcodeInfo> = Object.fromEntries(
  OPCODES.map((op) => [op.mnemonic, op])
);

export function disassembleByte(byte: number): { mnemonic: string; operand: number; supported: boolean } {
  const opcode = (byte >> 4) & 0x0f;
  const operand = byte & 0x0f;
  const info = opcodeInfo(opcode);
  if (!info) return { mnemonic: `OP_${opcode.toString(16).toUpperCase()}`, operand, supported: false };
  return { mnemonic: info.mnemonic, operand, supported: true };
}

export function instructionText(byte: number): string {
  const dis = disassembleByte(byte);
  if (!dis.supported) return `UNKNOWN ${byte.toString(16).toUpperCase().padStart(2, '0')}`;
  const info = MNEMONIC_TO_OPCODE[dis.mnemonic];
  return info?.hasOperand ? `${dis.mnemonic} ${dis.operand}` : dis.mnemonic;
}

interface PendingLabelRef {
  line: number;
  column: number;
  label: string;
  instructionIndex: number;
}

function diagnostic(line: number, column: number, message: string, severity: 'error' | 'warning' = 'error'): AssemblerDiagnostic {
  return { line, column, severity, message };
}

/**
 * Strictly assemble the educational 8-bit accumulator instruction set.
 * Lines may contain a label, an instruction, or both. Comments begin at `;`.
 */
export function assemble(source: string): AssembledProgram {
  const normalized = source.replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const diagnostics: AssemblerDiagnostic[] = [];
  const labels: Record<string, number> = {};
  const labelLines = new Map<string, number>();
  const lineToAddr: Record<number, number> = {};
  const addrToLine: Record<number, number> = {};
  const pendingRefs: PendingLabelRef[] = [];
  const instructions: Array<{ byte: number; line: number }> = [];

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const lineNumber = lineIndex + 1;
    const rawLine = lines[lineIndex] ?? '';
    const withoutComment = rawLine.split(';')[0] ?? '';
    let rest = withoutComment.trim();
    const originalColumn = rawLine.length - rawLine.trimStart().length + 1;
    if (rest.length === 0) continue;

    // One or more labels may precede an instruction.
    let labelMatch = /^([A-Za-z_][A-Za-z0-9_]*)\s*:/.exec(rest);
    while (labelMatch) {
      const label = labelMatch[1] ?? '';
      if (labels[label] !== undefined) {
        diagnostics.push(diagnostic(lineNumber, originalColumn, `Duplicate label “${label}”.`));
      } else {
        labels[label] = instructions.length;
        labelLines.set(label, lineNumber);
      }
      rest = rest.slice(labelMatch[0].length).trim();
      labelMatch = /^([A-Za-z_][A-Za-z0-9_]*)\s*:/.exec(rest);
    }
    if (rest.length === 0) continue;

    const instructionMatch = /^([A-Za-z]+)(?:\s+(.*))?$/.exec(rest);
    if (!instructionMatch) {
      diagnostics.push(diagnostic(lineNumber, originalColumn, `Invalid syntax: “${rest}”. Expected MNEMONIC or MNEMONIC operand.`));
      continue;
    }
    const mnemonic = (instructionMatch[1] ?? '').toUpperCase();
    const operandText = (instructionMatch[2] ?? '').trim();
    const info = MNEMONIC_TO_OPCODE[mnemonic];
    if (!info) {
      diagnostics.push(diagnostic(lineNumber, originalColumn, `Unknown instruction “${mnemonic}”.`));
      continue;
    }
    if (!info.hasOperand) {
      if (operandText.length > 0) {
        diagnostics.push(diagnostic(lineNumber, originalColumn, `${mnemonic} does not take an operand.`));
      }
      const index = instructions.length;
      if (index >= 16) {
        diagnostics.push(diagnostic(lineNumber, originalColumn, 'Program exceeds the ROM capacity of 16 words.'));
      } else {
        instructions.push({ byte: info.code << 4, line: lineNumber });
        lineToAddr[lineNumber] = index;
        addrToLine[index] = lineNumber;
      }
      continue;
    }
    if (operandText.length === 0) {
      diagnostics.push(diagnostic(lineNumber, originalColumn, `${mnemonic} needs an operand from 0 to 15 or a label.`));
      continue;
    }
    const operandColumn = Math.max(originalColumn, rawLine.indexOf(operandText) + 1);
    const numeric = parseOperandNumber(operandText);
    let operand: number | undefined;
    if (numeric !== null) {
      operand = numeric;
      if (operand < 0 || operand > 15) {
        diagnostics.push(diagnostic(lineNumber, operandColumn, `Operand ${operandText} is outside the supported range 0–15.`));
        continue;
      }
    } else if (info.code === 0x6 || info.code === 0x7) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(operandText)) {
        diagnostics.push(diagnostic(lineNumber, operandColumn, `Invalid jump target “${operandText}”. Use a label or an address 0–15.`));
        continue;
      }
      const index = instructions.length;
      if (index >= 16) {
        diagnostics.push(diagnostic(lineNumber, originalColumn, 'Program exceeds the ROM capacity of 16 words.'));
        continue;
      }
      pendingRefs.push({ line: lineNumber, column: operandColumn, label: operandText, instructionIndex: index });
      instructions.push({ byte: info.code << 4, line: lineNumber });
      lineToAddr[lineNumber] = index;
      addrToLine[index] = lineNumber;
      continue;
    } else {
      diagnostics.push(diagnostic(lineNumber, operandColumn, `Operand “${operandText}” must be an unsigned number from 0 to 15.`));
      continue;
    }
    const index = instructions.length;
    if (index >= 16) {
      diagnostics.push(diagnostic(lineNumber, originalColumn, 'Program exceeds the ROM capacity of 16 words.'));
      continue;
    }
    instructions.push({ byte: (info.code << 4) | operand, line: lineNumber });
    lineToAddr[lineNumber] = index;
    addrToLine[index] = lineNumber;
  }

  for (const ref of pendingRefs) {
    const target = labels[ref.label];
    if (target === undefined) {
      diagnostics.push(diagnostic(ref.line, ref.column, `Unknown label “${ref.label}”.`));
      continue;
    }
    if (target > 15) {
      diagnostics.push(diagnostic(ref.line, ref.column, `Label “${ref.label}” resolves past address 15.`));
      continue;
    }
    const instruction = instructions[ref.instructionIndex];
    if (!instruction) continue;
    const opcode = (instruction.byte >> 4) & 0x0f;
    instruction.byte = (opcode << 4) | target;
  }

  diagnostics.sort((a, b) => a.line - b.line || a.column - b.column);
  return {
    source,
    bytes: instructions.map((i) => i.byte),
    labels,
    lineToAddr,
    addrToLine,
    diagnostics,
    assembledAt: Date.now()
  };
}

export function parseOperandNumber(text: string): number | null {
  if (/^[0-9]+$/.test(text)) return Number.parseInt(text, 10);
  if (/^0x[0-9a-fA-F]+$/.test(text)) return Number.parseInt(text.slice(2), 16);
  return null;
}

export function programErrors(program: AssembledProgram): AssemblerDiagnostic[] {
  return program.diagnostics.filter((d) => d.severity === 'error');
}

export function programIsValid(program: AssembledProgram): boolean {
  return programErrors(program).length === 0 && program.bytes.length > 0;
}

export function bytesToHex(bytes: number[]): string {
  return bytes.map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');
}

export function lineForAddress(program: AssembledProgram | undefined, address: number): number | undefined {
  if (!program) return undefined;
  return program.addrToLine[address];
}

export function defaultLoadedProgram(source = DEFAULT_PROGRAM_SOURCE): AssembledProgram {
  const assembled = assemble(source);
  return {
    ...assembled,
    bytes: [...assembled.bytes],
    assembledAt: Date.now()
  };
}
