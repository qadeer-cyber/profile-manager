// Runs inside the page: finds text that leaves its box, text that lies on other text, and pages that scroll sideways.
// Returns a list of short problem descriptions (empty when the page is clean).
export function layoutProbe() {
  const problems = [];
  const label = el => {
    const text = (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    const cls = typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
    return `${el.tagName.toLowerCase()}${cls} “${text}”`;
  };
  const visible = el => {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const clipped = el => { for (let p = el; p && p !== document.body; p = p.parentElement) { const cs = getComputedStyle(p); if (cs.display === 'none' || cs.visibility === 'hidden') return true; } return false; };
  // 1. The page itself must not scroll sideways.
  const root = document.documentElement;
  if (root.scrollWidth > innerWidth + 1) problems.push(`page scrolls sideways (${root.scrollWidth}px in ${innerWidth}px)`);
  const content = document.querySelector('.content');
  if (content && content.scrollWidth > content.clientWidth + 1) problems.push(`content scrolls sideways (${content.scrollWidth}px in ${content.clientWidth}px)`);
  // Text rectangles, one per text node.
  const texts = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.nodeValue.trim()) continue;
    const el = node.parentElement;
    if (!el || ['SCRIPT', 'STYLE', 'OPTION', 'NOSCRIPT', 'TEXTAREA'].includes(el.tagName) || el.closest('svg,.sr-only,[aria-hidden="true"],select') || !visible(el) || clipped(el)) continue;
    const range = document.createRange(); range.selectNodeContents(node);
    const clips = [];
    let sticky = false;
    for (let p = el; p && p !== document.documentElement; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (cs.position === 'sticky' || cs.position === 'fixed') sticky = true;
      if (p !== el && (cs.overflowX !== 'visible' || cs.overflowY !== 'visible')) clips.push(p.getBoundingClientRect());
    }
    const rects = [...range.getClientRects()].map(r => {
      let left = r.left, right = r.right, top = r.top, bottom = r.bottom;
      for (const c of clips) { left = Math.max(left, c.left); right = Math.min(right, c.right); top = Math.max(top, c.top); bottom = Math.min(bottom, c.bottom); }
      // Glyph ink fills about 70% of the font's content box, so lines of tight line height are not reported as overlapping.
      const trim = (r.bottom - r.top) * 0.15;
      top = Math.max(top, r.top + trim); bottom = Math.min(bottom, r.bottom - trim);
      return { left, right, top, bottom, width: right - left, height: bottom - top, full: r };
    }).filter(r => r.width > 1 && r.height > 1);
    if (rects.length) texts.push({ el, node, rects, sticky });
  }
  // 2. Text must stay inside the box that holds it (a button, a card, a pill, a panel).
  const boxOf = el => {
    for (let p = el; p && p !== document.body; p = p.parentElement) {
      const cs = getComputedStyle(p);
      const hasBorder = ['Top', 'Right', 'Bottom', 'Left'].some(side => parseFloat(cs['border' + side + 'Width']) > 0 && cs['border' + side + 'Style'] !== 'none');
      const hasBg = cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent';
      if (['BUTTON', 'INPUT', 'SELECT'].includes(p.tagName) || hasBorder || hasBg) return p;
    }
    return null;
  };
  const seenBoxes = new Set();
  for (const { el, rects } of texts) {
    const box = boxOf(el);
    if (!box || box === document.documentElement || seenBoxes.has(box + '|' + el)) continue;
    const cs = getComputedStyle(el);
    if (cs.textOverflow === 'ellipsis' || cs.overflow === 'hidden' || getComputedStyle(box).overflowX === 'auto' || getComputedStyle(box).overflowX === 'scroll') continue;
    const b = box.getBoundingClientRect();
    // A box that scrolls or clips inside a bigger scroll area is judged by its own edges.
    const left = Math.min(...rects.map(r => r.full.left)), right = Math.max(...rects.map(r => r.full.right));
    if (right > b.right + 1.5 || left < b.left - 1.5) { problems.push(`text leaves its box: ${label(el)} (text ${Math.round(left)}–${Math.round(right)}, box ${Math.round(b.left)}–${Math.round(b.right)} in ${label(box)})`); seenBoxes.add(box + '|' + el); }
  }
  // 3. Text lying on other text.
  const related = (a, b) => a === b || a.contains(b) || b.contains(a);
  for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) {
    const a = texts[i], b = texts[j];
    if (related(a.el, b.el) || a.sticky || b.sticky) continue;
    for (const ra of a.rects) for (const rb of b.rects) {
      const w = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left), h = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
      if (w > 3 && h > 3 && w * h > 20) { problems.push(`text overlaps text: ${label(a.el)} on ${label(b.el)}`); return problems.slice(0, 40); }
    }
  }
  return [...new Set(problems)].slice(0, 40);
}

// Contrast of the hero's title and subtitle against what is painted behind them (the mountain art), measured from pixels:
// the text is hidden, the area is photographed, and the brightest pixel behind each text box is compared with the text colour.
export async function heroTextContrast(page) {
  const out = [];
  const lum = ([r, g, b]) => { const f = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  for (const selector of ['.hero-text h1', '.hero-text p']) {
    const box = page.locator(selector).first();
    if (!(await box.count())) continue;
    const info = await box.evaluate(el => { const r = el.getBoundingClientRect(); const range = document.createRange(); range.selectNodeContents(el); const t = [...range.getClientRects()]; const color = getComputedStyle(el).color.match(/\d+/g).slice(0, 3).map(Number);
      return { color, rects: t.map(x => ({ x: x.left, y: x.top, width: x.width, height: x.height })) }; });
    await page.addStyleTag({ content: '.hero-text h1,.hero-text p{color:transparent!important;text-shadow:none!important}' });
    let worst = 0;
    for (const rect of info.rects) {
      if (rect.width < 2 || rect.height < 2) continue;
      const png = await page.screenshot({ clip: { x: Math.max(0, rect.x), y: Math.max(0, rect.y), width: rect.width, height: rect.height } });
      const px = await page.evaluate(async b64 => { const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode(); const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data; let best = [0, 0, 0], max = -1; for (let i = 0; i < d.length; i += 4) { const l = d[i] * 0.2126 + d[i + 1] * 0.7152 + d[i + 2] * 0.0722; if (l > max) { max = l; best = [d[i], d[i + 1], d[i + 2]]; } } return best; }, png.toString('base64'));
      const a = lum(info.color), b = lum(px); const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      worst = worst ? Math.min(worst, ratio) : ratio;
    }
    await page.evaluate(() => { for (const s of document.querySelectorAll('style')) if (s.textContent.includes('.hero-text h1,.hero-text p{color:transparent!important;text-shadow:none!important}')) s.remove(); });
    out.push({ selector, ratio: Math.round(worst * 100) / 100 });
  }
  return out;
}
