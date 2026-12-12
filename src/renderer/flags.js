// Générateur de drapeaux SVG
function flagSVG(flag, w = 300, h = 200) {
  if (!flag) flag = { pattern: 'solid', colors: ['#555', '#777', '#999'] };
  if (flag.image) return `<img src="${flag.image}" alt="">`;
  const [a, b, c] = flag.colors || ['#555', '#888', '#bbb'];
  let s = '';
  switch (flag.pattern) {
    case 'solid': s = `<rect width="${w}" height="${h}" fill="${a}"/>`; break;
    case 'tri-v': s = `<rect width="${w / 3}" height="${h}" fill="${a}"/><rect x="${w / 3}" width="${w / 3}" height="${h}" fill="${b}"/><rect x="${2 * w / 3}" width="${w / 3 + 1}" height="${h}" fill="${c}"/>`; break;
    case 'tri-h': s = `<rect width="${w}" height="${h / 3}" fill="${a}"/><rect y="${h / 3}" width="${w}" height="${h / 3}" fill="${b}"/><rect y="${2 * h / 3}" width="${w}" height="${h / 3 + 1}" fill="${c}"/>`; break;
    case 'bi-h': s = `<rect width="${w}" height="${h / 2}" fill="${a}"/><rect y="${h / 2}" width="${w}" height="${h / 2}" fill="${b}"/>`; break;
    case 'bi-v': s = `<rect width="${w / 2}" height="${h}" fill="${a}"/><rect x="${w / 2}" width="${w / 2}" height="${h}" fill="${b}"/>`; break;
    case 'nordic': s = `<rect width="${w}" height="${h}" fill="${a}"/><rect x="${w * .28}" width="${w * .13}" height="${h}" fill="${b}"/><rect y="${h * .42}" width="${w}" height="${h * .16}" fill="${b}"/><rect x="${w * .31}" width="${w * .07}" height="${h}" fill="${c}"/><rect y="${h * .46}" width="${w}" height="${h * .08}" fill="${c}"/>`; break;
    case 'cross': s = `<rect width="${w}" height="${h}" fill="${a}"/><rect x="${w * .42}" width="${w * .16}" height="${h}" fill="${b}"/><rect y="${h * .38}" width="${w}" height="${h * .24}" fill="${b}"/>`; break;
    case 'saltire': s = `<rect width="${w}" height="${h}" fill="${a}"/><path d="M0 0L${w} ${h}M${w} 0L0 ${h}" stroke="${b}" stroke-width="${h * .2}"/><path d="M0 0L${w} ${h}M${w} 0L0 ${h}" stroke="${c}" stroke-width="${h * .07}"/>`; break;
    case 'canton': s = `<rect width="${w}" height="${h}" fill="${a}"/>` + [1, 3, 5].map(i => `<rect y="${h * i / 7}" width="${w}" height="${h / 7}" fill="${b}"/>`).join('') + `<rect width="${w * .45}" height="${h * 4 / 7}" fill="${c}"/>`; break;
    case 'diag': s = `<rect width="${w}" height="${h}" fill="${a}"/><path d="M${w} 0L${w} ${h}L0 ${h}Z" fill="${b}"/><path d="M0 ${h}L${w} 0" stroke="${c}" stroke-width="${h * .12}"/>`; break;
    case 'border': s = `<rect width="${w}" height="${h}" fill="${b}"/><rect x="${w * .08}" y="${h * .12}" width="${w * .84}" height="${h * .76}" fill="${a}"/><rect x="${w * .12}" y="${h * .18}" width="${w * .76}" height="${h * .64}" fill="none" stroke="${c}" stroke-width="${h * .02}"/>`; break;
    case 'circle': s = `<rect width="${w}" height="${h}" fill="${a}"/><circle cx="${w / 2}" cy="${h / 2}" r="${h * .32}" fill="${b}"/><circle cx="${w / 2}" cy="${h / 2}" r="${h * .32}" fill="none" stroke="${c}" stroke-width="${h * .03}"/>`; break;
    default: s = `<rect width="${w}" height="${h}" fill="${a}"/>`;
  }
  if (flag.emblem) {
    const pos = flag.pattern === 'canton' ? [w * .225, h * 2 / 7] : flag.pattern === 'nordic' ? [w * .15, h * .25] : [w / 2, h / 2];
    const size = flag.pattern === 'canton' || flag.pattern === 'nordic' ? h * .3 : h * .42;
    s += `<text x="${pos[0]}" y="${pos[1]}" font-size="${size}" text-anchor="middle" dominant-baseline="central" fill="${flag.emblemColor || '#e8be62'}" style="font-family:'Segoe UI Symbol','Segoe UI Emoji','Noto Color Emoji',sans-serif">${flag.emblem}</text>`;
  }
  // léger relief tissu
  s += `<defs><linearGradient id="sh" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity=".10"/><stop offset=".5" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".12"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#sh)"/>`;
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">${s}</svg>`;
}
