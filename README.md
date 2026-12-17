# Silicon Studio

An interactive, local-first "atoms to CPU" simulator. Starting from one silicon ion, you can dope a crystal, build and test a MOSFET, wire CMOS gates, assemble digital circuits and a CPU, then write and run your own 8-bit assembly. Every saved atom, material, transistor, circuit and CPU component is revisioned in one shared Component Library.

The UI uses React 19, strict TypeScript, native SVG/CSS and browser APIs. Runtime dependencies are only `react` and `react-dom`; there is no backend, CDN, remote font or UI kit. All simulation, assembly and storage happen in the browser.

## Install and run

Requires a recent Node.js and npm (developed and tested with Node 22).

```bash
cd silicon-studio
npm install
npm run dev
```

Open the URL printed by Vite (normally <http://localhost:5173>). The first launch opens in **Atomic Lab** on the silicon ion (14 protons, 14 neutrons, 13 electrons). Click **Add electron** to make neutral silicon in one step.

Other exact commands:

```bash
npm run typecheck    # tsc -b
npm test             # vitest run
npm run test:watch   # vitest (watch mode)
npm run build        # tsc -b && vite build, output in dist/
npm run preview      # serve the production build locally
```

## Publish to GitHub Pages

This repository includes a GitHub Actions workflow at `.github/workflows/deploy-pages.yml`, and Vite uses relative asset URLs (`base: './'`). That means the same production build works at a user site root or at a project path such as `https://<user>.github.io/<repo>/`; no repository-name change is needed.

1. Create an empty repository on GitHub. Do not initialize it with a README, because this project already has one. On the Free plan, GitHub Pages requires a public repository.
2. From this project directory, connect it to the new repository. Replace the placeholders with your GitHub user and repository name:

   ```bash
   git init -b main
   git add .
   git commit -m "Initial Silicon Studio commit"
   git remote add origin https://github.com/<user>/<repo>.git
   git push -u origin main
   ```

3. In the GitHub repository, open **Settings → Pages → Build and deployment**, and set **Source** to **GitHub Actions**. This separate setting is required; pushing the workflow alone does not enable Pages.
4. Open the repository's **Actions** tab and wait for **Deploy Silicon Studio to GitHub Pages** to finish. The workflow installs with `npm ci`, runs type checking and the tests, builds `dist/`, uploads it, and deploys it. The resulting URL is shown on the workflow's deployment step and is usually `https://<user>.github.io/<repo>/`.

The workflow runs on pushes to `main` and can also be started manually from the Actions tab with **Run workflow**. If your default branch is named differently, change the branch in `.github/workflows/deploy-pages.yml`. No API keys, server, or repository secrets are needed; the site is entirely static.

## What is implemented

- **8 Labs:** Atomic, Semiconductor, Transistor, Logic Gates, Digital Circuits, CPU Components, CPU, Programming.
- **Modes:** Story (mission, prediction, experiment, test, next step), Sandbox (free exploration, built-ins, blank/copy) and Challenge (four-NAND XOR, hold for three pulses, reduce CPU energy with identical results).
- **Shared library:** named drafts, immutable revisions, verified state, history, rename, duplicate, "Used by", previews, pinning to exact dependency revisions, opt-in upgrades, recursive-containment checks, and separate runtime state per placed instance.
- **Native SVG circuit editor:** tap-to-place/pin-to-pin wiring, orthogonal routes, junction dots, separate crossing wires, move, box-select, duplicate, delete, pan, pointer-centred zoom, fit, undo/redo, keyboard alternatives and explicit X/Z/floating/short diagnostics.
- **CPU:** reference, blank and custom workbenches. 4-bit PC, 16-word instruction ROM, 16-byte data RAM, 8-bit instructions, fetch/decode/execute/write-back phases, bit-level "Why is this 1?" with a driving chain back through ALU/adder/transistor/material/atom, CPU session preservation while navigating Labs, baseline energy and comparison rules.
- **Programming:** editable assembly with labels, comments, diagnostics, breakpoints, current-line highlight, machine-code preview, Assemble/Load/Step/Run/Pause/Reset, examples and a bounded loop guard.
- **Persistence:** IndexedDB project/library autosave with localStorage fallback, refresh recovery, versioned JSON export/import (2 MB limit), strict validation of structure, references and recursive containment before committing.

The reference program is:

```asm
LDI 5
ADDI 3
STA 10
HALT
```

It assembles to `15 23 4A F0`, loads 5, produces 8, stores 8 at RAM address 10 and halts after four rising clock edges. Opcodes: `0x0 NOP`, `0x1 LDI`, `0x2 ADDI`, `0x3 SUBI`, `0x4 STA`, `0x5 LDA`, `0x6 JMP`, `0x7 JZ`, `0xF HALT`. Arithmetic wraps modulo 256; addresses wrap modulo 16.

## Source layout

```
src/model/        pure TypeScript models, no React: atoms, materials, transistor,
                  CMOS/digital solvers, CPU, assembler, energy, versioning, import/export
src/state/        React store, persistence/autosave, CPU/library sessions
src/storage/      IndexedDB adapter with localStorage fallback
src/labs/         one component per Lab
src/components/   editor, diagrams, buses, truth tables, library, energy, challenges
src/ui/           icons, mark, dialog
scripts/          optional Playwright browser smoke checks
```

The model layer owns definition/revision formats and deterministic simulation. React components render those results and store separate runtime state.

## Tests actually run

Final checks, all passing:

- `npm run typecheck` — clean.
- `npm test` — **42 Vitest tests** in 2 files. Coverage includes atom/charge derivation; assembler success and rejection cases; CPU four-edge program, four phases, modulo wrap, open route and unsupported-opcode trap; all two-input gate truth tables derived from connectivity; all eight full-adder input combinations; DFF hold/rise-edge sampling, two flip-flops sampling together, register write-enable hold; counter behavior; transistor material/threshold/geometry/doping factors; inverter energy example; CPU energy breakdown and rejection of changed results; challenge checkers; hierarchical chips including clocked children; historical revision lookup; duplicate/rename immutability; and project export/import round-trip plus malicious/recursive import rejection.
- `npm run build` — successful production build into `dist/` (Vite reports one JS chunk over 500 kB after minification; this is a size warning, not a failure).
- Development server was exercised with headless Chromium through `scripts/*.mjs` (Playwright is a dev dependency only). Scripts print observations rather than acting as an assertion suite. They covered: all eight Labs with no console errors; acceptance flows for atom→material→refresh→source revision, both MOSFET types and diagnostics, inverter fault/disconnect/undo, faulty-ALU replacement and restore, energy/challenge comparison, and export→clean-session import; the seven-device trace chain; programming run/pause/breakpoint; digital hierarchy and CMOS chips; library open/rename; historical revisions; editor wiring/undo; CPU component benches; and responsive screenshots at 1024×768 and 390×844. These were last run against the final source with only the intentional script-expectation fix in `scripts/cpu-check.mjs` (the dialog's close button is now targeted by its actual label). Browser testing was Chromium-only.

To rerun the browser checks, keep `npm run dev` running and use, for example:

```bash
node scripts/all-labs-check.mjs
node scripts/acceptance1.mjs
node scripts/acceptance2.mjs
node scripts/energy-challenge.mjs
node scripts/responsive-shots.mjs
```

## Model limitations and assumptions

- **Atoms/materials:** the shell model is simplified to `2/8/8/2`, and supported elements stop at calcium (protons 1–20). The 2D lattice is a projection of a 3D idea. Doping concentration drives N/P/N+/P+ classification, carrier labels and qualitative motion; the Semiconductor Lab does not predict numeric mobility or conductivity.
- **Transistors:** the device is a teaching switch, not SPICE. `Ron = 4 kΩ × (L/W) / Vov × source/drain series factor`; leakage uses `2 nA × W/L × source/drain doping factor`; gate capacitance is fixed at `2.3 fF/µm² × W × L`. Material concentration scales the effective threshold through a body factor and series resistance/leakage through source/drain factors. These constants are illustrative. Body bias, temperature, velocity saturation, short-channel and subthreshold effects are omitted. Gate capacitance depends only on geometry. Material kinds still gate which device type is valid.
- **Logic/digital:** gates are solved as ideal complementary switches with 0/1/X/Z, weak resistors, conflict/floating/supply-short diagnostics and bounded iterative stabilization. There is no analog waveform or transistor-level timing; latch, DFF, register and counter are tested behavioral/primitive blocks. User circuits and hierarchical chips run from their saved connectivity. The energy/power figures are estimates, not silicon measurements.
- **CPU:** this is the fixed educational 8-bit accumulator architecture, not a configurable ISA. Only the loaded program, wiring routes and the selected ALU operation set directly change execution; other custom slot choices change identity, width validation and energy/area estimates while their internal behavior stays reference. Custom ALUs are behavioral operation tables, not synthesized gate netlists. ROM/RAM sizes and bus widths are fixed by the architecture.
- **CPU energy:** switching is `Σ(C × V² × rising transitions)` over component net groups, plus `V × I_leak × simulated time`; clock/wires are a fixed teaching pseudo-component and no steady supply path is assumed. Capacitance/leakage/area are profile parameters. The estimate does not extract fan-out from a full CPU netlist or include glitches, short-circuit current, temperature, packaging or process variation. Critical path and maximum frequency come from per-component teaching values. Comparisons require the same computed results/program but also report differing voltage/clock conditions rather than pretending they are equivalent.
- **Inverter experiment:** the resistor-loaded case uses ideal switches, 5 V and 10 kΩ; the ideal CMOS case deliberately excludes leakage and switching, so its steady-state energy is zero by definition.
- **Persistence/runtime:** project definitions, library, program, open Lab, progress and settings survive refresh. CPU execution state is kept across Lab navigation but not across a full page reload. The CPU Components bench draft is local component state; saved components persist. Hold-three challenge uses a deterministic automated simulation rather than requiring three manual clock presses.
- **Browser support:** verified in Chromium via Playwright at desktop, tablet and phone width; other browser engines and assistive-technology combinations were not tested. UI text and keyboard alternatives are present, but this is not a certified accessibility audit.
# silicon-studio
