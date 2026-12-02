// Fetches products from Coupang Partners API (or mock data when no keys) and
// merges them into data/products.json with a per-day price history.
import fs from 'node:fs/promises';
import path from 'node:path';
import { createClient, optionId } from './coupang.mjs';
import { createUpsert } from './merge.mjs';
import { mockClient } from './mock.mjs';
import { rankHot, refresh as refreshHot, relevant } from './hotdeal.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const DATA = path.join(ROOT, 'data');
const config = JSON.parse(await fs.readFile(path.join(ROOT, 'site.config.json'), 'utf8'));

async function readJson(file, fallback) {
  try { return JSON.parse(await fs.readFile(path.join(DATA, file), 'utf8')); }
  catch { return fallback; }
}
const writeJson = (file, v) => fs.writeFile(path.join(DATA, file), JSON.stringify(v, null, 1) + '\n');

const { COUPANG_ACCESS_KEY, COUPANG_SECRET_KEY, COUPANG_SUB_ID } = process.env;
const live = Boolean(COUPANG_ACCESS_KEY && COUPANG_SECRET_KEY);
const api = live
  ? createClient({ accessKey: COUPANG_ACCESS_KEY, secretKey: COUPANG_SECRET_KEY, subId: COUPANG_SUB_ID })
  : mockClient();
console.log(live ? '▶ LIVE 모드: 쿠팡 파트너스 API 호출' : '▶ MOCK 모드: API 키가 없어 샘플 데이터 사용');

await fs.mkdir(DATA, { recursive: true });
let products = await readJson('products.json', {});
const state = await readJson('state.json', { guideCursor: 0, lists: {} });
const today = new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10); // KST date
if (live && state.mode === 'mock') {
  console.log('↺ MOCK → LIVE 전환: 샘플 데이터를 비웁니다');
  products = {};
  state.lists = {};
}
// One-time migration: re-key products by option (vendorItemId). Old histories mixed
// different options of the same product, so keep only each item's latest price.
if (state.idScheme !== 'option') {
  const remap = {};
  const migrated = {};
  for (const [oldId, p] of Object.entries(products)) {
    const id = optionId({ productId: oldId, productUrl: p.url });
    remap[oldId] = id;
    migrated[id] = { ...p, id, productId: oldId, history: p.history.slice(-1) };
  }
  products = migrated;
  for (const key of Object.keys(state.lists)) state.lists[key] = [...new Set(state.lists[key].map((id) => remap[id] ?? id))];
  state.telegramPosted = [];
  state.idScheme = 'option';
  console.log(`↺ 옵션 단위 추적으로 전환: 상품 ${Object.keys(products).length}개 (가격 이력 초기화)`);
}
// Drop products not seen for 90 days to keep the repo small.
const cutoff = new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10);
products = Object.fromEntries(Object.entries(products).filter(([, p]) => p.lastSeen >= cutoff));
const n = config.limits.productsPerList;

const upsert = createUpsert(products, today);

async function safe(label, fn) {
  try { return await fn(); }
  catch (e) { console.warn(`⚠ ${label} 실패: ${e.message}`); return null; }
}

const lists = state.lists;
// Forget lists for categories/guides removed from the config.
const valid = new Set(['goldbox', ...config.categories.map((c) => `best:${c.slug}`), ...config.guides.map((g) => `guide:${g.slug}`)]);
// '요즘 많이 찾는' 목록(hot:<품목 종류>)은 아래에서 새 순위로 다시 정한다.
for (const key of Object.keys(lists)) if (key.startsWith('hot:')) valid.add(key);
for (const key of Object.keys(lists)) if (!valid.has(key)) delete lists[key];

const gold = await safe('goldbox', () => api.goldbox());
if (gold) lists.goldbox = upsert(gold).slice(0, n * 2);

// Track more best-sellers than we display so price drops are caught across a wider set.
const bestLimit = config.limits.bestLimit ?? n;
for (const c of config.categories) {
  let best = await safe(`best ${c.name}`, () => api.best(c.id, bestLimit));
  if (!best && bestLimit > n) best = await safe(`best ${c.name} (limit ${n})`, () => api.best(c.id, n));
  if (best) lists[`best:${c.slug}`] = upsert(best);
}

