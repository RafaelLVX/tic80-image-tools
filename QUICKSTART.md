# Quick Start - 2 Minutes

## Installation

```bash
# Install globally (recommended for first-time users)
npm install -g tic80-image-tools

# Or install in your project
npm install --save-dev tic80-image-tools
```

## Running the Tool

```bash
# If installed globally
tic80-img

# If installed locally in your project
npx tic80-img
```

The interactive CLI will guide you through the rest!

---

## Step 1: Choose Your Operation

```
🎮 Tic-80 Image Tools

? What do you want to do?
  ❯ Export all tiles and sprites to PNG
    Import tiles to cartridge
    Import sprites to cartridge
```

Choose based on what you need:
- **Export:** Pull tiles and sprites OUT of cartridge to PNG (for viewing/editing)
- **Import tiles:** Put edited tiles BACK INTO cartridge from PNG
- **Import sprites:** Put edited sprites BACK INTO cartridge from PNG

## Step 2: Export - Follow the Prompts

The export mode works with both single-bank and multi-bank cartridges:
- Automatically detects all banks (0-7)
- Extracts all palettes for each bank
- Supports both tilesets and sprite sheets

### Prompt: Select your cartridge
```
? Enter path to .lua cartridge (relative to current directory):
  survive.lua
  (or: src/gamename.lua)
```

**Pick the cartridge file** or use a relative path like `src/gamename.lua`

## Step 3: Export Done! 🎉

Your tiles and sprites are exported to a new folder with this structure:

```
gamename_image_export/
├── bank_0/
│   ├── palette_0/ (tiles, sprites, palette.png)
│   └── palette_1/ (if available)
├── bank_1/
│   └── palette_0/
...
└── bank_7/
    └── palette_0/
```

## Step 4: Import - If You Edited the Assets

After editing the PNG files, run the tool again:

```bash
tic80-img        # or: npx tic80-img
```

### Prompts for Import:
1. Choose **"Import tiles to cartridge"** or **"Import sprites to cartridge"**
2. Enter path to edited `full_tileset.png` or `full_spritesheet.png`
3. Enter the path to your target cartridge
4. Select which bank to import into (0-7)
5. Select which palette in that bank (0 or 1)
6. Confirm (backup created automatically)

**That's it!** Tiles/sprites are back in your cartridge with:
- ✓ Correct positions (grid layout preserved)
- ✓ Color matching (auto-quantized to palette)
- ✓ Safe backup (.backup file created)
- ✓ Targeted bank/palette (doesn't affect other content)

## Important Details

- **Sheet layout:** 16 tiles/sprites per row (matches TIC-80 grid)
  - 256-tile/sprite cartridge → full 16×16 grid
  - Less rows also work for export or import
  
- **Tile/Sprite ID:** Position in sheet = asset ID
  - Asset at grid position (0,0) = ID 0 (spr(0, x, y) or tile(0))
  - Asset at grid position (4,2) (fifth column, third row) = ID 36
  
- **Output location:** Folder created next to your .lua file (as `[gamename]_image_export/`)
- **Multi-bank support:** Export extracts all banks, import targets specific bank/palette
- **Import format:** PNG full tileset or spritesheet

## Common Questions

**Q: Where do the files go?**
A: In a `[gamename]_image_export/` folder next to your cartridge.

**Q: Can I use `src/gamename.lua` if my cartridge is in src/?**
A: Yes! Use relative paths from where you run the command.

**Q: What if I messed up and want to run it again?**
A: Just delete the `[gamename]_image_export/` folder and run again. A .backup file is created before any changes.

**Q: Can I edit the PNGs in an image editor?**
A: Yes! The indexed PNG format works in most editors. The tool will automatically match colors back to your palette when you re-import, though sticking to the exact colors from the cartridge's palette ensures best results.

**Q: Can I export from one bank and import to a different bank?**
A: Yes, as long as the bank was created previously in the cartridge, with a properly set color palette. During import, you select which bank and palette to import into. This lets you copy assets between banks. Note: If no palette exists, the import won't work for not being able to match colors.

---

For more info, see [README.md](README.md)
