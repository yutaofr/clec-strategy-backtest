// Fails when the live site lacks reference prices for the latest close, so that GitHub sends an email.
// Usage: node scripts/checkLadder.mjs [address]
const url = process.argv[2] ?? 'https://clecbt.dpdns.org/api/ladder.json'
const ATTEMPTS = 3
const WAIT_MS = 6 * 60_000 // Each request also makes the server try its sources again

const findProblems = async () => {
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) })
  if (!response.ok) return [`The site answered ${response.status}`]
  const { ladder } = await response.json()
  if (!ladder) return ['The Nasdaq-100 close is missing']
  return Object.entries(ladder.markets).flatMap(([market, { fresh, funds }]) => {
    if (!fresh) return [`${market}: the latest close is missing`]
    const missing = funds.filter((fund) => fund.prices.length === 0).map((fund) => fund.code)
    return missing.length > 0 ? [`${market}: no confirmed close for ${missing.join(', ')}`] : []
  })
}

let problems = []
for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
  problems = await findProblems().catch((error) => [String(error)])
  if (problems.length === 0) break
  console.log(`Attempt ${attempt}:\n${problems.join('\n')}`)
  if (attempt < ATTEMPTS) await new Promise((resolve) => setTimeout(resolve, WAIT_MS))
}

if (problems.length > 0) {
  console.error('Reference prices are hidden on the site.')
  process.exit(1)
}
console.log('Every market shows prices for its latest close.')
