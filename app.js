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
  // ระบบเริ่มแบบ "กลางๆ" ว่าง ๆ ไม่เอียงไปร้านใด — ตั้งเองใน ⚙️ ตั้งค่า หรือ "นำเข้าไฟล์ตั้งค่าร้าน" (เช่น luge-setup.json)
  // (window.POS_SEED เป็น hook ทางเลือก ถ้าอยากให้ auto-seed ก็ใส่ <script> ที่ตั้งค่านี้ก่อน app.js)
  const SEED = (typeof window !== "undefined" && window.POS_SEED) || {};
  const ss = SEED.settings || {};
  if (!data.products) data.products = [];
  if (!data.sales) data.sales = [];
  if (!data.salers) data.salers = [];
  if (!data.rides) data.rides = (SEED.rides && SEED.rides.length ? SEED.rides : ["1"]).slice();
  if (!data.fields) data.fields = defaultFields();
  // เปลี่ยนฟิลด์ระบบ Remark → Discount (สรุปส่วนลดอัตโนมัติ, ไม่ใช่ช่องกรอก)
  const _rf = data.fields.find(f => f.sys === "remark");
  if (_rf) { _rf.sys = "discount"; _rf.inPos = false; _rf.type = "text"; if (["Remark", "หมายเหตุ", "remark"].includes(_rf.label)) _rf.label = "Discount"; }
  ensureSysFields(); // กันฟิลด์ระบบหายในข้อมูลเก่า/นำเข้า
  // รวมฟิลด์ Payment ที่ซ้ำ/legacy (sys:"payment" จากเวอร์ชันเก่า) ให้เหลือตัวเดียว (role payment, select)
  const payAll = data.fields.filter(f => f.sys === "payment" || f.role === "payment");
  if (payAll.length) {
    const keep = payAll.find(f => f.role === "payment" && f.options && f.options.length)
      || payAll.find(f => f.role === "payment") || payAll[0];
    keep.sys = null; keep.role = "payment"; if (keep.type !== "select") keep.type = "select";
    data.fields = data.fields.filter(f => f === keep || (f.sys !== "payment" && f.role !== "payment"));
  }
  // เติมฟิลด์ Payment ครั้งเดียวให้ข้อมูลเก่าที่ไม่มีเลย (ลบภายหลังได้ ไม่กลับมา)
  if (!data._payMigrated) {
    data._payMigrated = true;
    if (!data.fields.some(f => f.role === "payment")) {
      const nf = { id: uid(), label: "Payment", type: "select", options: [], multi: false, role: "payment", sys: null, inPos: true, inExcel: true, color: "5BC8F0", sum: false };
      const ri = data.fields.findIndex(f => f.sys === "remark" || f.sys === "discount");
      if (ri < 0) data.fields.push(nf); else data.fields.splice(ri, 0, nf);
    }
  }
  // ไรด์ = "ตัวเลือก" ของฟิลด์ Program / พนักงาน = "ตัวเลือก" ของฟิลด์ Sale — รวมมาไว้ที่ฟิลด์ (ย้ายครั้งเดียว)
  const progF = data.fields.find(f => f.role === "program");
  if (progF && (!progF.options || !progF.options.length) && data.rides && data.rides.length) progF.options = data.rides.slice();
  const salerF = data.fields.find(f => f.role === "saler");
  if (salerF && (!salerF.options || !salerF.options.length) && data.salers && data.salers.length) salerF.options = data.salers.slice();
  // วิธีชำระเงิน = ตัวเลือกของฟิลด์ Payment — ย้ายจาก data.payMethods ครั้งเดียว
  const payF2 = data.fields.find(f => f.role === "payment");
  if (payF2 && (!payF2.options || !payF2.options.length)) {
    payF2.type = "select";
    payF2.options = (data.payMethods && data.payMethods.length) ? [...new Set(data.payMethods.map(m => m.name))] : ["CASH"];
  }
  if (!data.settings) data.settings = {};
  if (data.settings.shopName == null) data.settings.shopName = ss.shopName || "";
  if (data.settings.reportTitle == null) data.settings.reportTitle = ss.reportTitle || "";
  if (data.settings.reportFile == null) data.settings.reportFile = ss.reportFile || "POS_DailyReport";
  if (data.settings.source == null) data.settings.source = ss.source || "";
  if (!data.payMethods) data.payMethods = (SEED.payMethods && SEED.payMethods.length ? SEED.payMethods : [{ name: "CASH", icon: "💵", cash: true }])
    .map(m => ({ id: uid(), name: m.name, icon: m.icon || "", cash: !!m.cash }));
  if (!data.playTimes) data.playTimes = (SEED.playTimes && SEED.playTimes.length ? SEED.playTimes : ["10:00"]).slice();
  if (!data.discounts) data.discounts = (SEED.discounts || []).map(d => ({ id: uid(), name: d.name, kind: d.kind || d.type || "percent", value: d.value || 0 }));
  data.discounts.forEach(d => { if (!d.kind) { d.kind = d.type || "percent"; delete d.type; } }); // migrate type→kind
  if (data.products.length === 0 && Array.isArray(SEED.products) && SEED.products.length) {
    // สินค้าตั้งต้นจาก seed (ราคา 0 ให้ตั้งเอง) — พร้อมลงรายงานทันที
    data.products = SEED.products.map(p => ({
      id: uid(), name: p.name, price: Number(p.price) || 0, vat: p.vat !== false,
      reportCol: p.reportCol || "", single: !!p.single, paxFrom: p.paxFrom || null,
    }));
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
applyTheme(localStorage.getItem(THEME_KEY) || "dark");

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
  ["products", "discounts", "fields"].forEach(n =>
    document.getElementById("tab-" + n).classList.toggle("hidden", n !== name));
  if (name === "products") renderProductList();
  if (name === "discounts") renderDiscountList();
  if (name === "fields") { renderFieldList(); renderShopSettings(); }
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
  const todaySales = data.sales.filter(s => !s.voided && saleDateKey(s.datetime) === today);
  const total = todaySales.reduce((s, x) => s + x.total, 0);
  el.textContent = todaySales.length
    ? `วันนี้ ${todaySales.length} บิล · ฿${total.toFixed(2)}`
    : "วันนี้ยังไม่มีการขาย";
}

