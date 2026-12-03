"""過去問データ（kakomon/*.json）を作るための共通の処理。

PDF は kakomon/pdf/ に置く（.gitignore 済み。リポジトリには入れない）。
PDF の読み取りは tools/pdf_lines.py を使う（pypdf が必要）。

- 問題の PDF → 問題・肢（parse_exam）
- 正解の PDF → 問題番号 → 正解番号（parse_answers）
- 鑑定評価基準・運用上の留意事項の PDF → 原文（Doc）。肢の根拠の原文は、始まりと終わりの語句を指定して切り出す（手で書き写さない）
- 正誤の決め方と検証（build・validate）
"""
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PDF = ROOT / 'kakomon' / 'pdf'
KANA = 'イロハニホヘト'
ZEN = str.maketrans('０１２３４５６７８９', '0123456789')


def pdf_lines(path):
    """[(ページ, x, 行の文字)]。pdf_lines.py の結果"""
    with tempfile.NamedTemporaryFile(suffix='.json') as f:
        subprocess.run([sys.executable, str(ROOT / 'tools' / 'pdf_lines.py'), str(path), f.name], check=True)
        return [(p, x, t) for p, x, t, _ in json.load(open(f.name))]


def join(lines):
    """PDF の折り返しをつなぐ。日本語の文字どうしの間の空白（PDF の都合で入ったもの）は取り除く"""
    s = ''.join(t.strip() for t in lines)
    return re.sub(r'(?<=[^\x00-\x7f]) +(?=[^\x00-\x7f])', '', s)


# ---------- 問題 ----------
Q_HEAD = re.compile(r'^〔問題\s*(\d+)〕\s*(.*)$')
OPT = re.compile(r'^\((\d)\)\s*(.*)$')
STMT_KANA = re.compile(rf'^([{KANA}])\s+(.*)$')
FOOTER = re.compile(r'^-\s*\d+\s*-$')


def parse_exam(path):
    """問題の PDF → [{no, lead, kind:(1)..(5) か イ.. の並び, items:[(key, text)], options:[(n, text)]}]"""
    qs, cur = [], None
    for page, x, t in pdf_lines(path):
        if page == 1 or FOOTER.match(t.strip()):
            continue  # 表紙・ページ番号
        m = Q_HEAD.match(t)
        if m:
            cur = {'no': int(m.group(1)), 'lead': [m.group(2)], 'blocks': []}
            qs.append(cur)
            continue
        if cur is None:
            continue
        m = OPT.match(t) or STMT_KANA.match(t)
        if m:
            cur['blocks'].append([m.group(1), [m.group(2)]])
        elif cur['blocks']:
            cur['blocks'][-1][1].append(t)
        else:
            cur['lead'].append(t)
    out = []
    for q in qs:
        lead = join(q['lead'])
        kana = [(k, join(v)) for k, v in q['blocks'] if k in KANA]
        nums = [(int(k), join(v)) for k, v in q['blocks'] if k not in KANA]
        out.append({'no': q['no'], 'lead': lead, 'kana': kana, 'nums': nums})
    return out


def parse_answers(path):
    """正解の PDF → {問題番号: 正解番号}"""
    ans = {}
    for _, _, t in pdf_lines(path):
        for no, a in re.findall(r'問\s*題\s*([0-9０-９]+)\s*\((\d)\)', t):
            ans[int(no.translate(ZEN))] = int(a)
    return ans


def qtype(q):
    if '空欄' in q['lead']:
        return 'blank'
    if '計算' in q['lead'] or '数値' in q['lead']:
        return 'calc'
    return 'combo' if q['kana'] else 'single'


def ask_of(lead):
    """問題文から「誤っているもの」「正しいもの」と、「すべて掲げた組合せ」か"""
    wrong, right = '誤っているもの' in lead, '正しいもの' in lead
    if wrong == right:
        raise ValueError('「誤っているもの」「正しいもの」が決まりません: ' + lead)
    return ('誤っているもの' if wrong else '正しいもの'), 'すべて掲げた組合せ' in lead


def combo_sets(nums):
    """組合せの選択肢 → {番号: {イ, ロ}}"""
    return {n: set(re.findall(rf'[{KANA}]', t)) for n, t in nums}


# ---------- 原文（基準・留意事項） ----------
HEAD_MARK = re.compile(r'^([ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]|[０-９0-9]+．(?!まで|から)|（[０-９0-9]+）|[①-⑳]|（[ア-ン]）|[アイウエオカキクケコサシスセソ](?=[^ァ-ヶー\s])|第[０-９0-9]+[章節]|総論$|各論$)')


