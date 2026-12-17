import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent
} from 'react';
import { Icon, type IconName } from '../ui/Icon';
import {
  designBounds,
  getPartPins,
  orthogonalPath,
  partBox,
  pinCoordinate,
  snap
} from '../model/circuitGeometry';
import { addPart, addWire, moveParts, type Selection } from '../model/circuitOps';
import type {
  ArtifactRef,
  CircuitDesign,
  CircuitPart,
  CircuitPartType,
  GateKind,
  PinRef,
  SignalValue
} from '../model/types';

export interface PaletteItem {
  key: string;
  label: string;
  hint?: string;
  icon: IconName;
  type: CircuitPartType;
  gateKind?: GateKind;
  refId?: string;
  refRevision?: number;
  transistorRef?: ArtifactRef;
}

export interface CircuitEditorProps {
  design: CircuitDesign;
  pinStates: Record<string, SignalValue>;
  readOnly?: boolean;
  palette: PaletteItem[];
  selection: Selection;
  onSelectionChange: (selection: Selection) => void;
  onChange: (next: CircuitDesign, action: string) => void;
  chipLookup: (part: CircuitPart) => CircuitDesign | undefined;
  fitKey?: string;
  onPartDoubleClick?: (partId: string) => void;
}

interface View {
  x: number;
  y: number;
  k: number;
}

type Interaction =
  | { kind: 'drag'; start: { x: number; y: number }; partIds: string[]; moved: boolean }
  | { kind: 'wire'; from: PinRef }
  | { kind: 'pan'; clientX: number; clientY: number; start: View; moved: boolean; clearOnClick: boolean }
  | { kind: 'marquee'; start: { x: number; y: number }; current: { x: number; y: number } };

function partTypeLabel(part: CircuitPart): string {
  switch (part.type) {
    case 'nmos':
      return 'NMOS transistor';
    case 'pmos':
      return 'PMOS transistor';
    case 'vdd':
      return 'VDD supply';
    case 'gnd':
      return 'Ground';
    case 'resistor':
      return 'Resistor';
    case 'switch':
      return 'Switch';
    case 'input':
      return `Input ${part.label}`;
    case 'output':
      return `Output ${part.label}`;
    case 'probe':
      return 'Probe';
    case 'logic-gate':
      return `${part.gateKind ?? 'NAND'} gate`;
    case 'dff':
      return 'D flip-flop';
    case 'dlatch':
      return 'D latch';
    case 'register':
      return 'Register';
    case 'chip':
      return 'Saved circuit';
  }
}

function pinStateClass(value: SignalValue): string {
  switch (value) {
    case '1':
      return 'pin-high';
    case '0':
      return 'pin-low';
    case 'X':
      return 'pin-x';
    case 'Z':
      return 'pin-z';
  }
}

function wireStateClass(value: SignalValue): string {
  switch (value) {
    case '1':
      return 'wire-high';
    case '0':
      return 'wire-low';
    case 'X':
      return 'wire-x';
    case 'Z':
      return 'wire-z';
  }
}

function pinFromElement(element: Element | null): PinRef | null {
  const pinEl = element?.closest('[data-pin-part]');
  if (!pinEl) return null;
  const part = pinEl.getAttribute('data-pin-part');
  const pin = pinEl.getAttribute('data-pin-key');
  if (!part || !pin) return null;
  return { part, pin };
}

