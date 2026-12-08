import { START_PAGE_URL } from '../../../test-utils/fixtures/emails.js'
import { buildStartPageLink } from './build-start-page-link.js'

describe('buildStartPageLink', () => {
  it('links to the service start page', () => {
    expect(buildStartPageLink()).toBe(START_PAGE_URL)
  })
})
