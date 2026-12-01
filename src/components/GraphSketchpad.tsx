import React, { useEffect, useRef, useState } from 'react';
import {
  Circle,
  Dot,
  Eraser,
  Minus,
  PenTool,
  RotateCcw,
  Slash,
  Trash2,
  Upload,
} from 'lucide-react';
import { GraphIntervalRange } from '../types/workbench';

interface GraphSketchpadProps {
  value?: string;
  range?: GraphIntervalRange;
  onChange: (dataUrl: string | undefined) => void;
  onRangeChange?: (range: GraphIntervalRange) => void;
}

type ToolMode = 'pen' | 'line' | 'asymptote' | 'closed_dot' | 'open_dot' | 'eraser';

interface StrokeAction {
  tool: ToolMode;
  color: string;
  lineWidth: number;
  /** Stored in mathematical (x, y) coordinates so changing axis ranges keeps curves aligned. */
  points: Array<{ x: number; y: number }>;
}

const CANVAS_W = 540;
const CANVAS_H = 360;

export const DEFAULT_GRAPH_RANGE: GraphIntervalRange = {
  xMin: -9,
  xMax: 9,
  yMin: -6,
  yMax: 6,
};

function sanitizeRange(r?: Partial<GraphIntervalRange>): GraphIntervalRange {
  const xMin = Number.isFinite(r?.xMin) ? Number(r!.xMin) : DEFAULT_GRAPH_RANGE.xMin;
  const xMax = Number.isFinite(r?.xMax) ? Number(r!.xMax) : DEFAULT_GRAPH_RANGE.xMax;
  const yMin = Number.isFinite(r?.yMin) ? Number(r!.yMin) : DEFAULT_GRAPH_RANGE.yMin;
  const yMax = Number.isFinite(r?.yMax) ? Number(r!.yMax) : DEFAULT_GRAPH_RANGE.yMax;
  return {
    xMin,
    xMax: xMax > xMin ? xMax : xMin + 1,
    yMin,
    yMax: yMax > yMin ? yMax : yMin + 1,
  };
}

export function computeNiceStep(span: number, targetLines: number): number {
  const safeSpan = Math.max(1e-6, Math.abs(span));
  const raw = safeSpan / Math.max(2, targetLines);
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  let nice = 1;
  if (norm <= 1) nice = 1;
  else if (norm <= 2) nice = 2;
  else if (norm <= 5) nice = 5;
  else nice = 10;
  return nice * mag;
}

function formatTickValue(val: number): string {
  if (Math.abs(val) < 1e-9) return '0';
  const rounded = Number(val.toFixed(6));
  if (Math.abs(rounded) >= 10000 || (Math.abs(rounded) > 0 && Math.abs(rounded) < 0.001)) {
    return rounded.toExponential(1);
  }
  return String(rounded);
}

function mathToPxX(mx: number, b: GraphIntervalRange): number {
  return ((mx - b.xMin) / (b.xMax - b.xMin)) * CANVAS_W;
}

function mathToPxY(my: number, b: GraphIntervalRange): number {
  return CANVAS_H - ((my - b.yMin) / (b.yMax - b.yMin)) * CANVAS_H;
}

function pxToMathX(px: number, b: GraphIntervalRange): number {
  return b.xMin + (px / CANVAS_W) * (b.xMax - b.xMin);
}

function pxToMathY(py: number, b: GraphIntervalRange): number {
  return b.yMin + ((CANVAS_H - py) / CANVAS_H) * (b.yMax - b.yMin);
}

