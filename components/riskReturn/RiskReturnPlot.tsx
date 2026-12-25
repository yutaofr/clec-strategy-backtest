import React, { useMemo } from 'react'
import {
  buildRiskReturnAxis,
  getUnitRiskSegment,
  ReturnMetric,
  RiskMetric,
  RiskReturnPoint,
} from '../../services/riskReturn'
import {
  Box,
  estimateTextWidth,
  findOverlaps,
  findPointsNear,
  placeLabels,
} from '../../services/riskReturnLayout'
import { useTranslation } from '../../services/i18n'
import { PointMark } from './PointMark'
import { RiskReturnReadout } from './RiskReturnReadout'

export interface ActivePoints {
  ids: string[]
  /** Touch selections stay until dismissed and are shown below the chart, not under the finger */
  pinned: boolean
}

interface RiskReturnPlotProps {
  points: RiskReturnPoint[]
  returnMetric: ReturnMetric
  riskMetric: RiskMetric
  showLine: boolean
  active: ActivePoints | null
  onActiveChange: (active: ActivePoints | null) => void
  /** Set by ResponsiveContainer */
  width?: number
  height?: number
}

const NARROW_WIDTH = 480
const MARGIN = { top: 26, right: 16, bottom: 42 }
const EDGE_PADDING = 10
const MOUSE_RADIUS = 14
const TOUCH_RADIUS = 24
const DENSE_COUNT = 20
const MIN_RISK_RANGE = 5
const TOOLTIP_WIDTH = 208

const shorten = (text: string, max: number): string => {
  const chars = Array.from(text)
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : text
}

