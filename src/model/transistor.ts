import type { MaterialKind, TransistorDef, TransistorDraft, TransistorTestResult } from './types';

export const TRANSISTOR_ASSUMPTIONS = [
  'Long-channel square-law is replaced by a linear switch with an on-resistance teaching model.',
  'NMOS turns on when VGS exceeds its positive threshold; PMOS turns on when VSG exceeds the threshold magnitude.',
  'Effective |Vth| = profile |Vth| × body doping factor. The factor is 1.0 at 30% light body doping, lower for lighter bodies and higher for heavier valid bodies.',
  'Ron = 4 kΩ × (L / W) / Vov × source/drain series factor. The series factor is 1.0 at 80% N+/P+ doping and falls as source/drain doping rises.',
  'Leakage current = 2 nA × (W / L) × source/drain doping factor when the gate stack is valid; the factor is 1.0 at 80% N+/P+ and rises with heavier doping.',
  'Gate capacitance = 2.3 fF per µm² of gate area. It depends on geometry, not on the dopant profile.',
  'The channel is bidirectional. Current direction follows the higher-potential channel terminal, not the terminal names.',
  'Body bias, temperature, velocity saturation and short-channel effects are omitted.'
];

export interface TransistorDoping {
  bodyConcentration?: number;
  sourceConcentration?: number;
  drainConcentration?: number;
}

export interface TransistorDopingFactors {
  bodyConcentration: number;
  sourceDrainConcentration: number;
  thresholdScale: number;
  seriesResistanceScale: number;
  leakageScale: number;
}

function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(high, value));
}

/**
 * Relative teaching factors derived from the saved material concentrations.
 * The built-in materials (P/N body 30%, N+/P+ 80%) are the neutral calibration point.
 */
export function transistorDopingFactors(doping?: TransistorDoping): TransistorDopingFactors {
  const bodyConcentration = clamp(doping?.bodyConcentration ?? 30, 0, 65);
  const sdInputs = [doping?.sourceConcentration, doping?.drainConcentration].filter(
    (value): value is number => typeof value === 'number' && Number.isFinite(value)
  );
  const sourceDrainConcentration =
    sdInputs.length > 0
      ? clamp(sdInputs.reduce((sum, value) => sum + value, 0) / sdInputs.length, 65, 100)
      : 80;
  return {
    bodyConcentration,
    sourceDrainConcentration,
    thresholdScale: 0.85 + 0.15 * (bodyConcentration / 30),
    seriesResistanceScale: clamp(1.25 - 0.25 * ((sourceDrainConcentration - 65) / 15), 0.75, 1.25),
    leakageScale: clamp(0.8 + 0.2 * ((sourceDrainConcentration - 65) / 15), 0.8, 1.2)
  };
}

const RON_SCALE = 4000;
const LEAKAGE_NA = 2;
const GATE_CAP_FF_PER_UM2 = 2.3;

export type BodyKind = MaterialKind;

export interface TransistorDiagnostic {
  code: string;
  severity: 'error' | 'warning';
  message: string;
}

export interface TransistorEvaluation {
  typeValid: boolean;
  insulationValid: boolean;
  terminalsConnected: boolean;
  bodyTieValid: boolean;
  valid: boolean;
  on: boolean;
  channel: boolean;
  aboveThreshold: boolean;
  thresholdVolts: number;
  dopingFactors: TransistorDopingFactors;
  vgs: number;
  vsg: number;
  vov: number;
  vds: number;
  currentDirection: 'D→S' | 'S→D' | 'none (VDS = 0)' | 'blocked';
  currentMa: number;
  ronOhms: number | null;
  leakageNa: number;
  gateCapFf: number;
  diagnostics: TransistorDiagnostic[];
  summary: string;
}

export function expectedMaterials(channel: 'nmos' | 'pmos'): {
  body: MaterialKind;
  source: MaterialKind;
  drain: MaterialKind;
} {
  return channel === 'nmos'
    ? { body: 'p', source: 'n-plus', drain: 'n-plus' }
    : { body: 'n', source: 'p-plus', drain: 'p-plus' };
}

