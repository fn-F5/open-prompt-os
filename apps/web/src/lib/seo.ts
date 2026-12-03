import {
  DEFAULT_PRICING_PLANS,
  type PromptTemplate,
  type SavedPromptItem,
} from "@open-prompt-os/contracts";
import type { DocArticle, DocFaqItem } from "../content/docs-catalog.js";

export const DEFAULT_SITE_URL = "https://openpromptos.com";
export const SITE_NAME = "Open Prompt OS";
export const DEFAULT_OG_IMAGE_PATH = "/og-default.svg";
/** Raster fallback for social cards: X/Twitter, Facebook, LinkedIn, and Slack do not render SVG. */
export const SOCIAL_OG_IMAGE_PATH = "/og-default.png";

export interface SeoMetadata {
  readonly title: string;
  readonly description: string;
  readonly canonicalPath: string;
  readonly ogType?: "website" | "article";
  readonly ogImage?: string;
  readonly noindex?: boolean;
  readonly keywords?: readonly string[];
  readonly jsonLd?: Record<string, unknown> | ReadonlyArray<Record<string, unknown>>;
}

export function getSiteOrigin(override?: string): string {
  const envOrigin =
    override ??
    (typeof import.meta !== "undefined" &&
    (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_PUBLIC_SITE_URL
      ? (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_PUBLIC_SITE_URL
      : undefined) ??
    (typeof process !== "undefined" ? process.env?.VITE_PUBLIC_SITE_URL : undefined);

  const normalized = (envOrigin || DEFAULT_SITE_URL).trim().replace(/\/+$/, "");
  return normalized || DEFAULT_SITE_URL;
}

export function buildCanonicalUrl(path: string, origin = getSiteOrigin()): string {
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  return cleanPath === "/" ? `${origin}/` : `${origin}${cleanPath}`;
}

export function buildOrganizationSchema(origin = getSiteOrigin()): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: SITE_NAME,
    url: `${origin}/`,
    logo: `${origin}/favicon.svg`,
    sameAs: ["https://github.com/fn-F5/open-prompt-os"],
    description:
      "The Operating System for Prompts — create, diagnose, reverse-engineer, organize, and operationalize structured AI prompts across ChatGPT, Claude, Gemini, Imagen, FLUX, and Veo.",
  };
}

export function buildWebSiteSchema(origin = getSiteOrigin()): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SITE_NAME,
    url: `${origin}/`,
    potentialAction: {
      "@type": "SearchAction",
      target: {
        "@type": "EntryPoint",
        urlTemplate: `${origin}/templates?q={search_term_string}`,
      },
      "query-input": "required name=search_term_string",
    },
  };
}

export function buildSoftwareApplicationSchema(
  origin = getSiteOrigin(),
  options?: { readonly path?: string; readonly name?: string; readonly description?: string },
): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: options?.name ?? SITE_NAME,
    applicationCategory: "DeveloperApplication",
    operatingSystem: "Web",
    datePublished: "2026-01-01",
    dateModified: "2026-11-19",
    url: buildCanonicalUrl(options?.path ?? "/", origin),
    description:
      options?.description ??
      "AI prompt builder, prompt generator, image-to-prompt and video-to-prompt reverse engineer, and Prompt Autopsy optimizer for ChatGPT, Claude, Gemini, Imagen, FLUX, and Veo.",
    offers: {
      "@type": "Offer",
      price: "0",
      priceCurrency: "USD",
      description: "Instant free access with no sign-up required",
    },
    featureList: [
      "Guided AI Prompt Generator (Text, Image, Video)",
      "CO-STAR, RISE, CARE, and Chain-of-Thought Frameworks",
      "Fix My Prompt (Prompt Autopsy) Optimizer & 8-Category Diagnostics",
      "Image-to-Prompt Style, Lighting & Camera Extractor",
      "Video & YouTube-to-Prompt Extractor",
      "One-Click Send to ChatGPT, Claude, and Gemini",
      "Zero Model Training Privacy Guarantee",
    ],
  };
}

export function buildFaqPageSchema(faqs: readonly DocFaqItem[]): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((faq) => ({
      "@type": "Question",
      name: faq.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: faq.answer,
      },
    })),
  };
}

