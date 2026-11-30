import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../../database/prisma/prisma.service";
import type { AiResolvedEntities } from "./ai-runtime-types";

type InventoryResolution = {
  status: "EXACT" | "UNIQUE" | "AMBIGUOUS" | "NOT_FOUND";
  selected?: string;
  candidates?: string[];
};

@Injectable()
export class AiEntityResolverService {
  constructor(private readonly prisma: PrismaService) {}

  private readonly modules = [
    {
      key: "pos",
      name: "POS",
      aliases: ["pos", "point of sale", "billing screen"],
    },
    {
      key: "menu",
      name: "Menu",
      aliases: ["menu", "items", "menu items"],
    },
    {
      key: "inventory",
      name: "Inventory",
      aliases: ["inventory", "stock", "stocks"],
    },
    {
      key: "payments",
      name: "Payments",
      aliases: ["payments", "payment", "cash drawer", "cash"],
    },
    {
      key: "tables",
      name: "Tables",
      aliases: ["table", "tables", "floor", "area"],
    },
    {
      key: "reports",
      name: "Reports",
      aliases: ["reports", "report", "sales report"],
    },
    {
      key: "settings",
      name: "Settings",
      aliases: ["settings", "setting"],
    },
    {
      key: "bill-archive",
      name: "Bill Archive",
      aliases: ["bill archive", "old bill", "reprint"],
    },
    {
      key: "operations",
      name: "Operations",
      aliases: ["operations", "operation", "day close"],
    },
    {
      key: "ledger",
      name: "Ledger",
      aliases: ["ledger", "account", "accounts"],
    },
    {
      key: "ird",
      name: "IRD",
      aliases: ["ird", "vat", "pan", "tax"],
    },
  ];

