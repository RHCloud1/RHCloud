import { describe, expect, it } from 'vitest'

import { doubtfulLast, orderBaseUrls, parseDomainStatus } from './domains'

const text = `{"version":1,"checked_at":1798123003,"domains":[
  {"url":"https://a.test","blocked":true,"up":true},
  {"url":"https://b.test","blocked":false,"up":false},
  {"url":"https://c.test","blocked":false,"up":true},
  {"url":"http://plain.test","blocked":false,"up":true},
  {"url":"https://new.test"}]}`

describe('panel domains', () => {
  it('doubtful domains move to the end and nothing is dropped', () => {
    const list = [
      'https://a.test',
      'https://c.test',
      'https://b.test',
      'https://unknown.test',
    ]
    expect(doubtfulLast(list, parseDomainStatus(text))).toEqual([
      'https://c.test',
      'https://unknown.test',
      'https://a.test',
      'https://b.test',
    ])
    expect(doubtfulLast(list, null)).toEqual(list)
  })

  it('only takes https domains', () => {
    expect(parseDomainStatus(text)?.baseUrls).toEqual([
      'https://a.test',
      'https://b.test',
      'https://c.test',
      'https://new.test',
    ])
  })

  it('new names for the entry come along', () => {
    expect(parseDomainStatus(text)?.entryHosts).toEqual([])
    const entries =
      '"entries":["one.test","two.test","one.test","https://url.test","a.test/x","plain",1],"domains"'
    const status = parseDomainStatus(text.replace('"domains"', entries))
    expect(status?.entryHosts).toEqual(['one.test', 'two.test'])
    expect(status?.baseUrls).toHaveLength(4)
  })

  it('anything else is not a result', () => {
    expect(parseDomainStatus('')).toBeNull()
    expect(parseDomainStatus('{"status":"fail","message":"x"}')).toBeNull()
    expect(
      parseDomainStatus('{"version":2,"domains":[{"url":"https://a.test"}]}'),
    ).toBeNull()
    expect(parseDomainStatus('{"version":1,"domains":[]}')).toBeNull()
  })

  it('tries the default domain first and www domains last', () => {
    expect(
      orderBaseUrls([
        'https://www.b.test',
        'https://a.test',
        'https://cad.rhcloud.cc',
      ]),
    ).toEqual([
      'https://cad.rhcloud.cc',
      'https://a.test',
      'https://www.b.test',
    ])
  })
})
