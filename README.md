# Tarangini: a company's story from its filings

A page that turns one made-up company's filings into a story a business owner can read quickly, with the detail a CA or lawyer needs underneath.

**Live page:** https://yuwanshi-vats.github.io/tarangini-story/

## What it does
- Headline, key figures and company facts
- Sales and profit charts, and a year-by-year timeline
- What we found in the data and how we handled it
- Source filings with filters
- Print / Save PDF, email, copy and CSV download
- Opens another filings JSON file in the browser. The file is not uploaded anywhere.

## How the parts connect
`filings.json` → `sample.js` → `clean.js` → `index.html`

| File | Role |
|---|---|
| `filings.json` | The data given for the task |
| `sample.js` | The same data as a script, so the page also works when opened from a folder |
| `clean.js` | Checks and converts the data. No page code |
| `index.html` | Layout, charts, timeline and actions |

If `filings.json` changes, `sample.js` must be regenerated.

## Problems found and decisions
| Problem | Decision |
|---|---|
| Filing S1081 listed twice, with two date formats | Read both dates and count it once |
| Rupees, lakhs and crores mixed | Convert to rupees |
| 2023-24 is marked in lakhs but is far too small | Read as crores. **This is an assumption** and is labelled on the page |
| Two sets of 2021-22 accounts | Use the latest and show the earlier figures |
| Loan repaid before it was registered | Flag it and keep the date as filed |
| No 2020-21 accounts | Leave a gap, with no estimate |
| Annual returns missing for some years | Say they are not in this data |

The data has no company status, so the page does not claim the company is "Active". Capital is shown as at incorporation only.

## Limitations
- The unit check only works for a year marked in lakhs with accounts on both sides.
- Loans are matched by lender and amount.
- Dates must be `YYYY-MM-DD` or `DD/MM/YYYY`.
- Files over 5 MB are rejected.
- Email cannot attach the PDF. Save it and attach it yourself.

## Run it
No build step or installation. Download the files into one folder and open `index.html`. The font loads from Google Fonts, with a system font as backup.

## AI use
Built with Claude. Chat exports are in the `ai-chats` folder.
