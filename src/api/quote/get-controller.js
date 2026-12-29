import Boom from '@hapi/boom'
import { dbGetQuote } from '../../services/db/quotes/get-quote.js'
import { statusCodes } from '../../common/constants/status-codes.js'
import { referenceParamSchema } from './validation/reference-param-schema.js'
import { toQuoteResponse } from './helpers/to-quote-response.js'

/**
 * @openapi
 * /quotes/{reference}:
 *   get:
 *     tags:
 *       - Quote
 *     summary: Get a quote
 *     description: >
 *       Returns the quote identified by the reference. This does not check or
 *       consume an access token; use POST /quotes/{reference}/redeem-token to
 *       redeem a magic link token.
 *
 *       The EDPs come in one place. A quote with no commitment certificate has
 *       them in edps and a null commitmentCertificate. A quote with one has
 *       them only in commitmentCertificate.edps, each with the levy it
 *       committed to, the name saved with it and the earlier calculations;
 *       commitmentCertificate also gives createdAt, templateVersion, expiresOn
 *       and organisationName. Each EDP's impact and catchments are then listed
 *       in edpImpacts, null until the impact assessment arrives.
 *     parameters:
 *       - in: path
 *         name: reference
 *         required: true
 *         schema:
 *           type: string
 *           pattern: ^NRL-\d{6}$
 *         example: NRL-000001
 *     responses:
 *       200:
 *         description: The quote
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *       400:
 *         description: Reference format is invalid
 *       404:
 *         description: No quote exists for the reference
 */
export const getController = {
  options: {
    validate: {
      params: referenceParamSchema
    }
  },
  async handler(request, h) {
    const { reference } = request.params
    const quote = await dbGetQuote({ db: request.pg, reference })

    if (!quote) {
      throw Boom.notFound(`No quote found with reference ${reference}`)
    }

    return h.response(toQuoteResponse(quote)).code(statusCodes.ok)
  }
}
