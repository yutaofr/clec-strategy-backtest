export interface PixelPoint {
  id: string
  x: number
  y: number
}

export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

export interface PlacedLabel {
  id: string
  text: string
  box: Box
}

/** Points closer than this on screen cannot be told apart by pointing. */
export const OVERLAP_DISTANCE = 6

const LABEL_HEIGHT = 14
const MARK_RADIUS = 8
const WIDE_CHAR_WIDTH = 11.5
const CAPITAL_WIDTH = 8.5
const NARROW_CHAR_WIDTH = 6

const distance = (a: { x: number; y: number }, b: { x: number; y: number }): number =>
  Math.hypot(a.x - b.x, a.y - b.y)

/** Ids of the point nearest to (x, y) within `radius` and of all points overlapping it. */
export const findPointsNear = (
  points: PixelPoint[],
  x: number,
  y: number,
  radius: number,
): string[] => {
  let nearest: PixelPoint | null = null
  let nearestDistance = radius
  for (const point of points) {
    const d = distance(point, { x, y })
    if (d <= nearestDistance) {
      nearest = point
      nearestDistance = d
    }
  }
  if (!nearest) return []
  const center = nearest
  return points.filter((p) => distance(p, center) <= OVERLAP_DISTANCE).map((p) => p.id)
}

/** Groups of two or more points that overlap, each at the position of its first point. */
export const findOverlaps = (points: PixelPoint[]): { x: number; y: number; ids: string[] }[] => {
  const seen = new Set<string>()
  const groups: { x: number; y: number; ids: string[] }[] = []
  for (const point of points) {
    if (seen.has(point.id)) continue
    const ids = points
      .filter((p) => !seen.has(p.id) && distance(p, point) <= OVERLAP_DISTANCE)
      .map((p) => p.id)
    ids.forEach((id) => seen.add(id))
    if (ids.length > 1) groups.push({ x: point.x, y: point.y, ids })
  }
  return groups
}

const estimateCharWidth = (char: string): number => {
  if (char.charCodeAt(0) > 0x2e80) return WIDE_CHAR_WIDTH
  return /[A-Z0-9×]/.test(char) ? CAPITAL_WIDTH : NARROW_CHAR_WIDTH
}

/** Generous width estimate for 11px chart text, so that placement needs no DOM measuring. */
export const estimateTextWidth = (text: string): number =>
  Array.from(text).reduce((width, char) => width + estimateCharWidth(char), 0)

const overlaps = (a: Box, b: Box): boolean =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

const isInside = (box: Box, bounds: Box): boolean =>
  box.left >= bounds.left &&
  box.right <= bounds.right &&
  box.top >= bounds.top &&
  box.bottom <= bounds.bottom

/**
 * Puts each label next to its point, earlier labels first. A label that would cover a point,
 * another label or `occupied` space in every position is left out.
 */
export const placeLabels = (
  labels: (PixelPoint & { text: string })[],
  points: PixelPoint[],
  bounds: Box,
  occupied: Box[] = [],
): PlacedLabel[] => {
  const taken: Box[] = [
    ...occupied,
    ...points.map(({ x, y }) => ({
      left: x - MARK_RADIUS,
      right: x + MARK_RADIUS,
      top: y - MARK_RADIUS,
      bottom: y + MARK_RADIUS,
    })),
  ]
  const placed: PlacedLabel[] = []

  for (const { id, text, x, y } of labels) {
    const width = estimateTextWidth(text)
    const gap = MARK_RADIUS + 3
    const near = MARK_RADIUS
    const corners: [number, number][] = [
      [x + gap, y - LABEL_HEIGHT / 2],
      [x + near, y - near - LABEL_HEIGHT],
      [x + near, y + near],
      [x - gap - width, y - LABEL_HEIGHT / 2],
      [x - near - width, y - near - LABEL_HEIGHT],
      [x - near - width, y + near],
      [x - width / 2, y - gap - LABEL_HEIGHT],
      [x - width / 2, y + gap],
    ]
    const box = corners
      .map(([left, top]) => ({ left, top, right: left + width, bottom: top + LABEL_HEIGHT }))
      .find(
        (candidate) => isInside(candidate, bounds) && !taken.some((b) => overlaps(candidate, b)),
      )
    if (box) {
      taken.push(box)
      placed.push({ id, text, box })
    }
  }

  return placed
}
