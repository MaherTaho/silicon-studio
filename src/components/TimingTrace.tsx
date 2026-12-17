import type { SignalValue } from '../model/types';

export interface TimingSample {
  index: number;
  inputs: Record<string, boolean>;
  outputs: Record<string, SignalValue>;
  probes: Record<string, SignalValue>;
}

interface SignalRow {
  label: string;
  kind: 'input' | 'output' | 'probe';
  values: SignalValue[];
}

function boolToSignal(value: boolean): SignalValue {
  return value ? '1' : '0';
}

function segmentClass(value: SignalValue): string {
  if (value === '1') return 'wave-high';
  if (value === '0') return 'wave-low';
  if (value === 'X') return 'wave-x';
  return 'wave-z';
}

export function TimingTrace({ samples }: { samples: TimingSample[] }) {
  if (samples.length === 0) {
    return <p className="trace-empty">Toggle an input or pulse the clock to record a timing sample.</p>;
  }
  const inputLabels = Object.keys(samples[0]?.inputs ?? {});
  const outputLabels = Object.keys(samples[0]?.outputs ?? {});
  const probeLabels = Object.keys(samples[0]?.probes ?? {});
  const rows: SignalRow[] = [
    ...inputLabels.map((label) => ({
      label,
      kind: 'input' as const,
      values: samples.map((sample) => boolToSignal(sample.inputs[label] ?? false))
    })),
    ...outputLabels.map((label) => ({
      label,
      kind: 'output' as const,
      values: samples.map((sample) => sample.outputs[label] ?? 'Z')
    })),
    ...probeLabels.map((label) => ({
      label,
      kind: 'probe' as const,
      values: samples.map((sample) => sample.probes[label] ?? 'Z')
    }))
  ];

  const labelWidth = 86;
  const sampleWidth = 26;
  const rowHeight = 22;
  const top = 14;
  const chartWidth = Math.max(360, labelWidth + samples.length * sampleWidth + 26);
  const chartHeight = top + Math.max(1, rows.length) * rowHeight + 10;

  return (
    <div className="timing-trace">
      <div className="timing-trace-scroll">
        <svg
          className="timing-svg"
          width={chartWidth}
          height={chartHeight}
          viewBox={`0 0 ${chartWidth} ${chartHeight}`}
          role="img"
          aria-label={`Timing trace with ${samples.length} samples and ${rows.length} signals.`}
        >
          <text x={0} y={10} className="trace-axis-label">SIGNAL</text>
          {samples.map((sample, index) => (
            index % 4 === 0 ? (
              <text
                key={`tick-${sample.index}`}
                x={labelWidth + index * sampleWidth + sampleWidth / 2}
                y={10}
                textAnchor="middle"
                className="trace-tick"
              >
                {sample.index}
              </text>
            ) : null
          ))}
          {rows.map((row, rowIndex) => {
            const baseY = top + rowIndex * rowHeight;
            const high = baseY + 5;
            const low = baseY + 16;
            const mid = baseY + 10.5;
            const yFor = (value: SignalValue): number =>
              value === '1' ? high : value === '0' ? low : mid;
            return (
              <g key={`${row.kind}-${row.label}`} className={`wave-row wave-${row.kind}`}>
                <line x1={labelWidth} y1={baseY + rowHeight - 2} x2={chartWidth - 6} y2={baseY + rowHeight - 2} className="wave-baseline" />
                <text x={0} y={mid + 3} className="wave-label">
                  {row.label}
                </text>
                {row.values.map((value, index) => {
                  const x = labelWidth + index * sampleWidth;
                  return (
                    <line
                      key={index}
                      x1={x + 1}
                      y1={yFor(value)}
                      x2={x + sampleWidth - 1}
                      y2={yFor(value)}
                      className={`wave-segment ${segmentClass(value)}`}
                    />
                  );
                })}
                {row.values.map((value, index) => {
                  if (index === 0) return null;
                  const previous = row.values[index - 1] ?? 'Z';
                  if (previous === value) return null;
                  const previousKnown = previous === '0' || previous === '1';
                  const currentKnown = value === '0' || value === '1';
                  if (!previousKnown || !currentKnown) return null;
                  const x = labelWidth + index * sampleWidth;
                  return (
                    <line
                      key={`edge-${index}`}
                      x1={x}
                      y1={yFor(previous)}
                      x2={x}
                      y2={yFor(value)}
                      className={`wave-edge ${segmentClass(value)}`}
                    />
                  );
                })}
                <line
                  x1={chartWidth - 22}
                  y1={baseY + rowHeight / 2}
                  x2={chartWidth - 8}
                  y2={baseY + rowHeight / 2}
                  className="wave-tail-guide"
                />
              </g>
            );
          })}
        </svg>
      </div>
      <div className="trace-legend">
        <span><i className="signal-line high" /> HIGH</span>
        <span><i className="signal-line low" /> LOW</span>
        <span><i className="signal-line x" /> X</span>
        <span><i className="signal-line z" /> Z</span>
        <span className="trace-sample-count">{samples.length} samples · oldest to newest →</span>
      </div>
    </div>
  );
}
