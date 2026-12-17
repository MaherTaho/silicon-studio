import { BUILTIN } from './constants';
import { BUILTIN_TRANSISTORS } from './builtinArtifacts';
import { derivePins, getPartPins } from './circuitGeometry';
import type {
  CircuitDesign,
  CircuitPart,
  CircuitPartType,
  CircuitWire,
  GateKind,
  PinRef,
  RevisionSnapshot
} from './types';
import { truthRowsForDesign } from './truth';

const BUILTIN_TIME = Date.UTC(2025, 0, 1);

function base(
  id: string,
  name: string,
  description: string,
  verified = true
): {
  id: string;
  name: string;
  revision: number;
  createdAt: number;
  updatedAt: number;
  description: string;
  verified: boolean;
  history: RevisionSnapshot[];
} {
  return {
    id,
    name,
    revision: 1,
    createdAt: BUILTIN_TIME,
    updatedAt: BUILTIN_TIME,
    description,
    verified,
    history: []
  };
}

export class CircuitBuilder {
  readonly parts: CircuitPart[] = [];
  readonly wires: CircuitWire[] = [];
  private wireCount = 0;
  private counts: Record<string, number> = {};

  constructor(
    readonly designId: string,
    readonly model: CircuitDesign['model'] = 'cmos'
  ) {}

  add(
    type: CircuitPartType,
    x: number,
    y: number,
    label?: string,
    extra?: Partial<CircuitPart>
  ): string {
    const prefix = typePrefix(type);
    this.counts[prefix] = (this.counts[prefix] ?? 0) + 1;
    const id = `${this.designId}-p${this.parts.length + 1}`;
    this.parts.push({
      id,
      type,
      x,
      y,
      label: label ?? `${prefix}${this.counts[prefix]}`,
      ...(extra ?? {})
    });
    return id;
  }

  input(label: string, x: number, y: number): string {
    return this.add('input', x, y, label);
  }

  output(label: string, x: number, y: number): string {
    return this.add('output', x, y, label);
  }

  vdd(x: number, y: number): string {
    return this.add('vdd', x, y);
  }

  gnd(x: number, y: number): string {
    return this.add('gnd', x, y);
  }

  pmos(x: number, y: number): string {
    return this.add('pmos', x, y);
  }

  nmos(x: number, y: number): string {
    return this.add('nmos', x, y);
  }

  gate(kind: GateKind, x: number, y: number): string {
    return this.add('logic-gate', x, y, undefined, { gateKind: kind });
  }

  dff(x: number, y: number): string {
    return this.add('dff', x, y);
  }

  dlatch(x: number, y: number): string {
    return this.add('dlatch', x, y);
  }

  wire(from: PinRef, to: PinRef): void {
    this.wireCount += 1;
    this.wires.push({
      id: `${this.designId}-w${this.wireCount}`,
      from: { ...from },
      to: { ...to }
    });
  }

  feed(source: PinRef, targets: PinRef[]): void {
    for (const target of targets) this.wire(source, target);
  }

  finish(options: {
    name: string;
    description: string;
    targetGate?: GateKind;
    assumptions: string[];
    verified?: boolean;
  }): CircuitDesign {
    const pinned = derivePins({ parts: this.parts });
    const builtInNmos = BUILTIN_TRANSISTORS.find((t) => t.id === BUILTIN.nmos);
    const builtInPmos = BUILTIN_TRANSISTORS.find((t) => t.id === BUILTIN.pmos);
    const parts = this.parts.map((part) => {
      if (part.type === 'nmos' && builtInNmos) {
        return {
          ...part,
          transistorRef: {
            id: builtInNmos.id,
            revision: builtInNmos.revision,
            name: builtInNmos.name,
            origin: 'built-in' as const
          }
        };
      }
      if (part.type === 'pmos' && builtInPmos) {
        return {
          ...part,
          transistorRef: {
            id: builtInPmos.id,
            revision: builtInPmos.revision,
            name: builtInPmos.name,
            origin: 'built-in' as const
          }
        };
      }
      return part;
    });
    const design: CircuitDesign = {
      ...base(this.designId, options.name, options.description, options.verified ?? true),
      type: 'circuit',
      model: this.model,
      parts,
      wires: this.wires,
      ...(options.targetGate ? { targetGate: options.targetGate } : {}),
      pins: pinned,
      tests: [],
      assumptions: options.assumptions
    };
    design.tests = truthRowsForDesign(design, () => undefined);
    const rowsHaveExpectation = design.tests.some((row) => row.expected !== undefined);
    if (options.targetGate && rowsHaveExpectation) {
      design.verified = design.tests.every((row) => row.pass === true);
    }
    return design;
  }
}

