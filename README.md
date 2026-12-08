# tobebrander

의류 브랜드를 위한 AI 릴스 대행 서비스 페이지.

- `index.html` · `main.js` — 메인 = 2027 S/S 시즌 패키지 (빌드 없는 정적 페이지)
- `marketing/` · `guide/`(이용 안내·가격표) · `work/`
- `site.js` — 공통 상단 메뉴·하단·움직임 / `styles.css` — 공통 화면 스타일
- `base.css` — 모든 페이지 공통(색·글꼴·상단·하단)
- `contact/` — 상담 신청 (회사 이메일은 `contact.js` 맨 위)
- `upload/` — 사진 올리고 신청하는 페이지
- `backend/` — 접수 서버 코드와 로컬 모의 서버

## 로컬에서 보기
```bash
python3 -m http.server 8000
```
