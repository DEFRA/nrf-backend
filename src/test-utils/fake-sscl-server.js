import Hapi from '@hapi/hapi'
import Joi from 'joi'

import { createLogger } from '../common/helpers/logging/logger.js'
import { statusCodes } from '../common/constants/status-codes.js'
import { fakeSsclFaults } from './fake-sscl-service.js'

const logger = createLogger()

const faultPath = '/fault'

/**
 * @typedef {import('./fake-sscl-service.js').FakeSsclService} FakeSsclService
 */

/**
 * @param {FakeSsclService} service
 */
const currentFault = (service) => ({ fault: service.fault() ?? null })

/**
 * The fake SSCL's HTTP API, for tests and people:
 * - GET /received: what NRF has pushed, with each file's problems
 * - GET /fault: the fault in force, if any
 * - PUT /fault?fault=<name>: sets a fault; no fault param clears it
 * - DELETE /pull-folder: removes every file waiting for NRF, such as a faulty
 *   reply NRF will never take
 * @param {{ service: FakeSsclService, port?: number }} params
 */
export function createFakeSsclServer({ service, port }) {
  const server = Hapi.server({ port })
  server.route([
    {
      method: 'GET',
      path: '/received',
      handler(_request, h) {
        return h.response(service.records())
      }
    },
    {
      method: 'GET',
      path: faultPath,
      handler(_request, h) {
        return h.response(currentFault(service))
      }
    },
    {
      method: 'PUT',
      path: faultPath,
      options: {
        validate: {
          query: Joi.object({
            fault: Joi.string()
              .allow('')
              .valid(...fakeSsclFaults)
          }),
          failAction: (_request, h) =>
            h
              .response({ faults: [...fakeSsclFaults] })
              .code(statusCodes.badRequest)
              .takeover()
        }
      },
      handler(request, h) {
        service.setFault(request.query.fault || undefined)
        const fault = currentFault(service)
        logger.info(
          { fakeSscl: fault },
          `Fake SSCL fault set: ${fault.fault ?? 'none'}`
        )
        return h.response(fault)
      }
    },
    {
      method: 'DELETE',
      path: '/pull-folder',
      async handler(_request, h) {
        try {
          const removed = await service.clearPullFolder()
          logger.info(
            { fakeSscl: { removed } },
            `Fake SSCL cleared the pull folder, removing ${removed.length}: ` +
              (removed.map((name) => JSON.stringify(name)).join(', ') || 'none')
          )
          return h.response({ removed })
        } catch (error) {
          logger.error(error, 'Fake SSCL could not clear the pull folder')
          throw error
        }
      }
    }
  ])
  return server
}
