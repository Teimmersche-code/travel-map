import { DurableObject } from 'cloudflare:workers'
import { overview, sections } from './itinerary.mjs'

const schema = `CREATE TABLE IF NOT EXISTS sections (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, content TEXT NOT NULL,
  version INTEGER NOT NULL, updated TEXT NOT NULL
)`

function fixture(version) {
  const rows = { overview: { title: '行程總覽', content: overview }, ...sections }
  if (version === 2) {
    const first = sections['days-1-4']
    rows['days-1-4'] = { ...first, content: first.content.replace('停留 3 小時', '停留 4 小時') }
  }
  return rows
}

export function validUpdate(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return false
  const keys = Object.keys(body)
  if (keys.length === 1) return [1, 2].includes(body.version)
  return keys.length === 2 && ['all', 'one'].includes(body.mode) &&
    Number.isInteger(body.saves) && body.saves >= 1 && body.saves <= 20
}

export class Summary extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    this.storage = ctx.storage
    this.sql = ctx.storage.sql
  }

  save(version, mode) {
    const rows = fixture(version)
    const now = new Date().toISOString()
    let written = 0
    for (const [id, row] of Object.entries(rows)) {
      if (mode === 'one' && id !== 'days-1-4') continue
      // 模擬儲存只重寫指定列的版本與時間。切版時只寫文字有變動的列。
      written += this.sql.exec(`INSERT INTO sections VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET title = excluded.title, content = excluded.content,
          version = excluded.version, updated = excluded.updated
        WHERE ? OR sections.content <> excluded.content OR sections.title <> excluded.title`,
        id, row.title, row.content, version, now, mode ? 1 : 0).rowsWritten
    }
    return written
  }

  read(ids) {
    const rows = this.sql.exec(`SELECT id, title, content, version, updated FROM sections
      WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids).toArray()
    const byId = new Map(rows.map(row => [row.id, row]))
    return ids.map(id => byId.get(id))
  }

  getOverview() {
    const rows = this.sql.exec('SELECT id, title, length(content) AS size, version, updated FROM sections').toArray()
    const latest = rows.map(row => row.updated).sort().at(-1)
    const current = rows.find(row => row.id === 'days-1-4').version
    const details = rows.filter(row => row.id !== 'overview').map(row =>
      `${row.id}｜${row.title}｜${row.size} 字｜${row.updated}`)
    return [`摘要第 ${current} 版｜更新時間 ${latest}`, this.read(['overview'])[0].content, ...details].join('\n')
  }

  async fetch(request) {
    const url = new URL(request.url)
    const update = url.pathname === '/update' ? await request.json() : null
    return this.storage.transactionSync(() => {
      let rowsWritten = this.sql.exec(schema).rowsWritten
      const empty = !this.sql.exec('SELECT 1 FROM sections LIMIT 1').toArray().length
      if (empty) rowsWritten += this.save(update?.version ?? 1)
      if (update) {
        if (update.version) {
          if (!empty) rowsWritten += this.save(update.version)
        } else {
          const version = this.sql.exec("SELECT version FROM sections WHERE id = 'days-1-4'").one().version
          for (let i = 0; i < update.saves; i++) rowsWritten += this.save(version, update.mode)
        }
        return Response.json({ rowsWritten })
      }
      if (url.pathname === '/overview') return new Response(this.getOverview())
      const ids = url.searchParams.getAll('id')
      const rows = this.read(ids)
      const text = rows.map(row =>
        `${row.id}｜${row.title}｜第 ${row.version} 版｜更新時間 ${row.updated}\n${row.content}`)
      return new Response(text.join('\n\n'))
    })
  }
}
