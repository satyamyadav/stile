<script setup>
import light from "../../images/grafana.png";
import dark from "./grafana-dark.png";
</script>

<template>
  <div class="home">
    <section class="hero">
      <div class="split">
        <div class="stack">
          <h1>Is your design system actually being used?</h1>
          <p>You built the components and tokens. Stile scans your React code and shows where they are used, where they aren't, and whether that is getting better.</p>
          <div class="actions">
            <a class="button" href="./getting-started">Scan your project</a>
            <a href="./example">See a live report</a>
          </div>
          <p class="soft">Open source, MIT licensed. No account or server needed.</p>
        </div>
        <figure>
          <div class="checkout">
            <div class="title">Checkout</div>
            <div class="notes"><span><b>#1d4ed8</b> no token has this value</span><span><b>14</b> use <code>fontSize.body</code></span></div>
            <div class="field">Email</div>
            <div class="notes"><span>From your design system</span></div>
            <div class="pay">Pay now</div>
            <div class="notes"><span><b>#2563eb</b> use <code>color.primary</code></span><span><b>6</b> use <code>radius.md</code></span></div>
            <div class="back">Back</div>
            <div class="notes"><span>From your design system</span><span><b>13</b> spacing, no token has this value</span></div>
          </div>
          <figcaption>It looks right on screen. The scan shows which values were typed by hand.</figcaption>
        </figure>
      </div>
    </section>

    <section class="panel">
      <h2>Every finding has a place and, if one fits, a token</h2>
      <p>Stile reads your code without running it. It checks components, inline styles, stylesheets and Tailwind classes against your design system.</p>
      <figure>
        <pre tabindex="0" aria-label="Terminal output of stile scan">$ npx --no-install stile scan

src/pages/Checkout.tsx
  5:26  warn  tokens  Hardcoded color "#1d4ed8"; no token has this value
  5:46  warn  tokens  Hardcoded fontSize "14"; use token fontSize.body
  8:35  warn  tokens  Hardcoded color "#2563eb"; use token color.primary
  ...

Scores
  Adoption:   80%
  Tokens:     0%
  Compliance: 60%
  Overall:    52%</pre>
        <figcaption>Shortened output from a small demo app.</figcaption>
      </figure>
      <div class="three">
        <div><h3>Adoption</h3><p>The share of component uses that come from your design system.</p></div>
        <div><h3>Tokens</h3><p>The share of style values that come from your tokens, not typed by hand.</p></div>
        <div><h3>Compliance</h3><p>How well the code follows your rules, such as a banned import or a component to retire.</p></div>
      </div>
    </section>

    <section class="tint">
      <h2>Show that it is getting better</h2>
      <p>Each saved scan adds to the history. Open it as an HTML page, chart it on your own machine, or compare all your projects in Grafana on your own server.</p>
      <figure>
        <img class="only-light" :src="light" width="1890" height="1290" loading="lazy" alt="Stile Design System dashboard in Grafana, with score charts for three demo projects over eight weeks." />
        <img class="only-dark" :src="dark" width="1890" height="1290" loading="lazy" alt="Stile Design System dashboard in Grafana, with score charts for three demo projects over eight weeks." />
        <figcaption>Three demo projects, with sample dates.</figcaption>
      </figure>
      <p><a href="./dashboard">Charts on your machine</a> or <a href="./many-projects">dashboards for many projects</a></p>
    </section>

    <section class="panel">
      <h2>Use it where the code gets written</h2>
      <div class="three">
        <div>
          <h3>With coding agents</h3>
          <p>A skill has Claude Code, Codex and others look up your tokens first, check their changes, and ask when no token fits.</p>
          <a href="./coding-agents">Add the skill</a>
        </div>
        <div>
          <h3>In pull requests</h3>
          <p>Check only the files a pull request touches, and fail the build on the problems you choose.</p>
          <a href="./pull-requests">Set up CI</a>
        </div>
        <div>
          <h3>With your own rules</h3>
          <p>Add rules, scores and destinations as a file or package. Stile itself stays unchanged.</p>
          <a href="./extending">Extend it</a>
        </div>
      </div>
    </section>

    <section class="tint">
      <div class="split top">
        <div class="stack">
          <h2>Scan your project</h2>
          <pre tabindex="0" aria-label="Commands to install and run Stile">npm install -D @stile/cli