class Doc:
    """基準・留意事項の原文。行頭が番号・見出しの行の前でだけ改行し、ほかの折り返しはつなぐ。
    位置ごとに、章（cat）と節（sec）を覚えておく"""

    def __init__(self, path, kind, toc_pages):
        self.kind = kind  # '基準' / '留意事項'
        parts, marks = [], []
        part = chap = sec = ''
        pos = 0
        prev_head = head_para = False
        para = ''
        for page, x, t in pdf_lines(path):
            t = t.strip()
            if page in toc_pages or page == 1 or FOOTER.match(t) or not t:
                continue
            head = t.replace(' ', '')
            if kind == '基準':
                if head in ('総論', '各論'):
                    part = head
                    continue
                # 「第１節から第８節で述べた手順を…」のような本文の行は見出しにしない
                not_head = r'(から|及び|又は|並びに|に|の|で|と|、|[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ（])'
                m = re.match(r'^第([０-９0-9]+)章(.*)$', head)
                if m and '。' not in head and len(head) < 40 and not re.match(not_head, m.group(2)):
                    chap, sec = f'{part} 第{m.group(1)}章', ''
                m = re.match(r'^第([０-９0-9]+)節(.*)$', head)
                if m and '。' not in head and len(head) < 45 and not re.match(not_head, m.group(2)):
                    sec = f'第{m.group(1)}節'
            else:
                m = re.match(r'^[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]「(総論|各論)第([０-９0-9]+)章', head)
                if m:
                    chap, sec = f'{m.group(1)} 第{m.group(2)}章', '〔留意事項〕'
                m = re.match(r'^([０-９0-9]+．.*について)$', head)
                if m and chap:
                    sec = '〔留意事項〕' + m.group(1)
            is_head = bool(HEAD_MARK.match(t))
            sep = '\n' if parts and (is_head or prev_head) else ''
            para = t if sep or not parts else para + t  # 改行してからの文字（見出しの判定用）
            # 見出しだけの行の後も改行する：番号で始まり句点がなく、短いか「〜について」で終わるもの（2行にわたる見出しを含む）
            if sep or not parts:
                head_para = is_head
            prev_head = head_para and '。' not in para and (len(para.replace(' ', '')) < 32 or para.endswith('について'))
            # 「ア 未竣工…」「Ⅰ 価格」のように、行頭の番号（Ⅰ・ア）の後に空白を入れる（本文ファイルと同じ書き方）。いったん \x01 にしておく
            t = re.sub(r'^([ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+|[アイウエオカキクケコ](?=[^ァ-ヶー\s]))\s*', '\\1\x01', t)
            piece = sep + t
            marks.append((pos + len(sep), chap, sec))
            parts.append(piece)
            pos += len(piece)
        raw = ''.join(parts)
        # 日本語の文字どうしの間の空白（PDF の都合）を除く。位置がずれないように、除いた後の文字列で位置を取り直す
        self.text, self.marks = '', []
        mi = 0
        keep = []
        for i, c in enumerate(raw):
            # 日本語の文字どうし、日本語と数字の間の空白（「東京 23 区」→「東京23区」）
            jp = lambda ch: ord(ch) > 0x7f
            if c == ' ' and 0 < i < len(raw) - 1 and (jp(raw[i - 1]) or raw[i - 1].isdigit()) and (jp(raw[i + 1]) or raw[i + 1].isdigit()) and (jp(raw[i - 1]) or jp(raw[i + 1])):
                continue
            while mi < len(marks) and marks[mi][0] <= i:
                self.marks.append((len(keep), marks[mi][1], marks[mi][2]))
                mi += 1
            keep.append(c)
        self.text = ''.join(keep).replace('\x01', ' ')

    def sentence(self, phrase, after=None):
        base = self.text.index(after) if after else 0
        if not after and self.text.count(phrase) != 1:
            raise ValueError(f'{self.kind}：語句が1か所に決まりません: {phrase}（{self.text.count(phrase)}か所）')
        i = self.text.index(phrase, base)
        # 段落（改行から改行まで）を、かっこの外の「。」で文に区切り、語句を含む文を選ぶ（かっこの中の「。」では区切らない）
        ps = self.text.rfind('\n', 0, i) + 1
        pe = self.text.find('\n', i)
        pe = len(self.text) if pe < 0 else pe
        bounds, depth = [ps], 0
        for j in range(ps, pe):
            c = self.text[j]
            if c in '（(':
                depth += 1
            elif c in '）)':
                depth = max(depth - 1, 0)
            elif c == '。' and depth == 0:
                bounds.append(j + 1)
        if bounds[-1] < pe:
            bounds.append(pe)
        s = max(b for b in bounds if b <= i)
        e = min((b for b in bounds if b >= i + len(phrase)), default=None)
        if e is None:
            raise ValueError(f'{self.kind}：文の終わりが見つかりません: {phrase}')
        cat, sec = self.where(s)
        return {'cat': cat, 'sec': sec, 'text': self.text[s:e]}

    def where(self, pos):
        cat = sec = ''
        for p, c, s in self.marks:
            if p > pos:
                break
            cat, sec = c, s
        return cat, sec

    def cut(self, start, end, after=None):
        """start から end までを切り出す。start が複数あるときは after の後ろから探す。
        start が '' のときは、end の語句を含む1文（前の「。」か改行の後から、次の「。」まで）を切り出す"""
        if start == '':
            return self.sentence(end, after)
        base = 0
        if after:
            if self.text.count(after) != 1:
                raise ValueError(f'{self.kind}：after が1か所に決まりません: {after}（{self.text.count(after)}か所）')
            base = self.text.index(after)
        elif self.text.count(start) != 1:
            raise ValueError(f'{self.kind}：始まりが1か所に決まりません: {start}（{self.text.count(start)}か所）')
        s = self.text.index(start, base)
        e = self.text.find(end, s)
        if e < 0:
            raise ValueError(f'{self.kind}：終わりが見つかりません: {start} … {end}')
        cat, sec = self.where(s)
        return {'cat': cat, 'sec': sec, 'text': self.text[s:e + len(end)]}


