# Job application automation

Portal rules checked 2026-12-22. Recheck them before building, since terms change.

## Goal

Automate finding, preparing and tracking applications. You review and submit each one.

## What each source allows

| Source | Finding jobs | Submitting | How we use it |
|---|---|---|---|
| LinkedIn | User Agreement bars bots and scraping | Bots not allowed | You apply by hand, then add the card |
| Indeed | Automated reading not checked | Automating Indeed Apply is banned outside Indeed's official vendors and tools | You apply by hand, then add the card |
| Greenhouse | Public job list, no key | Needs the job board's secret key (held by the employer, inferred from the docs) | Pull listings, submit on their page |
| Lever | Public job list | Needs a key made by the employer's admin | Pull listings, submit on their page |
| Ashby | Public job list, no key mentioned | Public docs describe no submit endpoint | Pull listings, submit on their page |
| Workday, company sites | Not checked | Not checked | Manual until checked |

Sources:
- https://www.linkedin.com/legal/user-agreement (section 8.2)
- https://www.indeed.com/legal (section A, "Applying to Jobs"; only the first part of the page was read)
- https://docs.greenhouse.io/job-board.html
- https://github.com/lever/postings-api
- https://developers.ashbyhq.com/docs/public-job-posting-api

## Pipeline

1. **Discover.** A daily job reads the Greenhouse, Lever and Ashby lists for companies on your watchlist. Filter by title, location and salary (when listed). New matches become "Saved" cards.
2. **Add by hand.** For LinkedIn and Indeed, paste the link and the description text. The app does not fetch those pages.
3. **Score.** Compare each description with your profile and show matching and missing requirements.
4. **Prepare.** Pick a base resume, suggest edits, draft a cover letter and draft answers to common questions. Drafts use only facts from your profile.
5. **Apply.** Open the employer's application page with your answers ready to copy. You submit, then click "Mark applied".
6. **Track.** With read-only email access, detect confirmations, rejections and interview invites, and suggest a card move for you to accept.
7. **Follow up.** Flag applications quiet for 10 days and draft a follow-up. You send it.

A later option is a browser extension that fills fields on employer pages and leaves the submit button to you. Check each site's terms first. Do not run it on LinkedIn or Indeed.

## Data

- **Job:** company, role, location, salary, source, link, description snapshot, deadline
- **Application:** job, stage, date applied, resume version, cover letter, answers, close reason
- **Event:** application, type, date, notes
- **Contact:** name, company, relationship
- **Profile:** experience, skills, resume versions, saved answers
- **Watchlist:** company, job system, board name

## Build order

1. Board, cards and manual entry
2. Watchlist and daily listing import
3. Scoring and drafting
4. Follow-up flags and "Today" view
5. Email tracking
6. Form-filling extension, if still wanted

## Open decisions

- Just you, or shared with others?
- Runs only on your Mac, or hosted so you can reach it from anywhere?
- Target roles, locations and first companies for the watchlist
