import { test } from 'node:test';
import assert from 'node:assert/strict';
import { itemPhrase, itemType, keywordOf, parse, rankHot, refresh, relevant } from '../src/hotdeal.mjs';

test('itemPhrase strips shop tags, prices and reply counts', () => {
  assert.equal(itemPhrase('[쿠팡] 비비고 왕교자 1.05kg (53,280원/무료) (17)'), '비비고 왕교자 1.05kg');
  assert.equal(itemPhrase('[11번가] 앤커 파워뱅크 87와트 ...'), '앤커 파워뱅크 87와트');
});

test('keywordOf keeps brand + item, drops sizes, counts and model numbers', () => {
  assert.equal(keywordOf('1+1 샤오미 미지아 구강세정기 2세대 MEO705'), '샤오미 미지아 구강세정기');
  assert.equal(keywordOf('샤오미 미지아 구강세정기 2세대 MEO705'), '샤오미 미지아 구강세정기');
  assert.equal(keywordOf('일리윤 세라마이드 아토로션 564ml x2 + 350ml'), '일리윤 세라마이드 아토로션');
  assert.equal(keywordOf('비비고 왕교자1.05kg/8봉 53,280'), '비비고 왕교자');
  assert.equal(keywordOf('네이버멤버십 비비고 한섬만두 1.2kg'), '비비고 한섬만두');
  assert.equal(keywordOf('참진미채 국내가공 1kg'), '참진미채');
  assert.equal(keywordOf('파워에이드 스칼렛 스톰, 600ml, 20개'), '파워에이드 스칼렛 스톰');
  assert.equal(keywordOf('펩시 제로 라임or제로카페인 210ml 60캔'), '펩시 라임');
});

test('itemType names the kind of thing, folding synonyms', () => {
  assert.equal(itemType('앤커 파워뱅크'), '보조배터리');
  assert.equal(itemType('필립스 소닉케어 파워플로서'), '구강세정기');
  assert.equal(itemType('프로스펙스 메타 무선 넥워머'), '넥워머');
  assert.equal(itemType('네이버페이 결제시'), '');
});

test('parse keeps only keyword/type/votes and a link hash — no titles or links', () => {
  const rss = `<rss><item><title><![CDATA[[쿠팡] 일리윤 세라마이드 아토로션 564ml (19,900원/무료)]]></title><link>https://www.ppomppu.co.kr/zboard/view.php?id=ppomppu&no=1</link><hits>[5|100]</hits></item>
<item><title>[기타] 문화상품권 5% 할인</title><link>https://www.ppomppu.co.kr/zboard/view.php?id=ppomppu&no=2</link></item></rss>`;
  const posts = parse('ppomppu', rss);
  assert.equal(posts.length, 1);
  assert.deepEqual(Object.keys(posts[0]).sort(), ['id', 'kw', 'src', 'type', 'votes']);
  assert.deepEqual([posts[0].kw, posts[0].type, posts[0].votes], ['일리윤 세라마이드 아토로션', '아토로션', 5]);
  assert.ok(!JSON.stringify(posts).includes('19,900') && !JSON.stringify(posts).includes('ppomppu.co.kr'));

  const rw = `<tr class="table_body blocktarget"><td class="divsn text_over"><a>디지털</a></td><td class="subject"><a class="subject_link deco" href="https://bbs.ruliweb.com/market/board/1020/read/9?page=1"> 앤커 파워뱅크 87와트 (35,000원)</a></td><td class="recomd" >7</td></tr>
<tr class="table_body"><td class="divsn">상품권</td><td><a class="subject_link deco" href="https://bbs.ruliweb.com/x/1">편의점 상품권</a></td></tr>`;
  const r = parse('ruliweb', rw);
  assert.deepEqual(r.map((p) => [p.kw, p.type, p.votes]), [['앤커 파워뱅크', '보조배터리', 7]]);
});

test('refresh stacks posts, keeps first-seen day, drops old ones and survives a failing source', async () => {
  const store = { posts: { old: { id: 'old', src: 'clien', kw: '옛날 물건', type: '물건', votes: 0, day: '2026-01-01' } } };
  const fetcher = async (url) => {
    if (url.includes('clien')) throw new Error('HTTP 403');
    if (url.includes('ppomppu')) return '<item><title>샤오미 구강세정기 (39,000원)</title><link>https://p/1</link><hits>[2|9]</hits></item>';
    return '';
  };
  const got = await refresh(store, { today: '2026-02-01', fetcher, wait: 0, log: () => {} });
  assert.deepEqual(got, { ppomppu: 1, ruliweb: 0, clien: 0 });
  assert.deepEqual(Object.values(store.posts).map((p) => [p.kw, p.day]), [['샤오미 구강세정기', '2026-02-01']]);
  await refresh(store, { today: '2026-02-03', fetcher, wait: 0, log: () => {} });
  assert.equal(Object.values(store.posts)[0].day, '2026-02-01');
});

test('rankHot groups by item type and prefers items posted more often and on more boards', () => {
  const store = { posts: {
    a: { src: 'ppomppu', kw: '샤오미 구강세정기', type: '구강세정기', votes: 3, day: '2026-02-01' },
    b: { src: 'clien', kw: '필립스 소닉케어 파워플로서', type: '구강세정기', votes: 0, day: '2026-02-02' },
    c: { src: 'ruliweb', kw: '앤커 파워뱅크', type: '보조배터리', votes: 0, day: '2026-02-02' },
    d: { src: 'ruliweb', kw: '오래된 물건', type: '물건', votes: 50, day: '2026-01-01' },
  } };
  const hot = rankHot(store, { today: '2026-02-03' });
  assert.deepEqual(hot.map((h) => [h.type, h.q, h.posts]), [['구강세정기', '샤오미 구강세정기', 2], ['보조배터리', '앤커 파워뱅크', 1]]);
});

test('relevant keeps search results that are the item, and the brand when enough match', () => {
  const found = [
    { productName: '샤오미 미지아 구강세정기 MEO701' },
    { productName: '샤오미 구강 세정기 휴대용' },
    { productName: '파나소닉 구강세정기' },
    { productName: '샤오미 전동칫솔' },
  ];
  assert.deepEqual(relevant(found, { q: '샤오미 구강세정기', type: '구강세정기' }).map((p) => p.productName), ['샤오미 미지아 구강세정기 MEO701', '샤오미 구강 세정기 휴대용']);
  assert.equal(relevant([{ productName: '앤커 파워뱅크 20000' }], { q: '앤커 보조배터리', type: '보조배터리' }).length, 1);
  assert.equal(relevant([{ productName: '피자 치즈' }], { q: '피자마루 피자', type: '피자' }).length, 0);
  assert.equal(relevant([{ productName: 'WD My Passport 외장하드' }], { q: 'WD 외장하드', type: '외장하드' }).length, 1);
  assert.equal(relevant([{ productName: '차이슨 BLDC 선풍기 LED 리모컨' }, { productName: '신일 선풍기' }], { q: 'LED 차이슨 BLDC 온도조절', type: '온도조절' }).length, 1);
});
