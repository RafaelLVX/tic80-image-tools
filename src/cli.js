#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const inquirer = require('inquirer');
const chalk = require('chalk');
const { convertCartridgeMultiBank, importTilesMultiBank, importSpritesMultiBank } = require('./lib/converter');

async function findLuaFiles(directory) {
  try {
    const files = fs.readdirSync(directory);
    return files.filter(f => f.endsWith('.lua'));
  } catch (err) {
    return [];
  }
}

async function main() {
  console.log(chalk.cyan.bold('\n🎮 Tic-80 Image Tools\n'));

  try {
    // Step 1: Choose operation
    const { operation } = await inquirer.prompt([
      {
        type: 'list',
        name: 'operation',
        message: 'What do you want to do?',
        choices: [
          { name: 'Export all tiles and sprites to PNG', value: 'export' },
          { name: 'Import tiles to cartridge', value: 'import-tiles' },
          { name: 'Import sprites to cartridge', value: 'import-sprites' }
        ]
      }
    ]);

    if (operation === 'export') {
      await runExportMultiBank();
    } else if (operation === 'import-tiles') {
      await runImportTilesMultiBank();
    } else if (operation === 'import-sprites') {
      await runImportSpritesMultiBank();
    }

  } catch (error) {
    if (error.isTtyError) {
      console.error(chalk.red('\n❌ Interactive prompts not supported in this environment'));
    } else {
      console.error(chalk.red(`\n❌ Error: ${error.message}`));
    }
    process.exit(1);
  }
}

async function runExportMultiBank() {
  try {
    // Step 1: Get cartridge file
    const currentDir = process.cwd();
    const luaFiles = await findLuaFiles(currentDir);

    let cartridgePath;

    if (luaFiles.length > 0) {
      // If .lua files found in current directory, offer them
      const answers = await inquirer.prompt([
        {
          type: 'list',
          name: 'source',
          message: 'Select cartridge source:',
          choices: [
            new inquirer.Separator('Found .lua files:'),
            ...luaFiles.map(f => ({
              name: f,
              value: path.join(currentDir, f)
            })),
            new inquirer.Separator(),
            {
              name: 'Enter custom path',
              value: 'custom'
            }
          ]
        }
      ]);

      if (answers.source === 'custom') {
        const pathAnswer = await inquirer.prompt([
          {
            type: 'input',
            name: 'path',
            message: 'Enter path to .lua cartridge (relative to current directory):',
            validate: (input) => {
              if (!input) return 'Path cannot be empty';
              if (!input.endsWith('.lua')) return 'File must be a .lua cartridge';
              const resolvedPath = path.resolve(input);
              if (!fs.existsSync(resolvedPath)) {
                return `File not found at: ${resolvedPath}`;
              }
              return true;
            }
          }
        ]);
        cartridgePath = path.resolve(pathAnswer.path);
      } else {
        cartridgePath = answers.source;
      }
    } else {
      // No .lua files found, ask for path
      const pathAnswer = await inquirer.prompt([
        {
          type: 'input',
          name: 'path',
          message: 'Enter path to .lua cartridge (relative to current directory):',
          validate: (input) => {
            if (!input) return 'Path cannot be empty';
            if (!input.endsWith('.lua')) return 'File must be a .lua cartridge';
            const resolvedPath = path.resolve(input);
            if (!fs.existsSync(resolvedPath)) {
              return `File not found at: ${resolvedPath}`;
            }
            return true;
          }
        }
      ]);
      cartridgePath = path.resolve(pathAnswer.path);
    }

    // Step 2: Get format preference
    const formatAnswer = await inquirer.prompt([
      {
        type: 'list',
        name: 'format',
        message: 'Output format:',
        choices: [
          {
            name: '📌 Indexed PNG (uses exact cartridge palette)',
            value: 'indexed'
          },
          {
            name: 'RGB PNG (better to use outside TIC-80)',
            value: 'rgb'
          }
        ],
        default: 'indexed'
      }
    ]);

    // Step 3: Get scale preference
    const scaleAnswer = await inquirer.prompt([
      {
        type: 'list',
        name: 'scale',
        message: 'Output scale:',
        choices: [
          { name: '📌 1x (8×8 px) - Native TIC-80 resolution', value: 1 },
          { name: '2x (16×16 px)', value: 2 },
          { name: '4x (32×32 px)', value: 4 },
          { name: '8x (64×64 px)', value: 8 }
        ],
        default: 0
      }
    ]);

    // Show format-specific info
    if (formatAnswer.format === 'indexed') {
      if (scaleAnswer.scale !== 1) {
        console.log('\n' + chalk.yellow('⚠️  Warning:') + ' TIC-80 requires exact 1x resolution and palette.');
        console.log(chalk.yellow('   Scaled images cannot be safely reintroduced to the cartridge.'));
      }
    } else {
      console.log('\n' + chalk.yellow('ℹ️  Note:'));
      console.log(chalk.yellow('   RGB PNG format cannot be safely reintroduced to TIC-80.'));
      console.log(chalk.yellow('   Image editors will discard palette information when editing.\n'));
    }

    // Info about multi-bank structure
    console.log(chalk.cyan('\nℹ️  Multi-bank export:'));
    console.log(chalk.cyan('   All memory banks (0-7) will be exported to separate directories'));
    console.log(chalk.cyan('   Subdirectories created for multiple palettes per bank'));
    console.log(chalk.cyan('   Structure: tileset_<name>_multibank/bank_<N>/[palette_<P>/]\n'));

    // Convert
    const result = await convertCartridgeMultiBank(cartridgePath, {
      format: formatAnswer.format,
      scale: scaleAnswer.scale,
      includeSheet: true,
      verbose: true
    });

    // Summary
    console.log(chalk.green.bold(`\n✅ Multi-bank export complete!`));
    console.log(chalk.gray(`   Cartridge: ${result.cartridgeName}`));
    console.log(chalk.gray(`   Banks exported: [${result.banks.join(', ')}]`));
    
    // Summary per bank
    for (const bankNum of result.banks) {
      const bankResult = result.results[bankNum];
      if (bankResult) {
        const paletteCount = Object.keys(bankResult.results).length;
        // Get counts from first palette's results
        const firstPalette = bankResult.results[Object.keys(bankResult.results)[0]];
        const tilesCount = firstPalette ? firstPalette.tilesCount : 0;
        const spritesCount = firstPalette ? firstPalette.spritesCount : 0;
        
        let summary = `   Bank ${bankNum}: ${tilesCount} tiles, ${spritesCount} sprites`;
        if (paletteCount > 1) {
          summary += ` (${paletteCount} palettes)`;
        }
        console.log(chalk.gray(summary));
      }
    }
    
    console.log(chalk.gray(`   Output: ${result.outputDir}`));

  } catch (error) {
    throw error;
  }
}

