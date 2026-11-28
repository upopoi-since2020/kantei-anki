// 復習（今日の分）のスケジュールのテスト。
// index.html の「SRS-CORE」の範囲を切り出し、ts-fsrs と一緒に読み込んで確かめる。
// 実行：TZ=Asia/Tokyo deno test --allow-read tests/srs_test.js
import { assert, assertEquals, assertNotEquals } from 'jsr:@std/assert@1';

const root = new URL('../', import.meta.url);
const html = await Deno.readTextFile(new URL('index.html', root));
(0, eval)(await Deno.readTextFile(new URL('vendor/ts-fsrs-5.4.2.umd.js', root)));
const begin = html.indexOf('// ==== SRS-CORE BEGIN'), end = html.indexOf('// ==== SRS-CORE END');
assert(begin > 0 && end > begin, 'SRS-CORE の範囲が見つからない');
const core = new Function(html.slice(begin, end) +
  '\nreturn { SRS_DEFAULTS, srsDayKey, srsDayStart, srsAutoRating, srsRating, srsReplay, srsResolveCats, srsTargets, mergeRecordMap, srsPlan, srsProgressLabel, srsWeekStats, srsNextToWrite, srsNextPageLabel, mergeDocs };')();
const { SRS_DEFAULTS, srsDayKey, srsAutoRating, srsReplay, srsResolveCats, srsTargets, mergeRecordMap, srsPlan, srsProgressLabel, srsNextToWrite, srsNextPageLabel, mergeDocs } = core;

const CH5 = '総論 第５章 鑑定評価の基本的事項', CH1 = '総論 第１章 不動産の鑑定評価に関する基本的考察';
const cfg = { ...SRS_DEFAULTS };
const at = (m, d, h = 12, mi = 0) => new Date(2026, m - 1, d, h, mi).getTime();  // 2026年 m月d日 h:mi（日本時間）
const Q = (id, title, cat = CH5) => ({ id, cat, title, q: `${id}とは何か。`, answer: '…' });
const groupOf = q => `${q.cat}|${q.title}`;
const rec = (t, score, hints = 0) => { const r = { at: t, score, hints, miss: 0, extra: 0, mode: 'strict' }; r.autoRating = srsAutoRating(r, cfg); return r; };
// written：「書く」の記録がある項目のタイトルの集合。省略したときは、すべての項目を書いたものとする
const plan = (questions, qRecords, now, c = cfg, written = null) =>
  srsPlan({ questions, qRecords, cfg: c, now, groupOf, isWritten: q => !written || written.has(q.title) });
// 今日の分を、出てきた問題に score で答えながら最後まで進める。出た問題の ID を返す
function runDay(questions, qRecords, start, score = 100, written = null) {
  const seen = [];
  let now = start;
  for (let i = 0; i < 100; i++) {
    const p = plan(questions, qRecords, now, cfg, written);
    if (!p.pick) break;
    seen.push(p.pick.id);
    (qRecords[p.pick.id] = qRecords[p.pick.id] || []).push(rec(now, score));
    now += 60e3;
  }
  return seen;
}

Deno.test('評価の変換：境界値', () => {
  const r = (score, hints = 0) => srsAutoRating({ score, hints }, cfg);
  assertEquals(r(84), 1);       // Again
  assertEquals(r(84.9), 1);
  assertEquals(r(85), 2);       // Hard
  assertEquals(r(94), 2);
  assertEquals(r(94.9), 2);
  assertEquals(r(95), 3);       // Good
  assertEquals(r(100), 3);
  assertEquals(r(100, 1), 2);   // ヒントありで100% → Hard
  assertEquals(r(84, 2), 1);    // ヒントありでも85%未満は Again
  // 自分で選んだ評価が優先。評価のない古い記録は自動の評価で補う
  assertEquals(core.srsRating({ score: 100, hints: 0, autoRating: 3, rating: 4 }, cfg), 4);
  assertEquals(core.srsRating({ score: 90, hints: 0 }, cfg), 2);
});

