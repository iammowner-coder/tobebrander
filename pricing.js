// 옷 한 벌에서 고르는 세 가지 결과물과 적용되는 상품
const PRODUCT_OPTIONS = [
  { label: "누끼", field: "cutout", unit: "컷" },
  { label: "컨셉샷", field: "concept", unit: "컷" },
  { label: "숏폼", field: "video", unit: "편" },
];

const PRODUCTS = {
  nukki: { name: "누끼 단품", price: 79000, cutout: 7, concept: 0, video: 0 },
  concept: { name: "컨셉샷 단품", price: 99000, cutout: 0, concept: 3, video: 0 },
  image: { name: "이미지 팩", price: 129000, cutout: 7, concept: 5, video: 0 },
  content: { name: "콘텐츠 팩", price: 299000, cutout: 0, concept: 0, video: 1 },
  nukki_content: { name: "누끼 + 숏폼", price: 378000, cutout: 7, concept: 0, video: 1 },
  full: { name: "풀 패키지", price: 399000, cutout: 7, concept: 5, video: 1 },
};

// 컨셉샷+숏폼은 풀 패키지와 1,000원 차이라 따로 두지 않고 풀 패키지로 적용한다
function productFor(options) {
  if (options.includes("concept") && options.includes("video")) return "full";
  return Object.keys(PRODUCTS).find((key) => PRODUCT_OPTIONS.every(({ field }) =>
    Boolean(PRODUCTS[key][field]) === options.includes(field))) || "";
}

// 옷별 할인 적용 금액(시트 금액 칸용). 합이 estimateOrder 의 total 과 같다
function garmentAmounts(keys) {
  const order = keys.map((k, i) => [PRODUCTS[k].price, i]).sort((a, b) => b[0] - a[0]);
  const out = [];
  order.forEach(([price, i], rank) => { out[i] = price * (rank >= 9 ? 90 : rank >= 4 ? 95 : 100) / 100; });
  if (keys.length) out[order[order.length - 1][1]] -= out.reduce((a, p) => a + p, 0) % 1000;
  return out;
}

// 수량 할인: 비싼 옷부터 세어 5벌째부터 5%, 10벌째부터 10%를 그 옷에만 적용한다(옷을 더 담아 총액이 줄지 않게)
function estimateOrder(entries) {
  const prices = [];
  for (const [key, quantity] of entries) for (let i = 0; i < quantity; i++) prices.push(PRODUCTS[key].price);
  prices.sort((a, b) => b - a);
  const subtotal = prices.reduce((a, p) => a + p, 0);
  const raw = prices.reduce((a, p, i) => a + p * (i >= 9 ? 90 : i >= 4 ? 95 : 100), 0) / 100;
  const total = Math.floor(raw / 1000) * 1000;
  return { count: prices.length, discount: subtotal - total, subtotal, total };
}
