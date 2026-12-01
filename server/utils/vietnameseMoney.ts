const DIGITS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];
const SCALES = ['', 'nghìn', 'triệu', 'tỷ', 'nghìn tỷ', 'triệu tỷ'];

function readThreeDigits(num: number, fullHundred: boolean): string {
  const hundred = Math.floor(num / 100);
  const ten = Math.floor((num % 100) / 10);
  const unit = num % 10;
  const parts: string[] = [];

  if (hundred > 0 || fullHundred) {
    parts.push(`${DIGITS[hundred]} trăm`);
  }
  if (ten > 1) {
    parts.push(`${DIGITS[ten]} mươi`);
    if (unit === 1) parts.push('mốt');
    else if (unit === 4) parts.push('tư');
    else if (unit === 5) parts.push('lăm');
    else if (unit > 0) parts.push(DIGITS[unit]);
  } else if (ten === 1) {
    parts.push('mười');
    if (unit === 5) parts.push('lăm');
    else if (unit > 0) parts.push(DIGITS[unit]);
  } else if (ten === 0 && unit > 0) {
    if (hundred > 0 || fullHundred) parts.push('lẻ');
    parts.push(DIGITS[unit]);
  }

  return parts.join(' ');
}

export function numberToVietnameseWords(amount: number): string {
  const rounded = Math.round(Math.abs(amount));
  if (!Number.isFinite(rounded) || rounded === 0) return 'Không đồng chẵn.';

  const groups: number[] = [];
  let n = rounded;
  while (n > 0) {
    groups.push(n % 1000);
    n = Math.floor(n / 1000);
  }

  const words: string[] = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i];
    if (g === 0) continue;
    const fullHundred = i < groups.length - 1;
    const text = readThreeDigits(g, fullHundred);
    const scale = SCALES[i] ?? '';
    words.push(scale ? `${text} ${scale}` : text);
  }

  const sentence = words.join(' ').replace(/\s+/g, ' ').trim();
  return `${sentence.charAt(0).toUpperCase()}${sentence.slice(1)} đồng chẵn.`;
}
