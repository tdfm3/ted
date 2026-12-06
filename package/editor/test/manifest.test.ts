import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  CTRL_OPS_BY_KEY,
  CTRL_SHIFT_OPS_BY_KEY,
  PLAIN_OPS_BY_KEY,
  ZOOM_OPS_BY_CODE,
} from '../src/presentation/webview/keymap';
import { DEFAULT_FONT_SIZE, FONT_SIZE_MAX, FONT_SIZE_MIN } from '../src/presentation/host/settings';
import { buildShellHtml, GRID_CONTEXT } from '../src/presentation/host/view';

/**
 * package.json（拡張のマニフェスト）とコードの突き合わせ。
 * コマンド・キー・右クリックメニュー・設定は package.json とコードの 2 か所に現れるため、
 * 片方だけ変えたときにここで気づけるようにする。
 */

const here = dirname(fileURLToPath(import.meta.url));

interface Keybinding {
  key: string;
  command: string;
  when: string;
}

interface Manifest {
  contributes: {
    commands: { command: string; title: string; category?: string }[];
    menus: {
      commandPalette: { command: string; when: string }[];
      'webview/context': { command: string; group: string; when: string }[];
    };
    keybindings: Keybinding[];
    configuration: {
      title: string;
      properties: Record<string, { type: string; default: unknown; minimum?: number; maximum?: number }>;
    };
  };
}

const manifest = JSON.parse(readFileSync(join(here, '..', 'package.json'), 'utf8')) as Manifest;
const { commands, menus, keybindings, configuration } = manifest.contributes;
const boundKeys = new Set(keybindings.map((k) => k.key));

/** 二重発火を防ぐため contributes.keybindings に置いてはいけないキー（Webview の keydown / copy / paste が担う） */
const MUST_NOT_BIND = [
  'ctrl+l',
  'ctrl+shift+l',
  'ctrl+shift+c',
  'ctrl+shift+v',
  'ctrl+m',
  'ctrl+u',
  'ctrl+d',
  'ctrl+backspace',
  'ctrl+delete',
  'ctrl+a',
  'ctrl+c',
  'ctrl+v',
  'f2',
  'f3',
  'f4',
  'ctrl+=',
  'ctrl+-',
  'ctrl+0',
  'ctrl+numpad_add',
  'ctrl+numpad_subtract',
  'ctrl+numpad0',
];

describe('キーの分担（Webview の keydown と contributes.keybindings を重ねない）', () => {
  it('行 / 列の操作キーは contributes.keybindings に置かない（1 回の打鍵で 2 回実行させない）', () => {
    for (const key of MUST_NOT_BIND) {
      expect(boundKeys.has(key), `${key} は Webview が担う。keybindings に戻すと二重に実行される`).toBe(false);
    }
  });

  it('keymap.ts が判定するキーは、すべて MUST_NOT_BIND に入っている（キーを足したときの入れ忘れを防ぐ）', () => {
    const fromKeymap = [
      ...Object.keys(CTRL_OPS_BY_KEY).map((k) => `ctrl+${k}`),
      ...Object.keys(CTRL_SHIFT_OPS_BY_KEY).map((k) => `ctrl+shift+${k}`),
      ...Object.keys(PLAIN_OPS_BY_KEY),
    ];
    for (const key of fromKeymap) expect(MUST_NOT_BIND, key).toContain(key);
    // 拡大 / 縮小は物理キーの種類ごとに 1 つ以上
    expect(new Set(Object.values(ZOOM_OPS_BY_CODE))).toEqual(new Set(['zoomIn', 'zoomOut', 'zoomReset']));
  });

  it('contributes.keybindings は 7 件で、1 キー 1 コマンド', () => {
    expect(keybindings.length).toBe(7);
    expect(boundKeys.size).toBe(7);
    const map = new Map(keybindings.map((k) => [k.command, k.key]));
    expect(map.size).toBe(6); // ted.redo は 2 キーなので 1 つに畳まれる
    expect(map.get('ted.editTable')).toBe('ctrl+alt+t');
    expect(map.get('ted.undo')).toBe('ctrl+z');
    expect(map.get('ted.apply')).toBe('ctrl+s');
    expect(map.get('ted.saveClose')).toBe('ctrl+shift+s');
    expect(map.get('ted.showProblems')).toBe('ctrl+shift+m');
  });

  it('ted.saveClose の when は ted.apply と同じ（表ビューがアクティブなときだけ）', () => {
    const saveClose = keybindings.find((k) => k.command === 'ted.saveClose');
    const apply = keybindings.find((k) => k.command === 'ted.apply');
    expect(saveClose?.when).toBe("activeWebviewPanelId == 'ted.tableView'");
    expect(saveClose?.when).toBe(apply?.when);
  });
});

