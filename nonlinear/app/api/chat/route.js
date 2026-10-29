export const runtime = 'nodejs'

export async function POST(request) {
  try {
    const { apiKey, messages } = await request.json()
    if (!apiKey) return Response.json({ error: '缺少 API Key' }, { status: 400 })

    const upstream = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'deepseek-chat',
        messages: messages.map(m => ({ role: m.role, content: m.content })),
        stream: true,
      }),
    })

    if (!upstream.ok) {
      const raw = await upstream.text()
      let msg = `请求失败 (${upstream.status})`
      try { const j = JSON.parse(raw); msg = j?.error?.message || msg } catch {}
      return Response.json({ error: msg }, { status: upstream.status })
    }

    return new Response(upstream.body, {
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
      },
    })
  } catch (err) {
    return Response.json({ error: '服务器异常：' + err.message }, { status: 500 })
  }
}