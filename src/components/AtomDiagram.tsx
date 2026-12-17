import { SHELL_CAPACITIES, deriveAtom } from '../model/atoms';
import type { AtomDraft } from '../model/types';

interface ElectronPos {
  key: string;
  shell: number;
  index: number;
  x: number;
  y: number;
  valence: boolean;
  ghost: boolean;
}

const SHELL_RADII = [86, 136, 180, 220];
const CENTER = 320;

function nucleonPositions(count: number): Array<{ x: number; y: number }> {
  if (count <= 0) return [];
  const positions: Array<{ x: number; y: number }> = [];
  const rings = [
    { count: Math.min(1, count), r: 0 },
    { count: Math.min(4, Math.max(0, count - 1)), r: 11 },
    { count: Math.min(8, Math.max(0, count - 5)), r: 23 },
    { count: Math.min(15, Math.max(0, count - 13)), r: 34 }
  ];
  let placed = 0;
  for (const ring of rings) {
    for (let i = 0; i < ring.count; i += 1) {
      const angle = (i / Math.max(1, ring.count)) * Math.PI * 2 - Math.PI / 2 + placed * 0.17;
      positions.push({ x: CENTER + Math.cos(angle) * ring.r, y: CENTER + Math.sin(angle) * ring.r });
      placed += 1;
    }
  }
  while (positions.length < count) {
    const i = positions.length;
    const angle = i * 2.399963229728653;
    const r = 8 + Math.sqrt(i) * 6.2;
    positions.push({ x: CENTER + Math.cos(angle) * r, y: CENTER + Math.sin(angle) * r });
  }
  return positions.slice(0, count);
}

function electronPositions(protons: number, electrons: number, shells: number[]): ElectronPos[] {
  const result: ElectronPos[] = [];
  const maxShells = Math.max(1, shells.length, 1);
  const missing = Math.max(0, protons - electrons);
  shells.forEach((count, shellIndex) => {
    const radius = SHELL_RADII[Math.min(shellIndex, SHELL_RADII.length - 1)] ?? 220;
    const isOuter = shellIndex === shells.length - 1;
    const phase = -Math.PI / 2 + shellIndex * 0.34;
    for (let i = 0; i < count; i += 1) {
      const angle = phase + (i / Math.max(1, count)) * Math.PI * 2;
      result.push({
        key: `e-${shellIndex}-${i}-${electrons}`,
        shell: shellIndex,
        index: i,
        x: CENTER + Math.cos(angle) * radius,
        y: CENTER + Math.sin(angle) * radius,
        valence: isOuter,
        ghost: false
      });
    }
    if (isOuter && missing > 0) {
      const target = Math.min(SHELL_CAPACITIES[shellIndex] ?? 8, count + missing);
      for (let i = count; i < target; i += 1) {
        const angle = phase + (i / Math.max(1, target)) * Math.PI * 2;
        result.push({
          key: `ghost-${shellIndex}-${i}-${protons}`,
          shell: shellIndex,
          index: i,
          x: CENTER + Math.cos(angle) * radius,
          y: CENTER + Math.sin(angle) * radius,
          valence: true,
          ghost: true
        });
      }
    }
  });
  if (shells.length === 0 && missing > 0) {
    const radius = SHELL_RADII[0] ?? 86;
    const target = Math.min(SHELL_CAPACITIES[0] ?? 2, missing);
    for (let i = 0; i < target; i += 1) {
      const angle = -Math.PI / 2 + (i / Math.max(1, target)) * Math.PI * 2;
      result.push({
        key: `ghost-0-${i}-${protons}`,
        shell: 0,
        index: i,
        x: CENTER + Math.cos(angle) * radius,
        y: CENTER + Math.sin(angle) * radius,
        valence: true,
        ghost: true
      });
    }
  }
  void maxShells;
  return result;
}

