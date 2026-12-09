/**
 * tobebrander 신청 접수 서버 (Google Apps Script 웹 앱)
 *
 * 하는 일
 *  - 신청 정보 → 구글 시트 '주문' 탭에 한 줄
 *  - 사진 → 구글 드라이브 '고객데이터' 폴더 아래 주문별 폴더에 라벨 붙은 파일명으로 저장
 *  - 사진마다 라벨 → '사진' 탭에 한 줄, 주문 폴더에 라벨.json
 *  - 랜딩 페이지 문의 → '문의' 탭
 *
 * 처음 한 번: 이 파일을 시트의 Apps Script에 붙여 넣고 setup() 실행 → 웹 앱으로 배포.
 * 자세한 순서는 비공개 저장소의 설정 문서 참고
 *
 * 요청은 모두 POST, 본문은 JSON 문자열 (Content-Type 을 붙이지 않아 브라우저 사전 확인 없이 보냄)
 *   {action:"create", order:{...}}             → {ok, orderId, token, folderUrl}
 *   {action:"photo", orderId, token, photo:{...}, data:"base64"} → {ok, fileId, name}
 *   {action:"finish", orderId, token}           → {ok, orderId, photos}
 *   {action:"inquiry", inquiry:{...}}           → {ok}
 */

const CFG = {
  VERSION: "2026-12-10b",
  ROOT_FOLDER: "tobebrander 고객데이터",
  REAL_FOLDER: "주문",
  TEST_FOLDER: "테스트",
  MAX_PHOTO_BYTES: 20 * 1024 * 1024, // 사진 1장 최대 20MB
  MAX_PHOTOS: 40, // 주문 1건 최대 사진 수
  STATUSES: ["접수 완료", "입금 안내", "제작 중", "전달 완료", "취소"], // 시트 '상태' 칸 선택지
  MAX_LOOKUPS_PER_HOUR: 300, // 1시간 조회 수 (마구 대입 막기)
  MAX_CREATES_PER_HOUR: 60, // 1시간에 받을 수 있는 신청 수 (스팸 막기)
  TOKEN_HOURS: 6, // 업로드 열쇠 유효 시간
  SEND_RECEIPT: false, // 고객 접수 메일은 보류(2026-12-09). true 로 바꾸면 켜진다
  MAIL_RESERVE: 10, // 하루 메일 한도에서 남겨 두는 수
  NOTIFY_OWNER: false, // true 면 신청이 끝날 때 시트 주인에게 메일 알림
  PRICES: { nukki: 79000, concept: 99000, image: 129000, content: 299000, nukki_content: 378000, full: 399000 },
};

const PRODUCT_NAMES = {
  nukki: "누끼 단품", concept: "컨셉샷 단품", image: "이미지 팩", content: "콘텐츠 팩",
  nukki_content: "누끼 + 숏폼", full: "풀 패키지",
};

const SHEETS = {
  주문: ["접수시각", "주문번호", "상태", "구분", "브랜드", "담당자", "이메일", "연락처", "인스타그램", "카테고리", "카테고리코드", "패키지", "금액", "결제", "사진 수", "강조 부위", "추가 부위", "요청 메모", "개인정보 동의", "폴더 링크", "완료시각"],
  사진: ["주문번호", "순번", "파일명", "칸", "부위", "부위코드", "방향", "필수 여부", "강조", "강조 유형", "강조 메모", "핀 위치", "원본 파일명", "크기(KB)", "링크", "올린 시각"],
  문의: ["시각", "브랜드", "인스타그램", "이메일", "연락처", "패키지", "수량", "내용"],
};

// ---------- 처음 한 번 실행 ----------
function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error("시트에서 확장 프로그램 → Apps Script 로 연 프로젝트에서 실행해 주세요.");
  Object.keys(SHEETS).forEach(function (name) {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, SHEETS[name].length).setValues([SHEETS[name]]).setFontWeight("bold");
    sh.setFrozenRows(1);
  });
  const root = rootFolder_();
  folderIn_(root, CFG.REAL_FOLDER);
  folderIn_(root, CFG.TEST_FOLDER);
  const props = PropertiesService.getScriptProperties();
  props.setProperty("SHEET_ID", ss.getId());
  props.setProperty("ROOT_ID", root.getId());
  Logger.log("준비 완료. 드라이브 폴더: " + root.getUrl());
}

