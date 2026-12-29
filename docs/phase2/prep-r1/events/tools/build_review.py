# -*- coding: utf-8 -*-
"""Build the Room C candidate files.

usage: python -I build_review.py <kickoff package folder> <output folder>
Reads only the named kickoff inputs, after checking their pinned SHA-256.
"""
import collections, csv, hashlib, io, json, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import xlsx_read, xlsx_write  # noqa: E402
from actions import ACTIONS  # noqa: E402
from model import *  # noqa: E402,F403
from model import FIELDS, LETTER, MATRIX, NOT_OPEN_BEFORE, QUESTIONS, ROLES, ROW_ZH, SOURCES, STATUSES, VERBS, ZH  # noqa: E402
import model  # noqa: E402

pkg, out = sys.argv[1], sys.argv[2]
lock = {r['path']: r['sha256'] for r in json.load(open(os.path.join(pkg, 'SOURCE-LOCK.json'), encoding='utf-8'))['records']}
used = sorted({s[0] for s in SOURCES.values() if s[0].startswith('inputs/')} | {'inputs/events/permissions-summary.md', 'inputs/events/OWNER-EVENTS-START.md'})
for u in used:
    assert hashlib.sha256(open(os.path.join(pkg, u), 'rb').read()).hexdigest() == lock[u], 'PIN ' + u

csv_path = os.path.join(pkg, 'inputs/events/EVENTS-BY-PAGE.csv')
raw = open(csv_path, encoding='utf-8-sig', newline='').read()
SRC = list(csv.DictReader(io.StringIO(raw)))
wb = xlsx_read.load(os.path.join(pkg, 'inputs/events/permissions-initial.xlsx'))
fill = {}
for n, d in xlsx_read.rows(wb['權限回填']).items():
    if n >= 8 and d.get('K'):
        fill[d['K']] = (n, d)
eng = xlsx_read.rows(wb['工程原表'])
heads = list(SRC[0].keys())
cols = [xlsx_write.col(i) for i in range(1, len(heads) + 1)]
drift = []
for i, r in enumerate(SRC, 2):
    for h, c in zip(heads, cols):
        if (eng[i].get(c) or '') != r[h]:
            drift.append((i, h))
assert len(SRC) == 372 and len(fill) == 372 and {r['event_row_id'] for r in SRC} == set(fill)
acts = [r for r in SRC if r['row_type'] == 'ACTION']
assert {r['event_row_id'] for r in acts} == set(ACTIONS), 'action spec mismatch'

XZH = {'Export': '匯出', 'Calculate': '重算／AI 計算', 'GenerateDocument': '產生文件', 'Receive': '收貨', 'SendPO': '發出採購單',
       'CreatePO': '建立採購單', 'Validate': '驗證／預覽', 'AdjustStock': '庫存調整', 'Complete': '標示完成', 'ReleaseHold': '解除暫停',
       'AllocatePO': 'PO 分配', 'AcknowledgeLocal': '知道結果（本機）', 'Sync': '同步', 'Diagnose': '診斷', 'Undo': '復原'}
OLDR = {'營運專員': 'OPS', '採購': 'PUR', '船務': 'SHIP', '營運長': 'COO', '管理員': 'ADMIN'}
ROWSRC = {r: 'IMG-%s%s' % (r, 'E' if r in ('R4', 'R5', 'R6', 'R7') else '') for r in MATRIX}


def cell(value, status, src, conf, reason, q=()):
    return dict(value=value, status=status, src=list(dict.fromkeys(src)), conf=conf, reason=reason, q=list(q))


def names(rs):
    rs = [r for r in ROLES if r in set(rs)]
    return '全部 10 個角色（%s）' % '、'.join(ZH[r] for r in rs) if len(rs) == 10 else '、'.join(ZH[r] for r in rs)


