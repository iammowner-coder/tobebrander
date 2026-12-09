"""로컬 확인용 모의 서버 (구글 Apps Script 와 같은 요청·응답)

사용: python3 backend/mock_server.py [포트=8766] [저장 폴더=backend/.mock_data]
 - 저장소 루트의 정적 파일을 그대로 보여 주고
 - POST /mock-api 로 create / photo / finish / inquiry 를 받아
   저장 폴더에 주문별 폴더 + 사진 + 라벨.json, 주문.csv · 사진.csv · 문의.csv 를 만든다.
 - 업로드 페이지는 localhost 에서 ?api=/mock-api 로 열면 이 서버로 보낸다.
 - 실패 시험: ?api=/mock-api%3Ffail%3D3 처럼 열면 3번째 사진을 자동 재시도 3번 동안 실패시킨다 (환경변수 FAIL_ONCE=3 도 가능).
"""
from urllib.parse import parse_qs, urlparse
import base64, csv, json, os, random, re, sys, time, uuid
from datetime import datetime
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8766
DATA = os.path.abspath(sys.argv[2]) if len(sys.argv) > 2 else os.path.join(ROOT, "backend", ".mock_data")
VERSION = "2026-12-09.1"
PRICES = {"nukki": 79000, "concept": 99000, "image": 129000, "content": 299000,
          "nukki_content": 378000, "full": 399000}
PRODUCT_NAMES = {"nukki": "누끼 단품", "concept": "컨셉샷 단품", "image": "이미지 팩", "content": "콘텐츠 팩",
                 "nukki_content": "누끼 + 숏폼", "full": "풀 패키지"}
ORDERS = {}
KEYS = {}
FAILED = {}
FAIL_ONCE = None

HEAD = {
    "주문": ["접수시각", "주문번호", "상태", "구분", "브랜드", "담당자", "이메일", "연락처", "인스타그램", "카테고리", "카테고리코드", "패키지", "금액", "결제", "사진 수", "강조 부위", "추가 부위", "요청 메모", "개인정보 동의", "폴더", "완료시각"],
    "사진": ["주문번호", "순번", "파일명", "칸", "부위", "부위코드", "방향", "필수 여부", "강조", "강조 유형", "강조 메모", "핀 위치", "원본 파일명", "크기(KB)", "올린 시각"],
    "문의": ["시각", "브랜드", "인스타그램", "이메일", "연락처", "패키지", "수량", "내용"],
}


def clean(v, n):
    return re.sub(r"\s+", " ", re.sub(r'[\\/:*?"<>|#%\r\n\t]', "", str(v or ""))).strip()[:n]


