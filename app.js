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
  if (!data.salers) data.salers = [];
  if (!data.playTimes) data.playTimes = ["10:00", "13:00", "15:00"];
  if (!data.discounts) data.discounts = [
    { id: uid(), name: "ลด 10%", type: "percent", value: 10 },
    { id: uid(), name: "ลด 20 บาท", type: "baht", value: 20 },
  ];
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
    ["sale", "products", "discounts", "history"].forEach(name => {
      document.getElementById("tab-" + name).classList.toggle("hidden", name !== t.dataset.tab);
    });
    if (t.dataset.tab === "products") renderProductList();
    if (t.dataset.tab === "discounts") renderDiscountList();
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
      <div class="name">${escapeHtml(p.name)}${vatBadge(p.vat)}</div>
      <div class="price">${prodPriceLabel(p)}</div>
    </button>`).join("");
}

function addToCart(id) {
  const p = data.products.find(x => x.id === id);
  if (!p) return;
  if (p.priceMode === "group") {
    // ราคาตามจำนวนคน — เพิ่มเป็นบรรทัดใหม่เสมอ (แต่ละกลุ่มมีจำนวนคนต่างกัน)
    const pax = GROUP_TIERS[0].min;
    const tierPrices = (p.tierPrices || [0, 0, 0]).slice();
    cart.push({ id: uid(), productId: p.id, name: p.name, mode: "group", qty: 1, pax, tierPrices, price: groupPriceForPax(tierPrices, pax), vat: !!p.vat, disc: null, discId: null });
  } else {
    const existing = cart.find(c => c.mode !== "group" && c.productId === p.id);
    if (existing) existing.qty++;
    else cart.push({ id: uid(), productId: p.id, name: p.name, price: Number(p.price) || 0, qty: 1, mode: "unit", vat: !!p.vat, disc: null, discId: null });
  }
  renderCart();
}
function setPax(id, n) {
  const c = cart.find(x => x.id === id);
  if (!c) return;
  c.pax = Math.max(1, Math.floor(parseFloat(n) || 0));
  c.price = groupPriceForPax(c.tierPrices, c.pax);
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
function setLineDiscount(id, discId) {
  const c = cart.find(x => x.id === id);
  if (!c) return;
  const p = data.discounts.find(d => d.id === discId);
  c.discId = p ? p.id : null;
  c.disc = p ? { name: p.name, type: p.type, value: p.value } : null;
  renderCart();
}

function renderCart() {
  const box = document.getElementById("cartItems");
  if (cart.length === 0) {
    box.innerHTML = '<p class="empty">ยังไม่มีสินค้าในตะกร้า</p>';
  } else {
    box.innerHTML = cart.map(c => {
      const isGroup = c.mode === "group";
      const priceLine = isGroup
        ? `ตามจำนวนคน · ช่วง ${tierLabelForPax(c.pax)} = ฿${c.price.toFixed(2)}`
        : `฿${c.price.toFixed(2)}`;
      const qtyCtrl = isGroup
        ? `<div class="qty-ctrl">คน <input type="number" class="pax-input" min="1" value="${c.pax}" onchange="setPax('${c.id}', this.value)"></div>`
        : `<div class="qty-ctrl">
            <button onclick="changeQty('${c.id}',-1)">−</button>
            <span>${c.qty}</span>
            <button onclick="changeQty('${c.id}',1)">+</button>
          </div>`;
      return `
      <div class="cart-row">
        <div class="name">
          ${escapeHtml(c.name)}${vatBadge(c.vat)}
          <br><small style="color:var(--muted)">${priceLine}</small>
          ${data.discounts.length ? `<br><select class="line-disc" onchange="setLineDiscount('${c.id}', this.value)">
            <option value="" ${!c.discId ? "selected" : ""}>ไม่ลด</option>
            ${data.discounts.map(d => `<option value="${d.id}" ${c.discId === d.id ? "selected" : ""}>${escapeHtml(d.name)} (${discLabel(d)})</option>`).join("")}
          </select>` : ""}
          ${c.disc ? `<br><small style="color:var(--green)">ลด ${discLabel(c.disc)} = -฿${lineDiscountAmt(c).toFixed(2)}</small>` : ""}
        </div>
        ${qtyCtrl}
        <div class="line-total">฿${lineCharge(c).toFixed(2)}</div>
        <button class="del" onclick="removeFromCart('${c.id}')">✕</button>
      </div>`;
    }).join("");
  }
  const added = sumAddedVat(cart);
  document.getElementById("cartVatLine").innerHTML = added > 0
    ? `<span>ราคาสินค้า ฿${sumTag(cart).toFixed(2)} · VAT 7% บวกเพิ่ม</span><span>+฿${added.toFixed(2)}</span>`
    : "";
  document.getElementById("cartTotal").textContent = "฿" + cartTotal().toFixed(2);
}
function cartTotal() { return sumCharge(cart); }

// ---------- Checkout / Payment ----------
const DEFAULT_CUSTOMER = "ลูกค้าทั่วไป";
let payMethod = "cash";
let payMode = "cart"; // "cart" | "manual" | "split"
let splitQueue = []; // [{items, total, index, count}]
let splitIndex = 0;

function checkout() {
  if (cart.length === 0) { toast("ตะกร้าว่างเปล่า"); return; }
  payMode = "cart";
  openPayModal();
}
function quickSale() { payMode = "manual"; openPayModal(); }

// รายการสินค้าของบิลที่กำลังชำระ (พร้อมส่วนลดรายรายการ)
function currentPayItems() {
  if (payMode === "manual") return [{ name: "ขายด่วน", price: manualAmount(), qty: 1, vat: true, disc: null, mode: "unit", pax: null }];
  if (payMode === "split") return splitQueue[splitIndex].items;
  return cart.map(c => ({ name: c.name, price: c.price, qty: c.qty, vat: !!c.vat, disc: c.disc || null, mode: c.mode || "unit", pax: c.pax || null }));
}
function manualAmount() { return parseFloat(document.getElementById("payAmountInput").value) || 0; }

// ---- คิดเงินต่อรายการ: หักส่วนลดก่อน แล้วค่อยคิด VAT ----
// ส่วนลดของรายการ (จากตัวเลือกที่เลือก) ไม่เกินราคาสินค้า
function lineDiscountAmt(i) {
  if (!i.disc) return 0;
  const base = i.price * i.qty;
  const d = i.disc.type === "percent" ? base * i.disc.value / 100 : i.disc.value;
  return Math.max(0, Math.min(d, base));
}
// ฐานราคาหลังหักส่วนลด (ก่อนบวก VAT ถ้ายังไม่รวม)
function lineNetTag(i) { return i.price * i.qty - lineDiscountAmt(i); }
// i.vat = true  → ราคารวม VAT แล้ว → คิด = ฐานหลังลด, VAT = ฐาน×7/107
// i.vat = false → ราคายังไม่รวม VAT → คิด = ฐานหลังลด×1.07, VAT = ฐาน×7%
function lineCharge(i) { const n = lineNetTag(i); return i.vat ? n : n * 1.07; }
function lineVat(i)    { const n = lineNetTag(i); return i.vat ? n * 7 / 107 : n * 0.07; }
function sumCharge(items)  { return items.reduce((s, i) => s + lineCharge(i), 0); }
function sumTag(items)     { return items.reduce((s, i) => s + i.price * i.qty, 0); }
function sumDiscount(items){ return items.reduce((s, i) => s + lineDiscountAmt(i), 0); }
function sumAddedVat(items){ return items.reduce((s, i) => s + (i.vat ? 0 : lineNetTag(i) * 0.07), 0); }
function billVat(items)    { return items.reduce((s, i) => s + lineVat(i), 0); }
// ป้ายกำกับ VAT: ติ๊ก = รวมแล้ว, ไม่ติ๊ก = บวกเพิ่ม
function vatBadge(vat) {
  return vat ? '<span class="vat-badge">รวม VAT</span>' : '<span class="vat-badge add">+VAT</span>';
}
function discLabel(d) { return d.type === "percent" ? d.value + "%" : "฿" + d.value; }

// ---- ราคาตามจำนวนคน (group tiers) ----
const GROUP_TIERS = [{ min: 2, max: 4, label: "2-4" }, { min: 5, max: 7, label: "5-7" }, { min: 8, max: 10, label: "8-10" }];
function tierIndexForPax(pax) {
  for (let i = 0; i < GROUP_TIERS.length; i++) if (pax >= GROUP_TIERS[i].min && pax <= GROUP_TIERS[i].max) return i;
  return pax < GROUP_TIERS[0].min ? 0 : GROUP_TIERS.length - 1; // นอกช่วง → ใกล้สุด
}
function tierLabelForPax(pax) { return GROUP_TIERS[tierIndexForPax(pax)].label; }
function groupPriceForPax(tierPrices, pax) { return (tierPrices || [0, 0, 0])[tierIndexForPax(pax)] || 0; }

// เวลารอบ (Play Time) — ปรับเอง/จำเวลาที่พิมพ์ใหม่ได้ และเด้งไปเวลาที่ใกล้ปัจจุบันสุด
function renderPlayTimes() {
  const sorted = [...data.playTimes].sort();
  document.getElementById("playTimeList").innerHTML = sorted.map(t => `<option value="${escapeHtml(t)}"></option>`).join("");
}
function nearestPlayTime() {
  const times = (data.playTimes && data.playTimes.length) ? data.playTimes : ["10:00"];
  const now = new Date();
  const cur = now.getHours() * 60 + now.getMinutes();
  let best = times[0], bestDiff = Infinity;
  times.forEach(t => {
    const [h, m] = t.split(":").map(Number);
    const diff = Math.abs((h * 60 + m) - cur);
    if (diff < bestDiff) { bestDiff = diff; best = t; }
  });
  return best;
}

// ยอดที่ต้องชำระของบิลปัจจุบัน (ก่อนปัดเศษ)
function rawPayable() {
  if (payMode === "manual") return manualAmount();
  if (payMode === "split") return splitQueue[splitIndex].total;
  return cartTotal();
}
// ปัดเศษขึ้นเป็นจำนวนเต็มบาท (กันปัญหาทศนิยม float)
function roundUpBaht(x) { return Math.ceil(Math.round(x * 100) / 100 - 1e-9); }
// ยอดที่ต้องชำระจริง (ปัดเศษขึ้นแล้ว)
function payableAmount() { return roundUpBaht(rawPayable()); }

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
  document.getElementById("cashReceived").value = "";
  document.getElementById("customerName").value = "";
  renderPlayTimes();
  document.getElementById("playTime").value = nearestPlayTime();
  document.getElementById("programSel").value = "";
  document.getElementById("sourceCust").value = "Walk In - HL";
  // ดึงจำนวนคนจากแพ็กแบบกลุ่ม (เช่น Luge Photo) มาใส่ No.of Pax อัตโนมัติ, ไม่มีก็เริ่มที่ 1 (แก้ทับได้)
  const groupPax = currentPayItems().filter(i => i.mode === "group" && i.pax).map(i => i.pax);
  document.getElementById("noOfPax").value = groupPax.length ? Math.max(...groupPax) : 1;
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
  const raw = rawPayable(), net = payableAmount();
  if (payMode !== "manual") document.getElementById("payTotal").textContent = "฿" + net.toFixed(2);
  const items = currentPayItems();
  const disc = sumDiscount(items);
  const parts = [];
  if (disc > 0) parts.push(`ส่วนลดรวม -฿${disc.toFixed(2)}`);
  if (net - raw > 0.001) parts.push(`ปัดเศษ +฿${(net - raw).toFixed(2)}`);
  if (parts.length) parts.push(`สุทธิ ฿${net.toFixed(2)}`);
  document.getElementById("discountSummary").textContent = parts.join(" · ");
  const vat = billVat(items);
  const added = sumAddedVat(items);
  document.getElementById("vatNote").textContent = vat > 0
    ? `VAT 7% ในยอดนี้ ฿${vat.toFixed(2)}${added > 0 ? ` (บวกเพิ่มจากราคา ฿${added.toFixed(2)})` : ""}`
    : "";
}
// พนักงานขายที่กำลังทำงาน (เลือกครั้งเดียวบนแถบหัว → ทุกบิลติดชื่อนี้อัตโนมัติ)
function renderSalerSelect() {
  const sel = document.getElementById("salerSelect");
  const cur = data.currentSaler || "";
  sel.innerHTML =
    `<option value="">👤 เลือกพนักงาน</option>` +
    data.salers.map(s => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join("") +
    `<option value="__add__">➕ เพิ่มพนักงาน…</option>` +
    (data.salers.length ? `<option value="__del__">🗑 ลบพนักงาน…</option>` : "");
  sel.value = cur;
}
function onHeaderSalerChange() {
  const sel = document.getElementById("salerSelect");
  if (sel.value === "__add__") {
    const name = (prompt("ชื่อพนักงานขาย:") || "").trim();
    if (name && !data.salers.includes(name)) data.salers.push(name);
    data.currentSaler = name || (data.currentSaler || "");
    save();
    renderSalerSelect();
    return;
  }
  if (sel.value === "__del__") {
    if (data.salers.length) {
      const list = data.salers.map((s, i) => `${i + 1}. ${s}`).join("\n");
      const ans = prompt("พิมพ์เลขพนักงานที่จะลบ:\n" + list);
      const idx = parseInt(ans, 10) - 1;
      if (!isNaN(idx) && data.salers[idx]) {
        const removed = data.salers.splice(idx, 1)[0];
        if (data.currentSaler === removed) data.currentSaler = "";
        save();
        toast("ลบ " + removed + " แล้ว");
      }
    }
    renderSalerSelect();
    return;
  }
  data.currentSaler = sel.value;
  save();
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
  const methodLabel = { cash: "CASH", promptpay: "PROMPTPAY", card: "CREDIT CARD" }[payMethod];
  const customer = document.getElementById("customerName").value.trim() || DEFAULT_CUSTOMER;
  const items = currentPayItems();
  const subtotal = sumTag(items);
  const discount = sumDiscount(items);
  const noOfPax = parseInt(document.getElementById("noOfPax").value, 10) || "";
  const saler = data.currentSaler || "";
  const playTime = document.getElementById("playTime").value.trim();
  if (playTime && !data.playTimes.includes(playTime)) data.playTimes.push(playTime);
  const program = document.getElementById("programSel").value;
  const source = document.getElementById("sourceCust").value.trim();
  const sale = {
    id: uid(),
    datetime: new Date().toISOString(),
    customer: customer,
    noOfPax: noOfPax,
    saler: saler,
    playTime: playTime,
    source: source,
    program: program,
    items: items,
    subtotal: subtotal,
    discount: discount,
    vat: billVat(items),
    total: total,
    payMethod: payMethod,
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
    splitAlloc[li].forEach((q, j) => totals[j] += lineCharge({ price: c.price, qty: q, vat: c.vat, disc: c.disc || null }));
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
      if (q > 0) items.push({ name: c.name, price: c.price, qty: q, vat: !!c.vat, disc: c.disc || null, mode: c.mode || "unit", pax: c.pax || null });
    });
    if (items.length) {
      bills.push({ items, total: sumCharge(items) });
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
      <div class="name">${escapeHtml(p.name)}${vatBadge(p.vat)}</div>
      <div style="width:120px;text-align:right;font-weight:600;color:var(--primary)">${prodPriceLabel(p)}</div>
      <button class="btn gray" onclick="editProduct('${p.id}')">แก้ไข</button>
      <button class="btn red" onclick="deleteProduct('${p.id}')">ลบ</button>
    </div>`).join("");
}
// ป้ายราคาในลิสต์/ปุ่มสินค้า
function prodPriceLabel(p) {
  if (p.priceMode === "group") return `ตามคน ฿${(p.tierPrices || []).map(x => Number(x) || 0).join("/")}`;
  return "฿" + (Number(p.price) || 0).toFixed(2);
}
function onPriceModeChange() {
  const group = document.getElementById("prodPriceMode").value === "group";
  document.getElementById("unitPriceField").classList.toggle("hidden", group);
  document.getElementById("groupPriceFields").classList.toggle("hidden", !group);
}
function saveProduct() {
  const name = document.getElementById("prodName").value.trim();
  const vat = document.getElementById("prodVat").checked;
  const mode = document.getElementById("prodPriceMode").value;
  const editId = document.getElementById("editProdId").value;
  if (!name) { toast("กรุณากรอกชื่อสินค้า"); return; }
  let fields;
  if (mode === "group") {
    const tp = ["prodP1", "prodP2", "prodP3"].map(id => parseFloat(document.getElementById(id).value) || 0);
    fields = { priceMode: "group", tierPrices: tp };
  } else {
    const price = parseFloat(document.getElementById("prodPrice").value);
    if (isNaN(price) || price < 0) { toast("กรุณากรอกราคาให้ถูกต้อง"); return; }
    fields = { priceMode: "unit", price };
  }
  if (editId) {
    const p = data.products.find(x => x.id === editId);
    if (p) { p.name = name; p.vat = vat; p.priceMode = fields.priceMode; p.price = fields.price; p.tierPrices = fields.tierPrices; }
  } else {
    data.products.push(Object.assign({ id: uid(), name, vat }, fields));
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
  document.getElementById("prodVat").checked = !!p.vat;
  document.getElementById("prodPriceMode").value = p.priceMode === "group" ? "group" : "unit";
  document.getElementById("prodPrice").value = p.priceMode === "group" ? "" : (p.price != null ? p.price : "");
  const tp = p.tierPrices || [0, 0, 0];
  document.getElementById("prodP1").value = tp[0] || "";
  document.getElementById("prodP2").value = tp[1] || "";
  document.getElementById("prodP3").value = tp[2] || "";
  onPriceModeChange();
  document.getElementById("prodFormTitle").textContent = "แก้ไขสินค้า";
  document.getElementById("cancelEditBtn").classList.remove("hidden");
}
function resetProdForm() {
  document.getElementById("editProdId").value = "";
  document.getElementById("prodName").value = "";
  document.getElementById("prodPrice").value = "";
  document.getElementById("prodP1").value = "";
  document.getElementById("prodP2").value = "";
  document.getElementById("prodP3").value = "";
  document.getElementById("prodVat").checked = false;
  document.getElementById("prodPriceMode").value = "unit";
  onPriceModeChange();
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
// เติมสินค้า 7 แพ็กเกจตามฟอร์มรายงาน (ชื่อตรงกับคอลัมน์ Package เพื่อ map อัตโนมัติ)
function addPackagePreset() {
  // Luge Photo = ราคาตามจำนวนคน (ค่าเริ่มต้น 1190/2380/3570), ที่เหลือ = ต่อชิ้น/ต่อรูป
  const defs = [
    { name: "1. Go Pro Rental", priceMode: "unit", price: 0 },
    { name: "2. Luge Photo", priceMode: "group", tierPrices: [1190, 2380, 3570] },
    { name: "3. Single Photo", priceMode: "unit", price: 0 },
    { name: "4. Photo Frame", priceMode: "unit", price: 0 },
    { name: "5.Gopro Helmet Mount", priceMode: "unit", price: 0 },
    { name: "6.Mobile Phone Helmet Mount", priceMode: "unit", price: 0 },
    { name: "7.Handlebar Phone Mount", priceMode: "unit", price: 0 },
  ];
  let added = 0;
  defs.forEach(d => {
    if (!data.products.some(p => drNorm(p.name) === drNorm(d.name))) {
      data.products.push(Object.assign({ id: uid(), vat: true }, d));
      added++;
    }
  });
  if (!added) { toast("มีครบทั้ง 7 แพ็กเกจแล้ว"); return; }
  save();
  renderProductList();
  renderProductGrid();
  toast(`เพิ่ม ${added} แพ็กเกจแล้ว — อย่าลืมตั้งราคาแต่ละตัว`);
}

// ---------- Discount presets (ตัวเลือกส่วนลด) ----------
function renderDiscountList() {
  const box = document.getElementById("discountList");
  if (!data.discounts.length) {
    box.innerHTML = '<p class="empty">ยังไม่มีตัวเลือกส่วนลด</p>';
    return;
  }
  box.innerHTML = data.discounts.map(d => `
    <div class="prod-manage-row">
      <div class="name">${escapeHtml(d.name)} <span class="vat-badge">${discLabel(d)}</span></div>
      <button class="btn gray" onclick="editDiscount('${d.id}')">แก้ไข</button>
      <button class="btn red" onclick="deleteDiscount('${d.id}')">ลบ</button>
    </div>`).join("");
}
function saveDiscount() {
  const name = document.getElementById("discName").value.trim();
  const type = document.getElementById("discTypeSel").value;
  const value = parseFloat(document.getElementById("discValueInput").value);
  const editId = document.getElementById("editDiscId").value;
  if (!name) { toast("กรุณากรอกชื่อส่วนลด"); return; }
  if (isNaN(value) || value <= 0) { toast("กรุณากรอกค่าส่วนลดให้ถูกต้อง"); return; }
  if (type === "percent" && value > 100) { toast("เปอร์เซ็นต์ต้องไม่เกิน 100"); return; }
  if (editId) {
    const d = data.discounts.find(x => x.id === editId);
    if (d) { d.name = name; d.type = type; d.value = value; }
    // อัปเดต snapshot ในตะกร้าที่ใช้ส่วนลดนี้
    cart.forEach(c => { if (c.discId === editId) c.disc = { name, type, value }; });
  } else {
    data.discounts.push({ id: uid(), name, type, value });
  }
  save();
  resetDiscForm();
  renderDiscountList();
  renderCart();
  toast("บันทึกตัวเลือกส่วนลดแล้ว");
}
function editDiscount(id) {
  const d = data.discounts.find(x => x.id === id);
  if (!d) return;
  document.getElementById("editDiscId").value = d.id;
  document.getElementById("discName").value = d.name;
  document.getElementById("discTypeSel").value = d.type;
  document.getElementById("discValueInput").value = d.value;
  document.getElementById("discFormTitle").textContent = "แก้ไขส่วนลด";
  document.getElementById("cancelDiscBtn").classList.remove("hidden");
}
function resetDiscForm() {
  document.getElementById("editDiscId").value = "";
  document.getElementById("discName").value = "";
  document.getElementById("discValueInput").value = "";
  document.getElementById("discTypeSel").value = "percent";
  document.getElementById("discFormTitle").textContent = "เพิ่มส่วนลด";
  document.getElementById("cancelDiscBtn").classList.add("hidden");
}
function deleteDiscount(id) {
  if (!confirm("ลบตัวเลือกส่วนลดนี้? (รายการที่เลือกส่วนลดนี้อยู่จะถูกยกเลิกส่วนลด)")) return;
  data.discounts = data.discounts.filter(d => d.id !== id);
  // ยกเลิกส่วนลดในตะกร้าที่อ้างถึงตัวที่ถูกลบ
  cart.forEach(c => { if (c.discId === id) { c.discId = null; c.disc = null; } });
  save();
  renderDiscountList();
  renderCart();
}

// ---------- History & stats ----------
function renderHistory() {
  const bills = data.sales.length;
  const revenue = data.sales.reduce((s, x) => s + x.total, 0);
  const itemsSold = data.sales.reduce((s, x) => s + x.items.reduce((a, i) => a + i.qty, 0), 0);
  document.getElementById("statBills").textContent = bills;
  document.getElementById("statRevenue").textContent = "฿" + revenue.toFixed(2);
  document.getElementById("statItems").textContent = itemsSold;
  const vatTotal = data.sales.reduce((s, x) => s + (x.vat || 0), 0);
  document.getElementById("statVat").textContent = "฿" + vatTotal.toFixed(2);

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
        ${s.items.map(i => `<tr><td>${escapeHtml(i.name)}${vatBadge(i.vat)}${i.disc ? `<br><small style="color:var(--green)">ลด ${discLabel(i.disc)} = -฿${lineDiscountAmt(i).toFixed(2)}</small>` : ""}</td><td class="num">฿${i.price.toFixed(2)}</td><td class="num">${i.mode === "group" ? (i.pax || 0) + " คน" : i.qty}</td><td class="num">฿${lineCharge(i).toFixed(2)}</td></tr>`).join("")}
      </table>
      ${s.discount ? `<div style="margin-top:8px;font-size:14px;color:var(--muted)">ราคาสินค้า ฿${(s.subtotal||s.total).toFixed(2)} · ส่วนลดรวม -฿${s.discount.toFixed(2)}</div>` : ""}
      ${s.vat ? `<div style="margin-top:8px;font-size:14px;color:var(--muted)">รวม VAT 7% ในยอด ฿${s.vat.toFixed(2)}</div>` : ""}
      <div style="margin-top:8px;font-size:14px;color:var(--muted)">
        ${[s.playTime ? "เวลา " + escapeHtml(s.playTime) : "", s.program ? escapeHtml(s.program) : "", s.noOfPax ? s.noOfPax + " คน" : "", s.source ? escapeHtml(s.source) : "", s.saler ? "พนักงาน " + escapeHtml(s.saler) : ""].filter(Boolean).join(" · ")}
      </div>
      <div style="margin-top:8px;font-size:14px;color:var(--muted)">
        วิธีชำระ: ${escapeHtml(s.payMethodLabel || "-")}
        ${(s.payMethod === "cash" && s.received != null) ? ` · รับเงิน ฿${s.received.toFixed(2)} · เงินทอน ฿${(s.change||0).toFixed(2)}` : ""}
      </div>
    </details>`).join("");
}
function payBadge(s) {
  const icon = { cash: "💵", promptpay: "📱", card: "💳" }[s.payMethod] || "";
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
  rows.push(["วันที่-เวลา", "ลูกค้า", "สินค้า", "ราคาต่อหน่วย", "จำนวน", "รวม", "ส่วนลด(รายการ)", "รวมบิลสุทธิ", "VAT 7% (ในยอด)", "วิธีชำระ", "รับเงิน", "เงินทอน", "ประเภทบัตร", "บัตร-4ท้าย", "บัตร-อนุมัติ", "ช่องทางโอน"]);
  data.sales.forEach(s => {
    s.items.forEach((i, idx) => {
      rows.push([
        idx === 0 ? fmtDate(s.datetime) : "",
        idx === 0 ? (s.customer || DEFAULT_CUSTOMER) : "",
        i.name,
        i.price,
        i.qty,
        i.price * i.qty,
        lineDiscountAmt(i),
        idx === 0 ? s.total : "",
        idx === 0 ? (s.vat || 0) : "",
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
  const grandVat = data.sales.reduce((s, x) => s + (x.vat || 0), 0);
  rows.push(["", "", "", "", "", "", "ยอดขายรวมทั้งหมด", grandTotal, grandVat, "", "", "", "", "", "", ""]);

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

// ---------- Export: Hanuman Luge Daily Report (รูปแบบฟอร์มเฉพาะ) ----------
// คอลัมน์คงที่ตามฟอร์ม — จับคู่กับสินค้าในระบบด้วย "ชื่อ" (ตั้งชื่อสินค้าให้ตรงเพื่อเติมอัตโนมัติ)
const RIDE_COLS = ["RIDE 1", "RIDE 2", "RIDE 3", "UNLIMITED DOUBLING"];
const PKG_COLS = ["1. Go Pro Rental", "2. Luge Photo", "3. Single Photo", "4. Photo Frame", "5.Gopro Helmet Mount", "6.Mobile Phone Helmet Mount", "7.Handlebar Phone Mount"];
function drNorm(s) { return String(s).toLowerCase().replace(/[^a-z0-9ก-๙]/g, ""); }
const RIDE_NORM = RIDE_COLS.map(drNorm);
const PKG_NORM = PKG_COLS.map(drNorm);
function drRound2(x) { return Math.round(x * 100) / 100; }

function exportDailyReport() {
  if (data.sales.length === 0) { toast("ไม่มีข้อมูลให้ export"); return; }
  const dateStr = fmtDate(new Date().toISOString()).split(" ")[0];
  const xml = buildDailyReportXML(data.sales, dateStr);
  const blob = new Blob(["﻿", xml], { type: "application/vnd.ms-excel;charset=utf-8" });
  downloadBlob(blob, "HanumanLuge_DailyReport_" + fileStamp() + ".xls");
  toast("Export รายงานรายวันแล้ว");
}

function buildDailyReportXML(sales, dateStr) {
  const B = '<Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/></Borders>';
  const hStyle = (id, color) => `<Style ss:ID="${id}"><Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/><Font ss:Bold="1" ss:Size="10" ss:FontName="Tahoma"/>${B}<Interior ss:Color="${color}" ss:Pattern="Solid"/></Style>`;
  const styles = `<Styles>
    <Style ss:ID="Default" ss:Name="Normal"><Alignment ss:Vertical="Center"/><Font ss:FontName="Tahoma" ss:Size="10"/></Style>
    <Style ss:ID="title"><Alignment ss:Horizontal="Center" ss:Vertical="Center"/><Font ss:Bold="1" ss:Size="14" ss:FontName="Tahoma"/>${B}</Style>
    <Style ss:ID="cell"><Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/><Font ss:Size="10" ss:FontName="Tahoma"/>${B}</Style>
    ${hStyle("h", "#9DC3E6")}
    ${hStyle("pax", "#F4B183")}
    ${hStyle("r1", "#A9D08E")}${hStyle("r2", "#FFFF00")}${hStyle("r3", "#FF5B5B")}${hStyle("r4", "#8EAADB")}
    ${hStyle("p1", "#8CD3D3")}${hStyle("p2", "#A9D08E")}${hStyle("p3", "#D9D9D9")}${hStyle("p4", "#C6B5DE")}${hStyle("p5", "#FFE699")}${hStyle("p6", "#F4B183")}${hStyle("p7", "#9DC3E6")}
    ${hStyle("sum", "#DDEBF7")}
  </Styles>`;

  const widths = [28,55,90,95,110, 42,42,42,70, 52, 40,52,40,52,40,52,40,52,40,52,40,52,40,52, 60,70,60,110];
  const cols = widths.map(w => `<Column ss:Width="${w}"/>`).join("");

  const S = (v) => `<Cell ss:StyleID="cell"><Data ss:Type="String">${escapeXml(String(v))}</Data></Cell>`;
  const N = (v) => `<Cell ss:StyleID="cell"><Data ss:Type="Number">${v}</Data></Cell>`;
  const E = () => `<Cell ss:StyleID="cell"/>`;

  const title = `<Row ss:Height="28"><Cell ss:MergeAcross="27" ss:StyleID="title"><Data ss:Type="String">${escapeXml("Hanuman Luge - Secondary Product Daily Report " + dateStr)}</Data></Cell></Row>`;

  const hr1 = `<Row ss:Height="22">
    <Cell ss:StyleID="h" ss:MergeDown="2"><Data ss:Type="String">.</Data></Cell>
    <Cell ss:StyleID="h" ss:MergeDown="2"><Data ss:Type="String">Play Time</Data></Cell>
    <Cell ss:StyleID="h" ss:MergeDown="2"><Data ss:Type="String">Source of Customer</Data></Cell>
    <Cell ss:StyleID="h" ss:MergeDown="2"><Data ss:Type="String">Customer Name</Data></Cell>
    <Cell ss:StyleID="h" ss:MergeDown="2"><Data ss:Type="String">Photographer Staff /VDO cameraman</Data></Cell>
    <Cell ss:StyleID="h" ss:MergeAcross="3" ss:MergeDown="1"><Data ss:Type="String">Program</Data></Cell>
    <Cell ss:StyleID="pax" ss:MergeDown="2"><Data ss:Type="String">No.of Pax</Data></Cell>
    <Cell ss:StyleID="h" ss:MergeAcross="13"><Data ss:Type="String">Package</Data></Cell>
    <Cell ss:StyleID="h" ss:MergeDown="2"><Data ss:Type="String">Total</Data></Cell>
    <Cell ss:StyleID="h" ss:MergeDown="2"><Data ss:Type="String">Payment</Data></Cell>
    <Cell ss:StyleID="h" ss:MergeDown="2"><Data ss:Type="String">Sale</Data></Cell>
    <Cell ss:StyleID="h" ss:MergeDown="2"><Data ss:Type="String">Remark</Data></Cell>
  </Row>`;

  const hr2 = `<Row ss:Height="30">
    <Cell ss:Index="11" ss:StyleID="p1" ss:MergeAcross="1"><Data ss:Type="String">1. Go Pro Rental</Data></Cell>
    <Cell ss:StyleID="p2" ss:MergeAcross="1"><Data ss:Type="String">2. Luge Photo</Data></Cell>
    <Cell ss:StyleID="p3" ss:MergeAcross="1"><Data ss:Type="String">3. Single Photo</Data></Cell>
    <Cell ss:StyleID="p4" ss:MergeAcross="1"><Data ss:Type="String">4. Photo Frame</Data></Cell>
    <Cell ss:StyleID="p5" ss:MergeAcross="1"><Data ss:Type="String">5.Gopro Helmet Mount</Data></Cell>
    <Cell ss:StyleID="p6" ss:MergeAcross="1"><Data ss:Type="String">6.Mobile Phone Helmet Mount</Data></Cell>
    <Cell ss:StyleID="p7" ss:MergeAcross="1"><Data ss:Type="String">7.Handlebar Phone Mount</Data></Cell>
  </Row>`;

  const hr3 = `<Row ss:Height="30">
    <Cell ss:Index="6" ss:StyleID="r1"><Data ss:Type="String">RIDE 1</Data></Cell>
    <Cell ss:StyleID="r2"><Data ss:Type="String">RIDE 2</Data></Cell>
    <Cell ss:StyleID="r3"><Data ss:Type="String">RIDE 3</Data></Cell>
    <Cell ss:StyleID="r4"><Data ss:Type="String">UNLIMITED DOUBLING</Data></Cell>
    <Cell ss:Index="11" ss:StyleID="p1"><Data ss:Type="String">Pax</Data></Cell><Cell ss:StyleID="p1"><Data ss:Type="String">Price</Data></Cell>
    <Cell ss:StyleID="p2"><Data ss:Type="String">Pax</Data></Cell><Cell ss:StyleID="p2"><Data ss:Type="String">Price</Data></Cell>
    <Cell ss:StyleID="p3"><Data ss:Type="String">Pax</Data></Cell><Cell ss:StyleID="p3"><Data ss:Type="String">Price</Data></Cell>
    <Cell ss:StyleID="p4"><Data ss:Type="String">Pax</Data></Cell><Cell ss:StyleID="p4"><Data ss:Type="String">Price</Data></Cell>
    <Cell ss:StyleID="p5"><Data ss:Type="String">Pax</Data></Cell><Cell ss:StyleID="p5"><Data ss:Type="String">Price</Data></Cell>
    <Cell ss:StyleID="p6"><Data ss:Type="String">Pax</Data></Cell><Cell ss:StyleID="p6"><Data ss:Type="String">Price</Data></Cell>
    <Cell ss:StyleID="p7"><Data ss:Type="String">Pax</Data></Cell><Cell ss:StyleID="p7"><Data ss:Type="String">Price</Data></Cell>
  </Row>`;

  let n = 0;
  const tRide = [0, 0, 0, 0], tPax = [0, 0, 0, 0, 0, 0, 0], tPrice = [0, 0, 0, 0, 0, 0, 0];
  let tNoOfPax = 0, grandTotal = 0;
  const dataRows = sales.map(s => {
    n++;
    const pax = [0, 0, 0, 0, 0, 0, 0], price = [0, 0, 0, 0, 0, 0, 0], others = [];
    s.items.forEach(it => {
      const nm = drNorm(it.name);
      const cnt = it.mode === "group" ? (it.pax || 0) : it.qty; // Pax = จำนวนคน(กลุ่ม) / จำนวนชิ้น-รูป(ปกติ)
      const pi = PKG_NORM.findIndex(x => x === nm || nm.includes(x) || x.includes(nm));
      if (pi >= 0) { pax[pi] += cnt; price[pi] += lineCharge(it); }
      else others.push(it.name + "×" + it.qty);
    });
    const rIdx = RIDE_COLS.indexOf(s.program || ""); // Program: เลือก 1 ไรด์ → ติ๊ก ✓
    // แสดงส่วนลดที่เลือกจริง (ไม่เฉลี่ยทั้งบิล) — เช่น DISCOUNT 20% หรือ DISCOUNT ฿50
    const discLabels = [...new Set(s.items.filter(i => i.disc).map(i => discLabel(i.disc)))];
    const remark = [discLabels.length ? "DISCOUNT " + discLabels.join(", ") : "", others.join(", ")].filter(Boolean).join(" | ");
    // สะสมยอดรวมท้ายตาราง
    if (rIdx >= 0) tRide[rIdx]++;
    tNoOfPax += parseInt(s.noOfPax, 10) || 0;
    for (let i = 0; i < 7; i++) { tPax[i] += pax[i]; tPrice[i] += price[i]; }
    grandTotal += s.total;
    const c = [];
    c.push(N(n), S(s.playTime || ""), S(s.source || ""), S(s.customer || DEFAULT_CUSTOMER), E());
    for (let i = 0; i < 4; i++) c.push(rIdx === i ? S("✓") : E());
    c.push(s.noOfPax ? N(s.noOfPax) : E()); // No.of Pax
    for (let i = 0; i < 7; i++) { c.push(pax[i] ? N(pax[i]) : E()); c.push(price[i] ? N(Math.round(price[i])) : E()); }
    c.push(N(Math.round(s.total)), S(s.payMethodLabel || ""), s.saler ? S(s.saler) : E(), remark ? S(remark) : E());
    return `<Row>${c.join("")}</Row>`;
  }).join("");

  // แถวสรุปยอดท้ายตาราง
  const MC = (v) => `<Cell ss:StyleID="sum"><Data ss:Type="String">${escapeXml(String(v))}</Data></Cell>`;
  const MN = (v) => `<Cell ss:StyleID="sum"><Data ss:Type="Number">${v}</Data></Cell>`;
  const ME = () => `<Cell ss:StyleID="sum"/>`;
  const sc = [MC("รวม"), ME(), ME(), ME(), ME()];
  for (let i = 0; i < 4; i++) sc.push(tRide[i] ? MN(tRide[i]) : ME());
  sc.push(tNoOfPax ? MN(tNoOfPax) : ME());
  for (let i = 0; i < 7; i++) { sc.push(tPax[i] ? MN(tPax[i]) : ME()); sc.push(tPrice[i] ? MN(Math.round(tPrice[i])) : ME()); }
  sc.push(`<Cell ss:StyleID="sum" ss:MergeAcross="3"><Data ss:Type="Number">${Math.round(grandTotal)}</Data></Cell>`);
  const summaryRow = `<Row ss:Height="24">${sc.join("")}</Row>`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 ${styles}
 <Worksheet ss:Name="Daily Report">
  <Table>${cols}${title}${hr1}${hr2}${hr3}${dataRows}${summaryRow}</Table>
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
function renderAll() { renderSalerSelect(); renderProductGrid(); renderCart(); renderProductList(); renderDiscountList(); renderHistory(); }

// ---------- Init ----------
load();
renderAll();