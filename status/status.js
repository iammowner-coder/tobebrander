// 신청한 건의 진행 상태만 보여 준다. 상태는 대표가 시트의 '상태' 칸에서 바꾼다
const form = document.getElementById("lookup-form");
const msg = document.getElementById("lookup-msg");
const list = document.getElementById("lookup-list");

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const q = form.q.value.trim();
  list.replaceChildren();
  if (!q) { msg.textContent = "신청 번호나 이메일을 입력해 주세요."; return; }
  msg.textContent = "확인하고 있어요…";
  form.querySelector("button").disabled = true;
  try {
    const { orders } = await TB_API.post({ action: "lookup", q });
    msg.textContent = orders.length ? "" : "신청 내역을 찾지 못했어요. 입력한 내용을 확인해 주세요.";
    for (const o of orders) {
      const li = document.createElement("li");
      li.style.cssText = "border-top:1px solid #e5e5e5;padding:16px 0";
      const state = document.createElement("b"), info = document.createElement("div"), no = document.createElement("small");
      state.textContent = o.status;
      info.textContent = [o.category, o.product].filter(Boolean).join(" · ");
      no.textContent = `${o.date} 신청 · ${o.orderId}`;
      li.append(state, info, no);
      list.append(li);
    }
  } catch (err) {
    msg.textContent = /알 수 없는 요청/.test(err.message) ? "조회 기능을 준비하고 있어요. tobebrander@gmail.com으로 문의해 주세요." : `확인하지 못했어요. ${err.message}`;
  } finally {
    form.querySelector("button").disabled = false;
  }
});
