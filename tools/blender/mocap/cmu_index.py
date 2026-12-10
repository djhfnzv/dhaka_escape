"""Parse a saved CMU search.php page into 'trial<TAB>fps<TAB>description' lines (untrusted input: text only)."""
import re, html, sys
s = open(sys.argv[1], encoding='latin-1').read()
out = []
for m in re.finditer(r'<TD>(\d+)</TD><TD>([^<]*)</TD><TD><A HREF="/subjects/(\d+)/(\d+_\d+)\.tvd">.*?<TD>(\d+)</TD>', s, re.S):
    out.append('%s\t%s\t%s' % (m.group(4), m.group(5), html.unescape(m.group(2)).strip()))
open(sys.argv[2], 'w', encoding='utf-8').write('\n'.join(out))
print(len(out))