export function buildHowToSchema(options: {
  readonly name: string;
  readonly description: string;
  readonly path: string;
  readonly steps: readonly { readonly name: string; readonly text: string }[];
  readonly origin?: string;
}): Record<string, unknown> {
  const origin = options.origin ?? getSiteOrigin();
  return {
    "@context": "https://schema.org",
    "@type": "HowTo",
    name: options.name,
    description: options.description,
    url: buildCanonicalUrl(options.path, origin),
    step: options.steps.map((step, index) => ({
      "@type": "HowToStep",
      position: index + 1,
      name: step.name,
      text: step.text,
    })),
  };
}

export function buildBreadcrumbSchema(
  crumbs: readonly { readonly name: string; readonly path: string }[],
  origin = getSiteOrigin(),
): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((crumb, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: crumb.name,
      item: buildCanonicalUrl(crumb.path, origin),
    })),
  };
}

export function buildDocArticleSeo(doc: DocArticle, origin = getSiteOrigin()): SeoMetadata {
  const canonicalPath = `/docs/${doc.slug}`;
  const schemas: Record<string, unknown>[] = [
    {
      "@context": "https://schema.org",
      "@type": "TechArticle",
      headline: doc.title,
      description: doc.description,
      abstract: doc.tldrAnswer,
      articleSection: doc.category,
      dateModified: doc.updatedAt,
      keywords: doc.keywords.join(", "),
      url: buildCanonicalUrl(canonicalPath, origin),
      author: {
        "@type": "Organization",
        name: SITE_NAME,
      },
      publisher: {
        "@type": "Organization",
        name: SITE_NAME,
        logo: {
          "@type": "ImageObject",
          url: `${origin}/favicon.svg`,
        },
      },
    },
    buildBreadcrumbSchema(
      [
        { name: "Home", path: "/" },
        { name: "Docs", path: "/docs" },
        { name: doc.shortTitle, path: canonicalPath },
      ],
      origin,
    ),
  ];

  if (doc.faqs.length > 0) {
    schemas.push(buildFaqPageSchema(doc.faqs));
  }

  return {
    title: `${doc.title} | ${SITE_NAME} Docs`,
    description: doc.description,
    canonicalPath,
    ogType: "article",
    keywords: doc.keywords,
    jsonLd: schemas,
  };
}

export function buildTemplateDetailSeo(
  template: PromptTemplate,
  origin = getSiteOrigin(),
): SeoMetadata {
  const canonicalPath = `/templates/${template.slug}`;
  return {
    title: `${template.title} — ${template.frameworkBadge} Prompt Template | ${SITE_NAME}`,
    description: `${template.useCase} Compatible with ${template.compatibleModels.join(", ")}. Load in Composer or copy with one click.`,
    canonicalPath,
    ogType: "article",
    keywords: [
      template.title,
      template.category,
      template.framework,
      ...template.compatibleModels,
      "AI prompt template",
    ],
    jsonLd: [
      {
        "@context": "https://schema.org",
        "@type": "TechArticle",
        headline: template.title,
        description: template.useCase,
        articleSection: template.category,
        dateModified: template.updatedAt,
        url: buildCanonicalUrl(canonicalPath, origin),
        about: template.compatibleModels.map((model) => ({
          "@type": "Thing",
          name: model,
        })),
        publisher: {
          "@type": "Organization",
          name: SITE_NAME,
        },
      },
      buildBreadcrumbSchema(
        [
          { name: "Home", path: "/" },
          { name: "Templates", path: "/templates" },
          { name: template.title, path: canonicalPath },
        ],
        origin,
      ),
    ],
  };
}

export function buildTemplateGallerySeo(
  templates: readonly PromptTemplate[],
  origin = getSiteOrigin(),
): SeoMetadata {
  return {
    title: `AI Prompt Templates & Library — Ready Blueprints | ${SITE_NAME}`,
    description:
      "Browse curated AI prompt templates for ChatGPT, Claude, Gemini, FLUX, and Veo—engineering specs, SQL, marketing, studio photography, and 24fps video.",
    canonicalPath: "/templates",
    ogType: "website",
    keywords: [
      "AI prompt templates",
      "prompt library",
      "ChatGPT prompt templates",
      "Claude system prompt templates",
      "CO-STAR prompt examples",
      "AI video prompt templates",
      "FLUX image prompt templates",
      "reusable prompt templates",
    ],
    jsonLd: [
      {
        "@context": "https://schema.org",
        "@type": "CollectionPage",
        name: "Open Prompt OS Template Gallery",
        url: buildCanonicalUrl("/templates", origin),
        description:
          "Curated, indexable operational prompt specifications ready for one-click reuse across ChatGPT, Claude, Gemini, Imagen, FLUX, and Veo.",
        mainEntity: {
          "@type": "ItemList",
          numberOfItems: templates.length,
          itemListElement: templates.map((tpl, index) => ({
            "@type": "ListItem",
            position: index + 1,
            name: tpl.title,
            url: buildCanonicalUrl(`/templates/${tpl.slug}`, origin),
          })),
        },
      },
      buildBreadcrumbSchema(
        [
          { name: "Home", path: "/" },
          { name: "Templates", path: "/templates" },
        ],
        origin,
      ),
    ],
  };
}

