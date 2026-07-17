// ---------- Data layer (JSON in localStorage) ----------
const STORE_KEY = "simple_pos_data_v1";
let data = { products: [], sales: [] };
let cart = []; // {id, name, price, qty}
let billNonVat = false; // ทั้งบิลไม่คิด VAT (non-VAT)

function load() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) data = JSON.parse(raw);
  } catch (e) { console.warn("load failed", e); }
  if (!data.products) data.products = [];
  if (!data.sales) data.sales = [];
  if (!data.transferChannels) data.transferChannels = [];
  if (!data.salers) data.salers = [];
  if (!data.reportCols) data.reportCols = DEFAULT_REPORT_COLS.slice();
  if (!data.payMethods) data.payMethods = [
    { id: uid(), name: "CASH", icon: "💵", cash: true },
    { id: uid(), name: "PROMPTPAY", icon: "📱" },
    { id: uid(), name: "CREDIT CARD", icon: "💳" },
  ];
  if (!data.playTimes) data.playTimes = ["10:00", "13:00", "15:00"];
  if (!data.discounts) data.discounts = [
    { id: uid(), name: "ลด 10%", type: "percent", value: 10 },
    { id: uid(), name: "ลด 20 บาท", type: "baht", value: 20 },
  ];
  if (data.products.length === 0) {
    // เริ่มต้นด้วยชุดสินค้าตามคอลัมน์รายงาน (ราคา 0 ให้ตั้งเอง) — พร้อมลงรายงานทันที
    data.products = packagePresetDefs().map(makePresetProduct);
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
// แท็บหลัก: ขายสินค้า / ประวัติ / ตั้งค่า (แท็บตั้งค่ามีแท็บย่อยข้างใน)
const TOP_TABS = ["sale", "history", "settings"];
let currentSubTab = "products";
document.querySelectorAll(".tab").forEach(t => { t.onclick = () => showTab(t.dataset.tab); });
function showTab(name) {
  document.querySelectorAll(".tab").forEach(x => x.classList.toggle("active", x.dataset.tab === name));
  TOP_TABS.forEach(n => document.getElementById("tab-" + n).classList.toggle("hidden", n !== name));
  if (name === "history") renderHistory();
  if (name === "settings") showSubTab(currentSubTab);
}
// แท็บย่อยในหน้าตั้งค่า
document.querySelectorAll(".subtab").forEach(t => { t.onclick = () => showSubTab(t.dataset.subtab); });
function showSubTab(name) {
  currentSubTab = name;
  document.querySelectorAll(".subtab").forEach(x => x.classList.toggle("active", x.dataset.subtab === name));
  ["products", "discounts", "salers", "paymethods", "reportcols"].forEach(n =>
    document.getElementById("tab-" + n).classList.toggle("hidden", n !== name));
  if (name === "products") renderProductList();
  if (name === "discounts") renderDiscountList();
  if (name === "salers") renderSalerList();
  if (name === "paymethods") renderPayMethodList();
  if (name === "reportcols") renderReportColList();
}

// ---------- Sale ----------
function renderProductGrid() {
  const grid = document.getElementById("productGrid");
  if (data.products.length === 0) {
    grid.innerHTML = '<p class="empty">ยังไม่มีสินค้า — ไปที่ ⚙️ ตั้งค่า → จัดการสินค้า</p>';
    return;
  }
  const q = (document.getElementById("productSearch")?.value || "").trim().toLowerCase();
  const list = q ? data.products.filter(p => p.name.toLowerCase().includes(q)) : data.products;
  if (list.length === 0) {
    grid.innerHTML = `<p class="empty">ไม่พบสินค้าที่ตรงกับ "${escapeHtml(q)}"</p>`;
    return;
  }
  grid.innerHTML = list.map(p => `
    <button class="product-btn" onclick="addToCart('${p.id}')">
      <div class="name">${escapeHtml(p.name)}${vatBadge(p.vat)}</div>
      <div class="price">${prodPriceLabel(p)}</div>
    </button>`).join("");
}
// สรุปยอดวันนี้ (โชว์ในหน้าขาย)
function renderTodaySummary() {
  const el = document.getElementById("todaySummary");
  if (!el) return;
  const today = saleDateKey(new Date().toISOString());
  const todaySales = data.sales.filter(s => saleDateKey(s.datetime) === today);
  const total = todaySales.reduce((s, x) => s + x.total, 0);
  el.textContent = todaySales.length
    ? `วันนี้ ${todaySales.length} บิล · ฿${total.toFixed(2)}`
    : "วันนี้ยังไม่มีการขาย";
}

function addToCart(id) {
  const p = data.products.find(x => x.id === id);
  if (!p) return;
  const base = { id: uid(), productId: p.id, name: p.name, price: Number(p.price) || 0, qty: 1, vat: !!p.vat, nonVat: billNonVat, reportCol: p.reportCol || "", single: !!p.single, paxFrom: p.paxFrom || null, disc: null, discId: null };
  if (p.single) {
    cart.push(base); // ขายทีละ 1 — เพิ่มบรรทัดใหม่เสมอ ไม่มีปุ่มจำนวน
  } else {
    const existing = cart.find(c => !c.single && c.productId === p.id);
    if (existing) existing.qty++;
    else cart.push(base);
  }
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
function clearCart() { cart = []; billNonVat = false; renderCart(); }
// สลับ "ทั้งบิลไม่คิด VAT" (non-VAT) — ปรับทุกรายการในตะกร้าพร้อมกัน
function toggleBillNonVat() {
  billNonVat = !billNonVat;
  cart.forEach(c => c.nonVat = billNonVat);
  renderCart();
}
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
    box.innerHTML = cart.map(c => `
      <div class="cart-row">
        <div class="name">
          ${escapeHtml(c.name)}${vatBadge(c.vat)}
          <br><small style="color:var(--muted)">฿${c.price.toFixed(2)}</small>
          ${data.discounts.length ? `<br><select class="line-disc" onchange="setLineDiscount('${c.id}', this.value)">
            <option value="" ${!c.discId ? "selected" : ""}>ไม่ลด</option>
            ${data.discounts.map(d => `<option value="${d.id}" ${c.discId === d.id ? "selected" : ""}>${escapeHtml(d.name)} (${discLabel(d)})</option>`).join("")}
          </select>` : ""}
          ${c.disc ? `<br><small style="color:var(--green)">ลด ${discLabel(c.disc)} = -฿${lineDiscountAmt(c).toFixed(2)}</small>` : ""}
        </div>
        ${c.single
          ? `<div class="qty-ctrl"><span>×1</span></div>`
          : `<div class="qty-ctrl">
          <button onclick="changeQty('${c.id}',-1)">−</button>
          <span>${c.qty}</span>
          <button onclick="changeQty('${c.id}',1)">+</button>
        </div>`}
        <div class="line-total">฿${lineCharge(c).toFixed(2)}</div>
        <button class="del" onclick="removeFromCart('${c.id}')">✕</button>
      </div>`).join("");
  }
  // สรุปแบบใบกำกับ: ส่วนลด → ยอดก่อน VAT → VAT 7% → รวมทั้งหมด (ก่อน VAT + VAT = รวมทั้งหมด)
  const total = cartTotal(), vat = billVat(cart), disc = sumDiscount(cart), preVat = total - vat;
  const row = (label, val, cls = "") => `<div class="sum-row ${cls}"><span>${label}</span><span>${val}</span></div>`;
  let sum = "";
  if (cart.length) {
    if (disc > 0) sum += row("ส่วนลดรวม", "-฿" + disc.toFixed(2), "disc");
    sum += row("ยอดรวม (ก่อน VAT)", "฿" + preVat.toFixed(2));
    sum += billNonVat
      ? row("VAT 7%", "🚫 ไม่คิด (non-VAT)", "nonvat")
      : row("VAT 7%", "฿" + vat.toFixed(2));
  }
  document.getElementById("cartSummary").innerHTML = sum;
  document.getElementById("cartTotal").textContent = "฿" + total.toFixed(2);
  // ปุ่มสลับ non-VAT
  const nvBtn = document.getElementById("nonVatBtn");
  if (nvBtn) {
    nvBtn.textContent = billNonVat ? "🚫 ทั้งบิลไม่คิด VAT (แตะเพื่อคิดปกติ)" : "🧾 คิด VAT ปกติ (แตะเพื่อไม่คิด VAT)";
    nvBtn.classList.toggle("active", billNonVat);
  }
}
function cartTotal() { return sumCharge(cart); }

