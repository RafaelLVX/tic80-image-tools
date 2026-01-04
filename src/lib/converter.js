const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

/**
 * Convert hex string to pixel color indices
 * Each character represents one pixel (0-15)
 */
function hexToPixels(hexString) {
  if (hexString.length !== 64) {
    throw new Error(`Tile must be 64 hex chars, got ${hexString.length}`);
  }

  const pixels = [];
  for (let i = 0; i < hexString.length; i++) {
    pixels.push(parseInt(hexString[i], 16));
  }

  return pixels;
}

/**
 * Detect all memory banks with content in a cartridge
 * Scans for TILES, SPRITES, PALETTE sections with optional bank suffix (0-7)
 * Returns sorted array of bank numbers found
 */
function detectMemoryBanks(luaContent) {
  const banks = new Set();
  
  // Find all section markers: TILES, TILES0, TILES7, SPRITES, SPRITES0, etc.
  const sectionPattern = /-- <(TILES|SPRITES|PALETTE)(\d)?>/g;
  let match;
  
  while ((match = sectionPattern.exec(luaContent)) !== null) {
    const bankNum = match[2] ? parseInt(match[2]) : 0;
    banks.add(bankNum);
  }
  
  return Array.from(banks).sort((a, b) => a - b);
}

/**
 * Parse tiles from specific memory bank
 * Returns object with tileId: hexData pairs
 */
function parseTilesBank(luaContent, bankNum = 0) {
  const bankSuffix = bankNum === 0 ? '' : bankNum;
  const sectionName = `TILES${bankSuffix}`;
  const startMarker = `-- <${sectionName}>`;
  const endMarker = `-- </${sectionName}>`;
  
  const startIdx = luaContent.indexOf(startMarker);
  const endIdx = luaContent.indexOf(endMarker);
  
  if (startIdx === -1 || endIdx === -1) {
    return {}; // Bank has no tiles
  }
  
  const tiles = {};
  const section = luaContent.substring(startIdx, endIdx);
  const tilePattern = /^-- (\d{3}):([0-9a-f]+)/gm;
  
  let match;
  while ((match = tilePattern.exec(section)) !== null) {
    const tileId = parseInt(match[1]);
    const hexData = match[2];
    tiles[tileId] = hexData;
  }
  
  return tiles;
}

/**
 * Parse sprites from specific memory bank
 * Sprites stored as IDs 0-255 (represent 256-511 in game code)
 * Returns object with spriteId: hexData pairs
 */
function parseSpritesBank(luaContent, bankNum = 0) {
  const bankSuffix = bankNum === 0 ? '' : bankNum;
  const sectionName = `SPRITES${bankSuffix}`;
  const startMarker = `-- <${sectionName}>`;
  const endMarker = `-- </${sectionName}>`;
  
  const startIdx = luaContent.indexOf(startMarker);
  const endIdx = luaContent.indexOf(endMarker);
  
  if (startIdx === -1 || endIdx === -1) {
    return {}; // Bank has no sprites
  }
  
  const sprites = {};
  const section = luaContent.substring(startIdx, endIdx);
  const spritePattern = /^-- (\d{3}):([0-9a-f]+)/gm;
  
  let match;
  while ((match = spritePattern.exec(section)) !== null) {
    const spriteId = parseInt(match[1]);
    const hexData = match[2];
    sprites[spriteId] = hexData;
  }
  
  return sprites;
}

/**
 * Parse palette from specific memory bank
 * Each bank has 2 palettes indexed 0 and 1
 * Returns object with paletteNum: colorArray pairs
 */
function parsePalettesBank(luaContent, bankNum = 0) {
  const bankSuffix = bankNum === 0 ? '' : bankNum;
  const sectionName = `PALETTE${bankSuffix}`;
  const startMarker = `-- <${sectionName}>`;
  const endMarker = `-- </${sectionName}>`;
  
  const startIdx = luaContent.indexOf(startMarker);
  const endIdx = luaContent.indexOf(endMarker);
  
  if (startIdx === -1 || endIdx === -1) {
    return {}; // Bank has no palette
  }
  
  const palettes = {};
  const section = luaContent.substring(startIdx, endIdx);
  const palettePattern = /^-- (\d{3}):([0-9a-f]+)/gm;
  
  let match;
  while ((match = palettePattern.exec(section)) !== null) {
    const paletteIdx = parseInt(match[1]);
    const hexString = match[2];
    
    // Parse hex to colors
    const colors = [];
    for (let i = 0; i < hexString.length; i += 6) {
      if (i + 6 > hexString.length) break;
      const colorHex = hexString.substring(i, i + 6);
      const r = parseInt(colorHex.substring(0, 2), 16);
      const g = parseInt(colorHex.substring(2, 4), 16);
      const b = parseInt(colorHex.substring(4, 6), 16);
      colors.push({ r, g, b });
    }
    
    if (colors.length > 0) {
      palettes[paletteIdx] = colors;
    }
  }
  
  return palettes;
}

