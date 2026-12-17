'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createServer } = require('../server')
const { Database } = require('../lib/database')

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'huayu-api-test-'))
const database = new Database(path.join(directory, 'database.json'))
const server = createServer({ database, adminSessions: new Map() })
let baseUrl

class Client {
  constructor() { this.cookies = new Map() }

  async request(pathname, options = {}) {
    const headers = { ...options.headers }
    if (this.cookies.size) headers.Cookie = [...this.cookies].map(([key, value]) => `${key}=${value}`).join('; ')
    if (options.body && typeof options.body !== 'string') {
      headers['Content-Type'] = 'application/json'
      options = { ...options, body: JSON.stringify(options.body) }
    }
    const response = await fetch(`${baseUrl}${pathname}`, { ...options, headers })
    for (const value of response.headers.getSetCookie()) {
      const [pair, ...attributes] = value.split(';')
      const separator = pair.indexOf('=')
      const key = pair.slice(0, separator)
      const cookieValue = pair.slice(separator + 1)
      if (attributes.some((attribute) => attribute.trim().toLowerCase() === 'max-age=0')) this.cookies.delete(key)
      else this.cookies.set(key, cookieValue)
    }
    const data = await response.json()
    return { response, data }
  }

  get(pathname) { return this.request(pathname) }
  post(pathname, body = {}) { return this.request(pathname, { method: 'POST', body }) }
  patch(pathname, body = {}) { return this.request(pathname, { method: 'PATCH', body }) }
}

const admin = new Client()
const orderBody = {
  ordererName: '测试订货人',
  ordererPhone: '13800138000',
  receiverName: '测试收花人',
  receiverPhone: '13900139000',
  address: '静安区测试路18号',
  deliveryMethod: 'delivery',
  distance: 5,
  note: '接口测试订单',
  shipSlot: '10:00 - 12:00',
}

async function loginAdmin() {
  if (admin.cookies.has('huayu_admin')) return
  const { response } = await admin.post('/api/admin/login', { username: 'admin', password: 'huayu2026' })
  assert.equal(response.status, 200)
}

async function adminState() {
  await loginAdmin()
  const { response, data } = await admin.get('/api/admin/state')
  assert.equal(response.status, 200)
  return data
}

test.before(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  baseUrl = `http://127.0.0.1:${server.address().port}`
})

test.after(async () => {
  await new Promise((resolve) => server.close(resolve))
  fs.rmSync(directory, { recursive: true, force: true })
})

test('健康检查和前台静态页面可访问', async () => {
  const health = await fetch(`${baseUrl}/api/health`).then((response) => response.json())
  assert.equal(health.ok, true)
  const page = await fetch(`${baseUrl}/`)
  assert.equal(page.status, 200)
  assert.match(await page.text(), /id="productGrid"/)
})

test('后台接口要求鉴权，登录后返回实时经营数据', async () => {
  const guest = new Client()
  const denied = await guest.get('/api/admin/state')
  assert.equal(denied.response.status, 401)
  const wrong = await guest.post('/api/admin/login', { username: 'admin', password: 'incorrect' })
  assert.equal(wrong.response.status, 401)
  await loginAdmin()
  const state = await adminState()
  assert.equal(state.products.length, 6)
  assert.equal(state.inventory.length, 6)
  assert.ok(state.analytics.totalRevenue > 0)
})

test('商城返回所有商品销售价、原价和会话购物车', async () => {
  const client = new Client()
  const first = await client.get('/api/store')
  assert.equal(first.response.status, 200)
  assert.ok(client.cookies.has('huayu_customer'))
  assert.ok(first.data.products.every((product) => product.price > 0 && product.marketPrice > 0))
  assert.equal(first.data.cart.length, 0)
  const added = await client.post('/api/cart', { productId: 'g1', quantity: 2, note: '生日贺卡' })
  assert.equal(added.response.status, 200)
  const second = await client.get('/api/store')
  assert.deepEqual(second.data.cart, [{ productId: 'g1', quantity: 2, note: '生日贺卡' }])
  assert.equal(second.data.profile.id, first.data.profile.id)
})

test('购物车按共享花材限制可制作数量，绝对数量为零可删除', async () => {
  const client = new Client()
  await client.get('/api/store')
  const state = await adminState()
  const stock = state.products.find((product) => product.id === 'g1').stock
  const excessive = await client.post('/api/cart', { productId: 'g1', quantity: stock + 1 })
  assert.equal(excessive.response.status, 409)
  await client.post('/api/cart', { productId: 'g1', quantity: 1 })
  const removed = await client.post('/api/cart', { productId: 'g1', quantity: 0 })
  assert.equal(removed.response.status, 200)
  assert.equal(removed.data.cart.length, 0)
})

test('优惠券由服务端领取且不可重复领取', async () => {
  const client = new Client()
  await client.get('/api/store')
  const claimed = await client.post('/api/coupons/coupon-welcome/claim')
  assert.equal(claimed.response.status, 201)
  assert.equal(claimed.data.coupon.amount, 20)
  assert.ok(claimed.data.coupon.instanceId)
  const duplicate = await client.post('/api/coupons/coupon-welcome/claim')
  assert.equal(duplicate.response.status, 409)
})

