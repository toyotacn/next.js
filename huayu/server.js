'use strict'

const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const {
  Database,
  createCustomer,
  dateKey,
  productStock,
  roundMoney,
} = require('./lib/database')

const CUSTOMER_COOKIE = 'huayu_customer'
const ADMIN_COOKIE = 'huayu_admin'
const ORDER_STATUSES = ['待制作', '制作中', '配送中', '已完成']
const FEATURE_KEYS = [
  'compass',
  'care',
  'blindbox',
  'group',
  'seedSystem',
  'workshop',
  'game',
  'voiceCard',
  'traceCode',
  'lotteryEnabled',
  'newUser',
]

class HttpError extends Error {
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}

function fail(status, code, message) {
  throw new HttpError(status, code, message)
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function stringValue(value, label, maxLength = 200, allowEmpty = false) {
  if (typeof value !== 'string') fail(400, 'INVALID_INPUT', `${label}必须是字符串`)
  const result = value.trim()
  if (!allowEmpty && !result) fail(400, 'INVALID_INPUT', `${label}不能为空`)
  if (result.length > maxLength) {
    fail(400, 'INVALID_INPUT', `${label}不能超过${maxLength}个字符`)
  }
  return result
}

function numberValue(value, label, options = {}) {
  const { integer = false, min = 0, max = Number.MAX_SAFE_INTEGER } = options
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    fail(400, 'INVALID_NUMBER', `${label}必须是有限数值`)
  }
  if (integer && !Number.isInteger(value)) {
    fail(400, 'INVALID_NUMBER', `${label}必须是整数`)
  }
  if (value < min || value > max) {
    fail(400, 'INVALID_NUMBER', `${label}必须在${min}到${max}之间`)
  }
  return value
}

function booleanValue(value, label) {
  if (typeof value !== 'boolean') fail(400, 'INVALID_INPUT', `${label}必须是布尔值`)
  return value
}

function timeValue(value, label) {
  if (typeof value !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    fail(400, 'INVALID_TIME', `${label}必须是HH:MM格式`)
  }
  return value
}

function productStatus(value) {
  if (value === '上架' || value === 'active' || value === 'on') return '上架'
  if (value === '下架' || value === 'inactive' || value === 'off') return '下架'
  fail(400, 'INVALID_STATUS', '商品状态只能是上架或下架')
}

function bannerStatus(value) {
  if (value === 'active' || value === '启用' || value === '上架' || value === '显示') return 'active'
  if (value === 'inactive' || value === '停用' || value === '下架' || value === '隐藏') return 'inactive'
  fail(400, 'INVALID_STATUS', '轮播状态只能是显示或隐藏')
}

function couponStatus(value) {
  if (value === 'active' || value === '启用' || value === '进行中') return 'active'
  if (value === 'inactive' || value === '停用') return 'inactive'
  fail(400, 'INVALID_STATUS', '优惠券状态只能是进行中或停用')
}

function randomId(prefix) {
  return `${prefix}-${crypto.randomUUID()}`
}

function parseCookies(header = '') {
  const cookies = {}
  for (const part of header.split(';')) {
    const separator = part.indexOf('=')
    if (separator < 0) continue
    const key = part.slice(0, separator).trim()
    const value = part.slice(separator + 1).trim()
    if (key) cookies[key] = value
  }
  return cookies
}

