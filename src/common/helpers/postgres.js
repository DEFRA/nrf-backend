import Pool from 'pg-pool'
import { Signer } from '@aws-sdk/rds-signer'
import { fromNodeProviderChain } from '@aws-sdk/credential-providers'
import Joi from 'joi'

/**
 * A Postgres pool or client, as the query functions take it.
 *
 * @typedef {{ query: Function }} Db
 */

/**
 * A Postgres pool, for functions that check out a client to run a
 * transaction.
 *
 * @typedef {{ connect: Function }} Pool
 */

/**
 * How to reach Postgres, and whether to sign in with IAM or a local password.
 * @typedef {object} PostgresAuthOptions
 * @property {string} host
 * @property {number} port
 * @property {string} user
 * @property {string} region
 * @property {boolean} useIAM
 * @property {string|null} localPassword
 */

/**
 * Creates a function that takes a set of options and returns a function that provides a Postgres password.
 * If useIAM is set to true then it will attempt to get a token from the AWS RDS API.
 * If it's not set then it returns the value set in localPassword, allowing for local development.
 * @param {PostgresAuthOptions} options
 */
async function createPasswordProvider(options) {
  if (options.useIAM) {
    return async () => {
      const signer = new Signer({
        hostname: options.host,
        port: options.port,
        username: options.user,
        credentials: fromNodeProviderChain(),
        region: options.region
      })
      const token = await signer.getAuthToken()
      return token
    }
  }

  return () => options.localPassword
}

const TWELVE_MINUTES_IN_SECONDS = 720

/**
 * The plugin options for the pool.
 * @typedef {object} PostgresPluginOptions
 * @property {string} host
 * @property {number} port
 * @property {string} user
 * @property {string} database
 * @property {string} region
 * @property {boolean} useIAM
 * @property {string|null} localPassword
 * @property {boolean|null} ssl
 */

export const postgres = {
  plugin: {
    name: 'postgres',
    version: '0.0.0',
    /**
     *
     * @param { import('@hapi/hapi').Server } server
     * @param {PostgresPluginOptions} options
     */
    register: async function (server, options) {
      const { value, error } = optionsSchema.validate(options)
      if (error) {
        throw new Error(error)
      }
      const passwordProvider = await createPasswordProvider(value)

      const poolConfig = {
        user: value.user,
        password: passwordProvider,
        host: value.host,
        port: value.port,
        database: value.database,
        maxLifetimeSeconds: TWELVE_MINUTES_IN_SECONDS, // must be less than 15 minutes
        ssl: value.ssl,
        ...value.pool
      }

      const pool = new Pool(poolConfig)

      // Test the connection
      await pool.query('SELECT 1')

      server.decorate('server', 'pg', pool)
      server.decorate('request', 'pg', pool)

      server.events.on('stop', async () => {
        await pool.end()
      })
    }
  }
}

// Postgres identifiers, such as user and database names, are at most 63 bytes
const maxIdentifierLength = 63
const maxPasswordLength = 1024

const optionsSchema = Joi.object({
  user: Joi.string()
    .max(maxIdentifierLength)
    .required()
    .description('postgres username'),
  host: Joi.string()
    .hostname()
    .required()
    .description('hostname of the RDS instance'),
  port: Joi.number().required().description('port of the RDS instance'),
  database: Joi.string()
    .max(maxIdentifierLength)
    .required()
    .description('database to connect to'),
  useIAM: Joi.boolean()
    .required()
    .description('Authenticate with the database using IAM credentials'),
  localPassword: Joi.string()
    .max(maxPasswordLength)
    .min(0)
    .empty(true)
    .optional()
    .description('Static password used when useIAM is set to false'),

  region: Joi.string()
    .pattern(/^[a-z]{2}(-[a-z]+)+-\d$/)
    .when('useIAM', {
      is: true,
      then: Joi.required(),
      otherwise: Joi.optional()
    })
    .description('AWS region'),
  ssl: Joi.boolean().optional(),
  pool: Joi.object({
    connectionTimeoutMillis: Joi.number().optional(),
    idleTimeoutMillis: Joi.number().optional(),
    max: Joi.number().optional(),
    min: Joi.number().optional(),
    allowExitOnIdle: Joi.boolean().optional()
  })
    .optional()
    .unknown(true)
    .description('override postgres pool settings')
})