def build_action(r):
    a = ACTIONS[r['event_row_id']]
    old = fill[r['event_row_id']][1]
    if a.get('nbr'):
        c = {f: cell('NOT_BUSINESS_REVIEW', 'NOT_BUSINESS_REVIEW', ['CSV'], 'NONE', a['nbr'] + '不足以判斷業務權限，不強填。') for f in FIELDS}
        return a, c, ''
    row, vs = a['row'], a['v']
    who = a.get('who')
    if who is None:
        who = [(v, [x for x in ROLES if LETTER.get(v) in MATRIX[row][x]]) for v in vs]
    rs = a.get('rs', 'CONFIRMED')
    conf = a.get('rc', {'CONFIRMED': 'HIGH', 'PROPOSED': 'MEDIUM', 'CONFLICT': 'LOW', 'UNKNOWN': 'LOW'}[rs])
    rr = a.get('rr') or '%s 的工作流程點名此頁或此操作，角色欄列出這些角色。' % ROW_ZH[row]
    src = ([ROWSRC[row]] if row else []) + a.get('rsrc', [])
    note = ''
    od = old.get('D')
    if od:
        if od.startswith('所有角色'):
            note = '舊初填：所有角色（含管理員）不允許。'
            if 'WB-APPR' not in src:
                src.append('WB-APPR')
        else:
            o = {OLDR[x] for x in od.split('、')}
            n = {x for _, l in who for x in l}
            gone, came = [x for x in ROLES if x in o - n], [x for x in ROLES if x in n - o - NOT_OPEN_BEFORE]
            opened = [x for x in ROLES if x in (n - o) & NOT_OPEN_BEFORE]
            if gone:
                note += '舊初填含%s，本候選未列。' % names(gone)
            if came:
                note += '本候選新增%s，舊初填未給。' % names(came)
            if opened:
                note += '新圖列出先前未開放的%s。' % names(opened)
            if (gone or came) and rs == 'CONFIRMED':
                rs, conf = 'PROPOSED', 'MEDIUM'
                rr += '依較新的 Owner 圖採用，與舊初填不同。'
                src.append('WB-ROLE')
    lines = []
    single = len(who) == 1
    for v, l in who:
        t = names(l) if l else '待定'
        lines.append(t if single else '%s：%s' % (v, t))
    val = '\n'.join(lines) if lines else '待定：沒有來源指名角色'
    if rs == 'CONFLICT':
        val = '來源衝突，暫列候選：\n' + val if lines else val
    q = a.get('q', [])
    c = {'owner_role': cell(val, rs, src + ['CSV'], conf, rr + (' ' + note if note else ''), q)}
    es = a.get('es') or {'CONFIRMED': 'CONFIRMED', 'PROPOSED': 'PROPOSED', 'CONFLICT': 'CONFLICT', 'UNKNOWN': 'UNKNOWN'}[rs]
    word = {'CONFIRMED': '允許（限左列角色，待驗收）', 'PROPOSED': '候選允許（限左列角色，待驗收）',
            'CONFLICT': '待 Owner 決定；決定前不開放，但不是最終拒絕', 'UNKNOWN': '待定；沒有足夠來源'}[es]
    el = ['%s：%s' % (v, word) for v in vs]
    if a.get('x'):
        el.append('%s：%s' % (XZH[a['x']], word if not vs else '來源沒有這個動詞，須另行確認'))
    er = a.get('er') or ('角色圖在同一列明列此動詞。' if es == 'CONFIRMED' else '動詞由角色圖的列別與本操作對照推定；不外推到其他動詞。')
    if a.get('comp'):
        er += ' 複合事件：' + a['comp'] + '。'
    c['owner_allowed_action'] = cell('\n'.join(el), es, src + ['CSV'], {'CONFIRMED': 'HIGH', 'PROPOSED': 'MEDIUM'}.get(es, 'LOW') if conf != 'LOW' else 'LOW', er, q)
    c['owner_company_site_warehouse_scope'] = model.scope_cell(a['sc'])
    fs = a.get('fs', 'PROPOSED')
    ro = a['f'].startswith('唯讀')
    if ro:
        fs = 'PROPOSED'
    c['owner_editable_fields'] = cell(a['f'], fs, a.get('fsrc') or ['CSV'] + ([ROWSRC[row]] if row else []),
                                      {'CONFIRMED': 'HIGH', 'PROPOSED': 'MEDIUM'}.get(fs, 'LOW'),
                                      a.get('fr') or '本操作為查詢；讀取權不外推到寫入、匯出或核准。', q if fs in ('CONFLICT', 'UNKNOWN') else [])
    ap = a.get('ap', 'unk')
    c['owner_approval'] = model.approval_cell(ap)
    c['owner_sod'] = model.sod_cell(a.get('so', 'unk'))
    return a, c, note


