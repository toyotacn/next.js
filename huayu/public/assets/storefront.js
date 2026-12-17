'use strict'

const $ = (id) => document.getElementById(id)
const icon = (name, className = '') => `<svg class="${className}" aria-hidden="true"><use href="/assets/icons.svg#${name}"/></svg>`
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])
const money = (value) => `¥${Number(value || 0).toFixed(2).replace(/\.00$/, '')}`
const formatDate = (value) => value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : ''
const likes = { g1: 2380, g2: 1860, g3: 1520, g4: 990, g5: 760, b1: 3210 }

const app = {
  state: null,
  tab: 'home',
  topic: '推荐',
  category: '全部',
  heroIndex: 0,
  heroTimer: null,
  detailId: null,
  detailQuantity: 1,
  checkout: { deliveryMethod: 'delivery', distance: 2.4 },
  game: null,
  toastTimer: null
}

async function api(url, options = {}) {
  const config = { credentials: 'same-origin', ...options }
  if (config.body && typeof config.body !== 'string') {
    config.headers = { 'Content-Type': 'application/json', ...config.headers }
    config.body = JSON.stringify(config.body)
  }
  const response = await fetch(url, config)
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.error || data.message || `请求失败（${response.status}）`)
  return data
}

function toast(message) {
  const element = $('toast')
  element.textContent = message
  element.classList.add('show')
  clearTimeout(app.toastTimer)
  app.toastTimer = setTimeout(() => element.classList.remove('show'), 2200)
}

async function loadStore({ initial = false } = {}) {
  try {
    app.state = await api('/api/store')
    renderAll()
    if (initial) {
      $('loading').classList.add('done')
      setTimeout(() => $('loading').hidden = true, 350)
    }
  } catch (error) {
    if (initial) $('loading').innerHTML = `<p>${esc(error.message)}</p><button class="primary-button" onclick="location.reload()">重新加载</button>`
    else toast(error.message)
    throw error
  }
}

function products() {
  return app.state?.products || []
}

function cartRows() {
  const cart = Array.isArray(app.state?.cart) ? app.state.cart : []
  return cart.map((item) => ({ ...item, product: products().find((product) => product.id === item.productId) })).filter((item) => item.product)
}

function cartQuantity(productId) {
  return cartRows().find((item) => item.productId === productId)?.quantity || 0
}

function subtotal() {
  return cartRows().reduce((sum, item) => sum + Number(item.product.price) * item.quantity, 0)
}

function feature(key) {
  return app.state?.features?.[key] !== false
}

function renderAll() {
  if (!app.state) return
  renderTopics()
  renderHero()
  renderShortcuts()
  renderProducts()
  renderStorePreview()
  renderCategories()
  renderCart()
  renderProfile()
  updateNavigation()
}

function updateNavigation() {
  document.querySelectorAll('[data-view]').forEach((view) => view.hidden = view.dataset.view !== app.tab)
  document.querySelectorAll('[data-tab]').forEach((button) => button.classList.toggle('active', button.dataset.tab === app.tab))
  const titles = { home: '纯白·花屿', category: '全部分类', cart: '购物车', me: '个人中心' }
  $('navTitle').textContent = titles[app.tab]
  const count = cartRows().reduce((sum, item) => sum + item.quantity, 0)
  $('cartBadge').textContent = count > 99 ? '99+' : count
  $('cartBadge').hidden = !count
}

function switchTab(tab) {
  app.tab = tab
  window.scrollTo({ top: 0, behavior: 'smooth' })
  updateNavigation()
  if (tab === 'cart') renderCart()
}

function renderTopics() {
  const topics = ['推荐', '告白', '花束', '生日', '慰问', '盲盒'].filter((topic) => topic !== '盲盒' || feature('blindbox'))
  if (app.topic === '盲盒' && !feature('blindbox')) app.topic = '推荐'
  $('topics').innerHTML = topics.map((topic) => `<button type="button" class="${app.topic === topic ? 'active' : ''}" data-topic="${topic}">${topic}</button>`).join('')
}

function renderHero() {
  const all = (app.state.banners || []).filter((banner) => (banner.status === undefined || ['active', '显示', '上架', '启用'].includes(banner.status)) && (banner.productId !== 'b1' || feature('blindbox')))
  if (!all.length) {
    $('hero').innerHTML = '<div class="empty">今日花礼已准备好</div>'
    return
  }
  app.heroIndex %= all.length
  $('hero').innerHTML = all.map((banner, index) => `
    <article class="hero-slide ${index === app.heroIndex ? 'active' : ''}" aria-hidden="${index !== app.heroIndex}">
      <img src="${esc(banner.image)}" alt="${esc(banner.title)}">
      <button type="button" class="hero-copy" data-action="open-product" data-id="${esc(banner.productId || products()[0]?.id || '')}" style="border:0;background:transparent;text-align:left">
        <span class="hero-title">${esc(banner.title)}</span><p>${esc(banner.subtitle || '')}</p>
      </button>
    </article>`).join('') + `<div class="hero-dots">${all.map((_, index) => `<button type="button" class="${index === app.heroIndex ? 'active' : ''}" data-hero="${index}" aria-label="查看第 ${index + 1} 张轮播"></button>`).join('')}</div>`
  clearInterval(app.heroTimer)
  if (all.length > 1 && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    app.heroTimer = setInterval(() => {
      app.heroIndex = (app.heroIndex + 1) % all.length
      renderHero()
    }, 5000)
  }
}

