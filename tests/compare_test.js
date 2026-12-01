// 答え合わせ（文字単位の比較と表記ゆれ）のテスト。
// index.html の「COMPARE-CORE」の範囲を切り出して確かめる。
// 実行：deno test --allow-read tests/compare_test.js
import { assert, assertEquals } from 'jsr:@std/assert@1';

const html = await Deno.readTextFile(new URL('../index.html', import.meta.url));
const begin = html.indexOf('// ==== COMPARE-CORE BEGIN'), end = html.indexOf('// ==== COMPARE-CORE END');
assert(begin > 0 && end > begin, 'COMPARE-CORE の範囲が見つからない');
// 範囲の外から使っているもの（index.html と同じ定義）
const PUNCT = new Set(Array.from('、。,.・「」『』()〔〕[]【】{}〈〉《》“”"‘’\':;!?'));
const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const { compare, VARIANTS } = new Function('PUNCT', 'DIFF_LIMIT', 'esc',
  html.slice(begin, end) + '\nreturn { compare, VARIANTS };')(PUNCT, 40e6, esc);

// 本文・問題の答え合わせ（表記ゆれを使う）
const check = (orig, input, mode = 'strict') => compare(orig, input, mode, null, true);

Deno.test('表記ゆれ：「及び」を「および」と書くと正解になり、違いが表示される', () => {
  const r = check('土地及び建物', '土地および建物');
  assertEquals(r.score, 100);
  assertEquals(r.miss, 0);
  assertEquals(r.extra, 0);
  assertEquals(r.vari, 1);
  assert(r.html.includes('<span class="d-var">及び</span><span class="d-var-note">〔および〕</span>'), r.html);
});

Deno.test('表記ゆれ：メモの例はどちら向きに書いても正解', () => {
  const pairs = [['又は', 'または'], ['但し', 'ただし'], ['概ね', 'おおむね'], ['全て', 'すべて'], ['等', 'など']];
  for (const [x, y] of pairs) {
    for (const [o, w] of [[x, y], [y, x]]) {
      const r = check(`前${o}後`, `前${w}後`);
      assertEquals([o, w, r.score, r.vari], [o, w, 100, 1]);
    }
  }
});

Deno.test('表記ゆれ：活用する語（語幹の組）も正解になる', () => {
  assertEquals(check('価格に基づき決定する', '価格にもとづき決定する').score, 100);
  assertEquals(check('鑑定評価を行う場合', '鑑定評価をおこなう場合').score, 100);
  assertEquals(check('鑑定評価に当たっては', '鑑定評価にあたっては').score, 100);
});

Deno.test('表記ゆれ：「とき」を「時」と書くと不正解', () => {
  const r = check('次のときは', '次の時は');
  assert(r.score < 100);
  assertEquals(r.vari, 0);
  assert(r.miss > 0);
});

Deno.test('表記ゆれ：「もの」「者」「物」は入れ替えると不正解', () => {
  for (const [o, w] of [['もの', '者'], ['もの', '物'], ['者', '物'], ['者', 'もの'], ['物', 'もの']]) {
    const r = check(`取得する${o}がある`, `取得する${w}がある`);
    assert(r.score < 100, `${o} → ${w}`);
    assertEquals(r.vari, 0);
  }
  // 「こと／事」「ところ／所」も表記ゆれとして扱わない
  assert(check('判断すること', '判断する事').score < 100);
  assert(check('定めるところ', '定める所').score < 100);
});

Deno.test('表記ゆれ：対応表に、意味が変わる組を入れていない', () => {
  const all = new Set(VARIANTS.flat());
  for (const w of ['とき', '時', 'もの', '者', '物', 'こと', '事', 'ところ', '所']) assert(!all.has(w), w);
});

Deno.test('表記ゆれ：基準と同じ表記で書いたときは、違いを出さない', () => {
  const r = check('土地及び建物', '土地及び建物');
  assertEquals(r.score, 100);
  assertEquals(r.vari, 0);
  assert(!r.html.includes('d-var'));
});

Deno.test('表記ゆれ：目次（表記ゆれを使わない比較）では不正解のまま', () => {
  const r = compare('不動産の種別及び類型', '不動産の種別および類型', 'strict');
  assert(r.score < 100);
  assertEquals(r.vari, 0);
});

Deno.test('表記ゆれ：ゆるい判定・空白や改行を挟んでも正解', () => {
  assertEquals(check('土地、及び建物。', '土地およ び\n建物', 'loose').score, 100);
});

Deno.test('表記ゆれがないときの点数は、今までと同じ', () => {
  // 今までの計算：書けた字数 ÷ 本文の字数
  const r = check('あいうえお', 'あうえ');
  assertEquals([r.eq, r.miss, r.extra, r.total, r.score], [3, 2, 0, 5, 60]);
  const r2 = check('不動産の価格', '不動産のかかく');
  assertEquals([r2.eq, r2.miss, r2.extra, r2.score], [4, 2, 3, 66.7]);
});

Deno.test('表記ゆれ：違う箇所と抜けが混ざっても、それぞれ正しく数える', () => {
  const r = check('土地及び建物又は借地権', '土地および建物借地権');
  assertEquals(r.vari, 1);
  assertEquals(r.miss, 2);  // 「又は」が抜けた
  assertEquals(r.eq, 9);
  assertEquals(r.total, 11);
});

// ---------- 採点前のそろえ処理（スペース・改行・全角半角。句読点の違いはそろえない） ----------
Deno.test('そろえ処理：模範解答にないスペース・改行を入れても不正解にならない', () => {
  for (const w of ['土地 及び建物', '土地　及び　建物', '土地\n及び建物', ' 土地及び建物 ']) {
    const r = check('土地及び建物', w);
    assertEquals([w, r.score, r.miss, r.extra], [w, 100, 0, 0]);
    assert(!r.html.includes('d-miss') && !r.html.includes('d-extra'), r.html);
  }
});

Deno.test('そろえ処理：カッコ・英数字の全角と半角は、違いにしない', () => {
  assertEquals(check('価格（正常価格）', '価格(正常価格)').score, 100);
  assertEquals(check('価格(正常価格)', '価格（正常価格）').score, 100);
  assertEquals(check('第１節 ＡＢＣ１２３', '第1節 ABC123').score, 100);
});

Deno.test('そろえ処理：「、」を「，」で書いたら違いとして出す（句読点はそろえない）', () => {
  const r = check('価格、賃料', '価格，賃料');
  assert(r.score < 100);
  assertEquals([r.miss, r.extra], [1, 1]);
  assert(r.html.includes('d-miss'), r.html);
});

Deno.test('そろえ処理：表記ゆれの判定より前に行う（スペースを挟んだ表記ゆれも正解）', () => {
  const r = check('土地及び建物', '土地 およ び 建物');
  assertEquals([r.score, r.vari], [100, 1]);
});