/**
 * Create PNG image from pixel data
 * Returns raw RGBA pixel data
 */
function pixelsToImageData(pixels, palette, scale = 1) {
  const size = 8 * scale;
  const data = Buffer.alloc(size * size * 4); // RGBA

  for (let idx = 0; idx < pixels.length; idx++) {
    const colorIdx = pixels[idx];
    const color = palette[colorIdx];

    if (!color) {
      throw new Error(`Color index ${colorIdx} out of palette range`);
    }

    const x = (idx % 8) * scale;
    const y = Math.floor(idx / 8) * scale;

    // Fill scaled pixel (block of pixels)
    for (let dy = 0; dy < scale; dy++) {
      for (let dx = 0; dx < scale; dx++) {
        const pixelX = x + dx;
        const pixelY = y + dy;
        const pixelIdx = (pixelY * size + pixelX) * 4;

        data[pixelIdx] = color.r;      // R
        data[pixelIdx + 1] = color.g;  // G
        data[pixelIdx + 2] = color.b;  // B
        data[pixelIdx + 3] = 255;      // A
      }
    }
  }

  return data;
}

/**
 * Convert pixels to indexed image data (with colors applied from palette)
 * Creates RGB buffer that can be saved as indexed PNG
 */
function pixelsToIndexedImageData(pixels, palette, scale = 1) {
  const size = 8 * scale;
  const data = Buffer.alloc(size * size * 3); // RGB, 3 bytes per pixel

  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const colorIndex = pixels[y * 8 + x];
      const color = palette[colorIndex];

      // Fill scaled pixel (block of pixels)
      for (let dy = 0; dy < scale; dy++) {
        for (let dx = 0; dx < scale; dx++) {
          const pixelX = x * scale + dx;
          const pixelY = y * scale + dy;
          const pixelIdx = (pixelY * size + pixelX) * 3;

          data[pixelIdx] = color.r;
          data[pixelIdx + 1] = color.g;
          data[pixelIdx + 2] = color.b;
        }
      }
    }
  }

  return data;
}

/**
 * Save individual tile as PNG (RGB version)
 */
async function saveTilePNG(tileId, pixels, palette, outputDir, scale = 1) {
  const size = 8 * scale;
  const imageData = pixelsToImageData(pixels, palette, scale);

  const filename = path.join(outputDir, `tile_${String(tileId).padStart(3, '0')}.png`);

  await sharp(imageData, {
    raw: {
      width: size,
      height: size,
      channels: 4
    }
  }).png().toFile(filename);

  return filename;
}

/**
 * Save individual tile as indexed PNG
 */
async function saveTileIndexedPNG(tileId, pixels, palette, outputDir, scale = 1) {
  const size = 8 * scale;
  const rgbData = pixelsToIndexedImageData(pixels, palette, scale);

  const filename = path.join(outputDir, `tile_${String(tileId).padStart(3, '0')}.png`);

  // Create RGB image and save as indexed PNG
  await sharp(rgbData, {
    raw: {
      width: size,
      height: size,
      channels: 3
    }
  })
  .png({
    palette: true,
    colors: 16,
    effort: 10
  })
  .toFile(filename);

  return filename;
}

/**
 * Save individual sprite as RGB PNG
 * Sprites use same 8x8 format as tiles
 */
async function saveSpritePNG(spriteId, pixels, palette, outputDir, scale = 1) {
  const size = 8 * scale;
  const imageData = pixelsToImageData(pixels, palette, scale);

  const filename = path.join(outputDir, `sprite_${String(spriteId).padStart(3, '0')}.png`);

  await sharp(imageData, {
    raw: {
      width: size,
      height: size,
      channels: 4
    }
  }).png().toFile(filename);

  return filename;
}

/**
 * Save individual sprite as indexed PNG
 */
