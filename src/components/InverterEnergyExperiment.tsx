import { useState } from 'react';
import { inverterExperiment } from '../model/energy';
import { formatEnergy, formatPower } from '../model/energy';
import { InfoNote } from './LabLayout';
import { Icon } from '../ui/Icon';

function currentLabel(amps: number): string {
  return `${(amps * 1000).toFixed(2)} mA`;
}

function outputClass(output: 'HIGH' | 'LOW'): string {
  return output === 'HIGH' ? 'output-high' : 'output-low';
}

export function InverterEnergyExperiment() {
  const [inputHigh, setInputHigh] = useState(true);
  const [duration, setDuration] = useState(10);
  const result = inverterExperiment(inputHigh, duration);

  return (
    <div className="inverter-energy">
      <div className="inverter-controls">
        <div className="inverter-input-control">
          <span className="eyebrow">Steady input</span>
          <div className="segmented" role="group" aria-label="Steady input level">
            <button
              className={`segmented-btn ${!inputHigh ? 'active' : ''}`}
              onClick={() => setInputHigh(false)}
              aria-pressed={!inputHigh}
            >
              0 · LOW
            </button>
            <button
              className={`segmented-btn ${inputHigh ? 'active' : ''}`}
              onClick={() => setInputHigh(true)}
              aria-pressed={inputHigh}
            >
              1 · HIGH
            </button>
          </div>
        </div>
        <label className="inverter-duration">
          <span className="eyebrow">Duration</span>
          <div className="duration-input-row">
            <input
              type="range"
              min={1}
              max={60}
              step={1}
              value={duration}
              onChange={(event) => setDuration(Number(event.target.value))}
              className="range-input"
              aria-label="Test duration in seconds"
            />
            <span className="mono-value">{duration} s</span>
          </div>
        </label>
      </div>

      <div className="energy-compare-grid">
        <article className="energy-case resistive">
          <header>
            <div>
              <span className="eyebrow">Resistor-loaded NMOS</span>
              <h4>One pull-up resistor</h4>
            </div>
            <span className={`logic-output ${outputClass(result.resistive.output)}`}>
              out {result.resistive.output}
            </span>
          </header>
          <div className="energy-case-metrics">
            <div><span>Supply</span><strong>{result.voltageV.toFixed(1)} V</strong></div>
            <div><span>Pull-up</span><strong>{(result.resistanceOhms / 1000).toFixed(0)} kΩ</strong></div>
            <div><span>Current</span><strong>{currentLabel(result.resistive.currentA)}</strong></div>
            <div><span>Power</span><strong>{formatPower(result.resistive.powerW)}</strong></div>
            <div className="energy-highlight"><span>Energy</span><strong>{formatEnergy(result.resistive.energyJ)}</strong></div>
          </div>
          <p className="energy-case-note">
            {inputHigh
              ? 'The NMOS is ON, so current flows from 5 V through 10 kΩ to ground. The output is LOW.'
              : 'The NMOS is OFF. No steady current flows; the resistor holds the output HIGH.'}
          </p>
        </article>

        <article className="energy-case cmos">
          <header>
            <div>
              <span className="eyebrow">Ideal CMOS</span>
              <h4>PMOS + NMOS pair</h4>
            </div>
            <span className={`logic-output ${outputClass(result.cmos.output)}`}>
              out {result.cmos.output}
            </span>
          </header>
          <div className="energy-case-metrics">
            <div><span>Supply</span><strong>{result.voltageV.toFixed(1)} V</strong></div>
            <div><span>Leakage</span><strong>excluded</strong></div>
            <div><span>Current</span><strong>{currentLabel(result.cmos.currentA)}</strong></div>
            <div><span>Power</span><strong>{formatPower(result.cmos.powerW)}</strong></div>
            <div className="energy-highlight"><span>Energy</span><strong>{formatEnergy(result.cmos.energyJ)}</strong></div>
          </div>
          <p className="energy-case-note">
            {inputHigh
              ? 'The NMOS is ON and the PMOS is OFF, holding the output LOW without a supply-to-ground path.'
              : 'The PMOS is ON and the NMOS is OFF, holding the output HIGH without a supply-to-ground path.'}
          </p>
        </article>
      </div>

      <InfoNote tone={inputHigh ? 'warn' : 'good'}>
        <strong>Result.</strong> With a steady {inputHigh ? 'HIGH' : 'LOW'} input for {duration} s both circuits output{' '}
        <strong>{result.resistive.output}</strong>. The resistor circuit uses{' '}
        {formatEnergy(result.resistive.energyJ)}; ideal CMOS uses {formatEnergy(result.cmos.energyJ)} in this steady-state test
        because leakage and switching are explicitly excluded.
      </InfoNote>

      <div className="energy-explainer">
        <p>
          Power is the <em>rate</em> of energy use: <code>P = E / t</code>. Total energy per task is the useful comparison. For this
          test, <code>E = P × {duration} s</code>.
        </p>
        <p>
          The resistor sees <code>I = V / R = 5 V / 10 kΩ = 0.5 mA</code> and{' '}
          <code>P = V × I = 2.5 mW</code> only while the NMOS holds the output LOW. The CMOS pair draws no ideal steady-state
          current, but real chips still pay switching and leakage costs.
        </p>
      </div>

      <details className="assumptions-details">
        <summary><Icon name="info" size={13} /> Assumptions for this comparison</summary>
        <ul className="assumption-list">
          {result.resistive.assumptions.map((line) => <li key={line}>{line}</li>)}
          {result.cmos.assumptions.map((line) => <li key={line}>{line}</li>)}
        </ul>
      </details>
    </div>
  );
}
