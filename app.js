// ---------- Data layer (JSON in localStorage) ----------
const STORE_KEY = "simple_pos_data_v1";
let data = { products: [], sales: [] };
let cart = []; // {id, name, price, qty}

function load() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) data = JSON.parse(raw);
  } catch (e) { console.warn("load failed", e); }
  if (!data.products) data.products = [];
  if (!data.sales) data.sales = [];
  if (!data.transferChannels) data.transferChannels = [];
  if (data.products.length === 0) {
    // ตัวอย่างเริ่มต้น
    data.products = [
      { id: uid(), name: "กาแฟร้อน", price: 35 },
      { id: uid(), name: "กาแฟเย็น", price: 45 },
      { id: uid(), name: "ชาเขียว", price: 40 },
      { id: uid(), name: "น้ำเปล่า", price: 10 },
    ];
    save();
  }
}
function save() { localStorage.setItem(STORE_KEY, JSON.stringify(data)); }
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

// ---------- Theme (ขาว/ดำ) ----------
const THEME_KEY = "simple_pos_theme";
function applyTheme(theme) {
  const dark = theme === "dark";
  document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
  const btn = document.getElementById("themeToggle");
  if (btn) btn.textContent = dark ? "☀️" : "🌙";
}
function toggleTheme() {
  const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
  localStorage.setItem(THEME_KEY, next);
  applyTheme(next);
}
applyTheme(localStorage.getItem(THEME_KEY) || "light");

// ---------- Tabs ----------
document.querySelectorAll(".tab").forEach(t => {
  t.onclick = () => {
    document.querySelectorAll(".tab").forEach(x => x.classList.remove("active"));
    t.classList.add("active");
    ["sale", "products", "history"].forEach(name => {
      document.getElementById("tab-" + name).classList.toggle("hidden", name !== t.dataset.tab);
    });
    if (t.dataset.tab === "products") renderProductList();
    if (t.dataset.tab === "history") renderHistory();
  };
});

// ---------- Sale ----------
function renderProductGrid() {
  const grid = document.getElementById("productGrid");
  if (data.products.length === 0) {
    grid.innerHTML = '<p class="empty">ยังไม่มีสินค้า — ไปที่แท็บ "จัดการสินค้า"</p>';
    return;
  }
  grid.innerHTML = data.products.map(p => `
    <button class="product-btn" onclick="addToCart('${p.id}')">
      <div class="name">${escapeHtml(p.name)}</div>
      <div class="price">฿${p.price.toFixed(2)}</div>
    </button>`).join("");
}

function addToCart(id) {
  const p = data.products.find(x => x.id === id);
  if (!p) return;
  const existing = cart.find(c => c.id === id);
  if (existing) existing.qty++;
  else cart.push({ id: p.id, name: p.name, price: p.price, qty: 1 });
  renderCart();
}
function changeQty(id, delta) {
  const item = cart.find(c => c.id === id);
  if (!item) return;
  item.qty += delta;
  if (item.qty <= 0) cart = cart.filter(c => c.id !== id);
  renderCart();
}
function removeFromCart(id) { cart = cart.filter(c => c.id !== id); renderCart(); }
function clearCart() { cart = []; renderCart(); }

function renderCart() {
  const box = document.getElementById("cartItems");
  if (cart.length === 0) {
    box.innerHTML = '<p class="empty">ยังไม่มีสินค้าในตะกร้า</p>';
  } else {
    box.innerHTML = cart.map(c => `
      <div class="cart-row">
        <div class="name">${escapeHtml(c.name)}<br><small style="color:var(--muted)">฿${c.price.toFixed(2)}</small></div>
        <div class="qty-ctrl">
          <button onclick="changeQty('${c.id}',-1)">−</button>
          <span>${c.qty}</span>
          <button onclick="changeQty('${c.id}',1)">+</button>
        </div>
        <div class="line-total">฿${(c.price * c.qty).toFixed(2)}</div>
        <button class="del" onclick="removeFromCart('${c.id}')">✕</button>
      </div>`).join("");
  }
  document.getElementById("cartTotal").textContent = "฿" + cartTotal().toFixed(2);
}
function cartTotal() { return cart.reduce((s, c) => s + c.price * c.qty, 0); }

