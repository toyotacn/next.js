'use strict'

const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const seed = require('./seed.json')

function roundMoney(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

function dateKey(value = new Date()) {
  const date = value instanceof Date ? value : new Date(value)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function productStock(product, inventory) {
  const entries = Object.entries(product.recipes || {})
  if (!entries.length) return 0
  let result = Number.POSITIVE_INFINITY
  for (const [id, amount] of entries) {
    const material = inventory.find((item) => item.id === id)
    if (!material || !Number.isFinite(amount) || amount <= 0) return 0
    result = Math.min(result, Math.floor(Math.max(0, Number(material.stock) - Number(material.sold)) / amount))
  }
  return Number.isFinite(result) ? result : 0
}

function createCustomer(id = `customer-${crypto.randomUUID()}`, sessionToken = crypto.randomBytes(32).toString('hex')) {
  return {
    id,
    sessionToken,
    profile: { id, name: '花屿顾客', phone: '', avatar: '' },
    cart: [],
    couponClaims: [],
    seeds: [],
    flowers: [],
    crafts: [],
    score: 0,
    game: { date: dateKey(), plays: 0 },
    lottery: { date: dateKey(), draws: 0 },
  }
}

function createInitialData() {
  const data = structuredClone(seed)
  data.customers = []
  return data
}

class Database {
  constructor(filePath) {
    this.filePath = filePath
    this.data = fs.existsSync(filePath)
      ? JSON.parse(fs.readFileSync(filePath, 'utf8'))
      : createInitialData()
    if (!Array.isArray(this.data.customers)) this.data.customers = []
    this.queue = this.write()
  }

  async write() {
    await fs.promises.mkdir(path.dirname(this.filePath), { recursive: true })
    const temporary = `${this.filePath}.${process.pid}.tmp`
    await fs.promises.writeFile(temporary, JSON.stringify(this.data, null, 2))
    await fs.promises.rename(temporary, this.filePath)
  }

  transact(operation) {
    const run = this.queue.then(async () => {
      const draft = structuredClone(this.data)
      const result = await operation(draft)
      this.data = draft
      await this.write()
      return result
    })
    this.queue = run.catch(() => {})
    return run
  }
}

module.exports = { Database, createCustomer, dateKey, productStock, roundMoney }
