"""Offline PDF preflight: exact embedded font programs, A4 and extraction.
Usage: python qa/visual/ultimate360-report-type-audit.py new.pdf [...]
Optional --compare old.pdf new.pdf compares non-whitespace characters per page.
Requires Poppler and PyMuPDF. Synthetic documents only.
"""
import argparse, collections, json, subprocess
from pathlib import Path
import fitz
p=argparse.ArgumentParser();p.add_argument('pdfs',nargs='+');p.add_argument('--compare',nargs=2,action='append',default=[]);a=p.parse_args()
result=[]
for name in a.pdfs:
    fonts=subprocess.check_output(['pdffonts',name],text=True).splitlines()[2:]
    rows=[line.split() for line in fonts if line.strip()]
    assert rows and all(row[-5:-2]==['yes','yes','yes'] for row in rows),name
    assert not any('Type 3' in line for line in fonts),name
    for face in ('Inter-Regular','Inter-Bold','SourceSerif4-14pt','SourceSerif4-14ptBold'):
        assert any(row[0].split('+')[-1]==face for row in rows), (name,face)
    doc=fitz.open(name)
    assert len(doc)>0 and all(abs(page.rect.width-595.28)<1 and abs(page.rect.height-841.89)<1 for page in doc),name
    assert all(page.get_text().strip() for page in doc),name
    text=subprocess.check_output(['pdftotext',name,'-'],text=True)
    assert '\ufffd' not in text and 'IBERFIT' in text, name
    result.append(dict(pdf=Path(name).name,pages=len(doc),bytes=Path(name).stat().st_size,font_entries=len(rows),type3=0,embedded_subset_unicode=True))
comparisons=[]
for old,new in a.compare:
    # Ignore line wrapping and extraction order; ensure no character disappears or appears.
    def counts(name):
        text=subprocess.check_output(['pdftotext',name,'-'],text=True)
        return [collections.Counter(''.join(page.split())) for page in text.rstrip('\f').split('\f')]
    assert counts(old)==counts(new),(old,new)
    comparisons.append(dict(before=Path(old).name,after=Path(new).name,non_whitespace_characters_per_page_equal=True))
print(json.dumps(dict(pdfs=result,comparisons=comparisons),indent=2,ensure_ascii=False))
