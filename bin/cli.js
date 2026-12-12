#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Command } from 'commander';
import ora from 'ora';
import pc from 'picocolors';
import { runBroll } from '../src/index.js';
import { detectProjectSetup, initDemoConfig } from '../src/init.js';
import { recordInteractiveDemo } from '../src/codegen.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../package.json'), 'utf8')
);

const program = new Command();

program
  .name('broll')
  .description(pkg.description)
  .version(pkg.version);

program
  .command('init')
  .description('Scaffold a starter demo.yaml file in the current directory')
  .option('-f, --file <name>', 'Config filename to create', 'demo.yaml')
  .action(async (options) => {
    try {
      const setup = await detectProjectSetup(process.cwd());
      const createdPath = await initDemoConfig(process.cwd(), options.file);
      const rel = path.relative(process.cwd(), createdPath);
      const displayPath = rel && !rel.startsWith('..') ? rel : createdPath;
      console.log(`${pc.green('✔')} Created ${pc.cyan(displayPath)}`);
      if (setup.summary) {
        console.log(`${pc.dim('Detected')} ${setup.summary}`);
      }
      console.log(`Run ${pc.bold(`npx broll-cli ${options.file}`)} to record your demo.`);
    } catch (err) {
      console.error(`${pc.red('✖')} ${err.message}`);
      process.exitCode = 1;
    }
  });

program
  .command('record')
  .description('Open Chrome, record your clicks/typing interactively, and generate demo.yaml')
  .argument('[target]', 'URL, local HTML file, or directory (auto-detects project if omitted)')
  .option('-o, --out <yamlPath>', 'Output YAML config path', 'demo.yaml')
  .option('--output <mediaPath>', 'Output GIF/MP4 path to put inside the generated YAML', './assets/demo.gif')
  .option('--serve <dir>', 'Serve a static directory locally while recording')
  .option('--server <cmd>', 'Start and stop a dev server command while recording')
  .option('--frame <theme>', 'Studio frame theme for generated YAML (aurora, midnight, sunset, emerald, slate, light, none)', 'aurora')
  .option('--no-zoom', 'Disable auto-zoom in generated YAML')
  .action(async (target, options) => {
    const spinner = ora({
      text: 'Launching interactive recorder...',
      color: 'cyan',
    }).start();

    try {
      const result = await recordInteractiveDemo(target, {
        out: options.out,
        output: options.output,
        serve: options.serve,
        server: options.server,
        frame: options.frame,
        zoom: options.zoom,
        onProgress: (msg) => {
          spinner.text = msg;
        },
      });

      const rel = path.relative(process.cwd(), result.yamlPath);
      const displayYaml = rel && !rel.startsWith('..') ? rel : result.yamlPath;
      spinner.succeed(
        `Generated ${pc.cyan(displayYaml)} ${pc.dim(`(${result.stepCount} steps from ${result.rawEventCount} events)`)}`
      );
      console.log(`Run ${pc.bold(`npx broll-cli ${displayYaml}`)} to render your demo.`);
    } catch (err) {
      spinner.fail(pc.red('Interactive recording failed'));
      console.error(`\n${pc.red(err.message)}`);
      process.exitCode = 1;
    }
  });

program
  .argument('[config]', 'Path to YAML demo configuration file')
  .option('-o, --out <path>', 'Override output file path (.gif or .mp4)')
  .option('-u, --url <url>', 'Override target URL (or local HTML file path)')
  .option('--serve <dir>', 'Serve a static directory locally during recording')
  .option('--server <cmd>', 'Start and stop a dev server command during recording')
  .option('--fps <number>', 'Override frame rate')
  .option('--width <number>', 'Override output width (maintains aspect ratio)')
  .option('--frame <theme>', 'Studio window frame theme (aurora, midnight, sunset, emerald, slate, light, none)')
  .option('--zoom [factor]', 'Auto-zoom on clicks/typing (true or factor like 1.4)')
  .option('--headed', 'Launch visible Chromium window for debugging selectors', false)
  .option('--no-cursor', 'Disable visual cursor injection')
  .action(async (configPath, options) => {
    if (!configPath) {
      program.help();
      return;
    }

    const spinner = ora({
      text: 'Starting broll...',
      color: 'cyan',
    }).start();

    try {
      const cursorOverride =
        program.getOptionValueSource('cursor') === 'cli' ? options.cursor : undefined;
      const zoomOverride =
        program.getOptionValueSource('zoom') === 'cli'
          ? options.zoom === true
            ? true
            : Number(options.zoom)
          : undefined;

      const result = await runBroll(
        configPath,
        {
          out: options.out,
          url: options.url,
          serve: options.serve,
          server: options.server,
          fps: options.fps,
          width: options.width,
          frame: options.frame,
          zoom: zoomOverride,
          headed: options.headed,
          cursor: cursorOverride,
        },
        {
          onStep: (_stage, message) => {
            spinner.text = message;
          },
        }
      );

      const sizeText = `${result.sizeMB.toFixed(2)} MB`;
      const rel = path.relative(process.cwd(), result.outputPath);
      const displayOutput = rel && !rel.startsWith('..') ? rel : result.outputPath;
      spinner.succeed(
        `Saved ${pc.cyan(displayOutput)} ${pc.dim(`(${sizeText})`)}`
      );

      if (result.exceedsGitHubLimit) {
        console.log(
          `${pc.yellow('⚠')} Warning: GIF size (${sizeText}) exceeds GitHub's 10 MB asset limit. Consider lowering fps, reducing --width, or exporting to .mp4.`
        );
      }
    } catch (err) {
      spinner.fail(pc.red('Recording failed'));
      console.error(`\n${pc.red(err.message)}`);
      process.exitCode = 1;
    }
  });

program.parseAsync(process.argv);
