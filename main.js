// 기존 촬영과 풀 패키지의 비용 비교
const CONFIG = {
  // 기존 촬영 합계와 tobebrander 가격
  oldTotal: 3000000,
  newTotal: PRODUCTS.full.price,
  // 기존 촬영 7단계별 비용 (원). 합이 oldTotal과 같아야 한다. ※ 임시값 — 확정 필요
  stepCosts: [300000, 600000, 400000, 700000, 300000, 300000, 400000],
};
// ==============================================

const won = (n) => n.toLocaleString("ko-KR") + "원";

// ----- 스크롤 비용 비교 -----
// 단계: 0 대기 → 1 목록 타이핑 + 3,000,000원 → 2 제목이 tobebrander는 → 3 1~2만 남고 399,000원
// 숫자는 스크롤 양에 묶지 않고, 단계에 들어설 때 한 번 재생된다.
const versus = document.getElementById("versus");
const rows = [...versus.querySelectorAll(".row")];
const totalEl = document.getElementById("total");
const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// 슬롯머신처럼 숫자를 굴리다가 왼쪽 자리부터 멈춘다
const rolls = new WeakMap();
function roll(el, target, { duration = 700, suffix = "원" } = {}) {
  const prev = rolls.get(el); if (prev) clearInterval(prev);
  const final = target.toLocaleString("ko-KR");
  if (reduce) { el.textContent = final + suffix; return Promise.resolve(); }
  const digitIdx = [...final].map((ch, k) => (/\d/.test(ch) ? k : -1)).filter((k) => k >= 0);
  const start = performance.now();
  return new Promise((resolve) => {
    const id = setInterval(() => {
      const t = Math.min(1, (performance.now() - start) / duration);
      const settled = Math.floor(t * digitIdx.length);
      const out = [...final].map((ch, k) => {
        const pos = digitIdx.indexOf(k);
        if (pos < 0 || pos < settled) return ch;
        return String(Math.floor(Math.random() * 10));
      });
      el.textContent = out.join("") + suffix;
      if (t >= 1) { clearInterval(id); el.textContent = final + suffix; resolve(); }
    }, 40);
    rolls.set(el, id);
  });
}

async function type(el, text, speed = 28) {
  if (reduce) { el.textContent = text; return; }
  el.textContent = "";
  el.classList.add("typing");
  for (const ch of text) { el.textContent += ch; await wait(speed); }
  el.classList.remove("typing");
}

function swapText(el, text) {
  el.textContent = text;
  el.classList.remove("swap"); void el.offsetWidth; el.classList.add("swap");
}

let stage = 0;
let typed = false;

async function playList() {
  typed = true;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    r.classList.add("in");
    await type(r.querySelector(".t"), r.dataset.text);
    // 타이핑 도중 이미 3단계로 내려왔다면 1~2번 줄은 바뀐 내용으로 맞춘다
    if (stage >= 3 && i < 2) {
      swapText(r.querySelector(".t"), r.dataset.new);
      r.querySelector(".c").textContent = "✓";
    } else {
      roll(r.querySelector(".c"), CONFIG.stepCosts[i] ?? 0, { duration: 450 });
    }
    await wait(reduce ? 0 : 60);
  }
  await wait(reduce ? 0 : 300);
  roll(totalEl, stage >= 3 ? CONFIG.newTotal : CONFIG.oldTotal, { duration: 900 });
}

function setStage(next) {
  if (next === stage) return;
  const from = stage;
  stage = next;
  versus.classList.toggle("s2", next >= 2);
  versus.classList.toggle("s3", next >= 3);

  if (next >= 1 && !typed) { playList(); }

  // 1~2번 줄 글자와 금액 바꾸기
  if (next >= 3 && from < 3) {
    rows.slice(0, 2).forEach((r) => { swapText(r.querySelector(".t"), r.dataset.new); r.querySelector(".c").textContent = "✓"; });
    roll(totalEl, CONFIG.newTotal, { duration: 900 });
  }
  if (next < 3 && from >= 3) {
    rows.slice(0, 2).forEach((r, i) => {
      swapText(r.querySelector(".t"), r.dataset.text);
      roll(r.querySelector(".c"), CONFIG.stepCosts[i] ?? 0, { duration: 400 });
    });
    roll(totalEl, CONFIG.oldTotal, { duration: 900 });
  }
}

function update() {
  const rect = versus.getBoundingClientRect();
  const range = versus.offsetHeight - window.innerHeight;
  const p = Math.min(1, Math.max(0, -rect.top / range));
  let s = 0;
  if (rect.top < window.innerHeight * 0.35) s = 1; // 영역에 들어서면
  if (p > 0.38) s = 2;
  if (p > 0.68) s = 3;
  setStage(s);
}

