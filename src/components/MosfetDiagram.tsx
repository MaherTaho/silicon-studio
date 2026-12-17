import type { MaterialKind, TransistorDraft } from '../model/types';
import type { TransistorEvaluation } from '../model/transistor';
import { materialShortLabel } from '../model/materials';

function kindFill(kind: MaterialKind | undefined, region: 'body' | 'source' | 'drain', channel: 'nmos' | 'pmos'): string {
  if (kind === 'n' || kind === 'n-plus') return region === 'body' ? '#16242f' : '#173129';
  if (kind === 'p' || kind === 'p-plus') return region === 'body' ? '#292026' : '#30231e';
  return channel === 'nmos'
    ? region === 'body'
      ? '#292026'
      : '#173129'
    : region === 'body'
      ? '#16242f'
      : '#30231e';
}

function kindStroke(kind: MaterialKind | undefined, channel: 'nmos' | 'pmos'): string {
  if (kind === 'n' || kind === 'n-plus') return '#2e6a59';
  if (kind === 'p' || kind === 'p-plus') return '#7a5b31';
  return channel === 'nmos' ? '#54333b' : '#345a7e';
}

export function MosfetDiagram({
  draft,
  evaluation,
  bodyKind,
  sourceKind,
  drainKind
}: {
  draft: TransistorDraft;
  evaluation: TransistorEvaluation;
  bodyKind: MaterialKind | undefined;
  sourceKind: MaterialKind | undefined;
  drainKind: MaterialKind | undefined;
}) {
  const isNmos = draft.channel === 'nmos';
  const bodyFill = kindFill(bodyKind, 'body', draft.channel);
  const sourceFill = kindFill(sourceKind, 'source', draft.channel);
  const drainFill = kindFill(drainKind, 'drain', draft.channel);
  const bodyStroke = kindStroke(bodyKind, draft.channel);
  const sourceStroke = kindStroke(sourceKind, draft.channel);
  const drainStroke = kindStroke(drainKind, draft.channel);
  const regionLabel = isNmos ? 'N+' : 'P+';
  const bodyTypeText = bodyKind === 'p' || bodyKind === 'p-plus' ? 'P-type' : bodyKind === 'n' || bodyKind === 'n-plus' ? 'N-type' : 'material';
  const channelOn = evaluation.channel;
  const connectedSource = draft.sourceConnected;
  const connectedDrain = draft.drainConnected;
  const connectedGate = draft.gateConnected;
  const showBodyTie = evaluation.bodyTieValid;
  const sourceX = 233;
  const drainX = 527;
  const gateX = 380;
  const currentLabel = evaluation.currentDirection;
  const on = evaluation.on;

  return (
    <div className="mosfet-diagram">
      <svg
        viewBox="0 0 760 480"
        role="img"
        aria-label={`Planar ${isNmos ? 'NMOS' : 'PMOS'} cross-section. ${bodyTypeText} body, ${regionLabel} source and drain. Gate ${draft.insulated ? 'insulated' : 'not insulated'}. Channel ${channelOn ? 'formed' : 'not formed'}. Current ${currentLabel}.`}
      >
        <defs>
          <marker id="mos-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 1 1 L 9 5 L 1 9" fill="none" stroke="#5ee7c2" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          </marker>
          <pattern id="gate-hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="7" stroke="#52667b" strokeWidth="1" opacity="0.55" />
          </pattern>
        </defs>

        <text x="22" y="24" className="mos-title">
          PLANAR {isNmos ? 'NMOS' : 'PMOS'} CROSS-SECTION
        </text>
        <text x="738" y="24" textAnchor="end" className="mos-scale-note">
          teaching diagram · not to scale
        </text>

        {/* Terminal voltage labels */}
        <text x={gateX} y={38} textAnchor="middle" className={`terminal-label ${connectedGate ? '' : 'is-open'}`}>
          G · {draft.gateV.toFixed(2)} V
        </text>
        <text x={sourceX} y={74} textAnchor="middle" className={`terminal-label ${connectedSource ? '' : 'is-open'}`}>
          S · {draft.sourceV.toFixed(2)} V
        </text>
        <text x={drainX} y={74} textAnchor="middle" className={`terminal-label ${connectedDrain ? '' : 'is-open'}`}>
          D · {draft.drainV.toFixed(2)} V
        </text>

        {/* Body */}
        <rect
          x={110}
          y={180}
          width={540}
          height={200}
          rx={12}
          fill={bodyFill}
          stroke={evaluation.typeValid ? bodyStroke : '#a54b52'}
          strokeWidth={evaluation.typeValid ? 1.8 : 2.2}
          strokeDasharray={evaluation.typeValid ? undefined : '6 4'}
        />
        <text x={380} y={354} textAnchor="middle" className="body-label">
          {bodyTypeText} body
        </text>
        <text x={380} y={370} textAnchor="middle" className="mos-sub-label">
          {bodyKind ? materialShortLabel(bodyKind) : 'unknown material'} {draft.channel === 'nmos' ? '· holes are majority' : '· electrons are majority'}
        </text>

        {/* Doped source and drain regions */}
        <rect x={160} y={180} width={146} height={100} rx={9} fill={sourceFill} stroke={sourceStroke} strokeWidth={1.5} />
        <rect x={454} y={180} width={146} height={100} rx={9} fill={drainFill} stroke={drainStroke} strokeWidth={1.5} />
        <text x={233} y={224} textAnchor="middle" className="region-label">{regionLabel}</text>
        <text x={527} y={224} textAnchor="middle" className="region-label">{regionLabel}</text>
        <text x={233} y={243} textAnchor="middle" className="mos-sub-label">source</text>
        <text x={527} y={243} textAnchor="middle" className="mos-sub-label">drain</text>

        {/* Channel inversion layer */}
        <rect
          x={306}
          y={180}
          width={148}
          height={14}
          rx={4}
          className={`channel-layer ${channelOn ? 'is-on' : 'is-off'}`}
        />
        {!channelOn && (
          <text x={380} y={206} textAnchor="middle" className="channel-note">
            no conducting channel
          </text>
        )}

        {/* Gate oxide and electrode */}
        <rect
          x={306}
          y={160}
          width={148}
          height={20}
          rx={2}
          fill={draft.insulated ? '#adc1d5' : '#ff7e85'}
          fillOpacity={draft.insulated ? 0.18 : 0.2}
          stroke={draft.insulated ? '#98adc2' : '#ff7e85'}
          strokeWidth={draft.insulated ? 1.3 : 1.8}
          strokeDasharray={draft.insulated ? undefined : '4 3'}
        />
        <rect x={296} y={108} width={168} height={52} rx={7} fill="url(#gate-hatch)" stroke="#63778c" strokeWidth={1.5} />
        <text x={380} y={139} textAnchor="middle" className="gate-label">GATE</text>
        <text x={380} y={173} textAnchor="middle" className="oxide-label">
          {draft.insulated ? 'gate oxide · insulating' : 'no insulation'}
        </text>

        {/* Leads */}
        <line x1={gateX} y1={54} x2={gateX} y2={108} className={`lead ${connectedGate ? '' : 'is-open'}`} />
        <circle cx={gateX} cy={54} r={5} className={`terminal ${connectedGate ? '' : 'is-open'}`} />
        <line x1={sourceX} y1={88} x2={sourceX} y2={180} className={`lead ${connectedSource ? '' : 'is-open'}`} />
        <circle cx={sourceX} cy={88} r={5} className={`terminal ${connectedSource ? '' : 'is-open'}`} />
        <line x1={drainX} y1={88} x2={drainX} y2={180} className={`lead ${connectedDrain ? '' : 'is-open'}`} />
        <circle cx={drainX} cy={88} r={5} className={`terminal ${connectedDrain ? '' : 'is-open'}`} />

        {/* Body contact */}
        <line x1={380} y1={380} x2={380} y2={424} className={`lead ${showBodyTie ? '' : 'is-open'}`} />
        <circle cx={380} cy={424} r={5} className={`terminal ${showBodyTie ? '' : 'is-open'}`} />
        <text x={380} y={448} textAnchor="middle" className={`body-tie-label ${showBodyTie ? '' : 'is-open'}`}>
          {showBodyTie ? 'BODY TIED TO SOURCE' : 'BODY FLOATING'}
        </text>

        {/* Current direction arrow */}
        {on && evaluation.currentMa > 0 ? (
          <g className="current-flow">
            <line
              x1={currentLabel === 'D→S' ? 530 : 230}
              y1={300}
              x2={currentLabel === 'D→S' ? 230 : 530}
              y2={300}
              markerEnd="url(#mos-arrow)"
            />
            <text x={380} y={286} textAnchor="middle" className="current-label">
              I_D = {evaluation.currentMa.toFixed(2)} mA · {currentLabel}
            </text>
          </g>
        ) : on && evaluation.currentDirection === 'none (VDS = 0)' ? (
          <g className="current-flow">
            <text x={380} y={286} textAnchor="middle" className="current-label">
              CHANNEL ON · I_D = 0 because V_DS = 0
            </text>
            <line x1={300} y1={300} x2={460} y2={300} className="zero-current-line" />
          </g>
        ) : (
          <text x={380} y={300} textAnchor="middle" className="current-label idle">
            {evaluation.valid ? 'CHANNEL OFF · I_D ≈ 0' : 'ASSEMBLY INCOMPLETE'}
          </text>
        )}

        {!evaluation.typeValid && (
          <g className="device-warning">
            <rect x={166} y={304} width={428} height={30} rx={6} />
            <text x={380} y={324} textAnchor="middle">
              BODY / SOURCE / DRAIN MATERIALS DO NOT MATCH THIS DEVICE
            </text>
          </g>
        )}

        {!evaluation.insulationValid && (
          <g className="device-warning">
            <path d="M 380 142 L 380 198" className="insulation-break" />
            <text x={574} y={156} textAnchor="middle" className="insulation-warning">GATE LEAKS</text>
            <path d="M 548 145 L 600 145" className="insulation-break small" />
          </g>
        )}
      </svg>
    </div>
  );
}