function cookieHeader(name, value, maxAge) {
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`
}

function secureEqual(left, right) {
  const a = Buffer.from(left)
  const b = Buffer.from(right)
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

function viewProduct(product, data) {
  return {
    ...product,
    recipes: { ...product.recipes },
    recipe: { ...product.recipes },
    stock: productStock(product, data.inventory),
  }
}

function customerCoupon(claim, coupon, now = new Date()) {
  const expired = new Date(claim.expiresAt).getTime() < now.getTime()
  return {
    id: coupon.id,
    title: coupon.title,
    amount: coupon.amount,
    threshold: coupon.threshold,
    tag: coupon.tag,
    status: expired && !claim.used ? 'expired' : coupon.status,
    instanceId: claim.instanceId,
    used: Boolean(claim.used),
    claimedAt: claim.claimedAt,
    expiresAt: claim.expiresAt,
  }
}

function validateRecipes(recipes, data) {
  if (!isObject(recipes)) fail(400, 'INVALID_RECIPE', 'recipes必须是花材用量对象')
  const entries = Object.entries(recipes)
  if (entries.length === 0 || entries.length > 50) {
    fail(400, 'INVALID_RECIPE', '每款商品必须配置1到50种花材')
  }
  const result = {}
  for (const [id, amount] of entries) {
    if (!data.inventory.some((item) => item.id === id)) {
      fail(400, 'INVALID_RECIPE', `花材${id}不存在`)
    }
    result[id] = numberValue(amount, `花材${id}用量`, { min: 0.001, max: 10000 })
  }
  return result
}

function validateProductInput(body, data, existing = null) {
  if (!existing && (!body.name || !body.category || body.price === undefined || !body.recipes)) {
    fail(400, 'INVALID_PRODUCT', '新建商品需要name、category、price和recipes')
  }
  const product = existing ? { ...existing } : {
    id: randomId('product'),
    name: '',
    category: '',
    price: 0,
    marketPrice: 0,
    status: '上架',
    image: '/assets/products/mixed.jpg',
    description: '',
    tags: [],
    recipes: {},
  }

  if (body.name !== undefined) product.name = stringValue(body.name, '商品名称', 80)
  if (body.category !== undefined) product.category = stringValue(body.category, '商品类别', 40)
  if (body.price !== undefined) product.price = numberValue(body.price, '商品价格', { max: 1000000 })
  if (body.marketPrice !== undefined) {
    product.marketPrice = numberValue(body.marketPrice, '商品划线价', { max: 1000000 })
  } else if (!existing) {
    product.marketPrice = product.price
  }
  if (body.status !== undefined) product.status = productStatus(body.status)
  if (body.image !== undefined) product.image = stringValue(body.image, '商品图片', 500)
  if (body.description !== undefined) {
    product.description = stringValue(body.description, '商品描述', 1000, true)
  }
  if (body.tags !== undefined) {
    if (!Array.isArray(body.tags) || body.tags.length > 20) {
      fail(400, 'INVALID_PRODUCT', 'tags必须是最多20项的数组')
    }
    product.tags = body.tags.map((tag) => stringValue(tag, '商品标签', 30))
  }
  if (body.recipes !== undefined) product.recipes = validateRecipes(body.recipes, data)
  return product
}

function validateCouponInput(body, existing = null) {
  if (!existing && (!body.title || body.amount === undefined || body.threshold === undefined)) {
    fail(400, 'INVALID_COUPON', '新建优惠券需要title、amount和threshold')
  }
  const coupon = existing ? { ...existing } : {
    id: randomId('coupon'),
    title: '',
    amount: 0,
    threshold: 0,
    tag: '通用',
    status: 'active',
    validDays: 30,
    total: null,
  }
  if (body.title !== undefined) coupon.title = stringValue(body.title, '优惠券标题', 80)
  if (body.amount !== undefined) coupon.amount = numberValue(body.amount, '优惠金额', { min: 0.01, max: 100000 })
  if (body.threshold !== undefined) coupon.threshold = numberValue(body.threshold, '使用门槛', { max: 1000000 })
  if (body.tag !== undefined) coupon.tag = stringValue(body.tag, '优惠券标签', 30, true)
  if (body.status !== undefined) coupon.status = couponStatus(body.status)
  if (body.validDays !== undefined) {
    coupon.validDays = numberValue(body.validDays, '有效天数', { integer: true, min: 1, max: 3650 })
  }
  if (body.total !== undefined) {
    coupon.total = body.total === null
      ? null
      : numberValue(body.total, '发放总量', { integer: true, min: 1, max: 100000000 })
  }
  return coupon
}

function validateBannerInput(body, data, existing = null) {
  if (!existing && (!body.title || !body.image)) {
    fail(400, 'INVALID_BANNER', '新建轮播需要title和image')
  }
  const banner = existing ? { ...existing } : {
    id: randomId('banner'),
    title: '',
    subtitle: '',
    image: '',
    productId: '',
    status: 'active',
  }
  if (body.title !== undefined) banner.title = stringValue(body.title, '轮播标题', 100)
  if (body.subtitle !== undefined) banner.subtitle = stringValue(body.subtitle, '轮播副标题', 200, true)
  if (body.image !== undefined) banner.image = stringValue(body.image, '轮播图片', 500)
  if (body.productId !== undefined) {
    banner.productId = stringValue(body.productId, '关联商品', 100, true)
    if (banner.productId && !data.products.some((product) => product.id === banner.productId)) {
      fail(400, 'INVALID_BANNER', '关联商品不存在')
    }
  }
  if (body.status !== undefined) banner.status = bannerStatus(body.status)
  return banner
}

function grantSeed(data, customer) {
  if (!Array.isArray(data.seedTypes) || data.seedTypes.length === 0) return null
  const type = data.seedTypes[crypto.randomInt(data.seedTypes.length)]
  const seed = {
    id: randomId('seed'),
    name: type.name,
    typeId: type.id,
    plantedAt: null,
    readyAt: null,
    harvested: false,
  }
  customer.seeds.push(seed)
  return seed
}

function grantCoupon(data, customer, couponId, now = new Date()) {
  const coupon = data.coupons.find((item) => item.id === couponId)
  if (!coupon) return null
  const claimedAt = now.toISOString()
  const claim = {
    instanceId: randomId('coupon-instance'),
    couponId,
    claimedAt,
    expiresAt: new Date(now.getTime() + coupon.validDays * 86400000).toISOString(),
    used: false,
    usedAt: null,
    orderId: null,
  }
  customer.couponClaims.push(claim)
  return customerCoupon(claim, coupon, now)
}

function requiredMaterials(data, cart) {
  if (!Array.isArray(cart) || cart.length === 0) {
    fail(409, 'EMPTY_CART', '购物车为空')
  }
  const required = {}
  for (const item of cart) {
    const product = data.products.find((entry) => entry.id === item.productId)
    if (!product || product.status !== '上架') {
      fail(409, 'PRODUCT_UNAVAILABLE', '购物车中存在已下架商品')
    }
    if (product.category === '盲盒' && !data.features.blindbox) {
      fail(409, 'FEATURE_DISABLED', '余花盲盒玩法未开启')
    }
    numberValue(item.quantity, '商品数量', { integer: true, min: 1, max: 99 })
    for (const [inventoryId, amount] of Object.entries(product.recipes)) {
      required[inventoryId] = (required[inventoryId] || 0) + amount * item.quantity
    }
  }
  for (const [inventoryId, amount] of Object.entries(required)) {
    const material = data.inventory.find((entry) => entry.id === inventoryId)
    if (!material || material.stock - material.sold < amount) {
      const name = material ? material.name : inventoryId
      fail(409, 'INSUFFICIENT_STOCK', `${name}库存不足，无法完成当前购物车需求`)
    }
  }
  return required
}

function businessIsOpen(delivery, now = new Date()) {
  if (!delivery.acceptOrders) return false
  const [openHour, openMinute] = delivery.bizOpen.split(':').map(Number)
  const [closeHour, closeMinute] = delivery.bizClose.split(':').map(Number)
  const open = openHour * 60 + openMinute
  const close = closeHour * 60 + closeMinute
  const current = now.getHours() * 60 + now.getMinutes()
  if (open === close) return true
  return open < close
    ? current >= open && current <= close
    : current >= open || current <= close
}

function calculateDeliveryFee(delivery, method, distance) {
  if (method === 'pickup') return 0
  return roundMoney(Math.max(0, Math.ceil(distance - delivery.radius)) * delivery.perKm)
}

function analyticsFor(data, now = new Date()) {
  const today = dateKey(now)
  const todayOrders = data.orders.filter((order) => dateKey(order.createdAt) === today)
  const paidOrders = data.orders.filter((order) => order.paymentStatus === 'paid')
  const todayPaid = paidOrders.filter((order) => dateKey(order.createdAt) === today)
  const todaySales = roundMoney(todayPaid.reduce((sum, order) => sum + order.total, 0))
  const statusCounts = Object.fromEntries(ORDER_STATUSES.map((status) => [status, 0]))
  for (const order of data.orders) {
    if (Object.hasOwn(statusCounts, order.status)) statusCounts[order.status] += 1
  }

  const categorySales = {}
  for (const order of paidOrders) {
    for (const item of order.items) {
      if (!categorySales[item.category]) {
        categorySales[item.category] = { category: item.category, quantity: 0, sales: 0 }
      }
      categorySales[item.category].quantity += item.quantity
      categorySales[item.category].sales = roundMoney(
        categorySales[item.category].sales + item.unitPrice * item.quantity
      )
    }
  }

  const orderCounts = new Map()
  for (const order of paidOrders) {
    orderCounts.set(order.customerId, (orderCounts.get(order.customerId) || 0) + 1)
  }
  const payingCustomers = orderCounts.size
  const repeatCustomers = [...orderCounts.values()].filter((count) => count > 1).length

  return {
    todayOrders: todayOrders.length,
    todaySales,
    averageOrderValue: todayPaid.length ? roundMoney(todaySales / todayPaid.length) : 0,
    statusCounts,
    categorySales,
    repeatPurchaseRate: payingCustomers
      ? roundMoney((repeatCustomers / payingCustomers) * 100)
      : 0,
    payingCustomers,
    repeatCustomers,
    lowInventory: data.inventory
      .filter((item) => item.stock - item.sold <= item.warning)
      .map((item) => ({ ...item, available: item.stock - item.sold })),
  }
}

function buildStore(data, customer) {
  const now = new Date()
  const gamePlays = customer.game.date === dateKey(now) ? customer.game.plays : 0
  const lotteryDraws = customer.lottery.date === dateKey(now) ? customer.lottery.draws : 0
  return {
    products: data.products
      .filter((product) => product.status === '上架')
      .map((product) => viewProduct(product, data)),
    banners: data.banners.filter((banner) => banner.status === 'active'),
    features: data.features,
    coupons: data.coupons.filter((coupon) => coupon.status === 'active'),
    customerCoupons: customer.couponClaims
      .map((claim) => {
        const coupon = data.coupons.find((item) => item.id === claim.couponId)
        return coupon ? customerCoupon(claim, coupon, now) : null
      })
      .filter(Boolean),
    cart: customer.cart.map((item) => ({
      productId: item.productId,
      quantity: item.quantity,
      note: item.note,
    })),
    orders: data.orders.filter((order) => order.customerId === customer.id),
    profile: customer.profile,
    seeds: customer.seeds,
    flowers: customer.flowers,
    crafts: customer.crafts,
    score: customer.score,
    gameLeft: Math.max(0, data.gameConfig.dailyLimit - gamePlays),
    lotteryLeft: Math.max(0, data.lottery.dailyLimit - lotteryDraws),
    gameConfig: data.gameConfig,
    lottery: {
      enabled: data.lottery.enabled,
      dailyLimit: data.lottery.dailyLimit,
      prizes: data.lottery.prizes.map((prize) => ({
        id: prize.id,
        name: prize.name,
        type: prize.type,
        value: prize.value,
      })),
    },
    settings: data.settings,
    seedTypes: data.seedTypes,
    workshopTemplates: data.workshopTemplates,
    serverTime: now.toISOString(),
  }
}

async function readJsonBody(request) {
  const chunks = []
  let size = 0
  let tooLarge = false
  for await (const chunk of request) {
    size += chunk.length
    if (size > 1024 * 1024) {
      tooLarge = true
    } else {
      chunks.push(chunk)
    }
  }
  if (tooLarge) fail(413, 'BODY_TOO_LARGE', 'JSON请求体不能超过1MB')
  if (chunks.length === 0) return {}
  let body
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    fail(400, 'INVALID_JSON', '请求体不是有效的JSON')
  }
  if (!isObject(body)) fail(400, 'INVALID_JSON', 'JSON请求体必须是对象')
  return body
}

function createAppServer(options = {}) {
  const dataFile = options.dataFile || process.env.DATA_FILE || path.join(__dirname, 'data', 'database.json')
  const publicDirectory = path.resolve(options.publicDir || path.join(__dirname, 'public'))
  const database = options.database || new Database(dataFile)
  const adminUsername = process.env.ADMIN_USERNAME || 'admin'
  const adminPassword = process.env.ADMIN_PASSWORD || 'huayu2026'
  const customerSessions = new Map()
  const adminSessions = new Map()
  database.ready.catch(() => {})

  function sendJson(response, status, payload, cookies = []) {
    const body = JSON.stringify(payload)
    const headers = {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(body),
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    }
    if (cookies.length) headers['Set-Cookie'] = cookies
    response.writeHead(status, headers)
    response.end(body)
  }

  async function customerContext(request, cookies) {
    const token = parseCookies(request.headers.cookie)[CUSTOMER_COOKIE]
    let customerId = token && customerSessions.get(token)
    const data = await database.snapshot()
    if (!customerId && token) {
      customerId = Object.values(data.customers).find((customer) => customer.sessionToken === token)?.id
      if (customerId) customerSessions.set(token, customerId)
    }
    if (!customerId || !data.customers[customerId]) {
      customerId = randomId('customer')
      const sessionToken = crypto.randomBytes(32).toString('hex')
      await database.transact((draft) => {
        const customer = createCustomer(customerId)
        customer.sessionToken = sessionToken
        draft.customers[customerId] = customer
      })
      customerSessions.set(sessionToken, customerId)
      cookies.push(cookieHeader(CUSTOMER_COOKIE, sessionToken, 30 * 86400))
    }
    return customerId
  }

  function requireAdmin(request) {
    const token = parseCookies(request.headers.cookie)[ADMIN_COOKIE]
    const session = token && adminSessions.get(token)
    if (!session) fail(401, 'ADMIN_UNAUTHORIZED', '请先登录管理员账号')
    return session
  }

  async function handleApi(request, response, url, cookies) {
    const method = request.method
    const pathname = url.pathname

    if (method === 'GET' && pathname === '/api/health') {
      return sendJson(response, 200, { ok: true }, cookies)
    }

    if (method === 'POST' && pathname === '/api/admin/login') {
      const body = await readJsonBody(request)
      if (typeof body.username !== 'string' || typeof body.password !== 'string') {
        fail(400, 'INVALID_LOGIN', 'username和password必须是字符串')
      }
      if (!secureEqual(body.username, adminUsername) || !secureEqual(body.password, adminPassword)) {
        fail(401, 'INVALID_CREDENTIALS', '管理员账号或密码错误')
      }
      const token = crypto.randomBytes(32).toString('hex')
      adminSessions.set(token, { username: adminUsername, createdAt: Date.now() })
      cookies.push(cookieHeader(ADMIN_COOKIE, token, 12 * 3600))
      return sendJson(response, 200, { ok: true, admin: { username: adminUsername } }, cookies)
    }

    if (method === 'POST' && pathname === '/api/admin/logout') {
      const token = parseCookies(request.headers.cookie)[ADMIN_COOKIE]
      if (token) adminSessions.delete(token)
      cookies.push(cookieHeader(ADMIN_COOKIE, '', 0))
      return sendJson(response, 200, { ok: true }, cookies)
    }

    if (pathname.startsWith('/api/admin/')) {
      requireAdmin(request)
      const body = ['POST', 'PATCH', 'PUT'].includes(method) ? await readJsonBody(request) : {}

      if (method === 'GET' && pathname === '/api/admin/state') {
        const data = await database.snapshot()
        return sendJson(response, 200, {
          products: data.products.map((product) => viewProduct(product, data)),
          inventory: data.inventory.map((item) => ({ ...item, available: item.stock - item.sold })),
          orders: data.orders,
          coupons: data.coupons,
          banners: data.banners,
          features: data.features,
          settings: data.settings,
          seedTypes: data.seedTypes,
          workshopTemplates: data.workshopTemplates,
          lottery: data.lottery,
          gameConfig: data.gameConfig,
          analytics: analyticsFor(data),
        }, cookies)
      }

      if (method === 'POST' && pathname === '/api/admin/products') {
        const product = await database.transact((draft) => {
          const created = validateProductInput(body, draft)
          draft.products.push(created)
          return viewProduct(created, draft)
        })
        return sendJson(response, 200, product, cookies)
      }

      const productMatch = pathname.match(/^\/api\/admin\/products\/([^/]+)$/)
      if (productMatch && method === 'PATCH') {
        const product = await database.transact((draft) => {
          const index = draft.products.findIndex((item) => item.id === productMatch[1])
          if (index < 0) fail(404, 'NOT_FOUND', '商品不存在')
          draft.products[index] = validateProductInput(body, draft, draft.products[index])
          return viewProduct(draft.products[index], draft)
        })
        return sendJson(response, 200, product, cookies)
      }
      if (productMatch && method === 'DELETE') {
        const product = await database.transact((draft) => {
          const item = draft.products.find((entry) => entry.id === productMatch[1])
          if (!item) fail(404, 'NOT_FOUND', '商品不存在')
          item.status = '下架'
          return viewProduct(item, draft)
        })
        return sendJson(response, 200, product, cookies)
      }

      const inventoryMatch = pathname.match(/^\/api\/admin\/inventory\/([^/]+)$/)
      if (inventoryMatch && (method === 'PATCH' || method === 'POST')) {
        const inventory = await database.transact((draft) => {
          const item = draft.inventory.find((entry) => entry.id === inventoryMatch[1])
          if (!item) fail(404, 'NOT_FOUND', '花材不存在')
          if (body.stock !== undefined) {
            const stock = numberValue(body.stock, '花材库存', { integer: true, min: 0, max: 100000000 })
            if (stock < item.sold) fail(400, 'INVALID_STOCK', '库存总量不能小于已售用量')
            item.stock = stock
          }
          if (body.warning !== undefined) {
            item.warning = numberValue(body.warning, '预警库存', { integer: true, min: 0, max: 100000000 })
          }
          if (body.supplier !== undefined) item.supplier = stringValue(body.supplier, '供应商', 200, true)
          return { ...item, available: item.stock - item.sold }
        })
        return sendJson(response, 200, inventory, cookies)
      }

      const orderMatch = pathname.match(/^\/api\/admin\/orders\/([^/]+)$/)
      if (orderMatch && method === 'PATCH') {
        if (!ORDER_STATUSES.includes(body.status)) {
          fail(400, 'INVALID_STATUS', `订单状态只能是${ORDER_STATUSES.join('、')}`)
        }
        const order = await database.transact((draft) => {
          const item = draft.orders.find((entry) => entry.id === orderMatch[1])
          if (!item) fail(404, 'NOT_FOUND', '订单不存在')
          item.status = body.status
          return item
        })
        return sendJson(response, 200, order, cookies)
      }

      if (method === 'PATCH' && pathname === '/api/admin/features') {
        if (!isObject(body.features)) fail(400, 'INVALID_INPUT', 'features必须是对象')
        const features = await database.transact((draft) => {
          for (const key of FEATURE_KEYS) {
            if (body.features[key] !== undefined) {
              draft.features[key] = booleanValue(body.features[key], `features.${key}`)
            }
          }
          return draft.features
        })
        return sendJson(response, 200, { ok: true, features }, cookies)
      }

      if (method === 'PATCH' && pathname === '/api/admin/settings') {
        const settingsBody = body.settings === undefined ? body : body.settings
        if (!isObject(settingsBody)) fail(400, 'INVALID_INPUT', 'settings必须是对象')
        const settings = await database.transact((draft) => {
          if (settingsBody.store !== undefined) {
            if (!isObject(settingsBody.store)) fail(400, 'INVALID_INPUT', 'settings.store必须是对象')
            for (const key of ['name', 'phone', 'address', 'visitTitle', 'visitSubtitle']) {
              if (settingsBody.store[key] !== undefined) {
                draft.settings.store[key] = stringValue(settingsBody.store[key], `settings.store.${key}`, 200)
              }
            }
            for (const key of ['storefrontImage', 'workshopImage']) {
              if (settingsBody.store[key] !== undefined) {
                draft.settings.store[key] = stringValue(settingsBody.store[key], `settings.store.${key}`, 500)
              }
            }
            if (settingsBody.store.lng !== undefined) {
              draft.settings.store.lng = numberValue(settingsBody.store.lng, '门店经度', { min: -180, max: 180 })
            }
            if (settingsBody.store.lat !== undefined) {
              draft.settings.store.lat = numberValue(settingsBody.store.lat, '门店纬度', { min: -90, max: 90 })
            }
          }
          if (settingsBody.delivery !== undefined) {
            if (!isObject(settingsBody.delivery)) fail(400, 'INVALID_INPUT', 'settings.delivery必须是对象')
            for (const key of ['radius', 'perKm']) {
              if (settingsBody.delivery[key] !== undefined) {
                draft.settings.delivery[key] = numberValue(settingsBody.delivery[key], `配送${key}`, { max: 100000 })
              }
            }
            for (const key of ['timeStart', 'timeEnd', 'bizOpen', 'bizClose']) {
              if (settingsBody.delivery[key] !== undefined) {
                draft.settings.delivery[key] = timeValue(settingsBody.delivery[key], `配送${key}`)
              }
            }
            if (settingsBody.delivery.acceptOrders !== undefined) {
              draft.settings.delivery.acceptOrders = booleanValue(
                settingsBody.delivery.acceptOrders,
                '接单状态'
              )
            }
          }
          return draft.settings
        })
        return sendJson(response, 200, settings, cookies)
      }

      if (method === 'POST' && pathname === '/api/admin/coupons') {
        const coupon = await database.transact((draft) => {
          const created = validateCouponInput(body)
          draft.coupons.push(created)
          return created
        })
        return sendJson(response, 200, coupon, cookies)
      }
      const couponMatch = pathname.match(/^\/api\/admin\/coupons\/([^/]+)$/)
      if (couponMatch && method === 'PATCH') {
        const coupon = await database.transact((draft) => {
          const index = draft.coupons.findIndex((item) => item.id === couponMatch[1])
          if (index < 0) fail(404, 'NOT_FOUND', '优惠券不存在')
          draft.coupons[index] = validateCouponInput(body, draft.coupons[index])
          return draft.coupons[index]
        })
        return sendJson(response, 200, coupon, cookies)
      }

      if (method === 'POST' && pathname === '/api/admin/banners') {
        const banner = await database.transact((draft) => {
          const created = validateBannerInput(body, draft)
          draft.banners.push(created)
          return created
        })
        return sendJson(response, 200, banner, cookies)
      }
      const bannerMatch = pathname.match(/^\/api\/admin\/banners\/([^/]+)$/)
      if (bannerMatch && method === 'PATCH') {
        const banner = await database.transact((draft) => {
          const index = draft.banners.findIndex((item) => item.id === bannerMatch[1])
          if (index < 0) fail(404, 'NOT_FOUND', '轮播不存在')
          draft.banners[index] = validateBannerInput(body, draft, draft.banners[index])
          return draft.banners[index]
        })
        return sendJson(response, 200, banner, cookies)
      }

      if (method === 'PATCH' && pathname === '/api/admin/marketing') {
        const marketing = await database.transact((draft) => {
          if (body.gameConfig !== undefined) {
            if (!isObject(body.gameConfig)) fail(400, 'INVALID_INPUT', 'gameConfig必须是对象')
            if (body.gameConfig.enabled !== undefined) {
              draft.gameConfig.enabled = booleanValue(body.gameConfig.enabled, '游戏开关')
            }
            for (const key of ['duration', 'dailyLimit', 'maxScore']) {
              if (body.gameConfig[key] !== undefined) {
                draft.gameConfig[key] = numberValue(body.gameConfig[key], `游戏${key}`, {
                  integer: true,
                  min: key === 'dailyLimit' ? 0 : 1,
                  max: key === 'duration' ? 86400 : 100000000,
                })
              }
            }
          }
          if (body.lottery !== undefined) {
            if (!isObject(body.lottery)) fail(400, 'INVALID_INPUT', 'lottery必须是对象')
            if (body.lottery.enabled !== undefined) {
              draft.lottery.enabled = booleanValue(body.lottery.enabled, '抽奖开关')
            }
            if (body.lottery.dailyLimit !== undefined) {
              draft.lottery.dailyLimit = numberValue(body.lottery.dailyLimit, '每日抽奖次数', {
                integer: true,
                min: 0,
                max: 10000,
              })
            }
            if (body.lottery.prizes !== undefined) {
              if (!Array.isArray(body.lottery.prizes) || body.lottery.prizes.length === 0) {
                fail(400, 'INVALID_LOTTERY', 'prizes必须是非空数组')
              }
              draft.lottery.prizes = body.lottery.prizes.map((prize) => {
                if (!isObject(prize)) fail(400, 'INVALID_LOTTERY', '奖项必须是对象')
                const type = prize.type
                if (!['score', 'coupon', 'seed', 'none'].includes(type)) {
                  fail(400, 'INVALID_LOTTERY', '奖项type无效')
                }
                const value = type === 'score'
                  ? numberValue(prize.value, '积分奖项数值', { max: 100000000 })
                  : type === 'coupon'
                    ? stringValue(prize.value, '优惠券奖项', 100)
                    : type === 'none' ? 0 : ''
                if (type === 'coupon' && !draft.coupons.some((coupon) => coupon.id === value)) {
                  fail(400, 'INVALID_LOTTERY', '奖项关联的优惠券不存在')
                }
                return {
                  id: prize.id === undefined ? randomId('prize') : stringValue(prize.id, '奖项id', 100),
                  name: stringValue(prize.name, '奖项名称', 100),
                  type,
                  value,
                  weight: numberValue(prize.weight, '奖项权重', { integer: true, min: 1, max: 1000000 }),
                }
              })
            }
          }
          if (body.seedTypes !== undefined) {
            if (!Array.isArray(body.seedTypes) || body.seedTypes.length === 0) {
              fail(400, 'INVALID_SEEDS', 'seedTypes必须是非空数组')
            }
            const ids = new Set()
            draft.seedTypes = body.seedTypes.map((seed) => {
              if (!isObject(seed)) fail(400, 'INVALID_SEEDS', '种子类型必须是对象')
              const id = stringValue(seed.id, '种子id', 100)
              if (ids.has(id)) fail(400, 'INVALID_SEEDS', '种子id不能重复')
              ids.add(id)
              return {
                id,
                name: stringValue(seed.name, '种子名称', 100),
                growthMinutes: numberValue(seed.growthMinutes, '生长周期', { min: 0.001, max: 5256000 }),
                flowerName: stringValue(seed.flowerName, '花朵名称', 100),
                score: numberValue(seed.score, '收获积分', { max: 100000000 }),
              }
            })
          }
          if (body.workshopTemplates !== undefined) {
            if (!Array.isArray(body.workshopTemplates)) {
              fail(400, 'INVALID_WORKSHOP', 'workshopTemplates必须是数组')
            }
            const ids = new Set()
            draft.workshopTemplates = body.workshopTemplates.map((template) => {
              if (!isObject(template)) fail(400, 'INVALID_WORKSHOP', '工坊模板必须是对象')
              const id = stringValue(template.id, '模板id', 100)
              if (ids.has(id)) fail(400, 'INVALID_WORKSHOP', '模板id不能重复')
              ids.add(id)
              return {
                id,
                name: stringValue(template.name, '模板名称', 100),
                description: stringValue(template.description || '', '模板描述', 500, true),
                requiredFlowers: numberValue(template.requiredFlowers, '所需花朵', {
                  integer: true,
                  min: 1,
                  max: 1000,
                }),
                costScore: numberValue(template.costScore, '所需积分', { max: 100000000 }),
              }
            })
          }
          return {
            lottery: draft.lottery,
            gameConfig: draft.gameConfig,
            seedTypes: draft.seedTypes,
            workshopTemplates: draft.workshopTemplates,
          }
        })
        return sendJson(response, 200, { ok: true, ...marketing }, cookies)
      }

      fail(404, 'NOT_FOUND', '管理接口不存在')
    }

    const publicCustomerRoute =
      pathname === '/api/store' ||
      pathname === '/api/cart' ||
      pathname === '/api/orders' ||
      pathname === '/api/games/play' ||
      pathname === '/api/lottery/draw' ||
      pathname === '/api/garden/plant' ||
      pathname === '/api/garden/harvest' ||
      pathname === '/api/workshop/craft' ||
      /^\/api\/coupons\/[^/]+\/claim$/.test(pathname)
    const customerId = publicCustomerRoute ? await customerContext(request, cookies) : null
    const body = publicCustomerRoute && method === 'POST' ? await readJsonBody(request) : {}

    if (method === 'GET' && pathname === '/api/store') {
      const data = await database.snapshot()
      return sendJson(response, 200, buildStore(data, data.customers[customerId]), cookies)
    }

    if (method === 'POST' && pathname === '/api/cart') {
      const quantity = numberValue(body.quantity, '商品数量', { integer: true, min: 0, max: 99 })
      const productId = stringValue(body.productId, '商品ID', 100)
      const note = body.note === undefined ? '' : stringValue(body.note, '购物车备注', 300, true)
      await database.transact((draft) => {
        const customer = draft.customers[customerId]
        const product = draft.products.find((item) => item.id === productId)
        if (!product) fail(404, 'NOT_FOUND', '商品不存在')
        if (quantity > 0 && product.status !== '上架') {
          fail(409, 'PRODUCT_UNAVAILABLE', '商品已下架，不能加入购物车')
        }
        const index = customer.cart.findIndex((item) => item.productId === productId)
        if (quantity === 0) {
          if (index >= 0) customer.cart.splice(index, 1)
          return
        }
        const item = { productId, quantity, note }
        if (index >= 0) customer.cart[index] = item
        else customer.cart.push(item)
        requiredMaterials(draft, customer.cart)
      })
      return sendJson(response, 200, { ok: true }, cookies)
    }

    const claimMatch = pathname.match(/^\/api\/coupons\/([^/]+)\/claim$/)
    if (method === 'POST' && claimMatch) {
      const result = await database.transact((draft) => {
        const customer = draft.customers[customerId]
        const coupon = draft.coupons.find((item) => item.id === claimMatch[1])
        if (!coupon) fail(404, 'NOT_FOUND', '优惠券不存在')
        if (coupon.status !== 'active') fail(409, 'COUPON_UNAVAILABLE', '优惠券当前不可领取')
        const claims = Object.values(draft.customers).flatMap((entry) => entry.couponClaims)
        if (coupon.total !== null && claims.filter((claim) => claim.couponId === coupon.id).length >= coupon.total) {
          fail(409, 'COUPON_EXHAUSTED', '优惠券已领完')
        }
        if (customer.couponClaims.some((claim) => claim.couponId === coupon.id && !claim.used)) {
          fail(409, 'COUPON_CLAIMED', '已领取该优惠券，请勿重复领取')
        }
        return grantCoupon(draft, customer, coupon.id)
      })
      return sendJson(response, 200, { ok: true, coupon: result }, cookies)
    }

    if (method === 'POST' && pathname === '/api/orders') {
      const ordererName = stringValue(body.ordererName, '订购人姓名', 50)
      const receiverName = stringValue(body.receiverName, '收花人姓名', 50)
      const ordererPhone = stringValue(body.ordererPhone, '订购人手机号', 20)
      const receiverPhone = stringValue(body.receiverPhone, '收花人手机号', 20)
      if (!/^1[3-9]\d{9}$/.test(ordererPhone) || !/^1[3-9]\d{9}$/.test(receiverPhone)) {
        fail(400, 'INVALID_PHONE', '请输入有效的11位手机号')
      }
      if (!['delivery', 'pickup'].includes(body.deliveryMethod)) {
        fail(400, 'INVALID_DELIVERY', 'deliveryMethod只能是delivery或pickup')
      }
      const distance = numberValue(body.distance, '配送距离', { min: 0, max: 100000 })
      const address = body.deliveryMethod === 'delivery'
        ? stringValue(body.address, '收货地址', 300)
        : body.address === undefined || body.address === ''
          ? '门店自提'
          : stringValue(body.address, '自提地址', 300)
      const note = body.note === undefined ? '' : stringValue(body.note, '订单备注', 500, true)
      const shipSlot = body.shipSlot === undefined ? '' : stringValue(body.shipSlot, '配送时段', 100, true)
      if (body.couponId !== undefined && body.couponId !== null && typeof body.couponId !== 'string') {
        fail(400, 'INVALID_COUPON', 'couponId必须是字符串或null')
      }

      const order = await database.transact((draft) => {
        const now = new Date()
        const delivery = draft.settings.delivery
        if (!businessIsOpen(delivery, now)) {
          fail(409, 'STORE_CLOSED', '当前未营业或已暂停接单')
        }
        const customer = draft.customers[customerId]
        const required = requiredMaterials(draft, customer.cart)
        const items = customer.cart.map((cartItem) => {
          const product = draft.products.find((item) => item.id === cartItem.productId)
          return {
            productId: product.id,
            name: product.name,
            quantity: cartItem.quantity,
            unitPrice: product.price,
            category: product.category,
          }
        })
        const subtotal = roundMoney(
          items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0)
        )
        const deliveryFee = calculateDeliveryFee(delivery, body.deliveryMethod, distance)
        let discount = 0
        let claim = null
        if (body.couponId) {
          claim = customer.couponClaims.find((entry) =>
            !entry.used && (entry.instanceId === body.couponId || entry.couponId === body.couponId)
          )
          if (!claim) fail(409, 'COUPON_UNAVAILABLE', '优惠券不存在或已使用')
          if (new Date(claim.expiresAt).getTime() < now.getTime()) {
            fail(409, 'COUPON_EXPIRED', '优惠券已过期')
          }
          const coupon = draft.coupons.find((entry) => entry.id === claim.couponId)
          if (!coupon || coupon.status !== 'active') fail(409, 'COUPON_UNAVAILABLE', '优惠券已停用')
          if (subtotal < coupon.threshold) {
            fail(409, 'COUPON_THRESHOLD', `订单商品金额满${coupon.threshold}元才能使用该券`)
          }
          discount = Math.min(subtotal, coupon.amount)
        }

        const id = `HY${Date.now()}${crypto.randomBytes(4).toString('hex').toUpperCase()}`
        const createdAt = now.toISOString()
        const created = {
          id,
          customerId,
          items,
          ordererName,
          ordererPhone,
          receiverName,
          receiverPhone,
          address,
          deliveryMethod: body.deliveryMethod,
          distance,
          subtotal,
          deliveryFee,
          discount: roundMoney(discount),
          total: roundMoney(subtotal + deliveryFee - discount),
          note,
          shipSlot,
          status: '待制作',
          paymentStatus: 'paid',
          createdAt,
        }
        for (const [inventoryId, amount] of Object.entries(required)) {
          const material = draft.inventory.find((item) => item.id === inventoryId)
          material.sold = roundMoney(material.sold + amount)
        }
        if (claim) {
          claim.used = true
          claim.usedAt = createdAt
          claim.orderId = id
        }
        customer.cart = []
        customer.profile.name = ordererName
        customer.profile.phone = ordererPhone
        draft.orders.unshift(created)
        grantSeed(draft, customer)
        grantCoupon(draft, customer, 'coupon-next', now)
        return created
      })
      return sendJson(response, 200, { order }, cookies)
    }

    if (method === 'POST' && pathname === '/api/games/play') {
      const playedScore = numberValue(body.score, '游戏得分', { integer: true, min: 0, max: 100000000 })
      const result = await database.transact((draft) => {
        if (!draft.features.game || !draft.gameConfig.enabled) {
          fail(409, 'FEATURE_DISABLED', '游戏功能未开启')
        }
        if (playedScore > draft.gameConfig.maxScore) {
          fail(400, 'INVALID_SCORE', `游戏得分不能超过${draft.gameConfig.maxScore}`)
        }
        const customer = draft.customers[customerId]
        const today = dateKey()
        if (customer.game.date !== today) customer.game = { date: today, plays: 0 }
        if (customer.game.plays >= draft.gameConfig.dailyLimit) {
          fail(409, 'DAILY_LIMIT', '今日游戏次数已用完')
        }
        customer.game.plays += 1
        customer.score += playedScore
        return {
          score: customer.score,
          gameLeft: Math.max(0, draft.gameConfig.dailyLimit - customer.game.plays),
        }
      })
      return sendJson(response, 200, { ok: true, ...result }, cookies)
    }

    if (method === 'POST' && pathname === '/api/lottery/draw') {
      const result = await database.transact((draft) => {
        if (!draft.features.lotteryEnabled || !draft.lottery.enabled) {
          fail(409, 'FEATURE_DISABLED', '抽奖功能未开启')
        }
        const customer = draft.customers[customerId]
        const today = dateKey()
        if (customer.lottery.date !== today) customer.lottery = { date: today, draws: 0 }
        if (customer.lottery.draws >= draft.lottery.dailyLimit) {
          fail(409, 'DAILY_LIMIT', '今日抽奖次数已用完')
        }
        const prizes = draft.lottery.prizes
        const totalWeight = prizes.reduce((sum, prize) => sum + prize.weight, 0)
        let cursor = crypto.randomInt(totalWeight)
        let prize = prizes[prizes.length - 1]
        for (const entry of prizes) {
          if (cursor < entry.weight) {
            prize = entry
            break
          }
          cursor -= entry.weight
        }
        customer.lottery.draws += 1
        if (prize.type === 'score') customer.score += prize.value
        if (prize.type === 'coupon') grantCoupon(draft, customer, prize.value)
        if (prize.type === 'seed') grantSeed(draft, customer)
        return {
          prize: { id: prize.id, name: prize.name, type: prize.type, value: prize.value },
          score: customer.score,
          lotteryLeft: Math.max(0, draft.lottery.dailyLimit - customer.lottery.draws),
        }
      })
      return sendJson(response, 200, { ok: true, ...result }, cookies)
    }

    if (method === 'POST' && pathname === '/api/garden/plant') {
      const seedId = stringValue(body.seedId, '种子ID', 100)
      const seed = await database.transact((draft) => {
        if (!draft.features.seedSystem) fail(409, 'FEATURE_DISABLED', '花园功能未开启')
        const item = draft.customers[customerId].seeds.find((entry) => entry.id === seedId)
        if (!item) fail(404, 'NOT_FOUND', '种子不存在')
        if (item.plantedAt || item.harvested) fail(409, 'SEED_PLANTED', '种子已种植或已收获')
        const type = draft.seedTypes.find((entry) => entry.id === item.typeId)
        if (!type) fail(409, 'SEED_UNAVAILABLE', '种子类型已停用')
        const plantedAt = new Date()
        item.plantedAt = plantedAt.toISOString()
        item.readyAt = new Date(plantedAt.getTime() + type.growthMinutes * 60000).toISOString()
        return item
      })
      return sendJson(response, 200, { ok: true, seed }, cookies)
    }

    if (method === 'POST' && pathname === '/api/garden/harvest') {
      const seedId = stringValue(body.seedId, '种子ID', 100)
      const result = await database.transact((draft) => {
        if (!draft.features.seedSystem) fail(409, 'FEATURE_DISABLED', '花园功能未开启')
        const customer = draft.customers[customerId]
        const seed = customer.seeds.find((entry) => entry.id === seedId)
        if (!seed) fail(404, 'NOT_FOUND', '种子不存在')
        if (!seed.plantedAt || seed.harvested) fail(409, 'SEED_NOT_GROWING', '种子尚未种植或已收获')
        if (Date.now() < new Date(seed.readyAt).getTime()) {
          fail(409, 'SEED_NOT_READY', '花朵尚未完成生长周期')
        }
        const type = draft.seedTypes.find((entry) => entry.id === seed.typeId)
        const flower = { id: randomId('flower'), name: type ? type.flowerName : seed.name }
        seed.harvested = true
        customer.flowers.push(flower)
        if (type) customer.score += type.score
        return { seed, flower, score: customer.score }
      })
      return sendJson(response, 200, { ok: true, ...result }, cookies)
    }

    if (method === 'POST' && pathname === '/api/workshop/craft') {
      const templateId = stringValue(body.templateId, '模板ID', 100)
      const result = await database.transact((draft) => {
        if (!draft.features.workshop) fail(409, 'FEATURE_DISABLED', '花艺工坊未开启')
        const template = draft.workshopTemplates.find((entry) => entry.id === templateId)
        if (!template) fail(404, 'NOT_FOUND', '工坊模板不存在')
        const customer = draft.customers[customerId]
        if (customer.flowers.length < template.requiredFlowers) {
          fail(409, 'NOT_ENOUGH_FLOWERS', '收藏的花朵数量不足')
        }
        if (customer.score < template.costScore) {
          fail(409, 'NOT_ENOUGH_SCORE', '积分不足')
        }
        customer.flowers.splice(0, template.requiredFlowers)
        customer.score -= template.costScore
        const craft = {
          id: randomId('craft'),
          templateId,
          name: template.name,
          createdAt: new Date().toISOString(),
        }
        customer.crafts.push(craft)
        const coupon = grantCoupon(draft, customer, 'coupon-craft')
        return { craft, flowers: customer.flowers, score: customer.score, coupon }
      })
      return sendJson(response, 200, { ok: true, ...result }, cookies)
    }

    fail(404, 'NOT_FOUND', '接口不存在')
  }

  async function serveStatic(request, response, url) {
    if (!['GET', 'HEAD'].includes(request.method)) {
      fail(405, 'METHOD_NOT_ALLOWED', '静态资源只支持GET和HEAD')
    }
    let pathname
    try {
      pathname = decodeURIComponent(url.pathname)
    } catch {
      fail(400, 'INVALID_PATH', '静态路径编码无效')
    }
    if (pathname.includes('\0') || pathname.split(/[\\/]+/).includes('..')) {
      fail(403, 'PATH_FORBIDDEN', '禁止访问该静态路径')
    }
    let filePath = path.resolve(publicDirectory, `.${pathname === '/' ? '/index.html' : pathname}`)
    if (filePath !== publicDirectory && !filePath.startsWith(`${publicDirectory}${path.sep}`)) {
      fail(403, 'PATH_FORBIDDEN', '禁止访问该静态路径')
    }
    let stat
    try {
      stat = await fs.promises.stat(filePath)
      if (stat.isDirectory()) {
        filePath = path.join(filePath, 'index.html')
        stat = await fs.promises.stat(filePath)
      }
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
        fail(404, 'NOT_FOUND', '静态资源不存在')
      }
      throw error
    }
    if (!stat.isFile()) fail(404, 'NOT_FOUND', '静态资源不存在')

    const mimeTypes = {
      '.html': 'text/html; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.js': 'text/javascript; charset=utf-8',
      '.mjs': 'text/javascript; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.svg': 'image/svg+xml',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.gif': 'image/gif',
      '.webp': 'image/webp',
      '.ico': 'image/x-icon',
      '.woff2': 'font/woff2',
    }
    response.writeHead(200, {
      'Content-Type': mimeTypes[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Content-Length': stat.size,
      'X-Content-Type-Options': 'nosniff',
    })
    if (request.method === 'HEAD') return response.end()
    const stream = fs.createReadStream(filePath)
    stream.on('error', () => response.destroy())
    stream.pipe(response)
  }

  const server = http.createServer(async (request, response) => {
    const cookies = []
    try {
      const url = new URL(request.url, 'http://localhost')
      if (url.pathname.startsWith('/api/')) {
        await handleApi(request, response, url, cookies)
      } else {
        await serveStatic(request, response, url)
      }
    } catch (error) {
      if (response.headersSent) return response.destroy()
      if (error instanceof HttpError) {
        sendJson(response, error.status, { ok: false, code: error.code, error: error.message }, cookies)
      } else {
        console.error('请求处理失败:', error.message)
        sendJson(response, 500, { ok: false, code: 'INTERNAL_ERROR', error: '服务端处理请求失败' }, cookies)
      }
    }
  })

  server.database = database
  return server
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3000)
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error('PORT必须是0到65535之间的整数')
  }
  const server = createAppServer()
  server.listen(port, '0.0.0.0', () => {
    console.log(`纯白·花屿服务已启动：http://localhost:${server.address().port}`)
  })
}

module.exports = { createAppServer }
