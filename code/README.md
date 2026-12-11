# sv

## Local collaborative Verse Sets

Stage 2 runs with Node 24 and two loopback processes. Set the same
`COLLABORATION_LOCAL_SECRET` in both terminals. In the sync terminal, set
`COLLABORATION_LOCAL_ORIGIN=http://127.0.0.1:5173` and run
`npm run dev:collaboration`. The default sync port is 4176. Set
`COLLABORATION_LOCAL_PORT` in both terminals to override it.

Run `npm run dev -- --host 127.0.0.1 --port 5173 --strictPort` with the normal
app environment in the second terminal. Open Verse Sets and choose **Share**
then **Create shared draft** on a saved set. Sign into the same account in a
second local browser session and select the draft in the set list. The sync
service stores binary draft state in `.collaboration.sqlite`. Set
`COLLABORATION_LOCAL_DB` in the sync terminal to use another database file.

This slice uses the local app session and is disabled in production builds.
Sharing across accounts by verified email, offline browser storage, and
publishing are planned for later stages.

Set `PLAYWRIGHT_COLLABORATION=1` and run
`npm run test:browser -- tests/browser/collaboration.spec.ts` to run the two-session
sync and restart regression using local fixtures.

Everything you need to build a Svelte project, powered by [`sv`](https://github.com/sveltejs/cli).

## Creating a project

If you're seeing this, you've probably already done this step. Congrats!

```sh
# create a new project
npx sv create my-app
```

To recreate this project with the same configuration:

```sh
# recreate this project
npx sv create --template minimal --types ts --add prettier eslint --install npm code
```

## Developing

Once you've created a project and installed dependencies with `npm install` (or `pnpm install` or `yarn`), start a development server:

```sh
npm run dev

# or start the server and open the app in a new browser tab
npm run dev -- --open
```

## Building

To create a production version of your app:

```sh
npm run build
```

You can preview the production build with `npm run preview`.

> To deploy your app, you may need to install an [adapter](https://svelte.dev/docs/kit/adapters) for your target environment.

## Browser regression tests

From `code/`, install the dependencies and browser, then start the suite:

```sh
npm ci
npx playwright install chromium
npm run test:browser
```

Playwright starts SvelteKit with local Bible and gateway fixtures. The suite uses synthetic data and needs no service credentials. Set `PLAYWRIGHT_CHANNEL=msedge` to use an installed Microsoft Edge or `PLAYWRIGHT_PORT` to use a different local port.

The search loading regressions in [the test plan](../TEST_PLAN.md) are expected failures after the browser reaches the loading state. Healthy lookups and failure-case setup must still pass. The recovery checks require the spinner to clear within five seconds, a visible error, and a successful in-page retry. Set `SEARCH_STRICT=1` to surface those failures as a nonzero test result. Remove the expected-failure annotation when the recovery behavior is fixed.

Run `npm run test:unit` for the Bible reference parser and OSIS-to-USFM mapping tests. They use Node's test runner and the existing TypeScript loader.

Use `npm run test:browser -- bible-provider` to run the Bible provider and initial page-load cases.

Use `npm run test:browser -- set-persistence` to run the set editor against a stateful gateway fixture.

Use `npm run test:browser -- set-file` for JSON download and import coverage.

Use `npm run test:browser -- auth-session` to run client authentication and session navigation cases.

Use `npm run test:browser -- search-presentation` for search ordering and presentation controls.

Use `npm run test:browser -- set-access` for the set access boundary and unavailable email-export cases.