async function saveSpriteIndexedPNG(spriteId, pixels, palette, outputDir, scale = 1) {
  const size = 8 * scale;
  const rgbData = pixelsToIndexedImageData(pixels, palette, scale);

  const filename = path.join(outputDir, `sprite_${String(spriteId).padStart(3, '0')}.png`);

  // Create RGB image and save as indexed PNG
  await sharp(rgbData, {
    raw: {
      width: size,
      height: size,
      channels: 3
    }
  })
  .png({
    palette: true,
    colors: 16,
    effort: 10
  })
  .toFile(filename);

  return filename;
}

/**
 * Create combined tileset sheet PNG (RGB version)
 * Default: 16 tiles per row (TIC-80 grid layout)
 * Tiles placed at grid position = tile ID (not sequential)
 */
async function createTilesetSheet(tiles, palette, outputFile, tilesPerRow = 16, scale = 1) {
  const tileSize = 8 * scale;
  const sortedIds = Object.keys(tiles).map(Number).sort((a, b) => a - b);
  
  // Find max tile ID to determine sheet dimensions
  const maxTileId = Math.max(...sortedIds);
  const numRows = Math.ceil((maxTileId + 1) / tilesPerRow);

  const sheetWidth = tilesPerRow * tileSize;
  const sheetHeight = numRows * tileSize;

  // Create blank sheet with opaque background using palette color 0
  const sheetData = Buffer.alloc(sheetWidth * sheetHeight * 4);
  const bgColor = palette[0]; // Use palette color 0 as background
  for (let i = 0; i < sheetData.length; i += 4) {
    sheetData[i] = bgColor.r;
    sheetData[i + 1] = bgColor.g;
    sheetData[i + 2] = bgColor.b;
    sheetData[i + 3] = 255; // Fully opaque
  }

  // Compose tiles - place each tile at its grid position
  for (const tileId of sortedIds) {
    const hexData = tiles[tileId];
    const pixels = hexToPixels(hexData);

    // Calculate grid position based on tileId, not array index
    const row = Math.floor(tileId / tilesPerRow);
    const col = tileId % tilesPerRow;
    const sheetX = col * tileSize;
    const sheetY = row * tileSize;

    // Get tile image data
    const tileData = pixelsToImageData(pixels, palette, scale);

    // Compose onto sheet
    for (let dy = 0; dy < tileSize; dy++) {
      for (let dx = 0; dx < tileSize; dx++) {
        const sheetPixelIdx = ((sheetY + dy) * sheetWidth + (sheetX + dx)) * 4;
        const tilePixelIdx = (dy * tileSize + dx) * 4;

        sheetData[sheetPixelIdx] = tileData[tilePixelIdx];
        sheetData[sheetPixelIdx + 1] = tileData[tilePixelIdx + 1];
        sheetData[sheetPixelIdx + 2] = tileData[tilePixelIdx + 2];
        sheetData[sheetPixelIdx + 3] = tileData[tilePixelIdx + 3];
      }
    }
  }

  // Save sheet
  await sharp(sheetData, {
    raw: {
      width: sheetWidth,
      height: sheetHeight,
      channels: 4
    }
  }).png().toFile(outputFile);

  return outputFile;
}

/**
 * Create combined tileset sheet PNG (indexed version)
 * Default: 16 tiles per row (TIC-80 grid layout)
 * Tiles placed at grid position = tile ID (not sequential)
 */
async function createTilesetSheetIndexed(tiles, palette, outputFile, tilesPerRow = 16, scale = 1) {
  const tileSize = 8 * scale;
  const sortedIds = Object.keys(tiles).map(Number).sort((a, b) => a - b);
  
  // Find max tile ID to determine sheet dimensions
  const maxTileId = Math.max(...sortedIds);
  const numRows = Math.ceil((maxTileId + 1) / tilesPerRow);

  const sheetWidth = tilesPerRow * tileSize;
  const sheetHeight = numRows * tileSize;

  // Create blank sheet (RGB)
  const sheetData = Buffer.alloc(sheetWidth * sheetHeight * 3, 0);

  // Compose tiles - place each tile at its grid position
  for (const tileId of sortedIds) {
    const hexData = tiles[tileId];
    const pixels = hexToPixels(hexData);

    // Calculate grid position based on tileId, not array index
    const row = Math.floor(tileId / tilesPerRow);
    const col = tileId % tilesPerRow;
    const sheetX = col * tileSize;
    const sheetY = row * tileSize;

    // Get RGB tile data
    const tileData = pixelsToIndexedImageData(pixels, palette, scale);

    // Compose onto sheet
    for (let dy = 0; dy < tileSize; dy++) {
      for (let dx = 0; dx < tileSize; dx++) {
        const sheetPixelIdx = ((sheetY + dy) * sheetWidth + (sheetX + dx)) * 3;
        const tilePixelIdx = (dy * tileSize + dx) * 3;

        sheetData[sheetPixelIdx] = tileData[tilePixelIdx];
        sheetData[sheetPixelIdx + 1] = tileData[tilePixelIdx + 1];
        sheetData[sheetPixelIdx + 2] = tileData[tilePixelIdx + 2];
      }
    }
  }

  // Save sheet with palette optimization
  await sharp(sheetData, {
    raw: {
      width: sheetWidth,
      height: sheetHeight,
      channels: 3
    }
  })
  .png({
    palette: true,
    colors: 16,
    effort: 10
  })
  .toFile(outputFile);

  return outputFile;
}

