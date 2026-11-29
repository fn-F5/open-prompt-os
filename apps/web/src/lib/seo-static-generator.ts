import {
  DEFAULT_CURATED_TEMPLATES,
  DEFAULT_PRICING_PLANS,
  type PromptTemplate,
} from "@open-prompt-os/contracts";
import { DOCS_CATALOG, type DocArticle, HOME_AEO_FAQS } from "../content/docs-catalog.js";
import {
  DEFAULT_SITE_URL,
  SITE_NAME,
  SOCIAL_OG_IMAGE_PATH,
  STATIC_ROUTE_SEO,
  type SeoMetadata,
  buildCanonicalUrl,
  buildDocArticleSeo,
  buildPricingSeo,
  buildTemplateDetailSeo,
  buildTemplateGallerySeo,
} from "./seo.js";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function generateLlmsTxt(
  origin = DEFAULT_SITE_URL,
  templates: readonly PromptTemplate[] = DEFAULT_CURATED_TEMPLATES,
  docs: readonly DocArticle[] = DOCS_CATALOG,
): string {
  const cleanOrigin = origin.replace(/\/+$/, "");
  const lines: string[] = [
    `# ${SITE_NAME}`,
    "",
    "> The Operating System for Prompts — a full-lifecycle platform for compiling, diagnosing (Prompt Autopsy), reverse-engineering, organizing, and dispatching structured AI prompts across ChatGPT, Claude, Gemini, Imagen, FLUX, Veo, and Sora. Privacy by default: we never train on user prompts.",
    "",
    "## Core Product Surfaces",
    "",
    `- [Reverse Engineer — Image & Video to Prompt Generator](${cleanOrigin}/): Upload PNG, JPEG, or WebP images, video clips, or YouTube links to extract lighting, camera motion, style, and copy-ready prompts.`,
    `- [Video to Prompt Generator](${cleanOrigin}/video-to-prompt): Upload an MP4, WebM, MOV clip or public YouTube link (up to 30s) to extract camera motion, lighting, and a copy-ready prompt for Veo, Sora, or Runway.`,
    `- [Prompt Compiler — AI Prompt Generator & Builder](${cleanOrigin}/compile): Guided multi-modal AI prompt builder (Text, Image, Video) with CO-STAR, RISE, CARE, and Chain-of-Thought frameworks and one-click dispatch.`,
    `- [Improve & Prompt Autopsy — AI Prompt Optimizer & Improver](${cleanOrigin}/improve): Structural prompt optimizer, rewriter, and root-cause debugger across 8 diagnostic categories.`,
    `- [Template Gallery — AI Prompt Templates & Library](${cleanOrigin}/templates): Curated, permissively licensed prompt blueprints with [Variable] parameters.`,
    `- [Documentation Hub](${cleanOrigin}/docs): Answer-First prompt engineering guides and framework comparisons.`,
    `- [Pricing](${cleanOrigin}/pricing): Instant free anonymous tier plus Pro and Team plans.`,
    "",
    "## Documentation & Guides",
    "",
    ...docs.map((doc) => `- [${doc.title}](${cleanOrigin}/docs/${doc.slug}): ${doc.description}`),
    "",
    "## Curated Prompt Blueprints",
    "",
    ...templates.map(
      (tpl) =>
        `- [${tpl.title}](${cleanOrigin}/templates/${tpl.slug}) (${tpl.mode.toUpperCase()} · ${tpl.frameworkBadge}): ${tpl.useCase}`,
    ),
    "",
    "## Full Context Corpus",
    "",
    `- [Complete Markdown Knowledge Base](${cleanOrigin}/llms-full.txt): Concatenated documentation, framework matrices, diagnostic taxonomy, FAQs, and template specifications.`,
    `- [XML Sitemap](${cleanOrigin}/sitemap.xml): Machine-readable index of all public pages.`,
    "",
  ];

  return lines.join("\n");
}