export function buildPricingSeo(origin = getSiteOrigin()): SeoMetadata {
  return {
    title: `Pricing Plans — Free, Pro & Team Prompt Engineering | ${SITE_NAME}`,
    description:
      "Start using our AI prompt builder, image & video-to-prompt extractor, and Prompt Autopsy for free. Upgrade to Pro or Team for higher daily capacity.",
    canonicalPath: "/pricing",
    ogType: "website",
    keywords: [
      "AI prompt builder pricing",
      "prompt generator plans",
      "private AI prompt tool",
      "zero training prompt tool",
    ],
    jsonLd: [
      {
        "@context": "https://schema.org",
        "@type": "Product",
        name: SITE_NAME,
        image: buildCanonicalUrl(DEFAULT_OG_IMAGE_PATH, origin),
        sku: "open-prompt-os-studio",
        brand: {
          "@type": "Brand",
          name: SITE_NAME,
        },
        description:
          "Full-lifecycle AI prompt studio with Video/Image to Prompt, Prompt Generator, Fix My Prompt (Prompt Autopsy), and Template Library.",
        offers: DEFAULT_PRICING_PLANS.map((plan) => ({
          "@type": "Offer",
          name: `${plan.name} Plan`,
          price: String(plan.monthlyPriceUsd),
          priceCurrency: "USD",
          availability: "https://schema.org/InStock",
          description: plan.description,
          url: buildCanonicalUrl("/pricing", origin),
        })),
      },
      buildBreadcrumbSchema(
        [
          { name: "Home", path: "/" },
          { name: "Pricing", path: "/pricing" },
        ],
        origin,
      ),
    ],
  };
}

export function buildSharedPromptSeo(item: SavedPromptItem, origin = getSiteOrigin()): SeoMetadata {
  const canonicalPath = `/share/${item.shareId ?? item.id}`;
  return {
    title: `${item.title} — Shared Prompt Specification | ${SITE_NAME}`,
    description: `Reusable ${item.mode} prompt specification calibrated for ${item.modelId} using ${item.framework.toUpperCase()} structure.`,
    canonicalPath,
    ogType: "article",
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "CreativeWork",
      name: item.title,
      url: buildCanonicalUrl(canonicalPath, origin),
      dateModified: item.updatedAt,
      keywords: item.tags.join(", "),
    },
  };
}

