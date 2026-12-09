// 신청 의류 → 종류·사진 저장 → 옷별 상품 선택 → 신청 정보 → 전송 → 완료
const C = window.UPLOAD_CONFIG, D = window.DRAWINGS, API = window.TB_API;
const $ = (s, el = document) => el.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const MAX_EMPH = 3, MAX_ADD = 3, K = 20; // 강조 최대 개수, 부위 추가 최대 개수, 카테고리 데이터가 적을 때 대분류 비중에 기대는 정도
const MAX_FILE = 50 * 1024 * 1024, SHRINK_OVER = 14 * 1024 * 1024; // 받는 최대 크기, 이보다 크면 줄여서 보냄
const won = (n) => n.toLocaleString("ko-KR") + "원";
const TEST = API.test; // ?test=1 이면 테스트 신청 (시트·폴더에 테스트로 표시)
let LIST = [], editing = null, db = null, testFilling = false;
let lastDraftTime = 0;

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
  document.querySelectorAll("[data-garment]").forEach((el) => {
    const index = LIST.findIndex((g) => g.id === editing?.id);
    el.textContent = index < 0 ? "의류 추가" : garmentName(index);
  });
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
function slotsFor(silhouette, added) {
  const s = silhouette.slots.map((x) => ({ ...x, region: true }));
  const common = C.common.filter((x) => x.id !== "extra").map((x) => ({ ...x, parts: x.part ? [x.part] : [], region: false }));
  const adds = added.map((a, i) => ({ id: a.id, name: addName(a, i), parts: [a.part || "OTHER"], face: a.pin.face, need: "opt", region: false, added: a, no: i + 1 }));
  return [...s, ...common, ...adds];
}
const allSlots = () => slotsFor(sil, ADDS);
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
function showCat() {
  $(".cuts").hidden = Boolean(editing.pkg && !PRODUCTS[editing.pkg].cutout);
  $("#cutNote").hidden = $(".cuts").hidden; // 누끼가 없는 상품에는 누끼 안내를 감춘다
  $("#crumb").textContent = `${cat.top} › ${cat.name} · 옷 그림: ${sil.name}`;
  go(2); render();
}
function openCat(code) {
  if (catCode !== code) {
    if (countPhotos(S) && !confirm("옷 종류를 바꾸면 올린 사진을 새로 골라야 해요. 바꿀까요?")) return;
    releasePhotos(S, editing.state?.S);
    use(code); ADDS = []; S = {};
    allSlots().forEach((s) => (S[s.id] = blank()));
  }
  showCat();
}
function editGarment(g) {
  editing = g;
  if (g.state) {
    use(g.state.catCode);
    S = Object.fromEntries(Object.entries(g.state.S).map(([id, s]) =>
      [id, { ...s, photos: [...s.photos], files: [...s.files], emph: s.emph ? { ...s.emph } : null }]));
    ADDS = g.state.ADDS.map((a) => ({ ...a, pin: { ...a.pin } }));
    addSeq = ADDS.reduce((max, a) => Math.max(max, Number(a.id.split("_")[1])), 0);
    showCat();
  } else {
    renderCats(); go(1);
  }
}
const blank = () => ({ photos: [], files: [], none: false, emph: null });
const countPhotos = (slots) => Object.values(slots).reduce((n, s) => n + s.photos.length, 0);
function releasePhotos(slots, kept = {}) {
  const retained = new Set(Object.values(kept).flatMap((s) => s.photos));
  for (const s of Object.values(slots)) {
    s.photos.filter((url) => !retained.has(url)).forEach((url) => URL.revokeObjectURL(url));
  }
}
function releaseEditPhotos(slots) { releasePhotos(slots, editing.state?.S); }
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
    ${emphOn && !st.none ? `<div class="emph"><p>어떤 점을 보여 주고 싶나요? 누끼를 신청하면 이 부위가 세부 컷 한 자리에 들어가요.</p>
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
function photoStatus(all, slots) {
  const req = all.filter((s) => s.need === "req"), ifany = all.filter((s) => s.need === "ifany"), opt = all.filter((s) => s.need === "opt");
  const ok = (s) => slots[s.id].photos.length > 0 || slots[s.id].none;
  const missing = [...req, ...ifany].filter((s) => !ok(s));
  const unnamed = all.some((s) => s.added && slots[s.id].photos.length && !s.added.name);
  return { req, ifany, opt, ok, missing, unnamed };
}
function progress() {
  const all = allSlots();
  const { req, ifany, opt, ok, missing, unnamed } = photoStatus(all, S);
  const r = req.filter(ok).length, i = ifany.filter(ok).length, o = opt.filter((s) => S[s.id].photos.length).length;
  const e = all.filter((s) => S[s.id].emph).length;
  $("#prog").innerHTML = `<span>필수 <b>${r}/${req.length}</b></span><span>있으면 필수 <b>${i}/${ifany.length}</b></span><span>선택 <b>${o}/${opt.length}</b></span><span>★ 강조 <b>${e}/${MAX_EMPH}</b></span>`;
  $("#barMsg").textContent = missing.length ? `남은 칸: ${missing.slice(0, 3).map((s) => s.name).join(", ")}${missing.length > 3 ? ` 외 ${missing.length - 3}개` : ""}`
    : unnamed ? "추가한 부위의 이름을 골라 주세요." : "필요한 사진이 다 모였어요.";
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
  const f = e.target.files[0]; e.target.value = ""; if (!f || !pending || testFilling || screen !== 2) return;
  const okType = /^image\//.test(f.type) || /\.(heic|heif|jpe?g|png|webp)$/i.test(f.name);
  if (!okType) { alert("사진 파일(jpg·png·heic·webp)만 올릴 수 있어요."); pending = null; return; }
  if (f.size > MAX_FILE) { alert("사진 1장은 50MB까지 올릴 수 있어요."); pending = null; return; }
  if (f.size > 20 * 1024 * 1024 && !/\.(jpe?g|png|webp)$/i.test(f.name) && !/^image\/(jpeg|png|webp)$/.test(f.type)) { alert("20MB가 넘는 HEIC 사진은 올릴 수 없어요. JPG로 바꾸거나 더 낮은 화질로 찍어 주세요."); pending = null; return; }
  if (countPhotos(S) >= 40) { alert("옷 한 벌에 사진은 40장까지 올릴 수 있어요."); pending = null; return; }
  S[pending].photos.push(URL.createObjectURL(f)); S[pending].files.push(f);
  active = slotById(pending).region ? pending : active; pending = null; render();
};
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]"); if (!b || b.tagName === "INPUT" || b.tagName === "SELECT" || testFilling) return;
  const id = b.dataset.id, st = S[id];
  if (b.dataset.act === "add") { pending = id; $("#file").click(); }
  if (b.dataset.act === "del") { const i = +b.dataset.i; releaseEditPhotos({ [id]: { photos: [st.photos[i]] } }); st.photos.splice(i, 1); st.files.splice(i, 1); render(); }
  if (b.dataset.act === "emph") {
    if (!st.emph && Object.values(S).filter((x) => x.emph).length >= MAX_EMPH) { alert(`강조는 ${MAX_EMPH}곳까지 할 수 있어요.`); return; }
    st.emph = st.emph ? null : { type: null, memo: "", at: Date.now() }; active = id; render();
  }
  if (b.dataset.act === "type") { st.emph.type = b.dataset.t; render(); }
  if (b.dataset.act === "dir") { ADDS.find((a) => a.id === id).dir = b.dataset.d; render(); }
  if (b.dataset.act === "deladd") { releaseEditPhotos({ [id]: st }); ADDS = ADDS.filter((a) => a.id !== id); delete S[id]; if (active === id) active = null; render(); }
});
document.addEventListener("change", (e) => {
  const t = e.target;
  if (t.dataset.act === "pname") { const a = ADDS.find((x) => x.id === t.dataset.id), d = C.dictionary[cat.group].find((x) => x.part === t.value);
    a.part = t.value; a.name = d ? d.name : ""; render(); if (!d) document.querySelector(`[data-act="pcustom"][data-id="${a.id}"]`)?.focus(); return; }
  if (t.dataset.act === "none") { const s = S[t.dataset.id]; s.none = t.checked; if (t.checked) { releaseEditPhotos({ [t.dataset.id]: s }); s.photos = []; s.files = []; s.emph = null; } render(); }
});
document.addEventListener("input", (e) => { const t = e.target; if (t.dataset.act === "memo") S[t.dataset.id].emph.memo = t.value;
  if (t.dataset.act === "pcustom") { const i = ADDS.findIndex((x) => x.id === t.dataset.id); ADDS[i].name = t.value.trim();
    t.closest(".card").querySelector(".t b").textContent = addName(ADDS[i], i); renderCuts(); progress(); } });
let rz; addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(() => { if (screen === 2) render(); }, 80); });
addEventListener("scroll", () => { if (screen === 2) drawLeaders(); }, { passive: true });

// ---------- 0. 신청 의류 (신청 전, 이 기기에만 저장) ----------
// 의류 A … Z, 그다음은 AA, AB …
const garmentName = (i) => "의류 " + (i >= 26 ? String.fromCharCode(64 + Math.floor(i / 26)) : "") + String.fromCharCode(65 + (i % 26));
function newGarment(pkg = "") {
  lastDraftTime = Math.max(Date.now(), lastDraftTime + 1);
  const entropy = crypto.getRandomValues(new Uint32Array(2)).join("-");
  return { id: `${lastDraftTime}-${entropy}`, pkg, state: null, dismissed: false };
}

function storageUnavailable() {
  $("#draftNotice").textContent = "브라우저에 임시저장할 수 없어요. 이 창을 열어 두고 신청해 주세요.";
}
async function writeDrafts(action) {
  if (!db) return false;
  try {
    await Drafts.run(db, "readwrite", action);
    return true;
  } catch {
    $("#draftNotice").textContent = "최근 변경을 브라우저에 임시저장하지 못했어요. 이 창을 열어 두고 신청해 주세요.";
    return false;
  }
}
function persist(g) {
  const state = g.state;
  if (!state) return writeDrafts((store) => store.put(g));
  // 미리보기 주소는 이 페이지에서만 유효하다. 실제 사진 파일을 저장한다.
  const slots = Object.fromEntries(Object.entries(state.S).map(([id, s]) =>
    [id, { files: s.files, none: s.none, emph: s.emph }]));
  return writeDrafts((store) => store.put({ ...g, state: { ...state, S: slots } }));
}
function restore(g) {
  if (g.state) {
    for (const s of Object.values(g.state.S)) s.photos = s.files.map((file) => URL.createObjectURL(file));
  }
  return g;
}

const listEstimate = () => estimateOrder(LIST.filter((g) => g.pkg).map((g) => [g.pkg, 1]));
function photosReady(g) {
  if (!g.state) return false;
  const { catCode, S, ADDS } = g.state;
  const { missing, unnamed } = photoStatus(slotsFor(C.silhouettes[C.categories[catCode].silhouette], ADDS), S);
  return !missing.length && !unnamed;
}
function contents(product) {
  return PRODUCT_OPTIONS.filter(({ field }) => product[field]).map(({ label, field, unit }) =>
    `${label} ${product[field]}${unit}`).join(" + ");
}
function recommendation(g, discount) {
  if (!g.pkg || g.pkg === "full" || g.dismissed) return "";
  const product = PRODUCTS[g.pkg];
  const extra = Object.fromEntries(PRODUCT_OPTIONS.map(({ field }) => [field, PRODUCTS.full[field] - product[field]]));
  const diff = estimateOrder(LIST.filter((x) => x.pkg).map((x) => [x === g ? "full" : x.pkg, 1])).total - listEstimate().total;
  return `<div class="upgrade">
    <div><b>${won(diff)} 더하면 풀 패키지</b><p>${contents(extra)} 추가${discount ? " · 수량 할인 적용 차액" : ""}</p></div>
    <button class="btn btn-gray btn-sm" data-list="upgrade" type="button">풀 패키지로 바꾸기</button>
    <button class="draft-link upgrade-close" data-list="dismiss" type="button" aria-label="풀 패키지 추천 닫기">×</button>
  </div>`;
}
function garmentCard(g, i, discount) {
  const product = PRODUCTS[g.pkg];
  const slots = g.state?.S;
  const photos = slots ? ["full_front", "full_back", "full_side", ...Object.keys(slots).filter((id) => !id.startsWith("full_"))]
    .flatMap((id) => (slots[id]?.photos || []).map((url, j) => ({ url, name: slots[id].files[j].name }))) : [];
  const thumbnails = photos.map(({ url, name }) => `<img loading="lazy" src="${url}" alt="${esc(name || "옷 사진")}" title="${esc(name)}">`);
  const title = `${garmentName(i)}${g.state ? " · " + esc(C.categories[g.state.catCode].name) : ""}`;
  return `<article class="draft-card" data-id="${g.id}">
    <div class="draft-head"><h2>${title}</h2><div>
      <button class="draft-link" data-list="edit" type="button">${g.state ? "사진 수정" : "종류 선택 · 사진 올리기"}</button>
      <button class="draft-link" data-list="delete" type="button">삭제</button>
    </div></div>
    ${photos.length ? `<p class="draft-photo-count">사진 ${photos.length}장${photosReady(g) ? "" : " · 확인할 칸이 있어요"}</p><div class="draft-photos">${thumbnails.slice(0, 4).join("")}</div>` : '<p class="draft-photo-count">올린 사진이 없어요.</p>'}
    ${photos.length > 4 ? `<details class="draft-more"><summary>사진 ${photos.length - 4}장 더 보기</summary><div class="draft-photos">${thumbnails.slice(4).join("")}</div></details>` : ""}
    <div class="draft-options" role="group" aria-label="${garmentName(i)} 상품 선택">
      ${PRODUCT_OPTIONS.map(({ label, field }) => `<label><input type="checkbox" data-option="${field}" ${product?.[field] ? "checked" : ""}> ${label}</label>`).join("")}
    </div>
    <div class="draft-price" aria-live="polite">${product ? `<div><b>${product.name}</b><span>${contents(product)}</span></div><strong>${won(product.price)}</strong>` : "<span>필요한 상품을 골라 주세요.</span>"}</div>
    ${recommendation(g, discount)}
  </article>`;
}
function renderList() {
  const { count, discount, total } = listEstimate();
  const expanded = new Set([...document.querySelectorAll("#draftList details[open]")].map((el) => el.closest(".draft-card").dataset.id));
  $("#draftList").innerHTML = LIST.length ? LIST.map((g, i) => garmentCard(g, i, discount)).join("")
    : '<p class="draft-empty">옷을 추가해 사진을 올려 보세요.</p>';
  document.querySelectorAll("#draftList details").forEach((el) => { el.open = expanded.has(el.closest(".draft-card").dataset.id); });
  $("#clearDrafts").hidden = !LIST.length;
  $("#toInfo").disabled = !LIST.length;
  $("#listMsg").textContent = "";
  $("#planCount").textContent = count ? `합계 · 옷 ${count}벌${discount ? ` · ${won(discount)} 할인` : ""}` : "합계";
  $("#planTotal").textContent = won(total);
}
function resetEditor() {
  editing = null; cat = null; catCode = null; S = {}; ADDS = []; pending = null; addSeq = 0;
}
function showList() { resetEditor(); renderList(); go(0); }
function keepGarment() {
  const g = editing;
  releasePhotos(g.state?.S || {}, S);
  g.state = { catCode, S, ADDS };
  if (!LIST.includes(g)) LIST.push(g);
  return persist(g);
}

$("#addGarment").onclick = () => editGarment(newGarment());
$("#clearDrafts").onclick = () => {
  if (!confirm("임시저장한 옷과 사진을 모두 지울까요?")) return;
  LIST.forEach((g) => releasePhotos(g.state?.S || {}));
  LIST = [];
  writeDrafts((store) => store.clear());
  renderList();
  $("#addGarment").focus();
};
$("#draftList").onclick = (e) => {
  const button = e.target.closest("[data-list]");
  if (!button) return;
  const id = button.closest(".draft-card").dataset.id;
  const g = LIST.find((row) => row.id === id);
  const action = button.dataset.list;
  if (action === "edit") { editGarment(g); return; }
  if (action === "delete") {
    if (countPhotos(g.state?.S || {}) && !confirm("이 옷과 올린 사진을 목록에서 지울까요?")) return;
    releasePhotos(g.state?.S || {});
    LIST = LIST.filter((row) => row !== g);
    writeDrafts((store) => store.delete(id));
  } else {
    if (action === "upgrade") g.pkg = "full";
    if (action === "dismiss") g.dismissed = true;
    persist(g);
  }
  renderList();
  ($(`[data-id="${id}"] [data-list="edit"]`) || $("#addGarment")).focus({ preventScroll: true });
};
$("#draftList").onchange = (e) => {
  const choice = e.target;
  if (!choice.matches("[data-option]")) return;
  const card = choice.closest(".draft-card");
  const g = LIST.find((row) => row.id === card.dataset.id);
  const options = [...card.querySelectorAll("[data-option]:checked")].map((el) => el.dataset.option);
  g.pkg = productFor(options);
  persist(g);
  renderList();
  if (g.pkg === "full" && !options.includes("cutout")) $("#listMsg").textContent = "컨셉샷과 숏폼을 함께 고르면 풀 패키지로 적용돼요(누끼 7컷 포함).";
  $(`[data-id="${g.id}"] [data-option="${choice.dataset.option}"]`).focus({ preventScroll: true });
};
$("#saveGarment").onclick = async () => {
  if (testFilling || !editing) return;
  const button = $("#saveGarment");
  button.disabled = true;
  $("#s2").inert = true;
  await keepGarment();
  showList();
  $("#s2").inert = false;
  button.disabled = false;
};
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-nav]"); if (!b || testFilling) return;
  if (b.dataset.nav === "list") { releaseEditPhotos(S); showList(); }
  if (b.dataset.nav === "cat") { renderCats(); go(1); }
});

// ---------- 3. 신청 정보 ----------
$("#toInfo").onclick = () => {
  const i = LIST.findIndex((g) => !g.pkg || !photosReady(g));
  if (i >= 0) {
    const g = LIST[i];
    $("#listMsg").textContent = `${garmentName(i)}${g.pkg ? "의 필요한 사진과 부위 정보를 채워 주세요." : "에 필요한 상품을 골라 주세요."}`;
    const card = $(`[data-id="${g.id}"]`);
    $(g.pkg ? '[data-list="edit"]' : "[data-option]", card).focus();
    return;
  }
  renderSum(); go(3);
};
$("#back2").onclick = showList;
function renderSum() {
  const { count, discount, total } = listEstimate();
  const rows = LIST.map((g, i) => `<li>${garmentName(i)} · <b>${PRODUCTS[g.pkg].name}</b> · ${esc(C.categories[g.state.catCode].name)} · 사진 ${countPhotos(g.state.S)}장 · ${won(PRODUCTS[g.pkg].price)}</li>`).join("");
  $("#orderSum").innerHTML = `<b>옷 ${count}벌</b><ul>${rows}<li>합계 <b>${won(total)}</b>${discount ? ` (수량 할인 ${won(discount)})` : ""} · 계좌이체 선결제 (사진 확인 후 결제 금액과 입금 계좌를 이메일로 안내해요)</li></ul>`;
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
let JOB = null; // 옷 1벌 = 접수 1건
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
function orderMeta(f, pkg) {
  return {
    test: TEST, brand: f.brand.value.trim(), name: f.who.value.trim(), email: f.email.value.trim(), phone: f.phone.value.trim(), instagram: f.instagram.value.trim(),
    memo: `${f.memo.value.trim()} [작업 예시 사용: ${f.exampleConsent.checked ? "동의" : "미동의"}]`.trim(),
    consent: f.consent.checked, package: pkg,
    category: { code: catCode, name: cat.name, silhouette: cat.silhouette }, photoCount: countPhotos(S),
    slots: allSlots().filter((s) => S[s.id].photos.length || S[s.id].none).map((s) => ({ id: s.id, name: s.name, parts: s.parts, photos: S[s.id].photos.length, none: S[s.id].none || undefined,
      added: s.added ? { direction: s.added.dir, pin: s.added.pin } : undefined, emphasis: S[s.id].emph ? { type: S[s.id].emph.type, memo: S[s.id].emph.memo } : undefined })),
    nukkiPlan: PRODUCTS[pkg].cutout ? allocate().map((c, i) => ({ cut: i + 1, name: c.name, from: c.src })) : [],
  };
}
const guard = (e) => { e.preventDefault(); e.returnValue = ""; };
async function send() {
  const f = $("#orderForm"), bundle = Date.now().toString(36).slice(-4).toUpperCase();
  const { count, discount, total } = listEstimate();
  const amounts = garmentAmounts(LIST.map((g) => g.pkg));
  const orders = LIST.map((g, i) => {
    use(g.state.catCode); ({ S, ADDS } = g.state);
    const meta = orderMeta(f, g.pkg);
    if (count > 1) meta.memo = `[묶음 ${bundle} · ${i + 1}/${count}]${discount ? ` [옷 ${count}벌 · 수량 할인 ${won(discount)} · 묶음 합계 ${won(total)}]` : ""} ${meta.memo}`.trim();
    meta.memo = actualProductMemo(meta); // 옛 서버의 가격표와 달라 실제 상품·금액을 늘 메모에 남긴다
    meta.amount = amounts[i];
    const items = buildItems();
    // 같은 의류를 다시 보내도 접수가 두 번 생기지 않게 하는 열쇠 (사진을 바꾸면 새 접수)
    meta.requestKey = `${g.id}|${g.pkg}|${items.length}|${items.reduce((a, x) => a + (x.file?.size || 0), 0)}|${meta.email}`.slice(0, 200);
    return { draftId: g.id, meta, items, orderId: null, token: null, finished: false };
  });
  resetEditor();
  JOB = { orders, total, items: orders.flatMap((o) => o.items) };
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
        if (r.done) { o.done = true; o.items.forEach((x) => { x.status = "done"; }); } // 이미 접수된 의류
      }
    } catch (err) {
      const none = !JOB.orders.some((x) => x.orderId);
      renderSend("", `신청을 보내지 못했어요. ${err.message}`, none, !none); return;
    }
    if (!o.done) await sendPhotos(o);
    const failed = o.items.filter((x) => x.status === "fail").length;
    if (failed) { renderSend("", `${failed}장을 보내지 못했어요. 인터넷 연결을 확인하고 다시 보내 주세요.`, false, true); return; }
    try {
      renderSend(stage(o, "접수 확인 중…"));
      const last = o === JOB.orders[JOB.orders.length - 1]; // 접수 메일은 묶음당 한 통
      if (!o.done) await API.post({ action: "finish", orderId: o.orderId, token: o.token, ...(last ? { receipt: { ids: JOB.orders.map((x) => x.orderId), total: JOB.total } } : {}) });
      o.finished = true;
      const g = LIST.find((row) => row.id === o.draftId);
      LIST = LIST.filter((row) => row.id !== o.draftId);
      await writeDrafts((store) => store.delete(o.draftId));
      releasePhotos(g?.state?.S || {});
      renderSend(stage(o, "접수 확인 중…"));
    } catch (err) {
      renderSend("", `마무리하지 못했어요. ${err.message}`, false, true); return;
    }
  }
  removeEventListener("beforeunload", guard);
  await new Promise((ok) => setTimeout(ok, 600)); // 막대가 끝까지 차는 걸 보여 준다
  renderDone();
}
function actualProductMemo(meta) {
  const product = PRODUCTS[meta.package];
  return `★실제 상품: ${product.name} ${won(product.price)} (패키지·금액 칸 무시) ${meta.memo}`.trim();
}
// 구버전 서버가 모르는 상품은 이미지 팩으로 접수하고 실제 상품은 메모 첫 줄에 남긴다.
async function createOrder(meta) {
  try { return await API.post({ action: "create", order: meta }); }
  catch (err) {
    if (meta.package === "image" || !/패키지/.test(err.message)) throw err;
    return API.post({ action: "create", order: { ...meta, package: "image" } });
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
const stage = (o, text) => (JOB.orders.length > 1 ? `의류 ${JOB.orders.indexOf(o) + 1}/${JOB.orders.length} · ${text}` : text);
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
  if (TEST && first.folderUrl) { $("#doneFolder").href = first.folderUrl; }
  go(5);
}
$("#another").onclick = () => { const f = $("#orderForm"), keep = { b: f.brand.value, w: f.who.value, e: f.email.value, p: f.phone.value, i: f.instagram.value };
  f.reset(); f.brand.value = keep.b; f.who.value = keep.w; f.email.value = keep.e; f.phone.value = keep.p; f.instagram.value = keep.i; JOB = null; showList(); };

// ---------- 시작 ----------
const q = new URLSearchParams(location.search);
async function start() {
  go(0);
  try {
    db = await Drafts.open(TEST);
    const rows = await Drafts.run(db, "readonly", (store) => store.getAll());
    LIST = rows.map(restore);
    if (LIST.length) lastDraftTime = Number(LIST[LIST.length - 1].id.split("-")[0]);
    $("#draftNotice").textContent = "이 기기에만 임시저장돼요.";
  } catch {
    db = null;
    storageUnavailable();
  }
  const keys = Object.keys(PRODUCTS);
  const preset = q.get("pkg");
  const seeded = [];
  if (history.state?.draftPreset !== location.search) {
    if (keys.some((k) => q.has(k))) {
      for (const key of keys) {
        const n = Math.min(99, Math.max(0, parseInt(q.get(key), 10) || 0));
        for (let i = 0; i < n; i++) seeded.push(newGarment(key));
      }
    } else if (keys.includes(preset)) seeded.push(newGarment(preset));
    if (seeded.length) {
      LIST.push(...seeded);
      const saved = await writeDrafts((store) => { seeded.forEach((g) => store.put(g)); });
      if (saved) history.replaceState({ ...history.state, draftPreset: location.search }, "");
    }
  }
  renderList();
  $("#addGarment").disabled = false;
  $("#testFill").hidden = !TEST;
  const code = q.get("cat");
  if (C.silhouettes[C.categories[code]?.silhouette]) {
    editGarment(seeded[0] || LIST.find((g) => !g.state) || newGarment("full"));
    openCat(code);
    if (q.get("face") === "back") { face = "back"; render(); }
    if (TEST && (q.get("demo") || q.get("step") === "3")) await fillTestPhotos();
    if (TEST && q.get("step") === "3" && !LIST.some((g) => g !== editing)) {
      await keepGarment(); resetEditor(); fillForm(); renderList(); $("#toInfo").click();
    }
  }
}
start();
$("#testFill").onclick = fillTestPhotos;
async function fillTestPhotos() {
  if (!cat || testFilling) return;
  testFilling = true;
  const b = $("#testFill");
  b.disabled = true; b.textContent = "채우는 중…"; $("#saveGarment").disabled = true;
  try { await testFill(); }
  finally {
    b.textContent = "테스트 사진으로 채우기"; b.disabled = false;
    testFilling = false; $("#saveGarment").disabled = false;
  }
}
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
  const fill = async (id, n = 1) => {
    const s = S[id];
    for (let i = s.files.length; i < n && countPhotos(S) < 40; i++) {
      const f = await ph(slotById(id).name.split("(")[0], 200 + i * 30, i + 1);
      s.files.push(f); s.photos.push(URL.createObjectURL(f)); s.none = false;
    }
  };
  for (const id of ["full_front", "full_back"]) await fill(id);
  for (const s of sil.slots.filter((s) => s.need === "req")) await fill(s.id);
  for (const [i, s] of sil.slots.filter((s) => s.need === "ifany" && !S[s.id].files.length).entries()) i % 2 ? (S[s.id].none = true) : await fill(s.id);
  await fill(sil.slots.find((s) => s.need === "req").id, 2); // 다른 각도 1장
  await fill("fabric");
  const em = sil.slots.find((s) => s.need === "req" && S[s.id].files.length);
  if (em && !S[em.id].emph && Object.values(S).filter((s) => s.emph).length < MAX_EMPH) {
    S[em.id].emph = { type: "봉제·스티치", memo: "테스트 강조 메모", at: 1 };
  }
  if (ADDS.length < MAX_ADD && !ADDS.some((a) => a.name === "테스트 패치")) {
    const id = "add_" + ++addSeq, pin = { face: "front", x: 150, y: 250 };
    ADDS.push({ id, part: "OTHER", name: "테스트 패치", dir: "앞", pin }); S[id] = blank(); await fill(id);
  }
  active = em?.id; render();
}
