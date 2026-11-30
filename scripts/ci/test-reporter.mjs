import { spec } from 'node:test/reporters'
import { Readable } from 'node:stream'

// node:test supplies the actual reason even for a dynamic context.skip().
async function* checkSkips(events) {
  const silent = []
  for await (const event of events) {
    yield event
    const { skip, name, file, line } = event.data ?? {}
    if (event.type === 'test:pass' && skip && !(typeof skip === 'string' && skip.trim())) {
      silent.push(`${file}:${line} ${name}`)
    }
  }
  if (silent.length) throw new Error('Skipped without a reason: ' + silent.join(', '))
}

export default async function* report(events) {
  yield* Readable.from(checkSkips(events)).compose(new spec())
}
