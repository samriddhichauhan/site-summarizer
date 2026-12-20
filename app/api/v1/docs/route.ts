import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";

// Intentionally public: describes the API, exposes no data.
export const GET = apiRoute({ access: "public", route: "/api/v1/docs" }, async () => {
  const openApiSpec = {
    openapi: "3.0.0",
    info: {
      title: "DataForge AI Developer API",
      version: "1.0.0",
      description:
        "AI-Powered Web Data Collection & Dataset Generation Platform REST API endpoints for scraping, crawling, cleaning, extraction, embeddings, and workflow automation.",
      contact: {
        name: "DataForge AI Engineering",
        url: "https://dataforge.ai",
      },
    },
    servers: [
      {
        url: "http://localhost:3000/api/v1",
        description: "Local Development Server",
      },
    ],
    security: [{ ApiKeyAuth: [] }],
    components: {
      securitySchemes: {
        ApiKeyAuth: {
          type: "apiKey",
          in: "header",
          name: "x-api-key",
          description:
            "Developer API key created in the DataForge AI dashboard. Also accepted as 'Authorization: Bearer <key>'. " +
            "Keys have scopes: 'read' (GET requests and /embed) and 'write' (all other changes). Requests without a valid key get 401.",
        },
      },
    },
    paths: {
      "/scrape": {
        post: {
          summary: "Scrape and summarize webpage content",
          description: "Extract clean content, smart DOM metadata, and AI structured summary from target URL.",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    url: { type: "string", example: "https://example.com" },
                    useDynamicBrowser: { type: "boolean", example: true },
                    screenshot: { type: "boolean", example: true },
                  },
                  required: ["url"],
                },
              },
            },
          },
          responses: {
            200: { description: "Scrape successful" },
            401: { description: "Invalid API key" },
            429: { description: "Rate limit exceeded" },
          },
        },
      },
      "/crawl": {
        post: {
          summary: "Start domain crawler job",
          description: "Recursively crawl internal URLs for a target domain up to specified depth & page limit.",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    url: { type: "string", example: "https://news.ycombinator.com" },
                    maxPages: { type: "integer", example: 50 },
                  },
                },
              },
            },
          },
          responses: { 200: { description: "Crawler job started" } },
        },
      },
      "/clean": {
        post: {
          summary: "AI Dataset Cleaning & Quality Score",
          description: "Clean text or tabular dataset rows by stripping noise, duplicate paragraphs, and computing Quality Score.",
          responses: { 200: { description: "Dataset cleaned" } },
        },
      },
      "/extract-structured": {
        post: {
          summary: "AI Custom Schema Extraction",
          description:
            "Extract records (products, jobs, FAQs, ...) from a page by prompt. Products and jobs are read from the page's schema.org data when present; otherwise the AI model extracts them and every value is checked against the page. Values not found on the page are null, and items not on the page are dropped. No sample data is ever returned.",
          responses: {
            200: { description: "Records extracted (status 'success'), or none found (status 'empty')" },
            422: { description: "The page could not be read (blocked, not_found, empty_content, unsupported_content, ...)" },
            502: { description: "The AI model returned unusable output (ai_invalid_output)" },
            503: { description: "The AI model is unavailable (ai_unavailable, ai_model_missing); nothing was extracted" },
            504: { description: "The page or the AI model timed out" },
          },
        },
      },
      "/extractions": {
        get: {
          summary: "Extraction history",
          description: "Status, method, errors, items and source page (URL, final URL, content hash, fetch time) of extraction runs. Use ?id= for one run.",
          responses: { 200: { description: "Extraction runs" } },
        },
      },
      "/embed": {
        post: {
          summary: "Generate semantic embeddings",
          description: "Compute vector embeddings or cosine similarity score between text pairs.",
          responses: {
            200: { description: "Vector generated; 'model' names the embedding model used" },
            503: { description: "The embedding model is unavailable (ai_unavailable, ai_model_missing); no vector is returned" },
            504: { description: "The embedding model timed out" },
          },
        },
      },
      "/export": {
        get: {
          summary: "Export dataset in multiple formats",
          description: "Export knowledge base in CSV, Excel, JSONL, Parquet, SQL, or Markdown formats.",
          responses: { 200: { description: "File download payload" } },
        },
      },
    },
  };

  return NextResponse.json(openApiSpec);
});