function renderShortcuts() {
  const categories = [
    ['告白', 'color-heart'], ['花束', 'color-bouquet'],
    ['生日', 'color-cake'], ['慰问', 'color-leaf'], ['盲盒', 'color-gift']
  ].filter(([label]) => label !== '盲盒' || feature('blindbox'))
  const features = [
    ['game', '接花游戏', 'color-game', 'game'],
    ['seedSystem', '我的花园', 'color-garden', 'garden'],
    ['lotteryEnabled', '限时抽奖', 'color-lottery', 'lottery'],
    ['newUser', '优惠券', 'color-ticket', 'coupons']
  ]
  $('shortcuts').innerHTML = `<div class="shortcut-grid">${categories.map(([label, glyph]) => shortcutMarkup(label, glyph, '', '', 'shortcut-category', label)).join('')}</div>
    <div class="shortcut-grid features">${features.filter(([key]) => feature(key)).map(([key, label, glyph, action]) => shortcutMarkup(label, glyph, '', '', action, key)).join('')}</div>`
}

function shortcutMarkup(label, glyph, bg, color, action, value) {
  return `<button class="shortcut" type="button" data-action="${action}" data-value="${esc(value)}"><span class="shortcut-icon" style="--icon-bg:${bg};--icon-color:${color}">${icon(glyph)}</span><span>${label}</span></button>`
}

function productCard(product, compact = false) {
  const stock = Number(product.stock || 0)
  const stockClass = stock <= 0 ? 'out' : stock <= 10 ? 'low' : ''
  const stockText = stock <= 0 ? '已售罄' : stock <= 10 ? `仅剩 ${stock} 件` : `花材充足 · 可制作 ${stock} 件`
  const tag = ({ g1: '热销', g2: '精选', g4: '新品', b1: '限时' }[product.id] || product.tags?.[0] || '')
  return `<article class="product-card">
    <button type="button" class="product-image-button" data-action="open-product" data-id="${esc(product.id)}" aria-label="查看${esc(product.name)}">
      <img class="product-image" src="${esc(product.image)}" alt="${esc(product.name)}" loading="lazy">
      ${tag ? `<span class="product-tag ${tag === '新品' ? 'new' : ''}">${esc(tag)}</span>` : ''}
    </button>
    <div class="product-info ${compact ? 'compact' : ''}">
      <h3>${esc(product.name)}</h3>${compact ? '' : `<p class="product-sub">${esc(product.sub || product.description || product.category)}</p><span class="stock ${stockClass}">${stockText}</span>`}
      <div class="product-bottom"><div class="price"><small>¥</small>${Number(product.price)}<del>¥${Number(product.marketPrice || 0)}</del></div>${compact ? '' : `<span class="likes">${icon('heart')}${product.likes || likes[product.id] || 0}</span>`}</div>
    </div>
  </article>`
}

function visibleProducts(topic = app.topic) {
  const query = $('searchInput')?.value.trim().toLowerCase() || ''
  return products().filter((product) => {
    const topicMatch = topic === '推荐' || topic === '全部' || product.category === topic || product.tags?.includes(topic)
    const queryMatch = !query || [product.name, product.category, product.description, product.sub].some((value) => String(value || '').toLowerCase().includes(query))
    const featureMatch = product.id !== 'b1' || feature('blindbox')
    const statusMatch = !product.status || product.status === '上架'
    return topicMatch && queryMatch && featureMatch && statusMatch
  })
}

function renderProducts() {
  const list = visibleProducts()
  if (app.topic === '推荐' && !$('searchInput').value.trim()) {
    const order = ['g1', 'g4', 'g2', 'g3', 'g5', 'b1']
    const rank = (product) => order.includes(product.id) ? order.indexOf(product.id) : order.length
    list.sort((left, right) => rank(left) - rank(right))
  }
  $('productGrid').innerHTML = list.length ? list.map((product) => productCard(product, true)).join('') : '<div class="empty" style="grid-column:1/-1">没有找到匹配的花礼</div>'
}

function renderCategories() {
  const categories = ['全部', '告白', '花束', '生日', '慰问', '盲盒'].filter((category) => category !== '盲盒' || feature('blindbox'))
  if (app.category === '盲盒' && !feature('blindbox')) app.category = '全部'
  $('categoryChips').innerHTML = categories.map((category) => `<button type="button" class="${app.category === category ? 'active' : ''}" data-category="${category}">${category}</button>`).join('')
  const list = visibleProducts(app.category)
  $('categoryProducts').innerHTML = list.map((product) => productCard(product)).join('') || '<div class="empty" style="grid-column:1/-1">该分类暂无在售花礼</div>'
  $('categoryCount').textContent = `${list.length} 款在售`
}

