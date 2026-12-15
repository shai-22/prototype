# HIKARI Supply OS

Poultry supply and animal-feed store operations prototype built with Astro. Store data and the demo owner account are kept in the current browser; there is no shared backend.

## Run locally

From the repository root, with Node.js 22.23.4 or newer:

```sh
npm ci --prefix poultry-supply
npm --prefix poultry-supply run dev
```

Open `http://localhost:4321/prototype/poultry-supply/`.

To build the static site:

```sh
npm --prefix poultry-supply run build
```

## Deploy to GitHub Pages

The `Deploy poultry-supply to GitHub Pages` workflow builds on pushes to `main` that change this app and can also be started manually from the Actions tab. In repository Settings → Pages, set the build and deployment source to **GitHub Actions**. The site is published at `https://shai-22.github.io/prototype/poultry-supply/`.

Data is browser-local and is not shared or backed up. This prototype's client-side account is not a substitute for production authentication.
