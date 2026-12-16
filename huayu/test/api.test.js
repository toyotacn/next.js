'use strict'

const { test, beforeEach, afterEach } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createAppServer } = require('../server')

let server
let baseUrl
let temporaryDirectory

class ApiClient {
  constructor() {
    this.cookies = new Map()
  }

  async request(pathname, options = {}) {
    const headers = { ...(options.headers || {}) }
    if (this.cookies.size) {
      headers.cookie = [...this.cookies.entries()].map(([key, value]) => `${key}=${value}`).join('; ')
    }
    const init = { method: options.method || 'GET', headers }
    if (options.body !== undefined) {
      headers['content-type'] = 'application/json'
      init.body = JSON.stringify(options.body)
    }
    const response = await fetch(`${baseUrl}${pathname}`, init)
    for (const cookie of response.headers.getSetCookie()) {
      const [pair, ...attributes] = cookie.split(';')
      const separator = pair.indexOf('=')
      const name = pair.slice(0, separator)
      const value = pair.slice(separator + 1)
      if (attributes.some((attribute) => attribute.trim().toLowerCase() === 'max-age=0')) {
        this.cookies.delete(name)
      } else {
        this.cookies.set(name, value)
      }
    }
    const data = await response.json()
    return { status: response.status, ok: response.ok, data }
  }

  async login() {
    const response = await this.request('/api/admin/login', {
      method: 'POST',
      body: { username: 'admin', password: 'huayu2026' },
    })
    assert.equal(response.status, 200)
    assert.equal(response.data.ok, true)
    assert.equal(response.data.admin.password, undefined)
    return response
  }
}