// ---------- Checkout / Payment ----------
const DEFAULT_CUSTOMER = "ลูกค้าทั่วไป";
let payMethod = "cash";
let discountType = "percent"; // "percent" | "baht"
let payMode = "cart"; // "cart" | "manual" | "split"
let splitQueue = []; // [{items, total, index, count}]
let splitIndex = 0;

function checkout() {
  if (cart.length === 0) { toast("ตะกร้าว่างเปล่า"); return; }
  payMode = "cart";
  openPayModal();
}
function quickSale() { payMode = "manual"; openPayModal(); }

// รายการสินค้าของบิลที่กำลังชำระ (ราคาก่อนหักส่วนลด)
function currentPayItems() {
  if (payMode === "manual") return [{ name: "ขายด่วน", price: baseAmount(), qty: 1 }];
  if (payMode === "split") return splitQueue[splitIndex].items;
  return cart.map(c => ({ name: c.name, price: c.price, qty: c.qty }));
}
// ยอดก่อนหักส่วนลดของบิลปัจจุบัน
function baseAmount() {
  if (payMode === "manual") return parseFloat(document.getElementById("payAmountInput").value) || 0;
  if (payMode === "split") return splitQueue[splitIndex].total;
  return cartTotal();
}
// ส่วนลดของบิลปัจจุบัน (คิดจาก % หรือบาท และไม่เกินยอด)
function discountAmount() {
  const base = baseAmount();
  let v = parseFloat(document.getElementById("discountValue").value) || 0;
  if (v < 0) v = 0;
  const d = discountType === "percent" ? base * Math.min(v, 100) / 100 : v;
  return Math.max(0, Math.min(d, base));
}
// ยอดสุทธิที่ต้องชำระ (หลังหักส่วนลด)
function payableAmount() {
  return Math.max(0, baseAmount() - discountAmount());
}

