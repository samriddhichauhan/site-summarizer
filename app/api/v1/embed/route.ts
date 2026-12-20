import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { optionalModel, optionalString, readJsonBody, requiredString } from "@/lib/api/validation";
import { embedTexts } from "@/lib/ai/client";
import { cosineSimilarity } from "@/lib/ai/text-search";

const MAX_TEXT = 20_000;

// Computes embeddings without storing anything, so a read-scoped key is enough.
// Fails with 503/504 when the embedding model is unavailable; no substitute vector is returned.
export const POST = apiRoute({ access: "api", route: "/api/v1/embed", scope: "read" }, async ({ req }) => {
  const body = await readJsonBody(req, { maxBytes: 256 * 1024 });
  const model = optionalModel(body.model);
  const textA = optionalString(body.textA, "textA", { max: MAX_TEXT });
  const textB = optionalString(body.textB, "textB", { max: MAX_TEXT });

  if (textA && textB) {
    const { model: modelUsed, vectors } = await embedTexts([textA, textB], { model });
    const [vecA, vecB] = vectors;
    return NextResponse.json({
      success: true,
      type: "similarity",
      model: modelUsed,
      similarityScore: Math.round(cosineSimilarity(vecA, vecB) * 1000) / 1000,
      vectorDimensions: vecA.length,
    });
  }

  const text = requiredString(body.text, "text", { max: MAX_TEXT });
  const { model: modelUsed, vectors } = await embedTexts([text], { model });
  const [embedding] = vectors;
  return NextResponse.json({
    success: true,
    type: "embedding",
    model: modelUsed,
    dimensions: embedding.length,
    embedding,
  });
});