def build_group(r):
    k, d, w = r['kind'], r['kind_detail'], r['reaches_write']
    unk = int(r['unknown_count'] or 0)
    if unk:
        why, fu = '有 %d 個控制尚未查出實際行為。' % unk, 'ENGINEERING_TRACE'
    elif 'NAVIGATION' in d or 'EXTERNAL_LINK' in d:
        why, fu = '只做頁面跳轉或外部連結；能看到選單不代表有目標頁權限。', 'NONE'
    elif k in ('Approve', 'Save', 'Confirm', 'Create', 'Import', 'Ready', 'Submit') :
        why, fu = '標籤像業務動作，但工程未找到寫入，也未對到業務事件；不可只憑按鈕文字授權。', 'LINK_TO_ACTION'
    elif k == 'Cancel':
        why, fu = '多為關閉視窗或清除條件；工程未找到寫入，不等於取消或刪除單據。', 'LINK_TO_ACTION' if 'STORAGE' in d else 'NONE'
    elif k == 'Export':
        why, fu = '匯出或範本下載；沒有匯出權的來源，也未對到業務事件。', 'LINK_TO_ACTION'
    elif 'STORAGE' in d or 'storage' in w:
        why, fu = '只改瀏覽器暫存，不影響其他人看到的資料。', 'NONE'
    elif k in ('Load', 'Refresh', 'Retry') or 'RERENDER_READ' in d:
        why, fu = '畫面重讀，跟隨頁面讀取權，不另定權限。', 'NONE'
    else:
        why, fu = '純畫面操作，例如展開、篩選或切換。', 'NONE'
    return fu, {f: cell('NOT_BUSINESS_REVIEW', 'NOT_BUSINESS_REVIEW', ['CSV'], 'NONE', '工程控制分組。' + why + '不強填業務權限。') for f in FIELDS}


HEAD = ['event_row_id', 'row_type', 'page_id', 'page', 'page_nav_label', 'page_group', 'page_zh', 'action_name_zh', 'readable_action_name',
        'source_csv_line', 'source_workbook_row', 'source_row_sha256', 'governing_role_row', 'permission_verbs', 'operations_without_source_verb',
        'compound_event', 'compound_note', 'employee_scenario', 'older_draft_difference', 'engineering_follow_up']
for f in FIELDS:
    HEAD += [f] + [f + '__' + s for s in ('status', 'sources', 'confidence', 'reason', 'questions')]