// ---------- 입구 ----------
function doGet() {
  return json_({ ok: true, service: "tobebrander-upload", version: CFG.VERSION });
}

function doPost(e) {
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    switch (req.action) {
      case "create": return json_(create_(req.order || {}));
      case "photo": return json_(photo_(req));
      case "finish": return json_(finish_(req));
      case "lookup": return json_(lookup_(req.q));
      case "inquiry": return json_(inquiry_(req.inquiry || {}));
      default: return json_({ ok: false, error: "알 수 없는 요청" });
    }
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: String(err && err.message || err) });
  }
}

// ---------- 신청 시작: 주문번호·폴더·시트 줄 ----------
function create_(o) {
  must_(o.brand, "브랜드명");
  must_(o.email && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(o.email), "이메일");
  must_(o.consent === true, "개인정보 수집·이용 동의");
  must_(o.category && o.category.name, "카테고리");
  must_(Object.prototype.hasOwnProperty.call(CFG.PRICES, o.package), "패키지");
  const expected = Number(o.photoCount) || 0;
  must_(expected > 0 && expected <= CFG.MAX_PHOTOS, "사진 수(1~" + CFG.MAX_PHOTOS + "장)");

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    rateLimit_();
    cleanExpired_();
    const again = previous_(o.requestKey);
    if (again) return again;
    const test = o.test === true;
    const now = new Date();
    const orderId = "TB-" + Utilities.formatDate(now, "Asia/Seoul", "yyMMdd") + "-" + rand_(4);
    const month = Utilities.formatDate(now, "Asia/Seoul", "yyyy-MM");
    const parent = folderIn_(folderIn_(rootFolder_(), test ? CFG.TEST_FOLDER : CFG.REAL_FOLDER), month);
    const folderName = [test ? "[TEST]" : "", orderId, clean_(o.brand, 30), clean_(o.category.name, 20)].filter(String).join("_");
    const folder = parent.createFolder(folderName);
    folder.setDescription(JSON.stringify({ orderId: orderId, brand: o.brand, test: test, created: now.toISOString() }));

    const emph = (o.slots || []).filter(function (s) { return s.emphasis; }).map(function (s) { return s.name; }).join(", ");
    const added = (o.slots || []).filter(function (s) { return s.added; }).map(function (s) { return s.name; }).join(", ");
    sheet_("주문").appendRow(safe_([
      now, orderId, "업로드 중", test ? "테스트" : "실제", o.brand, o.name || "", o.email, o.phone || "", o.instagram || "",
      o.category.name, o.category.code || "", PRODUCT_NAMES[o.package], amount_(o), "대기",
      expected, emph, added, o.memo || "", "동의 " + Utilities.formatDate(now, "Asia/Seoul", "yyyy-MM-dd HH:mm"), folder.getUrl(), "",
    ]));

    const token = Utilities.getUuid();
    // 신청 내용은 폴더에 두고, 임시 기록(하나 9KB·전체 500KB 한도)에는 필요한 것만 남긴다
    folder.createFile("신청.json", JSON.stringify(o), "application/json");
    const brief = { test: test, brand: String(o.brand).slice(0, 60), email: o.email, category: { name: String(o.category.name).slice(0, 40) } };
    const state = { token: token, folderId: folder.getId(), expected: expected, received: 0, exp: now.getTime() + CFG.TOKEN_HOURS * 3600e3, order: brief };
    PropertiesService.getScriptProperties().setProperty("o_" + orderId, JSON.stringify(state));
    if (o.requestKey) CacheService.getScriptCache().put(requestKey_(o.requestKey), orderId, 21600);
    return { ok: true, orderId: orderId, token: token, folderUrl: folder.getUrl() };
  } finally {
    lock.releaseLock();
  }
}

