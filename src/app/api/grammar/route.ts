import { NextResponse } from "next/server";
import { COMMON_TYPOS, fixFullTextRuleBased } from "@/lib/autocorrect";

interface GrammarMatch {
  message: string;
  offset: number;
  length: number;
  replacement: string;
}

export interface GrammarInspectionIssue {
  id: string;
  targetType: "title" | "block";
  blockId?: string;
  blockIndex?: number;
  offset: number;
  length: number;
  original: string;
  suggestions: string[];
  message: string;
  contextBefore: string;
  contextAfter: string;
  ruleType: "spelling" | "grammar";
}

function inspectWithLocalRules(
  text: string,
  targetType: "title" | "block",
  blockId?: string,
  blockIndex?: number
): GrammarInspectionIssue[] {
  const issues: GrammarInspectionIssue[] = [];
  if (!text || text.trim().length === 0) return issues;

  const wordRegex = /\b[a-zA-Z']+\b/g;
  let match: RegExpExecArray | null;
  while ((match = wordRegex.exec(text)) !== null) {
    const word = match[0];
    const lower = word.toLowerCase();
    const suggestion = COMMON_TYPOS[lower];
    if (suggestion && suggestion !== lower) {
      const offset = match.index;
      const length = word.length;
      const finalSuggestion =
        word[0] === word[0].toUpperCase() && word[0] !== word[0].toLowerCase()
          ? suggestion.charAt(0).toUpperCase() + suggestion.slice(1)
          : suggestion;

      issues.push({
        id: `${targetType}_${blockId || "title"}_${offset}_${length}`,
        targetType,
        blockId,
        blockIndex,
        offset,
        length,
        original: word,
        suggestions: [finalSuggestion],
        message: "Possible spelling mistake found.",
        contextBefore: text.slice(Math.max(0, offset - 25), offset),
        contextAfter: text.slice(offset + length, Math.min(text.length, offset + length + 25)),
        ruleType: "spelling",
      });
    }
  }
  return issues;
}

async function inspectWithLanguageTool(
  text: string,
  targetType: "title" | "block",
  blockId?: string,
  blockIndex?: number
): Promise<GrammarInspectionIssue[]> {
  if (!text || text.trim().length === 0) return [];

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4500);

    const body = new URLSearchParams();
    body.append("text", text);
    body.append("language", "en-US");

    const res = await fetch("https://api.languagetool.org/v2/check", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!res.ok) {
      return inspectWithLocalRules(text, targetType, blockId, blockIndex);
    }

    const data = await res.json();
    const issues: GrammarInspectionIssue[] = [];

    for (const m of data.matches || []) {
      const suggestions: string[] = Array.isArray(m.replacements)
        ? m.replacements.slice(0, 3).map((r: any) => String(r.value))
        : [];
      if (suggestions.length === 0) continue;

      const offset = Number(m.offset);
      const length = Number(m.length);
      const original = text.slice(offset, offset + length);
      if (!original) continue;

      const issueType = String(m.rule?.issueType || "").toLowerCase();
      issues.push({
        id: `${targetType}_${blockId || "title"}_${offset}_${length}`,
        targetType,
        blockId,
        blockIndex,
        offset,
        length,
        original,
        suggestions,
        message: m.message || "Suggested improvement",
        contextBefore: text.slice(Math.max(0, offset - 25), offset),
        contextAfter: text.slice(offset + length, Math.min(text.length, offset + length + 25)),
        ruleType: issueType.includes("misspelling") || issueType.includes("typographical") ? "spelling" : "grammar",
      });
    }

    return issues;
  } catch {
    return inspectWithLocalRules(text, targetType, blockId, blockIndex);
  }
}

async function fixWithLanguageTool(text: string): Promise<{ corrected: string; count: number }> {
  if (!text || text.trim().length === 0) {
    return { corrected: text, count: 0 };
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);

    const body = new URLSearchParams();
    body.append("text", text);
    body.append("language", "en-US");

    const res = await fetch("https://api.languagetool.org/v2/check", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!res.ok) {
      return fixFullTextRuleBased(text);
    }

    const data = await res.json();
    const matches: GrammarMatch[] = [];

    for (const m of data.matches || []) {
      if (m.replacements && m.replacements.length > 0) {
        matches.push({
          message: m.message,
          offset: m.offset,
          length: m.length,
          replacement: m.replacements[0].value,
        });
      }
    }

    if (matches.length === 0) {
      // Run local rules for any remaining common typos
      return fixFullTextRuleBased(text);
    }

    // Sort matches from right to left to avoid offsetting replacement indices
    matches.sort((a, b) => b.offset - a.offset);

    let corrected = text;
    for (const match of matches) {
      corrected =
        corrected.slice(0, match.offset) +
        match.replacement +
        corrected.slice(match.offset + match.length);
    }

    // Also run rules for capitalization and spacing
    const ruleResult = fixFullTextRuleBased(corrected);

    return {
      corrected: ruleResult.corrected,
      count: matches.length + ruleResult.count,
    };
  } catch {
    // If LanguageTool API is unreachable, fall back to offline rule-based dictionary
    return fixFullTextRuleBased(text);
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();

    // 1. Single text string mode
    if (typeof body.text === "string") {
      const result = await fixWithLanguageTool(body.text);
      return NextResponse.json({
        corrected: result.corrected,
        count: result.count,
      });
    }

    // 1.5 Word-style Inspection Mode (returns issues without mutating text)
    if (body.inspect === true && Array.isArray(body.blocks)) {
      const allIssues: GrammarInspectionIssue[] = [];

      if (typeof body.title === "string" && body.title.trim().length > 0) {
        const titleIssues = await inspectWithLanguageTool(body.title, "title");
        allIssues.push(...titleIssues);
      }

      const blockIssueLists = await Promise.all(
        body.blocks.map(async (block: { id: string; text?: string; type?: string }, idx: number) => {
          if (block.text && typeof block.text === "string" && block.type !== "code" && block.type !== "image" && block.type !== "task") {
            return inspectWithLanguageTool(block.text, "block", block.id, idx);
          }
          return [];
        })
      );

      for (const list of blockIssueLists) {
        allIssues.push(...list);
      }

      return NextResponse.json({ issues: allIssues });
    }

    // 2. Full document blocks mode
    if (Array.isArray(body.blocks)) {
      let totalChanges = 0;
      const updatedBlocks = await Promise.all(
        body.blocks.map(async (block: { id: string; text?: string; [key: string]: any }) => {
          if (block.text && typeof block.text === "string" && block.type !== "code") {
            const { corrected, count } = await fixWithLanguageTool(block.text);
            totalChanges += count;
            return { ...block, text: corrected };
          }
          return block;
        })
      );

      let correctedTitle = body.title;
      if (typeof body.title === "string" && body.title.trim().length > 0) {
        const titleRes = await fixWithLanguageTool(body.title);
        correctedTitle = titleRes.corrected;
        totalChanges += titleRes.count;
      }

      return NextResponse.json({
        title: correctedTitle,
        blocks: updatedBlocks,
        totalChanges,
      });
    }

    return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Internal server error" },
      { status: 500 }
    );
  }
}
