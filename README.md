# Upwork Lead Scraper (v3)

<div align="left">
<img src="upwork-tool.png" width="200" height="200" />
</div>

**Backend API (POST Method) - https://upwork-lead-scraper.onrender.com/save-data**

**Dashboard - https://upwork-lead-scraper.onrender.com**

**Saved Data - https://upwork-lead-scraper.onrender.com/data.json**

**A lightweight, responsive browser extension content script (`content.js`) that scans Upwork job listings, extracts jobs referencing existing external websites with zero prior proposal/interview activity, supports automated multi-page pagination, and exports leads to JSON or a local dashboard API.**

## Features

- **Smart Lead Filtering:** Scans `article[data-test="JobTile"]` elements and skips any job with existing activity (invites, sent proposals, pending, accepted, declined, or interviewing).
- **Existing Website Extraction:** Automatically parses job descriptions to find external website URLs while filtering out common non-client domains (`upwork.com`, `upwork.net`, `loom.com`, `figma.com`, `github.com`, `drive.google.com`, `docs.google.com`).
- **Automated Pagination:** Navigates through up to 30 pages automatically, scanning each page and stopping gracefully when no Next button is found or the page stops updating.
- **Responsive Floating UI (Desktop & Mobile):**
  - Compact flex-wrap control bar on desktop.
  - Clean 2-column grid anchored neatly to the bottom on mobile (`max-width: 640px`) with `env(safe-area-inset-bottom)` support for notched phones.
- **Background-Safe Open/Hide Toggle:** Clicking the animated floating cog button smoothly hides or reveals the panel using CSS transitions without removing it from the DOM—so background scanning and auto-pagination keep running uninterrupted. Your open/closed state persists in `sessionStorage`.
- **Animated Toggle Button:** Rotates smoothly on hover and toggle, spins continuously when Auto Pages is active, and displays a pulsing amber status dot while running in the background.
- **Export & Dashboard Sync:** Download scraped leads as `upwork-leads.json` or `POST` them directly to a local backend (`http://localhost:3000/save-data`).
- **Deduplication & Persistence:** Stores unique leads in `localStorage` (`upwork_website_jobs_v3`) and tracks pagination state in `sessionStorage` (`upwork_auto_paginate_v3`).

## Installation

1. Create a folder for your extension and place `content.js` inside it alongside a `manifest.json` file (Manifest V3).
2. Add a minimal `manifest.json` targeting Upwork job search pages:

```json
{
  "manifest_version": 3,
  "name": "Upwork Website Lead Scraper",
  "version": "3.0",
  "description": "Scrapes Upwork job listings with existing websites and zero activity.",
  "content_scripts": [
    {
      "matches": ["https://www.upwork.com/*"],
      "js": ["content.js"],
      "run_at": "document_idle"
    }
  ]
}
```

3. Open your browser's Extensions page (e.g., `chrome://extensions/`).
4. Enable **Developer mode**.
5. Click **Load unpacked** and select your extension folder.

## Usage

1. Navigate to an Upwork job search results page.
2. The scraper panel automatically appears in the bottom-right corner and runs an initial scan.
3. Use the panel controls:
   - **Scan:** Manually scans the current page for qualifying job listings.
   - **Auto Pages:** Starts/stops automated pagination across up to 30 pages.
   - **Download JSON:** Downloads all saved leads as `upwork-leads.json`.
   - **Dashboard:** Sends all saved leads via `POST` to `http://localhost:3000/save-data`.
   - **Clear:** Removes all saved leads from `localStorage`.
4. Click the **floating cog button** to hide or show the panel anytime. If Auto Pages is running, the button will spin and glow amber while scraping continues in the background.

## Extracted Data Schema

Each saved lead object contains the following fields (the internal `id` field is stripped during JSON download and Dashboard upload):

```json
{
  "service_name": "Job title",
  "service_details": "Cleaned job description text",
  "payment_status": "Payment verified",
  "location": "Client country/location",
  "spent": "$10K+ spent",
  "rating": "4.9",
  "existing_website": "https://example.com",
  "is_interviewing": "false",
  "total_invite": "",
  "sent": "",
  "pending": "",
  "accepted": "",
  "decliend": "",
  "current_job_link": "https://www.upwork.com/jobs/~..."
}
```

## Storage Keys

| Storage          | Key                       | Purpose                                                          |
| :--------------- | :------------------------ | :--------------------------------------------------------------- |
| `localStorage`   | `upwork_website_jobs_v3`  | Stores the deduplicated array of scraped leads.                  |
| `sessionStorage` | `upwork_auto_paginate_v3` | Tracks whether Auto Pages is running and the current page count. |
| `sessionStorage` | `upwork_ui_open_v3`       | Remembers whether the floating panel is open or hidden.          |

## Notes

- Make sure your local server is running on `http://localhost:3000/save-data` with CORS enabled before clicking **Dashboard**.
- The script respects Upwork's DOM attributes (`data-test="JobTile"`, etc.). If Upwork updates its markup, selectors in `parseArticle()` and `findNextButton()` may need adjustments.