// ---------- 사진 한 장 ----------
function photo_(req) {
  const st = state_(req.orderId, req.token);
  const p = req.photo || {};
  must_(/^image\/(jpeg|png|webp|heic|heif|gif)$/.test(p.mime || ""), "사진 형식(jpg·png·webp·heic)");
  const bytes = Utilities.base64Decode(req.data || "");
  must_(bytes.length > 0 && bytes.length <= CFG.MAX_PHOTO_BYTES, "사진 크기(20MB 이하)");
  const seq = Number(p.seq) || 0;
  must_(seq >= 1 && seq <= st.expected, "사진 순번");

  const folder = DriveApp.getFolderById(st.folderId);
  const name = fileName_(req.orderId, p);
  // 다시 보내기(재시도): 설명까지 적힌 파일은 끝난 것, 없으면 빠진 기록을 마저 남긴다
  const same = folder.getFilesByName(name);
  let file = same.hasNext() ? same.next() : null;
  if (file && file.getDescription()) return { ok: true, fileId: file.getId(), name: name, duplicate: true };
  if (!file) file = folder.createFile(Utilities.newBlob(bytes, p.mime, name));
  const label = {
    orderId: req.orderId, seq: seq, slot: p.slotId, name: p.slotName, part: p.part, direction: p.direction || "",
    need: p.need || "", emphasis: p.emphasis || null, pin: p.pin || null, original: p.originalName || "", resized: !!p.resized,
  };
  sheet_("사진").appendRow(safe_([
    req.orderId, seq, name, p.slotId, p.slotName, p.part || "", p.direction || "", p.need || "",
    p.emphasis ? "★" : "", p.emphasis ? p.emphasis.type || "" : "", p.emphasis ? p.emphasis.memo || "" : "",
    p.pin ? p.pin.face + " " + p.pin.x + "," + p.pin.y : "", p.originalName || "", Math.round(bytes.length / 1024), file.getUrl(), new Date(),
  ]));
  file.setDescription(JSON.stringify(label));

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const cur = state_(req.orderId, req.token);
    cur.received += 1;
    PropertiesService.getScriptProperties().setProperty("o_" + req.orderId, JSON.stringify(cur));
  } finally {
    lock.releaseLock();
  }
  return { ok: true, fileId: file.getId(), name: name };
}

// ---------- 마무리: 라벨.json, 상태 바꾸기 ----------
function finish_(req) {
  if (!PropertiesService.getScriptProperties().getProperty("o_" + req.orderId) && done_(req.orderId)) return { ok: true, orderId: req.orderId, duplicate: true };
  const st = state_(req.orderId, req.token);
  const folder = DriveApp.getFolderById(st.folderId);
  const files = [];
  const it = folder.getFiles();
  while (it.hasNext()) {
    const f = it.next();
    if (f.getName() === "라벨.json" || f.getName() === "신청.json") continue;
    let label = {};
    try { label = JSON.parse(f.getDescription() || "{}"); } catch (e) { label = {}; }
    files.push({ file: f.getName(), label: label });
  }
  files.sort(function (a, b) { return (a.label.seq || 0) - (b.label.seq || 0); });
  must_(files.length >= st.expected, "사진이 아직 다 올라오지 않았어요 (" + files.length + "/" + st.expected + ")");

  const saved = folder.getFilesByName("신청.json");
  const order = saved.hasNext() ? JSON.parse(saved.next().getBlob().getDataAsString()) : st.order;
  const doc = { orderId: req.orderId, finishedAt: new Date().toISOString(), order: order, files: files };
  const old = folder.getFilesByName("라벨.json");
  while (old.hasNext()) old.next().setTrashed(true);
  folder.createFile("라벨.json", JSON.stringify(doc, null, 2), "application/json");

  const sh = sheet_("주문");
  const cell = sh.createTextFinder(req.orderId).matchEntireCell(true).findNext();
  if (cell) {
    const row = cell.getRow(), head = SHEETS.주문;
    sh.getRange(row, head.indexOf("상태") + 1).setValue("접수 완료");
    sh.getRange(row, head.indexOf("상태") + 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(CFG.STATUSES, true).build());
    sh.getRange(row, head.indexOf("사진 수") + 1).setValue(files.length);
    sh.getRange(row, head.indexOf("완료시각") + 1).setValue(new Date());
  }
  PropertiesService.getScriptProperties().deleteProperty("o_" + req.orderId);

  if (CFG.NOTIFY_OWNER) {
    try {
      MailApp.sendEmail(Session.getEffectiveUser().getEmail(), "[tobebrander] 새 신청 " + req.orderId,
      (st.order.test ? "[테스트] " : "") + st.order.brand + " · " + st.order.category.name + " · 사진 " + files.length + "장\n" + folder.getUrl());
    } catch (e) { console.error(e); } // 메일 한도를 넘어도 접수는 성공이다
  }
  if (CFG.SEND_RECEIPT && req.receipt) {
    try { sendReceipt_(st.order, req.receipt); } catch (e) { console.error(e); } // 메일이 실패해도 접수는 성공이다
  }
  return { ok: true, orderId: req.orderId, photos: files.length };
}

