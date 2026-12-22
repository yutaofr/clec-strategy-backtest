export interface CleanAxisConfig {
  step: number
  minBound: number
  maxBound: number
  ticks: number[]
}

const MAX_STEP_DECIMALS = 12

/** Fewest decimals that represent the tick step exactly, ignoring floating-point noise. */
export const getStepDecimalPlaces = (step: number): number => {
  for (let places = 0; places < MAX_STEP_DECIMALS; places++) {
    if (Math.abs(step - Number(step.toFixed(places))) <= Math.abs(step) * 1e-9) return places
  }
  return MAX_STEP_DECIMALS
}

export const formatUnitNavTick = (val: number, step: number): string =>
  val === 0 ? '0' : val.toFixed(getStepDecimalPlaces(step))

export const getCleanAxisConfig = (
  minVal: number,
  maxVal: number,
  targetTicks = 6,
): CleanAxisConfig => {
  const range = Math.max(0.1, maxVal - minVal)
  const rawMin = minVal >= 0 ? Math.max(0, minVal - range * 0.05) : minVal - range * 0.05
  const rawMax = maxVal + range * 0.05

  const finalMin = rawMin < maxVal * 0.1 && rawMin >= 0 ? 0 : rawMin

  const actualRange = rawMax - finalMin
  const roughStep = actualRange / targetTicks
  const magnitude = Math.pow(10, Math.floor(Math.log10(roughStep)) || 0)
  const normalizedStep = roughStep / magnitude

  let cleanStep = magnitude
  if (normalizedStep > 7) cleanStep = 10 * magnitude
  else if (normalizedStep > 3.5) cleanStep = 5 * magnitude
  else if (normalizedStep > 2.25) cleanStep = 2.5 * magnitude
  else if (normalizedStep > 1.4) cleanStep = 2 * magnitude

  const minSafeStep = Math.max(1e-12, Math.abs(rawMax) * 1e-14)
  if (cleanStep < minSafeStep) cleanStep = minSafeStep

  const cleanMin = Math.floor(finalMin / cleanStep) * cleanStep
  const cleanMax = Math.ceil(rawMax / cleanStep) * cleanStep

  const stepDecimals = getStepDecimalPlaces(cleanStep)
  const ticks: number[] = []
  let curr = cleanMin
  let safetyCounter = 0
  while (curr <= cleanMax + cleanStep / 10 && safetyCounter < 50) {
    ticks.push(Number(curr.toFixed(Math.max(stepDecimals, curr < 1 ? 4 : 2))))
    curr += cleanStep
    safetyCounter++
  }
  return { step: cleanStep, minBound: cleanMin, maxBound: cleanMax, ticks }
}