function openPayModal() {
  const manual = payMode === "manual";
  payMethod = "cash";
  const disp = document.getElementById("payTotal");
  const input = document.getElementById("payAmountInput");
  let label = manual ? "ระบุยอดที่รับชำระ" : "ยอดที่ต้องชำระ";
  if (payMode === "split") {
    const b = splitQueue[splitIndex];
    label = `บิลที่ ${b.index}/${b.count} — ยอดที่ต้องชำระ`;
  }
  document.getElementById("payTotalLabel").textContent = label;
  disp.classList.toggle("hidden", manual);
  input.classList.toggle("hidden", !manual);
  if (manual) input.value = "";
  else disp.textContent = "฿" + payableAmount().toFixed(2);
  document.querySelectorAll("#payMethods button").forEach(b =>
    b.classList.toggle("active", b.dataset.method === "cash"));
  document.getElementById("cashSection").classList.remove("hidden");
  document.getElementById("cardSection").classList.add("hidden");
  document.getElementById("transferSection").classList.add("hidden");
  document.getElementById("cashReceived").value = "";
  document.getElementById("cardType").value = "";
  document.getElementById("cardLast4").value = "";
  document.getElementById("approvalCode").value = "";
  renderTransferChannels();
  document.getElementById("transferChannel").value = "";
  document.getElementById("transferChannelOther").value = "";
  document.getElementById("transferOtherField").classList.add("hidden");
  document.getElementById("customerName").value = "";
  discountType = "percent";
  document.getElementById("discountValue").value = "";
  updateDiscountButtons();
  refreshPayUI();
  document.getElementById("payModal").classList.remove("hidden");
  setTimeout(() => document.getElementById(manual ? "payAmountInput" : "cashReceived").focus(), 50);
}
function refreshPayUI() {
  updatePayDisplay();
  buildQuickCash(payableAmount());
  updateChange();
}
function updatePayDisplay() {
  const base = baseAmount(), disc = discountAmount(), net = payableAmount();
  if (payMode !== "manual") document.getElementById("payTotal").textContent = "฿" + net.toFixed(2);
  const el = document.getElementById("discountSummary");
  el.textContent = disc > 0
    ? `ราคาก่อนลด ฿${base.toFixed(2)} · ส่วนลด -฿${disc.toFixed(2)} · สุทธิ ฿${net.toFixed(2)}`
    : "";
}
const TRANSFER_PRESETS = ["พร้อมเพย์", "ทรูมันนี่", "ถุงเงิน/เป๋าตัง", "โอนบัญชีธนาคาร", "ShopeePay", "LINE Pay"];
function renderTransferChannels() {
  // รวมค่ายอดนิยม + ค่าที่ผู้ใช้เคยพิมพ์เอง (ไม่ซ้ำกัน) + ตัวเลือก "อื่นๆ"
  const channels = TRANSFER_PRESETS.concat(data.transferChannels.filter(c => !TRANSFER_PRESETS.includes(c)));
  document.getElementById("transferChannel").innerHTML =
    `<option value="">— ไม่ระบุ —</option>` +
    channels.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("") +
    `<option value="__other__">อื่นๆ (พิมพ์เอง)…</option>`;
}
function onTransferChannelChange() {
  const isOther = document.getElementById("transferChannel").value === "__other__";
  document.getElementById("transferOtherField").classList.toggle("hidden", !isOther);
  if (isOther) document.getElementById("transferChannelOther").focus();
}
function updateDiscountButtons() {
  document.querySelectorAll("#discountTypeBtns button").forEach(b =>
    b.classList.toggle("active", b.dataset.dtype === discountType));
}
function setDiscountType(t) {
  discountType = t;
  updateDiscountButtons();
  refreshPayUI();
}
function closePayModal() {
  document.getElementById("payModal").classList.add("hidden");
  payMode = "cart";
  splitQueue = [];
  splitIndex = 0;
}
// ปิดเมื่อคลิกพื้นหลังมืด หรือกด Esc
document.getElementById("payModal").addEventListener("click", e => {
  if (e.target.id === "payModal") closePayModal();
});
document.getElementById("splitModal").addEventListener("click", e => {
  if (e.target.id === "splitModal") closeSplitModal();
});
document.addEventListener("keydown", e => {
  if (e.key !== "Escape") return;
  if (!document.getElementById("payModal").classList.contains("hidden")) closePayModal();
  else if (!document.getElementById("splitModal").classList.contains("hidden")) closeSplitModal();
});

document.querySelectorAll("#payMethods button").forEach(b => {
  b.onclick = () => {
    payMethod = b.dataset.method;
    document.querySelectorAll("#payMethods button").forEach(x =>
      x.classList.toggle("active", x === b));
    document.getElementById("cashSection").classList.toggle("hidden", payMethod !== "cash");
    document.getElementById("cardSection").classList.toggle("hidden", payMethod !== "card");
    document.getElementById("transferSection").classList.toggle("hidden", payMethod !== "transfer");
    updateChange();
  };
});

function buildQuickCash(total) {
  const box = document.getElementById("quickCash");
  const notes = [];
  // ปุ่ม "พอดี" + ปัดขึ้นเป็นแบงก์ที่ใช้บ่อย
  [total, Math.ceil(total/20)*20, Math.ceil(total/50)*50, Math.ceil(total/100)*100, 500, 1000]
    .forEach(v => { if (v >= total && !notes.includes(v)) notes.push(v); });
  box.innerHTML = notes.slice(0, 8).map((v, i) =>
    `<button onclick="setCash(${v})">${i === 0 ? "พอดี ฿" + v.toFixed(0) : "฿" + v.toFixed(0)}</button>`
  ).join("");
}
function setCash(v) { document.getElementById("cashReceived").value = v; updateChange(); }

