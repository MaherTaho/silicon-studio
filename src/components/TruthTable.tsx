import type { TruthRow } from '../model/types';

function signalClass(value: string): string {
  if (value === '1') return 'signal sig-high';
  if (value === '0') return 'signal sig-low';
  if (value === 'X') return 'signal sig-x';
  return 'signal sig-z';
}

export function TruthTable({
  rows,
  inputs,
  outputs,
  limit,
  emptyText = 'No test rows are available.'
}: {
  rows: TruthRow[];
  inputs: string[];
  outputs: string[];
  limit?: number;
  emptyText?: string;
}) {
  if (rows.length === 0) {
    return <p className="truth-empty">{emptyText}</p>;
  }
  const hasExpected = rows.some((row) => row.expected !== undefined);
  const hasPass = rows.some((row) => row.pass !== undefined);
  const visible = limit ? rows.slice(0, limit) : rows;
  return (
    <div className="truth-wrap">
      <table className="truth-table">
        <caption className="sr-only">Truth table derived from the saved circuit connectivity</caption>
        <thead>
          <tr>
            {inputs.map((label) => <th key={label} scope="col">{label}</th>)}
            {outputs.map((label) => <th key={label} scope="col" className="out-col">{label}</th>)}
            {hasExpected && <th scope="col">Expected</th>}
            {hasPass && <th scope="col">Check</th>}
          </tr>
        </thead>
        <tbody>
          {visible.map((row, index) => (
            <tr key={index}>
              {inputs.map((label) => (
                <td key={label}><span className={signalClass(row.inputs[label] ?? 'Z')}>{row.inputs[label] ?? 'Z'}</span></td>
              ))}
              {outputs.map((label) => (
                <td key={label}><span className={signalClass(row.outputs[label] ?? 'Z')}>{row.outputs[label] ?? 'Z'}</span></td>
              ))}
              {hasExpected && (
                <td>
                  {row.expected !== undefined ? (
                    <span className={signalClass(row.expected)}>{row.expected}</span>
                  ) : (
                    <span className="muted">—</span>
                  )}
                </td>
              )}
              {hasPass && (
                <td>
                  {row.pass === undefined ? (
                    <span className="muted">—</span>
                  ) : (
                    <span className={`check-dot ${row.pass ? 'pass' : 'fail'}`} aria-label={row.pass ? 'Pass' : 'Fail'}>
                      {row.pass ? '✓' : '✕'}
                    </span>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {limit && rows.length > limit && (
        <p className="truth-caption">Showing {visible.length} of {rows.length} input combinations.</p>
      )}
      {hasPass && (
        <p className="truth-caption">
          Expected rows come from the selected target gate. Observed rows are evaluated from the actual wire connectivity.
        </p>
      )}
    </div>
  );
}