/**
 * Create palette reference image (2 rows × 8 columns of 64×64 squares)
 */
async function createPaletteImage(palette, outputFile) {
  const squareSize = 64;
  const cols = 8;
  const rows = 2;
  const width = cols * squareSize;
  const height = rows * squareSize;

  // Create RGB buffer for palette grid
  const data = Buffer.alloc(width * height * 3);

  for (let colorIdx = 0; colorIdx < 16; colorIdx++) {
    const color = palette[colorIdx];
    const row = Math.floor(colorIdx / cols);
    const col = colorIdx % cols;
    const startX = col * squareSize;
    const startY = row * squareSize;

    // Fill the square with this color
    for (let y = 0; y < squareSize; y++) {
      for (let x = 0; x < squareSize; x++) {
        const pixelIdx = ((startY + y) * width + (startX + x)) * 3;
        data[pixelIdx] = color.r;
        data[pixelIdx + 1] = color.g;
        data[pixelIdx + 2] = color.b;
      }
    }
  }

  // Save as PNG
  await sharp(data, {
    raw: {
      width: width,
      height: height,
      channels: 3
    }
  })
  .png()
  .toFile(outputFile);

  return outputFile;
}

/**
 * Create combined spriteset sheet PNG (RGB version)
 * Similar to tileset sheet but for sprites
 * Sprites displayed in grid format with configurable layout
 */
async function createSpritesetSheet(sprites, palette, outputFile, spritesPerRow = 16, scale = 1) {
  const spriteSize = 8 * scale;
  const sortedIds = Object.keys(sprites).map(Number).sort((a, b) => a - b);
  
  if (sortedIds.length === 0) {
    throw new Error('No sprites to create sheet from');
  }
  
  // Find max sprite ID to determine sheet dimensions
  const maxSpriteId = Math.max(...sortedIds);
  const numRows = Math.ceil((maxSpriteId + 1) / spritesPerRow);

  const sheetWidth = spritesPerRow * spriteSize;
  const sheetHeight = numRows * spriteSize;

  // Create blank sheet with opaque background using palette color 0
  const sheetData = Buffer.alloc(sheetWidth * sheetHeight * 4);
  const bgColor = palette[0]; // Use palette color 0 as background
  for (let i = 0; i < sheetData.length; i += 4) {
    sheetData[i] = bgColor.r;
    sheetData[i + 1] = bgColor.g;
    sheetData[i + 2] = bgColor.b;
    sheetData[i + 3] = 255; // Fully opaque
  }

  // Compose sprites - place each sprite at its grid position
  for (const spriteId of sortedIds) {
    const hexData = sprites[spriteId];
    const pixels = hexToPixels(hexData);

    // Calculate grid position based on spriteId
    const row = Math.floor(spriteId / spritesPerRow);
    const col = spriteId % spritesPerRow;
    const sheetX = col * spriteSize;
    const sheetY = row * spriteSize;

    // Get sprite image data
    const spriteData = pixelsToImageData(pixels, palette, scale);

    // Compose onto sheet
    for (let dy = 0; dy < spriteSize; dy++) {
      for (let dx = 0; dx < spriteSize; dx++) {
        const sheetPixelIdx = ((sheetY + dy) * sheetWidth + (sheetX + dx)) * 4;
        const spritePixelIdx = (dy * spriteSize + dx) * 4;

        sheetData[sheetPixelIdx] = spriteData[spritePixelIdx];
        sheetData[sheetPixelIdx + 1] = spriteData[spritePixelIdx + 1];
        sheetData[sheetPixelIdx + 2] = spriteData[spritePixelIdx + 2];
        sheetData[sheetPixelIdx + 3] = spriteData[spritePixelIdx + 3];
      }
    }
  }

  // Save sheet
  await sharp(sheetData, {
    raw: {
      width: sheetWidth,
      height: sheetHeight,
      channels: 4
    }
  }).png().toFile(outputFile);

  return outputFile;
}

