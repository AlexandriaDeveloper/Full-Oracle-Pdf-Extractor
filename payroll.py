"""Extract payroll evidence in memory. Amounts are integer piastres."""
import re
import unicodedata as ud
from decimal import Decimal, InvalidOperation
from collections import defaultdict, Counter

def field(pattern,text):
    match=re.search(pattern,text)
    return match[1].strip() if match else ''

def digits(s):
    return ''.join(str(ud.digit(c)) if c.isdigit() else c for c in (s[::-1] if re.search('[٠-٩]',s) else s))

def money(raw):
    try:
        n=Decimal(digits(raw).replace('،','').replace('٫','.').replace(',',''))*100
        if n.is_finite() and n==int(n) and abs(n)<10**15:
            return int(n)
    except (ValueError,InvalidOperation):
        pass

def clean(s):
    return re.sub(r'[\s_ـ-]+','',s).replace('ى','ي').replace('أ','ا').replace('إ','ا')

def metadata(t):
    month=field(r'عن شهر\s*:\s*(\S+)',t)
    year=digits(field(r'سنة\s*:?\s*(\d{4})',t))
    bank=field(r'البنك\s*:\s*(.+?)\s*الفرع\s*:',t)
    branch=field(r'الفرع\s*:\s*(.+?)\s+(?:م رقم الصرف|الرقم الت|الاستحقاقات|الاستقطاعات|\d{8}\b|جملة الصاف|الأجمالى|أجمالى|:ملاحظات|:?عدد العاملين)',t)
    if bank.endswith('مدفوعات موردين-'):
        bank=bank[:-len('مدفوعات موردين-')].strip()
        branch='مدفوعات موردين- '+branch
    if bank.endswith('مدفوعات -') and branch.endswith('موردين'):
        bank=bank.removesuffix('مدفوعات -').strip()
        branch='مدفوعات موردين- '+branch.removesuffix('موردين').strip()
    branch=branch.split(' العلاوة الخاصةx')[0]
    group=field(r'(?:سجل رقم|مجموعة التعيين)\s*:\s*(.+?)\s+(?:نوع |الاستحقاقات|الاستقطاعات|البنك|\d{8}\b)',t)
    return dict(period=(month+' '+year).strip(),bank=bank,branch=branch,group=group)

def scope(row):
    return tuple(clean(row[k]) for k in ('period','bank','branch'))

def source(doc,page):
    return dict(doc=doc,page=page)

def employee_code(value):
    """Strip only the Oracle unit component, never digits inside an identifier."""
    parts=re.fullmatch(r'([0-9]+)\s*[-–—/]\s*([0-9]+)',value.strip())
    if parts:
        if parts[2]=='30200105':return parts[1]
        if parts[1]=='30200105':return parts[2]
    return value

def employee(meta,ref,name,nid,pay):
    return dict(**meta,**ref,name=name,nid=nid if len(nid)==14 else '',pay=employee_code(pay),
                items=[],summary=[],net=None,gross=None,deduct=None,cover=None)

def header_columns(page):
    # Associate each printed header with the amount column below it in this page.
    words=[((x+a)/2,y,ud.normalize('NFKC',s).replace('ـ','')) for x,y,a,b,s,*_ in page.get_text('words')]
    amounts=[(x,y) for x,y,s in words if re.fullmatch(r'[-٠-٩]+٫[٠-٩]+',s)]
    if not amounts:return {}
    identity=min((y for x,y,s in words if re.fullmatch(r'\d{10,14}',s) and y>min(v for _,v in amounts)+8),default=None)
    if identity is None:return {}
    levels=Counter(round(y) for x,y in amounts)
    first=min((y for y in levels if y<identity),key=lambda y:abs(y-identity+18))
    second=min((y for y in levels if y>=identity),key=lambda y:abs(y-identity-3),default=first)
    split=min((y for x,y,s in words if s in ('ضريبة','دمغة','تأمينات') and y<first),default=0)
    top=min((y for x,y,s in words if s=='الصرف' and y<first and y>0),default=first)
    if not split or second==first:return {}
    start=max((y for x,y,s in words if s=='الصرف' and y<split),default=top)-16
    labels={}
    for is_lower,level in enumerate((first,second)):
        xs=sorted(set(round(x) for x,y in amounts if abs(y-level)<9),reverse=True)
        cells=[[] for _ in xs]
        if not xs:return {}
        for x,y,s in words:
            if not (start<=y<min(v for _,v in amounts)-2) or not s or x>max(xs)+31 or re.search(r'\d',s):continue
            if ('صرفه'==s or s=='المقتضى'):continue
            if (y>=split-2)!=bool(is_lower):continue
            if s in ['فروق','الاشتراك','أجور'] or (s=='جملة' and y<start+9):continue
            i=min(range(len(xs)),key=lambda j:abs(xs[j]-x))
            if abs(xs[i]-x)<29:cells[i].append(s)
        labels[is_lower]=[' '.join(c) for c in cells]
        if not is_lower:
            for j,s in enumerate(labels[0]):
                if 'خاضعة' in s:labels[0][j]='أجور الاشتراك · '+s.replace('جملة ','')
                elif clean(s) in ('الاجرالاساسي','حوافزومكافات','اجروظيفي','اجرمكمل'):labels[0][j]='فروق · '+s
    return labels