function typePrefix(type: CircuitPartType): string {
  switch (type) {
    case 'nmos':
      return 'N';
    case 'pmos':
      return 'P';
    case 'vdd':
      return 'VDD';
    case 'gnd':
      return 'GND';
    case 'resistor':
      return 'R';
    case 'switch':
      return 'SW';
    case 'input':
      return 'IN';
    case 'output':
      return 'OUT';
    case 'probe':
      return 'PR';
    case 'logic-gate':
      return 'G';
    case 'dff':
      return 'FF';
    case 'dlatch':
      return 'L';
    case 'register':
      return 'REG';
    case 'chip':
      return 'U';
  }
}

interface GatePins {
  a: PinRef[];
  b: PinRef[];
  output: PinRef;
}

interface InverterPins {
  input: PinRef[];
  output: PinRef;
}

function makeInverter(b: CircuitBuilder, x: number, y: number): InverterPins {
  const p = b.pmos(x, y);
  const n = b.nmos(x, y + 150);
  const v = b.vdd(x, y - 70);
  const g = b.gnd(x, y + 250);
  b.wire({ part: v, pin: 'p' }, { part: p, pin: 'top' });
  b.wire({ part: p, pin: 'bottom' }, { part: n, pin: 'top' });
  b.wire({ part: n, pin: 'bottom' }, { part: g, pin: 'p' });
  return {
    input: [
      { part: p, pin: 'g' },
      { part: n, pin: 'g' }
    ],
    output: { part: p, pin: 'bottom' }
  };
}

function makeNand(b: CircuitBuilder, x: number, y: number): GatePins {
  const pA = b.pmos(x, y);
  const pB = b.pmos(x + 150, y);
  const nA = b.nmos(x + 70, y + 130);
  const nB = b.nmos(x + 70, y + 230);
  const v = b.vdd(x + 70, y - 60);
  const g = b.gnd(x + 70, y + 310);
  b.wire({ part: v, pin: 'p' }, { part: pA, pin: 'top' });
  b.wire({ part: v, pin: 'p' }, { part: pB, pin: 'top' });
  b.wire({ part: pA, pin: 'bottom' }, { part: pB, pin: 'bottom' });
  b.wire({ part: pA, pin: 'bottom' }, { part: nA, pin: 'top' });
  b.wire({ part: nA, pin: 'bottom' }, { part: nB, pin: 'top' });
  b.wire({ part: nB, pin: 'bottom' }, { part: g, pin: 'p' });
  return {
    a: [
      { part: pA, pin: 'g' },
      { part: nA, pin: 'g' }
    ],
    b: [
      { part: pB, pin: 'g' },
      { part: nB, pin: 'g' }
    ],
    output: { part: pA, pin: 'bottom' }
  };
}

function makeNor(b: CircuitBuilder, x: number, y: number): GatePins {
  const pA = b.pmos(x, y);
  const pB = b.pmos(x, y + 100);
  const nA = b.nmos(x - 75, y + 230);
  const nB = b.nmos(x + 85, y + 230);
  const v = b.vdd(x, y - 60);
  const g = b.gnd(x + 5, y + 320);
  b.wire({ part: v, pin: 'p' }, { part: pA, pin: 'top' });
  b.wire({ part: pA, pin: 'bottom' }, { part: pB, pin: 'top' });
  b.wire({ part: pB, pin: 'bottom' }, { part: nA, pin: 'top' });
  b.wire({ part: pB, pin: 'bottom' }, { part: nB, pin: 'top' });
  b.wire({ part: nA, pin: 'bottom' }, { part: g, pin: 'p' });
  b.wire({ part: nB, pin: 'bottom' }, { part: g, pin: 'p' });
  return {
    a: [
      { part: pA, pin: 'g' },
      { part: nA, pin: 'g' }
    ],
    b: [
      { part: pB, pin: 'g' },
      { part: nB, pin: 'g' }
    ],
    output: { part: pB, pin: 'bottom' }
  };
}

