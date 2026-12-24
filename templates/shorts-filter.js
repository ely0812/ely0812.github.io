(() => {
  const input = document.getElementById('find-short')
  const summary = document.getElementById('found-shorts')
  const clean = text => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
  const cards = [...document.querySelectorAll('#short-list > li')].map(li =>
    [li, clean(li.querySelector('h3').textContent), clean(li.dataset.date || ''),
     clean(li.querySelector('.clip-name span')?.textContent || ''), li.dataset.time || ''])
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
      // A typed date is a filter too. A new chip replaces only that date.
      const selected = btn.getAttribute('aria-pressed')==='true'
      input.value = parse(input.value).withoutDate.trim()
      chip = selected ? '' : day
      update()
    })
    days.append(btn)
  }
  // The calendar chips narrow the current words, even for titles shared by two videos.
  let chip = ''
  function parse(rawText) {
    const requested = []
    const hour = []
    const text = rawText.normalize('NFKC').replace(/(?:^|\s)(?:(\d{4})\s*[-./년]\s*)?(\d{1,2})\s*[-./월]\s*(\d{1,2})일?(?=\s|$)/gu,
      (raw,y,m,d)=>{
        if (+m<1 || +m>12 || +d<1 || +d>31) return raw
        requested.push((y||'')+m.padStart(2,'0')+d.padStart(2,'0'))
        return ' '
      })
    const words = text.replace(/(?:^|\s)(정오|(?:오전|오후|낮)\s*\d{1,2}시|(?:[01]?\d|2[0-3]):[0-5]\d)(?=\s|$)/gu, (term) => {
      const clock = term.trim()
      if (clock === '정오') hour.push('12:00')
      else if (clock.includes(':')) hour.push(clock.padStart(5,'0'))
      else {
        const h = Number(clock.match(/\d+/)[0])
        if (h < 1 || h > 12) return term
        hour.push(String(h % 12 + (clock.startsWith('오전') ? 0 : 12)).padStart(2,'0') + ':00')
      }
      return ' '
    })
    return {requested, words, hour, withoutDate:text}
  }
  function update() {
    // YouTube shows our titles with a leading [광고]; a pasted title must still match.
    const typed = input.value.replace(/^\s*\[?광고\]?\s+/, '')
    const exact = clean(typed)
    const {requested, words, hour} = parse(typed)
    for (const b of days.children) {
      const pressed = chip ? b.dataset.date===chip : requested.length===1 && clean(b.dataset.date).endsWith(requested[0])
      b.setAttribute('aria-pressed', String(pressed))
    }
    const terms = words.trim().split(/\s+/).map(clean).filter(Boolean)
    let count = 0
    for (const [li,title,date,clip,time] of cards) {
      const full = exact && (clip === exact || title === exact)
      const matches = requested.every(part=>date.endsWith(part)) && hour.every(t=>t===time)
        && terms.every(word=>title.includes(word) || date.includes(word) || clip.includes(word))
      li.hidden = !!((chip && date!==clean(chip)) || !(full || matches))
      if (!li.hidden) count++
    }
    summary.textContent = count ? count+'개 상품' : '일치하는 상품이 없습니다. 날짜 선택을 해제하거나 상품명만 넣어 보세요. 방금 공개된 영상은 다음 갱신 때 보일 수 있습니다.'
  }
  input.addEventListener('input', () => {
    if (parse(input.value).requested.length) chip = ''
    update()
  })
  document.getElementById('clear-short').addEventListener('click',()=>{
    chip = ''
    input.value = ''
    update()
    input.focus()
  })
  document.getElementById('short-search').hidden=false
  update()
})()