export const STATIC_ROUTE_SEO = {
  home: (faqs: readonly DocFaqItem[], origin = getSiteOrigin()): SeoMetadata => ({
    title: "Open Prompt OS — Prompts Are Trade Secrets Creators Rarely Share",
    description:
      "Top creators guard the exact wording behind studio-grade AI results. Image-to-prompt, video-to-prompt & AI prompt builder for ChatGPT, Claude, Gemini & Veo.",
    canonicalPath: "/",
    ogType: "website",
    keywords: [
      "image to prompt",
      "image to prompt generator",
      "video to prompt",
      "video to prompt generator",
      "YouTube to prompt",
      "AI prompt generator",
      "AI prompt builder",
      "prompt engineering tool",
      "CO-STAR prompt builder",
      "prompt optimizer",
      "prompt autopsy",
      "reverse engineer image prompt",
    ],
    jsonLd: [
      buildOrganizationSchema(origin),
      buildWebSiteSchema(origin),
      buildSoftwareApplicationSchema(origin),
      buildFaqPageSchema(faqs),
    ],
  }),
  compile: {
    title: `Free AI Prompt Generator for ChatGPT, Claude & Gemini | ${SITE_NAME}`,
    description:
      "Generate structured, ready-to-paste AI prompts for ChatGPT, Claude, Gemini, Imagen, FLUX & Veo with proven frameworks and one-click send.",
    canonicalPath: "/compile",
    ogType: "website",
    keywords: [
      "AI prompt generator",
      "AI prompt builder",
      "ChatGPT prompt generator",
      "Claude prompt builder",
      "Gemini prompt generator",
      "structured prompt builder",
      "CO-STAR prompt generator",
      "RISE prompt framework",
      "system prompt builder",
      "AI prompt compiler",
    ],
    jsonLd: [
      buildOrganizationSchema(),
      buildWebSiteSchema(),
      buildSoftwareApplicationSchema(undefined, {
        path: "/compile",
        name: "Open Prompt OS — Prompt Generator",
        description:
          "Guided multi-modal AI Prompt Generator for Text, Image, and Video using CO-STAR, RISE, CARE, and Chain-of-Thought frameworks.",
      }),
    ],
  } satisfies SeoMetadata,
  improve: (origin = getSiteOrigin()): SeoMetadata => ({
    title: `Free AI Prompt Optimizer & Debugger (Prompt Autopsy) | ${SITE_NAME}`,
    description:
      "Optimize rough prompts or paste a failed AI output to diagnose hallucinations across 8 categories and get a copy-ready prompt for ChatGPT, Claude, or Gemini.",
    canonicalPath: "/improve",
    ogType: "website",
    keywords: [
      "AI prompt optimizer",
      "prompt optimizer",
      "prompt improver",
      "AI prompt improver",
      "prompt enhancer",
      "prompt rewriter",
      "prompt debugger",
      "prompt analyzer",
      "fix AI hallucinations",
      "improve ChatGPT prompt",
      "prompt autopsy",
    ],
    jsonLd: [
      buildOrganizationSchema(origin),
      buildWebSiteSchema(origin),
      buildSoftwareApplicationSchema(origin, {
        path: "/improve",
        name: "Open Prompt OS — AI Prompt Optimizer & Prompt Autopsy",
        description:
          "Diagnostic AI prompt optimizer that detects missing context, conflicting constraints, weak output format, and hallucinations across 8 categories.",
      }),
      buildHowToSchema({
        origin,
        name: "How to optimize and diagnose a failed AI prompt with Prompt Autopsy",
        description:
          "Compare your original prompt against a failed AI output to surface root causes and produce a corrected specification.",
        path: "/improve",
        steps: [
          {
            name: "Paste your original prompt",
            text: "Enter the prompt you sent to ChatGPT, Claude, or Gemini into the Original Prompt editor.",
          },
          {
            name: "Switch to Prompt Autopsy and paste the failed output",
            text: "Add the hallucinated, off-tone, or broken-format AI response so Autopsy can inspect the drift.",
          },
          {
            name: "Review 8-category diagnostic findings and apply the fix",
            text: "Inspect critical and warning findings, then copy or open in the Prompt Generator in one click.",
          },
        ],
      }),
    ],
  }),
  videoToPrompt: (origin = getSiteOrigin()): SeoMetadata => ({
    title: `Free Video to Prompt Generator for Veo, Sora & Runway | ${SITE_NAME}`,
    description:
      "Upload an MP4, WebM, MOV clip or YouTube link (up to 30s) to extract camera motion, lighting, and a copy-ready prompt for Veo, Sora, or Runway.",
    canonicalPath: "/video-to-prompt",
    ogType: "website",
    keywords: [
      "video to prompt",
      "video to prompt generator",
      "YouTube to prompt",
      "extract prompt from video",
      "Veo prompt generator",
      "Sora prompt generator",
      "Runway video prompt",
      "reverse engineer video prompt",
    ],
    jsonLd: [
      buildOrganizationSchema(origin),
      buildWebSiteSchema(origin),
      buildSoftwareApplicationSchema(origin, {
        path: "/video-to-prompt",
        name: "Open Prompt OS — Video to Prompt Generator",
        description:
          "Free video-to-prompt reverse engineer that turns MP4, WebM, MOV clips or public YouTube links (up to 30 seconds) into copy-ready prompts for Veo, Sora, and Runway.",
      }),
      buildHowToSchema({
        origin,
        name: "How to turn a reference video clip into an AI video prompt",
        description:
          "Upload a short clip or paste a public YouTube link, select up to a 30-second window, and extract camera choreography, lighting, audio cues, and a copy-ready prompt.",
        path: "/video-to-prompt",
        steps: [
          {
            name: "Upload a video file or paste a public YouTube URL",
            text: "Add an MP4, WebM, or MOV file or a public YouTube link, then trim the clip window up to 30 seconds.",
          },
          {
            name: "Extract the video prompt",
            text: "Analyze camera movement, lens optics, scene transitions, lighting, and audio cues in seconds.",
          },
          {
            name: "Copy your Veo, Sora, or Runway prompt",
            text: "Paste the copy-ready prompt directly into your video model or open it in the Prompt Generator.",
          },
        ],
      }),
      buildFaqPageSchema([
        {
          question: "What video formats and clip lengths are supported?",
          answer:
            "Upload MP4, WebM, or MOV clips or paste a public YouTube link. You can select any clip window up to 30 seconds so analysis stays fast and focused on the exact shot you want to recreate.",
        },
        {
          question: "Which AI video generators work with the extracted prompt?",
          answer:
            "Extracted prompts include explicit camera movement, framing, lighting, pacing, and negative guardrails formatted to paste directly into Google Veo, OpenAI Sora, Runway, Kling, and similar video models.",
        },
        {
          question: "Do you train AI models on uploaded videos or prompts?",
          answer:
            "No. Open Prompt OS enforces a zero-training privacy policy: uploaded clips, YouTube links, and extracted prompts are never used to train or fine-tune any AI model.",
        },
      ]),
    ],
  }),
  reverseEngineer: (origin = getSiteOrigin()): SeoMetadata => ({
    title: `Video/Image to Prompt Generator | ${SITE_NAME}`,
    description:
      "Extract copy-ready prompts from any video clip, YouTube URL, or image—lighting, lens optics, motion, style, and guardrails for Veo, Sora, Imagen & FLUX.",
    canonicalPath: "/",
    ogType: "website",
    keywords: [
      "video to prompt",
      "image to prompt",
      "video/image to prompt",
      "video to prompt generator",
      "image to prompt generator",
      "YouTube to prompt",
      "extract prompt from image",
      "reverse engineer AI prompt",
    ],
    jsonLd: [
      buildOrganizationSchema(origin),
      buildWebSiteSchema(origin),
      buildSoftwareApplicationSchema(origin, {
        path: "/",
        name: "Open Prompt OS — Video/Image to Prompt Generator",
        description:
          "Visual prompt extractor turning reference images, video clips, and YouTube links into copy-ready Image and Video prompts.",
      }),
      buildHowToSchema({
        origin,
        name: "How to reverse engineer a reference image into a prompt",
        description:
          "Extract Subject, Style, Lighting, Camera Optics, Mood, and Negative Guardrails from any PNG, JPEG, or WebP image.",
        path: "/",
        steps: [
          {
            name: "Choose Image or Video Motion Prompt mode",
            text: "Select whether you want a still image blueprint or a temporal video prompt.",
          },
          {
            name: "Upload a PNG, JPEG, or WebP reference image",
            text: "Drop an image up to 4 MB and optionally specify focus notes like focal length or color grading.",
          },
          {
            name: "Copy or load the reconstructed prompt into Composer",
            text: "Paste the copy-ready prompt directly into your generator or refine it further in Composer.",
          },
        ],
      }),
    ],
  }),
  docsHub: (docs: readonly DocArticle[], origin = getSiteOrigin()): SeoMetadata => ({
    title: `Documentation & Prompt Engineering Guides | ${SITE_NAME}`,
    description:
      "Guides, framework comparisons (CO-STAR, RISE, CARE, Chain-of-Thought), Prompt Autopsy tutorials, and Answer-First references for Open Prompt OS.",
    canonicalPath: "/docs",
    ogType: "website",
    keywords: [
      "prompt engineering guide",
      "AI prompt builder guide",
      "CO-STAR vs RISE",
      "image to prompt guide",
      "video to prompt guide",
      "prompt autopsy tutorial",
    ],
    jsonLd: [
      {
        "@context": "https://schema.org",
        "@type": "CollectionPage",
        name: "Open Prompt OS Documentation & Guides",
        url: buildCanonicalUrl("/docs", origin),
        mainEntity: {
          "@type": "ItemList",
          numberOfItems: docs.length,
          itemListElement: docs.map((doc, index) => ({
            "@type": "ListItem",
            position: index + 1,
            name: doc.title,
            url: buildCanonicalUrl(`/docs/${doc.slug}`, origin),
          })),
        },
      },
      buildBreadcrumbSchema(
        [
          { name: "Home", path: "/" },
          { name: "Docs", path: "/docs" },
        ],
        origin,
      ),
    ],
  }),
};
