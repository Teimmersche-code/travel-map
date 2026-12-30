import { flow, cimd } from './flow.mjs'
const api = flow(fetch)
await api.complete()
await api.complete(cimd)
console.log('DCR、CIMD、Google 模擬登入、憑證更新與三個動作通過')
