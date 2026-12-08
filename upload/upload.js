// 사진 올리기: 카테고리 → 사진 올리기(옷 그림 + 부위 칸 + 강조 + 부위 추가) → 신청 정보 → 전송(구글 드라이브·시트) → 완료
const C = window.UPLOAD_CONFIG, D = window.DRAWINGS, API = window.TB_API;
const $ = (s, el = document) => el.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const MAX_EMPH = 3, MAX_ADD = 3, K = 20; // 강조 최대 개수, 부위 추가 최대 개수, 카테고리 데이터가 적을 때 대분류 비중에 기대는 정도
const MAX_FILE = 50 * 1024 * 1024, SHRINK_OVER = 14 * 1024 * 1024; // 받는 최대 크기, 이보다 크면 줄여서 보냄
const PRICE = { image: 129900, content: 249900, full: 399900 };
const KEYS = ["image", "content", "full"];
// 수량 할인: 5개 이상 5%, 10개 이상 10% (main.js와 같게)
const rateFor = (n) => (n >= 10 ? 0.1 : n >= 5 ? 0.05 : 0);
const totalOf = (pkgs) => Math.floor((pkgs.reduce((a, k) => a + PRICE[k], 0) * (1 - rateFor(pkgs.length))) / 100) * 100;
let LIST = [], gi = 0; // 신청하는 옷들: {pkg, state:{catCode,S,ADDS}|null, done}
const PK = { image: "이미지 팩", content: "콘텐츠 팩", full: "풀 패키지" };
const plan = { image: 0, content: 0, full: 1 };
const won = (n) => n.toLocaleString("ko-KR") + "원";
const TEST = API.test; // ?test=1 이면 테스트 신청 (시트·폴더에 테스트로 표시)

const TIPS = {
  COLLAR: "목 둘레 시보리·봉제가 보이게 정면에서 가까이", SLEEVE: "소매 끝 봉제와 소매 폭이 보이게", CUFF: "소매끝·밑단 마감이 보이게 가까이",
  LOGO: "로고·프린트 전체가 반듯하게 들어오게", LABEL: "라벨 글자가 읽히게 가까이", HEM: "밑단 봉제선이 보이게 펼쳐서",
  POCKET: "주머니 입구와 봉제가 보이게", WAIST: "허리 단추·지퍼·밴드가 함께 보이게", FABRIC: "손바닥 크기 정도로 원단 결이 보이게",
  LEG: "다리 라인 봉제선이 보이게", ZIPPER: "지퍼 위 끝과 풀러가 보이게", BUTTON: "단추와 단춧구멍이 함께 보이게", BACK: "등판 전체가 반듯하게",
  LINING: "안감이 보이게 앞을 열어서", HOOD: "후드 모양과 끈이 함께 보이게", OTHER: "그 부분을 가까이",
};
const TIP_ID = { full_front: "단색 바닥에 앞면을 펼쳐 정면 위에서 · 옷이 잘리지 않게, 다른 물건 없이", full_back: "단색 바닥에 뒷면을 펼쳐 정면 위에서 · 옷이 잘리지 않게, 다른 물건 없이", full_side: "옷걸이에 걸어 옆선이 보이게", stitch: "봉제선·워싱이 잘 보이게 가까이" };
const DIRS = ["앞", "뒤", "옆", "안쪽"];
const EMPH_TYPES = ["봉제·스티치", "단추·부자재", "원단·소재", "프린트·자수", "핏·형태", "기타"];

let cat, catCode, sil, draw, face = "front", active = null;
let S = {}; // slotId -> {photos:[url], files:[Blob|null], none:false, emph:null|{type,memo,at}}
let ADDS = [], placing = false, addSeq = 0; // 부위 추가: {id, part, name, dir, pin:{face,x,y}}

if (TEST) document.body.classList.add("is-test");

// ---------- 1. 카테고리 ----------
const BIG = ["상의", "아우터", "바지", "스포츠/레저"];
let bigOn = "상의";
function renderCats() {
  $("#bigTabs").innerHTML = BIG.map((b) => `<button class="${b === bigOn ? "on" : ""}" data-b="${b}">${b}</button>`).join("");
  const list = Object.entries(C.categories).filter(([, c]) => c.top === bigOn);
  $("#catChips").innerHTML = list.map(([code, c]) => {
    const live = !!C.silhouettes[c.silhouette];
    return `<button class="${live ? "live" : ""}" data-code="${code}" ${live ? "" : "disabled"}>${c.mid ? c.mid + " · " : ""}${c.name}<small>${live ? C.silhouettes[c.silhouette].name : "세트 · 준비 중"}</small></button>`;
  }).join("");
}
$("#bigTabs").onclick = (e) => { const b = e.target.closest("button"); if (b) { bigOn = b.dataset.b; renderCats(); } };
$("#catChips").onclick = (e) => { const b = e.target.closest("button.live"); if (b) openCat(b.dataset.code); };