// ---------- Checkout / Payment ----------
const DEFAULT_CUSTOMER = "ลูกค้าทั่วไป";
const SOURCE_DEFAULT = "Walk In - HL"; // Source ค่าตายตัว (แก้ที่นี่ที่เดียว)
let payMethodId = null; // id ของวิธีชำระที่เลือกอยู่ในป๊อปอัป
function selectedMethod() { return data.payMethods.find(m => m.id === payMethodId) || null; }
function isCashMethod() { const m = selectedMethod(); return !!(m && m.cash); }

function checkout() {
  if (cart.length === 0) { toast("ตะกร้าว่างเปล่า"); return; }
  openPayModal();
}

// รายการสินค้าของบิลที่กำลังชำระ (พร้อมส่วนลดรายรายการ)
function currentPayItems() {
  return cart.map(c => ({ name: c.name, price: c.price, qty: c.qty, vat: !!c.vat, nonVat: !!c.nonVat, single: !!c.single, paxFrom: c.paxFrom || null, disc: c.disc || null, reportCol: c.reportCol || "" }));
}

// ---- คิดเงินต่อรายการ: หักส่วนลดก่อน แล้วค่อยคิด VAT (VAT ต่อสินค้า) ----
function lineDiscountAmt(i) {
  if (!i.disc) return 0;
  const base = i.price * i.qty;
  const d = i.disc.type === "percent" ? base * i.disc.value / 100 : i.disc.value;
  return Math.max(0, Math.min(d, base));
}
function lineNetTag(i) { return i.price * i.qty - lineDiscountAmt(i); }
// i.vat = true  → ราคารวม VAT แล้ว → คิด = ฐานหลังลด, VAT = ฐาน×7/107
// i.vat = false → ราคายังไม่รวม VAT → คิด = ฐานหลังลด×1.07, VAT = ฐาน×7%
// i.nonVat = true → ทั้งบิลไม่คิด VAT → ถอด/ไม่บวก 7% (ลูกค้าจ่ายราคาก่อน VAT), VAT = 0
function lineCharge(i) {
  const n = lineNetTag(i);
  if (i.nonVat) return i.vat ? n / 1.07 : n;
  return i.vat ? n : n * 1.07;
}
function lineVat(i) {
  if (i.nonVat) return 0;
  const n = lineNetTag(i);
  return i.vat ? n * 7 / 107 : n * 0.07;
}
function sumCharge(items)  { return items.reduce((s, i) => s + lineCharge(i), 0); }
function sumTag(items)     { return items.reduce((s, i) => s + i.price * i.qty, 0); }
function sumDiscount(items){ return items.reduce((s, i) => s + lineDiscountAmt(i), 0); }
function sumAddedVat(items){ return items.reduce((s, i) => s + ((i.vat || i.nonVat) ? 0 : lineNetTag(i) * 0.07), 0); }
function billVat(items)    { return items.reduce((s, i) => s + lineVat(i), 0); }
function vatBadge(vat) {
  return vat
    ? '<span class="vat-badge" title="ราคานี้รวม VAT 7% แล้ว (คิดตามราคา)">รวม VAT</span>'
    : '<span class="vat-badge add" title="ราคายังไม่รวม VAT จะบวก 7% ตอนคิดเงิน">+VAT</span>';
}
function discLabel(d) { return d.type === "percent" ? d.value + "%" : "฿" + d.value; }

