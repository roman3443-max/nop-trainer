import { PrismaClient } from "@prisma/client";
import { costForModel, providerForModel } from "../src/lib/llm-cost";

const prisma = new PrismaClient();

try {
  const calls = await prisma.llmCall.findMany({
    where: {
      OR: [{ costMicroUsd: 0n }, { costRubMicro: 0n }]
    },
    select: { id: true, model: true, promptTokens: true, outputTokens: true, costMicroUsd: true, costRubMicro: true }
  });

  let updated = 0;
  let totalMicroUsd = 0n;
  let totalMicroRub = 0n;
  for (const call of calls) {
    if (!call.promptTokens && !call.outputTokens) {
      continue;
    }
    const cost = costForModel(call.model, {
      input_tokens: call.promptTokens ?? 0,
      output_tokens: call.outputTokens ?? 0
    });
    if (cost.microUsd === 0n && cost.microRub === 0n) {
      continue;
    }
    await prisma.llmCall.update({
      where: { id: call.id },
      data: {
        costMicroUsd: cost.microUsd,
        costRubMicro: cost.microRub,
        provider: providerForModel(call.model),
        usageSource: "backfill"
      }
    });
    updated += 1;
    totalMicroUsd += cost.microUsd;
    totalMicroRub += cost.microRub;
  }

  console.log(`Обновлено вызовов: ${updated}`);
  console.log(`Добавленная стоимость: $${(Number(totalMicroUsd) / 1_000_000).toFixed(4)} / ${(Number(totalMicroRub) / 1_000_000).toFixed(2)} ₽`);
} finally {
  await prisma.$disconnect();
}
