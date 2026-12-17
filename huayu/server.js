'use strict'

const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { Database, createCustomer, dateKey, productStock, roundMoney } = require('./lib/database')

const PUBLIC_DIR = path.join(__dirname, 'public')
const ADMIN_SESSIONS = new Map()
const COOKIE_CUSTOMER = 'huayu_customer'
const COOKIE_ADMIN = 'huayu_admin'
const MAX_BODY_BYTES = 1024 * 1024
const MIME_TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.gif': 'image/gif',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.webp': 'image/webp',
}

class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function parseCookies(header = '') {
  const cookies = {}
  for (const part of header.split(';')) {
    const separator = part.indexOf('=')
    if (separator < 0) continue
    const key = part.slice(0, separator).trim()
    const value = part.slice(separator + 1).trim()
    if (key) cookies[key] = decodeURIComponent(value)
  }
  return cookies
}

function cookie(name, value, maxAge) {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`
}

function sendJson(response, status, data, headers = {}) {
  const body = JSON.stringify(data)
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...headers,
  })
  response.end(body)
}

async function readJson(request) {
  let size = 0
  const chunks = []
  for await (const chunk of request) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) throw new HttpError(413, '请求内容过大')
    chunks.push(chunk)
  }
  if (!size) return {}
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (!body || Array.isArray(body) || typeof body !== 'object') throw new Error('invalid body')
    return body
  } catch {
    throw new HttpError(400, '请求数据格式不正确')
  }
}

function requiredString(value, label, maxLength = 180) {
  const text = String(value ?? '').trim()
  if (!text || text.length > maxLength) throw new HttpError(400, `请填写有效的${label}`)
  return text
}

function finiteNumber(value, label, { min = 0, max = Number.MAX_SAFE_INTEGER, integer = false } = {}) {
  const number = Number(value)
  if (!Number.isFinite(number) || number < min || number > max || (integer && !Number.isInteger(number))) {
    throw new HttpError(400, `${label}数值不正确`)
  }
  return number
}

function activeCoupon(coupon) {
  return !['inactive', '停用'].includes(coupon.status)
}

function customerCoupons(customer) {
  return customer.couponClaims.map((coupon) => ({ ...coupon }))
}

function issueCoupon(customer, definition) {
  if (!definition || !activeCoupon(definition)) throw new HttpError(400, '优惠券当前不可领取')
  const now = new Date()
  const validDays = Math.max(1, Number(definition.validDays || 30))
  const instance = {
    instanceId: `claim-${crypto.randomUUID()}`,
    id: definition.id,
    couponId: definition.id,
    title: definition.title,
    amount: Number(definition.amount),
    threshold: Number(definition.threshold || 0),
    tag: definition.tag || '',
    status: 'active',
    used: false,
    claimedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + validDays * 86400000).toISOString(),
  }
  customer.couponClaims.push(instance)
  return instance
}

function issueSeed(data, customer) {
  if (!data.seedTypes.length) return null
  const type = data.seedTypes[Math.floor(Math.random() * data.seedTypes.length)]
  const seed = {
    id: `seed-${crypto.randomUUID()}`,
    typeId: type.id,
    name: type.name,
    plantedAt: null,
    readyAt: null,
    harvested: false,
  }
  customer.seeds.push(seed)
  return seed
}

function resetDaily(customer) {
  const today = dateKey()
  if (customer.game.date !== today) customer.game = { date: today, plays: 0 }
  if (customer.lottery.date !== today) customer.lottery = { date: today, draws: 0 }
}

function publicProducts(data) {
  return data.products.map((product) => ({
    ...product,
    recipes: product.recipes || product.recipe || {},
    recipe: product.recipes || product.recipe || {},
    stock: productStock({ ...product, recipes: product.recipes || product.recipe || {} }, data.inventory),
  }))
}

function publicInventory(data) {
  return data.inventory.map((item) => ({
    ...item,
    available: Math.max(0, Number(item.stock || 0) - Number(item.sold || 0)),
  }))
}

function storeState(data, customer) {
  resetDaily(customer)
  return {
    products: publicProducts(data),
    banners: structuredClone(data.banners),
    features: structuredClone(data.features),
    coupons: structuredClone(data.coupons),
    customerCoupons: customerCoupons(customer),
    cart: structuredClone(customer.cart),
    orders: data.orders.filter((order) => order.customerId === customer.id).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)),
    profile: structuredClone(customer.profile),
    seeds: structuredClone(customer.seeds),
    flowers: structuredClone(customer.flowers),
    crafts: structuredClone(customer.crafts),
    score: Number(customer.score || 0),
    gameLeft: Math.max(0, Number(data.gameConfig.dailyLimit || 0) - customer.game.plays),
    lotteryLeft: Math.max(0, Number(data.lottery.dailyLimit || 0) - customer.lottery.draws),
    gameConfig: structuredClone(data.gameConfig),
    lottery: structuredClone(data.lottery),
    settings: structuredClone(data.settings),
    seedTypes: structuredClone(data.seedTypes),
    workshopTemplates: structuredClone(data.workshopTemplates),
    serverTime: new Date().toISOString(),
  }
}

function analytics(data) {
  const paid = data.orders.filter((order) => ['paid', '模拟已支付'].includes(order.paymentStatus))
  const today = dateKey()
  const todayOrders = data.orders.filter((order) => dateKey(order.createdAt) === today)
  const todayPaid = paid.filter((order) => dateKey(order.createdAt) === today)
  const revenue = paid.reduce((sum, order) => sum + Number(order.total || 0), 0)
  const todayRevenue = todayPaid.reduce((sum, order) => sum + Number(order.total || 0), 0)
  const quantities = {}
  let units = 0
  for (const order of paid) {
    for (const item of order.items || []) {
      const category = item.category || data.products.find((product) => product.id === item.productId)?.category || '其他'
      const quantity = Number(item.quantity || 0)
      quantities[category] = (quantities[category] || 0) + quantity
      units += quantity
    }
  }
  const counts = {}
  for (const order of paid) counts[order.customerId] = (counts[order.customerId] || 0) + 1
  const customers = Object.keys(counts).length
  const repeatCustomers = Object.values(counts).filter((count) => count > 1).length
  return {
    todayOrders: todayOrders.length,
    totalRevenue: roundMoney(revenue),
    averageOrderValue: todayPaid.length ? roundMoney(todayRevenue / todayPaid.length) : 0,
    repeatRate: customers ? Math.round(repeatCustomers / customers * 100) : 0,
    salesStructure: Object.entries(quantities).map(([label, count]) => ({ label, count, value: units ? Math.round(count / units * 100) : 0 })),
    statusDistribution: ['待制作', '制作中', '配送中', '已完成'].map((status) => ({ status, count: data.orders.filter((order) => order.status === status).length })),
  }
}

function adminState(data) {
  return {
    products: publicProducts(data),
    inventory: publicInventory(data),
    orders: structuredClone(data.orders).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)),
    coupons: structuredClone(data.coupons),
    banners: structuredClone(data.banners),
    features: structuredClone(data.features),
    settings: structuredClone(data.settings),
    seedTypes: structuredClone(data.seedTypes),
    workshopTemplates: structuredClone(data.workshopTemplates),
    lottery: structuredClone(data.lottery),
    gameConfig: structuredClone(data.gameConfig),
    analytics: analytics(data),
  }
}

function businessIsOpen(delivery, now = new Date()) {
  if (delivery.acceptOrders === false) return false
  const current = now.getHours() * 60 + now.getMinutes()
  const minutes = (value, fallback) => {
    const match = /^(\d{2}):(\d{2})$/.exec(value || fallback)
    return match ? Number(match[1]) * 60 + Number(match[2]) : 0
  }
  const open = minutes(delivery.bizOpen, '00:00')
  const close = minutes(delivery.bizClose, '23:59')
  return open <= close ? current >= open && current <= close : current >= open || current <= close
}

function validateProduct(body, inventory, existing = {}) {
  const recipes = body.recipes === undefined ? structuredClone(existing.recipes || {}) : body.recipes
  if (!recipes || Array.isArray(recipes) || typeof recipes !== 'object' || !Object.keys(recipes).length) {
    throw new HttpError(400, '请至少配置一项花材')
  }
  const cleanRecipes = {}
  for (const [id, amount] of Object.entries(recipes)) {
    if (!inventory.some((item) => item.id === id)) throw new HttpError(400, '配方包含不存在的花材')
    cleanRecipes[id] = finiteNumber(amount, '花材用量', { min: 0.01, max: 100000 })
  }
  return {
    ...existing,
    name: body.name === undefined ? existing.name : requiredString(body.name, '商品名称', 40),
    category: body.category === undefined ? existing.category : requiredString(body.category, '商品分类', 20),
    price: body.price === undefined ? existing.price : finiteNumber(body.price, '售价', { min: 0.01, max: 1000000 }),
    marketPrice: body.marketPrice === undefined ? existing.marketPrice : finiteNumber(body.marketPrice, '原价', { max: 1000000 }),
    status: body.status === undefined ? existing.status : requiredString(body.status, '销售状态', 10),
    image: body.image === undefined ? existing.image : requiredString(body.image, '图片路径', 500),
    description: body.description === undefined ? (existing.description || '') : String(body.description).trim().slice(0, 300),
    tags: body.tags === undefined ? (existing.tags || []) : Array.isArray(body.tags) ? body.tags.map((tag) => String(tag).trim()).filter(Boolean).slice(0, 20) : [],
    recipes: cleanRecipes,
    recipe: structuredClone(cleanRecipes),
  }
}

function createRequestHandler({ database, adminSessions = ADMIN_SESSIONS } = {}) {
  const db = database || new Database(process.env.DATA_FILE || path.join(__dirname, 'data', 'database.json'))
  const adminUser = process.env.ADMIN_USER || 'admin'
  const adminPassword = process.env.ADMIN_PASSWORD || 'huayu2026'

  async function customerFor(request, response) {
    const cookies = parseCookies(request.headers.cookie)
    const token = cookies[COOKIE_CUSTOMER]
    let customer = db.data.customers.find((item) => item.sessionToken === token)
    if (customer) {
      resetDaily(customer)
      return customer
    }
    customer = createCustomer()
    await db.transact((data) => {
      data.customers.push(customer)
    })
    response.setHeader('Set-Cookie', cookie(COOKIE_CUSTOMER, customer.sessionToken, 31536000))
    return customer
  }

  function requireAdmin(request) {
    const token = parseCookies(request.headers.cookie)[COOKIE_ADMIN]
    const session = token && adminSessions.get(token)
    if (!session || session.expiresAt <= Date.now()) {
      if (token) adminSessions.delete(token)
      throw new HttpError(401, '请先登录运营工作台')
    }
    session.expiresAt = Date.now() + 8 * 3600000
    return token
  }

  async function handleApi(request, response, url) {
    const method = request.method || 'GET'
    const pathname = url.pathname
    let match

    if (method === 'GET' && pathname === '/api/health') {
      return sendJson(response, 200, { ok: true, service: 'huayu-mall', time: new Date().toISOString() })
    }

    if (method === 'POST' && pathname === '/api/admin/login') {
      const body = await readJson(request)
      const digest = (value) => crypto.createHash('sha256').update(String(value || '')).digest()
      const userMatch = crypto.timingSafeEqual(digest(body.username), digest(adminUser))
      const passwordMatch = crypto.timingSafeEqual(digest(body.password), digest(adminPassword))
      if (!userMatch || !passwordMatch) throw new HttpError(401, '账号或密码不正确')
      const token = crypto.randomBytes(32).toString('hex')
      adminSessions.set(token, { expiresAt: Date.now() + 8 * 3600000 })
      return sendJson(response, 200, { ok: true }, { 'Set-Cookie': cookie(COOKIE_ADMIN, token, 28800) })
    }
    if (method === 'POST' && pathname === '/api/admin/logout') {
      const token = parseCookies(request.headers.cookie)[COOKIE_ADMIN]
      if (token) adminSessions.delete(token)
      return sendJson(response, 200, { ok: true }, { 'Set-Cookie': cookie(COOKIE_ADMIN, '', 0) })
    }
    if (pathname.startsWith('/api/admin/')) {
      requireAdmin(request)

      if (method === 'GET' && pathname === '/api/admin/state') return sendJson(response, 200, adminState(db.data))

      if (method === 'PATCH' && pathname === '/api/admin/features') {
        const body = await readJson(request)
        if (!body.features || Array.isArray(body.features) || typeof body.features !== 'object') throw new HttpError(400, '营销开关格式不正确')
        const result = await db.transact((data) => {
          for (const [key, value] of Object.entries(body.features)) data.features[key] = Boolean(value)
          return data.features
        })
        return sendJson(response, 200, { ok: true, features: result })
      }

      if (method === 'PATCH' && pathname === '/api/admin/settings') {
        const body = await readJson(request)
        if (!body.settings || typeof body.settings !== 'object') throw new HttpError(400, '门店设置格式不正确')
        const result = await db.transact((data) => {
          const incoming = body.settings
          if (incoming.store) {
            const store = { ...data.settings.store, ...incoming.store }
            store.name = requiredString(store.name, '门店名称', 100)
            store.phone = requiredString(store.phone, '联系电话', 40)
            store.address = requiredString(store.address, '门店地址', 200)
            store.visitTitle = requiredString(store.visitTitle, '展示标题', 80)
            store.visitSubtitle = requiredString(store.visitSubtitle, '展示副标题', 200)
            store.storefrontImage = requiredString(store.storefrontImage, '门店外观图片', 500)
            store.workshopImage = requiredString(store.workshopImage, '花艺工作区图片', 500)
            store.lng = finiteNumber(store.lng, '经度', { min: -180, max: 180 })
            store.lat = finiteNumber(store.lat, '纬度', { min: -90, max: 90 })
            data.settings.store = store
          }
          if (incoming.delivery) {
            const delivery = { ...data.settings.delivery, ...incoming.delivery }
            delivery.radius = finiteNumber(delivery.radius, '免配送费半径', { max: 1000 })
            delivery.perKm = finiteNumber(delivery.perKm, '配送费', { max: 10000 })
            delivery.acceptOrders = delivery.acceptOrders !== false
            data.settings.delivery = delivery
          }
          return data.settings
        })
        return sendJson(response, 200, { ok: true, settings: result })
      }

      if (method === 'PATCH' && pathname === '/api/admin/marketing') {
        const body = await readJson(request)
        const result = await db.transact((data) => {
          if (body.lottery) {
            data.lottery = { ...data.lottery, ...body.lottery, dailyLimit: finiteNumber(body.lottery.dailyLimit, '抽奖次数', { max: 100, integer: true }) }
          }
          if (body.gameConfig) {
            data.gameConfig = {
              ...data.gameConfig,
              ...body.gameConfig,
              dailyLimit: finiteNumber(body.gameConfig.dailyLimit, '游戏次数', { max: 100, integer: true }),
              duration: finiteNumber(body.gameConfig.duration, '游戏时长', { min: 5, max: 120, integer: true }),
            }
          }
          return { lottery: data.lottery, gameConfig: data.gameConfig }
        })
        return sendJson(response, 200, { ok: true, ...result })
      }

      if (method === 'POST' && pathname === '/api/admin/products') {
        const body = await readJson(request)
        const product = await db.transact((data) => {
          const value = validateProduct(body, data.inventory)
          const item = { id: `product-${crypto.randomUUID()}`, ...value }
          data.products.push(item)
          return item
        })
        return sendJson(response, 201, { ok: true, product })
      }

      match = /^\/api\/admin\/products\/([^/]+)$/.exec(pathname)
      if (method === 'PATCH' && match) {
        const id = decodeURIComponent(match[1])
        const body = await readJson(request)
        const product = await db.transact((data) => {
          const index = data.products.findIndex((item) => item.id === id)
          if (index < 0) throw new HttpError(404, '商品不存在')
          data.products[index] = validateProduct(body, data.inventory, data.products[index])
          return data.products[index]
        })
        return sendJson(response, 200, { ok: true, product })
      }

      match = /^\/api\/admin\/inventory\/([^/]+)$/.exec(pathname)
      if (method === 'PATCH' && match) {
        const id = decodeURIComponent(match[1])
        const body = await readJson(request)
        const item = await db.transact((data) => {
          const inventory = data.inventory.find((entry) => entry.id === id)
          if (!inventory) throw new HttpError(404, '花材不存在')
          const stock = finiteNumber(body.stock, '进货总量', { max: 100000000 })
          if (stock < Number(inventory.sold || 0)) throw new HttpError(400, '进货总量不能小于已售数量')
          inventory.stock = stock
          inventory.warning = finiteNumber(body.warning, '预警线', { max: 100000000 })
          inventory.supplier = String(body.supplier || '').trim().slice(0, 100)
          return inventory
        })
        return sendJson(response, 200, { ok: true, inventory: item })
      }

      match = /^\/api\/admin\/orders\/([^/]+)$/.exec(pathname)
      if (method === 'PATCH' && match) {
        const id = decodeURIComponent(match[1])
        const body = await readJson(request)
        const status = requiredString(body.status, '订单状态', 20)
        if (!['待制作', '制作中', '配送中', '已完成'].includes(status)) throw new HttpError(400, '订单状态不正确')
        const order = await db.transact((data) => {
          const item = data.orders.find((entry) => entry.id === id)
          if (!item) throw new HttpError(404, '订单不存在')
          item.status = status
          item.updatedAt = new Date().toISOString()
          return item
        })
        return sendJson(response, 200, { ok: true, order })
      }

      if (method === 'POST' && pathname === '/api/admin/coupons') {
        const body = await readJson(request)
        const item = await db.transact((data) => {
          const coupon = {
            id: `coupon-${crypto.randomUUID()}`,
            title: requiredString(body.title, '优惠名称', 80),
            amount: finiteNumber(body.amount, '减免金额', { min: 0.01, max: 1000000 }),
            threshold: finiteNumber(body.threshold, '使用门槛', { max: 1000000 }),
            tag: String(body.tag || '').trim().slice(0, 30),
            status: requiredString(body.status, '优惠券状态', 20),
            validDays: 30,
            total: null,
          }
          data.coupons.push(coupon)
          return coupon
        })
        return sendJson(response, 201, { ok: true, coupon: item })
      }

      match = /^\/api\/admin\/coupons\/([^/]+)$/.exec(pathname)
      if (method === 'PATCH' && match) {
        const id = decodeURIComponent(match[1])
        const body = await readJson(request)
        const item = await db.transact((data) => {
          const coupon = data.coupons.find((entry) => entry.id === id)
          if (!coupon) throw new HttpError(404, '优惠券不存在')
          if (body.title !== undefined) coupon.title = requiredString(body.title, '优惠名称', 80)
          if (body.amount !== undefined) coupon.amount = finiteNumber(body.amount, '减免金额', { min: 0.01, max: 1000000 })
          if (body.threshold !== undefined) coupon.threshold = finiteNumber(body.threshold, '使用门槛', { max: 1000000 })
          if (body.tag !== undefined) coupon.tag = String(body.tag).trim().slice(0, 30)
          if (body.status !== undefined) coupon.status = requiredString(body.status, '优惠券状态', 20)
          return coupon
        })
        return sendJson(response, 200, { ok: true, coupon: item })
      }

      if (method === 'POST' && pathname === '/api/admin/banners') {
        const body = await readJson(request)
        const item = await db.transact((data) => {
          if (!data.products.some((product) => product.id === body.productId)) throw new HttpError(400, '关联商品不存在')
          const banner = {
            id: `banner-${crypto.randomUUID()}`,
            title: requiredString(body.title, '主标题', 100),
            subtitle: String(body.subtitle || '').trim().slice(0, 200),
            image: requiredString(body.image, '图片路径', 500),
            productId: body.productId,
            status: requiredString(body.status, '显示状态', 20),
          }
          data.banners.push(banner)
          return banner
        })
        return sendJson(response, 201, { ok: true, banner: item })
      }

      match = /^\/api\/admin\/banners\/([^/]+)$/.exec(pathname)
      if (method === 'PATCH' && match) {
        const id = decodeURIComponent(match[1])
        const body = await readJson(request)
        const item = await db.transact((data) => {
          const banner = data.banners.find((entry) => entry.id === id)
          if (!banner) throw new HttpError(404, '轮播不存在')
          if (body.productId !== undefined && !data.products.some((product) => product.id === body.productId)) throw new HttpError(400, '关联商品不存在')
          if (body.title !== undefined) banner.title = requiredString(body.title, '主标题', 100)
          if (body.subtitle !== undefined) banner.subtitle = String(body.subtitle).trim().slice(0, 200)
          if (body.image !== undefined) banner.image = requiredString(body.image, '图片路径', 500)
          if (body.productId !== undefined) banner.productId = body.productId
          if (body.status !== undefined) banner.status = requiredString(body.status, '显示状态', 20)
          return banner
        })
        return sendJson(response, 200, { ok: true, banner: item })
      }
    }

    if (method === 'GET' && pathname === '/api/store') {
      const customer = await customerFor(request, response)
      return sendJson(response, 200, storeState(db.data, customer))
    }

    if (method === 'POST' && pathname === '/api/cart') {
      const customer = await customerFor(request, response)
      const body = await readJson(request)
      const productId = requiredString(body.productId, '商品', 100)
      const quantity = finiteNumber(body.quantity, '商品数量', { max: 999, integer: true })
      const result = await db.transact((data) => {
        const current = data.customers.find((item) => item.id === customer.id)
        const product = data.products.find((item) => item.id === productId)
        if (!product || product.status === '下架') throw new HttpError(404, '商品不存在或已下架')
        if (product.id === 'b1' && data.features.blindbox === false) throw new HttpError(400, '余花盲盒暂未开放')
        const stock = productStock(product, data.inventory)
        if (quantity > stock) throw new HttpError(409, `当前最多可制作 ${stock} 件`)
        const existing = current.cart.find((item) => item.productId === productId)
        if (quantity === 0) current.cart = current.cart.filter((item) => item.productId !== productId)
        else if (existing) {
          existing.quantity = quantity
          if (body.note !== undefined) existing.note = String(body.note || '').trim().slice(0, 120)
        } else current.cart.push({ productId, quantity, note: String(body.note || '').trim().slice(0, 120) })
        return current.cart
      })
      return sendJson(response, 200, { ok: true, cart: result })
    }

    if (method === 'POST' && pathname === '/api/orders') {
      const customer = await customerFor(request, response)
      const body = await readJson(request)
      const ordererName = requiredString(body.ordererName, '订货人姓名', 30)
      const ordererPhone = requiredString(body.ordererPhone, '订货人电话', 20)
      const receiverName = requiredString(body.receiverName, '收货人姓名', 30)
      const receiverPhone = requiredString(body.receiverPhone, '收货人电话', 20)
      const address = requiredString(body.address, '收货地址', 180)
      const shipSlot = requiredString(body.shipSlot, '配送时段', 60)
      if (!/^1\d{10}$/.test(ordererPhone) || !/^1\d{10}$/.test(receiverPhone)) throw new HttpError(400, '请填写有效的手机号')
      const deliveryMethod = body.deliveryMethod === 'pickup' ? 'pickup' : body.deliveryMethod === 'delivery' ? 'delivery' : null
      if (!deliveryMethod) throw new HttpError(400, '请选择配送方式')
      const distance = deliveryMethod === 'pickup' ? 0 : finiteNumber(body.distance, '配送距离', { max: 100 })
      const order = await db.transact((data) => {
        if (!businessIsOpen(data.settings.delivery)) throw new HttpError(409, '门店当前暂停接单或不在营业时间')
        const current = data.customers.find((item) => item.id === customer.id)
        if (!current.cart.length) throw new HttpError(400, '购物车是空的')
        const requirements = {}
        const items = current.cart.map((cartItem) => {
          const product = data.products.find((item) => item.id === cartItem.productId)
          if (!product || product.status === '下架') throw new HttpError(409, '购物车中有商品已下架，请重新确认')
          if (product.id === 'b1' && data.features.blindbox === false) throw new HttpError(409, '余花盲盒暂未开放')
          const quantity = finiteNumber(cartItem.quantity, '商品数量', { min: 1, max: 999, integer: true })
          for (const [materialId, amount] of Object.entries(product.recipes || product.recipe || {})) {
            requirements[materialId] = (requirements[materialId] || 0) + Number(amount) * quantity
          }
          return {
            productId: product.id,
            name: product.name,
            quantity,
            unitPrice: Number(product.price),
            category: product.category,
            note: cartItem.note || '',
          }
        })
        for (const [materialId, amount] of Object.entries(requirements)) {
          const material = data.inventory.find((item) => item.id === materialId)
          if (!material || Number(material.stock) - Number(material.sold) < amount) {
            throw new HttpError(409, `${material?.name || '花材'}库存不足，请调整商品数量`)
          }
        }
        const subtotal = roundMoney(items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0))
        const delivery = data.settings.delivery
        const deliveryFee = deliveryMethod === 'pickup' ? 0 : roundMoney(Math.ceil(Math.max(0, distance - Number(delivery.radius || 0))) * Number(delivery.perKm || 0))
        let coupon = null
        if (body.couponId) {
          coupon = current.couponClaims.find((item) => (item.instanceId === body.couponId || item.id === body.couponId) && !item.used && activeCoupon(item))
          if (!coupon || (coupon.expiresAt && new Date(coupon.expiresAt).getTime() < Date.now())) throw new HttpError(400, '优惠券不可用')
          if (subtotal < Number(coupon.threshold || 0)) throw new HttpError(400, `订单未满 ${coupon.threshold} 元，不能使用该优惠券`)
        }
        const discount = coupon ? Math.min(subtotal, Number(coupon.amount || 0)) : 0
        const total = roundMoney(Math.max(0, subtotal + deliveryFee - discount))
        for (const [materialId, amount] of Object.entries(requirements)) {
          data.inventory.find((item) => item.id === materialId).sold = Number(data.inventory.find((item) => item.id === materialId).sold || 0) + amount
        }
        const createdAt = new Date().toISOString()
        const item = {
          id: `HY-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
          customerId: current.id,
          items,
          ordererName,
          ordererPhone,
          receiverName,
          receiverPhone,
          address,
          deliveryMethod,
          distance,
          subtotal,
          deliveryFee,
          discount,
          total,
          note: String(body.note || '').trim().slice(0, 180),
          shipSlot,
          status: '待制作',
          paymentStatus: 'paid',
          createdAt,
        }
        if (coupon) {
          coupon.used = true
          coupon.status = '已使用'
          coupon.usedAt = createdAt
          coupon.orderId = item.id
        }
        data.orders.push(item)
        current.cart = []
        current.profile = { ...current.profile, ordererName, ordererPhone, receiverName, receiverPhone }
        const reward = data.coupons.find((entry) => entry.id === 'coupon-next' && activeCoupon(entry))
        if (reward) issueCoupon(current, reward)
        issueSeed(data, current)
        return item
      })
      return sendJson(response, 201, { ok: true, order })
    }

    match = /^\/api\/coupons\/([^/]+)\/claim$/.exec(pathname)
    if (method === 'POST' && match) {
      const customer = await customerFor(request, response)
      const id = decodeURIComponent(match[1])
      const coupon = await db.transact((data) => {
        const current = data.customers.find((item) => item.id === customer.id)
        const definition = data.coupons.find((item) => item.id === id)
        if (!definition || !activeCoupon(definition)) throw new HttpError(404, '优惠券不存在或已停用')
        if (current.couponClaims.some((item) => item.couponId === id || item.id === id)) throw new HttpError(409, '这张优惠券已经领取过了')
        return issueCoupon(current, definition)
      })
      return sendJson(response, 201, { ok: true, coupon })
    }

    if (method === 'POST' && pathname === '/api/garden/plant') {
      const customer = await customerFor(request, response)
      const body = await readJson(request)
      const seed = await db.transact((data) => {
        if (data.features.seedSystem === false) throw new HttpError(403, '种子花园暂未开放')
        const current = data.customers.find((item) => item.id === customer.id)
        const item = current.seeds.find((entry) => entry.id === body.seedId && !entry.harvested)
        if (!item) throw new HttpError(404, '花种不存在')
        if (item.plantedAt) throw new HttpError(409, '这颗花种已经种下了')
        const type = data.seedTypes.find((entry) => entry.id === item.typeId)
        if (!type) throw new HttpError(400, '花种类型不存在')
        item.plantedAt = new Date().toISOString()
        item.readyAt = new Date(Date.now() + Number(type.growthMinutes || 60) * 60000).toISOString()
        return item
      })
      return sendJson(response, 200, { ok: true, seed })
    }

    if (method === 'POST' && pathname === '/api/garden/harvest') {
      const customer = await customerFor(request, response)
      const body = await readJson(request)
      const flower = await db.transact((data) => {
        if (data.features.seedSystem === false) throw new HttpError(403, '种子花园暂未开放')
        const current = data.customers.find((item) => item.id === customer.id)
        const item = current.seeds.find((entry) => entry.id === body.seedId && !entry.harvested)
        if (!item || !item.plantedAt) throw new HttpError(404, '没有可收获的花种')
        if (new Date(item.readyAt).getTime() > Date.now()) throw new HttpError(409, '花朵还未成熟')
        const type = data.seedTypes.find((entry) => entry.id === item.typeId)
        item.harvested = true
        item.harvestedAt = new Date().toISOString()
        current.score += Number(type?.score || 0)
        const result = { id: `flower-${crypto.randomUUID()}`, seedId: item.id, name: type?.flowerName || '鲜花', createdAt: item.harvestedAt }
        current.flowers.push(result)
        return result
      })
      return sendJson(response, 200, { ok: true, flower })
    }

    if (method === 'POST' && pathname === '/api/workshop/craft') {
      const customer = await customerFor(request, response)
      const body = await readJson(request)
      const craft = await db.transact((data) => {
        if (data.features.workshop === false) throw new HttpError(403, '花艺工坊暂未开放')
        const current = data.customers.find((item) => item.id === customer.id)
        const template = data.workshopTemplates.find((entry) => entry.id === body.templateId)
        if (!template) throw new HttpError(404, '制作模板不存在')
        const needed = Number(template.requiredFlowers || 0)
        const cost = Number(template.costScore || 0)
        if (current.flowers.length < needed) throw new HttpError(409, '花材数量不足')
        if (current.score < cost) throw new HttpError(409, '积分不足')
        current.flowers.splice(0, needed)
        current.score -= cost
        const item = { id: `craft-${crypto.randomUUID()}`, templateId: template.id, name: template.name, createdAt: new Date().toISOString() }
        current.crafts.push(item)
        const reward = data.coupons.find((entry) => entry.id === 'coupon-craft' && activeCoupon(entry))
        if (reward) issueCoupon(current, reward)
        return item
      })
      return sendJson(response, 201, { ok: true, craft })
    }

    if (method === 'POST' && pathname === '/api/games/play') {
      const customer = await customerFor(request, response)
      const body = await readJson(request)
      const result = await db.transact((data) => {
        if (data.features.game === false || data.gameConfig.enabled === false) throw new HttpError(403, '接花游戏暂未开放')
        const current = data.customers.find((item) => item.id === customer.id)
        resetDaily(current)
        if (current.game.plays >= Number(data.gameConfig.dailyLimit || 0)) throw new HttpError(409, '今日游戏次数已用完')
        const score = finiteNumber(body.score, '游戏得分', { max: Number(data.gameConfig.maxScore || 100000), integer: true })
        current.game.plays += 1
        current.score += score
        return { score: current.score, gameLeft: Number(data.gameConfig.dailyLimit || 0) - current.game.plays }
      })
      return sendJson(response, 200, { ok: true, ...result })
    }

    if (method === 'POST' && pathname === '/api/lottery/draw') {
      const customer = await customerFor(request, response)
      const result = await db.transact((data) => {
        if (data.features.lotteryEnabled === false || data.lottery.enabled === false) throw new HttpError(403, '限时抽奖暂未开放')
        const current = data.customers.find((item) => item.id === customer.id)
        resetDaily(current)
        if (current.lottery.draws >= Number(data.lottery.dailyLimit || 0)) throw new HttpError(409, '今日抽奖次数已用完')
        current.lottery.draws += 1
        const prizes = data.lottery.prizes || []
        if (!prizes.length) throw new HttpError(400, '奖池暂未配置')
        const totalWeight = prizes.reduce((sum, prize) => sum + Math.max(0, Number(prize.weight ?? 1)), 0)
        let cursor = Math.random() * totalWeight
        let prize = prizes[prizes.length - 1]
        for (const entry of prizes) {
          cursor -= Math.max(0, Number(entry.weight ?? 1))
          if (cursor < 0) { prize = entry; break }
        }
        if (prize.type === 'score') current.score += Number(prize.value || 0)
        else if (prize.type === 'coupon') issueCoupon(current, data.coupons.find((entry) => entry.id === prize.value))
        else if (prize.type === 'seed') issueSeed(data, current)
        return { prize, lotteryLeft: Number(data.lottery.dailyLimit || 0) - current.lottery.draws }
      })
      return sendJson(response, 200, { ok: true, ...result })
    }

    throw new HttpError(404, '接口不存在')
  }

  async function serveStatic(request, response, url) {
    if (!['GET', 'HEAD'].includes(request.method || 'GET')) throw new HttpError(405, '请求方式不支持')
    let pathname
    try { pathname = decodeURIComponent(url.pathname) } catch { throw new HttpError(400, '资源路径不正确') }
    if (pathname === '/') pathname = '/index.html'
    else if (pathname === '/admin' || pathname === '/admin/') pathname = '/admin.html'
    const filePath = path.resolve(PUBLIC_DIR, `.${pathname}`)
    if (!filePath.startsWith(`${PUBLIC_DIR}${path.sep}`)) throw new HttpError(403, '资源路径不正确')
    let stat
    try { stat = await fs.promises.stat(filePath) } catch { throw new HttpError(404, '页面或资源不存在') }
    if (!stat.isFile()) throw new HttpError(404, '页面或资源不存在')
    response.writeHead(200, {
      'Content-Type': MIME_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': path.extname(filePath) === '.html' ? 'no-cache' : 'public, max-age=300',
      'X-Content-Type-Options': 'nosniff',
    })
    if (request.method === 'HEAD') return response.end()
    fs.createReadStream(filePath).pipe(response)
  }

  return async function handleRequest(request, response) {
    const url = new URL(request.url || '/', 'http://localhost')
    try {
      if (url.pathname.startsWith('/api/')) await handleApi(request, response, url)
      else await serveStatic(request, response, url)
    } catch (error) {
      if (response.headersSent) return response.destroy()
      const status = error instanceof HttpError ? error.status : 500
      if (status === 500) console.error(error)
      sendJson(response, status, { error: status === 500 ? '服务暂时不可用，请稍后重试' : error.message })
    }
  }
}

function createServer(options = {}) {
  return http.createServer(createRequestHandler(options))
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3000)
  const server = createServer()
  server.listen(port, '0.0.0.0', () => console.log(`花屿商城已启动：http://0.0.0.0:${port}`))
}

module.exports = { createRequestHandler, createServer }