// ---------- 공통 ----------
let screen = 1;
function go(n) {
  screen = n;
  ["s0", "s1", "s2", "s3", "s4", "s5"].forEach((id, i) => ($("#" + id).hidden = i !== n));
  document.querySelectorAll("[data-garment]").forEach((el) => (el.textContent = LIST[gi] ? `옷 ${gi + 1}/${LIST.length} · ${PK[LIST[gi].pkg]}` : ""));
  document.querySelectorAll('[data-nav="prev"]').forEach((b) => (b.hidden = gi === 0));
  document.querySelectorAll("#steps li").forEach((li) => {
    const k = +li.dataset.step, cur = Math.min(n, 4); li.className = k === cur ? "on" : k < cur ? "done" : "";
  });
  window.scrollTo(0, 0);
  if (n === 2) requestAnimationFrame(drawLeaders);
}
// 이 카테고리에서 그 부위가 얼마나 자주 클로즈업되나 (카테고리 데이터 + 대분류 비중을 섞음)
function score(parts) {
  const n = cat.n_detail, dict = Object.fromEntries(C.dictionary[cat.group].map((d) => [d.part, d.share]));
  return Math.max(...parts.map((p) => ((cat.share[p] || 0) * n + (dict[p] || 0) * K) / (n + K)));
}
function allSlots() {
  const s = sil.slots.map((x) => ({ ...x, region: true }));
  const common = C.common.filter((x) => x.id !== "extra").map((x) => ({ ...x, parts: x.part ? [x.part] : [], region: false }));
  const adds = ADDS.map((a, i) => ({ id: a.id, name: addName(a, i), parts: [a.part || "OTHER"], face: a.pin.face, need: "opt", region: false, added: a, no: i + 1 }));
  return [...s, ...common, ...adds];
}
const slotById = (id) => allSlots().find((s) => s.id === id);
const addName = (a, i) => a.name ? `${a.name}(${a.dir})` : `추가 부위 ${i + 1}`;
const hasRegion = (id) => !!(draw.front.regions[id] || draw.back.regions[id]);
function hotRank() {
  return sil.slots.map((s) => [s.id, score(s.parts)]).sort((a, b) => b[1] - a[1]).slice(0, 3).map((x) => x[0]);
}