# ---------- 組み立てと検証 ----------
SRC_ERRORS = []  # 原文を切り出せなかった肢


def build(exam_id, subject, source, qs, answers, src, notes, docs):
    """src: {肢ID: cut_src の spec または ('その他', 説明)}。notes: {肢ID: メモ}"""
    out = {'exam': exam_id, 'subject': subject, 'source': source, 'questions': []}
    for q in qs:
        t = qtype(q)
        rec = {'no': q['no'], 'type': t, 'lead': q['lead'], 'answer': answers.get(q['no'])}
        if t in ('blank', 'calc'):
            rec['choices'] = [f'({n}) {s}' for n, s in q['nums']]
            rec['stmts'] = []
            out['questions'].append(rec)
            continue
        ask, every = ask_of(q['lead'])
        rec['ask'] = ask + ('をすべて掲げた組合せ' if t == 'combo' and every else '')
        items = q['nums'] if t == 'single' else q['kana']
        picked = set()
        fixed = True
        if t == 'single':
            picked = {str(rec['answer'])}
        else:
            if every:
                picked = combo_sets(q['nums']).get(rec['answer'], set())
            else:
                fixed = False
        rec['choices'] = [f'({n}) {s}' for n, s in q['nums']] if t == 'combo' else []
        rec['stmts'] = []
        for key, text in items:
            key = str(key)
            sid = f'{exam_id}-{subject_code(subject)}-{q["no"]:02d}-{key}'
            hit = key in picked
            ok = (not hit) if ask == '誤っているもの' else hit
            st = {'id': sid, 'key': key, 'text': text, 'ok': ok if fixed else None, 'fixed': fixed}
            spec = src.get(sid)
            if spec is None:
                st['src'] = None
            elif isinstance(spec, tuple) and spec[0] == 'その他':
                st['src'] = {'cat': 'その他', 'sec': '', 'text': spec[1] if len(spec) > 1 else ''}
            else:
                try:
                    st['src'] = cut_src(docs, spec)
                except ValueError as e:  # 切り出せなかった肢は src なしにして、最後にまとめて知らせる
                    st['src'] = None
                    SRC_ERRORS.append(f'{sid}: {e}')
            st['checked'] = False
            st['note'] = notes.get(sid, '')
            rec['stmts'].append(st)
        out['questions'].append(rec)
    return out


