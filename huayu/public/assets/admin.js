'use strict'

const $ = (id) => document.getElementById(id)
const icon = (name) => `<svg aria-hidden="true"><use href="/assets/icons.svg#${name}"/></svg>`
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])
const money = (value) => `¥${Number(value || 0).toFixed(2).replace(/\.00$/, '')}`
const formatDate = (value) => value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : ''
const statusList = ['待制作', '制作中', '配送中', '已完成']
const moduleMeta = {
  overview: ['概览', '今日门店状态一眼看清'], products: ['商品', '花束上下架、价格与配方维护'],
  orders: ['订单', '收货信息一键复制，履约状态全端同步'], inventory: ['花材库存', '主花、配材与包装耗材'],
  marketing: ['营销活动', '统一配置前台玩法与优惠'], content: ['内容卡券', '轮播内容与优惠券同源管理'],
  analytics: ['数据报表', '销售结构与履约效率实时统计'], settings: ['门店设置', '门店信息与配送规则']
}
const featureMeta = [
  ['blindbox', '余花盲盒', 'gift'], ['group', '合送花篮', 'bouquet'], ['seedSystem', '种子花园', 'garden'],
  ['workshop', '花艺工坊', 'workshop'], ['game', '接花游戏', 'game'], ['lotteryEnabled', '限时抽奖', 'lottery'],
  ['compass', '花屿罗盘', 'map'], ['care', '花期日历', 'clock'], ['voiceCard', '语音贺卡', 'phone'], ['traceCode', '一束一码', 'order'], ['newUser', '新人优惠', 'ticket']
]

const admin = { state: null, module: 'overview', orderFilter: 'all', toastTimer: null, authenticated: false }

async function api(url, options = {}) {
  const config = { credentials: 'same-origin', ...options }
  if (config.body && typeof config.body !== 'string') {
    config.headers = { 'Content-Type': 'application/json', ...config.headers }
    config.body = JSON.stringify(config.body)
  }
  const response = await fetch(url, config)
  const data = await response.json().catch(() => ({}))
  if (response.status === 401 && !url.endsWith('/login')) {
    showLogin()
    throw new Error('请先登录运营工作台')
  }
  if (!response.ok) throw new Error(data.error || data.message || `请求失败（${response.status}）`)
  return data
}

function toast(message) {
  const element = $('adminToast')
  element.textContent = message
  element.classList.add('show')
  clearTimeout(admin.toastTimer)
  admin.toastTimer = setTimeout(() => element.classList.remove('show'), 2200)
}

function showLogin() {
  admin.authenticated = false
  $('loginScreen').hidden = false
  $('adminApp').hidden = true
}

async function loadAdmin({ initial = false } = {}) {
  try {
    admin.state = await api('/api/admin/state')
    admin.authenticated = true
    $('loginScreen').hidden = true
    $('adminApp').hidden = false
    render()
  } catch (error) {
    if (!initial) toast(error.message)
    else if (admin.authenticated) showLogin()
  }
}

