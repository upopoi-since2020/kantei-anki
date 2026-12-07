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
  '\nreturn { SRS_DEFAULTS, srsDayKey, srsDayStart, srsAutoRating, srsRating, srsReplay, srsResolveCats, srsTargets, mergeRecordMap, srsPlan, srsProgressLabel, srsWeekStats, srsNextToWrite, srsNextPageLabel, mergeDocs, srsSortItems, srsSortQuestions, srsNextOrder, srsScopeDoneLabel, srsChapterRank, srsTitleKey, srsTitleOrderIssues, srsDueToday };')();
const { SRS_DEFAULTS, srsDayKey, srsDayStart, srsAutoRating, srsReplay, srsResolveCats, srsTargets, mergeRecordMap, srsPlan, srsProgressLabel, srsNextToWrite, srsNextPageLabel, mergeDocs, srsSortItems, srsSortQuestions, srsNextOrder, srsScopeDoneLabel, srsChapterRank, srsTitleKey, srsTitleOrderIssues, srsDueToday } = core;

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

// ---------- 同期：過去問の記録（kakomonRecords） ----------
const kr = (at, ans, ok) => ({ at, ans, ok });
Deno.test('同期：過去問の記録は両方を合わせ、同じ日時の記録は1つにする', () => {
  const a = doc({ kakomonRecords: { 'R8-riron-01-1': [kr(100, true, true)], 'R8-riron-02-1': [kr(200, false, false)] } });
  const b = doc({ kakomonRecords: { 'R8-riron-01-1': [kr(100, true, true), kr(300, false, false)] } });
  for (const m of [mergeDocs(a, b), mergeDocs(b, a)]) {
    assertEquals(m.kakomonRecords['R8-riron-01-1'].map(r => r.at), [100, 300]);
    assertEquals(m.kakomonRecords['R8-riron-02-1'].map(r => r.at), [200]);
  }
});

Deno.test('同期：過去問の記録がない古い形式の端末と合わせても、記録は消えない', () => {
  const mine = doc({ kakomonRecords: { 'R8-riron-01-1': [kr(100, true, true)] } });
  const old = doc({});
  delete old.kakomonRecords;  // 古い版の端末の同期データには、このフィールドがない
  for (const m of [mergeDocs(mine, old), mergeDocs(old, mine)]) assertEquals(m.kakomonRecords['R8-riron-01-1'].length, 1);
  const none = mergeDocs(old, { ...old });
  assertEquals(none.kakomonRecords, {});
});

Deno.test('同期：バックアップを読み込んだ側があれば、過去問の記録もその側をそのまま採る', () => {
  const backup = doc({ kakomonRecords: { 'R8-riron-01-1': [kr(100, true, true)] }, replacedAt: 500 });
  const other = doc({ kakomonRecords: { 'R8-riron-01-1': [kr(100, true, true), kr(200, true, false)], 'R8-riron-03-1': [kr(250, true, true)] } });
  for (const m of [mergeDocs(backup, other), mergeDocs(other, backup)]) {
    assertEquals(Object.keys(m.kakomonRecords), ['R8-riron-01-1']);
    assertEquals(m.kakomonRecords['R8-riron-01-1'].length, 1);
  }
  const old = doc({ replacedAt: 600 });
  delete old.kakomonRecords;
  assertEquals(mergeDocs(backup, old).kakomonRecords, {});
});

