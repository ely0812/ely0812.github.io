(() => {
  const input = document.getElementById('find-short')
  const summary = document.getElementById('found-shorts')
  const clean = text => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
  const cards = [...document.querySelectorAll('#short-list > li')].map(li =>
    [li, clean(li.querySelector('h3').textContent), clean(li.dataset.date || '')])
  for (const [li] of cards) {
    const img = li.querySelector('img')
    // Keep the product name, price and sponsored link usable if the remote photo is unavailable.
    if (!img) continue
    const fallback = () => { img.parentElement.hidden = true }
    img.addEventListener('error', fallback, {once:true})
    if (img.complete && !img.naturalWidth) fallback()
  }
  const days = document.getElementById('short-days')
  const dates = [...new Set(cards.map(([li])=>li.dataset.date))].slice(0,3)
  for (const day of dates) {
    const [year,m,d] = day.split('-')
    const btn = document.createElement('button')
    btn.type='button'
    btn.textContent=Number(m)+'월 '+Number(d)+'일'
    btn.dataset.date=day
    btn.setAttribute('aria-label',year+'년 '+btn.textContent+' 영상')
    btn.addEventListener('click',()=>{
      input.value=input.value===day?'':day
      update()
    })
    days.append(btn)
  }
  function update() {
    for (const b of days.children) b.setAttribute('aria-pressed',String(b.dataset.date===input.value))
    // Match complete calendar components before normalizing product words.
    const requested = []
    const text = input.value.normalize('NFKC').replace(/(?:^|\s)(?:(\d{4})\s*[-./년]\s*)?(\d{1,2})\s*[-./월]\s*(\d{1,2})일?(?=\s|$)/gu,
      (raw,y,m,d)=>{
        if (+m<1 || +m>12 || +d<1 || +d>31) return raw
        requested.push((y||'')+m.padStart(2,'0')+d.padStart(2,'0'))
        return ' '
      })
    const terms = text.trim().split(/\s+/).map(clean).filter(Boolean)
    let count = 0
    for (const [li,title,date] of cards) {
      li.hidden = !requested.every(part=>date.endsWith(part)) || !terms.every(word=>title.includes(word) || date.includes(word))
      if (!li.hidden) count++
    }
    summary.textContent = count ? count+'개 상품' : '일치하는 상품이 없습니다. 브랜드나 날짜만 넣어 보세요. 방금 공개된 영상은 다음 갱신 때 보일 수 있습니다.'
  }
  input.addEventListener('input',update)
  document.getElementById('clear-short').addEventListener('click',()=>{
    input.value = ''
    update()
    input.focus()
  })
  document.getElementById('short-search').hidden=false
  update()
})()