Deno.test('記録の再生：同じ記録なら何度計算しても同じ状態・同じ次回日', () => {
  const recs = [rec(at(12, 1, 21), 100), rec(at(12, 4, 8), 88), rec(at(12, 9, 22), 70), rec(at(12, 10, 7), 100, 1)];
  const a = srsReplay(recs, cfg), b = srsReplay(recs, cfg), c = srsReplay(recs.slice().reverse(), cfg);
  assertEquals(JSON.stringify(a), JSON.stringify(b));
  assertEquals(JSON.stringify(a), JSON.stringify(c));  // 記録の並び順が違っても同じ
  const qs = [Q('q1', 'A'), Q('q2', 'A')], rs = { q1: recs };
  assertEquals(JSON.stringify(plan(qs, rs, at(12, 20))), JSON.stringify(plan(qs, rs, at(12, 20))));
});

Deno.test('複数の端末の記録をマージしても、状態が一致する', () => {
  const shared = rec(at(12, 1, 9), 100);
  const mac = { q1: [shared, rec(at(12, 3, 9), 90)] };
  const iphone = { q1: [{ ...shared }, rec(at(12, 6, 7), 100)], q2: [rec(at(12, 6, 7, 5), 80)] };
  // iPhone で、共通の記録の評価を Easy に変えた
  iphone.q1[0] = { ...shared, rating: 4, ratedAt: at(12, 6, 7, 10) };
  const keep = () => true;
  const ab = mergeRecordMap(mac, iphone, 0, keep), ba = mergeRecordMap(iphone, mac, 0, keep);
  assertEquals(JSON.stringify(ab), JSON.stringify(ba));             // マージの順番によらない
  assertEquals(ab.q1.length, 3);                                    // 同じ記録は1つに
  assertEquals(ab.q1[0].rating, 4);                                 // 選び直した評価が残る
  assertEquals(JSON.stringify(srsReplay(ab.q1, cfg)), JSON.stringify(srsReplay(ba.q1, cfg)));
  const qs = [Q('q1', 'A'), Q('q2', 'A')];
  assertEquals(JSON.stringify(plan(qs, ab, at(12, 20))), JSON.stringify(plan(qs, ba, at(12, 20))));
});

Deno.test('解禁：「書く」の記録がない項目の問題は、新しい問題として出ない', () => {
  const qs = [Q('a1', '項目1'), Q('a2', '項目1'), Q('b1', '項目2')];
  const p = plan(qs, {}, at(12, 1, 9), cfg, new Set());   // どの項目も書いていない
  assertEquals(p.pick, null);
  assertEquals(p.extra, null);
  assertEquals(p.total, 0);
  const seen = runDay(qs, {}, at(12, 1, 9), 100, new Set(['項目1']));  // 項目1だけ書いた
  assertEquals(seen, ['a1', 'a2']);
  assert(!seen.includes('b1'));
});

Deno.test('解禁：1回書いただけ（低い点数）でも、その項目の問題が出るようになる', () => {
  // 項目の「書く」の記録は、点数・ヒントを問わず「1件以上あるか」だけを見る（isWritten は画面側で records[項目ID].length > 0）
  const items = [{ id: 'i1', cat: CH5, title: '項目1' }, { id: 'i2', cat: CH5, title: '項目2' }];
  const records = { i1: [{ at: at(11, 30), score: 12, hints: 5 }] };   // 12%、ヒント5回
  const isWritten = q => (records[items.find(it => it.title === q.title).id] || []).length > 0;
  const qs = [Q('a1', '項目1'), Q('b1', '項目2')];
  const p = srsPlan({ questions: qs, qRecords: {}, cfg, now: at(12, 1, 9), groupOf, isWritten });
  assertEquals(p.pick.id, 'a1');
  assertEquals(p.total, 1);
  // 前回の「Good を取るまで次の項目に進まない」条件はない：項目1で Again のままでも、項目2を書けば出る
  records.i2 = [{ at: at(12, 1, 8), score: 30, hints: 0 }];
  const rs = { a1: [rec(at(12, 1, 9), 20)] };
  const p2 = srsPlan({ questions: qs, qRecords: rs, cfg, now: at(12, 1, 9, 1), groupOf, isWritten });
  assertEquals(p2.pick.id, 'b1');
});

Deno.test('解禁：2つの項目を書いた日に、両方の問題が順番どおりに出る', () => {
  const qs = [Q('a1', '項目1'), Q('a2', '項目1'), Q('b1', '項目2'), Q('b2', '項目2'), Q('c1', '項目3')];
  const seen = runDay(qs, {}, at(12, 1, 9), 100, new Set(['項目1', '項目2']));
  assertEquals(seen, ['a1', 'a2', 'b1', 'b2']);  // 項目の順 → 答えの順。書いていない項目3は出ない
});