/**
 * Create combined spriteset sheet PNG (indexed version)
 * Similar to tileset sheet but for sprites
 */
async function createSpritesetSheetIndexed(sprites, palette, outputFile, spritesPerRow = 16, scale = 1) {
  const spriteSize = 8 * scale;
  const sortedIds = Object.keys(sprites).map(Number).sort((a, b) => a - b);
  
  if (sortedIds.length === 0) {
    throw new Error('No sprites to create sheet from');
  }
  
  // Find max sprite ID to determine sheet dimensions
  const maxSpriteId = Math.max(...sortedIds);
  const numRows = Math.ceil((maxSpriteId + 1) / spritesPerRow);

  const sheetWidth = spritesPerRow * spriteSize;
  const sheetHeight = numRows * spriteSize;

  // Create blank sheet (RGB)
  const sheetData = Buffer.alloc(sheetWidth * sheetHeight * 3, 0);

  // Compose sprites - place each sprite at its grid position
  for (const spriteId of sortedIds) {
    const hexData = sprites[spriteId];
    const pixels = hexToPixels(hexData);

    // Calculate grid position based on spriteId
    const row = Math.floor(spriteId / spritesPerRow);
    const col = spriteId % spritesPerRow;
    const sheetX = col * spriteSize;
    const sheetY = row * spriteSize;

    // Get RGB sprite data
    const spriteData = pixelsToIndexedImageData(pixels, palette, scale);

    // Compose onto sheet
    for (let dy = 0; dy < spriteSize; dy++) {
      for (let dx = 0; dx < spriteSize; dx++) {
        const sheetPixelIdx = ((sheetY + dy) * sheetWidth + (sheetX + dx)) * 3;
        const spritePixelIdx = (dy * spriteSize + dx) * 3;

        sheetData[sheetPixelIdx] = spriteData[spritePixelIdx];
        sheetData[sheetPixelIdx + 1] = spriteData[spritePixelIdx + 1];
        sheetData[sheetPixelIdx + 2] = spriteData[spritePixelIdx + 2];
      }
    }
  }

  // Save sheet with palette optimization
  await sharp(sheetData, {
    raw: {
      width: sheetWidth,
      height: sheetHeight,
      channels: 3
    }
  })
  .png({
    palette: true,
    colors: 16,
    effort: 10
  })
  .toFile(outputFile);

  return outputFile;
}

/**
 * Main conversion function
 */