function renderCart() {
  const rows = cartRows()
  if (!rows.length) {
    $('cartList').innerHTML = `<div class="empty">${icon('cart')}<p>购物车还是空的</p><button class="primary-button" type="button" data-tab="home">去挑选花礼</button></div>`
    return
  }
  $('cartList').innerHTML = rows.map(({ product, quantity, note }) => `<article class="cart-item">
    <img src="${esc(product.image)}" alt="${esc(product.name)}">
    <div><h3>${esc(product.name)}</h3><p>${money(product.price)}</p><div class="stepper">
      <button type="button" data-action="cart-quantity" data-id="${esc(product.id)}" data-quantity="${quantity - 1}" aria-label="减少">${icon('minus')}</button><b>${quantity}</b><button type="button" data-action="cart-quantity" data-id="${esc(product.id)}" data-quantity="${quantity + 1}" aria-label="增加">${icon('plus')}</button>
    </div></div>
    <button class="remove-button" type="button" data-action="cart-quantity" data-id="${esc(product.id)}" data-quantity="0" aria-label="移除${esc(product.name)}">${icon('trash')}</button>
    <input class="input" style="grid-column:1/-1" data-cart-note="${esc(product.id)}" value="${esc(note || '')}" placeholder="贺卡或制作备注" maxlength="120">
  </article>`).join('') + `<div class="cart-summary"><div>合计 <strong>${money(subtotal())}</strong></div><button class="primary-button" type="button" data-action="checkout">去结算</button></div>`
}

function renderProfile() {
  const profile = app.state.profile || {}
  $('profilePanel').innerHTML = `<div class="profile-card"><div class="avatar">${icon('user')}</div><div><h2>${esc(profile.name || '花屿顾客')}</h2><p>已记录 ${(app.state.orders || []).length} 笔订单 · 积分 ${app.state.score || 0}</p></div></div>`
  $('personalGrid').innerHTML = [
    ['backpack', '我的背包', 'box'], ['garden', '我的花园', 'garden'], ['coupons', '优惠券', 'ticket'], ['workshop', '花艺工作台', 'workshop']
  ].filter(([action]) => action !== 'garden' || feature('seedSystem')).filter(([action]) => action !== 'workshop' || feature('workshop')).map(([action, label, glyph]) => `<button type="button" data-action="${action}">${icon(glyph)}<span>${label}</span></button>`).join('')
  const menu = [
    ['orders', '我的订单', 'order', true], ['lottery', '限时抽奖', 'lottery', feature('lotteryEnabled')], ['game', '接花小游戏', 'game', feature('game')], ['store-info', '到店赏花 / 门店导航', 'map', true]
  ]
  $('personalMenu').innerHTML = menu.filter((item) => item[3]).map(([action, label, glyph]) => `<button class="menu-item" type="button" data-action="${action}">${icon(glyph)}<span>${label}</span>${icon('chevron', 'chevron')}</button>`).join('')
}

function openSheet(title, html) {
  $('sheetTitle').textContent = title
  $('sheetBody').innerHTML = html
  if (!$('sheet').open) $('sheet').showModal()
  $('sheetBody').scrollTop = 0
}

function closeSheet() {
  stopGame(false)
  if ($('sheet').open) $('sheet').close()
}

function openProduct(id) {
  const product = products().find((item) => item.id === id)
  if (!product || product.status === '下架') return toast('这款花礼暂未上架')
  app.detailId = id
  app.detailQuantity = 1
  const stock = Number(product.stock || 0)
  openSheet(product.name, `<img class="detail-image" src="${esc(product.image)}" alt="${esc(product.name)}">
    <h3 class="detail-title">${esc(product.name)}</h3><span class="stock ${stock <= 0 ? 'out' : stock <= 10 ? 'low' : ''}">${stock > 0 ? `当前花材可制作 ${stock} 件` : '今日已售罄'}</span>
    <p class="detail-description">${esc(product.description || '由花艺师当日手工制作。')}</p>
    <div class="detail-price-row"><div class="price"><small>¥</small>${Number(product.price)}<del>¥${Number(product.marketPrice || 0)}</del></div><div class="stepper"><button type="button" data-action="detail-quantity" data-delta="-1">${icon('minus')}</button><b id="detailQuantity">1</b><button type="button" data-action="detail-quantity" data-delta="1">${icon('plus')}</button></div></div>
    <div class="form-row"><label for="detailNote">贺卡与制作备注</label><textarea id="detailNote" maxlength="120" placeholder="选填，写下祝福或花材偏好"></textarea></div>
    <div style="display:flex;gap:10px;margin-top:16px"><button class="secondary-button" style="flex:1" type="button" data-action="add-detail" ${stock <= 0 ? 'disabled' : ''}>加入购物车</button><button class="primary-button" style="flex:1" type="button" data-action="buy-detail" ${stock <= 0 ? 'disabled' : ''}>立即购买</button></div>`)
}

async function setCart(productId, quantity, note) {
  try {
    await api('/api/cart', { method: 'POST', body: { productId, quantity, note: note ?? cartRows().find((item) => item.productId === productId)?.note ?? '' } })
    await loadStore()
    return true
  } catch (error) {
    toast(error.message)
    return false
  }
}