function drawCoordinateGrid(ctx: CanvasRenderingContext2D, bounds: GraphIntervalRange) {
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  const xSpan = bounds.xMax - bounds.xMin;
  const ySpan = bounds.yMax - bounds.yMin;
  const xStep = computeNiceStep(xSpan, 10);
  const yStep = computeNiceStep(ySpan, 7);

  // Subtle half-step subgrid lines
  ctx.strokeStyle = '#F6F4EF';
  ctx.lineWidth = 1;
  ctx.beginPath();
  const xSubStep = xStep / 2;
  const xSubStart = Math.ceil(bounds.xMin / xSubStep) * xSubStep;
  for (let vx = xSubStart; vx <= bounds.xMax + xSubStep * 1e-6; vx += xSubStep) {
    const px = mathToPxX(vx, bounds);
    ctx.moveTo(px, 0);
    ctx.lineTo(px, CANVAS_H);
  }
  const ySubStep = yStep / 2;
  const ySubStart = Math.ceil(bounds.yMin / ySubStep) * ySubStep;
  for (let vy = ySubStart; vy <= bounds.yMax + ySubStep * 1e-6; vy += ySubStep) {
    const py = mathToPxY(vy, bounds);
    ctx.moveTo(0, py);
    ctx.lineTo(CANVAS_W, py);
  }
  ctx.stroke();

  // Primary grid lines
  ctx.strokeStyle = '#EAE6DD';
  ctx.lineWidth = 1;
  ctx.beginPath();
  const xStart = Math.ceil(bounds.xMin / xStep) * xStep;
  for (let vx = xStart; vx <= bounds.xMax + xStep * 1e-6; vx += xStep) {
    const px = mathToPxX(vx, bounds);
    ctx.moveTo(px, 0);
    ctx.lineTo(px, CANVAS_H);
  }
  const yStart = Math.ceil(bounds.yMin / yStep) * yStep;
  for (let vy = yStart; vy <= bounds.yMax + yStep * 1e-6; vy += yStep) {
    const py = mathToPxY(vy, bounds);
    ctx.moveTo(0, py);
    ctx.lineTo(CANVAS_W, py);
  }
  ctx.stroke();

  const hasOriginX = bounds.xMin <= 0 && bounds.xMax >= 0;
  const hasOriginY = bounds.yMin <= 0 && bounds.yMax >= 0;
  const yAxisPx = hasOriginX ? mathToPxX(0, bounds) : 0;
  const xAxisPx = hasOriginY ? mathToPxY(0, bounds) : CANVAS_H;

  // Main Axes
  ctx.strokeStyle = '#3F3D39';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  if (hasOriginY) {
    ctx.moveTo(0, xAxisPx);
    ctx.lineTo(CANVAS_W, xAxisPx);
  }
  if (hasOriginX) {
    ctx.moveTo(yAxisPx, 0);
    ctx.lineTo(yAxisPx, CANVAS_H);
  }
  ctx.stroke();

  // Axis arrowheads
  ctx.fillStyle = '#3F3D39';
  if (hasOriginY) {
    ctx.beginPath();
    ctx.moveTo(CANVAS_W - 2, xAxisPx);
    ctx.lineTo(CANVAS_W - 10, xAxisPx - 4);
    ctx.lineTo(CANVAS_W - 10, xAxisPx + 4);
    ctx.closePath();
    ctx.fill();
  }
  if (hasOriginX) {
    ctx.beginPath();
    ctx.moveTo(yAxisPx, 2);
    ctx.lineTo(yAxisPx - 4, 10);
    ctx.lineTo(yAxisPx + 4, 10);
    ctx.closePath();
    ctx.fill();
  }

  // X ticks & numbers (clamped so labels remain visible near edges)
  const xLabelY = hasOriginY
    ? Math.min(CANVAS_H - 16, Math.max(6, xAxisPx + 5))
    : CANVAS_H - 15;
  ctx.font = '10px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (let vx = xStart; vx <= bounds.xMax + xStep * 1e-6; vx += xStep) {
    if (hasOriginX && hasOriginY && Math.abs(vx) < xStep * 1e-4) continue;
    const px = mathToPxX(vx, bounds);
    if (px < 12 || px > CANVAS_W - 12) continue;

    if (hasOriginY) {
      ctx.beginPath();
      ctx.moveTo(px, xAxisPx - 3);
      ctx.lineTo(px, xAxisPx + 3);
      ctx.strokeStyle = '#3F3D39';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.fillStyle = '#6E6A63';
    ctx.fillText(formatTickValue(vx), px, xLabelY);
  }

  // Y ticks & numbers (clamped cleanly inside canvas)
  const placeYLabelsRightOfAxis = hasOriginX && yAxisPx < 34;
  const yLabelX = hasOriginX
    ? placeYLabelsRightOfAxis
      ? yAxisPx + 6
      : Math.min(CANVAS_W - 6, yAxisPx - 6)
    : 6;
  ctx.textAlign = hasOriginX && !placeYLabelsRightOfAxis ? 'right' : 'left';
  ctx.textBaseline = 'middle';
  for (let vy = yStart; vy <= bounds.yMax + yStep * 1e-6; vy += yStep) {
    if (hasOriginX && hasOriginY && Math.abs(vy) < yStep * 1e-4) continue;
    const py = mathToPxY(vy, bounds);
    if (py < 12 || py > CANVAS_H - 14) continue;

    if (hasOriginX) {
      ctx.beginPath();
      ctx.moveTo(yAxisPx - 3, py);
      ctx.lineTo(yAxisPx + 3, py);
      ctx.strokeStyle = '#3F3D39';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.fillStyle = '#6E6A63';
    ctx.fillText(formatTickValue(vy), yLabelX, py);
  }

  // Axis letters (x, y) & origin 0
  ctx.font = 'italic 12px Georgia, serif';
  ctx.fillStyle = '#161618';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  const xTitleY = hasOriginY ? Math.max(16, xAxisPx - 10) : CANVAS_H - 22;
  ctx.fillText('x', CANVAS_W - 14, xTitleY);
  const yTitleX = hasOriginX ? Math.min(CANVAS_W - 16, yAxisPx + 8) : 8;
  ctx.fillText('y', yTitleX, 14);

  if (hasOriginX && hasOriginY) {
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.fillStyle = '#6E6A63';
    const zeroX = yAxisPx > CANVAS_W - 24 ? yAxisPx - 12 : yAxisPx + 4;
    const zeroY = xAxisPx > CANVAS_H - 24 ? xAxisPx - 8 : xAxisPx + 12;
    ctx.fillText('0', zeroX, zeroY);
  }
}

function renderAction(
  ctx: CanvasRenderingContext2D,
  action: StrokeAction,
  bounds: GraphIntervalRange
) {
  if (action.points.length === 0) return;
  ctx.save();
  ctx.strokeStyle = action.tool === 'eraser' ? '#FFFFFF' : action.color;
  ctx.fillStyle = action.color;
  ctx.lineWidth = action.tool === 'eraser' ? 14 : action.lineWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (action.tool === 'asymptote') {
    ctx.setLineDash([6, 5]);
    ctx.lineWidth = 1.6;
  }

  const toPx = (pt: { x: number; y: number }) => ({
    x: mathToPxX(pt.x, bounds),
    y: mathToPxY(pt.y, bounds),
  });

  if (action.tool === 'pen' || action.tool === 'eraser') {
    const p0 = toPx(action.points[0]);
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    for (let i = 1; i < action.points.length; i++) {
      const pi = toPx(action.points[i]);
      ctx.lineTo(pi.x, pi.y);
    }
    ctx.stroke();
  } else if (action.tool === 'line' || action.tool === 'asymptote') {
    const start = toPx(action.points[0]);
    const end = toPx(action.points[action.points.length - 1]);
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(end.x, end.y);
    ctx.stroke();
  } else if (action.tool === 'closed_dot') {
    const p = toPx(action.points[0]);
    ctx.beginPath();
    ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (action.tool === 'open_dot') {
    const p = toPx(action.points[0]);
    ctx.beginPath();
    ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  ctx.restore();
}

export const GraphSketchpad: React.FC<GraphSketchpadProps> = ({
  value,
  range,
  onChange,
  onRangeChange,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [tool, setTool] = useState<ToolMode>('pen');
  const [color, setColor] = useState('#750014');
  const [actions, setActions] = useState<StrokeAction[]>([]);
  const [draftAction, setDraftAction] = useState<StrokeAction | null>(null);
  const [bgImage, setBgImage] = useState<HTMLImageElement | null>(null);
  const [hoverCoord, setHoverCoord] = useState<{ x: number; y: number } | null>(null);

  const initialBounds = sanitizeRange(range);
  const [bounds, setBounds] = useState<GraphIntervalRange>(initialBounds);
  const [xMinInput, setXMinInput] = useState(String(initialBounds.xMin));
  const [xMaxInput, setXMaxInput] = useState(String(initialBounds.xMax));
  const [yMinInput, setYMinInput] = useState(String(initialBounds.yMin));
  const [yMaxInput, setYMaxInput] = useState(String(initialBounds.yMax));
  const [rangeError, setRangeError] = useState<string | null>(null);

  // Sync incoming persisted range if switched to another sub-part
  useEffect(() => {
    const next = sanitizeRange(range);
    setBounds(next);
    setXMinInput(String(next.xMin));
    setXMaxInput(String(next.xMax));
    setYMinInput(String(next.yMin));
    setYMaxInput(String(next.yMax));
    setRangeError(null);
  }, [range?.xMin, range?.xMax, range?.yMin, range?.yMax]);

  // If an uploaded/pasted external image exists and no strokes yet, show it as background
  useEffect(() => {
    if (!value) {
      setBgImage(null);
      return;
    }
    if (actions.length === 0) {
      const img = new Image();
      img.onload = () => setBgImage(img);
      img.src = value;
    }
  }, [value, actions.length]);

  const redraw = (
    allActions: StrokeAction[],
    currentDraft: StrokeAction | null,
    activeBounds: GraphIntervalRange = bounds
  ) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (bgImage) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
      const scale = Math.min(CANVAS_W / bgImage.width, CANVAS_H / bgImage.height);
      const dw = bgImage.width * scale;
      const dh = bgImage.height * scale;
      ctx.drawImage(bgImage, (CANVAS_W - dw) / 2, (CANVAS_H - dh) / 2, dw, dh);
    } else {
      drawCoordinateGrid(ctx, activeBounds);
    }

    for (const act of allActions) {
      renderAction(ctx, act, activeBounds);
    }
    if (currentDraft) {
      renderAction(ctx, currentDraft, activeBounds);
    }
  };

  useEffect(() => {
    redraw(actions, draftAction, bounds);
  }, [actions, draftAction, bgImage, bounds]);

  const applyRange = (next: GraphIntervalRange) => {
    setBounds(next);
    setXMinInput(String(next.xMin));
    setXMaxInput(String(next.xMax));
    setYMinInput(String(next.yMin));
    setYMaxInput(String(next.yMax));
    setRangeError(null);
    onRangeChange?.(next);

    // If strokes exist in memory, re-render PNG immediately with the updated axis bounds
    if (actions.length > 0 && canvasRef.current) {
      redraw(actions, null, next);
      onChange(canvasRef.current.toDataURL('image/png'));
    }
  };

  const commitIntervalInputs = () => {
    const nxMin = Number(xMinInput.trim());
    const nxMax = Number(xMaxInput.trim());
    const nyMin = Number(yMinInput.trim());
    const nyMax = Number(yMaxInput.trim());

    if (
      !Number.isFinite(nxMin) ||
      !Number.isFinite(nxMax) ||
      !Number.isFinite(nyMin) ||
      !Number.isFinite(nyMax) ||
      xMinInput.trim() === '' ||
      xMaxInput.trim() === '' ||
      yMinInput.trim() === '' ||
      yMaxInput.trim() === ''
    ) {
      setRangeError('Enter valid numbers');
      return;
    }
    if (nxMax <= nxMin) {
      setRangeError('x max must be > x min');
      return;
    }
    if (nyMax <= nyMin) {
      setRangeError('y max must be > y min');
      return;
    }
    applyRange({ xMin: nxMin, xMax: nxMax, yMin: nyMin, yMax: nyMax });
  };

  const getMathPoint = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * CANVAS_W;
    const py = ((e.clientY - rect.top) / rect.height) * CANVAS_H;
    return {
      x: pxToMathX(px, bounds),
      y: pxToMathY(py, bounds),
    };
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const pt = getMathPoint(e);
    if (tool === 'closed_dot' || tool === 'open_dot') {
      const nextAction: StrokeAction = {
        tool,
        color,
        lineWidth: 2.5,
        points: [pt],
      };
      const next = [...actions, nextAction];
      setActions(next);
      redraw(next, null, bounds);
      if (canvasRef.current) onChange(canvasRef.current.toDataURL('image/png'));
      return;
    }

    setDraftAction({
      tool,
      color,
      lineWidth: 2.5,
      points: [pt],
    });
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const pt = getMathPoint(e);
    setHoverCoord(pt);
    if (!draftAction) return;
    setDraftAction((prev) =>
      prev
        ? {
            ...prev,
            points:
              prev.tool === 'line' || prev.tool === 'asymptote'
                ? [prev.points[0], pt]
                : [...prev.points, pt],
          }
        : null
    );
  };

  const handleMouseUp = () => {
    if (!draftAction) return;
    const next = [...actions, draftAction];
    setActions(next);
    setDraftAction(null);
    redraw(next, null, bounds);
    if (canvasRef.current) {
      onChange(canvasRef.current.toDataURL('image/png'));
    }
  };

  const handleUndo = () => {
    if (actions.length === 0) return;
    const next = actions.slice(0, -1);
    setActions(next);
    redraw(next, null, bounds);
    if (next.length === 0 && !bgImage) {
      onChange(undefined);
    } else if (canvasRef.current) {
      onChange(canvasRef.current.toDataURL('image/png'));
    }
  };

  const handleClear = () => {
    setActions([]);
    setDraftAction(null);
    setBgImage(null);
    onChange(undefined);
  };

  const handleUploadSketch = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      if (!dataUrl) return;
      setActions([]);
      const img = new Image();
      img.onload = () => {
        setBgImage(img);
        onChange(dataUrl);
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="rounded-xl bg-[#FAF8F5] border border-[#D8D2C5] p-3.5 space-y-2.5">
      {/* Drawing Tools Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              { id: 'pen', label: 'Curve', icon: PenTool },
              { id: 'line', label: 'Line', icon: Minus },
              { id: 'asymptote', label: 'Asymptote', icon: Slash },
              { id: 'closed_dot', label: 'Closed ●', icon: Dot },
              { id: 'open_dot', label: 'Open ○', icon: Circle },
              { id: 'eraser', label: 'Eraser', icon: Eraser },
            ] as Array<{ id: ToolMode; label: string; icon: any }>
          ).map((item) => {
            const Icon = item.icon;
            const active = tool === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTool(item.id)}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition ${
                  active
                    ? 'bg-[#750014] text-white border-[#750014]'
                    : 'bg-white text-[#161618] border-[#DDD7CB] hover:bg-[#F4F1EA]'
                }`}
              >
                <Icon className="w-3 h-3" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Color Swatches & Actions */}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 pr-2 border-r border-[#DDD7CB]">
            {['#750014', '#161618', '#155E3B', '#1D4ED8'].map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setColor(c)}
                style={{ backgroundColor: c }}
                className={`w-4 h-4 rounded-full border-2 transition ${
                  color === c ? 'border-amber-400 scale-110' : 'border-white'
                }`}
                title="Ink color"
              />
            ))}
          </div>

          <label className="flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-[#DDD7CB] hover:bg-[#F4F1EA] text-[11px] font-medium cursor-pointer">
            <Upload className="w-3 h-3" />
            <span>Upload Sketch</span>
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleUploadSketch(file);
                e.target.value = '';
              }}
            />
          </label>

          <button
            type="button"
            onClick={handleUndo}
            disabled={actions.length === 0}
            className="p-1.5 rounded-lg bg-white border border-[#DDD7CB] hover:bg-[#F4F1EA] disabled:opacity-40"
            title="Undo last stroke"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleClear}
            className="p-1.5 rounded-lg bg-white border border-[#DDD7CB] hover:bg-red-50 text-[#6E6A63] hover:text-red-700"
            title="Clear graph"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Axis Interval Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-white border border-[#E2DDD2] text-[11px]">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5">
            <span className="font-serif italic font-semibold text-[#161618]">x</span>
            <span className="text-[#6E6A63]">: [</span>
            <input
              type="text"
              inputMode="decimal"
              value={xMinInput}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => setXMinInput(e.target.value)}
              onBlur={commitIntervalInputs}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  commitIntervalInputs();
                  e.currentTarget.blur();
                }
              }}
              className="w-12 px-1.5 py-0.5 rounded bg-[#FAF8F5] border border-[#DDD7CB] font-mono text-center text-[#161618]"
              aria-label="x min"
            />
            <span className="text-[#6E6A63]">,</span>
            <input
              type="text"
              inputMode="decimal"
              value={xMaxInput}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => setXMaxInput(e.target.value)}
              onBlur={commitIntervalInputs}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  commitIntervalInputs();
                  e.currentTarget.blur();
                }
              }}
              className="w-12 px-1.5 py-0.5 rounded bg-[#FAF8F5] border border-[#DDD7CB] font-mono text-center text-[#161618]"
              aria-label="x max"
            />
            <span className="text-[#6E6A63]">]</span>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="font-serif italic font-semibold text-[#161618]">y</span>
            <span className="text-[#6E6A63]">: [</span>
            <input
              type="text"
              inputMode="decimal"
              value={yMinInput}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => setYMinInput(e.target.value)}
              onBlur={commitIntervalInputs}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  commitIntervalInputs();
                  e.currentTarget.blur();
                }
              }}
              className="w-12 px-1.5 py-0.5 rounded bg-[#FAF8F5] border border-[#DDD7CB] font-mono text-center text-[#161618]"
              aria-label="y min"
            />
            <span className="text-[#6E6A63]">,</span>
            <input
              type="text"
              inputMode="decimal"
              value={yMaxInput}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => setYMaxInput(e.target.value)}
              onBlur={commitIntervalInputs}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  commitIntervalInputs();
                  e.currentTarget.blur();
                }
              }}
              className="w-12 px-1.5 py-0.5 rounded bg-[#FAF8F5] border border-[#DDD7CB] font-mono text-center text-[#161618]"
              aria-label="y max"
            />
            <span className="text-[#6E6A63]">]</span>
          </div>

          <button
            type="button"
            onClick={commitIntervalInputs}
            className="px-2 py-0.5 rounded bg-[#F4F1EA] hover:bg-[#E7E2D6] border border-[#DDD7CB] font-medium text-[#161618] transition"
          >
            Apply
          </button>

          {rangeError && (
            <span className="text-red-600 font-medium">{rangeError}</span>
          )}
        </div>

        {/* Quick interval presets */}
        <div className="flex flex-wrap items-center gap-1">
          {[
            { label: 'Default', r: DEFAULT_GRAPH_RANGE },
            { label: '±10', r: { xMin: -10, xMax: 10, yMin: -10, yMax: 10 } },
            { label: '[0, 10]', r: { xMin: 0, xMax: 10, yMin: 0, yMax: 10 } },
            { label: '±5', r: { xMin: -5, xMax: 5, yMin: -5, yMax: 5 } },
          ].map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => applyRange(preset.r)}
              className="px-2 py-0.5 rounded bg-[#FAF8F5] hover:bg-[#EFECE6] border border-[#DDD7CB] font-mono text-[10px] text-[#6E6A63] hover:text-[#161618] transition"
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      {/* Canvas */}
      <div className="relative flex justify-center bg-white rounded-xl border border-[#E2DDD2] p-2 overflow-hidden">
        <canvas
          ref={canvasRef}
          width={CANVAS_W}
          height={CANVAS_H}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={() => {
            setHoverCoord(null);
            handleMouseUp();
          }}
          className="w-full max-w-[540px] h-auto cursor-crosshair touch-none rounded"
        />
        {hoverCoord && !bgImage && (
          <div className="absolute bottom-3 right-3 px-2 py-0.5 rounded bg-white/90 border border-[#DDD7CB] font-mono text-[10px] text-[#161618] pointer-events-none">
            ({hoverCoord.x.toFixed(1)}, {hoverCoord.y.toFixed(1)})
          </div>
        )}
      </div>

      <p className="text-[11px] text-[#6E6A63] text-center">
        {bgImage && actions.length === 0
          ? 'Showing saved image. Click Clear to sketch on the custom X/Y coordinate grid.'
          : 'Draw your curve, points, or asymptotes on the grid above — Antigravity AI inspects your graph and axes when grading.'}
      </p>
    </div>
  );
};