function makeXor(b: CircuitBuilder, includeInverter: boolean): { output: PinRef; a: PinRef; b: PinRef } {
  const inputA = b.input('A', 80, 170);
  const inputB = b.input('B', 80, 520);

  const n1 = makeNand(b, 300, 80);
  const n2 = makeNand(b, 620, 80);
  const n3 = makeNand(b, 300, 430);
  const n4 = makeNand(b, 620, 430);

  const aSource: PinRef = { part: inputA, pin: 'out' };
  const bSource: PinRef = { part: inputB, pin: 'out' };

  b.feed(aSource, n1.a);
  b.feed(bSource, n1.b);
  b.feed(aSource, n2.a);
  b.feed(n1.output, n2.b);
  b.feed(bSource, n3.a);
  b.feed(n1.output, n3.b);
  b.feed(n2.output, n4.a);
  b.feed(n3.output, n4.b);

  if (includeInverter) {
    const inv = makeInverter(b, 930, 430);
    b.feed(n4.output, inv.input);
    const out = b.output('Y', 1160, 456);
    b.wire(inv.output, { part: out, pin: 'in' });
  } else {
    const out = b.output('Y', 960, 456);
    b.wire(n4.output, { part: out, pin: 'in' });
  }
  return { output: n4.output, a: aSource, b: bSource };
}

const CMOS_ASSUMPTIONS = [
  'Transistors are ideal complementary switches for logic evaluation; analog current and threshold behaviour are taught in the Transistor Lab.',
  'The truth table is derived from the saved netlist connectivity, not from the design name.',
  'Each PMOS source is tied to the local VDD symbol; each NMOS source is tied to the local ground symbol.',
  'A transistor channel is modelled as a bidirectional ideal switch controlled by its gate.'
];

function buildInverter(): CircuitDesign {
  const b = new CircuitBuilder(BUILTIN.inverter);
  const inputA = b.input('A', 160, 130);
  const inv = makeInverter(b, 360, 130);
  const out = b.output('Y', 580, 156);
  b.feed({ part: inputA, pin: 'out' }, inv.input);
  b.wire(inv.output, { part: out, pin: 'in' });
  return b.finish({
    name: 'CMOS inverter (NOT)',
    description: 'A complementary pair: one PMOS to VDD and one NMOS to ground share a gate input and an output node.',
    targetGate: 'NOT',
    assumptions: CMOS_ASSUMPTIONS
  });
}

function buildNand(): CircuitDesign {
  const b = new CircuitBuilder(BUILTIN.nand);
  const inputA = b.input('A', 100, 160);
  const inputB = b.input('B', 100, 270);
  const nand = makeNand(b, 340, 90);
  const out = b.output('Y', 700, 140);
  b.feed({ part: inputA, pin: 'out' }, nand.a);
  b.feed({ part: inputB, pin: 'out' }, nand.b);
  b.wire(nand.output, { part: out, pin: 'in' });
  return b.finish({
    name: 'CMOS NAND',
    description: 'Two parallel PMOS devices pull up; two series NMOS devices pull down only when both inputs are HIGH.',
    targetGate: 'NAND',
    assumptions: CMOS_ASSUMPTIONS
  });
}

function buildNor(): CircuitDesign {
  const b = new CircuitBuilder(BUILTIN.nor);
  const inputA = b.input('A', 110, 170);
  const inputB = b.input('B', 110, 280);
  const nor = makeNor(b, 370, 100);
  const out = b.output('Y', 730, 226);
  b.feed({ part: inputA, pin: 'out' }, nor.a);
  b.feed({ part: inputB, pin: 'out' }, nor.b);
  b.wire(nor.output, { part: out, pin: 'in' });
  return b.finish({
    name: 'CMOS NOR',
    description: 'Two series PMOS devices pull up only when both inputs are LOW; two parallel NMOS devices pull down otherwise.',
    targetGate: 'NOR',
    assumptions: CMOS_ASSUMPTIONS
  });
}

