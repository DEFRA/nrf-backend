// Runs the fake SSCL against the local sscl-sftp container: the fake-sscl
// compose service. Local use only.
import { createFakeSsclServer } from '../src/test-utils/fake-sscl-server.js'
import { createFakeSsclService } from '../src/test-utils/fake-sscl-service.js'
import { fakeSsclSettingsFrom } from '../src/test-utils/fake-sscl-settings.js'
import { startFakeSsclLoops } from '../src/test-utils/fake-sscl-loops.js'

const service = createFakeSsclService(fakeSsclSettingsFrom(process.env))
await createFakeSsclServer({ service, port: 3020 }).start()
startFakeSsclLoops({ service })