async function runImportTilesMultiBank() {
  try {
    const currentDir = process.cwd();

    // Get sheet path
    const { sheetPath } = await inquirer.prompt([
      {
        type: 'input',
        name: 'sheetPath',
        message: 'Path to full tileset (PNG, max. 256 8x8-pixel tiles)',
        validate: (input) => {
          const resolved = path.resolve(input);
          if (!fs.existsSync(resolved)) {
            return `File not found: ${input}`;
          }
          if (!resolved.endsWith('.png')) {
            return 'File must be a PNG image';
          }
          return true;
        }
      }
    ]);

    // Get cartridge file
    const luaFiles = await findLuaFiles(currentDir);
    let cartridgePath;

    if (luaFiles.length > 0) {
      const answers = await inquirer.prompt([
        {
          type: 'list',
          name: 'source',
          message: 'Select target cartridge:',
          choices: [
            new inquirer.Separator('Found .lua files:'),
            ...luaFiles.map(f => ({
              name: f,
              value: path.join(currentDir, f)
            })),
            new inquirer.Separator(),
            {
              name: 'Enter custom path',
              value: 'custom'
            }
          ]
        }
      ]);

      if (answers.source === 'custom') {
        const pathAnswer = await inquirer.prompt([
          {
            type: 'input',
            name: 'path',
            message: 'Enter cartridge path:',
            validate: (input) => {
              const resolved = path.resolve(input);
              if (!fs.existsSync(resolved)) {
                return `File not found: ${input}`;
              }
              if (!resolved.endsWith('.lua')) {
                return 'File must be a .lua cartridge';
              }
              return true;
            }
          }
        ]);
        cartridgePath = path.resolve(pathAnswer.path);
      } else {
        cartridgePath = answers.source;
      }
    } else {
      const pathAnswer = await inquirer.prompt([
        {
          type: 'input',
          name: 'path',
          message: 'Enter cartridge path (.lua file):',
          validate: (input) => {
            const resolved = path.resolve(input);
            if (!fs.existsSync(resolved)) {
              return `File not found: ${input}`;
            }
            if (!resolved.endsWith('.lua')) {
              return 'File must be a .lua cartridge';
            }
            return true;
          }
        }
      ]);
      cartridgePath = path.resolve(pathAnswer.path);
    }

    // Get bank and palette
    const { bankNum } = await inquirer.prompt([
      {
        type: 'number',
        name: 'bankNum',
        message: 'Bank number (0-7):',
        default: 0,
        validate: (input) => {
          if (input < 0 || input > 7) return 'Bank must be 0-7';
          return true;
        }
      }
    ]);

    const { paletteNum } = await inquirer.prompt([
      {
        type: 'number',
        name: 'paletteNum',
        message: 'Palette number (0 or 1):',
        default: 0,
        validate: (input) => {
          if (input !== 0 && input !== 1) return 'Palette must be 0 or 1';
          return true;
        }
      }
    ]);

    // Confirm operation
    console.log('\n' + chalk.yellow('⚠️  Warning:') + ' This will overwrite the tiles in the cartridge.');
    console.log(chalk.yellow(`   Bank ${bankNum}, Palette ${paletteNum}`));
    console.log(chalk.yellow('   A backup will be created automatically (.backup file).'));
    
    const { confirm } = await inquirer.prompt([
      {
        type: 'confirm',
        name: 'confirm',
        message: 'Proceed with import?',
        default: true
      }
    ]);

    if (!confirm) {
      console.log(chalk.gray('\nImport cancelled.'));
      return;
    }

    // Import
    console.log('');
    const result = await importTilesMultiBank(path.resolve(sheetPath), cartridgePath, bankNum, paletteNum, {
      verbose: true
    });

    // Summary
    console.log(chalk.green.bold(`\n✨ Success!`));
    console.log(chalk.gray(`   Tiles imported: ${result.tilesCount}`));
    console.log(chalk.gray(`   Bank: ${result.bankNum}, Palette: ${result.paletteNum}`));
    console.log(chalk.gray(`   Updated: ${path.basename(result.cartridgePath)}`));
    console.log(chalk.gray(`   Backup: ${path.basename(result.backupPath)}`));

  } catch (error) {
    throw error;
  }
}

