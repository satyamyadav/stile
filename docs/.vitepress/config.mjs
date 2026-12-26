import { defineConfig } from "vitepress";

const site = "https://satyamyadav.github.io/stile/";
const base = "/stile/";
const icon =
  "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'><path fill='#5b8fa3' d='M0 0h7v7H0zM9 0h7v7H9zM0 9h7v7H0z'/><path fill='#ff2e7e' d='M9 9h7v7H9z'/></svg>";

const page = (text, link) => ({ text, link: `/${link}` });

const why = [page("Why Stile", "positioning"), page("How it works", "how-it-works"), page("Live example", "example")];
const useCases = [
  page("Design system owners", "design-system-owners"),
  page("Coding agents", "coding-agents"),
  page("Pull requests", "pull-requests"),
  page("Many projects", "many-projects"),
  page("Migrations and upgrades", "migrations"),
  page("Accessibility and others", "accessibility"),
  page("All the ways to use it", "use-cases"),
];

export default defineConfig({
  // For contributors: read on GitHub
  srcExclude: ["local-testing.md", "examples/**"],
  base,
  cleanUrls: true,
  lang: "en",
  title: "Stile",
  description: "See how much your React code really uses your design system: adoption, tokens and rules, tracked over time.",
  head: [
    ["link", { rel: "icon", href: `data:image/svg+xml,${encodeURIComponent(icon)}` }],
    ["meta", { property: "og:type", content: "website" }],
    ["meta", { property: "og:image", content: `${site}social.png` }],
    ["meta", { name: "twitter:card", content: "summary_large_image" }],
  ],
  transformHead: ({ page, title, description }) => {
    const url = site + page.replace(/(^|\/)index\.md$/, "$1").replace(/\.md$/, "");
    return [
      ["link", { rel: "canonical", href: url }],
      ["meta", { property: "og:url", content: url }],
      ["meta", { property: "og:title", content: title }],
      ["meta", { property: "og:description", content: description }],
    ];
  },
  sitemap: { hostname: site },
  markdown: {
    // Inline code such as sx={{ }} is text, not a Vue expression
    config: (md) => {
      const render = md.renderer.rules.code_inline;
      md.renderer.rules.code_inline = (...args) => render(...args).replace("<code", "<code v-pre");
    },
  },
  themeConfig: {
    logo: { src: `data:image/svg+xml,${encodeURIComponent(icon)}`, alt: "" },
    nav: [
      { text: "Why Stile", link: "/positioning" },
      { text: "Use cases", items: useCases },
      { text: "Docs", link: "/getting-started", activeMatch: "/(getting-started|setups|tokens|how-to|dashboard|server|extending|commands|config|scores|rules|reporters|mcp)$" },
      { text: "Live example", link: "/example" },
    ],
    sidebar: [
      { text: "Start", items: [page("Getting started", "getting-started"), page("Setups", "setups"), page("Tokens", "tokens"), page("How to", "how-to")] },
      { text: "Use cases", items: useCases },
      { text: "Guides", items: [page("Local dashboard", "dashboard"), page("Team server", "server"), page("Extending", "extending")] },
      {
        text: "Reference",
        items: [
          page("Commands", "commands"),
          page("Configuration", "config"),
          page("Scores", "scores"),
          page("Rules", "rules"),
          page("Reporters", "reporters"),
          page("MCP server", "mcp"),
        ],
      },
      { text: "About", items: [...why, page("Changes", "changes"), page("Roadmap", "roadmap")] },
    ],
    search: { provider: "local" },
    socialLinks: [{ icon: "github", link: "https://github.com/satyamyadav/stile" }],
    outline: [2, 3],
    footer: {
      message:
        'MIT licensed. <a href="https://github.com/satyamyadav/stile">Source</a>, <a href="https://www.npmjs.com/package/@stile/cli">npm</a>, <a href="https://github.com/satyamyadav/stile/issues">report a problem</a>',
    },
  },
});