export function generateLlmsFullTxt(
  origin = DEFAULT_SITE_URL,
  templates: readonly PromptTemplate[] = DEFAULT_CURATED_TEMPLATES,
  docs: readonly DocArticle[] = DOCS_CATALOG,
): string {
  const cleanOrigin = origin.replace(/\/+$/, "");
  const parts: string[] = [
    `# ${SITE_NAME} — Complete Reference Corpus`,
    "",
    `Canonical URL: ${cleanOrigin}/`,
    "Privacy Policy: Zero model training on user prompts, failed outputs, or uploaded images. Telemetry redacts prompt content and secrets.",
    "",
    "---",
    "",
    "## Frequently Asked Questions (Canonical Answers)",
    "",
  ];

  for (const faq of HOME_AEO_FAQS) {
    parts.push(`### ${faq.question}`, "", faq.answer, "");
  }

  parts.push("---", "", "## Documentation Guides", "");

  for (const doc of docs) {
    parts.push(
      `### ${doc.title}`,
      `URL: ${cleanOrigin}/docs/${doc.slug}`,
      `Category: ${doc.category}`,
      "",
      `> **Direct Answer:** ${doc.tldrAnswer}`,
      "",
    );

    for (const section of doc.sections) {
      parts.push(`#### ${section.heading}`, "");
      for (const p of section.paragraphs) {
        parts.push(p, "");
      }
      if (section.bullets) {
        for (const b of section.bullets) {
          parts.push(`- ${b}`);
        }
        parts.push("");
      }
      if (section.table) {
        parts.push(`| ${section.table.headers.join(" | ")} |`);
        parts.push(`| ${section.table.headers.map(() => "---").join(" | ")} |`);
        for (const row of section.table.rows) {
          parts.push(`| ${row.join(" | ")} |`);
        }
        parts.push("");
      }
      if (section.codeBlock) {
        parts.push("```text", section.codeBlock, "```", "");
      }
    }

    if (doc.faqs.length > 0) {
      for (const faq of doc.faqs) {
        parts.push(`**Q: ${faq.question}**`, `${faq.answer}`, "");
      }
    }
  }

  parts.push("---", "", "## Curated Prompt Templates", "");

  for (const tpl of templates) {
    parts.push(
      `### ${tpl.title}`,
      `URL: ${cleanOrigin}/templates/${tpl.slug}`,
      `Mode: ${tpl.mode} | Category: ${tpl.category} | Framework: ${tpl.frameworkBadge}`,
      `Compatible Models: ${tpl.compatibleModels.join(", ")}`,
      "",
      tpl.useCase,
      "",
      "```markdown",
      tpl.compiledTemplate,
      "```",
      "",
    );
  }

  return parts.join("\n");
}

export interface SitemapUrlEntry {
  readonly loc: string;
  readonly lastmod?: string;
  readonly changefreq: "daily" | "weekly" | "monthly";
  readonly priority: string;
}