function allOrders() { return admin.state?.orders || [] }
function allProducts() { return admin.state?.products || [] }
function inventory() { return admin.state?.inventory || [] }
function remain(item) { return Math.max(0, Number(item.stock || 0) - Number(item.sold || 0)) }
function lowStock() { return inventory().filter((item) => remain(item) <= Number(item.warning || 0)) }
function matches(item) {
  const query = $('adminSearch').value.trim().toLowerCase()
  return !query || JSON.stringify(item).toLowerCase().includes(query)
}
function analytics() { return admin.state?.analytics || {} }
function paidOrders() { return allOrders().filter((order) => order.paymentStatus === 'paid' || order.paymentStatus === '模拟已支付') }
function revenue() { return paidOrders().reduce((sum, order) => sum + Number(order.total || 0), 0) }
function localDay(value) { const date = new Date(value); return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}` }
function todayOrders() {
  const today = localDay(new Date())
  return allOrders().filter((order) => localDay(order.createdAt) === today)
}
function pendingOrders() { return allOrders().filter((order) => order.status === '待制作') }

function render() {
  if (!admin.state) return
  document.querySelectorAll('[data-module]').forEach((button) => button.classList.toggle('active', button.dataset.module === admin.module))
  $('moduleTitle').textContent = moduleMeta[admin.module][0]
  $('moduleSubtitle').textContent = moduleMeta[admin.module][1]
  const low = lowStock()
  $('lowStockAlert').innerHTML = low.length ? `<button class="stock-alert" data-action="go-inventory">${icon('warning')}<span><strong>${low.length} 项花材需要补货</strong><br>${low.map((item) => `${esc(item.name)}（剩 ${remain(item)}${esc(item.unit || '')}）`).join('、')}</span></button>` : ''
  const renderers = { overview: renderOverview, products: renderProducts, orders: renderOrders, inventory: renderInventory, marketing: renderMarketing, content: renderContent, analytics: renderAnalytics, settings: renderSettings }
  $('moduleContent').innerHTML = renderers[admin.module]()
}

function metric(label, value, note, action) {
  const content = `<div class="kpi-label">${label}</div><div class="kpi-value">${value}</div><div class="kpi-note">${note}</div>`
  if (!action) return `<article class="kpi">${content}</article>`
  return `<button class="kpi kpi-link" type="button" data-action="${action}" aria-label="${label}，查看对应页面" title="点击查看${label}">${content}</button>`
}

function featureSwitches(keys) {
  return `<div class="feature-grid">${featureMeta.filter(([key]) => !keys || keys.includes(key)).map(([key, label, glyph]) => {
    const enabled = admin.state.features?.[key] !== false
    return `<div class="feature-switch"><span>${icon(glyph)}${label}</span><button class="switch ${enabled ? 'on' : ''}" type="button" role="switch" aria-checked="${enabled}" aria-label="${label}" data-action="toggle-feature" data-key="${key}"></button></div>`
  }).join('')}</div>`
}

function salesStructure() {
  if (Array.isArray(analytics().salesStructure)) return analytics().salesStructure.map((item) => ({ label: item.label || item.category, value: Number(item.value ?? item.percent ?? 0), count: Number(item.count || 0) }))
  if (analytics().salesStructure && typeof analytics().salesStructure === 'object') return Object.entries(analytics().salesStructure).map(([label, value]) => ({ label, value: Number(value), count: 0 }))
  const totals = {}
  let all = 0
  paidOrders().forEach((order) => (order.items || []).forEach((item) => {
    const category = item.category || allProducts().find((product) => product.id === item.productId)?.category || '其他'
    const value = Number(item.quantity || 0)
    totals[category] = (totals[category] || 0) + value
    all += value
  }))
  return Object.entries(totals).map(([label, value]) => ({ label, value: all ? Math.round(value / all * 100) : 0, count: value }))
}

function bars(items) {
  const list = items.length ? items : [{ label: '暂无数据', value: 0 }]
  return `<div class="bars">${list.map((item) => `<div class="bar-column"><span class="bar-value">${Number(item.value || 0)}%</span><div class="bar" style="height:${Math.max(8, Number(item.value || 0) * 1.25)}px"></div><span class="bar-label">${esc(item.label)}</span></div>`).join('')}</div>`
}

function renderOverview() {
  const a = analytics()
  const todayCount = Number(a.todayOrders ?? a.todayOrderCount ?? todayOrders().length)
  const total = Number(a.totalRevenue ?? a.revenue ?? revenue())
  const onSale = allProducts().filter((product) => product.status === '上架').length
  const hour = new Date().getHours()
  const greeting = hour < 11 ? '早上好' : hour < 18 ? '下午好' : '晚上好'
  return `<div class="section-title"><div><h2>${greeting}，花房</h2><p>${new Date().toLocaleDateString('zh-CN')} · 数据来自统一运营服务端</p></div><button class="primary-button" data-action="new-product">${icon('plus')} 新建商品</button></div>
    <div class="kpis">${metric('今日订单', todayCount, `全部门店订单 ${allOrders().length} 笔`, 'go-today-orders')}${metric('待制作', pendingOrders().length, '需要优先处理', 'go-pending-orders')}${metric('在售商品', onSale, `花材预警 ${lowStock().length} 项`, 'go-products')}${metric('累计销售额', money(total), '仅统计模拟已支付订单', 'go-analytics')}</div>
    <section class="panel"><div class="panel-head"><h3>常用营销开关</h3><span>保存后立即影响前台</span></div>${featureSwitches(['blindbox', 'group', 'seedSystem', 'workshop', 'game', 'lotteryEnabled'])}</section>
    <div class="grid-two"><section class="panel"><div class="panel-head"><h3>销售结构</h3><span>按实际已售商品件数</span></div>${bars(salesStructure())}</section><section class="panel"><div class="panel-head"><h3>今天要做</h3><span>运营任务</span></div><div class="todo-list"><button class="todo-item" data-action="go-orders"><i></i><b>处理待制作订单</b><span>${pendingOrders().length} 单</span></button><button class="todo-item" data-action="go-inventory"><i></i><b>补充低库存花材</b><span>${lowStock().length} 项</span></button><button class="todo-item" data-action="go-marketing"><i></i><b>核对营销活动配置</b><span>每日</span></button></div></section></div>`
}

function renderProducts() {
  const list = allProducts().filter(matches)
  return `<div class="section-title"><div><h2>商品</h2><p>共 ${allProducts().length} 款花礼，前台实时读取此处的价格与状态</p></div><button class="primary-button" data-action="new-product">${icon('plus')} 新建商品</button></div>
    <div class="table-wrap"><table><thead><tr><th>花礼</th><th>分类</th><th>售价 / 原价</th><th>可售库存</th><th>状态</th><th>操作</th></tr></thead><tbody>${list.map((product) => `<tr><td data-label="花礼"><div class="product-cell"><img class="thumb" src="${esc(product.image)}" alt=""><strong>${esc(product.name)}</strong></div></td><td data-label="分类"><span class="category-pill">${esc(product.category)}</span></td><td data-label="售价 / 原价"><strong>${money(product.price)}</strong> <del>${money(product.marketPrice)}</del></td><td data-label="可售库存"><span class="stock-number ${Number(product.stock) <= 10 ? 'low' : ''}">${Number(product.stock || 0)} 件</span></td><td data-label="状态"><span class="badge ${product.status === '上架' ? 'on' : 'off'}">${esc(product.status)}</span></td><td data-label="操作"><div class="row-actions"><button class="secondary-button small-button" data-action="edit-product" data-id="${esc(product.id)}">编辑</button><button class="secondary-button small-button" data-action="toggle-product" data-id="${esc(product.id)}">${product.status === '上架' ? '下架' : '上架'}</button></div></td></tr>`).join('') || '<tr><td>没有匹配商品</td></tr>'}</tbody></table></div>`
}

function orderCard(order) {
  const items = order.items || []
  const first = items[0]
  const product = allProducts().find((item) => item.id === first?.productId)
  const image = product?.image || '/assets/products/mixed.jpg'
  const quantity = items.reduce((sum, item) => sum + Number(item.quantity || 0), 0)
  return `<article class="order-card"><div class="order-card-head"><div class="order-number">${esc(order.id)}${first ? `<img src="${esc(image)}" alt=""><span class="badge">${quantity} 件</span>` : ''}</div><span class="order-date">${formatDate(order.createdAt)}</span></div><div class="order-card-body">
    <div class="ship-title">收货信息（点击右侧复制完整信息）</div><div class="ship-card"><div class="ship-main"><div class="ship-person"><strong>${esc(order.receiverName || order.name || '顾客')}</strong><span>${esc(order.receiverPhone || order.phone || '')}</span><div class="ship-address">${icon('map')}${esc(order.address || '未填写地址')}</div></div><button class="primary-button small-button" data-action="copy-order" data-id="${esc(order.id)}">${icon('copy')} 复制</button></div><div class="copy-mini"><button data-action="copy-field" data-id="${esc(order.id)}" data-field="receiverName">收货人</button><button data-action="copy-field" data-id="${esc(order.id)}" data-field="receiverPhone">收货电话</button><button data-action="copy-field" data-id="${esc(order.id)}" data-field="address">地址</button></div></div>
    <div class="order-items-detail">${items.map((item) => `${esc(item.name)} × ${item.quantity}`).join('<br>')}</div>
    <div class="order-fields"><label>金额</label><strong>${money(order.total)}</strong><label>状态</label><select data-order-status="${esc(order.id)}" aria-label="订单 ${esc(order.id)} 状态">${statusList.map((status) => `<option ${order.status === status ? 'selected' : ''}>${status}</option>`).join('')}</select><label>配送</label><span>${order.deliveryMethod === 'pickup' ? '到店自取' : `同城配送 · ${Number(order.distance || 0)}km`} · ${esc(order.shipSlot || '')}</span><label>操作</label><div class="order-actions"><button class="secondary-button small-button" data-action="trace-code" data-id="${esc(order.id)}">一束一码</button><button class="secondary-button small-button" data-action="order-detail" data-id="${esc(order.id)}">详情</button></div></div>
  </div></article>`
}

function renderOrders() {
  const rank = (status) => statusList.indexOf(status)
  const filter = admin.orderFilter || 'all'
  const scoped = filter === 'today' ? todayOrders() : filter === 'pending' ? pendingOrders() : allOrders()
  const list = scoped.filter(matches).sort((a, b) => rank(a.status) - rank(b.status) || new Date(b.createdAt) - new Date(a.createdAt))
  const title = filter === 'today' ? '今日订单' : filter === 'pending' ? '待制作订单' : '订单'
  return `<div class="section-title"><div><h2>${title}</h2><p>共 ${list.length} 笔，状态修改后顾客端可读取</p></div>${filter !== 'all' ? '<button class="secondary-button" data-action="go-orders">全部订单</button>' : ''}</div><div class="order-list">${list.map(orderCard).join('') || '<div class="empty">没有匹配订单</div>'}</div>`
}

function renderInventory() {
  const list = inventory().filter(matches)
  return `<div class="section-title"><div><h2>花材库存</h2><p>剩余数量 = 进货总量 − 已售，订单扣减由服务端事务完成</p></div></div><div class="table-wrap"><table><thead><tr><th>花材 / 耗材</th><th>分类</th><th>进货总量</th><th>已售</th><th>剩余数量</th><th>预警线</th><th>供应商</th><th>操作</th></tr></thead><tbody>${list.map((item) => `<tr><td data-label="花材"><strong>${esc(item.name)}</strong></td><td data-label="分类">${esc(item.category || '花材')}</td><td data-label="进货总量">${Number(item.stock || 0)} ${esc(item.unit || '')}</td><td data-label="已售">${Number(item.sold || 0)} ${esc(item.unit || '')}</td><td data-label="剩余数量"><strong class="stock-number ${remain(item) <= Number(item.warning) ? 'low' : ''}">${remain(item)} ${esc(item.unit || '')}</strong>${remain(item) <= Number(item.warning) ? '<div class="inventory-warning">需要补货</div>' : ''}</td><td data-label="预警线">${Number(item.warning || 0)} ${esc(item.unit || '')}</td><td data-label="供应商">${esc(item.supplier || '—')}</td><td data-label="操作"><button class="secondary-button small-button" data-action="edit-inventory" data-id="${esc(item.id)}">调整</button></td></tr>`).join('')}</tbody></table></div>`
}

function couponCards() {
  const list = (admin.state.coupons || []).filter(matches)
  return `<div class="coupon-admin-grid">${list.map((coupon) => `<article class="coupon-admin-card"><div class="card-row"><h3>${esc(coupon.title)}</h3><strong>${money(coupon.amount)}</strong></div><p>${coupon.threshold ? `满${money(coupon.threshold)}可用` : '无门槛'} · ${esc(coupon.tag || '通用')}</p><span class="badge ${['inactive', '停用'].includes(coupon.status) ? 'off' : 'on'}">${['inactive', '停用'].includes(coupon.status) ? '停用' : '进行中'}</span><div class="row-actions" style="margin-top:13px"><button class="secondary-button small-button" data-action="edit-coupon" data-id="${esc(coupon.id)}">编辑</button></div></article>`).join('')}</div>`
}

function renderMarketing() {
  return `<div class="section-title"><div><h2>营销活动</h2><p>开关、优惠和玩法参数由前台实时读取</p></div><button class="secondary-button" data-action="marketing-config">玩法参数</button></div><section class="panel"><div class="panel-head"><h3>玩法开关</h3><span>全端同源</span></div>${featureSwitches()}</section><div class="section-title"><div><h2>优惠券</h2><p>领取和核销均使用这里的配置</p></div><button class="primary-button" data-action="new-coupon">新建优惠</button></div>${couponCards()}`
}

function renderContent() {
  const banners = (admin.state.banners || []).filter(matches)
  return `<div class="section-title"><div><h2>首页轮播</h2><p>显示状态与文案直接同步前台</p></div><button class="primary-button" data-action="new-banner">新增轮播</button></div><div class="banner-grid">${banners.map((banner) => `<article class="banner-card"><img src="${esc(banner.image)}" alt="${esc(banner.title)}"><div><h3>${esc(banner.title)}</h3><p>${esc(banner.subtitle || '')}</p><span class="badge ${['active', '显示', '上架', '启用'].includes(banner.status) ? 'on' : 'off'}">${['active', '显示', '上架', '启用'].includes(banner.status) ? '显示' : '隐藏'}</span><div class="row-actions" style="margin-top:12px"><button class="secondary-button small-button" data-action="edit-banner" data-id="${esc(banner.id)}">编辑</button></div></div></article>`).join('')}</div><div class="section-title" style="margin-top:28px"><div><h2>内容卡券</h2><p>优惠券与营销模块使用同一份数据</p></div><button class="primary-button" data-action="new-coupon">新增卡券</button></div>${couponCards()}`
}

function renderAnalytics() {
  const a = analytics()
  const total = Number(a.totalRevenue ?? a.revenue ?? revenue())
  const count = paidOrders().length
  const average = Number(a.averageOrderValue ?? a.avgOrderValue ?? (count ? Math.round(total / count) : 0))
  const repeat = Number(a.repeatRate ?? a.repurchaseRate ?? a.repeatPurchaseRate ?? 0)
  const status = statusList.map((label) => {
    const fromApi = Array.isArray(a.statusDistribution) ? a.statusDistribution.find((item) => (item.status || item.label) === label) : null
    return { label, value: Number(fromApi?.count ?? allOrders().filter((order) => order.status === label).length), raw: true }
  })
  return `<div class="section-title"><div><h2>数据报表</h2><p>所有指标根据当前订单与花材剩余量实时计算</p></div></div><div class="kpis">${metric('订单总额', money(total), '模拟已支付')}${metric('今日客单价', money(average), `今日 ${todayOrders().filter((order) => order.paymentStatus === 'paid').length} 笔已支付订单`)}${metric('今日订单', Number(a.todayOrders ?? a.todayOrderCount ?? todayOrders().length), `全部 ${allOrders().length} 笔`)}${metric('真实复购率', `${repeat}%`, '按重复下单顾客计算')}</div><div class="grid-two"><section class="panel"><div class="panel-head"><h3>订单状态分布</h3><span>实时履约数据</span></div><div class="bars">${status.map((item) => `<div class="bar-column"><span class="bar-value">${item.value}</span><div class="bar" style="height:${Math.max(8, item.value * 24)}px"></div><span class="bar-label">${item.label}</span></div>`).join('')}</div></section><section class="panel"><div class="panel-head"><h3>销售结构</h3><span>按实际商品件数</span></div>${bars(salesStructure())}</section></div><section class="panel"><div class="panel-head"><h3>经营提示</h3><span>由当前数据生成</span></div><div class="todo-list"><div class="todo-item"><i></i><b>待制作订单</b><span>${pendingOrders().length} 单</span></div><div class="todo-item"><i></i><b>低库存花材</b><span>${lowStock().length} 项</span></div><div class="todo-item"><i></i><b>有复购行为的顾客</b><span>${repeat}%</span></div></div></section>`
}

function renderSettings() {
  const store = admin.state.settings?.store || {}
  const delivery = admin.state.settings?.delivery || {}
  const storefrontImage = store.storefrontImage || '/assets/store/storefront.jpg'
  const workshopImage = store.workshopImage || '/assets/store/workshop.jpg'
  return `<div class="section-title"><div><h2>门店设置</h2><p>保存后影响前台配送费、营业状态、到店赏花和门店导航</p></div></div>
    <form id="settingsForm" class="settings-grid">
      <section class="panel"><div class="panel-head"><h3>门店信息</h3></div><div class="form-grid"><div class="form-row"><label for="storeName">门店名称</label><input id="storeName" name="storeName" value="${esc(store.name || '')}" required></div><div class="form-row"><label for="storePhone">联系电话</label><input id="storePhone" name="storePhone" value="${esc(store.phone || '')}" required></div><div class="form-row"><label for="storeAddress">门店地址</label><textarea id="storeAddress" name="storeAddress" required>${esc(store.address || '')}</textarea></div><div class="form-row two"><div class="form-row"><label for="storeLng">经度</label><input id="storeLng" name="storeLng" type="number" step="any" value="${Number(store.lng || 0)}" required></div><div class="form-row"><label for="storeLat">纬度</label><input id="storeLat" name="storeLat" type="number" step="any" value="${Number(store.lat || 0)}" required></div></div></div></section>
      <section class="panel"><div class="panel-head"><h3>配送与营业</h3></div><div class="form-grid"><div class="form-row two"><div class="form-row"><label for="radius">免配送费半径（公里）</label><input id="radius" name="radius" type="number" min="0" step="0.1" value="${Number(delivery.radius || 0)}" required></div><div class="form-row"><label for="perKm">超出每公里费用</label><input id="perKm" name="perKm" type="number" min="0" step="0.01" value="${Number(delivery.perKm || 0)}" required></div></div><div class="form-row two"><div class="form-row"><label for="timeStart">配送开始</label><input id="timeStart" name="timeStart" type="time" value="${esc(delivery.timeStart || '10:00')}" required></div><div class="form-row"><label for="timeEnd">配送结束</label><input id="timeEnd" name="timeEnd" type="time" value="${esc(delivery.timeEnd || '12:00')}" required></div></div><div class="form-row two"><div class="form-row"><label for="bizOpen">营业开始</label><input id="bizOpen" name="bizOpen" type="time" value="${esc(delivery.bizOpen || '09:00')}" required></div><div class="form-row"><label for="bizClose">营业结束</label><input id="bizClose" name="bizClose" type="time" value="${esc(delivery.bizClose || '21:00')}" required></div></div><label class="check-row"><input name="acceptOrders" type="checkbox" ${delivery.acceptOrders !== false ? 'checked' : ''}>当前接受订单与预订</label></div></section>
      <section class="panel visit-settings"><div class="panel-head"><h3>到店赏花</h3><span>展示于前台“我的”页面</span></div><div class="form-grid"><div class="form-row"><label for="visitTitle">展示标题</label><input id="visitTitle" name="visitTitle" maxlength="80" value="${esc(store.visitTitle || '到店赏花')}" required></div><div class="form-row"><label for="visitSubtitle">展示副标题</label><textarea id="visitSubtitle" name="visitSubtitle" maxlength="200" required>${esc(store.visitSubtitle || '来静安花房，看看当季花材与花艺师现场制作。')}</textarea></div></div><div class="settings-store-images"><label>门店外观图片<img src="${esc(storefrontImage)}" alt="门店外观图片预览"><input name="storefrontImage" value="${esc(storefrontImage)}" maxlength="500" required></label><label>花艺工作区图片<img src="${esc(workshopImage)}" alt="花艺工作区图片预览"><input name="workshopImage" value="${esc(workshopImage)}" maxlength="500" required></label></div><p class="settings-hint">图片支持本地资源路径或完整图片地址，保存后同步到“我的”页面及门店详情。</p><button class="primary-button" type="submit">保存全部门店设置</button></section>
    </form>`
}

function openDrawer(title, html) {
  $('drawerTitle').textContent = title
  $('drawerBody').innerHTML = html
  if (!$('drawer').open) $('drawer').showModal()
}

function closeDrawer() { if ($('drawer').open) $('drawer').close() }

function recipeRow(inventoryId = '', quantity = 1) {
  return `<div class="recipe-row"><select data-recipe-id required><option value="">选择花材</option>${inventory().map((item) => `<option value="${esc(item.id)}" ${item.id === inventoryId ? 'selected' : ''}>${esc(item.name)}（剩 ${remain(item)}${esc(item.unit || '')}）</option>`).join('')}</select><input data-recipe-quantity type="number" min="0.01" step="0.01" value="${Number(quantity)}" required aria-label="每件用量"><button type="button" data-action="remove-recipe" aria-label="删除配方行">${icon('close')}</button></div>`
}

function openProduct(id) {
  const product = allProducts().find((item) => item.id === id) || { name: '', category: '告白', price: 128, marketPrice: 168, status: '上架', image: '/assets/products/mixed.jpg', description: '', tags: [], recipes: {} }
  const recipes = product.recipes || {}
  openDrawer(id ? '编辑商品' : '新建商品', `<form id="productForm" data-id="${esc(id || '')}" class="form-grid"><div class="form-row"><label for="productName">商品名称</label><input id="productName" name="name" value="${esc(product.name)}" required maxlength="40"></div><div class="form-row two"><div class="form-row"><label for="productCategory">分类</label><select id="productCategory" name="category">${['告白', '花束', '生日', '慰问', '盲盒'].map((category) => `<option ${product.category === category ? 'selected' : ''}>${category}</option>`).join('')}</select></div><div class="form-row"><label for="productStatus">销售状态</label><select id="productStatus" name="status"><option ${product.status === '上架' ? 'selected' : ''}>上架</option><option ${product.status === '下架' ? 'selected' : ''}>下架</option></select></div></div><div class="form-row two"><div class="form-row"><label for="productPrice">售价</label><input id="productPrice" name="price" type="number" min="0.01" step="0.01" value="${Number(product.price)}" required></div><div class="form-row"><label for="marketPrice">原价</label><input id="marketPrice" name="marketPrice" type="number" min="0" step="0.01" value="${Number(product.marketPrice)}" required></div></div><div class="form-row"><label for="productImage">图片路径</label><input id="productImage" name="image" value="${esc(product.image)}" required></div><div class="form-row"><label for="productDescription">商品描述</label><textarea id="productDescription" name="description" maxlength="300">${esc(product.description || '')}</textarea></div><div class="form-row"><label for="productTags">标签（逗号分隔）</label><input id="productTags" name="tags" value="${esc((product.tags || []).join(','))}"></div><div class="form-row"><span class="form-label">花材配方（至少一项）</span><div id="recipeRows">${Object.keys(recipes).length ? Object.entries(recipes).map(([key, value]) => recipeRow(key, value)).join('') : recipeRow()}</div><button class="secondary-button small-button" type="button" data-action="add-recipe">添加花材</button><small>可售库存由所有关联花材的最小可制作数量决定。</small></div><div class="drawer-footer"><button class="secondary-button" type="button" data-action="close-drawer">取消</button><button class="primary-button" type="submit">保存商品</button></div></form>`)
}

function openInventory(id) {
  const item = inventory().find((entry) => entry.id === id)
  if (!item) return
  openDrawer('调整花材', `<form id="inventoryForm" data-id="${esc(id)}" class="form-grid"><section class="panel"><h3>${esc(item.name)}</h3><p>已售 ${Number(item.sold || 0)} ${esc(item.unit || '')}，当前剩余 ${remain(item)} ${esc(item.unit || '')}</p></section><div class="form-row"><label for="inventoryStock">进货总量</label><input id="inventoryStock" name="stock" type="number" min="${Number(item.sold || 0)}" step="1" value="${Number(item.stock || 0)}" required></div><div class="form-row"><label for="inventoryWarning">低库存预警线</label><input id="inventoryWarning" name="warning" type="number" min="0" step="1" value="${Number(item.warning || 0)}" required></div><div class="form-row"><label for="inventorySupplier">供应商</label><input id="inventorySupplier" name="supplier" value="${esc(item.supplier || '')}"></div><div class="form-row"><label for="inventorySold">已售数量（由订单生成）</label><input id="inventorySold" value="${Number(item.sold || 0)}" readonly></div><div class="drawer-footer"><button class="secondary-button" type="button" data-action="close-drawer">取消</button><button class="primary-button" type="submit">保存库存</button></div></form>`)
}

function openOrder(id) {
  const order = allOrders().find((item) => item.id === id)
  if (!order) return
  openDrawer('订单详情', `<div class="form-grid"><section class="panel"><div class="panel-head"><h3>${esc(order.id)}</h3><span class="badge on">${esc(order.status)}</span></div><p>${formatDate(order.createdAt)}</p><p>${(order.items || []).map((item) => `${esc(item.name)} × ${item.quantity}`).join('<br>')}</p></section><section class="panel"><h3>订货人</h3><p>${esc(order.ordererName || '—')} · ${esc(order.ordererPhone || '')}</p><h3>收货人</h3><p>${esc(order.receiverName || '')} · ${esc(order.receiverPhone || '')}</p><p>${esc(order.address || '')}</p></section><section class="panel"><h3>费用明细</h3><p>商品小计：${money(order.subtotal)}</p><p>配送费：${money(order.deliveryFee)}</p><p>优惠：−${money(order.discount)}</p><h2>${money(order.total)}</h2><p>支付状态：模拟已支付</p><p>配送时段：${esc(order.shipSlot || '')}</p><p>备注：${esc(order.note || '无')}</p></section></div>`)
}

function openCoupon(id) {
  const coupon = (admin.state.coupons || []).find((item) => item.id === id) || { title: '', amount: 10, threshold: 0, tag: '通用', status: '进行中' }
  openDrawer(id ? '编辑优惠券' : '新建优惠券', `<form id="couponForm" data-id="${esc(id || '')}" class="form-grid"><div class="form-row"><label for="couponTitle">优惠名称</label><input id="couponTitle" name="title" value="${esc(coupon.title)}" required></div><div class="form-row two"><div class="form-row"><label for="couponAmount">减免金额</label><input id="couponAmount" name="amount" type="number" min="0.01" step="0.01" value="${Number(coupon.amount)}" required></div><div class="form-row"><label for="couponThreshold">使用门槛</label><input id="couponThreshold" name="threshold" type="number" min="0" step="0.01" value="${Number(coupon.threshold || 0)}" required></div></div><div class="form-row"><label for="couponTag">标签</label><input id="couponTag" name="tag" value="${esc(coupon.tag || '')}"></div><div class="form-row"><label for="couponStatus">状态</label><select id="couponStatus" name="status"><option ${!['inactive', '停用'].includes(coupon.status) ? 'selected' : ''}>进行中</option><option ${['inactive', '停用'].includes(coupon.status) ? 'selected' : ''}>停用</option></select></div><div class="drawer-footer"><button class="secondary-button" type="button" data-action="close-drawer">取消</button><button class="primary-button" type="submit">保存优惠</button></div></form>`)
}

function openBanner(id) {
  const banner = (admin.state.banners || []).find((item) => item.id === id) || { title: '', subtitle: '', image: '/assets/products/mixed.jpg', productId: allProducts()[0]?.id, status: '显示' }
  openDrawer(id ? '编辑轮播' : '新增轮播', `<form id="bannerForm" data-id="${esc(id || '')}" class="form-grid"><div class="form-row"><label for="bannerTitle">主标题</label><input id="bannerTitle" name="title" value="${esc(banner.title)}" required></div><div class="form-row"><label for="bannerSubtitle">副标题</label><textarea id="bannerSubtitle" name="subtitle">${esc(banner.subtitle || '')}</textarea></div><div class="form-row"><label for="bannerImage">图片路径</label><input id="bannerImage" name="image" value="${esc(banner.image)}" required></div><div class="form-row"><label for="bannerProduct">关联商品</label><select id="bannerProduct" name="productId">${allProducts().map((product) => `<option value="${esc(product.id)}" ${banner.productId === product.id ? 'selected' : ''}>${esc(product.name)}</option>`).join('')}</select></div><div class="form-row"><label for="bannerStatus">显示状态</label><select id="bannerStatus" name="status"><option ${!['inactive', '隐藏'].includes(banner.status) ? 'selected' : ''}>显示</option><option ${['inactive', '隐藏'].includes(banner.status) ? 'selected' : ''}>隐藏</option></select></div><div class="drawer-footer"><button class="secondary-button" type="button" data-action="close-drawer">取消</button><button class="primary-button" type="submit">保存轮播</button></div></form>`)
}

function openMarketingConfig() {
  const lottery = admin.state.lottery || {}
  const game = admin.state.gameConfig || {}
  openDrawer('玩法参数', `<form id="marketingForm" class="form-grid"><section class="panel"><h3>限时抽奖</h3><div class="form-row"><label for="lotteryDaily">每日次数</label><input id="lotteryDaily" name="lotteryDaily" type="number" min="0" step="1" value="${Number(lottery.dailyLimit ?? 3)}" required></div></section><section class="panel"><h3>接花游戏</h3><div class="form-row"><label for="gameDaily">每日次数</label><input id="gameDaily" name="gameDaily" type="number" min="0" step="1" value="${Number(game.dailyLimit ?? 5)}" required></div><div class="form-row"><label for="gameDuration">游戏时长（秒）</label><input id="gameDuration" name="gameDuration" type="number" min="5" max="120" step="1" value="${Number(game.duration ?? 60)}" required></div></section><div class="drawer-footer"><button class="secondary-button" type="button" data-action="close-drawer">取消</button><button class="primary-button" type="submit">保存玩法参数</button></div></form>`)
}

async function mutate(url, method, body, message) {
  try {
    await api(url, { method, body })
    await loadAdmin()
    closeDrawer()
    if (message) toast(message)
    return true
  } catch (error) { toast(error.message); return false }
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('已复制') }
  catch { toast('复制失败，请手动选择') }
}

$('loginForm').addEventListener('submit', async (event) => {
  event.preventDefault()
  const form = event.target
  const button = form.querySelector('[type=submit]')
  button.disabled = true
  try {
    await api('/api/admin/login', { method: 'POST', body: { username: form.elements.username.value, password: form.elements.password.value } })
    await loadAdmin()
  } catch (error) { toast(error.message) }
  finally { button.disabled = false }
})

$('logoutButton').addEventListener('click', async () => {
  await api('/api/admin/logout', { method: 'POST', body: {} }).catch(() => {})
  admin.state = null
  showLogin()
})

document.addEventListener('click', async (event) => {
  const moduleButton = event.target.closest('[data-module]')
  if (moduleButton) { admin.module = moduleButton.dataset.module; admin.orderFilter = 'all'; $('adminSearch').value = ''; render(); window.scrollTo({ top: 0, behavior: 'smooth' }); return }
  const button = event.target.closest('[data-action]')
  if (!button) return
  const action = button.dataset.action
  const id = button.dataset.id
  if (action === 'close-drawer') closeDrawer()
  else if (action === 'new-product') openProduct()
  else if (action === 'edit-product') openProduct(id)
  else if (action === 'toggle-product') {
    const product = allProducts().find((item) => item.id === id)
    if (product) await mutate(`/api/admin/products/${encodeURIComponent(id)}`, 'PATCH', { status: product.status === '上架' ? '下架' : '上架' }, '商品状态已同步前台')
  }
  else if (action === 'edit-inventory') openInventory(id)
  else if (action === 'order-detail') openOrder(id)
  else if (action === 'new-coupon') openCoupon()
  else if (action === 'edit-coupon') openCoupon(id)
  else if (action === 'new-banner') openBanner()
  else if (action === 'edit-banner') openBanner(id)
  else if (action === 'marketing-config') openMarketingConfig()
  else if (action === 'add-recipe') $('recipeRows').insertAdjacentHTML('beforeend', recipeRow())
  else if (action === 'remove-recipe') button.closest('.recipe-row')?.remove()
  else if (action === 'toggle-feature') {
    const key = button.dataset.key
    const features = { ...admin.state.features, [key]: admin.state.features?.[key] === false }
    await mutate('/api/admin/features', 'PATCH', { features }, '营销开关已生效')
  }
  else if (action === 'go-inventory') { admin.module = 'inventory'; render() }
  else if (action === 'go-orders' || action === 'go-today-orders' || action === 'go-pending-orders') {
    admin.module = 'orders'
    admin.orderFilter = action === 'go-today-orders' ? 'today' : action === 'go-pending-orders' ? 'pending' : 'all'
    $('adminSearch').value = ''
    render()
  }
  else if (action === 'go-products' || action === 'go-analytics') {
    admin.module = action === 'go-products' ? 'products' : 'analytics'
    $('adminSearch').value = ''
    render()
  }
  else if (action === 'go-marketing') { admin.module = 'marketing'; render() }
  else if (action === 'copy-order') {
    const order = allOrders().find((item) => item.id === id)
    if (order) await copyText(`订货人：${order.ordererName || ''}\n订货电话：${order.ordererPhone || ''}\n收货人：${order.receiverName || ''}\n收货电话：${order.receiverPhone || ''}\n地址：${order.address || ''}`)
  }
  else if (action === 'copy-field') {
    const order = allOrders().find((item) => item.id === id)
    if (order) await copyText(order[button.dataset.field] || '')
  }
  else if (action === 'trace-code') openSheetTrace(id)
})

function openSheetTrace(id) {
  openDrawer('一束一码', `<div class="reward-card" style="text-align:center;padding:35px 15px">${icon('order')}<h2>${esc(id)}</h2><p>溯源码：HY-${esc(String(id).replace(/\D/g, '').slice(-10))}</p><p>订单商品、制作状态与配送信息均以此订单号为准。</p></div>`)
}

document.addEventListener('change', async (event) => {
  if (event.target.dataset.orderStatus) {
    await mutate(`/api/admin/orders/${encodeURIComponent(event.target.dataset.orderStatus)}`, 'PATCH', { status: event.target.value }, '订单状态已同步')
  }
})

document.addEventListener('submit', async (event) => {
  const form = event.target
  if (form.id === 'loginForm') return
  event.preventDefault()
  if (form.id === 'productForm') {
    const recipes = {}
    form.querySelectorAll('.recipe-row').forEach((row) => {
      const key = row.querySelector('[data-recipe-id]').value
      if (key) recipes[key] = Number(row.querySelector('[data-recipe-quantity]').value)
    })
    if (!Object.keys(recipes).length) return toast('请至少配置一项花材')
    const body = { name: form.elements.name.value.trim(), category: form.elements.category.value, price: Number(form.elements.price.value), marketPrice: Number(form.elements.marketPrice.value), status: form.elements.status.value, image: form.elements.image.value.trim(), description: form.elements.description.value.trim(), tags: form.elements.tags.value.split(/[,，]/).map((tag) => tag.trim()).filter(Boolean), recipes }
    const id = form.dataset.id
    await mutate(id ? `/api/admin/products/${encodeURIComponent(id)}` : '/api/admin/products', id ? 'PATCH' : 'POST', body, '商品已保存并同步前台')
  }
  else if (form.id === 'inventoryForm') {
    const body = { stock: Number(form.elements.stock.value), warning: Number(form.elements.warning.value), supplier: form.elements.supplier.value.trim() }
    await mutate(`/api/admin/inventory/${encodeURIComponent(form.dataset.id)}`, 'PATCH', body, '花材库存已更新')
  }
  else if (form.id === 'couponForm') {
    const body = { title: form.elements.title.value.trim(), amount: Number(form.elements.amount.value), threshold: Number(form.elements.threshold.value), tag: form.elements.tag.value.trim(), status: form.elements.status.value }
    const id = form.dataset.id
    await mutate(id ? `/api/admin/coupons/${encodeURIComponent(id)}` : '/api/admin/coupons', id ? 'PATCH' : 'POST', body, '优惠券已同步')
  }
  else if (form.id === 'bannerForm') {
    const body = { title: form.elements.title.value.trim(), subtitle: form.elements.subtitle.value.trim(), image: form.elements.image.value.trim(), productId: form.elements.productId.value, status: form.elements.status.value }
    const id = form.dataset.id
    await mutate(id ? `/api/admin/banners/${encodeURIComponent(id)}` : '/api/admin/banners', id ? 'PATCH' : 'POST', body, '轮播内容已同步')
  }
  else if (form.id === 'settingsForm') {
    const body = {
      settings: {
        store: {
          name: form.elements.storeName.value.trim(),
          phone: form.elements.storePhone.value.trim(),
          address: form.elements.storeAddress.value.trim(),
          visitTitle: form.elements.visitTitle.value.trim(),
          visitSubtitle: form.elements.visitSubtitle.value.trim(),
          storefrontImage: form.elements.storefrontImage.value.trim(),
          workshopImage: form.elements.workshopImage.value.trim(),
          lng: Number(form.elements.storeLng.value),
          lat: Number(form.elements.storeLat.value),
        },
        delivery: { radius: Number(form.elements.radius.value), perKm: Number(form.elements.perKm.value), timeStart: form.elements.timeStart.value, timeEnd: form.elements.timeEnd.value, bizOpen: form.elements.bizOpen.value, bizClose: form.elements.bizClose.value, acceptOrders: form.elements.acceptOrders.checked },
      },
    }
    await mutate('/api/admin/settings', 'PATCH', body, '门店与到店赏花设置已生效')
  }
  else if (form.id === 'marketingForm') {
    const body = { lottery: { ...admin.state.lottery, dailyLimit: Number(form.elements.lotteryDaily.value) }, gameConfig: { ...admin.state.gameConfig, dailyLimit: Number(form.elements.gameDaily.value), duration: Number(form.elements.gameDuration.value) } }
    await mutate('/api/admin/marketing', 'PATCH', body, '玩法参数已同步')
  }
})

$('adminSearch').addEventListener('input', render)
$('refreshButton').addEventListener('click', async () => { await loadAdmin(); toast('数据已刷新') })
$('drawer').addEventListener('click', (event) => { if (event.target === $('drawer')) closeDrawer() })

loadAdmin({ initial: true })
setInterval(() => { if (admin.authenticated && !$('drawer').open) loadAdmin() }, 30000)