async function runImportSpritesMultiBank() {
  try {
    const currentDir = process.cwd();

    // Get sheet path
    const { sheetPath } = await inquirer.prompt([
      {
        type: 'input',
        name: 'sheetPath',
        message: 'Path to full spritesheet (PNG, max. 256 8x8-pixel tiles)',
        validate: (input) => {
          const resolved = path.resolve(input);
          if (!fs.existsSync(resolved)) {
            return `File not found: ${input}`;
          }
          if (!resolved.endsWith('.png')) {
            return 'File must be a PNG image';
          }
          return true;
        }
      }
    ]);

    // Get cartridge file
    const luaFiles = await findLuaFiles(currentDir);
    let cartridgePath;

    if (luaFiles.length > 0) {
      const answers = await inquirer.prompt([
        {
          type: 'list',
          name: 'source',
          message: 'Select target cartridge:',
          choices: [
            new inquirer.Separator('Found .lua files:'),
            ...luaFiles.map(f => ({
              name: f,
              value: path.join(currentDir, f)
            })),
            new inquirer.Separator(),
            {
              name: 'Enter custom path',
              value: 'custom'
            }
          ]
        }
      ]);

      if (answers.source === 'custom') {
        const pathAnswer = await inquirer.prompt([
          {
            type: 'input',
            name: 'path',
            message: 'Enter cartridge path:',
            validate: (input) => {
              const resolved = path.resolve(input);
              if (!fs.existsSync(resolved)) {
                return `File not found: ${input}`;
              }
              if (!resolved.endsWith('.lua')) {
                return 'File must be a .lua cartridge';
              }
              return true;
            }
          }
        ]);
        cartridgePath = path.resolve(pathAnswer.path);
      } else {
        cartridgePath = answers.source;
      }
    } else {
      const pathAnswer = await inquirer.prompt([
        {
          type: 'input',
          name: 'path',
          message: 'Enter cartridge path (.lua file):',
          validate: (input) => {
            const resolved = path.resolve(input);
            if (!fs.existsSync(resolved)) {
              return `File not found: ${input}`;
            }
            if (!resolved.endsWith('.lua')) {
              return 'File must be a .lua cartridge';
            }
            return true;
          }
        }
      ]);
      cartridgePath = path.resolve(pathAnswer.path);
    }

    // Get bank and palette
    const { bankNum } = await inquirer.prompt([
      {
        type: 'number',
        name: 'bankNum',
        message: 'Bank number (0-7):',
        default: 0,
        validate: (input) => {
          if (input < 0 || input > 7) return 'Bank must be 0-7';
          return true;
        }
      }
    ]);

    const { paletteNum } = await inquirer.prompt([
      {
        type: 'number',
        name: 'paletteNum',
        message: 'Palette number (0 or 1):',
        default: 0,
        validate: (input) => {
          if (input !== 0 && input !== 1) return 'Palette must be 0 or 1';
          return true;
        }
      }
    ]);

    // Confirm operation
    console.log('\n' + chalk.yellow('⚠️  Warning:') + ' This will overwrite the sprites in the cartridge.');
    console.log(chalk.yellow(`   Bank ${bankNum}, Palette ${paletteNum}`));
    console.log(chalk.yellow('   A backup will be created automatically (.backup file).'));
    
    const { confirm } = await inquirer.prompt([
      {
        type: 'confirm',
        name: 'confirm',
        message: 'Proceed with import?',
        default: true
      }
    ]);

    if (!confirm) {
      console.log(chalk.gray('\nImport cancelled.'));
      return;
    }

    // Import
    console.log('');
    const result = await importSpritesMultiBank(path.resolve(sheetPath), cartridgePath, bankNum, paletteNum, {
      verbose: true
    });

    // Summary
    console.log(chalk.green.bold(`\n✨ Success!`));
    console.log(chalk.gray(`   Sprites imported: ${result.spritesCount}`));
    console.log(chalk.gray(`   Bank: ${result.bankNum}, Palette: ${result.paletteNum}`));
    console.log(chalk.gray(`   Updated: ${path.basename(result.cartridgePath)}`));
    console.log(chalk.gray(`   Backup: ${path.basename(result.backupPath)}`));

  } catch (error) {
    throw error;
  }
}

main();