async function convertCartridgeMultiBank(luaFilePath, options = {}) {
  const {
    outputDir = null,
    scale = 1,
    format = 'indexed',
    includeSheet = true,
    verbose = true
  } = options;

  // Read cartridge
  if (!fs.existsSync(luaFilePath)) {
    throw new Error(`File not found: ${luaFilePath}`);
  }

  const luaContent = fs.readFileSync(luaFilePath, 'utf-8');

  // Detect all banks
  if (verbose) console.log('🔍 Detecting memory banks...');
  const banks = detectMemoryBanks(luaContent);
  if (verbose) console.log(`   Found banks: [${banks.join(', ')}]`);

  // Determine output directory
  const cartridgeName = path.basename(luaFilePath, '.lua');
  const baseOutputDir = outputDir || path.dirname(luaFilePath);
  const finalOutputDir = path.join(baseOutputDir, `${cartridgeName}_image_export`);

  // Create output directory
  if (!fs.existsSync(finalOutputDir)) {
    fs.mkdirSync(finalOutputDir, { recursive: true });
  }

  if (verbose) console.log(`\n📁 Output: ${finalOutputDir}\n`);

  const allResults = {};

  // Process each bank
  for (const bankNum of banks) {
    if (verbose) console.log(`📦 Processing Bank ${bankNum}...`);

    // Create bank subdirectory
    const bankDir = path.join(finalOutputDir, `bank_${bankNum}`);
    if (!fs.existsSync(bankDir)) {
      fs.mkdirSync(bankDir, { recursive: true });
    }

    // Parse bank data
    const tiles = parseTilesBank(luaContent, bankNum);
    const sprites = parseSpritesBank(luaContent, bankNum);
    const palettes = parsePalettesBank(luaContent, bankNum);

    if (verbose) {
      console.log(`   Found ${Object.keys(tiles).length} tiles`);
      console.log(`   Found ${Object.keys(sprites).length} sprites`);
      console.log(`   Found ${Object.keys(palettes).length} palette(s)`);
    }

    if (Object.keys(palettes).length === 0) {
      if (verbose) console.log(`   ⚠️  No palettes found for bank ${bankNum}`);
      continue;
    }

    const bankResults = {};
    const paletteNums = Object.keys(palettes).map(Number).sort((a, b) => a - b);

    // Process each palette
    for (const paletteNum of paletteNums) {
      const palette = palettes[paletteNum];
      const formatStr = format === 'indexed' ? 'indexed PNG' : `RGB PNG (${scale}x scale)`;
      
      if (verbose) {
        console.log(`   Palette ${paletteNum}: Converting (${formatStr})...`);
      }

      // Always create palette subdirectory for consistent structure
      const paletteDir = path.join(bankDir, `palette_${paletteNum}`);
      if (!fs.existsSync(paletteDir)) {
        fs.mkdirSync(paletteDir, { recursive: true });
      }

      const paletteResults = { tiles: [], sprites: [] };
      const sortedTileIds = Object.keys(tiles).map(Number).sort((a, b) => a - b);

      const saveTileFn = format === 'indexed' ? saveTileIndexedPNG : saveTilePNG;

      // Convert tiles
      for (const tileId of sortedTileIds) {
        const hexData = tiles[tileId];
        const pixels = hexToPixels(hexData);
        
        try {
          await saveTileFn(tileId, pixels, palette, paletteDir, scale);
          if (verbose) process.stdout.write('.');
          paletteResults.tiles.push({ tileId, success: true });
        } catch (err) {
          console.error(`\n   ❌ Tile ${tileId}: ${err.message}`);
          paletteResults.tiles.push({ tileId, success: false, error: err.message });
        }
      }

      if (verbose && sortedTileIds.length > 0) console.log('');

      // Convert sprites
      if (Object.keys(sprites).length > 0) {
        if (verbose) console.log(`   Palette ${paletteNum}: Converting sprites (${formatStr})...`);

        const sortedSpriteIds = Object.keys(sprites).map(Number).sort((a, b) => a - b);
        const saveSpriteFn = format === 'indexed' ? saveSpriteIndexedPNG : saveSpritePNG;

        for (const spriteId of sortedSpriteIds) {
          const hexData = sprites[spriteId];
          const pixels = hexToPixels(hexData);
          
          try {
            await saveSpriteFn(spriteId, pixels, palette, paletteDir, scale);
            if (verbose) process.stdout.write('.');
            paletteResults.sprites.push({ spriteId, success: true });
          } catch (err) {
            console.error(`\n   ❌ Sprite ${spriteId}: ${err.message}`);
            paletteResults.sprites.push({ spriteId, success: false, error: err.message });
          }
        }

        if (verbose) console.log('');
      }

      // Create tileset sheet if requested
      if (includeSheet && sortedTileIds.length > 0) {
        if (verbose) console.log(`   Palette ${paletteNum}: Creating tileset sheet...`);
        const sheetPath = path.join(paletteDir, 'full_tileset.png');
        const sheetFn = format === 'indexed' ? createTilesetSheetIndexed : createTilesetSheet;
        await sheetFn(tiles, palette, sheetPath, 16, scale);
        if (verbose) console.log('   ✓ full_tileset.png');
      }

      // Create spriteset sheet if requested
      if (includeSheet && Object.keys(sprites).length > 0) {
        if (verbose) console.log(`   Palette ${paletteNum}: Creating spriteset sheet...`);
        const spriteSheetPath = path.join(paletteDir, 'full_spritesheet.png');
        const spriteSheetFn = format === 'indexed' ? createSpritesetSheetIndexed : createSpritesetSheet;
        await spriteSheetFn(sprites, palette, spriteSheetPath, 16, scale);
        if (verbose) console.log('   ✓ full_spritesheet.png');
      }

      // Create palette reference image
      if (verbose) console.log(`   Palette ${paletteNum}: Creating palette reference...`);
      const palettePath = path.join(paletteDir, 'palette.png');
      await createPaletteImage(palette, palettePath);
      if (verbose) console.log('   ✓ palette.png');

      bankResults[paletteNum] = {
        success: true,
        paletteDir,
        tilesCount: sortedTileIds.length,
        spritesCount: Object.keys(sprites).length,
        paletteSize: palette.length,
        results: paletteResults
      };
    }

    allResults[bankNum] = {
      success: true,
      bankDir,
      paletteCount: paletteNums.length,
      results: bankResults
    };

    if (verbose) console.log();
  }

  return {
    success: true,
    outputDir: finalOutputDir,
    cartridgeName,
    banks,
    format,
    scale,
    results: allResults
  };
}