// ---------- 2. 사진 올리기 ----------
function use(code) { // 화면 없이 그 종류의 설정만 불러온다
  catCode = code; cat = C.categories[code]; sil = C.silhouettes[cat.silhouette];
  draw = D[cat.silhouette] || D[cat.group === "바지" ? "_BOTTOM" : "_TOP"];
  placing = false; face = "front"; active = null;
}
function showCat() { $(".cuts").hidden = LIST[gi].pkg === "content"; $("#crumb").textContent = `${cat.top} › ${cat.name} · 옷 그림: ${sil.name}`; render(); go(2); }
function openCat(code) {
  const kept = LIST[gi].state;
  use(code);
  if (kept?.catCode === code) ({ S, ADDS } = kept);
  else { ADDS = []; S = {}; allSlots().forEach((s) => (S[s.id] = blank())); }
  save(); showCat();
}
// 옷 여러 벌: 지금 옷을 저장하고 다른 옷을 연다
function save() { if (cat && LIST[gi]) LIST[gi].state = { catCode, S, ADDS }; }
function load(i) {
  gi = i; const g = LIST[i]; g.done = false;
  if (g.state) { use(g.state.catCode); ({ S, ADDS } = g.state); showCat(); }
  else { cat = null; renderCats(); go(1); }
}
const blank = () => ({ photos: [], files: [], none: false, emph: null });
function stateOf(id) {
  const s = S[id]; if (!s) return "";
  if (s.none) return "none";
  if (s.emph && s.photos.length) return "s";
  return s.photos.length ? "u" : "";
}
function renderGarment() {
  const f = draw[face];
  let h = `<path class="ol" d="${f.outline}"/>` + f.details.map((d) => `<path class="dt" d="${d}"/>`).join("");
  for (const [id, paths] of Object.entries(f.regions)) {
    if (!S[id]) continue;
    const st = stateOf(id);
    h += paths.map((d) => `<path class="rg ${st} ${active === id ? "act" : ""}" data-id="${id}" d="${d}"><title>${esc(slotById(id)?.name || id)}</title></path>`).join("");
  }
  $("#garment").innerHTML = h;
  for (const id of Object.keys(f.regions)) if (stateOf(id) === "s") {
    const el = $(`#garment [data-id="${id}"]`), b = el.getBBox();
    $("#garment").insertAdjacentHTML("beforeend", `<text class="star" x="${b.x + b.width / 2}" y="${b.y + b.height / 2 + 6}" text-anchor="middle">★</text>`);
  }
  ADDS.forEach((a, i) => { if (a.pin.face !== face) return;
    $("#garment").insertAdjacentHTML("beforeend", `<g class="pin ${stateOf(a.id)} ${active === a.id ? "act" : ""}" data-id="${a.id}"><circle cx="${a.pin.x}" cy="${a.pin.y}" r="12"/><text x="${a.pin.x}" y="${a.pin.y + 5}" text-anchor="middle">${i + 1}</text></g>`); });
  $("#garment").classList.toggle("placing", placing);
  $("#figure").classList.toggle("placing-on", placing);
  document.querySelectorAll(".face button").forEach((b) => b.classList.toggle("on", b.dataset.face === face));
  const other = ADDS.filter((a) => a.pin.face !== face).length;
  $("#addPart").textContent = placing ? "취소" : `+ 부위 추가 (${ADDS.length}/${MAX_ADD})`;
  $("#addPart").classList.toggle("on", placing);
  $("#addPart").disabled = !placing && ADDS.length >= MAX_ADD;
  $("#addHint").textContent = placing ? "옷 그림에서 원하는 위치를 눌러 주세요." : other ? `${face === "front" ? "뒷면" : "앞면"}에 추가한 부위 ${other}곳이 있어요.` : "목록에 없는 부위는 그림에 핀을 찍어 추가해요.";
}
function exampleSvg(id) { // 예시 사진 자리: 그림의 그 부위를 확대
  const whole = { full_front: "front", full_back: "back", full_side: "front" }[id];
  if (whole) return `<div class="ex"><svg viewBox="0 0 400 440"><path d="${draw[whole].outline}" fill="rgba(47,107,255,.18)" stroke="#0b0b0b" stroke-width="9" ${id === "full_side" ? 'transform="translate(200 0) scale(.45 1) translate(-200 0)"' : ""}/></svg><span>예시</span></div>`;
  const fc = draw.front.regions[id] ? "front" : draw.back.regions[id] ? "back" : null;
  if (!fc) return "";
  const tmp = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  tmp.style.cssText = "position:absolute;visibility:hidden"; document.body.appendChild(tmp);
  tmp.innerHTML = draw[fc].regions[id].map((d) => `<path d="${d}"/>`).join("");
  const b = tmp.getBBox(); tmp.remove();
  const pad = Math.max(b.width, b.height) * 0.6 + 14, cx = b.x + b.width / 2, cy = b.y + b.height / 2, w = Math.max(b.width, b.height) + pad * 2;
  return `<div class="ex"><svg viewBox="${cx - w / 2} ${cy - w / 2} ${w} ${w}"><path d="${draw[fc].outline}" fill="#fff" stroke="#0b0b0b" stroke-width="5"/>${draw[fc].regions[id].map((d) => `<path d="${d}" fill="rgba(47,107,255,.35)" stroke="#2f6bff" stroke-width="2"/>`).join("")}</svg><span>예시</span></div>`;
}
const NEED = { req: "필수", ifany: "있으면 필수", opt: "선택" };
function addHead(s) { // 부위 추가 칸: 이름 고르기 + 보는 방향
  const a = s.added, dict = C.dictionary[cat.group];
  const opts = dict.map((d) => `<option value="${d.part}" ${a.part === d.part && a.name === d.name ? "selected" : ""}>${esc(d.name)}</option>`).join("");
  const custom = a.part === "OTHER";
  return `<div class="pick"><select data-act="pname" data-id="${s.id}" aria-label="부위 이름"><option value="" ${!a.part ? "selected" : ""} disabled>부위 고르기</option>${opts}<option value="OTHER" ${custom ? "selected" : ""}>목록에 없어요 (직접 적기)</option></select>
    ${custom ? `<input data-act="pcustom" data-id="${s.id}" maxlength="20" placeholder="예: 허벅지 패치" value="${esc(a.name)}" aria-label="부위 이름 직접 입력">` : ""}</div>
    <div class="dirs">${DIRS.map((d) => `<button data-act="dir" data-id="${s.id}" data-d="${d}" class="${a.dir === d ? "on" : ""}">${d}</button>`).join("")}</div>`;
}
function card(s, hot) {
  const st = S[s.id], max = s.max || 3;
  const shots = st.photos.map((p, i) => `<div class="shot has"><img src="${p}" alt=""><button class="x" data-act="del" data-id="${s.id}" data-i="${i}" aria-label="삭제">×</button></div>`).join("");
  const add = st.none ? "" : st.photos.length === 0
    ? `<button class="shot" data-act="add" data-id="${s.id}">+ 사진</button>`
    : st.photos.length < max ? `<button class="shot add" data-act="add" data-id="${s.id}" title="다른 각도 추가" aria-label="다른 각도 사진 추가">+</button>` : "";
  const emphOn = !!st.emph;
  return `<div class="card ${active === s.id ? "act" : ""} ${emphOn && st.photos.length ? "s" : ""}" data-card="${s.id}">
    <div class="t">${s.added ? `<span class="pinno">${s.no}</span>` : ""}<b>${esc(s.name)}</b><span class="need n-${s.need}">${NEED[s.need]}</span>${hot.includes(s.id) ? `<span class="hot">많이 찍는 부위</span>` : ""}${s.added ? `<button class="del-add" data-act="deladd" data-id="${s.id}">삭제</button>` : ""}</div>
    ${s.added ? addHead(s) : ""}
    <p class="tip">${s.added ? (st.photos.length ? "다른 각도는 +로 2장까지" : "이 부분을 가까이 찍어 올려 주세요. 핀만 찍고 사진이 없으면 결과물에 들어가지 않아요.") : (TIP_ID[s.id] || TIPS[s.parts?.[0]] || TIPS.OTHER) + (st.photos.length ? " · 다른 각도는 +로 2장까지" : "")}</p>
    ${st.none ? "" : `<div class="shots">${st.photos.length || s.added ? "" : exampleSvg(s.id)}${shots}${add}</div>`}
    <div class="row2">
      ${s.need === "ifany" ? `<label class="none-chk"><input type="checkbox" data-act="none" data-id="${s.id}" ${st.none ? "checked" : ""}> 이 옷에는 없어요</label>` : ""}
      ${st.none || s.id.startsWith("full_") ? "" : `<button class="emph-btn ${emphOn ? "on" : ""}" data-act="emph" data-id="${s.id}">★ 이 부분 강조</button>`}
    </div>
    ${emphOn && !st.none ? `<div class="emph"><p>어떤 점을 보여 주고 싶나요? 이 부위는 누끼 세부 컷 한 자리에 꼭 들어가요.</p>
      <div class="types">${EMPH_TYPES.map((t) => `<button data-act="type" data-id="${s.id}" data-t="${t}" class="${st.emph.type === t ? "on" : ""}">${t}</button>`).join("")}</div>
      <input data-act="memo" data-id="${s.id}" maxlength="80" placeholder="한 줄 메모 (예: 새 봉제 방식이라 박음질이 보이게)" value="${esc(st.emph.memo)}" aria-label="강조 메모"></div>` : ""}
  </div>`;
}
function renderCards() {
  const hot = hotRank();
  const f = draw[face];
  // 이 면에 그림 영역이 있는 칸 + 그림에 영역이 없는 칸(앞면에서 보여 줌) + 이 면에 찍은 추가 부위
  const here = [...sil.slots.filter((s) => f.regions[s.id] || (face === "front" && !hasRegion(s.id))), ...allSlots().filter((s) => s.added && s.face === face)];
  const anchors = {};
  for (const s of here) anchors[s.id] = regionBox(face, s.id);
  const L = [], R = [];
  here.sort((a, b) => (anchors[a.id]?.cy ?? 9e3) - (anchors[b.id]?.cy ?? 9e3)).forEach((s) => {
    const a = anchors[s.id];
    if (a && !a.multi && a.cx < 185) L.push(s); else if (a && !a.multi && a.cx > 215) R.push(s); else (L.length <= R.length ? L : R).push(s);
  });
  // 휴대폰에서는 필수 먼저
  const mobile = matchMedia("(max-width: 860px)").matches;
  if (mobile) { const all = [...L, ...R].sort((a, b) => "req ifany opt".indexOf(a.need) - "req ifany opt".indexOf(b.need)); L.length = 0; R.length = 0; L.push(...all); }
  $("#colL").innerHTML = L.map((s) => card(s, hot)).join("");
  $("#colR").innerHTML = R.map((s) => card(s, hot)).join("");
  $("#wholeGrid").innerHTML = C.common.filter((s) => s.id !== "extra").map((s) => card({ ...s, parts: s.part ? [s.part] : [] }, [])).join("");
}
// 부위 중심점. 조각이 여러 개면(양쪽 소매 등) side 쪽 조각을 쓴다. 그림에 없으면 null
function regionBox(fc, id, side) {
  const ad = ADDS.find((a) => a.id === id); if (ad) return { cx: ad.pin.x, cy: ad.pin.y, multi: false };
  if (!draw[fc].regions[id]) return null;
  const tmp = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  tmp.style.cssText = "position:absolute;visibility:hidden"; document.body.appendChild(tmp);
  const boxes = draw[fc].regions[id].map((d) => { tmp.innerHTML = `<path d="${d}"/>`; const b = tmp.getBBox(); return { cx: b.x + b.width / 2, cy: b.y + b.height / 2 }; });
  tmp.remove();
  if (boxes.length === 1) return { ...boxes[0], multi: false };
  boxes.sort((a, b) => a.cx - b.cx);
  const pick = side === "R" ? boxes[boxes.length - 1] : side === "L" ? boxes[0] : { cx: 200, cy: boxes[0].cy };
  return { ...pick, multi: true };
}
function drawLeaders() {
  const svg = $("#leaders"); if (!svg || $("#s2").hidden) return;
  const st = $("#stage").getBoundingClientRect(), g = $("#garment");
  const m = g.getScreenCTM(); let h = "";
  if (getComputedStyle(svg).display !== "none" && m) {
    document.querySelectorAll("#colL .card, #colR .card").forEach((c) => {
      const id = c.dataset.card, left = !!c.closest("#colL");
      const a = regionBox(face, id, left ? "L" : "R"); if (!a) return;
      const p = new DOMPoint(a.cx, a.cy).matrixTransform(m);
      const r = c.getBoundingClientRect();
      if (r.top + 24 < 64 || r.top + 24 > innerHeight - 70) return; // 화면 밖 칸의 선은 그림을 가로지르지 않게 생략
      const x1 = (left ? r.right : r.left) - st.left, y1 = r.top + 24 - st.top, x2 = p.x - st.left, y2 = p.y - st.top;
      const mx = left ? x1 + 20 : x1 - 20;
      h += `<path d="M${x1},${y1} L${mx},${y1} L${x2},${y2}"/><circle cx="${x2}" cy="${y2}" r="4"/>`;
    });
  }
  svg.innerHTML = h;
}
// 누끼 7컷 배정: 전체 앞 · 전체 뒤 + 세부 5 (강조 먼저 → 올린 부위를 많이 찍는 순서로 → 부족하면 보완)
function allocate() {
  const cuts = [{ id: "full_front", name: "전체 앞" }, { id: "full_back", name: "전체 뒤" }].map((c) => ({ ...c, src: S[c.id].photos.length ? "업로드" : "아직", img: S[c.id].photos[0] }));
  const pool = allSlots().filter((s) => !["full_front", "full_back", "full_side"].includes(s.id) && S[s.id].photos.length && !S[s.id].none);
  const em = pool.filter((s) => S[s.id].emph).sort((a, b) => S[a.id].emph.at - S[b.id].emph.at);
  const rest = pool.filter((s) => !S[s.id].emph).sort((a, b) => score(b.parts.length ? b.parts : ["FABRIC"]) - score(a.parts.length ? a.parts : ["FABRIC"]));
  const det = [...em.map((s) => ({ ...s, src: "강조" })), ...rest.map((s) => ({ ...s, src: "업로드" }))].slice(0, 5);
  while (det.length < 5) det.push({ id: "fill", name: !det.some((d) => d.parts?.includes("FABRIC")) && !det.some((d) => d.name === "원단(전체 사진에서)") ? "원단(전체 사진에서)" : "추가 각도(올린 사진에서)", src: "보완" });
  return [...cuts, ...det.map((d) => ({ id: d.id, name: d.name, src: d.src, img: d.id !== "fill" ? S[d.id].photos[0] : null, type: S[d.id]?.emph?.type }))];
}
function renderCuts() {
  $("#cutRow").innerHTML = allocate().map((c, i) => `<li><div class="th">${c.img ? `<img src="${c.img}" alt="">` : i + 1}</div><b>${esc(i < 2 ? c.name : "세부 · " + c.name)}</b><span class="src ${c.src === "강조" ? "s" : c.src === "보완" ? "f" : ""}">${c.src === "강조" ? "★ 강조" + (c.type ? " · " + c.type : "") : c.src === "보완" ? "올린 사진으로 보완" : c.src === "아직" ? "사진을 기다려요" : "올린 사진"}</span></li>`).join("");
}
function progress() {
  const all = allSlots();
  const req = all.filter((s) => s.need === "req"), ifany = all.filter((s) => s.need === "ifany"), opt = all.filter((s) => s.need === "opt");
  const ok = (s) => S[s.id].photos.length > 0 || S[s.id].none;
  const r = req.filter(ok).length, i = ifany.filter(ok).length, o = opt.filter((s) => S[s.id].photos.length).length;
  const e = all.filter((s) => S[s.id].emph).length;
  $("#prog").innerHTML = `<span>필수 <b>${r}/${req.length}</b></span><span>있으면 필수 <b>${i}/${ifany.length}</b></span><span>선택 <b>${o}/${opt.length}</b></span><span>★ 강조 <b>${e}/${MAX_EMPH}</b></span>`;
  const unnamed = ADDS.filter((a) => S[a.id].photos.length && !a.name).length;
  const done = r === req.length && i === ifany.length && !unnamed;
  $("#toS3").disabled = !done;
  $("#toS3").textContent = LIST.some((g, i) => i !== gi && !g.done) ? "저장하고 다음 옷" : "다음: 신청 정보";
  const left = [...req, ...ifany].filter((s) => !ok(s)).map((s) => s.name);
  $("#barMsg").textContent = done ? "필요한 사진이 다 모였어요." : left.length ? `남은 칸: ${left.slice(0, 3).join(", ")}${left.length > 3 ? ` 외 ${left.length - 3}개` : ""}` : "추가한 부위의 이름을 골라 주세요.";
}
function render() { renderGarment(); renderCards(); renderCuts(); progress(); requestAnimationFrame(drawLeaders); }

