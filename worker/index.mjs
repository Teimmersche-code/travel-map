import { DurableObject } from 'cloudflare:workers'
import { NominatimQueue } from './queue.mjs'
import { handleRequest } from './router.mjs'

export class NominatimCoordinator extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    this.queue = new NominatimQueue(ctx.storage.sql)
  }

  query(url) {
    return this.queue.query(url)
  }
}

export default {
  fetch(request, env) {
    return handleRequest(request, fetch, env)
  }
}