async function addDetail(buyNow) {
  const product = products().find((item) => item.id === app.detailId)
  if (!product) return
  const desired = cartQuantity(product.id) + app.detailQuantity
  const ok = await setCart(product.id, desired, $('detailNote')?.value || '')
  if (!ok) return
  toast('已加入购物车')
  if (buyNow) openCheckout()
  else closeSheet()
}

function availableCustomerCoupons() {
  return (app.state.customerCoupons || []).filter((coupon) => !coupon.used && (!coupon.status || ['active', '可用', '进行中', '已领取'].includes(coupon.status)) && subtotal() >= Number(coupon.threshold || 0))
}

function deliveryFee() {
  const settings = app.state.settings?.delivery || {}
  if (app.checkout.deliveryMethod === 'pickup') return 0
  const extra = Math.max(0, Number(app.checkout.distance || 0) - Number(settings.radius || 0))
  return Math.ceil(extra) * Number(settings.perKm || 0)
}

function selectedCoupon() {
  const id = $('checkoutCoupon')?.value
  return availableCustomerCoupons().find((coupon) => String(coupon.instanceId || coupon.id) === String(id))
}

function updateCheckoutTotals() {
  if (!$('checkoutSubtotal')) return
  app.checkout.distance = Math.max(0, Number($('deliveryDistance')?.value || 0))
  const discount = Number(selectedCoupon()?.amount || 0)
  const total = Math.max(0, subtotal() + deliveryFee() - discount)
  $('checkoutSubtotal').textContent = money(subtotal())
  $('checkoutDeliveryFee').textContent = deliveryFee() ? money(deliveryFee()) : '免配送费'
  $('checkoutDiscount').textContent = `-${money(discount)}`
  $('checkoutTotal').textContent = money(total)
}

function openCheckout() {
  if (!cartRows().length) return toast('购物车是空的')
  const delivery = app.state.settings?.delivery || {}
  app.checkout = { deliveryMethod: 'delivery', distance: 2.4 }
  const profile = app.state.profile || {}
  const slot = `${delivery.timeStart || '10:00'} - ${delivery.timeEnd || '12:00'}`
  const accept = delivery.acceptOrders !== false
  const coupons = availableCustomerCoupons()
  openSheet('确认订单', `<form id="checkoutForm" class="form-grid">
    <div class="checkout-section"><h3>订货人信息</h3><div class="form-grid"><div class="form-row two"><div class="form-row"><label for="ordererName">订货人姓名</label><input id="ordererName" name="ordererName" value="${esc(profile.ordererName || '')}" required maxlength="30"></div><div class="form-row"><label for="ordererPhone">订货人电话</label><input id="ordererPhone" name="ordererPhone" type="tel" inputmode="numeric" value="${esc(profile.ordererPhone || '')}" required pattern="1[0-9]{10}"></div></div><div class="form-row two recipient-fields" id="receiverFields"><div class="form-row"><label for="receiverName">收货人姓名</label><input id="receiverName" name="receiverName" value="${esc(profile.receiverName || '')}" required maxlength="30"></div><div class="form-row"><label for="receiverPhone">收货人电话</label><input id="receiverPhone" name="receiverPhone" type="tel" inputmode="numeric" value="${esc(profile.receiverPhone || '')}" required pattern="1[0-9]{10}"></div></div><label class="check-row same-orderer"><input id="sameOrderer" type="checkbox"><span>订货人即收货人</span><small>若订货人即收货人，请勾选</small></label></div></div>
    <div class="checkout-section"><h3>收货与配送</h3><div class="delivery-options"><button class="secondary-button active" type="button" data-action="delivery-method" data-value="delivery">同城配送</button><button class="secondary-button" type="button" data-action="delivery-method" data-value="pickup">到店自取</button></div>
      <div class="form-grid">
      <div class="form-row"><label for="orderAddress">详细地址</label><textarea id="orderAddress" name="address" required maxlength="180" placeholder="街道、门牌号、楼栋房间号"></textarea></div>
      <div class="form-row two" id="distanceRow"><div class="form-row"><label for="deliveryDistance">配送距离（公里）</label><input id="deliveryDistance" type="number" min="0" max="100" step="0.1" value="2.4"></div><div class="form-row"><span class="field-label">定位辅助</span><button class="secondary-button" type="button" data-action="locate">使用当前位置</button></div></div>
      <div class="form-row"><label for="shipSlot">期望配送时段</label><input id="shipSlot" name="shipSlot" value="${esc(slot)}" required maxlength="60"></div></div></div>
    <div class="checkout-section"><h3>优惠与备注</h3><div class="form-grid"><div class="form-row"><label for="checkoutCoupon">可用优惠券</label><select id="checkoutCoupon"><option value="">不使用优惠券</option>${coupons.map((coupon) => `<option value="${esc(coupon.instanceId || coupon.id)}">${esc(coupon.title)} · 减${money(coupon.amount)}</option>`).join('')}</select></div><div class="form-row"><label for="orderNote">订单备注</label><textarea id="orderNote" maxlength="180" placeholder="选填"></textarea></div></div></div>
    <div class="fee-lines"><div class="fee-line"><span>商品小计</span><b id="checkoutSubtotal">${money(subtotal())}</b></div><div class="fee-line"><span>配送费（${Number(delivery.radius || 0)}km 内免配送费）</span><b id="checkoutDeliveryFee"></b></div><div class="fee-line"><span>优惠</span><b id="checkoutDiscount">-¥0</b></div><div class="fee-line total"><span>模拟实付</span><strong id="checkoutTotal"></strong></div></div>
    <p style="color:var(--muted);font-size:12px;line-height:1.7">这是运营模拟环境，不发生真实扣款。价格、优惠与库存将由服务端再次核验。</p>
    <button class="primary-button block-button" type="submit" ${accept ? '' : 'disabled'}>${accept ? '提交订单 · 模拟支付' : '门店暂停接单'}</button>
  </form>`)
  updateCheckoutTotals()
}