// 고객 접수 메일. 개인 계정은 하루 100명까지라 여유분을 남긴다. 남용을 막으려고 고객이 적은 글은 본문에 넣지 않는다
function sendReceipt_(order, receipt) {
  if (/@example\.com$/i.test(order.email) || MailApp.getRemainingDailyQuota() <= CFG.MAIL_RESERVE) return;
  const ids = (receipt.ids || []).filter(function (id) { return /^TB-\d{6}-[A-Z0-9]{4}$/.test(id); }).slice(0, 50);
  const total = Math.max(0, Math.round(Number(receipt.total) || 0));
  if (!ids.length) return;
  MailApp.sendEmail({
    to: order.email,
    name: "tobebrander",
    replyTo: "tobebrander@gmail.com",
    subject: (order.test ? "[테스트] " : "") + "[tobebrander] 신청이 접수됐어요",
    body: [
      "신청해 주셔서 감사합니다.",
      "",
      "신청 번호: " + ids.join(", "),
      "옷 " + ids.length + "벌 · 예상 금액 " + String(total).replace(/\B(?=(\d{3})+(?!\d))/g, ",") + "원",
      "",
      "다음 순서",
      "1. 사진을 확인한 뒤 결제 금액과 입금 계좌를 이메일로 안내해 드립니다.",
      "2. 입금이 확인되면 제작을 시작해 5영업일 이내에 전달해 드립니다.",
      "",
      "문의: tobebrander@gmail.com",
      "신청하신 적이 없다면 이 메일은 무시해 주세요.",
    ].join("\n"),
  });
}

// ---------- 랜딩 페이지 문의 ----------
function inquiry_(q) {
  must_(q.brand, "브랜드명");
  must_(q.email && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(q.email), "이메일");
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    rateLimit_();
    sheet_("문의").appendRow(safe_([new Date(), q.brand, q.instagram || "", q.email, q.phone || "", q.package || "", q.count || "", q.message || ""]));
  } finally {
    lock.releaseLock();
  }
  return { ok: true };
}

