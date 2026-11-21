// Writes throwaway keys for the local SSCL stand-ins (sscl-sftp and fake-sscl)
// into the folder given as the only argument. Run by the sscl-keys compose
// service: docker compose run --rm sscl-keys
import {
  chmod,
  chown,
  readdir,
  rename,
  rm,
  stat,
  writeFile
} from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'

import { generateLocalSsclKeys } from '../src/test-utils/local-sscl-keys.js'

// Written last, so its presence means an earlier run finished.
const doneFile = 'backend.env'
// Only in this layout: keys from the old generate-keys.sh are replaced.
const layoutFile = 'fake-sscl.env'
// sshd in sscl-sftp refuses a host private key not owned by root.
const rootOwnedFile = 'ssh_host_ed25519_key'

const dir = process.argv[2]
if (!dir) {
  throw new Error('Usage: node local/generate-sscl-keys.js <keys folder>')
}

if ([doneFile, layoutFile].every((name) => existsSync(path.join(dir, name)))) {
  console.log(`Local SSCL keys already in ${dir}`)
} else {
  // Clear anything left by a run that died part way.
  for (const name of await readdir(dir)) {
    await rm(path.join(dir, name), { recursive: true, force: true })
  }
  // This runs as root. Where the keys folder is a bind mount owned by the
  // developer (Linux, WSL), root-owned 0600 files would be unreadable to the
  // containers that run as the developer's user, so hand them over. Docker
  // Desktop and Podman on a Mac show the folder as root's, so nothing changes.
  const { uid, gid } = await stat(dir)
  /** @param {{ file: string, name: string }} params */
  const ownLikeFolder = async ({ file, name }) => {
    if (uid !== 0 && name !== rootOwnedFile) {
      await chown(file, uid, gid)
    }
  }
  const files = await generateLocalSsclKeys()
  const { [doneFile]: done, ...rest } = files
  for (const [name, content] of Object.entries(rest)) {
    const file = path.join(dir, name)
    await writeFile(file, content)
    // sscl-sftp reads the public keys as another user.
    await chmod(file, name.endsWith('.pub') ? 0o644 : 0o600)
    await ownLikeFolder({ file, name })
  }
  const tmp = path.join(dir, `${doneFile}.tmp`)
  await writeFile(tmp, done)
  await chmod(tmp, 0o600)
  await ownLikeFolder({ file: tmp, name: doneFile })
  await rename(tmp, path.join(dir, doneFile))
  console.log(`Generated local SSCL keys in ${dir}`)
}
