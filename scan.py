"""Inventory Oracle report labels. No payroll amounts or employee identifiers are persisted."""
import json, re, unicodedata, sys
from pathlib import Path
import fitz
sys.path.insert(0,str(Path(__file__).resolve().parent))
from payroll import Payroll,money

def number(m):
    return ''.join(str(unicodedata.digit(c)) if c.isdigit() else '.' for c in m[0][::-1])

def parse(text):
    lines = [s.strip() for s in text.splitlines() if s.strip()]
    starts = {}
    for i, line in enumerate(lines):
        if line in ('الاستحقاقات','الاستقطاعات') and 'الاسم' in lines[i+1:i+3]:
            starts[i] = line
    section = 'استكمال غير مصنف'
    for i, line in enumerate(lines):
        if i in starts:
            section = starts[i]
        if not re.fullmatch('[٠-٩]{8}',line):
            continue
        name = []
        for j,s in enumerate(lines[i+1:i+6],i+1):
            if name and name[-1].endswith('ق') and re.fullmatch('[٠-٩]{1,4}',s) and j+1<len(lines) and re.fullmatch('[-٠-٩،٫.]+',lines[j+1]):
                name.append(s)
                continue
            if re.fullmatch(r'[-٠-٩،٫.]+',s):
                if name and not re.fullmatch('[٠-٩]{8,}',s):
                    label = re.sub('[٠-٩]+(?:٫[٠-٩]+)?',number,' '.join(name))
                    yield section, number(re.match('.+',line)), label,money(s)
                break
            if ':' in s or 'الإجمال' in s or 'الصافى' in s:
                break
            name.append(s)

def scan(files,base,analyze=False,overrides=None):
    payroll=Payroll()
    data=dict(files=0,pages=0,detail=0,rows=[],types={})
    counts={}
    sheets=[]
    for doc_id,f in enumerate(files):
        stream=sys.stdin.buffer.read(f) if isinstance(f,int) else None
        if stream is not None:f=None
        if analyze and ((stream and stream.startswith(b'PK\x03\x04')) or (f and f.suffix.lower()=='.xlsx')):
            from excel_import import read_excel
            try:
                sheets.extend(read_excel(stream if stream is not None else f.read_bytes(),doc_id,overrides))
            except ImportError:
                sys.exit(6)
            except Exception:
                sys.exit(5)
            continue
        if stream is not None and not stream.startswith(b'%PDF-'):sys.exit(4)
        if f and f.suffix.lower()!='.pdf': continue
        with (fitz.open(f) if f else fitz.open(stream=stream,filetype='pdf')) as doc:
            if doc.needs_pass: sys.exit(3)
            if not doc.is_pdf or not len(doc): sys.exit(4)
            data['files']+=1
            for page in doc:
                data['pages']+=1
                t=unicodedata.normalize('NFKC',page.get_text()).replace('ـ','')
                if t.strip().startswith('نظام أوراكل'):
                    kind='فردي'
                elif 'كشف إجماليات' in t[:180]:
                    kind='إجماليات'
                elif 'كشفصرفالمرتبات' in ''.join(t[:180].split()): kind='كشف صرف'
                elif 'كشف المبالغ' in t[:180]: kind='تأمينات'
                elif 'اذن صرف' in t[:180] or 'إذن صرف' in t[:180]: kind='إذن صرف'
                else: kind='شكل غير معروف' if t.strip() else 'بلا نص مقروء'
                data['types'][kind]=data['types'].get(kind,0)+1
                items=list(parse(t)) if kind in ('فردي','إجماليات') else []
                if analyze:payroll.read(doc_id,page,t,kind,items)
                if kind not in ('فردي','إجماليات'): continue
                data['detail']+=1
                for section,code,label,amount in items:
                    key=(kind,section,code,label)
                    row=counts.setdefault(key,dict(kind=kind,section=section,code=code,label=label,
                        source=str(f.relative_to(base)) if f else str(doc_id),page=page.number+1,count=0))
                    row['count']+=1
    data['rows']=list(counts.values())
    if analyze:
        from excel_import import associate
        data['analysis']=payroll.finish()
        associate(sheets,data['analysis']['people'])
        data['analysis']['sheets']=sheets
    return data

def main():
    base=Path(__file__).resolve().parent
    if sys.argv[1:2]==['--stdin']:
        overrides={}
        if len(sys.argv)>3 and sys.argv[3]:
            for entry in sys.argv[3].split(';'):
                doc,sheet,line,name,code=map(int,entry.split(':'))
                overrides[doc,sheet]=(line,name,code)
        print(json.dumps(scan(list(map(int,sys.argv[2].split(','))),base,True,overrides),ensure_ascii=False))
        return
    data=scan(sorted((base/'PDF-Examples').rglob('*')),base)
    if not data['rows']: sys.exit('No matching reports')
    out=base/'data'
    out.mkdir(exist_ok=True)
    tmp=out/'inventory.tmp'
    tmp.write_text(json.dumps(data,ensure_ascii=False),encoding='utf8')
    tmp.replace(out/'inventory.json')
    print(data['files'],data['pages'],data['detail'],len(data['rows']))

if __name__=='__main__': main()