// 이벤트
document.querySelectorAll(".face button").forEach((b) => (b.onclick = () => { face = b.dataset.face; active = null; render(); }));
$("#addPart").onclick = () => { placing = !placing; render(); };
$("#garment").addEventListener("click", (e) => {
  if (placing) {
    const g = $("#garment"), pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(g.getScreenCTM().inverse());
    if (!$("#garment .ol").isPointInFill(pt)) { $("#addHint").textContent = "옷 안쪽을 눌러 주세요."; return; }
    const id = "add_" + ++addSeq;
    ADDS.push({ id, part: "", name: "", dir: face === "front" ? "앞" : "뒤", pin: { face, x: Math.round(pt.x), y: Math.round(pt.y) } });
    S[id] = blank(); placing = false; active = id; render();
    document.querySelector(`[data-card="${id}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }
  const r = e.target.closest(".rg, .pin"); if (!r) return;
  active = r.dataset.id; render();
  document.querySelector(`[data-card="${active}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
});
let pending = null;
$("#file").onchange = (e) => {
  const f = e.target.files[0]; e.target.value = ""; if (!f || !pending) return;
  const okType = /^image\//.test(f.type) || /\.(heic|heif|jpe?g|png|webp)$/i.test(f.name);
  if (!okType) { alert("사진 파일(jpg·png·heic·webp)만 올릴 수 있어요."); pending = null; return; }
  if (f.size > MAX_FILE) { alert("사진 1장은 50MB까지 올릴 수 있어요."); pending = null; return; }
  S[pending].photos.push(URL.createObjectURL(f)); S[pending].files.push(f);
  active = slotById(pending).region ? pending : active; pending = null; render();
};
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]"); if (!b || b.tagName === "INPUT" || b.tagName === "SELECT") return;
  const id = b.dataset.id, st = S[id];
  if (b.dataset.act === "add") { pending = id; $("#file").click(); }
  if (b.dataset.act === "del") { const i = +b.dataset.i; URL.revokeObjectURL(st.photos[i]); st.photos.splice(i, 1); st.files.splice(i, 1); render(); }
  if (b.dataset.act === "emph") {
    if (!st.emph && Object.values(S).filter((x) => x.emph).length >= MAX_EMPH) { alert(`강조는 ${MAX_EMPH}곳까지 할 수 있어요.`); return; }
    st.emph = st.emph ? null : { type: null, memo: "", at: Date.now() }; active = id; render();
  }
  if (b.dataset.act === "type") { st.emph.type = b.dataset.t; render(); }
  if (b.dataset.act === "dir") { ADDS.find((a) => a.id === id).dir = b.dataset.d; render(); }
  if (b.dataset.act === "deladd") { ADDS = ADDS.filter((a) => a.id !== id); delete S[id]; if (active === id) active = null; render(); }
});
document.addEventListener("change", (e) => {
  const t = e.target;
  if (t.dataset.act === "pname") { const a = ADDS.find((x) => x.id === t.dataset.id), d = C.dictionary[cat.group].find((x) => x.part === t.value);
    a.part = t.value; a.name = d ? d.name : ""; render(); if (!d) document.querySelector(`[data-act="pcustom"][data-id="${a.id}"]`)?.focus(); return; }
  if (t.dataset.act === "none") { const s = S[t.dataset.id]; s.none = t.checked; if (t.checked) { s.photos = []; s.files = []; s.emph = null; } render(); }
});
document.addEventListener("input", (e) => { const t = e.target; if (t.dataset.act === "memo") S[t.dataset.id].emph.memo = t.value;
  if (t.dataset.act === "pcustom") { const i = ADDS.findIndex((x) => x.id === t.dataset.id); ADDS[i].name = t.value.trim();
    t.closest(".card").querySelector(".t b").textContent = addName(ADDS[i], i); renderCuts(); progress(); } });