// '요즘 많이 찾는' 품목: 핫딜 게시판 목록(제목)에서 품목 이름만 모아 순위를 낸다(src/hotdeal.mjs).
// 게시판은 3시간에 한 번만 읽는다. 로컬 MOCK 실행에서는 읽지 않는다(HOTDEAL_FETCH=1이면 읽음).
const hotCfg = { enabled: true, items: 12, perList: 6, searchPerRun: 3, refreshHours: 12, fetchHours: 3, ...config.hot };
const now = Date.now();
if (hotCfg.enabled) {
  const store = await readJson('hotdeal.json', { posts: {} });
  if ((live || process.env.HOTDEAL_FETCH) && now - Date.parse(store.fetchedAt ?? 0) >= hotCfg.fetchHours * 36e5) {
    const got = await safe('핫딜 게시판', () => refreshHot(store, { today }));
    if (got) {
      store.fetchedAt = new Date().toISOString();
      await writeJson('hotdeal.json', store);
      console.log(`🔥 핫딜 품목 받음 ${JSON.stringify(got)} → 쌓인 품목 ${Object.keys(store.posts).length}개`);
    }
  }
  const prev = Object.fromEntries((state.hot ?? []).map((h) => [h.type, h]));
  state.hot = rankHot(store, { today, limit: hotCfg.items }).map((h) => ({
    ...h, searchedAt: prev[h.type]?.q === h.q ? prev[h.type].searchedAt : undefined, found: prev[h.type]?.q === h.q ? prev[h.type].found : undefined,
  }));
  const keep = new Set(state.hot.map((h) => `hot:${h.type}`));
  for (const key of Object.keys(lists)) if (key.startsWith('hot:') && !keep.has(key)) delete lists[key];
} else {
  delete state.hot;
  for (const key of Object.keys(lists)) if (key.startsWith('hot:')) delete lists[key];
}

// The search API has the tightest (and undocumented) quota, and exceeding it may
// block the key, so cap calls per rolling hour and back off on 403/429.
// '요즘 많이 찾는' 검색과 가이드 검색이 같은 시간당 상한을 나눠 쓴다.
const g = config.guides;
const maxPerHour = config.limits.maxSearchPerHour ?? 10;
state.searchLog = (state.searchLog ?? []).filter((t) => now - Date.parse(t) < 36e5);
const left = () => maxPerHour - state.searchLog.length;
let paused = state.searchPausedUntil && now < Date.parse(state.searchPausedUntil);
async function search(keyword) {
  state.searchLog.push(new Date().toISOString());
  try {
    return await api.search(keyword, n);
  } catch (e) {
    console.warn(`⚠ search "${keyword}" 실패: ${e.message}`);
    if (e.status === 403 || e.status === 429) {
      state.searchPausedUntil = new Date(now + 36e5).toISOString();
      paused = true;
      console.warn('⏸ 호출 한도로 보여 1시간 동안 검색을 멈춥니다');
    }
    return null;
  }
}
if (paused) console.log(`⏸ 검색 API 일시 중지 중 (${state.searchPausedUntil}까지)`);

// 인기 품목: 한 번도 안 찾았거나 refreshHours가 지난 것부터, 실행마다 몇 개씩만.
let hotDone = 0;
const due = (state.hot ?? [])
  .filter((h) => !h.searchedAt || now - Date.parse(h.searchedAt) >= hotCfg.refreshHours * 36e5)
  .sort((a, b) => (a.searchedAt ? 1 : 0) - (b.searchedAt ? 1 : 0) || (a.searchedAt ?? '').localeCompare(b.searchedAt ?? ''));
for (const h of due) {
  if (paused || hotDone >= hotCfg.searchPerRun || left() <= 0) break;
  hotDone++;
  const found = await search(h.q);
  if (!found) continue;
  const items = relevant(found, h);
  h.searchedAt = new Date().toISOString();
  h.found = items.length;
  if (items.length) lists[`hot:${h.type}`] = upsert(items, { source: 'search' }).slice(0, hotCfg.perList);
  else delete lists[`hot:${h.type}`];
}

if (!paused) {
  const budget = Math.max(0, Math.min(config.limits.searchPerRun, left(), g.length));
  // Guides never searched yet (just added to the config) go first so their pages fill
  // within a run or two instead of waiting for the full rotation.
  const fresh = g.filter((x) => !(`guide:${x.slug}` in lists));
  let done = 0;
  let rotated = 0;
  for (; done < budget && !paused; done++) {
    const guide = done < fresh.length ? fresh[done] : g[(state.guideCursor + rotated++) % g.length];
    const key = `guide:${guide.slug}`;
    const found = await search(guide.keyword);
    if (found?.length) lists[key] = upsert(found, { source: 'search' }).slice(0, n);
    else if (found) lists[key] ??= []; // searched, nothing found: don't keep jumping the queue
  }
  state.guideCursor = (state.guideCursor + rotated) % Math.max(g.length, 1);
  console.log(`🔎 검색: 인기 품목 ${hotDone}회 + 가이드 ${done}회 (최근 1시간 ${state.searchLog.length}회 / 상한 ${maxPerHour})`);
}
state.updatedAt = new Date().toISOString();
state.mode = live ? 'live' : 'mock';

await writeJson('products.json', products);
await writeJson('state.json', state);
console.log(`✔ 상품 ${Object.keys(products).length}개, 리스트 ${Object.keys(lists).length}개 저장`);