function buildAnd(): CircuitDesign {
  const b = new CircuitBuilder(BUILTIN.and);
  const inputA = b.input('A', 80, 160);
  const inputB = b.input('B', 80, 270);
  const nand = makeNand(b, 310, 90);
  const inv = makeInverter(b, 660, 155);
  const out = b.output('Y', 920, 181);
  b.feed({ part: inputA, pin: 'out' }, nand.a);
  b.feed({ part: inputB, pin: 'out' }, nand.b);
  b.feed(nand.output, inv.input);
  b.wire(inv.output, { part: out, pin: 'in' });
  return b.finish({
    name: 'CMOS AND',
    description: 'A NAND stage followed by a CMOS inverter: the second stage restores the AND polarity.',
    targetGate: 'AND',
    assumptions: CMOS_ASSUMPTIONS
  });
}

function buildOr(): CircuitDesign {
  const b = new CircuitBuilder(BUILTIN.or);
  const inputA = b.input('A', 90, 170);
  const inputB = b.input('B', 90, 280);
  const nor = makeNor(b, 350, 100);
  const inv = makeInverter(b, 760, 155);
  const out = b.output('Y', 1020, 181);
  b.feed({ part: inputA, pin: 'out' }, nor.a);
  b.feed({ part: inputB, pin: 'out' }, nor.b);
  b.feed(nor.output, inv.input);
  b.wire(inv.output, { part: out, pin: 'in' });
  return b.finish({
    name: 'CMOS OR',
    description: 'A NOR stage followed by a CMOS inverter: the second stage restores the OR polarity.',
    targetGate: 'OR',
    assumptions: CMOS_ASSUMPTIONS
  });
}

function buildXor(): CircuitDesign {
  const b = new CircuitBuilder(BUILTIN.xor);
  makeXor(b, false);
  return b.finish({
    name: 'CMOS XOR',
    description: 'Four NAND stages built from complementary transistor pairs implement the exclusive-OR function.',
    targetGate: 'XOR',
    assumptions: CMOS_ASSUMPTIONS
  });
}

function buildXnor(): CircuitDesign {
  const b = new CircuitBuilder(BUILTIN.xnor);
  makeXor(b, true);
  return b.finish({
    name: 'CMOS XNOR',
    description: 'A four-NAND XOR followed by a CMOS inverter gives the exclusive-NOR function.',
    targetGate: 'XNOR',
    assumptions: CMOS_ASSUMPTIONS
  });
}

export const BUILTIN_CMOS_CIRCUITS: CircuitDesign[] = [
  buildInverter(),
  buildNand(),
  buildNor(),
  buildAnd(),
  buildOr(),
  buildXor(),
  buildXnor()
];

const LOGIC_ASSUMPTIONS = [
  'Gate blocks use behavioural Boolean models; open a gate design in the Logic Gates Lab to inspect its transistor internals.',
  'Truth tables for combinational designs are generated by the same gate evaluator used at runtime.',
  'Sequential parts sample inputs on the rising clock edge; state is stored per runtime instance.'
];

function buildHalfAdder(): CircuitDesign {
  const b = new CircuitBuilder(BUILTIN.halfAdder, 'logic');
  const a = b.input('A', 80, 150);
  const bb = b.input('B', 80, 280);
  const x = b.gate('XOR', 330, 130);
  const an = b.gate('AND', 330, 280);
  const s = b.output('S', 600, 130);
  const c = b.output('C', 600, 280);
  b.feed({ part: a, pin: 'out' }, [
    { part: x, pin: 'a' },
    { part: an, pin: 'a' }
  ]);
  b.feed({ part: bb, pin: 'out' }, [
    { part: x, pin: 'b' },
    { part: an, pin: 'b' }
  ]);
  b.wire({ part: x, pin: 'y' }, { part: s, pin: 'in' });
  b.wire({ part: an, pin: 'y' }, { part: c, pin: 'in' });
  return b.finish({
    name: 'Half adder',
    description: 'Sum is XOR(A,B); carry is AND(A,B). Sum and carry are separate outputs.',
    assumptions: LOGIC_ASSUMPTIONS
  });
}

