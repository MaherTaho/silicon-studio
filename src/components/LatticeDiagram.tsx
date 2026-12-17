import type { MaterialKind } from '../model/types';

interface LatticeSite {
  index: number;
  col: number;
  row: number;
  x: number;
  y: number;
  kind: 'Si' | 'P' | 'B';
}

interface LatticeBond {
  key: string;
  a: number;
  b: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  missing: number;
}

function hash01(value: number, seed: number): number {
  const x = Math.sin(value * 127.1 + seed * 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

function getNeighbours(size: number, col: number, row: number): Array<{ col: number; row: number }> {
  const result: Array<{ col: number; row: number }> = [];
  if (col + 1 < size) result.push({ col: col + 1, row });
  if (row + 1 < size) result.push({ col, row: row + 1 });
  if (col - 1 >= 0) result.push({ col: col - 1, row });
  if (row - 1 >= 0) result.push({ col, row: row - 1 });
  return result;
}

function buildLattice(
  dopant: 'none' | 'phosphorus' | 'boron',
  concentration: number,
  materialKind: MaterialKind,
  crystalSize: number
): { sites: LatticeSite[]; bonds: LatticeBond[]; central: LatticeSite | undefined } {
  const size = Math.max(2, Math.min(6, Math.round(crystalSize)));
  const spacing = Math.min(104, 410 / (size - 1));
  const centerX = 360;
  const centerY = 292;
  const sites: LatticeSite[] = [];
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      const index = row * size + col;
      sites.push({
        index,
        col,
        row,
        x: centerX + (col - (size - 1) / 2) * spacing,
        y: centerY + (row - (size - 1) / 2) * spacing,
        kind: 'Si'
      });
    }
  }
  // Choose the site closest to the middle when the grid has an even size.
  let central: LatticeSite = sites[0]!;
  let bestDistance = Infinity;
  for (const site of sites) {
    const distance = (site.x - centerX) ** 2 + (site.y - centerY) ** 2;
    if (distance < bestDistance) {
      bestDistance = distance;
      central = site;
    }
  }
  const total = sites.length;
  const dopantCount =
    dopant === 'none' || concentration <= 0 || materialKind === 'pure'
      ? 0
      : Math.max(1, Math.round((total * Math.min(100, concentration)) / 100));
  if (dopant !== 'none' && dopantCount > 0) {
    const candidateIndices = sites.map((s) => s.index).filter((index) => index !== central?.index);
    candidateIndices.sort(
      (a, b) => hash01(a, dopant === 'phosphorus' ? 3 : 7) - hash01(b, dopant === 'phosphorus' ? 3 : 7)
    );
    const chosen = new Set<number>([central.index, ...candidateIndices.slice(0, Math.max(0, dopantCount - 1))]);
    for (const site of sites) {
      if (chosen.has(site.index)) site.kind = dopant === 'phosphorus' ? 'P' : 'B';
    }
  }

  // Each boron picks one bond direction. Missing electrons show up as holes.
  const missingByBond = new Map<string, number>();
  for (const site of sites) {
    if (site.kind !== 'B') continue;
    const neighbours = getNeighbours(size, site.col, site.row);
    if (neighbours.length === 0) continue;
    const neighbor = neighbours[Math.floor(hash01(site.index, 19) * neighbours.length) % neighbours.length];
    if (!neighbor) continue;
    const other = sites[neighbor.row * size + neighbor.col];
    if (!other) continue;
    const key = [site.index, other.index].sort((a, b) => a - b).join('-');
    missingByBond.set(key, (missingByBond.get(key) ?? 0) + 1);
  }

  const bonds: LatticeBond[] = [];
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      const a = sites[row * size + col];
      if (!a) continue;
      for (const neighbor of [
        { col: col + 1, row },
        { col, row: row + 1 }
      ]) {
        if (neighbor.col >= size || neighbor.row >= size) continue;
        const b = sites[neighbor.row * size + neighbor.col];
        if (!b) continue;
        const key = [a.index, b.index].sort((x, y) => x - y).join('-');
        bonds.push({
          key,
          a: a.index,
          b: b.index,
          x1: a.x,
          y1: a.y,
          x2: b.x,
          y2: b.y,
          missing: Math.min(2, missingByBond.get(key) ?? 0)
        });
      }
    }
  }
  return { sites, bonds, central };
}

function latticeRadius(size: number): number {
  return size <= 3 ? 24 : size === 4 ? 22 : size === 5 ? 20 : 18;
}

