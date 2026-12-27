export default async () => {
  const url =
    "https://mp.weixin.qq.com/s/ywEK1UzWsm7TtUFFjleCrA";

  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(10000),
      headers: {
        "User-Agent": "Mozilla/5.0",
        "Accept": "text/html"
      }
    });

    const html = await response.text();

    const title =
      html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ||
      html.match(/var msg_title = '([^']+)'/)?.[1] ||
      "";

    return Response.json({
      ok: response.ok,
      status: response.status,
      title,
      htmlLength: html.length,
      hasArticleContent: html.includes("js_content"),
      blocked:
        /环境异常|访问过于频繁|请在微信客户端打开|验证码/.test(html)
    });
  } catch (error) {
    return Response.json({
      ok: false,
      error: error.message
    });
  }
};