let rz; addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(() => { if (screen === 2) render(); }, 80); });
addEventListener("scroll", () => { if (screen === 2) drawLeaders(); }, { passive: true });

// ---------- 3. 신청 정보 ----------
function nextGarment() {
  const i = LIST.findIndex((g) => !g.done);
  if (i >= 0) load(i); else { renderSum(); go(3); }
}
$("#toS3").onclick = () => { save(); LIST[gi].done = true; nextGarment(); };
$("#back2").onclick = () => load(LIST.length - 1);
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-nav]"); if (!b) return;
  if (screen === 2) save();
  if (b.dataset.nav === "plan") go(0);
  if (b.dataset.nav === "cat") { renderCats(); go(1); }
  if (b.dataset.nav === "prev") load(gi - 1);
  if (b.dataset.nav === "edit") load(+b.dataset.i);
});

// ---------- 0. 상품 선택 ----------
function renderPlan() {
  document.querySelectorAll("#plan .pl").forEach((l) => (l.querySelector("output").textContent = plan[l.dataset.key]));
  const pkgs = KEYS.flatMap((k) => Array(plan[k]).fill(k)), n = pkgs.length;
  $("#planCount").textContent = n ? `패키지 ${n}개${rateFor(n) ? ` · ${rateFor(n) * 100}% 할인` : ""}` : "1개 이상 골라 주세요";
  $("#planTotal").textContent = won(totalOf(pkgs));
  $("#toCat").disabled = !n;
}
$("#plan").onclick = (e) => {
  const b = e.target.closest("[data-step]"); if (!b) return;
  const k = b.closest(".pl").dataset.key;
  plan[k] = Math.min(20, Math.max(0, plan[k] + +b.dataset.step)); renderPlan();
};
function buildList() { // 이미 올린 옷은 같은 패키지 자리에 그대로 남긴다
  const old = [...LIST];
  LIST = KEYS.flatMap((pkg) => Array.from({ length: plan[pkg] }, () => {
    const i = old.findIndex((g) => g.pkg === pkg);
    return i >= 0 ? old.splice(i, 1)[0] : { pkg, state: null, done: false };
  }));
  gi = 0;
}
$("#toCat").onclick = () => { buildList(); nextGarment(); };
const photoCount = () => Object.values(S).reduce((a, s) => a + s.photos.length, 0);
function renderSum() {
  const rows = LIST.map((g, i) => {
    const slots = Object.values(g.state.S);
    return `<li>옷 ${i + 1} · <b>${PK[g.pkg]}</b> · ${esc(C.categories[g.state.catCode].name)} · 사진 ${slots.reduce((a, s) => a + s.photos.length, 0)}장 · ${won(PRICE[g.pkg])} <button type="button" data-nav="edit" data-i="${i}">수정</button></li>`;
  }).join("");
  $("#orderSum").innerHTML = `<b>패키지 ${LIST.length}개</b><ul>${rows}<li>합계 <b>${won(totalOf(LIST.map((g) => g.pkg)))}</b>${rateFor(LIST.length) ? ` (${rateFor(LIST.length) * 100}% 할인)` : ""} · 결제는 사진 확인 후 이메일로 안내해요</li></ul>`;
}
$("#orderForm").onsubmit = (e) => {
  e.preventDefault(); const f = e.target;
  const bad = !f.brand.value.trim() ? "브랜드명을 적어 주세요." : !f.email.value || !f.email.checkValidity() ? "이메일을 확인해 주세요." : !f.consent.checked ? "개인정보 수집·이용에 동의해 주세요." : "";
  if (bad) { $("#formMsg").textContent = bad; return; }
  if (!API.url) { $("#formMsg").textContent = "접수 서버를 연결하는 중이에요. 잠시 후 다시 시도해 주세요."; return; }
  $("#formMsg").textContent = "";
  send();
};

