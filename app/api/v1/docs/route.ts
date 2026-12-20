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
        get: {
          summary: "List crawls",
          description: "Most recent crawls with status and progress. Use ?limit= (1-100, default 20).",
          responses: { 200: { description: "Crawl jobs" } },
        },
        post: {
          summary: "Start a crawl",
          description:
            "Follows links on one website (same host, with or without www) and saves each page as an article. Runs in the background and continues after a server restart. robots.txt, Crawl-delay and nofollow are respected. Temporary failures are tried up to 3 times.",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["url"],
                  properties: {
                    url: { type: "string", example: "https://example.com" },
                    maxPages: { type: "integer", minimum: 1, maximum: 500, default: 50, description: "Pages requested at most, including failed ones" },
                    maxDepth: { type: "integer", minimum: 0, maximum: 10, default: 3, description: "Links followed from the start page; 0 reads only that page" },
                    delayMs: { type: "integer", minimum: 500, maximum: 60000, default: 1000, description: "Pause between requests; a longer Crawl-delay in robots.txt wins" },
                    timeoutMs: { type: "integer", minimum: 5000, maximum: 60000, default: 25000, description: "Limit for one request" },
                    collectionId: { type: "integer", description: "Folder for the articles" },
                    model: { type: "string", description: "AI model for the summaries" },
                  },
                },
              },
            },
          },
          responses: {
            200: { description: "Crawl started, or queued behind other crawls" },
            400: { description: "Invalid setting, or an address that is not public (unsafe_url)" },
          },
        },
      },
      "/crawl/{jobId}": {
        get: {
          summary: "Crawl status",
          description: "Status (queued, crawling, paused, completed, failed, canceled), progress, saved pages and errors.",
          responses: { 200: { description: "Crawl job" }, 404: { description: "No such crawl" } },
        },
        post: {
          summary: "Pause, resume or cancel a crawl",
          description: "Pause and cancel also stop the request in progress. A canceled crawl cannot be resumed; a failed one can.",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["action"],
                  properties: { action: { type: "string", enum: ["pause", "resume", "cancel"] } },
                },
              },
            },
          },
          responses: {
            200: { description: "Crawl job after the change" },
            404: { description: "No such crawl" },
            409: { description: "Not possible in the crawl's current state" },
          },
        },
      },
      "/crawl/{jobId}/pages": {
        get: {
          summary: "Pages of a crawl",
          description:
            "Every page found, with status (pending, fetching, saved, duplicate, failed, skipped), depth, number of tries and the reason when it was not read. Use ?status=, ?limit= (1-200) and ?offset=.",
          responses: { 200: { description: "Pages and their total number" }, 404: { description: "No such crawl" } },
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
