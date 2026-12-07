# Open Roll

Open Roll is a civic web app for exploring U.S. federal and state representatives, congressional roll-call votes, legislation, and campaign-finance context for your area. The live deployment runs on Cloudflare Workers at https://open-roll.spud-fleet.workers.dev.

This project is open source under the [MIT License](LICENSE).

## Repository layout

- `app/` — TanStack Start application (UI, API routes, Workers build)
- `scripts/` — helper scripts for local build, dev, deploy, and CI gates

## Requirements

- Node.js 22+
- npm

API keys for upstream data sources are required at runtime (see [Data sources and terms](#data-sources-and-terms)). Set them in your shell or Cloudflare Worker secrets; do not commit keys to the repository.

| Variable | Used for |
| --- | --- |
| `CONGRESS_API_KEY` | [Congress.gov API](https://api.congress.gov/) |
| `FEC_API_KEY` | [OpenFEC API](https://api.open.fec.gov/developers/) |
| `OPENSTATES_API_KEY` | [Open States API v3](https://v3.openstates.org/) |

Optional: `VITE_AUTH_ENABLED` (defaults to `"false"` via `app/app-env.defaults.json`; override with environment or an untracked `app/.grok/app-env.json` for local experiments).

## Develop, test, and build

From the repository root:

```bash
cd app
npm ci
npm run dev          # http://0.0.0.0:8080 with API keys in the environment
npm run lint
npm run typecheck
npm test
npm run build
```

Or run the full gate sequence from the repo root (exits on first failure):

```bash
./scripts/gate.sh
```

Wrapper scripts in `scripts/` (`build.sh`, `dev.sh`, `wr.sh`) resolve paths relative to the repository and assume the app lives in `app/`.

Deploy (requires Cloudflare credentials in the environment):

```bash
cd app && npm run deploy
```

The default public hostname for production builds is `open-roll.spud-fleet.workers.dev` (configured in `app/vite.config.ts` and `scripts/build.sh`).

## Data sources and terms

Open Roll aggregates public legislative and campaign-finance data. You are responsible for complying with each provider’s terms when you run or redeploy the app.

### Congress.gov API

Congress.gov data are **works of the U.S. Government** and not subject to copyright in the United States ([17 U.S.C. § 105](https://www.copyright.gov/title17/92chap1.html#105)). The Library of Congress asks that applications **identify the source** and **include the letter “©”** when displaying Congress.gov material. See the [Congress.gov API attribution and copyright guidance](https://library.congress.gov/apis/cc-by-faqs).

Access requires an API key from [api.data.gov](https://api.data.gov/signup/). Keep `CONGRESS_API_KEY` out of source control.

### FEC (OpenFEC) data

Campaign-finance data come from the Federal Election Commission via the [OpenFEC API](https://api.open.fec.gov/developers/).

Federal law restricts use of **individual contributor** information. [52 U.S.C. § 30111(a)(4)](https://uscode.house.gov/view.xhtml?req=granuleid:USC-prelim-title52-section30111&num=0&edition=prelim) provides that such information may not be sold, used to solicit contributions, or used for commercial purposes. **Open Roll does not sell contributor data, solicit contributions, or use FEC individual contributor records for commercial purposes.**

See also the FEC’s [restrictions on the use of report information](https://www.fec.gov/updates/fec-restrictions-on-the-use-of-report-information/) and the [OpenFEC API terms](https://api.open.fec.gov/developers/).

### Open States

State legislator and bill metadata are fetched from the [Open States API v3](https://v3.openstates.org/). Register for an API key via [Open States / Plural Policy](https://open.pluralpolicy.com/accounts/profile/).

Per the [Open States Terms of Service](https://open.pluralpolicy.com/tos/): **no attribution is required** for data obtained via Open States; Open States makes **no copyright claim** over the data it collects and publishes. Attribution is appreciated but must not imply affiliation or endorsement. Usage is subject to API access limits and the full terms. Keep `OPENSTATES_API_KEY` out of source control.