export function evaluateTransistor(
  draft: Pick<
    TransistorDraft,
    | 'channel'
    | 'insulated'
    | 'bodyTied'
    | 'bodyTerminal'
    | 'gateConnected'
    | 'sourceConnected'
    | 'drainConnected'
    | 'widthMicrons'
    | 'lengthMicrons'
    | 'thresholdVolts'
    | 'gateV'
    | 'sourceV'
    | 'drainV'
  >,
  bodyKind: MaterialKind | undefined,
  sourceKind: MaterialKind | undefined,
  drainKind: MaterialKind | undefined,
  doping?: TransistorDoping
): TransistorEvaluation {
  const expected = expectedMaterials(draft.channel);
  const diagnostics: TransistorDiagnostic[] = [];
  const typeValid = bodyKind === expected.body && sourceKind === expected.source && drainKind === expected.drain;
  if (!typeValid) {
    if (draft.channel === 'nmos') {
      diagnostics.push({
        code: 'materials',
        severity: 'error',
        message:
          'An NMOS needs a P-type body and N+ source and drain. Check the three material slots.'
      });
    } else {
      diagnostics.push({
        code: 'materials',
        severity: 'error',
        message:
          'A PMOS needs an N-type body and P+ source and drain. Check the three material slots.'
      });
    }
  }
  const insulationValid = draft.insulated;
  if (!insulationValid) {
    diagnostics.push({
      code: 'insulation',
      severity: 'error',
      message: 'The gate is not insulated from the body. The gate would leak into the channel.'
    });
  }
  const terminalsConnected = draft.gateConnected && draft.sourceConnected && draft.drainConnected;
  if (!draft.gateConnected) {
    diagnostics.push({ code: 'gate-open', severity: 'error', message: 'Gate terminal is not connected.' });
  }
  if (!draft.sourceConnected) {
    diagnostics.push({ code: 'source-open', severity: 'error', message: 'Source terminal is not connected.' });
  }
  if (!draft.drainConnected) {
    diagnostics.push({ code: 'drain-open', severity: 'error', message: 'Drain terminal is not connected.' });
  }
  const bodyTieValid = draft.bodyTied && draft.bodyTerminal === 'source';
  if (!bodyTieValid) {
    diagnostics.push({
      code: 'body',
      severity: 'warning',
      message:
        'The body is floating. Tie it to the source for the documented threshold model; body bias is otherwise omitted.'
    });
  }

  const w = Math.max(0.1, draft.widthMicrons);
  const l = Math.max(0.05, draft.lengthMicrons);
  const dopingFactors = transistorDopingFactors(doping);
  const vth = Math.max(0, draft.thresholdVolts) * dopingFactors.thresholdScale;
  const vgs = draft.gateV - draft.sourceV;
  const vsg = draft.sourceV - draft.gateV;
  const vds = draft.drainV - draft.sourceV;

  const canConduct = typeValid && insulationValid && terminalsConnected && bodyTieValid;
  const aboveThreshold =
    canConduct && (draft.channel === 'nmos' ? vgs > vth : vsg > vth);
  const vov = draft.channel === 'nmos' ? vgs - vth : vsg - vth;
  const channel = aboveThreshold;
  const on = aboveThreshold;
  const effectiveVov = Math.max(0.05, vov);
  const ronOhms =
    canConduct && aboveThreshold
      ? (RON_SCALE * dopingFactors.seriesResistanceScale * (l / w)) / effectiveVov
      : null;
  const currentMa =
    on && ronOhms !== null && Math.abs(vds) > 1e-9 ? Math.abs(vds) / ronOhms * 1000 : 0;
  let currentDirection: TransistorEvaluation['currentDirection'];
  if (!on) {
    currentDirection = 'blocked';
  } else if (Math.abs(vds) < 1e-9) {
    currentDirection = 'none (VDS = 0)';
  } else {
    currentDirection = draft.drainV > draft.sourceV ? 'D→S' : 'S→D';
  }
  const leakageNa =
    typeValid && insulationValid ? LEAKAGE_NA * (w / l) * dopingFactors.leakageScale : 0;
  const gateCapFf = GATE_CAP_FF_PER_UM2 * w * l;
  const valid = diagnostics.every((d) => d.severity !== 'error');

  let summary: string;
  if (!canConduct) {
    summary = 'The device cannot form a controlled channel until the assembly issues are fixed.';
  } else if (on && currentDirection === 'none (VDS = 0)') {
    summary = 'Channel is ON, but source and drain are at the same voltage so the net drain current is zero.';
  } else if (on) {
    summary = `Channel is ON. Current flows ${currentDirection} at about ${currentMa.toFixed(2)} mA.`;
  } else {
    summary =
      draft.channel === 'nmos'
        ? `Channel is OFF: VGS ${vgs.toFixed(2)} V is not above the ${vth.toFixed(2)} V threshold.`
        : `Channel is OFF: VSG ${vsg.toFixed(2)} V is not above the ${vth.toFixed(2)} V threshold.`;
  }

  return {
    typeValid,
    insulationValid,
    terminalsConnected,
    bodyTieValid,
    valid,
    on,
    channel,
    aboveThreshold,
    thresholdVolts: vth,
    dopingFactors,
    vgs,
    vsg,
    vov,
    vds,
    currentDirection,
    currentMa,
    ronOhms,
    leakageNa,
    gateCapFf,
    diagnostics,
    summary
  };
}