function addToCart(id) {
  const p = data.products.find(x => x.id === id);
  if (!p) return;
  const base = { id: uid(), productId: p.id, name: p.name, price: Number(p.price) || 0, qty: 1, vat: !!p.vat, nonVat: billNonVat, reportCol: packKey(p), single: !!p.single, paxFrom: p.paxFrom || null, discIds: [], manual: null };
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
function clearCart() {
  cart = []; billNonVat = false;
  billDisc = { type: "baht", value: 0 }; // รีเซ็ตส่วนลดทั้งบิล
  const bv = document.getElementById("billDiscValue"); if (bv) bv.value = "";
  const bb = document.getElementById("bdBaht"); if (bb) bb.classList.add("on");
  const bp = document.getElementById("bdPct"); if (bp) bp.classList.remove("on");
  renderCart();
}
// สลับ "ทั้งบิลไม่คิด VAT" (non-VAT) — ปรับทุกรายการในตะกร้าพร้อมกัน
function toggleBillNonVat() {
  billNonVat = !billNonVat;
  cart.forEach(c => c.nonVat = billNonVat);
  renderCart();
}
// ---- ส่วนลดรายรายการ = popup (กดง่าย) ----
let discModalCartId = null;
function openLineDiscModal(cartId) {
  const c = cart.find(x => x.id === cartId);
  if (!c) return;
  discModalCartId = cartId;
  renderLineDiscModal();
  document.getElementById("lineDiscModal").classList.remove("hidden");
}
function closeLineDiscModal() {
  discModalCartId = null;
  document.getElementById("lineDiscModal").classList.add("hidden");
  renderCart();
}
function renderLineDiscModal() {
  const c = cart.find(x => x.id === discModalCartId);
  if (!c) return;
  document.getElementById("ldTitle").textContent = "ส่วนลด: " + c.name;
  const chips = data.discounts.length
    ? `<div class="line-disc-chips">` + data.discounts.map(d => {
        const on = (c.discIds || []).includes(d.id);
        return `<button type="button" class="disc-chip${on ? " on" : ""}" onclick="toggleLineDisc('${c.id}','${d.id}')">${escapeHtml(d.name)} <span>${discLabel(d)}</span></button>`;
      }).join("") + `</div>`
    : `<div class="line-disc-empty">ยังไม่มีส่วนลดสำเร็จรูป — สร้างที่ ⚙️ ตั้งค่า → 🏷️ ส่วนลด</div>`;
  const isPct = c.manual && c.manual.type === "percent";
  const manual = `<div class="line-manual">
    <span>กรอกเอง</span>
    <input type="number" min="0" step="1" inputmode="numeric" value="${c.manual && c.manual.value ? c.manual.value : ""}" placeholder="0" oninput="onLineManualInput('${c.id}', this.value)">
    <span class="bd-unit sm">
      <button type="button" class="${isPct ? "" : "on"}" onclick="setLineManualType('${c.id}','baht')">฿</button>
      <button type="button" class="${isPct ? "on" : ""}" onclick="setLineManualType('${c.id}','percent')">%</button>
    </span></div>`;
  document.getElementById("lineDiscBody").innerHTML =
    `<div class="ld-price">ราคา ฿${c.price.toFixed(2)} × ${c.qty}</div>${chips}${manual}<div class="line-disc-sum" id="dm_sum">${lineDiscSummary(c)}</div>`;
}
// เลือกส่วนลดสำเร็จรูปหลายอันต่อรายการ (แตะสลับเปิด/ปิด)
function toggleLineDisc(cartId, discId) {
  const c = cart.find(x => x.id === cartId);
  if (!c) return;
  if (!Array.isArray(c.discIds)) c.discIds = [];
  const idx = c.discIds.indexOf(discId);
  if (idx >= 0) c.discIds.splice(idx, 1); else c.discIds.push(discId);
  if (discModalCartId) { renderLineDiscModal(); updateCartSummary(); } else renderCart();
}
// ส่วนลด "กรอกเอง" ต่อรายการ
function setLineManualType(cartId, t) {
  const c = cart.find(x => x.id === cartId);
  if (!c) return;
  const type = t === "percent" ? "percent" : "baht";
  if (c.manual) c.manual.type = type; else c.manual = { type, value: 0 };
  if (discModalCartId) { renderLineDiscModal(); updateCartSummary(); } else renderCart();
}
function onLineManualInput(cartId, val) {
  const c = cart.find(x => x.id === cartId);
  if (!c) return;
  const v = Math.max(0, parseFloat(val) || 0);
  c.manual = v > 0 ? { type: (c.manual && c.manual.type) || "baht", value: v }
    : (c.manual ? { type: c.manual.type, value: 0 } : null);
  // อัปเดตเฉพาะสรุป+ยอด ไม่ rebuild (กันช่องกรอกหลุดโฟกัส)
  const sm = document.getElementById("dm_sum"); if (sm) sm.innerHTML = lineDiscSummary(c);
  updateCartSummary();
}
// รายการส่วนลดที่ใช้กับรายการนี้ — รองรับตะกร้า (อ้าง id + กรอกเอง), บิลที่บันทึกแล้ว (snapshot), และของเก่า (disc เดี่ยว)
function itemDiscs(i) {
  if (Array.isArray(i.discs)) return i.discs;
  const out = [];
  (i.discIds || []).forEach(id => {
    const d = data.discounts.find(x => x.id === id);
    if (d) out.push({ name: d.name, kind: d.kind || d.type, value: d.value });
  });
  if (i.manual && i.manual.value > 0) out.push({ name: "กรอกเอง", kind: i.manual.type, value: i.manual.value });
  if (i.disc) out.push({ name: i.disc.name, kind: i.disc.type, value: i.disc.value }); // back-compat บิลเก่า
  return out;
}
function itemNoVat(i) { return itemDiscs(i).some(d => (d.kind || d.type) === "novat"); }

// สรุปส่วนลดแบบข้อความล้วน (สำหรับหัวแผงตอนยุบ)
function lineDiscPlain(c) {
  const amt = lineDiscountAmt(c), nov = itemNoVat(c);
  const p = [];
  if (amt > 0) p.push(`ลด -฿${amt.toFixed(2)}`);
  if (nov) p.push("ไม่คิด VAT");
  return p.join(" · ");
}
// ปุ่มเปิด popup ส่วนลดต่อรายการ (โชว์สรุปถ้ามีส่วนลดแล้ว)
function lineDiscButton(c) {
  const plain = lineDiscPlain(c);
  return `<button type="button" class="line-disc-btn${plain ? " has" : ""}" onclick="openLineDiscModal('${c.id}')">${plain ? "🏷️ " + plain : "＋ ส่วนลด"}</button>`;
}
function renderCart() {
  const box = document.getElementById("cartItems");
  if (cart.length === 0) {
    box.innerHTML = '<p class="empty">ยังไม่มีสินค้าในตะกร้า</p>';
  } else {
    box.innerHTML = cart.map(c => `
      <div class="cart-row">
        <div class="cart-line">
          <div class="ci-name">${escapeHtml(c.name)}${vatBadge(c.vat)}<br><small class="ci-price">฿${c.price.toFixed(2)}</small></div>
          ${c.single
            ? `<div class="qty-ctrl"><span>×1</span></div>`
            : `<div class="qty-ctrl"><button onclick="changeQty('${c.id}',-1)">−</button><span>${c.qty}</span><button onclick="changeQty('${c.id}',1)">+</button></div>`}
          <div class="line-total" id="lt_${c.id}">฿${lineCharge(c).toFixed(2)}</div>
          <button class="del" onclick="removeFromCart('${c.id}')" title="ลบรายการ">✕</button>
        </div>
        <div class="line-disc-head">${lineDiscButton(c)}</div>
      </div>`).join("");
  }
  updateCartSummary();
}
// สรุปยอดตะกร้า (แยกจากการวาดลิสต์ เพื่ออัปเดตยอดโดยไม่ rebuild ทั้งลิสต์)
function updateCartSummary() {
  const disc = sumDiscount(cart);            // ลดรายชิ้น
  const billD = billDiscountAmt();           // ลดทั้งบิล
  const total = rawPayable();                // หลังหักลดทั้งบิล (ก่อนปัดเศษ)
  const vat = billVat(cart) * billDiscRatio();
  const preVat = total - vat;
  const row = (label, val, cls = "") => `<div class="sum-row ${cls}"><span>${label}</span><span>${val}</span></div>`;
  let sum = "";
  if (cart.length) {
    if (disc > 0) sum += row("ลดรายชิ้น", "-฿" + disc.toFixed(2), "disc");
    if (billD > 0) sum += row("ลดทั้งบิล", "-฿" + billD.toFixed(2), "disc");
    sum += row("ยอดรวม (ก่อน VAT)", "฿" + preVat.toFixed(2));
    sum += billNonVat
      ? row("VAT 7%", "🚫 ไม่คิด (non-VAT)", "nonvat")
      : row("VAT 7%", "฿" + vat.toFixed(2));
  }
  document.getElementById("cartSummary").innerHTML = sum;
  document.getElementById("cartTotal").textContent = "฿" + total.toFixed(2);
  const nvBtn = document.getElementById("nonVatBtn");
  if (nvBtn) {
    nvBtn.textContent = billNonVat ? "🚫 ทั้งบิลไม่คิด VAT (แตะเพื่อคิดปกติ)" : "🧾 คิด VAT ปกติ (แตะเพื่อไม่คิด VAT)";
    nvBtn.classList.toggle("active", billNonVat);
  }
}
function cartTotal() { return sumCharge(cart); }

// ---------- Checkout / Payment ----------
const DEFAULT_CUSTOMER = "ลูกค้าทั่วไป";
let payMethodName = ""; // ชื่อวิธีชำระที่เลือกอยู่ในป๊อปอัป
let billDisc = { type: "baht", value: 0 }; // ส่วนลดทั้งบิล (ตั้งในหน้าตะกร้า หักจากยอดรวมก่อนปัดเศษ)
// วิธีชำระเงิน = ตัวเลือกของฟิลด์ Payment (แก้ที่แท็บฟิลด์) — ชื่อที่มีคำว่า cash/เงินสด = โหมดเงินสด (คิดเงินทอน)
function getPayMethods() { const f = data.fields.find(x => x.role === "payment"); const o = (f && Array.isArray(f.options)) ? f.options : []; return o.length ? o : (data.payMethods ? data.payMethods.map(m => m.name) : ["CASH"]); }
function isCashName(n) { return /cash|เงินสด/i.test(n || ""); }
function isCashMethod() { return isCashName(payMethodName); }

function checkout() {
  if (cart.length === 0) { toast("ตะกร้าว่างเปล่า"); return; }
  openPayModal();
}

// รายการสินค้าของบิลที่กำลังชำระ (พร้อมส่วนลดรายรายการ)
function currentPayItems() {
  return cart.map(c => ({ name: c.name, price: c.price, qty: c.qty, vat: !!c.vat, nonVat: !!c.nonVat, single: !!c.single, paxFrom: c.paxFrom || null, discs: itemDiscs(c).map(d => ({ name: d.name, kind: d.kind || d.type, value: d.value })), reportCol: c.reportCol || "" }));
}

// ---- คิดเงินต่อรายการ: หักส่วนลด (รวมหลายอัน) ก่อน แล้วค่อยคิด VAT (VAT ต่อสินค้า) ----
// รวมส่วนลดเงินทุกอัน (percent/baht + กรอกเอง) — คิดจากฐานเดิม, รวมแล้วไม่เกินฐาน (novat ไม่ใช่ส่วนลดเงิน)
function lineDiscountAmt(i) {
  const base = i.price * i.qty;
  let sum = 0;
  itemDiscs(i).forEach(d => {
    const k = d.kind || d.type;
    if (k === "percent") sum += base * d.value / 100;
    else if (k === "baht") sum += d.value;
  });
  return Math.max(0, Math.min(sum, base));
}
// รายการนี้ไม่คิด VAT เมื่อ: ทั้งบิลไม่คิด (billNonVat snapshot) หรือมีส่วนลดชนิด "ไม่คิด VAT"
function lineNonVat(i) { return !!i.nonVat || itemNoVat(i); }
function lineNetTag(i) { return i.price * i.qty - lineDiscountAmt(i); }
// i.vat = true  → ราคารวม VAT แล้ว → คิด = ฐานหลังลด, VAT = ฐาน×7/107
// i.vat = false → ราคายังไม่รวม VAT → คิด = ฐานหลังลด×1.07, VAT = ฐาน×7%
// ไม่คิด VAT → ถอด/ไม่บวก 7% (ลูกค้าจ่ายราคาก่อน VAT), VAT = 0
function lineCharge(i) {
  const n = lineNetTag(i);
  if (lineNonVat(i)) return i.vat ? n / 1.07 : n;
  return i.vat ? n : n * 1.07;
}
function lineVat(i) {
  if (lineNonVat(i)) return 0;
  const n = lineNetTag(i);
  return i.vat ? n * 7 / 107 : n * 0.07;
}
function sumCharge(items)  { return items.reduce((s, i) => s + lineCharge(i), 0); }
function sumTag(items)     { return items.reduce((s, i) => s + i.price * i.qty, 0); }
function sumDiscount(items){ return items.reduce((s, i) => s + lineDiscountAmt(i), 0); }
function sumAddedVat(items){ return items.reduce((s, i) => s + ((i.vat || lineNonVat(i)) ? 0 : lineNetTag(i) * 0.07), 0); }
function billVat(items)    { return items.reduce((s, i) => s + lineVat(i), 0); }
function vatBadge(vat) {
  return vat
    ? '<span class="vat-badge" title="ราคานี้รวม VAT 7% แล้ว (คิดตามราคา)">รวม VAT</span>'
    : '<span class="vat-badge add" title="ราคายังไม่รวม VAT จะบวก 7% ตอนคิดเงิน">+VAT</span>';
}
function discLabel(d) { const k = d.kind || d.type; return k === "novat" ? "ไม่คิด VAT" : (k === "percent" ? d.value + "%" : "฿" + d.value); }
// สรุปในตะกร้าต่อรายการ: "ลด -฿X · ไม่คิด VAT"
function lineDiscSummary(c) {
  const amt = lineDiscountAmt(c), nov = itemNoVat(c);
  if (amt <= 0 && !nov) return "";
  const parts = [];
  if (amt > 0) parts.push(`ลด -฿${amt.toFixed(2)}`);
  if (nov) parts.push("ไม่คิด VAT");
  return `<small style="color:var(--green)">${parts.join(" · ")}</small>`;
}
// ข้อความส่วนลดสำหรับใบเสร็จ/ประวัติ: "ชื่อ (10%) · ไม่คิด VAT = -฿X"
function itemDiscText(i) {
  const dl = itemDiscs(i);
  if (!dl.length) return "";
  const names = dl.map(d => (d.kind || d.type) === "novat" ? "ไม่คิด VAT" : `${d.name} (${discLabel(d)})`);
  const amt = lineDiscountAmt(i);
  return names.join(" · ") + (amt > 0 ? ` = -฿${amt.toFixed(2)}` : "");
}
// สรุปส่วนลดทั้งบิลแบบละเอียด (สำหรับคอลัมน์ Discount ในรายงาน)
// รายการไหนลดอะไรเท่าไหร่ + ลดทั้งบิล + รวมทั้งหมด
function saleDiscountText(s) {
  const parts = [];
  (s.items || []).forEach(i => {
    const dl = itemDiscs(i);
    if (!dl.length) return;
    const names = dl.map(d => (d.kind || d.type) === "novat" ? "ไม่คิด VAT" : `${d.name} ${discLabel(d)}`);
    const amt = lineDiscountAmt(i);
    parts.push(`${i.name}: ${names.join(", ")}${amt > 0 ? ` (-฿${Math.round(amt)})` : ""}`);
  });
  if (s.billDiscount) parts.push(`ลดทั้งบิล${s.billDiscLabel ? " " + s.billDiscLabel : ""} (-฿${Math.round(s.billDiscount)})`);
  const totalDisc = (s.discount || 0) + (s.billDiscount || 0);
  if (totalDisc > 0) parts.push(`รวมส่วนลด -฿${Math.round(totalDisc)}`);
  return parts.join(" | ");
}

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

// ยอดที่ต้องชำระ (หักส่วนลดทั้งบิล แล้วปัดเศษขึ้นเป็นจำนวนเต็มบาท)
function rawSubtotal() { return cartTotal(); } // หลังลดรายชิ้น ก่อนลดทั้งบิล/ปัดเศษ
function billDiscountAmt() {
  const sub = rawSubtotal();
  if (!billDisc || !billDisc.value) return 0;
  const d = billDisc.type === "percent" ? sub * billDisc.value / 100 : billDisc.value;
  return Math.max(0, Math.min(d, sub)); // ลดได้ไม่เกินยอด
}
function billDiscRatio() { const sub = rawSubtotal(); return sub > 0 ? (sub - billDiscountAmt()) / sub : 1; }
function billDiscText() { return billDisc.type === "percent" ? billDisc.value + "%" : "฿" + billDisc.value; }
function rawPayable() { return Math.max(0, rawSubtotal() - billDiscountAmt()); }
function roundUpBaht(x) { return Math.ceil(Math.round(x * 100) / 100 - 1e-9); }
function payableAmount() { return roundUpBaht(rawPayable()); }
function onBillDiscChange() {
  const v = parseFloat(document.getElementById("billDiscValue").value) || 0;
  billDisc.value = Math.max(0, v);
  renderCart();
}
function setBillDiscType(t) {
  billDisc.type = t === "percent" ? "percent" : "baht";
  document.getElementById("bdBaht").classList.toggle("on", billDisc.type === "baht");
  document.getElementById("bdPct").classList.toggle("on", billDisc.type === "percent");
  renderCart();
}

// จำนวนลูกค้าเริ่มต้นในหน้าชำระเงิน = ค่า "เริ่มต้น" มากสุดของสินค้าขายทีละ 1 ในตะกร้า (ไม่มี = 1)
function defaultPax() {
  const froms = cart.filter(c => c.single && c.paxFrom).map(c => c.paxFrom);
  return froms.length ? Math.max(...froms) : 1;
}
// ฟิลด์นั้นเปิดให้แสดงในหน้าขายไหม (role/sys) — ไม่พบฟิลด์ = แสดง
// ช่องมาตรฐานจะแสดงในป๊อป ก็ต่อเมื่อ "มีฟิลด์นั้น + เปิดหน้าขาย" (ผูกกับระบบฟิลด์จริง)
function fieldInPos(key) { const f = data.fields.find(x => x.role === key || x.sys === key); return !!(f && f.inPos); }
// ป้ายกำกับช่องมาตรฐาน = ใช้ชื่อฟิลด์ที่ผู้ใช้ตั้งเอง (ถ้าไม่มีค่อยใช้คำกลางๆ)
function fieldLabelOf(key, fallback) { const f = data.fields.find(x => x.role === key || x.sys === key); return (f && f.label) ? f.label : fallback; }
function setLbl(id, txt) { const e = document.getElementById(id); if (e) e.textContent = txt; }
// ฟิลด์กำหนดเอง (role ว่าง, ไม่ใช่ระบบ) ที่เปิดหน้าขาย → สร้างช่องกรอกในป๊อป
function customPosFields() { return data.fields.filter(f => f.inPos && !f.sys && !f.role); }
function renderCoFields() {
  const box = document.getElementById("coFields");
  const list = customPosFields();
  box.innerHTML = list.map(f => {
    const lbl = escapeHtml(f.label);
    if (f.type === "select" && f.multi) {
      // เลือกหลายอัน → ชิปแบบกดสลับ (ดูดีกว่าเช็กบ็อกซ์ธรรมดา)
      return `<div class="field"><label>${lbl}</label><div class="co-multi">${(f.options || []).map(o => `<label class="co-chip"><input type="checkbox" data-co="${f.id}" value="${escapeHtml(o)}"><span>${escapeHtml(o)}</span></label>`).join("")}</div></div>`;
    }
    if (f.type === "select") {
      // เลือกอย่างเดียว → เลือกตัวแรกเสมอ (ไม่มีตัวเลือกว่าง)
      const opts = f.options || [];
      return `<div class="field"><label>${lbl}</label><select id="co_${f.id}">${opts.map((o, i) => `<option value="${escapeHtml(o)}"${i === 0 ? " selected" : ""}>${escapeHtml(o)}</option>`).join("")}</select></div>`;
    }
    if (f.type === "time") {
      // เวลา 24 ชม. เป็น dropdown ราย ชม. (ไม่มีนาที, ไม่ติด am/pm ตาม locale) เริ่มที่ชั่วโมงปัจจุบัน
      const cur = new Date().getHours();
      const opts = Array.from({ length: 24 }, (_, h) => { const v = String(h).padStart(2, "0") + ":00"; return `<option value="${v}"${h === cur ? " selected" : ""}>${v}</option>`; }).join("");
      return `<div class="field"><label>${lbl}</label><select id="co_${f.id}">${opts}</select></div>`;
    }
    const t = f.type === "number" ? "number" : "text";
    return `<div class="field"><label>${lbl}</label><input type="${t}" id="co_${f.id}"></div>`;
  }).join("");
}
function getCoFieldValue(f) {
  if (f.type === "select" && f.multi) return [...document.querySelectorAll(`[data-co="${f.id}"]:checked`)].map(x => x.value);
  const el = document.getElementById("co_" + f.id);
  if (!el) return "";
  if (f.type === "number") { const v = parseFloat(el.value); return isNaN(v) ? "" : v; }
  return el.value.trim();
}
function openPayModal() {
  document.getElementById("payTotalLabel").textContent = "ยอดที่ต้องชำระ";
  document.getElementById("payTotal").textContent = "฿" + payableAmount().toFixed(2);
  renderPayMethods();
  const list = getPayMethods();
  selectPayMethod(list.find(isCashName) || list[0] || "");
  document.getElementById("cashReceived").value = "";
  document.getElementById("customerName").value = "";
  renderPlayTimes();
  document.getElementById("playTimeSel").value = nearestPlayTime();
  document.getElementById("playTimeOther").value = "";
  document.getElementById("playTimeOtherField").classList.add("hidden");
  payProgram = getRides()[0] || ""; // เริ่มที่ไรด์แรก (แตะซ้ำ = ยกเลิก)
  renderProgramBtns();
  document.getElementById("remarkInput").value = "";
  renderPaySalerSelect();
  document.getElementById("noOfPax").value = defaultPax(); // เริ่มจากช่วงของสินค้าขายทีละ 1 (แก้ทับได้)
  renderCoFields(); // ช่องกรอกฟิลด์กำหนดเอง
  // ซ่อน/แสดงช่องมาตรฐานตาม "มีฟิลด์นั้น + เปิดหน้าขาย" (payment/เงินสด แสดงเสมอ — จำเป็นต่อการจ่าย)
  const showSaler = fieldInPos("saler");
  document.getElementById("paySalerField").classList.toggle("hidden", !showSaler);
  document.getElementById("customerField").classList.toggle("hidden", !fieldInPos("customer"));
  document.getElementById("playTimeField").classList.toggle("hidden", !fieldInPos("playtime"));
  document.getElementById("paxField").classList.toggle("hidden", !fieldInPos("pax"));
  document.getElementById("programField").classList.toggle("hidden", !fieldInPos("program"));
  document.getElementById("remarkField").classList.toggle("hidden", !fieldInPos("remark"));
  document.getElementById("salerWarn").classList.toggle("hidden", !showSaler || !!document.getElementById("paySalerSel").value);
  // ป้ายกำกับตามชื่อฟิลด์จริง (ระบบกลางๆ — ไม่ล็อกชื่อเฉพาะร้าน)
  setLbl("paySalerLabel", fieldLabelOf("saler", "พนักงานขาย"));
  setLbl("customerLabel", fieldLabelOf("customer", "ชื่อลูกค้า"));
  setLbl("playTimeLabel", fieldLabelOf("playtime", "เวลา"));
  setLbl("paxLabel", fieldLabelOf("pax", "จำนวนคน"));
  setLbl("programLabel", fieldLabelOf("program", "รายการ"));
  setLbl("remarkLabel", fieldLabelOf("remark", "หมายเหตุ"));
  setLbl("payMethodFieldLabel", fieldLabelOf("payment", "วิธีชำระเงิน"));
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
  const perItem = sumDiscount(items);
  const billD = billDiscountAmt();
  const parts = [];
  if (perItem > 0) parts.push(`ลดรายชิ้น -฿${perItem.toFixed(2)}`);
  if (billD > 0) parts.push(`ลดทั้งบิล -฿${billD.toFixed(2)}`);
  if (net - raw > 0.001) parts.push(`ปัดเศษ +฿${(net - raw).toFixed(2)}`);
  if (parts.length) parts.push(`สุทธิ ฿${net.toFixed(2)}`);
  document.getElementById("discountSummary").textContent = parts.join(" · ");
  const vat = billVat(items) * billDiscRatio();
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
  const salers = getSalers();
  sel.innerHTML =
    `<option value="">— เลือกพนักงาน —</option>` +
    salers.map(s => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join("");
  // ค่าเริ่มต้น = คนล่าสุดที่ใช้ (ถ้ายังมีอยู่ในรายชื่อ)
  sel.value = salers.includes(data.currentSaler) ? data.currentSaler : "";
}
function onPaySalerChange() {
  const val = document.getElementById("paySalerSel").value;
  document.getElementById("salerWarn").classList.toggle("hidden", !!val);
}
function closePayModal() {
  document.getElementById("payModal").classList.add("hidden");
}
// ปิดได้เฉพาะปุ่มยกเลิก หรือกด Esc (คลิกนอกกรอบไม่ปิด กันเผลอ)
document.addEventListener("keydown", e => {
  if (e.key !== "Escape") return;
  if (!document.getElementById("payModal").classList.contains("hidden")) closePayModal();
  if (!document.getElementById("receiptModal").classList.contains("hidden")) closeReceipt();
  if (!document.getElementById("editSaleModal").classList.contains("hidden")) closeEditSale();
  if (!document.getElementById("fieldModal").classList.contains("hidden")) closeFieldModal();
  if (!document.getElementById("lineDiscModal").classList.contains("hidden")) closeLineDiscModal();
});

// Program (ไรด์) — ปุ่มเลือก แตะซ้ำเพื่อยกเลิก
let payProgram = "";
function renderProgramBtns() {
  const box = document.getElementById("programBtns");
  const rides = getRides();
  if (!rides.length) { box.innerHTML = '<span style="font-size:13px;color:var(--muted)">ยังไม่มีตัวเลือก — เพิ่มที่ ⚙️ ตั้งค่า → 🧩 ฟิลด์ &amp; รายงาน → แก้ฟิลด์นี้ → ตัวเลือก</span>'; return; }
  box.innerHTML = rides.map(r => `<button type="button" data-ride="${escapeHtml(r)}" onclick="selectProgram(this.dataset.ride)">${escapeHtml(r)}</button>`).join("");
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
// เติมตัวเลือกวิธีชำระเงินในดรอปดาวน์จากฟิลด์ Payment
function renderPayMethods() {
  const sel = document.getElementById("payMethodSel");
  sel.innerHTML = getPayMethods().map(n => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join("");
}
function selectPayMethod(name) {
  payMethodName = name || "";
  const sel = document.getElementById("payMethodSel");
  if (sel && sel.value !== payMethodName) sel.value = payMethodName;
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
  const methodLabel = payMethodName;
  if (!methodLabel) { toast("เลือกวิธีชำระเงิน"); return; }
  const isCash = isCashMethod();
  if (isCash && received < total) { toast("รับเงินไม่พอ"); return; }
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
  const source = data.settings.source || "";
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
    billDiscount: billDiscountAmt(),
    billDiscLabel: billDiscountAmt() > 0 ? billDiscText() : "",
    vat: billVat(items) * billDiscRatio(),
    total: total,
    payMethod: methodLabel,
    payMethodLabel: methodLabel,
    payCash: isCash,
    received: isCash ? received : total,
    change: isCash ? received - total : 0,
  };
  // ค่าฟิลด์กำหนดเอง (custom fields) → เก็บลงบิลเพื่อให้ขึ้นคอลัมน์ในรายงาน
  const fieldVals = {};
  customPosFields().forEach(f => { fieldVals[f.id] = getCoFieldValue(f); });
  sale.fields = fieldVals;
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
  const row = p => `
    <div class="prod-manage-row">
      <div class="name">${escapeHtml(p.name)}${vatBadge(p.vat)}${paxBadge(p)}</div>
      <div style="width:110px;text-align:right;font-weight:600;color:var(--primary)">${prodPriceLabel(p)}</div>
      <button class="btn gray" onclick="editProduct('${p.id}')">แก้ไข</button>
      <button class="btn red" onclick="deleteProduct('${p.id}')">ลบ</button>
    </div>`;
  // จัดกลุ่มตามแพ็ค (folder) — สินค้าที่มีแพ็ค = อยู่ใน folder เดียวกัน, ไม่มีแพ็ค = สินค้าเดี่ยว
  const packs = [...new Set(data.products.map(p => (p.reportCol || "").trim()).filter(Boolean))];
  let html = "";
  packs.forEach(pk => {
    const items = data.products.filter(p => (p.reportCol || "").trim() === pk);
    html += `<div class="pack-folder"><div class="pack-folder-head">📁 ${escapeHtml(pk)} <small>(${items.length} แพ็คย่อย · 1 คอลัมน์)</small></div>${items.map(row).join("")}</div>`;
  });
  const standalone = data.products.filter(p => !(p.reportCol || "").trim());
  if (standalone.length) html += `<div class="pack-folder">${standalone.map(row).join("")}</div>`;
  box.innerHTML = html;
}
// ป้ายจำนวนลูกค้าเริ่มต้น สำหรับสินค้าขายทีละ 1 (โชว์ในรายการสินค้า)
function paxBadge(p) {
  if (!p.single || !p.paxFrom) return "";
  return ` <span class="vat-badge" title="เริ่มจำนวนลูกค้าที่ค่านี้ตอนชำระเงิน">👥 ${p.paxFrom} คน</span>`;
}
// ป้ายราคาในลิสต์/ปุ่มสินค้า
function prodPriceLabel(p) { return "฿" + (Number(p.price) || 0).toFixed(2); }
// ตัดเลขนำหน้าออก (เช่น "1. Go Pro Rental" → "Go Pro Rental")
function pkgLabel(c) { return String(c || "").replace(/^\s*\d+\.?\s*/, ""); }
// คอลัมน์ Package ที่สินค้านี้สังกัด: มีแพ็ค(folder) = ใช้ชื่อแพ็ค, ไม่มี = คอลัมน์ของตัวเอง(ชื่อสินค้า)
function packKey(p) { return (p.reportCol && p.reportCol.trim()) ? p.reportCol.trim() : (p.name || ""); }
// คอลัมน์ Package ในรายงาน = แพ็ค/สินค้าแบบไม่ซ้ำ เรียงตามลำดับสินค้า
function packageColumns() {
  const cols = [];
  data.products.forEach(p => { const k = packKey(p); if (k && !cols.includes(k)) cols.push(k); });
  return cols.length ? cols : ["-"];
}
// รายชื่อแพ็คที่มีอยู่ (จากสินค้า)
function existingPacks() { return [...new Set(data.products.map(p => (p.reportCol || "").trim()).filter(Boolean))]; }
// เติม dropdown "รวมยอดกับ" ในฟอร์มสินค้า — คงค่าที่เลือกไว้
function renderPackSelect() {
  const sel = document.getElementById("prodPack");
  if (!sel) return;
  const cur = sel.value;
  const packs = existingPacks();
  sel.innerHTML = `<option value="">— แยกคอลัมน์ของตัวเอง (สินค้าเดี่ยว) —</option>` +
    packs.map(c => `<option value="${escapeHtml(c)}">รวมกับ: ${escapeHtml(c)}</option>`).join("") +
    `<option value="__new__">+ สร้างแพ็คใหม่…</option>`;
  if (cur && cur !== "__new__" && !packs.includes(cur)) packSelectAdd(cur);
  sel.value = (cur === "__new__") ? "" : cur;
}
function packSelectAdd(name) {
  const sel = document.getElementById("prodPack");
  const o = document.createElement("option");
  o.value = name; o.textContent = "รวมกับ: " + name;
  sel.insertBefore(o, sel.querySelector('option[value="__new__"]'));
}
function onPackChange() {
  const sel = document.getElementById("prodPack");
  if (sel.value !== "__new__") return;
  const name = (prompt("ชื่อคอลัมน์ใหม่ (เช่น ชุดสินค้า A):") || "").trim();
  if (!name) { sel.value = ""; return; }
  if (![...sel.options].some(o => o.value === name)) packSelectAdd(name);
  sel.value = name;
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
  let reportCol = document.getElementById("prodPack").value.trim();
  if (reportCol === "__new__") reportCol = "";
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
  renderPackSelect();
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
  const psel = document.getElementById("prodPack");
  if (p.reportCol && ![...psel.options].some(o => o.value === p.reportCol)) packSelectAdd(p.reportCol);
  psel.value = p.reportCol || "";
  document.getElementById("prodPaxFrom").value = p.paxFrom != null ? p.paxFrom : "";
  togglePaxRangeField();
  document.getElementById("prodFormTitle").textContent = "แก้ไขสินค้า";
  document.getElementById("cancelEditBtn").classList.remove("hidden");
}
function resetProdForm() {
  document.getElementById("editProdId").value = "";
  document.getElementById("prodName").value = "";
  document.getElementById("prodPrice").value = "";
  document.getElementById("prodPack").value = "";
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
// ซ่อนช่อง "จำนวน" เมื่อเลือกชนิด "ไม่คิด VAT" (ไม่ต้องกรอกค่า)
function onDiscTypeChange() {
  const kind = document.getElementById("discTypeSel").value;
  document.getElementById("discValueField").classList.toggle("hidden", kind === "novat");
}
function saveDiscount() {
  const name = document.getElementById("discName").value.trim();
  const kind = document.getElementById("discTypeSel").value;
  const value = kind === "novat" ? 0 : Math.round(parseFloat(document.getElementById("discValueInput").value));
  const editId = document.getElementById("editDiscId").value;
  if (!name) { toast("กรุณากรอกชื่อส่วนลด"); return; }
  if (kind !== "novat") {
    if (isNaN(value) || value <= 0) { toast("กรุณากรอกค่าส่วนลดให้ถูกต้อง"); return; }
    if (kind === "percent" && value > 100) { toast("เปอร์เซ็นต์ต้องไม่เกิน 100"); return; }
  }
  if (editId) {
    const d = data.discounts.find(x => x.id === editId);
    if (d) { d.name = name; d.kind = kind; d.value = value; delete d.type; }
  } else {
    data.discounts.push({ id: uid(), name, kind, value });
  }
  save();
  resetDiscForm();
  renderDiscountList();
  renderCart(); // ตะกร้าอ้าง id → อัปเดตค่าใหม่อัตโนมัติ
  toast("บันทึกตัวเลือกส่วนลดแล้ว");
}
function editDiscount(id) {
  const d = data.discounts.find(x => x.id === id);
  if (!d) return;
  document.getElementById("editDiscId").value = d.id;
  document.getElementById("discName").value = d.name;
  document.getElementById("discTypeSel").value = d.kind || d.type || "percent";
  document.getElementById("discValueInput").value = d.value || "";
  document.getElementById("discFormTitle").textContent = "แก้ไขส่วนลด";
  document.getElementById("cancelDiscBtn").classList.remove("hidden");
  onDiscTypeChange();
}
function resetDiscForm() {
  document.getElementById("editDiscId").value = "";
  document.getElementById("discName").value = "";
  document.getElementById("discValueInput").value = "";
  document.getElementById("discTypeSel").value = "percent";
  document.getElementById("discFormTitle").textContent = "เพิ่มส่วนลด";
  document.getElementById("cancelDiscBtn").classList.add("hidden");
  onDiscTypeChange();
}
function deleteDiscount(id) {
  if (!confirm("ลบตัวเลือกส่วนลดนี้? (รายการที่เลือกส่วนลดนี้อยู่จะถูกยกเลิกส่วนลด)")) return;
  data.discounts = data.discounts.filter(d => d.id !== id);
  // ยกเลิกส่วนลดในตะกร้าที่อ้างถึงตัวที่ถูกลบ
  cart.forEach(c => { if (Array.isArray(c.discIds)) c.discIds = c.discIds.filter(x => x !== id); });
  save();
  renderDiscountList();
  renderCart();
}

// ---------- Custom Fields (ฟิลด์กำหนดเอง) — ขั้น 1: โมเดล + หน้าตั้งค่า ----------
// role ผูกกับ property ของบิล; sys = ฟิลด์ระบบ (ลบไม่ได้); type=text|number|select|time
// ระบบเปล่าเริ่มด้วยฟิลด์ระบบ 3 อันเท่านั้น (ลบไม่ได้) — ฟิลด์อื่น (role/custom) มาจากการนำเข้าไฟล์ตั้งค่าร้าน
function defaultFields() {
  const F = (o) => Object.assign({ id: uid(), label: "", type: "text", options: [], multi: false, role: null, sys: null, inPos: true, inExcel: true, color: "5BC8F0", sum: false }, o);
  return [
    F({ sys: "package", label: "Package", inPos: false }),
    F({ sys: "total", label: "Total", inPos: false }),
    F({ sys: "payment", label: "Payment", type: "text" }),
    F({ sys: "discount", label: "Discount", type: "text", inPos: false }),
  ];
}
// ไรด์/Program = ตัวเลือกของฟิลด์ Program (แก้ที่แท็บฟิลด์)
function getRides() { const f = data.fields.find(x => x.role === "program"); return (f && Array.isArray(f.options)) ? f.options : (data.rides || []); }
// พนักงาน = ตัวเลือกของฟิลด์ Sale (แก้ที่แท็บฟิลด์)
function getSalers() { const f = data.fields.find(x => x.role === "saler"); return (f && Array.isArray(f.options)) ? f.options : (data.salers || []); }
// กันฟิลด์ที่ลบไม่ได้หาย (Package/Total/Discount + payment) — เพิ่มกลับถ้าไม่มี (เช่นหลัง import ไฟล์ที่ไม่ครบ)
function ensureSysFields() {
  const need = [["package", "Package", false], ["total", "Total", false], ["discount", "Discount", false]];
  need.forEach(([sys, label, inPos]) => {
    if (!data.fields.some(f => f.sys === sys)) data.fields.push({ id: uid(), label, type: "text", options: [], multi: false, role: null, sys, inPos, inExcel: true, color: "5BC8F0", sum: false });
  });
}
const FIELD_TYPE_LABEL = { text: "ข้อความ", number: "ตัวเลข", select: "ตัวเลือก", time: "เวลา" };
const SYS_LABEL = { package: "บล็อก Pax/Price ต่อสินค้า", total: "สูตรรวม (คำนวณ)", discount: "สรุปส่วนลด (อัตโนมัติ)" };
const ROLE_LABEL = { playtime: "เวลา", source: "ที่มา", customer: "ลูกค้า", photographer: "ช่างภาพ", program: "โปรแกรม/ไรด์", pax: "จำนวนคน", payment: "วิธีจ่าย", saler: "พนักงาน" };
let editFieldId = null;
function normColor(c) { const h = String(c || "").replace(/^#/, "").trim(); return /^[0-9a-fA-F]{6}$/.test(h) ? h.toUpperCase() : ""; }
function fieldHasOptions(t) { return t === "select"; }

function renderFieldList() {
  const box = document.getElementById("fieldList");
  if (!box) return;
  box.innerHTML = data.fields.map((f, i) => {
    const dot = normColor(f.color) ? `<span class="fld-dot" style="background:#${normColor(f.color)}"></span>` : "";
    const typeLabel = f.sys ? SYS_LABEL[f.sys] || f.sys : (FIELD_TYPE_LABEL[f.type] || f.type) + (f.type === "select" && f.multi ? " · หลาย" : "");
    const roleTag = f.role ? ` <span class="fld-badge">${escapeHtml(ROLE_LABEL[f.role] || f.role)}</span>` : "";
    const sysTag = f.sys ? ` <span class="fld-badge sys">ระบบ</span>` : "";
    const posTog = f.sys ? "—"
      : `<button class="tog ${f.inPos ? "on" : ""}" onclick="toggleFieldProp('${f.id}','inPos')" title="แสดงในหน้าขาย">${f.inPos ? "✔" : "✕"}</button>`;
    return `<div class="fld-row" ondragover="fDragOver(event)" ondragleave="fDragLeave(event)" ondrop="fDrop(event,'${f.id}')">
      <div class="fld-ord">
        <span class="fld-drag" draggable="true" ondragstart="fDragStart(event,'${f.id}')" title="ลากเพื่อย้ายตำแหน่ง">⠿</span>
        <button class="btn gray" ${i === 0 ? "disabled" : ""} onclick="moveField('${f.id}',-1)">▲</button>
        <button class="btn gray" ${i === data.fields.length - 1 ? "disabled" : ""} onclick="moveField('${f.id}',1)">▼</button>
      </div>
      <div class="fld-name">${dot}${escapeHtml(f.label)}${roleTag}${sysTag}<br><small style="color:var(--muted)">${typeLabel}${hasOptionsText(f)}</small></div>
      <div class="fld-tog"><small>Excel</small><button class="tog ${f.inExcel ? "on" : ""}" onclick="toggleFieldProp('${f.id}','inExcel')" title="แสดงใน Excel">${f.inExcel ? "✔" : "✕"}</button></div>
      <div class="fld-tog"><small>หน้าขาย</small>${posTog}</div>
      <button class="btn gray" onclick="editField('${f.id}')">แก้ไข</button>
      ${f.sys ? "" : `<button class="btn red" onclick="deleteField('${f.id}')">ลบ</button>`}
    </div>`;
  }).join("");
}
function hasOptionsText(f) {
  if (!fieldHasOptions(f.type)) return "";
  const opts = (f.options && f.options.length) ? f.options.join(", ") : "—";
  return ` · ${escapeHtml(opts)}`;
}
function onFieldTypeChange() {
  const t = document.getElementById("fType").value;
  document.getElementById("fOptionsWrap").classList.toggle("hidden", !fieldHasOptions(t));
  document.getElementById("fMultiWrap").classList.toggle("hidden", t !== "select");
}
// ปุ่ม toggle ในป๊อปอัปฟิลด์ (แทน checkbox) — เก็บสถานะที่คลาส .on
function setTogEl(btn, on) { if (!btn) return; btn.classList.toggle("on", !!on); btn.textContent = on ? "✔" : "✕"; }
function setTog(id, on) { setTogEl(document.getElementById(id), on); }
function togOn(id) { const b = document.getElementById(id); return !!(b && b.classList.contains("on")); }
function toggleModalTog(btn) { setTogEl(btn, !btn.classList.contains("on")); }
function saveField() {
  const label = document.getElementById("fLabel").value.trim();
  if (!label) { toast("กรุณากรอกชื่อฟิลด์"); return; }
  const inExcel = togOn("fInExcel");
  const inPos = togOn("fInPos");
  const color = normColor(document.getElementById("fColor").value);
  const editing = editFieldId ? data.fields.find(x => x.id === editFieldId) : null;
  if (editing && editing.sys) { // ฟิลด์ระบบ: แก้ได้แค่ชื่อ/สี/Excel (ไม่มีช่องกรอกหน้าขาย)
    editing.label = label; editing.color = color; editing.inExcel = inExcel;
  } else {
    const type = document.getElementById("fType").value;
    const options = fieldHasOptions(type) ? document.getElementById("fOptions").value.split(/[\n,]/).map(s => s.trim()).filter(Boolean) : [];
    const multi = type === "select" && document.getElementById("fMulti").value === "multi";
    const sum = togOn("fSum");
    if (editing) { Object.assign(editing, { label, type, options, multi, inPos, inExcel, color, sum }); }
    else {
      const nf = { id: uid(), label, type, options, multi, role: null, sys: null, inPos, inExcel, color, sum };
      const at = data.fields.findIndex(f => f.sys === "package");
      if (at < 0) data.fields.push(nf); else data.fields.splice(at, 0, nf); // แทรกก่อนบล็อก Package
    }
  }
  save(); closeFieldModal(); renderFieldList();
  toast("บันทึกฟิลด์แล้ว");
}
// เปิด/ปิด popup เพิ่ม-แก้ไขฟิลด์
function openFieldModal() { resetFieldForm(); document.getElementById("fieldModal").classList.remove("hidden"); setTimeout(() => document.getElementById("fLabel").focus(), 50); }
function closeFieldModal() { resetFieldForm(); document.getElementById("fieldModal").classList.add("hidden"); }
function editField(id) {
  const f = data.fields.find(x => x.id === id); if (!f) return;
  editFieldId = id;
  document.getElementById("fLabel").value = f.label;
  document.getElementById("fType").value = f.type || "text";
  document.getElementById("fOptions").value = (f.options || []).join(", ");
  document.getElementById("fMulti").value = f.multi ? "multi" : "single";
  setTog("fInPos", !!f.inPos);
  setTog("fInExcel", !!f.inExcel);
  document.getElementById("fColor").value = "#" + (normColor(f.color) || "5BC8F0");
  setTog("fSum", !!f.sum);
  // ฟิลด์ระบบซ่อนช่องชนิด/ตัวเลือก/รวม
  document.getElementById("fTypeWrap").classList.toggle("hidden", !!f.sys);
  document.getElementById("fSumWrap").classList.toggle("hidden", !!f.sys);
  onFieldTypeChange();
  if (f.sys) { document.getElementById("fOptionsWrap").classList.add("hidden"); document.getElementById("fMultiWrap").classList.add("hidden"); }
  document.getElementById("fFormTitle").textContent = "แก้ไขฟิลด์: " + f.label;
  document.getElementById("fieldModal").classList.remove("hidden"); // เปิด popup
  renderFieldList();
}
function resetFieldForm() {
  editFieldId = null;
  document.getElementById("fLabel").value = "";
  document.getElementById("fType").value = "text";
  document.getElementById("fOptions").value = "";
  document.getElementById("fMulti").value = "single";
  setTog("fInPos", true);
  setTog("fInExcel", true);
  document.getElementById("fColor").value = "#5BC8F0";
  setTog("fSum", false);
  document.getElementById("fTypeWrap").classList.remove("hidden");
  document.getElementById("fSumWrap").classList.remove("hidden");
  document.getElementById("fFormTitle").textContent = "เพิ่มฟิลด์";
  onFieldTypeChange();
}
function deleteField(id) {
  const f = data.fields.find(x => x.id === id); if (!f) return;
  if (f.sys) { toast("ฟิลด์ระบบลบไม่ได้ — ปิด Excel แทนได้"); return; }
  if (!confirm(`ลบฟิลด์ "${f.label}"?\nข้อมูลในบิลเก่ายังอยู่ แต่จะไม่แสดงเป็นคอลัมน์`)) return;
  if (editFieldId === id) resetFieldForm();
  data.fields = data.fields.filter(x => x.id !== id);
  save(); renderFieldList();
}
function moveField(id, dir) {
  const i = data.fields.findIndex(x => x.id === id); if (i < 0) return;
  const j = i + dir; if (j < 0 || j >= data.fields.length) return;
  [data.fields[i], data.fields[j]] = [data.fields[j], data.fields[i]];
  save(); renderFieldList();
}
function toggleFieldProp(id, prop) {
  const f = data.fields.find(x => x.id === id); if (!f) return;
  if (prop === "inPos" && f.sys) return;
  f[prop] = !f[prop];
  save(); renderFieldList();
}
// ลากจัดลำดับฟิลด์ (drag & drop)
let dragFieldId = null;
function fDragStart(e, id) { dragFieldId = id; e.dataTransfer.effectAllowed = "move"; }
function fDragOver(e) { if (!dragFieldId) return; e.preventDefault(); e.currentTarget.classList.add("drag-over"); }
function fDragLeave(e) { e.currentTarget.classList.remove("drag-over"); }
function fDrop(e, targetId) {
  e.preventDefault(); e.currentTarget.classList.remove("drag-over");
  const dragId = dragFieldId; dragFieldId = null;
  if (!dragId || dragId === targetId) return;
  const from = data.fields.findIndex(x => x.id === dragId);
  const to = data.fields.findIndex(x => x.id === targetId);
  if (from < 0 || to < 0) return;
  const [m] = data.fields.splice(from, 1);
  data.fields.splice(to, 0, m);
  save(); renderFieldList();
}

// ---------- Shop / report settings (ตั้งค่าร้าน) ----------
function renderShopSettings() {
  document.getElementById("setShopName").value = data.settings.shopName || "";
  document.getElementById("setReportTitle").value = data.settings.reportTitle || "";
  document.getElementById("setReportFile").value = data.settings.reportFile || "";
}
function saveShopSettings() {
  data.settings.shopName = document.getElementById("setShopName").value.trim();
  data.settings.reportTitle = document.getElementById("setReportTitle").value.trim();
  data.settings.reportFile = (document.getElementById("setReportFile").value.trim() || "report").replace(/[\\/:*?"<>|]/g, "_");
  save();
  toast("บันทึกข้อมูลร้านแล้ว");
}
// นำเข้าค่าตั้งต้น (seed config) จากไฟล์ JSON — ใช้ผ่านเมนู ⋯ นำเข้า JSON เมื่อไฟล์ไม่มี sales
function applySeedConfig(obj) {
  if (obj.settings) data.settings = Object.assign({}, data.settings, obj.settings);
  if (Array.isArray(obj.fields) && obj.fields.length) {
    data.fields = obj.fields.map(f => ({
      id: f.id || uid(), label: f.label || "", type: f.type || "text", options: Array.isArray(f.options) ? f.options.slice() : [],
      multi: !!f.multi, role: f.role || null, sys: f.sys || null, inPos: f.inPos !== false, inExcel: f.inExcel !== false, color: f.color || "", sum: !!f.sum,
    }));
    const rf = data.fields.find(f => f.sys === "remark"); // ไฟล์เก่า: Remark → Discount
    if (rf) { rf.sys = "discount"; rf.inPos = false; rf.type = "text"; if (["Remark", "หมายเหตุ", "remark"].includes(rf.label)) rf.label = "Discount"; }
    ensureSysFields(); // กันฟิลด์ระบบ (Package/Total/Discount) หายจากไฟล์ที่ไม่ครบ
  }
  const progF = data.fields.find(f => f.role === "program");
  if (progF && Array.isArray(obj.rides) && obj.rides.length) progF.options = obj.rides.slice();
  // ไรด์/พนักงาน/วิธีจ่าย = ตัวเลือกของฟิลด์ (back-compat: ไฟล์เก่าที่ยังมี payMethods เป็น object)
  const payF = data.fields.find(f => f.role === "payment");
  if (payF && Array.isArray(obj.payMethods) && obj.payMethods.length) { payF.type = "select"; payF.options = obj.payMethods.map(m => typeof m === "string" ? m : m.name); }
  if (Array.isArray(obj.playTimes) && obj.playTimes.length) data.playTimes = obj.playTimes.slice();
  if (Array.isArray(obj.discounts)) data.discounts = obj.discounts.map(d => ({ id: uid(), name: d.name, kind: d.kind || d.type || "percent", value: d.value || 0 }));
  if (Array.isArray(obj.products)) data.products = obj.products.map(p => ({ id: uid(), name: p.name, price: Number(p.price) || 0, vat: p.vat !== false, reportCol: p.reportCol || "", single: !!p.single, paxFrom: p.paxFrom || null }));
  save();
  renderAll();
  toast("นำเข้าค่าตั้งต้นเรียบร้อย");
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
// คำสั้นตามช่วงที่เลือก (สำหรับป้ายปุ่ม Export/ล้างประวัติ)
function scopeWord() { return histScope === "day" ? "รายวัน" : histScope === "month" ? "รายเดือน" : "ทั้งหมด"; }
function renderHistory() {
  // ตั้งค่าเริ่มต้นตัวเลือกวันที่/เดือน = วันนี้/เดือนนี้ (ไม่ทับค่าที่ผู้ใช้เลือกไว้)
  const dateEl = document.getElementById("histDate");
  const monthEl = document.getElementById("histMonth");
  if (dateEl && !dateEl.value) dateEl.value = saleDateKey(new Date().toISOString());
  if (monthEl && !monthEl.value) monthEl.value = saleMonthKey(new Date().toISOString());
  document.getElementById("histScopeLabel").textContent = "กำลังดู: " + histScopeText();
  const w = scopeWord();
  const exBtn = document.getElementById("exportBtn"); if (exBtn) exBtn.textContent = "📊 Export Excel " + w;
  const clBtn = document.getElementById("clearBtn"); if (clBtn) clBtn.textContent = "🗑 ล้างประวัติ" + w;

  const sales = filteredSales();
  const active = sales.filter(s => !s.voided);      // บิลที่ไม่ถูกยกเลิก = นับยอด
  const voidedCount = sales.length - active.length;
  const revenue = active.reduce((s, x) => s + x.total, 0);
  const itemsSold = active.reduce((s, x) => s + x.items.reduce((a, i) => a + i.qty, 0), 0);
  document.getElementById("statBills").textContent = active.length + (voidedCount ? ` (ยกเลิก ${voidedCount})` : "");
  document.getElementById("statRevenue").textContent = "฿" + revenue.toFixed(2);
  document.getElementById("statItems").textContent = itemsSold;
  const vatTotal = active.reduce((s, x) => s + (x.vat || 0), 0);
  document.getElementById("statVat").textContent = "฿" + vatTotal.toFixed(2);

  const byMethod = {};
  active.forEach(s => {
    const key = s.payMethodLabel || "-";
    byMethod[key] = (byMethod[key] || 0) + s.total;
  });
  const byMethodEl = document.getElementById("statByMethod");
  byMethodEl.innerHTML = Object.keys(byMethod).length
    ? Object.entries(byMethod).map(([k, v]) => `${escapeHtml(k)}: ฿${v.toFixed(2)}`).join("<br>")
    : "-";

  const box = document.getElementById("historyList");
  if (sales.length === 0) { box.innerHTML = '<p class="empty">ไม่มีบิลในช่วงที่เลือก</p>'; return; }
  box.innerHTML = [...sales].reverse().map(s => {
    const v = !!s.voided;
    return `
    <details class="receipt${v ? " voided" : ""}" style="border-bottom:1px solid var(--line);padding:10px 0;">
      <summary>
        <span>${v ? '<span class="void-badge">ยกเลิก</span> ' : ""}${fmtDate(s.datetime)} — <span style="color:var(--primary)">฿${s.total.toFixed(2)}</span> · 👤 ${escapeHtml(s.customer || DEFAULT_CUSTOMER)} · ${payBadge(s)} (${s.items.length} รายการ)</span>
        <span class="bill-actions">
          <button class="btn gray del-sale" onclick="event.stopPropagation(); event.preventDefault(); showReceipt('${s.id}')">🧾 ใบเสร็จ</button>
          ${v ? "" : `<button class="btn gray del-sale" onclick="event.stopPropagation(); event.preventDefault(); editSale('${s.id}')">✏️ แก้ไข</button>`}
          <button class="btn gray del-sale" onclick="event.stopPropagation(); event.preventDefault(); ${v ? "unvoidSale" : "voidSale"}('${s.id}')">${v ? "↩ คืนสภาพ" : "🚫 ยกเลิก"}</button>
          <button class="btn red del-sale" onclick="event.stopPropagation(); event.preventDefault(); deleteSale('${s.id}')">🗑 ลบ</button>
        </span>
      </summary>
      <table style="margin-top:8px;">
        <tr><th>สินค้า</th><th class="num">ราคา</th><th class="num">จำนวน</th><th class="num">รวม</th></tr>
        ${s.items.map(i => { const dt = itemDiscText(i); return `<tr><td>${escapeHtml(i.name)}${vatBadge(i.vat)}${dt ? `<br><small style="color:var(--green)">${dt}</small>` : ""}</td><td class="num">฿${i.price.toFixed(2)}</td><td class="num">${i.qty}</td><td class="num">฿${lineCharge(i).toFixed(2)}</td></tr>`; }).join("")}
      </table>
      ${(s.discount || s.billDiscount) ? `<div style="margin-top:8px;font-size:14px;color:var(--muted)">ราคาสินค้า ฿${(s.subtotal||s.total).toFixed(2)}${s.discount ? ` · ลดรายชิ้น -฿${s.discount.toFixed(2)}` : ""}${s.billDiscount ? ` · ลดทั้งบิล -฿${s.billDiscount.toFixed(2)}` : ""}</div>` : ""}
      ${s.nonVat ? `<div style="margin-top:8px;font-size:14px;color:var(--red);font-weight:600">🚫 ไม่คิด VAT (non-VAT)</div>` : s.vat ? `<div style="margin-top:8px;font-size:14px;color:var(--muted)">รวม VAT 7% ในยอด ฿${s.vat.toFixed(2)}</div>` : ""}
      <div style="margin-top:8px;font-size:14px;color:var(--muted)">
        ${[s.playTime ? "เวลา " + escapeHtml(s.playTime) : "", s.program ? escapeHtml(s.program) : "", s.noOfPax ? s.noOfPax + " คน" : "", s.source ? escapeHtml(s.source) : "", s.saler ? "พนักงาน " + escapeHtml(s.saler) : "", s.remark ? "หมายเหตุ: " + escapeHtml(s.remark) : "", ...customFieldSummary(s)].filter(Boolean).join(" · ")}
      </div>
      <div style="margin-top:8px;font-size:14px;color:var(--muted)">
        วิธีชำระ: ${escapeHtml(s.payMethodLabel || "-")}
        ${((s.payCash || s.payMethod === "cash") && s.received != null) ? ` · รับเงิน ฿${s.received.toFixed(2)} · เงินทอน ฿${(s.change||0).toFixed(2)}` : ""}
      </div>
    </details>`;
  }).join("");
}
// ค่าฟิลด์กำหนดเองของบิล → ข้อความสรุปสำหรับหน้าประวัติ
function customFieldSummary(s) {
  if (!s.fields) return [];
  return data.fields.filter(f => !f.sys && !f.role).map(f => {
    const v = s.fields[f.id];
    if (v == null || v === "" || (Array.isArray(v) && !v.length)) return "";
    return escapeHtml(f.label) + ": " + escapeHtml(Array.isArray(v) ? v.join(", ") : String(v));
  }).filter(Boolean);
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
// ยกเลิกบิล (void) — เก็บบิลไว้เป็นหลักฐาน แต่ไม่นับยอด/ไม่ลงรายงาน
function voidSale(id) {
  const s = data.sales.find(x => x.id === id);
  if (!s) return;
  if (!confirm(`ยกเลิกบิลนี้?\n${fmtDate(s.datetime)} · ${s.customer || DEFAULT_CUSTOMER} · ฿${s.total.toFixed(2)}\nบิลจะยังอยู่ในประวัติ แต่ไม่นับยอดและไม่ลงรายงาน`)) return;
  s.voided = true;
  save(); renderHistory(); renderTodaySummary();
  toast("ยกเลิกบิลแล้ว");
}
function unvoidSale(id) {
  const s = data.sales.find(x => x.id === id);
  if (!s) return;
  s.voided = false;
  save(); renderHistory(); renderTodaySummary();
  toast("คืนสภาพบิลแล้ว");
}
function clearHistory() {
  const sales = filteredSales(); // ล้างเฉพาะช่วงที่เลือกอยู่ (เหมือน Export)
  const w = scopeWord();
  if (!sales.length) { toast("ไม่มีบิลในช่วงที่เลือก"); return; }
  if (!confirm(`ล้างประวัติ${w} (${sales.length} บิล)?\nลบถาวร กู้คืนไม่ได้`)) return;
  const ids = new Set(sales.map(s => s.id));
  data.sales = data.sales.filter(s => !ids.has(s.id));
  save();
  renderHistory();
  renderTodaySummary();
  toast(`ล้างประวัติ${w}แล้ว (${sales.length} บิล)`);
}

// ---------- Receipt view (ดูใบเสร็จ ไม่พิมพ์) ----------
function showReceipt(id) {
  const s = data.sales.find(x => x.id === id);
  if (!s) return;
  const rows = s.items.map(i => `
    <div class="rc-item">
      <div class="rc-item-name">${escapeHtml(i.name)}${itemDiscText(i) ? `<br><span class="rc-disc">${itemDiscText(i)}</span>` : ""}</div>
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
        <div class="rc-shop">${escapeHtml(data.settings.shopName || "")}</div>
        <div class="rc-sub">${fmtDate(s.datetime)}</div>
        <div class="rc-sub">ลูกค้า: ${escapeHtml(s.customer || DEFAULT_CUSTOMER)}</div>
      </div>
      <div class="rc-items">${rows}</div>
      <div class="rc-sum">
        ${s.discount ? `<div class="rc-line"><span>ส่วนลดสินค้า</span><span>-฿${s.discount.toFixed(2)}</span></div>` : ""}
        ${s.billDiscount ? `<div class="rc-line"><span>ลดทั้งบิล${s.billDiscLabel ? ` (${escapeHtml(s.billDiscLabel)})` : ""}</span><span>-฿${s.billDiscount.toFixed(2)}</span></div>` : ""}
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
  const salers = getSalers();
  salerSel.innerHTML = `<option value="">— เลือกพนักงาน —</option>` +
    salers.map(x => `<option value="${escapeHtml(x)}">${escapeHtml(x)}</option>`).join("") +
    ((s.saler && !salers.includes(s.saler)) ? `<option value="${escapeHtml(s.saler)}">${escapeHtml(s.saler)} (เดิม)</option>` : "");
  salerSel.value = s.saler || "";
  document.getElementById("editPlayTime").value = s.playTime || "";
  document.getElementById("editPax").value = s.noOfPax || "";
  const progSel = document.getElementById("editProgram");
  const rides = getRides();
  const rideKnown = !s.program || rides.includes(s.program);
  progSel.innerHTML = `<option value="">— ไม่เลือก —</option>` +
    rides.map(r => `<option value="${escapeHtml(r)}">${escapeHtml(r)}</option>`).join("") +
    (rideKnown ? "" : `<option value="${escapeHtml(s.program)}">${escapeHtml(s.program)} (เดิม)</option>`);
  progSel.value = s.program || "";
  const pmSel = document.getElementById("editPayMethod");
  const pays = getPayMethods();
  const known = pays.includes(s.payMethodLabel);
  pmSel.innerHTML = pays.map(n => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join("") +
    (known ? "" : `<option value="${escapeHtml(s.payMethodLabel || "-")}">${escapeHtml(s.payMethodLabel || "-")} (เดิม)</option>`);
  pmSel.value = known ? s.payMethodLabel : (s.payMethodLabel || "");
  document.getElementById("editRemark").value = s.remark || "";
  setLbl("editSalerLabel", fieldLabelOf("saler", "พนักงานขาย"));
  setLbl("editCustomerLabel", fieldLabelOf("customer", "ชื่อลูกค้า"));
  setLbl("editPlayTimeLabel", fieldLabelOf("playtime", "เวลา"));
  setLbl("editPaxLabel", fieldLabelOf("pax", "จำนวนลูกค้า"));
  setLbl("editProgramLabel", fieldLabelOf("program", "รายการ"));
  setLbl("editRemarkLabel", fieldLabelOf("remark", "หมายเหตุ"));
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
  if (pmVal) {
    s.payMethod = pmVal; s.payMethodLabel = pmVal; s.payCash = isCashName(pmVal);
    if (!s.payCash) { s.received = s.total; s.change = 0; }               // ไม่ใช่เงินสด: ไม่มีเงินทอน
    else if (s.received == null || s.received < s.total) { s.received = s.total; s.change = 0; }
  }
  if (s.playTime && !data.playTimes.includes(s.playTime)) data.playTimes.push(s.playTime);
  save();
  closeEditSale();
  renderHistory();
  renderTodaySummary();
  toast("บันทึกการแก้ไขบิลแล้ว");
}

// ---------- Export: Daily Report ----------
// ข้อมูลร้าน/หัวรายงาน/ไรด์/คอลัมน์ → ตั้งที่ ⚙️ ตั้งค่า หรือนำเข้าไฟล์ตั้งค่าร้าน (เก็บใน data.settings/rides)
// สีหัวคอลัมน์ (วนใช้ถ้ามีมากกว่าจำนวนสี)
const PKG_PALETTE = ["#3FAE9F", "#A9D08E", "#BFBFBF", "#B4A7D6", "#FFD966", "#ED7D31", "#9DC3E6", "#F4B183", "#C9DAF8", "#8FAADC", "#D9D2E9", "#F8CBAD"];
const RIDE_PALETTE = ["#AACF37", "#FFFF00", "#FF0000", "#5BC8F0", "#92D050", "#FFC000", "#7030A0", "#00B0F0"];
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
  const sales = filteredSales().filter(s => !s.voided); // ไม่รวมบิลที่ยกเลิก
  if (sales.length === 0) { toast("ไม่มีข้อมูลในช่วงที่เลือก"); return; }
  let sheets, fname;
  if (histScope === "day") {
    const d = document.getElementById("histDate").value;
    sheets = [{ sales, dateStr: dmySlash(d), sheetName: dmyDash(d) }];
    fname = data.settings.reportFile + "_" + d.replace(/-/g, "");
  } else if (histScope === "month") {
    const mo = document.getElementById("histMonth").value;
    sheets = salesByDay(sales); // รายเดือน → แยกชีตตามวัน
    fname = data.settings.reportFile + "_" + mo.replace(/-/g, "");
  } else {
    sheets = [{ sales, dateStr: "ทั้งหมด", sheetName: "ALL" }];
    fname = data.settings.reportFile + "_ALL_" + fileStamp();
  }
  saveReportBlob(buildWorkbookXML(sheets), fname + ".xls");
  toast("Export แล้ว (" + sheets.length + " ชีต)");
}

// สไตล์ระดับ Workbook (ใช้ร่วมทุกชีต) — p-styles ตามจำนวนคอลัมน์ Package
// ฟิลด์ที่ออกใน Excel (เรียงตามลำดับที่ตั้งไว้)
function reportFieldsX() { return data.fields.filter(f => f.inExcel); }
// จำนวนสไตล์สีกลุ่มย่อย (ไรด์ / ตัวเลือก multi) ที่ต้องเตรียม
function reportRStyleCount() {
  let m = getRides().length;
  data.fields.forEach(f => { if (f.inExcel && f.type === "select" && f.multi) m = Math.max(m, (f.options || []).length); });
  return Math.max(m, 4);
}
function reportStyles() {
  const B = '<Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/></Borders>';
  const hStyle = (id, color) => `<Style ss:ID="${id}"><Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/><Font ss:Bold="1" ss:Size="10" ss:FontName="Tahoma"/>${B}<Interior ss:Color="${color}" ss:Pattern="Solid"/></Style>`;
  const hf = reportFieldsX().map((f, i) => hStyle("hf" + i, "#" + (normColor(f.color) || "5BC8F0"))).join("");
  const ps = packageColumns().map((c, i) => hStyle("p" + i, PKG_PALETTE[i % PKG_PALETTE.length])).join("");
  const rs = Array.from({ length: reportRStyleCount() }, (_, i) => hStyle("r" + i, RIDE_PALETTE[i % RIDE_PALETTE.length])).join("");
  return `<Styles>
    <Style ss:ID="Default" ss:Name="Normal"><Alignment ss:Vertical="Center"/><Font ss:FontName="Tahoma" ss:Size="10"/></Style>
    <Style ss:ID="title"><Alignment ss:Horizontal="Center" ss:Vertical="Center"/><Font ss:Bold="1" ss:Size="14" ss:FontName="Tahoma"/>${B}</Style>
    <Style ss:ID="cell"><Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/><Font ss:Size="10" ss:FontName="Tahoma"/>${B}</Style>
    ${hStyle("hno", "#5BC8F0")}${hf}${ps}${rs}${hStyle("sum", "#BDD7EE")}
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

// ความกว้างคอลัมน์ของฟิลด์เดี่ยว
function fieldSingleWidth(f) {
  if (f.sys === "total") return 60;
  if (f.sys === "discount") return 260;
  const W = { playtime: 55, source: 90, customer: 95, photographer: 110, pax: 52, payment: 70, saler: 60 };
  if (f.role && W[f.role]) return W[f.role];
  return f.type === "number" ? 52 : 80;
}

// หนึ่งชีต — คอลัมน์สร้างจาก data.fields + บล็อก Package จากสินค้า (packageColumns)
function reportWorksheet(sales, dateStr, sheetName) {
  const fx = reportFieldsX();
  const PKGS = packageColumns(), PKG_NORM = PKGS.map(drNorm), numPkg = PKGS.length;
  const RIDES = getRides();
  const S = (v) => `<Cell ss:StyleID="cell"><Data ss:Type="String">${escapeXml(String(v))}</Data></Cell>`;
  const N = (v) => `<Cell ss:StyleID="cell"><Data ss:Type="Number">${v}</Data></Cell>`;
  const E = () => `<Cell ss:StyleID="cell"/>`;

  // ---- วางแผนคอลัมน์: คอลัมน์ No. นำหน้าเสมอ แล้วตามด้วยแต่ละฟิลด์ ----
  let col = 2; // col 1 = No.
  const segs = fx.map((f, i) => {
    const seg = { f, hf: "hf" + i, start: col };
    if (f.sys === "package") { seg.kind = "package"; seg.span = numPkg * 2; seg.widths = PKGS.flatMap(() => [40, 52]); }
    else if (f.role === "program") { seg.kind = "group"; seg.subs = RIDES; seg.span = Math.max(1, RIDES.length); seg.widths = (RIDES.length ? RIDES : ["-"]).map(r => r.length > 10 ? 70 : 44); }
    else if (f.type === "select" && f.multi) { seg.kind = "group"; seg.subs = f.options || []; seg.span = Math.max(1, seg.subs.length); seg.widths = (seg.subs.length ? seg.subs : ["-"]).map(() => 52); }
    else { seg.kind = "single"; seg.span = 1; seg.widths = [fieldSingleWidth(f)]; }
    seg.end = col + seg.span - 1;
    col += seg.span;
    return seg;
  });
  const totalCols = col - 1;
  const colsXml = [28, ...segs.flatMap(s => s.widths)].map(w => `<Column ss:Width="${w}"/>`).join("");

  const title = `<Row ss:Height="28"><Cell ss:MergeAcross="${totalCols - 1}" ss:StyleID="title"><Data ss:Type="String">${escapeXml((data.settings.reportTitle || "") + " " + dateStr)}</Data></Cell></Row>`;

  // ---- หัวตาราง 3 แถว ----
  let hr1c = `<Cell ss:StyleID="hno" ss:MergeDown="2"><Data ss:Type="String">.</Data></Cell>`;
  segs.forEach(seg => {
    const lbl = escapeXml(seg.f.label);
    if (seg.kind === "single") hr1c += `<Cell ss:StyleID="${seg.hf}" ss:MergeDown="2"><Data ss:Type="String">${lbl}</Data></Cell>`;
    else if (seg.kind === "package") hr1c += `<Cell ss:StyleID="${seg.hf}" ss:MergeAcross="${seg.span - 1}"><Data ss:Type="String">${lbl}</Data></Cell>`;
    else hr1c += `<Cell ss:StyleID="${seg.hf}" ss:MergeAcross="${seg.span - 1}" ss:MergeDown="1"><Data ss:Type="String">${lbl}</Data></Cell>`;
  });
  const hr1 = `<Row ss:Height="22">${hr1c}</Row>`;

  let hr2c = ""; // เฉพาะบล็อก Package (ชื่อสินค้า)
  segs.forEach(seg => {
    if (seg.kind !== "package") return;
    PKGS.forEach((c, j) => { hr2c += `<Cell ${j === 0 ? `ss:Index="${seg.start}" ` : ""}ss:StyleID="p${j}" ss:MergeAcross="1"><Data ss:Type="String">${escapeXml(c)}</Data></Cell>`; });
  });
  const hr2 = `<Row ss:Height="30">${hr2c}</Row>`;

  let hr3c = ""; // ชื่อย่อยของกลุ่ม (ไรด์/ตัวเลือก) + Pax|Price ของ Package
  segs.forEach(seg => {
    if (seg.kind === "group") {
      const subs = seg.subs.length ? seg.subs : ["-"];
      subs.forEach((sub, j) => { hr3c += `<Cell ${j === 0 ? `ss:Index="${seg.start}" ` : ""}ss:StyleID="r${j}"><Data ss:Type="String">${escapeXml(sub)}</Data></Cell>`; });
    } else if (seg.kind === "package") {
      PKGS.forEach((c, j) => { hr3c += `<Cell ${j === 0 ? `ss:Index="${seg.start}" ` : ""}ss:StyleID="p${j}"><Data ss:Type="String">Pax</Data></Cell><Cell ss:StyleID="p${j}"><Data ss:Type="String">Price</Data></Cell>`; });
    }
  });
  const hr3 = `<Row ss:Height="30">${hr3c}</Row>`;

  // ---- ข้อมูล + สะสมยอด ----
  let n = 0;
  const tPax = new Array(numPkg).fill(0), tPrice = new Array(numPkg).fill(0);
  let tNoOfPax = 0, grandTotal = 0;
  const tCustom = {};
  const dataRows = sales.map(s => {
    n++;
    const pax = new Array(numPkg).fill(0), price = new Array(numPkg).fill(0), others = [];
    s.items.forEach(it => {
      let pi = it.reportCol ? PKGS.indexOf(it.reportCol) : -1;
      if (pi < 0) { const nm = drNorm(it.name); pi = PKG_NORM.findIndex(x => x === nm); }
      if (pi >= 0) {
        const cnt = it.single ? (parseInt(s.noOfPax, 10) || it.paxFrom || it.qty) : it.qty;
        pax[pi] += cnt; price[pi] += lineCharge(it);
      } else others.push(it.name + "×" + it.qty);
    });
    for (let i = 0; i < numPkg; i++) { tPax[i] += pax[i]; tPrice[i] += price[i]; }
    tNoOfPax += parseInt(s.noOfPax, 10) || 0; grandTotal += s.total;
    fx.forEach(f => { if (!f.sys && !f.role && f.sum && f.type === "number") { const v = parseFloat(s.fields && s.fields[f.id]); if (!isNaN(v)) tCustom[f.id] = (tCustom[f.id] || 0) + v; } });
    // คอลัมน์ Discount = สรุปส่วนลดละเอียด + (บิลไม่คิด VAT) + (หมายเหตุเพิ่ม) + (สินค้านอกคอลัมน์)
    const discCell = [saleDiscountText(s), s.nonVat ? "ทั้งบิลไม่คิด VAT" : "", s.remark || "", others.length ? "อื่นๆ: " + others.join(", ") : ""].filter(Boolean).join(" | ");

    // ค่าเซลล์ต่อฟิลด์
    const cellFor = (seg) => {
      const f = seg.f;
      if (seg.kind === "package") { let out = ""; for (let j = 0; j < numPkg; j++) out += (pax[j] ? N(pax[j]) : E()) + (price[j] ? N(Math.round(price[j])) : E()); return out; }
      if (seg.kind === "group") {
        const subs = seg.subs.length ? seg.subs : ["-"];
        if (f.role === "program") return subs.map(r => s.program === r ? S("✓") : E()).join("");
        const vals = (s.fields && Array.isArray(s.fields[f.id])) ? s.fields[f.id] : [];
        return subs.map(o => vals.includes(o) ? S("✓") : E()).join("");
      }
      if (f.sys === "total") return N(Math.round(s.total));
      if (f.sys === "discount") return discCell ? S(discCell) : E();
      if (f.role === "playtime") return S(s.playTime || "");
      if (f.role === "source") return S(s.source || "");
      if (f.role === "customer") return S(s.customer || DEFAULT_CUSTOMER);
      if (f.role === "photographer") return S(s.photographer || "");
      if (f.role === "pax") return s.noOfPax ? N(s.noOfPax) : E();
      if (f.role === "payment") return S(s.payMethodLabel || "");
      if (f.role === "saler") return s.saler ? S(s.saler) : E();
      const v = s.fields ? s.fields[f.id] : undefined; // ฟิลด์กำหนดเอง
      if (v == null || v === "") return E();
      return f.type === "number" ? N(v) : S(v);
    };
    return `<Row ss:AutoFitHeight="1">${N(n)}${segs.map(cellFor).join("")}</Row>`;
  }).join("");

  // ---- แถวสรุป ----
  const sBlank = (sid) => `<Cell ss:StyleID="${sid}"/>`;
  const sNum = (sid, v) => `<Cell ss:StyleID="${sid}">${(v === "" || v == null) ? "" : `<Data ss:Type="Number">${v}</Data>`}</Cell>`;
  let sc = sBlank("sum");
  segs.forEach(seg => {
    const f = seg.f;
    if (seg.kind === "package") { for (let j = 0; j < numPkg; j++) sc += sNum("p" + j, tPax[j] || "") + sNum("p" + j, tPrice[j] ? Math.round(tPrice[j]) : ""); }
    else if (seg.kind === "group") { const subs = seg.subs.length ? seg.subs : ["-"]; subs.forEach((sub, j) => sc += sBlank("r" + j)); }
    else if (f.sys === "total") sc += sNum("sum", Math.round(grandTotal));
    else if (f.role === "pax") sc += sNum(seg.hf, tNoOfPax || "");
    else if (!f.sys && !f.role && f.sum && f.type === "number") sc += sNum(seg.hf, Math.round(tCustom[f.id] || 0) || "");
    else sc += sBlank("sum");
  });
  const summaryRow = `<Row ss:Height="24">${sc}</Row>`;

  return ` <Worksheet ss:Name="${escapeXml(sheetName)}">
  <Table>${colsXml}${title}${hr1}${hr2}${hr3}${dataRows}${summaryRow}</Table>
 </Worksheet>`;
}

// ---------- JSON backup / restore ----------
// ---- ข้อมูลการขาย (ประวัติ) — สำรอง/นำเข้าเฉพาะบิล ----
function exportSalesData() {
  if (!data.sales.length) { toast("ยังไม่มีข้อมูลการขาย"); return; }
  const blob = new Blob([JSON.stringify({ type: "localpos-sales", exportedAt: new Date().toISOString(), sales: data.sales }, null, 2)], { type: "application/json" });
  downloadBlob(blob, "pos_sales_" + fileStamp() + ".json");
  toast(`สำรองข้อมูลการขาย ${data.sales.length} บิลเรียบร้อย`);
}
function importSalesData(ev) {
  const file = ev.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const obj = JSON.parse(reader.result);
      const sales = Array.isArray(obj) ? obj : obj.sales;
      if (!Array.isArray(sales)) throw new Error("ไม่พบข้อมูลการขายในไฟล์นี้");
      if (!confirm(`นำเข้าข้อมูลการขาย ${sales.length} บิล\nจะเขียนทับประวัติการขายเดิมทั้งหมด (ไม่แตะฟิลด์/สินค้า) ดำเนินการต่อ?`)) return;
      data.sales = sales;
      save();
      renderAll();
      toast(`นำเข้าข้อมูลการขาย ${sales.length} บิลเรียบร้อย`);
    } catch (e) {
      toast("นำเข้าไม่สำเร็จ: " + e.message);
    }
  };
  reader.readAsText(file);
  ev.target.value = "";
}

// ---- รูปแบบร้าน — ส่งออก/นำเข้าเฉพาะการตั้งค่า (ฟิลด์+สินค้า+ร้าน) ไม่รวมประวัติ ----
function exportConfig() {
  const cfg = {
    type: "localpos-setup",
    settings: data.settings,
    fields: data.fields.map(f => {
      const o = { id: f.id, label: f.label, type: f.type, inPos: f.inPos !== false, inExcel: f.inExcel !== false };
      if (f.role) o.role = f.role;
      if (f.sys) o.sys = f.sys;
      if (f.options && f.options.length) o.options = f.options.slice();
      if (f.multi) o.multi = true;
      if (f.color) o.color = f.color;
      if (f.sum) o.sum = true;
      return o;
    }),
    playTimes: (data.playTimes || []).slice(),
    discounts: (data.discounts || []).map(d => ({ name: d.name, kind: d.kind || d.type, value: d.value })),
    products: (data.products || []).map(p => {
      const o = { name: p.name, price: p.price, vat: p.vat !== false };
      if (p.reportCol) o.reportCol = p.reportCol;
      if (p.single) o.single = true;
      if (p.paxFrom) o.paxFrom = p.paxFrom;
      return o;
    }),
  };
  const blob = new Blob([JSON.stringify(cfg, null, 2)], { type: "application/json" });
  downloadBlob(blob, ((data.settings && data.settings.reportFile) || "localpos") + "_setup.json");
  toast("ส่งออกรูปแบบร้านเรียบร้อย");
}
function importConfig(ev) {
  const file = ev.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const obj = JSON.parse(reader.result);
      if (obj.sales && !obj.fields && !obj.products) throw new Error("ไฟล์นี้เป็นข้อมูลการขาย — ใช้เมนู \"นำเข้าข้อมูลการขาย\" ที่หน้าประวัติแทน");
      if (!confirm("นำเข้ารูปแบบร้าน?\nจะเขียนทับ: ฟิลด์ / สินค้า / ส่วนลด / เวลา / ข้อมูลร้าน\n(ประวัติการขายไม่ถูกแตะ)")) return;
      applySeedConfig(obj);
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
function renderAll() { renderPackSelect(); renderProductGrid(); renderCart(); renderTodaySummary(); renderProductList(); renderDiscountList(); renderFieldList(); renderShopSettings(); renderHistory(); }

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