const fs = require('fs');
const path = require('path');

const pngPath = path.resolve(__dirname, '..', 'src', 'tileset_Survive', 'tile_001.png');
const buffer = fs.readFileSync(pngPath);

console.log('PNG Format Analysis:\n');
console.log('File:', path.basename(pngPath));
console.log('Size:', buffer.length, 'bytes\n');

// IHDR chunk: color type is at offset 25 (16 bytes after start of IHDR data at 8)
const colorType = buffer[25];
const colorTypeMap = {
  0: 'Grayscale',
  2: 'RGB (24-bit)',
  3: 'Indexed (8-bit)',
  4: 'Grayscale+Alpha',
  6: 'RGBA (32-bit)'
};

console.log('Color Type:', colorType, '-', colorTypeMap[colorType] || 'Unknown');

// Check for PLTE chunk by looking for PLTE signature
let hasPlte = false;
let paletteSize = 0;
for (let i = 33; i < buffer.length - 4; i++) {
  if (buffer[i] === 80 && buffer[i+1] === 76 && buffer[i+2] === 84 && buffer[i+3] === 69) {
    hasPlte = true;
    const chunkSize = buffer.readUInt32BE(i - 4);
    paletteSize = chunkSize;
    console.log('Palette Chunk: Yes (' + chunkSize + ' bytes)');
    break;
  }
}
if (!hasPlte) {
  console.log('Palette Chunk: No');
}

console.log('\nResult:');
if (colorType === 3 && hasPlte) {
  console.log('✓ PNG is properly indexed color (8-bit)');
  console.log('  Palette colors:', paletteSize / 3);
} else if (colorType === 3) {
  console.log('⚠ PNG claims indexed but no PLTE chunk');
} else {
  console.log('✗ PNG is', colorTypeMap[colorType], '- NOT indexed');
  console.log('\nPossible cause: Sharp palette option may not be working as expected');
}