Deno.test('今日の分が0問のとき、「次に書くページ」が正しく表示される', () => {
  const items = [
    { id: 'x1', cat: CH1, title: '第１節 不動産とその価格' },   // 対象外の章
    { id: 'i1', cat: CH5, title: '前文' },
    { id: 'i2', cat: CH5, title: '第１節 冒頭' },
    { id: 'i3', cat: CH5, title: '第２節 依頼目的' },
  ];
  const cats = [CH5];
  const qs = [Q('a1', '前文'), Q('b1', '第１節 冒頭')];
  // 前文だけ書いて、その問題も今日はもう解いた → 今日の分は0問ではない
  let records = { i1: [{ at: at(12, 1, 8), score: 40 }] };
  // 何も書いていない日 → 0問。対象の章の最初の項目（前文）を案内する
  const p0 = plan(qs, {}, at(12, 1, 9), cfg, new Set());
  assertEquals([p0.total, p0.done], [0, 0]);
  assertEquals(srsNextPageLabel(srsNextToWrite(items, cats, {})), '次に書くページ：前文');
  // 前文を書いたあとは、次の項目（第１節 冒頭）を案内する。対象外の章の項目は案内しない
  assertEquals(srsNextToWrite(items, cats, records).id, 'i2');
  records = { ...records, i2: [{ at: at(12, 1, 8), score: 90 }], i3: [{ at: at(12, 1, 8), score: 90 }] };
  assertEquals(srsNextToWrite(items, cats, records), null);   // 全部書いたら案内しない
});


Deno.test('上限：復習が5問以上ある日は、新しい問題が出ない', () => {
  const qs = [...Array.from({ length: 6 }, (_, i) => Q('r' + i, '項目1')), Q('n1', '項目2'), Q('n2', '項目2')];
  const rs = {};
  for (let i = 0; i < 6; i++) rs['r' + i] = [rec(at(11, 1, 9, i), 100)];  // 1か月前に1回だけ解いた → 6問とも期限切れ
  const p = plan(qs, rs, at(12, 1, 9));
  assertEquals(p.newAllowed, 0);
  const seen = runDay(qs, rs, at(12, 1, 9));
  assertEquals(seen.length, 5);
  assert(!seen.includes('n1') && !seen.includes('n2'), `新しい問題が出た：${seen}`);
  assertEquals(plan(qs, rs, at(12, 1, 20)).pick, null);
});

Deno.test('期限切れ：10日空けてから開いても、出るのは5問まで。総数は表示しない', () => {
  const qs = Array.from({ length: 20 }, (_, i) => Q('q' + i, '項目' + (i % 4)));
  const rs = {};
  for (let i = 0; i < 20; i++) rs['q' + i] = [rec(at(11, 21, 9, i), 100)];
  const start = at(12, 1, 9, 30);  // 最後に解いてから10日後（初回 Good の間隔は4日なので、20問とも期限切れ）
  const p = plan(qs, rs, start);
  assertEquals(p.dueCount, 20);
  assertEquals(p.total, 5);
  const label = srsProgressLabel(p);
  assertEquals(label, '今日の分 0 / 5');
  assert(!label.includes('20'));
  assertEquals(runDay(qs, rs, start).length, 5);
  assertEquals(srsProgressLabel(plan(qs, rs, start + 3600e3)), '今日の分 5 / 5');
});

Deno.test('午前4時をまたいだときの日付の切り替え', () => {
  assertEquals(srsDayKey(at(12, 2, 3, 59)), '2026-12-01');
  assertEquals(srsDayKey(at(12, 2, 4, 0)), '2026-12-02');
  assertEquals(srsDayKey(at(12, 1, 23, 30)), '2026-12-01');
  const qs = [Q('q1', 'A'), Q('q2', 'A'), Q('q3', 'A')];
  const rs = { q1: [rec(at(12, 2, 3, 30), 100)] };   // 12/2 の 3:30 に解いた → 12/1 の分
  assertEquals(plan(qs, rs, at(12, 2, 3, 45)).done, 1);
  assertEquals(plan(qs, rs, at(12, 2, 4, 1)).done, 0);  // 4時を過ぎたら新しい日
  // 「今日はここまで」の日付も4時で切り替わる
  assertNotEquals(srsDayKey(at(12, 2, 3, 59)), srsDayKey(at(12, 2, 4, 1)));
});