export const RiskReturnPlot: React.FC<RiskReturnPlotProps> = ({
  points,
  returnMetric,
  riskMetric,
  showLine,
  active,
  onActiveChange,
  width = 0,
  height = 0,
}) => {
  const { t } = useTranslation()
  const isNarrow = width < NARROW_WIDTH
  const isDense = points.length > DENSE_COUNT
  const lineLabel = t('rr_line')

  const layout = useMemo(() => {
    const plot: Box = {
      left: isNarrow ? 40 : 48,
      top: MARGIN.top,
      right: width - MARGIN.right,
      bottom: height - MARGIN.bottom,
    }
    const xAxis = buildRiskReturnAxis(
      [MIN_RISK_RANGE, ...points.map((p) => p.risks[riskMetric])],
      isNarrow ? 4 : 8,
    )
    const yAxis = buildRiskReturnAxis(
      points.map((p) => p.returns[returnMetric]),
      isNarrow ? 4 : 6,
    )
    const scale = (value: number, [min, max]: [number, number], from: number, to: number) =>
      from + ((value - min) / (max - min)) * (to - from)
    // Room on the left keeps a zero-risk point clear of the axis
    const toX = (value: number) => scale(value, xAxis.domain, plot.left + EDGE_PADDING, plot.right)
    const toY = (value: number) => scale(value, yAxis.domain, plot.bottom, plot.top)

    const marks = points.map((point) => ({
      ...point,
      x: toX(point.risks[riskMetric]),
      y: toY(point.returns[returnMetric]),
    }))

    const segment = showLine ? getUnitRiskSegment(xAxis.domain, yAxis.domain) : null
    const line = segment && {
      x1: toX(segment[0]),
      y1: toY(segment[0]),
      x2: toX(segment[1]),
      y2: toY(segment[1]),
    }
    let lineLabelBox: Box | null = null
    if (line) {
      const labelWidth = estimateTextWidth(lineLabel)
      const fitsRight = line.x2 + 8 + labelWidth <= plot.right
      const left = fitsRight ? line.x2 + 8 : Math.max(plot.left + 4, line.x2 - 10 - labelWidth)
      const top = line.y2 + 2
      lineLabelBox = { left, top, right: left + labelWidth, bottom: top + 14 }
    }

    const nameLimit = isNarrow ? 10 : 18
    const showAllNames = points.length <= (isNarrow ? 4 : 8)
    const nameLabels = marks
      .filter((mark) => showAllNames || mark.isBenchmark)
      .sort((a, b) => Number(b.isBenchmark) - Number(a.isBenchmark))
      .map(({ id, x, y, name, isBenchmark }) => ({
        id,
        x,
        y,
        text: shorten(isBenchmark ? name.replace(/^benchmark:\s*/i, '') : name, nameLimit),
      }))
    // Without names, points hidden under another one would go unnoticed
    const overlapLabels =
      showAllNames || isDense
        ? []
        : findOverlaps(marks).map(({ x, y, ids }) => ({
            id: `overlap-${ids[0]}`,
            x,
            y,
            text: `×${ids.length}`,
          }))
    const labels = placeLabels(
      [...nameLabels, ...overlapLabels],
      marks,
      plot,
      lineLabelBox ? [lineLabelBox] : [],
    )

    return { plot, xAxis, yAxis, toX, toY, marks, line, lineLabelBox, labels }
  }, [points, returnMetric, riskMetric, showLine, width, height, isNarrow, isDense, lineLabel])

  if (width <= 0 || height <= 0) return null

  const { plot, xAxis, yAxis, toX, toY, marks, line, lineLabelBox, labels } = layout
  const activeIds = new Set(active?.ids)
  const activeMarks = marks.filter((mark) => activeIds.has(mark.id))
  const focus = activeMarks[0]
  const radius = isDense ? 4.5 : 6.5
  const dimmed = (id: string) => activeIds.size > 0 && !activeIds.has(id)

  // Benchmarks above configurations, and whatever is selected above everything
  const drawOrder = [...marks].sort(
    (a, b) =>
      Number(activeIds.has(a.id)) - Number(activeIds.has(b.id)) ||
      Number(a.isBenchmark) - Number(b.isBenchmark),
  )

  const findIds = (e: React.PointerEvent<SVGSVGElement>, hitRadius: number): string[] => {
    const rect = e.currentTarget.getBoundingClientRect()
    return findPointsNear(marks, e.clientX - rect.left, e.clientY - rect.top, hitRadius)
  }

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.pointerType !== 'mouse') return
    const ids = findIds(e, MOUSE_RADIUS)
    if (ids.join() === (active?.ids ?? []).join()) return
    onActiveChange(ids.length > 0 ? { ids, pinned: false } : null)
  }

  // A scroll that starts on the chart ends in pointercancel, so only real taps get here
  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === 'mouse') return
    const ids = findIds(e, TOUCH_RADIUS)
    onActiveChange(ids.length > 0 ? { ids, pinned: true } : null)
  }

  const handlePointerLeave = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === 'mouse') onActiveChange(null)
  }

  const axisTitle = (metric: ReturnMetric | RiskMetric) =>
    t('rr_axis').replace('{metric}', t(`rr_${metric}`))

  return (
    <div className="relative" style={{ width, height }}>
      <svg
        width={width}
        height={height}
        role="img"
        aria-label={`${t('rr_title')}: ${axisTitle(returnMetric)}, ${axisTitle(riskMetric)}`}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerLeave}
      >
        <g fontSize={11} fill="#64748B">
          {yAxis.ticks.map((tick) => (
            <g key={tick}>
              <line
                x1={plot.left}
                x2={plot.right}
                y1={toY(tick)}
                y2={toY(tick)}
                stroke={tick === 0 ? '#94A3B8' : '#E2E8F0'}
                strokeDasharray={tick === 0 ? undefined : '3 3'}
              />
              <text x={plot.left - 6} y={toY(tick) + 4} textAnchor="end" data-testid="rr-y-tick">
                {tick}%
              </text>
            </g>
          ))}
          {xAxis.ticks.map((tick) => (
            <g key={tick}>
              <line
                x1={toX(tick)}
                x2={toX(tick)}
                y1={plot.top}
                y2={plot.bottom}
                stroke="#E2E8F0"
                strokeDasharray="3 3"
              />
              <text x={toX(tick)} y={plot.bottom + 16} textAnchor="middle" data-testid="rr-x-tick">
                {tick}%
              </text>
            </g>
          ))}
          <text x={0} y={12} fontWeight={500} data-testid="rr-y-title">
            {axisTitle(returnMetric)}
          </text>
          <text
            x={(plot.left + plot.right) / 2}
            y={height - 6}
            textAnchor="middle"
            fontWeight={500}
            data-testid="rr-x-title"
          >
            {axisTitle(riskMetric)}
          </text>
        </g>

        {line && lineLabelBox && (
          <g data-testid="rr-unit-line">
            <line {...line} stroke="#94A3B8" strokeWidth={1.25} strokeDasharray="5 4" />
            <text x={lineLabelBox.left} y={lineLabelBox.bottom - 3} fontSize={11} fill="#64748B">
              {lineLabel}
            </text>
          </g>
        )}

        {focus && (
          <path
            d={`M${plot.left} ${focus.y}H${focus.x}V${plot.bottom}`}
            fill="none"
            stroke="#94A3B8"
            strokeDasharray="2 3"
          />
        )}

        {drawOrder.map((mark) => (
          <g
            key={mark.id}
            data-testid={mark.isBenchmark ? 'rr-benchmark' : 'rr-config'}
            opacity={dimmed(mark.id) ? 0.25 : 1}
          >
            <PointMark
              x={mark.x}
              y={mark.y}
              radius={
                activeIds.has(mark.id)
                  ? radius + 2
                  : mark.isBenchmark
                    ? Math.max(radius, 6)
                    : radius
              }
              color={mark.color}
              isBenchmark={mark.isBenchmark}
              fillOpacity={isDense && !mark.isBenchmark ? 0.8 : 1}
            />
          </g>
        ))}

        {labels.map(({ id, text, box }) => (
          <text
            key={id}
            x={box.left}
            y={box.bottom - 3}
            fontSize={11}
            fontWeight={500}
            fill="#334155"
            stroke="#FFFFFF"
            strokeWidth={3}
            paintOrder="stroke"
            opacity={dimmed(id) ? 0.35 : 1}
          >
            {text}
          </text>
        ))}
      </svg>

      {focus && !active?.pinned && (
        <div
          data-testid="rr-tooltip"
          className="absolute z-20 pointer-events-none bg-white/95 backdrop-blur-md px-3.5 py-2.5 border border-slate-200/90 shadow-elevated rounded-xl"
          style={{
            width: TOOLTIP_WIDTH,
            left:
              focus.x + 16 + TOOLTIP_WIDTH <= width
                ? focus.x + 16
                : Math.max(0, focus.x - 16 - TOOLTIP_WIDTH),
            ...(focus.y < height / 2 ? { top: focus.y } : { bottom: height - focus.y }),
          }}
        >
          <RiskReturnReadout
            points={activeMarks}
            returnMetric={returnMetric}
            riskMetric={riskMetric}
          />
        </div>
      )}
    </div>
  )
}