HEAD += ['owner_acceptance', 'codex_acceptance', 'allowed_to_apply']
rows, cells = [], []
for i, r in enumerate(SRC, 2):
    n, d = fill[r['event_row_id']]
    base = {k: r[k] for k in HEAD[:6]}
    base.update(page_zh=d['B'], action_name_zh=d['C'], readable_action_name=r['readable_action_name'], source_csv_line=i, source_workbook_row=n,
                source_row_sha256=hashlib.sha256(json.dumps([r[h] for h in heads], ensure_ascii=False, separators=(',', ':')).encode()).hexdigest())
    if r['row_type'] == 'ACTION':
        a, c, note = build_action(r)
        base.update(governing_role_row=ROW_ZH.get(a['row'], '無對應列'), permission_verbs=';'.join(a['v']), operations_without_source_verb=a.get('x', ''),
                    compound_event='YES' if a.get('comp') else 'NO', compound_note=a.get('comp', ''), employee_scenario=a.get('s', ''),
                    older_draft_difference=note, engineering_follow_up='ENGINEERING_TRACE' if (r['unknown_count'] or '0') != '0' or 'UNKNOWN' in r['reaches_write'] else 'NONE')
    else:
        fu, c = build_group(r)
        base.update(governing_role_row='', permission_verbs='', operations_without_source_verb='', compound_event='NO', compound_note='',
                    employee_scenario='', older_draft_difference='', engineering_follow_up=fu)
    for f in FIELDS:
        x = c[f]
        base[f] = x['value']
        base[f + '__status'], base[f + '__sources'] = x['status'], ';'.join(x['src'])
        base[f + '__confidence'], base[f + '__reason'], base[f + '__questions'] = x['conf'], x['reason'], ';'.join(x['q'])
        loc = []
        for s in x['src']:
            p, l, _, _ = SOURCES[s]
            if s == 'CSV':
                l = '第 %d 行；%s 工程原表!A%d:AM%d' % (i, 'permissions-initial.xlsx', i, i)
            elif s.startswith('WB-'):
                l = '權限回填!D%d:I%d；%s' % (n, n, l)
            loc.append('%s：%s %s' % (s, p, l))
        cells.append([r['event_row_id'], f, x['value'], x['status'], x['conf'], x['reason'], '\n'.join(loc), ';'.join(x['q'])])
    base.update(owner_acceptance='', codex_acceptance='', allowed_to_apply='FALSE')
    rows.append(base)


def dump(name, head, data):
    with open(os.path.join(out, name), 'w', encoding='utf-8-sig', newline='') as fh:
        w = csv.writer(fh, lineterminator='\n')
        w.writerow(head)
        w.writerows(data)


dump('EVENT-REVIEW.csv', HEAD, [[b[h] for h in HEAD] for b in rows])
CH = ['event_row_id', 'field', 'candidate_value', 'status', 'confidence', 'reason', 'source_locations', 'questions']
dump('CELL-REVIEW.csv', CH, cells)
dump('SOURCES.csv', ['source_id', 'file', 'location', 'authority', 'content', 'file_sha256'],
     [[k, v[0], v[1], v[2], v[3], lock.get(v[0]) or hashlib.sha256(open(os.path.join(pkg, v[0]), 'rb').read()).hexdigest()] for k, v in SOURCES.items()])

# ---- statistics --------------------------------------------------------------
st = collections.Counter((b['row_type'], f, b[f + '__status']) for b in rows for f in FIELDS)
qhit = collections.OrderedDict((q, [b['event_row_id'] for b in rows if any(q in b[f + '__questions'].split(';') for f in FIELDS)]) for q in QUESTIONS)
pages = collections.OrderedDict()
for b in rows:
    pages.setdefault((b['page'], b['page_zh']), []).append(b)
stats = {
    'ids': len(rows), 'uniqueIds': len({b['event_row_id'] for b in rows}), 'actions': len(acts), 'controlGroups': len(rows) - len(acts),
    'cells': len(cells), 'uniqueControlIds': len({c for r in SRC for c in r['control_ids'].split(';') if c}),
    'controlReferences': sum(int(r['control_count'] or 0) for r in SRC), 'unknownControls': sum(int(r['unknown_count'] or 0) for r in SRC),
    'csvVsWorkbookDrift': len(drift), 'oldDraftFilledCells': sum(1 for n, d in fill.values() for c in 'DEFGHI' if d.get(c)),
    'compoundActions': sum(b['compound_event'] == 'YES' for b in rows),
    'actionCellStatus': {f: {s: st[('ACTION', f, s)] for s in STATUSES} for f in FIELDS},
    'actionStatusTotals': {s: sum(st[('ACTION', f, s)] for f in FIELDS) for s in STATUSES},
    'groupStatusTotals': {s: sum(st[('UNLINKED_CONTROL_GROUP', f, s)] for f in FIELDS) for s in STATUSES},
    'engineeringFollowUp': dict(collections.Counter(b['row_type'] + ':' + b['engineering_follow_up'] for b in rows)),
    'questions': {q: len(v) for q, v in qhit.items()},
    'actionsWithAnyQuestionExceptQ4': len({i for q, v in qhit.items() if q != 'Q4' for i in v}),
    'olderDraftDifference': sum(bool(b['older_draft_difference']) for b in rows),
}
json.dump(stats, open(os.path.join(out, 'STATS.json'), 'w', encoding='utf-8', newline='\n'), ensure_ascii=False, indent=1)