function PartGraphic({
  part,
  child,
  scale,
  selected
}: {
  part: CircuitPart;
  child?: CircuitDesign;
  scale: number;
  selected: boolean;
}) {
  const inv = 1 / Math.max(0.15, scale);
  const box = partBox(part, child);
  const labelY = box.height / 2 + 13 * inv;
  const kind = part.gateKind ?? 'NAND';
  const selectedOutline = selected ? (
    <rect
      x={-box.width / 2 - 5 * inv}
      y={-box.height / 2 - 5 * inv}
      width={box.width + 10 * inv}
      height={box.height + 10 * inv}
      rx={7 * inv}
      fill="none"
      stroke="#f6b85f"
      strokeWidth={1.2}
      vectorEffect="non-scaling-stroke"
      className="part-selection-outline"
    />
  ) : null;

  let symbol: React.ReactNode = null;
  let externalLabel: boolean = true;

  switch (part.type) {
    case 'nmos':
    case 'pmos': {
      const isPmos = part.type === 'pmos';
      externalLabel = true;
      symbol = (
        <g className="part-symbol transistor-symbol">
          {isPmos ? (
            <>
              <line x1={-30} y1={0} x2={-17} y2={0} stroke="#7890a7" strokeWidth={1.8} />
              <circle cx={-12} cy={0} r={4.4} fill="#0e141c" stroke="#8aa0b6" strokeWidth={1.3} />
              <line x1={-7.6} y1={0} x2={-6} y2={0} stroke="#7890a7" strokeWidth={1.8} />
            </>
          ) : (
            <line x1={-30} y1={0} x2={-7} y2={0} stroke="#7890a7" strokeWidth={1.8} />
          )}
          <line x1={-6} y1={-17} x2={-6} y2={17} stroke="#93a9be" strokeWidth={1.8} />
          {[-16, -6, 4].map((y) => (
            <line key={y} x1={-1} y1={y} x2={-1} y2={y + 7} stroke="#93a9be" strokeWidth={1.8} />
          ))}
          <line x1={0} y1={-26} x2={0} y2={-14} stroke="#7890a7" strokeWidth={1.8} />
          <line x1={0} y1={-14} x2={-1} y2={-14} stroke="#7890a7" strokeWidth={1.8} />
          <line x1={0} y1={26} x2={0} y2={14} stroke="#7890a7" strokeWidth={1.8} />
          <line x1={0} y1={14} x2={-1} y2={14} stroke="#7890a7" strokeWidth={1.8} />
          <text x={15} y={4} textAnchor="middle" fontSize={9 * inv} fill="#7f93a8" fontFamily="var(--mono)">
            {isPmos ? 'P' : 'N'}
          </text>
        </g>
      );
      break;
    }
    case 'vdd': {
      externalLabel = false;
      symbol = (
        <g>
          <line x1={0} y1={12} x2={0} y2={-4} stroke="#8ea3b8" strokeWidth={1.8} />
          <line x1={-16} y1={-4} x2={16} y2={-4} stroke="#b6c6d8" strokeWidth={2.4} />
          <text x={0} y={-14} textAnchor="middle" fontSize={9.5 * inv} fill="#c6d3e1" fontFamily="var(--mono)">
            {part.label}
          </text>
        </g>
      );
      break;
    }
    case 'gnd': {
      externalLabel = false;
      symbol = (
        <g>
          <line x1={0} y1={-12} x2={0} y2={3} stroke="#8ea3b8" strokeWidth={1.8} />
          <line x1={-15} y1={3} x2={15} y2={3} stroke="#b6c6d8" strokeWidth={2.2} />
          <line x1={-10} y1={8} x2={10} y2={8} stroke="#b6c6d8" strokeWidth={2} />
          <line x1={-5} y1={13} x2={5} y2={13} stroke="#b6c6d8" strokeWidth={1.8} />
          <text x={0} y={25} textAnchor="middle" fontSize={9 * inv} fill="#8fa4b8" fontFamily="var(--mono)">
            {part.label}
          </text>
        </g>
      );
      break;
    }
    case 'resistor': {
      symbol = (
        <g>
          <path
            d="M 0 -24 V -17 L -7 -13 L 7 -5 L -7 3 L 7 11 L 0 15 V 24"
            fill="none"
            stroke="#9fb3c8"
            strokeWidth={1.7}
            strokeLinejoin="round"
          />
        </g>
      );
      break;
    }
    case 'switch': {
      symbol = (
        <g>
          <line x1={0} y1={-24} x2={0} y2={-12} stroke="#8ea3b8" strokeWidth={1.8} />
          <circle cx={0} cy={-9} r={3} fill="#0e141c" stroke="#a9bcd0" strokeWidth={1.3} />
          <circle cx={0} cy={9} r={3} fill="#0e141c" stroke="#a9bcd0" strokeWidth={1.3} />
          <line x1={0} y1={24} x2={0} y2={12} stroke="#8ea3b8" strokeWidth={1.8} />
          {part.closed ? (
            <line x1={0} y1={-7} x2={0} y2={7} stroke="#a9bcd0" strokeWidth={1.8} />
          ) : (
            <line x1={0} y1={7} x2={9} y2={-7} stroke="#a9bcd0" strokeWidth={1.8} />
          )}
          <text x={16} y={4} textAnchor="middle" fontSize={8 * inv} fill="#7d91a6" fontFamily="var(--mono)">
            {part.closed ? 'ON' : 'OFF'}
          </text>
        </g>
      );
      break;
    }
    case 'input':
    case 'output': {
      externalLabel = false;
      const isInput = part.type === 'input';
      symbol = (
        <g>
          <rect
            x={-30}
            y={-14}
            width={60}
            height={28}
            rx={6}
            fill={isInput ? '#14231c' : '#142130'}
            stroke={isInput ? '#3f7c67' : '#3e6287'}
            strokeWidth={1.3}
          />
          <text x={isInput ? -3 : 3} y={4} textAnchor="middle" fontSize={11 * inv} fill={isInput ? '#a7e8d6' : '#b5d0ec'} fontFamily="var(--mono)">
            {part.label}
          </text>
          {isInput ? (
            <path d="M 18 -4 L 24 0 L 18 4" fill="none" stroke="#5ee7c2" strokeWidth={1.4} strokeLinecap="round" />
          ) : (
            <path d="M -20 -4 L -26 0 L -20 4" fill="none" stroke="#92b8e8" strokeWidth={1.4} strokeLinecap="round" />
          )}
        </g>
      );
      break;
    }
    case 'probe': {
      symbol = (
        <g>
          <line x1={-22} y1={0} x2={-9} y2={0} stroke="#8ea3b8" strokeWidth={1.8} />
          <circle cx={0} cy={0} r={9} fill="#121c26" stroke="#92b8e8" strokeWidth={1.4} />
          <path d="M -4 -4 L 3 3 M 3 -4 L -4 3" fill="none" stroke="#92b8e8" strokeWidth={1.2} />
        </g>
      );
      break;
    }
    case 'logic-gate': {
      const isNot = kind === 'NOT';
      const isAndLike = kind === 'AND' || kind === 'NAND';
      const isOrLike = kind === 'OR' || kind === 'NOR' || kind === 'XOR' || kind === 'XNOR';
      const inverting = kind === 'NAND' || kind === 'NOR' || kind === 'NOT' || kind === 'XNOR';
      let shape: React.ReactNode;
      if (isNot) {
        shape = (
          <>
            <path d="M -20 -18 L 18 0 L -20 18 Z" fill="#16212d" stroke="#7189a2" strokeWidth={1.4} strokeLinejoin="round" />
            {inverting && <circle cx={22.5} cy={0} r={4.2} fill="#0e141c" stroke="#8ba1b8" strokeWidth={1.3} />}
            <line x1={inverting ? 26.7 : 18} y1={0} x2={30} y2={0} stroke="#7189a2" strokeWidth={1.4} />
            <text x={-3} y={4} textAnchor="middle" fontSize={8 * inv} fill="#d2dfec" fontFamily="var(--mono)">
              NOT
            </text>
          </>
        );
      } else if (isAndLike) {
        shape = (
          <>
            <path d="M -28 -20 H -9 A 19 19 0 0 1 -9 20 H -28 Z" fill="#16212d" stroke="#7189a2" strokeWidth={1.4} strokeLinejoin="round" />
            {inverting && <circle cx={15.5} cy={0} r={4.1} fill="#0e141c" stroke="#8ba1b8" strokeWidth={1.3} />}
            <line x1={inverting ? 19.6 : 10} y1={0} x2={30} y2={0} stroke="#7189a2" strokeWidth={1.4} />
            <text x={-8} y={4} textAnchor="middle" fontSize={8 * inv} fill="#d2dfec" fontFamily="var(--mono)">
              {kind}
            </text>
          </>
        );
      } else if (isOrLike) {
        shape = (
          <>
            {kind === 'XOR' || kind === 'XNOR' ? (
              <path d="M -34 -20 Q -24 0 -34 20" fill="none" stroke="#7189a2" strokeWidth={1.4} strokeLinecap="round" />
            ) : null}
            <path
              d="M -28 -20 Q -9 -20 0 -20 Q 16 -20 18 0 Q 16 20 0 20 Q -9 20 -28 20 Q -18 0 -28 -20 Z"
              fill="#16212d"
              stroke="#7189a2"
              strokeWidth={1.4}
              strokeLinejoin="round"
            />
            {inverting && <circle cx={22.5} cy={0} r={4.1} fill="#0e141c" stroke="#8ba1b8" strokeWidth={1.3} />}
            <line x1={inverting ? 26.6 : 18} y1={0} x2={30} y2={0} stroke="#7189a2" strokeWidth={1.4} />
            <text x={-5} y={4} textAnchor="middle" fontSize={8 * inv} fill="#d2dfec" fontFamily="var(--mono)">
              {kind}
            </text>
          </>
        );
      } else {
        shape = null;
      }
      symbol = (
        <g>
          {shape}
          <line x1={-30} y1={isNot ? 0 : -11} x2={isNot ? -20 : -28} y2={isNot ? 0 : -11} stroke="#7189a2" strokeWidth={1.4} />
          {!isNot && <line x1={-30} y1={11} x2={-28} y2={11} stroke="#7189a2" strokeWidth={1.4} />}
        </g>
      );
      break;
    }
    case 'dff':
    case 'dlatch': {
      const isDff = part.type === 'dff';
      symbol = (
        <g>
          <rect x={-34} y={-26} width={68} height={52} rx={5} fill="#15202b" stroke="#7289a1" strokeWidth={1.4} />
          <path d="M -34 6 l 7 6 l -7 6" fill="none" stroke="#7289a1" strokeWidth={1.3} />
          <line x1={-38} y1={-12} x2={-34} y2={-12} stroke="#7289a1" strokeWidth={1.3} />
          <line x1={-38} y1={12} x2={-34} y2={12} stroke="#7289a1" strokeWidth={1.3} />
          <line x1={34} y1={-12} x2={38} y2={-12} stroke="#7289a1" strokeWidth={1.3} />
          <line x1={34} y1={12} x2={38} y2={12} stroke="#7289a1" strokeWidth={1.3} />
          <text x={-3} y={-4} textAnchor="middle" fontSize={10 * inv} fill="#d2dfec" fontFamily="var(--mono)">
            {isDff ? 'DFF' : 'LATCH'}
          </text>
          <text x={-2} y={15} textAnchor="middle" fontSize={8 * inv} fill="#8297ac" fontFamily="var(--mono)">
            {isDff ? 'edge' : 'level'}
          </text>
        </g>
      );
      break;
    }
    case 'register': {
      symbol = (
        <g>
          <rect x={-41} y={-25} width={82} height={50} rx={5} fill="#15202b" stroke="#7289a1" strokeWidth={1.4} />
          <path d="M -41 0 l 6 5 l -6 5" fill="none" stroke="#7289a1" strokeWidth={1.2} />
          <text x={4} y={-2} textAnchor="middle" fontSize={10 * inv} fill="#d2dfec" fontFamily="var(--mono)">
            REG
          </text>
          <text x={4} y={13} textAnchor="middle" fontSize={7.5 * inv} fill="#8297ac" fontFamily="var(--mono)">
            8-BIT
          </text>
        </g>
      );
      break;
    }
    case 'chip': {
      externalLabel = false;
      const height = box.height;
      const displayName = child ? child.name : 'missing component';
      symbol = (
        <g>
          <rect
            x={-66}
            y={-height / 2}
            width={132}
            height={height}
            rx={7}
            fill="#121d2a"
            stroke={child ? '#7c6b48' : '#a54b52'}
            strokeWidth={1.4}
            strokeDasharray={child ? undefined : '4 3'}
          />
          <text x={0} y={-4} textAnchor="middle" fontSize={11 * inv} fill="#f1f5f9" fontFamily="var(--mono)">
            {part.label}
          </text>
          <text x={0} y={11} textAnchor="middle" fontSize={8.5 * inv} fill="#8ea3b8">
            {displayName.length > 22 ? `${displayName.slice(0, 21)}…` : displayName}
          </text>
          <text x={0} y={22} textAnchor="middle" fontSize={7.5 * inv} fill="#6f8296" fontFamily="var(--mono)">
            rev {part.refRevision ?? '?'}
          </text>
        </g>
      );
      break;
    }
  }

  return (
    <g
      transform={`translate(${part.x} ${part.y})`}
      className={`circuit-part circuit-part-${part.type}`}
      data-part-id={part.id}
      aria-label={`${part.label} · ${partTypeLabel(part)}`}
    >
      <rect
        x={-box.width / 2}
        y={-box.height / 2}
        width={box.width}
        height={box.height}
        rx={8}
        fill="transparent"
        pointerEvents="all"
        className="part-hit"
      />
      {selectedOutline}
      {symbol}
      {externalLabel && (
        <text
          x={0}
          y={labelY}
          textAnchor="middle"
          fontSize={10.5 * inv}
          fill="#b4c4d6"
          fontFamily="var(--mono)"
          className="part-label"
        >
          {part.label}
        </text>
      )}
    </g>
  );
}

