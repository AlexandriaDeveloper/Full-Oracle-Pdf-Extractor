"""Read visible XLSX payroll tables without evaluating formulas or following links."""
from collections import defaultdict
from io import BytesIO
import re
from zipfile import ZipFile
from payroll import clean,employee_code


def text(value):
    if value is None:
        return ''
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value).strip()


def normalized(value):
    return clean(text(value)).lower().replace('ة','ه')


def identifier(value):
    return ''.join(str(int(c)) if c.isdecimal() else c for c in text(value))


FIELDS={
    'name': ('اسم الموظف','الاسم','اسم العامل','الموظف','employee name','name'),
    'code': ('كود الموظف','كود العامل','الكود','رقم الموظف','كود','employee code','employee id'),
    'nid': ('الرقم القومي','رقم قومي','الرقم القومي للموظف','national id'),
    'pay': ('رقم الصرف','رقم صرف','payroll id'),
    'period': ('الفترة','الشهر','شهر الصرف','period')
}
HEADERS={normalized(label):key for key,labels in FIELDS.items() for label in labels}


def read_excel(raw,doc,overrides=None):
    from openpyxl import load_workbook
    with ZipFile(BytesIO(raw)) as archive:
        if (len(archive.infolist())>2000 or sum(x.file_size for x in archive.infolist())>100_000_000
                or 'xl/workbook.xml' not in archive.namelist() or 'xl/vbaProject.bin' in archive.namelist()):
            raise ValueError('Unsupported workbook')
    book=load_workbook(BytesIO(raw),read_only=True,data_only=True,keep_links=False)
    sheets=[]
    try:
        for sheet_index,sheet in enumerate(book.worksheets):
            if sheet.sheet_state!='visible':continue
            manual=(overrides or {}).get((doc,sheet_index))
            info=dict(doc=doc,sheet=sheet.title,sheetIndex=sheet_index,rows=[],headers=[],skipped=0,preview=[])
            sheets.append(info)
            if (sheet.max_column or 0)>256 or (sheet.max_row or 0)>50000:
                raise ValueError('Oversized worksheet')
            previous=[]
            for line,values in enumerate(sheet.values,1):
                if line>50000 or len(values)>256:raise ValueError('Oversized worksheet')
                if line<=8:info['preview'].append([text(v)[:80] for v in values])
                if not info['headers']:
                    if line>50:break
                    keys=[HEADERS.get(normalized(v)) for v in values]
                    if manual:
                        header,name_col,code_col=manual
                        if line!=header:continue
                        if not 1<=name_col<=len(values) or not 0<=code_col<=len(values) or name_col==code_col:
                            raise ValueError('Invalid column selection')
                        keys=[None if k in ('name','code') else k for k in keys]
                        keys[name_col-1]='name'
                        if code_col:keys[code_col-1]='code'
                        previous=[]
                    elif keys.count('name')!=1 or len([v for v in values if text(v)])<2:
                        previous=values
                        continue
                    columns={key:i for i,key in enumerate(keys) if key and keys.count(key)==1}
                    labels=[text(v) for v in values]
                    if manual:
                        labels[name_col-1]='اسم الموظف'
                        if code_col:labels[code_col-1]='كود الموظف'
                    groups=list(previous) if len([v for v in previous if text(v)])>=2 else []
                    group=''
                    for i,label in enumerate(labels):
                        if i<len(groups) and text(groups[i]):group=text(groups[i])
                        if label and not keys[i] and group:
                            labels[i]=group+' · '+label
                    indexes=[i for i,label in enumerate(labels) if label]
                    info['headers']=[labels[i] for i in indexes]
                    continue
                def get(i):return values[i] if i<len(values) else None
                fields={k:identifier(get(i)) for k,i in columns.items()}
                for key in ('code','pay'):
                    if key in fields:fields[key]=employee_code(fields[key])
                name=normalized(fields['name'])
                if (not name or name.startswith(('اجمالي','الاجمالي','المجموع','مجموع','جمله','total'))
                        or HEADERS.get(name)=='name' or not any(text(get(i)) for i in indexes if i!=columns['name'])):
                    if any(text(v) for v in values):info['skipped']+=1
                    continue
                cells=[fields[keys[i]] if keys[i] in ('pay','code') and keys[i] in fields else text(get(i)) for i in indexes]
                info['rows'].append(dict(line=line,values=cells,**fields))
            if info['headers']:info['preview']=[]
    finally:
        book.close()
    if not sheets:raise ValueError('No visible sheets')
    return sheets


def associate(sheets,people):
    indexes={key:defaultdict(set) for key in ['nid','pay','code','name']}
    for i,r in enumerate(people):
        pay=employee_code(r['pay'])
        for key,value in [('nid',r['nid']),('pay',pay),('code',pay.split('-')[0]),('name',normalized(r['name']))]:
            if value:indexes[key][value].add(i)
    for sheet in sheets:
        for row in sheet['rows']:
            row['person']=None
            if not people:continue
            candidates=[]
            if row.get('nid'):
                if not re.fullmatch(r'[0-9]{14}',row['nid']):continue
                candidates.append(indexes['nid'][row['nid']])
            if row.get('pay'):candidates.append(indexes['pay'][row['pay']])
            if row.get('code'):candidates.append(indexes['code'][row['code']])
            if not candidates:continue
            ids=set.intersection(*candidates,indexes['name'][normalized(row['name'])])
            if row.get('period'):
                ids={i for i in ids if normalized(people[i]['period'])==normalized(row['period'])}
            if len(ids)==1:row['person']=next(iter(ids))
