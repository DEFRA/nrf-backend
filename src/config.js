import convict from 'convict'
import convictFormatWithValidator from 'convict-format-with-validator'

convict.addFormats(convictFormatWithValidator)

// Rejects 0/negative/fractional values and coerces env strings to a number.
// Used for poller sizing where a 0 would silently disable the job (e.g.
// `LIMIT 0` or `created_at > now()` selecting no rows) rather than failing loud.
const convictFormatPositiveIntegerName = 'positive-integer'
convict.addFormat({
  name: convictFormatPositiveIntegerName,
  coerce: (val) => Number(val),
  validate: (val) => {
    if (!Number.isInteger(val) || val < 1) {
      throw new Error('must be a positive integer (>= 1)')
    }
  }
})

const isProduction = process.env.NODE_ENV === 'production'
const isTest = process.env.NODE_ENV === 'test'
const isDevelopment = process.env.NODE_ENV === 'development'
const postgresPortDefault = 5432
const postgresPortTest = 5433
const localStack = 'http://localhost:4566'
const bytesPerMb = 1024 * 1024
const zipSafetyDefaultMaxMb = 20
const zipSafetyDefaultMaxBytes = zipSafetyDefaultMaxMb * bytesPerMb

// The team's shared test mailbox, already on the Notify guest list, so outside
// production the operations team inbox never receives an email
const nonProductionOperationsEmailAddress = 'nrfjourneytests@gmail.com'

const sftpPortDefault = 22
const sftpTimeoutDefaultMs = 30000
const ssclMaxFileDefaultMb = 20
const ssclMaxFilesPerRunDefault = 50

/**
 * Convict `format` validator that fails closed at startup when a secret
 * is unset in production. Allows empty values in dev/test so local stacks
 * without auth wired still boot.
 */
const requireInProduction = (envName) => (val) => {
  if (isProduction && !val) {
    throw new Error(`${envName} is required in production`)
  }
}