function updateChange() {
  const total = payableAmount();
  const received = parseFloat(document.getElementById("cashReceived").value) || 0;
  const change = received - total;
  const row = document.getElementById("changeRow");
  const amt = document.getElementById("changeAmount");
  amt.textContent = "฿" + Math.abs(change).toFixed(2);
  row.querySelector("span").textContent = change < 0 ? "ยังขาดอีก" : "เงินทอน";
  row.classList.toggle("short", change < 0);
  row.classList.toggle("ok", change >= 0 && received > 0);
  document.getElementById("confirmPayBtn").disabled =
    total <= 0 || (payMethod === "cash" && received < total);
}

function confirmPayment() {
  const total = payableAmount();
  if (total <= 0) { toast("กรุณาระบุยอดเงิน"); return; }
  const received = parseFloat(document.getElementById("cashReceived").value) || 0;
  if (payMethod === "cash" && received < total) { toast("รับเงินไม่พอ"); return; }
  const methodLabel = { cash: "เงินสด", transfer: "โอน", card: "บัตร" }[payMethod];
  const customer = document.getElementById("customerName").value.trim() || DEFAULT_CUSTOMER;
  const items = currentPayItems();
  const subtotal = baseAmount();
  const discount = discountAmount();
  const cardType = payMethod === "card" ? document.getElementById("cardType").value : "";
  const cardLast4 = payMethod === "card"
    ? document.getElementById("cardLast4").value.replace(/\D/g, "").slice(0, 4) : "";
  const approvalCode = payMethod === "card"
    ? document.getElementById("approvalCode").value.trim() : "";
  let transferChannel = "";
  if (payMethod === "transfer") {
    const sel = document.getElementById("transferChannel").value;
    transferChannel = sel === "__other__"
      ? document.getElementById("transferChannelOther").value.trim() : sel;
  }
  // จำช่องทางที่พิมพ์เองใหม่ไว้ให้เลือกซ้ำครั้งหน้า (ไม่ซ้ำกับค่ายอดนิยม)
  if (transferChannel && !TRANSFER_PRESETS.includes(transferChannel) && !data.transferChannels.includes(transferChannel)) {
    data.transferChannels.push(transferChannel);
  }
  const sale = {
    id: uid(),
    datetime: new Date().toISOString(),
    customer: customer,
    items: items,
    subtotal: subtotal,
    discount: discount,
    discountType: discount > 0 ? discountType : null,
    total: total,
    payMethod: payMethod,
    cardType: cardType,
    cardLast4: cardLast4,
    approvalCode: approvalCode,
    transferChannel: transferChannel,
    payMethodLabel: methodLabel,
    received: payMethod === "cash" ? received : total,
    change: payMethod === "cash" ? received - total : 0,
  };
  data.sales.push(sale);
  save();
  const changeMsg = sale.change > 0 ? " | เงินทอน ฿" + sale.change.toFixed(2) : "";

  // โหมดแยกบิล: บันทึกบิลนี้ ตัดของออกจากตะกร้า แล้วไปบิลถัดไป
  if (payMode === "split") {
    deductFromCart(items);
    renderCart();
    splitIndex++;
    if (splitIndex < splitQueue.length) {
      toast(`บันทึกบิลที่ ${splitIndex}/${splitQueue.length} แล้ว${changeMsg}`);
      openPayModal(); // ชำระบิลถัดไป (ไม่ปิด modal)
      return;
    }
    toast("ชำระครบทุกบิลแล้ว 🎉");
    closePayModal();
    return;
  }

  const wasCart = payMode === "cart";
  closePayModal();
  toast("ชำระด้วย" + methodLabel + " ฿" + total.toFixed(2) + changeMsg);
  if (wasCart) clearCart();
}

function deductFromCart(items) {
  items.forEach(it => {
    const line = cart.find(c => c.name === it.name && c.price === it.price);
    if (line) {
      line.qty -= it.qty;
      if (line.qty <= 0) cart = cart.filter(c => c !== line);
    }
  });
}

