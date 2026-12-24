import { SNSClient, PublishCommand } from '@aws-sdk/client-sns'
import { config } from '../../config.js'

let snsClient

/**
 * The SNS client, created from config on first use and then reused.
 * @returns {SNSClient} The client
 */
const getSnsClient = () => {
  snsClient ??= new SNSClient({
    region: config.get('aws.region'),
    endpoint: config.get('sns.endpoint')
  })
  return snsClient
}

export async function publishEvent(
  { topicArn, data },
  logger,
  client = getSnsClient()
) {
  try {
    await client.send(
      new PublishCommand({
        TopicArn: topicArn,
        Message: JSON.stringify(data)
      })
    )
    logger?.info?.(
      { event: { action: 'publish-event' } },
      `Published event to SNS topic: ${topicArn}`
    )
    return true
  } catch (error) {
    logger?.error?.(
      {
        error: error?.message,
        code: error?.name,
        stack: error?.stack
      },
      `Failed to publish event to SNS topic: ${topicArn}`
    )
    throw error
  }
}

/** @import { Request } from '@hapi/hapi' */
