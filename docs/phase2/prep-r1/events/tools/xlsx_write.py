# -*- coding: utf-8 -*-
"""Minimal deterministic XLSX writer (inline strings only, no formulas, no macros)."""
import re
import zipfile
from xml.sax.saxutils import escape

BAD = re.compile('[\x00-\x08\x0b\x0c\x0e-\x1f]')
FILLS = ['FFFFFF', '1F3A4D', 'DDEFE3', 'FFF4D6', 'F9DCD6', 'E6E8EB', 'F3F4F6', 'EAF1F8']
# style 0 stays Excel's plain default; real styles start at 1
STYLE = {'body': 1, 'head': 2, 'CONFIRMED': 3, 'PROPOSED': 4, 'CONFLICT': 5, 'UNKNOWN': 6,
         'NOT_BUSINESS_REVIEW': 7, 'title': 8, 'input': 9}


def col(n):
    s = ''
    while n:
        n, r = divmod(n - 1, 26)
        s = chr(65 + r) + s
    return s


def height(row, widths):
    n = 1
    for v, w in zip(row, widths):
        v, st = v if isinstance(v, tuple) else (v, 'body')
        if st == 'title':
            return 26
        used = sum(-(-sum(2.1 if ord(ch) > 0x2E7F or ch in '／；：，。（）、' else 1.1 for ch in ln) // max(w - 1.5, 1)) or 1 for ln in str(v).split('\n'))
        n = max(n, int(used))
    return min(409, n * 14.5 + 5)


def _styles():
    fills = '<fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'
    fills += ''.join('<fill><patternFill patternType="solid"><fgColor rgb="FF%s"/></patternFill></fill>' % f for f in FILLS[1:])
    b = '<border><left/><right/><top/><bottom/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFD5DAE0"/></bottom></border>'
    fonts = ('<font><sz val="10"/><name val="Microsoft JhengHei"/></font>'
             '<font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Microsoft JhengHei"/></font>'
             '<font><b/><sz val="15"/><color rgb="FF1F3A4D"/><name val="Microsoft JhengHei"/></font>')
    al = '<alignment vertical="top" wrapText="1"/>'
    def xf(font, fill, border):
        return '<xf numFmtId="49" fontId="%d" fillId="%d" borderId="%d" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">%s</xf>' % (font, fill, border, al)
    xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>', xf(0, 0, 1), xf(1, 2, 1), xf(0, 3, 1), xf(0, 4, 1), xf(0, 5, 1), xf(0, 6, 1), xf(0, 7, 1), xf(2, 0, 0), xf(0, 8, 1)]
    return ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            '<fonts count="3">%s</fonts><fills count="%d">%s</fills><borders count="2">%s</borders>'
            '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
            '<cellXfs count="%d">%s</cellXfs></styleSheet>') % (fonts, len(FILLS) + 1, fills, b, len(xfs), ''.join(xfs))


def sheet_xml(s):
    out = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
           '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>']
    if s.get('freeze'):
        c, r = s['freeze']
        tl = '%s%d' % (col(c + 1), r + 1)
        pane = 'bottomRight' if c else 'bottomLeft'
        out.append('<sheetViews><sheetView showGridLines="0" workbookViewId="0"><pane %sySplit="%d" topLeftCell="%s" activePane="%s" state="frozen"/></sheetView></sheetViews>'
                   % ('xSplit="%d" ' % c if c else '', r, tl, pane))
    else:
        out.append('<sheetViews><sheetView showGridLines="0" workbookViewId="0"/></sheetViews>')
    out.append('<cols>%s</cols><sheetData>' % ''.join('<col min="%d" max="%d" width="%s" customWidth="1"/>' % (i, i, w) for i, w in enumerate(s['widths'], 1)))
    for r, row in enumerate(s['rows'], 1):
        cells = []
        for c, v in enumerate(row, 1):
            v, st = v if isinstance(v, tuple) else (v, 'body')
            v = BAD.sub('', str(v))
            if v == '' and st == 'body':
                continue
            ref = '%s%d' % (col(c), r)
            if v == '':
                cells.append('<c r="%s" s="%d"/>' % (ref, STYLE[st]))
            else:
                cells.append('<c r="%s" s="%d" t="inlineStr"><is><t xml:space="preserve">%s</t></is></c>' % (ref, STYLE[st], escape(v)))
        out.append('<row r="%d" ht="%s" customHeight="1">%s</row>' % (r, height(row, s['widths']), ''.join(cells)))
    out.append('</sheetData>')
    if s.get('filter'):
        out.append('<autoFilter ref="%s"/>' % s['filter'])
    if s.get('merge'):
        out.append('<mergeCells count="%d">%s</mergeCells>' % (len(s['merge']), ''.join('<mergeCell ref="%s"/>' % m for m in s['merge'])))
    if s.get('lists'):
        out.append('<dataValidations count="%d">%s</dataValidations>' % (len(s['lists']), ''.join(
            '<dataValidation type="list" allowBlank="1" showErrorMessage="1" sqref="%s"><formula1>"%s"</formula1></dataValidation>' % (a, escape(b)) for a, b in s['lists'])))
    out.append('<pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>')
    return ''.join(out)


def write(path, sheets):
    ns = 'http://schemas.openxmlformats.org/'
    parts = {
        '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="%spackage/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>%s</Types>' % (ns, ''.join('<Override PartName="/xl/worksheets/sheet%d.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' % i for i in range(1, len(sheets) + 1))),
        '_rels/.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="%spackage/2006/relationships"><Relationship Id="rId1" Type="%sofficeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' % (ns, ns),
        'xl/_rels/workbook.xml.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="%spackage/2006/relationships">%s<Relationship Id="rId%d" Type="%sofficeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>' % (ns, ''.join('<Relationship Id="rId%d" Type="%sofficeDocument/2006/relationships/worksheet" Target="worksheets/sheet%d.xml"/>' % (i, ns, i) for i in range(1, len(sheets) + 1)), len(sheets) + 1, ns),
        'xl/styles.xml': _styles(),
    }
    names = []
    for i, s in enumerate(sheets, 1):
        parts['xl/worksheets/sheet%d.xml' % i] = sheet_xml(s)
        if s.get('filter'):
            a, b = s['filter'].split(':')
            absref = ':'.join(re.sub(r'([A-Z]+)(\d+)', r'$\1$\2', x) for x in (a, b))
            names.append('<definedName name="_xlnm._FilterDatabase" localSheetId="%d" hidden="1">\'%s\'!%s</definedName>' % (i - 1, s['name'], absref))
    parts['xl/workbook.xml'] = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="%sspreadsheetml/2006/main" xmlns:r="%sofficeDocument/2006/relationships"><sheets>%s</sheets>%s</workbook>' % (
        ns, ns, ''.join('<sheet name="%s" sheetId="%d" r:id="rId%d"/>' % (escape(s['name']), i, i) for i, s in enumerate(sheets, 1)), '<definedNames>%s</definedNames>' % ''.join(names) if names else '')
    with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED) as z:
        for n, x in parts.items():
            zi = zipfile.ZipInfo(n, (2026, 12, 29, 0, 0, 0))
            zi.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(zi, x.encode('utf-8'))
