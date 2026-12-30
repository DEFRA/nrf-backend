import { execSync } from 'node:child_process'

import { ensureSftpTestKeys } from '../src/test-utils/sftp-test-keys.js'

const COMPOSE = 'docker compose -f compose.test.yml -p nrf-backend-test'

function isServiceRunning(service) {
  try {
    const result = execSync(`${COMPOSE} ps -q ${service}`, { stdio: 'pipe' })
    return result.toString().trim().length > 0
  } catch {
    return false
  }
}

// `run`, not `up`: `up` exits 0 even when the migrations fail
function runLiquibase() {
  execSync(`${COMPOSE} run --rm liquibase`, { stdio: 'inherit' })
}

// The postgis image installs its extension in public, so dropping the schema
// removes it too and the migrations need it back
function resetDatabase() {
  execSync(
    `${COMPOSE} exec -T postgres psql -U postgres -d nrf_backend -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public; CREATE EXTENSION postgis;"`,
    { stdio: 'inherit' }
  )
}

export default async function setup() {
  if (!isServiceRunning('postgres')) {
    execSync(`${COMPOSE} up -d postgres --wait`, { stdio: 'inherit' })
  }

  try {
    runLiquibase()
  } catch {
    resetDatabase()
    runLiquibase()
  }

  if (!isServiceRunning('localstack')) {
    execSync(`${COMPOSE} up -d localstack --wait`, { stdio: 'inherit' })
  }

  // Always brought up, so compose recreates a container started with older
  // settings in compose.test.yml
  execSync(`${COMPOSE} up -d cdp-uploader --wait`, { stdio: 'inherit' })

  // Always brought up, so compose recreates a container another checkout
  // started with its own keys. New keys need a recreate even then.
  const recreate = ensureSftpTestKeys() ? '--force-recreate ' : ''
  execSync(`${COMPOSE} up -d ${recreate}sscl-sftp --wait`, { stdio: 'inherit' })
}