  normalize(value: unknown) {
    return String(value || "")
      .toLowerCase()
      .replace(/&/g, " and ")
      .replace(/[^a-z0-9]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  async resolve(
    businessId: string,
    message: string,
  ): Promise<AiResolvedEntities> {
    const normalized = this.normalize(message);
    const result: AiResolvedEntities = { correctedText: normalized };

    const tableName = await this.resolveTable(businessId, message);
    if (tableName) result.tableName = tableName;

    const areaName = await this.resolveArea(businessId, normalized);
    if (areaName) result.areaName = areaName;

    const module = this.resolveModule(normalized);
    if (module) {
      result.moduleKey = module.key;
      result.moduleName = module.name;
      if (module.corrected) {
        result.correction = {
          from: module.from,
          to: module.name,
          kind: "module",
          confidence: module.score,
        };
      }
    }

    const menuCategory = await this.resolveMenuCategory(businessId, normalized);
    if (menuCategory) result.menuCategoryName = menuCategory;

    const menuItem = await this.resolveMenuItem(businessId, normalized);
    if (menuItem) result.menuItemName = menuItem;

    const inventoryResolution = await this.resolveInventoryItem(
      businessId,
      normalized,
    );
    result.inventoryItemResolution = inventoryResolution.status;
    if (inventoryResolution.selected) {
      result.inventoryItemName = inventoryResolution.selected;
    }
    if (inventoryResolution.candidates?.length) {
      result.inventoryItemCandidates = inventoryResolution.candidates;
    }

    return result;
  }

  private async resolveTable(businessId: string, message: string) {
    const direct = this.extractTableToken(message);
    if (direct) {
      const row = await (this.prisma as any).restaurantTable?.findFirst({
        where: { businessId, name: { equals: direct, mode: "insensitive" } },
        select: { name: true },
      });
      return row?.name || direct;
    }

    const text = this.normalize(message);

    // A module/page phrase is not a table record. Do not fuzzy-resolve it.
    if (
      /\b(table|tables)\s+page\b/.test(text) ||
      /^(table|tables|table page|tables page|floor map|floor page)$/.test(
        text,
      ) ||
      /\b(add|create|new|manage|setup|configure|edit)\b.*\b(table|tables|area|areas)\b/.test(
        text,
      )
    ) {
      return null;
    }

    if (!/\b(table|bill|order|status|seat|capacity)\b/.test(text)) return null;
    const rows = await (this.prisma as any).restaurantTable?.findMany({
      where: { businessId },
      select: { name: true },
      take: 500,
    });
    return this.bestName(text, rows?.map((row: any) => row.name) || [], 0.9);
  }

  private async resolveArea(businessId: string, text: string) {
    const rows = await (this.prisma as any).floorArea?.findMany({
      where: { businessId },
      select: { name: true },
      take: 200,
    });
    const names = rows?.map((row: any) => row.name) || [];
    const direct = names.find((name: string) =>
      text.includes(this.normalize(name)),
    );
    if (direct) return direct;
    if (
      !/\b(area|areas|hall|floor|roof|garden|outdoor|indoor|main|ground|vip)\b/.test(
        text,
      )
    )
      return null;

    // Generic area-list and area-management questions must not select one area.
    if (
      /\b(all|list|show|compare|details|summary|add|create|new|manage|setup|edit)\b.*\b(area|areas|floor|floors)\b/.test(
        text,
      ) ||
      /\b(area|areas|floor|floors)\b.*\b(all|list|show|compare|details|summary|add|create|new|manage|setup|edit)\b/.test(
        text,
      )
    ) {
      return null;
    }

    return this.bestName(text, names, 0.68);
  }

  private async resolveMenuCategory(businessId: string, text: string) {
    if (
      !/\b(menu|item|items|category|categories|momo|starter|food|drink|bar|hookah|sekuwa|snack)\b/.test(
        text,
      )
    )
      return null;
    const rows = await (this.prisma as any).menuCategory?.findMany({
      where: { businessId },
      select: { name: true },
      take: 300,
    });
    const names = rows?.map((row: any) => row.name) || [];
    return this.bestName(text, names, 0.7);
  }

  private async resolveMenuItem(businessId: string, text: string) {
    if (text.length < 3) return null;
    if (
      !/\b(menu|item|items|momo|chicken|buff|veg|pork|fish|beer|hookah|stock|sales|sold|price)\b/.test(
        text,
      )
    )
      return null;
    const rows = await (this.prisma as any).menuItem?.findMany({
      where: { businessId, isDeleted: false },
      select: { name: true },
      take: 500,
    });
    const names = rows?.map((row: any) => row.name) || [];
    return this.bestName(text, names, 0.72);
  }

  private async resolveInventoryItem(
    businessId: string,
    text: string,
  ): Promise<InventoryResolution> {
    const query = this.extractInventoryQuery(text);
    const hasInventoryIntent =
      /\b(stock|stocks|inventory|available|remaining|restock|reorder|item details|stock details)\b/.test(
        text,
      );

    // A short standalone item name can resolve a pending inventory request.
    const canBeStandaloneItem =
      query.length >= 3 &&
      query.split(" ").length <= 5 &&
      !this.isGenericInventoryQuery(query) &&
      !/\b(bill|bills|invoice|invoices|table|tables|area|areas|order|orders|sale|sales|payment|payments|cash|business|day|page|hello|hi|help|menu|report|reports|settings|ledger|ird|vat|tax)\b/.test(
        query,
      );

    if (!hasInventoryIntent && !canBeStandaloneItem) {
      return { status: "NOT_FOUND" };
    }

    const rows = await (this.prisma as any).inventoryItem?.findMany({
      where: { businessId, isTrashed: false },
      select: { name: true },
      take: 500,
    });
    const names = (rows || [])
      .map((row: any) => String(row.name || "").trim())
      .filter(Boolean);

    if (!query || !names.length) return { status: "NOT_FOUND" };

    const normalizedQuery = this.normalizeInventoryName(query);
    const exact = names.find(
      (name: string) => this.normalizeInventoryName(name) === normalizedQuery,
    );
    if (exact) return { status: "EXACT", selected: exact };

    const queryTokens = normalizedQuery.split(" ").filter(Boolean);
    const containsCandidates = names.filter((name: string) => {
      const normalizedName = this.normalizeInventoryName(name);
      const nameTokens = normalizedName.split(" ").filter(Boolean);
      return queryTokens.every((token) => nameTokens.includes(token));
    });

    if (containsCandidates.length === 1) {
      return { status: "UNIQUE", selected: containsCandidates[0] };
    }

    if (containsCandidates.length > 1) {
      return {
        status: "AMBIGUOUS",
        candidates: containsCandidates
          .sort((a: string, b: string) => a.length - b.length)
          .slice(0, 8),
      };
    }

    const ranked = names
      .map((name: string) => ({
        name,
        score: this.similarity(
          normalizedQuery.replace(/\s+/g, ""),
          this.normalizeInventoryName(name).replace(/\s+/g, ""),
        ),
      }))
      .sort((a: { score: number }, b: { score: number }) => b.score - a.score);

    const first = ranked[0];
    const second = ranked[1];
    if (
      first &&
      first.score >= 0.78 &&
      (!second || first.score - second.score >= 0.12)
    ) {
      return { status: "UNIQUE", selected: first.name };
    }

    const fuzzyCandidates = ranked
      .filter((entry: { score: number }) => entry.score >= 0.62)
      .slice(0, 5)
      .map((entry: { name: string }) => entry.name);

    if (fuzzyCandidates.length > 1) {
      return { status: "AMBIGUOUS", candidates: fuzzyCandidates };
    }

    return { status: "NOT_FOUND" };
  }

  private extractInventoryQuery(text: string) {
    return this.normalize(text)
      .replace(
        /\b(show|list|display|give|me|view|see|check|find|lookup|look|up|tell|about|what|is|are|the|all|current|available|remaining|details?|information|of|for|in|inventory|stock|stocks|item|items|please|need|want|to|low|zero|out|restock|reorder)\b/g,
        " ",
      )
      .replace(/\s+/g, " ")
      .trim();
  }

  private isGenericInventoryQuery(query: string) {
    return /^(inventory|stock|stocks|all|details|information|item|items|low|zero)$/.test(
      query,
    );
  }

  private normalizeInventoryName(value: string) {
    return this.normalize(value)
      .split(" ")
      .filter(Boolean)
      .map((token) =>
        token.length > 3 && token.endsWith("s") ? token.slice(0, -1) : token,
      )
      .join(" ");
  }

  private resolveModule(text: string): {
    key: string;
    name: string;
    corrected: boolean;
    from: string;
    score: number;
  } | null {
    const compact = text.replace(/\s+/g, "");
    let best: {
      key: string;
      name: string;
      corrected: boolean;
      from: string;
      score: number;
    } | null = null;

    for (const module of this.modules) {
      for (const alias of [module.name, ...module.aliases]) {
        const normalizedAlias = this.normalize(alias);
        const compactAlias = normalizedAlias.replace(/\s+/g, "");
        if (!compactAlias) continue;
        if (text.includes(normalizedAlias) || compact === compactAlias) {
          return {
            key: module.key,
            name: module.name,
            corrected: false,
            from: alias,
            score: 1,
          };
        }
        const score = this.similarity(compact, compactAlias);
        if (
          compact.length <= 16 &&
          score >= 0.68 &&
          (!best || score > best.score)
        ) {
          best = {
            key: module.key,
            name: module.name,
            corrected: true,
            from: text,
            score,
          };
        }
      }
    }
    return best;
  }

  private extractTableToken(message: string) {
    const text = String(message || "")
      .toUpperCase()
      .replace(/\s+/g, " ")
      .trim();
    const match = /\b([A-Z]{1,3})[-\s]?(\d{1,3})\b/.exec(text);
    return match ? `${match[1]}-${match[2]}` : null;
  }

  private bestName(text: string, names: string[], threshold: number) {
    let bestName: string | null = null;
    let bestScore = 0;
    const normalizedText = this.normalize(text);
    const compactText = normalizedText.replace(/\s+/g, "");

    for (const name of names) {
      const normalizedName = this.normalize(name);
      const compactName = normalizedName.replace(/\s+/g, "");
      if (!normalizedName) continue;
      if (
        normalizedText.includes(normalizedName) ||
        compactText.includes(compactName)
      )
        return name;
      const tokenScore = Math.max(
        this.similarity(compactText, compactName),
        ...normalizedText
          .split(" ")
          .map((token) => this.similarity(token, compactName)),
      );
      if (tokenScore > bestScore) {
        bestScore = tokenScore;
        bestName = name;
      }
    }

    return bestScore >= threshold ? bestName : null;
  }

  private similarity(a: string, b: string) {
    if (!a || !b) return 0;
    if (a === b) return 1;
    const distance = this.levenshtein(a, b);
    return 1 - distance / Math.max(a.length, b.length, 1);
  }

  private levenshtein(a: string, b: string) {
    const matrix: number[][] = [];
    for (let i = 0; i <= b.length; i += 1) matrix[i] = [i];
    for (let j = 0; j <= a.length; j += 1) matrix[0][j] = j;
    for (let i = 1; i <= b.length; i += 1) {
      for (let j = 1; j <= a.length; j += 1) {
        if (b.charAt(i - 1) === a.charAt(j - 1))
          matrix[i][j] = matrix[i - 1][j - 1];
        else
          matrix[i][j] = Math.min(
            matrix[i - 1][j - 1] + 1,
            matrix[i][j - 1] + 1,
            matrix[i - 1][j] + 1,
          );
      }
    }
    return matrix[b.length][a.length];
  }
}
