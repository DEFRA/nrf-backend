import Boom from '@hapi/boom'
import { getTraceId } from '@defra/hapi-tracing'
import {
  dbCreateCommitmentCertificate,
  COMMITMENT_CERTIFICATE_CREATED
} from '../../services/db/quotes/create-commitment-certificate.js'
import { getEdpCapacity } from '../../services/impact-assessor/impact-assessor.js'
import { dbGetQuote } from '../../services/db/quotes/get-quote.js'
import { sendCertificateCreatedEmails } from './helpers/send-certificate-created-emails.js'
import { auditCommitmentCertificate } from './helpers/audit-commitment-certificate.js'
import { publishReassessment } from './helpers/publish-reassessment.js'
import { findCertificateLpaNames } from './helpers/find-quote-lpa-names.js'
import { commitmentCertificateSchema } from './validation/commitment-certificate-schema.js'
import { statusCodes } from '../../common/constants/status-codes.js'
import { referenceParamSchema } from './validation/reference-param-schema.js'

/**
 * The response when the quote is unknown or already has a certificate.
 *
 * @param {object} params
 * @param {import('../../common/helpers/postgres.js').Db} params.db
 * @param {string} params.reference
 * @returns {Promise<import('@hapi/boom').Boom>}
 */
const refuseCertificate = async ({ db, reference }) => {
  const quote = await dbGetQuote({ db, reference })
  return quote ? Boom.conflict() : Boom.notFound()
}