// ---------- 項目・問題の並び順（条文の順）と、進める範囲 ----------
// 目次の章（index.html の TOC の章を nk でそろえた形）
const CHAPS = ['総論第1章', '総論第2章', '総論第3章', '総論第4章', '総論第5章', '総論第6章', '総論第7章', '総論第8章', '総論第9章', '各論第1章'];
const it5 = (id, title, o, created, extra = {}) => ({ id, cat: CH5, title, text: `${title}の本文。`, created, updatedAt: created, ...(o == null ? {} : { order: o }), ...extra });
const QQ = (id, title, answer, created) => ({ id, cat: CH5, title, q: '問', answer, created, updatedAt: created });
const ids = list => list.map(x => x.id);
const shuffle = (list, seed) => { const a = list.slice(); let x = seed; for (let i = a.length - 1; i > 0; i--) { x = (x * 9301 + 49297) % 233280; const j = x % (i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
// 第５章を分け直したときの状態：古い項目（前文・第２節）を先に登録し、あとから第１節の項目を登録した
const ch5Items = () => [
  it5('old0', '前文', 1, 100),
  it5('old2', '第２節 価格時点の確定', 4, 101),
  it5('n1', '第１節 冒頭', 2, 200),
  it5('n2', '第１節 Ⅰ 対象確定条件', 3, 201),
  it5('n3', '第３節 冒頭・Ⅰ 価格', 5, 202),
];

Deno.test('並び順：登録順と条文の順が違っても、次に書くページは条文の順で案内する', () => {
  const sorted = srsSortItems(ch5Items(), CHAPS);
  assertEquals(ids(sorted), ['old0', 'n1', 'n2', 'old2', 'n3']);
  const records = { old0: [rec(1, 90)], old2: [rec(2, 90)] };  // 前文と第２節は書いた
  assertEquals(srsNextToWrite(sorted, [CH5], records, 'all').id, 'n1');  // 第１節の途中なので、第１節の項目
});

Deno.test('並び順：問題も、項目の並び → 答えが本文に出てくる位置 → 作成日時の順', () => {
  const items = ch5Items().map(it => ({ ...it, text: 'あいうえおかきくけこ' }));
  const qs = [
    QQ('q2', '第２節 価格時点の確定', 'あい', 10),  // 先に作った問題
    QQ('q1b', '第１節 冒頭', 'かき', 20),
    QQ('q1a', '第１節 冒頭', 'うえ', 30),
    QQ('q1c', '第１節 冒頭', 'うえ', 25),          // 答えの位置が同じなら作成日時の順
    QQ('qx', '消えた項目', 'あ', 1),               // 出典の項目がない問題は最後
  ];
  const sorted = srsSortQuestions(qs, srsSortItems(items, CHAPS), it => it.text);
  assertEquals(ids(sorted), ['q1c', 'q1a', 'q1b', 'q2', 'qx']);
  // 新しい問題も、この順で出る
  const p = plan(sorted.filter(q => q.id !== 'qx'), {}, at(12, 1));
  assertEquals(p.pick.id, 'q1c');
});

Deno.test('並び順：章の順は目次の順。目次にない分類は最後に、分類名の順', () => {
  const items = [
    { id: 'z', cat: 'サンプル', title: '使い方', created: 1 },
    { id: 'c5', cat: CH5, title: '前文', order: 1, created: 2 },
    { id: 'c1', cat: CH1, title: '前文', order: 1, created: 3 },
    { id: 'u', cat: '', title: '未分類の項目', created: 4 },
    { id: 'k1', cat: '各論 第１章 価格に関する鑑定評価', title: '前文', order: 1, created: 0 },
  ];
  assertEquals(ids(srsSortItems(items, CHAPS)), ['c1', 'c5', 'k1', 'u', 'z']);
  assertEquals(srsChapterRank('総論 第１０章 仮', CHAPS), -1);  // 第１章と取り違えない
});

Deno.test('並び順：番号を読み取れないタイトルは、その章の最後に、登録日時の順', () => {
  const items = [it5('a', '古い項目2', null, 50), it5('b', '前文', 1, 300), it5('c', '古い項目1', null, 40), it5('d', '第１節', 2, 301),
    { id: 'n', cat: '総論 第６章 地域分析及び個別分析', title: '前文', order: 1, created: 1 }];
  assertEquals(ids(srsSortItems(items, CHAPS)), ['b', 'd', 'c', 'a', 'n']);
});

Deno.test('並び順：「1件ずつ登録」で追加した項目は、その章の最後に並ぶ', () => {
  const items = ch5Items();
  items.push({ id: 'c1', cat: CH1, title: '前文', order: 1, created: 1 });
  const o = srsNextOrder(items, CH5);
  assertEquals(o, 6);
  items.unshift(it5('add', '自分で足した項目', o, 999));
  assertEquals(ids(srsSortItems(items, CHAPS)), ['c1', 'old0', 'n1', 'n2', 'old2', 'n3', 'add']);
  // 番号のあるタイトルなら、番号の位置に入る
  const withNo = [...items, it5('add2', '第２節 自分で足した項目', srsNextOrder(items, CH5), 1000)];
  assertEquals(ids(srsSortItems(withNo, CHAPS)), ['c1', 'old0', 'n1', 'n2', 'old2', 'add2', 'n3', 'add']);
  // 章に order のある項目がなければ order を付けない（登録日時がいちばん新しいので、章の最後に並ぶ）
  assertEquals(srsNextOrder([it5('a', 'x', null, 1)], CH5), undefined);
  assertEquals(srsNextOrder(items, '総論 第６章'), undefined);
});

// 重要度つきの第５章
const priItems = () => [
  it5('p1', '前文', 1, 1, { priority: 'A' }),
  it5('p2', '第１節 冒頭', 2, 2, { priority: 'C' }),
  it5('p3', '第１節 Ⅰ', 3, 3, { priority: 'B' }),
  it5('p4', '第１節 Ⅱ', 4, 4),                      // 重要度が未設定
  it5('p5', '第２節', 5, 5, { priority: 'C' }),
];

Deno.test('進める範囲：「A・B」のとき、C の項目は次に書くページに出ない', () => {
  // サイドバーの絞り込みは引数にない（どちらを変えても、もう一方は変わらない）
  const sorted = srsSortItems(priItems(), CHAPS), records = { p1: [rec(1, 90)] };
  assertEquals(srsNextToWrite(sorted, [CH5], records, 'AB').id, 'p3');   // C の「第１節 冒頭」をとばす
  assertEquals(srsNextToWrite(sorted, [CH5], records, 'all').id, 'p2');  // 「すべて」なら C も案内する
  assertEquals(srsNextToWrite(sorted, [CH5], {}, 'A').id, 'p1');
  assertEquals(srsNextToWrite(sorted, [CH5], records, 'A').id, 'p4');    // 「Aだけ」でも未設定は案内する
});

Deno.test('進める範囲：重要度が未設定の項目は案内する', () => {
  const sorted = srsSortItems(priItems(), CHAPS), records = { p1: [rec(1, 90)], p3: [rec(2, 90)] };
  assertEquals(srsNextToWrite(sorted, [CH5], records, 'AB').id, 'p4');
});

Deno.test('進める範囲：A・B を全部書いたら、終わりの表示になり、C は案内しない', () => {
  const sorted = srsSortItems(priItems(), CHAPS), records = { p1: [rec(1, 90)], p3: [rec(2, 90)], p4: [rec(3, 90)] };
  assertEquals(srsNextToWrite(sorted, [CH5], records, 'AB'), null);
  assertEquals(srsScopeDoneLabel([CH5], 'AB'), '第５章のA・Bはすべて書きました。範囲や章は設定で変えられます');
  assertEquals(srsScopeDoneLabel([CH5], 'A'), '第５章のAはすべて書きました。範囲や章は設定で変えられます');
  assertEquals(srsScopeDoneLabel([CH5], 'all'), '第５章はすべて書きました。範囲や章は設定で変えられます');
  assertEquals(srsScopeDoneLabel([CH1, CH5], 'AB'), '第１章・第５章のA・Bはすべて書きました。範囲や章は設定で変えられます');
});

Deno.test('進める範囲：C の項目を自分で書いたら、その項目の問題は今日の分に出る', () => {
  const items = priItems(), records = { p1: [rec(1, 90)], p2: [rec(at(12, 1, 9), 70)] };  // C の「第１節 冒頭」を自分で開いて書いた
  const qs = srsSortQuestions([QQ('qa', '前文', '前文', 1), QQ('qc', '第１節 冒頭', '第１節', 2), QQ('qn', '第２節', '第２節', 3)],
    srsSortItems(items, CHAPS), it => it.text);
  const byTitle = new Map(items.map(it => [it.title, it]));
  const written = q => (records[byTitle.get(q.title).id] || []).length > 0;  // index.html の srsIsWritten と同じ（範囲は見ない）
  const p = srsPlan({ questions: qs, qRecords: { qa: [rec(at(12, 1, 8), 100)] }, cfg, now: at(12, 1, 10), groupOf, isWritten: written });
  assertEquals(p.pick.id, 'qc');
  assertEquals(p.total, 2);
});

Deno.test('同期：端末ごとに配列の順が違っていても、並び・次に書くページ・問題の順は同じ', () => {
  const items = [...ch5Items(), { id: 'c1', cat: CH1, title: '前文', order: 1, created: 500 }, it5('x', '古い項目', null, 50)];
  const qs = [QQ('q1', '第１節 冒頭', '第１節', 5), QQ('q2', '前文', '前文', 4), QQ('q3', '第２節 価格時点の確定', '第２節', 3)];
  const records = { old0: [rec(1, 90)] };
  const results = [];
  for (let seed = 1; seed <= 6; seed++) {
    const a = doc({ items: shuffle(items, seed), questions: shuffle(qs, seed + 10) });
    const b = doc({ items: shuffle(items, seed + 20), questions: shuffle(qs, seed + 30) });
    for (const m of [mergeDocs(a, b), mergeDocs(b, a), a, b]) {
      const sorted = srsSortItems(m.items, CHAPS);
      results.push(JSON.stringify([ids(sorted), srsNextToWrite(sorted, [CH5], records, 'AB').id,
        ids(srsSortQuestions(m.questions, sorted, it => it.text))]));
    }
  }
  assertEquals(new Set(results).size, 1);
  assertEquals(JSON.parse(results[0]), [['c1', 'old0', 'n1', 'n2', 'old2', 'n3', 'x'], 'n1', ['q2', 'q1', 'q3']]);
  // order は同期で残る
  assertEquals(mergeDocs(doc({ items }), doc({})).items.find(it => it.id === 'n2').order, 3);
});

// ---------- 並び順：タイトルの番号（節の番号順） ----------
Deno.test('並び順：order がなくても（取り込み直す前でも）、番号の順に並ぶ', () => {
  const items = ch5Items().map(({ order, ...it }) => it);  // order を消す。登録順は 前文・第２節・第１節…
  assertEquals(ids(srsSortItems(items, CHAPS)), ['old0', 'n1', 'n2', 'old2', 'n3']);
  assertEquals(srsNextToWrite(srsSortItems(items, CHAPS), [CH5], { old0: [rec(1, 90)], old2: [rec(2, 90)] }, 'all').id, 'n1');
});

Deno.test('並び順：番号は数値で比べる（10 は 2 より後、ⅩⅠ は Ⅹ より後、全角・半角は同じ）', () => {
  const titles = ['第１０節 十', '第2節 二', '第２節 Ⅹ 十', '第２節 ⅩⅠ 十一', '第２節 Ⅱ 二', '第２節 Ⅱ １０．十', '第２節 Ⅱ ２．二', '前文'];
  const items = titles.map((t, i) => it5('t' + i, t, null, 100 - i));
  assertEquals(srsSortItems(items, CHAPS).map(it => it.title),
    ['前文', '第2節 二', '第２節 Ⅱ 二', '第２節 Ⅱ ２．二', '第２節 Ⅱ １０．十', '第２節 Ⅹ 十', '第２節 ⅩⅠ 十一', '第１０節 十']);
});

Deno.test('並び順：留意事項は、その見出しの下の項目より後。中は ①② → ア・イ の順', () => {
  const titles = [
    '第１節 Ⅰ 対象確定条件〔留意事項〕', '第１節 Ⅰ 対象確定条件 ２．（確認）', '第１節 冒頭〔留意事項〕（意義）', '第１節 Ⅱ 想定上の条件',
    '第１節 Ⅰ 対象確定条件 １．（定義、（１）〜（５）、なお書き）', '第１節 冒頭',
    '第３節 Ⅰ ３．特定価格〔留意事項〕②イ・ウ 民事再生', '第３節 Ⅰ ３．特定価格〔留意事項〕①法令等', '第３節 Ⅰ ３．特定価格〔留意事項〕②ア 証券化',
    '第３節 Ⅰ ４．特殊価格', '第３節 Ⅰ ３．特定価格', '第３節 冒頭・Ⅰ 価格', '第１節 Ⅳ・Ⅴ 条件設定の制限',
  ];
  const items = titles.map((t, i) => it5('t' + i, t, null, i));
  assertEquals(srsSortItems(items, CHAPS).map(it => it.title), [
    '第１節 冒頭', '第１節 冒頭〔留意事項〕（意義）',
    '第１節 Ⅰ 対象確定条件 １．（定義、（１）〜（５）、なお書き）', '第１節 Ⅰ 対象確定条件 ２．（確認）', '第１節 Ⅰ 対象確定条件〔留意事項〕',
    '第１節 Ⅱ 想定上の条件', '第１節 Ⅳ・Ⅴ 条件設定の制限',
    '第３節 冒頭・Ⅰ 価格', '第３節 Ⅰ ３．特定価格',
    '第３節 Ⅰ ３．特定価格〔留意事項〕①法令等', '第３節 Ⅰ ３．特定価格〔留意事項〕②ア 証券化', '第３節 Ⅰ ３．特定価格〔留意事項〕②イ・ウ 民事再生',
    '第３節 Ⅰ ４．特殊価格',
  ]);
});

Deno.test('並び順：〔留意事項〕のすぐ後の（１）（２）と、「１．（２）」の（２）も番号として読む（総論第3章）', () => {
  const titles = [
    '第３節 Ⅱ〔留意事項〕（２）③商業施設・④物流施設', '第３節 Ⅰ〔留意事項〕（２）土壌汚染', '第３節 Ⅰ １．（３）工業地',
    '第３節 Ⅱ〔留意事項〕（２）①住宅・②事務所ビル', '第３節 Ⅰ〔留意事項〕（１）埋蔵文化財', '第３節 Ⅱ〔留意事項〕（１）各用途に共通',
    '第３節 Ⅰ １．（２）商業地', '第３節 冒頭・Ⅰ １．（１）住宅地', '第３節 Ⅱ 建物に関する個別的要因', '第３節 Ⅰ ２．農地・３．林地',
  ];
  const items = titles.map((t, i) => it5('t' + i, t, null, 100 - i));  // order なし・登録順は逆
  assertEquals(srsSortItems(items, CHAPS).map(it => it.title), [
    '第３節 冒頭・Ⅰ １．（１）住宅地', '第３節 Ⅰ １．（２）商業地', '第３節 Ⅰ １．（３）工業地', '第３節 Ⅰ ２．農地・３．林地',
    '第３節 Ⅰ〔留意事項〕（１）埋蔵文化財', '第３節 Ⅰ〔留意事項〕（２）土壌汚染',
    '第３節 Ⅱ 建物に関する個別的要因',
    '第３節 Ⅱ〔留意事項〕（１）各用途に共通', '第３節 Ⅱ〔留意事項〕（２）①住宅・②事務所ビル', '第３節 Ⅱ〔留意事項〕（２）③商業施設・④物流施設',
  ]);
  // 説明の括弧は、これまでどおり読まない
  assertEquals(srsTitleKey('第１節 Ⅰ 対象確定条件 １．（定義、（１）〜（５）、なお書き）'), srsTitleKey('第１節 Ⅰ 対象確定条件 １．'));
  assertEquals(srsTitleKey('第１節 冒頭〔留意事項〕（条件設定の意義・手順）'), srsTitleKey('第１節 冒頭〔留意事項〕'));
});

Deno.test('並び順：番号が同じ項目は order（ファイル内での順番）の順。order と番号が食い違っても番号を優先', () => {
  const items = [it5('a', '第１節 メモ２', 3, 1), it5('b', '第１節 メモ１', 2, 2), it5('c', '前文', 9, 3)];
  assertEquals(ids(srsSortItems(items, CHAPS)), ['c', 'b', 'a']);
});

// 全章ファイル（総論第N章.txt）：順番と登録日時を外してばらばらにしても、ファイルの順（条文の順）に戻ること（番号が同じ項目だけは順番を残す）。
// 新しい章ファイルや、分け直したファイルで番号の読み取りが崩れたら、ここで失敗する
Deno.test('並び順：リポジトリの全章ファイルが、番号の順でファイルの順に並ぶ', async () => {
  const files = [];
  for await (const e of Deno.readDir(root)) if (/^(総論|各論)第\d+章\.txt$/.test(e.name)) files.push(e.name);
  assert(files.length >= 5, '章ファイルが見つからない');
  for (const f of files.sort()) {
    const text = await Deno.readTextFile(new URL(f, root));
    let cat = '';
    const items = [];
    for (const line of text.split(/\r?\n/)) {
      let m;
      if ((m = line.match(/^[#＃]{2}\s*(.+)$/))) items.push({ id: 'i' + items.length, cat, title: m[1].trim(), created: 0 });
      else if ((m = line.match(/^[#＃]\s*(.+)$/))) cat = m[1].trim();
    }
    const expected = items.map(it => it.title);
    assertEquals(srsTitleOrderIssues(expected), [], f);
    // 番号が同じ項目（「Ⅳ ３．（１）①…」と「（１）②…」など。①・ア の段は読まない）は、ファイル内の順番（order）で並ぶ（1.12）。
    // そうした項目にだけ order を付け、ほかの項目は番号だけで元の順に戻ることを確かめる
    const keyOf = it => JSON.stringify(srsTitleKey(it.title));
    const count = new Map();
    for (const it of items) count.set(keyOf(it), (count.get(keyOf(it)) || 0) + 1);
    items.forEach((it, i) => { if (count.get(keyOf(it)) > 1) it.order = i + 1; });
    for (let seed = 1; seed <= 3; seed++) {
      const mixed = shuffle(items, seed).map((it, i) => ({ ...it, created: 1000 - i }));  // 登録順もばらばら
      assertEquals(srsSortItems(mixed, CHAPS).map(it => it.title), expected, f);
    }
  }
});

Deno.test('並び順：番号の順とファイルの順が違う見出しを見つける', () => {
  assertEquals(srsTitleOrderIssues(['前文', '第２節 二', '第１節 一', '第３節 三']), ['第１節 一']);
  assertEquals(srsTitleOrderIssues(['前文', '第１節 一', '第１節 一の続き', '第２節 二']), []);  // 番号が同じなのは問題にしない
  assertEquals(srsTitleKey('メモ'), [Infinity]);
});

// ---------- テスト用の日付送り：その日に復習に出る問題 ----------
Deno.test('日付送り：日付を進めると、期限が来た日から復習に出る（今日の分の数も変わる）', () => {
  const qs = [Q('q1', 'A'), Q('q2', 'A')];
  const rs = { q1: [rec(at(12, 1, 10), 100)], q2: [rec(at(12, 1, 10, 5), 100)] };  // 12/1 に2問とも Good
  const due = srsDayStart(+srsReplay(rs.q1, cfg).due);
  const dayMs = 864e5, base = at(12, 1, 12);
  let first = null;
  for (let d = 1; d <= 60 && first === null; d++) {
    const now = base + d * dayMs;  // 「＋1日」を d 回押したときの今
    const list = srsDueToday({ questions: qs, qRecords: rs, cfg, now });
    if (list.length) first = { d, now, list };
    else assertEquals(plan(qs, rs, now).dueCount, 0);
  }
  assert(first, '60日以内に期限が来ない');
  assertEquals(srsDayStart(first.now), due);  // 期限の日にはじめて出る
  assertEquals(first.list.map(x => [x.q.id, x.done]), [['q1', false], ['q2', false]]);
  const p = plan(qs, rs, first.now);
  assertEquals(p.dueCount, 2);
  assertEquals(srsProgressLabel(p), '今日の分 0 / 2');
  // その日に1問解くと、解いた印が付き、今日の分の数が進む
  rs.q1.push(rec(first.now + 60e3, 100));
  assertEquals(srsDueToday({ questions: qs, qRecords: rs, cfg, now: first.now + 120e3 }).map(x => x.done), [true, false]);
  assertEquals(srsProgressLabel(plan(qs, rs, first.now + 120e3)), '今日の分 1 / 2');
});