if (reduce) {
  // 움직임 줄이기: 최종 상태만 보여 준다
  rows.forEach((r, i) => { r.classList.add("in"); r.querySelector(".t").textContent = r.dataset.text; });
  typed = true;
  setStage(3);
} else {
  let ticking = false;
  window.addEventListener("scroll", () => {
    if (!ticking) { requestAnimationFrame(() => { update(); ticking = false; }); ticking = true; }
  }, { passive: true });
  window.addEventListener("resize", update);
  update();
}

// ----- 하단 고정 바: 스크롤 30%부터 표시 -----
const bar = document.getElementById("slot-bar");
const slotObstacles = [...document.querySelectorAll("#apply, #contact, #site-footer")];
const slotDismissKey = "tobebrander:home-nudge-dismissed";
let slotDismissed = false;
let slotFrame = 0;

function syncSlotBar() {
  slotFrame = 0;
  const page = document.scrollingElement;
  const scrollRange = page.scrollHeight - page.clientHeight;
  if (slotDismissed || scrollRange <= 0 || page.scrollTop < scrollRange * 0.3) {
    bar.classList.remove("show");
    return;
  }

  // 바의 바깥 상자는 고정하고 안쪽만 움직여, 숨겨진 상태에서도 겹침을 잰다.
  const barBounds = bar.getBoundingClientRect();
  const overlaps = slotObstacles.some((section) => {
    const bounds = section.getBoundingClientRect();
    return bounds.top < barBounds.bottom && bounds.bottom > barBounds.top;
  });
  bar.classList.toggle("show", !overlaps);
}

function queueSlotBar() {
  if (!slotFrame) slotFrame = requestAnimationFrame(syncSlotBar);
}

function restoreSlotBar() {
  try {
    slotDismissed ||= sessionStorage.getItem(slotDismissKey) === "1";
  } catch { /* 저장소가 차단돼도 현재 페이지에서는 닫힌 상태를 유지한다. */ }
  queueSlotBar();
}

bar.querySelector(".slot-close").addEventListener("click", () => {
  slotDismissed = true;
  bar.classList.remove("show");
  try {
    sessionStorage.setItem(slotDismissKey, "1");
  } catch { /* 현재 페이지의 닫힘은 위에서 적용했다. */ }
});
window.addEventListener("scroll", queueSlotBar, { passive: true });
window.addEventListener("resize", queueSlotBar);
window.addEventListener("pageshow", restoreSlotBar);
if ("ResizeObserver" in window) new ResizeObserver(queueSlotBar).observe(document.body);
restoreSlotBar();

// ----- 옷마다 더하는 계산기 -----
const pick = document.getElementById("pick");
const counts = Object.fromEntries(Object.keys(PRODUCTS).map((key) => [key, key === "full" ? 1 : 0]));
const sumTotal = document.getElementById("sum-total");
const pickGo = document.getElementById("pick-go");
let lastTotal = null;

function renderPick() {
  const entries = Object.entries(counts);
  const { count, subtotal, discount, total } = estimateOrder(entries);
  const labels = { cutout: "누끼컷", concept: "모델 컨셉샷", video: "숏폼 영상" };
  const outputRows = PRODUCT_OPTIONS.map(({ field, unit }) => {
    const amount = entries.reduce((n, [key, quantity]) => n + quantity * PRODUCTS[key][field], 0);
    return amount ? `<li>${labels[field]} ${amount}${unit}</li>` : "";
  });
  pick.querySelectorAll(".line").forEach((l) => (l.querySelector("output").textContent = counts[l.dataset.key]));
  const lines = count === 0
    ? ['<li class="empty">신청할 옷을 1벌 이상 골라 주세요</li>']
    : [
        `<li>옷 ${count}벌</li>`,
        ...outputRows,
        discount ? `<li>수량 할인<span>−${won(discount)}</span></li>` : "",
      ];
  document.getElementById("sum-list").innerHTML = lines.join("");
  if (lastTotal === null || reduce) sumTotal.textContent = won(total);
  else if (total !== lastTotal) roll(sumTotal, total, { duration: 400 });
  lastTotal = total;
  const chosen = entries.filter(([, quantity]) => quantity > 0);
  pickGo.classList.toggle("disabled", count === 0);
  if (count) pickGo.href = `upload/?${new URLSearchParams(chosen)}`;
  else pickGo.removeAttribute("href");
}

pick.querySelectorAll(".line").forEach((l) => {
  l.querySelectorAll("[data-step]").forEach((b) => b.addEventListener("click", () => {
    const k = l.dataset.key;
    counts[k] = Math.min(99, Math.max(0, counts[k] + Number(b.dataset.step)));
    renderPick();
  }));
});
renderPick();
