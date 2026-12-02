// 화면 QA 점검 (개발용): 브라우저 콘솔에서 eval(await (await fetch("/backend/qa_check.js")).text())
(() => {
  const W = innerWidth, out = { vw: W, vh: innerHeight, overflowX: document.documentElement.scrollWidth - W };
  const vis = (el) => { const s = getComputedStyle(el); if (s.display === "none" || s.visibility === "hidden") return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const clipped = (el) => { for (let p = el.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o === "hidden" || o === "auto" || o === "scroll") return true; } return false; };
  const scr = document.querySelector("main:not([hidden])") || document.body;
  out.offX = [...scr.querySelectorAll("*")].filter((el) => vis(el) && !clipped(el)).filter((el) => { const r = el.getBoundingClientRect(); return r.right > W + 1 || r.left < -1; })
    .slice(0, 6).map((el) => `${el.tagName}.${[...el.classList].join(".")}:${Math.round(el.getBoundingClientRect().left)}-${Math.round(el.getBoundingClientRect().right)}`);
  // 글자가 칸 밖으로 넘치는지 (줄바꿈 안 되는 글자)
  out.textOverflow = [...scr.querySelectorAll("button, b, span, label, a, h1, h3, p, small, em")].filter((el) => vis(el) && el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).overflow === "visible" && el.clientWidth > 0)
    .slice(0, 6).map((el) => `${el.tagName}.${[...el.classList].join(".")}:"${el.textContent.trim().slice(0, 14)}"`);
  // 카드끼리 / 카드와 옷 그림이 겹치는지
  const boxes = [...scr.querySelectorAll(".card, .figure, .cuts, .whole h3, .sum, .consent, .btns, .sendbox")].filter(vis).map((el) => [el, el.getBoundingClientRect()]);
  const fig = getComputedStyle(document.querySelector(".figure") || document.body).position === "sticky";
  out.overlap = [];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const [a, ra] = boxes[i], [b, rb] = boxes[j];
    if (a.contains(b) || b.contains(a)) continue;
    if (fig && (a.classList.contains("figure") || b.classList.contains("figure")) && matchMedia("(max-width: 860px)").matches) continue; // 휴대폰에선 그림이 위에 붙어 다님(의도)
    const ix = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left), iy = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
    if (ix > 2 && iy > 2) out.overlap.push(`${a.className.split(" ")[0]}×${b.className.split(" ")[0]}`);
  }
  out.overlap = out.overlap.slice(0, 6);
  // 점선 끝점이 옷 그림 안에 있는지
  const lead = document.querySelector("#leaders"), g = document.querySelector("#garment");
  if (lead && vis(lead) && g && vis(g)) {
    const gr = g.getBoundingClientRect(), sr = document.querySelector("#stage").getBoundingClientRect();
    const pts = [...lead.querySelectorAll("circle")].map((c) => [sr.left + +c.getAttribute("cx"), sr.top + +c.getAttribute("cy")]);
    out.leaders = pts.length; out.leadersOutside = pts.filter(([x, y]) => x < gr.left - 2 || x > gr.right + 2 || y < gr.top - 2 || y > gr.bottom + 2).length;
  }
  // 작은 터치 영역 (휴대폰)
  if (W < 600) out.smallTap = [...scr.querySelectorAll("button, a, input[type=checkbox], select")].filter(vis).filter((el) => { const r = el.getBoundingClientRect(); return r.height < 24 || r.width < 24; }).slice(0, 6).map((el) => `${el.tagName}.${el.className}:"${el.textContent.trim().slice(0, 8)}"`);
  return out;
})()
