// 모든 페이지 공통: 상단 메뉴·하단·움직임. 메뉴는 여기만 고치면 전체에 반영된다
(() => {
  const root = document.currentScript.dataset.root || "";
  const page = document.body.dataset.page || "";
  // 시연 자리(.needs-asset)는 내 컴퓨터에서만 보인다. 소재를 넣으면 그 칸의 needs-asset을 지운다
  if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) document.documentElement.classList.add("preview");

  // 서비스 소개서 PDF를 만들면 여기에 경로를 적는다 (예: "assets/brochure.pdf"). 비어 있으면 요청 폼으로 간다
  const BROCHURE = "";

  const MENU = [
    ["home", "2027 S/S 패키지", ""],
    ["pricing", "가격", "#pricing"],
    ["marketing", "마케팅", "marketing/"],
    ["guide", "이용 안내", "guide/"],
    ["work", "작업", "work/", "needs-asset"],
    ["contact", "Contact", "contact/"],
  ];
  const links = MENU.map(([key, name, path, cls = ""]) =>
    `<a class="${cls}" href="${root + path || "./"}"${key === page ? ' aria-current="page"' : ""}>${name}</a>`).join("");

  const header = document.getElementById("site-header");
  if (header) {
    header.className = "nav";
    header.innerHTML = `<div class="wrap nav-in">
      <a class="logo" href="${root || "./"}">tobebrander</a>
      <nav class="nav-links" id="menu" aria-label="주요 메뉴">${links}</nav>
      <div class="nav-cta">
        <a class="btn btn-gray btn-sm" href="${BROCHURE ? root + BROCHURE : root + "contact/?topic=brochure"}">서비스 소개서</a>
        ${page === "marketing"
          ? `<a class="btn btn-sm" href="${root}contact/?topic=marketing">상담하기</a>`
          : `<a class="btn btn-sm" href="${root}upload/">패키지 신청하기</a>`}
      </div>
    </div>`;
    // 좁은 화면에서는 현재 탭이 보이게 옆으로 밀어 둔다
    const current = header.querySelector("[aria-current]");
    if (current) current.parentElement.scrollLeft = current.offsetLeft - 20;
  }

  const footer = document.getElementById("site-footer");
  if (footer) {
    footer.className = "footer";
    footer.innerHTML = `<div class="wrap footer-in">
      <div><a class="logo" href="${root || "./"}">tobebrander</a><p>의류 브랜드를 위한 서비스</p>
        <p><a href="mailto:tobebrander@gmail.com">tobebrander@gmail.com</a></p></div>
      <nav class="footer-links" aria-label="하단 메뉴">${links}<a href="${root}status/">내 신청 보기</a><a href="${root}privacy/"${page === "privacy" ? ' aria-current="page"' : ""}>개인정보처리방침</a></nav>
      <p class="copy">© 2026 tobebrander. All Rights Reserved</p>
    </div>`;
  }

  // 전/후 비교 손잡이
  document.querySelectorAll(".compare input").forEach((input) =>
    input.addEventListener("input", () => input.parentElement.style.setProperty("--cut", input.value + "%")));

  // 아래쪽 내용만 떠오르게 한다. 스크립트가 없어도 내용은 보인다
  if (!("IntersectionObserver" in window) || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const io = new IntersectionObserver((entries) => entries.forEach((e) => {
    if (!e.isIntersecting) return;
    e.target.classList.remove("pre");
    io.unobserve(e.target);
  }), { rootMargin: "0px 0px -8% 0px" });
  document.querySelectorAll("[data-reveal]").forEach((el) => {
    if (el.getBoundingClientRect().top < innerHeight) return;
    el.style.transitionDelay = (el.dataset.reveal || 0) + "ms";
    el.classList.add("pre");
    io.observe(el);
  });
})();
