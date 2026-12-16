'use strict'

const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

function roundMoney(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

function dateKey(value = new Date()) {
  const date = value instanceof Date ? value : new Date(value)
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function productStock(product, inventory) {
  const entries = Object.entries(product.recipes || {})
  if (entries.length === 0) return 0

  let result = Number.POSITIVE_INFINITY
  for (const [inventoryId, amount] of entries) {
    const material = inventory.find((item) => item.id === inventoryId)
    if (!material || !Number.isFinite(amount) || amount <= 0) return 0
    result = Math.min(
      result,
      Math.floor(Math.max(0, material.stock - material.sold) / amount)
    )
  }
  return Number.isFinite(result) ? result : 0
}

function createCustomer(id) {
  return {
    id,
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

function createInitialData(now = new Date()) {
  const products = [
    {
      id: 'g1',
      name: '红玫瑰复古花束',
      category: '告白',
      price: 168,
      marketPrice: 228,
      status: '上架',
      image: '/assets/products/rose-classic.jpg',
      description: '红玫瑰与尤加利叶组成的热烈告白花束。',
      tags: ['红玫瑰', '告白', '热卖'],
      recipes: { rose: 11, eucalyptus: 1, paper: 1 },
    },
    {
      id: 'g2',
      name: '午后花园',
      category: '花束',
      price: 228,
      marketPrice: 298,
      status: '上架',
      image: '/assets/products/mixed.jpg',
      description: '玫瑰与郁金香交织，留住午后花园的温柔。',
      tags: ['混合花束', '郁金香'],
      recipes: { rose: 6, tulip: 6, eucalyptus: 1, paper: 1 },
    },
    {
      id: 'g3',
      name: '春日信笺',
      category: '花束',
      price: 148,
      marketPrice: 188,
      status: '上架',
      image: '/assets/products/tulip.jpg',
      description: '清新郁金香花束，把春日写成一封温柔信笺。',
      tags: ['郁金香', '春日'],
      recipes: { tulip: 9, eucalyptus: 1, paper: 1 },
    },
    {
      id: 'g4',
      name: '向阳向日葵花束',
      category: '慰问',
      price: 128,
      marketPrice: 168,
      status: '上架',
      image: '/assets/products/sunflower-classic.jpg',
      description: '明亮向日葵搭配清新叶材，送去温暖与力量。',
      tags: ['向日葵', '慰问'],
      recipes: { sunflower: 6, eucalyptus: 1, paper: 1 },
    },
    {
      id: 'g5',
      name: '商务花礼',
      category: '生日',
      price: 268,
      marketPrice: 368,
      status: '上架',
      image: '/assets/products/business.jpg',
      description: '蝴蝶兰与玫瑰构成雅致花礼，适合正式赠礼。',
      tags: ['蝴蝶兰', '商务', '生日'],
      recipes: { orchid: 3, rose: 4, eucalyptus: 1, paper: 1 },
    },
    {
      id: 'b1',
      name: '18点余花盲盒',
      category: '盲盒',
      price: 69,
      marketPrice: 129,
      status: '上架',
      image: '/assets/products/tulip.jpg',
      description: '每日余花随机搭配，让每一枝花都有新的归宿。',
      tags: ['盲盒', '每日限定'],
      recipes: { rose: 3, tulip: 3, eucalyptus: 1, paper: 1 },
    },
  ]

  const inventory = [
    { id: 'rose', name: '红玫瑰', unit: '枝', stock: 500, sold: 0, warning: 80, supplier: '云南鲜花基地' },
    { id: 'tulip', name: '郁金香', unit: '枝', stock: 300, sold: 0, warning: 50, supplier: '春日花卉合作社' },
    { id: 'eucalyptus', name: '尤加利叶', unit: '份', stock: 200, sold: 0, warning: 30, supplier: '绿叶植配中心' },
    { id: 'paper', name: '牛皮纸', unit: '张', stock: 300, sold: 0, warning: 50, supplier: '花礼包装工坊' },
    { id: 'sunflower', name: '向日葵', unit: '朵', stock: 240, sold: 0, warning: 40, supplier: '向阳花田' },
    { id: 'orchid', name: '蝴蝶兰', unit: '枝', stock: 60, sold: 0, warning: 10, supplier: '清雅兰园' },
  ]

  const settings = {
    store: {
      name: '纯白·花屿 · 静安花房',
      phone: '021-6200 0826',
      address: '上海市静安区南京西路1266号（演示门店）',
      visitTitle: '到店赏花',
      visitSubtitle: '来静安花房，看看当季花材与花艺师现场制作。',
      storefrontImage: '/assets/store/storefront.jpg',
      workshopImage: '/assets/store/workshop.jpg',
      lng: 121.455,
      lat: 31.23,
    },
    delivery: {
      radius: 3,
      perKm: 2,
      timeStart: '09:00',
      timeEnd: '21:00',
      bizOpen: '00:00',
      bizClose: '23:59',
      acceptOrders: true,
    },
  }

  function seedOrder(id, customerId, minutesAgo, itemSpecs, status, deliveryMethod = 'delivery') {
    const items = itemSpecs.map(([productId, quantity]) => {
      const product = products.find((item) => item.id === productId)
      return {
        productId,
        name: product.name,
        quantity,
        unitPrice: product.price,
        category: product.category,
      }
    })
    const subtotal = roundMoney(
      items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0)
    )
    const distance = deliveryMethod === 'delivery' ? 2 : 0
    const deliveryFee = deliveryMethod === 'delivery'
      ? Math.max(0, Math.ceil(distance - settings.delivery.radius)) * settings.delivery.perKm
      : 0
    return {
      id,
      customerId,
      items,
      ordererName: '演示顾客',
      ordererPhone: '13800138000',
      receiverName: '演示收花人',
      receiverPhone: '13900139000',
      address: deliveryMethod === 'delivery' ? '花屿市春晓路18号' : '门店自提',
      deliveryMethod,
      distance,
      subtotal,
      deliveryFee,
      discount: 0,
      total: roundMoney(subtotal + deliveryFee),
      note: '',
      shipSlot: '尽快送达',
      status,
      paymentStatus: 'paid',
      createdAt: new Date(now.getTime() - minutesAgo * 60 * 1000).toISOString(),
    }
  }

  const orders = [
    seedOrder('HY-DEMO-001', 'demo-customer-1', 15, [['g1', 1]], '待制作'),
    seedOrder('HY-DEMO-002', 'demo-customer-2', 70, [['g3', 1], ['g4', 1]], '制作中'),
    seedOrder('HY-DEMO-003', 'demo-customer-1', 60 * 8, [['g2', 1]], '配送中'),
    seedOrder('HY-DEMO-004', 'demo-customer-2', 60 * 26, [['g5', 1]], '已完成', 'pickup'),
    seedOrder('HY-DEMO-005', 'demo-customer-3', 60 * 24 * 3, [['b1', 2]], '已完成'),
  ]

  for (const order of orders) {
    for (const item of order.items) {
      const product = products.find((entry) => entry.id === item.productId)
      for (const [inventoryId, amount] of Object.entries(product.recipes)) {
        const material = inventory.find((entry) => entry.id === inventoryId)
        material.sold += amount * item.quantity
      }
    }
  }

  return {
    version: 1,
    products,
    inventory,
    banners: [
      { id: 'banner-1', title: '向阳而生', subtitle: '一束向日葵，把温暖和力量送给重要的人', image: '/assets/products/hero-sunflower.jpg', productId: 'g4', status: 'active' },
      { id: 'banner-2', title: '把心意交给花', subtitle: '今日鲜花，准时送达', image: '/assets/products/rose-classic.jpg', productId: 'g1', status: 'active' },
      { id: 'banner-3', title: '午后花园', subtitle: '一束花，装下整个春天', image: '/assets/products/mixed.jpg', productId: 'g2', status: 'active' },
      { id: 'banner-4', title: '18点余花盲盒', subtitle: '限时惊喜，让美好不被辜负', image: '/assets/products/tulip.jpg', productId: 'b1', status: 'active' },
    ],
    coupons: [
      { id: 'coupon-welcome', title: '新客见面礼', amount: 20, threshold: 168, tag: '新客', status: 'active', validDays: 30, total: null },
      { id: 'coupon-spring', title: '春日鲜花券', amount: 12, threshold: 99, tag: '春日', status: 'active', validDays: 30, total: null },
      { id: 'coupon-next', title: '下单回馈券', amount: 15, threshold: 129, tag: '回馈', status: 'active', validDays: 30, total: null },
      { id: 'coupon-craft', title: '工坊奖励券', amount: 15, threshold: 80, tag: '工坊', status: 'active', validDays: 30, total: null },
    ],
    features: {
      compass: true,
      care: true,
      blindbox: true,
      group: true,
      seedSystem: true,
      workshop: true,
      game: true,
      voiceCard: true,
      traceCode: true,
      lotteryEnabled: true,
      newUser: true,
    },
    settings,
    seedTypes: [
      { id: 'seed-rose', name: '玫瑰种子', growthMinutes: 60, flowerName: '红玫瑰', score: 20 },
      { id: 'seed-tulip', name: '郁金香种子', growthMinutes: 45, flowerName: '郁金香', score: 16 },
      { id: 'seed-sunflower', name: '向日葵种子', growthMinutes: 90, flowerName: '向日葵', score: 30 },
    ],
    workshopTemplates: [
      { id: 'workshop-mini', name: '迷你桌花', description: '将一朵收获的花制成桌花。', requiredFlowers: 1, costScore: 20 },
      { id: 'workshop-wreath', name: '永生花环', description: '用两朵花制作纪念花环。', requiredFlowers: 2, costScore: 50 },
    ],
    lottery: {
      enabled: true,
      dailyLimit: 3,
      prizes: [
        { id: 'prize-score-10', name: '10积分', type: 'score', value: 10, weight: 40 },
        { id: 'prize-score-30', name: '30积分', type: 'score', value: 30, weight: 20 },
        { id: 'prize-coupon', name: '春日鲜花券', type: 'coupon', value: 'coupon-spring', weight: 20 },
        { id: 'prize-seed', name: '随机种子', type: 'seed', value: '', weight: 15 },
        { id: 'prize-none', name: '谢谢参与', type: 'none', value: 0, weight: 5 },
      ],
    },
    gameConfig: { enabled: true, duration: 30, dailyLimit: 3, maxScore: 100000 },
    customers: {},
    orders,
  }
}

async function writeJsonAtomic(filePath, value) {
  await fs.promises.mkdir(path.dirname(filePath), { recursive: true })
  const temporary = path.join(
    path.dirname(filePath),
    `.${path.basename(filePath)}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`
  )
  try {
    await fs.promises.writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, {
      encoding: 'utf8',
      mode: 0o600,
    })
    await fs.promises.rename(temporary, filePath)
  } finally {
    await fs.promises.unlink(temporary).catch(() => {})
  }
}

class Database {
  constructor(filePath) {
    this.filePath = path.resolve(filePath)
    this.data = null
    this.writeQueue = Promise.resolve()
    this.ready = this.initialize()
  }

  async initialize() {
    await fs.promises.mkdir(path.dirname(this.filePath), { recursive: true })
    try {
      const source = await fs.promises.readFile(this.filePath, 'utf8')
      this.data = JSON.parse(source)
    } catch (error) {
      if (error.code !== 'ENOENT') {
        throw new Error(`无法读取数据文件 ${this.filePath}: ${error.message}`)
      }
      this.data = createInitialData()
      await writeJsonAtomic(this.filePath, this.data)
    }
  }

  async snapshot() {
    await this.ready
    return this.data
  }

  transact(mutator) {
    const operation = this.writeQueue.then(async () => {
      await this.ready
      const draft = structuredClone(this.data)
      const result = await mutator(draft)
      await writeJsonAtomic(this.filePath, draft)
      this.data = draft
      return result
    })
    this.writeQueue = operation.catch(() => {})
    return operation
  }
}

module.exports = {
  Database,
  createCustomer,
  createInitialData,
  dateKey,
  productStock,
  roundMoney,
  writeJsonAtomic,
}
