# svatbataMI — сайтът (лицевата част)

Next.js 16 (App Router) + React 19 + TypeScript + Tailwind CSS 4. Браузърът говори само
със сървъра на Next.js; той говори със сървъра на Django (`../backend`) през `src/lib/api`.

## Команди

Node.js е в `C:\Program Files\nodejs`. От тази папка:

```powershell
npm install          # веднъж
npm run dev          # пускане на компютъра (http://localhost:3000)
npm run lint         # проверка на кода
npm run typecheck    # проверка на типовете
npm test             # пробите
npm run build        # строене за качване
```

Настройките са в `.env.example` — копирайте го като `.env.local`.

## Подредба

- `src/app` — адресите (страниците); тънки, само сглобяват екрани. `(site)` — публичните,
  `(account)` — след вход.
- `src/modules/<модул>` — екраните на всеки модул (`be`, `mg`, …). Модулите на фирмите не
  се ползват един друг.
- `src/ui` — общите части (бутони, полета, карти, знаци на модулите).
- `src/lib` — връзката със сървъра, входът, адресите, форматите.
- `src/i18n/bg` — всички текстове на български.
- `src/proxy.ts` — тече преди страниците (в Next.js 16 бившият `middleware`): подновява входа
  (`src/lib/session/proxySession.ts`) и дава „Няма такава страница“ с 404 за фирма, която я
  няма (`src/lib/firmGate.ts`).
- `src/test/rules` — пробите, които пазят правилата от `../CLAUDE.md`.

Какво се показва според сървъра (`GET /api/status/`, `is_demo` в `/api/auth/me/`) е описано
в `../README.md`, раздел „Сайтът (лицевата част)“.
