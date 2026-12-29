import zipfile,re,sys,json
import xml.etree.ElementTree as ET
N='{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
R='{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id'
def load(p):
    z=zipfile.ZipFile(p);ss=[]
    if 'xl/sharedStrings.xml' in z.namelist():
        for si in ET.fromstring(z.read('xl/sharedStrings.xml')): ss.append(''.join(t.text or '' for t in si.iter(N+'t')))
    rel={r.get('Id'):r.get('Target') for r in ET.fromstring(z.read('xl/_rels/workbook.xml.rels'))}
    out={}
    for s in ET.fromstring(z.read('xl/workbook.xml')).find(N+'sheets'):
        t=rel[s.get(R)];t=t.lstrip('/') if t.startswith('/') else 'xl/'+t
        cells={}
        for c in ET.fromstring(z.read(t)).iter(N+'c'):
            v=c.find(N+'v');f=c.find(N+'f');ty=c.get('t')
            if ty=='s' and v is not None: x=ss[int(v.text)]
            elif ty=='inlineStr': x=''.join(t.text or '' for t in c.iter(N+'t'))
            else: x=v.text if v is not None else None
            if x is not None or f is not None: cells[c.get('r')]=(x,('='+(f.text or '')) if f is not None else None)
        out[s.get('name')]={'cells':cells,'state':s.get('state'),'part':t}
    return out
def rows(sh):
    d={}
    for k,(v,f) in sh['cells'].items():
        c,r=re.match(r'([A-Z]+)(\d+)',k).groups();d.setdefault(int(r),{})[c]=v if v is not None else f
    return d
