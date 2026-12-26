<script setup>
import { withBase } from "vitepress";
const report = withBase("/demo-report.html");
</script>

<template>
  <p><a :href="report" target="_blank">Open the report in its own tab</a></p>
  <iframe :src="report" title="Stile report for a demo app" loading="lazy"></iframe>
</template>

<style scoped>
iframe { width: 100%; height: 900px; border: 1px solid var(--vp-c-divider); border-radius: 10px; }
</style>
