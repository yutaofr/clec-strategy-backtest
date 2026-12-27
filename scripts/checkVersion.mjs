// Fails when a pull request changes the website without raising the version in package.json.
// Usage: node scripts/checkVersion.mjs <base commit>
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

// Changes to these alone do not reach visitors
const NOT_THE_WEBSITE = [
  /^\.github\//,
  /^docs\//,
  /^e2e\//,
  /^scripts\//,
  /(^|\/)__tests__\//,
  /\.test\.tsx?$/,
  /\.md$/,
  /^docker-compose[^/]*\.yml$/,
  /^Dockerfile/,
  /^(playwright|vitest)\.config\.ts$/,
  /^\.(gitignore|prettierignore|prettierrc|eslintrc)[^/]*$/,
]

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' })
const toNumbers = (version) => version.split('.').map(Number)
const isHigher = (next, previous) => {
  const [a, b] = [toNumbers(next), toNumbers(previous)]
  const index = a.findIndex((part, i) => part !== b[i])
  return index !== -1 && a[index] > b[index]
}

const base = process.argv[2]
if (!base) throw new Error('Usage: node scripts/checkVersion.mjs <base commit>')

// Compared with the tip of the base branch, so two pull requests cannot share a version
const changed = git('diff', '--name-only', `${base}...HEAD`).split('\n').filter(Boolean)
const website = changed.filter((file) => !NOT_THE_WEBSITE.some((pattern) => pattern.test(file)))
const previous = JSON.parse(git('show', `${base}:package.json`)).version
const next = JSON.parse(readFileSync('package.json', 'utf8')).version

if (website.length === 0) {
  console.log('The website does not change, so the version can stay.')
} else if (isHigher(next, previous)) {
  console.log(`Version raised from ${previous} to ${next}.`)
} else {
  console.error(
    `The website changes, but package.json says ${next} and the base branch ${previous}.\n` +
      `Raise the version and describe it in services/releaseNotes.ts. Changed:\n` +
      website.map((file) => `  ${file}`).join('\n'),
  )
  process.exit(1)
}