/**
 * Calculate color distance between two RGB colors
 * Uses Euclidean distance in RGB color space
 */
function colorDistance(c1, c2) {
  const dr = c1.r - c2.r;
  const dg = c1.g - c2.g;
  const db = c1.b - c2.b;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

/**
 * Find the closest palette color index for a given RGB color
 */
function findClosestPaletteColor(rgb, palette) {
  let minDistance = Infinity;
  let closestIndex = 0;

  for (let i = 0; i < palette.length; i++) {
    const distance = colorDistance(rgb, palette[i]);
    if (distance < minDistance) {
      minDistance = distance;
      closestIndex = i;
    }
  }

  return closestIndex;
}

/**
 * Convert pixels array to hex string for TIC-80 format
 * pixels: array of 64 color indices (0-15)
 */
function pixelsToHex(pixels) {
  if (pixels.length !== 64) {
    throw new Error(`Expected 64 pixels, got ${pixels.length}`);
  }
  return pixels.map(p => p.toString(16)).join('');
}

/**
 * Extract tiles from a sheet image
 * Returns object with tileId: pixels arrays
 * 
 * TIC-80 tile layout: 16 tiles per row
 * Row 0: tiles 0-15, Row 1: tiles 16-31, etc.
 * 
 * Sheet dimensions determine tile grid:
 * 16-wide sheet (default) → tiles 0-15, 16-31, 32-47, etc.
 * 8-wide sheet → tiles 0-7, 16-23, 32-39, etc.
 */
async function extractTilesFromSheet(sheetPath, palette, tilesPerRow = 16) {
  const image = sharp(sheetPath);
  const metadata = await image.metadata();
  const { width, height } = metadata;

  // Calculate tile size (assuming square tiles)
  const tileSize = Math.floor(width / tilesPerRow);
  
  // Verify tiles are 8x8 at base scale
  const scale = tileSize / 8;
  if (scale !== Math.floor(scale)) {
    throw new Error(`Sheet tile size (${tileSize}px) is not a valid scale of 8px`);
  }

  const tilesPerColumn = Math.floor(height / tileSize);
  const totalTiles = tilesPerRow * tilesPerColumn;

  // Get raw pixel data
  const { data, info } = await image.raw().toBuffer({ resolveWithObject: true });
  const channels = info.channels; // Will be 3 for RGB, 4 for RGBA

  const tiles = {};

  for (let row = 0; row < tilesPerColumn; row++) {
    for (let col = 0; col < tilesPerRow; col++) {
      // Calculate TIC-80 tile ID based on position in 16-wide grid
      // Assumes sheet starts at tile 0 and follows standard grid layout
      const tileId = (row * 16) + col;
      
      if (tileId > 255) break; // TIC-80 supports up to 256 tiles (0-255)

      const pixels = [];

      // Extract 8x8 tile at base resolution by sampling scaled image
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
          // Sample the center of each scaled tile pixel
          const srcX = col * tileSize + Math.floor(x * scale + scale / 2);
          const srcY = row * tileSize + Math.floor(y * scale + scale / 2);
          const pixelIndex = (srcY * width + srcX) * channels;

          const rgb = {
            r: data[pixelIndex],
            g: data[pixelIndex + 1],
            b: data[pixelIndex + 2]
          };

          // If image has alpha channel and pixel is fully transparent, use palette color 0
          if (channels === 4 && data[pixelIndex + 3] === 0) {
            pixels.push(0); // Transparent = color index 0
          } else {
            // Find closest palette color
            const colorIndex = findClosestPaletteColor(rgb, palette);
            pixels.push(colorIndex);
          }
        }
      }

      tiles[tileId] = pixels;
    }
  }

  return tiles;
}

/**
 * Import assets (tiles or sprites) sheet for a specific bank and palette
 * Internal function that handles both tiles and sprites
 * Handles color quantization using the specified palette
 * Updates the appropriate section (TILES/SPRITES or TILES<N>/SPRITES<N>) based on bank
 */