Deno.test('対象外の章の問題は「今日の分」に出ない', () => {
  const all = [Q('c1', '第１節', CH1), Q('c2', '第２節', CH1), Q('f1', '前文'), Q('f2', '前文')];
  const cats = srsResolveCats(SRS_DEFAULTS, [CH1, CH5]);
  assertEquals(cats, [CH5]);                          // 既定は第５章だけ
  const qs = srsTargets(all, cats);
  assertEquals(qs.map(q => q.id), ['f1', 'f2']);
  const rs = { c1: [rec(at(10, 1), 70)], c2: [rec(at(10, 2), 60)] };  // 第１章は大昔の記録（期限切れ）
  const seen = runDay(qs, rs, at(12, 1, 9));
  assert(!seen.includes('c1') && !seen.includes('c2'));
  assertEquals(seen, ['f1', 'f2']);
  // 対象の章を自分で選んだときは、その設定に従う
  assertEquals(srsResolveCats({ ...SRS_DEFAULTS, cats: [CH1] }, [CH1, CH5]), [CH1]);
});

Deno.test('Again の問題は同じ日の最後にもう一度出るが、上限の数には含めない', () => {
  const qs = [Q('a', 'X'), Q('b', 'X'), Q('c', 'X')];
  const rs = {};
  const t = at(12, 1, 9);
  let p = plan(qs, rs, t);
  assertEquals(p.pick.id, 'a');
  rs.a = [rec(t, 50)];                                   // Again
  p = plan(qs, rs, t + 60e3);
  assertEquals(p.pick.id, 'b');                          // 先に残りの問題
  rs.b = [rec(t + 60e3, 100)]; rs.c = [rec(t + 120e3, 100)];
  p = plan(qs, rs, t + 180e3);
  assertEquals(p.pick.id, 'a');                          // 最後に a をもう一度
  assert(p.pickIsRetry);
  assertEquals(srsProgressLabel(p, { retry: true }), '今日の分 3 / 3・もう一度');
  rs.a.push(rec(t + 240e3, 100));
  assertEquals(plan(qs, rs, t + 300e3).pick, null);
});

// ---------- 今日の分の数え方（期限が来た問題だけを数える） ----------
Deno.test('数え方：期限前の問題を「問題」画面で解いても、今日の分の完了数は増えない', () => {
  const qs = [Q('q1', 'A'), Q('q2', 'A')], rs = { q1: [rec(at(12, 1), 100)] };
  const before = plan(qs, rs, at(12, 2, 9));
  assertEquals(before.dueCount, 0);  // 翌日はまだ期限前
  assertEquals(before.done, 0);
  rs.q1.push(rec(at(12, 2, 10), 100));  // 「問題」画面で解いた
  const after = plan(qs, rs, at(12, 2, 11));
  assertEquals(after.done, 0);
  assertEquals(after.pick.id, 'q2');  // 新しい問題は今までどおり出る
  assert(!after.counted.includes('q1'));
});

Deno.test('数え方：期限前の問題で Again でも、今日の分で出し直さない', () => {
  const qs = [Q('q1', 'A'), Q('q2', 'A')], rs = { q1: [rec(at(12, 1), 100)] };
  rs.q1.push(rec(at(12, 2, 10), 40));  // 「問題」画面で解いて Again
  assertEquals(runDay(qs, rs, at(12, 2, 11)), ['q2']);
});

Deno.test('数え方：期限が来た問題は、どの画面で解いても数える', () => {
  const qs = [Q('q1', 'A')], rs = { q1: [rec(at(12, 1), 100)] };
  const before = plan(qs, rs, at(12, 20, 9));
  assertEquals(before.dueCount, 1);
  assertEquals(before.done, 0);
  rs.q1.push(rec(at(12, 20, 10), 100));  // 「問題」画面で解いた
  const after = plan(qs, rs, at(12, 20, 11));
  assertEquals(after.done, 1);
  assertEquals(after.pick, null);
  assertEquals(srsProgressLabel(after), '今日の分 1 / 1');
});