# ---- coverage ----------------------------------------------------------------
L = {'CONFIRMED': '確', 'PROPOSED': '候', 'CONFLICT': '衝', 'UNKNOWN': '未', 'NOT_BUSINESS_REVIEW': '工'}
FZ = ['角色', '動作', '範圍', '欄位', '審批', '分離']
md = ['# 覆蓋率與來源對照', '',
      '372 個穩定 ID 全數列出，沒有新增、改名或刪除。這是 AI 候選覆核，Owner 與 Codex 驗收欄全部空白，可套用全部為 FALSE。', '',
      '## 總數', '', '| 項目 | 數量 | 計數方式 |', '|---|---:|---|',
      '| 穩定 ID | %d（不重複 %d） | EVENTS-BY-PAGE.csv 每列一個 |' % (stats['ids'], stats['uniqueIds']),
      '| 業務動作 | %d | row_type = ACTION |' % stats['actions'], '| 工程控制分組 | %d | row_type = UNLINKED_CONTROL_GROUP |' % stats['controlGroups'],
      '| 覆核儲存格 | %d | 372 × 6，每格都有狀態、來源、理由 |' % stats['cells'],
      '| CSV 與工作簿「工程原表」差異 | %d | 372 列 × 39 欄逐格比對 |' % stats['csvVsWorkbookDrift'],
      '| 控制 ID | 不重複 %d；引用 %d 次 | 同一控制可出現在多個事件 |' % (stats['uniqueControlIds'], stats['controlReferences']),
      '| 接線未知的控制 | %d | unknown_count 加總，交工程追查 |' % stats['unknownControls'],
      '| 複合動作 | %d | 保留原 ID，標記待拆分 |' % stats['compoundActions'], '',
      '## 狀態定義', '',
      '- 確（CONFIRMED）：最新 Owner 來源直接點名，且與較舊草稿無相反規定。仍未驗收。',
      '- 候（PROPOSED）：有來源，但需要推定、對照，或已由新來源取代舊草稿。',
      '- 衝（CONFLICT）：來源互相矛盾，並列不擇一。', '- 未（UNKNOWN）：沒有足夠來源；不代表允許、拒絕或不需核准。',
      '- 工（NOT_BUSINESS_REVIEW）：工程或系統控制，不足以判斷業務。', '',
      '## 業務動作六欄狀態（150 列）', '', '| 欄位 | 確 | 候 | 衝 | 未 | 工 | 合計 |', '|---|---:|---:|---:|---:|---:|---:|']
for f, z in zip(FIELDS, FZ):
    x = [stats['actionCellStatus'][f][s] for s in STATUSES]
    md.append('| %s `%s` | %s | %d |' % (z, f, ' | '.join(map(str, x)), sum(x)))
x = [stats['actionStatusTotals'][s] for s in STATUSES]
md.append('| 合計 | %s | %d |' % (' | '.join(map(str, x)), sum(x)))
md += ['', '222 組工程控制 × 6 欄 = %d 格，全部為「工」。' % stats['groupStatusTotals']['NOT_BUSINESS_REVIEW'], '',
       '## 每頁統計', '', '儲存格統計只計業務動作。', '', '| 頁面 | 動作 | 控制組 | 確 | 候 | 衝 | 未 | 工 |', '|---|---:|---:|---:|---:|---:|---:|---:|']