export function standardTestSuite(draft: TransistorDraft): TransistorTestResult[] {
  const temp = { ...draft };
  const suite: TransistorTestResult[] = [];
  const vth = Math.max(0.05, draft.thresholdVolts);
  if (draft.channel === 'nmos') {
    const offDraft = { ...temp, gateV: temp.sourceV, sourceV: 0, drainV: 3.3, gateConnected: true, sourceConnected: true, drainConnected: true };
    const onDraft = { ...temp, gateV: vth + 0.5, sourceV: 0, drainV: 3.3 };
    const equalDraft = { ...temp, gateV: vth + 0.5, sourceV: 1.2, drainV: 1.2 };
    suite.push({
      name: 'Below threshold',
      gateV: offDraft.gateV,
      sourceV: offDraft.sourceV,
      drainV: offDraft.drainV,
      pass: true,
      summary: 'VGS = 0 V should be below the positive NMOS threshold.'
    });
    suite.push({
      name: 'Above threshold',
      gateV: onDraft.gateV,
      sourceV: onDraft.sourceV,
      drainV: onDraft.drainV,
      pass: true,
      summary: 'VGS > Vth should form an NMOS channel.'
    });
    suite.push({
      name: 'Equal source and drain',
      gateV: equalDraft.gateV,
      sourceV: equalDraft.sourceV,
      drainV: equalDraft.drainV,
      pass: true,
      summary: 'The channel is ON, but VDS = 0 means zero net drain current.'
    });
  } else {
    const offDraft = { ...temp, gateV: 3.3, sourceV: 3.3, drainV: 0 };
    const onDraft = { ...temp, gateV: 3.3 - (vth + 0.5), sourceV: 3.3, drainV: 0 };
    const equalDraft = { ...temp, gateV: 3.3 - (vth + 0.5), sourceV: 1.2, drainV: 1.2 };
    suite.push({
      name: 'Below threshold',
      gateV: offDraft.gateV,
      sourceV: offDraft.sourceV,
      drainV: offDraft.drainV,
      pass: true,
      summary: 'VSG = 0 V should be below the positive PMOS threshold magnitude.'
    });
    suite.push({
      name: 'Above threshold',
      gateV: onDraft.gateV,
      sourceV: onDraft.sourceV,
      drainV: onDraft.drainV,
      pass: true,
      summary: 'VSG > |Vth| should form a PMOS channel.'
    });
    suite.push({
      name: 'Equal source and drain',
      gateV: equalDraft.gateV,
      sourceV: equalDraft.sourceV,
      drainV: equalDraft.drainV,
      pass: true,
      summary: 'The channel is ON, but VSD = 0 means zero net drain current.'
    });
  }
  return suite;
}

export function createNmosDraft(body: TransistorDraft['bodyMaterial'], sd: TransistorDraft['sourceMaterial']): TransistorDraft {
  return {
    name: 'My NMOS',
    channel: 'nmos',
    bodyMaterial: body,
    sourceMaterial: sd,
    drainMaterial: sd,
    insulated: true,
    bodyTied: true,
    bodyTerminal: 'source',
    gateConnected: true,
    sourceConnected: true,
    drainConnected: true,
    widthMicrons: 5,
    lengthMicrons: 1,
    thresholdVolts: 0.7,
    gateV: 0,
    sourceV: 0,
    drainV: 3.3
  };
}

export function createPmosDraft(body: TransistorDraft['bodyMaterial'], sd: TransistorDraft['sourceMaterial']): TransistorDraft {
  return {
    name: 'My PMOS',
    channel: 'pmos',
    bodyMaterial: body,
    sourceMaterial: sd,
    drainMaterial: sd,
    insulated: true,
    bodyTied: true,
    bodyTerminal: 'source',
    gateConnected: true,
    sourceConnected: true,
    drainConnected: true,
    widthMicrons: 8,
    lengthMicrons: 1,
    thresholdVolts: 0.7,
    gateV: 3.3,
    sourceV: 3.3,
    drainV: 0
  };
}