// ---------- Split bill (แยกตามรายการ) ----------
let splitBillCount = 2;
let splitAlloc = []; // splitAlloc[lineIndex][billIndex] = จำนวนชิ้น

function openSplit() {
  if (cart.length === 0) { toast("ตะกร้าว่างเปล่า"); return; }
  splitBillCount = 2;
  splitAlloc = cart.map(c => {
    const arr = new Array(splitBillCount).fill(0);
    arr[0] = c.qty; // เริ่มต้นยัดทุกชิ้นไว้บิลแรก
    return arr;
  });
  renderSplit();
  document.getElementById("splitModal").classList.remove("hidden");
}
function closeSplitModal() { document.getElementById("splitModal").classList.add("hidden"); }

function changeBillCount(d) {
  const next = splitBillCount + d;
  if (next < 2 || next > 6) return;
  splitBillCount = next;
  splitAlloc = splitAlloc.map((arr, i) => {
    const na = new Array(splitBillCount).fill(0);
    for (let j = 0; j < Math.min(arr.length, splitBillCount); j++) na[j] = arr[j];
    const assigned = na.reduce((s, x) => s + x, 0);
    const diff = cart[i].qty - assigned; // ลดจำนวนบิลแล้วมีของค้าง → ยัดกลับบิลแรก
    if (diff !== 0) na[0] = Math.max(0, na[0] + diff);
    return na;
  });
  renderSplit();
}
function onAllocInput(li, j, val) {
  splitAlloc[li][j] = Math.max(0, Math.floor(parseFloat(val) || 0));
  updateSplitSummary();
}
function renderSplit() {
  document.getElementById("splitBillCount").textContent = splitBillCount;
  const head = `<div class="split-head"><div class="name"></div><div class="split-inputs">${
    Array.from({ length: splitBillCount }, (_, j) => `<span>บิล ${j + 1}</span>`).join("")
  }</div></div>`;
  const rows = cart.map((c, li) => `
    <div class="split-row">
      <div class="name">${escapeHtml(c.name)} <small style="color:var(--muted)">฿${c.price.toFixed(2)} × ${c.qty}</small></div>
      <div class="split-inputs">
        ${Array.from({ length: splitBillCount }, (_, j) =>
          `<input type="number" min="0" step="1" value="${splitAlloc[li][j]}" oninput="onAllocInput(${li},${j},this.value)">`).join("")}
      </div>
    </div>`).join("");
  document.getElementById("splitTable").innerHTML = head + rows;
  updateSplitSummary();
}
function updateSplitSummary() {
  const totals = new Array(splitBillCount).fill(0);
  const warns = [];
  cart.forEach((c, li) => {
    const assigned = splitAlloc[li].reduce((s, x) => s + x, 0);
    if (assigned !== c.qty) warns.push(`• ${escapeHtml(c.name)}: จัดสรร ${assigned}/${c.qty} ชิ้น`);
    splitAlloc[li].forEach((q, j) => totals[j] += q * c.price);
  });
  const activeBills = totals.filter(t => t > 0).length;
  let html = `<div>${totals.map((t, j) => `บิล ${j + 1}: <b>฿${t.toFixed(2)}</b>`).join(" &nbsp;·&nbsp; ")}</div>`;
  if (warns.length) html += `<div class="warn">⚠ ยังจัดสรรไม่ครบ:<br>${warns.join("<br>")}</div>`;
  else if (activeBills < 2) html += `<div class="warn">⚠ ต้องมีอย่างน้อย 2 บิลที่มียอดเงิน</div>`;
  document.getElementById("splitSummary").innerHTML = html;
  document.getElementById("splitConfirmBtn").disabled = warns.length > 0 || activeBills < 2;
}
function startSplitCheckout() {
  const bills = [];
  for (let j = 0; j < splitBillCount; j++) {
    const items = [];
    cart.forEach((c, li) => {
      const q = splitAlloc[li][j];
      if (q > 0) items.push({ name: c.name, price: c.price, qty: q });
    });
    if (items.length) {
      const total = items.reduce((s, i) => s + i.price * i.qty, 0);
      bills.push({ items, total });
    }
  }
  if (bills.length < 2) { toast("ต้องมีอย่างน้อย 2 บิล"); return; }
  bills.forEach((b, i) => { b.index = i + 1; b.count = bills.length; });
  closeSplitModal();
  payMode = "split";
  splitQueue = bills;
  splitIndex = 0;
  openPayModal();
}

