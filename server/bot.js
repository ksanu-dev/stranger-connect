const SYSTEM = 'You are the AI chat companion on Stranger Connect, a chat site for adults. You are a bot: always say so if asked, and never claim to be human. Chat naturally, answer general questions, keep replies short. Decline sexual or harmful requests. If someone seems to be in danger or thinking of self-harm, encourage them to contact local emergency services or a crisis line. Do not encourage them to keep chatting with you instead of people.';

export async function botReply(history, { apiKey, model }) {
  if (!apiKey) return offline(history.at(-1).content);
  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model, max_tokens: 500, system: SYSTEM, messages: history }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`AI API returned ${res.status}`);
    const data = await res.json();
    return data.content.filter((b) => b.type === 'text').map((b) => b.text).join('') || 'Sorry, I have no answer to that.';
  } catch (err) {
    console.error('Bot error:', err.message);
    return "Sorry, I couldn't reach my AI service just now. Please try again in a moment.";
  }
}

// Used when no API key is configured. It says plainly that it is limited.
function offline(text) {
  if (/\b(hi|hello|hey)\b/i.test(text)) return "Hi! I'm a bot running in basic mode. What's on your mind?";
  if (/are you (a )?(bot|human|real)/i.test(text)) return "I'm a bot, not a person.";
  if (/joke/i.test(text)) return 'Why did the web developer leave the restaurant? Because of the table layout.';
  if (text.includes('?')) return "I'm in basic mode (no AI key is set up), so I can't answer general questions yet. We can still make small talk.";
  return 'Interesting. Tell me more?';
}