export function AtomDiagram({
  draft,
  compact = false,
  showElectronLabels = true
}: {
  draft: Pick<AtomDraft, 'protons' | 'neutrons' | 'electrons'>;
  compact?: boolean;
  showElectronLabels?: boolean;
}) {
  const derived = deriveAtom(draft.protons, draft.neutrons, draft.electrons);
  const shellCount = Math.max(3, derived.shells.length);
  const protons = nucleonPositions(Math.max(0, Math.min(28, draft.protons)));
  const neutrons = nucleonPositions(Math.max(0, Math.min(28, draft.neutrons))).map((p, i) => ({
    ...p,
    x: p.x + 3.5 * Math.cos(i * 1.7),
    y: p.y - 3.5 * Math.sin(i * 1.7)
  }));
  const electrons = electronPositions(draft.protons, draft.electrons, derived.shells);
  const maxRadius = SHELL_RADII[Math.min(shellCount - 1, SHELL_RADII.length - 1)] ?? 220;
  const spread = maxRadius + 66;

  return (
    <div className={`atom-diagram ${compact ? 'is-compact' : ''}`}>
      <svg
        viewBox={`${CENTER - spread} ${CENTER - spread - 8} ${spread * 2} ${spread * 2}`}
        role="img"
        aria-label={`${derived.element.name} atom: ${draft.protons} protons, ${draft.neutrons} neutrons, ${draft.electrons} electrons. Electron shells ${derived.shells.join(', ')}. Net charge ${derived.charge}.`}
      >
        <defs>
          <radialGradient id="nucleus-fill" cx="45%" cy="40%" r="65%">
            <stop offset="0%" stopColor="#243040" />
            <stop offset="100%" stopColor="#161F2A" />
          </radialGradient>
        </defs>
        {Array.from({ length: shellCount }, (_, index) => {
          const radius = SHELL_RADII[Math.min(index, SHELL_RADII.length - 1)] ?? 220;
          return (
            <g key={`ring-${index}`}>
              <circle
                cx={CENTER}
                cy={CENTER}
                r={radius}
                fill="none"
                stroke="#2A3542"
                strokeWidth={1}
                strokeDasharray={index % 2 === 0 ? '2 6' : '1 6'}
                opacity={0.9}
              />
              {showElectronLabels && index < Math.max(3, derived.shells.length) && (
                <text
                  x={CENTER}
                  y={CENTER - radius - 8}
                  textAnchor="middle"
                  className="shell-caption"
                >
                  {derived.shells[index] ?? 0}e
                </text>
              )}
            </g>
          );
        })}

        {/* Nucleus */}
        <circle cx={CENTER} cy={CENTER} r={48} fill="url(#nucleus-fill)" stroke="#2A3542" strokeWidth={1.2} />
        {neutrons.map((p, i) => (
          <circle
            key={`n-${i}`}
            cx={p.x}
            cy={p.y}
            r={4.3}
            fill="#5C6B7D"
            stroke="#0C1016"
            strokeWidth={0.6}
            opacity={0.95}
          />
        ))}
        {protons.map((p, i) => (
          <circle
            key={`p-${i}`}
            cx={p.x}
            cy={p.y}
            r={4.3}
            fill="#FF7E85"
            stroke="#0C1016"
            strokeWidth={0.6}
            opacity={0.95}
          />
        ))}
        <circle cx={CENTER} cy={CENTER} r={49.5} fill="none" stroke="#0C1016" strokeWidth={4} opacity={0.55} />
        <text x={CENTER} y={CENTER + 3} textAnchor="middle" className="nucleus-symbol">
          {derived.element.symbol}
        </text>

        {/* Electrons */}
        {electrons.map((e) => (
          <g
            key={e.key}
            className={`electron ${e.valence ? 'valence' : ''} ${e.ghost ? 'ghost' : ''}`}
            transform={`translate(${e.x} ${e.y})`}
          >
            {e.valence && !e.ghost && <circle r={14} className="valence-halo" />}
            <circle r={e.ghost ? 8.5 : 9} className="electron-disc" />
            {e.ghost ? (
              <path d="M -3.2 0 H 3.2" className="electron-mark" />
            ) : (
              <path d="M -3.4 0 H 3.4" className="electron-mark" />
            )}
            {showElectronLabels && e.valence && !e.ghost && (
              <title>{`Valence electron ${e.index + 1} in shell ${e.shell + 1}`}</title>
            )}
          </g>
        ))}

        {/* Ring guide labels */}
        <g className="atom-axis-labels">
          <text x={CENTER} y={CENTER - maxRadius - 28} textAnchor="middle" className="atom-title-label">
            {derived.element.name} · {derived.element.symbol}
          </text>
        </g>
      </svg>
    </div>
  );
}
