import { supabase } from "../config/supabase.js";

/**
 * Regional Groundwater Knowledge Base — Grounded Retrieval Service.
 *
 * Non-negotiable scientific & governance integrity rules:
 *  - Only cites documents that actually exist in `public.policy_documents`.
 *  - Never invents government statutes, policy numbers, sections, or page numbers.
 *  - If no matching document exists in the database, returns an explicit
 *    `NO_MATCHING_POLICY_DOCUMENT_IN_KB` status rather than fabricating a citation.
 */

function tokenize(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3);
}

/**
 * Extracts explicit Section / Page references if present in a document's text or metadata.
 */
function extractSectionAndPage(doc) {
  const text = `${doc.summary || ""}\n${doc.content || ""}`;
  const secMatch = /(?:section|sec\.?|clause|chapter)\s*([0-9A-Za-z.\-]+)/i.exec(text);
  const pageMatch = /(?:page|p\.?|pp\.?)\s*([0-9]+(?:\s*-\s*[0-9]+)?)/i.exec(text);

  return {
    sectionRef: doc.section_ref || (secMatch ? `Section ${secMatch[1]}` : "Full Document"),
    pageRef: doc.page_ref || (pageMatch ? `Page ${pageMatch[1]}` : "N/A"),
    sourceAgency: doc.source_agency || doc.author_name || "Registered Policy Knowledge Base",
  };
}

/**
 * Retrieves grounded regional mitigation guidelines from `public.policy_documents`
 * matching a crisis alert's tehsil, severity, category, and keywords.
 */
export async function retrieveGroundedPolicies({
  tehsil = "",
  severity = "",
  category = "",
  queryText = "",
  limit = 5,
} = {}) {
  if (!supabase) {
    return {
      retrievalStatus: "DATABASE_UNAVAILABLE",
      totalDocumentsScanned: 0,
      citations: [],
      note: "Supabase connection unavailable; cannot query regional policy knowledge base.",
    };
  }

  const { data: docs, error } = await supabase
    .from("policy_documents")
    .select("*")
    .neq("status", "Archived")
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) {
    return {
      retrievalStatus: "KNOWLEDGE_BASE_ERROR",
      totalDocumentsScanned: 0,
      citations: [],
      note: `Could not query policy_documents: ${error.message}`,
    };
  }

  const list = docs || [];
  if (list.length === 0) {
    return {
      retrievalStatus: "NO_DOCUMENTS_IN_KB",
      totalDocumentsScanned: 0,
      citations: [],
      note: "No regional groundwater policy documents are currently stored in the Knowledge Base. Policymakers can upload official guidelines in Governance & Reports.",
    };
  }

  const queryTokens = new Set([
    ...tokenize(tehsil),
    ...tokenize(severity),
    ...tokenize(category),
    ...tokenize(queryText),
  ]);
  const tehsilNorm = String(tehsil || "").trim().toLowerCase();

  const scored = list.map((doc) => {
    let score = 0;
    const reasons = [];

    // Tehsil jurisdiction match
    const targets = Array.isArray(doc.target_tehsils) ? doc.target_tehsils : [];
    const targetHit = targets.some(
      (t) =>
        String(t).toLowerCase() === tehsilNorm ||
        String(t).toLowerCase().includes("all") ||
        String(t).toLowerCase().includes("nagpur")
    );
    if (tehsilNorm && targetHit) {
      score += 4;
      reasons.push(`Applies to target tehsil/district (${targets.join(", ")})`);
    }

    // Category relevance
    const docCat = String(doc.category || "").toLowerCase();
    if (
      (String(severity).toLowerCase() === "critical" && docCat.includes("crisis")) ||
      (String(queryText).toLowerCase().includes("extract") && docCat.includes("extraction")) ||
      (String(queryText).toLowerCase().includes("recharge") && docCat.includes("recharge")) ||
      docCat.includes("advisory")
    ) {
      score += 3;
      reasons.push(`Category '${doc.category}' aligns with alert context`);
    }

    // Keyword overlap against title, summary, content
    const docTokens = new Set(tokenize(`${doc.title} ${doc.summary} ${doc.content || ""}`));
    const matchedKeywords = [...queryTokens].filter((t) => docTokens.has(t));
    if (matchedKeywords.length > 0) {
      score += Math.min(8, matchedKeywords.length * 1.5);
      reasons.push(`Matched terms: ${matchedKeywords.slice(0, 6).join(", ")}`);
    }

    // Active status preference
    if (doc.status === "Active") score += 1;

    const refs = extractSectionAndPage(doc);
    return {
      score,
      citation: {
        documentId: doc.id,
        title: doc.title,
        category: doc.category,
        status: doc.status,
        effectiveDate: doc.effective_date || null,
        sectionRef: refs.sectionRef,
        pageRef: refs.pageRef,
        sourceAgency: refs.sourceAgency,
        excerpt: String(doc.summary || "").slice(0, 320),
        relevanceReason:
          reasons.length > 0
            ? reasons.join("; ")
            : "Active regional groundwater guideline in Knowledge Base",
        relevanceScore: Number(score.toFixed(1)),
      },
    };
  });

  const matched = scored
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((item) => item.citation);

  return {
    retrievalStatus:
      matched.length > 0 ? "GROUNDED_CITATIONS_RETRIEVED" : "NO_MATCHING_POLICY_DOCUMENT_IN_KB",
    totalDocumentsScanned: list.length,
    citations: matched,
    note:
      matched.length > 0
        ? `Retrieved ${matched.length} grounded policy reference(s) from ${list.length} Knowledge Base document(s).`
        : "No policy documents matched this alert context. Recommendations below are flagged as ungrounded pending official document upload.",
  };
}
