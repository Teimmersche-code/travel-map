import { DurableObject } from 'cloudflare:workers'
import { NominatimQueue } from './queue.mjs'
import { handleRequest } from './router.mjs'
import { MapsCoordinator } from './maps-coordinator.mjs'

export class NominatimCoordinator extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    this.queue = new NominatimQueue(ctx.storage.sql)
  }

  query(url) {
    return this.queue.query(url)
  }
}

export class MapsJobCoordinator extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    this.coordinator = new MapsCoordinator(ctx.storage, env.GITHUB_MAPS_TOKEN)
  }

  start(input) {
    return this.coordinator.start(input)
  }

  recent() {
    return this.coordinator.recent()
  }
}

export default {
  fetch(request, env) {
    return handleRequest(request, fetch, env)
  }
}