def statement(page,t,meta,ref,insurance=False):
    result=[]
    # Each row begins with a serial and a payroll identifier. Split fragments
    # follow visual line order, while digits within each fragment run backwards.
    parts=re.split(r'(?<!\S)\d{1,5}\s+(\d{3,8}-\d{3,8})\s+',t)
    labels={} if insurance else header_columns(page)
    for pay,body in zip(parts[1::2],parts[2::2]):
        body=re.split(r'إجمال|إقرار|اجمال',body)[0]
        m=re.match(r'(?:(\d{1,5})\s+)?([^\d]+?)\s+(?=[\d-])',body)
        if not m:continue
        a,b=pay.split('-')
        pay=digits(a)+'-'+digits(b)+digits(m[1] or '')
        tokens=body[m.end():].split()
        if insurance:
            values=[money(s) for s in tokens[:17]]
            if len(values)!=17 or None in values:continue
            row=employee(meta,ref,m[2],'',pay)
            row.update(net=values[-1],gross=values[7],deduct=values[-2],insurance=True)
            row['summary']=[dict(label='أجر الاشتراك',amount=values[0],section='تأمينات',**ref)]
        else:
            pos=next((j for j,v in enumerate(tokens) if re.fullmatch(r'\d{10,14}',v)),None)
            if pos is None and page.number+1<len(page.parent):
                next_text=' '.join(ud.normalize('NFKC',page.parent[page.number+1].get_text()).replace('ـ','').split())
                tail=field(r'الاستقطاعات\s+(\d{10,14}\s+.*)',next_text)
                if tail and metadata(next_text)==meta:
                    pos=len(tokens)
                    tokens+=tail.split()
            if pos is None:continue
            nid=digits(tokens[pos])
            end=pos+1
            if len(nid)<14 and end<len(tokens) and tokens[end].isdigit():
                nid+=digits(tokens[end])
                end+=1
            row=employee(meta,ref,m[2],nid,pay)
            upper=' '.join(tokens[:pos])
            upper=re.sub(r'(\d٫\d{4,}) (\d)\b',r'\2\1',upper)
            for lower,values in enumerate((upper.split(),tokens[end:])):
                names=labels.get(lower,[])
                if not names or len(values)<len(names) or (not lower and len(values)!=len(names)):continue
                for label,v in zip(names,values):
                    amount=money(v)
                    if 'الصاف' in label:row['net']=amount
                    elif 'الاستحقاقات' in label:row['gross']=amount
                    elif 'الاستقطاعات' in label:row['deduct']=amount
                    else:row['summary'].append(dict(label=label or 'عنوان غير مقروء',amount=amount,
                        section='الاستقطاعات' if lower else 'الاستحقاقات',**ref))
        result.append(row)
    return result,len(parts)//2-len(result)