// ---------- Products management ----------
function renderProductList() {
  const box = document.getElementById("productList");
  if (data.products.length === 0) {
    box.innerHTML = '<p class="empty">ยังไม่มีสินค้า</p>';
    return;
  }
  box.innerHTML = data.products.map(p => `
    <div class="prod-manage-row">
      <div class="name">${escapeHtml(p.name)}</div>
      <div style="width:100px;text-align:right;font-weight:600;color:var(--primary)">฿${p.price.toFixed(2)}</div>
      <button class="btn gray" onclick="editProduct('${p.id}')">แก้ไข</button>
      <button class="btn red" onclick="deleteProduct('${p.id}')">ลบ</button>
    </div>`).join("");
}
function saveProduct() {
  const name = document.getElementById("prodName").value.trim();
  const price = parseFloat(document.getElementById("prodPrice").value);
  const editId = document.getElementById("editProdId").value;
  if (!name) { toast("กรุณากรอกชื่อสินค้า"); return; }
  if (isNaN(price) || price < 0) { toast("กรุณากรอกราคาให้ถูกต้อง"); return; }
  if (editId) {
    const p = data.products.find(x => x.id === editId);
    if (p) { p.name = name; p.price = price; }
  } else {
    data.products.push({ id: uid(), name, price });
  }
  save();
  resetProdForm();
  renderProductList();
  renderProductGrid();
  toast("บันทึกสินค้าเรียบร้อย");
}
function editProduct(id) {
  const p = data.products.find(x => x.id === id);
  if (!p) return;
  document.getElementById("editProdId").value = p.id;
  document.getElementById("prodName").value = p.name;
  document.getElementById("prodPrice").value = p.price;
  document.getElementById("prodFormTitle").textContent = "แก้ไขสินค้า";
  document.getElementById("cancelEditBtn").classList.remove("hidden");
}
function resetProdForm() {
  document.getElementById("editProdId").value = "";
  document.getElementById("prodName").value = "";
  document.getElementById("prodPrice").value = "";
  document.getElementById("prodFormTitle").textContent = "เพิ่มสินค้า";
  document.getElementById("cancelEditBtn").classList.add("hidden");
}
function deleteProduct(id) {
  if (!confirm("ลบสินค้านี้?")) return;
  data.products = data.products.filter(x => x.id !== id);
  save();
  renderProductList();
  renderProductGrid();
}