// ---------- 4. 전송 ----------
let JOB = null; // {orders:[{meta, items, orderId, token}], items: 전체 사진} · 옷 1장 = 접수 1건
const DIR_OF = { front: "앞", back: "뒤" };
function buildItems() {
  const items = []; let seq = 0;
  const first = ["full_front", "full_back", "full_side"]; // 전체 사진을 앞 번호로
  const order = allSlots().sort((a, b) => (first.includes(b.id) ? 1 : 0) - (first.includes(a.id) ? 1 : 0) || first.indexOf(a.id) - first.indexOf(b.id));
  for (const s of order) {
    const st = S[s.id];
    st.files.forEach((file, i) => {
      seq += 1;
      const dir = s.added ? s.added.dir : s.id === "full_side" ? "옆" : DIR_OF[s.face] || "";
      items.push({ seq, slotId: s.id, i, file, url: st.photos[i], status: "wait",
        meta: { seq, slotId: s.id, slotName: s.added ? s.added.name : s.name, part: s.parts[0] || "", direction: dir, need: s.need, emphasis: st.emph ? { type: st.emph.type, memo: st.emph.memo } : null,
          pin: s.added ? s.added.pin : null, originalName: file?.name || `${s.id}_${i + 1}.jpg` } });
    });
  }
  return items;
}
function orderMeta(f) {
  return {
    test: TEST, brand: f.brand.value.trim(), name: f.who.value.trim(), email: f.email.value.trim(), phone: f.phone.value.trim(), instagram: f.instagram.value.trim(),
    memo: f.memo.value.trim(), consent: f.consent.checked, package: LIST[gi].pkg,
    category: { code: catCode, name: cat.name, silhouette: cat.silhouette }, photoCount: photoCount(),
    slots: allSlots().filter((s) => S[s.id].photos.length || S[s.id].none).map((s) => ({ id: s.id, name: s.name, parts: s.parts, photos: S[s.id].photos.length, none: S[s.id].none || undefined,
      added: s.added ? { direction: s.added.dir, pin: s.added.pin } : undefined, emphasis: S[s.id].emph ? { type: S[s.id].emph.type, memo: S[s.id].emph.memo } : undefined })),
    nukkiPlan: allocate().map((c, i) => ({ cut: i + 1, name: c.name, from: c.src })),
  };
}
const guard = (e) => { e.preventDefault(); e.returnValue = ""; };
async function send() {
  const f = $("#orderForm"), bundle = Date.now().toString(36).slice(-4).toUpperCase();
  const orders = LIST.map((g, i) => {
    gi = i; use(g.state.catCode); ({ S, ADDS } = g.state);
    const meta = orderMeta(f);
    if (LIST.length > 1) meta.memo = `[묶음 ${bundle} · ${i + 1}/${LIST.length}] ${meta.memo}`.trim();
    if (rateFor(LIST.length)) meta.memo = `${meta.memo} [수량 할인 ${rateFor(LIST.length) * 100}% · 묶음 합계 ${won(totalOf(LIST.map((x) => x.pkg)))}]`.trim();
    return { meta, items: buildItems(), orderId: null, token: null, finished: false };
  });
  JOB = { orders, items: orders.flatMap((o) => o.items) };
  go(4); await sendAll();
}
async function sendAll() {
  addEventListener("beforeunload", guard);
  for (const o of JOB.orders) {
    if (o.finished) continue;
    try {
      if (!o.orderId) {
        renderSend(stage(o, "이미지 분류 중…"));
        const r = await createOrder(o.meta);
        o.orderId = r.orderId; o.token = r.token; o.folderUrl = r.folderUrl;
      }
    } catch (err) {
      const none = !JOB.orders.some((x) => x.orderId);
      renderSend("", `신청을 보내지 못했어요. ${err.message}`, none, !none); return;
    }
    await sendPhotos(o);
    const failed = o.items.filter((x) => x.status === "fail").length;
    if (failed) { renderSend("", `${failed}장을 보내지 못했어요. 인터넷 연결을 확인하고 다시 보내 주세요.`, false, true); return; }
    try {
      renderSend(stage(o, "접수 확인 중…"));
      await API.post({ action: "finish", orderId: o.orderId, token: o.token });
      o.finished = true; renderSend(stage(o, "접수 확인 중…"));
    } catch (err) {
      renderSend("", `마무리하지 못했어요. ${err.message}`, false, true); return;
    }
  }
  removeEventListener("beforeunload", guard);
  await new Promise((ok) => setTimeout(ok, 600)); // 막대가 끝까지 차는 걸 보여 준다
  renderDone();
}
// 접수 서버가 콘텐츠 팩을 아직 모르면(새 버전 배포 전) 메모에 실제 상품을 적어 받는다. 배포 뒤에는 쓰이지 않는다
async function createOrder(meta) {
  try { return await API.post({ action: "create", order: meta }); }
  catch (err) {
    if (meta.package !== "content" || !/패키지/.test(err.message)) throw err;
    const memo = `★실제 상품: 콘텐츠 팩 249,900원 (패키지·금액 칸 무시) ${meta.memo}`.trim();
    return API.post({ action: "create", order: { ...meta, package: "image", memo } });
  }
}
async function sendPhotos(o) {
  for (const it of o.items) {
    if (it.status === "done") continue;
    it.status = "sending"; renderSend(stage(o, "업로드 중…"));
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const { data, mime, resized } = await prepare(it);
        const r = await API.post({ action: "photo", orderId: o.orderId, token: o.token, photo: { ...it.meta, mime, resized }, data });
        it.status = "done"; it.name = r.name; break;
      } catch (err) {
        it.error = err.message;
        if (attempt === 3) it.status = "fail"; else await new Promise((ok) => setTimeout(ok, 800 * attempt));
      }
    }
  }
}
// 사진 → base64. 너무 크면 긴 변 4096px JPEG 로 줄인다
async function prepare(it) {
  let blob = it.file || (await (await fetch(it.url)).blob());
  let mime = blob.type || ({ heic: "image/heic", heif: "image/heif", png: "image/png", webp: "image/webp" }[(it.meta.originalName.split(".").pop() || "").toLowerCase()] || "image/jpeg");
  let resized = false;
  if (blob.size > SHRINK_OVER && /jpeg|png|webp/.test(mime)) {
    const bmp = await createImageBitmap(blob), k = Math.min(1, 4096 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    blob = await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.92)); mime = "image/jpeg"; resized = true;
  }
  const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1]); r.onerror = no; r.readAsDataURL(blob); });
  return { data, mime, resized };
}
const stage = (o, text) => (JOB.orders.length > 1 ? `옷 ${JOB.orders.indexOf(o) + 1}/${JOB.orders.length} · ${text}` : text);
function renderSend(msg, err = "", restart = false, retry = false) {
  const n = JOB.items.length, d = JOB.items.filter((x) => x.status === "done").length;
  $("#sendMsg").textContent = err || msg;
  $("#sendMsg").classList.toggle("err", !!err);
  // 시작하자마자 조금 채우고, 마지막 확인이 끝나야 100%가 된다
  const pct = JOB.orders.every((o) => o.finished) ? 100 : Math.round(4 + (n ? d / n : 0) * 92);
  $("#sendBar").style.width = pct + "%";
  $("#sendBar").classList.toggle("run", !err);
  $("#sendCount").textContent = `${pct}%`;
  $("#sendRetry").hidden = !retry; $("#sendBack").hidden = !restart;
}
$("#sendRetry").onclick = () => { JOB.items.forEach((x) => { if (x.status === "fail") x.status = "wait"; }); sendAll(); };
$("#sendBack").onclick = () => { removeEventListener("beforeunload", guard); go(3); };

