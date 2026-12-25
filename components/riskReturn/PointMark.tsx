import React from 'react'

interface PointMarkProps {
  x: number
  y: number
  radius: number
  color: string
  isBenchmark: boolean
  fillOpacity?: number
}

/** SVG mark of one configuration: a circle, or a diamond for a benchmark. */
export const PointMark: React.FC<PointMarkProps> = ({
  x,
  y,
  radius,
  color,
  isBenchmark,
  fillOpacity = 1,
}) => {
  const style = { fill: color, fillOpacity, stroke: '#FFFFFF', strokeWidth: 1.5 }
  if (!isBenchmark) return <circle cx={x} cy={y} r={radius} {...style} />
  const tip = radius * 1.35
  return <path d={`M${x} ${y - tip}L${x + tip} ${y}L${x} ${y + tip}L${x - tip} ${y}Z`} {...style} />
}

export const PointSwatch: React.FC<{ color: string; isBenchmark: boolean }> = (props) => (
  <svg width={14} height={14} aria-hidden="true" className="flex-shrink-0">
    <PointMark x={7} y={7} radius={5} {...props} />
  </svg>
)
