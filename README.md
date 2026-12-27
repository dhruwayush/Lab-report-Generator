# Lab report generator

Upload a client's sample letter, enter the test readings, download the test report as a PDF.
Covers cube, core, brick, sand and metal, and WMM reports in the Divisional Research Laboratory, P.W.D. Baloda Bazar layouts.

## Add your Gemini API key

Get a key from [Google AI Studio](https://aistudio.google.com/apikey). **Never put it in a file that is committed, and never in the `public` folder.** This repository is public.

### On your own computer

1. Install [Node.js](https://nodejs.org) 20.12 or newer.
2. Copy `.env.example` to `.env` and put the key after `GEMINI_API_KEY=`.
3. Run `npm start` and open http://localhost:3000. There is nothing to install.

### Online, on Vercel

1. Import this repository in Vercel.
2. In Settings, Environment Variables, add `GEMINI_API_KEY` and an `APP_PASSWORD` of your choice.
3. Deploy again. The app asks for the password before it reads a file, so strangers cannot use up your key. Without `APP_PASSWORD`, reading stays switched off online.

GitHub Pages will not work, because it cannot keep the key secret.

## What uses AI

Only reading an uploaded letter or readings sheet. Those pages are sent to Google's Gemini API. On the unpaid tier, [Google's terms](https://ai.google.dev/gemini-api/terms) say it uses what you send to improve its products and that people may review it, and advise against sending personal or confidential information. On the paid tier it does not use them that way. Client letters carry names, so the paid tier is the safer choice.

All strengths, averages, sieve percentages and the PDF are worked out by fixed formulas in the browser. Pages can also be filled in completely by hand.

## Rules the app keeps

- Readings are typed or copied from the register. The app never fills in, suggests or adjusts one.
- Copied readings need a tick that they match the register.
- A page cannot be downloaded with missing readings or a testing date in the future.
- The core report uses the lab's own correction factor, 0.1n + 0.78. IS 516 gives 0.11n + 0.78.

Jobs are kept in the browser on that computer only. Uploaded pages are not stored.

## Files

- `public/calc.js` arithmetic and checks, `public/report-pdf.js` page layouts, `public/prompts.js` what Gemini is asked, `public/app.js` the screen
- `lib/gemini.js` the call to Gemini, used by `server.js` (own computer) and `api/read.js` (Vercel)
- `public/vendor` unmodified copies of jsPDF 4.2.1 (MIT), pdf.js 3.11.174 (Apache 2.0) and SheetJS 0.18.5 (Apache 2.0), without their source map links

Run the tests with `npm test`.