class Payroll:
    def __init__(self):
        self.people=[]
        self.sheets=[]
        self.covers=[]
        self.warnings=[]
        self.previous=None
        self.context={}
        self.code_columns={}
        self.duplicates=0

    def read(self,doc,page,text,kind,items):
        ref=source(doc,page.number+1)
        t=' '.join(text.split())
        if kind not in ('إجماليات','فردي','كشف صرف','تأمينات'):
            self.previous=None
            return
        meta=metadata(t)
        if meta['group']:self.context[doc]=clean(meta['group'])
        if kind in ('كشف صرف','تأمينات'):
            self.previous=None
            rows,missed=statement(page,t,meta,ref,kind=='تأمينات')
            self.sheets.extend(rows)
            if missed or not rows and 'إقرار' not in t and 'تحريرا' not in t:self.warnings.append(dict(**ref,message='تعذرت قراءة بعض صفوف الكشف أو كلها'))
            return
        individual=kind=='فردي'
        name=field(r'اسم الموظف\s*:\s*(.+?)\s*رقم الصرف',t)
        prev=self.previous
        if individual and not name and not items and 'الصاف' not in t and 'هذا البيان للمراجعة' in t:return
        if not individual and not items and 'جملة الصاف' not in t and 'الاستحقاقات' not in t:
            count=field(r'عدد العاملين\s*:?\s*(\d+)',t)
            if count and prev and 'expected' in prev and prev['doc']==doc and prev['end']==page.number and prev['group']==meta['group'] and scope(prev)==scope(meta):
                prev.update(expected=int(digits(count)),end=ref['page'])
            elif count:self.warnings.append(dict(**ref,message='عدد العاملين دون كافر مؤكد'))
            return
        if individual and name:
            self.code_columns={}
            nid=digits(field(r'الرقم القوم[يى]\s*:\s*(\d{14})',t))
            pay=field(r'رقم الصرف\s*:\s*([\d-]+)',t)
            row=employee(meta,ref,name,nid,digits(pay))
            row['hint']=self.context.get(doc,'')
            self.people.append(row)
        elif not individual and not (prev and 'expected' in prev and prev['doc']==doc and
            prev['net'] is None and prev['group']==meta['group'] and scope(prev)==scope(meta)):
            row=dict(**ref,**meta,items=[],net=None,expected=None)
            self.covers.append(row)
        elif prev and prev['doc']==doc and prev['net'] is None and prev['period']==meta['period'] and ('name' in prev)==individual:
            row=prev
        else:
            self.warnings.append(dict(**ref,message='صفحة استكمال بلا بداية مؤكدة'))
            self.previous=None
            return
        self.previous=row
        row['end']=ref['page']
        # Carry forward only a column previously identified by its section
        # on the same employee's statement. Ambiguous positions stay unclassified.
        positions=defaultdict(list)
        if individual and items:
            for x,y,right,_,word,*_ in page.get_text('words'):
                if re.fullmatch('[٠-٩]{8}',word):
                    positions[digits(word)].append((x+right)/2/page.rect.width)
        for section,code,label,amount in items:
            xs=positions.get(code,[])
            if xs and len(set(xs))==1:
                if section=='استكمال غير مصنف':
                    nearby=[s for s,x in self.code_columns.items() if abs(xs[0]-x)<0.025]
                    if len(nearby)==1:section=nearby[0]
                else:
                    self.code_columns[section]=xs[0]
            row['items'].append(dict(**ref,section=section,code=code,label=label,amount=amount))
        raw=field(r'الصاف[ىي]\s*(?:المستحق)?\s*:?\s*([٠-٩٫،.-]+)',t)
        if raw:row['net']=money(raw)
        if not individual:
            count=field(r'عدد العاملين\s*:?\s*(\d+)',t)
            if count:row['expected']=int(digits(count))
        else:
            for k,s in [('gross','الاستحقاقات'),('deduct','الاستقطاعات')]:
                raw=field(r'(?:ال)?[اأإ]جمال[ىي]\s*'+s+r'\s+([٠-٩٫،.-]+)',t)
                if raw:row[k]=money(raw)

    def finish(self):
        # Identical records in different sources are represented once. Preserve
        # repeated occurrences within a document and never dedupe on name alone.
        def unique(rows):
            def signature(value):
                if isinstance(value, dict):
                    return tuple((k, signature(v)) for k, v in sorted(value.items())
                                 if k not in ('doc', 'page', 'end', 'hint'))
                if isinstance(value, list):
                    return tuple(map(signature, value))
                return value

            # Keep the largest number of occurrences in any one document.
            # A shorter copy must not suppress additional payments in a later file.
            occurrences = Counter()
            kept = Counter()
            result = []
            for row in rows:
                key = signature(row)
                slot = (row['doc'], key)
                occurrences[slot] += 1
                if occurrences[slot] <= kept[key]:
                    self.duplicates += 1
                    continue
                kept[key] += 1
                result.append(row)
            return result
        covers=unique(self.covers)
        people=unique(self.people)
        sheets=unique(self.sheets)
        def key(r):return r['nid'],clean(r['period']),r['net']
        by_id=defaultdict(list)
        for r in people:
            if r['nid'] and r['net'] is not None:by_id[key(r)].append(r)
        freq=Counter((key(r),clean(r['group'])) for r in sheets)
        used=set()
        for s in sheets:
            candidates=[r for r in by_id[key(s)] if r['pay'] and r['pay']==s['pay']]
            if len(candidates)>1:
                candidates=[r for r in candidates if r['doc']==s['doc'] and r['hint']==clean(s['group'])]
            if len(candidates)==1 and freq[key(s),clean(s['group'])]==1 and id(candidates[0]) not in used:
                r=candidates[0]
                used.add(id(r))
                if scope(r)!=scope(s):
                    r['bankConflict']=r['bank']+' · '+r['branch']
                    r.update(bank=s['bank'],branch=s['branch'])
                r.update(summary=s['summary'],group=s['group'],sheet=source(s['doc'],s['page']))
                r['sheetGross']=s['gross']
                r['sheetDeduct']=s['deduct']
            else:
                if by_id[key(s)]:s['conflict']=True
                people.append(s)
        groups=defaultdict(list)
        for i,c in enumerate(covers):groups[scope(c)].append(i)
        for r in people:
            ids=groups[scope(r)]
            if not r['period'] or not r['group'] and not (r['bank'] and r['branch']):continue
            ids=[i for i in ids if not r['group'] or clean(covers[i]['group'])==clean(r['group'])]
            if len(ids)==1 and not r.get('conflict'):r['cover']=ids[0]
            elif ids:r['ambiguous']=True
        for i,c in enumerate(covers):
            members=[r for r in people if r['cover']==i]
            c['actual']=len(members)
            c['total']=sum(r['net'] for r in members) if members and all(r['net'] is not None for r in members) else None
            c['review']=sum(bool(r.get('bankConflict')) for r in members)
        return dict(people=people,covers=covers,warnings=self.warnings,duplicates=self.duplicates)