function localDateKey(value) {
  const date = new Date(value)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

const validOrder = {
  ordererName: '测试订购人',
  ordererPhone: '13800138000',
  receiverName: '测试收花人',
  receiverPhone: '13900139000',
  address: '测试市花园路6号',
  deliveryMethod: 'delivery',
  distance: 2,
  couponId: null,
  note: '集成测试订单',
  shipSlot: '14:00-16:00',
}

async function placeOrder(client, productId = 'g1', quantity = 1, overrides = {}) {
  await client.request('/api/store')
  const cart = await client.request('/api/cart', {
    method: 'POST',
    body: { productId, quantity, note: '测试购物车' },
  })
  assert.equal(cart.status, 200, JSON.stringify(cart.data))
  const response = await client.request('/api/orders', {
    method: 'POST',
    body: { ...validOrder, ...overrides },
  })
  assert.equal(response.status, 200, JSON.stringify(response.data))
  return response.data.order
}

beforeEach(async () => {
  temporaryDirectory = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'huayu-api-'))
  server = createAppServer({
    dataFile: path.join(temporaryDirectory, 'database.json'),
    publicDir: path.join(__dirname, '..', 'public'),
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  baseUrl = `http://127.0.0.1:${server.address().port}`
})

afterEach(async () => {
  if (server) {
    await new Promise((resolve) => {
      server.close(resolve)
      server.closeAllConnections()
    })
  }
  await fs.promises.rm(temporaryDirectory, { recursive: true, force: true })
})

test('健康检查与未授权后台访问', async () => {
  const client = new ApiClient()
  const health = await client.request('/api/health')
  assert.equal(health.status, 200)
  assert.deepEqual(health.data, { ok: true })

  const state = await client.request('/api/admin/state')
  assert.equal(state.status, 401)
  assert.equal(state.data.ok, false)
  assert.equal(state.data.code, 'ADMIN_UNAUTHORIZED')

  const update = await client.request('/api/admin/products/g1', {
    method: 'PATCH',
    body: { price: 1 },
  })
  assert.equal(update.status, 401)
})

test('前后台商品同源，且顾客会话及固定展示结构完整', async () => {
  const customer = new ApiClient()
  const admin = new ApiClient()
  await admin.login()
  const storeResponse = await customer.request('/api/store')
  assert.equal(storeResponse.status, 200)
  const store = storeResponse.data
  const state = (await admin.request('/api/admin/state')).data

  assert.equal(store.products.length, 6)
  assert.deepEqual(Object.keys(store.cart), [])
  assert.ok(customer.cookies.has('huayu_customer'))
  assert.equal(store.profile.id.length > 0, true)
  assert.equal(store.profile.name, '花屿顾客')
  assert.deepEqual(Object.keys(store.settings).sort(), ['delivery', 'store'])
  assert.equal(store.banners.length, 4)
  assert.ok(store.banners.every((banner) =>
    ['id', 'title', 'subtitle', 'image', 'productId', 'status'].every((key) => Object.hasOwn(banner, key))
  ))
  assert.ok(store.coupons.every((coupon) =>
    ['id', 'title', 'amount', 'threshold', 'tag', 'status'].every((key) => Object.hasOwn(coupon, key))
  ))
  assert.ok(store.flowers.every((flower) => Object.hasOwn(flower, 'id') && Object.hasOwn(flower, 'name')))

  for (const publicProduct of store.products) {
    const adminProduct = state.products.find((product) => product.id === publicProduct.id)
    assert.ok(adminProduct)
    assert.equal(publicProduct.price, adminProduct.price)
    assert.equal(publicProduct.marketPrice, adminProduct.marketPrice)
    assert.equal(publicProduct.stock, adminProduct.stock)
    assert.deepEqual(publicProduct.recipe, adminProduct.recipes)
    assert.equal(publicProduct.status, '上架')
  }
  const rose = state.inventory.find((item) => item.id === 'rose')
  const expectedStock = Math.floor(
    (rose.stock - rose.sold) / state.products.find((product) => product.id === 'g1').recipes.rose
  )
  assert.equal(store.products.find((product) => product.id === 'g1').stock, expectedStock)
})

test('下架商品从前台消失且不可加购', async () => {
  const customer = new ApiClient()
  const admin = new ApiClient()
  await admin.login()
  await customer.request('/api/store')

  const patched = await admin.request('/api/admin/products/g3', {
    method: 'PATCH',
    body: { status: '下架' },
  })
  assert.equal(patched.status, 200)
  assert.equal(patched.data.status, '下架')

  const added = await customer.request('/api/cart', {
    method: 'POST',
    body: { productId: 'g3', quantity: 1, note: '' },
  })
  assert.equal(added.status, 409)
  assert.equal(added.data.code, 'PRODUCT_UNAVAILABLE')

  const store = (await customer.request('/api/store')).data
  assert.equal(store.products.some((product) => product.id === 'g3'), false)
  assert.deepEqual(store.cart, [])
})

test('整个购物车按共享花材校验，超卖拒绝且不扣库存', async () => {
  const customer = new ApiClient()
  const admin = new ApiClient()
  await admin.login()
  await customer.request('/api/store')
  const before = (await admin.request('/api/admin/state')).data
  const roseBefore = before.inventory.find((item) => item.id === 'rose')

  const limited = await admin.request('/api/admin/inventory/rose', {
    method: 'PATCH',
    body: { stock: roseBefore.sold + 11, warning: 20, supplier: '测试共享花材供应商' },
  })
  assert.equal(limited.status, 200)
  assert.equal(limited.data.sold, roseBefore.sold)

  const first = await customer.request('/api/cart', {
    method: 'POST',
    body: { productId: 'g1', quantity: 1, note: '保留这束' },
  })
  assert.equal(first.status, 200, JSON.stringify(first.data))
  const second = await customer.request('/api/cart', {
    method: 'POST',
    body: { productId: 'g2', quantity: 1, note: '' },
  })
  assert.equal(second.status, 409)
  assert.equal(second.data.code, 'INSUFFICIENT_STOCK')

  const store = (await customer.request('/api/store')).data
  assert.deepEqual(store.cart, [{ productId: 'g1', quantity: 1, note: '保留这束' }])
  const after = (await admin.request('/api/admin/state')).data
  assert.equal(after.inventory.find((item) => item.id === 'rose').sold, roseBefore.sold)
})

test('成功订单一次事务扣减库存，重复读取不重复扣减并发放奖励', async () => {
  const customer = new ApiClient()
  const admin = new ApiClient()
  await admin.login()
  await customer.request('/api/store')
  await customer.request('/api/cart', {
    method: 'POST',
    body: { productId: 'g1', quantity: 2, note: '两束' },
  })
  const before = (await admin.request('/api/admin/state')).data
  const materialBefore = Object.fromEntries(before.inventory.map((item) => [item.id, item.sold]))

  const order = await placeOrder(customer, 'g1', 2, { distance: 5 })
  assert.equal(order.subtotal, 336)
  assert.equal(order.deliveryFee, 4)
  assert.equal(order.discount, 0)
  assert.equal(order.total, 340)
  assert.equal(order.paymentStatus, 'paid')
  assert.equal(order.status, '待制作')
  assert.equal(order.items[0].unitPrice, 168)

  const after = (await admin.request('/api/admin/state')).data
  assert.equal(after.inventory.find((item) => item.id === 'rose').sold, materialBefore.rose + 22)
  assert.equal(after.inventory.find((item) => item.id === 'eucalyptus').sold, materialBefore.eucalyptus + 2)
  assert.equal(after.inventory.find((item) => item.id === 'paper').sold, materialBefore.paper + 2)
  assert.equal(after.inventory.find((item) => item.id === 'tulip').sold, materialBefore.tulip)

  const repeated = (await admin.request('/api/admin/state')).data
  assert.deepEqual(
    repeated.inventory.map((item) => [item.id, item.sold]),
    after.inventory.map((item) => [item.id, item.sold])
  )
  const store = (await customer.request('/api/store')).data
  assert.deepEqual(store.cart, [])
  assert.equal(store.orders.filter((item) => item.id === order.id).length, 1)
  assert.equal(store.seeds.length, 1)
  assert.equal(store.seeds[0].harvested, false)
  assert.equal(store.seeds[0].plantedAt, null)
  assert.ok(store.customerCoupons.some((coupon) => coupon.id === 'coupon-next' && coupon.used === false))

  const emptyOrder = await customer.request('/api/orders', {
    method: 'POST',
    body: validOrder,
  })
  assert.equal(emptyOrder.status, 409)
  const finalState = (await admin.request('/api/admin/state')).data
  assert.deepEqual(
    finalState.inventory.map((item) => [item.id, item.sold]),
    after.inventory.map((item) => [item.id, item.sold])
  )
})

test('后台更新订单状态后同一订单对所属顾客可见', async () => {
  const customer = new ApiClient()
  const otherCustomer = new ApiClient()
  const admin = new ApiClient()
  await admin.login()
  const order = await placeOrder(customer, 'g3')

  const patched = await admin.request(`/api/admin/orders/${order.id}`, {
    method: 'PATCH',
    body: { status: '配送中' },
  })
  assert.equal(patched.status, 200)
  assert.equal(patched.data.status, '配送中')

  const ownStore = (await customer.request('/api/store')).data
  assert.equal(ownStore.orders.find((item) => item.id === order.id).status, '配送中')
  const otherStore = (await otherCustomer.request('/api/store')).data
  assert.equal(otherStore.orders.some((item) => item.id === order.id), false)
})

test('营销开关和游戏抽奖配置实时反映到前台', async () => {
  const customer = new ApiClient()
  const admin = new ApiClient()
  await admin.login()
  await customer.request('/api/store')

  const features = await admin.request('/api/admin/features', {
    method: 'PATCH',
    body: { features: { game: false, lotteryEnabled: false, compass: false, blindbox: false } },
  })
  assert.equal(features.status, 200)
  const marketing = await admin.request('/api/admin/marketing', {
    method: 'PATCH',
    body: {
      gameConfig: { duration: 45, dailyLimit: 7 },
      lottery: { enabled: false, dailyLimit: 5 },
    },
  })
  assert.equal(marketing.status, 200, JSON.stringify(marketing.data))

  const store = (await customer.request('/api/store')).data
  assert.equal(store.features.game, false)
  assert.equal(store.features.lotteryEnabled, false)
  assert.equal(store.features.compass, false)
  assert.equal(store.features.blindbox, false)
  const blindbox = await customer.request('/api/cart', {
    method: 'POST',
    body: { productId: 'b1', quantity: 1, note: '' },
  })
  assert.equal(blindbox.status, 409)
  assert.equal(blindbox.data.code, 'FEATURE_DISABLED')
  assert.equal(store.gameConfig.duration, 45)
  assert.equal(store.gameConfig.dailyLimit, 7)
  assert.equal(store.gameLeft, 7)
  assert.equal(store.lottery.enabled, false)
  assert.equal(store.lottery.dailyLimit, 5)
  assert.equal(store.lotteryLeft, 5)
  assert.ok(store.lottery.prizes.length > 0)
  assert.ok(store.lottery.prizes.every((prize) => !Object.hasOwn(prize, 'weight')))

  const game = await customer.request('/api/games/play', {
    method: 'POST',
    body: { score: 20 },
  })
  assert.equal(game.status, 409)
  assert.equal(game.data.code, 'FEATURE_DISABLED')
})

test('设置支持管理端嵌套结构并同步到前台', async () => {
  const customer = new ApiClient()
  const admin = new ApiClient()
  await admin.login()
  await customer.request('/api/store')

  const response = await admin.request('/api/admin/settings', {
    method: 'PATCH',
    body: {
      settings: {
        store: {
          name: '嵌套设置花店',
          phone: '021-12345678',
          visitTitle: '周末到店赏花',
          visitSubtitle: '到店挑选当季花材',
          storefrontImage: '/assets/store/storefront.jpg',
          workshopImage: '/assets/store/workshop.jpg',
        },
        delivery: { radius: 5, perKm: 3, acceptOrders: true },
      },
    },
  })
  assert.equal(response.status, 200, JSON.stringify(response.data))
  assert.equal(response.data.store.name, '嵌套设置花店')
  assert.equal(response.data.store.visitTitle, '周末到店赏花')
  assert.equal(response.data.store.workshopImage, '/assets/store/workshop.jpg')
  assert.equal(response.data.delivery.radius, 5)

  const store = (await customer.request('/api/store')).data
  assert.equal(store.settings.store.name, '嵌套设置花店')
  assert.equal(store.settings.store.phone, '021-12345678')
  assert.equal(store.settings.store.visitTitle, '周末到店赏花')
  assert.equal(store.settings.store.visitSubtitle, '到店挑选当季花材')
  assert.equal(store.settings.store.storefrontImage, '/assets/store/storefront.jpg')
  assert.equal(store.settings.delivery.radius, 5)
  assert.equal(store.settings.delivery.perKm, 3)
})

test('报表按真实日期计算今日订单和已支付销售额', async () => {
  const customer = new ApiClient()
  const admin = new ApiClient()
  await admin.login()
  const before = (await admin.request('/api/admin/state')).data
  const today = localDateKey(new Date())
  const expectedTodayBefore = before.orders.filter((order) => localDateKey(order.createdAt) === today)
  assert.equal(before.analytics.todayOrders, expectedTodayBefore.length)
  assert.equal(
    before.analytics.todaySales,
    expectedTodayBefore.filter((order) => order.paymentStatus === 'paid').reduce((sum, order) => sum + order.total, 0)
  )

  const order = await placeOrder(customer, 'g4', 1, { deliveryMethod: 'pickup', distance: 0, address: '' })
  const after = (await admin.request('/api/admin/state')).data
  const expectedToday = after.orders.filter((item) => localDateKey(item.createdAt) === today)
  const expectedSales = expectedToday
    .filter((item) => item.paymentStatus === 'paid')
    .reduce((sum, item) => sum + item.total, 0)
  assert.equal(after.analytics.todayOrders, expectedToday.length)
  assert.equal(after.analytics.todayOrders, before.analytics.todayOrders + 1)
  assert.equal(after.analytics.todaySales, expectedSales)
  assert.equal(after.analytics.todaySales, before.analytics.todaySales + order.total)
  assert.equal(
    after.analytics.averageOrderValue,
    Math.round((expectedSales / expectedToday.filter((item) => item.paymentStatus === 'paid').length) * 100) / 100
  )
  assert.equal(after.analytics.statusCounts['待制作'], before.analytics.statusCounts['待制作'] + 1)
  assert.equal(after.analytics.categorySales['慰问'].quantity, before.analytics.categorySales['慰问'].quantity + 1)

  const expectedPayingCustomers = new Set(after.orders.filter((item) => item.paymentStatus === 'paid').map((item) => item.customerId))
  const counts = new Map()
  for (const item of after.orders.filter((entry) => entry.paymentStatus === 'paid')) {
    counts.set(item.customerId, (counts.get(item.customerId) || 0) + 1)
  }
  const repeats = [...counts.values()].filter((count) => count > 1).length
  assert.equal(after.analytics.payingCustomers, expectedPayingCustomers.size)
  assert.equal(after.analytics.repeatPurchaseRate, Math.round((repeats / expectedPayingCustomers.size) * 10000) / 100)
})

test('服务重启后顾客会话与本人订单仍可恢复', async () => {
  const customer = new ApiClient()
  const order = await placeOrder(customer, 'g1')
  const before = (await customer.request('/api/store')).data
  const dataFile = path.join(temporaryDirectory, 'database.json')

  await new Promise((resolve) => {
    server.close(resolve)
    server.closeAllConnections()
  })
  server = createAppServer({ dataFile, publicDir: path.join(__dirname, '..', 'public') })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  baseUrl = `http://127.0.0.1:${server.address().port}`

  const restored = (await customer.request('/api/store')).data
  assert.equal(restored.profile.id, before.profile.id)
  assert.equal(restored.orders.some((item) => item.id === order.id), true)
})

test('工坊制作保存作品并发放统一配置的奖励券', async () => {
  const customer = new ApiClient()
  const store = (await customer.request('/api/store')).data
  await server.database.transact((draft) => {
    draft.customers[store.profile.id].flowers = [{ id: 'test-flower', name: '红玫瑰' }]
    draft.customers[store.profile.id].score = 100
  })
  const crafted = await customer.request('/api/workshop/craft', {
    method: 'POST',
    body: { templateId: 'workshop-mini' },
  })
  assert.equal(crafted.status, 200, JSON.stringify(crafted.data))
  assert.equal(crafted.data.craft.name, '迷你桌花')
  assert.equal(crafted.data.coupon.id, 'coupon-craft')
  const after = (await customer.request('/api/store')).data
  assert.equal(after.crafts.length, 1)
  assert.equal(after.flowers.length, 0)
  assert.equal(after.score, 80)
  assert.equal(after.customerCoupons.some((coupon) => coupon.id === 'coupon-craft'), true)
})