export function CircuitEditor({
  design,
  pinStates,
  readOnly = false,
  palette,
  selection,
  onSelectionChange,
  onChange,
  chipLookup,
  fitKey,
  onPartDoubleClick
}: CircuitEditorProps) {
  const canvasRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const designRef = useRef(design);
  const chipLookupRef = useRef(chipLookup);
  const userAdjusted = useRef(false);
  designRef.current = design;
  chipLookupRef.current = chipLookup;
  const [view, setView] = useState<View>({ x: 0, y: 0, k: 1 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const [armed, setArmed] = useState<PaletteItem | null>(null);
  const [drag, setDrag] = useState<{ ids: string[]; dx: number; dy: number } | null>(null);
  const [wireFrom, setWireFrom] = useState<PinRef | null>(null);
  const [wirePointer, setWirePointer] = useState<{ x: number; y: number } | null>(null);
  const [wireTarget, setWireTarget] = useState<PinRef | null>(null);
  const [marquee, setMarquee] = useState<{ start: { x: number; y: number }; current: { x: number; y: number } } | null>(null);
  const [tool, setTool] = useState<'select' | 'pan'>('select');
  const [notice, setNotice] = useState<string | null>(null);
  const interactionRef = useRef<Interaction | null>(null);
  const lastPartClickRef = useRef<{ partId: string; time: number } | null>(null);
  const noticeTimer = useRef<number | undefined>(undefined);
  const effectiveFitKey = fitKey ?? design.id;

  const childFor = useCallback((part: CircuitPart) => chipLookupRef.current(part), []);
  const boxFor = useCallback((part: CircuitPart) => partBox(part, childFor(part)), [childFor]);

  const notify = useCallback((message: string) => {
    setNotice(message);
    window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 2600);
  }, []);

  useEffect(() => {
    return () => window.clearTimeout(noticeTimer.current);
  }, []);

  const effectiveParts = useMemo(() => {
    if (!drag) return design.parts;
    const ids = new Set(drag.ids);
    return design.parts.map((part) =>
      ids.has(part.id) ? { ...part, x: part.x + drag.dx, y: part.y + drag.dy } : part
    );
  }, [design.parts, drag]);

  const pinCoordinateFor = useCallback(
    (ref: PinRef): { x: number; y: number } | null => {
      const part = effectiveParts.find((p) => p.id === ref.part);
      if (!part) return null;
      const pins = getPartPins(part, childFor(part));
      const pin = pins.find((p) => p.key === ref.pin);
      if (!pin) return null;
      return pinCoordinate(part, pin);
    },
    [effectiveParts, childFor]
  );

  const fitNow = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    const bounds = designBounds(designRef.current, childFor);
    const padding = 52;
    const k = Math.max(
      0.22,
      Math.min(
        1.55,
        Math.min((rect.width - padding * 2) / Math.max(bounds.width, 80), (rect.height - padding * 2) / Math.max(bounds.height, 80))
      )
    );
    setView({
      k,
      x: rect.width / 2 - (bounds.x + bounds.width / 2) * k,
      y: rect.height / 2 - (bounds.y + bounds.height / 2) * k
    });
    userAdjusted.current = false;
  }, [childFor]);

  useLayoutEffect(() => {
    setDrag(null);
    setWireFrom(null);
    setWirePointer(null);
    setWireTarget(null);
    setMarquee(null);
    setArmed(null);
    interactionRef.current = null;
    fitNow();
  }, [effectiveFitKey, fitNow]);

  useEffect(() => {
    if (readOnly) {
      setArmed(null);
      setWireFrom(null);
      setWireTarget(null);
      interactionRef.current = null;
    }
  }, [readOnly]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const observer = new ResizeObserver(() => {
      if (!userAdjusted.current) fitNow();
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [fitNow]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const sx = event.clientX - rect.left;
      const sy = event.clientY - rect.top;
      zoomAtScreen(sx, sy, Math.exp(-event.deltaY * 0.0015));
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, []);

  const zoomAtScreen = (sx: number, sy: number, factor: number) => {
    setView((current) => {
      const k = Math.max(0.2, Math.min(2.7, current.k * factor));
      const wx = (sx - current.x) / current.k;
      const wy = (sy - current.y) / current.k;
      return { k, x: sx - wx * k, y: sy - wy * k };
    });
    userAdjusted.current = true;
  };

  const zoom = (factor: number) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    zoomAtScreen(rect.width / 2, rect.height / 2, factor);
  };

  const screenToWorld = (clientX: number, clientY: number): { x: number; y: number } => {
    const rect = canvasRef.current?.getBoundingClientRect();
    const current = viewRef.current;
    if (!rect) return { x: 0, y: 0 };
    return { x: (clientX - rect.left - current.x) / current.k, y: (clientY - rect.top - current.y) / current.k };
  };

  const capture = (pointerId: number) => {
    try {
      svgRef.current?.setPointerCapture(pointerId);
    } catch {
      // Pointer capture is a convenience; the handlers still work without it.
    }
  };

  const release = (pointerId: number) => {
    try {
      if (svgRef.current?.hasPointerCapture(pointerId)) svgRef.current.releasePointerCapture(pointerId);
    } catch {
      // Ignore capture release failures.
    }
  };

  const cancelPending = useCallback(() => {
    setWireFrom(null);
    setWirePointer(null);
    setWireTarget(null);
    setArmed(null);
    setMarquee(null);
    setNotice(null);
    interactionRef.current = null;
  }, []);

  const startPan = (event: ReactPointerEvent, clearOnClick: boolean) => {
    interactionRef.current = {
      kind: 'pan',
      clientX: event.clientX,
      clientY: event.clientY,
      start: { ...viewRef.current },
      moved: false,
      clearOnClick
    };
    capture(event.pointerId);
  };

  const commitWire = useCallback(
    (from: PinRef, to: PinRef) => {
      if (from.part === to.part && from.pin === to.pin) {
        setWireFrom(null);
        setWirePointer(null);
        setWireTarget(null);
        return;
      }
      const result = addWire(designRef.current, from, to);
      if (!result) {
        notify('Those two pins are already connected.');
        setWireFrom(null);
        setWirePointer(null);
        setWireTarget(null);
        return;
      }
      onChange(result.design, 'Wire');
      onSelectionChange({ parts: [], wires: [result.wire.id] });
      setWireFrom(null);
      setWirePointer(null);
      setWireTarget(null);
      notify('Wire connected. A wire crossing without a junction dot is electrically separate.');
    },
    [notify, onChange, onSelectionChange]
  );

  const activatePin = useCallback(
    (partId: string, pin: string) => {
      if (readOnly) return;
      const next: PinRef = { part: partId, pin };
      if (wireFrom) {
        if (wireFrom.part === next.part && wireFrom.pin === next.pin) {
          setWireFrom(null);
          setWirePointer(null);
          setWireTarget(null);
        } else {
          commitWire(wireFrom, next);
        }
        return;
      }
      const coord = pinCoordinateFor(next);
      setWireFrom(next);
      setWirePointer(coord);
      setWireTarget(null);
      notify('Pick a second pin to complete the wire. Press Escape to cancel.');
    },
    [commitWire, notify, pinCoordinateFor, readOnly, wireFrom]
  );

  const handlePinPointerDown = (event: ReactPointerEvent<SVGGElement>, partId: string, pin: string) => {
    event.stopPropagation();
    event.preventDefault();
    if (readOnly) return;
    const next: PinRef = { part: partId, pin };
    if (wireFrom) {
      if (wireFrom.part === next.part && wireFrom.pin === next.pin) {
        setWireFrom(null);
        setWirePointer(null);
        setWireTarget(null);
        interactionRef.current = null;
      } else {
        commitWire(wireFrom, next);
        interactionRef.current = null;
      }
      return;
    }
    const coord = pinCoordinateFor(next);
    setWireFrom(next);
    setWirePointer(coord);
    setWireTarget(null);
    interactionRef.current = { kind: 'wire', from: next };
    capture(event.pointerId);
    notify('Drag to a second pin, or click it. Press Escape to cancel.');
  };

  const handlePinKeyDown = (event: React.KeyboardEvent<SVGGElement>, partId: string, pin: string) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      event.stopPropagation();
      activatePin(partId, pin);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      cancelPending();
    }
  };

  const handlePartPointerDown = (event: ReactPointerEvent<SVGGElement>, partId: string) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    if (tool === 'pan') {
      startPan(event, false);
      return;
    }
    const now = performance.now();
    const previousClick = lastPartClickRef.current;
    lastPartClickRef.current = { partId, time: now };
    if (
      onPartDoubleClick &&
      previousClick &&
      previousClick.partId === partId &&
      now - previousClick.time < 360
    ) {
      lastPartClickRef.current = null;
      interactionRef.current = null;
      setDrag(null);
      onPartDoubleClick(partId);
      return;
    }
    const additive = event.shiftKey || event.metaKey || event.ctrlKey;
    let nextParts: string[];
    if (additive) {
      nextParts = selection.parts.includes(partId)
        ? selection.parts.filter((id) => id !== partId)
        : [...selection.parts, partId];
      onSelectionChange({ parts: nextParts, wires: [] });
      return;
    }
    if (selection.parts.includes(partId)) {
      nextParts = selection.parts;
    } else {
      nextParts = [partId];
      onSelectionChange({ parts: nextParts, wires: [] });
    }
    if (readOnly) return;
    const start = screenToWorld(event.clientX, event.clientY);
    interactionRef.current = { kind: 'drag', start, partIds: nextParts, moved: false };
    setDrag({ ids: nextParts, dx: 0, dy: 0 });
    capture(event.pointerId);
  };

  const handleBackgroundPointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (event.button !== 0 && event.button !== 1) return;
    if (event.button === 1 || tool === 'pan') {
      event.preventDefault();
      startPan(event, false);
      return;
    }
    if (wireFrom) {
      setWireFrom(null);
      setWirePointer(null);
      setWireTarget(null);
      interactionRef.current = null;
      return;
    }
    if (armed && !readOnly) {
      const point = screenToWorld(event.clientX, event.clientY);
      const result = addPart(
        designRef.current,
        {
          type: armed.type,
          ...(armed.gateKind ? { gateKind: armed.gateKind } : {}),
          ...(armed.refId ? { refId: armed.refId } : {}),
          ...(armed.refRevision ? { refRevision: armed.refRevision } : {}),
          ...(armed.transistorRef ? { transistorRef: { ...armed.transistorRef } } : {})
        },
        snap(point.x, 8),
        snap(point.y, 8)
      );
      onChange(result.design, 'Add part');
      onSelectionChange({ parts: [result.part.id], wires: [] });
      setArmed(null);
      notify(`${result.part.label} placed. Drag it to move; connect a pin to begin wiring.`);
      return;
    }
    if (event.shiftKey && !readOnly) {
      const point = screenToWorld(event.clientX, event.clientY);
      const next = { start: point, current: point };
      setMarquee(next);
      interactionRef.current = { kind: 'marquee', start: point, current: point };
      capture(event.pointerId);
      return;
    }
    startPan(event, true);
  };

  const currentPointerTarget = (clientX: number, clientY: number): PinRef | null => {
    const element = document.elementFromPoint(clientX, clientY);
    return pinFromElement(element);
  };

  const handlePointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    const interaction = interactionRef.current;
    if (!interaction) {
      if (wireFrom) {
        const point = screenToWorld(event.clientX, event.clientY);
        setWirePointer(point);
        const target = currentPointerTarget(event.clientX, event.clientY);
        setWireTarget(target && !(target.part === wireFrom.part && target.pin === wireFrom.pin) ? target : null);
      }
      return;
    }
    if (interaction.kind === 'drag') {
      const point = screenToWorld(event.clientX, event.clientY);
      const rawDx = point.x - interaction.start.x;
      const rawDy = point.y - interaction.start.y;
      if (Math.abs(rawDx) + Math.abs(rawDy) > 1.5) interaction.moved = true;
      setDrag({ ids: interaction.partIds, dx: rawDx, dy: rawDy });
      return;
    }
    if (interaction.kind === 'pan') {
      const dx = event.clientX - interaction.clientX;
      const dy = event.clientY - interaction.clientY;
      if (Math.abs(dx) + Math.abs(dy) > 2) interaction.moved = true;
      setView({
        k: interaction.start.k,
        x: interaction.start.x + dx,
        y: interaction.start.y + dy
      });
      userAdjusted.current = true;
      return;
    }
    if (interaction.kind === 'marquee') {
      const point = screenToWorld(event.clientX, event.clientY);
      interaction.current = point;
      setMarquee({ start: interaction.start, current: point });
      return;
    }
    if (interaction.kind === 'wire') {
      const point = screenToWorld(event.clientX, event.clientY);
      setWirePointer(point);
      const target = currentPointerTarget(event.clientX, event.clientY);
      setWireTarget(target && !(target.part === interaction.from.part && target.pin === interaction.from.pin) ? target : null);
    }
  };

  const handlePointerUp = (event: ReactPointerEvent<SVGSVGElement>) => {
    const interaction = interactionRef.current;
    if (!interaction) {
      release(event.pointerId);
      return;
    }
    if (interaction.kind === 'drag') {
      interactionRef.current = null;
      const dx = drag?.dx ?? 0;
      const dy = drag?.dy ?? 0;
      setDrag(null);
      if (interaction.moved && (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5)) {
        const moveDx = snap(dx, 8);
        const moveDy = snap(dy, 8);
        if (moveDx !== 0 || moveDy !== 0) {
          const offsets: Record<string, { dx: number; dy: number }> = {};
          for (const id of interaction.partIds) offsets[id] = { dx: moveDx, dy: moveDy };
          onChange(moveParts(designRef.current, offsets), 'Move');
        }
      }
      release(event.pointerId);
      return;
    }
    if (interaction.kind === 'pan') {
      interactionRef.current = null;
      if (!interaction.moved && interaction.clearOnClick) {
        onSelectionChange({ parts: [], wires: [] });
      }
      release(event.pointerId);
      return;
    }
    if (interaction.kind === 'marquee') {
      const { start, current } = interaction;
      interactionRef.current = null;
      setMarquee(null);
      const left = Math.min(start.x, current.x);
      const right = Math.max(start.x, current.x);
      const top = Math.min(start.y, current.y);
      const bottom = Math.max(start.y, current.y);
      const selected: string[] = [];
      for (const part of effectiveParts) {
        const box = boxFor(part);
        const cx = part.x;
        const cy = part.y;
        if (cx >= left - box.width / 2 && cx <= right + box.width / 2 && cy >= top - box.height / 2 && cy <= bottom + box.height / 2) {
          selected.push(part.id);
        }
      }
      onSelectionChange({ parts: selected, wires: [] });
      release(event.pointerId);
      return;
    }
    if (interaction.kind === 'wire') {
      interactionRef.current = null;
      const target = currentPointerTarget(event.clientX, event.clientY);
      if (target && !(target.part === interaction.from.part && target.pin === interaction.from.pin)) {
        commitWire(interaction.from, target);
      } else if (target && target.part === interaction.from.part && target.pin === interaction.from.pin) {
        // A click (rather than a drag) keeps the wire sticky for the
        // click-first-pin then click-second-pin alternative.
        setWireFrom(interaction.from);
        setWireTarget(null);
      } else {
        setWireFrom(null);
        setWirePointer(null);
        setWireTarget(null);
      }
      release(event.pointerId);
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
    if (event.key === 'Escape') {
      cancelPending();
      return;
    }
    if (readOnly) return;
    if (event.key === 'Enter' || event.key === ' ') {
      if (armed && target === canvasRef.current) {
        event.preventDefault();
        const rect = canvasRef.current?.getBoundingClientRect();
        if (!rect) return;
        const point = screenToWorld(rect.left + rect.width / 2, rect.top + rect.height / 2);
        const result = addPart(
          designRef.current,
          {
            type: armed.type,
            ...(armed.gateKind ? { gateKind: armed.gateKind } : {}),
            ...(armed.refId ? { refId: armed.refId } : {}),
            ...(armed.refRevision ? { refRevision: armed.refRevision } : {}),
            ...(armed.transistorRef ? { transistorRef: { ...armed.transistorRef } } : {})
          },
          snap(point.x, 8),
          snap(point.y, 8)
        );
        onChange(result.design, 'Add part');
        onSelectionChange({ parts: [result.part.id], wires: [] });
        setArmed(null);
        return;
      }
    }
    if (event.key.startsWith('Arrow') && selection.parts.length > 0) {
      event.preventDefault();
      const step = event.shiftKey ? 32 : 8;
      const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
      const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
      const offsets: Record<string, { dx: number; dy: number }> = {};
      for (const id of selection.parts) offsets[id] = { dx, dy };
      onChange(moveParts(designRef.current, offsets), 'Nudge');
    }
  };

  const armPaletteItem = (item: PaletteItem) => {
    if (readOnly) return;
    setArmed((current) => (current?.key === item.key ? null : item));
    setWireFrom(null);
    setWirePointer(null);
    setWireTarget(null);
    setTool('select');
    window.requestAnimationFrame(() => canvasRef.current?.focus());
  };

  const junctionDots = useMemo(() => {
    const degree = new Map<string, number>();
    for (const wire of design.wires) {
      const a = `${wire.from.part}:${wire.from.pin}`;
      const b = `${wire.to.part}:${wire.to.pin}`;
      degree.set(a, (degree.get(a) ?? 0) + 1);
      degree.set(b, (degree.get(b) ?? 0) + 1);
    }
    const dots: Array<{ key: string; x: number; y: number }> = [];
    for (const part of effectiveParts) {
      const child = childFor(part);
      for (const pin of getPartPins(part, child)) {
        const key = `${part.id}:${pin.key}`;
        if ((degree.get(key) ?? 0) < 2) continue;
        const pos = pinCoordinate(part, pin);
        dots.push({ key, x: pos.x, y: pos.y });
      }
    }
    return dots;
  }, [design.wires, effectiveParts, childFor]);

  const viewTransform = `translate(${view.x} ${view.y}) scale(${view.k})`;
  const marqueeScreen = marquee
    ? {
        x: marquee.start.x * view.k + view.x,
        y: marquee.start.y * view.k + view.y,
        width: (marquee.current.x - marquee.start.x) * view.k,
        height: (marquee.current.y - marquee.start.y) * view.k
      }
    : null;

  return (
    <div className={`circuit-editor ${readOnly ? 'is-readonly' : ''}`}>
      <div className="editor-palette" aria-label="Components palette">
        <div className="palette-title">Parts</div>
        {palette.map((item) => (
          <button
            key={item.key}
            className={`palette-btn ${armed?.key === item.key ? 'active' : ''}`}
            onClick={() => armPaletteItem(item)}
            disabled={readOnly}
            title={readOnly ? 'Read-only. Use “Modify a copy” to add parts.' : `Add ${item.label}${item.hint ? ` · ${item.hint}` : ''}`}
            aria-pressed={armed?.key === item.key}
          >
            <span className="palette-icon"><Icon name={item.icon} size={16} /></span>
            <span className="palette-label">{item.label}</span>
            {item.hint && <span className="palette-hint">{item.hint}</span>}
          </button>
        ))}
      </div>

      <div
        ref={canvasRef}
        className="circuit-canvas"
        tabIndex={0}
        role="application"
        aria-label="Circuit editor canvas. Drag to pan. Shift-drag to box select. Click a pin, then another pin, to wire them. Use the palette to add parts."
        onKeyDown={handleKeyDown}
        style={{
          backgroundImage: 'radial-gradient(circle, #2a3542 1px, transparent 1px)',
          backgroundSize: `${24 * view.k}px ${24 * view.k}px`,
          backgroundPosition: `${view.x}px ${view.y}px`
        }}
      >
        {readOnly && (
          <div className="editor-readonly-banner">
            <Icon name="lock" size={13} /> Read-only reference · duplicate to edit
          </div>
        )}
        {armed && !readOnly && (
          <div className="editor-armed-banner">
            <Icon name="pointer" size={13} /> Click the canvas to place {armed.label}
            <button className="btn btn-ghost btn-small" onClick={() => setArmed(null)}>Cancel</button>
          </div>
        )}
        <svg
          ref={svgRef}
          className="circuit-svg"
          width="100%"
          height="100%"
          onPointerDown={handleBackgroundPointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          aria-hidden="true"
        >
          <g transform={viewTransform}>
            <g className="wire-layer">
              {design.wires.map((wire) => {
                const from = pinCoordinateFor(wire.from);
                const to = pinCoordinateFor(wire.to);
                if (!from || !to) return null;
                const d = orthogonalPath(from, to);
                const fromState = pinStates[`${wire.from.part}:${wire.from.pin}`] ?? 'Z';
                const selected = selection.wires.includes(wire.id);
                return (
                  <g
                    key={wire.id}
                    className={`wire-group ${selected ? 'is-selected' : ''}`}
                    data-wire-id={wire.id}
                    data-wire-from-part={wire.from.part}
                    data-wire-from-pin={wire.from.pin}
                    data-wire-to-part={wire.to.part}
                    data-wire-to-pin={wire.to.pin}
                  >
                    <path
                      d={d}
                      fill="none"
                      stroke="transparent"
                      strokeWidth={14}
                      vectorEffect="non-scaling-stroke"
                      className="wire-hit"
                      onPointerDown={(event) => {
                        event.stopPropagation();
                        if (event.button !== 0 || tool === 'pan') return;
                        onSelectionChange({ parts: [], wires: [wire.id] });
                      }}
                    />
                    <path
                      d={d}
                      fill="none"
                      className={`wire ${wireStateClass(fromState)}`}
                      vectorEffect="non-scaling-stroke"
                    />
                  </g>
                );
              })}
            </g>

            {wireFrom && wirePointer && (
              <g className="preview-wire">
                {pinCoordinateFor(wireFrom) && (
                  <path
                    d={orthogonalPath(pinCoordinateFor(wireFrom)!, wirePointer)}
                    fill="none"
                    className="wire wire-preview"
                    vectorEffect="non-scaling-stroke"
                  />
                )}
              </g>
            )}

            {effectiveParts.map((part) => {
              const child = childFor(part);
              const selected = selection.parts.includes(part.id);
              return (
                <g
                  key={part.id}
                  onPointerDown={(event) => handlePartPointerDown(event, part.id)}
                  data-part-group={part.id}
                  style={{ cursor: readOnly ? 'default' : tool === 'pan' ? 'grab' : 'move' }}
                >
                  <PartGraphic part={part} child={child} scale={view.k} selected={selected} />
                </g>
              );
            })}

            <g className="pin-layer">
              {effectiveParts.map((part) => {
                const child = childFor(part);
                const pins = getPartPins(part, child);
                const showRoles = selection.parts.includes(part.id) || part.type !== 'logic-gate';
                return (
                  <g key={part.id} transform={`translate(${part.x} ${part.y})`}>
                    {pins.map((pin) => {
                      const key = `${part.id}:${pin.key}`;
                      const state = pinStates[key] ?? 'Z';
                      const isTarget = wireTarget?.part === part.id && wireTarget?.pin === pin.key;
                      const isSource = wireFrom?.part === part.id && wireFrom?.pin === pin.key;
                      const px = pin.dx;
                      const py = pin.dy;
                      let textX = px;
                      let textY = py - 8 / view.k;
                      let anchor: 'start' | 'middle' | 'end' = 'middle';
                      if (pin.side === 'left') {
                        textX = px - 8 / view.k;
                        textY = py + 3 / view.k;
                        anchor = 'end';
                      } else if (pin.side === 'right') {
                        textX = px + 8 / view.k;
                        textY = py + 3 / view.k;
                        anchor = 'start';
                      } else if (pin.side === 'bottom') {
                        textY = py + 12 / view.k;
                      }
                      return (
                        <g
                          key={pin.key}
                          className={`pin-group ${isTarget ? 'is-target' : ''} ${isSource ? 'is-source' : ''}`}
                          data-pin-part={part.id}
                          data-pin-key={pin.key}
                        >
                          <circle
                            cx={px}
                            cy={py}
                            r={11 / view.k}
                            className="pin-hit"
                            onPointerDown={(event) => handlePinPointerDown(event, part.id, pin.key)}
                            tabIndex={readOnly ? -1 : 0}
                            role={readOnly ? undefined : 'button'}
                            aria-label={readOnly ? undefined : `Pin ${pin.role} of ${part.label}${pin.role !== pin.key ? ` (${pin.key})` : ''}`}
                            onKeyDown={(event) => handlePinKeyDown(event, part.id, pin.key)}
                            onFocus={() => {
                              if (wireFrom) {
                                const target = { part: part.id, pin: pin.key };
                                setWireTarget(target.part === wireFrom.part && target.pin === wireFrom.pin ? null : target);
                              }
                            }}
                          />
                          <circle cx={px} cy={py} r={3.4 / view.k} className={`pin-dot ${pinStateClass(state)}`} />
                          {showRoles && (
                            <text
                              x={textX}
                              y={textY}
                              textAnchor={anchor}
                              fontSize={8.2 / view.k}
                              fill="#8296ab"
                              fontFamily="var(--mono)"
                              className="pin-role"
                            >
                              {pin.role}
                            </text>
                          )}
                        </g>
                      );
                    })}
                  </g>
                );
              })}
            </g>

            <g className="junction-layer">
              {junctionDots.map((dot) => (
                <circle key={dot.key} cx={dot.x} cy={dot.y} r={3.5 / view.k} className="junction-dot" />
              ))}
            </g>
          </g>

          {marqueeScreen && (
            <rect
              x={Math.min(marqueeScreen.x, marqueeScreen.x + marqueeScreen.width)}
              y={Math.min(marqueeScreen.y, marqueeScreen.y + marqueeScreen.height)}
              width={Math.abs(marqueeScreen.width)}
              height={Math.abs(marqueeScreen.height)}
              fill="rgba(246, 184, 95, 0.07)"
              stroke="#f6b85f"
              strokeWidth={1}
              strokeDasharray="4 3"
              pointerEvents="none"
            />
          )}
        </svg>

        <div className="canvas-controls" role="group" aria-label="Canvas view controls">
          <button
            className={`canvas-control-btn ${tool === 'select' ? 'active' : ''}`}
            onClick={() => setTool('select')}
            aria-label="Select and edit tool"
            aria-pressed={tool === 'select'}
            title="Select / edit (drag empty canvas to pan)"
          >
            <Icon name="pointer" size={15} />
          </button>
          <button
            className={`canvas-control-btn ${tool === 'pan' ? 'active' : ''}`}
            onClick={() => setTool('pan')}
            aria-label="Pan tool"
            aria-pressed={tool === 'pan'}
            title="Pan"
          >
            <Icon name="hand" size={15} />
          </button>
          <span className="canvas-control-sep" />
          <button className="canvas-control-btn" onClick={() => zoom(1 / 1.2)} aria-label="Zoom out" title="Zoom out">
            <Icon name="zoom-out" size={15} />
          </button>
          <span className="canvas-zoom-label">{Math.round(view.k * 100)}%</span>
          <button className="canvas-control-btn" onClick={() => zoom(1.2)} aria-label="Zoom in" title="Zoom in">
            <Icon name="zoom-in" size={15} />
          </button>
          <button className="canvas-control-btn" onClick={fitNow} aria-label="Fit circuit to view" title="Fit to view">
            <Icon name="fit" size={15} />
          </button>
        </div>
        <div className="canvas-hint">
          Drag empty space to pan · Shift-drag to box select · Click pin → pin to wire · Wheel zooms at pointer
        </div>
        {notice && <div className="editor-notice" role="status">{notice}</div>}
      </div>
    </div>
  );
}