// ---------- 5. 완료 ----------
function renderDone() {
  const first = JOB.orders[0];
  $("#doneId").textContent = JOB.orders.map((o) => o.orderId).join(", ");
  $("#doneMail").textContent = first.meta.email;
  $("#doneTest").hidden = !TEST;
  $("#handoff").hidden = !TEST; // 원본 데이터는 테스트 때만
  if (TEST && first.folderUrl) { $("#doneFolder").href = first.folderUrl; }
  $("#orderJson").textContent = JSON.stringify(JOB.orders.map((o) => ({ orderId: o.orderId, ...o.meta, files: o.items.map((x) => x.name) })), null, 2);
  go(5);
}
$("#another").onclick = () => { const f = $("#orderForm"), keep = { b: f.brand.value, w: f.who.value, e: f.email.value, p: f.phone.value, i: f.instagram.value };
  f.reset(); f.brand.value = keep.b; f.who.value = keep.w; f.email.value = keep.e; f.phone.value = keep.p; f.instagram.value = keep.i; JOB = null; LIST = []; cat = null; gi = 0; go(0); };

// ---------- 시작 ----------
const q = new URLSearchParams(location.search);
// 메인에서 고른 패키지·수량을 그대로 가져온다
if (KEYS.some((k) => q.has(k))) for (const k of KEYS) plan[k] = Math.min(20, Math.max(0, parseInt(q.get(k), 10) || 0));
else if (KEYS.includes(q.get("pkg"))) for (const k of KEYS) plan[k] = k === q.get("pkg") ? 1 : 0;
renderCats(); renderPlan(); go(0);
if (q.get("cat") && C.categories[q.get("cat")]) { buildList(); openCat(q.get("cat")); }
if (TEST) { $("#testFill").hidden = false; }
$("#testFill").onclick = async (e) => { const b = e.currentTarget; b.disabled = true; b.textContent = "채우는 중…"; await testFill(); b.textContent = "테스트 사진으로 채우기"; b.disabled = false; };
if (q.get("demo") && cat) testFill();
if (q.get("face") && cat) { face = q.get("face"); render(); }
if (q.get("step") === "3" && cat) { LIST = [LIST[0]]; save(); LIST[0].done = true; fillForm(); renderSum(); go(3); }
function fillForm() { const f = $("#orderForm"); f.brand.value = "테스트 브랜드"; f.who.value = "테스트 담당자"; f.email.value = "test@example.com"; f.consent.checked = true; }