function updateSameOrderer() {
  const checkbox = $('sameOrderer')
  const fields = $('receiverFields')
  if (!checkbox || !fields) return
  const same = checkbox.checked
  fields.hidden = same
  fields.querySelectorAll('input').forEach((input) => {
    input.disabled = same
    input.required = !same
  })
  if (same) {
    $('receiverName').value = $('ordererName').value
    $('receiverPhone').value = $('ordererPhone').value
  }
}

async function submitOrder(form) {
  const button = form.querySelector('[type=submit]')
  button.disabled = true
  button.textContent = '服务端核验中…'
  try {
    const body = {
      ordererName: form.elements.ordererName.value.trim(), ordererPhone: form.elements.ordererPhone.value.trim(),
      receiverName: ($('sameOrderer').checked ? form.elements.ordererName.value : form.elements.receiverName.value).trim(), receiverPhone: ($('sameOrderer').checked ? form.elements.ordererPhone.value : form.elements.receiverPhone.value).trim(),
      address: app.checkout.deliveryMethod === 'pickup' ? `到店自取 · ${form.elements.address.value.trim()}` : form.elements.address.value.trim(),
      deliveryMethod: app.checkout.deliveryMethod, distance: app.checkout.deliveryMethod === 'pickup' ? 0 : Number(form.querySelector('#deliveryDistance').value || 0),
      couponId: form.querySelector('#checkoutCoupon').value || null, note: form.elements.orderNote.value.trim(), shipSlot: form.elements.shipSlot.value.trim()
    }
    const { order } = await api('/api/orders', { method: 'POST', body })
    await loadStore()
    openSheet('下单成功', `<div class="reward-card">${icon('check')}<h2>模拟支付已完成</h2><p>订单 ${esc(order.id)}</p><p>花材已锁定，门店将按订单开始制作。</p><h2 style="color:var(--red)">${money(order.total)}</h2><p>随机花种与下单赠券已放入你的账户。</p><button class="primary-button" type="button" data-action="orders">查看我的订单</button></div>`)
  } catch (error) {
    toast(error.message)
    button.disabled = false
    button.textContent = '提交订单 · 模拟支付'
    await loadStore()
  }
}

function openOrders() {
  const orders = app.state.orders || []
  openSheet('我的订单', orders.length ? orders.map((order) => `<article class="order-card"><div class="order-head"><span>${esc(order.id)}</span><span class="status ${esc(order.status)}">${esc(order.status)}</span></div><div class="order-items">${(order.items || []).map((item) => `<div>${esc(item.name)} × ${item.quantity}</div>`).join('')}</div><div class="order-address">${esc(order.receiverName || '')} ${esc(order.receiverPhone || '')}<br>${esc(order.address || '')}<br>${esc(order.shipSlot || '')}</div><div class="card-row" style="margin-top:12px"><span>${formatDate(order.createdAt)}</span><strong class="price">${money(order.total)}</strong></div></article>`).join('') : `<div class="empty">${icon('order')}<p>暂无订单</p></div>`)
}

async function openCoupons() {
  const definitions = (app.state.coupons || []).filter((coupon) => !['inactive', '停用'].includes(coupon.status))
  const owned = app.state.customerCoupons || []
  openSheet('优惠券', `<div class="section-heading" style="margin:4px 0 14px"><h2>领券中心</h2></div>${definitions.map((coupon) => {
    const claimed = owned.some((item) => item.id === coupon.id || item.couponId === coupon.id)
    return `<article class="coupon-card"><div class="coupon-amount">${money(coupon.amount)}</div><div class="coupon-info"><h3>${esc(coupon.title)}</h3><p>${coupon.threshold ? `满${money(coupon.threshold)}可用` : '无门槛'} · ${esc(coupon.tag || '门店优惠')}</p></div><button class="${claimed ? 'secondary-button' : 'primary-button'}" type="button" data-action="claim-coupon" data-id="${esc(coupon.id)}" ${claimed ? 'disabled' : ''}>${claimed ? '已领取' : '领取'}</button></article>`
  }).join('')}<div class="section-heading" style="margin:22px 0 14px"><h2>我的卡包</h2></div>${owned.length ? owned.map((coupon) => `<article class="coupon-card" style="opacity:${coupon.used ? '.55' : '1'}"><div class="coupon-amount">${money(coupon.amount)}</div><div class="coupon-info"><h3>${esc(coupon.title)}</h3><p>${coupon.threshold ? `满${money(coupon.threshold)}可用` : '无门槛'} · ${coupon.used ? '已使用' : '结算时可用'}</p></div></article>`).join('') : '<p class="empty">暂无优惠券</p>'}`)
}