Deno.test('数え方：書いていない項目の新しい問題を解いても数えない', () => {
  const qs = [Q('q1', 'A'), Q('q2', 'B')], rs = { q2: [rec(at(12, 1, 10), 100)] };
  const p = plan(qs, rs, at(12, 1, 11), cfg, new Set(['A']));
  assertEquals(p.done, 0);
  assertEquals(p.total, 1);
  assertEquals(p.pick.id, 'q1');
});

Deno.test('数え方：新しい問題は、新しい問題の枠の数までしか数えない', () => {
  const qs = ['q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q7'].map(id => Q(id, 'A'));
  const rs = {};
  qs.forEach((q, i) => { rs[q.id] = [rec(at(12, 1, 10, i), 100)]; });  // 「問題」画面で7問とも解いた
  const p = plan(qs, rs, at(12, 1, 11));
  assertEquals(p.done, 5);
  assertEquals(p.total, 5);
  assertEquals(p.counted, ['q1', 'q2', 'q3', 'q4', 'q5']);  // 先に解いた5問
  assertEquals(p.pick, null);
});

// ---------- 同期：バックアップの読み込みと、問題の復習履歴のリセット ----------
const doc = o => ({ items: [], deleted: {}, records: {}, tocRecords: {}, tocStats: {}, resetAt: 0, questions: [], qRecords: {}, srs: { ...SRS_DEFAULTS }, replacedAt: 0, ...o });
const item = (id, t) => ({ id, cat: 'C', title: id, text: '本文', created: t, updatedAt: t });

Deno.test('同期：バックアップを読み込んだ側のデータをそのまま採り、消した項目・記録が戻らない', () => {
  const backup = doc({ items: [item('i1', 1)], records: { i1: [rec(10, 90)] }, replacedAt: 500 });
  const other = doc({  // もう1台の端末（読み込み前のデータ。バックアップにない項目・記録がある）
    items: [item('i1', 1), item('i2', 2)], records: { i1: [rec(10, 90), rec(20, 100)], i2: [rec(30, 80)] },
    questions: [{ id: 'q1', cat: 'C', title: 'i2', q: '問', answer: '答', created: 3, updatedAt: 3 }], qRecords: { q1: [rec(40, 100)] },
  });
  for (const m of [mergeDocs(backup, other), mergeDocs(other, backup)]) {
    assertEquals(m.items.map(it => it.id), ['i1']);
    assertEquals(Object.keys(m.records), ['i1']);
    assertEquals(m.records.i1.length, 1);
    assertEquals(m.questions, []);
    assertEquals(m.qRecords, {});
    assertEquals(m.replacedAt, 500);
  }
  // 置き換えたあとは、ふだんどおり合算する（置き換え後の新しい記録は残る）
  const after = doc({ items: [item('i1', 1)], records: { i1: [rec(10, 90), rec(600, 100)] }, replacedAt: 500 });
  const m2 = mergeDocs(mergeDocs(backup, other), after);
  assertEquals(m2.records.i1.map(r => r.at), [10, 600]);
});

Deno.test('同期：問題の復習履歴をリセットすると、もう1台の端末から古い記録が戻らない', () => {
  const q = { id: 'q1', cat: 'C', title: 'A', q: '問', answer: '新しい答え', created: 1, updatedAt: 1000, histResetAt: 1000 };
  const mine = doc({ questions: [q], qRecords: { q1: [rec(1500, 100)] } });  // リセットのあと1回解いた
  const other = doc({ questions: [{ ...q, answer: '古い答え', updatedAt: 1, histResetAt: undefined }], qRecords: { q1: [rec(100, 50), rec(200, 90)] } });
  for (const m of [mergeDocs(mine, other), mergeDocs(other, mine)]) {
    assertEquals(m.qRecords.q1.map(r => r.at), [1500]);
    assertEquals(m.questions[0].answer, '新しい答え');
  }
  // リセットしていない問題の記録は、今までどおり合算する
  const m3 = mergeDocs(doc({ questions: [{ ...q, histResetAt: undefined }], qRecords: { q1: [rec(100, 50)] } }),
    doc({ questions: [{ ...q, histResetAt: undefined }], qRecords: { q1: [rec(200, 90)] } }));
  assertEquals(m3.qRecords.q1.map(r => r.at), [100, 200]);
});
