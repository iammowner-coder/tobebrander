// ===== 여기만 고치면 사이트 전체에 반영된다 =====
const CONFIG = {
  // 잔여 신청 구좌 (상단 띠, 프로모션, 신청 영역, 하단 고정 바)
  remainingSlots: 7,
  // 기존 촬영 합계와 tobebrander 가격
  oldTotal: 3000000,
  newTotal: 399900,
  // 기존 촬영 7단계별 비용 (원). 합이 oldTotal과 같아야 한다. ※ 임시값 — 확정 필요
  stepCosts: [300000, 600000, 400000, 700000, 300000, 300000, 400000],
};
// ==============================================

const won = (n) => n.toLocaleString("ko-KR") + "원";

// 잔여 구좌
document.querySelectorAll("[data-slots]").forEach((el) => (el.textContent = CONFIG.remainingSlots));

// ----- 스크롤 비용 비교 -----
// 단계: 0 대기 → 1 목록 타이핑 + 3,000,000원 → 2 제목이 tobebrander는 → 3 1~2만 남고 399,900원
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

// ----- 하단 고정 바: 첫 화면을 지나면 보이고, 신청 영역에서는 숨긴다 -----
const bar = document.getElementById("slot-bar");
const contact = document.getElementById("contact"); // 맨 아래 신청 영역
const hero = document.querySelector(".hero");
let heroOut = false, contactIn = false;
const sync = () => bar.classList.toggle("show", heroOut && !contactIn);
new IntersectionObserver(([e]) => { heroOut = !e.isIntersecting; sync(); }).observe(hero);
new IntersectionObserver(([e]) => { contactIn = e.isIntersecting; sync(); }).observe(contact);

// ----- 옷마다 더하는 계산기 -----
const PACKS = {
  image: { name: "이미지 팩", price: 129900, cutout: 7, concept: 5, video: 0 },
  content: { name: "콘텐츠 팩", price: 249900, cutout: 0, concept: 0, video: 1 },
  full:  { name: "풀 패키지", price: 399900, cutout: 7, concept: 5, video: 1 },
};
const pick = document.getElementById("pick");
const counts = { image: 0, content: 0, full: 1 };
// 수량 할인: 5개 이상 5%, 10개 이상 10% (upload/upload.js와 같게)
const rateFor = (n) => (n >= 10 ? 0.1 : n >= 5 ? 0.05 : 0);
const priceFor = (c) => { const n = c.image + c.content + c.full; const sum = c.image * PACKS.image.price + c.content * PACKS.content.price + c.full * PACKS.full.price; return { n, sum, rate: rateFor(n), total: Math.floor((sum * (1 - rateFor(n))) / 100) * 100 }; };
const sumTotal = document.getElementById("sum-total");
let lastTotal = null;

function renderPick() {
  const { n: items, sum, rate, total } = priceFor(counts);
  const cut = (counts.image + counts.full) * 7;
  const con = (counts.image + counts.full) * 5;
  const vid = counts.content + counts.full;
  pick.querySelectorAll(".line").forEach((l) => (l.querySelector("output").textContent = counts[l.dataset.key]));
  const lines = items === 0
    ? [`<li class="empty">1개 이상 골라 주세요</li>`]
    : [
        `<li>패키지 ${items}개<span>이미지 ${counts.image} · 콘텐츠 ${counts.content} · 풀 ${counts.full}</span></li>`,
        cut ? `<li>누끼컷 ${cut}컷<span></span></li>` : "",
        con ? `<li>모델 컨셉샷 ${con}컷<span></span></li>` : "",
        vid ? `<li>숏폼 영상 ${vid}편<span></span></li>` : "",
        rate ? `<li>수량 할인 ${rate * 100}%<span>−${won(sum - total)}</span></li>` : "",
      ];
  document.getElementById("sum-list").innerHTML = lines.join("");
  if (lastTotal === null || reduce) sumTotal.textContent = won(total);
  else if (total !== lastTotal) roll(sumTotal, total, { duration: 400 });
  lastTotal = total;
  // 풀 패키지를 여러 벌 고르면, 영상을 줄인 조합을 알려 준다
  const tip = document.getElementById("sum-tip");
  tip.hidden = counts.full < 5;
  if (counts.full >= 5) {
    const alt = priceFor({ image: counts.image + counts.full, content: 2, full: 0 });
    tip.textContent = `영상이 옷마다 필요하지 않다면: 이미지 팩 ${counts.image + counts.full} + 콘텐츠 팩 2 = ${won(alt.total)}`;
  }
  document.getElementById("pick-go").classList.toggle("disabled", items === 0);
}

pick.querySelectorAll(".line").forEach((l) => {
  l.querySelectorAll("[data-step]").forEach((b) => b.addEventListener("click", () => {
    const k = l.dataset.key;
    counts[k] = Math.min(99, Math.max(0, counts[k] + Number(b.dataset.step)));
    renderPick();
  }));
});
renderPick();

// 신청 페이지로 고른 수량을 그대로 넘긴다
const pickGo = document.getElementById("pick-go");
pickGo.addEventListener("click", () => { pickGo.href = `upload/?image=${counts.image}&content=${counts.content}&full=${counts.full}`; });
