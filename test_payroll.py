import unittest
from pathlib import Path
from scan import scan
from payroll import money, Payroll, employee, employee_code, source
from excel_import import associate


class PayrollTests(unittest.TestCase):
    def test_employee_code(self):
        self.assertEqual(employee_code('00123-30200105'),'00123')
        self.assertEqual(employee_code('30200105 - 00123'),'00123')
        self.assertEqual(employee_code('00123-00000000'),'00123-00000000')
        self.assertEqual(employee_code('1302001052'),'1302001052')
        self.assertEqual(employee_code('30200105'),'30200105')

    def test_excel_ambiguous_or_insufficient_identity(self):
        person=dict(name='موظف تجريبي',nid='',pay='1234-00000000',period='يوليو 2026')
        rows=[dict(name=person['name']),dict(name=person['name'],code='1234'),
              dict(name='اسم مختلف',code='1234'),dict(name=person['name'],code='1234',period='مايو 2026')]
        associate([dict(rows=rows)],[person])
        self.assertEqual([r['person'] for r in rows],[None,0,None,None])
        associate([dict(rows=rows)],[person,person.copy()])
        self.assertTrue(all(r['person'] is None for r in rows))

    def test_local_excel(self):
        paths=list(Path('PDF-Examples').rglob('report (12).xlsx'))
        if not paths:self.skipTest('Local Excel sample unavailable')
        report=scan(paths,Path('.'),True)['analysis']
        self.assertEqual([len(s['rows']) for s in report['sheets']],[293,0])
        self.assertFalse(report['people'])
        manual=scan(paths,Path('.'),True,{(0,1):(3,3,0)})['analysis']
        self.assertEqual(len(manual['sheets'][1]['rows']),318)

    def test_duplicate_copies_preserve_repetitions(self):
        for docs in ((0, 1, 1), (1, 1, 0)):
            p = Payroll()
            for page, doc in enumerate(docs, 1):
                row = employee(dict(period='', bank='', branch='', group=''),
                               source(doc, page), 'test', '', '')
                row['items'] = [dict(source(doc, page), amount=0)]
                p.people.append(row)
            result = p.finish()
            self.assertEqual(2, len(result['people']))
            self.assertEqual(1, result['duplicates'])

    def test_money(self):
        self.assertEqual(money('٨٤٫١١٥،٢'),251148)
        self.assertEqual(money('٠٠٫٠'),0)
        self.assertIsNone(money(''))

    def test_same_bank_multiple_groups_needs_review(self):
        p=Payroll()
        meta=dict(period='يوليو 2026',bank='بنك',branch='فرع',group='')
        p.people.append(employee(meta,source(0,1),'موظف تجريبي','',''))
        for i in (1,2):
            p.covers.append(dict(meta,group=str(i),doc=i,page=1,expected=1,net=100))
        person=p.finish()['people'][0]
        self.assertIsNone(person['cover'])
        self.assertTrue(person['ambiguous'])

    def sample(self,*names):
        paths=[]
        for name in names:
            found=list(Path('PDF-Examples').rglob(name))
            if len(found)!=1:self.skipTest('Local PDF sample unavailable')
            paths.extend(found)
        return scan(paths,Path('.'),True)['analysis']

    def check_totals(self,report,count,covers):
        self.assertEqual(len(report['people']),count)
        self.assertEqual(len(report['covers']),covers)
        self.assertTrue(all(r['cover'] is not None for r in report['people']))
        self.assertTrue(all(c['expected']==c['actual'] and c['net'] is not None and c['net']==c['total']
                            for c in report['covers']))

    def test_external_cover(self):
        data=self.sample('*610197375*PDF','*610197376*PDF')
        self.check_totals(data,96,3)
        self.assertEqual(data['covers'][0]['net'],251148)
        self.assertEqual(len(data['people'][0]['nid']),14)
        self.assertTrue(data['people'][0]['summary'])
        self.assertFalse(data['people'][0]['items'])

    def test_combined_and_duplicate_detail(self):
        data=self.sample('*يوليو*2026.pdf','07صرفية موظف.pdf')
        self.check_totals(data,212,54)
        self.assertEqual(data['duplicates'],212)
        self.assertTrue(all(r['items'] and r['summary'] for r in data['people']))
        self.assertTrue(all(r['pay'].isdigit() and len(r['pay'])<8 for r in data['people']))
        self.assertTrue(all(item['section'] in ('الاستحقاقات','الاستقطاعات')
                            for r in data['people'] for item in r['items']))


if __name__=='__main__':
    unittest.main()