function openGarden() {
  const seeds = (app.state.seeds || []).filter((seed) => !seed.harvested)
  const now = Date.now()
  openSheet('我的花园', seeds.length ? seeds.map((seed) => {
    const ready = seed.readyAt && new Date(seed.readyAt).getTime() <= now
    const status = ready ? '花种已成熟，可以收获' : seed.plantedAt ? `生长中 · ${formatDate(seed.readyAt)} 成熟` : '尚未种植'
    return `<article class="seed-card"><div class="seed-icon">${icon('seed')}</div><div class="grow"><h3>${esc(seed.name)}</h3><p>${status}</p></div>${ready ? `<button class="primary-button" data-action="harvest" data-id="${esc(seed.id)}">收获</button>` : seed.plantedAt ? '<span class="status">生长中</span>' : `<button class="primary-button" data-action="plant" data-id="${esc(seed.id)}">种植</button>`}</article>`
  }).join('') : `<div class="empty">${icon('garden')}<p>还没有花种，下单或参与活动可获得</p></div>`)
}

function openBackpack() {
  const flowers = app.state.flowers || []
  openSheet('我的背包', `<div class="checkout-section"><h3>花屿积分</h3><strong class="price">${app.state.score || 0} 分</strong><p>参与接花游戏可累计积分。</p></div>${flowers.length ? flowers.map((flower) => `<article class="seed-card"><div class="seed-icon">${icon('bouquet')}</div><div class="grow"><h3>${esc(flower.name)}</h3><p>可在花艺工作台使用</p></div></article>`).join('') : '<div class="empty">背包暂无花材，先去花园收获吧</div>'}${feature('workshop') ? '<button class="primary-button block-button" data-action="workshop">前往花艺工作台</button>' : ''}`)
}

function openWorkshop() {
  const templates = app.state.workshopTemplates || []
  const flowers = app.state.flowers || []
  const crafts = app.state.crafts || []
  openSheet('花艺工作台', `<p style="color:var(--muted)">现有花材 ${flowers.length} 枝、积分 ${app.state.score || 0}。制作结果与奖励券由服务端保存。</p>${templates.map((template) => {
    const need = Number(template.requiredFlowers ?? template.need ?? 0)
    const cost = Number(template.costScore || 0)
    const disabled = flowers.length < need || Number(app.state.score || 0) < cost
    return `<article class="content-card"><h3>${esc(template.name)}</h3><p>${esc(template.description || template.desc || '')}</p><p>需要 ${need} 枝花材、${cost} 积分 · 完成后获赠工坊奖励券</p><button class="primary-button" data-action="craft" data-id="${esc(template.id)}" ${disabled ? 'disabled' : ''}>开始制作</button></article>`
  }).join('')}${crafts.length ? `<div class="section-heading" style="margin:22px 0 14px"><h2>我的作品</h2></div>${crafts.map((craft) => `<article class="content-card"><h3>${esc(craft.name)}</h3><p>${formatDate(craft.createdAt)}</p></article>`).join('')}` : ''}`)
}

function storeNavigationUri(store) {
  const destination = `${Number(store.lng || 0)},${Number(store.lat || 0)},${store.name || '纯白·花屿'}`
  return `https://uri.amap.com/navigation?to=${encodeURIComponent(destination)}&mode=walk&policy=1&src=huayu&coordinate=wgs84&callnative=0`
}

function renderStorePreview() {
  const target = $('storePreview')
  if (!target) return
  const store = app.state.settings?.store || {}
  const delivery = app.state.settings?.delivery || {}
  const navigation = storeNavigationUri(store)
  const storefrontImage = store.storefrontImage || '/assets/store/storefront.jpg'
  target.innerHTML = `<div class="section-heading"><h2>${esc(store.visitTitle || '到店赏花')}</h2><span>门店实景</span></div><article class="store-home-card">
    <button class="store-home-photo" type="button" data-action="store-info" aria-label="查看门店实景"><img src="${esc(storefrontImage)}" alt="${esc(store.name || '纯白·花屿')}门店外观" loading="lazy"><span>${esc(store.name || '纯白·花屿')}</span></button>
    <div class="store-home-content"><h3>${esc(store.name || '纯白·花屿')}</h3><p class="store-visit-subtitle">${esc(store.visitSubtitle || '来静安花房，看看当季花材与花艺师现场制作。')}</p><p>${icon('map')}${esc(store.address || '')}</p><p>${icon('clock')}营业 ${esc(delivery.bizOpen || '09:00')} - ${esc(delivery.bizClose || '21:00')}</p><div class="store-card-actions"><a class="primary-button" href="${esc(navigation)}" target="_blank" rel="noopener">${icon('map')}门店导航</a><button class="secondary-button" type="button" data-action="store-info">门店详情</button></div></div>
    <button class="store-map-thumb" type="button" data-action="store-info" aria-label="查看门店地图"><img src="/assets/store/map.svg" alt="纯白·花屿位于南京西路1266号的地图示意" loading="lazy"></button>
  </article>`
}