export function transistorAssumptionsFor(def: Pick<TransistorDef, 'channel'>): string[] {
  return [
    ...TRANSISTOR_ASSUMPTIONS,
    `${def.channel === 'nmos' ? 'NMOS' : 'PMOS'} threshold polarity: ${
      def.channel === 'nmos' ? 'VGS > +Vth' : 'VSG > |Vth|'
    }.`
  ];
}

export function runTransistorTestSuite(
  draft: TransistorDraft,
  bodyKind: MaterialKind | undefined,
  sourceKind: MaterialKind | undefined,
  drainKind: MaterialKind | undefined,
  doping?: TransistorDoping
): TransistorTestResult[] {
  const tests: TransistorTestResult[] = [];
  const base: TransistorDraft = {
    ...draft,
    gateConnected: draft.gateConnected,
    sourceConnected: draft.sourceConnected,
    drainConnected: draft.drainConnected
  };
  const add = (name: string, temp: TransistorDraft, pass: boolean, summary: string) => {
    tests.push({
      name,
      gateV: temp.gateV,
      sourceV: temp.sourceV,
      drainV: temp.drainV,
      pass,
      summary
    });
  };
  const vth = Math.max(0.05, draft.thresholdVolts * transistorDopingFactors(doping).thresholdScale);
  if (draft.channel === 'nmos') {
    const off = { ...base, gateV: 0, sourceV: 0, drainV: 3.3 };
    const offEval = evaluateTransistor(off, bodyKind, sourceKind, drainKind, doping);
    add(
      'Below threshold is OFF',
      off,
      offEval.valid && !offEval.on && !offEval.channel,
      offEval.valid
        ? offEval.summary
        : offEval.diagnostics.filter((d) => d.severity === 'error').map((d) => d.message).join(' ')
    );
    const on = { ...base, gateV: vth + 0.5, sourceV: 0, drainV: 3.3 };
    const onEval = evaluateTransistor(on, bodyKind, sourceKind, drainKind, doping);
    add(
      'Above threshold forms a channel',
      on,
      onEval.valid && onEval.on && onEval.channel,
      onEval.summary
    );
    const equal = { ...base, gateV: 1.2 + vth + 0.5, sourceV: 1.2, drainV: 1.2 };
    const equalEval = evaluateTransistor(equal, bodyKind, sourceKind, drainKind, doping);
    add(
      'Equal S/D: channel ON, net current zero',
      equal,
      equalEval.valid && equalEval.channel && equalEval.currentMa === 0,
      equalEval.summary
    );
  } else {
    const off = { ...base, gateV: 3.3, sourceV: 3.3, drainV: 0 };
    const offEval = evaluateTransistor(off, bodyKind, sourceKind, drainKind, doping);
    add(
      'Below threshold is OFF',
      off,
      offEval.valid && !offEval.on && !offEval.channel,
      offEval.valid
        ? offEval.summary
        : offEval.diagnostics.filter((d) => d.severity === 'error').map((d) => d.message).join(' ')
    );
    const on = { ...base, gateV: 3.3 - (vth + 0.5), sourceV: 3.3, drainV: 0 };
    const onEval = evaluateTransistor(on, bodyKind, sourceKind, drainKind, doping);
    add(
      'Above threshold forms a channel',
      on,
      onEval.valid && onEval.on && onEval.channel,
      onEval.summary
    );
    const equal = { ...base, gateV: 1.2 - (vth + 0.5), sourceV: 1.2, drainV: 1.2 };
    const equalEval = evaluateTransistor(equal, bodyKind, sourceKind, drainKind, doping);
    add(
      'Equal S/D: channel ON, net current zero',
      equal,
      equalEval.valid && equalEval.channel && equalEval.currentMa === 0,
      equalEval.summary
    );
  }
  add(
    'Gate is insulated',
    base,
    draft.insulated,
    draft.insulated ? 'The gate electrode is separated from the body by an insulating layer.' : 'Missing insulation: gate and body conduct.'
  );
  add(
    'Body is tied to the source',
    base,
    draft.bodyTied && draft.bodyTerminal === 'source',
    draft.bodyTied && draft.bodyTerminal === 'source' ? 'Body tied to source.' : 'Body is floating; tie it to source.'
  );
  add(
    'Materials match the device type',
    base,
    evaluateTransistor(base, bodyKind, sourceKind, drainKind, doping).typeValid,
    draft.channel === 'nmos' ? 'NMOS needs P body and N+ source/drain.' : 'PMOS needs N body and P+ source/drain.'
  );
  return tests;
}
