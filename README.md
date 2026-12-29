# Lab report generator

Upload a client's sample letter, enter the test readings, download the test report as a PDF.
Covers cube, core, brick, sand and metal, WMM, WBM and GSB, bituminous mix, soil and field density reports in the Divisional Research Laboratory, P.W.D. Baloda Bazar layouts.

## Add your Gemini API key

Get a key from [Google AI Studio](https://aistudio.google.com/apikey). **Never put it in a file that is committed, and never in the `public` folder.** This repository is public.

### On your own computer

1. Install [Node.js](https://nodejs.org) 22 or newer.
2. Copy `.env.example` to `.env` and put the key after `GEMINI_API_KEY=`.
3. Run `npm install` once, then `npm start`, and open http://localhost:3000. Jobs are then kept in that browser.

### Online, on Vercel

1. Import this repository in Vercel.
2. In Settings, Environment Variables, add `GEMINI_API_KEY` and `APP_PASSWORD`. Make the password long, because it is all that protects your clients' details and your key.
3. In Storage, create a Blob store with **private** access and connect it to the project.
4. Deploy again.

A device stays logged in for 90 days. Changing `APP_PASSWORD` and deploying again logs every device out. Without a password the app stays open to anyone with the address and saves jobs in the browser only.

GitHub Pages will not work, because it cannot keep the key secret.

## What uses AI

Only reading an uploaded letter or readings sheet. Those pages are sent to Google's Gemini API. Long letters (over about 3 MB) are first held in Google's own file store, page by page, and deleted once they are read. On the unpaid tier, [Google's terms](https://ai.google.dev/gemini-api/terms) say it uses what you send to improve its products and that people may review it, and advise against sending personal or confidential information. On the paid tier it does not use them that way. Client letters carry names, so the paid tier is the safer choice.

All strengths, averages, sieve percentages and the PDF are worked out by fixed formulas in the browser. Pages can also be filled in completely by hand.

## Rules the app keeps

- Readings are typed, copied from the register, or suggested on request with the **Suggest readings (IS / MoRTH)** button on a report page. The app never fills them in silently.
- Suggested readings meet the built-in IS / MoRTH limits for the grade, material, sieve list or samples selected (cube loads average the mix-design target mean strength fck + 1.65 s with cubes within ±15%, core h/d and strength, brick strength and water absorption, sand Zone II and graded metal, WMM / WBM grading, binder minimums and DLC fines, soil LL / PI, compaction ≥ 98%). They are example values, not measurements: the page is marked for checking and needs a tick before download, like copied readings. Pressing the button again on a filled page asks for a second tap before replacing anything.
- Copied, imported and suggested readings need a tick that they match the register.
- Empty fields stop the normal download. "Download anyway" lists them and prints them empty; an average with a missing reading is left empty too.
- A page cannot be downloaded with wrong entries or a testing date in the future.
- The core report uses the lab's own correction factor, 0.1n + 0.78. IS 516 gives 0.11n + 0.78.
- The **Reference & Presets** button shows IS / MoRTH / IRC limits and historical ranges (read-only), fills non-reading template fields (grades, brick sizes, sieve sets, mix designations), and lets you export/import a blank Excel template for real register readings without AI. Imported readings require the same verification tick as copied readings.

Online, jobs are saved in the private Blob store, one file per year, about 20 seconds after the last change. The free Vercel plan includes about 2,000 writes a month and switches storage off for 30 days beyond that. If two devices change the same job, both copies are kept. Uploaded pages are not stored.

Names offered from past jobs come only from finished pages, and are never put in without a click.

## Files

- `public/calc.js` arithmetic and checks, `public/standards.js` IS / MoRTH / IRC limits, non-reading presets and Excel template import, `public/suggest.js` on-request example readings within those limits, `public/report-pdf.js` page layouts, `public/prompts.js` what Gemini is asked, `public/app.js` the screen
- `public/records.js` search, register and saved names, `public/platform.js` login and saving
- `lib/` the server side: `gemini.js`, `pages.js`, `auth.js`, `jobs.js`. `api/` holds the four addresses the page calls; Vercel runs them online and `server.js` on your own computer
- `public/vendor` unmodified copies of jsPDF 4.2.1 (MIT), pdf.js 3.11.174 (Apache 2.0) and SheetJS 0.18.5 (Apache 2.0), without their source map links

Run the tests with `npm test`.