function openStoreInfo() {
  const store = app.state.settings?.store || {}
  const delivery = app.state.settings?.delivery || {}
  const navigation = storeNavigationUri(store)
  const phone = String(store.phone || '').replace(/\s/g, '')
  const storefrontImage = store.storefrontImage || '/assets/store/storefront.jpg'
  const workshopImage = store.workshopImage || '/assets/store/workshop.jpg'
  openSheet(store.visitTitle || '到店赏花', `<div class="store-gallery"><figure><img src="${esc(storefrontImage)}" alt="${esc(store.name || '纯白·花屿')}门店外观"><figcaption>门店外观</figcaption></figure><figure><img src="${esc(workshopImage)}" alt="${esc(store.name || '纯白·花屿')}花艺工作区"><figcaption>花艺工作区</figcaption></figure></div>
    <div class="store-map"><img src="/assets/store/map.svg" alt="门店地图示意，位于上海市静安区南京西路1266号"><a href="${esc(navigation)}" target="_blank" rel="noopener" aria-label="打开高德地图导航">${icon('map')}去这里</a></div>
    <div class="content-card store-contact-card"><h2>${esc(store.name || '纯白·花屿')}</h2><p>${icon('map')}${esc(store.address || '')}</p><p>${icon('phone')}${esc(store.phone || '')}</p><p>${icon('clock')}营业 ${esc(delivery.bizOpen || '09:00')} - ${esc(delivery.bizClose || '21:00')}</p><span class="status">${delivery.acceptOrders === false ? '当前暂停接单' : '当前接受订单与预订'}</span></div>
    <div class="store-detail-actions"><a class="primary-button" href="${esc(navigation)}" target="_blank" rel="noopener">${icon('map')}开始导航</a><a class="secondary-button" href="tel:${esc(phone)}">${icon('phone')}联系门店</a></div>`)
}

function gameDuration() {
  return Math.max(5, Math.min(120, Number(app.state.gameConfig?.duration || 15)))
}

function openGame() {
  openSheet('接花大作战', `<div class="game-stats"><div>剩余次数<br><b>${app.state.gameLeft ?? 0}</b></div><div>本局得分<br><b id="gameScore">0</b></div><div>倒计时<br><b id="gameTime">${gameDuration()}</b></div></div><div class="game-stage" id="gameStage"><button class="game-target" id="gameTarget" type="button" data-action="catch-flower" style="left:40%;top:40%" hidden>${icon('bouquet')}</button></div><button class="primary-button block-button" style="margin-top:15px" type="button" data-action="start-game" ${(app.state.gameLeft ?? 0) <= 0 ? 'disabled' : ''}>开始接花</button><p style="color:var(--muted);text-align:center">点击出现的花束，${gameDuration()} 秒内积累分数。</p>`)
}

function startGame() {
  if (app.game) return
  app.game = { score: 0, time: gameDuration(), timer: null }
  $('gameTarget').hidden = false
  document.querySelector('[data-action="start-game"]').disabled = true
  moveGameTarget()
  app.game.timer = setInterval(async () => {
    if (!app.game) return
    app.game.time -= 1
    if ($('gameTime')) $('gameTime').textContent = app.game.time
    if (app.game.time <= 0) {
      const score = app.game.score
      stopGame(false)
      try {
        await api('/api/games/play', { method: 'POST', body: { score } })
        await loadStore()
        openSheet('游戏结束', `<div class="reward-card">${icon('game')}<h2>本局 ${score} 分</h2><p>积分已保存到服务端账户。</p><button class="primary-button" data-action="game">再玩一次</button></div>`)
      } catch (error) { toast(error.message); closeSheet() }
    }
  }, 1000)
}

function moveGameTarget() {
  const target = $('gameTarget')
  if (!target) return
  target.style.left = `${Math.floor(Math.random() * 75) + 5}%`
  target.style.top = `${Math.floor(Math.random() * 75) + 5}%`
}

function stopGame(remove = true) {
  if (app.game?.timer) clearInterval(app.game.timer)
  app.game = null
  if (remove) $('gameTarget')?.remove()
}

async function openLottery() {
  openSheet('限时抽奖', `<div class="reward-card">${icon('lottery')}<h2>今日剩余 ${app.state.lotteryLeft ?? 0} 次</h2><p>奖品与概率由服务端统一配置，奖励直接发放到账户。</p><button class="primary-button" type="button" data-action="draw-lottery" ${(app.state.lotteryLeft ?? 0) <= 0 ? 'disabled' : ''}>立即抽奖</button></div>`)
}

async function simpleAction(url, body, success, reopen) {
  try {
    const result = await api(url, { method: 'POST', body })
    await loadStore()
    if (success) toast(success)
    if (reopen) await reopen(result)
    return result
  } catch (error) { toast(error.message); return null }
}