/**
 * @openapi
 * /quotes/{reference}/commitment-certificate:
 *   patch:
 *     tags:
 *       - Quote
 *     summary: Record that the commitment certificate has been created
 *     description: >
 *       Stamps the quote's commitment_certificate_created_at with the current
 *       time, and records the levy calculation the user accepted, as the impact
 *       assessor's levy endpoint returned it, as a new row in the quote's levy
 *       history (journey request_to_use), even if the amounts are unchanged.
 *       The levy is not priced again, so the saved amount is the one the user
 *       agreed. It also saves the address, developer name,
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
 *       The template version, the organisation's name and the expiry date are
 *       saved with the certificate. GET /quotes/{reference} returns them as the
 *       quote's commitmentCertificate.
 *
 *       The certificate holds the levy's units in its EDP, so the EDP's
 *       capacity is checked before anything is kept: an amendment of a
 *       committed original needs room only for the units it adds. An amendment
 *       that names another amendment is saved with their original's reference,
 *       so the development is counted once. Requests for the same EDP are
 *       checked one at a time. When there is not enough, the response is 422,
 *       nothing is saved or sent and the remaining capacity is unchanged.
 *
 *       The LPAs are looked up each time, before anything is saved, from the
 *       new boundary if one is sent, otherwise from the quote's saved boundary,
 *       because LPA boundaries may have changed since the quote was created.
 *       The names found replace the quote's in the same transaction. When the
 *       lookup fails or finds none, the certificate is still created and the
 *       quote's names are cleared.
 *
 *       Once everything is saved, the request to use confirmation email is
 *       sent to the email address of the Defra ID account that completed
 *       request to use, with a link to the quote's commitment certificate, and
 *       its notification is recorded. That is the only account that can open
 *       the certificate. Its email address is the one Check your answers
 *       showed, and can differ from the one given in the quote journey.
 *       Nothing about the email can fail the request, which cannot be
 *       repeated: a quote that cannot be read back, or an email that cannot
 *       be sent, is logged, and a failed send is recorded without an id. A
 *       send Notify refuses, such as one to an address its key cannot deliver
 *       to, is not retried, so it does not hold up the response. The
 *       quote stays committed either way.
 *
 *       Once the emails have been sent or have failed, a
 *       create-commitment-certificate audit event is sent, confirming request
 *       to use is complete, with the user and organisation, the quote's
 *       request to use answers and LPAs, the accepted levy and the stored
 *       certificate time. It is flagged internal when the quote was created
 *       with analytics and audit turned off. A failure to send it is logged and
 *       does not fail the request. No event is sent for a request that saves
 *       nothing.
 *
 *       When reassessImpact is sent (the user changed the boundary or the
 *       housing units), its boundary, if any, replaces the quote's boundary in
 *       the same transaction, and once everything is saved the impact
 *       assessment is requested again for the quote's boundary and the levy's
 *       units. A failure to request it is logged and does not fail the
 *       request. The impact assessment can arrive after the certificate.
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
 *                 description: The levy calculation returned by the impact assessor's recalculate endpoint, with the EDP it priced. Its units are saved as the quote's housing units
 *                 required:
 *                   - edpId
 *                   - edpName
 *                   - calculationDate
 *                   - provisionalAmount
 *                   - inflationAdjustedAmount
 *                   - baseChargePerUnit
 *                   - calculatorVersion
 *                   - units
 *                   - originalBaseAmount
 *                   - originalBaseChargePerUnit
 *                 properties:
 *                   edpId:
 *                     type: integer
 *                     minimum: 1
 *                   edpName:
 *                     type: string
 *                     maxLength: 255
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
 *                     description: Required when isOriginalNrl is true, forbidden otherwise. When it names an amendment, the reference of its original is saved instead
 *               quote:
 *                 type: object
 *                 description: The quote answers as they stand in the user's session
 *                 required: [planningType]
 *                 properties:
 *                   planningType:
 *                     type: string
 *                     enum: [full-planning-permission, outline-planning-permission, hybrid-planning-permission, other]
 *               templateVersion:
 *                 type: integer
 *                 minimum: 1
 *                 description: The number of the certificate's wording the frontend rendered. Optional, 1 when not sent
 *               reassessImpact:
 *                 type: object
 *                 description: Sent when the user changed the boundary or the housing units, so the impact is assessed again
 *                 properties:
 *                   boundary:
 *                     type: object
 *                     description: Present only when the user saved a new boundary; otherwise the quote's saved boundary is assessed
 *                     required: [boundaryEntryType, boundaryGeojson]
 *                     properties:
 *                       boundaryEntryType:
 *                         type: string
 *                         enum: [draw, upload]
 *                       boundaryGeojson:
 *                         type: object
 *                         description: The boundary check result, with the boundary in its original CRS and the EDPs it intersects
 *                       boundaryFilename:
 *                         type: string
 *                         maxLength: 255
 *                         description: Required for an upload, forbidden for a drawn boundary
 *     responses:
 *       200:
 *         description: Commitment certificate creation recorded; the request to use confirmation email and the email to the Natural England operations team are then sent, and a failure to send either is logged rather than failing the request. The email to the operations team lists the local planning authorities looked up for the certificate, or says an error occurred fetching them
 *       400:
 *         description: Reference format or body is invalid
 *       404:
 *         description: Quote not found, or the impact assessor has no EDP with the levy's id
 *       409:
 *         description: A commitment certificate has already been created for the quote
 *       422:
 *         description: The EDP does not have enough capacity remaining for the units
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 outcome:
 *                   type: string
 *                   enum: [not_enough_capacity]
 *       500:
 *         description: The new email of a known Defra ID user belongs to a user with a different Defra ID
 *       502:
 *         description: The impact assessor failed, could not be reached or did not answer in time when looking up the EDP's capacity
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
      quote: quoteAnswers,
      reassessImpact,
      templateVersion
    } = request.payload

    // Outside the transaction, which must not wait on another service, so both
    // also run for a request the transaction then refuses
    const [edpCapacity, lpaNames] = await Promise.all([
      getEdpCapacity({ edpId: levy.edpId }),
      findCertificateLpaNames({
        db: request.pg,
        reference,
        newBoundary: reassessImpact?.boundary
      })
    ])

    const { outcome, certificate, impactRequestedAt } =
      await dbCreateCommitmentCertificate({
        db: request.pg,
        reference,
        levy,
        edpCapacity,
        user,
        organisation,
        answers: { developerFullName, address, amendment, quote: quoteAnswers },
        reassessImpact,
        lpaNames,
        templateVersion
      })

    if (outcome !== COMMITMENT_CERTIFICATE_CREATED) {
      return refuseCertificate({ db: request.pg, reference })
    }

    await sendCertificateCreatedEmails({ db: request.pg, reference, levy })
    auditCommitmentCertificate({
      reference,
      payload: request.payload,
      certificate,
      lpaNames
    })
    if (impactRequestedAt) {
      await publishReassessment({
        request,
        reference,
        levy,
        reassessImpact,
        impactRequestedAt,
        traceId: getTraceId()
      })
    }
    return h.response().code(statusCodes.ok)
  }
}
