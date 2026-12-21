import Boom from '@hapi/boom'
import { commitmentCertificateSchema } from '@defra/nrf-library'
import {
  dbCreateCommitmentCertificate,
  COMMITMENT_CERTIFICATE_CREATED,
  COMMITMENT_CERTIFICATE_NO_RESULTS
} from '../../services/db/quotes/create-commitment-certificate.js'
import { dbGetQuote } from '../../services/db/quotes/get-quote.js'
import { onCertificateCreated } from './helpers/on-certificate-created.js'
import { statusCodes } from '../../common/constants/status-codes.js'
import { referenceParamSchema } from './validation/reference-param-schema.js'

/**
 * @openapi
 * /quotes/{reference}/commitment-certificate:
 *   patch:
 *     tags:
 *       - Quote
 *     summary: Record that the commitment certificate has been created
 *     description: >
 *       Stamps the quote's commitment_certificate_created_at with the current
 *       time, and records the levy calculation the user accepted as a new row in
 *       the quote's calculation history (journey request_to_use), even if the
 *       amounts are unchanged. It also saves the address, developer name,
 *       amendment answers and planning type on the quote, the levy's units as
 *       its housing units, and the user who completed request to use (found by
 *       their Defra ID, so their email follows any change they make in Defra ID;
 *       otherwise claiming the user the quote journey created for that email),
 *       with their organisation and relationship if any. Everything is written
 *       together or not at all. This can happen once per quote: a repeat call is
 *       rejected with 409 and leaves the original timestamp unchanged. 404 and
 *       409 are distinct because the only caller is the frontend service, which
 *       sends the reference from the user's own session, so no end user can
 *       probe which references exist. A 500 is returned, and nothing is saved,
 *       when the new email of a known Defra ID user already belongs to a user
 *       with a different Defra ID. A new Defra ID that signs in with the email
 *       of a user with a different Defra ID takes over that user. When a known
 *       Defra ID user's new email belongs to a quote journey user with no Defra
 *       ID, that user is merged into theirs: its quotes move to the Defra ID
 *       user and it is deleted.
 *
 *       Once everything is saved, a create-commitment-certificate audit event
 *       is recorded with the whole saved quote, unless the quote was created
 *       with disableAnalyticsAudit. Then the request to use confirmation email is
 *       sent to the email address of the Defra ID account that completed
 *       request to use, with a link to the quote's commitment certificate, and
 *       its notification is recorded. That is the only account that can open
 *       the certificate. Its email address is the one Check your answers
 *       showed, and can differ from the one given in the quote journey.
 *       Nothing about the audit event or the email can fail the request,
 *       which cannot be repeated: a quote that cannot be read back, an audit
 *       event that cannot be sent, or an email that cannot be sent, is logged, and a failed send is recorded without an id. A
 *       send Notify refuses, such as one to an address its key cannot deliver
 *       to, is not retried, so it does not hold up the response. The
 *       quote stays committed either way.
 *     parameters:
 *       - in: path
 *         name: reference
 *         required: true
 *         schema:
 *           type: string
 *           pattern: ^NRL-\d{6}$
 *         example: NRL-000001
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - createCommitmentCertificate
 *               - levy
 *               - user
 *               - developerFullName
 *               - address
 *               - amendment
 *               - quote
 *             properties:
 *               createCommitmentCertificate:
 *                 type: boolean
 *                 enum: [true]
 *               levy:
 *                 type: object
 *                 description: The levy calculation returned by the impact assessor's recalculate endpoint. Its units are saved as the quote's housing units
 *                 required:
 *                   - calculationDate
 *                   - provisionalAmount
 *                   - inflationAdjustedAmount
 *                   - baseChargePerUnit
 *                   - calculatorVersion
 *                   - units
 *                   - originalBaseAmount
 *                   - originalBaseChargePerUnit
 *                 properties:
 *                   calculationDate:
 *                     type: string
 *                     format: date-time
 *                   provisionalAmount:
 *                     type: number
 *                   inflationAdjustedAmount:
 *                     type: number
 *                   baseChargePerUnit:
 *                     type: number
 *                   calculatorVersion:
 *                     type: integer
 *                   units:
 *                     type: integer
 *                   originalBaseAmount:
 *                     type: number
 *                   originalBaseChargePerUnit:
 *                     type: number
 *               user:
 *                 type: object
 *                 description: The signed-in user's Defra ID profile
 *                 required: [defraId, email]
 *                 properties:
 *                   defraId:
 *                     type: string
 *                     maxLength: 255
 *                   email:
 *                     type: string
 *                     format: email
 *                   firstName:
 *                     type: string
 *                     maxLength: 255
 *                   lastName:
 *                     type: string
 *                     maxLength: 255
 *               organisation:
 *                 type: object
 *                 description: The developer's organisation the user signed in under, as its employee or its agent. Omitted for an individual
 *                 required: [defraId, name, relationshipType]
 *                 properties:
 *                   defraId:
 *                     type: string
 *                     maxLength: 255
 *                   name:
 *                     type: string
 *                     maxLength: 255
 *                   relationshipType:
 *                     type: string
 *                     enum: [employee, agent]
 *               developerFullName:
 *                 type: string
 *                 maxLength: 255
 *               address:
 *                 type: object
 *                 required: [addressLine1, townOrCity, postcode]
 *                 properties:
 *                   addressLine1:
 *                     type: string
 *                     maxLength: 255
 *                   addressLine2:
 *                     type: string
 *                     maxLength: 255
 *                   townOrCity:
 *                     type: string
 *                     maxLength: 255
 *                   county:
 *                     type: string
 *                     maxLength: 255
 *                   postcode:
 *                     type: string
 *                     maxLength: 8
 *                     description: A UK postcode with letters and digits, saved normalised (uppercase, punctuation removed, at most one space before the inward code)
 *               amendment:
 *                 type: object
 *                 required: [isAmendment]
 *                 properties:
 *                   isAmendment:
 *                     type: boolean
 *                   isOriginalNrl:
 *                     type: boolean
 *                     description: Required for an amendment, forbidden otherwise
 *                   originalNrlReference:
 *                     type: string
 *                     pattern: ^NRL-\d{6}$
 *                     description: Required when isOriginalNrl is true, forbidden otherwise
 *               quote:
 *                 type: object
 *                 description: The quote answers as they stand in the user's session
 *                 required: [planningType]
 *                 properties:
 *                   planningType:
 *                     type: string
 *                     enum: [full-planning-permission, outline-planning-permission, hybrid-planning-permission, other]
 *     responses:
 *       200:
 *         description: Commitment certificate creation recorded; the request to use confirmation email and the email to the Natural England operations team are then sent, and a failure to send either is logged rather than failing the request. A quote saved without its local planning authorities has them looked up again from its boundary before the operations email, and saved if found
 *       400:
 *         description: Reference format or body is invalid
 *       404:
 *         description: Quote not found
 *       409:
 *         description: A commitment certificate has already been created for the quote, or the quote has no levy results to commit to
 *       500:
 *         description: The new email of a known Defra ID user belongs to a user with a different Defra ID
 */
export const commitmentCertificateController = {
  options: {
    validate: {
      params: referenceParamSchema,
      payload: commitmentCertificateSchema
    }
  },
  async handler(request, h) {
    const { reference } = request.params
    const {
      levy,
      user,
      organisation,
      developerFullName,
      address,
      amendment,
      quote: quoteAnswers
    } = request.payload

    const outcome = await dbCreateCommitmentCertificate({
      db: request.pg,
      reference,
      levy,
      user,
      organisation,
      answers: {
        developerFullName,
        address,
        amendment,
        quote: quoteAnswers
      }
    })

    if (outcome === COMMITMENT_CERTIFICATE_CREATED) {
      await onCertificateCreated({ db: request.pg, reference, levy })
      return h.response().code(statusCodes.ok)
    }

    if (outcome === COMMITMENT_CERTIFICATE_NO_RESULTS) {
      return Boom.conflict('The quote has no levy results to commit to')
    }

    const quote = await dbGetQuote({ db: request.pg, reference })
    return quote ? Boom.conflict() : Boom.notFound()
  }
}
