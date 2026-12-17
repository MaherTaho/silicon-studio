import type { ChallengeId, LabId } from './types';

export interface Story {
  mission: string;
  concept: string;
  prediction: {
    prompt: string;
    options: string[];
    correctIndex: number;
    explanation: string;
  };
  experiment: string;
  test: string;
  nextStep: string;
  nextLab?: LabId;
  nextLabel?: string;
}

export const STORIES: Record<LabId, Story> = {
  atomic: {
    mission: 'Make a neutral silicon atom.',
    concept:
      'The number of protons fixes which element an atom is. Electrons are much lighter and only change its net charge.',
    prediction: {
      prompt: 'You have silicon (14 protons, 14 neutrons) with 13 electrons. Add one electron. What happens?',
      options: ['It becomes phosphorus', 'It stays silicon and becomes neutral', 'It becomes aluminium'],
      correctIndex: 1,
      explanation:
        'Adding an electron changes only the charge: +1 becomes 0. The 14 protons still identify the element as silicon.'
    },
    experiment: 'Add one electron to the outer shell. Watch the charge counter and the 2 / 8 / 4 shell distribution.',
    test: 'The atom is neutral, has the 2 / 8 / 4 shell distribution and exposes exactly four valence electrons.',
    nextStep: 'Save your neutral silicon, then grow a crystal from it.',
    nextLab: 'semiconductor',
    nextLabel: 'Continue to Semiconductor Lab'
  },
  semiconductor: {
    mission: 'Grow a silicon crystal and dope it with phosphorus or boron.',
    concept:
      'Silicon shares four valence electrons with four neighbours. Phosphorus brings a spare electron; boron leaves one bond incomplete, which behaves like a mobile hole.',
    prediction: {
      prompt: 'Phosphorus replaces a silicon atom in the lattice. Its fifth valence electron is…',
      options: ['Locked inside a covalent bond', 'A mobile donor electron', 'A hole'],
      correctIndex: 1,
      explanation:
        'Four electrons complete the bonds. The fifth is only loosely bound, so it becomes a mobile negative carrier.'
    },
    experiment: 'Switch the dopant, move the concentration slider, then apply an electric field and watch the carrier arrows.',
    test: 'N-type material has an electron majority; P-type has a hole majority. Conventional current points opposite electron drift.',
    nextStep: 'Use a doped silicon profile to build a MOSFET.',
    nextLab: 'transistor',
    nextLabel: 'Continue to Transistor Lab'
  },
  transistor: {
    mission: 'Assemble and test a planar NMOS and PMOS.',
    concept:
      'A MOSFET is a voltage-controlled switch. The gate is separated from the body by an insulator, so voltage forms a channel without a steady gate current.',
    prediction: {
      prompt: 'For an NMOS, the gate-to-source voltage is below its positive threshold. What does the drain current do?',
      options: ['Conducts strongly', 'No channel, so the ideal drain current is zero', 'It becomes negative'],
      correctIndex: 1,
      explanation:
        'An enhancement-mode NMOS needs VGS above Vth to invert the P-type surface and form an N-type channel.'
    },
    experiment: 'Choose compatible materials, keep the gate insulated, set three terminal voltages, and vary width and length.',
    test: 'Valid materials, insulation, connected terminals and body tie. The channel turns on above threshold and can still carry zero net current when VS = VD.',
    nextStep: 'Place your saved transistors in a CMOS gate.',
    nextLab: 'logic',
    nextLabel: 'Continue to Logic Gates Lab'
  },
  logic: {
    mission: 'Wire a CMOS inverter and a NAND gate, then prove each truth table from connectivity.',
    concept:
      'A CMOS gate uses a pull-up network and a pull-down network. The output only has a strong level when one network conducts; the truth table comes from the wires, not from the name.',
    prediction: {
      prompt: 'When a CMOS inverter input is HIGH, the output is…',
      options: ['HIGH', 'LOW', 'Floating'],
      correctIndex: 1,
      explanation:
        'A HIGH input turns the NMOS ON and the PMOS OFF, pulling the output to ground through the NMOS.'
    },
    experiment: 'Toggle inputs on a built-in gate, disconnect the output to diagnose a floating node, then undo the disconnection.',
    test: 'For all input combinations the observed output matches the target. Floating outputs, conflicts and supply shorts are diagnosed.',
    nextStep: 'Combine saved gates into adders and clocked storage.',
    nextLab: 'digital',
    nextLabel: 'Continue to Digital Circuits Lab'
  },
  digital: {
    mission: 'Combine gates into adders, a multiplexer and clocked storage, then read timing traces.',
    concept:
      'Combinational circuits respond immediately. Sequential circuits sample inputs on a clock edge and hold their state between edges.',
    prediction: {
      prompt: 'A D flip-flop is holding 0. D is 1 while the clock stays LOW. Then the clock rises. What happens?',
      options: ['Q becomes 1 on the rising edge', 'Q becomes 1 immediately when D changes', 'Q stays 0 forever'],
      correctIndex: 0,
      explanation:
        'An edge-triggered flip-flop ignores D until the rising clock edge, then samples it.'
    },
    experiment: 'Build or edit a half adder, full adder, multiplexer, decoder, latch, D flip-flop or counter. Toggle inputs and pulse the clock.',
    test: 'All eight full-adder input combinations produce the correct sum and carry. Stored bits persist between edges and update together at an edge.',
    nextStep: 'Turn a circuit into a reusable component, then build CPU parts.',
    nextLab: 'components',
    nextLabel: 'Continue to CPU Components Lab'
  },
  components: {
    mission: 'Build and test an adder, ALU, register, PC, decoder, control unit, ROM and RAM.',
    concept:
      'The CPU is a team of small parts with a shared bus. Flags carry different meanings: carry is about bit 7 leaving the word, zero is about the whole result, and overflow is about signed range.',
    prediction: {
      prompt: 'On an 8-bit ALU, are carry and overflow the same flag?',
      options: ['Yes, both mean the same thing', 'No, carry is unsigned range and overflow is signed range', 'Only for subtraction'],
      correctIndex: 1,
      explanation:
        'Carry reports an unsigned wrap (or borrow), while overflow reports a signed two’s-complement wrap. A result can have one without the other.'
    },
    experiment: 'Test a ripple-carry adder and an ALU. Edit ROM or RAM, save a custom component and inspect its formula and assumptions.',
    test: 'Arithmetic and flags match the width. A register holds while write enable is low and commits when it is high at a rising edge.',
    nextStep: 'Choose a custom ALU and run your program in the CPU Lab.',
    nextLab: 'cpu',
    nextLabel: 'Continue to CPU Lab'
  },
  cpu: {
    mission: 'Run your 8-bit program on a fully wired reference CPU, then inspect the datapath.',
    concept:
      'The accumulator CPU fetches one byte per instruction, decodes the upper nibble and routes operands through the datapath. Each rising clock edge commits one instruction.',
    prediction: {
      prompt: 'The reference program LDI 5, ADDI 3, STA 10, HALT stores what at RAM address 10?',
      options: ['5', '8', '10'],
      correctIndex: 1,
      explanation:
        'LDI loads 5, ADDI 3 adds to get 8, then STA 10 writes the accumulator to RAM[10].'
    },
    experiment: 'Clock the four-instruction program, click a datapath block, and open the ALU inside. Swap to a faulty or custom ALU to see execution change.',
    test: 'The program reaches ACC = 8, RAM[10] = 8 and HALT after four rising edges. Open routes produce diagnostics and wrong or held results.',
    nextStep: 'Write your own program in the Programming Lab and step it.',
    nextLab: 'programming',
    nextLabel: 'Continue to Programming Lab'
  },
  programming: {
    mission: 'Assemble, load, step and breakpoint your own accumulator program.',
    concept:
      'An assembler translates mnemonics and labels into 8-bit words. The CPU commits one instruction per rising clock edge; the editor shows which source line that instruction came from.',
    prediction: {
      prompt: 'The first program stores its result at RAM address 10. Which source line produces the value 8?',
      options: ['LDI 5', 'ADDI 3', 'STA 10'],
      correctIndex: 1,
      explanation:
        'LDI 5 loads 5, ADDI 3 produces 8 in the accumulator, and STA 10 writes that 8 to RAM[10].'
    },
    experiment: 'Edit the preloaded program, add labels and breakpoints, assemble, load, then step or run.',
    test: 'The four-instruction program assembles to 15 23 4A F0 and reaches ACC 8, RAM[10] 8, HALT after four pulses. Invalid syntax and overlong programs are rejected.',
    nextStep: 'Return to the CPU Lab and inspect how the same program flows through hardware.',
    nextLab: 'cpu',
    nextLabel: 'Return to CPU Lab'
  }
};

export interface ChallengeMeta {
  id: ChallengeId;
  number: string;
  title: string;
  goal: string;
  detail: string;
  lab: LabId;
}

export const CHALLENGES: ChallengeMeta[] = [
  {
    id: 'nand-xor',
    number: 'A',
    title: 'Four-NAND XOR',
    goal: 'Build XOR from exactly four NAND blocks and pass all four input combinations.',
    detail: 'In the Digital Circuits Lab, use the challenge starter. Only NAND gates count as logic; additional inversions built from NANDs still count as NAND blocks.',
    lab: 'digital'
  },
  {
    id: 'hold-three',
    number: 'B',
    title: 'Hold through three clock pulses',
    goal: 'Store a value, disable write, then pulse the clock three times without changing the stored bit.',
    detail: 'Use the write-enabled register bench. The automated check watches the stored value and the write-enable state.',
    lab: 'digital'
  },
  {
    id: 'energy-budget',
    number: 'C',
    title: 'Lower energy, same result',
    goal: 'Save a CPU baseline, change the ALU, and reduce estimated energy while keeping the exact benchmark result.',
    detail: 'The comparison rejects the design if the accumulator, RAM, PC, halt state or loaded program differs.',
    lab: 'cpu'
  }
];