test('下单重新核算费用并在一个事务内扣库存、核销卡券和清空购物车', async () => {
  const client = new Client()
  const before = await adminState()
  await client.get('/api/store')
  const claimed = await client.post('/api/coupons/coupon-welcome/claim')
  await client.post('/api/cart', { productId: 'g1', quantity: 1, note: '玫瑰贺卡' })
  await client.post('/api/cart', { productId: 'g4', quantity: 2 })
  const result = await client.post('/api/orders', { ...orderBody, couponId: claimed.data.coupon.instanceId })
  assert.equal(result.response.status, 201)
  assert.equal(result.data.order.subtotal, 424)
  assert.equal(result.data.order.deliveryFee, 4)
  assert.equal(result.data.order.discount, 20)
  assert.equal(result.data.order.total, 408)
  assert.equal(result.data.order.paymentStatus, 'paid')
  const store = await client.get('/api/store')
  assert.equal(store.data.cart.length, 0)
  assert.equal(store.data.seeds.length, 1)
  assert.ok(store.data.customerCoupons.some((coupon) => coupon.id === 'coupon-next'))
  assert.equal(store.data.customerCoupons.find((coupon) => coupon.instanceId === claimed.data.coupon.instanceId).used, true)
  const after = await adminState()
  const sold = (id) => after.inventory.find((item) => item.id === id).sold - before.inventory.find((item) => item.id === id).sold
  assert.equal(sold('rose'), 11)
  assert.equal(sold('sunflower'), 12)
  assert.equal(sold('eucalyptus'), 3)
  assert.equal(sold('paper'), 3)
})

test('后台订单状态实时同步到对应顾客', async () => {
  const client = new Client()
  await client.get('/api/store')
  await client.post('/api/cart', { productId: 'g3', quantity: 1 })
  const created = await client.post('/api/orders', { ...orderBody, deliveryMethod: 'pickup', distance: 0 })
  const id = created.data.order.id
  const updated = await admin.patch(`/api/admin/orders/${id}`, { status: '制作中' })
  assert.equal(updated.response.status, 200)
  const store = await client.get('/api/store')
  assert.equal(store.data.orders.find((order) => order.id === id).status, '制作中')
})

test('门店设置保存后同步到公共商城', async () => {
  const before = await adminState()
  const settings = structuredClone(before.settings)
  settings.store.visitTitle = '到店赏花接口测试'
  settings.store.visitSubtitle = '门店设置同步验证'
  settings.store.storefrontImage = '/assets/store/storefront.jpg'
  settings.store.workshopImage = '/assets/store/workshop.jpg'
  const saved = await admin.patch('/api/admin/settings', { settings })
  assert.equal(saved.response.status, 200)
  const client = new Client()
  const store = await client.get('/api/store')
  assert.equal(store.data.settings.store.visitTitle, settings.store.visitTitle)
  assert.equal(store.data.settings.store.visitSubtitle, settings.store.visitSubtitle)
  await admin.patch('/api/admin/settings', { settings: before.settings })
})

test('商品和库存后台修改会重新计算公共可售库存', async () => {
  const created = await admin.post('/api/admin/products', {
    name: '接口测试花束', category: '花束', price: 99, marketPrice: 129, status: '上架',
    image: '/assets/products/mixed.jpg', description: '测试', tags: ['测试'], recipes: { orchid: 2, paper: 1 },
  })
  assert.equal(created.response.status, 201)
  const id = created.data.product.id
  const state = await adminState()
  const expected = Math.floor((state.inventory.find((item) => item.id === 'orchid').stock - state.inventory.find((item) => item.id === 'orchid').sold) / 2)
  const client = new Client()
  const store = await client.get('/api/store')
  assert.equal(store.data.products.find((product) => product.id === id).stock, expected)
  const hidden = await admin.patch(`/api/admin/products/${id}`, { status: '下架' })
  assert.equal(hidden.data.product.status, '下架')
})

test('种植、收获、游戏、工坊和抽奖结果均由服务端保存', async () => {
  const client = new Client()
  await client.get('/api/store')
  await client.post('/api/cart', { productId: 'g3', quantity: 1 })
  await client.post('/api/orders', { ...orderBody, deliveryMethod: 'pickup', distance: 0 })
  let store = (await client.get('/api/store')).data
  const seedId = store.seeds[0].id
  assert.equal((await client.post('/api/garden/plant', { seedId })).response.status, 200)
  await database.transact((data) => {
    const customer = data.customers.find((item) => item.id === store.profile.id)
    customer.seeds.find((seed) => seed.id === seedId).readyAt = new Date(Date.now() - 1000).toISOString()
  })
  assert.equal((await client.post('/api/garden/harvest', { seedId })).response.status, 200)
  const game = await client.post('/api/games/play', { score: 50 })
  assert.equal(game.response.status, 200)
  const crafted = await client.post('/api/workshop/craft', { templateId: 'workshop-mini' })
  assert.equal(crafted.response.status, 201)
  const lottery = await client.post('/api/lottery/draw')
  assert.equal(lottery.response.status, 200)
  assert.ok(lottery.data.prize.id)
  store = (await client.get('/api/store')).data
  assert.equal(store.crafts.length, 1)
  assert.equal(store.gameLeft, 2)
  assert.equal(store.lotteryLeft, 2)
})

test('并发订单不会重复扣减最后一份共享花材', async () => {
  await admin.patch('/api/admin/products/g1', { recipes: { orchid: 1 } })
  const state = await adminState()
  const orchid = state.inventory.find((item) => item.id === 'orchid')
  await admin.patch('/api/admin/inventory/orchid', { stock: orchid.sold + 1, warning: orchid.warning, supplier: orchid.supplier })
  const clients = [new Client(), new Client()]
  for (const client of clients) {
    await client.get('/api/store')
    assert.equal((await client.post('/api/cart', { productId: 'g1', quantity: 1 })).response.status, 200)
  }
  const results = await Promise.all(clients.map((client) => client.post('/api/orders', { ...orderBody, deliveryMethod: 'pickup', distance: 0 })))
  assert.deepEqual(results.map(({ response }) => response.status).sort(), [201, 409])
  const after = await adminState()
  assert.equal(after.inventory.find((item) => item.id === 'orchid').sold, orchid.sold + 1)
})