function buildFullAdder(): CircuitDesign {
  const b = new CircuitBuilder(BUILTIN.fullAdder, 'logic');
  const a = b.input('A', 70, 100);
  const bb = b.input('B', 70, 210);
  const cin = b.input('CIN', 70, 400);
  const x1 = b.gate('XOR', 310, 90);
  const x2 = b.gate('XOR', 570, 130);
  const an1 = b.gate('AND', 310, 290);
  const an2 = b.gate('AND', 570, 340);
  const or = b.gate('OR', 810, 225);
  const s = b.output('S', 830, 130);
  const cout = b.output('COUT', 1040, 225);
  b.feed({ part: a, pin: 'out' }, [
    { part: x1, pin: 'a' },
    { part: an1, pin: 'a' }
  ]);
  b.feed({ part: bb, pin: 'out' }, [
    { part: x1, pin: 'b' },
    { part: an1, pin: 'b' }
  ]);
  b.feed({ part: x1, pin: 'y' }, [
    { part: x2, pin: 'a' },
    { part: an2, pin: 'a' }
  ]);
  b.feed({ part: cin, pin: 'out' }, [
    { part: x2, pin: 'b' },
    { part: an2, pin: 'b' }
  ]);
  b.feed({ part: an1, pin: 'y' }, [{ part: or, pin: 'a' }]);
  b.feed({ part: an2, pin: 'y' }, [{ part: or, pin: 'b' }]);
  b.wire({ part: x2, pin: 'y' }, { part: s, pin: 'in' });
  b.wire({ part: or, pin: 'y' }, { part: cout, pin: 'in' });
  return b.finish({
    name: 'Full adder',
    description: 'Two XOR gates produce the sum; two AND gates and one OR gate generate the carry. All eight input combinations are testable.',
    assumptions: LOGIC_ASSUMPTIONS
  });
}

function buildMux(): CircuitDesign {
  const b = new CircuitBuilder(BUILTIN.mux, 'logic');
  const sel = b.input('SEL', 70, 100);
  const a = b.input('A', 70, 250);
  const bb = b.input('B', 70, 400);
  const not = b.gate('NOT', 300, 100);
  const and1 = b.gate('AND', 520, 215);
  const and2 = b.gate('AND', 520, 390);
  const or = b.gate('OR', 790, 300);
  const y = b.output('Y', 1010, 300);
  b.feed({ part: sel, pin: 'out' }, [
    { part: not, pin: 'a' },
    { part: and2, pin: 'b' }
  ]);
  b.feed({ part: a, pin: 'out' }, [{ part: and1, pin: 'a' }]);
  b.feed({ part: bb, pin: 'out' }, [{ part: and2, pin: 'a' }]);
  b.feed({ part: not, pin: 'y' }, [{ part: and1, pin: 'b' }]);
  b.feed({ part: and1, pin: 'y' }, [{ part: or, pin: 'a' }]);
  b.feed({ part: and2, pin: 'y' }, [{ part: or, pin: 'b' }]);
  b.wire({ part: or, pin: 'y' }, { part: y, pin: 'in' });
  return b.finish({
    name: '2:1 multiplexer',
    description: 'Two AND gates steer A or B based on SEL; an OR gate combines the selected path.',
    assumptions: LOGIC_ASSUMPTIONS
  });
}