npx --no-install stile init
npx --no-install stile scan
npx --no-install stile report</pre>
          <p><code>init</code> finds your UI folder or library and collects tokens from CSS variables, Tailwind, MUI, Ant Design or Chakra. Check what it found, then scan. Needs Node.js 22.13 or later.</p>
          <a href="./getting-started">Read the getting started guide</a>
        </div>
        <div class="stack">
          <h2>Good to know</h2>
          <ul>
            <li>It reads JavaScript and TypeScript with JSX. Vue, Svelte and Angular templates are not read.</li>
            <li>Adoption compares components. Plain HTML tags such as <code>&lt;button&gt;</code> are not counted.</li>
            <li>It checks code, not the rendered page, so it can't judge contrast or layout.</li>
            <li>Results stay on your machine unless you set up somewhere to send them.</li>
          </ul>
          <a href="./positioning">Compare it with other tools</a>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.home { --stray: var(--vp-c-brand-1); --line: var(--vp-c-divider); --panel: var(--vp-c-bg); color: var(--vp-c-text-1); font-size: 17px; line-height: 1.55; }
.dark .home { --panel: #0d3040; }
.hero, .tint { background: #dff1f7; }
.dark .hero, .dark .tint { background: #06222e; }
.panel { background: var(--panel); }
section { padding: clamp(40px, 6vw, 84px) max(5vw, 18px, calc((100% - 1160px) / 2)); }
section > * + * { margin-top: 24px; }
.split { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 400px), 1fr)); gap: clamp(28px, 5vw, 64px); align-items: center; }
.split.top { align-items: start; }
.split > *, .stack > *, .checkout > *, .three > * { min-width: 0; }
.stack { display: grid; gap: 20px; justify-items: start; }
.stack > pre { width: 100%; }
h1, h2, h3 { line-height: 1.08; letter-spacing: -0.02em; font-weight: 700; text-wrap: balance; }
h1 { font-size: clamp(36px, 5.4vw, 60px); }
h2 { font-size: clamp(28px, 3.6vw, 40px); }
h3 { font-size: 21px; }
p { max-width: 62ch; }
a { text-decoration: underline; text-underline-offset: 3px; }
a:focus-visible, pre:focus-visible { outline: 3px solid var(--stray); outline-offset: 3px; }
code { font-size: 0.9em; overflow-wrap: anywhere; }
pre { padding: 20px; overflow-x: auto; font-size: 14px; line-height: 1.6; background: #06222e; color: #e6f5fa; border-radius: 10px; }
.dark pre { background: #041a24; }
img { width: 100%; height: auto; border: 1px solid var(--line); border-radius: 10px; }
.dark .only-light, html:not(.dark) .only-dark { display: none; }
figcaption { margin-top: 12px; font-size: 15px; }
.soft, figcaption { color: var(--vp-c-text-2); }
.actions { display: flex; flex-wrap: wrap; gap: 12px 24px; align-items: center; }
.button { padding: 12px 22px; border-radius: 8px; background: var(--vp-c-text-1); color: var(--vp-c-bg); font-weight: 600; text-decoration: none; }
/* The demo checkout, each part beside what the scan says about it */
.checkout { background: #fff; border-radius: 14px; padding: clamp(18px, 3vw, 32px); display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr); gap: 22px 20px; align-items: center; }
.dark .checkout { background: #0d3040; }
.checkout > :nth-child(odd) { font-weight: 600; }
.title { color: #1d4ed8; font-size: 25px; }
.dark .title { color: #8db0ff; }
.field { border: 1px solid var(--line); border-radius: 6px; padding: 9px 12px; color: var(--vp-c-text-2); font-weight: 400 !important; }
.pay { background: #2563eb; color: #fff; border-radius: 6px; padding: 11px; text-align: center; }
.back { border: 1px solid var(--line); border-radius: 6px; padding: 10px; text-align: center; }
.notes { font-size: 15px; line-height: 1.4; display: grid; gap: 6px; padding-left: 14px; border-left: 2px solid var(--line); }
.notes b { color: var(--stray); }
.three { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr)); gap: 32px clamp(24px, 4vw, 56px); }
.three > div { display: grid; gap: 10px; align-content: start; justify-items: start; }
ul { list-style: disc; padding-left: 20px; display: grid; gap: 10px; max-width: 62ch; }
</style>
