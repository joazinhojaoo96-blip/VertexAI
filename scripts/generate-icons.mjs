import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const root = process.cwd();
const source = path.resolve(root, '../assets/vertex-icon.svg');

async function ensure(dir) {
  await fs.mkdir(dir, { recursive: true });
}

async function makeSvgSource() {
  let svg;
  try {
    svg = await fs.readFile(source);
  } catch {
    svg = await fs.readFile(path.resolve(root, 'public/icon.svg'));
  }
  await ensure(path.join(root, 'public'));
  await fs.writeFile(path.join(root, 'public/icon.svg'), svg);
  return svg;
}

async function render(svg, output, size) {
  await ensure(path.dirname(output));
  await sharp(svg, { density: 600 }).resize(size, size, { fit: 'cover' }).png().toFile(output);
}

const svg = await makeSvgSource();

for (const size of [192, 512, 1024]) {
  await render(svg, path.join(root, 'public', `icon-${size}.png`), size);
}
await render(svg, path.resolve(root, '../assets/vertex-icon.png'), 1024);

const iosIconDir = path.join(root, 'ios/App/App/Assets.xcassets/AppIcon.appiconset');
const iosSizes = [
  ['Icon-20.png', 20], ['Icon-20@2x.png', 40], ['Icon-20@3x.png', 60],
  ['Icon-29.png', 29], ['Icon-29@2x.png', 58], ['Icon-29@3x.png', 87],
  ['Icon-40.png', 40], ['Icon-40@2x.png', 80], ['Icon-40@3x.png', 120],
  ['Icon-60@2x.png', 120], ['Icon-60@3x.png', 180],
  ['Icon-76.png', 76], ['Icon-76@2x.png', 152],
  ['Icon-83.5@2x.png', 167], ['Icon-1024.png', 1024],
];
await ensure(iosIconDir);
for (const [name, size] of iosSizes) {
  await render(svg, path.join(iosIconDir, name), size);
}
const contents = {
  images: iosSizes.map(([filename, size]) => ({
    filename,
    size: `${size}x${size}`,
    idiom: size === 1024 ? 'universal' : 'iphone',
    ...(filename.includes('@2x') ? { scale: '2x' } : filename.includes('@3x') ? { scale: '3x' } : { scale: '1x' }),
    ...(size === 1024 ? { platform: 'ios' } : {}),
  })),
  info: { author: 'xcode', version: 1 },
};
await fs.writeFile(path.join(iosIconDir, 'Contents.json'), JSON.stringify(contents, null, 2));

const androidDensities = [
  ['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192],
];
for (const [density, size] of androidDensities) {
  const dir = path.join(root, 'android/app/src/main/res', `mipmap-${density}`);
  await ensure(dir);
  await render(svg, path.join(dir, 'ic_launcher.png'), size);
  await render(svg, path.join(dir, 'ic_launcher_round.png'), size);
  await render(svg, path.join(dir, 'ic_launcher_foreground.png'), size * 2);
}

console.log('[Vertex] icones gerados.');