function Arrow({
  x1,
  x2,
  y,
  marker,
  className
}: {
  x1: number;
  x2: number;
  y: number;
  marker: string;
  className?: string;
}) {
  return (
    <line
      x1={x1}
      y1={y}
      x2={x2}
      y2={y}
      stroke="currentColor"
      strokeWidth={1.6}
      markerEnd={`url(#${marker})`}
      className={className}
    />
  );
}

export function LatticeDiagram({
  dopant,
  concentration,
  materialKind,
  crystalSize,
  field,
  fieldDirection
}: {
  dopant: 'none' | 'phosphorus' | 'boron';
  concentration: number;
  materialKind: MaterialKind;
  crystalSize: number;
  field: number;
  fieldDirection: 'left' | 'right';
}) {
  const size = Math.max(2, Math.min(6, Math.round(crystalSize)));
  const { sites, bonds, central } = buildLattice(dopant, concentration, materialKind, crystalSize);
  const siteRadius = latticeRadius(size);
  const activeField = field > 0 && materialKind !== 'pure';
  const carriers = materialKind === 'pure' ? 0 : Math.max(2, Math.min(7, Math.round((sites.length * concentration) / 100)));
  const isN = materialKind === 'n' || materialKind === 'n-plus';
  const fieldRight = fieldDirection === 'right';
  const fieldFrom = fieldRight ? 170 : 550;
  const fieldTo = fieldRight ? 550 : 170;
  const electronFrom = fieldRight ? 550 : 170;
  const electronTo = fieldRight ? 170 : 550;
  const driftClass = isN ? (fieldRight ? 'drift-left' : 'drift-right') : fieldRight ? 'drift-right' : 'drift-left';
  const activeKindLabel =
    materialKind === 'pure'
      ? 'no intentional carrier'
      : isN
        ? 'electrons drift opposite the conventional current'
        : 'holes drift with the conventional current';
  const carrierSpeed = Math.max(0.7, 2.6 - (Math.min(100, field) / 100) * 1.9);

  return (
    <div className="lattice-diagram">
      <svg
        viewBox="0 0 720 570"
        role="img"
        aria-label={`Two-dimensional projection of a three-dimensional lattice at crystal size ${size}. ${materialKind} silicon with ${dopant === 'none' ? 'no dopant' : `${dopant} dopant at ${Math.round(concentration)} percent`}. ${activeField ? `An electric field points ${fieldDirection}; ${activeKindLabel}.` : 'No electric field is applied.'}`}
      >
        <defs>
          <marker id="lattice-arrow-blue" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 1 1 L 9 5 L 1 9" fill="none" stroke="#92b8e8" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </marker>
          <marker id="lattice-arrow-amber" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 1 1 L 9 5 L 1 9" fill="none" stroke="#f6b85f" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </marker>
          <marker id="lattice-arrow-gray" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 1 1 L 9 5 L 1 9" fill="none" stroke="#9fb2c6" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </marker>
        </defs>

        <text x="24" y="30" className="lattice-caption">
          2D projection of a 3D diamond-cubic lattice
        </text>
        <text x="696" y="30" textAnchor="end" className="lattice-caption lattice-caption-right">
          {materialKind === 'pure' ? 'Pure Si' : `${dopant === 'phosphorus' ? 'P donor' : 'B acceptor'} · ${Math.round(concentration)}% sites`}
        </text>

        {/* Electric-field arrow, when present. */}
        {activeField && (
          <g className="field-vector">
            <g transform="translate(0 50)">
              <Arrow
                x1={fieldFrom}
                x2={fieldTo}
                y={0}
                marker="lattice-arrow-blue"
              />
              <text x={360} y={-11} textAnchor="middle" className="field-label">
                E field → {fieldRight ? 'right' : 'left'} · {Math.round(field)}%
              </text>
            </g>
          </g>
        )}

        {/* Bonds and shared electrons. */}
        {bonds.map((bond) => {
          const mx = (bond.x1 + bond.x2) / 2;
          const my = (bond.y1 + bond.y2) / 2;
          const dx = bond.x2 - bond.x1;
          const dy = bond.y2 - bond.y1;
          const length = Math.max(1, Math.hypot(dx, dy));
          const nx = -dy / length;
          const ny = dx / length;
          const electrons = Math.max(0, 2 - bond.missing);
          const holes = bond.missing;
          const startOffset = -(electrons + holes - 1) * 0.5;
          const particleGap = 8;
          const parts = [
            ...Array.from({ length: electrons }, (_, i) => ({ type: 'e' as const, i })),
            ...Array.from({ length: holes }, (_, i) => ({ type: 'h' as const, i }))
          ];
          return (
            <g key={bond.key}>
              <line
                x1={bond.x1}
                y1={bond.y1}
                x2={bond.x2}
                y2={bond.y2}
                stroke={bond.missing > 0 ? '#4a4234' : '#2d3b4a'}
                strokeWidth={bond.missing > 0 ? 1.3 : 1.5}
                strokeDasharray={bond.missing > 0 ? '3 4' : undefined}
              />
              {parts.map((part, idx) => {
                const along = (startOffset + idx) * particleGap;
                const offX = nx * along;
                const offY = ny * along;
                const x = mx + offX;
                const y = my + offY;
                if (part.type === 'h') {
                  return (
                    <g key={`h-${idx}`} className="hole-marker" transform={`translate(${x} ${y})`}>
                      <circle r={4.2} />
                      <path d="M -1.8 0 H 1.8" />
                    </g>
                  );
                }
                return (
                  <g key={`e-${idx}`} className="bond-electron" transform={`translate(${x} ${y})`}>
                    <circle r={3.8} />
                    <path d="M -1.6 0 H 1.6" />
                  </g>
                );
              })}
            </g>
          );
        })}

        {/* Atoms. */}
        {sites.map((site) => {
          const isCentral = central?.index === site.index;
          return (
            <g
              key={site.index}
              className={`lattice-atom atom-${site.kind.toLowerCase()} ${isCentral ? 'is-central' : ''}`}
              transform={`translate(${site.x} ${site.y})`}
            >
              {isCentral && <circle r={siteRadius + 8} className="central-ring" />}
              <circle r={siteRadius} className="atom-disc" />
              <text className="atom-symbol" textAnchor="middle" y={4.5}>
                {site.kind}
              </text>
              {site.kind === 'P' && (
                <g className="donor-electron" transform={`translate(${siteRadius + 8} ${-siteRadius + 4})`}>
                  <circle r={5.3} />
                  <path d="M -2.2 0 H 2.2" />
                </g>
              )}
            </g>
          );
        })}

        {/* Drifting majority carriers. */}
        {activeField && carriers > 0 && (
          <g className="carrier-layer" aria-hidden="true">
            {Array.from({ length: carriers }, (_, index) => {
              const lane = 132 + (index * 340) / Math.max(1, carriers - 1);
              const delay = (index * 0.31) % 1.6;
              return (
                <g key={index} transform={`translate(360 ${lane})`}>
                  <g
                    className={`carrier-drift ${driftClass}`}
                    style={{ animationDuration: `${carrierSpeed.toFixed(2)}s`, animationDelay: `-${delay.toFixed(2)}s` }}
                  >
                    {isN ? (
                      <g className="carrier-electron">
                        <circle r={6} />
                        <path d="M -2.6 0 H 2.6" />
                      </g>
                    ) : (
                      <g className="carrier-hole">
                        <circle r={6.4} />
                        <path d="M -2.6 0 H 2.6" />
                      </g>
                    )}
                  </g>
                </g>
              );
            })}
          </g>
        )}

        {/* Current and electron motion arrows, shown while a field drives drift. */}
        {activeField && (
        <g className="current-vectors">
          <g transform="translate(0 527)" className="current-arrow">
            <Arrow x1={fieldRight ? 160 : 560} x2={fieldRight ? 560 : 160} y={0} marker="lattice-arrow-amber" />
            <text x={360} y={-9} textAnchor="middle" className="vector-label amber-label">
              Conventional current I → {fieldRight ? 'right' : 'left'}
            </text>
          </g>
          <g transform="translate(0 551)" className="electron-arrow">
            <Arrow x1={electronFrom} x2={electronTo} y={0} marker="lattice-arrow-gray" />
            <text x={360} y={-8} textAnchor="middle" className="vector-label">
              Electron motion e⁻ → {fieldRight ? 'left' : 'right'}
            </text>
          </g>
        </g>
        )}

        {!activeField && (
          <text x={360} y={92} textAnchor="middle" className="lattice-idle-note">
            {materialKind === 'pure'
              ? 'Every valence electron is tied up in a covalent bond.'
              : 'No applied field: no net drift. Apply a field to show conventional current and electron motion.'}
          </text>
        )}
      </svg>
    </div>
  );
}

export function LatticeLegend() {
  return (
    <div className="lattice-legend">
      <span className="legend-item"><i className="legend-dot si" /> Silicon</span>
      <span className="legend-item"><i className="legend-dot donor" /> Phosphorus donor</span>
      <span className="legend-item"><i className="legend-dot acceptor" /> Boron acceptor</span>
      <span className="legend-item"><i className="legend-dot bond-e" /> Shared bond electron</span>
      <span className="legend-item"><i className="legend-dot hole" /> Hole (empty bond state)</span>
      <span className="legend-item"><i className="legend-dot carrier-e" /> Drifting electron</span>
    </div>
  );
}