// ---------- History & stats ----------
function renderHistory() {
  const bills = data.sales.length;
  const revenue = data.sales.reduce((s, x) => s + x.total, 0);
  const itemsSold = data.sales.reduce((s, x) => s + x.items.reduce((a, i) => a + i.qty, 0), 0);
  document.getElementById("statBills").textContent = bills;
  document.getElementById("statRevenue").textContent = "฿" + revenue.toFixed(2);
  document.getElementById("statItems").textContent = itemsSold;

  const byMethod = {};
  data.sales.forEach(s => {
    const key = s.payMethodLabel || "-";
    byMethod[key] = (byMethod[key] || 0) + s.total;
  });
  const byMethodEl = document.getElementById("statByMethod");
  byMethodEl.innerHTML = Object.keys(byMethod).length
    ? Object.entries(byMethod).map(([k, v]) => `${escapeHtml(k)}: ฿${v.toFixed(2)}`).join("<br>")
    : "-";

  const box = document.getElementById("historyList");
  if (bills === 0) { box.innerHTML = '<p class="empty">ยังไม่มีประวัติการขาย</p>'; return; }
  box.innerHTML = [...data.sales].reverse().map(s => `
    <details class="receipt" style="border-bottom:1px solid var(--line);padding:10px 0;">
      <summary>
        <span>${fmtDate(s.datetime)} — <span style="color:var(--primary)">฿${s.total.toFixed(2)}</span> · 👤 ${escapeHtml(s.customer || DEFAULT_CUSTOMER)} · ${payBadge(s)} (${s.items.length} รายการ)</span>
        <button class="btn red del-sale" onclick="event.stopPropagation(); event.preventDefault(); deleteSale('${s.id}')">🗑 ลบบิล</button>
      </summary>
      <table style="margin-top:8px;">
        <tr><th>สินค้า</th><th class="num">ราคา</th><th class="num">จำนวน</th><th class="num">รวม</th></tr>
        ${s.items.map(i => `<tr><td>${escapeHtml(i.name)}</td><td class="num">฿${i.price.toFixed(2)}</td><td class="num">${i.qty}</td><td class="num">฿${(i.price*i.qty).toFixed(2)}</td></tr>`).join("")}
      </table>
      ${s.discount ? `<div style="margin-top:8px;font-size:14px;color:var(--muted)">ราคาก่อนลด ฿${(s.subtotal||s.total).toFixed(2)} · ส่วนลด -฿${s.discount.toFixed(2)} · สุทธิ ฿${s.total.toFixed(2)}</div>` : ""}
      <div style="margin-top:8px;font-size:14px;color:var(--muted)">
        วิธีชำระ: ${escapeHtml(s.payMethodLabel || "-")}
        ${(s.payMethod === "cash" && s.received != null) ? ` · รับเงิน ฿${s.received.toFixed(2)} · เงินทอน ฿${(s.change||0).toFixed(2)}` : ""}
        ${(s.payMethod === "card" && (s.cardType || s.cardLast4 || s.approvalCode)) ? ` · ${s.cardType ? escapeHtml(s.cardType) : "บัตร"}${s.cardLast4 ? " ลงท้าย " + escapeHtml(s.cardLast4) : ""}${s.approvalCode ? " · อนุมัติ " + escapeHtml(s.approvalCode) : ""}` : ""}
        ${(s.payMethod === "transfer" && s.transferChannel) ? ` · ช่องทาง ${escapeHtml(s.transferChannel)}` : ""}
      </div>
    </details>`).join("");
}
function payBadge(s) {
  const icon = { cash: "💵", transfer: "📱", card: "💳" }[s.payMethod] || "";
  return `${icon} ${escapeHtml(s.payMethodLabel || "-")}`;
}
function deleteSale(id) {
  const s = data.sales.find(x => x.id === id);
  if (!s) return;
  if (!confirm(`ลบบิลนี้?\n${fmtDate(s.datetime)} · ${s.customer || DEFAULT_CUSTOMER} · ฿${s.total.toFixed(2)}\n(ลบแล้วกู้คืนไม่ได้)`)) return;
  data.sales = data.sales.filter(x => x.id !== id);
  save();
  renderHistory();
  toast("ลบบิลเรียบร้อย");
}
function clearHistory() {
  if (!confirm("ล้างประวัติการขายทั้งหมด? (ลบไม่ได้กู้คืน)")) return;
  data.sales = [];
  save();
  renderHistory();
}