document.addEventListener('click', async (event) => {
  const tab = event.target.closest('[data-tab]')
  if (tab) { switchTab(tab.dataset.tab); return }
  const topic = event.target.closest('[data-topic]')
  if (topic) { app.topic = topic.dataset.topic; renderTopics(); renderProducts(); return }
  const category = event.target.closest('[data-category]')
  if (category) { app.category = category.dataset.category; renderCategories(); return }
  const hero = event.target.closest('[data-hero]')
  if (hero) { app.heroIndex = Number(hero.dataset.hero); renderHero(); return }
  const button = event.target.closest('[data-action]')
  if (!button) return
  const action = button.dataset.action
  const id = button.dataset.id
  if (action === 'close-sheet') closeSheet()
  else if (action === 'open-product') openProduct(id)
  else if (action === 'shortcut-category') { app.category = button.dataset.value; switchTab('category'); renderCategories() }
  else if (action === 'detail-quantity') {
    const product = products().find((item) => item.id === app.detailId)
    app.detailQuantity = Math.max(1, Math.min(Number(product?.stock || 1), app.detailQuantity + Number(button.dataset.delta)))
    $('detailQuantity').textContent = app.detailQuantity
  }
  else if (action === 'add-detail') await addDetail(false)
  else if (action === 'buy-detail') await addDetail(true)
  else if (action === 'cart-quantity') await setCart(id, Number(button.dataset.quantity))
  else if (action === 'checkout') openCheckout()
  else if (action === 'orders') openOrders()
  else if (action === 'coupons') await openCoupons()
  else if (action === 'claim-coupon') await simpleAction(`/api/coupons/${encodeURIComponent(id)}/claim`, {}, '领取成功', openCoupons)
  else if (action === 'garden') openGarden()
  else if (action === 'plant') await simpleAction('/api/garden/plant', { seedId: id }, '种植成功', openGarden)
  else if (action === 'harvest') await simpleAction('/api/garden/harvest', { seedId: id }, '收获成功', openGarden)
  else if (action === 'backpack') openBackpack()
  else if (action === 'workshop') openWorkshop()
  else if (action === 'craft') await simpleAction('/api/workshop/craft', { templateId: id }, '制作成功', openWorkshop)
  else if (action === 'store-info') openStoreInfo()
  else if (action === 'game') openGame()
  else if (action === 'start-game') startGame()
  else if (action === 'catch-flower' && app.game) { app.game.score += 2; $('gameScore').textContent = app.game.score; moveGameTarget() }
  else if (action === 'lottery') await openLottery()
  else if (action === 'draw-lottery') {
    button.disabled = true
    const result = await simpleAction('/api/lottery/draw', {}, '', null)
    if (result) openSheet('抽奖结果', `<div class="reward-card">${icon('gift')}<h2>${esc(result.prize?.name || result.prize || result.name || '奖励已发放')}</h2><p>结果已由服务端记录。</p><button class="primary-button" data-action="lottery">返回抽奖</button></div>`)
    else button.disabled = false
  }
  else if (action === 'delivery-method') {
    const previous = app.checkout.deliveryMethod
    const next = button.dataset.value
    if (next === 'pickup' && previous !== 'pickup') app.checkout.deliveryAddress = $('orderAddress').value
    app.checkout.deliveryMethod = next
    document.querySelectorAll('[data-action="delivery-method"]').forEach((item) => item.classList.toggle('active', item === button))
    $('distanceRow').hidden = next === 'pickup'
    if (next === 'pickup') $('orderAddress').value = '门店自提'
    else if (previous === 'pickup') $('orderAddress').value = app.checkout.deliveryAddress || ''
    updateCheckoutTotals()
  }
  else if (action === 'locate') {
    if (!navigator.geolocation) return toast('当前浏览器不支持定位')
    button.disabled = true
    navigator.geolocation.getCurrentPosition((position) => {
      const store = app.state.settings?.store || {}
      const toRad = (number) => number * Math.PI / 180
      const lat1 = toRad(Number(store.lat)), lat2 = toRad(position.coords.latitude)
      const dLat = lat2 - lat1, dLng = toRad(position.coords.longitude) - toRad(Number(store.lng))
      const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2
      const distance = 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
      const distanceInput = $('deliveryDistance')
      if (!distanceInput) { button.disabled = false; return }
      distanceInput.value = Math.min(100, Math.max(0, distance)).toFixed(1)
      updateCheckoutTotals()
      button.disabled = false
      toast('已根据当前位置估算距离')
    }, () => { button.disabled = false; toast('定位未完成，可手动填写距离') }, { timeout: 8000 })
  }
})

document.addEventListener('submit', (event) => {
  if (event.target.id === 'checkoutForm') { event.preventDefault(); submitOrder(event.target) }
})

document.addEventListener('change', async (event) => {
  if (event.target.id === 'sameOrderer') updateSameOrderer()
  if (['checkoutCoupon', 'deliveryDistance'].includes(event.target.id)) updateCheckoutTotals()
  if (event.target.dataset.cartNote) await setCart(event.target.dataset.cartNote, cartQuantity(event.target.dataset.cartNote), event.target.value)
})

$('searchInput').addEventListener('input', renderProducts)
$('sheet').addEventListener('close', () => stopGame(false))
$('sheet').addEventListener('click', (event) => {
  if (event.target === $('sheet')) closeSheet()
})

loadStore({ initial: true }).catch(() => {})
setInterval(() => { if (app.state && !$('sheet').open) loadStore().catch(() => {}) }, 30000)