const config = convict({
  serviceVersion: {
    doc: 'The service version, this variable is injected into your docker container in CDP environments',
    format: String,
    nullable: true,
    default: null,
    env: 'SERVICE_VERSION'
  },
  host: {
    doc: 'The IP address to bind',
    format: 'ipaddress',
    default: '0.0.0.0',
    env: 'HOST'
  },
  port: {
    doc: 'The port to bind',
    format: 'port',
    default: 3001,
    env: 'PORT'
  },
  serviceName: {
    doc: 'Api Service Name',
    format: String,
    default: 'nrf-backend'
  },
  frontEndBaseUrl: {
    doc: 'Base URL for the front end application',
    format: String,
    default: 'http://localhost:3000',
    env: 'FRONTEND_BASE_URL'
  },
  cdpEnvironment: {
    doc: 'The CDP environment the app is running in. With the addition of "local" for local development',
    format: [
      'local',
      'infra-dev',
      'management',
      'dev',
      'test',
      'perf-test',
      'ext-test',
      'prod'
    ],
    default: isTest ? 'local' : null,
    nullable: true,
    env: 'ENVIRONMENT'
  },
  log: {
    isEnabled: {
      doc: 'Is logging enabled',
      format: Boolean,
      default: !isTest,
      env: 'LOG_ENABLED'
    },
    level: {
      doc: 'Logging level',
      format: ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'],
      default: 'info',
      env: 'LOG_LEVEL'
    },
    format: {
      doc: 'Format to output logs in',
      format: ['ecs', 'pino-pretty'],
      default: isProduction ? 'ecs' : 'pino-pretty',
      env: 'LOG_FORMAT'
    },
    redact: {
      doc: 'Log paths to redact',
      format: Array,
      default: isProduction
        ? ['req.headers.authorization', 'req.headers.cookie', 'res.headers']
        : ['req', 'res', 'responseTime']
    }
  },
  httpProxy: {
    doc: 'HTTP Proxy URL',
    format: String,
    nullable: true,
    default: null,
    env: 'HTTP_PROXY'
  },
  isMetricsEnabled: {
    doc: 'Enable metrics reporting',
    format: Boolean,
    default: isProduction,
    env: 'ENABLE_METRICS'
  },
  tracing: {
    header: {
      doc: 'CDP tracing header name',
      format: String,
      default: 'x-cdp-request-id',
      env: 'TRACING_HEADER'
    }
  },
  apiKey: {
    doc: 'Shared service-to-service API key required on the x-api-key header for all non-public routes',
    format: requireInProduction('BACKEND_API_KEY'),
    default: '',
    sensitive: true,
    env: 'BACKEND_API_KEY'
  },
  impactAssessorApiKey: {
    doc: 'API key sent to the impact-assessor service on outbound calls (x-api-key header)',
    format: requireInProduction('IMPACT_ASSESSOR_API_KEY'),
    default: '',
    sensitive: true,
    env: 'IMPACT_ASSESSOR_API_KEY'
  },
  notify: {
    apiKey: {
      doc: 'API key for Notify',
      format: String,
      default: '',
      sensitive: true,
      env: 'NOTIFY_API_KEY'
    },
    templateIds: {
      quote: {
        doc: 'Notify template ID for the quote email. The template only passes through the subject and Markdown content the backend builds, so the copy changes with a backend deploy and never in the Notify console',
        format: String,
        default: 'f7ebb3da-bfb0-40c9-b23d-b77c031117bf',
        env: 'NOTIFY_TEMPLATE_ID_QUOTE'
      },
      retrieveQuote: {
        doc: 'Notify template ID for the retrieve your quote email containing the magic link. The template only passes through the subject and Markdown content the backend builds, so the copy changes with a backend deploy and never in the Notify console',
        format: String,
        default: '4dbda9d8-cec0-456b-b8c3-6c4c170d94c9',
        env: 'NOTIFY_TEMPLATE_ID_RETRIEVE_QUOTE'
      },
      commitmentCertificate: {
        doc: 'Notify template ID for the request to use confirmation email containing the link to the commitment certificate. The template only passes through the subject and Markdown content the backend builds, so the copy changes with a backend deploy and never in the Notify console',
        format: String,
        default: 'f7f18746-a507-429f-9647-f0106aa2610d',
        env: 'NOTIFY_TEMPLATE_ID_COMMITMENT_CERTIFICATE'
      }
    },
    naturalEnglandOperationsEmailAddress: {
      doc: 'Where the email telling the Natural England operations team about each new commitment certificate goes. Outside production it defaults to the team test mailbox, so the operations team inbox only ever receives production emails',
      format: (val) => {
        // Every CDP environment runs with NODE_ENV=production, so only the
        // CDP environment tells prod apart. Formats are checked by
        // config.validate(), once config exists
        if (
          config.get('cdpEnvironment') === 'prod' &&
          (!val || val === nonProductionOperationsEmailAddress)
        ) {
          throw new Error(
            'NOTIFY_NATURAL_ENGLAND_OPERATIONS_EMAIL_ADDRESS is required in the prod environment'
          )
        }
      },
      default: nonProductionOperationsEmailAddress,
      env: 'NOTIFY_NATURAL_ENGLAND_OPERATIONS_EMAIL_ADDRESS'
    },
    send: {
      attempts: {
        doc: 'Number of attempts for a single Notify API call before giving up',
        format: Number,
        default: 3,
        env: 'NOTIFY_SEND_ATTEMPTS'
      },
      retryIntervalMs: {
        doc: 'Delay between Notify API call retries in milliseconds',
        format: Number,
        default: isTest ? 0 : 10000,
        env: 'NOTIFY_SEND_RETRY_INTERVAL_MS'
      }
    },
    statusPageBaseUrl: {
      doc: 'Base URL for the GOV.UK Notify status dashboard, used to build deep links to a notification',
      format: String,
      default: 'https://www.notifications.service.gov.uk',
      env: 'NOTIFY_STATUS_PAGE_BASE_URL'
    },
    retrySendingEmails: {
      enabled: {
        doc: 'Enable the combined Notify status-poll and failed-email retry job',
        format: Boolean,
        default: false,
        env: 'NOTIFY_SEND_RETRY_ENABLED'
      },
      schedule: {
        doc: 'node-cron schedule expression for the combined Notify status-poll and email-retry job',
        format: String,
        default: '*/5 * * * *',
        env: 'NOTIFY_EMAIL_DELIVERY_SCHEDULE'
      },
      batchSize: {
        doc: 'Maximum number of notifications to process per run',
        format: convictFormatPositiveIntegerName,
        default: 50,
        env: 'NOTIFY_EMAIL_DELIVERY_BATCH_SIZE'
      },
      maxAgeDays: {
        doc: 'Ignore notifications older than this many days',
        format: convictFormatPositiveIntegerName,
        default: 14,
        env: 'NOTIFY_EMAIL_DELIVERY_MAX_AGE_DAYS'
      },
      maxRetryAttempts: {
        doc: 'Retry attempts allowed per quote email before giving up',
        format: convictFormatPositiveIntegerName,
        default: 4,
        env: 'NOTIFY_EMAIL_DELIVERY_MAX_RETRY_ATTEMPTS'
      }
    }
  },
  cdpUploader: {
    url: {
      doc: 'Endpoint for the CDP Uploader service. Auto-derived from ENVIRONMENT if not set.',
      format: String,
      default: null,
      nullable: true,
      env: 'CDP_UPLOADER_URL'
    },
    bucket: {
      doc: 'S3 bucket for file uploads',
      format: String,
      default: 'boundaries',
      env: 'CDP_UPLOADER_BUCKET'
    },
    s3Path: {
      doc: 'Path prefix within the S3 bucket for uploads',
      format: String,
      default: '',
      env: 'CDP_UPLOADER_S3_PATH'
    }
  },
  zipSafety: {
    maxEntries: {
      doc: 'Maximum number of files allowed inside an uploaded zip',
      format: Number,
      default: 10,
      env: 'ZIP_SAFETY_MAX_ENTRIES'
    },
    maxTotalBytes: {
      doc: 'Maximum total uncompressed size in bytes for an uploaded zip',
      format: Number,
      default: zipSafetyDefaultMaxBytes,
      env: 'ZIP_SAFETY_MAX_TOTAL_BYTES'
    },
    maxEntryBytes: {
      doc: 'Maximum uncompressed size in bytes for any single entry inside an uploaded zip',
      format: Number,
      default: zipSafetyDefaultMaxBytes,
      env: 'ZIP_SAFETY_MAX_ENTRY_BYTES'
    },
    maxCompressionRatio: {
      doc: 'Maximum allowed uncompressed:compressed size ratio for any single zip entry',
      format: Number,
      default: 400,
      env: 'ZIP_SAFETY_MAX_COMPRESSION_RATIO'
    }
  },
  impactAssessor: {
    url: {
      doc: 'Endpoint for the nrf-impact-assessor service. Auto-derived from ENVIRONMENT if not set.',
      format: String,
      default: 'http://localhost:8085',
      nullable: true,
      env: 'IMPACT_ASSESSOR_URL'
    }
  },
  s3: {
    endpoint: {
      doc: 'S3 endpoint URL (for localstack in development)',
      format: String,
      nullable: true,
      default: isDevelopment ? localStack : null,
      env: 'S3_ENDPOINT'
    },
    forcePathStyle: {
      doc: 'Use path-style addressing for S3 (required for localstack)',
      format: Boolean,
      default: isDevelopment,
      env: 'S3_FORCE_PATH_STYLE'
    }
  },
  postgres: {
    host: {
      doc: 'host for postgres',
      format: String,
      default: 'localhost',
      env: 'DB_HOST'
    },
    port: {
      doc: 'port for postgres',
      format: Number,
      default: isTest ? postgresPortTest : postgresPortDefault,
      env: 'DB_PORT'
    },
    database: {
      doc: 'database for postgres',
      format: String,
      default: 'nrf_backend',
      env: 'DB_DATABASE'
    },
    user: {
      doc: 'user for postgres',
      format: String,
      default: 'postgres',
      env: 'DB_USER'
    },
    ssl: {
      doc: 'connect using SSL',
      format: Boolean,
      default: isProduction,
      env: 'DB_SSL'
    },
    useIAM: {
      doc: 'enable iam authentication for postgres',
      format: Boolean,
      default: isProduction,
      env: 'DB_IAM_AUTHENTICATION'
    },
    localPassword: {
      doc: 'password for local development. used when iamAuthentication is not enabled',
      format: String,
      default: 'password',
      env: 'DB_LOCAL_PASSWORD'
    },
    region: {
      doc: 'AWS region',
      format: String,
      default: 'eu-west-2',
      env: 'AWS_REGION'
    }
  },
  aws: {
    region: {
      doc: 'AWS region',
      format: String,
      default: 'eu-west-2',
      env: 'AWS_REGION'
    }
  },
  audit: {
    isEnabled: {
      doc: 'Enable audit logging',
      format: Boolean,
      default: !isTest,
      env: 'AUDIT_ENABLED'
    }
  },
  sscl: {
    testEnabled: {
      doc: 'Enable the POST /sftp/test-file route that pushes and pulls SSCL test files. Needs the SSCL SFTP and PGP settings below, which are checked at startup. The route removes every file it pulls from the pull folder, so never point it at a folder holding real SSCL replies. In prod, switch it off before live invoices are sent',
      format: Boolean,
      default: false,
      env: 'SSCL_SFTP_TEST_ENABLED'
    },
    maxFileBytes: {
      doc: 'Largest SSCL file we pull, and the most it may decompress to. Larger files are left in the pull folder',
      format: 'nat',
      default: ssclMaxFileDefaultMb * bytesPerMb,
      env: 'SSCL_MAX_FILE_BYTES'
    },
    maxFilesPerRun: {
      doc: 'Most SSCL files pulled in one go. The rest are left for the next pull',
      format: 'nat',
      default: ssclMaxFilesPerRunDefault,
      env: 'SSCL_MAX_FILES_PER_RUN'
    },
    sftp: {
      host: {
        doc: 'MOVEit SFTP host',
        format: String,
        default: '',
        env: 'SSCL_SFTP_HOST'
      },
      port: {
        doc: 'MOVEit SFTP port',
        format: 'port',
        default: sftpPortDefault,
        env: 'SSCL_SFTP_PORT'
      },
      timeoutMs: {
        doc: 'Time limit for opening the connection, the SSH handshake and each SFTP operation. Uploads and downloads get this plus one second per 100 KB. An operation that times out closes the connection',
        format: 'nat',
        default: sftpTimeoutDefaultMs,
        env: 'SSCL_SFTP_TIMEOUT_MS'
      },
      hostKey: {
        doc: 'Pinned MOVEit host key: an OpenSSH public key line, an RFC 4716 block or a SHA256 fingerprint, then base64',
        format: String,
        default: '',
        env: 'SSCL_SFTP_HOST_KEY'
      },
      privateKey: {
        doc: 'Our SSH private key for MOVEit, base64',
        format: String,
        default: '',
        sensitive: true,
        env: 'SSCL_SFTP_PRIVATE_KEY'
      },
      publicKey: {
        doc: 'Our SSH public key, base64. Reference copy only, not used by the app',
        format: String,
        default: '',
        env: 'SSCL_SFTP_PUBLIC_KEY'
      },
      pushUser: {
        doc: 'MOVEit user for pushing files to SSCL',
        format: String,
        default: '',
        env: 'SSCL_SFTP_PUSH_USER'
      },
      pushFolder: {
        doc: 'MOVEit folder we push files to',
        format: String,
        default: '',
        env: 'SSCL_SFTP_PUSH_FOLDER'
      },
      pullUser: {
        doc: 'MOVEit user for pulling files from SSCL',
        format: String,
        default: '',
        env: 'SSCL_SFTP_PULL_USER'
      },
      pullFolder: {
        doc: 'MOVEit folder we pull files from',
        format: String,
        default: '',
        env: 'SSCL_SFTP_PULL_FOLDER'
      }
    },
    pgp: {
      nrfPrivateKey: {
        doc: 'Our PGP private key, ASCII-armoured then base64',
        format: String,
        default: '',
        sensitive: true,
        env: 'SSCL_PGP_NRF_PRIVATE_KEY'
      },
      nrfPassphrase: {
        doc: 'Passphrase for our PGP private key',
        format: String,
        default: '',
        sensitive: true,
        env: 'SSCL_PGP_NRF_PASSPHRASE'
      },
      nrfPublicKey: {
        doc: 'Our PGP public key, ASCII-armoured then base64',
        format: String,
        default: '',
        env: 'SSCL_PGP_NRF_PUBLIC_KEY'
      },
      ssclEncryptionPublicKey: {
        doc: 'SSCL PGP encryption public key that files we send are encrypted to, ASCII-armoured then base64',
        format: String,
        default: '',
        env: 'SSCL_PGP_SSCL_ENCRYPTION_PUBLIC_KEY'
      },
      ssclSigningPublicKey: {
        doc: 'SSCL PGP signing public key that files we receive must be signed by, ASCII-armoured then base64',
        format: String,
        default: '',
        env: 'SSCL_PGP_SSCL_SIGNING_PUBLIC_KEY'
      }
    }
  },
  sns: {
    endpoint: {
      doc: 'AWS SNS endpoint (from cdp-app-config defaults)',
      format: String,
      default: localStack,
      env: 'SNS_ENDPOINT'
    },
    topic: {
      nrfQuoteEstimateRequest: {
        arn: {
          doc: 'AWS SNS Topic ARN for quote estimate events',
          format: String,
          default:
            'arn:aws:sns:eu-west-2:000000000000:nrf-quote-estimate-request',
          env: 'SNS_TOPIC_ARN_QUOTE_ESTIMATE_REQUEST'
        }
      }
    }
  }
})

config.validate({ allowed: 'strict' })

export { config }