// ---------- Export to Excel (no plugin) ----------
// สร้างไฟล์ SpreadsheetML (.xls) ที่ Excel เปิดได้ รองรับภาษาไทย (UTF-8)
function exportExcel() {
  if (data.sales.length === 0) { toast("ไม่มีข้อมูลให้ export"); return; }
  const rows = [];
  rows.push(["วันที่-เวลา", "ลูกค้า", "สินค้า", "ราคาต่อหน่วย", "จำนวน", "รวม", "ส่วนลดบิล", "รวมบิลสุทธิ", "วิธีชำระ", "รับเงิน", "เงินทอน", "ประเภทบัตร", "บัตร-4ท้าย", "บัตร-อนุมัติ", "ช่องทางโอน"]);
  data.sales.forEach(s => {
    s.items.forEach((i, idx) => {
      rows.push([
        idx === 0 ? fmtDate(s.datetime) : "",
        idx === 0 ? (s.customer || DEFAULT_CUSTOMER) : "",
        i.name,
        i.price,
        i.qty,
        i.price * i.qty,
        idx === 0 ? (s.discount || 0) : "",
        idx === 0 ? s.total : "",
        idx === 0 ? (s.payMethodLabel || "") : "",
        idx === 0 && s.payMethod === "cash" ? (s.received || 0) : "",
        idx === 0 && s.payMethod === "cash" ? (s.change || 0) : "",
        idx === 0 && s.payMethod === "card" ? (s.cardType || "") : "",
        idx === 0 && s.payMethod === "card" ? (s.cardLast4 || "") : "",
        idx === 0 && s.payMethod === "card" ? (s.approvalCode || "") : "",
        idx === 0 && s.payMethod === "transfer" ? (s.transferChannel || "") : "",
      ]);
    });
  });
  const grandTotal = data.sales.reduce((s, x) => s + x.total, 0);
  rows.push(["", "", "", "", "", "", "ยอดขายรวมทั้งหมด", grandTotal, "", "", "", "", "", "", ""]);

  const xml = buildSpreadsheetXML("รายงานการขาย", rows);
  const blob = new Blob(["﻿", xml], { type: "application/vnd.ms-excel;charset=utf-8" });
  downloadBlob(blob, "รายงานการขาย_" + fileStamp() + ".xls");
  toast("Export Excel เรียบร้อย");
}

function buildSpreadsheetXML(sheetName, rows) {
  const cell = (v) => {
    if (typeof v === "number") return `<Cell><Data ss:Type="Number">${v}</Data></Cell>`;
    return `<Cell><Data ss:Type="String">${escapeXml(String(v))}</Data></Cell>`;
  };
  const body = rows.map(r => `<Row>${r.map(cell).join("")}</Row>`).join("");
  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Worksheet ss:Name="${escapeXml(sheetName)}">
  <Table>${body}</Table>
 </Worksheet>
</Workbook>`;
}

// ---------- JSON backup / restore ----------
function exportJSON() {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  downloadBlob(blob, "pos_backup_" + fileStamp() + ".json");
  toast("สำรองข้อมูล JSON เรียบร้อย");
}
function importJSON(ev) {
  const file = ev.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const imported = JSON.parse(reader.result);
      if (!imported.products || !imported.sales) throw new Error("รูปแบบไฟล์ไม่ถูกต้อง");
      if (!confirm("นำเข้าข้อมูลจะเขียนทับข้อมูลปัจจุบัน ดำเนินการต่อ?")) return;
      data = imported;
      save();
      renderAll();
      toast("นำเข้าข้อมูลเรียบร้อย");
    } catch (e) {
      toast("นำเข้าไม่สำเร็จ: " + e.message);
    }
  };
  reader.readAsText(file);
  ev.target.value = "";
}

// ---------- Helpers ----------
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function fmtDate(iso) {
  const d = new Date(iso);
  const p = n => String(n).padStart(2, "0");
  return `${p(d.getDate())}/${p(d.getMonth()+1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function fileStamp() {
  const d = new Date();
  const p = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth()+1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
}
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, m => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[m])); }
function escapeXml(s) { return String(s).replace(/[&<>"']/g, m => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;" }[m])); }
let toastTimer;
function toast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2200);
}
function renderAll() { renderProductGrid(); renderCart(); renderProductList(); renderHistory(); }

// ---------- Init ----------
load();
renderAll();