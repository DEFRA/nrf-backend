// Writes throwaway keys for the local SSCL stand-ins into the folder given as
// the only argument. Run by the sscl-keys compose service.
import { writeLocalSsclKeys } from '../src/test-utils/local-sscl-keys.js'

const [, , dir] = process.argv
if (!dir) {
  throw new Error('Usage: node local/generate-sscl-keys.js <keys folder>')
}

const generated = await writeLocalSsclKeys({ dir })
console.log(
  generated
    ? `Generated local SSCL keys in ${dir}. If the stack was already running, take it down and up again`
    : `Local SSCL keys already in ${dir}`
)