describe('contributes.commands とコマンドパレット', () => {
  const expected = [
    'ted.editTable', 'ted.apply', 'ted.saveClose', 'ted.showProblems',
    'ted.insertCol', 'ted.insertColLeft', 'ted.copyCol', 'ted.pasteCol', 'ted.deleteCol',
    'ted.insertRowAbove', 'ted.insertRowBelow', 'ted.deleteRow', 'ted.toggleColumnRange',
    'ted.alignLeft', 'ted.alignCenter', 'ted.alignRight', 'ted.selectAll', 'ted.clearCols',
    'ted.copyClipboard', 'ted.pasteClipboard',
    'ted.zoomIn', 'ted.zoomOut', 'ted.zoomReset', 'ted.fitColumn', 'ted.resetColumnWidths',
  ];

  it('コマンドは 25 件で重複がない', () => {
    const ids = commands.map((c) => c.command);
    expect(ids.length).toBe(25);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of expected) expect(ids, id).toContain(id);
  });

  it('接頭辞は category に置き、キーのあるコマンドはタイトルにキーを併記する', () => {
    // パレットは VS Code が「ted: タイトル」で組み、右クリックメニューはタイトルだけを出す
    for (const c of commands) {
      expect(c.category, c.command).toBe('ted');
      expect(c.title, c.command).not.toMatch(/^ted: /);
    }
    const withKey: [string, string][] = [
      ['ted.insertCol', 'Ctrl+L'],
      ['ted.alignLeft', 'F2'],
      ['ted.selectAll', 'Ctrl+A'],
      ['ted.pasteClipboard', 'Ctrl+V'],
      ['ted.saveClose', 'Ctrl+Shift+S'],
      ['ted.zoomIn', 'Ctrl+='],
      ['ted.zoomReset', 'Ctrl+0'],
    ];
    for (const [id, key] of withKey) {
      expect(commands.find((c) => c.command === id)?.title, id).toContain(key);
    }
  });

  it('パレットに出るのは、editTable 以外は表ビューがアクティブなときだけ', () => {
    const when = new Map(menus.commandPalette.map((p) => [p.command, p.when]));
    for (const id of expected.filter((x) => x !== 'ted.editTable')) {
      expect(when.get(id), id).toBe("activeWebviewPanelId == 'ted.tableView'");
    }
    expect(when.get('ted.editTable')).toBe('editorLangId == markdown');
  });
});

describe('右クリックメニュー（webview/context）', () => {
  it('7 件（列系 4 / 行系 3）で、既存コマンドを再利用し、when に webviewId と !ted.editing と区分を持つ', () => {
    const context = menus['webview/context'];
    const ids = new Set(commands.map((c) => c.command));
    expect(context.length).toBe(7);
    // 列系は 切り取り → 左に貼り付け の順で並べ、マウスだけで列の入れ替えができるようにする
    const cols = ['ted.insertColLeft', 'ted.insertCol', 'ted.deleteCol', 'ted.pasteCol'];
    const rows = ['ted.insertRowAbove', 'ted.insertRowBelow', 'ted.deleteRow'];
    expect(context.map((m) => m.command)).toEqual([...cols, ...rows]);
    for (const m of context) {
      expect(ids.has(m.command), m.command).toBe(true);
      expect(m.when, m.command).toContain("webviewId == 'ted.tableView'");
      expect(m.when, m.command).toContain('!ted.editing');
      const section = cols.includes(m.command) ? GRID_CONTEXT.thead.webviewSection : GRID_CONTEXT.row.webviewSection;
      expect(m.when, m.command).toContain(`webviewSection =~ /^(${section}|${GRID_CONTEXT.table.webviewSection})$/`);
      expect(m.group, m.command).toMatch(cols.includes(m.command) ? /^1_col@[1234]$/ : /^2_row@[123]$/);
      // 入力欄の区分（input）はどの項目の when にも現れない（編集中の入力欄の上では既定項目だけ）
      expect(m.when).not.toContain(GRID_CONTEXT.input.webviewSection);
    }
  });
});

describe('設定（contributes.configuration）', () => {
  it('ted.fontFamily / ted.fontSize の 2 件で、既定と範囲が settings.ts と一致する', () => {
    expect(configuration.title).toBe('ted');
    expect(Object.keys(configuration.properties)).toEqual(['ted.fontFamily', 'ted.fontSize']);
    expect(configuration.properties['ted.fontFamily']).toMatchObject({ type: 'string', default: '' });
    expect(configuration.properties['ted.fontSize']).toMatchObject({
      type: 'number',
      default: DEFAULT_FONT_SIZE,
      minimum: FONT_SIZE_MIN,
      maximum: FONT_SIZE_MAX,
    });
  });
});

describe('格子のスクロール位置（CSS の不変条件）', () => {
  const html = buildShellHtml({ title: 't', bodyHtml: 'X', nonce: 'N', script: '' });

  /**
   * スクロールを行 / 列の切れ目で止める。止まる位置は「行ラベルの幅」「列ラベルの高さ」でなければならず、
   * ラベルの大きさが内容で変わるとずれる。そのため border-box で固定し、scroll-padding をその値に一致させる。
   */
  it('行ラベルは画面の左端に固定され、スクロールの止まる位置が行ラベルの幅 / 列ラベルの高さと一致する', () => {
    const label = /th\.corner \{[^}]*box-sizing: border-box; width: (\d+)px/.exec(html);
    const header = /th\.col[^{]*\{[^}]*box-sizing: border-box; height: (\d+)px/.exec(html);
    expect(label).not.toBeNull();
    expect(header).not.toBeNull();
    const labelWidth = Number(label![1]);
    const headerHeight = Number(header![1]);
    expect(html).toContain('position: sticky; left: 0; z-index: 2;');
    expect(html).toContain(`scroll-padding-left: ${labelWidth}px;`);
    expect(html).toContain(`scroll-padding-top: ${headerHeight}px;`);
    // VS Code が Webview の body に付ける既定の padding（左右 20px）を打ち消す。無いと格子の左に隙間ができる
    expect(html).toMatch(/body \{ padding-left: 0;/);
    // 止める仕掛けの両輪（どちらか片方だけでは効かない）。縦横の両方で止める
    expect(html).toContain('scroll-snap-type: both mandatory;');
    expect(html).toContain('tbody td { scroll-snap-align: start; }');
    // 行ラベルの幅は 4 桁（1000 行）が入る程度を確保する
    expect(labelWidth).toBeGreaterThanOrEqual(36);
    expect(headerHeight).toBeGreaterThanOrEqual(20);
    // 左と上の余白は 0（余白があると最初のスクロール位置が余白の分だけずれる）
    expect(html).toContain('body { margin: 0 16px 16px 0;');
  });
});
