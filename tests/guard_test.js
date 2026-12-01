// コードの決まりごとを確かめるテスト（index.html の文字を読んで調べる）。
// 実行：deno test --allow-read tests/guard_test.js
//  ・日付を使う処理は、共通の appNow() を通す（Date.now() を直接使うのは「実時間」と書いた行だけ）
//  ・テスト用の日付送りの間は、保存と同期を止める（入口の関数の最初で testOn() を調べる）
import { assert, assertEquals } from 'jsr:@std/assert@1';

const html = await Deno.readTextFile(new URL('../index.html', import.meta.url));
const lines = html.split('\n');
const code = lines.map(l => (l.trim().startsWith('//') ? '' : l));  // コメントだけの行を除いたもの

Deno.test('日付：Date.now() と new Date() は、「実時間」と書いた行でしか使わない（ほかは appNow() を通す）', () => {
  const bad = code.map((l, i) => [i + 1, l])
    .filter(([, l]) => /Date\.now\(\)|new Date\(\)/.test(l) && !l.includes('実時間'));
  assertEquals(bad, []);
  // 「実時間」の行は、経過時間の計測・ID・スワイプ・同期の管理用・appNow 自身だけ
  const real = code.filter(l => /Date\.now\(\)|new Date\(\)/.test(l));
  for (const l of real) assert(/startedAt|swipe|clientX|newId|'d' \+ Date|sync\.lastSync|const appNow/.test(l), l);
});

// 関数の本体の最初の文（コメントを除く）
function firstStatement(head) {
  const at = html.indexOf(head);
  assert(at >= 0, `見つからない：${head}`);
  const body = html.slice(at + head.length).split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('//'));
  return body[0];
}

Deno.test('テスト中の保存：本番のデータを端末に書くのは save() だけで、その最初でテスト中かを調べる', () => {
  const writes = lines.filter(l => l.includes('localStorage.setItem('));
  assertEquals(writes.length, 3);  // save()・saveSync()・端末ID（初回だけ）
  assert(writes.some(l => l.includes('localStorage.setItem(KEY,')));
  assert(writes.some(l => l.includes('localStorage.setItem(SYNC_KEY,')));
  assert(writes.some(l => l.includes('localStorage.setItem(DEVICE_KEY,')));
  assert(firstStatement('function save(synced = false) {').startsWith('if (testOn()) return;'));
  assert(/function saveSync\(\) \{ if \(testOn\(\)\) return;/.test(html));
});

Deno.test('テスト中の同期：同期の入口（syncNow・scheduleSync）の最初でテスト中かを調べる', () => {
  assert(firstStatement('async function syncNow() {').startsWith('if (testOn() || !sync.token) return;'));
  assert(firstStatement('function scheduleSync() {').startsWith('if (testOn() || !sync.token) return;'));
  // Gist を読むのを待つ間にテストを始めた場合も、反映・書き戻しをしない
  const sync = html.slice(html.indexOf('async function syncNow() {'), html.indexOf('function scheduleSync() {'));
  const afterPull = sync.slice(sync.indexOf('await pullGist()'));
  assert(afterPull.indexOf('if (testOn())') < afterPull.indexOf('mergeDocs('));
  // Gist への通信（gh()）を使うのは syncNow と、その中で呼ぶ findOrCreateGist・pullGist だけ。
  // findOrCreateGist・pullGist を呼ぶのも syncNow だけ（自動同期・アプリに戻ったとき・電波が戻ったとき・ボタン・接続は、すべて syncNow を通る）
  const ownerOf = idx => (html.slice(0, idx).match(/\n(?:async )?function (\w+)/g) || []).pop().replace(/\n(async )?function /, '');
  const callsOf = rx => [...html.matchAll(rx)].map(m => ownerOf(m.index));
  const gh = callsOf(/(?<!function )\bgh\(/g);
  assert(gh.length > 0);
  for (const o of gh) assert(['findOrCreateGist', 'pullGist', 'syncNow'].includes(o), o);
  for (const o of callsOf(/(?<!function )\b(?:findOrCreateGist|pullGist)\(\)/g)) assert(o === 'syncNow', o);
  assertEquals(html.split("fetch('https://api.github.com").length, 2);  // GitHub への fetch は gh() の中の1か所だけ
});

Deno.test('テスト中に使えない操作：バックアップ・ファイルの登録・同期の接続／解除は止める', () => {
  for (const head of ['function bulkImport(src) {', 'function exportData() {', 'function importData(file) {']) {
    assert(firstStatement(head).startsWith('if (testBlocked()) return;'), head);
  }
  for (const id of ['#syncConnect', '#syncDisconnect']) {
    const at = html.indexOf(`$('${id}').addEventListener('click'`);
    assert(html.slice(at, at + 200).includes('if (testBlocked()) return;'), id);
  }
});