// 테스트 사진: 칸 이름이 적힌 1200px JPEG 를 만들어 칸마다 채운다 (실제 사진 대신 흐름 확인용)
async function testFill() {
  if (!cat) return;
  const ph = (label, hue, n) => new Promise((ok) => { const c = document.createElement("canvas"); c.width = c.height = 1200; const x = c.getContext("2d");
    const g = x.createLinearGradient(0, 0, 1200, 1200); g.addColorStop(0, `hsl(${hue},14%,84%)`); g.addColorStop(1, `hsl(${hue},16%,60%)`); x.fillStyle = g; x.fillRect(0, 0, 1200, 1200);
    for (let i = 0; i < 2400; i += 24) { x.strokeStyle = "rgba(255,255,255,.12)"; x.lineWidth = 4; x.beginPath(); x.moveTo(i, 0); x.lineTo(0, i); x.stroke(); }
    x.fillStyle = "rgba(0,0,0,.6)"; x.textAlign = "center"; x.font = "700 96px sans-serif"; x.fillText(label, 600, 600);
    x.font = "500 44px sans-serif"; x.fillText(`TEST · ${cat.name} · ${n}`, 600, 690);
    c.toBlob((b) => ok(new File([b], `test_${label}_${n}.jpg`, { type: "image/jpeg" })), "image/jpeg", 0.85); });
  const fill = async (id, n = 1) => { for (let i = 0; i < n; i++) { const f = await ph(slotById(id).name.split("(")[0], 200 + i * 30, S[id].files.length + 1); S[id].files.push(f); S[id].photos.push(URL.createObjectURL(f)); } };
  for (const id of ["full_front", "full_back"]) await fill(id);
  for (const s of sil.slots.filter((s) => s.need === "req")) await fill(s.id);
  for (const [i, s] of sil.slots.filter((s) => s.need === "ifany").entries()) i % 2 ? (S[s.id].none = true) : await fill(s.id);
  await fill(sil.slots.find((s) => s.need === "req").id); // 다른 각도 1장
  await fill("fabric");
  const em = sil.slots.find((s) => s.need === "req" && S[s.id].files.length);
  S[em.id].emph = { type: "봉제·스티치", memo: "테스트 강조 메모", at: 1 };
  const id = "add_" + ++addSeq, pin = { face: "front", x: 150, y: 250 };
  ADDS.push({ id, part: "OTHER", name: "테스트 패치", dir: "앞", pin }); S[id] = blank(); await fill(id);
  active = em.id; render();
}
