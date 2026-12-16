import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { optionalModel, optionalString, readJsonBody, requiredString } from "@/lib/api/validation";
import { generateEmbedding, cosineSimilarity } from "@/lib/embeddings";

const MAX_TEXT = 20_000;

// Computes embeddings without storing anything, so a read-scoped key is enough.
export const POST = apiRoute({ access: "api", route: "/api/v1/embed", scope: "read" }, async ({ req }) => {
  const body = await readJsonBody(req, { maxBytes: 256 * 1024 });
  const model = optionalModel(body.model);
  const textA = optionalString(body.textA, "textA", { max: MAX_TEXT });
  const textB = optionalString(body.textB, "textB", { max: MAX_TEXT });

  if (textA && textB) {
    const vecA = await generateEmbedding(textA, model);
    const vecB = await generateEmbedding(textB, model);
    return NextResponse.json({
      success: true,
      type: "similarity",
      similarityScore: Math.round(cosineSimilarity(vecA, vecB) * 1000) / 1000,
      vectorDimensions: vecA.length,
    });
  }

  const text = requiredString(body.text, "text", { max: MAX_TEXT });
  const embedding = await generateEmbedding(text, model);
  return NextResponse.json({ success: true, type: "embedding", dimensions: embedding.length, embedding });
});
