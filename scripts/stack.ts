const RESET = '\x1b[0m';
const CYAN = '\x1b[36m';
const WHITE = '\x1b[97m';
const DIM = '\x1b[2m';
const BOLD = '\x1b[1m';

const STACK_LOGO: readonly string[] = [
  '   _____ _______       _____ _  __',
  '  / ____|__   __|/\\   / ____| |/ /',
  " | (___    | |  /  \\ | |    | ' / ",
  '  \\___ \\   | | / /\\ \\| |    |  <  ',
  '  ____) |  | |/ ____ \\ |____| . \\ ',
  ' |_____/   |_/_/    \\_\\_____|_|\\_\\',
];

const BOX_WIDTH = 56;

function boxLine(text: string): string {
  const inner = `  ${text}`;
  const pad = Math.max(0, BOX_WIDTH - inner.length);
  return `|${inner}${' '.repeat(pad)}|`;
}

const BOX_BORDER = `+${'-'.repeat(BOX_WIDTH)}+`;

const MESSAGE_BOX: readonly string[] = [
  BOX_BORDER,
  boxLine('Привет от стак (stack)!'),
  boxLine(''),
  boxLine('Спасибо за тех-чек и внимательное ревью.'),
  boxLine('Вы один из лучших техспецов,'),
  boxLine('которые были у Воронки Инноваций.'),
  BOX_BORDER,
];

function paint(code: string, text: string, useColor: boolean): string {
  return useColor ? `${code}${text}${RESET}` : text;
}

function renderStatic(): string {
  return [...STACK_LOGO, '', ...MESSAGE_BOX].join('\n');
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runAnimation(useColor: boolean): Promise<void> {
  const totalLogoLines = STACK_LOGO.length;

  // Phase 1: push STACK logo onto the stack from bottom to top
  for (let step = 1; step <= totalLogoLines; step++) {
    process.stdout.write('\x1b[2J\x1b[H');
    const visible = STACK_LOGO.slice(totalLogoLines - step);
    const topPad = '\n'.repeat(totalLogoLines - step);
    process.stdout.write(topPad);
    process.stdout.write(`${paint(`${BOLD}${CYAN}`, visible.join('\n'), useColor)}\n\n`);
    process.stdout.write(`${paint(DIM, `  [stack.push(${step}/${totalLogoLines})]`, useColor)}\n`);
    await sleep(160);
  }

  // Phase 2: reveal ASCII card lines sequentially
  for (let i = 1; i <= MESSAGE_BOX.length; i++) {
    process.stdout.write('\x1b[2J\x1b[H');
    process.stdout.write(`${paint(`${BOLD}${CYAN}`, STACK_LOGO.join('\n'), useColor)}\n\n`);
    process.stdout.write(`${paint(WHITE, MESSAGE_BOX.slice(0, i).join('\n'), useColor)}\n`);
    await sleep(140);
  }

  // Final crisp frame
  process.stdout.write('\x1b[2J\x1b[H');
  process.stdout.write(`${paint(`${BOLD}${CYAN}`, STACK_LOGO.join('\n'), useColor)}\n\n`);
  process.stdout.write(`${paint(WHITE, MESSAGE_BOX.join('\n'), useColor)}\n`);
}

async function main(): Promise<void> {
  const args = new Set(process.argv.slice(2));
  const forceStatic = args.has('--static');
  const forceAnimate = args.has('--animate');
  const isTty = Boolean(process.stdout.isTTY);
  const useColor = (isTty || forceAnimate) && !process.env.NO_COLOR && !forceStatic;

  if ((!isTty && !forceAnimate) || forceStatic) {
    process.stdout.write(`${renderStatic()}\n`);
    return;
  }

  await runAnimation(useColor);
}

await main();
