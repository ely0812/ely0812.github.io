// '요즘 많이 찾는' 품목: 핫딜 게시판 목록의 제목에서 품목 이름만 뽑아 쿠팡 검색어로 쓴다.
// - 글 본문은 받지 않고, 제목 원문도 저장하지 않는다(검색어·품목 종류·추천 수·날짜만).
// - robots.txt가 허용하는 목록만 읽는다: 뽐뿌 RSS, 루리웹 핫딜 목록, 클리앙 알뜰구매 첫 쪽.
//   펨코·퀘이사존·아카라이브는 수집을 막고 있어 쓰지 않는다.
// 참고 구현: ~/shorts-affiliate/shortsaff/hotdeal.py (item_phrase, item_type, hot_types)
import crypto from 'node:crypto';

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36';
export const SOURCES = {
  ppomppu: ['https://www.ppomppu.co.kr/rss.php?id=ppomppu'],
  ruliweb: [1, 2, 3, 4, 5].map((p) => `https://bbs.ruliweb.com/market/board/1020?page=${p}`),
  clien: ['https://www.clien.net/service/board/jirum'],
};
export const KEEP_DAYS = 21;
export const HOT_DAYS = 14;

// 루리웹 말머리 중 물건이 아닌 것
const SKIP_BOARD_CATS = new Set(['공지', 'AD', 'BEST', '게임S/W', '상품권', 'SW/앱', '이벤트', '기타']);
// 제목에 이런 말이 있으면 물건 핫딜이 아니다
const SKIP_TITLE = ['상품권', '기프트', '쿠폰팩', '포인트', '요금제', '일시 무료', '스팀', '입장권', '전단', '이벤트', '멤버십 한정',
  '구글플레이', '플레이스테이션', '앱스토어', 'Android', 'iOS', 'WearOS', 'MacOS', '프로모션', '이용규칙', '공유용',
  '결제시', '카드할인', '할인 행사', '세일', '펀딩', '중고'];
const STOP = new Set(['무료', '무배', '무료배송', '할인', '특가', '증정', '추가', '한정', '단독', '최대', '쿠폰', '멤버십', '행사', '골라담기',
  '선물용', '일반형', '오리지널', '오리지날', '국내산', '대용량', '세트', '구성', '택일', '모음', '외', '재입고', '카드', '적용',
  '최저가', '역대가', '핫딜', '네이버', '쿠팡', '지마켓', '롯데온', '옥션', '하이마트', '컬리', '신세계', '카카오', '토스',
  '삼성월렛머니', '개입', '박스', '정품', '공식', '신상', '신제품', '기획', '증량', '개월', '블프', '블랙프라이데이',
  '주요', '정리', '세대', '프로', '제로', '예약', '판매', '선착순', '안내', '정보', '오후', '업뎃', '가격다양', '직구', '해외', '상품', '제품', '국내가공', '국내생산', '국산', '천원', '만원', '이상', '결제', '한도', '끌올', '특등급', '종세트', '고소한', '남여공용',
  '남녀공용', '라운드', '슬라이스', '직송', '모음전', '균일가', '가격', '구매', '인하', '역대', '최저', '타임딜', '오늘', '까지',
  // ~/shorts-affiliate site.py의 _GENERIC
  '겨울', '여름', '휴대용', '프리미엄', '고급', '아기', '유아', '아동', '키즈', '신상품', '화이트', '블랙', '그레이', '국내', '등']);
// 품목 종류가 아니라 꾸밈말인 낱말(이것만 겹쳐서는 같은 물건이 아니다)
const MODIFIERS = new Set(['무선', '유선', '미니', '휴대용', '블루투스', '초경량', '가정용', '차량용', '사무실', '대형', '소형', '접이식',
  '와트', '리터', '고속', '저소음', '무소음', '방수', '고급', '남성', '여성', '남자', '여자', '공용', '이더넷', '가성비',
  // 맛·향은 품목이 아니다('펩시 라임' → 펩시)
  '라임', '라임향', '매운맛', '순한맛', '바닐라', '초코', '딸기', '크림', '레몬', '복숭아']);
// 같은 물건을 부르는 다른 이름
const SYNONYMS = { 파워뱅크: '보조배터리', 파워플로서: '구강세정기', 워터픽: '구강세정기', 물걸레청소기: '물걸레', 무선이어폰: '이어폰', 버즈: '이어폰' };
// 물건이 아닌 '종류'(이게 종류로 뽑히면 버린다)
const NOT_ITEM = new Set(['기능', '본체', '메뉴', '만원대', '카할', '갓세일', '슈퍼세일', '당근페이', '네이버페이', '할인', '결제시', '펀딩', '소스']);

// 이런 말이 들어간 낱말은 쇼핑몰·결제 조건이라 검색어에서 뺀다('네이버멤버십' 등)
const SHOP_PARTS = ['멤버십', '네멤', '네이버', '쿠팡', '지마켓', '옥션', '롯데온', '컬리', '하이마트', '와우', '스마일클럽', '카드'];

