const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8"
};

export default async (req) => {
  if (req.method === "OPTIONS") return new Response("", { status: 204, headers: cors });
  if (req.method !== "POST") return new Response(JSON.stringify({ error: "Метод не разрешен" }), { status: 405, headers: cors });

  const apiKey = Netlify.env.get("GEMINI_API_KEY");
  if (!apiKey) return new Response(JSON.stringify({ error: "Настройка сервера не завершена: в переменных среды Netlify отсутствует GEMINI_API_KEY." }), { status: 503, headers: cors });

  try {
    const body = await req.json();
    const language = body.language === "ru" ? "Russian" : "English";
    const topic = String(body.topic || "").trim().slice(0, 500);
    Если тема не задана, возвращаем новый Response(JSON.stringify({ error: "Пожалуйста, введите тему." }), { status: 400, headers: cors });

    let prompt;
    if (body.task === "ideas") {
      const count = Math.min(15, Math.max(3, Number(body.count) || 5));
      prompt = `Вы — опытный стратег по созданию короткого контента. Отвечайте ТОЛЬКО в формате JSON, без разметки Markdown. Язык: ${language}. Создайте ровно ${count} оригинальных идей контента для темы: ${topic}. Платформа: ${String(body.platform || "short video").slice(0,80)}. Формат: ${String(body.format || "short video").slice(0,80)}. Целевая аудитория: ${String(body.audience || "general audience").slice(0,200)}. Каждая идея должна иметь привлекательный конкретный заголовок и интригующее вступление. Схема JSON: {"ideas":[{"title":"...","hook":"..."}]}. Избегайте повторяющихся общих идей.`;
    } else if (body.task === "script") {
      const duration = Math.min(600, Math.max(15, Number(body.duration) || 60));
      prompt = `Вы — опытный сценарист коротких видеороликов. Напишите полный, увлекательный сценарий на языке ${language}. Тема: ${topic}. Целевая продолжительность: ${duration} секунд. Тон: ${String(body.tone || "engaging").slice(0,100)}. Цель: ${String(body.goal || "engagement").slice(0,100)}. Платформа: ${String(body.platform || "short video").slice(0,80)}. Структура: мощный цепляющий момент в первые 2 секунды, лаконичное повествование, четкие подсказки к сценам/визуальным эффектам, темп, соответствующий продолжительности, и естественный призыв к действию. Не выдумывайте фактические утверждения или статистику; отмечайте все, что требует проверки фактов. Возвращайте только простой текст с четкими заголовками сцен.`;
    } else {
      return new Response(JSON.stringify({ error: "Неизвестная задача генерации." }), { status: 400, headers: cors });
    }

    const apiResponse = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=" + encodeURIComponent(apiKey), {
      метод: "POST",
      заголовки: { "Content-Type": "application/json" },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.85, maxOutputTokens: body.task === "script" ? 3500 : 2500 } })
    });
    const data = await apiResponse.json();
    если (!apiResponse.ok) {
      const message = data?.error?.message || `Gemini API error (${apiResponse.status})`;
      return new Response(JSON.stringify({ error: message }), { status: 502, headers: cors });
    }
    const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("").trim();
    if (!text) return new Response(JSON.stringify({ error: "Gemini вернул пустой ответ. Попробуйте еще раз." }), { status: 502, headers: cors });

    if (body.task === "ideas") {
      let parsed;
      try { parsed = JSON.parse(text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "")); }
      catch { return new Response(JSON.stringify({ error: "Не удалось обработать идеи ИИ. Пожалуйста, попробуйте еще раз." }), { status: 502, headers: cors }); }
      return new Response(JSON.stringify({ ideas: Array.isArray(parsed.ideas) ? parsed.ideas.slice(0,15) : [] }), { status: 200, headers: cors });
    }
    return new Response(JSON.stringify({ script: text }), { status: 200, headers: cors });
  } catch (error) {
    return new Response(JSON.stringify({ error: error?.message || "Неожиданная ошибка сервера." }), { status: 500, headers: cors });
  }
};