function buildDecoder(): CircuitDesign {
  const b = new CircuitBuilder(BUILTIN.decoder2to4, 'logic');
  const a = b.input('A', 70, 120);
  const bb = b.input('B', 70, 360);
  const na = b.gate('NOT', 290, 80);
  const nb = b.gate('NOT', 290, 360);
  const g0 = b.gate('AND', 540, 50);
  const g1 = b.gate('AND', 540, 160);
  const g2 = b.gate('AND', 540, 270);
  const g3 = b.gate('AND', 540, 380);
  const y0 = b.output('Y0', 800, 50);
  const y1 = b.output('Y1', 800, 160);
  const y2 = b.output('Y2', 800, 270);
  const y3 = b.output('Y3', 800, 380);
  b.feed({ part: a, pin: 'out' }, [
    { part: na, pin: 'a' },
    { part: g1, pin: 'a' },
    { part: g3, pin: 'a' }
  ]);
  b.feed({ part: bb, pin: 'out' }, [
    { part: nb, pin: 'a' },
    { part: g2, pin: 'b' },
    { part: g3, pin: 'b' }
  ]);
  b.feed({ part: na, pin: 'y' }, [
    { part: g0, pin: 'a' },
    { part: g2, pin: 'a' }
  ]);
  b.feed({ part: nb, pin: 'y' }, [
    { part: g0, pin: 'b' },
    { part: g1, pin: 'b' }
  ]);
  b.wire({ part: g0, pin: 'y' }, { part: y0, pin: 'in' });
  b.wire({ part: g1, pin: 'y' }, { part: y1, pin: 'in' });
  b.wire({ part: g2, pin: 'y' }, { part: y2, pin: 'in' });
  b.wire({ part: g3, pin: 'y' }, { part: y3, pin: 'in' });
  return b.finish({
    name: '2-to-4 decoder',
    description: 'Two inverters and four AND gates decode a two-bit address into four one-hot outputs.',
    assumptions: LOGIC_ASSUMPTIONS
  });
}

function buildDLatch(): CircuitDesign {
  const b = new CircuitBuilder(BUILTIN.dlatch, 'logic');
  const d = b.input('D', 120, 140);
  const en = b.input('EN', 120, 290);
  const latch = b.add('dlatch', 470, 210);
  const q = b.output('Q', 730, 170);
  const qb = b.output('QB', 730, 270);
  b.wire({ part: d, pin: 'out' }, { part: latch, pin: 'd' });
  b.wire({ part: en, pin: 'out' }, { part: latch, pin: 'en' });
  b.wire({ part: latch, pin: 'q' }, { part: q, pin: 'in' });
  b.wire({ part: latch, pin: 'qb' }, { part: qb, pin: 'in' });
  return b.finish({
    name: 'D latch',
    description: 'A level-sensitive storage element: Q follows D while EN is HIGH and holds Q when EN goes LOW.',
    assumptions: [...LOGIC_ASSUMPTIONS, 'The D latch is a primitve storage block in this scale; its internal gates are not expanded.']
  });
}

function buildDff(): CircuitDesign {
  const b = new CircuitBuilder(BUILTIN.dff, 'logic');
  const d = b.input('D', 120, 140);
  const clk = b.input('CLK', 120, 290);
  const ff = b.add('dff', 470, 210);
  const q = b.output('Q', 730, 170);
  const qb = b.output('QB', 730, 270);
  b.wire({ part: d, pin: 'out' }, { part: ff, pin: 'd' });
  b.wire({ part: clk, pin: 'out' }, { part: ff, pin: 'clk' });
  b.wire({ part: ff, pin: 'q' }, { part: q, pin: 'in' });
  b.wire({ part: ff, pin: 'qb' }, { part: qb, pin: 'in' });
  return b.finish({
    name: 'D flip-flop',
    description: 'An edge-triggered storage element: Q samples D on the rising clock edge and holds between edges.',
    assumptions: [...LOGIC_ASSUMPTIONS, 'The D flip-flop is a primitive storage block; a different edge, D or CLK is diagnosed.']
  });
}

