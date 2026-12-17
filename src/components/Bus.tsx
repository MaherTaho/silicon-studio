import type { ReactNode } from 'react';
import { binaryBits, busReadouts, clampBus, hexString, maxFor, binaryString } from '../model/components';

function Readouts({ value, width }: { value: number; width: number }) {
  const readouts = busReadouts(value, width);
  return (
    <div className="bus-readouts">
      <span><small>BIN</small><code>{readouts.binary}</code></span>
      <span><small>HEX</small><code>{readouts.hex}</code></span>
      <span><small>DEC</small><code>{readouts.decimal}</code></span>
    </div>
  );
}

export function BusValue({
  label,
  value,
  width,
  tone = 'output',
  note
}: {
  label: string;
  value: number;
  width: number;
  tone?: 'output' | 'state' | 'memory';
  note?: ReactNode;
}) {
  const bits = binaryBits(value, width);
  return (
    <div className={`bus-field bus-value bus-${tone}`}>
      <div className="bus-head">
        <span className="bus-label">{label}</span>
        {note && <span className="bus-note">{note}</span>}
      </div>
      <Readouts value={value} width={width} />
      <span className="bus-split-caption">Bits from splitter</span>
      <div className="bit-row bit-row-readonly" aria-label={`${label} split into bits`}>
        {bits
          .slice()
          .reverse()
          .map((bit, index) => (
            <span key={index} className={`bit-cell ${bit ? 'on' : ''}`}>
              <small>b{width - 1 - index}</small>
              <strong>{bit}</strong>
            </span>
          ))}
      </div>
    </div>
  );
}

export function BusInput({
  label,
  value,
  width,
  onChange,
  hint
}: {
  label: string;
  value: number;
  width: number;
  onChange: (value: number) => void;
  hint?: string;
}) {
  const bits = binaryBits(value, width);
  const max = maxFor(width);
  return (
    <div className="bus-field bus-input">
      <div className="bus-head">
        <label className="bus-label" htmlFor={`bus-${label.replace(/\s+/g, '-').toLowerCase()}`}>{label}</label>
        {hint && <span className="bus-note">{hint}</span>}
      </div>
      <Readouts value={value} width={width} />
      <span className="bus-split-caption">Split → bits</span>
      <div className="bit-row" role="group" aria-label={`${label} bit splitter`}>
        {bits
          .slice()
          .reverse()
          .map((bit, index) => {
            const bitNumber = width - 1 - index;
            return (
              <button
                key={bitNumber}
                className={`bit-cell bit-button ${bit ? 'on' : ''}`}
                onClick={() => onChange(clampBus(value ^ (1 << bitNumber), width))}
                aria-label={`${label} bit ${bitNumber} is ${bit ? '1' : '0'}; toggle`}
                aria-pressed={bit === 1}
              >
                <small>b{bitNumber}</small>
                <strong>{bit}</strong>
              </button>
            );
          })}
      </div>
      <div className="bus-join-row">
        <label className="join-label" htmlFor={`bus-${label.replace(/\s+/g, '-').toLowerCase()}`}>Join decimal</label>
        <input
          id={`bus-${label.replace(/\s+/g, '-').toLowerCase()}`}
          className="text-input bus-number-input"
          type="number"
          min={0}
          max={max}
          step={1}
          value={value}
          onChange={(event) => onChange(clampBus(Number(event.target.value), width))}
        />
        <span className="join-range">0–{max} · unsigned</span>
      </div>
    </div>
  );
}

export function BusMini({ label, value, width }: { label: string; value: number; width: number }) {
  return (
    <span className="bus-mini" title={`${label} = ${binaryString(value, width)} binary = ${value} decimal`}>
      <span>{label}</span>
      <code>{hexString(value, width)}</code>
    </span>
  );
}
