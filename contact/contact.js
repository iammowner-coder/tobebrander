// 회사 이메일. 바꾸면 Contact 페이지에 반영된다
const CONTACT_EMAIL = "tobebrander@gmail.com";

if (CONTACT_EMAIL) {
  const link = document.getElementById("mail-link");
  link.textContent = CONTACT_EMAIL;
  link.href = `mailto:${CONTACT_EMAIL}`;
  document.getElementById("mail-line").hidden = false;
}

const form = document.getElementById("contact-form");
const msg = document.getElementById("form-msg");
const topic = new URLSearchParams(location.search).get("topic") || "";
const PREFILL = { lookbook: "룩북 상담 문의: ", brochure: "서비스 소개서를 이메일로 보내 주세요.", marketing: "마케팅 상담 요청: " };
if (PREFILL[topic]) form.message.value = PREFILL[topic];
if (topic === "lookbook") {
  document.getElementById("contact-intro").hidden = true;
  document.getElementById("lookbook-intro").hidden = false;
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const data = new FormData(form);
  if (!data.get("brand") || !data.get("email") || !form.email.checkValidity() || !data.get("message").trim()) {
    msg.textContent = "브랜드명, 이메일, 상담 내용을 확인해 주세요.";
    return;
  }
  if (!data.get("consent")) {
    msg.textContent = "개인정보 수집·이용에 동의해 주세요.";
    return;
  }
  const button = form.querySelector('[type="submit"]');
  button.disabled = true;
  msg.textContent = "보내는 중…";
  try {
    await TB_API.post({ action: "inquiry", inquiry: { ...Object.fromEntries(data), package: topic } });
    form.reset();
    msg.textContent = "상담 신청이 접수되었습니다. 곧 연락드리겠습니다.";
  } catch {
    msg.textContent = "전송에 실패했습니다. 잠시 후 다시 시도해 주세요.";
  }
  button.disabled = false;
});