export function generateSitemapXml(
  origin = DEFAULT_SITE_URL,
  templates: readonly PromptTemplate[] = DEFAULT_CURATED_TEMPLATES,
  docs: readonly DocArticle[] = DOCS_CATALOG,
): string {
  const cleanOrigin = origin.replace(/\/+$/, "");
  const urls: SitemapUrlEntry[] = [
    { loc: `${cleanOrigin}/`, changefreq: "weekly", priority: "1.0" },
    { loc: `${cleanOrigin}/video-to-prompt`, changefreq: "weekly", priority: "0.9" },
    { loc: `${cleanOrigin}/compile`, changefreq: "weekly", priority: "0.9" },
    { loc: `${cleanOrigin}/improve`, changefreq: "weekly", priority: "0.9" },
    { loc: `${cleanOrigin}/templates`, changefreq: "daily", priority: "0.9" },
    { loc: `${cleanOrigin}/docs`, changefreq: "weekly", priority: "0.9" },
    { loc: `${cleanOrigin}/pricing`, changefreq: "monthly", priority: "0.8" },
    ...docs.map((doc) => ({
      loc: `${cleanOrigin}/docs/${doc.slug}`,
      lastmod: doc.updatedAt.slice(0, 10),
      changefreq: "weekly" as const,
      priority: "0.8",
    })),
    ...templates.map((tpl) => ({
      loc: `${cleanOrigin}/templates/${tpl.slug}`,
      lastmod: tpl.updatedAt.slice(0, 10),
      changefreq: "weekly" as const,
      priority: "0.8",
    })),
  ];

  const items = urls
    .map((u) => {
      const lastmodTag = u.lastmod ? `\n    <lastmod>${escapeXml(u.lastmod)}</lastmod>` : "";
      return `  <url>\n    <loc>${escapeXml(u.loc)}</loc>${lastmodTag}\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`;
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${items}\n</urlset>\n`;
}

export interface PrerenderRouteSpec {
  readonly path: string;
  readonly meta: SeoMetadata;
  readonly staticBodyHtml: string;
}

function renderStaticHeaderAndFooter(mainHtml: string): string {
  const headerHtml = `<header><nav aria-label="Primary navigation"><a href="/">Reverse Engineer</a> · <a href="/video-to-prompt">Video to Prompt</a> · <a href="/compile">Prompt Compiler</a> · <a href="/improve">AI Prompt Optimizer</a> · <a href="/templates">Templates</a> · <a href="/docs">Docs</a> · <a href="/pricing">Pricing</a></nav></header>`;
  const footerHtml = `<footer><nav aria-label="Footer navigation"><a href="/">Reverse Engineer</a> · <a href="/video-to-prompt">Video to Prompt Generator</a> · <a href="/compile">Prompt Compiler</a> · <a href="/improve">AI Prompt Optimizer &amp; Prompt Autopsy</a> · <a href="/templates">Template Gallery</a> · <a href="/pricing">Pricing</a> · <a href="/docs">Documentation Hub</a> · <a href="/docs/getting-started">Getting Started</a> · <a href="/docs/prompt-frameworks-costar-rise-care-cot">CO-STAR, RISE, CARE &amp; CoT</a> · <a href="/docs/reverse-engineering-prompts">Reverse Engineer Guide</a> · <a href="/docs/prompt-autopsy-and-debugging">Prompt Autopsy Guide</a> · <a href="/docs/privacy-and-security">Privacy &amp; Security</a> · <a href="/llms.txt">llms.txt</a> · <a href="/sitemap.xml">sitemap.xml</a> · <a href="https://github.com/fn-F5/open-prompt-os" rel="noopener noreferrer">GitHub</a></nav></footer>`;
  return `${headerHtml}${mainHtml}${footerHtml}`;
}

function renderStaticDocBody(doc: DocArticle): string {
  const sectionsHtml = doc.sections
    .map((s) => {
      const paragraphsHtml = s.paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join("");
      const bulletsHtml =
        s.bullets && s.bullets.length > 0
          ? `<ul>${s.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join("")}</ul>`
          : "";
      const tableHtml = s.table
        ? `<table><thead><tr>${s.table.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join("")}</tr></thead><tbody>${s.table.rows.map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table>`
        : "";
      const codeHtml = s.codeBlock ? `<pre><code>${escapeHtml(s.codeBlock)}</code></pre>` : "";
      return `<section><h2>${escapeHtml(s.heading)}</h2>${paragraphsHtml}${bulletsHtml}${tableHtml}${codeHtml}</section>`;
    })
    .join("");

  const faqsHtml =
    doc.faqs.length > 0
      ? `<section><h2>Frequently Asked Questions</h2>${doc.faqs.map((faq) => `<div><h3>${escapeHtml(faq.question)}</h3><p>${escapeHtml(faq.answer)}</p></div>`).join("")}</section>`
      : "";

  const extraLinkHtml =
    doc.slug === "reverse-engineering-prompts"
      ? `<p>Try the live <a href="/video-to-prompt">Video to Prompt Generator</a> or <a href="/">Image Reverse Engineer</a>.</p>`
      : doc.slug === "prompt-autopsy-and-debugging"
        ? `<p>Try the live <a href="/improve">AI Prompt Optimizer &amp; Prompt Autopsy</a>.</p>`
        : `<p>Try the <a href="/compile">Prompt Compiler</a> or browse the <a href="/docs">Documentation Hub</a>.</p>`;

  return renderStaticHeaderAndFooter(
    `<main class="mx-auto max-w-4xl px-4 py-10 space-y-4"><article><h1>${escapeHtml(doc.title)}</h1><p><strong>Direct Answer:</strong> ${escapeHtml(doc.tldrAnswer)}</p>${sectionsHtml}${faqsHtml}${extraLinkHtml}</article></main>`,
  );
}

export function buildPrerenderRoutes(
  origin = DEFAULT_SITE_URL,
  templates: readonly PromptTemplate[] = DEFAULT_CURATED_TEMPLATES,
  docs: readonly DocArticle[] = DOCS_CATALOG,
): PrerenderRouteSpec[] {
  const routes: PrerenderRouteSpec[] = [
    {
      path: "/",
      meta: STATIC_ROUTE_SEO.home(HOME_AEO_FAQS, origin),
      staticBodyHtml: renderStaticHeaderAndFooter(
        `<main class="mx-auto max-w-[1360px] px-4 py-10 space-y-6"><h1>Prompts are trade secrets creators rarely share</h1><p>Top creators guard the exact wording behind studio-grade AI results. Use Open Prompt OS as your image-to-prompt, <a href="/video-to-prompt">video-to-prompt</a>, and <a href="/compile">AI prompt builder</a> for ChatGPT, Claude, Gemini, Imagen, FLUX, and Veo.</p><section><h2>Image-to-Prompt &amp; Video-to-Prompt Reverse Engineer</h2><p>Stop guessing why an AI generation missed the mark. Reverse-engineer reference images, video clips, and YouTube links into 6-axis visual prompts and structured blueprints.</p></section><section><h2>AI Prompt Optimizer &amp; Autopsy — Find out why a prompt failed</h2><p><a href="/improve">AI Prompt Optimizer &amp; Prompt Autopsy</a> compares your original prompt against a failed AI response across 8 diagnostic categories and produces a repaired specification.</p></section><section><h2>Everything you need to write better prompts, faster</h2><h3>One-Click Send</h3><p>Launch structured prompts directly into ChatGPT, Claude, or Gemini from the <a href="/compile">Prompt Compiler</a>.</p><h3>Proven Frameworks</h3><p>Select CO-STAR, RISE, CARE, or Chain-of-Thought tailored to your task.</p><h3>Instant Free Use</h3><p>Start compiling, diagnosing, and reverse-engineering immediately with zero sign-up required.</p><h3>Prompt Library</h3><p>Save, organize, and share reusable prompt specifications in isolated workspaces or explore the <a href="/templates">Template Gallery</a>.</p></section><section><h2>Frequently Asked Questions</h2>${HOME_AEO_FAQS.map((f) => `<div><h3>${escapeHtml(f.question)}</h3><p>${escapeHtml(f.answer)}</p></div>`).join("")}</section></main>`,
      ),
    },
    {
      path: "/video-to-prompt",
      meta: STATIC_ROUTE_SEO.videoToPrompt(origin),
      staticBodyHtml: renderStaticHeaderAndFooter(
        `<main class="mx-auto max-w-[1360px] px-4 py-10 space-y-6"><h1>Video to Prompt Generator</h1><p>Upload an MP4, WebM, or MOV video clip or paste a public YouTube link (up to 30 seconds) to extract camera movement, lighting, audio cues, and a copy-ready prompt for Google Veo, OpenAI Sora, and Runway.</p><section><h2>Supported Inputs and 30-Second Clip Window</h2><ul><li>Direct uploads: MP4, WebM, and MOV video files</li><li>Public links: YouTube URLs with start and end trim controls up to 30 seconds</li><li>Instant free access with no sign-up required and zero model training on your clips</li></ul></section><section><h2>Worked Video-to-Prompt Example</h2><p>From a 6-second product reveal clip, Video Reverse Engineer extracts lens focal length, orbital dolly speed, rim lighting, ambient foley, and outputs a complete Veo/Sora prompt ready to paste without placeholder brackets.</p></section><section><h2>How Video-to-Prompt Differs from Text-to-Video and Image-Only Tools</h2><p>Unlike text-to-video generators that invent footage from scratch or image-to-prompt tools that inspect a single frame, Open Prompt OS analyzes temporal camera motion, pacing, and scene transitions across frames of an existing clip.</p></section><section><h2>Frequently Asked Questions</h2><div><h3>What video formats and clip lengths are supported?</h3><p>MP4, WebM, MOV uploads and public YouTube links up to a 30-second clip window.</p></div><div><h3>Which AI video models work with the extracted prompt?</h3><p>Extracted prompts are formatted for Google Veo, OpenAI Sora, Runway, Kling, and similar video generators.</p></div><div><h3>Do you train AI models on uploaded videos?</h3><p>No. Open Prompt OS never trains or fine-tunes AI models on user videos or prompts.</p></div></section><p>Read the <a href="/docs/reverse-engineering-prompts">Reverse Engineering Guide</a> or refine your prompt in the <a href="/compile">Prompt Compiler</a>.</p></main>`,
      ),
    },
    {
      path: "/compile",
      meta: STATIC_ROUTE_SEO.compile,
      staticBodyHtml: renderStaticHeaderAndFooter(
        `<main class="mx-auto max-w-[1360px] px-4 py-10 space-y-4"><h1>AI Prompt Generator &amp; Structured Prompt Builder</h1><p>Build structured, model-calibrated prompts for ChatGPT, Claude, Gemini, Imagen, FLUX, and Veo using CO-STAR, RISE, CARE, and Chain-of-Thought frameworks.</p><ol><li>Choose Text, Image, or Video studio mode.</li><li>Add your draft intent, constraints, format, and guardrails.</li><li>Compile and dispatch your structured prompt in one click.</li></ol><p>Need to fix a broken prompt? Try the <a href="/improve">AI Prompt Optimizer &amp; Prompt Autopsy</a> or browse the <a href="/templates">Template Gallery</a>.</p></main>`,
      ),
    },
    {
      path: "/improve",
      meta: STATIC_ROUTE_SEO.improve(origin),
      staticBodyHtml: renderStaticHeaderAndFooter(
        `<main class="mx-auto max-w-[1360px] px-4 py-10 space-y-6"><h1>AI Prompt Optimizer &amp; Prompt Autopsy</h1><p>Paste a rough prompt to sharpen its structure, or add a failed AI reply to run Prompt Autopsy across 8 defect categories and get a copy-ready fix for ChatGPT, Claude, or Gemini.</p><ol><li>Paste your original prompt into the Original Prompt editor.</li><li>Choose Standard Improve to refine structure, or switch to Prompt Autopsy and paste the failed AI output.</li><li>Review the 8-category diagnostic findings and copy or accept the repaired prompt into the <a href="/compile">Prompt Compiler</a>.</li></ol><section><h2>Worked Before-and-After Example</h2><p><strong>Weak prompt:</strong> "Give me a migration guide to move our Node.js app from Stripe v12 to v14."</p><p><strong>Failed AI reply:</strong> Invents a fictional <code>stripe.autoMigrate()</code> API and nonexistent endpoint.</p><p><strong>Prompt Autopsy repair:</strong> Flags <code>missing_context</code> and <code>unsafe_guardrail</code>, then outputs a grounded, copy-ready prompt requiring verified API methods and explicit uncertainty handling.</p></section><section><h2>8 Prompt Autopsy Diagnostic Categories</h2><ul><li><code>missing_context</code> — missing inputs, environment, or version constraints</li><li><code>ambiguous_goal</code> — unclear deliverable or success criteria</li><li><code>conflicting_constraints</code> — mutually exclusive rules that cause model drift</li><li><code>undefined_audience</code> — missing reader level or tone target</li><li><code>weak_output_format</code> — unspecified schema, sections, or length bounds</li><li><code>missing_examples</code> — complex patterns left without calibration</li><li><code>unsafe_guardrail</code> — missing anti-hallucination and refusal boundaries</li><li><code>model_mismatch</code> — prompt structure uncalibrated for the target model</li></ul></section><section><h2>Standard Improve vs. Prompt Autopsy</h2><p>Use Standard Improve when you want a cleaner, better-structured prompt from a rough draft. Use Prompt Autopsy when a model already hallucinated, ignored constraints, or broke formatting. Learn more in the <a href="/docs/prompt-autopsy-and-debugging">Prompt Autopsy Guide</a> or build from scratch in the <a href="/compile">Prompt Compiler</a>.</p></section></main>`,
      ),
    },
    {
      path: "/templates",
      meta: buildTemplateGallerySeo(templates, origin),
      staticBodyHtml: renderStaticHeaderAndFooter(
        `<main class="mx-auto max-w-[1360px] px-4 py-10 space-y-4"><h1>AI Prompt Templates &amp; Curated Prompt Library</h1><ul>${templates.map((t) => `<li><a href="/templates/${escapeHtml(t.slug)}">${escapeHtml(t.title)}</a> — ${escapeHtml(t.useCase)}</li>`).join("")}</ul></main>`,
      ),
    },
    {
      path: "/pricing",
      meta: buildPricingSeo(origin),
      staticBodyHtml: renderStaticHeaderAndFooter(
        `<main class="mx-auto max-w-[1360px] px-4 py-10 space-y-6"><h1>Plans for individuals and teams</h1><p>Only AI-powered compilations count toward your daily limit. Editing, copying, and organizing your library are always free. Start with the <a href="/compile">Prompt Compiler</a>, <a href="/improve">AI Prompt Optimizer</a>, or <a href="/video-to-prompt">Video to Prompt Generator</a>.</p><section>${DEFAULT_PRICING_PLANS.map((plan) => `<div><h2>${escapeHtml(plan.name)}</h2><p>$${plan.yearlyPriceUsd} ${escapeHtml(plan.priceSuffix)} (Yearly) / $${plan.monthlyPriceUsd} ${escapeHtml(plan.priceSuffix)} (Monthly)</p><p>${escapeHtml(plan.description)}</p><ul>${plan.features.map((f) => `<li>${escapeHtml(f)}</li>`).join("")}</ul></div>`).join("")}</section></main>`,
      ),
    },
    {
      path: "/docs",
      meta: STATIC_ROUTE_SEO.docsHub(docs, origin),
      staticBodyHtml: renderStaticHeaderAndFooter(
        `<main class="mx-auto max-w-[1360px] px-4 py-10 space-y-4"><h1>Open Prompt OS Documentation &amp; Guides</h1><ul>${docs.map((d) => `<li><a href="/docs/${escapeHtml(d.slug)}">${escapeHtml(d.title)}</a> — ${escapeHtml(d.tldrAnswer)}</li>`).join("")}</ul></main>`,
      ),
    },
    ...docs.map((doc) => ({
      path: `/docs/${doc.slug}`,
      meta: buildDocArticleSeo(doc, origin),
      staticBodyHtml: renderStaticDocBody(doc),
    })),
    ...templates.map((tpl) => ({
      path: `/templates/${tpl.slug}`,
      meta: buildTemplateDetailSeo(tpl, origin),
      staticBodyHtml: renderStaticHeaderAndFooter(
        `<main class="mx-auto max-w-4xl px-4 py-10 space-y-4"><article><h1>${escapeHtml(tpl.title)}</h1><p>${escapeHtml(tpl.useCase)}</p><pre>${escapeHtml(tpl.compiledTemplate)}</pre><p>Open in the <a href="/compile">Prompt Compiler</a>, explore more in the <a href="/templates">Template Gallery</a>${tpl.mode === "video" ? ', or extract prompts from clips with the <a href="/video-to-prompt">Video to Prompt Generator</a>' : ""}.</p></article></main>`,
      ),
    })),
  ];

  return routes;
}

export function injectSeoIntoHtml(
  templateHtml: string,
  spec: PrerenderRouteSpec,
  origin = DEFAULT_SITE_URL,
): string {
  const { meta, staticBodyHtml } = spec;
  const canonicalUrl = buildCanonicalUrl(meta.canonicalPath, origin);
  const ogImageUrl = buildCanonicalUrl(meta.ogImage ?? SOCIAL_OG_IMAGE_PATH, origin);
  const robotsValue = meta.noindex
    ? "noindex, nofollow"
    : "index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1";

  const jsonLdEntries = meta.jsonLd
    ? Array.isArray(meta.jsonLd)
      ? meta.jsonLd
      : [meta.jsonLd]
    : [];
  const jsonLdScripts = jsonLdEntries
    .map(
      (entry) =>
        `    <script type="application/ld+json" data-seo-jsonld="true">${JSON.stringify(entry).replace(/<\/script>/gi, "<\\/script>")}</script>`,
    )
    .join("\n");

  let html = templateHtml;

  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(meta.title)}</title>`);
  html = html.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="description" content="${escapeHtml(meta.description)}" />`,
  );
  html = html.replace(
    /<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="robots" content="${escapeHtml(robotsValue)}" />`,
  );
  html = html.replace(
    /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
    `<link rel="canonical" href="${escapeHtml(canonicalUrl)}" />`,
  );
  html = html.replace(
    /<meta\s+property="og:type"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:type" content="${escapeHtml(meta.ogType ?? "website")}" />`,
  );
  html = html.replace(
    /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:title" content="${escapeHtml(meta.title)}" />`,
  );
  html = html.replace(
    /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:description" content="${escapeHtml(meta.description)}" />`,
  );
  html = html.replace(
    /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:url" content="${escapeHtml(canonicalUrl)}" />`,
  );
  html = html.replace(
    /<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:image" content="${escapeHtml(ogImageUrl)}" />`,
  );
  html = html.replace(
    /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:title" content="${escapeHtml(meta.title)}" />`,
  );
  html = html.replace(
    /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:description" content="${escapeHtml(meta.description)}" />`,
  );
  html = html.replace(
    /<meta\s+name="twitter:image"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:image" content="${escapeHtml(ogImageUrl)}" />`,
  );

  html = html.replace(
    /\s*<script\s+type="application\/ld\+json"\s+data-seo-jsonld="true"[^>]*>[\s\S]*?<\/script>/gi,
    "",
  );

  if (jsonLdScripts) {
    html = html.replace(/<\/head>/i, `${jsonLdScripts}\n  </head>`);
  }

  html = html.replace(
    /<div id="root">(?:\s*<main>[\s\S]*?<\/main>\s*)?<\/div>/i,
    `<div id="root">${staticBodyHtml}</div>`,
  );

  return html;
}