for (p, z), bs in pages.items():
    ac = [b for b in bs if b['row_type'] == 'ACTION']
    x = collections.Counter(b[f + '__status'] for b in ac for f in FIELDS)
    md.append('| %s（%s） | %d | %d | %s |' % (z, p, len(ac), len(bs) - len(ac), ' | '.join(str(x[s]) for s in STATUSES)))
md += ['', '## 待決題影響的動作', '', '| 題號 | 題目 | 動作數 |', '|---|---|---:|']
md += ['| %s | %s | %d |' % (q, QUESTIONS[q][0], len(v)) for q, v in qhit.items()]
md += ['', '## 來源', '', '| 代號 | 檔案 | 位置 | 權威 |', '|---|---|---|---|']
md += ['| %s | %s | %s | %s |' % (k, v[0], v[1], v[2]) for k, v in SOURCES.items()]
md += ['', '## 372 個 ID 清單', '', '六個字依序為：角色、動作、範圍、欄位、審批、分離。']
for (p, z), bs in pages.items():
    md += ['', '### %s（%s）' % (z, p), '', '| ID | 操作 | 六欄 | 待決題 |', '|---|---|---|---|']
    for b in bs:
        qs = sorted({q for f in FIELDS for q in b[f + '__questions'].split(';') if q})
        nm = b['action_name_zh'] if b['row_type'] == 'ACTION' else '控制分組'
        md.append('| `%s` | %s | %s | %s |' % (b['event_row_id'], nm.replace('|', '／').replace('\n', ' '), ''.join(L[b[f + '__status']] for f in FIELDS), '、'.join(qs)))
open(os.path.join(out, 'COVERAGE.md'), 'w', encoding='utf-8', newline='\n').write('\n'.join(md) + '\n')

# ---- open questions ----------------------------------------------------------
qd = ['# 最少待決題', '', '共 %d 題，先看 Q1 到 Q4，影響最大。每題都有例子與建議；沒有回答的題目維持待定，不會自動開放。' % len(QUESTIONS), '',
      '角色圖的底部有一個「角色權限」分頁，這次沒有提供，也沒有讀取。如果答案已經在那裡，提供那一頁的截圖即可，不必逐題回答。', '']
for q, (t, ask, ex, opt, rec) in QUESTIONS.items():
    qd += ['## %s　%s' % (q, t), '', ask, '', '**例子**：' + ex, '', '**選項**', ''] + ['- ' + o for o in opt.split('｜')] + ['', '**建議**：' + rec, '', '影響 %d 個動作。' % len(qhit[q]), '']
open(os.path.join(out, 'OPEN-QUESTIONS.md'), 'w', encoding='utf-8', newline='\n').write('\n'.join(qd).rstrip() + '\n')

# ---- workbook ----------------------------------------------------------------
H = lambda xs: [(x, 'head') for x in xs]
SZ = {'CONFIRMED': '來源明確', 'PROPOSED': '候選', 'CONFLICT': '來源衝突', 'UNKNOWN': '待定', 'NOT_BUSINESS_REVIEW': '工程項'}
FW = ['D 誰可以做', 'E 允許的動作', 'F 公司／站點／倉庫範圍', 'G 可改欄位', 'H 審批', 'I 不可兼任']
intro = [[('互動事件六欄權限候選', 'title')], ['這是 AI 從員工作業角度做的候選覆核，不是員工簽核，也不是已核准的權限。'], [''],
         [('先做什麼', 'head'), ('說明', 'head')], ['1', '到「待決題」回答 %d 題；先看 Q1 到 Q4。' % len(QUESTIONS)],
         ['2', '到「逐事件候選」篩選頁面，逐列檢查六欄；在最後三欄填驗收結果。'], ['3', '想知道某格為何這樣填，到「逐格理由」用固定編號篩選。'], [''],
         [('顏色', 'head'), ('意思', 'head')], [('來源明確', 'CONFIRMED'), '最新 Owner 來源直接點名；仍未驗收。'], [('候選', 'PROPOSED'), '有來源但需要推定，請確認。'],
         [('來源衝突', 'CONFLICT'), '來源互相矛盾；請先答待決題。'], [('待定', 'UNKNOWN'), '沒有足夠來源；不代表允許、拒絕或不需核准。'],
         [('工程項', 'NOT_BUSINESS_REVIEW'), '工程或系統控制，由工程處理，您可略過。'], [''],
         [('數量', 'head'), ('', 'head')], ['固定編號', '372（150 個業務動作、222 組工程控制）'], ['可直接套用的權限', '0；本檔不配置任何權限']]