def append(sheet, row):
    os.makedirs(DATA, exist_ok=True)
    p = os.path.join(DATA, sheet + ".csv")
    new = not os.path.exists(p)
    with open(p, "a", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        if new:
            w.writerow(HEAD[sheet])
        w.writerow(row)


def must(c, what):
    if not c:
        raise ValueError(what if what.endswith("요") else what + " 확인이 필요해요")


def create(o):
    must(o.get("brand"), "브랜드명")
    must(re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", o.get("email") or ""), "이메일")
    must(o.get("consent") is True, "개인정보 수집·이용 동의")
    must((o.get("category") or {}).get("name"), "카테고리")
    must(o.get("package") in PRICES, "패키지")
    n = int(o.get("photoCount") or 0)
    must(0 < n <= 40, "사진 수(1~40장)")
    prev = KEYS.get(o.get("requestKey"))
    if prev:
        if prev in ORDERS:
            return {"ok": True, "orderId": prev, "token": ORDERS[prev]["token"]}
        return {"ok": True, "orderId": prev, "done": True}
    oid = "TB-" + datetime.now().strftime("%y%m%d") + "-" + "".join(random.choice("ABCDEFGHJKLMNPQRSTUVWXYZ23456789") for _ in range(4))
    test = o.get("test") is True
    name = "_".join(x for x in ["[TEST]" if test else "", oid, clean(o["brand"], 30), clean(o["category"]["name"], 20)] if x)
    folder = os.path.join(DATA, "테스트" if test else "주문", datetime.now().strftime("%Y-%m"), name)
    os.makedirs(folder)
    slots = o.get("slots") or []
    append("주문", [datetime.now().isoformat(" ", "seconds"), oid, "업로드 중", "테스트" if test else "실제", o["brand"], o.get("name", ""), o["email"], o.get("phone", ""), o.get("instagram", ""),
                   o["category"]["name"], o["category"].get("code", ""), PRODUCT_NAMES[o["package"]], o.get("amount") or PRICES[o["package"]], "대기", n,
                   ", ".join(s["name"] for s in slots if s.get("emphasis")), ", ".join(s["name"] for s in slots if s.get("added")), o.get("memo", ""), "동의", folder, ""])
    tok = str(uuid.uuid4())
    if o.get("requestKey"):
        KEYS[o["requestKey"]] = oid
    ORDERS[oid] = {"token": tok, "folder": folder, "expected": n, "order": o, "labels": {}}
    return {"ok": True, "orderId": oid, "token": tok, "folderUrl": "file://" + folder}


def state(oid, tok):
    st = ORDERS.get(oid)
    must(st, "업로드 시간이 지났거나 없는 주문이에요")
    must(st["token"] == tok, "업로드 열쇠")
    return st


def fname(oid, p):
    ext = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/heif": "heif", "image/gif": "gif"}.get(p.get("mime"), "jpg")
    parts = [oid, "%02d" % int(p["seq"]), clean(p.get("slotId"), 20), clean(p.get("slotName"), 30)]
    if p.get("direction"):
        parts.append(clean(p["direction"], 6))
    if p.get("emphasis"):
        parts.append("강조")
    return "_".join(parts) + "." + ext


def photo(r):
    st = state(r.get("orderId"), r.get("token"))
    p = r.get("photo") or {}
    seq = int(p.get("seq") or 0)
    if FAIL_ONCE == str(seq) and FAILED.get(seq, 0) < 3:  # 브라우저가 3번 자동 재시도하므로 3번 실패시킴
        FAILED[seq] = FAILED.get(seq, 0) + 1
        raise ValueError("모의 실패 (다시 보내기 시험)")
    must(re.match(r"^image/(jpeg|png|webp|heic|heif|gif)$", p.get("mime") or ""), "사진 형식")
    data = base64.b64decode(r.get("data") or "")
    must(0 < len(data) <= 20 * 1024 * 1024, "사진 크기(20MB 이하)")
    must(1 <= seq <= st["expected"], "사진 순번")
    name = fname(r["orderId"], p)
    path = os.path.join(st["folder"], name)
    if os.path.exists(path):
        return {"ok": True, "fileId": name, "name": name, "duplicate": True}
    with open(path, "wb") as f:
        f.write(data)
    label = {"orderId": r["orderId"], "seq": seq, "slot": p.get("slotId"), "name": p.get("slotName"), "part": p.get("part"), "direction": p.get("direction", ""),
             "need": p.get("need", ""), "emphasis": p.get("emphasis"), "pin": p.get("pin"), "original": p.get("originalName", ""), "resized": bool(p.get("resized"))}
    st["labels"][name] = label
    e = p.get("emphasis") or {}
    pin = p.get("pin")
    append("사진", [r["orderId"], seq, name, p.get("slotId"), p.get("slotName"), p.get("part", ""), p.get("direction", ""), p.get("need", ""), "★" if p.get("emphasis") else "",
                   e.get("type") or "", e.get("memo") or "", f"{pin['face']} {pin['x']},{pin['y']}" if pin else "", p.get("originalName", ""), round(len(data) / 1024), datetime.now().isoformat(" ", "seconds")])
    return {"ok": True, "fileId": name, "name": name}


def finish(r):
    if r.get("orderId") not in ORDERS and r.get("orderId") in KEYS.values():
        return {"ok": True, "orderId": r["orderId"], "duplicate": True}
    st = state(r.get("orderId"), r.get("token"))
    files = sorted(({"file": k, "label": v} for k, v in st["labels"].items()), key=lambda x: x["label"]["seq"])
    must(len(files) >= st["expected"], f"사진이 아직 다 올라오지 않았어요 ({len(files)}/{st['expected']})")
    with open(os.path.join(st["folder"], "라벨.json"), "w", encoding="utf-8") as f:
        json.dump({"orderId": r["orderId"], "finishedAt": datetime.now().isoformat(), "order": st["order"], "files": files}, f, ensure_ascii=False, indent=2)
    p = os.path.join(DATA, "주문.csv")
    rows = list(csv.reader(open(p, encoding="utf-8-sig")))
    for row in rows:
        if len(row) > 1 and row[1] == r["orderId"]:
            row[2], row[14], row[20] = "접수 완료", str(len(files)), datetime.now().isoformat(" ", "seconds")
    with open(p, "w", newline="", encoding="utf-8-sig") as f:
        csv.writer(f).writerows(rows)
    del ORDERS[r["orderId"]]
    return {"ok": True, "orderId": r["orderId"], "photos": len(files)}


def lookup(q):
    text = str(q or "").strip().lower()
    by_id = bool(re.match(r"^tb-\d{6}-[a-z0-9]{4}$", text))
    must(by_id or re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", text), "신청 번호나 이메일 형식")
    p = os.path.join(DATA, "주문.csv")
    rows = list(csv.reader(open(p, encoding="utf-8-sig")))[1:] if os.path.exists(p) else []
    out = []
    for r in reversed(rows):
        if r[2] != "업로드 중" and r[1 if by_id else 6].strip().lower() == text:
            real = re.search(r"★실제 상품: (.+?) [\d,]+원", r[17])
            out.append({"orderId": r[1], "date": r[0][:10], "category": r[9], "product": real.group(1) if real else r[11], "status": r[2]})
    return {"ok": True, "orders": out[:50]}


def inquiry(q):
    must(q.get("brand"), "브랜드명")
    must(re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", q.get("email") or ""), "이메일")
    append("문의", [datetime.now().isoformat(" ", "seconds"), q["brand"], q.get("instagram", ""), q["email"], q.get("phone", ""), q.get("package", ""), q.get("count", ""), q.get("message", "")])
    return {"ok": True}


class H(SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path.split("?")[0] == "/mock-api":
            return self.reply({"ok": True, "service": "tobebrander-upload", "version": VERSION})
        return super().do_GET()

    def do_POST(self):
        global FAIL_ONCE
        if self.path.split("?")[0] != "/mock-api":
            return self.send_error(404)
        FAIL_ONCE = (parse_qs(urlparse(self.path).query).get("fail") or [os.environ.get("FAIL_ONCE")])[0]
        body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        try:
            req = json.loads(body or b"{}")
            fn = {"create": lambda: create(req.get("order") or {}), "photo": lambda: photo(req), "finish": lambda: finish(req), "lookup": lambda: lookup(req.get("q")), "inquiry": lambda: inquiry(req.get("inquiry") or {})}.get(req.get("action"))
            out = fn() if fn else {"ok": False, "error": "알 수 없는 요청"}
        except Exception as e:  # Apps Script 처럼 200 + ok:false
            out = {"ok": False, "error": str(e)}
        time.sleep(0.15)  # 네트워크 지연 흉내
        self.reply(out)

    def reply(self, out):
        b = json.dumps(out, ensure_ascii=False).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def log_message(self, fmt, *a):
        if "POST" in (a[0] if a else ""):
            sys.stderr.write("%s\n" % (fmt % a))


if __name__ == "__main__":
    print(f"모의 서버: http://localhost:{PORT}  저장: {DATA}", flush=True)
    ThreadingHTTPServer(("127.0.0.1", PORT), partial(H, directory=ROOT)).serve_forever()
