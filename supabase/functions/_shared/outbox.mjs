export async function drainOutbox({ rpc, send, site, limit = 25 }) {
  let sent = 0
  const origin = new URL(site)
  for (let index = 0; index < limit; index++) {
    const lease = crypto.randomUUID()
    const job = await rpc('onboarding_mail', { lease })
    if (!job) break
    const url = new URL('/#/accept-invitation/' + job.token, origin)
    await send({
      to: job.recipient,
      subject: 'Your SmartResolve invitation',
      text:
        'Open this invitation, sign in with the intended verified email, and accept your membership. The invitation expires in 48 hours.\n\n' +
        url.href,
      messageId: '<smartresolve-' + job.id + '@' + origin.hostname + '>',
    })
    const result = await rpc('onboarding_mail', { lease, delivered: job.id })
    if (!result?.acknowledged) throw new Error('Outbox lease expired before acknowledgment.')
    sent++
  }
  await rpc('onboarding_maintenance', {})
  return sent
}