// ---------- 도우미 ----------
function fileName_(orderId, p) {
  const ext = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/heif": "heif", "image/gif": "gif" }[p.mime] || "jpg";
  const parts = [orderId, ("0" + p.seq).slice(-2), clean_(p.slotId, 20), clean_(p.slotName, 30)];
  if (p.direction) parts.push(clean_(p.direction, 6));
  if (p.emphasis) parts.push("강조");
  return parts.join("_") + "." + ext;
}
function requestKey_(key) { return "rq_" + String(key).slice(0, 200); }
function done_(orderId) {
  if (!/^TB-\d{6}-[A-Z0-9]{4}$/.test(orderId || "")) return false;
  const cell = sheet_("주문").createTextFinder(orderId).matchEntireCell(true).findNext();
  return !!cell && sheet_("주문").getRange(cell.getRow(), SHEETS.주문.indexOf("상태") + 1).getValue() !== "업로드 중";
}
// 같은 의류를 다시 보낸 경우: 올리던 중이면 이어서, 이미 접수됐으면 그 번호를 돌려준다
function previous_(key) {
  const orderId = key && CacheService.getScriptCache().get(requestKey_(key));
  if (!orderId) return null;
  const raw = PropertiesService.getScriptProperties().getProperty("o_" + orderId);
  if (raw) { const st = JSON.parse(raw); return { ok: true, orderId: orderId, token: st.token }; }
  return done_(orderId) ? { ok: true, orderId: orderId, done: true } : null;
}
// 수량 할인이 적용된 금액. 정가의 90% 근처보다 낮거나 높으면 정가를 적는다
function amount_(o) {
  const list = CFG.PRICES[o.package], a = Math.round(Number(o.amount) || 0);
  return a >= list * 0.9 - 1000 && a <= list ? a : list;
}
function state_(orderId, token) {
  must_(/^TB-\d{6}-[A-Z0-9]{4}$/.test(orderId || ""), "주문번호");
  const raw = PropertiesService.getScriptProperties().getProperty("o_" + orderId);
  must_(raw, "업로드 시간이 지났거나 없는 주문이에요");
  const st = JSON.parse(raw);
  must_(st.token === token, "업로드 열쇠");
  must_(Date.now() < st.exp, "업로드 시간이 지났어요. 처음부터 다시 신청해 주세요");
  return st;
}
// 신청 번호나 이메일로 진행 상태만 알려 준다. 이름·연락처·금액·사진은 내보내지 않는다
function lookup_(q) {
  const text = String(q || "").trim().toLowerCase();
  const byId = /^tb-\d{6}-[a-z0-9]{4}$/.test(text);
  must_(byId || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(text), "신청 번호나 이메일 형식");
  const cache = CacheService.getScriptCache();
  const key = "lk_" + Utilities.formatDate(new Date(), "Asia/Seoul", "yyMMddHH");
  const n = Number(cache.get(key) || 0) + 1;
  must_(n <= CFG.MAX_LOOKUPS_PER_HOUR, "지금 조회가 많아요. 잠시 후 다시 시도해 주세요");
  cache.put(key, String(n), 3600);

  const head = SHEETS.주문, col = function (name) { return head.indexOf(name); };
  const orders = sheet_("주문").getDataRange().getValues().slice(1).filter(function (r) {
    return r[col("상태")] !== "업로드 중" && String(r[col(byId ? "주문번호" : "이메일")]).trim().toLowerCase() === text;
  }).slice(-50).reverse().map(function (r) {
    const real = /★실제 상품: (.+?) [\d,]+원/.exec(String(r[col("요청 메모")]));
    const at = r[col("접수시각")];
    return {
      orderId: r[col("주문번호")],
      date: at instanceof Date ? Utilities.formatDate(at, "Asia/Seoul", "yyyy-MM-dd") : String(at).slice(0, 10),
      category: r[col("카테고리")],
      product: real ? real[1] : r[col("패키지")],
      status: r[col("상태")],
    };
  });
  return { ok: true, orders: orders };
}
// 올리다 만 신청의 임시 기록을 지운다 (저장 공간 500KB 한도)
function cleanExpired_() {
  const props = PropertiesService.getScriptProperties(), all = props.getProperties();
  Object.keys(all).forEach(function (k) {
    if (k.indexOf("o_") !== 0) return;
    try { if (Date.now() > JSON.parse(all[k]).exp) props.deleteProperty(k); } catch (e) { props.deleteProperty(k); }
  });
}
function rateLimit_() {
  const cache = CacheService.getScriptCache();
  const key = "rl_" + Utilities.formatDate(new Date(), "Asia/Seoul", "yyMMddHH");
  const n = Number(cache.get(key) || 0) + 1;
  must_(n <= CFG.MAX_CREATES_PER_HOUR, "지금 신청이 많아요. 잠시 후 다시 시도해 주세요");
  cache.put(key, String(n), 3600);
}
function rootFolder_() {
  const id = PropertiesService.getScriptProperties().getProperty("ROOT_ID");
  if (id) return DriveApp.getFolderById(id);
  const it = DriveApp.getFoldersByName(CFG.ROOT_FOLDER);
  return it.hasNext() ? it.next() : DriveApp.createFolder(CFG.ROOT_FOLDER);
}
function folderIn_(parent, name) {
  const it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}
function sheet_(name) {
  const id = PropertiesService.getScriptProperties().getProperty("SHEET_ID");
  const ss = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
  return ss.getSheetByName(name);
}
// what 이 "…요"로 끝나면 그대로, 아니면 "… 확인이 필요해요"
function must_(cond, what) { if (!cond) throw new Error(/요$/.test(what) ? what : what + " 확인이 필요해요"); }
function rand_(n) { const a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; let s = ""; for (let i = 0; i < n; i++) s += a[Math.floor(Math.random() * a.length)]; return s; }
// 파일·폴더 이름에 못 쓰는 글자 빼기
function clean_(v, max) { return String(v || "").replace(/[\\/:*?"<>|#%\r\n\t]/g, "").replace(/\s+/g, " ").trim().slice(0, max); }
// 시트에서 수식으로 읽히지 않게 (=, +, -, @ 로 시작하는 글자 앞에 ')
function safe_(row) { return row.map(function (v) { return typeof v === "string" && /^[=+\-@]/.test(v) ? "'" + v : v; }); }
function json_(obj) { return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON); }