qs = [H(['題號', '題目', '問題', '例子', '選項', '建議', '影響動作數', 'Owner 回答'])]
for q, (t, ask, ex, opt, rec) in QUESTIONS.items():
    qs.append([q, t, ask, ex, opt.replace('｜', '\n'), rec, len(qhit[q]), ('', 'input')])
ev = [H(['固定編號', '類型', '頁面', '操作', '適用角色圖列'] + FW + ['複合操作', '員工情境', '與舊初填的差異', '待決題', 'Owner 驗收', 'Owner 修訂', 'Codex 驗收', '可套用'])]
for b in rows:
    act = b['row_type'] == 'ACTION'
    allq = '、'.join(sorted({q for f in FIELDS for q in b[f + '__questions'].split(';') if q}))
    ev.append([b['event_row_id'], '業務動作' if act else '工程控制', b['page_zh'], b['action_name_zh'], b['governing_role_row']] +
              [('工程項，不代填' if b[f + '__status'] == 'NOT_BUSINESS_REVIEW' else b[f], b[f + '__status']) for f in FIELDS] +
              [b['compound_note'], b['employee_scenario'], b['older_draft_difference'], allq, ('', 'input'), ('', 'input'), ('', 'input'), 'FALSE'])
FN = dict(zip(FIELDS, FW))
cl = [H(['固定編號', '欄位', '候選內容', '狀態', '信心', '理由', '來源位置', '待決題'])]
cl += [[c[0], FN[c[1]], c[2], (SZ[c[3]], c[3])] + c[4:] for c in cells]
so = [H(['代號', '檔案', '位置', '權威', '內容摘要'])] + [[k] + list(v) for k, v in SOURCES.items()]
cv = [H(['欄位'] + [SZ[s] for s in STATUSES] + ['合計'])]
cv += [[FN[f]] + [stats['actionCellStatus'][f][s] for s in STATUSES] + [150] for f in FIELDS]
cv += [['業務動作合計'] + [stats['actionStatusTotals'][s] for s in STATUSES] + [900], ['工程控制合計'] + [stats['groupStatusTotals'][s] for s in STATUSES] + [1332]]
xlsx_write.write(os.path.join(out, 'EVENT-REVIEW-WORKBOOK.xlsx'), [
    dict(name='先看這裡', rows=intro, widths=[22, 90]),
    dict(name='待決題', rows=qs, widths=[7, 26, 52, 46, 52, 40, 10, 34], freeze=(2, 1)),
    dict(name='逐事件候選', rows=ev, widths=[26, 10, 18, 30, 16, 32, 34, 40, 34, 36, 30, 28, 40, 30, 10, 12, 24, 12, 9], freeze=(4, 1),
         filter='A1:S%d' % len(ev), lists=[('P2:P%d R2:R%d' % (len(ev), len(ev)), '採用,修訂,退回補證據')]),
    dict(name='逐格理由', rows=cl, widths=[26, 22, 44, 11, 10, 56, 70, 10], freeze=(2, 1), filter='A1:H%d' % len(cl)),
    dict(name='來源', rows=so, widths=[12, 40, 44, 24, 70], freeze=(1, 1)),
    dict(name='覆蓋率', rows=cv, widths=[26, 12, 12, 12, 12, 12, 12]),
])
print(json.dumps(stats, ensure_ascii=False, indent=1))
