import sharp from 'sharp';
import { writeFileSync } from 'node:fs';

const bars = '<g fill="#D4FF25"><path d="M110 352 190 160h46l-80 192zM196 352l80-192h46l-80 192zM282 352l80-192h46l-80 192z"/></g>';
const svg = (radius) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="${radius}" fill="#090A0B"/>${bars}</svg>`;
writeFileSync('public/icons/icon.svg', svg(110));
for (const [name, size, radius] of [['icon-192', 192, 110], ['icon-512', 512, 110], ['icon-maskable', 512, 0], ['apple-touch-icon', 180, 0]]) {
  await sharp(Buffer.from(svg(radius))).resize(size, size).png().toFile(`public/icons/${name}.png`);
}
