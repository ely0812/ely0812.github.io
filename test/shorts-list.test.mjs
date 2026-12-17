import {test} from 'node:test'
import assert from 'node:assert/strict'
import {visible} from '../src/shorts-list.mjs'
const card = {link:'https://link.coupang.com/example',name:'시험',day:'2026-12-16',publishAt:'2026-12-16T18:00:00+09:00'}
test('예약한 상품은 공개 직전까지 나오지 않는다',()=>{
 const at=Date.parse(card.publishAt)
 assert.deepEqual(visible([card],at-1),[])
 assert.deepEqual(visible([card],at),[card])
})
test('날짜나 주소가 깨진 한 건이 다른 상품을 감추지 않는다',()=>{
 assert.deepEqual(visible([null,{...card,publishAt:'bad'},{...card,link:'bad'},card],Date.parse(card.publishAt)),[card])
})
test('잘못된 공개 시각은 제작일 자정으로 앞당기지 않는다',()=>{
 const late=Date.parse('2026-12-19T00:00:00+09:00')
 for(const publishAt of [0,false,null,'','2026-02-30T12:00:00+09:00','2026-12-10','2026-12-11T00:00:00','2026-12-12T24:00:00+09:00']) {
   assert.deepEqual(visible([{...card,publishAt}],late),[],String(publishAt))
 }
})
test('예전 날짜 전용 자료는 한국 자정 기준, UTC 예약은 실제 공개 시각 기준',()=>{
 const {publishAt,...legacy}=card
 const midnight=Date.parse('2026-12-15T15:00:00Z')
 const scheduled={...card,publishAt:'2026-12-15T15:00:00.000Z'}
 assert.deepEqual(visible([legacy,scheduled],midnight-1),[])
 assert.deepEqual(visible([legacy,scheduled],midnight),[legacy,scheduled])
})
