import { NextResponse } from 'next/server';

type Message = { role: 'user' | 'assistant'; content: string };

export async function POST(request: Request) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return NextResponse.json({ error: '服务端尚未配置 OPENAI_API_KEY' }, { status: 500 });
  try {
    const body = (await request.json()) as { messages?: Message[] };
    if (!body.messages?.length) return NextResponse.json({ error: '问题不能为空' }, { status: 400 });
    const baseUrl = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
    const upstream = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || 'gpt-4.1-mini', stream: true, temperature: 0.6,
        messages: [{ role: 'system', content: '你是严谨的中文知识研究助手。回答清晰准确、结构自然。首次出现且值得深入探索的专业术语必须写成【术语】格式，每次回答标记3到8个，普通词不要标记。不要使用Markdown表格。' }, ...body.messages],
      }),
    });
    if (!upstream.ok) {
      const data = await upstream.json().catch(() => null);
      return NextResponse.json({ error: data?.error?.message || `模型请求失败（${upstream.status}）` }, { status: upstream.status });
    }
    if (!upstream.body) return NextResponse.json({ error: '模型没有返回数据流' }, { status: 502 });
    const reader = upstream.body.getReader(); const decoder = new TextDecoder(); let buffer = '';
    const stream = new ReadableStream({
      async pull(controller) {
        const { done, value } = await reader.read();
        if (done) { controller.close(); return; }
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n'); buffer = lines.pop() || '';
        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          const data = line.slice(6).trim(); if (data === '[DONE]') continue;
          try { const json = JSON.parse(data); const text = json?.choices?.[0]?.delta?.content; if (typeof text === 'string') controller.enqueue(new TextEncoder().encode(text)); } catch { /* incomplete upstream event */ }
        }
      },
      cancel() { reader.cancel(); },
    });
    return new Response(stream, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache, no-transform' } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : '服务器请求失败' }, { status: 500 });
  }
}