def cut_row(docs, sp):
    """表の1行：{'doc': 'K', 'row': 項目名, 'start': 定義の始まり, 'end': 定義の終わり, 'drop': 取り除く文字, 'rowPdf': …}
    PDF の表は「項目名」「定義」が続けて取り出され、縦書きの欄名（運営収益など）の1文字が
    定義の途中に混じることがある。混じった文字は drop で指定して取り除く。
    出力は「項目名：定義」。項目名が定義の直前にあることを確かめる"""
    doc = docs[sp['doc']]
    got = doc.cut(sp['start'], sp['end'], sp.get('after'))
    s = doc.text.index(sp['start'], doc.text.index(sp['after']) if sp.get('after') else 0)
    shown = sp.get('rowPdf', sp['row'])  # PDF で定義の直前に出る形（項目名が2行に分かれるときは前半）
    if doc.text[s - len(shown):s] != shown:
        raise ValueError(f'{doc.kind}：表の項目名「{shown}」が定義の直前にありません')
    text = got['text']
    for ch in sp.get('drop', ''):
        if text.count(ch) < 1:
            raise ValueError(f'{doc.kind}：取り除く文字「{ch}」が定義にありません')
        text = text.replace(ch, '', 1)
    return {'cat': got['cat'], 'sec': got['sec'], 'text': sp['row'] + '：' + text}


def cut_src(docs, spec):
    """spec: ('K'|'R', 始まり, 終わり[, after]) か、表の1行（dict。cut_row）か、そのリスト
    （離れた2か所以上を根拠にするとき。改行でつなぐ）"""
    specs = spec if isinstance(spec, list) else [spec]
    parts = [cut_row(docs, sp) if isinstance(sp, dict) else
             docs[sp[0]].cut(sp[1], sp[2], sp[3] if len(sp) > 3 else None) for sp in specs]
    first = parts[0]
    return {'cat': first['cat'], 'sec': first['sec'], 'text': '\n'.join(p['text'] for p in parts)}


def subject_code(subject):
    return {'鑑定理論': 'riron', '行政法規': 'hoki'}[subject]


def validate(data, qs, expected=40):
    """検証の結果を表示する。問題があれば False"""
    ok = True
    def bad(msg):
        nonlocal ok
        ok = False
        print('  ✗', msg)
    qn = [q['no'] for q in data['questions']]
    print(f'問題の数：{len(qn)}（{expected}問のはず）')
    if qn != list(range(1, expected + 1)):
        bad(f'問題番号がそろっていない: {qn}')
    by = {q['no']: q for q in qs}
    for q in data['questions']:
        n, t = q['no'], q['type']
        if q['answer'] is None:
            bad(f'問{n}: 正解番号がない')
        if t in ('blank', 'calc'):
            if len(q['choices']) != 5:
                bad(f'問{n}: 選択肢が5つでない')
            continue
        st = q['stmts']
        if t == 'single':
            if [s['key'] for s in st] != ['1', '2', '3', '4', '5']:
                bad(f'問{n}: 肢が (1)〜(5) の5つでない')
            wrong = [s for s in st if s['ok'] is False]
            right = [s for s in st if s['ok'] is True]
            want_one = wrong if q['ask'] == '誤っているもの' else right
            if len(want_one) != 1:
                bad(f'問{n}: 「{q["ask"]}」に当たる肢が1つでない')
        else:
            # 問題文の「イからホまで」と肢の数
            m = re.search(rf'([{KANA}])から([{KANA}])まで', q['lead'])
            want = KANA[:KANA.index(m.group(2)) + 1] if m else None
            if want and ''.join(s['key'] for s in st) != want:
                bad(f'問{n}: 肢が {want} でない（{"".join(s["key"] for s in st)}）')
            sets = combo_sets(by[n]['nums'])
            if len(sets) != 5:
                bad(f'問{n}: 組合せの選択肢が5つでない')
            if q['answer'] not in sets:
                bad(f'問{n}: 正解の組合せがない')
            elif 'すべて' in q['ask']:
                # 正解の組合せが、決めた正誤と一致し、ほかの組合せとは一致しないこと
                target = {s['key'] for s in st if s['ok'] is (q['ask'].startswith('誤') is False)}
                if sets[q['answer']] != target:
                    bad(f'問{n}: 正解の組合せと正誤が合わない')
                if sum(1 for v in sets.values() if v == target) != 1:
                    bad(f'問{n}: 同じ組合せの選択肢が複数ある')
        for s in st:
            if not s['src']:
                bad(f'{s["id"]}: src がない')
    for e in SRC_ERRORS:
        bad('原文の切り出し：' + e)
    return ok
