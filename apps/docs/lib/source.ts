import { loader } from "fumadocs-core/source";
import { lucideIconsPlugin } from "fumadocs-core/source/plugins/lucide-icons";
import { metaSchema, pageSchema } from "fumadocs-core/source/schema";
import { defineDocs } from "fumadocs-mdx/macro";
import { z } from "zod";
import { docsContentRoute, docsImageRoute, docsRoute } from "./shared";

const docs = defineDocs({
  dir: "content/docs",
  docs: {
    schema: pageSchema.extend({
      hideHeader: z.boolean().optional(),
      storybook: z.string().startsWith("/storybook/?path=/story/").optional(),
    }),
  },
  meta: {
    schema: metaSchema,
  },
});

// See https://fumadocs.dev/docs/headless/source-api for more info
export const source = loader({
  baseUrl: docsRoute,
  source: docs.toFumadocsSource(),
  plugins: [lucideIconsPlugin()],
  pageTree: {
    transformers: [
      {
        // Inside the Visualizers section the shared suffix is redundant:
        // "Audio Visualizer Bar" renders as "Audio Bar" in the sidebar.
        // Page titles keep the full component name.
        file(node, filePath) {
          if (
            filePath?.startsWith("visualizers/") &&
            typeof node.name === "string"
          ) {
            node.name = node.name.replace(/\s*Visualizer\s*/, " ").trim();
          }
          return node;
        },
      },
    ],
  },
});

export function getPageImageUrl(page: (typeof source)["$inferPage"]) {
  const segments = [...page.slugs, "image.png"];

  return {
    segments,
    url:
      "/" +
      [page.locale, ...docsImageRoute.split("/"), ...segments]
        .filter(Boolean)
        .join("/"),
  };
}

export function getPageMarkdownUrl(page: (typeof source)["$inferPage"]) {
  const segments = [...page.slugs, "content.md"];

  return {
    segments,
    url:
      "/" +
      [page.locale, ...docsContentRoute.split("/"), ...segments]
        .filter(Boolean)
        .join("/"),
  };
}

export async function getLLMText(page: (typeof source)["$inferPage"]) {
  const processed = await page.data.getText("processed");
  const storybook = page.data.storybook
    ? `[View in Storybook](${page.data.storybook})\n\n`
    : "";

  return `# ${page.data.title} (${page.url})

${storybook}${processed}`;
}