function buildCounter(): CircuitDesign {
  const b = new CircuitBuilder(BUILTIN.counter4, 'logic');
  const clk = b.input('CLK', 70, 230);
  const ff0 = b.dff(280, 160);
  const ff1 = b.dff(540, 160);
  const ff2 = b.dff(800, 160);
  const ff3 = b.dff(1060, 160);
  const q0 = b.output('Q0', 330, 330);
  const q1 = b.output('Q1', 590, 330);
  const q2 = b.output('Q2', 850, 330);
  const q3 = b.output('Q3', 1110, 330);
  b.wire({ part: clk, pin: 'out' }, { part: ff0, pin: 'clk' });
  for (const ff of [ff0, ff1, ff2, ff3]) {
    b.wire({ part: ff, pin: 'qb' }, { part: ff, pin: 'd' });
  }
  b.wire({ part: ff0, pin: 'qb' }, { part: ff1, pin: 'clk' });
  b.wire({ part: ff1, pin: 'qb' }, { part: ff2, pin: 'clk' });
  b.wire({ part: ff2, pin: 'qb' }, { part: ff3, pin: 'clk' });
  b.wire({ part: ff0, pin: 'q' }, { part: q0, pin: 'in' });
  b.wire({ part: ff1, pin: 'q' }, { part: q1, pin: 'in' });
  b.wire({ part: ff2, pin: 'q' }, { part: q2, pin: 'in' });
  b.wire({ part: ff3, pin: 'q' }, { part: q3, pin: 'in' });
  return b.finish({
    name: '4-bit ripple counter',
    description: 'Four toggle-configured D flip-flops cascade through inverted outputs. Q3 Q2 Q1 Q0 show the count.',
    assumptions: [...LOGIC_ASSUMPTIONS, 'The counter is built from the saved D flip-flop primitive and its Q-bar outputs.']
  });
}

export const BUILTIN_LOGIC_CIRCUITS: CircuitDesign[] = [
  buildHalfAdder(),
  buildFullAdder(),
  buildMux(),
  buildDecoder(),
  buildDLatch(),
  buildDff(),
  buildCounter()
];

export const BUILTIN_CIRCUITS: CircuitDesign[] = [...BUILTIN_CMOS_CIRCUITS, ...BUILTIN_LOGIC_CIRCUITS];

export function newCircuitDraft(
  model: CircuitDesign['model'],
  name: string,
  kind: 'blank' | 'nand-xor'
): CircuitDesign {
  const id = `draft-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  if (kind === 'nand-xor') {
    const b = new CircuitBuilder(id, 'logic');
    b.input('A', 100, 150);
    b.input('B', 100, 300);
    b.output('Y', 820, 220);
    return b.finish({
      name,
      description: 'Four-NAND XOR challenge. Add exactly four NAND gates and wire A, B to Y.',
      targetGate: 'XOR',
      assumptions: LOGIC_ASSUMPTIONS,
      verified: false
    });
  }
  if (model === 'logic') {
    const b = new CircuitBuilder(id, 'logic');
    b.input('A', 100, 150);
    b.input('B', 100, 250);
    b.output('Y', 620, 200);
    return b.finish({
      name,
      description: 'Blank logic design. Add gates or saved components, then connect named inputs and outputs.',
      assumptions: LOGIC_ASSUMPTIONS,
      verified: false
    });
  }
  const b = new CircuitBuilder(id, 'cmos');
  const a = b.input('A', 120, 180);
  const y = b.output('Y', 700, 180);
  void a;
  void y;
  return b.finish({
    name,
    description: 'Blank transistor-level design. Add saved transistors, rails and wires.',
    assumptions: CMOS_ASSUMPTIONS,
    verified: false
  });
}

export function duplicateCircuitAsDraft(design: CircuitDesign, name?: string): CircuitDesign {
  const now = Date.now();
  return {
    ...design,
    id: `draft-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    name: name ?? `${design.name} copy`,
    revision: 1,
    createdAt: now,
    updatedAt: now,
    verified: false,
    history: [],
    parts: design.parts.map((p) => ({ ...p })),
    wires: design.wires.map((w) => ({ ...w, from: { ...w.from }, to: { ...w.to } })),
    pins: { inputs: [...design.pins.inputs], outputs: [...design.pins.outputs] },
    tests: [],
    assumptions: [...design.assumptions]
  };
}

export function designPinLabels(design: CircuitDesign): { inputs: string[]; outputs: string[] } {
  return derivePins(design);
}

export function designHasPin(design: CircuitDesign, partId: string, pin: string): boolean {
  const part = design.parts.find((p) => p.id === partId);
  if (!part) return false;
  return getPartPins(part).some((p) => p.key === pin);
}
