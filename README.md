# Boardroom

**Big decisions? Ask your board.**

Boardroom gives small business owners a board of five AI advisors. Each advisor runs on a different AI, they debate your decision, and you get one clear verdict and a 3-step plan in about a minute.

| Advisor | Default AI | Job |
|---|---|---|
| Marketing Advisor | ChatGPT | Turns your idea into a message people notice |
| Finance Advisor | Claude | Works through costs, margins and the math |
| Customer Voice | Gemini | Speaks as your customer would |
| Challenger | Grok | Says the hard thing nobody else will |
| Researcher | Kimi | Checks the live web for what similar businesses have done |

Users can switch any advisor to a different AI from the sidebar.

## How a meeting works

1. The owner describes a decision (business name and type are optional).
2. The board asks 2–3 follow-up questions. The owner answers or skips them.
3. All advisors answer at the same time, each on its own AI. The Researcher also searches the web and shows its sources.
4. The Challenger reads the others and pushes back on the weakest point, and the advisor it challenged responds.
5. Claude writes the verdict (**Yes**, **No** or **Yes, with changes**), a confidence score, the reasons on both sides and a 3-step plan.

Follow-up questions start a new round with the same board.

## Run it locally

You need [Node.js](https://nodejs.org) 18 or newer and an [OpenRouter](https://openrouter.ai) API key with a few dollars of credit. There are no packages to install.

```bash
git clone https://github.com/heyitsrhoda/Boardroom.git
cd Boardroom
cp .env.example .env        # then paste your key into OPENROUTER_API_KEY
npm start                   # opens on http://localhost:3000
```

## How it's built

- `server.js`: a small Node server with no dependencies. It serves the site and is the only thing that talks to OpenRouter, so the API key never reaches the browser. Each endpoint has a fixed prompt for one step of the meeting, and there's a simple per-visitor rate limit.
- `public/`: the app (plain HTML, CSS and JavaScript). Decisions and AI choices are saved in the visitor's browser.
- **Models:** on start-up the server picks the newest model from each provider on OpenRouter. To pin one, set `MODEL_CHATGPT`, `MODEL_CLAUDE`, `MODEL_GEMINI`, `MODEL_GROK` or `MODEL_KIMI` in `.env`. The models in use are printed when the server starts.

## Deploy

Any host that runs Node works (Render, Railway, Fly.io, a VPS). Set the start command to `npm start` and add `OPENROUTER_API_KEY` as an environment variable or secret. Optional: `CONTACT_EMAIL`, `SITE_URL`, `RATE_LIMIT`.

## Notes

- Keep your `.env` out of Git; it's already in `.gitignore`.
- Each meeting makes about 8 AI calls. Set a credit limit on your OpenRouter key.
- Boardroom gives AI-generated opinions to help you think. It's not financial or legal advice.

Built at the Bluehost Small Business AI Builder Tour, NYC, December 2026.
