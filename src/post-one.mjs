// 사장님이 고른 상품 하나를 텔레그램 채널에 올린다(Actions의 'post-one' 버튼에서 실행).
// 가격·링크는 쿠팡 API 검색으로 지금 다시 받고(사장님 파트너스 링크), 우리 가격 기록과 비교한다.
//
//   node src/post-one.mjs --keyword "쿠쿠 레스티노 안마의자" --id <vendorItemId> [--send]
//
// --send가 없으면 보낼 글만 찍는다(미리보기). 보내면 그날 자동 하락 알림에서 같은 상품을 다시 올리지 않고,
// 값이 다시 오르면 자동 알림처럼 원래 글에 '종료된 특가'를 붙이도록 state에 기록한다.
import fs from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { createClient, optionId } from './coupang.mjs';
import { createUpsert } from './merge.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = async (f) => JSON.parse(await fs.readFile(path.join(ROOT, f), 'utf8'));
const write = (f, v) => fs.writeFile(path.join(ROOT, f), JSON.stringify(v, null, 1) + '\n');
const { values: args } = parseArgs({ options: { keyword: { type: 'string' }, id: { type: 'string' }, send: { type: 'boolean' } } });
if (!args.keyword || !args.id) {
  console.error('사용법: node src/post-one.mjs --keyword "상품 이름" --id <vendorItemId> [--send]');
  process.exit(1);
}

const config = await read('site.config.json');
const products = await read('data/products.json');
const state = await read('data/state.json');
const { COUPANG_ACCESS_KEY, COUPANG_SECRET_KEY, COUPANG_SUB_ID, TELEGRAM_BOT_TOKEN: token, TELEGRAM_CHAT_ID: chatId } = process.env;
const api = createClient({ accessKey: COUPANG_ACCESS_KEY, secretKey: COUPANG_SECRET_KEY, subId: COUPANG_SUB_ID });

const found = await api.search(args.keyword, 10);
const raw = found.find((p) => optionId(p) === String(args.id));
if (!raw) {
  console.error(`✖ 검색 결과에 상품 ${args.id}이(가) 없습니다. 검색어를 상품 이름에 더 가깝게 바꿔 주세요. 찾은 상품:`);
  for (const p of found) console.error(`  - ${optionId(p)} ${p.productName} ${Number(p.productPrice).toLocaleString('ko-KR')}원`);
  process.exit(1);
}

const now = new Date();
const today = new Date(now.getTime() + 9 * 36e5).toISOString().slice(0, 10);
const prevHistory = (products[args.id]?.history ?? []).filter((h) => h.date !== today);
createUpsert(products, today)([raw], { source: 'search' });
const p = products[args.id];

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const won = (n) => `${Number(n).toLocaleString('ko-KR')}원`;
const kst = new Date(now.getTime() + 9 * 36e5);
const asOf = `${kst.getUTCMonth() + 1}월 ${kst.getUTCDate()}일 ${kst.getUTCHours()}시 기준`;
const before = prevHistory.at(-1);
const percent = before ? Math.round(((before.price - p.price) / before.price) * 100) : 0;
const recordLow = prevHistory.length >= 6 && p.price < Math.min(...prevHistory.map((h) => h.price));
const t = config.telegram.tiers ?? { insane: 50, hot: 30 };
const tags = [];
if (percent >= t.insane) tags.push('🔥 <b>무지성구매급 초특가</b>');
else if (percent >= t.hot) tags.push('⚡ <b>초특가</b>');
else if (percent > 0) tags.push('📉 <b>가격 하락</b>');
else tags.push('👀 <b>눈여겨볼 상품</b>');
if (recordLow) tags.push(`🏆 <b>역대급 최저가</b> (${prevHistory.length + 1}일 기록 중 최저)`);
const hurry = percent >= t.insane ? '\n⏰ 수량·시간 한정일 수 있어요. 곧 끝날 수 있음!' : '';
// 전 기록이 하루 넘게 지난 값이면 날짜를 밝힌다(한 달 전 값을 '어제 값'처럼 보이지 않게).
const [, bm, bd] = before?.date.split('-').map(Number) ?? [];
const priceLine = percent > 0
  ? `${before.date === new Date(Date.parse(today) - 864e5).toISOString().slice(0, 10) ? '' : `${bm}월 ${bd}일 기록 `}${won(before.price)} → <b>${won(p.price)}</b> (-${percent}%) · ${asOf}`
  : `<b>${won(p.price)}</b> · ${asOf}`;
const site = config.baseUrl.replace(/\/$/, '');
// 첫 줄 물건명, 다음 줄 대가성 문구(2026-12-07 사장님 결정, 자동 하락 알림과 같은 모양).
const text = `<b>${esc(p.name)}</b>\n<i>${esc(config.disclosure)}</i>\n\n${tags.join(' · ')}${hurry}\n${priceLine}\n${p.rocket ? '🚀 로켓배송\n' : ''}\n👉 <a href="${esc(p.url)}">쿠팡에서 보기</a>\n📊 <a href="${site}/deals/">오늘의 가격 하락 전체</a>`;

console.log('──── 보낼 글 ────');
console.log(text);
console.log('────────────────');
if (!args.send) {
  console.log('미리보기만 했습니다(--send 없음). 채널에는 보내지 않았습니다.');
  process.exit(0);
}
if (!token || !chatId) { console.error('✖ TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID가 없습니다'); process.exit(1); }

const send = (method, body) => fetch(`https://api.telegram.org/bot${token}/${method}`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ chat_id: chatId, parse_mode: 'HTML', ...body }),
});
let kind = 'photo';
let res = await send('sendPhoto', { photo: p.image, caption: text });
if (!res.ok) { kind = 'text'; res = await send('sendMessage', { text, link_preview_options: { is_disabled: true } }); }
if (!res.ok) { console.error(`✖ 텔레그램 전송 실패: ${res.status} ${await res.text()}`); process.exit(1); }
const messageId = (await res.json().catch(() => ({})))?.result?.message_id;
state.activeDeals ??= {};
state.activeDeals[p.id] = { name: p.name, price: p.price, before: before?.price ?? p.price, messageId, kind, text, postedAt: today };
state.telegramPosted = [...new Set([...(state.telegramPosted ?? []), `${p.id}:${today}`])];
await write('data/products.json', products);
await write('data/state.json', state);
console.log(`✔ 텔레그램 게시: ${p.name}`);