// เวลารอบ (Play Time) — ปรับเอง/จำเวลาที่พิมพ์ใหม่ได้ และเด้งไปเวลาที่ใกล้ปัจจุบันสุด
function renderPlayTimes() {
  const sorted = [...data.playTimes].sort();
  document.getElementById("playTimeSel").innerHTML =
    sorted.map(t => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join("") +
    `<option value="__other__">อื่นๆ (พิมพ์เอง)…</option>`;
}
function onPlayTimeChange() {
  const isOther = document.getElementById("playTimeSel").value === "__other__";
  document.getElementById("playTimeOtherField").classList.toggle("hidden", !isOther);
  if (isOther) document.getElementById("playTimeOther").focus();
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

// ยอดที่ต้องชำระ (ก่อนปัดเศษ / ปัดเศษขึ้นเป็นจำนวนเต็มบาท)
function rawPayable() { return cartTotal(); }
function roundUpBaht(x) { return Math.ceil(Math.round(x * 100) / 100 - 1e-9); }
function payableAmount() { return roundUpBaht(rawPayable()); }

// จำนวนลูกค้าเริ่มต้นในหน้าชำระเงิน = ค่า "เริ่มต้น" มากสุดของสินค้าขายทีละ 1 ในตะกร้า (ไม่มี = 1)
function defaultPax() {
  const froms = cart.filter(c => c.single && c.paxFrom).map(c => c.paxFrom);
  return froms.length ? Math.max(...froms) : 1;
}
function openPayModal() {
  document.getElementById("payTotalLabel").textContent = "ยอดที่ต้องชำระ";
  document.getElementById("payTotal").textContent = "฿" + payableAmount().toFixed(2);
  renderPayMethods();
  const def = data.payMethods.find(m => m.cash) || data.payMethods[0];
  selectPayMethod(def ? def.id : null);
  document.getElementById("cashReceived").value = "";
  document.getElementById("customerName").value = "";
  renderPlayTimes();
  document.getElementById("playTimeSel").value = nearestPlayTime();
  document.getElementById("playTimeOther").value = "";
  document.getElementById("playTimeOtherField").classList.add("hidden");
  payProgram = "RIDE 1";
  renderProgramBtns();
  document.getElementById("remarkInput").value = "";
  renderPaySalerSelect();
  document.getElementById("salerWarn").classList.toggle("hidden", !!document.getElementById("paySalerSel").value);
  document.getElementById("noOfPax").value = defaultPax(); // เริ่มจากช่วงของสินค้าขายทีละ 1 (แก้ทับได้)
  refreshPayUI();
  document.getElementById("payModal").classList.remove("hidden");
  setTimeout(() => document.getElementById("cashReceived").focus(), 50);
}
function refreshPayUI() {
  updatePayDisplay();
  buildQuickCash(payableAmount());
  updateChange();
}
function updatePayDisplay() {
  const raw = rawPayable(), net = payableAmount();
  document.getElementById("payTotal").textContent = "฿" + net.toFixed(2);
  document.getElementById("confirmPayBtn").textContent = "✔ ยืนยัน ฿" + net.toFixed(2);
  const items = currentPayItems();
  const disc = sumDiscount(items);
  const parts = [];
  if (disc > 0) parts.push(`ส่วนลดรวม -฿${disc.toFixed(2)}`);
  if (net - raw > 0.001) parts.push(`ปัดเศษ +฿${(net - raw).toFixed(2)}`);
  if (parts.length) parts.push(`สุทธิ ฿${net.toFixed(2)}`);
  document.getElementById("discountSummary").textContent = parts.join(" · ");
  const vat = billVat(items);
  const added = sumAddedVat(items);
  const vatEl = document.getElementById("vatNote");
  if (billNonVat) {
    vatEl.textContent = "🚫 บิลนี้ไม่คิด VAT (non-VAT)";
    vatEl.style.color = "var(--red)";
  } else {
    vatEl.style.color = "";
    vatEl.textContent = vat > 0
      ? `VAT 7% ในยอดนี้ ฿${vat.toFixed(2)}${added > 0 ? ` (บวกเพิ่มจากราคา ฿${added.toFixed(2)})` : ""}`
      : "";
  }
}
// พนักงานขาย: เลือกในป๊อปอัปชำระเงิน (แต่ละบิลเลือกได้เอง) → ลงช่อง Sale ใน Excel
function renderPaySalerSelect() {
  const sel = document.getElementById("paySalerSel");
  if (!sel) return;
  sel.innerHTML =
    `<option value="">— เลือกพนักงาน —</option>` +
    data.salers.map(s => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join("");
  // ค่าเริ่มต้น = คนล่าสุดที่ใช้ (ถ้ายังมีอยู่ในรายชื่อ)
  sel.value = data.salers.includes(data.currentSaler) ? data.currentSaler : "";
}
function onPaySalerChange() {
  const val = document.getElementById("paySalerSel").value;
  document.getElementById("salerWarn").classList.toggle("hidden", !!val);
}
function closePayModal() {
  document.getElementById("payModal").classList.add("hidden");
}
// เมนู ⋯ บนหัว
function toggleMenu(e) {
  if (e) e.stopPropagation();
  document.getElementById("headerMenu").classList.toggle("hidden");
}
document.addEventListener("click", () => document.getElementById("headerMenu").classList.add("hidden"));
// ปิดได้เฉพาะปุ่มยกเลิก หรือกด Esc (คลิกนอกกรอบไม่ปิด กันเผลอ)
document.addEventListener("keydown", e => {
  if (e.key !== "Escape") return;
  if (!document.getElementById("payModal").classList.contains("hidden")) closePayModal();
  if (!document.getElementById("receiptModal").classList.contains("hidden")) closeReceipt();
  if (!document.getElementById("editSaleModal").classList.contains("hidden")) closeEditSale();
});

// Program (ไรด์) — ปุ่มเลือก แตะซ้ำเพื่อยกเลิก
let payProgram = "RIDE 1";
function renderProgramBtns() {
  const box = document.getElementById("programBtns");
  box.innerHTML = RIDE_COLS.map(r => `<button type="button" data-ride="${escapeHtml(r)}" onclick="selectProgram('${r}')">${escapeHtml(r)}</button>`).join("");
  updateProgramBtns();
}
function selectProgram(r) {
  payProgram = (payProgram === r) ? "" : r; // แตะปุ่มที่เลือกอยู่ = ยกเลิก
  updateProgramBtns();
}
function updateProgramBtns() {
  document.querySelectorAll("#programBtns button").forEach(b => b.classList.toggle("active", b.dataset.ride === payProgram));
}
// No.of Pax — ปุ่มเพิ่ม/ลด
function stepPax(delta) {
  const el = document.getElementById("noOfPax");
  el.value = Math.max(0, (parseInt(el.value, 10) || 0) + delta);
}
// เติมตัวเลือกวิธีชำระเงินในดรอปดาวน์จาก data.payMethods
function renderPayMethods() {
  const sel = document.getElementById("payMethodSel");
  sel.innerHTML = data.payMethods.map(m =>
    `<option value="${m.id}">${m.icon ? escapeHtml(m.icon) + " " : ""}${escapeHtml(m.name)}</option>`
  ).join("");
}
function selectPayMethod(id) {
  payMethodId = id;
  const sel = document.getElementById("payMethodSel");
  if (sel && sel.value !== id) sel.value = id;
  document.getElementById("cashSection").classList.toggle("hidden", !isCashMethod());
  updateChange();
}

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
    total <= 0 || (isCashMethod() && received < total);
}

function confirmPayment() {
  const total = payableAmount();
  if (total <= 0) { toast("กรุณาระบุยอดเงิน"); return; }
  const received = parseFloat(document.getElementById("cashReceived").value) || 0;
  const method = selectedMethod();
  if (!method) { toast("เลือกวิธีชำระเงิน"); return; }
  const isCash = !!method.cash;
  if (isCash && received < total) { toast("รับเงินไม่พอ"); return; }
  const methodLabel = method.name;
  const customer = document.getElementById("customerName").value.trim() || DEFAULT_CUSTOMER;
  const items = currentPayItems();
  const subtotal = sumTag(items);
  const discount = sumDiscount(items);
  const noOfPax = parseInt(document.getElementById("noOfPax").value, 10) || "";
  const saler = document.getElementById("paySalerSel").value || "";
  data.currentSaler = saler; // จำคนล่าสุดไว้เป็นค่าเริ่มต้นบิลถัดไป
  const ptSel = document.getElementById("playTimeSel").value;
  const playTime = ptSel === "__other__" ? document.getElementById("playTimeOther").value.trim() : ptSel;
  if (playTime && !data.playTimes.includes(playTime)) data.playTimes.push(playTime);
  const program = payProgram;
  const source = SOURCE_DEFAULT;
  const remark = document.getElementById("remarkInput").value.trim();
  const sale = {
    id: uid(),
    datetime: new Date().toISOString(),
    customer: customer,
    noOfPax: noOfPax,
    saler: saler,
    playTime: playTime,
    source: source,
    program: program,
    remark: remark,
    nonVat: billNonVat,
    items: items,
    subtotal: subtotal,
    discount: discount,
    vat: billVat(items),
    total: total,
    payMethod: method.id,
    payMethodLabel: methodLabel,
    payMethodIcon: method.icon || "",
    payCash: isCash,
    received: isCash ? received : total,
    change: isCash ? received - total : 0,
  };
  data.sales.push(sale);
  save();
  const changeMsg = sale.change > 0 ? " | เงินทอน ฿" + sale.change.toFixed(2) : "";
  closePayModal();
  toast("ชำระด้วย" + methodLabel + " ฿" + total.toFixed(2) + changeMsg);
  clearCart();
  renderTodaySummary();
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
      <div class="name">${escapeHtml(p.name)}${vatBadge(p.vat)}${paxBadge(p)}</div>
      <div style="width:120px;text-align:right;font-weight:600;color:var(--primary)">${prodPriceLabel(p)}</div>
      <button class="btn gray" onclick="editProduct('${p.id}')">แก้ไข</button>
      <button class="btn red" onclick="deleteProduct('${p.id}')">ลบ</button>
    </div>`).join("");
}
// ป้ายจำนวนลูกค้าเริ่มต้น สำหรับสินค้าขายทีละ 1 (โชว์ในรายการสินค้า)
function paxBadge(p) {
  if (!p.single || !p.paxFrom) return "";
  return ` <span class="vat-badge" title="เริ่มจำนวนลูกค้าที่ค่านี้ตอนชำระเงิน">👥 ${p.paxFrom} คน</span>`;
}
// ป้ายราคาในลิสต์/ปุ่มสินค้า
function prodPriceLabel(p) { return "฿" + (Number(p.price) || 0).toFixed(2); }
// ตัดเลขนำหน้าออก (เช่น "1. Go Pro Rental" → "Go Pro Rental") ใช้โชว์/ตั้งชื่อ ส่วนหัว Excel ยังใช้เลขเดิม
function pkgLabel(c) { return c.replace(/^\s*\d+\.?\s*/, ""); }
// เติมตัวเลือก "ลงคอลัมน์ในรายงาน" จาก data.reportCols (value = ชื่อเต็มไว้ map, ข้อความ = ตัดเลข)
function renderReportColSelect() {
  const sel = document.getElementById("prodReportCol");
  if (!sel) return;
  const cur = sel.value;
  sel.innerHTML = `<option value="">— ไม่ลงรายงาน —</option>` +
    data.reportCols.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(pkgLabel(c))}</option>`).join("");
  sel.value = cur; // คงค่าที่เลือกไว้ถ้ายังมีอยู่
}
// แสดง/ซ่อนช่องช่วงจำนวนลูกค้า ตามการติ๊ก "ขายทีละ 1"
function togglePaxRangeField() {
  const on = document.getElementById("prodSingle").checked;
  document.getElementById("paxRangeField").classList.toggle("hidden", !on);
}
function saveProduct() {
  const name = document.getElementById("prodName").value.trim();
  const price = Math.round(parseFloat(document.getElementById("prodPrice").value));
  const vat = document.getElementById("prodVat").checked;
  const reportCol = document.getElementById("prodReportCol").value;
  const single = document.getElementById("prodSingle").checked;
  // จำนวนลูกค้าเริ่มต้น (เฉพาะสินค้าขายทีละ 1) — ว่าง = ไม่กำหนด
  const paxFrom = single ? (parseInt(document.getElementById("prodPaxFrom").value, 10) || null) : null;
  const editId = document.getElementById("editProdId").value;
  if (!name) { toast("กรุณากรอกชื่อสินค้า"); return; }
  if (isNaN(price) || price < 0) { toast("กรุณากรอกราคาให้ถูกต้อง"); return; }
  if (editId) {
    const p = data.products.find(x => x.id === editId);
    if (p) { p.name = name; p.price = price; p.vat = vat; p.reportCol = reportCol; p.single = single; p.paxFrom = paxFrom; }
  } else {
    data.products.push({ id: uid(), name, price, vat, reportCol, single, paxFrom });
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
  document.getElementById("prodSingle").checked = !!p.single;
  document.getElementById("prodPrice").value = p.price != null ? p.price : "";
  document.getElementById("prodReportCol").value = p.reportCol || "";
  document.getElementById("prodPaxFrom").value = p.paxFrom != null ? p.paxFrom : "";
  togglePaxRangeField();
  document.getElementById("prodFormTitle").textContent = "แก้ไขสินค้า";
  document.getElementById("cancelEditBtn").classList.remove("hidden");
}
function resetProdForm() {
  document.getElementById("editProdId").value = "";
  document.getElementById("prodName").value = "";
  document.getElementById("prodPrice").value = "";
  document.getElementById("prodReportCol").value = "";
  document.getElementById("prodVat").checked = false;
  document.getElementById("prodSingle").checked = false;
  document.getElementById("prodPaxFrom").value = "";
  togglePaxRangeField();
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
// ชุดสินค้าตัวอย่างตามคอลัมน์รายงาน — Luge Photo แยกเป็น 4 รายการ (ตามช่วงคน)
// แต่ละรายการเป็นสินค้าปกติ (ราคาตั้งเอง) + link ลงคอลัมน์รายงานด้วย reportCol
function packagePresetDefs() {
  const C = DEFAULT_REPORT_COLS;
  const LUGE = C[1]; // คอลัมน์ "Luge Photo"
  return [
    { name: pkgLabel(C[0]), reportCol: C[0] },
    { name: "Luge Photo (1 คน)", reportCol: LUGE, single: true, paxFrom: 1 },
    { name: "Luge Photo (2-4 คน)", reportCol: LUGE, single: true, paxFrom: 2 },
    { name: "Luge Photo (5-7 คน)", reportCol: LUGE, single: true, paxFrom: 5 },
    { name: "Luge Photo (8-10 คน)", reportCol: LUGE, single: true, paxFrom: 8 },
    { name: pkgLabel(C[2]), reportCol: C[2] },
    { name: pkgLabel(C[3]), reportCol: C[3] },
    { name: pkgLabel(C[4]), reportCol: C[4] },
    { name: pkgLabel(C[5]), reportCol: C[5] },
    { name: pkgLabel(C[6]), reportCol: C[6] },
  ];
}
function makePresetProduct(d) {
  return { id: uid(), name: d.name, price: 0, vat: true, reportCol: d.reportCol, single: !!d.single, paxFrom: d.paxFrom || null };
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
  const value = Math.round(parseFloat(document.getElementById("discValueInput").value));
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

// ---------- Salers management (พนักงาน) ----------
function renderSalerList() {
  const box = document.getElementById("salerList");
  if (!data.salers.length) {
    box.innerHTML = '<p class="empty">ยังไม่มีพนักงาน</p>';
    return;
  }
  box.innerHTML = data.salers.map((s, i) => `
    <div class="prod-manage-row">
      <div class="name">${escapeHtml(s)}</div>
      <button class="btn gray" onclick="editSaler(${i})">แก้ไข</button>
      <button class="btn red" onclick="deleteSaler(${i})">ลบ</button>
    </div>`).join("");
}
function saveSaler() {
  const name = document.getElementById("salerName").value.trim();
  const editIdx = document.getElementById("editSalerIdx").value;
  if (!name) { toast("กรุณากรอกชื่อพนักงาน"); return; }
  if (editIdx !== "") {
    const idx = parseInt(editIdx, 10);
    const old = data.salers[idx];
    if (data.salers.some((s, i) => s === name && i !== idx)) { toast("มีชื่อนี้อยู่แล้ว"); return; }
    data.salers[idx] = name;
    if (data.currentSaler === old) data.currentSaler = name;
  } else {
    if (data.salers.includes(name)) { toast("มีชื่อนี้อยู่แล้ว"); return; }
    data.salers.push(name);
  }
  save();
  resetSalerForm();
  renderSalerList();
  toast("บันทึกพนักงานเรียบร้อย");
}
function editSaler(idx) {
  const s = data.salers[idx];
  if (s == null) return;
  document.getElementById("editSalerIdx").value = idx;
  document.getElementById("salerName").value = s;
  document.getElementById("salerFormTitle").textContent = "แก้ไขพนักงาน";
  document.getElementById("cancelSalerBtn").classList.remove("hidden");
}
function resetSalerForm() {
  document.getElementById("editSalerIdx").value = "";
  document.getElementById("salerName").value = "";
  document.getElementById("salerFormTitle").textContent = "เพิ่มพนักงาน";
  document.getElementById("cancelSalerBtn").classList.add("hidden");
}
function deleteSaler(idx) {
  const s = data.salers[idx];
  if (s == null) return;
  if (!confirm("ลบพนักงาน " + s + "?")) return;
  data.salers.splice(idx, 1);
  if (data.currentSaler === s) data.currentSaler = "";
  save();
  resetSalerForm();
  renderSalerList();
}

// ---------- Payment methods management (ช่องทางชำระเงิน) ----------
function renderPayMethodList() {
  const box = document.getElementById("payMethodList");
  if (!data.payMethods.length) {
    box.innerHTML = '<p class="empty">ยังไม่มีวิธีชำระเงิน</p>';
    return;
  }
  box.innerHTML = data.payMethods.map(m => `
    <div class="prod-manage-row">
      <div class="name">${m.icon ? escapeHtml(m.icon) + " " : ""}${escapeHtml(m.name)}${m.cash ? ' <span class="vat-badge">เงินสด</span>' : ""}</div>
      <button class="btn gray" onclick="editPayMethod('${m.id}')">แก้ไข</button>
      <button class="btn red" onclick="deletePayMethod('${m.id}')">ลบ</button>
    </div>`).join("");
}
function savePayMethod() {
  const name = document.getElementById("pmName").value.trim();
  const icon = document.getElementById("pmIcon").value.trim();
  const cash = document.getElementById("pmCash").checked;
  const editId = document.getElementById("editPmId").value;
  if (!name) { toast("กรุณากรอกชื่อวิธีชำระเงิน"); return; }
  if (data.payMethods.some(m => m.name === name && m.id !== editId)) { toast("มีชื่อนี้อยู่แล้ว"); return; }
  if (editId) {
    const m = data.payMethods.find(x => x.id === editId);
    if (m) { m.name = name; m.icon = icon; m.cash = cash; }
  } else {
    data.payMethods.push({ id: uid(), name, icon, cash });
  }
  save();
  resetPayMethodForm();
  renderPayMethodList();
  toast("บันทึกวิธีชำระเงินแล้ว");
}
function editPayMethod(id) {
  const m = data.payMethods.find(x => x.id === id);
  if (!m) return;
  document.getElementById("editPmId").value = m.id;
  document.getElementById("pmName").value = m.name;
  document.getElementById("pmIcon").value = m.icon || "";
  document.getElementById("pmCash").checked = !!m.cash;
  document.getElementById("pmFormTitle").textContent = "แก้ไขวิธีชำระเงิน";
  document.getElementById("cancelPmBtn").classList.remove("hidden");
}
function resetPayMethodForm() {
  document.getElementById("editPmId").value = "";
  document.getElementById("pmName").value = "";
  document.getElementById("pmIcon").value = "";
  document.getElementById("pmCash").checked = false;
  document.getElementById("pmFormTitle").textContent = "เพิ่มวิธีชำระเงิน";
  document.getElementById("cancelPmBtn").classList.add("hidden");
}
function deletePayMethod(id) {
  const m = data.payMethods.find(x => x.id === id);
  if (!m) return;
  if (data.payMethods.length <= 1) { toast("ต้องมีวิธีชำระเงินอย่างน้อย 1 แบบ"); return; }
  if (!confirm("ลบวิธีชำระเงิน " + m.name + "?")) return;
  data.payMethods = data.payMethods.filter(x => x.id !== id);
  save();
  resetPayMethodForm();
  renderPayMethodList();
}

// ---------- Report columns management (คอลัมน์รายงาน Excel) ----------
function renderReportColList() {
  const box = document.getElementById("reportColList");
  if (!data.reportCols.length) {
    box.innerHTML = '<p class="empty">ยังไม่มีคอลัมน์</p>';
    return;
  }
  box.innerHTML = data.reportCols.map((c, i) => `
    <div class="prod-manage-row">
      <div class="name">${escapeHtml(c)}</div>
      <button class="btn gray" onclick="editReportCol(${i})">แก้ไข</button>
      <button class="btn red" onclick="deleteReportCol(${i})">ลบ</button>
    </div>`).join("");
}
function saveReportCol() {
  const name = document.getElementById("reportColName").value.trim();
  const editIdx = document.getElementById("editReportColIdx").value;
  if (!name) { toast("กรุณากรอกชื่อคอลัมน์"); return; }
  if (data.reportCols.some((c, i) => c === name && String(i) !== editIdx)) { toast("มีคอลัมน์นี้อยู่แล้ว"); return; }
  if (editIdx !== "") {
    const idx = parseInt(editIdx, 10);
    const old = data.reportCols[idx];
    data.reportCols[idx] = name;
    // เปลี่ยนชื่อ → อัปเดตการผูกในสินค้า + บิลเก่าที่อ้างชื่อเดิม ให้ยังตรงกัน
    data.products.forEach(p => { if (p.reportCol === old) p.reportCol = name; });
    data.sales.forEach(s => s.items.forEach(it => { if (it.reportCol === old) it.reportCol = name; }));
  } else {
    data.reportCols.push(name);
  }
  save();
  resetReportColForm();
  renderReportColList();
  renderReportColSelect();
  toast("บันทึกคอลัมน์แล้ว");
}
function editReportCol(idx) {
  const c = data.reportCols[idx];
  if (c == null) return;
  document.getElementById("editReportColIdx").value = idx;
  document.getElementById("reportColName").value = c;
  document.getElementById("reportColFormTitle").textContent = "แก้ไขคอลัมน์";
  document.getElementById("cancelReportColBtn").classList.remove("hidden");
}
function resetReportColForm() {
  document.getElementById("editReportColIdx").value = "";
  document.getElementById("reportColName").value = "";
  document.getElementById("reportColFormTitle").textContent = "เพิ่มคอลัมน์";
  document.getElementById("cancelReportColBtn").classList.add("hidden");
}
function deleteReportCol(idx) {
  const c = data.reportCols[idx];
  if (c == null) return;
  if (data.reportCols.length <= 1) { toast("ต้องมีคอลัมน์อย่างน้อย 1 คอลัมน์"); return; }
  if (!confirm(`ลบคอลัมน์ "${c}"?\nสินค้าที่ผูกกับคอลัมน์นี้จะกลายเป็น "ไม่ลงรายงาน"`)) return;
  data.reportCols.splice(idx, 1);
  data.products.forEach(p => { if (p.reportCol === c) p.reportCol = ""; }); // ปลดการผูกในสินค้า
  save();
  resetReportColForm();
  renderReportColList();
  renderReportColSelect();
}

// ---------- History & stats ----------
let histScope = "day"; // day | month | all
function setHistScope(scope) {
  histScope = scope;
  document.querySelectorAll("#scopeBtns button").forEach(b => b.classList.toggle("active", b.dataset.scope === scope));
  document.getElementById("histDate").classList.toggle("hidden", scope !== "day");
  document.getElementById("histMonth").classList.toggle("hidden", scope !== "month");
  renderHistory();
}
// บิลที่อยู่ในช่วงที่เลือก (วัน/เดือน/ทั้งหมด)
function filteredSales() {
  if (histScope === "day") {
    const d = document.getElementById("histDate").value;
    return d ? data.sales.filter(s => saleDateKey(s.datetime) === d) : [];
  }
  if (histScope === "month") {
    const m = document.getElementById("histMonth").value;
    return m ? data.sales.filter(s => saleMonthKey(s.datetime) === m) : [];
  }
  return data.sales.slice();
}
function histScopeText() {
  if (histScope === "day") { const d = document.getElementById("histDate").value; if (!d) return ""; const [y, m, dd] = d.split("-"); return `วันที่ ${dd}/${m}/${y}`; }
  if (histScope === "month") { const mo = document.getElementById("histMonth").value; if (!mo) return ""; const [y, m] = mo.split("-"); return `เดือน ${m}/${y}`; }
  return "ทั้งหมด";
}
function renderHistory() {
  // ตั้งค่าเริ่มต้นตัวเลือกวันที่/เดือน = วันนี้/เดือนนี้ (ไม่ทับค่าที่ผู้ใช้เลือกไว้)
  const dateEl = document.getElementById("histDate");
  const monthEl = document.getElementById("histMonth");
  if (dateEl && !dateEl.value) dateEl.value = saleDateKey(new Date().toISOString());
  if (monthEl && !monthEl.value) monthEl.value = saleMonthKey(new Date().toISOString());
  document.getElementById("histScopeLabel").textContent = "กำลังดู: " + histScopeText();

  const sales = filteredSales();
  const bills = sales.length;
  const revenue = sales.reduce((s, x) => s + x.total, 0);
  const itemsSold = sales.reduce((s, x) => s + x.items.reduce((a, i) => a + i.qty, 0), 0);
  document.getElementById("statBills").textContent = bills;
  document.getElementById("statRevenue").textContent = "฿" + revenue.toFixed(2);
  document.getElementById("statItems").textContent = itemsSold;
  const vatTotal = sales.reduce((s, x) => s + (x.vat || 0), 0);
  document.getElementById("statVat").textContent = "฿" + vatTotal.toFixed(2);

  const byMethod = {};
  sales.forEach(s => {
    const key = s.payMethodLabel || "-";
    byMethod[key] = (byMethod[key] || 0) + s.total;
  });
  const byMethodEl = document.getElementById("statByMethod");
  byMethodEl.innerHTML = Object.keys(byMethod).length
    ? Object.entries(byMethod).map(([k, v]) => `${escapeHtml(k)}: ฿${v.toFixed(2)}`).join("<br>")
    : "-";

  const box = document.getElementById("historyList");
  if (bills === 0) { box.innerHTML = '<p class="empty">ไม่มีบิลในช่วงที่เลือก</p>'; return; }
  box.innerHTML = [...sales].reverse().map(s => `
    <details class="receipt" style="border-bottom:1px solid var(--line);padding:10px 0;">
      <summary>
        <span>${fmtDate(s.datetime)} — <span style="color:var(--primary)">฿${s.total.toFixed(2)}</span> · 👤 ${escapeHtml(s.customer || DEFAULT_CUSTOMER)} · ${payBadge(s)} (${s.items.length} รายการ)</span>
        <span class="bill-actions">
          <button class="btn gray del-sale" onclick="event.stopPropagation(); event.preventDefault(); showReceipt('${s.id}')">🧾 ใบเสร็จ</button>
          <button class="btn gray del-sale" onclick="event.stopPropagation(); event.preventDefault(); editSale('${s.id}')">✏️ แก้ไข</button>
          <button class="btn red del-sale" onclick="event.stopPropagation(); event.preventDefault(); deleteSale('${s.id}')">🗑 ลบ</button>
        </span>
      </summary>
      <table style="margin-top:8px;">
        <tr><th>สินค้า</th><th class="num">ราคา</th><th class="num">จำนวน</th><th class="num">รวม</th></tr>
        ${s.items.map(i => `<tr><td>${escapeHtml(i.name)}${vatBadge(i.vat)}${i.disc ? `<br><small style="color:var(--green)">ลด ${discLabel(i.disc)} = -฿${lineDiscountAmt(i).toFixed(2)}</small>` : ""}</td><td class="num">฿${i.price.toFixed(2)}</td><td class="num">${i.qty}</td><td class="num">฿${lineCharge(i).toFixed(2)}</td></tr>`).join("")}
      </table>
      ${s.discount ? `<div style="margin-top:8px;font-size:14px;color:var(--muted)">ราคาสินค้า ฿${(s.subtotal||s.total).toFixed(2)} · ส่วนลดรวม -฿${s.discount.toFixed(2)}</div>` : ""}
      ${s.nonVat ? `<div style="margin-top:8px;font-size:14px;color:var(--red);font-weight:600">🚫 ไม่คิด VAT (non-VAT)</div>` : s.vat ? `<div style="margin-top:8px;font-size:14px;color:var(--muted)">รวม VAT 7% ในยอด ฿${s.vat.toFixed(2)}</div>` : ""}
      <div style="margin-top:8px;font-size:14px;color:var(--muted)">
        ${[s.playTime ? "เวลา " + escapeHtml(s.playTime) : "", s.program ? escapeHtml(s.program) : "", s.noOfPax ? s.noOfPax + " คน" : "", s.source ? escapeHtml(s.source) : "", s.saler ? "พนักงาน " + escapeHtml(s.saler) : "", s.remark ? "หมายเหตุ: " + escapeHtml(s.remark) : ""].filter(Boolean).join(" · ")}
      </div>
      <div style="margin-top:8px;font-size:14px;color:var(--muted)">
        วิธีชำระ: ${escapeHtml(s.payMethodLabel || "-")}
        ${((s.payCash || s.payMethod === "cash") && s.received != null) ? ` · รับเงิน ฿${s.received.toFixed(2)} · เงินทอน ฿${(s.change||0).toFixed(2)}` : ""}
      </div>
    </details>`).join("");
}
function payBadge(s) {
  const icon = s.payMethodIcon || { cash: "💵", promptpay: "📱", card: "💳" }[s.payMethod] || "";
  return `${icon ? icon + " " : ""}${escapeHtml(s.payMethodLabel || "-")}`;
}
function deleteSale(id) {
  const s = data.sales.find(x => x.id === id);
  if (!s) return;
  if (!confirm(`ลบบิลนี้?\n${fmtDate(s.datetime)} · ${s.customer || DEFAULT_CUSTOMER} · ฿${s.total.toFixed(2)}\n(ลบแล้วกู้คืนไม่ได้)`)) return;
  data.sales = data.sales.filter(x => x.id !== id);
  save();
  renderHistory();
  renderTodaySummary();
  toast("ลบบิลเรียบร้อย");
}
function clearHistory() {
  if (!confirm("ล้างประวัติการขายทั้งหมด? (ลบไม่ได้กู้คืน)")) return;
  data.sales = [];
  save();
  renderHistory();
  renderTodaySummary();
}

// ---------- Receipt view (ดูใบเสร็จ ไม่พิมพ์) ----------
const SHOP_NAME = "Hanuman Luge"; // ชื่อร้านบนหัวใบเสร็จ (แก้ได้ที่นี่)
function showReceipt(id) {
  const s = data.sales.find(x => x.id === id);
  if (!s) return;
  const rows = s.items.map(i => `
    <div class="rc-item">
      <div class="rc-item-name">${escapeHtml(i.name)}${i.disc ? `<br><span class="rc-disc">ลด ${discLabel(i.disc)} -฿${lineDiscountAmt(i).toFixed(2)}</span>` : ""}</div>
      <div class="rc-item-qty">×${i.qty}</div>
      <div class="rc-item-total">฿${lineCharge(i).toFixed(2)}</div>
    </div>`).join("");
  const meta = [
    s.saler ? "พนักงาน: " + escapeHtml(s.saler) : "",
    s.playTime ? "เวลา: " + escapeHtml(s.playTime) : "",
    s.noOfPax ? "จำนวนคน: " + s.noOfPax : "",
    s.program ? "โปรแกรม: " + escapeHtml(s.program) : "",
    s.remark ? "หมายเหตุ: " + escapeHtml(s.remark) : "",
  ].filter(Boolean).map(t => `<div>${t}</div>`).join("");
  const cashLine = ((s.payCash || s.payMethod === "cash") && s.received != null)
    ? `<div class="rc-line"><span>รับเงิน</span><span>฿${s.received.toFixed(2)}</span></div>
       <div class="rc-line"><span>เงินทอน</span><span>฿${(s.change || 0).toFixed(2)}</span></div>` : "";
  document.getElementById("receiptBody").innerHTML = `
    <div class="rc">
      <div class="rc-head">
        <div class="rc-shop">${escapeHtml(SHOP_NAME)}</div>
        <div class="rc-sub">${fmtDate(s.datetime)}</div>
        <div class="rc-sub">ลูกค้า: ${escapeHtml(s.customer || DEFAULT_CUSTOMER)}</div>
      </div>
      <div class="rc-items">${rows}</div>
      <div class="rc-sum">
        ${s.discount ? `<div class="rc-line"><span>ส่วนลดรวม</span><span>-฿${s.discount.toFixed(2)}</span></div>` : ""}
        ${s.nonVat ? `<div class="rc-line" style="color:var(--red)"><span>VAT</span><span>ไม่คิด (non-VAT)</span></div>` : s.vat ? `<div class="rc-line rc-muted"><span>VAT 7% (ในยอด)</span><span>฿${s.vat.toFixed(2)}</span></div>` : ""}
        <div class="rc-line rc-total"><span>รวมสุทธิ</span><span>฿${s.total.toFixed(2)}</span></div>
        <div class="rc-line"><span>ชำระโดย</span><span>${payBadge(s)}</span></div>
        ${cashLine}
      </div>
      ${meta ? `<div class="rc-meta">${meta}</div>` : ""}
      <div class="rc-foot">ขอบคุณที่ใช้บริการ 🙏</div>
    </div>`;
  document.getElementById("receiptModal").classList.remove("hidden");
}
function closeReceipt() { document.getElementById("receiptModal").classList.add("hidden"); }

// ---------- Edit bill (แก้ไขบิลย้อนหลัง — เฉพาะข้อมูลบิล) ----------
function editSale(id) {
  const s = data.sales.find(x => x.id === id);
  if (!s) return;
  document.getElementById("editSaleId").value = id;
  document.getElementById("editCustomer").value = (s.customer && s.customer !== DEFAULT_CUSTOMER) ? s.customer : "";
  const salerSel = document.getElementById("editSaler");
  salerSel.innerHTML = `<option value="">— เลือกพนักงาน —</option>` +
    data.salers.map(x => `<option value="${escapeHtml(x)}">${escapeHtml(x)}</option>`).join("") +
    ((s.saler && !data.salers.includes(s.saler)) ? `<option value="${escapeHtml(s.saler)}">${escapeHtml(s.saler)} (เดิม)</option>` : "");
  salerSel.value = s.saler || "";
  document.getElementById("editPlayTime").value = s.playTime || "";
  document.getElementById("editPax").value = s.noOfPax || "";
  document.getElementById("editProgram").value = s.program || "";
  const pmSel = document.getElementById("editPayMethod");
  const known = data.payMethods.some(m => m.id === s.payMethod);
  pmSel.innerHTML = data.payMethods.map(m => `<option value="${m.id}">${m.icon ? escapeHtml(m.icon) + " " : ""}${escapeHtml(m.name)}</option>`).join("") +
    (known ? "" : `<option value="__keep__">${escapeHtml(s.payMethodLabel || "-")} (เดิม)</option>`);
  pmSel.value = known ? s.payMethod : "__keep__";
  document.getElementById("editRemark").value = s.remark || "";
  document.getElementById("editSaleModal").classList.remove("hidden");
}
function closeEditSale() { document.getElementById("editSaleModal").classList.add("hidden"); }
function saveSaleEdit() {
  const id = document.getElementById("editSaleId").value;
  const s = data.sales.find(x => x.id === id);
  if (!s) return;
  s.customer = document.getElementById("editCustomer").value.trim() || DEFAULT_CUSTOMER;
  s.saler = document.getElementById("editSaler").value || "";
  s.playTime = document.getElementById("editPlayTime").value.trim();
  s.noOfPax = parseInt(document.getElementById("editPax").value, 10) || "";
  s.program = document.getElementById("editProgram").value;
  s.remark = document.getElementById("editRemark").value.trim();
  const pmVal = document.getElementById("editPayMethod").value;
  if (pmVal !== "__keep__") {
    const m = data.payMethods.find(x => x.id === pmVal);
    if (m) {
      s.payMethod = m.id; s.payMethodLabel = m.name; s.payMethodIcon = m.icon || ""; s.payCash = !!m.cash;
      if (!m.cash) { s.received = s.total; s.change = 0; }               // ไม่ใช่เงินสด: ไม่มีเงินทอน
      else if (s.received == null || s.received < s.total) { s.received = s.total; s.change = 0; }
    }
  }
  if (s.playTime && !data.playTimes.includes(s.playTime)) data.playTimes.push(s.playTime);
  save();
  closeEditSale();
  renderHistory();
  renderTodaySummary();
  toast("บันทึกการแก้ไขบิลแล้ว");
}

// ---------- Export: Daily Report (รูปแบบฟอร์มเฉพาะ) ----------
// ===== ปรับหัวข้อ/คอลัมน์รายงานให้ตรงกับร้านที่นี่ (ที่เดียว) =====
const REPORT_TITLE = "Hanuman Luge - Secondary Product Daily Report"; // ชื่อหัวรายงาน
const REPORT_FILE = "HanumanLuge_DailyReport";                        // ชื่อไฟล์ที่ดาวน์โหลด
// คอลัมน์คงที่ตามฟอร์ม — จับคู่กับสินค้าในระบบด้วย "ชื่อ" (ตั้งชื่อสินค้าให้ตรงเพื่อเติมอัตโนมัติ)
const RIDE_COLS = ["RIDE 1", "RIDE 2", "RIDE 3", "UNLIMITED DOUBLING"];
// คอลัมน์ Package เริ่มต้น (ใช้ seed data.reportCols ครั้งแรก) — หลังจากนั้นแก้ได้ในแท็บ "คอลัมน์รายงาน"
const DEFAULT_REPORT_COLS = ["1. Go Pro Rental", "2. Luge Photo", "3. Single Photo", "4. Photo Frame", "5.Gopro Helmet Mount", "6.Mobile Phone Helmet Mount", "7.Handlebar Phone Mount"];
// สีหัวคอลัมน์ Package (วนใช้ถ้ามีมากกว่าจำนวนสี)
const PKG_PALETTE = ["#3FAE9F", "#A9D08E", "#BFBFBF", "#B4A7D6", "#FFD966", "#ED7D31", "#9DC3E6", "#F4B183", "#C9DAF8", "#8FAADC", "#D9D2E9", "#F8CBAD"];
function drNorm(s) { return String(s).toLowerCase().replace(/[^a-z0-9ก-๙]/g, ""); }

// คีย์วันที่/เดือนตามเวลาท้องถิ่นของบิล (ตรงกับค่า input type=date / month)
function saleDateKey(iso) {
  const d = new Date(iso), p = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function saleMonthKey(iso) {
  const d = new Date(iso), p = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}`;
}
function saveReportBlob(xml, filename) {
  const blob = new Blob(["﻿", xml], { type: "application/vnd.ms-excel;charset=utf-8" });
  downloadBlob(blob, filename);
}

// รูปแบบวันที่: "YYYY-MM-DD" → หัวรายงาน "DD/MM/YYYY" และชื่อชีต "DD-MM-YYYY" (ชื่อชีตห้ามมี /)
function dmySlash(dateKey) { const [y, m, d] = dateKey.split("-"); return `${d}/${m}/${y}`; }
// ชื่อชีต = วัน-เดือน-ปี พ.ศ. 2 หลัก เช่น 17-07-69 (ตรงกับฟอร์มจริงของร้าน; หัวตารางยังเป็น ค.ศ.)
function dmyDash(dateKey) { const [y, m, d] = dateKey.split("-"); return `${d}-${m}-${String((parseInt(y, 10) + 543) % 100).padStart(2, "0")}`; }
// จัดกลุ่มบิลตามวัน (เรียงวันเก่า→ใหม่) → ชีตละวัน
function salesByDay(sales) {
  const map = new Map();
  sales.forEach(s => {
    const k = saleDateKey(s.datetime);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(s);
  });
  return [...map.keys()].sort().map(k => ({ sales: map.get(k), dateStr: dmySlash(k), sheetName: dmyDash(k) }));
}

// Export ตามช่วงที่กำลังดูอยู่ในหน้าประวัติ (วัน/เดือน/ทั้งหมด)
function exportCurrentView() {
  const sales = filteredSales();
  if (sales.length === 0) { toast("ไม่มีข้อมูลในช่วงที่เลือก"); return; }
  let sheets, fname;
  if (histScope === "day") {
    const d = document.getElementById("histDate").value;
    sheets = [{ sales, dateStr: dmySlash(d), sheetName: dmyDash(d) }];
    fname = REPORT_FILE + "_" + d.replace(/-/g, "");
  } else if (histScope === "month") {
    const mo = document.getElementById("histMonth").value;
    sheets = salesByDay(sales); // รายเดือน → แยกชีตตามวัน
    fname = REPORT_FILE + "_" + mo.replace(/-/g, "");
  } else {
    sheets = [{ sales, dateStr: "ทั้งหมด", sheetName: "ALL" }];
    fname = REPORT_FILE + "_ALL_" + fileStamp();
  }
  saveReportBlob(buildWorkbookXML(sheets), fname + ".xls");
  toast("Export แล้ว (" + sheets.length + " ชีต)");
}

// สไตล์ระดับ Workbook (ใช้ร่วมทุกชีต) — p-styles ตามจำนวนคอลัมน์ Package
function reportStyles() {
  const B = '<Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/></Borders>';
  const hStyle = (id, color) => `<Style ss:ID="${id}"><Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/><Font ss:Bold="1" ss:Size="10" ss:FontName="Tahoma"/>${B}<Interior ss:Color="${color}" ss:Pattern="Solid"/></Style>`;
  return `<Styles>
    <Style ss:ID="Default" ss:Name="Normal"><Alignment ss:Vertical="Center"/><Font ss:FontName="Tahoma" ss:Size="10"/></Style>
    <Style ss:ID="title"><Alignment ss:Horizontal="Center" ss:Vertical="Center"/><Font ss:Bold="1" ss:Size="14" ss:FontName="Tahoma"/>${B}</Style>
    <Style ss:ID="cell"><Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/><Font ss:Size="10" ss:FontName="Tahoma"/>${B}</Style>
    ${hStyle("h", "#5BC8F0")}
    ${hStyle("photo", "#EAB3AB")}
    ${hStyle("pax", "#F4B183")}
    ${hStyle("r1", "#AACF37")}${hStyle("r2", "#FFFF00")}${hStyle("r3", "#FF0000")}${hStyle("r4", "#5BC8F0")}
    ${data.reportCols.map((c, i) => hStyle("p" + i, PKG_PALETTE[i % PKG_PALETTE.length])).join("")}
    ${hStyle("sum", "#BDD7EE")}
  </Styles>`;
}

// รวมหลายชีตเป็นไฟล์เดียว — sheets = [{ sales, dateStr, sheetName }]
function buildWorkbookXML(sheets) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 ${reportStyles()}
${sheets.map(sh => reportWorksheet(sh.sales, sh.dateStr, sh.sheetName)).join("\n")}
</Workbook>`;
}

// หนึ่งชีต (หนึ่งวัน) — ชื่อชีต = sheetName
function reportWorksheet(sales, dateStr, sheetName) {
  const PKGS = data.reportCols;           // คอลัมน์ Package (ปรับได้ในตั้งค่า)
  const numPkg = PKGS.length;
  const PKG_NORM = PKGS.map(drNorm);
  const totalCols = 14 + 2 * numPkg;      // 5 คงที่ + 4 Program + 1 Pax + 2N (Package) + 4 ท้าย

  // ความกว้างคอลัมน์: 5 คงที่ + 4 Program + 1 Pax + (Pax,Price)×N + 4 ท้าย
  const widths = [28, 55, 90, 95, 110, 42, 42, 42, 70, 52, ...PKGS.flatMap(() => [40, 52]), 60, 70, 60, 110];
  const cols = widths.map(w => `<Column ss:Width="${w}"/>`).join("");

  const S = (v) => `<Cell ss:StyleID="cell"><Data ss:Type="String">${escapeXml(String(v))}</Data></Cell>`;
  const N = (v) => `<Cell ss:StyleID="cell"><Data ss:Type="Number">${v}</Data></Cell>`;
  const E = () => `<Cell ss:StyleID="cell"/>`;

  const title = `<Row ss:Height="28"><Cell ss:MergeAcross="${totalCols - 1}" ss:StyleID="title"><Data ss:Type="String">${escapeXml(REPORT_TITLE + " " + dateStr)}</Data></Cell></Row>`;

  const hr1 = `<Row ss:Height="22">
    <Cell ss:StyleID="h" ss:MergeDown="2"><Data ss:Type="String">.</Data></Cell>
    <Cell ss:StyleID="h" ss:MergeDown="2"><Data ss:Type="String">Play Time</Data></Cell>
    <Cell ss:StyleID="h" ss:MergeDown="2"><Data ss:Type="String">Source of Customer</Data></Cell>
    <Cell ss:StyleID="h" ss:MergeDown="2"><Data ss:Type="String">Customer Name</Data></Cell>
    <Cell ss:StyleID="photo" ss:MergeDown="2"><Data ss:Type="String">Photographer Staff /VDO cameraman</Data></Cell>
    <Cell ss:StyleID="h" ss:MergeAcross="3" ss:MergeDown="1"><Data ss:Type="String">Program</Data></Cell>
    <Cell ss:StyleID="pax" ss:MergeDown="2"><Data ss:Type="String">No.of Pax</Data></Cell>
    <Cell ss:StyleID="h" ss:MergeAcross="${2 * numPkg - 1}"><Data ss:Type="String">Package</Data></Cell>
    <Cell ss:StyleID="h" ss:MergeDown="2"><Data ss:Type="String">Total</Data></Cell>
    <Cell ss:StyleID="h" ss:MergeDown="2"><Data ss:Type="String">Payment</Data></Cell>
    <Cell ss:StyleID="h" ss:MergeDown="2"><Data ss:Type="String">Sale</Data></Cell>
    <Cell ss:StyleID="h" ss:MergeDown="2"><Data ss:Type="String">Remark</Data></Cell>
  </Row>`;

  const hr2 = `<Row ss:Height="30">${PKGS.map((c, i) =>
    `<Cell ${i === 0 ? 'ss:Index="11" ' : ""}ss:StyleID="p${i}" ss:MergeAcross="1"><Data ss:Type="String">${escapeXml(c)}</Data></Cell>`
  ).join("")}</Row>`;

  const hr3 = `<Row ss:Height="30">
    <Cell ss:Index="6" ss:StyleID="r1"><Data ss:Type="String">RIDE 1</Data></Cell>
    <Cell ss:StyleID="r2"><Data ss:Type="String">RIDE 2</Data></Cell>
    <Cell ss:StyleID="r3"><Data ss:Type="String">RIDE 3</Data></Cell>
    <Cell ss:StyleID="r4"><Data ss:Type="String">UNLIMITED DOUBLING</Data></Cell>
    ${PKGS.map((c, i) =>
    `<Cell ${i === 0 ? 'ss:Index="11" ' : ""}ss:StyleID="p${i}"><Data ss:Type="String">Pax</Data></Cell><Cell ss:StyleID="p${i}"><Data ss:Type="String">Price</Data></Cell>`
  ).join("")}
  </Row>`;

  let n = 0;
  const tPax = new Array(numPkg).fill(0), tPrice = new Array(numPkg).fill(0);
  let tNoOfPax = 0, grandTotal = 0;
  const dataRows = sales.map(s => {
    n++;
    const pax = new Array(numPkg).fill(0), price = new Array(numPkg).fill(0), others = [];
    s.items.forEach(it => {
      // ลงคอลัมน์ตาม reportCol ที่ผูกไว้ (ถ้าไม่มี ลองเทียบชื่อกับคอลัมน์)
      let pi = it.reportCol ? PKGS.indexOf(it.reportCol) : -1;
      if (pi < 0) { const nm = drNorm(it.name); pi = PKG_NORM.findIndex(x => x === nm); }
      if (pi >= 0) {
        // แพ็กที่ขายตามจำนวนคน (single) → นับเป็นจำนวนคนจริงของบิล (No.of Pax); สินค้าอื่น → นับตาม qty
        const cnt = it.single ? (parseInt(s.noOfPax, 10) || it.paxFrom || it.qty) : it.qty;
        pax[pi] += cnt; price[pi] += lineCharge(it);
      } else others.push(it.name + "×" + it.qty);
    });
    const rIdx = RIDE_COLS.indexOf(s.program || ""); // Program: เลือก 1 ไรด์ → ติ๊ก ✓
    // แสดงส่วนลดที่เลือกจริง (ไม่เฉลี่ยทั้งบิล) — เช่น DISCOUNT 20% หรือ DISCOUNT ฿50
    // นับส่วนลดตามชื่อ — ชื่อซ้ำยุบรวมแล้วต่อท้ายจำนวน เช่น "ลด 10% ×3"
    const discCount = {};
    s.items.forEach(i => { if (i.disc) discCount[i.disc.name] = (discCount[i.disc.name] || 0) + 1; });
    const discTokens = Object.entries(discCount).map(([name, cnt]) => cnt > 1 ? `${name} ×${cnt}` : name);
    // remark ต่อกันด้วย " + " : ชื่อส่วนลด + non-vat + หมายเหตุที่พิมพ์ + สินค้าที่ไม่เข้าคอลัมน์
    const remark = [
      ...discTokens,
      s.nonVat ? "NON-VAT" : "",
      s.remark || "",
      others.join(", "),
    ].filter(Boolean).join(" + ");
    // สะสมยอดรวมท้ายตาราง (Program ไม่สรุป)
    tNoOfPax += parseInt(s.noOfPax, 10) || 0;
    for (let i = 0; i < numPkg; i++) { tPax[i] += pax[i]; tPrice[i] += price[i]; }
    grandTotal += s.total;
    const c = [];
    c.push(N(n), S(s.playTime || ""), S(s.source || ""), S(s.customer || DEFAULT_CUSTOMER), E());
    for (let i = 0; i < 4; i++) c.push(rIdx === i ? S("✓") : E());
    c.push(s.noOfPax ? N(s.noOfPax) : E()); // No.of Pax
    for (let i = 0; i < numPkg; i++) { c.push(pax[i] ? N(pax[i]) : E()); c.push(price[i] ? N(Math.round(price[i])) : E()); }
    c.push(N(Math.round(s.total)), S(s.payMethodLabel || ""), s.saler ? S(s.saler) : E(), remark ? S(remark) : E());
    return `<Row ss:Height="26">${c.join("")}</Row>`;
  }).join("");

  // แถวสรุปยอดท้ายตาราง — ใส่สีตามหัวคอลัมน์, Program เว้นว่าง (ไม่สรุป)
  const sCell = (sid, v) => `<Cell ss:StyleID="${sid}">${(v === "" || v == null) ? "" : `<Data ss:Type="Number">${v}</Data>`}</Cell>`;
  const sc = [sCell("sum", ""), sCell("sum", ""), sCell("sum", ""), sCell("sum", ""), sCell("photo", "")];
  sc.push(sCell("r1", ""), sCell("r2", ""), sCell("r3", ""), sCell("r4", "")); // Program: สี แต่ไม่สรุปตัวเลข
  sc.push(sCell("pax", tNoOfPax || ""));
  for (let i = 0; i < numPkg; i++) { sc.push(sCell("p" + i, tPax[i] || "")); sc.push(sCell("p" + i, tPrice[i] ? Math.round(tPrice[i]) : "")); }
  sc.push(`<Cell ss:StyleID="sum" ss:MergeAcross="3"><Data ss:Type="Number">${Math.round(grandTotal)}</Data></Cell>`);
  const summaryRow = `<Row ss:Height="24">${sc.join("")}</Row>`;

  return ` <Worksheet ss:Name="${escapeXml(sheetName)}">
  <Table>${cols}${title}${hr1}${hr2}${hr3}${dataRows}${summaryRow}</Table>
 </Worksheet>`;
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
function renderAll() { renderReportColSelect(); renderProductGrid(); renderCart(); renderTodaySummary(); renderProductList(); renderDiscountList(); renderSalerList(); renderPayMethodList(); renderReportColList(); renderHistory(); }

// ---------- Init ----------
load();
renderAll();

// ---------- PWA: service worker (ติดตั้งเป็นแอป + ใช้งานออฟไลน์) ----------
// ทำงานเฉพาะตอนเปิดผ่าน http/https (เปิดไฟล์ตรง ๆ file:// จะข้ามไป ไม่ error)
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch(e => console.warn("SW register failed", e));
  });
}