const decode = (s) => s
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&(amp|lt|gt|quot|apos|nbsp|#39);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" })[e]);
const text = (s) => decode(String(s ?? '').replace(/<!\[CDATA\[|\]\]>|<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

/** '[쿠팡] 비비고 왕교자 1.05kg (53,280원/무료) (17)' → '비비고 왕교자 1.05kg' */
export function itemPhrase(title) {
  let t = String(title).replace(/\s+/g, ' ').trim();
  t = t.replace(/\s*\.\.\.?\s*(\(\d+\))?\s*$/, ''); // 잘린 제목 끝 '...'
  t = t.replace(/\s*\([^()]*$/, ''); // 잘려서 닫히지 않은 괄호
  for (let i = 0; i < 3; i++) {
    t = t.replace(/^\s*[[(][^\])]{0,30}[\])]\s*/, ''); // 앞쪽 [쇼핑몰] (카드)
    t = t.replace(/\s*\([^()]*\)\s*$/, ''); // 끝쪽 (가격/배송) (댓글 수)
  }
  t = t.replace(/[\d,]+\s*원.*$/, ''); // 괄호 없이 붙은 가격
  return t.replace(/^[\s/\-·]+|[\s/\-·]+$/g, '');
}

/** 품목 이름에 든 한글 낱말(불용어 제외) */
export function words(phrase) {
  return (String(phrase).match(/[가-힣]{2,}/g) ?? []).filter((w) => !STOP.has(w));
}

/** 무슨 물건인지 나타내는 낱말: 꾸밈말을 뺀 마지막 낱말. '앤커 파워뱅크 87와트' → '보조배터리' */
export function itemType(phrase) {
  const ws = words(phrase).filter((w) => !MODIFIERS.has(w));
  const t = ws.length ? (SYNONYMS[ws.at(-1)] ?? ws.at(-1)) : '';
  return NOT_ITEM.has(t) ? '' : t;
}

/** 품목 이름 → 쿠팡 검색어: 용량·개수·모델 번호·불용어를 빼고 앞쪽 4낱말까지. */
export function keywordOf(phrase) {
  let t = String(phrase).replace(/\b\d+\s*\+\s*\d+\b/g, ' ').trim().split(/\s*[/+,&|]\s*|\s*(?<=[가-힣a-z])or(?=[가-힣])\s*|\s(?:or|외)\s/)[0]; // 여러 물건을 늘어놓은 제목은 첫 물건만
  t = t.replace(/\d[\d.,]*\s*(?:kg|g|mg|ml|l|리터|개입|개|봉|팩|캔|입|매|롤|구|정|박스|종|세트|병|포|장|인치|cm|mm|m|w|와트|tb|gb|ea|p|x)\b/gi, ' ');
  t = t.replace(/\d[\d.,]*\s*(?:개입|개|봉|팩|캔|입|매|롤|구|정|박스|종|세트|병|포|장|인치|와트|리터)/g, ' ');
  const toks = t.split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
    .filter((w) => w && !/\d/.test(w) && !STOP.has(w) && !/^x$/i.test(w) && !SHOP_PARTS.some((x) => w.includes(x)));
  return toks.slice(0, 4).join(' ');
}

export function parse(source, body) {
  const posts = [];
  if (source === 'ppomppu') {
    for (const [, it] of body.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
      const title = text(it.match(/<title>([\s\S]*?)<\/title>/)?.[1]);
      const link = text(it.match(/<link>([\s\S]*?)<\/link>/)?.[1]);
      const votes = Number(it.match(/<hits>\s*\[(\d+)\|/)?.[1] ?? 0);
      posts.push({ link, title, cat: '', votes });
    }
  } else if (source === 'ruliweb') {
    for (const [, row] of body.matchAll(/<tr class="table_body[^"]*"[^>]*>([\s\S]*?)<\/tr>/g)) {
      const t = row.match(/class="subject_link deco"[^>]*href="([^"?]+)[^"]*"[^>]*>([\s\S]*?)<\/a>/);
      if (!t) continue;
      const cat = text(row.match(/<td class="divsn[^"]*"\s*>([\s\S]*?)<\/td>/)?.[1]);
      const v = text(row.match(/<td class="recomd[^"]*"\s*>([\s\S]*?)<\/td>/)?.[1]);
      posts.push({ link: t[1], title: text(t[2]), cat, votes: /^\d+$/.test(v) ? Number(v) : 0 });
    }
  } else if (source === 'clien') {
    for (const [, title, href] of body.matchAll(/class="list_subject"[^>]*title="([^"]*)"[^>]*>\s*<a href="([^"?]+)/g)) {
      posts.push({ link: `https://www.clien.net${href}`, title: text(title), cat: '', votes: 0 });
    }
  }
  const out = [];
  for (const p of posts) {
    if (!p.link || SKIP_BOARD_CATS.has(p.cat) || SKIP_TITLE.some((s) => p.title.includes(s))) continue;
    // 여러 물건을 늘어놓은 제목은 첫 물건만 보므로, 종류도 검색어에서 정한다.
    const kw = keywordOf(itemPhrase(p.title));
    const type = itemType(kw);
    if (!type || !words(kw).length) continue;
    // 제목 원문·링크는 남기지 않는다. 같은 글을 두 번 세지 않도록 링크의 해시만 쓴다.
    const id = crypto.createHash('sha1').update(p.link).digest('hex').slice(0, 12);
    out.push({ id, src: source, kw, type, votes: p.votes });
  }
  return out;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'ko-KR,ko;q=0.9' }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

/** 게시판 목록을 받아 store.posts에 쌓는다. 실패한 곳은 건너뛴다. */
export async function refresh(store, { today, fetcher = get, wait = 1000, log = console.log } = {}) {
  store.posts ??= {};
  const got = {};
  for (const [source, urls] of Object.entries(SOURCES)) {
    got[source] = 0;
    for (const url of urls) {
      try {
        for (const p of parse(source, await fetcher(url))) {
          const old = store.posts[p.id];
          store.posts[p.id] = { ...p, day: old?.day ?? today, votes: Math.max(p.votes, old?.votes ?? 0) };
          got[source]++;
        }
      } catch (e) {
        log(`⚠ 핫딜 ${source} 받기 실패 (${e.message}) — 건너뜀`);
      }
      if (wait) await sleep(wait);
    }
  }
  const cutoff = new Date(Date.parse(today) - KEEP_DAYS * 864e5).toISOString().slice(0, 10);
  store.posts = Object.fromEntries(Object.entries(store.posts).filter(([, p]) => p.day >= cutoff));
  return got;
}

/** 품목 종류별 인기 점수(최근 글 수 + 추천 많으면 조금 더, 여러 게시판에 올라오면 더). 종류마다 대표 검색어 하나. */
export function rankHot(store, { today, days = HOT_DAYS, limit = 12 } = {}) {
  const cutoff = new Date(Date.parse(today) - days * 864e5).toISOString().slice(0, 10);
  const groups = new Map();
  for (const stored of Object.values(store.posts ?? {})) {
    if (stored.day < cutoff) continue;
    // 규칙을 고친 뒤에도 쌓여 있던 품목에 새 규칙이 적용되도록 다시 다듬는다.
    const kw = keywordOf(stored.kw);
    const p = { ...stored, kw, type: itemType(kw) };
    if (!p.type || !words(kw).length) continue;
    const g = groups.get(p.type) ?? { type: p.type, score: 0, posts: 0, srcs: new Set(), kws: new Map(), last: '' };
    const w = 1 + Math.min(2, Math.log1p(p.votes ?? 0) / 2);
    g.score += w;
    g.posts++;
    g.srcs.add(p.src);
    g.kws.set(p.kw, (g.kws.get(p.kw) ?? 0) + w);
    if (p.day > g.last) g.last = p.day;
    groups.set(p.type, g);
  }
  return [...groups.values()]
    .map((g) => ({
      type: g.type,
      // 가장 많이 나온 검색어(같으면 브랜드가 붙은 긴 쪽)
      q: [...g.kws].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)[0][0],
      score: Math.round((g.score + (g.srcs.size - 1)) * 100) / 100,
      posts: g.posts,
      last: g.last,
    }))
    .sort((a, b) => b.score - a.score || b.last.localeCompare(a.last) || a.type.localeCompare(b.type))
    .slice(0, limit);
}

/** 검색 결과 중 정말 그 물건인 것만.
 * - 브랜드(검색어 첫 낱말이 종류가 아닐 때)가 있으면 이름에 브랜드가 든 것만. 하나도 없으면 다른 물건이다('피자마루 피자' → 냉동 피자 X).
 * - 이름에 종류 낱말이 든 것을 고르고, 종류를 잘못 잡았을 때(예: '온도조절')는 검색어 낱말이 2개 이상 겹치는 것으로 대신한다. */
export function relevant(found, { q, type }) {
  const flat = (s) => String(s ?? '').replace(/\s+/g, '').toLowerCase();
  const raw = Object.entries(SYNONYMS).filter(([, v]) => v === type).map(([k]) => k);
  const toks = q.split(' ').filter(Boolean);
  const brand = toks[0] !== type ? toks[0] : '';
  let pool = found;
  if (brand) {
    pool = found.filter((p) => flat(p.productName).includes(flat(brand)));
    if (!pool.length) return [];
  }
  const same = pool.filter((p) => [type, ...raw].some((t) => flat(p.productName).includes(flat(t))));
  if (same.length) return same;
  const others = toks.filter((t) => t !== type);
  return others.length >= 2 ? pool.filter((p) => others.filter((t) => flat(p.productName).includes(flat(t))).length >= 2) : [];
}
