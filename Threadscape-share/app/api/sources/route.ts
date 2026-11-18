import { NextResponse } from 'next/server';

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams.get('q')?.trim();
  if (!query) return NextResponse.json({ sources: [] });
  try {
    const url = new URL('https://zh.wikipedia.org/w/api.php');
    url.search = new URLSearchParams({ action: 'query', generator: 'search', gsrsearch: query, gsrlimit: '3', prop: 'extracts|info', exintro: '1', explaintext: '1', exsentences: '2', inprop: 'url', format: 'json', origin: '*' }).toString();
    const response = await fetch(url, { headers: { 'User-Agent': 'Threadscape/1.0 knowledge-research' }, next: { revalidate: 86400 } });
    if (!response.ok) throw new Error(`资料服务返回 ${response.status}`);
    const data = await response.json();
    const pages = Object.values(data?.query?.pages || {}) as Array<{ pageid: number; title: string; extract?: string; fullurl?: string }>;
    const sources = pages.sort((a, b) => a.pageid - b.pageid).map(page => ({ title: page.title, url: page.fullurl || `https://zh.wikipedia.org/?curid=${page.pageid}`, excerpt: page.extract || '' }));
    return NextResponse.json({ sources });
  } catch {
    const encoded = encodeURIComponent(query);
    return NextResponse.json({ sources: [
      { title: `维基百科：${query}`, url: `https://zh.wikipedia.org/wiki/${encoded}`, excerpt: '查看该概念的百科定义、历史与相关条目。' },
      { title: `Semantic Scholar：${query}`, url: `https://www.semanticscholar.org/search?q=${encoded}`, excerpt: '检索与该概念相关的学术论文及引用关系。' },
      { title: `百度百科：${query}`, url: `https://baike.baidu.com/search?word=${encoded}`, excerpt: '查看中文百科资料并与其他来源交叉验证。' },
    ] });
  }
}
