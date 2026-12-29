import { describe, expect, it } from 'vitest'

import { isIpv4Only, nodeDisplayName } from './node-name'

describe('node names', () => {
  it.each(['Dallas-UDP [v4]', 'Dallas-UDP[IPv4]', 'Dallas-UDP【IPV4】'])(
    '%s is marked',
    (name) => {
      expect(isIpv4Only(name)).toBe(true)
      expect(isIpv4Only(name)).toBe(true)
      expect(nodeDisplayName(name)).toBe('Dallas-UDP')
    },
  )

  it.each(['L.A.-TCP-IPV4', 'L.A.-UDP-IPV6', 'Dallas [v6]', ''])(
    '"%s" is not marked',
    (name) => {
      expect(isIpv4Only(name)).toBe(false)
      expect(nodeDisplayName(name)).toBe(name)
    },
  )

  it('never shows an empty name', () => {
    expect(nodeDisplayName('[v4]')).toBe('[v4]')
  })
})