async function importAssetsMultiBank(sheetPath, cartridgePath, assetType, bankNum, paletteNum, options = {}) {
  const { verbose = true, assetsPerRow = 16 } = options;
  
  // Determine asset-specific strings
  const assetLabel = assetType === 'tiles' ? 'tiles' : 'sprites';
  const assetLabelCaps = assetType === 'tiles' ? 'Tiles' : 'Sprites';
  const sectionPrefix = assetType === 'tiles' ? 'TILES' : 'SPRITES';
  const returnKey = assetType === 'tiles' ? 'tilesCount' : 'spritesCount';

  // Validate inputs
  if (!fs.existsSync(sheetPath)) {
    throw new Error(`Sheet file not found: ${sheetPath}`);
  }
  if (!fs.existsSync(cartridgePath)) {
    throw new Error(`Cartridge file not found: ${cartridgePath}`);
  }

  if (verbose) console.log(`📥 Importing ${assetLabel} to cartridge...`);
  if (verbose) console.log(`   Sheet: ${path.basename(sheetPath)}`);
  if (verbose) console.log(`   Cartridge: ${path.basename(cartridgePath)}`);
  if (verbose) console.log(`   Bank: ${bankNum}, Palette: ${paletteNum}`);

  // Read cartridge
  const luaContent = fs.readFileSync(cartridgePath, 'utf8');
  
  // Get palette for color quantization
  const palettes = parsePalettesBank(luaContent, bankNum);
  const palette = palettes[paletteNum];

  if (!palette) {
    throw new Error(`Palette ${paletteNum} not found in bank ${bankNum}`);
  }

  if (verbose) console.log(`   Palette: ${palette.length} colors`);

  // Extract assets from sheet
  if (verbose) console.log(`\n🔍 Extracting ${assetLabel} from sheet...`);
  const assets = await extractTilesFromSheet(sheetPath, palette, assetsPerRow);
  const assetCount = Object.keys(assets).length;
  if (verbose) console.log(`   Found ${assetCount} ${assetLabel}`);

  // Convert assets to hex format
  if (verbose) console.log('\n🔄 Converting to TIC-80 format...');
  const hexAssets = {};
  for (const [assetId, pixels] of Object.entries(assets)) {
    hexAssets[assetId] = pixelsToHex(pixels);
  }

  // Determine section name based on bank
  const bankSuffix = bankNum === 0 ? '' : bankNum;
  const sectionName = `${sectionPrefix}${bankSuffix}`;
  const startMarker = `-- <${sectionName}>`;
  const endMarker = `-- </${sectionName}>`;

  const assetStart = luaContent.indexOf(startMarker);
  const assetEnd = luaContent.indexOf(endMarker);

  if (assetStart === -1 || assetEnd === -1) {
    throw new Error(`No ${sectionName} section found in cartridge`);
  }

  // Build new section
  const assetLines = [];
  for (let i = 1; i <= Math.max(...Object.keys(hexAssets).map(Number)); i++) {
    const hexData = hexAssets[i] || '0'.repeat(64);
    const line = `-- ${String(i).padStart(3, '0')}:${hexData}`;
    assetLines.push(line);
  }

  const newSection = `-- <${sectionName}>\n` + assetLines.join('\n') + `\n-- </${sectionName}>`;

  // Replace section in cartridge
  const newContent = 
    luaContent.substring(0, assetStart) +
    newSection +
    luaContent.substring(assetEnd + endMarker.length);

  // Write updated cartridge
  const backupPath = cartridgePath + '.backup';
  fs.copyFileSync(cartridgePath, backupPath);
  fs.writeFileSync(cartridgePath, newContent, 'utf8');

  if (verbose) console.log('\n✅ Import complete!');
  if (verbose) console.log(`   Updated: ${path.basename(cartridgePath)}`);
  if (verbose) console.log(`   Backup: ${path.basename(backupPath)}`);

  const result = {
    success: true,
    bankNum,
    paletteNum,
    cartridgePath,
    backupPath
  };
  result[returnKey] = assetCount;
  
  return result;
}

/**
 * Import tileset sheet for a specific bank and palette
 * Handles color quantization using the specified palette
 * Updates the appropriate TILES or TILES<N> section based on bank
 */
async function importTilesMultiBank(sheetPath, cartridgePath, bankNum, paletteNum, options = {}) {
  return importAssetsMultiBank(sheetPath, cartridgePath, 'tiles', bankNum, paletteNum, options);
}

/**
 * Import spriteset sheet for a specific bank and palette
 * Handles color quantization using the specified palette
 * Updates the appropriate SPRITES or SPRITES<N> section based on bank
 */
async function importSpritesMultiBank(sheetPath, cartridgePath, bankNum, paletteNum, options = {}) {
  return importAssetsMultiBank(sheetPath, cartridgePath, 'sprites', bankNum, paletteNum, options);
}

module.exports = {
  convertCartridgeMultiBank,
  importTilesMultiBank,
  importSpritesMultiBank
};
